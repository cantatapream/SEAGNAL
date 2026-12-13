/**
 * ============================================================================
 * 파일명: local_server/scripts/test_push_self_test.js
 * 역할  : 사용자용 「테스트 알림 받아 보기」(POST /api/push/self-test)를 검사한다.
 *         ★가장 먼저 보는 것 — 명단에 없는 주소·여러 기기·아무 글로는 보낼 수 없는가, 같은 기기를 끝없이 울릴 수 없는가.
 * ----------------------------------------------------------------------------
 * [연계] 시험 대상: services/push_self_test.js · routes/push_self_test.js · server.js(등록 글자)
 *        나를 쓰는 곳: scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사. 임시 폴더만 쓴다 — 실제 FCM·웹 푸시·운영 자료를 건드리지 않는다.
 * [실행] node local_server/scripts/test_push_self_test.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
let pass = 0, fail = 0;
/** 사례 하나. @param {string} name @param {boolean} cond @param {*} [extra] */
function check(name, cond, extra) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + ' ' + (extra === undefined ? '' : JSON.stringify(extra))); } }

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-'));
const cfg = require('../config/server_config');
cfg.FILES.SUBSCRIPTIONS = path.join(TMP, 'subscriptions.json');
const S = require('../services/push_self_test');

const rows = [
    { type: 'fcm', token: 'tokA', options: { master: true } },
    { type: 'fcm', token: 'tokOff', options: { master: false } },
    { type: 'web', platform: 'ios-pwa', subscription: { endpoint: 'https://web.push.apple.com/AAA', keys: { p256dh: 'k', auth: 'a' } }, options: { master: true } },
    { type: 'web', subscription: { endpoint: 'https://fcm.googleapis.com/BBB', keys: { p256dh: 'k', auth: 'a' } }, options: { master: true } },   // ios-pwa 표시 없음(옛 줄)
];
fs.writeFileSync(cfg.FILES.SUBSCRIPTIONS, JSON.stringify(rows));
const before = fs.readFileSync(cfg.FILES.SUBSCRIPTIONS, 'utf8');

/** 가짜 발송 도구 — 부른 기록을 남긴다. @param {object} [r] 돌려줄 결과 */
function fakes(r) {
    const calls = { fcm: [], web: [] };
    return {
        calls,
        deps: (lim, now) => ({
            subsFile: cfg.FILES.SUBSCRIPTIONS, limiter: lim || S.makeLimiter(), now: now || (() => 1000),
            getAdmin: () => ({ apps: [1] }),
            sendFcm: async (admin, msg, ctx) => { calls.fcm.push({ msg, ctx }); return r || { ok: true }; },
            getWebPush: () => ({ fake: true }),
            sendWeb: async (wp, sub, payload, ctx) => { calls.web.push({ sub, payload, ctx }); return r || { ok: true }; },
        }),
    };
}

(async () => {
    console.log('[1] 입력 확인');
    check('token 하나 → 설치 앱', JSON.stringify(S.validate({ token: ' tokA ' })) === JSON.stringify({ ok: true, kind: 'fcm', id: 'tokA' }));
    check('endpoint 하나 → 홈 화면 앱', S.validate({ endpoint: 'https://web.push.apple.com/AAA' }).kind === 'web');
    check('둘 다 보내면 거절', S.validate({ token: 'a', endpoint: 'https://x' }).ok === false);
    check('둘 다 없으면 거절 · 본문 없어도 죽지 않음', !S.validate({}).ok && !S.validate(undefined).ok && !S.validate(null).ok);
    for (const bad of [['t1', 't2'], { $ne: null }, 5, '', '   ']) check('token ' + JSON.stringify(bad) + ' → 거절', S.validate({ token: bad }).ok === false);
    check('endpoint 가 http(비암호)·글자 아님 → 거절', !S.validate({ endpoint: 'http://x' }).ok && !S.validate({ endpoint: ['https://x'] }).ok);
    check('token 4096자 통과 · 4097자 거절', S.validate({ token: 'x'.repeat(4096) }).ok && !S.validate({ token: 'x'.repeat(4097) }).ok);

    console.log('\n[2] 명단 대조 — 명단에 있는 기기 한 대만');
    check('명단에 있는 앱 token → 찾음', S.findSubscriber(rows, { kind: 'fcm', id: 'tokA' }).ok);
    check('명단에 없는 token → not_registered', S.findSubscriber(rows, { kind: 'fcm', id: 'tokZ' }).code === 'not_registered');
    check('「푸시 알림 받기」 끈 기기 → push_off', S.findSubscriber(rows, { kind: 'fcm', id: 'tokOff' }).code === 'push_off');
    check('웹 주소를 token 칸으로 보내도 웹 줄을 찾지 않는다', S.findSubscriber(rows, { kind: 'fcm', id: 'https://web.push.apple.com/AAA' }).ok === false);
    check('ios-pwa 표시 없는 웹 줄은 찾지 않는다', S.findSubscriber(rows, { kind: 'web', id: 'https://fcm.googleapis.com/BBB' }).ok === false);
    check('명단이 배열이 아니어도 죽지 않는다', S.findSubscriber(null, { kind: 'fcm', id: 'tokA' }).ok === false);

    console.log('\n[3] 횟수 — 기기마다 10분에 5번');
    const lim = S.makeLimiter();
    const got = []; for (let i = 0; i < 6; i++) got.push(lim.take('fcm:tokA', 1000 + i).ok);
    check('다섯 번까지 받고 여섯 번째는 거절', JSON.stringify(got) === '[true,true,true,true,true,false]', got);
    check('다른 기기는 따로 센다', lim.take('fcm:tokB', 1010).ok);
    const late = lim.take('fcm:tokA', 1000 + S.WINDOW_MS);
    check('10분이 지나면 다시 받는다', late.ok, late);
    const lim2 = S.makeLimiter(); for (let i = 0; i < 5; i++) lim2.take('k', 0);
    const r6 = lim2.take('k', 60 * 1000);
    check('거절할 때 몇 초 뒤에 되는지 알려 준다(9분 = 540초)', r6.ok === false && r6.retryAfterSec === 540, r6);
    const lim3 = S.makeLimiter(); lim3.take('a', 0); lim3.take('b', 0); lim3.take('c', S.WINDOW_MS + 1);
    check('창 밖 기록은 지워 메모리가 늘지 않는다', lim3.size() === 1, lim3.size());

    console.log('\n[4] 보내는 꼴 — 정해진 문구 한 통');
    const m = S.buildFcmMessage('tokA');
    check('받는 곳은 token 하나(tokens·topic·condition 없음)', m.token === 'tokA' && !('tokens' in m) && !('topic' in m) && !('condition' in m));
    check('제목·본문은 서버가 정한 글', m.notification.title === '테스트 알림입니다' && m.notification.body === S.BODY);
    check('알림 채널을 지정하지 않는다(실제 특보·직접 발송과 같은 기본 채널)', !JSON.stringify(m).includes('channel') && m.android.priority === 'high');
    check('누르면 주소를 열지 않는다(url 없음 — 튜토리얼 화면을 새로 고치지 않게)', !m.data.url && m.data.type === 'self_test');
    const pushSrc = fs.readFileSync(path.join(__dirname, '..', 'routes', 'push.js'), 'utf8');
    check('원본(직접 발송)에도 android priority high · apns-priority 10 이 있다', /android: \{ priority: 'high' \}/.test(pushSrc) && /'apns-priority': '10'/.test(pushSrc));
    check('홈 화면 앱 내용도 정해진 글', JSON.parse(S.buildWebPayload()).title === '테스트 알림입니다');

    console.log('\n[5] 처리 — 요청 하나');
    let f = fakes();
    let o = await S.handle({ token: 'tokA', title: '아무 글', body: '광고' }, f.deps());
    check('명단의 앱 → 200 · 한 통만', o.status === 200 && f.calls.fcm.length === 1 && f.calls.web.length === 0, o);
    check('★요청에 제목·내용을 넣어도 서버 문구로 보낸다', f.calls.fcm[0].msg.notification.title === '테스트 알림입니다' && !JSON.stringify(f.calls.fcm[0].msg).includes('광고'));
    check('받는 곳은 요청한 token 그대로 하나', f.calls.fcm[0].msg.token === 'tokA');
    f = fakes(); o = await S.handle({ token: 'tokZ' }, f.deps());
    check('명단에 없음 → 404 · 아무것도 안 보냄', o.status === 404 && o.body.code === 'not_registered' && f.calls.fcm.length === 0, o);
    f = fakes(); o = await S.handle({ token: 'tokOff' }, f.deps());
    check('알림 끈 기기 → 409 · 안 보냄', o.status === 409 && o.body.code === 'push_off' && f.calls.fcm.length === 0, o);
    f = fakes(); o = await S.handle({ token: ['tokA'] }, f.deps());
    check('잘못된 본문 → 400 · 안 보냄', o.status === 400 && f.calls.fcm.length === 0, o);
    f = fakes(); o = await S.handle({ endpoint: 'https://web.push.apple.com/AAA', keys: { p256dh: 'EVIL', auth: 'EVIL' } }, f.deps());
    check('홈 화면 앱 → 웹으로 한 통', o.status === 200 && f.calls.web.length === 1 && f.calls.fcm.length === 0, o);
    check('★웹은 명단에 저장된 열쇠로 보낸다(요청이 보낸 열쇠는 안 쓴다)', f.calls.web[0].sub.keys.p256dh === 'k');
    f = fakes(); const l4 = S.makeLimiter(); const sts = [];
    for (let i = 0; i < 6; i++) sts.push((await S.handle({ token: 'tokA' }, f.deps(l4))).status);
    check('같은 기기 여섯 번째 → 429 · 다섯 통만 나감', JSON.stringify(sts) === '[200,200,200,200,200,429]' && f.calls.fcm.length === 5, sts);
    f = fakes(); const l5 = S.makeLimiter(); for (let i = 0; i < 6; i++) await S.handle({ token: 'tokZ' }, f.deps(l5));
    check('명단에 없는 요청은 횟수를 쓰지 않는다(남의 횟수를 막을 수 없게)', l5.size() === 0, l5.size());
    f = fakes({ ok: false, dead: true }); o = await S.handle({ token: 'tokA' }, f.deps());
    check('발송 실패 → 502', o.status === 502 && o.body.code === 'send_failed', o);
    f = fakes(); const dNo = Object.assign(f.deps(), { getAdmin: () => ({ apps: [] }) }); o = await S.handle({ token: 'tokA' }, dNo);
    check('FCM 준비 안 됨 → 503 · 안 보냄', o.status === 503 && f.calls.fcm.length === 0, o);
    f = fakes(); const dNw = Object.assign(f.deps(), { getWebPush: () => null }); o = await S.handle({ endpoint: 'https://web.push.apple.com/AAA' }, dNw);
    check('웹 푸시 열쇠 없음 → 503', o.status === 503, o);
    f = fakes(); const dBad = Object.assign(f.deps(), { subsFile: path.join(TMP, 'none.json') }); o = await S.handle({ token: 'tokA' }, dBad);
    check('명단 파일이 없으면 404(보내지 않음)', o.status === 404 && f.calls.fcm.length === 0, o);
    fs.writeFileSync(path.join(TMP, 'broken.json'), '{깨짐');
    f = fakes(); const dBr = Object.assign(f.deps(), { subsFile: path.join(TMP, 'broken.json') }); o = await S.handle({ token: 'tokA' }, dBr);
    check('명단 파일이 깨져 있으면 500(보내지 않음)', o.status === 500 && f.calls.fcm.length === 0, o);
    check('★명단 파일을 고치지 않는다(읽기만)', fs.readFileSync(cfg.FILES.SUBSCRIPTIONS, 'utf8') === before);
    // 검토 2026-12-13 뒤 더한 것 — 명단을 다시 읽지 않기 · 같은 기기 칸 · 동시에 여러 번
    const sp = path.join(TMP, 'swap.json'), spTmp = path.join(TMP, 'swap.tmp');
    fs.writeFileSync(sp, JSON.stringify(rows));
    f = fakes(); const dSw = Object.assign(f.deps(), { subsFile: sp });
    await S.handle({ token: 'tokA' }, dSw);
    const rf = fs.readFileSync; let reads = 0; fs.readFileSync = function () { reads++; return rf.apply(fs, arguments); };
    for (let i = 0; i < 3; i++) await S.handle({ token: 'tokZ' + i }, dSw);
    fs.readFileSync = rf;
    check('명단 파일이 그대로면 요청마다 다시 읽지 않는다', reads === 0, reads);
    fs.writeFileSync(spTmp, JSON.stringify(rows.filter(r => r.token !== 'tokA'))); fs.renameSync(spTmp, sp);   // 앱 서버가 쓰는 방식(새 파일로 바꿔 끼우기)
    o = await S.handle({ token: 'tokA' }, dSw);
    check('명단 파일이 바뀌면 다시 읽는다(빠진 기기 → 404)', o.status === 404, o);
    f = fakes(); const l6 = S.makeLimiter();
    await S.handle({ token: 'tokA' }, f.deps(l6)); await S.handle({ token: '  tokA  ' }, f.deps(l6));
    check('앞뒤 빈칸만 다른 token 은 같은 기기 칸을 쓴다', l6.size() === 1, l6.size());
    f = fakes(); const l7 = S.makeLimiter();
    const par = (await Promise.all([0, 1, 2, 3, 4, 5, 6].map(() => S.handle({ token: 'tokA' }, f.deps(l7))))).map(x => x.status).sort();
    check('같은 기기에 동시에 일곱 번 → 다섯 통만 나감', JSON.stringify(par) === '[200,200,200,200,200,429,429]' && f.calls.fcm.length === 5, par);

    console.log('\n[6] 서버 라우트 — 실제 express 로 띄워 본다');
    const express = require('express');
    const app = express(); app.use(express.json());
    const route = require('../routes/push_self_test');
    app.use(route);
    const srv = app.listen(0); await new Promise(r => srv.once('listening', r));
    const base = 'http://127.0.0.1:' + srv.address().port;
    const post = async (b) => { const res = await fetch(base + '/api/push/self-test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: res.status, body: await res.json(), ra: res.headers.get('retry-after') }; };
    let rr = await post({ token: 'tokZ' });
    check('명단에 없는 token → 404', rr.status === 404 && rr.body.code === 'not_registered', rr);
    rr = await post({ nothing: 1 });
    check('빈 본문 → 400', rr.status === 400, rr);
    // 횟수가 다 찬 기기 — 발송 도구까지 가지 않고 429 + Retry-After 머리말
    for (let i = 0; i < 5; i++) route._limiter.take('fcm:tokA', Date.now());
    rr = await post({ token: 'tokA' });
    check('횟수 다 참 → 429 · Retry-After 머리말', rr.status === 429 && rr.body.code === 'too_many' && Number(rr.ra) > 0, rr);
    srv.close();
    const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    check('웹 푸시 열쇠(VAPID)가 없으면 웹 발송을 시도하지 않는다(503)', /getWebPush: \(\) => \(\(process\.env\.VAPID_PUBLIC_KEY && process\.env\.VAPID_PRIVATE_KEY\) \? push\.getWebPush\(\) : null\)/.test(fs.readFileSync(path.join(__dirname, '..', 'routes', 'push_self_test.js'), 'utf8')));
    check('server.js 에 라우트가 등록돼 있다', /app\.use\(require\('\.\/routes\/push_self_test'\)\)/.test(serverSrc));
    const routeSrc = fs.readFileSync(path.join(__dirname, '..', 'routes', 'push_self_test.js'), 'utf8');
    check('라우트가 명단 파일에 쓰지 않는다(writeFile 없음)', !/writeFile/.test(routeSrc) && !/writeFile/.test(fs.readFileSync(path.join(__dirname, '..', 'services', 'push_self_test.js'), 'utf8')));

    fs.rmSync(TMP, { recursive: true, force: true });
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
