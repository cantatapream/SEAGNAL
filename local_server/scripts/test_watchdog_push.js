/**
 * 역할: 서버의 관리자 알림(1:1 문의 도착 · 예약 세션 보고 등)이 「관리자 앱」(서버 바깥 감시자의 웹 푸시)으로도 넘어가는 길을 끝에서 끝까지 확인한다.
 *       서버의 진짜 코드(services/admin_push.js sendAdminPush → services/watchdog_push.js forward · routes/watchdog_link.js 공개 열쇠 주소)와
 *       감시자의 진짜 코드(watchdog/src/core.mjs /api/push · fromServer · push.mjs verifyPush)를 서로 물려 돌린다(가짜끼리 맞추지 않는다).
 *       가짜는 바깥뿐이다: Firebase · 감시자의 저장소(Map) · 통신(푸시 회사 · 둘 사이의 길) · 시계.
 *       설계서(services/watchdog_push.design.md)의 「대기 중·실패 중 무슨 일이 일어나면」 표의 각 행이 아래 검사 하나다(이름 앞의 [S1]·[W3] 같은 표식이 행 번호).
 *       네트워크를 쓰지 않는다. 시각은 고정값이라 언제 돌려도 결과가 같다(답 없는 감시자를 흉내 내는 검사 하나만 0.15초짜리 진짜 타이머를 쓴다).
 * [연계] local_server/services/watchdog_push.js · services/admin_push.js · services/watchdog_link.js · routes/watchdog_link.js
 *        · watchdog/src/core.mjs · push.mjs · traffic.mjs · client/js/push/push_open.js(화면 열쇠 해석) · scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 시험 스크립트 — node local_server/scripts/test_watchdog_push.js
 */
'use strict';
const assert = require('assert'), path = require('path'), fs = require('fs'), os = require('os'), vm = require('vm'), nodeCrypto = require('crypto'), { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', '..');
const load = (f) => import(pathToFileURL(path.join(ROOT, 'watchdog', 'src', f)).href);
let pass = 0, fail = 0;
async function test(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')); } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 끝까지 돌기 전에 Node 가 조용히 끝나지 않게 붙든다 — 답 없는 감시자를 기다리는 제한 시간(AbortSignal.timeout)은 Node 를 붙들지 않는 타이머라,
// 그것만 남으면 검사가 도중에 「성공(0)」으로 끝나 버린다(만들 때 실제로 그랬다). 끝에서 process.exit 로 나간다.
const keepAlive = setInterval(() => {}, 1000);

// 가짜 Firebase — admin_push.js 가 부르기 전에 require 캐시에 넣는다(진짜 발송 없음). fb.mode 로 「초기화 안 됨」·「발송 실패」를 만든다.
const fb = { mode: 'ok', sent: [] };
const lazyPath = require.resolve('../services/firebase_admin_lazy');
require.cache[lazyPath] = { id: lazyPath, filename: lazyPath, loaded: true, exports: { getAdmin: () => (fb.mode === 'none' ? null : fb.mode === 'noapps' ? { apps: [] } : { apps: [1], messaging: () => ({ send: async (m) => { if (fb.mode === 'throw') throw new Error('fcm down'); fb.sent.push(m); } }) }) } };
// 관리자 기기 파일(data/admin_devices.json)만 가짜로 읽힌다 — dev.mode: one(한 대) · empty(0대) · none(파일 없음)
const dev = { mode: 'one' }, DEV = path.join(require('../config/server_config').DATA_DIR, 'admin_devices.json');
const origExists = fs.existsSync, origRead = fs.readFileSync;
fs.existsSync = (p) => (p === DEV ? dev.mode !== 'none' : origExists(p));
fs.readFileSync = (p, ...a) => (p === DEV ? JSON.stringify(dev.mode === 'one' ? [{ type: 'fcm', token: 'tok-xxxxxxxxxxxxxxxxxxxxxxxx' }] : []) : origRead(p, ...a));

const WP = require('../services/watchdog_push');
const AP = require('../services/admin_push');
const { createLink } = require('../services/watchdog_link');
const { createRouter } = require('../routes/watchdog_link');
const realForward = WP.forward;

(async () => {
    const { Core } = await load('core.mjs'), L = await load('logic.mjs'), P = await load('push.mjs'), T = await load('traffic.mjs');
    const MIN = 60000, T0 = Date.UTC(2026, 11, 15, 4, 0);   // 2026-12-15 13:00 KST (고정)
    const APP = 'https://seagnal-server.fly.dev', WD = 'https://wd.example', PHONE = 'https://push.example/phone1';
    const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-push-')); let worlds = 0;   // 서버의 서명 열쇠 파일을 둘 임시 폴더(운영 data/ 를 건드리지 않는다)
    const quiet = async (fn) => { const e = console.error, l = console.log, w = console.warn; console.error = console.log = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.log = l; console.warn = w; } };

    // 서버 요약에 더한 칸(3단계 — 특보 자료 · 출석부 · 처리할 것 · 옛 버전 앱 …)의 출처는 가짜로 둔다. 이 검사는 넘기기(relay) 칸만 본다.
    // 없으면: 진짜 출처(services/admin_todo.js 등)가 이 저장소의 data/·법령 자료를 읽느라 처음 한 번 0.5초쯤 Node 를 붙잡아,
    //   감시자의 받아 오기가 검사용 제한 시간(pullLimitMs 40ms)을 넘겨 그 10분 칸을 놓친다([S8] 이 그래서 실패했다 — 2026-12-16 시각을 찍어 확인)
    const QUIET_EXTRA = { warnSource: () => 'mmis', okAt: () => ({}), listsOkMs: () => 0, roll: () => null, opens: () => null, todo: () => null, apps: () => null,
        disk: () => null, gaps: () => ({}), gapName: (id) => id, hourly: () => ({}), vitals: () => ({}), screenErrors: () => ({}) };

    /** 라우터(진짜 routes/watchdog_link.js)를 가짜 요청으로 한 번 부른다 → fetch 응답 꼴. */
    const call = (router, url, headers = {}) => new Promise((resolve, reject) => {
        const res = { code: 200, head: {}, status(c) { this.code = c; return this; }, set(k, v) { this.head[k] = v; return this; }, json(b) { resolve({ status: this.code, head: this.head, json: async () => b }); } };
        const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
        router.handle({ method: 'GET', url, headers: lower, get: (k) => lower[k.toLowerCase()] }, res, (e) => reject(e || new Error('라우터가 이 주소를 받지 않았다')));
    });

    /**
     * 가짜 세상 하나: 감시자(진짜 Core + Map 저장소) · 서버(진짜 pusher·라우터) · 둘 사이의 길(way) · 푸시 회사 · 시계.
     * way: ok(서버의 요청이 감시자에 닿는다) · throw(닿지 못함) · 500(감시자 앞단이 500) · hang(답이 끝내 없다)
     * pub: 200(감시자가 서버의 공개 열쇠를 받을 수 있다) · 0(서버가 답이 없다) · 500 · 'junk'(엉뚱한 값) · 'offcurve'(곡선 밖의 점)
     */
    function world(o = {}) {
        const w = { now: T0, way: 'ok', pub: 200, pubFetched: 0, pubGate: null, pushes: [], pushStatus: 201, pushHold: null, map: new Map(), keyFile: path.join(TMP, `key${++worlds}.json`), srvSkew: 0, app: 'ok', relayed: [], sentBodies: [], ...o };
        // staleGate: 다음에 'svkey' 를 읽는 요청 하나는 「그때의 값」을 쥔 채 문이 열릴 때까지 멈춘다(읽은 뒤 다른 요청이 열쇠를 바꿔 놓는 상황을 만든다)
        const storage = { put: async (k, v) => { w.map.set(k, structuredClone(v)); },
            get: async (k) => { const v = w.map.has(k) ? structuredClone(w.map.get(k)) : undefined; if (k === 'svkey' && w.staleGate) { const g = w.staleGate; w.staleGate = null; await g; } return v; } };
        // 감시자가 바깥으로 내는 통신
        const wdFetch = async (url, init = {}) => {
            if (url === APP + '/api/watchdog/pubkey') {
                w.pubFetched++;
                if (w.pubGate) await w.pubGate;
                if (w.pub === 0) throw new Error('timeout');
                if (w.pub === 'junk') return { status: 200, json: async () => ({ key: 'not-a-key' }) };
                if (w.pub === 'offcurve') return { status: 200, json: async () => ({ key: Buffer.alloc(65, 1).toString('base64url') }) };
                if (w.pub !== 200) return { status: w.pub, json: async () => ({}) };
                return call(w.router, '/api/watchdog/pubkey');
            }
            if (url === APP + '/api/watchdog/summary') return call(w.router, '/api/watchdog/summary', init.headers);
            if (url.startsWith(APP)) { if (w.app === 'down') throw new Error('timeout'); return url.endsWith('/api/health') ? { status: 200, json: async () => ({ status: 'ok', startedAt: 'A' }) } : { status: 200, body: { cancel: async () => {} } }; }
            if (url.startsWith('https://api.machines.dev/')) return { ok: true, status: 200, json: async () => [{ id: 'm1', state: 'started', config: { image: 'i', guest: { cpu_kind: 'shared', cpus: 8, memory_mb: 2048 } } }] };
            if (url.startsWith('https://push.example/')) { if (w.pushHold) await w.pushHold; w.pushes.push(url); return { status: w.pushStatus }; }
            throw new Error('예상 못 한 주소 ' + url);
        };
        const env = { TARGET: APP, FLY_APP: 'seagnal-server', FLY_API_TOKEN: 't', WATCHDOG_PASSWORD: 'correct-horse-battery' };
        /** 감시자가 메모리를 잃고 다시 깨어난다(저장소는 그대로). */
        w.wake = () => { w.core = new Core(storage, env, { fetch: wdFetch, now: () => w.now, pullLimitMs: 40 }); };
        w.wake();
        // 서버가 감시자에게 내는 통신(둘 사이의 길)
        const srvFetch = async (u, init) => {
            w.sentBodies.push(init.body);
            if (w.way === 'throw') throw new Error('getaddrinfo ENOTFOUND wd.example');
            if (w.way === 500) return { status: 500, json: async () => { throw new Error('not json'); } };
            if (w.way === 'hang') return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
            return w.core.handle(new Request(u, init));
        };
        /** 서버가 뜬다(다시 뜬다) — 열쇠 파일이 같으면 같은 열쇠다. keyFile 을 바꾸고 부르면 「볼륨을 잃어 열쇠가 바뀐 것」. */
        w.boot = (url = WD) => {
            w.pusher = createPusherAt(url);
            w.link = createLink({ url: WD, clock: () => w.now, counts: () => ({ total: 1000, slow: 0, since: 'A' }), stats: () => ({}), history: () => [], relay: () => w.pusher.status(), extra: QUIET_EXTRA,
                fetcher: async (u) => { const r = await w.core.handle(new Request(u)); return { status: r.status, json: () => r.json() }; } });
            w.router = createRouter(w.link, w.pusher);
        };
        const createPusherAt = (url) => WP.createPusher({ url, clock: () => w.now + w.srvSkew, keyFile: w.keyFile, timeoutMs: 150, fetcher: srvFetch });
        w.boot();
        w.state = () => w.map.get('state');
        w.notices = () => w.map.get('notices') || [];
        w.last = () => w.notices().slice(-1)[0];
        w.req = (p, body, key) => w.core.handle(new Request(WD + p, { method: body ? 'POST' : 'GET', headers: { ...(key ? { 'X-Key': key } : {}), 'CF-Connecting-IP': '1.1.1.1', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }));
        w.api = async (p, body) => (await w.req(p, body, env.WATCHDOG_PASSWORD)).json();
        w.subscribe = async () => { await w.api('/api/subscribe', { endpoint: PHONE }); w.pushes.length = 0; };
        w.fetchNotices = async () => (await (await w.req('/api/notice', { e: PHONE })).json()).items;
        w.ticks = async (n, app) => { if (app) w.app = app; for (let i = 0; i < n; i++) { await w.core.tick(); w.now += MIN; } };
        /** 서버의 진짜 sendAdminPush 를 이 세상에서 부른다(넘기기는 이 세상의 pusher 로 간다). 돌려주는 값 = sendAdminPush 의 값. 넘기기가 끝나기를 기다리려면 w.settle(). */
        w.send = (title, body, data) => quiet(() => { WP.forward = (...a) => { const p = w.pusher.forward(...a); w.relayed.push(p); return p; }; return AP.sendAdminPush(title, body, data); });
        w.settle = () => quiet(() => Promise.all(w.relayed));
        /** 서버가 만든 요청을 그대로 붙잡아(감시자에 보내지 않고) 돌려준다 — 손대어 보내 보려고. */
        w.capture = async (title, body, where) => {
            let got; const p = WP.createPusher({ url: WD, clock: () => w.now + w.srvSkew, keyFile: w.keyFile, fetcher: async (u, init) => { got = { u, init }; return { status: 200, json: async () => ({}) }; } });
            await p.forward(title, body, where); return got;
        };
        w.post = (init, over = {}) => w.core.handle(new Request(over.url || WD + '/api/push', { method: 'POST', headers: { ...init.headers, ...(over.headers || {}) }, body: over.body === undefined ? init.body : over.body }));
        w.map.set('state', Object.assign(L.initialState(), { daily: L.kst(T0).day }));   // 「감시 정상」 알림은 이 검사의 대상이 아니다
        return w;
    }
    const verdict = async (r) => [r.status, (await r.json()).error];

    // ───────────────────────── 끝에서 끝까지 ─────────────────────────
    await test('[W1] 문의가 오면: 서버의 sendAdminPush 가 감시자에게 넘기고, 감시자가 서버 서명을 확인해 관리자 휴대폰에 신호를 보낸다 — 눌렀을 때 여는 곳은 가벼운 입구의 「관리자와 대화」', async () => {
        const w = world(); await w.subscribe(); await w.fetchNotices(); fb.sent.length = 0;                 // 「알림 연결 완료」는 휴대폰이 가져갔다
        const r = await w.send('💬 관리자와 대화', '은빛전갱이: 통영이요!', { type: 'admin_chat', key: 'c3f1' }); await w.settle();
        assert.deepEqual(r, { sent: 1, failed: 0 });                                                        // 평소 앱(Firebase)으로도 그대로 간다
        assert.deepEqual(w.pushes, [PHONE]);                                                                // 관리자 앱(감시자의 웹 푸시)으로 신호 한 번
        assert.deepEqual(await w.fetchNotices(), [{ id: 2, title: '💬 관리자와 대화', body: '은빛전갱이: 통영이요!', ask: false, open: APP + '/admin.html?admin=report.chat', at: T0, srv: 1 }]);   // 서버 알림은 자리(slot)가 없다 — 알림마다 한 장(1단계 별도 검토 M3)
        assert.equal(w.pubFetched, 1); assert.equal(typeof w.map.get('svkey').key, 'string');              // 서버의 공개 열쇠는 처음 한 번 받아 저장해 둔다
        assert.deepEqual(w.pusher.status(), { on: true, key: 'file', ok: 1, fail: 0, lastOk: T0, lastFail: null });
        assert.equal(fb.sent[0].data.url, APP + '/?tab=admin');                                             // 평소 앱의 문의 알림 주소는 종전 그대로(사용자 확정 2026-12-14 「관리자와 대화: 그대로」)
    });
    await test('[W1] 예약 세션 보고 · 수집 실패 등 다른 관리자 알림도 같은 길로 넘어간다 — 화면 열쇠가 가벼운 입구 주소에 실린다', async () => {
        const w = world(); await w.subscribe();
        await w.send('🤖 클로드 답변 — 시험', '안녕하세요', { adminScreen: 'claude', type: 'claude_relay_answer', room: 'r1' });
        await w.send('자료 수집 실패', '기상청 통보문', { kind: 'collect_fail' }); await w.send('종류 표시 없음', 'b'); await w.settle();
        assert.deepEqual(w.notices().slice(1).map((n) => n.open).sort(), [APP + '/admin.html', APP + '/admin.html?admin=claude', APP + '/admin.html?admin=maintenance.data']);
    });

    // ───────────────────────── 서버 쪽: 기존 알림은 그대로 ─────────────────────────
    await test('[S1] 꺼져 있으면(감시자 주소 WATCHDOG_URL 없음 — 개발 PC · 시험 서버): 아무 데도 보내지 않고 열쇠 파일도 만들지 않는다 · Firebase 알림은 그대로', async () => {
        const w = world(); w.boot(''); fb.sent.length = 0;
        assert.deepEqual(await w.send('t', 'b', { type: 'admin_chat' }), { sent: 1, failed: 0 }); await w.settle();
        assert.equal(w.sentBodies.length, 0); assert.equal(fs.existsSync(w.keyFile), false); assert.equal(fb.sent.length, 1);
        assert.deepEqual(w.pusher.status(), { on: false, key: '', ok: 0, fail: 0, lastOk: 0, lastFail: null }); assert.equal(w.pusher.publicKey(), '');
        assert.equal((await call(w.router, '/api/watchdog/pubkey')).status, 404);                           // 공개 열쇠 주소도 닫혀 있다
        // 운영 기본 인스턴스도 같다 — 이 검사를 돌리는 곳에는 WATCHDOG_URL 이 없다(있으면 아래가 실패해 알려 준다)
        assert.equal(process.env.WATCHDOG_URL, undefined, '이 검사는 WATCHDOG_URL 이 없는 곳에서 돌린다(있으면 운영 기본 인스턴스가 진짜 감시자에게 보낸다)');
        assert.deepEqual(await realForward('t', 'b'), { ok: false, why: 'off' }); assert.equal(WP.status().on, false);
    });
    await test('[S2] ★Firebase 가 초기화되지 않았거나 · 등록된 관리자 기기가 없어도(sendAdminPush 가 일찍 돌아가는 경우) 관리자 앱으로는 넘긴다', async () => {
        for (const [mode, devMode] of [['none', 'one'], ['noapps', 'one'], ['ok', 'none'], ['ok', 'empty']]) {
            const w = world(); await w.subscribe(); fb.mode = mode; dev.mode = devMode;
            try { assert.deepEqual(await w.send('💬 관리자와 대화', '문의', { type: 'admin_chat' }), { sent: 0, failed: 0 }); } finally { fb.mode = 'ok'; dev.mode = 'one'; }
            await w.settle(); assert.deepEqual(w.pushes, [PHONE], `${mode}/${devMode}`); assert.equal(w.last().title, '💬 관리자와 대화');
        }
    });
    await test('[S3] ★넘기기가 터져도(닿지 못함 · 감시자 500 · 넘기는 코드가 던짐 · 거절) Firebase 알림과 sendAdminPush 가 돌려주는 값은 그대로다 — 실패는 까닭과 함께 남는다', async () => {
        for (const [way, why] of [['throw', /^감시자에 닿지 못함 — getaddrinfo ENOTFOUND/], [500, /^감시자 응답 500$/]]) {
            const w = world({ way }); fb.sent.length = 0;
            assert.deepEqual(await w.send('💬 관리자와 대화', '문의', { type: 'admin_chat' }), { sent: 1, failed: 0 }); await w.settle();
            assert.equal(fb.sent.length, 1); const st = w.pusher.status();
            assert.deepEqual([st.ok, st.fail, st.lastOk, st.lastFail.at, st.lastFail.title], [0, 1, 0, T0, '💬 관리자와 대화']); assert.match(st.lastFail.why, why);
            assert.equal(w.sentBodies.length, 1);                                                          // 다시 보내지 않는다(답을 못 받은 요청이 갔을 수도 있어 두 번 뜬다)
        }
        // 넘기는 코드 자체가 던지거나 · 거절하거나 · 엉뚱한 값을 돌려줘도 sendAdminPush 는 멀쩡하다(잡히지 않은 거절로 서버가 죽지 않는다)
        for (const broken of [() => { throw new Error('boom'); }, () => Promise.reject(new Error('boom')), () => undefined, () => 42]) {
            fb.sent.length = 0; WP.forward = broken;
            assert.deepEqual(await quiet(() => AP.sendAdminPush('t', 'b', { type: 'admin_chat' })), { sent: 1, failed: 0 }); assert.equal(fb.sent.length, 1);
        }
        await sleep(5);                                                                                     // 거절이 잡혔는지(안 잡혔으면 Node 가 여기서 죽는다)
        // Firebase 발송이 실패해도 넘기기는 간다(둘은 서로 기대지 않는다)
        const w = world(); await w.subscribe(); fb.mode = 'throw';
        try { assert.deepEqual(await w.send('t', 'b'), { sent: 0, failed: 1 }); } finally { fb.mode = 'ok'; }
        await w.settle(); assert.deepEqual(w.pushes, [PHONE]);
        // data 가 null 이어도 던지지 않는다(종전에도 {sent:0} 으로 끝났다)
        assert.deepEqual(await w.send('t', 'b', null), { sent: 0, failed: 0 }); await w.settle(); assert.equal(w.pushes.length, 2);
    });
    await test('[S4] ★감시자가 답을 끝내 안 줘도 sendAdminPush 는 기다리지 않고 돌아온다 — 제한 시간 뒤 「답하지 않음(받았는지 알 수 없음)」으로 남고 매달린 요청은 끊긴다', async () => {
        const w = world({ way: 'hang' }); fb.sent.length = 0;
        assert.deepEqual(await w.send('💬 관리자와 대화', '문의', { type: 'admin_chat' }), { sent: 1, failed: 0 });
        assert.equal(fb.sent.length, 1); assert.equal(w.sentBodies.length, 1); assert.equal(w.pusher.status().fail, 0);   // 돌아왔을 때 넘기기는 아직 매달려 있다
        const [r] = await w.settle(); assert.deepEqual(r, { ok: false, why: '감시자가 0초 안에 답하지 않음(받았는지 알 수 없음)', unknown: true });   // 이 검사의 제한 시간은 0.15초(운영 10초 → 「10초 안에」)
        assert.equal(w.pusher.status().fail, 1); assert.equal(WP.TIMEOUT_MS, 10000);
    });
    await test('[S5] ★아주 긴 제목·본문은 잘라 보낸다 — 감시자의 본문 한도(4KB)에 걸려 알림이 통째로 버려지지 않는다(글자마다 가장 길게 적히는 꼴이어도)', async () => {
        const w = world(); await w.subscribe();
        for (const ch of ['가', '😀', '\u0001', '"']) {
            assert.deepEqual(await w.pusher.forward(ch.repeat(500), ch.repeat(3000), { screen: 'alert.error-list.review' }), { ok: true, devices: 1 }, JSON.stringify(ch));
            assert.equal(Buffer.byteLength(w.sentBodies[w.sentBodies.length - 1]) < 4096, true);
        }
        const n = w.notices().find((x) => x.title[0] === '가'); assert.equal(n.title, '가'.repeat(80)); assert.equal(n.body, '가'.repeat(300));
        // 못 잘라 낸 것(눌렀을 때 열 주소가 터무니없이 길다)은 감시자가 「너무 크다」고 답하고, 그 사실이 남는다
        assert.match((await quiet(() => w.pusher.forward('t', 'b', { url: '/?x=' + 'a'.repeat(5000) }))).why, /^감시자 응답 413 — 요청이 너무 큽니다/);
    });
    await test('[S6] 눌렀을 때 여는 곳: 화면 열쇠 → 가벼운 입구 · 문의 → 대화 목록(report.chat) · 보내는 곳이 직접 준 주소는 그대로(상대 주소는 서버 주소를 붙여) — 주소를 만드는 곳은 한 군데다', async () => {
        assert.equal(WP.openUrl({}), APP + '/admin.html'); assert.equal(WP.openUrl(), APP + '/admin.html');
        assert.equal(WP.openUrl({ screen: 'ai.chatbot.mok' }), APP + '/admin.html?admin=ai.chatbot.mok');
        assert.equal(WP.openUrl({ url: '/?tab=weather-alert-section', screen: 'x' }), APP + '/?tab=weather-alert-section');   // 자식 해역 시범 발송 3곳(dmdw_push_sender.js CLICK_URL)
        assert.equal(WP.openUrl({ url: 'https://seagnal-server.fly.dev/a?b=1' }), 'https://seagnal-server.fly.dev/a?b=1');
        assert.equal(WP.openUrl({ url: 'http://[' }), APP + '/admin.html');                                 // 주소 꼴이 아니면 가벼운 입구
        // 문의만 관리자 앱 쪽 열쇠가 다르다 — 평소 앱(adminScreenFor)은 종전 그대로 ''
        assert.equal(AP.adminAppScreenFor({ type: 'admin_chat', key: 'k' }), 'report.chat'); assert.equal(AP.adminScreenFor({ type: 'admin_chat', key: 'k' }), '');
        for (const d of [{ kind: 'collect_fail' }, { type: 'mok_audit' }, { adminScreen: 'claude' }, { type: 'comment_report' }, {}, undefined, null]) assert.equal(AP.adminAppScreenFor(d), AP.adminScreenFor(d));
        // report.chat 을 화면 쪽(client/js/push/push_open.js adminPlan)이 알아듣고, 그 단추가 실제 화면 코드에 있다
        const win = { location: { origin: 'https://x', search: '' }, console: { warn() {} }, URL, URLSearchParams, Date, setTimeout() {} }; win.window = win;
        vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'client/js/push/push_open.js'), 'utf8'), win);
        assert.deepEqual(JSON.parse(JSON.stringify(win.SeagnalPushOpen.adminPlan('report.chat'))), { main: 'report', steps: [{ sel: '#report-subtab-chat' }] });
        assert.equal(fs.readFileSync(path.join(ROOT, 'client/js/admin/admin_report.js'), 'utf8').includes('id="report-subtab-chat"'), true);
        // 보내는 곳이 직접 준 주소도 감시자를 지나 그대로 휴대폰에 간다
        const w = world(); await w.send('자식 해역', 'ㅇ남해동부앞바다', { url: '/?tab=weather-alert-section', type: 'dmdw_child_alert' }); await w.settle();
        assert.equal(w.last().open, APP + '/?tab=weather-alert-section');
    });
    await test('[S6] 설정이 서로 맞는다: 서버가 만드는 주소의 서버 이름 = 감시자 설정(wrangler.toml TARGET) · 운영(fly.toml)에는 감시자 주소가 있고 시험 서버(fly.staging.toml)에는 없다', async () => {
        const target = /^TARGET = "([^"]+)"/m.exec(fs.readFileSync(path.join(ROOT, 'watchdog/wrangler.toml'), 'utf8'))[1];
        assert.equal(new URL(WP.openUrl({})).origin, new URL(target).origin);                               // 다르면 감시자가 「우리 주소가 아니다」며 여는 곳을 버린다
        assert.match(fs.readFileSync(path.join(ROOT, 'fly.toml'), 'utf8'), /^\s*WATCHDOG_URL = 'https:\/\/[^']+'/m);   // 넘기기가 실제로 켜지는 조건
        assert.equal(/WATCHDOG_URL/.test(fs.readFileSync(path.join(ROOT, 'fly.staging.toml'), 'utf8')), false);
    });
    await test('[S7] 서명 열쇠: 처음 쓸 때 만들어 파일에 남긴다(본인만 읽기) · 서버가 다시 떠도 같은 열쇠 · 깨진 파일이면 새로 만든다 · 파일에 못 남기면 메모리 열쇠로 계속 가고 그 사실이 보인다', async () => {
        const w = world(); assert.equal(fs.existsSync(w.keyFile), false);
        const k1 = w.pusher.publicKey(); assert.match(k1, /^[A-Za-z0-9_-]{87}$/); assert.equal(fs.statSync(w.keyFile).mode & 0o777, 0o600);
        assert.deepEqual((await call(w.router, '/api/watchdog/pubkey').then((r) => r.json())), { key: k1 });   // 공개 열쇠 주소가 같은 값을 내준다
        w.boot(); assert.equal(w.pusher.publicKey(), k1);                                                   // 다시 떠도 같다
        fs.writeFileSync(w.keyFile, '{ 깨진'); await quiet(() => w.boot()); const k2 = await quiet(() => w.pusher.publicKey());
        assert.notEqual(k2, k1); assert.equal(w.pusher.status().key, 'file'); w.boot(); assert.equal(w.pusher.publicKey(), k2);   // 새로 만들어 다시 남겼다
        fs.writeFileSync(w.keyFile, JSON.stringify({ privateJwk: { kty: 'EC', crv: 'P-384', d: 'x', x: 'x', y: 'y' } })); w.boot(); assert.notEqual(await quiet(() => w.pusher.publicKey()), k2);   // 다른 곡선의 열쇠는 쓰지 않는다
        // 다른 프로세스가 같은 순간에 먼저 만들어 둔 파일이 있으면 그 열쇠를 쓴다(둘이 다른 열쇠를 갖지 않게) — 읽을 때는 없다가 쓸 때 보니 있는 상황을 만든다
        const racer = world(), first = world(); const made = first.pusher.publicKey(); const realRead = fs.readFileSync; let once = true;
        fs.readFileSync = (p, ...a) => { if (p === racer.keyFile && once) { once = false; fs.copyFileSync(first.keyFile, racer.keyFile); throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); } return realRead(p, ...a); };
        try { assert.equal(racer.pusher.publicKey(), made); } finally { fs.readFileSync = realRead; }
        // 파일에 남기지 못하는 곳(폴더 자리에 파일이 있다)
        const blocker = path.join(TMP, 'blocker'); fs.writeFileSync(blocker, 'x');
        const m = world({ keyFile: path.join(blocker, 'key.json') }); await m.subscribe();
        assert.deepEqual(await quiet(() => m.pusher.forward('t', 'b')), { ok: true, devices: 1 }); assert.equal(m.pusher.status().key, 'memory'); assert.deepEqual(m.pushes, [PHONE]);
    });

    // ───────────────────────── 감시자 쪽: 누가 보냈는지 확인 ─────────────────────────
    await test('[W2] 서명이 없거나 · 남의 열쇠로 서명했거나 · 서명에 손댔으면 403 이고 알림은 나가지 않는다 — 종전의 나눠 갖는 열쇠(X-Push-Key)도 이제 듣지 않는다', async () => {
        const w = world(); await w.subscribe(); const good = await w.capture('💬 관리자와 대화', '문의');
        assert.deepEqual(await verdict(await w.post(good.init)), [200, undefined]); assert.equal(w.pushes.length, 1);
        assert.deepEqual(await verdict(await w.post({ headers: {}, body: good.init.body })), [403, 'time']);                                   // 머리말이 아예 없다
        assert.deepEqual(await verdict(await w.post(good.init, { headers: { 'X-Sv-Sig': '' } })), [403, 'sig']);
        assert.deepEqual(await verdict(await w.post(good.init, { headers: { 'X-Sv-Sig': 'AAAA' } })), [403, 'sig']);
        assert.deepEqual(await verdict(await w.post(good.init, { headers: { 'X-Sv-Sig': '!!!not base64!!!' } })), [403, 'sig']);
        const bent = Buffer.from(good.init.headers['X-Sv-Sig'], 'base64url'); bent[5] ^= 1;
        assert.deepEqual(await verdict(await w.post(good.init, { headers: { 'X-Sv-Sig': bent.toString('base64url') } })), [403, 'sig']);
        const other = world(); const forged = await other.capture('💬 관리자와 대화', '문의');                                               // 남이 만든 열쇠로 같은 글에 서명
        assert.deepEqual(await verdict(await w.post(forged.init)), [403, 'sig']);
        assert.deepEqual(await verdict(await w.post({ headers: { 'X-Push-Key': 'server-shared-key-0123456789abcdef' }, body: good.init.body })), [403, 'time']);
        assert.equal((await w.core.handle(new Request(WD + '/api/push'))).status, 403);                                                      // POST 가 아님
        assert.equal(w.pushes.length, 1); assert.equal(w.notices().length, 2);                                                               // 「알림 연결 완료」 + 진짜 한 건뿐
    });
    await test('[W3] ★서명은 그대로 두고 본문만 바꿔 다시 보내면 막힌다(제목·본문·여는 주소 어느 것을 바꿔도) — 본문이 서명에 들어 있다', async () => {
        const w = world(); await w.subscribe(); const good = await w.capture('💬 관리자와 대화', '문의', { screen: 'report.chat' });
        const o = JSON.parse(good.init.body);
        for (const changed of [{ ...o, title: '서버 응답 장애' }, { ...o, body: '다른 글' }, { ...o, open: WD + '/' }, { ...o, extra: 1 }])
            assert.deepEqual(await verdict(await w.post(good.init, { body: JSON.stringify(changed) })), [403, 'sig']);
        assert.deepEqual(await verdict(await w.post(good.init, { body: good.init.body + ' ' })), [403, 'sig']);                               // 빈칸 하나만 달라도
        assert.equal(w.pushes.length, 0);
        assert.equal(WP.message(T0, WD, 'x'), `seagnal-server-push\n${T0}\nPOST\n/api/push\n${WD}\n${nodeCrypto.createHash('sha256').update('x').digest('base64url')}`);
    });
    await test('[W4] 서명에 적힌 시각이 감시자 시계와 5분 넘게 다르면(묵은 요청을 다시 쓴 것 · 시계가 틀어짐) 막힌다 — 5분까지는 통한다 · 시각부터 틀리면 열쇠를 받으러 가지도 않는다', async () => {
        const w = world(); await w.subscribe(); const good = await w.capture('t', 'b'); await w.post(good.init); assert.equal(w.pushes.length, 1);
        w.now = T0 + 5 * MIN; assert.equal((await w.post(good.init)).status, 200);                           // 5분 안에는 같은 요청이 다시 통한다(알려진 한계 — 다시 보내기를 막는 장치는 두지 않았다)
        w.now = T0 + 5 * MIN + 1; assert.deepEqual(await verdict(await w.post(good.init)), [403, 'time']);
        w.now = T0 - 5 * MIN - 1; assert.deepEqual(await verdict(await w.post(good.init)), [403, 'time']); w.now = T0;
        const q = world(); for (const bad of ['', 'abc', '1e15', '-1', '12.5']) assert.deepEqual(await verdict(await q.post(good.init, { headers: { 'X-Sv-Time': bad } })), [403, 'time']);
        assert.equal(q.pubFetched, 0);
        // 서버 시계가 6분 틀어져 있으면 서버 쪽 기록에 까닭이 남는다
        const s = world({ srvSkew: 6 * MIN }); assert.deepEqual(await quiet(() => s.pusher.forward('t', 'b')), { ok: false, why: '감시자가 서버의 서명을 확인하지 못함(시각이 5분 넘게 다름)' });
    });
    await test('[W5] 다른 감시자에게 보내려고 서명한 요청은 이 감시자에서 통하지 않는다(받는 쪽 주소가 서명에 들어 있다) — 2단계의 알려진 한계를 이 길에서는 닫았다', async () => {
        const w = world(); await w.subscribe(); const good = await w.capture('t', 'b');
        assert.deepEqual(await verdict(await w.post(good.init, { url: 'https://other-watchdog.example/api/push' })), [403, 'sig']);
        assert.equal((await w.post(good.init)).status, 200);
    });
    await test('[W6] ★서버가 다시 뜬 직후의 첫 알림이 버려지지 않는다 — 열쇠가 볼륨 파일에 있어 다시 떠도 같고, 감시자는 서버에 다시 묻지도 않는다(5분에 두 번 다시 떠도)', async () => {
        const w = world(); await w.subscribe(); assert.deepEqual(await w.pusher.forward('뜨기 전', ''), { ok: true, devices: 1 }); assert.equal(w.pubFetched, 1);
        for (let i = 0; i < 3; i++) { w.now += MIN; w.boot(); assert.deepEqual(await w.pusher.forward('다시 뜬 직후 ' + i, ''), { ok: true, devices: 1 }); }
        assert.equal(w.pubFetched, 1); assert.equal(w.pushes.length, 4);
    });
    await test('[W7] 서버의 열쇠가 바뀌면(볼륨을 잃음 · 열쇠 파일을 지움): 감시자가 그 요청을 처리하는 중에 다시 받아 와 그 알림부터 통과시킨다 — 다만 5분 안에 또 바뀌면 그 5분이 끝날 때까지는 막힌다(알려진 한계)', async () => {
        const w = world(); await w.subscribe(); assert.deepEqual(await w.pusher.forward('1', ''), { ok: true, devices: 1 });
        w.now += 30 * MIN; w.keyFile = path.join(TMP, 'lost-a.json'); w.boot();
        assert.deepEqual(await w.pusher.forward('열쇠가 바뀐 뒤 첫 알림', ''), { ok: true, devices: 1 }); assert.equal(w.pubFetched, 2); assert.equal(w.last().title, '열쇠가 바뀐 뒤 첫 알림');
        w.now += MIN; w.keyFile = path.join(TMP, 'lost-b.json'); w.boot();
        assert.deepEqual(await quiet(() => w.pusher.forward('5분 안에 또 바뀜', '')), { ok: false, why: '감시자가 서버의 서명을 확인하지 못함(서명이 안 맞음)' }); assert.equal(w.pubFetched, 2);
        w.now += 4 * MIN; assert.deepEqual(await w.pusher.forward('5분이 지난 뒤', ''), { ok: true, devices: 1 }); assert.equal(w.pubFetched, 3);
    });
    await test('[W8] ★틀린 서명을 퍼부어도 감시자가 서버를 계속 두드리지 않는다(5분에 한 번) — 그 사이에도 진짜 서버의 알림은 통과한다', async () => {
        const w = world(); await w.subscribe(); const other = world(); const forged = await other.capture('가짜', '');
        for (let i = 0; i < 50; i++) { assert.equal((await w.post(forged.init)).status, 403); w.now += 1000; other.now = w.now; Object.assign(forged, await other.capture('가짜', '')); }
        assert.equal(w.pubFetched, 1); assert.deepEqual(await w.pusher.forward('진짜', ''), { ok: true, devices: 1 }); assert.equal(w.pubFetched, 1);
        w.now = T0 + 5 * MIN - 1; other.now = w.now; assert.equal((await w.post((await other.capture('가짜', '')).init)).status, 403); assert.equal(w.pubFetched, 1);   // 처음 받은 지 5분이 되기 직전까지는 그대로
        w.now = T0 + 5 * MIN; other.now = w.now; assert.equal((await w.post((await other.capture('가짜', '')).init)).status, 403); assert.equal(w.pubFetched, 2);      // 5분이 지나 한 번 더
        assert.equal(w.pushes.length, 1);
    });
    await test('[W9] 감시자가 서버의 공개 열쇠를 못 받아 오면(서버가 답이 없음 · 오류 · 엉뚱한 값 · 곡선 밖의 점) nokey — 갖고 있던 맞는 열쇠는 버리지 않아 진짜 알림은 계속 통과한다', async () => {
        for (const pub of [0, 500, 'junk', 'offcurve']) {
            const fresh = world({ pub }); await fresh.subscribe();                                          // 열쇠를 한 번도 못 받은 감시자
            assert.deepEqual(await quiet(() => fresh.pusher.forward('t', '')), { ok: false, why: '감시자가 서버의 서명을 확인하지 못함(감시자가 서버의 공개 열쇠를 받지 못함)' }, String(pub));
            fresh.now += MIN; assert.equal((await quiet(() => fresh.pusher.forward('t', ''))).ok, false); assert.equal(fresh.pubFetched, 1);
            fresh.pub = 200; fresh.now += 5 * MIN; assert.deepEqual(await fresh.pusher.forward('t', ''), { ok: true, devices: 1 }); assert.equal(fresh.pubFetched, 2);
            const w = world(); await w.subscribe(); assert.deepEqual(await w.pusher.forward('1', ''), { ok: true, devices: 1 });   // 맞는 열쇠를 갖고 있는 감시자
            w.now += 30 * MIN; w.pub = pub; const other = world(); other.now = w.now;
            assert.deepEqual(await verdict(await w.post((await other.capture('가짜', '')).init)), [403, 'nokey']); assert.equal(w.pubFetched, 2);   // 엉터리 요청 → 다시 받으러 갔는데 실패
            w.now += 1000; assert.deepEqual(await w.pusher.forward('진짜', ''), { ok: true, devices: 1 }); assert.equal(w.pubFetched, 2); assert.equal(w.last().title, '진짜');
            w.wake(); w.now += 1000; assert.deepEqual(await w.pusher.forward('메모리를 잃은 뒤', ''), { ok: true, devices: 1 }, String(pub)); assert.equal(w.pubFetched, 2);   // 저장 칸의 열쇠도 지워지지 않았다
        }
    });
    await test('[W10] 감시자가 열쇠를 받아 오는 중에 겹쳐 온 요청들은 같이 기다렸다가 판정받는다 — 서버를 한 번만 두드리고, 진짜는 통과한다', async () => {
        const w = world(); await w.subscribe(); const other = world(); let open; w.pubGate = new Promise((r) => { open = r; });
        const bad = w.post((await other.capture('가짜', '')).init), a = w.pusher.forward('진짜 1', ''), b = w.pusher.forward('진짜 2', '');
        await sleep(10); assert.equal(w.pubFetched, 1); open();
        assert.equal((await bad).status, 403); assert.deepEqual(await Promise.all([a, b]), [{ ok: true, devices: 1 }, { ok: true, devices: 1 }]); assert.equal(w.pubFetched, 1);
        assert.deepEqual(w.notices().slice(1).map((n) => n.title).sort(), ['진짜 1', '진짜 2']);
    });
    await test('[W10] 열쇠가 바뀐 때에 겹쳐 온 두 알림: 한쪽이 새 열쇠를 다 받아 온 뒤에, 그 전에 옛 열쇠를 읽어 둔 다른 쪽이 판정받아도 떨어지지 않는다(방금 받은 열쇠를 같이 본다)', async () => {
        const w = world(); await w.subscribe(); assert.deepEqual(await w.pusher.forward('1', ''), { ok: true, devices: 1 });
        w.now += 30 * MIN; w.keyFile = path.join(TMP, 'lost-c.json'); w.boot();                             // 서버 열쇠가 바뀌었다
        let open; w.staleGate = new Promise((r) => { open = r; });
        const slow = w.pusher.forward('옛 열쇠를 읽어 둔 쪽', ''); await sleep(5);                           // 저장 칸에서 옛 열쇠를 읽은 채 멈춰 있다
        assert.deepEqual(await w.pusher.forward('먼저 끝난 쪽', ''), { ok: true, devices: 1 }); assert.equal(w.pubFetched, 2);   // 그 사이 다른 알림이 새 열쇠를 받아 와 통과했다
        open(); assert.deepEqual(await slow, { ok: true, devices: 1 }); assert.equal(w.pubFetched, 2);
    });
    await test('[W11] 감시자가 메모리를 잃고 다시 깨어나도(Cloudflare 가 내렸다 올림) 저장해 둔 열쇠로 통과시키고, 다시 받는 간격(5분)도 그대로 지킨다', async () => {
        const w = world(); await w.subscribe(); assert.deepEqual(await w.pusher.forward('1', ''), { ok: true, devices: 1 }); assert.equal(w.pubFetched, 1);
        w.wake(); w.now += MIN; assert.deepEqual(await w.pusher.forward('깨어난 뒤', ''), { ok: true, devices: 1 }); assert.equal(w.pubFetched, 1);
        const other = world(); other.now = w.now; w.wake(); assert.equal((await w.post((await other.capture('가짜', '')).init)).status, 403); assert.equal(w.pubFetched, 1);   // 처음 받은 지 1분 — 메모리를 잃었어도 다시 두드리지 않는다
    });

    // ───────────────────────── 감시자 쪽: 감시 일을 방해하지 않는다 ─────────────────────────
    await test('[W12] ★서버 알림이 몰려와도(푸시 회사가 답을 늦게 주는 중이어도) 1분 판단이 맨 뒤로 밀리지 않는다 — 서버 알림 한 건 뒤에 끼어들어 경고를 낸다 · 상태가 덮여 사라지지 않는다', async () => {
        const w = world(); await w.subscribe(); assert.deepEqual(await w.pusher.forward('열쇠 받아 두기', ''), { ok: true, devices: 1 });
        await w.ticks(2, 'down'); assert.equal(w.state().phase, 'normal');                                   // 장애 2번째까지 — 다음 확인에서 경고가 난다
        let open; w.pushHold = new Promise((r) => { open = r; });
        const relays = [0, 1, 2, 3].map((i) => w.pusher.forward('서버 알림 ' + i, ''));                     // 첫 건이 휴대폰 신호를 보내다 멈춰 있다
        await sleep(20); const tick = w.core.tick(); await sleep(80); open();
        await tick; assert.deepEqual(await Promise.all(relays), [{ ok: true, devices: 1 }, { ok: true, devices: 1 }, { ok: true, devices: 1 }, { ok: true, devices: 1 }]);
        // 거의 같은 순간에 보낸 서버 알림끼리는 차례가 바뀔 수 있다(서명 확인이 끝나는 차례대로 줄에 선다) — 못박는 것은 「경고가 서버 알림 한 건 바로 뒤」라는 것
        const titles = w.notices().slice(2).map((n) => n.title);
        assert.equal(titles[1], '서버 응답 장애', titles.join(' / ')); assert.deepEqual(titles.filter((t) => t !== '서버 응답 장애').sort(), ['서버 알림 0', '서버 알림 1', '서버 알림 2', '서버 알림 3']);
        assert.equal(w.state().phase, 'alerted'); assert.equal(w.last().srv, 1); assert.equal(w.notices().find((n) => n.ask).srv, undefined);
    });
    await test('[W13] ★서버 알림이 스무 건 넘게 몰려와도 감시자 자신의 알림(경고)은 줄에서 밀려나지 않는다 — 따로 센다 · 휴대폰에는 감시자 알림이 먼저 담기고 못 든 건수를 한 건으로 알린다', async () => {
        const w = world(); await w.subscribe(); await w.fetchNotices();                                      // 「알림 연결 완료」는 가져갔다
        assert.deepEqual(await w.pusher.forward('열쇠 받아 두기', ''), { ok: true, devices: 1 }); await w.fetchNotices();
        await w.ticks(3, 'down'); assert.equal(w.state().phase, 'alerted');                                  // 「서버 응답 장애」(허가를 묻는 경고)
        await w.ticks(3, 'ok'); const mine = ['서버 응답 장애', '서버 응답 정상', '일 정리'];                 // 돌아왔다 — 허가를 묻지 않는 감시자 알림 둘이 더 생긴다
        assert.deepEqual(w.notices().slice(2).map((n) => n.title), mine);
        for (let i = 0; i < 25; i++) assert.deepEqual(await w.pusher.forward('수집 실패 ' + i, ''), { ok: true, devices: 1 });
        const list = w.notices();
        assert.equal(list.filter((n) => n.srv).length, 20); assert.deepEqual(list.filter((n) => !n.srv).map((n) => n.title), ['알림 연결 완료', ...mine]);   // 서버 알림은 새것 20건 · 감시자 알림은 그대로
        const items = await w.fetchNotices();
        // 2026-12-16 고른 기능 다-1: 같은 자리는 가장 새것 한 장만 뜬다 — 감시자 알림 셋은 모두 경고 자리(alert)라 마지막 「일 정리」 하나.
        // 서버 알림은 자리가 없어(알림마다 한 장 — 1단계 별도 검토 M3) 남는 네 자리에 새것부터 들고, 못 띄운 16건은 「더 있습니다」 한 건.
        // 풀린 경고(허가를 묻는 것)는 다시 띄우지 않는다 · 「일 정리」는 조용한 알림이지만 같은 자리의 앞선 경고를 휴대폰이 못 받았으므로 울린다(같은 검토 M2)
        assert.deepEqual(items.map((n) => n.title), ['일 정리', '수집 실패 21', '수집 실패 22', '수집 실패 23', '수집 실패 24', '알림 16건이 더 있습니다']);
        assert.equal(items[0].ask, false); assert.equal(items[0].slot, 'alert'); assert.equal(items[0].quiet, 0); assert.equal(items[5].open, '/#brief');
        const again = await w.fetchNotices(); assert.deepEqual(again.map((n) => [n.title, n.quiet]), [['수집 실패 24', 1]]);   // 다 가져간 뒤에는 마지막 것만, 소리 없이(같은 알림이 두 번 울리지 않게 — 같은 검토 M4) — 「더 있습니다」는 다시 뜨지 않는다
        // 감시자 화면의 「최근 보낸 알림」에 서버가 부탁한 것인지 표시가 붙는다
        const sent = (await w.api('/api/report')).sent; assert.equal(sent.length, 24); assert.deepEqual([sent[0].title, sent[0].srv, sent[23].title, sent[23].srv], ['수집 실패 24', true, '알림 연결 완료', false]);
        // 문의 하나가 서버 알림 5건에 밀리는 경우: 문의는 못 뜨지만 「더 있습니다」로 알 수 있다(알려진 한계)
        const q = world(); await q.subscribe(); await q.fetchNotices(); await q.pusher.forward('💬 관리자와 대화', '문의');
        for (let i = 0; i < 5; i++) await q.pusher.forward('수집 실패 ' + i, '');
        assert.deepEqual((await q.fetchNotices()).map((n) => n.title), ['수집 실패 0', '수집 실패 1', '수집 실패 2', '수집 실패 3', '수집 실패 4', '알림 1건이 더 있습니다']);
    });
    await test('[W14] 관리자 앱에 등록된 휴대폰이 없으면: 넘기기는 성공이고 서버에 「닿은 휴대폰 0대」(devices:0)를 돌려준다 · 감시자의 기록과 「최근 보낸 알림」에 「받은 휴대폰 없음」이 남는다(조용히 사라지지 않는다)', async () => {
        const w = world(); assert.deepEqual(await w.pusher.forward('💬 관리자와 대화', '문의'), { ok: true, devices: 0 });
        assert.equal(w.last().miss, true); assert.match(w.state().log.map((e) => e.text).join('\n'), /알림 「💬 관리자와 대화」을 받은 휴대폰이 없음 \(등록 0대\)/);
        assert.deepEqual((await w.api('/api/report')).sent[0], { at: '12/15 13:00', title: '💬 관리자와 대화', body: '문의', miss: true, srv: true, only: false, quiet: false, slot: '' });
    });
    await test('[W14c] ★서버의 「한 번만 알림」(admin_push.sendAdminPushReached — 진짜 서버 코드)이 감시자의 답(진짜 감시자 코드)을 바르게 읽는다 — 휴대폰 0대 = 못 갔다 · 1대 = 닿았다 · 「목록에만」(devices 칸 없음) = 닿았다(일부러 안 띄운 것이라 다시 넘기지 않는다) · 푸시 회사가 거절 = 못 갔다', async () => {
        const reached = (w, title, data) => quiet(() => { WP.forward = (...a) => w.pusher.forward(...a); return AP.sendAdminPushReached(title, '본문', data); });
        fb.mode = 'none';                                                                                    // 평소 앱(Firebase)으로는 한 대도 못 간다 — 그래야 관리자 앱의 답을 기다린다
        try {
            const w = world();
            assert.deepEqual(await reached(w, '💬 관리자와 대화', { type: 'admin_chat' }), { sent: 0, failed: 0, app: false, delivered: false, appWhy: '관리자 앱에 알림 받는 휴대폰 0대' });   // 등록한 휴대폰이 없다
            await w.subscribe();
            assert.deepEqual(await reached(w, '💬 관리자와 대화', { type: 'admin_chat' }), { sent: 0, failed: 0, app: true, delivered: true }); assert.equal(w.pushes.length, 1);
            // 설정에서 「문의」를 목록에만으로 — 감시자는 휴대폰을 깨우지 않고 devices 칸 없이 답한다. 서버는 그것을 「닿았다」로 본다(못 갔다고 보면 같은 문의마다 다시 넘긴다)
            await w.api('/api/prefs', { mute: { kind: 'ask', on: true } }); w.pushes.length = 0;
            assert.deepEqual(await reached(w, '💬 관리자와 대화', { type: 'admin_chat' }), { sent: 0, failed: 0, app: true, delivered: true }); assert.equal(w.pushes.length, 0); assert.equal(w.last().only, 1);
            // 급한 특보 쪽(urgent)은 목록에만이어도 울린다 — 휴대폰에 닿았으면 닿았다
            await w.api('/api/prefs', { mute: { kind: 'warn', on: true } });
            assert.deepEqual(await reached(w, '특보 수집 실패', { kind: 'collect_fail', item: 'warnings' }), { sent: 0, failed: 0, app: true, delivered: true }); assert.equal(w.pushes.length, 1);
            // 등록은 있는데 푸시 회사가 받지 않았다(500) — 닿은 휴대폰 0대 = 못 갔다
            w.pushStatus = 500; await w.api('/api/prefs', { mute: { kind: 'ask', on: false } });
            assert.deepEqual(await reached(w, '💬 관리자와 대화', { type: 'admin_chat' }), { sent: 0, failed: 0, app: false, delivered: false, appWhy: '관리자 앱에 알림 받는 휴대폰 0대' });
        } finally { fb.mode = 'ok'; WP.forward = realForward; }
    });
    await test('[W14b] ★휴대폰이 못 받는 동안 서버 알림이 몰려와도 기록에는 첫 줄만 남는다 — 앞서 적힌 줄(등급을 올리고 내린 기록)이 밀려나지 않는다 · 감시자 자신의 알림은 건마다 남는다 · 다시 받은 뒤에 또 못 받으면 다시 한 줄', async () => {
        const w = world(), count = () => w.state().log.filter((e) => /받은 휴대폰이 없음/.test(e.text) && !/감시 정상/.test(e.text)).length;   // 서버 알림의 줄만 센다
        for (let i = 0; i < 210; i++) await quiet(() => w.pusher.forward('서버 알림 ' + i, ''));
        assert.equal(count(), 1); assert.equal(w.notices().filter((n) => n.miss).length, 20);              // 기록은 한 줄 · 건마다의 표시는 그대로
        const s = w.state(); await quiet(() => w.core.notify(s, { title: '감시 정상', body: '' }, w.now)); await quiet(() => w.core.notify(s, { title: '감시 정상', body: '' }, w.now));
        assert.equal(s.log.filter((e) => /「감시 정상」을 받은 휴대폰이 없음/.test(e.text)).length, 2);       // 감시자 자신의 알림은 건마다
        await w.subscribe(); await w.pusher.forward('받음', ''); assert.equal(count(), 1);
        w.pushStatus = 500; await quiet(() => w.pusher.forward('또 못 받음 1', '')); await quiet(() => w.pusher.forward('또 못 받음 2', '')); assert.equal(count(), 2);
    });
    await test('[W15] 알림 줄이 다 차도(감시자 알림 20건 + 서버 알림 20건, 글자마다 가장 길게) 저장 칸 하나가 넉넉히 작다', async () => {
        const w = world(); await w.subscribe(); const s = w.state();
        for (let i = 0; i < 25; i++) await w.core.notify(s, { title: '가'.repeat(40), body: '가'.repeat(300) }, w.now);
        for (let i = 0; i < 25; i++) assert.deepEqual(await w.pusher.forward('가'.repeat(80), '가'.repeat(300), { screen: 'alert.error-list.review' }), { ok: true, devices: 1 });
        const list = w.notices(); assert.equal(list.length, 40); assert.equal(Buffer.byteLength(JSON.stringify(list)) < 60000, true, String(Buffer.byteLength(JSON.stringify(list))));   // 2026-12-15 잰 값은 보고서에
        console.log('   (알림 줄 40건이 다 찼을 때 ' + Buffer.byteLength(JSON.stringify(list)) + '바이트)');
    });

    // ───────────────────────── 조용한 실패가 보인다 ─────────────────────────
    await test('[S7b] 감시자가 서버 알림을 받으면 감시 화면 자료(/api/state 의 got)에 바로 보인다 — 10분 받아 오기를 기다리지 않는다 · 받은 휴대폰이 없었으면 그렇게 적힌다', async () => {
        const w = world(); assert.equal((await w.api('/api/state')).got, '감시자가 받은 서버 알림이 아직 없습니다');
        await quiet(() => w.pusher.forward('💬 관리자와 대화', '문의'));                                       // 등록한 휴대폰이 없다
        assert.equal((await w.api('/api/state')).got, '감시자가 마지막으로 받은 서버 알림 12/15 13:00 「💬 관리자와 대화」 — ⚠받은 휴대폰이 없습니다(설정에서 [이 휴대폰에서 알림 켜기])');
        await w.subscribe(); w.now += MIN; await w.pusher.forward('💬 관리자와 대화', '문의 2');
        assert.equal((await w.api('/api/state')).got, '감시자가 마지막으로 받은 서버 알림 12/15 13:01 「💬 관리자와 대화」 — 휴대폰에 신호를 보냄');
    });

    await test('[S8] ★넘기기가 실패하면 감시 화면 자료(/api/state 의 relay)에 보인다 — 서버가 10분마다 알려 준다 · 그 뒤에 성공할 때까지 「실패」로 남는다(서버가 다시 떠서 세던 값이 0 이 돼도)', async () => {
        const w = world(); await w.subscribe(); assert.equal((await w.api('/api/state')).relay, null);       // 아직 받아 온 적 없음
        await w.pusher.forward('1', ''); w.now += MIN; await w.pusher.forward('2', '');
        w.way = 500; w.now += MIN; await quiet(() => w.pusher.forward('💬 관리자와 대화', '문의')); w.way = 'ok';
        w.now = T0 + 10 * MIN; await w.core.tick();                                                         // 13:10 — 감시자가 요약을 받아 온다
        let r = (await w.api('/api/state')).relay;
        assert.deepEqual(r, { ok: false, text: '⚠마지막 넘기기 실패 12/15 13:02 「💬 관리자와 대화」 — 감시자 응답 500 · 서버가 뜬 뒤 성공 2번 · 실패 1번 (12/15 13:10 에 받은 값)' });
        w.boot(); w.now = T0 + 20 * MIN; await w.core.tick(); r = (await w.api('/api/state')).relay;         // 서버가 다시 떴다 — 세던 값은 0
        assert.deepEqual(r, { ok: false, text: '⚠마지막 넘기기 실패 12/15 13:02 「💬 관리자와 대화」 — 감시자 응답 500 · 서버가 뜬 뒤 성공 0번 · 실패 0번 (12/15 13:20 에 받은 값)' });
        w.now += MIN; await w.pusher.forward('3', ''); w.now = T0 + 30 * MIN; await w.core.tick(); r = (await w.api('/api/state')).relay;
        assert.deepEqual(r, { ok: true, text: '마지막으로 넘긴 때 12/15 13:21 · 서버가 뜬 뒤 성공 1번 · 실패 0번 (12/15 13:30 에 받은 값)' });
        // 넘긴 적이 없는 서버 · 열쇠를 파일에 못 남긴 서버 · 성공 뒤에 남아 있는 앞의 실패 · 이 칸이 없는 옛 서버
        const srv = T.emptySrv(); T.absorb(srv, { relay: { on: true, key: '', ok: 0, fail: 0, lastOk: 0, lastFail: null } }, T0);
        assert.deepEqual(T.relayView(srv), { ok: true, text: '서버가 뜬 뒤 넘긴 알림이 아직 없습니다 · 서버가 뜬 뒤 성공 0번 · 실패 0번 (12/15 13:00 에 받은 값)' });
        T.absorb(srv, { relay: { key: 'memory', ok: 5, fail: 1, lastOk: T0 + MIN, lastFail: { at: T0, why: 'x'.repeat(500), title: 'y'.repeat(500) } } }, T0 + 2 * MIN);
        assert.match(T.relayView(srv).text, /^마지막으로 넘긴 때 12\/15 13:01 · 그 앞의 실패 12\/15 13:00 — x{120} · 서버가 뜬 뒤 성공 5번 · 실패 1번 · ⚠서버가 서명 열쇠를 파일에 남기지 못했습니다/); assert.equal(srv.relay.lastFail.title.length, 60);
        const kept = structuredClone(srv.relay); T.absorb(srv, { req: 1, slow: 0 }, T0 + 3 * MIN); assert.deepEqual(srv.relay, kept);   // 옛 서버(칸 없음)면 갖고 있던 값을 건드리지 않는다
        T.absorb(srv, { relay: 'nonsense' }, T0 + 4 * MIN); assert.deepEqual(srv.relay, kept); assert.equal(T.relayView(T.emptySrv()), null);
    });
    await test('[S8] 넘기기 상태는 판단(경고·전환)에 쓰이지 않는다 — 계속 실패해도 감시자의 단계는 그대로다', async () => {
        const w = world({ way: 500 }); for (let i = 0; i < 5; i++) await quiet(() => w.pusher.forward('t', ''));
        await w.ticks(25, 'ok'); assert.equal(w.map.get('srv').relay.fail, 5); assert.equal(w.state().phase, 'normal'); assert.equal(w.notices().length, 0);
    });

    fs.existsSync = origExists; fs.readFileSync = origRead; WP.forward = realForward; clearInterval(keepAlive);
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
