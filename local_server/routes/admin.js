/**
 * ============================================================================
 * 파일명: routes/admin.js
 * 역할: 관리자 전용 API 라우트 (수집 오류 목록, 점검 모드, 저장소 사용량 등)
 * ============================================================================
 *
 * [설명]
 * 이 파일은 관리자(운영자)가 사용하는 특보 수집/관리 API를 모아놓은 라우터입니다.
 * - CRUD /api/admin/collect-failures → 수집 실패 정보 관리
 * - (2027-01-02 삭제) crawl-status·crawl-toggle·alerts-reset·children-reset·reports·report-collect·reports-collect-all·processed-reports·report-cache·test-alerts·test-cleanup
 *   — 관리자 「특보 수집 테스트」의 서버 쪽. 까닭은 아래 「[삭제 2027-01-02] 관리자 특보 수집 테스트」 기록.
 * - GET /api/admin/comment-author/:commentId → 댓글 작성자 기기 번호(댓글 신고 「작성자 차단」용)
 * - GET /api/admin/disk-usage → 서버 디스크(Fly 볼륨) 사용량·종류별 크기(?only=summary — 「저장소」 탭 80% 뱃지)
 * - GET /api/admin/storage-usage → Cloudinary·Google Cloud Storage 사용량
 *
 * [연계 파일]
 * - services/disk_usage.js → 서버 디스크 재기·80% 푸시
 * - weather_alerts_crawler.js → 특보 파일 경로(CONFIG.OUTPUT_FILE — 「재시도 중」 목록이 읽는다)
 * - report_alert_processor.js → 통보문 원문 가져오기(「재시도 중」 원문 보기)
 *
 * [초보자를 위한 안내]
 * 특보 상태와 푸시는 통보문 묶음(services/bulletin_live)이 맡는다 — 이 파일에는 특보를 사람이 바꾸거나 수집을 멈추는 주소가 없다(2027-01-02 삭제).
 * 특보 상태를 사람이 바꾸는 일은 「통보문 관찰 → ⚠ 관리자 확인 필요」(services/bulletin_admin_decide.js)가 맡는다.
 * ============================================================================
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const https = require('https');
const { DATA_DIR } = require('../config/server_config');
const { writeFileAtomic } = require('../services/atomic_write');

// [관리자 인증] Phase 4-A 보안 강화 — 토큰 기반 인증
//   - issueToken: 비밀번호 검증 후 토큰 발급 (POST /api/admin/login)
//   - verifyPassword: 비밀번호 직접 검증 (점검 우회용, 토큰 없음)
//   - requireAdminToken: X-Admin-Token 헤더 검증 미들웨어
const adminAuth = require('../services/admin_auth');

// 외부 모듈 (server.js와 동일 레벨)
const weatherAlertsCrawler = require('../weather_alerts_crawler');
const reportProcessor = require('../report_alert_processor');
// [삭제 2027-01-02] dmdw_push_sender · ai_report_parser · push_sender · scheduler require — 「특보 수집 테스트」 주소들과 함께 쓰는 곳이 없어졌다(아래 삭제 기록).
//   네 모듈은 다른 곳이 그대로 불러온다(server.js·weather_alerts_crawler·report_alert_processor·bulletin_live) — 불러오는 차례·동작은 달라지지 않는다.
// [삭제 2027-01-02] MMIS 특보 수집기(marine_warning_crawler) require — 의심 사례 창구 두 개와 함께 없앴다(아래 「의심 사례 결정 API」 자리).
// [관리자 푸시] 독립 서비스 모듈 (순환 참조 방지)
const { sendAdminPush } = require('../services/admin_push');

// ============================================================================
// 관리자 인증 — 로그인 / 점검 우회 (Phase 4-A)
// ============================================================================
//
// [중요] 이 두 엔드포인트는 인증 미들웨어 적용 이전에 등록해야 합니다.
//        - login : 인증을 받는 곳 (당연히 인증 면제)
//        - maintenance-bypass-verify : 점검 화면에서 일회성 검증 (토큰 발급 안 함)
//        나머지 /api/admin/* 라우트는 본 블록 아래쪽에서 requireAdminToken
//        미들웨어가 일괄 적용됩니다.

/**
 * POST /api/admin/login
 * 본문: { password: string, longTerm?: boolean }
 * 응답: 200 { token, expiresAt }    실패 시 401 { error }
 *
 * longTerm=true (체크박스 "비밀번호 저장") → 토큰 만료 30일
 * longTerm=false (기본) → 토큰 만료 24시간
 *
 * 클라이언트는 응답의 token 을 sessionStorage(또는 localStorage)에 저장하고,
 * 이후 모든 admin API 호출에 X-Admin-Token 헤더로 동봉합니다.
 */
router.post('/api/admin/login', (req, res) => {
    const { password, longTerm } = req.body || {};
    const result = adminAuth.issueToken(password, !!longTerm);
    if (!result) {
        return res.status(401).json({ error: '비밀번호가 일치하지 않습니다.' });
    }
    res.json(result);
});

/**
 * POST /api/admin/maintenance-bypass-verify
 * 본문: { password: string }
 * 응답: 200 { ok: true }    실패 시 401 { error }
 *
 * 점검 화면에서 관리자가 "10회 클릭 → 비밀번호 입력"으로 우회 진입할 때 사용.
 * 토큰을 발급하지 않고 일회성 검증만 수행 (sessionStorage 의 maintenance_bypass
 * 플래그는 클라이언트가 직접 설정).
 */
router.post('/api/admin/maintenance-bypass-verify', (req, res) => {
    const { password } = req.body || {};
    if (adminAuth.verifyPassword(password)) {
        return res.json({ ok: true });
    }
    return res.status(401).json({ error: '비밀번호가 일치하지 않습니다.' });
});

// ============================================================================
// 인증 미들웨어 적용 — 이 라인 이후 등록되는 /api/admin/* 라우트는 토큰 필요
// ============================================================================
router.use('/api/admin', adminAuth.requireAdminToken);

/**
 * POST /api/admin/download-ticket — 파일 내려받기용 「한 번 쓰는 표」를 준다(5분 · 1회).
 * 통계 CSV 는 브라우저로 주소를 열어 받는데, 그 주소에는 관리자 열쇠(머리글)를 붙일 수 없다. 그래서 표를 받아 주소 끝에 ?ticket= 으로 붙인다.
 * 예: POST /api/admin/download-ticket → { ticket: 'a3f0…' } → GET /api/stats/usage/csv?period=daily&ticket=a3f0…
 * [연계] services/admin_auth.js issueDownloadTicket · requireAdminTokenOrTicket ← client/js/admin/admin_collect.js _usageCsvScopePopup (2026-12-14)
 */
router.post('/api/admin/download-ticket', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ticket: adminAuth.issueDownloadTicket() });
});

const COLLECT_FAILURES_FILE = path.join(DATA_DIR, 'collect_failures.json');
const MAINTENANCE_FILE = path.join(DATA_DIR, 'maintenance_config.json');
const WORK_MODE_FILE = path.join(DATA_DIR, 'work_mode_config.json');
// [관리자 기기 등록] 관리자 푸시 알림을 받을 기기 목록 (subscriptions.json과 완전 별도)
const ADMIN_DEVICES_FILE = path.join(DATA_DIR, 'admin_devices.json');
// [검토 필요 통보문] "내용 없음" 통보문 등 자동 처리 불가 통보문 저장
const REVIEW_NEEDED_FILE = path.join(DATA_DIR, 'review_needed.json');

/**
 * 댓글을 쓴 기기 찾기 — 관리자 「제보 관리 → 댓글 신고 → 작성자 차단」이 실제로 차단하려면 작성자 기기 번호가 있어야 한다.
 *   (2026-12-07: 그 버튼이 댓글만 지우고 차단은 하지 않았다. 신고 기록에는 작성자 기기 번호가 없고 댓글 파일에만 있다.)
 * 예: GET /api/admin/comment-author/c_1733_1234 → { deviceId: 'abc…' } · 댓글이 없으면 404
 * @returns {{deviceId:string}}
 * [연계] ← client/js/admin/admin_report.js _processCommentReport('…','blocked') / 자료: data/comments.json(routes/comment.js 가 쓴다)
 *        인증: 위 router.use('/api/admin', requireAdminToken) — 기기 번호는 관리자에게만 준다.
 */
router.get('/api/admin/comment-author/:commentId', (req, res) => {
    try {
        const file = path.join(DATA_DIR, 'comments.json');
        const list = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8') || '[]') : [];
        const c = list.find((x) => String(x.id) === String(req.params.commentId));
        if (!c || !c.deviceId) return res.status(404).json({ error: '그 댓글(또는 작성자 기기)을 찾지 못했습니다.' });
        res.json({ deviceId: String(c.deviceId) });
    } catch (e) {
        console.error('[Admin] comment-author 조회 실패:', e && e.message);
        res.status(500).json({ error: '조회 실패: ' + (e && e.message) });
    }
});

// [삭제 2027-01-02] 관리자 「특보 수집 테스트」의 서버 쪽 — 사용자 「1 특보수집테스트 제거」.
//   그 창(client/js/admin/admin_collect.js openAlertTestModal)을 여는 단추가 이미 없어 화면에서는 부를 길이 없었는데, 주소는 살아 있었다:
//     GET  /api/admin/crawl-status · POST /api/admin/crawl-toggle   — 「크롤링 정지」. 켜면 통보문 수집(scheduler.runWarningCycle 의 bulletinWatch)까지 멈췄다.
//     POST /api/admin/alerts-reset                                   — 특보 파일을 빈 것으로 덮어썼다.
//     POST /api/admin/children-reset                                 — 자식 해역을 비우고 옛 중복 방지 기록을 지웠다(옛 「다시 보내기」용 — 통보문 기준에서는 작동 안 함).
//     GET  /api/admin/reports · POST /api/admin/report-collect · POST /api/admin/reports-collect-all
//                                                                    — 옛 1세대 방식(AI 해석)으로 바뀜을 계산. report-collect 는 전체 사용자에게 실제 푸시를 보내고 특보 파일을 옛 꼴로 덮어썼다.
//     GET  /api/admin/processed-reports · /api/admin/report-cache/:id · /api/admin/test-alerts · POST /api/admin/test-cleanup — 그 창의 조회·시험 장부.
//   특보 상태·푸시는 통보문 묶음(services/bulletin_live) 하나가 맡는다. 통보문 수집을 끄는 길은 환경 값 BULLETIN_WATCH_DISABLE=1 (services/bulletin_watch.js).
//   scheduler 의 crawlPaused 변수와 getCrawlPaused·setCrawlPaused 는 그대로 뒀다(통보문 쪽 파일 — 이제 부르는 곳이 없다).

// ============================================================================
// 수집 실패 정보 관리
// ============================================================================

router.get('/api/admin/collect-failures', (req, res) => {
    try {
        let data = [];
        if (fs.existsSync(COLLECT_FAILURES_FILE)) {
            data = JSON.parse(fs.readFileSync(COLLECT_FAILURES_FILE, 'utf8')) || [];
        }

        // 정렬: failedAt 역순 (최신 실패가 위)
        data.sort((a, b) => {
            const ta = new Date(a.failedAt || 0).getTime();
            const tb = new Date(b.failedAt || 0).getTime();
            return tb - ta;
        });

        // 페이지네이션 (쿼리에 page 가 있을 때만 새 응답 포맷)
        // - 하위호환: page 가 없으면 기존처럼 raw array 반환
        const hasPageQuery = Object.prototype.hasOwnProperty.call(req.query, 'page');
        if (!hasPageQuery) return res.json(data);

        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 30));
        const total = data.length;
        const totalPages = Math.max(1, Math.ceil(total / limit));
        const start = (page - 1) * limit;
        const pageData = data.slice(start, start + limit);

        res.json({
            data: pageData,
            pagination: { page, limit, total, totalPages }
        });
    } catch (e) {
        if (Object.prototype.hasOwnProperty.call(req.query, 'page')) {
            return res.json({ data: [], pagination: { page: 1, limit: 30, total: 0, totalPages: 1 } });
        }
        res.json([]);
    }
});

/**
 * [POST /api/admin/collect-failures]
 * 데이터 수집 실패 이벤트 1건을 COLLECT_FAILURES_FILE 에 추가.
 * scheduler / collector 가 통보문 수집 실패 시 자동 호출 — 운영자가
 * 관리자 화면에서 누적 실패 목록 확인하여 재수집 트리거.
 */
router.post('/api/admin/collect-failures', async (req, res) => {
    try {
        const { reportId, title, error, retriesUsed } = req.body;
        let failures = [];
        if (fs.existsSync(COLLECT_FAILURES_FILE)) {
            try { failures = JSON.parse(fs.readFileSync(COLLECT_FAILURES_FILE, 'utf8')); } catch (e) { failures = []; }
        }
        // 중복 저장 방지: 이미 같은 통보문이 기록되어 있으면 푸시도 발송하지 않음
        if (!failures.some(f => f.reportId === reportId)) {
            failures.push({ reportId, title, error, retriesUsed, failedAt: new Date().toISOString() });
            fs.writeFileSync(COLLECT_FAILURES_FILE, JSON.stringify(failures, null, 2), 'utf8');
            console.log(`[Admin] 수집 실패 기록: ${reportId} (${retriesUsed}회 시도)`);

            // [관리자 푸시] AI 수집 실패 발생 시 등록된 관리자 기기에 알림 발송
            sendAdminPush(
                '⚠️ AI 수집 실패',
                `${title || reportId} - ${retriesUsed}회 시도 후 실패`,
                { adminScreen: 'alert.error-list.fail' }
            ).catch(err => console.error('[Admin] 수집 실패 푸시 발송 오류:', err.message));
        }
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

/**
 * [DELETE /api/admin/collect-failures]
 * 누적된 수집 실패 목록을 모두 비움 — COLLECT_FAILURES_FILE 자체 삭제.
 * 운영자가 관리자 화면의 "초기화" 버튼으로 호출.
 */
router.delete('/api/admin/collect-failures', (req, res) => {
    try {
        if (fs.existsSync(COLLECT_FAILURES_FILE)) fs.unlinkSync(COLLECT_FAILURES_FILE);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============================================================================
// 검토 필요 통보문 관리 (review_needed.json)
// ============================================================================

// [조회] 검토 필요 통보문 목록 반환
//   - 하위호환: ?page= 없으면 기존 raw array (모든 항목, 미정렬) 반환
//   - 페이지네이션 모드(?page=)일 때는 unacknowledged 만 detectedAt 역순으로 정렬해 페이지 분할
router.get('/api/admin/review-needed', (req, res) => {
    try {
        let data = [];
        if (fs.existsSync(REVIEW_NEEDED_FILE)) {
            data = JSON.parse(fs.readFileSync(REVIEW_NEEDED_FILE, 'utf8')) || [];
        }

        const hasPageQuery = Object.prototype.hasOwnProperty.call(req.query, 'page');
        if (!hasPageQuery) return res.json(data);

        // 페이지네이션 모드: 미확인(acknowledged=false) 만 + detectedAt 역순
        const filtered = data.filter(r => !r.acknowledged);
        filtered.sort((a, b) => {
            const ta = new Date(a.detectedAt || 0).getTime();
            const tb = new Date(b.detectedAt || 0).getTime();
            return tb - ta;
        });

        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 30));
        const total = filtered.length;
        const totalPages = Math.max(1, Math.ceil(total / limit));
        const start = (page - 1) * limit;
        const pageData = filtered.slice(start, start + limit);

        res.json({
            data: pageData,
            pagination: { page, limit, total, totalPages }
        });
    } catch (e) {
        if (Object.prototype.hasOwnProperty.call(req.query, 'page')) {
            return res.json({ data: [], pagination: { page: 1, limit: 30, total: 0, totalPages: 1 } });
        }
        res.json([]);
    }
});

// [페이지네이션 전용] 검토 필요(unacknowledged) 통보문만 페이지 단위로 반환
//   - 기존 /api/admin/review-needed 는 raw array(전체, 옛 호출자 하위호환 + 페이지 모드 양쪽)를 유지하고,
//     관리자 화면 페이지네이션은 본 신규 엔드포인트를 사용하도록 분리.
//   - ?page=&limit= 쿼리를 받아 항상 { data, pagination } 포맷으로 응답 (page 가 없어도 1페이지).
//   - acknowledged=false 만 detectedAt 역순 정렬.
router.get('/api/admin/review-needed/pending', (req, res) => {
    try {
        let data = [];
        if (fs.existsSync(REVIEW_NEEDED_FILE)) {
            data = JSON.parse(fs.readFileSync(REVIEW_NEEDED_FILE, 'utf8')) || [];
        }
        const filtered = data.filter(r => !r.acknowledged);
        filtered.sort((a, b) => {
            const ta = new Date(a.detectedAt || 0).getTime();
            const tb = new Date(b.detectedAt || 0).getTime();
            return tb - ta;
        });
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 30));
        const total = filtered.length;
        const totalPages = Math.max(1, Math.ceil(total / limit));
        const start = (page - 1) * limit;
        const pageData = filtered.slice(start, start + limit);
        res.json({
            data: pageData,
            pagination: { page, limit, total, totalPages }
        });
    } catch (e) {
        res.json({ data: [], pagination: { page: 1, limit: 30, total: 0, totalPages: 1 } });
    }
});

// [확인완료] 특정 통보문을 관리자가 확인 처리 (반복 푸시 중단 조건)
router.post('/api/admin/review-needed/acknowledge', (req, res) => {
    try {
        const { reportId } = req.body;
        if (!reportId) return res.status(400).json({ error: 'reportId가 필요합니다.' });

        if (!fs.existsSync(REVIEW_NEEDED_FILE)) return res.json({ success: false, message: '검토 필요 항목 없음' });

        let reviews = JSON.parse(fs.readFileSync(REVIEW_NEEDED_FILE, 'utf8'));
        const target = reviews.find(r => r.reportId === reportId);
        if (target) {
            target.acknowledged = true;
            target.acknowledgedAt = new Date().toISOString();
            fs.writeFileSync(REVIEW_NEEDED_FILE, JSON.stringify(reviews, null, 2), 'utf8');
            console.log(`[Admin] 검토 필요 통보문 확인완료: ${reportId}`);
        }
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// [전체 확인완료] 모든 검토 필요 통보문 확인 처리
router.post('/api/admin/review-needed/acknowledge-all', (req, res) => {
    try {
        if (!fs.existsSync(REVIEW_NEEDED_FILE)) return res.json({ success: true });

        let reviews = JSON.parse(fs.readFileSync(REVIEW_NEEDED_FILE, 'utf8'));
        const now = new Date().toISOString();
        reviews.forEach(r => {
            if (!r.acknowledged) {
                r.acknowledged = true;
                r.acknowledgedAt = now;
            }
        });
        fs.writeFileSync(REVIEW_NEEDED_FILE, JSON.stringify(reviews, null, 2), 'utf8');
        console.log('[Admin] 모든 검토 필요 통보문 확인완료 처리');
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// [삭제] 검토 필요 통보문 전체 삭제 (초기화)
router.delete('/api/admin/review-needed', (req, res) => {
    try {
        if (fs.existsSync(REVIEW_NEEDED_FILE)) fs.unlinkSync(REVIEW_NEEDED_FILE);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============================================================================
// dmdw 자식 해역 크롤러 오류 로그 (dmdw_errors.json)
//  - 모듈: services/dmdw_error_log.js (lazy require — 부담 최소)
//  - 관리자 페이지 "특보 알림 ▸ 특보 수집 오류 ▸ dmdw 오류" 하위 탭에서 사용
// ============================================================================

// [조회] dmdw 오류 목록 (최신순)
router.get('/api/admin/dmdw-errors', (req, res) => {
    try {
        const dmdwErrorLog = require('../services/dmdw_error_log');
        res.json(dmdwErrorLog.listErrors());
    } catch (e) { res.json([]); }
});

// [확인완료] dmdw 오류 1건 확인 처리 (이력은 보존, acknowledged=true 마킹)
router.post('/api/admin/dmdw-errors/:id/acknowledge', (req, res) => {
    try {
        const dmdwErrorLog = require('../services/dmdw_error_log');
        const r = dmdwErrorLog.acknowledgeError(req.params.id, 'manual');
        if (!r.found) return res.status(404).json({ success: false, message: '해당 항목 없음' });
        console.log(`[Admin] dmdw 오류 확인완료: ${req.params.id}`);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// [개별 삭제] dmdw 오류 1건 영구 삭제
router.delete('/api/admin/dmdw-errors/:id', (req, res) => {
    try {
        const dmdwErrorLog = require('../services/dmdw_error_log');
        const r = dmdwErrorLog.deleteError(req.params.id);
        if (!r.found) return res.status(404).json({ success: false, message: '해당 항목 없음' });
        console.log(`[Admin] dmdw 오류 삭제: ${req.params.id}`);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// [전체 삭제] dmdw 오류 전체 초기화
router.delete('/api/admin/dmdw-errors', (req, res) => {
    try {
        const dmdwErrorLog = require('../services/dmdw_error_log');
        dmdwErrorLog.deleteAllErrors();
        console.log('[Admin] dmdw 오류 전체 초기화');
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============================================================================
// Gemini API 키 상태 조회 (공용 클라이언트)
// ============================================================================

// ============================================================================
// 서버 로그 조회 (점검 > "서버로그" 탭) — fly.io 로그 대체. 2일 보관, 기간/레벨/검색 필터.
//   쿼리: from, to ('YYYY-MM-DD HH:mm' KST), level(ALL/ERROR/WARN/INFO), q(검색어), limit
//   (상단 router.use('/api/admin', requireAdminToken) 으로 자동 인증 보호됨)
// ============================================================================
router.get('/api/admin/server-log', (req, res) => {
    try {
        const logger = require('../services/server_logger');
        const result = logger.getLogs({
            from: req.query.from,
            to: req.query.to,
            level: req.query.level,
            q: req.query.q,
            limit: req.query.limit
        });
        res.json(result);
    } catch (e) {
        res.status(500).json({ ok: false, error: e.message });
    }
});

router.get('/api/admin/gemini-status', (req, res) => {
    try {
        const geminiClient = require('../services/gemini_client');
        const keys = geminiClient.getKeysStatus();
        // 관리자 AI 탭 호출량 표시용 사용량 스냅샷(오늘 KST) 동봉
        const usage = (typeof geminiClient.getUsageStats === 'function') ? geminiClient.getUsageStats() : null;
        res.json({ keys, count: keys.length, hasAnyKey: geminiClient.hasAnyKey(), usage });
    } catch (e) {
        console.error('[Admin] gemini-status 조회 오류:', e.message);
        res.status(500).json({ error: e.message });
    }
});

// ============================================================================
// 재시도 대기열 관리 (pendingRetries in weather_alerts.json)
// → AI 분석 실패(429, 빈 양식 등)로 10분/1분 간격 재시도 중인 통보문 목록
// → 관리자가 '특보 수정' 탭에서 수동 반영한 경우 수동으로 대기열에서 제거 필요
// ============================================================================

// [조회] 현재 재시도 대기 중인 통보문 목록
//   - 정렬: firstSeen 오름차순(오래된 것 먼저) — 빨리 처리해야 할 항목이 위로
//   - 하위호환: ?page= 없으면 기존처럼 raw array 반환
router.get('/api/admin/pending-retries', (req, res) => {
    try {
        const outputFile = weatherAlertsCrawler.CONFIG.OUTPUT_FILE;
        const hasPageQuery = Object.prototype.hasOwnProperty.call(req.query, 'page');
        if (!fs.existsSync(outputFile)) {
            if (hasPageQuery) {
                return res.json({ data: [], pagination: { page: 1, limit: 30, total: 0, totalPages: 1 } });
            }
            return res.json([]);
        }
        const fullForm = JSON.parse(fs.readFileSync(outputFile, 'utf8'));
        const pendingRetries = fullForm.pendingRetries || {};
        const now = Date.now();
        const items = Object.keys(pendingRetries).map(reportId => {
            const entry = pendingRetries[reportId];
            const firstSeenMs = entry.firstSeen ? new Date(entry.firstSeen).getTime() : now;
            return {
                reportId,
                title: entry.title || reportId,
                reason: entry.reason || 'EMPTY_CONTENT',
                firstSeen: entry.firstSeen || null,
                lastRetry: entry.lastRetry || null,
                lastNoticeSent: entry.lastNoticeSent || null,
                retryCount: entry.retryCount || 0,
                elapsedMs: now - firstSeenMs
            };
        });
        // 최초 감지 시각 오래된 순 (UX: 빨리 처리해야 할 항목이 위)
        items.sort((a, b) => (a.firstSeen || '').localeCompare(b.firstSeen || ''));

        if (!hasPageQuery) return res.json(items);

        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 30));
        const total = items.length;
        const totalPages = Math.max(1, Math.ceil(total / limit));
        const start = (page - 1) * limit;
        const pageData = items.slice(start, start + limit);

        res.json({
            data: pageData,
            pagination: { page, limit, total, totalPages }
        });
    } catch (e) {
        console.error('[Admin] pending-retries 조회 오류:', e.message);
        res.status(500).json({ error: e.message });
    }
});

// [원문 조회] 특정 통보문의 기상청 원문 텍스트
router.get('/api/admin/pending-retries/:reportId/raw', async (req, res) => {
    try {
        const reportId = req.params.reportId;
        if (!reportId) return res.status(400).json({ error: 'reportId가 필요합니다.' });
        const rawText = await reportProcessor.fetchReportDetail(reportId);
        res.json({ reportId, rawText: rawText || '' });
    } catch (e) {
        console.error('[Admin] 원문 조회 오류:', e.message);
        res.status(500).json({ error: e.message });
    }
});

// [제거] 특정 통보문을 재시도 대기열에서 제거
// → 관리자가 '특보 수정' 탭 등으로 이미 수동 반영한 경우 사용
// → pendingRetries에서 삭제 + processedReportIds에 등록(다음 크롤링에서 재인식 방지)
router.delete('/api/admin/pending-retries/:reportId', (req, res) => {
    try {
        const reportId = req.params.reportId;
        if (!reportId) return res.status(400).json({ error: 'reportId가 필요합니다.' });
        const outputFile = weatherAlertsCrawler.CONFIG.OUTPUT_FILE;
        if (!fs.existsSync(outputFile)) return res.status(404).json({ error: '장부 파일 없음' });
        const fullForm = JSON.parse(fs.readFileSync(outputFile, 'utf8'));
        if (!fullForm.pendingRetries || !fullForm.pendingRetries[reportId]) {
            return res.status(404).json({ error: '대기열에 해당 항목이 없습니다.' });
        }
        // pendingRetries에서 제거
        const removed = fullForm.pendingRetries[reportId];
        delete fullForm.pendingRetries[reportId];
        // processedReportIds에 등록하여 다음 크롤링에서 재인식 방지
        if (!fullForm.processedReportIds) fullForm.processedReportIds = [];
        if (!fullForm.processedReportIds.includes(reportId)) {
            fullForm.processedReportIds.push(reportId);
        }
        fs.writeFileSync(outputFile, JSON.stringify(fullForm, null, 2), 'utf8');
        console.log(`[Admin] 재시도 대기열에서 제거: ${reportId} (${removed.title || ''})`);
        res.json({ success: true, reportId, removedEntry: removed });
    } catch (e) {
        console.error('[Admin] pending-retries 제거 오류:', e.message);
        res.status(500).json({ error: e.message });
    }
});

// [삭제 2026-12-07] POST /api/admin/manual-alert · /api/admin/manual-alert-release(관리자 「특보 수정」 탭 전용 — 수동 특보 등록/해제)
//   — 사용자 「특보수정 … 기능은 삭제」. 부르던 곳은 그 탭뿐이었다(client·local_server·android grep). 특보 상태를 사람이 바꾸는 일은
//   「통보문 관찰 → ⚠ 관리자 확인 필요」(services/bulletin_admin_decide.js)가 맡는다.

// ============================================================================
// 점검 모드 관리
// ============================================================================

/** 점검 모드 상태 조회 (관리자용) */
router.get('/api/admin/maintenance', (req, res) => {
    try {
        if (fs.existsSync(MAINTENANCE_FILE)) {
            const config = JSON.parse(fs.readFileSync(MAINTENANCE_FILE, 'utf8'));
            res.json(config);
        } else {
            res.json({ active: false, title: '', content: '', startedAt: null });
        }
    } catch (e) {
        res.json({ active: false, title: '', content: '', startedAt: null });
    }
});

/** 점검 모드 설정 (시작/종료/내용 변경) */
router.post('/api/admin/maintenance', (req, res) => {
    try {
        const { active, title, content, blockPush, blockedFeatures } = req.body;
        let config = { active: false, title: '', content: '', startedAt: null, startedBy: 'admin', blockPush: true, blockedFeatures: [] };

        if (fs.existsSync(MAINTENANCE_FILE)) {
            try { config = JSON.parse(fs.readFileSync(MAINTENANCE_FILE, 'utf8')); } catch (_) { /* 점검 설정 파일이 없거나 깨졌으면 던진다 — 빈 설정(점검 아님)으로 본다 */ }
        }

        if (typeof active === 'boolean') config.active = active;
        if (typeof title === 'string') config.title = title;
        if (typeof content === 'string') config.content = content;
        if (typeof blockPush === 'boolean') config.blockPush = blockPush;
        // [추가] blockedFeatures 함께 갱신
        //  관리자 화면이 라디오 "전체 차단" 을 선택하고 점검 시작 버튼을 누르면
        //  blockedFeatures: [] 빈 배열이 함께 전송되어 이전에 남아있던 선택값을
        //  비워야 사용자 측 가드(blockedFeatures.length > 0 일 때 차단 화면 스킵)
        //  가 풀려 정상적인 전체 차단 화면이 표시됨.
        if (Array.isArray(blockedFeatures)) config.blockedFeatures = blockedFeatures;

        if (active === true) {
            config.startedAt = new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
        } else if (active === false) {
            config.startedAt = null;
        }

        fs.writeFileSync(MAINTENANCE_FILE, JSON.stringify(config, null, 2), 'utf8');
        console.log(`[Admin] 점검 모드 ${config.active ? '시작' : '종료'}: ${config.title || '(제목 없음)'}`);
        res.json({ success: true, config });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ============================================================================
// 앱 버전 관리
// ============================================================================

// ★2026-11-20 저장 위치를 local_server/data 로 옮겼다(services/app_version_store.js) — 종전 client/app_version.json 은
//   배포 때마다 저장소 값으로 덮여 [적용]한 값이 사라졌다. 사용자 확정: 「적용만으로 끝나게 고쳐놓고 진행하자」.
const appVersionStore = require('../services/app_version_store');

/** 앱 버전 정보 수정 — 관리자 센터 버전 탭 [적용]. 저장 즉시 /api/app-version 이 새 값을 준다. */
router.post('/api/admin/app-version', (req, res) => {
    try {
        const { latestVersion, latestVersionCode, updateMessage } = req.body;

        if (!latestVersion || latestVersionCode === undefined) {
            return res.status(400).json({ error: 'latestVersion과 latestVersionCode는 필수입니다.' });
        }

        const config = appVersionStore.write({
            latestVersion,
            latestVersionCode: parseInt(latestVersionCode, 10),
            updateMessage,
        });
        console.log(`[Admin] 앱 버전 업데이트: v${latestVersion} (code: ${latestVersionCode})`);
        res.json({ success: true, config });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

/** 점검 모드 상태 조회 (일반 사용자용 - 공개 API) */
router.get('/api/maintenance-status', (req, res) => {
    try {
        if (fs.existsSync(MAINTENANCE_FILE)) {
            const config = JSON.parse(fs.readFileSync(MAINTENANCE_FILE, 'utf8'));
            res.json({ active: config.active, title: config.title, content: config.content, blockedFeatures: config.blockedFeatures || [] });
        } else {
            res.json({ active: false });
        }
    } catch (e) {
        res.json({ active: false });
    }
});

// ============================================================================
// 운영 병행 모드 관리
// ============================================================================

const DEFAULT_WORK_MESSAGE = `현재 관리자가 SEA:GNAL의 쾌적한 사용 및 운영을 위하여 기능 개선작업을 진행 중입니다.
작업 중에는 표출 오류, 서버 멈춤 등 기타 문제가 일시적으로 발생할 수 있습니다.
하지만 작업 소요시간은 오래 걸리지 않으니 사용 중 문제가 발생하지 않도록 신속하게 마무리하겠습니다.
이용해주셔서 감사합니다.`;

/**
 * 작업 모드(Work Mode) 설정을 WORK_MODE_FILE 에서 읽기.
 * 작업 모드: 운영자가 일시적으로 알림 발송이나 수집 동작을 멈출 때 사용 (점검 모드).
 * 파일 없거나 파싱 실패 시 기본값(작업 모드 OFF) 반환.
 */
function loadWorkModeConfig() {
    try {
        if (fs.existsSync(WORK_MODE_FILE)) {
            return JSON.parse(fs.readFileSync(WORK_MODE_FILE, 'utf8'));
        }
    } catch (e) { /* 무시 */ }
    return { active: false, content: '', estimatedEnd: '', startedAt: null };
}

/** 운영 병행 모드 상태 조회 (관리자용) */
router.get('/api/admin/work-mode', (req, res) => {
    res.json(loadWorkModeConfig());
});

/** 운영 병행 모드 설정 */
router.post('/api/admin/work-mode', (req, res) => {
    try {
        const { active, content, estimatedEnd } = req.body;
        const config = loadWorkModeConfig();

        if (typeof active === 'boolean') config.active = active;
        if (typeof content === 'string') config.content = content;
        if (typeof estimatedEnd === 'string') config.estimatedEnd = estimatedEnd;

        if (active === true) {
            config.startedAt = new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
        } else if (active === false) {
            config.startedAt = null;
        }

        fs.writeFileSync(WORK_MODE_FILE, JSON.stringify(config, null, 2), 'utf8');
        console.log(`[Admin] 운영 병행 모드 ${config.active ? '시작' : '종료'}`);
        res.json({ success: true, config });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

/** 운영 병행 모드 상태 조회 (공개 API) */
router.get('/api/work-mode-status', (req, res) => {
    const config = loadWorkModeConfig();
    res.json({ active: config.active, content: config.content, estimatedEnd: config.estimatedEnd });
});

// ============================================================================
// 점검 모드 - 선택적 기능 차단
// ============================================================================

/** 점검 모드 설정 (선택적 차단 포함) - 기존 POST 확장 */
router.post('/api/admin/maintenance-features', (req, res) => {
    try {
        const { blockedFeatures } = req.body;
        let config = { active: false, title: '', content: '', startedAt: null, startedBy: 'admin', blockedFeatures: [] };

        if (fs.existsSync(MAINTENANCE_FILE)) {
            try { config = JSON.parse(fs.readFileSync(MAINTENANCE_FILE, 'utf8')); } catch (_) { /* 같은 까닭 — 점검 설정을 못 읽으면 점검 중이 아닌 것으로 본다 */ }
        }

        if (Array.isArray(blockedFeatures)) config.blockedFeatures = blockedFeatures;

        fs.writeFileSync(MAINTENANCE_FILE, JSON.stringify(config, null, 2), 'utf8');
        console.log(`[Admin] 선택적 차단 기능 업데이트: ${(config.blockedFeatures || []).join(', ') || '없음'}`);
        res.json({ success: true, config });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

/** 점검/차단 상태 통합 조회 (공개 API - 기존 maintenance-status 확장) */
router.get('/api/block-status', (req, res) => {
    try {
        let maintenance = { active: false, blockedFeatures: [] };
        if (fs.existsSync(MAINTENANCE_FILE)) {
            const config = JSON.parse(fs.readFileSync(MAINTENANCE_FILE, 'utf8'));
            maintenance = { active: config.active, title: config.title, content: config.content, blockedFeatures: config.blockedFeatures || [] };
        }
        const workMode = loadWorkModeConfig();
        res.json({
            maintenance,
            warningDelay: require('../services/bulletin_live').publicDelay(),   // 특보 확인이 10분 넘게 늦어지면 앱이 기준 시각과 안내를 띄운다(잠그지 않는다 — 사용자 확정 2026-12-27)
            workMode: { active: workMode.active, content: workMode.content, estimatedEnd: workMode.estimatedEnd }
        });
    } catch (e) {
        res.json({ maintenance: { active: false, blockedFeatures: [] }, workMode: { active: false } });
    }
});

// ============================================================================
// 서버 디스크(Fly 볼륨) 사용량 — 관리자 「저장소」 탭 · 80% 뱃지 (2026-11-15 사용자 결정, services/disk_usage.js)
// ============================================================================

/**
 * GET /api/admin/disk-usage — 서버 저장 디스크(local_server/data) 전체·사용·남은 용량·사용률과 종류별 크기.
 *   ?only=summary → 폴더를 훑지 않는 가벼운 응답(관리자 센터를 열 때 「저장소」 탭 N 뱃지용 — warn:true 면 80% 이상).
 * 예: {ok:true, warnPct:80, disk:{total,used,avail,pct:50.6}, warn:false, alert:{alerted:false}, lastCheck:{at,ok,disk}, categories:[{category,bytes,items:[{name,dir,bytes,files}]}]}
 * [연계] services/disk_usage.js(forDefault) · client/js/admin/admin_collect.js renderUnifiedStorageContent·refreshStorageBadge
 */
router.get('/api/admin/disk-usage', (req, res) => {
    try {
        const m = require('../services/disk_usage').forDefault();
        res.set('Cache-Control', 'no-store').json({ ok: true, ...(req.query.only === 'summary' ? m.summary() : m.snapshot()) });
    } catch (e) {
        console.error('[admin] 디스크 사용량 조회 실패:', e && e.message);
        res.status(500).json({ ok: false, error: '디스크 사용량을 재지 못했습니다' });
    }
});

// ============================================================================
// 외부 저장소 사용량 조회 API
// ============================================================================

/**
 * GET /api/admin/storage-usage
 * Cloudinary와 Google Cloud Storage의 사용량을 조회하여 반환합니다.
 *
 * [응답 구조]
 * {
 *   cloudinary: {
 *     available: true/false,          // Cloudinary 설정 여부
 *     storage: { used: bytes, limit: bytes },   // 저장 공간
 *     bandwidth: { used: bytes, limit: bytes },  // 월간 대역폭
 *     resources: number,              // 총 파일 수
 *     error: string (실패 시)
 *   },
 *   gcs: {
 *     available: true/false,          // Google Cloud Storage 설정 여부
 *     storage: { used: bytes, limit: 5368709120 (5GB) },  // 저장 공간
 *     fileCount: number,              // 총 파일 수
 *     latestBackup: string,           // 최근 백업 날짜
 *     promoSlimLatest: string,        // 게시물을 글·사진으로 나눠 올린 마지막 날짜 'YYYY-MM-DD'('' = 아직 없음) — cloud_backup.js promoBackupStatus
 *     promoWholeLatest: string,       // 게시물을 통째로 올린 마지막 날짜(옛 방식 · 나누기에 실패한 날)
 *     promoImages: number,            // 한 번만 올려 둔 게시물 사진 수
 *     promoSlimAgeDays: number|null,  // 마지막으로 나눠 올린 날에서 오늘까지 며칠(2 이상이면 백업이 멈춘 것)
 *     error: string (실패 시)
 *   }
 * }
 *
 * [연계]
 * - services/upload_manager.js → Cloudinary SDK 인스턴스 제공
 * - cloud_backup.js → Google Cloud Storage 버킷 정보
 * - js/admin_collect.js → 관리자 "외부 저장소" 탭에서 이 API를 호출하여 게이지 바 표시
 */
router.get('/api/admin/storage-usage', async (req, res) => {
    const result = {
        cloudinary: { available: false },
        gcs: { available: false }
    };

    // ── Cloudinary 사용량 조회 ──
    // upload_manager.js에서 Cloudinary SDK 인스턴스를 가져와서 Admin API 호출
    try {
        const { getCloudinary } = require('../services/upload_manager');
        const cloudinary = getCloudinary();

        if (cloudinary) {
            // cloudinary.api.usage()는 현재 계정의 저장 공간, 대역폭, 크레딧, 변환 수 등을 반환
            const usage = await cloudinary.api.usage();

            // Cloudinary 무료(Free) 플랜은 바이트 단위 한도(limit)를 0으로 반환하는 경우가 있음
            // 이 경우 알려진 무료 플랜 기본값(25GB)을 사용
            const FREE_LIMIT_BYTES = 25 * 1024 * 1024 * 1024;  // 25 GB
            const storageLimit = usage.storage?.limit || FREE_LIMIT_BYTES;
            const bandwidthLimit = usage.bandwidth?.limit || FREE_LIMIT_BYTES;

            result.cloudinary = {
                available: true,
                storage: {
                    used: usage.storage?.usage || 0,          // 현재 사용 중인 저장 공간 (바이트)
                    limit: storageLimit                        // 저장 한도 (바이트, 무료 플랜 기본 25GB)
                },
                bandwidth: {
                    used: usage.bandwidth?.usage || 0,         // 이번 달 사용한 대역폭 (바이트)
                    limit: bandwidthLimit                      // 월간 대역폭 한도 (바이트, 무료 플랜 기본 25GB)
                },
                // 크레딧 정보: Cloudinary 무료 플랜은 매달 25 크레딧을 제공하며
                // 저장(1GB=1크레딧), 대역폭(1GB=1크레딧), 변환(1000건=1크레딧) 합산으로 소비
                credits: {
                    used: usage.credits?.usage || 0,          // 이번 달 사용한 크레딧 수
                    limit: usage.credits?.limit || 25          // 월간 크레딧 한도 (무료 플랜 기본 25)
                },
                transformations: {
                    used: usage.transformations?.usage || 0,   // 이번 달 변환 횟수
                    limit: usage.transformations?.limit || 25000  // 월간 변환 한도 (무료 플랜 기본 25,000건)
                },
                resources: usage.resources || 0,               // 총 파일(리소스) 수
                plan: usage.plan || 'Free'                     // 현재 플랜 이름
            };
        }
    } catch (e) {
        result.cloudinary = { available: true, error: e.message };
    }

    // ── Google Cloud Storage 사용량 조회 ──
    // cloud_backup.js의 버킷에서 파일 목록을 가져와 크기를 합산
    try {
        const backupKeyPath = path.join(__dirname, '..', '..', 'secrets', 'serviceAccountKey_Backup.json');
        if (fs.existsSync(backupKeyPath)) {
            const { Storage } = require('@google-cloud/storage');
            const keyData = JSON.parse(fs.readFileSync(backupKeyPath, 'utf8'));
            const storage = new Storage({ keyFilename: backupKeyPath, projectId: keyData.project_id });
            const bucket = storage.bucket('seagnal-server-backup');

            // 버킷 내 모든 파일 목록을 조회하여 크기 합산
            const [files] = await bucket.getFiles();
            let totalSize = 0;
            let latestDate = '';
            files.forEach(file => {
                totalSize += parseInt(file.metadata.size || 0);
                // 파일명에서 백업 날짜 추출 (backup_YYYYMMDD/filename.json)
                const match = file.name.match(/backup_(\d{8})/);
                if (match && match[1] > latestDate) {
                    latestDate = match[1];
                }
            });

            // 최근 백업 날짜를 읽기 쉬운 형식으로 변환 (20260402 → 2026-04-02)
            const formattedDate = latestDate
                ? `${latestDate.slice(0, 4)}-${latestDate.slice(4, 6)}-${latestDate.slice(6, 8)}`
                : '-';

            result.gcs = {
                available: true,
                storage: {
                    used: totalSize,                           // 현재 사용 중인 저장 공간 (바이트)
                    limit: 5 * 1024 * 1024 * 1024              // 무료 한도 5GB (바이트)
                },
                fileCount: files.length,                       // 총 파일 수
                latestBackup: formattedDate,                   // 가장 최근 백업 날짜
                // (2026-12-06) 게시물 사본 — 글은 날마다 · 사진은 한 번만(cloud_backup.js backupPromoSplit). 「백업이 돌았다」는 기록이 아니라
                //   버킷에 **지금 실제로 있는** 것을 센다: promoSlimLatest · promoWholeLatest · promoImages · promoSlimAgeDays → 화면 _renderGcsPromoLine
                ...require('../cloud_backup').promoBackupStatus(files.map((f) => f.name))
            };
        }
    } catch (e) {
        result.gcs = { available: true, error: e.message };
    }

    res.json(result);
});

// ============================================================================
// 구독자 zones 정리 (대분류/중분류 제거)
// ============================================================================

/**
 * POST /api/admin/cleanup-subscription-zones
 * 기존 구독자의 zones에서 대분류(동해/서해/남해/제주)와
 * 중분류(동해남부해상, 남해동부해상 등)를 제거하여 소분류만 남김.
 * 대분류/중분류가 포함되면 expandToMinorZones에서 의도하지 않은 해역까지
 * 확장되어 관심해역 외 푸시가 발송되는 버그 방지.
 */
router.post('/api/admin/cleanup-subscription-zones', (req, res) => {
    // 제거 대상: 대분류 4개 + 중분류 7개
    const PARENT_ZONES = new Set([
        '동해', '서해', '남해', '제주',
        '동해남부해상', '동해중부해상', '서해중부해상', '서해남부해상',
        '남해동부해상', '남해서부해상', '제주해역'
    ]);

    const subsFile = path.join(DATA_DIR, 'subscriptions.json');
    try {
        if (!fs.existsSync(subsFile)) {
            return res.json({ success: true, message: '구독자 파일 없음', updated: 0 });
        }
        const subs = JSON.parse(fs.readFileSync(subsFile, 'utf8'));
        if (!Array.isArray(subs)) {
            return res.json({ success: true, message: '구독자 데이터가 배열이 아님', updated: 0 });
        }

        let updatedCount = 0;
        for (const sub of subs) {
            if (!Array.isArray(sub.zones)) continue;
            const before = sub.zones.length;
            // 대분류/중분류 제거, 소분류만 유지
            sub.zones = sub.zones.filter(z => !PARENT_ZONES.has(z));
            if (sub.zones.length !== before) {
                updatedCount++;
            }
        }

        fs.writeFileSync(subsFile, JSON.stringify(subs, null, 2), 'utf8');
        console.log(`[Admin] 구독자 zones 정리 완료: ${updatedCount}명 갱신`);
        res.json({
            success: true,
            message: `구독자 zones 정리 완료`,
            total: subs.length,
            updated: updatedCount
        });
    } catch (e) {
        console.error('[Admin] 구독자 zones 정리 오류:', e.message);
        res.status(500).json({ error: e.message });
    }
});

// ============================================================================
// 구독자 등록표 점검 (죽은 FCM 토큰 가려내기) — 2026-11-18
// ============================================================================
//   GET  /api/admin/subscriber-audit          → 마지막 점검이 언제·어떻게 끝났나
//   POST /api/admin/subscriber-audit {apply}  → 지금 점검. apply=false 면 세기만, true 면 죽은 것 정리.
//   실제 알림은 가지 않는다(FCM 검사 전용 요청).
//   [연계] services/subscriber_audit.js · client/js/admin/admin.js renderSubscriberTab()
router.get('/api/admin/subscriber-audit', (req, res) => {
    res.json(require('../services/subscriber_audit').getStatus());
});
router.post('/api/admin/subscriber-audit', async (req, res) => {
    const result = await require('../services/subscriber_audit')
        .runAudit({ apply: !!(req.body && req.body.apply === true), trigger: 'manual' });
    res.json(result);
});

// ============================================================================
// 관리자 기기 등록/해제 (관리자 전용 푸시 알림 대상 관리)
// ============================================================================
// subscriptions.json(일반 사용자 구독)과 완전 별도로 admin_devices.json 사용.
// 관리자 센터에서 [등록]하면 해당 기기로 수집 오류/검토 필요 푸시 알림을 받을 수 있음.

/**
 * POST /api/admin/register-device
 * 현재 기기를 관리자 푸시 알림 대상으로 등록.
 * body: { token: "FCM토큰" } 또는 { subscription: { endpoint: "..." } }
 */
router.post('/api/admin/register-device', (req, res) => {
    const { token, subscription } = req.body;
    // FCM 토큰 또는 Web Push 구독 정보 중 하나는 필수
    if (!token && !(subscription && subscription.endpoint)) {
        return res.status(400).json({ error: '토큰 또는 구독 정보가 필요합니다.' });
    }

    try {
        let devices = [];
        if (fs.existsSync(ADMIN_DEVICES_FILE)) {
            devices = JSON.parse(fs.readFileSync(ADMIN_DEVICES_FILE, 'utf8'));
        }

        // 등록 기기 식별: FCM이면 토큰, Web Push면 endpoint로 구분
        const deviceId = token || subscription.endpoint;
        const deviceType = token ? 'fcm' : 'web';

        // 이미 등록된 기기인지 확인 (중복 방지)
        const exists = devices.some(d => {
            if (d.type === 'fcm') return d.token === deviceId;
            return d.subscription && d.subscription.endpoint === deviceId;
        });

        if (exists) {
            return res.json({ success: true, message: '이미 등록된 기기입니다.', alreadyRegistered: true });
        }

        // 새 기기 등록
        const newDevice = {
            type: deviceType,
            token: token || undefined,
            subscription: subscription || undefined,
            registeredAt: new Date().toISOString()
        };
        devices.push(newDevice);
        fs.writeFileSync(ADMIN_DEVICES_FILE, JSON.stringify(devices, null, 2), 'utf8');
        console.log(`[Admin] 관리자 기기 등록: ${deviceType} (총 ${devices.length}대)`);
        res.json({ success: true, message: '관리자 기기 등록 완료', totalDevices: devices.length });
    } catch (e) {
        console.error('[Admin] 관리자 기기 등록 오류:', e.message);
        res.status(500).json({ error: e.message });
    }
});

/**
 * POST /api/admin/unregister-device
 * 현재 기기를 관리자 푸시 알림 대상에서 해제.
 * body: { token: "FCM토큰" } 또는 { subscription: { endpoint: "..." } }
 */
router.post('/api/admin/unregister-device', (req, res) => {
    const { token, subscription } = req.body;
    if (!token && !(subscription && subscription.endpoint)) {
        return res.status(400).json({ error: '토큰 또는 구독 정보가 필요합니다.' });
    }

    try {
        let devices = [];
        if (fs.existsSync(ADMIN_DEVICES_FILE)) {
            devices = JSON.parse(fs.readFileSync(ADMIN_DEVICES_FILE, 'utf8'));
        }

        const deviceId = token || subscription.endpoint;
        const before = devices.length;

        // 해당 기기만 목록에서 제거
        devices = devices.filter(d => {
            if (d.type === 'fcm') return d.token !== deviceId;
            return !(d.subscription && d.subscription.endpoint === deviceId);
        });

        fs.writeFileSync(ADMIN_DEVICES_FILE, JSON.stringify(devices, null, 2), 'utf8');
        const removed = before - devices.length;
        console.log(`[Admin] 관리자 기기 해제: ${removed}대 제거 (남은 ${devices.length}대)`);
        res.json({ success: true, message: '관리자 기기 해제 완료', removed, totalDevices: devices.length });
    } catch (e) {
        console.error('[Admin] 관리자 기기 해제 오류:', e.message);
        res.status(500).json({ error: e.message });
    }
});

/**
 * GET /api/admin/device-status
 * 현재 기기가 관리자로 등록되어 있는지 확인.
 * query: ?token=FCM토큰 또는 ?endpoint=WebPush엔드포인트
 */
router.get('/api/admin/device-status', (req, res) => {
    const { token, endpoint } = req.query;
    if (!token && !endpoint) {
        return res.json({ registered: false });
    }

    try {
        let devices = [];
        if (fs.existsSync(ADMIN_DEVICES_FILE)) {
            devices = JSON.parse(fs.readFileSync(ADMIN_DEVICES_FILE, 'utf8'));
        }

        const deviceId = token || endpoint;
        const found = devices.some(d => {
            if (d.type === 'fcm') return d.token === deviceId;
            return d.subscription && d.subscription.endpoint === deviceId;
        });

        res.json({ registered: found, totalDevices: devices.length });
    } catch (e) {
        res.json({ registered: false });
    }
});

// [삭제 2027-01-02] 의심 사례 결정 API — GET /api/admin/marine/suspicious · POST /api/admin/marine/suspicious/decide.
//   MMIS 응답에서 해역이 예고 없이 사라질 때 관리자가 정상/비정상을 고르던 창구다(관리자 센터 「오류 로그」 탭 전용).
//   사용자 「더이상 mmis 수집은 하지않을거야」 — 수집을 멈춰 새 사례가 생기지 않는다. 탭(client admin.js)도 함께 없앴다.
//   통보문 쪽에서 사람이 정하는 일은 「통보문 관찰 → ⚠ 관리자 확인 필요」(routes/bulletin_watch.js · services/bulletin_admin_decide)가 맡는다.

// [삭제 2026-12-07] GET /api/admin/weather-alerts-json(관리자 「장부」 탭 전용) — 사용자 「장부 … 기능은 삭제」. 부르던 곳은 그 탭뿐이었다.

// ============================================================================
// 출입통제구역 폴리곤 편집기 저장 (admin_zone_editor.js)
// ----------------------------------------------------------------------------
//   관리자 센터 "구역 편집" 탭에서 점을 드래그·추가·삭제·곡선화한 결과를
//   client/access_control_zones.json 에 그대로 덮어쓴다. 이 파일은 정적 JSON이라
//   서버 재기동에도 남지만, 실제 운영 배포(Fly.io)는 git 커밋·푸시로만 반영되므로
//   여기 저장은 "로컬 서버에서 바로 확인"용 — 운영 반영은 별도 커밋이 필요하다.
// ============================================================================
const ACCESS_CONTROL_ZONES_FILE = path.join(__dirname, '..', '..', 'client', 'access_control_zones.json');
router.post('/api/admin/access-control-zones', (req, res) => {
    try {
        const body = req.body;
        if (!body || body.type !== 'FeatureCollection' || !Array.isArray(body.features)) {
            return res.status(400).json({ error: 'FeatureCollection 형식이 아닙니다' });
        }
        for (const f of body.features) {
            if (!f || f.type !== 'Feature' || !f.geometry || !f.properties) {
                return res.status(400).json({ error: '올바르지 않은 Feature가 있습니다' });
            }
            const gt = f.geometry.type;
            if (gt !== 'Polygon' && gt !== 'LineString') {
                return res.status(400).json({ error: `지원하지 않는 geometry 타입: ${gt}` });
            }
        }
        writeFileAtomic(ACCESS_CONTROL_ZONES_FILE, JSON.stringify(body, null, 1) + '\n', 'utf8');
        console.log(`[AdminZoneEditor] access_control_zones.json 저장 완료 (${body.features.length}개 구역)`);
        res.json({ success: true, count: body.features.length });
    } catch (e) {
        console.error('[AdminZoneEditor] 저장 실패:', e.message);
        res.status(500).json({ error: e.message });
    }
});

module.exports = router;
