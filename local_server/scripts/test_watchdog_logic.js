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
    const L = await load('logic.mjs'), R = await load('report.mjs'), P = await load('probe.mjs'), W = await load('push.mjs'), F = await load('fly.mjs');
    const MIN = 60000, T0 = Date.UTC(2026, 11, 15, 4, 0);   // 2026-12-15 13:00 KST (고정)
    const OK = { ok: true, ms: 700 }, SLOW = { ok: true, ms: 4200 }, DOWN = { ok: false, ms: 20000 };
    const cfg = (o) => ({ ...L.DEFAULTS, ...o });
    /** 상태에 잰 값을 1분 간격으로 차례로 넣고, 나온 할 일을 전부 모은다. */
    const feed = (s, t, list, c = cfg()) => { const out = []; list.forEach((o, i) => out.push(...L.step(s, o, t + i * MIN, c))); return out; };
    const fresh = () => { const s = L.initialState(); s.daily = L.kst(T0).day; return s; };   // 「감시 정상」은 따로 본다
    /** 경고 상태까지 보낸다(장애 3번). */
    const alerted = (c = cfg()) => { const s = fresh(); feed(s, T0, [DOWN, DOWN, DOWN], c); return s; };
    /** 전용 CPU 로 올린 상태까지 보낸다(T0+3분에 올림). */
    const upped = (c = cfg()) => { const s = alerted(c); L.scaled(s, 'up', { ok: true, prevGuest: { cpu_kind: 'shared', cpus: 8, memory_mb: 2048 } }, T0 + 3 * MIN, c, 'user'); return s; };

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
        const s = upped(); assert.equal(s.phase, 'up'); assert.equal(s.holdMin, 60); assert.equal(s.prevGuest.cpus, 8);
        assert.deepEqual(feed(s, T0 + 3 * MIN, [DOWN, DOWN, DOWN]), []);
    });
    await test('올린 뒤 5분째에 「풀렸나」를 한 번만 알린다 (정상 / 여전히 나쁨)', () => {
        const s = upped(), a = feed(s, T0 + 6 * MIN, [OK, OK, OK, OK]); assert.equal(a.length, 1); assert.equal(a[0].title, '올린 뒤 정상');
        const s2 = upped(), b = feed(s2, T0 + 6 * MIN, [DOWN, DOWN, DOWN]); assert.equal(b.length, 1); assert.equal(b[0].title, '올렸는데도 느림');
    });
    await test('최소 유지 1시간 전에는 계속 정상이어도 내리지 않는다 → 1시간이 지나면 내린다', () => {
        const s = upped(), a = feed(s, T0 + 6 * MIN, new Array(57).fill(OK));   // T0+62분까지
        assert.equal(a.some((x) => x.t === 'scale'), false);
        assert.deepEqual(L.step(s, OK, T0 + 63 * MIN, cfg()), [{ t: 'scale', dir: 'down', by: 'auto' }]);   // 올린 지 60분
    });
    await test('유지 시간이 지났어도 느림이 끼면 그때부터 30분을 다시 센다', () => {
        const s = upped(); feed(s, T0 + 6 * MIN, new Array(50).fill(OK));        // ~T0+55분
        feed(s, T0 + 56 * MIN, [SLOW]);                                          // 느림 한 번
        const a = feed(s, T0 + 57 * MIN, new Array(29).fill(OK));                // 정상 29분(T0+57 ~ T0+85)
        assert.equal(a.some((x) => x.t === 'scale'), false);
        assert.deepEqual(L.step(s, OK, T0 + 87 * MIN, cfg()), [{ t: 'scale', dir: 'down', by: 'auto' }]);
    });
    await test('내릴 때 사용 시간과 추가 요금을 계산하고 달 누계에 더한다 (134분 → 약 0.14달러)', () => {
        const s = upped(), a = L.scaled(s, 'down', { ok: true }, T0 + 137 * MIN, cfg(), 'auto');
        assert.match(a[0].body, /전용 CPU 사용 2시간 14분, 추가 요금 약 0\.14달러\(약 200원\)/); assert.match(a[0].body, /이번 달 누계 2시간 14분/);
        assert.equal(s.phase, 'normal'); assert.equal(Math.round(s.months['2026-12']), 134);
        assert.match(s.log[s.log.length - 1].text, /^12\/15 15:17 원래 등급으로 되돌림 \(자동\)/);
    });
    await test('되돌린 뒤 30분 안에 다시 나빠져 또 올리면 유지 시간이 2시간, 또 그러면 4시간 (30분이 지난 뒤면 1시간)', () => {
        const again = (s, at) => { feed(s, at, [DOWN, DOWN, DOWN]); assert.equal(s.phase, 'alerted'); L.scaled(s, 'up', { ok: true }, at + 3 * MIN, cfg(), 'user'); return s.holdMin; };
        const s = upped(); L.scaled(s, 'down', { ok: true }, T0 + 100 * MIN, cfg(), 'auto');
        assert.equal(again(s, T0 + 110 * MIN), 120);
        L.scaled(s, 'down', { ok: true }, T0 + 300 * MIN, cfg(), 'auto'); assert.equal(again(s, T0 + 310 * MIN), 240);
        const s2 = upped(); L.scaled(s2, 'down', { ok: true }, T0 + 100 * MIN, cfg(), 'auto');
        assert.equal(again(s2, T0 + 140 * MIN), 60);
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
        assert.deepEqual(r, { ok: true, prevGuest: { cpu_kind: 'shared', cpus: 8, memory_mb: 2048 } });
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
        assert.equal(L.step(v, OK, T0 + 70 * MIN, cfg()).some((x) => x.t === 'scale'), false);                          // 66분 쉰 뒤 정상 1번 = 「30분 연속 정상」이 아니다
        assert.equal(feed(v, T0 + 71 * MIN, Array(29).fill(OK)).some((x) => x.t === 'scale'), false);
        assert.deepEqual(L.step(v, OK, T0 + 100 * MIN, cfg()).filter((x) => x.t === 'scale'), [{ t: 'scale', dir: 'down', by: 'auto' }]);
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
    await test('자동 내리기를 Fly 가 거절하면 알리고, 매분 다시 두드리지 않는다(30분 연속 정상을 다시 센다)', () => {
        const s = upped(); const first = feed(s, T0 + 4 * MIN, Array(60).fill(OK)).filter((x) => x.t === 'scale'); assert.deepEqual(first, [{ t: 'scale', dir: 'down', by: 'auto' }]);   // T0+63분
        const a = L.scaled(s, 'down', { ok: false, error: 'Fly 응답 409' }, T0 + 63 * MIN, cfg(), 'auto'); assert.equal(a[0].title, '등급 변경 실패'); assert.equal(s.phase, 'up');
        assert.equal(feed(s, T0 + 64 * MIN, Array(29).fill(OK)).some((x) => x.t === 'scale'), false);
        assert.deepEqual(L.step(s, OK, T0 + 93 * MIN, cfg()).filter((x) => x.t === 'scale'), [{ t: 'scale', dir: 'down', by: 'auto' }]);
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
    await test('서버 다시 시작: 켜진 시각이 바뀌면 기록에 남긴다 — 처음 본 값·못 읽은 값으로는 남기지 않고, 알림은 설정을 켰을 때만', () => {
        const s = fresh(), A = { ...OK, started: 'A' }, B = { ...OK, started: 'B' };
        assert.deepEqual(feed(s, T0, [OK, A, OK, A]), []); assert.equal(s.boots.length, 0);
        assert.deepEqual(feed(s, T0 + 4 * MIN, [B]), []); assert.deepEqual(s.boots, [T0 + 4 * MIN]); assert.match(s.log[s.log.length - 1].text, /서버가 다시 시작됨/);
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
        const n = mk('none'); assert.equal(n.length, 1); assert.equal(n[0].title, '감시 정상'); assert.doesNotMatch(n[0].body, /어제/);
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
        assert.deepEqual(s.prefs, { brief: 'daily', every: 3, after: true, boot: false }); assert.equal(none.changed, false);
        R.setPrefs(s, { every: true }, T0); R.setPrefs(s, { every: '0x8' }, T0); R.setPrefs(s, { __proto__: { brief: 'none' } }, T0); assert.equal(s.prefs.every, 3);   // 숫자가 아닌 것은 숫자로 바꿔 받지 않는다
        R.setPrefs(s, { brief: 'hours', every: 12, after: false, boot: true }, T0); assert.deepEqual(s.prefs, { brief: 'hours', every: 12, after: false, boot: true });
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
        assert.deepEqual(L.view(s, T0 + 6 * MIN, c).today, { slow: 0, down: 3 });
        assert.equal(L.view(s, T0 + 6 * MIN, c).stale, false); assert.equal(L.view(s, T0 + 9 * MIN, c).stale, true);   // 마지막으로 잰 지 3분이 넘으면 「감시자가 쉬고 있다」
    });
    await test('재기: 상태 확인 주소의 답에서 서버가 켜진 시각을 읽는다 — 못 읽어도 잰 값은 그대로 쓴다', async () => {
        const mk = (health) => async (u) => (u.endsWith('/api/health') ? health : { status: 200, body: { cancel: async () => {} } });
        const a = await P.probe('https://app.example', 1000, mk({ status: 200, json: async () => ({ status: 'ok', startedAt: '2026-12-15T09:11:35.554Z' }) }));
        assert.equal(a.ok, true); assert.equal(a.started, '2026-12-15T09:11:35.554Z');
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

    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
