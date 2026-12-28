/**
 * ============================================================================
 * 파일명: js/engagement/report_user.js
 * 역할: 「관리자와 대화」 사용자 화면 — 관리자와 1:1 로 글·사진을 주고받는 대화방(옛 「제보」를 대신, 2026-12-08).
 *       위쪽 편지 단추의 안 읽은 수, 앱 차단 화면, 관리자 모드 편지 단추 숫자도 여기서 맡는다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : survey_user.js (seagnal_device_id 기기ID 키 공유)
 *                    notice/board/image_compress.js (window.compressImageToJpeg — 사진을 100KB 이하로 줄인다)
 *                    notice/comments/promo_comment1.js (getOrCreateNickname — 댓글과 같은 해양 닉네임)
 *                    admin/admin.js (fetch 래퍼 — /api/admin-chat/… 에 관리자 열쇠를 알아서 붙인다)
 *  - 서버 API      : 사용자 — GET /api/admin-chat/room · GET /api/admin-chat/unread · POST /api/admin-chat/messages (늘 X-Chat-Secret — 이 기기 비밀 열쇠, localStorage seagnal_chat_secret · 2026-12-08)
 *                    공용   — GET /api/admin-chat/image/:file (사진)
 *                    관리자 — GET /api/admin-chat/pending-count · /api/comment-reports/pending-count (편지 단추 숫자)
 *                    차단   — GET /api/blocks/check/:deviceId
 *                    (서버: local_server/routes/admin_chat.js)
 *  - 마크업        : index2.html #header-report-btn · #report-badge / 이 파일이 만드는 #report-modal(대화방)
 *  - 나를 쓰는 곳  : index2.html(#header-report-btn onclick → openReportModal)
 *                    core/backbutton.js (window.openReportModal 을 감싸 #report-modal 을 뒤로가기 목록에 넣고, 사라지면 뺀다)
 *                    capacitor-plugins.js (앱을 보는 중 admin_chat 푸시가 오면 window.refreshAdminChatBadge)
 *                    서버 푸시 주소 ?popup=admin_chat (누르면 앱이 열리며 대화방이 뜬다)
 * ============================================================================
 *
 * [설명]
 * - openReportModal(): 대화방 열기 (관리자 모드면 관리자 센터 제보관리 탭으로)
 * - 대화방을 보는 동안(화면이 보일 때만) 5초마다 새 메시지·읽음 표시를 받아 온다
 * - 읽음: 내 메시지 번호(seq)가 adminReadSeq 이하면 「읽음」, 아니면 「안 읽음」
 * - 제보 차단이면 지난 대화는 보이고 입력칸만 잠긴다 / 앱 차단이면 앱 전체를 막는 화면
 *
 * [로딩 순서] image_compress.js · promo_comment1.js · admin.js 이후, core/backbutton.js 이전
 * ============================================================================
 */

(function () {
    // XSS 방지용 이스케이프
    function escapeHTML(str) {
        if (!str) return '';
        return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // ========================================================================
    // Device ID (survey_user.js와 동일 키 공유)
    // ========================================================================
    function getDeviceId() {
        let id = localStorage.getItem('seagnal_device_id');
        if (!id) {
            id = 'dev_' + Date.now() + '_' + Math.random().toString(36).substring(2, 10);
            localStorage.setItem('seagnal_device_id', id);
        }
        return id;
    }

    /**
     * 어디서 보내는지 — 관리자 화면 이름표(앱 · 모바일 웹 · PC 웹)용(사용자 확정 2026-12-10).
     * 앱 = 우리 안드로이드 앱 안(Capacitor 가 「진짜 앱」이라고 알려 준다 — 브라우저 정보만으로는 앱 안 화면과 카카오톡 같은 다른 앱 안 브라우저를 못 가른다).
     * iOS = 아이폰·아이패드(사파리 탭이든 홈 화면 아이콘이든 — 사용자 확정 2026-12-12 「아이폰으로 보낸건데 모바일웹이 아닌 Ios로 표시되게」).
     *       브라우저 정보에 iPhone·iPad·iPod, 또는 손가락 화면인 Mac 꼴 = 아이패드.
     * 모바일 = 그 밖의 휴대폰·태블릿 브라우저(Android·Mobile). 그 밖은 PC.
     * 예: chatSource() → 'app' | 'ios' | 'mobile' | 'pc'
     * @returns {'app'|'ios'|'mobile'|'pc'}
     * [연계] → sendMessage(FormData source) → 서버 routes/admin_chat.js SOURCES · 관리자 화면 admin/admin_chat.js _sourceTag
     */
    function chatSource() {
        const cap = window.Capacitor;
        if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) return 'app';
        const ua = navigator.userAgent || '';
        if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
        if (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1) return 'ios';   // 아이패드는 Mac 처럼 자기를 밝힌다
        if (/Android|Mobile/i.test(ua)) return 'mobile';
        return 'pc';
    }

    /**
     * 이 기기의 대화방 비밀 열쇠 — 처음 한 번 무작위로 만들어 이 기기 브라우저에만 둔다(사용자 확정 2026-12-08).
     * 기기 번호만으로는 남의 대화방이 열렸다. 서버는 이 열쇠의 해시만 저장하고, 방에 처음 들어온 기기의 열쇠를 그 방 열쇠로 삼는다.
     * 예: getChatSecret() → 'k3J…'(43자, 늘 같은 값)
     * @returns {string}
     * [연계] → chatHeaders → 서버 routes/admin_chat.js ownsRoom(X-Chat-Secret)
     */
    function getChatSecret() {
        let s = localStorage.getItem('seagnal_chat_secret');
        if (!s || !/^[A-Za-z0-9_-]{32,128}$/.test(s)) {
            const b = new Uint8Array(32);
            crypto.getRandomValues(b);
            s = btoa(String.fromCharCode.apply(null, b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
            localStorage.setItem('seagnal_chat_secret', s);
        }
        return s;
    }

    /** 대화 주소(room·unread·messages)에 붙일 머리글. @returns {object} [연계] → getChatSecret */
    function chatHeaders() { return { 'X-Chat-Secret': getChatSecret() }; }

    /** 「이 기기에서는 이 대화방을 열 수 없어요」(서버 403 CHAT_SECRET_MISMATCH)인가. @param {Response} res @param {object} data @returns {boolean} */
    function secretRefused(res, data) { return res.status === 403 && data && data.code === 'CHAT_SECRET_MISMATCH'; }

    /** 관리자 모드인지. @returns {boolean} [연계] ← 단추·숫자·대화방 열기에서 사용자/관리자 길을 가른다 */
    function isAdminMode() { return localStorage.getItem('seagnal_admin_mode') === 'true'; }

    const TOPICS = ['오류 제보', '기능 건의', '기타 문의'];   // 서버 routes/admin_chat.js TOPICS 와 같아야 한다
    const MAX_TEXT = 1000;
    const MAX_PHOTOS = 3;
    const MAX_PHOTO_BYTES = 100 * 1024;   // 서버도 이 크기를 넘으면 거절한다
    const POLL_MS = 5000;

    // 대화방 상태 — 대화방을 열 때마다 resetChat() 으로 새로 맞춘다
    const chat = {
        lastSeq: 0, adminReadSeq: 0, status: 'open', blocked: null, lastDay: null,
        roomId: null,                  // 서버 방 고유 번호 — 관리자가 방을 지우고 새 방이 생기면 바뀐다(sameRoom)
        timer: null, polling: false, again: false, sending: false, compressing: 0,
        topic: null, photos: [],       // photos: { blob, orig, url }
        // gen: 대화방을 열 때마다 1씩 오른다 — 닫았다 바로 다시 열었을 때 늦게 도착한 옛 응답을 버리려고.
        // loaded: 처음 불러오기(loadRoom)가 끝났나 — 그 전에 poll 이 먼저 읽음으로 남기면 「새 메시지」 줄 자리를 잃는다(독립 검토).
        gen: 0, loaded: false
    };
    let ready = false;   // initReport 가 단추를 띄운 뒤에만 숫자를 센다(앱 차단이면 끝까지 false)

    // ========================================================================
    // 초기화: 단추 표시 + 차단 상태 확인 + 안 읽은 수 + 푸시로 들어왔으면 대화방 열기
    // ========================================================================
    async function initReport() {
        const deviceId = getDeviceId();

        try {
            const res = await fetch(CONFIG.API_BASE + '/api/blocks/check/' + encodeURIComponent(deviceId));
            if (!res.ok) return;
            const status = await res.json();

            // 앱 차단 확인
            if (status.appBlocked) {
                showAppBlockedScreen(status.appBlockReason, status.appBlockUntil);
                return;
            }

            // 단추는 제보 차단이어도 띄운다 — 지난 대화는 읽을 수 있고, 입력칸만 대화방 안에서 잠긴다
            const reportBtn = document.getElementById('header-report-btn');
            if (reportBtn) reportBtn.style.display = 'flex';
        } catch (e) {
            // ★조용히 넘어가지 않는다 (3-44). 단추는 뜨지만 **차단 여부를 모른 채** 뜬다(입력칸 잠금은 대화방이 서버에서 다시 받는다).
            console.warn('[관리자와 대화] 상태 조회 실패 — 차단 여부를 모른 채 단추를 띄운다:', e && e.message);
            const reportBtn = document.getElementById('header-report-btn');
            if (reportBtn) reportBtn.style.display = 'flex';
        }

        ready = true;
        window.refreshAdminChatBadge();
        openFromDeepLink();
    }

    /**
     * 푸시를 눌러 ?popup=admin_chat 으로 들어왔으면 대화방을 연다. 새로 고침 때 또 열리지 않게 주소에서 그 값을 지운다.
     * 예: https://…/?popup=admin_chat → 대화방 자동 열림, 주소는 https://…/
     * [연계] ← initReport / 서버 routes/admin_chat.js USER_PUSH_URL · capacitor-plugins.js(같은 화면이 아니면 이 주소로 새로 연다)
     */
    function openFromDeepLink() {
        let params;
        try { params = new URLSearchParams(window.location.search); } catch (e) { return; }
        if (params.get('popup') === 'admin_chat') {
            try {
                const u = new URL(window.location.href);
                u.searchParams.delete('popup');
                window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash);
            } catch (e) { console.warn('[관리자와 대화] 주소의 popup 값을 못 지웠다 — 새로 고치면 다시 열린다:', e && e.message); }
            if (!isAdminMode()) window.openReportModal();   // backbutton.js 가 감싼 것을 부르도록 window 로 부른다
        }
    }

    // ========================================================================
    // 편지 단추 숫자
    // ========================================================================

    /**
     * 관리자 모드의 편지 단추 숫자 — 안 읽은 대화방 수 + 처리 안 한 댓글 신고 수.
     * 예: 대화방 2곳 + 댓글 신고 1건 → #report-badge 에 3
     * [연계] → GET /api/admin-chat/pending-count · /api/comment-reports/pending-count (관리자 열쇠는 admin.js 래퍼가 붙인다)
     *        ← refreshAdminChatBadge(관리자 모드) · 관리자 화면들(window.updateReportBadge)
     */
    async function updateReportBadge() {
        try {
            const [chatRes, commentRes] = await Promise.all([
                fetch(CONFIG.API_BASE + '/api/admin-chat/pending-count'),
                fetch(CONFIG.API_BASE + '/api/comment-reports/pending-count')
            ]);
            const chatData = chatRes.ok ? await chatRes.json() : { count: 0 };
            const commentData = commentRes.ok ? await commentRes.json() : { count: 0 };
            setBadge((chatData.count || 0) + (commentData.count || 0));
        } catch (e) {
            // ★조용히 넘어가지 않는다 (3-44). **숫자가 안 뜬다** — 「새 대화가 없다」와 같아 보인다.
            console.warn('[관리자와 대화] 관리자 숫자 갱신 실패 — 숫자 없이 그린다:', e && e.message);
        }
    }

    /** #report-badge 에 숫자를 넣는다(0 이면 숨김). @param {number} n [연계] ← updateReportBadge · refreshAdminChatBadge · poll */
    function setBadge(n) {
        const badge = document.getElementById('report-badge');
        if (!badge) return;
        if (n > 0) { badge.textContent = n; badge.style.display = 'flex'; }
        else badge.style.display = 'none';
    }

    /**
     * 편지 단추 숫자를 다시 센다. 사용자 = 안 읽은 관리자 메시지 수, 관리자 모드 = updateReportBadge.
     * 대화방이 열려 있으면 숫자 대신 바로 새 메시지를 받아 온다(보고 있으니 읽은 것이 된다).
     * 예: 앱을 보는 중 관리자 답장 푸시 → refreshAdminChatBadge() → 단추에 1
     * [연계] ← initReport · visibilitychange(앱으로 돌아올 때) · capacitor-plugins.js(푸시 받음)
     *        → GET /api/admin-chat/unread
     */
    window.refreshAdminChatBadge = async function () {
        if (isAdminMode()) { updateReportBadge(); return; }
        if (document.getElementById('report-modal')) { poll(); return; }
        try {
            const res = await fetch(CONFIG.API_BASE + '/api/admin-chat/unread?deviceId=' + encodeURIComponent(getDeviceId()), { headers: chatHeaders() });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            setBadge(data.count || 0);
        } catch (e) {
            console.warn('[관리자와 대화] 안 읽은 수 갱신 실패 — 숫자 없이 그린다:', e && e.message);
        }
    };

    // ========================================================================
    // 앱 차단 화면 표시
    // ========================================================================
    function showAppBlockedScreen(reason, until) {
        const untilText = until === 'permanent'
            ? '영구 차단'
            : new Date(until).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });

        const html = `
            <div id="app-blocked-screen" style="position:fixed;inset:0;z-index:99999;background:#0f172a;display:flex;align-items:center;justify-content:center;">
                <div style="text-align:center;padding:40px 30px;max-width:350px;">
                    <i class="fa-solid fa-ban" style="font-size:3rem;color:#ef4444;margin-bottom:20px;display:block;"></i>
                    <h2 style="color:#f87171;font-size:1.3rem;margin:0 0 15px;">앱 이용 제한</h2>
                    <p style="color:#e2e8f0;font-size:0.95rem;line-height:1.6;margin:0 0 20px;">
                        앱 이용이 <strong style="color:#fbbf24;">${reason || '관리자 판단'}</strong>으로 제한되었습니다.
                    </p>
                    <div style="background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:8px;padding:12px;color:#94a3b8;font-size:0.85rem;">
                        차단 해제일: <strong style="color:#e2e8f0;">${untilText}</strong>
                    </div>
                </div>
            </div>
        `;
        document.body.insertAdjacentHTML('beforeend', html);
    }

    // ========================================================================
    // 대화방 열기·닫기
    // ========================================================================

    /**
     * 「관리자와 대화」 대화방을 연다. 관리자 모드면 관리자 센터의 제보관리 탭으로 보낸다.
     * 이미 열려 있으면 새로 만들지 않고 새 메시지만 받아 온다(다시 만들면 backbutton.js 의 뒤로가기 등록이 빠진다).
     * 예: 편지 단추 누름 → 대화방이 뜨고, 안 읽은 관리자 메시지가 있으면 「새 메시지」 줄로 내려간다
     * [연계] ← index2.html onclick · openFromDeepLink · core/backbutton.js(감싸서 PopupStack 'report-modal' 등록)
     *        → loadRoom → poll(5초마다)
     */
    window.openReportModal = function () {
        if (isAdminMode()) {
            if (typeof showUnifiedAdminModal === 'function') {
                showUnifiedAdminModal('report');
            }
            return;
        }
        if (document.getElementById('report-modal')) { poll(); return; }

        resetChat();
        const modal = document.createElement('div');
        modal.id = 'report-modal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,0.6);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;animation:fadeIn 0.2s ease-out;box-sizing:border-box;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px);';
        modal.innerHTML = `
            <div style="background:#1e2435;border-radius:12px;width:95%;max-width:420px;height:calc(100% - 24px);max-height:85vh;box-shadow:0 10px 25px rgba(0,0,0,0.5);border:1px solid rgba(255,255,255,0.08);display:flex;flex-direction:column;overflow:hidden;">
                <div style="background:#2d3548;padding:12px 16px;display:flex;justify-content:space-between;align-items:center;flex-shrink:0;">
                    <div>
                        <h3 style="margin:0;color:#fff;font-size:1rem;display:flex;align-items:center;gap:8px;">
                            <i class="fa-solid fa-envelope" style="color:#fbbf24;"></i> 관리자와 대화
                        </h3>
                        <div style="font-size:0.7rem;color:#94a3b8;margin-top:2px;">오류 제보 · 기능 건의 · 기타 문의</div>
                    </div>
                    <button id="ac-close" aria-label="닫기" style="background:none;border:none;color:#94a3b8;font-size:1.2rem;cursor:pointer;padding:6px;">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
                <div id="ac-list" style="position:relative;flex:1;min-height:0;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:10px;">
                    <div id="ac-empty" style="margin:auto;color:#64748b;font-size:0.85rem;"><i class="fa-solid fa-spinner fa-spin sg-lg sg-over"></i> 불러오는 중...</div>
                </div>
                <div id="ac-composer" style="flex-shrink:0;border-top:1px solid rgba(255,255,255,0.08);"></div>
            </div>
        `;
        document.body.appendChild(modal);
        bindKeyboardFit();
        modal.querySelector('#ac-close').addEventListener('click', closeChat);
        modal.querySelector('#ac-list').addEventListener('click', function (e) {
            const img = e.target.closest && e.target.closest('[data-full]');
            if (img) openImageViewer(img.getAttribute('data-full'));
        });
        renderComposer();
        loadRoom();
    };

    /**
     * 대화창을 **지금 실제로 보이는 화면**(visualViewport — 키보드를 뺀 나머지) 안에 맞춘다.
     * 예: 입력칸을 눌러 키보드가 아래 절반을 덮으면 → 창이 위 절반 안에 들어가고 머리(제목)·입력칸은 그대로 보이며 대화 칸만 줄어든다.
     * [왜] 2026-12-08 사용자 화면 사진: 입력칸을 누르면 창이 휴대폰 상태표시줄까지 올라갔다. 키보드가 떠도 이 앱 웹 화면은
     *      「보이는 화면」만 줄고 전체 크기(85vh 의 기준)는 그대로라, 가운데 놓인 창이 키보드 뒤로 들어가고 브라우저가 입력칸을 보이려고
     *      화면을 위로 밀었다. 게시글 상세(notice/board/promo.js fitPromoDetailToViewport)·AI 챗봇 창(ai_chat.js fitChat)과 같은 방식.
     * @returns {void} [연계] ← bindKeyboardFit(visualViewport resize·scroll) · 창 높이는 calc(100% - 24px)(최대 85vh)라 이 높이를 따라 줄어든다
     */
    function fitChatToViewport() {
        const modal = document.getElementById('report-modal');
        const vv = window.visualViewport;
        if (!modal || !vv) return;
        modal.style.bottom = 'auto';
        modal.style.top = vv.offsetTop + 'px';
        modal.style.height = vv.height + 'px';
    }

    /** 대화창이 열려 있는 동안 키보드(보이는 화면 크기·위치)를 따라가게 한다. 두 번 불러도 한 번만 건다.
     * @returns {void} [연계] ← openReportModal / → fitChatToViewport · 해제는 unbindKeyboardFit(resetChat) */
    function bindKeyboardFit() {
        const vv = window.visualViewport;
        if (!vv || bindKeyboardFit.on) return;
        bindKeyboardFit.on = true;
        vv.addEventListener('resize', fitChatToViewport);
        vv.addEventListener('scroll', fitChatToViewport);
        fitChatToViewport();
    }

    /** 키보드 따라가기를 끈다. [연계] ← resetChat(닫기·뒤로가기로 사라짐) ↔ bindKeyboardFit */
    function unbindKeyboardFit() {
        const vv = window.visualViewport;
        if (vv && bindKeyboardFit.on) {
            vv.removeEventListener('resize', fitChatToViewport);
            vv.removeEventListener('scroll', fitChatToViewport);
        }
        bindKeyboardFit.on = false;
    }

    /** 대화방 상태를 처음으로 되돌린다(사진 미리보기 주소도 풀어 준다). [연계] ← openReportModal · closeChat */
    function resetChat() {
        stopPolling();
        unbindKeyboardFit();
        chat.photos.forEach(function (p) { URL.revokeObjectURL(p.url); });
        Object.assign(chat, { lastSeq: 0, adminReadSeq: 0, status: 'open', blocked: null, lastDay: null, roomId: null,
            polling: false, again: false, sending: false, compressing: 0, topic: null, photos: [], loaded: false, refused: false });
        chat.gen++;
    }

    /**
     * 닫기 단추 — 대화방을 없애고 5초 확인을 멈춘다. 뒤로가기 목록에서 빼는 일은 backbutton.js 가 #report-modal 이
     * 사라지는 것을 보고 한다(여기서 또 빼지 않는다). 안드로이드 뒤로가기로 닫힐 때는 다음 확인 차례(tick)가 멈춘다.
     * [연계] ← #ac-close / → resetChat
     */
    function closeChat() {
        const m = document.getElementById('report-modal');
        if (m) m.remove();
        resetChat();
    }

    // ========================================================================
    // 메시지 받아 오기
    // ========================================================================

    /**
     * 서버가 「이 기기의 방이 아니다」라고 하면(비밀 열쇠가 다름 — 브라우저 저장소 일부가 지워진 경우 등)
     * 확인을 멈추고 안내만 보인다. 입력칸도 닫는다.
     * [연계] ← loadRoom · sendMessage (서버 403 CHAT_SECRET_MISMATCH)
     */
    function showSecretRefused() {
        chat.refused = true;   // 앱으로 돌아와도(visibilitychange) 확인을 다시 켜지 않는다 — 다시 열 때 resetChat 이 푼다
        stopPolling();
        const list = document.getElementById('ac-list');
        if (list) list.innerHTML = '<div style="margin:auto;text-align:center;color:#94a3b8;font-size:0.85rem;line-height:1.6;padding:20px;">이 기기에서는 대화방을 열 수 없어요.<br>앱 저장 정보가 바뀐 것 같아요.</div>';
        const comp = document.getElementById('ac-composer');
        if (comp) comp.innerHTML = '';
    }

    /**
     * 대화방을 처음 연 때 지난 메시지를 다 받아 그린다. 이때는 읽음으로 남기지 않고(markRead 없이) 받아,
     * 서버가 준 userReadSeq(읽기 전 값)로 「새 메시지」 줄 자리를 정한 뒤, 곧바로 poll() 이 읽음으로 남긴다.
     * (서버 /room 은 markRead=1 이면 값을 먼저 올린 뒤 답하므로, 한 번에 받으면 읽기 전 값을 알 수 없다.)
     * 예: userReadSeq 4 · 관리자 메시지 5·7 → 5 앞에 「새 메시지」 줄, 그 줄로 내려간다
     * [연계] ← openReportModal / → GET /api/admin-chat/room?after=0 → appendMessages → poll · startPolling
     */
    async function loadRoom() {
        const gen = chat.gen;
        try {
            const res = await fetch(CONFIG.API_BASE + '/api/admin-chat/room?deviceId=' + encodeURIComponent(getDeviceId()) + '&after=0', { headers: chatHeaders() });
            if (res.status === 403) {
                const d = await res.json().catch(function () { return {}; });
                if (gen === chat.gen && secretRefused(res, d)) { showSecretRefused(); return; }
            }
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            if (gen !== chat.gen || !document.getElementById('report-modal')) return;
            chat.roomId = data.roomId || null;
            const divider = applyRoom(data, data.userReadSeq || 0);
            const list = document.getElementById('ac-list');
            if (list) list.scrollTop = divider ? Math.max(0, divider.offsetTop - 8) : list.scrollHeight;
        } catch (e) {
            console.warn('[관리자와 대화] 대화 불러오기 실패 — 5초마다 다시 해 본다:', e && e.message);
            const empty = document.getElementById('ac-empty');
            if (empty) empty.textContent = '대화를 불러오지 못했어요. 잠시 뒤 다시 시도해요.';
        }
        if (gen !== chat.gen) return;
        chat.loaded = true;
        poll();
        startPolling();
    }

    /**
     * 새 메시지·읽음 표시·차단·종료 상태를 받아 온다(markRead=1 — 보고 있으니 관리자 메시지는 읽은 것이 된다).
     * 받는 중에 또 불리면 끝난 뒤 한 번 더 받는다(겹쳐 받지 않는다).
     * 예: poll() → GET /api/admin-chat/room?deviceId=…&after=12&markRead=1 → 13번부터 붙이고 「읽음」 표시 갱신
     * [연계] ← loadRoom · tick(5초) · 보내기 · visibilitychange · refreshAdminChatBadge
     */
    async function poll() {
        if (!document.getElementById('report-modal')) { stopPolling(); return; }
        if (!chat.loaded || chat.refused) return;   // 처음 불러오기가 끝나면 loadRoom 이 부른다 · 남의 방이라 막혔으면 묻지 않는다
        if (chat.polling) { chat.again = true; return; }
        chat.polling = true;
        const gen = chat.gen;
        try {
            const res = await fetch(CONFIG.API_BASE + '/api/admin-chat/room?deviceId=' + encodeURIComponent(getDeviceId()) + '&after=' + chat.lastSeq + '&markRead=1', { headers: chatHeaders() });
            if (res.status === 403) {   // 보는 중에 열쇠가 안 맞게 됐다(관리자가 초기화한 뒤 다른 기기가 먼저 열었다 등)
                const d = await res.json().catch(function () { return {}; });
                if (gen === chat.gen && secretRefused(res, d)) { chat.polling = false; showSecretRefused(); return; }
            }
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            if (gen !== chat.gen) return;   // 그사이 닫혔다가 다시 열렸다 — 이 응답은 옛 방 것이다(깃발도 새 방 것이라 건드리지 않는다)
            if (!sameRoom(data.roomId)) {
                // 관리자가 대화방을 지웠다(방 고유 번호가 바뀜) — 화면을 비우고 처음부터 다시 받는다.
                // 이 응답은 옛 번호 뒤의 것만 담고 있어 그리지 않는다(그리면 앞 번호를 놓친다).
                clearRoomView();
                chat.roomId = data.roomId || null;
                chat.again = true;
            } else if (document.getElementById('report-modal')) {
                const list = document.getElementById('ac-list');
                const nearBottom = list && list.scrollHeight - list.scrollTop - list.clientHeight < 80;
                const before = chat.lastSeq;
                applyRoom(data, null);
                if (list && nearBottom && chat.lastSeq > before) list.scrollTop = list.scrollHeight;
                setBadge(0);   // 다 읽음으로 남겼다
            }
        } catch (e) {
            if (gen !== chat.gen) return;
            console.warn('[관리자와 대화] 새 메시지 확인 실패 — 다음 차례에 다시:', e && e.message);
        }
        chat.polling = false;
        if (chat.again) { chat.again = false; poll(); }
    }

    /**
     * 서버가 준 방 고유 번호가 지금 화면의 방과 같은지. 아직 방이 없던 화면(번호도 0)은 처음 받은 번호를 이 방 것으로 삼는다.
     * 번호가 줄었는지로 보면 새 방 번호가 옛 화면 번호를 따라잡거나, 늦게 도착한 옛 응답을 「지워졌다」로 오판했다(독립 검토 2026-12-08).
     * 예: chat.roomId 'a1' · sameRoom('a1') → true · sameRoom('b2') → false · sameRoom(null)(방이 지워져 없음) → false
     * @param {string|null|undefined} id 서버 roomId @returns {boolean}
     * [연계] ← poll · sendMessage / → 서버 routes/admin_chat.js roomIdOf
     */
    function sameRoom(id) {
        id = id || null;
        if (!chat.roomId && chat.lastSeq === 0) { chat.roomId = id; return true; }
        return id === chat.roomId;
    }

    /**
     * 그려 둔 메시지를 다 지우고 번호를 처음으로 돌린다. 관리자가 대화방을 삭제하면 새 방이 번호 1부터 다시 가므로,
     * 그대로 두면 지워진 글이 계속 보이고 새 메시지는 「이미 그린 것」으로 여겨져 안 보인다.
     * 예: 화면 lastSeq 12 · 방 고유 번호가 바뀜 → 목록을 비우고 「궁금한 점이나…」 안내
     * [연계] ← poll (sameRoom 이 false — 서버 DELETE /api/admin-chat/rooms/:key 뒤) · 짝 admin/admin_chat.js _deleteRoom
     */
    function clearRoomView() {
        chat.lastSeq = 0; chat.adminReadSeq = 0; chat.lastDay = null;
        const list = document.getElementById('ac-list');
        if (list) list.innerHTML = '<div id="ac-empty" style="margin:auto;color:#64748b;font-size:0.85rem;"></div>';
    }

    /** 5초 확인을 시작한다(이미 돌고 있으면 그대로). [연계] ← loadRoom · visibilitychange */
    function startPolling() {
        if (chat.timer || chat.refused) return;
        chat.timer = setInterval(tick, POLL_MS);
    }

    /** 5초 확인을 멈춘다. [연계] ← tick(대화방 사라짐) · resetChat · visibilitychange(화면 숨김) */
    function stopPolling() {
        if (chat.timer) { clearInterval(chat.timer); chat.timer = null; }
    }

    /** 5초마다 한 번 — 대화방이 사라졌으면(뒤로가기로 닫힘) 멈추고, 화면이 보일 때만 받아 온다. [연계] ← startPolling */
    function tick() {
        if (!document.getElementById('report-modal')) { resetChat(); return; }
        if (document.visibilityState === 'visible') poll();
    }

    // 다른 앱에 갔다 오면: 숨으면 확인을 멈추고, 돌아오면 다시 시작 + 숫자 다시 세기
    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState !== 'visible') { stopPolling(); return; }
        if (document.getElementById('report-modal')) { startPolling(); poll(); }
        else if (ready) window.refreshAdminChatBadge();
    });

    // ========================================================================
    // 메시지 그리기
    // ========================================================================

    /**
     * 서버 답(대화방)을 화면에 반영한다 — 새 메시지 붙이기, 「읽음」 표시, 차단(입력칸 잠금), 종료 안내.
     * 예: applyRoom({ messages:[…], adminReadSeq:9, status:'open', blocked:null }, 4) → 「새 메시지」 줄 요소
     * @param {object} data 서버 /api/admin-chat/room 답
     * @param {number|null} readSeq 「새 메시지」 줄 기준(읽기 전 userReadSeq). null 이면 줄을 넣지 않는다
     * @returns {HTMLElement|null} 넣은 「새 메시지」 줄
     * [연계] ← loadRoom · poll / → appendMessage · updateReadLabels · renderComposer · renderClosedNote
     */
    function applyRoom(data, readSeq) {
        const list = document.getElementById('ac-list');
        if (!list) return null;
        let divider = null;
        (data.messages || []).forEach(function (m) {
            if (m.seq <= chat.lastSeq) return;   // 이미 그린 것(보내기 답과 겹친 것)
            if (readSeq !== null && !divider && m.from === 'admin' && m.seq > readSeq) {
                divider = document.createElement('div');
                divider.style.cssText = 'display:flex;align-items:center;gap:8px;flex-shrink:0;';
                divider.innerHTML = '<div style="flex:1;height:1px;background:rgba(251,191,36,0.5);"></div><span style="font-size:0.7rem;color:#fde68a;">새 메시지</span><div style="flex:1;height:1px;background:rgba(251,191,36,0.5);"></div>';
                appendDaySeparator(list, m.at);
                list.appendChild(divider);
            }
            appendMessage(list, m);
        });
        chat.adminReadSeq = data.adminReadSeq || 0;
        updateReadLabels();
        if (JSON.stringify(data.blocked || null) !== JSON.stringify(chat.blocked)) {
            chat.blocked = data.blocked || null;
            renderComposer();
        }
        chat.status = data.status || 'open';
        renderClosedNote();
        const empty = document.getElementById('ac-empty');
        if (chat.lastSeq > 0 && empty) empty.remove();
        else if (empty && chat.lastSeq === 0) empty.textContent = '궁금한 점이나 불편한 점을 보내 주세요. 관리자가 확인하고 답해 드려요.';
        return divider;
    }

    /**
     * 시각 글자를 KST 기준 { 날짜 열쇠, 날짜 글, 시:분 } 으로 바꾼다(기기 시간대와 상관없이 한국 시각).
     * 예: kstParts('2026-12-08T14:05:00.000+09:00') → { day:'2026-12-08', label:'2026년 12월 8일 (화)', time:'14:05' }
     * @param {string} at @returns {{day:string, label:string, time:string}}
     * [연계] ← appendMessage · appendDaySeparator
     */
    function kstParts(at) {
        const t = Date.parse(at);
        if (isNaN(t)) return { day: '', label: '', time: '' };
        const d = new Date(t + 9 * 3600 * 1000);
        const pad = function (n) { return String(n).padStart(2, '0'); };
        return {
            day: d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()),
            label: d.getUTCFullYear() + '년 ' + (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일 (' + '일월화수목금토'[d.getUTCDay()] + ')',
            time: pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes())
        };
    }

    /** 날짜가 바뀌었으면 날짜 칸을 붙인다. @param {HTMLElement} list @param {string} at [연계] ← applyRoom · appendMessage */
    function appendDaySeparator(list, at) {
        const p = kstParts(at);
        if (!p.day || p.day === chat.lastDay) return;
        chat.lastDay = p.day;
        const el = document.createElement('div');
        el.style.cssText = 'align-self:center;flex-shrink:0;margin:4px 0 0;padding:3px 12px;border-radius:999px;background:rgba(148,163,184,0.12);font-size:0.7rem;color:#94a3b8;';
        el.textContent = p.label;
        list.appendChild(el);
    }

    /**
     * 메시지 하나를 말풍선으로 붙인다. 내 것은 오른쪽 파란 말풍선 + 읽음 표시, 관리자 것은 왼쪽 「관리자」.
     * 주제가 있으면 작은 꼬리표, 사진은 작은 그림(누르면 크게).
     * 예: appendMessage(list, { seq:5, from:'user', text:'통영이요', images:[], at:'…', topic:'오류 제보' })
     * @param {HTMLElement} list @param {object} m 서버 메시지
     * [연계] ← applyRoom · 보내기 성공 / → GET /api/admin-chat/image/:file
     */
    function appendMessage(list, m) {
        appendDaySeparator(list, m.at);
        const mine = m.from === 'user';
        const time = kstParts(m.at).time;
        const topic = m.topic ? `<span style="font-size:0.68rem;font-weight:700;color:#1e3a8a;background:#bfdbfe;padding:2px 8px;border-radius:999px;">${escapeHTML(m.topic)}</span>` : '';
        const imgs = (m.images || []).map(function (f) {
            const url = escapeHTML(CONFIG.API_BASE + '/api/admin-chat/image/' + encodeURIComponent(f));
            return `<img src="${url}" data-full="${url}" alt="사진" style="width:84px;height:84px;object-fit:cover;border-radius:8px;border:1px solid rgba(255,255,255,0.08);cursor:pointer;background:#0f172a;" onerror="this.style.display='none'">`;
        }).join('');
        // 30일 지나 서버에서 지운 사진(imagesExpired — 서버 cleanupOldChatPhotos, 사용자 확정 2026-12-08)은 장수만 알린다
        const gone = m.imagesExpired ? `<div style="font-size:0.72rem;color:#94a3b8;padding:6px 10px;border:1px dashed rgba(255,255,255,0.15);border-radius:8px;"><i class="fa-regular fa-image"></i> 사진 ${Number(m.imagesExpired)}장 · 보관 기간(30일)이 지나 지워졌어요</div>` : '';
        const imgRow = (imgs || gone) ? `<div style="display:flex;gap:4px;flex-wrap:wrap;${mine ? 'justify-content:flex-end;' : ''}">${imgs}${gone}</div>` : '';
        const text = m.text ? `<div style="padding:8px 12px;border-radius:${mine ? '14px 14px 4px 14px' : '4px 14px 14px 14px'};background:${mine ? 'linear-gradient(135deg,#fbbf24,#f59e0b)' : '#2d3548'};color:${mine ? '#1a1f2e' : '#e2e8f0'};${mine ? '' : 'border:1px solid rgba(255,255,255,0.08);'}font-size:0.85rem;line-height:1.5;word-break:break-word;white-space:normal;">${escapeHTML(m.text).replace(/\n/g, '<br>')}</div>` : '';
        const el = document.createElement('div');
        el.style.cssText = 'display:flex;flex-shrink:0;align-items:flex-end;gap:6px;' + (mine ? 'justify-content:flex-end;' : '');
        if (mine) {
            el.setAttribute('data-own-seq', m.seq);
            el.innerHTML = `
                <div style="display:flex;flex-direction:column;align-items:flex-end;flex-shrink:0;font-size:0.65rem;">
                    <span class="ac-read"></span><span style="color:#94a3b8;">${time}</span>
                </div>
                <div style="max-width:75%;display:flex;flex-direction:column;align-items:flex-end;gap:4px;">${topic}${imgRow}${text}</div>`;
        } else {
            el.innerHTML = `
                <div style="max-width:75%;display:flex;flex-direction:column;align-items:flex-start;gap:4px;">
                    <span style="font-size:0.7rem;color:#93c5fd;font-weight:600;">관리자</span>${topic}${imgRow}${text}
                </div>
                <span style="font-size:0.65rem;color:#94a3b8;flex-shrink:0;">${time}</span>`;
        }
        list.appendChild(el);
        chat.lastSeq = Math.max(chat.lastSeq, m.seq);
    }

    /** 내 메시지 아래 「읽음 / 안 읽음」을 adminReadSeq 로 맞춘다. [연계] ← applyRoom · 보내기 성공 */
    function updateReadLabels() {
        document.querySelectorAll('#ac-list [data-own-seq]').forEach(function (el) {
            const read = Number(el.getAttribute('data-own-seq')) <= chat.adminReadSeq;
            const span = el.querySelector('.ac-read');
            span.textContent = read ? '읽음' : '안 읽음';
            span.style.color = read ? '#94a3b8' : '#fbbf24';
        });
    }

    /** 종료된 대화면 맨 끝에 작은 안내를 둔다(새로 보내면 서버가 다시 연다). [연계] ← applyRoom · 보내기 성공 */
    function renderClosedNote() {
        const old = document.getElementById('ac-closed-note');
        if (old) old.remove();
        if (chat.status !== 'closed') return;
        const list = document.getElementById('ac-list');
        if (!list) return;
        const el = document.createElement('div');
        el.id = 'ac-closed-note';
        el.style.cssText = 'align-self:center;flex-shrink:0;font-size:0.72rem;color:#94a3b8;text-align:center;padding:4px 8px;';
        el.textContent = '관리자가 대화를 종료했어요. 새로 보내면 다시 열려요.';
        list.appendChild(el);
    }

    /**
     * 사진 크게 보기 — 화면 전체에 띄우고, 누르거나 × 나 뒤로가기로 닫는다.
     * 예: openImageViewer('https://…/api/admin-chat/image/…jpg')
     * @param {string} url (이미 escape 된 주소를 data-full 에서 꺼낸 것 — getAttribute 는 원래 글자로 돌려준다)
     * [연계] ← #ac-list 사진 누름 / → window.PopupStack('admin-chat-image') — 뒤로가기가 대화방보다 먼저 이것을 닫는다
     */
    function openImageViewer(url) {
        const overlay = document.createElement('div');
        overlay.id = 'admin-chat-image';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:10002;background:rgba(0,0,0,0.9);display:flex;align-items:center;justify-content:center;cursor:pointer;';
        overlay.innerHTML = `<img src="${escapeHTML(url)}" alt="사진" style="max-width:94%;max-height:90%;object-fit:contain;border-radius:8px;">
            <button aria-label="닫기" style="position:absolute;top:14px;right:14px;background:rgba(255,255,255,0.12);border:none;color:#fff;width:40px;height:40px;border-radius:50%;font-size:1.2rem;cursor:pointer;"><i class="fa-solid fa-xmark"></i></button>`;
        const close = function () {
            if (window.PopupStack) window.PopupStack.remove('admin-chat-image');
            overlay.remove();
        };
        overlay.addEventListener('click', close);
        document.body.appendChild(overlay);
        if (window.PopupStack) window.PopupStack.push('admin-chat-image', function () { overlay.remove(); });
    }

    // ========================================================================
    // 입력칸 (주제·글·사진·보내기)
    // ========================================================================

    /**
     * 아래 입력칸을 그린다. 제보 차단이면 입력칸 대신 잠금 안내(해제일)를 보인다.
     * 예: blocked { until:'permanent' } → 「관리자와 대화가 제한된 상태입니다 (해제일: 영구 제한)」
     * [연계] ← openReportModal · applyRoom(차단 상태가 바뀜) · 보내기 403
     */
    function renderComposer() {
        const box = document.getElementById('ac-composer');
        if (!box) return;
        if (chat.blocked) {
            const u = chat.blocked.until;
            const untilText = u === 'permanent' ? '영구 제한'
                : (isNaN(Date.parse(u)) ? '알 수 없음' : new Date(u).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' }));
            box.innerHTML = `<div style="padding:16px;text-align:center;color:#94a3b8;font-size:0.82rem;background:rgba(239,68,68,0.06);">
                <i class="fa-solid fa-lock" style="color:#f87171;margin-right:6px;"></i>관리자와 대화가 제한된 상태입니다 (해제일: ${escapeHTML(untilText)})</div>`;
            return;
        }
        const chips = TOPICS.map(function (t) {
            return `<button type="button" data-topic="${escapeHTML(t)}" style="height:28px;padding:0 10px;border-radius:999px;font-size:0.72rem;cursor:pointer;"></button>`;
        }).join('');
        box.innerHTML = `
            <div id="ac-previews" style="display:none;gap:8px;padding:8px 10px 0;overflow-x:auto;"></div>
            <div style="display:flex;gap:6px;align-items:center;padding:8px 10px 0;">
                <span style="font-size:0.7rem;color:#94a3b8;">주제</span>${chips}
            </div>
            <div style="display:flex;gap:6px;align-items:flex-end;padding:8px 10px 10px;">
                <label aria-label="사진 첨부" style="width:40px;height:40px;flex-shrink:0;border-radius:50%;border:1px solid rgba(255,255,255,0.08);background:#0f172a;color:#cbd5e1;display:flex;align-items:center;justify-content:center;cursor:pointer;">
                    <input id="ac-file" type="file" accept="image/*" multiple style="display:none;"><i class="fa-solid fa-camera"></i>
                </label>
                <div style="flex:1;min-width:0;position:relative;">
                    <textarea id="ac-text" maxlength="${MAX_TEXT}" rows="1" placeholder="관리자에게 메시지 보내기"
                        style="width:100%;box-sizing:border-box;max-height:110px;padding:10px 12px;background:#0f172a;border:1px solid rgba(255,255,255,0.08);border-radius:20px;color:#e2e8f0;font-size:0.85rem;font-family:inherit;resize:none;outline:none;"></textarea>
                    <span id="ac-count" style="display:none;position:absolute;right:12px;top:-16px;font-size:0.65rem;color:#94a3b8;"></span>
                </div>
                <button id="ac-send" aria-label="보내기" style="width:40px;height:40px;flex-shrink:0;border-radius:50%;border:none;background:linear-gradient(135deg,#fbbf24,#f59e0b);color:#1a1f2e;cursor:pointer;display:flex;align-items:center;justify-content:center;">
                    <i class="fa-solid fa-paper-plane"></i>
                </button>
            </div>`;
        box.querySelectorAll('[data-topic]').forEach(function (b) {
            b.addEventListener('click', function () {
                chat.topic = chat.topic === b.getAttribute('data-topic') ? null : b.getAttribute('data-topic');
                paintTopics();
            });
        });
        const ta = box.querySelector('#ac-text');
        ta.addEventListener('input', function () {
            ta.style.height = 'auto';
            ta.style.height = Math.min(ta.scrollHeight, 110) + 'px';
            const cnt = document.getElementById('ac-count');
            cnt.style.display = ta.value.length >= MAX_TEXT - 100 ? 'block' : 'none';
            cnt.textContent = ta.value.length + '/' + MAX_TEXT;
        });
        box.querySelector('#ac-file').addEventListener('change', function () { addPhotos(this); });
        box.querySelector('#ac-send').addEventListener('click', sendMessage);
        paintTopics();
        renderPreviews();
        updateSendButton();
    }

    /** 주제 단추의 선택 모양을 맞춘다(하나만, 다시 누르면 꺼짐). [연계] ← renderComposer · 주제 누름 · 보내기 성공 */
    function paintTopics() {
        document.querySelectorAll('#ac-composer [data-topic]').forEach(function (b) {
            const on = b.getAttribute('data-topic') === chat.topic;
            b.textContent = b.getAttribute('data-topic');
            b.style.border = on ? '1px solid #3b82f6' : '1px solid rgba(255,255,255,0.08)';
            b.style.background = on ? 'rgba(59,130,246,0.18)' : 'transparent';
            b.style.color = on ? '#bfdbfe' : '#cbd5e1';
            b.style.fontWeight = on ? '700' : '400';
        });
    }

    /** 보내는 중이거나 사진을 줄이는 중이면 보내기 단추를 막는다. [연계] ← 보내기 · addPhotos · renderComposer */
    function updateSendButton() {
        const btn = document.getElementById('ac-send');
        if (!btn) return;
        const busy = chat.sending || chat.compressing > 0;
        btn.disabled = busy;
        btn.style.opacity = busy ? '0.5' : '1';
        btn.innerHTML = chat.sending ? '<i class="fa-solid fa-circle-notch fa-spin sg-sm"></i>' : '<i class="fa-solid fa-paper-plane"></i>';
    }

    /** 바이트를 사람이 읽는 크기로. 예: 1258291 → '1.2MB' · 100352 → '98KB'. @param {number} b @returns {string} */
    function fmtBytes(b) {
        return b >= 1024 * 1024 ? (b / 1024 / 1024).toFixed(1) + 'MB' : Math.max(1, Math.round(b / 1024)) + 'KB';
    }

    /**
     * 고른 사진을 100KB 이하 JPEG 로 줄여 미리보기에 올린다(한 번에 3장까지). 가로 하한까지 줄여도 100KB 를 넘으면 그 사진은 뺀다.
     * 예: 3.4MB 사진 → 「원본 3.4MB → 94KB」 미리보기
     * @param {HTMLInputElement} input
     * [연계] ← #ac-file / → window.compressImageToJpeg (notice/board/image_compress.js) · renderPreviews
     */
    async function addPhotos(input) {
        const files = Array.from(input.files || []);
        input.value = '';
        if (!files.length) return;
        if (typeof window.compressImageToJpeg !== 'function') { alert('사진을 줄이는 도구를 불러오지 못했어요. 앱을 다시 켜 주세요.'); return; }
        const room = MAX_PHOTOS - chat.photos.length - chat.compressing;
        if (files.length > room) alert('사진은 한 번에 ' + MAX_PHOTOS + '장까지 보낼 수 있어요.');
        const take = files.slice(0, Math.max(0, room));
        chat.compressing += take.length;
        updateSendButton();
        for (const f of take) {
            try {
                const blob = await window.compressImageToJpeg(f, { targetBytes: MAX_PHOTO_BYTES, maxWidth: 1280 });
                if (blob.size > MAX_PHOTO_BYTES) alert('이 사진은 100KB 이하로 줄이지 못했어요 (' + fmtBytes(blob.size) + '). 다른 사진을 골라 주세요.');
                else if (document.getElementById('ac-composer')) chat.photos.push({ blob: blob, orig: f.size, url: URL.createObjectURL(blob) });
            } catch (e) {
                alert('사진을 읽지 못했어요: ' + (e && e.message ? e.message : '알 수 없는 오류'));
            }
            chat.compressing = Math.max(0, chat.compressing - 1);
            renderPreviews();
            updateSendButton();
        }
    }

    /** 보낼 사진 미리보기 줄(작은 그림 + 「원본 → 줄인 크기」 + ×)을 그린다. [연계] ← addPhotos · 사진 빼기 · 보내기 성공 */
    function renderPreviews() {
        const row = document.getElementById('ac-previews');
        if (!row) return;
        row.style.display = chat.photos.length ? 'flex' : 'none';
        row.innerHTML = chat.photos.map(function (p, i) {
            return `<div style="position:relative;flex-shrink:0;width:72px;">
                <img src="${p.url}" alt="보낼 사진" style="width:72px;height:72px;object-fit:cover;border-radius:8px;border:1px solid rgba(255,255,255,0.08);">
                <button data-remove="${i}" aria-label="사진 빼기" style="position:absolute;top:-6px;right:-6px;width:22px;height:22px;border-radius:50%;background:#ef4444;color:#fff;border:none;font-size:0.7rem;cursor:pointer;">×</button>
                <div style="font-size:0.6rem;color:#94a3b8;line-height:1.3;margin-top:2px;">원본 ${fmtBytes(p.orig)}<br><span style="color:#86efac;font-weight:700;">→ ${fmtBytes(p.blob.size)}</span></div>
            </div>`;
        }).join('');
        row.querySelectorAll('[data-remove]').forEach(function (b) {
            b.addEventListener('click', function () {
                const p = chat.photos.splice(Number(b.getAttribute('data-remove')), 1)[0];
                if (p) URL.revokeObjectURL(p.url);
                renderPreviews();
            });
        });
    }

    /**
     * 메시지를 보낸다(글·사진 최대 3장·주제). 글이나 사진 중 하나는 있어야 한다. 성공하면 말풍선을 붙이고 칸을 비운다.
     * 실패: 403(차단) → 입력칸 잠금 / 429(너무 빠름) → 안내 / 그 밖 → 서버 오류 글.
     * 예: 글 '통영이요' + 주제 '오류 제보' → POST /api/admin-chat/messages → { success:true, message:{ seq:5, … } }
     * [연계] ← #ac-send / → POST /api/admin-chat/messages (multipart) · appendMessage · poll
     */
    async function sendMessage() {
        if (chat.sending || chat.compressing > 0 || chat.blocked) return;
        const ta = document.getElementById('ac-text');
        const text = ta ? ta.value.trim() : '';
        if (!text && !chat.photos.length) { alert('보낼 글이나 사진을 넣어 주세요.'); return; }
        if (text.length > MAX_TEXT) { alert('메시지는 ' + MAX_TEXT + '자까지 보낼 수 있어요.'); return; }

        chat.sending = true;
        updateSendButton();
        try {
            const fd = new FormData();
            fd.append('deviceId', getDeviceId());
            // 댓글과 같은 해양 닉네임 동봉 (관리자 화면에서 dev_xxx 대신 표시)
            fd.append('nickname', typeof getOrCreateNickname === 'function' ? getOrCreateNickname() : '');
            fd.append('text', text);
            fd.append('topic', chat.topic || '');
            fd.append('source', chatSource());   // 관리자 화면 이름표(앱·iOS·모바일 웹·PC 웹)
            chat.photos.forEach(function (p, i) { fd.append('images', p.blob, 'photo' + (i + 1) + '.jpg'); });

            const res = await fetch(CONFIG.API_BASE + '/api/admin-chat/messages', { method: 'POST', body: fd, headers: chatHeaders() });
            let data = {};
            try { data = await res.json(); } catch (e) { /* 답이 JSON 이 아니면 아래 오류 글로 */ }
            if (!res.ok) {
                if (res.status === 403 && data.blocked) {
                    chat.blocked = data.blocked;
                    chat.sending = false;
                    renderComposer();
                    return;
                }
                if (secretRefused(res, data)) { chat.sending = false; showSecretRefused(); return; }
                if (res.status === 429) alert(data.error || '너무 빨리 보내고 있어요. 잠시 뒤에 다시 보내 주세요.');
                else alert(data.error || ('보내지 못했어요 (오류 ' + res.status + ')'));
                return;
            }

            // 보낸 것 비우기
            if (ta) { ta.value = ''; ta.dispatchEvent(new Event('input')); }
            chat.photos.forEach(function (p) { URL.revokeObjectURL(p.url); });
            chat.photos = [];
            chat.topic = null;
            paintTopics();
            renderPreviews();

            const list = document.getElementById('ac-list');
            // 바로 앞 번호까지 다 그려 둔 때만 붙인다 — 사이에 못 받은 관리자 메시지가 있으면 poll 이 차례대로 받아 온다
            if (list && data.message && data.message.seq === chat.lastSeq + 1 && sameRoom(data.roomId)) {
                const empty = document.getElementById('ac-empty');
                if (empty) empty.remove();
                appendMessage(list, data.message);
                updateReadLabels();
                chat.status = 'open';
                renderClosedNote();
                list.scrollTop = list.scrollHeight;
            } else {
                poll();
            }
        } catch (e) {
            alert('보내지 못했어요. 인터넷 연결을 확인해 주세요.');
            console.warn('[관리자와 대화] 보내기 실패:', e && e.message);
        } finally {
            chat.sending = false;
            updateSendButton();
        }
    }

    // ========================================================================
    // 전역 노출
    // ========================================================================
    window.updateReportBadge = updateReportBadge;
    window.getDeviceId = getDeviceId;

    // ========================================================================
    // 앱 로드 시 초기화 (스플래시 종료 후)
    // ========================================================================
    document.addEventListener('DOMContentLoaded', () => {
        setTimeout(initReport, 2000);
    });
})();
