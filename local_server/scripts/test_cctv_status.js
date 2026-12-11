/**
 * ============================================================================
 * 파일명: local_server/scripts/test_cctv_status.js
 * 역할  : CCTV 작동현황 점검(services/cctv_status.js)과 「안 나오는 CCTV = 금지 표시 마커」(ocean_cctv.js)를 고정한다(2026-12-06).
 *         사용자 「안나오는 CCTV는 빨간 동그라미 안에 CCTV가 들어가있고 대각선 선이 그려진 그런 느낌으로 마커를 표출 … 동그라미에 색 채우기는
 *         되어있지 않도록 하고 … CCTV 작동현황을 확인하는 로직이 필요할 것 같아.」
 *         실제 바깥 요청 없이(가짜 fetch·고정 시계) 판정 규칙을 행마다 본다. 핵심은 **모르는 것을 안 나온다고 하지 않는다**.
 *   A. 사진 판정 — 답 없음=모름 · 404=안 나옴 · 방금=정상 · 61시간째=안 나옴 · 시각 없음=모름
 *   B. 해무 판정 — 우리 수집이 멈춤=모름 · 사진 없음=안 나옴 · 마지막 사진 오래됨=안 나옴 · 방금=정상
 *   C. 재생목록 판정 · 여러 화면 합치기 · 「정상이 한 곳도 없으면 전부 모름」
 *   D. 한 바퀴(가짜 기관들) — 옹진군은 묻지 않음 · 연안침식 · KBS 화면/영상 두 단계 · 부산 다채널 · 답 없는 기관은 5곳만 묻고 멈춤 · 전부 거절이면 전부 모름
 *   E. 실제 목록(cctv1.js)이 점검기의 가정과 맞는가 · 응답 주소(/api/cctv-status) · 운영에서만 켜짐
 *   F. 화면(Chromium) — 목록에 있는 CCTV 만 금지 표시(채우지 않은 빨간 원 + 대각선) · 목록을 못 받으면 전부 보통 마커
 *   G. 멈춘 사진(2026-12-07 사용자 결정 ③) — 판정에 멈춘 시각 · 응답 stale · 창에 「11월 21일 08:38에 멈춘 사진입니다」
 *   H. 휴대폰 재생 신고(2026-12-07, 거제) — 받는 것·안 받는 것 · 서버 판정이 모름인 곳에만 · 최근 신고가 이김 · 48시간 지나면 버림 ·
 *      파일에 남아 다시 켜도 이어짐 · 앱이 알리는 경우(재생됨·HTTP 오류·재생목록 아님)와 알리지 않는 경우(접속 실패)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상     : services/cctv_status.js · routes/cctv_seafog.js(GET /api/cctv-status) · client/js/ocean-map/cctv/ocean_cctv.js(_buildDownStyle·_loadCctvStatus)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 실행: NODE_PATH=/opt/node-tools/node_modules:local_server/node_modules node local_server/scripts/test_cctv_status.js
 * ============================================================================
 */
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), express = require('express');
delete process.env.FLY_ALLOC_ID;
const S = require('../services/cctv_status');
const root = path.join(__dirname, '../..');
let chromium;
try { ({ chromium } = require('playwright-core')); } catch (e) { try { ({ chromium } = require('playwright')); } catch (e2) { chromium = null; } }
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {Function} fn [연계] ← 아래 시나리오 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, '—', String(e && e.message).slice(0, 600)); fail++; } }

const NOW = Date.parse('2026-12-06T00:55:00+09:00');   // 고정 시계 — 오늘 날짜에 기대지 않는다
const gmt = (msAgo) => new Date(NOW - msAgo).toUTCString();
const H = 3600000, M = 60000;

/** 가짜 fetch 응답. @param {number} status @param {string} [text] @param {?string} [lastModified] @returns {object} */
const res = (status, text, lastModified, setCookie) => ({ status, headers: { get: (k) => (k === 'last-modified' ? (lastModified || null) : null), getSetCookie: () => setCookie || [] }, text: async () => text || '' });
/** 부산 재생 허가증 응답(쿠키 둘) — NOW 기준 10분 뒤 만료. [연계] ← baseRules · D 부산 */
const busanPermit = () => res(200, '{}', null, ['hls_md5=abc; Path=/play/hls/', 'hls_expires=' + Math.floor((NOW + 10 * M) / 1000) + '; Path=/play/hls/']);
/** 주소 규칙표로 가짜 fetch 를 만든다 — 맞는 규칙이 없으면 「답 없음」(던진다). 부른 주소를 calls 에 남긴다. @param {Array<[RegExp, Function]>} rules @returns {Function} */
function fakeFetch(rules) {
    const f = async (url, o) => { f.calls.push((o && o.method === 'HEAD' ? 'HEAD ' : '') + url); for (const [re, fn] of rules) if (re.test(url)) return fn(url); throw new Error('no response'); };
    f.calls = []; return f;
}

(async () => {
    // ── A. 사진 판정 ──
    await check('A 사진 — 답 없음=모름 · 404=안 나옴 · 3분 전=정상 · 61시간째=안 나옴 · 시각 없음=모름', async () => {
        assert.strictEqual(S.judgeImage(null, NOW).state, 'unknown');
        assert.strictEqual(S.judgeImage({ status: 404, lastModified: null }, NOW).state, 'down');
        assert.strictEqual(S.judgeImage({ status: 200, lastModified: gmt(3 * M) }, NOW).state, 'ok');
        const d = S.judgeImage({ status: 200, lastModified: gmt(61 * H) }, NOW);
        assert.deepStrictEqual([d.state, d.why], ['down', '사진이 61시간째 그대로']);
        assert.strictEqual(d.since, new Date(Math.floor((NOW - 61 * H) / 1000) * 1000).toISOString(), 'G 멈춘 시각');
        assert.strictEqual(S.judgeImage({ status: 200, lastModified: null }, NOW).state, 'unknown');
        // 경계 — 1시간까지는 정상(잠깐의 끊김을 고장이라 하지 않는다)
        assert.strictEqual(S.judgeImage({ status: 200, lastModified: gmt(S.STALE_MS) }, NOW).state, 'ok');
        assert.strictEqual(S.judgeImage({ status: 200, lastModified: gmt(S.STALE_MS + M) }, NOW).state, 'down');
    });

    // ── B. 해무 판정 ──
    await check('B 해무 — 우리 수집이 멈춤=모름 · 목록 없음=모름 · 사진 없음=안 나옴 · 3시간 전=안 나옴 · 25분 전=정상', async () => {
        const fresh = new Date(NOW - 5 * M).toISOString();
        assert.strictEqual(S.judgeSeafog(null, '대산항', NOW).state, 'unknown');
        assert.strictEqual(S.judgeSeafog({ lastUpdated: new Date(NOW - 40 * M).toISOString(), stations: { '대산항': [{ imgDt: '2026-12-06 00:30' }] } }, '대산항', NOW).state, 'unknown');
        assert.strictEqual(S.judgeSeafog({ lastUpdated: fresh, stations: {} }, '대산항', NOW).state, 'down');
        assert.strictEqual(S.judgeSeafog({ lastUpdated: fresh, stations: { '대산항': [{ imgDt: '2026-12-05 21:50' }] } }, '대산항', NOW).state, 'down');
        assert.strictEqual(S.judgeSeafog({ lastUpdated: fresh, stations: { '대산항': [{ imgDt: '2026-12-05 21:50' }, { imgDt: '2026-12-06 00:30' }] } }, '대산항', NOW).state, 'ok');
    });

    // ── C. 재생목록 · 합치기 · 기관 정리 ──
    await check('C 재생목록 — 답 없음=모름 · 200+#EXTM3U=정상 · 404=안 나옴 · 200 인데 재생목록 아님=안 나옴', async () => {
        assert.strictEqual(S.judgePlaylist(null).state, 'unknown');
        assert.strictEqual(S.judgePlaylist({ status: 200, text: '#EXTM3U\n#EXT-X-VERSION:3' }).state, 'ok');
        assert.strictEqual(S.judgePlaylist({ status: 404, text: '' }).state, 'down');
        assert.strictEqual(S.judgePlaylist({ status: 200, text: '<html>error</html>' }).state, 'down');
    });
    await check('C 여러 화면 — 하나라도 나오면 정상 · 안 나옴+모름=모름 · 전부 안 나올 때만 안 나옴', async () => {
        const ok = { state: 'ok', why: '' }, dn = { state: 'down', why: 'a' }, un = { state: 'unknown', why: 'b' };
        assert.strictEqual(S.mergeAny([dn, ok]).state, 'ok');
        assert.strictEqual(S.mergeAny([dn, un]).state, 'unknown');
        assert.strictEqual(S.mergeAny([dn, dn]).state, 'down');
    });
    await check('C 기관 정리 — 정상이 한 곳도 없으면 전부 모름(우리가 막힌 것과 전부 고장을 가릴 수 없다)', async () => {
        const mixed = S.settle({ a: { state: 'ok', why: '' }, b: { state: 'down', why: 'x' } });
        assert.strictEqual(mixed.b.state, 'down');
        const none = S.settle({ a: { state: 'down', why: 'x' }, b: { state: 'unknown', why: 'y' } });
        assert.deepStrictEqual([none.a.state, none.b.state], ['unknown', 'unknown']);
    });

    // ── D. 한 바퀴 ──
    const KBS_PAGE = (id) => "<script>$.get('https://kbsapi.loomex.net/v1/api/cctvRequest/" + id + "/tok!hls', function(){})</script>";
    const providers = {
        ongjin: { type: 'iframe', items: [{ cctvId: 22 }] },
        coastal: { type: 'image', items: [{ cctvId: 60 }, { cctvId: 55 }, { cctvId: 62, cameraCount: 2 }] },
        kbs: { type: 'iframe', items: [{ cctvId: 9986 }, { cctvId: 32003 }, { cctvId: 9957 }] },
        geoje: { type: 'hls', streamUrl: (id) => 'https://geoje.test/hls/' + id, items: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ cctvId: n })) },
        busan: { type: 'hls', items: [{ cctvId: 'A1,A2' }, { cctvId: 'B1,B2' }, { cctvId: 'C1' }] },
        seafog: { type: 'seafog', items: [{ cctvId: 9001, obsName: '대산항' }, { cctvId: 9002, obsName: '인천항' }] }
    };
    const seafogSource = () => ({ lastUpdated: new Date(NOW - 5 * M).toISOString(), stations: { '대산항': [{ imgDt: '2026-12-06 00:30' }], '인천항': [{ imgDt: '2026-12-05 12:00' }] } });
    const baseRules = [
        [/camera\/60_0/, () => res(200, '', gmt(2 * M))], [/camera\/55_0/, () => res(200, '', gmt(352 * H))],
        [/camera\/62_0/, () => res(200, '', gmt(100 * H))], [/camera\/62_1/, () => res(200, '', gmt(3 * M))],
        [/cctvShare\?cctvId=32003/, () => res(500, '페이지를 찾을 수 없습니다')], [/cctvShare\?cctvId=(\d+)/, (u) => res(200, KBS_PAGE(u.match(/cctvId=(\d+)/)[1]))],
        [/hls\/session\.do/, busanPermit], [/play\/hls\/A1\//, () => res(404)], [/play\/hls\/A2\//, () => res(200, '#EXTM3U')],
        [/play\/hls\/B\d\//, () => res(404)], [/play\/hls\/C1\//, () => res(200, '#EXTM3U')]
    ];
    let snap, f;
    await check('D 한 바퀴 전 — 점검 시각 없음·목록 빔', async () => {
        const c = S.createChecker({ fetchFn: fakeFetch([]), now: () => NOW, providers, log() {}, reportsFile: null });
        assert.deepStrictEqual(c.snapshot(), { checkedAt: null, providers: {}, down: {}, stale: {} });
    });
    await check('D 한 바퀴 — 안 나오는 곳만 목록에 든다', async () => {
        f = fakeFetch(baseRules.concat([[/cctvRequest\//, () => res(500, '{"status":"error"}')]]));
        const c = S.createChecker({ fetchFn: f, now: () => NOW, providers, seafogSource, log() {} });
        snap = await c.runOnce();
        assert.deepStrictEqual(Object.keys(snap.down).sort(), ['busan:B1,B2', 'coastal:55', 'kbs:32003', 'seafog:9002']);
        assert.strictEqual(snap.checkedAt, new Date(NOW).toISOString());
    });
    await check('G 멈춘 사진 — 응답 stale 에 멈춘 시각이 든다(사진이 오래된 곳만 · KBS·부산의 안 나옴은 들지 않는다)', async () => {
        assert.deepStrictEqual(Object.keys(snap.stale).sort(), ['coastal:55', 'seafog:9002']);
        assert.strictEqual(snap.stale['seafog:9002'], '2026-12-05T03:00:00.000Z');   // 2026-12-05 12:00 KST
        assert.strictEqual(Date.parse(snap.stale['coastal:55']), Math.floor((NOW - 352 * H) / 1000) * 1000);
    });
    await check('D 확인할 길이 없는 꼴(예전 옹진 iframe)은 묻지 않고 모름 — 옹진 SKIP 은 2026-12-09 풀림(실제 목록 점검은 M)', async () => {
        assert.ok(!f.calls.some((u) => /218\.148|ongjin/.test(u)), '옹진군에 요청함');
        assert.deepStrictEqual([snap.providers.ongjin.ok, snap.providers.ongjin.down, snap.providers.ongjin.unknown], [0, 0, 1]);
    });
    await check('D 연안침식 — 352시간째 그대로=안 나옴 · 2대 중 1대가 살아 있으면 정상 · 사진을 내려받지 않고 머리(HEAD)만 묻는다', async () => {
        assert.strictEqual(snap.down['coastal:55'], '사진이 352시간째 그대로');
        assert.deepStrictEqual(snap.providers.coastal, { total: 3, ok: 2, down: 1, unknown: 0, note: '' });
        assert.ok(f.calls.filter((u) => /220\.95\.232\.18/.test(u)).every((u) => u.startsWith('HEAD ')));
    });
    await check('D KBS — 공유 화면 500=안 나옴 · 영상 주소가 전부 거절이면 그 단계는 버리고 화면만 본다(해외 차단을 고장이라 하지 않는다)', async () => {
        assert.strictEqual(snap.down['kbs:32003'], 'KBS 공유 화면 500');
        assert.deepStrictEqual([snap.providers.kbs.ok, snap.providers.kbs.down, snap.providers.kbs.unknown], [2, 1, 0]);
        assert.ok(/화면만 확인/.test(snap.providers.kbs.note), snap.providers.kbs.note);
    });
    await check('D 거제(답 없는 기관) — 전부 모름 · 처음 5곳만 묻고 멈춘다 · 목록에 안 든다', async () => {
        assert.deepStrictEqual([snap.providers.geoje.ok, snap.providers.geoje.down, snap.providers.geoje.unknown], [0, 0, 8]);
        assert.strictEqual(f.calls.filter((u) => /geoje\.test/.test(u)).length, S.PROBE);
        assert.ok(!Object.keys(snap.down).some((k) => k.startsWith('geoje:')));
    });
    await check('D 부산 다채널 — 한 채널이라도 나오면 정상 · 전 채널이 안 나올 때만 안 나옴', async () => {
        assert.deepStrictEqual([snap.providers.busan.ok, snap.providers.busan.down], [2, 1]);
        assert.ok(snap.down['busan:B1,B2'] && !snap.down['busan:A1,A2']);
    });
    await check('D 해무 — 마지막 사진이 오래된 지점만 안 나옴', async () => {
        assert.ok(snap.down['seafog:9002'] && !snap.down['seafog:9001']);
    });
    await check('D KBS 영상 단계가 한 곳이라도 되면 — 영상이 안 되는 곳은 안 나옴', async () => {
        const f2 = fakeFetch(baseRules.concat([
            [/cctvRequest\/9986\//, () => res(200, 'https://stream.test/9986.m3u8')], [/cctvRequest\/9957\//, () => res(200, 'https://stream.test/9957.m3u8')],
            [/stream\.test\/9986/, () => res(200, '#EXTM3U')], [/stream\.test\/9957/, () => res(404)]
        ]));
        const s2 = await S.createChecker({ fetchFn: f2, now: () => NOW, providers: { kbs: providers.kbs }, log() {} }).runOnce();
        assert.deepStrictEqual(Object.keys(s2.down).sort(), ['kbs:32003', 'kbs:9957']);
        assert.strictEqual(s2.down['kbs:9957'], '재생목록 404');
    });
    await check('D 재생목록 500 은 한 번 더 묻는다 — 일시 오류면 정상 · 계속이면 안 나옴 · 404 는 다시 묻지 않는다(남원어촌계 2026-12-09)', async () => {
        let n500 = 0;
        const fa = fakeFetch([[/hls\/session\.do/, busanPermit], [/play\/hls\/A1\//, () => (n500++ === 0 ? res(500) : res(200, '#EXTM3U'))], [/play\/hls\/A2\//, () => res(500)], [/play\/hls\/B1\//, () => res(404)], [/play\/hls\/B2\//, () => res(404)], [/play\/hls\/C1\//, () => res(200, '#EXTM3U')]]);
        const sa = await S.createChecker({ fetchFn: fa, now: () => NOW, providers: { busan: providers.busan }, log() {}, retryMs: 0 }).runOnce();
        assert.ok(!sa.down['busan:A1,A2'], '한 번 500 뒤 200 이면 정상');
        assert.ok(sa.down['busan:B1,B2'], '404 는 안 나옴');
        assert.strictEqual(fa.calls.filter((u) => /play\/hls\/B1\//.test(u)).length, 1, '404 는 한 번만 묻는다');
        assert.strictEqual(fa.calls.filter((u) => /play\/hls\/A1\//.test(u)).length, 2, '500 은 두 번 묻는다');
        const fb = fakeFetch([[/hls\/session\.do/, busanPermit], [/play\/hls\/C1\//, () => res(500)], [/play\/hls\/[AB]\d\//, () => res(200, '#EXTM3U')]]);
        const sb = await S.createChecker({ fetchFn: fb, now: () => NOW, providers: { busan: providers.busan }, log() {}, retryMs: 0 }).runOnce();
        assert.ok(sb.down['busan:C1'] && /500/.test(sb.down['busan:C1']), '두 번 다 500 이면 안 나옴');
    });
    await check('D 한 기관이 전부 거절(403) — 전부 모름, 목록에 안 든다(우리 서버가 막힌 날 전부 금지 표시가 되지 않게)', async () => {
        const f3 = fakeFetch([[/play\/hls\//, () => res(403)]]);
        const s3 = await S.createChecker({ fetchFn: f3, now: () => NOW, providers: { busan: providers.busan }, log() {} }).runOnce();
        assert.deepStrictEqual(s3.down, {});
        assert.deepStrictEqual([s3.providers.busan.ok, s3.providers.busan.down, s3.providers.busan.unknown], [0, 0, 3]);
        assert.ok(/정상 확인이 한 곳도 없음/.test(s3.providers.busan.note));
    });
    await check('D 다음 바퀴에 살아나면 목록에서 빠진다(상태는 매 바퀴 새로 만든다)', async () => {
        let age = 352 * H;
        const f4 = fakeFetch([[/camera\/60_0/, () => res(200, '', gmt(2 * M))], [/camera\/55_0/, () => res(200, '', gmt(age))], [/camera\/62_/, () => res(200, '', gmt(M))]]);
        const c4 = S.createChecker({ fetchFn: f4, now: () => NOW, providers: { coastal: providers.coastal }, log() {} });
        assert.deepStrictEqual(Object.keys((await c4.runOnce()).down), ['coastal:55']);
        age = 2 * M;
        assert.deepStrictEqual(Object.keys((await c4.runOnce()).down), []);
    });

    // ── H. 휴대폰 재생 신고(서버 쪽) ──
    {
        const os = require('os');
        let clock = NOW;
        const geojeOnly = { geoje: providers.geoje };
        const mk = (rules, file) => S.createChecker({ fetchFn: fakeFetch(rules), now: () => clock, providers: geojeOnly, log() {}, reportsFile: file === undefined ? null : file });
        await check('H 받는 것·안 받는 것 — 거제의 목록에 있는 카메라만 · 실패는 HTTP 코드(400~599)나 parse 가 있어야', async () => {
            const c = mk([]);
            assert.strictEqual(c.report('geoje:3', true), true);
            assert.strictEqual(c.report('geoje:3', false, 404), true);
            assert.strictEqual(c.report('geoje:3', false, 'parse'), true);
            assert.strictEqual(c.report('kbs:9986', false, 404), false, '받지 않는 기관');
            assert.strictEqual(c.report('geoje:999', false, 404), false, '없는 카메라');
            assert.strictEqual(c.report('geoje:3', false), false, '코드 없는 실패(접속 실패)');
            assert.strictEqual(c.report('geoje:3', false, 0), false);
            assert.strictEqual(c.report('geoje:3', false, 200), false);
            assert.strictEqual(c.report('geoje:3', 'yes'), false);
            assert.strictEqual(c.report(null, true), false);
        });
        await check('H 서버가 모름(접속 안 됨)인 곳 — 실패 신고=금지 표시 · 집계도 바뀐다(모름→안 나옴, phone 1)', async () => {
            clock = NOW; const c = mk([]);
            await c.runOnce();
            c.report('geoje:2', false, 404);
            const s1 = c.snapshot();
            assert.deepStrictEqual(Object.keys(s1.down), ['geoje:2']);
            assert.strictEqual(s1.down['geoje:2'], '휴대폰에서 재생 안 됨(404)');
            assert.deepStrictEqual([s1.providers.geoje.ok, s1.providers.geoje.down, s1.providers.geoje.unknown, s1.providers.geoje.phone], [0, 1, 7, 1]);
            c.report('geoje:4', true);
            const s2 = c.snapshot();
            assert.deepStrictEqual([s2.providers.geoje.ok, s2.providers.geoje.down, s2.providers.geoje.unknown, s2.providers.geoje.phone], [1, 1, 6, 2]);
            assert.ok(!s2.down['geoje:4']);
        });
        await check('H 최근 신고가 이긴다 — 실패 뒤 한 번 재생되면 금지 표시가 풀린다 · 다시 실패하면 다시 금지 표시', async () => {
            clock = NOW; const c = mk([]); await c.runOnce();
            c.report('geoje:5', false, 503);
            clock = NOW + M; c.report('geoje:5', true);
            assert.ok(!c.snapshot().down['geoje:5']);
            clock = NOW + 2 * M; c.report('geoje:5', false, 404);
            assert.strictEqual(c.snapshot().down['geoje:5'], '휴대폰에서 재생 안 됨(404)');
        });
        await check('H 48시간 지난 신고는 버린다(→ 보통 마커, 누가 다시 열면 그 결과로)', async () => {
            clock = NOW; const c = mk([]); await c.runOnce();
            c.report('geoje:6', false, 404);
            clock = NOW + S.REPORT_TTL_MS; assert.ok(c.snapshot().down['geoje:6'], '딱 48시간은 아직');
            clock = NOW + S.REPORT_TTL_MS + M; assert.ok(!c.snapshot().down['geoje:6'], '48시간 넘음');
        });
        await check('H 서버가 직접 확인한 결과가 이긴다 — 서버가 정상이라 본 카메라는 실패 신고가 와도 정상', async () => {
            clock = NOW;
            const c = mk([[/geoje\.test\/hls\//, () => res(200, '#EXTM3U')]]);
            await c.runOnce();
            c.report('geoje:1', false, 404);
            assert.deepStrictEqual(c.snapshot().down, {});
        });
        await check('H 점검이 한 번도 안 돌았어도 신고는 쓴다(서버가 켜진 직후 2분)', async () => {
            clock = NOW; const c = mk([]);
            c.report('geoje:7', false, 404);
            const s1 = c.snapshot();
            assert.deepStrictEqual([s1.checkedAt, Object.keys(s1.down)], [null, ['geoje:7']]);
        });
        await check('H 신고는 파일에 남는다 — 서버가 다시 켜져도(새 점검기) 이어진다', async () => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cctvrep-')), file = path.join(dir, 'cctv_reports.json');
            try {
                clock = NOW; const c = mk([], file);
                c.report('geoje:8', false, 404);
                await new Promise((r) => setTimeout(r, 5600));   // 5초 모아 한 번에 쓴다
                const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
                assert.strictEqual(saved['geoje:8'].failCode, 404);
                const c2 = mk([], file);
                assert.strictEqual(c2.snapshot().down['geoje:8'], '휴대폰에서 재생 안 됨(404)');
            } finally { fs.rmSync(dir, { recursive: true, force: true }); }
        });
        await check('H 깨진 신고 파일 — 빈 것으로 시작(서버는 그대로 돈다)', async () => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cctvrep-')), file = path.join(dir, 'cctv_reports.json');
            try {
                fs.writeFileSync(file, '{깨짐');
                const errs = [], orig = console.error; console.error = (...a) => errs.push(a.join(' '));
                let snap0; try { snap0 = mk([], file).snapshot(); } finally { console.error = orig; }
                assert.deepStrictEqual(snap0.down, {});
                assert.ok(errs.some((e) => /신고 파일 읽기 실패/.test(e)), '기록을 남겨야 한다');
            } finally { fs.rmSync(dir, { recursive: true, force: true }); }
        });
    }

    // ── K. 기상청 해상·교량(2026-12-09 사용자 「사진 없는 동안도 지도에서 표출하되 우리 금지표시 마커」) ──
    // NOW = 2026-12-06 00:55 KST. 사진 이름의 시각은 KST.
    const kmaImg = (file) => JSON.stringify({ code: '0000', msg: '성공', data: { img_file: file } });
    const KMA_NONE = JSON.stringify({ code: '9003', msg: '존재하지 않는 자료입니다.', data: null });
    await check('K 사진 이름의 시각 — 해상 두 꼴(…_202612091050_44007.jpg · ULLD_20261209014000001.jpg)·교량 꼴 모두 KST 로 읽는다', async () => {
        assert.strictEqual(new Date(S.kmaFileTime('/r/SEAVIS_IMG_202612091050_44007-2.jpg')).toISOString(), '2026-12-09T01:50:00.000Z');
        assert.strictEqual(new Date(S.kmaFileTime('/r/KMA/CCTV/20261209/ULLD_20261209014000001.jpg')).toISOString(), '2026-12-08T16:40:00.000Z');
        assert.strictEqual(new Date(S.kmaFileTime('/resources/portal/koast/bridge/bridge_GWANGAN_11_202612091100.jpg')).toISOString(), '2026-12-09T02:00:00.000Z');
        assert.ok(Number.isNaN(S.kmaFileTime('/r/no_time.jpg')));
    });
    await check('K 해상 — 「존재하지 않는 자료」(9003)=안 나옴(금지 표시) · 10분 전 사진=정상 · 2시간 전 사진=안 나옴+멈춘 시각 · 답 없음=모름 · 깨진 답=모름', async () => {
        const none = S.judgeKmaSea({ status: 200, text: KMA_NONE }, NOW);
        assert.deepStrictEqual([none.state, none.why, none.since], ['down', '기상청: 지금 사진 없음(9003)', undefined]);
        assert.strictEqual(S.judgeKmaSea({ status: 200, text: kmaImg('/r/SEAVIS_IMG_202612060045_44007.jpg') }, NOW).state, 'ok');
        const old = S.judgeKmaSea({ status: 200, text: kmaImg('/r/SEAVIS_IMG_202612052255_44007.jpg') }, NOW);
        assert.deepStrictEqual([old.state, old.since], ['down', '2026-12-05T13:55:00.000Z']);
        assert.strictEqual(S.judgeKmaSea(null, NOW).state, 'unknown');
        assert.strictEqual(S.judgeKmaSea({ status: 200, text: '<html>' }, NOW).state, 'unknown');
        assert.strictEqual(S.judgeKmaSea({ status: 500, text: '' }, NOW).state, 'unknown', '기상청 API 오류는 카메라 고장이 아니다');
        assert.strictEqual(S.judgeKmaSea({ status: 429, text: '' }, NOW).state, 'unknown');
        assert.strictEqual(S.judgeKmaSea({ status: 200, text: JSON.stringify({ code: '9999', data: null }) }, NOW).state, 'unknown', '9003 이 아닌 code 는 모름');
        assert.strictEqual(S.judgeKmaSea({ status: 200, text: kmaImg('/r/no_time.jpg') }, NOW).state, 'unknown');
    });
    await check('K 교량 — 목록의 사진 시각(img_file_time)으로 본다 · 116시간 전=안 나옴(멈춘 시각) · 목록에 없음=안 나옴 · 사진 경로 없음=안 나옴', async () => {
        const list = (cams) => JSON.stringify({ code: '0000', data: [{ svc: cams }] });   // 실제 목록도 code '0000'
        const fresh = { eng_nm: 'GWANGAN_11', img_file_nm: '/b/bridge_GWANGAN_11_202612060040.jpg', img_file_time: '2026-12-05T15:40:00.000+00:00' };
        const stale = { eng_nm: 'YEONGJONG_1', img_file_nm: '/b/bridge_YEONGJONG_1_202612010500.jpg', img_file_time: '2026-11-30T20:55:00.000+00:00' };
        const text = list([fresh, stale, { eng_nm: 'X_1', img_file_nm: '' }]);
        assert.strictEqual(S.judgeKmaBridge({ status: 200, text }, 'GWANGAN_11', NOW).state, 'ok');
        const s1 = S.judgeKmaBridge({ status: 200, text }, 'YEONGJONG_1', NOW);
        assert.deepStrictEqual([s1.state, s1.since], ['down', '2026-11-30T20:55:00.000Z']);
        assert.strictEqual(S.judgeKmaBridge({ status: 200, text }, 'NOPE_1', NOW).state, 'down');
        assert.strictEqual(S.judgeKmaBridge({ status: 200, text }, 'X_1', NOW).state, 'down');
        assert.strictEqual(S.judgeKmaBridge(null, 'GWANGAN_11', NOW).state, 'unknown');
        assert.strictEqual(S.judgeKmaBridge({ status: 200, text: JSON.stringify({ code: '9999', data: null }) }, 'GWANGAN_11', NOW).state, 'unknown', '목록이 비정상이면 「목록에 없음」이라 하지 않는다');
        assert.strictEqual(S.judgeKmaBridge({ status: 200, text: JSON.stringify({ code: '0000', data: [] }) }, 'GWANGAN_11', NOW).state, 'unknown');
        assert.strictEqual(S.judgeKmaBridge({ status: 502, text: '' }, 'GWANGAN_11', NOW).state, 'unknown');
    });
    await check('L 해양조사원 영상 — 공식 창구가 주소를 주고 재생목록이 열리면 정상 · 204+사진 없음=안 나옴 · 204+사진 나옴=정상 · 창구 오류+사진 없음=모름', async () => {
        const API = 'https://khoa.example/api?obsPostId=';
        const prov = { type: 'seafog', liveApi: API, items: [
            { cctvId: 9002, obsName: '인천항', khoaCode: 'SF_0003' },   // 영상 ok
            { cctvId: 9010, obsName: null, khoaCode: 'DT_0001' },       // 204, 사진 없음 → down
            { cctvId: 9001, obsName: '대산항', khoaCode: 'SF_0006' },   // 204, 사진 ok → ok
            { cctvId: 9011, obsName: null, khoaCode: 'DT_0005' }        // 500 → unknown
        ] };
        const f = async (u) => {
            if (u === API + 'SF_0003') return { status: 200, headers: { get: () => null }, text: async () => '"https://khoa.example/hls/a/s.m3u8"' };
            if (u === 'https://khoa.example/hls/a/s.m3u8') return { status: 200, headers: { get: () => null }, text: async () => '#EXTM3U\n#EXTINF:6,\ns1.ts\n' };
            if (u === API + 'DT_0005') return { status: 500, headers: { get: () => null }, text: async () => '' };
            return { status: 204, headers: { get: () => null }, text: async () => '' };
        };
        const seafogSource = () => ({ lastUpdated: new Date(NOW - 5 * M).toISOString(), stations: { '대산항': [{ imgDt: '2026-12-06 00:30' }] } });
        const c = S.createChecker({ fetchFn: f, now: () => NOW, providers: { seafog: prov }, seafogSource, log() {} });
        const snap = await c.runOnce();
        assert.deepStrictEqual(Object.keys(snap.down).sort(), ['seafog:9010'], JSON.stringify(snap.down));
        // 영상이 안 돼 사진으로 보이는 대산항만 「사진」(지도 액자 그림, 2026-12-11)
        assert.deepStrictEqual(snap.photo, { 'seafog:9001': true }, JSON.stringify(snap.photo));
    });
    await check('L 해양조사원 — 이번 바퀴에 영상 정상 0곳이면 204 도 모름(우리 쪽 문제일 수 있다) · 영상 답 없음+사진 멈춤=모름(안 나옴 아님, 멈춘 시각도 안 냄)', async () => {
        const API = 'https://khoa.example/api?obsPostId=';
        const prov = { type: 'seafog', liveApi: API, items: [
            { cctvId: 9001, obsName: '대산항', khoaCode: 'SF_0006' },   // 204, 사진 ok → ok(정상이 있어 settle 은 안 걸린다)
            { cctvId: 9010, obsName: null, khoaCode: 'DT_0001' },       // 204, 사진 없음 → 영상 정상 0곳이라 모름
            { cctvId: 9002, obsName: '인천항', khoaCode: 'SF_0003' }    // 창구 답 없음, 사진 멈춤 → 모름
        ] };
        const f = async (u) => {
            if (u === API + 'SF_0003') throw new Error('timeout');
            return { status: 204, headers: { get: () => null }, text: async () => '' };
        };
        const seafogSource = () => ({ lastUpdated: new Date(NOW - 5 * M).toISOString(), stations: { '대산항': [{ imgDt: '2026-12-06 00:30' }], '인천항': [{ imgDt: '2026-12-05 12:00' }] } });
        const c = S.createChecker({ fetchFn: f, now: () => NOW, providers: { seafog: prov }, seafogSource, log() {} });
        const snap = await c.runOnce();
        assert.deepStrictEqual(snap.down, {}, JSON.stringify(snap.down));
        assert.deepStrictEqual(snap.stale || {}, {}, JSON.stringify(snap.stale));
        assert.deepStrictEqual(snap.photo, {}, '영상 정상 0곳이면 우리 쪽 문제일 수 있어 「사진」이라 하지 않는다');
    });
    await check('N 해양조사원 공식 목록 밖(khoaPath) — 공식 지점 주소의 지점 이름만 바꿔 묻는다 · File Not Found=안 나옴 · 열쇠를 못 받으면 모름', async () => {
        const API = 'https://khoa.example/api?obsPostId=';
        const K = 'https://www.khoa.go.kr/SEAFOG/KEY123/hls/khoa/';
        assert.strictEqual(S.khoaPathUrl(K + 'SeaFog_Incheon/s.m3u8', 'Jindo'), K + 'Jindo/s.m3u8');
        assert.strictEqual(S.khoaPathUrl('https://evil.example/x/hls/khoa/A/s.m3u8', 'Jindo'), null, '다른 꼴 주소로는 만들지 않는다');
        assert.strictEqual(S.khoaPathUrl(K + 'A/s.m3u8', '../x'), null);
        const items = [
            { cctvId: 9002, obsName: null, khoaCode: 'SF_0003' },
            { cctvId: 9014, obsName: null, khoaPath: 'Jindo' },
            { cctvId: 9015, obsName: null, khoaPath: 'SeaFog_Haeundae' }
        ];
        const asked = [];
        const f = async (u) => {
            asked.push(u);
            if (u === API + 'SF_0003') return { status: 200, headers: { get: () => null }, text: async () => JSON.stringify(K + 'SeaFog_Incheon/s.m3u8') };
            if (u === K + 'SeaFog_Haeundae/s.m3u8') return { status: 200, headers: { get: () => null }, text: async () => 'File Not Found' };
            return { status: 200, headers: { get: () => null }, text: async () => '#EXTM3U\n#EXTINF:6,\ns1.ts\n' };
        };
        const snap = await S.createChecker({ fetchFn: f, now: () => NOW, providers: { seafog: { type: 'seafog', liveApi: API, items } }, log() {} }).runOnce();
        assert.ok(asked.includes(K + 'Jindo/s.m3u8'), asked.join(' '));
        assert.deepStrictEqual(Object.keys(snap.down), ['seafog:9015'], JSON.stringify(snap.down));
        assert.strictEqual(snap.providers.seafog.ok, 2);
        // 창구가 열쇠를 안 주면(204) 공식 밖 지점은 모름 — 안 나옴이라 하지 않는다
        const g = async (u) => ({ status: 204, headers: { get: () => null }, text: async () => '' });
        const snap2 = await S.createChecker({ fetchFn: g, now: () => NOW, providers: { seafog: { type: 'seafog', liveApi: API, items: items.slice(1).concat([{ cctvId: 9003, obsName: null, khoaCode: 'SF_0004' }]) } }, log() {} }).runOnce();
        assert.deepStrictEqual(snap2.down, {}, JSON.stringify(snap2.down));
    });
    await check('M 중계 기관(옹진·제주) — 중계 주소가 아니라 원래 영상 주소에 직접 묻는다 · 재생목록 404=안 나옴', async () => {
        const asked = [];
        const f = async (u) => { asked.push(u); return /\/live\/9\./.test(u) ? { status: 404, headers: { get: () => null }, text: async () => '' } : { status: 200, headers: { get: () => null }, text: async () => '#EXTM3U\n' }; };
        const P = S.loadProviders();
        const providers = { ongjin: { ...P.ongjin, items: P.ongjin.items.filter((i) => ['oj9', 'oj10'].includes(i.cctvId)) }, jeju_etc: P.jeju_etc };
        const c = S.createChecker({ fetchFn: f, now: () => NOW, providers, log() {} });
        const snap = await c.runOnce();
        assert.ok(asked.includes('http://218.148.169.193:1935/live/10.stream/playlist.m3u8') && asked.includes('http://123.140.197.51/stream/33/play.m3u8'), asked.join(' '));
        assert.ok(asked.every((u) => !u.includes('/api/cctv-relay/')), '중계 주소로 묻지 않는다');
        assert.deepStrictEqual(Object.keys(snap.down), ['ongjin:oj9']);
    });
    await check('K 한 바퀴 — 해상은 곳마다 사진 주소(eng_cd·stn_id)를 묻고, 교량은 목록을 한 번만 받는다 · 밤에 사진 없는 곳은 금지 표시 목록에 든다', async () => {
        const f = fakeFetch([
            [/vs\/cctv\/img\?eng_cd=ULLD&stn_id=6020146$/, () => res(200, kmaImg('/r/ULLD_20261206005000001.jpg'))],
            [/vs\/cctv\/img\?eng_cd=&stn_id=44007$/, () => res(200, KMA_NONE)],
            [/bridge-cctv\/list$/, () => res(200, JSON.stringify({ code: '0000', data: [{ svc: [
                { eng_nm: 'A_1', img_file_nm: '/b/bridge_A_1_202612060050.jpg', img_file_time: '2026-12-05T15:50:00.000+00:00' },
                { eng_nm: 'A_2', img_file_nm: '/b/bridge_A_2_202612010500.jpg', img_file_time: '2026-11-30T20:00:00.000+00:00' }] }] }))]
        ]);
        const c = S.createChecker({ fetchFn: f, now: () => NOW, reportsFile: null, log: () => {}, providers: {
            kma_sea: { type: 'kma', items: [{ cctvId: '6020146', engCd: 'ULLD' }, { cctvId: '44007', engCd: '' }] },
            kma_bridge: { type: 'kma', items: [{ cctvId: 'A_1' }, { cctvId: 'A_2' }] } } });
        const snap = await c.runOnce();
        assert.deepStrictEqual(Object.keys(snap.down).sort(), ['kma_bridge:A_2', 'kma_sea:44007']);
        assert.ok(snap.stale['kma_bridge:A_2'] && !snap.stale['kma_sea:44007'], '멈춘 시각은 사진이 오래된 곳만');
        assert.strictEqual(f.calls.filter((u) => /bridge-cctv\/list/.test(u)).length, 1, '교량 목록은 한 번만');
        await c.runOnce();
        assert.strictEqual(f.calls.filter((u) => /bridge-cctv\/list/.test(u)).length, 2, '다음 바퀴엔 새로 받는다');
    });
    await check('K2 기상청만 10분마다(runKma) — 전체 바퀴 전엔 안 함 · 기상청 결과만 바꾸고 다른 기관 금지 표시는 그대로 (2026-12-10)', async () => {
        let night = false;
        const f = fakeFetch([
            [/vs\/cctv\/img\?eng_cd=&stn_id=44095$/, () => { return res(200, night ? KMA_NONE : kmaImg('/r/X_20261206005000001.jpg')); }],
            [/vs\/cctv\/img\?eng_cd=&stn_id=44007$/, () => res(200, kmaImg('/r/Y_20261206005000001.jpg'))],   // 늘 사진 있는 곳(한 곳도 정상이 없으면 「모름」이 되므로)
            [/oj9\.stream/, () => res(404, '')]
        ]);
        const c = S.createChecker({ fetchFn: f, now: () => NOW, reportsFile: null, log: () => {}, retryMs: 0, providers: {
            ongjin: { type: 'hls', streamUrl: (id) => '/api/cctv-relay/ongjin/live/' + String(id).replace('oj', '') + '.stream/playlist.m3u8', items: [{ cctvId: 'oj9' }] },
            kma_sea: { type: 'kma', items: [{ cctvId: '44095', engCd: '' }, { cctvId: '44007', engCd: '' }] } } });
        assert.strictEqual(await c.runKma(), null, '전체 바퀴 전엔 하지 않는다');
        const s1 = await c.runOnce();
        assert.ok(!s1.down['kma_sea:44095'], '낮엔 정상');
        night = true;
        const s2 = await c.runKma();
        assert.ok(s2.down['kma_sea:44095'], '밤이 되자 10분 점검에서 금지 표시');
        assert.strictEqual(s2.down['ongjin:oj9'], s1.down['ongjin:oj9'], '다른 기관 결과는 그대로');
        assert.ok(s2.kmaCheckedAt && s2.checkedAt === s1.checkedAt);
        assert.ok(c.snapshot().down['kma_sea:44095'], '앱에 주는 목록에도 반영');
        night = false;
        assert.ok(!(await c.runKma()).down['kma_sea:44095'], '사진이 돌아오면 풀린다');
    });

    // ── E. 실제 목록 · 응답 주소 · 운영에서만 ──
    await check('E 실제 목록(cctv1.js) — 아홉 기관(제주 2026-12-08 · 기상청 해상·교량 2026-12-09) · 점검기가 기대는 모양(해무 obsName · 거제 streamUrl · 부산 cctvId 문자열)', async () => {
        const P = S.loadProviders();
        assert.deepStrictEqual(Object.keys(P).sort(), ['busan', 'coastal', 'geoje', 'jeju', 'jeju_etc', 'kbs', 'kma_bridge', 'kma_sea', 'ongjin', 'seafog']);
        assert.ok(P.kma_sea.items.length === 125 && P.kma_bridge.items.length === 52, '기상청 해상 125 · 교량 52(2026-12-09 목록)');
        assert.ok(P.kma_sea.items.every((i) => typeof i.cctvId === 'string' && typeof i.engCd === 'string'), '해상 stn_id·eng_cd');
        assert.ok(P.seafog.items.filter((i) => /^(SF|DT)_\d{4}$/.test(i.khoaCode)).length === 13, '해양조사원 공식 13곳 관측소 코드(2026-12-09)');
        assert.deepStrictEqual(P.seafog.items.filter((i) => i.khoaPath).map((i) => i.khoaPath), ['Jindo', 'SeaFog_Haeundae', 'Mukho', 'Moseulpo'], '공식 목록 밖 4곳(사용자 「3곳 넣어,해운대도 넣고」)');
        assert.strictEqual(P.seafog.items.length, 17);
        assert.ok(P.seafog.items.filter((i) => i.obsName).length === 9, '사진 obsName 은 해무관측소 9곳');
        assert.ok(P.ongjin.items.length === 88 && P.ongjin.items.every((i) => /^oj\d+$/.test(i.cctvId)), '옹진 88곳 oj+영상번호(2026-12-09)');
        assert.strictEqual(P.busan.items.length, 55, '부산 55곳(7곳 추가 2026-12-09)');
        assert.ok(P.geoje.type === 'hls' && /^https:\/\//.test(P.geoje.streamUrl(P.geoje.items[0].cctvId)));
        assert.ok(P.busan.items.every((i) => typeof i.cctvId === 'string' && i.cctvId.length));
        assert.ok(P.coastal.items.every((i) => /^\d+$/.test(String(i.cctvId))));
        assert.deepStrictEqual(S.SKIP, {}, '옹진·제주도 점검한다(2026-12-09 「점검에 넣자」)');
    });
    await check('E 개발·시험 서버에서는 켜지지 않는다(바깥에 요청하지 않는다) · server.js 가 start 를 부른다', async () => {
        assert.strictEqual(S.createChecker({ fetchFn: fakeFetch([]), providers: {} }).start(), false);
        assert.ok(/require\('\.\/services\/cctv_status'\)\.start\(\)/.test(fs.readFileSync(path.join(root, 'local_server/server.js'), 'utf8')));
    });
    await check('E GET /api/cctv-status — 한 번도 안 돌았으면 { ok:true, checkedAt:null, down:{} } · POST /api/cctv-report 잘못된 신고는 400', async () => {
        const app = express(); app.use(require('../routes/cctv_seafog'));
        const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r));
        try {
            const r = await fetch('http://127.0.0.1:' + srv.address().port + '/api/cctv-status'), j = await r.json();
            assert.deepStrictEqual(j, { ok: true, checkedAt: null, providers: {}, down: {}, stale: {} });
            // POST /api/cctv-report — 잘못된 신고는 400(받는 신고는 파일을 쓰므로 여기서 보내지 않는다 — 위 H 가 점검기로 본다)
            const post = (b) => fetch('http://127.0.0.1:' + srv.address().port + '/api/cctv-report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((x) => x.status);
            assert.deepStrictEqual([await post({ key: 'kbs:9986', ok: false, code: 404 }), await post({ key: 'geoje:101693', ok: false }), await post({})], [400, 400, 400]);
        } finally { srv.close(); }
    });

    // ── F. 화면 ──
    if (!chromium) console.log('playwright 없음 — 화면 검사 건너뜀');
    else {
        let browser, server;
        try {
            let status = { ok: true, checkedAt: new Date(NOW).toISOString(), providers: {}, down: { 'coastal:55': '사진이 352시간째 그대로' }, stale: { 'coastal:55': '2026-11-20T23:38:13.000Z' } }, fail503 = false;
            const reports = [];
            const app = express();
            app.get('/', (req, r) => r.sendFile(path.join(root, 'client/index2.html')));
            app.get('/api/cctv-status', (req, r) => (fail503 ? r.status(503).json({}) : r.json(status)));
            app.post('/api/cctv-report', express.json(), (req, r) => { reports.push(req.body); r.json({ ok: true }); });
            // 가짜 거제 영상 주소 — 404 · 재생목록 아님 · 끊음 · 답 안 함
            app.get('/fake-hls/404/:id', (req, r) => r.status(404).send('no'));
            app.get('/fake-hls/notlist/:id', (req, r) => r.status(200).send('<html>not a playlist</html>'));
            app.get('/fake-hls/reset/:id', (req, r) => req.socket.destroy());
            app.get('/fake-hls/hang/:id', () => { /* 답하지 않는다 */ });
            app.use(express.static(path.join(root, 'client')));
            app.use('/api', (req, r) => r.status(404).json({ ok: false }));
            server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
            const base = 'http://127.0.0.1:' + server.address().port;
            const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
            browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
            /** 앱을 열고 CCTV 를 켠 뒤, CCTV 레이어의 그리기 함수로 두 지점(영진 55·초도 60)의 마커 모양을 읽는다. */
            const open = async () => {
                const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await ctx.newPage();
                await page.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
                await page.goto(base + '/');
                await page.waitForFunction(() => typeof window.switchMainTab === 'function');
                await page.evaluate(() => document.querySelector('.tab-btn[data-target="ocean-map-section"]').click());
                await page.waitForFunction(() => typeof window.getOceanMap === 'function' && window.getOceanMap(), null, { timeout: 15000 });
                await page.waitForTimeout(1500);
                await page.evaluate(() => document.getElementById('ocean-cctv-toggle-btn').click());
                await page.waitForTimeout(1500);
                const shapes = await page.evaluate(() => {
                    const probe = (id) => new ol.Feature({ geometry: new ol.geom.Point([0, 0]), providerKey: 'coastal', cctvId: id, name: '시험' });
                    let fn = null;
                    window.getOceanMap().getLayers().forEach((l) => {
                        // CCTV 레이어 = CCTV 피처(cctvId·providerKey)를 담은 층 — 2026-12-10 부터 보통 마커가 말풍선 그림이라 카메라 그림 파일로는 못 찾는다
                        const sf = l.getStyleFunction && l.getStyleFunction(), src = l.getSource && l.getSource(); if (!sf || fn || !src || !src.getFeatures) return;
                        if (src.getFeatures().some((f) => f.get('cctvGroup') || (f.get('providerKey') && f.get('cctvId') != null))) fn = sf;
                    });
                    if (!fn) return null;
                    const read = (id) => fn(probe(id), 100).map((s) => {
                        const im = s.getImage(); if (!im) return null;
                        const stroke = im.getStroke && im.getStroke(), fill = im.getFill && im.getFill();
                        // 말풍선 그림이면 빨간(#ef4444 근처) 화소 수를 센다 — 안 나옴(D안)은 빨간 테두리·사선이 있다
                        let red = 0; const cv = im.getSrc && im.getImage && im.getImage(1);
                        if (cv && cv.getContext) { const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; for (let i = 0; i < px.length; i += 4) if (px[i] > 200 && px[i + 1] < 110 && px[i + 2] < 110 && px[i + 3] > 200) red++; }
                        return { kind: im.getSrc ? 'icon' : (im.getPoints && im.getPoints() === 2 ? 'line' : 'circle'), stroke: stroke ? stroke.getColor() : null, fill: fill ? fill.getColor() : null, radius: im.getRadius ? im.getRadius() : null, red };
                    }).filter(Boolean);
                    return { down: read(55), normal: read(60) };
                });
                await ctx.close(); return shapes;
            };
            await check('F 목록에 있는 CCTV — 빨간 테두리 말풍선(시안 D안 2026-12-10) · 목록에 없는 CCTV 는 보통 남색 말풍선(빨간 화소 없음)', async () => {
                const s = await open(); assert.ok(s, 'CCTV 레이어를 못 찾음');
                assert.deepStrictEqual(s.down.map((x) => x.kind), ['circle', 'icon'], JSON.stringify(s.down));   // 누름 영역 + 말풍선 그림
                assert.deepStrictEqual(s.normal.map((x) => x.kind), ['circle', 'icon'], JSON.stringify(s.normal));
                assert.ok(s.down[1].red > 50, '안 나옴 말풍선에 빨간 테두리·사선이 없다: ' + s.down[1].red);
                assert.strictEqual(s.normal[1].red, 0, '보통 말풍선에 빨간색');
            });
            /** 앱을 열고 CCTV 를 켠 뒤 창 하나를 연다. after(page) 로 창에서 더 할 일. @returns {Promise<any>} */
            const withPopup = async (data, after) => {
                const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' }), page = await ctx.newPage();
                await page.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
                await page.goto(base + '/');
                await page.waitForFunction(() => typeof window.switchMainTab === 'function' && typeof window.showCctvPopup === 'function');
                await page.evaluate(() => document.querySelector('.tab-btn[data-target="ocean-map-section"]').click());
                await page.waitForFunction(() => typeof window.getOceanMap === 'function' && window.getOceanMap(), null, { timeout: 15000 });
                await page.waitForTimeout(1200);
                await page.evaluate(() => document.getElementById('ocean-cctv-toggle-btn').click());
                await page.waitForFunction(() => typeof window.cctvStaleSince === 'function');
                await page.waitForTimeout(800);
                await page.evaluate((d) => window.showCctvPopup(d), data);
                try { return await after(page); } finally { await ctx.close(); }
            };
            await check('G 멈춘 사진 창 — 「11월 21일 08:38에 멈춘 사진입니다」(기기 시간대가 달라도 KST) · 멈추지 않은 곳은 안 뜬다', async () => {
                fail503 = false;
                const t = await withPopup({ providerKey: 'coastal', cctvId: 55, name: '영진', subtitle: '강원 강릉', cameraCount: 1 },
                    (page) => page.evaluate(() => { const e = document.querySelector('#cctv-modal-backdrop .cctv-stale-notice'); return e ? e.textContent.trim() : null; }));
                assert.strictEqual(t, '11월 21일 08:38에 멈춘 사진입니다');
                const t2 = await withPopup({ providerKey: 'coastal', cctvId: 60, name: '초도', subtitle: '강원 고성', cameraCount: 1 },
                    (page) => page.evaluate(() => !!document.querySelector('#cctv-modal-backdrop .cctv-stale-notice')));
                assert.strictEqual(t2, false);
            });
            const geoje = (kind) => ({ providerKey: 'geoje', cctvId: 101693, name: '시험', subtitle: '', streamUrl: base + '/fake-hls/' + kind + '/101693' });
            await check('H 앱 신고 — 거제 서버가 404 로 거절 → {ok:false, code:404} 한 번 · 재생목록 아님 → parse', async () => {
                reports.length = 0;
                await withPopup(geoje('404'), (page) => page.waitForTimeout(6000));
                assert.deepStrictEqual(reports, [{ key: 'geoje:101693', ok: false, code: 404 }]);
                reports.length = 0;
                await withPopup(geoje('notlist'), (page) => page.waitForTimeout(6000));
                assert.deepStrictEqual(reports, [{ key: 'geoje:101693', ok: false, code: 'parse' }]);
            });
            await check('H 앱 신고 — 접속이 끊김(코드 없음)은 알리지 않는다(휴대폰 통신 탓일 수 있다)', async () => {
                reports.length = 0;
                await withPopup(geoje('reset'), (page) => page.waitForTimeout(8000));
                assert.deepStrictEqual(reports, []);
            });
            await check('H 앱 신고 — 재생이 시작되면(playing) {ok:true} 한 번 · 거제가 아닌 영상은 알리지 않는다', async () => {
                reports.length = 0;
                await withPopup(geoje('hang'), async (page) => { await page.evaluate(() => { const v = document.getElementById('cctv-modal-video'); v.dispatchEvent(new Event('playing')); v.dispatchEvent(new Event('playing')); }); await page.waitForTimeout(800); });
                assert.deepStrictEqual(reports, [{ key: 'geoje:101693', ok: true }]);
                reports.length = 0;
                await withPopup({ ...geoje('404'), providerKey: 'other' }, (page) => page.waitForTimeout(5000));
                assert.deepStrictEqual(reports, []);
            });
            await check('F 목록을 못 받으면(503) — 전부 보통 마커(모르는 것을 안 나온다고 그리지 않는다)', async () => {
                fail503 = true;
                const s = await open(); assert.ok(s, 'CCTV 레이어를 못 찾음');
                assert.ok(!s.down.some((x) => x.stroke || x.red), JSON.stringify(s.down));   // 빨간 테두리 말풍선이 아니다
            });
        } catch (e) {
            console.error('❌ 화면 시험 준비 실패', e && e.message); fail++;
        } finally {
            if (browser) await browser.close();
            if (server) server.close();
        }
    }

    console.log('\n' + pass + ' PASS / ' + fail + ' FAIL');
    process.exit(fail ? 1 : 0);   // routes/cctv_seafog.js 의 수집 예약(cron)이 프로세스를 붙잡는다 — 끝났으면 끈다
})();
