/**
 * ============================================================================
 * 파일명: local_server/scripts/test_report_admin_guard.js
 * 역할  : 제보·댓글 신고·차단 주소 가운데 **관리자만 쓰는 것**은 관리자 열쇠(X-Admin-Token) 없이는 안 되고,
 *         **사용자가 쓰는 것**은 열쇠 없이 그대로 되는지 본다 (2026-12-07 — 종전에는 주소만 알면 누구나
 *         남을 차단하고·차단을 풀고·제보를 지우고·모든 제보와 신고를 읽을 수 있었다).
 *         ① 서버 ② 화면(admin.js fetch 래퍼가 열쇠를 붙이는지) ③ 조용한 실패 2곳·운영 병행 모드 상태 읽기 실패 표시.
 *         ★2026-12-08 옛 제보 주소(/api/reports…)는 「관리자와 대화」(routes/admin_chat.js)로 바뀌어 없어졌다 —
 *         그 주소들의 사례는 「없어졌다(404)」로 바꾸고, 대화 주소의 관리자 확인은 test_admin_chat.js 가 본다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/routes/report.js(차단만 남음) · comment_report.js(requireAdminToken) · services/admin_auth.js(vm 으로 따로 돌림)
 *                client/js/admin/admin.js(window.fetch 래퍼 · renderMaintenanceWorkTab · toggleWorkMode) · admin_report.js
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사 — 자료 폴더는 임시 폴더, 외부 호출 없음. 화면 사례는 로컬 Chromium.
 * [실행] NODE_PATH=/opt/node-tools/node_modules:/home/user/SEAGNAL/local_server/node_modules node local_server/scripts/test_report_admin_guard.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('assert'), { createRequire } = require('module');
const root = path.join(__dirname, '../..'), express = require(path.join(root, 'local_server/node_modules/express'));
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'report-guard-'));
    let server, browser;
    try {
        // 실제 관리자 인증 코드를 임시 폴더에서 돌린다(test_promo_admin_guard 와 같은 방식) — 실제 열쇠 파일·타이머를 건드리지 않는다.
        const authFile = path.join(root, 'local_server/services/admin_auth.js'), authMod = { exports: {} };
        vm.runInNewContext(fs.readFileSync(authFile, 'utf8'), { module: authMod, exports: authMod.exports, require: createRequire(authFile), __dirname: path.join(tmp, 'auth', 'services'), __filename: authFile,
            process: { env: { ADMIN_PASSWORD: 'test-only-password' } }, console: { log() {}, warn() {}, error() {} }, Buffer, Date, setInterval: () => ({ unref() {} }), clearInterval() {} }, { filename: authFile });
        fs.mkdirSync(path.join(tmp, 'auth', 'data'), { recursive: true });
        const auth = authMod.exports;
        require.cache[require.resolve(authFile)] = { id: authFile, filename: authFile, loaded: true, exports: auth };
        // 실제 라우터 — 자료 폴더만 임시 폴더로
        const cfgPath = require.resolve(path.join(root, 'local_server/config/server_config'));
        const realCfg = require(cfgPath); const upDir = path.join(tmp, 'uploads'); fs.mkdirSync(upDir);
        const bFile = path.join(tmp, 'blocks.json'), cFile = path.join(tmp, 'comment_reports.json');
        require.cache[cfgPath].exports = Object.assign({}, realCfg, { DATA_DIR: tmp, UPLOAD_DIR: upDir, FILES: Object.assign({}, realCfg.FILES, { BLOCKS: bFile }) });
        fs.writeFileSync(bFile, JSON.stringify({ reportBlocks: [{ deviceId: 'dev-X', reason: '도배', duration: 'permanent', until: 'permanent' }], tideBlocks: [], appBlocks: [] }, null, 2));
        fs.writeFileSync(cFile, JSON.stringify([{ id: 'cr_1_a', commentId: 'c1', status: 'pending', createdAt: '2026.12.01 10:00' }], null, 2));
        const all = () => [bFile, cFile].map((f) => fs.readFileSync(f, 'utf8')).join('\n'), before = all();
        const app = express(); app.use(express.json());
        app.use(require(path.join(root, 'local_server/routes/report'))); app.use(require(path.join(root, 'local_server/routes/comment_report')));
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        const send = (method, url, body, token) => fetch(base + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { 'X-Admin-Token': token } : {}), body: body ? JSON.stringify(body) : undefined });
        const ADMIN_ONLY = [['POST', '/api/blocks', { deviceId: 'dev-A', type: 'app', reason: 'x', duration: 'permanent' }], ['GET', '/api/blocks'], ['GET', '/api/blocks?type=app'], ['DELETE', '/api/blocks/dev-X/report'],
            ['GET', '/api/comment-reports?page=1'], ['PATCH', '/api/comment-reports/cr_1_a/status', { status: 'ignored' }]];

        await check('① 열쇠 없이 관리자 주소 6곳 → 모두 401 · 차단·신고 파일이 한 글자도 안 바뀐다', async () => {
            const st = []; for (const [m, u, b] of ADMIN_ONLY) st.push((await send(m, u, b)).status);
            assert.deepStrictEqual(st, ADMIN_ONLY.map(() => 401), st.join(',')); assert.equal(all(), before);
        });
        await check('② 틀린 열쇠로도 모두 401 · 파일 그대로', async () => {
            const st = []; for (const [m, u, b] of ADMIN_ONLY) st.push((await send(m, u, b, 'not-a-real-token')).status);
            assert.deepStrictEqual(st, ADMIN_ONLY.map(() => 401), st.join(',')); assert.equal(all(), before);
        });
        await check('③ 사용자가 쓰는 길은 열쇠 없이 그대로 된다(신고 건수·차단 여부)', async () => {
            const urls = ['/api/comment-reports/pending-count', '/api/blocks/check/dev-X'];
            const rs = []; for (const u of urls) rs.push(await fetch(base + u));
            assert.deepStrictEqual(rs.map((r) => r.status), urls.map(() => 200));
            assert.equal((await rs[1].json()).reportBlocked, true, 'dev-X 는 제보(대화) 차단');
        });
        await check('③-2 옛 제보 주소는 없어졌다(404) — 열쇠가 있어도 · 화면도 더 부르지 않는다', async () => {
            const token = auth.issueToken('test-only-password', false).token, st = [];
            for (const [m, u] of [['GET', '/api/reports'], ['GET', '/api/reports/r1?deviceId=dev-A'], ['POST', '/api/reports'], ['DELETE', '/api/reports/r1'], ['GET', '/api/reports/pending-answer?deviceId=dev-A']]) st.push((await send(m, u, null, token)).status);
            assert.deepStrictEqual(st, [404, 404, 404, 404, 404], st.join(','));
            for (const f of ['client/js/engagement/report_user.js', 'client/js/admin/admin_report.js']) assert.ok(!fs.readFileSync(path.join(root, f), 'utf8').includes('/api/reports'), f + ' 에 옛 주소가 남았다');
        });
        await check('④ 열쇠 없이 댓글 신고 접수(POST /api/comment-reports)는 401 이 아니다 — 사용자가 쓰는 길', async () => {
            const r = await send('POST', '/api/comment-reports', {}); assert.notEqual(r.status, 401);
        });
        await check('⑤ 맞는 열쇠(관리자 로그인)면 차단 등록·목록·해제·신고 처리가 된다', async () => {
            const token = auth.issueToken('test-only-password', false).token;
            assert.equal((await send('POST', '/api/blocks', { deviceId: 'dev-A', type: 'report', reason: '시험', duration: '7d' }, token)).status, 200);
            const bl = await (await send('GET', '/api/blocks', null, token)).json(); assert.deepStrictEqual(bl.reportBlocks.map((b) => b.deviceId), ['dev-X', 'dev-A']);
            assert.equal((await send('DELETE', '/api/blocks/dev-X/report', null, token)).status, 200);
            assert.equal((await send('GET', '/api/comment-reports?page=1', null, token)).status, 200);
            assert.equal((await send('PATCH', '/api/comment-reports/cr_1_a/status', { status: 'ignored' }, token)).status, 200);
        });

        await check('⑥ 화면: admin.js 의 fetch 가 관리자와 대화·댓글 신고·차단 주소에 열쇠를 붙인다 · 이름만 비슷한 주소·남의 서버에는 안 붙인다 · 열쇠가 없으면 안 붙인다', async () => {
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
                    await fetch('/api/admin-chat/rooms'); await fetch('/api/admin-chat/rooms/k1/close', { method: 'POST' }); await fetch('/api/admin-chat/pending-count');
                    await fetch('/api/blocks'); await fetch('/api/blocks', { method: 'POST', headers: J, body: '{}' }); await fetch('/api/blocks/dev%2FX/app', { method: 'DELETE' });
                    await fetch('/api/comment-reports?page=1&limit=20'); await fetch('/api/comment-reports/cr_1/status', { method: 'PATCH', headers: J, body: '{}' });
                    await fetch('/api/admin-chatty'); await fetch('/api/blockset'); await fetch('/api/other?next=/api/blocks');
                    await fetch(other + '/api/blocks').catch(() => {});
                    localStorage.removeItem('seagnal_admin_token'); sessionStorage.removeItem('seagnal_admin_token');
                    await fetch('/api/blocks'); await fetch('/api/admin-chat/rooms');
                }, 'http://127.0.0.1:' + ws2.address().port);
                assert.deepStrictEqual(seen, ['GET /api/admin-chat/rooms KEY123', 'POST /api/admin-chat/rooms/k1/close KEY123', 'GET /api/admin-chat/pending-count KEY123',
                    'GET /api/blocks KEY123', 'POST /api/blocks KEY123', 'DELETE /api/blocks/dev%2FX/app KEY123',
                    'GET /api/comment-reports?page=1&limit=20 KEY123', 'PATCH /api/comment-reports/cr_1/status KEY123',
                    'GET /api/admin-chatty -', 'GET /api/blockset -', 'GET /api/other?next=/api/blocks -', 'GET /api/blocks -',
                    'GET /api/blocks -', 'GET /api/admin-chat/rooms -'], seen.join('\n'));
            } finally { ws.close(); ws2.close(); }
        });
        // ★2026-12-08 제보 삭제·일괄 삭제는 옛 제보 화면과 함께 없어졌다(「관리자와 대화」에는 지우기가 없다) → 차단 해제만 본다.
        await check('⑦ 화면 글: 차단 해제가 거절되면 알린다(종전에는 아무 표시가 없었다)', () => {
            const src = fs.readFileSync(path.join(root, 'client/js/admin/admin_report.js'), 'utf8');
            assert.equal(src.split("alert('차단을 해제하지 못했습니다 (서버 응답 ' + res.status").length - 1, 1, '차단 해제');
            // ★2026-12-08 기기 ID(사용자가 보내는 아무 글)를 onclick 안 따옴표 속에 그대로 끼우지 않는다 — 차단 창·차단 목록(관리자 화면 스크립트 실행 통로였다)
            assert.ok(!/'\$\{(?:b\.)?deviceId\}'/.test(src), '기기 ID 를 onclick 글에 끼운 곳이 남았다');
            assert.ok(src.includes('window._confirmBlockUser(window._blockTargetId)') && src.includes('onclick="window._unblockUser(this.dataset.dev,'), '차단·해제 단추가 끼운 글 대신 담아 둔 값을 읽는다');
        });
        await check('⑧ 화면 글: 운영 병행 모드 — 상태를 못 읽으면 「미활성」으로 그리지 않고 읽기 실패를 띄운다 · 모르는 채로 켜고 끄지 않는다', () => {
            const src = fs.readFileSync(path.join(root, 'client/js/admin/admin.js'), 'utf8');
            const draw = src.slice(src.indexOf('async function renderMaintenanceWorkTab'), src.indexOf('window.saveWorkModeContent'));
            assert.ok(/else readFail = /.test(draw) && /if \(readFail\) \{[\s\S]{0,700}운영 병행 모드 상태를 읽지 못했습니다[\s\S]{0,600}다시 읽기[\s\S]{0,40}return;/.test(draw), '읽기 실패 화면');
            assert.ok(draw.indexOf('if (readFail)') < draw.indexOf("config.active ? '작업 중' : '미활성'"), '실패 확인이 상태 글보다 먼저');
            const tog = src.slice(src.indexOf('window.toggleWorkMode'), src.indexOf('window.saveMaintenanceContent'));
            assert.ok(/if \(!config\) \{ alert\('운영 병행 모드 상태를 읽지 못해 바꾸지 않았습니다[^']*'\); return; \}/.test(tog), '모르면 안 바꾼다');
            assert.ok(tog.indexOf('if (!config)') < tog.indexOf("method: 'POST'"), '확인이 저장보다 먼저');
        });
    } finally { if (browser) await browser.close(); if (server) server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
