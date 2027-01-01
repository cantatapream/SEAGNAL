/**
 * ============================================================================
 * 파일명: client/js/warn-widget/warn_widget_sync.js
 * 역할  : 앱에서 고른 관심해역과 「글자 크기」를 안드로이드 홈 화면의 특보 위젯에 넘긴다 — 첫 지도가 그 바다에 맞춰지고 글자가 앱과 같이 커지게.
 *         (초보자용: 위젯은 앱 화면의 설정을 스스로 알아채지 못한다. 그래서 앱을 열 때와 앱에서 나갈 때 여기서 알려 준다)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : capacitor-plugins.js(window.SeagnalPushZones.selected — 고른 바다 이름을 셈하는 한 곳)
 *                    core/app_init.js FontSizeManager(<html data-font-size> · 'fontsizechange' 신호)
 *  - 저장소        : weatherAppSettings_v1(읽기만)
 *  - 앱 본체       : android/.../warnwidget/WarnWidgetPlugin.java(Capacitor.Plugins.SeagnalWarnWidget). 웹·아이폰·옛 앱에는 없다 → 아무것도 안 한다
 *  - 서버 API      : 없음
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : index2.html (저절로 돈다)
 * [로드 순서] app_events.js 다음 — 부를 때 SeagnalPushZones 를 읽으므로 순서에 매이지 않는다
 * ============================================================================
 */
(function () {
    'use strict';

    /**
     * 고른 관심해역을 쉼표로 잇는다. 다 켜져 있거나(안 고름) 다 꺼져 있으면 '' = 전국.
     * 예: 제주도남부·서부앞바다만 켬 → '제주도남부앞바다,제주도서부앞바다' [연계] ← send
     */
    function names() {
        var user = JSON.parse(localStorage.getItem('weatherAppSettings_v1') || '{}') || {}, PZ = window.SeagnalPushZones;
        var mine = PZ.selected({ target: 'interest' }, user);
        return mine.length < PZ.selected({ target: 'all' }, user).length ? mine.join(',') : '';
    }

    /** 위젯에 넘긴다. 같은 내용이면 앱 본체가 아무것도 하지 않는다. [연계] → WarnWidgetPlugin.zones·font */
    function send() {
        var P = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.SeagnalWarnWidget;
        if (!P) return;
        P.font({ size: document.documentElement.getAttribute('data-font-size') || 'medium' }).catch(function (e) { console.warn('[WarnWidget] 글자 크기를 넘기지 못함:', e); });
        if (!window.SeagnalPushZones) return;
        try { P.zones({ names: names() }).catch(function (e) { console.warn('[WarnWidget] 관심해역을 넘기지 못함:', e); }); }
        catch (e) { console.warn('[WarnWidget] 관심해역을 읽지 못함:', e); }
    }

    window.addEventListener('load', send);
    window.addEventListener('fontsizechange', send);
    // 설정에서 바꾼 뒤 홈 화면으로 나가는 순간 — 위젯을 보기 전에 맞춰지게
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') send(); });
})();
