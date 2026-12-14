/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_layout.js
 * 역할  : PC 화면(A안 · 지도 중심형)을 켜고 끈다 — PC 브라우저로 들어오면 처음부터 PC 화면이다(2026-12-14 부터).
 *         (마우스를 쓰는 1200px 이상 창이면 body.pc-mode 가 붙어 화면이 「위 막대 · 왼쪽 메뉴 · 가운데 지도 · 오른쪽 칸」으로 바뀐다.
 *          위 막대 [모바일 화면으로] 를 누르면 평소 화면이고, 거기서 「해양종합정보」 탭을 10번 누르면 다시 PC 화면이다.
 *          고른 것은 저장하지 않는다 — 새로고침하면 다시 PC 화면.)
 * ----------------------------------------------------------------------------
 * [사용자 확정 2026-11-23~24 — 원문]
 *  「a안이 좋겠어 … 해양종합정보를 10회 터치하여야만 들어갈 수 있도록」
 *  「휴대폰에서는 표출하지말고 pc에서만 10회누르면 나타나는 것으로」
 *  「새모드는 저장하지 않음. 껐다 켜면 원래대로.(일반 사용자에게 영향 없도록)」
 *  (추가) 태블릿·터치 기기는 PC 로 보지 않는다(마우스를 쓰는 넓은 브라우저 창만).
 * [바뀜 — 사용자 2026-12-14 원문] 「바로 화면이 pc로 뜨도록 해줘」 — 위 「10회 터치하여야만」 을 바꿨다. PC 에서는 처음부터 켜고,
 *  10번 누름은 [모바일 화면으로] 뒤에 다시 켜는 길로만 남는다. 휴대폰 · 앱 · 터치 기기 · 좁은 창 제외와 「저장하지 않음」 은 그대로다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : js/pc-layout/pc_layout.css(body.pc-mode 아래 배치 전부) ·
 *                    js/pc-layout/pc_alert_map.js(window.PcAlertMap — 특보 전용 지도) ·
 *                    js/ocean-map/menu/ocean_menu.js(window.OceanMenu.close — 켤 때 열린 사이드바를 닫는다) ·
 *                    core/index2_patch.js(window._showOceanToast — 안내) ·
 *                    forecast/alerts/marine.js(window.switchMainTab — 알약) ·
 *                    notice/hub/notice_hub.js(window.NoticeHub._ptr.refresh — 뉴스 칸 새로 받기) ·
 *                    ocean-map/map/ocean_map.js(window.getOceanMap — ＋−) ·
 *                    forecast/alerts/render.js(.alert-card[data-zone] · #main-accordion-header .header-status 를 그린다)
 *  - 서버 API      : 없음
 *  - 마크업        : index2.html #bottom-tab-bar · .main-header .header-utility-bar · #ocean-map-section ·
 *                    #weather-alert-section · #alert-content · #promo-section · #om-sidebar(ocean_menu.js 가 만든다)
 *  - 나를 쓰는 곳  : 없음 — 페이지가 뜰 때 #bottom-tab-bar 에 누름 리스너 하나를 붙이고, PC 기기면 켜 두고 resize 리스너를 붙인다.
 *                    window.PcLayout 은 시험(local_server/scripts/test_pc_layout_ui.js)·점검용.
 * [로드 순서] js/pc-layout/pc_alert_map.js 다음(그 파일은 js/ocean-map/menu/ocean_menu.js 다음) — 순서 변경 금지
 * ============================================================================
 *
 * [지키는 것 — 상세는 js/pc-layout/README.md 「수정 시 주의」]
 *  · PC 가 아닌 기기에 0 영향: 페이지가 뜰 때 붙이는 것은 탭 줄 리스너 하나. 요소·관찰자·나머지 리스너는 처음 켤 때 만든다.
 *  · 저장 안 함: localStorage·sessionStorage·URL·history 에 쓰지 않는다.
 *  · 기존 버튼을 프로그램으로 누르지 않는다(.click() 금지) — 버튼이 스스로 저장·집계하므로 새어 나간다.
 *  · 새 단추가 부르는 것은 넷뿐: switchMainTab('weather-group') · NoticeHub._ptr.refresh() · 지도 확대·축소 · disarm.
 */
(function () {
    'use strict';

    var PC_MIN_W = 1200;        // 이보다 좁은 창에서는 켜지지 않는다(켠 뒤 줄이면 평소 화면으로 쉬었다가 넓히면 돌아온다)
    var PC_TAPS = 10;           // 「해양종합정보」 탭을 몇 번 눌러야 하나
    var PC_GAP_MS = 3000;       // 누름 사이가 이보다 길면 처음부터 다시 센다

    var _pcTaps = 0, _pcLastTap = 0;
    var _armed = false;         // 이번 실행에서 PC 화면을 쓰기로 한 상태(메모리에만) — PC 기기면 페이지가 뜰 때 켜 둔다(2026-12-14)
    var _on = false;            // 지금 body.pc-mode 가 실제로 붙어 있나 — 언제나 _on === (_armed && _canShow())
    var _built = false;

    /**
     * 이 기기를 PC(마우스를 쓰는 데스크톱 브라우저)로 볼지 판정한다. 앱·터치가 되는 기기는 PC 가 아니다.
     * 예: 데스크톱 크롬 + 마우스 → true · 휴대폰·태블릿·터치 화면 노트북 → false
     * @returns {boolean}
     * [연계] ← _canShow() / 판정은 이 파일 한 곳에만 둔다(CSS 는 @media 를 쓰지 않는다)
     */
    function _isPcDevice() {
        var cap = window.Capacitor;
        if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) return false;   // 앱
        if (navigator.maxTouchPoints > 0) return false;                                                   // 터치가 되는 기기
        if (!window.matchMedia) return false;
        if (window.matchMedia('(any-pointer: coarse)').matches) return false;                             // 손가락 입력이 하나라도 있음
        return window.matchMedia('(hover: hover) and (pointer: fine)').matches;                           // 주 입력이 마우스
    }

    /**
     * 관리자가 [전체 메뉴]를 점검으로 막아 두었나(관리자 모드 기기는 막히지 않는다 — 다른 차단과 같다).
     * 예: _blockedFeatures=['om-menu'] 인 일반 기기 → true
     * @returns {boolean}
     * [연계] ← _canShow()·_onAnyClick() / → window._blockedFeatures(index2.html applyFeatureBlocks 가 채운다)
     *          왜: PC 화면은 왼쪽 메뉴를 늘 펼쳐 둔다 — 막힌 메뉴가 그대로 눌리면 점검 차단이 샌다(독립 검토에서 재현)
     */
    function _menuBlocked() {
        if ((window._blockedFeatures || []).indexOf('om-menu') < 0) return false;
        try { if (localStorage.getItem('seagnal_admin_mode') === 'true') return false; } catch (e) { /* 저장을 못 읽으면 일반 기기로 본다 */ }
        return true;
    }

    /**
     * 지금 PC 배치를 보여 줄 수 있는가 — PC 기기 + 창 폭 1200 이상 + 통합 메뉴 화면(body.om-mode) + [전체 메뉴]가 점검 중이 아님.
     * 예: 1440 폭 데스크톱 → true · 같은 창을 1100 으로 줄이면 → false · [전체 메뉴] 점검 중 → false
     * @returns {boolean}
     * [연계] ← _onTabClick()·_apply()
     */
    function _canShow() {
        return _isPcDevice() && window.innerWidth >= PC_MIN_W && document.body.classList.contains('om-mode') && !_menuBlocked();
    }

    /**
     * PC 화면을 켠 뒤에 [전체 메뉴]가 점검으로 막히면, 다음 누름에서 평소 화면으로 물러나고 그 누름은 버린다(점검 안내를 띄운다).
     * 예: PC 화면을 보는 중 관리자가 [전체 메뉴]를 막음 → 메뉴의 스위치를 누름 → 스위치는 안 켜지고 평소 화면 + 점검 안내
     * @param {MouseEvent} e
     * [연계] ← document 'click'(capture — 처음 켤 때 _apply 가 붙인다) / → _apply()·window.showBlockedFeaturePopup(index2.html)
     */
    function _onAnyClick(e) {
        if (!_on || !_menuBlocked()) return;
        _apply();
        e.stopPropagation(); e.preventDefault();
        if (typeof window.showBlockedFeaturePopup === 'function') window.showBlockedFeaturePopup();
    }

    /** 공용 토스트로 안내한다(있을 때만). 예: _toast('모바일 화면으로 돌아왔습니다', 1800)  @param {string} msg @param {number} ms
     *  [연계] → core/index2_patch.js _showOceanToast */
    function _toast(msg, ms) {
        if (typeof window._showOceanToast === 'function') window._showOceanToast(msg, 'bottom', ms);
    }

    /**
     * 화면 크기가 바뀐 것처럼 resize 를 0ms 뒤와 400ms 뒤 두 번 보낸다 — 지도들이 칸 크기를 다시 재고,
     * 탭 높이 값(<html> 의 --main-tab-height)이 다시 맞춰진다.
     * 예: 끈 직후 _kick() → 400ms 뒤 --main-tab-height 가 실제 탭 줄 높이(67px)
     * [연계] ← _apply() / 왜 두 번인가: 한 번이면 탭 버튼의 transition(.2s) 도중에 재서 48px 로 굳는다(실측)
     */
    function _kick() {
        [0, 400].forEach(function (ms) {
            setTimeout(function () { window.dispatchEvent(new Event('resize')); }, ms);
        });
    }

    /**
     * 「켜 둠(_armed) + 보여 줄 수 있음」에 맞춰 body.pc-mode 를 붙이거나 뗀다. 바뀌지 않으면 아무것도 안 한다.
     * 예: 켜 둔 채 창을 1100 으로 줄임 → resize → pc-mode 떨어짐(_armed 는 그대로) · 다시 넓힘 → 붙음
     * [연계] ← arm()·disarm()·window 'resize'(처음 켤 때 붙인다) / → _build()·_afterTab()·_kick()·OceanMenu.close()
     */
    function _apply() {
        var want = _armed && _canShow();
        if (want === _on) return;
        _on = want;
        var side = document.getElementById('om-sidebar');
        if (want) {
            if (window.OceanMenu && typeof window.OceanMenu.close === 'function') window.OceanMenu.close();   // 열린 사이드바(덮개·뒤로가기 목록)를 먼저 정리
            if (!_built) { _build(); window.addEventListener('resize', _apply); document.addEventListener('click', _onAnyClick, true); }
            document.body.classList.add('pc-mode');
            if (side) side.setAttribute('aria-hidden', 'false');
            _afterTab();
            _showNews();
        } else {
            document.body.classList.remove('pc-mode', 'pc-news-reading');
            var nr = document.getElementById('pc-news-read'); if (nr) nr.removeAttribute('data-id');
            if (side) side.setAttribute('aria-hidden', 'true');
        }
        _kick();
    }

    /** PC 화면을 켠다. 예: arm(true) → 켜지고 안내 A  @param {boolean} toast - 안내를 띄울지  [연계] ← _onTabClick()·window.PcLayout */
    function arm(toast) {
        _armed = true;
        _apply();
        if (toast) _toast('PC 화면으로 바뀌었습니다', 2500);
    }

    /** PC 화면을 끈다. 예: disarm(true) → 원래 화면 + 안내 B  @param {boolean} toast - 안내를 띄울지  [연계] ← _onTabClick()·#pc-exit·window.PcLayout */
    function disarm(toast) {
        _armed = false;
        _apply();
        if (toast) _toast('모바일 화면으로 바뀌었습니다 · 「해양종합정보」를 10번 누르거나 새로고침하면 PC 화면으로 돌아옵니다', 3500);
    }

    /**
     * 아래 탭 줄의 누름을 센다 — 「해양종합정보」를 누름 사이 3초를 넘기지 않고 10번이면 켜고(켜져 있으면 끈다), 다른 탭이 끼면 처음부터.
     * 기존 탭 동작은 막지 않는다(preventDefault·stopPropagation 을 부르지 않는다).
     * 예: 1440 데스크톱에서 10번 → arm(true) · 휴대폰에서 10번 → 아무 일도 없음
     * @param {MouseEvent} e
     * [연계] ← #bottom-tab-bar 'click'(bubble, 페이지가 뜰 때 붙임) / → arm()·disarm()·_canShow()
     */
    function _onTabClick(e) {
        var btn = e.target && e.target.closest ? e.target.closest('.tab-btn') : null;
        if (!btn) return;
        if (btn.getAttribute('data-target') !== 'ocean-map-section') { _pcTaps = 0; return; }
        var now = Date.now();
        if (now - _pcLastTap > PC_GAP_MS) _pcTaps = 0;
        _pcLastTap = now;
        _pcTaps++;
        if (_pcTaps < PC_TAPS) return;
        _pcTaps = 0;
        if (_on) disarm(true);                 // 켜진 채로는 탭 줄이 숨어 있어 보통은 오지 않는다
        else if (!_canShow()) return;          // 휴대폰·태블릿·터치 노트북·좁은 창 — 조용히 아무 일도 없다
        else arm(true);
    }

    /** 요약 알약에 특보정보 머리의 요약 배지(「발효 n건」 등)를 그대로 베낀다.  [연계] ← _build()·MutationObserver / 원본은 forecast/alerts/render.js 가 그린다 */
    function _copyPill() {
        var src = document.querySelector('#main-accordion-header .header-status');
        if (!src) return;
        var pill = document.getElementById('pc-pill');
        // 특보를 새로 받는 동안(배지가 없고 도는 표시만 있다) — 그 자리에 스켈레톤(기록 57 — 모양은 pc_shell.css §16)
        var busy = !src.querySelector('.status-badge') && !!src.querySelector('.fa-spinner');
        var skh = '<span class="pcx-sk i" style="width:118px;height:13px" aria-hidden="true"></span><span class="pcx-sr">특보를 불러오는 중</span>';
        if (pill) { if (!busy) pill.innerHTML = src.innerHTML; else if (!pill.querySelector('.pcx-sk')) pill.innerHTML = skh; }
        var side = document.getElementById('pc-hint-alerts');   // 오른쪽 빈 칸의 「지금 특보」 — 배지만(⚙ 단추는 뺀다)
        if (side) {
            side.innerHTML = '';
            var badges = src.querySelectorAll('.status-badge');
            for (var i = 0; i < badges.length; i++) side.appendChild(badges[i].cloneNode(true));
            if (!badges.length) { if (busy) side.innerHTML = skh; else side.textContent = '발효 중인 특보 없음'; }   // 새로 받는 동안은 배지 대신 도는 표시만 있다 — 「없음」으로 보이면 안 된다
            var go = document.createElement('span'); go.className = 'pc-hint-go'; go.textContent = '특보현황 보기 →';
            side.appendChild(go);
        }
    }

    /**
     * 「특보 및 전망」 화면이 지금 보이면 전용 지도를 준비한다(처음이면 만들고, 있으면 크기·색을 다시 맞춘다).
     * 예: PC 화면에서 특보정보 탭으로 옮김 → #weather-alert-section 에 active → PcAlertMap.ensure()
     * [연계] ← _apply()·MutationObserver(#weather-alert-section 의 class) / → js/pc-layout/pc_alert_map.js ensure
     *          body[data-active-tab] 이 아니라 섹션의 class 를 보는 까닭: [해상일기도]↔[특보 및 전망] 은 그 속성이 안 바뀐다
     */
    function _afterTab() {
        if (window.PcWarn) return;   // 2차 특보정보 화면(pc_warn.js)이 있으면 1차 특보 지도를 만들지 않는다 — 새 화면이 자기 지도를 쓴다
        var sec = document.getElementById('weather-alert-section');
        if (_on && sec && sec.classList.contains('active') && window.PcAlertMap) window.PcAlertMap.ensure();
    }

    /**
     * 특보 카드를 누르면 전용 지도가 그 해역으로 간다. 카드 안 단추·연안·부이 칸을 누른 것은 건드리지 않는다.
     * 예: 「동해중부앞바다」 카드 머리를 누름 → PcAlertMap.focus('동해중부앞바다')
     * @param {MouseEvent} e
     * [연계] ← #alert-content 'click'(capture — 카드 리스너가 stopPropagation 을 한다, render.js) / → pc_alert_map.js focus
     */
    function _onAlertCardClick(e) {
        if (!_on) return;
        // PC 는 해역 목록을 늘 다 펼쳐 둔다(pc_layout.css §7) — 대분류·중분류 머리를 눌러도 접히지 않게, 그리고 접힘 집계가 새지 않게 여기서 멈춘다
        if (e.target.closest('.sea-header, .sub-region-header') && !e.target.closest('button')) { e.stopPropagation(); return; }
        var card = e.target.closest('.alert-card');
        if (!card) return;
        if (e.target.closest('button, .coastal-item, .buoy-info-area')) return;
        var prev = document.querySelectorAll('#alert-content .alert-card.pc-focused');
        for (var i = 0; i < prev.length; i++) if (prev[i] !== card) prev[i].classList.remove('pc-focused');
        card.classList.add('pc-focused');
        var z = card.getAttribute('data-zone');
        if (z && window.PcAlertMap) window.PcAlertMap.focus(z);
    }

    /**
     * 오른쪽 칸의 「해상 기상 전망」·「AI 연안 안전 브리핑」은 PC 에서 늘 펼쳐 둔다(pc_layout.css §7) — 머리·안쪽 칸 머리를 눌러도
     * 접히지 않게 멈춘다. 머리 안의 단추(⚙·📋)는 그대로 눌린다. 「해역별 기상현황」은 길어서 평소처럼 접고 편다.
     * @param {MouseEvent} e
     * [연계] ← #weather-alert-section 'click'(capture — 처음 켤 때 _build 가 붙인다)
     */
    function _onWeatherHeadClick(e) {
        if (!_on || !e.target.closest) return;
        if (e.target.closest('button, a, .feature-block-overlay')) return;
        if (e.target.closest('#marine-forecast-accordion-header, #station-briefing-accordion-header, .marine-forecast-sub-header')) e.stopPropagation();
    }

    /** ＋− 를 누르면 해양종합정보 지도를 한 단계 확대·축소한다. 예: ＋ → 줌 7 → 8  @param {MouseEvent} e  [연계] → ocean-map/map/ocean_map.js window.getOceanMap */
    function _onZoom(e) {
        var b = e.target.closest('[data-pc-zoom]');
        if (!b) return;
        var m = window.getOceanMap && window.getOceanMap();
        if (m) { var v = m.getView(); v.animate({ zoom: v.getZoom() + Number(b.getAttribute('data-pc-zoom')), duration: 200 }); }
    }

    /**
     * 처음 켤 때 한 번 — PC 화면에만 쓰는 요소(전부 id 가 pc- 로 시작)를 만들고 관찰자·리스너를 붙인다.
     * 예: _build() → .header-utility-bar 맨 앞에 #pc-pill, 맨 뒤에 #pc-exit, body 에 #pc-side-hint …
     * [연계] ← _apply() / → _copyPill()·_afterTab()·_onAlertCardClick()·_onZoom()·disarm()
     */
    function _build() {
        _built = true;
        var bar = document.querySelector('.main-header .header-utility-bar');
        var mk = function (tag, id, html) { var el = document.createElement(tag); el.id = id; if (html != null) el.innerHTML = html; return el; };

        var pill = mk('button', 'pc-pill');
        pill.type = 'button';
        pill.title = '특보현황으로 가기';
        pill.addEventListener('click', function () { if (typeof window.switchMainTab === 'function') window.switchMainTab('weather-group'); });
        var exit = mk('button', 'pc-exit', '모바일 화면으로');   // 전 이름 「원래 화면으로」 — 사용자 2026-12-08 「모바일 화면으로 라고 수정 · 모든 탭 공통」(기록 58)
        exit.type = 'button';
        exit.addEventListener('click', function () { disarm(true); });
        if (bar) { bar.insertBefore(pill, bar.firstChild); bar.appendChild(exit); }
        _copyPill();
        var status = document.querySelector('#main-accordion-header .header-status');
        if (status) new MutationObserver(_copyPill).observe(status, { childList: true, subtree: true, characterData: true });

        // 오른쪽 칸이 비어 있을 때 — 한 줄 글 대신 칸 머리 + 큰 안내 + 마우스 사용법 + 지금 특보 요약(누르면 특보정보)
        var hint = mk('div', 'pc-side-hint',
            '<div class="pc-panel-head"><i class="fa-solid fa-location-crosshairs"></i><span class="pc-hint-main">지점 정보</span><span class="pc-hint-view">상세 정보</span><span class="pc-head-label"></span></div>' +
            '<div class="pc-hint-hero"><div class="pc-hint-icon"><i class="fa-solid fa-arrow-pointer"></i></div>' +
            '<p class="pc-hint-main">지도에서 바다를 클릭하면<br>그 지점의 <b>날씨 · 파고 · 바람 · 수온</b>이<br>이 칸에 바로 나옵니다</p>' +
            '<p class="pc-hint-view">지도에서 지점·구역을 클릭하면<br>상세 정보가 이 칸에 나옵니다</p></div>' +
            '<div class="pc-hint-block"><div class="pc-hint-label">지금 특보</div><button type="button" id="pc-hint-alerts" title="특보현황으로 가기"></button></div>' +
            '<div class="pc-hint-block"><div class="pc-hint-label">마우스로 지도 다루기</div><ul class="pc-hint-keys">' +
            '<li><kbd>휠</kbd><span>확대 · 축소</span></li>' +
            '<li><kbd>드래그</kbd><span>지도 옮기기</span></li>' +
            '<li><kbd>클릭</kbd><span>그 지점 정보 보기</span></li>' +
            '<li><kbd>왼쪽 메뉴</kbd><span>스위치로 지도 위에 겹쳐 보기 · ☆ 로 즐겨찾기</span></li>' +
            '</ul></div>');
        document.body.appendChild(hint);
        var hintAlerts = document.getElementById('pc-hint-alerts');
        if (hintAlerts) hintAlerts.addEventListener('click', function () { if (typeof window.switchMainTab === 'function') window.switchMainTab('weather-group'); });
        _copyPill();

        var mapSec = document.getElementById('ocean-map-section');
        if (mapSec) {
            var zoom = mk('div', 'pc-zoom',
                '<button type="button" data-pc-zoom="1" aria-label="확대">＋</button>' +
                '<button type="button" data-pc-zoom="-1" aria-label="축소">−</button>');
            zoom.addEventListener('click', _onZoom);
            mapSec.appendChild(zoom);
        }

        var promo = document.getElementById('promo-section');
        if (promo) {
            promo.appendChild(mk('div', 'pc-read-hint',
                '<div class="pc-hint-icon"><i class="fa-regular fa-newspaper"></i></div>' +
                '<p>왼쪽 목록에서 글을 클릭하면<br>이 자리에서 크게 읽을 수 있습니다</p>'));
            var refresh = mk('button', 'pc-news-refresh', '↻ 새로 받기');
            refresh.type = 'button';
            refresh.addEventListener('click', function () { if (window.NoticeHub && window.NoticeHub._ptr) window.NoticeHub._ptr.refresh(); });
            promo.appendChild(refresh);
            promo.appendChild(mk('article', 'pc-news-read'));
            var tabsEl = document.getElementById('nhub-tabs');
            if (tabsEl) tabsEl.addEventListener('click', _onNhubTab, true);   // capture — 탭 버튼이 먼저 N 표시를 지우면 누른 자리(e.target)가 문서에서 떨어져 갈래를 못 찾았다(실측)
            var newsList = document.getElementById('news-list');
            if (newsList) new MutationObserver(_showNews).observe(newsList, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
        }

        var wsec = document.getElementById('weather-alert-section');
        if (wsec) new MutationObserver(_afterTab).observe(wsec, { attributes: true, attributeFilter: ['class'] });
        // 「해역별 특보현황」 머리는 요약 배지가 많으면 두 줄이 된다(settings.js 의 전역 규칙) — 몸통이 그 바로 아래에서 시작하게 높이를 알려 준다(pc_layout.css --pc-acc-h)
        var head = document.getElementById('main-accordion-header');
        if (head && window.ResizeObserver) new ResizeObserver(function () { if (head.offsetHeight) document.body.style.setProperty('--pc-acc-h', head.offsetHeight + 'px'); }).observe(head);
        var alerts = document.getElementById('alert-content');
        if (alerts) alerts.addEventListener('click', _onAlertCardClick, true);
        if (wsec) wsec.addEventListener('click', _onWeatherHeadClick, true);
    }

    /**
     * 뉴스·공지·어황의 갈래(오늘의 뉴스/공지사항/어황정보)를 바꾸면, 오른쪽 읽기 칸에 열려 있던 다른 갈래의 글을 닫는다.
     * 휴대폰에서는 글이 화면 전체를 덮어 갈래를 바꿀 수 없지만, PC 는 읽기 칸이 옆에 늘 있어 앞 갈래 글이 남았다(실자료 점검에서 발견).
     * 예: 공지 글을 연 채 「어황정보」를 누름 → 공지 글이 닫히고 안내 글이 보인다
     * @param {MouseEvent} e
     * [연계] ← #nhub-tabs 'click' capture(처음 켤 때 _build 가 붙인다) / → window.closePromoDetail(notice/board/promo.js)·window.closeFishcondDetail(notice/fishcond/fishcond.js)
     */
    function _onNhubTab(e) {
        if (!_on || !e.target.closest || !e.target.closest('.nhub-tab')) return;
        var pd = document.getElementById('promo-detail-modal'), fd = document.getElementById('fishcond-detail-modal');
        if (pd && !pd.classList.contains('hidden') && typeof window.closePromoDetail === 'function') window.closePromoDetail();
        if (fd && !fd.classList.contains('hidden') && typeof window.closeFishcondDetail === 'function') window.closeFishcondDetail();
    }

    /**
     * 오늘의 뉴스에서 펼친 카드를 오른쪽 읽기 칸에 크게 보여 준다(사진·제목·요약·출처). 펼친 카드가 없으면 칸을 비운다.
     * 원문은 카드를 한 번 더 누르거나 칸의 [기사 원문 보기]로 새 창에서 연다(카드의 링크 data-news-link 를 쓴다).
     * 예: 가운데 「인천 대조도 인근서 충돌…」 카드를 누름 → 오른쪽 칸에 그 기사의 사진·제목·요약
     * [연계] ← MutationObserver(#news-list — 카드를 펼치면 news.js toggle 이 .open 을 붙인다) / 원본은 notice/news/news.js card()
     */
    function _showNews() {
        var pane = document.getElementById('pc-news-read');
        if (!pane || !_on) return;   // 꺼져 있으면 아무것도 바꾸지 않는다(body class 도) — 켤 때 _apply 가 다시 부른다
        // 펼친 카드가 없으면 맨 위 기사를 미리 보여 준다 — PC 는 읽기 칸이 늘 옆에 있어 비워 두면 화면 절반이 논다.
        //   미리보기는 카드를 펼치지 않는다(펼침 = 조회수 기록 POST 이므로, 사용자가 직접 누를 때만 세어지게 그대로 둔다)
        var c = document.querySelector('#news-list .news-card.open') || document.querySelector('#news-list .news-card');
        var id = c ? c.getAttribute('data-news-id') : '';
        var curs = document.querySelectorAll('#news-list .news-card.pc-current');
        for (var i = 0; i < curs.length; i++) if (curs[i] !== c) curs[i].classList.remove('pc-current');
        if (c && !c.classList.contains('pc-current')) c.classList.add('pc-current');
        if (pane.getAttribute('data-id') === id) return;
        pane.setAttribute('data-id', id);
        pane.textContent = '';
        document.body.classList.toggle('pc-news-reading', !!c);
        if (!c) return;
        var pick = function (sel) { var el = c.querySelector(sel); return el ? el.textContent.trim() : ''; };
        var add = function (tag, cls, text) { var el = document.createElement(tag); el.className = cls; if (text != null) el.textContent = text; pane.appendChild(el); return el; };
        var img = c.querySelector('.news-thumb img');
        if (img && img.complete && img.naturalWidth) { var big = add('img', 'pc-nr-img'); big.alt = ''; big.referrerPolicy = 'no-referrer'; big.src = img.src; }
        else if (img && !img.complete) img.addEventListener('load', function () { if (pane.getAttribute('data-id') === id) { pane.removeAttribute('data-id'); _showNews(); } }, { once: true });
        add('div', 'pc-nr-meta', [pick('.news-cat'), pick('.news-reg'), pick('.news-foot .src'), pick('.news-foot .tm')].filter(Boolean).join(' · '));
        add('h2', 'pc-nr-title', pick('.news-title'));
        add('p', 'pc-nr-sum', pick('.news-sum'));
        var link = c.getAttribute('data-news-link') || '';
        if (/^https?:\/\//i.test(link)) {
            var a = add('a', 'pc-nr-open', '기사 원문 보기 ↗');
            a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer';
        }
        add('div', 'pc-nr-note', '요약은 SEA:GNAL 이 모은 것입니다. 자세한 내용은 기사 원문에서 확인하세요.');
    }

    document.addEventListener('DOMContentLoaded', function () {
        var tabs = document.getElementById('bottom-tab-bar');
        if (tabs) tabs.addEventListener('click', _onTabClick);
        // PC 로 들어오면 바로 PC 화면(사용자 2026-12-14 「바로 화면이 pc로 뜨도록 해줘」). 통합 메뉴 화면(body.om-mode)은 앱이 조금 뒤에 켜고
        // 그때 resize 를 보낸다(ocean_menu.js) — 그래서 resize 에 _apply 를 걸어 두면 준비되는 대로 붙는다. 좁은 창은 넓히면 붙는다.
        if (_isPcDevice()) { _armed = true; window.addEventListener('resize', _apply); setTimeout(_apply, 0); }
    });

    /** 시험·점검용 창구 — 화면 코드는 쓰지 않는다. [연계] ← local_server/scripts/test_pc_layout_ui.js */
    window.PcLayout = {
        isArmed: function () { return _armed; },
        isOn: function () { return _on; },
        arm: arm,
        disarm: disarm
    };
})();
