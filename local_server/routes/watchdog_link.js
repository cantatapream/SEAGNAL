/**
 * ============================================================================
 * 파일명: local_server/routes/watchdog_link.js
 * 역할  : 서버 바깥 감시자(watchdog/)와 잇는 주소 둘.
 *         ① 감시자가 「요즘 얼마나 붐볐나」를 받아 가는 주소 — 감시자의 서명이 맞을 때만 시간대별 방문 수 · 요청 수 · 보낸 알림 요약을 내준다.
 *         ② 서버의 공개 열쇠를 내주는 주소 — 서버가 관리자 알림을 관리자 앱으로 넘길 때(services/watchdog_push.js) 붙이는 서명을 감시자가 확인하려고 받아 간다.
 *         관리자 화면이나 사용자 앱은 이 주소들을 쓰지 않는다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/watchdog_link.js(서명 확인 · 요약 만들기) · services/watchdog_push.js(publicKey)
 *  - 서버 API      : GET /api/watchdog/summary — 머리말 X-Wd-Time(ms) · X-Wd-Sig(감시자 서명)
 *                    감시자 주소(환경 값 WATCHDOG_URL — fly.toml [env])가 없으면 404(꺼짐), 서명이 안 맞으면 403
 *                    GET /api/watchdog/pubkey — 누구나. { key: 서버의 공개 열쇠(87자) }. 공개 열쇠는 비밀이 아니다. 꺼져 있으면 404
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : server.js(app.use) · 부르는 쪽은 watchdog/src/core.mjs pull · loadServerKey · 검사 scripts/test_watchdog_link.js · test_watchdog_push.js
 * [로드 순서] 서버 코드(require 로 로드) — index2.html 과 무관.
 * ============================================================================
 */
'use strict';
const express = require('express');
const { createLink } = require('../services/watchdog_link');

/**
 * 감시자용 라우터를 만든다(검사가 가짜 감시자를 넣을 수 있게 함수로 감쌌다).
 * 예: app.use(createRouter()) → GET /api/watchdog/summary · GET /api/watchdog/pubkey
 * @param {{verify:Function, summary:Function}} [link] 기본은 services/watchdog_link.js createLink()
 * @param {{publicKey:Function}} [push] 기본은 services/watchdog_push.js(운영 기본 인스턴스)
 * @returns {express.Router}
 * [연계] ← server.js(아래 module.exports) · scripts/test_watchdog_link.js · test_watchdog_push.js
 */
function createRouter(link = createLink(), push = require('../services/watchdog_push')) {
    const router = express.Router();
    router.get('/api/watchdog/pubkey', (req, res) => {
        try {
            const key = push.publicKey();
            if (!key) return res.status(404).json({ error: 'off' });
            res.set('Cache-Control', 'no-store').json({ key });
        } catch (e) {
            res.status(500).json({ error: 'pubkey' });
        }
    });
    router.get('/api/watchdog/summary', async (req, res) => {
        try {
            const verdict = await link.verify(req.get('X-Wd-Time'), req.get('X-Wd-Sig'), 'GET', '/api/watchdog/summary');
            if (verdict === 'off') return res.status(404).json({ error: 'off' });
            // 까닭(time·sig·nokey)을 그대로 돌려준다 — 감시자 화면이 「왜 못 받았나」를 적을 수 있게. 비밀이 아니다(서명 없이는 어차피 아무것도 못 얻는다)
            if (verdict !== 'ok') return res.status(403).json({ error: verdict });
            res.set('Cache-Control', 'no-store').json(link.summary());
        } catch (e) {
            console.error('[WatchdogLink] 감시자에 줄 요약을 만들지 못함:', (e && e.message) || e);   // 감시자 화면에는 「서버 응답 500」만 보인다 — 까닭은 서버 로그에 남긴다
            res.status(500).json({ error: 'summary' });
        }
    });
    return router;
}

module.exports = createRouter();
module.exports.createRouter = createRouter;
