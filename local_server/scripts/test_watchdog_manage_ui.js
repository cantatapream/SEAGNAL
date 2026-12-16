'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/test_watchdog_manage_ui.js
 * 역할  : 관리자 앱(감시자 화면)의 관리 탭 · 앱 안에 띄운 관리자 센터 · 홈 「처리할 것」 줄 · 아래 탭 표시를 실제 화면(Chromium)으로 띄워 본다.
 *         ★「0」과 「모름」이 같아 보이지 않는지, ★뒤로 단추 한 번에 틀만 닫히고 관리 탭으로 돌아오는지(틀 안의 관리자 센터가 기록을 쌓아도),
 *         ★닫은 틀이 숨은 채 남지 않는지(문의를 읽음 처리하지 않게), ★알림으로 들어오면 그 화면이 틀로 열리고 뒤로가 앱 밖으로 나가지 않는지를 붙잡아 둔다.
 *         감시자 쪽은 진짜 코드(watchdog/src/core.mjs · logic.mjs)를 가짜 저장소로 돌리고, 처리할 것 건수(todo)·살펴볼 것(looks)은 상태 답에 끼워 넣는다
 *         (서버 쪽이 아직 그 칸을 싣지 않는다 — 화면이 그 칸을 받는 꼴을 여기서 정한다). 관리자 센터 자리에는 가짜 화면을 띄운다 —
 *         그 가짜는 진짜 관리자 센터(client/js/core/backbutton.js)처럼 뜨자마자와 처음 누를 때 기록을 한 칸씩 쌓고, 뒤로가 오면 다시 쌓는다.
 *         알림 일꾼(sw.js)의 「누르면 어디를 여나」는 Node 안에서 가짜 self·clients 로 돌려 본다.
 * 사용자 2026-12-16 결정: 아래 탭 홈 = 빨간 점 · 관리 = 파란 숫자 · 법령 검토는 관리 탭 숫자로만 · 0 과 모름을 섞지 않는다
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상 : watchdog/public/index.html(renderTodo · renderManage · renderNav · route · showFrame · framePoll · closeFrame · frameTick) · watchdog/public/sw.js(notificationclick · frameKey)
 *  - 실행      : node local_server/scripts/test_watchdog_manage_ui.js   (scripts/refactor/verify_all.sh SUITES 에 등록)
 *  - 설계      : watchdog/DESIGN.md 「고른 기능 1단계 — 관리 탭과 앱 안에 띄우기」
 *  - 시각      : 상태는 고정 시각(2026-12-15 21:01 KST)으로 만들고 화면은 「감시자의 지금」끼리만 빼므로 언제 돌려도 같다
 * [로드 순서] 없음(시험)
 * ============================================================================
 */
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm'), { pathToFileURL } = require('url');
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const WD = path.join(__dirname, '..', '..', 'watchdog');
const load = (f) => import(pathToFileURL(path.join(WD, 'src', f)).href);
const PW = 'correct-horse-battery', MIN = 60000, T = Date.UTC(2026, 11, 15, 12, 1), APP = 'https://app.example';

// 가짜 관리자 센터 — 진짜(backbutton.js initHistoryTrapBackButton)처럼 뜨자마자 한 칸, 처음 누를 때 한 칸, 뒤로가 오면 다시 한 칸 쌓는다
const FAKE_ADMIN = `<!doctype html><html><body style="margin:0;background:#0f172a;color:#e2e8f0;font:15px sans-serif;padding:16px">
<h3 style="margin:0 0 8px">SEAGNAL 통합 관리자 센터 (시험용 가짜)</h3><p id="k"></p><p id="b">뒤로 0번</p>
<script>document.getElementById('k').textContent = '화면 열쇠: ' + (new URLSearchParams(location.search).get('admin') || '(첫 화면)');
var tapped = false, backs = 0; history.pushState({ seagnalTrap: true }, '');
addEventListener('click', function () { if (!tapped) { tapped = true; history.pushState({ seagnalTrap: true }, ''); } });
addEventListener('popstate', function () { tapped = false; backs++; document.getElementById('b').textContent = '뒤로 ' + backs + '번'; history.pushState({ seagnalTrap: true }, ''); });
</script></body></html>`;

let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    const { Core } = await load('core.mjs'), L = await load('logic.mjs');
    const cfg = { ...L.DEFAULTS };
    const OK = (ms) => ({ ok: true, ms, started: '2026-12-15T09:47:00.000Z', build: 'v1' }), SLOW = { ok: true, ms: 4200, started: '2026-12-15T09:47:00.000Z', build: 'v1' }, DOWN = { ok: false, ms: 20000, started: '', build: '' };
    /** 1분마다 확인한 상태 61번. tail = 맨 끝 몇 번을 이 값들로 바꾼다. */
    function base(tail = []) {
        const s = L.initialState(), n = 61; s.daily = L.kst(T).day;
        for (let i = 0; i < n; i++) { const k = i - (n - tail.length); L.step(s, k >= 0 ? tail[k] : OK(40), T - (n - 1 - i) * MIN, cfg); }
        return s;
    }
    const browser = await chromium.launch();
    /**
     * 화면 하나를 연다. extra(j) = 상태 답(/api/state)에 끼워 넣을 칸(j = 진짜 답 — j.now 로 때를 맞춘다) · admin = 가짜 관리자 센터 답(hang = 답하지 않음) · hash = 처음 주소의 #…
     * @returns {Promise<object>}
     */
    async function open(state, { extra = () => ({}), hash = '', admin = 'ok', width = 390 } = {}) {
        const map = new Map([['state', state], ['subs', [{ endpoint: 'https://push.example/0' }]]]), t0 = Date.now();
        const one = (k) => (map.has(k) ? structuredClone(map.get(k)) : undefined);
        const core = new Core({ get: async (k) => (Array.isArray(k) ? new Map(k.map((x) => [x, one(x)]).filter((x) => x[1] !== undefined)) : one(k)), put: async (k, v) => { map.set(k, structuredClone(v)); },
            list: async ({ prefix = '', end, limit = Infinity } = {}) => new Map([...map.keys()].filter((k) => k.startsWith(prefix) && (end === undefined || k < end)).sort().slice(0, limit).map((k) => [k, one(k)])), delete: async (keys) => { for (const k of keys) map.delete(k); } },
            { TARGET: APP, FLY_APP: 'x', FLY_API_TOKEN: 't', WATCHDOG_PASSWORD: PW }, { fetch: async () => { throw new Error('바깥 통신 없음(시험)'); }, now: () => T + 20000 + (Date.now() - t0) });
        const ctx = await browser.newContext({ viewport: { width, height: 800 }, serviceWorkers: 'block' }), p = await ctx.newPage();
        const errs = [], net = { extra, admin, asked: [] }; p.on('pageerror', (e) => errs.push(String(e)));
        await ctx.route('**/*', async (route) => {
            const u = new URL(route.request().url());
            if (u.origin === APP) {
                net.asked.push(u.pathname + u.search);
                if (u.pathname !== '/admin.html') return route.fulfill({ status: 404, body: '' });
                if (net.admin === 'hang') return;   // 답도 실패도 하지 않는다(느린 휴대폰 인터넷)
                return route.fulfill({ contentType: 'text/html; charset=utf-8', body: FAKE_ADMIN });
            }
            if (u.pathname.startsWith('/api/')) {
                const r = await core.handle(new Request('https://wd.test' + u.pathname + u.search, { method: route.request().method(), headers: route.request().headers(), body: route.request().postData() || undefined }));
                let body = await r.text();
                if (u.pathname === '/api/state' && r.ok) { const j = JSON.parse(body); body = JSON.stringify({ ...j, ...net.extra(j) }); }
                return route.fulfill({ status: r.status, contentType: 'application/json', body });
            }
            const f = path.join(WD, 'public', u.pathname === '/' ? 'index.html' : u.pathname);
            return fs.existsSync(f) ? route.fulfill({ path: f }) : route.fulfill({ status: 404, body: '' });
        });
        await p.addInitScript((pw) => { if (location.host === 'wd.test') localStorage.setItem('watchdog_key', pw); }, PW);
        await p.goto('https://wd.test/' + hash); await p.waitForFunction(() => document.querySelector('#n-line svg'));
        const cdp = await ctx.newCDPSession(p);
        const t = (sel) => p.locator(sel).first().textContent(), seen = (sel) => p.locator(sel).first().isVisible();
        // 휴대폰의 뒤로 단추처럼 — 브라우저 기록을 한 칸 뒤로(틀 안의 칸이든 이 화면의 칸이든)
        const back = async () => { const h = await cdp.send('Page.getNavigationHistory'); await cdp.send('Page.navigateToHistoryEntry', { entryId: h.entries[h.currentIndex - 1].id }); await p.waitForTimeout(700); };
        const hist = async () => (await cdp.send('Page.getNavigationHistory')).currentIndex;
        const adminFrame = () => p.frames().find((f) => f.url().startsWith(APP));
        // 아래 탭을 누르고 그 화면이 뜰 때까지(주소 바뀜 → route 는 한 박자 뒤)
        const tab = async (name) => { await p.locator('nav button[data-go=' + name + ']').click(); await p.waitForFunction((n) => !document.getElementById('s-' + n).hidden, name); };
        const framed = () => p.waitForFunction(() => !document.getElementById('frame').hidden);
        const reload = () => p.evaluate(() => refresh(true));   // 상태를 바로 다시 받는다(15초를 기다리지 않게)
        return { p, ctx, net, errs, t, seen, back, hist, adminFrame, reload, tab, framed, close: () => ctx.close() };
    }
    const TODO = (o) => (j) => ({ todo: { inquiry: 2, report: 0, decide: 1, bulletin: 1, legal: 0, at: j.now - 8 * MIN, ...o } });

    try {
        await check('관리 탭: 큰 단추 여덟(처리할 것 넷 + 자주 하는 일 넷) · 건수 동그라미 · 「8분 전 값」 · 단추마다 관리자 센터의 그 화면 주소', async () => {
            const w = await open(base(), { extra: TODO({}) });
            await w.tab('manage');
            assert.equal(await w.t('#title'), '관리'); assert.equal(await w.t('#m-age'), '8분 전 값');
            const boxes = await w.p.locator('#s-manage a.mbtn').evaluateAll((as) => as.map((a) => [a.dataset.name, a.getAttribute('href'), a.querySelector('.cnt') ? a.querySelector('.cnt').textContent : '', a.querySelector('.sub').textContent]));   // 앱 화면 둘(#m=…)은 test_watchdog_native_ui 가 본다
            assert.deepEqual(boxes, [
                ['문의', '#m=chat', '2', '답장 2 · 댓글 신고 0'], ['클로드 작업', '#m=claude', '1', '정하실 것 1'],
                ['통보문 확인', APP + '/admin.html?admin=alert.bulletin-watch', '1', '확인 필요 1'], ['법령 검토', APP + '/admin.html?admin=ai.chatbot', '', '없음'],
                ['특보 직접 보내기', '#m=send', '', '전원 · 안드로이드 · iOS'], ['보낸 알림 기록', '#m=history', '', '자동 · 수동 · 종류별'],
                ['수집 오류', APP + '/admin.html?admin=alert.error-list', '', '검토 필요 · 수집 실패'], ['자료 수집 현황', APP + '/admin.html?admin=maintenance.data', '', '무엇이 끊겼는지']]);
            // 낡은 안내문이 남아 있지 않다(관리 탭 · 감시 항목 · 브리핑) — 설정 화면의 한 줄은 다른 작업이 고친다
            for (const sec of ['#s-manage', '#s-watch']) assert.doesNotMatch(await w.p.locator(sec).innerText(), /다음 단계|앱 전체가 뜬 뒤|시험 중/);
            assert.equal(await w.p.locator('#m-down').isHidden(), true); assert.equal(await w.t('#m-how'), '관리자 센터를 새 화면으로 열기 ↗');
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★0 과 모름: 건수를 받은 적이 없으면 단추마다 「모름 · 열어서 확인」, 아래 탭은 회색 「?」, 홈 줄은 없다 — 다 0 이면 숫자도 줄도 없다', async () => {
            const w = await open(base());   // 서버 쪽 칸(todo)이 아직 없다
            assert.equal(await w.p.locator('#todo').isHidden(), true);
            assert.equal(await w.t('#nav-num'), '?'); assert.match(await w.p.locator('#nav-num').getAttribute('class'), /old/); assert.equal(await w.p.locator('#nav-num').getAttribute('aria-label'), '처리할 것 건수 모름');
            await w.tab('manage');
            assert.equal(await w.t('#m-age'), '아직 세지 못함');
            assert.deepEqual(await w.p.locator('#m-todo a.mbtn .cnt').allTextContents(), ['모름', '모름', '모름', '모름']);
            assert.deepEqual(await w.p.locator('#m-todo a.mbtn .sub').allTextContents(), ['열어서 확인', '열어서 확인', '열어서 확인', '열어서 확인']);
            await w.close();
            const z = await open(base(), { extra: TODO({ inquiry: 0, decide: 0, bulletin: 0 }) });
            assert.equal(await z.p.locator('#todo').isHidden(), true); assert.equal(await z.p.locator('#nav-num').isHidden(), true);
            await z.tab('manage');
            assert.equal(await z.p.locator('#m-todo .cnt').count(), 0); assert.deepEqual(await z.p.locator('#m-todo a.mbtn .sub').allTextContents(), ['답장 0 · 댓글 신고 0', '정하실 것 0', '없음', '없음']);
            await z.close();
        });
        await check('홈 「처리할 것」 한 줄: 넷만(법령 검토 제외) · 0 인 칸은 빼고 · 누르면 관리 탭 / 법령 검토만 있으면 줄은 없고 관리 숫자에만', async () => {
            const w = await open(base(), { extra: TODO({}) });
            assert.equal(await w.seen('#todo'), true); assert.equal(await w.t('#todo .between b'), '처리할 것4'); assert.equal(await w.t('#todo .what'), '문의 답장 2 · 정하실 것 1 · 통보문 확인 1');
            assert.equal(await w.t('#todo .between .sub'), '8분 전 값'); assert.equal(await w.t('#nav-num'), '4'); assert.doesNotMatch(await w.p.locator('#nav-num').getAttribute('class'), /old/);
            // 홈 순서: 상태 카드 → (전용 CPU 카드) → 처리할 것 → 24시간
            assert.deepEqual(await w.p.evaluate(() => [...document.querySelectorAll('#s-home > *')].map((e) => e.id).filter((x) => ['top', 'movecard', 'todo', 'nodevice'].includes(x))), ['top', 'movecard', 'todo', 'nodevice']);
            await w.p.locator('#todo').click(); await w.p.waitForFunction(() => !document.getElementById('s-manage').hidden); assert.equal(await w.p.evaluate(() => location.hash), '#manage'); assert.equal(await w.seen('#s-manage'), true);
            await w.close();
            const g = await open(base(), { extra: TODO({ inquiry: 0, decide: 0, bulletin: 0, legal: 3 }) });
            assert.equal(await g.p.locator('#todo').isHidden(), true); assert.equal(await g.t('#nav-num'), '3'); await g.close();
        });
        await check('하나만 모를 때 「4+」와 「댓글 신고 모름」 · 25분 넘게 못 받은 값은 회색 숫자와 「21:…값 · 그 뒤로는 모름」', async () => {
            const w = await open(base(), { extra: TODO({ report: null }) });
            assert.equal(await w.t('#todo .between b'), '처리할 것4+'); assert.equal(await w.t('#todo .what'), '문의 답장 2 · 정하실 것 1 · 통보문 확인 1 · 댓글 신고 모름'); assert.equal(await w.t('#nav-num'), '4+');
            await w.tab('manage'); assert.equal(await w.t('#m-todo a.mbtn .sub'), '답장 2 · 댓글 신고 모름'); assert.equal(await w.t('#m-todo a.mbtn .cnt'), '2+');
            await w.close();
            const o = await open(base(), { extra: (j) => TODO({ at: j.now - 40 * MIN })(j) });
            assert.match(await o.t('#todo .between .sub'), /^20:\d\d 값 · 그 뒤로는 모름$/); assert.match(await o.p.locator('#todo').getAttribute('class'), /old/);
            assert.match(await o.p.locator('#nav-num').getAttribute('class'), /old/); assert.equal(await o.t('#nav-num'), '4');
            await o.close();
        });
        await check('아래 탭 홈 빨간 점: 평소 없음 · 경고 중 · 전용 CPU 인데도 느림 · 빨간 「살펴볼 것」(노란 것만이면 없음)', async () => {
            const n = await open(base()); assert.equal(await n.p.locator('#nav-dot').isHidden(), true); await n.close();
            const a = await open(base([SLOW, SLOW, SLOW, SLOW, SLOW])); assert.equal(await a.p.locator('#nav-dot').isVisible(), true); await a.close();
            const up = base(); L.scaled(up, 'up', { ok: true, prevGuest: { cpu_kind: 'shared', cpus: 8, memory_mb: 2048 } }, T - 5 * MIN, cfg, 'user'); L.step(up, SLOW, T, cfg);
            const u = await open(up); assert.equal(await u.p.locator('#nav-dot').isVisible(), true); await u.close();
            const r = await open(base(), { extra: () => ({ looks: [{ level: 'yellow', text: '노란 줄' }, { level: 'red', text: '특보 자료가 안 들어옴' }] }) }); assert.equal(await r.p.locator('#nav-dot').isVisible(), true); await r.close();
            const y = await open(base(), { extra: () => ({ looks: [{ level: 'yellow', text: '노란 줄' }] }) }); assert.equal(await y.p.locator('#nav-dot').isHidden(), true); await y.close();
        });
        // 「문의」 단추는 앱 화면(#m=chat — test_watchdog_native_ui)이 되어, 틀은 「법령 검토」(관리자 센터 화면 그대로)로 본다
        await check('★앱 안에 띄우기: 누르면 「‹ 관리 · 법령 검토 · 밖에서 열기」(노란 시험 띠 없음) · 틀 안은 겉 창 없는 모양(&bare=1) · 불러오는 중(3초 넘으면 몇 초째) → 다 뜨면 덮개가 걷힌다', async () => {
            const w = await open(base(), { admin: 'hang' });
            await w.tab('manage'); await w.p.locator('#m-todo a.mbtn[data-key="ai.chatbot"]').click(); await w.framed();
            assert.equal(await w.p.evaluate(() => location.hash), '#frame=ai.chatbot'); assert.equal(await w.seen('#frame'), true);
            assert.equal(await w.t('#f-name'), '법령 검토'); assert.equal(await w.p.locator('#f-push').isHidden(), true); assert.equal(await w.p.locator('#f-out').getAttribute('href'), APP + '/admin.html?admin=ai.chatbot');
            assert.equal(await w.p.locator('.ftrial').count(), 0); assert.equal(await w.p.locator('nav').isVisible(), true);   // 노란 시험 띠는 뺐다(2026-12-16 C안 — 화면을 좁혔다) · 아래 탭은 그대로
            assert.equal(await w.t('#f-cover .big'), '불러오는 중…'); assert.equal(await w.t('#f-cover .sub'), '서버 정상 · 방금 응답 0.04초');
            assert.equal(await w.p.locator('#f-box iframe').getAttribute('src'), APP + '/admin.html?admin=ai.chatbot&bare=1');   // [밖에서 열기]는 예전 모양(bare 없음)
            await w.p.evaluate(() => { frame.t0 -= 9000; frameTick(); }); assert.equal(await w.t('#f-cover .big'), '평소보다 오래 걸립니다 · 9초째');
            await w.p.evaluate(() => { frame.t0 -= 12000; frameTick(); }); assert.equal(await w.t('#f-cover .big'), '아직 열리지 않았습니다 · 21초째');
            assert.deepEqual(await w.p.locator('#f-cover button, #f-cover a').allTextContents(), ['계속 기다리기', '밖에서 열기', '홈으로']);
            await w.p.locator('#f-cover button', { hasText: '계속 기다리기' }).click(); assert.equal(await w.t('#f-cover .big'), '불러오는 중…');
            await w.close();
            const ok = await open(base());
            await ok.tab('manage'); await ok.p.locator('#m-menu a.mrow[data-key="maintenance.log"]').click();
            await ok.p.waitForFunction(() => document.getElementById('f-cover').hidden);
            assert.equal(await ok.t('#f-name'), '서버 기록'); assert.equal(await ok.adminFrame().locator('#k').textContent(), '화면 열쇠: maintenance.log');
            assert.deepEqual(ok.errs, []); await ok.close();
        });
        await check('★뒤로 단추 한 번: 틀 안의 관리자 센터가 기록을 쌓아도(뜨자마자 · 누를 때) 틀만 닫히고 관리 탭 — 틀은 떼어 내고, 한 번 더 뒤로는 홈', async () => {
            const w = await open(base());
            await w.tab('manage'); await w.p.locator('#m-todo a.mbtn[data-key="ai.chatbot"]').click();   // 「법령 검토」 — 아직 틀로 띄우는 단추
            await w.p.waitForFunction(() => document.getElementById('f-cover').hidden);
            await w.adminFrame().locator('body').click(); await w.p.waitForTimeout(500);   // 안에서 누름 → 관리자 센터가 한 칸 더 쌓는다 → 이 화면이 그 위에 다시 쌓는다
            await w.back();
            assert.equal(await w.p.evaluate(() => location.hash), '#manage'); assert.equal(await w.p.locator('#frame').isHidden(), true);
            assert.equal(await w.p.locator('#f-box iframe').count(), 0); assert.equal(w.p.frames().length, 1);   // ★숨긴 틀이 남지 않는다
            assert.equal(await w.seen('#s-manage'), true);
            await w.back(); assert.equal(await w.p.evaluate(() => location.hash), ''); assert.equal(await w.seen('#s-home'), true);   // 처음 연 칸(주소 끝 없음 = 홈)
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('[‹ 관리]를 누르면 틀을 떼어 내고 관리 탭 · 틀을 연 채 아래 탭 「홈」을 누르면 틀을 떼어 낸다', async () => {
            const w = await open(base());
            await w.tab('manage'); await w.p.locator('#m-menu a.mrow', { hasText: '저장소' }).click();
            await w.p.waitForFunction(() => document.getElementById('f-cover').hidden); await w.adminFrame().locator('body').click(); await w.p.waitForTimeout(500);
            await w.p.locator('#f-back').click(); await w.p.waitForFunction(() => location.hash === '#manage');
            assert.equal(await w.p.locator('#f-box iframe').count(), 0); assert.equal(await w.p.locator('#frame').isHidden(), true);
            await w.back(); assert.equal(await w.p.evaluate(() => location.hash), '');   // 관리 탭에서 한 번 더 뒤로 = 홈(틀로 다시 들어가지 않는다)
            await w.tab('manage'); await w.p.locator('#m-menu a.mrow', { hasText: '저장소' }).click(); await w.p.waitForFunction(() => document.getElementById('f-cover').hidden);
            await w.tab('home');
            assert.equal(await w.p.evaluate(() => location.hash), '#home'); assert.equal(await w.p.locator('#f-box iframe').count(), 0); assert.equal(w.p.frames().length, 1);
            await w.close();
        });
        await check('★관리 탭 메뉴(C안): 처리할 것 넷 → 자주 하는 일 넷 → 묶음 다섯에 관리자 센터 큰 메뉴 16개 전부 · 열쇠는 관리자 센터가 아는 것만 · 누르면 겉 창 없이 틀 · 구역 편집만 새 창 · [앱 안에서 열기] 스위치 없음', async () => {
            const w = await open(base());
            await w.tab('manage');
            assert.equal(await w.p.locator('#m-inapp').count(), 0);
            assert.deepEqual(await w.p.locator('#s-manage h2, #s-manage h3').allTextContents(), ['처리할 것', '자주 하는 일', '특보·알림', '이용자·소통', '글·공지', '서버·자료', 'AI·도구']);
            assert.deepEqual(await w.p.locator('#m-links a.mbtn b').allTextContents(), ['특보 직접 보내기', '보낸 알림 기록', '수집 오류', '자료 수집 현황']);
            // 관리자 센터 큰 탭(client/js/admin/admin.js showUnifiedAdminModal 의 tabs)이 하나도 빠지지 않았다 — 원본에서 읽어 견준다
            const src = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'js', 'admin', 'admin.js'), 'utf8');
            const at = src.indexOf('window.showUnifiedAdminModal'), tabs = [...src.slice(at, src.indexOf('const modal = document.createElement', at)).matchAll(/\{ id: '([a-z-]+)', name: '([^']+)'/g)].map((m) => m[1]);
            assert.equal(tabs.length, 16, '관리자 센터 큰 탭 수: ' + tabs.join(','));
            const rows = await w.p.locator('#m-menu a.mrow').evaluateAll((as) => as.map((a) => ({ key: a.dataset.key, href: a.getAttribute('href'), name: a.querySelector('b').textContent })));
            const mains = new Set(rows.filter((r) => r.key).map((r) => r.key.split('.')[0]));
            for (const t of tabs) assert.ok(t === 'zone-editor' ? rows.some((r) => r.href === APP + '/admin_zone_editor.html' && !r.key) : mains.has(t), '메뉴에 없는 큰 탭: ' + t);
            // 열쇠가 관리자 센터 쪽 열쇠 표(push_open.js adminPlan)에 있는 것만 — 없으면 관리자 센터 첫 화면이 열려 엉뚱한 화면이 된다
            const po = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'js', 'push', 'push_open.js'), 'utf8');
            const known = new Set(/var ADMIN_MAIN = \{([^}]*)\}/.exec(po)[1].split(',').map((x) => x.split(':')[0].trim()));
            for (const r of [...rows.filter((x) => x.key), ...(await w.p.locator('#m-links a.mbtn').evaluateAll((as) => as.map((a) => ({ key: a.dataset.key })))).filter((x) => x.key)]) assert.ok(known.has(r.key.split('.')[0]), '관리자 센터가 모르는 열쇠: ' + r.key);
            assert.equal(await w.p.locator('#m-out').getAttribute('href'), APP + '/admin.html');
            // 메뉴 줄을 누르면 틀(겉 창 없는 모양) — 이름은 메뉴 이름
            await w.p.locator('#m-menu a.mrow', { hasText: '게시판 관리' }).click(); await w.p.waitForFunction(() => document.getElementById('f-cover').hidden);
            assert.equal(await w.t('#f-name'), '게시판 관리'); assert.equal(await w.p.locator('#f-box iframe').getAttribute('src'), APP + '/admin.html?admin=promo&bare=1');
            assert.equal(await w.adminFrame().locator('#k').textContent(), '화면 열쇠: promo');
            await w.p.locator('#f-back').click(); await w.p.waitForFunction(() => location.hash === '#manage');
            // 구역 편집은 새 창(틀이 아니다)
            const [pop] = await Promise.all([w.ctx.waitForEvent('page'), w.p.locator('#m-menu a.mrow', { hasText: '구역 편집' }).click()]);
            assert.equal(pop.url(), APP + '/admin_zone_editor.html'); assert.equal(await w.p.evaluate(() => location.hash), '#manage'); assert.equal(await w.p.locator('#frame').isHidden(), true);
            await pop.close();
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★알림으로 들어옴(/#frame=report.chat&from=push): 「알림에서 옴」과 그 화면 · 뒤로를 누르면 관리 탭(앱 밖으로 나가지 않는다)', async () => {
            const w = await open(base(), { hash: '#frame=report.chat&from=push' });
            await w.p.waitForFunction(() => document.getElementById('f-cover').hidden);
            assert.equal(await w.seen('#f-push'), true); assert.equal(await w.t('#f-name'), '문의'); assert.equal(await w.adminFrame().locator('#k').textContent(), '화면 열쇠: report.chat');
            await w.back(); assert.equal(await w.p.evaluate(() => location.hash), '#manage'); assert.equal(w.p.frames().length, 1); assert.equal(await w.seen('#s-manage'), true);
            await w.close();
            // 앱이 떠 있을 때 — 알림 일꾼이 보낸 열쇠로 연다(홈에 있었어도 뒤로는 관리 탭)
            const m = await open(base());
            await m.p.evaluate(() => openFrame('alert.bulletin-watch', true)); await m.p.waitForFunction(() => document.getElementById('f-cover').hidden);
            assert.equal(await m.t('#f-name'), '통보문 확인'); assert.equal(await m.seen('#f-push'), true);
            await m.back(); assert.equal(await m.p.evaluate(() => location.hash), '#manage');
            await m.close();
            // 열쇠 꼴이 이상하면 관리자 센터 첫 화면(주소에 이상한 글자를 넣지 않는다)
            const bad = await open(base(), { hash: '#frame=a%22%3E%3Cb' });
            assert.equal(await bad.p.locator('#f-box iframe').getAttribute('src'), APP + '/admin.html?bare=1'); await bad.close();   // 겉 창 없는 첫 화면
        });
        await check('서버가 방금 답하지 않았으면: 관리 탭 맨 위 안내 · 틀은 열지 않고 「서버가 멈춰 있어 열 수 없습니다」 → [그래도 열어 보기]로 연다 · [홈으로]', async () => {
            const w = await open(base([DOWN, DOWN]));
            await w.tab('manage');
            assert.equal(await w.seen('#m-down'), true); assert.match(await w.t('#m-down .big'), /^서버가 답하지 않습니다 · 21:01 확인$/);
            await w.p.locator('#m-todo a.mbtn[data-key="ai.chatbot"]').click();
            assert.equal(await w.t('#f-cover .big'), '서버가 멈춰 있어 열 수 없습니다'); assert.equal(await w.t('#f-cover .sub'), '21:01 확인에 응답이 없었습니다 · 장애 2분째');
            assert.equal(await w.p.locator('#f-box iframe').count(), 0); assert.equal(w.net.asked.length, 0);   // 열지 않았다
            await w.p.waitForTimeout(1200); await w.p.locator('#f-cover button', { hasText: '그래도 열어 보기' }).click();   // 1초마다 다시 그려도 단추가 그대로라 눌린다
            assert.equal(await w.p.locator('#f-box iframe').count(), 1);
            await w.p.waitForFunction(() => document.getElementById('f-cover').hidden);
            assert.equal(await w.t('#f-note'), '서버가 답하지 않습니다 · 21:01 확인 — 보내기가 안 될 수 있습니다');
            await w.close();
            const h = await open(base([DOWN, DOWN]));
            await h.tab('manage'); await h.p.locator('#m-todo a.mbtn[data-key="ai.chatbot"]').click();
            await h.p.locator('#f-cover button', { hasText: '홈으로' }).click(); await h.p.waitForFunction(() => location.hash === '#home');
            assert.equal(await h.p.locator('#frame').isHidden(), true); await h.back(); assert.equal(await h.p.evaluate(() => location.hash), '#manage');
            await h.close();
        });
        await check('알림 일꾼(sw.js): 관리자 센터 주소의 알림을 누르면 감시 화면 안으로(떠 있으면 그 화면에 열쇠를, 없으면 /#frame=) · 다른 주소는 그대로 · [올리기] 단추는 그대로', async () => {
            const code = fs.readFileSync(path.join(WD, 'public', 'sw.js'), 'utf8');
            /** sw.js 를 가짜 self 에서 돌리고 notificationclick 하나를 보낸다. wins = 떠 있는 감시 화면 수 */
            async function click(data, wins, action = '') {
                const did = [], on = {}, posted = [];
                const win = { focus: async () => did.push('focus'), postMessage: (m) => posted.push(m) };
                const self = { location: new URL('https://wd.test/sw.js'), addEventListener: (k, f) => { on[k] = f; }, skipWaiting() {}, registration: { pushManager: { getSubscription: async () => null }, showNotification: async (t) => did.push('show:' + t) },
                    clients: { claim() {}, matchAll: async () => Array.from({ length: wins }, () => win), openWindow: async (u) => did.push('open:' + u) } };
                vm.runInNewContext(code, { self, URL, fetch: async () => ({ ok: true, json: async () => ({ text: '올렸습니다' }) }), JSON });
                let wait; on.notificationclick({ action, notification: { data, close() {} }, waitUntil: (pr) => { wait = pr; } }); await wait;
                return { did, posted };
            }
            assert.deepEqual(await click({ open: APP + '/admin.html?admin=report.chat' }, 0), { did: ['open:/#frame=report.chat&from=push'], posted: [] });
            assert.deepEqual(await click({ open: APP + '/admin.html?admin=report.chat' }, 1), { did: ['focus'], posted: [{ wdFrame: 'report.chat' }] });
            assert.deepEqual(await click({ open: APP + '/admin.html' }, 0), { did: ['open:/#frame=&from=push'], posted: [] });
            assert.deepEqual(await click({ open: APP + '/?tab=weather-alert-section' }, 1), { did: ['open:' + APP + '/?tab=weather-alert-section'], posted: [] });   // 관리자 센터가 아닌 주소는 예전대로
            assert.deepEqual(await click({ open: APP + '/admin.html?admin=x%22y' }, 1), { did: ['open:' + APP + '/admin.html?admin=x%22y'], posted: [] });            // 열쇠 꼴이 이상하면 틀에 넣지 않는다
            assert.deepEqual(await click({ open: '' }, 1), { did: ['focus'], posted: [] }); assert.deepEqual(await click({ open: '' }, 0), { did: ['open:/'], posted: [] });
            assert.deepEqual((await click({ open: '' }, 1, 'approve')).did, ['show:올리기 요청 결과']);
        });
    } finally { await browser.close(); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
