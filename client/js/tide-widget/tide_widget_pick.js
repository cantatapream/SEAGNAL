/**
 * ============================================================================
 * 파일명: client/js/tide-widget/tide_widget_pick.js
 * 역할  : 홈 화면 조석 위젯의 [＋]를 눌렀을 때 뜨는 「지도만 있는 창」. 앱의 조석 말풍선 지도를 그대로 띄우고,
 *         지점을 누르면 아래 줄에서 즐겨찾기에 넣거나 뺀다. 넣으면 위젯에 바로 나오고 창이 닫힌다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : ocean-map/map/ocean_map.js(oceanCreateKhoaLayer — 앱과 같은 바다 지도) ·
 *                    ocean-map/layers/tide_points_layer.js(TidePoints.startPick·tryHandleMapClick — 말풍선·묶음·확대) ·
 *                    tide_widget_sync.js(고른 지점의 조석표를 위젯에 저장)
 *  - 앱 본체       : android/.../tidewidget/TideWidgetPickActivity.java(window.SeagnalTideWidgetPick — picked·done)
 *  - 마크업        : client/tide_widget_pick.html (#map · #bar · #name · #act · #msg)
 *  - 서버 API      : GET /api/ocean/khoa-wms(지도 그림 — oceanCreateKhoaLayer 가 부른다)
 *  - 나를 쓰는 곳  : client/tide_widget_pick.html
 * [로드 순서] ocean_map.js · tide_points_layer.js · tide_widget_sync.js 다음
 * ============================================================================
 */
(function () {
    'use strict';

    var T = window.TidePoints, $ = function (id) { return document.getElementById(id); };
    var _pt = null, _busy = false;

    var map = new ol.Map({
        target: 'map',
        layers: [window.oceanCreateKhoaLayer('BASEMAP_RLTM3857')],
        controls: [new ol.control.Attribution({ collapsible: false })],
        view: new ol.View({ center: ol.proj.fromLonLat([127.6, 35.7]), zoom: 6.6, minZoom: 6, maxZoom: 15, enableRotation: false })
    });

    /** 아래 줄을 고른 지점에 맞게 다시 쓴다. 예: 지귀도(아직 아님) → 「지귀도 [즐겨찾기에 추가]」 */
    function _draw() {
        $('bar').classList.toggle('picked', !!_pt);
        $('name').textContent = _pt ? _pt.name : '지도에서 지점을 눌러 주세요';
        var fav = !!_pt && T.isFav(_pt.id);
        $('act').hidden = !_pt;
        $('act').disabled = _busy;
        $('act').classList.toggle('off', fav);
        $('act').textContent = _busy ? '저장하는 중' : fav ? '즐겨찾기에서 빼기' : '즐겨찾기에 추가';
    }
    function _say(t) { $('msg').textContent = t || ''; }

    // 말풍선을 누르면 TidePoints 가 바텀시트 대신 이 함수를 부른다
    window.showOceanBottomSheet = function (lat, lon, o) { if (_busy) return; _pt = o.tidePoint; _say(''); _draw(); };
    map.on('singleclick', function (e) { T.tryHandleMapClick(map, e); });

    $('act').addEventListener('click', function () {
        if (!_pt || _busy) return;
        var id = _pt.id, on = T.toggleFav(id);
        _busy = true; _say(''); _draw();
        window.TideWidgetSync.sync().then(function (ids) {
            if (on && ids.indexOf(id) < 0) throw new Error('조석표를 못 받음');
            window.SeagnalTideWidgetPick.picked(id, on);
            _busy = false; _draw();
            if (on) window.SeagnalTideWidgetPick.done(id);
        }).catch(function (e) {
            console.warn('[TideWidget] 지점 저장 실패:', e);
            if (T.isFav(id) === on) T.toggleFav(id);   // 저장이 안 됐으면 별표도 되돌린다 — 앱에는 있고 위젯에는 없는 일이 없게
            _busy = false; _draw(); _say('저장하지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.');
        });
    });

    T.startPick(map);
    _draw();
    // 앱을 새 버전으로 올린 뒤 앱을 연 적이 없어도, 이 창을 열면 전에 해 둔 즐겨찾기가 위젯에 들어간다
    window.TideWidgetSync.sync().catch(function () { /* 지점을 고를 때 다시 한다 */ });
    T.loadIndex().then(function (p) { if (!p.length) _say('조석 지점을 불러오지 못했습니다. 창을 닫고 다시 열어 주세요.'); });
})();
