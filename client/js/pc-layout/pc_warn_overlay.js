/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_warn_overlay.js
 * 역할  : PC 화면 「특보현황」 지도의 「겹쳐 보기」 — 지도 왼쪽 위 알약 단추 셋(파고 · 파향 / 풍향 · 풍속 / 유향 · 유속)으로
 *         지금 시각의 값을 색칠 + 흰 입자 흐름으로 특보 지도 위(해역 테두리 아래)에 겹쳐 그린다. 범례는 지도 오른쪽 위.
 *         (초보자용: 휴대폰 「해양종합정보」 지도의 파고 · 바람 · 유속 그림과 같은 자료 · 같은 색을, 특보 지도에 따로 그리는 파일이다.)
 * ----------------------------------------------------------------------------
 * 사용자 결정(원문):
 *  · 「지도 좌측 상단에 체크박스로 파고파향, 유향유속, 풍향풍속 화면을 선택해서 지도에 표출되게 하는게 있으면 좋겠는데」
 *  · (시안 B — 알약 단추 — 를 보고) 「이게 제일 나은것같은데 범례를 우측 상단에 배치해줘. 범례에서 시간 움직이는 부분은 없애줘」
 *  · 「특보현황용으로 따로 그리기 … 그런데 흰 입자는 나와줘야하는데」 → 색칠 + 흰 입자. 등치선 숫자 라벨은 넣지 않는다.
 * [동작] 한 번에 하나만 켜진다 · 켠 것을 다시 누르면 꺼진다 · 처음엔 모두 꺼짐 · 켠 상태는 저장하지 않는다 · 시각은 「지금」만.
 *   켠 동안 특보 해역의 면 채움 층(pc_warn.js _fillL)만 흐리게 하고, 테두리 · 이름 · 선택 표시 층은 그대로 위에 둔다. 끄면 원래대로.
 *   지도를 옮기는 동안은 그림을 비우고, 다 옮기면 다시 그린다. 탭을 떠나거나 PC 화면을 끄면 입자 애니메이션(requestAnimationFrame)을 멈춘다.
 *   자료를 못 받으면 단추 아래에 「자료를 받지 못했습니다」를 잠깐 띄우고 꺼진 상태로 돌린다.
 * [자료] 앱(ocean-map/map/ocean_overlay.js)이 쓰는 것과 같은 GET 주소만 읽는다 — 서버에 쓰지 않고, 브라우저에 저장하지 않는다.
 *  · 파고 · 바람: GET /api/ocean/zone-forecasts (시각 인자 없음 = 서버가 「지금」에 가장 가까운 예보를 고른다. 앱의 loadZoneForecastData 와 같음)
 *      소해구 값 wh(파고 m) · waveDir(파향, 「가는 쪽」) · ws(풍속 m/s) · windDir(풍향, 「불어오는 쪽」) · tm(예보 시각 UTC YYYYMMDDHH)
 *  · 유속: GET /api/ocean/khoa-stream-vector?date=YYYYMMDD&hour=HH (브라우저 시각 기준 — 앱의 loadCurrentData 와 같음) · points[{lat, lon, s(m/s), d(°, 가는 쪽)}]
 *  · 육지 가리기: GET /api/ocean/land-mask (육지 다각형 rings — 앱의 loadLandMask 와 같음)
 *  · 같은 주소는 5분 안에 다시 받지 않는다(육지 다각형은 한 번 받으면 이 화면이 열려 있는 동안 그대로 쓴다)
 * [앱과 다른 점] 시간 넘기기 · 등치선 · 숫자 라벨 · kts 단위 바꾸기가 없다 · 흰 입자 꼬리도 육지 위에서는 지운다(앱은 색칠만 지운다)
 *   · 유속 자료가 서버에서 다듬어지지 않은 옛 응답(preprocessed 없음)일 때 앱이 하는 5×5 평활화는 하지 않는다(지금 서버는 늘 preprocessed:true)
 * [연계] ← js/pc-layout/pc_warn.js(_ensureMap 이 지도를 만든 뒤 PcWarnOverlay.attach(지도, 면 채움 층) · _sync 가 PcWarnOverlay.shown(보이나))
 *        · 색 눈금 · 격자 · 입자 계산은 js/ocean-map/map/ocean_overlay.js 의 COLOR_SCALES · buildGridFromZones · sampleAt · sampleAtLenient ·
 *          lookupNearest · renderGridToOffscreen · applyLandMask · createParticle · animate 를 베꼈다(그 파일은 고치지 않는다 — 휴대폰 화면 영향 0)
 *        · 모양은 pc_warn.css 끝 「8. 겹쳐 보기」 · 지도 그리기는 OpenLayers(window.ol)
 * [로드 순서] js/pc-layout/pc_warn.js 바로 앞(index2.html) — pc_warn.js 가 지도를 만들 때 window.PcWarnOverlay 가 있어야 한다
 * ============================================================================
 */
(function () {
    'use strict';

    // ── 색 눈금 — ocean_overlay.js COLOR_SCALES 를 그대로 베꼈다(유속은 cm/s 단위로 적혀 있다) ──────────────
    var SCALES = {
        current: [
            { val: 0,   color: [10,  30,  180, 0.05] },
            { val: 30,  color: [30,  110, 235, 0.85] },
            { val: 50,  color: [30,  200, 210, 0.85] },
            { val: 80,  color: [80,  220, 60,  0.85] },
            { val: 110, color: [220, 230, 20,  0.90] },
            { val: 140, color: [240, 110, 15,  0.90] },
            { val: 160, color: [220, 20,  20,  0.90] }
        ],
        wind: [
            { val: 0,  color: [ 53,  42, 135, 0.70] },
            { val: 2,  color: [ 53,  95, 200, 0.72] },
            { val: 5,  color: [ 33, 160, 200, 0.74] },
            { val: 8,  color: [ 30, 195, 155, 0.76] },
            { val: 12, color: [ 50, 200,  60, 0.78] },
            { val: 16, color: [230, 220,  20, 0.80] },
            { val: 20, color: [250, 130,  10, 0.83] },
            { val: 25, color: [220,  20,  20, 0.86] }
        ],
        wave: [
            { val: 0,   color: [ 53,  42, 135, 0.68] },
            { val: 0.3, color: [ 53,  95, 200, 0.70] },
            { val: 0.7, color: [ 33, 160, 200, 0.73] },
            { val: 1.2, color: [ 30, 195, 155, 0.76] },
            { val: 2.0, color: [230, 220,  20, 0.79] },
            { val: 3.0, color: [250, 130,  10, 0.82] },
            { val: 4.0, color: [220,  20,  20, 0.85] },
            { val: 5.5, color: [150,  10,  80, 0.88] }
        ]
    };
    var KINDS = [
        { id: 'wave', label: '파고 · 파향', icon: 'fa-water', title: '파고 (m)' },
        { id: 'wind', label: '풍향 · 풍속', icon: 'fa-wind', title: '풍속 (m/s)' },
        { id: 'current', label: '유향 · 유속', icon: 'fa-arrows-spin', title: '유속 (m/s)' }
    ];
    var CUR_TICKS = [0, 0.3, 0.5, 0.8, 1.1, 1.4, 1.6];          // 유속 범례 숫자(m/s) — 앱 updateLegend 의 knLabels 와 같다
    var CACHE_MS = 5 * 60 * 1000;                               // 같은 주소를 다시 받지 않는 시간
    var FILL_DIM = 0.3;                                         // 켠 동안 해역 면 채움 층의 불투명도(끄면 1)
    var BASE_PARTICLES = 1000;                                  // 줌 7 기준 입자 수(앱과 같다)

    var _map = null, _fillL = null, _wrap = null, _layer = null, _cv = null, _ctx = null;
    var _gridCv = null, _trailCv = null, _maskCv = null;
    var _kind = '', _data = null, _parts = [], _raf = 0, _lastT = null, _moving = false, _epoch = 0, _frames = 0;
    var _land = null, _msgT = 0, _sizeT = 0;
    var _cache = {};                                            // 주소 → { at, data, p(받는 중인 약속) }

    // ── 자료 받기 ─────────────────────────────────────────────────────────

    /**
     * 같은 주소를 5분 안에 다시 받지 않는 GET. 받는 중이면 그 약속을 같이 쓴다.
     * 예: _get('/api/ocean/zone-forecasts').then(function (d) { … })
     * @param {string} url 읽을 주소(GET 만)
     * @param {boolean} [keep] 참이면 한 번 받은 것을 시간과 상관없이 그대로 쓴다(육지 다각형)
     * @returns {Promise<object>} 응답 JSON — HTTP 오류면 거부된다
     * [연계] ← _load(겹쳐 보기 켤 때)
     */
    function _get(url, keep) {
        var c = _cache[url];
        if (c && c.data && (keep || Date.now() - c.at < CACHE_MS)) return Promise.resolve(c.data);
        if (c && c.p) return c.p;
        c = _cache[url] = { at: 0, data: null, p: null };
        c.p = fetch(url).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
            .then(function (d) { c.data = d; c.at = Date.now(); c.p = null; return d; },
                  function (e) { delete _cache[url]; throw e; });
        return c.p;
    }

    /**
     * 유속 주소의 날짜 · 시(브라우저 시각 기준 — 앱 ocean_overlay.js _offsetToDateHour(0) 과 같다).
     * 예: 2026-12-12 04:56 → { date: '20261212', hour: '04' }
     * @returns {{date: string, hour: string}}
     */
    function _nowDateHour() {
        var d = new Date(), p = function (n) { return ('0' + n).slice(-2); };
        return { date: String(d.getFullYear()) + p(d.getMonth() + 1) + p(d.getDate()), hour: p(d.getHours()) };
    }

    /**
     * 소해구 예보 → 0.5° 격자 점(ocean_overlay.js buildGridFromZones 와 같은 계산 — 자료가 있는 칸만, 빈 칸 채우기 없음).
     * 예: zones = { A01: { lat: 42.75, lon: 131.75, wh: 1.1, waveDir: 23.9, ws: 11.4, windDir: 4.7 } }, 'wave' → [{ lat, lon, crsp: 1.1, crdir: 23.9 }]
     * @param {object} zones /api/ocean/zone-forecasts 의 zones
     * @param {string} kind 'wave' | 'wind'
     * @returns {Array<{lat:number, lon:number, crsp:number, crdir:number}>}
     */
    function _zonePoints(zones, kind) {
        var map = {};
        Object.keys(zones || {}).forEach(function (k) {
            var z = zones[k]; if (!z) return;
            var lat = z.lat, lon = z.lon;
            if ((lat == null || lon == null) && z.bounds && z.bounds.length === 4) { lat = (z.bounds[0] + z.bounds[1]) / 2; lon = (z.bounds[2] + z.bounds[3]) / 2; }
            if (lat == null || lon == null) return;
            var sp = kind === 'wind' ? z.ws : z.wh;
            if (sp == null || sp < 0) return;                                   // -999 결측
            lat = Math.round((Math.round((parseFloat(lat) - 0.25) / 0.5) * 0.5 + 0.25) * 100) / 100;          // 0.5° 칸 가운데(x.25 · x.75)로 맞춘다
            lon = Math.round((Math.round((parseFloat(lon) - 0.25) / 0.5) * 0.5 + 0.25) * 100) / 100;
            map[lat.toFixed(2) + '_' + lon.toFixed(2)] = { lat: lat, lon: lon, crsp: sp, crdir: (kind === 'wind' ? z.windDir : z.waveDir) || 0 };
        });
        return Object.keys(map).map(function (k) { return map[k]; });
    }

    /**
     * 격자 점 → 찾아 쓰기 좋은 꼴(정렬된 경도 · 위도 목록 + 칸 사전 — ocean_overlay.js buildGridIndex 와 같다).
     * @param {Array} pts 격자 점 @returns {{lonList:number[], latList:number[], lookup:object}}
     */
    function _index(pts) {
        var lonSet = {}, latSet = {}, i;
        for (i = 0; i < pts.length; i++) { lonSet[pts[i].lon] = true; latSet[pts[i].lat] = true; }
        var lonList = Object.keys(lonSet).map(parseFloat).sort(function (a, b) { return a - b; });
        var latList = Object.keys(latSet).map(parseFloat).sort(function (a, b) { return a - b; });
        var lonIdx = {}, latIdx = {}, lookup = {};
        lonList.forEach(function (v, k) { lonIdx[v] = k; });
        latList.forEach(function (v, k) { latIdx[v] = k; });
        for (i = 0; i < pts.length; i++) lookup[lonIdx[pts[i].lon] + '_' + latIdx[pts[i].lat]] = pts[i];
        return { lonList: lonList, latList: latList, lookup: lookup };
    }

    /** 정렬 배열에서 value 보다 크지 않은 마지막 칸(이진 찾기 — ocean_overlay.js lowerBound). @returns {number} 없으면 -1 */
    function _lower(arr, v) {
        var lo = 0, hi = arr.length - 1;
        if (v < arr[0]) return -1;
        if (v >= arr[hi]) return hi;
        while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (arr[mid] <= v) lo = mid; else hi = mid - 1; }
        return lo;
    }
    function _vec(d) { var r = d * Math.PI / 180; return [Math.sin(r), Math.cos(r)]; }

    /**
     * 색칠용 값 — 네 모서리 가운데 있는 것만으로 가중 평균(ocean_overlay.js sampleAtLenient). 격자 밖이면 null.
     * @param {object} g _index 결과 @param {number} lon @param {number} lat @returns {{crsp:number, crdir:number}|null}
     */
    function _sampleLenient(g, lon, lat) {
        var L = g.lonList, A = g.latList, li = _lower(L, lon), la = _lower(A, lat);
        if (li < 0 || la < 0) return null;
        var HALF = 0.3;
        if (li + 1 >= L.length && lon > L[li] + HALF) return null;
        if (la + 1 >= A.length && lat > A[la] + HALF) return null;
        if (lon < L[0] - HALF || lat < A[0] - HALF) return null;
        var p00 = g.lookup[li + '_' + la] || null;
        var p10 = li + 1 < L.length ? (g.lookup[(li + 1) + '_' + la] || null) : null;
        var p01 = la + 1 < A.length ? (g.lookup[li + '_' + (la + 1)] || null) : null;
        var p11 = (li + 1 < L.length && la + 1 < A.length) ? (g.lookup[(li + 1) + '_' + (la + 1)] || null) : null;
        if (!p00 && !p10 && !p01 && !p11) return null;
        var fx = li + 1 < L.length ? (lon - L[li]) / (L[li + 1] - L[li]) : 0;
        var fy = la + 1 < A.length ? (lat - A[la]) / (A[la + 1] - A[la]) : 0;
        var w = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy], ps = [p00, p10, p01, p11];
        var ws = 0, s = 0, sx = 0, sy = 0;
        for (var k = 0; k < 4; k++) {
            if (!ps[k]) continue;
            ws += w[k]; s += ps[k].crsp * w[k];
            var v = _vec(ps[k].crdir); sx += v[0] * w[k]; sy += v[1] * w[k];
        }
        if (ws < 0.01) return null;
        var d = Math.atan2(sx / ws, sy / ws) * 180 / Math.PI;
        return { crsp: s / ws, crdir: d < 0 ? d + 360 : d };
    }

    /**
     * 유속 입자용 값 — 네 모서리가 다 있을 때만 양선형 보간(ocean_overlay.js sampleAt). 없으면 null.
     * @param {object} g @param {number} lon @param {number} lat @returns {{crsp:number, crdir:number}|null}
     */
    function _sampleStrict(g, lon, lat) {
        var L = g.lonList, A = g.latList, li = _lower(L, lon), la = _lower(A, lat);
        if (li < 0 || li >= L.length - 1 || la < 0 || la >= A.length - 1) return null;
        var p00 = g.lookup[li + '_' + la], p10 = g.lookup[(li + 1) + '_' + la], p01 = g.lookup[li + '_' + (la + 1)], p11 = g.lookup[(li + 1) + '_' + (la + 1)];
        if (!p00 || !p10 || !p01 || !p11) return null;
        var fx = (lon - L[li]) / (L[li + 1] - L[li]), fy = (lat - A[la]) / (A[la + 1] - A[la]);
        var s = (p00.crsp * (1 - fx) + p10.crsp * fx) * (1 - fy) + (p01.crsp * (1 - fx) + p11.crsp * fx) * fy;
        var v00 = _vec(p00.crdir), v10 = _vec(p10.crdir), v01 = _vec(p01.crdir), v11 = _vec(p11.crdir);
        var sx = (v00[0] * (1 - fx) + v10[0] * fx) * (1 - fy) + (v01[0] * (1 - fx) + v11[0] * fx) * fy;
        var sy = (v00[1] * (1 - fx) + v10[1] * fx) * (1 - fy) + (v01[1] * (1 - fx) + v11[1] * fx) * fy;
        var d = Math.atan2(sx, sy) * 180 / Math.PI;
        return { crsp: s, crdir: d < 0 ? d + 360 : d };
    }

    /**
     * 파고 · 바람 입자용 값 — 가장 가까운 0.5° 칸 그대로(ocean_overlay.js lookupNearest). 자료 없는 칸이면 null.
     * @param {object} g @param {number} lon @param {number} lat @returns {object|null}
     */
    function _sampleNearest(g, lon, lat) {
        var sLon = Math.round((Math.round((lon - 0.25) / 0.5) * 0.5 + 0.25) * 100) / 100;
        var sLat = Math.round((Math.round((lat - 0.25) / 0.5) * 0.5 + 0.25) * 100) / 100;
        var li = _lower(g.lonList, sLon), la = _lower(g.latList, sLat);
        if (li < 0 || la < 0) return null;
        if (Math.abs(g.lonList[li] - sLon) > 0.01 || Math.abs(g.latList[la] - sLat) > 0.01) return null;
        return g.lookup[li + '_' + la] || null;
    }

    /** 값 → 색(RGBA 배열 — ocean_overlay.js interpolateColor 와 같다). 예: _color(SCALES.wave, 1.0) → [31, 182, 173, 0.75] */
    function _color(scale, v) {
        if (v <= scale[0].val) return scale[0].color;
        var n = scale.length - 1;
        if (v >= scale[n].val) return scale[n].color;
        for (var i = 0; i < n; i++) {
            if (v >= scale[i].val && v <= scale[i + 1].val) {
                var t = (v - scale[i].val) / (scale[i + 1].val - scale[i].val), a = scale[i].color, b = scale[i + 1].color;
                return [Math.round(a[0] + t * (b[0] - a[0])), Math.round(a[1] + t * (b[1] - a[1])), Math.round(a[2] + t * (b[2] - a[2])), a[3] + t * (b[3] - a[3])];
            }
        }
        return scale[0].color;
    }

    /**
     * 받은 자료를 그리기용 꼴로 바꾼다. 점이 하나도 없으면 null(= 자료를 받지 못한 것으로 본다).
     * @param {string} kind @param {object} d 응답 JSON
     * @returns {{grid:object, hour:string}|null} hour = 범례의 「HH시 기준」(두 자리)
     */
    function _prepare(kind, d) {
        var pts, hour = '';
        if (kind === 'current') {
            if (!d || d.success === false || !Array.isArray(d.points)) return null;
            pts = d.points.filter(function (p) { return p && typeof p.lat === 'number' && typeof p.lon === 'number'; })
                .map(function (p) { return { lat: p.lat, lon: p.lon, crsp: p.s * 100, crdir: p.d }; });          // m/s → cm/s(색 눈금 단위)
            hour = /^\d{1,2}$/.test(String(d.hour)) ? ('0' + d.hour).slice(-2) : '';
        } else {
            if (!d || !d.success || !d.zones) return null;
            pts = _zonePoints(d.zones, kind);
            var tm = '';
            Object.keys(d.zones).some(function (k) { tm = String(d.zones[k].tm || ''); return !!tm; });
            var m = /^(\d{4})(\d{2})(\d{2})(\d{2})/.exec(tm);          // 예보 시각은 UTC(서버 routes/ocean4.js 가 Date.UTC 로 읽는다) → 한국 시각
            if (m) hour = ('0' + new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4]) + 9 * 3600e3).getUTCHours()).slice(-2);
        }
        if (!pts.length) return null;
        return { grid: _index(pts), hour: hour };
    }

    // ── 그리기 ────────────────────────────────────────────────────────────

    function _size() { var s = _map && _map.getSize(); return s && s[0] > 0 && s[1] > 0 ? s : null; }
    function _canvas() { return document.createElement('canvas'); }
    /** 캔버스 넷(화면 · 색칠 · 꼬리 · 육지)의 크기를 지도 크기(화면 화소 × 기기 배율)에 맞춘다. @returns {boolean} 지도 크기를 알면 true */
    function _fit() {
        var s = _size(); if (!s) return false;
        var dpr = window.devicePixelRatio || 1, W = Math.round(s[0] * dpr), H = Math.round(s[1] * dpr);
        [_cv, _gridCv, _trailCv, _maskCv].forEach(function (c) {
            if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
            c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
        });
        return true;
    }

    /**
     * 육지 그림(검정 면)을 지금 지도 화면에 맞게 다시 만든다 — ocean_overlay.js applyLandMask 와 같은 다각형 · 같은 투영.
     * 화면 밖에 있는 다각형은 건너뛴다(결과는 같고 계산만 준다).
     * [연계] ← _redraw · 결과 _maskCv 는 _drawGrid(색칠 지우기)와 _frame(꼬리 지우기)이 destination-out 으로 쓴다
     */
    function _drawMask() {
        var s = _size(), c = _maskCv.getContext('2d');
        c.clearRect(0, 0, s[0], s[1]);
        if (!_land || !_land.length) return;
        var ext = ol.proj.transformExtent(_map.getView().calculateExtent(s), 'EPSG:3857', 'EPSG:4326');
        c.fillStyle = '#000';
        for (var r = 0; r < _land.length; r++) {
            var ring = _land[r], b = ring.bb;
            if (b[2] < ext[0] || b[0] > ext[2] || b[3] < ext[1] || b[1] > ext[3]) continue;
            c.beginPath();
            var ok = false;
            for (var i = 0; i < ring.pts.length; i++) {
                var px = _map.getPixelFromCoordinate(ol.proj.fromLonLat(ring.pts[i]));
                if (!px) { ok = false; break; }
                if (!ok) { c.moveTo(px[0], px[1]); ok = true; } else c.lineTo(px[0], px[1]);
            }
            if (ok) { c.closePath(); c.fill(); }
        }
    }

    /**
     * 색칠 — 화면을 4화소 간격으로 짚어 값 → 색, 흐림으로 부드럽게 늘린 뒤 육지를 지운다(ocean_overlay.js renderGridToOffscreen 에서 등치선 · 라벨을 뺀 것).
     * [연계] ← _redraw
     */
    function _drawGrid() {
        var s = _size(), w = s[0], h = s[1], c = _gridCv.getContext('2d'), g = _data.grid, scale = SCALES[_kind];
        c.clearRect(0, 0, w, h);
        var STEP = 4, iw = Math.max(1, Math.ceil(w / STEP)), ih = Math.max(1, Math.ceil(h / STEP));
        var tmp = _canvas(); tmp.width = iw; tmp.height = ih;
        var tc = tmp.getContext('2d'), img = tc.createImageData(iw, ih), px = img.data;
        for (var y = 0; y < ih; y++) {
            for (var x = 0; x < iw; x++) {
                var co = _map.getCoordinateFromPixel([x * STEP, y * STEP]); if (!co) continue;
                var ll = ol.proj.toLonLat(co), v = _sampleLenient(g, ll[0], ll[1]); if (!v) continue;
                var col = _color(scale, v.crsp), i = (y * iw + x) * 4;
                px[i] = col[0]; px[i + 1] = col[1]; px[i + 2] = col[2]; px[i + 3] = Math.round((col[3] || 0.6) * 255);
            }
        }
        tc.putImageData(img, 0, 0);
        var zonePx = (0.5 * 111000) / _map.getView().getResolution();          // 0.5° 칸이 화면에서 몇 화소인가 — 클수록 더 흐리게(앱과 같다)
        c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
        c.filter = 'blur(' + Math.max(3, Math.min(Math.round(zonePx * 0.18), 60)) + 'px)';
        c.drawImage(tmp, 0, 0, w, h);
        c.filter = 'none';
        _punch(c);
    }
    /** 육지 그림만큼 지운다. @param {CanvasRenderingContext2D} c */
    function _punch(c) {
        c.save(); c.globalCompositeOperation = 'destination-out'; c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(_maskCv, 0, 0); c.restore();
    }

    /**
     * 입자 하나를 지금 화면 안 아무 데나 둔다(좌표는 지도 좌표 EPSG:3857 — ocean_overlay.js createParticle 과 같다).
     * @returns {{x:number, y:number, age:number, maxAge:number, px:number|null, py:number|null}}
     */
    function _particle() {
        var e = _map.getView().calculateExtent(_size());
        return { x: e[0] + Math.random() * (e[2] - e[0]), y: e[1] + Math.random() * (e[3] - e[1]), age: Math.floor(Math.random() * 60), maxAge: 60 + Math.floor(Math.random() * 40), px: null, py: null };
    }

    function _shownNow() {
        var b = document.body;
        return !!(_wrap && _wrap.isConnected && b.classList.contains('pc-mode') && b.classList.contains('pcx-warn-on'));          // 그림 캔버스는 지도가 층을 그릴 때 끼워 넣으므로 그것 말고 지도 칸을 본다
    }
    function _stop() { if (_raf) cancelAnimationFrame(_raf); _raf = 0; }

    /**
     * 입자 한 칸 — 꼬리를 조금 지우고 입자를 값의 방향 · 세기만큼 옮겨 흰 꼬리를 긋고, 색칠 + 꼬리를 화면 캔버스에 합친다(ocean_overlay.js animate 와 같은 계산).
     * 화면이 안 보이면(탭을 떠남 · PC 화면 끔) 다음 칸을 예약하지 않고 멈춘다.
     * @param {number} ts requestAnimationFrame 시각
     * [연계] ← _start · 자기 자신(requestAnimationFrame)
     */
    function _frame(ts) {
        _raf = 0;
        if (!_kind || !_data || !_shownNow()) return;
        _frames++;
        var delta = 1;
        if (_lastT != null && ts != null) delta = Math.min(3, Math.max(0.1, (ts - _lastT) / (1000 / 60)));
        _lastT = ts || null;
        var s = _size(); if (!s) { _raf = requestAnimationFrame(_frame); return; }
        var w = s[0], h = s[1];
        if (_moving) { _ctx.clearRect(0, 0, w, h); _lastT = null; _raf = requestAnimationFrame(_frame); return; }
        var isWind = _kind === 'wind', isWave = _kind === 'wave', g = _data.grid, tc = _trailCv.getContext('2d');
        tc.globalCompositeOperation = 'destination-out';
        tc.fillStyle = isWave ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.15)';
        tc.fillRect(0, 0, w, h);
        tc.globalCompositeOperation = 'source-over';
        tc.lineCap = 'round';
        var res = _map.getView().getResolution();
        var SPEED = isWave ? 0.015 * res * 25 : isWind ? 0.015 * res * 5 : 0.015 * res * 100;
        var minSpd = isWave ? 0 : isWind ? 0.05 : 0.1;
        for (var k = 0; k < _parts.length; k++) {
            var p = _parts[k], ll = ol.proj.toLonLat([p.x, p.y]);
            var v = _kind === 'current' ? _sampleStrict(g, ll[0], ll[1]) : _sampleNearest(g, ll[0], ll[1]);
            var spd = 0;
            if (v) {
                var r = (v.crdir || 0) * Math.PI / 180;
                var mps = isWave ? 1 : isWind ? (v.crsp || 0) : (v.crsp || 0) * 0.01;
                spd = v.crsp || 0;
                var sgn = isWind ? -1 : 1;          // 풍향은 「불어오는 쪽」, 파향 · 유향은 「가는 쪽」(앱 animate 의 같은 갈래)
                p.x += sgn * Math.sin(r) * mps * SPEED * delta;
                p.y += sgn * Math.cos(r) * mps * SPEED * delta;
            }
            p.age++;
            if (p.age > p.maxAge || !v || spd < minSpd) { _parts[k] = _particle(); _parts[k].age = 0; continue; }
            var px = _map.getPixelFromCoordinate([p.x, p.y]); if (!px) continue;
            if (px[0] < 0 || px[1] < 0 || px[0] > w || px[1] > h) { _parts[k] = _particle(); _parts[k].age = 0; continue; }
            if (p.px !== null) {
                tc.strokeStyle = isWave ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.78)';
                tc.lineWidth = isWave ? 1.5 : 0.8 + Math.min(1.2, spd / (isWind ? 15 : 40));
                tc.beginPath(); tc.moveTo(p.px, p.py); tc.lineTo(px[0], px[1]); tc.stroke();
            }
            p.px = px[0]; p.py = px[1];
        }
        _ctx.clearRect(0, 0, w, h);
        _ctx.drawImage(_gridCv, 0, 0, w, h);
        _ctx.drawImage(_trailCv, 0, 0, w, h);
        _punch(_ctx);          // 흰 꼬리도 육지 위에서는 지운다
        _raf = requestAnimationFrame(_frame);
    }

    /** 입자를 새로 뿌리고 애니메이션을 시작한다(입자 수는 줌에 따라 400~2500 — 앱과 같다). [연계] ← _redraw */
    function _start() {
        _stop();
        var n = Math.round(BASE_PARTICLES * Math.pow(1.35, _map.getView().getZoom() - 7));
        n = Math.max(400, Math.min(2500, n));
        _parts = [];
        for (var i = 0; i < n; i++) _parts.push(_particle());
        var s = _size(); _trailCv.getContext('2d').clearRect(0, 0, s[0], s[1]);
        _lastT = null;
        _raf = requestAnimationFrame(_frame);
    }

    /**
     * 지금 화면에 맞게 처음부터 다시 그린다(육지 그림 → 색칠 → 입자). 켜져 있지 않거나 화면이 안 보이면 아무것도 하지 않는다.
     * [연계] ← 자료를 받았을 때(_load) · 지도를 다 옮겼을 때(moveend) · 지도 크기가 바뀌었을 때 · 화면이 다시 보일 때(shown)
     */
    function _redraw() {
        if (!_kind || !_data || !_shownNow() || !_fit()) return;
        _moving = false;
        var lg = _wrap.querySelector('[data-ovl-lg]');          // 자료가 화면이 숨은 동안 왔으면 범례 높이를 그때 못 쟀다 — 출처 자리를 다시 맞춘다
        if (!lg.hidden) _wrap.style.setProperty('--pcx-ovl-lgh', lg.offsetHeight + 'px');
        _drawMask();
        _drawGrid();
        _start();
    }

    // ── 단추 · 범례 · 안내 ─────────────────────────────────────────────────

    /**
     * 범례 상자를 그린다 — 제목 · 색 띠 · 눈금 숫자 · 「지금 · HH시 기준」. 출처 표기를 범례 아래로 내리도록 높이를 CSS 변수로 알린다.
     * @param {string} kind '' 이면 숨긴다 @param {string} hour 두 자리 시('' 이면 「지금」만) @param {boolean} wait 참이면 「받는 중…」
     * [연계] → pc_warn.css 「8. 겹쳐 보기」(.pcx-ovl-lg · --pcx-ovl-lgh)
     */
    function _legend(kind, hour, wait) {
        var el = _wrap.querySelector('[data-ovl-lg]');
        _wrap.classList.toggle('pcx-ovl-on', !!kind);
        if (!kind) { el.hidden = true; el.innerHTML = ''; return; }
        var scale = SCALES[kind], info = KINDS.filter(function (k) { return k.id === kind; })[0];
        var cols = scale.map(function (s) {          // 색 띠 — 앱 updateLegend 와 같게(유속은 흰 바탕에 미리 섞음, 나머지는 불투명도 0.8)
            var c = s.color;
            if (kind !== 'current') return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',0.8)';
            var a = c[3] != null ? c[3] : 0.8, mix = function (x) { return Math.round(255 * (1 - a) + x * a); };
            return 'rgb(' + mix(c[0]) + ',' + mix(c[1]) + ',' + mix(c[2]) + ')';
        });
        var ticks = kind === 'current' ? CUR_TICKS : scale.map(function (s) { return s.val; });
        el.innerHTML = '<b class="t">' + info.title + '</b>' +
            '<i class="bar" style="background:linear-gradient(to right,' + cols.join(',') + ')"></i>' +
            '<span class="tk">' + ticks.map(function (v) { return '<span>' + (Number.isInteger(v) ? v : v.toFixed(1)) + '</span>'; }).join('') + '</span>' +
            '<small class="tm">' + (wait ? '받는 중…' : '지금' + (hour ? ' · ' + hour + '시 기준' : '')) + '</small>';
        el.hidden = false;
        _wrap.style.setProperty('--pcx-ovl-lgh', el.offsetHeight + 'px');
    }

    /** 단추 아래 짧은 안내를 4초 띄운다. @param {string} text */
    function _msg(text) {
        var el = _wrap.querySelector('[data-ovl-msg]');
        el.textContent = text; el.hidden = false;
        clearTimeout(_msgT);
        _msgT = setTimeout(function () { el.hidden = true; }, 4000);
    }

    function _pressed() {
        [].forEach.call(_wrap.querySelectorAll('[data-ovl]'), function (b) {
            var on = b.getAttribute('data-ovl') === _kind;
            b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    }

    /** 겹쳐 보기를 끈다 — 애니메이션 멈춤 · 그림 지움 · 범례 숨김 · 해역 면 채움 원래대로. [연계] ← 단추(켠 것을 다시 누름) · 자료 못 받음 */
    function _off() {
        _epoch++;
        _kind = ''; _data = null; _parts = [];
        _stop();
        if (_layer) _layer.setVisible(false);
        [_cv, _gridCv, _trailCv].forEach(function (c) { if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height); });
        if (_fillL) _fillL.setOpacity(1);
        _pressed();
        _legend('', '', false);
    }

    /**
     * 겹쳐 보기를 켠다 — 자료(+ 육지 다각형)를 받아 그린다. 받는 동안 다른 단추를 누르면 늦게 온 응답은 버린다.
     * @param {string} kind 'wave' | 'wind' | 'current'
     * [연계] ← 단추 · → _get · _prepare · _redraw
     */
    function _on(kind) {
        _off();
        var my = ++_epoch;
        _kind = kind;
        _pressed();
        _legend(kind, '', true);
        if (_fillL) _fillL.setOpacity(FILL_DIM);
        var dh = _nowDateHour();
        var url = kind === 'current' ? '/api/ocean/khoa-stream-vector?date=' + dh.date + '&hour=' + dh.hour : '/api/ocean/zone-forecasts';
        var land = _land ? Promise.resolve(null) : _get('/api/ocean/land-mask', true).then(function (d) {
            if (!d || !d.success || !Array.isArray(d.rings)) return null;
            _land = d.rings.map(function (pts) {
                var bb = [Infinity, Infinity, -Infinity, -Infinity];
                pts.forEach(function (q) { bb[0] = Math.min(bb[0], q[0]); bb[1] = Math.min(bb[1], q[1]); bb[2] = Math.max(bb[2], q[0]); bb[3] = Math.max(bb[3], q[1]); });
                return { pts: pts, bb: bb };
            });
            return null;
        }).catch(function (e) { console.warn('[pc-warn-overlay] 육지 다각형을 받지 못해 육지 가리기 없이 그립니다', e && e.message); return null; });          // 앱도 육지 다각형 없이 그린다
        Promise.all([_get(url), land]).then(function (r) {
            if (my !== _epoch) return;
            var d = _prepare(kind, r[0]);
            if (!d) throw new Error('빈 자료');
            _data = d;
            _legend(kind, d.hour, false);
            _layer.setVisible(true);
            _redraw();
        }).catch(function (e) {
            if (my !== _epoch) return;
            console.warn('[pc-warn-overlay] 자료를 받지 못했습니다', kind, e && e.message);
            _off();
            _msg('자료를 받지 못했습니다');
        });
    }

    // ── 붙이기 · 보이기 ───────────────────────────────────────────────────

    /**
     * 특보 지도에 겹쳐 보기를 붙인다(한 번만). 단추 · 범례 · 안내 칸을 지도 칸(.pcx-mapwrap)에 넣고,
     * 배경지도 바로 위 · 해역 층 아래(zIndex 5)에 그림 층을 하나 끼운다.
     * 예: PcWarnOverlay.attach(_map, _fillL)
     * @param {ol.Map} map 특보 지도 @param {ol.layer.Vector} fillLayer 해역 면 채움 층(켠 동안 흐리게)
     * [연계] ← pc_warn.js _ensureMap
     */
    function attach(map, fillLayer) {
        if (_map || !map || typeof ol === 'undefined') return;
        _map = map; _fillL = fillLayer || null;
        _wrap = map.getTargetElement().parentNode;
        var box = document.createElement('div');
        box.className = 'pcx-ovl-box';
        box.innerHTML = '<div class="pcx-ovl-btns" role="group" aria-label="겹쳐 보기">' + KINDS.map(function (k) {
            return '<button type="button" data-ovl="' + k.id + '" aria-pressed="false"><i class="fa-solid ' + k.icon + '" aria-hidden="true"></i>' + k.label + '</button>';
        }).join('') + '</div><div class="pcx-ovl-msg" data-ovl-msg role="status" hidden></div>';
        _wrap.appendChild(box);
        var lg = document.createElement('div');
        lg.className = 'pcx-ovl-lg'; lg.setAttribute('data-ovl-lg', ''); lg.setAttribute('aria-label', '겹쳐 보기 범례'); lg.hidden = true;
        _wrap.appendChild(lg);
        box.addEventListener('click', function (e) {
            var b = e.target.closest('[data-ovl]'); if (!b) return;
            var k = b.getAttribute('data-ovl');
            if (k === _kind) _off(); else _on(k);
        });
        _cv = _canvas(); _cv.className = 'pcx-ovl-cv';
        _ctx = _cv.getContext('2d');
        _gridCv = _canvas(); _trailCv = _canvas(); _maskCv = _canvas();
        _layer = new ol.layer.Layer({ zIndex: 5, visible: false, render: function () { return _cv; } });          // 그림 층 — 지도가 이 캔버스를 층 순서대로 끼워 넣는다
        map.addLayer(_layer);
        map.on('movestart', function () { _moving = true; });
        map.on('moveend', function () { _moving = false; _redraw(); });
        map.on('change:size', function () { clearTimeout(_sizeT); _sizeT = setTimeout(_redraw, 80); });
    }

    /**
     * 특보현황 화면이 보이게 · 안 보이게 됐을 때(pc_warn.js _sync). 안 보이면 애니메이션을 멈추고, 다시 보이면 켜 둔 것을 다시 그린다.
     * @param {boolean} want 보이나
     */
    function shown(want) {
        if (!want) { _stop(); return; }
        if (_kind && _data) setTimeout(_redraw, 60);          // 지도 크기가 잡힌 뒤
    }

    window.PcWarnOverlay = { attach: attach, shown: shown,
        // 확인용(읽기 전용) — 켠 것 · 그린 칸 수 · 애니메이션이 도는가 · 입자 수 · 기준 시
        _debug: function () { return { kind: _kind, frames: _frames, running: !!_raf, parts: _parts.length, hour: _data ? _data.hour : '', land: _land ? _land.length : 0 }; } };
})();
