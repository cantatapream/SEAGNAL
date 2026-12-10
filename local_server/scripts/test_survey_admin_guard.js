/**
 * ============================================================================
 * 파일명: local_server/scripts/test_survey_admin_guard.js
 * 역할  : 설문 관리자 주소 7개(만들기·고치기·지우기·마감·복제·응답 보기·CSV)가 관리자 열쇠(X-Admin-Token) 없이는 안 되는지 본다
 *         (2026-12-08 — 종전에는 열쇠 없이 열려 있어, 누구나 보는 목록에서 설문 번호만 얻으면 응답 보기로 응답자마다의
 *         기기 번호(deviceId)를 모을 수 있었다. 기기 번호는 이제 그 사람의 「관리자와 대화」 방을 여는 데 쓰인다).
 *         ① 서버(열쇠 없음·가짜 열쇠 → 401·파일 그대로 · 맞는 열쇠 → 된다 · 사용자 길 3개는 열쇠 없이 된다 · 기기 번호가 안 샌다)
 *         ② 화면(admin.js fetch 래퍼가 /api/surveys… 에 열쇠를 붙이고 이름만 비슷한 주소·남의 서버에는 안 붙이는지 ·
 *            사용자 설문 요청이 「401 → 로그아웃」을 일으키지 않는지 · CSV 를 fetch 로 받는지 · 거절을 「응답 없음」으로 안 보이는지 — 로컬 Chromium)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/routes/survey.js(requireAdminToken) · services/admin_auth.js(vm 으로 따로 돌림)
 *                client/js/admin/admin.js(window.fetch 래퍼 isSurveyApi) · client/js/admin/admin_survey.js(downloadSurveyCsv · 응답 목록 창 · 복제)
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES (등록은 오케스트레이터가 한다)
 * [로드 순서] 독립 검사 — 자료 폴더는 임시 폴더(surveys.json · survey_responses_*.json 모두 그 안), 외부 호출 없음.
 *             화면 사례는 로컬 Chromium(test_comment_admin_guard ⑦ 과 같은 방식).
 * [실행] NODE_PATH=/opt/node-tools/node_modules:/home/user/SEAGNAL/local_server/node_modules node local_server/scripts/test_survey_admin_guard.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('assert'), { createRequire } = require('module');
const root = path.join(__dirname, '../..'), express = require(path.join(root, 'local_server/node_modules/express'));
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'survey-guard-'));
    const dataDir = path.join(tmp, 'data'); fs.mkdirSync(dataDir);
    let server, browser;
    try {
        // 실제 관리자 인증 코드를 임시 폴더에서 돌린다(test_comment_admin_guard 와 같은 방식) — 실제 열쇠 파일·타이머를 건드리지 않는다.
        const authFile = path.join(root, 'local_server/services/admin_auth.js'), authMod = { exports: {} };
        vm.runInNewContext(fs.readFileSync(authFile, 'utf8'), { module: authMod, exports: authMod.exports, require: createRequire(authFile), __dirname: path.join(tmp, 'auth', 'services'), __filename: authFile,
            process: { env: { ADMIN_PASSWORD: 'test-only-password' } }, console: { log() {}, warn() {}, error() {} }, Buffer, Date, setInterval: () => ({ unref() {} }), clearInterval() {} }, { filename: authFile });
        fs.mkdirSync(path.join(tmp, 'auth', 'data'), { recursive: true });
        const auth = authMod.exports;
        require.cache[require.resolve(authFile)] = { id: authFile, filename: authFile, loaded: true, exports: auth };
        // 실제 라우터 — 자료 폴더만 임시 폴더로(survey.js 는 불러올 때 DATA_DIR 로 surveys.json 경로를 정하므로 그 전에 바꾼다)
        const cfgPath = require.resolve(path.join(root, 'local_server/config/server_config'));
        const realCfg = require(cfgPath);
        require.cache[cfgPath].exports = Object.assign({}, realCfg, { DATA_DIR: dataDir });
        const surveyRouter = require(path.join(root, 'local_server/routes/survey'));

        const sFile = path.join(dataDir, 'surveys.json'), rFile = (id) => path.join(dataDir, 'survey_responses_' + id + '.json');
        const SECRET = 'dev-SECRET-A';
        // 1001: 진행 중(응답 1건 — 기기 번호 SECRET) · 1002: 초안
        const seed = () => {
            for (const n of fs.readdirSync(dataDir)) fs.rmSync(path.join(dataDir, n), { force: true });
            fs.writeFileSync(sFile, JSON.stringify([
                { id: 1001, title: '만족도 조사', description: '', status: 'active', createdAt: '2026-12-01T10:00:00', startDate: '', endDate: '', allowAnonymous: true, allowMultipleSubmit: false,
                  questions: [{ qId: 1, type: 'radio', title: '좋았나요', options: ['예', '아니오'] }], responseCount: 1 },
                { id: 1002, title: '초안 설문', description: '', status: 'draft', createdAt: '2026-12-02T10:00:00', startDate: '', endDate: '', allowAnonymous: true, allowMultipleSubmit: false, questions: [], responseCount: 0 }
            ], null, 2));
            fs.writeFileSync(rFile(1001), JSON.stringify([{ responseId: 5001, surveyId: 1001, submittedAt: '2026-12-03T09:00:00', deviceId: SECRET, answers: { 1: '예' } }], null, 2));
        };
        const snap = () => fs.readdirSync(dataDir).sort().map((n) => n + '\n' + fs.readFileSync(path.join(dataDir, n), 'utf8')).join('\n----\n');
        const surveys = () => JSON.parse(fs.readFileSync(sFile, 'utf8'));
        seed();

        const app = express(); app.use(express.json()); app.use(surveyRouter);
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        const send = (method, url, body, token) => fetch(base + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { 'X-Admin-Token': token } : {}), body: body ? JSON.stringify(body) : undefined });
        const ADMIN = [
            ['POST', '/api/surveys', { title: '몰래 만든 설문', status: 'active' }],
            ['PUT', '/api/surveys/1001', { title: '바꾼 제목' }],
            ['DELETE', '/api/surveys/1001'],
            ['POST', '/api/surveys/1001/close'],
            ['POST', '/api/surveys/1001/duplicate'],
            ['GET', '/api/surveys/1001/responses'],
            ['GET', '/api/surveys/1001/csv']
        ];

        for (const [label, tok] of [['열쇠 없이', undefined], ['가짜 열쇠로', 'not-a-real-token']]) {
            for (const [m, u, b] of ADMIN) {
                await check(`① ${label} ${m} ${u} → 401 · 자료 파일 그대로 · 기기 번호 없음`, async () => {
                    seed(); const before = snap();
                    const r = await send(m, u, b, tok); const t = await r.text();
                    assert.equal(r.status, 401, t.slice(0, 200)); assert.ok(!t.includes(SECRET), t.slice(0, 200));
                    assert.equal(JSON.parse(t).code, 'ADMIN_AUTH_REQUIRED');
                    assert.equal(snap(), before);
                });
            }
        }

        await check('② 응답·CSV 는 열쇠 없이 어떤 모양으로 불러도 안 나온다(?page · 끝 빗금 · 대문자 주소)', async () => {
            seed();
            for (const u of ['/api/surveys/1001/responses?page=1&limit=500', '/api/surveys/1001/responses/', '/API/SURVEYS/1001/RESPONSES', '/api/surveys/1001/csv/', '/api/Surveys/1001/Csv']) {
                const r = await send('GET', u); const t = await r.text();
                assert.equal(r.status, 401, u + ' → ' + r.status + ' ' + t.slice(0, 120)); assert.ok(!t.includes(SECRET), u);
            }
        });

        await check('③ 사용자 길 3개는 열쇠 없이 된다(목록 · 진행 중 · 응답 제출) · 어느 응답에도 기기 번호가 없다', async () => {
            seed();
            const list = await send('GET', '/api/surveys'); const lt = await list.text();
            assert.equal(list.status, 200); assert.ok(!lt.includes(SECRET) && !/deviceId/.test(lt), lt.slice(0, 200)); assert.equal(JSON.parse(lt).length, 2);
            const paged = await send('GET', '/api/surveys?page=1&limit=25'); const pt = await paged.text();
            assert.equal(paged.status, 200); assert.ok(!pt.includes(SECRET) && !/deviceId/.test(pt)); assert.equal(JSON.parse(pt).pagination.total, 2);
            const act = await send('GET', '/api/surveys/active'); const at = await act.text();
            assert.equal(act.status, 200); assert.ok(!at.includes(SECRET) && !/deviceId/.test(at)); assert.deepStrictEqual(JSON.parse(at).map((s) => s.id), [1001]);
            const rs = await send('POST', '/api/surveys/1001/respond', { deviceId: 'dev-B', answers: { 1: '아니오' } }); const rt = await rs.text();
            assert.equal(rs.status, 200, rt); assert.ok(!rt.includes(SECRET) && !rt.includes('dev-B'), rt);
            assert.equal(JSON.parse(fs.readFileSync(rFile(1001), 'utf8')).length, 2);
            // 같은 기기가 또 내면 400(중복) — 401 이 아니다(래퍼가 로그아웃하지 않는다)
            assert.equal((await send('POST', '/api/surveys/1001/respond', { deviceId: 'dev-B', answers: {} })).status, 400);
            // 없는 설문은 404 — 역시 401 이 아니다
            assert.equal((await send('POST', '/api/surveys/9999/respond', { deviceId: 'dev-B', answers: {} })).status, 404);
        });

        await check('④ 맞는 열쇠(관리자 로그인): 만들기·고치기·마감·복제·응답 보기·CSV·지우기가 된다', async () => {
            seed(); const token = auth.issueToken('test-only-password', false).token;
            const c = await send('POST', '/api/surveys', { title: '새 설문', questions: [] }, token); assert.equal(c.status, 200);
            const newId = (await c.json()).survey.id; assert.ok(surveys().some((s) => s.id === newId && s.title === '새 설문'));
            assert.equal((await send('PUT', '/api/surveys/1001', { title: '고친 제목' }, token)).status, 200);
            assert.equal(surveys().find((s) => s.id === 1001).title, '고친 제목');
            assert.equal((await send('POST', '/api/surveys/1001/close', null, token)).status, 200);
            assert.equal(surveys().find((s) => s.id === 1001).status, 'closed');
            const d = await send('POST', '/api/surveys/1002/duplicate', null, token); assert.equal(d.status, 200);
            assert.ok(surveys().some((s) => s.title === '초안 설문 (복사본)'));
            const rr = await send('GET', '/api/surveys/1001/responses', null, token); assert.equal(rr.status, 200);
            assert.equal((await rr.json())[0].deviceId, SECRET, '관리자는 응답을 본다');
            const rp = await (await send('GET', '/api/surveys/1001/responses?page=1', null, token)).json(); assert.equal(rp.pagination.total, 1);
            const csv = await send('GET', '/api/surveys/1001/csv', null, token); assert.equal(csv.status, 200);
            assert.ok(/text\/csv/.test(csv.headers.get('content-type'))); const ct = await csv.text();
            assert.ok(ct.includes('좋았나요') && ct.includes('"예"'), ct); assert.ok(!ct.includes(SECRET), 'CSV 에는 기기 번호 칸이 없다');
            assert.equal((await send('DELETE', '/api/surveys/1001', null, token)).status, 200);
            assert.ok(!surveys().some((s) => s.id === 1001)); assert.ok(!fs.existsSync(rFile(1001)), '응답 파일도 지워진다');
        });

        // ---------------------------------------------------------------- 화면
        const { chromium } = require('playwright'); const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
        browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
        const PAGE_HTML = '<!doctype html><title>t</title><script>window.adminAuthenticated = {}; window.CONFIG = { API_BASE: "" };</script>';
        /** admin.js(필요하면 admin_survey.js 도)를 띄운 새 창. @param {string} url @param {boolean} withSurvey @returns {Promise<import('playwright').Page>} [연계] ← ⑤~⑧ */
        const openPage = async (url, token, withSurvey) => {
            const page = await browser.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
            await page.goto(url);
            if (token) await page.evaluate((t) => localStorage.setItem('seagnal_admin_token', t), token);
            await page.addScriptTag({ path: path.join(root, 'client/js/admin/admin.js') });
            if (withSurvey) await page.addScriptTag({ path: path.join(root, 'client/js/admin/admin_survey.js') });
            assert.equal(await page.evaluate(() => window.fetch.name), 'adminAwareFetch', 'admin.js 가 fetch 를 감쌌다 — 페이지 오류: ' + errs.join(' / '));
            return page;
        };

        await check('⑤ 화면: admin.js 의 fetch 가 /api/surveys·/api/surveys/… 에 열쇠를 붙인다 · 이름만 비슷한 주소·?뒤·남의 서버에는 안 붙인다 · 열쇠가 없으면 안 붙인다', async () => {
            const seen = [], web = express();
            web.get('/', (req, res) => res.type('html').send(PAGE_HTML));
            web.use((req, res) => { if (req.path.indexOf('/api/') === 0) seen.push(req.method + ' ' + req.originalUrl + ' ' + (req.get('X-Admin-Token') || '-')); res.json({ ok: true }); });
            const ws = web.listen(0, '127.0.0.1'); await new Promise((r) => ws.once('listening', r));
            const ws2 = web.listen(0, '127.0.0.1'); await new Promise((r) => ws2.once('listening', r));
            try {
                const page = await openPage('http://127.0.0.1:' + ws.address().port + '/', 'KEY123', false);
                await page.evaluate(async (other) => {
                    const J = { 'Content-Type': 'application/json' };
                    await fetch(CONFIG.API_BASE + '/api/surveys'); await fetch(CONFIG.API_BASE + '/api/surveys?page=1&limit=25');
                    await fetch('/api/surveys', { method: 'POST', headers: J, body: '{}' }); await fetch('/api/surveys/1', { method: 'PUT', headers: J, body: '{}' });
                    await fetch('/api/surveys/1', { method: 'DELETE' }); await fetch('/api/surveys/1/close', { method: 'POST' }); await fetch('/api/surveys/1/duplicate', { method: 'POST' });
                    await fetch('/api/surveys/1/responses?page=1&limit=50'); await fetch(location.origin + '/api/surveys/1/csv');
                    await fetch('/api/surveys/active'); await fetch('/api/surveys/1/respond', { method: 'POST', headers: J, body: '{}' });
                    await fetch('/api/surveysx'); await fetch('/api/surveys-x/1'); await fetch('/api/other?next=/api/surveys/1/responses');
                    await fetch(other + '/api/surveys/1/responses').catch(() => {});
                    localStorage.removeItem('seagnal_admin_token'); sessionStorage.removeItem('seagnal_admin_token');
                    await fetch('/api/surveys/1/responses');
                }, 'http://127.0.0.1:' + ws2.address().port);
                assert.deepStrictEqual(seen, ['GET /api/surveys KEY123', 'GET /api/surveys?page=1&limit=25 KEY123',
                    'POST /api/surveys KEY123', 'PUT /api/surveys/1 KEY123', 'DELETE /api/surveys/1 KEY123', 'POST /api/surveys/1/close KEY123', 'POST /api/surveys/1/duplicate KEY123',
                    'GET /api/surveys/1/responses?page=1&limit=50 KEY123', 'GET /api/surveys/1/csv KEY123',
                    'GET /api/surveys/active KEY123', 'POST /api/surveys/1/respond KEY123',
                    'GET /api/surveysx -', 'GET /api/surveys-x/1 -', 'GET /api/other?next=/api/surveys/1/responses -',
                    'GET /api/surveys/1/responses -', 'GET /api/surveys/1/responses -'], seen.join('\n'));
                await page.close();
            } finally { ws.close(); ws2.close(); }
        });

        // 실제 설문 라우터를 화면과 같은 출처에 붙인 서버 — ⑥~⑧
        const web = express(); web.use(express.json());
        web.get('/', (req, res) => res.type('html').send(PAGE_HTML));
        web.use(surveyRouter);
        const ws = web.listen(0, '127.0.0.1'); await new Promise((r) => ws.once('listening', r));
        const webBase = 'http://127.0.0.1:' + ws.address().port + '/';
        try {
            await check('⑥ 화면: 열쇠가 낡은(서버가 모르는) 관리자 기기에서도 사용자 설문(진행 중·응답 제출·목록)은 로그아웃을 일으키지 않는다 · 관리자 주소의 401 만 열쇠를 지운다', async () => {
                seed(); const page = await openPage(webBase, 'STALE-TOKEN', false);
                const st = await page.evaluate(async () => {
                    const out = [];
                    out.push((await fetch('/api/surveys/active')).status);
                    out.push((await fetch('/api/surveys/1001/respond', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deviceId: 'dev-C', answers: { 1: '예' } }) })).status);
                    out.push((await fetch('/api/surveys/1001/respond', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deviceId: 'dev-C', answers: {} }) })).status);
                    out.push((await fetch('/api/surveys')).status);
                    out.push(localStorage.getItem('seagnal_admin_token'));
                    out.push((await fetch('/api/surveys/1001/responses')).status);
                    out.push(localStorage.getItem('seagnal_admin_token'));
                    return out;
                });
                assert.deepStrictEqual(st, [200, 200, 400, 200, 'STALE-TOKEN', 401, null]);
                await page.close();
            });

            await check('⑦ 화면: CSV 받기가 fetch(열쇠 붙음)로 내려받는다 · 거절이면 「CSV 를 받지 못했습니다 (서버 응답 401)」 · 링크 방식(a.href = …/csv)은 없다', async () => {
                const src = fs.readFileSync(path.join(root, 'client/js/admin/admin_survey.js'), 'utf8');
                assert.ok(!/a\.href\s*=\s*CONFIG\.API_BASE\s*\+\s*`\/api\/surveys\/\$\{surveyId\}\/csv`/.test(src), '옛 링크 방식이 남아 있다');
                assert.ok(/await fetch\(CONFIG\.API_BASE \+ `\/api\/surveys\/\$\{surveyId\}\/csv`\)/.test(src), 'fetch 로 받는다');
                seed(); const token = auth.issueToken('test-only-password', false).token;
                const page = await openPage(webBase, token, true);
                const dialogs = []; page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
                // 붙인 파일 이름은 a.download 로 본다 — 이 환경의 headless Chromium 은 한글 이름 내려받기를 'download' 로 바꿔 알려 준다(abc.csv 는 그대로 — 2026-12-08 실측).
                await page.evaluate(() => { window.__dlNames = []; const orig = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { window.__dlNames.push(this.download + ' ' + this.href.slice(0, 5)); return orig.call(this); }; window.__revoked = []; const rv = URL.revokeObjectURL.bind(URL); URL.revokeObjectURL = (u) => { window.__revoked.push(u.slice(0, 5)); rv(u); }; });
                const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.evaluate(() => window.downloadSurveyCsv(1001))]);
                assert.deepStrictEqual(await page.evaluate(() => window.__dlNames), ['만족도 조사_' + new Date().toISOString().slice(0, 10) + '.csv blob:']);
                const body = fs.readFileSync(await dl.path(), 'utf8'); assert.ok(body.includes('좋았나요') && body.includes('"예"'), body);
                assert.deepStrictEqual(dialogs, []);
                await page.waitForFunction(() => window.__revoked.length === 1, null, { timeout: 3000 }); // 임시 주소를 푼다
                // 열쇠가 틀리면(래퍼가 401 을 받고 열쇠를 지운다) 내려받지 않고 알린다
                await page.evaluate(() => localStorage.setItem('seagnal_admin_token', 'not-a-real-token'));
                let downloaded = false; page.on('download', () => { downloaded = true; });
                await page.evaluate(() => window.downloadSurveyCsv(1001));
                assert.deepStrictEqual(dialogs, ['CSV 를 받지 못했습니다 (서버 응답 401)']); assert.equal(downloaded, false);
                await page.close();
            });

            await check('⑧ 화면: 열쇠가 틀리면 응답 목록 창·결과 차트는 「아직 응답이 없습니다」가 아니라 「로드 실패 … 401」 · 복제는 「복제되었습니다」가 아니라 「복제 실패」', async () => {
                seed(); const page = await openPage(webBase, 'not-a-real-token', true);
                const dialogs = []; page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
                await page.evaluate(() => window.viewSurveyResponses(1001));
                await page.waitForFunction(() => !/로딩 중/.test(document.getElementById('survey-response-modal-body').textContent), null, { timeout: 5000 });
                const modal = await page.evaluate(() => document.getElementById('survey-response-modal-body').textContent);
                assert.ok(/로드 실패/.test(modal) && /401/.test(modal) && !/아직 응답이 없습니다/.test(modal), modal);
                await page.evaluate(() => { localStorage.setItem('seagnal_admin_token', 'not-a-real-token'); document.body.insertAdjacentHTML('beforeend', '<select id="sv-result-select"><option value="1001">x</option></select><div id="sv-result-body"></div>'); });
                await page.evaluate(() => window.loadSurveyResult());
                const result = await page.evaluate(() => document.getElementById('sv-result-body').textContent);
                assert.ok(/로드 실패/.test(result) && /401/.test(result) && !/아직 응답이 없습니다/.test(result), result);
                const before = snap();
                await page.evaluate(() => { localStorage.setItem('seagnal_admin_token', 'not-a-real-token'); return window.duplicateSurvey(1002); });
                assert.equal(dialogs.length, 2, dialogs.join(' / ')); assert.ok(/복제하시겠습니까/.test(dialogs[0]));
                assert.ok(/복제 실패/.test(dialogs[1]) && /401/.test(dialogs[1]) && !/복제되었습니다/.test(dialogs[1]), dialogs[1]);
                assert.equal(snap(), before);
                await page.close();
            });
        } finally { ws.close(); }
    } finally { if (browser) await browser.close(); if (server) server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽음:', e); process.exit(1); });
