/**
 * ============================================================================
 * 파일명: local_server/scripts/test_config_admin_guard.js
 * 역할  : 기상청 인증키 설정 주소(/api/config)가 관리자 열쇠(X-Admin-Token) 없이는 안 열리는지 본다
 *         (2026-12-15 — 종전에는 누구나 열쇠를 읽고 바꿀 수 있었다. 바꾸면 특보·예보 수집이 끊긴다).
 *         ① 서버: 읽기(GET)·쓰기(POST) — 열쇠 없음·가짜 열쇠 → 401 이고 답에 인증키가 없다 · 맞는 열쇠 → 200
 *         ② 서버: 열쇠 없이 보낸 쓰기는 설정을 바꾸지 못한다 · 맞는 열쇠로 보낸 쓰기만 바꾼다
 *         ③ 코드: 진짜 routes/weather.js 의 두 줄에 문지기가 붙어 있고, 서버 안에서 이 주소를 HTTP 로 부르는 곳이 없다
 *         ④ 화면: admin.js 의 fetch 래퍼가 /api/config 에 열쇠를 붙이고, 이름만 비슷한 주소·?뒤·남의 서버에는 안 붙인다
 *         ⑤ 화면: 수집 화면(admin_collect.js)이 이 주소를 부르는 곳은 읽기 1 · 쓰기 1 뿐이다(늘면 이 검사를 고친다)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/routes/weather.js(/api/config 두 줄 — 글에서 그 구간만 잘라 돌린다. 파일을 통째로 불러오면
 *                scheduler.js 가 같이 떠서 실제 수집·실제 자료 폴더를 건드린다) · services/admin_auth.js(vm 으로 따로 돌림 —
 *                실제 열쇠 파일·타이머를 건드리지 않는다) · client/js/admin/admin.js(fetch 래퍼 isConfigAdminApi) · client/js/admin/admin_collect.js
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사 — 임시 폴더, 외부 호출 없음. 화면 사례는 로컬 Chromium(test_stats_admin_guard 와 같은 방식).
 *             시각에 기대지 않는다. 인증키는 시험용 가짜 글자만 쓴다(진짜 열쇠를 읽지 않는다).
 * [실행] node local_server/scripts/test_config_admin_guard.js   (Chromium 자리는 PW_CHROME 로 줄 수 있다)
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('assert'), { createRequire } = require('module');
const root = path.join(__dirname, '../..'), express = require('express');
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'config-guard-'));
    let server, browser;
    try {
        // 실제 관리자 인증 코드를 임시 폴더에서 돌린다(열쇠 파일은 임시 폴더에 생긴다).
        const authFile = path.join(root, 'local_server/services/admin_auth.js'), authMod = { exports: {} };
        vm.runInNewContext(fs.readFileSync(authFile, 'utf8'), { module: authMod, exports: authMod.exports, require: createRequire(authFile), __dirname: path.join(tmp, 'auth', 'services'), __filename: authFile,
            process: { env: { ADMIN_PASSWORD: 'test-only-password' } }, console: { log() {}, warn() {}, error() {} }, Buffer, Date, Map, setInterval: () => ({ unref() {} }), clearInterval() {} }, { filename: authFile });
        fs.mkdirSync(path.join(tmp, 'auth', 'data'), { recursive: true });
        const auth = authMod.exports;

        // 진짜 routes/weather.js 에서 /api/config 구간(문지기 선언 ~ 다음 주소 앞)만 잘라 가짜 scheduler 와 함께 돌린다.
        const weatherSrc = fs.readFileSync(path.join(root, 'local_server/routes/weather.js'), 'utf8');
        const from = weatherSrc.indexOf('const requireAdmin = '), to = weatherSrc.indexOf('// 3. 기상 전망');
        assert.ok(from !== -1 && to > from, 'routes/weather.js 에서 /api/config 구간을 못 찾았다');
        const block = weatherSrc.slice(from, to);
        const cfg = { KMA_HUB_KEY: 'FAKE-KEY-OLD' }, writes = [];
        const scheduler = { getConfig: () => ({ KMA_HUB_KEY: cfg.KMA_HUB_KEY }), updateConfig: (c) => { writes.push(c); if (c && c.KMA_HUB_KEY) { cfg.KMA_HUB_KEY = c.KMA_HUB_KEY; return true; } return false; } };
        const router = express.Router();
        new Function('router', 'scheduler', 'require', block)(router, scheduler, (name) => { assert.equal(name, '../services/admin_auth', '예상 밖 require: ' + name); return auth; });
        const app = express(); app.use(express.json()); app.use(router);
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        const send = (method, token, body) => fetch(base + '/api/config', { method, headers: Object.assign(body ? { 'Content-Type': 'application/json' } : {}, token ? { 'X-Admin-Token': token } : {}), body: body ? JSON.stringify(body) : undefined });
        const token = auth.issueToken('test-only-password', false).token;

        await check('① GET /api/config — 열쇠 없음·가짜 열쇠 401 이고 답에 인증키가 없다 · 맞는 열쇠 200', async () => {
            for (const t of [null, 'forged-token']) {
                const r = await send('GET', t); assert.equal(r.status, 401);
                const text = await r.text(); assert.ok(text.indexOf('FAKE-KEY-OLD') === -1 && text.indexOf('KMA_HUB_KEY') === -1, text); assert.equal(JSON.parse(text).code, 'ADMIN_AUTH_REQUIRED');
            }
            const r = await send('GET', token); assert.equal(r.status, 200); assert.deepStrictEqual(await r.json(), { KMA_HUB_KEY: 'FAKE-KEY-OLD' });
        });
        await check('② POST /api/config — 열쇠 없음·가짜 열쇠 401 이고 설정이 안 바뀐다(저장 함수가 불리지 않는다) · 맞는 열쇠만 바꾼다', async () => {
            for (const t of [null, 'forged-token']) assert.equal((await send('POST', t, { KMA_HUB_KEY: 'FAKE-KEY-ATTACK' })).status, 401);
            assert.deepStrictEqual(writes, []); assert.equal(cfg.KMA_HUB_KEY, 'FAKE-KEY-OLD');
            const r = await send('POST', token, { KMA_HUB_KEY: 'FAKE-KEY-NEW' }); assert.equal(r.status, 200); assert.deepStrictEqual(await r.json(), { success: true });
            assert.equal(cfg.KMA_HUB_KEY, 'FAKE-KEY-NEW'); assert.equal(writes.length, 1);
        });
        await check('③ 코드: routes/weather.js 의 /api/config 는 읽기·쓰기 두 줄뿐이고 둘 다 문지기가 붙어 있다 · 서버 안에서 이 주소를 HTTP 로 부르는 곳이 없다', () => {
            const lines = weatherSrc.split('\n').filter((l) => /^router\.\w+\(\s*['"`]\/api\/config['"`]/.test(l));
            assert.deepStrictEqual(lines.map((l) => l.slice(0, l.indexOf('(req'))), ["router.get('/api/config', requireAdmin, ", "router.post('/api/config', requireAdmin, "]);
            assert.ok(weatherSrc.indexOf("const requireAdmin = (req, res, next) => require('../services/admin_auth').requireAdminToken(req, res, next);") !== -1);
            // 다른 라우터 파일이 같은 주소를 문지기 없이 다시 달지 않았는지 · 서버가 스스로 이 주소를 부르지 않는지(부르면 열쇠 없이 401) — 시험·문서 폴더는 빼고 본다
            const dup = [], calls = [];
            const walk = (dir) => { for (const n of fs.readdirSync(dir)) { if (n === 'node_modules' || n === 'knowledge' || n === 'scripts' || n === 'data' || n.startsWith('.')) continue; const p = path.join(dir, n); const st = fs.statSync(p); if (st.isDirectory()) { walk(p); continue; } if (!/\.js$/.test(n)) continue; const s = fs.readFileSync(p, 'utf8'), rel = path.relative(root, p);
                if (rel !== path.join('local_server', 'routes', 'weather.js') && /\.(get|post|put|patch|delete|all|use)\(\s*['"`]\/api\/config['"`]/.test(s)) dup.push(rel);
                if (/(fetch|axios|http\.request|http\.get)\([^)]*\/api\/config['"`]/.test(s)) calls.push(rel); } };
            walk(path.join(root, 'local_server'));
            assert.deepStrictEqual(dup, []); assert.deepStrictEqual(calls, []);
        });

        // ---------------------------------------------------------------- 화면
        const { chromium } = require('playwright'); const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
        browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
        const PAGE_HTML = '<!doctype html><title>t</title><link rel="icon" href="data:,"><script>window.adminAuthenticated = {}; window.CONFIG = { API_BASE: "" };</script>';
        const seen = [], web = express();
        web.get('/', (req, res) => res.type('html').send(PAGE_HTML));
        web.use((req, res) => { if (req.path.indexOf('/api/') === 0) seen.push(req.method + ' ' + req.originalUrl + ' ' + (req.get('X-Admin-Token') || '-')); res.set('Access-Control-Allow-Origin', '*').json({ ok: true }); });
        const ws = web.listen(0, '127.0.0.1'); await new Promise((r) => ws.once('listening', r));
        const ws2 = web.listen(0, '127.0.0.1'); await new Promise((r) => ws2.once('listening', r));
        try {
            const origin = 'http://127.0.0.1:' + ws.address().port;
            await check('④ 화면: admin.js 의 fetch 가 /api/config(읽기·쓰기)에 열쇠를 붙인다 · 이름만 비슷한 주소·?뒤·남의 서버에는 안 붙인다', async () => {
                const page = await browser.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
                await page.goto(origin + '/');
                await page.evaluate(() => localStorage.setItem('seagnal_admin_token', 'KEY123'));
                await page.addScriptTag({ path: path.join(root, 'client/js/admin/admin.js') });
                assert.equal(await page.evaluate(() => window.fetch.name), 'adminAwareFetch', '페이지 오류: ' + errs.join(' / '));
                seen.length = 0;
                await page.evaluate(async (other) => {
                    await fetch(CONFIG.API_BASE + '/api/config');
                    await fetch(CONFIG.API_BASE + '/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
                    await fetch(location.origin + '/api/config?x=1');
                    await fetch('/api/config/features'); await fetch('/api/configx'); await fetch('/api/ai-chat/config'); await fetch('/api/other?next=/api/config');
                    await fetch(other + '/api/config').catch(() => {});
                }, 'http://127.0.0.1:' + ws2.address().port);
                assert.deepStrictEqual(seen, ['GET /api/config KEY123', 'POST /api/config KEY123', 'GET /api/config?x=1 KEY123',
                    'GET /api/config/features -', 'GET /api/configx -', 'GET /api/ai-chat/config -', 'GET /api/other?next=/api/config -',
                    'GET /api/config -']);
                await page.close();
            });
            await check('⑤ 화면: 수집 화면(admin_collect.js)이 /api/config 를 부르는 곳은 읽기 1 · 쓰기 1 — 둘 다 래퍼를 타는 fetch(CONFIG.API_BASE + …) 꼴이다', () => {
                const src = fs.readFileSync(path.join(root, 'client/js/admin/admin_collect.js'), 'utf8');
                const hits = src.split('\n').filter((l) => l.indexOf('/api/config') !== -1).map((l) => l.trim());
                assert.deepStrictEqual(hits, ["const res = await fetch(CONFIG.API_BASE + '/api/config', {", "const configRes = await fetch(CONFIG.API_BASE + '/api/config');"]);
            });
        } finally { ws.close(); ws2.close(); }
    } finally { if (browser) await browser.close(); if (server) server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽음:', e); process.exit(1); });
