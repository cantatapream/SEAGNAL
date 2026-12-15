'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/test_claude_relay_ui.js
 * 역할  : 관리자 센터 「클로드」 탭을 실제 화면(Chromium)으로 눌러 본다 — 글 쓰기 → 세션 깨움 → 세션의 진행·답·「정하실 것」이 화면에 나타남 →
 *         버튼·글로 답하기 → 예약 작업 현황 새로 고침 → 보고함 → 실패했을 때 [다시 보내기] → 상태를 못 받았을 때 「못 본 것」.
 *         독립 검토(2026-12-15) 뒤 더한 것: 「같이 쓰기」는 연결 시험 세션이 응답해야 켜진다 · 「보내는 중」 표시 · 대화방마다 쓰다 만 글 ·
 *         세션이 답을 받고도 처리하지 못한 「정하실 것」은 붉게 · 관리자 인증 만료(401)면 안내하고 폴링을 멈춘다 · 끊겨도 앞서 그린 화면은 남는다.
 *         서버 쪽은 진짜 경로(routes/claude_relay.js)와 진짜 중계소(services/claude_relay.js)를 임시 파일로 돌리고,
 *         세션 깨우기(fetch)·푸시만 가짜다. 세션 노릇은 시험이 세션 경로(/api/claude-relay/*)를 직접 불러서 한다.
 * 사용자 2026-12-15: 「네이티브 앱에서 그 세션에 대해서 얘기를 하면 그 내가 요구한 내용이 세션으로 전달돼서 그 세션 대화 내용이 다시 네이티브 앱으로 전달되도록」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상 : client/js/admin/admin_claude_relay.js · client/js/admin/admin.js(탭 등록·관리자 토큰 붙이기) · client/js/push/push_open.js(화면 열쇠 'claude')
 *                · local_server/routes/claude_relay.js(진짜) · services/claude_relay.js(진짜, 임시 파일)
 *  - 가짜      : services/admin_auth.js(X-Admin-Token: good 만 통과) · 깨우기 fetch · 푸시
 *  - 실행      : node local_server/scripts/test_claude_relay_ui.js   (scripts/refactor/verify_all.sh SUITES 에 등록) · 시각 의존 없음
 *                CR_SHOT_DIR=<폴더> 를 주면 화면 그림을 남긴다
 * [로드 순서] 없음(시험)
 * ============================================================================
 */
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert'), express = require('express');
// playwright-core(CI) 와 playwright(이 컨테이너) 어느 쪽이든 받는다(test_safety_late_overlay.js 와 같은 방식).
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const root = path.join(__dirname, '..', '..'), LS = path.join(__dirname, '..');
const KEY = 'k'.repeat(40);
const TIDE = 't'.repeat(40);   // 조석 열쇠 — 예약 작업 목록 올리기 문만 이 열쇠도 받는다

// 관리자 인증을 가짜로 — X-Admin-Token: good 만 통과(test_news_admin.js 와 같은 방식)
const authPath = require.resolve(path.join(LS, 'services/admin_auth'));
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { requireAdminToken: (req, res, next) => (req.get('X-Admin-Token') === 'good' ? next() : res.status(401).json({ ok: false, error: '관리자 인증 필요' })) } };

const Relay = require(path.join(LS, 'services/claude_relay'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crui-'));
const fires = [], pushes = [];
const net = { fireStatus: 200, stateDown: 0, hold: null };   // stateDown: 0 정상 · 503 끊김 · 401 인증 만료 / hold: 깨우기 응답을 붙잡아 두는 약속(「보내는 중」 시험)
let stateCalls = 0;   // 화면이 상태를 받아 간 횟수(폴링이 돌았는지 본다)
const env = { FLY_APP_NAME: 'seagnal-server', NARIYA_ROUTINE_FIRE_URL: 'https://api.anthropic.com/v1/claude_code/routines/trig_x/fire', NARIYA_ROUTINE_TOKEN: 'tok', NARIYA_AUTOMATION_TOKEN: KEY, TIDE_YEAR_AUTOMATION_TOKEN: TIDE };
const relay = Relay.createRelay({
    file: path.join(tmp, 'state.json'), env,
    fetch: async (url, init) => { fires.push(JSON.parse(init.body).text); if (net.hold) await net.hold; return { ok: net.fireStatus === 200, status: net.fireStatus, json: async () => ({ claude_code_session_url: 'https://claude.ai/code/session_test' }) }; },
    push: async (title, body, data) => { pushes.push({ title, body, data }); return { sent: 1 }; },
    setTick: () => null,
});
Relay.forDefault = () => relay;   // 경로 파일은 부를 때마다 Relay.forDefault() 를 본다
const router = require(path.join(LS, 'routes/claude_relay'));

let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }
const runId = (i) => { const m = /run_id=(\S+)/.exec(fires[i == null ? fires.length - 1 : i] || ''); return m && m[1]; };   // 번호를 안 주면 가장 최근에 깨운 것

(async () => {
    let browser, server;
    try {
        const app = express();
        app.use('/api/admin/claude-relay/state', (q, r, next) => { stateCalls++; return net.stateDown ? r.status(net.stateDown).json({ error: '시험용 끊김' }) : next(); });
        // CR_SLOW_MS=400 처럼 주면 관리자 경로의 응답을 그만큼 늦춘다 — 느린 CI 를 흉내 내, 「다시 그리기 전에 판정하는」 시험을 가려낸다(평소에는 0).
        if (+process.env.CR_SLOW_MS) app.use('/api/admin/claude-relay', (q, r, next) => setTimeout(next, +process.env.CR_SLOW_MS));
        app.use(router);
        app.get('/', (q, r) => r.sendFile(path.join(root, 'client/index2.html')));
        app.use(express.static(path.join(root, 'client')));
        app.use('/api', (q, r) => r.status(404).json({ ok: false }));
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        /** 세션 노릇 — 세션 경로를 자동화 열쇠로 부른다. @returns {Promise<{status:number, body:object}>} */
        const session = async (p, body, key) => { const r = await fetch(base + '/api/claude-relay/' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Automation-Token': key || KEY }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };

        browser = await chromium.launch({ ...((process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE) ? { executablePath: process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE } : {}), args: ['--no-sandbox'] });
        const page = await (await browser.newContext({ viewport: { width: 412, height: 915 }, timezoneId: 'Asia/Seoul' })).newPage();
        const pageErrors = [];
        page.on('pageerror', (e) => pageErrors.push(e.message));
        await page.route('**/*', (r) => r.request().url().startsWith(base) ? r.continue() : r.abort());
        await page.addInitScript(() => { try { localStorage.setItem('seagnal_admin_token', 'good'); localStorage.setItem('seagnal_admin_mode', 'true'); } catch (e) { /* 저장소 없음 */ } });
        await page.clock.install();   // 시계는 그대로 흐른다 — 30초 폴링만 fastForward 로 당긴다
        await page.goto(base + '/');
        await page.waitForFunction(() => typeof window.showUnifiedAdminModal === 'function' && typeof window.renderClaudeRelayTab === 'function', null, { timeout: 30000 });
        const box = '#unified-admin-body [data-claude-relay]';
        const text = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText : null; }, sel);
        const has = (t, ms) => page.waitForFunction(([s, x]) => { const e = document.querySelector(s); return !!e && e.innerText.indexOf(x) >= 0; }, [box, t], { timeout: ms || 9000 });
        const click = (sel) => page.click(box + ' ' + sel);
        // ⚠버튼 동작은 「알림 줄에 결과 쓰기 → 서버에서 상태 다시 받기 → 화면 다시 그리기」 순서다. 알림 줄 글만 기다리고 곧바로 화면을 판정하면 아직 옛 화면일 수 있다
        //   (2026-12-15 main 의 전체 검사가 실제로 그렇게 실패했다 — 「새 대화」 뒤 말풍선 0개). 화면 판정 앞에는 그 화면에 생길 것(appear)·사라질 것(gone)을 기다린다.
        const appear = (sel) => page.waitForSelector(box + ' ' + sel, { state: 'attached', timeout: 9000 });
        const gone = (sel) => page.waitForSelector(box + ' ' + sel, { state: 'detached', timeout: 9000 });
        const lacks = (t) => page.waitForFunction(([s, x]) => { const e = document.querySelector(s); return !!e && e.innerText.indexOf(x) < 0; }, [box, t], { timeout: 9000 });
        /** CR_SHOT_DIR 를 주면 그 폴더에 화면 그림을 남긴다(사람이 모양을 볼 때만 — 판정에는 안 쓴다). */
        const shot = async (name) => { if (process.env.CR_SHOT_DIR) await page.screenshot({ path: path.join(process.env.CR_SHOT_DIR, name + '.png') }); };
        const openTab = async () => { await page.evaluate(() => window.showUnifiedAdminModal('claude')); await page.waitForSelector(box + ' [data-cr-sub]', { timeout: 9000 }); };

        await openTab();

        await check('관리자 센터에 「클로드」 탭이 있고 열면 방이 그려진다 — 연결 전에는 「전달되지 않습니다」 경고가 보인다', async () => {
            assert.strictEqual(await page.evaluate(() => { const b = document.querySelector('.admin-main-tab[data-tab="claude"]'); return b && b.classList.contains('active') && b.innerText.trim(); }), '클로드');
            const t = await text(box);
            assert.ok(/세션 연결 전 — 글을 써도 세션에 전달되지 않습니다/.test(t), t);
            assert.ok(/아직 대화가 없습니다/.test(t) && /새 대화/.test(t), t);
            assert.strictEqual(await page.evaluate((s) => getComputedStyle(document.querySelector(s + ' [data-cr-msg]')).display, box), 'none', '알릴 것이 없으면 알림 줄은 숨는다');
            await click('[data-cr-act="sub"][data-sub="tasks"]');
            await has('아직 올라온 목록이 없습니다');
            assert.strictEqual(await page.locator(box + ' [data-cr-act="refresh"]').count(), 0, '세션을 깨워 목록을 읽게 하는 버튼은 없다(깨워진 세션은 목록을 못 읽는다)');
            await click('[data-cr-act="sub"][data-sub="chat"]');
            await appear('[data-cr-sub="chat"]');
        });
        await check('「같이 쓰기 켜기」 — 확인 창에 동의해야 시험 세션을 깨우고, 그 세션이 응답해야 「연결됨」이 된다(그 전에는 「연결 시험 중」)', async () => {
            if (!(await page.evaluate((s) => document.querySelector(s + ' [data-cr-conn]').open, box))) await page.click(box + ' [data-cr-conn] summary');
            let asked = '';
            page.once('dialog', (d) => { asked = d.message(); d.dismiss(); });
            await click('[data-cr-act="channel"]');
            assert.ok(/안내 문단이 들어가 있나요/.test(asked), asked);
            assert.strictEqual(relay._state().channel, 'off', '취소하면 켜지지 않는다'); assert.strictEqual(fires.length, 0);
            page.once('dialog', (d) => d.accept());
            await click('[data-cr-act="channel"]');
            await has('연결 시험 세션을 깨웠습니다');
            await has('연결 시험 중 — 시험 세션이 응답하면 켜집니다');
            assert.strictEqual(relay._state().channel, 'probing'); assert.ok(/ kind=tasks$/.test(fires[0]), fires[0]);
            assert.strictEqual(await page.evaluate((s) => { const m = document.querySelector(s + ' [data-cr-msg]'), h = document.querySelector('#unified-admin-body'); return m.getBoundingClientRect().top >= h.getBoundingClientRect().top - 1 && m.getBoundingClientRect().bottom <= innerHeight; }, box), true, '알림 줄은 화면 안(맨 위)에 보여야 한다');
            assert.strictEqual((await session('claim', { run_id: runId() })).status, 200);
            await has('세션 연결됨 — 법령 자동 반영 창구를 같이 씀');   // 시험 중에는 5초마다 다시 받는다
            assert.strictEqual(relay._state().channel, 'autorun');
            assert.strictEqual(await page.evaluate((s) => getComputedStyle(document.querySelector(s + ' [data-cr-msg]')).display, box), 'none', '연결되면 「시험 세션을 깨웠습니다」 알림은 스스로 닫힌다(낡은 알림이 남지 않게)');
            await session('done', { run_id: runId(), outcome: 'answer', text: '연결 시험에 응답했습니다.' });
            assert.strictEqual(pushes.length, 0, '연결 시험이 잘 되면 푸시하지 않는다');
        });
        await check('새 대화 → 글 쓰고 [보내기] → 대화방에 내 글이 보이고 세션을 한 번 깨운다(관리자 토큰이 붙어 간다)', async () => {
            await click('[data-cr-act="new"]');
            await has('새 대화');
            await page.fill(box + ' [data-cr-text]', '어젯밤 브리핑 세션 어떻게 됐어?\n<img src=x onerror="window.__xss=1">');
            await click('[data-cr-act="send"]');
            await has('세션에 전달했습니다 — 답이 오면 알림을 보냅니다.');
            await appear('[data-cr-bubble="admin"]'); await has('세션에 전달했습니다 — 시작을 기다리는 중');
            assert.strictEqual(fires.length, 2); assert.ok(/^claude-relay run_id=cr-\d{12}-[0-9a-f]{16} kind=ask$/.test(fires[1]), fires[1]);
            assert.strictEqual(await page.locator(box + ' [data-cr-bubble="admin"]').count(), 1);
            assert.strictEqual(await page.inputValue(box + ' [data-cr-text]'), '', '보낸 뒤 글 칸이 비워져야 한다');
            assert.ok(/세션에 전달했습니다 — 시작을 기다리는 중/.test(await text(box + ' [data-cr-note]')));
        });
        await check('글에 든 태그는 글자로만 보인다(실행되지 않는다)', async () => {
            assert.ok((await text(box + ' [data-cr-bubble="admin"]')).includes('<img src=x onerror='));
            assert.strictEqual(await page.evaluate(() => window.__xss), undefined);
        });
        await check('세션이 일을 가져가고 진행 글을 올리면 화면의 진행 줄이 바뀐다(폴링) — 그동안 쓰던 글은 남는다', async () => {
            const c = await session('claim', { run_id: runId() });
            assert.strictEqual(c.status, 200); assert.strictEqual(c.body.new.length, 1); assert.ok(c.body.new[0].text.startsWith('어젯밤 브리핑'));
            await page.fill(box + ' [data-cr-text]', '쓰는 중인 글');
            await page.focus(box + ' [data-cr-text]');
            await session('progress', { run_id: runId(), text: '브리핑 기록을 읽는 중' });
            await has('브리핑 기록을 읽는 중');
            assert.strictEqual(await page.inputValue(box + ' [data-cr-text]'), '쓰는 중인 글');
            assert.strictEqual(await page.evaluate(() => document.activeElement && document.activeElement.hasAttribute('data-cr-text')), true, '글 칸이 다시 만들어지면 자판이 닫힌다');
            assert.ok(/작업 중/.test(await text(box)));
            await page.fill(box + ' [data-cr-text]', '');
        });
        let decId;
        await check('세션의 끝 보고 → 클로드 답·변경 제안 링크·「정하실 것」이 화면에 나타나고 푸시가 한 통 나간다(누르면 「클로드」 화면)', async () => {
            const d = await session('done', { run_id: runId(), outcome: 'answer', text: '어젯밤 판은 정상으로 끝났습니다.', pr_url: 'https://github.com/cantatapream/SEAGNAL/pull/9',
                decisions: [{ title: '남은 오류 2건도 고칠까요?', background: '둘 다 문구 오류입니다.', options: ['고친다(추천)', '그대로 둔다'], why: '사용자에게 보이는 글이라서' }] });
            assert.strictEqual(d.status, 200);
            await has('어젯밤 판은 정상으로 끝났습니다.');
            assert.strictEqual(await page.getAttribute(box + ' [data-cr-bubble="claude"] a', 'href'), 'https://github.com/cantatapream/SEAGNAL/pull/9');
            const t = await text(box);
            assert.ok(/남은 오류 2건도 고칠까요\?/.test(t) && /고친다\(추천\)/.test(t) && /그대로 둔다/.test(t) && /추천 까닭: 사용자에게 보이는 글이라서/.test(t), t);
            assert.strictEqual(pushes.length, 1); assert.ok(/^🛠 클로드 조치 — /.test(pushes[0].title), pushes[0].title);
            assert.strictEqual(pushes[0].data.adminScreen, 'claude'); assert.ok(/정하실 것 1건/.test(pushes[0].body));
            decId = relay._state().decisions[0].id;
            await shot('1_room');
        });
        await check('결정 글 칸에 쓰는 중이면 폴링이 그 칸을 갈지 않는다 · 칸에서 나오면 다시 그리고 쓰던 글은 남는다', async () => {
            await page.fill(box + ' [data-cr-dectext]', '둘 중 하나만');
            await page.focus(box + ' [data-cr-dectext]');
            await page.evaluate(() => { window.__mark = document.querySelector('[data-cr-dectext]'); });
            await session('report', { task: '시험 보고', stage: 'start', text: '폴링을 한 번 돌리려는 줄' });
            const calls = stateCalls;
            await page.clock.fastForward(31000);   // 쉬는 중 폴링은 30초 — 기다리지 않고 화면 시계를 당긴다
            await page.waitForFunction(() => true); while (stateCalls === calls) await new Promise((r) => setTimeout(r, 50));
            await page.waitForTimeout(300);
            assert.strictEqual(await page.evaluate(() => window.__mark === document.querySelector('[data-cr-dectext]')), true, '쓰는 중인 칸이 새로 만들어졌다');
            assert.strictEqual(await page.inputValue(box + ' [data-cr-dectext]'), '둘 중 하나만');
            await click('[data-cr-act="back"]');
            await page.waitForSelector(box + ' [data-cr-decisions]');
            assert.strictEqual(await page.evaluate(() => window.__mark === document.querySelector('[data-cr-dectext]')), false, '버튼을 누르면 다시 그린다');
            assert.strictEqual(await page.inputValue(box + ' [data-cr-dectext]'), '둘 중 하나만');
        });
        await check('첫 화면 — 「정하실 것 1건」과 대화방 목록(방 제목·마지막 글) · 탭에 N 뱃지', async () => {
            const t = await text(box);
            assert.ok(/정하실 것 1건/.test(t) && /대화방: 어젯밤 브리핑 세션 어떻게 됐어\?/.test(t) && /클로드: 어젯밤 판은 정상으로 끝났습니다\./.test(t), t);
            assert.strictEqual(await page.locator('.admin-main-tab[data-tab="claude"] [data-claude-badge]').count(), 1, '탭을 보는 동안에는 그릴 때마다 뱃지를 맞춘다');
            await shot('2_first');
        });
        await check('보기 버튼으로 답한다 → 서버에 답이 남고 새 세션을 깨운다 · 화면에 「답함」 · N 뱃지가 사라진다', async () => {
            await click('[data-cr-act="answer"][data-choice="0"]');
            await has('답함(');
            const d = relay._state().decisions.find((x) => x.id === decId);
            assert.strictEqual(d.answer.choice, 0); assert.strictEqual(d.answer.label, '고친다(추천)');
            assert.strictEqual(fires.length, 3);
            await has('답하고 세션 처리를 기다리는 것 1건');
            assert.ok(/정하실 것 0건/.test(await text(box)));
            assert.strictEqual(await page.locator('.admin-main-tab[data-tab="claude"] [data-claude-badge]').count(), 0);
        });
        await check('세션이 처리하기 전에는 글로 답을 바꿀 수 있다 · 새 세션은 그 답을 받는다 · 처리하면 화면에서 사라진다', async () => {
            await page.fill(box + ' [data-cr-dectext]', '하나만 고쳐 주세요');
            await click('[data-cr-act="answer-text"]');
            await has('하나만 고쳐 주세요');
            assert.strictEqual(fires.length, 3, '이미 깨운 세션이 있으면 또 깨우지 않는다');
            const c = await session('claim', { run_id: runId() });
            assert.strictEqual(c.body.answers.length, 1); assert.strictEqual(c.body.answers[0].answer.text, '하나만 고쳐 주세요'); assert.strictEqual(c.body.answers[0].answer.label, null);
            assert.ok(c.body.history.some((m) => m.role === 'claude' && /정상으로 끝났습니다/.test(m.text)), '새 세션은 앞 대화를 받는다');
            await session('done', { run_id: runId(), outcome: 'answer', text: '하나만 고쳤습니다.', handled_decision_ids: [decId] });
            await click('[data-cr-act="sub"][data-sub="chat"]');
            await has('클로드: 하나만 고쳤습니다.');
            assert.strictEqual(await page.locator(box + ' [data-cr-decisions]').count(), 0);
            assert.ok(/^🤖 클로드 답변 — /.test(pushes[1].title), pushes[1].title);
        });
        await check('예약 작업 — 올라온 목록이 「몇 시 기준」·주기와 함께 보인다(조석 열쇠로도 올릴 수 있다) · 오래되면 경고 · 다른 방 바로 가기 셋', async () => {
            await click('[data-cr-act="sub"][data-sub="tasks"]');
            await has('아직 올라온 목록이 없습니다');   // 연결 시험 세션은 목록을 올리지 않는다
            assert.strictEqual(await page.locator(box + ' [data-cr-act="goto"]').count(), 3);
            assert.ok(/자동반영 방/.test(await text(box)) && /AI 브리핑 방/.test(await text(box)) && /조석 방/.test(await text(box)));
            const list = { every_hours: 3, tasks: [{ name: '연안 브리핑 정시 판', enabled: true, schedule: '매일 05:48', next: '12-16 05:48', last_status: '성공', last_at: '12-15 05:48' }, { name: '꺼 둔 작업', enabled: false }] };
            assert.strictEqual((await session('tasks', list, 'wrong')).status, 401);
            assert.strictEqual((await session('report', { task: '조석 열쇠로 보고', stage: 'done', text: 'x' }, TIDE)).status, 401, '조석 열쇠로는 목록 올리기만 된다');
            const up = await session('tasks', list, TIDE);
            assert.strictEqual(up.status, 200); assert.strictEqual(up.body.tasks, 2);
            await click('[data-cr-act="sub"][data-sub="tasks"]');   // 같은 하위 탭을 다시 누르면 다시 그린다(다른 탭을 거치면 그 탭이 잠깐 그려져 「사라짐」 기다림이 일찍 끝난다)
            await has('연안 브리핑 정시 판');
            let t = await text(box);
            assert.ok(/\d\d-\d\d \d\d:\d\d 기준 · 2개/.test(t) && /주기 매일 05:48 · 다음 12-16 05:48 · 마지막 성공 \(12-15 05:48\)/.test(t) && /꺼짐/.test(t) && /마지막 기록 없음/.test(t), t);
            assert.ok(/3시간마다 읽어 올립니다/.test(t) && !/목록이 오래됐습니다/.test(t), t);
            assert.strictEqual(await page.locator(box + ' [data-cr-act="refresh"]').count(), 0);
            assert.strictEqual(fires.length, 3, '목록 올리기는 세션을 깨우지 않는다'); assert.strictEqual(pushes.length, 2, '목록 올리기는 푸시하지 않는다');
            await shot('3_tasks');
            // 올리는 예약 작업이 멈춰 주기의 두 배(6시간)가 넘도록 새 목록이 없으면 화면이 알린다
            relay._state().tasks.at -= 7 * 3600000;
            await click('[data-cr-act="sub"][data-sub="tasks"]');   // 같은 하위 탭을 다시 누르면 다시 그린다(다른 탭을 거치면 그 탭이 잠깐 그려져 「사라짐」 기다림이 일찍 끝난다)
            await has('목록이 오래됐습니다');
            t = await text(box);
            assert.ok(/3시간마다 올라와야 하는데/.test(t) && /연안 브리핑 정시 판/.test(t), t);
            await shot('3b_tasks_stale');
            assert.strictEqual((await session('tasks', list)).status, 200);   // 자동 반영 열쇠로도 올릴 수 있다
            await click('[data-cr-act="sub"][data-sub="tasks"]');   // 같은 하위 탭을 다시 누르면 다시 그린다(다른 탭을 거치면 그 탭이 잠깐 그려져 「사라짐」 기다림이 일찍 끝난다)
            await lacks('목록이 오래됐습니다');
            assert.ok(/3시간마다 읽어 올립니다/.test(await text(box)));
        });
        // 답 글 견본 — 클로드가 실제로 쓰는 꼴(제목 · 표 · 굵은 글씨 · 글머리표 · 코드 · 고리)에 태그와 나쁜 고리를 섞었다
        const RUN_MD = ['해상 특보 7건 점검 — 문제 없음', '<img src=x onerror="window.__xss=1"> 둘째 줄', '', '## 점검한 통보문', '',
            '| 관서·호 | 발표 | 해제 푸시 |', '|---|---|---|', '| 제주청 12-37 | 15:00 | 17:00 |', '| 광주청 12-36 | 16:00 | **18:01** |', '',
            '- **푸시**: 실제 푸시 8건이 원문과 맞았습니다.', '- 코드 위치: `bulletin_ai_live.js:150`', '  들여쓴 줄은 같은 항목에 이어집니다.',
            '- [변경 제안](https://github.com/x/y/pull/1) 과 [나쁜 고리](javascript:alert(1))'].join('\n');
        await check('예약 작업 눌러 보기 — 누르면 하는 일과 실행 기록(시각별 줄)이 펼쳐진다(아직 못 받은 것은 「못 받음」으로) · 실행 한 줄을 누르면 그 답 글이 화면 가득 찬 창에 제목·표·굵은 글씨로 그려진다(닫기 · 뒤로가기로 닫힌다) · 작업을 다시 누르면 접힌다 · 번호 없는 줄은 눌리지 않는다 · 글에 든 태그는 글자로 보인다', async () => {
            const TA = 'trig_' + 'a'.repeat(12), TB = 'trig_' + 'b'.repeat(12), SA = 'cse_' + '1'.repeat(12);
            const list = { every_hours: 3, tasks: [
                { name: '통보문 특보 표출 6시간 점검', enabled: true, schedule: '매일 02:17·08:17', next: '12-16 02:17', last_status: '성공', last_at: '12-15 20:17', id: TA, ver: 'v1', session: SA },
                { name: '조석 1년치 검토', enabled: true, schedule: '서버가 깨울 때', id: TB, ver: 'v1' },
                { name: '번호 없이 올라온 줄', enabled: false }] };
            const up = await session('tasks', list, TIDE);
            assert.deepStrictEqual(up.body.need, { about: [TA, TB], runs: [{ id: TA, session: SA }] }, '서버가 아직 없는 것만 알려 준다');
            await click('[data-cr-act="sub"][data-sub="tasks"]');
            await has('번호 없이 올라온 줄');
            assert.strictEqual(await page.locator(box + ' [data-cr-act="task"]').count(), 2, '번호가 실린 줄만 눌린다');
            assert.strictEqual(await page.locator(box + ' [data-cr-taskdetail]').count(), 0, '누르기 전에는 접혀 있다');
            assert.ok(/작업을 누르면 하는 일과 실행 기록이 펼쳐집니다/.test(await text(box)));
            // 아직 설명·답 글을 못 받았을 때 — 빈 칸이 아니라 「못 받음」으로 보인다
            await click('[data-cr-act="task"][data-id="' + TA + '"]');
            await appear('[data-cr-taskdetail]');
            let t = await text(box + ' [data-cr-task="' + TA + '"]');
            assert.ok(/아직 설명을 받아 오지 못했습니다/.test(t) && /가장 최근 실행\(12-15 20:17\)의 답 글은 아직 읽어 오지 못했습니다/.test(t), t);
            assert.strictEqual(await page.getAttribute(box + ' [data-cr-act="task"][data-id="' + TA + '"]', 'aria-expanded'), 'true');
            // 올리는 예약 작업이 설명·답 글을 올린다(조석 열쇠) — 글에 든 태그는 글자 그대로 보여야 한다
            assert.strictEqual((await session('task-info', { items: [{ id: TA, about: 'x' }] }, 'wrong')).status, 401);
            const info = await session('task-info', { items: [
                { id: TA, about: '6시간마다 해상 특보가 통보문 원문대로 나갔는지 점검합니다.', session: SA, text: RUN_MD, cut: true },
                { id: TB, about: '다음 해 조석 자료를 검토합니다.' }] }, TIDE);
            assert.deepStrictEqual(info.body, { ok: true, about: 2, runs: 1, skipped: 0 });
            await click('[data-cr-act="sub"][data-sub="tasks"]');   // 다시 그린다(펼친 작업은 그대로 펼쳐져 있다)
            await has('6시간마다 해상 특보가 통보문 원문대로 나갔는지 점검합니다');
            t = await text(box + ' [data-cr-task="' + TA + '"]');
            assert.ok(/하는 일/.test(t) && /실행 기록/.test(t) && /1건/.test(t), t);
            // 실행 기록은 시각별 줄 — 누르기 전에는 답 글이 보이지 않는다(Claude 앱의 「실행 기록」 목록처럼)
            assert.strictEqual(await page.locator(box + ' [data-cr-run]').count(), 1);
            assert.ok(/12-15 20:17\s*· 성공/.test(t) && !/해상 특보 7건 점검/.test(t), t);
            assert.ok(/3시간마다 옮겨 적은 사본입니다\(최근 8번까지/.test(t) && !/아직 읽어 오지 못했습니다/.test(t), t);
            await shot('3c_task_open');
            // 실행 줄을 누르면 답 글이 화면 가득 찬 창으로 열린다 — 카드 안에 펼치지 않는다(좁아서 답답하다)
            const RUN = box + ' [data-cr-act="run"][data-id="12-15 20:17"]', POP = '#cr-run-popup';
            await page.evaluate(() => { window.__ps = []; window.PopupStack = { push: (id, fn) => window.__ps.push([id, fn]), remove: (id) => { window.__ps = window.__ps.filter((x) => x[0] !== id); } }; });
            assert.strictEqual(await page.locator(POP).count(), 0, '누르기 전에는 창이 없다');
            await page.click(RUN);
            await page.waitForSelector(POP, { state: 'attached', timeout: 9000 });
            const rect = await page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.left, r.top, r.width, r.height, window.innerWidth, window.innerHeight]; }, POP);
            assert.deepStrictEqual(rect.slice(0, 4), [0, 0, rect[4], rect[5]], '창은 화면을 좌우·위아래로 꽉 채운다');
            assert.strictEqual(await page.locator(box + ' [data-cr-runbody]').count(), 0, '카드 안에는 펼치지 않는다');
            const head = await page.locator(POP).innerText();
            assert.ok(/통보문 특보 표출 6시간 점검/.test(head) && /12-15 20:17 · 성공/.test(head), '창 머리에 작업 이름과 실행 시각');
            t = await page.locator(POP + ' [data-cr-runbody]').innerText();
            assert.ok(/해상 특보 7건 점검 — 문제 없음/.test(t) && /<img src=x onerror=/.test(t) && /둘째 줄/.test(t), t);
            // 마크다운 기호는 보이지 않고 모양으로 그려진다 — 제목 · 표(한 행이 한 묶음) · 굵은 글씨 · 글머리표 · 코드 · 고리
            assert.ok(!/##/.test(t) && !/\|/.test(t) && !/---/.test(t) && !/\*\*/.test(t) && !/`/.test(t), '기호가 그대로 보이면 안 된다: ' + t);
            assert.deepStrictEqual(await page.locator(POP + ' [data-cr-mdh]').allInnerTexts(), ['점검한 통보문']);
            assert.strictEqual(await page.locator(POP + ' [data-cr-mdrow]').count(), 2, '표의 행마다 묶음 하나');
            const row = await page.locator(POP + ' [data-cr-mdrow]').nth(1).innerText();
            assert.ok(/광주청 12-36/.test(row) && /발표/.test(row) && /16:00/.test(row) && /해제 푸시/.test(row) && /18:01/.test(row), row);
            assert.strictEqual(await page.locator(POP + ' [data-cr-mdrow] b').count(), 1, '표 칸 안의 굵은 글씨');
            assert.strictEqual(await page.locator(POP + ' [data-cr-mdli]').count(), 3);
            assert.deepStrictEqual(await page.locator(POP + ' code').allInnerTexts(), ['bulletin_ai_live.js:150']);
            // 고리는 http(s) 주소만 — 다른 꼴은 글자로 남는다
            assert.deepStrictEqual(await page.locator(POP + ' [data-cr-runbody] a').evaluateAll((a) => a.map((x) => [x.textContent, x.getAttribute('href'), x.getAttribute('rel')])), [['변경 제안', 'https://github.com/x/y/pull/1', 'noopener']]);
            assert.ok(/\[나쁜 고리\]\(javascript:/.test(t), t);
            assert.ok(/글이 길어 앞부분만 담았습니다/.test(t), t);
            assert.strictEqual(await page.locator(POP + ' img').count(), 0, '글 안의 태그가 그림으로 그려지면 안 된다');
            assert.strictEqual(await page.evaluate(() => window.__xss), undefined);
            await shot('3d_run_open');
            // 목록을 다시 그려도(30초마다 그린다) 창은 그대로다 — 읽던 자리를 잃지 않는다
            await page.evaluate((sel) => { document.querySelector(sel + ' [data-cr-runbody]').scrollTop = 40; }, POP);
            await session('tasks', list, TIDE);
            await page.evaluate(() => window.refreshClaudeRelayBadge && window.refreshClaudeRelayBadge());
            await page.waitForTimeout(600);
            assert.strictEqual(await page.locator(POP).count(), 1);
            // 휴대폰 뒤로가기(PopupStack)로 닫힌다 · [닫기]로도 닫히고 뒤로가기 목록에서 빠진다
            assert.deepStrictEqual(await page.evaluate(() => window.__ps.map((x) => x[0])), ['cr-run-popup']);
            await page.evaluate(() => window.__ps[0][1]());
            await page.waitForSelector(POP, { state: 'detached', timeout: 9000 });
            await page.click(RUN);
            await page.waitForSelector(POP, { state: 'attached', timeout: 9000 });
            await page.click(POP + ' [data-cr-runclose]');
            await page.waitForSelector(POP, { state: 'detached', timeout: 9000 });
            assert.deepStrictEqual(await page.evaluate(() => window.__ps), [], '닫으면 뒤로가기 목록에서도 빠진다');
            assert.strictEqual(await page.locator(box + ' [data-cr-taskdetail]').count(), 1, '창을 닫아도 작업은 펼쳐진 채로');
            // 다른 작업을 누르면 그 작업이 펼쳐지고 앞의 것은 접힌다 — 실행 기록이 없는 작업은 그렇게 적는다
            await click('[data-cr-act="task"][data-id="' + TB + '"]');
            await has('다음 해 조석 자료를 검토합니다.');
            assert.strictEqual(await page.locator(box + ' [data-cr-taskdetail]').count(), 1);
            t = await text(box + ' [data-cr-task="' + TB + '"]');
            assert.ok(/실행 기록이 없거나/.test(t), t);
            // 펼친 것을 다시 누르면 접힌다
            await click('[data-cr-act="task"][data-id="' + TB + '"]');
            await gone('[data-cr-taskdetail]');
            // 목록에서 빠진 작업을 펼쳐 둔 채 새 목록이 오면(그 작업이 지워짐) 죽지 않고 목록만 보인다
            await click('[data-cr-act="task"][data-id="' + TB + '"]');
            await appear('[data-cr-taskdetail]');
            await session('tasks', { every_hours: 3, tasks: [list.tasks[0]] }, TIDE);
            await click('[data-cr-act="sub"][data-sub="tasks"]');
            await gone('[data-cr-task="' + TB + '"]');
            assert.strictEqual(await page.locator(box + ' [data-cr-taskdetail]').count(), 0);
            assert.strictEqual(fires.length, 3, '설명·답 글 올리기는 세션을 깨우지 않는다'); assert.strictEqual(pushes.length, 2, '푸시도 하지 않는다');
        });
        await check('보고함 — 예약 작업이 남긴 줄이 최근 것부터 보인다(실패는 「실패」 뱃지)', async () => {
            await session('report', { task: '통보문 특보 6시간 점검', stage: 'failed', text: '기상청 응답 없음', session_url: 'https://claude.ai/code/session_r' });
            await click('[data-cr-act="sub"][data-sub="reports"]');
            await has('통보문 특보 6시간 점검');
            const t = await text(box + ' [data-cr-sub="reports"]');
            assert.ok(t.indexOf('통보문 특보 6시간 점검') < t.indexOf('시험 보고') && /실패/.test(t) && /기상청 응답 없음/.test(t) && /세션 열기/.test(t), t);
            assert.strictEqual(pushes[2] && pushes[2].title, '⚠ 작업 보고(실패) — 통보문 특보 6시간 점검');
        });
        await check('세션을 못 깨우면 까닭을 보이고 [다시 보내기]가 생긴다 → 누르면 다시 전달한다', async () => {
            net.fireStatus = 500;
            await click('[data-cr-act="sub"][data-sub="chat"]');
            await click('[data-cr-act="open"]');
            await page.waitForSelector(box + ' [data-cr-msgs]');
            await page.fill(box + ' [data-cr-text]', '한 가지 더');
            await click('[data-cr-act="send"]');
            await has('세션에 전달하지 못했습니다 — [다시 보내기]를 눌러 주세요.');
            await has('전달되지 않은 글·답이 1건 있습니다');
            assert.ok(/아직 세션이 가져가지 않음/.test(await text(box)) && /전달되지 않은 글·답이 1건 있습니다/.test(await text(box)));
            assert.ok(/^⚠ 클로드 전달 실패 — /.test(pushes[3].title), pushes[3] && pushes[3].title);
            net.fireStatus = 200;
            await click('[data-cr-act="back"]');
            await page.waitForSelector(box + ' [data-cr-lastproblem]');
            assert.ok(/마지막 깨우기가 잘 안 됐습니다/.test(await text(box + ' [data-cr-conn]')), '접힌 연결 줄에서도 마지막 실패가 보인다');
            await click('[data-cr-act="open"]');
            await page.waitForSelector(box + ' [data-cr-act="retry"]');
            await click('[data-cr-act="retry"]');
            await has('세션에 전달했습니다 — 답이 오면 알림을 보냅니다.');
            await gone('[data-cr-act="retry"]');
            const c = await session('claim', { run_id: runId() });
            assert.deepStrictEqual(c.body.new.map((m) => m.text), ['한 가지 더']);
            await session('done', { run_id: runId(), outcome: 'failed', text: '저장소를 받지 못했습니다.' });
            await has('클로드 — 실패');
            await shot('4_failed');
        });
        await check('깨우기 응답을 기다리는 동안 「보내는 중」이 보이고 [보내기]가 잠긴다 · 방마다 쓰다 만 글이 따로 남는다', async () => {
            let free; net.hold = new Promise((r) => { free = r; });
            await page.fill(box + ' [data-cr-text]', '기다리는 글');
            await click('[data-cr-act="send"]');
            await has('보내는 중입니다…');
            assert.strictEqual(await page.evaluate((s) => document.querySelector(s + ' [data-cr-act="send"]').disabled, box), true);
            free(); net.hold = null;
            await has('세션에 전달했습니다 — 답이 오면 알림을 보냅니다.');
            assert.strictEqual(await page.evaluate((s) => document.querySelector(s + ' [data-cr-act="send"]').disabled, box), false);
            await page.fill(box + ' [data-cr-text]', '이 방에서 쓰다 만 글');
            await click('[data-cr-act="back"]');
            await click('[data-cr-act="new"]');
            await has('새 대화');
            assert.strictEqual(await page.inputValue(box + ' [data-cr-text]'), '', '다른 방에 쓰던 글이 새 대화로 따라오면 안 된다');
            await click('[data-cr-act="back"]');
            await click('[data-cr-act="open"]');
            await page.waitForSelector(box + ' [data-cr-msgs]');
            assert.strictEqual(await page.inputValue(box + ' [data-cr-text]'), '이 방에서 쓰다 만 글');
            await page.fill(box + ' [data-cr-text]', '');
        });
        await check('세션이 답을 받아 가고도 처리하지 못한 「정하실 것」은 붉게 「처리하지 못했습니다」로 남고 탭에 N 이 다시 붙는다', async () => {
            await session('claim', { run_id: runId() });
            await session('done', { run_id: runId(), outcome: 'answer', text: '하나 여쭙니다.', decisions: [{ title: '기준선을 올릴까요?', options: ['올린다', '그대로'] }] });
            await has('기준선을 올릴까요?');
            await click('[data-cr-act="answer"][data-choice="1"]');
            await has('답함(');
            await session('claim', { run_id: runId() });
            await session('done', { run_id: runId(), outcome: 'answer', text: '그 답만으로는 정하지 못했습니다 — 까닭은 이렇습니다.' });   // handled_decision_ids 없음
            await page.waitForSelector(box + ' [data-cr-unhandled]', { timeout: 9000 });
            assert.ok(/세션이 이 답으로는 처리하지 못했습니다/.test(await text(box + ' [data-cr-unhandled]')));
            assert.strictEqual(await page.locator('.admin-main-tab[data-tab="claude"] [data-claude-badge]').count(), 1);
            // 답을 고치면 다시 전달되고, 세션이 처리하면 사라진다
            const before = fires.length;
            await click('[data-cr-act="answer"][data-choice="0"]');
            await has('답했습니다. 세션에 전달했습니다');
            assert.strictEqual(fires.length, before + 1);
            const c = await session('claim', { run_id: runId() });
            assert.strictEqual(c.body.answers[0].answer.label, '올린다');
            await session('done', { run_id: runId(), outcome: 'answer', text: '올렸습니다.', handled_decision_ids: [c.body.answers[0].id] });
            await has('올렸습니다.');
            assert.strictEqual(await page.locator(box + ' [data-cr-decision]').count(), 0);
        });
        await check('대화 보관 — 단추는 글 칸에서 떨어진 방 맨 위에 있다 → 목록 아래로 가고 「보관」 · 보관한 방에는 「글을 보내면 다시 열린다」 안내 · 다시 열 수 있다', async () => {
            assert.strictEqual(await page.evaluate((s) => { const b = document.querySelector(s + ' [data-cr-act="close"]'), m = document.querySelector(s + ' [data-cr-msgs]'); return b.innerText.trim() === '보관' && b.getBoundingClientRect().bottom <= m.getBoundingClientRect().top; }, box), true, '보관 단추가 대화 글보다 위에 있어야 한다(글 칸 옆에서 잘못 눌리지 않게)');
            assert.ok(!/대화방 닫기/.test(await text(box)));
            await click('[data-cr-act="close"]');
            await has('대화를 보관했습니다');
            await appear('[data-cr-act="open"]');
            assert.ok(/보관/.test(await text(box + ' [data-cr-act="open"]')));
            await click('[data-cr-act="hide"]');
            assert.strictEqual(await page.evaluate((s) => getComputedStyle(document.querySelector(s + ' [data-cr-msg]')).display, box), 'none', '✕ 를 누르면 알림 줄이 닫힌다');
            await click('[data-cr-act="open"]');
            await has('보관한 대화입니다 — 아래에 글을 적어 보내면 다시 열리고');
            assert.strictEqual((await text(box + ' [data-cr-act="close"]')).trim(), '다시 열기');
            await click('[data-cr-act="close"]');
            await has('대화를 다시 열었습니다.');
            await gone('[data-cr-closedhint]');
        });
        await check('상태를 받지 못하면 「못 본 것」이라고 알리고 앞서 그린 글은 남긴다 · 다른 화면으로 옮겼으면 옛 방의 글은 지운다 · 복구되면 스스로 다시 그린다', async () => {
            net.stateDown = 503;
            await session('report', { task: '시험 보고', stage: 'progress', text: '폴링 한 번' });
            const calls = stateCalls;
            await page.clock.fastForward(31000);
            while (stateCalls === calls) await new Promise((r) => setTimeout(r, 50));
            await has('상태를 받지 못했습니다(503 시험용 끊김)');
            assert.ok(/못 본 것/.test(await text(box)) && /올렸습니다\./.test(await text(box + ' [data-cr-msgs]')), '끊겨도 보던 대화는 남아 있어야 한다');
            await click('[data-cr-act="back"]');
            await page.waitForFunction((s) => !document.querySelector(s + ' [data-cr-msgs]'), box);
            assert.ok(/상태를 받지 못했습니다/.test(await text(box)));
            assert.strictEqual(await page.evaluate((s) => getComputedStyle(document.querySelector(s + ' [data-cr-compose]')).display, box), 'none', '목록으로 나왔으면 글 칸도 숨는다');
            net.stateDown = 0;
            await page.clock.fastForward(6000);   // 못 받았을 때는 5초 뒤 다시 받아 본다
            await has('세션 연결됨');
            assert.strictEqual(await page.locator(box + ' [data-cr-down]').count(), 0);
        });
        await check('「같이 쓰기 끄기」 → 연결 전 경고로 돌아간다', async () => {
            if (!(await page.evaluate((s) => document.querySelector(s + ' [data-cr-conn]').open, box))) await page.click(box + ' [data-cr-conn] summary');   // 앞에서 펼쳐 둔 것은 다시 그려도 펼쳐져 있다
            await click('[data-cr-act="channel"][data-use="off"]');
            await has('창구를 껐습니다.');
            await has('세션 연결 전 — 글을 써도 세션에 전달되지 않습니다');
            assert.strictEqual(relay._state().channel, 'off');
        });
        await check('세션 경로는 자동화 열쇠가 틀리면 401 · 관리자 경로는 관리자 토큰이 없으면 401', async () => {
            assert.strictEqual((await session('claim', { run_id: runId(0) }, 'x'.repeat(40))).status, 401);
            assert.strictEqual((await fetch(base + '/api/admin/claude-relay/state')).status, 401);
            assert.strictEqual((await fetch(base + '/api/admin/claude-relay/ask', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Automation-Token': KEY }, body: '{"text":"세션이 지시를 만들 수는 없다"}' })).status, 401);
        });
        await check('푸시를 누르면 「클로드」 탭이 열린다(화면 열쇠 claude — push_open.js)', async () => {
            assert.deepStrictEqual(await page.evaluate(() => window.SeagnalPushOpen.adminPlan('claude')), { main: 'claude', steps: [] });
            await page.evaluate(() => { const m = document.getElementById('unified-admin-modal'); if (m) m.remove(); });
            assert.strictEqual(await page.evaluate(() => window.SeagnalPushOpen.open('/?tab=admin&admin=claude')), true);
            await page.waitForSelector(box + ' [data-cr-sub]', { timeout: 9000 });
            assert.strictEqual(await page.evaluate(() => document.querySelector('.admin-main-tab.active').dataset.tab), 'claude');
        });
        await check('관리자 인증이 만료되면(401) 다시 로그인하라고 알리고 폴링을 멈춘다', async () => {
            net.stateDown = 401;
            await click('[data-cr-act="sub"][data-sub="reports"]');
            await has('관리자 인증이 만료됐습니다');
            const calls = stateCalls;
            await page.clock.fastForward(65000);
            await page.waitForTimeout(400);
            assert.strictEqual(stateCalls, calls, '만료된 뒤에는 받아 보지 않는다');
            assert.strictEqual(await page.evaluate(() => localStorage.getItem('seagnal_admin_token')), null, 'admin.js 가 만료된 토큰을 지운다 — 그래서 「다시 로그인」이라고 안내한다');
            net.stateDown = 0;
        });
        await check('화면 스크립트 오류 없음', async () => assert.deepStrictEqual(pageErrors.filter((m) => /claude|relay|data-cr/i.test(m)), []));
    } catch (e) { console.error('❌ 시험 준비 실패:', e && e.message); fail++; }
    finally { if (browser) await browser.close(); if (server) server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
