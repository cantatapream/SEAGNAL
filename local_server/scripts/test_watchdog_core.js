/**
 * 역할: 서버 바깥 감시자의 몸통(watchdog/src/core.mjs)을 가짜 저장소·가짜 통신으로 끝에서 끝까지 돌려 본다 —
 *       장애가 이어지면 알림이 나가고, 5분 뒤 Fly 에 「전용으로 올려라」가 실제로 나가는지, 확인 도중 누른 허가가 덮여 사라지지 않는지,
 *       비밀번호 없이 못 들어오는지, 묵은 알림 버튼이 서버를 올리지 못하는지, 배포가 등급을 되돌리면 다시 올리는지.
 *       네트워크를 쓰지 않는다. 시각은 고정값에서 1분씩 민다.
 * [연계] watchdog/src/core.mjs · logic.mjs · fly.mjs · push.mjs · scripts/refactor/verify_all.sh SUITES · 판단만 보는 검사는 test_watchdog_logic.js
 * [로드 순서] 시험 스크립트 — node local_server/scripts/test_watchdog_core.js
 */
'use strict';
const assert = require('assert'), path = require('path'), fs = require('fs'), os = require('os'), { pathToFileURL } = require('url');
const load = (f) => import(pathToFileURL(path.join(__dirname, '..', '..', 'watchdog', 'src', f)).href);
let pass = 0, fail = 0;
async function test(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')); } }

(async () => {
    const { Core } = await load('core.mjs'), L = await load('logic.mjs');
    const { createLink } = require('../services/watchdog_link');
    const { createPusher } = require('../services/watchdog_push');
    const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-core-')); let worlds = 0;   // 서버의 서명 열쇠 파일을 둘 임시 폴더(세상마다 하나 — 운영 data/ 를 건드리지 않는다)
    const MIN = 60000, T0 = Date.UTC(2026, 11, 15, 4, 0);   // 2026-12-15 13:00 KST (고정)
    const SHARED = { cpu_kind: 'shared', cpus: 8, memory_mb: 2048 };
    const NEW_KEYS = ['err', 'cut', 'warn', 'roll', 'todo', 'apps', 'disk', 'gaps', 'hours', 'boot', 'screenErrors'];   // 3단계에 서버 요약에 더한 칸(services/watchdog_link.js addExtra)

    /** 가짜 세상 하나: 저장소(Map) · 시계 · 앱 서버(정상/장애) · Fly(등급) · 푸시 회사. */
    function world(o = {}) {
        const w = { now: T0, app: 'ok', guest: { ...SHARED }, flyPosts: [], flyStatus: 200, pushes: [], pushStatus: 201, hold: null, map: new Map(), flyGhost: false, failPut: '', failGet: '', started: 'A', build: '',
            restarts: [], restartStatus: 200, flyReads: 0, flyListFail: false, mstate: 'started',   // 고른 기능 2단계 — Fly 다시 시작 요청 · 목록 읽은 횟수 · 목록 읽기 실패 · 머신 상태
            // 앱 서버가 세어 둔 값(GET /api/watchdog/summary 가 내주는 것) — srvMode: ok · none(이 기능이 없는 옛 서버 = 404) · throw(통신이 끊김) · srvSkew: 서버 시계가 감시자와 다른 만큼(ms)
            srvMode: 'ok', srvSkew: 0, srvAsked: 0, counts: { total: 1000, slow: 0, since: 'A' }, visits: {}, history: [] };
        // Durable Object 저장소처럼: get(이름) · get([이름…]) → Map · put · list({ prefix, end(이 이름 앞까지), limit }) → 이름 순 Map · delete([이름…])
        const one = (k) => { if (k === w.failGet) throw new Error('읽기 실패(시험)'); return w.map.has(k) ? structuredClone(w.map.get(k)) : undefined; };
        const storage = { get: async (k) => (Array.isArray(k) ? new Map(k.map((x) => [x, one(x)]).filter((x) => x[1] !== undefined)) : one(k)), put: async (k, v) => { if (k === w.failPut) throw new Error('저장 실패(시험)'); w.map.set(k, structuredClone(v)); },
            list: async ({ prefix = '', end, limit = Infinity } = {}) => new Map([...w.map.keys()].filter((k) => k.startsWith(prefix) && (end === undefined || k < end)).sort().slice(0, limit).map((k) => [k, structuredClone(w.map.get(k))])),
            delete: async (keys) => { for (const k of keys) w.map.delete(k); } };
        const fetcher = async (url, init = {}) => {
            if (url.startsWith('https://app.example')) {
                if (w.hold) await w.hold;                                  // 확인이 오래 걸리는 상황을 만든다
                if (w.app === 'down') throw new Error('timeout');
                if (url.endsWith('/api/watchdog/summary')) {              // 진짜 서버 코드(services/watchdog_link.js)로 서명을 확인하고 요약을 만든다 — 감시자와 서버가 실제로 맞물리는지 본다
                    w.srvAsked++;
                    if (w.srvMode === 'throw') throw new Error('socket hang up');
                    if (w.srvMode === 'hang') return new Promise(() => {});   // 답을 끝내 주지 않는다
                    if (w.srvMode === 'none') return { status: 404, json: async () => { throw new Error('not json'); } };
                    const verdict = await w.link.verify(init.headers['X-Wd-Time'], init.headers['X-Wd-Sig'], 'GET', '/api/watchdog/summary');
                    // oldServer = 3단계 칸이 없는 옛 서버(종전 칸만 준다) — 진짜 서버 요약에서 새 칸을 지운다
                    const sum = () => { const x = w.link.summary(); if (w.oldServer) for (const k of NEW_KEYS) delete x[k]; return x; };
                    return verdict === 'ok' ? { status: 200, json: async () => sum() } : { status: 403, json: async () => ({ error: verdict }) };
                }
                if (url.endsWith('/api/watchdog/pubkey')) return { status: 200, json: async () => ({ key: w.pusher.publicKey() }) };   // 서버의 공개 열쇠 — 감시자가 서버 서명을 확인하려고 받아 간다
                // 상태 확인 주소는 「서버가 켜진 시각」을 돌려준다(w.started 를 바꾸면 서버가 다시 시작한 것이다)
                return url.endsWith('/api/health') ? { status: 200, json: async () => ({ status: 'ok', startedAt: w.started, build: w.build }) } : { status: 200, body: { cancel: async () => {} } };
            }
            if (url.startsWith('https://api.machines.dev/')) {
                if (url.includes('/restart')) {   // 서버 다시 시작(fly.restart) — 받아 주면 서버가 새로 켜진 것으로 한다
                    w.restarts.push({ url, method: init.method, body: init.body, auth: init.headers.Authorization });
                    if (w.restartStatus !== 200) return { ok: false, status: w.restartStatus, text: async () => 'forbidden' };
                    w.started = 'R' + w.restarts.length; return { ok: true, status: 200, text: async () => '' };
                }
                if (!init.method) { w.flyReads++; if (w.flyListFail) throw new Error('fly list timeout'); return { ok: true, status: 200, json: async () => [{ id: 'm1', state: w.mstate, config: { image: 'i', guest: { ...w.guest } } }] }; }
                w.flyPosts.push(JSON.parse(init.body).config.guest);
                if (w.flyGhost) { w.guest = JSON.parse(init.body).config.guest; return { ok: false, status: 500, text: async () => 'gateway timeout' }; }   // 적용은 됐는데 답은 실패로 온다
                if (w.flyStatus !== 200) return { ok: false, status: w.flyStatus, text: async () => 'lease held' };
                w.guest = JSON.parse(init.body).config.guest;
                return { ok: true, status: 200, text: async () => '' };
            }
            if (url.startsWith('https://push.example/')) { w.pushes.push(url); return { status: w.pushStatus }; }
            throw new Error('예상 못 한 주소 ' + url);
        };
        const env = { TARGET: 'https://app.example', FLY_APP: 'seagnal-server', FLY_API_TOKEN: 't', WATCHDOG_PASSWORD: 'correct-horse-battery', ...o };
        w.core = new Core(storage, env, { fetch: fetcher, now: () => w.now, pullLimitMs: 40 });
        // 앱 서버 쪽: 감시자의 공개 열쇠를 감시자(w.core)의 /api/pubkey 에서 비밀번호 없이 받아 온다
        // 서버 요약에 더한 칸(3단계)의 출처 — 검사가 w.x 를 바꿔 넣는다. 진짜 출처는 쓰지 않는다: 이 저장소의 data/·법령 자료를 읽느라 처음 한 번 0.5초쯤 Node 를 붙잡아
        //   받아 오기가 검사용 제한 시간(pullLimitMs 40ms)을 넘길 수 있고, 검사 결과가 이 PC 의 자료에 따라 달라진다(test_watchdog_push.js QUIET_EXTRA 와 같은 까닭)
        w.x = { warn: null, okAt: {}, listsOk: 0, roll: null, todo: null, apps: null, disk: null, gaps: {}, hourly: {}, minutely: {}, vitals: {}, screen: {}, throwIn: '' };
        const xf = (name, fn) => () => { if (w.x.throwIn === name) throw new Error('못 셈(시험)'); return fn(); };
        const extra = { warnSource: xf('warn', () => w.x.warn || 'mmis'), okAt: xf('warn', () => w.x.okAt), listsOkMs: () => w.x.listsOk, roll: xf('roll', () => w.x.roll), opens: () => null,
            todo: xf('todo', () => w.x.todo), apps: xf('apps', () => w.x.apps), disk: xf('disk', () => w.x.disk), gaps: xf('gaps', () => w.x.gaps), gapName: (id) => ({ swell: '너울', marineBuoys: '기상부이 관측' })[id] || id,
            hourly: xf('hours', () => w.x.hourly), minutely: xf('minutes', () => w.x.minutely), vitals: xf('hours', () => w.x.vitals), screenErrors: xf('screenErrors', () => w.x.screen) };
        w.link = createLink({ url: 'https://wd.example', clock: () => w.now + w.srvSkew, counts: () => w.counts, stats: () => w.visits, history: () => w.history, extra,
            fetcher: async (u) => { const r = await w.core.handle(new Request(u)); return { status: r.status, json: () => r.json() }; } });
        // 앱 서버 쪽: 관리자 알림을 감시자(w.core)의 /api/push 로 넘긴다 — 진짜 서버 서명 코드(services/watchdog_push.js)가 진짜 감시자 확인 코드와 맞물린다
        w.keyFile = path.join(TMP, `key${++worlds}.json`);
        w.pusher = createPusher({ url: 'https://wd.example', clock: () => w.now, keyFile: w.keyFile, fetcher: (u, init) => w.core.handle(new Request(u, init)) });
        /** 서버가 아직 싣지 않는 칸(kind · urgent)까지 실은 부탁을 서버의 진짜 열쇠로 서명해 /api/push 로 보낸다(서명 글은 services/watchdog_push.js message 그대로). */
        w.signedPush = async (obj) => {
            w.pusher.publicKey();   // 열쇠 파일을 만든다(처음 한 번)
            const key = require('crypto').createPrivateKey({ key: JSON.parse(fs.readFileSync(w.keyFile, 'utf8')).privateJwk, format: 'jwk' }), text = JSON.stringify(obj), ts = String(w.now);
            const sig = require('crypto').sign('sha256', Buffer.from(require('../services/watchdog_push').message(ts, 'https://wd.example', text)), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
            return w.core.handle(new Request('https://wd.example/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sv-Time': ts, 'X-Sv-Sig': sig }, body: text }));
        };
        w.srv = () => w.map.get('srv');
        w.state = () => w.map.get('state');
        w.last = () => (w.map.get('notices') || []).slice(-1)[0];   // 가장 최근 알림
        w.titled = (t) => (w.map.get('notices') || []).filter((n) => n.title === t).pop();   // 그 제목의 가장 최근 알림
        w.ticks = async (n, app) => { if (app) w.app = app; for (let i = 0; i < n; i++) { await w.core.tick(); w.now += MIN; } };
        w.req = (p, body, key, ip = '1.1.1.1') => w.core.handle(new Request('https://wd.example' + p, { method: body ? 'POST' : 'GET', headers: { ...(key ? { 'X-Key': key } : {}), 'CF-Connecting-IP': ip, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }));
        w.api = async (p, body) => (await w.req(p, body, env.WATCHDOG_PASSWORD)).json();
        w.subscribe = () => w.api('/api/subscribe', { endpoint: 'https://push.example/phone1' });
        w.map.set('state', Object.assign(L.initialState(), { daily: L.kst(T0).day }));   // 「감시 정상」은 따로 본다
        return w;
    }

    await test('비밀번호: 없거나 틀리면 401 · 맞으면 상태를 준다 · 감시자에 비밀번호가 안 들어 있으면 503', async () => {
        const w = world();
        assert.equal((await w.req('/api/state')).status, 401); assert.equal((await w.req('/api/state', null, 'wrong')).status, 401);
        const ok = await w.req('/api/state', null, 'correct-horse-battery'); assert.equal(ok.status, 200);
        const j = await ok.json(); assert.equal(j.phase, 'normal'); assert.equal(j.devices, 0); assert.equal(typeof j.vapid, 'string'); assert.equal(JSON.stringify(j).includes('correct-horse'), false);
        assert.equal((await world({ WATCHDOG_PASSWORD: '' }).req('/api/state', null, '')).status, 503);
    });
    await test('같은 곳에서 5번 틀리면 그곳만 10분 잠긴다 — 맞는 비밀번호도 안 듣고, 다른 곳의 관리자는 들어온다', async () => {
        const w = world();
        for (let i = 0; i < 5; i++) assert.equal((await w.req('/api/state', null, 'x' + i, '9.9.9.9')).status, 401);
        assert.equal((await w.req('/api/state', null, 'correct-horse-battery', '9.9.9.9')).status, 429);
        assert.equal((await w.req('/api/state', null, 'correct-horse-battery', '1.1.1.1')).status, 200);
        w.now += 11 * MIN; assert.equal((await w.req('/api/state', null, 'correct-horse-battery', '9.9.9.9')).status, 200);
    });
    await test('알림 켜기: 휴대폰을 등록하면 「알림 연결 완료」 신호가 그 휴대폰으로 나간다', async () => {
        const w = world(); assert.deepEqual(await w.subscribe(), { ok: true });
        assert.deepEqual(w.pushes, ['https://push.example/phone1']); assert.equal(w.last().title, '알림 연결 완료'); assert.equal((await w.api('/api/state')).devices, 1);
        assert.equal((await w.req('/api/subscribe', { endpoint: 'javascript:1' }, 'correct-horse-battery')).status, 400);
    });
    await test('★알림 등록 지키기: 앱을 열 때마다 묻는 확인(keep)은 아는 등록이면 조용하다 · 등록이 사라졌으면(푸시 회사 410) 기록에 까닭이 남고, 다음에 앱을 열 때 다시 등록되며 「알림 다시 연결」이 간다', async () => {
        const w = world(), keep = () => w.api('/api/subscribe', { endpoint: 'https://push.example/phone1', keep: true }), log = () => w.state().log.map((e) => e.text).join('\n');
        await w.subscribe(); w.pushes.length = 0; const n = w.map.get('notices').length;
        assert.deepEqual(await keep(), { ok: true, kept: true }); assert.equal(w.pushes.length, 0); assert.equal(w.map.get('notices').length, n);   // 조용하다
        w.pushStatus = 410; await w.pusher.forward('💬 관리자와 대화', '문의');                                   // 등록이 사라져 있다(2026-12-15 22:55 에 실제로 난 일)
        assert.equal((await w.api('/api/state')).devices, 0); assert.equal(w.last().miss, true);
        assert.match(log(), /알림 받는 휴대폰 등록 1개를 지움 — 푸시 회사가 「없는 등록」이라고 답함\(응답 410\)/);
        w.pushStatus = 201; w.pushes.length = 0; assert.deepEqual(await keep(), { ok: true });                    // 앱을 다시 열었다
        assert.equal((await w.api('/api/state')).devices, 1); assert.deepEqual(w.pushes, ['https://push.example/phone1']); assert.equal(w.last().title, '알림 다시 연결');
        assert.match(log(), /알림 등록이 사라져 있어, 앱을 열 때 스스로 다시 등록함/);
    });
    await test('장애 3분 → 경고 알림(허가 버튼) → 5분 동안 답이 없으면 Fly 에 전용 CPU 로 올리라고 보낸다', async () => {
        const w = world(); await w.subscribe(); w.pushes.length = 0;
        await w.ticks(2, 'down'); assert.equal(w.pushes.length, 0);
        await w.ticks(1); assert.equal(w.pushes.length, 1); assert.equal(w.last().ask, true); assert.equal(w.state().phase, 'alerted');
        await w.ticks(4); assert.equal(w.flyPosts.length, 0);
        await w.ticks(1); assert.deepEqual(w.flyPosts, [{ cpu_kind: 'performance', cpus: 2, memory_mb: 4096 }]);
        assert.equal(w.state().phase, 'up'); assert.equal(w.state().upBy, 'auto'); assert.deepEqual(w.state().prevGuest, SHARED); assert.equal(w.last().title, '전용 CPU 로 올림');
    });
    // 2026-12-16 사용자: 「올린뒤 최소 1시간 유지보다는 안정화되었을때 다시 내리는 방안으로 … 안정화 시간은 10분으로 보고」
    await test('★올린 뒤 최소 유지 없이, 10분 연속 정상이면(판정을 쉬는 3분 뒤부터 센다) 원래 등급(올리기 전 등급)으로 되돌리고 요금을 알린다', async () => {
        const w = world(); await w.ticks(8, 'down'); assert.equal(w.state().phase, 'up'); assert.equal(w.state().holdMin, 0);
        assert.match(w.titled('전용 CPU 로 올림').body, /응답이 10분 연속 정상이면 자동으로 되돌립니다/);
        await w.ticks(12, 'ok'); assert.equal(w.flyPosts.length, 1);                                         // 쉬는 3분 + 정상 9분 — 아직
        await w.ticks(1); assert.deepEqual(w.flyPosts[1], SHARED); assert.equal(w.state().phase, 'normal');
        assert.match(w.titled('원래 등급으로 되돌림').body, /^10분 연속 정상이라 자동으로 원래 등급으로 되돌렸습니다\. 전용 CPU 사용 13분, 추가 요금 약 0\.0\d달러/);
    });
    await test('★올림·내림 진행 단계(화면 게이지): 요청 받음 → 서버가 다시 켜짐 → 응답 정상 → Fly 에서 등급 확인 — 실제로 본 것만 채운다', async () => {
        const w = world(), steps = async () => (await w.api('/api/state')).move.steps.map((x) => x.state).join(' ');
        await w.ticks(1); await w.ticks(8, 'down'); let v = await w.api('/api/state');                         // 먼저 한 번 정상 — 서버의 「켜진 시각」을 알고 있어야 바뀐 것을 본다
        assert.equal(v.move.dir, 'up'); assert.equal(v.move.by, '자동'); assert.equal(await steps(), 'done wait wait wait'); assert.deepEqual(v.calm, { need: 10, have: 0, hold: 0, held: 0, until: 0, keep: false, by: '자동', at: v.up.at });   // until·keep·by·at = 홈 전용 CPU 카드(고른 기능 라-1) — 자동으로 올렸으니 고른 시간이 없다
        await w.ticks(1); assert.equal(await steps(), 'done wait wait wait');                                 // 서버가 아직 안 켜졌다(응답 없음)
        w.started = 'B'; await w.ticks(1, 'ok'); assert.equal(await steps(), 'done done done wait');           // 켜진 시각이 바뀐 것과 정상 응답을 봤다
        await w.ticks(1); v = await w.api('/api/state'); assert.equal(v.move.done, 4);                        // 판정을 쉬는 3분이 지나 Fly 등급을 읽었다
        assert.match(v.move.steps[3].name, /전용 CPU 확인/); assert.match(v.move.steps[3].at, /^\d\d:\d\d$/);
        await w.ticks(5); v = await w.api('/api/state'); assert.equal(v.calm.have, 5); assert.equal(v.move.done, 4);   // 처음 정상을 잰 때부터 마지막으로 잰 때까지 5분(재지 않은 시간은 세지 않는다) · 올린 것은 전용 CPU 를 쓰는 동안 계속 보인다
        await w.ticks(5); assert.equal(w.state().phase, 'normal'); w.started = 'C';                           // 10분 연속 정상 → 내림, 서버가 한 번 더 다시 켜진다
        v = await w.api('/api/state'); assert.equal(v.move.dir, 'down'); assert.equal(v.calm, null); assert.equal(await steps(), 'done wait wait wait');
        await w.ticks(4); v = await w.api('/api/state'); assert.equal(v.move.done, 4); assert.match(v.move.steps[3].name, /원래 등급 확인/);
        await w.ticks(8); assert.equal((await w.api('/api/state')).move, null);                                // 내린 것은 10분 뒤 화면에서 사라진다
        assert.ok(!w.state().log.some((x) => /확인하지 못한 것/.test(x.text)));
    });
    await test('★진행 단계를 끝내 못 보면 「다 됐다」로 보이지 않는다 — 10분 뒤 기록에 못 본 것이 남고 화면에는 「확인 못 함」', async () => {
        const w = world(); await w.ticks(1); await w.ticks(8, 'down');                                        // 올린 뒤 Fly 등급은 읽히지만 서버의 「켜진 시각」이 그대로다(다시 켜진 것을 못 봄)
        await w.ticks(12, 'ok'); const v = await w.api('/api/state');
        assert.deepEqual(v.move.steps.map((x) => x.state), ['done', 'miss', 'miss', 'done']); assert.equal(v.move.open, false);
        assert.equal(w.state().log.filter((x) => /⚠올린 뒤 10분 동안 확인하지 못한 것: 서버가 다시 켜진 것 · 다시 켜진 뒤의 정상 응답$/.test(x.text)).length, 1);
    });
    await test('★확인이 오래 걸리는 도중에 누른 [올리기]가 확인이 끝나며 덮여 사라지지 않는다', async () => {
        const w = world(); await w.ticks(3, 'down'); assert.equal(w.state().phase, 'alerted');
        let release; w.hold = new Promise((r) => { release = r; });
        const slowTick = w.core.tick();                                   // 앱 서버 응답을 기다리며 멈춰 있다
        await new Promise((r) => setTimeout(r, 10));
        assert.match((await w.api('/api/cmd', { cmd: 'approve' })).text, /허가를 받아 전용 CPU 로 올렸습니다/);
        w.hold = null; release(); await slowTick;
        assert.equal(w.state().phase, 'up'); assert.equal(w.state().upBy, 'user'); assert.equal(w.flyPosts.length, 1);
    });
    await test('알림 버튼: 등록 안 된 휴대폰은 403 · [그냥 두기]는 등급을 건드리지 않는다 · [올리기]는 올린다', async () => {
        const w = world(); await w.subscribe(); await w.ticks(3, 'down');
        assert.equal((await w.req('/api/act', { e: 'https://push.example/other', cmd: 'approve' })).status, 403);
        assert.equal((await w.req('/api/notice', { e: 'https://push.example/other' })).status, 403);
        const first = (await (await w.req('/api/notice', { e: 'https://push.example/phone1' })).json()).items;
        assert.deepEqual(first.map((n) => n.title), ['알림 연결 완료', '서버 응답 장애']);                       // 아직 안 가져간 두 건이 다 온다
        const again = (await (await w.req('/api/notice', { e: 'https://push.example/phone1' })).json()).items;
        assert.deepEqual(again.map((n) => n.title), ['서버 응답 장애']);                                          // 새 것이 없으면 마지막 것
        assert.match((await (await w.req('/api/act', { e: 'https://push.example/phone1', cmd: 'ignore', ref: again[0].ref })).json()).text, /그냥 두기/); assert.equal(w.flyPosts.length, 0);
        assert.match((await (await w.req('/api/act', { e: 'https://push.example/phone1', cmd: 'approve' })).json()).text, /전용 CPU 로 올렸습니다/); assert.equal(w.flyPosts.length, 1);
    });
    await test('★묵은 알림의 [올리기]를 경고가 풀린 뒤에 누르면 서버를 올리지 않는다', async () => {
        const w = world(); await w.subscribe(); await w.ticks(3, 'down'); await w.ticks(3, 'ok'); assert.equal(w.state().phase, 'normal');
        assert.match((await (await w.req('/api/act', { e: 'https://push.example/phone1', cmd: 'approve' })).json()).text, /이미 풀렸습니다/); assert.equal(w.flyPosts.length, 0);
    });
    await test('앱의 [올리기]는 평소에도 손으로 올릴 수 있고, [원래대로 내리기]로 내린다 · [Fly 연결 시험]은 읽기만 한다', async () => {
        const w = world();
        assert.match((await w.api('/api/cmd', { cmd: 'test' })).text, /Fly 연결 성공 — 머신 1대, 지금 등급: 공유형 CPU 8개 · 2048MB/); assert.equal(w.flyPosts.length, 0);
        await w.api('/api/cmd', { cmd: 'approve' }); assert.equal(w.guest.cpu_kind, 'performance');
        w.now += 20 * MIN; assert.match((await w.api('/api/cmd', { cmd: 'down' })).text, /전용 CPU 사용 20분/); assert.deepEqual(w.guest, SHARED);
        assert.match((await w.api('/api/cmd', { cmd: 'nonsense' })).text, /알 수 없는 버튼/);
    });
    await test('Fly 가 거절하면 올린 것으로 치지 않고 까닭을 알린다', async () => {
        const w = world(); w.flyStatus = 401; await w.ticks(3, 'down');
        assert.match((await w.api('/api/cmd', { cmd: 'approve' })).text, /실패했습니다: Fly 응답 401/); assert.equal(w.state().phase, 'alerted');
    });
    await test('전용 CPU 사용 중 배포가 등급을 되돌리면 다시 올린다 — 사용 시간은 처음 올린 때부터 그대로 센다', async () => {
        const w = world(); await w.api('/api/cmd', { cmd: 'approve' }); const upAt = w.state().upAt;
        w.now += 10 * MIN; w.guest = { ...SHARED };                       // 코드 배포가 fly.toml 등급으로 덮었다
        await w.ticks(1, 'ok'); assert.equal(w.guest.cpu_kind, 'performance'); assert.equal(w.flyPosts.length, 2);
        assert.equal(w.state().upAt, upAt); assert.deepEqual(w.state().prevGuest, SHARED); assert.equal(w.last().title, '등급이 되돌아가 다시 올림');
        await w.ticks(5); assert.equal(w.flyPosts.length, 2);             // 맞게 올라가 있으면 다시 건드리지 않는다
    });
    // ── 2026-12-16 별도 검토(스레드 「CPU 내리는 규칙과 게이지 검토」, /mnt/project-files/reviews/pr1808-down-rule-gauge/REVIEW.md)에서 나온 것 ──
    await test('★검토: 10분을 세는 중에 배포가 등급을 되돌려 다시 올리면 「연속 정상」을 처음부터 센다 — 3분 뒤 곧바로 내리지 않는다', async () => {
        const w = world(); await w.ticks(8, 'down'); await w.ticks(11, 'ok'); assert.equal(w.state().phase, 'up'); assert.equal(w.flyPosts.length, 1);   // 쉬는 3분 + 정상 8분째
        w.guest = { ...SHARED }; await w.ticks(1);                        // 배포가 공유형으로 되돌림 → 다시 올린다(재는 값은 계속 정상)
        assert.equal(w.flyPosts.length, 2); assert.equal(w.guest.cpu_kind, 'performance'); assert.equal(w.state().goodSince, 0);
        await w.ticks(12); assert.equal(w.flyPosts.length, 2); assert.equal(w.state().phase, 'up');                  // 다시 쉬는 3분 + 정상 9분 — 아직 안 내린다
        await w.ticks(1); assert.deepEqual(w.flyPosts[2], SHARED); assert.equal(w.state().phase, 'normal');
    });
    await test('★검토: 배포가 되돌린 등급을 다시 올리지 못하는 동안 게이지는 「Fly 에서 전용 CPU 확인」을 됨으로 두지 않는다 · 늦게 본 것은 기록에도 남는다', async () => {
        const w = world(), last = async () => (await w.api('/api/state')).move.steps[3].state;
        await w.ticks(8, 'down'); await w.ticks(4, 'ok'); assert.equal(await last(), 'done');
        w.guest = { ...SHARED }; w.flyStatus = 409; await w.ticks(1); assert.equal(await last(), 'wait');             // Fly 는 공유형인데 다시 올리기는 거절
        await w.ticks(6); assert.equal(await last(), 'miss'); assert.equal(w.guest.cpu_kind, 'shared');               // 지켜보는 10분이 지났다
        w.flyStatus = 200; await w.ticks(1); await w.ticks(4); assert.equal(await last(), 'done');                    // 풀려서 다시 올렸고, 쉬는 3분 뒤 Fly 에서 읽었다
        assert.equal(w.state().log.filter((x) => /Fly 에서 전용 CPU 확인 — 앞서 확인하지 못했던 것을 지금 봄/.test(x.text)).length, 1);
    });
    await test('★검토: 내리려고 보니 Fly 가 이미 공유형이면(요청을 안 보냄) 진행 단계를 만들지 않는다 — 10분 뒤 헛경고가 없다', async () => {
        const w = world(); await w.api('/api/cmd', { cmd: 'approve' }); w.now += 5 * MIN; w.guest = { ...SHARED }; const posts = w.flyPosts.length;
        await w.api('/api/cmd', { cmd: 'down' }); assert.equal(w.flyPosts.length, posts); assert.equal(w.state().phase, 'normal'); assert.equal((await w.api('/api/state')).move, null);
        await w.ticks(12, 'ok'); assert.ok(!w.state().log.some((x) => /확인하지 못한 것/.test(x.text)));
    });
    await test('되돌아간 등급을 다시 올리지 못하면(배포가 잡고 있을 때) 10분에 한 번만 알리고, 풀리면 올린다', async () => {
        const w = world(); await w.subscribe(); await w.api('/api/cmd', { cmd: 'approve' });
        w.now += 10 * MIN; w.guest = { ...SHARED }; w.flyStatus = 409; w.pushes.length = 0;
        await w.ticks(5, 'ok'); assert.equal(w.map.get('notices').filter((n) => n.title === '등급이 되돌아감').length, 1);
        assert.equal(w.state().log.filter((x) => /다시 올리지 못함 — Fly 응답 409/.test(x.text)).length, 1);
        w.flyStatus = 200; await w.ticks(1); assert.equal(w.guest.cpu_kind, 'performance');
    });
    // 서명 길의 자세한 검사(본문 바꿔 치기 · 묵은 시각 · 열쇠 다시 받기 · 대기 중·실패 중 표)는 test_watchdog_push.js 에 있다
    await test('우리 앱 서버의 부탁(/api/push): 서버의 서명이 맞아야 알림으로 나간다(나눠 갖는 열쇠는 없다) · 눌렀을 때 열 주소는 우리 앱 서버나 감시자 자신만', async () => {
        const KEY = 'server-shared-key-0123456789abcdef';   // 종전(2026-12-15 에 없앤)의 나눠 갖는 열쇠 — 금고에 넣어 둬도 이제 듣지 않는다
        const w = world({ WATCHDOG_PUSH_KEY: KEY }); await w.subscribe(); w.pushes.length = 0;
        const bare = (headers, body) => w.core.handle(new Request('https://wd.example/api/push', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
        assert.equal((await bare({}, { title: 'x' })).status, 403); assert.equal((await bare({ 'X-Push-Key': KEY }, { title: 'x' })).status, 403); assert.equal(w.pushes.length, 0);
        assert.equal((await w.core.handle(new Request('https://wd.example/api/push'))).status, 403);                                // POST 가 아니면 서명을 보지도 않는다
        assert.deepEqual(await w.pusher.forward('💬 관리자와 대화', '홍길동: 안녕하세요', { url: 'https://app.example/admin.html?admin=report.chat' }), { ok: true, devices: 1 });   // devices = 신호가 닿은 휴대폰 수(감시자 /api/push 의 답 — 서버 watchdog_push.forward 가 그대로 돌려준다)
        assert.equal(w.pushes.length, 1); assert.deepEqual([w.last().title, w.last().body, w.last().open, w.last().ask, w.last().srv], ['💬 관리자와 대화', '홍길동: 안녕하세요', 'https://app.example/admin.html?admin=report.chat', false, 1]);
        assert.match((await w.pusher.forward('', '제목 없음')).why, /감시자 응답 400/);
        await w.pusher.forward('t', '', { url: 'javascript:alert(1)' }); assert.equal(w.last().open, '');
        await w.pusher.forward('t', '', { url: 'https://evil.example/login' }); assert.equal(w.last().open, '');                    // 다른 사이트는 https 여도 안 연다
        await w.pusher.forward('t', '', { url: 'https://wd.example/' }); assert.equal(w.last().open, 'https://wd.example/');       // 감시자 자신은 된다
    });
    await test('★어디서 끊기나: 등록 줄에 「어느 브라우저 · 앱 안인지 · 화면이 본 권한」이 남고, 등록을 지울 때 「신호를 몇 번 보냈고 휴대폰이 몇 번 받으러 왔나」가 남는다 · 휴대폰이 알린 권한 없음·띄우기 오류도 기록된다(같은 말은 한 번)', async () => {
        const w = world(), log = () => w.state().log.map((e) => e.text).join('\n'), E = 'https://push.example/phone1';
        const sub = (extra) => w.core.handle(new Request('https://wd.example/api/subscribe', { method: 'POST', headers: { 'X-Key': 'correct-horse-battery', 'CF-Connecting-IP': '1.1.1.1', 'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36' }, body: JSON.stringify({ endpoint: E, ...extra }) }));
        const notice = async (more) => (await w.req('/api/notice', { e: E, ...more })).json();
        await sub({ diag: { app: true, alone: true, perm: 'granted', push: 'granted' } });
        assert.match(log(), /\[알림 켜기\]로 이 휴대폰을 등록함 — 삼성 인터넷 26 · 관리자 앱 안 · 화면이 본 알림 권한 허용\(푸시 허용\)/);
        assert.equal(w.map.get('subs')[0].sent, 1);                                               // 「알림 연결 완료」 신호 한 번
        // 휴대폰이 글을 받으러 왔다 — 권한이 「거부」로 보인다고 알린다. 같은 말을 또 해도 기록은 한 줄
        const lines = () => (log().match(/휴대폰이 신호를 받았지만/g) || []).length;
        assert.equal((await notice({ p: 'denied' })).items[0].title, '알림 연결 완료'); await notice({ p: 'denied' });
        assert.equal(lines(), 1); assert.match(log(), /⚠휴대폰이 신호를 받았지만 그쪽에서 본 알림 권한이 「거부」 \(삼성 인터넷 26/);
        // 알림을 띄우다 난 오류 — 글을 가져간 것으로 세지 않고(got 그대로) 기록만 남긴다. 꾸민 글자는 빈칸으로 바뀐다
        assert.deepEqual(await notice({ err: 'No notification permission has been granted for this origin.<b>' }), { ok: true });
        assert.equal(lines(), 2); assert.match(log(), /알림을 띄우지 못함 — No notification permission has been granted for this origin. b /);
        assert.equal(w.map.get('subs')[0].got, 2); assert.equal((await notice({ p: 'granted' })).items.length, 1); assert.equal(lines(), 2);   // 허용이면 조용하다
        // 등록이 사라졌다(410) — 지우는 줄에 그 등록의 내력이 다 남는다
        w.pushStatus = 410; await w.pusher.forward('💬 관리자와 대화', '문의');
        assert.match(log(), /등록 1개를 지움 — 푸시 회사가 「없는 등록」이라고 답함\(응답 410\)\. \[\d\d\/\d\d \d\d:\d\d 에 등록\(삼성 인터넷 26 · 관리자 앱 안 · 화면이 본 알림 권한 허용\(푸시 허용\)\) · 그 뒤 신호를 1번 보냈고 휴대폰이 글을 받으러 온 것은 3번\]/);
        // 화면이 아무것도 안 알려 줘도(옛 화면) 등록은 된다 — 모르는 것은 「?」
        const w2 = world(); await w2.subscribe();
        assert.match(w2.state().log.map((e) => e.text).join('\n'), /등록함 — 알 수 없는 브라우저 · 브라우저 화면 · 화면이 본 알림 권한 \?\(푸시 \?\)/);
    });
    await test('★새로 등록한 휴대폰은 묵은 알림을 한꺼번에 받지 않는다 — 등록한 뒤의 알림만 뜬다(지난 것은 브리핑 탭에 남는다)', async () => {
        const w = world(), E = 'https://push.example/phone1';
        for (let i = 0; i < 8; i++) await w.pusher.forward('묵은 알림 ' + i, '등록 전에 온 것');          // 휴대폰이 없던 동안 쌓인 알림
        await w.subscribe();
        const items = (await (await w.req('/api/notice', { e: E })).json()).items;
        assert.deepEqual(items.map((n) => n.title), ['알림 연결 완료']);                                   // 2026-12-15 23:54 에는 여기에 묵은 5건 + 「22건이 더 있습니다」가 같이 떴다
        await w.pusher.forward('💬 관리자와 대화', '새 문의');
        assert.deepEqual((await (await w.req('/api/notice', { e: E })).json()).items.map((n) => n.title), ['💬 관리자와 대화']);
    });
    await test('★보내는 사이에 휴대폰이 글을 가져가도 「어디까지 가져갔나」가 되돌아가지 않는다(같은 알림이 또 뜨지 않게)', async () => {
        const w = world(); await w.subscribe(); const E = 'https://push.example/phone1', real = w.core.fetch;
        // 푸시 회사에 신호를 보내는 바로 그 사이에 휴대폰이 글을 받아 간다
        w.core.fetch = async (url, init) => { if (String(url).startsWith('https://push.example/')) await w.req('/api/notice', { e: E }); return real(url, init); };
        await w.pusher.forward('💬 관리자와 대화', '문의'); w.core.fetch = real;
        const me = w.map.get('subs')[0]; assert.equal(me.seen, w.last().id); assert.equal(me.sent, 2); assert.equal(me.got, 1);
    });
    await test('사라진 구독(410)은 지우고, 받은 휴대폰이 없으면 기록에 남긴다', async () => {
        const w = world(); await w.subscribe(); w.pushStatus = 410; await w.ticks(3, 'down');
        assert.deepEqual(w.map.get('subs'), []); assert.match(w.state().log.map((e) => e.text).join('\n'), /받은 휴대폰이 없음 \(등록 0대\)/);
    });
    await test('저장되는 상태 한 덩어리가 넉넉히 작다 (기록 200줄 + 8일 통계 + 구간·일·다시 시작 목록이 다 차도 60KB 아래)', async () => {
        const w = world(), s = w.state();
        for (let i = 0; i < 400; i++) s.log.push({ at: T0, text: '12/15 13:00 원래 등급으로 되돌림 (자동) — 전용 CPU 사용 2시간 14분, 추가 요금 약 0.14달러(약 200원)' });
        for (let i = 0; i < 100; i++) { s.spans.push({ from: T0, to: T0 + 600000, n: 11, down: 11, max: 19999 }); s.boots.push(T0); s.incidents.push({ from: T0, kind: '손으로 올림', to: T0 + 600000, up: 14400, told: 1 }); }
        w.map.set('state', s); for (let h = 0; h < 200; h++) { await w.core.tick(); w.now += 60 * MIN; }
        await w.ticks(3, 'down'); await w.ticks(3, 'ok');
        const z = w.state();
        assert.equal(z.log.length <= 200, true); assert.equal(Object.keys(z.stats).length, 192); assert.equal(z.spans.length, 60); assert.equal(z.incidents.length, 60);
        assert.equal(Buffer.byteLength(JSON.stringify(z)) < 64000, true);   // 2026-12-15 잰 값 56,106바이트 → 2026-12-16 60,938바이트(기준 60,000 → 64,000): 이 검사는 1시간씩 건너뛰어 매번 「감시가 쉬었다」가 생긴다 — 쉰 때 목록(24시간치 24개 ≈ 1KB)과 기록 200줄이 그 글로 바뀐 것
    });

    // ── 2026-12-15 별도 검토(적대검증)에서 나온 것들 — DESIGN.md 「기다리는 동안 일어나는 일」 표의 뒤쪽 행 ──
    await test('★이미 전용 CPU(사람이 손으로 올려 둠)인데 계속 나쁘면: 다시 요청하지 않고, 알리고, 나중에 내리지도 않는다', async () => {
        const w = world(); await w.subscribe(); w.guest = { cpu_kind: 'performance', cpus: 2, memory_mb: 4096 };
        await w.ticks(8, 'down'); assert.equal(w.flyPosts.length, 0); assert.equal(w.state().phase, 'ignored'); assert.equal(w.last().title, '이미 전용 CPU');
        await w.ticks(120, 'ok'); assert.equal(w.flyPosts.length, 0); assert.equal(w.guest.cpu_kind, 'performance'); assert.equal(w.state().phase, 'normal');
        assert.match((await w.api('/api/cmd', { cmd: 'approve' })).text, /이미 전용 CPU 입니다\(감시자가 올린 것이 아닙니다\)/); assert.equal(w.state().phase, 'normal');
    });
    await test('★올리기 요청의 답은 실패인데 Fly 에는 적용된 경우: 다음 분에 「전용 CPU 사용 중」으로 받아들이고(요금은 요청한 때부터), 나중에 원래대로 내린다', async () => {
        const w = world(); w.flyGhost = true; await w.ticks(8, 'down');
        assert.equal(w.state().phase, 'alerted'); assert.equal(w.guest.cpu_kind, 'performance'); const tried = w.state().upTry.at;
        w.flyGhost = false; await w.ticks(1, 'ok');                       // 서버가 바로 풀려도 놓치지 않는다
        assert.equal(w.state().phase, 'up'); assert.equal(w.state().upAt, tried); assert.deepEqual(w.state().prevGuest, SHARED); assert.equal(w.flyPosts.length, 1);
        assert.ok(w.state().move.grade && w.state().move.at === tried);   // 진행 단계도 요청한 때부터 · Fly 에서 전용 CPU 를 읽었다
        await w.ticks(13); assert.deepEqual(w.guest, SHARED); assert.equal(w.state().phase, 'normal'); assert.equal(Math.round(w.state().months['2026-12']), 14);   // 요금은 요청한 때부터(받아들인 때부터면 13)
    });
    await test('★내리기 요청의 답은 실패인데 Fly 에는 적용된 경우: 다시 올리지 않고 「내렸다」로 받아들인다', async () => {
        const w = world(); await w.ticks(8, 'down'); await w.ticks(12, 'ok'); w.flyGhost = true;
        await w.ticks(2); assert.deepEqual(w.guest, SHARED); assert.equal(w.flyPosts.length, 2);   // 올림 1 + 내림 1
        w.flyGhost = false; await w.ticks(3);
        assert.equal(w.flyPosts.length, 2); assert.equal(w.state().phase, 'normal'); assert.deepEqual(w.guest, SHARED);
    });
    await test('★올린 직후 알림 저장이 실패해도 「올렸다」는 저장돼 있어 다음 분에 다시 올리지 않는다', async () => {
        const w = world(); await w.ticks(7, 'down'); w.failPut = 'notices';
        await w.ticks(1); assert.equal(w.state().phase, 'up'); assert.equal(w.flyPosts.length, 1);
        w.failPut = ''; await w.ticks(4); assert.equal(w.flyPosts.length, 1);
        assert.match(w.state().log.map((e) => e.text).join('\n'), /알림 「전용 CPU 로 올림」 보내기 실패/);
    });
    await test('매일 「감시 정상」에 Fly 의 실제 등급이 붙는다 — 감시자가 올리지 않았는데 전용이면 경고한다', async () => {
        const w = world(); w.map.set('state', L.initialState()); await w.ticks(1, 'ok');
        // 알림 받는 휴대폰이 없는 세상이라 「살펴볼 것 1가지」가 붙는다(고른 기능 4-14) — 본문 첫 줄이 그것이다
        assert.equal(w.last().title, '감시 정상 · 살펴볼 것 1가지'); assert.match(w.last().body, /^알림 받는 휴대폰이 없습니다\n감시자가 살아 있습니다\./); assert.match(w.last().body, /Fly 등급: 공유형 CPU 8개 · 2048MB · 어제: 잰 기록이 없습니다\.$/);
        const w2 = world(); w2.map.set('state', L.initialState()); w2.guest = { cpu_kind: 'performance', cpus: 2, memory_mb: 4096 }; await w2.ticks(1, 'ok');
        assert.match(w2.last().body, /Fly 등급: 전용 CPU 2개 · 4096MB ⚠감시자가 올린 것이 아닌데 전용 CPU 입니다/); assert.equal(w2.flyPosts.length, 0);
        assert.equal(w2.last().title, '감시 정상 · 살펴볼 것 2가지'); assert.deepEqual((await w2.api('/api/state')).looks.map((x) => x.text), ['알림 받는 휴대폰이 없습니다', '감시자가 올리지 않았는데 전용 CPU 입니다']);
    });
    await test('비밀번호를 아예 안 실은 요청은 잠금 횟수에 세지 않는다(남의 웹페이지가 관리자를 잠글 수 없다) · 틀린 횟수는 화면에 보인다', async () => {
        const w = world();
        for (let i = 0; i < 8; i++) assert.equal((await w.req('/api/state')).status, 401);
        assert.equal((await w.req('/api/state', null, 'correct-horse-battery')).status, 200); assert.equal((await w.api('/api/state')).badKeys, 0);
        await w.req('/api/state', null, 'wrong', '7.7.7.7'); await w.req('/api/state', null, 'wrong2', '7.7.7.8');
        assert.equal((await w.api('/api/state')).badKeys, 2);
        w.now += 24 * 60 * MIN; assert.equal((await w.api('/api/state')).badKeys, 0);   // 날이 바뀌면 다시 센다
    });
    await test('주소를 바꿔 가며 틀려도 이미 잠긴 곳의 잠금은 지워지지 않는다', async () => {
        const w = world();
        for (let i = 0; i < 5; i++) await w.req('/api/state', null, 'x', '9.9.9.9');
        for (let i = 0; i < 250; i++) await w.req('/api/state', null, 'x', '10.0.' + Math.floor(i / 250) + '.' + i);
        assert.equal((await w.req('/api/state', null, 'correct-horse-battery', '9.9.9.9')).status, 429);
        assert.equal(Object.keys(w.map.get('locks').ips).length <= 201, true);
    });
    await test('너무 큰 요청 본문은 읽다 말고 413 · 본문이 null 이어도 죽지 않는다', async () => {
        const w = world(), big = (p) => w.core.handle(new Request('https://wd.example' + p, { method: 'POST', body: JSON.stringify({ e: 'x'.repeat(5000) }) }));
        assert.equal((await big('/api/notice')).status, 413); assert.equal((await big('/api/cmd')).status, 413);
        assert.equal((await w.core.handle(new Request('https://wd.example/api/notice', { method: 'POST', body: 'null' }))).status, 403);
    });
    await test('허가를 묻는 경고는 다른 알림 5건에 밀려도 휴대폰에 뜬다 — 서버가 부탁한 알림은 남는 자리에만 들고, 못 든 건수는 한 건으로 알린다', async () => {
        const w = world(); await w.subscribe();
        await (await w.req('/api/notice', { e: 'https://push.example/phone1' })).json();   // 「알림 연결 완료」는 가져갔다
        await w.ticks(3, 'down'); w.app = 'ok';                                             // 경고가 난 뒤 서버가 돌아와 문의 6건을 넘긴다
        for (let i = 0; i < 6; i++) assert.deepEqual(await w.pusher.forward('문의 ' + i, ''), { ok: true, devices: 1 });   // 등록한 휴대폰 1대에 신호가 닿았다
        const items = (await (await w.req('/api/notice', { e: 'https://push.example/phone1' })).json()).items;
        // 서버 알림은 자리가 없어(알림마다 한 장 — 1단계 별도 검토 M3: 묶음마다 한 자리였을 때 서로 다른 문의가 소리 없이 덮였다) 남는 네 자리에 새것부터 들고, 못 띄운 것은 「N건이 더」 한 건으로 알린다
        assert.deepEqual(items.map((n) => n.title), ['서버 응답 장애', '문의 2', '문의 3', '문의 4', '문의 5', '알림 2건이 더 있습니다']); assert.equal(items[0].ask, true); assert.equal(items[1].slot, undefined);
        assert.deepEqual((await (await w.req('/api/notice', { e: 'https://push.example/phone1' })).json()).items.map((n) => [n.title, n.quiet]), [['문의 5', 1]]);   // 다 가져간 뒤에는 마지막 것만, 소리 없이(같은 검토 M4)
    });
    await test('[알림 받는 휴대폰 모두 지우기]: 지운 뒤에는 그 휴대폰의 알림 버튼이 듣지 않는다', async () => {
        const w = world(); await w.subscribe(); await w.ticks(3, 'down');
        assert.match((await w.api('/api/cmd', { cmd: 'forget' })).text, /모두 지웠습니다/); assert.equal((await w.api('/api/state')).devices, 0);
        assert.equal((await w.req('/api/act', { e: 'https://push.example/phone1', cmd: 'approve' })).status, 403); assert.equal(w.flyPosts.length, 0);
    });

    // ── 주기 분석과 브리핑 (DESIGN.md 「주기 분석과 브리핑」) ──
    await test('★검토: 자동으로 올렸다가 자동으로 되돌린 뒤 「일 정리」가 한 번 나가고, 장애가 끝까지 이어진 것처럼 말하지 않는다', async () => {
        const w = world(); await w.ticks(8, 'down'); await w.ticks(13, 'ok'); assert.equal(w.state().phase, 'normal');
        const n = w.map.get('notices').filter((x) => x.title === '일 정리'); assert.equal(n.length, 1);
        assert.match(n[0].body, /^12\/15 13:00 ~ 13:20 · 응답 장애 — 처음 나빠진 때부터 마무리까지 20분이고, 그 가운데 응답이 나빴던 시간은 8분입니다\. 전용 CPU 13분/);
        await w.ticks(5); assert.equal(w.map.get('notices').filter((x) => x.title === '일 정리').length, 1);
    });
    await test('★검토: 바뀐 것이 없는 설정 요청(같은 값·모르는 값·배열·깨진 본문)은 기록을 남기지 않는다', async () => {
        const w = world(); await w.api('/api/prefs', { brief: 'daily' }); await w.api('/api/prefs', { brief: 'x', every: true }); await w.api('/api/prefs', [1, 2]);
        assert.equal((await w.api('/api/prefs', { every: '0x8' })).text, '바뀐 것이 없습니다.');
        assert.equal(w.state().log.length, 0); assert.deepEqual(w.state().prefs, { brief: 'daily', every: 3, after: true, boot: false, hush: true, fee: 10, only: [], deploy: true });
        await w.api('/api/prefs', { boot: true }); assert.equal(w.state().log.length, 1); assert.equal(w.state().prefs.boot, true);
    });
    await test('분석 자료(/api/report)는 비밀번호가 있어야 주고, 하루·한 주·일·기록을 담는다', async () => {
        const w = world(); await w.ticks(3, 'down'); await w.ticks(3, 'ok');
        assert.equal((await w.req('/api/report')).status, 401);
        const r = await w.api('/api/report');
        assert.equal(r.days[0].label, '12/15 (화)'); assert.equal(r.days[0].headline, '느림 0분 · 장애 3분이 있었습니다'); assert.equal(r.days[0].hours.length, 24);
        assert.equal(r.week.grid.length, 7); assert.equal(r.incidents.length, 1); assert.match(r.incidents[0].title, /^12\/15 13:00 ~ 13:05 · 응답 장애$/); assert.equal(r.log.some((t) => /저절로 정상으로 돌아옴/.test(t)), true);
        const st = await w.api('/api/state'); assert.equal(st.target, 'https://app.example'); assert.deepEqual(st.today, { slow: 0, down: 3, n: 6 }); assert.equal(st.mins.length, 6); assert.equal(st.lastAt, st.mins[5][0]); assert.ok(st.now >= st.lastAt);   // 홈의 「최근 60분 선」과 「몇 초 전 확인」이 쓰는 값도 함께 온다
        assert.equal(st.prefs.brief, 'daily');
    });
    await test('★일이 끝나면 「일 정리」 알림이 한 번 나간다 — 설정에서 끄면 나가지 않는다(끝났다는 알림 자체는 그대로 나간다)', async () => {
        const w = world(); await w.ticks(3, 'down'); await w.ticks(3, 'ok');
        const n = w.map.get('notices').map((x) => x.title); assert.deepEqual(n, ['서버 응답 장애', '서버 응답 정상', '일 정리']);
        assert.equal(w.last().body, '12/15 13:00 ~ 13:05 · 응답 장애 — 처음 나빠진 때부터 마무리까지 5분이고, 그 가운데 응답이 나빴던 시간은 3분입니다. 등급은 바꾸지 않았습니다. 순서는 앱의 [브리핑]에 있습니다.');
        await w.ticks(5); assert.equal(w.map.get('notices').length, 3);                                   // 다음 분에 또 나가지 않는다
        const q = world(); await q.api('/api/prefs', { after: false }); await q.ticks(3, 'down'); await q.ticks(3, 'ok');
        // 끄면 「목록에만」 — 줄(브리핑 탭)에는 남고 휴대폰은 깨우지 않는다(고른 기능 4-21)
        assert.deepEqual(q.map.get('notices').map((x) => x.title + (x.only ? '(목록에만)' : '')), ['서버 응답 장애', '서버 응답 정상', '일 정리(목록에만)']); assert.equal(q.state().incidents[0].told, 1);
    });
    await test('★버튼으로 내려도 「일 정리」가 나가고 전용 CPU 를 쓴 시간이 들어 있다', async () => {
        const w = world(); await w.api('/api/cmd', { cmd: 'approve' }); w.now += 30 * MIN; await w.api('/api/cmd', { cmd: 'down' });
        assert.equal(w.last().title, '일 정리'); assert.match(w.last().body, /13:00 ~ 13:30 · 손으로 올림 — 올린 때부터 내릴 때까지 30분입니다\. 전용 CPU 30분, 추가 요금 약 0\.03달러/);
    });
    await test('★브리핑 설정(/api/prefs): 「몇 시간마다」로 바꾸면 다음 정각부터 그 시간마다 정리 알림이 온다 — 바꾼 것은 기록에 남는다', async () => {
        const w = world(), r = await w.api('/api/prefs', { brief: 'hours', every: 1 });
        assert.equal(r.text, '저장했습니다 — 정리 브리핑 1시간마다 · 별일 없으면 울리지 않음 · 일이 끝난 뒤 보고 울림 · 서버 다시 시작 목록에만 · 요금 알림 10달러'); assert.deepEqual(r.prefs, { brief: 'hours', every: 1, after: true, boot: false, hush: true, fee: 10, only: [], deploy: true });
        assert.match(w.state().log[0].text, /알림 설정 바꿈 — 정리 브리핑 1시간마다/);
        await w.ticks(59); assert.equal((w.map.get('notices') || []).length, 0);                           // 13:00~13:58 — 아직 정각 전
        await w.ticks(62); const n = w.map.get('notices'); assert.deepEqual(n.map((x) => x.title), ['1시간 정리', '1시간 정리']);
        assert.match(n[0].body, /^13~14시: 정상\./); assert.match(n[1].body, /^14~15시: 정상\./);
        assert.equal((await w.req('/api/prefs', { brief: 'none' })).status, 401);                          // 비밀번호 없이는 못 바꾼다
    });
    await test('서버가 다시 시작하면(켜진 시각이 바뀌면) 기록과 분석에 남는다', async () => {
        const w = world(); await w.ticks(2); w.started = 'B'; await w.ticks(2);
        assert.equal(w.state().boots.length, 1); assert.match(w.state().log[0].text, /서버가 다시 시작됨/);
        assert.deepEqual((await w.api('/api/report')).days[0].boots, ['13:02']);
        // 다시 시작 알림은 기본이 「목록에만」 — 줄에는 남고(브리핑 탭) 휴대폰은 깨우지 않는다(고른 기능 4-21 — 전에는 아예 만들지 않았다)
        assert.deepEqual((w.map.get('notices') || []).map((x) => [x.title, !!x.only]), [['서버가 다시 시작됨', true]]);
    });
    await test('분석용 칸이 없는 옛 저장분(오늘 이전에 저장된 상태)으로도 그대로 돈다', async () => {
        const w = world(), old = w.state();
        for (const k of ['bad', 'spans', 'started', 'boots', 'inc', 'incidents', 'prefs', 'briefed']) delete old[k];
        old.phase = 'alerted'; old.alertKind = '장애'; old.alertedAt = T0; w.map.set('state', old);
        await w.ticks(3, 'ok');
        assert.equal(w.state().phase, 'normal'); assert.deepEqual(w.state().prefs, { brief: 'daily', every: 3, after: true, boot: false, hush: true, fee: 10, only: [], deploy: true }); assert.deepEqual(w.state().incidents, []);
        assert.equal((await w.api('/api/report')).days.length, 1);
    });

    // ── 서버에서 접속·요청·보낸 알림 받아 오기 (DESIGN.md 「서버가 알려 주는 것 (2단계)」) ──
    await test('★받아 오기: 감시자의 서명이 진짜 서버 코드에서 통과하고, 10분에 한 번만 받아 와 시간대별로 쌓는다', async () => {
        const w = world(); w.visits = { '2026-12-15': { total: 40, hourly: { '13': 40 } } };
        await w.ticks(1); assert.equal(w.srvAsked, 1); assert.equal(w.srv().err, ''); assert.equal(w.srv().at, T0);
        assert.deepEqual(w.srv().hours['2026-12-15T13'], { v: 40 }); assert.deepEqual(w.srv().hours['2026-12-15T12'], { v: 0 });   // 처음 받은 요청 수는 기준만 잡고 버린다 · 서버가 칸을 안 만든 지난 시간의 접속은 0번
        await w.ticks(9); assert.equal(w.srvAsked, 1);                                                    // 13:01~13:09 — 같은 10분 칸
        w.counts = { total: 1300, slow: 2, since: 'A' }; w.visits['2026-12-15'].hourly['13'] = 55;
        await w.ticks(1); assert.equal(w.srvAsked, 2); assert.deepEqual(w.srv().hours['2026-12-15T13'], { v: 55, r: 300, q: 2, m: 10 });
        const st = await w.api('/api/state'); assert.deepEqual(st.srv, { ok: true, text: '10분마다 · 마지막으로 받은 때 12/15 13:10' });
    });
    await test('★받아 오기: 서버 응답이 방금 없었으면 묻지 않는다 — 까닭을 적어 화면에 보이고, 응답이 돌아온 바로 그 분에 받는다(그 10분 칸을 날리지 않는다)', async () => {
        const w = world(); await w.ticks(1); assert.equal(w.srvAsked, 1);
        w.now = T0 + 10 * MIN; await w.ticks(2, 'down'); assert.equal(w.srvAsked, 1);                      // 13:10 · 13:11 — 묻지 않는다
        assert.equal(w.srv().err, '서버 응답이 느리거나 없어 받아 오지 않았습니다'); assert.equal(w.srv().at, T0);
        assert.deepEqual((await w.api('/api/state')).srv, { ok: false, text: '⚠받지 못함 — 서버 응답이 느리거나 없어 받아 오지 않았습니다 · 마지막으로 받은 때 12/15 13:00' });
        w.counts = { total: 1480, slow: 0, since: 'A' }; await w.ticks(1, 'ok'); assert.equal(w.srvAsked, 2); assert.equal(w.srv().err, '');   // 13:12 — 돌아오자마자
        assert.deepEqual(w.srv().hours['2026-12-15T13'], { v: 0, r: 480, q: 0, m: 12 });                   // 못 받은 사이의 요청도 그 사이에 담긴다
        await w.ticks(7); assert.equal(w.srvAsked, 2);                                                    // 13:13~13:19 — 같은 칸에서는 다시 묻지 않는다
    });
    await test('받아 오기: 못 받은 까닭을 가려 말한다 — 기능이 없는 서버(404) · 시계가 다름 · 통신 끊김', async () => {
        const old = world({}); old.srvMode = 'none'; await old.ticks(1); assert.equal(old.srv().err, '서버에 이 기능이 아직 없거나 꺼져 있습니다(404)'); assert.equal(old.srv().at, 0);
        assert.match((await old.api('/api/state')).srv.text, /^⚠받지 못함 — 서버에 이 기능이 아직 없거나 꺼져 있습니다\(404\) · 마지막으로 받은 때 없음$/);
        const skew = world(); skew.srvSkew = 6 * MIN; await skew.ticks(1); assert.equal(skew.srv().err, '서버가 감시자의 서명을 확인하지 못했습니다(시각이 5분 넘게 다름)');
        const cut = world(); cut.srvMode = 'throw'; await cut.ticks(1); assert.equal(cut.srv().err, 'socket hang up'); assert.equal(cut.state().phase, 'normal');
        const fresh = world(); assert.deepEqual((await fresh.api('/api/state')).srv, { ok: false, text: '아직 받아 온 적이 없습니다(10분마다 받아 옵니다)' });
    });
    await test('★받아 오기가 터져도(저장 실패·통신 끊김) 감시는 멈추지 않는다 — 장애가 이어지면 그대로 경고가 나간다', async () => {
        const w = world(); w.failPut = 'srv'; w.srvMode = 'throw'; await w.subscribe(); w.pushes.length = 0;
        await w.ticks(2, 'ok'); await w.ticks(3, 'down');
        assert.equal(w.state().phase, 'alerted'); assert.equal(w.pushes.length, 1); assert.equal(w.srv(), undefined);
        assert.equal(w.srvAsked, 0);                                                                      // 「물어봤다」를 못 적으면 묻지도 않는다 — 저장이 안 되는 동안 매분 서버를 두드리지 않는다
    });
    await test('★검토: 분석용 저장 칸을 읽지 못해도 경고는 그대로 나간다 — 정리 문장에서 접속·요청만 빠진다', async () => {
        const w = world(); await w.subscribe(); w.pushes.length = 0; w.failGet = 'srv';
        await w.ticks(4, 'down'); assert.equal(w.state().phase, 'alerted'); assert.equal(w.pushes.length, 1);
    });
    await test('★검토: 서버가 답을 끝내 주지 않아도 감시는 멈추지 않는다 — 정해 둔 시간만 기다리고 판단으로 넘어가며, 그 10분 칸에서는 다시 묻지 않는다', async () => {
        const w = world(); w.srvMode = 'hang'; await w.subscribe(); w.pushes.length = 0;
        await w.ticks(3, 'ok'); assert.equal(w.srvAsked, 1); assert.equal(w.state().last.at, T0 + 2 * MIN); assert.equal(w.srv().tried, T0);
        w.now = T0 + 30 * MIN; assert.deepEqual((await w.api('/api/state')).srv, { ok: false, text: '⚠받지 못함 — 까닭이 기록되지 않았습니다 · 마지막으로 받은 때 없음' });
    });
    await test('★받아 온 자료는 판단에 쓰지 않는다 — 서버가 요청·느린 요청이 폭증했다고 알려 와도 바깥에서 잰 응답이 정상이면 경고하지 않는다', async () => {
        const w = world(); await w.ticks(1); w.counts = { total: 9000000, slow: 500000, since: 'A' }; w.visits = { '2026-12-15': { hourly: { '13': 999999 } } };
        await w.ticks(25); assert.equal(w.srv().hours['2026-12-15T13'].q, 500000); assert.equal(w.state().phase, 'normal'); assert.equal((w.map.get('notices') || []).length, 0);
    });
    await test('공개 열쇠(/api/pubkey)는 비밀번호 없이 주고 알림 구독에 쓰는 값과 같다 — 다른 주소는 여전히 비밀번호가 있어야 한다', async () => {
        const w = world(), r = await w.req('/api/pubkey'); assert.equal(r.status, 200);
        const j = await r.json(); assert.deepEqual(Object.keys(j), ['key']); assert.equal(j.key, (await w.api('/api/state')).vapid); assert.equal(Buffer.from(j.key, 'base64url').length, 65);
        assert.equal((await w.req('/api/state')).status, 401); assert.equal((await w.req('/api/report')).status, 401);
    });
    await test('받아 온 접속·보낸 알림이 분석 자료(/api/report)와 「몇 시간 정리」 알림에 들어간다', async () => {
        const w = world(); await w.api('/api/prefs', { brief: 'hours', every: 1 });
        w.visits = { '2026-12-15': { hourly: { '12': 60, '13': 420 } } }; w.history = [{ id: T0 + 5 * MIN, title: '풍랑경보 발효', count: 760, missed: 3, type: 'auto' }];
        await w.ticks(51); w.counts = { total: 13400, slow: 0, since: 'A' }; await w.ticks(11);                // 13:00~14:01 — 14:00 에 정리 알림
        const d = (await w.api('/api/report')).days[0];
        assert.equal(d.traffic.totalVisits, 480); assert.deepEqual(d.traffic.peak, { hour: 13, visits: 420 }); assert.equal(d.traffic.visits[13], 420); assert.equal(d.traffic.visits[14], 0); assert.equal(d.traffic.visits[15], null);
        assert.deepEqual(d.traffic.pushes, [{ hm: '13:05', title: '풍랑경보 발효', count: 760, text: '알림 「풍랑경보 발효」 760명에게 보냄(못 받은 기기 3) — 접속: 12시대 60번 · 13시대 420번 · 14시대 0번', opened: null, openedAnon: null, secs: null }]);   // 진짜 서버 — 발송 번호가 없는 줄이라 누른 수 · 걸린 초는 모름(null)
        assert.equal(d.facts.some((t) => t === '접속 480번 · 가장 붐빈 시간 13시대(420번).'), true);
        assert.equal(w.titled('1시간 정리').body, '13~14시: 정상. 평균 응답 0.00초 · 가장 느렸던 응답 0.00초. 접속 420번 · 요청 12,400건.');
    });
    await test('★그래프 말풍선(marks)은 이미 1분에 한 번 받아 가는 /api/report 에 실린다 — 저장소에 쓰지 않고(읽는 새 칸은 3단계의 날짜 칸 sh: 9개뿐), 상태 답(15초마다)은 그대로다', async () => {
        const w = world(); w.visits = { '2026-12-15': { hourly: { '13': 420 } } }; w.history = [{ id: T0 + 5 * MIN, title: '풍랑경보 발효', count: 760, missed: 3, type: 'auto' }];
        await w.ticks(12); w.started = 'B'; await w.ticks(2);                                                     // 13:12 에 서버가 다시 시작(버전 표식이 없는 옛 서버 꼴 — 까닭 모름)
        await w.api('/api/state');                                                                                     // 감시자 주소(self)를 처음 적는 것은 이 기능과 무관하다 — 먼저 한 번 묻고 센다
        const got = [], put = [], st = w.core.st, real = { get: st.get, put: st.put };
        st.get = async (k) => { got.push(...[].concat(k)); return real.get(k); }; st.put = async (k, v) => { put.push(k); return real.put(k, v); };
        const r = await w.api('/api/report');
        const days = Array.from({ length: 9 }, (_, i) => 'sh:' + L.kst(w.now - i * 86400000).day);                 // 3단계: 서버 시간 값(srvHours · screen)을 쌓아 둔 날짜 칸 — 이 탭을 열 때 한 번에 읽는다
        assert.deepEqual([...new Set(got)].sort(), ['locks', 'notices', 'self', ...days.sort(), 'srv', 'state']); assert.deepEqual(put, []);   // 고치기 전의 칸들 + 날짜 칸 · 쓰지 않는다
        assert.deepEqual(r.marks.ev.map((e) => [L.kst(e.at).hm.slice(6), e.k, e.t]), [['13:05', 'push', '서버가 알림 「풍랑경보 발효」 760명에게 보냄(못 받은 기기 3)'], ['13:12', 'boot', '서버 다시 시작 — 까닭 모름']]);
        assert.equal(r.marks.load.find((x) => x.v === 420).h, Math.floor(T0 / 3600000)); assert.ok(r.marks.loadAt > 0);
        assert.equal('marks' in (await w.api('/api/state')), false);
    });
    await test('★감시자가 보낸 알림이 분석 자료의 sent 에 새것부터 남는다 — 받은 휴대폰이 없으면 그렇게 표시된다', async () => {
        const w = world(); await w.subscribe(); await w.ticks(3, 'down'); w.pushStatus = 500; await w.ticks(3, 'ok');
        const sent = (await w.api('/api/report')).sent;
        assert.deepEqual(sent.map((n) => [n.at, n.title, n.miss]), [['12/15 13:05', '일 정리', true], ['12/15 13:05', '서버 응답 정상', true], ['12/15 13:02', '서버 응답 장애', false], ['12/15 13:00', '알림 연결 완료', false]]);
        assert.equal(typeof sent[0].body, 'string'); assert.equal(w.state().log.filter((x) => /받은 휴대폰이 없음/.test(x.text)).length, 2);
    });

    // ── 홈 그래프 기간 고르기 — 1분 값을 한 시간에 한 칸씩 따로 저장하고 /api/mins 로 내준다(DESIGN.md 「홈 그래프 — 기간 고르기」) ──
    await test('1분 값 저장: 확인할 때마다 그 시간 칸에 [몇 초째, 응답 ms]가 쌓이고(답 없음 -1), 상태 칸의 1분 값은 60개 그대로다', async () => {
        const w = world(), H = T0 / 3600000;                                           // T0 = 13:00 정각
        await w.ticks(58); await w.ticks(4, 'down');                                   // 13:00~13:57 정상 · 13:58~14:01 답 없음
        const a = w.map.get('m:' + H), b = w.map.get('m:' + (H + 1));
        assert.equal(a.length, 120); assert.deepEqual(a.filter((_, i) => i % 2 === 0), Array.from({ length: 60 }, (_, i) => i * 60)); assert.ok(a.slice(0, 116).every((x, i) => i % 2 === 0 || x >= 0));
        assert.deepEqual(a.slice(116), [3480, -1, 3540, -1]); assert.deepEqual(b, [0, -1, 60, -1]);
        assert.equal(w.state().mins.length, 60); assert.equal(JSON.stringify(a).length < 700, true);   // 한 시간 칸은 0.7KB 안쪽
    });
    await test('1분 값 저장: 새 시간 칸을 만들 때 이틀(MIN_HOURS)보다 오래된 칸을 지운다 — 그보다 새것은 둔다', async () => {
        const w = world(), H = T0 / 3600000;
        for (const h of [H - 500, H - 49, H - 48, H - 47, H - 1]) w.map.set('m:' + h, [0, 40]);
        await w.ticks(1);
        assert.deepEqual([...w.map.keys()].filter((k) => k.startsWith('m:')).sort(), ['m:' + (H - 48), 'm:' + (H - 47), 'm:' + (H - 1), 'm:' + H]);
    });
    await test('★1분 값 칸을 못 써도 감시는 그대로 돈다 — 상태는 저장되고 경고도 나간다(보여 주기용 칸이 판단을 막지 않는다)', async () => {
        const w = world(); await w.subscribe(); w.failPut = 'm:' + T0 / 3600000;
        await w.ticks(3, 'down');
        assert.equal(w.map.has(w.failPut), false); assert.equal(w.state().phase, 'alerted'); assert.equal(w.last().title, '서버 응답 장애'); assert.equal(w.state().mins.length, 3);
    });
    await test('/api/mins: 비밀번호가 있어야 하고, 물은 구간의 시간 칸만 준다 · since = 1분 값이 남아 있는 가장 이른 때 · 한 번에 길어야 24시간', async () => {
        const w = world(), H = T0 / 3600000;
        assert.equal((await w.req('/api/mins')).status, 401);
        assert.deepEqual(await w.api('/api/mins'), { from: T0 - 24 * 3600000, to: T0, since: 0, rows: [] });           // 아직 하나도 없으면 since 0(화면이 한 시간 점으로 그린다)
        w.now = T0 + 10 * MIN + 5000; await w.ticks(125);                                // 13:10:05 부터 125번 → 13시 50개 · 14시 60개 · 15시 15개
        const all = await w.api('/api/mins');
        assert.equal(all.since, T0 + 10 * MIN + 5000); assert.deepEqual(all.rows.map((r) => [r[0], r[1].length / 2]), [[H, 50], [H + 1, 60], [H + 2, 15]]);
        assert.deepEqual(all.rows[0][1].slice(0, 2).concat(all.rows[0][1][0] * 1000 + H * 3600000), [605, all.rows[0][1][1], T0 + 10 * MIN + 5000]);
        const tail = await w.api('/api/mins?from=' + (T0 + 2 * 3600000));               // 화면이 1분마다 이어 받는 모양: 마지막 시간 칸부터
        assert.deepEqual(tail.rows.map((r) => r[0]), [H + 2]); assert.equal(tail.since, all.since); assert.equal(tail.to, w.now);
        w.now += 40 * 3600000;                                                           // 한참 뒤에 옛 구간을 물어도 24시간보다 길게는 주지 않는다
        const far = await w.api('/api/mins?from=1'); assert.equal(far.from, w.now - 24 * 3600000); assert.deepEqual(far.rows, []);
    });

    // ───────────── 고른 기능 1단계(2026-12-16 — watchdog/DESIGN.md 「고른 기능 1단계 — 알림·설정·올려 둘 시간」) ─────────────
    const notice = (w) => w.req('/api/notice', { e: 'https://push.example/phone1' }).then((r) => r.json()).then((j) => j.items);
    await test('★알림 종류 「목록에만」: 고른 묶음의 서버 알림은 휴대폰을 깨우지 않고 목록(브리핑 탭)에만 남는다 — 다른 알림의 신호에 묻어 뜨지도 않는다 · 급함(urgent)은 늘 울린다', async () => {
        const w = world(); await w.subscribe(); await notice(w); w.pushes.length = 0;
        assert.equal((await w.api('/api/prefs', { mute: { kind: 'ask', on: true } })).prefs.only.join(), 'ask');
        assert.equal((await w.signedPush({ title: '💬 관리자와 대화', body: '문의', kind: 'ask' })).status, 200);
        assert.equal(w.pushes.length, 0); assert.deepEqual([w.last().title, w.last().only, w.last().slot], ['💬 관리자와 대화', 1, undefined]);   // 휴대폰을 깨우지 않았다 · 줄에는 남는다
        assert.equal(w.state().log.some((e) => /받은 휴대폰이 없음/.test(e.text)), false);                                                    // 「목록에만」은 「받은 휴대폰 없음」이 아니다
        await w.signedPush({ title: '🤖 클로드 답변', body: '끝', kind: 'claude' }); assert.equal(w.pushes.length, 1);                        // 다른 묶음은 울린다
        assert.deepEqual((await notice(w)).map((n) => n.title), ['🤖 클로드 답변']);                                                         // 목록에만은 그 신호에 묻어 뜨지 않는다
        await w.signedPush({ title: '⚠ 급한 문의', body: '', kind: 'ask', urgent: true }); assert.equal(w.pushes.length, 2); assert.equal(w.last().only, undefined);   // 급함은 묶음과 상관없이 울린다
        const sent = (await w.api('/api/report')).sent; assert.deepEqual(sent.map((n) => [n.title, n.only]).slice(0, 3), [['⚠ 급한 문의', false], ['🤖 클로드 답변', false], ['💬 관리자와 대화', true]]);
        // 모르는 이름이면 「그 밖」 · ★묶음 표시가 아예 없으면 설정과 상관없이 울린다(1단계 별도 검토 H1 — 옛 서버는 끌 수 없는 특보 쪽 경고에도 묶음을 싣지 않는다)
        await w.api('/api/prefs', { mute: { kind: 'etc', on: true } }); await w.signedPush({ title: 'x', body: '', kind: '???' });
        assert.equal(w.pushes.length, 2); assert.deepEqual(w.map.get('notices').slice(-1).map((n) => [n.slot, n.only]), [[undefined, 1]]);
        const r = await w.signedPush({ title: '방재기상플랫폼 로그인 실패', body: '' }); assert.equal(w.pushes.length, 3); assert.equal(w.last().only, undefined);
        assert.deepEqual(await r.json(), { ok: true, devices: 1 });                                                                            // 서버에는 신호가 닿은 휴대폰 수를 돌려준다(서버의 「한 번만 알림」)
        // 서버 쪽 칸 이름 group(chat·claude·warn·data·etc)도 같은 묶음으로 읽는다 · 목록에만이면 devices 를 싣지 않는다(일부러 안 띄운 것은 「못 갔다」가 아니다)
        await w.api('/api/prefs', { mute: { kind: 'ask', on: false } }); await w.api('/api/prefs', { mute: { kind: 'warn', on: true } });
        assert.deepEqual(await (await w.signedPush({ title: '통보문 수집 회복', body: '', group: 'warn', urgent: false })).json(), { ok: true }); assert.equal(w.pushes.length, 3);
        assert.deepEqual(await (await w.signedPush({ title: '💬 관리자와 대화', body: '', group: 'chat', urgent: false })).json(), { ok: true, devices: 1 }); assert.equal(w.pushes.length, 4);
        await w.signedPush({ title: '통보문 수집 실패', body: '', group: 'warn', urgent: true }); assert.equal(w.pushes.length, 5);
    });
    await test('★늘 울리는 것은 끌 수 없다: 묶음 다섯을 모두 「목록에만」으로 돌리고 일 정리·다시 시작을 꺼도 서버 경고·감시 쉼은 휴대폰을 깨운다 · 모르는 이름은 저장하지 않는다', async () => {
        const w = world(); await w.subscribe(); w.pushes.length = 0;
        for (const kind of ['ask', 'claude', 'warn', 'data', 'etc']) await w.api('/api/prefs', { mute: { kind, on: true } });
        await w.api('/api/prefs', { after: false }); await w.api('/api/prefs', { boot: false });
        assert.equal((await w.api('/api/prefs', { mute: { kind: 'alert', on: true } })).text, '바뀐 것이 없습니다.');
        assert.deepEqual(w.state().prefs.only, ['ask', 'claude', 'warn', 'data', 'etc']);
        await w.ticks(3, 'down'); assert.equal(w.last().title, '서버 응답 장애'); assert.equal(w.last().only, undefined); assert.equal(w.pushes.length, 1);
        w.now += 30 * MIN; await w.ticks(1, 'down');
        const gap = w.titled('감시가 13:02~13:33 쉬었습니다'); assert.ok(gap); assert.equal(gap.only, undefined); assert.equal(gap.slot, 'gap');
        assert.equal(w.pushes.length, 3);   // 감시 쉼 + 그 분에 다시 묻는 경고(「서버 응답 장애 계속」) — 둘 다 휴대폰을 깨운다
        const s = await w.api('/api/state'); assert.equal(s.always.length, 9); assert.deepEqual(s.kinds.map((k) => k.id), ['ask', 'claude', 'warn', 'data', 'etc']);
    });
    await test('★시험 알림: 휴대폰이 없으면 보내지 않는다 · 있으면 단추 없는 「시험 알림 · HH:MM」 한 건 → 휴대폰이 글을 받으러 오면 「도착」', async () => {
        const w = world();
        assert.match((await w.api('/api/cmd', { cmd: 'ping' })).text, /^알림 받는 휴대폰이 없습니다/); assert.equal((await w.api('/api/state')).ping, null);
        await w.subscribe(); await notice(w); w.pushes.length = 0;
        assert.equal((await w.api('/api/cmd', { cmd: 'ping' })).text, '13:00 시험 알림을 보냈습니다.'); assert.equal(w.pushes.length, 1);
        assert.deepEqual([w.last().title, w.last().ask, w.last().slot, w.last().test], ['시험 알림 · 13:00', false, 'link', 1]);
        assert.match(w.last().body, /^연습입니다\. 서버에는 아무 일도 없습니다\./);
        assert.deepEqual((await w.api('/api/state')).ping, { at: T0, n: 1, got: 0, first: 0 });
        w.now += 4000; assert.equal((await notice(w))[0].title, '시험 알림 · 13:00');
        assert.deepEqual((await w.api('/api/state')).ping, { at: T0, n: 1, got: 1, first: T0 + 4000 });
    });
    await test('★[올리기]에 올려 둘 시간: 앱 단추는 hold 를 받는다(3시간 → 16:00까지) · 사용 중 [시간 바꾸기] · 알림창의 [올리기]는 규칙 그대로', async () => {
        const w = world(); await w.api('/api/cmd', { cmd: 'approve', hold: 180 });
        assert.equal(w.state().phase, 'up'); assert.equal(w.state().holdMin, 180); assert.equal((await w.api('/api/state')).calm.until, T0 + 180 * MIN);
        assert.match(w.titled('전용 CPU 로 올림').body, /16:00까지 최소 3시간 0분은 유지하고/);
        assert.match((await w.api('/api/cmd', { cmd: 'hold', hold: -1 })).text, /「내가 내릴 때까지」로 바꿨습니다/); assert.equal(w.state().keep, true);
        assert.equal((await w.api('/api/state')).calm.keep, true);
        const q = world(); await q.api('/api/cmd', { cmd: 'approve', hold: 'x' }); assert.equal(q.state().holdMin, 60);   // 고를 수 없는 값 → 규칙(손으로 올림 1시간)
    });
    await test('★Fly 열쇠 문제는 「살펴볼 것」 빨강으로 · 설정의 Fly 연결 줄 · 감시자 버전은 배포 작업이 넘긴 값(꼴이 아니면 모름)', async () => {
        const w = world({ WATCHDOG_VERSION: '37', WATCHDOG_INSTALLED: '12/15' }); await w.subscribe();
        w.flyStatus = 401; const real = w.core.fetch;
        w.core.fetch = async (u, i) => (u.startsWith('https://api.machines.dev/') ? { ok: false, status: 401, text: async () => 'unauthorized' } : real(u, i));
        assert.match((await w.api('/api/cmd', { cmd: 'test' })).text, /^Fly 연결 실패 — Fly 응답 401/);
        const s = await w.api('/api/state');
        assert.deepEqual([s.fly.ok, s.fly.key], [false, true]); assert.equal(s.looks[0].text, '등급을 바꿀 수 없음 · Fly 열쇠 문제'); assert.equal(s.looks[0].level, 'red');
        assert.deepEqual(s.version, { n: '37', at: '12/15' });
        w.core.fetch = real; await w.api('/api/cmd', { cmd: 'test' }); assert.deepEqual((await w.api('/api/state')).looks, []);   // 고치면 사라진다
        assert.deepEqual((await world({ WATCHDOG_VERSION: '$GITHUB', WATCHDOG_INSTALLED: '2026-12-15' }).api('/api/state')).version, { n: '', at: '' });
        assert.deepEqual((await world().api('/api/state')).version, { n: '', at: '' });
    });
    await test('★별일 없는 정리는 목록에만(기본) — 휴대폰이 있고 살펴볼 것이 없을 때 · 느림이 있던 시간의 정리는 울린다', async () => {
        const w = world(); await w.subscribe(); await notice(w); await w.api('/api/prefs', { brief: 'hours', every: 1 }); w.pushes.length = 0;
        await w.ticks(61); let n = w.map.get('notices').filter((x) => x.title === '1시간 정리');
        assert.equal(n.length, 1); assert.equal(n[0].only, 1); assert.equal(w.pushes.length, 0);
        await w.ticks(5, 'down'); await w.ticks(60, 'ok');   // 14:01~14:05 장애 → 그 시간의 정리
        n = w.map.get('notices').filter((x) => x.title === '1시간 정리'); assert.equal(n.length, 2); assert.equal(n[1].only, undefined); assert.match(n[1].body, /^14~15시: 느림 \d+분 · 장애 [1-9]\d*분\./);
    });

    // ── 고른 기능 2단계(2026-12-16) — 서버 다시 시작 · 알림창 내리기 · 배포 실패 알림 (watchdog/DESIGN.md 「고른 기능 2단계」의 표와 1:1) ──
    await test('★[2-1] [서버 다시 시작]: Fly 에 POST …/machines/m1/restart?force_stop=false(본문 없음) · 켜짐을 보면 진행 4단계가 다 찬다 · 까닭 「손으로 다시 시작」', async () => {
        const w = world(); await w.ticks(2, 'ok');
        const r = await w.api('/api/cmd', { cmd: 'restart' }); w.now += 30000;   // 다음 확인은 누른 뒤 30초(시험 시계는 확인 사이에만 흐른다 — 같은 때면 「누른 뒤에 켜졌다」를 가를 수 없다)
        assert.match(r.text, /^다시 시작을 요청했습니다\. 13:05까지는 느려도 경고로 세지 않습니다\.$/);
        assert.deepEqual(w.restarts, [{ url: 'https://api.machines.dev/v1/apps/seagnal-server/machines/m1/restart?force_stop=false', method: 'POST', body: undefined, auth: 'Bearer t' }]);
        const reads0 = w.flyReads; await w.ticks(5, 'ok');
        const v = await w.api('/api/state'); assert.deepEqual(v.restart.rs.steps.map((x) => x.state), ['done', 'done', 'done', 'done']);
        assert.equal(w.flyReads - reads0, 1);   // 쉬는 3분 뒤 「켜져 있음」을 한 번 읽고 그친다(그 뒤로는 읽지 않는다)
        assert.ok(w.state().log.some((x) => /서버가 다시 시작됨 — 손으로 다시 시작/.test(x.text)));
        assert.deepEqual(v.fly.seen, { at: v.fly.at, state: 'started', kind: 'shared' });
    });
    await test('★[2-4] 다시 시작 중 또 누르면 Fly 에 보내지 않는다 · Fly 가 거절하면 까닭을 답하고 판정은 쉬지 않는다', async () => {
        const w = world(); await w.ticks(1, 'ok'); await w.api('/api/cmd', { cmd: 'restart' });
        assert.match((await w.api('/api/cmd', { cmd: 'restart' })).text, /^다시 시작하지 않았습니다 — 13:01에 다시 시작을 요청했습니다/); assert.equal(w.restarts.length, 1);
        const f = world(); f.restartStatus = 403; await f.ticks(1, 'ok');
        assert.match((await f.api('/api/cmd', { cmd: 'restart' })).text, /^다시 시작하지 못했습니다 — Fly 응답 403 — forbidden\. 서버는 그대로입니다\.$/);
        assert.equal(f.state().graceUntil, 0); assert.equal((await f.api('/api/state')).restart.rs.fail, 'Fly 응답 403 — forbidden');
    });
    await test('★[2-2] 경고 중 다시 시작 → 그 뒤에도 계속 장애면 미룬 때(누른 때+6분)에 올린다 · 그 전에는 올리지 않는다', async () => {
        const w = world(); await w.ticks(3, 'down'); assert.equal(w.state().phase, 'alerted'); const at = w.now;
        await w.api('/api/cmd', { cmd: 'restart' }); assert.equal(w.state().handUntil, at + 6 * MIN);
        await w.ticks(6, 'down'); assert.equal(w.flyPosts.length, 0);   // 13:03 경고 + 5분 = 13:08 이지만 13:09 까지 미룬다
        await w.ticks(1, 'down'); assert.equal(w.flyPosts.length, 1); assert.equal(w.state().phase, 'up');
    });
    await test('★[3-1] 알림창 [내리기](/api/cmd down_alert): 지금 올림이고 응답이 정상이면 내린다(알림창에서) · 묵은 것은 받지 않는다', async () => {
        const w = world(); await w.api('/api/cmd', { cmd: 'approve' }); const up = w.state().upAt; await w.ticks(5, 'ok');
        assert.match((await w.api('/api/cmd', { cmd: 'down_alert', up: up - MIN })).text, /^이미 지난 알림입니다/); assert.equal(w.state().phase, 'up');
        await w.api('/api/cmd', { cmd: 'down_alert', up }); assert.equal(w.state().phase, 'normal'); assert.deepEqual(w.flyPosts.pop(), SHARED);
        assert.equal((await w.api('/api/state')).move.by, '알림창에서');
    });
    await test('★[4-25] 휴대폰 알림의 [그냥 두기](/api/act)는 그 알림의 경고 표식(ref)이 지금 경고일 때만 듣는다 · 경고 알림에 ref 가 저장된다', async () => {
        const w = world(); await w.subscribe(); await w.ticks(3, 'down');
        const ref = w.titled('서버 응답 장애').ref; assert.equal(ref, w.state().badSince);
        assert.match((await (await w.req('/api/act', { e: 'https://push.example/phone1', cmd: 'ignore', ref: ref - MIN })).json()).text, /^지난 경고의 알림이라 받지 않았습니다/); assert.equal(w.state().phase, 'alerted');
        assert.match((await (await w.req('/api/act', { e: 'https://push.example/phone1', cmd: 'ignore', ref })).json()).text, /그냥 두기/); assert.equal(w.state().phase, 'ignored');
    });
    await test('★[4-26] 배포 실패 알림: 비밀번호가 틀리면 401(알림·기록 없음) · 맞으면 알림 한 건과 기록 한 줄 · 꺼 두면 목록에만', async () => {
        const w = world(); await w.subscribe(); const before = (w.map.get('notices') || []).length;
        assert.equal((await w.req('/api/deploy-failed', { run: '2081', sha: 'abcdef1234', step: 'deploy' }, 'wrong')).status, 401);
        assert.equal((w.map.get('notices') || []).length, before); assert.ok(!w.state().log.some((x) => /새 버전이 올라가지 못했습니다/.test(x.text)));
        assert.deepEqual(await w.api('/api/deploy-failed', { run: '2081', sha: 'abcdef1234', step: 'deploy' }), { ok: true });
        const n = w.titled('새 버전이 올라가지 못했습니다'); assert.equal(n.slot, 'deploy'); assert.equal(n.only, undefined);
        assert.match(n.body, /^작업 2081번 · 코드 abcdef1 · Fly 에 올리는 단계에서 멈춤\. 서버가 지금 어떤 상태인지는/);
        assert.match(w.state().log.pop().text, /새 버전이 올라가지 못했습니다 — 작업 2081번 · 코드 abcdef1 · Fly 에 올리는 단계에서 멈춤 \(GitHub 배포 작업이 알려 옴\)/);
        await w.api('/api/deploy-failed', { run: 'x; rm', sha: 'ZZ', step: 'evil' }); assert.match(w.state().log.pop().text, /새 버전이 올라가지 못했습니다 \(GitHub/);   // 꼴이 아닌 값은 버린다
        await w.api('/api/prefs', { deploy: false }); await w.api('/api/deploy-failed', { run: '2082', step: 'before' });
        const m = w.titled('새 버전이 올라가지 못했습니다'); assert.equal(m.only, 1); assert.match(m.body, /올리기 전 준비 단계에서 멈춤/);
    });
    await test('★[라-3] Fly 머신 상태(seen)는 Fly 를 읽을 때만 적고, 못 읽으면 앞의 것을 그대로 둔다 · 켜져 있지 않으면 받은 글자 그대로', async () => {
        const w = world(); w.mstate = 'stopped'; await w.api('/api/cmd', { cmd: 'test' }); let f = w.state().fly;
        assert.equal(f.seen.state, 'stopped'); const seenAt = f.seen.at;
        w.now += 5 * MIN; w.flyListFail = true; await w.api('/api/cmd', { cmd: 'test' }); f = w.state().fly;
        assert.equal(f.ok, false); assert.equal(f.seen.at, seenAt); assert.equal(f.seen.state, 'stopped');
    });
    await test('★[4-24] 전용 CPU 사용 중 배포가 등급을 되돌리면 그 까닭(「새 버전 배포가 fly.toml 의 등급으로 되돌림」)과 재시작 두 번을 적는다', async () => {
        const w = world(); w.build = 'v1'; await w.ticks(2, 'ok'); await w.api('/api/cmd', { cmd: 'approve' }); await w.ticks(12, 'ok');
        w.build = 'v2'; w.started = 'D'; w.guest = { ...SHARED }; await w.ticks(1, 'ok');
        const n = w.last(); assert.equal(n.title, '등급이 되돌아가 다시 올림'); assert.match(n.body, /\d\d:\d\d 새 버전 배포가 fly\.toml 의 등급으로 되돌림 — 서버가 배포로 한 번, 다시 올리며 한 번 다시 시작합니다/);
        const u = world(); await u.api('/api/cmd', { cmd: 'approve' }); u.now += 12 * MIN; u.guest = { ...SHARED }; await u.ticks(1, 'ok');
        assert.match(u.last().body, /까닭은 모릅니다\(새 버전 배포나 손으로 바꾼 것일 수 있습니다\)/);
    });

    // ── 3단계(2026-12-16) 서버 값 받기 — 진짜 서버 요약 코드(services/watchdog_link.js) ↔ 진짜 감시자(core.mjs)로 끝에서 끝까지 (watchdog/DESIGN.md 「3단계 — 서버 값 받기」) ──
    /** 별일 없는 서버(모두 0)의 출처 값을 넣는다. 시간 칸은 한국 시각 'YYYY-MM-DDTHH' */
    const calmServer = (w) => Object.assign(w.x, { warn: 'bulletin', okAt: { warnings: T0 - MIN }, listsOk: T0 - MIN, todo: { chat: { n: 0 }, claude: { n: 0 }, bulletin: { n: 0 }, reports: { n: 0 }, legal: 0 },
        roll: { sending: [], pending: { n: 0, oldest: null }, dropped: { n: 0, last: null }, maint: { on: false, since: null, blockedN: 0, lastBlocked: null }, interrupted: [] },
        apps: { latest: '2.4.1', total: 812, old: 41, unknown: 15, at: T0 }, disk: { disk: { pct: 42 } }, gaps: {},
        hourly: { '2026-12-15T13': { req: 9, slow: 1, err: 2, cut: 0, top: [{ f: 'GET /api/x', n: 1, max: 4100 }] } }, vitals: { boot: { at: T0 - 60 * MIN, last: 'clean', lastStop: null, signal: null, recent: [] }, hours: { '2026-12-15T13': { lagP99: 12, lagMax: 40, rssMb: 400, heapMb: 180 } } },
        screen: { '2026-12-15T13': { n: 3, over: 0, phones: 2, topVer: '2.4.0', top: [{ m: 'TypeError', n: 3 }] } } });
    const byId = (st) => Object.fromEntries(st.checks.list.map((x) => [x.id, x]));
    await test('★[3단계] 진짜 서버 요약 → /api/state checks 8가지(모두 정상 · 0 은 0) · /api/report 에 roll·srvHours·screen·boot·apps·disk·gaps·warn · 시간 값은 날짜 칸 sh: 에', async () => {
        const w = world(); calmServer(w); await w.subscribe(); await w.ticks(1);
        const st = await w.api('/api/state'), c = byId(st);
        assert.deepEqual(st.checks.list.map((x) => x.id), ['probe', 'fly', 'pull', 'warn', 'send', 'relay', 'gaps', 'disk']); assert.equal(st.checks.srvAt, T0);
        assert.deepEqual(['pull', 'warn', 'send', 'gaps', 'disk'].map((k) => [k, c[k].level]), [['pull', 'ok'], ['warn', 'ok'], ['send', 'ok'], ['gaps', 'ok'], ['disk', 'ok']]);
        assert.equal(c.disk.text, '42%'); assert.equal(c.gaps.text, '끊긴 것 없음'); assert.equal(c.warn.text, '통보문 기준 12:59에 받음'); assert.deepEqual(st.looks, []);
        assert.deepEqual(w.map.get('sh:2026-12-15').h['2026-12-15T13'], { err: 2, cut: 0, top: [{ f: 'GET /api/x', n: 1, max: 4100 }], lagP99: 12, lagMax: 40, rssMb: 400, heapMb: 180 });
        const rp = await w.api('/api/report');
        assert.equal(rp.roll.known, true); assert.deepEqual(rp.roll.pending, { n: 0, oldest: null }); assert.deepEqual(rp.gaps, []); assert.deepEqual(rp.disk, { pct: 42, at: T0 });
        assert.deepEqual(rp.apps, { latest: '2.4.1', total: 812, old: 41, unknown: 15, at: T0 }); assert.equal(rp.boot.last, 'clean'); assert.equal(rp.warn.source, 'bulletin');
        assert.equal(rp.srvHours['2026-12-15T13'].lagMax, 40); assert.equal(rp.screen['2026-12-15T13'].topVer, '2.4.0');
        assert.deepEqual(rp.briefs.week.map((x) => x.text), ['옛 버전 앱을 쓰는 휴대폰 41대 · 5%']);
        const ld = rp.marks.load.find((x) => x.h === Date.parse('2026-12-15T13:00:00+09:00') / 3600000); assert.deepEqual([ld.err, ld.cut, ld.lagMax], [2, 0, 40]); assert.equal('cpuBusy' in ld, false);   // 서버가 CPU 를 못 읽었으면 칸 없음
    });
    await test('★[3단계] 날짜 칸 sh: 는 받아 올 때만(10분에 한 번) 쓴다 — 1분마다 쓰기가 늘지 않는다 · 같은 값이면 쓰지 않는다 · 새 날 칸을 만들 때 9일 넘은 칸을 지운다', async () => {
        const w = world(); calmServer(w); w.map.set('sh:2026-12-05', { h: {}, s: {} }); w.map.set('sh:2026-12-07', { h: {}, s: {} });
        const st = w.core.st, put = st.put, puts = []; st.put = async (k, v) => { puts.push(k); return put(k, v); };
        await w.ticks(20);                                                                                       // 13:00~13:19 — 받아 오기 두 번(13:00 · 13:10)
        assert.equal(w.srvAsked, 2); assert.deepEqual(puts.filter((k) => k.startsWith('sh:')), ['sh:2026-12-15']);   // 두 번째는 값이 같아 쓰지 않았다
        assert.equal(w.map.has('sh:2026-12-05'), false); assert.equal(w.map.has('sh:2026-12-07'), true);           // 12/06 보다 앞 칸만 지운다(9개 날짜는 남긴다)
        w.x.hourly['2026-12-15T13'].err = 5; await w.ticks(10);                                                    // 13:20 — 값이 늘었다
        assert.deepEqual(puts.filter((k) => k.startsWith('sh:')), ['sh:2026-12-15', 'sh:2026-12-15']); assert.equal(w.map.get('sh:2026-12-15').h['2026-12-15T13'].err, 5);
        w.failPut = 'sh:2026-12-15'; w.x.hourly['2026-12-15T13'].err = 6; await w.ticks(1); await w.ticks(3, 'down');   // 13:30 날짜 칸을 못 써도 감시는 돈다
        assert.equal(w.state().phase, 'alerted'); assert.equal(w.srv().at, T0 + 30 * MIN);
    });
    await test('★[1분 값 2026-12-20] 서버의 1분 값 → 시간 칸 sm: (받아 올 때만 · 같으면 안 씀) → /api/smin 이 고른 때만 · 덮은 때(cov) · 비밀번호 필요', async () => {
        const w = world(); calmServer(w); w.counts = { total: 10, slow: 1, since: new Date(T0 - 90 * MIN).toISOString() };
        // 한국 12:58 에 요청 몰림 + 느린 요청 하나, 12:59 은 밀림만(요청 칸 없음). 서버 시간 칸 열쇠는 한국 시각
        w.x.minutely = { '2026-12-15T12:58': { req: 900, slow: 3, err: 1, cut: 2, top: { f: 'GET /api/x', ms: 5600 } } };
        w.x.vitals = { ...w.x.vitals, minutes: { '2026-12-15T12:58': { lagMax: 900 }, '2026-12-15T12:59': { lagMax: 30 } } };
        const st = w.core.st, put = st.put, puts = []; st.put = async (k, v) => { puts.push(k); return put(k, v); };
        await w.ticks(12);                                                                                       // 13:00~13:11 — 받아 오기 두 번
        // 받아 올 때(13:00 · 13:10)만 쓴다. 13:00 은 12시·11시 칸(뜬 때 11:30 부터 덮음)과 13시 칸(아직 0분 — 덮은 때가 없어 안 만듦) · 13:10 은 13시 칸만 새로(앞 칸은 같아 안 씀)
        assert.deepEqual(puts.filter((k) => k.startsWith('sm:')), ['sm:2026-12-15T12', 'sm:2026-12-15T11', 'sm:2026-12-15T13']);
        const hr = w.map.get('sm:2026-12-15T12');
        assert.deepEqual(hr.m['58'], [900, 3, 1, 2, 900, 'GET /api/x', 5600]); assert.deepEqual(hr.m['59'], [null, null, null, null, 30, '', 0]);
        assert.equal((await w.req('/api/smin')).status, 401);
        const r = await w.api('/api/smin?from=' + (T0 - 3 * MIN) + '&to=' + T0);
        assert.deepEqual(r.rows, [[T0 - 2 * MIN, 900, 3, 1, 2, 900, 'GET /api/x', 5600], [T0 - MIN, null, null, null, null, 30, '', 0]]);
        assert.deepEqual(r.cov, [[T0 - 3 * MIN, T0]]); assert.equal(r.at, T0 + 10 * MIN);
        const far = await w.api('/api/smin?from=1&to=' + T0); assert.equal(far.from, T0 - 6 * 3600000);                 // 한 번에 길어야 6시간
        w.failPut = 'sm:2026-12-15T13'; await w.ticks(10); await w.ticks(3, 'down'); assert.equal(w.state().phase, 'alerted');   // 날짜 칸을 못 써도 감시는 돈다
    });
    await test('★[3단계] 옛 서버(새 칸이 아예 없음) — 받아 오기는 정상 · 서버 항목은 「모름」(0·정상 아님) · 앞에 받은 값은 12분 뒤 「모름」 · 살펴볼 것 · 9시 제목에 섞이지 않는다', async () => {
        const w = world(); w.oldServer = true; calmServer(w); await w.ticks(1);
        let c = byId(await w.api('/api/state'));
        assert.equal(c.pull.level, 'ok'); for (const k of ['warn', 'send', 'gaps', 'disk']) assert.deepEqual([k, c[k].level, c[k].text], [k, 'unknown', '모름']);
        assert.equal(w.map.has('sh:2026-12-15'), false); assert.equal((await w.api('/api/report')).roll.known, false);
        const v = world(); calmServer(v); await v.subscribe(); v.x.disk = { disk: { pct: 93 } }; await v.ticks(1);
        assert.deepEqual((await v.api('/api/state')).looks.map((x) => x.text), ['저장 공간 93% · 80% 넘음']);
        v.oldServer = true; await v.ticks(13);                                                                     // 13:10 에 옛 서버로 돌아갔다(12분 KNOWN_MIN 을 넘겨 본다) — 디스크 값은 13:00 것 그대로
        c = byId(await v.api('/api/state')); assert.deepEqual([c.disk.level, c.disk.sub, c.disk.was], ['unknown', '13:00에는 93%', 'bad']);
        assert.deepEqual((await v.api('/api/state')).looks, []);
    });
    await test('★[3단계] 서버가 칸 하나를 못 만들면(출처가 던짐 → null) 그 칸만 「모름」 — 나머지 칸 · 종전 칸은 그대로', async () => {
        const w = world(); calmServer(w); w.x.throwIn = 'roll'; const warn = console.warn; console.warn = () => {};
        try { await w.ticks(1); } finally { console.warn = warn; }
        const c = byId(await w.api('/api/state'));
        assert.deepEqual([c.send.level, c.send.text, c.disk.level, c.gaps.level, c.warn.level], ['unknown', '모름', 'ok', 'ok', 'ok']);
        assert.equal((await w.api('/api/state')).sending, null); assert.equal(w.srv().err, '');
    });
    await test('★[3단계] 특보 안 들어옴 · 끊긴 특보 → 「살펴볼 것」 빨강 · 9시 「감시 정상 · 살펴볼 것 N가지」에 들어간다 · 끊긴 특보는 받아 오기가 멈춰도 24시간 남는다', async () => {
        const w = world(); calmServer(w); await w.subscribe(); await w.ticks(1);
        w.x.listsOk = T0 - 20 * MIN; w.x.roll = { ...w.x.roll, interrupted: [{ at: T0 + 15 * MIN, label: '풍랑경보 발효', sid: '1', foundAt: T0 + 18 * MIN, allOut: false, stale: false }] };
        await w.ticks(20);                                                                                          // 13:20 에 받음
        const st = await w.api('/api/state');
        assert.deepEqual(st.looks.map((x) => [x.level, x.text]), [['red', '특보 통보문을 12:40부터 못 받음'], ['red', '다시 시작으로 끊긴 특보 알림 · 13:15']]);
        assert.deepEqual([byId(st).warn.level, byId(st).send.text], ['bad', '다시 시작으로 끊긴 알림 1건']);
        assert.equal(w.titled('감시 정상'), undefined);
        w.srvMode = 'throw'; w.now = Date.UTC(2026, 11, 16, 0, 0) - MIN; await w.ticks(2);                       // 받아 오기가 멈춘 채 다음날 9시
        const nine = (w.map.get('notices') || []).filter((n) => /^감시 정상/.test(n.title)).pop();
        assert.equal(nine.title, '감시 정상 · 살펴볼 것 3가지'); assert.match(nine.body, /^다시 시작으로 끊긴 특보 알림 · 12\/15 13:15\n/);   // 특보 안 들어옴은 낡아 빠지고(모름) · 끊긴 특보 + 「서버 요약 못 받음」 + 「감시가 쉼」(시계를 건너뛰었다)
        assert.match(nine.body, / 다시 시작으로 끊긴 특보 알림 1건 · 13:15\./);                                    // 「어제」 정리 끝
        w.now = T0 + 18 * MIN + 24 * 60 * MIN; assert.equal((await w.api('/api/state')).looks.some((x) => /끊긴 특보/.test(x.text)), false);
    });

    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
