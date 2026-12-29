/**
 * ============================================================================
 * 파일명: client/js/ocean-map/layers/fav_weather.js
 * 역할  : 즐겨찾기한 위치(★) 위에 파고·풍향·풍속 예보를 이름과 함께 반투명 말풍선으로 보여 준다.
 *         (초보자용: 앱을 켤 때 24시간치를 미리 받아 휴대폰에 저장해 두고, 지도가 뜨는 순간 저장된 값으로 바로 그린다.)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 서버 API      : GET /api/ocean/fav-forecast (routes/ocean4.js) — 바텀시트 파고와 같은 해구 예보값
 *  - 나를 쓰는 곳  : cctv/ocean_cctv.js(_favLocStyle 이 말풍선 스타일을 받아 ★ 와 함께 그린다 · 즐겨찾기가 바뀌면 refresh) ·
 *                    menu/ocean_menu.js(「즐겨찾기 파고·바람」 켜고 끄는 줄) ·
 *                    bottom-sheet/ocean_bottom_sheet5.js(m/s ↔ kts 를 바꾸면 redraw · 창이 예보를 받을 때 syncWithSheet) ·
 *                    observation/ocean_buoy.js(boxes 로 자리를 받아 겹치는 부이 파고를 숨긴다 · 바뀌면 'favweatherchange')
 *  - 내가 쓰는 것  : window.oceanFav.locationGetAll(즐겨찾기 목록) · window.MapFont.scale(설정 「글자 크기」) ·
 *                    window.OceanSheet.state.useKts(바람 단위)
 *  - 시험          : local_server/scripts/test_fav_weather.js
 * [로드 순서] shared/ui/map_font.js 다음 · cctv/ocean_cctv.js 앞
 * ============================================================================
 * [사용자 확정 2026-12-29]
 *   「지도에 즐겨찾기한 포인트 인근에 파고 풍향풍속이 지도를 켰을때부터 미리 표출되도록」 ·
 *   「배경을 반투명하게 해서 덜 가리도록 … 알약이 크지 않았으면 … 글자크기 설정에 따라 알약크기와 텍스트가 변화되도록」 ·
 *   시안 2-6(이름 넣은 말풍선) + 오른쪽 위 「9시 예보」
 */
(function () {
    'use strict';

    var LS_DATA = 'seagnal_fav_weather_v1';      // { at: 받은 시각, pts: { '위도,경도': [{t,wh,ws,wd}…] } }
    var LS_ON = 'seagnal_fav_weather_on_v1';     // 'false' 면 끔. 없으면 켬(처음 = 켬)
    var NEAR_MS = 6 * 3600 * 1000;               // 이보다 먼 시각의 예보는 쓰지 않는다 — 바텀시트(/api/ocean/wave)와 같은 한도
    var REFRESH_MS = 30 * 60 * 1000;             // 다시 받는 간격 — 서버도 30분마다 예보를 확인한다
    var FONT = '"Pretendard","Noto Sans KR","Malgun Gothic",sans-serif';
    var DPR = 3;                                 // 선명하게 그리려고 3배로 그려 줄여 쓴다

    var _data = _loadData();
    var _loading = false;
    var _layer = null;       // ★ 레이어(ocean_cctv.js 가 attach 로 알려 준다)
    var _cache = {};         // 말풍선 그림 { 글자·크기 열쇠: {w,h,ay,style} }
    var _drawnTimes = '';    // 마지막에 본 「곳마다 고른 예보 시각」 — 바뀌면 다시 그린다
    var _measure = null;

    // ========================================================================
    // 1. 받기 · 저장
    // ========================================================================

    function _loadData() {
        try { var d = JSON.parse(localStorage.getItem(LS_DATA)); if (d && d.pts) return d; } catch (e) { /* 깨진 저장값 — 새로 받는다 */ }
        return { at: 0, pts: {} };
    }
    function _lonOf(it) { return parseFloat(it.lon != null ? it.lon : it.lng); }
    function _key(lat, lon) { return lat.toFixed(5) + ',' + lon.toFixed(5); }
    /** 위치 즐겨찾기 목록. 예: [{id, name, lat, lon}] */
    function _favs() {
        var fav = window.oceanFav, list = fav && fav.locationGetAll ? fav.locationGetAll() : [];
        return list.map(function (it) { return { id: it.id, name: it.name || '', lat: parseFloat(it.lat), lon: _lonOf(it) }; })
            .filter(function (p) { return !isNaN(p.lat) && !isNaN(p.lon); });
    }

    /**
     * 즐겨찾기 전체의 24시간치 예보를 한 번에 받아 저장하고 다시 그린다.
     * 받은 지 30분이 안 됐고 빠진 곳도 없으면 아무것도 안 한다. 못 받으면 저장된 값을 그대로 쓴다.
     * 예: 즐겨찾기 3곳 → GET /api/ocean/fav-forecast?pts=37.5,130.9;33.2,126.5;34.7,127.7 한 번
     * @param {boolean} [force] - 30분이 안 됐어도 받는다(syncWithSheet) @returns {void}
     * [연계] ← 앱 시작·복귀·1분 시계(아래) · ocean_cctv.js _rerenderFavLocFeatures(즐겨찾기 추가) · ocean_menu.js(켤 때)
     */
    function refresh(force) {
        if (_loading || !isOn()) return;
        var favs = _favs();
        if (!favs.length) return;
        var missing = favs.some(function (p) { return !_data.pts[_key(p.lat, p.lon)]; });
        var age = Date.now() - _data.at;
        if (!force && !missing && age >= 0 && age < REFRESH_MS) return;
        _loading = true;
        fetch('/api/ocean/fav-forecast?pts=' + favs.map(function (p) { return _key(p.lat, p.lon); }).join(';'))
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (j) {
                if (!j || !j.success || !Array.isArray(j.points)) return false;
                var pts = {};
                favs.forEach(function (p, i) { pts[_key(p.lat, p.lon)] = j.points[i] || []; });
                _data = { at: Date.now(), pts: pts };
                try { localStorage.setItem(LS_DATA, JSON.stringify(_data)); } catch (e) { /* 저장이 막혀도 이번 실행에는 쓴다 */ }
                redraw();
                return true;
            })
            .catch(function () { return false; /* 못 받음 — 저장된 값으로 계속 그린다. 1분 시계가 다시 해 본다 */ })
            .then(function (ok) {
                _loading = false;
                // 받는 사이 즐겨찾기가 늘었으면 그 곳까지 다시 받는다
                if (ok) refresh();
            });
    }

    /**
     * 즐겨찾기한 곳의 창(바텀시트)이 예보를 새로 받을 때 말풍선도 같이 새로 받는다 — 창과 지도의 값이 어긋나지 않게.
     * 사용자 2026-12-29 「팝업을 눌렀을 때 … 가장 최근의 정보를 받아오게 되잖아. 그러면 기존에 옛날 거를 표출하던 정보도 새롭게 바뀌어야」
     * 예: 10분 전에 받은 말풍선이 1.6m 인데 그 사이 예보가 2.1m 로 바뀜 → 창을 열면 말풍선도 2.1m
     * @param {number} lat @param {number} lon - 창이 열린 자리. 즐겨찾기가 아니면 아무것도 안 한다
     * [연계] ← ocean_bottom_sheet5.js OS.loadAllForDate(파고·바람을 받는 자리)
     */
    function syncWithSheet(lat, lon) {
        if (window.oceanFav && window.oceanFav.locationFindNear(lat, lon)) refresh(true);
    }

    /**
     * 그 자리의 예보 중 지금과 가장 가까운 시각의 것. 없으면 null(★ 와 이름만 보인다).
     * 바텀시트(/api/ocean/wave)와 같은 규칙이다 — 수집이 한 시각을 놓쳐 비어 있으면(2026-12-29 12시·21시가 빠진 것을 봄) 그 옆 시각을 쓴다.
     * 예: 10:20 에 → 09시 값, 10:40 에 → 12시 값, 12시가 비어 있으면 → 15시 값 / 저장된 24시간치가 다 지났으면 → null
     * @param {number} lat @param {number} lon @returns {?{t:number, wh:?number, ws:?number, wd:?number}}
     */
    function _now(lat, lon) {
        var now = Date.now(), it = null;
        (_data.pts[_key(lat, lon)] || []).forEach(function (x) { if (!it || Math.abs(x.t - now) < Math.abs(it.t - now)) it = x; });
        return it && Math.abs(it.t - now) <= NEAR_MS && (it.wh != null || it.ws != null) ? it : null;
    }

    // ========================================================================
    // 2. 말풍선 그리기 — 크기는 전부 K(설정 「글자 크기」 배율)를 곱한다
    // ========================================================================

    function _tw(text, font) {
        if (!_measure) _measure = document.createElement('canvas').getContext('2d');
        _measure.font = font;
        return _measure.measureText(text).width;
    }
    /**
     * 말풍선 한 장을 만든다(같은 내용이면 만들어 둔 것을 쓴다).
     * 예: _card('울릉도', {t:…09시, wh:1.6, ws:7.4, wd:270}) → 「울릉도      9시 예보 / 1.6m ➤ 7.4m/s」
     * @param {string} name @param {{t:number,wh:?number,ws:?number,wd:?number}} v
     * @returns {{w:number, h:number, ay:number, style:ol.style.Style}} w·h: 상자 크기(꼬리 빼고, 화면점), ay: 말풍선 위 끝에서 ★ 가운데까지
     */
    function _card(name, v) {
        var K = window.MapFont ? window.MapFont.scale() : 1;
        var kts = !!(window.OceanSheet && window.OceanSheet.state && window.OceanSheet.state.useKts);
        var wh = v.wh == null ? '-' : v.wh.toFixed(1);
        var ws = v.ws == null ? '-' : (kts ? v.ws * 1.944 : v.ws).toFixed(1);   // 바텀시트와 같은 환산값
        var unit = kts ? 'kts' : 'm/s', hour = (new Date(v.t).getUTCHours() + 9) % 24 + '시 예보';
        var key = [name, wh, ws, unit, v.wd, hour, K].join('|');
        if (_cache[key]) return _cache[key];

        var fNum = 'bold ' + 11.5 * K + 'px ' + FONT, fUnit = '500 ' + 8.5 * K + 'px ' + FONT;
        var fName = 'bold ' + 11 * K + 'px ' + FONT, fHour = '500 ' + 9 * K + 'px ' + FONT;
        var pad = 7 * K, wWave = _tw(wh, fNum) + _tw('m', fUnit), wWind = _tw(ws, fNum) + _tw(unit, fUnit);
        var row = wWave + 16.5 * K + wWind;
        var W = pad * 2 + Math.max(row, _tw(name, fName) + 7 * K + _tw(hour, fHour)), H = 31 * K, tail = 5 * K, m = 3;

        var c = document.createElement('canvas');
        c.width = Math.ceil((W + m * 2) * DPR); c.height = Math.ceil((H + tail + m * 2) * DPR);
        var x = c.getContext('2d');
        x.scale(DPR, DPR); x.translate(m, m); x.textBaseline = 'middle'; x.lineJoin = 'round';
        // 둥근 상자 + 아래 꼬리
        var r = 8 * K;
        x.beginPath(); x.moveTo(r, 0);
        x.arcTo(W, 0, W, H, r); x.arcTo(W, H, 0, H, r);
        x.lineTo(W / 2 + tail, H); x.lineTo(W / 2, H + tail); x.lineTo(W / 2 - tail, H);
        x.arcTo(0, H, 0, 0, r); x.arcTo(0, 0, W, 0, r); x.closePath();
        x.fillStyle = 'rgba(20,32,58,.55)'; x.fill();
        // 글자 — 밝은 땅 위에서도 읽히게 얇은 어두운 테두리를 두른다
        x.strokeStyle = 'rgba(8,18,38,.7)';
        var put = function (t, px, py, font, color) { x.font = font; x.lineWidth = 2; x.strokeText(t, px, py); x.fillStyle = color; x.fillText(t, px, py); };
        put(name, pad, 9 * K, fName, '#fde68a');
        put(hour, W - pad - _tw(hour, fHour), 9.4 * K, fHour, '#dbe6f5');
        var L = (W - row) / 2, y = 22.5 * K;
        put(wh, L, y, fNum, '#8fdcff'); put('m', L + _tw(wh, fNum), y + 0.8 * K, fUnit, '#8fdcff');
        L += wWave + 6 * K;
        if (v.wd != null) {
            // 화살표는 바람이 불어 가는 쪽(풍향 + 180도) — 지도의 풍향 화살표와 같은 방식
            var s = 4.8 * K;
            x.save(); x.translate(L + 4 * K, y); x.rotate((v.wd + 180) * Math.PI / 180);
            x.beginPath(); x.moveTo(0, -s); x.lineTo(s * .72, s * .8); x.lineTo(0, s * .38); x.lineTo(-s * .72, s * .8); x.closePath();
            x.lineWidth = 1.5; x.stroke(); x.fillStyle = '#fff'; x.fill(); x.restore();
        }
        L += 10.5 * K;
        put(ws, L, y, fNum, '#fff'); put(unit, L + _tw(ws, fNum), y + 0.8 * K, fUnit, '#fff');

        var ay = H + tail + 11 * K;   // zIndex 1: 겹쳐서 이름만 남은 이웃 글자가 말풍선 글자를 덮지 않게 위에 그린다
        return (_cache[key] = {
            w: W, h: H, ay: ay,
            style: new ol.style.Style({ zIndex: 1, image: new ol.style.Icon({
                img: c, scale: 1 / DPR, anchor: [(W / 2 + m) * DPR, (ay + m) * DPR], anchorXUnits: 'pixels', anchorYUnits: 'pixels'
            }) })
        });
    }

    /**
     * 그 즐겨찾기의 말풍선 스타일. 그릴 것이 없으면 null → 부르는 쪽이 지금처럼 ★ 와 이름만 그린다.
     * null 인 때: 꺼 둠 · 값 없음 · 해양안전 화면([보기] 중에는 해양기상정보를 숨긴다) · 멀리서 봐서 앞 순서 말풍선과 겹침
     * 예: 울릉도·독도가 가까이 붙어 보이면 먼저 즐겨찾기한 곳만 말풍선, 나머지는 ★ 와 이름
     * @param {string} id - 즐겨찾기 id @param {number} res - 화면점 하나의 지도 길이 @returns {?ol.style.Style}
     * [연계] ← ocean_cctv.js _favLocStyle
     */
    function styleFor(id, res) { var c = _shown(id, res); return c && c.style; }
    /** 위 규칙으로 보이는 말풍선 한 장(_card 결과) 또는 null. [연계] ← styleFor · boxes */
    function _shown(id, res) {
        if (!isOn() || _inSafety()) return null;
        var kept = [], favs = _favs();
        for (var i = 0; i < favs.length; i++) {
            var p = favs[i], v = _now(p.lat, p.lon);
            if (!v) { if (p.id === id) return null; continue; }
            var card = _card(p.name, v), at = ol.proj.fromLonLat([p.lon, p.lat]);
            var x0 = at[0] / res - card.w / 2, y0 = -at[1] / res - card.ay;
            var hit = kept.some(function (k) { return x0 < k.x1 && k.x0 < x0 + card.w && y0 < k.y1 && k.y0 < y0 + card.h; });
            if (p.id === id) return hit ? null : card;
            if (!hit) kept.push({ x0: x0, y0: y0, x1: x0 + card.w, y1: y0 + card.h });
        }
        return null;
    }

    /**
     * 즐겨찾기가 지도에서 차지하는 네모들(★ · 말풍선 또는 이름). 부이 아래 파고가 겹치면 숨으려고 쓴다.
     * 예: boxes(500) → [{x0,y0,x1,y1}, …] (화면점. 지도 좌표를 축척으로 나눈 값이고 아래로 갈수록 y 가 크다)
     * @param {number} res - 화면점 하나의 지도 길이 @returns {Array<{x0:number,y0:number,x1:number,y1:number}>}
     * [연계] ← observation/ocean_buoy.js _layoutWaves
     */
    function boxes(res) {
        var K = window.MapFont ? window.MapFont.scale() : 1, out = [];
        _favs().forEach(function (p) {
            var at = ol.proj.fromLonLat([p.lon, p.lat]), x = at[0] / res, y = -at[1] / res, card = _shown(p.id, res);
            out.push({ x0: x - 12 * K, y0: y - 11 * K, x1: x + 12 * K, y1: y + 14 * K });
            if (card) { out.push({ x0: x - card.w / 2, y0: y - card.ay, x1: x + card.w / 2, y1: y }); return; }
            var w = _tw(p.name, 'bold ' + 12 * K + 'px ' + FONT) / 2 + 2;
            out.push({ x0: x - w, y0: y - 27 * K, x1: x + w, y1: y - 9 * K });
        });
        return out;
    }

    /** ★ 레이어를 다시 그리게 한다. [연계] ← 값·단위·켜짐·화면이 바뀔 때 */
    function redraw() { if (_layer) _layer.changed(); }
    /** ★ 레이어를 알려 준다. [연계] ← ocean_cctv.js _ensureFavLocLayer */
    function attach(layer) {
        _layer = layer;
        // 즐겨찾기를 담거나 빼거나 말풍선이 바뀌면 알린다 — 부이 아래 파고가 겹침을 다시 본다(observation/ocean_buoy.js)
        layer.on('change', function () { window.dispatchEvent(new Event('favweatherchange')); });
    }

    // ========================================================================
    // 3. 켜고 끄기 · 때맞춰 새로 받기
    // ========================================================================

    function isOn() { try { return localStorage.getItem(LS_ON) !== 'false'; } catch (e) { return true; } }
    /** 켜고 끈다(휴대폰에 저장). 예: setOn(false) → ★ 와 이름만 [연계] ← ocean_menu.js 「즐겨찾기 파고·바람」 */
    function setOn(on) {
        try { localStorage.setItem(LS_ON, String(!!on)); } catch (e) { /* 저장이 막히면 바꿀 수 없다 — 처음 값(켬) 그대로 */ }
        redraw(); refresh();
    }
    function _inSafety() { return document.body.classList.contains('ls-safety'); }

    /** 1분마다·앱에 돌아올 때: 가장 가까운 예보 시각이 바뀌었으면 다시 그리고, 받은 지 30분이 넘었으면 새로 받는다. */
    function _tick() {
        if (document.visibilityState === 'hidden') return;
        var times = _favs().map(function (p) { var v = _now(p.lat, p.lon); return v ? v.t : ''; }).join();
        if (times !== _drawnTimes) { _drawnTimes = times; redraw(); }
        refresh();
    }

    window.FavWeather = { refresh: refresh, syncWithSheet: syncWithSheet, redraw: redraw, attach: attach, styleFor: styleFor, boxes: boxes, isOn: isOn, setOn: setOn };

    // 가벼운 요청 하나(몇 KB)라 첫 화면이 뜬 직후 받는다 — 저장된 값이 있으면 이것을 기다리지 않고 그려진다.
    window.addEventListener('load', function () {
        setTimeout(function () { refresh(); }, 1000);
        setInterval(_tick, 60 * 1000);
        // 해양안전 [보기] 화면을 드나들면 말풍선을 숨기고 되살린다(life_safety.js 가 body.ls-safety 를 붙이고 뗀다)
        var was = _inSafety();
        new MutationObserver(function () { var now = _inSafety(); if (now !== was) { was = now; redraw(); } })
            .observe(document.body, { attributes: true, attributeFilter: ['class'] });
    });
    document.addEventListener('visibilitychange', _tick);
    // 설정 「글자 크기」가 바뀌면 바로 다시 그린다(ocean_cctv.js 의 같은 신호는 CCTV 를 한 번 켠 뒤에만 걸려 있어 ★ 가 바로 안 바뀌었다)
    window.addEventListener('fontsizechange', redraw);
    // 글꼴이 늦게 도착하면 폭이 달라진다 — 도착한 뒤 새로 그린다
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { _cache = {}; redraw(); });
})();
