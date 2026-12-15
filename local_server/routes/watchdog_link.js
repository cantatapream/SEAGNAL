/**
 * ============================================================================
 * 파일명: local_server/routes/watchdog_link.js
 * 역할  : 서버 바깥 감시자(watchdog/)가 「요즘 얼마나 붐볐나」를 받아 가는 주소 하나.
 *         감시자의 서명이 맞을 때만 시간대별 방문 수 · 요청 수 · 보낸 알림 요약을 내준다.
 *         관리자 화면이나 사용자 앱은 이 주소를 쓰지 않는다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/watchdog_link.js(서명 확인 · 요약 만들기)
 *  - 서버 API      : GET /api/watchdog/summary — 머리말 X-Wd-Time(ms) · X-Wd-Sig(감시자 서명)
 *                    감시자 주소(환경 값 WATCHDOG_URL — fly.toml [env])가 없으면 404(꺼짐), 서명이 안 맞으면 403
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : server.js(app.use) · 부르는 쪽은 watchdog/src/core.mjs pull · 검사 scripts/test_watchdog_link.js
 * [로드 순서] 서버 코드(require 로 로드) — index2.html 과 무관.
 * ============================================================================
 */
'use strict';
const express = require('express');
const { createLink } = require('../services/watchdog_link');

/**
 * 감시자용 라우터를 만든다(검사가 가짜 감시자를 넣을 수 있게 함수로 감쌌다).
 * 예: app.use(createRouter()) → GET /api/watchdog/summary
 * @param {{verify:Function, summary:Function}} [link] 기본은 services/watchdog_link.js createLink()
 * @returns {express.Router}
 * [연계] ← server.js(아래 module.exports) · scripts/test_watchdog_link.js
 */
function createRouter(link = createLink()) {
    const router = express.Router();
    router.get('/api/watchdog/summary', async (req, res) => {
        try {
            const verdict = await link.verify(req.get('X-Wd-Time'), req.get('X-Wd-Sig'), 'GET', '/api/watchdog/summary');
            if (verdict === 'off') return res.status(404).json({ error: 'off' });
            // 까닭(time·sig·nokey)을 그대로 돌려준다 — 감시자 화면이 「왜 못 받았나」를 적을 수 있게. 비밀이 아니다(서명 없이는 어차피 아무것도 못 얻는다)
            if (verdict !== 'ok') return res.status(403).json({ error: verdict });
            res.set('Cache-Control', 'no-store').json(link.summary());
        } catch (e) {
            res.status(500).json({ error: 'summary' });
        }
    });
    return router;
}

module.exports = createRouter();
module.exports.createRouter = createRouter;
