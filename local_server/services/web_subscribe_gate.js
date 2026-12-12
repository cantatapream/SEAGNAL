/**
 * ============================================================================
 * 파일명: services/web_subscribe_gate.js
 * 역할  : 「웹 구독 받기」 스위치. 아이폰·아이패드 홈 화면 앱이 서버에 웹 푸시를 등록하는 것을 일반 사용자에게 열었는가를
 *         파일 하나({open:boolean})로 기억한다. 기본은 꺼짐 — 꺼져 있으면 관리자 열쇠가 있는 요청만 받는다(관리자 먼저 시험).
 * 사용자 2026-12-12: 「3단계 진행」 (설계 client/js/push/web_push_stage2.design.md §12 답 7 — 스위치를 끈 채 배포 → 실기 확인 → 공개)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : config/server_config.js(FILES.WEB_SUBSCRIBE_CONFIG) · services/atomic_write.js
 *  - 나를 쓰는 곳  : routes/push.js(POST /api/subscribe 문지기 · GET /api/web-subscribe-status · PUT /api/admin/web-subscribe)
 *                    · 시험 scripts/test_web_subscribe_gate.js
 * [로드 순서] 서버 시작 때 routes/push.js 가 불러온다.
 * ============================================================================
 */
'use strict';
const fs = require('fs');
const { FILES } = require('../config/server_config');
const { writeFileAtomic } = require('./atomic_write');

/**
 * 웹 구독 받기가 일반에게 열려 있나.
 * 예: isOpen() → false (파일 없음·깨짐·open 이 true 가 아님)
 * @returns {boolean}
 * [연계] ← routes/push.js — 왜 「모르면 닫는다」: 읽기 실패를 열림으로 읽으면 공개 전에 누구나 웹 구독을 만들 수 있다.
 */
function isOpen() {
    try {
        if (!fs.existsSync(FILES.WEB_SUBSCRIBE_CONFIG)) return false;
        return JSON.parse(fs.readFileSync(FILES.WEB_SUBSCRIBE_CONFIG, 'utf8')).open === true;
    } catch (_) { return false; }
}

/**
 * 스위치를 켜거나 끈다.
 * 예: setOpen(true)
 * @param {boolean} open
 * [연계] ← PUT /api/admin/web-subscribe (관리자만)
 */
function setOpen(open) {
    writeFileAtomic(FILES.WEB_SUBSCRIBE_CONFIG, JSON.stringify({ open: open === true, changedAt: Date.now() }, null, 2));
}

module.exports = { isOpen, setOpen };
