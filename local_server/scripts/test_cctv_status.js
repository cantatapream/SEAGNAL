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
const res = (status, text, lastModified) => ({ status, headers: { get: (k) => (k === 'last-modified' ? (lastModified || null) : null) }, text: async () => text || '' });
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
        busan: { type: 'iframe', items: [{ cctvId: 'A1,A2' }, { cctvId: 'B1,B2' }, { cctvId: 'C1' }] },
        seafog: { type: 'seafog', items: [{ cctvId: 9001, obsName: '대산항' }, { cctvId: 9002, obsName: '인천항' }] }
    };
    const seafogSource = () => ({ lastUpdated: new Date(NOW - 5 * M).toISOString(), stations: { '대산항': [{ imgDt: '2026-12-06 00:30' }], '인천항': [{ imgDt: '2026-12-05 12:00' }] } });
    const baseRules = [
        [/camera\/60_0/, () => res(200, '', gmt(2 * M))], [/camera\/55_0/, () => res(200, '', gmt(352 * H))],
        [/camera\/62_0/, () => res(200, '', gmt(100 * H))], [/camera\/62_1/, () => res(200, '', gmt(3 * M))],
        [/cctvShare\?cctvId=32003/, () => res(500, '페이지를 찾을 수 없습니다')], [/cctvShare\?cctvId=(\d+)/, (u) => res(200, KBS_PAGE(u.match(/cctvId=(\d+)/)[1]))],
        [/play\/hls\/A1\//, () => res(404)], [/play\/hls\/A2\//, () => res(200, '#EXTM3U')],
        [/play\/hls\/B\d\//, () => res(404)], [/play\/hls\/C1\//, () => res(200, '#EXTM3U')]
    ];
    let snap, f;
    await check('D 한 바퀴 전 — 점검 시각 없음·목록 빔', async () => {
        const c = S.createChecker({ fetchFn: fakeFetch([]), now: () => NOW, providers, log() {} });
        assert.deepStrictEqual(c.snapshot(), { checkedAt: null, providers: {}, down: {} });
    });
    await check('D 한 바퀴 — 안 나오는 곳만 목록에 든다', async () => {
        f = fakeFetch(baseRules.concat([[/cctvRequest\//, () => res(500, '{"status":"error"}')]]));
        const c = S.createChecker({ fetchFn: f, now: () => NOW, providers, seafogSource, log() {} });
        snap = await c.runOnce();
        assert.deepStrictEqual(Object.keys(snap.down).sort(), ['busan:B1,B2', 'coastal:55', 'kbs:32003', 'seafog:9002']);
        assert.strictEqual(snap.checkedAt, new Date(NOW).toISOString());
    });
    await check('D 옹진군은 묻지 않는다(사용자 결정 — 보통 마커) · 결과에도 없다', async () => {
        assert.ok(!f.calls.some((u) => /218\.148|ongjin/.test(u)), '옹진군에 요청함');
        assert.strictEqual(snap.providers.ongjin, undefined);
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

    // ── E. 실제 목록 · 응답 주소 · 운영에서만 ──
    await check('E 실제 목록(cctv1.js) — 여섯 기관 · 점검기가 기대는 모양(해무 obsName · 거제 streamUrl · 부산 cctvId 문자열)', async () => {
        const P = S.loadProviders();
        assert.deepStrictEqual(Object.keys(P).sort(), ['busan', 'coastal', 'geoje', 'kbs', 'ongjin', 'seafog']);
        assert.ok(P.seafog.items.every((i) => i.obsName), '해무 obsName');
        assert.ok(P.geoje.type === 'hls' && /^https:\/\//.test(P.geoje.streamUrl(P.geoje.items[0].cctvId)));
        assert.ok(P.busan.items.every((i) => typeof i.cctvId === 'string' && i.cctvId.length));
        assert.ok(P.coastal.items.every((i) => /^\d+$/.test(String(i.cctvId))));
        assert.strictEqual(S.SKIP.ongjin, true);
    });
    await check('E 개발·시험 서버에서는 켜지지 않는다(바깥에 요청하지 않는다) · server.js 가 start 를 부른다', async () => {
        assert.strictEqual(S.createChecker({ fetchFn: fakeFetch([]), providers: {} }).start(), false);
        assert.ok(/require\('\.\/services\/cctv_status'\)\.start\(\)/.test(fs.readFileSync(path.join(root, 'local_server/server.js'), 'utf8')));
    });
    await check('E GET /api/cctv-status — 한 번도 안 돌았으면 { ok:true, checkedAt:null, down:{} }', async () => {
        const app = express(); app.use(require('../routes/cctv_seafog'));
        const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r));
        try {
            const r = await fetch('http://127.0.0.1:' + srv.address().port + '/api/cctv-status'), j = await r.json();
            assert.deepStrictEqual(j, { ok: true, checkedAt: null, providers: {}, down: {} });
        } finally { srv.close(); }
    });

    // ── F. 화면 ──
    if (!chromium) console.log('playwright 없음 — 화면 검사 건너뜀');
    else {
        let browser, server;
        try {
            let status = { ok: true, checkedAt: new Date(NOW).toISOString(), providers: {}, down: { 'coastal:55': '사진이 352시간째 그대로' } }, fail503 = false;
            const app = express();
            app.get('/', (req, r) => r.sendFile(path.join(root, 'client/index2.html')));
            app.get('/api/cctv-status', (req, r) => (fail503 ? r.status(503).json({}) : r.json(status)));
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
                        const sf = l.getStyleFunction && l.getStyleFunction(); if (!sf || fn) return;
                        let st; try { st = sf(probe(60), 100); } catch (e) { return; }
                        if (Array.isArray(st) && st.some((s) => s.getImage && s.getImage() && s.getImage().getSrc && /cctv_image/.test(s.getImage().getSrc() || ''))) fn = sf;
                    });
                    if (!fn) return null;
                    const read = (id) => fn(probe(id), 100).map((s) => {
                        const im = s.getImage(); if (!im) return null;
                        const stroke = im.getStroke && im.getStroke(), fill = im.getFill && im.getFill();
                        return { kind: im.getSrc ? 'icon' : (im.getPoints && im.getPoints() === 2 ? 'line' : 'circle'), stroke: stroke ? stroke.getColor() : null, fill: fill ? fill.getColor() : null, radius: im.getRadius ? im.getRadius() : null };
                    }).filter(Boolean);
                    return { down: read(55), normal: read(60) };
                });
                await ctx.close(); return shapes;
            };
            await check('F 목록에 있는 CCTV — 채우지 않은 빨간 원 + 대각선 + CCTV 그림 · 목록에 없는 CCTV 는 종전 마커 그대로', async () => {
                const s = await open(); assert.ok(s, 'CCTV 레이어를 못 찾음');
                const ring = s.down.find((x) => x.kind === 'circle' && x.stroke);
                assert.ok(ring, '빨간 원 없음: ' + JSON.stringify(s.down));
                assert.deepStrictEqual([ring.stroke, ring.fill], ['#ef4444', null]);   // 채우지 않는다
                assert.ok(s.down.some((x) => x.kind === 'line' && x.stroke === '#ef4444'), '대각선 없음');
                assert.ok(s.down.some((x) => x.kind === 'icon'), 'CCTV 그림 없음');
                assert.ok(!s.normal.some((x) => x.stroke), '보통 마커에 빨간 선: ' + JSON.stringify(s.normal));
                assert.deepStrictEqual(s.normal.map((x) => x.kind), ['circle', 'icon']);
            });
            await check('F 목록을 못 받으면(503) — 전부 보통 마커(모르는 것을 안 나온다고 그리지 않는다)', async () => {
                fail503 = true;
                const s = await open(); assert.ok(s, 'CCTV 레이어를 못 찾음');
                assert.ok(!s.down.some((x) => x.stroke), JSON.stringify(s.down));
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
