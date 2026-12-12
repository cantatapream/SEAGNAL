/**
 * ============================================================================
 * 파일명: js/admin/admin_chat.js
 * 역할: 관리자 센터 → 제보·신고 → 「관리자와 대화」 탭. 사용자와 1:1 대화 목록과 대화방(읽기·답장·사진·종료·차단).
 *       옛 「기능 제보」 관리 화면을 대신한다(2026-12-08 사용자 확정).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : admin/admin_report.js(_reportDisplayName 닉네임 없을 때 이름 · _blockReportUser 차단 창 ·
 *                    _setAdminChatBadge/_refreshAdminChatBadge 하위탭 숫자) · notice/board/image_compress.js(compressImageToJpeg — 사진 100KB 축소) ·
 *                    admin/admin.js(fetch 래퍼가 /api/admin-chat/… 에 X-Admin-Token 을 붙인다) · core/backbutton.js(PopupStack — 뒤로가기) ·
 *                    engagement/report_user.js(updateReportBadge — 위쪽 봉투 숫자, 있으면 부른다)
 *  - 서버 API      : GET /api/admin-chat/rooms · GET /api/admin-chat/rooms/:key · POST /api/admin-chat/rooms/:key/messages ·
 *                    POST /api/admin-chat/rooms/:key/close · POST …/reset-secret · DELETE /api/admin-chat/rooms/:key(대화방 삭제) ·
 *                    GET /api/admin-chat/image/:file (local_server/routes/admin_chat.js)
 *  - 마크업        : 따로 없다 — admin_report.js 가 만든 #report-panel-chat 안에 그린다(모양은 이 파일의 <style id="admin-chat-styles">)
 *  - 나를 쓰는 곳  : admin_report.js renderUnifiedReportContent · _switchReportSubTab → window.renderAdminChatList(panel)
 * ============================================================================
 *
 * [설명]
 * - renderAdminChatList(container): 대화 목록(전체/안 읽음/답장 필요/종료됨 · 검색). 보는 동안 5초마다 새로 받는다.
 * - 줄을 누르면 같은 칸에 대화방. 보는 동안 5초마다 새 메시지를 받고 읽음 처리(markRead=1)한다.
 * - 5초 확인은 언제나 하나만 돈다(_timer). 그린 칸이 화면에서 사라지면 스스로 멈추고, 앱이 뒤로 가 있으면 쉰다.
 *
 * [로딩 순서] admin_report.js 다음 (index2.html — 그 파일의 차단 창·이름 함수를 빌려 쓴다)
 * ============================================================================
 */

(function () {
    'use strict';

    const POLL_MS = 5000;                  // 새로 받는 간격 (목록·대화방 같다)
    const MAX_TEXT = 1000;                 // 메시지 글자 수 — 서버 MAX_TEXT 와 같다
    const MAX_IMAGES = 3;                  // 한 번에 보낼 사진 — 서버 MAX_IMAGES 와 같다
    const MAX_IMAGE_BYTES = 100 * 1024;    // 사진 한 장 — 서버 MAX_IMAGE_BYTES 와 같다(넘으면 서버가 400)
    const AVATAR_COLORS = ['#fbbf24', '#7dd3fc', '#86efac', '#c4b5fd', '#fca5a5', '#f9a8d4', '#fdba74'];
    const ROOM_BACK_ID = 'admin-chat-room';            // 뒤로가기 → 대화방에서 목록으로
    const VIEWER_ID = 'admin-chat-image-viewer';       // 뒤로가기 → 사진 크게 보기 닫기

    let _timer = null;       // 지금 도는 5초 확인(목록이든 대화방이든 하나뿐)
    let _gen = 0;            // 화면을 새로 그릴 때마다 1 올린다 — 늦게 온 옛 화면의 응답을 버린다
    let _filter = 'all';     // 'all' | 'unread' | 'reply' | 'closed' — 대화방에 갔다 와도 그대로
    let _search = '';        // 검색 글 — 대화방에 갔다 와도 그대로
    let _rooms = [];         // 마지막으로 받은 목록
    let _listErr = '';       // 목록을 못 받았으면 그 까닭
    let _listBusy = 0;       // 목록을 받는 중인 화면 번호(_gen) — 같은 화면에서 겹쳐 받지 않는다
    let _room = null;        // 열린 대화방 상태(_openRoom 이 만든다)

    // ========================================================================
    // 작은 도구
    // ========================================================================

    /**
     * HTML 에 넣을 글을 안전하게 바꾼다(사용자가 쓴 글·닉네임·기기 번호).
     * 예: _esc('<b>') → '&lt;b&gt;'
     * @param {*} s @returns {string}
     * [연계] ← 이 파일의 모든 그리기
     */
    function _esc(s) {
        if (s == null) return '';
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    /**
     * 화면에 보일 이름. 닉네임이 없으면(옛 제보에서 옮긴 방 등) 기기 번호로 만든 해양 닉네임.
     * 예: _name({ nickname:null, deviceId:'dev_1' }) → '파란돌고래123'
     * @param {{nickname?:string, deviceId?:string}} r @returns {string}
     * [연계] → admin_report.js _reportDisplayName (댓글·옛 제보와 같은 규칙)
     */
    function _name(r) {
        if (typeof window._reportDisplayName === 'function') return window._reportDisplayName(r);
        return (r && r.nickname) || '사용자';
    }

    /**
     * 보낸 곳 이름표 HTML — 앱 · 모바일 웹 · PC 웹(사용자 확정 2026-12-10 「pc에서 1:1 문의준것과 휴대폰 웹 브라우져에서 문의준것
     * 그리고 앱을 통해 문의준것에 대한 구분이 되었으면 좋겠는데 관리자 페이지에서」). 모르면(이 기능 전 글·옛 제보) 빈 글.
     * 'ios' = 아이폰·아이패드(사용자 확정 2026-12-12 「모바일웹이 아닌 Ios로 표시되게」) — 그 전에 온 아이폰 글은 '모바일 웹'으로 남는다.
     * 사용자 화면이 정해 보낸 값이라(report_user.js chatSource) 알아보기용일 뿐이다.
     * 예: _sourceTag('app') → '<span …>📱 앱</span>' · _sourceTag(null) → ''
     * @param {string|null} src 'app'|'ios'|'mobile'|'pc' @param {boolean} [small] 말풍선 옆 작은 글씨 @returns {string}
     * [연계] ← _rowHTML(목록 꼬리표) · _drawHead(정보 줄) · _msgHTML(사용자 말풍선 시각 옆) / 서버 routes/admin_chat.js SOURCES
     */
    function _sourceTag(src, small) {
        const t = { app: ['fa-solid fa-mobile-screen-button', '앱', '#86efac', 'rgba(34,197,94,0.14)'],
            ios: ['fa-brands fa-apple', 'iOS', '#e2e8f0', 'rgba(226,232,240,0.12)'],
            mobile: ['fa-solid fa-globe', '모바일 웹', '#7dd3fc', 'rgba(56,189,248,0.14)'],
            pc: ['fa-solid fa-desktop', 'PC 웹', '#c4b5fd', 'rgba(167,139,250,0.14)'] }[src];
        if (!t) return '';
        if (small) return `<span class="ac-src" data-ac-src="${src}" style="color:${t[2]};">${t[1]}</span>`;
        return `<span class="ac-tag ac-src" data-ac-src="${src}" style="color:${t[2]};background:${t[3]};"><i class="${t[0]}"></i> ${t[1]}</span>`;
    }

    /**
     * 대화방 열쇠로 동그라미 색을 고른다(같은 사람은 늘 같은 색).
     * 예: _avatarColor('c3f1…') → '#7dd3fc'
     * @param {string} key @returns {string}
     * [연계] ← _rowHTML · _drawHead
     */
    function _avatarColor(key) {
        let h = 0;
        const s = String(key || '');
        for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
        return AVATAR_COLORS[h % AVATAR_COLORS.length];
    }

    /**
     * 시각 글을 밀리초로. 못 읽으면 NaN.
     * 예: _ms('2026-12-08T12:45:00.000+09:00') → 1796…
     * @param {string} at @returns {number}
     */
    function _ms(at) { return at ? Date.parse(at) : NaN; }

    /**
     * 밀리초를 한국 시각(KST) 조각으로 — 휴대폰 시간대와 상관없이 KST 로 보인다.
     * 예: _kst(ms) → { y:2026, m:12, d:8, wd:2, h:14, mi:2 }
     * @param {number} ms @returns {{y:number,m:number,d:number,wd:number,h:number,mi:number}}
     * [연계] ← 아래 날짜·시각 글 함수들
     */
    function _kst(ms) {
        const t = new Date(ms + 9 * 3600 * 1000);
        return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), wd: t.getUTCDay(), h: t.getUTCHours(), mi: t.getUTCMinutes() };
    }

    /** 날짜 열쇠(KST). 예: _dayKey(ms) → '2026-12-8' @param {number} ms @returns {string} */
    function _dayKey(ms) { const k = _kst(ms); return k.y + '-' + k.m + '-' + k.d; }

    /** 시각 글. 예: _timeLabel(ms) → '오후 2:02' @param {number} ms @returns {string} */
    function _timeLabel(ms) {
        const k = _kst(ms);
        return (k.h < 12 ? '오전 ' : '오후 ') + (k.h % 12 || 12) + ':' + String(k.mi).padStart(2, '0');
    }

    /**
     * 날짜 구분 줄 글.
     * 예: 오늘 → '오늘' · 어제 → '어제' · 올해 → '12월 7일 월요일' · 지난해 → '2025년 12월 7일 일요일'
     * @param {number} ms @returns {string}
     * [연계] ← _appendMessages
     */
    function _dayLabel(ms) {
        const now = Date.now(), key = _dayKey(ms);
        if (key === _dayKey(now)) return '오늘';
        if (key === _dayKey(now - 24 * 3600 * 1000)) return '어제';
        const k = _kst(ms), wd = '일월화수목금토'.charAt(k.wd);
        return (k.y !== _kst(now).y ? k.y + '년 ' : '') + k.m + '월 ' + k.d + '일 ' + wd + '요일';
    }

    /**
     * 목록 줄의 짧은 시각.
     * 예: 오늘 → '오전 9:15' · 어제 → '어제' · 올해 → '12월 5일' · 지난해 → '2025. 12. 5.'
     * @param {number} ms @returns {string}
     * [연계] ← _rowHTML
     */
    function _shortTime(ms) {
        if (isNaN(ms)) return '';
        const now = Date.now(), key = _dayKey(ms), k = _kst(ms);
        if (key === _dayKey(now)) return _timeLabel(ms);
        if (key === _dayKey(now - 24 * 3600 * 1000)) return '어제';
        if (k.y === _kst(now).y) return k.m + '월 ' + k.d + '일';
        return k.y + '. ' + k.m + '. ' + k.d + '.';
    }

    /**
     * 파일 크기 글. 예: _size(2400000) → '2.3MB' · _size(96000) → '94KB'
     * @param {number} b 바이트 @returns {string}
     * [연계] ← 사진 미리보기 「원본 → 축소」
     */
    function _size(b) {
        if (b >= 1024 * 1024) return (b / 1024 / 1024).toFixed(1) + 'MB';
        return Math.max(1, Math.round(b / 1024)) + 'KB';
    }

    /**
     * 차단 해제일 글(KST). 예: 'permanent' → '영구' · '2026-12-15T05:30:00.000Z' → '2026년 12월 15일 14:30'
     * @param {string} until @returns {string}
     * [연계] ← _drawHead (서버 blocked.until — routes/report.js 가 정한 값)
     */
    function _untilLabel(until) {
        if (until === 'permanent') return '영구';
        const ms = _ms(until);
        if (isNaN(ms)) return String(until || '알 수 없음');
        const k = _kst(ms);
        return k.y + '년 ' + k.m + '월 ' + k.d + '일 ' + String(k.h).padStart(2, '0') + ':' + String(k.mi).padStart(2, '0');
    }

    /**
     * JSON 을 받는다. 서버가 거절하면(401 관리자 확인 만료·404 등) 「HTTP 상태 — 서버 글」로 오류를 던진다.
     * 예: await _getJSON('/api/admin-chat/rooms') → { rooms:[…] }
     * @param {string} path @returns {Promise<object>}
     * [연계] → fetch(admin.js 래퍼가 관리자 열쇠를 붙인다) ← _loadList · _openRoom · _fetchNew
     */
    async function _getJSON(path) {
        const res = await fetch(CONFIG.API_BASE + path);
        if (!res.ok) {
            let msg = '';
            try { msg = (await res.json()).error || ''; } catch (e) { /* 글이 없는 거절 — 상태 번호만 쓴다 */ }
            throw new Error('HTTP ' + res.status + (msg ? ' — ' + msg : ''));
        }
        return res.json();
    }

    /**
     * 5초 확인을 멈춘다. 예: _stopPoll()
     * [연계] ← 화면을 새로 그릴 때마다 · _startPoll(칸이 사라졌을 때)
     */
    function _stopPoll() { if (_timer) { clearInterval(_timer); _timer = null; } }

    /**
     * 5초 확인을 시작한다(앞의 것은 멈춘다 — 늘 하나뿐). 칸(rootEl)이 화면에서 사라지면 스스로 멈추고,
     * 앱이 뒤로 가 있으면(visibilityState ≠ visible) 그 차례는 쉰다.
     * 예: _startPoll(root, () => _loadList(root, gen))
     * @param {Element} rootEl 이 화면의 맨 바깥 칸 @param {Function} fn 5초마다 부를 일
     * [연계] ← renderAdminChatList · _openRoom
     */
    function _startPoll(rootEl, fn) {
        _stopPoll();
        _timer = setInterval(function () {
            if (!document.contains(rootEl)) {
                _stopPoll();
                // 대화방이 떠 있던 채 관리자 창이 닫혔거나 다른 탭으로 갔다 — 뒤로가기 자리도 치운다.
                if (window.PopupStack) window.PopupStack.remove(ROOM_BACK_ID);
                return;
            }
            if (document.visibilityState !== 'visible') return;
            fn();
        }, POLL_MS);
    }

    /**
     * 상단 숫자들을 새로 맞춘다 — 하위탭 「관리자와 대화」 숫자 + 위쪽 봉투 숫자.
     * 예: 대화방을 열어 읽음 처리한 뒤 _refreshBadges()
     * @returns {void}
     * [연계] → admin_report.js window._refreshAdminChatBadge · report_user.js window.updateReportBadge (있으면)
     */
    function _refreshBadges() {
        if (typeof window._refreshAdminChatBadge === 'function') window._refreshAdminChatBadge();
        if (typeof window.updateReportBadge === 'function') window.updateReportBadge();
    }

    /**
     * 이 파일의 모양(<style>)을 한 번만 붙인다. admin_report.js 의 어두운 관리자 화면 모양에 맞춘다.
     * [연계] ← renderAdminChatList · _openRoom
     */
    function _injectStyles() {
        if (document.getElementById('admin-chat-styles')) return;
        const style = document.createElement('style');
        style.id = 'admin-chat-styles';
        style.textContent = `
            .ac-root { color:#e2e8f0; }
            .ac-search { width:100%; height:40px; box-sizing:border-box; padding:0 14px; border-radius:10px; border:1px solid #334155; background:#0f172a; color:#e2e8f0; font-size:13px; font-family:inherit; }
            .ac-search::placeholder { color:#94a3b8; }
            .ac-chips { display:flex; gap:6px; flex-wrap:wrap; margin:10px 0; }
            .ac-chip { height:32px; padding:0 12px; border-radius:8px; border:1px solid #334155; background:transparent; color:#cbd5e1; font-size:12px; cursor:pointer; font-family:inherit; }
            .ac-chip.active { border-color:#3b82f6; background:rgba(59,130,246,0.2); color:#93c5fd; font-weight:700; }
            .ac-cnt { background:#ef4444; color:#fff; font-size:11px; padding:0 6px; border-radius:8px; margin-left:2px; }
            .ac-row { display:flex; gap:12px; padding:13px 10px; border-bottom:1px solid #1e293b; cursor:pointer; border-radius:6px; }
            .ac-row:hover { background:rgba(255,255,255,0.04); }
            .ac-row.unread { background:rgba(59,130,246,0.07); }
            .ac-avatar { width:44px; height:44px; border-radius:50%; color:#0f172a; font-weight:700; font-size:16px; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
            .ac-tag { font-size:11px; padding:1px 6px; border-radius:4px; flex-shrink:0; }
            .ac-topic { font-size:11px; color:#cbd5e1; background:rgba(148,163,184,0.14); padding:1px 6px; border-radius:4px; flex-shrink:0; }
            .ac-head { position:sticky; top:0; z-index:2; display:flex; flex-wrap:wrap; align-items:center; gap:2px 4px; min-height:56px; background:#1a1f2e; border:1px solid #334155; border-radius:10px 10px 0 0; padding:0 6px; }
            /* 이름 칸은 적어도 140px — 휴대폰처럼 좁으면 단추 묶음(.ac-head-acts)이 둘째 줄 오른쪽으로 내려간다
               (2026-12-08 사용자 화면 사진: 단추가 한 줄에 다 들어가려다 좌우로 튀어나가고 이름 칸이 0이 되어 이름이 안 보였다) */
            .ac-head-name { flex:1 1 140px; min-width:0; padding-left:6px; }
            .ac-head-acts { display:flex; align-items:center; gap:4px; margin-left:auto; padding-bottom:4px; flex-shrink:0; }
            .ac-head-acts .ac-icon-btn { width:38px; height:38px; }
            .ac-icon-btn { width:44px; height:44px; border:none; background:transparent; color:#e2e8f0; font-size:1.05rem; cursor:pointer; flex-shrink:0; }
            .ac-head-btn { height:34px; padding:0 10px; border-radius:8px; background:transparent; font-size:12px; cursor:pointer; flex-shrink:0; font-family:inherit; }
            .ac-info { display:flex; gap:8px; align-items:center; flex-wrap:wrap; padding:8px 12px; background:rgba(59,130,246,0.08); border:1px solid #1e293b; border-top:none; font-size:12px; color:#cbd5e1; }
            .ac-block-note { padding:8px 12px; background:rgba(251,146,60,0.1); border:1px solid rgba(251,146,60,0.3); border-top:none; color:#fdba74; font-size:12px; }
            .ac-msgs { display:flex; flex-direction:column; gap:10px; padding:12px 4px 8px; min-height:160px; }
            .ac-day { align-self:center; padding:3px 12px; border-radius:999px; background:rgba(148,163,184,0.12); font-size:11.5px; color:#94a3b8; }
            .ac-m-u { display:flex; align-items:flex-end; gap:6px; }
            .ac-m-a { display:flex; justify-content:flex-end; align-items:flex-end; gap:6px; }
            .ac-col { display:flex; flex-direction:column; gap:4px; max-width:78%; min-width:0; }
            .ac-b-u { padding:9px 12px; border-radius:4px 16px 16px 16px; background:#1e293b; border:1px solid #334155; font-size:14px; line-height:1.5; white-space:pre-wrap; word-break:break-word; }
            .ac-b-a { padding:9px 12px; border-radius:16px 16px 4px 16px; background:#2563eb; color:#fff; font-size:14px; line-height:1.5; white-space:pre-wrap; word-break:break-word; }
            .ac-meta { display:flex; flex-direction:column; flex-shrink:0; font-size:11px; color:#94a3b8; }
            .ac-thumbs { display:flex; gap:4px; flex-wrap:wrap; }
            .ac-thumb { width:110px; height:110px; object-fit:cover; border-radius:10px; border:1px solid #334155; cursor:pointer; background:#1e293b; }
            .ac-composer { position:sticky; bottom:0; z-index:2; background:#0f172a; border-top:1px solid #1e293b; padding:8px 4px 10px; display:flex; flex-direction:column; gap:8px; }
            .ac-text { flex:1; min-width:0; min-height:44px; max-height:140px; box-sizing:border-box; padding:11px 14px; border-radius:22px; border:1px solid #334155; background:#1e293b; color:#e2e8f0; font-size:14px; font-family:inherit; resize:vertical; }
            .ac-round { width:44px; height:44px; border-radius:50%; display:flex; align-items:center; justify-content:center; cursor:pointer; flex-shrink:0; }
            .ac-round:disabled { opacity:0.5; cursor:default; }
        `;
        document.head.appendChild(style);
    }

    // ========================================================================
    // 1. 대화 목록
    // ========================================================================

    /**
     * 「관리자와 대화」 목록을 칸에 그린다. 고른 필터·검색 글은 대화방에 갔다 와도 그대로다.
     * 보는 동안 5초마다 GET /api/admin-chat/rooms 로 새로 받는다(칸이 사라지면 멈춤).
     * 예: window.renderAdminChatList(document.getElementById('report-panel-chat'))
     * @param {Element} container 그릴 칸
     * @returns {void}
     * [연계] ← admin_report.js renderUnifiedReportContent · _switchReportSubTab · 대화방 [←]·뒤로가기 / → _loadList · _openRoom
     */
    window.renderAdminChatList = function (container) {
        if (!container) return;
        _stopPoll();
        _leaveRoom();
        const myGen = ++_gen;
        _injectStyles();
        container.innerHTML = `
            <div class="ac-root" data-ac-view="list">
                <input type="search" class="ac-search" placeholder="닉네임·내용·기기 번호 검색" aria-label="닉네임·내용·기기 번호 검색" value="${_esc(_search)}">
                <div class="ac-chips"></div>
                <div class="ac-err" style="display:none;margin-bottom:8px;padding:8px 10px;border-radius:8px;background:rgba(248,113,113,0.1);border:1px solid rgba(248,113,113,0.35);color:#f87171;font-size:12px;"></div>
                <div class="ac-rows">
                    <div style="text-align:center;padding:40px;color:#64748b;"><i class="fa-solid fa-circle-notch fa-spin"></i> 로딩 중...</div>
                </div>
            </div>`;
        const root = container.firstElementChild;
        root.querySelector('.ac-search').addEventListener('input', function (e) { _search = e.target.value; _drawRows(root); });
        root.querySelector('.ac-chips').addEventListener('click', function (e) {
            const b = e.target.closest('[data-ac-filter]');
            if (!b) return;
            _filter = b.dataset.acFilter;
            _drawChips(root);
            _drawRows(root);
        });
        root.querySelector('.ac-rows').addEventListener('click', function (e) {
            if (e.target.closest('[data-ac-retry]')) { _loadList(root, myGen); return; }
            const row = e.target.closest('[data-ac-room]');
            if (row) _openRoom(container, row.dataset.acRoom);
        });
        // 대화방에서 돌아온 경우엔 받아 둔 목록을 먼저 보여 주고 곧바로 새로 받는다(빈 화면 깜박임 없이).
        _drawChips(root);
        if (_rooms.length && !_listErr) _drawRows(root);
        _loadList(root, myGen);
        _startPoll(root, function () { _loadList(root, myGen); });
    };

    /**
     * 목록을 서버에서 받아 다시 그린다. 못 받으면 「없음」으로 그리지 않고 못 받았다고 띄운다.
     * 예: await _loadList(root, 3)
     * @param {Element} root 목록 칸 @param {number} myGen 이 목록 화면의 번호(_gen) — 다른 화면으로 바뀌었으면 응답을 버린다
     * @returns {Promise<void>}
     * [연계] → GET /api/admin-chat/rooms · _drawChips · _drawRows · admin_report.js window._setAdminChatBadge
     */
    async function _loadList(root, myGen) {
        if (_listBusy === myGen) return;
        _listBusy = myGen;
        try {
            const data = await _getJSON('/api/admin-chat/rooms');
            if (myGen !== _gen) return;
            _rooms = Array.isArray(data && data.rooms) ? data.rooms : [];
            _listErr = '';
        } catch (e) {
            if (myGen !== _gen) return;
            console.warn('[관리자와 대화] 목록 조회 실패:', e && e.message);
            _listErr = (e && e.message) || '알 수 없는 오류';
        } finally {
            if (_listBusy === myGen) _listBusy = 0;
        }
        _drawChips(root);
        _drawRows(root);
        // 하위탭 숫자 = 안 읽은 메시지가 있는 대화방 수(서버 pending-count 와 같은 규칙) — 목록을 받은 김에 맞춘다.
        if (!_listErr && typeof window._setAdminChatBadge === 'function') {
            window._setAdminChatBadge(_rooms.filter(function (r) { return r.unreadForAdmin > 0; }).length);
        }
    }

    /**
     * 필터 단추 넷을 그린다(안 읽음·답장 필요는 건수와 함께).
     * 예: _drawChips(root) → [전체] [안 읽음 3] [답장 필요 2] [종료됨]
     * @param {Element} root 목록 칸
     * [연계] ← _loadList · 필터 누름
     */
    function _drawChips(root) {
        const box = root.querySelector('.ac-chips');
        if (!box) return;
        const unread = _rooms.filter(function (r) { return r.unreadForAdmin > 0; }).length;
        const reply = _rooms.filter(function (r) { return r.needsReply; }).length;
        const chip = function (id, label, n) {
            return `<button class="ac-chip${_filter === id ? ' active' : ''}" data-ac-filter="${id}">${label}${n ? ` <span class="ac-cnt">${n}</span>` : ''}</button>`;
        };
        box.innerHTML = chip('all', '전체', 0) + chip('unread', '안 읽음', unread) + chip('reply', '답장 필요', reply) + chip('closed', '종료됨', 0);
    }

    /**
     * 지금 필터·검색에 맞는 대화방인가.
     * 예: _filter='unread' 이고 unreadForAdmin=0 → false
     * @param {object} r 목록 한 줄(서버 summarize + blocked) @returns {boolean}
     * [연계] ← _drawRows
     */
    function _matches(r) {
        if (_filter === 'unread' && !(r.unreadForAdmin > 0)) return false;
        if (_filter === 'reply' && !r.needsReply) return false;
        if (_filter === 'closed' && r.status !== 'closed') return false;
        const q = _search.trim().toLowerCase();
        if (!q) return true;
        return [_name(r), r.preview, r.deviceId].some(function (s) { return String(s || '').toLowerCase().indexOf(q) >= 0; });
    }

    /**
     * 목록 줄들을 그린다. 처음부터 못 받았으면 [다시 불러오기], 받아 둔 목록이 있는데 새로 못 받았으면 위에 빨간 줄.
     * @param {Element} root 목록 칸
     * [연계] ← _loadList · 검색·필터 / → _rowHTML
     */
    function _drawRows(root) {
        const box = root.querySelector('.ac-rows'), err = root.querySelector('.ac-err');
        if (!box) return;
        if (_listErr && !_rooms.length) {
            if (err) err.style.display = 'none';
            box.innerHTML = `<div style="text-align:center;padding:40px 16px;color:#f87171;">
                    <i class="fa-solid fa-triangle-exclamation" style="font-size:2rem;margin-bottom:10px;display:block;"></i>
                    <div style="font-weight:700;">대화 목록을 불러오지 못했습니다.</div>
                    <div style="font-size:0.75rem;color:#94a3b8;margin-top:6px;">없는 것이 아니라 받지 못한 것입니다 (${_esc(_listErr)})</div>
                    <button data-ac-retry="1" style="margin-top:14px;padding:10px 18px;background:rgba(248,113,113,0.12);border:1px solid rgba(248,113,113,0.5);border-radius:8px;color:#f87171;font-weight:600;cursor:pointer;">
                        <i class="fa-solid fa-rotate-right"></i> 다시 불러오기</button>
                </div>`;
            return;
        }
        if (err) {
            err.style.display = _listErr ? 'block' : 'none';
            err.textContent = _listErr ? '목록을 새로 받지 못했습니다 (' + _listErr + ') — 아래는 마지막으로 받은 목록입니다.' : '';
        }
        const rows = _rooms.filter(_matches);
        if (!rows.length) {
            box.innerHTML = `<div style="text-align:center;padding:50px;color:#64748b;">
                    <i class="fa-solid fa-comments" style="font-size:2rem;margin-bottom:10px;display:block;"></i>
                    <div>${_rooms.length ? '조건에 맞는 대화가 없습니다.' : '대화가 없습니다.'}</div>
                </div>`;
            return;
        }
        box.innerHTML = rows.map(_rowHTML).join('');
    }

    /**
     * 목록 한 줄 HTML — 이름·주제·시각 / 미리보기·안 읽은 수 / 꼬리표(답장 필요·종료·차단·사진).
     * 예: _rowHTML({ key:'c3f1…', nickname:'은빛전갱이', preview:'통영이요!', unreadForAdmin:1, needsReply:true, … })
     * @param {object} r 목록 한 줄 @returns {string}
     * [연계] ← _drawRows · 누르면 data-ac-room → _openRoom
     */
    function _rowHTML(r) {
        const name = _name(r), unread = r.unreadForAdmin > 0;
        const tags = [];
        const src = _sourceTag(r.source);
        if (src) tags.push(src);
        if (r.needsReply) tags.push('<span class="ac-tag" style="color:#fca5a5;background:rgba(239,68,68,0.12);">답장 필요</span>');
        if (r.status === 'closed') tags.push('<span class="ac-tag" style="color:#94a3b8;background:rgba(148,163,184,0.14);">종료</span>');
        if (r.blocked) tags.push('<span class="ac-tag" style="color:#fdba74;background:rgba(251,146,60,0.14);">차단</span>');
        if (r.imageCount) tags.push(`<span style="font-size:11px;color:#94a3b8;"><i class="fa-solid fa-image"></i> ${Number(r.imageCount)}</span>`);
        return `
            <div class="ac-row${unread ? ' unread' : ''}" data-ac-room="${_esc(r.key)}">
                <div class="ac-avatar" style="background:${_avatarColor(r.key)};">${_esc(name.charAt(0))}</div>
                <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;">
                    <div style="display:flex;align-items:center;gap:6px;">
                        <span style="font-size:14px;font-weight:700;color:#f1f5f9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${_esc(name)}</span>
                        ${r.topic ? `<span class="ac-topic">${_esc(r.topic)}</span>` : ''}
                        <span style="margin-left:auto;font-size:11px;color:#94a3b8;flex-shrink:0;">${_esc(_shortTime(_ms(r.lastAt)))}</span>
                    </div>
                    <div style="display:flex;align-items:center;gap:8px;">
                        <span style="flex:1;min-width:0;font-size:13px;color:${unread ? '#e2e8f0' : '#94a3b8'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${_esc(r.preview || '')}</span>
                        ${unread ? `<span style="min-width:20px;height:20px;padding:0 6px;box-sizing:border-box;border-radius:10px;background:#ef4444;color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;">${Number(r.unreadForAdmin)}</span>` : ''}
                    </div>
                    ${tags.length ? `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">${tags.join('')}</div>` : ''}
                </div>
            </div>`;
    }

    // ========================================================================
    // 2. 대화방
    // ========================================================================

    /**
     * 대화방을 떠날 때 정리한다 — 미리보기 사진 주소를 풀고 상태를 비운다.
     * [연계] ← renderAdminChatList · _openRoom · 뒤로가기
     */
    function _leaveRoom() {
        if (!_room) return;
        (_room.pending || []).forEach(function (p) { try { URL.revokeObjectURL(p.url); } catch (e) { /* 이미 풀림 */ } });
        _room = null;
    }

    /**
     * 대화방을 같은 칸에 연다.
     * 「여기부터 안 읽은 메시지」 줄: 서버는 markRead=1 을 받으면 읽음 번호(adminReadSeq)를 **먼저 올린 뒤** 답한다
     * (routes/admin_chat.js GET /rooms/:key — 올린 값을 돌려준다). 그래서 ① markRead 없이 받아 읽기 **전** 번호로 줄 자리를 정하고
     * ② 곧바로 after=<마지막 번호>&markRead=1 로 읽음 처리한다. 목록 줄의 숫자(최대 5초 묵음)를 쓰지 않아 늘 맞다.
     * 예: _openRoom(panel, 'c3f1…')
     * @param {Element} container 그릴 칸(목록과 같은 칸) @param {string} key 대화방 열쇠
     * @returns {Promise<void>}
     * [연계] ← 목록 줄 누름 · [다시 불러오기] / → GET /api/admin-chat/rooms/:key · _fetchNew · PopupStack(뒤로가기 → 목록)
     */
    async function _openRoom(container, key) {
        _stopPoll();
        _leaveRoom();
        const myGen = ++_gen;
        _injectStyles();
        container.innerHTML = `
            <div class="ac-root" data-ac-view="room">
                <div class="ac-head">
                    <button class="ac-icon-btn" data-ac-act="back" aria-label="목록으로"><i class="fa-solid fa-chevron-left"></i></button>
                    <div style="flex:1;color:#94a3b8;font-size:13px;">불러오는 중…</div>
                </div>
                <div class="ac-info" style="display:none;"></div>
                <div class="ac-block-note" style="display:none;"></div>
                <div class="ac-err" style="display:none;margin-top:6px;padding:6px 10px;border-radius:8px;background:rgba(248,113,113,0.1);border:1px solid rgba(248,113,113,0.35);color:#f87171;font-size:12px;"></div>
                <div class="ac-msgs">
                    <div style="text-align:center;padding:40px;color:#64748b;"><i class="fa-solid fa-circle-notch fa-spin"></i> 로딩 중...</div>
                </div>
                <div class="ac-composer">
                    <div class="ac-previews" style="display:none;gap:8px;flex-wrap:wrap;"></div>
                    <div class="ac-note" style="display:none;font-size:12px;color:#fbbf24;padding-left:4px;"></div>
                    <label style="display:flex;align-items:center;gap:8px;font-size:12px;color:#cbd5e1;padding-left:4px;cursor:pointer;">
                        <input type="checkbox" class="ac-push" checked style="width:18px;height:18px;accent-color:#3b82f6;margin:0;">
                        보낼 때 사용자 휴대폰에 푸시 알림도 보내기
                    </label>
                    <div style="display:flex;align-items:flex-end;gap:6px;">
                        <button class="ac-round" data-ac-act="photo" aria-label="사진 첨부 (자동 축소)" style="border:1px solid #334155;background:#1e293b;color:#cbd5e1;"><i class="fa-solid fa-camera"></i></button>
                        <input type="file" class="ac-file" accept="image/*" multiple style="display:none;">
                        <textarea class="ac-text" rows="1" maxlength="${MAX_TEXT}" placeholder="답장 입력" aria-label="답장 입력"></textarea>
                        <button class="ac-round ac-send" data-ac-act="send" aria-label="보내기" style="border:none;background:#2563eb;color:#fff;"><i class="fa-solid fa-paper-plane"></i></button>
                    </div>
                </div>
            </div>`;
        const root = container.firstElementChild;
        const st = _room = {
            key: key, container: container, root: root, gen: myGen, loading: true,
            lastSeq: 0, userReadSeq: 0, status: 'open', blocked: null, deviceId: '', nickname: null, createdAt: null, summary: null,
            lastDay: '', prevFrom: null, metaSig: '', pending: [], compressing: 0, sending: false, busy: false, again: false, forceScroll: false
        };
        _bindRoomEvents(st);

        // 머리줄을 관리자 탭 줄 바로 아래에 붙인다(사용자 2026-12-11 「위에 탭들 사이에 공간이 뜨는데 빈공간이 생기지 않도록 붙여줘.」).
        //   머리줄은 sticky top:0 인데, 스크롤 칸(.unified-admin-body)에 위 여백(1~1.5rem)이 있어 그 여백만큼 떠서 멈췄고
        //   그 틈으로 지나가는 말풍선이 보였다. 여백 크기는 화면 모드마다 다르므로 그때 값을 재서 그만큼 위로 올린다.
        try { root.querySelector('.ac-head').style.top = (-parseFloat(getComputedStyle(_scroller(root)).paddingTop) || 0) + 'px'; } catch (e) { /* 못 재면 종전처럼 top:0 */ }

        // 휴대폰 뒤로가기 → 목록으로. 대화방이 이미 사라졌으면(관리자 창을 닫는 등) 이 뒤로가기를 다음 창에 넘긴다.
        if (window.PopupStack) {
            window.PopupStack.remove(ROOM_BACK_ID);
            window.PopupStack.push(ROOM_BACK_ID, function () {
                const cur = _room;
                if (cur && document.contains(cur.root)) { window.renderAdminChatList(cur.container); return; }
                _leaveRoom();
                window.PopupStack.popLast();
            });
        }

        // ① 읽음 처리 전 상태로 받는다 — 줄 자리를 정하려고
        let first;
        try {
            first = await _getJSON('/api/admin-chat/rooms/' + encodeURIComponent(key) + '?after=0');
        } catch (e) {
            if (st !== _room) return;
            console.warn('[관리자와 대화] 대화방 조회 실패:', e && e.message);
            root.querySelector('.ac-msgs').innerHTML = `<div style="text-align:center;padding:40px 16px;color:#f87171;">
                    <i class="fa-solid fa-triangle-exclamation" style="font-size:2rem;margin-bottom:10px;display:block;"></i>
                    <div style="font-weight:700;">대화를 불러오지 못했습니다.</div>
                    <div style="font-size:0.75rem;color:#94a3b8;margin-top:6px;">${_esc((e && e.message) || '알 수 없는 오류')}</div>
                    <button data-ac-act="retry" style="margin-top:14px;padding:10px 18px;background:rgba(248,113,113,0.12);border:1px solid rgba(248,113,113,0.5);border-radius:8px;color:#f87171;font-weight:600;cursor:pointer;">
                        <i class="fa-solid fa-rotate-right"></i> 다시 불러오기</button>
                </div>`;
            return;
        }
        if (st !== _room) return;
        _applyMeta(first);   // 닉네임·기기 번호를 먼저 담는다(메시지 옆 이름에 쓴다)
        _appendMessages(first.messages, first.adminReadSeq || 0);
        _updateReadLabels();
        const divider = root.querySelector('.ac-unread-line');
        if (divider) divider.scrollIntoView({ block: 'center' }); else _scrollBottom();

        // ② 곧바로 읽음 처리(사용자 화면에 「읽음」이 뜬다) → 숫자들 새로 맞춤 → 5초 확인 시작
        await _fetchNew({ initial: true });
        if (st !== _room) return;
        _startPoll(root, function () { _fetchNew({}); });
    }

    /**
     * 대화방 안의 누름·사진 고르기를 한 곳에서 받는다(머리 줄을 다시 그려도 그대로 동작).
     * @param {object} st 대화방 상태
     * [연계] ← _openRoom / → _backToList · _block · _close · _send · _addPhotos · _openImage
     */
    function _bindRoomEvents(st) {
        const root = st.root;
        root.addEventListener('click', function (e) {
            const img = e.target.closest('[data-ac-img]');
            if (img) { _openImage(img.getAttribute('src')); return; }
            const rm = e.target.closest('[data-ac-rm]');
            if (rm) { _removePending(st, Number(rm.dataset.acRm)); return; }
            const act = e.target.closest('[data-ac-act]');
            if (!act) return;
            const a = act.dataset.acAct;
            if (a === 'back') _backToList(st);
            else if (a === 'retry') _openRoom(st.container, st.key);
            else if (a === 'block') _block(st);
            else if (a === 'close') _close(st);
            else if (a === 'reset-secret') _resetSecret(st);
            else if (a === 'delete') _deleteRoom(st);
            else if (a === 'photo') root.querySelector('.ac-file').click();
            else if (a === 'send') _send(st);
        });
        root.querySelector('.ac-file').addEventListener('change', function (e) {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            _addPhotos(st, files);
        });
    }

    /**
     * [←]·뒤로가기 → 고른 필터 그대로 목록으로.
     * @param {object} st 대화방 상태
     * [연계] → renderAdminChatList · PopupStack.remove
     */
    function _backToList(st) {
        if (window.PopupStack) window.PopupStack.remove(ROOM_BACK_ID);
        window.renderAdminChatList(st.container);
    }

    /**
     * 메시지들을 아래에 붙인다(이미 붙인 번호는 건너뛴다). 날짜가 바뀌면 날짜 줄, dividerAfter 가 있으면
     * 그 번호보다 큰 첫 사용자 메시지 앞에 「여기부터 안 읽은 메시지」 줄.
     * 예: _appendMessages([{seq:5,from:'user',text:'통영이요'}], 4) → { added:1, addedUser:1 }
     * @param {Array} msgs 서버 messages @param {number|null} dividerAfter 읽기 전 관리자 읽음 번호(처음 열 때만)
     * @returns {{added:number, addedUser:number}}
     * [연계] ← _openRoom · _fetchNew / → _msgHTML
     */
    function _appendMessages(msgs, dividerAfter) {
        const st = _room, box = st.root.querySelector('.ac-msgs');
        if (st.loading) { box.innerHTML = ''; st.loading = false; }
        let html = '', added = 0, addedUser = 0, dividerDone = dividerAfter == null;
        (msgs || []).forEach(function (m) {
            if (!m || !(m.seq > st.lastSeq)) return;
            const ms = _ms(m.at), day = isNaN(ms) ? '' : _dayKey(ms);
            if (day && day !== st.lastDay) { html += `<div class="ac-day">${_esc(_dayLabel(ms))}</div>`; st.lastDay = day; st.prevFrom = null; }
            if (!dividerDone && m.from === 'user' && m.seq > dividerAfter) {
                html += `<div class="ac-unread-line" style="display:flex;align-items:center;gap:8px;margin:2px 0;">
                        <div style="flex:1;height:1px;background:rgba(239,68,68,0.4);"></div>
                        <span style="font-size:11px;color:#fca5a5;">여기부터 안 읽은 메시지</span>
                        <div style="flex:1;height:1px;background:rgba(239,68,68,0.4);"></div></div>`;
                dividerDone = true;
                st.prevFrom = null;
            }
            html += _msgHTML(m, st.prevFrom !== m.from, ms);
            st.prevFrom = m.from;
            st.lastSeq = m.seq;
            added++;
            if (m.from === 'user') addedUser++;
        });
        if (html) box.insertAdjacentHTML('beforeend', html);
        return { added: added, addedUser: addedUser };
    }

    /**
     * 메시지 한 개 HTML. 사용자 = 왼쪽(무리의 첫 말에 닉네임), 관리자 = 오른쪽 파란 말풍선 + 「읽음/안 읽음」.
     * 예: _msgHTML({seq:3, from:'admin', text:'고쳤어요', images:[]}, true, ms)
     * @param {object} m 메시지 @param {boolean} showName 닉네임을 붙일지(앞 말이 다른 쪽이면) @param {number} ms 보낸 시각
     * @returns {string}
     * [연계] ← _appendMessages · 「읽음」 글은 _updateReadLabels 가 채운다 · 사진 누름 → _openImage
     */
    function _msgHTML(m, showName, ms) {
        const st = _room;
        const time = isNaN(ms) ? '' : _timeLabel(ms);
        const text = (m.text || '') ? `<div class="${m.from === 'admin' ? 'ac-b-a' : 'ac-b-u'}">${_esc(m.text)}</div>` : '';
        const imgs = (m.images || []).length ? `<div class="ac-thumbs"${m.from === 'admin' ? ' style="justify-content:flex-end;"' : ''}>${m.images.map(function (f) {
            return `<img class="ac-thumb" data-ac-img="1" loading="lazy" alt="첨부 사진" src="${_esc(CONFIG.API_BASE + '/api/admin-chat/image/' + encodeURIComponent(f))}">`;
        }).join('')}</div>` : '';
        // 30일 지나 서버가 지운 사진은 장수만 알린다(서버 cleanupOldChatPhotos · imagesExpired, 사용자 확정 2026-12-08)
        const gone = m.imagesExpired ? `<div style="font-size:0.72rem;color:#94a3b8;padding:5px 9px;border:1px dashed rgba(255,255,255,0.15);border-radius:8px;align-self:${m.from === 'admin' ? 'flex-end' : 'flex-start'};"><i class="fa-regular fa-image"></i> 사진 ${Number(m.imagesExpired)}장 · 보관 기간(30일)이 지나 지워졌어요</div>` : '';
        const topic = m.topic ? `<span class="ac-topic" style="align-self:${m.from === 'admin' ? 'flex-end' : 'flex-start'};background:#fde68a;color:#1a1f2e;font-weight:700;border-radius:999px;padding:1px 8px;">${_esc(m.topic)}</span>` : '';
        if (m.from === 'admin') {
            return `<div class="ac-m-a" data-seq="${Number(m.seq)}">
                    <div class="ac-meta" style="align-items:flex-end;"><span data-ac-read="${Number(m.seq)}"></span><span>${_esc(time)}</span></div>
                    <div class="ac-col" style="align-items:flex-end;">${topic}${text}${imgs}${gone}</div>
                </div>`;
        }
        const who = showName ? `<span style="font-size:11px;color:#94a3b8;padding-left:2px;">${_esc(_name({ nickname: st.nickname, deviceId: st.deviceId }))}</span>` : '';
        return `<div class="ac-m-u" data-seq="${Number(m.seq)}">
                <div class="ac-col" style="align-items:flex-start;">${who}${topic}${text}${imgs}${gone}</div>
                <span class="ac-meta">${_sourceTag(m.source, true)}<span>${_esc(time)}</span></span>
            </div>`;
    }

    /**
     * 서버가 준 대화방 정보(상태·차단·닉네임·요약)를 담고, 바뀌었을 때만 머리 줄을 다시 그린다.
     * 예: _applyMeta({ status:'closed', userReadSeq:7, blocked:null, nickname:'은빛전갱이', summary:{…} })
     * @param {object} data GET /api/admin-chat/rooms/:key 응답
     * [연계] ← _openRoom · _fetchNew / → _drawHead
     */
    function _applyMeta(data) {
        const st = _room;
        st.userReadSeq = data.userReadSeq || 0;
        st.status = data.status || 'open';
        st.blocked = data.blocked || null;
        if (data.deviceId) st.deviceId = data.deviceId;
        st.nickname = data.nickname || null;
        if (data.createdAt) st.createdAt = data.createdAt;
        if (data.summary) st.summary = data.summary;
        const s = st.summary || {};
        const sig = JSON.stringify([st.status, st.blocked, st.nickname, st.deviceId, s.topic, s.source, s.imageCount, s.messageCount, s.firstAt]);
        if (sig !== st.metaSig) { st.metaSig = sig; _drawHead(); }
    }

    /**
     * 대화방 머리 줄(이름·기기 번호·[차단]·[종료]) + 정보 줄(주제·사진·메시지 수·진행 상태) + 차단 안내를 그린다.
     * 종료된 대화면 [종료] 대신 「종료된 대화」 표시(누가 다시 쓰면 서버가 다시 연다).
     * [연계] ← _applyMeta / 단추 누름은 _bindRoomEvents 가 받는다
     */
    function _drawHead() {
        const st = _room, root = st.root, s = st.summary || {};
        const name = _name({ nickname: st.nickname, deviceId: st.deviceId });
        const closed = st.status === 'closed';
        const startMs = _ms(s.firstAt || st.createdAt);
        const startK = isNaN(startMs) ? null : _kst(startMs);
        root.querySelector('.ac-head').innerHTML = `
            <button class="ac-icon-btn" data-ac-act="back" aria-label="목록으로"><i class="fa-solid fa-chevron-left"></i></button>
            <div class="ac-avatar" style="width:34px;height:34px;font-size:14px;background:${_avatarColor(st.key)};">${_esc(name.charAt(0))}</div>
            <div class="ac-head-name">
                <div style="font-size:15px;font-weight:700;color:#f1f5f9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${_esc(name)}</div>
                <div style="font-size:11px;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${_esc(st.deviceId)}">${_esc(st.deviceId)}${startK ? ' · ' + startK.m + '월 ' + startK.d + '일 시작' : ''}</div>
            </div>
            <div class="ac-head-acts">
            <button class="ac-icon-btn" data-ac-act="reset-secret" aria-label="기기 열쇠 초기화" title="기기 열쇠 초기화 — 사용자가 「이 기기에서는 대화방을 열 수 없어요」로 막혔을 때"><i class="fa-solid fa-key"></i></button>
            <button class="ac-icon-btn" data-ac-act="delete" aria-label="대화방 삭제" title="대화방 삭제 — 글·사진을 모두 지운다(되돌릴 수 없음)" style="color:#f87171;"><i class="fa-solid fa-trash-can"></i></button>
            <button class="ac-head-btn" data-ac-act="block" style="border:1px solid rgba(251,146,60,0.5);color:#fdba74;">차단</button>
            ${closed
                ? '<span class="ac-tag" style="height:34px;display:flex;align-items:center;padding:0 10px;margin-right:4px;border-radius:8px;color:#94a3b8;background:rgba(148,163,184,0.14);">종료된 대화</span>'
                : '<button class="ac-head-btn" data-ac-act="close" style="margin-right:4px;border:1px solid #334155;color:#cbd5e1;">종료</button>'}
            </div>`;
        const info = root.querySelector('.ac-info');
        info.style.display = 'flex';
        info.innerHTML = `
            ${s.topic ? `<span style="padding:1px 8px;border-radius:999px;background:#fde68a;color:#1a1f2e;font-weight:700;font-size:11px;">${_esc(s.topic)}</span>` : ''}
            ${_sourceTag(s.source)}
            <span>사진 ${Number(s.imageCount) || 0}장 · 메시지 ${Number(s.messageCount) || 0}개</span>
            <span style="margin-left:auto;color:${closed ? '#94a3b8' : '#86efac'};">${closed ? '종료됨 · 사용자가 다시 쓰면 열림' : '진행 중'}</span>`;
        const note = root.querySelector('.ac-block-note');
        if (st.blocked) {
            note.style.display = 'block';
            note.innerHTML = `<i class="fa-solid fa-ban"></i> 이 사용자는 대화 제한 중 (해제일 ${_esc(_untilLabel(st.blocked.until))})`;
        } else {
            note.style.display = 'none';
            note.innerHTML = '';
        }
    }

    /**
     * 관리자 메시지 밑 「읽음 / 안 읽음」을 사용자 읽음 번호(userReadSeq)로 다시 맞춘다.
     * 예: userReadSeq=7 → 번호 7 이하 관리자 메시지는 「읽음」
     * [연계] ← _openRoom · _fetchNew (서버 userReadSeq — 사용자가 방을 보고 있을 때 올라간다)
     */
    function _updateReadLabels() {
        const st = _room;
        st.root.querySelectorAll('[data-ac-read]').forEach(function (el) {
            const read = Number(el.dataset.acRead) <= st.userReadSeq;
            el.textContent = read ? '읽음' : '안 읽음';
            el.style.color = read ? '#94a3b8' : '#fbbf24';
        });
    }

    /**
     * 이 화면을 실제로 굴리는 칸(관리자 창 본문 #unified-admin-body 등 — 위로 올라가며 처음 만나는 스크롤 칸).
     * @param {Element} el @returns {Element}
     * [연계] ← _scrollBottom · _nearBottom
     */
    function _scroller(el) {
        for (let p = el.parentElement; p; p = p.parentElement) {
            const oy = getComputedStyle(p).overflowY;
            if (oy === 'auto' || oy === 'scroll') return p;
        }
        return document.scrollingElement || document.documentElement;
    }

    /** 맨 아래(최신 메시지)로 굴린다. [연계] ← _openRoom · _fetchNew */
    function _scrollBottom() { const sc = _scroller(_room.root); sc.scrollTop = sc.scrollHeight; }

    /** 지금 맨 아래 근처를 보고 있나(새 메시지가 오면 따라 내려갈지). @returns {boolean} [연계] ← _fetchNew */
    function _nearBottom() { const sc = _scroller(_room.root); return sc.scrollHeight - sc.scrollTop - sc.clientHeight < 120; }

    /**
     * 새 메시지를 받고(after=<마지막 번호>&markRead=1) 읽음 처리·읽음 글·머리 줄을 맞춘다.
     * 받는 중에 또 불리면(보내기 직후 등) 끝난 뒤 한 번 더 받는다 — 순서가 섞이거나 겹쳐 붙지 않게.
     * 예: await _fetchNew({ initial:true })
     * @param {{initial?:boolean}} opt initial 이면 숫자들을 새로 맞춘다(방을 막 열어 읽음 처리했으므로)
     * @returns {Promise<void>}
     * [연계] ← _openRoom · 5초 확인 · _send · _close · 차단 끝 / → GET /api/admin-chat/rooms/:key · _refreshBadges
     */
    async function _fetchNew(opt) {
        const st = _room;
        if (!st) return;
        if (st.busy) { st.again = true; return; }
        st.busy = true;
        let refresh = !!(opt && opt.initial);
        const err = st.root.querySelector('.ac-err');
        try {
            do {
                st.again = false;
                const data = await _getJSON('/api/admin-chat/rooms/' + encodeURIComponent(st.key) + '?after=' + st.lastSeq + '&markRead=1');
                if (st !== _room) return;
                const follow = st.forceScroll || _nearBottom();
                st.forceScroll = false;
                const r = _appendMessages(data.messages, null);
                _applyMeta(data);
                _updateReadLabels();
                if (r.added && follow) _scrollBottom();
                if (r.addedUser) refresh = true;   // 새 사용자 메시지를 방금 읽음 처리했다
                if (err) err.style.display = 'none';
            } while (st.again);
        } catch (e) {
            if (st !== _room) return;
            console.warn('[관리자와 대화] 새 메시지 확인 실패:', e && e.message);
            if (err) { err.style.display = 'block'; err.textContent = '새 메시지를 받지 못했습니다 (' + ((e && e.message) || '알 수 없는 오류') + ') — 5초 뒤 다시 해 봅니다.'; }
        } finally {
            st.busy = false;
        }
        if (refresh && st === _room) _refreshBadges();
    }

    /**
     * [차단] → admin_report.js 의 차단 창(기본 「제보 차단」 — 이것이 대화 입력을 막는다). 등록되면 대화방을 새로 받아 안내를 띄운다.
     * @param {object} st 대화방 상태
     * [연계] → window._blockReportUser(deviceId, { onDone }) → POST /api/blocks · 끝나면 _fetchNew
     */
    function _block(st) {
        if (typeof window._blockReportUser !== 'function') { alert('차단 창을 불러오지 못했습니다.'); return; }
        if (!st.deviceId) { alert('기기 번호를 아직 받지 못했습니다. 잠시 뒤에 다시 눌러 주세요.'); return; }
        window._blockReportUser(st.deviceId, { onDone: function () { if (st === _room) _fetchNew({}); } });
    }

    /**
     * [종료] → 확인 뒤 POST /api/admin-chat/rooms/:key/close. 사용자 쪽은 막히지 않고, 누가 다시 쓰면 서버가 다시 연다.
     * @param {object} st 대화방 상태 @returns {Promise<void>}
     * [연계] → routes/admin_chat.js close · 끝나면 _fetchNew(상태를 서버 값으로)
     */
    async function _close(st) {
        if (!confirm('이 대화를 「종료」로 정리할까요?\n사용자 쪽은 아무것도 막히지 않고, 누가 다시 쓰면 다시 열립니다.')) return;
        try {
            const res = await fetch(CONFIG.API_BASE + '/api/admin-chat/rooms/' + encodeURIComponent(st.key) + '/close', { method: 'POST' });
            if (!res.ok) { alert('종료하지 못했습니다 (서버 응답 ' + res.status + '). 대화는 그대로입니다.'); return; }
            if (st === _room) await _fetchNew({});
        } catch (e) { alert('종료하지 못했습니다: ' + e.message); }
    }

    /**
     * [기기 열쇠 초기화](열쇠 단추) → 확인 뒤 POST /api/admin-chat/rooms/:key/reset-secret.
     * 사용자가 「이 기기에서는 대화방을 열 수 없어요」로 막혔을 때 푼다 — 다음에 이 방을 여는 기기가 새 주인이 된다.
     * 그래서 사용자에게 「지금 앱을 열어 보세요」라고 알린 직후에 누르는 것이 안전하다(그 사이 남이 먼저 열면 그 사람이 주인).
     * @param {object} st 대화방 상태 @returns {Promise<void>}
     * [연계] → routes/admin_chat.js reset-secret · ownsRoom(열쇠 없는 방은 처음 연 기기가 주인) · 화면 짝 report_user.js showSecretRefused
     */
    async function _resetSecret(st) {
        if (!confirm('이 대화방의 기기 열쇠를 초기화할까요?\n\n사용자가 「이 기기에서는 대화방을 열 수 없어요」로 막혔을 때만 쓰세요.\n초기화 뒤 이 방을 처음 여는 기기가 새 주인이 됩니다. 대화 내용은 그대로입니다.')) return;
        try {
            const res = await fetch(CONFIG.API_BASE + '/api/admin-chat/rooms/' + encodeURIComponent(st.key) + '/reset-secret', { method: 'POST' });
            if (!res.ok) { alert('초기화하지 못했습니다 (서버 응답 ' + res.status + ').'); return; }
            const d = await res.json().catch(function () { return {}; });
            alert(d.hadSecret ? '초기화했습니다. 사용자가 앱에서 대화방을 다시 열면 그 기기가 주인이 됩니다.' : '이 방에는 아직 기기 열쇠가 없었습니다(바뀐 것 없음).');
        } catch (e) { alert('초기화하지 못했습니다: ' + e.message); }
    }

    /**
     * [대화방 삭제](휴지통 단추) → 확인 뒤 DELETE /api/admin-chat/rooms/:key, 끝나면 목록으로 돌아간다.
     * 글·사진·기기 열쇠를 모두 지운다(되돌릴 수 없음 — 사용자 확정 2026-12-08 「삭제 넣자」). 사용자 쪽에는 빈 대화방이 보인다.
     * 차단은 따로 남는다(차단 목록은 기기 번호로 따로 둔다).
     * @param {object} st 대화방 상태 @returns {Promise<void>}
     * [연계] → routes/admin_chat.js DELETE /api/admin-chat/rooms/:key · _backToList · 화면 짝 report_user.js sameRoom(방 고유 번호가 바뀌면 비운다)
     */
    async function _deleteRoom(st) {
        const name = _name({ nickname: st.nickname, deviceId: st.deviceId });
        if (!confirm('「' + name + '」 대화방을 삭제할까요?\n\n글과 사진이 모두 지워지고 되돌릴 수 없습니다.\n사용자 앱에서도 대화가 사라집니다.')) return;
        try {
            const res = await fetch(CONFIG.API_BASE + '/api/admin-chat/rooms/' + encodeURIComponent(st.key), { method: 'DELETE' });
            if (!res.ok && res.status !== 404) { alert('삭제하지 못했습니다 (서버 응답 ' + res.status + '). 대화는 그대로입니다.'); return; }
            if (st === _room) _backToList(st);
        } catch (e) { alert('삭제하지 못했습니다: ' + e.message); }
    }

    // ========================================================================
    // 3. 답장 쓰기 (글 · 사진 3장 · 푸시)
    // ========================================================================

    /**
     * 고른 사진을 100KB 이하 JPEG 로 줄여 보낼 목록에 넣는다(한 번에 3장까지). 다 줄여도 100KB 를 넘으면 넣지 않고 알린다.
     * 예: _addPhotos(st, [File(2.3MB)]) → 미리보기 「원본 2.3MB → 94KB」
     * @param {object} st 대화방 상태 @param {File[]} files
     * @returns {Promise<void>}
     * [연계] → window.compressImageToJpeg(notice/board/image_compress.js — Promise<Blob>) · _drawPreviews
     */
    async function _addPhotos(st, files) {
        for (const f of files) {
            if (st !== _room) return;
            if (st.pending.length + st.compressing >= MAX_IMAGES) { alert('사진은 한 번에 ' + MAX_IMAGES + '장까지 보낼 수 있어요.'); return; }
            if (typeof window.compressImageToJpeg !== 'function') { alert('사진 줄이기 도구를 불러오지 못해 사진을 보낼 수 없어요.'); return; }
            st.compressing++;
            _drawPreviews(st);
            try {
                const blob = await window.compressImageToJpeg(f, { targetBytes: MAX_IMAGE_BYTES, maxWidth: 1280 });
                if (st !== _room) return;
                if (!blob || blob.size > MAX_IMAGE_BYTES) {
                    alert('「' + f.name + '」은(는) ' + (blob ? _size(blob.size) : '?') + '까지밖에 줄이지 못했어요. 사진은 100KB 이하만 보낼 수 있어요 — 다른 사진을 골라 주세요.');
                } else {
                    st.pending.push({ blob: blob, url: URL.createObjectURL(blob), origSize: f.size, name: f.name });
                }
            } catch (e) {
                if (st === _room) alert('사진을 줄이지 못했어요 (' + f.name + '): ' + e.message);
            } finally {
                if (st === _room) { st.compressing--; _drawPreviews(st); }
            }
        }
    }

    /**
     * 보낼 사진 미리보기(「원본 → 축소」 크기·[×])를 그리고, 3장이 차거나 줄이는 중이면 사진 단추를 잠근다.
     * @param {object} st 대화방 상태
     * [연계] ← _addPhotos · _removePending · _send
     */
    function _drawPreviews(st) {
        const box = st.root.querySelector('.ac-previews');
        const items = st.pending.map(function (p, i) {
            return `<div style="position:relative;width:76px;">
                    <img src="${_esc(p.url)}" alt="보낼 사진" style="width:76px;height:76px;object-fit:cover;border-radius:8px;border:1px solid #334155;display:block;">
                    <button data-ac-rm="${i}" aria-label="이 사진 빼기" style="position:absolute;top:2px;right:2px;background:rgba(0,0,0,0.7);border:none;color:#fff;width:20px;height:20px;border-radius:50%;font-size:0.65rem;cursor:pointer;display:flex;align-items:center;justify-content:center;"><i class="fa-solid fa-xmark"></i></button>
                    <div style="font-size:10px;color:#94a3b8;margin-top:2px;line-height:1.3;">원본 ${_esc(_size(p.origSize))} → ${_esc(_size(p.blob.size))}</div>
                </div>`;
        });
        if (st.compressing) items.push('<div style="font-size:12px;color:#94a3b8;align-self:center;"><i class="fa-solid fa-circle-notch fa-spin"></i> 사진 줄이는 중…</div>');
        box.style.display = items.length ? 'flex' : 'none';
        box.innerHTML = items.join('');
        st.root.querySelector('[data-ac-act="photo"]').disabled = st.pending.length + st.compressing >= MAX_IMAGES;
    }

    /**
     * 보낼 사진 하나를 뺀다. 예: _removePending(st, 0)
     * @param {object} st 대화방 상태 @param {number} i 몇 번째
     * [연계] ← 미리보기 [×]
     */
    function _removePending(st, i) {
        const p = st.pending[i];
        if (!p) return;
        try { URL.revokeObjectURL(p.url); } catch (e) { /* 이미 풀림 */ }
        st.pending.splice(i, 1);
        _drawPreviews(st);
    }

    /**
     * 답장을 보낸다 — POST /api/admin-chat/rooms/:key/messages (text · sendPush 'true'/'false' · images 여러 개).
     * 보낸 뒤에는 응답의 메시지를 직접 붙이지 않고 새로 받아 붙인다(그 사이 사용자가 쓴 말과 순서가 섞이지 않게).
     * 푸시를 켰는데 서버가 보낸 기기 수(pushed)가 0이면 작게 알린다 — 0 은 그 기기의 푸시 구독(FCM)이 없거나,
     * 푸시 서버(Firebase)가 준비 안 됐거나, 발송이 실패한 경우다(routes/admin_chat.js sendUserPush).
     * 예: 글 '고쳐서 반영했어요' + 푸시 → { success:true, message:{seq:8,…}, pushed:1 }
     * @param {object} st 대화방 상태 @returns {Promise<void>}
     * [연계] ← [보내기] / → 서버 POST · _fetchNew
     */
    async function _send(st) {
        if (st.sending) return;
        if (st.compressing) { alert('사진을 줄이는 중이에요. 잠시 뒤에 보내 주세요.'); return; }
        const ta = st.root.querySelector('.ac-text');
        const text = ta.value.trim();
        if (!text && !st.pending.length) return;
        if (text.length > MAX_TEXT) { alert('메시지는 ' + MAX_TEXT + '자까지 보낼 수 있어요.'); return; }
        const sendPush = st.root.querySelector('.ac-push').checked;
        const fd = new FormData();
        fd.append('text', text);
        fd.append('sendPush', sendPush ? 'true' : 'false');
        st.pending.forEach(function (p, i) { fd.append('images', p.blob, 'photo_' + (i + 1) + '.jpg'); });
        const btn = st.root.querySelector('.ac-send');
        st.sending = true;
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i>';
        try {
            const res = await fetch(CONFIG.API_BASE + '/api/admin-chat/rooms/' + encodeURIComponent(st.key) + '/messages', { method: 'POST', body: fd });
            const data = await res.json().catch(function () { return {}; });
            if (!res.ok || !data.success) {
                alert('보내지 못했습니다 (서버 응답 ' + res.status + (data.error ? ' — ' + data.error : '') + '). 쓴 글은 그대로 있습니다.');
                return;
            }
            if (st !== _room) return;
            ta.value = '';
            st.pending.forEach(function (p) { try { URL.revokeObjectURL(p.url); } catch (e) { /* 이미 풀림 */ } });
            st.pending = [];
            _drawPreviews(st);
            const note = st.root.querySelector('.ac-note');
            const noPush = sendPush && !data.pushed;
            note.style.display = noPush ? 'block' : 'none';
            note.textContent = noPush ? '푸시는 못 보냈어요 (사용자 기기 푸시 구독 없음 또는 푸시 서버 오류) — 메시지는 보냈습니다.' : '';
            st.forceScroll = true;
            await _fetchNew({});
        } catch (e) {
            alert('보내지 못했습니다: ' + e.message + '\n쓴 글은 그대로 있습니다.');
        } finally {
            st.sending = false;
            if (st === _room) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i>'; }
        }
    }

    // ========================================================================
    // 4. 사진 크게 보기
    // ========================================================================

    /**
     * 사진을 화면 가득 띄운다. [×]·바깥 누름·Esc·휴대폰 뒤로가기로 닫힌다.
     * 예: _openImage('/api/admin-chat/image/c3f1…_9a8b….jpg')
     * @param {string} src 사진 주소
     * [연계] ← 메시지 사진 누름 / → PopupStack(뒤로가기로 닫힘 — _blockReportUser 와 같은 방식)
     */
    function _openImage(src) {
        const old = document.getElementById(VIEWER_ID);
        if (old) old.remove();
        const ov = document.createElement('div');
        ov.id = VIEWER_ID;
        ov.style.cssText = 'position:fixed;inset:0;z-index:10002;background:rgba(0,0,0,0.92);display:flex;align-items:center;justify-content:center;';
        ov.innerHTML = `
            <img src="${_esc(src)}" alt="첨부 사진" style="max-width:100%;max-height:100%;object-fit:contain;user-select:none;">
            <button aria-label="닫기" style="position:absolute;top:48px;right:16px;background:rgba(255,255,255,0.15);border:none;color:#fff;width:40px;height:40px;border-radius:10px;font-size:1.3rem;cursor:pointer;display:flex;align-items:center;justify-content:center;"><i class="fa-solid fa-xmark"></i></button>`;
        const remove = function () { document.removeEventListener('keydown', onKey); ov.remove(); };
        const close = function () { if (window.PopupStack) window.PopupStack.remove(VIEWER_ID); remove(); };
        const onKey = function (e) { if (e.key === 'Escape') close(); };
        ov.addEventListener('click', function (e) { if (e.target === ov || e.target.closest('button')) close(); });
        document.addEventListener('keydown', onKey);
        document.body.appendChild(ov);
        if (window.PopupStack) { window.PopupStack.remove(VIEWER_ID); window.PopupStack.push(VIEWER_ID, remove); }
    }
})();
