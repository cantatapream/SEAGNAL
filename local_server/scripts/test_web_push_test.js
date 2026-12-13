/**
 * test_web_push_test.js — 「웹 푸시 관리자 시험」 검증
 * 실행: node local_server/scripts/test_web_push_test.js
 *
 * 사용자 확정(2026-12-06): 「모바일 웹 관리자 권한으로 접속한 자에게만 설정에서 웹 푸시 구독이 나오도록 … 테스트를 위해서」.
 * ★가장 먼저 보는 것 — ①일반 사용자에게 카드가 보이는 길이 없는가 ②시험 푸시가 실제 구독자에게 나가는 길이 없는가.
 * [1] 구독 정보 확인  [2] 명단 넣기·보기·지우기  [3] 발송(한 대·전체·끊김·예약)  [4] 「받음」 기록
 * [5] 서버 창구 — 관리자 확인·오류  [6] 화면 — 이름표·결과 문구·카드 노출 조건  [7] 서비스워커 — 받음 알림·아이콘  [8] 연결(첫 화면·설정 창)
 * [9] 독립 검토가 재현한 것 — 예약 대기 중 상태 변화(지움·새 발송·다시 등록) · 깨진 줄 · 결과 문구(기록 없음·실패인데 받음) · 이름표 · 열쇠 만료 · 버튼 잠금 · 해지 실패
 * [10] 진단 — 권한 세 가지 읽기·바로 알림 띄워 보기·사라진 구독(2026-12-07 실기기 시험)
 * 실제 푸시 서비스·네트워크·운영 자료 폴더를 쓰지 않는다(임시 폴더). 브라우저가 실제로 알림을 띄우는지는 이 검사가 보지 않는다(휴대폰으로 확인).
 * [연계] → services/web_push_test.js · routes/push.js · client/js/push/web_push.js · client/sw.js · client/index2.html
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const http = require('http');

let pass = 0, fail = 0;
function check(name, cond, extra) {
    if (cond) { pass++; console.log(`  ✅ ${name}`); }
    else { fail++; console.log(`  ❌ ${name} ${extra === undefined ? '' : JSON.stringify(extra).slice(0, 500)}`); }
}

// 운영 자료 폴더 대신 임시 폴더를 쓴다 — config 를 읽는 모든 모듈(routes/push.js 포함)이 이 폴더를 본다.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-'));
const realConfig = require('../config/server_config');
const stub = (rel, exports) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
stub('../config/server_config', Object.assign({}, realConfig, {
    DATA_DIR: TMP,
    FILES: Object.assign({}, realConfig.FILES, { SUBSCRIPTIONS: path.join(TMP, 'subscriptions.json') }),
}));

const W = require('../services/web_push_test');
const FILE = path.join(TMP, 'devices.json');
const SUB = (n) => ({ endpoint: `https://push.example.test/send/${n}`, keys: { p256dh: 'P' + n, auth: 'A' + n } });

(async () => {
    console.log('[1] 구독 정보 확인');
    check('정상 구독 → 통과(주소·열쇠만 남긴다)', (() => { const v = W.validateSubscription(Object.assign({ expirationTime: null, extra: 1 }, SUB(1))); return v.ok && Object.keys(v.subscription).join() === 'endpoint,keys' && v.subscription.keys.auth === 'A1'; })());
    check('주소 없음 → 거절', W.validateSubscription({ keys: SUB(1).keys }).ok === false);
    check('http 주소 → 거절(https 만)', W.validateSubscription({ endpoint: 'http://push.example.test/x', keys: SUB(1).keys }).ok === false);
    check('주소 꼴이 아님 → 거절', W.validateSubscription({ endpoint: 'not a url', keys: SUB(1).keys }).ok === false);
    check('주소가 배열·객체 → 거절', !W.validateSubscription({ endpoint: ['https://a.test'], keys: SUB(1).keys }).ok && !W.validateSubscription({ endpoint: { a: 1 }, keys: SUB(1).keys }).ok);
    check('열쇠 없음 → 거절', !W.validateSubscription({ endpoint: SUB(1).endpoint }).ok && !W.validateSubscription({ endpoint: SUB(1).endpoint, keys: { p256dh: 'x' } }).ok);
    check('본문이 통째로 없어도 죽지 않고 거절', W.validateSubscription(undefined).ok === false && W.validateSubscription(null).ok === false);
    check('지연 0·10·60 통과 / 61·-1·1.5·"1e1"·true 거절', W.parseDelay(0) === 0 && W.parseDelay(10) === 10 && W.parseDelay('60') === 60 && W.parseDelay(undefined) === 0
        && [61, -1, 1.5, '1e1', true, [5], NaN].every((d) => W.parseDelay(d) === null));

    console.log('\n[2] 명단 넣기 · 보기 · 지우기');
    const r1 = W.register({ subscription: SUB(1), label: '삼성 인터넷(안드로이드)', ua: 'UA-1' }, { file: FILE, now: 1000 });
    const r2 = W.register({ subscription: SUB(2), label: '크롬(안드로이드)', ua: 'UA-2' }, { file: FILE, now: 2000 });
    check('두 대 등록 → id 가 서로 다르다', r1.ok && r2.ok && r1.id !== r2.id && r1.already === false, [r1, r2]);
    const again = W.register({ subscription: SUB(1), label: '삼성 인터넷(안드로이드) · 홈 화면 아이콘', ua: 'UA-1b' }, { file: FILE, now: 3000 });
    check('같은 주소를 다시 등록 → 줄이 늘지 않고 id·등록 시각은 그대로, 이름표만 바뀐다', again.already === true && again.id === r1.id && W.readDevices(FILE).length === 2
        && W.readDevices(FILE)[0].registeredAt === 1000 && /홈 화면/.test(W.readDevices(FILE)[0].label));
    check('잘못된 구독은 명단에 안 들어간다', W.register({ subscription: { endpoint: 'http://x' } }, { file: FILE }).ok === false && W.readDevices(FILE).length === 2);
    check('이름표가 없으면 「알 수 없는 브라우저」, 너무 길면 자른다', (() => {
        const f = path.join(TMP, 'label.json');
        W.register({ subscription: SUB(7) }, { file: f }); W.register({ subscription: SUB(8), label: 'x'.repeat(500), ua: 'y'.repeat(5000) }, { file: f });
        const l = W.readDevices(f); return l[0].label === '알 수 없는 브라우저' && l[1].label.length === 60 && l[1].ua.length === 300;
    })());
    const shown = W.list({ file: FILE, thisEndpoint: SUB(2).endpoint });
    check('화면용 명단에는 열쇠·주소 전체가 없다(푸시 서비스 이름만)', shown.length === 2 && !JSON.stringify(shown).includes('P1') && !JSON.stringify(shown).includes('/send/1') && shown[0].pushHost === 'push.example.test', shown);
    check('지금 화면을 연 브라우저 줄에만 isThis', shown[0].isThis === false && shown[1].isThis === true);
    check('대상을 안 주면 아무것도 지우지 않는다', W.unregister({}, { file: FILE }).removed === 0 && W.unregister(undefined, { file: FILE }).removed === 0
        && W.unregister({ id: { $ne: null } }, { file: FILE }).removed === 0 && W.readDevices(FILE).length === 2);
    check('명단 파일이 깨져 있어도 죽지 않는다(빈 명단)', (() => { const f = path.join(TMP, 'broken.json'); fs.writeFileSync(f, '{깨짐'); return W.readDevices(f).length === 0 && W.list({ file: f }).length === 0; })());

    console.log('\n[3] 발송 — 한 대 · 전체 · 끊김 · 예약');
    let sent = [];
    let behave = () => ({ ok: true });
    const sendWeb = async (subscription, payload, ctx) => { sent.push({ subscription, payload: JSON.parse(payload), ctx }); return behave(subscription); };
    let clock = 10000;
    const now = () => clock;
    const quiet = () => { };

    let out = await W.send({ id: r2.id }, 0, { sendWeb, file: FILE, now, log: quiet });
    check('id 한 대 → 그 기기에만 한 통', out.ok && out.scheduled === false && sent.length === 1 && sent[0].subscription.endpoint === SUB(2).endpoint && out.results.length === 1 && out.results[0].ok === true, out);
    check('푸시 내용 = 제목·본문·주소 + 24자 번호(ackId)', sent[0].payload.title === '🔔 웹 푸시 시험' && /크롬\(안드로이드\) · \d\d:\d\d:\d\d 발송/.test(sent[0].payload.body)
        && sent[0].payload.url === 'https://seagnal-server.fly.dev/?tab=weather-alert-section&popup=true' && /^[a-f0-9]{24}$/.test(sent[0].payload.ackId), sent[0].payload);
    let d2 = W.readDevices(FILE).find((d) => d.id === r2.id);
    check('마지막 발송이 적힌다(보냄·성공·아직 받음 없음)', d2.lastSend && d2.lastSend.ok === true && d2.lastSend.sentAt === 10000 && d2.lastSend.ackAt === null && d2.lastSend.ackId === sent[0].payload.ackId, d2.lastSend);
    check('다른 기기의 마지막 발송은 그대로 비어 있다', W.readDevices(FILE).find((d) => d.id === r1.id).lastSend === null);

    sent = [];
    out = await W.send({ endpoint: SUB(1).endpoint }, 0, { sendWeb, file: FILE, now, log: quiet });
    check('주소 한 대 → 그 기기에만', out.ok && sent.length === 1 && sent[0].subscription.endpoint === SUB(1).endpoint);

    sent = [];
    out = await W.send({ all: true }, 0, { sendWeb, file: FILE, now, log: quiet });
    check('전체 → 시험 명단 두 대 모두, 번호는 기기마다 다르다', out.ok && sent.length === 2 && sent[0].payload.ackId !== sent[1].payload.ackId, out);

    sent = [];
    for (const t of [{}, undefined, { id: 'no-such' }, { endpoint: 'https://push.example.test/send/999' }, { all: 'true' }, { all: 1 }, { id: ['x'] }]) {
        out = await W.send(t, 0, { sendWeb, file: FILE, now, log: quiet });
        check(`대상 ${JSON.stringify(t)} → 아무에게도 안 보낸다`, out.ok === false && sent.length === 0, out);
    }

    behave = (s) => (s.endpoint === SUB(1).endpoint ? { ok: false, dead: true, code: 410 } : { ok: false, dead: false, code: 403 });
    out = await W.send({ all: true }, 0, { sendWeb, file: FILE, now, log: quiet });
    const byId = Object.fromEntries(out.results.map((r) => [r.id, r]));
    check('끊긴 주소(410)·거절(403) → 결과에 그대로', byId[r1.id].ok === false && byId[r1.id].dead === true && byId[r1.id].code === 410 && byId[r2.id].code === 403 && byId[r2.id].dead === false, out.results);
    check('★끊긴 기기를 명단에서 지우지 않는다(어느 경로가 끊겼는지 보여야 한다)', W.readDevices(FILE).length === 2 && W.readDevices(FILE).find((d) => d.id === r1.id).lastSend.dead === true);
    W.register({ subscription: SUB(1), label: '삼성 인터넷(안드로이드)' }, { file: FILE, now: 4000 });
    check('다시 구독(등록)해도 마지막 발송 기록은 남는다', W.readDevices(FILE).find((d) => d.id === r1.id).lastSend.dead === true);

    behave = () => { throw new Error('boom'); };
    out = await W.send({ id: r2.id }, 0, { sendWeb, file: FILE, now, log: quiet });
    check('보내는 함수가 던져도 죽지 않고 실패로 적는다', out.ok === true && out.results[0].ok === false && W.readDevices(FILE).find((d) => d.id === r2.id).lastSend.ok === false, out);

    // 예약
    behave = () => ({ ok: true });
    sent = [];
    const timers = [];
    const setTimer = (fn, ms) => timers.push({ fn, ms });
    out = await W.send({ id: r2.id }, 30, { sendWeb, file: FILE, now, setTimer, log: quiet });
    check('지연 30초 → 예약만 하고 바로 돌아온다(아직 안 보냄)', out.ok && out.scheduled === true && out.delaySec === 30 && out.count === 1 && sent.length === 0 && timers.length === 1 && timers[0].ms === 30000, out);
    d2 = W.readDevices(FILE).find((d) => d.id === r2.id);
    check('예약 중에는 「예약」으로 적힌다(결과 없음)', d2.lastSend.scheduled === true && d2.lastSend.ok === null && d2.lastSend.delaySec === 30, d2.lastSend);
    clock = 40000;
    timers[0].fn();
    await new Promise((r) => setImmediate(r));
    d2 = W.readDevices(FILE).find((d) => d.id === r2.id);
    check('타이머가 울리면 한 통 나가고 결과가 적힌다', sent.length === 1 && d2.lastSend.ok === true && d2.lastSend.sentAt === 40000 && d2.lastSend.scheduled === false, d2.lastSend);

    // 예약해 둔 사이에 새로 보냈다 — 옛 예약의 결과가 새 발송 기록을 덮지 않는다
    sent = []; timers.length = 0;
    await W.send({ id: r2.id }, 60, { sendWeb, file: FILE, now, setTimer, log: quiet });
    await W.send({ id: r2.id }, 0, { sendWeb, file: FILE, now, log: quiet });
    const newerAck = W.readDevices(FILE).find((d) => d.id === r2.id).lastSend.ackId;
    behave = () => ({ ok: false, code: 500 });
    timers[0].fn();
    await new Promise((r) => setImmediate(r));
    d2 = W.readDevices(FILE).find((d) => d.id === r2.id);
    check('옛 예약이 뒤늦게 실패해도 새 발송 기록(성공)은 그대로', d2.lastSend.ackId === newerAck && d2.lastSend.ok === true, d2.lastSend);
    behave = () => ({ ok: true });

    // 예약해 둔 사이에 명단에서 지웠다
    timers.length = 0;
    const r3 = W.register({ subscription: SUB(3), label: '다음 앱(안드로이드)' }, { file: FILE });
    await W.send({ id: r3.id }, 10, { sendWeb, file: FILE, now, setTimer, log: quiet });
    W.unregister({ id: r3.id }, { file: FILE });
    timers[0].fn();
    await new Promise((r) => setImmediate(r));
    check('예약 뒤 지운 기기 — 죽지 않고, 지운 줄이 되살아나지 않는다', W.readDevices(FILE).length === 2);

    console.log('\n[4] 「받음」 기록');
    sent = [];
    clock = 50000;
    await W.send({ id: r2.id }, 0, { sendWeb, file: FILE, now, log: quiet });
    const ackId = sent[0].payload.ackId;
    check('모르는 번호·꼴이 다른 번호 → 아무것도 안 적는다', W.ack('f'.repeat(24), { file: FILE }) === false && W.ack('짧다', { file: FILE }) === false
        && W.ack(undefined, { file: FILE }) === false && W.ack({ $ne: null }, { file: FILE }) === false && W.ack(ackId.toUpperCase(), { file: FILE }) === false
        && W.readDevices(FILE).find((d) => d.id === r2.id).lastSend.ackAt === null);
    check('맞는 번호 → 그 기기의 받은 시각이 적힌다', W.ack(ackId, { file: FILE, now: 51000 }) === true && W.readDevices(FILE).find((d) => d.id === r2.id).lastSend.ackAt === 51000);
    check('같은 번호가 또 와도 처음 시각을 지킨다', W.ack(ackId, { file: FILE, now: 99000 }) === true && W.readDevices(FILE).find((d) => d.id === r2.id).lastSend.ackAt === 51000);
    await W.send({ id: r2.id }, 0, { sendWeb, file: FILE, now, log: quiet });
    check('새로 보낸 뒤에는 옛 번호가 안 통한다(마지막 발송 한 건만)', W.ack(ackId, { file: FILE }) === false && W.readDevices(FILE).find((d) => d.id === r2.id).lastSend.ackAt === null);

    console.log('\n[5] 서버 창구 — 관리자 확인 · 오류');
    stub('../services/admin_auth', {
        verifyToken: (t) => t === 'GOOD',
        requireAdminToken: (req, res, next) => (req.get('X-Admin-Token') === 'GOOD' ? next() : res.status(401).json({ error: 'auth' })),
    });
    const webSent = [];
    let webFail = null;
    stub('web-push', {
        setVapidDetails: () => { },
        sendNotification: async (subscription, payload) => { if (webFail) { const e = new Error('x'); e.statusCode = webFail; throw e; } webSent.push({ subscription, payload: JSON.parse(payload) }); },
    });
    process.env.VAPID_PUBLIC_KEY = 'test-public'; process.env.VAPID_PRIVATE_KEY = 'test-private';
    const realLog = console.log, realErr = console.error, realWarn = console.warn;
    const mute = () => { console.log = console.error = console.warn = () => { }; };
    const unmute = () => { console.log = realLog; console.error = realErr; console.warn = realWarn; };
    mute();
    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use(require('../routes/push'));
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const call = async (method, url, body, token) => {
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['X-Admin-Token'] = token;
        const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
        let j = null; try { j = await res.json(); } catch (_) { /* JSON 아님 */ }
        return { status: res.status, body: j };
    };
    const A = '/api/admin/web-push-test';
    const noAuth = [
        await call('GET', A + '/devices'), await call('POST', A + '/register', { subscription: SUB(5) }),
        await call('POST', A + '/unregister', { endpoint: SUB(5).endpoint }), await call('POST', A + '/send', { all: true }),
        await call('GET', A + '/devices', undefined, 'BAD'), await call('POST', A + '/send', { all: true }, 'BAD'),
    ];
    unmute();
    check('★관리자 열쇠가 없거나 틀리면 네 창구 모두 401', noAuth.every((r) => r.status === 401), noAuth.map((r) => r.status));
    check('열쇠 없이 부른 것으로는 명단 파일이 생기지 않는다', !fs.existsSync(W.FILE));
    mute();
    const reg = await call('POST', A + '/register', { subscription: SUB(5), label: '크롬(안드로이드)', ua: 'UA-5' }, 'GOOD');
    const badReg = await call('POST', A + '/register', { subscription: { endpoint: 'http://x' } }, 'GOOD');
    const listed = await call('GET', A + '/devices?endpoint=' + encodeURIComponent(SUB(5).endpoint), undefined, 'GOOD');
    unmute();
    check('관리자 열쇠가 맞으면 등록된다 / 잘못된 구독은 400', reg.status === 200 && reg.body.ok && badReg.status === 400 && badReg.body.ok === false, [reg, badReg]);
    check('명단 조회 — 한 대, 이 브라우저 표시, 서버 열쇠 준비됨, 서버 시각', listed.status === 200 && listed.body.ok && listed.body.vapidReady === true && typeof listed.body.serverNow === 'number' && listed.body.devices.length === 1 && listed.body.devices[0].isThis === true, listed.body);
    mute();
    const badDelay = await call('POST', A + '/send', { all: true, delaySec: 61 }, 'GOOD');
    const noTarget = await call('POST', A + '/send', { id: 'no-such' }, 'GOOD');
    const sendOk = await call('POST', A + '/send', { endpoint: SUB(5).endpoint }, 'GOOD');
    unmute();
    check('지연 61초 → 400 · 대상 없음 → 404 (둘 다 안 보냄)', badDelay.status === 400 && noTarget.status === 404 && webSent.length === 1, [badDelay.status, noTarget.status, webSent.length]);
    check('발송 → 실제 웹 발송 함수로 그 주소 한 곳에만', sendOk.status === 200 && sendOk.body.results[0].ok === true && webSent[0].subscription.endpoint === SUB(5).endpoint && /^[a-f0-9]{24}$/.test(webSent[0].payload.ackId), sendOk.body);
    mute();
    const ackBad = await call('POST', '/api/web-push-test/ack', { ackId: 'f'.repeat(24) });
    const ackGood = await call('POST', '/api/web-push-test/ack', { ackId: webSent[0].payload.ackId });
    const ackNone = await call('POST', '/api/web-push-test/ack', {});
    const afterAck = await call('GET', A + '/devices', undefined, 'GOOD');
    unmute();
    check('받음 창구는 로그인 없이 받고, 번호가 맞든 틀리든 같은 답을 한다', ackBad.status === 200 && ackGood.status === 200 && ackNone.status === 200
        && JSON.stringify(ackBad.body) === JSON.stringify(ackGood.body), [ackBad, ackGood]);
    check('맞는 번호만 「받음」으로 적힌다', typeof afterAck.body.devices[0].lastSend.ackAt === 'number');
    mute();
    webFail = 410;
    const sendDead = await call('POST', A + '/send', { all: true }, 'GOOD');
    webFail = null;
    const afterDead = await call('GET', A + '/devices', undefined, 'GOOD');
    const unreg = await call('POST', A + '/unregister', { id: reg.body.id }, 'GOOD');
    const afterUnreg = await call('GET', A + '/devices', undefined, 'GOOD');
    unmute();
    check('푸시 서비스가 410 → 끊김으로 답하고 줄은 남는다', sendDead.status === 200 && sendDead.body.results[0].dead === true && sendDead.body.results[0].code === 410 && afterDead.body.devices.length === 1, sendDead.body);
    check('해지 → 명단에서 빠진다', unreg.status === 200 && unreg.body.removed === 1 && afterUnreg.body.devices.length === 0);
    check('★이 모든 동안 실제 구독자 명단(subscriptions.json)은 생기지도 바뀌지도 않았다', !fs.existsSync(path.join(TMP, 'subscriptions.json')));
    const svcSrc = fs.readFileSync(path.join(__dirname, '..', 'services', 'web_push_test.js'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    check('★서비스 코드가 실제 구독자 명단을 읽는 이름을 쓰지 않는다', !/subscriptions|SUBSCRIPTIONS|SUBS_FILE|subscriber_audit/.test(svcSrc));
    await new Promise((r) => server.close(r));

    console.log('\n[6] 화면 — 이름표 · 결과 문구 · 카드 노출 조건');
    const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
    global.localStorage = store(); global.sessionStorage = store();
    const box = { hidden: true, innerHTML: '', querySelectorAll: () => [] };
    global.document = { getElementById: (id) => (id === 'web-push-test-card' ? box : null), querySelector: () => null };
    Object.defineProperty(global, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' }, configurable: true, writable: true });
    const fetched = [];
    let devicesStatus = 200;
    global.fetch = async (url, init) => {
        fetched.push({ url, init });
        if (String(url).includes('/devices')) return { status: devicesStatus, ok: devicesStatus === 200, json: async () => (devicesStatus === 200 ? { ok: true, vapidReady: true, devices: [] } : { error: 'auth' }) };
        return { status: 200, ok: true, json: async () => ({ publicKey: 'AQID' }) };
    };
    const lastDevicesCall = () => fetched.filter((f) => String(f.url).includes('/devices')).pop();   // 공개 열쇠는 한 번만 받으므로 순서로 세지 않는다
    const UI = require('../../client/js/push/web_push.js');
    const UA = {
        samsung: 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36',
        chrome: 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
        naver: 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 NAVER(inapp; search; 2000; 12.10.3)',
        daum: 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 DaumApps/7.9.2 DaumDevice/mobile',
        iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
        iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1',
    };
    check('이름표 — 크롬·네이버 앱·다음 앱(UA 에 Chrome 이 함께 있어도 좁은 이름이 이긴다)', UI.detectPath(UA.chrome, false) === '크롬(안드로이드)'
        && UI.detectPath(UA.naver, false) === '네이버 앱(안드로이드)' && UI.detectPath(UA.daum, false) === '다음 앱(안드로이드)',
        [UA.chrome, UA.naver, UA.daum].map((u) => UI.detectPath(u, false)));
    check('안드로이드 판별 — 크롬·삼성·앱 안 화면은 안드로이드, 아이폰·PC·빈 값은 아니다', UI.isAndroid(UA.chrome) && UI.isAndroid(UA.samsung) && UI.isAndroid(UA.naver)
        && !UI.isAndroid(UA.iphone) && !UI.isAndroid(UA.iphoneChrome) && !UI.isAndroid(global.navigator.userAgent) && !UI.isAndroid('') && !UI.isAndroid(undefined));
    check('이름표 — 아이폰 사파리·홈 화면 아이콘·아이폰 크롬', UI.detectPath(UA.iphone, false) === '사파리(아이폰)' && UI.detectPath(UA.iphone, true) === '사파리(아이폰) · 홈 화면 아이콘' && UI.detectPath(UA.iphoneChrome, false) === '크롬(아이폰)');
    check('이름표 — 모르는 UA·빈 값도 죽지 않는다', UI.detectPath('', false) === '알 수 없는 브라우저(PC)' && UI.detectPath(undefined, false) === '알 수 없는 브라우저(PC)');
    check('서버 공개 열쇠 → 바이트 묶음', Array.from(UI.urlBase64ToUint8Array('AQID')).join() === '1,2,3' && UI.urlBase64ToUint8Array('_-8').length === 2);
    const T = Date.UTC(2026, 11, 6, 3, 50, 3);   // KST 12:50:03
    check('결과 문구 — 보낸 적 없음 / 예약 / 보냄·받음 없음 / 보냄·받음', UI.describeLastSend(null) === '아직 보낸 적 없음'
        && UI.describeLastSend({ requestedAt: T, scheduled: true, delaySec: 30, ok: null }) === '12:50:03 요청 — 30초 뒤에 보냅니다'
        && UI.describeLastSend({ sentAt: T, ok: true, ackAt: null }) === '12:50:03 보냄 → 아직 「받음」 기록 없음'
        && UI.describeLastSend({ sentAt: T, ok: true, ackAt: T + 1000 }) === '12:50:03 보냄 → 12:50:04 기기가 받음');
    check('결과 문구 — 끊김(410) / 열쇠 거절(403) / 연결 실패', /끊겼습니다\(410\)/.test(UI.describeLastSend({ sentAt: T, ok: false, code: 410, dead: true }))
        && /서버 열쇠를 거절했습니다\(403\)/.test(UI.describeLastSend({ sentAt: T, ok: false, code: 403 })) && /보내지 못했습니다\(응답 코드 없음/.test(UI.describeLastSend({ sentAt: T, ok: false, code: null })));
    check('화면에 넣을 글자의 꺾쇠를 바꾼다', UI.esc('<img src=x onerror="a">') === '&lt;img src=x onerror=&quot;a&quot;&gt;');

    await UI.initSettingsCard();
    check('★관리자 열쇠가 없으면 — 서버에 묻지도 않고 카드는 숨김', box.hidden === true && box.innerHTML === '' && fetched.length === 0, fetched.map((f) => f.url));
    global.localStorage.setItem('seagnal_admin_token', 'EXPIRED');
    devicesStatus = 401;
    await UI.initSettingsCard();
    check('★열쇠가 있어도 서버가 401 이면 숨김(만료된 열쇠)', box.hidden === true && box.innerHTML === '' && fetched.length === 1);
    devicesStatus = 500;
    await UI.initSettingsCard();
    check('서버 오류면 숨김(모르면 안 보인다)', box.hidden === true && box.innerHTML === '');
    devicesStatus = 200;
    global.Capacitor = { isNativePlatform: () => true };
    const before = fetched.length;
    await UI.initSettingsCard();
    check('★앱(안드로이드 패키지) 안에서는 관리자여도 숨김 — 서버에 묻지도 않는다', box.hidden === true && fetched.length === before);
    delete global.Capacitor;
    await UI.initSettingsCard();
    check('관리자 + 브라우저 → 카드가 보인다(관리자 열쇠를 실어 물었다)', box.hidden === false && /웹 푸시 구독 \(관리자 시험\)/.test(box.innerHTML)
        && lastDevicesCall().init.headers['X-Admin-Token'] === 'EXPIRED', box.innerHTML.slice(0, 200));
    check('이 환경은 푸시 기능이 없다 → 「지원하지 않음」이 보이고 시험 발송 버튼은 없다', /지원하지 않음/.test(box.innerHTML) && !/data-wpt="send"/.test(box.innerHTML));
    global.sessionStorage.setItem('seagnal_admin_token', 'SESSION'); global.localStorage.removeItem('seagnal_admin_token');
    await UI.initSettingsCard();
    check('열쇠가 sessionStorage 에만 있어도 관리자로 본다(admin.js 와 같다)', box.hidden === false && lastDevicesCall().init.headers['X-Admin-Token'] === 'SESSION');
    global.sessionStorage.removeItem('seagnal_admin_token');
    await UI.initSettingsCard();
    check('★로그아웃(열쇠 삭제) 뒤 다시 열면 카드가 사라진다', box.hidden === true && box.innerHTML === '');

    console.log('\n[7] 서비스워커 — 받음 알림 · 아이콘');
    const shownN = [], handlers = {}, swFetched = [];
    let swFetchFail = false;
    const self = {
        addEventListener: (type, fn) => { handlers[type] = fn; },
        registration: { showNotification: (title, options) => { shownN.push({ title, options }); return Promise.resolve(); } },
        location: { origin: 'https://example.invalid' },
    };
    const swFetch = (url, init) => { swFetched.push({ url, init }); return swFetchFail ? Promise.reject(new Error('offline')) : Promise.resolve({ ok: true }); };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/sw.js'), 'utf8'), { self, console: { log() { }, warn() { }, error() { } }, URL, Promise, setTimeout, clearTimeout, fetch: swFetch });
    const push = async (payload) => { const waits = []; handlers.push({ data: { json: () => payload }, waitUntil: (p) => waits.push(p) }); await Promise.all(waits); };
    await push({ title: '🚨 풍랑주의보 발표', body: '제주도남쪽먼바다', url: '/?popup=1' });
    check('★실제 특보 푸시(번호 없음) → 서버에 아무것도 알리지 않는다', shownN.length === 1 && swFetched.length === 0);
    await push({ title: '🔔 웹 푸시 시험', body: '크롬 · 12:50:03 발송', url: '/', ackId: 'a'.repeat(24) });
    check('시험 푸시(번호 있음) → 알림을 띄우고 그 번호를 서버에 알린다', shownN.length === 2 && swFetched.length === 1 && swFetched[0].url === '/api/web-push-test/ack'
        && swFetched[0].init.method === 'POST' && JSON.parse(swFetched[0].init.body).ackId === 'a'.repeat(24), swFetched);
    swFetchFail = true;
    let threw = false;
    try { await push({ title: '🔔 웹 푸시 시험', body: '연결 끊김', ackId: 'b'.repeat(24) }); } catch (_) { threw = true; }
    check('알리는 데 실패해도 알림은 뜨고 오류가 새지 않는다', shownN.length === 3 && threw === false);
    const icon = shownN[0].options.icon;
    check('알림 아이콘이 실제 있는 파일이다(종전 icon-192.png 는 없는 파일)', icon === shownN[0].options.badge && fs.existsSync(path.join(__dirname, '../../client', icon)), icon);

    console.log('\n[8] 연결 — 첫 화면 · 설정 창 · 직접 발송 탭');
    const html = fs.readFileSync(path.join(__dirname, '../../client/index2.html'), 'utf8');
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../../client/manifest.json'), 'utf8'));
    check('첫 화면이 홈 화면 추가용 설정 파일을 연결한다(아이폰 홈 화면 아이콘 경로에 필요)', /<link rel="manifest" href="\/manifest\.json">/.test(html) && manifest.display === 'standalone');
    check('브라우저의 「앱 설치」 권유는 띄우지 않는다', /addEventListener\('beforeinstallprompt', function \(e\) \{ e\.preventDefault\(\); \}\)/.test(html));
    check('설정 파일의 아이콘 파일이 실제로 있다', manifest.icons.every((i) => fs.existsSync(path.join(__dirname, '../../client', i.src.split('?')[0]))));   // 주소 뒤 ?v=(캐시 번호)는 떼고 본다
    check('카드 칸은 처음부터 숨김(hidden)으로 들어 있다', /<div id="web-push-test-card" hidden><\/div>/.test(html));
    const iAdmin = html.indexOf('js/admin/admin.js'), iWeb = html.indexOf('js/push/web_push.js'), iAlert = html.indexOf('js/push/alert_push.js');
    check('불러오는 순서 — admin.js → web_push.js → alert_push.js', iAdmin !== -1 && iAdmin < iWeb && iWeb < iAlert, [iAdmin, iWeb, iAlert]);
    const settingsSrc = fs.readFileSync(path.join(__dirname, '../../client/js/settings/settings.js'), 'utf8');
    check('설정 창을 열 때 카드를 다시 판정한다', /if \(window\.WebPushTest\) window\.WebPushTest\.initSettingsCard\(\);/.test(settingsSrc));
    // [3단계 2026-12-12] 사용자 「3단계 진행」 — 탭은 앱 또는 「아이폰·아이패드 홈 화면 앱(공개 스위치·관리자·이미 구독)」에만 보인다. 그 판정은 test_web_push_general.js 가 본다.
    check('★일반 사용자용 「푸시 알림」 탭은 앱 또는 웹 구독 대상(SeagnalWebPush.visible)에게만 보인다', /const webPush = !isNative && !!\(window\.SeagnalWebPush && window\.SeagnalWebPush\.visible\(\)\);/.test(settingsSrc) && /pushTabBtn\.style\.display = showPush \? '' : 'none';/.test(settingsSrc) && /pushTabContent\.style\.display = showPush \? '' : 'none';/.test(settingsSrc));
    const alertSrc = fs.readFileSync(path.join(__dirname, '../../client/js/push/alert_push.js'), 'utf8');
    check('직접 발송 탭이 웹 푸시 칸(지금은 「일반 사용자 웹 구독 받기」 스위치)을 만들고 그리게 한다', /id="web-push-test-admin-panel"/.test(alertSrc) && /window\.WebPushTest\.renderAdminPanel\(document\.getElementById\('web-push-test-admin-panel'\)\)/.test(alertSrc));
    const uiSrc = fs.readFileSync(path.join(__dirname, '../../client/js/push/web_push.js'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    check('★화면 코드는 실제 구독 창구(/api/subscribe)·일반 발송(/api/push-custom)을 부르지 않는다', !/api\/subscribe|api\/push-custom|api\/push-typhoon/.test(uiSrc));

    console.log('\n[9] 독립 검토(2026-12-06)가 재현한 것 — 표가 사실과 어긋나는 경우');
    // 서버 — 예약(대기) 중 상태 변화
    const F9 = path.join(TMP, 'review.json');
    const q1 = W.register({ subscription: SUB(21), label: '크롬(안드로이드)' }, { file: F9 });
    sent = []; timers.length = 0; behave = () => ({ ok: true });
    await W.send({ id: q1.id }, 30, { sendWeb, file: F9, now, setTimer, log: quiet });
    W.unregister({ id: q1.id }, { file: F9 });
    timers[0].fn(); await new Promise((r) => setImmediate(r));
    check('★예약해 둔 뒤 명단에서 지운 기기에는 타이머가 울려도 보내지 않는다', sent.length === 0, sent.length);
    const q2 = W.register({ subscription: SUB(21), label: '크롬(안드로이드)' }, { file: F9 });
    sent = []; timers.length = 0;
    await W.send({ id: q2.id }, 30, { sendWeb, file: F9, now, setTimer, log: quiet });
    await W.send({ id: q2.id }, 0, { sendWeb, file: F9, now, log: quiet });
    const sentBefore = sent.length;
    timers[0].fn(); await new Promise((r) => setImmediate(r));
    check('★예약 중에 새로 보내면 옛 예약은 나가지 않는다(목록에 없는 푸시가 도착하지 않게)', sentBefore === 1 && sent.length === 1, [sentBefore, sent.length]);
    sent = []; timers.length = 0;
    await W.send({ id: q2.id }, 30, { sendWeb, file: F9, now, setTimer, log: quiet });
    W.unregister({ id: q2.id }, { file: F9 });
    const q3 = W.register({ subscription: SUB(21), label: '크롬(안드로이드)' }, { file: F9 });
    timers[0].fn(); await new Promise((r) => setImmediate(r));
    check('예약 뒤 지우고 같은 주소로 다시 등록 — 옛 예약은 나가지 않고 새 줄은 「보낸 적 없음」', sent.length === 0 && W.readDevices(F9).find((d) => d.id === q3.id).lastSend === null, sent.length);
    sent = []; timers.length = 0;
    await W.send({ id: q3.id }, 30, { sendWeb, file: F9, now, setTimer, log: quiet });
    W.register({ subscription: SUB(21), label: '크롬(안드로이드) · 홈 화면 아이콘' }, { file: F9 });   // 지우지 않고 구독 정보만 다시 올림
    timers[0].fn(); await new Promise((r) => setImmediate(r));
    check('예약 중에 같은 브라우저가 구독 정보를 다시 올려도(지우지 않음) 예약은 그대로 나간다', sent.length === 1 && W.readDevices(F9).find((d) => d.id === q3.id).lastSend.ok === true, sent.length);
    // 두 번째 독립 검토(수정분)가 재현한 것
    sent = []; timers.length = 0;
    await W.send({ id: q3.id }, 30, { sendWeb, file: F9, now, setTimer, log: quiet });
    W.register({ subscription: { endpoint: SUB(21).endpoint, keys: { p256dh: 'Pnew', auth: 'Anew' } }, label: '새 이름표' }, { file: F9 });
    timers[0].fn(); await new Promise((r) => setImmediate(r));
    check('★예약 중에 같은 주소로 열쇠가 바뀌어 다시 올라오면 — 옛 열쇠가 아니라 지금 명단의 열쇠·이름표로 보낸다', sent.length === 1 && sent[0].subscription.keys.auth === 'Anew' && /새 이름표/.test(sent[0].payload.body), sent[0] && [sent[0].subscription.keys, sent[0].payload.body]);
    sent = []; timers.length = 0;
    await W.send({ id: q3.id }, 30, { sendWeb, file: F9, now, setTimer, log: quiet });
    await W.send({ id: q3.id }, 10, { sendWeb, file: F9, now, setTimer, log: quiet });
    timers[0].fn(); await new Promise((r) => setImmediate(r));
    const afterFirstTimer = sent.length;
    timers[1].fn(); await new Promise((r) => setImmediate(r));
    check('같은 기기에 예약을 두 번 걸면 — 앞 예약은 건너뛰고 뒤 예약만 나간다', afterFirstTimer === 0 && sent.length === 1, [afterFirstTimer, sent.length]);
    const q4 = W.register({ subscription: SUB(22), label: '삼성 인터넷(안드로이드)' }, { file: F9 });
    sent = []; timers.length = 0;
    await W.send({ all: true }, 30, { sendWeb, file: F9, now, setTimer, log: quiet });
    W.unregister({ id: q4.id }, { file: F9 });
    timers[0].fn(); await new Promise((r) => setImmediate(r));
    check('「전체」 예약 중 한 대만 지우면 — 남은 기기에는 그대로 나간다', sent.length === 1 && sent[0].subscription.endpoint === SUB(21).endpoint, sent.map((x) => x.subscription.endpoint));
    sent = [];
    const midDelete = await W.send({ id: q3.id }, 0, { sendWeb: async (sub, payload, ctx) => { W.unregister({ id: q3.id }, { file: F9 }); return sendWeb(sub, payload, ctx); }, file: F9, now, log: quiet });
    check('보내는 도중에 그 기기를 지워도 죽지 않는다(푸시는 나갔고, 줄이 없으니 기록도 없다)', midDelete.ok && midDelete.results[0].ok === true && sent.length === 1 && W.readDevices(F9).length === 0, midDelete);
    const q5 = W.register({ subscription: SUB(23), label: '크롬(안드로이드)' }, { file: F9 });
    sent = []; timers.length = 0;
    await W.send({ id: q5.id }, 30, { sendWeb, file: F9, now, setTimer, log: quiet });
    fs.mkdirSync(F9 + '.tmp');   // 결과를 적지 못하게 만든다(임시 파일 자리에 폴더)
    let unhandled = 0; const onUnhandled = () => { unhandled++; };
    process.on('unhandledRejection', onUnhandled);
    timers[0].fn();
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    process.removeListener('unhandledRejection', onUnhandled);
    fs.rmdirSync(F9 + '.tmp');
    check('★예약 발송의 결과를 적다 실패해도(디스크 오류) 잡히지 않은 오류가 새지 않는다 — 새면 서버가 꺼진다', sent.length === 1 && unhandled === 0, [sent.length, unhandled]);

    const F10 = path.join(TMP, 'rows.json');
    fs.writeFileSync(F10, JSON.stringify([null, { id: 'x1' }, { id: 'x2', subscription: {} }, 'text', { id: 'ok1', label: '정상', subscription: SUB(31) }]));
    let listed10 = null, listErr = null;
    try { listed10 = W.list({ file: F10, thisEndpoint: SUB(31).endpoint }); } catch (e) { listErr = e.message; }
    check('명단에 깨진 줄이 섞여 있어도 죽지 않고 정상 줄만 준다', listErr === null && listed10 && listed10.length === 1 && listed10[0].id === 'ok1' && listed10[0].isThis === true, listErr || listed10);
    let sendErr = null; sent = [];
    try { await W.send({ all: true }, 0, { sendWeb, file: F10, now, log: quiet }); } catch (e) { sendErr = e.message; }
    check('깨진 줄이 섞인 명단에 전체 발송 — 정상 줄에만 간다', sendErr === null && sent.length === 1 && sent[0].subscription.endpoint === SUB(31).endpoint, sendErr || sent.length);

    // 화면 — 결과 문구
    const NOW = T + 10 * 60 * 1000;   // 요청 10분 뒤에 표를 본다
    check('★예약 시각이 한참 지났는데 결과가 없으면 「보냅니다」가 아니라 결과 기록이 없다고 말한다(서버가 그 사이 다시 켜진 경우)',
        /결과 기록이 없습니다/.test(UI.describeLastSend({ requestedAt: T, scheduled: true, delaySec: 30, ok: null }, NOW))
        && !/뒤에 보냅니다$/.test(UI.describeLastSend({ requestedAt: T, scheduled: true, delaySec: 30, ok: null }, NOW)), UI.describeLastSend({ requestedAt: T, scheduled: true, delaySec: 30, ok: null }, NOW));
    check('예약 시각 전이면 그대로 「30초 뒤에 보냅니다」', UI.describeLastSend({ requestedAt: T, scheduled: true, delaySec: 30, ok: null }, T + 5000) === '12:50:03 요청 — 30초 뒤에 보냅니다');
    check('예약 시각은 지났고 아직 결과가 없는 몇 초 — 「뒤에 보냅니다」가 아니라 「보내는 중」', /30초 뒤 예약\) — 보내는 중/.test(UI.describeLastSend({ requestedAt: T, scheduled: true, delaySec: 30, ok: null }, T + 35000)), UI.describeLastSend({ requestedAt: T, scheduled: true, delaySec: 30, ok: null }, T + 35000));
    check('바로 보낸 것이 한참 「보내는 중」이면 결과 기록이 없다고 말한다', /결과 기록이 없습니다/.test(UI.describeLastSend({ requestedAt: T, scheduled: false, delaySec: 0, ok: null }, NOW)));
    check('★실패로 적혔어도 기기가 받았다고 알려 왔으면 그 사실을 함께 말한다', /실패/.test(UI.describeLastSend({ sentAt: T, ok: false, code: null, ackAt: T + 2000 }, NOW))
        && /12:50:05 기기가 받음/.test(UI.describeLastSend({ sentAt: T, ok: false, code: null, ackAt: T + 2000 }, NOW)), UI.describeLastSend({ sentAt: T, ok: false, code: null, ackAt: T + 2000 }, NOW));
    check('결과가 적히기 전에 「받음」이 먼저 와도 받음을 말한다', /12:50:04 기기가 받음/.test(UI.describeLastSend({ requestedAt: T, scheduled: false, ok: null, ackAt: T + 1000 }, T + 2000)), UI.describeLastSend({ requestedAt: T, scheduled: false, ok: null, ackAt: T + 1000 }, T + 2000));
    // 화면 — 이름표
    const UA_IOS_HOME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
    check('이름표 — 아이폰 홈 화면 아이콘(UA 에 Safari 가 없는 꼴)도 사파리로 알아본다', UI.detectPath(UA_IOS_HOME, true) === '사파리(아이폰) · 홈 화면 아이콘', UI.detectPath(UA_IOS_HOME, true));
    check('이름표 — 아이폰에서 이름을 밝히지 않은 앱 안 브라우저는 사파리라고 하지 않는다', UI.detectPath(UA_IOS_HOME, false) === '앱 안 브라우저(아이폰)', UI.detectPath(UA_IOS_HOME, false));
    check('이름표 — 네이버·다음 앱은 앱 안 브라우저 표시(wv)가 있어도 제 이름으로', UI.detectPath(UA.naver.replace('SM-S918N)', 'SM-S918N; wv)'), false) === '네이버 앱(안드로이드)');
    // 화면 — 카드가 떠 있는 동안 관리자 열쇠가 만료됐다
    global.localStorage.setItem('seagnal_admin_token', 'GOOD'); devicesStatus = 200;
    await UI.initSettingsCard();
    devicesStatus = 401;
    await UI.refresh('해지했습니다.');
    check('★카드가 떠 있다가 열쇠가 만료되면 — 말없이 사라지지 않고 안내와 직전 문구를 남긴다(버튼은 없다)', box.hidden === false && /관리자 로그인/.test(box.innerHTML) && /해지했습니다\./.test(box.innerHTML) && !/<button/.test(box.innerHTML), box.innerHTML.slice(0, 300));
    global.localStorage.removeItem('seagnal_admin_token'); devicesStatus = 200;
    await UI.initSettingsCard();
    check('그 뒤 설정 창을 다시 열면(열쇠 없음) 카드는 숨김', box.hidden === true && box.innerHTML === '');

    // 화면 — 버튼(가짜 버튼을 카드 글자에서 뽑아 눌러 본다)
    const mkButtons = () => (box.innerHTML.match(/<button type="button" data-wpt="[^>]*>/g) || []).map((tag) => {
        const attr = (n) => { const m = tag.match(new RegExp(n + '="([^"]*)"')); return m ? m[1] : null; };
        return { tag, disabled: false, style: {}, getAttribute: attr, addEventListener(_, cb) { this.click = cb; } };
    });
    let buttons = [];
    box.querySelectorAll = () => { if (!buttons.length || buttons[0].html !== box.innerHTML) { buttons = mkButtons(); buttons.forEach((b) => { b.html = box.innerHTML; }); } return buttons; };
    let unsubscribed = 0, unregisterStatus = 200;
    const fakeSub = { endpoint: SUB(41).endpoint, toJSON: () => SUB(41), unsubscribe: async () => { unsubscribed++; return true; } };
    let liveSub = fakeSub;
    const swReg = { pushManager: { getSubscription: async () => liveSub } };
    global.navigator.serviceWorker = { getRegistration: async () => swReg, ready: Promise.resolve(swReg) };
    global.PushManager = function () { }; global.Notification = { permission: 'granted', requestPermission: async () => 'granted' };
    const calls = [];
    const realFetch9 = global.fetch, realTimeout = global.setTimeout;
    global.setTimeout = () => 0;   // 카드가 거는 「몇 초 뒤 다시 보기」가 검사를 붙잡지 않게
    global.fetch = async (url, init) => {
        calls.push(String(url));
        const json = (status, body) => ({ status, ok: status === 200, json: async () => body });
        if (String(url).includes('/devices')) return json(200, { ok: true, vapidReady: true, serverNow: T, devices: liveSub ? [{ id: 'd41', label: '크롬(안드로이드)', ua: 'UA', pushHost: 'push.example.test', registeredAt: T, lastSend: null, isThis: true }] : [] });
        if (String(url).includes('/send')) { await new Promise((r) => setImmediate(r)); return json(200, { ok: true, scheduled: false, results: [{ ok: true }] }); }
        if (String(url).includes('/unregister')) return json(unregisterStatus, unregisterStatus === 200 ? { ok: true, removed: 1 } : { ok: false, error: 'x' });
        return json(200, { publicKey: 'AQID' });
    };
    global.localStorage.setItem('seagnal_admin_token', 'GOOD');
    await UI.initSettingsCard();
    const sendBtn = () => box.querySelectorAll().find((b) => b.getAttribute('data-wpt') === 'send' && b.getAttribute('data-delay') === '0');
    check('구독된 관리자 브라우저 → 시험 발송 버튼이 보인다', !!sendBtn(), box.innerHTML.slice(0, 200));
    const b1 = sendBtn();
    b1.click(); b1.click();   // 연달아 두 번
    check('누른 직후 그 카드의 버튼이 잠긴다', b1.disabled === true);
    for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
    check('★「시험 발송」을 연달아 두 번 눌러도 한 번만 보낸다', calls.filter((u) => u.includes('/send')).length === 1, calls.filter((u) => u.includes('/send')).length);
    check('끝나면 버튼 잠금이 풀린다(다시 누를 수 있다)', sendBtn() && sendBtn().disabled === false);
    sendBtn().click();
    for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
    check('끝난 뒤에 다시 누르면 또 보낸다', calls.filter((u) => u.includes('/send')).length === 2);
    unregisterStatus = 500;
    fakeSub.unsubscribe = async () => { unsubscribed++; liveSub = null; return true; };
    mute();
    box.querySelectorAll().find((b) => b.getAttribute('data-wpt') === 'unsubscribe').click();
    for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
    unmute();
    check('★해지 — 서버 명단에서 못 지웠으면 「해지했습니다」라고 하지 않고 그 사실을 말한다', unsubscribed === 1 && /서버 시험 명단에서는 지우지 못했습니다\(HTTP 500\)/.test(box.innerHTML) && !/해지했습니다\./.test(box.innerHTML), box.innerHTML.slice(-400));
    {   // 일반 구독으로 쓰는 중(실제 특보 알림과 같은 구독)이면 브라우저 구독은 없애지 않는다 — 그때 「없앴다」고 말하지 않는다(독립 검토 S1, 2026-12-14)
        liveSub = fakeSub; global.localStorage.setItem('web_push_subscribed_v1', '1');
        await UI.initSettingsCard();
        const before = unsubscribed;
        mute();
        box.querySelectorAll().find((b) => b.getAttribute('data-wpt') === 'unsubscribe').click();
        for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
        unmute();
        check('★해지(일반 구독 중) + 서버 명단 삭제 실패 → 브라우저 구독은 그대로 두고, 「없앴다」가 아니라 「그대로 두었다 · 다시 눌러 주세요」', unsubscribed === before && /실제 알림 구독은 그대로 두었고, 서버 시험 명단에서는 지우지 못했습니다\(HTTP 500\)\. 「구독 해지」를 다시 눌러 주세요/.test(box.innerHTML) && !/구독은 없앴지만/.test(box.innerHTML), [unsubscribed - before, box.innerHTML.slice(-300)]);
        global.localStorage.removeItem('web_push_subscribed_v1'); liveSub = null;
    }
    // 직접 발송 탭 — 시험 기기 목록은 뺐고(2026-12-14 사용자 「웹 푸시 시험기기(17대) 이거 이제 없애도 될것같은데 ?」) 「일반 사용자 웹 구독 받기」 스위치만 그린다
    const panel = { isConnected: true, innerHTML: '', querySelector: () => ({ value: '0' }) };
    let pButtons = [];
    panel.querySelectorAll = () => { if (!pButtons.length || pButtons[0].html !== panel.innerHTML) { pButtons = (panel.innerHTML.match(/<button type="button" data-wpt="[^>]*>/g) || []).map((tag) => ({ html: panel.innerHTML, disabled: / disabled/.test(tag), style: {}, getAttribute: (n) => { const m = tag.match(new RegExp(n + '="([^"]*)"')); return m ? m[1] : null; }, addEventListener(_, cb) { this.click = cb; } })); } return pButtons; };
    liveSub = null;
    let gateOpen = true, gateReadFail = false, gatePutOk = true;
    const gatePuts = [], panelCalls = [];
    const fetchCard = global.fetch;
    global.fetch = async (url, init) => {
        const u = String(url); panelCalls.push(u);
        if (u.includes('/api/web-subscribe-status')) { if (gateReadFail) throw new Error('offline'); return { status: 200, ok: true, json: async () => ({ open: gateOpen }) }; }
        if (u.includes('/api/admin/web-subscribe')) { gatePuts.push({ method: init.method, token: init.headers['X-Admin-Token'], body: JSON.parse(init.body) }); if (gatePutOk) gateOpen = JSON.parse(init.body).open; return { status: gatePutOk ? 200 : 500, ok: gatePutOk, json: async () => ({}) }; }
        return fetchCard(url, init);
    };
    global.localStorage.setItem('seagnal_admin_token', 'GOOD');
    const gateBtn = () => panel.querySelectorAll().find((b) => b.getAttribute('data-wpt') === 'gate');
    const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
    panelCalls.length = 0;
    await UI.renderAdminPanel(panel);
    check('★직접 발송 탭: 「일반 사용자 웹 구독 받기: 켜짐」 + [끄기] 만 그린다', /일반 사용자 웹 구독 받기: <span[^>]*>켜짐/.test(panel.innerHTML) && gateBtn() && gateBtn().getAttribute('data-open') === '0' && />끄기<\/button>/.test(panel.innerHTML), panel.innerHTML.slice(0, 200));
    check('★시험 기기 목록·[전체에 보내기]·[보내기]·[삭제]는 없다 — 단추는 스위치 하나', panel.querySelectorAll().length === 1 && !/시험 기기/.test(panel.innerHTML) && !/send-all|send-one|data-wpt="remove"|data-wpt="reload"/.test(panel.innerHTML), panel.querySelectorAll().map((b) => b.getAttribute('data-wpt')));
    check('시험 명단(/devices)을 부르지 않는다', !panelCalls.some((u) => u.includes('/devices')), panelCalls);
    global.confirm = () => false;
    gateBtn().click(); await settle();
    check('확인 창에서 「취소」 → 서버 값을 바꾸지 않는다', gatePuts.length === 0 && gateOpen === true);
    global.confirm = () => true;
    gateBtn().click(); await settle();
    check('★[끄기] → 관리자 열쇠로 PUT {open:false} 한 번 → 「꺼짐」 + [켜기] + 결과 문구', gatePuts.length === 1 && gatePuts[0].method === 'PUT' && gatePuts[0].token === 'GOOD' && gatePuts[0].body.open === false
        && /꺼짐/.test(panel.innerHTML) && gateBtn().getAttribute('data-open') === '1' && /웹 구독 받기를 껐습니다\./.test(panel.innerHTML), [gatePuts, panel.innerHTML.slice(-160)]);
    gateBtn().click(); await settle();
    check('[켜기] → PUT {open:true} → 「켜짐」', gatePuts.length === 2 && gatePuts[1].body.open === true && /켜짐/.test(panel.innerHTML) && /웹 구독 받기를 켰습니다\./.test(panel.innerHTML));
    gatePutOk = false;
    gateBtn().click(); await settle();
    check('★서버가 거절하면 「바꾸지 못했습니다」 — 바뀐 척하지 않는다(값은 서버 것 그대로 「켜짐」)', /바꾸지 못했습니다\./.test(panel.innerHTML) && /켜짐/.test(panel.innerHTML) && gateOpen === true, panel.innerHTML.slice(-160));
    gatePutOk = true; gateReadFail = true;
    mute(); await UI.renderAdminPanel(panel); unmute();
    check('★스위치 값을 못 읽으면 「읽지 못함」 + 단추 없음(모르는 채로 바꾸지 않는다)', /읽지 못함/.test(panel.innerHTML) && panel.querySelectorAll().length === 0, panel.innerHTML.slice(0, 200));
    gateReadFail = false;
    delete global.confirm;
    // 카드에서 끝나지 않는 동작(권한 창이 닫히지 않는 경우)이 있어도 스위치는 따로 돈다
    await UI.renderAdminPanel(panel);
    await UI.initSettingsCard();
    global.Notification.permission = 'default'; global.Notification.requestPermission = () => new Promise(() => { });
    box.querySelectorAll().find((b) => b.getAttribute('data-wpt') === 'subscribe').click();
    const putsBefore = gatePuts.length;
    global.confirm = () => true;
    gateBtn().click(); await settle();
    delete global.confirm;
    check('★카드의 동작이 끝나지 않고 있어도 스위치는 눌린다(잠금은 칸마다 따로)', gatePuts.length === putsBefore + 1, [putsBefore, gatePuts.length]);
    check('화면 코드에 목록용 함수가 남아 있지 않다(adminSend·adminRemove·kstDay)', !/function adminSend|function adminRemove|function kstDay/.test(fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'js', 'push', 'web_push.js'), 'utf8')));

    console.log('\n[10] 진단 — 권한 세 가지 읽기 · 바로 알림 띄워 보기 · 사라진 구독 (2026-12-07 삼성 브라우저 실기기 시험에서 나온 것)');
    const dg = UI.describeDiag({ notif: 'default', query: 'granted', push: 'prompt' }, 'granted', true);
    check('권한을 세 방법으로 읽은 값과 방금 물은 답을 한 줄로 — 브라우저가 준 원래 값도 함께', /알림 안 물음\(default\)/.test(dg.text) && /조회 허용\(granted\)/.test(dg.text) && /푸시 안 물음\(prompt\)/.test(dg.text) && /방금 물은 답 허용\(granted\)/.test(dg.text), dg);
    check('★구독은 있는데 권한이 「허용」으로 안 읽히면 경고한다', dg.bad === true && /구독을 지울 수 있습니다/.test(dg.text), dg);
    const dgOk = UI.describeDiag({ notif: 'granted', query: 'granted', push: 'granted' }, null, true);
    check('셋 다 허용이면 경고 없음(물은 적 없으면 「방금 물은 답」도 없다)', dgOk.bad === false && !/⚠/.test(dgOk.text) && !/방금 물은 답/.test(dgOk.text), dgOk);
    const dgNone = UI.describeDiag({ notif: 'default', query: 'prompt', push: 'prompt' }, null, false);
    check('구독이 없고 아직 안 물은 상태는 경고가 아니다(default 와 prompt 는 같은 뜻)', dgNone.bad === false && !/⚠/.test(dgNone.text), dgNone);
    const dgMix = UI.describeDiag({ notif: 'granted', query: 'denied', push: null }, null, false);
    check('읽는 방법마다 값이 다르면 그 사실을 말한다 · 못 읽은 값은 「읽을 수 없음」', dgMix.bad === true && /값이 다릅니다/.test(dgMix.text) && /푸시 읽을 수 없음/.test(dgMix.text), dgMix);
    check('진단 값이 통째로 없어도 죽지 않는다', UI.describeDiag(undefined, null, false).bad === false && /알림 읽을 수 없음/.test(UI.describeDiag(null, null, true).text));

    const tick = async (n) => { for (let i = 0; i < (n || 40); i++) await new Promise((r) => setImmediate(r)); };
    const cardBtn = (kind) => box.querySelectorAll().find((b) => b.getAttribute('data-wpt') === kind);
    const shownLocal = [];
    let showFail = null, registered10 = false, lastSend10 = null;
    const sub10 = { endpoint: SUB(51).endpoint, toJSON: () => SUB(51), unsubscribe: async () => { liveSub = null; return true; } };
    liveSub = sub10;
    swReg.active = { state: 'activated' };
    swReg.pushManager.permissionState = async () => 'prompt';
    swReg.showNotification = async (title, options) => { if (showFail) throw showFail; shownLocal.push({ title, options }); };
    swReg.getNotifications = async () => shownLocal;
    global.navigator.permissions = { query: async () => ({ state: 'granted' }) };
    global.Notification.permission = 'default'; global.Notification.requestPermission = async () => 'granted';   // 실기기에서 본 꼴 — 물으면 허용, 다시 읽으면 default
    const devCalls = [];
    global.fetch = async (url) => {
        const u = String(url), json = (status, body) => ({ status, ok: status === 200, json: async () => body });
        if (u.includes('/devices')) {
            devCalls.push(u);
            return json(200, { ok: true, vapidReady: true, serverNow: T, devices: registered10 ? [{ id: 'd51', label: '삼성 인터넷(안드로이드)', ua: 'UA', pushHost: 'h', registeredAt: T, lastSend: lastSend10, isThis: u.includes(encodeURIComponent(SUB(51).endpoint)) }] : [] });
        }
        if (u.includes('/unregister')) { registered10 = false; return json(200, { ok: true, removed: 1 }); }
        if (u.includes('/register')) { registered10 = true; return json(200, { ok: true, id: 'd51' }); }
        return json(200, { publicKey: 'AQID' });
    };
    await UI.initSettingsCard();
    check('카드에 「권한 자세히」(세 값)와 「서비스워커」 줄이 보인다', /권한 자세히/.test(box.innerHTML) && /알림 안 물음\(default\)/.test(box.innerHTML) && /조회 허용\(granted\)/.test(box.innerHTML) && /푸시 안 물음\(prompt\)/.test(box.innerHTML)
        && /서비스워커/.test(box.innerHTML) && /켜짐\(activated\)/.test(box.innerHTML), box.innerHTML.slice(300, 1500));
    check('「바로 알림 띄워 보기」 버튼이 있다', !!cardBtn('local'));
    cardBtn('subscribe').click();
    await tick();
    check('★구독 직후 권한이 「허용」으로 안 읽히면 「구독했습니다」로 끝내지 않고 그 사실을 말한다(물었을 때 답·지금 값)', /「허용」이라고 알려 주지 않습니다/.test(box.innerHTML) && /granted/.test(box.innerHTML) && !/구독했습니다\. 「시험 발송」/.test(box.innerHTML), box.innerHTML.slice(-500));
    check('방금 물은 답이 「권한 자세히」 줄에 남는다', /방금 물은 답 허용\(granted\)/.test(box.innerHTML));
    cardBtn('local').click();
    await tick();
    check('「바로 알림 띄워 보기」 → 서버를 거치지 않고 이 브라우저에 알림을 요청하고, 표시 중 건수를 말한다', shownLocal.length === 1 && /바로 띄운/.test(shownLocal[0].title) && shownLocal[0].options.data && shownLocal[0].options.data.url
        && /오류는 없었습니다/.test(box.innerHTML) && /표시 중인 알림 1건/.test(box.innerHTML) && !devCalls.some((u) => u.includes('/send')), box.innerHTML.slice(-400));
    showFail = new TypeError('No notification permission has been granted for this origin.');
    mute();
    cardBtn('local').click();
    await tick();
    unmute();
    check('★브라우저가 거절하면 그 오류를 그대로 보인다', shownLocal.length === 1 && /알림 띄우기 실패: TypeError — No notification permission/.test(box.innerHTML), box.innerHTML.slice(-400));
    showFail = null;
    // 사라진 구독 — 이 화면에서 해지하지 않았는데 브라우저에서 구독이 없어진 경우(실기기: 시험 발송 1~2초 뒤)
    lastSend10 = { requestedAt: T, sentAt: T, ok: true, code: 201, dead: false, ackAt: null, scheduled: false, delaySec: 0 };
    liveSub = null;
    devCalls.length = 0;
    await UI.refresh('');
    check('★구독이 사라지면 — 그 사실을 말하고, 사라진 구독의 마지막 발송 결과를 보인다', /조금 전까지 있던 구독이 보이지 않습니다/.test(box.innerHTML) && /사라진 구독의 마지막 발송/.test(box.innerHTML) && /아직 「받음」 기록 없음/.test(box.innerHTML)
        && devCalls.length === 1 && devCalls[0].includes(encodeURIComponent(SUB(51).endpoint)), [devCalls, box.innerHTML.slice(300, 1400)]);
    check('사라진 구독에는 발송 버튼이 없고 「웹 푸시 구독」이 다시 보인다', !cardBtn('send') && !!cardBtn('subscribe') && !cardBtn('unsubscribe'));
    await UI.initSettingsCard();
    check('설정 창을 다시 열어도(페이지를 새로 열어도) 사라졌다는 표시가 남는다 — 꺼 놓고 받는 시험 뒤에도 보여야 한다', /조금 전까지 있던 구독이 보이지 않습니다/.test(box.innerHTML) && global.localStorage.getItem('wpt_seen_endpoint') === SUB(51).endpoint);
    liveSub = sub10;
    await UI.initSettingsCard();
    check('다시 구독이 생기면 사라졌다는 표시가 없어진다', !/보이지 않습니다/.test(box.innerHTML) && !!cardBtn('send'));
    cardBtn('unsubscribe').click();
    await tick();
    check('★이 화면에서 「구독 해지」한 것은 사라진 것으로 치지 않는다', /해지했습니다\./.test(box.innerHTML) && !/보이지 않습니다/.test(box.innerHTML) && global.localStorage.getItem('wpt_seen_endpoint') === null, box.innerHTML.slice(300, 900));
    // 독립 검토(2026-12-07)가 찾은 것 — 「못 읽은 것」을 「어긋난 것」·「사라진 것」으로 말하지 않는다
    const dgErr = UI.describeDiag({ notif: 'granted', query: '읽기 실패(TypeError)', push: 'granted' }, null, true);
    check('★한 값을 못 읽었을 뿐이면 경고하지 않는다(읽기 실패는 값이 아니다) — 문구에는 그대로 보인다', dgErr.bad === false && !/⚠/.test(dgErr.text) && /조회 읽기 실패\(TypeError\)/.test(dgErr.text), dgErr);
    const dgErr2 = UI.describeDiag({ notif: 'granted', query: 'granted', push: '읽기 실패(InvalidStateError)' }, null, false);
    check('★못 읽은 값 때문에 「값이 다릅니다」라고 하지 않는다', dgErr2.bad === false && !/값이 다릅니다/.test(dgErr2.text), dgErr2);
    check('읽은 값이 하나도 없으면 구독이 있어도 「허용이 아니다」라고 단정하지 않는다', UI.describeDiag({ notif: null, query: '읽기 실패(X)', push: null }, null, true).bad === false);
    global.navigator.permissions = { query: async () => { throw Object.assign(new TypeError('notifications 이름을 모른다'), { name: 'TypeError' }); } };
    liveSub = sub10; registered10 = true; global.Notification.permission = 'granted';
    swReg.pushManager.permissionState = async () => 'granted';
    await UI.initSettingsCard();
    check('권한 조회가 거절돼도 카드는 뜨고, 그 줄에 「읽기 실패」가 보이며 경고는 없다', box.hidden === false && /조회 읽기 실패\(TypeError\)/.test(box.innerHTML) && !/⚠/.test(box.innerHTML), box.innerHTML.slice(300, 900));
    // 구독을 읽다 오류 — 「사라졌다」가 아니라 「못 읽었다」
    const realGetReg = global.navigator.serviceWorker.getRegistration;
    global.navigator.serviceWorker.getRegistration = async () => { throw new Error('일시 오류'); };
    mute();
    await UI.initSettingsCard();
    unmute();
    check('★구독을 읽다 오류가 난 것을 「구독이 보이지 않습니다」라고 하지 않는다', box.hidden === false && !/보이지 않습니다/.test(box.innerHTML) && global.localStorage.getItem('wpt_seen_endpoint') === SUB(51).endpoint, box.innerHTML.slice(300, 900));
    global.navigator.serviceWorker.getRegistration = realGetReg;
    // 서버 명단에서 이미 지운 구독 — 경고가 영영 남지 않는다
    liveSub = null; registered10 = false;
    await UI.initSettingsCard();
    check('★사라진 구독의 줄을 관리자가 명단에서 지웠으면 「보이지 않습니다」가 계속 뜨지 않고, 적어 둔 주소도 지운다', !/보이지 않습니다/.test(box.innerHTML) && /구독 안 됨/.test(box.innerHTML) && global.localStorage.getItem('wpt_seen_endpoint') === null, box.innerHTML.slice(300, 900));
    // 관리자가 아닌 사람(만료된 열쇠가 남은 브라우저)에게는 아무것도 적지 않는다
    liveSub = sub10;
    const fetch10 = global.fetch;
    global.fetch = async (url) => (String(url).includes('/devices') ? { status: 401, ok: false, json: async () => ({ error: 'auth' }) } : fetch10(url));
    await UI.initSettingsCard();
    check('★열쇠가 만료된 브라우저 — 카드는 숨기고 이 브라우저에 구독 주소를 적어 두지도 않는다', box.hidden === true && global.localStorage.getItem('wpt_seen_endpoint') === null);
    global.fetch = fetch10;

    console.log('\n[11] 안드로이드 — 웹 푸시 구독을 내지 않는다 (사용자 결정 2026-12-11: 「반드시 앱을 통해서 하도록」)');
    const uaPc = global.navigator.userAgent;
    global.navigator.userAgent = UA.samsung;
    liveSub = null; registered10 = false;
    await UI.initSettingsCard();
    check('★안드로이드(삼성 브라우저) — 앱 안내만 보이고 구독·발송·바로 알림 버튼이 없다', box.hidden === false && /안드로이드에서는 웹 푸시 구독을 제공하지 않습니다/.test(box.innerHTML) && /「바다:그 날」 앱/.test(box.innerHTML)
        && !cardBtn('subscribe') && !cardBtn('send') && !cardBtn('local') && !cardBtn('unsubscribe') && !/권한 자세히/.test(box.innerHTML), box.innerHTML);
    global.navigator.userAgent = UA.chrome;
    liveSub = sub10; registered10 = true;
    await UI.initSettingsCard();
    check('★안드로이드(크롬)에 전에 만든 구독이 남아 있으면 — 「구독 해지」만 낸다', /전에 만든 시험 구독이 남아 있습니다/.test(box.innerHTML) && !!cardBtn('unsubscribe') && !cardBtn('subscribe') && !cardBtn('send') && !cardBtn('local'), box.innerHTML);
    cardBtn('unsubscribe').click();
    await tick();
    check('해지하면 구독이 지워지고 안내만 남는다', liveSub === null && registered10 === false && /제공하지 않습니다/.test(box.innerHTML) && !cardBtn('unsubscribe') && !cardBtn('subscribe'), box.innerHTML);
    global.navigator.userAgent = UA.naver;
    await UI.initSettingsCard();
    check('안드로이드의 앱 안 브라우저(네이버 앱)도 같다', /제공하지 않습니다/.test(box.innerHTML) && !cardBtn('subscribe'));
    global.navigator.userAgent = UA.iphone;
    await UI.initSettingsCard();
    check('아이폰은 그대로 — 구독 버튼과 홈 화면 안내가 보인다', !!cardBtn('subscribe') && /홈 화면에 추가/.test(box.innerHTML) && !/제공하지 않습니다/.test(box.innerHTML), box.innerHTML.slice(0, 400));
    global.navigator.userAgent = uaPc;
    delete global.navigator.permissions;
    global.fetch = realFetch9; global.setTimeout = realTimeout;
    global.localStorage.removeItem('seagnal_admin_token');
    delete global.PushManager; delete global.Notification; delete global.navigator.serviceWorker;

    fs.rmSync(TMP, { recursive: true, force: true });
    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);   // verify_all.sh 가 「N PASS / M FAIL」 꼴의 줄을 찾는다 — 다른 꼴이면 「결과줄 없음」으로 실패 처리된다
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 중 오류:', e); process.exit(1); });
