/**
 * ============================================================================
 * 파일명: local_server/routes/screen_error.js
 * 역할  : 사용자 휴대폰 화면에서 난 오류를 받는 주소 하나(POST /api/screen-error). 로그인 없이 받으므로 크기·횟수를 막고 세기만 한다.
 *         받은 값은 services/client_error_log.js 가 시간마다 묶어 세고, 서버 바깥 감시자가 요약으로 받아 가 관리자 앱 분석 화면에 보인다.
 *         [관리자 앱 4-5 — 사용자 「만들어 권고대로」(2026-12-16)]
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/client_error_log.js(record)
 *  - 서버 API      : POST /api/screen-error — 본문 { m 오류 글, f 파일 이름, l 줄, d 기기 번호, k 폰 종류 } (1KB 넘으면 413) → 204
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : server.js(app.use) · 보내는 쪽 client/js/error-report/screen_error_report.js · 검사 scripts/test_watchdog_server_values.js
 * [로드 순서] 서버 코드(require 로 로드) — index2.html 과 무관.
 * ============================================================================
 */
'use strict';
const express = require('express');
const errorLog = require('../services/client_error_log');

const router = express.Router();
const MAX_BYTES = 1024;   // 한 건이 이보다 크면 받지 않는다 — 보내는 쪽은 120자 글과 짧은 칸 몇 개만 싣는다

/**
 * 화면 오류 한 건을 받는다. 답은 늘 본문 없이 — 보내는 쪽은 답을 보지 않는다(받았는지와 무관하게 화면은 그대로).
 * 예: POST /api/screen-error { m:'TypeError: x is undefined', f:'app.js', l:12, d:'dev_…', k:'android' } → 204 · 너무 큼 → 413 · 꼴이 아님 → 400 · 한도 넘음 → 429
 * [연계] ← client/js/error-report/screen_error_report.js / → services/client_error_log.js record
 */
router.post('/api/screen-error', (req, res) => {
    try {
        if (Number(req.get('content-length') || 0) > MAX_BYTES || JSON.stringify(req.body || {}).length > MAX_BYTES) return res.status(413).end();
        const ip = req.get('fly-client-ip') || req.ip || '';
        const r = errorLog.record(req.body, ip);
        res.status(r === 'ok' ? 204 : r === 'limit' ? 429 : 400).end();
    } catch (e) {
        console.warn('[screen_error] 화면 오류 한 건을 세지 못함:', (e && e.message) || e);
        res.status(500).end();
    }
});

module.exports = router;
