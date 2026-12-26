'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/test_watchdog_watch_ui.js
 * 역할  : 관리자 앱(감시자 화면)의 3단계 화면을 실제 화면(Chromium)으로 띄워 본다 — 홈 「살펴볼 것」 카드(자리 · 접기/펴기 · 겹침 정리 · 둘째 알약),
 *         홈 맨 아래 「감시 항목」 줄, 감시 항목 화면(두 묶음 · 맨 위 수 · 서버 값 낡음 · 처음 · 감시자 쉼 · Fly 고치는 순서),
 *         「특보 알림 발송」 자세히(출석부 roll · 보낸 알림 · ★0 과 모름).
 *         감시자 쪽은 진짜 코드(watchdog/src/core.mjs · logic.mjs)를 가짜 저장소로 돌리고, 서버 값 칸(looks · checks · roll)은 답에 끼워 넣는다
 *         (갈래 E 가 만드는 칸 — 꼴은 /home/user/stage3/BRIEF.md 「서로 맞출 자료 꼴」 계약). 보낸 알림은 진짜 경로(저장 칸 srv → report → days[].traffic)로 넣는다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상 : watchdog/public/index.html(renderLooks · homeLooks · renderWatchRow · watchSum · renderWatch · renderSend · route 의 #send · [뒤로])
 *  - 실행      : node local_server/scripts/test_watchdog_watch_ui.js   (scripts/refactor/verify_all.sh SUITES 에 등록)
 *                WD_SHOT_DIR=<폴더> 를 주면 화면 그림(폭 390 · 배율 2)을 남긴다
 *  - 설계      : watchdog/DESIGN.md 「3단계 — 홈 살펴볼 것·감시 항목·발송」 · 시안 feature-screens-1216 의 home_* · watchlist_Watch* · watchlist_Send*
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
    const cfg = { ...L.DEFAULTS }, OK = { ok: true, ms: 40, started: 'A', build: 'v1' };
    /** 1분마다 잰 상태 61번(T 까지). rest = 어제 같은 때에도 몇 번 재 둔다(그 사이가 「감시가 쉼」이 된다 — 어제 날짜도 생긴다). */
    function base({ rest = false } = {}) {
        const s = L.initialState(); s.daily = L.kst(T).day;
        if (rest) for (let i = 0; i < 3; i++) L.step(s, OK, T - 26 * 60 * MIN + i * MIN, cfg);
        for (let i = 60; i >= 0; i--) L.step(s, OK, T - i * MIN, cfg);
        return s;
    }
    // 서버 요약(저장 칸 srv) — 오늘·어제 한 시간씩 받아 온 값과 보낸 알림. 8분 전에 받음
    const at = (h, m) => Date.UTC(2026, 11, 15, h - 9, m);   // 12/15 한국 시각
    const SRV = (o = {}) => ({ at: T - 8 * MIN, tried: T - 8 * MIN, hours: { '2026-12-15T20': { v: 30, r: 600, q: 0, m: 50 }, '2026-12-14T20': { v: 25, r: 500, q: 0, m: 50 } },
        pushes: [at(16, 5), at(17, 20), at(18, 1), at(19, 2), at(19, 40), at(20, 31)].map((a, i) => ({ at: a, title: ['해제시각 변경', '경보→주의보 격하 발효', '풍랑주의보 해제', '풍랑주의보 해제', '풍랑주의보 발표', '해제시각 변경'][i], count: 300 + i, missed: i === 2 ? 12 : 0 })), ...o });
    // 감시 항목 여덟 줄(계약 꼴). o[id] = 그 줄만 바꿀 칸 · srvAt = 서버 값을 받은 때(기본 8분 전 = 20:53)
    const LIST = [['probe', 'outside', '서버 응답', '0.04초'], ['fly', 'outside', '서버 상태 (Fly)', '켜져 있음 · 원래 등급'], ['pull', 'server', '서버 자료 받아 오기', '20:53에 받음'], ['warn', 'server', '특보 자료 받아 오기', '20:52에 받음', '통보문 기준'],
        ['send', 'server', '특보 알림 발송', '다시 보낼 것 없음'], ['relay', 'server', '관리자 알림 넘기기', '20:05에 넘김'], ['gaps', 'server', '자료 수집', '끊긴 것 없음'], ['disk', 'server', '저장 공간', '61%']];
    const checks = (j, o = {}, srvAt = j.now - 8 * MIN) => ({ srvAt, list: LIST.map(([id, group, name, text, sub = '']) => ({ id, group, name, level: 'ok', text, sub, ...(o[id] || {}) })) });
    const roll = (o = {}) => ({ at: T - 8 * MIN, known: true, sending: [], pending: { n: 0, oldest: null }, dropped: { n: 0, last: null }, maint: { on: false, since: null, blockedN: 0, lastBlocked: null }, interrupted: [], ...o });
    const R = (text, sub = '') => ({ level: 'red', text, sub }), Y = (text, sub = '') => ({ level: 'yellow', text, sub });

    const browser = await chromium.launch();
    /**
     * 화면 하나를 연다. state = 감시자 상태 · extra(j) = /api/state 답에 끼워 넣을 칸 · rep(j) = /api/report 답에 끼워 넣을 칸 · srv = 저장 칸 srv(서버 요약)
     * subs = 알림 받는 휴대폰 수 · late = 감시자의 지금을 마지막 확인보다 이만큼(ms) 뒤로(감시자가 쉬는 중) · hash = 처음 주소의 # 뒤 · width = 화면 폭
     */
    async function open(state, { extra = () => ({}), rep = () => ({}), srv = SRV(), subs = 1, late = 20000, hash = '', width = 390, todo = null } = {}) {
        const map = new Map([['state', state], ['subs', Array.from({ length: subs }, (_, i) => ({ endpoint: 'https://push.example/' + i }))]]);
        if (srv) map.set('srv', { ...Tr.emptySrv(), ...srv });
        const t0 = Date.now(), one = (k) => (map.has(k) ? structuredClone(map.get(k)) : undefined);
        const core = new Core({ get: async (k) => (Array.isArray(k) ? new Map(k.map((x) => [x, one(x)]).filter((x) => x[1] !== undefined)) : one(k)), put: async (k, v) => { map.set(k, structuredClone(v)); },
            list: async ({ prefix = '', end, limit = Infinity } = {}) => new Map([...map.keys()].filter((k) => k.startsWith(prefix) && (end === undefined || k < end)).sort().slice(0, limit).map((k) => [k, one(k)])), delete: async (keys) => { for (const k of keys) map.delete(k); } },
            { TARGET: 'https://app.example', FLY_APP: 'x', FLY_API_TOKEN: 't', WATCHDOG_PASSWORD: PW }, { fetch: async () => { throw new Error('바깥 통신 없음(시험)'); }, now: () => T + late + (Date.now() - t0) });
        const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block' }), p = await ctx.newPage();
        const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
        await p.route('**/*', async (route) => {
            const u = new URL(route.request().url());
            if (u.pathname.startsWith('/api/')) {
                const r = await core.handle(new Request('https://wd.test' + u.pathname + u.search, { method: route.request().method(), headers: route.request().headers(), body: route.request().postData() || undefined }));
                let body = await r.text();
                if (r.ok && u.pathname === '/api/state') { const j = JSON.parse(body); body = JSON.stringify({ ...j, ...(todo ? { todo: { inquiry: 2, decide: 1, bulletin: 1, report: 0, legal: 0, at: j.now - 8 * MIN, ...todo } } : {}), ...extra(j) }); }
                if (r.ok && u.pathname === '/api/report') { const j = JSON.parse(body); body = JSON.stringify({ ...j, ...rep(j) }); }
                return route.fulfill({ status: r.status, contentType: 'application/json', body });
            }
            const f = path.join(WD, 'public', u.pathname === '/' ? 'index.html' : u.pathname);
            return fs.existsSync(f) ? route.fulfill({ path: f }) : route.fulfill({ status: 404, body: '' });
        });
        await p.addInitScript((pw) => localStorage.setItem('watchdog_key', pw), PW);
        await p.goto('https://wd.test/' + (hash ? '#' + hash : '')); await p.waitForFunction(() => document.querySelector('#n-line svg'));
        await p.waitForFunction(() => typeof rep !== 'undefined' && rep);   // 분석 자료(/api/report)까지 받은 뒤
        const t = (sel) => p.locator(sel).first().innerText(), vis = (sel) => p.locator(sel).first().isVisible();
        const all = (sel) => p.locator(sel).evaluateAll((es) => es.filter((e) => e.offsetParent !== null).map((e) => e.innerText.replace(/\s*\n\s*/g, ' / ')));
        const screen = async (name) => { await p.evaluate((n) => { location.hash = n; }, name); await p.waitForFunction((n) => !document.getElementById('s-' + n).hidden, name); };
        const shot = async (name) => { if (!SHOT) return; await p.evaluate(() => { document.querySelector('nav').style.position = 'static'; }); await p.screenshot({ path: path.join(SHOT, name + '.png'), fullPage: true }); await p.evaluate(() => { document.querySelector('nav').style.position = ''; }); };   // 아래 탭은 그림 맨 아래에(전체 길이 그림 가운데에 걸리지 않게)
        const ids = () => p.evaluate(() => [...document.querySelectorAll('#s-home > *')].filter((e) => !e.hidden).map((e) => e.id).filter(Boolean));
        const wide = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
        return { p, errs, t, vis, all, screen, shot, ids, wide, close: () => ctx.close() };
    }

    try {
        await check('평소: 「살펴볼 것」 카드·둘째 알약 없음 · 홈 맨 아래 「감시 항목 / 8가지 모두 정상」 · 감시 항목 머리 「8가지 모두 정상 · 서버 값 20:53」 · 두 묶음 2 + 6줄', async () => {
            const w = await open(base(), { extra: (j) => ({ looks: [], checks: checks(j) }), rep: () => ({ roll: roll() }) });
            assert.equal(await w.vis('#looks'), false); assert.equal(await w.vis('#pill2'), false); assert.equal(await w.vis('#nav-dot'), false);
            assert.equal(await w.t('#w-row'), '감시 항목\n8가지 모두 정상'); await w.shot('home_1_normal');
            await w.p.locator('#w-row').click(); await w.p.waitForFunction(() => !document.getElementById('s-watch').hidden);
            assert.equal(await w.t('#title'), '감시 항목'); assert.equal((await w.t('#w-head')).replace(/\s*\n\s*/g, ' '), '8가지 모두 정상 서버 값 20:53');
            assert.equal(await w.t('#w-out-v'), '서버가 멈춰도 새 값'); assert.equal(await w.t('#w-in-v'), '서버가 멈추면 옛 값');
            assert.deepEqual(await w.all('#w-out-rows .wrow'), ['서버 응답 / 0.04초', '서버 상태 (Fly) / 켜져 있음 · 원래 등급']);
            assert.equal((await w.all('#w-in-rows .wrow')).length, 6); assert.equal(await w.p.locator('#w-in-rows .wrow.ok').count(), 6);
            // 1단계의 글은 그대로 있다 — 받아 오기 상태는 「서버 자료 받아 오기」 줄 아래, 관리자 알림 넘기기 기록은 그 줄 아래
            assert.equal(await w.p.evaluate(() => document.getElementById('w-srv').previousElementSibling.dataset.id), 'pull');
            assert.equal(await w.p.evaluate(() => document.getElementById('w-relay').previousElementSibling.dataset.id), 'relay');
            assert.match(await w.t('#w-relay'), /^서버 쪽 기록\(10분마다 받아 옴\): /); assert.equal(await w.vis('#flyfix'), false);
            await w.p.locator('#w-how summary').click(); assert.match(await w.t('#w-now'), /첫 화면과 상태 확인 주소의 응답 시간/);
            await w.shot('watch_1_ok'); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('여러 이상(넷까지): 다 보인다 · 빨간 줄이 있으면 상태 카드 바로 아래(전용 CPU·처리할 것보다 위) · 알약 「살펴볼 것 3」 빨강 · 「8분 전 값」 · 아래 탭 빨간 점', async () => {
            const looks = [R('특보 자료가 13:02부터 새로 안 들어옴', '앱의 특보는 13:02 것 · 서버가 다시 받는 중'), R('못 나간 특보 알림 2건 · 13:06부터', '기다리면 됩니다 · 서버가 다시 보내는 중'), Y('관리자 알림 넘기기 실패', '13:05 뒤로 성공 없음')];
            const w = await open(base(), { todo: {}, extra: (j) => ({ looks, checks: checks(j, { warn: { level: 'bad', text: '13:02부터 새로 안 들어옴' }, send: { level: 'bad', text: '못 나간 알림 2건' } }) }) });
            assert.deepEqual((await w.ids()).slice(0, 3), ['top', 'looks', 'todo']);
            assert.equal(await w.t('#pill2'), '살펴볼 것 3'); assert.match(await w.p.locator('#pill2').getAttribute('class'), /bad/); assert.equal(await w.vis('#nav-dot'), true);
            assert.equal(await w.t('#looks .between'), '살펴볼 것3\n8분 전 값');
            assert.deepEqual(await w.all('#looks button.lrow'), ['특보 자료가 13:02부터 새로 안 들어옴 / 앱의 특보는 13:02 것 · 서버가 다시 받는 중', '못 나간 특보 알림 2건 · 13:06부터 / 기다리면 됩니다 · 서버가 다시 보내는 중', '관리자 알림 넘기기 실패 / 13:05 뒤로 성공 없음']);
            assert.equal(await w.p.locator('#looks .lmore').count(), 0);
            assert.equal(await w.t('#w-row'), '감시 항목\n8가지 중 이상 2'); assert.match(await w.p.locator('#w-row-v').getAttribute('class'), /bad/);
            await w.shot('home_2_warn_red');
            // 줄을 누르면: 특보 발송 줄 → 특보 알림 발송 · 그 밖 → 감시 항목
            await w.p.locator('#looks button.lrow').nth(1).click(); await w.p.waitForFunction(() => location.hash === '#send' && !document.getElementById('s-send').hidden);
            assert.equal(await w.t('#title'), '특보 알림 발송'); await w.p.locator('#back').click(); await w.p.waitForFunction(() => location.hash === '#watch' && !document.getElementById('s-watch').hidden);   // [뒤로] = 감시 항목
            await w.p.locator('nav button[data-go=home]').click(); await w.p.locator('#looks button.lrow').first().click(); await w.p.waitForFunction(() => location.hash === '#watch' && !document.getElementById('s-watch').hidden);
            assert.equal((await w.t('#w-head')).replace(/\s*\n\s*/g, ' '), '2 이상 0 모름 6 정상 20:53 서버 값');
            assert.deepEqual(await w.p.locator('#w-in-rows .wrow.bad').evaluateAll((e) => e.map((x) => x.dataset.id)), ['warn', 'send']);
            await w.shot('watch_2_faults'); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★다섯부터 접기: 빨강 2 · 노랑 4 → 빨간 줄 전부 + 노란 줄 셋 + 「노란 줄 1개 더 보기」 → 누르면 여섯 다 · 순서는 서버가 준 그대로 / 빨간 줄만 다섯이면 접지 않는다', async () => {
            const looks = [R('특보 자료가 13:02부터 새로 안 들어옴'), R('못 나간 특보 알림 2건 · 13:06부터'), Y('관리자 알림 넘기기 실패', '13:05 뒤로 성공 없음'), Y('파고부이 12:40부터 끊김'), Y('저장 공간 84% · 80% 넘음', '관리자 센터 「저장소」에서 봅니다'), Y('틀린 비밀번호로 들어오려 함 3번', '오늘 · 본인이 아니면 누군가 시도 중입니다')];
            const w = await open(base(), { todo: {}, extra: (j) => ({ looks, checks: checks(j) }) });
            assert.equal(await w.t('#pill2'), '살펴볼 것 6');
            assert.deepEqual((await w.all('#looks button.lrow')).map((x) => x.split(' / ')[0]), looks.slice(0, 5).map((x) => x.text));
            assert.equal(await w.t('#looks .lmore'), '노란 줄 1개 더 보기'); await w.shot('home_3_many_folded');
            await w.p.locator('#looks .lmore').click();
            assert.deepEqual((await w.all('#looks button.lrow')).map((x) => x.split(' / ')[0]), looks.map((x) => x.text)); assert.equal(await w.p.locator('#looks .lmore').count(), 0);
            await w.p.evaluate(() => refresh(true)); assert.equal(await w.p.locator('#looks button.lrow').count(), 6);   // 새로 받아도 펼친 채
            await w.shot('home_4_many_open'); assert.deepEqual(w.errs, []); await w.close();
            const five = [R('a 빨강'), R('b 빨강'), R('c 빨강'), R('d 빨강'), R('e 빨강')], x = await open(base(), { extra: () => ({ looks: five }) });
            assert.equal(await x.p.locator('#looks button.lrow').count(), 5); assert.equal(await x.p.locator('#looks .lmore').count(), 0); await x.close();
            const four = [Y('가'), Y('나'), Y('다'), Y('라')], y = await open(base(), { extra: () => ({ looks: four }) });   // 넷까지는 노랑뿐이어도 다
            assert.equal(await y.p.locator('#looks button.lrow').count(), 4); assert.equal(await y.p.locator('#looks .lmore').count(), 0); await y.close();
        });
        await check('노란 줄뿐: 카드는 「처리할 것」 아래 · 알약 노랑 · 아래 탭 빨간 점 없음', async () => {
            const w = await open(base(), { todo: {}, extra: (j) => ({ looks: [Y('파고부이 12:40부터 끊김'), Y('저장 공간 84% · 80% 넘음', '관리자 센터 「저장소」에서 봅니다')], checks: checks(j, { gaps: { level: 'bad', text: '1가지 끊김', sub: '파고부이 관측 12:40부터' }, disk: { level: 'bad', text: '84%', sub: '80%를 넘음' } }) }) });
            assert.deepEqual((await w.ids()).filter((x) => ['top', 'todo', 'looks'].includes(x)), ['top', 'todo', 'looks']);
            assert.match(await w.p.locator('#pill2').getAttribute('class'), /warn/); assert.match(await w.p.locator('#looks').getAttribute('class'), /warn/); assert.equal(await w.vis('#nav-dot'), false);
            await w.shot('home_5_yellow_only'); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★겹침 정리(진짜 lookItems): 감시 쉼은 상태 카드 안의 노란 줄 하나 · 휴대폰 0대는 안내 카드 하나 — 「살펴볼 것」 카드에는 다시 나오지 않고 수에도 세지 않는다', async () => {
            const w = await open(base({ rest: true }), { subs: 0 });
            const looks = await w.p.evaluate(() => state.looks.map((x) => x.text));
            assert.ok(looks.some((x) => /^감시가 .+ 쉬었습니다/.test(x)), '감시 쉼 줄이 looks 에 있어야 시험이 된다: ' + looks); assert.ok(looks.some((x) => /알림 받는 휴대폰/.test(x)), '휴대폰 줄: ' + looks);
            assert.equal(await w.vis('#t-rest'), true); assert.equal(await w.vis('#nodevice'), true);
            assert.equal(await w.vis('#looks'), false); assert.equal(await w.vis('#pill2'), false);
            assert.equal(await w.vis('#nav-dot'), true);   // 휴대폰 0대는 빨간 살펴볼 것 — 아래 탭 점은 그대로(1단계 renderNav)
            assert.equal(await w.p.evaluate(() => document.getElementById('s-home').innerText.split('쉬었습니다').length - 1), 1);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('서버 값 낡음(32분 전): 카드 머리 「20:29 값 · 그 뒤로는 모름」 · 서버 묶음 「20:29 값 · 지금은 모름」 · 모름 줄은 회색(초록 아님) · 홈 줄 「8가지 중 이상 1 · 모름 5」 · 발송 자세히 「모름」', async () => {
            const unk = (text, sub) => ({ level: 'unknown', text, sub });
            const w = await open(base(), { srv: SRV({ at: T - 32 * MIN, tried: T - 2 * MIN, err: '서버 응답 502' }),
                extra: (j) => ({ looks: [Y('서버 요약을 20:29 뒤로 받지 못했습니다', '서버가 오류로 답함')], checks: checks(j, { pull: { level: 'bad', text: '20:29부터 못 받음', sub: '서버가 오류로 답함' }, warn: unk('모름', '20:29에는 20:20부터 새로 안 들어옴'), send: unk('모름', '20:29에는 못 나간 알림 2건'), relay: unk('모름'), gaps: unk('모름'), disk: unk('모름') }, j.now - 32 * MIN) }),
                rep: () => ({ roll: roll({ at: T - 32 * MIN, known: false, pending: { n: 2, oldest: at(20, 20) } }) }) });
            assert.equal(await w.t('#looks .between .sub'), '20:29 값 · 그 뒤로는 모름'); assert.equal(await w.t('#w-row'), '감시 항목\n8가지 중 이상 1 · 모름 5');
            await w.screen('watch');
            assert.equal(await w.t('#w-in-v'), '20:29 값 · 지금은 모름'); assert.equal((await w.t('#w-head')).replace(/\s*\n\s*/g, ' '), '1 이상 5 모름 2 정상 20:29 서버 값');
            assert.equal(await w.p.locator('#w-in-rows .wrow.unknown').count(), 5); assert.equal(await w.p.locator('#w-in-rows .wrow.ok').count(), 0);
            assert.equal(await w.p.locator('#w-in-rows .wrow.unknown i').first().evaluate((e) => getComputedStyle(e).backgroundColor), 'rgb(159, 178, 193)');   // 회색(--sub)
            await w.shot('watch_3_server_stale');
            await w.p.locator('#w-in-rows button.wrow').click(); await w.p.waitForFunction(() => location.hash === '#send' && !document.getElementById('s-send').hidden);
            assert.deepEqual(await w.all('#sd-top > *'), ['모름 / 서버 값 20:29 · 32분 전', '지금 나가고 있는지 모릅니다 · 아래는 20:29까지 받은 것']);   // 낡은 「못 나간 2건」을 지금 것처럼 보이지 않는다
            assert.match(await w.t('#sd-body'), /20:29까지 받은 것 · 그 뒤로는 모름/);
            await w.shot('send_4_unknown_stale'); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★검토 L4: 출석부가 낡았거나 받은 적이 없어도 「다시 시작으로 끊긴 특보 알림」(지난 사실)은 발송 화면에 보인다 — 홈 빨간 줄을 누르고 와서 빈 화면이 아니다', async () => {
            const cut = { at: at(20, 36), label: '풍랑경보 발효', foundAt: at(20, 40), stale: false };
            for (const [r, head] of [[roll({ at: T - 32 * MIN, known: false, interrupted: [cut] }), '모름 / 서버 값 20:29 · 32분 전'], [roll({ at: 0, known: false, sending: null, pending: null, dropped: null, maint: null, interrupted: [cut] }), '아직 확인 전 / 서버 값 없음']]) {
                const w = await open(base(), { extra: (j) => ({ checks: checks(j) }), rep: () => ({ roll: r }), hash: 'send' });
                assert.equal((await w.all('#sd-top > *'))[0], head);
                assert.deepEqual(await w.all('#sd-top .box'), ['다시 시작으로 끊긴 특보 알림 · 20:40 / 20:36 풍랑경보 발효 · 보내던 중 / 다 나갔는지 모릅니다']);
                assert.deepEqual(w.errs, []); await w.close();
            }
        });
        await check('★처음(서버 값을 한 번도 못 받음): 「서버 값 없음」 · 서버 묶음 「받은 적 없음」 · 발송은 「아직 확인 전 · 0번이 아님」 · 오늘 보낸 알림 「모름」(0 아님)', async () => {
            const first = { level: 'unknown', text: '아직 확인 전', sub: '' };
            const w = await open(base(), { srv: null, extra: (j) => ({ looks: [Y('서버 자료를 한 번도 못 받음', '서버에 이 기능이 아직 없거나 꺼져 있습니다')], checks: checks(j, { fly: { level: 'unknown', text: '아직 확인 전', sub: 'Fly 에 한 번도 물어보지 않았습니다' }, pull: { level: 'bad', text: '한 번도 못 받음', sub: '서버에 이 기능이 아직 없거나 꺼져 있습니다' }, warn: first, send: first, relay: first, gaps: first, disk: first }, 0) }) });
            assert.equal(await w.t('#looks .between .sub'), ''); assert.equal(await w.t('#w-row'), '감시 항목\n8가지 중 이상 1 · 모름 6'); await w.shot('home_6_first');
            await w.screen('watch');
            assert.equal(await w.t('#w-in-v'), '받은 적 없음'); assert.match((await w.t('#w-head')).replace(/\s*\n\s*/g, ' '), / 없음 서버 값$/);
            assert.match(await w.t('#w-relay'), /아직 받아 온 값이 없습니다/); await w.shot('watch_4_first');
            await w.screen('send');
            assert.deepEqual(await w.all('#sd-top > *'), ['아직 확인 전 / 서버 값 없음', '발송 자료를 아직 받지 못했습니다 (0번이 아님)']);
            assert.match(await w.t('#sd-body'), /보낸 알림\s+모름/); assert.match(await w.t('#sd-body'), /0번이 아님/); assert.doesNotMatch(await w.t('#sd-body'), /보낸 일이 없습니다/);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★특보 알림 발송 — 평소: 「다시 보낼 것 없음 · 서버 값 20:53」 · 오늘 6번(새것부터 5 + 「나머지 1번 보기」) · 지난 날 「1번」(어제 받아 온 값) · 펼치면 여섯', async () => {
            const s = base({ rest: true }), srv = SRV(); srv.pushes.unshift({ at: Date.UTC(2026, 11, 14, 11, 0), title: '풍랑주의보 발효', count: 700, missed: 0 });
            const w = await open(s, { srv, extra: (j) => ({ looks: [], checks: checks(j) }), rep: () => ({ roll: roll() }), hash: 'send' });
            assert.deepEqual(await w.all('#sd-top > *'), ['다시 보낼 것 없음 / 서버 값 20:53']);
            const rows = await w.all('#sd-body .sdrow');
            assert.equal(rows.length, 5); assert.match(rows[0], /^20:31\s*「해제시각 변경」 305명에게 보냄$/); assert.match(rows[2], /^19:02\s*「/); assert.match(rows[3], /^18:01\s*「풍랑주의보 해제」 302명에게 보냄\(못 받은 기기 12\)$/);
            assert.match(await w.t('#sd-body'), /오늘 12\/15[^\n]* 보낸 알림\s+6번/); assert.match(await w.t('#sd-body'), /12\/14[^\n]* — 1번/);
            await w.shot('send_1_ok');
            await w.p.locator('#sd-body .lmore').click(); assert.equal(await w.p.locator('#sd-body .sdrow').count(), 6);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★특보 알림 발송 — 못 나감·끊김·점검 모드·끝내 못 나감: 빨간 알약(「이상 4가지」) · 칸마다 한 상자 · 「다시 시작으로 끊긴 특보 알림」 빨간 줄을 누르면 여기', async () => {
            const w = await open(base(), { extra: (j) => ({ looks: [R('다시 시작으로 끊긴 특보 알림 · 20:40', '다 나갔는지 모릅니다 · 특보 알림 발송에서 확인'), R('못 나간 특보 알림 2건 · 20:36부터')], checks: checks(j, { send: { level: 'bad', text: '못 나간 알림 2건' } }) }),
                rep: () => ({ roll: roll({ pending: { n: 2, oldest: at(20, 36) }, dropped: { n: 1, last: at(19, 10) }, maint: { on: true, since: at(17, 40), blockedN: 2, lastBlocked: at(20, 1) }, interrupted: [{ at: at(20, 36), label: '풍랑경보 발효', foundAt: at(20, 40), stale: false }], sending: [{ at: at(20, 50), label: '풍랑주의보 발표', stale: false }] }) }) });
            await w.p.locator('#looks button.lrow').first().click(); await w.p.waitForFunction(() => location.hash === '#send' && !document.getElementById('s-send').hidden);
            assert.equal(await w.t('#sd-top .pill'), '이상 4가지'); assert.match(await w.p.locator('#sd-top .pill').getAttribute('class'), /bad/);
            assert.deepEqual(await w.all('#sd-top .box'), ['다시 시작으로 끊긴 특보 알림 · 20:40 / 20:36 풍랑경보 발효 · 보내던 중 / 다 나갔는지 모릅니다', '점검 모드로 막힘 / 17:40부터 특보 알림이 나가지 않습니다 / 그동안 막힌 알림 2건 · 다시 보내지 않음 · 마지막으로 막힘 20:01',
                '못 나간 알림 2건 / 20:36부터 · 서버가 다시 보내는 중 · 하루가 지나면 그만둡니다', '끝내 못 나간 특보 알림 1건 / 최근 24시간 · 하루 넘게 다시 보내다 그만둠 · 마지막 19:10', '보내는 중 · 풍랑주의보 발표 / 20:50부터']);
            assert.equal(await w.p.locator('#sd-top .box.bad').count(), 4); await w.shot('send_2_bad');
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★0 과 모름(발송): 대기 줄을 못 읽음(pending null) → 「다시 보낼 알림이 몇 건인지 모릅니다 · 모름」 · 알약 「일부 모름」(초록 아님) / 오늘 보낸 알림 0 → 「0번 · 보낸 일이 없습니다」 / 발송 이력을 못 읽음 → 「모름」', async () => {
            const w = await open(base(), { srv: SRV({ pushes: [] }), extra: (j) => ({ checks: checks(j) }), rep: () => ({ roll: roll({ pending: null }) }), hash: 'send' });
            assert.equal(await w.t('#sd-top .pill'), '일부 모름'); assert.doesNotMatch(await w.p.locator('#sd-top .pill').getAttribute('class'), /ok|bad/);
            assert.deepEqual(await w.all('#sd-top .box'), ['다시 보낼 알림이 몇 건인지 모릅니다(서버가 대기 줄을 읽지 못함) · 모름']);
            assert.match(await w.t('#sd-body'), /보낸 알림\s+0번/); assert.match(await w.t('#sd-body'), /오늘은 알림을 보낸 일이 없습니다/); await w.shot('send_3_zero_and_unknown');
            await w.close();
            const x = await open(base(), { srv: SRV({ pushErr: true }), extra: (j) => ({ checks: checks(j) }), rep: () => ({ roll: roll() }), hash: 'send' });
            assert.match(await x.t('#sd-body'), /보낸 알림\s+모름/); assert.match(await x.t('#sd-body'), /보낸 알림 수를 말할 수 없습니다/); assert.equal(await x.p.locator('#sd-body .sdrow').count(), 0);
            assert.deepEqual(x.errs, []); await x.close();
        });
        await check('감시자가 쉬는 중(10분째 못 잼): 감시 항목 머리 「확인 멈춤 · 8가지 · 21:01까지의 값」 · 초록 점 없음 · 홈 줄도 「8가지 · 21:01까지의 값」', async () => {
            const w = await open(base(), { late: 10 * MIN, extra: (j) => ({ checks: checks(j) }) });
            assert.equal(await w.t('#w-row'), '감시 항목\n8가지 · 21:01까지의 값');
            await w.screen('watch');
            assert.equal((await w.t('#w-head')).replace(/\s*\n\s*/g, ' '), '확인 멈춤 8가지 · 21:01까지의 값 감시가 21:01부터 쉬고 있습니다 · 지금 정상인지는 모릅니다');
            assert.equal(await w.t('#w-out-v'), '21:01까지의 값');
            const green = await w.p.locator('.wrow i').evaluateAll((es) => es.filter((e) => getComputedStyle(e).backgroundColor === 'rgb(63, 208, 164)').length);
            assert.equal(green, 0); await w.shot('watch_5_watchdog_stopped'); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('Fly 열쇠 문제: 고치는 순서가 「서버 상태 (Fly)」 줄 바로 아래(이 화면 한 곳) · 머리 줄 중복 없음 · 홈 빨간 줄을 누르면 여기', async () => {
            const s = base(); s.fly = { at: T - 10 * MIN, ok: false, key: true, odd: false, text: 'Fly 응답 401' };
            const w = await open(s, { extra: (j) => ({ checks: checks(j, { fly: { level: 'bad', text: '등급을 바꿀 수 없음', sub: 'Fly 열쇠 문제 · 20:51부터' } }) }) });
            assert.match(await w.t('#looks'), /등급을 바꿀 수 없음 · Fly 열쇠 문제/);   // 진짜 lookItems 의 빨간 줄
            await w.p.locator('#looks button.lrow').first().click(); await w.p.waitForFunction(() => location.hash === '#watch' && !document.getElementById('s-watch').hidden);
            assert.equal(await w.p.evaluate(() => document.getElementById('flyfix').previousElementSibling.dataset.id), 'fly'); assert.equal(await w.vis('#flyfix'), true);
            assert.equal(await w.vis('#flyfix .ff-head'), false); assert.match(await w.t('#flyfix'), /고치는 순서/); assert.match(await w.t('#ff-text'), /Fly 응답 401/);
            await w.shot('watch_6_flyfix'); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('옛 감시자(checks 칸 없음): 홈 줄은 「감시 항목」만 · 감시 항목 화면은 「아직 보내지 않습니다」와 1단계의 글(받아 오기 · 넘기기 기록) — 0 이나 정상으로 적지 않는다', async () => {
            const w = await open(base(), { extra: () => ({ checks: undefined }) });   // 지금 감시자는 checks 를 늘 싣는다 — 옛 감시자를 흉내 내려고 칸을 지운다
            assert.equal(await w.t('#w-row'), '감시 항목'); await w.screen('watch');
            assert.match(await w.t('#w-head'), /감시 항목 목록을 아직 보내지 않습니다/); assert.equal(await w.p.locator('.wrow').count(), 0);
            assert.equal(await w.vis('#w-srv'), true); assert.equal(await w.vis('#w-relay'), true); assert.doesNotMatch(await w.t('#s-watch'), /모두 정상/);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('좁은 화면(360): 홈 · 감시 항목 · 발송이 옆으로 넘치지 않는다', async () => {
            const long = '아주 긴 글'.repeat(12);
            const w = await open(base(), { width: 360, todo: {}, extra: (j) => ({ looks: [R(long, long), Y('관리자 알림 넘기기 실패', long)], checks: checks(j, { relay: { level: 'bad', text: '20:07에 못 넘김', sub: '「관리자와 대화」 알림 · 20:05 뒤로 성공 없음' }, gaps: { level: 'bad', text: '2가지 끊김', sub: long } }) }),
                rep: () => ({ roll: roll({ interrupted: [{ at: at(20, 36), label: long, foundAt: at(20, 40), stale: true }] }) }) });
            assert.ok(await w.wide(), '홈'); await w.screen('watch'); assert.ok(await w.wide(), '감시 항목'); await w.screen('send'); assert.ok(await w.wide(), '발송');
            assert.deepEqual(w.errs, []); await w.close();
        });
    } finally { await browser.close(); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
