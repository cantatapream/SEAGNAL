'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/test_watchdog_hand_ui.js
 * 역할  : 관리자 앱(감시자 화면)의 「고른 기능 2단계」를 실제 화면(Chromium)으로 띄워 본다 — 서버 다시 시작 묻는 창(보내는 중 아님·보내는 중·모름 ·
 *         경고 중 한 줄 · 10분 안에 또 누름), 「전용 CPU인데도 느림」 빨간 카드, 알림창 [원래 등급으로 내리기]로 열렸을 때의 확인 창,
 *         올리자마자 내리기·내리자마자 올리기, Fly 열쇠가 죽었을 때의 카드와 고치는 순서, 설정 맨 아래 줄, 다시 시작 진행 카드.
 *         감시자 쪽은 진짜 코드(watchdog/src/core.mjs · logic.mjs)를 가짜 저장소로 돌리고, 화면의 요청은 Playwright 가 가로채 그 Core 에 넘긴다.
 *         Fly 는 가짜(목록 1대 · 등급 바꾸기 받음)다. 바깥 통신은 없다(알림 일꾼 sw.js 는 막는다).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상 : watchdog/public/index.html(askSheet · restartAsk · askDown · preAsk · renderHand · renderRestart · route 의 #down=)
 *                · watchdog/src/logic.mjs view(restart · upBad · downNo · soon · downAt) · core.mjs /api/state · /api/cmd
 *  - 설계 문서 : watchdog/DESIGN.md 「고른 기능 2단계 — 다시 시작·알림창 내리기·자동 올림 미루기」
 *  - 실행      : node local_server/scripts/test_watchdog_hand_ui.js   (scripts/refactor/verify_all.sh SUITES 에 등록)
 *                WD_SHOT_DIR=<폴더> 를 주면 화면 그림(폭 390 · 배율 2)을 남긴다
 *  - 시각      : 상태는 고정 시각(2026-12-15 21:01 KST)으로 만든다 — 언제 돌려도 같다
 * [로드 순서] 없음(시험)
 * ============================================================================
 */
const fs = require('fs'), path = require('path'), assert = require('assert'), { pathToFileURL } = require('url');
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const WD = path.join(__dirname, '..', '..', 'watchdog');
const load = (f) => import(pathToFileURL(path.join(WD, 'src', f)).href);
const PW = 'correct-horse-battery', MIN = 60000, T = Date.UTC(2026, 11, 15, 12, 1);   // 2026-12-15 21:01 KST (고정) = 마지막 확인 시각
const SHOT = process.env.WD_SHOT_DIR;

let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    const { Core } = await load('core.mjs'), L = await load('logic.mjs'), Tr = await load('traffic.mjs');
    const cfg = { ...L.DEFAULTS };
    const OK = { ok: true, ms: 210, started: 'A', build: 'v1' }, SLOW = { ok: true, ms: 4200, started: 'A', build: 'v1' }, DOWN = { ok: false, ms: 20000, started: '', build: '' };
    /** 1분마다 잰 상태 — from 분 전부터 T 까지, 값은 at(분 전) → 잰 값. */
    function run(s, from, at, to = 0) { for (let m = from; m >= to; m--) L.step(s, at(m), T - m * MIN, cfg); return s; }
    const fresh = () => { const s = L.initialState(); s.daily = L.kst(T).day; return s; };
    /** 전용 CPU 로 올린 상태: ago 분 전에 올림(by), 그 뒤 값은 after(분 전). */
    function upped(ago, after = () => OK, by = 'user') {
        const s = run(fresh(), ago + 30, (m) => (m > ago + 3 ? OK : DOWN), ago + 1);
        L.scaled(s, 'up', { ok: true, prevGuest: { cpu_kind: 'shared', cpus: 8, memory_mb: 2048 } }, T - ago * MIN, cfg, by);
        return run(s, ago - 1, after);
    }
    const seen = (state = 'started', kind = 'performance', ago = 0) => ({ at: T - ago * MIN, ok: true, key: false, odd: false, text: '지금 등급 전용 CPU 2개 · 4096MB', seen: { at: T - ago * MIN, state, kind } });

    const browser = await chromium.launch();
    /** 화면 하나를 연다. srv = 감시자가 받아 둔 서버 요약(sending 칸 등). hash = 처음 주소의 # 뒤. */
    async function open(state, { srv = null, hash = '' } = {}) {
        const map = new Map([['state', state], ['subs', [{ endpoint: 'https://push.example/0' }]]]);
        if (srv) map.set('srv', { ...Tr.emptySrv(), ...srv });   // 저장 꼴은 감시자가 받아 둔 서버 요약 그대로(traffic.emptySrv)
        const t0 = Date.now(), one = (k) => (map.has(k) ? structuredClone(map.get(k)) : undefined), fly = { posts: [], restarts: [] };
        const fetcher = async (url, init = {}) => {   // 가짜 Fly — 목록 1대 · 등급 바꾸기와 다시 시작을 받는다
            if (!url.startsWith('https://api.machines.dev/')) throw new Error('바깥 통신 없음(시험)');
            if (url.includes('/restart')) { fly.restarts.push(url); return { ok: true, status: 200, text: async () => '' }; }
            if (!init.method) return { ok: true, status: 200, json: async () => [{ id: 'm1', state: 'started', config: { image: 'i', guest: { cpu_kind: 'performance', cpus: 2, memory_mb: 4096 } } }] };
            fly.posts.push(JSON.parse(init.body).config.guest); return { ok: true, status: 200, text: async () => '' };
        };
        const core = new Core({ get: async (k) => (Array.isArray(k) ? new Map(k.map((x) => [x, one(x)]).filter((x) => x[1] !== undefined)) : one(k)), put: async (k, v) => { map.set(k, structuredClone(v)); },
            list: async ({ prefix = '', end, limit = Infinity } = {}) => new Map([...map.keys()].filter((k) => k.startsWith(prefix) && (end === undefined || k < end)).sort().slice(0, limit).map((k) => [k, one(k)])), delete: async (keys) => { for (const k of keys) map.delete(k); } },
            { TARGET: 'https://app.example', FLY_APP: 'x', FLY_API_TOKEN: 't', WATCHDOG_PASSWORD: PW }, { fetch: fetcher, now: () => T + 20000 + (Date.now() - t0) });
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block' }), p = await ctx.newPage();
        const errs = [], cmds = []; p.on('pageerror', (e) => errs.push(String(e)));
        await p.route('**/*', async (route) => {
            const u = new URL(route.request().url());
            if (u.pathname.startsWith('/api/')) {
                if (u.pathname === '/api/cmd') cmds.push(JSON.parse(route.request().postData()));
                const r = await core.handle(new Request('https://wd.test' + u.pathname, { method: route.request().method(), headers: route.request().headers(), body: route.request().postData() || undefined }));
                return route.fulfill({ status: r.status, contentType: 'application/json', body: await r.text() });
            }
            const f = path.join(WD, 'public', u.pathname === '/' ? 'index.html' : u.pathname);
            return fs.existsSync(f) ? route.fulfill({ path: f }) : route.fulfill({ status: 404, body: '' });
        });
        await p.addInitScript((pw) => localStorage.setItem('watchdog_key', pw), PW);
        await p.goto('https://wd.test/' + (hash ? '#' + hash : '')); await p.waitForFunction(() => document.querySelector('#n-line svg'));
        const t = (id) => p.locator('#' + id).textContent(), vis = (id) => p.locator('#' + id).isVisible();
        /** 그림을 남긴다 — sel 이 있으면 그 요소만, 없으면 화면 전체(묻는 창은 화면 아래에 붙어 있다). */
        // 요소만 찍을 때는 화면 아래에 붙은 아래 탭을 잠깐 감춘다(요소 위를 덮는다)
        const shot = async (name, sel) => { if (!SHOT) return; const o = { path: path.join(SHOT, name + '.png') }; if (!sel) return p.screenshot(o);
            await p.evaluate(() => { document.querySelector('nav').style.visibility = 'hidden'; }); await p.locator(sel).screenshot(o); await p.evaluate(() => { document.querySelector('nav').style.visibility = ''; }); };
        return { p, map, fly, cmds, errs, t, vis, shot, state: () => map.get('state'), close: () => ctx.close() };
    }

    try {
        await check('★[다-4] 「전용 CPU인데도 느림」 빨간 카드: 빨간 알약 · 사실 두 줄(올림 · 서버) · [클로드에게 원인 묻기] · [원래대로 내리기] · 「서버 다시 시작」 줄', async () => {
            const s = upped(22, (m) => (m <= 4 ? SLOW : OK)); s.fly = seen('started', 'performance', 1);
            const w = await open(s);
            assert.equal(await w.t('pill'), '전용 CPU인데도 느림 · 5분째'); assert.ok((await w.p.locator('#top').getAttribute('class')).includes('bad'));
            assert.equal(await w.t('n-say'), '전용 CPU로 올렸는데도 응답이 느립니다. CPU가 원인이 아닐 수 있습니다.');
            assert.equal(await w.t('ub-up'), '올림 20:39 내가 · 22분째'); assert.equal(await w.t('n-srv'), '서버 켜져 있음 · 전용 CPUFly 확인 21:00');
            assert.equal(await w.p.locator('#ub-ask').isEnabled(), true); assert.equal(await w.vis('downrow'), true);
            assert.equal(await w.t('rs-top'), '서버 다시 시작사용자 앱이 잠깐 안 열리고 특보 받기·보내기도 멈춥니다 · 누르면 한 번 더 묻습니다');
            assert.deepEqual(w.errs, []); await w.shot('cpu_Bad', '#top'); await w.close();
            const d = upped(22, (m) => (m <= 4 ? DOWN : OK)); d.fly = seen('stopped', 'performance', 1);   // 답이 없고 Fly 도 켜져 있지 않다고 함
            const x = await open(d);
            assert.equal(await x.t('pill'), '전용 CPU인데도 장애 · 5분째'); assert.match(await x.t('n-srv'), /^서버 켜져 있지 않음 \(Fly 표시: stopped\)Fly 확인 21:00$/);
            assert.equal(await x.p.locator('#ub-ask').isDisabled(), true); assert.equal(await x.t('ub-why'), '서버가 답이 없어 지금은 물어볼 수 없습니다');
            assert.match(await x.t('rs-top'), /켜져 있지 않은 서버에는 듣지 않을 수 있습니다$/); await x.shot('cpu_Bad_down', '#top'); await x.close();
            const n = await open(upped(22));   // 평소의 전용 CPU — 빨간 카드도 다시 시작 줄도 없다
            assert.equal(await n.vis('rs-top'), false); assert.equal(await n.vis('facts'), false); assert.equal(await n.t('pill'), '전용 CPU 사용 중 · 22분째'); await n.close();
        });
        await check('★[3-1] 다시 시작 묻는 창 셋: 보내는 중 아님(바로 누름) · 보내는 중(칸을 눌러야) · 모름(칸을 눌러야) — 누르면 Fly 에 다시 시작', async () => {
            const s = upped(22, (m) => (m <= 4 ? SLOW : OK));
            const off = await open(s, { srv: { sending: { on: false, title: '', since: 0, at: T - 3 * MIN } } });
            await off.p.locator('#rs-top').click(); await off.p.waitForSelector('#ask:not([hidden])');
            assert.equal(await off.t('ak-title'), '서버를 다시 시작할까요?'); assert.equal(await off.t('ak-boxes'), '보내는 중인 특보 알림 없음20:58 서버에 확인');
            assert.equal(await off.p.locator('#ak-go').isEnabled(), true); await off.shot('cpu_RestartAsk_1_off');
            await off.p.locator('#ak-go').click(); await off.p.waitForFunction(() => /다시 시작을 요청했습니다/.test(document.getElementById('msg').textContent));
            assert.equal(off.fly.restarts.length, 1); assert.deepEqual(off.cmds.pop(), { cmd: 'restart' });
            await off.p.waitForSelector('#rscard:not([hidden])'); assert.match(await off.t('rscard'), /다시 시작하는 중 \(손으로\)1\/4 확인/); await off.shot('cpu_RestartRun', '#rscard');
            assert.match(await off.t('rs-top'), /켜지는 것을 기다리는 중입니다$/); assert.equal(await off.p.locator('#rs-top').isDisabled(), true); await off.close();
            const on = await open(s, { srv: { sending: { on: true, title: '풍랑경보 발효', since: T - 5 * MIN, at: T - 3 * MIN } } });
            await on.p.locator('#rs-top').click();
            assert.equal(await on.t('ak-boxes'), '⚠ 지금 특보 알림을 보내는 중입니다20:56부터 · 「풍랑경보 발효」 · 20:58 서버에 확인다시 시작하면 보내던 알림이 끊깁니다.');
            assert.equal(await on.p.locator('#ak-go').isDisabled(), true); await on.shot('cpu_RestartAsk_2_sending');
            await on.p.locator('#ak-checks input').check(); assert.equal(await on.p.locator('#ak-go').isEnabled(), true);
            await on.p.locator('#ak-no').click(); assert.equal(await on.vis('ask'), false); assert.equal(on.fly.restarts.length, 0); await on.close();   // 취소하면 보내지 않는다
            const unk = await open(s, { srv: { sending: { on: false, title: '', since: 0, at: T - 15 * MIN } } });   // 받은 지 15분 — 모름
            await unk.p.locator('#rs-top').click();
            assert.match(await unk.t('ak-boxes'), /^⚠ 지금 특보 알림을 보내는 중인지 알 수 없습니다/); assert.equal(await unk.p.locator('#ak-go').isDisabled(), true);
            assert.equal(await unk.t('ak-checks'), '특보 알림이 끊길 수 있어도 다시 시작합니다'); await unk.shot('cpu_RestartAsk_3_unknown'); await unk.close();
        });
        await check('★[3-1] 경고 중에 다시 시작을 열면 맨 위에 「지금 경고 중입니다 — 답이 없으면 HH:MM부터 자동으로 올립니다」(누른 때+6분 쪽)', async () => {
            const s = run(fresh(), 30, (m) => (m <= 2 ? DOWN : OK));   // 20:59 경고 → 원래 21:04 자동 · 지금(21:01) 누르면 21:07
            const w = await open(s, { srv: { sending: { on: false, title: '', since: 0, at: T - MIN } } });
            await w.p.evaluate(() => go('settings')); await w.p.locator('#g-help > summary').click(); await w.p.locator('#rs-set').click();
            assert.match(await w.t('ak-boxes'), /^⚠ 지금 경고 중입니다답이 없으면 21:07부터 자동으로 올립니다\(서버가 또 한 번 다시 시작\)/); await w.shot('cpu_RestartAsk_4_alert'); await w.close();
        });
        await check('★[4-25] 10분 안에 또 누르면 「또 다시 시작할까요?」 — 칸을 눌러야 단추가 켜진다', async () => {
            const s = upped(22, (m) => (m <= 4 ? SLOW : OK)); s.rs = { at: T - 8 * MIN, boot: T - 7 * MIN, ok: T - 7 * MIN, live: T - 5 * MIN };
            const w = await open(s, { srv: { sending: { on: false, title: '', since: 0, at: T - MIN } } });
            assert.match(await w.t('rs-top'), /20:53에 다시 시작했습니다 · 또 누르면 더 강하게 묻습니다$/);
            await w.p.locator('#rs-top').click();
            assert.equal(await w.t('ak-title'), '또 다시 시작할까요?'); assert.match(await w.t('ak-boxes'), /⚠ 20:53에 다시 시작했습니다\(8분 전\)/);
            assert.equal(await w.p.locator('#ak-go').isDisabled(), true); await w.shot('cpu_RestartAgain'); await w.close();
        });
        await check('★[3-2] 알림창 [원래 등급으로 내리기]로 열림(#down=올린 때): 확인 창 → [내리기] → 감시자가 내림(알림창에서) · 묵은 것은 묻지 않고 「이미 지난 알림」', async () => {
            const s = upped(1450); s.fly = seen();
            const w = await open(s, { hash: 'down=' + s.upAt });
            await w.p.waitForSelector('#ask:not([hidden])');
            assert.equal(await w.t('ak-title'), '원래 등급으로 내릴까요?'); assert.equal(await w.t('ak-note'), '알림창의 [원래 등급으로 내리기]로 열었습니다.');
            assert.match(await w.t('ak-sub'), /^서버가 한 번 다시 시작합니다\. 지금까지 전용 CPU 24시간 · 약 2,1\d0원\(어림\)\.$/); await w.shot('cpu_NotifDown');
            await w.p.locator('#ak-go').click(); await w.p.waitForFunction(() => /원래 등급으로 내/.test(document.getElementById('msg').textContent));
            assert.deepEqual(w.cmds.pop(), { cmd: 'down_alert', up: s.upAt }); assert.equal(w.state().phase, 'normal'); assert.equal(w.state().downBy, 'notif');
            await w.p.waitForSelector('#movecard:not([hidden])'); assert.match(await w.t('movecard'), /원래 등급으로 내림 \(알림창에서\)/); await w.shot('cpu_NotifDown_after', '#movecard'); await w.close();
            const o = await open(upped(30), { hash: 'down=' + (T - 3000 * MIN) });   // 그 사이 내렸다 다시 올림 — 묻지 않고 감시자의 답만
            await o.p.waitForFunction(() => /이미 지난 알림입니다/.test(document.getElementById('msg').textContent));
            assert.equal(await o.vis('ask'), false); assert.equal(o.state().phase, 'up'); assert.ok(o.state().log.some((x) => /묵은 알림의 \[원래 등급으로 내리기\]/.test(x.text))); await o.close();
        });
        await check('★[4-25] 올린 지 10분 안 [내리기] → 「방금 올렸습니다. 지금 내릴까요?」 · 응답이 나쁠 때 [내리기] → 「지금 응답이 나쁜 상태입니다」 · 내린 지 10분 안 「미리 올려 두기」 → 「방금 내렸습니다」', async () => {
            const w = await open(upped(3, () => OK, 'auto'));
            await w.p.locator('#down').click();
            assert.equal(await w.t('ak-title'), '방금 올렸습니다. 지금 내릴까요?'); assert.equal(await w.t('ak-sub'), '20:58에 올렸습니다(자동) · 지금 21:01');
            assert.match(await w.t('ak-boxes'), /올리며 한 번, 내리며 한 번 — 3분 사이 두 번입니다\./); assert.equal(await w.t('ak-go'), '그래도 내리기'); await w.shot('cpu_Soon_1_down');
            await w.p.locator('#ak-no').click(); assert.equal(w.cmds.length, 0); await w.close();
            const b = await open(upped(22, (m) => (m <= 4 ? SLOW : OK))); await b.p.locator('#down').click();
            assert.equal(await b.t('ak-title'), '원래 등급으로 내릴까요?'); assert.match(await b.t('ak-boxes'), /^⚠ 지금 응답이 나쁜 상태입니다내린 뒤에도 나쁘면/); await b.shot('cpu_AskMore_bad'); await b.close();
            const d = upped(40); L.scaled(d, 'down', { ok: true }, T - 4 * MIN, cfg, 'user'); run(d, 3, () => OK);
            const p = await open(d); await p.p.locator('#pre').click();
            assert.equal(await p.t('ak-title'), '방금 내렸습니다. 다시 올릴까요?'); assert.equal(await p.t('ak-sub'), '20:57에 내가 내렸습니다 · 지금 21:01'); await p.shot('cpu_Soon_2_pre');
            await p.p.locator('#ak-go').click(); assert.equal(await p.vis('sheet'), true); assert.equal(await p.t('sh-title'), '전용 CPU로 미리 올려 둘까요?'); await p.close();   // 그다음 올려 둘 시간 창
        });
        await check('★[7] Fly 열쇠가 죽었는데 전용 CPU 사용 중: 「지금은 내릴 수 없습니다 · 요금은 계속 나갑니다(1시간 약 90원)」 · [내리기] 흐림 · 고치는 순서는 감시 항목 한 곳', async () => {
            const s = upped(22); s.fly = { at: T - 30 * MIN, ok: false, key: true, odd: false, text: 'Fly 응답 401 — unauthorized', seen: null };
            const w = await open(s);
            assert.equal(await w.vis('nokey'), true); assert.equal(await w.t('nk-fee'), '요금은 계속 나갑니다(1시간 약 90원)'); assert.equal(await w.p.locator('#down').isDisabled(), true);
            await w.shot('cpu_UpNoKey', '#s-home');
            await w.p.locator('#nokey button').click(); await w.p.waitForSelector('#flyfix:not([hidden])');
            assert.match((await w.t('flyfix')).replace(/\s*\n\s*/g, ''), /고치는 순서fly\.io 에서 새 열쇠를 만듭니다GitHub › Settings › Secrets 의 「WATCHDOG_FLY_TOKEN」에 넣습니다/); await w.shot('home_FlyGuide', '#flyfix');
            await w.p.evaluate(() => go('settings')); await w.p.locator('#g-help > summary').click();
            assert.equal(await w.vis('fly-fix'), true); assert.equal(await w.p.locator('#rs-set').isDisabled(), true); assert.match(await w.t('rs-set'), /Fly 열쇠 문제$/); await w.close();
        });
        await check('★설정 맨 아래 「서버 다시 시작」 줄 · 설정 「새 버전이 올라가지 못했을 때」 스위치(끄면 목록에만)', async () => {
            const s = run(fresh(), 30, () => OK); s.fly = seen('started', 'shared', 60);
            const w = await open(s);
            await w.p.evaluate(() => go('settings')); await w.p.locator('#g-help > summary').click();
            assert.equal(await w.t('rs-set'), '서버 다시 시작사용자 앱이 잠깐 안 열리고 특보 받기·보내기도 멈춥니다 · 누르면 한 번 더 묻습니다'); assert.equal(await w.p.locator('#rs-set').isEnabled(), true);
            await w.shot('settings_Bottom', '#g-help');
            await w.p.locator('#g-notice > summary').click(); assert.equal(await w.p.locator('#p-deploy').isChecked(), true);
            await w.p.locator('#p-deploy').uncheck(); await w.p.waitForFunction(() => /저장했습니다/.test(document.getElementById('msg').textContent));
            assert.equal(w.state().prefs.deploy, false); assert.match(await w.t('msg'), /새 버전 올리기 실패 목록에만/); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★다시 시작 진행 카드: 다 보면 한 줄로 접힘 · 10분 안에 못 본 단계가 있으면 노란 카드와 [한 번 더 다시 시작] · Fly 가 거절하면 한 줄', async () => {
            const a = run(fresh(), 30, () => OK); a.rs = { at: T - 4 * MIN, boot: T - 3 * MIN, ok: T - 3 * MIN, live: T - MIN };
            const w = await open(a); assert.equal(await w.t('rscard'), '서버 다시 시작손으로✓ 20:57 요청 → 20:58 켜짐 → 20:58 응답 정상기록 탭에 남겼습니다'); await w.shot('cpu_RestartRun_done', '#rscard'); await w.close();
            const b = run(fresh(), 30, (m) => (m <= 12 ? DOWN : OK)); b.rs = { at: T - 12 * MIN, boot: 0, ok: 0, live: 0, closed: true };
            const x = await open(b); assert.match(await x.t('rscard'), /한 번 더 다시 시작.*⚠ 다시 시작한 뒤 서버가 켜진 것을 보지 못했습니다/); await x.shot('cpu_RestartRun_miss', '#rscard'); await x.close();
            const c = run(fresh(), 30, () => OK); c.rs = { at: T - 2 * MIN, fail: 'Fly 응답 403 — forbidden' };
            const y = await open(c); assert.match(await y.t('rscard'), /^⚠ 다시 시작하지 못했습니다 — 서버 회사\(Fly\)가 요청을 받지 않았습니다\. 서버는 그대로입니다\.기록 탭에 남겼습니다 · Fly 응답 403/);
            assert.match(await y.t('rs-set'), /20:59 다시 시작하지 못했습니다$/); await y.shot('cpu_RestartRun_fail', '#rscard'); await y.close();
        });
    } finally { await browser.close(); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
