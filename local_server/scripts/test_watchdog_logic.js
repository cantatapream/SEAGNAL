/**
 * 역할: 서버 바깥 감시자(watchdog/)의 판단을 시간만 넣어 가며 확인한다 — 언제 경고하고, 답이 없을 때 언제 자동으로 올리고,
 *       언제 되돌리고, 요금을 어떻게 세는지. 설계 문서(watchdog/DESIGN.md 「기다리는 동안 일어나는 일」 표)의 행과 1:1 이다.
 *       네트워크를 쓰지 않는다(Fly·푸시는 가짜 fetch). 시각은 고정값이라 언제 돌려도 결과가 같다.
 * [연계] watchdog/src/logic.mjs · probe.mjs · push.mjs · fly.mjs · scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 시험 스크립트 — node local_server/scripts/test_watchdog_logic.js
 */
'use strict';
const assert = require('assert'), path = require('path'), { pathToFileURL } = require('url');
const load = (f) => import(pathToFileURL(path.join(__dirname, '..', '..', 'watchdog', 'src', f)).href);
let pass = 0, fail = 0;
async function test(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + e.message); } }

(async () => {
    const L = await load('logic.mjs'), P = await load('probe.mjs'), W = await load('push.mjs'), F = await load('fly.mjs');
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
        assert.equal(v.hours.length, 1); assert.equal(v.hours[0].hour, '12-15 13시'); assert.equal(v.hours[0].down, 3); assert.equal(v.hours[0].slow, 1);
        assert.match(v.log[0], /전용 CPU 로 올린 뒤 응답 정상|전용 CPU 로 올림/); assert.match(v.rules, /무응답 5분이면 자동 전환/);
    });
    await test('기록은 200줄, 시간대별 통계는 48시간까지만 둔다', () => {
        const s = fresh(), c = cfg(); for (let i = 0; i < 60 * 50; i += 60) L.step(s, OK, T0 + i * MIN, c);
        assert.equal(Object.keys(s.stats).length, 48);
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

    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
