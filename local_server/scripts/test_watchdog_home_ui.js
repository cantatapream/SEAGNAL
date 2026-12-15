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
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    const { Core } = await load('core.mjs'), L = await load('logic.mjs');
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

    const browser = await chromium.launch();
    /**
     * 화면 하나를 연다. late = 「감시자의 지금」이 마지막 확인보다 얼마나 뒤인가(ms) — 그 뒤로는 실제 시간만큼 흐른다.
     * @returns {{p: import('playwright').Page, net: {down: boolean}, close: Function, t: Function, cls: Function}}
     */
    async function open(state, { late = 20000, devices = 1, width = 360, down = false, reducedMotion = 'no-preference' } = {}) {
        const map = new Map([['state', state], ['subs', Array.from({ length: devices }, (_, i) => ({ endpoint: 'https://push.example/' + i }))]]);
        const t0 = Date.now(), net = { down, hang: false, noReport: false };   // down = 못 닿음 · hang = 요청이 끝나지 않음 · noReport = 분석 자료만 못 받음
        const core = new Core({ get: async (k) => (map.has(k) ? structuredClone(map.get(k)) : undefined), put: async (k, v) => { map.set(k, structuredClone(v)); } },
            { TARGET: 'https://app.example', FLY_APP: 'x', FLY_API_TOKEN: 't', WATCHDOG_PASSWORD: PW }, { fetch: async () => { throw new Error('바깥 통신 없음(시험)'); }, now: () => T + late + (Date.now() - t0) });
        const ctx = await browser.newContext({ viewport: { width, height: 780 }, serviceWorkers: 'block', reducedMotion }), p = await ctx.newPage();
        const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
        await p.route('**/*', async (route) => {
            const u = new URL(route.request().url());
            if (u.pathname.startsWith('/api/')) {
                if (net.hang) return;                                                    // 답도 실패도 하지 않는다(걸린 요청)
                if (net.down || (net.noReport && u.pathname === '/api/report')) return route.abort();
                const r = await core.handle(new Request('https://wd.test' + u.pathname, { method: route.request().method(), headers: route.request().headers(), body: route.request().postData() || undefined }));
                return route.fulfill({ status: r.status, contentType: 'application/json', body: await r.text() });
            }
            const f = path.join(WD, 'public', u.pathname === '/' ? 'index.html' : u.pathname);
            return fs.existsSync(f) ? route.fulfill({ path: f }) : route.fulfill({ status: 404, body: '' });
        });
        await p.addInitScript((pw) => localStorage.setItem('watchdog_key', pw), PW);
        await p.goto('https://wd.test/'); if (!down) await p.waitForFunction(() => document.querySelector('#n-line svg'));
        const t = (id) => p.locator('#' + id).textContent(), cls = async () => (await p.locator('#top').getAttribute('class')).split(' ');
        const anim = (sel) => p.evaluate((q) => getComputedStyle(document.querySelector(q)).animationName, sel);   // 'none' 이면 멈춰 있다
        const gray = () => p.evaluate(() => getComputedStyle(document.getElementById('n-num')).color === getComputedStyle(document.getElementById('n-label')).color);   // 큰 숫자가 회색(옆의 작은 글과 같은 색)인가
        const shot = async (name) => { if (process.env.WD_SHOT_DIR) await p.locator('#s-home').screenshot({ path: path.join(process.env.WD_SHOT_DIR, name + '.png') }); };
        return { p, net, t, cls, shot, errs, anim, gray, close: () => ctx.close() };
    }

    try {
        await check('정상: 초록 알약 · 몇 초 전 확인 · 큰 숫자 · 60분 선과 기준선 · 오늘 숫자 셋 — 움직인다', async () => {
            const w = await open(base());
            assert.equal(await w.t('pill'), '정상'); assert.ok((await w.cls()).includes('live')); assert.match(await w.t('checked'), /^2\d초 전 확인$/);
            assert.match(await w.t('n-num'), /^0\.0\d초$/); assert.equal(await w.t('n-label'), '방금 응답 시간'); assert.equal(await w.p.locator('#n-say').isHidden(), true);
            const svg = w.p.locator('#n-line svg');
            assert.equal(await svg.getAttribute('aria-label'), '최근 60분 응답 시간 — 확인 60번 · 느림 0번 · 장애 1번(답이 없던 확인 1번) · 가장 느린 값 0.90초');   // 20:20 의 「답 없음」이 60분 안에 있다 — 답이 없던 것은 「가장 느린 값」에 넣지 않고 따로 센다
            assert.deepEqual(await svg.locator('text').allTextContents(), ['장애 8초', '느림 3초']);
            assert.equal(await svg.locator('line.seg').count(), 59); assert.equal(await svg.locator('rect.gap').count(), 0); assert.equal(await svg.locator('circle.pulse').count(), 1);
            assert.equal(await svg.locator('line.seg[stroke="#ff6b6b"]').count(), 2);                                 // 답이 없던 확인의 앞뒤 구간은 빨갛다(그림 전체가 초록이 아니다)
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
            assert.equal(await w.p.locator('#askrow').isVisible(), true); assert.match(await w.t('n-cost'), /^올리면 1시간에 약 0\.06달러\(약 90원\) 추가\(어림\) · 서버가 한 번 다시 시작합니다$/);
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
    } finally { await browser.close(); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
