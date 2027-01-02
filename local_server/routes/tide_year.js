/**
 * ============================================================================
 * 파일명: local_server/routes/tide_year.js
 * 역할  : 관리자 센터 「조석」 탭의 서버 경로 — 다음 해 조석 1년치 수집 시작·멈춤·상태와, 검토 세션이 원자료를 받고 결과를 보고하는 경로.
 *         (초보자용: 화면 버튼과 클라우드 세션이 부르는 입구. 일은 services/tide_year_job.js 가 한다.)
 * ----------------------------------------------------------------------------
 * [경로] (설계안 services/tide_year_job.design.md §3-4·§9-8·§9-11)
 *   관리자 열쇠(X-Admin-Token): GET  /api/admin/tide-year/status[?only=badge] · POST /api/admin/tide-year/start {year, only?:조류예보만}
 *                               POST /api/admin/tide-year/stop · POST /api/admin/tide-year/review {round, force?}
 *   자동화 열쇠(X-Automation-Token = TIDE_YEAR_AUTOMATION_TOKEN 만 — AI 챗봇 자동 반영 열쇠는 안 통한다):
 *                               GET  /api/tide-year/files · GET /api/tide-year/file?path= · POST /api/tide-year/claim · POST /api/tide-year/review-result
 * [연계]
 *  - 사용하는 파일 : services/tide_year_job.js(get) · services/admin_auth.js requireAdminToken
 *  - 나를 쓰는 곳  : server.js app.use · client/js/admin/admin_tide_year.js(관리자 화면)
 *  - 검사          : scripts/test_tide_year_job.js
 * [로드 순서] server.js 의 다른 라우트와 같은 자리.
 * ============================================================================
 */
'use strict';
const express = require('express');
const { requireAdminToken } = require('../services/admin_auth');
const Job = require('../services/tide_year_job');

const router = express.Router();
router.use('/api/tide-year', express.json({ limit: '1mb' }));

/** 자동화 열쇠 검사 — 틀리면 401. [연계] ← 세션 경로 넷 · services/tide_year_job.js automationOk */
function requireAutomation(req, res, next) {
    if (Job.get().automationOk(req.get('X-Automation-Token'))) return next();
    return res.status(401).json({ ok: false, error: '자동화 열쇠' });
}

router.get('/api/admin/tide-year/status', requireAdminToken, (req, res) => {
    try { res.json(Object.assign({ ok: true }, Job.get().status({ only: req.query.only }))); }
    catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});
router.post('/api/admin/tide-year/start', requireAdminToken, express.json(), (req, res) => {
    const r = Job.get().start((req.body || {}).year, (req.body || {}).only);
    res.status(r.ok ? 200 : (r.status || 400)).json(r);
});
router.post('/api/admin/tide-year/stop', requireAdminToken, (req, res) => res.json(Job.get().stop()));
router.post('/api/admin/tide-year/review', requireAdminToken, express.json(), async (req, res) => {
    const b = req.body || {}, round = +b.round || 1;
    if (![1, 2].includes(round)) return res.status(400).json({ ok: false, error: 'round 는 1·2' });
    const r = await Job.get().fireReview(round, { force: !!b.force });
    if (r.why === 'not_ready') return res.status(409).json({ ok: false, error: `모두 받아 놓은 뒤 검토합니다 — 남은 것: ${r.left.join(', ')}`, left: r.left });
    res.json(Object.assign({ ok: !!r.fired }, r));
});

router.get('/api/tide-year/files', requireAutomation, (req, res) => res.json({ ok: true, year: Job.get().status({ only: 'badge' }).year, files: Job.get().listFiles() }));
router.get('/api/tide-year/file', requireAutomation, (req, res) => {
    const f = Job.get().resolveFile(String(req.query.path || ''));
    if (!f) return res.status(404).json({ ok: false, error: '없는 파일' });
    res.sendFile(f);
});
router.post('/api/tide-year/claim', requireAutomation, (req, res) => {
    const r = Job.get().claim(req.body || {});
    res.status(r.ok ? 200 : (r.status || 400)).json(r);
});
router.post('/api/tide-year/review-result', requireAutomation, (req, res) => {
    const b = req.body || {}, r = Job.get().reviewResult(b);
    // [클로드 방 보고함] 검토 세션의 끝 보고를 한 줄 옮겨 적는다(푸시는 조석 쪽이 이미 한다 — claude_relay.note 는 푸시 없음 · 실패해도 응답은 그대로)
    if (r.ok) require('../services/claude_relay').note('조석 1년치 검토', b.outcome === 'failed' ? 'failed' : 'done', Number(b.year) + '년 ' + Number(b.round) + '차 검토 ' + (b.outcome === 'failed' ? '실패' : '끝') + '.', { pr_url: b.prUrl });
    res.status(r.ok ? 200 : (r.status || 400)).json(r);
});

module.exports = router;
