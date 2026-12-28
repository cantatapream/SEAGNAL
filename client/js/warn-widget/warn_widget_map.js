/**
 * ============================================================================
 * 파일명: client/js/warn-widget/warn_widget_map.js
 * 역할  : 홈 화면 특보 위젯이 쓰는 지도 하나를 만든다. 앱의 「기본맵」 위에, 앱의 특보 색칠 부품이
 *         그대로 얹힌다(색·점선·빗금 규칙을 여기에 또 적지 않는다).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : warn_widget_boot.js(window.WarnWidget) · ocean-map/map/ocean_map.js(window.oceanCreateKhoaLayer) · shared/ui/map_font.js(window.MapFont)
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

    window.MapFont.set(W.font);   // 구역 이름표·팝업·이 창의 글자가 모두 이 배율을 쓴다
    if (pic) {
        document.body.classList.add('ww-picture');
        box.style.width = pic.w + 'px';
        box.style.height = pic.h + 'px';
    }

    // 앱 특보 현황의 「기본맵」 — 사용자 2026-12-28 「위젯에서 사용되는 지도의 배경은 우리 앱 특보 현황에 반영되어 있는 배경 지도 중에 기본 맵」(그전에는 해안도)
    var base = window.oceanCreateKhoaLayer('BASEMAP_RLTM3857');
    /**
     * 한 번 받은 배경 조각은 휴대폰에 두고 계속 쓴다 — 사용자 2026-12-28 「그 사용자가 변경하지 않는 이상 그 지도 데이터를 계속 썼으면 좋겠는데」.
     * 해양조사원은 지도가 바뀌었다는 표시를 주지 않는다(서버 routes/ocean1.js) → 바뀌면 MAP_VERSION 을 1 올린다. 모든 위젯이 한 번 새로 받는다.
     * 앱의 서비스워커(sw.js)가 배포 때 모르는 Cache 를 지우므로 Cache 가 아니라 IndexedDB 에 둔다. 저장소를 못 쓰면 종전처럼 받기만 한다.
     */
    var MAP_VERSION = 1, db = new Promise(function (yes) {
        try {
            var r = indexedDB.open('seagnal_widget_map', MAP_VERSION);
            r.onupgradeneeded = function () {
                if (r.result.objectStoreNames.contains('tiles')) r.result.deleteObjectStore('tiles');
                r.result.createObjectStore('tiles');
            };
            r.onsuccess = function () { yes(r.result); };
            r.onerror = r.onblocked = function () { yes(null); };
        } catch (e) { yes(null); }
    });
    var store = function (d, mode) { return d.transaction('tiles', mode).objectStore('tiles'); };
    /** 저장해 둔 조각. 예: kept('/api/ocean/khoa-wms?…') → Blob · 없으면 undefined */
    function kept(url) {
        return db.then(function (d) {
            return d && new Promise(function (yes) {
                var r = store(d, 'readonly').get(url);
                r.onsuccess = function () { yes(r.result); };
                r.onerror = function () { yes(); };
            });
        }).catch(function () {});
    }
    /** 위젯 그림에 쓴 조각만 남긴다(지도 창에서 둘러본 곳까지 쌓지 않게). 위치를 여러 번 바꿔 300장(약 10MB)을 넘으면 비우고 다시 모은다. */
    W.keeping = [];   // 저장이 끝나기 전에 그림을 넘기면 안드로이드가 이 화면을 없애 저장이 끊긴다 → warn_widget_run.js picture 가 기다린다
    function keep(url, blob) {
        if (pic) W.keeping.push(db.then(function (d) {
            return d && new Promise(function (yes) {
                var s = store(d, 'readwrite'), n = s.count();
                n.onsuccess = function () { if (n.result >= 300) s.clear(); s.put(blob, url); };
                s.transaction.oncomplete = s.transaction.onabort = yes;   // 자리가 없어 못 넣어도(onabort) 그림은 그대로 낸다
            });
        }).catch(function () {}));
    }
    base.getSource().setTileLoadFunction(function (tile, url) {
        var img = tile.getImage();
        kept(url).then(function (old) {
            return old || fetch(url).then(function (r) {
                if (!r.ok) throw new Error('배경 지도 HTTP ' + r.status);
                return r.blob();
            });
        }).then(function (blob) {
            var u = URL.createObjectURL(blob);
            img.addEventListener('load', function () { URL.revokeObjectURL(u); keep(url, blob); }, { once: true });   // 그림으로 열린 것만 남긴다
            img.addEventListener('error', function () { URL.revokeObjectURL(u); }, { once: true });
            img.src = u;
        }).catch(function () { tile.setState(3); });   // 3 = 받기 실패(ol.TileState.ERROR). 그 칸만 비고 지도는 그려진다 — 종전과 같다
    });

    var map = W.map = new ol.Map({
        target: box,
        pixelRatio: pic ? pic.px : undefined,
        layers: [base],
        moveTolerance: 6,
        controls: pic ? [] : [new ol.control.Attribution({ collapsible: false })],
        view: new ol.View({ center: ol.proj.fromLonLat([127.4, 35]), zoom: 6, minZoom: 5, maxZoom: 15, enableRotation: false })
    });
    window.getOceanMap = function () { return map; };

    /**
     * 정한 네모가 화면에 다 들어오게 지도를 맞춘다(화면 비율이 달라도 잘리지 않는다).
     * 예: show(null) → 전국 · show([126.5, 33.4, 300000, 320000]) → 제주 둘레
     * @param {number[]|null} v - [경도, 위도, 폭 m, 높이 m]
     * [연계] ← warn_widget_run.js (처음 · 「전국」 · 「관심해역」)
     */
    W.show = function (v) {
        var e = ol.proj.transformExtent(NATION, 'EPSG:4326', 'EPSG:3857');
        var c = v ? ol.proj.fromLonLat([v[0], v[1]]) : ol.extent.getCenter(e);
        var w = v ? v[2] : ol.extent.getWidth(e), h = v ? v[3] : ol.extent.getHeight(e), s = map.getSize();
        map.getView().cancelAnimations();
        map.getView().setCenter(c);
        map.getView().setResolution(Math.max(w / s[0], h / s[1]));
    };
    /** 지금 보이는 화면을 고정 값으로 적는다. 예: → [126.5, 33.4, 300000, 320000] [연계] ← warn_widget_run.js 「저장」 */
    W.now = function () {
        var view = map.getView(), c = ol.proj.toLonLat(view.getCenter()), r = view.getResolution(), s = map.getSize();
        return [+c[0].toFixed(5), +c[1].toFixed(5), Math.round(r * s[0]), Math.round(r * s[1])];
    };
    /**
     * 관심해역이 모두 들어오는 가장 작은 네모 — 그대로 W.show 에 주면 가장 크게 확대된 화면이 된다.
     * 예: 제주 앞바다 네 곳 → 제주 둘레 [126.5, 33.4, …] · 관심해역이 없거나 지도에 없는 이름뿐이면 null(전국)
     * @returns {number[]|null} [경도, 위도, 폭 m, 높이 m] [연계] ← warn_widget_run.js(구역 모양을 받은 뒤 · 「관심해역」) / → ocean_warn_zone.js
     */
    W.interest = function () {
        var Z = window.OceanWarnZone, e = ol.extent.createEmpty();
        Z.getMainSource().getFeatures().forEach(function (f) {
            if (W.zones.indexOf(Z.getMainZoneName(f)) >= 0) ol.extent.extend(e, f.getGeometry().getExtent());
        });
        if (ol.extent.isEmpty(e)) return null;
        var c = ol.proj.toLonLat(ol.extent.getCenter(e));
        return [c[0], c[1], ol.extent.getWidth(e) * 1.04, ol.extent.getHeight(e) * 1.04];   // 테두리 선이 가장자리에서 잘리지 않을 만큼만 여유
    };
    W.show(W.view);
})();
