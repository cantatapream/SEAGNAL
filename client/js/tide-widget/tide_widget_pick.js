/**
 * ============================================================================
 * 파일명: client/js/tide-widget/tide_widget_pick.js
 * 역할  : 홈 화면 조석 위젯의 [＋]를 눌렀을 때 뜨는 「지도만 있는 창」. 앱의 조석 말풍선 지도를 그대로 띄우고,
 *         지점을 누르는 대로 아래에 모이고, 단추 하나로 한꺼번에 즐겨찾기에 넣거나 뺀다. 저장하면 위젯에 바로 나오고 창이 닫힌다.
 *         (사용자 2026-12-27 23:27 「조석지점을 복수선택해서 추가할 수 있으면 좋겠는데」)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : ocean-map/map/ocean_map.js(oceanCreateKhoaLayer — 앱과 같은 바다 지도) ·
 *                    ocean-map/layers/tide_points_layer.js(TidePoints.startPick·tryHandleMapClick — 말풍선·묶음·확대) ·
 *                    tide_widget_sync.js(고른 지점의 조석표를 위젯에 저장)
 *  - 앱 본체       : android/.../tidewidget/TideWidgetPickActivity.java(window.SeagnalTideWidgetPick — picked·ready·done)
 *  - 마크업        : client/tide_widget_pick.html (#map · #bar · #name · #picks · #act · #msg)
 *  - 서버 API      : GET /api/ocean/khoa-wms(지도 그림 — oceanCreateKhoaLayer 가 부른다)
 *  - 나를 쓰는 곳  : client/tide_widget_pick.html
 * [로드 순서] ocean_map.js · tide_points_layer.js · tide_widget_sync.js 다음
 * ============================================================================
 */
(function () {
    'use strict';

    var T = window.TidePoints, $ = function (id) { return document.getElementById(id); };
    var _picks = [], _busy = false;   // _picks: 이번에 누른 지점들(누른 순서). 저장 전에는 지도에만 별표를 바꿔 보인다

    // 앱 설정 「글자 크기」를 이 창의 글자와 지도 말풍선도 따라간다(위젯과 같은 배율 — TideWidgetDay.font)
    if (window.MapFont) window.MapFont.set({ small: 1.1, large: 1.4 }[window.SeagnalTideWidgetPick.font()] || 1.25);

    var map = new ol.Map({
        target: 'map',
        layers: [window.oceanCreateKhoaLayer('BASEMAP_RLTM3857')],
        controls: [new ol.control.Attribution({ collapsible: false })],
        view: new ol.View({ center: ol.proj.fromLonLat([127.6, 35.7]), zoom: 6.6, minZoom: 6, maxZoom: 15, enableRotation: false })
    });

    // 지도 그림 서버가 가끔 끊겨 조각이 빈 채로 남는다 — 못 받은 조각은 잠시 뒤 두 번까지 다시 받는다
    map.getLayers().item(0).getSource().on('tileloaderror', function (e) {
        var t = e.tile;
        t._again = (t._again || 0) + 1;
        if (t._again <= 2) setTimeout(function () { t.load(); }, 1500 * t._again);
    });

    /** 아래 줄을 고른 지점들에 맞게 다시 쓴다. 예: 지귀도·모슬포를 새로 고름 → 「지귀도 ✕」「모슬포 ✕」 [2곳 추가] */
    function _draw() {
        var add = _picks.filter(function (p) { return T.isFav(p.id); }).length, off = _picks.length - add;
        $('name').textContent = _picks.length ? '더 고를 수 있습니다. 이름을 누르면 취소됩니다' : '지도에서 지점을 눌러 주세요. 여러 곳을 골라 한 번에 추가할 수 있습니다';
        $('picks').textContent = '';
        _picks.forEach(function (p) {
            var b = document.createElement('button'), on = T.isFav(p.id);
            b.type = 'button'; b.disabled = _busy; b.className = on ? '' : 'off';
            b.textContent = p.name + (on ? '' : ' 빼기') + ' ✕';
            b.setAttribute('aria-label', p.name + (on ? ' 추가' : ' 빼기') + ' 취소');
            b.addEventListener('click', function () { _toggle(p); });
            $('picks').appendChild(b);
        });
        $('act').hidden = !_picks.length;
        $('act').disabled = _busy;
        if (_busy) $('act').innerHTML = '<i class="fa-solid fa-spinner fa-spin sg-sm"></i>저장하는 중';
        else $('act').textContent = [add ? add + '곳 추가' : '', off ? off + '곳 빼기' : ''].filter(Boolean).join(' · ');
    }
    function _say(t) { $('msg').textContent = t || ''; }

    /** 지점을 고르거나, 이미 고른 것이면 취소한다. 즐겨찾기인 지점을 고르면 「빼기」가 된다. @param {object} p 지점 */
    function _toggle(p) {
        if (_busy) return;
        var n = _picks.length;
        _picks = _picks.filter(function (q) { return q.id !== p.id; });
        if (_picks.length === n) _picks.push(p);
        T.toggleFav(p.id, true);
        _say(''); _draw();
        $('picks').scrollTop = $('picks').scrollHeight;
    }

    // 말풍선을 누르면 TidePoints 가 바텀시트 대신 이 함수를 부른다
    window.showOceanBottomSheet = function (lat, lon, o) { _toggle(o.tidePoint); };
    map.on('singleclick', function (e) { T.tryHandleMapClick(map, e); });

    $('act').addEventListener('click', function () {
        if (!_picks.length || _busy) return;
        var show = _picks.filter(function (p) { return T.isFav(p.id); })[0];   // 새로 넣은 첫 지점을 위젯에 띄운다
        _busy = true; _say(''); _draw();
        // 지도에만 바꿔 둔 별표를 되돌린 뒤 진짜로 바꾼다(기기 저장소에 남긴다)
        _picks.forEach(function (p) { T.toggleFav(p.id, true); T.toggleFav(p.id); });
        window.TideWidgetSync.sync().then(function (ids) {
            return _picks.filter(function (p) { return T.isFav(p.id) && ids.indexOf(p.id) < 0; });   // 조석표를 못 받은 곳
        }, function (e) {
            console.warn('[TideWidget] 지점 저장 실패:', e);
            return _picks;
        }).then(function (failed) {
            _picks.forEach(function (p) { if (failed.indexOf(p) < 0) window.SeagnalTideWidgetPick.picked(p.id, T.isFav(p.id)); });
            // 저장이 안 된 곳은 별표를 되돌리고(앱에는 있고 위젯에는 없는 일이 없게) 고른 상태로 남겨 다시 누를 수 있게 한다
            failed.forEach(function (p) { T.toggleFav(p.id); T.toggleFav(p.id, true); });
            _picks = failed; _busy = false; _draw();
            if (!failed.length) return window.SeagnalTideWidgetPick.done(show ? show.id : 0);
            _say('저장하지 못한 곳이 있습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.');
        });
    });

    T.startPick(map);
    _draw();
    // 앱을 새 버전으로 올린 뒤 앱을 연 적이 없어도, 이 창을 열면 전에 해 둔 즐겨찾기가 위젯에 들어간다
    window.TideWidgetSync.sync().catch(function () { /* 지점을 고를 때 다시 한다 */ });
    var index = T.loadIndex().then(function (p) { if (!p.length) _say('조석 지점을 불러오지 못했습니다. 창을 닫고 다시 열어 주세요.'); });
    // 지점과 지도 그림이 다 나오면 앱 본체가 물결 고리를 거둔다(사용자 2026-12-28 18:20)
    Promise.all([index, new Promise(function (r) { map.once('rendercomplete', r); })]).then(function () { window.SeagnalTideWidgetPick.ready(); });
})();
