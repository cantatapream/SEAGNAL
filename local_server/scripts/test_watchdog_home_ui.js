'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/test_watchdog_home_ui.js
 * 역할  : 관리자 앱(감시자 화면) 홈 맨 위 카드를 실제 화면(Chromium)으로 띄워 본다 — 상태마다 무엇이 보이는지, 그리고
 *         ★「새 값을 못 받으면 움직임이 멈춘다」(90초 · 확인 멈춤 · 연결 안 됨). 서버나 감시자가 멈췄는데 화면이 살아 움직이면
 *         정상처럼 보인다 — 그 일이 다시 생기지 않게 붙잡아 둔다(watchdog/DESIGN.md 「화면 다듬기 — 홈 맨 위 최근 60분 선」의 표와 1:1).
 *         감시자 쪽은 진짜 코드(watchdog/src/core.mjs · logic.mjs)를 가짜 저장소로 돌리고, 화면의 요청은 Playwright 가 가로채 그 Core 에 넘긴다.
 *         바깥 통신은 없다(알림 일꾼 sw.js 는 막는다).
 * 사용자 2026-12-15 23:31 선택 카드: 「B안 최근 60분 선」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상 : watchdog/public/index.html(renderTop · spark · refresh) · watchdog/src/logic.mjs view(now·lastAt·mins·watch·ask·up …) · core.mjs /api/state · /api/cmd
 *                3단계(★3단계 …): 분석 · 브리핑 · 기록 탭과 말풍선의 서버 값(srvDay · srvLine · srvDetail · briefRows · logKind · srvSay). 서버 값 칸은 갈래 E 가 만든다 — 여기서는
 *                open({ patch }) 로 /api/report · /api/state 답에 계약 꼴의 가짜 칸(srvHours · screen · roll · apps · boot · looks · todo)을 얹는다
 *  - 실행      : node local_server/scripts/test_watchdog_home_ui.js   (scripts/refactor/verify_all.sh SUITES 에 등록)
 *                WD_SHOT_DIR=<폴더> 를 주면 상태마다 화면 그림을 남긴다
 *  - 시각      : 상태는 고정 시각(2026-12-15 21:01 KST)으로 만들고, 화면은 「감시자의 지금 − 마지막 확인」만 쓰므로 언제 돌려도 같다
 * [로드 순서] 없음(시험)
 * ============================================================================
 */
const fs = require('fs'), path = require('path'), assert = require('assert'), { pathToFileURL } = require('url');
// playwright-core(CI) 와 playwright(이 컨테이너) 어느 쪽이든 받는다(test_claude_relay_ui.js 와 같은 방식).
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const WD = path.join(__dirname, '..', '..', 'watchdog');
const load = (f) => import(pathToFileURL(path.join(WD, 'src', f)).href);
const PW = 'correct-horse-battery', MIN = 60000, T = Date.UTC(2026, 11, 15, 12, 1);   // 2026-12-15 21:01 KST (고정) = 마지막 확인 시각

let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message, process.env.WD_TRACE ? e.stack : ''); fail++; } }

(async () => {
    const { Core } = await load('core.mjs'), L = await load('logic.mjs'), TR = await load('traffic.mjs');
    const cfg = { ...L.DEFAULTS };
    const A = '2026-12-15T09:47:00.000Z', B = '2026-12-15T11:52:00.000Z';   // 서버가 켜진 시각: 처음 18:47 → 20:52 에 다시 시작
    const ok = (ms, at) => ({ ok: true, ms, started: at >= Date.parse(B) ? B : A, build: 'v1' });
    const SLOW = { ok: true, ms: 4200, started: B, build: 'v1' }, DOWN = { ok: false, ms: 20000, started: '', build: '' };
    /** 17:51 ~ 21:01 에 1분마다 확인한 상태(191번, 그 가운데 답 없음 2번). tail = 맨 끝 몇 번을 이 값들로 바꾼다. */
    function base(tail = [], n = 191) {
        const s = L.initialState(); s.daily = L.kst(T).day;
        for (let i = 0; i < n; i++) {
            const at = T - (n - 1 - i) * MIN, k = i - (n - tail.length);
            L.step(s, k >= 0 ? tail[k] : (i === 60 || i === 150) ? DOWN : ok(i === 170 ? 900 : 35 + (i * 7) % 30, at), at, cfg);
        }
        return s;
    }
    /** 전용 CPU 로 올린 지 22분 된 상태(20:39 에 올림). */
    function upped() {
        const s = L.initialState(); s.daily = L.kst(T).day;
        for (let i = 190; i >= 23; i--) L.step(s, i < 28 ? SLOW : ok(40, T - i * MIN), T - i * MIN, cfg);
        L.scaled(s, 'up', { ok: true, prevGuest: { cpu_kind: 'shared', cpus: 8, memory_mb: 2048 } }, T - 22 * MIN, cfg, 'user');
        for (let i = 21; i >= 0; i--) L.step(s, ok(210, T - i * MIN), T - i * MIN, cfg);
        return s;
    }

    /** base() 와 같은 값들을 [[잰 때, 응답 ms 또는 -1], …] 로 — 감시자가 따로 저장해 둔 1분 값(저장 칸 m:…)을 만들 때 쓴다. */
    const seq = (n = 191) => Array.from({ length: n }, (_, i) => [T - (n - 1 - i) * MIN, (i === 60 || i === 150) ? -1 : i === 170 ? 900 : 35 + (i * 7) % 30]);
    /** 어제 19:02 ~ 오늘 21:01 에 1분마다 확인한 상태(26시간 = 1,560번). 03:30 에 느림 한 번(4.2초), 12:10 에 답 없음 한 번. → [상태, 그 1분 값들] */
    function long() {
        const s = L.initialState(), n = 1560, list = [], c = { ...cfg, SLOW_CHECKS: 999, DOWN_CHECKS: 999 }; s.daily = L.kst(T).day;
        for (let i = 0; i < n; i++) {
            const at = T - (n - 1 - i) * MIN, back = n - 1 - i, obs = back === 1051 ? SLOW : back === 531 ? DOWN : ok(40 + (i * 13) % 50, at);
            L.step(s, obs, at, c); list.push([at, obs.ok ? obs.ms : -1]);
        }
        return [s, list];
    }

    const browser = await chromium.launch();
    /**
     * 화면 하나를 연다. late = 「감시자의 지금」이 마지막 확인보다 얼마나 뒤인가(ms) — 그 뒤로는 실제 시간만큼 흐른다.
     * @returns {{p: import('playwright').Page, net: {down: boolean}, close: Function, t: Function, cls: Function}}
     */
    async function open(state, { late = 20000, devices = 1, width = 360, down = false, reducedMotion = 'no-preference', mins = [], touch = false, srv = null, patch = {}, scale = 1, store = {} } = {}) {   // patch = { '/api/report': (답) => 고친 답 } — 갈래 E 가 더할 칸(srvHours · screen · roll …)을 계약 꼴의 가짜로 얹는다 · scale = 그림 배율
        const map = new Map([['state', state], ['subs', Array.from({ length: devices }, (_, i) => ({ endpoint: 'https://push.example/' + i }))], ...(srv ? [['srv', srv]] : []), ...Object.entries(store)]);   // store = 저장 칸을 더 얹는다(예: notices — 감시자가 보낸 알림)   // srv = 서버가 알려 준 값(저장 칸 'srv')
        for (const [at, ms] of mins) map.set(L.minKey(at), L.minAdd(map.get(L.minKey(at)), at, ms));   // mins = 감시자가 따로 저장해 둔 1분 값(6시간·24시간 보기용)
        const t0 = Date.now(), net = { down, hang: false, noReport: false, noMins: false, mins: [], smin: [] };   // down = 못 닿음 · hang = 요청이 끝나지 않음 · noReport = 분석 자료만 못 받음 · noMins = 1분 값만 못 받음 · mins = /api/mins 를 물은 기록(물음표 뒤)
        const one = (k) => (map.has(k) ? structuredClone(map.get(k)) : undefined);
        // Durable Object 저장소처럼: get(이름 또는 [이름…] → Map) · put · list({ prefix, end, limit }) → 이름 순 Map · delete([이름…])
        const core = new Core({ get: async (k) => (Array.isArray(k) ? new Map(k.map((x) => [x, one(x)]).filter((x) => x[1] !== undefined)) : one(k)), put: async (k, v) => { map.set(k, structuredClone(v)); },
            list: async ({ prefix = '', end, limit = Infinity } = {}) => new Map([...map.keys()].filter((k) => k.startsWith(prefix) && (end === undefined || k < end)).sort().slice(0, limit).map((k) => [k, one(k)])), delete: async (keys) => { for (const k of keys) map.delete(k); } },
            { TARGET: 'https://app.example', FLY_APP: 'x', FLY_API_TOKEN: 't', WATCHDOG_PASSWORD: PW }, { fetch: async () => { throw new Error('바깥 통신 없음(시험)'); }, now: () => T + late + (Date.now() - t0) });
        const ctx = await browser.newContext({ viewport: { width, height: 780 }, deviceScaleFactor: scale, serviceWorkers: 'block', reducedMotion, hasTouch: touch }), p = await ctx.newPage();
        const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
        await p.route('**/*', async (route) => {
            const u = new URL(route.request().url());
            if (u.pathname.startsWith('/api/')) {
                if (net.hang) return;                                                    // 답도 실패도 하지 않는다(걸린 요청)
                if (u.pathname === '/api/mins') net.mins.push(u.search); if (u.pathname === '/api/smin') net.smin.push(u.search);
                if (net.down || (net.noReport && u.pathname === '/api/report') || (net.noMins && u.pathname === '/api/mins')) return route.abort();
                const r = await core.handle(new Request('https://wd.test' + u.pathname + u.search, { method: route.request().method(), headers: route.request().headers(), body: route.request().postData() || undefined }));
                let body = await r.text(); if (r.ok && patch[u.pathname]) body = JSON.stringify(patch[u.pathname](JSON.parse(body)));
                return route.fulfill({ status: r.status, contentType: 'application/json', body });
            }
            const f = path.join(WD, 'public', u.pathname === '/' ? 'index.html' : u.pathname);
            return fs.existsSync(f) ? route.fulfill({ path: f }) : route.fulfill({ status: 404, body: '' });
        });
        await p.addInitScript((pw) => localStorage.setItem('watchdog_key', pw), PW);
        await p.goto('https://wd.test/'); if (!down) await p.waitForFunction(() => document.querySelector('#n-line svg'));
        const t = (id) => p.locator('#' + id).textContent(), cls = async () => (await p.locator('#top').getAttribute('class')).split(' ');
        const anim = (sel) => p.evaluate((q) => getComputedStyle(document.querySelector(q)).animationName, sel);   // 'none' 이면 멈춰 있다
        const gray = () => p.evaluate(() => getComputedStyle(document.getElementById('n-num')).color === getComputedStyle(document.getElementById('n-label')).color);   // 큰 숫자가 회색(옆의 작은 글과 같은 색)인가
        const shot = async (name, sel = '#s-home') => { if (process.env.WD_SHOT_DIR) await p.locator(sel).screenshot({ path: path.join(process.env.WD_SHOT_DIR, name + '.png') }); };
        const span = async (name) => { await p.locator('#n-span button', { hasText: new RegExp('^' + name + '$') }).click(); };            // 기간 단추를 누른다
        const label = () => p.locator('#n-line svg').getAttribute('aria-label'), axis = () => p.locator('#n-axis span').allTextContents();
        const until = (re) => p.waitForFunction((r) => new RegExp(r).test(document.querySelector('#n-line svg').getAttribute('aria-label')), re.source);   // 그림의 설명이 이 꼴이 될 때까지
        // 그래프에서 때 at 의 자리를 누른다(그림의 가로 4 ~ R−4 / 320 이 값의 범위 — spark). touch 면 손가락으로
        const tap = async (at, { finger = false } = {}) => {
            const [x, y] = await p.evaluate((t) => { document.getElementById('n-line').scrollIntoView({ block: 'center' }); const g = chart.geo, r = document.querySelector('#n-line svg').getBoundingClientRect(); return [r.left + (4 + (t - g.a) / (g.b - g.a) * (g.R - 8)) * r.width / 320, r.top + r.height / 2]; }, at);
            if (finger) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y);
        };
        // 말풍선의 글 — 줄마다(맨 윗줄 · 설명 · 있었던 일 「때 글」 · 서버 값 한 줄). [×] 단추는 뺀다
        const tip = () => p.evaluate(() => [...document.querySelectorAll('#n-tip b, #n-tip div.s, #n-tip li, #n-tip .ld')].map((e) => { const t = e.querySelector('.t'); return t ? t.textContent + ' ' + e.textContent.slice(t.textContent.length) : e.textContent; }).join('\n'));
        // 그래프 아래 판(2026-12-20) — 맨 윗줄 · 설명들 · 세 줄(같은 때/문제/결과) · 시간 순서 줄(때 · 글 · 꼴) · 접은 칸
        const board = () => p.evaluate(() => { const b = document.getElementById('n-tip'), q = (x) => [...b.querySelectorAll(x)]; return { head: b.querySelector(':scope > b').textContent, sub: q(':scope > div.s').map((e) => e.textContent),
            sum: q('.sum > *').map((e) => e.textContent), tl: q('ul.tl li').map((e) => ({ cls: e.className, t: e.querySelector('.t').textContent, x: e.querySelector('.x').textContent })), fold: (b.querySelector('summary') || {}).textContent, open: !!(b.querySelector('details') || {}).open }; });
        const marked = () => p.waitForFunction(() => rep && rep.marks && document.querySelector('#n-line svg'));   // 분석 자료(그때 있었던 일)까지 받았다
        return { p, ctx, core, net, t, cls, shot, errs, anim, gray, span, label, axis, until, tap, tip, board, marked, close: () => ctx.close() };
    }

    try {
        await check('정상: 초록 알약 · 몇 초 전 확인 · 큰 숫자 · 60분 선과 기준선 · 오늘 숫자 셋 — 움직인다', async () => {
            const w = await open(base());
            assert.equal(await w.t('pill'), '정상'); assert.ok((await w.cls()).includes('live')); assert.match(await w.t('checked'), /^2\d초 전 확인$/);
            assert.match(await w.t('n-num'), /^0\.0\d초$/); assert.equal(await w.t('n-label'), '방금 응답 시간'); assert.equal(await w.p.locator('#n-say').isHidden(), true);
            const svg = w.p.locator('#n-line svg');
            assert.equal(await svg.getAttribute('aria-label'), '최근 60분 응답 시간 — 확인 60번 · 느림 0번 · 장애 1번(답이 없던 확인 1번) · 가장 느린 값 0.90초');   // 20:20 의 「답 없음」이 60분 안에 있다 — 답이 없던 것은 「가장 느린 값」에 넣지 않고 따로 센다
            assert.deepEqual(await svg.locator('text').allTextContents(), ['장애 8초', '느림 3초']);
            assert.equal(await svg.locator('line.seg').count(), 57); assert.equal(await svg.locator('rect.gap').count(), 0); assert.equal(await svg.locator('circle.pulse').count(), 1);
            // 2026-12-20(사용자 「딱 한 시점 … 점으로」): 한 번만 나빴던 확인(20:20 답 없음)은 앞뒤와 잇지 않고 빨간 세로줄 + 점 하나 — 앞뒤 정상 점은 흐린 점선으로 건너 잇는다
            assert.equal(await svg.locator('line.seg[stroke="#ff6b6b"]').count(), 0); assert.equal(await svg.locator('circle.one[fill="#ff6b6b"]').count(), 1);
            assert.equal(await svg.locator('line.one').count(), 1); assert.equal(await svg.locator('line.skip').count(), 1); assert.equal(await svg.locator('rect.band').count(), 0);
            assert.equal(await w.anim('#pill i'), 'breathe'); assert.equal(await w.anim('.spark .pulse'), 'pulse'); assert.equal(await w.gray(), false);   // 살아 있을 때만 움직이고 숫자가 밝다
            assert.equal(await w.t('t-bad'), '2분'); assert.equal(await w.t('t-bad2'), '장애 2분'); assert.equal(await w.t('t-okp'), '99.0%'); assert.equal(await w.t('t-okn'), '191번 확인');
            assert.equal(await w.t('t-boot'), '9분'); assert.equal(await w.t('t-boot2'), '20:52부터');
            assert.match(await w.t('t-miss'), /^⚠오늘 17시간은 확인하지 못했습니다/);   // 0시~17:50 은 감시 전 — 「정상 99%」가 하루 내내 본 것처럼 읽히지 않게
            assert.deepEqual(w.errs, []); await w.shot('normal'); await w.close();
        });
        await check('지켜보는 중: 경고 전인데 방금 값이 나쁘면 「몇 분째 · 몇 분 더 이어지면 경고」와 칸 막대', async () => {
            const w = await open(base([SLOW, SLOW, SLOW]));
            assert.equal(await w.t('pill'), '지켜보는 중'); assert.equal(await w.t('n-num'), '4.2초'); assert.equal(await w.t('n-say'), '느림 3분째 · 2분 더 이어지면 경고를 보냅니다');
            assert.equal(await w.p.locator('#n-steps i').count(), 5); assert.equal(await w.p.locator('#n-steps i.on').count(), 3);
            assert.equal(await w.p.locator('#askrow').isHidden(), true); await w.shot('watch'); await w.close();
            const d = await open(base([DOWN, DOWN]));
            assert.equal(await d.t('n-num'), '응답 없음'); assert.equal(await d.t('n-label'), '방금 확인'); assert.equal(await d.t('n-say'), '장애 2분째 · 1분 더 이어지면 경고를 보냅니다'); await d.shot('watchdown'); await d.close();
            const m = await open(base([SLOW, SLOW, DOWN]));                                                           // 느림과 장애가 섞였으면 「장애 3분째」라고 하지 않는다
            assert.equal(await m.t('n-say'), '느림·장애 3분째 · 2분 더 이어지면 경고를 보냅니다'); await m.close();
            const g0 = upped(); L.scaled(g0, 'down', { ok: true }, T - MIN, cfg, 'user'); L.step(g0, SLOW, T, cfg);   // 내린 직후의 느림 — 세지 않는 까닭을 적는다
            const g = await open(g0);
            assert.equal(await g.t('pill'), '지켜보는 중'); assert.match(await g.t('n-say'), /^등급을 바꾼 직후라 몇 분 동안은 느려도 세지 않습니다/); assert.equal(await g.p.locator('#n-steps').isHidden(), true); await g.close();
        });
        await check('경고: 빨간 알약에 몇 분째 · 자동으로 올리는 때는 조건과 함께 · [올리기][그냥 두기]와 1시간 요금 → [그냥 두기]를 누르면 문장이 바뀐다', async () => {
            const w = await open(base([SLOW, SLOW, SLOW, SLOW, SLOW, SLOW, SLOW]));   // 20:59 에 경고(5번째) → 21:04 부터 자동
            assert.equal(await w.t('pill'), '경고 · 느림 7분째'); assert.ok((await w.cls()).includes('bad'));
            assert.equal(await w.t('n-say'), '답이 없고 계속 나쁘면 약 3분 뒤 자동으로 올립니다.');
            assert.equal(await w.p.locator('#askrow').isVisible(), true); assert.equal(await w.t('n-cost'), '올리면 1시간 약 90원(어림) · 서버가 한 번 다시 시작합니다');   // 2026-12-16 고른 기능 다-3 — 경고 알림 본문과 같은 말(원화 어림)
            await w.shot('alerted');
            await w.p.locator('#ignore').click(); await w.p.waitForFunction(() => /등급을 바꾸지 않고 둡니다/.test(document.getElementById('n-say').textContent));
            assert.match(await w.t('n-say'), /^지금은 등급을 바꾸지 않고 둡니다\. 약 30분 뒤에도 나쁘면 다시 묻습니다\(그동안 자동으로 올리지 않습니다\)\.$/);
            assert.equal(await w.p.locator('#ignore').isDisabled(), true); assert.equal(await w.t('pill'), '경고 · 느림 7분째'); await w.shot('ignored'); await w.close();
        });
        await check('전용 CPU 사용 중: 파란 알약에 몇 분째 · 이번 요금 · [내리기] — 언제 내리는지는 바로 아래 카드(연속 정상 N분 / 10분)가 말하고 맨 위 카드는 남은 시간을 어림해 적지 않는다', async () => {
            const w = await open(upped());
            assert.equal(await w.t('pill'), '전용 CPU 사용 중 · 22분째'); assert.ok((await w.cls()).includes('up'));
            assert.equal(await w.p.locator('#n-say').isHidden(), true);
            assert.equal(await w.p.locator('#movecard').isVisible(), true); assert.match(await w.t('movecard'), /연속 정상 \d+분 \/ 10분/);
            assert.match(await w.t('current'), /^이번 전환 추가 요금 약 0\.02달러/); assert.equal(await w.p.locator('#downrow').isVisible(), true); await w.shot('up'); await w.close();
        });
        await check('★확인 멈춤(감시자가 3분 넘게 쉼): 움직임이 멈추고 「방금」이라고 하지 않는다 — 어느 탭에서나 보이는 경고 줄도 뜬다', async () => {
            const w = await open(base(), { late: 7 * MIN });
            const c = await w.cls(); assert.equal(await w.t('pill'), '확인 멈춤'); assert.ok(c.includes('off') && !c.includes('live'), c.join(' '));
            assert.equal(await w.t('checked'), '마지막 확인 12/15 21:01'); assert.equal(await w.t('n-label'), '마지막 값 · 21:01');
            assert.equal(await w.t('n-say'), '감시자가 7분째 서버를 확인하지 못하고 있습니다. 아래 숫자는 그때까지의 것입니다.'); assert.equal(await w.p.locator('#stale').isVisible(), true);
            assert.equal(await w.anim('.spark .pulse'), 'none'); assert.equal(await w.gray(), true); await w.shot('stale'); await w.close();
            const u = await open(upped(), { late: 7 * MIN });   // 전용 CPU 를 쓰는 중에 멈추면 요금과 [내리기]가 남아야 한다
            assert.match(await u.t('n-say'), /전용 CPU는 올라가 있는 그대로이고 요금도 계속 나갑니다\.$/); assert.equal(await u.p.locator('#downrow').isVisible(), true); await u.close();
        });
        await check('★연결 안 됨(이 휴대폰이 감시자에 못 닿음): 움직임이 멈추고 「지금 상태를 알 수 없습니다」 — 다시 닿으면 돌아온다', async () => {
            const w = await open(base());
            assert.ok((await w.cls()).includes('live'));
            w.net.down = true; await w.p.evaluate(() => refresh());
            const c = await w.cls(); assert.equal(await w.t('pill'), '연결 안 됨'); assert.ok(c.includes('off') && !c.includes('live'), c.join(' '));
            assert.match(await w.t('n-say'), /^지금 상태를 알 수 없습니다\. 아래는 \d\d:\d\d 에 받은 내용입니다\.$/); assert.equal(await w.t('n-label'), '마지막 값 · 21:01');
            assert.equal(await w.p.locator('#net').isVisible(), true); assert.equal(await w.anim('.spark .pulse'), 'none'); assert.equal(await w.gray(), true); await w.shot('net');
            w.net.down = false; await w.p.evaluate(() => refresh());
            assert.equal(await w.t('pill'), '정상'); assert.ok((await w.cls()).includes('live')); assert.equal(await w.p.locator('#net').isHidden(), true); await w.close();
        });
        await check('★새 값이 90초 넘게 없으면 받아 오기가 멀쩡해도 움직임이 멈춘다 — 「몇 초 전」은 60초에서 0으로 돌아가지 않는다', async () => {
            const w = await open(base(), { late: 70000 });   // 마지막 확인이 70초 전인 채로 연다(감시자가 다음 확인을 건너뛰고 있다)
            assert.ok((await w.cls()).includes('live')); assert.match(await w.t('checked'), /^1분 1\d초 전 확인$/); assert.equal(await w.t('n-label'), '방금 응답 시간');
            await w.p.waitForFunction(() => !document.getElementById('top').classList.contains('live'), null, { timeout: 40000 });
            assert.match(await w.t('checked'), /^1분 3\d초 전 확인$/); assert.equal(await w.t('n-label'), '마지막 값 · 21:01'); assert.equal(await w.t('pill'), '정상');   // 알약은 감시자가 말한 그대로, 대신 멈춘다
            assert.equal(await w.anim('#pill i'), 'none'); assert.equal(await w.anim('.spark .pulse'), 'none');
            assert.equal(await w.p.locator('#ring').getAttribute('stroke-dashoffset'), '50.3'); await w.close();   // 고리는 빈 채로 둔다
        });
        await check('아직 한 번도 확인 못 함: 숫자 대신 글 · 오늘 숫자는 0 이 아니라 「-」', async () => {
            const w = await open(L.initialState());
            assert.equal(await w.t('pill'), '아직 확인 전'); assert.equal(await w.p.locator('#n-num').isHidden(), true); assert.equal(await w.t('n-label'), '감시자가 아직 한 번도 확인하지 않았습니다');
            assert.equal(await w.t('t-bad'), '-'); assert.equal(await w.t('t-okp'), '-'); assert.equal(await w.t('t-boot'), '-'); assert.equal(await w.t('t-boot2'), '모름');
            assert.deepEqual(await w.p.locator('#n-line svg text').allTextContents(), ['확인 못 함', '장애 8초', '느림 3초']);
            assert.equal(await w.p.locator('#n-line svg').getAttribute('aria-label'), '최근 60분에 확인한 값이 없습니다');
            assert.ok(!(await w.cls()).includes('live')); await w.shot('never'); await w.close();
        });
        await check('60분 선: 확인이 2분 30초 넘게 비면 선을 잇지 않고, 5분 넘게 빈 곳은 앞이든 가운데든 회색 띠로 칠한다(넓으면 「확인 못 함」)', async () => {
            const s = base(); s.mins = s.mins.filter((m) => m[0] > T - 20 * MIN && !(m[0] > T - 12 * MIN && m[0] <= T - 6 * MIN));   // 20분 전부터만 있고, 그 안에 6분이 비었다
            const w = await open(s), svg = w.p.locator('#n-line svg');
            assert.equal(await svg.locator('line.seg').count(), 12);                                                  // 8개 + 6개 값 = 7 + 5 구간(빈 6분은 잇지 않는다)
            assert.equal(await svg.locator('rect.gap').count(), 2); assert.deepEqual(await svg.locator('text').allTextContents(), ['확인 못 함', '장애 8초', '느림 3초']);   // 앞 41분(글과 함께) · 가운데 7분(띠만)
            assert.match(await svg.getAttribute('aria-label'), / · 확인하지 못한 시간 약 48분$/);
            await w.shot('gap'); await w.close();
            const b = base(); b.mins = b.mins.map((m) => [m[0], -1]);                                                   // 60분 내내 답이 없었으면 초록 구간이 하나도 없다
            const r = await open(b); assert.equal(await r.p.locator('#n-line line.seg[stroke="#3fd0a4"]').count(), 0); assert.equal(await r.p.locator('#n-line line.seg[stroke="#ff6b6b"]').count(), 59); await r.close();
        });
        await check('★검토: 받기가 끝나지 않고 걸려 있으면(실패도 성공도 아님) 초록 「정상」을 그대로 두지 않는다 — 「다시 받는 중」, 20초 뒤에는 「연결 안 됨」', async () => {
            const w = await open(base());
            w.net.hang = true; await w.p.evaluate(() => { gotMs -= 10 * 60000; });                                    // 휴대폰이 10분 자다 깼고, 새로 받는 요청은 답이 없다
            await w.p.waitForFunction(() => document.getElementById('pill').textContent === '다시 받는 중');
            const c = await w.cls(); assert.ok(c.includes('off') && !c.includes('live'), c.join(' ')); assert.equal(await w.gray(), true);
            assert.match(await w.t('n-say'), /^새 값을 받는 중입니다\. 아래는 \d\d:\d\d 에 받은 내용입니다\.$/); assert.equal(await w.t('n-label'), '마지막 값 · 21:01');
            // 읽는 요청에는 시간 제한이 걸려 있다(20초를 기다리지 않게 시험에서는 0.3초로 줄인다) — 그만둔 까닭이 영어 오류가 아니라 우리말로 보인다
            await w.p.evaluate(() => { AbortSignal.timeout = () => { const a = new AbortController(); setTimeout(() => a.abort(new DOMException('t', 'TimeoutError')), 300); return a.signal; }; return refresh(); });
            assert.equal(await w.t('pill'), '연결 안 됨'); assert.match(await w.t('net'), /^⚠감시자에서 새로 받지 못했습니다\(20초 안에 답이 없음\)\./);
            w.net.hang = false; await w.p.evaluate(() => refresh());
            assert.equal(await w.t('pill'), '정상'); assert.ok((await w.cls()).includes('live')); await w.close();
        });
        await check('★검토: 휴대폰 시계가 뒤로 가도 「-279초 전 확인」이 되지 않는다', async () => {
            const w = await open(base());
            await w.p.evaluate(() => { gotMs += 5 * 60000; }); await w.p.waitForTimeout(1200);
            assert.match(await w.t('checked'), /^2\d초 전 확인$/); await w.close();
        });
        await check('★검토: 분석 자료만 못 받았을 때 방금 받은 홈의 상태를 「연결 안 됨」으로 만들지 않는다', async () => {
            const w = await open(base());
            w.net.noReport = true; assert.equal(await w.p.evaluate(() => refresh(true)), true);
            assert.equal(await w.t('pill'), '정상'); assert.ok((await w.cls()).includes('live'));
            assert.match(await w.t('net'), /^⚠분석 · 브리핑 · 기록 자료를 새로 받지 못했습니다\(.+\)\. 홈의 상태는 \d\d:\d\d 에 받은 것입니다\.$/); assert.equal(await w.p.locator('#net').isVisible(), true);
            w.net.noReport = false; await w.p.evaluate(() => refresh(true)); assert.equal(await w.p.locator('#net').isHidden(), true); await w.close();
        });
        await check('★검토: 맨 위 카드를 그리다 오류가 나도 [올리기]·[그냥 두기] 단추는 뜬다', async () => {
            const w = await open(base([SLOW, SLOW, SLOW, SLOW, SLOW, SLOW, SLOW]));
            await w.p.evaluate(() => { document.getElementById('askrow').hidden = true; state.mins = null; renderState(); });   // 그림에 쓸 값이 깨져 왔다
            assert.equal(await w.p.locator('#askrow').isVisible(), true); assert.equal(await w.p.locator('#approve').isEnabled(), true);
            assert.match(await w.t('n-say'), /^이 카드를 그리지 못했습니다\(.+\)\. 아래 단추와 다른 탭은 그대로 쓸 수 있습니다\.$/); assert.ok((await w.cls()).includes('off')); await w.close();
        });
        await check('★검토: 처음부터 못 받으면 「받는 중」으로 남지 않고 「연결 안 됨」이라고 적는다(처음 알약은 초록이 아니다)', async () => {
            const w = await open(base(), { down: true });
            await w.p.waitForFunction(() => document.getElementById('pill').textContent === '연결 안 됨');
            assert.equal(await w.p.locator('#pill').getAttribute('class'), 'pill warn'); assert.equal(await w.t('n-label'), '감시자에서 아직 받지 못했습니다'); await w.close();
            const html = fs.readFileSync(path.join(WD, 'public', 'index.html'), 'utf8'); assert.ok(html.includes('<span class="pill wait" id="pill">받는 중</span>'));
        });
        await check('★검토: 좁은 화면(320)에서도 알약 · 「몇 초 전」 · 숫자 칸이 낱말 가운데서 꺾이지 않고 옆으로 넘치지 않는다 · 「움직임 줄이기」면 멈춘다', async () => {
            const s = upped(); s.upAt -= 112 * MIN;                                                                    // 알약이 긴 경우: 「전용 CPU 사용 중 · 2시간 1N분째」
            const w = await open(s, { width: 320, late: 92000 });
            assert.match(await w.t('pill'), /^전용 CPU 사용 중 · 2시간 1\d분째$/); assert.match(await w.t('checked'), /^1분 3\d초 전 확인$/);
            const h = (sel) => w.p.evaluate((q) => [...document.querySelectorAll(q)].map((e) => Math.round(e.getBoundingClientRect().height)), sel);
            assert.ok((await h('#pill'))[0] < 30, '알약 두 줄'); assert.ok((await h('.ago'))[0] < 30, '몇 초 전 두 줄'); assert.ok((await h('.stats .v')).every((x) => x < 30), '숫자 칸 두 줄');
            assert.ok(await w.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '옆으로 넘침'); await w.shot('narrow'); await w.close();
            const r = await open(base(), { reducedMotion: 'reduce' });
            assert.ok((await r.cls()).includes('live')); assert.equal(await r.anim('#pill i'), 'none'); assert.equal(await r.anim('.spark .pulse'), 'none'); await r.close();
        });
        await check('알림 받는 휴대폰이 0대면 홈의 안내 카드가 그대로 뜬다', async () => {
            const w = await open(base(), { devices: 0 });
            assert.equal(await w.p.locator('#nodevice').isVisible(), true); await w.close();
        });
        // ── 홈 그래프 기간 고르기(사용자 2026-12-16 07:50 카드 「60분·6시간·24시간·7일 넣기」 · 07:55 「7일 단위보다 작으면 분 단위로」 — DESIGN.md 「홈 그래프 — 기간 고르기」) ──
        await check('기간 단추: 열 때는 60분 · 6시간을 누르면 1분 값을 한 번 받아 그린다 · 새 값을 받아도 고른 기간 그대로(이어 받기는 마지막 시간 칸만) · 다시 열면 60분', async () => {
            const w = await open(base(), { mins: seq() });
            assert.deepEqual(await w.p.locator('#n-span button').evaluateAll((b) => b.map((x) => x.textContent + x.getAttribute('aria-pressed'))), ['60분true', '6시간false', '24시간false', '7일false']);
            assert.deepEqual(await w.axis(), ['20:10', '20:20', '20:30', '20:40', '20:50', '21:00']); assert.equal(await w.t('n-note'), '1분에 한 번 잰 값 · 두 손가락으로 벌리면 크게 봅니다'); assert.deepEqual(w.net.mins, []);   // 2026-12-20: 눈금은 실제 시각 · 60분도 벌려서 본다   // 60분만 볼 때는 1분 값을 따로 묻지 않는다
            await w.span('6시간'); await w.until(/^최근 6시간 응답 시간 — 확인 191번/);
            // 감시를 17:51 에 시작한 상태다: 그 앞 2시간 50분은 「확인 못 함」 띠다. 17시대의 한 시간 점은 두지 않는다 — 그 점은 17:51 뒤의 값만으로 된 것이라
            // 경계 앞에 찍으면 1분 값을 한 번 더 그린 셈이다(2026-12-16 그래프 말풍선 — 1분 값이 시작되는 시간은 한 시간 점으로 두지 않는다. 전에는 「약 2시간 29분」)
            assert.equal(await w.label(), '최근 6시간 응답 시간 — 확인 191번 · 느림 0번 · 장애 2번(답이 없던 확인 2번) · 가장 느린 값 0.90초 · 확인하지 못한 시간 약 2시간 50분 · 17:51 이전은 한 시간에 한 점');
            assert.deepEqual(await w.axis(), ['16:00', '17:00', '18:00', '19:00', '20:00', '21:00']); assert.equal(await w.p.locator('#n-line circle.pulse').count(), 1);
            assert.equal(await w.t('n-note'), '17:51 이전은 1분 값이 아직 없어 한 시간에 한 점입니다 · 두 손가락으로 벌리면 크게 봅니다');
            assert.equal(w.net.mins.length, 1); assert.match(w.net.mins[0], /^\?from=\d{13}$/); await w.shot('span-6h');
            await w.p.evaluate(() => refresh());                                                                      // 새 확인이 없으면 다시 묻지 않는다
            assert.equal(await w.p.locator('#n-span button[aria-pressed=true]').textContent(), '6시간'); assert.match(await w.label(), /^최근 6시간/); assert.equal(w.net.mins.length, 1);
            await w.core.tick(); await w.p.evaluate(() => refresh()); await w.until(/확인 192번 · 느림 0번 · 장애 3번/);   // 감시자가 한 번 더 확인(시험에서는 바깥 통신이 없어 「답 없음」) → 그 시간 칸만 이어 받는다
            assert.deepEqual(w.net.mins.slice(1), ['?from=' + Math.floor(T / 3600000) * 3600000]);
            await w.p.reload(); await w.p.waitForFunction(() => document.querySelector('#n-line svg'));                 // 고른 기간은 기억하지 않는다 — 열 때는 늘 60분
            assert.equal(await w.p.locator('#n-span button[aria-pressed=true]').textContent(), '60분'); assert.match(await w.label(), /^최근 60분 응답 시간/); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('24시간: 1분 값 1,440개로 그린다 · ★1분 값이 아직 안 쌓인 앞쪽은 한 시간 점으로 메우고 그렇게 적는다(빈 그림이 「확인 못 함」으로 보이지 않는다)', async () => {
            const [s, list] = long(), w = await open(s, { mins: list });
            await w.span('24시간'); await w.until(/^최근 24시간 응답 시간 — 확인 1440번/);
            assert.equal(await w.label(), '최근 24시간 응답 시간 — 확인 1440번 · 느림 1번 · 장애 1번(답이 없던 확인 1번) · 가장 느린 값 4.2초');
            assert.equal(await w.p.locator('#n-line rect.gap').count(), 0); assert.equal(await w.p.locator('#n-line line.seg').count(), 1435); assert.equal(await w.p.locator('#n-line circle.one').count(), 2);   // 한 번만 나빴던 두 확인(03:30 느림 · 12시 답 없음)은 세로줄 + 점 — 앞뒤 선 4개 대신 점선 2개
            assert.deepEqual(await w.axis(), ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00']);
            assert.equal(await w.t('n-note'), '1분에 한 번 잰 값 · 두 손가락으로 벌리면 크게 봅니다'); assert.deepEqual(w.errs, []); await w.shot('span-24h'); await w.close();
            const r = await open(s, { mins: list.slice(-180) });                                                        // 이 기능이 올라간 지 3시간 된 때: 1분 값은 18:02 부터만 있다
            await r.span('24시간'); await r.until(/확인 180번/);
            assert.equal(await r.label(), '최근 24시간 응답 시간 — 확인 180번 · 느림 0번 · 장애 0번 · 가장 느린 값 4.2초 · 18:02 이전은 한 시간에 한 점');   // 03:30 의 4.2초는 한 시간 점으로 남아 있다
            assert.equal(await r.p.locator('#n-line rect.gap').count(), 0); assert.equal(await r.p.locator('#n-line line.seg').count(), 20 + 179);   // 한 시간 점 21개(어제 21시 ~ 오늘 17시) + 1분 값 180개 — 둘은 잇지 않는다(2026-12-16 그래프 말풍선: 이으면 경계에 장애 같은 세로줄이 생긴다).
            // 1분 값이 시작되는 18시는 한 시간 점으로 두지 않는다(그 시간의 가장 나쁜 값에 18:02 뒤의 값이 섞여 경계 앞에 한 번 더 솟는다). 전에는 22개 + 180개를 한 줄로(22 + 179)
            assert.equal(await r.p.locator('#n-line line.seg.hr').count(), 20); assert.equal(await r.p.locator('#n-line line.edge').count(), 1);   // 한 시간 쪽은 흐린 점선 · 경계는 흐린 세로 점선 하나
            assert.deepEqual(await r.p.locator('#n-line svg text').allTextContents(), ['장애 8초', '느림 3초', '1시간 단위']);   // 경계 오른쪽은 자리가 좁아(18:02 ~ 지금) 「1분 단위」를 적지 않는다
            assert.equal(await r.p.locator('#n-line line.seg[stroke="#f2b84b"]').count(), 2); assert.equal(await r.p.locator('#n-line line.seg[stroke="#ff6b6b"]').count(), 2);   // 03시(느림) · 12시(답 없음)의 한 시간 점 앞뒤
            assert.equal(await r.t('n-note'), '18:02 이전은 1분 값이 아직 없어 한 시간에 한 점입니다 · 두 손가락으로 벌리면 크게 봅니다'); await r.shot('span-24h-mixed'); await r.close();
        });
        await check('7일: 한 시간에 한 점(그 시간의 가장 나쁜 값) — 잰 적 없는 시간은 회색 띠 「확인 못 함」이고, 1분 값은 묻지 않는다', async () => {
            const [s, list] = long(), w = await open(s, { mins: list });
            await w.span('7일'); await w.until(/^최근 7일/);
            assert.equal(await w.label(), '최근 7일 응답 시간(한 시간에 한 점 — 그 시간의 가장 나쁜 값) — 잰 시간 27칸 · 느림이 있던 시간 1칸 · 장애가 있던 시간 1칸(답이 없던 확인이 있던 시간 1칸) · 가장 느린 값 4.2초 · 확인하지 못한 시간 약 5일');
            assert.deepEqual(await w.p.locator('#n-line svg text').allTextContents(), ['확인 못 함', '장애 8초', '느림 3초']); assert.equal(await w.p.locator('#n-line rect.gap').count(), 1);
            assert.equal(await w.p.locator('#n-line line.seg').count(), 26); assert.deepEqual(await w.axis(), ['7일 전', '3일 반 전', '지금']);
            assert.equal(await w.t('n-note'), '한 시간에 한 점 · 그 시간의 가장 나쁜 값 · 두 손가락으로 벌리면 크게 봅니다'); assert.deepEqual(w.net.mins, []); await w.shot('span-7d'); await w.close();
        });
        await check('★1분 값을 받지 못하면 한 시간 점으로 그리고 그렇게 적는다 — 다음에 받으면 1분 값으로 바뀐다', async () => {
            const [s, list] = long(), w = await open(s, { mins: list }); w.net.noMins = true;
            await w.span('6시간'); await w.p.waitForFunction(() => /받지 못해/.test(document.getElementById('n-note').textContent));
            assert.equal(await w.t('n-note'), '1분 값을 받지 못해 한 시간에 한 점으로 그렸습니다 · 두 손가락으로 벌리면 크게 봅니다');
            assert.match(await w.label(), /^최근 6시간 응답 시간 — 확인 0번 · 느림 0번 · 장애 0번 · 가장 느린 값 0\.\d\d초 · \d\d:\d\d 이전은 한 시간에 한 점$/); assert.equal(await w.p.locator('#n-line line.seg').count(), 6);   // 한 시간 점 7개
            w.net.noMins = false; await w.p.evaluate(() => refresh()); await w.until(/확인 360번/);
            assert.equal(await w.t('n-note'), '1분에 한 번 잰 값 · 두 손가락으로 벌리면 크게 봅니다'); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('벌려서 크게 보기: 두 손가락으로 벌리면 그 구간만 크게(눈금이 시각으로, 숨 쉬는 끝점 없음) · 한 손가락으로 옮기기 · [전체 보기] · 60분도 벌린다(2026-12-20)', async () => {
            const [s, list] = long(), w = await open(s, { mins: list, touch: true }), cdp = await w.ctx.newCDPSession(w.p);
            const box = await w.p.locator('#n-line').boundingBox(), cx = box.x + box.width * (4 + 131) / 320, cy = box.y + box.height / 2;   // 그림에서 값이 그려지는 범위의 한가운데
            const touch = (type, xs) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: xs.map((x, id) => ({ x, y: cy, id })) });
            const pinch = async (from, to) => { await touch('touchStart', [cx - from, cx + from]); for (let i = 1; i <= 4; i++) await touch('touchMove', [cx - from - (to - from) * i / 4, cx + from + (to - from) * i / 4]); await touch('touchEnd', []); };
            // 60분도 벌려서 본다(2026-12-20 사용자 「확대를 하여도 밑에 세분화된 시간이 나오는 게 아니고」) — 가운데 30분, 눈금은 5분마다 실제 시각
            await pinch(30, 60); await w.p.waitForFunction(() => /크게 보는 중/.test(document.getElementById('n-note').textContent));
            assert.deepEqual(await w.axis(), ['20:20', '20:25', '20:30', '20:35', '20:40', '20:45']); assert.match(await w.t('n-note'), /^크게 보는 중 · 20:\d\d~20:\d\d전체 보기$/); await w.shot('span-60-zoom'); await w.p.evaluate(() => scrollTo(0, 0));   // 사진을 찍느라 내려간 화면을 되돌린다(손가락 자리 box 는 맨 위 기준)
            await w.p.locator('#n-note button').click(); assert.deepEqual(await w.axis(), ['20:10', '20:20', '20:30', '20:40', '20:50', '21:00']);
            await w.span('24시간'); await w.until(/확인 1440번/);
            await pinch(30, 60); await w.p.waitForFunction(() => /크게 보는 중/.test(document.getElementById('n-note').textContent));   // 가운데를 두 배로 벌림 → 가운데 12시간
            assert.deepEqual(await w.axis(), ['04:00', '06:00', '08:00', '10:00', '12:00', '14:00']); assert.match(await w.label(), /^03:01 ~ 15:01 응답 시간 — 확인 720번 · 느림 1번 · 장애 1번/);
            assert.equal(await w.p.locator('#n-line circle.pulse').count(), 0); assert.equal(await w.p.locator('#n-note button').textContent(), '전체 보기'); await w.shot('span-zoom'); await w.p.evaluate(() => scrollTo(0, 0));
            await touch('touchStart', [cx]); for (let i = 1; i <= 4; i++) await touch('touchMove', [cx + i * 0.25 * box.width * 131 / 320]); await touch('touchEnd', []);   // 한 손가락으로 오른쪽으로 끌면 그림이 따라와 6시간 이전이 보인다(지도처럼)
            await w.p.waitForFunction(() => document.querySelector('#n-axis span').textContent !== '04:00');
            assert.deepEqual(await w.axis(), ['22:00', '00:00', '02:00', '04:00', '06:00', '08:00']);
            await pinch(60, 20);             await w.p.waitForFunction(() => document.getElementById('n-note').textContent === '1분에 한 번 잰 값 · 두 손가락으로 벌리면 크게 봅니다');   // 전체 길이까지 오므리면 전체 보기로
            await pinch(20, 60); await w.p.waitForFunction(() => /크게 보는 중/.test(document.getElementById('n-note').textContent));
            await w.p.locator('#n-note button').click();
            assert.deepEqual(await w.axis(), ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00']); assert.equal(await w.p.locator('#n-line circle.pulse').count(), 1); assert.equal(w.net.mins.length, 1);   // 크게 보는 것은 받아 둔 값을 다시 그릴 뿐이다
            assert.ok(await w.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '옆으로 넘침'); assert.deepEqual(w.errs, []); await w.close();
        });
        // ── 그래프 말풍선 — 그때 있었던 일(2026-12-16 사용자 「해당시간 또는 점을 누르면 어떤 부하가있었는지, 서버배포가있었는지 등이 말풍선처럼」 — DESIGN.md 「그래프 말풍선 — 그때 있었던 일」) ──
        /** 20:52 에 새 버전으로 다시 시작한 상태(그 앞 20:48~20:51 느림 4번) — base() 와 같은 191번 확인. */
        function deployed() {
            const s = L.initialState(), n = 191; s.daily = L.kst(T).day;
            for (let i = 0; i < n; i++) { const at = T - (n - 1 - i) * MIN, back = n - 1 - i, b = at >= Date.parse(B); L.step(s, { ok: true, ms: back >= 10 && back <= 13 ? 4200 : back === 9 ? 2400 : 40, started: b ? B : A, build: b ? 'v2' : 'v1' }, at, cfg); }
            return s;
        }
        const SRV = { at: T - 60000, hours: { [L.kst(T - 10 * MIN).hourKey]: { v: 420, r: 12400, q: 14, m: 60 } }, pushes: [{ at: T - 15 * MIN, title: '풍랑경보 발효', count: 760, missed: 3 }] };
        await check('★말풍선: 60분 — 배포로 다시 시작한 점을 누르면 그때 값 · 다시 시작 까닭 · 앞의 느림 · 그 시간 전체의 접속·요청·보낸 알림(서버 값이라고 밝힌다) / 그래프 위 작은 표시 / 새로 받아도 남고 ×·밖을 누르면 닫힌다', async () => {
            const w = await open(deployed(), { srv: SRV }); await w.marked();
            assert.equal(await w.p.locator('#n-line rect.mk-deploy').count(), 1); assert.equal(await w.p.locator('#n-line line.mk-line').count(), 1); assert.equal(await w.p.locator('#n-line circle.mk-push').count(), 1);
            assert.equal(await w.t('n-keys'), '■새 버전 배포●서버가 보낸 알림 · 누르면 그때 있었던 일'); assert.equal(await w.p.locator('#n-tip').isHidden(), true);
            await w.tap(T - 9 * MIN);                                                                                  // 20:52 — 배포로 다시 시작한 것을 본 확인
            assert.equal(await w.p.locator('#n-tip').isVisible(), true);
            assert.equal(await w.tip(), '20:52:00 · 응답 2.4초 · 정상\n20:48~20:51 응답이 나빴음 — 4분(느림 4분 · 장애 0분), 가장 느린 값 4.2초\n20:52 서버 다시 시작 — 새 버전 배포 · 그 앞 10분에 느림·장애 4분\n20시대 전체(서버가 알려 준 값) — 접속 420번 · 요청 12,400건 · 3초 넘게 걸린 요청 14건 · 보낸 알림 1번 — 20:46 「풍랑경보 발효」 760명에게 보냄(못 받은 기기 3)');
            assert.equal(await w.p.locator('#n-line circle.cur').count(), 1); await w.shot('tip-deploy');
            await w.p.evaluate(() => refresh(true)); assert.match(await w.tip(), /^20:52:00 · 응답 2\.4초/);           // 15초마다 새로 받아도 같은 점의 말풍선이 남는다
            const box = await w.p.locator('#n-tip').boundingBox(), card = await w.p.locator('#top').boundingBox();
            assert.ok(box.x >= card.x && box.x + box.width <= card.x + card.width + 1, '말풍선이 카드 밖으로 나감'); assert.ok(await w.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '옆으로 넘침');
            await w.p.locator('#n-tip button').click(); assert.equal(await w.p.locator('#n-tip').isHidden(), true); assert.equal(await w.p.locator('#n-line .cur').count(), 0);
            await w.tap(T - 9 * MIN); assert.equal(await w.p.locator('#n-tip').isVisible(), true);
            await w.p.locator('#t-okp').click(); assert.equal(await w.p.locator('#n-tip').isHidden(), true);              // 그래프 밖을 누르면 닫힌다
            await w.tap(T - 30 * MIN);                                                                                 // 아무 일도 없던 때 — 무엇을 찾아봤는지 적고 「없습니다」
            assert.match(await w.tip(), /^20:31:00 · 응답 0\.04초 · 정상\n이 근처에 감시자가 기록한 일\(다시 시작 · 경고 · 등급 변경 · 감시 쉼 · 나쁜 구간\)은 없습니다\.\n20시대 전체/);
            await w.p.locator('#n-tip li').first().click(); assert.equal(await w.p.locator('#n-tip').isVisible(), true);   // 2026-12-20: 판은 그래프 아래에 붙어 기간 단추를 덮지 않는다 — 판 안을 눌러도 닫히지 않는다(× 로 닫는다)
            await w.tap(T - 30 * MIN); await w.p.evaluate(() => pickSpan(1)); assert.equal(await w.p.locator('#n-tip').isHidden(), true); assert.deepEqual(w.errs, []); await w.close();   // 기간을 바꾸면 닫힌다
        });
        await check('★말풍선: 0 과 모름을 섞지 않는다 — 분석 자료를 못 받으면 「아직 받지 못했습니다」 · 서버 값을 받은 적이 없으면 「아직 받은 적이 없습니다」 · 손가락으로 눌러도 뜬다', async () => {
            const w = await open(deployed(), { touch: true }); w.net.noReport = true; await w.p.evaluate(() => { rep = null; return refresh(true); });
            await w.tap(T - 9 * MIN, { finger: true });
            assert.equal(await w.tip(), '20:52:00 · 응답 2.4초 · 정상\n그때 있었던 일은 아직 받지 못했습니다(분석 자료를 받는 중이거나 받지 못함).');
            assert.equal(await w.p.locator('#n-line .mk').count(), 0); assert.equal(await w.p.locator('#n-keys').isHidden(), true);   // 받지 못했으면 표시도 없다(「아무 일 없음」처럼 보이는 것은 말풍선이 바로잡는다)
            w.net.noReport = false; await w.p.evaluate(() => refresh(true));
            assert.match(await w.tip(), /서버 다시 시작 — 새 버전 배포 · 그 앞 10분에 느림·장애 4분\n20시대 전체\(서버가 알려 준 값\) — 접속·요청은 서버에서 아직 받은 적이 없습니다$/); assert.deepEqual(w.errs, []); await w.close();
        });
        // ── 느림 시점 — 한 번은 점, 이어지면 띠, 누르면 그래프 아래 판에 「같은 때 → 문제 → 결과」(2026-12-19 사용자 「딱 한 시점 … 점으로 … 연속적으로 이어진 문제라면 … 다른 방식으로 … 원인 … 문제점 그래서 발생한 결과」 · 12-20 시안 보고 「좋아 진행」 — DESIGN.md 「느림 시점 — 점·띠·판」) ──
        /** 20:31 에 한 번 느림(3.5초) · 20:48~20:51 에 4번 연달아 느림(4.2초) — 그 밖은 정상. 191번 확인. */
        function slowish() {
            const s = L.initialState(), n = 191; s.daily = L.kst(T).day;
            for (let i = 0; i < n; i++) { const at = T - (n - 1 - i) * MIN, back = n - 1 - i; L.step(s, ok(back >= 10 && back <= 13 ? 4200 : back === 30 ? 3500 : 40, at), at, cfg); }
            return s;
        }
        // 서버가 알려 준 값: 20:45 · 20:46 · 20:47 에 알림 세 번, 20:55 에 한 번 더(느림이 끝난 뒤) · 1분 값은 20:10 부터(평소 1분에 100건, 20:45~20:51 400건)
        const SRV3 = { at: T - 60000, hours: { [L.kst(T - 10 * MIN).hourKey]: { v: 420, r: 12400, q: 14, m: 60 } }, pushes: [45, 46, 47, 55].map((m, i) => ({ at: T - (61 - m) * MIN, title: '풍랑경보 발효', count: [760, 812, 655, 300][i], missed: 0 })) };
        const smRows = () => {
            const rows = {};
            for (let m = 10; m <= 59; m++) rows[`${L.kst(T).day}T20:${String(m).padStart(2, '0')}`] = m >= 45 && m <= 51 ? { req: 400, slow: m === 49 ? 3 : 1, err: 0, cut: 0, lagMax: m === 49 ? 1200 : 20, top: { f: 'POST /api/push-custom', ms: m === 49 ? 5600 : 3100 } } : { req: 100, slow: 0, err: 0, cut: 0, lagMax: 20, top: null };
            const h = TR.minuteRows({ minutes: { from: T - 51 * MIN, rows } }, T);
            return Object.fromEntries(Object.entries(h).map(([k, v]) => ['sm:' + k, v]));
        };
        await check('★느림 시점: 한 번 나쁜 확인은 세로줄 + 점(앞뒤와 잇지 않음) · 연달아 나쁘면 띠와 「HH:MM~HH:MM · N번 연속」 · 눈금은 10분마다 실제 시각', async () => {
            const w = await open(slowish(), { srv: SRV3, store: smRows() }); await w.marked();
            assert.equal(await w.p.locator('#n-line circle.one').count(), 1); assert.equal(await w.p.locator('#n-line line.one').count(), 1); assert.equal(await w.p.locator('#n-line line.skip').count(), 1);
            assert.equal(await w.p.locator('#n-line rect.band').count(), 1); assert.deepEqual(await w.p.locator('#n-line text.band-label').allTextContents(), ['20:48~20:51 · 4번 연속']);
            assert.deepEqual(await w.axis(), ['20:10', '20:20', '20:30', '20:40', '20:50', '21:00']); assert.deepEqual(w.errs, []); await w.shot('slow-marks'); await w.close();
        });
        await check('★느림 시점: 한 번 나쁜 점을 누르면 초까지 · 「이 한 번만 느렸습니다 — 앞·뒤는 정상」 · 같은 때/문제/결과 · 원인이라고 정하지 않는다는 한 줄', async () => {
            const w = await open(slowish(), { srv: SRV3, store: smRows() }); await w.marked();
            await w.tap(T - 30 * MIN); await w.p.waitForFunction(() => !/받는 중/.test(document.getElementById('n-tip').textContent));
            const b = await w.board();
            assert.equal(b.head, '20:31:00 · 응답 3.5초 · 느림'); assert.equal(b.sub[0], '이 한 번만 느렸습니다 — 앞(20:30:00)·뒤(20:32:00)는 정상. 감시자는 1분에 한 번 재므로 그 사이 1분은 모릅니다.');
            assert.deepEqual(b.sum, ['같은 때', '앞 30분에 알림·배포·다시 시작 없음', '문제', '응답 3.5초(한 번) · 서버 안쪽(느린 요청·실패·밀림)은 눈에 띄는 것 없음', '결과', '20:32:00 정상으로 돌아옴(1분 만에) · 전용 CPU 올림·다시 시작 없이']);
            assert.equal(b.sub[1], '같은 때 있었던 일을 시간 순서로 놓은 것입니다. 원인이라고 정해 말하는 것은 아닙니다.');
            // 그 뒤(14~16분 뒤)의 알림은 흐리게 「N분 뒤」 — 원인처럼 읽히지 않게(사용자 사진의 17:34 느림 + 17:56 알림)
            assert.deepEqual(b.tl.map((x) => x.cls + '|' + x.t), ['|20:02', 'me|20:31:00', '|20:32:00', 'after|20:45:00', 'after|20:46:00', 'after|20:47:00']);
            assert.equal(b.tl[3].x, '알림 「풍랑경보 발효」 760명이 느림보다 14분 뒤'); assert.equal(b.fold, '20시 한 시간 전체 값 보기'); assert.equal(b.open, false);
            assert.equal(w.net.smin.length, 1); assert.deepEqual(w.errs, []); await w.shot('slow-one'); await w.close();
        });
        await check('★느림 시점: 띠를 누르면 「HH:MM ~ HH:MM · N번 연속 나쁨」 · 앞의 알림 1·2·3차와 서버 1분 값 · 정상으로 돌아온 때 · 그 뒤의 알림은 흐리게 「N분 뒤」 · 한 시간 전체 값은 접혀 있다', async () => {
            const w = await open(slowish(), { srv: SRV3, store: smRows() }); await w.marked();
            await w.tap(T - 11.5 * MIN); await w.p.waitForFunction(() => !/받는 중/.test(document.getElementById('n-tip').textContent));
            const b = await w.board();
            assert.equal(b.head, '20:48 ~ 20:51 · 4번 연속 나쁨'); assert.equal(b.sub[0], '느림 4번 · 가장 느린 값 4.2초(20:48)');
            assert.deepEqual(b.sum, ['같은 때', '20:45~20:47 알림 3번(1차 760명 · 2차 812명 · 3차 655명) · 요청이 늘어남 — 1분에 최대 400건(앞 평균 100건)',
                '문제', '4분 넘게 이어짐 · 서버: 요청 1분에 최대 400건(앞 평균 100건) · 3초 넘은 요청 9건 · 가장 오래 걸린 POST /api/push-custom 5.6초 · 밀림 최대 1.2초',
                '결과', '20:52:00 정상으로 돌아옴(4분 만에) · 서버 다시 시작']);
            assert.deepEqual(b.tl.map((x) => x.cls + '|' + x.t + '|' + x.x), ['|20:18|~20:47 정상 29번 · 나쁨 1번', '|20:45:00|알림 1차 「풍랑경보 발효」 760명',
                '|20:45|서버: ~20:51 요청 1분에 최대 400건(앞 평균 100건) · 3초 넘은 요청 9건 · 가장 오래 걸린 POST /api/push-custom 5.6초 · 밀림 최대 1.2초서버 값 · 1분 단위',
                '|20:46:00|알림 2차 「풍랑경보 발효」 812명', '|20:47:00|알림 3차 「풍랑경보 발효」 655명', 'me|20:48:00|느려짐 시작 — 응답 4.2초', 'me|20:51:00|마지막 나쁜 값 — 응답 4.2초',
                '|20:52:00|서버 다시 시작 — 같은 버전 그대로 다시 뜸(새 버전을 올린 것이 아님)', '|20:52:00|정상으로 돌아옴 0.04초', 'after|20:55:00|알림 「풍랑경보 발효」 300명이 느림보다 4분 뒤']);
            assert.equal(b.open, false); await w.p.locator('#n-tip summary').click(); await w.p.evaluate(() => refresh(true));   // 펼친 것은 15초마다 다시 그려도 그대로
            assert.equal((await w.board()).open, true); assert.match(await w.tip(), /20시대 전체\(서버가 알려 준 값\) — 접속 420번 · 요청 12,400건 · 3초 넘게 걸린 요청 14건 · 보낸 알림 4번/);
            await w.tap(T - 30 * MIN); assert.equal((await w.board()).head, '20:31:00 · 응답 3.5초 · 느림'); assert.equal((await w.board()).open, false);   // 다른 점을 누르면 그 점의 판 · 접힌 채로
            assert.deepEqual(w.errs, []); await w.shot('slow-run'); await w.close();
        });
        await check('★말풍선: 7일 — 한 시간을 누르면 「…시대 · 가장 나쁜 값(1시간 단위)」과 그 시간의 일 · 회색 띠를 누르면 「확인 못 함 — 0 이 아닙니다」', async () => {
            const [s, list] = long(), w = await open(s, { mins: list, srv: SRV }); await w.marked();
            await w.span('7일'); await w.until(/^최근 7일/);
            const h03 = Date.UTC(2026, 11, 14, 18, 30);                                                                  // 12/15 03시대 — 4.2초 느림이 한 번 있던 시간
            await w.tap(h03); assert.match(await w.tip(), /^03시대 · 가장 나쁜 값 4\.2초\n1시간 단위 — 이 시간 전체에서 가장 나빴던 확인입니다\n/);
            await w.shot('tip-7d');
            await w.tap(T - 4 * 24 * 60 * MIN);                                                                          // 4일 전 — 감시 전이라 값이 없다
            assert.match(await w.tip(), /^12\/8 21:01~12\/14 \d\d:\d\d · 확인 못 함\n이 사이에는 잰 값이 없습니다\(감시가 쉬었거나 감시를 시작하기 전\)\. 0 이 아닙니다\.\n/); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★경계: 6시간 — 1분 값이 시작되는 곳은 흐린 세로 점선과 「1시간 단위 | 1분 단위」, 한 시간 점은 흐린 점선이고 1분 값과 잇지 않는다(장애 같은 세로줄이 없다) · 감시가 쉰 곳은 회색 띠로 따로', async () => {
            const [s, list] = long(), w = await open(s, { mins: list.filter((m) => m[0] >= T - 4 * 60 * MIN - 30 * MIN) }); await w.marked();   // 1분 값은 16:31 부터만
            await w.span('6시간'); await w.until(/16:31 이전은 한 시간에 한 점/);
            assert.equal(await w.p.locator('#n-line line.edge').count(), 1); assert.deepEqual(await w.p.locator('#n-line svg text').allTextContents(), ['장애 8초', '느림 3초', '1시간 단위', '1분 단위']);
            assert.equal(await w.p.locator('#n-line line.seg').count(), 270); assert.equal(await w.p.locator('#n-line rect.gap').count(), 0);   // 한 시간 점은 15시대 하나(점으로만) — 16시는 1분 값이 시작되는 시간이라 두지 않는다. 1분 값 271개 = 270 구간 · 띠는 없다
            const segs = await w.p.locator('#n-line line.seg').evaluateAll((l) => l.map((e) => [Number(e.getAttribute('x1')), Number(e.getAttribute('x2')), e.classList.contains('hr')]));
            const edge = Number(await w.p.locator('#n-line line.edge').getAttribute('x1'));
            assert.ok(segs.every(([a, b, hr]) => (hr ? b <= edge : a >= edge - 0.1)), '경계를 가로지르는 선이 있다'); await w.shot('edge-6h'); await w.close();
            const r = L.initialState(); r.daily = L.kst(T).day;                                                          // 감시가 40분 쉰 상태 — 회색 띠(확인 못 함)는 경계 표시와 다르다
            const rl = []; for (let i = 0; i < 120; i++) { if (i >= 50 && i < 90) continue; const at = T - (119 - i) * MIN; L.step(r, ok(40, at), at, cfg); rl.push([at, 40]); }
            const g = await open(r, { mins: rl }); await g.marked(); assert.equal(await g.p.locator('#n-line rect.gap').count(), 1);   // 60분: 쉰 40분 가운데 30분이 띠 하나(기록된 「감시 쉼」과 겹치면 띠를 하나 더 칠하지 않는다)
            await g.span('6시간'); await g.until(/확인 80번/);
            assert.equal(await g.p.locator('#n-line line.edge').count(), 0); assert.equal(await g.p.locator('#n-line rect.gap').count(), 2);   // 앞(감시 전)과 가운데(쉼)
            await g.tap(T - 50 * MIN); assert.match(await g.tip(), /· 확인 못 함\n이 사이에는 잰 값이 없습니다.+\n\d\d:\d\d~\d\d:\d\d 감시가 쉼 — 그 사이 서버를 확인하지 못함$/); await g.shot('tip-rest'); assert.deepEqual(g.errs, []); await g.close();
        });
        // ───────── 3단계 — 분석 · 브리핑 · 기록 · 말풍선의 서버 값(갈래 G). 자료는 갈래 E 가 만든다 — 여기서는 계약 꼴(stage3 BRIEF)의 가짜 /api/report · /api/state 로 띄운다 ─────────
        const DAY0 = '2026-12-15', hk = (h) => `${DAY0}T${String(h).padStart(2, '0')}`, G = { width: 390, scale: 2 };
        /** 하루치 서버 값(0~21시) — 평소: 끊긴 요청이 3시간마다 1 · 서버 밀림 0.04초 · 메모리 600MB · CPU 20%. bad = 그 시간만 바꿀 값들 · skip = 빼 버릴 시간(모름) */
        const hoursOf = (bad = {}, skip = []) => Object.fromEntries(Array.from({ length: 22 }, (_, h) => h).filter((h) => !skip.includes(h))
            .map((h) => [hk(h), { err: 0, cut: h % 3 ? 0 : 1, top: [], lagP99: 20, lagMax: 40, rssMb: 600, heapMb: 200, cpuBusy: 20, cpuSteal: 0, ...(bad[h] || {}) }]));
        /** 그 시간들의 화면 오류 칸 — 감시자는 화면 오류 목록을 받은 시간에 0건 칸을 채운다(traffic.mjs hourRows · 검토 M4). 칸이 없는 시간은 모름 */
        const scrOf = (hours, more = {}) => ({ ...Object.fromEntries(Object.keys(hours).map((k) => [k, { n: 0, over: 0, phones: 0, topVer: null, top: [] }])), ...more });
        const SRVG = { at: T - 60000, hours: { [hk(20)]: { v: 420, r: 12400, q: 14, m: 60 }, [hk(13)]: { v: 124, r: 4588, q: 257, m: 60 } }, pushes: [{ at: T - 15 * MIN, title: '풍랑경보 발효', count: 760, missed: 3 }] };
        const withPush = (j, more = {}) => { j.days[0].traffic.pushes = j.days[0].traffic.pushes.map((x) => ({ ...x, title: '풍랑경보 발효', count: 760, ...more })); return j; };
        const tab = async (w, name) => { await w.marked(); await w.p.evaluate((n) => { go(n); document.querySelector('nav').style.position = 'static'; }, name); await w.p.waitForFunction((n) => !document.getElementById('s-' + n).hidden, name); };   // 그림에서 아래 탭이 화면 가운데를 덮지 않게 제자리에 둔다(누르는 일은 없다)
        const texts = (w, sel) => w.p.locator(sel).allTextContents();
        await check('★3단계 분석 평소: 서버 값 세 가지는 맨 아래 한 줄 「모두 정상 · HH:MM에 받은 값」 · 숫자 칸 없음 · 누르면 펼치고 다시 누르면 접는다 · 보낸 알림 카드에 누른 휴대폰 수', async () => {
            const w = await open(base(), { ...G, srv: SRVG, patch: { '/api/report': (j) => withPush({ ...j, srvHours: hoursOf(), screen: scrOf(hoursOf(), { [hk(9)]: { n: 2, over: 0, phones: 1, topVer: '2.4.1', top: [{ m: 'TypeError: x (app.js:12)', n: 2 }] } }) }, { opened: 312, openedAnon: 2 }) } });
            await tab(w, 'analysis');
            assert.equal(await w.t('a-srv'), '요청 문제 · 화면 오류 · 서버 속 사정 ›모두 정상 · 21:00에 받은 값');
            assert.equal(await w.p.locator('#a-body button.tile').count(), 0); assert.equal(await w.p.locator('#a-body .bars.stk').count(), 0);   // 평소에는 숫자 칸도 시간 줄도 없다
            assert.match((await texts(w, '#a-body .card')).find((x) => x.startsWith('앱 사용자에게 보낸 알림')), /^앱 사용자에게 보낸 알림1건가장 많이 받은 알림 · 20:46 풍랑경보 발효760명에게 보냄 · 그 가운데 312대가 누름1건 — 누르면 펼쳐집니다20:46 알림 「풍랑경보 발효」 760명에게 보냄\(못 받은 기기 3\).* · 누른 휴대폰 312대 · 기기 표시 없이 2번$/);
            await w.shot('G-01-analysis-normal', '#s-analysis');
            await w.p.locator('#a-srv').click();                                                                      // 펼치기 — 세 칸과 같은 시간 줄 둘(요청 문제 · 서버 밀림)
            assert.deepEqual(await texts(w, '#a-body button.tile'), ['요청 문제 ›8건0시에 1건', '화면 오류 ›2건9시에 2건', '서버 속 사정 ›0.04초서버 밀림 · 0시']);
            assert.equal(await w.p.locator('#a-body .bars.stk').count(), 2); assert.equal(await w.p.locator('#a-body .bars.stk .bar.fut').count(), 4);   // 22·23시는 아직 오지 않은 빈칸
            assert.equal(await w.p.locator('#a-body .bars.stk .bar.unk').count(), 0);
            await w.p.locator('#a-srv').click(); assert.equal(await w.p.locator('#a-body button.tile').count(), 0); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★3단계 분석 나쁜 날: 맨 위 숫자 세 칸(요청 문제 빨강 · 서버 속 사정 노랑) · 응답 그래프 아래 같은 시간 줄 · 못 받은 시간은 빗금(모름) · 느렸던 기능 · 칸을 누르면 자세히, ‹ 로 돌아옴', async () => {
            const bad = { 13: { err: 96, cut: 118, lagMax: 1800, rssMb: 1843, cpuBusy: 97, top: [{ f: 'GET /api/tide/:n', n: 142, max: 56000 }, { f: 'GET /api/warn', n: 61, max: 41000 }, { f: 'GET /', n: 23, max: 18000 }] }, 12: { top: [{ f: 'GET /api/tide/:n', n: 4, max: 3500 }] } };
            const w = await open(base(), { ...G, srv: SRVG, patch: { '/api/report': (j) => ({ ...j, srvHours: hoursOf(bad, [16, 17]), screen: scrOf(hoursOf(bad, [16, 17]), { [hk(13)]: { n: 12, over: 0, phones: 5, topVer: '2.4.1', top: [{ m: 'TypeError: map (chart.js:40)', n: 7 }, { m: 'ReferenceError: x (app.js:9)', n: 5 }] } }) }) } });
            await tab(w, 'analysis');
            assert.equal(await w.p.locator('#a-srv').count(), 0);                                                     // 이상이 있는 날은 한 줄로 접지 않는다
            assert.deepEqual(await texts(w, '#a-body button.tile'), ['요청 문제 ›222건16~17시는 모름', '화면 오류 ›12건16~17시는 모름', '서버 속 사정 ›1.8초서버 밀림 · 13시']);   // 일부 시간을 못 받은 값은 그 시간을 「모름」으로 밝힌다
            assert.deepEqual(await w.p.locator('#a-body button.tile .v').evaluateAll((l) => l.map((e) => e.className)), ['v bad', 'v warn', 'v warn']);
            assert.deepEqual(await texts(w, '#a-body .rowk'), ['요청 문제실패그만둠 · 다시 시작 20:52', '화면 오류휴대폰이 알려 온 오류', '서버 밀림 — 서버가 할 일을 미룬 시간(그 시간의 가장 큰 값)']);
            assert.equal(await w.p.locator('#a-body .bars.stk .bar.unk').count(), 6);                                // 16·17시 — 세 줄 모두 빗금(0 이 아님)
            await w.p.locator('#a-body .bars.stk').first().locator('.bar').nth(13).click();
            assert.equal(await w.p.locator('#a-body .card .sub').filter({ hasText: /^13시대: 요청 문제/ }).textContent(), '13시대: 요청 문제 214건 — 실패(500번대) 96 · 그만둠(다 받기 전에 끊김) 118');
            assert.match((await texts(w, '#a-body .card')).find((x) => x.startsWith('느렸던 기능 3가지')), /^느렸던 기능 3가지전체 보기1\. GET \/api\/tide\/:n146건2\. GET \/api\/warn61건3\. GET \/23건/);
            await w.shot('G-02-analysis-bad', '#s-analysis');
            await w.p.locator('#a-body button.tile[data-v="req"]').click();
            assert.match(await w.p.locator('#a-body h2').first().textContent(), /^요청 — 오늘 /); assert.deepEqual((await texts(w, '#a-body .tile .v')).slice(0, 2), ['96건', '126건']);
            assert.match(await w.p.locator('#a-body .rank').textContent(), /^1\. GET \/api\/tide\/:n146건가장 느림 56\.0초/); await w.shot('G-03-analysis-req', '#s-analysis');
            await w.p.locator('#a-back').click(); await w.p.locator('#a-body button.tile[data-v="err"]').click();
            assert.deepEqual(await texts(w, '#a-body .tile .v'), ['12건', '5대', '2.4.1']); assert.match(await w.p.locator('#a-body .rank').textContent(), /^1\. TypeError: map \(chart\.js:40\)7건/); await w.shot('G-04-analysis-err', '#s-analysis');
            await w.p.locator('#a-back').click(); await w.p.locator('#a-body button.tile[data-v="inside"]').click();
            assert.deepEqual(await texts(w, '#a-body .tile .v'), ['1.8초', '1.8GB', '97%']); assert.equal(await w.p.locator('#a-body .bars.stk').count(), 4);   // 서버 밀림 · 메모리 · CPU 바쁨 · 빼앗긴 시간(0 이어도 서버가 칸을 줬으면 줄 — 칸이 없으면 줄이 없다)
            await w.shot('G-05-analysis-inside', '#s-analysis');
            await w.p.locator('#a-back').click(); assert.equal(await w.p.locator('#a-body button.tile').count(), 3); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★검토 M4: 서버 값은 있는데 화면 오류 칸이 없는 시간(감시자가 화면 오류 목록을 못 받은 시간)은 0건이 아니라 모름', async () => {
            const scr = scrOf(hoursOf()); delete scr[hk(5)];
            const w = await open(base(), { ...G, srv: SRVG, patch: { '/api/report': (j) => ({ ...j, srvHours: hoursOf(), screen: { ...scr, [hk(9)]: { n: 2, over: 0, phones: 1, topVer: '2.4.1', top: [] } } }) } });
            await tab(w, 'analysis'); await w.p.locator('#a-srv').click().catch(() => {});
            assert.deepEqual((await texts(w, '#a-body button.tile')).filter((x) => x.startsWith('화면 오류')), ['화면 오류 ›2건5시는 모름']);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★3단계 분석 모름: 서버 값이 10분 넘게 안 들어오면 「HH:MM 뒤로 못 받고 있습니다」와 「모름 · HH:MM까지는 정상」(초록 「정상」 아님) / 감시자가 아직 이 값을 안 받으면 「모름」 · 누른 수도 「모름」', async () => {
            const w = await open(base(), { ...G, srv: SRVG, patch: { '/api/state': (j) => ({ ...j, checks: { srvAt: T - 40 * MIN, list: [] } }), '/api/report': (j) => withPush({ ...j, srvHours: hoursOf({}, [21]), screen: scrOf(hoursOf({}, [21])) }, { opened: null }) } });
            await tab(w, 'analysis');
            assert.equal(await w.p.locator('#a-body .gapnote b').textContent(), '⚠20:21 뒤로 서버 자료를 못 받고 있습니다');
            assert.equal(await w.t('a-srv'), '요청 문제 · 화면 오류 · 서버 속 사정 ›모름 · 20:21까지는 정상');
            assert.match((await texts(w, '#a-body .card')).find((x) => x.startsWith('앱 사용자에게 보낸 알림')), /760명에게 보냄 · 누른 휴대폰 수 모름.* · 누른 휴대폰 모름$/);
            await w.p.locator('#a-srv').click(); assert.equal(await w.p.locator('#a-body .bars.stk').first().locator('.bar').nth(21).getAttribute('class'), 'bar unk');   // 못 받은 21시는 빗금
            await w.shot('G-06-analysis-gap', '#s-analysis'); assert.deepEqual(w.errs, []); await w.close();
            // 옛 감시자 — srvHours · screen 칸이 없다(지금 감시자는 늘 싣으므로 칸을 지워 흉내 낸다)
            const o = await open(base(), { ...G, srv: SRVG, patch: { '/api/report': (j) => { const x = { ...j }; delete x.srvHours; delete x.screen; return x; } } });
            await tab(o, 'analysis');
            assert.equal(await o.t('a-srv'), '요청 문제 · 화면 오류 · 서버 속 사정 ›모름 · 감시자가 아직 이 값을 받지 않습니다');
            assert.match((await texts(o, '#a-body .card')).find((x) => x.startsWith('앱 사용자에게 보낸 알림')), /알림을 누른 휴대폰 수는 아직 받지 못합니다\(모름\)\.$/);
            await o.p.locator('#a-srv').click(); assert.deepEqual(await texts(o, '#a-body button.tile .v'), ['모름', '모름', '모름']); assert.deepEqual(o.errs, []); await o.close();
        });
        await check('★3단계 기록: 칩 전체 · 이상 · 경고 · 등급 · 설정 — 줄마다 종류와 ⚠/✓ · 같은 날 같은 줄은 「N번 · 때들」로 묶음 · 서버가 알려 준 「갑자기 꺼짐」은 그 근처 「다시 시작됨」 줄에 붙는다', async () => {
            const s = base(), at = (m) => T - m * MIN;
            for (const [m, x] of [[170, '서버가 다시 시작됨 — 새 버전 배포'], [120, '서버 응답 느림 — 경고 보냄 (5분째)'], [118, '전용 CPU 로 올림 (자동) — 5분 동안 답이 없어서'], [100, '서버가 다시 시작됨 — 새 버전 배포'], [90, '원래 등급으로 되돌림 (자동) — 전용 CPU 사용 28분, 추가 요금 약 40원(어림)'],
                [80, '알림 설정 바꿈 — 특보: 목록에만'], [70, '⚠알림 「감시 정상」을 받은 휴대폰이 없음 (등록 0대) — 관리자 앱에서 [알림 켜기]를 눌러 주세요'], [60, '감시가 30분 쉬었습니다(약 30분) — 그 사이 서버를 확인하지 못했습니다'],
                [43, '특보 자료가 새로 안 들어옴 — 20:18부터'], [20, '서버가 다시 시작됨'], [5, '특보 자료가 다시 들어옴 — 20:18~20:56 · 38분']]) L.note(s, at(m), x, cfg);
            const w = await open(s, { ...G, patch: { '/api/report': (j) => ({ ...j, boot: { at: at(21), last: 'sudden', lastStop: null, signal: null } }) } });
            await tab(w, 'log');
            const rows = () => w.p.locator('#l-body .lrow').evaluateAll((l) => l.map((e) => [e.className.replace('lrow', '').trim(), e.querySelector('.k') ? e.querySelector('.k').textContent : '', e.querySelector('b').textContent, e.querySelector('.d') ? e.querySelector('.d').textContent : '']));
            const all = await rows();
            assert.deepEqual(all.find((r) => r[1] === '배포'), ['', '배포', '서버가 다시 시작됨', '새 버전 배포 · 2번 · 18:11 · 19:21']);   // 같은 날 같은 줄 둘 → 한 줄
            await w.shot('G-07-log-all', '#s-log');
            await w.p.locator('#l-chips button[data-v="bad"]').click();
            assert.deepEqual(await rows(), [['ok', '특보', '✓특보 자료가 다시 들어옴', '20:18~20:56 · 38분'], ['bad', '갑자기 꺼짐', '⚠서버가 다시 시작됨 — 갑자기 꺼졌다 켜짐', '20:40에 다시 켜진 것을 확인(서버가 알려 줌)'], ['bad', '특보', '⚠특보 자료가 새로 안 들어옴', '20:18부터'],
                ['warn', '감시 쉼', '⚠감시가 30분 쉬었습니다(약 30분)', '그 사이 서버를 확인하지 못했습니다'], ['bad', '알림', '⚠알림 「감시 정상」을 받은 휴대폰이 없음 (등록 0대)', '관리자 앱에서 [알림 켜기]를 눌러 주세요']]);
            await w.shot('G-08-log-bad', '#s-log');
            await w.p.locator('#l-chips button[data-v="warn"]').click(); assert.deepEqual((await rows()).map((r) => r[2]), ['⚠서버 응답 느림']);
            await w.p.locator('#l-chips button[data-v="grade"]').click();
            assert.deepEqual((await rows()).filter((r) => /19:|18:/.test(r[3]) || /올림|되돌림/.test(r[2])).map((r) => [r[1], r[2]]), [['내림', '원래 등급으로 되돌림 (자동)'], ['배포', '서버가 다시 시작됨'], ['올림', '전용 CPU 로 올림 (자동)']]);
            await w.p.locator('#l-chips button[data-v="set"]').click(); assert.deepEqual((await rows()).map((r) => [r[1], r[2]]), [['설정', '알림 설정 바꿈']]);
            assert.deepEqual(w.errs, []); await w.close();
            const c = await open(base(), { ...G, patch: { '/api/report': (j) => ({ ...j, boot: { at: T - 3 * 60 * MIN, last: 'clean', lastStop: T - 3 * 60 * MIN - 20000, signal: 'SIGINT' } }) } });   // 근처에 감시자 줄이 없으면 따로 한 줄
            await tab(c, 'log'); await c.p.locator('#l-chips button[data-v="grade"]').click();
            assert.ok((await c.p.locator('#l-body .lrow').allTextContents()).includes('18:01서버가 다시 시작됨 — 정상으로 꺼졌다 켜짐다시 시작18:00에 꺼짐 (SIGINT)')); assert.deepEqual(c.errs, []); await c.close();
        });
        await check('★3단계 말풍선: 그 시간 칸에 서버 값이 있으면 「500번대 · 끊긴 요청 · 가장 느린 기능 · CPU 바쁨」 한 줄을 더한다(없는 구절은 빼고 · 0 은 0 으로)', async () => {
            const w = await open(deployed(), { ...G, srv: SRV, patch: { '/api/report': (j) => { j.marks.load = j.marks.load.map((x) => ({ ...x, err: 3, cut: 0, top: [{ f: 'GET /api/warn', n: 9, max: 3400 }, { f: 'GET /api/tide/:n', n: 3, max: 5210 }], lagMax: 80, cpuBusy: 92 })); return j; } } });
            await w.marked(); await w.tap(T - 9 * MIN);
            assert.match(await w.tip(), /\n20시대 전체\(서버가 알려 준 값\) — 접속 420번 · 요청 12,400건 · 3초 넘게 걸린 요청 14건 · 보낸 알림 1번 — .+\n500번대 3 · 끊긴 요청 0 · 가장 느린 기능 GET \/api\/tide\/:n 5\.2초 · CPU 바쁨 92%$/);   // 서버 밀림 0.08초는 노랑 기준(0.5초) 아래라 뺀다
            await w.shot('G-09-tip-server', 'body');   // 말풍선이 홈 칸 위로 넘쳐 떠 있어 화면 전체를 찍는다 assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★3단계 브리핑: 오늘 카드에 이상이 있을 때만 줄(살펴볼 것 · 처리할 것 · 못 나간 특보 알림 · 감시 쉼) · 서버 값이 낡으면 「나갔는지 모름」 · 한 주에 옛 버전 앱 한 줄(없으면 「자료 없음」) · 보낸 알림은 줄마다 표시 하나', async () => {
            const s = base(); L.note(s, T - 5 * MIN, '시험 알림을 보냄 (등록 1대)', cfg);
            const st = (j) => ({ ...j, looks: [{ level: 'red', text: '등급을 바꿀 수 없음 · Fly 열쇠 문제', sub: '' }, { level: 'yellow', text: '저장 공간 84%', sub: '' }], todo: { inquiry: 2, decide: 1, bulletin: 0, report: 0, legal: 0, at: T - 5 * MIN } });
            const roll = (known) => ({ at: T - (known ? 2 : 40) * MIN, known, sending: [], pending: { n: 2, oldest: T - 25 * MIN }, dropped: null, maint: { on: false, since: null, blockedN: 0, lastBlocked: null }, interrupted: [] });
            const notices = [{ id: 'a', title: '감시 정상', body: '어제: 하루 내내 정상', at: T - 60 * MIN }, { id: 'b', title: '문의', body: '홍길동: 특보가 안 떠요', at: T - 30 * MIN, srv: 1, only: 1 }, { id: 'c', title: '느려졌습니다', body: '…', at: T - 20 * MIN, miss: 1 }, { id: 'd', title: '풀렸습니다', body: '…', at: T - 10 * MIN, quiet: 1 }];
            const w = await open(s, { ...G, store: { notices }, patch: { '/api/state': st, '/api/report': (j) => ({ ...j, roll: roll(true), apps: { latest: '2.4.1', total: 812, old: 41, unknown: 15, at: T } }) } });
            await tab(w, 'brief');
            assert.deepEqual(await w.p.locator('#r-body .card').first().locator('.brow').allTextContents(), ['⚠살펴볼 것 2가지 · 등급을 바꿀 수 없음 · Fly 열쇠 문제 외 1', '◷처리할 것 3건 · 문의 답장 2 · 정하실 것 15분 전 값', '⚠못 나간 특보 알림 2건 · 20:36부터서버가 다시 보내는 중']);
            assert.deepEqual(await w.p.locator('#r-body .sent > div').allTextContents(), ['조용히12/15 20:51풀렸습니다…', '받은 휴대폰 없음12/15 20:41느려졌습니다…', '목록에만12/15 20:31문의 · 서버 알림홍길동: 특보가 안 떠요', '울림12/15 20:01감시 정상어제: 하루 내내 정상']);   // 줄마다 표시 하나
            await w.shot('G-10-brief-today', '#s-brief');
            await w.p.locator('#r-seg button[data-v="week"]').click();
            assert.equal(await w.p.locator('#r-body .brow').first().textContent(), '옛 버전 앱을 쓰는 휴대폰최근 7일에 앱을 연 812대 가운데 · 최신 2.4.1 · 버전 모름 15대41대 · 5%'); await w.shot('G-11-brief-week', '#s-brief'); assert.deepEqual(w.errs, []); await w.close();
            const o = await open(base(), { ...G, patch: { '/api/report': (j) => ({ ...j, roll: roll(false), apps: null }) } });
            await tab(o, 'brief'); assert.deepEqual(await o.p.locator('#r-body .card').first().locator('.brow').allTextContents(), ['?특보 알림이 나갔는지 모름 · 서버 값 20:21 뒤로 못 받음']);
            await o.p.locator('#r-seg button[data-v="week"]').click(); assert.equal(await o.p.locator('#r-body .brow').first().textContent(), '옛 버전 앱을 쓰는 휴대폰자료 없음'); assert.deepEqual(o.errs, []); await o.close();
        });
        await check('★8일 띠(사용자 2026-12-19): 브리핑 「매일」은 고른 하루만 한 장(날짜마다 쌓이지 않음) · 왼쪽 옛날 → 오른쪽 오늘 · 앞뒤 단추 · 고른 날은 분석 · 기록과 같이 쓴다 · #brief=날짜 로 그날이 열린다 · 기록은 고른 날 줄만', async () => {
            const [s] = long(); L.note(s, T - 24 * 60 * MIN, '서버가 다시 시작됨 — 새 버전 배포', cfg); L.note(s, T - 30 * MIN, '서버 응답 느림 — 경고 보냄 (5분째)', cfg);   // 기록 줄: 어제 21:01 하나 · 오늘 20:31 하나
            const w = await open(s, { ...G });
            await tab(w, 'brief');
            const cells = () => w.p.locator('#r-body .strip button').evaluateAll((l) => l.map((b) => [b.getAttribute('aria-label'), b.getAttribute('aria-pressed')]));
            assert.deepEqual((await cells()).map((c) => c[0].split(' · ')[0]), ['12/14 (월)', '12/15 (화)']);   // 옛날이 왼쪽, 오늘이 오른쪽 끝
            assert.equal(await w.p.locator('#r-body .strip button').first().evaluate((b) => getComputedStyle(b).gridColumnStart), '7');   // 이틀뿐이어도 오늘이 오른쪽 끝(8칸 자리)
            assert.deepEqual((await cells()).map((c) => c[1]), ['false', 'true']);   // 처음은 오늘
            const heads = () => w.p.locator('#r-body > .card > h2').allTextContents();
            assert.deepEqual(await heads(), ['오늘(12/15 (화)) 지금까지']);   // 하루 카드는 한 장뿐(예전에는 날짜마다 쌓였다)
            assert.equal(await w.p.locator('#r-body details.sentf:not([open])').count(), 1);   // 보낸 알림 목록은 접어서 맨 아래(접혀 있어도 줄은 그려 둔다 — 위 「★3단계 브리핑」이 줄을 본다)
            await w.p.locator('#r-body .strip button').first().click();
            assert.deepEqual(await heads(), ['12/14 (월) 하루 정리']);
            assert.deepEqual(await texts(w, '#r-body .steps button'), ['이보다 앞선 날 없음', '오늘 ›']);
            assert.equal(await w.p.locator('#r-body .steps button').first().isDisabled(), true);
            await w.shot('H-01-brief-strip-yesterday', '#s-brief');
            await tab(w, 'analysis');   // 고른 날은 분석 탭과 같이 쓴다
            assert.match(await w.p.locator('#a-days .strip button[aria-pressed="true"]').getAttribute('aria-label'), /^12\/14 \(월\)/);
            await tab(w, 'log');   // 기록도 고른 날(어제) 줄만
            assert.deepEqual(await texts(w, '#l-body .lrow b'), ['서버가 다시 시작됨']);
            assert.deepEqual(await texts(w, '#l-body .card > h2'), ['12월 14일']);
            await w.p.locator('#l-days .strip button').last().click();
            assert.ok((await texts(w, '#l-body .lrow b')).includes('⚠서버 응답 느림')); assert.deepEqual(await texts(w, '#l-body .card > h2'), ['12월 15일']);
            assert.deepEqual(w.errs, []); await w.close();
            const o = await open(s, { ...G });   // 9시 「감시 정상」 알림을 누르면 /#brief=어제 로 열린다
            await o.marked(); await o.p.evaluate(() => { location.hash = 'brief=2026-12-14'; });
            await o.p.waitForFunction(() => !document.getElementById('s-brief').hidden && location.hash === '#brief');
            assert.deepEqual(await o.p.locator('#r-body > .card > h2').allTextContents(), ['12/14 (월) 하루 정리']);
            assert.deepEqual(o.errs, []); await o.close();
        });
    } finally { await browser.close(); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
