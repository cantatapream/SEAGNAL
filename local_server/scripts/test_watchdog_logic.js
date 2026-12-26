/**
 * 역할: 서버 바깥 감시자(watchdog/)의 판단을 시간만 넣어 가며 확인한다 — 언제 경고하고, 답이 없을 때 언제 자동으로 올리고,
 *       언제 되돌리고, 요금을 어떻게 세는지. 설계 문서(watchdog/DESIGN.md 「기다리는 동안 일어나는 일」 표)의 행과 1:1 이다.
 *       네트워크를 쓰지 않는다(Fly·푸시는 가짜 fetch). 시각은 고정값이라 언제 돌려도 결과가 같다.
 * [연계] watchdog/src/logic.mjs · report.mjs · probe.mjs · push.mjs · fly.mjs · scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 시험 스크립트 — node local_server/scripts/test_watchdog_logic.js
 */
'use strict';
const assert = require('assert'), path = require('path'), { pathToFileURL } = require('url');
const load = (f) => import(pathToFileURL(path.join(__dirname, '..', '..', 'watchdog', 'src', f)).href);
let pass = 0, fail = 0;
async function test(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + e.message); } }

(async () => {
    const L = await load('logic.mjs'), R = await load('report.mjs'), P = await load('probe.mjs'), W = await load('push.mjs'), F = await load('fly.mjs'), T = await load('traffic.mjs');
    const MIN = 60000, T0 = Date.UTC(2026, 11, 15, 4, 0);   // 2026-12-15 13:00 KST (고정)
    const OK = { ok: true, ms: 700 }, SLOW = { ok: true, ms: 4200 }, DOWN = { ok: false, ms: 20000 };
    // RESUME_MIN 을 끈다 — 아래 검사들은 시각을 몇 시간씩 건너뛰며 넣는데(편하려고), 그것이 「감시가 쉬었다 돌아옴」 알림으로 읽히지 않게.
    // 쉬었다 돌아옴은 맨 아래 「고른 기능 1단계」 검사들이 기본값(10분)으로 따로 본다(2026-12-16)
    const cfg = (o) => ({ ...L.DEFAULTS, RESUME_MIN: 1e9, ...o });
    /** 상태에 잰 값을 1분 간격으로 차례로 넣고, 나온 할 일을 전부 모은다. */
    const feed = (s, t, list, c = cfg()) => { const out = []; list.forEach((o, i) => out.push(...L.step(s, o, t + i * MIN, c))); return out; };
    const fresh = () => { const s = L.initialState(); s.daily = L.kst(T0).day; return s; };   // 「감시 정상」은 따로 본다
    /** 경고 상태까지 보낸다(장애 3번). */
    const alerted = (c = cfg()) => { const s = fresh(); feed(s, T0, [DOWN, DOWN, DOWN], c); return s; };
    /** 전용 CPU 로 올린 상태까지 보낸다(T0+3분에 올림). */
    const upped = (c = cfg()) => { const s = alerted(c); L.scaled(s, 'up', { ok: true, prevGuest: { cpu_kind: 'shared', cpus: 8, memory_mb: 2048 }, state: 'started' }, T0 + 3 * MIN, c, 'user'); return s; };

    await test('잰 값 나누기: 3초까지 정상 · 3초 넘으면 느림 · 8초 넘거나 답이 없으면 장애', () => {
        assert.equal(L.level({ ok: true, ms: 3000 }, cfg()), 'ok'); assert.equal(L.level({ ok: true, ms: 3001 }, cfg()), 'slow');
        assert.equal(L.level({ ok: true, ms: 8001 }, cfg()), 'down'); assert.equal(L.level({ ok: false, ms: 100 }, cfg()), 'down');
    });
    await test('한두 번 튀는 것은 알리지 않는다 (장애 2번 뒤 정상)', () => {
        const s = fresh(); assert.deepEqual(feed(s, T0, [DOWN, DOWN, OK, DOWN, DOWN, OK]), []); assert.equal(s.phase, 'normal');
    });
    await test('장애가 3번 이어지면 경고 1번 — 허가 버튼이 달리고 자동 전환 시각을 말한다', () => {
        const s = fresh(), a = feed(s, T0, [DOWN, DOWN, DOWN]);
        assert.equal(a.length, 1); assert.equal(a[0].title, '서버 응답 장애'); assert.equal(a[0].ask, true); assert.equal(s.phase, 'alerted');
        assert.match(a[0].body, /응답 없음/); assert.match(a[0].body, /13:07 에 자동으로 올립니다/);
    });
    await test('느림은 5번 이어져야 경고 (4번은 아님)', () => {
        const s = fresh(); assert.deepEqual(feed(s, T0, [SLOW, SLOW, SLOW, SLOW]), []);
        const a = L.step(s, SLOW, T0 + 4 * MIN, cfg()); assert.equal(a[0].title, '서버 응답 느림'); assert.match(a[0].body, /첫 화면 4\.2초/);
    });
    await test('느림과 장애가 섞여도 나쁜 상태가 5번 이어지면 경고', () => {
        const s = fresh(), a = feed(s, T0, [SLOW, DOWN, SLOW, DOWN, SLOW]); assert.equal(a.length, 1); assert.equal(s.phase, 'alerted');
    });
    await test('경고 뒤 5분 동안 답이 없고 계속 나쁘면 자동으로 올린다 (그 전에는 아무것도 하지 않는다)', () => {
        const s = alerted();   // 경고 시각 = T0+2분
        assert.deepEqual(feed(s, T0 + 3 * MIN, [DOWN, DOWN, DOWN, DOWN]), []);                       // 1~4분째
        assert.deepEqual(L.step(s, DOWN, T0 + 7 * MIN, cfg()), [{ t: 'scale', dir: 'up', by: 'auto' }]); // 5분째
    });
    await test('자동 전환을 끄면(never) 올리지 않고 5분마다 다시 알린다', () => {
        const c = cfg({ AUTO_MODE: 'never' }), s = alerted(c), a = feed(s, T0 + 3 * MIN, new Array(10).fill(DOWN), c);
        assert.equal(a.filter((x) => x.t === 'scale').length, 0); assert.equal(a.filter((x) => x.t === 'push' && x.ask).length, 2);
        assert.doesNotMatch(a[0].body, /자동으로 올립니다/);
    });
    await test('밤에만 자동(night): 낮 13시에는 안 올리고 23시에는 올린다', () => {
        const c = cfg({ AUTO_MODE: 'night' }), day = alerted(c);
        assert.equal(feed(day, T0 + 3 * MIN, new Array(8).fill(DOWN), c).filter((x) => x.t === 'scale').length, 0);
        const N0 = Date.UTC(2026, 11, 15, 14, 0), s = L.initialState(); s.daily = L.kst(N0).day;   // 23:00 KST
        const a = feed(s, N0, new Array(9).fill(DOWN), c); assert.equal(a.filter((x) => x.t === 'scale').length >= 1, true);
    });
    await test('경고 중 정상이 3번 이어지면 「저절로 풀림」 — 등급은 건드리지 않는다', () => {
        const s = alerted(), a = feed(s, T0 + 3 * MIN, [OK, OK, OK]);
        assert.equal(a.length, 1); assert.equal(a[0].title, '서버 응답 정상'); assert.equal(s.phase, 'normal'); assert.equal(a.some((x) => x.t === 'scale'), false);
    });
    await test('경고 중 정상 2번 뒤 다시 나빠지면 풀린 것으로 치지 않는다', () => {
        const s = alerted(); feed(s, T0 + 3 * MIN, [OK, OK, DOWN]); assert.equal(s.phase, 'alerted'); assert.equal(s.okCount, 0);
    });
    await test('「그냥 두기」: 자동으로 올리지 않고, 30분 뒤에도 나쁘면 다시 묻는다', () => {
        const s = alerted(); assert.match(L.command(s, 'ignore', T0 + 3 * MIN, cfg())[0].text, /그냥 두기/); assert.equal(s.phase, 'ignored');
        assert.deepEqual(feed(s, T0 + 4 * MIN, new Array(29).fill(DOWN)), []);
        const a = L.step(s, DOWN, T0 + 33 * MIN, cfg()); assert.equal(a[0].ask, true); assert.equal(s.phase, 'alerted');
    });
    await test('버튼: 경고가 없을 때 「그냥 두기」·올리지 않았을 때 「내리기」는 안내만 한다', () => {
        const s = fresh(); assert.equal(L.command(s, 'ignore', T0, cfg())[0].t, 'reply'); assert.equal(L.command(s, 'down', T0, cfg())[0].t, 'reply');
        assert.deepEqual(L.command(s, 'approve', T0, cfg()), [{ t: 'scale', dir: 'up', by: 'user' }]);   // 평소에도 손으로 올릴 수 있다
    });
    await test('알림창의 [올리기]는 경고가 살아 있을 때만 듣는다 — 풀린 뒤에 누르면 등급을 바꾸지 않는다', () => {
        const s = fresh(); assert.match(L.command(s, 'approve_alert', T0, cfg())[0].text, /이미 풀렸습니다/);
        assert.deepEqual(L.command(alerted(), 'approve_alert', T0 + 3 * MIN, cfg()), [{ t: 'scale', dir: 'up', by: 'user' }]);
        assert.match(L.command(upped(), 'approve_alert', T0 + 9 * MIN, cfg())[0].text, /이미 전용 CPU/);
    });
    await test('허가 받아 올리면: 전용 CPU 상태가 되고, 재시작 3분 동안의 느림은 세지 않는다', () => {
        const s = upped(); assert.equal(s.phase, 'up'); assert.equal(s.holdMin, 0); assert.equal(s.prevGuest.cpus, 8);   // 경고를 거쳐 처음 올린 것은 최소 유지가 없다
        assert.deepEqual(feed(s, T0 + 3 * MIN, [DOWN, DOWN, DOWN]), []);
    });
    await test('올린 뒤 5분째에 「풀렸나」를 한 번만 알린다 (정상 / 여전히 나쁨)', () => {
        const s = upped(), a = feed(s, T0 + 6 * MIN, [OK, OK, OK, OK]); assert.equal(a.length, 1); assert.equal(a[0].title, '올린 뒤 정상');
        const s2 = upped(), b = feed(s2, T0 + 6 * MIN, [DOWN, DOWN, DOWN]); assert.equal(b.length, 1); assert.equal(b[0].title, '올렸는데도 느림');
    });
    // ▼내리는 규칙 — 사용자 2026-12-16 00:00 「올린뒤 최소 1시간 유지보다는 안정화되었을때 다시 내리는 방안으로 할 수 있니? 안정화 시간은 10분으로 보고」
    await test('★경고를 거쳐 올린 것은 최소 유지 없이, 10분 연속 정상이면 내린다 (재시작 3분은 세지 않는다)', () => {
        assert.equal(L.DEFAULTS.STABLE_MIN, 10);
        const s = upped(), a = feed(s, T0 + 6 * MIN, new Array(10).fill(OK));   // 올린 것 T0+3, 재시작 쉼 T0+6 까지 → 정상을 세기 시작 T0+6 … T0+15 는 9분째
        assert.equal(a.some((x) => x.t === 'scale'), false);
        assert.deepEqual(L.step(s, OK, T0 + 16 * MIN, cfg()), [{ t: 'scale', dir: 'down', by: 'auto' }]);   // 10분 연속 정상
    });
    await test('★느림이 끼면 그때부터 10분을 다시 센다', () => {
        const s = upped(); feed(s, T0 + 6 * MIN, new Array(5).fill(OK));         // ~T0+10분
        feed(s, T0 + 11 * MIN, [SLOW]);                                          // 느림 한 번
        const a = feed(s, T0 + 12 * MIN, new Array(10).fill(OK));                // 정상 T0+12 ~ T0+21 (9분째)
        assert.equal(a.some((x) => x.t === 'scale'), false);
        assert.deepEqual(L.step(s, OK, T0 + 22 * MIN, cfg()), [{ t: 'scale', dir: 'down', by: 'auto' }]);
    });
    await test('내릴 때 사용 시간과 추가 요금을 계산하고 달 누계에 더한다 (134분 → 약 0.14달러)', () => {
        const s = upped(), a = L.scaled(s, 'down', { ok: true }, T0 + 137 * MIN, cfg(), 'auto');
        assert.match(a[0].body, /전용 CPU 사용 2시간 14분, 추가 요금 약 0\.14달러\(약 200원\)/); assert.match(a[0].body, /이번 달 누계 2시간 14분/);
        assert.equal(s.phase, 'normal'); assert.equal(Math.round(s.months['2026-12']), 134);
        assert.match(s.log[s.log.length - 1].text, /^12\/15 15:17 원래 등급으로 되돌림 \(자동\)/);
    });
    // 사용자 2026-12-16 00:02 카드 「그때만 1시간 유지」 — 내린 뒤 30분 안에 다시 나빠져 또 올린 경우에만 길게 유지한다
    await test('★되돌린 뒤 30분 안에 다시 나빠져 또 올리면 그때는 최소 1시간, 또 그러면 2시간 (30분이 지난 뒤면 최소 유지 없음)', () => {
        const again = (s, at) => { feed(s, at, [DOWN, DOWN, DOWN]); assert.equal(s.phase, 'alerted'); L.scaled(s, 'up', { ok: true }, at + 3 * MIN, cfg(), 'user'); return s.holdMin; };
        const s = upped(); L.scaled(s, 'down', { ok: true }, T0 + 100 * MIN, cfg(), 'auto');
        assert.equal(again(s, T0 + 110 * MIN), 60);
        L.scaled(s, 'down', { ok: true }, T0 + 300 * MIN, cfg(), 'auto'); assert.equal(again(s, T0 + 310 * MIN), 120);
        const s2 = upped(); L.scaled(s2, 'down', { ok: true }, T0 + 100 * MIN, cfg(), 'auto');
        assert.equal(again(s2, T0 + 140 * MIN), 0);
    });
    // ── 2026-12-16 별도 검토에서 나온 것(/mnt/project-files/reviews/pr1808-down-rule-gauge/REVIEW.md) ──
    await test('★검토: 재발은 「다시 나빠지기 시작한 때」로 잰다 — 내린 뒤 30분 안에 나빠지기 시작했으면 경고가 30분을 넘겨 나가도 재발이다', () => {
        const hold = (n, bad, k) => { const s = upped(), d = T0 + 100 * MIN; L.scaled(s, 'down', { ok: true }, d, cfg(), 'auto'); feed(s, d + 3 * MIN, new Array(n - 3).fill(OK)); feed(s, d + n * MIN, new Array(k).fill(bad)); assert.equal(s.phase, 'alerted'); L.scaled(s, 'up', { ok: true }, d + (n + k) * MIN, cfg(), 'auto'); return s.holdMin; };
        assert.equal(hold(29, DOWN, 3), 60); assert.equal(hold(31, DOWN, 3), 60); assert.equal(hold(32, DOWN, 3), 0);   // 장애: 옛 판정(경고 시각)은 29분째부터 재발로 못 셌다
        assert.equal(hold(27, SLOW, 5), 60); assert.equal(hold(31, SLOW, 5), 60); assert.equal(hold(32, SLOW, 5), 0);   // 느림: 옛 판정은 27분째부터 못 셌다
    });
    await test('★검토: 올리지 않고 저절로 풀린 경고는 재발 횟수를 0으로 지우지 않는다(그 경고가 보탠 한 번만 물린다) — 같은 30분 안에 또 나빠져 올리면 배로 늘린 유지가 이어진다', () => {
        const s = upped(); s.relapses = 2; const d = T0 + 100 * MIN; L.scaled(s, 'down', { ok: true }, d, cfg(), 'auto');
        feed(s, d + 3 * MIN, [DOWN, DOWN, DOWN]); assert.equal(s.relapses, 3); feed(s, d + 6 * MIN, [OK, OK, OK]); assert.equal(s.phase, 'normal'); assert.equal(s.relapses, 2);
        feed(s, d + 9 * MIN, [DOWN, DOWN, DOWN]); L.scaled(s, 'up', { ok: true }, d + 12 * MIN, cfg(), 'auto'); assert.equal(s.holdMin, 240);
        const calm = fresh(); feed(calm, T0, [DOWN, DOWN, DOWN, OK, OK, OK]); assert.equal(calm.relapses, 0);   // 재발이 아니었던 경고는 0 그대로
    });
    await test('★검토: 게이지 — 요청과 같은 분에 먼저 본 다시 시작은 세지 않는다 · 감시자가 쉬는 동안 「연속 정상」 막대가 저절로 차지 않는다', () => {
        const s = fresh(); feed(s, T0, [{ ...OK, started: 'A' }, { ...SLOW, started: 'A' }, { ...SLOW, started: 'A' }, { ...SLOW, started: 'A' }, { ...SLOW, started: 'A' }]);
        const t = T0 + 5 * MIN; L.step(s, { ...SLOW, started: 'B' }, t, cfg()); assert.equal(s.boots.length, 1);                  // 스스로 다시 켜진 것을 13:05 에 봤다
        L.scaled(s, 'up', { ok: true }, t, cfg(), 'user'); L.step(s, { ...OK, started: 'B' }, t + MIN, cfg()); assert.equal(s.move.boot, 0);   // 같은 분의 요청 — 그 다시 시작은 요청 앞의 것이다
        L.step(s, { ...OK, started: 'C' }, t + 2 * MIN, cfg()); assert.equal(s.move.boot, t + 2 * MIN);
        feed(s, t + 3 * MIN, [OK, OK, OK, OK, OK]);                                                                              // 13:08~13:12 정상, 그 뒤 감시자가 멈춤
        assert.equal(L.view(s, t + 7 * MIN, cfg()).calm.have, 4); assert.equal(L.view(s, t + 40 * MIN, cfg()).calm.have, 4);
    });
    await test('★재발로 올린 때는 10분 연속 정상이어도 1시간이 차기 전에는 내리지 않는다 → 1시간이 지나면 내린다 · 올렸다는 알림과 기록에 그 까닭이 적힌다', () => {
        const s = upped(); L.scaled(s, 'down', { ok: true }, T0 + 100 * MIN, cfg(), 'auto');
        feed(s, T0 + 110 * MIN, [DOWN, DOWN, DOWN]); const up = T0 + 113 * MIN, told = L.scaled(s, 'up', { ok: true }, up, cfg(), 'auto');
        assert.match(told[0].body, /최소 1시간 0분은 유지하고, 그 뒤 직전 10분이 연속 정상이면 자동으로 되돌립니다/); assert.match(s.log[s.log.length - 1].text, /전용 CPU 로 올림 \(자동\) — 최소 1시간 0분 유지\(되돌린 지 얼마 안 돼 다시 나빠져서\)/);
        assert.equal(feed(s, up + 3 * MIN, new Array(57).fill(OK)).some((x) => x.t === 'scale'), false);   // 올린 지 59분까지 — 내내 정상이어도 안 내린다
        assert.deepEqual(L.step(s, OK, up + 60 * MIN, cfg()).filter((x) => x.t === 'scale'), [{ t: 'scale', dir: 'down', by: 'auto' }]);
    });
    await test('★평소에 사람이 손으로 올린 것은 최소 1시간 유지한다(미리 올려 둔 것이 13분 만에 저절로 내려가지 않게) · 처음 올린 알림은 「10분 연속 정상이면」이라고 말한다', () => {
        const hand = L.initialState(); feed(hand, T0, [OK]); L.scaled(hand, 'up', { ok: true }, T0 + MIN, cfg(), 'user'); assert.equal(hand.holdMin, 60);
        assert.equal(feed(hand, T0 + 4 * MIN, new Array(56).fill(OK)).some((x) => x.t === 'scale'), false);
        assert.deepEqual(L.step(hand, OK, T0 + 61 * MIN, cfg()).filter((x) => x.t === 'scale'), [{ t: 'scale', dir: 'down', by: 'auto' }]);
        // 자동인데 경고가 열려 있지 않은 경우(올리기 답을 못 받은 사이 경고가 풀렸다가 뒤늦게 적용을 확인 — core.reconcile ②)는 손으로 올린 것이 아니다
        const late = L.initialState(); L.scaled(late, 'up', { ok: true }, T0 + MIN, cfg(), 'auto'); assert.equal(late.holdMin, 0);
        const s = alerted(), told = L.scaled(s, 'up', { ok: true }, T0 + 3 * MIN, cfg(), 'user');
        assert.match(told[0].body, /응답이 10분 연속 정상이면 자동으로 되돌립니다/); assert.ok(!/최소/.test(told[0].body)); assert.match(s.log[s.log.length - 1].text, /전용 CPU 로 올림 \(허가 받음\)$/);
    });
    await test('재발 경고가 저절로 풀린 뒤 한참 지나 손으로 올리면 유지 시간은 기본 1시간이다(2시간이 남아 있지 않다)', () => {
        const s = upped(); L.scaled(s, 'down', { ok: true }, T0 + 100 * MIN, cfg(), 'auto');
        feed(s, T0 + 110 * MIN, [DOWN, DOWN, DOWN, OK, OK, OK]); assert.equal(s.phase, 'normal');
        L.scaled(s, 'up', { ok: true }, T0 + 3 * 1440 * MIN, cfg(), 'user'); assert.equal(s.holdMin, 60);
    });
    await test('되돌린 직후 재시작 3분 동안의 느림으로는 경고하지 않는다', () => {
        const s = upped(); L.scaled(s, 'down', { ok: true }, T0 + 100 * MIN, cfg(), 'auto');
        assert.deepEqual(feed(s, T0 + 100 * MIN, [DOWN, DOWN, DOWN]), []); assert.equal(s.phase, 'normal');
    });
    await test('자동 올리기가 실패하면 알리고, 매분 다시 두드리지 않는다(5분을 다시 센다)', () => {
        const s = alerted(), a = L.scaled(s, 'up', { ok: false, error: 'Fly 응답 401' }, T0 + 7 * MIN, cfg(), 'auto');
        assert.equal(a[0].title, '등급 변경 실패'); assert.match(a[0].body, /401/); assert.equal(s.phase, 'alerted');
        assert.equal(feed(s, T0 + 8 * MIN, [DOWN, DOWN, DOWN, DOWN]).some((x) => x.t === 'scale'), false);
        assert.deepEqual(L.step(s, DOWN, T0 + 12 * MIN, cfg()), [{ t: 'scale', dir: 'up', by: 'auto' }]);
    });
    await test('「감시 정상」은 09시 뒤 첫 확인 때 하루 한 번만', () => {
        const s = L.initialState(), M0 = Date.UTC(2026, 11, 15, 23, 58);   // 12/16 08:58 KST
        const a = feed(s, M0, [OK, OK, OK, OK]);                           // 08:58 08:59 09:00 09:01
        assert.equal(a.length, 1); assert.equal(a[0].title, '감시 정상'); assert.match(a[0].body, /지금 서버: 평소/);
        assert.deepEqual(feed(s, M0 + 600 * MIN, [OK]), []);              // 같은 날 저녁 — 다시 안 보냄
        assert.equal(feed(s, M0 + 1445 * MIN, [OK]).length, 1);           // 다음 날 09시 뒤
    });
    await test('전용 CPU 가 24시간 넘게 이어지면 하루에 한 번 누적 요금을 알린다', () => {
        const s = upped(); s.verified = true; s.daily = L.kst(T0 + 1443 * MIN).day;   // 「감시 정상」은 빼고 본다
        const a = feed(s, T0 + 3 * MIN + 1440 * MIN, [SLOW, SLOW]);        // 느림이라 자동 복귀는 안 된다
        assert.equal(a.length, 1); assert.equal(a[0].title, '전용 CPU 사용 계속'); assert.match(a[0].body, /약 1\.55달러/);
    });
    await test('★1초 미만 응답은 소수 둘째 자리까지 보인다 — 서버 옆에서 재면 평소 값이 0.05초 아래라 「0.0초」로만 보이면 못 잰 것과 구별이 안 된다', () => {
        const s = L.initialState();
        L.step(s, { ok: true, ms: 23 }, T0, cfg());
        assert.match(L.view(s, T0, cfg()).headline, /^평소 — 방금 응답 0\.02초$/);
        L.step(s, { ok: true, ms: 640 }, T0 + MIN, cfg());
        assert.match(L.view(s, T0 + MIN, cfg()).headline, /^평소 — 방금 응답 0\.64초$/);
        L.step(s, { ok: true, ms: 1500 }, T0 + 2 * MIN, cfg());
        assert.match(L.view(s, T0 + 2 * MIN, cfg()).headline, /^평소 — 방금 응답 1\.5초$/);
    });
    await test('앱 화면 요약: 상태 문장 · 이번 달 요금 · 시간대별 표 · 기록(최신이 위)', () => {
        const s = upped(); feed(s, T0 + 6 * MIN, [OK, SLOW]);
        const v = L.view(s, T0 + 8 * MIN, cfg());
        assert.match(v.headline, /^전용 CPU 사용 중 — 5분째 — 방금 응답 4\.2초$/); assert.match(v.month, /이번 달 전용 CPU 5분/);
        assert.equal(v.hours.length, 24); assert.equal(v.hours[23].hour, '12-15 13시'); assert.equal(v.hours[23].down, 3); assert.equal(v.hours[23].slow, 1);
        assert.deepEqual(v.hours[22], { hour: '12-15 12시', avg: null, max: 0, n: 0, slow: 0, down: 0 }); assert.equal(v.hours[0].hour, '12-14 14시');   // 잰 적 없는 시간도 제자리에 둔다
        assert.match(v.log[0], /전용 CPU 로 올린 뒤 응답 정상|전용 CPU 로 올림/); assert.match(v.rules, /무응답 5분이면 자동 전환/);
    });
    await test('기록은 200줄, 시간대별 통계는 8일(192시간)까지만 둔다', () => {
        const s = fresh(), c = cfg(); for (let i = 0; i < 60 * 200; i += 60) L.step(s, OK, T0 + i * MIN, c);
        assert.equal(Object.keys(s.stats).length, 192);
        for (let i = 0; i < 400; i++) L.command(Object.assign(s, { phase: 'alerted' }), 'ignore', T0, c); assert.equal(s.log.length, 200);
    });

    await test('설정값: wrangler.toml 의 글자 값을 숫자로 바꿔 기본값 위에 덮는다', () => {
        const c = P.config({ SLOW_MS: '4000', AUTO_MODE: 'never', FLY_APP: 'x' });
        assert.equal(c.SLOW_MS, 4000); assert.equal(c.AUTO_MODE, 'never'); assert.equal(c.DOWN_MS, 8000); assert.equal(c.FLY_APP, undefined);
    });
    await test('재기: 첫 화면과 상태 확인을 함께 불러 둘 다 200 이어야 정상, 하나라도 실패면 답 없음', async () => {
        const seen = [], ok = async (u) => { seen.push(u); return { status: 200, body: { cancel: async () => {} } }; };
        const r = await P.probe('https://app.example', 1000, ok); assert.equal(r.ok, true); assert.deepEqual(seen.sort(), ['https://app.example/', 'https://app.example/api/health']);
        assert.equal((await P.probe('https://app.example', 1000, async (u) => ({ status: u.endsWith('/') ? 502 : 200, body: null }))).ok, false);
        assert.equal((await P.probe('https://app.example', 1000, async () => { throw new Error('timeout'); })).ok, false);
    });

    await test('알림 서명(VAPID): 공개 열쇠로 검증되고, 받는 곳·만료가 들어 있으며 개인 메일이 없다', async () => {
        const keys = await W.newKeys(), h = await W.vapidHeader('https://fcm.googleapis.com/fcm/send/abc', keys, 'https://wd.example', T0);
        const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(h); assert.ok(m, h);
        const dec = (x) => Buffer.from(x, 'base64url'), claims = JSON.parse(dec(m[2]).toString());
        assert.deepEqual(claims, { aud: 'https://fcm.googleapis.com', exp: Math.floor(T0 / 1000) + 43200, sub: 'https://wd.example' });
        assert.equal(dec(m[4]).length, 65); assert.equal(dec(m[3]).length, 64);
        const pub = await crypto.subtle.importKey('raw', dec(m[4]), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        assert.equal(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, dec(m[3]), Buffer.from(m[1] + '.' + m[2])), true);
    });
    await test('알림 보내기: 201 이면 성공, 410 이면 「사라진 구독」, 통신 실패는 실패로(예외 없음)', async () => {
        const keys = await W.newKeys(), sub = { endpoint: 'https://push.example/x' };
        let init; assert.deepEqual(await W.send(sub, keys, 'https://wd.example', T0, async (u, i) => { init = i; return { status: 201 }; }), { ok: true, status: 201, gone: false });
        assert.equal(init.method, 'POST'); assert.equal(init.headers.Urgency, 'high'); assert.equal(init.body, undefined);
        assert.equal((await W.send(sub, keys, 'https://wd.example', T0, async () => ({ status: 410 }))).gone, true);
        assert.deepEqual(await W.send(sub, keys, 'https://wd.example', T0, async () => { throw new Error('x'); }), { ok: false, status: 0, gone: false });
    });

    const machine = { id: 'm1', state: 'started', config: { image: 'img:1', env: { A: '1' }, guest: { cpu_kind: 'shared', cpus: 8, memory_mb: 2048 } } };
    const flyFetch = (calls, postStatus = 200) => async (url, init = {}) => {
        calls.push({ url, init });
        if (!init.method) return { ok: true, status: 200, json: async () => [machine, { id: 'gone', state: 'destroyed', config: machine.config }] };
        return { ok: postStatus === 200, status: postStatus, text: async () => 'unauthorized' };
    };
    await test('Fly 등급 바꾸기: 등급만 바꾸고 나머지 설정은 그대로 돌려보낸다 · 바꾸기 전 등급을 돌려준다 · 지워진 머신은 건너뛴다', async () => {
        const calls = [], r = await F.setGuest({ FLY_APP: 'seagnal-server', FLY_API_TOKEN: 'abc' }, { cpu_kind: 'performance', cpus: 2, memory_mb: 4096 }, flyFetch(calls));
        assert.deepEqual(r, { ok: true, prevGuest: { cpu_kind: 'shared', cpus: 8, memory_mb: 2048 }, state: 'started' });
        assert.equal(calls.length, 2); assert.equal(calls[1].url, 'https://api.machines.dev/v1/apps/seagnal-server/machines/m1'); assert.equal(calls[1].init.headers.Authorization, 'Bearer abc');
        assert.deepEqual(JSON.parse(calls[1].init.body), { config: { image: 'img:1', env: { A: '1' }, guest: { cpu_kind: 'performance', cpus: 2, memory_mb: 4096 } } });
    });
    await test('Fly: 「FlyV1 …」 꼴 열쇠는 그대로 싣고, 거절되면 까닭을 문장으로 준다(예외 없음) · 열쇠가 없으면 그렇게 말한다', async () => {
        const calls = [], r = await F.setGuest({ FLY_APP: 'a', FLY_API_TOKEN: 'FlyV1 fm2_x' }, { cpus: 2 }, flyFetch(calls, 401));
        assert.equal(calls[0].init.headers.Authorization, 'FlyV1 fm2_x'); assert.equal(r.ok, false); assert.match(r.error, /Fly 응답 401/);
        assert.match((await F.setGuest({ FLY_APP: 'a' }, { cpus: 2 }, flyFetch([]))).error, /Fly 열쇠가 감시자에 들어 있지 않습니다/);
        assert.equal(F.label({ cpu_kind: 'performance', cpus: 2, memory_mb: 4096 }), '전용 CPU 2개 · 4096MB');
    });

    // ── 2026-12-15 별도 검토(적대검증)에서 나온 것들 — DESIGN.md 「기다리는 동안 일어나는 일」 표의 뒤쪽 행 ──
    await test('★전용 CPU 사용 중에 새로 나빠지면 알린다(등급은 안 건드림) · 30분마다 다시 · 풀리면 한 번 알린다', () => {
        const s = upped(); feed(s, T0 + 4 * MIN, Array(20).fill(OK));                       // 「올린 뒤 정상」까지 지나감
        const a = feed(s, T0 + 24 * MIN, Array(3).fill(DOWN)); assert.deepEqual(a.map((x) => [x.t, x.title, x.ask]), [['push', '전용 CPU 인데도 응답 장애', false]]);
        assert.deepEqual(feed(s, T0 + 27 * MIN, Array(29).fill(DOWN)), []);                 // 30분 안에는 다시 알리지 않는다
        assert.deepEqual(feed(s, T0 + 56 * MIN, [DOWN]).map((x) => x.title), ['전용 CPU 인데도 응답 장애']);
        assert.deepEqual(feed(s, T0 + 57 * MIN, [OK, OK, OK]).map((x) => x.title), ['서버 응답 정상']); assert.equal(s.phase, 'up');
        assert.match(s.log.map((e) => e.text).join('\n'), /전용 CPU 사용 중인데 서버 응답 장애/);
    });
    await test('올린 뒤에도 계속 나쁠 때 「올렸는데도 느림」 한 건만 나간다(같은 내용이 겹쳐 나가지 않는다)', () => {
        const s = upped(), a = feed(s, T0 + 4 * MIN, Array(12).fill(DOWN));
        assert.deepEqual(a.map((x) => x.title), ['올렸는데도 느림']);
    });
    await test('★경고 뒤 5분이 지났어도 「계속」 나쁘지 않으면 자동으로 올리지 않는다 — 직전 3번이 연속으로 나빠야 올린다', () => {
        const s = alerted(), a = feed(s, T0 + 3 * MIN, [OK, OK, SLOW, OK, OK, SLOW, OK, SLOW, SLOW]);   // 경고 뒤 5분째는 T0+7분
        assert.equal(a.some((x) => x.t === 'scale'), false); assert.equal(s.phase, 'alerted');
        assert.deepEqual(L.step(s, SLOW, T0 + 12 * MIN, cfg()), [{ t: 'scale', dir: 'up', by: 'auto' }]);
    });
    await test('★감시자가 몇 분 쉬었다 돌아오면 그 전의 「연속」을 믿지 않는다 — 표본 하나로 올리거나 내리지 않는다', () => {
        const s = alerted(); assert.equal(L.step(s, SLOW, T0 + 9 * MIN, cfg()).some((x) => x.t === 'scale'), false);   // 6분 쉰 뒤 느림 1번
        assert.equal(feed(s, T0 + 10 * MIN, [SLOW]).some((x) => x.t === 'scale'), false);
        assert.deepEqual(L.step(s, SLOW, T0 + 11 * MIN, cfg()), [{ t: 'scale', dir: 'up', by: 'auto' }]);              // 다시 3번 연속이 되면 올린다
        const v = upped(); feed(v, T0 + 4 * MIN, [OK]);
        assert.equal(L.step(v, OK, T0 + 70 * MIN, cfg()).some((x) => x.t === 'scale'), false);                          // 66분 쉰 뒤 정상 1번 = 「10분 연속 정상」이 아니다
        assert.equal(feed(v, T0 + 71 * MIN, Array(9).fill(OK)).some((x) => x.t === 'scale'), false);
        assert.deepEqual(L.step(v, OK, T0 + 80 * MIN, cfg()).filter((x) => x.t === 'scale'), [{ t: 'scale', dir: 'down', by: 'auto' }]);
    });
    await test('「그냥 두기」 30분 뒤 다시 물을 때 나빴던 시간을 처음부터 센다(「약 3분째」가 아니다)', () => {
        const s = alerted(); L.command(s, 'ignore', T0 + 3 * MIN, cfg());
        const a = feed(s, T0 + 3 * MIN, Array(31).fill(DOWN)).filter((x) => x.t === 'push');
        assert.equal(a.length, 1); assert.match(a[0].body, /약 3[3-6]분째/);
    });
    await test('밤에만 자동(night)일 때 경고 문장: 22:57 경고는 「23:02 에 자동」, 06:56 경고는 시각을 약속하지 않는다', () => {
        const at = (h, m) => Date.UTC(2026, 11, 15, h - 9, m), c = cfg({ AUTO_MODE: 'night' });
        const s = fresh(), a = feed(s, at(22, 55), [DOWN, DOWN, DOWN], c); assert.match(a[0].body, /계속 나쁘면 23:02 에 자동으로 올립니다/);
        const s2 = fresh(); s2.daily = L.kst(at(30, 0)).day; const b = feed(s2, at(30, 54), [DOWN, DOWN, DOWN], c);     // 다음 날 06:54~06:56
        assert.equal(/07:01/.test(b[0].body), false); assert.match(b[0].body, /밤 11시부터 아침 7시 사이에는/);
    });
    await test('설정 오타: 숫자가 아닌 값은 기본값으로 · 자동 방식은 대소문자를 가리지 않고, 모르는 값은 기본값(always)', () => {
        assert.equal(P.config({ HOLD_MIN: '1h' }).HOLD_MIN, 60); assert.equal(P.config({ AUTO_MODE: 'Night' }).AUTO_MODE, 'night'); assert.equal(P.config({ AUTO_MODE: 'sometimes' }).AUTO_MODE, 'always');
    });
    await test('등급 변경이 실패하면 그 시도를 적어 둔다(답은 실패인데 Fly 에는 적용된 경우를 core 가 정리할 수 있게)', () => {
        const s = alerted(); L.scaled(s, 'up', { ok: false, error: 'x', prevGuest: { cpu_kind: 'shared', cpus: 8, memory_mb: 2048 } }, T0 + 7 * MIN, cfg(), 'auto');
        assert.deepEqual(s.upTry, { at: T0 + 7 * MIN, by: 'auto', prev: { cpu_kind: 'shared', cpus: 8, memory_mb: 2048 } });
        const u = upped(); L.scaled(u, 'down', { ok: false, error: 'x' }, T0 + 90 * MIN, cfg(), 'auto'); assert.deepEqual(u.downTry, { at: T0 + 90 * MIN, by: 'auto' }); assert.equal(u.phase, 'up');
    });
    await test('자동 내리기를 Fly 가 거절하면 알리고, 매분 다시 두드리지 않는다(10분 연속 정상을 다시 센다)', () => {
        const s = upped(); const first = feed(s, T0 + 4 * MIN, Array(13).fill(OK)).filter((x) => x.t === 'scale'); assert.deepEqual(first, [{ t: 'scale', dir: 'down', by: 'auto' }]);   // T0+16분
        const a = L.scaled(s, 'down', { ok: false, error: 'Fly 응답 409' }, T0 + 16 * MIN, cfg(), 'auto'); assert.equal(a[0].title, '등급 변경 실패'); assert.equal(s.phase, 'up');
        assert.equal(feed(s, T0 + 17 * MIN, Array(9).fill(OK)).some((x) => x.t === 'scale'), false);
        assert.deepEqual(L.step(s, OK, T0 + 26 * MIN, cfg()).filter((x) => x.t === 'scale'), [{ t: 'scale', dir: 'down', by: 'auto' }]);
    });
    await test('Fly: 이미 그 종류의 등급이면 요청하지 않는다(same) · 실패해도 바꾸기 전 등급을 돌려준다 · 통신마다 제한 시간이 걸려 있다', async () => {
        const calls = [], mk = (kind, postOk) => async (url, init = {}) => { calls.push(init);
            return init.method ? { ok: postOk, status: postOk ? 200 : 500, text: async () => 'boom' } : { ok: true, status: 200, json: async () => [{ id: 'm1', state: 'started', config: { guest: { cpu_kind: kind, cpus: 1, memory_mb: 2048 } } }] }; };
        const env = { FLY_APP: 'a', FLY_API_TOKEN: 't' }, UP = { cpu_kind: 'performance', cpus: 2, memory_mb: 4096 };
        const r = await F.setGuest(env, UP, mk('performance', true)); assert.equal(r.same, true); assert.equal(calls.filter((c) => c.method).length, 0);
        const r2 = await F.setGuest(env, UP, mk('shared', false)); assert.equal(r2.ok, false); assert.deepEqual(r2.prevGuest, { cpu_kind: 'shared', cpus: 1, memory_mb: 2048 });
        assert.equal(calls.every((c) => c.signal instanceof AbortSignal), true);
        let sig; await W.send({ endpoint: 'https://push.example/p' }, await W.newKeys(), 'https://wd.example', T0, async (u, init) => { sig = init.signal; return { status: 201 }; });
        assert.equal(sig instanceof AbortSignal, true);
    });

    // ── 주기 분석과 브리핑 (DESIGN.md 「주기 분석과 브리핑」) ──
    const DAY = 1440 * MIN, HOUR = 60 * MIN, OKB = { ok: true, ms: 30, started: 'A' };
    /** 한 시간에 한 번씩이 아니라 1분에 한 번씩 n분을 넣는다(정기 브리핑은 core 가 하듯 step 뒤에 briefs 를 부른다). */
    const run = (s, t, n, o = OKB, c = cfg()) => { const out = []; for (let i = 0; i < n; i++) { const a = L.step(s, o, t + i * MIN, c); R.briefs(s, a, t + i * MIN, c); out.push(...a); } return out; };

    await test('나쁜 구간: 2번 넘게 이어진 것만 구간으로 남긴다 — 시작·끝·횟수·가장 느린 값. 한 번 튄 것은 남기지 않는다', () => {
        const s = fresh(); feed(s, T0, [SLOW, OK, DOWN, { ok: true, ms: 5100 }, DOWN, OK]);
        assert.deepEqual(s.spans, [{ from: T0 + 2 * MIN, to: T0 + 4 * MIN, n: 3, down: 2, max: 5100 }]); assert.equal(s.bad, null);
    });
    await test('나쁜 구간: 아직 이어지는 구간은 「지금」으로 보이고, 감시자가 쉬었다 돌아오면 그 전 구간은 거기서 끝난 것으로 친다', () => {
        const s = fresh(); feed(s, T0, [DOWN, DOWN]);
        assert.match(R.dayReport(s, '2026-12-15', T0 + MIN, cfg()).spans[0], /^13:00~지금 응답이 나빴습니다 — 2분\(느림 0분 · 장애 2분\)$/);
        L.step(s, DOWN, T0 + 30 * MIN, cfg());
        assert.equal(s.spans.length, 1); assert.equal(s.spans[0].to, T0 + MIN); assert.equal(s.bad.from, T0 + 30 * MIN);
    });
    // 2026-12-16 고른 기능 4-21: 설정에서 끈 알림은 「보내지 않음」이 아니라 「울리지 않고 목록에만」 — 판단은 늘 알림을 만들고 kind 를 달아, core.notify 가 설정을 보고 가른다
    await test('서버 다시 시작: 켜진 시각이 바뀌면 기록에 남긴다 — 처음 본 값·못 읽은 값으로는 남기지 않고, 알림은 「서버 다시 시작」 묶음(kind boot · 자리 boot)으로 만든다', () => {
        const s = fresh(), A = { ...OK, started: 'A' }, B = { ...OK, started: 'B' };
        assert.deepEqual(feed(s, T0, [OK, A, OK, A]), []); assert.equal(s.boots.length, 0);
        assert.deepEqual(feed(s, T0 + 4 * MIN, [B]).map((x) => [x.title, x.kind, x.slot]), [['서버가 다시 시작됨', 'boot', 'boot']]); assert.deepEqual(s.boots, [T0 + 4 * MIN]); assert.match(s.log[s.log.length - 1].text, /서버가 다시 시작됨/);
        s.prefs.boot = true; const a = feed(s, T0 + 5 * MIN, [A]); assert.equal(a.length, 1); assert.equal(a[0].title, '서버가 다시 시작됨'); assert.match(a[0].body, /13:05 에/);
    });
    await test('서버 다시 시작: 감시자가 방금 등급을 바꿔 생긴 재시작은 따로 알리지 않는다(기록에는 남는다)', () => {
        const s = fresh(); s.prefs.boot = true; feed(s, T0, [{ ...DOWN, started: '' }, DOWN, DOWN]); s.started = 'A';
        L.scaled(s, 'up', { ok: true }, T0 + 3 * MIN, cfg(), 'user');
        assert.deepEqual(L.step(s, { ...OK, started: 'B' }, T0 + 4 * MIN, cfg()), []); assert.equal(s.boots.length, 1);
    });
    await test('일 묶음: 경고가 저절로 풀리면 「등급을 바꾸지 않은 일」 하나로 남는다 — 시작은 처음 나빠진 때', () => {
        const s = alerted(); assert.deepEqual(s.inc, { from: T0, kind: '장애' });
        feed(s, T0 + 3 * MIN, [OK, OK, OK]);
        assert.equal(s.inc, null); assert.deepEqual(s.incidents, [{ from: T0, kind: '장애', to: T0 + 5 * MIN, up: 0 }]);
        const r = R.incidentReport(s, s.incidents[0], T0 + 9 * MIN, cfg());
        assert.equal(r.from, T0); assert.equal(r.to, T0 + 5 * MIN);   // 화면의 8일 띠가 그 일이 걸친 날을 가른다(2026-12-19)
        assert.equal(r.title, '12/15 13:00 ~ 13:05 · 응답 장애'); assert.equal(r.summary, '처음 나빠진 때부터 마무리까지 5분이고, 그 가운데 응답이 나빴던 시간은 3분입니다. 등급은 바꾸지 않았습니다.');
        assert.deepEqual(r.lines, ['13:02 서버 응답 장애 — 경고 보냄 (3분째)', '13:05 서버 응답이 저절로 정상으로 돌아옴 (등급은 바꾸지 않음)']);
    });
    await test('일 묶음: 올렸다 내리면 전용 CPU 를 쓴 시간이 함께 남고, 진행 중인 일은 「진행 중」으로 보인다', () => {
        const s = upped(), c = cfg();
        assert.match(R.incidentReport(s, s.inc, T0 + 10 * MIN, c).title, /~ 진행 중 · 응답 장애$/);
        L.scaled(s, 'down', { ok: true }, T0 + 93 * MIN, c, 'auto');
        assert.equal(s.incidents.length, 1); assert.equal(s.incidents[0].up, 90);
        assert.match(R.incidentReport(s, s.incidents[0], T0 + 99 * MIN, c).summary, /^처음 나빠진 때부터 마무리까지 1시간 33분이고, 그 가운데 응답이 나빴던 시간은 3분입니다\. 전용 CPU 1시간 30분, 추가 요금 약 0\.10달러/);   // 올려 둔 1시간 반이 「장애가 1시간 반」으로 읽히지 않게
    });
    await test('일 묶음: 경고 없이 손으로 올린 것도 일 하나로 남는다', () => {
        const s = fresh(), c = cfg(); L.scaled(s, 'up', { ok: true }, T0, c, 'user'); assert.deepEqual(s.inc, { from: T0, kind: '손으로 올림' });
        L.scaled(s, 'down', { ok: true }, T0 + 20 * MIN, c, 'user'); assert.match(R.incidentReport(s, s.incidents[0], T0 + DAY, c).title, /13:00 ~ 13:20 · 손으로 올림$/);
    });
    await test('하루 정리: 정상인 날 · 나빴던 날 · 잰 기록이 없는 날을 서로 다르게 말한다', () => {
        const s = fresh(), c = cfg(); run(s, T0, 60);                                  // 12/15 13:00~13:59 정상
        const today = R.dayReport(s, '2026-12-15', T0 + 59 * MIN, c);
        assert.equal(today.headline, '오늘 잰 동안은 정상입니다');   // 0시~12:59 를 못 쟀으므로 「지금까지 정상」이라고 하지 않는다 assert.deepEqual(today.hours[13], { avg: 30, max: 30, n: 60, slow: 0, down: 0 }); assert.equal(today.hours[12], null);
        assert.equal(today.missing, 780);                                              // 0시~12:59 는 잰 적이 없다
        assert.match(today.facts.join(' '), /⚠약 13시간 0분 동안은 잰 기록이 없습니다/);
        assert.equal(R.dayReport(s, '2026-12-14', T0, c).headline, '잰 기록이 없습니다');
        run(s, T0 + HOUR, 4, SLOW); run(s, T0 + HOUR + 4 * MIN, 2);
        const bad = R.dayReport(s, '2026-12-15', T0 + 2 * HOUR, c);
        assert.equal(bad.headline, '느림 4분 · 장애 0분이 있었습니다'); assert.equal(bad.maxHour, 14);
        assert.deepEqual(bad.spans, ['14:00~14:03 응답이 나빴습니다 — 4분(느림 4분 · 장애 0분), 가장 느린 값 4.2초']);
        assert.match(R.dayLine(bad), /^느림 4분 · 장애 0분이 있었습니다\. 평균 응답 0\.\d+초 · 가장 느렸던 응답 4\.2초\(14시대\)\./);
    });
    await test('하루 정리: 하루를 다 잰 지난 날은 「하루 내내 정상」이고, 있었던 일은 시간 순서로 늘어선다', () => {
        const s = fresh(), c = cfg(), D0 = Date.UTC(2026, 11, 14, 15, 0);              // 12/15 00:00 KST
        run(s, D0, 600); run(s, D0 + 600 * MIN, 1, { ...OKB, started: 'B' }); run(s, D0 + 601 * MIN, 3, DOWN); run(s, D0 + 604 * MIN, 836, { ...OKB, started: 'B' });
        const r = R.dayReport(s, '2026-12-15', D0 + DAY + HOUR, c);
        assert.equal(r.n, 1440); assert.equal(r.missing, 0); assert.equal(r.headline, '느림 0분 · 장애 3분이 있었습니다'); assert.deepEqual(r.boots, ['10:00']);
        assert.match(r.lines[0], /^10:00 서버가 다시 시작됨/); assert.match(r.lines[1], /^10:01~10:03 응답이 나빴습니다/); assert.match(r.lines[2], /^10:03 서버 응답 장애 — 경고 보냄/);
        const quiet = fresh(); run(quiet, D0, 1440);
        assert.equal(R.dayReport(quiet, '2026-12-15', D0 + DAY + HOUR, c).headline, '하루 내내 정상이었습니다');
    });
    await test('정기 브리핑(매일): 아침 「감시 정상」에 어제 정리가 붙는다 — 「받지 않음」이면 붙지 않지만 「감시 정상」은 그대로 나간다', () => {
        const N9 = Date.UTC(2026, 11, 16, 0, 0), mk = (brief) => { const s = fresh(); s.prefs.brief = brief; run(s, T0, 60); return run(s, N9, 2); };   // 12/16 09:00
        const d = mk('daily'); assert.equal(d.length, 1); assert.equal(d[0].title, '감시 정상'); assert.match(d[0].body, / · 어제: 잰 동안은 정상이었습니다\. 평균 응답 0\.03초 · 가장 느렸던 응답 0\.03초\(13시대\)\. ⚠잰 기록이 없는 시간 약 23시간 0분\.$/);
        assert.equal(d[0].open, '/#brief=2026-12-15');   // 누르면 브리핑 「매일」의 어제가 골라져 열린다(8일 띠 · 2026-12-19)
        const n = mk('none'); assert.equal(n.length, 1); assert.equal(n[0].title, '감시 정상'); assert.doesNotMatch(n[0].body, /어제/);
        assert.equal(n[0].open, undefined);   // 어제 정리를 붙이지 않으면 예전처럼 감시 화면(홈)
    });
    await test('정기 브리핑(하루 두 번): 21시 뒤 첫 확인 때 「오늘 정리」가 한 번만 나간다', () => {
        const s = fresh(); s.prefs.brief = 'twice';
        assert.deepEqual(run(s, T0, 30), []);
        const a = run(s, Date.UTC(2026, 11, 15, 12, 0), 5); assert.equal(a.length, 1); assert.equal(a[0].title, '오늘 정리'); assert.match(a[0].body, /^오늘 잰 동안은 정상입니다\./);
    });
    await test('정기 브리핑(일주일에 한 번): 월요일 아침에만 지난 한 주 정리가 붙는다', () => {
        const mk = (t) => { const s = L.initialState(); s.prefs.brief = 'weekly'; return run(s, t, 1)[0].body; };
        assert.match(mk(Date.UTC(2026, 11, 21, 0, 0)), /지난 한 주\(12\/14 \(월\) ~ 12\/20 \(일\)\): 이 기간에는 잰 기록이 없습니다/);   // 12/21 은 월요일
        assert.doesNotMatch(mk(Date.UTC(2026, 11, 22, 0, 0)), /지난 한 주|어제/);
    });
    await test('★정기 브리핑(몇 시간마다): 고른 시간마다 정각 뒤 첫 확인 때 방금 끝난 구간의 정리가 한 번 나간다', () => {
        const s = fresh(); assert.deepEqual(R.setPrefs(s, { brief: 'hours', every: 3 }, T0), { changed: true, text: '3시간마다' });
        const a = run(s, T0, 240);                                                     // 13:00~16:59
        assert.equal(a.length, 1); assert.equal(a[0].title, '3시간 정리'); assert.equal(a[0].ask, false);
        assert.equal(a[0].body, '12~15시: 정상. 평균 응답 0.03초 · 가장 느렸던 응답 0.03초. ⚠잰 기록이 없는 시간 약 1시간 0분.');   // 12시대는 잰 적이 없다
        assert.equal(R.setPrefs(s, { every: 1 }, T0 + 240 * MIN).text, '1시간마다');
        const b = run(s, T0 + 240 * MIN, 120); assert.deepEqual(b.map((x) => x.title), ['1시간 정리']); assert.match(b[0].body, /^17~18시: 정상\./);
    });
    await test('정기 브리핑(몇 시간마다): 나빴던 구간·잰 기록이 없는 구간을 그대로 말하고, 9시에는 「감시 정상」 한 건에 합쳐 보낸다', () => {
        const s = fresh(), c = cfg(); R.setPrefs(s, { brief: 'hours', every: 2 }, T0); run(s, T0, 55); run(s, T0 + 55 * MIN, 5, DOWN);
        assert.match(R.rangeLine(s, T0 + HOUR, 1, c), /^13~14시: 느림 0분 · 장애 5분\. /);
        assert.equal(R.rangeLine(s, T0, 2, c), '11~13시: ⚠잰 기록이 없습니다(감시자가 쉬었습니다).');
        assert.equal(R.rangeLine(s, Date.UTC(2026, 11, 15, 15, 0), 3, c).slice(0, 7), '21~24시:');
        const s2 = L.initialState(); R.setPrefs(s2, { brief: 'hours', every: 3 }, T0);
        const a = run(s2, Date.UTC(2026, 11, 16, 0, 0), 1); assert.equal(a.length, 1); assert.equal(a[0].title, '감시 정상'); assert.match(a[0].body, /방금 3시간 — 6~9시:/);
    });
    await test('브리핑 설정: 모르는 값은 버리고, 바꾼 순간의 구간은 이미 보낸 것으로 친다(바꾸자마자 오지 않는다)', () => {
        const s = fresh(), none = R.setPrefs(s, { brief: 'hourly', every: 5, after: 'no', boot: 1 }, T0);
        assert.deepEqual(s.prefs, { brief: 'daily', every: 3, after: true, boot: false, hush: true, fee: 10, only: [], deploy: true }); assert.equal(none.changed, false);
        R.setPrefs(s, { every: true }, T0); R.setPrefs(s, { every: '0x8' }, T0); R.setPrefs(s, { __proto__: { brief: 'none' } }, T0); assert.equal(s.prefs.every, 3);   // 숫자가 아닌 것은 숫자로 바꿔 받지 않는다
        R.setPrefs(s, { brief: 'hours', every: 12, after: false, boot: true }, T0); assert.deepEqual(s.prefs, { brief: 'hours', every: 12, after: false, boot: true, hush: true, fee: 10, only: [], deploy: true });
        assert.deepEqual(run(s, T0, 30), []);
        const t = fresh(); assert.equal(R.setPrefs(t, { brief: 'twice' }, Date.UTC(2026, 11, 15, 13, 0)).text, '하루 두 번(9시 · 21시)'); assert.deepEqual(run(t, Date.UTC(2026, 11, 15, 13, 0), 5), []);
    });
    await test('한 주 정리: 7일 표와 3시간 칸을 만들고, 잰 기록이 없는 날 수를 말한다', () => {
        const s = fresh(), c = cfg(); run(s, T0, 180); run(s, T0 + 180 * MIN, 5, SLOW); run(s, T0 + 185 * MIN, 3);
        const w = R.weekReport(s, '2026-12-15', T0 + 4 * HOUR, c);
        assert.equal(w.title, '12/9 (수) ~ 12/15 (화)'); assert.equal(w.rows.length, 7); assert.equal(w.grid.length, 7); assert.equal(w.grid[6].slots.length, 8);
        assert.equal(w.grid[6].slots[4].bad, 0); assert.equal(w.grid[6].slots[5].bad, 5); assert.equal(w.grid[0].slots[0], null);
        assert.equal(w.headline, '느림 5분 · 장애 0분이 있었습니다');
        assert.match(w.facts.join(' '), /응답이 가장 나빴던 시간대는 12\/15 \(화\) 15~18시입니다\(평균 0\.\d+초\)/); assert.match(w.facts.join(' '), /⚠7일 가운데 6일은 잰 기록이 없습니다/);
        assert.match(w.facts.join(' '), /경고가 나거나 등급을 바꾼 일이 1번 끝났습니다\. 전용 CPU 0분/);
    });
    await test('화면 자료: 오늘은 늘 들어가고 잰 기록이 없는 지난 날은 빠진다 · 기록은 최근 것이 위', () => {
        const s = fresh(), c = cfg(); run(s, T0, 3, DOWN); run(s, T0 + 3 * MIN, 3);
        const r = R.report(s, T0 + DAY + HOUR, c);
        assert.deepEqual(r.days.map((d) => d.label), ['12/16 (수)', '12/15 (화)']); assert.equal(r.days[0].headline, '잰 기록이 없습니다');
        assert.equal(r.incidents.length, 1); assert.match(r.log[0], /저절로 정상으로 돌아옴/);
        assert.deepEqual(L.view(s, T0 + 6 * MIN, c).today, { slow: 0, down: 3, n: 6 });   // n = 오늘 확인한 횟수(홈의 「정상 비율 · 확인한 N분 중」)
        assert.equal(L.view(s, T0 + 6 * MIN, c).stale, false); assert.equal(L.view(s, T0 + 9 * MIN, c).stale, true);   // 마지막으로 잰 지 3분이 넘으면 「감시자가 쉬고 있다」
    });
    // ── 홈 맨 위 「최근 60분 선」(사용자 선택 2026-12-15 「B안 최근 60분 선」 — DESIGN.md 「홈 맨 위 — 최근 60분 선」) ──
    await test('최근 60분 선: 1분 값을 60개까지만 두고, 답이 없던 확인은 -1 로 남긴다', () => {
        const s = fresh(), c = cfg({ SLOW_CHECKS: 999, DOWN_CHECKS: 999 });   // 경고는 이 검사에서 보지 않는다
        for (let i = 0; i < 70; i++) L.step(s, i === 69 ? DOWN : { ok: true, ms: 100 + i }, T0 + i * MIN, c);
        assert.equal(s.mins.length, 60); assert.deepEqual(s.mins[0], [T0 + 10 * MIN, 110]); assert.deepEqual(s.mins[59], [T0 + 69 * MIN, -1]);
        const v = L.view(s, T0 + 69 * MIN, c);
        assert.equal(v.mins.length, 60); assert.equal(v.now, T0 + 69 * MIN); assert.equal(v.lastAt, T0 + 69 * MIN); assert.equal(v.lastMs, null);   // 방금 답이 없었으면 숫자 대신 null
        assert.deepEqual(v.limits, { slow: 3000, down: 8000 });
    });
    await test('최근 60분 선: 감시자가 쉬었다 돌아오면 옛 값은 버린다 · 쉬는 동안에도 화면에는 60분 안의 것만 내준다', () => {
        const s = fresh(), c = cfg(); feed(s, T0, [OK, OK, OK], c);
        assert.equal(L.view(s, T0 + 30 * MIN, c).mins.length, 3); assert.equal(L.view(s, T0 + 61 * MIN, c).mins.length, 1); assert.equal(L.view(s, T0 + 90 * MIN, c).mins.length, 0);
        L.step(s, OK, T0 + 120 * MIN, c); assert.deepEqual(s.mins, [[T0 + 120 * MIN, 700]]);
    });
    // ── 홈 그래프 기간 고르기(사용자 2026-12-16 07:50 카드 「60분·6시간·24시간·7일 넣기」 · 07:55 「7일 단위보다 작으면 분 단위로」 — DESIGN.md 「홈 그래프 — 기간 고르기」) ──
    await test('기간 고르기: 1분 값 저장 칸은 한 시간에 한 칸이고, 칸에는 [몇 초째, 응답 ms] 가 차례로 쌓인다(답 없음은 -1)', () => {
        const at = Date.UTC(2026, 11, 15, 6, 4, 2);
        assert.equal(L.minKey(at), 'm:499254'); assert.equal(L.minKey(Date.UTC(2026, 11, 15, 6, 59, 59, 999)), 'm:499254'); assert.equal(L.minKey(Date.UTC(2026, 11, 15, 7, 0)), 'm:499255');
        assert.deepEqual(L.minAdd(undefined, at, 40), [242, 40]); assert.deepEqual(L.minAdd([180, 40], at, -1), [180, 40, 242, -1]);
        let row; for (let i = 0; i < 200; i++) row = L.minAdd(row, at, i);          // 잘못 여러 번 불려도 한 칸이 끝없이 커지지 않는다(120개까지)
        assert.equal(row.length, 240); assert.deepEqual(row.slice(-2), [242, 199]);
        assert.equal(L.DEFAULTS.MINS_MAX, 60);                                       // 상태에 싣는 1분 값은 그대로 60개다(상태 칸은 1분마다 통째로 다시 쓴다 — 키우지 않는다)
    });
    await test('기간 고르기: view().week 는 시계로 최근 168시간 — 잰 적 없는 시간은 null, 답이 없던 확인이 있던 시간은 -1, 아니면 그 시간의 가장 느린 값', () => {
        const s = fresh(), c = cfg({ SLOW_CHECKS: 999, DOWN_CHECKS: 999 });         // T0 = 13:00. 13시대 30분은 정상(가장 느린 값 900), 14시대는 쉬고, 15시대 첫 5분에 답 없음 1번
        for (let i = 0; i < 30; i++) L.step(s, { ok: true, ms: i === 7 ? 900 : 50 }, T0 + i * MIN, c);
        for (let i = 0; i < 5; i++) L.step(s, i === 2 ? DOWN : { ok: true, ms: 60 }, T0 + (120 + i) * MIN, c);
        const w = L.view(s, T0 + 124 * MIN, c).week;
        assert.equal(w.length, 168); assert.deepEqual(w.slice(-3), [900, null, -1]); assert.ok(w.slice(0, 165).every((x) => x === null));
        assert.deepEqual(L.view(s, T0 + 184 * MIN, c).week.slice(-4), [900, null, -1, null]);   // 한 시간 뒤: 한 칸씩 밀리고, 지금 시간은 아직 잰 것이 없다(0 이 아니라 null)
        assert.equal(L.view(fresh(), T0, c).week.length, 168);
    });
    await test('최근 60분 선: 저장해 둔 옛 상태(mins 칸이 없다)에서도 그대로 돈다', () => {
        const s = fresh(), c = cfg(); delete s.mins;
        assert.deepEqual(L.view(s, T0, c).mins, []); L.step(s, OK, T0, c); assert.deepEqual(s.mins, [[T0, 700]]);
    });
    await test('최근 60분 선의 값은 경고·전환 판단에 쓰지 않는다 — 그 칸에 나쁜 값이 가득해도 할 일과 상태가 같다', () => {
        const a = fresh(), b = fresh(), c = cfg(); b.mins = Array.from({ length: 60 }, (_, i) => [T0 - (60 - i) * MIN, -1]);
        const seq = [OK, SLOW, SLOW, DOWN, OK, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN];
        assert.deepEqual(feed(a, T0, seq, c), feed(b, T0, seq, c));
        for (const k of ['phase', 'slowCount', 'downCount', 'badRun', 'alertedAt', 'upAt']) assert.equal(a[k], b[k], k);
    });
    await test('홈 「지켜보는 중」: 경고 전에 몇 번째 나쁜지와 몇 번 더 이어지면 경고인지 — 그 숫자대로 실제로 경고가 난다', () => {
        const c = cfg(); let s = fresh(); feed(s, T0, [SLOW, SLOW, SLOW], c);
        assert.deepEqual(L.view(s, T0 + 2 * MIN, c).watch, { kind: '느림', n: 3, left: 2 });
        assert.deepEqual(feed(s, T0 + 3 * MIN, [SLOW], c), []); assert.equal(feed(s, T0 + 4 * MIN, [SLOW], c)[0].title, '서버 응답 느림');   // 2번 더 → 경고
        assert.equal(L.view(s, T0 + 4 * MIN, c).watch, null);                                                                               // 경고가 난 뒤에는 없다(ask 가 대신한다)
        s = fresh(); feed(s, T0, [DOWN, DOWN], c);
        assert.deepEqual(L.view(s, T0 + MIN, c).watch, { kind: '장애', n: 2, left: 1 }); assert.equal(feed(s, T0 + 2 * MIN, [DOWN], c)[0].title, '서버 응답 장애');
        s = fresh(); feed(s, T0, [SLOW, SLOW, SLOW, SLOW, DOWN], c);                                                                        // 느림 4번 뒤 장애 1번 = 느림 5번째로 경고가 이미 났다
        assert.equal(s.phase, 'alerted');
        s = fresh(); feed(s, T0, [SLOW, OK], c); assert.equal(L.view(s, T0 + MIN, c).watch, null);                                            // 방금 값이 정상이면 없다
        assert.equal(L.view(fresh(), T0, c).watch, null);                                                                                   // 아직 한 번도 못 쟀을 때
    });
    await test('★검토: 홈 「지켜보는 중」 — 느림과 장애가 섞여 이어지면 「장애 N분째」라고 하지 않는다 · 남은 횟수대로 실제로 경고가 난다', () => {
        const c = cfg(); let s = fresh(); feed(s, T0, [SLOW, SLOW, DOWN], c);                                                               // 장애는 한 번뿐인데 이어진 것은 3번
        assert.deepEqual(L.view(s, T0 + 2 * MIN, c).watch, { kind: '느림·장애', n: 3, left: 2 });
        assert.deepEqual(feed(s, T0 + 3 * MIN, [DOWN], c), []); assert.deepEqual(L.view(s, T0 + 3 * MIN, c).watch, { kind: '느림·장애', n: 4, left: 1 });
        assert.equal(feed(s, T0 + 4 * MIN, [DOWN], c)[0].title, '서버 응답 장애');                                                           // 장애 3번째 = 이어진 5번째
        s = fresh(); feed(s, T0, [SLOW, SLOW, SLOW, DOWN], c);                                                                              // 느림 3번 뒤 장애 — 1번 더면 「느림」 경고(이어진 5번째)
        assert.deepEqual(L.view(s, T0 + 3 * MIN, c).watch, { kind: '느림·장애', n: 4, left: 1 }); assert.equal(feed(s, T0 + 4 * MIN, [DOWN], c)[0].title, '서버 응답 느림');
        s = fresh(); feed(s, T0, [DOWN, SLOW], c); assert.deepEqual(L.view(s, T0 + MIN, c).watch, { kind: '느림·장애', n: 2, left: 3 });      // 방금이 느림이어도 앞에 장애가 있었다
        s = fresh(); feed(s, T0, [OK, OK, SLOW], c); assert.deepEqual(L.view(s, T0 + 2 * MIN, c).watch, { kind: '느림', n: 1, left: 4 });     // 앞의 정상은 세지 않는다
    });
    await test('★검토: 홈 — 전용 CPU 사용 중에는 「지켜보는 중」 숫자가 없다 · 등급을 막 바꾼 3분은 「세지 않는 중」이라고 알려 준다', () => {
        const c = cfg(), s = upped(c); assert.equal(L.view(s, T0 + 4 * MIN, c).grace, false);                                               // 올린 직후의 쉼은 up 쪽 문장이 맡는다
        for (let i = 4; i <= 12; i++) L.step(s, SLOW, T0 + i * MIN, c);
        assert.equal(L.view(s, T0 + 12 * MIN, c).watch, null); assert.equal(L.view(s, T0 + 12 * MIN, c).grace, false);                       // 올려 둔 동안에는 ask·watch 가 아니라 up 이 말한다
        L.scaled(s, 'down', { ok: true }, T0 + 13 * MIN, c, 'user'); L.step(s, SLOW, T0 + 14 * MIN, c);                                     // 내린 직후의 느림
        const v = L.view(s, T0 + 14 * MIN, c); assert.equal(v.phase, 'normal'); assert.equal(v.lastLevel, 'slow'); assert.equal(v.watch, null); assert.equal(v.grace, true);
        L.step(s, SLOW, T0 + 16 * MIN, c); assert.equal(L.view(s, T0 + 16 * MIN, c).grace, false); assert.deepEqual(L.view(s, T0 + 16 * MIN, c).watch, { kind: '느림', n: 1, left: 4 });
        assert.equal(L.view(fresh(), T0, c).grace, false);
    });
    await test('홈 「경고 중」: 자동으로 올릴 수 있는 가장 이른 때는 알림 글과 같은 때다 · 자동을 안 쓰면 0 · 「그냥 두기」면 다시 물을 때', () => {
        let c = cfg(), s = alerted(c), v = L.view(s, T0 + 3 * MIN, c);
        assert.deepEqual(v.ask, { kind: '장애', since: T0 - MIN, autoAt: T0 + 7 * MIN, reaskAt: 0 });   // 경고 13:02 → 13:07 (알림 글 「13:07 에 자동으로 올립니다」와 같다)
        c = cfg({ AUTO_MODE: 'never' }); s = alerted(c); assert.equal(L.view(s, T0 + 3 * MIN, c).ask.autoAt, 0);
        c = cfg(); s = alerted(c); L.command(s, 'ignore', T0 + 4 * MIN, c);
        assert.deepEqual(L.view(s, T0 + 5 * MIN, c).ask, { kind: '장애', since: T0 - MIN, autoAt: 0, reaskAt: T0 + 34 * MIN });
        assert.equal(L.view(fresh(), T0, c).ask, null);
    });
    await test('★검토: 홈 「경고 중」 — 화면에 적힌 때 전에는 자동으로 올리지 않고, 그때 실제로 올린다(늘 자동 · 밤에만 자동)', () => {
        const ups = (acts) => acts.filter((a) => a.t === 'scale').length;
        let c = cfg(), s = alerted(c), at = L.view(s, T0 + 2 * MIN, c).ask.autoAt;                                                          // 늘 자동: 13:07
        for (let t = T0 + 3 * MIN; t < at; t += MIN) assert.equal(ups(L.step(s, DOWN, t, c)), 0);
        assert.equal(ups(L.step(s, DOWN, at, c)), 1);
        // 밤에만 자동, 22:50 부터 장애 → 경고 22:52. 경고 + 5분(22:57)은 아직 낮 시간대다 — 화면은 23:00 을 말해야 하고 그때 실제로 올린다
        c = cfg({ AUTO_MODE: 'night' }); let N = Date.UTC(2026, 11, 15, 13, 50); s = L.initialState(); s.daily = L.kst(N).day; feed(s, N, [DOWN, DOWN, DOWN], c);
        at = L.view(s, N + 2 * MIN, c).ask.autoAt; assert.equal(at, N + 10 * MIN);
        for (let t = N + 3 * MIN; t < at; t += MIN) { assert.equal(ups(L.step(s, DOWN, t, c)), 0); assert.equal(L.view(s, t, c).ask.autoAt, at); }
        assert.equal(ups(L.step(s, DOWN, at, c)), 1);
        // 밤에만 자동, 06:50 부터 장애 → 경고 06:52, 자동은 06:57 부터인데 06:57~06:59 에 정상이 한 번 끼어 못 올리고 아침이 됐다 → 화면은 「곧」이 아니라 밤 23:00 을 말한다
        N = Date.UTC(2026, 11, 14, 21, 50); s = L.initialState(); s.daily = L.kst(N).day; feed(s, N, [DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, OK, DOWN, DOWN], c);
        assert.equal(s.phase, 'alerted'); assert.equal(L.view(s, N + 6 * MIN, c).ask.autoAt, N + 7 * MIN);                                   // 06:56 에 보면 06:57
        const v = L.view(s, N + 10 * MIN, c); assert.equal(v.ask.autoAt, Date.UTC(2026, 11, 15, 14, 0));                                    // 07:00 에 보면 그날 밤 23:00
        let n = 0; for (let t = N + 10 * MIN; t < v.ask.autoAt; t += MIN) n += ups(L.step(s, DOWN, t, c));
        assert.equal(n, 0); assert.equal(ups(L.step(s, DOWN, v.ask.autoAt, c)), 1);
    });
    await test('홈 「전용 CPU 사용 중」: 올린 때만 내준다 — 언제 내리는지는 calm(연속 정상 N분 / 필요한 분)이 말한다', () => {
        const c = cfg(), s = upped(c), v = L.view(s, T0 + 5 * MIN, c);                // 13:03 에 올림
        assert.deepEqual(v.up, { at: T0 + 3 * MIN }); assert.equal(v.calm.need, c.STABLE_MIN);
        assert.equal(L.view(fresh(), T0, c).up, null);
    });
    await test('홈 숫자: 오늘 확인하지 못한 분 · 서버가 켜진 시각 · 1시간 추가 요금', () => {
        const s = fresh(), c = cfg(); feed(s, T0, [{ ...OK, started: '2026-12-15T03:52:00.000Z' }, OK, OK], c);   // 13:00~13:02 세 번 확인
        const v = L.view(s, T0 + 2 * MIN, c);                                                                    // 13:02 = 오늘 782분째
        assert.equal(v.today.n, 3); assert.equal(v.missedMin, 780); assert.equal(v.bootAt, Date.UTC(2026, 11, 15, 3, 52));   // 13:02 까지 783번 볼 수 있었고 3번 봤다
        assert.equal(v.hourCost, '약 0.06달러(약 90원)'); assert.equal(L.view(fresh(), T0, c).bootAt, 0);
    });
    await test('★검토: 홈 숫자 — 자정을 넘기면 오늘 숫자는 오늘 것만 센다 · 하루를 빠짐없이 봤으면 못 본 분이 0 이다', () => {
        const c = cfg(), D0 = Date.UTC(2026, 11, 15, 14, 50), s = L.initialState(); s.daily = L.kst(D0).day;                               // 23:50 부터
        feed(s, D0, [SLOW, SLOW, OK, OK, OK, OK, OK, OK, OK, OK], c);                                                                       // 23:50~23:59 열 번
        let v = L.view(s, D0 + 9 * MIN, c); assert.deepEqual(v.today, { slow: 2, down: 0, n: 10 }); assert.equal(v.missedMin, 1430);
        feed(s, D0 + 10 * MIN, [OK, DOWN], c); v = L.view(s, D0 + 11 * MIN, c);                                                              // 00:00 · 00:01
        assert.deepEqual(v.today, { slow: 0, down: 1, n: 2 }); assert.equal(v.missedMin, 0);
    });
    await test('재기: 상태 확인 주소의 답에서 서버가 켜진 시각을 읽는다 — 못 읽어도 잰 값은 그대로 쓴다', async () => {
        const mk = (health) => async (u) => (u.endsWith('/api/health') ? health : { status: 200, body: { cancel: async () => {} } });
        const a = await P.probe('https://app.example', 1000, mk({ status: 200, json: async () => ({ status: 'ok', startedAt: '2026-12-15T09:11:35.554Z' }) }));
        assert.equal(a.ok, true); assert.equal(a.started, '2026-12-15T09:11:35.554Z'); assert.equal(a.build, '');   // 버전 표식이 없는 옛 서버
        const v = await P.probe('https://app.example', 1000, mk({ status: 200, json: async () => ({ status: 'ok', startedAt: 'A', build: '4d7c626f' }) })); assert.equal(v.build, '4d7c626f');
        const b = await P.probe('https://app.example', 1000, mk({ status: 200, json: async () => { throw new Error('글자가 깨짐'); } })); assert.equal(b.ok, true); assert.equal(b.started, '');
        const c = await P.probe('https://app.example', 1000, mk({ status: 503, body: { cancel: async () => {} } })); assert.equal(c.ok, false); assert.equal(c.started, '');
    });

    // ── 다른 눈의 검토(2026-12-15 저녁)에서 나온 것 — DESIGN.md 「주기 분석과 브리핑」의 검토 표와 1:1 ──
    await test('★검토: 일이 아직 진행 중이면 한 주 정리가 「일은 없었습니다」라고 하지 않는다', () => {
        const s = alerted(), w = R.weekReport(s, '2026-12-15', T0 + 3 * MIN, cfg()).facts.join(' ');
        assert.match(w, /지금 진행 중인 일이 1번 있습니다/); assert.doesNotMatch(w, /일은 없었습니다/);
        const u = upped(), wu = R.weekReport(u, '2026-12-15', T0 + 30 * MIN, cfg()).facts.join(' '); assert.match(wu, /진행 중인 일이 1번/); assert.doesNotMatch(wu, /일은 없었습니다/);
        const q = fresh(); run(q, T0, 5); assert.match(R.weekReport(q, '2026-12-15', T0 + 5 * MIN, cfg()).facts.join(' '), /경고가 나거나 등급을 바꾼 일은 없었습니다\./);
    });
    await test('★검토: 올려 둔 채 계속 나빠 손으로 내린 뒤 다시 경고가 나면, 새 일은 앞의 일이 끝난 뒤부터다(같은 시간을 두 번 세지 않는다)', () => {
        const s = upped(), c = cfg(); feed(s, T0 + 3 * MIN, new Array(15).fill(DOWN), c);              // 올렸는데도 계속 장애 (13:03~13:17)
        L.scaled(s, 'down', { ok: true }, T0 + 18 * MIN, c, 'user');                                   // 13:18 손으로 내림
        feed(s, T0 + 18 * MIN, new Array(8).fill(DOWN), c);                                            // 쉬는 3분 뒤 다시 경고
        assert.equal(s.phase, 'alerted'); assert.equal(s.incidents.length, 1); assert.equal(s.incidents[0].to, T0 + 18 * MIN);
        assert.equal(s.inc.from, T0 + 18 * MIN);                                                       // 13:00 이 아니다
        L.command(s, 'ignore', T0 + 26 * MIN, c); feed(s, T0 + 26 * MIN, [OK, OK, OK], c);
        const r = R.incidentReport(s, s.incidents[1], T0 + 30 * MIN, c);
        assert.match(r.title, /^12\/15 13:18 ~ 13:28 · 응답 장애$/); assert.match(r.summary, /등급은 바꾸지 않았습니다\.$/);
        assert.equal(r.lines.some((t) => /전용 CPU 로 올림/.test(t)), false);                            // 앞의 일에서 올린 줄이 섞이지 않는다
    });
    await test('★검토: 올렸다가 1분도 안 돼 내려도 「등급은 바꾸지 않았습니다」라고 하지 않는다', () => {
        const s = fresh(), c = cfg(); L.scaled(s, 'up', { ok: true }, T0, c, 'user'); L.scaled(s, 'down', { ok: true }, T0 + 20000, c, 'user');
        assert.equal(s.incidents[0].up, 1); assert.doesNotMatch(R.incidentReport(s, s.incidents[0], T0 + MIN, c).summary, /바꾸지 않았습니다/);
    });
    await test('★검토: 열린 일이 없는데 자동으로 올린 것으로 받아들여지면(답을 못 받은 올리기의 뒤늦은 확인) 「손으로 올림」이라고 하지 않는다', () => {
        const s = fresh(), c = cfg(); L.scaled(s, 'up', { ok: true }, T0, c, 'auto'); assert.equal(s.inc.kind, '자동으로 올림');
        L.scaled(s, 'down', { ok: true }, T0 + 60 * MIN, c, 'auto');
        const r = R.incidentReport(s, s.incidents[0], T0 + 61 * MIN, c); assert.match(r.title, /· 자동으로 올림$/); assert.match(r.summary, /^올린 때부터 내릴 때까지 1시간 0분입니다\. 전용 CPU 1시간 0분/);
    });
    await test('★검토: 정각 직후 주기가 아닌 다른 칸만 바꿔도 그 구간의 정리는 그대로 온다 — 주기를 실제로 바꿨을 때만 지금 구간을 보낸 것으로 친다', () => {
        const s = fresh(), c = cfg(); R.setPrefs(s, { brief: 'hours', every: 3 }, T0); run(s, T0, 119);       // 13:00~14:58
        const mark = s.briefed, r = R.setPrefs(s, { boot: true }, T0 + 120 * MIN);                             // 15:00:00 에 다른 칸만 바꿈
        assert.equal(r.changed, true); assert.equal(s.briefed, mark);
        const a = run(s, T0 + 120 * MIN, 1); assert.equal(a.length, 1); assert.equal(a[0].title, '3시간 정리'); assert.match(a[0].body, /^12~15시:/);
        const t = fresh(); t.prefs.brief = 'twice'; run(t, Date.UTC(2026, 11, 15, 11, 0), 59); R.setPrefs(t, { after: false }, Date.UTC(2026, 11, 15, 12, 0));
        assert.deepEqual(run(t, Date.UTC(2026, 11, 15, 12, 0), 1).map((x) => x.title), ['오늘 정리']);
        const same = fresh(); R.setPrefs(same, { brief: 'hours', every: 3 }, T0); const m2 = same.briefed; run(same, T0, 119);
        assert.equal(R.setPrefs(same, { brief: 'hours', every: 3 }, T0 + 120 * MIN).changed, false); assert.equal(same.briefed, m2);   // 같은 값을 다시 보낸 것도 「바꾼 것」이 아니다
    });
    await test('★검토: 답이 없던 때가 섞인 구간은 「답이 온 것 가운데 가장 느린 값」이라고 밝힌다', () => {
        const s = fresh(), c = cfg(); feed(s, T0, [SLOW, SLOW, DOWN, DOWN, DOWN, OK, OK, OK], c);
        assert.match(R.dayReport(s, '2026-12-15', T0 + 8 * MIN, c).spans[0], /느림 2분 · 장애 3분\), 답이 온 것 가운데 가장 느린 값 4\.2초$/);
        assert.match(R.incidentReport(s, s.incidents[0], T0 + 9 * MIN, c).summary, /나빴던 시간은 5분입니다\. 답이 온 것 가운데 가장 느린 값 4\.2초\./);
        const t = fresh(); feed(t, T0, [SLOW, SLOW, OK], c); assert.match(R.dayReport(t, '2026-12-15', T0 + 3 * MIN, c).spans[0], /\), 가장 느린 값 4\.2초$/);
    });
    await test('★검토: 한 주 정리는 재는 내내 답이 없던 시간대를 가장 나빴던 시간대로 꼽는다(건너뛰지 않는다)', () => {
        const s = fresh(), c = cfg({ AUTO_MODE: 'never' }); run(s, T0, 120, DOWN, c); run(s, T0 + 120 * MIN, 180, OKB, c);   // 13~15시 무응답, 15~18시 정상
        assert.match(R.weekReport(s, '2026-12-15', T0 + 300 * MIN, c).facts.join(' '), /가장 나빴던 시간대는 12\/15 \(화\) 12~15시입니다\(한 번도 답이 없었습니다\)/);
    });
    await test('★검토: 자정을 넘긴 나쁜 구간은 걸친 두 날 모두에 보인다', () => {
        const s = fresh(), c = cfg({ AUTO_MODE: 'never' }), N = Date.UTC(2026, 11, 15, 14, 56);        // 12/15 23:56 KST
        run(s, N, 14, DOWN, c); run(s, N + 14 * MIN, 5, OKB, c);                                        // 23:56~00:09 장애
        const d15 = R.dayReport(s, '2026-12-15', N + DAY, c), d16 = R.dayReport(s, '2026-12-16', N + 30 * MIN, c);
        assert.equal(d15.spans.length, 1); assert.equal(d16.spans.length, 1); assert.match(d16.spans[0], /^23:56~00:09 응답이 나빴습니다 — 14분/); assert.equal(d16.down, 10);
    });
    await test('★검토: 한 주 정리 알림은 자료가 있을 때도 문장마다 마침표로 끊긴다', () => {
        const s = L.initialState(), c = cfg(); s.prefs.brief = 'weekly'; s.daily = '2026-12-20';
        run(s, Date.UTC(2026, 11, 20, 3, 0), 60);                                                       // 12/20(일) 12시대
        const body = run(s, Date.UTC(2026, 11, 21, 0, 0), 1)[0].body;                                   // 12/21(월) 09:00
        assert.match(body, /지난 한 주\(12\/14 \(월\) ~ 12\/20 \(일\)\): 잰 동안은 내내 정상이었습니다\. 평균 응답 0\.03초 · 가장 느렸던 응답 0\.03초\(12\/20 \(일\) 12시대\)\. 응답이 가장 나빴던 시간대는/);
        assert.doesNotMatch(body, /초 응답이|초\) 응답이/);
    });
    await test('★검토: 통째로 못 잰 날도 그 사이에 끼어 있으면 날 목록에 남는다(「그날은 못 쟀다」가 사라지지 않는다)', () => {
        const s = fresh(), c = cfg(); run(s, T0, 30); run(s, T0 + 2 * DAY, 30);                          // 12/15 와 12/17 만 잼
        const r = R.report(s, T0 + 2 * DAY + HOUR, c);
        assert.deepEqual(r.days.map((d) => d.label), ['12/17 (목)', '12/16 (수)', '12/15 (화)']); assert.equal(r.days[1].headline, '잰 기록이 없습니다');
    });
    await test('★검토: 화면 상태는 방금 잰 값의 등급을 함께 준다 — 경고 전의 느림·무응답과 한 번도 못 잰 것이 「정상」으로 보이지 않게', () => {
        const s = fresh(), c = cfg(); assert.equal(L.view(s, T0, c).lastLevel, ''); assert.equal(L.view(s, T0 + 600 * MIN, c).stale, false);
        feed(s, T0, [DOWN]); assert.equal(L.view(s, T0, c).lastLevel, 'down'); assert.equal(s.phase, 'normal');
        feed(s, T0 + MIN, [OK]); assert.equal(L.view(s, T0 + MIN, c).lastLevel, 'ok');
    });

    // ── 서버가 알려 주는 것: 접속 · 요청 · 보낸 알림 (DESIGN.md 「서버가 알려 주는 것 (2단계)」 — 그 절의 표와 1:1) ──
    const sum1 = (o) => ({ since: 'A', req: 0, slow: 0, visits: {}, pushes: [], ...o });
    await test('받아 올 차례: 10분 칸이 바뀐 뒤 첫 확인 때만 — 한 번도 안 받았으면 바로', () => {
        assert.equal(T.due(T.emptySrv(), T0), true);
        assert.equal(T.due({ tried: T0 + 5000 }, T0 + 9 * MIN + 58000), false); assert.equal(T.due({ tried: T0 + 5000 }, T0 + 10 * MIN + 2000), true);
        assert.equal(T.due({ tried: T0 + 9 * MIN }, T0 + 10 * MIN), true);                                // 못 받고 넘어간 칸은 다음 칸에서 다시
    });
    await test('★요청 수: 처음 받은 값은 기준만 잡고 버린다 — 다음부터 앞 값과의 차이를 그 사이 시간대에 더한다', () => {
        const srv = T.emptySrv(); T.absorb(srv, sum1({ req: 5000, slow: 7 }), T0);
        assert.deepEqual(srv.hours, {}); assert.equal(srv.req, 5000); assert.equal(srv.at, T0); assert.equal(srv.err, '');
        T.absorb(srv, sum1({ req: 5300, slow: 8 }), T0 + 10 * MIN); T.absorb(srv, sum1({ req: 5350, slow: 8 }), T0 + 20 * MIN);
        assert.deepEqual(srv.hours, { '2026-12-15T13': { r: 350, q: 1, m: 20 } });
    });
    await test('★요청 수: 정각에 받은 차이는 방금 끝난 시간대에 담기고, 정각을 걸친 차이는 두 시간대에 시간 길이만큼 나뉜다(합은 그대로)', () => {
        const srv = T.emptySrv(); T.absorb(srv, sum1({ req: 100 }), T0 - 10 * MIN); T.absorb(srv, sum1({ req: 160 }), T0); T.absorb(srv, sum1({ req: 200 }), T0 + 10 * MIN);
        assert.deepEqual(srv.hours, { '2026-12-15T12': { r: 60, q: 0, m: 10 }, '2026-12-15T13': { r: 40, q: 0, m: 10 } });
        const two = T.emptySrv(); T.absorb(two, sum1({ req: 100 }), T0 - 10 * MIN); T.absorb(two, sum1({ req: 401, slow: 3 }), T0 + 20 * MIN);   // 12:50~13:20 — 12시대 10분 · 13시대 20분
        assert.deepEqual(two.hours, { '2026-12-15T12': { r: 100, q: 1, m: 10 }, '2026-12-15T13': { r: 201, q: 2, m: 20 } });
    });
    await test('★요청 수: 서버가 다시 떴으면(뜬 때가 바뀌거나 센 값이 줄면) 받은 값이 곧 차이다 — 음수가 되지 않고, 뜬 때부터만 받아 온 것으로 친다', () => {
        const srv = T.emptySrv(); T.absorb(srv, sum1({ req: 9000, slow: 5 }), T0);
        T.absorb(srv, sum1({ since: 'B', req: 120, slow: 1 }), T0 + 10 * MIN); assert.deepEqual(srv.hours['2026-12-15T13'], { r: 120, q: 1, m: 10 }); assert.equal(srv.since, 'B');   // 뜬 때를 못 읽으면 앞에 받은 때부터
        T.absorb(srv, sum1({ since: 'B', req: 50, slow: 0 }), T0 + 20 * MIN); assert.deepEqual(srv.hours['2026-12-15T13'], { r: 170, q: 1, m: 20 });   // 뜬 때는 같은데 값이 줄었다 — 차이를 음수로 넣지 않는다
        const iso = T.emptySrv(); T.absorb(iso, sum1({ req: 9000 }), T0);
        T.absorb(iso, sum1({ since: new Date(T0 + 6 * MIN).toISOString(), req: 80 }), T0 + 10 * MIN); assert.deepEqual(iso.hours['2026-12-15T13'], { r: 80, q: 0, m: 4 });   // 13:06 에 떴다 — 그 앞 6분은 모른다
    });
    await test('★요청 수: 몇십 분 못 받다가 받으면 그 차이를 그 사이 시간대에 나눠 담고, 3시간 넘게 못 받았으면 버린다(모르는 시간대 모양을 지어내지 않는다)', () => {
        const srv = T.emptySrv(); T.absorb(srv, sum1({ req: 100 }), T0); T.absorb(srv, sum1({ req: 400 }), T0 + 30 * MIN); T.absorb(srv, sum1({ req: 800 }), T0 + 70 * MIN);   // 13:30~14:10 을 한 번에
        assert.deepEqual(srv.hours, { '2026-12-15T13': { r: 600, q: 0, m: 60 }, '2026-12-15T14': { r: 100, q: 0, m: 10 } });
        T.absorb(srv, sum1({ req: 90000 }), T0 + 251 * MIN); assert.equal(srv.req, 90000);                 // 181분 만에 — 버린다
        for (const h of ['15', '16', '17']) assert.equal(srv.hours['2026-12-15T' + h], undefined);
        T.absorb(srv, sum1({ req: 90100 }), T0 + 261 * MIN); assert.deepEqual(srv.hours['2026-12-15T17'], { r: 100, q: 0, m: 10 });
        const back = T.emptySrv(); T.absorb(back, sum1({ req: 100 }), T0); T.absorb(back, sum1({ req: 300 }), T0 - 15 * MIN); assert.deepEqual(back.hours, {});   // 시계가 뒤로 갔다 — 담지 않는다(받아 온 분이 음수가 되지 않는다)
    });
    await test('★접속 수: 서버가 센 값을 그대로 덮어쓰고, 서버가 칸을 안 만든 지난 시간은 「0번」이다(자료 없음이 아니다) — 아직 오지 않은 시간·꼴이 다른 값은 건드리지 않는다', () => {
        const srv = T.emptySrv(); T.absorb(srv, sum1({ visits: { '2026-12-15': { '12': 41, '13': 5 }, '2026-12-14': { '23': 7 } } }), T0);
        assert.equal(srv.hours['2026-12-15T03'].v, 0); assert.equal(srv.hours['2026-12-15T12'].v, 41); assert.equal(srv.hours['2026-12-15T14'], undefined); assert.equal(srv.hours['2026-12-14T05'].v, 0);
        T.absorb(srv, sum1({ visits: { '2026-12-15': { '11': 4.9, '13': 57, '24': 9, '7': 3, '09': -2, '10': 'x', '12': null }, 'bad': { '01': 1 }, '2026-12-16': { '01': 5 }, '2026-12-14': null, '__proto__': { '01': 1 } } }), T0 + 10 * MIN);
        const v = (k) => srv.hours[k] && srv.hours[k].v;
        assert.equal(v('2026-12-15T13'), 57); assert.equal(v('2026-12-15T11'), 4); assert.equal(v('2026-12-15T12'), 41); assert.equal(v('2026-12-15T09'), 0); assert.equal(v('2026-12-15T10'), 0); assert.equal(v('2026-12-14T23'), 7);
        assert.equal(Object.keys(srv.hours).length, 14 + 24); assert.equal(Object.keys(srv.hours).some((k) => !/^2026-12-1[45]T\d\d$/.test(k)), false); assert.equal({}.polluted, undefined);
    });
    await test('요청 수 칸이 숫자가 아니면(글자·null) 요청 수는 건드리지 않고 접속·알림만 받는다 — null 을 0 으로 읽지 않는다', () => {
        const srv = T.emptySrv(); T.absorb(srv, sum1({ req: 100 }), T0); T.absorb(srv, { since: 'A', req: 'many', slow: null, visits: { '2026-12-15': { '13': 3 } }, pushes: [] }, T0 + 10 * MIN);
        assert.equal(srv.req, 100); assert.deepEqual(srv.hours['2026-12-15T13'], { v: 3 });
        T.absorb(srv, { since: 'A', req: null, slow: null, pushes: [] }, T0 + 20 * MIN); assert.equal(srv.req, 100);
        T.absorb(srv, sum1({ req: 160 }), T0 + 30 * MIN); assert.deepEqual(srv.hours['2026-12-15T13'], { v: 3, r: 60, q: 0, m: 10 });   // 기준은 마지막으로 제대로 받은 값
    });
    await test('보낸 알림: 받을 때마다 합치되 같은 알림은 한 번만 · 제목은 60자 · 8일이 지난 것은 버린다', () => {
        const srv = T.emptySrv(), p = (i) => ({ at: T0 + i * MIN, title: '알림' + i, count: 10 + i, missed: i ? 1 : null });
        T.absorb(srv, sum1({ pushes: [p(1), p(0)] }), T0 + 2 * MIN); T.absorb(srv, sum1({ pushes: [p(2), p(1), null, { title: 'at 없음' }, { at: T0 + 3 * MIN, title: '가'.repeat(99), count: 'x' }] }), T0 + 12 * MIN);
        assert.deepEqual(srv.pushes.map((x) => x.title), ['알림0', '알림1', '알림2', '가'.repeat(60)]); assert.deepEqual(srv.pushes[0], { at: T0, title: '알림0', count: 10, missed: null }); assert.equal(srv.pushes[3].count, 0);
        T.absorb(srv, sum1({ pushes: [p(8 * 1440 - 5)] }), T0 + 8 * DAY); assert.deepEqual(srv.pushes.map((x) => x.title), ['알림1', '알림2', '가'.repeat(60), '알림11515']); assert.equal(srv.pushFrom, 0);
    });
    await test('★보낸 알림: 300건을 넘으면 오래된 것부터 지우고, 지워진 날은 보낸 알림 수를 「0번」이라고 하지 않는다(모른다고 한다)', () => {
        const srv = T.emptySrv(), day2 = T0 + DAY;
        T.absorb(srv, sum1({ visits: { '2026-12-15': { '13': 9 } }, pushes: Array.from({ length: 30 }, (_, i) => ({ at: T0 + i * MIN, title: '첫날' + i, count: 1 })) }), T0 + 40 * MIN);
        T.absorb(srv, sum1({ visits: { '2026-12-16': { '13': 9 } }, pushes: Array.from({ length: 290 }, (_, i) => ({ at: day2 + i * MIN, title: '둘째 날' + i, count: 1 })) }), day2 + 300 * MIN);
        assert.equal(srv.pushes.length, 300); assert.equal(srv.pushFrom, T0 + 20 * MIN); assert.equal(srv.pushes[0].title, '첫날20');
        const d1 = T.dayTraffic(srv, '2026-12-15'), d2 = T.dayTraffic(srv, '2026-12-16');
        assert.equal(d1.pushKnown, false); assert.match(d1.facts.join(' '), /이 날 보낸 알림 기록은 오래되어 일부가 지워졌습니다/); assert.equal(d2.pushKnown, true); assert.equal(d2.pushes.length, 290);
    });
    await test('★보낸 알림: 서버가 발송 이력을 못 읽었으면(null) 갖고 있던 목록은 두고, 그 무렵의 정리에 「빠져 있을 수 있다」고 말한다', () => {
        const srv = T.emptySrv(); T.absorb(srv, sum1({ pushes: [{ at: T0, title: '가', count: 1 }] }), T0); T.absorb(srv, sum1({ pushes: null }), T0 + 10 * MIN);
        assert.equal(srv.pushErr, true); assert.equal(srv.pushes.length, 1);
        const d = T.dayTraffic(srv, '2026-12-15'); assert.match(d.facts.join(' '), /⚠서버가 알림 발송 이력을 읽지 못해/); assert.equal(d.pushKnown, false);
        assert.doesNotMatch(T.dayTraffic(srv, '2026-12-10').facts.join(' '), /발송 이력/);                  // 서버가 주는 것은 최근 48시간뿐 — 오래된 날의 정리에는 붙이지 않는다
        T.absorb(srv, sum1({}), T0 + 20 * MIN); assert.equal(srv.pushErr, false); assert.equal(T.dayTraffic(srv, '2026-12-15').pushKnown, true);
    });
    await test('시간대별 값은 8일치(192칸)만 남긴다', () => {
        const srv = T.emptySrv();
        for (let d = 1; d <= 9; d++) T.absorb(srv, { pushes: [], visits: { [`2026-12-0${d}`]: Object.fromEntries(Array.from({ length: 24 }, (_, h) => [String(h).padStart(2, '0'), 1])) } }, T0);
        assert.equal(Object.keys(srv.hours).length, 192); assert.equal(srv.hours['2026-12-01T23'], undefined); assert.deepEqual(srv.hours['2026-12-02T00'], { v: 1 });
    });
    await test('★받아 오기 상태 한 줄: 받은 적 없음 · 받음 · 못 받음(까닭과 마지막으로 받은 때) — 까닭이 안 적혀 있어도 25분 넘게 못 받았으면 「받지 못함」', () => {
        assert.deepEqual(T.srvView(T.emptySrv(), T0), { ok: false, text: '아직 받아 온 적이 없습니다(10분마다 받아 옵니다)' });
        assert.deepEqual(T.srvView({ ...T.emptySrv(), at: T0, tried: T0 }, T0 + 25 * MIN), { ok: true, text: '10분마다 · 마지막으로 받은 때 12/15 13:00' });
        assert.deepEqual(T.srvView({ ...T.emptySrv(), at: T0, tried: T0 + 10 * MIN, err: '서버 응답 502' }, T0 + 11 * MIN), { ok: false, text: '⚠받지 못함 — 서버 응답 502 · 마지막으로 받은 때 12/15 13:00' });
        assert.deepEqual(T.srvView({ ...T.emptySrv(), at: T0, tried: T0 + 20 * MIN }, T0 + 26 * MIN), { ok: false, text: '⚠받지 못함 — 까닭이 기록되지 않았습니다 · 마지막으로 받은 때 12/15 13:00' });
        assert.deepEqual(T.srvView({ ...T.emptySrv(), err: '서버 응답이 느리거나 없어 받아 오지 않았습니다' }, T0), { ok: false, text: '⚠받지 못함 — 서버 응답이 느리거나 없어 받아 오지 않았습니다 · 마지막으로 받은 때 없음' });
    });
    /** 12/15 가짜 자료(13:10 까지 받음): 12시대 접속 60 · 13시대 420 · 13:00 에 알림 하나 · 13:00~13:10 요청 12,400건. */
    const busy = () => { const srv = T.emptySrv(); T.absorb(srv, sum1({ req: 1000 }), T0);
        T.absorb(srv, sum1({ req: 13400, slow: 4, visits: { '2026-12-15': { '12': 60, '13': 420 } }, pushes: [{ at: T0, title: '풍랑경보 발효', count: 760, missed: 3 }] }), T0 + 10 * MIN); return srv; };
    /** 같은 자료를 14:00 까지 10분마다 받은 것(요청은 10분에 100건씩). */
    const full = () => { const srv = busy(); for (let i = 2; i <= 6; i++) T.absorb(srv, sum1({ req: 13400 + (i - 1) * 100, slow: 4, visits: { '2026-12-15': { '12': 60, '13': 420 } }, pushes: [] }), T0 + i * 10 * MIN); return srv; };
    await test('★하루 정리: 접속 합계·가장 붐빈 시간·요청·보낸 알림(앞·그·다음 시간대의 접속을 차례로)을 말한다 — 아직 오지 않은 시간과 못 받은 요청 수는 0 이 아니라 null', () => {
        const t = T.dayTraffic(busy(), '2026-12-15');
        assert.equal(t.have, true); assert.equal(t.visits[13], 420); assert.equal(t.visits[5], 0); assert.equal(t.visits[14], null); assert.equal(t.reqs[13], 12400); assert.equal(t.reqs[12], null); assert.equal(t.cover[13], 10);
        assert.equal(t.totalVisits, 480); assert.deepEqual(t.peak, { hour: 13, visits: 420 }); assert.equal(t.totalReqs, 12400); assert.equal(t.totalSlow, 4); assert.equal(t.pushKnown, true);
        assert.deepEqual(t.facts, ['접속 480번 · 가장 붐빈 시간 13시대(420번).', '요청 12,400건 · 그 가운데 3초 넘게 걸린 요청 4건(받아 온 10분치).', '알림을 1번 보냈습니다(13:00 「풍랑경보 발효」).']);
        assert.deepEqual(t.pushes, [{ hm: '13:00', title: '풍랑경보 발효', count: 760, text: '알림 「풍랑경보 발효」 760명에게 보냄(못 받은 기기 3) — 접속: 12시대 60번 · 13시대 420번' }]);   // 옛 서버(opened 칸 없음)면 누른 수 칸도 없다
        assert.deepEqual(t.lines, [{ at: T0, text: '13:00 알림 「풍랑경보 발효」 760명에게 보냄(못 받은 기기 3) — 접속: 12시대 60번 · 13시대 420번' }]);
        assert.equal(T.trafficLine(t), ' 접속 480번(가장 붐빈 13시대 420번). 알림 1번 보냄.');
        const next = full(); T.absorb(next, sum1({ req: 14000, slow: 4, visits: { '2026-12-15': { '12': 60, '13': 420, '14': 380 } }, pushes: [] }), T0 + 70 * MIN);
        assert.match(T.dayTraffic(next, '2026-12-15').pushes[0].text, / — 접속: 12시대 60번 · 13시대 420번 · 14시대 380번$/);
    });
    await test('★하루 정리: 서버 자료가 없는 날은 「접속 0번」이라고 하지 않는다(아무 말도 붙이지 않는다) — 서버가 「아무도 안 왔다」고 알려 준 날은 0번이라고 한다', () => {
        for (const srv of [undefined, T.emptySrv(), busy()]) {
            const t = T.dayTraffic(srv, '2026-12-13'); assert.equal(t.have, false); assert.deepEqual(t.facts, []); assert.equal(t.peak, null); assert.equal(T.trafficLine(t), ''); assert.equal(t.visits.every((v) => v === null), true);
        }
        const s = fresh(), c = cfg(); run(s, T0, 60);
        assert.deepEqual(R.dayReport(s, '2026-12-15', T0 + 59 * MIN, c).facts, R.dayReport(s, '2026-12-15', T0 + 59 * MIN, c, T.emptySrv()).facts);
        assert.doesNotMatch(R.dayLine(R.dayReport(s, '2026-12-15', T0 + 59 * MIN, c)), /접속/);
        const quiet = T.emptySrv(); T.absorb(quiet, sum1({ visits: { '2026-12-15': {} } }), T0);
        const z = T.dayTraffic(quiet, '2026-12-15'); assert.equal(z.have, true); assert.deepEqual(z.facts, ['접속 0번.']); assert.equal(z.visits[13], 0); assert.equal(T.trafficLine(z), '');
    });
    await test('하루 정리에 접속·알림이 붙고, 있었던 일 목록에 보낸 알림이 시간 순서로 끼어든다', () => {
        const s = fresh(), c = cfg(); run(s, T0 - 5 * MIN, 5); run(s, T0, 3, DOWN); run(s, T0 + 3 * MIN, 10);
        const r = R.dayReport(s, '2026-12-15', T0 + 12 * MIN, c, busy());
        assert.equal(r.traffic.totalVisits, 480); assert.equal(r.facts.includes('접속 480번 · 가장 붐빈 시간 13시대(420번).'), true);
        assert.match(r.lines.join('\n'), /13:00 알림 「풍랑경보 발효」 760명에게 보냄/); assert.equal(r.lines.findIndex((t) => /^13:00 알림/.test(t)) < r.lines.findIndex((t) => /경고 보냄/.test(t)), true);
        assert.match(R.dayLine(r), /접속 480번\(가장 붐빈 13시대 420번\)\. 알림 1번 보냄\.$/);
    });
    await test('★몇 시간 정리: 방금 끝난 구간의 접속·요청이 붙는다 — 끝까지 받지 못했으면 어디까지의 값인지 밝히고, 그 구간 자료가 없으면 붙이지 않는다', () => {
        assert.equal(T.rangeTraffic(full(), T0 + HOUR, 1), ' 접속 420번 · 요청 12,900건.'); assert.equal(T.rangeTraffic(full(), T0 + HOUR, 2), ' 접속 480번 · 요청 12,900건(받아 온 60분치).');
        const part = busy();                                                                               // 13:10 뒤로 못 받았다(붐벼서 느려진 경우가 이렇다)
        assert.equal(T.rangeTraffic(part, T0 + HOUR, 1), ' 접속 420번(13:10 까지 받은 값) · 요청 12,400건(받아 온 10분치).');
        assert.equal(T.rangeTraffic(part, T0, 1), ' 접속 60번.'); assert.equal(T.rangeTraffic(part, T0 - 2 * DAY, 3), ''); assert.equal(T.rangeTraffic(undefined, T0, 1), '');
        assert.equal(T.rangeTraffic(part, T0 + DAY, 1), '');                                               // 아직 오지 않은 구간
        const s = fresh(), c = cfg(); run(s, T0, 60);
        assert.match(R.rangeLine(s, T0 + HOUR, 1, c, full()), /^13~14시: 정상\. .* 접속 420번 · 요청 12,900건\.$/); assert.doesNotMatch(R.rangeLine(s, T0 + HOUR, 1, c), /접속/);
    });
    await test('한 주 정리: 날마다의 접속 합계(자료 없는 날은 null)와 요일 × 3시간 접속 칸, 가장 붐빈 칸을 말한다', () => {
        const s = fresh(), c = cfg(); run(s, T0, 60);
        const w = R.weekReport(s, '2026-12-15', T0 + HOUR, c, busy());
        assert.deepEqual(w.rows.map((r) => r.visits), [null, null, null, null, null, null, 480]);
        assert.equal(w.visits.have, true); assert.equal(w.visits.top, 480); assert.deepEqual(w.visits.grid[6].slots, [0, 0, 0, 0, 480, null, null, null]); assert.equal(w.visits.grid[6].label, '12/15 (화)');
        assert.equal(w.facts.includes('접속이 가장 많았던 시간대는 12/15 (화) 12~15시입니다(480번).'), true);
        const none = R.weekReport(s, '2026-12-15', T0 + HOUR, c); assert.equal(none.visits.have, false); assert.doesNotMatch(none.facts.join(' '), /접속/);
    });
    await test('★새 버전을 올리며 다시 시작하던 때(앞 10분)의 느림·장애를 따로 짚는다 — 숫자는 그대로 두고, 「새 버전 배포」로 확인된 다시 시작만 짚는다', () => {
        const c = cfg(), o = (started, build) => ({ ...OKB, started, build }), near = (b2) => { const s = fresh(); run(s, T0, 58, o('A', 'v1')); run(s, T0 + 58 * MIN, 3, DOWN); run(s, T0 + 61 * MIN, 5, o('B', b2)); return s; };   // 13:58~14:00 장애, 14:01 에 다시 뜬 것을 봄
        const r = R.dayReport(near('v2'), '2026-12-15', T0 + 65 * MIN, c);
        assert.equal(r.headline, '느림 0분 · 장애 3분이 있었습니다'); assert.deepEqual(r.boots, ['14:01']);
        assert.equal(r.facts.includes('위 느림·장애 가운데 3분은 새 버전을 올리며 서버가 다시 시작하던 때(14:01 앞 10분)에 있었습니다.'), true);
        assert.doesNotMatch(R.dayReport(near('v1'), '2026-12-15', T0 + 65 * MIN, c).facts.join(' '), /다시 시작하던 때/);   // 같은 버전 그대로 다시 떴다 — 장애가 먼저일 수 있다
        assert.doesNotMatch(R.dayReport(near(''), '2026-12-15', T0 + 65 * MIN, c).facts.join(' '), /다시 시작하던 때/);     // 까닭을 모른다
        const far = fresh(); run(far, T0, 1, o('A', 'v1')); run(far, T0 + MIN, 22, DOWN, cfg({ AUTO_MODE: 'never' })); run(far, T0 + 23 * MIN, 27, o('A', 'v1')); run(far, T0 + 50 * MIN, 5, o('B', 'v2'));   // 13:01~13:22 장애, 26분 뒤 13:50 에 새 버전
        const f = R.dayReport(far, '2026-12-15', T0 + 55 * MIN, c); assert.deepEqual(f.boots, ['13:50']); assert.doesNotMatch(f.facts.join(' '), /다시 시작하던 때/);
        const up = fresh(); run(up, T0, 1, o('A', 'v1')); run(up, T0 + MIN, 3, DOWN); L.scaled(up, 'up', { ok: true }, T0 + 4 * MIN, c, 'user'); run(up, T0 + 4 * MIN, 3, o('B', 'v1'));   // 장애 → 올림 → 그 때문에 다시 시작
        const u = R.dayReport(up, '2026-12-15', T0 + 7 * MIN, c); assert.equal(up.bootWhy[T0 + 4 * MIN], 'grade'); assert.doesNotMatch(u.facts.join(' '), /다시 시작하던 때/);
    });
    await test('★다시 시작한 까닭: 서버의 버전 표식이 바뀌었으면 「새 버전 배포」, 그대로면 「같은 버전 그대로 다시 뜸」 — 표식을 모르면 까닭을 지어내지 않는다', () => {
        const s = fresh(), at = (i) => T0 + i * MIN, o = (started, build) => ({ ...OK, started, build });
        feed(s, at(0), [o('A', ''), o('B', '')]); assert.equal(s.log[s.log.length - 1].text.slice(12), '서버가 다시 시작됨'); assert.deepEqual(s.bootWhy, {});   // 표식이 없는 옛 서버
        feed(s, at(2), [o('C', 'v1')]); assert.equal(s.log[s.log.length - 1].text.slice(12), '서버가 다시 시작됨'); assert.deepEqual(s.bootWhy, {});                 // 앞의 표식을 모른다 — 비교할 수 없다
        feed(s, at(3), [o('D', 'v2')]); assert.equal(s.log[s.log.length - 1].text.slice(12), '서버가 다시 시작됨 — 새 버전 배포');
        feed(s, at(4), [o('E', 'v2')]); assert.equal(s.log[s.log.length - 1].text.slice(12), '서버가 다시 시작됨 — 같은 버전 그대로 다시 뜸(새 버전을 올린 것이 아닙니다)');
        feed(s, at(5), [o('E', ''), o('F', '')]); assert.equal(s.build, 'v2');                              // 표식을 못 읽은 분에는 앞 값을 그대로 둔다(까닭은 말하지 않는다)
        assert.deepEqual(s.bootWhy, { [at(3)]: 'deploy', [at(4)]: 'same' }); assert.equal(s.boots.length, 5);
        s.prefs.boot = true; const a = feed(s, at(7), [o('G', 'v3')]); assert.match(a[0].body, /^13:07 에 서버가 다시 시작한 것을 확인했습니다\(새 버전 배포\)\. 지금 응답은/);
    });
    await test('다시 시작한 까닭: 감시자가 방금 등급을 바꿔 생긴 재시작은 「감시자가 등급을 바꿈」 — 그 사이에 새 버전이 올라왔으면 「새 버전 배포」가 먼저다', () => {
        const mk = () => { const s = fresh(); feed(s, T0, [{ ...OK, started: 'A', build: 'v1' }]); L.scaled(s, 'up', { ok: true }, T0 + MIN, cfg(), 'user'); return s; };
        const g = mk(); L.step(g, { ...OK, started: 'B', build: 'v1' }, T0 + 2 * MIN, cfg()); assert.equal(g.bootWhy[T0 + 2 * MIN], 'grade'); assert.match(g.log[g.log.length - 1].text, /서버가 다시 시작됨 — 감시자가 등급을 바꿈$/);
        const d = mk(); L.step(d, { ...OK, started: 'B', build: 'v2' }, T0 + 2 * MIN, cfg()); assert.equal(d.bootWhy[T0 + 2 * MIN], 'deploy');
        // 유예(3분)가 지난 뒤에 떴거나 올리기 요청의 답을 못 받은 채로 다시 떠도 「감시자가 등급을 바꿈」이다 — 10분이 지나 다시 뜨면 그때는 「같은 버전 그대로 다시 뜸」
        const late = mk(); L.step(late, { ...OK, started: 'B', build: 'v1' }, T0 + 9 * MIN, cfg()); assert.equal(late.bootWhy[T0 + 9 * MIN], 'grade');
        const later = mk(); L.step(later, { ...OK, started: 'B', build: 'v1' }, T0 + 12 * MIN, cfg()); assert.equal(later.bootWhy[T0 + 12 * MIN], 'same');
        const lost = fresh(); feed(lost, T0, [{ ...OK, started: 'A', build: 'v1' }]); lost.upTry = { at: T0 + MIN }; L.step(lost, { ...OK, started: 'B', build: 'v1' }, T0 + 2 * MIN, cfg()); assert.equal(lost.bootWhy[T0 + 2 * MIN], 'grade');
    });
    await test('★다시 시작한 까닭이 정리 문장에 붙는다 — 하나면 그 까닭, 여럿이면 까닭별 횟수, 하나도 모르면 붙이지 않는다', () => {
        const c = cfg(), s = fresh(), o = (started, build) => ({ ...OKB, started, build });
        run(s, T0, 5, o('A', 'v1')); run(s, T0 + 5 * MIN, 5, o('B', 'v2'));
        const one = R.dayReport(s, '2026-12-15', T0 + 10 * MIN, c);
        assert.equal(one.facts.includes('서버가 1번 다시 시작했습니다(13:05 새 버전 배포).'), true); assert.match(R.dayLine(one), / 서버 다시 시작 1번\(새 버전 배포\)\./);
        assert.match(R.rangeLine(s, T0 + HOUR, 1, c), / 서버 다시 시작 1번\(새 버전 배포\)\./);
        run(s, T0 + 10 * MIN, 5, o('C', 'v2')); run(s, T0 + 15 * MIN, 5, o('D', 'v3')); run(s, T0 + 20 * MIN, 1, o('D', '')); run(s, T0 + 21 * MIN, 5, o('E', ''));
        const many = R.dayReport(s, '2026-12-15', T0 + 26 * MIN, c);
        assert.equal(many.facts.includes('서버가 4번 다시 시작했습니다(13:05 새 버전 배포, 13:10 같은 버전 그대로 다시 뜸, 13:15 새 버전 배포, 13:21).'), true);
        assert.match(R.dayLine(many), / 서버 다시 시작 4번\(새 버전 배포 2 · 같은 버전 그대로 다시 뜸 1 · 까닭 모름 1\)\./);
        assert.match(R.weekReport(s, '2026-12-15', T0 + 26 * MIN, c).facts.join(' '), /서버가 4번 다시 시작했습니다\(새 버전 배포 2 · 같은 버전 그대로 다시 뜸 1 · 까닭 모름 1\)\./);
        const old = fresh(); delete old.bootWhy; delete old.build; run(old, T0, 3, o('A', '')); run(old, T0 + 3 * MIN, 3, o('B', ''));   // 까닭 칸이 없는 옛 저장분
        assert.match(R.dayLine(R.dayReport(old, '2026-12-15', T0 + 6 * MIN, c)), / 서버 다시 시작 1번\. /); assert.match(R.rangeLine(old, T0 + HOUR, 1, c), / 서버 다시 시작 1번\./);
    });
    await test('다시 시작한 까닭은 다시 시작 목록과 함께 60건까지만 남는다(목록에서 밀려난 때의 까닭은 같이 버린다)', () => {
        const s = fresh(); for (let i = 0; i < 70; i++) L.step(s, { ...OK, started: 'S' + i, build: 'v' + i }, T0 + i * MIN, cfg());
        assert.equal(s.boots.length, 60); assert.equal(Object.keys(s.bootWhy).length, 60); assert.equal(s.bootWhy[T0 + 9 * MIN], undefined); assert.equal(s.bootWhy[T0 + 69 * MIN], 'deploy');
    });
    await test('서명(감시자 → 서버): 머리말 둘을 만들고, 같은 열쇠의 공개 열쇠로 확인된다 — 글이 한 글자만 달라도 안 맞는다', async () => {
        const keys = await W.newKeys(), h = await W.signLink(keys, T0, 'GET', '/api/watchdog/summary');
        assert.deepEqual(Object.keys(h), ['X-Wd-Time', 'X-Wd-Sig']); assert.equal(h['X-Wd-Time'], String(T0)); assert.equal(Buffer.from(h['X-Wd-Sig'], 'base64url').length, 64);
        const pub = await crypto.subtle.importKey('raw', Buffer.from(keys.publicKey, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        const ok = (text) => crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, Buffer.from(h['X-Wd-Sig'], 'base64url'), new TextEncoder().encode(text));
        assert.equal(await ok(`seagnal-watchdog-link\n${T0}\nGET\n/api/watchdog/summary`), true); assert.equal(await ok(`seagnal-watchdog-link\n${T0 + 1}\nGET\n/api/watchdog/summary`), false);
    });

    // ───────────── 고른 기능 1단계(2026-12-16 — watchdog/DESIGN.md 「고른 기능 1단계 — 알림·설정·올려 둘 시간」) ─────────────
    const pushes = (acts) => acts.filter((a) => a.t === 'push');
    const OKF = { ok: true, ms: 40 };
    /** 이번 달 전용 CPU 시간을 넣어 둔 평소 상태(감시 정상은 오늘 이미 보냄). 10달러 = 약 155시간(9,302분) */
    const spent = (min, now = T0) => { const s = fresh(); s.months[L.kst(now).month] = min; s.last = { at: now - MIN, ok: true, ms: 40, level: 'ok' }; return s; };

    await test('★요금 알림: 이번 달 추가 요금이 기준(기본 10달러)을 넘는 순간 한 번만 울린다 — 같은 달에는 다시 울리지 않고, 9시 알림에는 그 달 내내 적힌다', () => {
        const s = spent(9400), c = L.DEFAULTS;   // 9,400분 × 0.0645/60 = 약 10.1달러
        const a = pushes(L.step(s, OKF, T0, c));
        assert.equal(a.length, 1); assert.equal(a[0].title, '이번 달 추가 요금이 10달러를 넘었습니다'); assert.equal(a[0].slot, 'cpu'); assert.equal(a[0].ask, false);
        assert.match(a[0].body, /^12월 전용 CPU 156시간 40분 · 약 14,150원\(어림 · 약 10\.1\d달러\)\. 이 달이 끝날 때까지 매일 9시 알림에 적습니다\.$/);
        assert.deepEqual(s.fee, { month: '2026-12', limit: 10, at: T0 }); assert.match(s.log.pop().text, /알림 기준 10달러를 넘음/);
        assert.equal(pushes(L.step(s, OKF, T0 + MIN, c)).length, 0);                                   // 다음 분 — 다시 울리지 않는다
        const nine = Date.UTC(2026, 11, 16, 0, 1); s.last.at = nine - MIN; s.months['2026-12'] = 9400;   // 다음 날 9시
        const d = pushes(L.step(s, OKF, nine, c)); assert.equal(d.length, 1); assert.equal(d[0].daily, true); assert.equal(d[0].slot, 'daily');
        assert.match(d[0].body, / · 이번 달 요금 알림 기준 10달러 넘음$/);
        const v = L.view(s, nine, c); assert.equal(v.fee.over, T0); assert.equal(v.fee.limit, 10); assert.equal(v.fee.usd, Math.round(9400 / 60 * 0.0645 * 100) / 100);
    });
    await test('★요금 알림: 달이 바뀌면 다시 센다(새 달에 넘으면 또 한 번) · 기준을 바꾸면 그 기준으로 다시 센다 · 0 = 받지 않음', () => {
        const s = spent(9400), c = L.DEFAULTS; L.step(s, OKF, T0, c);
        const jan = Date.UTC(2027, 0, 2, 4, 0); s.last.at = jan - MIN; s.daily = L.kst(jan).day;
        assert.equal(pushes(L.step(s, OKF, jan, c)).length, 0); assert.equal(L.feeOver(s, jan), false);   // 1월 — 아직 0분이라 넘지 않았다 · 12월 표시는 1월에 「넘음」으로 남지 않는다
        s.months['2027-01'] = 9400; const a = pushes(L.step(s, OKF, jan + MIN, c));
        assert.equal(a.length, 1); assert.equal(s.fee.month, '2027-01');                              // 새 달에 넘으면 또 한 번
        s.prefs.fee = 20; assert.equal(L.feeOver(s, jan + MIN), false); assert.equal(pushes(L.step(s, OKF, jan + 2 * MIN, c)).length, 0);   // 20달러 기준 — 아직 안 넘음
        s.months['2027-01'] = 18700; const b = pushes(L.step(s, OKF, jan + 3 * MIN, c)); assert.equal(b[0].title, '이번 달 추가 요금이 20달러를 넘었습니다');
        const z = spent(99999); z.prefs.fee = 0; assert.equal(pushes(L.step(z, OKF, T0, c)).length, 0); assert.equal(L.view(z, T0, c).fee.over, 0);   // 받지 않음
    });
    await test('★감시가 쉬었다 돌아오면(10분 넘게): 「HH:MM~HH:MM 감시가 쉬었습니다」 알림 한 건 · 기록 한 줄 · 홈 노란 줄은 24시간쯤 — 몇 분 빠진 것은 알리지 않는다', () => {
        const c = L.DEFAULTS, s = fresh();
        L.step(s, OKF, T0, c);
        assert.equal(pushes(L.step(s, OKF, T0 + 5 * MIN, c)).length, 0);                                  // 5분 빈 것은 흔한 일 — 알리지 않는다
        const back = T0 + 5 * MIN + 310 * MIN, a = pushes(L.step(s, OKF, back, c));                       // 13:05 → 18:15
        assert.equal(a.length, 1); assert.equal(a[0].title, '감시가 13:05~18:15 쉬었습니다'); assert.equal(a[0].slot, 'gap'); assert.equal(a[0].ask, false); assert.equal(a[0].kind, undefined);   // 끌 수 없는 알림(kind 없음)
        assert.match(a[0].body, /^5시간 10분 동안 서버를 확인하지 못했습니다\. 지금은 다시 확인 중이고, 그 사이 일은 모릅니다\. 지금 응답 0\.04초\.$/);
        assert.match(s.log.find((e) => /쉬었습니다/.test(e.text)).text, /감시가 13:05~18:15 쉬었습니다\(약 5시간 10분\) — 그 사이 서버를 확인하지 못했습니다/);
        assert.equal(L.view(s, back + MIN, c).rest, '감시가 13:05~18:15 쉬었습니다');
        assert.equal(L.view(s, back + 1439 * MIN, c).rest, '감시가 12/15 13:05~18:15 쉬었습니다');   // 다음 날이면 날짜를 붙인다
        assert.equal(L.view(s, back + 1441 * MIN, c).rest, '');                                          // 24시간이 지나면 노란 줄은 없다(기록 줄은 남는다)
    });
    await test('★9시를 끼고 쉬었다 돌아오면: 「쉬었습니다」는 울리고 9시 「감시 정상」은 소리 없이 · 본문에 「감시가 쉬어 HH:MM에 보냅니다」', () => {
        const c = L.DEFAULTS, s = L.initialState(); s.daily = '2026-12-15';
        L.step(s, OKF, Date.UTC(2026, 11, 15, 18, 10), c);                                               // 12/16 03:10
        const a = pushes(L.step(s, OKF, Date.UTC(2026, 11, 16, 0, 20), c));                              // 12/16 09:20
        assert.deepEqual(a.map((x) => [x.title, !!x.quiet, x.slot]), [['감시가 03:10~09:20 쉬었습니다', false, 'gap'], ['감시 정상', true, 'daily']]);
        assert.match(a[1].body, /^감시가 쉬어 09:20에 보냅니다\. 감시자가 살아 있습니다\./);
    });
    await test('★올려 둘 시간: 고른 시간까지는 안정돼도 내리지 않고, 그 뒤 10분 연속 정상이면 내린다 — 1·3·6시간 · 「안정되면」은 규칙 그대로', () => {
        const c = cfg();
        for (const [hold, until] of [[0, 0], [60, 60], [180, 180], [360, 360]]) {
            const s = alerted(c), up = T0 + 3 * MIN; L.scaled(s, 'up', { ok: true }, up, c, 'user', hold);
            assert.equal(s.holdMin, until); assert.equal(s.keep, false); assert.equal(L.view(s, up, c).calm.until, until ? up + until * MIN : 0);
            let downAt = 0; for (let m = 1; m <= until + 30 && !downAt; m++) if (L.step(s, OKF, up + m * MIN, c).some((x) => x.t === 'scale' && x.dir === 'down')) downAt = m;
            // 올린 뒤 3분은 쉬는 시간(GRACE) — 첫 연속 정상은 4분째부터 센다. 고른 시간이 그보다 길면 고른 시간이 끝나는 분에 내린다
            assert.equal(downAt, Math.max(until, 13), `hold ${hold}`);
        }
        const s = alerted(c); L.scaled(s, 'up', { ok: true }, T0 + 3 * MIN, c, 'user', 180);
        assert.match(s.log.pop().text, /최소 3시간 0분 유지\(올려 둘 시간을 골라서\)/);
    });
    await test('★「내가 내릴 때까지」(-1): 며칠이 지나도 스스로 내리지 않는다 · 하루마다 「전용 CPU 사용 계속」에 그 사실을 적는다 · [원래대로 내리기]로만 내린다', () => {
        const c = cfg(), s = alerted(c), up = T0 + 3 * MIN; L.scaled(s, 'up', { ok: true }, up, c, 'user', -1);
        assert.equal(s.keep, true); assert.equal(s.holdMin, 0); assert.equal(L.view(s, up, c).calm.keep, true);
        const all = []; for (let m = 1; m <= 1450; m++) all.push(...L.step(s, OKF, up + m * MIN, c));
        assert.equal(all.some((x) => x.t === 'scale'), false); assert.equal(s.phase, 'up');
        assert.match(pushes(all).find((x) => x.title === '전용 CPU 사용 계속').body, /「내가 내릴 때까지」로 올려 두어 스스로 내려가지 않습니다\./);
        assert.deepEqual(L.command(s, 'down', up + 1500 * MIN, c), [{ t: 'scale', dir: 'down', by: 'user' }]);
        L.scaled(s, 'down', { ok: true }, up + 1500 * MIN, c, 'user'); assert.equal(s.keep, false); assert.equal(s.holdRule, 0);
    });
    await test('★재발 규칙과 고른 값 가운데 큰 쪽: 되돌린 지 얼마 안 돼 두 번째로 올리면 규칙이 2시간 — 1시간을 골라도 2시간, 6시간을 고르면 6시간', () => {
        const c = cfg();
        for (const [hold, want] of [[60, 120], [360, 360], [0, 120]]) {
            const s = alerted(c); s.relapses = 2; L.scaled(s, 'up', { ok: true }, T0 + 3 * MIN, c, 'user', hold);
            assert.equal(s.holdMin, want, `hold ${hold}`); assert.equal(s.holdRule, 120);
        }
        // 사용 중에 [시간 바꾸기] — 규칙의 최소 유지보다 줄이지 않는다 · 늘리는 것은 지금부터 · 「안정되면」은 규칙 그대로
        const s = alerted(c); s.relapses = 2; const up = T0 + 3 * MIN; L.scaled(s, 'up', { ok: true }, up, c, 'user', 0);
        assert.match(L.command(s, 'hold', up + 30 * MIN, c, 60)[0].text, /^15:03까지 유지하고/); assert.equal(s.holdMin, 120);       // 30분째 + 1시간 = 90분 < 규칙 120분
        L.command(s, 'hold', up + 30 * MIN, c, 360); assert.equal(s.holdMin, 390);
        L.command(s, 'hold', up + 30 * MIN, c, -1); assert.equal(s.keep, true);
        L.command(s, 'hold', up + 30 * MIN, c, 0); assert.equal(s.keep, false); assert.equal(s.holdMin, 120);
        assert.equal(L.command(s, 'hold', up, c, 45)[0].text, '올려 둘 시간을 고르지 않았습니다.');                                  // 고를 수 없는 값은 버린다
        assert.deepEqual(L.command(alerted(c), 'approve', T0, c, 180), [{ t: 'scale', dir: 'up', by: 'user', hold: 180 }]);
        assert.deepEqual(L.command(alerted(c), 'approve_alert', T0, c, 180), [{ t: 'scale', dir: 'up', by: 'user' }]);   // 알림창의 [올리기]는 지금 규칙 그대로
    });
    await test('★경고 알림 본문: 시작 시각(「13:00부터」)과 「1시간 약 90원(어림) · 서버가 한 번 다시 시작」 · 경고 자리(alert)에서 울림 · 풀림은 같은 자리에 소리 없이', () => {
        const s = fresh(), a = feed(s, T0, [DOWN, DOWN, DOWN]);
        assert.equal(a[0].slot, 'alert'); assert.equal(a[0].quiet, undefined);
        assert.match(a[0].body, /· 12:59부터 약 3분째\. 전용 CPU 로 올릴까요\?.* 올리면 1시간 약 90원\(어림\) · 서버가 한 번 다시 시작합니다\.$/);
        const b = feed(s, T0 + 3 * MIN, Array(10).fill(OK)).filter((x) => x.t === 'push');
        assert.deepEqual(b.map((x) => [x.title, x.slot, x.quiet]), [['서버 응답 정상', 'alert', true]]); assert.match(b[0].body, /\(12:59~13:\d\d\)\.$/);   // 처음 나빠진 때 = 첫 나쁜 확인 바로 앞(그 사이 언제 나빠졌는지 모른다 — 종전 「약 N분째」와 같은 셈)
    });
    await test('★살펴볼 것: 항목마다 한 줄 — 빨강이 먼저 · 휴대폰 없음 · Fly 열쇠 · 요금 · 감시자가 올리지 않은 전용 CPU · 서버 요약 못 받음 · 알림 넘기기 실패 · 감시 쉼', () => {
        const c = L.DEFAULTS, now = T0;
        assert.deepEqual(R.lookItems(fresh(), null, now, c, { devices: 1 }), []);
        assert.deepEqual(R.lookItems(fresh(), null, now, c, {}), []);                                      // 휴대폰 수를 모르면 그 항목은 건너뛴다(0 과 섞지 않는다)
        const s = spent(9400); L.step(s, OKF, now, c);                                                     // 요금 넘음
        s.fly = { at: now - 60 * MIN, ok: false, key: true, odd: true, text: 'Fly 응답 401 — unauthorized' };
        s.rests = [{ from: now - 300 * MIN, to: now - 200 * MIN }];
        const srv = { at: now - 40 * MIN, tried: now - MIN, err: 'timeout', relay: { ok: 3, fail: 1, lastOk: now - 90 * MIN, lastFail: { at: now - 80 * MIN, why: '감시자 응답 500', title: '💬 관리자와 대화' } } };
        const l = R.lookItems(s, srv, now, c, { devices: 0 });
        assert.deepEqual(l.map((x) => [x.level, x.text]), [
            ['red', '알림 받는 휴대폰이 없습니다'], ['red', '등급을 바꿀 수 없음 · Fly 열쇠 문제'], ['yellow', '이번 달 요금 알림 기준 10달러를 넘었습니다'],
            ['yellow', '감시자가 올리지 않았는데 전용 CPU 입니다'], ['yellow', '서버 요약을 12:20 뒤로 받지 못했습니다'], ['yellow', '서버 알림 넘기기 실패'], ['yellow', '감시가 08:00~09:40 쉬었습니다']]);
        assert.equal(l[1].sub, '12/15 12:00 Fly 응답 401 — unauthorized'); assert.equal(l[5].sub, '12/15 11:40 「💬 관리자와 대화」 — 감시자 응답 500');
        s.phase = 'up'; assert.equal(R.lookItems(s, srv, now, c, {}).some((x) => /올리지 않았는데/.test(x.text)), false);   // 감시자가 올렸으면 이상하지 않다
        assert.equal(R.lookItems(fresh(), { at: 0, tried: now, err: '서버 응답 404' }, now, c, {})[0].text, '서버 요약을 한 번도 받지 못했습니다');
        assert.deepEqual(R.lookItems(fresh(), { at: now - 10 * MIN, tried: now, err: '', relay: { lastOk: now, lastFail: { at: now - MIN, why: 'x', title: 't' } } }, now, c, {}), []);   // 실패 뒤에 성공했으면 없다 · 10분 전에 받았으면 없다
    });
    await test('★9시 제목: 「감시 정상 · 살펴볼 것 N가지」 — 본문 첫 줄이 가장 급한 것 · 0가지면 「감시 정상」 · 별일 없는 정리는 「별일 없으면 울리지 않기」면 목록에만', () => {
        const day = () => ({ t: 'push', daily: true, title: '감시 정상', body: '감시자가 살아 있습니다.' });
        const a = [day()]; R.applyLooks(a, [{ level: 'red', text: '알림 받는 휴대폰이 없습니다' }, { level: 'yellow', text: 'x' }], fresh());
        assert.equal(a[0].title, '감시 정상 · 살펴볼 것 2가지'); assert.equal(a[0].body, '알림 받는 휴대폰이 없습니다\n감시자가 살아 있습니다.');
        const b = [day()]; R.applyLooks(b, [], fresh()); assert.deepEqual(b[0], day());
        const calm = () => ({ t: 'push', slot: 'brief', calm: true, title: '1시간 정리', body: '' }), bad = () => ({ ...calm(), calm: false });
        const s = fresh(), c1 = [calm(), bad()]; R.applyLooks(c1, [], s); assert.deepEqual(c1.map((x) => !!x.only), [true, false]);   // 기본 켬 — 별일 없는 것만 목록에만
        const c2 = [calm()]; R.applyLooks(c2, [{ text: 'x' }], s); assert.equal(!!c2[0].only, false);                                 // 살펴볼 것이 있으면 울린다
        s.prefs.hush = false; const c3 = [calm()]; R.applyLooks(c3, [], s); assert.equal(!!c3[0].only, false);                         // 끄면 정리는 늘 울린다
        // briefs 가 calm 을 바르게 다는가 — 느림이 있던 시간은 calm 이 아니다
        const t = fresh(); t.prefs.brief = 'hours'; t.prefs.every = 1; t.briefed = '';
        feed(t, T0, [OK, SLOW, OK]); const acts = []; R.briefs(t, acts, T0 + 60 * MIN + MIN, cfg());
        assert.equal(acts[0].slot, 'brief'); assert.equal(acts[0].calm, false);
    });
    await test('★알림 종류(설정): 묶음 다섯은 「울림 / 목록에만」을 고를 수 있고, 늘 울리는 9가지와 모르는 이름은 받지 않는다 · 서버가 보낸 이름을 묶음으로', () => {
        const s = fresh();
        assert.deepEqual(R.setPrefs(s, { mute: { kind: 'ask', on: true } }, T0).changed, true); assert.deepEqual(s.prefs.only, ['ask']);
        R.setPrefs(s, { mute: { kind: 'etc', on: true } }, T0); R.setPrefs(s, { mute: { kind: 'claude', on: true } }, T0); assert.deepEqual(s.prefs.only, ['ask', 'claude', 'etc']);   // 순서는 KINDS 그대로
        R.setPrefs(s, { mute: { kind: 'ask', on: false } }, T0); assert.deepEqual(s.prefs.only, ['claude', 'etc']);
        for (const bad of [{ kind: 'alert', on: true }, { kind: '서버 경고와 허가 요청', on: true }, { kind: 'ask', on: 'yes' }, 'ask']) assert.equal(R.setPrefs(s, { mute: bad }, T0).changed, false);
        assert.equal(R.ALWAYS.length, 9); assert.equal(R.KINDS.length, 5);
        assert.deepEqual(['문의', 'claude', '특보', 'storage', '그 밖', undefined, 'weird'].map(R.kindOf), ['ask', 'claude', 'warn', 'data', 'etc', 'etc', 'etc']);
        assert.equal(R.setPrefs(s, { fee: 7 }, T0).changed, false); R.setPrefs(s, { fee: 20 }, T0); assert.equal(s.prefs.fee, 20); R.setPrefs(s, { hush: false }, T0); assert.equal(s.prefs.hush, false);
        assert.equal(R.prefsText(s.prefs, '매일 아침 9시'), '정리 브리핑 매일 아침 9시 · 일이 끝난 뒤 보고 울림 · 서버 다시 시작 목록에만 · 요금 알림 20달러 · 목록에만: 클로드, 그 밖');
    });
    await test('원화 어림 won: cost 와 같은 계산 — 1시간 약 90원 · 3시간 약 270원 · 6시간 약 540원 · 하루 약 2,170원', () => {
        assert.deepEqual([60, 180, 360, 1440].map((m) => L.won(m, L.DEFAULTS)), ['약 90원', '약 270원', '약 540원', '약 2,170원']);
        assert.match(L.cost(60, L.DEFAULTS), /\(약 90원\)$/); assert.match(L.cost(1440, L.DEFAULTS), /\(약 2170원\)$/);
    });

    // ── 그래프 말풍선 — 그때 있었던 일(2026-12-16 사용자 「해당시간 또는 점을 누르면 어떤 부하가있었는지, 서버배포가있었는지 등이 말풍선처럼」 — DESIGN.md 「그래프 말풍선 — 그때 있었던 일」) ──
    await test('★그래프 말풍선 사건 목록(marks): 배포·같은 버전·경고·풀림·손으로 올림·내림·나쁜 구간·서버가 보낸 알림 — 때와 글, 서버 시간별 값은 0 과 모름을 가른다', () => {
        const s = fresh(), at = (m) => T0 + m * MIN, o = (ok, ms, started, build) => ({ ok, ms, started, build });
        feed(s, T0, [o(true, 40, 'A', 'v1'), o(true, 40, 'A', 'v1'), o(true, 4200, 'A', 'v1'), o(true, 4200, 'A', 'v1'), o(true, 900, 'B', 'v2'),   // 13:04 새 버전으로 다시 시작(그 앞 2분 느림)
            o(true, 40, 'B', 'v2'), o(true, 40, 'C', 'v2'),                                                                                     // 13:06 같은 버전 그대로 다시 뜸
            o(false, 20000, '', ''), o(false, 20000, '', ''), o(false, 20000, '', ''), o(true, 40, 'C', 'v2'), o(true, 40, 'C', 'v2'), o(true, 40, 'C', 'v2')]);   // 13:07 장애 → 13:09 경고 → 13:12 풀림
        L.scaled(s, 'up', { ok: true }, at(20), cfg(), 'user'); L.scaled(s, 'down', { ok: true }, at(50), cfg(), 'user');                     // 13:20 손으로 올림 → 13:50 내림
        const srv = { at: at(55), hours: { '2026-12-15T13': { v: 0 }, '2026-12-15T14': { v: 40, r: 300, q: 1, m: 10 } }, pushes: [{ at: at(30), title: '풍랑경보 발효', count: 760, missed: 3 }] };
        const m = R.marks(s, at(60), cfg(), srv), hm = (t) => L.kst(t).hm.slice(6);
        assert.deepEqual(m.ev.map((e) => `${hm(e.at)} ${e.k}${e.to ? '~' + hm(e.to) : ''}`), ['13:02 span~13:03', '13:04 deploy', '13:06 boot', '13:07 alert', '13:07 span~13:09', '13:12 calm', '13:20 up', '13:30 push', '13:50 down']);
        const t = (k) => m.ev.find((e) => e.k === k).t;
        assert.equal(t('deploy'), '서버 다시 시작 — 새 버전 배포 · 그 앞 10분에 느림·장애 2분');
        assert.equal(t('boot'), '서버 다시 시작 — 같은 버전 그대로 다시 뜸(새 버전을 올린 것이 아님)');
        assert.equal(t('alert'), '경고 — 응답 장애(이때부터 나빠짐)'); assert.equal(t('calm'), '응답이 정상으로 돌아옴 — 경고 풀림(등급은 바꾸지 않음)');
        assert.equal(t('up'), '전용 CPU 로 올림(손으로 올림)'); assert.equal(t('down'), '원래 등급으로 되돌림 — 전용 CPU 30분 사용');
        assert.equal(t('push'), '서버가 알림 「풍랑경보 발효」 760명에게 보냄(못 받은 기기 3)');
        // 서버 시간별 값: 접속이 없던 시간은 0(모름이 아니다) · 요청 수를 받아 오지 못한 시간은 null
        assert.deepEqual(m.load, [{ h: Math.floor(T0 / 3600000), v: 0, r: null, q: null, m: 0 }, { h: Math.floor(T0 / 3600000) + 1, v: 40, r: 300, q: 1, m: 10 }]);
        assert.equal(m.loadAt, at(55)); assert.equal(m.from, at(60) - 7 * 1440 * MIN);   // 넘친 목록이 없으면 7일 전부터 다 실었다
        const n = R.marks(s, at(60), cfg()); assert.deepEqual([n.load, n.loadAt, n.ev.some((e) => e.k === 'push')], [[], 0, false]);   // 서버 값을 받은 적이 없으면 「없음」이 아니라 loadAt 0
        assert.deepEqual(R.report(s, at(60), cfg(), srv).marks, m);   // /api/report 가 그대로 싣는다
    });
    await test('★그래프 말풍선: 경고를 거쳐 자동으로 올린 일 · 지금 올려 둔 것 · 감시 쉼 · 7일보다 오래된 것은 빼고 · 넘친 목록은 from 으로 「그 앞은 모름」', () => {
        const s = alerted(), c = cfg({ RESUME_MIN: 10 });                                                                                  // 13:00 장애 → 13:02 경고
        L.scaled(s, 'up', { ok: true }, T0 + 7 * MIN, c, 'auto'); L.scaled(s, 'down', { ok: true }, T0 + 40 * MIN, c, 'auto');              // 13:07 자동 올림 → 13:40 내림
        L.step(s, OK, T0 + 41 * MIN, c); L.step(s, OK, T0 + 80 * MIN, c);                                                                  // 13:41 ~ 14:20 감시 쉼
        L.scaled(s, 'up', { ok: true }, T0 + 90 * MIN, c, 'user');                                                                         // 14:30 손으로 올려 지금도 사용 중
        const m = R.marks(s, T0 + 100 * MIN, c), hm = (t) => L.kst(t).hm.slice(6);
        assert.deepEqual(m.ev.filter((e) => e.k !== 'span').map((e) => `${hm(e.at)} ${e.k}${e.to ? '~' + hm(e.to) : ''} ${e.t}`), [
            '13:00 alert 경고 — 응답 장애(이때부터 나빠짐)', '13:02 rest~13:41 감시가 쉼 — 그 사이 서버를 확인하지 못함', '13:07 up 전용 CPU 로 올림', '13:40 down 원래 등급으로 되돌림 — 전용 CPU 33분 사용',   // 13:02 뒤로 13:41 까지 확인을 넣지 않았다(쉼으로 기록된다)
            '13:41 rest~14:20 감시가 쉼 — 그 사이 서버를 확인하지 못함', '14:30 up 전용 CPU 로 올림(손으로) · 지금도 사용 중']);
        assert.equal(R.marks(s, T0 + 8 * 1440 * MIN, c).ev.length, 0);   // 7일보다 오래된 일은 싣지 않는다
        // 감시자 목록이 가득 차면(LIST_MAX) 밀려난 것이 있을 수 있다 → from 이 그 목록의 첫 때
        const f = fresh(); f.boots = Array.from({ length: 60 }, (_, i) => T0 + i * MIN); assert.equal(R.marks(f, T0 + 100 * MIN, cfg()).from, T0);
        // 사건이 MARKS_MAX 를 넘으면 최근 것만 · from 은 남긴 것 가운데 가장 이른 때
        const srv = { at: T0, hours: {}, pushes: Array.from({ length: 200 }, (_, i) => ({ at: T0 + i * MIN, title: '알림', count: 1, missed: 0 })) };
        const big = R.marks(fresh(), T0 + 300 * MIN, cfg(), srv);
        assert.equal(big.ev.length, R.MARKS_MAX); assert.equal(big.ev[0].at, T0 + 50 * MIN); assert.equal(big.from, T0 + 50 * MIN);
        assert.equal(R.marks(fresh(), T0, cfg(), { at: T0, hours: {}, pushes: [], pushFrom: T0 - MIN }).from, T0 - MIN);   // 서버 알림 기록이 넘쳐 지운 때도 「그 앞은 모름」
    });

    // ── 고른 기능 2단계(2026-12-16) — 서버 다시 시작 · 알림창 내리기 · 손으로 누른 뒤 자동 올림 미루기 (watchdog/DESIGN.md 「고른 기능 2단계」의 「기다리는 동안 일어나는 일」 표와 1:1) ──
    const OKA = (started) => ({ ok: true, ms: 700, started, build: 'v1' }), DOWNA = { ok: false, ms: 20000, started: '', build: '' };
    await test('★[2-1] 다시 시작을 받으면 판정을 3분 쉬고(grace) 자동 올림은 6분 뒤까지 미룬다 · 세던 횟수는 처음부터 · 경고 단계는 그대로', () => {
        const c = cfg(), s = alerted(c), at = T0 + 3 * MIN;   // 경고 = T0+2분 → 원래 자동 올림은 T0+7분
        assert.deepEqual(L.command(s, 'restart', at, c), [{ t: 'restart' }]);
        const r = L.restarted(s, { ok: true, state: 'started' }, at, c);
        assert.equal(s.graceUntil, at + 3 * MIN); assert.equal(s.handUntil, at + 6 * MIN); assert.equal(s.phase, 'alerted'); assert.equal(s.badRun, 0);
        assert.match(r[0].text, /^다시 시작을 요청했습니다\. 13:06까지는 느려도 경고로 세지 않습니다\. 경고 중이라 답이 없고 계속 나쁘면 13:09부터 자동으로 올립니다\.$/);
        assert.match(s.log.pop().text, /서버 다시 시작 \(손으로\) — Fly 가 요청을 받음 · 13:06까지는 느려도 세지 않음 · 자동 올림은 13:09부터/);
        assert.match(L.view(s, at, c).restart.can, /켜지는 것을 기다리는 중/);   // 진행 중에는 또 누를 수 없다(묻는 창도 열리지 않는다)
    });
    await test('★[2-2] 다시 시작 직후 경고 중: 미룬 때(13:09) 전에는 자동으로 올리지 않고, 그 뒤에도 계속 나쁘면 올린다', () => {
        const c = cfg(), s = alerted(c), at = T0 + 3 * MIN; L.restarted(s, { ok: true }, at, c);
        let first = 0; for (let m = 4; m <= 15 && !first; m++) if (L.step(s, DOWN, T0 + m * MIN, c).some((x) => x.t === 'scale')) first = m;
        assert.equal(first, 9);   // 13:09 = 누른 때 + 3분(쉼) + 3분(미룸). 쉼이 끝난 13:06 부터 3번 연속 장애 → 13:09 에 조건이 다 찬다
    });
    await test('★[2-3] 다시 시작 뒤 미룸 동안 정상으로 돌아오면 저절로 풀린다(올리지 않는다)', () => {
        const c = cfg(), s = alerted(c), at = T0 + 3 * MIN; L.restarted(s, { ok: true }, at, c);
        const a = feed(s, T0 + 4 * MIN, [DOWN, DOWN, OK, OK, OK], c);
        assert.equal(a.some((x) => x.t === 'scale'), false); assert.equal(s.phase, 'normal');
    });
    await test('★[2-4] 다시 시작 중 또 누름 · 쉬는 3분 안 · 등급을 바꾸는 요청을 기다리는 중 — 받지 않고 기록에 남긴다', () => {
        const c = cfg(), s = fresh(), at = T0; L.restarted(s, { ok: true }, at, c);
        const r = L.command(s, 'restart', at + MIN, c); assert.match(r[0].text, /^다시 시작하지 않았습니다 — 13:00에 다시 시작을 요청했습니다 — 켜지는 것을 기다리는 중입니다$/);
        assert.match(s.log.pop().text, /\[서버 다시 시작\]을 받지 않음/);
        const u = upped(c); assert.match(L.restartable(u, T0 + 4 * MIN, c), /^서버가 방금 다시 켜지는 중입니다.* 13:06부터 누를 수 있습니다$/);
        const t = fresh(); t.upTry = { at: T0 }; assert.match(L.restartable(t, T0, c), /등급을 바꾸는 요청의 답을 기다리는 중/);
        assert.equal(L.restartable(fresh(), T0, c), '');
    });
    await test('★[2-5] 다시 시작 뒤 켜짐을 보면 진행이 끝나 다시 누를 수 있다 · 그 다시 시작의 까닭은 「손으로 다시 시작」 · 진행 4단계(마지막은 core 가 적는다)', () => {
        const c = cfg(), s = fresh(); feed(s, T0, [OKA('A'), OKA('A')], c); const at = T0 + 2 * MIN; L.restarted(s, { ok: true }, at, c);
        feed(s, at + MIN, [DOWNA, OKA('B')], c);   // 13:03 답 없음 · 13:04 새로 켜짐
        assert.equal(s.bootWhy[at + 2 * MIN], 'restart'); assert.match(s.log.find((x) => /서버가 다시 시작됨/.test(x.text)).text, /손으로 다시 시작/);
        const v = L.view(s, at + 2 * MIN, c).restart;
        assert.deepEqual(v.rs.steps.map((x) => x.state), ['done', 'done', 'done', 'wait']); assert.equal(v.rs.grace, at + 3 * MIN); assert.match(v.can, /13:05부터 누를 수 있습니다$/); assert.equal(v.ok, at + 2 * MIN);   // 켜짐은 봤지만 쉬는 3분 안
        assert.equal(L.restartable(s, at + 3 * MIN, c), '');
    });
    await test('★[2-6] 10분 안에 켜짐을 못 보면 「확인하지 못한 것」 한 줄 · 그 카드는 10분 더 노랗게 남는다(바로 감추면 볼 틈이 없다)', () => {
        const c = cfg(), s = fresh(), at = T0; L.restarted(s, { ok: true }, at, c);
        feed(s, at + MIN, new Array(11).fill(DOWN), c);
        assert.match(s.log.filter((x) => /손으로 다시 시작한 뒤/.test(x.text)).pop().text, /확인하지 못한 것: 서버가 다시 켜진 것 · 다시 켜진 뒤의 정상 응답 · Fly 에서 「켜져 있음」/);
        assert.deepEqual(L.view(s, at + 15 * MIN, c).restart.rs.steps.map((x) => x.state), ['done', 'miss', 'miss', 'miss']);
        assert.equal(L.view(s, at + 21 * MIN, c).restart.rs, null);
    });
    await test('★[2-7] Fly 가 다시 시작을 받지 않으면 판정은 그대로(쉬지도 미루지도 않는다) · 까닭을 기록과 답에 · 바로 다시 누를 수 있다', () => {
        const c = cfg(), s = alerted(c), r = L.restarted(s, { ok: false, error: 'Fly 응답 403 — forbidden' }, T0 + 3 * MIN, c);
        assert.equal(s.graceUntil, 0); assert.equal(s.handUntil, 0); assert.equal(r[0].text, '다시 시작하지 못했습니다 — Fly 응답 403 — forbidden. 서버는 그대로입니다.');
        assert.equal(L.view(s, T0 + 3 * MIN, c).restart.rs.fail, 'Fly 응답 403 — forbidden'); assert.equal(L.restartable(s, T0 + 3 * MIN, c), '');
        assert.equal(feed(s, T0 + 3 * MIN, [DOWN, DOWN, DOWN, DOWN, DOWN], c).some((x) => x.t === 'scale'), true);   // 원래 때(13:07)에 그대로 올린다
    });
    await test('★[2-8] 다시 시작 묻는 창의 「답이 없으면 HH:MM부터 자동으로 올립니다」 = max(경고+5분, 지금+6분) · 경고가 아니면 0', () => {
        const c = cfg(), s = alerted(c);
        assert.equal(L.view(s, T0 + 3 * MIN, c).restart.autoAt, T0 + 9 * MIN); assert.equal(L.view(s, T0 + 2 * MIN, c).restart.autoAt, T0 + 8 * MIN);
        assert.equal(L.view(fresh(), T0, c).restart.autoAt, 0); assert.equal(L.view(alerted(cfg({ AUTO_MODE: 'never' })), T0 + 3 * MIN, cfg({ AUTO_MODE: 'never' })).restart.autoAt, 0);
    });
    await test('★[3-1] 알림창 [내리기]: 그 알림의 올림(ref)이 지금 것이고 응답이 정상이면 내린다(누가 = 알림창에서) · 내린 뒤 자동 올림은 6분 미룬다', () => {
        const c = cfg(), s = upped(c); feed(s, T0 + 4 * MIN, [OK, OK, OK, OK], c);
        assert.deepEqual(L.command(s, 'down_alert', T0 + 8 * MIN, c, undefined, s.upAt), [{ t: 'scale', dir: 'down', by: 'notif' }]);
        L.scaled(s, 'down', { ok: true }, T0 + 8 * MIN, c, 'notif');
        assert.equal(s.downBy, 'notif'); assert.equal(s.handUntil, T0 + 14 * MIN); assert.equal(L.view(s, T0 + 8 * MIN, c).move.by, '알림창에서'); assert.equal(L.view(s, T0 + 8 * MIN, c).downBy, '내가');
    });
    await test('★[3-2] 묵은 알림의 [내리기](그 올림은 이미 내렸거나, 내린 뒤 다시 올린 것) — 받지 않고 「이미 지난 알림」 · 기록 한 줄', () => {
        const c = cfg(), s = upped(c), old = s.upAt; feed(s, T0 + 4 * MIN, [OK, OK, OK], c);
        L.scaled(s, 'down', { ok: true }, T0 + 7 * MIN, c, 'user');
        let r = L.command(s, 'down_alert', T0 + 8 * MIN, c, undefined, old); assert.equal(r[0].text, '이미 지난 알림입니다 — 12/15 13:03에 올린 것은 이미 내렸습니다.');
        assert.match(s.log.pop().text, /묵은 알림의 \[원래 등급으로 내리기\] — 받지 않음 · 그 올림\(12\/15 13:03\)은 이미 내렸습니다$/);
        L.scaled(s, 'up', { ok: true }, T0 + 20 * MIN, c, 'user'); r = L.command(s, 'down_alert', T0 + 21 * MIN, c, undefined, old);
        assert.match(r[0].text, /지금 올림은 그 뒤에 따로 올린 것이라 그대로 둡니다/); assert.equal(s.phase, 'up');
    });
    await test('★[3-3] 알림창 [내리기]를 누를 때 응답이 나쁘거나 · 감시자가 3분 넘게 못 잼 · 쉬는 중 · Fly 열쇠 문제면 내리지 않는다', () => {
        const c = cfg(), s = upped(c); feed(s, T0 + 4 * MIN, [OK, OK, SLOW], c);
        assert.match(L.command(s, 'down_alert', T0 + 7 * MIN, c, undefined, s.upAt)[0].text, /^내리지 않았습니다 — 지금 응답이 정상이 아닙니다\. 전용 CPU 그대로입니다/);
        L.step(s, OK, T0 + 7 * MIN, c);
        assert.match(L.command(s, 'down_alert', T0 + 11 * MIN, c, undefined, s.upAt)[0].text, /감시자가 3분 넘게/);
        s.fly = { at: T0, ok: false, key: true }; assert.match(L.command(s, 'down_alert', T0 + 7 * MIN, c, undefined, s.upAt)[0].text, /Fly 열쇠 문제/);
        const g = upped(c); L.step(g, OK, T0 + 4 * MIN, c); assert.match(L.command(g, 'down_alert', T0 + 5 * MIN, c, undefined, g.upAt)[0].text, /등급을 바꾸거나 다시 시작하는 중/);   // 올린 지 2분(쉬는 3분 안)
    });
    await test('★[3-4] [내리기] 단추는 「전용 CPU 하루 넘게」·「요금 넘음」 알림에, 그때 응답이 정상일 때만 단다(down = 올린 때) · 본문에 「한 번 더 묻습니다」', () => {
        const c = cfg(), mk = (last) => { const s = upped(c), all = []; for (let m = 1; m <= 1440; m++) all.push(...L.step(s, m === 1440 ? last : OK, T0 + 3 * MIN + m * MIN, c)); return [s, all.filter((x) => x.title === '전용 CPU 사용 계속').pop()]; };
        const [s, ok] = mk(OK); assert.equal(ok.down, s.upAt); assert.match(ok.body, /\[원래 등급으로 내리기\]를 누르면 앱이 열려 한 번 더 묻습니다/);
        const [, bad] = mk(SLOW); assert.equal(bad.down, undefined); assert.doesNotMatch(bad.body, /한 번 더 묻습니다/);
        const f = upped(c), fee = []; f.prefs.fee = 5; for (let m = 1; m <= 8000 && !fee.length; m++) fee.push(...L.step(f, OK, T0 + 3 * MIN + m * MIN, c).filter((x) => x.title && /요금/.test(x.title)));
        assert.equal(fee.length, 1); assert.equal(fee[0].down, f.upAt);
        const al = feed(fresh(), T0, [DOWN, DOWN, DOWN], c).find((x) => x.t === 'push' && x.ask); assert.equal(al.down, undefined);   // 경고 알림에는 달지 않는다
    });
    await test('★[4-25] 묵은 알림의 [그냥 두기]: 지금 경고(badSince)의 알림일 때만 듣는다 — 아니면 받지 않고 자동 올림도 막지 않는다', () => {
        const c = cfg(), s = alerted(c), ref = s.badSince;
        const r = L.command(s, 'ignore_alert', T0 + 3 * MIN, c, undefined, ref - MIN); assert.match(r[0].text, /^지난 경고의 알림이라 받지 않았습니다/); assert.equal(s.phase, 'alerted');
        assert.match(s.log.pop().text, /묵은 알림의 \[그냥 두기\]/);
        assert.match(L.command(s, 'ignore_alert', T0 + 3 * MIN, c, undefined, ref)[0].text, /그냥 두기로 했습니다/); assert.equal(s.phase, 'ignored');
        const n = fresh(), al = feed(n, T0, [DOWN, DOWN, DOWN], c).find((x) => x.t === 'push' && x.ask); assert.equal(al.ref, n.badSince);   // 경고 알림은 경고 표식(ref = badSince)을 싣는다
    });
    await test('★[4-25] 올린 지 3분 안: 앱의 [내리기]는 받는다(앱이 「방금 올렸습니다」로 더 강하게 묻는다) · 알림창 [내리기]는 쉬는 중이라 받지 않는다 · soon = 10분', () => {
        const c = cfg(), s = upped(c); L.step(s, OK, T0 + 4 * MIN, c);
        assert.deepEqual(L.command(s, 'down', T0 + 5 * MIN, c), [{ t: 'scale', dir: 'down', by: 'user' }]);
        assert.equal(L.view(s, T0 + 5 * MIN, c).soon, 10); assert.equal(L.view(s, T0 + 5 * MIN, c).up.at, T0 + 3 * MIN); assert.match(L.view(s, T0 + 5 * MIN, c).downNo, /다시 시작하는 중/);
    });
    await test('★[손으로 내림] 손으로 내리면 handUntil = 누른 때+6분 · 자동으로 내리면 걸지 않는다 · 경고 알림의 자동 올림 시각도 그만큼 미룬다', () => {
        const c = cfg(), s = upped(c); L.scaled(s, 'down', { ok: true }, T0 + 20 * MIN, c, 'user'); assert.equal(s.handUntil, T0 + 26 * MIN);
        const t = upped(c); L.scaled(t, 'down', { ok: true }, T0 + 20 * MIN, c, 'auto'); assert.equal(t.handUntil, 0);
        const a = alerted(c); L.restarted(a, { ok: true }, T0 + 3 * MIN, c); a.remindedAt = 0;
        const b = feed(a, T0 + 6 * MIN, [DOWN, DOWN], c).find((x) => x.t === 'push' && x.ask); assert.match(b.body, /13:09 에 자동으로 올립니다/);
    });
    await test('★[다-4] 화면의 upBad = 「전용 CPU 인데도 나쁨」 경고를 보낸 뒤 풀리기 전까지만 { at, run } · 그 밖에는 null', () => {
        const c = cfg(), s = upped(c); feed(s, T0 + 4 * MIN, [OK, OK, OK, OK, OK, SLOW, SLOW, SLOW, SLOW, SLOW], c);
        assert.deepEqual(L.view(s, T0 + 13 * MIN, c).upBad, { at: T0 + 13 * MIN, run: 5 });
        feed(s, T0 + 14 * MIN, [OK, OK, OK], c); assert.equal(L.view(s, T0 + 16 * MIN, c).upBad, null); assert.equal(L.view(fresh(), T0, c).upBad, null);
    });
    await test('★[3-1] 서버의 「특보 알림을 보내는 중」(sending): bool 또는 {on|now,title,since} 만 받고 · 받은 지 12분(KNOWN_MIN)이 넘으면 모름(null) · 꼴이 아니면 모름', () => {
        const srv = T.emptySrv(); T.absorb(srv, { sending: { on: true, title: '풍랑경보 발효', since: T0 - 2 * MIN } }, T0);
        assert.deepEqual(T.sendingView(srv, T0 + 12 * MIN), { on: true, title: '풍랑경보 발효', since: T0 - 2 * MIN, at: T0 }); assert.equal(T.sendingView(srv, T0 + 12 * MIN + 1), null);
        T.absorb(srv, { sending: false }, T0); assert.deepEqual(T.sendingView(srv, T0), { on: false, title: '', since: 0, at: T0 });
        for (const bad of [undefined, 'yes', 1, { title: 'x' }]) { T.absorb(srv, { sending: bad }, T0); assert.equal(T.sendingView(srv, T0), null); }
    });
    await test('★Fly 다시 시작 요청 꼴: 머신마다 POST …/machines/<id>/restart?force_stop=false (본문 없음 · 열쇠 실음) · 거절되면 까닭 · 머신이 없으면 그렇게', async () => {
        const calls = [], r = await F.restart({ FLY_APP: 'seagnal-server', FLY_API_TOKEN: 'abc' }, flyFetch(calls));
        assert.deepEqual(r, { ok: true, state: 'started' }); assert.equal(calls.length, 2);   // 목록 1 + 머신 1대(지워진 머신은 목록 읽기 machines 가 뺀다)
        assert.equal(calls[1].url, 'https://api.machines.dev/v1/apps/seagnal-server/machines/m1/restart?force_stop=false'); assert.equal(calls[1].init.method, 'POST'); assert.equal(calls[1].init.body, undefined); assert.equal(calls[1].init.headers.Authorization, 'Bearer abc');
        const bad = await F.restart({ FLY_APP: 'a', FLY_API_TOKEN: 'x' }, flyFetch([], 403)); assert.equal(bad.ok, false); assert.match(bad.error, /^Fly 응답 403/);
        assert.deepEqual(await F.restart({ FLY_APP: 'a', FLY_API_TOKEN: 'x' }, async () => ({ ok: true, status: 200, json: async () => [] })), { ok: false, error: 'Fly 에서 머신을 찾지 못했습니다' });
    });

    // ── 1단계 별도 검토(2026-12-16) 고친 것 · 서버 쪽 실제 칸 이름(local_server/services/watchdog_link.design.md) ──
    await test('★[검토 M5] 달을 넘겨 올려 두면 이번 달 분은 1일 0시(한국)부터만 센다 — 내릴 때 지난달 몫을 나눠 적는다(0시에 요금 알림이 잘못 울리지 않게)', () => {
        const c = cfg(), s = fresh(), dec31 = Date.UTC(2026, 11, 31, 14, 0), jan1 = Date.UTC(2026, 11, 31, 16, 0);   // 12/31 23:00 KST → 1/1 01:00 KST
        assert.equal(L.monthStart(jan1), Date.UTC(2026, 11, 31, 15, 0)); assert.equal(L.kst(L.monthStart(jan1)).hm, '01/01 00:00');
        Object.assign(s, { phase: 'up', upAt: dec31, upBy: 'user' }); s.months['2026-12'] = 30;
        assert.equal(L.monthMin(s, jan1), 60);                                             // 1월은 0시부터 60분 · 12월의 30분 + 23:00~24:00 은 넣지 않는다
        s.prefs.fee = 0.01; assert.equal(L.monthUsd(s, Date.UTC(2026, 11, 31, 15, 0), c), 0);   // 1/1 0시 정각에는 이번 달 요금 0
        L.scaled(s, 'down', { ok: true }, jan1, c, 'user');
        assert.deepEqual([s.months['2026-12'], s.months['2027-01']], [90, 60]);
    });
    await test('★[검토 M1] 올리기 요청이 「실패」라고 답해도 Fly 에 적용될 수 있다 — 그때 고른 올려 둘 시간(hold)을 시도 표식(upTry)에 남긴다(core.reconcile 이 그대로 쓴다)', () => {
        const c = cfg(), s = fresh();
        L.scaled(s, 'up', { ok: false, error: '시간 초과' }, T0, c, 'user', 180); assert.equal(s.upTry.hold, 180);
        L.scaled(s, 'up', { ok: true }, T0 + MIN, c, 'user', s.upTry.hold); assert.equal(s.holdMin, 180);
        const k = fresh(); L.scaled(k, 'up', { ok: false }, T0, c, 'user'); assert.equal('hold' in k.upTry, false);
    });
    await test('★서버 쪽 실제 칸: roll.sending(보내는 중 목록 — 빈 목록은 「없음」) · todo(처리할 것 — 못 센 칸 null, 0 과 섞지 않음) · 없으면 모름', () => {
        const srv = T.emptySrv();
        T.absorb(srv, { roll: { sending: [] } }, T0); assert.deepEqual(T.sendingView(srv, T0), { on: false, title: '', since: 0, at: T0 });
        T.absorb(srv, { roll: { sending: [{ sid: 'a', at: T0 - 3 * MIN, label: '풍랑경보 발효', stale: false }, { sid: 'b', at: T0, label: '강풍주의보', stale: true }] } }, T0);
        assert.deepEqual(T.sendingView(srv, T0), { on: true, title: '풍랑경보 발효 외 1건', since: T0 - 3 * MIN, at: T0 });
        T.absorb(srv, { roll: { sending: null } }, T0); assert.equal(T.sendingView(srv, T0), null);
        T.absorb(srv, { roll: {} }, T0); assert.equal(T.sendingView(srv, T0), null);
        T.absorb(srv, { todo: { chat: { n: 2, oldest: T0 }, claude: { n: 0, oldest: null }, bulletin: null, reports: { n: 1 }, legal: 3 } }, T0);
        assert.deepEqual(srv.todo, { inquiry: 2, decide: 0, bulletin: null, report: 1, legal: 3, oldest: T0, at: T0 });   // oldest = 기다리는 것(n>0) 가운데 가장 오래된 것(3단계 — 브리핑 「가장 오래된 것」)
        T.absorb(srv, { todo: { chat: { n: 'x' }, legal: null } }, T0); assert.deepEqual(srv.todo, { inquiry: null, decide: null, bulletin: null, report: null, legal: null, oldest: null, at: T0 });
        T.absorb(srv, {}, T0); assert.equal(srv.todo, null);
    });

    // ── 3단계(2026-12-16) 서버 값 받기 — 0 과 모름 · 10분 넘은 값 · 서버 칸 일부가 null · 옛 서버(칸 없음) · 크기 (watchdog/DESIGN.md 「3단계 — 서버 값 받기」) ──
    /** 서버 요약 한 벌(3단계 칸까지 — local_server/services/watchdog_link.design.md 「요약에 더한 칸」 꼴). 모든 수가 0 인 「별일 없음」. o 로 칸을 바꾼다 */
    const SV = (o = {}) => ({ now: T0, since: new Date(T0 - 120 * MIN).toISOString(), req: 0, slow: 0, visits: {}, pushes: [], relay: null, err: 0, cut: 0,
        warn: { source: 'bulletin', mmisOkAt: T0 - MIN, bulletinOkAt: T0 - MIN },
        roll: { sending: [], pending: { n: 0, oldest: null }, dropped: { n: 0, last: null }, maint: { on: false, since: null, blockedN: 0, lastBlocked: null }, interrupted: [] },
        todo: { chat: { n: 0, oldest: null }, claude: { n: 0, oldest: null }, bulletin: { n: 0, oldest: null }, reports: { n: 0, oldest: null }, legal: 0 },
        apps: { latest: '2.4.1', total: 0, old: 0, unknown: 0, at: T0 }, disk: { pct: 0, at: T0 }, gaps: [],
        hours: {}, boot: { at: T0 - 120 * MIN, last: 'clean', lastStop: T0 - 121 * MIN, signal: 'SIGTERM', prevBoot: T0 - 3000 * MIN, recent: [] }, screenErrors: {}, ...o });
    const got = (o, t = T0) => { const srv = T.emptySrv(); T.absorb(srv, SV(o), t); return srv; };
    const ck = (srv, t) => Object.fromEntries(R.checks(fresh(), srv, t, cfg()).list.map((x) => [x.id, x]));
    const SRV_IDS = ['warn', 'send', 'gaps', 'disk'];

    await test('★[3단계 0 과 모름] 서버가 0 을 주면 정상(0%·끊긴 것 없음·다시 보낼 것 없음 · 처리할 것 0) — 「모름」이 아니다 · 감시 항목은 8가지 차례 그대로', () => {
        const srv = got(), c = ck(srv, T0 + MIN);
        assert.deepEqual(R.checks(fresh(), srv, T0 + MIN, cfg()).list.map((x) => [x.id, x.group]), [['probe', 'outside'], ['fly', 'outside'], ['pull', 'server'], ['warn', 'server'], ['send', 'server'], ['relay', 'server'], ['gaps', 'server'], ['disk', 'server']]);
        assert.deepEqual([c.warn.level, c.warn.text], ['ok', '통보문 기준 12:59에 받음']);
        assert.deepEqual([c.send.level, c.send.text], ['ok', '다시 보낼 것 없음']); assert.deepEqual([c.gaps.level, c.gaps.text], ['ok', '끊긴 것 없음']); assert.deepEqual([c.disk.level, c.disk.text], ['ok', '0%']);
        assert.deepEqual(srv.fails, { err: 0, cut: 0, at: T0 }); assert.deepEqual(srv.disk, { pct: 0, at: T0 }); assert.deepEqual(srv.gaps, { list: [], at: T0 });
        assert.deepEqual(srv.apps, { latest: '2.4.1', total: 0, old: 0, unknown: 0, at: T0 }); assert.deepEqual(srv.boot, { at: T0 - 120 * MIN, last: 'clean', lastStop: T0 - 121 * MIN, signal: 'SIGTERM' });
        assert.deepEqual(R.lookItems(fresh(), srv, T0 + MIN, cfg(), {}), []);                                   // 0 은 살펴볼 것이 아니다
        assert.deepEqual(R.dayLines(srv, '2026-12-15', T0 + MIN).filter((x) => /^처리할 것/.test(x.text)), []);   // 0건이면 줄이 없다
        assert.deepEqual(R.weekLines(srv, '2026-12-15', T0 + MIN)[0].text, '옛 버전 앱을 쓰는 휴대폰 0대');      // 0대는 0대(자료 없음이 아니다) · 전체 0대면 % 를 적지 않는다
    });
    await test('★[3단계 칸 일부 null] 서버가 못 만든 칸(null)은 그 칸만 「모름」 — 나머지 칸은 그대로 · 0·정상으로 바꾸지 않는다 · 살펴볼 것도 만들지 않는다', () => {
        const srv = got({ warn: null, roll: null, apps: null, disk: null, gaps: null, boot: null, err: null });
        assert.deepEqual([srv.warn, srv.apps, srv.disk, srv.boot], [null, null, null, null]); assert.deepEqual(srv.gaps, { list: null, at: T0 }); assert.deepEqual(srv.fails, { err: null, cut: 0, at: T0 });
        assert.deepEqual({ ...srv.roll, interrupted: undefined }, { at: 0, sending: null, pending: null, dropped: null, maint: null, interrupted: undefined });
        const c = ck(srv, T0 + MIN);
        for (const id of SRV_IDS) assert.equal(c[id].level, 'unknown', id);
        assert.equal(c.warn.sub, '서버가 이 값을 주지 않았습니다'); assert.equal(c.gaps.sub, '서버가 끊긴 자료를 세지 못했습니다'); assert.equal(c.pull.level, 'ok');
        assert.deepEqual(R.lookItems(fresh(), srv, T0 + MIN, cfg(), {}), []);
        assert.equal(R.weekLines(srv, '2026-12-15', T0 + MIN)[0].text, '옛 버전 앱을 쓰는 휴대폰 자료 없음');    // 0대라고 적지 않는다
        // 칸 안쪽 일부만 null — 출석부의 대기 줄을 못 읽었다(점검 모드는 꺼짐) · 점검 설정 파일이 깨져 on:null · 출처를 모름 · 저장 공간 % 가 글자
        const p = ck(got({ roll: { ...SV().roll, pending: null } }), T0 + MIN).send; assert.deepEqual([p.level, p.text], ['unknown', '모름']);
        assert.equal(got({ roll: { ...SV().roll, maint: { on: null } } }).roll.maint, null);
        const w = ck(got({ warn: { source: 'kma', mmisOkAt: T0, bulletinOkAt: T0 } }), T0 + MIN).warn; assert.deepEqual([w.level, w.sub], ['unknown', '서버가 어느 출처로 받는지 알려 주지 않았습니다']);
        assert.equal(got({ disk: { pct: 'x' } }).disk, null); assert.equal(got({ disk: { pct: 140 } }).disk.pct, 100);
        assert.equal(got({ todo: { chat: { n: 2, oldest: T0 - 60 * MIN }, claude: null } }).todo.decide, null);
        assert.match(R.dayLines(got({ todo: { chat: { n: 2, oldest: T0 - 60 * MIN }, claude: null } }), '2026-12-15', T0 + MIN)[0].sub, /가장 오래된 것 12:00부터 · 13:00 값 · 정하실 것·통보문 확인·댓글 신고 모름/);
    });
    await test('★[3단계 옛 서버] 새 칸이 아예 없는 서버 — 받아 오기는 정상 · 서버 항목은 「모름」 · 앞에 받은 값은 건드리지 않고 12분이 지나면 「모름」(그때 값은 아랫글에)', () => {
        const old = { now: T0, since: 'A', req: 10, slow: 0, visits: {}, pushes: [], relay: null };
        const a = T.emptySrv(); T.absorb(a, old, T0);
        assert.deepEqual([a.fails, a.warn, a.roll, a.apps, a.disk, a.gaps, a.boot, a.boots], [null, null, null, null, null, null, null, []]);
        const c = ck(a, T0 + MIN); assert.equal(c.pull.level, 'ok');
        for (const id of [...SRV_IDS, 'relay']) assert.deepEqual([c[id].level, c[id].text], ['unknown', '모름'], id);
        assert.equal(R.report(fresh(), T0 + MIN, cfg(), a).roll.known, false); assert.equal(R.report(fresh(), T0 + MIN, cfg(), a).gaps, null);
        // 새 서버에서 받은 뒤 옛 서버로 돌아갔다(되돌린 배포) — 값은 그대로 두고 받은 때도 그대로라 12분 뒤 「모름」
        const b = got({ disk: { pct: 85 } }); T.absorb(b, { ...old, now: T0 + 10 * MIN }, T0 + 10 * MIN);
        assert.deepEqual(b.disk, { pct: 85, at: T0 }); const d = ck(b, T0 + 13 * MIN).disk;
        assert.deepEqual([d.level, d.text, d.sub, d.was], ['unknown', '모름', '13:00에는 85%', 'bad']);
        // 한 번도 받은 적이 없으면 「아직 확인 전」(모름과 다르다)
        assert.deepEqual(R.checks(fresh(), T.emptySrv(), T0, cfg()).list.filter((x) => x.group === 'server').map((x) => x.text), Array(6).fill('아직 확인 전'));
        assert.deepEqual(R.checks(fresh(), null, T0, cfg()).list.filter((x) => x.group === 'server').map((x) => x.text), Array(6).fill('아직 확인 전'));
    });
    await test('★[3단계 12분 넘은 값] 받은 지 12분(KNOWN_MIN — 10분마다 받아 오는 때가 조금씩 늦어 2분 여유)까지는 그대로 · 넘으면 「모름」 + 「13:00에는 …」 · 이상이었으면 was:bad · 살펴볼 것에서도 빠지고 그 자리에 「서버 요약을 … 받지 못했습니다」(끊긴 특보는 남는다)', () => {
        const srv = got({ warn: { source: 'bulletin', mmisOkAt: T0, bulletinOkAt: T0 - 12 * MIN }, disk: { pct: 91 }, gaps: [{ id: 'swell', name: '너울', since: T0 - 30 * MIN, reason: '시간초과', notified: true }],
            roll: { ...SV().roll, interrupted: [{ at: T0 - 5 * MIN, label: '풍랑경보 발효', foundAt: T0 - 2 * MIN, stale: false }] } });
        const a = ck(srv, T0 + 12 * MIN), b = ck(srv, T0 + 12 * MIN + 1);
        assert.deepEqual([a.warn.level, a.warn.text, a.warn.sub], ['bad', '12:48부터 새로 안 들어옴', '통보문 기준 · 앱의 특보 화면이 잠겨 있습니다']);
        assert.deepEqual([b.warn.level, b.warn.text, b.warn.sub, b.warn.was], ['unknown', '모름', '13:00에는 12:48부터 새로 안 들어옴', 'bad']);
        assert.deepEqual([b.disk.sub, b.gaps.sub], ['13:00에는 91%', '13:00에는 1가지 끊김']);
        assert.equal('was' in ck(got(), T0 + 13 * MIN).disk, false);                                              // 그때 정상이었으면 세모 없음
        assert.equal(R.lookItems(fresh(), srv, T0 + 12 * MIN, cfg(), {}).length, 4);
        assert.deepEqual(R.lookItems(fresh(), srv, T0 + 12 * MIN + 1, cfg(), {}).map((x) => x.text), ['다시 시작으로 끊긴 특보 알림 · 12:55', '서버 요약을 13:00 뒤로 받지 못했습니다']);   // 서버 항목이 빠지는 바로 그때 이 줄이 뜬다(살펴볼 것이 조용해지지 않게)
        assert.equal(R.dayLines(got({ roll: { ...SV().roll, pending: { n: 2, oldest: T0 } } }), '2026-12-15', T0 + 13 * MIN).some((x) => /못 나간/.test(x.text)), false);   // 낡은 대기 줄은 브리핑에도 안 쓴다
        // 하루를 넘긴 값은 날짜까지 적는다
        assert.equal(ck(srv, T0 + 12 * HOUR).disk.sub, '12/15 13:00에는 91%');
    });
    await test('★[3단계 특보 안 들어옴 기준] 통보문 10분(bulletin_status STALE_MS) · MMIS 5분(collect_fail_alert minFailMs) — 서버가 알려 준 때 기준 · 성공 기록이 없으면 서버가 뜬 때부터', () => {
        const w = (source, ok, extra = {}) => ck(got({ warn: { source, mmisOkAt: source === 'mmis' ? ok : null, bulletinOkAt: source === 'bulletin' ? ok : null }, ...extra }), T0 + MIN).warn;
        assert.equal(w('bulletin', T0 - 10 * MIN).level, 'ok'); assert.equal(w('bulletin', T0 - 10 * MIN - 1000).level, 'bad');
        assert.equal(w('mmis', T0 - 5 * MIN).level, 'ok'); assert.deepEqual([w('mmis', T0 - 5 * MIN - 1000).text, w('mmis', T0 - 5 * MIN - 1000).sub], ['12:54부터 새로 안 들어옴', 'MMIS 기준 · 서버가 1분마다 다시 받는 중']);
        assert.deepEqual(R.WARN_LATE, { bulletin: 10 * MIN, mmis: 5 * MIN });
        const late = w('bulletin', null, { since: new Date(T0 - 11 * MIN).toISOString() }), fresh2 = w('bulletin', null, { since: new Date(T0 - 3 * MIN).toISOString() });
        assert.deepEqual([late.level, late.text], ['bad', '서버가 뜬 12:49부터 새로 안 들어옴']);
        assert.deepEqual([fresh2.level, fresh2.sub], ['unknown', '서버가 막 떠서 아직 받은 기록이 없습니다']);
        const look = (source, ok) => R.lookItems(fresh(), got({ warn: { source, mmisOkAt: ok, bulletinOkAt: ok } }), T0 + MIN, cfg(), {})[0];
        assert.deepEqual([look('bulletin', T0 - 20 * MIN).text, look('bulletin', T0 - 20 * MIN).sub], ['특보 통보문을 12:40부터 못 받음', '앱의 특보 화면이 잠겨 있습니다']);
        assert.deepEqual([look('mmis', T0 - 20 * MIN).text, look('mmis', T0 - 20 * MIN).sub], ['특보 자료가 12:40부터 새로 안 들어옴', '앱의 특보는 12:40 것 · 서버가 1분마다 다시 받는 중']);
    });
    await test('★[3단계 살펴볼 것 차례] 빨강(특보 안 들어옴 → 점검 막힘 → 못 나감 → 끊긴 특보 → 휴대폰 → Fly 열쇠 → 끝내 못 나감) 다음 노랑(점검 켜짐 · 끊긴 자료 · 저장 공간) · 9시 제목 N가지에 들어간다', () => {
        const r = (o) => ({ ...SV().roll, ...o });
        const srv = got({ warn: { source: 'bulletin', mmisOkAt: T0, bulletinOkAt: T0 - 30 * MIN }, roll: r({ pending: { n: 2, oldest: T0 - 4 * MIN }, dropped: { n: 1, last: T0 - 50 * MIN }, maint: { on: true, since: T0 - 9 * MIN, blockedN: 3, lastBlocked: T0 - MIN },
            interrupted: [{ at: T0 - 7 * MIN, label: '풍랑경보 발효', foundAt: T0 - 2 * MIN, stale: false }, { at: T0 - 6 * MIN, label: '강풍주의보', foundAt: T0 - 2 * MIN, stale: true }] }),
            gaps: [{ id: 'swell', name: '너울', since: T0 - 30 * MIN, reason: '시간초과', notified: true }, { id: 'marineBuoys', name: '기상부이 관측', since: T0 - 90 * MIN, reason: null, notified: true }], disk: { pct: 80 } });
        const s = fresh(); s.fly = { at: T0, ok: true, key: true, text: 'Fly 응답 401' };
        const l = R.lookItems(s, srv, T0 + MIN, cfg(), { devices: 0 });
        assert.deepEqual(l.map((x) => [x.level, x.text]), [
            ['red', '특보 통보문을 12:30부터 못 받음'], ['red', '점검 모드 12:51부터 · 막힌 알림 3건'], ['red', '못 나간 특보 알림 2건 · 12:56부터'], ['red', '다시 시작으로 끊긴 특보 알림 · 12:54 외 1건'],
            ['red', '알림 받는 휴대폰이 없습니다'], ['red', '등급을 바꿀 수 없음 · Fly 열쇠 문제'], ['red', '끝내 못 나간 특보 알림 1건'],
            ['yellow', '끊긴 자료 2가지 · 11:30부터'], ['yellow', '저장 공간 80% · 80% 넘음']]);
        assert.equal(l[2].sub, '점검 모드를 꺼야 다시 보냅니다');
        assert.equal(l[7].sub, '기상부이 관측 11:30 · 너울 12:30');
        const acts = [{ t: 'push', daily: true, title: '감시 정상', body: '감시자가 살아 있습니다.' }]; R.applyLooks(acts, l, s);
        assert.equal(acts[0].title, '감시 정상 · 살펴볼 것 9가지'); assert.match(acts[0].body, /^특보 통보문을 12:30부터 못 받음\n/);
        // 점검 모드인데 막힌 것이 없으면 노랑 · 79% 는 아니다 · 끊긴 자료 하나는 이름으로
        const y = R.lookItems(fresh(), got({ roll: r({ maint: { on: true, since: T0 - 9 * MIN, blockedN: 0 } }), disk: { pct: 79 }, gaps: [{ id: 'swell', name: '너울', since: T0 - 30 * MIN, reason: '시간초과', notified: true }] }), T0 + MIN, cfg(), {});
        assert.deepEqual(y.map((x) => [x.level, x.text, x.sub]), [['yellow', '점검 모드 12:51부터 · 막힌 알림 없음', '켜 둔 동안 특보 알림이 나가지 않습니다'], ['yellow', '너울 12:30부터 끊김', '시간초과']]);
    });
    await test('★[3단계 끊긴 특보 24시간] 찾은 때부터 24시간 빨간 줄 — 서버가 목록에서 빼도 · 받은 값이 낡아도 남고 · 사람이 끄는 길이 없다 · 24시간 지나면 사라진다 · 같은 발송은 한 줄', () => {
        const cut = { at: T0 - 7 * MIN, label: '풍랑경보 발효', foundAt: T0 - 2 * MIN, stale: false }, srv = got({ roll: { ...SV().roll, interrupted: [cut] } });
        T.absorb(srv, SV({ roll: { ...SV().roll, interrupted: [] } }), T0 + 10 * MIN);           // 서버가 기록을 잃었다(볼륨) — 감시자는 들고 있다
        T.absorb(srv, SV({ roll: null }), T0 + 20 * MIN);                                          // 출석부를 못 만들었다 — 끊긴 목록은 이어 간다
        assert.equal(srv.roll.interrupted.length, 1);
        T.absorb(srv, SV({ roll: { ...SV().roll, interrupted: [{ ...cut, foundAt: T0 }] } }), T0 + 30 * MIN); assert.equal(srv.roll.interrupted.length, 1);   // 같은 발송(시작한 때·이름)은 한 줄 · 처음 찾은 때(12:58)를 둔다 — 아래 24시간이 그때부터
        const at = (t) => R.lookItems(fresh(), srv, t, cfg(), {}).map((x) => x.text);
        assert.deepEqual(at(T0 + 23 * HOUR), ['다시 시작으로 끊긴 특보 알림 · 12/15 12:53', '서버 요약을 12/15 13:30 뒤로 받지 못했습니다']);   // 받아 오기가 멈춰도 빨간 줄은 남는다 · 날을 넘기면 날짜까지(검토 L3)
        assert.deepEqual(at(T0 - 2 * MIN + 24 * HOUR), ['서버 요약을 12/15 13:30 뒤로 받지 못했습니다']);
        assert.equal(R.report(fresh(), T0 + 23 * HOUR, cfg(), srv).roll.interrupted.length, 1); assert.equal(ck(srv, T0 + 5 * MIN).send.text, '다시 시작으로 끊긴 알림 1건');
        const many = got({ roll: { ...SV().roll, interrupted: Array.from({ length: 30 }, (_, i) => ({ at: T0 - i * MIN, label: 'x' + i, foundAt: T0 - i * MIN })) } });
        assert.equal(many.roll.interrupted.length, 20);                                             // 저장 칸이 자라지 않게 20건까지
    });
    await test('★[3단계 시간 값] hourRows: 날짜별로 나눔 · 아직 안 온 시간과 8일 넘은 시간은 버림 · cpu 칸은 서버가 줄 때만 · mergeDay: 칸마다 큰 값(다시 떠서 0 부터 센 값이 줄이지 않음) · top 은 센 수가 큰 쪽', () => {
        const h = (o) => ({ req: 9, slow: 1, err: 2, cut: 0, top: [{ f: 'GET /api/' + 'a'.repeat(60), n: 1, max: 4100 }], lagP99: 12, lagMax: 40, rssMb: 400, heapMb: 180, ...o });
        const rows = T.hourRows({ hours: { '2026-12-15T13': h({ cpuBusy: 130, cpuSteal: 2.7 }), '2026-12-15T00': h({ err: null }), '2026-12-15T14': h(), '2026-12-07T12': h(), bad: h(), '2026-12-15T12': 'x' },
            screenErrors: { '2026-12-15T13': { n: 14, over: 0, phones: 3, topVer: '2.4.0', vers: { '2.4.0': 10 }, kinds: {}, top: [{ m: 'TypeError', n: 9 }] } } }, T0 + 10 * MIN);
        assert.deepEqual(Object.keys(rows), ['2026-12-15']); assert.deepEqual(Object.keys(rows['2026-12-15'].h).sort(), ['2026-12-15T00', '2026-12-15T13']);
        const r13 = rows['2026-12-15'].h['2026-12-15T13'];
        assert.deepEqual(r13, { err: 2, cut: 0, top: [{ f: ('GET /api/' + 'a'.repeat(60)).slice(0, 40), n: 1, max: 4100 }], lagP99: 12, lagMax: 40, rssMb: 400, heapMb: 180, cpuBusy: 100, cpuSteal: 2 });
        assert.equal('cpuBusy' in rows['2026-12-15'].h['2026-12-15T00'], false); assert.equal(rows['2026-12-15'].h['2026-12-15T00'].err, null);   // 못 읽은 CPU 는 칸 없음 · 못 센 값은 null
        assert.deepEqual(rows['2026-12-15'].s['2026-12-15T13'], { n: 14, over: 0, phones: 3, topVer: '2.4.0', top: [{ m: 'TypeError', n: 9 }] });
        assert.deepEqual(T.hourRows({}, T0), {}); assert.deepEqual(T.hourRows({ hours: null, screenErrors: [] }, T0), {});   // 옛 서버 · 못 만든 칸
        const day = rows['2026-12-15'], again = T.hourRows({ hours: { '2026-12-15T13': h({ err: 1, lagMax: 90, top: [], cpuBusy: null }) }, screenErrors: { '2026-12-15T13': { n: 2, topVer: '2.3.0', top: [] } } }, T0 + 20 * MIN)['2026-12-15'];
        const m = T.mergeDay(day, again), x = m.h['2026-12-15T13'];
        assert.deepEqual([x.err, x.lagMax, x.cpuBusy, x.top.length], [2, 90, 100, 1]);              // 줄지 않는다 · 더 큰 값 · top 은 센 수가 큰 앞의 것
        assert.deepEqual([m.s['2026-12-15T13'].n, m.s['2026-12-15T13'].topVer], [14, '2.4.0']);
        assert.equal(day.h['2026-12-15T13'].lagMax, 40);                                            // 앞의 것을 고치지 않는다
        assert.deepEqual(T.mergeDay(undefined, again), again);
    });
    await test('★[1분 값 2026-12-20] minuteRows: 한 시간 칸별 · 아직 안 온 분·8일 넘은 분·꼴 아닌 칸은 버림 · 요청 칸 없는 분은 null · 덮은 때는 정각에서 자름 · mergeMinutes: 칸마다 큰 값 · 덮은 때 합침', () => {
        const now = Date.UTC(2026, 11, 15, 15, 10);   // 한국 12-16 00:10
        const rows = T.minuteRows({ minutes: { from: now - 30 * MIN, rows: {
            '2026-12-15T23:50': { req: 120, slow: 2, err: 0, cut: 1, top: { f: 'GET /api/' + 'b'.repeat(60), ms: 5600 }, lagMax: 800 },
            '2026-12-16T00:05': { lagMax: 30 }, '2026-12-16T00:11': { req: 1 }, '2026-12-07T10:00': { req: 1 }, nope: { req: 1 }, '2026-12-16T00:06': 'x' } } }, now);
        assert.deepEqual(Object.keys(rows).sort(), ['2026-12-15T23', '2026-12-16T00']);
        assert.deepEqual(rows['2026-12-15T23'].m, { '50': [120, 2, 0, 1, 800, ('GET /api/' + 'b'.repeat(60)).slice(0, 40), 5600] });
        assert.deepEqual(rows['2026-12-16T00'].m, { '05': [null, null, null, null, 30, '', 0] });                     // 00:11 은 아직 안 온 분
        assert.deepEqual(rows['2026-12-15T23'].cov, [[now - 30 * MIN, now - 10 * MIN]]); assert.deepEqual(rows['2026-12-16T00'].cov, [[now - 10 * MIN, now]]);
        assert.deepEqual(T.minuteRows({}, now), {}); assert.deepEqual(T.minuteRows({ minutes: null }, now), {}); assert.deepEqual(T.minuteRows({ minutes: { rows: [] } }, now), {});
        assert.deepEqual(T.minuteRows({ minutes: { rows: { '2026-12-16T00:05': { req: 3 } } } }, now)['2026-12-16T00'].cov, []);   // from 을 모르면 덮은 때도 모른다
        const a = { m: { '34': [100, 0, 0, 0, 20, '', 0] }, cov: [[1000, 5000]] }, b = { m: { '34': [182, 1, null, 0, 10, 'POST /x', 5600], '35': [5, 0, 0, 0, 3, '', 0] }, cov: [[500000, 600000], [5000 + 30000, 90000]] };
        const m = T.mergeMinutes(a, b);
        assert.deepEqual(m.m['34'], [182, 1, 0, 0, 20, 'POST /x', 5600]); assert.deepEqual(m.cov, [[1000, 90000], [500000, 600000]]);   // 1분 안쪽 틈(5000~35000)은 이어 붙이고, 먼 것은 따로
        assert.deepEqual(a.m['34'], [100, 0, 0, 0, 20, '', 0]);                                                  // 앞의 것을 고치지 않는다
        assert.deepEqual(T.mergeMinutes(undefined, b).cov, [[35000, 90000], [500000, 600000]]); assert.deepEqual(T.mergeMinutes(undefined, { m: {}, cov: [[9, 3], 'x'] }).cov, []);
    });
    await test('★[1분 값 크기] 시간 칸 sm:<시> 가 가장 크게 찼을 때(60분 모두 · 칸마다 가장 큰 수 · 기능 이름 40자 한글 · 덮은 때 50개)도 128KiB 아래 — 하루 한 칸(1,440분)이면 넘는다', () => {
        const v8 = require('v8'), rows = {}, hr = '2026-12-15T13', now = Date.parse('2026-12-15T13:59:59+09:00');
        for (let i = 0; i < 60; i++) rows[`${hr}:${String(i).padStart(2, '0')}`] = { req: 1e9, slow: 1e9, err: 1e9, cut: 1e9, top: { f: '가'.repeat(60), ms: 1e9 }, lagMax: 1e9 };
        let d = T.minuteRows({ minutes: { from: now - 3 * HOUR, rows } }, now)[hr];
        for (let i = 0; i < 60; i++) d = T.mergeMinutes(d, { m: {}, cov: [[i * 200000, i * 200000 + 1000]] });
        assert.equal(Object.keys(d.m).length, 60); assert.equal(d.cov.length, 50);
        const json = Buffer.byteLength(JSON.stringify(d)), ser = v8.serialize(d).length;
        console.log(`   크기(가장 크게 찼을 때): 'sm:<시>' JSON ${json}B · v8 ${ser}B (하루 한 칸이면 약 ${Math.round(json * 24 / 1024)}KiB)`);
        assert.ok(json < 128 * 1024 && ser < 128 * 1024);
    });
    await test('★[3단계 /api/report] roll·srvHours·screen·boot·apps·disk·gaps·warn 를 계약 꼴로 · 모르면 null · marks.load 에 err·cut·top·lagMax(cpu 는 있을 때만) · 서버 시간 값만 있는 시간도 싣는다', () => {
        const srv = got({ gaps: [{ id: 'swell', name: '너울', since: T0 - 30 * MIN, reason: '시간초과', notified: true }] });
        srv.hours['2026-12-15T12'] = { v: 4, r: 10, q: 0, m: 60 };
        const hrs = { h: { '2026-12-15T12': { err: 1, cut: 0, top: [], lagP99: 3, lagMax: 9, rssMb: 1, heapMb: 1, cpuBusy: 20 }, '2026-12-15T11': { err: null, cut: 2, top: null, lagMax: null }, '2026-12-01T00': { err: 9 } },
            s: { '2026-12-15T12': { n: 3, over: 0, phones: 1, topVer: null, top: [] } } };
        const rp = R.report(fresh(), T0 + MIN, cfg(), srv, hrs);
        assert.deepEqual(rp.roll, { at: T0, known: true, sending: [], pending: { n: 0, oldest: null }, dropped: { n: 0, last: null }, maint: { on: false, since: null, blockedN: 0, lastBlocked: null }, interrupted: [] });
        assert.deepEqual(Object.keys(rp.srvHours), ['2026-12-15T11', '2026-12-15T12']); assert.deepEqual(Object.keys(rp.screen), ['2026-12-15T12']);   // 8일 넘은 칸은 뺀다
        assert.deepEqual(rp.gaps, [{ id: 'swell', name: '너울', since: T0 - 30 * MIN, reason: '시간초과', notified: true }]); assert.deepEqual(rp.disk, { pct: 0, at: T0 }); assert.equal(rp.warn.source, 'bulletin'); assert.equal(rp.boot.last, 'clean');
        const ld = Object.fromEntries(rp.marks.load.map((x) => [x.h, x])), H = (k) => Date.parse(k + ':00:00+09:00') / HOUR;
        assert.deepEqual(ld[H('2026-12-15T12')], { h: H('2026-12-15T12'), v: 4, r: 10, q: 0, m: 60, err: 1, cut: 0, top: [], lagMax: 9, cpuBusy: 20 });
        assert.deepEqual(ld[H('2026-12-15T11')], { h: H('2026-12-15T11'), v: null, r: null, q: null, m: 0, err: null, cut: 2, top: null, lagMax: null });   // 접속·요청을 못 받은 시간 — 모름(0 아님)
        const none = R.report(fresh(), T0, cfg(), null);
        assert.deepEqual([none.roll.known, none.roll.sending, none.roll.pending, none.srvHours, none.boot, none.apps, none.disk, none.gaps, none.warn], [false, null, null, {}, null, null, null, null, null]);
    });
    await test('★[3단계 검토 M1] 끊긴 자료는 서버가 관리자에게 알린 것(notified — 자료별 알림 기준을 넘음)만 「살펴볼 것」·9시 N가지에 — 기준 전의 잠깐 실패는 감시 항목 화면에만 · notified 칸이 없는 서버도 「살펴볼 것」에 안 싣는다', () => {
        const g = (o) => got({ gaps: [{ id: 'swell', name: '너울', since: T0 - 30 * MIN, reason: '시간초과', ...o }] });
        assert.deepEqual(R.lookItems(fresh(), g({ notified: false }), T0 + MIN, cfg(), {}), []);
        assert.deepEqual(R.lookItems(fresh(), g({}), T0 + MIN, cfg(), {}), []);
        assert.deepEqual([ck(g({ notified: false }), T0 + MIN).gaps.level, ck(g({ notified: false }), T0 + MIN).gaps.text], ['bad', '1가지 끊김']);   // 감시 항목 화면에는 보인다
        assert.deepEqual(R.lookItems(fresh(), g({ notified: true }), T0 + MIN, cfg(), {}).map((x) => x.text), ['너울 12:30부터 끊김']);
        // 하나는 알렸고 하나는 아직 — 알린 것만 센다
        const two = got({ gaps: [{ id: 'swell', name: '너울', since: T0 - 30 * MIN, notified: false }, { id: 'kma', name: '특보', since: T0 - 8 * MIN, notified: true }] });
        assert.deepEqual(R.lookItems(fresh(), two, T0 + MIN, cfg(), {}).map((x) => x.text), ['특보 12:52부터 끊김']);
    });
    await test('★[3단계 검토 M2] 30분 넘게 안 끝난 「보내는 중」(stale)은 정상이 아니다 — 감시 항목 「보내다 멈춘 듯한 알림 N건」(가장 오래된 때) · 「살펴볼 것」 노란 줄 · 30분 안이면 그대로 정상', () => {
        const sv = (sending) => got({ roll: { ...SV().roll, sending } });
        const ok = sv([{ sid: 'a', at: T0 - 5 * MIN, label: '풍랑경보 발효', stale: false }]);
        assert.equal(ck(ok, T0 + MIN).send.level, 'ok'); assert.deepEqual(R.lookItems(fresh(), ok, T0 + MIN, cfg(), {}), []);
        const st = sv([{ sid: 'a', at: T0 - 40 * MIN, label: '강풍주의보', stale: true }, { sid: 'b', at: T0 - 3 * HOUR, label: '풍랑경보 발효', stale: true }, { sid: 'c', at: T0 - MIN, label: 'x', stale: false }]);
        const c = ck(st, T0 + MIN).send;
        assert.deepEqual([c.level, c.text, c.sub], ['bad', '보내다 멈춘 듯한 알림 2건', '10:00부터 보내는 중 · 30분 넘게 안 끝남']);
        assert.deepEqual(R.lookItems(fresh(), st, T0 + MIN, cfg(), {}).map((x) => [x.level, x.text, x.sub]), [['yellow', '보내다 멈춘 듯한 특보 알림 2건 · 10:00부터', '「풍랑경보 발효」 · 30분 넘게 안 끝남 · 특보 알림 발송에서 확인']]);
        assert.deepEqual(R.lookItems(fresh(), st, T0 + 13 * MIN, cfg(), {}).map((x) => x.text), ['서버 요약을 13:00 뒤로 받지 못했습니다']);   // 낡은 값이면 빠지고 그 자리에 이 줄
    });
    await test('★[3단계 검토 M3] 4-10 누른 휴대폰 수 · 걸린 초가 서버에서 하루 정리까지 이어진다 — null 은 모름 그대로(0 아님) · 칸이 없는 옛 서버면 칸도 없다 · 나중에 받은 값(늘어난 누름)으로 바뀐다', () => {
        const srv = T.emptySrv();
        T.absorb(srv, SV({ pushes: [{ at: T0, title: '풍랑경보 발효', count: 760, missed: 0, secs: 41, opened: 120, openedAnon: 3 }, { at: T0 + MIN, title: '시험', count: 1, missed: 0, secs: null, opened: null, openedAnon: null }] }), T0 + 2 * MIN);
        let ps = T.dayTraffic(srv, '2026-12-15').pushes;
        assert.deepEqual(ps.map((x) => [x.title, x.count, x.opened, x.openedAnon, x.secs]), [['풍랑경보 발효', 760, 120, 3, 41], ['시험', 1, null, null, null]]);
        T.absorb(srv, SV({ pushes: [{ at: T0, title: '풍랑경보 발효', count: 760, missed: 0, secs: 41, opened: 300, openedAnon: 5 }] }), T0 + 12 * MIN);
        ps = T.dayTraffic(srv, '2026-12-15').pushes; assert.equal(ps[0].opened, 300);
        const old = T.emptySrv(); T.absorb(old, SV({ pushes: [{ at: T0, title: 'x', count: 2, missed: 0 }] }), T0 + MIN);
        assert.equal('opened' in T.dayTraffic(old, '2026-12-15').pushes[0], false);
    });
    await test('★[3단계 검토 M4] 화면 오류: 서버가 화면 오류 목록을 준 시간만 「0건」 칸을 채운다 — 목록이 null(서버가 못 만듦)이면 칸 없음(모름) · 오류가 있던 시간은 그 값 · 합칠 때 0 이 앞의 값을 줄이지 않는다', () => {
        const hours = { '2026-12-15T12': { err: 0, cut: 0 }, '2026-12-15T13': { err: 0, cut: 0 } };
        const a = T.hourRows({ hours, screenErrors: { '2026-12-15T13': { n: 4, over: 0, phones: 1, top: [] } } }, T0 + 10 * MIN)['2026-12-15'].s;
        assert.deepEqual(a['2026-12-15T12'], { n: 0, over: 0, phones: 0, topVer: null, top: [] }); assert.equal(a['2026-12-15T13'].n, 4);
        assert.deepEqual(T.hourRows({ hours, screenErrors: null }, T0 + 10 * MIN)['2026-12-15'].s, {});
        const m = T.mergeDay({ h: {}, s: a }, T.hourRows({ hours, screenErrors: {} }, T0 + 20 * MIN)['2026-12-15']);
        assert.equal(m.s['2026-12-15T13'].n, 4);
    });
    await test('★[3단계 검토 L2] 9시·오늘 줄의 「처리할 것」은 받은 지 12분 안의 값만 — 낡은 값을 지금 것처럼 적지 않는다', () => {
        const srv = got({ todo: { chat: { n: 3, oldest: T0 - HOUR }, claude: { n: 0, oldest: null }, bulletin: { n: 0, oldest: null }, reports: { n: 0, oldest: null }, legal: 0 } });
        assert.equal(R.dayLines(srv, '2026-12-15', T0 + MIN).some((x) => /처리할 것/.test(x.text)), true);
        assert.equal(R.dayLines(srv, '2026-12-15', T0 + 13 * MIN).some((x) => /처리할 것/.test(x.text)), false);
    });
    await test('★[3단계 브리핑 줄] 처리할 것(가장 오래된 것) · 끝내 못 나감 · 끊긴 특보 · 갑자기 꺼짐 · 한 주의 옛 버전 앱 · 9시 알림 본문(처리할 것은 둘째 줄 · 「모름」 줄은 붙이지 않음)', () => {
        const srv = got({ todo: { chat: { n: 2, oldest: T0 - 26 * HOUR }, claude: { n: 1, oldest: T0 - HOUR }, bulletin: { n: 0 }, reports: { n: 0 }, legal: 5 },
            roll: { ...SV().roll, dropped: { n: 1, last: T0 - 30 * MIN }, interrupted: [{ at: T0 - 7 * MIN, label: '풍랑경보 발효', foundAt: T0 - 2 * MIN }] },
            boot: { at: T0 - 120 * MIN, last: 'sudden' }, apps: { latest: '2.4.1', total: 812, old: 41, unknown: 15 } });
        srv.hours['2026-12-15T12'] = { v: 4 };
        assert.deepEqual(R.dayLines(srv, '2026-12-15', T0 + MIN).map((x) => x.text), ['처리할 것 3건 · 문의 답장 2 · 정하실 것 1', '끝내 못 나간 특보 알림 1건', '다시 시작으로 끊긴 특보 알림 1건 · 12:53', '서버가 갑자기 꺼졌다 켜짐 · 11:00']);
        assert.equal(R.dayLines(srv, '2026-12-15', T0 + MIN)[0].sub, '가장 오래된 것 12/14 11:00부터 · 13:00 값');   // 법령 검토는 「처리할 것」에 넣지 않는다(관리 탭 숫자)
        assert.deepEqual(R.dayLines(null, '2026-12-15', T0).map((x) => x.text), ['특보 알림이 나갔는지 모름 — 서버 자료를 못 받은 날']);
        const wk = R.weekLines(srv, '2026-12-15', T0 + MIN);
        assert.deepEqual(wk.map((x) => x.text), ['옛 버전 앱을 쓰는 휴대폰 41대 · 5%', '서버가 갑자기 꺼졌다 켜짐 1번', '다시 시작으로 끊긴 특보 알림 1건']);
        assert.equal(wk[0].sub, '최근 7일에 앱을 연 812대 가운데 · 최신 2.4.1 · 버전 모름 15대 · 13:00 값');
        // 다음날 9시 알림 — 어제 일이 「어제」 정리 끝에 붙는다 · 처리할 것은 받은 지 10분 안이 아니어도(9시 전 마지막 값) 둘째 줄
        const nine = Date.UTC(2026, 11, 16, 0, 0); T.absorb(srv, SV({ todo: { chat: { n: 2, oldest: T0 - 26 * HOUR } }, roll: srv.roll && { ...SV().roll, dropped: { n: 1, last: T0 - 30 * MIN } } }), nine - 5 * MIN);
        const s = fresh(), acts = [{ t: 'push', daily: true, title: '감시 정상', body: '감시자가 살아 있습니다.' }]; R.briefs(s, acts, nine, cfg(), srv);
        assert.match(acts[0].body, /^처리할 것 2건 · 문의 답장 2\n감시자가 살아 있습니다\. · 어제: /); assert.match(acts[0].body, / 끝내 못 나간 특보 알림 1건\. 다시 시작으로 끊긴 특보 알림 1건 · 12:53\. 서버가 갑자기 꺼졌다 켜짐 · 11:00\.$/);
        assert.doesNotMatch(acts[0].body, /나갔는지 모름|자료 없음/);
        const empty = [{ t: 'push', daily: true, title: '감시 정상', body: '감시자가 살아 있습니다.' }]; R.briefs(fresh(), empty, nine, cfg(), null);
        assert.doesNotMatch(empty[0].body, /나갔는지 모름|처리할 것/);                                   // 서버 값이 없을 때 매일 같은 줄이 붙지 않는다
    });
    await test('★[3단계 크기] 가장 크게 찼을 때 — 저장 칸 \'srv\' 와 하루 칸 \'sh:<날>\' 이 각각 128KiB(옛 KV 기반 값 한도 · 가장 엄한 쪽) 아래', () => {
        const v8 = require('v8'), K = '가', big = (n) => K.repeat(n);
        // 'srv' — 종전 칸(알림 300건 · 시간 192칸 · 알림 넘기기)을 가장 크게 채우고, 3단계 칸도 한도까지(끊긴 특보 20 · 켜진 기록 30 · 끊긴 자료 30)
        const srv = T.emptySrv(); let now = T0 - 8 * DAY;
        for (let i = 0; i < 8 * 24 * 6; i++) {
            now += 10 * MIN; const d = L.kst(now).day;
            T.absorb(srv, SV({ now, since: 'A', req: i * 1e5, slow: i * 1e3, visits: { [d]: Object.fromEntries(Array.from({ length: 24 }, (_, h) => [String(h).padStart(2, '0'), 99999])) },
                pushes: Array.from({ length: 50 }, (_, j) => ({ at: now - j * 1000, title: big(60), count: 123456, missed: 12345 })),
                relay: { key: 'file', ok: 99999, fail: 99999, lastOk: now, lastFail: { at: now, why: big(200), title: big(200) } },
                warn: { source: 'bulletin', mmisOkAt: now, bulletinOkAt: now },
                roll: { sending: Array.from({ length: 9 }, () => ({ at: now, label: big(80), stale: true })), pending: { n: 99999, oldest: now }, dropped: { n: 99999, last: now }, maint: { on: true, since: now, blockedN: 99999, lastBlocked: now },
                    interrupted: Array.from({ length: 3 }, (_, j) => ({ at: now - j, label: big(80) + i, foundAt: now, stale: true })) },
                todo: { chat: { n: 999, oldest: now }, claude: { n: 999, oldest: now }, bulletin: { n: 999, oldest: now }, reports: { n: 999, oldest: now }, legal: 999 },
                apps: { latest: big(30), total: 1e6, old: 1e6, unknown: 1e6 }, disk: { pct: 99 },
                gaps: Array.from({ length: 40 }, (_, j) => ({ id: big(50) + j, name: big(50), since: now, reason: big(100) })),
                boot: { at: now, last: 'sudden', lastStop: now, signal: big(20) } }), now);
        }
        assert.equal(srv.roll.interrupted.length, 20); assert.equal(srv.boots.length, 30); assert.equal(srv.gaps.list.length, 30); assert.equal(srv.pushes.length, 300); assert.equal(Object.keys(srv.hours).length, 192);
        // 하루 칸 — 24시간 모두 · 칸마다 가장 긴 값(느렸던 기능 3개 40자 · 화면 오류 3개 100자 · 버전 20자)
        const hours = {}, screen = {}, day = '2026-12-15';
        for (let h = 0; h < 24; h++) {
            const k = `${day}T${String(h).padStart(2, '0')}`;
            hours[k] = { req: 1e9, slow: 1e9, err: 1e9, cut: 1e9, top: Array.from({ length: 5 }, () => ({ f: big(60), n: 1e9, max: 1e9 })), lagP99: 1e9, lagMax: 1e9, rssMb: 1e9, heapMb: 1e9, cpuBusy: 100, cpuSteal: 100 };
            screen[k] = { n: 1e9, over: 1e9, phones: 1e9, topVer: big(40), top: Array.from({ length: 5 }, () => ({ m: big(200), n: 1e9 })) };
        }
        const sh = T.mergeDay(undefined, T.hourRows({ hours, screenErrors: screen }, Date.UTC(2026, 11, 15, 15, 0))[day]);
        assert.equal(Object.keys(sh.h).length, 24); assert.equal(Object.keys(sh.s).length, 24);
        const size = (o) => ({ json: Buffer.byteLength(JSON.stringify(o)), v8: v8.serialize(o).length });   // json = UTF-8 글자 수 · v8 = Durable Object 가 값을 담는 꼴(구조화 복제)에 가까운 수
        const a = size(srv), b = size(sh);
        console.log(`   크기(가장 크게 찼을 때 · 한글 채움): 'srv' JSON ${a.json}B · v8 ${a.v8}B / 'sh:<날>' JSON ${b.json}B · v8 ${b.v8}B`);
        for (const n of [a.json, a.v8, b.json, b.v8]) assert.ok(n < 128 * 1024, n);
    });

    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
