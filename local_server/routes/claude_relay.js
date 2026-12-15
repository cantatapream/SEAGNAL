/**
 * ============================================================================
 * 파일명: local_server/routes/claude_relay.js
 * 역할  : 관리자 센터 「클로드」 방의 서버 경로 — 화면이 부르는 입구(글 쓰기·결정 답·다시 보내기·현황)와
 *         클라우드 Claude 세션이 부르는 입구(일감 가져가기·진행·끝 보고·보고함)를 연다.
 *         (초보자용: 문만 달아 둔 파일. 일은 services/claude_relay.js 가 한다.)
 * ----------------------------------------------------------------------------
 * [경로] (설계안 services/claude_relay.design.md §6)
 *   관리자 열쇠(X-Admin-Token): GET  /api/admin/claude-relay/state · GET /api/admin/claude-relay/rooms/:id · GET /api/admin/claude-relay/tasks/:id
 *                               POST /api/admin/claude-relay/ask {room?, title?, text} · POST /api/admin/claude-relay/rooms/:id/retry
 *                               POST /api/admin/claude-relay/rooms/:id/close {closed} · POST /api/admin/claude-relay/decisions/:id/answer {choice?, text?}
 *                               POST /api/admin/claude-relay/channel {use:'autorun'|'off'}
 *   자동화 열쇠(X-Automation-Token = NARIYA_AUTOMATION_TOKEN): POST /api/claude-relay/claim {run_id} · POST /api/claude-relay/progress {run_id, text}
 *                               POST /api/claude-relay/done {…} · POST /api/claude-relay/report {task, stage, text, …}
 *   자동화 열쇠 둘 중 하나(위 열쇠 또는 TIDE_YEAR_AUTOMATION_TOKEN): POST /api/claude-relay/tasks {tasks:[…], every_hours?} — 예약 작업 목록 올리기
 *                               POST /api/claude-relay/task-info {items:[{id, about?, session?, text?}]} — 그 목록의 작업을 눌렀을 때 보일 「하는 일」·마지막 실행의 답 글
 *   ⚠지시(글)는 관리자 열쇠로만 만들 수 있다 — 자동화 열쇠는 읽기와 보고만 한다(설계안 §8).
 * [연계]
 *  - 사용하는 파일 : services/claude_relay.js(forDefault) · services/admin_auth.js requireAdminToken
 *                    · services/nariya_pr_merge.js · station_briefing_autofix.js · tide_year_job.js(기존 방의 볼 일 건수만 읽는다 — others)
 *  - 나를 쓰는 곳  : server.js app.use · client/js/admin/admin_claude_relay.js(관리자 화면) · 예약 세션(services/claude_relay.session.md 지침) · 예약 작업 목록을 올리는 예약 작업(설계안 §4 ①)
 *  - 검사          : scripts/test_claude_relay.js
 * [로드 순서] server.js 의 다른 라우트와 같은 자리.
 * ============================================================================
 */
'use strict';
const express = require('express');
const { requireAdminToken } = require('../services/admin_auth');
const Relay = require('../services/claude_relay');

const router = express.Router();
const json = express.json({ limit: '256kb' });
const R = () => Relay.forDefault();
const auto = (req, res, next) => R().requireAutomation(req, res, next);
const tasksKey = (req, res, next) => R().requireTasksKey(req, res, next);

/** 서비스 결과를 응답으로 옮긴다 — {ok:false, status} 면 그 상태 코드로. 예: send(res, {ok:false, status:404, error:'없는 대화방'}) → 404 */
function send(res, r) { res.status(r && r.ok ? 200 : (r && r.status) || 400).json(r); }
/** 경로 처리기를 감싸 예외를 500 으로 바꾼다(조용히 삼키지 않고 콘솔에 남긴다). [연계] ← 아래 모든 경로 */
const wrap = (name, fn) => async (req, res) => {
    try { send(res, await fn(req)); }
    catch (e) { console.error('[claude_relay] ' + name + ' 실패:', e && e.message); res.status(500).json({ ok: false, error: String((e && e.message) || e) }); }
};

/**
 * 기존 방(자동반영 · AI 브리핑 · 조석)에 사람이 볼 일이 몇 건인지 — 「클로드」 방에는 건수와 바로 가기만 둔다(설계안 §5: 같은 결정을 두 곳에서 답하면 어긋난다).
 * 세지 못한 방은 pending:null — 화면이 「확인 못 함」으로 보인다(0건처럼 보이면 안 된다).
 * 예: others() → [{name:'자동반영', screen:'ai.chatbot.autorun', pending:1}, {name:'AI 브리핑', screen:'ai.briefing', pending:0}, {name:'조석', screen:'tide', pending:null}]
 * @returns {Array<{name:string, screen:string, pending:number|null}>} [연계] ← GET …/state → client admin_claude_relay.js tasksHtml · screen 은 push_open.js adminPlan 의 화면 열쇠
 */
function others() {
    const rows = [
        ['자동반영', 'ai.chatbot.autorun', () => require('../services/nariya_pr_merge').list().counts.needs_human],
        ['AI 브리핑', 'ai.briefing', () => { const s = require('../services/station_briefing_autofix').forDefault().status(); return s.openDecisions + s.counts.needs_human; }],
        ['조석', 'tide', () => require('../services/tide_year_job').get().status({ only: 'badge' }).badge.length],
    ];
    return rows.map(([name, screen, count]) => {
        let pending = null;
        try { const n = count(); if (Number.isInteger(n)) pending = n; } catch (e) { console.warn('[claude_relay] ' + name + ' 방의 볼 일 건수를 세지 못함:', e && e.message); }
        return { name, screen, pending };
    });
}

// ── 관리자 화면 ─────────────────────────────────────────────────────────────
router.get('/api/admin/claude-relay/state', requireAdminToken, wrap('state', () => Object.assign(R().view(), { others: others() })));
router.get('/api/admin/claude-relay/rooms/:id', requireAdminToken, wrap('room', (req) => R().roomView(req.params.id)));
router.get('/api/admin/claude-relay/tasks/:id', requireAdminToken, wrap('task', (req) => R().taskView(req.params.id)));
router.post('/api/admin/claude-relay/ask', requireAdminToken, json, wrap('ask', (req) => R().ask(req.body)));
router.post('/api/admin/claude-relay/rooms/:id/retry', requireAdminToken, wrap('retry', (req) => R().retry(req.params.id)));
router.post('/api/admin/claude-relay/rooms/:id/close', requireAdminToken, json, wrap('close', (req) => R().closeRoom(req.params.id, (req.body || {}).closed)));
router.post('/api/admin/claude-relay/decisions/:id/answer', requireAdminToken, json, wrap('answer', (req) => R().answer(req.params.id, req.body || {})));
router.post('/api/admin/claude-relay/channel', requireAdminToken, json, wrap('channel', (req) => R().setChannel((req.body || {}).use)));

// ── 클라우드 세션 ───────────────────────────────────────────────────────────
router.post('/api/claude-relay/claim', auto, json, wrap('claim', (req) => R().claim(req.body)));
router.post('/api/claude-relay/progress', auto, json, wrap('progress', (req) => R().progress(req.body)));
router.post('/api/claude-relay/done', auto, json, wrap('done', (req) => R().done(req.body)));
router.post('/api/claude-relay/report', auto, json, wrap('report', (req) => R().report(req.body)));
// 예약 작업 목록 — 목록을 읽을 수 있는 쪽(프로젝트의 예약 작업)이 주기마다 올린다. 이 문만 조석 열쇠도 받는다(services requireTasksKey).
router.post('/api/claude-relay/tasks', tasksKey, json, wrap('tasks', (req) => R().uploadTasks(req.body)));
// 작업을 눌렀을 때 펼쳐 보일 것(하는 일·마지막 실행의 답 글) — 목록을 올린 쪽이 서버 응답의 need 를 보고 없는 것만 올린다.
router.post('/api/claude-relay/task-info', tasksKey, json, wrap('task-info', (req) => R().uploadTaskInfo(req.body)));

module.exports = router;
