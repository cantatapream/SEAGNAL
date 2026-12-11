/**
 * ============================================================================
 * 파일명: local_server/scripts/test_comment_admin_guard.js
 * 역할  : 댓글 주소(/api/comments…)에서 「관리자」는 관리자 열쇠(X-Admin-Token)가 맞을 때만인지 본다 (2026-12-08 —
 *         종전에는 요청이 적어 보낸 ?admin=true · 본문 isAdmin · authorType:'admin' 을 그대로 믿어, 주소만 알면 누구나
 *         지운 댓글 원문을 읽고·남의 댓글을 고치고·지우고·영구 삭제하고·「관리자」 배지로 글을 쓸 수 있었다).
 *         ① 서버(열쇠 없음·가짜 열쇠 → 일반 사용자 · 맞는 열쇠 → 관리자 · 본인 댓글 고치기·지우기는 그대로)
 *         ② 화면(admin.js fetch 래퍼가 /api/comments… 에 열쇠를 붙이고 이름만 비슷한 주소·남의 서버에는 안 붙이는지 — 로컬 Chromium)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/routes/comment.js(isAdminRequest) · services/admin_auth.js(vm 으로 따로 돌림) · client/js/admin/admin.js(window.fetch 래퍼 isCommentApi)
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES (등록은 오케스트레이터가 한다)
 * [로드 순서] 독립 검사 — 자료 폴더는 임시 폴더, 외부 호출 없음. 화면 사례는 로컬 Chromium(test_report_admin_guard ⑥ 과 같은 방식).
 * [실행] NODE_PATH=/opt/node-tools/node_modules:/home/user/SEAGNAL/local_server/node_modules node local_server/scripts/test_comment_admin_guard.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('assert'), { createRequire } = require('module');
const root = path.join(__dirname, '../..'), express = require(path.join(root, 'local_server/node_modules/express'));
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'comment-guard-'));
    let server, browser;
    try {
        // 실제 관리자 인증 코드를 임시 폴더에서 돌린다(test_report_admin_guard 와 같은 방식) — 실제 열쇠 파일·타이머를 건드리지 않는다.
        const authFile = path.join(root, 'local_server/services/admin_auth.js'), authMod = { exports: {} };
        vm.runInNewContext(fs.readFileSync(authFile, 'utf8'), { module: authMod, exports: authMod.exports, require: createRequire(authFile), __dirname: path.join(tmp, 'auth', 'services'), __filename: authFile,
            process: { env: { ADMIN_PASSWORD: 'test-only-password' } }, console: { log() {}, warn() {}, error() {} }, Buffer, Date, setInterval: () => ({ unref() {} }), clearInterval() {} }, { filename: authFile });
        fs.mkdirSync(path.join(tmp, 'auth', 'data'), { recursive: true });
        const auth = authMod.exports;
        require.cache[require.resolve(authFile)] = { id: authFile, filename: authFile, loaded: true, exports: auth };
        // 실제 라우터 — 자료 폴더만 임시 폴더로
        const cfgPath = require.resolve(path.join(root, 'local_server/config/server_config'));
        const realCfg = require(cfgPath);
        require.cache[cfgPath].exports = Object.assign({}, realCfg, { DATA_DIR: tmp });
        const cFile = path.join(tmp, 'comments.json');
        // c1: 사용자 A 의 살아 있는 댓글 · c2: 사용자 A 가 지운 댓글(원문 보존) · c3: 사용자 B 의 댓글
        const seed = () => fs.writeFileSync(cFile, JSON.stringify([
            { id: 'c1', postId: 'p1', parentId: null, authorType: 'user', deviceId: 'dev-A', nickname: '푸른고등어', content: '첫 댓글', isSecret: false, isDeleted: false, deletedBy: null, originalContent: null, isEdited: false, createdAt: '2026.12.01 10:00', updatedAt: '2026.12.01 10:00' },
            { id: 'c2', postId: 'p1', parentId: null, authorType: 'user', deviceId: 'dev-A', nickname: '푸른고등어', content: '', isSecret: false, isDeleted: true, deletedBy: 'user', originalContent: '지운 원문 비밀', isEdited: false, createdAt: '2026.12.01 11:00', updatedAt: '2026.12.01 11:05' },
            { id: 'c3', postId: 'p1', parentId: null, authorType: 'user', deviceId: 'dev-B', nickname: '노란전갱이', content: 'B 의 댓글', isSecret: false, isDeleted: false, deletedBy: null, originalContent: null, isEdited: false, createdAt: '2026.12.01 12:00', updatedAt: '2026.12.01 12:00' }
        ], null, 2));
        seed();
        const read = () => JSON.parse(fs.readFileSync(cFile, 'utf8')), byId = (id) => read().find((c) => c.id === id);
        const app = express(); app.use(express.json());
        app.use(require(path.join(root, 'local_server/routes/comment')));
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        const send = (method, url, body, token) => fetch(base + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { 'X-Admin-Token': token } : {}), body: body ? JSON.stringify(body) : undefined });
        const BAD = [['열쇠 없이', undefined], ['가짜 열쇠로', 'not-a-real-token']];

        for (const [label, tok] of BAD) {
            await check(`① ${label} ?admin=true → 목록은 뜬다(200) · 지운 댓글 원문은 없다`, async () => {
                seed(); const r = await send('GET', '/api/comments?postId=p1&admin=true', null, tok); assert.equal(r.status, 200);
                const t = await r.text(); assert.ok(!t.includes('지운 원문 비밀'), t.slice(0, 300));
                const list = JSON.parse(t); assert.equal(list.length, 3); assert.ok(!('originalContent' in list.find((c) => c.id === 'c2')), '지운 댓글에 원문 칸이 없다');
            });
            await check(`② ${label} isAdmin:true 로 남의 댓글 고치기·지우기 → 403 · 파일 그대로`, async () => {
                seed(); const before = fs.readFileSync(cFile, 'utf8');
                const p = await send('PATCH', '/api/comments/c3', { content: '바꿈', deviceId: 'dev-X', isAdmin: true }, tok);
                const d = await send('DELETE', '/api/comments/c3', { deviceId: 'dev-X', isAdmin: true, deletedBy: 'admin' }, tok);
                assert.deepStrictEqual([p.status, d.status], [403, 403]);
                assert.ok((await p.json()).error.includes('앱을 완전히 닫았다'), '관리자라면 다시 열라는 안내');
                assert.equal(fs.readFileSync(cFile, 'utf8'), before);
            });
            await check(`③ ${label} 영구 삭제(isAdmin:true) → 403 · 파일 그대로`, async () => {
                seed(); const before = fs.readFileSync(cFile, 'utf8');
                assert.equal((await send('DELETE', '/api/comments/c2/permanent', { isAdmin: true }, tok)).status, 403);
                assert.equal(fs.readFileSync(cFile, 'utf8'), before);
            });
            await check(`④ ${label} authorType:'admin' 으로 글쓰기 → 'user' 로 저장`, async () => {
                seed(); const r = await send('POST', '/api/comments', { postId: 'p1', authorType: 'admin', deviceId: 'dev-X', nickname: '관리자', content: '공지인 척' }, tok);
                assert.equal(r.status, 200); const j = await r.json(); assert.equal(j.comment.authorType, 'user'); assert.equal(byId(j.comment.id).authorType, 'user');
            });
        }
        await check('⑤ 사용자: 본인 댓글 고치기·지우기는 열쇠 없이 그대로 된다 · deletedBy 를 admin 으로 적어 보내도 user 로 남는다 · 원문은 보존', async () => {
            seed();
            const p = await send('PATCH', '/api/comments/c1', { content: '고친 댓글', deviceId: 'dev-A', isAdmin: false });
            assert.equal(p.status, 200); assert.equal(byId('c1').content, '고친 댓글'); assert.equal(byId('c1').isEdited, true);
            const d = await send('DELETE', '/api/comments/c1', { deviceId: 'dev-A', isAdmin: false, deletedBy: 'admin' });
            assert.equal(d.status, 200); const c = byId('c1'); assert.deepStrictEqual([c.isDeleted, c.deletedBy, c.originalContent], [true, 'user', '고친 댓글']);
            // 남의 댓글은 여전히 안 된다(관리자 표시 없이)
            assert.equal((await send('PATCH', '/api/comments/c3', { content: 'x', deviceId: 'dev-A' })).status, 403);
            assert.equal((await send('DELETE', '/api/comments/c3', { deviceId: 'dev-A' })).status, 403);
            // 일반 글쓰기는 user
            const w = await (await send('POST', '/api/comments', { postId: 'p1', deviceId: 'dev-A', nickname: '푸른고등어', content: '안녕' })).json(); assert.equal(w.comment.authorType, 'user');
        });
        await check('⑥ 맞는 열쇠(관리자 로그인): 원문 보기·남의 댓글 고치기·지우기(deletedBy admin)·영구 삭제·관리자 배지 글쓰기가 된다', async () => {
            seed(); const token = auth.issueToken('test-only-password', false).token;
            const list = await (await send('GET', '/api/comments?postId=p1&admin=true', null, token)).json();
            assert.equal(list.find((c) => c.id === 'c2').originalContent, '지운 원문 비밀');
            assert.ok(list.every((c) => !('deviceId' in c)), '관리자 목록에도 기기 번호는 없다(isMine 만)');
            // 열쇠가 있어도 ?admin=true 가 없으면 사용자 목록(원문 없음)
            assert.ok(!(await (await send('GET', '/api/comments?postId=p1', null, token)).text()).includes('지운 원문 비밀'));
            assert.equal((await send('PATCH', '/api/comments/c3', { content: '관리자가 고침', deviceId: 'dev-ADMIN', isAdmin: true }, token)).status, 200);
            assert.equal(byId('c3').content, '관리자가 고침');
            assert.equal((await send('DELETE', '/api/comments/c3', { deviceId: 'dev-ADMIN', isAdmin: true, deletedBy: 'admin' }, token)).status, 200);
            assert.deepStrictEqual([byId('c3').isDeleted, byId('c3').deletedBy], [true, 'admin']);
            assert.equal((await send('DELETE', '/api/comments/c3/permanent', { isAdmin: true }, token)).status, 200);
            assert.equal(byId('c3'), undefined);
            const w = await (await send('POST', '/api/comments', { postId: 'p1', parentId: 'c1', authorType: 'admin', deviceId: 'dev-ADMIN', nickname: '관리자', content: '답글' }, token)).json();
            assert.equal(w.comment.authorType, 'admin');
        });

        await check('⑦ 화면: admin.js 의 fetch 가 /api/comments·/api/comments/… 에 열쇠를 붙인다 · 이름만 비슷한 주소·?뒤·남의 서버에는 안 붙인다 · 열쇠가 없으면 안 붙인다', async () => {
            const { chromium } = require('playwright'); const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
            browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
            const seen = [], web = express();
            web.get('/', (req, res) => res.type('html').send('<!doctype html><title>t</title><script>window.adminAuthenticated = {}; window.CONFIG = { API_BASE: "" };</script>'));
            web.use((req, res) => { if (req.path.indexOf('/api/') === 0) seen.push(req.method + ' ' + req.originalUrl + ' ' + (req.get('X-Admin-Token') || '-')); res.json({ ok: true }); });
            const ws = web.listen(0, '127.0.0.1'); await new Promise((r) => ws.once('listening', r));
            const ws2 = web.listen(0, '127.0.0.1'); await new Promise((r) => ws2.once('listening', r));
            try {
                const page = await browser.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
                await page.goto('http://127.0.0.1:' + ws.address().port + '/');
                await page.evaluate(() => localStorage.setItem('seagnal_admin_token', 'KEY123'));
                await page.addScriptTag({ path: path.join(root, 'client/js/admin/admin.js') });
                assert.equal(await page.evaluate(() => window.fetch.name), 'adminAwareFetch', 'admin.js 가 fetch 를 감쌌다 — 페이지 오류: ' + errs.join(' / '));
                await page.evaluate(async (other) => {
                    const J = { 'Content-Type': 'application/json' };
                    await fetch(CONFIG.API_BASE + '/api/comments?postId=p1&admin=true&deviceId=d'); await fetch(CONFIG.API_BASE + '/api/comments', { method: 'POST', headers: J, body: '{}' });
                    await fetch('/api/comments/c1', { method: 'PATCH', headers: J, body: '{}' }); await fetch('/api/comments/c1', { method: 'DELETE', headers: J, body: '{}' });
                    await fetch('/api/comments/c1/permanent', { method: 'DELETE', headers: J, body: '{}' }); await fetch(location.origin + '/api/comments/counts');
                    await fetch('/api/comments-x'); await fetch('/api/commentsx/1'); await fetch('/api/other?next=/api/comments'); await fetch('/api/comment-reports/pending-count');
                    await fetch(other + '/api/comments?postId=p1').catch(() => {});
                    localStorage.removeItem('seagnal_admin_token'); sessionStorage.removeItem('seagnal_admin_token');
                    await fetch('/api/comments?postId=p1');
                }, 'http://127.0.0.1:' + ws2.address().port);
                assert.deepStrictEqual(seen, ['GET /api/comments?postId=p1&admin=true&deviceId=d KEY123', 'POST /api/comments KEY123',
                    'PATCH /api/comments/c1 KEY123', 'DELETE /api/comments/c1 KEY123', 'DELETE /api/comments/c1/permanent KEY123', 'GET /api/comments/counts KEY123',
                    'GET /api/comments-x -', 'GET /api/commentsx/1 -', 'GET /api/other?next=/api/comments -', 'GET /api/comment-reports/pending-count KEY123',
                    'GET /api/comments?postId=p1 -', 'GET /api/comments?postId=p1 -'], seen.join('\n'));
            } finally { ws.close(); ws2.close(); }
        });
    } finally { if (browser) await browser.close(); if (server) server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
