/**
 * ============================================================================
 * 파일명: routes/stats.js
 * 역할: 방문자 통계 및 카운터 API 라우트
 * ============================================================================
 *
 * [설명]
 * 이 파일은 방문자 수를 카운팅하고 통계를 제공하는 API를 관리합니다.
 * - GET /api/visit           → 방문자 카운터 (오늘/전체 방문수 + 자동 증가)
 * - GET /api/stats/visitors  → 날짜별/시간대별 상세 방문 통계 (관리자 대시보드) — 관리자 열쇠 필요(2026-12-14)
 * - GET /api/stats/visitors/csv → 위 통계 CSV — 관리자 열쇠 또는 「한 번 쓰는 내려받기 표」(?ticket=)
 *
 * [연계 파일]
 * - config/server_config.js   → DATA_DIR, FILES 경로 사용
 * - services/visit_queue.js   → 방문 카운트의 메모리 큐 + 5초 비동기 flush
 * - services/device_activity.js → /api/visit 머리글(X-Device-Id 등)로 「어느 폰이 언제 왔나」 기록 (2026-12-14)
 * - services/admin_auth.js    → 통계 조회 주소의 관리자 열쇠·내려받기 표 확인 (2026-12-14)
 * - server.js                 → app.use()로 이 라우터 등록 + 종료 시 flushSync
 *
 * [초보자를 위한 안내]
 * 이 API는 사용자가 앱을 열 때마다 호출되어 방문자 수를 기록합니다.
 * visitors.json 에는 오늘/전체 방문 수가, visitors_stats.json 에는
 * 날짜별/시간대별 상세 통계가 기록됩니다.
 * 방문자 통계는 영구 보관됩니다. (1일 ≈ 150바이트, 10년 ≈ 540KB)
 *
 * [변경 이력 — 2026-05 비동기화]
 *   원래는 매 /api/visit 요청마다 fs.writeFileSync 를 2번(visitors.json 과
 *   visitors_stats.json)호출하여 이벤트 루프를 15~20ms 차단했습니다.
 *   이제는 services/visit_queue.js 의 메모리 큐만 갱신하고, 디스크 쓰기는
 *   백그라운드에서 5초마다 한 번씩 비동기로 묶어서 처리합니다.
 *   응답 본문은 메모리 카운터에서 즉시 읽어 반환하므로, 카운트 즉시성은
 *   기존과 동일합니다(통계 표시 지연 0초). 디스크 반영만 최대 5초 지연됨.
 * ============================================================================
 */

const express = require('express');
const router = express.Router();
const visitQueue = require('../services/visit_queue');
const deviceActivity = require('../services/device_activity');
// 관리자 열쇠 문지기 — 부를 때 불러온다(routes/push.js 와 같은 꼴: 시험이 admin_auth 를 임시 것으로 바꿔 끼울 수 있게)
const requireAdmin = (req, res, next) => require('../services/admin_auth').requireAdminToken(req, res, next);
const requireAdminOrTicket = (req, res, next) => require('../services/admin_auth').requireAdminTokenOrTicket(req, res, next);

// 서버 부팅 시 1회: 디스크에서 초기 상태 로드 + 5초 flush 타이머 시작.
// (visit_queue.init() 자체는 idempotent — 다른 곳에서 또 호출해도 무해)
visitQueue.init();
deviceActivity.init();

// ============================================================================
// API 엔드포인트
// ============================================================================

/**
 * GET /api/visit
 * 방문자 카운터 (오늘/전체 + 자동 증가)
 *
 * 쿼리 파라미터:
 *   inc=false  → 카운트 증가 없이 현재 수치만 조회 (이미 세션 내 방문 기록이 있을 때)
 *   admin=true → 관리자 기기에서 호출. 하루에 1회만 카운트
 *                (오늘 이미 카운트했으면 증가 안 함)
 *   (파라미터 없음) → 일반 사용자 첫 방문. 무조건 카운트 +1
 *
 * 응답 본문 (변경 없음):
 *   { today, total, lastDate, adminLastDate? }
 *   ※ 메모리 큐의 최신값을 즉시 반영하므로, 디스크 flush 가 5초 지연되더라도
 *      클라이언트가 보는 숫자는 즉시 갱신됨.
 */
router.get('/api/visit', (req, res) => {
    try {
        const shouldIncrement = req.query.inc !== 'false';
        const isAdmin = req.query.admin === 'true';
        const now = new Date();
        const kstDate = new Date(now.getTime() + (9 * 60 * 60 * 1000));

        // [2026-12-14] 어느 폰이 왔는지 적는다(방문 수를 올리든 안 올리든) — 「최근 30일 사용자」·「휴면」·시간대 통계의 바탕.
        //   기기 번호는 주소가 아니라 머리글로 받는다(주소는 서버·중간 장비 기록에 남는다). 머리글이 없는 옛 화면은 그냥 지나간다.
        //   [연계] client/js/core/app_init.js updateVisitorStats() → services/device_activity.js touch()
        const deviceId = req.get('X-Device-Id');
        if (deviceId) {
            deviceActivity.touch({
                deviceId,
                kind: req.get('X-Client-Kind'),
                ver: req.get('X-App-Version'),
                isAdmin: req.get('X-Client-Admin') === '1',
                kstDate
            });
        }

        if (!shouldIncrement) {
            // 단순 조회: 메모리 카운터의 현재 스냅샷을 반환.
            return res.json(visitQueue.getVisitorSnapshot());
        }

        // 카운트 증가 모드.

        // 큐에 방문 +1 적용. applyVisit 은 다음 중 하나를 반환:
        //   - 갱신된 snapshot 객체     → 정상 카운트 증가
        //   - null                       → 관리자 모드에서 오늘 이미 카운트한 경우
        const updated = visitQueue.applyVisit({ kstDate, isAdmin });
        if (updated) {
            return res.json(updated);
        }
        // 관리자 중복 카운트 차단된 경우: 현재 메모리 상태를 그대로 반환.
        return res.json(visitQueue.getVisitorSnapshot());
    } catch (e) {
        console.error('방문객 카운트 실패:', e);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

/**
 * GET /api/stats/visitors
 * 날짜별/시간대별 상세 방문 통계 (관리자 대시보드 — admin_collect.js 에서 호출)
 * ★관리자 열쇠(X-Admin-Token)가 있어야 한다(2026-12-14) — 화면의 fetch 래퍼(admin.js)가 붙인다.
 *
 * 응답 본문 (변경 없음):
 *   { [YYYY-MM-DD]: { total, hourly: { [HH]: count } } }
 *   ※ 메모리 큐의 최신 통계를 즉시 반영 — 디스크 flush 보다 빠름.
 */
router.get('/api/stats/visitors', requireAdmin, (req, res) => {
    try {
        res.json(visitQueue.getStatsSnapshot());
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

/**
 * GET /api/stats/visitors/csv
 * 방문자 통계 CSV 다운로드 (Capacitor WebView 호환 — 실제 서버 URL + BOM + Content-Disposition).
 * 쿼리: period=daily|monthly (기본 daily), start/end=YYYY-MM-DD (없으면 전체).
 * ★관리자 열쇠 또는 내려받기 표(?ticket= — POST /api/admin/download-ticket 이 준다)가 있어야 한다(2026-12-14).
 *   브라우저로 여는 주소라 머리글을 못 붙여서 표를 쓴다(services/admin_auth.js requireAdminTokenOrTicket).
 */
router.get('/api/stats/visitors/csv', requireAdminOrTicket, (req, res) => {
    try {
        const stats = visitQueue.getStatsSnapshot() || {};
        const period = req.query.period === 'monthly' ? 'monthly' : 'daily';
        const start = req.query.start || '';
        const end = req.query.end || '';
        const esc = v => '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"';
        const agg = {};
        Object.keys(stats).forEach(d => {
            if (start && d < start) return;
            if (end && d > end) return;
            const bucket = period === 'monthly' ? d.substring(0, 7) : d;
            agg[bucket] = (agg[bucket] || 0) + ((stats[d] && stats[d].total) || 0);
        });
        const rows = [];
        rows.push(esc('SEAGNAL 방문자 통계'));
        rows.push([esc('기간 구분'), esc(period === 'monthly' ? '월별' : '일별')].join(','));
        rows.push([esc('조회 범위'), esc((start || '') + ' ~ ' + (end || ''))].join(','));
        rows.push('');
        rows.push([esc('구간'), esc('방문수')].join(','));
        Object.keys(agg).sort().forEach(b => rows.push([esc(b), esc(agg[b])].join(',')));
        const csv = '﻿' + rows.join('\n');
        const fname = 'seagnal_visitors_' + new Date().toISOString().slice(0, 10) + '.csv';
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="' + encodeURIComponent(fname) + '"');
        res.send(csv);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

module.exports = router;
