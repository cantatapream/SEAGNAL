/**
 * ============================================================================
 * 파일명: client/js/push/push_open.js
 * 역할  : 푸시 알림을 눌렀을 때 **그 알림에 맞는 화면을 지금 화면 위에서 바로 연다**(페이지를 다시 불러오지 않는다).
 *         알림 주소(예: /?popup=ai_chat&rid=…)를 보고 특보 팝업·AI 챗봇 답변·관리자와 대화·태풍 화면·특보 탭·관리자 센터 중 하나를 연다.
 *         모르는 주소면 종전처럼 그 주소로 이동한다(아무것도 안 열리는 것보다 낫다).
 *         또 앱이 꺼져 있다가 알림으로 열렸을 때 아무도 읽지 않던 주소(?tab=admin · ?tab=weather-alert-section)를 여기서 읽는다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : fix_popup_logic.js(window.checkForPushPopup — 특보·격상)
 *                    · js/engagement/report_user.js(window.openReportModal — 관리자와 대화)
 *                    · js/ai-chat/ai_chat.js(window.NariyaChat.openFromUrl — 보관 답변 복원)
 *                    · js/assistant/assistant_deeplink.js(window.SeagnalAssistantDeeplink.run — 태풍 등 해양지도 레이어)
 *                    · js/forecast/alerts/marine.js(window.switchMainTab — 특보 탭)
 *                    · js/admin/admin.js(window.showUnifiedAdminModal — 관리자 센터)
 *  - 나를 쓰는 곳  : sw.js notificationclick(아이폰 홈 화면 앱 — 'seagnal-push-open' 메시지)
 *                    · capacitor-plugins.js pushNotificationActionPerformed(안드로이드 앱, 앱 화면 쪽)
 *                    · android MainActivity.onNewIntent(안드로이드 앱 본체 — 1.3.0 다음 판부터)
 *  - 서버          : 알림 주소를 만드는 곳 — routes/push.js(/api/push-custom · /api/push-typhoon) · routes/legal.js(AI 답변)
 *                    · routes/admin_chat.js · services/admin_push.js · services/typhoon_message.js
 *  - 시험          : local_server/scripts/test_push_open.js
 *  - 설계          : js/push/push_open.design.md
 * [로드 순서] js/push/web_push_general.js 다음. 부르는 함수들은 누를 때 window 에서 찾으므로 그것들보다 먼저여도 된다.
 *            단 fix_popup_logic.js 보다는 뒤 — 그 파일이 먼저 지우는 주소(특보)는 여기서 손대지 않는다.
 * ============================================================================
 * [사용자 확정 2026-12-13]
 *   「특보 푸시알림을 제외한 나머지 푸시 알림에 대해서 그 푸시 알림을 눌렀을 때 그 화면이 바로 들어가지도록 로직을 개선해줘」
 *   「앱이 켜져 있는 상태에서 그 푸시 알림을 눌렀을 때 앱이 재시작되는 게 아니라 그 화면으로 바로 넘어가지게 설계해줘」
 *   「좋아 권장대로 하자」 — 관리자 직접 발송 → 특보 탭 · 관리자용 알림 → 관리자 센터 첫 화면 · 위치 기반 특보 → 특보 탭
 */
(function (root) {
    'use strict';

    // 이 파일이 읽힐 때의 주소 — 앱이 꺼져 있다가 알림으로 열렸을 때만 쓴다(다른 파일이 주소를 지우기 전에 붙잡는다).
    var INITIAL_SEARCH = (root.location && root.location.search) || '';

    // 같은 알림을 두 길이 함께 넘길 수 있다(안드로이드: 앱 화면 쪽 + 앱 본체). 같은 주소가 이 시간 안에 다시 오면 한 번만 연다.
    //   없으면: 새 판 앱에서 특보 팝업·대화창이 두 번 열린다. 사람이 같은 알림을 3초 안에 두 번 누를 수는 없다(누르면 알림이 사라진다).
    var DEDUPE_MS = 3000;
    var last = { url: '', at: 0 };

    function log(msg, e) { try { console.warn('[푸시 열기] ' + msg, e && e.message ? e.message : (e || '')); } catch (_) { /* 콘솔이 없는 환경 */ } }

    /** 주소만 바꾼다(다시 불러오지 않는다). 예: setSearch('?popup=ai_chat&rid=1') */
    function setSearch(u) {
        try { root.history.replaceState({}, root.document.title, u.pathname + u.search); return true; }
        catch (e) { log('주소 바꾸기 실패', e); return false; }
    }
    function cleanUrl() {
        try { root.history.replaceState({}, root.document.title, root.location.pathname); }
        catch (e) { log('주소 지우기 실패 — 새로 고치면 다시 열릴 수 있다', e); }
    }
    function fn(path) {
        var o = root;
        for (var i = 0; i < path.length; i++) { o = o && o[path[i]]; }
        return typeof o === 'function' ? o : null;
    }
    function isAdminMode() { try { return root.localStorage.getItem('seagnal_admin_mode') === 'true'; } catch (_) { return false; } }

    /**
     * 「앱이 꺼져 있다가 이 주소로 열렸을 때」 다른 파일이 아무도 처리하지 않는 탭 주소인가.
     * 예: '?tab=admin' → 'admin' · '?tab=weather-alert-section&popup=true'(관리자 직접 발송, 특보 종류 없음) → 'weather-alert-section'
     *     '?tab=weather-alert-section&popup=true&alertType=풍랑주의보' → ''(특보 팝업은 fix_popup_logic.js 가 연다)
     * @param {URLSearchParams} p
     * @returns {''|'admin'|'weather-alert-section'}
     */
    function tabOnly(p) {
        var tab = p.get('tab') || '';
        if (tab !== 'admin' && tab !== 'weather-alert-section') return '';
        if (p.get('assistant') || p.get('status')) return '';
        var popup = p.get('popup');
        if (popup && !(popup === 'true' && !p.get('alertType'))) return '';
        return tab;
    }

    /** 탭 주소를 연다. 관리자 센터는 관리자 모드인 기기에서만(일반 사용자에게 열리면 안 된다). */
    function openTab(tab) {
        if (tab === 'admin') {
            var adm = fn(['showUnifiedAdminModal']);
            if (adm && isAdminMode()) adm();
            return true;
        }
        var sw = fn(['switchMainTab']);
        if (sw) sw('weather-alert-section');
        return true;
    }

    /**
     * 알림 주소를 받아 그 화면을 지금 화면 위에서 연다.
     * 예: open('https://seagnal-server.fly.dev/?popup=admin_chat') → 관리자와 대화 창이 열리고 true
     *     open('/?assistant=ocean&layer=typhoon') → 해양지도 태풍 화면, true
     *     open('https://다른곳.example/') → 아무것도 안 하고 false(다른 사이트로는 보내지 않는다)
     * @param {string} url 알림에 실린 주소(절대·상대 모두)
     * @returns {boolean} 처리했으면 true. false 면 부른 쪽이 할 일을 정한다(서비스 워커는 종전처럼 주소 이동).
     * [연계] ← sw.js 메시지 · capacitor-plugins.js · MainActivity.onNewIntent
     */
    function open(url) {
        var u;
        try { u = new URL(String(url || '/'), root.location.origin); } catch (e) { log('주소를 못 읽음', e); return false; }
        if (u.origin !== root.location.origin) return false;

        var now = Date.now();
        if (u.href === last.url && now - last.at < DEDUPE_MS) return true;
        last = { url: u.href, at: now };

        var p = u.searchParams, popup = p.get('popup') || '', status = p.get('status') || '';
        try {
            // ① 관리자와 대화
            if (popup === 'admin_chat') {
                var orm = fn(['openReportModal']);
                if (orm) { orm(); return true; }
            }
            // ② AI 챗봇 답변 — 특보 탭으로 옮긴 뒤 채팅을 열고 보관 답변까지 복원(ai_chat.js 가 주소에서 rid 를 읽는다).
            //   특보 탭으로 옮기는 까닭: 챗봇 단추는 특보 탭에만 있다(ai_chat.js updateFabVisibility). 다른 탭 위에 열면 닫은 뒤 챗봇이 없는 화면에 남고,
            //   앱이 꺼져 있다 열릴 때(특보 탭이 첫 화면)와 모양이 달라진다. 사용자 2026-12-13 「특보정보 탭으로 이동된 화면에서 챗봇 화면이 켜져야 하는것 아니니」.
            else if (popup === 'ai_chat') {
                var oa = fn(['NariyaChat', 'openFromUrl']);
                if (oa && setSearch(u)) {
                    // 관리자 센터가 열려 있으면 먼저 닫는다 — 관리자 센터(z-index 10000)가 챗봇(1000)보다 위라 그대로 두면 챗봇이 그 뒤에 열려 안 보인다.
                    //   닫기는 관리자 센터의 × 단추를 대신 누른다(admin.js 가 닫을 때 하는 정리를 그대로 탄다). 사용자 2026-12-13 「1번 수정 진행」.
                    var d = root.document, ax = d && d.querySelector && d.querySelector('#unified-admin-modal .unified-admin-close');
                    if (ax) { try { ax.click(); } catch (e) { log('관리자 센터 닫기 실패 — 채팅은 연다', e); } }
                    var swt = fn(['switchMainTab']);
                    if (swt) { try { swt('weather-alert-section'); } catch (e) { log('특보 탭으로 옮기기 실패 — 채팅은 연다', e); } }
                    oa(); return true;
                }
            }
            // ③ 특보 팝업·격상 카드(fix_popup_logic.js 가 주소를 읽는다 — 시각 변경 등 팝업을 안 띄우는 경우도 그쪽이 가른다)
            else if ((popup === 'true' && p.get('alertType')) || /^escalation/.test(status)) {
                var cp = fn(['checkForPushPopup']);
                if (cp && setSearch(u)) { cp(); return true; }
            }
            // ④ 태풍 등 해양지도 레이어
            else if (p.get('assistant')) {
                var ad = fn(['SeagnalAssistantDeeplink', 'run']);
                if (ad && setSearch(u)) { ad(); return true; }
            }
            // ⑤ 특보 탭(관리자 직접 발송·위치 기반 특보) · 관리자 센터(관리자용 알림)
            else if (tabOnly(p)) { cleanUrl(); return openTab(tabOnly(p)); }
            // ⑥ 주소에 아무 표시도 없음 — 앱을 앞으로 가져온 것으로 끝
            else if (!u.search && (u.pathname === '/' || /index2?\.html$/.test(u.pathname))) return true;
        } catch (e) { log('화면 열기 실패 — 주소로 이동한다', e); }

        // 모르는 주소이거나 열 함수가 아직 없다 → 종전처럼 그 주소로 이동
        root.location.href = u.href;
        return true;
    }

    root.SeagnalPushOpen = { open: open, tabOnly: tabOnly };

    // ── 아이폰 홈 화면 앱: 서비스 워커가 「이 화면을 열어라」고 보낸다(sw.js notificationclick). 받았다고 답해야 서비스 워커가 주소 이동을 안 한다.
    var swc = root.navigator && root.navigator.serviceWorker;
    if (swc && swc.addEventListener) {
        swc.addEventListener('message', function (ev) {
            var d = ev && ev.data;
            if (!d || d.type !== 'seagnal-push-open') return;
            // 답을 **먼저** 한다 — 열기가 오래 걸려 서비스 워커가 기다리다 주소로 이동하면 두 번 처리된다(적대검증 D-3).
            //   같은 사이트 주소면 「맡겠다」(true), 아니면 false(서비스 워커가 종전대로).
            var mine = false;
            try { mine = new URL(String(d.url || '/'), root.location.origin).origin === root.location.origin; } catch (_) { mine = false; }
            try { if (ev.ports && ev.ports[0]) ev.ports[0].postMessage({ ok: mine }); } catch (e) { log('답 보내기 실패', e); }
            if (mine) { try { open(d.url); } catch (e) { log('메시지 처리 실패', e); } }
        });
        try { if (swc.startMessages) swc.startMessages(); } catch (e) { log('메시지 받기 시작 실패', e); }
    }

    // ── 앱이 꺼져 있다가 탭 주소로 열렸을 때(다른 파일은 이 주소를 읽지 않는다): 화면이 준비되면 그 탭을 연다.
    var initialTab = '';
    try { initialTab = tabOnly(new URLSearchParams(INITIAL_SEARCH)); } catch (_) { initialTab = ''; }
    if (initialTab && root.document) {
        var tries = 0;
        (function wait() {
            // 관리자 센터는 admin.js, 특보 탭은 marine.js 가 읽힌 뒤에 연다. 최대 약 10초 — 없으면 첫 화면 그대로(종전과 같다).
            var ready = initialTab === 'admin' ? fn(['showUnifiedAdminModal']) : fn(['switchMainTab']);
            if (ready && root.document.readyState !== 'loading') { cleanUrl(); openTab(initialTab); return; }
            if (++tries < 50) setTimeout(wait, 200);
        })();
    }
})(typeof window !== 'undefined' ? window : this);
