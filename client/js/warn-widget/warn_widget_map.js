/**
 * ============================================================================
 * 파일명: client/js/warn-widget/warn_widget_map.js
 * 역할  : 홈 화면 특보 위젯이 쓰는 지도 하나를 만든다. 앱과 같은 해안도 위에, 앱의 특보 색칠 부품이
 *         그대로 얹힌다(색·점선·빗금 규칙을 여기에 또 적지 않는다).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : warn_widget_boot.js(window.WarnWidget) · ocean-map/map/ocean_map.js(window.oceanCreateKhoaLayer)
 *  - 서버 API      : GET /api/ocean/khoa-wms (배경 지도)
 *  - 마크업        : warn_widget.html #ocean-map
 *  - 나를 쓰는 곳  : ocean_warn_*.js 가 window.getOceanMap 으로 이 지도를 찾는다 · warn_widget_run.js
 * [로드 순서] ocean_map.js 다음 · ocean_warn_zone.js 이전 — 순서 변경 금지
 * ============================================================================
 */
(function () {
    'use strict';
    var W = window.WarnWidget, box = document.getElementById('ocean-map'), pic = W.picture;
    var NATION = [122.6, 30.9, 132.2, 39.1];   // 특보 구역 전체(warn_zones.geojson)가 다 들어오는 네모(서·남·동·북)

    if (pic) {
        document.body.classList.add('ww-picture');
        box.style.width = pic.w + 'px';
        box.style.height = pic.h + 'px';
    }

    var map = W.map = new ol.Map({
        target: box,
        pixelRatio: pic ? pic.px : undefined,
        layers: [window.oceanCreateKhoaLayer('BASEMAP_RLTMCOAST3857')],
        moveTolerance: 6,
        controls: pic ? [] : [new ol.control.Attribution({ collapsible: false })],
        view: new ol.View({ center: ol.proj.fromLonLat([127.4, 35]), zoom: 6, minZoom: 5, maxZoom: 15, enableRotation: false })
    });
    window.getOceanMap = function () { return map; };

    /**
     * 정한 네모가 화면에 다 들어오게 지도를 맞춘다(화면 비율이 달라도 잘리지 않는다).
     * 예: show(null) → 전국 · show([126.5, 33.4, 300000, 320000]) → 제주 둘레
     * @param {number[]|null} v - [경도, 위도, 폭 m, 높이 m]
     * [연계] ← warn_widget_run.js (처음 · 「전국으로」)
     */
    W.show = function (v) {
        var e = ol.proj.transformExtent(NATION, 'EPSG:4326', 'EPSG:3857');
        var c = v ? ol.proj.fromLonLat([v[0], v[1]]) : ol.extent.getCenter(e);
        var w = v ? v[2] : ol.extent.getWidth(e), h = v ? v[3] : ol.extent.getHeight(e), s = map.getSize();
        map.getView().cancelAnimations();
        map.getView().setCenter(c);
        map.getView().setResolution(Math.max(w / s[0], h / s[1]));
    };
    /** 지금 보이는 화면을 고정 값으로 적는다. 예: → [126.5, 33.4, 300000, 320000] [연계] ← warn_widget_run.js 「확인」 */
    W.now = function () {
        var view = map.getView(), c = ol.proj.toLonLat(view.getCenter()), r = view.getResolution(), s = map.getSize();
        return [+c[0].toFixed(5), +c[1].toFixed(5), Math.round(r * s[0]), Math.round(r * s[1])];
    };
    W.show(W.view);
})();
