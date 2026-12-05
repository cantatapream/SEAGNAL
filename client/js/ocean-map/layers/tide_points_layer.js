/**
 * ============================================================================
 * 파일명: client/js/ocean-map/layers/tide_points_layer.js
 * 역할  : 해양종합정보 [전체 메뉴] > 해양기상정보 > 「조석」 스위치.
 *         켜면 해안도 위에 바다타임 지점(약 1,560곳)을 21개 구역으로 묶어 보여 주고,
 *         구역을 누르거나 확대하면 지점 점과 이름이 나온다. 지점을 누르면 바텀시트가 열리고
 *         조석 칸은 미리 만들어 둔 지점 파일(client/tide_data/points_<연도>/p/<id>.json)로 바로 채운다.
 *         조석 칸 아래 「30일 물때」 버튼은 오늘부터 30일의 월령·물때·만조·간조를 새 창으로 띄운다.
 *         그 위에 「조차」(그날 물 기운 %) 줄과 「조류」(정조·가장 센 때) 줄을 붙이고, 누르면 쉬운 설명이 펼쳐진다.
 *         (초보자용: 지도 위 조석 지점 표시 + 지점 조석표 보기 기능 한 묶음)
 * ----------------------------------------------------------------------------
 * [사용자 확정 2026-12-05 — 원문]
 *  「해양종합정보탭에 전체매뉴를 눌렀을 때 여기서 조석 탭을 만들어서 넣고 해양기상정보 부분에 그것을 켜면
 *   우리 배경지도 위에 이런식으로 구역이 나누어진 한반도 지도가 나오고(… 해안도를 사용) … 해당 지역을 누르거나
 *   확대하면 그 부분이 확대되면서 이렇게 포인트와 이름이 나왔으면 좋겠어」
 *  「그 포인트를 눌렀을 때 해당 위치에 대한 바텀시트가 올라왔으면 좋겠어. 조석정보는 기 조사한 정보를 사용」
 *  「월별 물때가 … 오늘을 기준으로 30일치를. 단, 월령, 물때, 간만조까지만 화면에 표출되도록」
 *  「추천대로 진행하자. 30일 물때는 조석 하단에 별도 버튼으로 두고 그것을 누르면 새창으로 30일 물때가 나오도록」
 *  추천(받아들임): 구역 = 대표 표준항 21곳 중 가장 가까운 곳 · 만조/간조 칸은 「시각 (높이)」만 · 자료 없는 지점은 안 보임
 *  「조차로 하고, 그 영역을 눌렀을 때 설명이 나왔으면 좋겠어. 쉬운 설명이,」 · 「조류시각 넣는게 좋겠어 안 처럼」
 *   (30일 물때 창은 「월령·물때·간만조까지만」 그대로 — 조차 칸을 넣지 않았다)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : ocean-map/map/ocean_map.js(window.getOceanMap) · tide.js(getLunarDate·computeMulddae) ·
 *                    core/backbutton.js(window.PopupStack — 뒤로가기로 30일 창 닫기) ·
 *                    ocean-map/bottom-sheet/ocean_bottom_sheet1.js(window.showOceanBottomSheet)
 *  - 자료         : GET tide_data/points_2027/index.json(지점 목록) · tide_data/points_<연도>/p/<id>.json(날짜별 고조·저조·조차)
 *  - 서버 API      : GET /api/ocean/khoa-stream-day(조류 하루치 정조·가장 셈 — routes/ocean1.js · services/tidal_current_day.js)
 *  - 마크업        : index2.html #ocean-tide-points-toggle-btn(숨은 원래 버튼 — 사이드바 스위치가 대신 누른다)
 *  - 나를 쓰는 곳  : ocean-map/menu/ocean_menu.js(SWITCHES.tide) · ocean-map/map/ocean_map.js handleMapClick(tryHandleMapClick) ·
 *                    ocean-map/bottom-sheet/ocean_bottom_sheet3.js(fetchTideForSheet → pointAt·dayData · 「30일 물때」 버튼 표시)
 *  - 스타일        : js/ocean-map/layers/tide_points_layer.css
 *  - 시험          : local_server/scripts/test_tide_points_layer.js
 * [로드 순서] tide.js · ocean_map.js 다음, ocean_bottom_sheet3.js 와는 순서 무관(부를 때 window.TidePoints 를 찾는다)
 * ============================================================================
 */
(function () {
    'use strict';

    var LS_ON = 'seagnal_tide_points_visible';
    var INDEX_URL = 'tide_data/points_2027/index.json';
    /** 지점 파일이 있는 해 — 2026 은 12-05~12-31 만, 2027 은 한 해 전부(build_tide_points_year.js) */
    var YEARS = [2026, 2027];

    /** 구역을 대표하는 표준항 21곳(좌표 = tide.js stationData) — 지점은 가장 가까운 곳의 구역에 든다 */
    var REPS = [
        ['인천', 37.451, 126.592], ['평택', 36.966, 126.822], ['보령', 36.406, 126.486], ['장항', 36.006, 126.687],
        ['영광', 35.426, 126.42], ['목포', 34.779, 126.375], ['흑산도', 34.6833, 125.4333], ['완도', 34.315, 126.759],
        ['거문도', 34.027, 127.308], ['여수', 34.747, 127.765], ['통영', 34.827, 128.434], ['부산', 35.096, 129.035],
        ['울산', 35.501, 129.387], ['후포', 36.677, 129.453], ['묵호', 37.55, 129.116], ['속초', 38.207, 128.594],
        ['울릉도', 37.491, 130.913], ['제주', 33.527, 126.543], ['성산포', 33.474, 126.927], ['서귀포', 33.24, 126.561],
        ['모슬포', 33.214, 126.251]
    ];
    var COLORS = ['#1e88e5', '#43a047', '#fb8c00', '#8e24aa', '#e53935', '#00897b', '#6d4c41'];
    var REGION_MAX_ZOOM = 9.5;   // 이보다 멀면 구역, 가까우면 지점
    var NAME_MIN_ZOOM = 10;      // 지점 이름은 이만큼 가까울 때부터(겹치면 한쪽을 숨긴다)
    var SHAPE_KM = 60;           // 구역 모양은 대표항 60km 안 지점으로만 그린다 — 백령도·이어도·독도 같은 먼 섬이 모양을 길게 늘이지 않게(소속은 그대로)

    var _on = false, _map = null, _points = null, _byKey = {}, _loading = null;
    var _regionLayer = null, _pointLayer = null, _nameLayer = null;
    var _files = {};
    var _active = null;  // 마지막으로 누른 지점 — 같은 좌표에 지점이 둘 이상(19묶음 39곳)이라 좌표만으론 못 가린다(독립 검토 2026-12-05)
    var _seq30 = 0;      // 30일 창 요청 번호 — 늦게 온 앞 지점 응답이 뒤 지점 표를 덮지 않게   // '2027:511' → Promise<rows 지도 {date: row}|null>

    // ── 계산(화면과 무관 — 시험에서 바로 부른다) ───────────────────────────

    /** 두 좌표 사이 거리(km, 짧은 거리용 근사). 예: _km(37.45,126.59,37.49,126.6) → 약 4.6 */
    function _km(a, b, c, d) {
        var k = Math.PI / 180, x = (d - b) * k * Math.cos((a + c) / 2 * k), y = (c - a) * k;
        return Math.sqrt(x * x + y * y) * 6371;
    }
    /**
     * 지점이 드는 구역 번호(REPS 의 순번) — 가장 가까운 대표 표준항.
     * 예: regionOf(37.2, 126.1) → 0(인천)
     * @param {number} lat @param {number} lon @returns {number}
     */
    function regionOf(lat, lon) {
        var best = 0, bd = Infinity;
        for (var i = 0; i < REPS.length; i++) {
            var d = _km(lat, lon, REPS[i][1], REPS[i][2]);
            if (d < bd) { bd = d; best = i; }
        }
        return best;
    }
    /** 좌표 → 찾기 열쇠(소수 5자리 — 바텀시트가 같은 자리로 비교한다). 예: _key(35.1033314,129.0396733) → '35.10333,129.03967' */
    function _key(lat, lon) { return (+lat).toFixed(5) + ',' + (+lon).toFixed(5); }
    /** HHMM 정수 → 'HH:MM'. 0 도 '00:00' 으로 살린다. 예: _hhmm(751) → '07:51' */
    function _hhmm(t) { var s = String(t); while (s.length < 4) s = '0' + s; return s.slice(0, 2) + ':' + s.slice(2, 4); }
    /** YYYYMMDD 정수의 n일 뒤. 예: _shift(20261231, 1) → 20270101 */
    function _shift(di, n) {
        var d = new Date(Date.UTC(Math.floor(di / 10000), Math.floor(di / 100) % 100 - 1, di % 100) + n * 86400000);
        return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
    }
    /**
     * 지점 파일 한 줄 → 바텀시트 조석 칸이 읽는 모양(convertIDWToTideBedFormat 과 같다).
     * 예: toSheetDay({date:20270101, highTide1Time:751, highTide1Level:283, …}) → {requestDate:20270101, highTide1:{time:'07:51',height:'283'}, …}
     * @param {object} row @returns {object}
     */
    function toSheetDay(row) {
        var o = { requestDate: row.date, tideBedStatus: 'complete (point)', tideBedData: [] };
        ['highTide', 'lowTide'].forEach(function (k) {
            for (var i = 1; i <= 4; i++) {
                var t = row[k + i + 'Time'], lv = row[k + i + 'Level'];
                if (t != null && lv != null) o[k + i] = { time: _hhmm(t), height: String(lv) };
            }
        });
        if (row.range != null) o.range = row.range;   // 조차(cm) — 조석 칸 「조차」 줄
        if (row.flow != null) o.flow = row.flow;      // 앞뒤 15일 안에서 조차가 어디쯤인지(%) — build_tide_points_year.js
        return o;
    }
    /**
     * 하루의 만조·간조를 시각순 「HH:MM (높이)」 글자 묶음으로. 예: _events(row) → {high:['01:31 (698)','13:52 (712)'], low:[…]}
     * @param {object} row @returns {{high:string[], low:string[]}}
     */
    function _events(row) {
        var out = { high: [], low: [] };
        [['highTide', 'high'], ['lowTide', 'low']].forEach(function (p) {
            var ev = [];
            for (var i = 1; i <= 4; i++) {
                var t = row[p[0] + i + 'Time'], lv = row[p[0] + i + 'Level'];
                if (t != null && lv != null) ev.push([t, _hhmm(t) + ' (' + lv + ')']);
            }
            ev.sort(function (a, b) { return a[0] - b[0]; });
            out[p[1]] = ev.map(function (e) { return e[1]; });
        });
        return out;
    }

    // ── 자료 받기 ─────────────────────────────────────────────────────────

    /** 지점 목록을 한 번만 받는다. [연계] → GET tide_data/points_2027/index.json */
    function loadIndex() {
        if (_points) return Promise.resolve(_points);
        if (_loading) return _loading;
        _loading = fetch(INDEX_URL).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (arr) {
            _points = (arr || []).filter(function (p) { return p && p.ready && typeof p.lat === 'number' && typeof p.lon === 'number'; });
            _points.forEach(function (p) { p.rg = regionOf(p.lat, p.lon); _byKey[_key(p.lat, p.lon)] = p; });
            return _points;
        }).catch(function () { _points = null; _loading = null; return []; });   // 서버 오류면 굳히지 않는다 — 다음에 켤 때 다시 받는다
        return _loading;
    }
    /** 한 해의 지점 파일 → {YYYYMMDD: 줄}. 없거나 실측 대기(rows=null)면 null. [연계] → GET tide_data/points_<연도>/p/<id>.json */
    function _file(year, id) {
        var k = year + ':' + id;
        if (!_files[k]) {
            _files[k] = fetch('tide_data/points_' + year + '/p/' + id + '.json')
                .then(function (r) { return r.ok ? r.json() : null; })
                .then(function (j) {
                    if (!j || !Array.isArray(j.rows)) return null;
                    var m = {}; j.rows.forEach(function (row) { m[row.date] = row; }); return m;
                })
                .catch(function () { delete _files[k]; return null; });
        }
        return _files[k];
    }
    /** 여러 날짜의 줄을 해를 넘겨 모은다. 예: _rows(511, [20261231, 20270101]) → {20261231:{…}, 20270101:{…}} */
    function _rows(id, dates) {
        var years = {};
        dates.forEach(function (di) { var y = Math.floor(di / 10000); if (YEARS.indexOf(y) >= 0) years[y] = true; });
        var ys = Object.keys(years);
        return Promise.all(ys.map(function (y) { return _file(+y, id); })).then(function (maps) {
            var out = {};
            maps.forEach(function (m) { if (m) for (var d in m) out[d] = m[d]; });
            return out;
        });
    }

    /**
     * 바텀시트가 연 좌표가 조석 지점이면 그 지점. 지점 목록을 아직 안 받았으면 null(평소대로 TideBED 로 간다).
     * 예: pointAt(34.483333, 126.066667) → {id:511, name:'가사도', …}
     * [연계] ← ocean_bottom_sheet3.js OS.fetchTideForSheet
     */
    function pointAt(lat, lon) {
        var k = _key(lat, lon);
        if (_active && _key(_active.lat, _active.lon) === k) return _active;
        return _byKey[k] || null;
    }

    /**
     * 그 날의 조석(어제·오늘·내일) — 바텀시트 조석 칸용. 오늘 줄이 없으면 null(시트는 평소 길로 간다).
     * 예: dayData(pt, new Date(2026, 11, 5)) → Promise<{today, yesterday, tomorrow}>
     * @param {object} pt - pointAt() 결과 @param {Date} dateObj - 시트가 보는 날(기기 날짜) @returns {Promise<object|null>}
     */
    function dayData(pt, dateObj) {
        var di = dateObj.getFullYear() * 10000 + (dateObj.getMonth() + 1) * 100 + dateObj.getDate();
        var ds = [_shift(di, -1), di, _shift(di, 1)];
        return _rows(pt.id, ds).then(function (m) {
            if (!m[di]) return null;
            var pack = function (d) {
                if (!m[d]) return null;
                var o = toSheetDay(m[d]); o.pointId = pt.id; o.pointName = pt.name; o.pointLat = pt.lat; o.pointLon = pt.lon; return o;
            };
            return { yesterday: pack(ds[0]), today: pack(di), tomorrow: pack(ds[2]) };
        });
    }

    /** 한국 날짜의 오늘 YYYYMMDD. 예: 2026-12-05 23:30 KST → 20261205 */
    function _todayKst() {
        var d = new Date(Date.now() + 9 * 3600000);
        return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
    }
    /**
     * 30일 표의 줄들 — 날짜·월령(음력)·물때·만조·간조. 자료 없는 날은 high/low 가 null.
     * 예: table30(pt, 20261205) → Promise<[{date:20261205, wd:'토', lunar:'10.27', mul:'4물', high:[…], low:[…]}, …]>
     * @param {object} pt @param {number} from - YYYYMMDD @returns {Promise<Array>}
     */
    function table30(pt, from) {
        var ds = []; for (var i = 0; i < 30; i++) ds.push(_shift(from, i));
        return _rows(pt.id, ds).then(function (m) {
            return ds.map(function (di) {
                var y = Math.floor(di / 10000), mo = Math.floor(di / 100) % 100, d = di % 100;
                var noonKst = new Date(Date.UTC(y, mo - 1, d, 3));   // 한국 정오 — computeMulddae 가 한국 날짜로 읽는다
                var lm = /(\d+)월\s+(\d+)일$/.exec((typeof getLunarDate === 'function' && getLunarDate(y, mo, d)) || '');
                var mul = (typeof computeMulddae === 'function') ? computeMulddae(null, null, null, null, noonKst, pt.lat, pt.lon) : null;
                var ev = m[di] ? _events(m[di]) : null;
                return {
                    date: di, wd: '일월화수목금토'.charAt(new Date(Date.UTC(y, mo - 1, d)).getUTCDay()),
                    lunar: lm ? (lm[1] + '.' + lm[2]) : '', mul: mul ? mul.label : '',
                    high: ev ? ev.high : null, low: ev ? ev.low : null
                };
            });
        });
    }

    // ── 지도 ──────────────────────────────────────────────────────────────

    /** 점들의 볼록 껍질(투영 좌표). 예: _hull([[0,0],[2,0],[1,1],[1,3]]) → [[0,0],[2,0],[1,3]] */
    function _hull(pts) {
        var p = pts.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
        if (p.length < 3) return p;
        var cross = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
        var lo = [], up = [], i;
        for (i = 0; i < p.length; i++) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p[i]) <= 0) lo.pop(); lo.push(p[i]); }
        for (i = p.length - 1; i >= 0; i--) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p[i]) <= 0) up.pop(); up.push(p[i]); }
        lo.pop(); up.pop();
        return lo.concat(up);
    }
    /** '#1e88e5' → 'rgba(30,136,229,a)' */
    function _rgba(hex, a) { var n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }

    /** 구역·지점·이름 레이어를 만든다(처음 켤 때 한 번). [연계] → window.getOceanMap (ocean_map.js) */
    function _build() {
        var regions = REPS.map(function () { return []; }), near = REPS.map(function () { return []; });
        var ptFeats = _points.map(function (p) {
            var c = ol.proj.fromLonLat([p.lon, p.lat]);
            regions[p.rg].push(c);
            if (_km(p.lat, p.lon, REPS[p.rg][1], REPS[p.rg][2]) <= SHAPE_KM) near[p.rg].push(c);
            var f = new ol.Feature({ geometry: new ol.geom.Point(c) });
            f.set('tidePoint', p);
            return f;
        });
        var rgFeats = [];
        regions.forEach(function (cs, i) {
            if (!cs.length) return;
            var shape = near[i].length >= 3 ? near[i] : cs;
            var h = _hull(shape), poly = h.length >= 3 ? new ol.geom.Polygon([h.concat([h[0]])]) : null;
            var cx = 0, cy = 0; shape.forEach(function (c) { cx += c[0]; cy += c[1]; });
            if (poly) { var fp = new ol.Feature({ geometry: poly }); fp.set('tideRegion', i); rgFeats.push(fp); }
            var fl = new ol.Feature({ geometry: new ol.geom.Point([cx / shape.length, cy / shape.length]) });
            fl.set('tideRegion', i); fl.set('label', REPS[i][0] + '\n' + cs.length + '곳');
            rgFeats.push(fl);
        });
        var rgStyle = function (f) {
            var col = COLORS[f.get('tideRegion') % COLORS.length];
            if (f.getGeometry().getType() === 'Polygon') {
                return new ol.style.Style({ fill: new ol.style.Fill({ color: _rgba(col, 0.18) }), stroke: new ol.style.Stroke({ color: _rgba(col, 0.9), width: 2 }) });
            }
            return new ol.style.Style({ text: new ol.style.Text({
                text: f.get('label'), font: 'bold 12px sans-serif', textAlign: 'center',
                fill: new ol.style.Fill({ color: '#fff' }), stroke: new ol.style.Stroke({ color: col, width: 4 })
            }) });
        };
        var ptStyleCache = {};
        var ptStyle = function (f) {
            var rg = f.get('tidePoint').rg;
            return ptStyleCache[rg] || (ptStyleCache[rg] = new ol.style.Style({ image: new ol.style.Circle({
                radius: 4.5, fill: new ol.style.Fill({ color: COLORS[rg % COLORS.length] }), stroke: new ol.style.Stroke({ color: '#fff', width: 1.5 })
            }) }));
        };
        var nameStyle = function (f) {
            return new ol.style.Style({ text: new ol.style.Text({
                text: f.get('tidePoint').name, font: '12px sans-serif', offsetY: -12,
                fill: new ol.style.Fill({ color: '#0d1b3e' }), stroke: new ol.style.Stroke({ color: '#fff', width: 3 })
            }) });
        };
        var ptSrc = new ol.source.Vector({ features: ptFeats });
        _regionLayer = new ol.layer.Vector({ source: new ol.source.Vector({ features: rgFeats }), style: rgStyle, maxZoom: REGION_MAX_ZOOM, zIndex: 125, declutter: true, visible: false });
        _pointLayer = new ol.layer.Vector({ source: ptSrc, style: ptStyle, minZoom: REGION_MAX_ZOOM, zIndex: 126, visible: false });
        _nameLayer = new ol.layer.Vector({ source: ptSrc, style: nameStyle, minZoom: NAME_MIN_ZOOM, zIndex: 127, declutter: true, visible: false });
        _map.addLayer(_regionLayer); _map.addLayer(_pointLayer); _map.addLayer(_nameLayer);
    }
    function _setVisible(v) { [_regionLayer, _pointLayer, _nameLayer].forEach(function (l) { if (l) l.setVisible(v); }); }

    /** 켜짐 상태를 지도에 반영한다 — 지도·목록이 늦게 준비되면 준비된 뒤에. */
    function _apply() {
        if (!_on) { _setVisible(false); return; }
        loadIndex().then(function (pts) {
            if (!_on || !pts.length) return;
            var tries = 0;
            (function wait() {
                _map = _map || (typeof window.getOceanMap === 'function' && window.getOceanMap());
                if (!_map) { if (tries++ < 60) setTimeout(wait, 500); return; }
                if (!_regionLayer) _build();
                _setVisible(_on);
            })();
        });
    }

    /**
     * 지도 클릭 — 지점이면 바텀시트, 구역이면 그 구역으로 확대. 처리했으면 true.
     * [연계] ← ocean_map.js handleMapClick (기상부이 처리 앞)
     * @param {ol.Map} map @param {object} evt - ol 클릭 이벤트 @returns {boolean}
     */
    function tryHandleMapClick(map, evt) {
        if (!_on || !_regionLayer) return false;
        var best = null, bd = Infinity, region = null;
        map.forEachFeatureAtPixel(evt.pixel, function (f, layer) {
            if (layer === _pointLayer && _pointLayer.isVisible()) {
                var px = map.getPixelFromCoordinate(f.getGeometry().getCoordinates());
                var d = px ? Math.hypot(px[0] - evt.pixel[0], px[1] - evt.pixel[1]) : 99;
                if (d < bd) { bd = d; best = f; }
            } else if (layer === _regionLayer && _regionLayer.isVisible() && f.get('tideRegion') != null && region == null) {
                region = f.get('tideRegion');
            }
        }, { hitTolerance: 8 });
        if (best) {
            var p = best.get('tidePoint');
            _active = p;
            if (typeof window.showOceanBottomSheet === 'function') window.showOceanBottomSheet(p.lat, p.lon, { tidePoint: p });
            return true;
        }
        if (region != null) {
            var cs = _points.filter(function (p) { return p.rg === region; }).map(function (p) { return ol.proj.fromLonLat([p.lon, p.lat]); });
            var ext = ol.extent.boundingExtent(cs), view = map.getView(), size = map.getSize() || [400, 700];
            var z = view.getZoomForResolution(view.getResolutionForExtent(ext, [size[0] * 0.8, size[1] * 0.6]));
            view.animate({ center: ol.extent.getCenter(ext), zoom: Math.min(11, Math.max(REGION_MAX_ZOOM + 0.6, z)), duration: 500 });
            return true;
        }
        return false;
    }

    // ── 30일 물때 창 ──────────────────────────────────────────────────────

    function _esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function close30() {
        var m = document.getElementById('tp30-modal');
        if (m) m.style.display = 'none';
        if (window.PopupStack) window.PopupStack.remove('tp30');
    }
    /**
     * 「30일 물때」 창을 연다 — 오늘(한국 날짜)부터 30일.
     * 예: open30(511) → 가사도 12/05~01/03 표
     * [연계] ← 조석 칸의 .tp-30d-btn(ocean_bottom_sheet3.js 가 그린다) / → window.PopupStack
     * @param {number} id - 지점 id
     */
    // ── 조석 칸 「조차」·「조류」 줄 (사용자 확정 2026-12-05) ─────────────────
    //  「조차로 하고, 그 영역을 눌렀을 때 설명이 나왔으면 좋겠어. 쉬운 설명이,」 · 「조류시각 넣는게 좋겠어 안 처럼」
    //  두 줄 모두 누르면 쉬운 설명이 펼쳐진다(.tp-info-row → .tp-open).

    var CUR_TTL = 10 * 60000;   // 조류 줄 다시 받는 간격 — 서버가 30분마다 새 예측을 받고, 오늘은 지난 시간이 빠진다
    var _cur = {};              // 'id:YYYYMMDD' → {at, html} | {at, wait:true}

    var FLOW_TIP = '조차는 하루 중 <b>가장 높은 물(만조)과 가장 낮은 물(간조)의 높이 차이</b>예요.' +
        '<br>앞뒤 15일 가운데 차이가 가장 큰 날(사리 무렵)을 100%, 가장 작은 날(조금 무렵)을 0%로 놓고 오늘이 어디쯤인지 보여 줘요.' +
        '<br>100%에 가까울수록 물이 많이 빠지고 많이 들어와요. 물살도 대체로 세져요.' +
        '<br>이 숫자는 그날 이 바다의 「물 기운」이에요. 지금 이 자리에서 물이 어느 쪽으로 얼마나 빨리 흐르는지는 아래 「조류」를 보세요.';
    var CUR_TIP = '조류는 <b>물이 흘러가는 방향과 빠르기</b>예요.' +
        '<br><b>정조</b>는 흐름이 가장 약해지는 때(흐르는 방향이 바뀌는 무렵), <b>가장 셈</b>은 가장 빨리 흐르는 때예요. 방향은 물이 흘러가는 쪽이에요.' +
        '<br>국립해양조사원 예측을 1시간 간격으로 본 값이라 시각은 대략(약)이에요. 예측은 지금부터 3일까지만 있어서 오늘은 지금 이후만 보여요.' +
        '<br>예측 칸은 바다 위에 있어서, 이 지점에서 가장 가까운 칸의 값을 보여 줘요(떨어진 거리는 위에 적혀 있어요).';

    /** 0~100% → 쉬운 말. 예: _flowWord(43) → '중간' */
    function _flowWord(f) { return f >= 67 ? '사리 쪽' : f <= 33 ? '조금 쪽' : '중간'; }

    /**
     * 조차 줄 HTML(막대 + % + 쉬운 말, 누르면 설명). flow 가 없으면 ''.
     * 예: flowRowHtml({flow:43, range:183}) → '<div class="tp-info-row tp-flow">…43% 중간…</div>'
     * @param {object} data - dayData 의 today @returns {string}
     */
    function flowRowHtml(data) {
        if (!data || data.flow == null) return '';
        var f = Math.max(0, Math.min(100, +data.flow));
        return '<div class="tp-info-row tp-flow" role="button" tabindex="0">' +
            '<div class="tp-row-main"><span class="tp-row-label">조차</span>' +
            '<span class="tp-flow-bar"><span class="tp-flow-fill" style="width:' + f + '%"></span></span>' +
            '<span class="tp-flow-val">' + f + '% ' + _flowWord(f) + '</span>' +
            '<i class="fa-solid fa-circle-info tp-row-i"></i></div>' +
            '<div class="tp-row-tip">' + (data.range != null ? '이날 조차 <b>' + (+data.range) + ' cm</b> · ' : '') +
            '<span class="tp-flow-scale">조금 0% ↔ 100% 사리</span><br>' + FLOW_TIP + '</div></div>';
    }

    /** 시각 0~23 → '약 07:00' 꼴의 'HH:00' */
    function _hh(h) { return (h < 10 ? '0' : '') + h + ':00'; }

    /**
     * 서버 응답 → 조류 줄 안쪽 HTML. 예: _curBody({hours:[…], slack:[{h:6}], peak:[{h:9,s:.49,d:22}], km:7.9}, 20261206)
     * @param {object} j - /api/ocean/khoa-stream-day 응답 @param {number} date - YYYYMMDD @returns {string}
     */
    function _curBody(j, date) {
        if (!j || !j.success) return '<span class="tp-na">조류 예측을 불러오지 못했어요</span>';
        if (!j.hours || !j.hours.length) return '<span class="tp-na">이 날은 조류 예측이 없어요 (지금부터 3일까지만)</span>';
        var OS = window.OceanSheet || {}, kts = !!(OS.state && OS.state.useKts);
        var dir = function (d) { return typeof OS.windDirToText === 'function' ? OS.windDirToText(d) : ''; };
        var spd = function (s) { return kts ? (s * 1.944).toFixed(1) + ' kts' : (+s).toFixed(1) + ' m/s'; };
        var from = j.hours[0].h, partial = from > 0 && date === _todayKst();
        var slack = (j.slack || []).map(function (p) { return '<b>' + _hh(p.h) + '</b>'; }).join(' · ');
        var peak = (j.peak || []).map(function (p) { return '<b>' + _hh(p.h) + '</b> ' + spd(p.s) + ' ' + dir(p.d); }).join(' · ');
        return '<div>정조 ' + (slack ? '약 ' + slack : '<span class="tp-na">이 시간 안에 없음</span>') + '</div>' +
            '<div>가장 셈 ' + (peak ? '약 ' + peak : '<span class="tp-na">이 시간 안에 없음</span>') + '</div>' +
            '<div class="tp-cur-sub">' + (partial ? _hh(from) + ' 이후 예측' : '') +
            (partial && j.km != null ? ' · ' : '') + (j.km != null ? '약 ' + j.km + 'km 떨어진 예측 칸 기준' : '') + '</div>';
    }

    /**
     * 조류 줄 HTML. 받아 둔 것이 있으면 바로, 없으면 「불러오는 중」을 그리고 받으러 간다(받으면 그 자리를 채운다).
     * 예: currentRowHtml({pointId:511, pointLat:34.7, pointLon:126.3, requestDate:20261206})
     * @param {object} data - dayData 의 today @returns {string}
     * [연계] → GET /api/ocean/khoa-stream-day (routes/ocean1.js · services/tidal_current_day.js)
     */
    function currentRowHtml(data) {
        if (!data || data.pointLat == null || !data.requestDate) return '';
        var k = data.pointId + ':' + data.requestDate, c = _cur[k];
        if (!c || Date.now() - c.at > CUR_TTL) {
            c = _cur[k] = { at: Date.now(), wait: true };
            fetch('/api/ocean/khoa-stream-day?lat=' + data.pointLat + '&lon=' + data.pointLon + '&date=' + data.requestDate)
                .then(function (r) { return r.ok ? r.json() : null; }, function () { return null; })
                .then(function (j) {
                    var html = _curBody(j, data.requestDate);
                    if (j && j.success) _cur[k] = { at: Date.now(), html: html }; else delete _cur[k];   // 실패는 담아 두지 않는다 — 다음에 다시 받는다
                    var els = document.querySelectorAll('.tp-cur-body[data-k="' + k + '"]');
                    for (var i = 0; i < els.length; i++) els[i].innerHTML = html;
                });
        }
        return '<div class="tp-info-row tp-cur" role="button" tabindex="0">' +
            '<div class="tp-row-main"><span class="tp-row-label">조류</span>' +
            '<div class="tp-cur-body" data-k="' + k + '">' + (c.html || '<span class="tp-na">조류 불러오는 중…</span>') + '</div>' +
            '<i class="fa-solid fa-circle-info tp-row-i"></i></div>' +
            '<div class="tp-row-tip">' + CUR_TIP + '</div></div>';
    }

    /**
     * 조석 칸에 끼울 「조차」+「조류」 줄. 지점(dayData)일 때만 ocean_bottom_sheet3.js renderTideData 가 부른다.
     * 예: sheetRowsHtml(today) → '<div class="tp-info-row tp-flow">…</div><div class="tp-info-row tp-cur">…</div>'
     * @param {object} data @returns {string}
     */
    function sheetRowsHtml(data) { return flowRowHtml(data) + currentRowHtml(data); }

    function open30(id) {
        var pt = (_points || []).filter(function (p) { return p.id === id; })[0];
        if (!pt) return;
        var m = document.getElementById('tp30-modal');
        if (!m) {
            m = document.createElement('div');
            m.id = 'tp30-modal'; m.className = 'tp30-modal';
            m.innerHTML = '<div class="tp30-box"><div class="tp30-head"><span class="tp30-title"></span>' +
                '<button type="button" class="tp30-close" aria-label="닫기">×</button></div><div class="tp30-body"></div></div>';
            m.addEventListener('click', function (e) { if (e.target === m || e.target.closest('.tp30-close')) close30(); });
            document.body.appendChild(m);
        }
        m.querySelector('.tp30-title').textContent = pt.name + ' · 30일 물때';
        var body = m.querySelector('.tp30-body');
        body.innerHTML = '<div class="tp30-wait">불러오는 중…</div>';
        m.style.display = 'flex';
        if (window.PopupStack) window.PopupStack.push('tp30', close30);
        if (typeof window.trackUsage === 'function') window.trackUsage('ocean.tide_points_30d');
        var today = _todayKst(), my = ++_seq30;
        table30(pt, today).then(function (rows) {
            if (my !== _seq30) return;
            var cell = function (a) { return (a == null || !a.length) ? '<span class="tp30-na">-</span>' : a.map(_esc).join('<br>'); };
            var html = '<table class="tp30-table"><thead><tr><th>날짜</th><th>월령</th><th>물때</th><th>만조</th><th>간조</th></tr></thead><tbody>';
            rows.forEach(function (r) {
                var mo = Math.floor(r.date / 100) % 100, d = r.date % 100;
                var cls = (r.date === today ? 'tp30-today ' : '') + (r.wd === '일' ? 'tp30-sun' : r.wd === '토' ? 'tp30-sat' : '');
                html += '<tr class="' + cls + '"><td>' + mo + '/' + d + '<span class="tp30-wd">(' + r.wd + ')</span></td>' +
                    '<td>' + _esc(r.lunar) + '</td><td>' + _esc(r.mul) + '</td><td>' + cell(r.high) + '</td><td>' + cell(r.low) + '</td></tr>';
            });
            html += '</tbody></table><div class="tp30-note">월령 = 음력 날짜 · 괄호 안 = 높이(cm) · 미리 계산한 예측값</div>';
            body.innerHTML = html;
        });
    }

    // ── 숨은 원래 버튼 ────────────────────────────────────────────────────

    function _bind() {
        var btn = document.getElementById('ocean-tide-points-toggle-btn');
        if (!btn || btn.__tpBound) return;
        btn.__tpBound = true;
        try { _on = localStorage.getItem(LS_ON) === 'true'; } catch (e) { _on = false; }
        btn.classList.toggle('active', _on);
        btn.addEventListener('click', function () {
            _on = !_on;
            btn.classList.toggle('active', _on);
            try { localStorage.setItem(LS_ON, String(_on)); } catch (e) { /* 저장이 안 돼도 화면은 그대로 돈다 */ }
            _apply();
        });
        if (_on) _apply();
        // 해양안전 화면에서 되살린 켜짐을 잠시 끈다(life_safety.js — 기상부이와 같은 처리)
        if (typeof window._lsSuspendLateOverlay === 'function') window._lsSuspendLateOverlay(btn);
    }
    document.addEventListener('click', function (e) {
        var b = e.target && e.target.closest && e.target.closest('.tp-30d-btn');
        if (b) { e.stopPropagation(); open30(+b.getAttribute('data-id')); return; }
        var row = e.target && e.target.closest && e.target.closest('.tp-info-row');   // 조차·조류 줄 — 누르면 쉬운 설명을 펼친다/접는다
        if (row) { e.stopPropagation(); row.classList.toggle('tp-open'); }
    });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _bind); else _bind();

    window.TidePoints = {
        isOn: function () { return _on; },
        loadIndex: loadIndex, pointAt: pointAt, dayData: dayData, table30: table30, open30: open30, close30: close30,
        sheetRowsHtml: sheetRowsHtml,
        tryHandleMapClick: tryHandleMapClick,
        // 시험용(local_server/scripts/test_tide_points_layer.js)
        _t: { regionOf: regionOf, toSheetDay: toSheetDay, events: _events, shift: _shift, hull: _hull, REPS: REPS, curBody: _curBody, flowRowHtml: flowRowHtml }
    };
})();
