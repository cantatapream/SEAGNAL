/**
 * ============================================================================
 * 파일명: client/js/warn-widget/warn_widget_zone.js
 * 역할  : 홈 화면 특보 위젯에서 고른 바다의 「기상예보」(기상청 단기·중기예보) 또는 「윈디」 팝업을 띄운다.
 *         팝업은 앱의 것 그대로다. 팝업이 닫히면 창도 닫으라고 알린다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : core/config.js(WINDY_URL_MAPPING) · forecast/outlook/forecast.js(showSeaForecastTable) ·
 *                    forecast/outlook/windy.js(showWindyPopup) · shared/utils/utils.js(trackUsage)
 *  - 서버 API      : 없음(예보는 forecast.js 가 받는다)
 *  - 마크업        : client/warn_widget_zone.html?show=forecast|windy&zone=부산앞바다
 *  - 나를 쓰는 곳  : 안드로이드 warnwidget/WarnWidgetZoneActivity — seagnal-widget://close 로 옮겨 가면 창을 닫는다
 * [로드 순서] 마지막 — 순서 변경 금지
 * ============================================================================
 */
(function () {
    'use strict';
    var q = new URLSearchParams(location.search), zone = q.get('zone'), windy = q.get('show') === 'windy';
    var close = function () { location.href = 'seagnal-widget://close'; };
    // 주소에 적힌 글이 팝업 제목에 그대로 들어간다 → 앱이 아는 구역 이름만 받는다
    if (!Object.prototype.hasOwnProperty.call(WINDY_URL_MAPPING, zone)) return close();
    window.trackUsage(windy ? 'widget.warn_windy' : 'widget.warn_forecast');
    if (windy) window.showWindyPopup(zone); else window.showSeaForecastTable(zone);
    new MutationObserver(function () {
        if (!document.querySelector('#windy-modal, #sea-forecast-modal')) close();
    }).observe(document.body, { childList: true });
})();
