/**
 * ============================================================================
 * 파일명: client/js/admin/admin_light_entry.js
 * 역할  : 관리자 센터 「가벼운 입구」(/admin.html)의 시작 파일. 이 화면에는 지도·특보 화면이 없고 관리자 센터가 쓰는 파일만 실려 있다.
 *         화면이 준비되면 관리자 센터를 바로 연다(로그인 전이면 비밀번호 창부터). 주소에 ?admin=<화면 열쇠>가 있으면 그 화면까지 연다.
 *         관리자 센터를 닫았을 때 빈 화면이 되지 않게 「관리자 센터 열기」 단추가 있는 바탕 화면도 그린다.
 *         주소에 &bare=1 이 있으면(관리자 앱이 자기 화면 안에 띄울 때) 겉 머리글·큰 탭 줄·테두리를 없애고 안쪽만 화면 가득 보인다(markBare).
 *         ⚠평소 앱(index2.html)은 이 파일을 싣지 않는다 — 가벼운 입구에만 실린다.
 * 사용자 2026-12-15: 「그 과정 없이 그 관리자 센터만 바로 들어가서 볼 수 있게」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : js/admin/admin.js(showUnifiedAdminModal · showUnifiedLoginModal · getStoredAdminToken · 'seagnal-admin-change' 사건)
 *                    · js/push/push_open.js(SeagnalPushOpen.adminPlan · runAdminSteps — 화면 열쇠를 「큰 탭 + 누를 단추」로 바꿔 누른다)
 *                    · js/forecast/alerts/data.js(refreshAlertData — 특보 받아오기)
 *  - 서버 API      : 없음(직접 부르는 것은 없다 — 특보는 data.js 가 GET /api/weather-alerts 로 받는다)
 *  - 마크업        : 없음(바탕 화면 #admin-light-base 를 스스로 만든다)
 *  - 나를 쓰는 곳  : 서버 local_server/services/admin_light_page.js 가 /admin.html 맨 끝에 싣는다 · 검사 local_server/scripts/test_admin_light_entry.js
 *  - 문서          : js/admin/admin_light_entry.guide.md
 * [로드 순서] 가벼운 입구의 맨 마지막(관리자 파일·push_open.js·data.js 뒤) — 순서 변경 금지
 * ============================================================================
 */
(function (root) {
    'use strict';
    var d = root.document;

    // 주소의 화면 열쇠(예: /admin.html?admin=report.chat → 'report.chat'). 한 번 쓰고 비운다 — 닫았다 다시 열 때는 첫 화면이다.
    var pendingScreen = '', bare = false;
    try {
        var q = new URLSearchParams(root.location.search);
        pendingScreen = q.get('admin') || '';
        // ?bare=1 — 관리자 앱(watchdog/public/index.html)이 자기 화면 안에 띄울 때. 겉 머리글·큰 탭 줄·둥근 테두리를 없애고 화면 전체를 쓴다.
        //   사용자 2026-12-16: 「앱안에 또 창이 나와서 화면이 작아지는데 … 왜 창안에 창을 또 넣는거야?」 → C안(자주 쓰는 것은 앱 화면, 나머지는 겉 창 없이)
        bare = q.get('bare') === '1';
    } catch (e) { pendingScreen = ''; }
    if (bare) markBare();
    // 로그인 창을 거치는 동안 붙잡아 둔 「큰 탭을 연 뒤 누를 단추」(로그인이 끝나면 누른다).
    var stepsAfterLogin = null;

    /**
     * 「앱 안에 띄움」 모양(?bare=1)을 건다 — 관리자 앱이 자기 머리줄(‹ 관리 · 화면 이름)과 아래 탭을 이미 그리므로,
     * 관리자 센터의 겉 머리글(제목·관리자 모드·등록·닫기) · 큰 탭 줄 · 둥근 테두리·그림자를 없애고 안쪽 화면만 화면 가득 보인다.
     * 안쪽(하위 탭·목록·단추)은 그대로다 — 관리자 코드를 따로 한 벌 두지 않는다.
     * 예: /admin.html?admin=alert.bulletin-watch&bare=1 → 「통보문 관찰」 화면만 화면 가득(겉 「SEAGNAL 통합 관리자 센터」 머리글 없음)
     * [연계] ← 위 주소 읽기(이 파일) / 고치는 모양 → client/style.css 의 #unified-admin-modal · .unified-admin-wrapper · .unified-admin-header · .unified-admin-main-tabs
     *        · 띄우는 쪽 watchdog/public/index.html adminUrl(…, bare)
     */
    function markBare() {
        d.documentElement.classList.add('admin-bare');
        var st = d.createElement('style');
        st.id = 'admin-bare-style';
        st.textContent = 'html.admin-bare,html.admin-bare body{background:#0b1620;}'
            + 'html.admin-bare #unified-admin-modal{background:#0b1620;backdrop-filter:none;-webkit-backdrop-filter:none;animation:none;}'
            + 'html.admin-bare #unified-admin-modal .unified-admin-wrapper{width:100%;max-width:none;height:100%;border:0;border-radius:0;box-shadow:none;animation:none;background:#0b1620;padding-top:0;padding-bottom:0;}'
            + 'html.admin-bare #unified-admin-modal .unified-admin-header,html.admin-bare #unified-admin-modal .unified-admin-main-tabs{display:none !important;}'
            + 'html.admin-bare #unified-admin-modal .unified-admin-body{padding:12px 14px;background:transparent;}';
        (d.head || d.documentElement).appendChild(st);
    }

    /**
     * 가벼운 입구에서 「앱 자료 받기」는 특보만 받는다.
     * 평소 앱의 fetchAllData(data.js)는 특보를 받은 뒤 특보 화면·부이·예보를 그리는데, 그 화면이 여기에는 없어 첫 줄에서 멈춘다.
     * 관리자 화면이 읽는 것은 받아 둔 특보(appState.alerts — 「실시간 특보 알림 관리」)뿐이라 그것만 받는다.
     * 예: 게시판 파일(promo.js)이 화면이 뜰 때 한 번, auto_refresh.js 가 5분마다·화면으로 돌아올 때 부른다 → 특보 목록이 새로 채워진다
     * @returns {Promise<void>}
     * [연계] ← notice/board/promo.js(DOMContentLoaded) · auto_refresh.js / → forecast/alerts/data.js refreshAlertData
     *   관리자 화면이 appState 의 다른 칸을 읽게 되면 scripts/test_admin_light_entry.js 가 잡는다(그때 여기서 그 자료도 받게 고친다).
     */
    root.fetchAllData = function () {
        if (typeof root.refreshAlertData !== 'function') return Promise.resolve();   // 빠진 것은 아래 problems() 가 화면에 알린다
        return root.refreshAlertData();
    };

    /**
     * 가벼운 입구가 제대로 못 뜬 까닭을 모은다(없으면 빈 배열).
     * 예: problems() → [] · ['서버가 못 찾은 파일: js/core/config.js', '없는 기능: showUnifiedAdminModal']
     * @returns {string[]}
     * [연계] ← start(이 파일). 서버가 못 찾은 파일은 services/admin_light_page.js 가 window.__ADMIN_LIGHT__.missing 에 적어 보낸다.
     */
    function problems() {
        var out = [], info = root.__ADMIN_LIGHT__ || {};
        if (info.missing && info.missing.length) out.push('서버가 못 찾은 파일: ' + info.missing.join(', '));
        var need = ['showUnifiedAdminModal', 'showUnifiedLoginModal', 'getStoredAdminToken', 'refreshAlertData'], gone = [];
        for (var i = 0; i < need.length; i++) if (typeof root[need[i]] !== 'function') gone.push(need[i]);
        var po = root.SeagnalPushOpen;
        if (!po || typeof po.adminPlan !== 'function' || typeof po.runAdminSteps !== 'function') gone.push('SeagnalPushOpen');
        if (gone.length) out.push('없는 기능: ' + gone.join(', '));
        return out;
    }

    /**
     * 바탕 화면을 그린다 — 관리자 센터(위에 덮이는 창)를 닫으면 보인다. 문제가 있으면 관리자 센터 위로 붉은 줄을 띄운다(누르면 닫힌다).
     * 예: drawBase([]) → 「관리자 센터 열기」 단추와 「평소 앱 열기」 링크 · drawBase(['없는 기능: …']) → 그 아래 붉은 글 + 화면 아래 붉은 줄
     * @param {string[]} probs problems() 결과 @returns {void}
     * [연계] ← start(이 파일) / 단추 → openCenter
     */
    function drawBase(probs) {
        var base = d.createElement('div');
        base.id = 'admin-light-base';
        base.style.cssText = 'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;background:#0f172a;color:#e2e8f0;text-align:center;';
        base.innerHTML = '<h1 style="margin:0;font-size:1.2rem;"><i class="fa-solid fa-user-shield" aria-hidden="true"></i> SEAGNAL 관리자 센터</h1>'
            + '<button type="button" data-al="open" style="padding:12px 22px;border:none;border-radius:8px;background:#3b82f6;color:#fff;font-size:1rem;font-weight:600;cursor:pointer;">관리자 센터 열기</button>'
            + '<a href="/" style="color:#94a3b8;font-size:0.85rem;">평소 앱 열기</a>'
            + '<div data-al="warn" style="display:none;max-width:520px;color:#fca5a5;font-size:0.85rem;line-height:1.5;"></div>';
        base.querySelector('[data-al="open"]').addEventListener('click', function () { openCenter(''); });
        d.body.appendChild(base);
        if (!probs.length) return;
        var text = '이 화면에 빠진 것이 있어 일부가 평소 앱과 다를 수 있습니다 — ' + probs.join(' / ');
        var warn = base.querySelector('[data-al="warn"]');
        warn.textContent = text; warn.style.display = 'block';
        var bar = d.createElement('div');
        bar.id = 'admin-light-warn';
        bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:10050;padding:10px 14px;background:#7f1d1d;color:#fff;font-size:0.8rem;line-height:1.4;cursor:pointer;';
        bar.textContent = text + ' (누르면 닫힘)';
        bar.addEventListener('click', function () { bar.remove(); });
        d.body.appendChild(bar);
    }

    /**
     * 관리자 센터를 연다. 로그인 열쇠가 없으면 비밀번호 창부터 띄운다(로그인하면 같은 화면이 열린다).
     * 예: openCenter('') → 첫 화면(특보 관리) · openCenter('report.chat') → 대화·신고 탭을 열고 「관리자와 대화」 단추를 누른다
     *     openCenter('없는열쇠') → 첫 화면(push_open.js adminPlan 이 모르는 열쇠는 null)
     * @param {string} screen 화면 열쇠(주소의 admin=) — 빈 글자면 첫 화면 @returns {void}
     * [연계] ← start · 바탕 화면 단추(이 파일) / → admin.js showUnifiedAdminModal · showUnifiedLoginModal · push_open.js adminPlan · runAdminSteps
     *   평소 앱의 push_open.js openTab 과 같은 일을 한다. 다른 점 하나: 「관리자 모드」 표시가 없어도 연다 —
     *   이 주소는 관리자 센터만 여는 곳이고, 비밀번호(로그인 열쇠) 없이는 어차피 아무 자료도 안 나온다.
     */
    function openCenter(screen) {
        var po = root.SeagnalPushOpen;
        var plan = (screen && po && typeof po.adminPlan === 'function') ? po.adminPlan(screen) : null;
        var main = plan ? plan.main : 'alert';
        var steps = (plan && plan.steps.length && typeof po.runAdminSteps === 'function') ? plan.steps : null;
        if (typeof root.showUnifiedAdminModal !== 'function' || typeof root.showUnifiedLoginModal !== 'function') return;   // 까닭은 바탕 화면에 적혀 있다(problems)
        if (!(typeof root.getStoredAdminToken === 'function' && root.getStoredAdminToken())) {
            stepsAfterLogin = steps;
            root.showUnifiedLoginModal(main, '통합 관리자 인증', 'fa-user-shield');   // 로그인하면 admin.js 가 showUnifiedAdminModal(main) 을 부른다
            return;
        }
        root.showUnifiedAdminModal(main);
        if (steps) po.runAdminSteps(d.getElementById('unified-admin-modal'), steps);
    }

    /**
     * 화면이 준비되면 한 번 돈다 — 바탕 화면을 그리고 관리자 센터를 연다.
     * [연계] ← DOMContentLoaded(이 파일이 맨 끝에 실리므로 다른 파일의 준비가 끝난 뒤에 돈다) / → problems · drawBase · openCenter
     */
    function start() {
        drawBase(problems());
        var screen = pendingScreen; pendingScreen = '';
        openCenter(screen);
    }

    // 로그인이 끝나면(admin.js saveAdminToken → 'seagnal-admin-change' login) 붙잡아 둔 단추를 누른다.
    //   사건은 관리자 센터가 열리기 직전에 오므로 한 박자 늦춘다(setTimeout 0 — admin.js 가 같은 흐름에서 곧바로 관리자 센터를 연다).
    d.addEventListener('seagnal-admin-change', function (ev) {
        if (!stepsAfterLogin || !ev || !ev.detail || ev.detail.reason !== 'login') return;
        var steps = stepsAfterLogin; stepsAfterLogin = null;
        setTimeout(function () {
            var modal = d.getElementById('unified-admin-modal');
            if (modal && root.SeagnalPushOpen) root.SeagnalPushOpen.runAdminSteps(modal, steps);
        }, 0);
    });

    if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', start);
    else start();
})(window);
