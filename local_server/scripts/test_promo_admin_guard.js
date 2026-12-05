/**
 * ============================================================================
 * 파일명: local_server/scripts/test_promo_admin_guard.js
 * 역할  : 공지 게시글 저장·삭제는 관리자만 할 수 있는지 본다(2026-12-06 — 종전에는 확인이 없어 누구나 쓰고 고치고 지울 수 있었다).
 *         ① 서버: 열쇠(X-Admin-Token) 없이·틀린 열쇠로 저장·삭제하면 401 이고 promo.json 이 그대로 · 맞는 열쇠면 된다 · 읽기는 열쇠 없이 된다.
 *         ② 화면: admin.js 의 fetch 래퍼가 저장(POST /api/promo)·삭제(DELETE /api/promo/:id)에만 열쇠를 붙이고, 읽기·사진·다른 주소에는 안 붙인다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/routes/content.js(requireAdminToken) · services/admin_auth.js(vm 으로 따로 돌림 — 실제 열쇠 파일·타이머를 건드리지 않음)
 *                client/js/admin/admin.js(window.fetch 래퍼)
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사 — 자료 폴더는 임시 폴더, 외부 호출 없음. 화면 사례는 로컬 Chromium.
 * [실행] NODE_PATH=/opt/node-tools/node_modules:/home/user/SEAGNAL/local_server/node_modules node local_server/scripts/test_promo_admin_guard.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('assert'), { createRequire } = require('module');
const root = path.join(__dirname, '../..'), express = require(path.join(root, 'local_server/node_modules/express'));
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }
const POSTS = [{ id: 1, title: '첫 글', content: '<p>가</p>', category: 'NOTICE', isPinned: false, createdAt: '2026.12.01 10:00', updatedAt: '2026.12.01 10:00', views: 3, format: 'md' },
    { id: 2, title: '둘째 글', content: '<p>나</p>', category: 'NOTICE', isPinned: false, createdAt: '2026.12.02 10:00', updatedAt: '2026.12.02 10:00', views: 1 }];

(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'promo-guard-'));
    let server, browser;
    try {
        // 실제 관리자 인증 코드를 임시 폴더에서 돌린다(test_data_collection_status 와 같은 방식) — 실제 열쇠 파일(data/admin_tokens.json)·타이머를 건드리지 않게.
        const authFile = path.join(root, 'local_server/services/admin_auth.js'), authMod = { exports: {} };
        vm.runInNewContext(fs.readFileSync(authFile, 'utf8'), { module: authMod, exports: authMod.exports, require: createRequire(authFile), __dirname: path.join(tmp, 'auth', 'services'), __filename: authFile,
            process: { env: { ADMIN_PASSWORD: 'test-only-password' } }, console: { log() {}, warn() {}, error() {} }, Buffer, Date, setInterval: () => ({ unref() {} }), clearInterval() {} }, { filename: authFile });
        fs.mkdirSync(path.join(tmp, 'auth', 'data'), { recursive: true });
        const auth = authMod.exports;
        require.cache[require.resolve(authFile)] = { id: authFile, filename: authFile, loaded: true, exports: auth };
        // 실제 게시글 라우터 — 자료 폴더만 임시 폴더로(test_promo_lite 와 같은 방식)
        const cfgPath = require.resolve(path.join(root, 'local_server/config/server_config'));
        const realCfg = require(cfgPath); require.cache[cfgPath].exports = Object.assign({}, realCfg, { DATA_DIR: tmp });
        const file = path.join(tmp, 'promo.json'); fs.writeFileSync(file, JSON.stringify(POSTS, null, 2));
        const { dataCache } = require(path.join(root, 'local_server/services/cache_manager')); dataCache.promo = JSON.parse(JSON.stringify(POSTS));
        const app = express(); app.use(express.json({ limit: '5mb' })); app.use(require(path.join(root, 'local_server/routes/content')));
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port, before = fs.readFileSync(file, 'utf8');
        const send = (method, url, body, token) => fetch(base + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { 'X-Admin-Token': token } : {}), body: body ? JSON.stringify(body) : undefined });

        await check('① 열쇠 없이 새 글·고치기·지우기 → 모두 401(「앱 다시 열기」 안내) · promo.json 한 글자도 안 바뀜 · 메모리 목록도 그대로', async () => {
            const r1 = await send('POST', '/api/promo', { title: '몰래 쓴 글', content: '<p>x</p>' });
            const r2 = await send('POST', '/api/promo', { id: 1, title: '바꿔치기', content: '<p>y</p>', format: 'md' });
            const r3 = await send('DELETE', '/api/promo/2');
            assert.deepStrictEqual([r1.status, r2.status, r3.status], [401, 401, 401]);
            const j1 = await r1.json(), j3 = await r3.json();
            assert.equal(j1.code, 'ADMIN_AUTH_REQUIRED');
            // 배포 직후의 옛 화면(열쇠를 안 붙인다)은 서버 글귀를 그대로 띄운다 → 그 글귀가 「앱을 닫았다 다시 열기」를 알려 줘야 한다
            assert.ok(/앱을 완전히 닫았다 다시 연 뒤/.test(j1.error) && /앱을 완전히 닫았다 다시 연 뒤/.test(j3.error), '열쇠 없는 요청의 안내 글: ' + j1.error);
            assert.equal(fs.readFileSync(file, 'utf8'), before, 'promo.json 그대로'); assert.deepStrictEqual(dataCache.promo.map((p) => p.title), ['첫 글', '둘째 글']);
        });
        await check('② 틀린 열쇠·빈 열쇠·본문에 넣은 열쇠 → 401 · 파일 그대로', async () => {
            const r1 = await send('POST', '/api/promo', { id: 1, title: 'z', content: '<p>z</p>' }, 'not-a-real-token');
            const r2 = await send('DELETE', '/api/promo/1', null, ' ');
            const r3 = await send('POST', '/api/promo', { id: 1, title: 'z', content: '<p>z</p>', adminToken: 'x', token: 'x' });
            assert.deepStrictEqual([r1.status, r2.status, r3.status], [401, 401, 401]); assert.equal(fs.readFileSync(file, 'utf8'), before);
        });
        await check('③ 읽기는 열쇠 없이 그대로 된다(목록 · 글 하나 · 고치기용 원본)', async () => {
            const rs = await Promise.all(['/api/promo', '/api/promo?lite=1', '/api/promo/1', '/api/promo/1/full'].map((u) => fetch(base + u)));
            assert.deepStrictEqual(rs.map((r) => r.status), [200, 200, 200, 200]); assert.equal((await rs[0].json()).length, 2);
        });
        await check('④ 맞는 열쇠(관리자 로그인)면 고치기·새 글·지우기가 된다 · 틀린 비밀번호로는 열쇠가 안 나온다', async () => {
            assert.equal(auth.issueToken('wrong-password', false), null);
            const token = auth.issueToken('test-only-password', false).token;
            const r1 = await send('POST', '/api/promo', { id: 1, title: '첫 글(고침)', content: '<p>가2</p>', format: 'md' }, token);
            assert.equal(r1.status, 200); assert.equal((await r1.json()).success, true);
            const r2 = await send('POST', '/api/promo', { title: '새 글', content: '<p>다</p>' }, token); assert.equal(r2.status, 200);
            const r3 = await send('DELETE', '/api/promo/2', null, token); assert.equal(r3.status, 200);
            const now = JSON.parse(fs.readFileSync(file, 'utf8'));
            assert.deepStrictEqual(now.map((p) => p.title), ['새 글', '첫 글(고침)']); assert.equal(now[1].createdAt, '2026.12.01 10:00', '만든 날은 그대로');
        });

        // ② 화면 — admin.js 의 fetch 래퍼가 어디에 열쇠를 붙이나(서버로 나가는 요청 머리를 그대로 본다)
        let chromium; try { ({ chromium } = require('playwright-core')); } catch (_) { chromium = null; }
        await check('⑤ 화면(admin.js fetch 래퍼): 저장 POST /api/promo · 삭제 DELETE /api/promo/:id 에만 열쇠가 붙는다 — 읽기·사진·비슷한 이름 주소·열쇠 없을 때는 안 붙음', async () => {
            assert.ok(chromium, 'playwright-core 없음');
            const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
            browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
            const seen = [], web = express();
            web.get('/', (req, res) => res.type('html').send('<!doctype html><title>t</title><script>window.adminAuthenticated = {}; window.CONFIG = { API_BASE: "" };</script>'));
            web.use((req, res) => { seen.push(req.method + ' ' + req.originalUrl + ' ' + (req.get('X-Admin-Token') || '-')); res.json({ ok: true }); });
            const ws = web.listen(0, '127.0.0.1'); await new Promise((r) => ws.once('listening', r));
            try {
                const page = await browser.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
                await page.goto('http://127.0.0.1:' + ws.address().port + '/');
                await page.evaluate(() => localStorage.setItem('seagnal_admin_token', 'KEY123'));
                await page.addScriptTag({ path: path.join(root, 'client/js/admin/admin.js') });
                assert.equal(await page.evaluate(() => window.fetch.name), 'adminAwareFetch', 'admin.js 가 fetch 를 감쌌다 — 페이지 오류: ' + errs.join(' / '));
                await page.evaluate(async () => {
                    const J = { 'Content-Type': 'application/json' };
                    await fetch('/api/promo', { method: 'POST', headers: J, body: '{}' });
                    await fetch('/api/promo/1795850709775', { method: 'DELETE' });
                    await fetch(new Request('/api/promo', { method: 'POST', headers: J, body: '{}' }));
                    await fetch('/api/promo'); await fetch('/api/promo?lite=1'); await fetch('/api/promo/1?lite=1&admin=true'); await fetch('/api/promo/1/full'); await fetch('/api/promo/1/img/0');
                    await fetch('/api/promotions', { method: 'POST', headers: J, body: '{}' }); await fetch('/api/promo/1/img/0', { method: 'POST', headers: J, body: '{}' });
                    localStorage.removeItem('seagnal_admin_token'); sessionStorage.removeItem('seagnal_admin_token');
                    await fetch('/api/promo', { method: 'POST', headers: J, body: '{}' });
                });
                assert.deepStrictEqual(seen, ['POST /api/promo KEY123', 'DELETE /api/promo/1795850709775 KEY123', 'POST /api/promo KEY123',
                    'GET /api/promo -', 'GET /api/promo?lite=1 -', 'GET /api/promo/1?lite=1&admin=true -', 'GET /api/promo/1/full -', 'GET /api/promo/1/img/0 -',
                    'POST /api/promotions -', 'POST /api/promo/1/img/0 -', 'POST /api/promo -'], seen.join('\n'));
            } finally { ws.close(); }
        });
        await check('⑥ 화면 글: 저장이 401 이면 「관리자 확인 안 됨 · 앱 다시 열기」를 알리고 편집기를 닫지 않는다(promo.js) · 삭제 두 곳도 같은 주소를 쓴다', () => {
            const src = fs.readFileSync(path.join(root, 'client/js/notice/board/promo.js'), 'utf8'), col = fs.readFileSync(path.join(root, 'client/js/admin/admin_collect.js'), 'utf8');
            const save = src.slice(src.indexOf("fetch(CONFIG.API_BASE + '/api/promo', {"), src.indexOf('// 10. 게시글 수정'));
            assert.ok(/res\.status === 401[\s\S]{0,600}alert\('관리자 확인이 되지 않아 저장하지 못했습니다[^']*쓰던 글은 그대로[^']*앱을 닫았다 다시 열고/.test(save), '401 안내'); assert.equal(save.split('closePromoEditor()').length - 1, 1, '닫기는 성공했을 때 한 번뿐');
            assert.ok(/fetch\(CONFIG\.API_BASE \+ '\/api\/promo\/' \+ postId, \{\s*method: 'DELETE'/.test(src) && /fetch\(CONFIG\.API_BASE \+ '\/api\/promo\/' \+ id, \{\s*method: 'DELETE'/.test(col), '삭제 두 곳의 주소');
        });
    } finally { if (browser) await browser.close(); if (server) server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
