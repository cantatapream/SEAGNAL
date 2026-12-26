/**
 * ============================================================================
 * 파일명: local_server/scripts/test_cctv_relay.js
 * 역할  : http CCTV 영상 중계(routes/cctv_relay.js)와 앱 쪽 되돌림(cctv4.js _showRelayNotice)을 본다(2026-12-09).
 *         + 옹진 중계·옛 옹진 즐겨찾기 안내·해양조사원 실시간 영상(_initKhoaLive)의 창 동작(2026-12-09).
 *         ①아무 주소나 받아 주지 않는다 ②재생목록 안의 주소를 중계 주소로 바꾼다 ③같은 조각은 한 번만 받는다
 *         ④받아 줄 수 없는 곳으로의 넘겨주기는 따라가지 않는다 ⑤중계가 안 되면 앱이 「새 창」 안내로 돌아간다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/routes/cctv_relay.js · client/js/ocean-map/cctv/cctv1.js(jeju) · cctv4.js(_initCctvHlsPlayer · _showRelayNotice · _initKhoaLive)
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사 — 바깥 호출 없음(가짜 fetch · 로컬 서버 · 로컬 Chromium).
 * [실행] NODE_PATH=<playwright 가 있는 node_modules> node local_server/scripts/test_cctv_relay.js
 * ============================================================================
 */
'use strict';
const assert = require('assert'), path = require('path'), http = require('http'), fs = require('fs'), express = require('express');
const root = path.join(__dirname, '../..');
const R = require('../routes/cctv_relay');
const T = R._test;
let pass = 0, fail = 0;
/** 사례 하나. @param {string} name @param {Function} fn [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, '—', String(e && e.message).slice(0, 600)); fail++; } }

const J = 'http://59.8.86.94:8080/media/api/v1/hls/vurix/192871/';
/** 가짜 응답. @returns {object} */
const res = (status, body, headers = {}) => ({ status, headers: { get: (k) => headers[k.toLowerCase()] || null }, arrayBuffer: async () => Buffer.from(body || '') });

(async () => {
    await check('① 받아 주는 곳 — 제주 영상 서버의 정해진 경로 앞부분만 · 다른 서버·다른 경로·「..」로 빠져나가기·다른 기관 이름은 거절', async () => {
        assert.ok(T.allowed('jeju', J + '100001/0/0'));
        assert.strictEqual(T.allowed('jeju', 'http://59.8.86.94:8080/etc/passwd'), null);
        assert.strictEqual(T.allowed('jeju', 'http://evil.example/media/api/v1/hls/vurix/192871/1'), null);
        assert.strictEqual(T.allowed('jeju', 'http://59.8.86.94:9999/media/api/v1/hls/vurix/192871/1'), null, '다른 포트');
        assert.strictEqual(T.upstreamOf('jeju', '/media/api/v1/hls/vurix/192871/../../../../etc/passwd', ''), null);
        assert.strictEqual(T.upstreamOf('nope', '/media/api/v1/hls/vurix/192871/1', ''), null);
        assert.strictEqual(T.upstreamOf('jeju', '/media/api/v1/hls/vurix/192871/100001/0/0', '?a=1').href, J + '100001/0/0?a=1');
    });

    await check('② 재생목록 바꿔 쓰기 — 상대 주소·/로 시작하는 주소·전체 주소·URI="…" 를 중계 주소로 · 받아 줄 수 없는 주소는 그대로', async () => {
        const text = ['#EXTM3U', '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"', '#EXTINF:2.0,', 'seg_1.ts', '/media/api/v1/hls/vurix/192871/100001/0/seg_2.ts?t=9', J + '100001/0/seg_3.ts', 'http://other.example/x.ts', ''].join('\n');
        const out = T.rewritePlaylist('jeju', text, J + '100001/0/0').split('\n');
        const P = '/api/cctv-relay/jeju/media/api/v1/hls/vurix/192871/100001/0/';
        assert.strictEqual(out[1], '#EXT-X-KEY:METHOD=AES-128,URI="' + P + 'key.bin"');
        assert.strictEqual(out[3], P + 'seg_1.ts');
        assert.strictEqual(out[4], P + 'seg_2.ts?t=9');
        assert.strictEqual(out[5], P + 'seg_3.ts');
        assert.strictEqual(out[6], 'http://other.example/x.ts');
        assert.ok(T.isPlaylist('', Buffer.from('#EXTM3U\n')) && T.isPlaylist('application/vnd.apple.mpegurl', Buffer.from('x')) && !T.isPlaylist('video/mp2t', Buffer.from('G@')));
    });

    await check('③ 같은 조각은 한 번만 — 동시에 셋이 와도 기관 서버에 한 번 · 60초 안에 또 와도 한 번 · 재생목록은 1초 지나면 새로', async () => {
        let t = 1000; const calls = [];
        const fetchFn = async (u) => { calls.push(u); await new Promise((r) => setTimeout(r, 20)); return /\.ts$/.test(u) ? res(200, 'TSDATA', { 'content-type': 'video/mp2t' }) : res(200, '#EXTM3U\nseg.ts\n', { 'content-type': 'application/vnd.apple.mpegurl' }); };
        const relay = T.createRelay({ fetchFn, now: () => t });
        const seg = new URL(J + '1/0/seg.ts');
        const three = await Promise.all([relay.handle('jeju', seg), relay.handle('jeju', seg), relay.handle('jeju', seg)]);
        assert.ok(three.every((r) => r.status === 200 && r.body.toString() === 'TSDATA' && r.ct === 'video/mp2t'));
        t += 30000; await relay.handle('jeju', seg);
        assert.strictEqual(calls.filter((u) => /seg\.ts$/.test(u)).length, 1);
        t += 31000; await relay.handle('jeju', seg);
        assert.strictEqual(calls.filter((u) => /seg\.ts$/.test(u)).length, 2, '60초 지나면 새로');
        const list = new URL(J + '1/0/0');
        const a = await relay.handle('jeju', list); await relay.handle('jeju', list);
        assert.strictEqual(a.ct, 'application/vnd.apple.mpegurl');
        assert.ok(/\/api\/cctv-relay\/jeju\/.*\/1\/0\/seg\.ts/.test(a.body.toString()), a.body.toString());
        assert.strictEqual(calls.filter((u) => /\/0\/0$/.test(u)).length, 1);
        t += 1500; await relay.handle('jeju', list);
        assert.strictEqual(calls.filter((u) => /\/0\/0$/.test(u)).length, 2);
    });

    await check('④ 넘겨주기(3xx) — 받아 주는 곳이면 따라가고 그 주소 기준으로 바꿔 쓴다 · 다른 서버로 보내면 502', async () => {
        const fetchFn = async (u) => {
            if (u.endsWith('/1/0/0')) return res(302, '', { location: '/media/api/v1/hls/vurix/192871/1/live/index.m3u8' });
            if (u.endsWith('/2/0/0')) return res(302, '', { location: 'http://evil.example/x.m3u8' });
            if (u.endsWith('/1/live/index.m3u8')) return res(200, '#EXTM3U\nc1.ts\n');
            return res(404, '');
        };
        const relay = T.createRelay({ fetchFn });
        const a = await relay.handle('jeju', new URL(J + '1/0/0'));
        assert.ok(a.body.toString().includes('/api/cctv-relay/jeju/media/api/v1/hls/vurix/192871/1/live/c1.ts'), a.body.toString());
        assert.strictEqual((await relay.handle('jeju', new URL(J + '2/0/0'))).status, 502);
        assert.strictEqual((await relay.handle('jeju', new URL(J + '3/0/0'))).status, 404, '기관 서버의 404 는 그대로');
    });

    await check('⑤ 경로 — 다른 기관 이름은 404(기관 서버에 묻지 않는다) · 통계 주소는 카메라를 담지 않는다', async () => {
        const app = express(); app.use(R);
        const srv = app.listen(0); const port = srv.address().port;
        const get = (p) => new Promise((ok) => http.get({ port, path: p }, (r) => { let b = ''; r.on('data', (c) => { b += c; }); r.on('end', () => ok({ status: r.statusCode, body: b })); }));
        try {
            assert.strictEqual((await get('/api/cctv-relay/evil/media/api/v1/hls/vurix/192871/1/0/0')).status, 404);
            assert.strictEqual((await get('/api/cctv-relay/jeju/etc/passwd')).status, 404);
            const s = await get('/api/cctv-relay-stats');
            assert.strictEqual(s.status, 200);
            assert.deepStrictEqual(Object.keys(JSON.parse(s.body)).sort(), ['cacheBytes', 'cacheEntries', 'ok', 'servedBytes', 'upstreamCount']);
        } finally { srv.close(); }
    });

    await check('⑥ 앱 목록 — 제주는 중계 주소로 재생(hls) · 실패 때 열 제주 화면 주소가 있다 · server.js 가 이 경로를 등록한다', async () => {
        const P = new Function('window', fs.readFileSync(path.join(root, 'client/js/ocean-map/cctv/cctv1.js'), 'utf8') + '\n;return CCTV_PROVIDERS;')({});
        assert.strictEqual(P.jeju.type, 'hls');
        assert.strictEqual(P.jeju.streamUrl(100001), '/api/cctv-relay/jeju/media/api/v1/hls/vurix/192871/100001/0/0');
        assert.ok(P.jeju.items.every((it) => T.upstreamOf('jeju', P.jeju.streamUrl(it.cctvId).replace('/api/cctv-relay/jeju', ''), '')), '12곳 모두 받아 주는 범위');
        assert.ok(/^http:\/\/bangjae\.jeju\.go\.kr\//.test(P.jeju.pageUrl));
        assert.ok(/require\('\.\/routes\/cctv_relay'\)/.test(fs.readFileSync(path.join(root, 'local_server/server.js'), 'utf8')));
    });

    await check('⑧ 독립 검토 반영(경로) — 두 번 감싼 「..」 404 · 재생목록에 안 나온 주소 404 · 처음 주소에 물음표 404 · 영상 아닌 형식은 octet-stream+nosniff · CORS 머리글 없음', async () => {
        const calls = [], realFetch = global.fetch;
        global.fetch = async (u) => {
            calls.push(u);
            if (/\/100001\/0\/0$/.test(u)) return new Response('#EXTM3U\n#EXTINF:2,\nseg_a.ts\nevil.html\n', { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' } });
            if (/evil\.html$/.test(u)) return new Response('<script>alert(1)</script>', { status: 200, headers: { 'content-type': 'text/html' } });
            return new Response('TS', { status: 200, headers: { 'content-type': 'video/mp2t' } });
        };
        const app = express(); app.use(require('cors')()); app.use(R);
        const srv = app.listen(0); const port = srv.address().port;
        const get = (p) => new Promise((ok) => http.get({ port, path: p, headers: { Origin: 'http://other.example' } }, (r) => { let b = ''; r.on('data', (c) => { b += c; }); r.on('end', () => ok({ status: r.statusCode, body: b, h: r.headers })); }));
        const B = '/api/cctv-relay/jeju/media/api/v1/hls/vurix/192871/';
        try {
            assert.strictEqual((await get(B + '%252e%252e%252f%252e%252e%252fadmin')).status, 404);
            assert.strictEqual((await get(B + '100001/%2e%2e/x')).status, 404);
            assert.strictEqual((await get(B + '100001/0/seg_a.ts')).status, 404, '재생목록을 받기 전에는 조각도 404');
            assert.strictEqual((await get(B + '100001/0/0?x=1')).status, 404, '처음 주소에 물음표');
            assert.strictEqual((await get(B + '1234567/0/0')).status, 404, '카메라 번호 꼴이 아님');
            assert.strictEqual(calls.length, 0, '위 요청은 기관 서버에 가지 않는다');
            const pl = await get(B + '100001/0/0');
            assert.strictEqual(pl.status, 200);
            assert.ok(!pl.h['access-control-allow-origin'], 'CORS 머리글을 뗀다');
            assert.strictEqual(pl.h['x-content-type-options'], 'nosniff');
            const seg = await get(B + '100001/0/seg_a.ts');
            assert.strictEqual(seg.status, 200); assert.ok(/video\/mp2t/.test(seg.h['content-type']));
            const ev = await get(B + '100001/0/evil.html');
            assert.strictEqual(ev.status, 200); assert.ok(/application\/octet-stream/.test(ev.h['content-type']), ev.h['content-type']);
            assert.strictEqual((await get(B + '100001/0/other.ts')).status, 404, '재생목록에 없던 조각');
        } finally { srv.close(); global.fetch = realFetch; }
    });

    await check('⑨ 독립 검토 반영(자원) — 동시 요청 상한 503 · 큰 본문은 받는 중에 끊음 · 실패 답 5초 기억 · 넣은 직후에도 메모리 상한', async () => {
        let release; const gate = new Promise((r) => { release = r; });
        const relayA = T.createRelay({ fetchFn: async () => { await gate; return new Response('x', { status: 200 }); } });
        const many = []; for (let i = 0; i < 40; i++) many.push(relayA.handle('jeju', new URL(J + 'p' + i + '.ts')));
        const busy = await Promise.race([relayA.handle('jeju', new URL(J + 'q.ts')), new Promise((r) => setTimeout(() => r({ status: '상한 없음(기다림)' }), 300))]);
        assert.strictEqual(busy.status, 503);
        release(); const rs = await Promise.all(many);
        assert.strictEqual(rs.filter((r) => r.status === 503).length, 8, '32개 넘는 8개는 503');

        let pulled = 0;
        const big = () => new Response(new ReadableStream({ pull(c) { pulled++; if (pulled > 40) c.close(); else c.enqueue(new Uint8Array(1024 * 1024)); } }), { status: 200 });
        const relayB = T.createRelay({ fetchFn: async () => big() });
        assert.strictEqual((await relayB.handle('jeju', new URL(J + 'big.ts'))).status, 502);
        assert.ok(pulled <= 18, '16MB 근처에서 끊는다 — 받은 조각 ' + pulled);
        const relayC = T.createRelay({ fetchFn: async () => new Response('x', { status: 200, headers: { 'content-length': String(20 * 1024 * 1024) } }) });
        assert.strictEqual((await relayC.handle('jeju', new URL(J + 'cl.ts'))).status, 502, 'content-length 가 크면 받지 않는다');

        let t = 0, n = 0;
        const relayD = T.createRelay({ fetchFn: async () => { n++; return new Response('', { status: 503 }); }, now: () => t });
        for (let i = 0; i < 5; i++) assert.strictEqual((await relayD.handle('jeju', new URL(J + 'dead/0/0'))).status, 503);
        assert.strictEqual(n, 1, '5초 안에는 한 번만');
        t += 6000; await relayD.handle('jeju', new URL(J + 'dead/0/0'));
        assert.strictEqual(n, 2);

        const relayE = T.createRelay({ fetchFn: async () => new Response(Buffer.alloc(15 * 1024 * 1024), { status: 200, headers: { 'content-type': 'video/mp2t' } }) });
        const ten = []; for (let i = 0; i < 10; i++) ten.push(relayE.handle('jeju', new URL(J + 'm' + i + '.ts')));
        await Promise.all(ten);
        assert.ok(relayE.stats().cacheBytes <= 64 * 1024 * 1024, '넣은 직후 ' + relayE.stats().cacheBytes);
    });

    // ⑦ 앱 화면 — 중계가 502 를 주면 영상 자리가 「새 창」 안내로 바뀐다
    let chromium = null;
    try { ({ chromium } = require('playwright')); } catch (e) { try { ({ chromium } = require('playwright-core')); } catch (e2) { chromium = null; } }
    if (!chromium) { console.error('❌ ⑦ 화면 시험 — playwright 없음'); fail++; }
    else await check('⑦ 앱 창 — 중계가 안 되면(502) 영상 자리가 「새 창에서 「탑동」을 눌러 보세요」 + 제주 화면 버튼으로 바뀐다 · 화면 오류 0', async () => {
        const types = { '.js': 'text/javascript', '.css': 'text/css' };
        const srv = http.createServer((q, r) => {
            const u = new URL(q.url, 'http://x');
            if (u.pathname === '/t') { r.setHeader('content-type', 'text/html'); return r.end('<!doctype html><meta charset="utf-8"><div id="cctv-modal-backdrop" style="display:none"></div><script src="/assets/vendor/hls.js/hls.min.js"></script><script src="/js/ocean-map/cctv/cctv1.js"></script><script src="/js/ocean-map/cctv/cctv4.js"></script>'); }
            if (u.pathname.startsWith('/api/cctv-relay/')) { r.statusCode = 502; return r.end('upstream failed'); }
            fs.readFile(path.join(root, 'client', decodeURIComponent(u.pathname)), (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', types[path.extname(u.pathname)] || 'application/octet-stream'); r.end(d); });
        }).listen(0);
        const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
        const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
        try {
            const page = await browser.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
            await page.goto('http://127.0.0.1:' + srv.address().port + '/t');
            await page.evaluate(() => {
                const p = window.CCTV_PROVIDERS.jeju, it = p.items[0];
                window.showCctvPopup({ id: 'jeju-' + it.cctvId, cctvId: it.cctvId, name: it.name, subtitle: it.subtitle, providerKey: 'jeju', providerName: p.name, shareUrl: null, streamUrl: p.streamUrl(it.cctvId) });
            });
            await page.waitForFunction(() => /새 창에서/.test(document.getElementById('cctv-modal-backdrop').innerText), null, { timeout: 30000 });
            const r = await page.evaluate(() => ({ text: document.getElementById('cctv-modal-backdrop').innerText, video: !!document.getElementById('cctv-modal-video'), href: (document.querySelector('.cctv-ongjin-btn-primary') || {}).href }));
            assert.ok(/새 창에서 「탑동」을 눌러 보세요/.test(r.text) && /제주 재해위험지구 CCTV 열기/.test(r.text), r.text);
            assert.ok(!r.video, '영상 자리는 없어진다');
            assert.strictEqual(r.href, 'http://bangjae.jeju.go.kr/realtimeinfor/cctv/danger.htm');
            assert.strictEqual(errs.length, 0, errs.join(' / '));
        } finally { await browser.close(); srv.close(); }
    });

    await check('⑩ 옹진 중계(2026-12-09) — 처음 주소는 …/live/<번호>.stream/playlist.m3u8 꼴만 · 88곳 전부 받아 주는 범위 · 다른 경로·포트는 거절', async () => {
        const P = new Function('window', fs.readFileSync(path.join(root, 'client/js/ocean-map/cctv/cctv1.js'), 'utf8') + '\n;return CCTV_PROVIDERS;')({});
        assert.strictEqual(P.ongjin.type, 'hls');
        assert.strictEqual(P.ongjin.streamUrl('oj32'), '/api/cctv-relay/ongjin/live/32.stream/playlist.m3u8');
        const relay = T.createRelay({ fetchFn: async () => new Response('x') });
        for (const it of P.ongjin.items) {
            const m = P.ongjin.streamUrl(it.cctvId).match(/^\/api\/cctv-relay\/(ongjinb?)(\/.*)$/);
            const u = T.upstreamOf(m[1], m[2], '');
            assert.ok(u && relay.permitted(m[1], u), it.name);
        }
        assert.strictEqual(P.ongjin.streamUrl('oj100'), '/api/cctv-relay/ongjinb/live/100.stream/playlist.m3u8', '둘째 서버(.194) 카메라');
        assert.strictEqual(R.upstreamOfRelay('/api/cctv-relay/ongjinb/live/100.stream/playlist.m3u8'), 'http://218.148.169.194:1935/live/100.stream/playlist.m3u8');
        assert.strictEqual(P.ongjin.items.filter((i) => /ongjinb/.test(P.ongjin.streamUrl(i.cctvId))).length, 47, '둘째 서버 47곳(바다타임 지점별 화면 88곳 확인)');
        assert.ok(!relay.permitted('ongjinb', T.upstreamOf('ongjinb', '/live/32.stream/playlist.m3u8', '')), '첫째 서버 카메라 번호는 둘째 서버로 받지 않는다');
        assert.strictEqual(T.allowed('ongjin', 'http://218.148.169.193/content/channelView.hu?cctv_idx=2'), null, '80번 포트(화면)는 거절');
        assert.ok(!relay.permitted('ongjin', T.upstreamOf('ongjin', '/live/32.stream/other.m3u8', '')), '재생목록에 안 나온 주소');
        assert.ok(!relay.permitted('ongjin', T.upstreamOf('ongjin', '/live/9999.stream/playlist.m3u8', '')), '목록에 없는 번호(독립 검토 2026-12-09)');
        assert.ok(!relay.permitted('ongjin', T.upstreamOf('ongjin', '/live/0032.stream/playlist.m3u8', '')), '0 을 붙인 번호');
        assert.ok(!relay.permitted('jeju', T.upstreamOf('jeju', '/media/api/v1/hls/vurix/192871/100099/0/0', '')), '제주도 목록 밖 카메라는 거절');
        // 제주 서버의 실제 재생목록(운영에서 받은 것, 2026-12-09) — 조각은 /media/api/v1/ts/… 에 있다
        const jl = '#EXTM3U\n#EXTINF:1.115,\n/media/api/v1/ts/84f5f51c_0\n';
        assert.strictEqual(T.rewritePlaylist('jeju', jl, 'http://59.8.86.94:8080/media/api/v1/hls/vurix/192871/100001/0/0').split('\n')[2], '/api/cctv-relay/jeju/media/api/v1/ts/84f5f51c_0', '제주 조각 주소를 중계로 바꾼다');
        assert.strictEqual(T.allowed('jeju', 'http://59.8.86.94:8080/other/x'), null, '제주 서버의 /media/api/v1/ 밖은 거절');
        // 부산은 카메라가 2대인 지점(cctvId 「첫째,둘째」)의 둘째도 들어간다(2026-12-12 — 그 전에는 첫째만 넣어 [2] 가 늘 404 였다)
        const busanCams = P.busan.items.reduce((n, it) => n + String(it.cctvId).split(',').length, 0);
        assert.ok(busanCams > P.busan.items.length, '전제: 부산에 카메라 2대인 지점이 있다');
        assert.strictEqual(T.entryPathsFromProviders().size, P.ongjin.items.length + P.jeju.items.length + P.jeju_etc.items.length + busanCams);
        const two = P.busan.items.find((it) => String(it.cctvId).includes(',')).cctvId.split(',');
        assert.ok(T.entryPathsFromProviders().has('busan/play/hls/' + two[0].trim() + '/index.m3u8') && T.entryPathsFromProviders().has('busan/play/hls/' + two[1].trim() + '/index.m3u8'), '둘째 카메라도 받아 준다');
        const ids = P.ongjin.items.map((i) => i.cctvId);
        assert.strictEqual(new Set(ids).size, 88, 'cctvId 겹침 없음');
    });

    if (chromium) await check('⑪ 앱 창 — 옹진 중계 실패=「옹진군 재난 CCTV 열기」 · 제주 3곳 중계 실패=버튼 없는 안내 · 옛 옹진 즐겨찾기(숫자 번호)=「목록이 바뀌어」 · 해양조사원: 영상 주소 받으면 그 주소로 재생 · 공식 밖(진도)=지점 이름만 바꾼 주소 / 204+사진 있는 곳=사진 / 204+사진 없는 곳=안내', async () => {
        const types = { '.js': 'text/javascript', '.css': 'text/css' };
        const srv = http.createServer((q, r) => {
            const u = new URL(q.url, 'http://x');
            if (u.pathname === '/t') { r.setHeader('content-type', 'text/html'); return r.end('<!doctype html><meta charset="utf-8"><div id="cctv-modal-backdrop" style="display:none"></div><script src="/assets/vendor/hls.js/hls.min.js"></script><script src="/js/ocean-map/cctv/cctv1.js"></script><script src="/js/ocean-map/cctv/cctv4.js"></script>'); }
            if (u.pathname.startsWith('/api/cctv-relay/')) { r.statusCode = 502; return r.end('upstream failed'); }
            if (u.pathname === '/api/seafog-cctv') { r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify({ stations: {} })); }
            fs.readFile(path.join(root, 'client', decodeURIComponent(u.pathname)), (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', types[path.extname(u.pathname)] || 'application/octet-stream'); r.end(d); });
        }).listen(0);
        const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
        const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
        try {
            const page = await browser.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
            const LIVE = 'https://www.khoa.go.kr/SEAFOG/test/hls/khoa/SeaFog_Incheon/s.m3u8';
            await page.route('https://www.khoa.go.kr/**', (route) => {
                const u = route.request().url();
                if (/obsPostId=SF_0007$/.test(u)) return new Promise((ok) => setTimeout(ok, 2500)).then(() => route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' }, body: '' }));
                if (/obsPostId=SF_0003$/.test(u)) return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(LIVE) });
                if (/obsPostId=/.test(u)) return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' }, body: '' });
                return new Promise(() => {});   // 영상 재생목록은 답하지 않는다(재생 시도만 본다)
            });
            await page.route('https://www.geoje.go.kr/**', () => new Promise(() => {}));   // 거제 영상은 답하지 않는다(영상 자리가 그대로 남게)
            await page.goto('http://127.0.0.1:' + srv.address().port + '/t');
            const open = (key, it, extra) => page.evaluate(([key, it, extra]) => {
                const p = window.CCTV_PROVIDERS[key];
                window.showCctvPopup(Object.assign({ id: key + '-' + it.cctvId, cctvId: it.cctvId, name: it.name, subtitle: it.subtitle, providerKey: key, providerName: p.name, obsName: it.obsName || null, shareUrl: null, streamUrl: p.type === 'hls' ? p.streamUrl(it.cctvId) : null }, extra || {}));
            }, [key, it, extra]);
            const text = () => page.evaluate(() => document.getElementById('cctv-modal-backdrop').innerText);
            const P = await page.evaluate(() => ({ oj: window.CCTV_PROVIDERS.ongjin.items[0], sf: window.CCTV_PROVIDERS.seafog.items }));

            await open('ongjin', P.oj);
            await page.waitForFunction(() => /새 창에서/.test(document.getElementById('cctv-modal-backdrop').innerText), null, { timeout: 30000 });
            assert.ok(/옹진군 재난 CCTV 열기/.test(await text()), await text());
            assert.strictEqual(await page.evaluate(() => document.querySelector('.cctv-ongjin-btn-primary').href), 'http://218.148.169.193/');

            const js = await page.evaluate(() => window.CCTV_PROVIDERS.jeju_etc.items.find((i) => i.cctvId === 'js33'));
            await open('jeju_etc', js);
            await page.waitForFunction(() => /받을 수 없습니다/.test(document.getElementById('cctv-modal-backdrop').innerText), null, { timeout: 30000 });
            assert.ok(/제주공항/.test(await text()), await text());
            assert.ok(!(await page.evaluate(() => !!document.querySelector('.cctv-ongjin-btn-primary'))), '누리집 없는 곳은 빈 버튼을 만들지 않는다');

            await open('ongjin', { cctvId: 22, name: '두무진항-1', subtitle: '인천 옹진 백령도' }, { streamUrl: null, shareUrl: 'http://218.148.169.193/content/channelView.hu?cctv_idx=22' });
            assert.ok(/목록이 바뀌어/.test(await text()), await text());
            assert.ok(!(await page.evaluate(() => !!document.querySelector('iframe'))), 'http 화면을 iframe 으로 열지 않는다');

            const inc = P.sf.find((i) => i.khoaCode === 'SF_0003');
            await open('seafog', inc);
            await page.waitForFunction(() => { const v = document.getElementById('cctv-modal-video'); return v && v._hls && v._hls.url; }, null, { timeout: 15000 });
            assert.strictEqual(await page.evaluate(() => document.getElementById('cctv-modal-video')._hls.url), LIVE);

            // 공식 목록 밖(khoaPath, 2026-12-09) — 공식 지점 주소의 지점 이름만 바꿔 튼다
            await open('seafog', P.sf.find((i) => i.khoaPath === 'Jindo'));
            await page.waitForFunction(() => { const v = document.getElementById('cctv-modal-video'); return v && v._hls && v._hls.url; }, null, { timeout: 15000 });
            assert.strictEqual(await page.evaluate(() => document.getElementById('cctv-modal-video')._hls.url), LIVE.replace('SeaFog_Incheon', 'Jindo'));

            const ds = P.sf.find((i) => i.khoaCode === 'SF_0006');
            await open('seafog', ds);
            await page.waitForFunction(() => !!document.getElementById('cctv-seafog-wrap'), null, { timeout: 15000 });

            const dt = P.sf.find((i) => i.khoaCode === 'DT_0001');
            await open('seafog', dt);
            await page.waitForFunction(() => /해양조사원이 지금 이 영상을 주지 않습니다/.test(document.getElementById('cctv-modal-backdrop').innerText), null, { timeout: 15000 });

            // 경합(독립 검토 재현): 목포(답 2.5초 늦음) 창 → 닫기 → 거제 창 — 늦은 답이 거제 창의 영상 자리를 바꾸면 안 된다
            await open('seafog', P.sf.find((i) => i.khoaCode === 'SF_0007'));
            await page.waitForTimeout(500);
            await page.evaluate(() => window.closeCctvPopup());
            // 부산 카메라 2대 — 영상 둘이 위아래로 쌓인다(2026-12-09) · 한 대(2대 아님)는 영상 하나
            await page.evaluate(() => window.closeCctvPopup());
            const b2 = await page.evaluate(() => window.CCTV_PROVIDERS.busan.items.find((i) => i.cctvId.includes(',')));
            await open('busan', b2);
            const lay = await page.evaluate(() => { const v = ['cctv-modal-video', 'cctv-modal-video-2'].map((id) => document.getElementById(id)); return v.map((e) => e && e.getBoundingClientRect().top); });
            assert.ok(lay[0] !== null && lay[1] !== null && lay[1] > lay[0], '둘째 영상이 첫째 아래: ' + lay);
            await page.evaluate(() => window.closeCctvPopup());
            const b1 = await page.evaluate(() => window.CCTV_PROVIDERS.busan.items.find((i) => !i.cctvId.includes(',')));
            await open('busan', b1);
            assert.ok(await page.evaluate(() => !!document.getElementById('cctv-modal-video') && !document.getElementById('cctv-modal-video-2')), '한 대 지점은 영상 하나');
            await page.evaluate(() => window.closeCctvPopup());
            const gj = await page.evaluate(() => window.CCTV_PROVIDERS.geoje.items[0]);
            await open('geoje', gj);
            await page.waitForTimeout(3500);
            const after = await page.evaluate(() => ({ seafog: !!document.getElementById('cctv-seafog-wrap'), video: !!document.getElementById('cctv-modal-video'), text: document.getElementById('cctv-modal-backdrop').innerText }));
            assert.ok(!after.seafog && after.video && after.text.includes(gj.name), JSON.stringify(after));
            assert.strictEqual(errs.length, 0, errs.join(' / '));
        } finally { await browser.close(); srv.close(); }
    });

    await check('⑫ 부산 재생 허가증(2026-12-09) — 부산시 주소로 허가증을 받아 쿠키로 달고 · 한 번만 받고 · 403 이면 새로 받아 한 번 더 · 목록 밖 번호는 404', async () => {
        const P = new Function('window', fs.readFileSync(path.join(root, 'client/js/ocean-map/cctv/cctv1.js'), 'utf8') + '\n;return CCTV_PROVIDERS;')({});
        assert.strictEqual(P.busan.type, 'hls');
        assert.strictEqual(P.busan.streamUrl('00-800-0143,00-800-0144'), '/api/cctv-relay/busan/play/hls/00-800-0143/index.m3u8', '두 대 지점은 첫 번째');
        const calls = []; let permits = 0, stale403 = true;
        const fetchFn = async (url, o) => {
            calls.push({ url, o });
            if (/session\.do$/.test(url)) {
                permits++;
                const exp = Math.floor(Date.now() / 1000) + 600;
                const h = new Headers(); h.append('set-cookie', 'hls_md5=m' + permits + '; Path=/play/hls/'); h.append('set-cookie', 'hls_expires=' + exp + '; Path=/play/hls/');
                return new Response('{}', { status: 200, headers: h });
            }
            if (o.headers.Cookie && o.headers.Cookie.startsWith('hls_md5=m1') && stale403) { stale403 = false; return new Response('', { status: 403 }); }
            return new Response('#EXTM3U\n#EXTINF:2,\nseg_1.ts\n', { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' } });
        };
        const relay = T.createRelay({ fetchFn });
        const cam = P.busan.items[0].cctvId.split(',')[0];
        const u = T.upstreamOf('busan', '/play/hls/' + cam + '/index.m3u8', '');
        assert.ok(u && relay.permitted('busan', u));
        const r = await relay.handle('busan', u);
        assert.strictEqual(r.status, 200);
        assert.ok(r.body.toString().includes('/api/cctv-relay/busan/play/hls/' + cam + '/seg_1.ts'), '조각 주소도 중계로');
        assert.strictEqual(permits, 2, '403 을 받으면 허가증을 새로 받는다');
        const sess = calls.find((c) => /session\.do$/.test(c.url));
        assert.strictEqual(sess.o.method, 'POST'); assert.strictEqual(sess.o.headers.Origin, 'https://safecity.busan.go.kr');
        const last = calls[calls.length - 1];
        assert.ok(/^hls_md5=m2; hls_expires=\d+$/.test(last.o.headers.Cookie), last.o.headers.Cookie);
        await relay.handle('busan', T.upstreamOf('busan', '/play/hls/' + cam + '/index.m3u8', ''));
        assert.strictEqual(permits, 2, '허가증은 만료 전까지 다시 받지 않는다');
        assert.ok(!relay.permitted('busan', T.upstreamOf('busan', '/play/hls/00-800-9999/index.m3u8', '')), '목록 밖 번호');
        assert.strictEqual(T.allowed('busan', 'https://safecity.busan.go.kr/api/hls/session.do'), null, '30443 밖(허가증 주소)은 중계하지 않는다');
        const jeju = T.createRelay({ fetchFn: async (url, o) => { assert.ok(!o.headers.Cookie, '다른 기관에는 쿠키를 달지 않는다'); return new Response('x', { status: 200 }); } });
        await jeju.handle('jeju', new URL(J + 'a.ts'));
    });

    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
