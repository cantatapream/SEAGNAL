/**
 * 역할: 서버 바깥 감시자가 「요즘 얼마나 붐볐나」를 물어 오는 길(services/watchdog_link.js · routes/watchdog_link.js)을 확인한다 —
 *       감시자가 실제로 만든 서명(watchdog/src/push.mjs signLink)이 서버에서 통과하는지, 남이 만든 서명·묵은 시각·다른 주소는 막히는지,
 *       감시자가 열쇠를 새로 만들면 다시 받아 오되 틀린 서명을 퍼부어도 감시자 주소를 계속 두드리지 않는지,
 *       내주는 요약이 약속한 꼴인지(발송 이력을 못 읽은 것과 보낸 적이 없는 것을 가르는지).
 *       네트워크를 쓰지 않는다(공개 열쇠 받아 오기는 가짜 통신). 시각은 고정값이라 언제 돌려도 결과가 같다.
 * [연계] local_server/services/watchdog_link.js · routes/watchdog_link.js · watchdog/src/push.mjs(newKeys · signLink)
 *        · scripts/refactor/verify_all.sh SUITES · 감시자 쪽(받아서 쌓기)은 test_watchdog_logic.js · test_watchdog_core.js
 * [로드 순서] 시험 스크립트 — node local_server/scripts/test_watchdog_link.js
 */
'use strict';
const assert = require('assert'), path = require('path'), { pathToFileURL } = require('url');
const { createLink, message, MAX_SKEW_MS, REFETCH_MS } = require('../services/watchdog_link');
const { createRouter } = require('../routes/watchdog_link');
let pass = 0, fail = 0;
async function test(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')); } }

(async () => {
    const W = await import(pathToFileURL(path.join(__dirname, '..', '..', 'watchdog', 'src', 'push.mjs')).href);
    const MIN = 60000, T0 = Date.UTC(2026, 11, 15, 4, 0);   // 2026-12-15 13:00 KST (고정)
    const P = '/api/watchdog/summary', keys = await W.newKeys(), other = await W.newKeys();

    /** console.warn 을 잠깐 막는다(일부러 터뜨리는 검사의 로그). */
    const quiet = (fn) => { const o = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = o; } };
    /** 가짜 세상: 서버 시계 · 감시자가 내주는 공개 열쇠(served) · 받아 간 횟수(fetched) · 서버가 세어 둔 값. */
    function world(o = {}) {
        const w = { now: T0, served: keys.publicKey, pubStatus: 200, fetched: 0, urls: [], history: [], historyErr: null, relay: { on: true, key: 'file', ok: 3, fail: 0, lastOk: T0 - 60000, lastFail: null }, relayErr: null, ...o };
        w.link = createLink({
            url: o.url === undefined ? 'https://wd.example/' : o.url, clock: () => w.now,
            fetcher: async (u) => { w.fetched++; w.urls.push(u); if (w.pubStatus === 0) throw new Error('timeout'); return { status: w.pubStatus, json: async () => ({ key: w.served }) }; },
            counts: () => ({ total: 18234, slow: 12, since: '2026-12-15T01:47:02.113Z' }),
            stats: () => ({ '2026-12-15': { total: 98, hourly: { '12': 41, '13': 57 } }, '2026-12-14': { total: 7, hourly: { '23': 7 } }, '2026-12-13': { total: 5, hourly: { '10': 5 } } }),
            history: () => { if (w.historyErr) throw w.historyErr; return w.history; },
            relay: () => { if (w.relayErr) throw w.relayErr; return w.relay; },   // 관리자 알림을 관리자 앱으로 넘긴 결과(services/watchdog_push.js status — 진짜와 물린 검사는 test_watchdog_push.js)
            // 관리자 앱 고른 기능(2026-12-16)이 더한 칸의 출처 — 가짜. 하나씩 터뜨려 보려고 w.boom[이름] 이 있으면 던진다
            extra: Object.fromEntries(Object.entries({
                warnSource: () => 'bulletin', okAt: () => ({ warnings: T0 - 40000 }), listsOkMs: () => T0 - 70000,
                roll: () => ({ sending: [], pending: { n: 0, oldest: null }, dropped: { n: 0, last: null }, maint: { on: false, since: null, blockedN: 0, lastBlocked: null }, interrupted: [] }),
                opens: (sid) => (String(sid) === String(T0 - 30 * MIN - 41000) ? { d: { dev_a: 30, dev_b: 90 }, anon: 1 } : { d: {}, anon: 0 }),
                todo: () => ({ chat: { n: 2, oldest: T0 - 3600000 }, claude: { n: 0, oldest: null }, bulletin: null, reports: { n: 0, oldest: null }, legal: 14 }),
                apps: () => ({ latest: '1.3.1', total: 800, old: 57, unknown: 3, at: T0 }),
                disk: () => ({ disk: { pct: 61, used: 1, usable: 2, avail: 1 } }),
                gaps: () => ({ swell: { streak: 3, since: '2026-12-15T01:00:00.000Z', reason: '시간초과', notified: false }, marineBuoys: { streak: 0 } }),
                gapName: (id) => ({ swell: '너울 위험등급 (기상청 MMIS)' })[id] || id,
                hourly: () => ({ '2026-12-15T12': { req: 900, slow: 2, err: 1, cut: 4, top: [{ f: 'GET /api/tide', n: 2, max: 4100 }] } }),
                minutely: () => ({ '2026-12-15T12:58': { req: 40, slow: 1, err: 0, cut: 0, top: { f: 'GET /api/tide', ms: 4100 } } }),
                vitals: () => ({ minutes: { '2026-12-15T12:58': { lagMax: 900 }, '2026-12-15T12:59': { lagMax: 20 } }, boot: { at: T0 - 7200000, last: 'sudden', lastStop: null, signal: null, prevBoot: T0 - 90000000, recent: [T0 - 7200000] },
                    hours: { '2026-12-15T12': { lagP99: 12, lagMax: 300, rssMb: 410, heapMb: 180, cpuBusy: 55, cpuSteal: 3 }, '2026-12-15T11': { lagP99: 9, lagMax: 40, rssMb: 400, heapMb: 170 } } }),
                screenErrors: () => ({}),
            }).map(([k, f]) => [k, (...a) => { if (w.boom && w.boom[k]) throw new Error('boom ' + k); return f(...a); }])),
        });
        /** 감시자가 지금(또는 at 에) 보낸 것처럼 서명해 확인을 받는다. */
        w.ask = async (k = keys, at = w.now, method = 'GET', p = P, askPath = p) => { const h = await W.signLink(k, at, method, p); return w.link.verify(h['X-Wd-Time'], h['X-Wd-Sig'], method, askPath); };
        return w;
    }

    await test('서명할 글은 감시자와 서버가 글자 하나까지 같다 — 감시자가 만든 서명이 서버에서 통과한다', async () => {
        assert.equal(message(T0, 'GET', P), `seagnal-watchdog-link\n${T0}\nGET\n${P}`);
        const w = world(); assert.equal(await w.ask(), 'ok');
        assert.deepEqual(w.urls, ['https://wd.example/api/pubkey']);                                       // 주소 끝의 빗금은 떼고 붙인다
    });
    await test('공개 열쇠는 한 번만 받아 온다 — 맞는 서명이 이어지는 동안 감시자 주소를 다시 두드리지 않는다', async () => {
        const w = world(); for (let i = 0; i < 5; i++) { assert.equal(await w.ask(), 'ok'); w.now += 10 * MIN; }
        assert.equal(w.fetched, 1);
    });
    await test('남의 열쇠로 만든 서명 · 손댄 서명 · 길이가 다른 서명은 막힌다', async () => {
        const w = world(); assert.equal(await w.ask(other), 'sig');
        const h = await W.signLink(keys, w.now, 'GET', P), bent = Buffer.from(h['X-Wd-Sig'], 'base64url'); bent[5] ^= 1;
        assert.equal(await w.link.verify(h['X-Wd-Time'], bent.toString('base64url'), 'GET', P), 'sig');
        assert.equal(await w.link.verify(h['X-Wd-Time'], 'AAAA', 'GET', P), 'sig'); assert.equal(await w.link.verify(h['X-Wd-Time'], undefined, 'GET', P), 'sig');
    });
    await test('다른 주소·다른 방식에 쓰려고 만든 서명은 이 주소에서 통하지 않는다', async () => {
        const w = world(); assert.equal(await w.ask(), 'ok'); assert.equal(await w.ask(keys, w.now, 'GET', '/api/other', P), 'sig');
        const h = await W.signLink(keys, w.now, 'POST', P); assert.equal(await w.link.verify(h['X-Wd-Time'], h['X-Wd-Sig'], 'GET', P), 'sig');
    });
    await test('시각이 5분 넘게 다르면(묵은 요청을 다시 쓴 것) 막힌다 — 5분까지는 통한다 · 시각 칸이 숫자가 아니어도 막힌다', async () => {
        const w = world(); assert.equal(await w.ask(keys, T0 - MAX_SKEW_MS), 'ok'); assert.equal(await w.ask(keys, T0 + MAX_SKEW_MS), 'ok');
        assert.equal(await w.ask(keys, T0 - MAX_SKEW_MS - 1), 'time'); assert.equal(await w.ask(keys, T0 + MAX_SKEW_MS + 1), 'time');
        for (const bad of [undefined, '', 'abc', '1e15', '-1', '12.5']) assert.equal(await w.link.verify(bad, 'x', 'GET', P), 'time');
        const q = world(); assert.equal(await q.link.verify('abc', 'x', 'GET', P), 'time'); assert.equal(q.fetched, 0);   // 시각부터 틀리면 열쇠를 받으러 가지도 않는다
    });
    await test('★감시자가 열쇠를 새로 만들면 서버가 다시 받아 와 통과시킨다 — 다만 10분에 한 번만 다시 받는다', async () => {
        const w = world(); assert.equal(await w.ask(), 'ok'); assert.equal(w.fetched, 1);
        w.served = other.publicKey;                                                                        // 감시자가 저장을 지워 열쇠가 바뀌었다
        w.now += MIN; assert.equal(await w.ask(other), 'sig'); assert.equal(w.fetched, 1);                 // 아직 10분이 안 됐다 — 옛 열쇠로만 본다
        w.now += REFETCH_MS; assert.equal(await w.ask(other), 'ok'); assert.equal(w.fetched, 2);
        assert.equal(await w.ask(keys), 'sig');                                                            // 옛 열쇠는 이제 안 통한다
    });
    await test('★틀린 서명을 퍼부어도 감시자 주소를 계속 두드리지 않는다(10분에 한 번)', async () => {
        const w = world(); for (let i = 0; i < 50; i++) { assert.equal(await w.ask(other), 'sig'); w.now += 1000; }
        assert.equal(w.fetched, 1); assert.equal(await w.ask(), 'ok');                                     // 그 사이에도 진짜 감시자는 통과한다
    });
    await test('공개 열쇠를 못 받아 오면(감시자 주소가 답이 없음·오류·엉뚱한 값) nokey — 10분 뒤 다시 받아 오면 통과한다', async () => {
        for (const o of [{ pubStatus: 0 }, { pubStatus: 500 }, { served: 'not-a-key' }, { served: Buffer.alloc(65, 1).toString('base64url') }]) {
            const w = world(o); assert.equal(await w.ask(), 'nokey'); w.now += MIN; assert.equal(await w.ask(), 'nokey'); assert.equal(w.fetched, 1);
            Object.assign(w, { pubStatus: 200, served: keys.publicKey }); w.now += REFETCH_MS; assert.equal(await w.ask(), 'ok');
        }
    });
    await test('★검토: 다시 받아 오기가 실패해도 갖고 있던 맞는 열쇠는 버리지 않는다 — 엉터리 요청 하나와 감시자 주소의 잠깐 끊김이 겹쳐도 진짜 감시자는 통과한다', async () => {
        const w = world(); assert.equal(await w.ask(), 'ok');
        w.now += 30 * MIN; w.pubStatus = 0; assert.equal(await w.ask(other), 'nokey'); assert.equal(w.fetched, 2);   // 엉터리 서명 → 다시 받으러 갔는데 감시자 주소가 죽어 있다
        w.pubStatus = 200; w.now += 1000; assert.equal(await w.ask(), 'ok'); assert.equal(w.fetched, 2);          // 진짜는 옛 열쇠로 그대로 통과
    });
    await test('★검토: 한 번 못 받은 뒤 다음 물음(약 10분 뒤, 몇 초 이르게 와도)에는 다시 받아 온다 — 다시 받는 간격이 묻는 주기보다 짧다', async () => {
        const w = world({ pubStatus: 0 }); w.now = T0 + 5000; assert.equal(await w.ask(), 'nokey');
        w.pubStatus = 200; w.now = T0 + 10 * MIN + 2000; assert.equal(await w.ask(), 'ok'); assert.equal(REFETCH_MS < 10 * MIN - 30000, true);
    });
    await test('★검토: 열쇠를 받아 오는 중에 겹쳐 온 진짜 요청은 같이 기다렸다가 통과한다(서버가 막 떴을 때 엉터리 요청이 먼저 와도)', async () => {
        const w = world(); let open; const gate = new Promise((r) => { open = r; });
        const link = createLink({ url: 'https://wd.example', clock: () => w.now, fetcher: async () => { w.fetched++; await gate; return { status: 200, json: async () => ({ key: keys.publicKey }) }; } });
        const bad = await W.signLink(other, w.now, 'GET', P), good = await W.signLink(keys, w.now, 'GET', P);
        const first = link.verify(bad['X-Wd-Time'], bad['X-Wd-Sig'], 'GET', P), second = link.verify(good['X-Wd-Time'], good['X-Wd-Sig'], 'GET', P);
        open(); assert.deepEqual(await Promise.all([first, second]), ['sig', 'ok']); assert.equal(w.fetched, 1);
    });
    await test('감시자 주소가 설정돼 있지 않으면 꺼져 있다(off) — 서명을 보지도, 어디로 나가지도 않는다', async () => {
        const w = world({ url: '' }); assert.equal(await w.ask(), 'off'); assert.equal(w.fetched, 0);
    });
    await test('요약: 뜬 뒤로 센 요청 수 · 오늘과 어제(한국 날짜)의 시간대별 방문 수 · 최근 48시간에 보낸 알림', async () => {
        const w = world(); w.history = [
            { id: T0 - 30 * MIN, title: '풍랑주의보 발효', count: 760, missed: 3, type: 'auto', content: '본문은 내주지 않는다', target: '남해동부앞바다' },
            { id: T0 - 3 * 3600000, title: '가'.repeat(80), count: '12', type: 'manual' },
            { id: T0 - 49 * 3600000, title: '이틀 넘은 것', count: 1 }, null, { title: 'id 없음' }];
        const s = w.link.summary();
        assert.deepEqual(Object.keys(s).slice(0, 7), ['now', 'since', 'req', 'slow', 'visits', 'pushes', 'relay']);   // 종전 칸은 그대로(뒤에 관리자 앱 칸이 붙는다 — 아래 검사)
        assert.deepEqual(s.relay, { on: true, key: 'file', ok: 3, fail: 0, lastOk: T0 - 60000, lastFail: null });   // 관리자 앱으로 넘긴 결과를 그대로 싣는다
        const q = world({ relayErr: new Error('boom') }).link.summary(); assert.equal(q.relay, null); assert.equal(q.req, 18234);   // 그 칸을 못 만들어도 요약은 그대로 준다
        assert.equal(s.now, T0); assert.equal(s.since, '2026-12-15T01:47:02.113Z'); assert.equal(s.req, 18234); assert.equal(s.slow, 12);
        assert.deepEqual(s.visits, { '2026-12-15': { '12': 41, '13': 57 }, '2026-12-14': { '23': 7 } });   // 그제 것은 내주지 않는다
        assert.deepEqual(s.pushes, [{ at: T0 - 30 * MIN, title: '풍랑주의보 발효', count: 760, missed: 3, kind: 'auto', secs: null, opened: null, openedAnon: null }, { at: T0 - 3 * 3600000, title: '가'.repeat(60), count: 12, missed: null, kind: 'manual', secs: null, opened: null, openedAnon: null }]);
    });
    await test('★관리자 앱 칸(2026-12-16): 이름과 모양 · 발송 번호가 있는 줄만 걸린 초와 누른 휴대폰 수 · 끊긴 자료는 연속 실패 중인 것만 · 시간 칸은 요청과 서버 속 사정을 합친다', async () => {
        const w = world(); w.history = [{ id: T0 - 30 * MIN, sid: String(T0 - 30 * MIN - 41000), title: '풍랑경보 발효', count: 760, missed: 3, type: 'auto' }, { id: T0 - 40 * MIN, title: '번호 없음', count: 3, type: 'manual' }];
        const s = w.link.summary();
        assert.deepEqual(Object.keys(s), ['now', 'since', 'req', 'slow', 'visits', 'pushes', 'relay', 'err', 'cut', 'warn', 'roll', 'todo', 'apps', 'disk', 'gaps', 'hours', 'minutes', 'boot', 'screenErrors']);
        assert.deepEqual(s.pushes[0], { at: T0 - 30 * MIN, title: '풍랑경보 발효', count: 760, missed: 3, kind: 'auto', secs: 41, opened: 2, openedAnon: 1 });
        assert.deepEqual([s.pushes[1].secs, s.pushes[1].opened], [null, null]);   // 발송 번호가 없으면 0 이 아니라 모름
        assert.deepEqual(s.warn, { source: 'bulletin', mmisOkAt: T0 - 40000, bulletinOkAt: T0 - 70000 });
        assert.deepEqual(s.disk, { pct: 61, at: T0 });
        assert.deepEqual(s.gaps, [{ id: 'swell', name: '너울 위험등급 (기상청 MMIS)', since: Date.parse('2026-12-15T01:00:00.000Z'), reason: '시간초과', notified: false }]);
        assert.deepEqual(s.hours['2026-12-15T12'], { req: 900, slow: 2, err: 1, cut: 4, top: [{ f: 'GET /api/tide', n: 2, max: 4100 }], lagP99: 12, lagMax: 300, rssMb: 410, heapMb: 180, cpuBusy: 55, cpuSteal: 3 });
        assert.deepEqual(s.hours['2026-12-15T11'], { lagP99: 9, lagMax: 40, rssMb: 400, heapMb: 170 });   // 요청 칸이 없는 시간(서버가 막 뜸)은 요청 칸이 없다 — 0 이 아니다
        // 1분 칸(2026-12-20): 요청 칸과 밀림 칸을 한 분에 합친다 · 요청이 없던 분(12:59)은 밀림만 · from = 뜬 때와 3시간 전 가운데 늦은 쪽(뜬 때 01:47Z)
        assert.deepEqual(s.minutes, { from: Date.parse('2026-12-15T01:47:02.113Z'), rows: { '2026-12-15T12:58': { req: 40, slow: 1, err: 0, cut: 0, top: { f: 'GET /api/tide', ms: 4100 }, lagMax: 900 }, '2026-12-15T12:59': { lagMax: 20 } } });
        assert.equal(s.boot.last, 'sudden'); assert.equal(s.err, null); assert.equal(s.cut, null);   // 가짜 counts 는 err·cut 을 모른다 → null(0 이 아니다)
    });
    await test('★관리자 앱 칸: 하나를 못 만들면 그 칸만 null — 다른 칸과 종전 칸은 그대로 · 특보 출처 시각을 모르면 null(0 이 아니다)', async () => {
        for (const k of ['roll', 'todo', 'apps', 'disk', 'gaps', 'hourly', 'screenErrors', 'warnSource', 'minutely']) {
            const w = world(); w.boom = { [k]: true };
            const s = await quiet(() => w.link.summary()), name = { hourly: 'hours', warnSource: 'warn', minutely: 'minutes' }[k] || k;
            assert.equal(s[name], null, k); assert.equal(s.req, 18234, k); assert.ok(Array.isArray(s.pushes), k); assert.ok(s.relay, k);
        }
        const w = world(); w.boom = { opens: true }; const s = w.link.summary(); assert.ok(Array.isArray(s.pushes));
        const w2 = world(); w2.boom = { listsOkMs: true }; assert.equal(w2.link.summary().warn.bulletinOkAt, null);
        const w3 = world(); w3.boom = { vitals: true }; const s3 = await quiet(() => w3.link.summary()); assert.equal(s3.boot, null); assert.deepEqual(Object.keys(s3.hours), ['2026-12-15T12']);
    });
    await test('요약: 자정 직후에는 한국 날짜로 「오늘」이 바뀐다 · 그 날 방문이 없으면 빈 칸', async () => {
        const w = world({ now: Date.UTC(2026, 11, 15, 15, 5) });                                           // 한국 12-16 00:05
        assert.deepEqual(w.link.summary().visits, { '2026-12-16': {}, '2026-12-15': { '12': 41, '13': 57 } });
    });
    await test('★요약: 발송 이력 파일이 아직 없으면 빈 목록, 읽지 못하면 null — 「보낸 적 없음」과 「읽지 못함」이 같아 보이지 않는다', async () => {
        const none = world({ historyErr: Object.assign(new Error('no file'), { code: 'ENOENT' }) }); assert.deepEqual(none.link.summary().pushes, []);
        const broken = world({ historyErr: new SyntaxError('Unexpected token') }); assert.equal(broken.link.summary().pushes, null);
        const odd = world(); odd.history = { not: 'array' }; assert.equal(odd.link.summary().pushes, null);
    });

    /** 라우터를 가짜 요청·응답으로 한 번 부른다. */
    const call = (router, headers) => new Promise((resolve, reject) => {
        const res = { code: 200, head: {}, status(c) { this.code = c; return this; }, set(k, v) { this.head[k] = v; return this; }, json(b) { resolve({ code: this.code, head: this.head, body: b }); } };
        const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
        router.handle({ method: 'GET', url: P, headers: lower, get: (k) => lower[k.toLowerCase()] }, res, (e) => reject(e || new Error('라우터가 이 주소를 받지 않았다')));
    });
    await test('주소(GET /api/watchdog/summary): 맞는 서명이면 요약을 주고 저장해 두지 말라고 적는다', async () => {
        const w = world(), r = await call(createRouter(w.link), await W.signLink(keys, w.now, 'GET', P));
        assert.equal(r.code, 200); assert.equal(r.head['Cache-Control'], 'no-store'); assert.equal(r.body.req, 18234);
    });
    await test('주소: 서명이 없거나 틀리면 403 과 까닭(time·sig·nokey)만 주고 숫자는 하나도 주지 않는다 · 꺼져 있으면 404', async () => {
        const w = world();
        assert.deepEqual(await call(createRouter(w.link), {}), { code: 403, head: {}, body: { error: 'time' } });
        assert.deepEqual(await call(createRouter(w.link), await W.signLink(other, w.now, 'GET', P)), { code: 403, head: {}, body: { error: 'sig' } });
        const dead = world({ pubStatus: 0 }); assert.deepEqual(await call(createRouter(dead.link), await W.signLink(keys, dead.now, 'GET', P)), { code: 403, head: {}, body: { error: 'nokey' } });
        const off = world({ url: '' }); assert.deepEqual(await call(createRouter(off.link), await W.signLink(keys, off.now, 'GET', P)), { code: 404, head: {}, body: { error: 'off' } });
    });
    await test('주소: 요약을 만들다 터져도 서버가 죽지 않고 500 을 준다', async () => {
        const r = await call(createRouter({ verify: async () => 'ok', summary: () => { throw new Error('boom'); } }), {});
        assert.equal(r.code, 500); assert.deepEqual(r.body, { error: 'summary' });
    });
    await test('상태 확인 주소(/api/health): 버전 표식(build)을 함께 준다 — Fly 의 이미지 이름을 그대로 내보내지 않고 해시 앞 8자리만', async () => {
        process.env.FLY_IMAGE_REF = 'registry.fly.io/seagnal-server:deployment-01TESTTESTTEST';
        delete require.cache[require.resolve('../routes/health')];
        const r = await new Promise((resolve, reject) => require('../routes/health').handle({ method: 'GET', url: '/api/health', headers: {} }, { json: resolve }, reject));
        assert.match(r.build, /^[0-9a-f]{8}$/); assert.equal(JSON.stringify(r).includes('deployment-01TEST'), false); assert.equal(r.status, 'ok'); assert.match(r.startedAt, /^\d{4}-/);
        delete process.env.FLY_IMAGE_REF; delete require.cache[require.resolve('../routes/health')];
        const local = await new Promise((resolve, reject) => require('../routes/health').handle({ method: 'GET', url: '/api/health', headers: {} }, { json: resolve }, reject));
        assert.equal(local.build, '');                                                                     // Fly 밖에서는 빈 글자 — 감시자는 까닭을 말하지 않는다
    });
    await test('서버의 요청 수 세기: 요청이 올 때마다 하나씩 늘고(감시자 자신의 확인 요청은 뺀다), 서버가 뜬 때(since)를 함께 준다', async () => {
        const { slowRequestLog, requestCounts } = require('../services/slow_request_log');
        const before = requestCounts(), mw = slowRequestLog();
        for (let i = 0; i < 3; i++) await new Promise((next) => mw({ method: 'GET', originalUrl: '/api/x', url: '/api/x', path: '/api/x', headers: { 'user-agent': 'Mozilla/5.0' } }, { on() {}, once() {} }, next));
        await new Promise((next) => mw({ method: 'GET', originalUrl: '/api/health', headers: { 'user-agent': 'seagnal-watchdog' } }, { on() {}, once() {} }, next));   // 감시자 자신의 확인 요청은 세지 않는다
        await new Promise((next) => mw({ method: 'GET', originalUrl: '/api/y' }, { on() {}, once() {} }, next));                                                    // 머리말이 없는 요청도 터지지 않고 센다
        const after = requestCounts();
        assert.equal(after.total - before.total, 4); assert.equal(after.since, before.since); assert.match(after.since, /^\d{4}-\d\d-\d\dT/);
    });

    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
