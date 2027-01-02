/**
 * ============================================================================
 * 파일명: local_server/scripts/test_admin_tidy.js
 * 역할  : 통합 관리자 센터 정리(2026-12-07) 검사 — ①지운 화면 셋(장부·특보 수정·통보문 관찰의 AI 시험)이 다시 생기지 않았나
 *         ②「말과 동작이 다르던」 곳들이 고쳐진 대로 도는가(못 받은 목록을 「없음」으로 그리지 않는다 · 「작성자 차단」이 실제로 차단한다 ·
 *         선택적 차단에 고른 것이 없으면 시작하지 않는다 · 공지 저장은 묻고 잠근다 · 설문은 서버 응답을 보고 말한다).
 * 사용  : node local_server/scripts/test_admin_tidy.js   (서버 불필요 · 운영 자료 안 건드림)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 검사 대상 : client/js/admin/admin.js · admin_report.js · admin_collect.js · admin_survey.js · admin_bulletin_watch.js ·
 *                local_server/routes/admin.js(GET /api/admin/comment-author/:commentId)
 *  - 나를 쓰는 곳 : scripts/refactor/verify_all.sh SUITES
 * ============================================================================
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0, fail = 0;
function ok(name, cond, detail) {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + (detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 300) : '')); }
}

/**
 * admin_report.js 를 가짜 화면 위에서 돌린다(브라우저 없이).
 * 예: const b = bootReport(async (url) => ({ ok:false, status:500 })) → b.el('report-list').innerHTML 로 그려진 글을 본다
 * @param {Function} fetchFn (url, opt) → 가짜 응답  @returns {{ctx:object, el:Function, alerts:string[], calls:Array, appended:Array}}
 */
function bootReport(fetchFn) {
    const els = {}, alerts = [], calls = [], appended = [];
    const el = (id) => (els[id] = els[id] || { id, innerHTML: '', style: {}, textContent: '', value: '', dataset: {}, classList: { add() {}, remove() {} }, remove() { delete els[id]; }, scroll() {} });
    const document = {
        getElementById: (id) => (id in els ? els[id] : (['report-list', 'report-list-pagination', 'comment-report-list', 'comment-report-pagination', 'block-list'].includes(id) ? el(id) : null)),
        querySelectorAll: () => [],
        createElement: () => ({ style: {}, set id(v) { this._id = v; }, get id() { return this._id; }, innerHTML: '', remove() { if (this._id) delete els[this._id]; } }),
        body: { appendChild: (n) => { appended.push(n); if (n._id) els[n._id] = n; }, contains: () => true },
    };
    const win = { alert: (m) => alerts.push(String(m)), confirm: () => true, PaginationHelper: null };
    const ctx = { window: win, document, console: { warn() {}, log() {}, error() {} }, CONFIG: { API_BASE: '' }, setTimeout, alert: win.alert, confirm: (m) => win.confirm(m),
        fetch: async (u, o) => { calls.push({ u: String(u), o: o || {} }); return fetchFn(String(u), o || {}); } };
    vm.createContext(ctx);
    vm.runInContext(read('client/js/admin/admin_report.js') + '\n;this.__t = { _loadCommentReportList, loadBlockList };', ctx);
    return { ctx, el, alerts, calls, appended, win };
}
const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

(async () => {
    const adminJs = read('client/js/admin/admin.js');
    const adminRoute = read('local_server/routes/admin.js');
    const watchJs = read('client/js/admin/admin_bulletin_watch.js');

    console.log('A. 지운 화면 — 장부 · 특보 수정 · 통보문 관찰의 AI 시험');
    {
        ok('특보 관리 위 탭에 「장부」「특보 수정」이 없다', !/id: 'ledger-view'/.test(adminJs) && !/id: 'manual-edit'/.test(adminJs));
        ok('남은 위 탭은 셋(실시간 특보 알림 관리 · 통보문 관찰 · 수집 오류) — 「오류 로그」(MMIS 특보 이상 감지)는 2027-01-02 MMIS 수집을 멈추며 없앰', /id: 'alert-manage'/.test(adminJs) && /id: 'bulletin-watch'/.test(adminJs) && /id: 'error-list'/.test(adminJs) && !/id: 'error-log'/.test(adminJs) && !/renderErrorLogTab|decideSuspicious|marine\/suspicious/.test(adminJs.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
        const goneFns = ['renderLedgerViewTab', 'refreshLedger', 'renderManualInputTab', 'openAddAlertModal', 'openEditAlertModal', 'submitManualAlert', 'deleteManualAlert', 'openManualPushModal', 'sendManualPush'];
        ok('그 화면의 함수가 코드에 남지 않았다', goneFns.every((f) => !new RegExp('\\b' + f + '\\s*(=|\\()').test(adminJs)), goneFns.filter((f) => new RegExp('\\b' + f + '\\s*(=|\\()').test(adminJs)));
        ok('서버 창구도 없다(수동 특보 등록·해제 · 장부 원문)', !/router\.(get|post)\('\/api\/admin\/(manual-alert|manual-alert-release|weather-alerts-json)'/.test(adminRoute));
        ok('통보문 관찰 탭 코드에 시험 칸·버튼이 없다', !/trialBox\(/.test(watchJs) && !/__bwTrial/.test(watchJs) && !/시험 시작/.test(watchJs.replace(/^\s*\*.*$/gm, '')));
        ok('통보문 관찰의 다른 칸은 그대로(통보문 특보 상태 · 관찰기록 · 특보 기록 · 실시간 해석 · 확인 필요 상자) — 기준 바꾸기 버튼은 2027-01-02 없앰', /bw-decide-box/.test(watchJs) && /통보문 특보 상태/.test(watchJs) && /id="bw-source-log"/.test(watchJs) && !/__bwSource\(/.test(watchJs) && /bulletin-watch\/report\.md/.test(watchJs) && /bulletin-compare\/report\.md/.test(watchJs) && /bulletin-ai-live\/report\.md/.test(watchJs));
        ok('서버의 시험 부품은 남아 있다(실시간 해석·관리자 결정이 함께 쓴다)', fs.existsSync(path.join(ROOT, 'local_server/services/bulletin_ai_trial.js')) && /require\('\.\/bulletin_ai_trial'\)/.test(read('local_server/services/bulletin_ai_live.js')));
    }

    console.log('B. 못 받은 목록을 「없음」으로 그리지 않는다(제보 · 댓글 신고 · 차단)');
    {
        const bad = bootReport(async () => json({ error: 'x' }, 500));
        // ★2026-12-08 옛 「기능 제보」 목록(loadReportList)은 「관리자와 대화」(admin_chat.js)로 바뀌어 없어졌다 —
        //   그 화면도 못 받으면 「없음」이 아니라 「불러오지 못했습니다 + [다시 불러오기]」를 그리는지 글로 본다(동작 시험은 test_admin_chat.js 몫이 아니라 화면 글 확인).
        const chatJs = read('client/js/admin/admin_chat.js');
        ok('관리자와 대화: 목록·대화방을 못 받으면 「불러오지 못했습니다」 + [다시 불러오기]', /대화 목록을 불러오지 못했습니다/.test(chatJs) && /대화를 불러오지 못했습니다/.test(chatJs) && (chatJs.match(/다시 불러오기<\/button>/g) || []).length >= 2);
        ok('옛 기능 제보 목록 함수가 남지 않았다', !/\bloadReportList\b|\brenderReportList\b/.test(read('client/js/admin/admin_report.js')));
        await bad.ctx.__t._loadCommentReportList();
        ok('댓글 신고: 서버 오류 → 「불러오지 못했습니다」', /댓글 신고 목록을 불러오지 못했습니다/.test(bad.el('comment-report-list').innerHTML), bad.el('comment-report-list').innerHTML.slice(0, 200));
        await bad.ctx.__t.loadBlockList();
        ok('차단: 서버 오류 → 「불러오지 못했습니다」, 「차단된 사용자가 없습니다」는 아니다', /차단 목록을 불러오지 못했습니다/.test(bad.el('block-list').innerHTML) && !/차단된 사용자가 없습니다/.test(bad.el('block-list').innerHTML));
        const down = bootReport(async () => { throw new Error('Failed to fetch'); });
        await down.ctx.__t.loadBlockList();
        ok('차단: 망 오류도 같다', /불러오지 못했습니다/.test(down.el('block-list').innerHTML) && /Failed to fetch/.test(down.el('block-list').innerHTML));

        const empty = bootReport(async (u) => json(u.includes('/api/blocks') ? { reportBlocks: [], appBlocks: [] } : (u.includes('comment-reports') ? { data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 }, pendingTotal: 0 } : [])));
        await empty.ctx.__t.loadBlockList();
        ok('차단: 정말 0건이면 종전대로 「차단된 사용자가 없습니다」', /차단된 사용자가 없습니다/.test(empty.el('block-list').innerHTML));
        await empty.ctx.__t._loadCommentReportList();
        ok('댓글 신고: 정말 0건이면 실패 글이 아니다', !/불러오지 못했습니다/.test(empty.el('comment-report-list').innerHTML) && empty.el('comment-report-list').innerHTML.length > 0);
        // 실패 → 다시 불러 성공하면 실패 글이 사라진다(깃발이 남지 않는다)
        let n = 0;
        const flip = bootReport(async () => (++n === 1 ? json({}, 500) : json({ reportBlocks: [], appBlocks: [{ deviceId: 'dev-1', reason: '도배', until: 'permanent', createdAt: '2026-12-01' }] })));
        await flip.ctx.__t.loadBlockList();
        await flip.ctx.__t.loadBlockList();
        ok('실패 뒤 다시 불러 성공하면 목록이 그려진다', !/불러오지 못했습니다/.test(flip.el('block-list').innerHTML) && /도배/.test(flip.el('block-list').innerHTML));
    }

    console.log('C. 댓글 신고 「작성자 차단」 — 실제로 차단을 등록한 다음에 댓글을 지운다');
    {
        const report = { id: 'cr_1', commentId: 'c_9', status: 'pending', reason: '욕설', commentNickname: '닉', commentContent: '내용', createdAt: '2026.12.07 10:00' };
        const mk = (authorStatus) => bootReport(async (u, o) => {
            if (u.includes('/api/comment-reports?')) return json({ data: [report], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 }, pendingTotal: 1 });
            if (u.includes('/api/admin/comment-author/')) return authorStatus === 200 ? json({ deviceId: 'dev-author-1' }) : json({ error: '그 댓글(또는 작성자 기기)을 찾지 못했습니다.' }, authorStatus);
            return json({ success: true });
        });
        const b = mk(200);
        await b.ctx.__t._loadCommentReportList();
        b.calls.length = 0;
        await b.win._processCommentReport('cr_1', 'blocked');
        const urls = () => b.calls.map((c) => (c.o.method || 'GET') + ' ' + c.u);
        ok('누르면 먼저 작성자 기기를 관리자 창구에서 받는다', urls()[0] === 'GET /api/admin/comment-author/c_9', urls());
        ok('차단 창이 뜬다(기본 「앱 차단」 + 「댓글까지 막는 것은 앱 차단뿐」 안내) — 이때까지 댓글 삭제·신고 처리는 없다',
            b.appended.length === 1 && /<option value="app" selected>/.test(b.appended[0].innerHTML) && /댓글 쓰기까지 막는 것은 「앱 차단」뿐/.test(b.appended[0].innerHTML) && urls().length === 1, urls());
        // 차단 창에서 [차단] — 사유를 넣고 누른다
        b.el('block-type').value = 'app'; b.el('block-reason').value = '욕설 댓글'; b.el('block-duration').value = '7d';
        await b.win._confirmBlockUser('dev-author-1');
        await new Promise((r) => setTimeout(r, 20));
        const u2 = urls();
        const post = b.calls.find((c) => c.u === '/api/blocks');
        ok('차단이 실제로 등록된다(POST /api/blocks — 작성자 기기·앱 차단·사유·기간)', !!post && post.o.method === 'POST' && JSON.parse(post.o.body).deviceId === 'dev-author-1' && JSON.parse(post.o.body).type === 'app' && JSON.parse(post.o.body).duration === '7d', u2);
        ok('그다음에 댓글 삭제 → 신고를 「차단」으로 처리(순서대로)', u2.indexOf('POST /api/blocks') < u2.indexOf('DELETE /api/comments/c_9') && u2.indexOf('DELETE /api/comments/c_9') < u2.indexOf('PATCH /api/comment-reports/cr_1/status'), u2);

        // 차단 창이 떠 있는 사이 목록이 비어도(다시 받기 실패 등) 붙잡아 둔 댓글 번호로 지운다(독립 검토 2026-12-07)
        const g = mk(200);
        await g.ctx.__t._loadCommentReportList(); g.calls.length = 0;
        await g.win._processCommentReport('cr_1', 'blocked');
        vm.runInContext('_allCommentReports = [];', g.ctx);
        g.el('block-type').value = 'app'; g.el('block-reason').value = '욕설'; g.el('block-duration').value = '1d';
        await g.win._confirmBlockUser('dev-author-1');
        await new Promise((r) => setTimeout(r, 20));
        ok('창이 떠 있는 사이 목록이 비어도 그 댓글을 지운다(신고만 처리되고 댓글이 남지 않는다)', g.calls.some((x) => x.u === '/api/comments/c_9' && x.o.method === 'DELETE'), g.calls.map((x) => x.u));
        // 휴대폰 뒤로가기 — 창을 닫고, 이어 붙인 일도 버린다
        const stack = [];
        const h = mk(200);
        h.win.PopupStack = { push: (id, fn) => stack.push({ id, fn }), remove: () => {} };
        await h.ctx.__t._loadCommentReportList(); h.calls.length = 0;
        await h.win._processCommentReport('cr_1', 'blocked');
        ok('차단 창이 뒤로가기 목록에 오른다', stack.length === 1 && stack[0].id === 'block-user-modal');
        stack[0].fn();
        ok('뒤로가기로 닫으면 이어 붙인 댓글 삭제·신고 처리도 버린다', h.win._blockAfterOk === null && h.ctx.document.getElementById('block-user-modal') === null);

        // 차단 창을 취소하면 아무것도 바뀌지 않는다
        const c = mk(200);
        await c.ctx.__t._loadCommentReportList(); c.calls.length = 0;
        await c.win._processCommentReport('cr_1', 'blocked');
        c.win._blockAfterOk = null;   // [취소] 버튼이 하는 일
        ok('차단 창을 취소하면 댓글 삭제·신고 처리 요청이 나가지 않는다', c.calls.every((x) => !/api\/comments\/|comment-reports\/cr_1/.test(x.u)), c.calls.map((x) => x.u));

        // 작성자를 못 찾으면 알리고 멈춘다
        const d = mk(404);
        await d.ctx.__t._loadCommentReportList(); d.calls.length = 0;
        await d.win._processCommentReport('cr_1', 'blocked');
        ok('작성자 기기를 못 찾으면 알리고 아무것도 바꾸지 않는다', d.alerts.length === 1 && /차단하지 못했습니다/.test(d.alerts[0]) && d.appended.length === 0 && d.calls.length === 1, { a: d.alerts, n: d.calls.length });

        // 「댓글 삭제 후 처리」는 종전대로(차단 창 없이)
        const e = mk(200);
        await e.ctx.__t._loadCommentReportList(); e.calls.length = 0;
        await e.win._processCommentReport('cr_1', 'deleted');
        ok('「댓글 삭제 후 처리」는 종전대로 — 차단 창·차단 등록 없음', e.appended.length === 0 && !e.calls.some((x) => x.u === '/api/blocks') && e.calls.some((x) => x.u === '/api/comments/c_9'), e.calls.map((x) => x.u));

        // 제보 상세의 [사용자 차단]은 종전대로 「제보 차단」이 기본
        const f = mk(200);
        f.win._blockReportUser('dev-x');
        ok('제보 상세에서 연 차단 창은 종전대로(기본 「제보 차단」, 댓글 안내 없음)', !/<option value="app" selected>/.test(f.appended[0].innerHTML) && !/댓글 쓰기까지/.test(f.appended[0].innerHTML));
    }

    console.log('D. 서버 — 댓글 작성자 기기 창구');
    {
        const guardAt = adminRoute.indexOf("router.use('/api/admin', adminAuth.requireAdminToken)");
        const routeAt = adminRoute.indexOf("router.get('/api/admin/comment-author/:commentId'");
        ok('관리자 인증 뒤에 등록돼 있다(기기 번호는 관리자에게만)', guardAt > 0 && routeAt > guardAt);
        const start = adminRoute.indexOf('(req, res) => {', routeAt), end = adminRoute.indexOf('\n});', start);
        const body = adminRoute.slice(start + '(req, res) => {'.length, end);
        const run = (files, id) => {
            let out = { status: 200, body: null };
            const res = { status(c) { out.status = c; return res; }, json(b) { out.body = b; return res; } };
            const fakeFs = { existsSync: (p) => p in files, readFileSync: (p) => files[p] };
            new Function('req', 'res', 'fs', 'path', 'DATA_DIR', 'console', body)({ params: { commentId: id } }, res, fakeFs, path, '/d', { error() {} });
            return out;
        };
        const file = { '/d/comments.json': JSON.stringify([{ id: 'c_1', deviceId: 'dev-A', content: 'x' }, { id: 'c_2', content: '기기 없음' }]) };
        ok('있는 댓글 → 작성자 기기', run(file, 'c_1').body.deviceId === 'dev-A');
        ok('없는 댓글 → 404', run(file, 'c_404').status === 404);
        ok('작성자 기기가 없는 댓글 → 404', run(file, 'c_2').status === 404);
        ok('댓글 파일이 없어도 죽지 않는다 → 404', run({}, 'c_1').status === 404);
        ok('댓글 파일이 깨져 있으면 500(조용히 넘기지 않는다)', run({ '/d/comments.json': '{깨짐' }, 'c_1').status === 500);
    }

    console.log('E. 점검 — 상태를 못 읽으면 「꺼짐」으로 그리지 않는다 · 선택적 차단 0개는 시작하지 않는다');
    {
        const mkCtx = (fetchFn, checkedCount, radio) => {
            const els = {}, alerts = [], confirms = [], calls = [];
            const el = (id) => (els[id] = els[id] || { id, innerHTML: '', value: '', checked: true, style: {} });
            el('maint-title').value = '점검 안내'; el('maint-content').value = '내용';
            const document = { getElementById: (id) => el(id),
                querySelector: (q) => (/maint-block-type/.test(q) ? { value: radio } : null),
                querySelectorAll: (q) => (/maint-feature-cb:checked/.test(q) ? Array.from({ length: checkedCount }, (_, i) => ({ value: 'f' + i })) : []) };
            const win = {};
            const ctx = { window: win, document, console: { warn() {}, log() {}, error() {} }, alert: (m) => alerts.push(String(m)), confirm: (m) => { confirms.push(String(m)); return true; },
                fetch: async (u, o) => { calls.push({ u, o: o || {} }); return fetchFn(u, o || {}); }, setTimeout };
            vm.createContext(ctx);
            const cut = (name, endMark) => { const a = adminJs.indexOf(name); const b = adminJs.indexOf(endMark, a); if (a < 0 || b < 0) throw new Error('코드 조각을 못 찾음: ' + name); return adminJs.slice(a, b); };
            vm.runInContext(cut('window.toggleMaintenanceMode = async function () {', '\n};\n') + '\n};\n' + cut('window.saveBlockedFeatures = async function () {', '\n};\n') + '\n};\n', ctx);
            return { win, alerts, confirms, calls, el };
        };
        const a = mkCtx(async () => json({}, 500), 3, 'all');
        await a.win.toggleMaintenanceMode();
        ok('지금 상태를 못 읽으면(HTTP 500) 바꾸지 않고 알린다', a.alerts.length === 1 && /읽지 못해 바꾸지 않았습니다/.test(a.alerts[0]) && a.calls.length === 1 && a.confirms.length === 0, { al: a.alerts, n: a.calls.length });
        const b = mkCtx(async (u, o) => (o.method === 'POST' ? json({ success: true }) : json({ active: false })), 0, 'selective');
        await b.win.toggleMaintenanceMode();
        ok('「선택적 차단」인데 고른 기능 0개 → 시작하지 않는다(빈 목록은 전체 차단으로 읽힌다)', b.alerts.length === 1 && /고른 기능이 없습니다/.test(b.alerts[0]) && !b.calls.some((c) => c.o.method === 'POST'), { al: b.alerts });
        const c = mkCtx(async (u, o) => (o.method === 'POST' ? json({ success: true }) : json({ active: false })), 2, 'selective');
        await c.win.toggleMaintenanceMode();
        const sent = c.calls.find((x) => x.o.method === 'POST');
        ok('고른 기능이 있으면 종전대로 시작(고른 것만 보낸다)', !!sent && JSON.parse(sent.o.body).active === true && JSON.parse(sent.o.body).blockedFeatures.length === 2);
        const d = mkCtx(async (u, o) => (o.method === 'POST' ? json({ success: true }) : json({ active: false })), 0, 'all');
        await d.win.toggleMaintenanceMode();
        ok('「전체 차단」은 종전대로 빈 목록으로 시작한다', !!d.calls.find((x) => x.o.method === 'POST') && JSON.parse(d.calls.find((x) => x.o.method === 'POST').o.body).blockedFeatures.length === 0);
        const e = mkCtx(async (u, o) => (o.method === 'POST' ? json({ success: true }) : json({ active: true })), 0, 'selective');
        await e.win.toggleMaintenanceMode();
        ok('점검 해제는 고른 것이 없어도 막지 않는다', e.calls.some((x) => x.o.method === 'POST' && JSON.parse(x.o.body).active === false));
        const f = mkCtx(async () => json({ success: true }), 0, 'selective');
        await f.win.saveBlockedFeatures();
        ok('[차단 기능 저장]도 「선택적 차단」 0개면 보내지 않는다', f.calls.length === 0 && /고른 기능이 없습니다/.test(f.alerts[0] || ''));
        ok('점검 화면: 상태를 못 읽으면 단추 대신 「읽지 못했습니다 [다시 읽기]」를 그린다', /점검 모드 상태를 읽지 못했습니다/.test(adminJs) && /renderMaintenanceFullTab\(document\.getElementById\('maint-subtab-body'\)\)/.test(adminJs));
    }

    console.log('F. 공지 팝업 저장 — 묻고, 잠그고, 망 오류를 알린다 · 설문 — 서버 응답을 보고 말한다');
    {
        const collect = read('client/js/admin/admin_collect.js');
        const a0 = collect.indexOf('window.saveNoticeUnified = async function () {'), a1 = collect.indexOf('\n    };\n', a0);
        const src = collect.slice(a0, a1) + '\n    };\n';
        const mk = (fetchFn, confirmAns) => {
            const vals = { 'uni-notice-date': '', 'uni-notice-linked-promo': '', 'uni-notice-id': '', 'uni-notice-title': '제목', 'uni-notice-content': '내용', 'uni-notice-hour': '0', 'uni-notice-min': '0' };
            const alerts = [], confirms = [], calls = []; let refreshed = 0;
            const win = {};
            const ctx = { window: win, document: { getElementById: (id) => ({ value: vals[id] }) }, CONFIG: { API_BASE: '' }, console: { warn() {} }, alert: (m) => alerts.push(String(m)),
                confirm: (m) => { confirms.push(String(m)); return confirmAns; }, refreshUnifiedNoticeList: () => { refreshed++; },
                fetch: async (u, o) => { calls.push({ u, o }); return fetchFn(); } };
            vm.createContext(ctx); vm.runInContext(src, ctx);
            return { win, alerts, confirms, calls, get refreshed() { return refreshed; } };
        };
        const no = mk(async () => json({}), false);
        await no.win.saveNoticeUnified();
        ok('저장 전에 한 번 묻는다(모든 사용자에게 뜬다는 말 + 제목) — 아니오면 보내지 않는다', no.confirms.length === 1 && /모든 사용자에게/.test(no.confirms[0]) && /제목/.test(no.confirms[0]) && no.calls.length === 0);
        let release; const gate = new Promise((r) => { release = r; });
        const dbl = mk(async () => { await gate; return json({}); }, true);
        const p1 = dbl.win.saveNoticeUnified(); const p2 = dbl.win.saveNoticeUnified();
        await new Promise((r) => setTimeout(r, 10)); release(); await Promise.all([p1, p2]);
        ok('연달아 두 번 눌러도 한 번만 보낸다(공지가 둘 생기지 않는다)', dbl.calls.length === 1 && dbl.refreshed === 1, dbl.calls.length);
        await dbl.win.saveNoticeUnified();
        ok('끝난 뒤에는 다시 저장할 수 있다(잠금이 풀린다)', dbl.calls.length === 2);
        const net = mk(async () => { throw new Error('Failed to fetch'); }, true);
        await net.win.saveNoticeUnified();
        ok('망 오류면 알린다(조용히 끝나지 않는다) · 잠금도 풀린다', net.alerts.length === 1 && /저장하지 못했습니다/.test(net.alerts[0]) && net.win._noticeSaving === false, net.alerts);

        const survey = read('client/js/admin/admin_survey.js');
        const s0 = survey.indexOf('window.closeSurveyEarly = async function (id) {'), s1 = survey.indexOf('window.editSurvey = async function (id) {');
        const mkS = (status) => { const alerts = []; let reloaded = 0; const win = {};
            const ctx = { window: win, CONFIG: { API_BASE: '' }, alert: (m) => alerts.push(String(m)), confirm: () => true, _reloadSurveyStatusKeepPage: async () => { reloaded++; }, fetch: async () => json({}, status) };
            vm.createContext(ctx); vm.runInContext(survey.slice(s0, s1), ctx); return { win, alerts, get reloaded() { return reloaded; } }; };
        for (const [fn, okWord, failWord] of [['closeSurveyEarly', '마감되었습니다', '마감 실패'], ['publishSurvey', '발행되었습니다', '발행 실패'], ['deleteSurvey', '삭제되었습니다', '삭제 실패']]) {
            const bad = mkS(401); await bad.win[fn]('s1');
            const good = mkS(200); await good.win[fn]('s1');
            ok(`설문 ${fn}: 서버가 거절(401)하면 「${failWord}」, 성공이면 「${okWord}」`, bad.alerts.length === 1 && bad.alerts[0].includes(failWord) && !bad.alerts[0].includes(okWord) && bad.reloaded === 0 && good.alerts[0].includes(okWord) && good.reloaded === 1, { bad: bad.alerts, good: good.alerts });
        }
    }

    console.log('G. 화면이 새 파일을 받는다(캐시 번호)');
    {
        const html = read('client/index2.html');
        for (const f of ['admin.js', 'admin_collect.js', 'admin_survey.js', 'admin_report.js', 'admin_bulletin_watch.js']) {
            ok(f + ' 주소에 버전 표시', new RegExp('js/admin/' + f.replace('.', '\\.') + '\\?v=[A-Za-z0-9_]+').test(html));
        }
    }

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽음:', e); process.exit(1); });
