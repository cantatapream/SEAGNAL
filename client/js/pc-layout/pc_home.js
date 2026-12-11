/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_home.js
 * 역할  : PC 화면 「내 바다」 첫 화면 — 내가 고른 것만 모아 본다(전국 현황을 늘어놓는 곳이 아니다).
 *         ┌ 둘째 줄: 지금 시각 · 특보 수(내 관심 해역 먼저 │ 전국 — 기록 83) · 갱신 시각 (오른쪽의 [관심 해역 바꾸기] 단추는 기록 56으로 뺐다)
 *         ├ 가운데: ① 내 관심 해역 카드(특보 · 해제 예상 · 평균 파고·풍속 · 3일 특보 막대 · 그 해역의 부이 단추)
 *         │         ② 내 관심 지점 카드(해점 + 조석 지점 — 기상 6칸 · 3일 파고 그래프 · 물때 · 가까운 부이 · 일출몰)
 *         └ 오른쪽: 지도만(해역 특보 색 · 내 관심 해역 테두리 · 내 관심 지점 ★). 해역을 누르면 특보 화면의 그 해역으로(기록 55).
 *                   기록 22의 「누른 지점」 창은 기록 55부터 띄우는 곳이 없어 코드를 지웠다(기록 83 내-14 — 되살리려면 _원본_백업의 pc_home_20261211_기록83전.js)
 * ----------------------------------------------------------------------------
 * [설계도] PC화면_시안_설계기록.md (2026-12-08, 기록 1~33) — 이 파일은 그 문서의 2~3장을 옮긴 것이다.
 * [「내 것」은 어디서 오나 — 앱이 이미 저장해 둔 것을 읽는다]
 *   · 내 관심 해역 = 앱의 「관심 해역」 설정(UserSettings — settings/settings.js). 고르지 않았으면 전국 목록 대신 안내를 보여 준다.
 *   · 내 관심 지점 = 해양지도 지점 창의 ☆ 즐겨찾기(window.oceanFav.locationGetAll, 최대 6곳) + ☆ 한 조석 지점(window.TidePoints.isFav).
 * [저장 — 원칙은 「아무것도 저장하지 않는다」. 사용자가 정한 예외]
 *   ① (없어짐 — 기록 22의 「누른 지점」 창에서 추가하던 것. 그 창을 지웠다. 지금 추가는 ③으로만)
 *   ② 카드를 끌어서 바꾼 순서와 지도 폭을 이 PC의 브라우저에만 기억한다(localStorage 'pcx_home_order_v1' — 기록 29 · 31 · 37). 쓰는 때는 카드를 놓았을 때 · [자동 순서로]를 눌렀을 때 · 지도 테두리를 놓았을 때뿐.
 *   ③ 지도에서 조석 지점 · 해점을 고르고 [추가하기]를 눌렀을 때 앱의 즐겨찾기 함수(window.TidePoints.toggleFav · window.oceanFav.locationAdd)를 부른다(기록 35).
 *   ④ [편집]에서 카드의 ✕를 누르고 [저장]을 눌렀을 때 앱의 함수로 지운다 — 관심 해역은 UserSettings.set(해역, false) + save(앱의 관심 해역 창과 같은 뒷정리),
 *      해점은 window.oceanFav.locationRemoveById, 조석 지점은 window.TidePoints.toggleFav(기록 36).
 * [스스로 갱신] 켜져 있는 동안 1분마다 특보 · 부이를 다시 받는다(앱의 refreshAlertData · fetchBuoyData — 읽기 요청뿐. 기록 24 · 33).
 *   앱도 5분마다 · 창으로 돌아올 때 스스로 받으므로(auto_refresh.js), 방금 받은 지 1분이 안 됐으면 건너뛴다.
 * [지키는 것] PC 화면이 꺼져 있으면 아무것도 하지 않는다 · 기존 단추를 프로그램으로 누르지 않는다.
 * [태풍] 태풍이 있을 때만 둘째 줄 아래에 태풍 띠, 지도에 진로 · 반경(기록 48). 자료 · 계산 · 그림은 pc_home_typhoon.js(window.PcHomeTy)가 하고, 이 파일은 자리만 내어 준다.
 * [연계] js/pc-layout/pc_home_data.js(카드의 자료 읽기 — window.PcHomeData) · pc_home_typhoon.js(태풍 — window.PcHomeTy) · pc_shell.js(막대의 「내 바다」 → PcHome.show) ·
 *        pc_place.js(지점 ↔ 해역 · 바로 가기) · pc_map.js(PcMap.series 3일 예보) · 모양은 pc_home.css
 * [로드 순서] js/pc-layout/pc_home_data.js · pc_home_typhoon.js 다음
 * ============================================================================
 */
(function () {
    'use strict';

    var WARN_CLS = { 3: 'warn', 2: 'adv', 1: 'pre' };
    var CAP_ZONE = 8;                       // 해역 카드는 처음에 두 줄까지(창 폭에 따라 한 줄 장수가 달라진다 — _cap) — 나머지는 [모두 보기]
    var SPAN_H = 72;
    var ORDER_KEY = 'pcx_home_order_v1';    // 카드 순서 — 이 PC의 브라우저에만(기록 31)
    var PULL_MS = 60 * 1000;                // 특보 · 부이를 다시 받는 간격(기록 24 "간격은 1분마다")
    var FLASH_MS = 2300;                    // 바뀐 곳이 빛났다가 돌아오는 시간(pc_home.css @keyframes pch-flash 와 같다)
    var SW = 156, SH = 34;                  // 3일 파고 그래프의 그림 좌표(세로는 카드 높이에 맞춰 늘어난다)
    var MAPW_MIN = 320, MAIN_MIN = 520;     // 지도 폭을 끌어 바꿀 때 — 지도는 320px 아래로, 가운데 칸은 520px 아래로 줄지 않는다(기록 37)
    var LOC_MAX = 6;                        // 해점(지도 즐겨찾기)의 한도 — 앱의 oceanFav 와 같다

    var _root = null, _main = null, _built = false, _on = false, _tabAtShow = '', _sig = '', _allZones = false;
    var _map = null, _zsrc = null, _psrc = null, _vsrc = null, _zl = null, _pl = null, _vl = null, _fitted = false, _hov = '';
    var _khoa = null, _osm = null, _world = false, _baseExt = null, _tyKey = '';   // 바탕 지도 둘(기본 · 세계지도)과 지금 어느 쪽인가 · 지도를 맞출 때 본 태풍들(기록 83 내-6)
    var _ssrc = null, _sl = null, _hovSub = '';          // 연안바다 · 평수구역(기록 70) — 도형 · 층 · 마우스를 올린 구역(전체 이름)
    var _seq = 0, _colsAt = 0;
    var _pd = {};                           // 지점 열쇠 → { rows(3일 예보), tide(조석 지점의 물때), tideDone, done(한 번은 다 받아 봤다 — 그 뒤로는 스켈레톤을 그리지 않는다) }
    var _html = {};                         // 지점 열쇠 → 마지막으로 그린 카드 글(같으면 다시 그리지 않는다)
    var _openBuoy = null;                   // 열려 있는 부이 관측 칸 { zone, id } — 화면 전체에서 하나만(기록 25)
    var _hovPt = '';                        // 마우스가 올라가 있는 관심 지점 카드의 열쇠
    var _hovStar = '';                      // 거꾸로 — 지도에서 마우스가 올라가 있는 별의 지점 열쇠(그 카드에 노란 테두리 — 기록 83 내-9)
    var _vis = null;                        // 시정 지도 { key, data, pin, view:{center, zoom} }
    var _visTimer = 0, _visWant = '';
    var _mode = '';                         // 지도에서 고르는 중 — 'tide'(조석 지점 여럿 고르기) · 'loc'(바다를 여럿 찍어 해점 추가) · ''(평소). 기록 35
    // 조석 지점 고르기 — 해양지도 「조석」과 같은 묶음(기록 42): 멀리서는 구역 말풍선(_trl), 가까이서는 지점 · 「○○ 등 N개소」 말풍선(_tl), 고른 지점은 언제나 따로(_tsl)
    var _tsrc = null, _trsrc = null, _tssrc = null, _tl = null, _trl = null, _tsl = null, _tsel = {}, _tpts = null, _tres = null, _tspread = null;
    var _lsrc = null, _ll = null, _lsel = [], _lmsg = '';   // 해점 고르기 — 찍은 점 [{ lat, lon, coord, zone, name, err }]
    var _edit = '', _del = {};              // 편집 중인 묶음 'z'(해역) · 'p'(지점) · '' / 지우려고 ✕ 한 카드 { 'z:이름' | 'p:열쇠': 1 }. 기록 36
    var _spl = null, _mapWNow = 0;          // 지도 폭 끌기(기록 37)
    var FOLD_W = 22;                        // 지도를 접었을 때 남는 띠의 폭(기록 50)
    var _folded = false, _foldT = 0;        // 지도를 접어 두었는가 · 접고 펴는 움직임이 끝나기를 기다리는 타이머
    var _barHv = null;                      // 3일 막대에서 마우스가 가리키는 자리의 금(기록 38)
    var _tyHtml = null;                     // 마지막으로 그린 태풍 띠의 글(같으면 다시 그리지 않는다 — 기록 48)
    var _escOf = {}, _escOpen = {};         // 해역마다의 격상 가능성 안내(앱의 zoneEscalations 결과) · 펼쳐 둔 해역 { 이름: 1 } (기록 46)
    var _order = null;                      // { zones: [해역 이름…] | null, points: [지점 열쇠…] | null }
    var _drag = null;
    var _renderPending = false;
    var _lastPull = 0, _pulling = false, _pullFail = false;
    var _vals = {}, _flash = {};            // 바뀐 곳 빛남 — 요소 열쇠 → 앞의 값 / 빛나기 시작한 때

    function _esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function _q(s) { return String(s).replace(/["\\]/g, '\\$&'); }
    function _P() { return window.PcPlace; }
    function _D() { return window.PcHomeData; }
    function _A() { return window.appState || null; }
    /** 스켈레톤 한 토막(기록 57) — 불러오는 동안 글 대신 놓는 회색 자리(모양은 pc_shell.css §16). w 는 px 숫자나 '60%' 같은 글, h 는 px, inl 이면 글 줄 안에 */
    function _sk(w, h, inl) { return '<span class="pcx-sk' + (inl ? ' i' : '') + '" style="width:' + (typeof w === 'number' ? w + 'px' : w) + (h ? ';height:' + h + 'px' : '') + '" aria-hidden="true"></span>'; }
    var SR_WAIT = '<span class="pcx-sr">불러오는 중</span>';
    // 처음 받는 중인가 — 특보를 아직 한 번도 못 받았을 때 · 해역 평균을 아직 못 읽었을 때 · 해역 경계를 아직 못 받았을 때.
    //   화면을 열고 20초가 지나도 안 오면 스켈레톤을 그만두고 전처럼 「없음」으로 적는다(끝없이 흐르지 않게)
    var _waitOver = false, _waitT = 0;
    function _waitAlerts() { var A = _A(); return !_waitOver && !(A && A.lastUpdated); }
    function _waitAvg() { var st = window.ZoneAvg && window.ZoneAvg._state; return !_waitOver && !!st && !st.loaded; }
    function _waitZones() { return !_waitOver && !!_P() && !_P().isReady(); }
    function _pad(n) { return (n < 10 ? '0' : '') + n; }
    /** 예비 1 · 주의보 2 · 경보 3 (pc_place.js 의 _rank 와 같은 규칙 — 그 함수는 밖으로 나와 있지 않다) */
    function _rank(a) { return a.isPreliminary ? 1 : a.level === '경보' ? 3 : 2; }

    // ── 카드 순서(이 PC의 브라우저에만 기억) ────────────────────────────────

    function _orderLoad() {
        _order = { zones: null, points: null, mapW: null, mapFold: null };
        try {
            var o = JSON.parse(localStorage.getItem(ORDER_KEY) || 'null');
            if (o && Array.isArray(o.zones)) _order.zones = o.zones.map(String);
            if (o && Array.isArray(o.points)) _order.points = o.points.map(String);
            if (o && isFinite(+o.mapW) && +o.mapW >= MAPW_MIN) _order.mapW = Math.round(+o.mapW);
            if (o && o.mapFold) _order.mapFold = 1;                                             // 지도를 접어 둔 채로 닫았다(기록 50)
        } catch (e) { /* 값이 깨졌거나 읽기가 막혔으면 자동 순서로 */ }
    }
    /** 사용자가 카드를 놓았을 때 · [자동 순서로]를 눌렀을 때만 부른다 */
    function _orderSave() {
        try {
            if (!_order.zones && !_order.points && !_order.mapW && !_order.mapFold) localStorage.removeItem(ORDER_KEY);
            else localStorage.setItem(ORDER_KEY, JSON.stringify(_order));
        } catch (e) { /* 쓰기가 막힌 브라우저에서는 이 창에서만 순서가 유지된다 */ }
    }
    /** 저장한 순서대로 늘어놓는다 — 목록에 없는 새것은 맨 뒤에 원래 차례로 붙는다 */
    function _sortBy(list, saved, keyOf) {
        if (!saved) return list;
        var at = {}; saved.forEach(function (k, i) { at[k] = i; });
        return list.map(function (x, i) { var k = keyOf(x); return { x: x, o: k in at ? at[k] : 1e6 + i }; }).sort(function (a, b) { return a.o - b.o; }).map(function (r) { return r.x; });
    }

    // ── 자료 ─────────────────────────────────────────────────────────────

    /** 해역 목록 — 관심 해역으로 고른 것만. 둘째 줄의 수(풍랑 / 태풍)는 내 관심 해역(countsMine) · 전국(counts) 둘 다 */
    function _zones() {
        var names = [];
        if (typeof SUB_REGION_ZONES !== 'undefined') Object.keys(SUB_REGION_ZONES).forEach(function (sub) { SUB_REGION_ZONES[sub].forEach(function (n) { if (names.indexOf(n) < 0) names.push(n); }); });
        ((_A() && _A().alerts) || []).forEach(function (a) { if (!a.isCoastal && a.zoneName && names.indexOf(a.zoneName) < 0) names.push(a.zoneName); });
        var mine = typeof UserSettings !== 'undefined' && typeof UserSettings.hasInterestZones === 'function' && UserSettings.hasInterestZones();
        var infos = names.map(function (n) { return _P().zoneInfo(n); });
        // 종류마다 따로 해역 수를 센다 — 한 해역에서 그 종류의 가장 높은 등급 하나만(기록 26)
        var counts = { wave: { warn: 0, adv: 0, pre: 0 }, ty: { warn: 0, adv: 0, pre: 0 } }, active = 0, mapTy = false;
        var countsMine = { wave: { warn: 0, adv: 0, pre: 0 }, ty: { warn: 0, adv: 0, pre: 0 } };   // 둘째 줄의 「내 관심 해역」 몫 — 전국과 **같은 규칙**으로 센다(나란히 놓이는 두 수의 기준이 달라지지 않게. 기록 83 내-3)
        var lg = { w3: false, w2: false, w1: false, t3: false, t2: false };                       // 지도에 지금 칠해진 것 — 범례에는 이것만 적는다(기록 67). _zoneStyle 과 같은 갈래
        infos.forEach(function (z) {
            var w = 0, t = 0;
            z.alerts.forEach(function (a) { var r = _rank(a), k = String(a.warnType || ''); if (k.indexOf('태풍') >= 0) t = Math.max(t, r); else if (k.indexOf('풍랑') >= 0) w = Math.max(w, r); });
            if (w) counts.wave[WARN_CLS[w]]++;
            if (t) counts.ty[WARN_CLS[t]]++;
            if (mine && UserSettings.isVisible(z.name)) { if (w) countsMine.wave[WARN_CLS[w]]++; if (t) countsMine.ty[WARN_CLS[t]]++; }
            if (z.top) active++;
            if (z.top && _mapTy(z)) { mapTy = true; lg['t' + z.top] = true; }
            else if (z.top) lg['w' + z.top] = true;
        });
        var list = mine ? infos.filter(function (z) { return UserSettings.isVisible(z.name); }) : [];
        if (_order && _order.zones) list = _sortBy(list, _order.zones, function (z) { return z.name; });
        else list = list.map(function (z, i) { return { z: z, i: i, s: _zScore(z) }; }).sort(function (a, b) { return b.s - a.s || a.i - b.i; }).map(function (x) { return x.z; });
        return { mine: mine, list: list, counts: counts, countsMine: countsMine, total: names.length, active: active, mapTy: mapTy, lg: lg };
    }
    // 특보 하나의 종류 · 등급 · 이름. 앱 자료에서 isPreliminary 는 「아직 발효 전」(발표된 정식 특보 포함)이고, 예비특보는 level 이 「예비」다(alerts/escalation.js zoneTrend 설명)
    function _aKind(a) { var k = String((a && a.warnType) || ''); return k.indexOf('태풍') >= 0 ? 'ty' : k.indexOf('풍랑') >= 0 ? 'wave' : ''; }
    function _aLv(a) { var l = String((a && a.level) || ''); return l.indexOf('경보') >= 0 ? 'warn' : l.indexOf('주의') >= 0 ? 'adv' : 'pre'; }
    /** 특보 꼬리표 하나 — 태풍 특보는 .ty(꽉 찬 색), 풍랑은 옅은 바탕 + 테두리(기록 58. 모양은 pc_shell.css §17). 예: _badge(풍랑주의보, 'up') → [풍랑주의보 ▲] */
    function _badge(a, tr) {
        // tr: 'up' = 더 높은 특보가 올 예정 · 격상 가능성(▲) / 'down' = 더 낮은 특보로 내려갈 예정(▼) — 꼬리표 **안** 오른쪽 끝(휴대폰 화면의 특보 카드와 같은 자리 · 같은 글자. 기록 60)
        var t = tr === 'up' ? '<i class="pch-trend up" title="높은 단계로 올라갈 예정 · 가능성" aria-label="높은 단계로 올라갈 예정·가능성">▲</i>'
            : tr === 'down' ? '<i class="pch-trend down" title="낮은 단계로 내려갈 예정" aria-label="낮은 단계로 내려갈 예정">▼</i>' : '';
        return '<span class="pcx-cell pcx-lv-' + _aLv(a) + (_aKind(a) === 'ty' ? ' ty' : '') + (t ? ' has-tr' : '') + '">' + _esc(_aName(a)) + t + '</span>';
    }
    /** 꼬리표에 달 세모 — 앱의 규칙 그대로(forecast/alerts/escalation.js zoneTrend · render.js createAlertElement):
     *  다가오는 특보가 지금보다 높으면 'up', 낮으면 'down'(높낮이 = 종류 먼저 태풍 > 풍랑, 같으면 경보 > 주의보. 예비특보는 견주지 않는다).
     *  그런 것이 없어도 기상청이 알린 「격상 가능성」이 있으면 'up'. 둘이 엇갈리면 발표된 쪽('down')을 따른다.
     *  예: 풍랑주의보 발효 중 + 풍랑경보 발효 예정 → 'up' · 태풍경보 발효 중 + 풍랑경보 발효 예정 → 'down' · 풍랑주의보 + 풍랑 예비특보 → '' */
    function _trend(cur, ups, escN) {
        var t = ''; try { t = typeof window.zoneTrend === 'function' ? window.zoneTrend({ current: cur, upcoming: ups }) || '' : ''; } catch (e) { t = ''; }
        return t === 'down' ? 'down' : t === 'up' || escN ? 'up' : '';
    }
    function _escList(z, cur, ups) {
        try { return typeof window.zoneEscalations === 'function' ? window.zoneEscalations(z.name, { current: cur, upcoming: ups }) || [] : []; } catch (e) { return []; }
    }
    /** 보이는 순서만 — 한 해역에 태풍 · 풍랑이 함께면 태풍이 앞(원래 순서는 그대로 둔다) */
    function _tyFirst(list) { return list.map(function (a, i) { return [a, i]; }).sort(function (x, y) { return (_aKind(y[0]) === 'ty') - (_aKind(x[0]) === 'ty') || x[1] - y[1]; }).map(function (x) { return x[0]; }); }
    function _aName(a) { var lv = _aLv(a); return String(a.warnType || '') + (lv === 'pre' ? ' 예비' : lv === 'warn' ? '경보' : '주의보'); }
    // ── 기록 59 · 60(사용자 2026-12-09 「지도에서는 현재 발효 되어 있는 것을 기준으로」 · 「태풍과 풍랑은 동시에 발효될 수 없음. 하나가 끝나고 하나가 시작되는 것 … 뱃지 안에 윗세모 또는 아랫세모로」) ──
    /** 지금 발효 중인 특보 — 꼬리표는 맨 앞의 하나만 쓴다(태풍 · 풍랑은 함께 발효되지 않는다). 자료가 잠깐 겹쳐 와도 흔들리지 않게 높은 급 · 태풍이 앞 */
    function _curSort(cur) {
        var R = { warn: 3, adv: 2, pre: 1 };
        return cur.map(function (a, i) { return [a, i]; }).sort(function (x, y) { return R[_aLv(y[0])] - R[_aLv(x[0])] || (_aKind(y[0]) === 'ty') - (_aKind(x[0]) === 'ty') || x[1] - y[1]; }).map(function (x) { return x[0]; });
    }
    /** 지도에서 이 해역에 태풍 점무늬를 얹을지 — **지금 발효 중인 태풍 특보**가 있을 때만. 다가오는 태풍 특보는 보지 않는다.
     *  (발효 전인 태풍 특보만 있는 해역은 없다 — 태풍 특보가 올 정도면 풍랑주의보 · 경보가 이미 발효 중이다. 사용자 2026-12-09, 기록 61)
     *  예: 풍랑경보 발효 중 + 태풍주의보 발효 예정 → false(빨강만) · 태풍주의보 발효 중 → true(주황 + 점무늬) */
    function _mapTy(z) {
        return ((z && z.alerts) || []).some(function (a) { return !a.isPreliminary && _aKind(a) === 'ty'; });
    }
    /** 자동 순서의 점수 — 태풍 경보 > 태풍 주의보 > 풍랑 경보 > 풍랑 주의보 > 예비 > 없음(기록 44). 같은 등급이면 이미 발효 중인 쪽이 앞 */
    function _zScore(z) {
        var best = 0;
        (z.alerts || []).forEach(function (a) {
            var k = _aKind(a), lv = _aLv(a);
            var sc = lv === 'pre' ? (k === 'ty' ? 20 : 10) : (k === 'ty' ? 50 : 30) + (lv === 'warn' ? 10 : 0) + (a.isPreliminary ? 0 : 5);
            if (sc > best) best = sc;
        });
        return best;
    }
    /** 내 관심 해역의 특보별 곳수 — 한 해역에서 종류(태풍 · 풍랑)마다 가장 높은 것 하나만 센다. 발표되어 아직 발효 전인 정식 특보도 그 등급으로 센다 */
    function _myCounts(list) {
        var c = { ty: { warn: 0, adv: 0, pre: 0 }, wave: { warn: 0, adv: 0, pre: 0 } }, R = { pre: 1, adv: 2, warn: 3 }, N = ['', 'pre', 'adv', 'warn'];
        list.forEach(function (z) {
            var b = { ty: 0, wave: 0 };
            (z.alerts || []).forEach(function (a) { var k = _aKind(a); if (k && R[_aLv(a)] > b[k]) b[k] = R[_aLv(a)]; });
            if (b.ty) c.ty[N[b.ty]]++;
            if (b.wave) c.wave[N[b.wave]]++;
        });
        return c;
    }
    /** 「2026년 12월 09일 06시 00분」 → 「9일 06시」 · 「09일 오후(12시~18시)」 → 「9일 12~18시」.
     *  「밤 · 오후 · 늦은 오후」 같은 말은 빼고 괄호 안의 시간 범위만 적는다 — 「밤」만으로는 언제부터 언제까지인지 알 수 없다(사용자 2026-12-08, 기록 52).
     *  범위가 안 적혀 온 것만 기상청이 쓴 말 그대로 둔다(지어내지 않는다) */
    function _shortT(s) {
        if (!s) return '';
        var f = /(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*(\d{1,2})시/.exec(s);
        if (f) return (+f[3]) + '일 ' + f[4] + '시';
        var r = /(\d{1,2})일[^(]*\(\s*(\d{1,2})시\s*~\s*(\d{1,2})시\s*\)/.exec(s);
        if (r) return (+r[1]) + '일 ' + _pad(+r[2]) + '~' + _pad(+r[3]) + '시';
        var z = /(\d{1,2})일\s*([^(\s]+(?:\s[^(\s]+)?)/.exec(s);
        return z ? (+z[1]) + '일 ' + z[2] : s;
    }
    /** 그 해역의 해제 예상(예비특보뿐이면 발효 예상) 시각 — 위의 범위 꼴로. 계산은 특보 화면의 것(PcWarn.liftOf)을 그대로 쓰고 글만 다시 줄인다 */
    function _liftT(z) {
        var l = null;
        try { l = window.PcWarn && typeof window.PcWarn.liftOf === 'function' ? window.PcWarn.liftOf(z.alerts) : null; } catch (e) { l = null; }
        return l && l.full ? _shortT(l.full) : String(z.lift || '').replace(/부터$/, '');
    }
    /** 관심 지점 — 해점(지도에서 고른 곳) + 즐겨찾기한 조석 지점. 열쇠: 'loc:<id>' / 'tp:<id>' */
    function _points() {
        var out = [], locs = [];
        try { locs = (window.oceanFav && typeof window.oceanFav.locationGetAll === 'function' ? window.oceanFav.locationGetAll() : []) || []; } catch (e) { locs = []; }
        locs.forEach(function (p) { if (p && isFinite(+p.lat) && isFinite(+p.lon)) out.push({ key: 'loc:' + p.id, kind: 'loc', name: p.name || '내 지점', lat: +p.lat, lon: +p.lon }); });
        (_D() ? _D().tideFavsNow() : []).forEach(function (p) { out.push({ key: 'tp:' + p.id, kind: 'tide', name: p.name, lat: +p.lat, lon: +p.lon, src: p }); });
        return _order && _order.points ? _sortBy(out, _order.points, function (p) { return p.key; }) : out;
    }
    /** 해역 카드 두 줄에 들어가는 장수 — 가운데 칸 폭 ÷ 카드 최소 폭(pc_home.css .pch-zones 의 236px + 틈 10px) */
    function _cols() { var w = _main ? _main.clientWidth - 40 : 0; return w > 0 ? Math.max(1, Math.floor((w + 10) / 246)) : 4; }
    function _cap() { return Math.max(4, _cols() * 2) || CAP_ZONE; }
    function _signature() {
        var A = _A(), a = (A && A.alerts) || [];
        var us = typeof UserSettings !== 'undefined' ? JSON.stringify(UserSettings.settings || {}) : '';
        return a.length + '|' + (A && A.lastUpdated) + '|' + us + '|' + _points().map(function (p) { return p.key; }).join(',') + '|' + (_P() && _P().isReady());
    }

    // ── 뼈대 ─────────────────────────────────────────────────────────────

    function _build() {
        _built = true;
        _root = document.createElement('div');
        _root.id = 'pcx-home';
        _root.innerHTML =
            '<div class="pcx-bar pch-bar"><h1>내 바다</h1><span class="pcx-time" data-now></span><span class="pcx-vsep"></span>' +
              '<div class="pch-kpis" data-kpi></div><span class="pcx-grow"></span>' +
              '<span class="pch-upd" data-upd title="특보 · 부이 자료를 1분마다 다시 받습니다"></span>' +
            '</div>' +
            '<div class="pch-ty" data-ty role="region" aria-label="태풍" hidden></div>' +
            '<main class="pch-main" data-main></main>' +
            '<aside class="pch-side"><div class="pch-split" data-split role="separator" aria-orientation="vertical" tabindex="0" aria-label="지도 크기 바꾸기" title="끌어서 지도 크기 바꾸기 · 두 번 누르면 원래 크기 (키보드: ← →)"></div>' +
            '<button type="button" class="pch-fold" data-fold aria-expanded="true" aria-controls="pch-map" aria-label="지도 접기" title="지도 접기"><i class="fa-solid fa-chevron-right"></i><span class="lb">지도</span></button>' +
            '<div class="pch-mapwrap" data-mapwrap><div id="pch-map"></div><div class="pcx-tip" data-tip hidden></div><div class="pcx-tip pch-ctip" data-ctip hidden></div>' +
              '<div class="pch-maplbl" data-maplbl hidden></div>' +
              '<div class="pch-maphint" data-maphint hidden></div>' +
              '<div class="pcx-maplegend pch-lg" data-lg aria-label="지도 범례" hidden></div>' +
              '<div class="pch-tylg" data-tylg aria-label="태풍 범례" hidden></div>' +
              '<div class="pch-tbar" data-tbar role="group" aria-label="지도에서 고른 지점" hidden></div></div></aside>' +
            '<div class="pcx-tip pch-btip" data-btip hidden></div>';
        document.body.appendChild(_root);
        _main = _root.querySelector('[data-main]');
        _root.addEventListener('click', _onClick);
        _root.addEventListener('keydown', function (e) {
            var t = e.target;
            if (t && t.classList && t.classList.contains('pch-grip')) { _gripKey(e); return; }
            if (t && t.hasAttribute && t.hasAttribute('data-lname')) { if (e.key === 'Enter') { e.preventDefault(); _locAdd(); } return; }
            if ((e.key === 'Enter' || e.key === ' ') && t && t.getAttribute && t.getAttribute('role') === 'button') { e.preventDefault(); t.click(); }
        });
        _main.addEventListener('mouseover', _onOver);
        _main.addEventListener('mouseout', _onOut);
        _main.addEventListener('mousemove', _onSparkMove);
        _main.addEventListener('mousemove', _onBarMove);
        _main.addEventListener('mouseleave', function () { _root.querySelector('[data-btip]').hidden = true; if (_barHv) { _barHv.hidden = true; _barHv = null; } });
        _root.addEventListener('input', function (e) {                                          // 찍은 해점의 이름을 고치면 바로 기억한다(지도에 점을 더 찍어도 적은 글이 남게)
            var t = e.target, i = t && t.getAttribute ? t.getAttribute('data-lname') : null;
            if (i != null && _lsel[+i]) { _lsel[+i].name = t.value; _lsel[+i].err = ''; }
        });
        _main.addEventListener('scroll', function () { _root.querySelector('[data-btip]').hidden = true; if (_barHv) { _barHv.hidden = true; _barHv = null; } }, { passive: true });   // 굴리면 막대 말풍선은 치운다
        _splitInit();
        _root.addEventListener('pointerdown', _dragDown);
        _root.addEventListener('pointermove', _dragMove);
        _root.addEventListener('pointerup', function (e) { _dragUp(e, false); });
        _root.addEventListener('pointercancel', function (e) { _dragUp(e, true); });
    }

    function _onClick(e) {
        var b, P = _P(), t = e.target;
        if (t.closest('.pch-grip')) return;                                                    // 손잡이는 끌기만
        // 편집(기록 36) — [편집] → 카드의 ✕(다시 누르면 되돌림) → [저장]을 눌러야 지워진다
        if ((b = t.closest('[data-del]'))) { var dk = b.getAttribute('data-del'); if (_del[dk]) delete _del[dk]; else _del[dk] = 1; _render(); return; }
        if ((b = t.closest('[data-edit]'))) { _edit = b.getAttribute('data-edit'); _del = {}; _render(); return; }
        if (t.closest('[data-editcancel]')) { _edit = ''; _del = {}; _render(); return; }
        if (t.closest('[data-editsave]')) { _editSave(); return; }
        // 관심 지점 추가 — 오른쪽 지도에서 고른다(기록 35)
        if (t.closest('[data-addtide]')) { _modeSet('tide'); return; }
        if (t.closest('[data-addloc]')) { _modeSet('loc'); return; }
        if (t.closest('[data-modecancel]')) { _modeSet(''); return; }
        if (t.closest('[data-tideadd]')) { _tideAdd(); return; }
        if (t.closest('[data-locadd]')) { _locAdd(); return; }
        if ((b = t.closest('[data-lrm]'))) { _lsel.splice(+b.getAttribute('data-lrm'), 1); _lmsg = ''; _locSync(); return; }
        if (t.closest('[data-tbar]')) return;
        if (t.closest('[data-addzone]')) { _zoneSetup(); return; }
        if (t.closest('[data-fold]')) { _foldSet(!_folded); _order.mapFold = _folded ? 1 : null; _orderSave(); return; }   // 지도 접기 · 펴기 — 단추로 바꾼 것만 기억한다(기록 50)
        if (t.closest('[data-allzones]')) { _allZones = !_allZones; _render(); return; }
        // 태풍 띠(기록 48) — [진로 자세히]는 해양지도의 태풍 화면으로 · [닫기]는 지난 자료 보기를 끝낸다
        if ((b = t.closest('[data-tygo]'))) { if (window.PcHomeTy) window.PcHomeTy.go(b.getAttribute('data-tygo')); return; }
        if ((b = t.closest('[data-autoord]'))) { _order[b.getAttribute('data-autoord')] = null; _orderSave(); _render(); return; }
        // 해역 카드의 부이 단추 · 관측 칸 — 카드의 원래 동작(특보 화면으로)으로 넘어가지 않는다
        if ((b = t.closest('[data-zbtn]'))) {
            var zone = b.getAttribute('data-zb'), id = b.getAttribute('data-zbtn');
            _openBuoy = _openBuoy && _openBuoy.zone === zone && _openBuoy.id === id ? null : { zone: zone, id: id };
            _render(); return;
        }
        if (t.closest('.pch-zb')) return;
        if ((b = t.closest('[data-vis]'))) { _visClick(b.getAttribute('data-vis')); return; }   // 시정 칸 — 누르면 고정
        if (_edit === 'z' && t.closest('.pch-zone[data-card]')) return;                         // 편집 중에는 해역 카드를 눌러도 특보 화면으로 가지 않는다
        if ((b = t.closest('[data-esc]'))) { var en = b.getAttribute('data-esc'); if (_escOpen[en]) delete _escOpen[en]; else _escOpen[en] = 1; _render(); return; }   // 「격상 가능성」 — 카드 안에서 펼치고 접는다(기록 46)
        if (t.closest('.pch-esc')) return;                                                      // 펼친 안내 안을 눌러도 특보 화면으로 가지 않는다
        if ((b = t.closest('[data-ptzone]'))) { P.go('zone', b.getAttribute('data-ptzone')); return; }
        if ((b = t.closest('[data-pt]'))) { var p = _points().filter(function (x) { return x.key === b.getAttribute('data-pt'); })[0]; if (p) P.go('point', p.lat, p.lon); return; }
        if ((b = t.closest('[data-zone]'))) { P.go('zone', b.getAttribute('data-zone')); return; }
    }

    // 바깥 누름 · Esc — 열린 부이 관측 칸을 닫고(기록 25), 고정한 시정 지도를 푼다(기록 28)
    document.addEventListener('pointerdown', function (e) {
        if (!_on) return;
        var t = e.target, redraw = false;
        if (_openBuoy && !(t.closest && (t.closest('.pch-zbinfo') || t.closest('.pch-zbtn')))) { _openBuoy = null; redraw = true; }
        if (_vis && _vis.pin && !(t.closest && t.closest('[data-vis]'))) _visHide(true);
        if (redraw) setTimeout(function () { if (_on) _render(); }, 0);                        // 누른 것의 원래 동작이 먼저 끝난 뒤에 그린다
    }, true);
    document.addEventListener('keydown', function (e) {
        if (!_on || e.key !== 'Escape') return;
        if (_drag) { _dragUp(null, true); return; }
        if (_mode) { _modeSet(''); return; }
        if (_edit) { _edit = ''; _del = {}; _render(); return; }
        if (_vis && _vis.pin) { _visHide(true); return; }
        if (_openBuoy) { _openBuoy = null; _render(); }
    });

    // ── 그리기 ───────────────────────────────────────────────────────────

    function _render() {
        if (!_built || !_P()) return;
        if (_drag && _drag.on) { _renderPending = true; return; }                              // 끄는 동안에는 다시 그리지 않는다(놓은 뒤에 한 번)
        _sig = _signature();
        var Z = _zones(), pts = _points(), wa = _waitAlerts();
        var now = new Date();
        _root.querySelector('[data-now]').innerHTML = (now.getMonth() + 1) + '월 ' + now.getDate() + '일(' + '일월화수목금토'[now.getDay()] + ') <b>' + _pad(now.getHours()) + ':' + _pad(now.getMinutes()) + '</b>';
        _root.querySelector('[data-kpi]').innerHTML = _kpiHtml(Z.counts, Z.mine && Z.list.length ? Z.countsMine : null);
        _lgLast = { lg: Z.lg, n: pts.length }; _lgDraw();
        _root.querySelector('[data-upd]').outerHTML = _updHtml();
        _tyDraw(pts);

        var h = '';
        // ① 내 관심 해역
        var cap = _cap();                                                                       // 두 줄에 들어가는 칸 수 — 맨 끝의 [+ 관심 해역 추가] 칸도 한 칸을 쓴다
        if (Z.list.length + 1 > cap) cap -= 1; else cap = Z.list.length;
        _colsAt = _cols();
        var shown = _allZones ? Z.list : Z.list.slice(0, cap);
        if (_edit === 'z' && !(Z.mine && Z.list.length)) { _edit = ''; _del = {}; }
        // 머리줄 — 「총 20곳 · 태풍경보 n곳 · 태풍주의보 n곳 · 풍랑경보 n곳 · 풍랑주의보 n곳 · 예비특보 n곳」. 0곳인 것은 적지 않는다(기록 44)
        var mc = _myCounts(Z.list), cnt = function (cls, label, n) { return n ? '<span class="pch-cnt ' + cls + '"><i></i>' + label + ' <b>' + n + '</b>곳</span>' : ''; };
        var cnts = cnt('warn', '태풍경보', mc.ty.warn) + cnt('adv', '태풍주의보', mc.ty.adv) + cnt('warn', '풍랑경보', mc.wave.warn) + cnt('adv', '풍랑주의보', mc.wave.adv) +
            cnt('pre', '태풍 예비특보', mc.ty.pre) + cnt('pre', '풍랑 예비특보', mc.wave.pre);
        h += '<section class="pch-sec"><header><h2>내 관심 해역</h2><span class="pch-cnts">총 <b>' + Z.list.length + '</b>곳' + (Z.mine ? (wa ? _sk(150, 12, true) : cnts) : '') + '</span><span class="pcx-grow"></span>' +
            (Z.mine && Z.list.length ? _editBar('z', !!_order.zones) : '') + '</header>';                // 머리줄 오른쪽에는 [관심 해역 편집]만(기록 36)
        if (!Z.mine) {
            h += '<div class="pch-guide"><i class="fa-regular fa-lightbulb pch-bulb"></i><div class="pch-gtxt"><b>관심 해역을 추가하면 그 해역의 특보만 여기에 모입니다</b>' +
                '<span>아직 고른 해역이 없습니다. 고르지 않은 해역은 이 자리에 나오지 않습니다(앱의 「관심 해역」 설정과 같은 것입니다).</span>' +
                (wa ? '<span>' + _sk(340, 11, true) + '</span>' : '<span>지금 전국 ' + Z.total + '곳 가운데 <em>' + Z.active + '곳</em>에 특보가 걸려 있습니다. 전체는 오른쪽 지도와 「특보」 화면에서 봅니다.</span>') +
                '<button type="button" class="pcx-btn" data-addzone><i class="fa-solid fa-plus"></i>관심 해역 추가</button></div></div>';
        } else {
            h += '<div class="pch-zones">' + shown.map(_zoneCard).join('') +
                '<div class="pch-zone add" data-addzone role="button" tabindex="0"><b><i class="fa-solid fa-plus"></i>관심 해역 추가</b><span>고른 해역만 이 자리에 나옵니다</span></div></div>';
            if (Z.list.length > cap) h += '<button type="button" class="pch-more" data-allzones>' + (_allZones ? '접기' : '나머지 ' + (Z.list.length - cap) + '곳 모두 보기') + '</button>';
        }
        h += '</section>';

        // ② 내 관심 지점
        var nLoc = pts.filter(function (p) { return p.kind === 'loc'; }).length;
        if (_edit === 'p' && !pts.length) { _edit = ''; _del = {}; }
        h += '<section class="pch-sec"><header><h2>내 관심 지점</h2><span>' + pts.length + '곳' + (pts.length ? ' · 해점 ' + nLoc + ' · 조석 지점 ' + (pts.length - nLoc) : '') + '</span><span class="pcx-grow"></span>' +
            (pts.length ? _editBar('p', !!_order.points) : '') + '</header>';
        if (pts.length) {
            _html = {};
            // 카드들 끝에 [+ 관심 지점 추가] 칸 — 해역의 [+ 관심 해역 추가] 칸과 같은 모양(기록 35)
            h += '<div class="pch-pts">' + pts.map(function (p) { return (_html[p.key] = _pointCard(p)); }).join('') +
                '<div class="pch-pt add"><b><i class="fa-solid fa-plus"></i>관심 지점 추가</b><span>오른쪽 지도에서 골라 추가합니다</span><div class="pch-addbtns">' + _addBtn('tide', nLoc) + _addBtn('loc', nLoc) + '</div></div></div>';
        } else h += _ptGuide(nLoc);
        h += '</section>';

        var ae = document.activeElement, fsel = _focusSel(ae), top = _main.scrollTop;
        _main.innerHTML = h;
        _main.scrollTop = top;
        if (fsel) { var f = _main.querySelector(fsel); if (f) try { f.focus({ preventScroll: true }); } catch (e) { /* 초점을 못 돌려도 화면은 그대로 */ } }
        _escFill();
        _afterDraw(_root);
        var mwrap = _root.querySelector('[data-mapwrap]'); if (mwrap) mwrap.classList.toggle('is-wait', _waitZones());   // 해역 경계를 받는 동안 지도 위로 빛이 흐른다(기록 57)
        _ensureMap();
        _syncMap(Z, pts);
        _loadPoints(pts);
    }
    /** 태풍 띠(기록 48) — 태풍이 있을 때만 둘째 줄 아래에 한 태풍에 한 줄. 글이 달라졌을 때만 다시 넣고, 띠가 생기거나 없어지면 지도 크기를 다시 잰다 */
    /** [+ 관심 해역 추가](카드 끝의 칸 · 빈 안내의 단추. 둘째 줄의 단추는 기록 56으로 뺐다) — 앱의 관심 해역 설정 창을 「이미 고른 해역은 그대로 둔 채」로 연다(기록 51).
     *  앱의 창은 처음 설정하는 사람용이라 그대로 열면 새로 고른 해역만 남고 전에 고른 해역이 꺼졌다. 저장 · 뒷정리는 앱의 창이 한다 */
    function _zoneSetup() {
        var done = function (skipped) {
            if (skipped) return;
            try {
                if (typeof window.showZoneSetupDoneToast === 'function') window.showZoneSetupDoneToast();
                if (typeof window.syncAlertZoneGear === 'function') window.syncAlertZoneGear();
            } catch (e) { /* 안내 띠를 못 띄워도 저장은 끝났다 */ }
            if (_on) _render();
        };
        if (typeof window.openZoneSetup === 'function') window.openZoneSetup(done, { keepCurrent: true });
        else if (typeof window.openAlertZoneSetup === 'function') window.openAlertZoneSetup();
    }
    function _tyDraw(pts) {
        var T = window.PcHomeTy, el = _root.querySelector('[data-ty]'), h = '';
        if (T) { T.load(); h = T.bandHtml(pts); }                                               // load 는 5분 안에 다시 부르면 아무 일도 하지 않는다
        // 태풍이 생기거나 없어지면 지도를 다시 맞춘다(태풍까지 넓히거나 되돌린다 — 기록 83 내-6). 새 통보문이 나온 것만으로는 다시 맞추지 않는다(보던 자리를 흩뜨리지 않게)
        var tk = T ? T.list().map(function (t) { return t.seq + (t.demo ? 'd' : ''); }).join(',') : '';
        if (tk !== _tyKey) { _tyKey = tk; _fitted = false; }
        if (h === _tyHtml) return;
        _tyHtml = h; el.innerHTML = h; el.hidden = !h;
        _root.querySelector('[data-tylg]').innerHTML = T ? T.legendHtml() : '';
        if (_map) _map.updateSize();
    }
    /** 지도 말풍선을 마우스 옆에 놓는다 — 지도의 오른쪽 절반에서는 마우스 왼쪽으로 펴서 지도 밖으로 잘리지 않게(기록 48) */
    function _tipPut(tip, px) {
        var sz = _map && _map.getSize();
        tip.classList.toggle('is-left', !!(sz && px[0] > sz[0] / 2));
        tip.style.left = px[0] + 'px'; tip.style.top = px[1] + 'px'; tip.hidden = false;
    }
    /** 지도의 태풍 층 · 범례 — 지도에서 지점을 고르는 중이거나 시정을 보는 중에는 잠깐 숨긴다 */
    function _tyMap() {
        var T = window.PcHomeTy; if (!T || !_map) return;
        var vis = !_mode && !(_vis && _vis.data);
        T.mapSync(_map, vis);
        var lg = _root.querySelector('[data-tylg]'); if (lg) lg.hidden = !(vis && T.count());
    }
    /** 관심 지점 카드 · 지도 말풍선의 특보 한 줄 — 해역 카드와 같은 이름(발표되어 아직 발효 전인 정식 특보를 「예비특보」라 적지 않는다 — 기록 45)
     *  @returns {{list: Array, tail: string, tr: string}} 꼬리표로 보일 특보 **하나**(지금 발효 중인 것, 없으면 다가오는 것) · 뒤에 붙는 글(「해제 예상 …」 / 「풍랑경보 발효 예상 …」) · tr = 꼬리표 안에 달 세모('up' · 'down' · '') */
    function _zStat(z) {
        var cur = _curSort(z.alerts.filter(function (a) { return !a.isPreliminary; })), ups = z.alerts.filter(function (a) { return a.isPreliminary; });
        var nx = ups.filter(function (a) { return _aLv(a) !== 'pre'; })[0] || null, tail = '', t;
        if (cur.length) { t = nx ? _shortT(nx.tmEf) : ''; tail = nx ? _aName(nx) + (t ? ' 발효 예상 ' + t : ' 발효 예정') : z.lift && z.liftKind !== 'pre' ? '해제 예상 ' + _liftT(z) : ''; }
        else if (ups.length) { t = _shortT(ups[0].tmEf); tail = t ? '발효 예상 ' + t : '발효 예정'; }
        return { list: cur.length ? cur.slice(0, 1) : ups.slice(0, 1), tail: tail, tr: _trend(cur[0] || null, ups, _escList(z, cur[0] || null, ups).length) };
    }
    /** 다시 그리기 전에 초점이 있던 요소를 다시 찾을 선택자(없으면 '') — 1분마다 다시 그려도 키보드 자리를 잃지 않게 */
    function _focusSel(el) {
        if (!el || !_main || !_main.contains(el) || !el.attributes) return '';
        var s = el.tagName.toLowerCase(), n = 0;
        for (var i = 0; i < el.attributes.length; i++) { var a = el.attributes[i]; if (/^data-/.test(a.name) && a.name !== 'data-v' && a.name !== 'data-vv') { s += '[' + a.name + '="' + _q(a.value) + '"]'; n++; } }
        return n ? s : '';
    }

    /** 둘째 줄의 특보 해역 수 — 풍랑 · 태풍을 따로 센다. **없는 것은 아예 적지 않는다**(묶음째로도, 0인 등급도) — 사용자 2026-12-08 「없는 요소가 있다면 표출 아예 안하고」(기록 58).
     *  예: 「풍랑 8 경보 18 주의보 6 예비」 · 태풍 특보가 있을 때만 「│ 태풍 2 경보 5 주의보」 · 하나도 없으면 「특보 없음」 */
    /** 지도 범례(기록 67 — 사용자 2026-12-09 「범례박스도 풍랑, 태풍 구분하도록」). 둘째 줄의 수(_kpiHtml)와 같은 기준:
     *  종류(풍랑 · 태풍)로 묶고, **지도에 지금 칠해진 것만** 적는다. 아무것도 없으면 빈 글(상자를 숨긴다).
     *   풍랑 = 민무늬 빨강(경보) · 주황(주의보) · 빗금(예비 — 발효 중인 것이 없고 다가오는 특보만 있는 해역)
     *   태풍 = 같은 색 위에 흰 점무늬(지금 태풍 특보가 발효 중인 해역 — _mapTy)
     *  예: 풍랑경보 2 · 풍랑주의보 15 해역, 관심 지점 1곳 → 「풍랑 ■경보 ■주의보 | ★ 내 관심 지점」 */
    var _lgLast = null, _lgNear = false;
    /** 범례를 다시 그린다 — 특보 · 지점이 바뀌었을 때(_render)와, 지도를 당겨 연안바다 · 평수구역 선이 보이기 시작하거나 사라질 때 */
    function _lgDraw() {
        var el = _root && _root.querySelector('[data-lg]'); if (!el || !_lgLast) return;
        _lgNear = _subNear();
        var h = _lgHtml(_lgLast.lg, _lgLast.n, _lgNear && !!(_ssrc && _ssrc.getFeatures().length));
        el.innerHTML = h; el.hidden = !h;
    }
    function _lgHtml(lg, nPts, near) {
        var DOT = 'radial-gradient(rgba(255,255,255,.85) 1px,transparent 1.6px) 0 0/5px 5px,';
        var sw = function (bg, line) { return '<i class="pcx-sw" style="background:' + bg + ';outline:1px solid ' + line + '"></i>'; };
        var grp = function (kind, icon, cls, items) {
            items = items.filter(Boolean);
            return items.length ? '<span class="g ' + cls + '"><b class="k"><i class="fa-solid ' + icon + '" aria-hidden="true"></i>' + kind + '</b>' + items.join('') + '</span>' : '';
        };
        lg = lg || {};
        return grp('풍랑', 'fa-water', 'wave', [
                lg.w3 && '<span>' + sw('rgba(229,72,77,.6)', 'var(--x-warn)') + '경보</span>',
                lg.w2 && '<span>' + sw('rgba(240,164,58,.5)', 'var(--x-adv)') + '주의보</span>',
                lg.w1 && '<span title="아직 발효 전 — 다가오는 특보만 있는 해역"><i class="pcx-sw pcx-lv-pre"></i>예비</span>']) +
            grp('태풍', 'fa-hurricane', 'ty', [
                lg.t3 && '<span title="지금 태풍경보가 발효 중인 해역">' + sw(DOT + 'rgba(229,72,77,.6)', 'var(--x-warn)') + '경보</span>',
                lg.t2 && '<span title="지금 태풍주의보가 발효 중인 해역">' + sw(DOT + 'rgba(240,164,58,.5)', 'var(--x-adv)') + '주의보</span>']) +
            (near ? '<span class="g sub"><span><i class="ln calm"></i>평수구역</span><span><i class="ln coast"></i>연안바다</span></span>' : '') +
            (nPts ? '<span class="pch-lgstar"><i class="fa-solid fa-star" aria-hidden="true"></i>내 관심 지점</span>' : '');
    }
    /** 기록 83 내-3(사용자 2026-12-11 「다 로하되 내 관심해역이 먼저 나오도록」) — 내 관심 해역의 수가 앞, 전국의 수가 뒤. 묶음마다 앞에 어느 쪽인지 적는다.
     *  예: 「내 관심 해역 풍랑 3 주의보 │ 전국 풍랑 7 주의보」. 관심 해역을 고르지 않았으면(mine 이 null) 전처럼 전국 것만 「… 전국 해역 기준」
     *  @param {object} c 전국의 수 @param {object|null} mine 내 관심 해역의 수(같은 규칙으로 센 것 — _zones) */
    function _kpiHtml(c, mine) {
        var LBL = { warn: '경보', adv: '주의보', pre: '예비' };
        if (_waitAlerts()) return '<div class="pch-kg">' + _sk(190, 16, true) + '</div>' + SR_WAIT;   // 특보를 처음 받는 중 — 숫자 자리에 스켈레톤(「특보 없음」으로 보이면 안 된다 — 기록 57)
        var part = function (n, key) {
            var grp = function (kind, icon, cls, m) {
                if (!(m.warn + m.adv + m.pre)) return '';
                return '<div class="pch-kg ' + cls + '"><span class="pch-kg-h"><i class="fa-solid ' + icon + '"></i>' + kind + '</span>' + ['warn', 'adv', 'pre'].filter(function (k) { return m[k]; }).map(function (k) {
                    return '<span class="pcx-kpi ' + k + '"><b data-v="kpi:' + key + cls + ':' + k + '">' + m[k] + '</b><span>' + LBL[k] + '</span></span>';
                }).join('') + '</div>';
            };
            var w = grp('풍랑', 'fa-water', 'wave', n.wave), t = grp('태풍', 'fa-hurricane', 'ty', n.ty);
            if (!w && !t) return '<div class="pch-kg off"><span class="pch-kg-none" data-v="kpi:' + key + 'none">특보 없음</span></div>';
            return w + (w && t ? '<span class="pcx-vsep"></span>' : '') + t;
        };
        if (!mine) return part(c, '') + '<span class="pch-kpinote">전국 해역 기준</span>';
        return '<span class="pch-kscope mine">내 관심 해역</span>' + part(mine, 'mine:') + '<span class="pcx-vsep pch-ksep"></span><span class="pch-kscope">전국</span>' + part(c, '');
    }
    /** 갱신 표시 — 마지막으로 특보를 받은 시각(앱이 받았든 이 화면이 받았든). 못 받았으면 주황 글씨 */
    function _updHtml() {
        var A = _A(), t = A && A.lastUpdated ? new Date(A.lastUpdated) : null;
        if (t && _lastPull && t.getTime() >= _lastPull) _pullFail = false;                    // 그 뒤에 앱이 스스로 받았으면 실패 표시를 지운다
        var hm = t && !isNaN(t.getTime()) ? _pad(t.getHours()) + ':' + _pad(t.getMinutes()) : '';
        var tip = '특보 · 부이 자료를 1분마다 다시 받습니다';
        if (!hm) return '<span class="pch-upd" data-upd title="' + tip + '">' + (_waitAlerts() ? _sk(104, 12, true) : '') + '</span>';
        if (_pullFail) return '<span class="pch-upd is-fail" data-upd title="다시 받지 못했습니다. 1분 뒤에 다시 시도합니다. 화면의 값은 마지막으로 받은 것입니다"><i class="fa-solid fa-triangle-exclamation"></i><b>' + hm + '</b> 이후 갱신 못 함</span>';
        return '<span class="pch-upd" data-upd title="' + tip + '"><i class="fa-solid fa-rotate"></i><b>' + hm + '</b> 갱신<span>· 1분마다</span></span>';
    }

    // 앞으로 3일 특보 막대 — 지금 3시간 전부터 72시간
    function _range() { var n = new Date(); n.setMinutes(0, 0, 0); var r0 = n.getTime() - 3 * 3600e3; return [r0, r0 + SPAN_H * 3600e3]; }
    function _bars(z) {
        var r = _range(), when = window.PcWarn && window.PcWarn.when;
        var pct = function (t) { return Math.max(0, Math.min(100, (t - r[0]) / (r[1] - r[0]) * 100)); };
        var h = '', ax = '', sig = [], d = new Date(r[0]); d.setHours(24, 0, 0, 0);
        var nowPct = pct(Date.now());
        while (d.getTime() < r[1]) {
            var x = pct(d.getTime());
            h += '<u style="left:' + x + '%"></u>';
            ax += '<span style="left:' + x + '%">' + (x - nowPct < 12.5 ? '' : d.getDate() + '일') + '</span>';   // 「지금」 글자와 겹칠 만큼 가까우면 날짜 글자를 숨긴다(금은 남는다)
            d = new Date(d.getTime() + 864e5);
        }
        z.alerts.forEach(function (a) {
            var lv = _aLv(a), s = when ? when(a.tmEf, 'start') : null, e = lv === 'pre' || !when ? null : when(a.tmCc, 'end');
            var st = s ? s.getTime() : r[0], en = e ? e.getTime() : r[1];
            if (en <= r[0] || st >= r[1]) return;
            var l = pct(st), w = Math.max(1.5, pct(en) - l), cls = lv + (_aKind(a) === 'ty' ? ' ty' : '');   // 태풍 기간 = 흰 점무늬(기록 58)
            sig.push(cls + (s ? s.getTime() : 0) + '-' + (e ? e.getTime() : 0));
            h += '<i class="' + cls + '" data-n="' + _esc(lv === 'pre' ? a.warnType + ' 예비특보' : _aName(a) + (a.isPreliminary ? '(발효 예정)' : '')) + '" style="left:' + l + '%;width:' + w + '%"></i>';
        });
        return '<div class="pch-tlw" aria-hidden="true"><div class="pch-tl" data-v="z:' + _esc(z.name) + ':tl" data-vv="' + sig.join(',') + '">' + h + '<s style="left:' + nowPct + '%"></s><b class="hv" hidden></b></div>' +
            '<div class="pch-tla"><span class="now" style="left:' + nowPct + '%">지금</span>' + ax + '</div></div>';
    }
    /** 3일 막대에 마우스를 올리면 — 그 자리가 몇 일 몇 시인지, 그때 걸려 있는 특보(기록 38) */
    function _onBarMove(e) {
        var w = e.target.closest ? e.target.closest('.pch-tlw') : null, tip = _root.querySelector('[data-btip]');
        if (_barHv && (!w || !w.contains(_barHv))) { _barHv.hidden = true; _barHv = null; }
        if (!w || (_drag && _drag.on)) { tip.hidden = true; return; }
        var tl = w.querySelector('.pch-tl'), rc = tl.getBoundingClientRect(), fr = Math.max(0, Math.min(1, (e.clientX - rc.left) / rc.width)), r = _range();
        var t = new Date(Math.round((r[0] + fr * (r[1] - r[0])) / 3600e3) * 3600e3), pct = fr * 100, names = [], segs = tl.querySelectorAll('i[data-n]');
        for (var i = 0; i < segs.length; i++) {
            var l = parseFloat(segs[i].style.left), ww = parseFloat(segs[i].style.width), n = segs[i].getAttribute('data-n');
            if (pct >= l && pct <= l + ww && names.indexOf(n) < 0) names.push(n);
        }
        var hv = tl.querySelector('.hv'); if (hv) { hv.style.left = pct + '%'; hv.hidden = false; _barHv = hv; }
        tip.innerHTML = '<b>' + t.getDate() + '일(' + '일월화수목금토'[t.getDay()] + ') ' + _pad(t.getHours()) + '시</b><small>' + (names.length ? _esc(names.join(' · ')) : '특보 없음') + '</small>';
        var rr = _root.getBoundingClientRect();
        tip.style.left = (e.clientX - rr.left) + 'px'; tip.style.top = (rc.top - rr.top) + 'px'; tip.hidden = false;
    }
    /** 머리줄 오른쪽 — 평소에는 [편집] 하나, 편집 중에는 안내 · [자동 순서로](순서를 바꿔 둔 때만) · [취소] · [저장] */
    function _editBar(kind, hasOrder) {
        var what = kind === 'z' ? '관심 해역' : '관심 지점';
        if (_edit !== kind) return '<button type="button" class="pcx-btn pch-editbtn" data-edit="' + kind + '"><i class="fa-solid fa-pen"></i>' + what + ' 편집</button>';
        var n = Object.keys(_del).length;
        return '<span class="pch-edithint">지울 카드의 <i class="fa-solid fa-xmark"></i>를 누른 뒤 [저장]</span>' +
            (hasOrder ? '<button type="button" class="pch-link" data-autoord="' + (kind === 'z' ? 'zones' : 'points') + '" title="끌어서 바꾼 순서를 지우고 ' + (kind === 'z' ? '특보가 높은 해역부터' : '추가한 순서로') + '">자동 순서로</button>' : '') +
            '<button type="button" class="pcx-btn pch-editbtn" data-editcancel title="바꾸지 않고 끝내기 (Esc)">취소</button>' +
            '<button type="button" class="pcx-btn pch-editbtn primary" data-editsave>' + (n ? n + '곳 삭제 · 저장' : '저장') + '</button>';
    }
    function _delBtn(key, what) {
        var on = !!_del[key];
        return '<button type="button" class="pch-del' + (on ? ' is-on' : '') + '" data-del="' + _esc(key) + '" aria-pressed="' + on + '" title="' + (on ? '되돌리기' : '이 ' + what + ' 빼기 — [저장]을 눌러야 지워집니다') + '"><i class="fa-solid ' + (on ? 'fa-rotate-left' : 'fa-xmark') + '"></i></button>';
    }
    /** [저장] — ✕ 한 카드를 앱의 함수로 지운다(저장은 그 함수들이 한다) */
    function _editSave() {
        var keys = Object.keys(_del), kind = _edit;
        _edit = ''; _del = {};
        if (keys.length) {
            if (kind === 'z') _zonesRemove(keys.map(function (k) { return k.slice(2); })); else _pointsRemove(keys.map(function (k) { return k.slice(2); }));
            _fitted = false;                                                                    // 남은 것에 맞춰 지도를 다시 맞춘다
        }
        _render();
    }
    /** 관심 해역에서 뺀다 — 앱의 관심 해역 창(onboarding/zone_setup.js _save)과 같은 규칙 · 같은 뒷정리 */
    function _zonesRemove(names) {
        if (typeof UserSettings === 'undefined') return;
        var on = function (k) { return UserSettings.settings[k] !== false; };
        names.forEach(function (z) {
            UserSettings.set(z, false);
            try {   // 부모(중분류 · 바다)는 켜진 자식이 하나라도 있을 때만 켜 둔다
                var sub = typeof getSubRegion === 'function' ? getSubRegion(z) : null, main = sub && typeof getMainRegion === 'function' ? getMainRegion(sub) : null;
                var zs = (sub && typeof SUB_REGION_ZONES !== 'undefined' && SUB_REGION_ZONES[sub]) || [];
                if (zs.length && !zs.some(on)) UserSettings.set(sub, false);
                var subs = (main && typeof SEA_REGIONS !== 'undefined' && SEA_REGIONS[main] && SEA_REGIONS[main].subRegions) || [];
                if (subs.length && !subs.some(function (s) { return on(s) && (SUB_REGION_ZONES[s] || []).some(on); })) UserSettings.set(main, false);
            } catch (e) { /* 부모를 못 고쳐도 그 해역은 꺼졌다 */ }
        });
        UserSettings.save();
        try {
            if (typeof window.subscribeUser === 'function') window.subscribeUser();
            if (typeof window.renderApp === 'function') window.renderApp();
            if (typeof window.renderMarineWeatherStatus === 'function') window.renderMarineWeatherStatus();
            if (typeof window.loadRegionalForecast === 'function') window.loadRegionalForecast();
        } catch (e) { /* 다시 그리기 실패는 저장과 무관 */ }
    }
    /** 관심 지점에서 뺀다 — 해점은 지도 즐겨찾기에서, 조석 지점은 조석 즐겨찾기에서 */
    function _pointsRemove(keys) {
        var fav = window.oceanFav, T = window.TidePoints;
        keys.forEach(function (k) {
            try {
                if (k.indexOf('loc:') === 0) { if (fav && typeof fav.locationRemoveById === 'function') fav.locationRemoveById(k.slice(4)); }
                else if (k.indexOf('tp:') === 0) { var id = +k.slice(3); if (T && typeof T.isFav === 'function' && T.isFav(id)) T.toggleFav(id); }
            } catch (e) { /* 한 곳이 안 지워져도 나머지는 지운다 */ }
            delete _pd[k];
        });
    }
    function _grip(card, name) {
        return '<i class="pch-grip fa-solid fa-grip-vertical" data-grip="' + _esc(card) + '" role="button" tabindex="0" title="끌어서 순서 바꾸기 (키보드: ← →)" aria-label="' + _esc(name) + ' 순서 바꾸기"></i>';
    }
    function _zoneCard(z) {
        var nm = _esc(z.name);
        var avg = window.ZoneAvg && typeof window.ZoneAvg.getAverages === 'function' ? window.ZoneAvg.getAverages(z.name) : null;
        // 특보 줄(기록 45 · 46) — ① 지금 발효 중인 특보 + 해제 예상 ② 그 아래에 다가오는 특보(발표되어 아직 발효 전 · 예비특보) + 발효 예상 ③ 격상 가능성(누르면 펼침)
        //   더 높은(또는 다른) 정식 특보가 발효될 예정이면 지금 특보의 「해제 예상」은 적지 않는다 — 그 시점에 바뀌는 것이지 풀리는 것이 아니다(사용자 2026-12-08)
        var cur = _curSort(z.alerts.filter(function (a) { return !a.isPreliminary; })), ups = z.alerts.filter(function (a) { return a.isPreliminary; });
        // 격상 가능성 — 기상청이 통보문 · 전망에서 알린 것을 서버가 읽어 둔 목록(앱의 alerts/escalation.js zoneEscalations 가 이 카드에 보일 것만 고른다)
        var esc = _escList(z, cur[0] || null, ups), tr = _trend(cur[0] || null, ups, esc.length);
        var upFormal = ups.some(function (a) { return _aLv(a) !== 'pre'; }), st = '';
        // 꼬리표 = 지금 발효 중인 특보 하나. 오를 · 내릴 예정이면 그 꼬리표 안 오른쪽 끝에 ▲ · ▼(기록 60 — 휴대폰 화면의 특보 카드와 같다). 나란히 두지 않는다(기록 59)
        if (cur.length) st += '<div class="ln">' + _badge(cur[0], tr) + (!upFormal && z.lift && z.liftKind !== 'pre' ? '<small>해제 예상 <b>' + _esc(_liftT(z)) + '</b></small>' : '') + '</div>';
        // 그 아랫줄 — 다가오는 특보의 꼬리표 + 오른쪽에 발효 예상 시각. 앞머리의 꺾인 화살표는 뺐다(사용자 2026-12-09 「화살표 없이 … 뱃지를 달고 오른쪽에 그 시간을」, 기록 62) — 「격상 가능성」 줄처럼 왼쪽 끝에서 시작한다.
        //   발효 중인 것이 없으면 첫 줄의 꼬리표가 세모를 받는다(격상 가능성이 있을 때)
        _tyFirst(ups).forEach(function (a, i) {
            var t = _shortT(a.tmEf);
            st += '<div class="ln up">' + _badge(a, !cur.length && i === 0 ? tr : '') +
                (t ? '<small>발효 예상 <b>' + _esc(t + (/시$/.test(t) ? '' : '부터')) + '</b></small>' : '<small>발효 예정</small>') + '</div>';
        });
        if (!z.alerts.length) st = '<div class="ln"><span class="pch-ok"><i class="fa-solid fa-check"></i>특보 없음</span></div>';
        _escOf[z.name] = esc;
        if (esc.length) {
            var hasW = esc.some(function (it) { return it.kind === 'wave'; }), hasT = esc.some(function (it) { return it.kind === 'typhoon'; }), open = !!_escOpen[z.name];
            st += '<div class="ln"><button type="button" class="pch-escbtn' + (open ? ' is-on' : '') + '" data-esc="' + nm + '" aria-expanded="' + open + '" title="기상청이 통보문 · 전망에서 알린 내용입니다. 누르면 펼쳐집니다">' +
                (hasW ? '풍랑 경보' : '') + (hasW && hasT ? ' · ' : '') + (hasT ? '태풍 특보' : '') + ' 격상 가능성<i class="fa-solid fa-chevron-' + (open ? 'up' : 'down') + ' cv"></i></button></div>';
            if (open) st += '<div class="pch-esc" data-escbox="' + nm + '"></div>';
        }
        var lift = '', sv = z.alerts.map(function (a) { return _aName(a) + (a.isPreliminary ? '~' : ''); }).join(',') + '|' + (z.lift || '') + '|' + esc.length;
        // 특보를 처음 받는 중(기록 57) — 특보 줄 · 3일 막대 자리에 스켈레톤. 「특보 없음」으로 보이면 안 된다. 값이 오면 빛나지 않게 견줄 값은 비워 둔다
        var wa = _waitAlerts();
        if (wa) { st = '<div class="ln">' + _sk(76, 20, true) + _sk(104, 11, true) + '</div>'; sv = ''; }
        var avgH = avg ? '<span>평균 파고 <b data-v="z:' + nm + ':wh">' + avg.avgWh + '</b>m</span><span>풍속 <b data-v="z:' + nm + ':ws">' + avg.avgWs + '</b>m/s</span>'
            : _waitAvg() ? _sk(96, 13) + _sk(74, 13) + SR_WAIT : '<span class="none">평균 파고·풍속 자료 없음</span>';
        return '<div class="pch-zone' + (z.top ? ' lv-' + WARN_CLS[z.top] : '') + (_del['z:' + z.name] ? ' is-del' : '') + '" data-card="z:' + nm + '" data-zone="' + nm + '" role="button" tabindex="0" title="특보 화면에서 이 해역 보기" data-v="z:' + nm + ':top" data-vv="' + (wa ? '' : _esc(z.title)) + '"' + (wa ? ' aria-busy="true"' : '') + '>' +
            '<div class="pch-zt">' + _grip('z:' + z.name, z.name) + '<b>' + nm + '</b>' + (_edit === 'z' ? _delBtn('z:' + z.name, '해역을 관심 해역에서') : '<em>' + _esc(z.region || '') + '</em>') + '</div>' +
            '<div class="pch-zs rows" data-v="z:' + nm + ':st" data-vv="' + _esc(sv) + '">' + st + lift + '</div>' +
            '<div class="pch-zn">' + avgH + '</div>' +
            (wa ? '<div class="pch-tlw" aria-hidden="true">' + _sk('100%', 8) + '<div class="pch-tla"></div></div>' : _bars(z)) + _zoneBuoys(z) + '</div>';
    }
    /** 펼쳐 둔 「격상 가능성」 칸에 안내 상자를 넣는다 — 상자는 앱의 함수(alerts/escalation.js renderZoneEscalation)가 만들고, 여기서 줄만 다시 놓는다(_escBox) */
    function _escFill() {
        var bx = _main.querySelectorAll('[data-escbox]');
        for (var i = 0; i < bx.length; i++) {
            var list = _escOf[bx[i].getAttribute('data-escbox')] || [];
            for (var j = 0; j < list.length; j++) {
                try { var el = _escBox(list[j], list.length > 1); if (el) bx[i].appendChild(el); } catch (e) { /* 한 줄을 못 그려도 나머지는 그린다 */ }
            }
        }
    }
    /** 안내 하나 — 앱이 만든 상자에서 첫 줄(출처 뱃지 · 「풍랑 경보 변경 가능성」)을 빼고 세 가지만 남긴다(사용자 2026-12-08, 기록 51):
     *    1줄 = 시점 ……… [📋 통보문]   2줄 = 단서(「발효 여부와 시점은 조정될 수 있음」)
     *  시점 글 · 단서 글 · 단추의 누름(원문 창)은 앱이 만든 것을 그대로 쓴다. 풍랑 · 태풍 안내가 함께 있을 때만 시점 앞에 어느 것인지 적는다
     *  @param {object} it 앱의 안내 하나 @param {boolean} many 이 해역에 안내가 둘 이상인가 @returns {HTMLElement|null} */
    function _escBox(it, many) {
        if (typeof window.renderZoneEscalation !== 'function') return null;
        var box = window.renderZoneEscalation(it), top = box.firstElementChild, btn = box.querySelector('.zone-escalation-doc');
        if (top) box.removeChild(top);
        var when = null, c = box.children, k;
        for (k = 0; k < c.length; k++) if (!(it.caveat && c[k].textContent === it.caveat)) { when = c[k]; break; }
        var hd = document.createElement('div'), w = document.createElement('div');
        hd.className = 'hd'; w.className = 'w';
        if (many) { var kd = document.createElement('b'); kd.textContent = it.kind === 'typhoon' ? '태풍 특보' : '풍랑 경보'; w.appendChild(kd); }
        if (when) { w.appendChild(document.createTextNode(when.textContent)); box.removeChild(when); }
        hd.appendChild(w);
        if (btn) {
            var src = String(it.source || '통보문');
            btn.textContent = '📋 ' + src; btn.title = src + ' 원문 보기';
            hd.appendChild(btn);
        }
        box.className += ' pch-escbox';
        box.insertBefore(hd, box.firstChild);
        return box;
    }
    /** 해역 카드 아래 — 그 해역의 부이 이름 단추, 누르면 카드 안에서 열리는 관측 칸(기록 19). 목록은 앱의 BUOY_MAPPING 그대로 */
    function _zoneBuoys(z) {
        var D = _D(), list = D ? D.zoneBuoys(z.name) : [];
        if (!list.length) return '';
        var nm = _esc(z.name), open = _openBuoy && _openBuoy.zone === z.name ? _openBuoy.id : '';
        var h = '<div class="pch-zb"><div class="pch-zbtns"><span class="pch-zblbl"><i class="fa-solid fa-tower-broadcast"></i>부이 ' + list.length + '</span>' + list.map(function (b) {
            var on = b.id === open;
            return '<button type="button" class="pch-zbtn' + (on ? ' is-on' : '') + (b.d ? '' : ' is-none') + '" data-zb="' + nm + '" data-zbtn="' + _esc(b.id) + '" aria-expanded="' + on + '"' + (b.d ? '' : ' title="지금 관측값 없음"') + '>' +
                _esc(b.label) + (on ? '<i class="fa-solid fa-chevron-up"></i>' : '') + '</button>';
        }).join('') + '</div>';
        var b = open ? list.filter(function (x) { return x.id === open; })[0] : null;
        if (b) h += _buoyInfo(z.name, b);
        return h + '</div>';
    }
    function _buoyInfo(zone, b) {
        var D = _D(), d = b.d, k = 'zb:' + _esc(zone) + ':' + _esc(b.id) + ':';
        var head = '<div class="pch-zbh"><b>' + _esc(b.name) + '</b><span>' + _esc(b.typeName) + '</span>' + (d ? '<span class="t">' + _esc(D.obsTime(d.tm)) + ' 관측</span>' : '') + '</div>';
        if (!d) return '<div class="pch-zbinfo">' + head + '<div class="pch-zbnone">이 부이에서는 지금 관측값이 없습니다</div></div>';
        var num = function (v) { return v == null || v === '' || !isFinite(+v) ? null : +v; };
        var V = function (key, txt) { return '<b data-v="' + k + key + '">' + txt + '</b>'; };
        var cells = '', sig = D.wave(d), mx = num(d.waveHeightMax), avg = num(d.waveHeightAvg);
        // 그 부이가 주는 값만 그린다. 숫자 다듬기는 앱과 같게(습도 · 풍향은 정수, 나머지는 소수 1자리 — render_coastal.js 의 규칙)
        if (sig != null) cells += '<span class="w">파고' + V('sig', sig.toFixed(1)) + 'm 유의' + (mx != null ? ' · 최대' + V('mx', mx.toFixed(1)) : '') + (avg != null ? ' · 평균' + V('avg', avg.toFixed(1)) : '') + '</span>';
        if (num(d.wavePeriod) != null) cells += '<span>파주기' + V('per', (+d.wavePeriod).toFixed(1)) + '초</span>';
        if (num(d.waterTemp) != null) cells += '<span>수온' + V('sst', (+d.waterTemp).toFixed(1)) + '℃</span>';
        if (num(d.windSpeed) != null) cells += '<span>풍속' + V('ws', (+d.windSpeed).toFixed(1)) + 'm/s' + (num(d.windDirection) != null ? ' ' + _esc(D.dir16(d.windDirection)) : '') + '</span>';
        if (num(d.windGust) != null) cells += '<span>돌풍' + V('gust', (+d.windGust).toFixed(1)) + 'm/s</span>';
        if (num(d.airTemp) != null) cells += '<span>기온' + V('ta', (+d.airTemp).toFixed(1)) + '℃</span>';
        if (num(d.pressure) != null) cells += '<span>기압' + V('hpa', (+d.pressure).toFixed(1)) + 'hPa</span>';
        if (num(d.humidity) != null) cells += '<span>습도' + V('hum', Math.round(+d.humidity)) + '%</span>';
        return '<div class="pch-zbinfo">' + head + (cells ? '<div class="pch-zbvals">' + cells + '</div>' : '<div class="pch-zbnone">이 부이에서는 지금 관측값이 없습니다</div>') + '</div>';
    }

    // ── 관심 지점 카드 ─────────────────────────────────────────────────────

    function _tile(key, label, val, unit, sub, extra) {
        var skv = String(val).indexOf('pcx-sk') >= 0;                                           // 값이 아직 안 왔다(스켈레톤) — 단위를 빼고 아랫줄도 스켈레톤으로
        if (skv) { unit = ''; sub = sub || _sk(46, 9, true); }
        return '<div class="pch-tile' + (extra && extra.cls ? ' ' + extra.cls : '') + '"' + (extra && extra.attr ? ' ' + extra.attr : '') + '><span class="h"><span>' + label + '</span>' +
            '<b data-v="' + key + '">' + val + (unit ? '<small>' + unit + '</small>' : '') + '</b>' + (extra && extra.icon ? extra.icon : '') + '</span><span class="s">' + (sub || '&nbsp;') + '</span></div>';
    }
    function _pointCard(p) {
        var P = _P(), D = _D(), zone = P.isReady() ? P.zoneAt(p.lat, p.lon) : '', z = zone ? P.zoneInfo(zone) : null;
        var k = 'p:' + _esc(p.key) + ':', d = _pd[p.key] || {}, rows = d.rows || null, wx = D.weatherCached(p.lat, p.lon), W = wx || {}, SKV = _sk(30, 15, true), wait = wx || d.done ? '–' : SKV;   // 아직 한 번도 못 받았으면 스켈레톤, 받아 봤는데 없으면 「–」
        var zs = z && z.top ? _zStat(z) : null;
        var st = z ? (zs ? zs.list.map(function (a) { return _badge(a, zs.tr); }).join('') + (zs.tail ? '<small>' + _esc(zs.tail) + '</small>' : '')
            : '<span class="pch-ok"><i class="fa-solid fa-check"></i>특보 없음</span>') : '';
        if (z && _waitAlerts()) st = _sk(76, 18, true);                                          // 특보를 처음 받는 중
        // 기상 6칸 — 파고 · 바람은 3일 예보(PcMap.series)의 첫 값, 나머지는 지점 창과 같은 자료(pc_home_data.js)
        var now = rows && rows[0] ? rows[0] : null, w = (rows || []).filter(function (r) { return r.wh != null; });
        var mw = w.length ? w.reduce(function (m, r) { return r.wh > m.wh ? r : m; }, w[0]) : null, rw = rows || d.done ? '–' : SKV;
        // 시정 — 그 지점이 든 해역의 칸들 가운데 가장 낮은 값~가장 높은 값(앱의 해역 카드 「시정 0.2~5km」 뱃지와 같은 규칙 — 기록 40). 해역 자료가 없으면 그 지점의 값 하나
        var vz = d.visz && d.viszZone === zone ? d.visz : null, fk = function (v) { return D.fmtKm(v).replace(/km$/, ''); };   // 20km 상한 · 소수 한 자리는 앱의 규칙(PcHomeData.fmtKm)
        var visPt = vz && vz.mine != null ? vz.mine : W.vis, visRng = !!(vz && vz.min !== vz.max), visOk = !!vz || W.vis != null;
        var visVal = vz ? (visRng ? fk(vz.min) + '~' + fk(vz.max) : fk(vz.max)) : W.vis != null ? fk(W.vis) : '';
        var hpaTxt = W.hpa != null ? Math.round(W.hpa) + 'hPa' : '';
        // 범위일 때는 그 지점이 든 칸의 값도 아랫줄에 — 「지점 7km」「기압 1018hPa」 두 토막. 칸이 좁으면 둘째 토막이 다음 줄로 내려간다(잘리지 않게 — 기록 49)
        var visSub = visRng && visPt != null ? '<span>지점 ' + fk(visPt) + 'km</span>' + (hpaTxt ? '<span>기압 ' + hpaTxt + '</span>' : '') : hpaTxt ? '기압 ' + hpaTxt : '';
        var visTitle = (visRng ? '이 해역(' + _esc(zone) + ')의 시정 ' + visVal + 'km' + (visPt != null ? ' · 이 지점이 든 칸 ' + fk(visPt) + 'km' : '') + (hpaTxt ? ' · 기압 ' + hpaTxt : '') + '. ' : '') + '마우스를 올리면 오른쪽 지도에 이 해역의 칸별 시정이 나옵니다(누르면 고정)';
        var tiles = '<div class="pch-tiles">' +
            _tile(k + 'sky', '날씨', W.sky ? _esc(W.sky) : wait, '', wx ? _esc(W.rain ? W.rain.replace(/\s*\((\d+%)\)/, ' $1') : '강수 정보 없음') : '', W.rain ? { attr: 'title="' + _esc(W.rain) + '"' } : null) +
            _tile(k + 'wh', '파고', now && now.wh != null ? now.wh.toFixed(1) : rw, 'm', mw ? '3일 최대 ' + mw.wh.toFixed(1) + 'm' : '') +
            _tile(k + 'ws', '바람', now && now.ws != null ? now.ws.toFixed(1) : rw, 'm/s', now && now.wdir != null ? _esc(D.dir16(now.wdir)) : '') +
            _tile(k + 'sst', '수온', W.sst != null ? W.sst.toFixed(1) : wait, '℃', W.ta != null ? '기온 ' + (Math.round(W.ta * 10) / 10) + '℃' : '') +
            _tile(k + 'cs', '유속', W.cs != null ? W.cs.toFixed(2) : wait, 'm/s', W.cdir ? _esc(W.cdir) : '') +
            _tile(k + 'vis', '시정', visOk ? visVal : (wx || d.done ? '정보 없음' : SKV), visOk ? 'km' : '', visSub,
                visOk ? { cls: 'is-vis' + (visRng ? ' is-rng' : '') + (_vis && _vis.key === p.key ? ' is-on' : ''), attr: 'data-vis="' + _esc(p.key) + '" title="' + visTitle + '"' }
                      : { cls: 'is-novis', attr: wx ? 'title="시정 예측 없음"' : '' }) + '</div>';
        var buoys = D.buoysNear(p.lat, p.lon, zone), bh = '';
        if (buoys.length) {
            // 파고 · 풍속 · 시각을 줄마다 같은 자리에(기록 63 — 사용자 2026-12-09 「각 요소들이 같은 라인 선상에서」). 값이 없는 부이는 그 칸을 비워 둔다.
            //   이 카드의 부이 가운데 아무도 재지 않는 값의 칸은 아예 만들지 않는다(파고만 재는 부이들뿐이면 풍속 칸 없음)
            var anyWh = buoys.some(function (b) { return b.wh != null; }), anyWs = buoys.some(function (b) { return b.ws != null; });
            var longTm = buoys.some(function (b) { return String(b.tm || '').length > 5; });           // 「12/8 23:30」처럼 날짜가 붙은 시각이 있으면 시각 칸을 넓힌다
            bh = '<div class="pch-buoy' + (longTm ? ' has-date' : '') + '" title="20km 안의 부이 모두. 20km 안에 없으면 같은 특보 해역의 가장 가까운 부이">' + buoys.map(function (b, i) {
                var bk = k + 'b:' + _esc(b.id) + ':';
                return '<div class="pch-buoyln"><i class="fa-solid fa-tower-broadcast"' + (i ? ' style="visibility:hidden"' : '') + '></i>' +
                    '<span class="who" title="' + _esc(b.name) + (b.typeName ? ' ' + _esc(b.typeName) : '') + ' · ' + (b.far ? b.km.toFixed(1) + 'km · 같은 해역' : Math.round(b.km) + 'km') + '"><b>' + _esc(b.name) + '</b>' + (b.typeName ? ' <em>' + _esc(b.typeName) + '</em>' : '') + ' <em>' + (b.far ? b.km.toFixed(1) + 'km · 같은 해역' : Math.round(b.km) + 'km') + '</em></span>' +
                    '<span class="vals">' + (anyWh ? '<span class="wh">' + (b.wh != null ? '파고 <b data-v="' + bk + 'wh">' + b.wh.toFixed(1) + '</b>m' : '') + '</span>' : '') +
                        (anyWs ? '<span class="ws">' + (b.ws != null ? '풍속 <b data-v="' + bk + 'ws">' + b.ws.toFixed(1) + '</b>m/s' : '') + '</span>' : '') + '</span>' +
                    '<span class="tm">' + _esc(b.tm) + '</span></div>';
            }).join('') + '</div>';
        }
        var sun = D.sun(p.lat, p.lon);
        return '<div class="pch-pt' + (p.key === _hovPt ? ' is-hov' : '') + (p.key === _hovStar ? ' is-star' : '') + (bh ? ' has-buoy' : '') + (_del['p:' + p.key] ? ' is-del' : '') + '" data-card="p:' + _esc(p.key) + '" data-ptcard="' + _esc(p.key) + '">' +
            '<div class="pch-zt">' + _grip('p:' + p.key, p.name) + '<b><i class="fa-solid fa-star"></i>' + _esc(p.name) + '</b>' +
                (_edit === 'p' ? _delBtn('p:' + p.key, '지점을 관심 지점에서') : '<em>' + (p.kind === 'tide' ? '조석 지점' : '해점') + '</em>') + '</div>' +
            '<div class="pch-zs">' + (z ? '<button type="button" class="pch-zlink" data-ptzone="' + _esc(zone) + '" title="특보 화면에서 이 해역 보기">' + _esc(zone) + '</button>' + st : (P.isReady() ? '<small>특보 해역 밖의 지점입니다</small>' : _waitZones() ? _sk(150, 14, true) : '')) + '</div>' +
            tiles +
            '<div class="pch-row2">' + _fcHtml(p, rows, mw, !!d.done) + _tideHtml(p) + '</div>' + bh +
            '<div class="pch-ptfoot"><span>' + (sun ? '일출 ' + _esc(sun.sr) + ' · 일몰 ' + _esc(sun.ss) : '') + '</span>' +
            '<button type="button" class="pcx-btn" data-pt="' + _esc(p.key) + '"><i class="fa-solid fa-map-location-dot"></i>지도에서 자세히</button></div></div>';
    }
    /** 3일 파고 그래프 — 흰 세로선 = 지금, 옅은 세로선 = 날짜가 바뀌는 때. 선 위에 점은 그리지 않는다(기록 30). 마우스를 올리면 시각 · 파고(_onSparkMove) */
    function _sx(t, t0, t1) { return 3 + (t - t0) / (t1 - t0) * (SW - 18); }      // 오른쪽 12px 는 마지막 날짜 글자 자리
    function _sy(v, vmax) { return 5 + (1 - v / vmax) * (SH - 11); }
    function _windMax(rows) { return Math.max(10, rows.reduce(function (m, r) { return r.ws != null && r.ws > m ? r.ws : m; }, 0) * 1.15); }   // 풍속 눈금의 맨 위 — 적어도 10m/s(약한 바람이 크게 보이지 않게)
    function _fcHtml(p, rows, mw, done) {
        var head = function (r) { return '<div class="h"><span class="lg" title="앞으로 3일 — 파란 선 = 파고(m), 보라 선 = 풍속(m/s). 눈금은 서로 다릅니다"><i class="w"></i>파고<i class="s"></i>풍속</span>' + (r ? '<span class="mx" title="파고가 가장 높은 때">최대 ' + r + '</span>' : '') + '</div>'; };
        if (!rows) return '<div class="pch-fc">' + head('') + (done ? '<div class="none">예보를 받지 못했습니다</div>' : '<div class="pch-fcsk" aria-busy="true">' + _sk('100%') + SR_WAIT + '</div>') + '</div>';   // 받는 중 = 그래프 자리 스켈레톤(기록 57)
        var w = rows.filter(function (r) { return r.wh != null; });
        if (w.length < 2) return '<div class="pch-fc">' + head('') + '<div class="none">' + (w.length ? '예보가 한 시각뿐입니다' : '이 지점은 예보 범위 밖입니다') + '</div></div>';
        var vmax = Math.max(1, mw.wh * 1.15), t0 = rows[0].t, t1 = rows[rows.length - 1].t;
        var x = function (t) { return _sx(t, t0, t1); }, y = function (v) { return _sy(v, vmax); };
        var sr = rows.filter(function (r) { return r.ws != null; }), smax = _windMax(rows);
        var sline = sr.length > 1 ? sr.map(function (r, i) { return (i ? 'L' : 'M') + x(r.t).toFixed(1) + ' ' + _sy(r.ws, smax).toFixed(1); }).join(' ') : '';
        var line = w.map(function (r, i) { return (i ? 'L' : 'M') + x(r.t).toFixed(1) + ' ' + y(r.wh).toFixed(1); }).join(' ');
        var g = '', lab = '<span class="now" style="left:' + (x(t0) + 2).toFixed(0) + 'px">지금</span>', d = new Date(t0); d.setHours(24, 0, 0, 0);
        while (d.getTime() < t1) {
            var dx = x(d.getTime());
            g += '<line x1="' + dx.toFixed(1) + '" y1="0" x2="' + dx.toFixed(1) + '" y2="' + SH + '" stroke="#223a66" stroke-width="1" vector-effect="non-scaling-stroke"/>';
            if (dx - x(t0) >= 26) lab += '<span style="left:' + (dx + 3).toFixed(0) + 'px">' + d.getDate() + '일</span>';      // 「지금」과 겹칠 만큼 가까우면 날짜 글자를 숨긴다(자정 직전)
            d = new Date(d.getTime() + 864e5);
        }
        g += '<path d="' + line + ' L' + x(w[w.length - 1].t).toFixed(1) + ' ' + (SH - 2) + ' L' + x(w[0].t).toFixed(1) + ' ' + (SH - 2) + ' Z" fill="#38a3e6" fill-opacity=".16"/>' +
            (sline ? '<path d="' + sline + '" fill="none" stroke="#9b8afb" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' : '') +
            '<path d="' + line + '" fill="none" stroke="#38a3e6" stroke-width="1.8" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' +
            '<line x1="' + x(t0).toFixed(1) + '" y1="0" x2="' + x(t0).toFixed(1) + '" y2="' + SH + '" stroke="#fff" stroke-width="1.5" stroke-opacity=".85" vector-effect="non-scaling-stroke"/>';
        var md = new Date(mw.t);
        return '<div class="pch-fc">' + head(md.getDate() + '일 ' + _pad(md.getHours()) + '시') +
            '<div class="pch-spark" data-spark="' + _esc(p.key) + '"><div class="box"><svg viewBox="0 0 ' + SW + ' ' + SH + '" preserveAspectRatio="none" role="img" aria-label="앞으로 3일 파고(파란 선)와 풍속(보라 선). 흰 세로선이 지금">' + g + '</svg>' +
            '<i class="hl" hidden></i><i class="hd s" hidden></i><i class="hd" hidden></i><div class="pcx-tip pch-htip" hidden></div></div><div class="ax">' + lab + '</div></div></div>';
    }
    function _onSparkMove(e) {
        var sp = e.target.closest && e.target.closest('[data-spark]');
        if (!sp) return;
        var box = sp.querySelector('.box'), d = _pd[sp.getAttribute('data-spark')], rows = d && d.rows;
        if (!box || !rows) return;
        var w = rows.filter(function (r) { return r.wh != null; }); if (w.length < 2) return;
        var rc = box.getBoundingClientRect(), mx = (e.clientX - rc.left) / rc.width * SW, t0 = rows[0].t, t1 = rows[rows.length - 1].t;
        var best = w[0], bd = Infinity;
        w.forEach(function (r) { var dd = Math.abs(_sx(r.t, t0, t1) - mx); if (dd < bd) { bd = dd; best = r; } });
        var mwv = w.reduce(function (m, r) { return Math.max(m, r.wh); }, 0), vmax = Math.max(1, mwv * 1.15);
        var px = _sx(best.t, t0, t1) / SW * rc.width, py = _sy(best.wh, vmax) / SH * rc.height;
        var hl = box.querySelector('.hl'), hd = box.querySelector('.hd:not(.s)'), hs = box.querySelector('.hd.s'), tip = box.querySelector('.pch-htip'), bt = new Date(best.t);
        var hasS = best.ws != null, py2 = hasS ? _sy(best.ws, _windMax(rows)) / SH * rc.height : py;
        hl.style.left = px + 'px'; hd.style.left = px + 'px'; hd.style.top = py + 'px';
        if (hs) { hs.style.left = px + 'px'; hs.style.top = py2 + 'px'; hs.hidden = !hasS; }
        // 그 시각의 파고 + 풍향 · 풍속(기록 39). 예: 「9일 03시」 / 「● 1.5m  ● 북북서 8.0m/s」
        tip.innerHTML = '<span class="t">' + (best === rows[0] ? '지금' : bt.getDate() + '일 ' + _pad(bt.getHours()) + '시') + '</span>' +
            '<span class="v"><i class="w"></i>파고 <b>' + best.wh.toFixed(1) + 'm</b>' +
            (hasS ? '<i class="s"></i>' + (best.wdir != null ? _esc(_D().dir16(best.wdir)) + ' ' : '풍속 ') + '<b>' + best.ws.toFixed(1) + 'm/s</b>' : '') + '</span>';
        hl.hidden = hd.hidden = tip.hidden = false;
        var tw = tip.offsetWidth || 150, th = tip.offsetHeight || 44;
        tip.style.left = Math.min(Math.max(px - tw / 2, -8), Math.max(-8, rc.width - tw + 8)) + 'px'; tip.style.top = (Math.min(py, py2) - 9 - th) + 'px';
    }
    function _sparkOff(sp) { var n = sp.querySelectorAll('.hl, .hd, .pch-htip'); for (var i = 0; i < n.length; i++) n[i].hidden = true; }
    /** 물때 — 조석 지점은 자기 지점의 값, 해점은 그 지점 자체의 값(앱이 tidebed 방식으로 받아 둔 것 — 기록 32) */
    function _tideHtml(p) {
        var D = _D(), d = _pd[p.key] || {}, k = 'p:' + _esc(p.key) + ':tide';
        var t = p.kind === 'tide' ? d.tide : D.locTide(p.lat, p.lon);
        if (!t) {
            var loading = p.kind === 'tide' ? !d.tideDone : !D.locTideTried(p.lat, p.lon);
            if (!loading) return '<div class="pch-tidebox none" title="이 지점의 조석 예측을 받지 못했습니다. [지도에서 자세히]에서 다시 확인할 수 있습니다"><span>물때 정보 없음</span></div>';
            // 받는 중 = 물때 칸 모양의 스켈레톤(기록 57). 해점은 서버에 한 곳씩 차례로 묻는다 — 차례를 기다리는 카드는 회색 토막의 맨 아랫줄 자리에
            //   「차례 기다리는 중 2번째 / 3곳」을 작은 글로 적는다(기록 83 내-15 — 마우스를 올리지 않아도 보이게. 전체 설명은 그대로 title)
            var q = p.kind === 'loc' ? D.locTideState(p.lat, p.lon) : { st: '' };
            var tt = q.st === 'wait' ? '물때 차례 기다리는 중 — ' + q.n + '번째 / ' + q.of + '곳. 물때는 서버에 한 곳씩 차례로 묻습니다' : q.st === 'now' ? '물때 받는 중' : '물때 불러오는 중';
            var ql = q.st === 'wait' ? '<span class="q" aria-hidden="true">차례 기다리는 중 ' + q.n + '번째 / ' + q.of + '곳</span>' : _sk('92%', 11);
            return '<div class="pch-tidebox sk" aria-busy="true" title="' + tt + '">' + _sk(54, 15) + _sk(88, 10) + _sk('92%', 11) + ql + '<span class="pcx-sr">' + tt + '</span></div>';
        }
        var n = new Date(), NOW = _pad(n.getHours()) + ':' + _pad(n.getMinutes());
        var ev = t.hi.map(function (x) { return [x, '만조']; }).concat(t.lo.map(function (x) { return [x, '간조']; })).sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
        var up = ev.filter(function (e) { return e[0] > NOW; }), next = up[0];
        var times = function (ts) { return ts.map(function (x) { return '<i class="' + (x <= NOW ? 'past' : next && x === next[0] ? 'next' : '') + '">' + x + '</i>'; }).join(''); };
        var state = '', nxt = '<span class="n">오늘 남은 물때 없음</span>';
        if (next) {
            var m = (+next[0].slice(0, 2)) * 60 + (+next[0].slice(3)) - n.getHours() * 60 - n.getMinutes(), rising = next[1] === '만조';
            state = '<span class="st' + (rising ? ' up' : '') + '"><i class="fa-solid fa-arrow-' + (rising ? 'up' : 'down') + '"></i>' + (rising ? '들물' : '날물') + '</span>';
            nxt = '<span class="n">' + next[1] + '까지 ' + (m >= 60 ? Math.floor(m / 60) + '시간 ' + (m % 60) + '분' : m + '분') + '</span>';
        }
        return '<div class="pch-tidebox" data-v="' + k + '" data-vv="' + t.hi.join(',') + '|' + t.lo.join(',') + '">' +
            '<div class="top">' + (t.mul ? '<span class="pch-mul">' + _esc(t.mul) + '</span>' : '') + state + '</div>' + nxt +
            '<span class="g"><span>만조</span>' + (times(t.hi) || '<i class="past">–</i>') + '</span><span class="g"><span>간조</span>' + (times(t.lo) || '<i class="past">–</i>') + '</span>' +
            (t.idw ? '<span class="idw" title="이 해역은 가까운 표준항의 값으로 보간한 결과입니다(앱의 지점 창과 같습니다)">표준항 보간</span>' : '') + '</div>';
    }
    var TIP_TIDE = '오른쪽 지도에 조석 지점이 나옵니다. 추가할 지점을 클릭하고(여러 곳 가능) 지도 아래 [추가하기]를 누릅니다';
    var TIP_LOC = '오른쪽 지도에서 추가할 바다를 클릭합니다(여러 곳 가능). 지도 아래에서 이름을 고치고 [추가하기]를 누릅니다';
    var TIP_LOCFULL = '해점은 최대 6곳입니다. [관심 지점 편집]에서 하나를 지운 뒤 추가할 수 있습니다';
    /** [조석 지점 추가하기] · [임의 해점 추가하기] 단추 — 누르면 오른쪽 지도가 고르는 상태로 바뀐다. 다시 누르면 그만둔다 */
    function _addBtn(kind, nLoc) {
        if (kind === 'tide') return '<button type="button" class="pcx-btn' + (_mode === 'tide' ? ' is-on' : '') + '" data-addtide aria-pressed="' + (_mode === 'tide') + '" title="' + TIP_TIDE + '"><i class="fa-solid fa-water"></i>조석 지점 추가하기</button>';
        return '<button type="button" class="pcx-btn' + (_mode === 'loc' ? ' is-on' : '') + '" data-addloc aria-pressed="' + (_mode === 'loc') + '"' + (nLoc >= LOC_MAX ? ' disabled title="' + TIP_LOCFULL + '"' : ' title="' + TIP_LOC + '"') + '><i class="fa-solid fa-location-dot"></i>임의 해점 추가하기</button>';
    }
    function _ptGuide(nLoc) {
        var way = function (icon, title, lines, btn) { return '<div class="pch-way"><b><i class="fa-solid ' + icon + '"></i>' + title + '</b><ol>' + lines.map(function (l) { return '<li>' + l + '</li>'; }).join('') + '</ol>' + btn + '</div>'; };
        return '<div class="pch-guide"><i class="fa-regular fa-star pch-gstar"></i><div class="pch-gtxt wide"><b>자주 보는 바다를 관심 지점으로 모을 수 있습니다</b><div class="pch-ways">' +
            way('fa-water', '조석 지점', ['<em>조석 지점 추가하기</em>를 누르면 오른쪽 지도에 조석 지점이 나옵니다.', '추가할 지점을 클릭합니다(여러 곳 가능). 지도를 키우면 이름이 보입니다.', '지도 아래 <em>추가하기</em>를 누르면 그 지점의 물때가 카드에 바로 나옵니다.'], _addBtn('tide', nLoc)) +
            way('fa-location-dot', '임의 해점 — 지도에서 찍은 바다', ['<em>임의 해점 추가하기</em>를 누르고 오른쪽 지도에서 추가할 바다를 클릭합니다(여러 곳 가능).', '찍은 점을 다시 누르면 취소됩니다. 지도 아래에서 이름을 고칠 수 있습니다.', '<em>추가하기</em>를 누르면 카드가 생깁니다(최대 6곳 — 앱의 지도 즐겨찾기와 같은 것).'], _addBtn('loc', nLoc)) + '</div>' +
            '<span>다음부터 이 화면에 그 지점의 특보 · 날씨 · 파고 · 바람 · 수온 · 물때가 카드로 나옵니다.</span></div></div>';
    }

    /** 지점마다 3일 예보 · 기상 6칸 · 물때를 차례로 받아 카드를 채운다(같은 지점은 30분 동안 다시 묻지 않는다) */
    function _loadPoints(pts) {
        var D = _D(), my = ++_seq, i = 0;
        (function next() {
            if (my !== _seq || !_on || i >= pts.length) return;
            var p = pts[i++], d = _pd[p.key] || (_pd[p.key] = {}), jobs = [];
            if (window.PcMap && window.PcMap.series) jobs.push(window.PcMap.series(p.lat, p.lon).then(function (rows) { d.rows = rows; }).catch(function () { }));
            if (D.weatherStale(p.lat, p.lon)) jobs.push(D.weather(p.lat, p.lon));
            // 그 지점이 든 해역의 칸별 시정(범위 표시용 — 기록 40). 같은 해역은 10분 동안 다시 묻지 않는다
            var zn = _P().isReady() ? _P().zoneAt(p.lat, p.lon) : '';
            if (zn && (d.viszZone !== zn || !d.viszAt || Date.now() - d.viszAt > 10 * 60 * 1000)) {
                d.viszAt = Date.now(); d.viszZone = zn;
                jobs.push(D.visZone(zn, p.lat, p.lon).then(function (v) { d.visz = v; }));
            }
            if (p.kind === 'tide') jobs.push(D.tidePoint(p.src).then(function (t) { d.tide = t; d.tideDone = true; }));
            // 하나가 실패해도 나머지로 카드를 채운다. 한 번 다 받아 봤으면(done) 그 뒤로는 못 받은 값을 스켈레톤이 아니라 「–」로 적는다(기록 57)
            Promise.all(jobs.map(function (j) { return Promise.resolve(j).catch(function () { /* 그 값만 빈다 */ }); })).then(function () { d.done = true; if (my !== _seq) return; _patchCard(p); next(); });
        })();
        // 보관된 물때가 없는 해점 — 앱의 「미리 받기」를 불러 받게 하고, 끝나면 그 카드를 다시 그린다
        var miss = pts.filter(function (p) { return p.kind === 'loc' && !D.locTide(p.lat, p.lon); });
        //   서버에는 앱이 한 곳씩 차례로 묻고, 도착한 카드부터 그린다. 줄이 바뀌면 기다리는 카드의 순번도 다시 적는다(기록 43)
        if (miss.length) {
            D.locTideFetch(miss, function () { if (_on) _points().filter(function (q) { return q.kind === 'loc'; }).forEach(_patchCard); });
            miss.forEach(_patchCard);                                                           // 「받는 중」 · 「차례 기다리는 중」이 바로 보이게
        }
    }
    /** 자료가 도착한 카드 한 장만 다시 그린다(글이 같으면 그대로 둔다 — 마우스가 올라가 있는 것을 흩뜨리지 않게) */
    function _patchCard(p) {
        if (!_on || (_drag && _drag.on)) { _renderPending = true; return; }
        var el = _main.querySelector('[data-ptcard="' + _q(p.key) + '"]'); if (!el) return;
        var h = _pointCard(p); if (h === _html[p.key]) return;
        var tmp = document.createElement('div'); tmp.innerHTML = h;
        var nu = tmp.firstChild, hadFocus = el.contains(document.activeElement) ? _focusSel(document.activeElement) : '';
        el.parentNode.replaceChild(nu, el);
        _html[p.key] = h;
        if (hadFocus) { var f = _main.querySelector(hadFocus); if (f) try { f.focus({ preventScroll: true }); } catch (e) { /* */ } }
        _afterDraw(nu);
        if (p.key === _hovPt) _ctipDraw();
    }

    // ── 바뀐 곳이 잠깐 밝아졌다가 돌아온다(기록 24) ────────────────────────────

    var BLANK = { '': 1, '–': 1, '…': 1, '정보 없음': 1 };
    function _afterDraw(scope) {
        var els = scope.querySelectorAll('[data-v]'), list = [], now = Date.now(), i;
        for (i = 0; i < els.length; i++) list.push(els[i]);
        if (scope.hasAttribute && scope.hasAttribute('data-v')) list.push(scope);
        list.forEach(function (el) {
            var k = el.getAttribute('data-v'), v = el.hasAttribute('data-vv') ? el.getAttribute('data-vv') : el.textContent;
            // 앞의 값이 있었고(처음 그릴 때 · 새로 생긴 카드는 빛나지 않는다) 그 값과 다를 때만
            if (k in _vals && _vals[k] !== v && !BLANK[_vals[k]]) _flash[k] = now;
            _vals[k] = v;
            var t = _flash[k];
            if (t && now - t < FLASH_MS) { el.classList.add('is-changed'); el.style.animationDelay = (t - now) + 'ms'; }      // 다시 그려도 빛이 처음부터 다시 시작하지 않게
            else if (t) delete _flash[k];
        });
    }

    // ── 마우스: 카드 → 지도의 그 지점(기록 18) · 시정 칸 → 지도에 칸별 시정(기록 28) ──────────

    function _onOver(e) {
        var c = e.target.closest && e.target.closest('[data-ptcard]'), key = c ? c.getAttribute('data-ptcard') : '';
        if (key && key !== _hovPt && !(_drag && _drag.on)) _setHov(key);
        var v = e.target.closest && e.target.closest('[data-vis]');
        if (v) {
            var vk = v.getAttribute('data-vis');
            if (_visWant !== vk && !(_vis && _vis.key === vk)) {
                _visWant = vk; clearTimeout(_visTimer);
                _visTimer = setTimeout(function () { if (_visWant === vk) _visShow(vk, false); }, 300);   // 스쳐 지나갈 때 지도가 출렁이지 않게
            }
        }
    }
    function _onOut(e) {
        var to = e.relatedTarget, c = e.target.closest && e.target.closest('[data-ptcard]');
        if (c && !(to && c.contains(to)) && c.getAttribute('data-ptcard') === _hovPt) _setHov('');
        var v = e.target.closest && e.target.closest('[data-vis]');
        if (v && !(to && v.contains(to))) {
            _visWant = ''; clearTimeout(_visTimer);
            if (_vis && !_vis.pin && _vis.key === v.getAttribute('data-vis')) _visHide(false);
        }
        var sp = e.target.closest && e.target.closest('[data-spark]');
        if (sp && !(to && sp.contains(to))) _sparkOff(sp);
    }
    function _setHov(key) {
        _hovPt = key;
        var cards = _main.querySelectorAll('[data-ptcard]');
        for (var i = 0; i < cards.length; i++) cards[i].classList.toggle('is-hov', cards[i].getAttribute('data-ptcard') === key);
        if (!_map) return;
        _starStyle = null; _pl.changed();
        var f = key ? _psrc.getFeatures().filter(function (x) { return x.get('key') === key; })[0] : null;
        if (f) {
            // 그 지점이 지금 지도에 안 보이면 보이게 옮긴다(확대는 그대로). 마우스를 떼도 되돌리지 않는다 — 카드 사이를 지날 때 지도가 왔다 갔다 하지 않게
            var c = f.getGeometry().getCoordinates(), sz = _map.getSize();
            if (sz && !(_vis && _vis.data) && !ol.extent.containsCoordinate(_map.getView().calculateExtent(sz), c)) _map.getView().animate({ center: c, duration: 250 });
        }
        _ctipDraw();
    }
    /** 지도의 별 → 카드(기록 83 내-9 — 사용자 「나」): 별에 마우스를 올리면 그 지점의 카드에 노란 테두리, 떼면 지운다.
     *  카드 → 지도(_setHov)와 달리 화면을 굴리거나 지도를 옮기지 않는다 — 별 위를 스칠 때 가운데 칸이 움직이면 안 된다 */
    function _starHov(key) {
        if (key === _hovStar) return;
        _hovStar = key;
        var cards = _main ? _main.querySelectorAll('[data-ptcard]') : [];
        for (var i = 0; i < cards.length; i++) cards[i].classList.toggle('is-star', !!key && cards[i].getAttribute('data-ptcard') === key);
    }
    /** 올려 둔 카드의 지점 옆 말풍선 — 이름 + 지금 파고 · 풍속. 별의 왼쪽에 두고, 자리가 없으면 오른쪽 */
    function _ctipDraw() {
        var tip = _root.querySelector('[data-ctip]'); if (!tip) return;
        var f = _map && _hovPt ? _psrc.getFeatures().filter(function (x) { return x.get('key') === _hovPt; })[0] : null;
        if (!f || (_vis && _vis.data)) { tip.hidden = true; return; }                           // 시정을 보는 동안에는 칸 글자를 가리므로 띄우지 않는다
        var px = _map.getPixelFromCoordinate(f.getGeometry().getCoordinates()), sz = _map.getSize();
        if (!px || !sz || px[0] < 0 || px[1] < 0 || px[0] > sz[0] || px[1] > sz[1]) { tip.hidden = true; return; }
        var d = _pd[_hovPt], r = d && d.rows && d.rows[0];
        tip.innerHTML = '<b>' + _esc(f.get('name')) + '</b>' + (r && (r.wh != null || r.ws != null) ? '<small>' + (r.wh != null ? '파고 ' + r.wh.toFixed(1) + 'm' : '') + (r.wh != null && r.ws != null ? ' · ' : '') + (r.ws != null ? '풍속 ' + r.ws.toFixed(1) + 'm/s' : '') + '</small>' : '');
        tip.hidden = false;
        var w = tip.offsetWidth, left = px[0] - 30 - w;
        if (left < 6) left = px[0] + 26;
        tip.style.left = left + 'px'; tip.style.top = px[1] + 'px';                              // 세로 가운데 맞춤은 pc_home.css(.pch-ctip)
    }

    function _visClick(key) {
        if (_vis && _vis.key === key && _vis.pin) { _visHide(true); return; }
        _foldSet(false);                                                                        // 시정을 지도에 그리려는 것이니 접혀 있던 지도를 편다(기록 50)
        if (_vis && _vis.key === key) { _vis.pin = true; _visMark(); return; }
        _visShow(key, true);
    }
    function _visMark() {
        var t = _main.querySelectorAll('[data-vis]');
        for (var i = 0; i < t.length; i++) { var on = !!(_vis && _vis.key === t[i].getAttribute('data-vis')); t[i].classList.toggle('is-on', on); t[i].classList.toggle('is-pin', on && _vis.pin); }
    }
    /** 시정 칸에 올렸을 때 — 그 지점이 속한 해역의 칸마다 색과 km 를 지도에 그린다. 자료가 없으면 지도는 바꾸지 않는다 */
    function _visShow(key, pin) {
        var p = _points().filter(function (x) { return x.key === key; })[0], P = _P();
        if (!p || !_map || !P.isReady() || _mode) return;                                       // 지도에서 지점을 고르는 중에는 지도를 바꾸지 않는다
        var zone = P.zoneAt(p.lat, p.lon); if (!zone) return;
        var want = key;
        _D().visZone(zone, p.lat, p.lon).then(function (data) {
            if (!_on || !data) return;
            if (!pin && _visWant !== want) return;                                              // 그 사이 마우스가 떠났다
            var view = _vis && _vis.view ? _vis.view : { center: _map.getView().getCenter(), zoom: _map.getView().getZoom() };   // 올리기 전의 자리 · 확대(떼면 되돌린다)
            var keepPin = !!(_vis && _vis.key === key && _vis.pin);                              // 눌러서 고정한 뒤에 늦게 도착한 「올림」 응답이 고정을 풀지 않게
            _vis = { key: key, data: data, pin: !!pin || keepPin, view: view, name: p.name };
            _vsrc.clear();
            var ext = ol.extent.createEmpty();
            data.cells.forEach(function (c) {
                var ring = [[c.box[0], c.box[1]], [c.box[2], c.box[1]], [c.box[2], c.box[3]], [c.box[0], c.box[3]], [c.box[0], c.box[1]]].map(function (q) { return ol.proj.fromLonLat(q); });
                var f = new ol.Feature({ geometry: new ol.geom.Polygon([ring]) }); f.set('c', c);
                _vsrc.addFeature(f); ol.extent.extend(ext, f.getGeometry().getExtent());
            });
            _styleCache = {}; _zl.changed(); if (_sl) _sl.changed();                                                    // 특보 색칠은 끄고 해역 테두리만 옅게
            _root.querySelector('[data-mapwrap]').classList.add('is-vis');
            _tyMap();
            _mapNote('[data-maplbl]', '<b>시정</b> · ' + _esc(zone) + ' · ' + data.hour + '시 예측');
            var rng = data.min === data.max ? _D().fmtKm(data.min) : (Math.round(data.min * 10) / 10) + '~' + _D().fmtKm(data.max);
            _mapNote('[data-maphint]', '해역 전체 <b>' + rng + '</b>' + (data.mine != null ? ' · 이 지점이 든 칸 <b>' + _D().fmtKm(data.mine) + '</b>' : ''));
            _map.getView().fit(ext, { padding: [56, 28, 56, 28], maxZoom: 11, duration: 250 });
            _visMark(); _ctipDraw();
        });
    }
    function _visHide(redrawMark) {
        if (!_vis) return;
        var v = _vis; _vis = null;
        if (_vsrc) _vsrc.clear();
        _styleCache = {}; if (_zl) _zl.changed(); if (_sl) _sl.changed();
        _root.querySelector('[data-mapwrap]').classList.remove('is-vis');
        _mapLabels(); _tyMap();
        if (_map && v.view && v.view.center) _map.getView().animate({ center: v.view.center, zoom: v.view.zoom, duration: 250 });
        if (redrawMark !== undefined) _visMark();
        _ctipDraw();
    }

    // ── 카드를 끌어서 순서 바꾸기(기록 29) — 손잡이만 잡힌다 ────────────────────────

    function _cardsOf(box, kind) { var out = [], c = box.children; for (var i = 0; i < c.length; i++) { var k = c[i].getAttribute('data-card'); if (k && k.charAt(0) === kind) out.push(c[i]); } return out; }
    function _dragDown(e) {
        var g = e.target.closest && e.target.closest('.pch-grip');
        if (!g || e.button !== 0 || _drag) return;
        var card = g.closest('[data-card]'); if (!card) return;
        e.preventDefault();                                                                     // 글자가 긁히지 않게
        _drag = { g: g, card: card, box: card.parentNode, kind: card.getAttribute('data-card').charAt(0), x0: e.clientX, y0: e.clientY, id: e.pointerId, on: false, slot: null, lastSwap: 0 };
        try { g.setPointerCapture(e.pointerId); } catch (err) { /* 붙잡지 못해도 _root 가 움직임을 듣는다 */ }
    }
    function _dragMove(e) {
        var d = _drag; if (!d || e.pointerId !== d.id) return;
        var dx = e.clientX - d.x0, dy = e.clientY - d.y0;
        if (!d.on) {
            if (dx * dx + dy * dy < 16) return;                                                 // 4px 넘게 움직여야 시작
            var r = d.card.getBoundingClientRect();
            d.on = true; d.rect = r;
            d.slot = document.createElement('div'); d.slot.className = 'pch-slot'; d.slot.style.height = r.height + 'px';
            d.box.insertBefore(d.slot, d.card);
            d.card.classList.add('is-dragging');
            d.card.style.cssText = 'position:fixed;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px;';
            document.body.classList.add('pch-dragging');
            if (_hovPt) _setHov('');
        }
        d.card.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
        if (Date.now() - d.lastSwap < 170) return;                                              // 비켜 주는 움직임(150ms)이 끝난 뒤에 다음 자리 바꿈
        var over = document.elementFromPoint(e.clientX, e.clientY), t = over && over.closest ? over.closest('[data-card]') : null;
        if (!t || t === d.card || t.parentNode !== d.box || t.getAttribute('data-card').charAt(0) !== d.kind) return;   // 해역은 해역끼리, 지점은 지점끼리. [+ 관심 해역 추가] 칸은 늘 맨 끝
        var after = !!(d.slot.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING);
        _flip(d, function () { d.box.insertBefore(d.slot, after ? t.nextSibling : t); });
        d.lastSwap = Date.now();
    }
    /** 자리를 바꿀 때 다른 카드들이 옆으로 비켜 주는 움직임(150ms) */
    function _flip(d, mutate) {
        var kids = [], c = d.box.children, i;
        for (i = 0; i < c.length; i++) if (c[i] !== d.card) kids.push(c[i]);
        var first = kids.map(function (k) { return k.getBoundingClientRect(); });
        mutate();
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        kids.forEach(function (k, n) {
            var r = k.getBoundingClientRect(), mx = first[n].left - r.left, my = first[n].top - r.top;
            if (!mx && !my) return;
            k.style.transition = 'none'; k.style.transform = 'translate(' + mx + 'px,' + my + 'px)';
            k.getBoundingClientRect();
            k.style.transition = 'transform .15s'; k.style.transform = '';
        });
    }
    function _dragUp(e, cancel) {
        var d = _drag; if (!d || (e && e.pointerId !== d.id)) return;
        _drag = null;
        try { d.g.releasePointerCapture(d.id); } catch (err) { /* */ }
        if (!d.on) return;
        document.body.classList.remove('pch-dragging');
        // 칸 밖에서 놓았거나 Esc 면 원래 자리
        if (!cancel && e) { var br = d.box.getBoundingClientRect(); if (e.clientX < br.left || e.clientX > br.right || e.clientY < br.top - 20 || e.clientY > br.bottom + 20) cancel = true; }
        d.card.classList.remove('is-dragging'); d.card.style.cssText = '';
        if (!cancel) d.box.insertBefore(d.card, d.slot);
        if (d.slot.parentNode) d.slot.parentNode.removeChild(d.slot);
        var kids = d.box.children; for (var i = 0; i < kids.length; i++) { kids[i].style.transition = ''; kids[i].style.transform = ''; }
        if (!cancel) _orderFromDom(d.box, d.kind);
        _renderPending = false;
        _render();
    }
    /** 화면에 놓인 차례를 읽어 기억한다 — [모두 보기]로 접혀 화면에 없던 카드는 그 뒤에 원래 차례로 */
    function _orderFromDom(box, kind) {
        var shown = _cardsOf(box, kind).map(function (c) { return c.getAttribute('data-card').slice(2); });
        var all = kind === 'z' ? _zones().list.map(function (z) { return z.name; }) : _points().map(function (p) { return p.key; });
        var rest = all.filter(function (k) { return shown.indexOf(k) < 0; });
        _order[kind === 'z' ? 'zones' : 'points'] = shown.concat(rest);
        _orderSave();
    }
    /** 키보드 — 손잡이에 초점을 두고 ← → 로 한 칸씩 */
    function _gripKey(e) {
        var step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
        if (!step) return;
        e.preventDefault();
        var card = e.target.closest('[data-card]'), box = card.parentNode, kind = card.getAttribute('data-card').charAt(0), list = _cardsOf(box, kind), i = list.indexOf(card), j = i + step;
        if (j < 0 || j >= list.length) return;
        box.insertBefore(card, step < 0 ? list[j] : list[j].nextSibling);
        _orderFromDom(box, kind);
        _render();                                                                              // 초점은 _render 가 같은 손잡이로 돌려준다
    }

    // ── 지도 ─────────────────────────────────────────────────────────────

    var _mine = null, _zinfo = {}, _styleCache = {}, _hatch = null;
    var _ztip = {};                         // 해역 말풍선의 글 { 해역 이름: html } — 그릴 때마다(_syncMap) 비운다
    function _hatchPattern() {
        if (_hatch) return _hatch;
        var c = document.createElement('canvas'); c.width = c.height = 10;
        var x = c.getContext('2d');
        x.fillStyle = 'rgba(240,164,58,.10)'; x.fillRect(0, 0, 10, 10);
        x.strokeStyle = 'rgba(240,164,58,.55)'; x.lineWidth = 2;
        x.beginPath(); x.moveTo(-2, 12); x.lineTo(12, -2); x.moveTo(-2, 2); x.lineTo(2, -2); x.moveTo(8, 12); x.lineTo(12, 8); x.stroke();
        _hatch = x.createPattern(c, 'repeat');
        return _hatch;
    }
    /** 태풍 특보 해역의 채움(기록 58) — 급의 색(경보 빨강 · 주의보 주황 · 예비 옅은 주황) 위에 흰 점무늬. 견본: 특보 캔버스 판 ⑩ */
    var _dots = {};
    function _dotPattern(lv) {
        if (_dots[lv]) return _dots[lv];
        var c = document.createElement('canvas'); c.width = c.height = 8;                        // 점 사이 8px — 더 촘촘하면 점에 가려 급의 색이 안 읽힌다
        var x = c.getContext('2d');
        x.fillStyle = lv === 3 ? 'rgba(229,72,77,.44)' : lv === 2 ? 'rgba(240,164,58,.36)' : 'rgba(240,164,58,.16)'; x.fillRect(0, 0, 8, 8);
        x.fillStyle = 'rgba(255,255,255,.8)'; x.beginPath(); x.arc(4, 4, 1.1, 0, Math.PI * 2); x.fill();
        _dots[lv] = x.createPattern(c, 'repeat');
        return _dots[lv];
    }
    function _zoneStyle(f) {
        if ((_vis && _vis.data) || _mode === 'tide') return _styleCache.vis || (_styleCache.vis = new ol.style.Style({ stroke: new ol.style.Stroke({ color: 'rgba(143,161,192,.38)', width: 1 }) }));   // 시정을 보는 동안 — 주황 위에 시정 색이 겹치면 읽을 수 없다
        var name = _P().nameOf(f), z = _zinfo[name], lv = z ? z.top : 0, mine = !!(_mine && _mine[name]), hov = name === _hov;
        var ty = !!(lv && _mapTy(z));                                                            // 색 = 지금 발효 중인 것 가운데 가장 높은 급(z.top), 발효 중인 태풍 특보가 있으면 그 위에 점무늬. 다가오는 특보는 색 · 무늬에 넣지 않는다(기록 59)
        var key = lv + (ty ? 't' : '') + (mine ? 'm' : '') + (hov ? 'h' : '');
        if (_styleCache[key]) return _styleCache[key];
        var fill = ty ? _dotPattern(lv) : lv === 3 ? 'rgba(229,72,77,.30)' : lv === 2 ? 'rgba(240,164,58,.20)' : lv === 1 ? _hatchPattern() : 'rgba(120,140,160,.03)';
        var stroke = hov ? '#ffffff' : mine ? '#6ec1f5' : lv === 3 ? 'rgba(229,72,77,.95)' : lv === 2 ? 'rgba(240,164,58,.9)' : lv === 1 ? 'rgba(240,164,58,.6)' : 'rgba(148,163,184,.28)';
        _styleCache[key] = new ol.style.Style({ fill: new ol.style.Fill({ color: fill }), stroke: new ol.style.Stroke({ color: stroke, width: hov ? 2 : mine ? 2 : lv ? 1.2 : 0.7 }), zIndex: hov ? 3 : mine ? 2 : 1 });
        return _styleCache[key];
    }
    var _starStyle = null;
    function _ptStyle(f) {
        if (!_starStyle) _starStyle = {};
        var n = f.get('name') || '', hov = f.get('key') === _hovPt, ck = (hov ? 'h:' : '') + n;
        if (_starStyle[ck]) return _starStyle[ck];
        var star = new ol.style.Style({
            image: new ol.style.RegularShape({ points: 5, radius: 9, radius2: 4, fill: new ol.style.Fill({ color: '#f6c453' }), stroke: new ol.style.Stroke({ color: 'rgba(6, 14, 34,.9)', width: 1.5 }) }),
            text: new ol.style.Text({ text: hov ? '' : n, offsetY: -16, font: '600 12px Inter, "Noto Sans KR", sans-serif', fill: new ol.style.Fill({ color: '#f1f5f9' }), stroke: new ol.style.Stroke({ color: 'rgba(6, 14, 34,.9)', width: 3 }) }),
            zIndex: hov ? 12 : 10 });
        // 카드에 마우스가 올라가 있는 지점 — 별 둘레에 흰 고리(바깥에 하늘색 빛). 이름은 옆 말풍선에 나온다
        _starStyle[ck] = hov ? [new ol.style.Style({ image: new ol.style.Circle({ radius: 21, stroke: new ol.style.Stroke({ color: 'rgba(110,193,245,.45)', width: 6 }) }), zIndex: 11 }),
            new ol.style.Style({ image: new ol.style.Circle({ radius: 17, stroke: new ol.style.Stroke({ color: '#ffffff', width: 2 }) }), zIndex: 11 }), star] : star;
        return _starStyle[ck];
    }
    /** 칸별 시정 — 10km 이하인 칸만 그 색을 55% 로 칠하고, 넘으면 숫자만. 그 지점이 든 칸은 하늘색 굵은 테두리(앱의 시정 지도와 같은 규칙) */
    function _visStyle(f) {
        var c = f.get('c'), rgb = parseInt(c.color.slice(1), 16), out = [];
        out.push(new ol.style.Style({
            fill: c.fill ? new ol.style.Fill({ color: 'rgba(' + ((rgb >> 16) & 255) + ',' + ((rgb >> 8) & 255) + ',' + (rgb & 255) + ',.55)' }) : undefined,
            stroke: new ol.style.Stroke({ color: 'rgba(255,255,255,.55)', width: 1 }),
            text: new ol.style.Text({ text: c.label, font: 'bold 11px Inter, "Noto Sans KR", sans-serif', fill: new ol.style.Fill({ color: '#ffffff' }), stroke: new ol.style.Stroke({ color: 'rgba(0,0,0,.85)', width: 3 }), overflow: true }),
            zIndex: 1 }));
        if (c.mine) out.push(new ol.style.Style({ stroke: new ol.style.Stroke({ color: 'rgba(110,193,245,.4)', width: 7 }), zIndex: 2 }), new ol.style.Style({ stroke: new ol.style.Stroke({ color: 'rgb(110,193,245)', width: 2 }), zIndex: 3 }));
        return out;
    }
    function _ensureMap() {
        if (_map) { _map.updateSize(); return; }
        if (typeof ol === 'undefined') return;
        var layers = [];
        try { var k = window.oceanCreateKhoaLayer('BASEMAP_RLTMCOAST3857'); _khoa = new ol.layer.Tile({ source: k.getSource(), className: 'pcx-base' }); layers.push(_khoa); } catch (e) { /* 배경지도 없이 */ }
        // 세계지도(기록 83 내-6) — 해양지도 「기본맵」 목록의 「세계지도」와 같은 타일(OpenStreetMap. ocean-map/map/ocean_map.js 의 baseLayerOSM 과 같은 꼴).
        //   이 지도에만 따로 만든 층이라 해양지도에서 고른 바탕 지도는 바뀌지 않고, 아무것도 저장하지 않는다. 평소에는 꺼 둔다(_baseSync 가 켜고 끈다)
        try { _osm = new ol.layer.Tile({ source: new ol.source.OSM(), className: 'pcx-base pch-world', visible: false }); layers.push(_osm); } catch (e) { _osm = null; }
        _zsrc = new ol.source.Vector(); _psrc = new ol.source.Vector(); _vsrc = new ol.source.Vector();
        _zl = new ol.layer.Vector({ source: _zsrc, style: _zoneStyle, zIndex: 10 });
        _ssrc = new ol.source.Vector();
        _sl = new ol.layer.Vector({ source: _ssrc, style: _subStyle, zIndex: 11, declutter: true });      // 연안바다 · 평수구역 — 해역 위에 얹는다. 이름표끼리 겹치지 않게(특보 화면의 지도와 같다)
        _vl = new ol.layer.Vector({ source: _vsrc, style: _visStyle, zIndex: 15 });
        _pl = new ol.layer.Vector({ source: _psrc, style: _ptStyle, zIndex: 20 });
        // 지도에서 골라 추가(기록 35) — 조석 지점: 점은 모두 그리고 이름은 서로 겹치지 않는 것만(지도를 키우면 더 보인다) / 해점: 찍은 자리에 번호 점
        _tsrc = new ol.source.Vector(); _trsrc = new ol.source.Vector(); _tssrc = new ol.source.Vector(); _lsrc = new ol.source.Vector();
        var tz = (_tk() || {}).REGION_MAX_ZOOM || 9.5;
        _trl = new ol.layer.Vector({ source: _trsrc, style: _tideStyle, maxZoom: tz, zIndex: 17 });      // 구역 말풍선 — 멀 때만
        _tl = new ol.layer.Vector({ source: _tsrc, style: _tideStyle, minZoom: tz, zIndex: 18 });        // 지점 · 묶음 말풍선 — 가까울 때만
        _tsl = new ol.layer.Vector({ source: _tssrc, style: _tideStyle, zIndex: 19 });                   // 고른 지점 — 언제나
        _ll = new ol.layer.Vector({ source: _lsrc, style: _locDot, zIndex: 21 });
        _map = new ol.Map({ target: 'pch-map', layers: layers.concat([_zl, _sl, _vl, _trl, _tl, _tsl, _pl, _ll]), view: new ol.View({ center: ol.proj.fromLonLat([127.8, 35.6]), zoom: 6, minZoom: ZOOM_MIN, maxZoom: 11 }),
            controls: ol.control.defaults.defaults({ zoom: false, rotate: false, attribution: false })   /* + − 단추 없음(기록 67) — 확대 · 축소는 마우스 휠 · 두 번 누르기 */.extend([new ol.control.Attribution({ collapsible: false })]) });
        var tip = _root.querySelector('[data-tip]');
        _map.on('pointermove', function (e) {
            if (e.dragging) return;
            if (_mode) {                                                                        // 고르는 중 — 조석 지점의 점 · 찍어 둔 해점에 올리면 이름
                var mf = _map.forEachFeatureAtPixel(e.pixel, function (x) { return x; }, { layerFilter: _mode === 'tide' ? _tideLayer : function (l) { return l === _ll; }, hitTolerance: 6 });
                if (_hov) { _hov = ''; _zl.changed(); }
                _subHov(''); _starHov('');
                _map.getTargetElement().style.cursor = mf ? 'pointer' : _mode === 'loc' ? 'crosshair' : '';
                if (!mf) { tip.hidden = true; return; }
                if (_mode === 'tide') {
                    var tp = mf.get('tp'), tg = mf.get('grp');
                    tip.innerHTML = tp ? _esc(tp.name) + '<small>' + (_tsel[tp.id] ? '고른 지점 · 다시 누르면 취소' : '누르면 고릅니다') + '</small>'
                        : tg ? _esc(tg.length + '개소') + '<small>누르면 확대되며 풀립니다</small>' : '<small style="margin:0">누르면 이 구역으로 확대합니다</small>';
                } else tip.innerHTML = _esc((mf.get('i') + 1) + '. ' + ((_lsel[mf.get('i')] || {}).name || '')) + '<small>다시 누르면 취소</small>';
                _tipPut(tip, e.pixel);
                return;
            }
            var pt = _map.forEachFeatureAtPixel(e.pixel, function (x) { return x; }, { layerFilter: function (l) { return l === _pl; }, hitTolerance: 5 });
            _starHov(pt ? pt.get('key') || '' : '');
            var tyTip = !pt && window.PcHomeTy ? window.PcHomeTy.tipAt(_map, e.pixel) : '';      // 태풍의 지금 · 예상 · 지나온 위치(기록 48)
            if (tyTip) {
                if (_hov) { _hov = ''; _zl.changed(); }
                _subHov('');
                _map.getTargetElement().style.cursor = 'pointer';
                tip.innerHTML = tyTip; _tipPut(tip, e.pixel);
                return;
            }
            var sub = pt ? null : _subAt(e.pixel);                                              // 연안바다 · 평수구역이 먼저(해역 위에 얹혀 있다 — 기록 70)
            _subHov(sub ? sub.full : '');
            var zf = pt || sub || (_vis && _vis.data) ? null : _map.forEachFeatureAtPixel(e.pixel, function (x) { return x; }, { layerFilter: function (l) { return l === _zl; } });
            var name = zf ? _P().nameOf(zf) : '';
            if (name !== _hov) { _hov = name; _zl.changed(); }
            _map.getTargetElement().style.cursor = pt || sub || name ? 'pointer' : '';          // 누를 수 있는 곳(★ · 구역 · 해역)에서만 손 모양
            if (!pt && !sub && !name) { tip.hidden = true; return; }
            tip.innerHTML = pt ? _esc(pt.get('name')) + '<small>내 관심 지점 · 누르면 지도에서 자세히</small>' : sub ? _subTipHtml(sub) : (_ztip[name] || (_ztip[name] = _zTipHtml(name)));
            _tipPut(tip, e.pixel);
        });
        _map.getViewport().addEventListener('mouseleave', function () { tip.hidden = true; if (_hov) { _hov = ''; _zl.changed(); } _subHov(''); _starHov(''); });
        _map.on('singleclick', function (e) {
            if (_mode === 'tide') { tip.hidden = true; _tideClick(e.pixel); return; }                 // 지점 말풍선 = 고르기/취소 · 묶음 = 확대해 풀기 · 구역 = 그 구역으로 확대
            if (_mode === 'loc') {                                                              // 바다를 누르면 그 자리를 찍고, 찍은 점을 다시 누르면 취소(여러 곳)
                var lf = _map.forEachFeatureAtPixel(e.pixel, function (x) { return x; }, { layerFilter: function (l) { return l === _ll; }, hitTolerance: 6 });
                tip.hidden = true;
                if (lf) { _lsel.splice(lf.get('i'), 1); _lmsg = ''; } else _locPick(e.coordinate);
                _locSync();
                return;
            }
            var pt = _map.forEachFeatureAtPixel(e.pixel, function (x) { return x; }, { layerFilter: function (l) { return l === _pl; }, hitTolerance: 5 });
            if (pt) { _P().go('point', pt.get('lat'), pt.get('lon')); return; }   // 별을 누르면 그 지점 상세(전과 같다)
            tip.hidden = true;
            // 해역을 누르면 특보 화면의 그 해역으로 간다(사용자 2026-12-08, 기록 55).
            //   관심 지점은 [조석 지점 추가하기] · [임의 해점 추가하기]로 넣는다. 특보 해역 밖을 누르면 아무 일도 없다.
            var sb = _subAt(e.pixel);                                                           // 연안바다 · 평수구역을 누르면 그 구역이 속한 해역으로
            if (sb && sb.parent) { _P().go('zone', sb.parent); return; }
            var zf = _map.forEachFeatureAtPixel(e.pixel, function (x) { return x; }, { layerFilter: function (l) { return l === _zl; } });
            var zn = zf ? _P().nameOf(zf) : '';
            if (!zn && _P().isReady()) { var ll = ol.proj.toLonLat(e.coordinate); zn = _P().zoneAt(+ll[1].toFixed(5), +ll[0].toFixed(5)) || ''; }
            if (zn) _P().go('zone', zn);
        });
        _map.getView().on('change:resolution', function () { if (_subNear() !== _lgNear) _lgDraw(); });      // 범례의 「평수구역 · 연안바다」는 그 선이 보이는 거리에서만
        _map.on('moveend', function () { _baseSync(); if (_mode === 'tide') _tideBubbles(false); });          // 바탕 지도를 고르고(기록 83), 축척이 바뀌었으면 조석 말풍선을 다시 묶는다
        _map.on('postrender', function () { if (_hovPt) _ctipDraw(); });
    }
    // ── 바탕 지도 저절로 바꾸기(기록 83 내-6 — 사용자 2026-12-11 「기본지도가 제공하는 영역을 벗어나면 세계지도로 자동 전환,
    //    기본지도가 제공하는 영역으로 축적과 위치로 돌아오면 기본지도로 변경」) ──
    //   기본 지도(국립해양조사원 해안도)가 그림을 주는 곳은 우리나라 둘레뿐이다. 2026-12-11 에 타일을 하나씩 받아 재 본 값:
    //     · 동경 115.3°~157.5° · 북위 11.2°~48.9° 밖은 빈 그림   · 타일 축척 4 이하(아주 멀리)는 어디든 빈 그림
    //   그래서 「지금 보이는 범위가 그 네모 안에 다 들어 있고 확대가 BASE_MIN_Z 이상」일 때만 기본 지도, 아니면 세계지도. 지도를 옮기거나 확대 · 축소가 끝날 때마다 본다.
    //   태풍이 멀리 있어 지도가 태풍까지 넓어졌을 때(_syncMap) 이 규칙으로 세계지도가 되고, 태풍이 다가오거나 사용자가 우리나라로 당기면 기본 지도로 돌아온다.
    var BASE_LL = [115.5, 11.5, 157, 48.7];      // 기본 지도가 그림을 주는 범위 [서, 남, 동, 북](도) — 잰 값에서 조금 안쪽
    var BASE_MIN_Z = 4.6;                        // 이보다 멀면 기본 지도는 빈 그림(확대 4.5 아래에서는 축척 4 타일을 쓴다)
    var ZOOM_MIN = 4, ZOOM_MIN_TY = 3;           // 가장 멀리 볼 수 있는 확대 — 태풍이 있으면 한 단계 더 멀리(앱의 태풍 화면이 3까지 풀어 주는 것과 같다)
    function _baseSync() {
        if (!_map || !_osm) return;
        var v = _map.getView(), sz = _map.getSize(); if (!sz || !(sz[0] > 0)) return;
        if (!_baseExt) _baseExt = ol.proj.transformExtent(BASE_LL, 'EPSG:4326', 'EPSG:3857');
        var world = v.getZoom() < BASE_MIN_Z || !ol.extent.containsExtent(_baseExt, v.calculateExtent(sz));
        if (world === _world) return;
        _world = world;
        _osm.setVisible(world); if (_khoa) _khoa.setVisible(!world);
    }
    // ── 연안바다 · 평수구역(기록 70 — 사용자 2026-12-10 「여기 오른쪽 지도에서도 연안바다와 평수구역이 그려졌으면 … "특보"탭 지도에 반영된 것 처럼」) ──
    //   규칙은 특보 화면의 지도(pc_warn.js — 특보 기록 29)와 같다: 구역에 특보가 있으면 언제나 색칠, 지도를 가까이 당기면(확대 8 이상) 선과 이름표가 보인다.
    //   평수구역 = 청록 점선, 연안바다 = 연보라 긴 점선.
    //   색칠 기준(기록 83 내-18 ① — 사용자 2026-12-11 「색칠기준 나」): **발표만 됐어도**(아직 발효 전이어도) 그 등급의 색으로 칠한다. 예비특보뿐이면 빗금, 태풍 특보면 점무늬.
    //   (바깥의 큰 해역은 그대로 「지금 발효 중인 것」 기준 — 기록 59. 그래서 구역은 칠해졌는데 그 해역은 빗금인 때가 있다. 알고 고른 것이다)
    //   시정을 보는 동안 · 지점을 고르는 동안에는 그리지 않는다.
    var SUB_NEAR = 620;          // m/px — 이보다 가까울 때 선 · 이름표 · 마우스 반응(pc_warn.js 와 같은 값)
    var SUB_COL = { calm: '#2dd4bf', coast: '#c4b5fd' };
    var _subMap = null;
    function _subNear() { return !!_map && _map.getView().getResolution() < SUB_NEAR; }
    function _subNz(s) { var t = String(s || '').replace(/\s+/g, ''); return /평수구$/.test(t) ? t + '역' : t; }      // 서버가 「평수구역」을 「평수구」로 줄여 보내는 때가 있다
    function _subFull(f) { try { return window.OceanWarnZone && window.OceanWarnZone.getSubFullName ? window.OceanWarnZone.getSubFullName(f) || '' : ''; } catch (e) { return ''; } }
    /** 구역의 전체 이름 → { full, parent(속한 해역), label(「평수구역」 「연안바다」 …), kind('calm' | 'coast' | '') }. 예: '울산앞바다중평수구역' → parent '울산앞바다' */
    function _subInfo(full) {
        if (!_subMap) {
            _subMap = {};
            if (typeof COASTAL_MAPPING !== 'undefined') Object.keys(COASTAL_MAPPING).forEach(function (p) {
                (COASTAL_MAPPING[p] || []).forEach(function (x) { _subMap[_subNz(x.fullName)] = { parent: p, label: x.name }; });
            });
        }
        var k = _subNz(full), m = _subMap[k] || { parent: k.indexOf('중') > 0 ? k.replace(/중.*$/, '') : '', label: k };
        return { full: full, parent: m.parent, label: m.label, kind: /평수/.test(k) ? 'calm' : /연안/.test(k) ? 'coast' : '' };
    }
    /** 그 구역의 특보(강풍은 뺀다 — 바다 특보만) */
    function _subAlerts(full) {
        var all = (_A() && _A().coastalAlerts) || {}, hit = all[full];
        if (!hit) { var k = _subNz(full); Object.keys(all).some(function (n) { if (_subNz(n) === k) { hit = all[n]; return true; } return false; }); }
        return (hit || []).filter(function (a) { return String((a && a.warnType) || '').indexOf('강풍') < 0; });
    }
    function _subHov(full) { if (full !== _hovSub) { _hovSub = full; if (_sl) _sl.changed(); } }
    function _subStyle(f, res) {
        if ((_vis && _vis.data) || _mode) return null;
        var full = _subFull(f); if (!full) return null;
        var al = _subAlerts(full), LR = { warn: 3, adv: 2, pre: 1 };
        var lv = al.reduce(function (m, a) { return Math.max(m, LR[_aLv(a)]); }, 0);                                      // 발표된 것 가운데 가장 높은 급 — 발효 전이어도 그 급(예비특보는 1 = 빗금)
        var near = res < SUB_NEAR, hov = full === _hovSub;
        if (!lv && !near) return null;
        var ty = lv > 1 && al.some(function (a) { return _aKind(a) === 'ty' && _aLv(a) !== 'pre'; });
        var info = _subInfo(full), col = SUB_COL[info.kind] || '#a8b8d2', label = near ? info.label : '';
        var key = 's' + lv + (ty ? 't' : '') + (near ? 'n' : '') + (hov ? 'h' : '') + info.kind + '|' + label;
        if (_styleCache[key]) return _styleCache[key];
        var stroke = hov ? new ol.style.Stroke({ color: '#ffffff', width: 2 })
            : near ? new ol.style.Stroke({ color: col, width: 1.6, lineDash: info.kind === 'calm' ? [2, 4] : [9, 5] })
            : new ol.style.Stroke({ color: lv === 3 ? 'rgba(229,72,77,.95)' : 'rgba(240,164,58,.9)', width: 0.8, lineDash: [3, 3] });
        // 특보가 없어도 안쪽에 마우스가 걸리게 거의 투명한 채움을 둔다
        var fill = ty ? _dotPattern(lv) : lv === 3 ? 'rgba(229,72,77,.30)' : lv === 2 ? 'rgba(240,164,58,.20)' : lv === 1 ? _hatchPattern() : 'rgba(255,255,255,.004)';
        _styleCache[key] = new ol.style.Style({ fill: new ol.style.Fill({ color: fill }), stroke: stroke, zIndex: hov ? 2 : 1,
            text: label ? new ol.style.Text({ text: label, font: '500 11px Inter, "Noto Sans KR", sans-serif', fill: new ol.style.Fill({ color: col }),
                stroke: new ol.style.Stroke({ color: 'rgba(6, 14, 34,.92)', width: 3 }), overflow: false }) : undefined });
        return _styleCache[key];
    }
    /** 그 자리의 연안바다/평수구역 — 선이 보이는 거리이거나 그 구역에 특보가 있을 때만 잡는다. 시정 보기 · 지점 고르기 중에는 없다 */
    function _subAt(pixel) {
        if (!_sl || !_map || (_vis && _vis.data) || _mode) return null;
        var f = _map.forEachFeatureAtPixel(pixel, function (x) { return x; }, { layerFilter: function (l) { return l === _sl; } });
        var full = f ? _subFull(f) : '';
        if (!full || (!_subNear() && !_subAlerts(full).length)) return null;
        return _subInfo(full);
    }
    /** 구역에 마우스를 올렸을 때의 말풍선 — 속한 해역 + 구역 이름 / 그 구역의 특보 / 속한 해역의 평균 파고 · 풍속 / 누르면 어디로.
     *  파고 · 풍속은 구역만의 값이 없어 **속한 해역의 평균**을 적는다 — 구역의 값으로 읽히지 않게 줄 앞에 「○○앞바다 평균」이라고 밝힌다(기록 83 내-18 ④ — 사용자 「구역 말풍선 나」).
     *  예: 「강원남부앞바다 평균 · 파고 1.9m · 풍속 7.8m/s」. 그 해역의 평균이 없으면 줄을 뺀다 */
    function _subTipHtml(sub) {
        var avg = null;
        try { avg = sub.parent && window.ZoneAvg && typeof window.ZoneAvg.getAverages === 'function' ? window.ZoneAvg.getAverages(sub.parent) : null; } catch (e) { avg = null; }
        var al = _subAlerts(sub.full).slice().sort(function (a, b) { return _rank(b) - _rank(a); });
        var cur = al.filter(function (a) { return !a.isPreliminary; }), ups = al.filter(function (a) { return a.isPreliminary; });
        var st = cur.length ? _badge(cur[0], '') + (ups.length ? _esc(_aName(ups[0])) + ' 발효 예정' : '')
            : ups.length ? _badge(ups[0], '') + '발효 예정' : '<span class="pch-ok"><i class="fa-solid fa-check"></i>특보 없음</span>';
        return _esc((sub.parent ? sub.parent + ' ' : '') + sub.label) + '<small class="st">' + st + '</small>' +
            (avg ? '<small>' + _esc(sub.parent) + ' 평균 · 파고 <b>' + _esc(avg.avgWh) + '</b>m · 풍속 <b>' + _esc(avg.avgWs) + '</b>m/s</small>' : '') +
            (sub.parent ? '<small class="go"><i class="fa-solid fa-arrow-up-right-from-square"></i>누르면 특보 화면에서 ' + _esc(sub.parent) + ' 보기</small>' : '');
    }
    /** 지도의 해역에 마우스를 올렸을 때의 말풍선(기록 55) — 해역 이름 / 특보 현황(다가오는 특보 · 해제 예상 포함) / 평균 파고 · 풍속 / 누르면 어디로 가는지.
     *  파고 · 풍속은 해역 카드와 같은 값(앱의 ZoneAvg.getAverages — 그 해역 예보 칸들의 평균). 값이 없는 해역은 그 줄을 뺀다 */
    function _zTipHtml(name) {
        var z = _zinfo[name], zs = z && z.top ? _zStat(z) : null, avg = null;
        try { avg = window.ZoneAvg && typeof window.ZoneAvg.getAverages === 'function' ? window.ZoneAvg.getAverages(name) : null; } catch (e) { avg = null; }
        return _esc(name) +
            '<small class="st">' + (zs ? zs.list.map(function (a) { return _badge(a, zs.tr); }).join('') + (zs.tail ? _esc(zs.tail) : '')
                : '<span class="pch-ok"><i class="fa-solid fa-check"></i>특보 없음</span>') + '</small>' +
            (avg ? '<small>평균 파고 <b>' + _esc(avg.avgWh) + '</b>m · 풍속 <b>' + _esc(avg.avgWs) + '</b>m/s</small>' : '') +
            '<small class="go"><i class="fa-solid fa-arrow-up-right-from-square"></i>누르면 특보 화면에서 이 해역 보기</small>';
    }
    /** 지도 왼쪽 위의 글 두 칸(윗칸 data-maplbl · 아랫칸 data-maphint)에 글을 넣는다. 글이 없으면 그 칸을 통째로 숨긴다 */
    function _mapNote(sel, html) { var el = _root.querySelector(sel); if (!el) return; el.innerHTML = html || ''; el.hidden = !html; }
    /** 평소: 윗칸에 「□ 내 관심 해역」만(지도의 관심 해역 테두리와 같은 색 — 사용자 2026-12-09, 기록 66). 관심 해역을 고르지 않았으면 파란 테두리가 없으므로 그 칸도 숨긴다.
     *  아랫칸의 「해역을 누르면 특보 화면에서 그 해역 보기」는 뺐다(같은 말이 해역에 마우스를 올린 말풍선의 맨 아랫줄에 있다). 지점 고르기 · 시정 보기 때는 두 칸 모두 그 안내로 쓴다 */
    function _mapLabels() {
        if (_vis && _vis.data) return;
        if (_mode === 'tide') { _mapNote('[data-maplbl]', '<b>조석 지점 고르기</b>'); _mapNote('[data-maphint]', '<i class="fa-solid fa-hand-pointer"></i>추가할 조석 지점을 클릭하세요 (여러 곳 가능)'); return; }
        if (_mode === 'loc') { _mapNote('[data-maplbl]', '<b>해점 고르기</b>'); _mapNote('[data-maphint]', '<i class="fa-solid fa-hand-pointer"></i>추가할 해점을 클릭하세요 (여러 곳 가능 · 다시 누르면 취소)'); return; }
        _mapNote('[data-maplbl]', _mine ? '<span class="mine"><i aria-hidden="true"></i>내 관심 해역</span>' : '');
        _mapNote('[data-maphint]', '');
    }
    function _syncMap(Z, pts) {
        if (!_map) return;
        var P = _P();
        _mine = null;
        if (Z.mine) { _mine = {}; Z.list.forEach(function (z) { _mine[z.name] = 1; }); }
        _mapLabels();
        if (P.isReady()) {
            if (!_zsrc.getFeatures().length) _zsrc.addFeatures(P.features());
            if (_ssrc && !_ssrc.getFeatures().length && typeof P.subFeatures === 'function') _ssrc.addFeatures(P.subFeatures());
            _zinfo = {}; _ztip = {};
            _zsrc.getFeatures().forEach(function (f) { var n = P.nameOf(f); if (n && !_zinfo[n]) _zinfo[n] = P.zoneInfo(n); });
            _styleCache = {}; _zl.changed(); if (_sl) _sl.changed();
        }
        _psrc.clear(); _starStyle = null;
        _psrc.addFeatures(pts.map(function (p) {
            var f = new ol.Feature({ geometry: new ol.geom.Point(ol.proj.fromLonLat([p.lon, p.lat])), name: p.name }); f.set('lat', p.lat); f.set('lon', p.lon); f.set('key', p.key); return f;
        }));
        // 태풍이 있으면 한 단계 더 멀리 볼 수 있게 풀고, 지도를 맞출 때 태풍의 지금 위치 · 예상 진로까지 넣는다(기록 83 내-6 — 사용자 「나」). 넓어져서 기본 지도 밖이면 _baseSync 가 세계지도로 바꾼다
        var T = window.PcHomeTy, tyPts = T && typeof T.points === 'function' ? T.points() : [], zmin = tyPts.length ? ZOOM_MIN_TY : ZOOM_MIN;
        if (_map.getView().getMinZoom() !== zmin) _map.getView().setMinZoom(zmin);
        if (!_fitted && !(_vis && _vis.data) && _zsrc.getFeatures().length && _map.getSize() && _map.getSize()[0] > 0) {
            // 관심 해역을 골랐으면 그 해역들 + 관심 지점이 다 보이게, 아니면 우리나라 주변 전체. 태풍이 있으면 거기에 태풍까지
            var ext = ol.extent.createEmpty();
            _zsrc.getFeatures().forEach(function (f) { if (!_mine || _mine[P.nameOf(f)]) ol.extent.extend(ext, f.getGeometry().getExtent()); });
            _psrc.getFeatures().forEach(function (f) { ol.extent.extend(ext, f.getGeometry().getExtent()); });
            if (!_mode) tyPts.forEach(function (q) { ol.extent.extendCoordinate(ext, ol.proj.fromLonLat(q)); });      // 지점을 고르는 중에는 태풍을 숨기므로 넓히지 않는다
            if (!ol.extent.isEmpty(ext)) { _map.getView().fit(ext, { padding: [56, 24, 56, 24], maxZoom: 9 }); _fitted = true; _baseSync(); }
        }
        if (_vis && !pts.some(function (p) { return p.key === _vis.key; })) _visHide(true);
        _tyMap();
    }

    // ── 관심 지점 추가: [조석 지점 추가하기] · [임의 해점 추가하기](기록 35) ───────────────
    //   조석 — 오른쪽 지도에 조석 지점이 점으로 나오고, 누른 것들(여러 곳)을 지도 아래 [추가하기]로 한 번에 넣는다.
    //   해점 — 지도에서 바다를 누르는 대로 번호 점이 찍히고(다시 누르면 취소), 지도 아래에서 이름을 고친 뒤 [추가하기]로 한 번에 넣는다.

    function _modeSet(m) {
        if (!_built) return;
        if (m && m === _mode) m = '';                                                           // 같은 단추를 다시 누르면 그만둔다
        if (m) _foldSet(false);                                                                 // 지도에서 고르는 일이니 접혀 있던 지도를 편다(기록 50)
        if (_vis) _visHide(true);
        _mode = m; _tsel = {}; _tpts = null; _tres = null; _tspread = null; _lsel = []; _lmsg = '';
        var wrap = _root.querySelector('[data-mapwrap]');
        wrap.classList.toggle('is-tide', m === 'tide'); wrap.classList.toggle('is-locmode', m === 'loc');
        if (_tsrc) { _tsrc.clear(); _trsrc.clear(); _tssrc.clear(); }
        if (_lsrc) _lsrc.clear();
        if (_map) _map.getView().setMaxZoom(m === 'tide' ? 15 : 11);                            // 조석 지점을 고를 때만 해양지도만큼(15) 확대 — 붙어 있는 지점을 갈라 보려고
        _styleCache = {}; if (_zl) _zl.changed(); if (_sl) _sl.changed();                                               // 조석 지점을 고르는 동안에는 특보 색칠을 끄고 해역 테두리만(점이 잘 보이게)
        var tip = _root.querySelector('[data-tip]'); if (tip) tip.hidden = true;
        if (_map) _map.getTargetElement().style.cursor = '';
        _mapLabels(); _tbarDraw(); _ctipDraw(); _tyMap();
        var bt = _root.querySelectorAll('[data-addtide], [data-addloc]');
        for (var i = 0; i < bt.length; i++) { var on = bt[i].hasAttribute('data-addtide') ? m === 'tide' : m === 'loc'; bt[i].classList.toggle('is-on', on); bt[i].setAttribute('aria-pressed', on); }
        if (m === 'tide') _tideLoad();
    }
    /** 앱의 조석 지점 지도(ocean-map/layers/tide_points_layer.js)가 PC 화면에 내어 주는 것 — 묶는 계산 · 말풍선 그림 · 축척 기준 */
    function _tk() { var T = window.TidePoints; return T && T.pc && typeof T.pc.groupPoints === 'function' && typeof T.pc.bubbleStyle === 'function' ? T.pc : null; }
    function _tideLayer(l) { return l === _tsl || l === _tl || l === _trl; }
    function _tideStyle(f) { var K = _tk(); return K ? K.bubbleStyle(f.get('bMain'), f.get('bSub') || '', f.get('bKind'), f.get('bDx')) : null; }
    function _tideFeat(coord, main, sub, kind, props) {
        var f = new ol.Feature({ geometry: new ol.geom.Point(coord) });
        f.set('bMain', main); f.set('bSub', sub); f.set('bKind', kind);
        for (var k in props) f.set(k, props[k]);
        return f;
    }
    /**
     * 조석 지점 목록을 받아 구역 말풍선을 만들고, 지금 축척에 맞는 말풍선을 그린다.
     * 1,557곳을 한꺼번에 점으로 그리면 지도가 버벅여서(사용자 2026-12-08) 해양지도 「조석」과 같은 방식으로 묶는다.
     */
    function _tideLoad() {
        _D().tideIndex().then(function (list) {
            if (_mode !== 'tide' || !_tsrc) return;
            var K = _tk();
            if (!K || !list.length) { _tbarDraw(K ? '조석 지점 목록을 받지 못했습니다. 잠시 뒤 다시 눌러 주세요' : '지금은 조석 지점을 고를 수 없습니다'); return; }
            _tpts = list.map(function (p) { var c = ol.proj.fromLonLat([+p.lon, +p.lat]); return { id: p.id, name: p.name, lat: +p.lat, lon: +p.lon, rg: p.rg, mx: c[0], my: c[1] }; });
            // 구역 말풍선의 자리 = 대표항 60km 안 지점들의 가운데(앱과 같다 — 먼 섬이 자리를 끌고 가지 않게)
            var all = K.REPS.map(function () { return []; }), near = K.REPS.map(function () { return []; });
            _tpts.forEach(function (p) {
                if (!K.REPS[p.rg]) return;
                all[p.rg].push(p);
                if (_D().km(p.lat, p.lon, K.REPS[p.rg][1], K.REPS[p.rg][2]) <= 60) near[p.rg].push(p);
            });
            _trsrc.clear();
            all.forEach(function (ps, i) {
                if (!ps.length) return;
                var shape = near[i].length >= 3 ? near[i] : ps, cx = 0, cy = 0;
                shape.forEach(function (p) { cx += p.mx; cy += p.my; });
                _trsrc.addFeature(_tideFeat([cx / shape.length, cy / shape.length], K.REPS[i][0], ' ' + ps.length + '곳', 'rg', { rg: i }));
            });
            _tideBubbles(true);
        });
    }
    /**
     * 지점 · 묶음 · 고른 지점 말풍선을 지금 축척에 맞게 다시 만든다(앱의 _refreshBubbles 와 같은 규칙. 움직이는 효과만 없다).
     *  · 구역 화면(9.5 보다 멀 때)에는 지점 말풍선을 그리지 않는다
     *  · 가까운 지점은 「○○ 등 N개소」로 묶고, 14.5 보다 가까우면 같은 자리에 겹친 것만 묶음으로 남긴다(누르면 옆으로 펼친다)
     *  · 고른 지점(노란 ✓ 말풍선)과 이미 관심 지점인 곳(★)은 묶지 않는다
     */
    function _tideBubbles(force) {
        var K = _tk();
        if (_mode !== 'tide' || !_tpts || !_map || !K) return;
        var view = _map.getView(), res = view.getResolution(), z = view.getZoom(), T = window.TidePoints;
        if (!force && res === _tres) return;
        _tres = res;
        var skip = {}, feats = [];
        _tpts.forEach(function (p) { if (_tsel[p.id] || T.isFav(p.id)) skip[p.id] = true; });
        _tssrc.clear();
        _tssrc.addFeatures(_tpts.filter(function (p) { return _tsel[p.id]; }).map(function (p) { return _tideFeat([p.mx, p.my], '✓ ' + p.name, '', 'fav', { tp: p }); }));
        _tsrc.clear();
        if (z < K.SPLIT_ZOOM) _tspread = null;                                                    // 멀어지면 펼친 것을 접는다
        if (z <= K.REGION_MAX_ZOOM) return;
        K.groupPoints(_tpts, res, skip).forEach(function (g) {
            if (g.pts.length === 1) { feats.push(_tideFeat([g.rep.mx, g.rep.my], g.rep.name, '', 'pt', { tp: g.rep })); return; }
            if (z < K.SPLIT_ZOOM) { feats.push(_tideFeat([g.x, g.y], g.rep.name, ' 등 ' + g.pts.length + '개소', 'grp', { grp: g.pts })); return; }
            var same = [];
            g.pts.forEach(function (p) {
                var s0 = same.filter(function (c) { return Math.abs(c[0].mx - p.mx) < 14 * res && Math.abs(c[0].my - p.my) < 14 * res; })[0];
                if (s0) s0.push(p); else same.push([p]);
            });
            same.forEach(function (c) {
                if (c.length === 1) feats.push(_tideFeat([c[0].mx, c[0].my], c[0].name, '', 'pt', { tp: c[0] }));
                else if (_tspread === c[0].id) {                                                  // 눌러서 펼친 묶음 — 옆으로 나란히, 꼬리를 늘여 같은 자리를 가리킨다
                    var ws = c.map(function (q) { var b = K.bubble(q.name, '', 'pt'); return b.img.width * b.scale; });
                    var x = -(ws.reduce(function (a, b) { return a + b; }, 0) + 6 * (c.length - 1)) / 2;
                    c.forEach(function (q, i) { var d = Math.round(x + ws[i] / 2) || 1; feats.push(_tideFeat([q.mx, q.my], q.name, '', 'pt', { tp: q, bDx: d })); x += ws[i] + 6; });
                }
                else feats.push(_tideFeat([c[0].mx, c[0].my], c[0].name, ' 등 ' + c.length + '개소', 'grp', { grp: c }));
            });
        });
        _tsrc.addFeatures(feats);
    }
    /** 조석 지점을 고르는 중의 지도 클릭 — 지점 말풍선이면 고르기/취소, 묶음이면 풀릴 만큼 확대, 구역이면 그 구역으로 확대(앱의 tryHandleMapClick 과 같은 규칙) */
    function _tideClick(pixel) {
        var K = _tk(); if (!K) return;
        var f = _map.forEachFeatureAtPixel(pixel, function (x) { return x; }, { layerFilter: _tideLayer, hitTolerance: 6 });
        if (!f) return;
        var view = _map.getView(), size = _map.getSize() || [440, 800], p = f.get('tp'), grp = f.get('grp'), rg = f.get('rg');
        var fit = function (pts, w, h) {
            var ext = ol.extent.boundingExtent(pts.map(function (q) { return [q.mx, q.my]; })), r = view.getResolutionForExtent(ext, [size[0] * w, size[1] * h]);
            return { center: ol.extent.getCenter(ext), zoom: r > 0 ? view.getZoomForResolution(r) : Infinity };
        };
        if (p) {
            if (_tsel[p.id]) delete _tsel[p.id]; else _tsel[p.id] = { id: p.id, name: p.name };
            _tideBubbles(true); _tbarDraw();
        } else if (grp) {
            if (view.getZoom() >= K.SPLIT_ZOOM) {                                                 // 이미 가까운데도 묶여 있으면 같은 자리 지점들 — 옆으로 펼친다
                _tspread = grp[0].id; _tideBubbles(true);
                view.animate({ center: [grp[0].mx, grp[0].my], zoom: Math.min(view.getMaxZoom(), view.getZoom() + 1), duration: 400 });
                return;
            }
            var g = fit(grp, 0.6, 0.4);
            view.animate({ center: g.center, zoom: Math.min(K.SPLIT_ZOOM + 0.5, Math.max(view.getZoom() + 1, g.zoom)), duration: 400 });
        } else if (rg != null) {
            // 가운데는 구역 말풍선의 자리(대표항 둘레 지점들의 가운데) — 앱은 구역 전체의 가운데로 가지만, PC 의 좁은 지도에서는 먼 섬이 낀 구역(인천 등)이 빈 바다로 간다
            var t = fit(_tpts.filter(function (q) { return q.rg === rg; }), 0.8, 0.6);
            view.animate({ center: f.getGeometry().getCoordinates(), zoom: Math.min(11, Math.max(K.REGION_MAX_ZOOM + 0.6, t.zoom)), duration: 500 });
        }
    }
    /** 찍어 둔 해점 — 번호가 든 파란 점 */
    function _locDot(f) {
        return new ol.style.Style({ image: new ol.style.Circle({ radius: 9, fill: new ol.style.Fill({ color: '#38a3e6' }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 2 }) }),
            text: new ol.style.Text({ text: String(f.get('i') + 1), offsetY: 1, font: '700 11px Inter, sans-serif', fill: new ol.style.Fill({ color: '#ffffff' }) }) });
    }
    /** 지도에서 바다를 눌렀을 때 — 그 자리를 찍어 둔다. 이름은 「해역 이름 + 번호」로 먼저 지어 두고 지도 아래에서 고칠 수 있다 */
    function _locPick(coord) {
        var P = _P(), fav = window.oceanFav, ll = ol.proj.toLonLat(coord), lat = +ll[1].toFixed(5), lon = +ll[0].toFixed(5), have = 0;
        try { have = fav.locationGetAll().length; } catch (e) { have = 0; }
        if (have + _lsel.length >= LOC_MAX) { _lmsg = '해점은 최대 ' + LOC_MAX + '곳입니다(지금 ' + have + '곳' + (_lsel.length ? ' + 찍은 ' + _lsel.length + '곳' : '') + ')'; return; }
        var zone = P.isReady() ? P.zoneAt(lat, lon) : '', base = zone || '내 지점', n = 1, name;
        var used = function (s) { var h = false; try { h = !!(fav && typeof fav.locationHasName === 'function' && fav.locationHasName(s)); } catch (e) { h = false; } return h || _lsel.some(function (x) { return x.name === s; }); };
        do { name = base + ' ' + n++; } while (used(name) && n < 99);
        _lsel.push({ lat: lat, lon: lon, coord: coord, zone: zone, name: name, err: '' });
        _lmsg = '';
    }
    function _locSync() {
        if (_lsrc) { _lsrc.clear(); _lsrc.addFeatures(_lsel.map(function (s, i) { var f = new ol.Feature({ geometry: new ol.geom.Point(s.coord) }); f.set('i', i); return f; })); }
        _tbarDraw();
    }
    /** 지도 아래의 줄 — 고른 곳(해점은 이름을 고치는 칸 + ✕), [취소] · [N곳 추가하기] */
    function _tbarDraw(msg) {
        var bar = _root.querySelector('[data-tbar]'); if (!bar) return;
        if (!_mode) { bar.hidden = true; return; }
        var rows = '', txt, n;
        if (_mode === 'tide') {
            var ids = Object.keys(_tsel), names = ids.map(function (id) { return _tsel[id].name; });
            n = ids.length;
            txt = msg ? _esc(msg) : n ? '<b>' + n + '곳</b> 고름 · ' + _esc(names.join(', ')) : '지도에서 조석 지점을 클릭하세요';
        } else {
            n = _lsel.length;
            rows = n ? '<div class="rows">' + _lsel.map(function (s, i) {
                return '<div class="row"><span class="no">' + (i + 1) + '</span><input type="text" data-lname="' + i + '" maxlength="20" value="' + _esc(s.name) + '" aria-label="' + (i + 1) + '번 해점의 이름" autocomplete="off">' +
                    '<button type="button" data-lrm="' + i + '" title="이 점 취소" aria-label="' + (i + 1) + '번 점 취소"><i class="fa-solid fa-xmark"></i></button>' + (s.err ? '<small class="e">' + _esc(s.err) + '</small>' : '') + '</div>';
            }).join('') + '</div>' : '';
            txt = _lmsg ? '<span class="w">' + _esc(_lmsg) + '</span>' : n ? '<b>' + n + '곳</b> 찍음 · 이름은 고칠 수 있습니다' : '지도에서 추가할 바다를 클릭하세요';
        }
        bar.innerHTML = rows + '<div class="f"><span class="t">' + txt + '</span><button type="button" class="pcx-btn" data-modecancel title="그만두기 (Esc)">취소</button>' +
            '<button type="button" class="pch-pickadd" ' + (_mode === 'tide' ? 'data-tideadd' : 'data-locadd') + (n ? '' : ' disabled') + '><i class="fa-regular fa-star"></i>' + (n ? n + '곳 ' : '') + '추가하기</button></div>';
        bar.hidden = false;
    }
    /** [추가하기](조석) — 고른 조석 지점을 앱의 조석 지점 즐겨찾기에 넣는다. 저장은 앱의 함수가 한다(해양지도에서 조석 지점의 ☆를 누른 것과 같다) */
    function _tideAdd() {
        var T = window.TidePoints, ids = Object.keys(_tsel);
        if (!ids.length) return;
        if (!T || typeof T.toggleFav !== 'function' || typeof T.isFav !== 'function') { _tbarDraw('지금은 추가할 수 없습니다'); return; }
        ids.forEach(function (id) { id = +id; try { if (!T.isFav(id)) T.toggleFav(id); } catch (e) { /* 한 곳이 안 돼도 나머지는 넣는다 */ } });
        _modeSet('');
        _render();                                                                              // 새 카드와 ★가 바로 보이게
    }
    /** [추가하기](해점) — 찍은 곳을 차례로 앱의 지도 즐겨찾기에 넣는다. 안 들어간 곳은 까닭을 적어 남겨 둔다 */
    function _locAdd() {
        var fav = window.oceanFav, total = _lsel.length;
        if (!total) return;
        if (!fav || typeof fav.locationAdd !== 'function') { _lmsg = '지금은 추가할 수 없습니다(해양지도 화면을 한 번 연 뒤 다시 해 주세요)'; _tbarDraw(); return; }
        var left = [], t0 = Date.now();
        _lsel.forEach(function (s, i) {
            var name = String(s.name || '').trim(), res;
            if (!name) { s.err = '이름을 적어 주세요'; left.push(s); return; }
            try { res = fav.locationAdd({ id: 'loc_' + (t0 + i), name: name, lat: s.lat, lon: s.lon, addedAt: t0 + i }, { allowNear: true }); } catch (e) { res = null; }
            if (res && res.ok) return;
            s.err = res && res.reason === 'full' ? '관심 지점이 가득 찼습니다(최대 6곳)' : res && res.reason === 'near_exists' ? '이미 근처(500m 안)에 관심 지점이 있습니다' : res && res.reason === 'name_exists' ? '같은 이름이 이미 있습니다' : '추가하지 못했습니다';
            left.push(s);
        });
        var added = total - left.length;
        if (!left.length) _modeSet(''); else { _lsel = left; _lmsg = added ? added + '곳을 추가했습니다. 남은 곳을 고쳐 주세요' : ''; _locSync(); }
        if (added) { _D().locTideReset(); _render(); }
    }

    // ── 지도 왼쪽 테두리를 끌어 지도 폭 바꾸기(기록 37) ─────────────────────────────

    /** 지도 칸의 폭을 정한다(px). 지도는 320px, 가운데 칸은 520px 아래로 줄지 않는다 */
    function _mapW(w) {
        var total = _root.clientWidth; if (!total) return;
        w = Math.round(Math.max(MAPW_MIN, Math.min(w, total - MAIN_MIN)));
        _mapWNow = w;
        if (_folded) return;                                                                    // 접어 둔 동안에는 폭만 기억해 둔다(펼 때 쓴다)
        _root.style.gridTemplateColumns = 'minmax(0, 1fr) ' + w + 'px';
        if (_map) _map.updateSize();
    }
    /** 지도를 접거나 편다(기록 50) — 접으면 오른쪽에 FOLD_W 폭의 띠(펴기 단추)만 남고 가운데 칸이 넓어진다.
     *  접혀 있는 동안에도 지도 칸(.pch-mapwrap)은 펼친 폭을 그대로 갖고 띠 뒤에 가려져 있다 — 지도 크기가 0 이 되지 않고, 펼 때 지도가 옆에서 밀려 나오듯 보인다.
     *  기억(_order.mapFold)은 단추를 누른 곳(_onClick)에서만 바꾼다 — 추가하기 · 시정 칸으로 저절로 펴진 것은 기억하지 않는다
     *  @param {boolean} on true = 접기 @param {boolean} [quick] true = 움직임 없이 바로(화면을 열 때) */
    function _foldSet(on, quick) {
        on = !!on;
        if (!_built || on === _folded) return;
        var side = _root.querySelector('.pch-side'), wrap = _root.querySelector('[data-mapwrap]'), btn = _root.querySelector('[data-fold]');
        var openCols = _mapWNow ? 'minmax(0, 1fr) ' + _mapWNow + 'px' : '', foldCols = 'minmax(0, 1fr) ' + FOLD_W + 'px';
        var anim = !quick && _on && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        clearTimeout(_foldT); _root.classList.remove('pch-anim');
        var w;
        if (on) {
            w = side.offsetWidth;                                                               // 지금 지도 폭 — 접혀 있는 동안 지도 칸이 이 폭을 지킨다
            if (_vis) _visHide(true);
        } else {
            _root.style.gridTemplateColumns = openCols; w = side.offsetWidth;                   // 펼친 뒤의 폭을 먼저 잰다(접어 둔 사이 창 크기가 바뀌었을 수 있다)
            _root.style.gridTemplateColumns = foldCols; void side.offsetWidth;
        }
        _folded = on;
        wrap.style.width = w + 'px';
        if (!on && _map) _map.updateSize();                                                     // 밀려 나오기 전에 지도를 펼친 크기로 맞춰 둔다
        if (anim) _root.classList.add('pch-anim');
        _root.classList.toggle('pch-folded', on);
        _root.style.gridTemplateColumns = on ? foldCols : (anim ? 'minmax(0, 1fr) ' + w + 'px' : openCols);
        btn.setAttribute('aria-expanded', String(!on));
        btn.setAttribute('aria-label', on ? '지도 펴기' : '지도 접기'); btn.title = on ? '지도 펴기' : '지도 접기';
        btn.firstChild.className = 'fa-solid fa-chevron-' + (on ? 'left' : 'right');
        var done = function () {
            _root.classList.remove('pch-anim');
            if (!_folded) { _root.style.gridTemplateColumns = openCols; wrap.style.width = ''; if (_map) _map.updateSize(); }
            if (_on && _cols() !== _colsAt) _render();                                          // 한 줄에 들어가는 카드 수가 달라졌으면 다시 그린다
        };
        if (anim) _foldT = setTimeout(done, 270); else done();
    }
    function _mapWDone() {
        _order.mapW = _mapWNow || null; _orderSave();
        if (_map) _map.updateSize();
        if (_cols() !== _colsAt) _render();                                                     // 한 줄에 들어가는 해역 카드 수가 달라졌으면 다시 그린다
    }
    function _splitInit() {
        var sp = _root.querySelector('[data-split]'); if (!sp) return;
        sp.addEventListener('pointerdown', function (e) {
            if (e.button !== 0) return;
            e.preventDefault(); _spl = { id: e.pointerId };
            try { sp.setPointerCapture(e.pointerId); } catch (x) { /* 붙잡지 못해도 손잡이 위에서는 움직임을 듣는다 */ }
            document.body.classList.add('pch-resizing');
        });
        sp.addEventListener('pointermove', function (e) { if (_spl && e.pointerId === _spl.id) _mapW(_root.getBoundingClientRect().right - e.clientX); });
        var end = function (e) {
            if (!_spl) return;
            _spl = null; try { sp.releasePointerCapture(e.pointerId); } catch (x) { /* */ }
            document.body.classList.remove('pch-resizing');
            _mapWDone();
        };
        sp.addEventListener('pointerup', end); sp.addEventListener('pointercancel', end);
        sp.addEventListener('dblclick', function () { _mapWNow = 0; _root.style.gridTemplateColumns = ''; _mapWDone(); });   // 두 번 누르면 원래 폭
        sp.addEventListener('keydown', function (e) {
            var d = e.key === 'ArrowLeft' ? 24 : e.key === 'ArrowRight' ? -24 : 0; if (!d) return;
            e.preventDefault(); e.stopPropagation();
            _mapW((_mapWNow || _root.querySelector('.pch-side').offsetWidth) + d); _mapWDone();
        });
    }

    // ── 1분마다 특보 · 부이를 다시 받는다(기록 24 · 33) ───────────────────────────

    function _pullDue() {
        var A = _A(), lu = A && A.lastUpdated ? +new Date(A.lastUpdated) : 0;
        return Date.now() - Math.max(_lastPull, lu || 0) >= PULL_MS;                            // 앱이 방금(5분 주기 · 창 복귀) 받았으면 그때부터 다시 1분
    }
    function _pull() {
        var A = _A();
        if (_pulling || !_on || document.hidden || (_drag && _drag.on) || !A || A.isLoading) return;
        if (typeof refreshAlertData !== 'function') return;
        _pulling = true; _lastPull = Date.now();
        var before = A.lastUpdated ? +new Date(A.lastUpdated) : 0;
        var ja = Promise.resolve().then(function () { return refreshAlertData(); }).catch(function () { });
        var jb = typeof fetchBuoyData === 'function' ? Promise.resolve().then(function () { return fetchBuoyData(); }).catch(function () { return null; }) : Promise.resolve(null);
        Promise.all([ja, jb]).then(function (r) {
            _pulling = false;
            var okA = (A.lastUpdated ? +new Date(A.lastUpdated) : 0) !== before;                // refreshAlertData 는 실패해도 오류를 던지지 않는다 — 시각이 바뀌었는지로 안다
            var bd = r[1], okB = !!(bd && typeof bd === 'object' && Object.keys(bd).length);    // fetchBuoyData 는 못 받으면 빈 객체를 준다 — 비어 있으면 넣지 않는다(화면의 값이 지워지지 않게)
            if (okB) { A.buoyData = bd; try { if (typeof updateBuoyButtonColors === 'function') updateBuoyButtonColors(); } catch (e) { /* 휴대폰 화면의 단추 색 — 없어도 된다 */ } }
            _pullFail = !(okA && okB);
            if (_on) _render();
        });
    }

    // ── 켜고 끄기 ─────────────────────────────────────────────────────────

    function show() {
        if (!document.body.classList.contains('pc-mode') || !_P() || !_D()) return;
        if (!_built) _build();
        if (!_order) _orderLoad();                                                              // 화면을 열 때 한 번 읽는다
        document.body.classList.add('pcx-home-on');
        if (_order.mapW) _mapW(_order.mapW);                                                    // 끌어서 바꿔 둔 지도 폭
        if (_order.mapFold && !_folded) _foldSet(true, true);                                   // 접어 둔 채로 닫았으면 접힌 채로 연다(기록 50)
        _on = true; _tabAtShow = document.body.getAttribute('data-active-tab') || '';
        document.body.classList.add('pcx-home-on');
        _vals = {}; _flash = {};                                                                // 처음 열 때는 빛나지 않는다
        if (!_waitT) _waitT = setTimeout(function () { _waitOver = true; if (_on) _render(); }, 20000);   // 20초가 지나도 안 오는 자료는 스켈레톤을 그만둔다(기록 57)
        _D().locTideReset();
        if (window.PcHomeTy) window.PcHomeTy.start(function () { if (_on) _render(); });         // 태풍 자료가 오거나 바뀌면 다시 그린다(기록 48)
        _render();
        setTimeout(function () { if (_map) { _map.updateSize(); _fitted = false; _render(); } }, 40);
        var P = _P();
        if (!P.isReady()) P.ready().then(function (ok) { if (ok && _on) _render(); });
        _D().tideFavs().then(function (list) { if (_on && list.length) _render(); });           // 즐겨찾기한 조석 지점(지점 목록을 받아야 알 수 있다)
        if (window.PcShell) window.PcShell.sync();
    }
    function hide() {
        if (!_on) return;
        _on = false; _seq++;
        if (_drag) _dragUp(null, true);
        _openBuoy = null; _hovPt = ''; _hovStar = ''; _visWant = ''; clearTimeout(_visTimer);
        if (_vis) { _vis.view = null; _visHide(); }
        if (_mode) _modeSet('');
        _edit = ''; _del = {};
        document.body.classList.remove('pcx-home-on');
        if (window.PcShell) window.PcShell.sync();
    }
    document.addEventListener('DOMContentLoaded', function () {
        new MutationObserver(function () {
            if (!_on) return;
            if (!document.body.classList.contains('pc-mode') || (document.body.getAttribute('data-active-tab') || '') !== _tabAtShow) hide();
        }).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-active-tab'] });
        if (window.ZoneAvg && typeof window.ZoneAvg.onReady === 'function') window.ZoneAvg.onReady(function () { if (_on) _render(); });
    });
    window.addEventListener('seagnal:alerts-changed', function () { if (_on) _render(); });
    window.addEventListener('resize', function () { if (_on && _map) setTimeout(function () { if (_order && _order.mapW) _mapW(_order.mapW); if (!_folded) _map.updateSize(); if (_on && _cols() !== _colsAt) _render(); }, 50); });
    // 관심 해역 · 관심 지점 · 특보가 바뀌었는지 4초마다 가볍게 견줘 보고(문자열 하나), 바뀌었을 때만 다시 그린다. 시계 · 「지금」 선 · 물때의 남은 시간은 1분마다.
    //   1분이 지났으면 특보 · 부이를 다시 받는다(창이 가려져 있거나 다른 화면에 가 있는 동안에는 쉰다)
    var _lastMin = -1;
    setInterval(function () {
        if (!_on || !_built) return;
        if (_renderPending && !(_drag && _drag.on)) { _renderPending = false; _render(); return; }
        var m = new Date().getMinutes(), ae = document.activeElement;
        var typing = !!(ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName));                    // 이름을 적는 중에는 화면을 건드리지 않는다
        if (_signature() !== _sig) { _fitted = false; _lastMin = m; _render(); }
        else if (m !== _lastMin && !typing && !document.hidden) { _lastMin = m; _render(); }
        if (!document.hidden && _pullDue()) _pull();
    }, 4000);

    window.PcHome = { show: show, hide: hide, isOn: function () { return _on; },
        _debug: function () { return { zones: _zsrc && _zsrc.getFeatures().length, pts: _psrc && _psrc.getFeatures().length, size: _map && _map.getSize(), order: _order, pull: { last: _lastPull, fail: _pullFail }, vis: _vis && _vis.key, openBuoy: _openBuoy,
            // 확인용(기록 70) — 지도, 그리고 화면 안에 있는 연안바다/평수구역의 이름 · 종류 · 특보 수 · 화면 좌표(안쪽 한 점)
            map: _map, world: _world, subs: !_map || !_ssrc ? [] : (function () { var ext = _map.getView().calculateExtent(_map.getSize()); return _ssrc.getFeatures().filter(function (f) { return ol.extent.intersects(ext, f.getGeometry().getExtent()); }).map(function (f) {
                var g = f.getGeometry(), p = g.getInteriorPoint ? g.getInteriorPoint().getCoordinates() : g.getInteriorPoints ? g.getInteriorPoints().getFirstCoordinate() : ol.extent.getCenter(g.getExtent());
                var i = _subInfo(_subFull(f)); return { full: i.full, parent: i.parent, label: i.label, kind: i.kind, alerts: _subAlerts(i.full).length, px: _map.getPixelFromCoordinate(p) }; }); })() }; } };
})();
