/**
 * ============================================================================
 * 파일명: client/js/ocean-map/layers/tide_points_layer.js
 * 역할  : 해양종합정보 [전체 메뉴] > 해양기상정보 > 「조석」 스위치.
 *         켜면 보던 배경지도 위에(2026-12-12 사용자 「조석을 켜도 평소 지도 그대로」 — 그 전에는 해안도로 바꿨다) 바다타임 지점(약 1,560곳)을 21개 구역 말풍선(「목포 192곳」)으로 보여 주고,
 *         구역을 누르거나 확대하면 지점 말풍선이 나온다. 가까운 지점은 「○○ 등 N개소」로 묶이고 누르면 확대되며 풀린다.
 *         즐겨찾기한 지점(바텀시트 ☆)은 노란 ★ 말풍선으로 묶이지 않고 언제나(전국 화면에서도) 따로 보인다.
 *         지점 말풍선을 누르면 바텀시트가 열리고
 *         조석 칸은 미리 만들어 둔 지점 파일(client/tide_data/points_<연도>/p/<id>.json)로 바로 채운다.
 *         조석 칸 아래 「월별 물때」 버튼은 그 달의 일·월령·물때·만조·간조 창을 띄운다([<] N월 [>] 로 넘기고, 줄을 누르면 그날 조차·조류가 펼쳐진다).
 *         그 위에 「조차」(그날 물 기운 % 게이지) 영역과 「조류」(정조·최강 유속) 영역을 붙이고, i 를 누르면 쉬운 설명 팝업이 뜬다.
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
 *  (같은 날 이어서) 월별 물때 · 출처 뱃지 · [위·경도] · 「정조/최강 유속」 · 15km 넘으면 조류 숨김 — 아래 「조석 칸 … 월별 물때 창」 절 머리에 원문
 *  「그리고 위경도를 빼줘.」(2026-12-05, 월별 물때 창 화면을 보여 주며) → [위·경도] 버튼·도분초 줄을 뺐다
 *  「여기도 빼주고 이것을 이미지 2의 오른쪽에 딱 뱃지를 오른쪽 정렬해서 붙여줘」(월별 창 출처 뱃지 · 바텀시트 「한림항 (4물)」 줄)
 *    → 출처 뱃지는 월별 창에서 빼고 바텀시트 조석 칸 제목 줄 오른쪽 끝으로 옮겼다(srcBadgeHtml)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : ocean-map/map/ocean_map.js(window.getOceanMap) · tide.js(getLunarDate·computeMulddae) ·
 *                    core/backbutton.js(window.PopupStack — 뒤로가기로 월별 창 닫기) ·
 *                    shared/ui/ui_modal.js(window.showSeagnalModal — i 팝업) · shared/ui/text_fit.js(textFitInfo — 팝업 줄 정렬) ·
 *                    ocean-map/bottom-sheet/ocean_bottom_sheet1.js(window.showOceanBottomSheet)
 *  - 자료         : GET tide_data/points_2027/index.json(지점 목록) · tide_data/points_<연도>/p/<id>.json(날짜별 고조·저조·조차)
 *  - 서버 API      : GET /api/ocean/khoa-stream-day(조류 하루치 정조·가장 셈 — routes/ocean1.js · services/tidal_current_day.js)
 *  - 마크업        : index2.html #ocean-tide-points-toggle-btn(숨은 원래 버튼 — 사이드바 스위치가 대신 누른다)
 *  - 나를 쓰는 곳  : ocean-map/menu/ocean_menu.js(SWITCHES.tide) · ocean-map/map/ocean_map.js handleMapClick(tryHandleMapClick) ·
 *                    tide-widget/(홈 화면 조석 위젯 — favIds·monthRows·startPick, 즐겨찾기가 바뀌면 'tidepoints:fav' 신호를 낸다) ·
 *                    ocean-map/cctv/ocean_cctv.js(바텀시트 ☆ — 조석 지점 시트면 isFav·toggleFav) ·
 *                    ocean-map/bottom-sheet/ocean_bottom_sheet3.js(fetchTideForSheet → pointAt·dayData · sheetRowsHtml · 「월별 물때」 버튼 표시)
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
    var REGION_MAX_ZOOM = 9.5;   // 이보다 멀면 구역 말풍선, 가까우면 지점·묶음 말풍선
    var LS_FAV = 'seagnal_tide_fav_v1';
    var LS_FAVONLY = 'seagnal_tide_favonly_v1';   // 「즐겨찾기만 보기」 켬('1')/끔   // 즐겨찾기한 지점 id 목록(기기 저장소) — 해양종합정보 위치 즐겨찾기(하단 줄)와 따로 둔다
    // [2026-12-11 글자 크기 설정] 이 값은 「작게」(배율 1) 기준이다 — 실제로는 _groupPx() 가 MapFont 배율을 곱해 쓴다.
    //   말풍선 좌우 여백을 절반(9 → 4.5)으로 줄이면서 가로를 92 → 88 로 좁혔다(사용자 「여백을 반으로 줄이면 좀 여유가 있지 않을까 ?」).
    //   2026-12-11 실측(지도 화면 30장 = 확대 10~13.5 × 연안 6곳, 440점 폭, 화면 안 말풍선끼리 겹치는 쌍 / 말풍선 수 · 작게/보통/크게):
    //     종전(92·여백 9, 글자 고정) 37쌍/416개 → 83: 40/441 · 40/397 · 31/347 → **88: 34/433 · 35/384 · 24/337** → 92: 30/416 · 28/376 · 24/331
    //     88 이 종전보다 덜 겹치면서 따로 보이는 말풍선은 더 많다. (묶음 말풍선은 평균 자리에 서고 이름 길이가 제각각이라 0쌍은 아니다 — 종전부터 그랬다)
    var GROUP_PX = [88, 34];     // 말풍선 하나가 차지하는 화면 크기(가로·세로 화면점) — 이 안에 드는 지점은 한 묶음. 없으면 말풍선이 서로 덮어 못 누른다
    var SPLIT_ZOOM = 14.5;       // 이보다 가까우면 거리로 묶지 않는다 — 없으면 같은 좌표 지점 묶음은 눌러도 끝없이 확대만 된다(여기부터는 눌러서 펼친다)
    var FAV_TAP_ZOOM = 12;       // 멀리서 즐겨찾기를 눌렀을 때 맞추는 축척 — 주변 지점 말풍선이 보이기 시작하는 정도(지도 최대는 15)
    var FAV_TAP_MS = 1400;       // 그 확대에 걸리는 시간 — 0.5초는 너무 빨랐다(사용자 2026-12-05 「확대되는 속도를 늦춰줘 너무 빨라.」)
    var SPREAD_LIFT = 20;        // 펼친 말풍선을 띄우는 높이(화면점) — 그만큼 꼬리가 길어져 같은 자리를 가리킨다
    var SPREAD_GAP = 6;          // 펼친 말풍선 사이 틈
    var SHAPE_KM = 60;           // 구역 말풍선 자리는 대표항 60km 안 지점의 가운데 — 백령도·이어도·독도 같은 먼 섬이 자리를 끌고 가지 않게(소속은 그대로)

    var _on = false, _map = null, _points = null, _byKey = {}, _loading = null;
    var _regionLayer = null, _bubbleLayer = null, _favLayer = null, _fav = null, _lastRes = null, _spread = null;
    var _files = {};     // '2027:511' → Promise<rows 지도 {date: row}|null>
    var _active = null;  // 마지막으로 누른 지점 — 같은 좌표에 지점이 둘 이상(19묶음 39곳)이라 좌표만으론 못 가린다(독립 검토 2026-12-05)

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
                .then(function (r) { if (r.status >= 500) throw new Error('HTTP ' + r.status); return r.ok ? r.json() : null; })   // 서버 오류는 굳히지 않는다 — 다음에 다시 받는다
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
    // ── 지도 — 말풍선(사용자 확정 2026-12-05 밤 — 시안에서 「1-A 2-C 3-A」 선택) ─────────────────────
    //  원문: 「텍스트와 작은 점만 있다보니 누르기가 쉽지않아 특히 손으로 누르기는. 따라서 약간 이런 말풍선 느낌으로 되어있고
    //   그 말풍선을 누르면 해당 바텀시트가 열렸으면 좋겠고, 너무 많은 말풍선이 나오면 지저분하잖아 ?
    //   그래서 불부기도 등 0개소 이렇게 말풍선을 만들어서 그것을 누르면 확대되면서 다양하게 보일 수 있도록 했으면 좋겠어.」
    //  「특히 즐겨찾기를 하면 즐겨찾기한 말풍선은 무조건 묶이지 않고 화면에 표출되어야 하고, 인근에 즐겨찾기한것이
    //   근접위치에 다수라도 각각 표출되었으면 좋겠어.」 · 「조석에서 즐겨찾기한 위치는 하단에 나오는 것이 아니라 지도에 표시되도록 해줘.」 ·
    //  「말풍선 색을 좀 밝은 색으로 하는게 좋겠어.」 · (구역 색) 「뭔가 엉성한데 ? 다른 안을 제시해봐」 → 2-C 테두리 없이 말풍선만
    //  즐겨찾기는 바텀시트 ☆ 로 켜고 끈다(사용자 「맞아」) — ocean_cctv.js 의 ☆ 처리가 조석 지점 시트일 때 isFav·toggleFav 를 부른다.

    /** 말풍선 색(3-A 흰색 · 묶음은 옅은 파랑 · 즐겨찾기는 노랑 · 구역은 흰색) — [바탕, 테두리, 글자] */
    var SKIN = { pt: ['#ffffff', '#2f6fc2', '#12305c'], grp: ['#e6f1ff', '#2f6fc2', '#12305c'], fav: ['#fff3bf', '#e0a100', '#5a3d00'], rg: ['#ffffff', '#2f6fc2', '#12305c'] };

    /** 즐겨찾기 지점 id 모음 {id:true} — 기기 저장소에서 한 번 읽는다 */
    function _favLoad() {
        if (_fav) return _fav;
        _fav = {};
        try { (JSON.parse(localStorage.getItem(LS_FAV) || '[]') || []).forEach(function (id) { _fav[id] = true; }); } catch (e) { _fav = {}; }
        return _fav;
    }
    /** 그 지점이 즐겨찾기인가. 예: isFav(511) → false  [연계] ← ocean_cctv.js _updateSheetFavButton */
    function isFav(id) { return !!_favLoad()[id]; }
    /**
     * 즐겨찾기를 켜거나 끄고 지도 말풍선을 다시 그린다. 예: toggleFav(511) → true(켜짐)
     * [연계] ← ocean_cctv.js _onSheetFavBtnClick(조석 지점 시트의 ☆) — 화면 하단 즐겨찾기 줄에는 넣지 않는다(사용자 정정)
     * @param {number} id - 지점 id
     * @param {boolean} [draft] - true 면 지도에만 보이고 저장·알림은 하지 않는다 ← js/tide-widget/tide_widget_pick.js(여러 곳을 고르는 동안)
     * @returns {boolean} 바뀐 뒤 상태
     */
    function toggleFav(id, draft) {
        var f = _favLoad();
        if (f[id]) delete f[id]; else f[id] = true;
        if (draft) { _refreshBubbles(true); return !!f[id]; }
        try { localStorage.setItem(LS_FAV, JSON.stringify(Object.keys(f).map(Number))); } catch (e) { console.warn('[TidePoints] 즐겨찾기 저장 실패:', e); }
        // 마지막 즐겨찾기를 지웠는데 「즐겨찾기만 보기」가 켜져 있으면 지도가 텅 빈다 — 전체 보기로 돌린다
        if (_favOnlyLoad() && !favCount()) setFavOnly(false);
        _refreshBubbles(true);
        try { window.dispatchEvent(new CustomEvent('tidepoints:fav', { detail: { id: id } })); } catch (e2) { /* 옛 브라우저 — 앱으로 돌아올 때 위젯이 맞춰진다 */ }
        return !!f[id];
    }
    /** 즐겨찾기한 지점 id 목록. 예: favIds() → [72, 1211]  [연계] ← js/tide-widget/tide_widget_sync.js(홈 화면 위젯에 넘기기 위해) */
    function favIds() { return Object.keys(_favLoad()).map(Number); }
    /**
     * 즐겨찾기를 기기 저장소에서 다시 읽는다 — 홈 화면 위젯의 지도 창(다른 WebView)이 고친 것을 이 화면도 따라가게.
     * 없으면: 처음 읽은 목록(_fav)을 계속 들고 있다가 다음 ☆ 때 옛 목록으로 덮어써 위젯에서 추가한 지점이 사라진다.
     * [연계] ← js/tide-widget/tide_widget_sync.js(앱으로 돌아올 때)
     */
    function reloadFav() {
        _fav = null;
        if (_favOnlyLoad() && !favCount()) setFavOnly(false);   // toggleFav 와 같다 — 0곳인데 「즐겨찾기만 보기」면 지도가 텅 빈다
        _refreshBubbles(true);
    }
    /**
     * 위젯의 지도 창에서 쓴다 — 주어진 지도에 지점 말풍선을 늘 켜서 보인다. 앱 화면의 「조석」·「즐겨찾기만 보기」 저장값은 건드리지 않는다.
     * @param {ol.Map} map  [연계] ← js/tide-widget/tide_widget_pick.js
     */
    function startPick(map) { _map = map; _on = true; _favOnly = false; _apply(); }
    /** 즐겨찾기한 지점 수. 예: favCount() → 2  [연계] ← ocean_menu.js(0곳이면 「즐겨찾기만 보기」를 켜지 않는다) */
    function favCount() { return Object.keys(_favLoad()).length; }

    // ── 즐겨찾기만 보기 (사용자 확정 2026-12-05 — 시안 2-B 「전체 메뉴 안에 스위치」) ─────────────────
    //  원문: 「조석을 ON 하더라도 … 즐겨찾기한 부분만 지도에 표출하고 싶을 수 있잖아 ? 그래서 전체보는것과 즐찾 한 것만 보는 기능이 있었으면 좋겠는데」
    //  켜면 구역·지점·묶음 말풍선 레이어를 숨기고 ★ 레이어만 둔다. 상태는 기기에 기억한다(LS_FAVONLY).
    var _favOnly = null;
    function _favOnlyLoad() {
        if (_favOnly === null) { try { _favOnly = localStorage.getItem(LS_FAVONLY) === '1'; } catch (e) { _favOnly = false; } }
        return _favOnly;
    }
    /** 지금 「즐겨찾기만 보기」인가(즐겨찾기가 0곳이면 언제나 false — 빈 지도를 만들지 않는다). 예: isFavOnly() → false */
    function isFavOnly() { return _favOnlyLoad() && favCount() > 0; }
    /**
     * 「즐겨찾기만 보기」를 켜거나 끈다. 즐겨찾기가 0곳이면 켜지지 않는다. 예: setFavOnly(true) → true(켜짐) / 0곳이면 false
     * [연계] ← ocean_menu.js 「★ 즐겨찾기만 보기」 줄 / → 메뉴가 다시 그리도록 window 에 'tidepoints:favonly' 를 알린다
     * @param {boolean} v @returns {boolean} 바뀐 뒤 상태
     */
    function setFavOnly(v) {
        _favOnly = !!v && favCount() > 0;
        try { localStorage.setItem(LS_FAVONLY, _favOnly ? '1' : '0'); } catch (e) { /* 저장 못 해도 이번 화면에서는 동작 */ }
        if (_on) _setVisible(true);
        try { window.dispatchEvent(new CustomEvent('tidepoints:favonly')); } catch (e2) { /* 옛 브라우저 */ }
        return _favOnly;
    }

    /**
     * 화면에서 가까운 지점끼리 묶는다(즐겨찾기는 빼고). 목록 순서대로 보며, 먼저 생긴 묶음의 첫 지점에서 가로 GROUP_PX[0]·세로 GROUP_PX[1]
     * 화면점 안이면 그 묶음에 든다. 화면 범위와 무관하게 전체 지점으로 묶으므로 지도를 밀어도 묶음이 바뀌지 않는다(축척이 바뀔 때만 바뀐다).
     * 예: groupPoints([{id:1,mx:0,my:0},{id:2,mx:50,my:0},{id:3,mx:5000,my:0}], 1, {}) → [{pts:[1,2], x:25, y:0, rep:1}, {pts:[3], …}]
     * @param {Array<{id:number,mx:number,my:number}>} pts - 지점(mx·my = 지도 투영 좌표) @param {number} res - 화면점 하나의 지도 길이
     * @param {object} fav - {id:true} @returns {Array<{pts:Array, x:number, y:number, rep:object}>} rep = 묶음 가운데에서 가장 가까운 지점(묶음 이름)
     */
    function groupPoints(pts, res, fav) {
        var G = _groupPx(), gx = G[0] * res, gy = G[1] * res, out = [], cells = {};
        pts.forEach(function (p) {
            if (fav[p.id]) return;
            var cx = Math.floor(p.mx / gx), cy = Math.floor(p.my / gy), g = null, i, j, k, arr;
            for (i = -1; i <= 1 && !g; i++) for (j = -1; j <= 1 && !g; j++) {
                arr = cells[(cx + i) + ':' + (cy + j)];
                if (arr) for (k = 0; k < arr.length; k++) if (Math.abs(arr[k].sx - p.mx) < gx && Math.abs(arr[k].sy - p.my) < gy) { g = arr[k]; break; }
            }
            if (g) { g.pts.push(p); return; }
            g = { sx: p.mx, sy: p.my, pts: [p] }; out.push(g);
            (cells[cx + ':' + cy] = cells[cx + ':' + cy] || []).push(g);
        });
        out.forEach(function (g) {
            var x = 0, y = 0, bd = Infinity;
            g.pts.forEach(function (p) { x += p.mx; y += p.my; });
            g.x = x / g.pts.length; g.y = y / g.pts.length;
            g.pts.forEach(function (p) { var d = Math.abs(p.mx - g.x) + Math.abs(p.my - g.y); if (d < bd) { bd = d; g.rep = p; } });
        });
        return out;
    }

    /** 지도 글자 배율(설정 「글자 크기」). 예: 「크게」 → 1.25. [연계] js/shared/ui/map_font.js */
    function _fs() { return window.MapFont ? window.MapFont.scale() : 1; }
    /** 지금 글자 크기에서 말풍선 하나가 차지하는 화면 크기. 예: 「크게」 → [110, 42.5]. 글자가 커지면 말풍선도 커지므로 묶는 간격도 같이 넓힌다. */
    function _groupPx() { var k = _fs(); return [GROUP_PX[0] * k, GROUP_PX[1] * k]; }
    var _imgCache = {};
    /**
     * 말풍선 그림(둥근 네모 + 아래 꼬리). 같은 글·같은 종류는 한 번만 그린다.
     * 예: _bubble('불무기도', ' 등 5개소', 'grp') → {img: <canvas>, scale: 0.5}
     * @param {string} main - 굵은 글 @param {string} sub - 뒤에 붙는 가는 글('' 가능) @param {string} kind - SKIN 의 열쇠
     * @param {number} [dx] - 펼친 묶음: 말풍선을 지점에서 옆으로 옮기는 화면점(+ 오른쪽). 꼬리가 길어지고 기울어 지점을 가리킨다
     * @returns {{img:HTMLCanvasElement, scale:number, ax:number}} ax = 꼬리 끝의 그림 안 가로 자리(그림 화소)
     */
    function _bubble(main, sub, kind, dx) {
        dx = dx || 0;
        var K = _fs(), key = kind + '|' + main + '|' + sub + '|' + dx + '|' + K;   // 글자 크기가 바뀌면 새로 그린다
        if (_imgCache[key]) return _imgCache[key];
        var dpr = Math.min(3, Math.max(1, Math.round(window.devicePixelRatio || 1))), sk = SKIN[kind];
        var fam = '"Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif', fMain = 'bold ' + 12 * K + 'px ' + fam, fSub = 11 * K + 'px ' + fam;
        var cv = document.createElement('canvas'), c = cv.getContext('2d');
        c.font = fMain; var wm = c.measureText(main).width;
        c.font = fSub; var ws = sub ? c.measureText(sub).width : 0;
        var padX = 4.5 * K, h = Math.round(24 * K), tail = 7 + (dx ? SPREAD_LIFT : 0), w = Math.ceil(wm + ws + padX * 2), r = 8, o = 1;   // o = 테두리 두께만큼의 여백
        var tip = w / 2 - dx, left = Math.min(0, tip - 1), right = Math.max(w, tip + 1);   // tip = 꼬리 끝(지점 자리) — 말풍선 밖으로 나갈 수 있다
        cv.width = Math.ceil(right - left + o * 2) * dpr; cv.height = (h + tail + o * 2) * dpr;
        c.scale(dpr, dpr); c.translate(o - left, o);
        var mx = Math.max(r + 6, Math.min(w - r - 6, tip));   // 꼬리가 붙는 자리 — 말풍선 아랫변 안에서 지점에 가장 가까운 곳
        c.beginPath();
        c.moveTo(r, 0); c.lineTo(w - r, 0); c.quadraticCurveTo(w, 0, w, r); c.lineTo(w, h - r); c.quadraticCurveTo(w, h, w - r, h);
        c.lineTo(mx + 6, h); c.lineTo(tip, h + tail); c.lineTo(mx - 6, h);
        c.lineTo(r, h); c.quadraticCurveTo(0, h, 0, h - r); c.lineTo(0, r); c.quadraticCurveTo(0, 0, r, 0); c.closePath();
        c.shadowColor = 'rgba(10,30,60,0.28)'; c.shadowBlur = 2; c.shadowOffsetY = 1;
        c.fillStyle = sk[0]; c.fill();
        c.shadowColor = 'transparent';
        c.lineWidth = 1.5; c.strokeStyle = sk[1]; c.stroke();
        c.fillStyle = sk[2]; c.textBaseline = 'middle';
        c.font = fMain; c.fillText(main, padX, h / 2 + 0.5);
        if (sub) { c.font = fSub; c.fillText(sub, padX + wm, h / 2 + 0.5); }
        return (_imgCache[key] = { img: cv, scale: 1 / dpr, ax: (tip - left + o) * dpr });
    }
    var _styleCache = {};
    /** 말풍선 스타일 — 꼬리 끝이 지점 자리. dx = 펼친 묶음에서 옆으로 옮기는 화면점 */
    function _bubbleStyle(main, sub, kind, dx) {
        var key = kind + '|' + main + '|' + sub + '|' + (dx || 0) + '|' + _fs();
        if (_styleCache[key]) return _styleCache[key];
        var b = _bubble(main, sub, kind, dx);
        return (_styleCache[key] = new ol.style.Style({ image: new ol.style.Icon({ img: b.img, scale: b.scale, anchor: [b.ax, 1], anchorXUnits: 'pixels', anchorYUnits: 'fraction' }) }));
    }
    /** 레이어 공통 스타일 함수 — 피처에 적어 둔 글·종류로 말풍선을 고른다 */
    function _featStyle(f) { return _bubbleStyle(f.get('bMain'), f.get('bSub') || '', f.get('bKind'), f.get('bDx')); }
    function _feat(coord, main, sub, kind, props) {
        var f = new ol.Feature({ geometry: new ol.geom.Point(coord) });
        f.set('bMain', main); f.set('bSub', sub); f.set('bKind', kind);
        for (var k in props) f.set(k, props[k]);
        return f;
    }

    /** 구역·지점·즐겨찾기 레이어를 만든다(처음 켤 때 한 번). [연계] → window.getOceanMap (ocean_map.js) */
    function _build() {
        var regions = REPS.map(function () { return []; }), near = REPS.map(function () { return []; });
        _points.forEach(function (p) {
            var c = ol.proj.fromLonLat([p.lon, p.lat]);
            p.mx = c[0]; p.my = c[1];
            regions[p.rg].push(c);
            if (_km(p.lat, p.lon, REPS[p.rg][1], REPS[p.rg][2]) <= SHAPE_KM) near[p.rg].push(c);
        });
        var rgFeats = [];
        regions.forEach(function (cs, i) {
            if (!cs.length) return;
            var shape = near[i].length >= 3 ? near[i] : cs, cx = 0, cy = 0;
            shape.forEach(function (c) { cx += c[0]; cy += c[1]; });
            rgFeats.push(_feat([cx / shape.length, cy / shape.length], REPS[i][0], ' ' + cs.length + '곳', 'rg', { tideRegion: i, label: REPS[i][0] + '\n' + cs.length + '곳' }));
        });
        // 구역 말풍선은 멀 때만 · 지점/묶음 말풍선은 가까울 때만 · 즐겨찾기는 언제나(전국 화면에서도 — 사용자 「맞아」)
        _regionLayer = new ol.layer.Vector({ source: new ol.source.Vector({ features: rgFeats }), style: _featStyle, maxZoom: REGION_MAX_ZOOM, zIndex: 125, visible: false });
        _bubbleLayer = new ol.layer.Vector({ source: new ol.source.Vector(), style: _featStyle, minZoom: REGION_MAX_ZOOM, zIndex: 126, visible: false });
        _favLayer = new ol.layer.Vector({ source: new ol.source.Vector(), style: _featStyle, zIndex: 127, visible: false });
        _map.addLayer(_regionLayer); _map.addLayer(_bubbleLayer); _map.addLayer(_favLayer);
        _map.on('moveend', function () { if (_on) _refreshBubbles(false); });
        // 설정 「글자 크기」가 바뀌면 말풍선을 새 크기로 다시 그리고 다시 묶는다. [연계] js/shared/ui/map_font.js 'fontsizechange'
        window.addEventListener('fontsizechange', function () { if (_regionLayer) _regionLayer.changed(); _refreshBubbles(true); });
    }
    function _setVisible(v) {
        var all = v && !isFavOnly();   // 「즐겨찾기만 보기」면 구역·지점·묶음은 숨긴다
        if (_regionLayer) _regionLayer.setVisible(all);
        if (_bubbleLayer) _bubbleLayer.setVisible(all);
        if (_favLayer) _favLayer.setVisible(v);
    }

    /**
     * 지점·묶음·즐겨찾기 말풍선을 지금 축척에 맞게 다시 만든다. 축척이 그대로면 하지 않는다(force 면 한다 — 즐겨찾기가 바뀌었을 때).
     *  · SPLIT_ZOOM 보다 가까우면 묶지 않고 하나씩. 다만 같은 자리(화면 14점 안)에 겹치는 지점은 「○○ 등 N개소」로 남는다
     *    (같은 좌표 지점이 19묶음 39곳 — 사용자 2026-12-05 「이거는 묶으면 되는거 아니야 ? 등 0개소 처럼 말이야.」).
     *    그 묶음을 누르면 (지도 최대 15 까지) 확대되면서 지점마다 말풍선이 옆으로 나란히 펼쳐지고 꼬리가 길어져 같은 자리를 가리킨다(사용자 「같은자리 지점을 누르면 확대되면서 펼쳐지면 되는거잖아.」)
     *    — 같은 좌표라 확대만으로는 안 갈라지므로 화면에서 띄워 그린다(_spread = 펼친 묶음의 첫 지점 id).
     *  · 그보다 멀면 groupPoints 로 묶어 「○○ 등 N개소」
     */
    function _refreshBubbles(force) {
        if (!_map || !_bubbleLayer) return;
        var view = _map.getView(), res = view.getResolution(), z = view.getZoom();
        if (!force && res === _lastRes) return;
        _lastRes = res;
        var fav = _favLoad(), feats = [];
        // 다시 묶기 전에, 지점마다 '지금 어느 말풍선 자리에 있었는지' 적어 둔다 — 새 말풍선이 거기서 제자리로 움직이게(_glide)
        var was = {};
        _stopGlide();
        _bubbleLayer.getSource().getFeatures().forEach(function (f) {
            var c = f.getGeometry().getCoordinates(), p0 = f.get('tidePoint');
            (f.get('tideGroup') || (p0 ? [p0] : [])).forEach(function (q) { was[q.id] = c; });
        });
        _favLayer.getSource().clear();
        // 즐겨찾기 — 하나씩 언제나 보이되, 말풍선끼리 겹칠 만큼 가까우면 「★ ○○ 등 N개소」로 묶는다(사용자 2026-12-11 「묶어」).
        //   누르면 지점·묶음과 똑같이 풀릴 만큼 확대된다(tryHandleMapClick 의 tideGroup). 「묶지 않는 축척」(SPLIT_ZOOM)부터는 하나씩.
        var favPts = _points.filter(function (p) { return fav[p.id]; });
        _favLayer.getSource().addFeatures((z >= SPLIT_ZOOM ? favPts.map(function (p) { return { pts: [p], rep: p }; }) : groupPoints(favPts, res, {})).map(function (g) {
            return g.pts.length === 1 ? _feat([g.rep.mx, g.rep.my], '★ ' + g.rep.name, '', 'fav', { tidePoint: g.rep })
                : _feat([g.x, g.y], '★ ' + g.rep.name, ' 등 ' + g.pts.length + '개소', 'fav', { tideGroup: g.pts });
        }));
        _bubbleLayer.getSource().clear();
        if (z < SPLIT_ZOOM) _spread = null;   // 멀어지면 펼친 것을 접는다
        if (z <= REGION_MAX_ZOOM) return;   // 구역 화면 — 지점 말풍선은 그리지 않는다
        groupPoints(_points, res, fav).forEach(function (g) {
            if (g.pts.length === 1) { feats.push(_feat([g.rep.mx, g.rep.my], g.rep.name, '', 'pt', { tidePoint: g.rep, bFrom: g.rep.id })); return; }
            if (z < SPLIT_ZOOM) { feats.push(_feat([g.x, g.y], g.rep.name, ' 등 ' + g.pts.length + '개소', 'grp', { tideGroup: g.pts, bFrom: g.rep.id })); return; }
            // 가까운 축척 — 거리로는 묶지 않되, 같은 자리(화면 14점 안)에 겹친 지점끼리만 「○○ 등 N개소」로 남긴다
            var same = [];
            g.pts.forEach(function (p) {
                var s0 = same.filter(function (c) { return Math.abs(c[0].mx - p.mx) < 14 * res && Math.abs(c[0].my - p.my) < 14 * res; })[0];
                if (s0) s0.push(p); else same.push([p]);
            });
            same.forEach(function (c) {
                if (c.length === 1) feats.push(_feat([c[0].mx, c[0].my], c[0].name, '', 'pt', { tidePoint: c[0], bFrom: c[0].id }));
                else if (_spread === c[0].id) {
                    // 눌러서 펼친 묶음 — 옆으로 나란히 띄우고 꼬리를 길게 늘여 같은 자리를 가리킨다
                    // (사용자 「말풍선 아래 뾰죡한 것이 좀 길게 늘어나도 되지 않을까 ?」 — 지도는 15 까지만 확대된다)
                    var ws = c.map(function (q) { return _bubble(q.name, '', 'pt').img.width * _bubble(q.name, '', 'pt').scale; });
                    var x = -(ws.reduce(function (a, b) { return a + b; }, 0) + SPREAD_GAP * (c.length - 1)) / 2;
                    c.forEach(function (q, k) {
                        var d = Math.round(x + ws[k] / 2) || 1;   // 0 이면 '안 펼친 말풍선'과 같은 그림이 되므로 1
                        feats.push(_feat([q.mx, q.my], q.name, '', 'pt', { tidePoint: q, bDx: d })); x += ws[k] + SPREAD_GAP;
                    });
                }
                else feats.push(_feat([c[0].mx, c[0].my], c[0].name, ' 등 ' + c.length + '개소', 'grp', { tideGroup: c, bFrom: c[0].id }));
            });
        });
        _bubbleLayer.getSource().addFeatures(feats);
        _glide(feats, was, res);
    }

    // ── 묶음이 갈라지고 합쳐질 때의 움직임 (사용자 2026-12-05) ─────────────────────────────────────
    //  원문: 「확대하면 자연스럽게 등 몇개소가 갈라지는면서 말풍선이 해당 정확한 위치에 찾아가지는 애니메이션이 있으면 좋겠어 지금은 너무 딱딱한것 같은데.」
    //  새 말풍선은 '그 지점이 방금까지 들어 있던 말풍선 자리'에서 나와 제자리로 간다 — 갈라질 때는 묶음 자리에서 퍼지고,
    //  합쳐질 때는 대표 지점 자리에서 묶음 자리로 모인다. 움직이는 동안 다시 묶이면(_stopGlide) 곧바로 제자리에 놓는다.
    var GLIDE_MS = 320, _glideRaf = 0, _glideList = null;
    function _stopGlide() {
        if (_glideRaf) cancelAnimationFrame(_glideRaf);
        _glideRaf = 0;
        (_glideList || []).forEach(function (g) { g.f.getGeometry().setCoordinates(g.to); });
        _glideList = null;
    }
    /** @param {Array} feats - 방금 만든 말풍선 @param {Object} was - 지점 id → 이전 말풍선 좌표 @param {number} res - 지금 해상도(화면 1점의 지도 길이) */
    function _glide(feats, was, res) {
        var still = false;
        try { still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* 못 읽으면 움직인다 */ }
        if (still || typeof requestAnimationFrame !== 'function') return;
        var list = [];
        feats.forEach(function (f) {
            var from = was[f.get('bFrom')], to = f.getGeometry().getCoordinates();
            if (!from || (Math.abs(from[0] - to[0]) < 2 * res && Math.abs(from[1] - to[1]) < 2 * res)) return;   // 처음 그리거나 거의 안 움직이면 그대로
            f.getGeometry().setCoordinates(from);
            list.push({ f: f, from: from, to: to });
        });
        if (!list.length) return;
        _glideList = list;
        var t0 = Date.now();
        (function step() {
            var t = Math.min(1, (Date.now() - t0) / GLIDE_MS), e = 1 - Math.pow(1 - t, 3);   // 끝에서 느려지게
            list.forEach(function (g) { g.f.getGeometry().setCoordinates([g.from[0] + (g.to[0] - g.from[0]) * e, g.from[1] + (g.to[1] - g.from[1]) * e]); });
            if (t < 1) _glideRaf = requestAnimationFrame(step); else { _glideRaf = 0; _glideList = null; }
        })();
    }

    /** 켜짐 상태를 지도에 반영한다 — 지도·목록이 늦게 준비되면 준비된 뒤에. */
    function _apply() {
        if (!_on) { _setVisible(false); return; }
        loadIndex().then(function (pts) {
            if (!_on || !pts.length) return;
            (function wait() {
                if (!_on) return;   // 기다리는 동안 끄면 그만 기다린다
                _map = _map || (typeof window.getOceanMap === 'function' && window.getOceanMap());
                // 지도는 해양종합정보 탭을 처음 여는 때 만들어진다 — 앱을 켜고 한참 뒤에 열어도 나오도록 횟수 제한 없이 기다린다(종전 30초 뒤 포기 → 켠 채 재실행하면 지도가 비었다)
                if (!_map) { setTimeout(wait, 500); return; }
                if (!_regionLayer) _build();
                _refreshBubbles(true);
                _setVisible(_on);
            })();
        });
    }

    /** 그 지점의 바텀시트를 연다(누른 지점을 기억 — 같은 좌표에 지점이 여럿이라 좌표만으론 못 가린다) */
    function _openPoint(p) {
        _active = p;
        if (typeof window.showOceanBottomSheet === 'function') window.showOceanBottomSheet(p.lat, p.lon, { tidePoint: p });
    }
    /**
     * 지도 클릭 — 지점 말풍선이면 바텀시트(멀리서 누른 즐겨찾기는 적당히 확대하며), 묶음이면 풀릴 만큼 확대(같은 자리 묶음은 확대하며 옆으로 펼침), 구역이면 그 구역으로 확대. 처리했으면 true.
     * 겹친 말풍선은 맨 위(즐겨찾기 → 지점·묶음 → 구역) 것이 받는다.
     * [연계] ← ocean_map.js handleMapClick (기상부이 처리 앞)
     * @param {ol.Map} map @param {object} evt - ol 클릭 이벤트 @returns {boolean}
     */
    function tryHandleMapClick(map, evt) {
        if (!_on || !_regionLayer) return false;
        var mine = function (l) { return l === _favLayer || l === _bubbleLayer || l === _regionLayer; };
        var f = map.forEachFeatureAtPixel(evt.pixel, function (ft) { return ft; }, { hitTolerance: 6, layerFilter: mine });
        if (!f) return false;
        var view = map.getView(), size = map.getSize() || [400, 700], p = f.get('tidePoint'), grp = f.get('tideGroup'), fit = function (pts, w, h) {
            var ext = ol.extent.boundingExtent(pts.map(function (q) { return ol.proj.fromLonLat([q.lon, q.lat]); }));
            var r = view.getResolutionForExtent(ext, [size[0] * w, size[1] * h]);
            return { center: ol.extent.getCenter(ext), zoom: r > 0 ? view.getZoomForResolution(r) : Infinity };
        };
        if (p) {
            // 멀리서 즐겨찾기를 누르면 그 자리로 적당히 확대하면서 시트를 연다(사용자 2026-12-05 「확대되면서(과도한 확대 말고) 해당 바텀시트가 켜지기를」).
            //   이미 그보다 가까우면 축척은 그대로 둔다(멀어지게 하지 않는다)
            if (f.get('bKind') === 'fav' && view.getZoom() < FAV_TAP_ZOOM) view.animate({ center: [p.mx, p.my], zoom: FAV_TAP_ZOOM, duration: FAV_TAP_MS });
            _openPoint(p); return true;
        }
        if (grp) {
            // 이미 가까운 축척인데도 묶여 있으면 같은 자리 지점들이다 — 확대하면서 말풍선을 옆으로 펼친다
            if (view.getZoom() >= SPLIT_ZOOM) {
                _spread = grp[0].id;
                _refreshBubbles(true);
                view.animate({ center: [grp[0].mx, grp[0].my], zoom: Math.min(view.getMaxZoom(), view.getZoom() + 1), duration: 400 });   // 지도 최대 확대(해안도 15)까지만
                return true;
            }
            // 묶음이 풀리게: 지점들이 화면에 다 들어오는 축척, 적어도 한 단계는 확대, 많아야 「묶지 않는 축척」 바로 위
            var g = fit(grp, 0.6, 0.4);
            view.animate({ center: g.center, zoom: Math.min(SPLIT_ZOOM + 0.5, Math.max(view.getZoom() + 1, g.zoom)), duration: 400 });
            return true;
        }
        if (f.get('tideRegion') != null) {
            var rg = f.get('tideRegion'), t = fit(_points.filter(function (q) { return q.rg === rg; }), 0.8, 0.6);
            view.animate({ center: t.center, zoom: Math.min(11, Math.max(REGION_MAX_ZOOM + 0.6, t.zoom)), duration: 500 });
            return true;
        }
        return false;
    }

    // ── 조석 칸 「조차」·「조류」 영역 + 월별 물때 창 (사용자 확정 2026-12-05 — 시안 판 확정 「좋아. 진행하자.」) ─────
    //  원문: 「조차로 하고, 그 영역을 눌렀을 때 설명이 나왔으면 좋겠어. 쉬운 설명이,」 · 「조류시각 넣는게 좋겠어 안 처럼」 ·
    //   「조류 아래에 ㆍ정조 00:00 … ㆍ최강 조류 시 00:00 남동 0m/s … 처럼 영역을 나누기를 바라고 i 버튼을 눌렀을 때 팝업으로 정보가 나왔으면 해」 ·
    //   「정조와, 최강 유속 이라는 명칭으로 반영하자」 · 「15KM 보다 먼지점 보다 그냥 아예 표시하지 말고」 ·
    //   「예측기반 조류 i 오른쪽 끝에 붙여줄 수 있도록」 · 「30일 물때보다 월별 물때로 … [<] 0월 [>] … 네비게이션 바는 헤더의 중앙」 ·
    //   「자체 산출, 해양조사원 제공은 뱃지로」 · 「x 버튼 왼쪽에 [위ㆍ경도] 버튼 … 기본은 숨기고」 · 「날짜 부분은 일(요일)만」 ·
    //   「해당 날짜를 영역 가로줄을 눌렀을 때 아래로 아코디언처럼 펼쳐지면서 조차 % 게이지와 조류(예측치가 있을때만)」 ·
    //   「2027년 12월에서는 뒤로, 12월에서는 앞으로 넘어가지 못하게 버튼이 비활성화」
    //  i 팝업 글은 저장소 NOTICE.md 「줄 정렬」(안내 팝업 규칙)을 따른다 — 앱 「안내」 팝업과 같은 틀 + textFitInfo.

    var CUR_TTL = 10 * 60000;   // 조류 다시 받는 간격 — 서버가 30분마다 새 예측을 받고, 오늘은 지난 시간이 빠진다
    var FAR_KM = 15;            // 가장 가까운 예측 칸이 이보다 멀면 조류 영역을 그리지 않는다(사용자 확정) — 지점 1,557곳 중 112곳(2026-12-05 실측)
    var MONTH_FIRST = 202612, MONTH_LAST = 202712;   // 지점 파일이 있는 달(2026 은 12-05~, 2027 은 한 해) — 이 밖으로는 못 넘긴다
    var _cur = {};              // 'id:YYYYMMDD' → {at, p:Promise<응답|null>}
    var _seqM = 0;              // 월별 창 요청 번호 — 늦게 온 앞 달·앞 지점 응답이 표를 덮지 않게

    function _esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    /** 0~100% → 쉬운 말. 예: _flowWord(43) → '중간' */
    function _flowWord(f) { return f >= 67 ? '사리 쪽' : f <= 33 ? '조금 쪽' : '중간'; }
    /** 시각 0~23 → 'HH:00'. 예: _hh(7) → '07:00' */
    function _hh(h) { return (h < 10 ? '0' : '') + h + ':00'; }
    /** 지점 자료의 출처 — 표준항(조석예보 그대로)·실측(TideBED 직접)은 해양조사원, 나머지는 우리 계산(사용자 확정 2026-12-05) */
    function _isKhoa(pt) { return pt && (pt.method === '표준항' || pt.method === 'tidebed실측'); }
    function _srcBadge(pt) {
        // 「SEA:GNAL 산출」 뱃지(2026-12-11 사용자 「seagnal 자체산출은 seagnal 산출로 바꿔줘. 뱃지를.」 — 전에는 「SEA:GNAL 자체 산출」)는 누르면 산출 방법 설명이 뜬다(_srcInfo). 해양조사원 뱃지는 설명 없음(사용자 2026-12-05 「국립해양조사원 제공은 불필요.」)
        return _isKhoa(pt) ? '<span class="tp-badge khoa">국립해양조사원 제공</span>'
            : '<button type="button" class="tp-badge own" data-src-pt="' + pt.id + '" aria-label="SEA:GNAL 산출 — 산출 방법 보기">SEA:GNAL 산출</button>';
    }

    // ── 「SEA:GNAL 산출」 뱃지 설명 (사용자 확정 2026-12-05 — 시안 1-A · 뱃지 글자는 2026-12-11 「자체 산출」→「산출」) ─────────────────────────────
    //  원문: 「SEA:GNAL 자체 산출 뱃지를 눌렀을 때 어떤 방식으로 산출된 데이터인지 설명하는것이 좋겠어.」 ·
    //   「계산할 때 산출 로직 있잖아 ? … 조고비? 조고시? 그런 걸 반영하는거잖아? 그게 얼마인지도 들어가있으면 좋겠어.」 ·
    //   (값 표·계산식은) 「가장 아래에 알아둘 점에 들어가는게 좋겠어」 · (예시 줄은) 「이 부분은 빼도 좋겠는데 ?」
    //  값의 출처: tide_data/points_2027/verify_detail.json [{id, ref, shiftMin, a, b, dMin, dCm, days}] — build_tide_points_year.js 가
    //   지점 파일을 만들 때 쓴 바로 그 식(시각 = 기준항 시각 + shiftMin 분 · 높이 = round(a × 기준항 높이 + b))의 a·b 와 12일 대조 결과.
    //   2026년 지점 파일도 같은 a·b 로 만들었다(비양도 2026-12-10 세 값 검산 일치).
    var DETAIL_URL = 'tide_data/points_2027/verify_detail.json', _detail = null;
    /** 대조 기록을 한 번 받아 id 로 찾게 둔다. 못 받으면 {} (설명은 값 없이 뜬다). */
    function _loadDetail() {
        if (!_detail) _detail = fetch(DETAIL_URL).then(function (r) { return r.ok ? r.json() : []; }).then(function (arr) {
            var m = {}; (arr || []).forEach(function (d) { m[d.id] = d; }); return m;
        }).catch(function () { _detail = null; return {}; });
        return _detail;
    }
    /**
     * 설명 팝업의 속 내용. 예: srcInfoHtml({name:'비양도',method:'tidebed계산',ref:'화순항',shiftMin:67}, {a:0.9419,b:0.33,dMin:1,dCm:1,days:12})
     *   → 만든 방법 · 얼마나 맞나요 · 알아 둘 점 · 이 지점의 계산값(기준 항구 화순항 / 조시차 +67분 / 조고비 0.942배 / 높이 보정 +0.3 cm / 계산식)
     * @param {object} pt - 지점(index.json 한 줄) @param {object|null} d - 대조 기록 한 줄(없으면 값·대조 문단을 뺀다) @returns {string}
     */
    function srcInfoHtml(pt, d) {
        var sg = function (v, unit) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + unit; };
        var note = '<p><strong>알아 둘 점</strong></p><p>예측값이라 날씨(바람·기압)에 따라 실제 물높이는 달라질 수 있어요.</p>';
        if (pt.method === '표준항3곳') {
            return '<p><strong>만든 방법</strong></p><p>이 해역은 국립해양조사원이 지점별 값을 내놓지 않아요. 그래서 가까운 기준 항구 3곳의 조석 예보를 섞어 계산했어요.</p>' +
                note.replace('<p>예측값', '<p>참고용으로 봐 주세요. 예측값') +
                '<p><strong>이 지점의 계산값</strong></p><div class="tp-src-kv"><span>기준 항구</span><span>' + _esc(String(pt.ref || '').replace(/·/g, ' · ')) + '</span></div>' +
                '<div class="tp-src-fx"><div>가까운 기준 항구 3곳의 시각·높이를 <b>가까운 곳일수록 크게</b> 반영해 섞음</div></div>';
        }
        var ref = _esc(pt.ref || '기준 항구'), html = '<p><strong>만든 방법</strong></p><p>기준 항구는 국립해양조사원이 조석을 직접 예보하는 항구예요. ' +
            '조시차와 조고비는 국립해양조사원이 이 지점에 대해 내놓는 값에서 얻었고, 그 값으로 SEA:GNAL이 1년치를 계산했어요.</p>';
        if (d && d.days) html += '<p><strong>얼마나 맞나요</strong></p><p>' + d.days + '일치를 국립해양조사원 값과 견줘 봤어요. ' +
            (d.dMin || d.dCm ? '이 지점은 가장 크게 어긋난 날이 <b>시각 ' + d.dMin + '분 · 높이 ' + d.dCm + 'cm</b>였어요.' : '이 지점은 시각·높이가 모두 같았어요.') + '</p>';
        html += note;
        if (!d || d.a == null || pt.shiftMin == null) return html;
        var a = d.a.toFixed(3), b = +d.b.toFixed(1), sh = pt.shiftMin;
        return html + '<p><strong>이 지점의 계산값</strong></p><div class="tp-src-kv"><span>기준 항구</span><span>' + ref + '</span>' +
            '<span>조시차 <small>(시간 차이)</small></span><span>' + sg(sh, '분') + '</span>' +
            '<span>조고비 <small>(높이 비율)</small></span><span>' + a + '배</span>' +
            '<span>높이 보정</span><span>' + sg(b, ' cm') + '</span></div>' +
            '<div class="tp-src-fx"><div>시각 = ' + ref + ' 시각' + (sh ? ' <b>' + (sh > 0 ? '+ ' : '− ') + Math.abs(sh) + '분</b>' : '과 같음') + '</div>' +
            '<div>높이 = ' + ref + ' 높이 <b>× ' + a + '</b>' + (b ? ' <b>' + (b > 0 ? '+ ' : '− ') + Math.abs(b) + ' cm</b>' : '') + '</div></div>';
    }
    /** 뱃지를 눌렀을 때 — 대조 기록을 받아 설명 팝업을 띄운다. [연계] ← 문서 전체 듣기(.tp-badge.own[data-src-pt]) / → window.showSeagnalModal */
    function _srcInfo(id) {
        var pt = (_points || []).filter(function (p) { return p.id === id; })[0];
        if (!pt || typeof window.showSeagnalModal !== 'function') return;
        _loadDetail().then(function (m) {
            window.showSeagnalModal('이 조석은 어떻게 만들었나요', '<div class="ocean-info-panels"><div class="ocean-info-panel active">' + srcInfoHtml(pt, m[id] || null) + '</div></div>', 'info');
            if (window.textFitInfo) window.textFitInfo(document.getElementById('seagnal-custom-modal'));
        });
    }
    /**
     * 바텀시트 조석 칸 제목 줄 오른쪽 끝에 붙일 출처 뱃지 — 지점 id 로 찾는다(목록에 없으면 '').
     * 예: srcBadgeHtml({ pointId: 511 }) → '<button type="button" class="tp-badge own" data-src-pt="511" …>SEA:GNAL 산출</button>'
     * [연계] ← ocean_bottom_sheet3.js renderTideData(제목 줄 .ocean-tide-title-row — 양 끝 정렬이라 오른쪽에 붙는다)
     * @param {object} data - dayData 의 today(pointId) @returns {string}
     */
    function srcBadgeHtml(data) {
        var pt = data && (_points || []).filter(function (p) { return p.id === data.pointId; })[0];
        return pt ? _srcBadge(pt) : '';
    }

    var FLOW_INFO = '<p><strong>조차</strong></p><p>하루 중 가장 높은 물(만조)과 가장 낮은 물(간조)의 높이 차이예요.</p>' +
        '<p><strong>게이지 보는 법</strong></p><p>앞뒤 15일 가운데 차이가 가장 큰 날(사리 무렵)을 100%, 가장 작은 날(조금 무렵)을 0%로 놓아요. 이날이 그 사이 어디쯤인지 보여 줘요.</p>' +
        '<p><strong>숫자가 클수록</strong></p><p>물이 많이 빠지고 많이 들어와요. 물살도 대체로 세져요.</p>';
    var CUR_INFO = '<p><strong>조류</strong></p><p>물이 흘러가는 방향과 빠르기예요. 방향은 물이 흘러가는 쪽이에요.</p>' +
        '<p><strong>정조 예측</strong></p><p>물이 흐르는 방향이 바뀌는 때예요. 이 무렵 흐름이 약해져요. 옆에 「14:11~15:58」처럼 보이는 것은 물살이 0.1 m/s보다 느릴 것으로 어림한 동안이에요.</p>' +
        '<p><strong>최강 유속</strong></p><p>가장 빨리 흐르는 때와 그때의 방향·빠르기예요.</p>' +
        '<p><strong>「○○ 기준」이 보이면</strong></p><p>10km 안에 있는 국립해양조사원 조류예보 지점의 값이에요. 그 지점의 물살이라 이곳과 조금 다를 수 있어요.</p>' +
        '<p><strong>「예측 기반」이 보이면</strong></p><p>10km 안에 예보 지점이 없는 곳이에요. 바다를 칸으로 나눈 1시간 간격 예측에서 가장 가까운 칸을 보여 줘서 시각은 대략이에요. ' +
        '오늘부터 3일까지만 있고, 오늘의 최강 유속은 지금 이후만 보여요. 가까운 칸이 15km보다 멀면 조류를 보여 주지 않아요.</p>' +
        '<div class="ocean-info-src">출처: 국립해양조사원 조류예보 · 해아름 조류 예측</div>';
    /** i 버튼 팝업 — 앱 「안내」 팝업 틀(ui_modal.js showSeagnalModal) + 줄 정렬(text_fit.js textFitInfo). 예: _info('cur') */
    function _info(kind) {
        if (typeof window.showSeagnalModal !== 'function') return;
        window.showSeagnalModal(kind === 'cur' ? '조류 보는 법' : '조차 보는 법',
            '<div class="ocean-info-panels"><div class="ocean-info-panel active">' + (kind === 'cur' ? CUR_INFO : FLOW_INFO) + '</div></div>', 'info');
        if (window.textFitInfo) window.textFitInfo(document.getElementById('seagnal-custom-modal'));
    }

    /**
     * 조차 영역 HTML(게이지 + % + 쉬운 말 + 그날 조차 cm). flow 가 없으면 ''.
     * 예: flowBoxHtml(64, 278) → '<div class="tp-box tp-flow">…64% 중간…조차 278 cm…</div>'
     * @param {number|null} flow - 0~100 @param {number|null} range - cm @returns {string}
     */
    function flowBoxHtml(flow, range) {
        if (flow == null) return '';
        var f = Math.max(0, Math.min(100, +flow));
        // 두 줄(사용자 2026-12-05 시안 「1-A」 — 「조차표시하는 영역을 위아래로 조금 더 좁게」): 제목·막대·값이 한 줄, 그 아래 막대 폭에 맞춘 작은 글
        return '<div class="tp-box tp-flow"><div class="tp-sec-head">조차 <button type="button" class="tp-i-btn" data-info="flow" aria-label="조차 설명">i</button></div>' +
            '<span class="tp-gauge-bar"><span class="tp-gauge-fill" style="width:' + f + '%"></span></span>' +
            '<span class="tp-gauge-val">' + f + '% ' + _flowWord(f) + '</span>' +
            '<div class="tp-gauge-sub"><span>조금</span><span>' + (range != null ? '조차 ' + (+range) + ' cm' : '') + '</span><span>사리</span></div></div>';
    }

    /**
     * 서버 응답 → 조류 영역 HTML. 그리지 않을 때는 ''.
     *  · point 가 있으면(10km 안 지점별 조류예보 — 사용자 2027-01-01 「10km로 하자」) 그 지점 이름을 「제주항 기준」으로 적고 최강도 분까지, 날짜 제한 없음
     *  · about 이면(10km 안에는 없고 40km 안에 있음 — 사용자 2027-01-01 「지역별 특성 … 반영」) 주변 지점 특성으로 어림한 것이라 「약」을 붙인다. 0.1 m/s 아래로 안 느려지는 정조는 시작·끝이 없다
     *  · 응답 없음(받기 실패) · 가장 가까운 예측 칸이 FAR_KM 넘음 · 거리를 모름(받아 둔 칸이 하나도 없음) → ''
     *  · 그날 칸이 없음(3일 밖) → 안내 한 줄 · 있으면 ㆍ정조 / ㆍ최강 유속(시각 방향 빠르기 한 줄씩)
     *  · 정조·최강 유속 가운데 남은 시간 안에 없는 것은 그 줄을 빼고, 둘 다 없으면 ''
     * 예: curBoxHtml({km:7.9, hours:[…], slack:[{h:6,m:390}], peak:[{h:9,s:.49,d:22}]}) → '<div class="tp-box tp-cur">…</div>'
     * @param {object|null} j - /api/ocean/khoa-stream-day 응답 @returns {string}
     */
    function curBoxHtml(j) {
        if (!j || !j.success || j.km == null || j.km > FAR_KM) return '';
        var head = '<div class="tp-sec-head">조류 <button type="button" class="tp-i-btn" data-info="cur" aria-label="조류 설명">i</button>' +
            '<span class="tp-badge khoa tp-head-badge">' + (j.about ? '주변 예보 지점으로 어림' : j.point ? _esc(j.point) + ' 기준 · 국립해양조사원' : '국립해양조사원 예측 기반') + '</span></div>';
        if (!j.point && (!j.hours || !j.hours.length)) return '<div class="tp-box tp-cur">' + head + '<div class="tp-cur-none">조류 예측은 오늘부터 3일 안의 날짜만 있어요</div></div>';
        var OS = window.OceanSheet || {}, kts = !!(OS.state && OS.state.useKts);
        var dir = function (d) { return typeof OS.windDirToText === 'function' ? OS.windDirToText(d) : ''; };
        var spd = function (v) { return kts ? (v * 1.944).toFixed(1) + ' kts' : (+v).toFixed(1) + ' m/s'; };
        // 조류예보 지점이면 정조의 시작~끝(물살이 0.1 m/s 보다 느린 동안)도 한 줄씩 — 사용자 2027-01-01 「정조의 시작과 끝을 모르지않니?」
        var hm = function (m) { m = (m + 1440) % 1440; return _hhmm(Math.floor(m / 60) * 100 + m % 60); };
        var slack = (j.slack || []).map(function (p) { var t = '<b>' + (j.about ? '약 ' : '') + _hhmm(p.h * 100 + (p.m % 60 || 0)) + '</b>'; return p.from == null ? (j.point ? '<div>' + t + '</div>' : t) : '<div>' + t + ' ' + hm(p.from) + '~' + hm(p.to) + '</div>'; }).join('');
        var peak = (j.peak || []).map(function (p) { return '<div><b>' + (j.about ? '약 ' : '') + (p.m == null ? _hh(p.h) : _hhmm(p.h * 100 + p.m % 60)) + '</b> ' + (p.d == null ? '' : dir(p.d) + ' ') + spd(p.s) + '</div>'; }).join('');
        // 남은 시간 안에 없는 줄은 그리지 않는다. 둘 다 없으면 칸 전체를 그리지 않는다
        // (사용자 2026-12-05 「그렇다면 아예 표출하지 말아줘 그 영역을.」 — 종전 「이 시간 안에 없음」 문구)
        if (!slack && !peak) return '';
        return '<div class="tp-box tp-cur">' + head + '<div class="tp-cur-grid">' +
            (slack ? '<span class="tp-k">ㆍ정조 예측</span><span class="tp-times' + (j.point ? ' tp-ranges' : '') + '">' + slack + '</span>' : '') +
            (peak ? '<span class="tp-k">ㆍ최강 유속</span><span class="tp-peaks">' + peak + '</span>' : '') + '</div></div>';
    }

    /**
     * 그 지점·그 날의 조류 하루치를 받는다(같은 것은 CUR_TTL 동안 한 번만). 실패는 담아 두지 않는다.
     * 예: fetchCurrent({id:511, lat:34.48, lon:126.07}, 20261206) → Promise<응답|null>
     * [연계] → GET /api/ocean/khoa-stream-day (routes/ocean1.js · services/tidal_current_day.js)
     */
    function fetchCurrent(pt, date) {
        var k = pt.id + ':' + date, c = _cur[k];
        if (c && Date.now() - c.at < CUR_TTL) return c.p;
        var p = fetch('/api/ocean/khoa-stream-day?lat=' + pt.lat + '&lon=' + pt.lon + '&date=' + date)
            .then(function (r) { return r.ok ? r.json() : null; }, function () { return null; })
            .then(function (j) { if (!j || !j.success) delete _cur[k]; else if (_cur[k]) _cur[k].j = j; return j; });
        _cur[k] = { at: Date.now(), p: p };
        return p;
    }
    /** 조류 자리(.tp-cur-slot[data-k]) — 받아 둔 응답이 있으면 바로 채우고, 없으면 비워 두었다가 받으면 채운다(멀면 끝내 비어 있다) */
    function _curSlot(pt, date) {
        var k = pt.id + ':' + date, c = _cur[k];
        fetchCurrent(pt, date).then(function (j) {
            var html = curBoxHtml(j), els = document.querySelectorAll('.tp-cur-slot[data-k="' + k + '"]');
            for (var i = 0; i < els.length; i++) if (els[i].innerHTML !== html) els[i].innerHTML = html;
        });
        return '<div class="tp-cur-slot" data-k="' + k + '">' + (c && c.j ? curBoxHtml(c.j) : SKEL_HTML) + '</div>';
    }
    // 조류를 받는 동안 보여 주는 뼈대(스켈레톤) — 받으면 _curSlot 이 실제 내용(없으면 빈칸)으로 바꾼다
    //   (사용자 2026-12-05 「로딩이 안된게 있으면 스켈레톤으로 로딩현황을 반영」)
    var SKEL_HTML = '<div class="tp-box tp-skel" aria-label="조류 불러오는 중"><span class="tp-skel-bar" style="width:22%"></span>' +
        '<span class="tp-skel-bar" style="width:58%"></span><span class="tp-skel-bar" style="width:74%"></span></div>';

    /**
     * 조석 칸에 끼울 「조차」+「조류」 영역. 지점(dayData)일 때만 ocean_bottom_sheet3.js renderTideData 가 부른다.
     * 예: sheetRowsHtml(today) → '<div class="tp-box tp-flow">…</div><div class="tp-cur-slot" data-k="511:20261206">…</div>'
     * @param {object} data - dayData 의 today(flow·range·pointId·pointLat·pointLon·requestDate) @returns {string}
     */
    function sheetRowsHtml(data) {
        if (!data) return '';
        var slot = (data.pointLat != null && data.requestDate) ? _curSlot({ id: data.pointId, lat: data.pointLat, lon: data.pointLon }, data.requestDate) : '';
        return flowBoxHtml(data.flow, data.range) + slot;
    }

    /** YYYYMM 의 n달 뒤. 예: _addMonth(202612, 1) → 202701 */
    function _addMonth(ym, n) { var t = Math.floor(ym / 100) * 12 + (ym % 100 - 1) + n; return Math.floor(t / 12) * 100 + t % 12 + 1; }
    /**
     * 한 달의 줄들 — 일·요일·월령(음력)·물때·만조·간조·조차. **자료 없는 날은 뺀다**(2026-12-01~04 — 사용자 「아예 넘어가지 않도록」).
     * 예: monthRows(pt, 202612) → Promise<[{date:20261205, wd:'토', lunar:'10.27', mul:'3물', high:[…], low:[…], flow:43, range:247}, …]>
     * @param {object} pt @param {number} ym - YYYYMM @returns {Promise<Array>}
     */
    function monthRows(pt, ym) {
        var y = Math.floor(ym / 100), mo = ym % 100, n = new Date(Date.UTC(y, mo, 0)).getUTCDate(), ds = [];
        for (var d = 1; d <= n; d++) ds.push(ym * 100 + d);
        return _rows(pt.id, ds).then(function (m) {
            return ds.filter(function (di) { return m[di]; }).map(function (di) {
                var d = di % 100, noonKst = new Date(Date.UTC(y, mo - 1, d, 3));   // 한국 정오 — computeMulddae 가 한국 날짜로 읽는다
                var lm = /(\d+)월\s+(\d+)일$/.exec((typeof getLunarDate === 'function' && getLunarDate(y, mo, d)) || '');
                var mul = (typeof computeMulddae === 'function') ? computeMulddae(null, null, null, null, noonKst, pt.lat, pt.lon) : null;
                var ev = _events(m[di]);
                return {
                    date: di, wd: '일월화수목금토'.charAt(new Date(Date.UTC(y, mo - 1, d)).getUTCDay()),
                    lunar: lm ? (lm[1] + '.' + lm[2]) : '', mul: mul ? mul.label : '',
                    high: ev.high, low: ev.low, flow: m[di].flow, range: m[di].range
                };
            }).filter(function (r) { return r.high.length || r.low.length; });
        });
    }

    function closeMonth() {
        var m = document.getElementById('tp30-modal');
        if (m) m.style.display = 'none';
        if (window.PopupStack) window.PopupStack.remove('tp30');
    }
    /** 창 머리의 달 이름 — 올해가 아니면 연도를 붙인다(2026-12 와 2027-12 가 같은 「12월」로 보이지 않게). 예: _monthLabel(202701) → '2027년 1월' */
    function _monthLabel(ym) {
        var y = Math.floor(ym / 100), thisYear = Math.floor(_todayKst() / 10000);
        return (y !== thisYear ? y + '년 ' : '') + (ym % 100) + '월';
    }
    /** 월별 창의 표를 그린다(그 달로). [연계] ← openMonth · 머리의 [<] [>] */
    function _drawMonth(m, pt, ym) {
        m.__ym = ym;
        m.querySelector('.mm-label').textContent = _monthLabel(ym);
        m.querySelector('.mm-prev').disabled = ym <= MONTH_FIRST;
        m.querySelector('.mm-next').disabled = ym >= MONTH_LAST;
        var body = m.querySelector('.tp30-body');
        body.innerHTML = '<div class="tp30-wait">불러오는 중…</div>';
        var today = _todayKst(), my = ++_seqM;
        monthRows(pt, ym).then(function (rows) {
            if (my !== _seqM) return;
            var cell = function (a) { return a.length ? a.map(_esc).join('<br>') : '<span class="tp30-na">-</span>'; };
            var html = '<table class="tp30-table"><thead><tr><th>일</th><th>월령</th><th>물때</th><th>만조</th><th>간조</th></tr></thead><tbody>';
            rows.forEach(function (r) {
                var cls = 'mm-day' + (r.date === today ? ' tp30-today' : '') + (r.wd === '일' ? ' tp30-sun' : r.wd === '토' ? ' tp30-sat' : '');
                html += '<tr class="' + cls + '" data-date="' + r.date + '" data-flow="' + (r.flow == null ? '' : r.flow) + '" data-range="' + (r.range == null ? '' : r.range) + '">' +
                    '<td>' + (r.date % 100) + '<span class="tp30-wd">(' + r.wd + ')</span></td>' +
                    '<td>' + _esc(r.lunar) + '</td><td>' + _esc(r.mul) + '</td><td>' + cell(r.high) + '</td><td>' + cell(r.low) + '</td></tr>';
            });
            html += '</tbody></table>' + (rows.length ? '' : '<div class="tp30-wait">이 달은 자료가 없어요</div>') +
                '<div class="tp30-note">줄을 누르면 그날 조차·조류가 펼쳐져요 · 월령 = 음력 날짜 · 괄호 안 = 높이(cm)</div>';
            body.innerHTML = html;
            var t = body.querySelector('tr.tp30-today');
            if (t) body.scrollTop = Math.max(0, t.offsetTop - 40);
        });
    }
    /** 날짜 줄을 누르면 아래로 펼친다/접는다(한 번에 하나만 — 다른 날은 접힌다) — 조차 게이지 + 조류(그릴 수 있을 때만). [연계] ← 월별 창 표 누름 */
    var FOLD_MS = 240;   // 접히는 시간 — css .mm-wrap 의 transition(0.22s)보다 조금 길게
    function _toggleDay(m, tr) {
        var nx = tr.nextElementSibling;
        // 접기 — 높이가 줄어드는 동안은 mm-detail-out 으로 두었다가(다시 눌러도 '펼쳐진 줄'로 세지 않게) 끝나면 지운다
        var fold = function (d) {
            if (d.previousElementSibling) d.previousElementSibling.classList.remove('open');
            d.className = 'mm-detail-out';
            var w = d.querySelector('.mm-wrap'); if (w) w.classList.remove('in');
            setTimeout(function () { d.remove(); }, FOLD_MS);
        };
        if (nx && nx.classList.contains('mm-detail')) { fold(nx); return; }
        // 하나만 펼친다 — 다른 날이 펼쳐져 있으면 접는다(사용자 2026-12-05 「하나가 열리면 다른 하나는 닫히도록 아코디언」)
        Array.prototype.forEach.call(tr.parentNode.querySelectorAll('tr.mm-detail'), fold);
        var pt = m.__pt, date = +tr.getAttribute('data-date');
        var fl = tr.getAttribute('data-flow'), rg = tr.getAttribute('data-range');
        var det = document.createElement('tr');
        det.className = 'mm-detail';
        det.innerHTML = '<td colspan="5"><div class="mm-wrap"><div class="mm-in">' + flowBoxHtml(fl === '' ? null : +fl, rg === '' ? null : +rg) + _curSlot(pt, date) + '</div></div></td>';
        tr.parentNode.insertBefore(det, tr.nextSibling);
        tr.classList.add('open');
        // 높이 0 에서 한 박자 뒤에 펼친다 — 부드럽게 열리도록(사용자 「애니메이션으로 자연스럽게 열리도록」). 꾸밈은 .mm-wrap(css)
        det.offsetHeight;
        det.querySelector('.mm-wrap').classList.add('in');
    }
    /**
     * 「월별 물때」 창을 연다 — 이번 달(한국 날짜, 자료 있는 달 범위 안으로)부터. 머리: 지명 · 가운데 [<] N월 [>] · ×.
     * (출처 뱃지는 바텀시트 조석 칸 제목 줄로 옮겼다 — srcBadgeHtml)
     * 예: openMonth(511) → 가사도 12월 표
     * [연계] ← 조석 칸의 .tp-30d-btn(ocean_bottom_sheet3.js 가 그린다) / → window.PopupStack(뒤로가기로 닫힘)
     * @param {number} id - 지점 id
     */
    function openMonth(id) {
        var pt = (_points || []).filter(function (p) { return p.id === id; })[0];
        if (!pt) return;
        var m = document.getElementById('tp30-modal');
        if (!m) {
            m = document.createElement('div');
            m.id = 'tp30-modal'; m.className = 'tp30-modal';
            m.innerHTML = '<div class="tp30-box"><div class="mm-head"><div class="mm-row1"><span class="mm-name"></span>' +
                '<div class="mm-nav"><button type="button" class="mm-prev" aria-label="앞 달">&lt;</button><span class="mm-label"></span>' +
                '<button type="button" class="mm-next" aria-label="다음 달">&gt;</button></div>' +
                '<div class="mm-right"><button type="button" class="tp30-close" aria-label="닫기">×</button></div></div></div><div class="tp30-body"></div></div>';
            m.addEventListener('click', function (e) {
                if (e.target === m || e.target.closest('.tp30-close')) return closeMonth();
                if (e.target.closest('.tp-i-btn')) return;   // i 는 문서 전체 듣기가 받는다
                if (e.target.closest('.mm-prev') && m.__ym > MONTH_FIRST) return _drawMonth(m, m.__pt, _addMonth(m.__ym, -1));
                if (e.target.closest('.mm-next') && m.__ym < MONTH_LAST) return _drawMonth(m, m.__pt, _addMonth(m.__ym, 1));
                var tr = e.target.closest('tr.mm-day');
                if (tr) _toggleDay(m, tr);
            });
            document.body.appendChild(m);
        }
        m.__pt = pt;
        m.querySelector('.mm-name').textContent = pt.name;
        m.style.display = 'flex';
        if (window.PopupStack) window.PopupStack.push('tp30', closeMonth);
        if (typeof window.trackUsage === 'function') window.trackUsage('ocean.tide_points_30d');   // 열쇠 이름은 그대로(사용 통계가 이어지게)
        var ym = Math.floor(_todayKst() / 100);
        _drawMonth(m, pt, Math.min(MONTH_LAST, Math.max(MONTH_FIRST, ym)));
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
        if (b) { e.stopPropagation(); openMonth(+b.getAttribute('data-id')); return; }
        var i = e.target && e.target.closest && e.target.closest('.tp-i-btn');   // 조차·조류 i — 설명 팝업
        if (i) { e.stopPropagation(); _info(i.getAttribute('data-info')); return; }
        var sb = e.target && e.target.closest && e.target.closest('.tp-badge.own[data-src-pt]');   // 「SEA:GNAL 산출」 뱃지 — 산출 방법 설명
        if (sb) { e.stopPropagation(); _srcInfo(+sb.getAttribute('data-src-pt')); }
    });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _bind); else _bind();

    window.TidePoints = {
        isOn: function () { return _on; },
        loadIndex: loadIndex, pointAt: pointAt, dayData: dayData, monthRows: monthRows, openMonth: openMonth, closeMonth: closeMonth,
        sheetRowsHtml: sheetRowsHtml, srcBadgeHtml: srcBadgeHtml, srcInfoHtml: srcInfoHtml,
        tryHandleMapClick: tryHandleMapClick,
        isFav: isFav, toggleFav: toggleFav, isFavOnly: isFavOnly, setFavOnly: setFavOnly, favCount: favCount,
        favIds: favIds, reloadFav: reloadFav, startPick: startPick, months: [MONTH_FIRST, MONTH_LAST], addMonth: _addMonth,   // 홈 화면 조석 위젯(js/tide-widget/)
        // [PC 화면 고리 — 2026-12-08] PC 「내 바다」의 「조석 지점 추가하기」가 이 지도와 똑같이 묶고 그리도록 내어 준다(js/pc-layout/pc_home.js _tideBubbles). 읽기만 한다
        pc: { groupPoints: groupPoints, bubble: _bubble, bubbleStyle: _bubbleStyle, REPS: REPS, REGION_MAX_ZOOM: REGION_MAX_ZOOM, SPLIT_ZOOM: SPLIT_ZOOM },
        // 시험용(local_server/scripts/test_tide_points_layer.js)
        _t: { regionOf: regionOf, toSheetDay: toSheetDay, events: _events, shift: _shift, groupPoints: groupPoints, REPS: REPS, curBoxHtml: curBoxHtml, flowBoxHtml: flowBoxHtml,
              addMonth: _addMonth, FAR_KM: FAR_KM, MONTH_FIRST: MONTH_FIRST, MONTH_LAST: MONTH_LAST }
    };
})();
