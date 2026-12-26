/**
 * ============================================================================
 * 파일명: client/js/onboarding/tutorial_steps.js
 * 역할  : 첫 실행 튜토리얼의 뒷부분 — 「조석 즐겨찾기」 · 「해양기상정보」(특보구역·파고·기상부이·바다 누르기·
 *         위치 즐겨찾기) · 마침 · 「관리자와 대화」 안내. 사진이 아니라 실제 앱 화면에서, 사용자가 진짜
 *         단추를 직접 누르며 따라 한다. 특보와 정보 창의 값만 「예시」다(실제 특보가 없는 날에도 보여 주려고).
 * ----------------------------------------------------------------------------
 * [사용자 확정 2026-12-11 — 원문] (전체는 tutorial.design.md §1.4·§1.5·§1.7)
 *  「이 화면 이전에 해양종합정보 쪽을 강조해서 해양종합정보 탭으로 옮겨왔다. 이후 화면에서 전체메뉴를 눌러봐라는식으로」
 *  「즐겨찾기 설정할 때 여러 곳을 선택하는 방법도 알려줘야 … 즐겨찾기만 보기 켰을 때와 껐을 때 비교」
 *  「예시 특보를 보여주자.」「해제시각도 함께」「등고선에 대한 설명도」
 *  「해양종합정보 전체 메뉴에서 기상부이 설명도 함께 하면 좋겠어.」
 *  「꼭 실시간 정보가 아니어도 되니 로딩이 없도록 해줘 조석부분이나 기타 등등부분 말이야.」
 *  「즐겨찾기해놓은 지점은 조석 정보 로딩없이 바로표출되는것도 그렇고 화면이 바로 그 지점 중심으로 시작되는 것도」
 *  「대표적인 기능 위주로 이렇게 맞추었다고 표현해주고 이 다음 화면에서 1:1 문의하기 기능을 이용해서 개선, 요청, 문의 등 요청하면 도움을 준다는 화면」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : onboarding/tutorial_core.js(window.SeagnalTutorial.add), core/settings.js(window.switchMainTab),
 *                    ocean-map/menu/ocean_menu.js(window.OceanMenu — 전체 메뉴·스위치), ocean-map/map/ocean_map.js(window.getOceanMap),
 *                    ocean-map/layers/tide_points_layer.js(window.TidePoints — 조석 지점·즐겨찾기),
 *                    ocean-map/warnings/ocean_warn_active1·5.js(window.OceanWarnActive — 예시 특보를 잠깐 끼운다)·ocean_warn_zone.js,
 *                    ocean-map/bottom-sheet/ocean_bottom_sheet1·5.js(window.OceanSheet.demo · renderDemo — 예시 값),
 *                    ocean-map/cctv/ocean_cctv.js(window.oceanFav — 위치 즐겨찾기), engagement/report_user.js(관리자와 대화 창)
 *  - 서버 API      : 없음(앱의 원래 기능이 부르는 것만)
 *  - 마크업        : index2.html #bottom-tab-bar .tab-btn · #om-menu-btn · #om-sidebar · #ocean-bottom-sheet · #ocean-sheet-fav-btn ·
 *                    #ocean-loc-fav-name-modal · #buoy-info-modal · #header-report-btn · #report-modal
 *  - 나를 쓰는 곳  : tutorial_core.js 가 등록된 단계를 순서대로 보여 준다
 * [로드 순서] onboarding/tutorial_zone.js 다음(단계 순서가 곧 로드 순서) — 순서 변경 금지
 * ============================================================================
 */
(function () {
    'use strict';
    var T = window.SeagnalTutorial;
    if (!T) return;

    var TAB = 'ocean-map-section';
    var TIDE_ZOOM = 11.2;      // 화면 가로가 대략 40km — 축척 막대가 10km 안팎으로 보이는 축척
    var ZONE_ZOOM = 8.4;       // 특보구역 하나가 화면에 들어오는 축척
    var BUOY_ZOOM = 10.5;      // 부이가 묶이지 않고 하나씩 보이는 축척

    // ------------------------------------------------------------------
    // [공용 도구]
    // ------------------------------------------------------------------

    /** 선택자로 요소 하나. 예: $('#om-menu-btn')  [연계] ← 이 파일의 단계들 */
    function $(sel) { return document.querySelector(sel); }
    /** 해양종합정보 지도(없으면 null)  [연계] → ocean_map.js window.getOceanMap */
    function map() { return typeof window.getOceanMap === 'function' ? window.getOceanMap() : null; }
    /** 전체 메뉴가 열려 있는가  [연계] → ocean_menu.js OceanMenu.state */
    function menuOpen() { return !!(window.OceanMenu && window.OceanMenu.state().open); }
    /** 전체 메뉴의 스위치 단추. 예: sw('tide')  [연계] → ocean_menu.js 가 그린 줄 */
    function sw(id) { return $('#om-sidebar button.om-main[data-om="sw"][data-id="' + id + '"]'); }
    /** 그 스위치가 켜져 있는가. 예: swOn('zone') → true */
    function swOn(id) { var b = sw(id); return !!(b && b.getAttribute('aria-checked') === 'true'); }
    /** 정보 창(바텀시트)  */
    function sheet() { return document.getElementById('ocean-bottom-sheet'); }
    /** 정보 창이 열려 있는가 */
    function sheetOpen() { var s = sheet(); return !!(s && s.style.display !== 'none' && s.classList.contains('open')); }
    /** 정보 창을 닫는다  [연계] → ocean_bottom_sheet1.js OS.closeSheet */
    function closeSheet() { if (sheetOpen() && window.OceanSheet && window.OceanSheet.closeSheet) window.OceanSheet.closeSheet(); }

    // 튜토리얼이 시작될 때의 「조석 켜짐」·「즐겨찾기만 보기」 — 이 둘은 휴대폰에 저장되는 설정이라, 닫을 때 원래대로 돌려놓는다
    var _snap = null;
    /** 처음 한 번만 지금 상태를 적어 둔다.  [연계] ← prep · tide-tab / → snapRestore */
    function snapOnce() {
        var TP = window.TidePoints;
        if (_snap || !TP) return;
        var raw = null;
        try { raw = localStorage.getItem('seagnal_tide_favonly_v1'); } catch (e) { raw = null; }
        _snap = { tide: TP.isOn(), favOnly: raw === '1' };
    }
    /** 적어 둔 상태로 되돌린다(튜토리얼이 닫힐 때). ★ 즐겨찾기 자체는 그대로 둔다 — 사용자가 직접 담은 것이다.  [연계] ← tide-tab 의 restore */
    function snapRestore() {
        var TP = window.TidePoints, s = _snap;
        _snap = null;
        if (!s || !TP) return;
        var b = document.getElementById('ocean-tide-points-toggle-btn');
        if (TP.isOn() !== s.tide && b) b.click();
        if (TP.isFavOnly() !== (s.favOnly && TP.favCount() > 0)) TP.setFavOnly(s.favOnly);
    }

    /**
     * 조건이 참이 될 때까지 기다린다(못 되면 그냥 넘어간다 — 단계는 그대로 보여 준다).
     * 예: waitFor(function(){ return !!map(); }, 5000)
     * @param {function():boolean} cond @param {number} ms - 가장 오래 기다릴 시간. 화면 준비가 늦은 휴대폰에서 영영 멈추지 않게 둔다
     * @returns {Promise<boolean>}
     * [연계] ← 단계들의 enter
     */
    function waitFor(cond, ms) {
        return new Promise(function (res) {
            var t0 = Date.now();
            (function tick() {
                var ok = false;
                try { ok = !!cond(); } catch (e) { ok = false; }
                if (ok) return res(true);
                if (Date.now() - t0 > ms) return res(false);
                setTimeout(tick, 100);
            })();
        });
    }

    /**
     * 단계가 시작될 때 화면을 그 단계에 맞는 모양으로 맞춘다 — [이전]·[이어서]로 어느 단계에 들어와도 같게.
     * 예: prep({ menu:true }) → 해양종합정보 탭 + 전체 메뉴 열림 + 정보 창 닫힘
     * @param {{menu:boolean, keepSheet:boolean}} want
     * @returns {Promise}
     * [연계] ← 단계들의 enter / → switchMainTab · OceanMenu.open/close
     */
    function prep(want) {
        want = want || {};
        snapOnce();
        // 예시는 그것을 쓰는 단계에서만 켜 둔다 — [이전]으로 다른 단계에 가서 지도를 눌렀을 때 예시가 「예시」 표시 없이 뜨지 않게
        if (!want.alerts) demoAlertsOff();
        if (!want.demo) demoSheet(false);
        closeNameModal();
        var sec = document.getElementById(TAB);
        if (typeof window.switchMainTab === 'function' && !(sec && sec.classList.contains('active'))) window.switchMainTab(TAB);
        return waitFor(function () { return !!map() && !!window.OceanMenu; }, 6000).then(function () {
            // 기다리는 사이 튜토리얼이 닫혔으면 여기서 멈춘다(닫힌 뒤에 스위치를 누르거나 지도를 옮기지 않는다)
            if (!T.isActive()) return Promise.reject(new Error('튜토리얼이 닫혔다'));
            if (!want.keepSheet) closeSheet();
            closeBuoyModal();
            hideWarnBox();
            if (window.OceanMenu) {
                if (want.menu && !menuOpen()) window.OceanMenu.open();
                if (!want.menu && menuOpen()) window.OceanMenu.close();
            }
            if (want.menu) return waitFor(function () { return !!sw('tide'); }, 2000);
        });
    }

    /**
     * 이 단계 동안 전체 메뉴가 닫히면 앞 단계(「[전체 메뉴]를 눌러 주세요」)로 돌아간다 — 휴대폰 뒤로가기는 맨 위 창(메뉴)부터 닫는데,
     * 메뉴가 닫히면 눌러야 할 스위치가 사라져 화면 전체가 어두운 채 멈춘다. (다시 여는 쪽은 뒤로가기를 가두므로 쓰지 않는다)
     * [연계] ← 스위치 단계들(메뉴 안의 줄을 누르게 하는 단계) / 단계가 끝나면 스스로 멈춘다(ctx.onLeave)
     */
    function watchMenu(ctx) {
        var t = setInterval(function () { if (window.OceanMenu && !menuOpen()) { clearInterval(t); ctx.prev(); } }, 300);
        ctx.onLeave(function () { clearInterval(t); });
    }

    /** 메뉴 안에서 그 줄이 보이게 스크롤한다. 예: reveal(sw('buoy'))  [연계] ← 스위치 단계들 */
    function reveal(el) { if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); }

    /** 지도를 그 자리·축척으로 옮긴다. 예: flyTo([128.4, 34.8], 11)  @param {number[]} lonlat @param {number} zoom */
    function flyTo(lonlat, zoom) {
        var m = map();
        if (!m || !lonlat) return;
        m.getView().animate({ center: ol.proj.fromLonLat(lonlat), zoom: zoom, duration: 500 });
    }

    /** 사용자가 처음에 고른 곳(검색·내 위치). 없으면 지금 지도 가운데.  @returns {number[]} [경도, 위도] */
    function homeLonLat(ctx) {
        var p = ctx.data.place || ctx.recall('place');
        if (p && isFinite(p.lat) && isFinite(p.lon)) return [p.lon, p.lat];
        var m = map();
        return m ? ol.proj.toLonLat(m.getView().getCenter()) : [128.4, 34.8];
    }

    /**
     * 지도 위 한 점(경도·위도) 둘레의 화면 사각형. 예: aroundPoint([128.4,34.8], 30) → {x,y,w,h}
     * @param {number[]} lonlat @param {number} half - 반쪽 크기(px)
     * @returns {{x:number,y:number,w:number,h:number}|null}
     * [연계] ← 지도 위 대상을 강조하는 단계들의 target
     */
    function aroundPoint(lonlat, half) {
        var m = map();
        if (!m || !lonlat) return null;
        var px = m.getPixelFromCoordinate(ol.proj.fromLonLat(lonlat));
        var r = m.getTargetElement().getBoundingClientRect();
        if (!px) return null;
        return { x: r.left + px[0] - half, y: r.top + px[1] - half, w: half * 2, h: half * 2 };
    }

    /**
     * 지도에 그려진 ★ 이름표(말풍선 그림)의 화면 사각형. 예: favLabelRect(1070) → {x,y,w,h}
     * 이름표는 지점 「위」에 그려지고 이름 길이·글자 크기 설정에 따라 크기가 달라, 지점 둘레 사각형으로는 어긋난다
     * (사용자 2026-12-12 「사각 영역이 선택한 부분과 일치하지 않음」) — 그려진 그림의 크기·기준점을 그대로 읽는다.
     * @param {number} id - 조석 지점 번호
     * @returns {{x:number,y:number,w:number,h:number}|null} 못 찾으면 null(묶여 있거나 아직 안 그려짐)
     * [연계] ← tide-onmap / → layers/tide_points_layer.js 의 즐겨찾기 층(bKind 'fav' · tidePoint)
     */
    function favLabelRect(id) {
        var m = map(), out = null;
        if (!m) return null;
        m.getLayers().forEach(function (l) {
            var src = l.getSource && l.getSource();
            if (out || !src || !src.getFeatures || !l.getVisible() || !l.getStyleFunction) return;
            src.getFeatures().forEach(function (f) {
                var tp = f.get('tidePoint');
                if (out || f.get('bKind') !== 'fav' || !tp || tp.id !== id) return;
                var st = l.getStyleFunction()(f, m.getView().getResolution());
                var img = (Array.isArray(st) ? st[0] : st) && (Array.isArray(st) ? st[0] : st).getImage();
                var size = img && img.getSize(), an = img && img.getAnchor(), sc = img && img.getScale();
                var px = m.getPixelFromCoordinate(f.getGeometry().getCoordinates());
                if (!size || !an || !px) return;
                sc = Array.isArray(sc) ? sc[0] : (sc || 1);
                var r = m.getTargetElement().getBoundingClientRect();
                out = { x: r.left + px[0] - an[0] * sc - 4, y: r.top + px[1] - an[1] * sc - 4, w: size[0] * sc + 8, h: size[1] * sc + 8 };
            });
        });
        return out;
    }

    /** 스위치 줄 단계 하나를 만든다(메뉴를 열고 그 스위치가 꺼진 상태에서 사용자가 켜게 한다).
     *  예: switchStep({ id:'wx-buoy', sw:'buoy', group:'wx', title:'…', body:'…' })  [연계] ← 아래 단계 표 */
    function switchStep(o) {
        return {
            // 「눌렀다」가 아니라 「켜졌다」를 보고 넘어간다 — 점검으로 막힌 스위치는 눌러도 안 켜진다
            id: o.id, group: o.group, title: o.title, body: o.body, hint: '직접 눌러 보세요', delay: 600,
            until: function () { return swOn(o.sw); },
            enter: function (ctx) {
                if (typeof o.before === 'function') o.before(ctx);
                return prep({ menu: true, alerts: o.alerts }).then(function () {
                    // 이미 켜져 있으면 꺼 둔다 — 사용자가 「켜는」 동작을 하게(끈 채로 두지 않는다: 곧 다시 켠다)
                    if (swOn(o.sw) && window.OceanMenu) window.OceanMenu.toggle(o.sw);
                    reveal(sw(o.sw));
                    watchMenu(ctx);
                });
            },
            target: function () { return sw(o.sw); }
        };
    }

    /** [전체 메뉴] 단추를 누르게 하는 단계.  예: menuStep({ id:'tide-menu', group:'tide', title:'…' })  [연계] ← 아래 단계 표 */
    function menuStep(o) {
        return {
            id: o.id, group: o.group, title: o.title, body: o.body, hint: '직접 눌러 보세요', advance: 'click', pad: 6, noResume: o.noResume,
            enter: function (ctx) { if (typeof o.before === 'function') o.before(ctx); return prep({ menu: false, alerts: o.alerts }); },
            target: function () { return $('#om-menu-btn'); }
        };
    }

    // ------------------------------------------------------------------
    // [조석 즐겨찾기] 여러 곳 고르기 — 말풍선을 누르면 정보 창 대신 ★가 켜지고 꺼진다
    // ------------------------------------------------------------------

    var _origTideClick = null;     // 끼워 넣기 전의 TidePoints.tryHandleMapClick

    /**
     * 「여러 곳 고르기」를 켠다 — 지도에서 조석 지점을 누르면 정보 창을 열지 않고 바로 즐겨찾기를 켜고 끈다.
     * 앱 코드를 바꾸지 않고, 지도 클릭이 부르는 TidePoints.tryHandleMapClick 을 잠깐 감싼다(끝나면 multiOff 로 되돌린다).
     * [연계] ← tide-multi 단계 / → ocean_map.js handleMapClick 이 window.TidePoints.tryHandleMapClick 을 부른다
     */
    function multiOn(ctx) {
        var TP = window.TidePoints;
        if (!TP || _origTideClick) return;
        _origTideClick = TP.tryHandleMapClick;
        TP.tryHandleMapClick = function (m, evt) {
            var f = m.forEachFeatureAtPixel(evt.pixel, function (ft) { return ft.get('tidePoint') ? ft : undefined; }, { hitTolerance: 6 });
            if (f) { TP.toggleFav(f.get('tidePoint').id); ctx.redraw(); return true; }
            return _origTideClick.call(TP, m, evt);     // 묶음·구역은 평소처럼 확대
        };
    }
    /** 「여러 곳 고르기」를 끈다(원래 함수로 되돌린다).  [연계] ← tide-multi 의 leave · restore */
    function multiOff() {
        if (_origTideClick && window.TidePoints) window.TidePoints.tryHandleMapClick = _origTideClick;
        _origTideClick = null;
    }

    /** 조석 이름표를 끈다 — 해양기상정보 묶음에서는 구역·부이·바다를 눌러야 하는데, 이름표가 위에 있으면 그것이 먼저 눌린다.
     *  [연계] ← wx-menu·wx-zone·wx-zone-map / → 숨은 단추 #ocean-tide-points-toggle-btn(ocean_menu.js 가 누르는 것과 같은 단추) */
    function tideOff() {
        snapOnce();   // 「이어서」로 이 묶음에 바로 들어오면 prep 보다 먼저 불린다 — 끄기 전에 적어 둔다
        var b = document.getElementById('ocean-tide-points-toggle-btn');
        if (window.TidePoints && window.TidePoints.isOn() && b) b.click();
    }

    /** 즐겨찾기한 조석 지점들. 예: [{id:511,name:'가사도',lat:…,lon:…}]  @returns {Promise<Array>}  [연계] → TidePoints.loadIndex·isFav */
    function favPoints() {
        var TP = window.TidePoints;
        if (!TP) return Promise.resolve([]);
        return TP.loadIndex().then(function (pts) { return (pts || []).filter(function (p) { return TP.isFav(p.id); }); });
    }

    // ------------------------------------------------------------------
    // [예시 특보] 실제 특보가 없는 날에도 색칠된 구역과 팝업을 보여 주려고, 지도 색칠 모듈이 읽는 목록만 잠깐 바꾼다
    // ------------------------------------------------------------------

    var _origGetAlerts = null;     // 끼워 넣기 전의 OceanWarnActive._getAlerts
    var _demoZone = '';            // 예시 특보를 붙인 구역 이름
    var _demoLonLat = null;        // 그 구역 안의 한 점(지도를 옮기고 강조할 자리)

    /** 시각 → 앱 특보 시각 글. 예: stamp(new Date(2026,11,11,16)) → '2026년 12월 11일 16시 00분'  [연계] ← demoAlerts */
    function stamp(d) { return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + d.getHours() + '시 00분'; }

    /**
     * 예시 특보를 붙일 구역을 정한다 — 사용자가 고른 곳에서 가장 가까운 특보구역(지도에 그려진 큰 구역).
     * 구역 경계가 아직 지도에 안 올라왔으면 빈 글('')을 돌려준다(특보구역 스위치를 켠 뒤 다시 부른다).
     * @returns {string} 구역 이름
     * [연계] → ocean_warn_zone.js OceanWarnZone.getMainLayer·getMainZoneName
     */
    function pickDemoZone(ctx) {
        if (_demoZone) return _demoZone;
        var Z = window.OceanWarnZone, layer = Z && Z.getMainLayer && Z.getMainLayer(), src = layer && layer.getSource && layer.getSource();
        if (!src || !src.getFeatures().length) return '';
        var c = ol.proj.fromLonLat(homeLonLat(ctx));
        var f = src.getClosestFeatureToCoordinate(c);
        var name = f && Z.getMainZoneName(f);
        if (!name) return '';
        // 누르게 할 자리 = 그 구역에서 가장 큰 조각의 안쪽 점(사용자가 고른 곳은 육지이거나 다른 표식과 겹칠 수 있다)
        //   연안 작은 구역 자리는 큰 구역 면에서 구멍으로 뚫려 있다(_holedGeometry) — 구멍 뚫린 면을 기준으로 잡아야 색칠된 곳이 눌린다
        var g = f.getGeometry(), holed = f.get('_holedGeometry'), inner = null;
        try { if (holed) g = new ol.format.GeoJSON().readGeometry(holed, { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }); } catch (e0) { g = f.getGeometry(); }
        try {
            var polys = g.getPolygons ? g.getPolygons() : [g], big = polys[0];
            polys.forEach(function (p) { if (p.getArea() > big.getArea()) big = p; });
            inner = big.getInteriorPoint().getCoordinates();
        } catch (e) { inner = null; }
        if (!inner) inner = ol.extent.getCenter(g.getExtent());
        _demoZone = name;
        _demoLonLat = ol.proj.toLonLat(inner.slice(0, 2));
        return name;
    }

    /**
     * 예시 특보를 켠다 — 지도 색칠 모듈(OceanWarnActive)이 읽는 특보 목록을 「그 구역 풍랑주의보 1건」으로 잠깐 바꾼다.
     * 첫 화면의 특보 카드·푸시는 이 목록을 쓰지 않으므로 그대로다. 끝나면 demoAlertsOff 로 반드시 되돌린다.
     * [연계] ← wx-menu·wx-zone 단계 / → ocean_warn_active1.js ns._getAlerts · 5.js ns.refresh · ocean_warn_gale.js setMuted(실제 육지 특보 숨김)
     */
    function demoAlertsOn(ctx) {
        var A = window.OceanWarnActive;
        if (!A || typeof A._getAlerts !== 'function') return;
        if (!_origGetAlerts) {
            _origGetAlerts = A._getAlerts;
            A._getAlerts = function () {
                var z = pickDemoZone(ctx);
                if (!z) return [];
                var now = new Date(), fc = new Date(now.getTime() - 3 * 3600000), ef = new Date(now.getTime() - 3600000), cc = new Date(now.getTime() + 18 * 3600000);
                return [{ zoneName: z, warnType: '풍랑', level: '주의보', isPreliminary: false, tmFc: stamp(fc), tmEf: stamp(ef), tmCc: stamp(cc) }];
            };
        }
        if (typeof A.refresh === 'function') A.refresh();
        // 예시를 보여주는 동안 실제 육지 강풍·태풍 특보는 숨긴다 — 「연습용 예시」라고 적힌 화면에 진짜 특보가 섞이지 않게(ocean_warn_gale.js setMuted).
        //   예시 특보를 먼저 넣고(위 refresh) 숨긴다 — 거꾸로면 육지 특보만 있던 날 「칠할 것이 없다」로 보고 색칠 모드가 꺼진다(5.js onGaleChanged)
        if (window.OceanWarnGale && typeof window.OceanWarnGale.setMuted === 'function') window.OceanWarnGale.setMuted(true);
    }
    /** 예시 특보를 끄고 실제 특보 목록으로 되돌린다(색칠도 실제 것으로 다시 그린다).  [연계] ← wx-wav 이후 · restore */
    function demoAlertsOff() {
        var A = window.OceanWarnActive;
        if (!_origGetAlerts || !A) return;
        if (window.OceanWarnGale && typeof window.OceanWarnGale.setMuted === 'function') window.OceanWarnGale.setMuted(false);   // 실제 육지 특보를 다시 보인다
        A._getAlerts = _origGetAlerts;
        _origGetAlerts = null; _demoZone = ''; _demoLonLat = null;
        try { window.dispatchEvent(new CustomEvent('seagnal:alerts-changed')); } catch (e) { if (typeof A.refresh === 'function') A.refresh(); }
    }
    /** 떠 있는 특보 팝업  */
    function warnBox() { return $('.warn-active-box'); }
    /** 특보 팝업을 닫는다  [연계] → ocean_warn_active5.js ns._hideBox */
    function hideWarnBox() { var A = window.OceanWarnActive; if (warnBox() && A && typeof A._hideBox === 'function') A._hideBox(); }

    // ------------------------------------------------------------------
    // [기상부이]
    // ------------------------------------------------------------------

    var _buoyLonLat = null;        // 누르게 할 부이의 자리

    /** 지도에 올라온 기상부이 가운데 그 자리에서 가장 가까운 것. 없으면 null
     *  @param {number[]} lonlat @returns {number[]|null} [경도, 위도]  [연계] → ocean_buoy.js 가 그린 표식(markerType 'buoy') */
    function nearestBuoy(lonlat) {
        var m = map(), best = null, bd = Infinity;
        if (!m) return null;
        m.getLayers().forEach(function (l) {
            var src = l.getSource && l.getSource();
            if (!src || !src.getFeatures) return;
            src.getFeatures().forEach(function (f) {
                var list = f.get('features') || [f];          // 묶음이면 그 안의 것들
                list.forEach(function (b) {
                    if (b.get('markerType') !== 'buoy') return;
                    var lo = +b.get('buoyLon'), la = +b.get('buoyLat');
                    if (!isFinite(lo) || !isFinite(la)) return;
                    var d = (lo - lonlat[0]) * (lo - lonlat[0]) + (la - lonlat[1]) * (la - lonlat[1]);
                    if (d < bd) { bd = d; best = [lo, la]; }
                });
            });
        });
        return best;
    }
    /** 부이 관측값 창  */
    function buoyModal() { return document.getElementById('buoy-info-modal'); }
    /** 부이 관측값 창을 닫는다(창 뒤 어두운 판을 누른 것과 같게).  [연계] → seaZones.js showBuoyModal 이 만든 창 */
    function closeBuoyModal() {
        var bd = document.getElementById('buoy-modal-backdrop'), md = buoyModal();
        if (bd) bd.click();
        if (buoyModal() && md) md.remove();
        var bd2 = document.getElementById('buoy-modal-backdrop');
        if (bd2) bd2.remove();
    }

    // ------------------------------------------------------------------
    // [정보 창 예시 값] 「어떤 정보가 나오는지」만 보여 준다 — 서버에 묻지 않아 로딩이 없다
    // ------------------------------------------------------------------

    var DEMO = {
        depth: 42.0, temp: 14.2, curSpeed: 35, curDir: 225, windSpeed: 7.0, windDir: 315, wave: 1.2, vsby: 15, pressure: 1018,
        sky: '구름 조금', rain: '강수 없음', sno: '적설 예보 없음', tmp: '9°C',
        tide: { highTide1: { time: '03:12', height: 268 }, lowTide1: { time: '09:27', height: 41 }, highTide2: { time: '15:36', height: 251 }, lowTide2: { time: '21:44', height: 58 } }
    };
    /** 예시 값 보기를 켠다/끈다.  [연계] → ocean_bottom_sheet5.js OS.loadAllForDate 가 OS.demo 를 보면 OS.renderDemo 로 간다 */
    function demoSheet(on) { if (window.OceanSheet) window.OceanSheet.demo = on ? DEMO : null; }

    /** 정보 창 안의 그 칸이 보이게 창을 넘긴다. 예: sheetTo('ocean-card-wave')  @returns {Element|null} */
    function sheetTo(id) {
        var el = document.getElementById(id);
        if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
        return el;
    }
    /** 정보 창 넘겨 보기 단계 하나.  예: sheetStep({ id:'wx-sheet-3', card:'ocean-card-astro', more:['ocean-card-moon'], title:'…' })  [연계] ← 아래 단계 표 */
    function sheetStep(o) {
        return {
            id: o.id, group: 'wx', title: o.title, body: o.body, tag: '예시 값', hint: '예시 값입니다', dock: 'top', pad: 4, lock: true,
            enter: function (ctx) {
                if (!sheetOpen()) { ctx.goto('wx-sea'); return Promise.reject(new Error('정보 창이 닫혀 있어 다시 누르기부터')); }
                sheetTo(o.card);
            },
            target: function () {
                // 그 칸들을 모두 감싸는 사각형(칸이 두 줄로 놓여 있어 처음·끝 칸만으로는 한쪽 줄이 빠진다)
                var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
                [o.card].concat(o.more || []).forEach(function (id) {
                    var el = document.getElementById(id), r = el && el.style.display !== 'none' ? el.getBoundingClientRect() : null;
                    if (!r || r.height < 2) return;
                    x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
                });
                if (x0 === Infinity) return null;
                y1 = Math.min(y1, sheet().getBoundingClientRect().bottom);       // 창 밖으로 넘친 부분은 자른다
                return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
            }
        };
    }

    /** 위치 즐겨찾기 이름 창  */
    function nameModal() { var m = document.getElementById('ocean-loc-fav-name-modal'); return m && m.style.display !== 'none' && m.offsetHeight > 0 ? m : null; }
    /** 이름 창이 떠 있으면 [취소]로 닫는다(저장하지 않는다).  [연계] ← prep · done · 닫힐 때 */
    function closeNameModal() { var c = nameModal() && document.getElementById('ocean-loc-fav-cancel'); if (c) c.click(); }
    /** 저장된 위치 즐겨찾기 수. 예: 2  [연계] → ocean_cctv.js window.oceanFav.locationGetAll */
    function locFavCount() { try { return (window.oceanFav.locationGetAll() || []).length; } catch (e) { return 0; } }

    // ------------------------------------------------------------------
    // [전체 화면 카드] 좋은 점 · 마침
    // ------------------------------------------------------------------

    /** HTML 에 넣을 글을 안전하게 바꾼다. 예: esc('<b>') → '&lt;b&gt;' */
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

    /** 아이콘 + 굵은 글 + 설명 한 줄. 예: li('fa-bolt', '기다림 없이', '…')  [연계] ← 카드 화면들 */
    function li(icon, head, text) {
        return '<div style="display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-top:1px solid rgba(255,255,255,.08)">' +
            '<i class="fa-solid ' + icon + '" style="color:#ffd54a;font-size:1.1rem;width:1.4rem;text-align:center;margin-top:.2rem"></i>' +
            '<div><div style="font-weight:700;color:#fff;font-size:.95rem;line-height:1.4">' + head + '</div>' +
            '<div style="font-size:.82rem;line-height:1.55;color:#cbd5e1">' + text + '</div></div></div>';
    }

    // ------------------------------------------------------------------
    // [단계 표] 순서 = 화면 순서. 각 단계의 뜻은 tutorial.design.md §3
    // ------------------------------------------------------------------

    T.add([
        // ───────── 2. 조석 즐겨찾기 ─────────
        {
            id: 'tide-tab', group: 'tide', title: '아래 「해양종합정보」를 눌러 주세요', hint: '직접 눌러 보세요', advance: 'click', pad: 2,
            body: '조석·파고·바람·특보를 지도에서 보는 곳입니다.',
            enter: function () { snapOnce(); demoAlertsOff(); demoSheet(false); if (menuOpen()) window.OceanMenu.close(); closeSheet(); },
            restore: snapRestore,
            target: function () { return $('#bottom-tab-bar .tab-btn[data-target="' + TAB + '"]'); }
        },
        menuStep({ id: 'tide-menu', group: 'tide', title: '「해양종합정보」로 왔어요.<br>[전체 메뉴]를 눌러 보세요', body: '지도에 무엇을 올려 볼지 여기서 고릅니다.', noResume: true }),
        switchStep({ id: 'tide-switch', sw: 'tide', group: 'tide', title: '「조석」 스위치를 켜 주세요', body: '물때와 만조·간조 시각을 볼 수 있는 지점이 지도에 나타납니다.' }),
        {
            id: 'tide-map', group: 'tide', compact: true, noDim: true, dock: 'top', tag: '조석 즐겨찾기',
            title: '자주 가는 곳의 이름표를 눌러 보세요', hint: '지도를 움직여도 됩니다',
            body: '지도를 밀거나 벌려서 찾을 수 있어요. 「○○ 등 3개소」처럼 묶인 곳은 누르면 풀립니다.',
            enter: function (ctx) {
                return prep({ menu: false }).then(function () {
                    if (window.TidePoints && !window.TidePoints.isOn() && window.OceanMenu) window.OceanMenu.toggle('tide');
                    if (window.TidePoints && window.TidePoints.isFavOnly()) window.TidePoints.setFavOnly(false);
                    flyTo(homeLonLat(ctx), TIDE_ZOOM);
                });
            },
            until: function (ctx) {
                if (!sheetOpen() || !window.OceanSheet || !window.TidePoints) return false;
                var st = window.OceanSheet.state, p = window.TidePoints.pointAt(st.lat, st.lon);
                if (!p) { closeSheet(); return false; }       // 빈 바다를 눌렀다 — 창을 닫고 계속 기다린다(이름표를 눌러야 한다)
                ctx.data.tidePt = p;
                return true;
            },
            delay: 700
        },
        {
            id: 'tide-star', group: 'tide', dock: 'top', round: true, pad: 6,
            title: function (ctx) { return ctx.data.tideAlready ? '이미 즐겨찾기한 곳이에요 ★' : '☆를 눌러 즐겨찾기해 보세요'; },
            hint: function (ctx) { return ctx.data.tideAlready ? '' : '직접 눌러 보세요'; },
            body: function (ctx) { return '「' + esc(ctx.data.tidePt ? ctx.data.tidePt.name : '') + '」의 오늘 물때·만조·간조가 나왔어요. ' + (ctx.data.tideAlready ? '별이 켜져 있습니다. [다음]을 눌러 주세요.' : '오른쪽 위 ☆를 누르면 즐겨찾기에 담깁니다.'); },
            enter: function (ctx) {
                var p = ctx.data.tidePt;
                if (!p || !sheetOpen()) { ctx.goto('tide-map'); return Promise.reject(new Error('정보 창이 닫혀 있어 지점 누르기부터')); }
                ctx.data.tideAlready = window.TidePoints.isFav(p.id);
            },
            // 「눌렀다」가 아니라 「★ 가 켜졌다」를 보고 넘어간다(연달아 두 번 눌러 다시 꺼지면 넘어가지 않는다).
            // 이미 즐겨찾기인 곳은 누르게 하지 않는다 — 누르면 꺼진다.
            until: function (ctx) { var p = ctx.data.tidePt; return !ctx.data.tideAlready && !!p && window.TidePoints.isFav(p.id); },
            delay: 700,
            lock: function (ctx) { return ctx.data.tideAlready; },
            nextLabel: function (ctx) { return ctx.data.tideAlready ? '다음' : ''; },
            target: function () { return document.getElementById('ocean-sheet-fav-btn'); }
        },
        {
            id: 'tide-onmap', group: 'tide', title: '지도에 ★ 이름표가 생겼어요', pad: 0, lock: true,
            body: '즐겨찾기한 곳은 지도를 멀리서 봐도 ★ 이름표로 따로 보입니다. 누르면 바로 그곳의 물때가 열려요.',
            enter: function (ctx) {
                var p = ctx.data.tidePt;
                // ☆ 를 연달아 두 번 눌러 다시 꺼진 경우 — 「★ 가 생겼어요」라고 말하지 않고 지점 누르기부터 다시
                if (!p || !window.TidePoints.isFav(p.id)) { ctx.goto('tide-map'); return Promise.reject(new Error('즐겨찾기가 켜지지 않아 지점 누르기부터')); }
                return prep({ menu: false }).then(function () {
                    flyTo([p.lon, p.lat], Math.max(TIDE_ZOOM, map().getView().getZoom()));
                });
            },
            target: function (ctx) { var p = ctx.data.tidePt; return p ? (favLabelRect(p.id) || aroundPoint([p.lon, p.lat], 46)) : null; }
        },
        {
            id: 'tide-multi', group: 'tide', compact: true, noDim: true, dock: 'top', tag: '여러 곳 고르기', nextLabel: '다 골랐어요',
            title: function () { return '다른 곳도 눌러서 담아 보세요 · 지금 ★ ' + (window.TidePoints ? window.TidePoints.favCount() : 0) + '곳'; },
            body: '지금은 이름표를 누르기만 하면 ★가 켜지고, 다시 누르면 꺼집니다. 더 담을 곳이 없으면 [다 골랐어요].',
            enter: function (ctx) { ctx.data.needOne = false; return prep({ menu: false }).then(function () { multiOn(ctx); }); },
            // ★ 가 하나도 없으면 다음 화면(즐겨찾기만 보기)을 보여 줄 수 없다 — 한 곳은 담게 한다
            onNext: function (ctx) {
                if (window.TidePoints && window.TidePoints.favCount() > 0) return ctx.next();
                ctx.data.needOne = true; ctx.redraw();
            },
            hint: function (ctx) { return ctx.data.needOne ? '한 곳은 담아 주세요' : ''; },
            leave: multiOff, restore: multiOff
        },
        {
            id: 'tide-fit', group: 'tide', compact: true, noDim: true, dock: 'top', tag: '조석 즐겨찾기',
            title: '고른 곳이 한 화면에 다 보이게 맞췄어요',
            body: '★ 말고도 이름표가 많아서 복잡하죠? 다음 화면에서 즐겨찾기만 남겨 봅니다.',
            enter: function () {
                return prep({ menu: false }).then(favPoints).then(function (pts) {
                    var m = map();
                    if (!m || !pts.length) return;
                    var ext = ol.extent.boundingExtent(pts.map(function (p) { return ol.proj.fromLonLat([p.lon, p.lat]); }));
                    m.getView().fit(ext, { padding: [150, 60, 120, 60], maxZoom: TIDE_ZOOM, duration: 500 });
                });
            }
        },
        menuStep({ id: 'tide-fav-menu', group: 'tide', title: '다시 [전체 메뉴]를 눌러 주세요', body: '「조석」 바로 아래에 즐겨찾기만 보는 스위치가 있습니다.', noResume: true }),
        {
            id: 'tide-favonly', group: 'tide', title: '「★ 즐겨찾기만 보기」를 켜 주세요', hint: '직접 눌러 보세요', delay: 600,
            until: function () { return !!(window.TidePoints && window.TidePoints.isFavOnly()); },
            body: '「조석」 바로 아래 줄입니다. 켜면 내가 고른 곳만 지도에 남습니다.',
            enter: function (ctx) {
                if (!window.TidePoints || !window.TidePoints.favCount()) { ctx.goto('tide-map'); return Promise.reject(new Error('즐겨찾기가 없어 지점 누르기부터')); }
                return prep({ menu: true }).then(function () {
                    if (window.TidePoints && !window.TidePoints.isOn() && window.OceanMenu) window.OceanMenu.toggle('tide');
                    if (window.TidePoints && window.TidePoints.isFavOnly()) window.TidePoints.setFavOnly(false);
                    return waitFor(function () { return !!$('#om-sidebar button[data-om="tidefav"]'); }, 2000);
                }).then(function () {
                    // 「조석」 줄이 위쪽에 오게 메뉴를 올린다 — 말풍선이 그 아래에 놓일 자리를 만든다
                    var body = $('#om-sidebar .om-body'), row = sw('tide');
                    if (body && row) body.scrollTop += row.getBoundingClientRect().top - body.getBoundingClientRect().top - 8;
                    // 구멍 안에 함께 보이는 「조석」 스위치는 눌리지 않게 막는다(끄면 다음 화면이 빈다)
                    var guard = function (e) { var t = sw('tide'); if (t && t.contains(e.target)) { e.stopPropagation(); e.preventDefault(); } };
                    document.addEventListener('click', guard, true);
                    ctx.onLeave(function () { document.removeEventListener('click', guard, true); });
                    watchMenu(ctx);
                });
            },
            target: function () {
                var a = sw('tide'), b = $('#om-sidebar button[data-om="tidefav"]');
                if (!a || !b) return null;
                var ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
                return { x: ra.left, y: ra.top, w: ra.width, h: rb.bottom - ra.top };
            }
        },
        {
            id: 'tide-compare', group: 'tide', compact: true, noDim: true, dock: 'top', tag: '켰을 때 · 껐을 때',
            title: function () { return (window.TidePoints && window.TidePoints.isFavOnly()) ? '즐겨찾기만 남았어요 (켬)' : '모든 지점이 다 보여요 (끔)'; },
            body: '아래 단추로 켰을 때와 껐을 때를 번갈아 보세요. 평소에는 전체 메뉴의 같은 스위치로 바꿉니다.',
            actions: [{ label: '켬 ↔ 끔', fn: function (ctx) { var TP = window.TidePoints; if (TP) { TP.setFavOnly(!TP.isFavOnly()); ctx.redraw(); } } }],
            enter: function () { return prep({ menu: false }); }
        },

        // ───────── 3. 해양기상정보 ─────────
        menuStep({
            id: 'wx-menu', group: 'wx', title: '이번엔 바다 날씨입니다.<br>[전체 메뉴]를 눌러 주세요', body: '특보, 파도, 실제 관측값을 차례로 봅니다.',
            alerts: true, before: function (ctx) { demoAlertsOn(ctx); tideOff(); }
        }),
        switchStep({
            id: 'wx-zone', sw: 'zone', group: 'wx', title: '「특보구역·현황」을 켜 주세요',
            body: '풍랑·태풍 같은 특보가 내려진 바다를 색으로 보여 줍니다. <b>지금은 연습용 예시 특보</b>를 띄웁니다.',
            alerts: true, before: function (ctx) { demoAlertsOn(ctx); tideOff(); }
        }),
        {
            id: 'wx-zone-map', group: 'wx', dock: 'top', tag: '예시 특보', hint: '실제 특보가 아닙니다', pad: 0,
            title: '색칠된 구역을 눌러 보세요',
            body: '풍랑 특보는 남색으로 칠해집니다. 연하면 주의보, 진하면 경보예요(오른쪽 아래 범례). <b>지금 보이는 것은 연습용 예시</b>입니다.',
            enter: function (ctx) {
                demoAlertsOn(ctx); tideOff();
                return prep({ menu: false, alerts: true }).then(function () {
                    if (!swOn('zone') && window.OceanMenu) window.OceanMenu.toggle('zone');
                    return waitFor(function () { return !!pickDemoZone(ctx); }, 5000);
                }).then(function () {
                    var A = window.OceanWarnActive, btn = document.getElementById('ocean-warn-active-toggle-btn');
                    if (A && A.refresh) A.refresh();
                    // 구역 경계가 늦게 올라와 색칠이 아직 안 켜졌으면 켠다(메뉴가 기다리다 그만둔 경우)
                    if (A && A.isActive && !A.isActive() && btn && btn.style.display !== 'none') btn.click();
                    if (_demoLonLat) flyTo(_demoLonLat, ZONE_ZOOM);
                    return waitFor(function () { var m = map(); return m && !m.getView().getAnimating(); }, 1500);
                });
            },
            target: function () { return _demoLonLat ? aroundPoint(_demoLonLat, 70) : null; },
            until: function () {
                if (warnBox()) return true;
                closeSheet();            // 구역이 아니라 다른 것(빈 바다 등)을 눌러 정보 창이 떴으면 닫고 계속 기다린다
                return false;
            }
        },
        {
            id: 'wx-zone-pop', group: 'wx', dock: 'bottom', tag: '예시 특보', hint: '실제 특보가 아닙니다', lock: true,
            title: '언제 내려졌고, 언제 풀리는지',
            body: '<b>발표시각</b>·<b>발효시각</b>과 함께, 기상청이 알린 <b>해제예정</b> 시각이 있으면 같이 나옵니다. 출항 전에 꼭 확인하세요.',
            enter: function (ctx) { if (!warnBox()) { ctx.goto('wx-zone-map'); return Promise.reject(new Error('특보 창이 닫혀 있어 구역 누르기부터')); } },
            target: function () { return warnBox(); },
            leave: hideWarnBox
        },
        {
            id: 'wx-zone-compare', group: 'wx', compact: true, noDim: true, dock: 'top', tag: '예시 특보 · 켰을 때와 껐을 때', hint: '실제 특보가 아닙니다',
            title: function () { return swOn('zone') ? '「특보구역·현황」을 켠 지도 (켬)' : '「특보구역·현황」을 끈 지도 (끔)'; },
            body: '아래 단추로 켰을 때와 껐을 때를 번갈아 보세요. 끄면 <b>특보구역 경계선과 특보 색칠이 모두</b> 사라집니다. 평소에는 전체 메뉴의 「특보구역·현황」 스위치로 켜고 끕니다.',
            // 전체 메뉴의 「특보구역·현황」 스위치째 켜고 끈다 — 끄면 경계선(격자)도 색칠도 없다. 실제 스위치와 같은 모습이어야 한다
            //   (사용자 2026-12-13 「켬-끔을 누르면 아예 특보구역 격자가 나오면 안되는거 아니니?」 — 12-12 에 색칠만 끄게 바꿨던 것을 되돌림)
            actions: [{ label: '켬 ↔ 끔', fn: function (ctx) { if (window.OceanMenu) { window.OceanMenu.toggle('zone'); setTimeout(ctx.redraw, 400); } } }],
            leave: function () { if (!swOn('zone') && window.OceanMenu) window.OceanMenu.toggle('zone'); },     // 끈 채로 넘어가도 다음 단계는 켜진 지도에서 시작
            enter: function (ctx) {
                demoAlertsOn(ctx);
                return prep({ menu: false, alerts: true }).then(function () {
                    if (!swOn('zone') && window.OceanMenu) window.OceanMenu.toggle('zone');     // [이어서]·[이전]으로 바로 들어와도 켠 지도에서 시작한다
                    if (_demoLonLat) flyTo(_demoLonLat, ZONE_ZOOM - 0.6);
                });
            }
        },
        menuStep({ id: 'wx-wav-menu', group: 'wx', title: '다음은 파도입니다.<br>[전체 메뉴]를 눌러 주세요', noResume: true }),
        switchStep({ id: 'wx-wav', sw: 'wav', group: 'wx', title: '「파고·파향」을 켜 주세요', body: '파도의 높이와 방향 예보를 지도에 그립니다.' }),
        {
            id: 'wx-wav-map', group: 'wx', noDim: true, dock: 'top', tag: '파고·파향',
            title: '색과 선으로 파도를 읽어요',
            body: '<b>색</b>이 짙고 붉을수록 파도가 높습니다. 지도의 <b>선(등고선)</b>은 파도 높이가 같은 곳을 이은 것으로, 선에 적힌 숫자가 파고(m)입니다. <b>화살표</b>는 파도가 가는 방향이고, 아래 <b>시간 막대</b>를 밀면 앞으로의 예보가 보입니다.',
            enter: function (ctx) {
                return prep({ menu: false }).then(function () {
                    demoAlertsOff();                                   // 예시 특보는 여기서 끝 — 실제 특보 목록으로 되돌린다
                    if (!swOn('wav') && window.OceanMenu) window.OceanMenu.toggle('wav');
                    flyTo(homeLonLat(ctx), 8.5);
                });
            },
            restore: demoAlertsOff
        },
        menuStep({ id: 'wx-buoy-menu', group: 'wx', title: '실제로 잰 값도 볼 수 있어요.<br>[전체 메뉴]를 눌러 주세요', noResume: true }),
        switchStep({ id: 'wx-buoy', sw: 'buoy', group: 'wx', title: '「기상부이」를 켜 주세요', body: '바다에 떠서 파고·수온을 직접 재는 장비입니다. 다른 지도와 함께 켤 수 있어요.' }),
        {
            id: 'wx-buoy-map', group: 'wx', dock: 'top', tag: '기상부이', hint: '직접 눌러 보세요', pad: 0, round: true,
            title: '가까운 부이를 눌러 보세요',
            body: '예보가 아니라 <b>지금 실제로 잰 값</b>이 나옵니다.',
            enter: function (ctx) {
                _buoyLonLat = null;
                return prep({ menu: false }).then(function () {
                    if (!swOn('buoy') && window.OceanMenu) window.OceanMenu.toggle('buoy');
                    return waitFor(function () { return !!nearestBuoy(homeLonLat(ctx)); }, 5000);
                }).then(function () {
                    _buoyLonLat = nearestBuoy(homeLonLat(ctx));
                    if (_buoyLonLat) flyTo(_buoyLonLat, Math.max(BUOY_ZOOM, map().getView().getZoom()));
                    return waitFor(function () { var m = map(); return m && !m.getView().getAnimating(); }, 1500);
                });
            },
            target: function () { return _buoyLonLat ? aroundPoint(_buoyLonLat, 34) : null; },
            until: function () { return !!buoyModal(); }
        },
        {
            id: 'wx-buoy-modal', group: 'wx', dock: 'bottom', tag: '기상부이', lock: true,
            title: '부이가 방금 잰 값입니다',
            body: '파고(최대·평균·유의)와 파주기, 수온, 그리고 <b>잰 시각</b>이 나옵니다. 예보와 실제가 얼마나 다른지 견줘 볼 때 좋아요.',
            enter: function (ctx) { if (!buoyModal()) { ctx.goto('wx-buoy-map'); return Promise.reject(new Error('부이 창이 닫혀 있어 부이 누르기부터')); } },
            target: function () { return buoyModal(); },
            leave: closeBuoyModal
        },
        {
            id: 'wx-sea', group: 'wx', compact: true, noDim: true, dock: 'top', tag: '바다 누르기', hint: '아무 곳이나',
            title: '이제 바다 아무 곳이나 눌러 보세요',
            body: '부이나 이름표가 없는 빈 바다도 됩니다. 그 자리의 정보가 아래에서 올라옵니다.',
            enter: function () { return prep({ menu: false, demo: true }).then(function () { demoSheet(true); }); },
            until: function () { return sheetOpen(); },
            delay: 700,
            restore: function () { demoSheet(false); }
        },
        sheetStep({ id: 'wx-sheet-1', card: 'ocean-card-tide', title: '맨 위 — 그 자리의 물때',
            body: '오늘의 만조·간조 시각과 물때가 먼저 나옵니다. 위쪽 날짜를 바꾸면 다른 날도 볼 수 있어요.' }),
        sheetStep({ id: 'wx-sheet-2', card: 'ocean-card-weather', more: ['ocean-card-wave', 'ocean-card-wind', 'ocean-card-current', 'ocean-card-temp', 'ocean-card-depth', 'ocean-card-vsby'], title: '가운데 — 그 바다의 날씨와 물',
            body: '하늘·비·기온, 그리고 파고·바람·조류·수온·수심·시정입니다. 위쪽 시간 막대를 밀면 그 시각의 예보로 바뀝니다.' }),
        sheetStep({ id: 'wx-sheet-3', card: 'ocean-card-astro', more: ['ocean-card-moon', 'ocean-card-pressure'], title: '아래 — 해와 달, 기압',
            body: '해·달이 뜨고 지는 시각과 달의 모양, 기압입니다. 지금 보신 값은 모두 <b>예시</b>이고, 실제로는 누른 자리의 값이 나옵니다.' }),
        {
            // 이미 즐겨찾기한 자리(★ 가 켜져 있다)면 누르게 하지 않는다 — 누르면 그 즐겨찾기가 지워진다
            id: 'wx-fav', group: 'wx', dock: 'top', round: true, pad: 6, delay: 500,
            advance: function (ctx) { return ctx.data.locAlready ? '' : 'click'; },
            lock: function (ctx) { return ctx.data.locAlready; },
            nextLabel: function (ctx) { return ctx.data.locAlready ? '다음' : ''; },
            hint: function (ctx) { return ctx.data.locAlready ? '' : '직접 눌러 보세요'; },
            title: function (ctx) { return ctx.data.locAlready ? '이 자리는 이미 즐겨찾기예요 ★' : '이 자리도 ☆로 담아 둘 수 있어요'; },
            body: function (ctx) { return ctx.data.locAlready ? '별이 켜져 있습니다. 다시 누르면 즐겨찾기가 지워지니, 그대로 두고 [다음]을 눌러 주세요.' : '자주 보는 바다라면 ☆를 눌러 이름을 붙여 두세요. (최대 6곳)'; },
            enter: function (ctx) {
                if (!sheetOpen()) { ctx.goto('wx-sea'); return Promise.reject(new Error('정보 창이 닫혀 있어 다시 누르기부터')); }
                sheet().scrollTop = 0;
                ctx.data.locFav0 = locFavCount();
                var star = document.getElementById('ocean-sheet-fav-btn');
                ctx.data.locAlready = !!(star && star.classList.contains('active'));
            },
            target: function () { return document.getElementById('ocean-sheet-fav-btn'); }
        },
        {
            id: 'wx-fav-name', group: 'wx', dock: 'top', hint: '직접 적어 보세요', pad: 6,
            title: '이름을 적고 [저장]을 눌러 주세요',
            body: '「우리 어장」처럼 알아보기 쉬운 이름이면 됩니다. (10자까지)',
            enter: function () { return waitFor(function () { return !!nameModal(); }, 1500); },
            target: function () { var m = nameModal(); return m ? (m.querySelector('.seagnal-modal-content') || m) : null; },
            // 이름 창이 떴다가 사라지면(저장이든 취소든) 다음으로. 처음부터 안 떴으면(이미 6곳 등) 바로 다음으로
            until: function (ctx) {
                if (nameModal()) { ctx.data.nameSeen = true; return false; }
                return true;
            },
            delay: 500
        },
        {
            id: 'wx-fav-good', group: 'wx', full: true, title: '즐겨찾기의 좋은 점',
            enter: function () { demoSheet(false); return prep({ menu: false }); },
            render: function (root, ctx) {
                var saved = locFavCount() > (ctx.data.locFav0 == null ? locFavCount() : ctx.data.locFav0);
                root.innerHTML = '<div class="sgt-card">' +
                    '<h1>' + (saved ? '★ 저장했어요.' : '즐겨찾기해 두면') + '<br>이런 점이 좋아요</h1>' +
                    li('fa-bolt', '물때가 기다림 없이 바로', '즐겨찾기한 자리의 조석은 앱이 미리 받아 둡니다. 눌렀을 때 불러오는 시간 없이 바로 나와요.') +
                    li('fa-location-crosshairs', '지도가 그 자리에서 시작', '해양종합정보를 열면 첫 번째 즐겨찾기한 자리가 화면 가운데에 옵니다.') +
                    li('fa-star', '한 번에 이동', '지도 아래 이름 단추를 누르면 그 자리로 바로 가서 정보를 엽니다.') +
                    '<button class="sgt-big" data-a="next">다음</button>' +
                    '<button class="sgt-big ghost" data-a="prev">이전</button></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'next') ctx.next(); else if (a === 'prev') ctx.goto('wx-sea');
                };
            }
        },

        // ───────── 마침 · 관리자와 대화 ─────────
        {
            id: 'done', full: true, title: '마침',
            enter: function () { demoSheet(false); demoAlertsOff(); multiOff(); closeNameModal(); closeSheet(); closeBuoyModal(); hideWarnBox(); if (menuOpen()) window.OceanMenu.close(); },
            restore: closeNameModal,
            render: function (root, ctx) {
                root.innerHTML = '<div class="sgt-card">' +
                    '<h1>준비가 끝났어요</h1>' +
                    '<p>앱에는 기능이 더 많지만, <b style="color:#fff">자주 쓰는 대표 기능 위주로</b> 먼저 맞춰 드렸습니다.</p>' +
                    li('fa-water', '관심해역', '내가 나가는 바다의 특보·예보를 첫 화면에서 봅니다. (⚙ 앱 설정에서 언제든 바꿀 수 있어요)') +
                    li('fa-star', '조석 즐겨찾기', '자주 가는 곳의 물때를 ★ 이름표로 바로 엽니다.') +
                    li('fa-map-location-dot', '해양기상정보', '특보구역·파고·기상부이, 그리고 바다 어디든 눌러서 봅니다.') +
                    '<button class="sgt-big" data-a="next">다음</button>' +
                    '<button class="sgt-big ghost" data-a="prev">이전</button></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'next') ctx.next(); else if (a === 'prev') ctx.goto('wx-fav-good');
                };
            }
        },
        {
            id: 'ask-btn', tag: '도움이 필요할 때', hint: '직접 눌러 보세요', advance: 'click', round: true, pad: 6, noSkip: true, delay: 500,
            title: '쓰다가 막히면 여기 ✉ 를 눌러 주세요',
            body: '「관리자와 대화」입니다. 관리자에게 직접 묻고 답을 받는 곳이에요. 한번 눌러 볼까요?',
            enter: function () { if (typeof window.switchMainTab === 'function') window.switchMainTab('weather-group'); },
            target: function () { return document.getElementById('header-report-btn'); },
            // ✉ 단추가 안 보이는 화면이면(숨겨진 경우) 눌러서 넘어갈 수 없으니 [다음]을 둔다
            nextLabel: '다음',
            onNext: function (ctx) { if (typeof window.openReportModal === 'function' && !reportModal()) window.openReportModal(); ctx.next(); }
        },
        {
            id: 'ask-modal', tag: '관리자와 대화', dock: 'bottom', noSkip: true, lock: true, nextLabel: '튜토리얼 마치기',
            title: '고쳤으면 하는 점, 필요한 기능, 궁금한 것',
            body: '무엇이든 적어 보내 주시면 관리자가 직접 답하고 도와 드립니다. 「오류 제보 · 기능 건의 · 기타 문의」 가운데 골라 쓰시면 됩니다.',
            enter: function () { return waitFor(function () { return !!reportModal(); }, 1500); },
            target: function () { var m = reportModal(); return m ? (m.firstElementChild || m) : null; },
            onNext: function (ctx) { closeReport(); ctx.stop(true); },
            leave: closeReport, restore: closeReport
        }
    ]);

    /** 「관리자와 대화」 창(열려 있을 때만)  [연계] → engagement/report_user.js */
    function reportModal() { var m = document.getElementById('report-modal'); return m && m.offsetHeight > 0 && getComputedStyle(m).display !== 'none' ? m : null; }
    /** 「관리자와 대화」 창을 닫는다(창의 닫기 단추를 누른 것과 같게) */
    function closeReport() {
        var m = reportModal();
        if (!m) return;
        var x = m.querySelector('#ac-close');
        if (x) x.click();
    }
})();
