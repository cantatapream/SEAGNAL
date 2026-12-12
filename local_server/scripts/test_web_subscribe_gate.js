'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/test_web_subscribe_gate.js
 * 역할  : 「웹 구독 받기」 서버 스위치(기본 꺼짐)와 POST /api/subscribe 의 웹 구독 문지기를 고정한다.
 *         ① 스위치가 꺼져 있으면 관리자 열쇠 없는 웹 구독은 거절 ② 켜져 있어도 platform 이 'ios-pwa' 가 아니면 거절
 *         ③ 관리자 열쇠가 있으면 꺼져 있어도 받는다(관리자 먼저 시험) ④ 앱(토큰) 구독은 스위치와 무관 ⑤ 스위치는 관리자만 바꾼다
 * 사용자 2026-12-12: 「3단계 진행」 — 설계 web_push_stage2.design.md §4.3(platform 없는 웹 구독 거절) · §12 답 7(스위치 끈 채 배포 → 실기 → 공개)
 *         ⚠내 해석: 「7 맞아」 = 스위치를 끈 채 배포하고 사용자 기기로 확인한 뒤 켠다 (사용자가 바로잡을 수 있다)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상     : services/web_subscribe_gate.js · routes/push.js(POST /api/subscribe · GET /api/web-subscribe-status · PUT /api/admin/web-subscribe)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사. 네트워크·실제 발송 없음. 시각 의존 없음.
 * [실행] node local_server/scripts/test_web_subscribe_gate.js
 * ============================================================================
 */
const fs = require('fs'), os = require('os'), path = require('path');
const { FILES } = require('../config/server_config');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'webgate-'));
FILES.SUBSCRIPTIONS = path.join(tmp, 'subscriptions.json');
FILES.SUBSCRIBER_EVENTS = path.join(tmp, 'subscriber_events.json');
FILES.WEB_SUBSCRIBE_CONFIG = path.join(tmp, 'web_subscribe_config.json');
// 실제 관리자 인증 모듈 대신 가짜를 끼운다 — 진짜는 열쇠 파일(data/admin_tokens.json)을 쓰고 타이머를 건다(test_promo_admin_guard 와 같은 이유).
//   가짜의 규칙은 실제와 같다: X-Admin-Token 이 맞으면 통과, 아니면 401.
const authPath = require.resolve('../services/admin_auth');
const fakeVerify = (t) => t === 'GOOD';
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: {
    verifyToken: fakeVerify,
    requireAdminToken: (req, res, next) => fakeVerify(req.get('X-Admin-Token') || '') ? next() : res.status(401).json({ code: 'ADMIN_AUTH_REQUIRED' })
} };
const gate = require('../services/web_subscribe_gate');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✅', name); } else { fail++; console.log('  ❌ FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); } };
const KEYS = { p256dh: 'BKx'.padEnd(87, 'a'), auth: 'abcdefghijklmnopqrstuv' };
const rows = () => JSON.parse(fs.readFileSync(FILES.SUBSCRIPTIONS, 'utf8'));

(async () => {
    console.log('\n[1] 스위치 저장');
    ok('파일이 없으면 꺼짐', gate.isOpen() === false);
    gate.setOpen(true);
    ok('켜면 켜짐', gate.isOpen() === true && JSON.parse(fs.readFileSync(FILES.WEB_SUBSCRIBE_CONFIG, 'utf8')).open === true);
    fs.writeFileSync(FILES.WEB_SUBSCRIBE_CONFIG, '{깨짐');
    ok('깨진 파일은 꺼짐(모르면 닫는다)', gate.isOpen() === false);
    gate.setOpen(false);
    ok('끄면 꺼짐', gate.isOpen() === false);
    ok('글자 "true"·1 같은 값은 켜짐으로 치지 않는다', (() => { fs.writeFileSync(FILES.WEB_SUBSCRIBE_CONFIG, '{"open":"true"}'); const a = gate.isOpen(); fs.writeFileSync(FILES.WEB_SUBSCRIBE_CONFIG, '{"open":1}'); return !a && !gate.isOpen(); })());
    gate.setOpen(false);

    console.log('\n[2] 창구');
    const express = require('express');
    const P = require('../routes/push');
    const app = express(); app.use(express.json()); app.use(P);
    const srv = await new Promise(r => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
    const base = `http://127.0.0.1:${srv.address().port}`;
    const call = async (method, p, body, headers) => { const r = await fetch(base + p, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch (_) { } return { status: r.status, body: j }; };
    const L = console.log, E = console.error; console.log = console.error = () => { };
    const token = 'GOOD';
    const web = (n, extra) => Object.assign({ subscription: { endpoint: 'https://web.push.apple.com/' + n, keys: KEYS }, platform: 'ios-pwa', deviceId: 'D' + n }, extra || {});
    let h1, h2, h3, h4, h5, h6, h7, h8, r9, r10, r11, r1, r2, r3, r4, r5, r6, r7, r8, st1, st2, put1, put2, put3, put4;
    try {
        fs.writeFileSync(FILES.SUBSCRIPTIONS, '[]');
        r1 = await call('POST', '/api/subscribe', web(1));                                  // 꺼짐 · 열쇠 없음
        r2 = await call('POST', '/api/subscribe', { token: 'tokA', deviceId: 'A1' });       // 앱
        r3 = await call('POST', '/api/subscribe', web(2), { 'X-Admin-Token': token });      // 꺼짐 · 관리자
        r4 = await call('POST', '/api/subscribe', web(3), { 'X-Admin-Token': 'nope' });     // 꺼짐 · 틀린 열쇠
        st1 = await call('GET', '/api/web-subscribe-status');
        put1 = await call('PUT', '/api/admin/web-subscribe', { open: true });               // 열쇠 없음
        put2 = await call('PUT', '/api/admin/web-subscribe', { open: true }, { 'X-Admin-Token': token });
        st2 = await call('GET', '/api/web-subscribe-status');
        r5 = await call('POST', '/api/subscribe', web(4));                                  // 켜짐 · 열쇠 없음
        r6 = await call('POST', '/api/subscribe', web(5, { platform: undefined }));         // 켜짐 · platform 없음
        r7 = await call('POST', '/api/subscribe', web(6, { platform: 'android' }));         // 켜짐 · 다른 platform
        r8 = await call('POST', '/api/subscribe', web(2));
        // [허용 목록 2026-12-12] 켜짐 + ios-pwa 라고 적어 보내도 주소가 애플 푸시 서버가 아니면 거절
        const hostCase = (ep, hdr) => call('POST', '/api/subscribe', { subscription: { endpoint: ep, keys: KEYS }, platform: 'ios-pwa', deviceId: 'H' }, hdr);
        h1 = await hostCase('https://fcm.googleapis.com/fcm/send/abc');
        h2 = await hostCase('https://push.apple.com.evil.example/abc');
        h3 = await hostCase('https://evilpush.apple.com/abc');
        h4 = await hostCase('https://api.push.apple.com/abc');
        h5 = await hostCase('https://web.push.apple.com:8443/abc');
        h6 = await hostCase('https://fcm.googleapis.com/fcm/send/adm', { 'X-Admin-Token': token });
        h7 = await hostCase('https://user@web.push.apple.com@evil.example/abc');
        h8 = await hostCase('https://evil.example"x.push.apple.com/x');                                  // 켜짐 · 같은 주소 다시(덮어쓰기)
        put3 = await call('PUT', '/api/admin/web-subscribe', { open: 'yes' }, { 'X-Admin-Token': token });
        put4 = await call('PUT', '/api/admin/web-subscribe', { open: false }, { 'X-Admin-Token': token });
        // 스위치를 다시 끈 뒤 — 이미 명단에 있는 주소의 갱신(끄기·해역 변경)은 받고, 새 주소는 막는다(독립 검토 2026-12-12)
        r9 = await call('POST', '/api/subscribe', web(4, { options: { master: false }, zones: ['울산앞바다'] }));
        r10 = await call('POST', '/api/subscribe', web(9));
        r11 = await call('POST', '/api/subscribe', { subscription: { endpoint: 'https://web.push.apple.com/tokA', keys: KEYS }, platform: 'ios-pwa' });   // 앱 줄의 토큰 글자와 겹쳐도 웹 줄이 아니면 새 구독
    } finally { console.log = L; console.error = E; }
    srv.close();
    const saved = rows();
    ok('꺼짐 + 열쇠 없음 → 403 web_subscribe_closed', r1.status === 403 && r1.body.code === 'web_subscribe_closed', r1);
    ok('앱 구독은 스위치와 무관하게 200', r2.status === 200, r2);
    ok('꺼짐 + 관리자 열쇠 → 200(관리자 먼저 시험)', r3.status === 200, r3);
    ok('꺼짐 + 틀린 열쇠 → 403', r4.status === 403, r4);
    ok('상태 창구: 꺼짐 → {open:false}(로그인 없이 읽는다)', st1.status === 200 && st1.body.open === false, st1);
    ok('스위치 바꾸기: 열쇠 없으면 401', put1.status === 401, put1);
    ok('스위치 바꾸기: 관리자 → 켜짐', put2.status === 200 && put2.body.open === true, put2);
    ok('상태 창구: 켜짐 → {open:true}', st2.body.open === true, st2);
    ok('켜짐 + 열쇠 없음 + ios-pwa → 200', r5.status === 200, r5);
    ok('켜짐이어도 platform 이 없으면 400 platform_required', r6.status === 400 && r6.body.code === 'platform_required', r6);
    ok('켜짐이어도 platform 이 ios-pwa 가 아니면 400', r7.status === 400 && r7.body.code === 'platform_required', r7);
    ok('같은 주소를 다시 보내면 200(덮어쓰기)', r8.status === 200, r8);
    const notAllowed = r => r.status === 400 && r.body.code === 'host_not_allowed';
    ok('★켜짐 + ios-pwa 여도 구글 푸시 주소면 400 host_not_allowed', notAllowed(h1), h1);
    ok('★애플 이름을 앞에 붙인 가짜 주소(push.apple.com.evil…) → 400', notAllowed(h2), h2);
    ok('★점 없이 붙인 가짜 주소(evilpush.apple.com) → 400', notAllowed(h3), h3);
    ok('애플 푸시의 다른 하위 주소(api.push.apple.com) → 200', h4.status === 200, h4);
    ok('★포트를 붙인 주소 → 400', notAllowed(h5), h5);
    ok('★관리자 열쇠가 있어도 애플이 아닌 주소는 400(실제 명단에는 애플 주소만)', notAllowed(h6), h6);
    ok('★@ 로 속인 주소 → 400', notAllowed(h7), h7);
    ok('★발송 도구가 다른 호스트로 읽는 주소(따옴표 끼움) → 400', notAllowed(h8), h8);
    ok('거절된 주소는 명단에 한 줄도 없다', !saved.some(s => s.subscription && /googleapis|evil/.test(s.subscription.endpoint)), saved.map(s => s.subscription && s.subscription.endpoint));
    ok('스위치 값이 불리언이 아니면 400', put3.status === 400, put3);
    ok('스위치 끄기', put4.status === 200 && put4.body.open === false && gate.isOpen() === false, put4);
    ok('★다시 꺼짐 + 이미 있는 주소 → 200, 끔·해역이 저장된다(끄기가 서버에 닿는다)', r9.status === 200 && saved.some(s => s.subscription && s.subscription.endpoint === 'https://web.push.apple.com/4' && s.options && s.options.master === false && JSON.stringify(s.zones) === '["울산앞바다"]'), [r9, saved]);
    ok('다시 꺼짐 + 새 주소 → 403', r10.status === 403 && r10.body.code === 'web_subscribe_closed' && r11.status === 403, [r10, r11]);
    ok('저장된 줄: 앱 1 + 웹 3(주소 2·4·애플 하위 주소) — 거절된 것은 저장 안 되고, 같은 주소 2 는 한 줄', saved.length === 4 && saved.filter(s => s.type === 'fcm').length === 1 && saved.filter(s => s.type === 'web').length === 3, saved.map(s => s.type + ':' + (s.token || s.subscription.endpoint)));
    ok('웹 줄에 platform 이 적힌다', saved.filter(s => s.type === 'web').every(s => s.platform === 'ios-pwa'), saved);

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('❌ 시험 중 예외', e); process.exit(1); });
