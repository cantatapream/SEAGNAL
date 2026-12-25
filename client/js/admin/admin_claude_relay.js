/**
 * ============================================================================
 * 파일명: client/js/admin/admin_claude_relay.js
 * 역할  : 관리자 센터 「클로드」 탭 — 클로드 앱에 들어가지 않고 여기서 ① 클라우드 Claude 세션에 글을 보내고 답을 받고(대화방)
 *         ② 세션이 물어 온 「정하실 것」에 버튼이나 글로 답하고 ③ 예약 작업 목록·작업 보고함을 본다(작업을 누르면 하는 일과 실행 기록이 시각별로 펼쳐지고, 실행 하나를 누르면 그 답 글이 화면 가득 찬 창에 제목·표·굵은 글씨로 그려진다).
 *         (초보자용: 화면만 그리는 파일. 글을 세션에 전달하고 답을 보관하는 일은 서버 services/claude_relay.js 가 한다.)
 *         설계안: local_server/services/claude_relay.design.md §6(화면) · §3.3(대기 중 상태 변화 표)
 * ----------------------------------------------------------------------------
 * [사용자 확정 2026-12-15 원문 — 설계안 §0]
 *   「네이티브 앱에서도 그 클로드에서 어떤 작업이 진행되었는지 그 내용을 표출시키고 그 네이티브 앱에서도 결정을 할 수 있을까?」
 *   「네이티브 앱에서 그 세션에 대해서 얘기를 하면 그 내가 요구한 내용이 세션으로 전달돼서 그 세션 대화 내용이 다시 네이티브 앱으로 전달되도록」
 * [연계]
 *  - 사용하는 파일 : admin/admin.js(window.fetch 관리자 토큰 래퍼 — /api/admin/* 에 X-Admin-Token 자동 첨부 · switchUnifiedAdminTab 이 나를 부름)
 *                    · push/push_open.js SeagnalPushOpen.open(다른 방 바로 가기 — 없으면 switchUnifiedAdminTab 으로 큰 탭만)
 *  - 서버 API      : GET /api/admin/claude-relay/state · GET …/rooms/:id · GET …/tasks/:id · POST …/ask · …/rooms/:id/retry · …/rooms/:id/close
 *                    · …/decisions/:id/answer · …/channel (routes/claude_relay.js)
 *  - 마크업        : 없음(관리자 모달 #unified-admin-body 안에 그린다)
 *  - 나를 쓰는 곳  : admin.js switchUnifiedAdminTab('claude') → renderClaudeRelayTab(body) · showUnifiedAdminModal → refreshClaudeRelayBadge()
 *                    (독립 검토 2026-12-15 반영: 늦은 응답 버리기 · 알림 줄 맨 위 · 대화방마다 쓰다 만 글 · 인증 만료 안내 · 긴 낱말 줄바꿈)
 *                    · 관리자 푸시(type claude_relay_*)를 누르면 push_open.js 가 이 탭을 연다(화면 열쇠 'claude')
 *  - 검사          : local_server/scripts/test_claude_relay_ui.js(실제 브라우저)
 * [로드 순서] admin_tide_year.js 다음 · admin_collect.js 이전 (전역 함수 두 개만 내놓는다)
 * ============================================================================
 */
(function () {
    'use strict';
    var API = function (p) { return (window.CONFIG && CONFIG.API_BASE ? CONFIG.API_BASE : '') + '/api/admin/claude-relay' + p; };
    var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var C = { bg: '#0b1220', card: '#131c2e', line: '#1f2a40', text: '#e2e8f0', mute: '#94a3b8', cyan: '#22d3ee', green: '#34d399', amber: '#fbbf24', red: '#f87171' };
    // room: null(첫 화면) | 'new'(새 대화) | 대화방 id · dec: 결정마다 적다 만 글 · drafts: 대화방마다 쓰다 만 글 · seen: 마지막으로 그린 글(새 글이 오면 아래로 내린다)
    //   seq: 그리기 순번(늦게 도착한 옛 응답이 새 화면을 덮지 않게) · stop: 관리자 인증이 만료돼 폴링을 멈춤 · probing: 직전에 그릴 때 연결 시험 중이었나 · shown: 지금 화면에 그려져 있는 방(ui.room 과 다르면 아직 못 그린 것)
    //   task: 「예약 작업」 탭에서 눌러 펼친 작업 번호(없으면 null — 다시 누르면 접힌다) · detail: 마지막으로 받은 그 작업의 내용(실행 줄을 눌렀을 때 답 글을 여기서 꺼낸다)
    var ui = { poll: null, sub: 'chat', room: null, task: null, detail: null, shown: null, msg: '', dec: {}, drafts: {}, seen: '', connOpen: false, sending: false, seq: 0, stop: false, probing: false };
    var SUBS = [['chat', '대화'], ['tasks', '예약 작업'], ['reports', '보고함']];
    var JOB = { firing: ['깨우는 중', C.amber], fired: ['전달됨 — 시작 대기', C.amber], unknown: ['전달 여부 확인 중', C.amber], working: ['작업 중', C.cyan] };
    var STAGE = { start: ['시작', C.cyan], progress: ['진행', C.mute], done: ['끝', C.green], failed: ['실패', C.red] };
    // 글을 보냈는데 세션을 바로 깨우지 못한 까닭(서버 fire.why) → 사람이 읽을 말
    var WHY = {
        no_config: '세션 연결이 아직 없어(또는 연결 시험 중이라) 글만 저장했습니다 — 첫 화면의 「연결」을 확인해 주세요.',
        not_prod: '운영 서버가 아니라 세션을 깨우지 않았습니다(글은 저장했습니다).',
        rate: '한 시간에 세션을 깨울 수 있는 횟수(20번)를 다 썼습니다 — 잠시 뒤 [다시 보내기]를 눌러 주세요.',
        busy: '세션이 작업 중입니다 — 끝나면 이어서 전달합니다.',
        fire_failed: '세션에 전달하지 못했습니다 — [다시 보내기]를 눌러 주세요.',
        nothing: '보낼 대기 글이 없습니다.',
        dup: '같은 글이 방금 들어가 한 번만 보냈습니다.',
        no_room: '그 물음의 대화방이 지워져 세션에 전달하지 못했습니다.'
    };

    /** 서버 호출. 예: call('/state') → {status:200, body:{…}} @param {string} p @param {object} [opt] @returns {Promise<{status:number, body:object}>} [연계] → window.fetch(admin.js 래퍼가 관리자 토큰을 붙인다) */
    async function call(p, opt) {
        var r = await fetch(API(p), Object.assign({ cache: 'no-store', headers: { 'Content-Type': 'application/json' } }, opt || {}));
        var b = {}; try { b = await r.json(); } catch (e) { console.warn('[관리자 클로드] 응답이 JSON 이 아님:', p, r.status); b = { error: 'JSON 아님' }; }
        return { status: r.status, body: b };
    }
    var post = function (p, body) { return call(p, { method: 'POST', body: JSON.stringify(body || {}) }); };
    /** 서버 시각(…+09:00) → 「MM-DD HH:MM」. 예: hm('2026-12-15T15:40:00+09:00') → '12-15 15:40' · 없으면 '—' */
    var hm = function (iso) { return iso ? String(iso).slice(5, 16).replace('T', ' ') : '—'; };
    var badge = function (t, color) { return '<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:' + color + '22;color:' + color + ';white-space:nowrap">' + esc(t) + '</span>'; };
    var card = function (inner, border) { return '<div style="background:' + C.card + ';border:1px solid ' + (border || C.line) + ';border-radius:14px;padding:12px 14px">' + inner + '</div>'; };
    var warn = function (inner) { return '<div style="padding:10px 12px;border-radius:10px;background:#3b0d0d;color:#fecaca;font-size:12px;line-height:18px;overflow-wrap:anywhere"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ' + inner + '</div>'; };
    var btn = function (act, label, color, fill, extra) { return '<button data-cr-act="' + act + '"' + (extra || '') + ' style="min-height:44px;padding:0 14px;border-radius:12px;border:1px solid ' + color + ';background:' + (fill ? color : 'transparent') + ';color:' + (fill ? '#062a33' : color) + ';font-weight:700;font-size:13px">' + label + '</button>'; };

    /**
     * 「클로드」 탭 전체를 그린다(처음 한 번 — 그 뒤로는 draw 가 바뀌는 칸만 다시 그린다).
     * 글 쓰는 칸은 한 번만 만들어 둔다 — 5초마다 다시 그려도 쓰던 글·자판이 사라지지 않게.
     * 탭을 열 때는 늘 첫 화면이다(푸시를 눌러 들어왔을 때 「정하실 것」과 최근 대화방이 먼저 보이게 — 설계안 §6.1). 쓰다 만 글은 대화방마다 남아 있다.
     * 예: renderClaudeRelayTab(document.getElementById('unified-admin-body'))
     * @param {HTMLElement} host @returns {Promise<void>} [연계] ← admin.js switchUnifiedAdminTab('claude') / → draw
     */
    async function renderClaudeRelayTab(host) {
        if (ui.poll) { clearTimeout(ui.poll); ui.poll = null; }
        ui.room = null; ui.shown = null; ui.msg = ''; ui.seen = ''; ui.stop = false; ui.sending = false;
        // 알림 줄(버튼 결과·실패)은 맨 위에 붙여 둔다 — 맨 아래에 두면 첫 화면에서 버튼을 눌러도 결과가 화면 밖이라 「아무 일 없음」처럼 보인다.
        //   화면을 내리면 글 위에 떠 있으므로 닫는 단추(✕)를 둔다(다음 버튼을 누르면 어차피 바뀐다).
        host.innerHTML = '<div data-claude-relay style="color:' + C.text + ';display:flex;flex-direction:column;gap:12px">' +
            '<div data-cr-msg role="status" style="display:none;position:sticky;top:0;z-index:2;align-items:center;gap:8px;padding:4px 4px 4px 12px;border-radius:10px;background:#3a2f0b;border:1px solid #6b5a14;font-size:13px;line-height:19px;color:#fde68a"><span data-cr-msgtext style="flex:1;min-width:0;white-space:pre-wrap;overflow-wrap:anywhere"></span>' +
            '<button data-cr-act="hide" aria-label="알림 줄 닫기" style="flex:none;width:44px;height:44px;border:0;background:transparent;color:#fde68a;font-size:16px"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>' +
            '<div data-cr-dyn style="display:flex;flex-direction:column;gap:12px"></div>' +
            '<div data-cr-compose style="display:none;gap:8px;align-items:flex-end">' +
            '<textarea data-cr-text rows="3" maxlength="8000" aria-label="클로드에게 보낼 글" placeholder="클로드에게 시킬 일이나 물어볼 것을 적어 주세요" style="flex:1;min-width:0;border-radius:12px;border:1px solid #2a3650;background:' + C.bg + ';color:' + C.text + ';padding:10px;font-size:14px;line-height:20px;resize:vertical"></textarea>' +
            btn('send', '<i class="fa-solid fa-paper-plane" aria-hidden="true"></i> 보내기', C.cyan, true) + '</div></div>';
        var box = host.querySelector('[data-claude-relay]');
        box.addEventListener('click', function (e) { var b = e.target.closest ? e.target.closest('[data-cr-act]') : null; if (b && box.contains(b)) act(box, b); });
        box.addEventListener('input', function (e) {
            var id = e.target.getAttribute && e.target.getAttribute('data-cr-dectext');
            if (id) ui.dec[id] = e.target.value;
            else if (e.target.hasAttribute && e.target.hasAttribute('data-cr-text') && ui.room) ui.drafts[ui.room] = e.target.value;
        });
        await draw(box, true);
    }

    /** 알림 줄에 글을 보인다(빈 글이면 숨긴다). @param {HTMLElement} box @param {string} t [연계] ← draw · act */
    function say(box, t) {
        ui.msg = t || '';
        var el = box.querySelector('[data-cr-msg]');
        el.querySelector('[data-cr-msgtext]').textContent = ui.msg; el.style.display = ui.msg ? 'flex' : 'none';
    }
    /** 보는 대화방을 바꾼다 — 글 칸에는 그 방에서 쓰다 만 글을 넣는다(다른 방에 쓰던 글이 따라오지 않게). @param {HTMLElement} box @param {?string} room [연계] ← act · draw */
    function go(box, room) {
        ui.room = room; ui.seen = '';
        box.querySelector('[data-cr-text]').value = (room && ui.drafts[room]) || '';
    }

    /**
     * 서버에서 상태를 받아 바뀌는 칸을 다시 그리고 다음 폴링을 건다. 결정 글 칸에 글을 쓰는 중이면 이번 차례는 그리지 않는다(쓰던 칸이 갈리지 않게).
     * 받는 사이 다른 그리기가 시작됐거나 보는 방이 바뀌었으면 이 응답은 버린다(늦은 응답이 다른 방의 글을 그리면 엉뚱한 방에 글을 보내게 된다).
     * @param {HTMLElement} box @param {boolean} [force] 버튼을 누른 뒤처럼 꼭 다시 그려야 할 때
     * @returns {Promise<void>} [연계] ← renderClaudeRelayTab · act · 폴링 / → call · listHtml · roomHtml · setBadge
     */
    async function draw(box, force) {
        if (ui.poll) { clearTimeout(ui.poll); ui.poll = null; }
        var seq = ++ui.seq, want = ui.room;
        var dyn = box.querySelector('[data-cr-dyn]'), s, room = null, task = null;
        var wantTask = !want && ui.sub === 'tasks' ? ui.task : null;   // 펼친 작업이 있으면 그 내용도 같이 받는다(첫 화면 응답에는 본문이 없다)
        try {
            s = await call('/state');
            if (s.status === 200 && want && want !== 'new') room = await call('/rooms/' + encodeURIComponent(want));
            if (s.status === 200 && wantTask) task = await call('/tasks/' + encodeURIComponent(wantTask));
        } catch (e) { console.warn('[관리자 클로드] 상태 받기 실패(화면에 「못 본 것」으로 보인다):', e && e.message); s = { status: 0, body: { error: e && e.message } }; }
        if (!box.isConnected || seq !== ui.seq) return;   // 그 사이 더 새 그리기가 시작됐다 — 그쪽이 그리고 폴링도 건다
        var fast = false, toEnd = false;
        if (s.status !== 200) {
            // 앞서 그린 화면은 그대로 두고 맨 위에 경고만 얹는다(대화와 버튼이 통째로 사라지지 않게). 처음부터 못 받았으면 경고만 보인다.
            //   다만 그 사이 다른 방(또는 목록)으로 옮겼으면 옛 방의 글은 지운다 — 남겨 두면 그 방인 줄 알고 글을 보내게 된다.
            if (ui.shown !== ui.room) { dyn.innerHTML = ''; ui.shown = ui.room; box.querySelector('[data-cr-compose]').style.display = ui.room ? 'flex' : 'none'; }
            var down = dyn.querySelector('[data-cr-down]');
            if (down) down.remove();
            var expired = s.status === 401;
            dyn.insertAdjacentHTML('afterbegin', '<div data-cr-down>' + warn(expired
                ? '관리자 인증이 만료됐습니다. 관리자 센터를 닫고 다시 로그인해 주세요 — 쓰던 글은 이 기기에 남아 있습니다.'
                : '상태를 받지 못했습니다(' + esc(s.status || '연결 실패') + ' ' + esc(s.body && s.body.error) + '). 세션이 멈춘 것이 아니라 <b>못 본 것</b>입니다 — 잠시 뒤 다시 받아 봅니다.') + '</div>');
            if (expired) { ui.stop = true; return; }   // 다시 로그인하기 전에는 받아 봐야 같은 답이다 — 폴링을 멈춘다
            fast = true;
        } else {
            var v = s.body;
            setBadge(v);
            // 펼쳐 둔 작업이 새 목록에서 빠졌으면(지워진 예약 작업) 접는다 — 안 접으면 폴링마다 없는 작업을 물어 404 만 받는다.
            if (ui.task && v.tasks && !v.tasks.list.some(function (x) { return x.id === ui.task; })) ui.task = null;
            var probing = (v.connection || {}).channel === 'probing';
            fast = probing || (v.rooms || []).some(function (r) { return r.job; });
            if (ui.probing && !probing && !force && ui.msg) say(box, '');   // 연결 시험이 끝났다 — 「시험 세션을 깨웠습니다」 알림은 이제 낡았다(결과는 연결 줄이 보인다)
            ui.probing = probing;
            var typing = !force && document.activeElement && dyn.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
            if (!typing && want === ui.room) {
                if (want && want !== 'new' && room && room.status === 404) { go(box, null); say(box, '그 대화방은 지워졌습니다.'); }
                var inRoom = !!ui.room;
                ui.detail = task && task.status === 200 ? task.body.task : null;
                dyn.innerHTML = inRoom ? roomHtml(v, room) : listHtml(v, task);
                ui.shown = ui.room;
                box.querySelector('[data-cr-compose]').style.display = inRoom ? 'flex' : 'none';
                var det = dyn.querySelector('[data-cr-conn]'); if (det) det.addEventListener('toggle', function () { ui.connOpen = det.open; });
                // 대화방에 새 글이 왔으면(또는 방을 막 열었으면) 맨 아래(글 쓰는 칸)가 보이게 내린다. 진행 줄만 바뀐 것은 내리지 않는다(위쪽을 읽는 중일 수 있다).
                var msgs = inRoom && room && room.status === 200 ? room.body.room.msgs.filter(function (m) { return m.role !== 'note'; }) : [];
                var mark = inRoom ? ui.room + ':' + (msgs.length ? msgs[msgs.length - 1].id : '') : '';
                toEnd = inRoom && mark !== ui.seen;
                ui.seen = mark;
                if (toEnd && !force && ui.msg) say(box, '');   // 새 글(답)이 왔다 — 「전달했습니다」 같은 앞선 알림은 이제 낡았다
            }
        }
        if (toEnd) { try { box.querySelector('[data-cr-compose]').scrollIntoView({ block: 'end' }); } catch (e) { /* 옛 브라우저는 그대로 둔다 — 손으로 내리면 된다 */ } }
        // 세션이 도는 중(또는 방금 못 받았을 때)엔 5초, 아니면 30초 — 탭을 떠나면(상자가 문서에서 떨어지면) 멈춘다. 화면이 가려져 있으면 그 차례는 건너뛴다.
        ui.poll = setTimeout(function tick() { if (!box.isConnected || ui.stop) return; if (document.hidden) { ui.poll = setTimeout(tick, 5000); return; } draw(box); }, fast ? 5000 : 30000);
    }

    /** 연결 상태 한 줄 + 펼치면 자세히(창구 켜기/끄기). 답이 못 돌아오는 상태·마지막 깨우기 실패는 접힌 한 줄에서도 보이게 한다. @param {object} c 서버 connection @param {?object} pe 서버 probe_error(마지막 연결 시험이 실패한 까닭 — 연결 전일 때만 보인다) @returns {string} [연계] ← listHtml */
    function connHtml(c, pe) {
        var line, color = C.green, more = '';
        if (!c.prod) { line = '운영 서버가 아니라 세션을 깨우지 않습니다'; color = C.mute; }
        else if (c.via === 'own') line = '세션 연결됨 — 전용 창구';
        else if (c.via === 'autorun') { line = '세션 연결됨 — 법령 자동 반영 창구를 같이 씀'; more = btn('channel', '같이 쓰기 끄기', C.mute, false, ' data-use="off"'); }
        else if (c.channel === 'probing') {
            line = '연결 시험 중 — 시험 세션이 응답하면 켜집니다(길면 5분)'; color = C.amber;
            more = '<div style="margin-bottom:8px">지금 쓰는 글은 저장만 되고, 연결이 켜진 뒤 [다시 보내기]로 보낼 수 있습니다.</div>' + btn('channel', '시험 그만두기', C.mute, false, ' data-use="off"');
        } else if (c.autorun_ready) {
            line = '세션 연결 전 — 글을 써도 세션에 전달되지 않습니다'; color = C.amber;
            more = '<div style="margin-bottom:8px">법령 자동 반영 예약 작업의 지침에 「클로드 방」 안내 문단이 들어간 뒤에 켜 주세요. 켜면 먼저 시험 세션을 한 번 깨워 보고, 그 세션이 응답해야 연결이 켜집니다.</div>' + btn('channel', '자동 반영 창구 같이 쓰기 켜기(연결 시험)', C.amber, false, ' data-use="autorun"');
        } else { line = '세션 연결 전 — 깨우기 주소가 서버에 없습니다'; color = C.red; more = '서버 비밀 값 CLAUDE_RELAY_FIRE_URL · CLAUDE_RELAY_TOKEN(전용 창구)이 필요합니다.'; }
        var bad = '';
        if (c.prod && !c.session_key) { color = C.red; line = '세션의 답이 돌아오지 못합니다 — 서버에 세션용 열쇠가 없습니다'; more += '<div style="margin-top:8px;color:#fecaca">세션이 서버에 답을 올릴 때 쓰는 열쇠(NARIYA_AUTOMATION_TOKEN)가 서버에 없습니다.</div>'; }
        else if (c.last_problem && c.via) { color = C.amber; bad = '<div data-cr-lastproblem style="margin-top:4px;color:#fde68a">마지막 깨우기가 잘 안 됐습니다(' + esc(hm(c.last_problem.at)) + ' · ' + esc(c.last_problem.error) + ')</div>'; }
        else if (pe && !c.via && c.channel !== 'probing') bad = '<div data-cr-probeerror style="margin-top:4px;color:#fecaca">마지막 연결 시험이 실패했습니다(' + esc(hm(pe.at)) + ' · ' + esc(pe.error) + ')</div>';
        return '<details data-cr-conn' + (ui.connOpen ? ' open' : '') + ' style="font-size:12px;color:' + C.mute + '"><summary style="cursor:pointer;list-style:none;display:flex;align-items:center;gap:6px;min-height:44px"><span style="width:8px;height:8px;border-radius:50%;background:' + color + ';display:inline-block;flex:none"></span><span style="flex:1;min-width:0"><span data-cr-connline>' + esc(line) + '</span>' + bad + '</span><span style="white-space:nowrap">깨우기 ' + esc(c.fires_last_hour) + '/' + esc(c.fire_limit) + ' <i class="fa-solid fa-chevron-down" aria-hidden="true"></i></span></summary>' +
            (more ? '<div style="padding:6px 0 4px;line-height:18px">' + more + '</div>' : '') + '</details>';
    }

    /** 「정하실 것」 한 건 — 보기 버튼(세션이 추천을 맨 앞에 둔다)과 글로 답하는 칸. 답한 뒤에도 세션이 처리하기 전에는 바꿀 수 있다. @returns {string} [연계] ← listHtml · roomHtml */
    function decisionHtml(d, showRoom) {
        var opts = (d.options || []).map(function (o, i) {
            var on = d.answer && d.answer.choice === i;
            return '<button data-cr-act="answer" data-id="' + esc(d.id) + '" data-choice="' + i + '" style="min-height:44px;padding:8px 12px;border-radius:12px;border:1px solid ' + (on ? C.green : C.cyan) + ';background:' + (on ? C.green + '22' : 'transparent') + ';color:' + (on ? C.green : '#e0f7fb') + ';font-size:13px;text-align:left;overflow-wrap:anywhere">' + (on ? '<i class="fa-solid fa-check" aria-hidden="true"></i> ' : '') + esc(o) + '</button>';
        }).join('');
        // 답한 뒤: 세션이 그 답대로 처리하면 사라진다. 세션이 받아 가고도 처리하지 못했으면(unhandled) 붉게 알린다 — 답을 고치면 다시 전달된다.
        var ans = !d.answer ? '' : d.unhandled
            ? '<div data-cr-unhandled style="font-size:12px;line-height:18px;color:#fecaca;overflow-wrap:anywhere"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> 답함(' + esc(hm(d.answer.at)) + '): ' + esc(d.answer.label || d.answer.text) + ' — 세션이 이 답으로는 처리하지 못했습니다(까닭은 대화방의 답에 있습니다). 답을 고치거나 대화방에 글을 써 주세요.</div>'
            : '<div style="font-size:12px;line-height:18px;color:' + C.green + ';overflow-wrap:anywhere">답함(' + esc(hm(d.answer.at)) + '): ' + esc(d.answer.label || d.answer.text) + ' — 세션이 처리하면 사라집니다. 답은 바꿀 수 있습니다(세션이 이미 일하는 중이면 바꾼 답은 다음 세션이 받습니다).</div>';
        return card('<div data-cr-decision="' + esc(d.id) + '" style="display:flex;flex-direction:column;gap:8px">' +
            '<div style="display:flex;gap:8px;align-items:flex-start"><i class="fa-solid fa-circle-question" aria-hidden="true" style="color:' + C.amber + ';margin-top:3px"></i><b style="font-size:14px;line-height:20px;min-width:0;overflow-wrap:anywhere">' + esc(d.title) + '</b></div>' +
            (showRoom && d.room_title ? '<div style="font-size:11px;color:' + C.mute + '">대화방: ' + esc(d.room_title) + ' · ' + esc(hm(d.at)) + '</div>' : '') +
            (d.background ? '<div style="font-size:13px;line-height:20px;color:#cbd5e1;white-space:pre-wrap;overflow-wrap:anywhere">' + esc(d.background) + '</div>' : '') +
            (d.why ? '<div style="font-size:12px;line-height:18px;color:' + C.mute + ';white-space:pre-wrap;overflow-wrap:anywhere">추천 까닭: ' + esc(d.why) + '</div>' : '') +
            '<div style="display:flex;flex-direction:column;gap:6px">' + opts + '</div>' +
            '<div style="display:flex;gap:6px"><input data-cr-dectext="' + esc(d.id) + '" maxlength="1000" aria-label="글로 답하기" placeholder="보기에 없으면 글로 답하기" value="' + esc(ui.dec[d.id] || '') + '" style="flex:1;min-width:0;height:44px;border-radius:12px;border:1px solid #2a3650;background:' + C.bg + ';color:' + C.text + ';padding:0 10px;font-size:13px">' +
            btn('answer-text', '답하기', C.cyan, false, ' data-id="' + esc(d.id) + '"') + '</div>' + ans + '</div>', d.unhandled ? C.red : d.answer ? C.line : C.amber);
    }

    /** 첫 화면 — 경고 · 연결 · 정하실 것 · 하위 탭(대화 / 예약 작업 / 보고함). @param {object} v 서버 state @param {?object} task 펼친 작업의 call('/tasks/:id') 결과(없으면 null) @returns {string} [연계] ← draw */
    function listHtml(v, task) {
        var h = '';
        if (v.push_fail) h += warn('알림(푸시)이 나가지 못했습니다(' + esc(hm(v.push_fail.at)) + ' · ' + esc(v.push_fail.error) + ') — 「' + esc(v.push_fail.title) + '」. 답은 아래 대화방에 그대로 있습니다.');
        if (v.errors && v.errors.save) h += warn('서버가 대화 기록을 저장하지 못하고 있습니다(' + esc(v.errors.save.error) + ') — 서버가 재시작하면 기록이 사라질 수 있습니다.');
        if (v.errors && v.errors.read) h += warn('서버가 대화 기록 파일을 읽지 못해 빈 상태로 시작했습니다(' + esc(v.errors.read.error) + ').');
        h += card(connHtml(v.connection || {}, v.probe_error));
        var open = (v.decisions || []).filter(function (d) { return !d.answer || d.unhandled; }).length;
        if ((v.decisions || []).length) h += '<div data-cr-decisions style="display:flex;flex-direction:column;gap:8px"><b style="font-size:14px">정하실 것 ' + open + '건' + (open < v.decisions.length ? ' <span style="font-weight:400;color:' + C.mute + ';font-size:12px">· 답하고 세션 처리를 기다리는 것 ' + (v.decisions.length - open) + '건</span>' : '') + '</b>' + v.decisions.map(function (d) { return decisionHtml(d, true); }).join('') + '</div>';
        h += '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px">' + SUBS.map(function (x) { var on = ui.sub === x[0]; return '<button data-cr-act="sub" data-sub="' + x[0] + '" style="height:44px;border-radius:12px;border:1px solid ' + (on ? C.cyan : C.line) + ';background:' + (on ? 'rgba(34,211,238,.14)' : C.card) + ';color:' + (on ? '#e0f7fb' : '#cbd5e1') + ';font-size:13px">' + x[1] + '</button>'; }).join('') + '</div>';
        return h + '<div data-cr-sub="' + ui.sub + '" style="display:flex;flex-direction:column;gap:8px">' + (ui.sub === 'tasks' ? tasksHtml(v, task) : ui.sub === 'reports' ? reportsHtml(v) : roomsHtml(v)) + '</div>';
    }

    /** 대화방 목록 — 열린 방 먼저·최근 것부터(서버가 그 순서로 준다). @returns {string} [연계] ← listHtml */
    function roomsHtml(v) {
        var rows = (v.rooms || []).map(function (r) {
            var st = r.job ? badge((JOB[r.job.status] || [r.job.status])[0], (JOB[r.job.status] || [0, C.mute])[1]) : r.closed ? badge('보관', C.mute) : r.waiting ? badge('전달 안 된 글 ' + r.waiting, C.red) : r.last && r.last.failed ? badge('실패', C.red) : '';
            var who = r.last ? (r.last.role === 'admin' ? '나: ' : '클로드: ') : '';
            return '<button data-cr-act="open" data-id="' + esc(r.id) + '" style="text-align:left;background:' + C.card + ';border:1px solid ' + C.line + ';border-radius:14px;padding:12px 14px;color:' + C.text + ';opacity:' + (r.closed ? '.6' : '1') + '">' +
                '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b style="font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(r.title) + '</b>' + st + '</div>' +
                '<div style="font-size:12px;color:' + C.mute + ';margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(who + (r.last ? r.last.text : '')) + '</div>' +
                '<div style="font-size:11px;color:#64748b;margin-top:2px">' + esc(hm(r.updated_at)) + '</div></button>';
        }).join('');
        return btn('new', '<i class="fa-solid fa-plus" aria-hidden="true"></i> 새 대화', C.cyan, true) +
            (rows || '<div style="padding:12px;border-radius:10px;background:#0f1a2c;color:' + C.mute + ';font-size:13px;line-height:20px">아직 대화가 없습니다. [새 대화]를 눌러 클로드에게 시킬 일이나 물어볼 것을 적어 보내면, 새 세션이 떠서 답을 여기에 남기고 알림을 보냅니다.</div>');
    }

    /**
     * 글 한 줄 안의 꾸밈을 그린다 — `코드` · **굵게** · [글](https://주소). 먼저 전부 esc 로 글자로 바꾼 뒤 이 세 가지만 태그로 되살린다(글에 든 태그는 그려지지 않는다).
     * 예: mdInline('**푸시**: `a.js` 확인') → '<b>푸시</b>: <code …>a.js</code> 확인'
     * @param {string} s 한 줄 @returns {string} HTML [연계] ← md
     */
    function mdInline(s) {
        return String(s == null ? '' : s).split(/(`[^`\n]+`)/).map(function (p) {
            if (p.length > 2 && p.charAt(0) === '`' && p.charAt(p.length - 1) === '`') return '<code style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.92em;background:#0f1a2c;color:#93c5fd;border-radius:5px;padding:1px 5px">' + esc(p.slice(1, -1)) + '</code>';
            return esc(p).replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>')
                .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:' + C.cyan + '">$1</a>');
        }).join('');
    }

    /**
     * 클로드가 쓴 글(마크다운)을 Claude 앱처럼 읽기 좋게 그린다 — 제목(#) · 굵은 글씨 · 글머리표/번호 목록 · 코드 · 인용 · 가로줄 · 표.
     * 표는 휴대폰 폭에 칸이 안 들어가므로 **한 행을 한 묶음**으로 푼다: 첫 칸이 묶음 제목, 나머지 칸은 「칸 이름 / 값」 줄(사용자 2026-12-15 23:39 「내용 정렬하는것이 클로드에 비해서 너무 지저분한데?」).
     * 모르는 꼴은 그냥 글로 둔다(줄바꿈은 살린다). 글자는 전부 esc 를 거친다 — 글에 든 태그·스크립트는 글자로만 보인다.
     * 예: md('## 결과\n- **푸시**: 맞음') → 큰 글씨 「결과」 + 글머리표 줄
     * @param {string} src 답 글 @param {number} px 글자 크기 @returns {string} HTML [연계] ← taskDetailHtml · roomHtml(클로드 답 글) → mdInline
     */
    function md(src, px) {
        var L = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n'), out = [], para = [], i = 0, m;
        var flush = function () { if (para.length) { out.push('<div>' + para.map(mdInline).join('<br>') + '</div>'); para = []; } };
        var cells = function (line) {
            var t = line.trim(); if (t.charAt(0) === '|') t = t.slice(1); if (/[^\\]\|$/.test(t) || t === '|') t = t.slice(0, -1);
            return t.replace(/\\\|/g, '\u0001').split('|').map(function (c) { return c.replace(/\u0001/g, '|').trim(); });
        };
        var isRow = function (x) { return x != null && /^\s*\|/.test(x); };
        var isSep = function (x) { return x != null && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(x) && x.indexOf('|') >= 0; };
        var isItem = function (x) { return /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/.exec(x || ''); };
        var isRule = function (x) { return /^\s*([-*_])(\s*\1){2,}\s*$/.test(x); };
        while (i < L.length) {
            var x = L[i];
            if (/^\s*```/.test(x)) {   // 코드 묶음 — 닫는 줄이 없으면 글 끝까지
                flush(); var code = []; i++;
                while (i < L.length && !/^\s*```/.test(L[i])) code.push(L[i++]);
                i++;
                out.push('<pre style="margin:0;padding:8px 10px;border-radius:8px;background:#0f1a2c;color:#cbd5e1;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;line-height:18px;white-space:pre-wrap;overflow-wrap:anywhere">' + esc(code.join('\n')) + '</pre>');
            } else if ((m = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(x))) {
                flush(); i++;
                out.push('<div data-cr-mdh style="margin-top:8px;font-weight:700;color:#f1f5f9;font-size:' + (m[1].length === 1 ? 17 : m[1].length === 2 ? 16 : 14) + 'px;line-height:22px">' + mdInline(m[2]) + '</div>');
            } else if (isRow(x) && isSep(L[i + 1])) {   // 표 — 한 행을 한 묶음으로
                flush(); var head = cells(x), rows = []; i += 2;
                while (i < L.length && isRow(L[i])) rows.push(cells(L[i++]));
                out.push('<div data-cr-mdtable>' + (head.length > 1 && head[0] ? '<div style="font-size:11px;color:' + C.mute + '">' + mdInline(head[0]) + '</div>' : '') + rows.map(function (r) {
                    var rest = head.slice(1).map(function (h, k) { return r[k + 1] == null ? '' : '<div style="color:' + C.mute + ';font-size:12px">' + mdInline(h) + '</div><div style="min-width:0">' + (r[k + 1] ? mdInline(r[k + 1]) : '—') + '</div>'; }).join('');
                    return '<div data-cr-mdrow style="padding:8px 0;border-top:1px solid ' + C.line + '"><div style="font-weight:700;color:#f1f5f9">' + (r[0] ? mdInline(r[0]) : '—') + '</div>' +
                        (rest ? '<div style="display:grid;grid-template-columns:minmax(64px,34%) 1fr;gap:3px 10px;margin-top:4px">' + rest + '</div>' : '') + '</div>';
                }).join('') + '</div>');
            } else if (isRule(x)) {
                flush(); i++; out.push('<div style="margin:4px 0;border-top:1px solid ' + C.line + '"></div>');
            } else if ((m = /^\s*>\s?(.*)$/.exec(x))) {
                flush(); var q = [];
                while (i < L.length && (m = /^\s*>\s?(.*)$/.exec(L[i]))) { q.push(m[1]); i++; }
                out.push('<div style="padding-left:10px;border-left:3px solid ' + C.line + ';color:#cbd5e1">' + q.map(mdInline).join('<br>') + '</div>');
            } else if ((m = isItem(x))) {   // 목록 한 줄 — 들여쓴 다음 줄은 같은 항목의 이어지는 글
                flush(); var item = [m[3]], lvl = Math.min(3, Math.floor(m[1].replace(/\t/g, '  ').length / 2)), mark = /\d/.test(m[2]) ? m[2] : '•'; i++;
                while (i < L.length && /^\s+\S/.test(L[i]) && !isItem(L[i]) && !isRow(L[i]) && !/^\s*```/.test(L[i])) item.push(L[i++].trim());
                out.push('<div data-cr-mdli style="display:flex;gap:8px;padding-left:' + lvl * 14 + 'px"><span style="flex:none;color:' + C.mute + '">' + esc(mark) + '</span><div style="min-width:0">' + item.map(mdInline).join('<br>') + '</div></div>');
            } else if (!x.trim()) { flush(); i++; }
            else { para.push(x); i++; }
        }
        flush();
        return '<div data-cr-md style="display:flex;flex-direction:column;gap:6px;font-size:' + px + 'px;line-height:' + (px + 7) + 'px;color:' + C.text + ';overflow-wrap:anywhere">' + out.join('') + '</div>';
    }

    /**
     * 펼친 예약 작업 하나의 안쪽 — 하는 일(올리는 예약 작업이 지침을 읽고 적은 한두 문장) + 실행 기록(최근 것부터 시각별 줄 — 한 줄을 누르면 그 실행에서 클로드가 마지막에 남긴 답 글이 화면 가득 찬 창으로 열린다 → openRun).
     * Claude 앱의 「실행 기록」 목록과 같은 모양이다(사용자 2026-12-15 23:39 「클로드에서는 예약 진행된 각 건마다 시간별 목록이 있고 그 목록을 클릭했을 때 그결과를 보여주는데」).
     * 아직 못 받은 것은 「못 받음」으로 적는다(빈 칸이 「답이 없었다」처럼 보이면 안 된다). 답 글은 옮겨 적은 사본이라 그렇게 밝힌다.
     * @param {?object} r call('/tasks/:id') 결과 @param {number} every 목록을 올리는 주기(시간) @returns {string} [연계] ← tasksHtml · 실행 줄 누름 → act('run') → openRun
     */
    function taskDetailHtml(r, every) {
        if (!r || r.status !== 200) return '<div data-cr-taskdetail style="margin-top:8px">' + warn('이 작업의 내용을 받지 못했습니다(' + esc(r ? r.status : '연결 실패') + ') — 잠시 뒤 다시 받아 봅니다.') + '</div>';
        var t = r.body.task, sec = function (h) { return '<div style="font-size:12px;font-weight:700;color:#cbd5e1;margin-top:10px">' + h + '</div>'; };
        var body = function (x) { return '<div style="font-size:13px;line-height:20px;color:' + C.text + ';white-space:pre-wrap;overflow-wrap:anywhere;margin-top:4px">' + esc(x) + '</div>'; };
        var soft = function (x) { return '<div style="font-size:12px;line-height:18px;color:' + C.mute + ';margin-top:4px">' + x + '</div>'; };
        var runs = (t.runs || []).map(function (x, k) {
            return '<button data-cr-run data-cr-act="run" data-id="' + esc(x.at || 'n' + k) + '" style="display:flex;width:100%;min-height:44px;margin-top:6px;align-items:center;justify-content:space-between;gap:8px;text-align:left;border-radius:10px;background:' + C.bg + ';border:1px solid ' + C.line + ';padding:0 12px;color:' + C.text + ';font-size:13px">' +
                '<span><b>' + esc(x.at || '시각 모름') + '</b>' + (x.status ? ' <span style="color:' + (x.status === '실패' ? C.red : C.mute) + ';font-size:12px">· ' + esc(x.status) + '</span>' : '') + '</span>' +
                '<i class="fa-solid fa-chevron-right" aria-hidden="true" style="color:' + C.mute + ';font-size:12px"></i></button>';
        }).join('');
        return '<div data-cr-taskdetail style="border-top:1px solid ' + C.line + ';margin-top:10px">' +
            sec('하는 일') + (t.about ? body(t.about) : soft('아직 설명을 받아 오지 못했습니다 — 다음에 목록이 올라올 때 채워집니다.')) +
            sec('실행 기록' + ((t.runs || []).length ? ' <span style="font-weight:400;color:' + C.mute + '">· ' + t.runs.length + '건 · 누르면 그 실행의 답이 큰 창으로 열립니다</span>' : '')) +
            (t.waiting ? soft('가장 최근 실행' + (t.last_at ? '(' + esc(t.last_at) + ')' : '') + '의 답 글은 아직 읽어 오지 못했습니다 — 다음에 목록이 올라올 때 채워집니다.') : '') +
            (runs || (t.waiting ? '' : soft(t.session ? '받아 둔 답 글이 없습니다.' : '이 작업은 실행 기록이 없거나, 한 대화에 이어 붙는 작업이라 답 글을 따로 읽어 오지 않습니다.'))) +
            soft('답 글은 목록을 올리는 예약 작업이 ' + esc(every) + '시간마다 옮겨 적은 사본입니다(최근 8번까지, 글이 길면 더 적게). 옮겨 적기 시작한 뒤의 실행만 쌓이고, ' + esc(every) + '시간 안에 여러 번 돈 작업은 그 사이 실행이 빠질 수 있습니다.') + '</div>';
    }

    /**
     * 실행 하나의 답 글을 **화면 가득 찬 창**으로 연다 — 카드 안은 좁아 표·긴 글이 답답하다(사용자 2026-12-16 00:12 「클릭하면 팝업으로 좌우 꽉차게 보여주면 답답함이 없을텐데」).
     * 창은 관리자 센터 위(body 바로 아래)에 따로 얹는다 — 30초마다 목록을 다시 그려도 읽던 자리가 그대로다. [← 닫기]나 휴대폰 뒤로가기(PopupStack)로 닫는다.
     * 예: openRun({ name: '통보문 점검' }, { at: '12-15 20:17', status: '성공', text: '## 결과…' })
     * @param {object} t 작업(이름을 쓴다) @param {object} x 실행 {at, status, text, cut, none} [연계] ← act('run') → md · closeRun · core/backbutton.js PopupStack
     */
    function openRun(t, x) {
        closeRun();
        var el = document.createElement('div');
        el.id = 'cr-run-popup'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', '실행의 답 글');
        el.style.cssText = 'position:fixed;inset:0;z-index:10003;display:flex;flex-direction:column;background:' + C.bg + ';color:' + C.text + ';font-family:inherit';
        var soft = function (h) { return '<div style="font-size:12px;line-height:18px;color:' + C.mute + ';margin-top:12px">' + h + '</div>'; };
        el.innerHTML = '<div style="flex:none;display:flex;align-items:center;gap:10px;padding:calc(8px + env(safe-area-inset-top,0px)) 12px 8px;border-bottom:1px solid ' + C.line + ';background:' + C.card + '">' +
            '<button data-cr-runclose aria-label="닫기" style="flex:none;min-width:44px;min-height:44px;border-radius:12px;border:1px solid ' + C.line + ';background:transparent;color:#cbd5e1;font-size:15px"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button>' +
            '<div style="min-width:0"><div style="font-size:15px;font-weight:700;line-height:20px;overflow-wrap:anywhere">' + esc(t.name || '예약 작업') + '</div>' +
            '<div style="font-size:12px;color:' + C.mute + ';margin-top:2px">' + esc(x.at || '시각 모름') + (x.status ? ' · ' + esc(x.status) : '') + '</div></div></div>' +
            '<div data-cr-runbody style="flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:14px 16px calc(28px + env(safe-area-inset-bottom,0px))"><div style="max-width:760px;margin:0 auto">' +
            (x.none ? soft('이 실행은 끝에 남긴 답 글이 없거나, 기록을 읽어 오지 못했습니다.') : md(x.text, 15)) +
            (x.cut ? soft('글이 길어 앞부분만 담았습니다 — 전체는 Claude 앱에서 이 작업을 열면 보입니다.') : '') +
            soft('목록을 올리는 예약 작업이 옮겨 적은 사본입니다.') + '</div></div>';
        el.querySelector('[data-cr-runclose]').addEventListener('click', closeRun);
        document.body.appendChild(el);
        if (window.PopupStack) window.PopupStack.push('cr-run-popup', closeRun);
    }

    /** 답 글 창을 닫는다(없으면 아무 일도 없다). 뒤로가기 목록에서도 뺀다. [연계] ← openRun 의 [닫기] · PopupStack(휴대폰 뒤로가기) */
    function closeRun() {
        var el = document.getElementById('cr-run-popup');
        if (el && el.parentNode) el.parentNode.removeChild(el);
        if (window.PopupStack) window.PopupStack.remove('cr-run-popup');
    }

    /** 예약 작업 목록(목록을 읽을 수 있는 예약 작업이 주기마다 서버에 올린 것 — 「몇 시 기준」을 꼭 보이고, 주기의 두 배가 지나면 「오래됨」으로 알린다) + 다른 방 바로 가기. 번호가 실린 줄은 누르면 안쪽이 펼쳐진다(다시 누르면 접힌다). @param {object} v 서버 state @param {?object} task 펼친 작업의 내용 @returns {string} [연계] ← listHtml → taskDetailHtml */
    function tasksHtml(v, task) {
        var t = v.tasks;
        var head = '<div style="font-size:13px;color:#cbd5e1">' + (t ? '<b>' + esc(hm(t.at)) + ' 기준</b> · ' + t.list.length + '개' : '아직 올라온 목록이 없습니다') + '</div>';
        var err = t && t.stale ? warn('목록이 오래됐습니다 — ' + esc(t.every_hours) + '시간마다 올라와야 하는데 ' + esc(hm(t.at)) + ' 뒤로 새 목록이 없습니다. 목록을 읽어 올리는 예약 작업이 멈췄을 수 있습니다. 아래는 그때 목록입니다.') : '';
        var rows = t ? t.list.map(function (x) {
            var open = !!x.id && ui.task === x.id;
            var line = '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b style="font-size:13px;min-width:0;overflow-wrap:anywhere">' + esc(x.name) + '</b><span style="display:flex;align-items:center;gap:8px;flex:none">' + badge(x.enabled ? '켜짐' : '꺼짐', x.enabled ? C.green : C.mute) +
                (x.id ? '<i class="fa-solid fa-chevron-' + (open ? 'up' : 'down') + '" aria-hidden="true" style="color:' + C.mute + ';font-size:12px"></i>' : '') + '</span></div>' +
                '<div style="font-size:12px;color:' + C.mute + ';line-height:18px;margin-top:4px;overflow-wrap:anywhere">' + (x.schedule ? '주기 ' + esc(x.schedule) + ' · ' : '') + (x.next ? '다음 ' + esc(x.next) + ' · ' : '') + '마지막 ' + esc(x.last_status || '기록 없음') + (x.last_at ? ' (' + esc(x.last_at) + ')' : '') + '</div>';
            if (!x.id) return card(line);   // 번호 없이 올라온 줄(옛 목록)은 펼칠 것이 없다
            return '<div data-cr-task="' + esc(x.id) + '" style="background:' + C.card + ';border:1px solid ' + (open ? C.cyan : C.line) + ';border-radius:14px;padding:0 14px 12px">' +
                '<button data-cr-act="task" data-id="' + esc(x.id) + '" aria-expanded="' + open + '" style="display:block;width:100%;text-align:left;background:transparent;border:0;padding:12px 0 0;color:' + C.text + ';min-height:44px">' + line + '</button>' +
                (open ? taskDetailHtml(task, t.every_hours) : '') + '</div>';
        }).join('') : '';
        var canOpen = t && t.list.some(function (x) { return x.id; });
        var note = '<div style="font-size:11px;color:' + C.mute + ';line-height:16px">' + (t ? (canOpen ? '작업을 누르면 하는 일과 실행 기록이 펼쳐집니다. ' : '') + '이 목록은 예약 작업이 ' + esc(t.every_hours) + '시간마다 읽어 올립니다. 그 사이에 바뀐 것은 다음 차례에 보입니다.' : '목록을 읽어 올리는 예약 작업이 주기마다 채웁니다. 작업마다 시작·끝·실패는 [보고함]에서 봅니다.') + '</div>';
        var others = (v.others || []).map(function (o) {
            return '<button data-cr-act="goto" data-screen="' + esc(o.screen) + '" style="display:flex;justify-content:space-between;align-items:center;gap:8px;min-height:44px;padding:0 14px;background:' + C.card + ';border:1px solid ' + C.line + ';border-radius:12px;color:' + C.text + ';font-size:13px"><span>' + esc(o.name) + ' 방</span>' +
                (o.pending == null ? badge('확인 못 함', C.red) : o.pending > 0 ? badge('볼 일 ' + o.pending + '건', C.amber) : badge('볼 일 없음', C.mute)) + '</button>';
        }).join('');
        return head + err + rows + note + (others ? '<b style="font-size:13px;margin-top:6px">다른 방 — 그 방의 결정은 그 방에서 답합니다</b>' + others : '');
    }

    /** 작업 보고함 — 예약 세션들이 남긴 시작·끝·실패 줄(최근 50줄, 최근 것부터). @returns {string} [연계] ← listHtml */
    function reportsHtml(v) {
        var rows = (v.reports || []).map(function (r) {
            var m = STAGE[r.stage] || [r.stage, C.mute];
            return card('<div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b style="font-size:13px;min-width:0;overflow-wrap:anywhere">' + esc(r.task) + '</b>' + badge(m[0], m[1]) + '</div>' +
                (r.text ? '<div style="font-size:13px;line-height:20px;color:#cbd5e1;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:4px">' + esc(r.text) + '</div>' : '') +
                '<div style="font-size:11px;color:#64748b;margin-top:4px">' + esc(hm(r.at)) + (r.pr_url ? ' · <a href="' + esc(r.pr_url) + '" target="_blank" rel="noopener" style="display:inline-block;padding:13px 0;color:' + C.cyan + '">변경 제안 보기</a>' : '') + (r.session_url ? ' · <a href="' + esc(r.session_url) + '" target="_blank" rel="noopener" style="display:inline-block;padding:13px 0;color:' + C.cyan + '">세션 열기</a>' : '') + '</div>', r.stage === 'failed' ? C.red : null);
        }).join('');
        return rows || '<div style="padding:12px;border-radius:10px;background:#0f1a2c;color:' + C.mute + ';font-size:13px;line-height:20px">아직 보고가 없습니다. 예약 작업이 시작·끝·실패를 알리면 여기에 한 줄씩 쌓입니다.</div>';
    }

    /** 대화방 하나 — 글(나 · 클로드 · 진행 줄)과 그 방의 「정하실 것」. 'new' 면 빈 방. @param {object} v state @param {?object} r call('/rooms/:id') 결과 @returns {string} [연계] ← draw */
    function roomHtml(v, r) {
        var back = '<button data-cr-act="back" style="min-height:44px;padding:0 12px;border-radius:12px;border:1px solid ' + C.line + ';background:' + C.card + ';color:#cbd5e1;font-size:13px"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> 목록</button>';
        if (ui.room === 'new') return '<div style="display:flex;align-items:center;gap:8px">' + back + '<b style="font-size:15px">새 대화</b></div>' +
            (v.connection && !v.connection.via ? warn('세션 연결 전입니다 — 지금 보내면 글만 저장되고 세션에 전달되지 않습니다.') : '') +
            '<div style="padding:12px;border-radius:10px;background:#0f1a2c;color:' + C.mute + ';font-size:13px;line-height:20px">아래에 글을 적어 보내면 새 세션이 떠서 일을 하고, 답을 이 방에 남긴 뒤 알림을 보냅니다. 코드를 고치는 일은 변경 제안(PR)까지만 올리고, 반영은 직접 승인하실 때만 됩니다. 비밀번호나 열쇠 같은 비밀 값은 여기에 적지 마세요.</div>';
        if (!r || r.status !== 200) return '<div style="display:flex;align-items:center;gap:8px">' + back + '</div>' + warn('대화방을 받지 못했습니다(' + esc(r ? r.status : '연결 실패') + ') — 잠시 뒤 다시 엽니다.');
        var room = r.body.room, job = room.job;
        var st = job ? badge((JOB[job.status] || [job.status])[0], (JOB[job.status] || [0, C.mute])[1]) : room.closed ? badge('보관', C.mute) : '';
        var msgs = room.msgs.map(function (m) {
            if (m.role === 'note') return '<div data-cr-note style="align-self:center;max-width:92%;font-size:12px;color:' + C.mute + ';background:#0f1a2c;border-radius:999px;padding:6px 12px;text-align:center">' + esc(m.text) + ' · ' + esc(hm(m.at).slice(6)) + '</div>';
            var mine = m.role === 'admin';
            return '<div data-cr-bubble="' + m.role + '" style="align-self:' + (mine ? 'flex-end' : 'flex-start') + ';max-width:88%;background:' + (mine ? '#0e3a47' : C.card) + ';border:1px solid ' + (m.failed ? C.red : mine ? '#155e75' : C.line) + ';border-radius:14px;padding:10px 12px">' +
                (mine ? '<div style="font-size:14px;line-height:21px;white-space:pre-wrap;overflow-wrap:anywhere">' + esc(m.text) + '</div>'   // 내가 쓴 글은 쓴 그대로
                    : md(m.text, 14)) +   // 클로드의 답은 제목·표·굵은 글씨로 그린다
                (m.pr_url ? '<div><a href="' + esc(m.pr_url) + '" target="_blank" rel="noopener" style="display:inline-block;padding:13px 0;color:' + C.cyan + ';font-size:13px"><i class="fa-solid fa-code-pull-request" aria-hidden="true"></i> 변경 제안 보기</a></div>' : '') +
                '<div style="font-size:11px;color:#64748b;margin-top:4px">' + (mine ? '나' : m.failed ? '클로드 — 실패' : '클로드') + ' · ' + esc(hm(m.at)) + (m.pending ? ' · <span style="color:' + C.amber + '">아직 세션이 가져가지 않음</span>' : '') + '</div></div>';
        }).join('');
        var decs = (r.body.decisions || []).filter(function (d) { return !d.handled_at; }).map(function (d) { return decisionHtml(d, false); }).join('');
        var stuck = !job && room.waiting > 0;
        return '<div style="display:flex;align-items:center;gap:8px">' + back + '<b style="font-size:15px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(room.title) + '</b>' + st +
            // 보관 단추는 글 칸에서 떨어진 맨 위에 둔다 — 글 칸 바로 위에 「대화방 닫기」로 있을 때 「화면에서 나가기」로 읽혀 잘못 눌렸다(2026-12-15 운영).
            btn('close', room.closed ? '다시 열기' : '보관', C.mute, false, ' data-closed="' + (room.closed ? '0' : '1') + '" aria-label="' + (room.closed ? '보관한 대화 다시 열기' : '이 대화 보관') + '"') + '</div>' +
            '<div data-cr-msgs style="display:flex;flex-direction:column;gap:8px">' + (msgs || '<div style="color:' + C.mute + ';font-size:13px">글이 없습니다.</div>') + '</div>' + decs +
            (job && job.session_url ? '<a href="' + esc(job.session_url) + '" target="_blank" rel="noopener" style="display:inline-block;padding:13px 0;font-size:12px;color:' + C.cyan + '">이 세션을 클로드 앱에서 열기</a>' : '') +
            (stuck ? warn('전달되지 않은 글·답이 ' + room.waiting + '건 있습니다.') : '') +
            (stuck ? '<div style="display:flex;gap:8px;flex-wrap:wrap">' + btn('retry', '<i class="fa-solid fa-rotate-right" aria-hidden="true"></i> 다시 보내기', C.amber, true) + '</div>' : '') +
            (room.closed ? '<div data-cr-closedhint style="font-size:12px;color:' + C.mute + ';line-height:18px">보관한 대화입니다 — 아래에 글을 적어 보내면 다시 열리고, 앞선 대화를 이어받은 세션이 답합니다.</div>' : '');
    }

    /**
     * 다른 방으로 간다 — 알림을 눌렀을 때와 같은 길(push_open.js)로 그 방까지 연다.
     * 그 길은 「관리자 모드」가 켜진 기기에서만 열리므로(push_open.js openTab), 꺼져 있거나 그 파일이 없으면 큰 탭만 연다.
     * @param {string} screen 화면 열쇠(예 'ai.chatbot.autorun') [연계] ← act
     */
    function goto(screen) {
        var po = window.SeagnalPushOpen, adminMode = false;
        try { adminMode = localStorage.getItem('seagnal_admin_mode') === 'true'; } catch (e) { /* 저장소를 못 읽으면 큰 탭만 연다 */ }
        if (adminMode && po && typeof po.open === 'function' && po.open('/?tab=admin&admin=' + encodeURIComponent(screen))) return;
        if (typeof window.switchUnifiedAdminTab === 'function') window.switchUnifiedAdminTab(String(screen).split('.')[0]);
    }

    /**
     * 버튼 하나의 동작. 서버가 거절하면 그 까닭을 맨 위 알림 줄에 보인다(조용히 넘어가지 않는다).
     * @param {HTMLElement} box @param {HTMLElement} b 눌린 버튼 @returns {Promise<void>} [연계] ← renderClaudeRelayTab(클릭 위임) → call · draw
     */
    async function act(box, b) {
        var a = b.getAttribute('data-cr-act'), id = b.getAttribute('data-id'), r;
        var fired = function (f) { return f && f.fired ? (f.unknown ? '보냈습니다 — 전달됐는지는 세션이 시작하면 알 수 있습니다.' : '세션에 전달했습니다 — 답이 오면 알림을 보냅니다.') : (WHY[f && f.why] || '세션을 깨우지 못했습니다(' + ((f && f.why) || '까닭 모름') + ').'); };
        try {
            if (a === 'hide') { say(box, ''); return; }
            else if (a === 'sub') { ui.sub = b.getAttribute('data-sub'); say(box, ''); }
            else if (a === 'task') { ui.task = ui.task === id ? null : id; say(box, ''); }   // 누르면 펼치고, 펼친 것을 다시 누르면 접는다
            else if (a === 'run') {   // 실행 한 줄 — 마지막으로 받은 내용에서 그 실행을 찾아 큰 창으로 연다(다시 그리지 않는다)
                var d = ui.detail, hit = d && d.id === ui.task ? (d.runs || []).filter(function (x, k) { return (x.at || 'n' + k) === id; })[0] : null;
                if (hit) openRun(d, hit);
                return;
            }
            else if (a === 'new') { go(box, 'new'); say(box, ''); }
            else if (a === 'open') { go(box, id); say(box, ''); }
            else if (a === 'back') { go(box, null); say(box, ''); }
            else if (a === 'goto') { goto(b.getAttribute('data-screen')); return; }
            else if (a === 'send') {
                var ta = box.querySelector('[data-cr-text]'), text = ta.value.trim(), from = ui.room;
                if (!text) say(box, '보낼 글을 적어 주세요.');
                else if (ui.sending) return;
                else {
                    // 서버는 세션을 깨운 뒤에 답한다(길면 1분) — 그동안 「보내는 중」을 보이고 버튼을 흐리게 한다.
                    ui.sending = true; b.disabled = true; b.style.opacity = '.5'; say(box, '보내는 중입니다…');
                    try { r = await post('/ask', from === 'new' ? { text: text } : { room: from, text: text }); }
                    finally { ui.sending = false; b.disabled = false; b.style.opacity = '1'; }
                    if (r.status === 200) {
                        delete ui.drafts[from];
                        // 기다리는 사이 다른 화면으로 갔거나 글을 더 썼으면 건드리지 않는다(쓰던 글을 지우거나 방으로 끌고 들어가지 않는다).
                        if (ui.room === from) { if (ta.value.trim() === text) ta.value = ''; else ui.drafts[r.body.room] = ta.value; ui.room = r.body.room; ui.seen = ''; }
                        say(box, fired(r.body.fire));
                    } else say(box, '보내지 못했습니다: ' + (r.body.error || r.status));
                }
            }
            else if (a === 'retry') { r = await post('/rooms/' + encodeURIComponent(ui.room) + '/retry'); say(box, r.status === 200 ? fired(r.body.fire) : '다시 보내지 못했습니다: ' + (r.body.error || r.status)); }
            else if (a === 'close') { r = await post('/rooms/' + encodeURIComponent(ui.room) + '/close', { closed: b.getAttribute('data-closed') === '1' }); if (r.status === 200) { if (r.body.closed) go(box, null); say(box, r.body.closed ? '대화를 보관했습니다 — 목록 아래에 남고, 글을 보내면 다시 열립니다.' : '대화를 다시 열었습니다.'); } else say(box, '바꾸지 못했습니다: ' + (r.body.error || r.status)); }
            else if (a === 'answer' || a === 'answer-text') {
                var body = a === 'answer' ? { choice: +b.getAttribute('data-choice') } : { text: (ui.dec[id] || '').trim() };
                if (a === 'answer-text' && !body.text) say(box, '답을 적어 주세요.');
                else { r = await post('/decisions/' + encodeURIComponent(id) + '/answer', body); if (r.status === 200) { delete ui.dec[id]; say(box, '답했습니다. ' + (r.body.fire && r.body.fire.why === 'busy' ? '세션이 이미 깨워져 있습니다 — 아직 시작 전이면 이 답을 바로 받고, 일하는 중이면 그 세션이 끝난 뒤 다음 세션이 받습니다.' : fired(r.body.fire))); } else say(box, '답하지 못했습니다: ' + (r.body.error || r.status)); }
            }
            else if (a === 'channel') {
                var use = b.getAttribute('data-use');
                if (use === 'autorun' && !confirm('법령 자동 반영 예약 작업의 지침에 「클로드 방」 안내 문단이 들어가 있나요?\n지금 시험 세션을 한 번 깨워 봅니다. 문단이 없으면 5분 뒤 「연결 시험 실패」로 꺼집니다.')) return;
                r = await post('/channel', { use: use });
                say(box, r.status !== 200 ? '바꾸지 못했습니다: ' + (r.body.error || r.status) : r.body.channel === 'probing' ? '연결 시험 세션을 깨웠습니다 — 세션이 응답하면 연결이 켜집니다(길면 5분).' : r.body.channel === 'autorun' ? '창구가 켜져 있습니다.' : '창구를 껐습니다.');
            }
        } catch (e) { console.warn('[관리자 클로드] 버튼 동작 실패:', a, e && e.message); say(box, '실패: ' + (e && e.message)); }
        if (box.isConnected) draw(box, true);
    }

    /** 탭 버튼의 N 뱃지를 지금 상태에 맞춘다 — 답 안 한(또는 세션이 처리하지 못한) 「정하실 것」이나 전달 안 된 글이 있으면 N. @param {object} v 서버 state [연계] ← draw · refreshClaudeRelayBadge */
    function setBadge(v) {
        var btnEl = document.querySelector('.admin-main-tab[data-tab="claude"]'); if (!btnEl) return;
        var cur = btnEl.querySelector('[data-claude-badge]');
        var on = (v.decisions || []).some(function (d) { return !d.answer || d.unhandled; }) || (v.rooms || []).some(function (x) { return !x.closed && !x.job && x.waiting > 0; });
        if (on && !cur) { var n = document.createElement('span'); n.className = 'new-badge'; n.textContent = 'N'; n.setAttribute('data-claude-badge', ''); n.setAttribute('aria-label', '클로드 — 볼 일 있음'); n.style.cssText = 'position:absolute;top:4px;right:6px;'; btnEl.style.position = 'relative'; btnEl.appendChild(n); }
        else if (!on && cur) cur.remove();
    }

    /**
     * 관리자 센터를 열 때 「클로드」 탭 N 뱃지를 맞춘다(탭을 보는 동안에는 draw 가 폴링마다 다시 맞춘다).
     * 상태를 못 받으면 뱃지를 건드리지 않고 콘솔에 남긴다(조석·저장소 뱃지와 같은 관례). @returns {Promise<void>} [연계] ← admin.js showUnifiedAdminModal → setBadge
     */
    async function refreshClaudeRelayBadge() {
        try { var r = await call('/state'); if (r.status === 200) setBadge(r.body || {}); else console.warn('[관리자] 클로드 뱃지 확인 실패:', r.status); }
        catch (e) { console.warn('[관리자] 클로드 뱃지 확인 실패:', e && e.message); }
    }

    window.renderClaudeRelayTab = renderClaudeRelayTab;
    window.refreshClaudeRelayBadge = refreshClaudeRelayBadge;
})();
