'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/test_subscribe_intake.js
 * 역할  : 구독 받기·웹 구독 해지·웹 발송 시간 제한 — 웹 푸시 일반 공개(2단계) 전에 **지금 이미 열려 있던** 문제 넷을 고정한다.
 *         ①웹 구독 주소를 검사 없이 저장했다(서버가 그 주소로 요청을 보낸다) ②token·subscription 을 함께 보내면 줄이 꼬였다
 *         ③POST /api/unsubscribe 가 앱 구독 줄에서 예외(500)였다 ④웹 발송에 시간 제한이 없어 응답 없는 한 줄이 발송 전체를 붙잡았다
 * 사용자 2026-12-12: (먼저 따로 고칠까요?) 「1좋아」 — client/js/push/web_push_stage2.design.md §11-2 · §12
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상     : services/subscriber_audit.js(checkSubscribeBody·removeWebSub) · routes/push.js(_sendWebPushPart · WEB_PUSH_TIMEOUT_MS)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사. 네트워크·실제 발송 없음(web-push 는 대역). 시각 의존 없음.
 * [실행] node local_server/scripts/test_subscribe_intake.js
 * ============================================================================
 */
const fs = require('fs'), os = require('os'), path = require('path');
const { FILES } = require('../config/server_config');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'subintake-'));
FILES.SUBSCRIPTIONS = path.join(tmp, 'subscriptions.json');
FILES.SUBSCRIBER_EVENTS = path.join(tmp, 'subscriber_events.json');
FILES.WEB_SUBSCRIBE_CONFIG = path.join(tmp, 'web_subscribe_config.json');
require('../services/web_subscribe_gate').setOpen(true);   // 이 검사는 받기 전 검사가 목적 — 웹 구독 문지기(test_web_subscribe_gate.js)는 열어 둔다
const A = require('../services/subscriber_audit');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✅', name); } else { fail++; console.log('  ❌ FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); } };
const writeSubs = (subs) => fs.writeFileSync(FILES.SUBSCRIPTIONS, JSON.stringify(subs));
const readSubs = () => JSON.parse(fs.readFileSync(FILES.SUBSCRIPTIONS, 'utf8'));
const events = () => { if (!fs.existsSync(FILES.SUBSCRIBER_EVENTS)) return {}; const e = JSON.parse(fs.readFileSync(FILES.SUBSCRIBER_EVENTS, 'utf8')); return Object.values(e)[0] || {}; };
const resetEvents = () => { try { fs.unlinkSync(FILES.SUBSCRIBER_EVENTS); } catch (_) { } };
const KEYS = { p256dh: 'BKx'.padEnd(87, 'a'), auth: 'abcdefghijklmnopqrstuv' };
const web = (endpoint, deviceId, opt) => ({ type: 'web', subscription: { endpoint, keys: KEYS }, deviceId, options: opt || {}, updatedAt: 1 });
const fcm = (token, deviceId, opt) => ({ type: 'fcm', token, deviceId, options: opt || {}, updatedAt: 1 });

(async () => {
    console.log('\n[1] checkSubscribeBody — 무엇을 받고 무엇을 돌려보내나');
    let r = A.checkSubscribeBody({});
    ok('토큰도 구독도 없으면 거절', !r.ok && !!r.error, r);
    r = A.checkSubscribeBody({ token: 'tokA' });
    ok('앱(토큰만)은 그대로 받는다', r.ok && r.type === 'fcm' && r.subscription === undefined, r);
    r = A.checkSubscribeBody({ subscription: { endpoint: 'https://push.example.com/abc', keys: KEYS, junk: 1 } });
    ok('웹(https + 열쇠 둘)은 받고, 주소·열쇠만 남긴다', r.ok && r.type === 'web' && JSON.stringify(Object.keys(r.subscription)) === '["endpoint","keys"]', r);
    r = A.checkSubscribeBody({ token: 'tokA', subscription: { endpoint: 'https://push.example.com/abc', keys: KEYS } });
    ok('토큰과 구독을 함께 보내면 거절(줄이 꼬인다)', !r.ok, r);
    r = A.checkSubscribeBody({ token: 'tokA', subscription: {} });
    ok('토큰 + 빈 subscription({})은 앱 구독으로 받는다(옛 앱이 그렇게 보냈을 수 있다 — 종전과 같게)', r.ok && r.type === 'fcm', r);
    r = A.checkSubscribeBody({ token: 'tokA', subscription: null });
    ok('토큰 + subscription:null 도 앱 구독', r.ok && r.type === 'fcm', r);
    ok('글자가 아닌 토큰(객체·배열·숫자)은 거절', [{ a: 1 }, ['x'], 123, true].every(t => !A.checkSubscribeBody({ token: t }).ok));
    r = A.checkSubscribeBody({ subscription: { endpoint: 'http://127.0.0.1:1/a', keys: KEYS } });
    ok('http 주소는 거절', !r.ok, r);
    r = A.checkSubscribeBody({ subscription: { endpoint: 'not a url', keys: KEYS } });
    ok('주소 꼴이 아니면 거절', !r.ok, r);
    r = A.checkSubscribeBody({ subscription: { endpoint: 'https://push.example.com/abc' } });
    ok('열쇠가 없으면 거절(보낼 수 없는 줄이 영영 남는다)', !r.ok, r);
    r = A.checkSubscribeBody({ subscription: { endpoint: 'https://push.example.com/' + 'a'.repeat(5000), keys: KEYS } });
    ok('너무 긴 주소는 거절', !r.ok, r);
    r = A.checkSubscribeBody({ subscription: { endpoint: 12345, keys: KEYS } });
    ok('주소가 글자가 아니면 거절', !r.ok, r);

    console.log('\n[1-2] isApplePushEndpoint — 애플 푸시 서버 주소만');
    ok('web.push.apple.com → 참', A.isApplePushEndpoint('https://web.push.apple.com/abc') === true);
    ok('push.apple.com 자체 → 참', A.isApplePushEndpoint('https://push.apple.com/abc') === true);
    ok('대문자 호스트 → 참', A.isApplePushEndpoint('https://WEB.PUSH.APPLE.COM/abc') === true);
    ok('http → 거짓', A.isApplePushEndpoint('http://web.push.apple.com/abc') === false);
    ok('구글 주소 → 거짓', A.isApplePushEndpoint('https://fcm.googleapis.com/fcm/send/x') === false);
    ok('뒤에 붙인 가짜 → 거짓', A.isApplePushEndpoint('https://web.push.apple.com.evil.example/x') === false);
    ok('점 없이 붙인 가짜 → 거짓', A.isApplePushEndpoint('https://xpush.apple.com/x') === false);
    ok('포트 → 거짓', A.isApplePushEndpoint('https://web.push.apple.com:444/x') === false);
    ok('계정·비밀번호가 붙은 주소 → 거짓', A.isApplePushEndpoint('https://a:b@web.push.apple.com/x') === false);
    ok('끝점(.) 붙은 호스트 → 거짓', A.isApplePushEndpoint('https://web.push.apple.com./x') === false);
    // 발송 도구(web-push)는 url.parse 로 읽는다 — 그쪽이 다른 호스트를 뽑는 글자는 전부 거절(독립 검토 2026-12-12)
    const tricky = ['https://evil.example"x.push.apple.com/x', "https://evil.example'x.push.apple.com/x", 'https://evil.example;x.push.apple.com/x',
        'https://evil.example`x.push.apple.com/x', 'https://evil.example{x.push.apple.com/x', 'https://127.0.0.1"x.push.apple.com/x',
        'h\tttps://web.push.apple.com/x', 'https:///web.push.apple.com/x', 'https://w"eb.push.apple.com/x', 'https://web.push.apple.com\\@evil.example/x',
        'https://web.push.apple.com/a b', 'https://web.push.apple.com/a\nb', ' https://web.push.apple.com/x', 'https://web.push.apple.com',
        'https://.push.apple.com/x', 'https://a..push.apple.com/x', 'https://web.push.apple\u3002com/x', 'https://evil.example#.push.apple.com/x', 'https://evil.example?.push.apple.com/x'];
    ok('★두 해석기가 다르게 읽는 주소·이상한 글자 → 전부 거짓', tricky.every(v => A.isApplePushEndpoint(v) === false), tricky.filter(v => A.isApplePushEndpoint(v)));
    const urlMod = require('url');
    const good = ['https://web.push.apple.com/QGk-_x1?y=1', 'https://api.push.apple.com/3/device/ab', 'https://push.apple.com/x'];
    ok('★받는 주소는 옛 해석기(url.parse)로 읽어도 애플 호스트다', good.every(v => A.isApplePushEndpoint(v) && /(^|\.)push\.apple\.com$/.test(urlMod.parse(v).hostname)), good.map(v => urlMod.parse(v).hostname));
    ok('글자가 아닌 것·빈 것·깨진 것 → 거짓', [null, undefined, '', 5, {}, 'not a url'].every(v => A.isApplePushEndpoint(v) === false));

    console.log('\n[2] removeWebSub — 웹 구독 해지');
    writeSubs([fcm('tokA', 'devA'), web('https://web.push.apple.com/1', 'devW'), web('https://web.push.apple.com/2', 'devX')]);
    resetEvents();
    let out;
    try { out = A.removeWebSub('https://web.push.apple.com/1'); } catch (e) { out = { threw: String(e) }; }
    ok('앱 구독 줄이 섞여 있어도 예외가 없다(종전 TypeError → 500)', out && !out.threw && out.removed === 1, out);
    ok('그 웹 줄만 지워진다', readSubs().length === 2 && readSubs().every(s => A.subId(s) !== 'https://web.push.apple.com/1'), readSubs().map(A.subId));
    ok('실제 수신자가 1 줄었으니 해지 1건', events().unsubscribe === 1, events());

    resetEvents();
    out = A.removeWebSub('tokA');
    ok('앱 토큰을 주소 자리에 넣어도 앱 줄은 안 지워진다', out.removed === 0 && readSubs().some(s => s.token === 'tokA'), out);
    ok('지운 것이 없으면 사건도 없다', !events().unsubscribe, events());

    writeSubs([fcm('tokA', 'devA'), web('https://web.push.apple.com/3', 'devW', { master: false })]);
    resetEvents();
    out = A.removeWebSub('https://web.push.apple.com/3');
    ok('이미 알림을 끈 줄을 지우면 해지로 다시 세지 않는다(그때 이미 셌다)', out.removed === 1 && !events().unsubscribe, { out, ev: events() });

    writeSubs([web('https://web.push.apple.com/4', 'devW'), web('https://web.push.apple.com/5', 'devW')]);
    resetEvents();
    out = A.removeWebSub('https://web.push.apple.com/4');
    ok('같은 기기의 다른 줄이 남으면 사람 수 그대로 — 해지 0건', out.removed === 1 && !events().unsubscribe, { out, ev: events() });

    writeSubs([fcm('tokA', 'devA'), { subscription: { endpoint: 'https://web.push.apple.com/6', keys: KEYS }, deviceId: 'devO', options: {} }]);
    out = A.removeWebSub('https://web.push.apple.com/6');
    ok('type 이 안 적힌 옛 웹 줄도 지워진다', out.removed === 1 && readSubs().length === 1 && readSubs()[0].token === 'tokA', out);

    out = A.removeWebSub('');
    ok('빈 주소는 아무것도 안 한다', out.removed === 0, out);
    fs.unlinkSync(FILES.SUBSCRIPTIONS);
    out = A.removeWebSub('https://web.push.apple.com/x');
    ok('명단 파일이 없어도 예외가 없다', out.removed === 0, out);

    console.log('\n[3] _sendWebPushPart — 시간 제한');
    const P = require('../routes/push');
    ok('시간 제한 값이 있다(양수 ms)', typeof P.WEB_PUSH_TIMEOUT_MS === 'number' && P.WEB_PUSH_TIMEOUT_MS > 0, P.WEB_PUSH_TIMEOUT_MS);
    const seen = [];
    const okPush = { sendNotification: async (sub, payload, opt) => { seen.push(opt); } };
    const quiet = (fn) => async (...a) => { const L = console.log, W = console.warn, E = console.error; console.log = console.warn = console.error = () => { }; try { return await fn(...a); } finally { console.log = L; console.warn = W; console.error = E; } };
    let s = await quiet(P._sendWebPushPart)(okPush, { endpoint: 'https://web.push.apple.com/1', keys: KEYS }, '{}', { tok: 'x', tid: 't', part: '1/1' });
    ok('발송할 때 시간 제한을 넘긴다', s.ok && seen.length === 1 && seen[0].timeout === P.WEB_PUSH_TIMEOUT_MS, seen);
    ok('종전 옵션(TTL·urgency)은 그대로', seen[0].TTL === 86400 && seen[0].urgency === 'high', seen);
    let n = 0;
    const hang = { sendNotification: async () => { n++; throw new Error('Socket timeout'); } };   // web-push 가 시간 초과 때 던지는 꼴(statusCode 없음)
    s = await quiet(P._sendWebPushPart)(hang, { endpoint: 'https://web.push.apple.com/1', keys: KEYS }, '{}', { tok: 'x', tid: 't', part: '1/1' });
    ok('시간 초과는 실패로 끝난다 — 죽은 구독으로 지우지 않는다(잠깐 느린 것일 수 있다)', !s.ok && !s.dead && n === 3, { s, n });

    console.log('\n[4] 실제 창구(라우터)를 거쳐서');
    const express = require('express');
    const app = express(); app.use(express.json()); app.use(P);
    const srv = await new Promise(r => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
    const post = async (p, body) => { const res = await fetch(`http://127.0.0.1:${srv.address().port}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return res.status; };
    const L = console.log, E = console.error; console.log = console.error = () => { };
    let st;
    try {
        writeSubs([]); resetEvents();
        st = [
            await post('/api/subscribe', { token: 'tokR', zones: ['a'], options: { alert: true }, deviceId: 'd1', osPermission: 'granted', zoneSchema: 2 }),
            await post('/api/subscribe', { subscription: { endpoint: 'https://web.push.apple.com/r', keys: KEYS, junk: 1 }, platform: 'ios-pwa', deviceId: 'd2' }),
            await post('/api/subscribe', { token: 'tokR', subscription: { endpoint: 'https://web.push.apple.com/r', keys: KEYS } }),
            await post('/api/subscribe', { subscription: { endpoint: 'http://127.0.0.1/a', keys: KEYS } }),
            await post('/api/subscribe', {}),
        ];
    } finally { console.log = L; console.error = E; }
    ok('앱 200 · 웹 200 · 둘 다 400 · http 400 · 빈 몸통 400', JSON.stringify(st) === '[200,200,400,400,400]', st);
    let rows = readSubs();
    ok('앱 줄 꼴은 종전 그대로(type·token·zones·zoneSchema·osPermission)', rows.length === 2 && rows[0].type === 'fcm' && rows[0].token === 'tokR' && rows[0].zoneSchema === 2 && rows[0].osPermission === 'granted' && rows[0].subscription === undefined, rows[0]);
    ok('웹 줄에는 주소·열쇠만 저장된다', rows[1].type === 'web' && rows[1].token === undefined && JSON.stringify(Object.keys(rows[1].subscription)) === '["endpoint","keys"]', rows[1]);
    ok('구독 사건 2건', events().subscribe === 2, events());
    console.log = console.error = () => { };
    try { st = [await post('/api/unsubscribe', { endpoint: 'tokR' }), await post('/api/unsubscribe', { endpoint: 'https://web.push.apple.com/r' }), await post('/api/unsubscribe', {})]; } finally { console.log = L; console.error = E; }
    rows = readSubs();
    ok('해지 창구: 앱 토큰 200(안 지움) · 웹 주소 200(지움) · 주소 없음 400', JSON.stringify(st) === '[200,200,400]' && rows.length === 1 && rows[0].token === 'tokR', { st, rows });
    ok('해지 사건 1건', events().unsubscribe === 1, events());
    srv.close();

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('❌ 시험 중 예외', e); process.exit(1); });
