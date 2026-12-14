/**
 * ============================================================================
 * 파일명: local_server/scripts/test_stats_admin_guard.js
 * 역할  : 통계 조회 주소가 관리자 열쇠(X-Admin-Token) 없이는 안 열리는지 본다 (2026-12-14 — 종전에는 누구나 읽을 수 있었다).
 *         ① 서버: 조회 주소 8개 — 열쇠 없음·가짜 열쇠 → 401 · 맞는 열쇠 → 200
 *         ② 서버: CSV 2개 — 열쇠 없음 → 401 · 「한 번 쓰는 내려받기 표」로 200 · 같은 표 두 번째 → 401 · 5분 지난 표 → 401
 *         ③ 서버: 사용자가 쓰는 길(/api/visit · /api/usage · /api/subscribe 쪽 공개 키)은 열쇠 없이 그대로 된다
 *         ④ 화면: admin.js 의 fetch 래퍼가 통계 주소에 열쇠를 붙이고, 이름만 비슷한 주소·?뒤·남의 서버·사용자 길에는 안 붙인다
 *         ⑤ 화면: CSV 내보내기가 표를 받아 주소 끝에 ?ticket= 을 붙여 연다 · 표를 못 받으면 알린다
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/routes/stats.js · usage.js · push.js · admin.js(/api/admin/download-ticket — 글로만 본다)
 *                · services/admin_auth.js(vm 으로 따로 돌림 — 실제 열쇠 파일·타이머를 건드리지 않는다)
 *                · client/js/admin/admin.js(fetch 래퍼 isStatsAdminApi) · client/js/admin/admin_collect.js(_usageCsvScopePopup · exportUsageCsv)
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사 — 자료 폴더는 임시 폴더, 외부 호출 없음. 화면 사례는 로컬 Chromium(test_survey_admin_guard 와 같은 방식).
 *             시각은 가짜 시계로만 움직인다(오늘 날짜에 기대지 않는다).
 * [실행] node local_server/scripts/test_stats_admin_guard.js   (Chromium 자리는 PW_CHROME 로 줄 수 있다)
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('assert'), { createRequire } = require('module');
const root = path.join(__dirname, '../..'), express = require('express');
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-guard-'));
    const dataDir = path.join(tmp, 'data'); fs.mkdirSync(dataDir);
    let server, browser;
    try {
        // 실제 관리자 인증 코드를 임시 폴더에서 돌린다 — 시계는 가짜(clock.t)라 「5분 지난 표」를 기다리지 않고 본다.
        const clock = { t: Date.UTC(2026, 0, 15, 3, 0, 0) };
        class FakeDate extends Date { static now() { return clock.t; } }
        const authFile = path.join(root, 'local_server/services/admin_auth.js'), authMod = { exports: {} };
        vm.runInNewContext(fs.readFileSync(authFile, 'utf8'), { module: authMod, exports: authMod.exports, require: createRequire(authFile), __dirname: path.join(tmp, 'auth', 'services'), __filename: authFile,
            process: { env: { ADMIN_PASSWORD: 'test-only-password' } }, console: { log() {}, warn() {}, error() {} }, Buffer, Date: FakeDate, Map, setInterval: () => ({ unref() {} }), clearInterval() {} }, { filename: authFile });
        fs.mkdirSync(path.join(tmp, 'auth', 'data'), { recursive: true });
        const auth = authMod.exports;
        require.cache[require.resolve(authFile)] = { id: authFile, filename: authFile, loaded: true, exports: auth };
        // 실제 라우터 — 자료 파일은 전부 임시 폴더로(라우터·서비스가 불러올 때 경로를 정하므로 그 전에 바꾼다)
        const cfgPath = require.resolve(path.join(root, 'local_server/config/server_config'));
        const realCfg = require(cfgPath);
        const FILES = {}; Object.keys(realCfg.FILES).forEach((k) => { FILES[k] = path.join(dataDir, path.basename(realCfg.FILES[k])); });
        require.cache[cfgPath].exports = Object.assign({}, realCfg, { DATA_DIR: dataDir, FILES });
        fs.writeFileSync(FILES.SUBSCRIPTIONS, '[]');
        const quiet = (fn) => { const L = console.log, E = console.error, W = console.warn; console.log = console.error = console.warn = () => {}; try { return fn(); } finally { console.log = L; console.error = E; console.warn = W; } };
        const app = express(); app.use(express.json());
        quiet(() => { for (const r of ['stats', 'usage', 'push']) app.use(require(path.join(root, 'local_server/routes', r))); });
        // routes/admin.js 는 불러오기만 해도 수집기가 돌아 실제 자료 폴더에 쓴다 — 표 주소만 같은 꼴로 붙이고(문지기 → 발급), 진짜 파일에 그 줄이 있는지는 ③에서 본다.
        app.post('/api/admin/download-ticket', auth.requireAdminToken, (req, res) => res.json({ ticket: auth.issueDownloadTicket() }));
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        const send = (method, url, token, body) => fetch(base + url, { method, headers: Object.assign(body ? { 'Content-Type': 'application/json' } : {}, token ? { 'X-Admin-Token': token } : {}), body: body ? JSON.stringify(body) : undefined });
        const token = auth.issueToken('test-only-password', false).token;

        const GUARDED = ['/api/stats/visitors', '/api/stats/usage', '/api/stats/usage?period=monthly', '/api/stats/affiliations',
            '/api/push-history', '/api/push-counter', '/api/push-subscriber-stats', '/api/subscriber-history', '/api/subscriber-events'];
        for (const u of GUARDED) {
            await check('① GET ' + u + ' — 열쇠 없음·가짜 열쇠 401 · 맞는 열쇠 200', async () => {
                let r = await send('GET', u); assert.equal(r.status, 401); assert.equal((await r.json()).code, 'ADMIN_AUTH_REQUIRED');
                r = await send('GET', u, 'forged-token'); assert.equal(r.status, 401);
                r = await send('GET', u, token); assert.equal(r.status, 200); assert.equal(typeof (await r.json()), 'object');
            });
        }
        await check('① POST /api/stats/usage/image(그림 맡기기) — 열쇠 없으면 401 · 받기(GET 토큰)는 열쇠를 보지 않는다(없는 토큰 404)', async () => {
            assert.equal((await fetch(base + '/api/stats/usage/image', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'data:image/png;base64,AAAA' })).status, 401);
            const r = await fetch(base + '/api/stats/usage/image', { method: 'POST', headers: { 'Content-Type': 'text/plain', 'X-Admin-Token': token }, body: 'data:image/png;base64,AAAA' });
            assert.equal(r.status, 200); const tk = (await r.json()).token; assert.ok(tk);
            assert.equal((await fetch(base + '/api/stats/usage/image/' + tk)).status, 200);
            assert.equal((await fetch(base + '/api/stats/usage/image/nope')).status, 404);
        });

        const ticket = async () => (await (await send('POST', '/api/admin/download-ticket', token)).json()).ticket;
        for (const u of ['/api/stats/usage/csv?period=daily', '/api/stats/visitors/csv?period=daily']) {
            await check('② ' + u + ' — 열쇠·표 없으면 401 · 표로 한 번 200 · 두 번째는 401 · 지어낸 표 401 · 열쇠(머리글)로도 200', async () => {
                assert.equal((await send('GET', u)).status, 401);
                const t = await ticket(); assert.ok(/^[0-9a-f]{48}$/.test(t), t);
                const r = await send('GET', u + '&ticket=' + t); assert.equal(r.status, 200); assert.ok(/text\/csv/.test(r.headers.get('content-type')));
                assert.equal((await send('GET', u + '&ticket=' + t)).status, 401, '같은 표를 두 번 쓸 수 없다');
                assert.equal((await send('GET', u + '&ticket=' + 'a'.repeat(48))).status, 401);
                assert.equal((await send('GET', u, token)).status, 200);
            });
        }
        await check('② 내려받기 표 — 열쇠 없이는 못 받는다 · 5분이 지나면 못 쓴다(가짜 시계) · 표는 통계 조회 주소를 열지 못한다', async () => {
            assert.equal((await send('POST', '/api/admin/download-ticket')).status, 401);
            const t1 = await ticket(); clock.t += 5 * 60 * 1000 - 1000;
            assert.equal((await send('GET', '/api/stats/usage/csv?ticket=' + t1)).status, 200, '4분 59초 — 아직 된다');
            const t2 = await ticket(); clock.t += 5 * 60 * 1000 + 1000;
            assert.equal((await send('GET', '/api/stats/usage/csv?ticket=' + t2)).status, 401, '5분 1초 — 안 된다');
            const t3 = await ticket();
            assert.equal((await send('GET', '/api/stats/usage?ticket=' + t3)).status, 401, '표는 CSV 주소에서만 통한다');
            assert.equal((await send('GET', '/api/push-history?ticket=' + t3)).status, 401);
        });

        await check('③ 사용자가 쓰는 길은 열쇠 없이 그대로 — /api/visit · /api/usage · /api/vapid-public-key · /api/web-subscribe-status', async () => {
            let r = await send('GET', '/api/visit?inc=false'); assert.equal(r.status, 200); assert.equal(typeof (await r.json()).total, 'number');
            r = await send('POST', '/api/usage', null, { deviceId: 'dev_1700000000000_abcd1234', feature: 'ocean.wind' }); assert.equal(r.status, 200); assert.equal((await r.json()).ok, true);
            assert.notEqual((await send('GET', '/api/vapid-public-key')).status, 401);
            assert.notEqual((await send('GET', '/api/web-subscribe-status')).status, 401);
        });

        await check('③ 코드: 잠근 주소마다 문지기가 붙어 있다(push.js 5 · stats.js 2 · usage.js 4)', () => {
            const push = fs.readFileSync(path.join(root, 'local_server/routes/push.js'), 'utf8');
            for (const u of ['/api/push-history', '/api/push-counter', '/api/push-subscriber-stats', '/api/subscriber-history', '/api/subscriber-events']) assert.ok(push.indexOf("router.get('" + u + "', requireAdminOrInternal,") !== -1, u);
            const stats = fs.readFileSync(path.join(root, 'local_server/routes/stats.js'), 'utf8');
            assert.ok(stats.indexOf("router.get('/api/stats/visitors', requireAdmin,") !== -1 && stats.indexOf("router.get('/api/stats/visitors/csv', requireAdminOrTicket,") !== -1);
            const usage = fs.readFileSync(path.join(root, 'local_server/routes/usage.js'), 'utf8');
            for (const line of ["router.get('/api/stats/usage', requireAdmin,", "router.get('/api/stats/affiliations', requireAdmin,", "router.get('/api/stats/usage/csv', requireAdminOrTicket,", "router.post('/api/stats/usage/image', requireAdmin,"]) assert.ok(usage.indexOf(line) !== -1, line);
            const adminRoute = fs.readFileSync(path.join(root, 'local_server/routes/admin.js'), 'utf8');
            const guardAt = adminRoute.indexOf("router.use('/api/admin', adminAuth.requireAdminToken);"), ticketAt = adminRoute.indexOf("router.post('/api/admin/download-ticket'");
            assert.ok(guardAt !== -1 && ticketAt > guardAt && /res\.json\(\{ ticket: adminAuth\.issueDownloadTicket\(\) \}\)/.test(adminRoute), '표 주소가 /api/admin 일괄 문지기 뒤에 있다');
            // 잠근 주소를 서버 안에서 HTTP 로 부르는 곳이 없어야 한다(있으면 열쇠 없이 401 을 받는다) — 시험·문서 폴더는 빼고 본다
            const hits = [];
            const walk = (dir) => { for (const n of fs.readdirSync(dir)) { if (n === 'node_modules' || n === 'knowledge' || n === 'scripts' || n === 'data' || n.startsWith('.')) continue; const p = path.join(dir, n); const st = fs.statSync(p); if (st.isDirectory()) walk(p); else if (/\.js$/.test(n) && /(fetch|axios|http\.request|http\.get)\([^)]*\/api\/(stats\/|push-history|push-counter|push-subscriber-stats|subscriber-history|subscriber-events)/.test(fs.readFileSync(p, 'utf8'))) hits.push(path.relative(root, p)); } };
            walk(path.join(root, 'local_server'));
            assert.deepStrictEqual(hits, []);
        });

        // ---------------------------------------------------------------- 화면
        const { chromium } = require('playwright'); const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
        browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
        const PAGE_HTML = '<!doctype html><title>t</title><script>window.adminAuthenticated = {}; window.CONFIG = { API_BASE: "" };</script>';
        const seen = [], web = express(); let ticketMode = 'ok';
        web.get('/', (req, res) => res.type('html').send(PAGE_HTML));
        web.post('/api/admin/download-ticket', (req, res) => { seen.push('POST /api/admin/download-ticket ' + (req.get('X-Admin-Token') || '-')); if (ticketMode === 'ok') res.json({ ticket: 'T1CK3T' }); else res.status(401).json({ code: 'ADMIN_AUTH_REQUIRED' }); });
        web.use((req, res) => { if (req.path.indexOf('/api/') === 0) seen.push(req.method + ' ' + req.originalUrl + ' ' + (req.get('X-Admin-Token') || '-')); res.json({ ok: true }); });
        const ws = web.listen(0, '127.0.0.1'); await new Promise((r) => ws.once('listening', r));
        const ws2 = web.listen(0, '127.0.0.1'); await new Promise((r) => ws2.once('listening', r));
        try {
            const origin = 'http://127.0.0.1:' + ws.address().port;
            await check('④ 화면: admin.js 의 fetch 가 통계 주소에 열쇠를 붙인다 · 이름만 비슷한 주소·?뒤·남의 서버·사용자 길(/api/visit·/api/usage)에는 안 붙인다', async () => {
                const page = await browser.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
                await page.goto(origin + '/');
                await page.evaluate(() => localStorage.setItem('seagnal_admin_token', 'KEY123'));
                await page.addScriptTag({ path: path.join(root, 'client/js/admin/admin.js') });
                assert.equal(await page.evaluate(() => window.fetch.name), 'adminAwareFetch', '페이지 오류: ' + errs.join(' / '));
                seen.length = 0;
                await page.evaluate(async (other) => {
                    await fetch(CONFIG.API_BASE + '/api/stats/visitors'); await fetch('/api/stats/usage?period=daily&start=&end='); await fetch('/api/stats/affiliations');
                    await fetch('/api/stats/usage/image?name=a.png', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' });
                    await fetch('/api/push-counter'); await fetch('/api/push-subscriber-stats'); await fetch('/api/subscriber-history'); await fetch(location.origin + '/api/subscriber-events'); await fetch('/api/push-history');
                    await fetch('/api/visit?inc=false'); await fetch('/api/usage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
                    await fetch('/api/statsx'); await fetch('/api/push-counter-x'); await fetch('/api/other?next=/api/stats/usage');
                    await fetch(other + '/api/stats/usage').catch(() => {});
                }, 'http://127.0.0.1:' + ws2.address().port);
                assert.deepStrictEqual(seen, ['GET /api/stats/visitors KEY123', 'GET /api/stats/usage?period=daily&start=&end= KEY123', 'GET /api/stats/affiliations KEY123',
                    'POST /api/stats/usage/image?name=a.png KEY123',
                    'GET /api/push-counter KEY123', 'GET /api/push-subscriber-stats KEY123', 'GET /api/subscriber-history KEY123', 'GET /api/subscriber-events KEY123', 'GET /api/push-history KEY123',
                    'GET /api/visit?inc=false -', 'POST /api/usage -',
                    'GET /api/statsx -', 'GET /api/push-counter-x -', 'GET /api/other?next=/api/stats/usage -',
                    'GET /api/stats/usage -']);
                await page.close();
            });

            /** admin.js + admin_collect.js 를 띄우고 CSV 내보내기를 눌러 「열려고 한 주소」를 모은다. @returns {Promise<{opened:string[], alerts:string[]}>} [연계] ← ⑤ */
            const exportCsv = async (which) => {
                const page = await browser.newPage(); const errs = [], alerts = []; page.on('pageerror', (e) => errs.push(e.message));
                page.on('dialog', async (d) => { alerts.push(d.message()); await d.dismiss(); });
                await page.goto(origin + '/');
                await page.evaluate(() => { localStorage.setItem('seagnal_admin_token', 'KEY123'); window.__opened = []; HTMLAnchorElement.prototype.click = function () { window.__opened.push(this.getAttribute('href')); }; });
                await page.addScriptTag({ path: path.join(root, 'client/js/admin/admin.js') });
                await page.addScriptTag({ path: path.join(root, 'client/js/admin/admin_collect.js') });
                assert.equal(await page.evaluate((w) => typeof window[w], which), 'function', '페이지 오류: ' + errs.join(' / '));
                await page.evaluate((w) => window[w](), which);
                await page.click('#usage-csv-ok');
                await page.waitForFunction(() => window.__opened.length > 0, null, { timeout: 3000 }).catch(() => {});
                const opened = await page.evaluate(() => window.__opened);
                await page.close();
                return { opened, alerts };
            };
            await check('⑤ 화면: 방문자·사용량 CSV 내보내기가 표를 받아(열쇠 붙여서) 주소 끝에 ?ticket= 을 붙여 연다 — 관리자 열쇠는 주소에 없다', async () => {
                for (const [which, p] of [['exportVisitorCsv', '/api/stats/visitors/csv?'], ['exportUsageCsv', '/api/stats/usage/csv?']]) {
                    seen.length = 0; ticketMode = 'ok';
                    const { opened, alerts } = await exportCsv(which);
                    assert.deepStrictEqual(seen.filter((x) => /download-ticket/.test(x)), ['POST /api/admin/download-ticket KEY123']);
                    assert.equal(opened.length, 1, which + ' 알림: ' + alerts.join(' / '));
                    assert.ok(opened[0].indexOf(p) === 0 && /&ticket=T1CK3T$/.test(opened[0]) && opened[0].indexOf('KEY123') === -1, opened[0]);
                }
            });
            await check('⑤ 화면: 표를 못 받으면(401) 주소를 열지 않고 알린다 — 조용히 넘어가지 않는다', async () => {
                seen.length = 0; ticketMode = 'deny';
                const { opened, alerts } = await exportCsv('exportUsageCsv');
                assert.deepStrictEqual(opened, []);
                assert.ok(alerts.some((a) => /CSV 내려받기를 준비하지 못했습니다/.test(a)), alerts.join(' / '));
            });
        } finally { ws.close(); ws2.close(); }
    } finally { if (browser) await browser.close(); if (server) server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽음:', e); process.exit(1); });
