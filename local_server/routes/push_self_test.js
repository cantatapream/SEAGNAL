/**
 * ============================================================================
 * 파일명: routes/push_self_test.js
 * 역할  : POST /api/push/self-test — 사용자가 자기 휴대폰 한 대에만 「테스트 알림」 한 통을 받아 본다(튜토리얼 ② 특보 알림 단계).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/push_self_test.js(확인·명단 대조·횟수·발송) · config/server_config.js(FILES.SUBSCRIPTIONS)
 *                    · services/firebase_admin_lazy.js(getAdmin) · routes/push.js(_sendFcmPart · _sendWebPushPart · getWebPush · _maskTok — 부를 때 읽는다)
 *  - 서버 API      : POST /api/push/self-test  본문 {token} 또는 {endpoint}
 *                    → 200 {success:true} · 400 bad_request · 404 not_registered · 409 push_off · 429 too_many(retryAfterSec) · 502 send_failed · 503 unavailable
 *  - 나를 쓰는 곳  : server.js(app.use) · 화면 client/js/onboarding/tutorial_zone.js selfTestSend
 * [로드 순서] server.js 에서 routes/push_test.js 다음에 붙인다.
 * [왜 routes/push.js 에 넣지 않았나] 그 파일은 웹 푸시 작업이 함께 고치는 곳이다(⚠경합위험) — 새 파일로 떼고, 그 파일이 이미 내보내는 발송 함수만 쓴다.
 * [인증] 없다 — 누구나 부를 수 있다. 대신 서비스가 ①명단에 있는 기기만 ②정해진 문구만 ③10분에 5번까지로 막는다(services/push_self_test.js 머리말).
 * ============================================================================
 */
'use strict';

const express = require('express');
const router = express.Router();
const { FILES } = require('../config/server_config');
const selfTest = require('../services/push_self_test');

const limiter = selfTest.makeLimiter();     // 서버에 하나 — 기기마다 10분에 5번

router.post('/api/push/self-test', async (req, res) => {
    try {
        const push = require('./push');      // 부를 때 읽는다(서버가 뜬 뒤) — 서로 물고 읽는 것을 피하려고
        const out = await selfTest.handle(req.body, {
            subsFile: FILES.SUBSCRIPTIONS,
            limiter,
            getAdmin: () => require('../services/firebase_admin_lazy').getAdmin(),
            sendFcm: push._sendFcmPart,
            // 웹 푸시 열쇠(VAPID)가 없으면 「보낼 수 없음」(503) — push.getWebPush 는 열쇠가 없어도 모듈을 돌려줘,
            //   그대로 두면 재시도까지 최대 약 30초 기다린 뒤 502 가 난다(검토 2026-12-13)
            getWebPush: () => ((process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) ? push.getWebPush() : null),
            sendWeb: push._sendWebPushPart,
            mask: push._maskTok,
        });
        if (out.status === 429 && out.body.retryAfterSec) res.set('Retry-After', String(out.body.retryAfterSec));
        res.status(out.status).json(out.body);
    } catch (e) {
        console.error('[Push/self-test] 처리 오류:', e && e.message);
        res.status(500).json({ success: false, code: 'server_error', error: '잠시 뒤에 다시 해 보세요.' });
    }
});

module.exports = router;
module.exports._limiter = limiter;   // 시험용
