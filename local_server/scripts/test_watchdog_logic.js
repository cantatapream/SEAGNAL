/**
 * 역할: 서버 바깥 감시자(watchdog/)의 판단을 시간만 넣어 가며 확인한다 — 언제 경고하고, 답이 없을 때 언제 자동으로 올리고,
 *       언제 되돌리고, 요금을 어떻게 세는지. 설계 문서(watchdog/README.md §3 「기다리는 동안 일어나는 일」 표)의 행과 1:1 이다.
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
    await test('되돌린 뒤 30분 안에 다시 나빠지면 다음 유지 시간이 2시간이 된다 (30분이 지난 뒤면 1시간)', () => {
        const s = upped(); L.scaled(s, 'down', { ok: true }, T0 + 100 * MIN, cfg(), 'auto');
        feed(s, T0 + 110 * MIN, [DOWN, DOWN, DOWN]); assert.equal(s.phase, 'alerted'); assert.equal(s.holdMin, 120);
        const s2 = upped(); L.scaled(s2, 'down', { ok: true }, T0 + 100 * MIN, cfg(), 'auto');
        feed(s2, T0 + 140 * MIN, [DOWN, DOWN, DOWN]); assert.equal(s2.holdMin, 60);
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

    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
