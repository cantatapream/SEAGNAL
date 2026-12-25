/**
 * ============================================================================
 * 파일명: js/ocean-map/warnings/ocean_warn_gale.js
 * 역할 : 해양종합정보 지도의 「특보 현황」 색칠에 **육지 바닷가 구역 82곳의 강풍특보(남색)와 태풍특보(바다 태풍과 같은 빨강)** 를 더한다.
 *        태풍이 오면 육지의 강풍특보는 태풍특보로 바뀌어 강풍 쪽에서 사라진다 — 강풍만 그리면 바람이 가장 셀 때 지도가 빈다(사용자 2026-12-25 「함께 반영하자.」).
 *        바다 구역(풍랑·태풍)과 같은 규칙으로 칠한다 — 발표(발효 전)는 옅게, 주의보는 회색 빗금, 경보는 빨간 빗금.
 *        구역을 누르면 바다 구역과 같은 가운데 팝업(발표시각·발효시각·해제예정)이 뜬다 — 팝업은 ocean_warn_active5.js 가 띄우고, 여기서는 「어느 구역을 눌렀나」(hitZone)와
 *        팝업이 떠 있는 구역의 노란 테두리(setSelected)를 맡는다. 옛 화면(시험에서만 뜬다)은 종전대로 아래쪽 안내 글. 푸시·메인 화면과는 무관하다.
 * 사용자 2026-12-26: 「육상 강풍 또는 육상 태풍 구역을 눌렀을 때에도 바다를 눌렀을 때와 마찬가지로 화면에 팝업으로 동일한 방식으로 표출되어야 함.」
 * 사용자 2026-12-25: 「강풍 특보를 … 해양종합정보 탭의 특보 현황 지도에 … 해안가 위주로 나오도록」 ·
 *        「해안가에 홋줄 걸어놓은 선박들에 대해서」 · 색은 결정 카드에서 「남색」 · 구역 82곳은 사용자가 지도에서 직접 고름.
 * [연계]
 *  - 사용하는 파일 : ocean_warn_active1.js(_const 색 진하기·빗금 색) · ocean_warn_active3.js(_stripeFillPattern 빗금 무늬) ·
 *                   core/index2_patch.js(_showOceanToast) · ocean-map/map(window.getOceanMap)
 *  - 서버 API      : GET /api/gale-zones(구역 모양 — 한 번) · GET /api/gale-status(지금 강풍·육지 태풍특보(구역마다 kind) — services/gale_status.js · 특보 갱신 신호 때 + 켜져 있는 동안 5분마다)
 *  - 마크업        : 없음(범례 줄은 ocean_warn_active4.js _renderLegend 가 그린다 · 색은 index2.html .wal-swatch[gale])
 *  - 나를 쓰는 곳  : window.OceanWarnGale — ocean_warn_active1.js(_hasAnyColorableActive) · 4.js(_activate·_deactivate·_renderLegend) ·
 *                   5.js(tryHandleClick · _omHandleClick(hitZone) · _showGaleBox·_hideBox(setSelected))
 * [로드 순서] ocean_warn_active1~3.js 뒤, ocean_warn_active4.js 앞(4·5 가 window.OceanWarnGale 을 부른다 — 없어도 죽지는 않는다)
 * ============================================================================
 */
(function () {
    'use strict';

    // 강풍 = 남색(blue-800 — 사용자 선택 2026-12-25) · 육지 태풍 = 바다 태풍과 같은 빨강(ocean_warn_active1.js 의 태풍 색 — 사용자 2026-12-25 「함께 반영하자」)
    var RGBS = { '강풍': '30, 64, 175', '태풍': '220, 38, 38' };
    var STATUS_URL = '/api/gale-status', ZONES_URL = '/api/gale-zones';
    var SMALL_PX = 12;                    // 화면에서 이보다 작은 구역(섬)은 점도 함께 찍는다 — 없으면: 전국 화면에서 울릉도·흑산도 같은 섬의 특보가 안 보인다

    var _layer = null, _source = null, _geoLoaded = false, _geoLoading = false;
    var _visible = false;
    var _byId = {};                       // 구역 번호 → /api/gale-status 의 그 구역
    var _fresh = null;                    // null = 아직 못 받음 · true = 최신 · false = 서버가 「자료 지연」이라고 함(또는 받기 실패)
    var _fetching = false;
    var _held = null;                     // 방금까지 특보가 있었는데 자료가 끊긴 동안 { 강풍: 있었나, 태풍: 있었나 } (refresh·hasAny·hasKind)
    var _selId = null;                    // 팝업이 떠 있는 구역 번호 — 그 구역만 노란 테두리(setSelected)

    /**
     * 그 구역의 단계 — 바다 구역과 같은 열쇠('upcoming' 발표·발효 전 | '주의보' | '경보').
     * 예: { level:'경보', upcoming:false } → '경보' / { level:'주의보', upcoming:true } → 'upcoming'
     * [연계] ← _style · legendStages
     */
    function _stage(z) { return z.upcoming ? 'upcoming' : z.level; }

    /**
     * 강풍 구역 하나의 그림. 특보가 없는 구역은 그리지 않는다(null).
     * 예: 여수 강풍경보 → 남색 0.55 + 빨간 빗금(새 메뉴 화면이면 ✕ 격자) + 남색 테두리 + 이름표(구역 안에 들어갈 때만)
     *     여수 태풍경보(kind '태풍') → 같은 규칙에 색만 바다 태풍의 빨강
     * @param {ol.Feature} feature @param {number} resolution @returns {Array<ol.style.Style>|null}
     * [연계] ← _ensureLayer(층의 style) / → OceanWarnActive._const·_stripeFillPattern
     */
    function _style(feature, resolution) {
        var z = _byId[feature.get('id')];
        var ns = window.OceanWarnActive;
        if (!z || !ns || !ns._const) return null;
        var stage = _stage(z), alpha = ns._const.STAGE_FILL_ALPHA[stage], stripe = ns._const.STAGE_STRIPE_RGBA[stage];
        var RGB = z.kind === '태풍' ? ((ns._const.ALERT_COLORS && ns._const.ALERT_COLORS.typhoon && ns._const.ALERT_COLORS.typhoon.rgb) || RGBS['태풍']) : RGBS['강풍'];   // 태풍은 바다 태풍 색을 그대로 따른다
        var base = 'rgba(' + RGB + ',' + alpha + ')';
        var cross = stage === '경보' && document.body.classList.contains('om-mode');   // 바다 구역과 같은 규칙(ocean_warn_active3.js)
        var fill = (stripe && typeof ns._stripeFillPattern === 'function') ? ns._stripeFillPattern(base, stripe, cross) : base;
        var font = window.MapFont ? window.MapFont.font('bold 11px "Pretendard", sans-serif') : 'bold 11px "Pretendard", sans-serif';
        var big = _biggest(feature);
        var styles = [new ol.style.Style({
            fill: new ol.style.Fill({ color: fill }),
            // 팝업이 떠 있는 구역은 바다 구역과 같은 노란 테두리(ocean_warn_active3.js _coloredStyle 의 선택 강조와 같은 색·굵기)
            stroke: z.id === _selId ? new ol.style.Stroke({ color: 'rgba(255, 200, 80, 0.95)', width: 2.5 })
                : new ol.style.Stroke({ color: 'rgba(' + RGB + ',' + ns._const.STROKE_ALPHA + ')', width: 1.6 }),
            zIndex: z.id === _selId ? 1 : 0   // 이웃 구역의 테두리에 노란 선이 덮이지 않게 위에 그린다
        }), new ol.style.Style({
            geometry: big.poly,   // 이름표는 가장 큰 조각에 한 번만 — 구역 전체에 달면 섬마다 같은 이름이 찍힌다(강화가 두 번)
            text: new ol.style.Text({
                text: String(feature.get('name') || '').replace(/\./g, '·'), font: font, overflow: false,   // 조각 안에 안 들어가면 이름을 숨긴다(확대하면 나온다)
                fill: new ol.style.Fill({ color: '#0b2545' }), stroke: new ol.style.Stroke({ color: 'rgba(255,255,255,0.95)', width: 3 })
            })
        })];
        if (big.size / resolution < SMALL_PX) {
            styles.push(new ol.style.Style({
                geometry: big.point,
                image: new ol.style.Circle({ radius: 5, fill: new ol.style.Fill({ color: 'rgb(' + RGB + ')' }),
                    stroke: new ol.style.Stroke({ color: stage !== '경보' ? '#ffffff' : (z.kind === '태풍' ? '#450a0a' : '#ef4444'), width: 2 }) })
            }));
        }
        return styles;
    }

    /**
     * 그 구역의 가장 큰 조각 — 크기(m, 가로·세로 중 긴 쪽)와 그 안의 한 점. 한 번 재서 feature 에 적어 둔다.
     * 구역 전체 범위로 재면 안 된다: 「울릉도.독도」는 독도까지 90km 라 전국 화면에서도 「크다」가 되어 점이 안 찍힌다.
     * 예: 울릉도.독도 → { size: 약 13000, point: 울릉도 안의 한 점, poly: 울릉도 조각 }
     * @param {ol.Feature} feature @returns {{size: number, point: ol.geom.Point, poly: ol.geom.Polygon}}
     * [연계] ← _style
     */
    function _biggest(feature) {
        var c = feature.get('_galeBig');
        if (c) return c;
        var g = feature.getGeometry(), polys = g.getPolygons ? g.getPolygons() : [g], best = polys[0], ba = -1;
        for (var i = 0; i < polys.length; i++) { var a = polys[i].getArea(); if (a > ba) { ba = a; best = polys[i]; } }
        var e = best.getExtent();
        c = { size: Math.max(e[2] - e[0], e[3] - e[1]), point: best.getInteriorPoint(), poly: best };
        feature.set('_galeBig', c, true);
        return c;
    }

    /** 지도에 강풍 층을 한 번 만든다(바다 구역 색칠 40·41 위, 바다 구역 이름표 80 아래). [연계] ← setVisible */
    function _ensureLayer() {
        if (_layer) return true;
        var map = window.getOceanMap && window.getOceanMap();
        if (!map || typeof ol === 'undefined') return false;
        _source = new ol.source.Vector();
        _layer = new ol.layer.Vector({ source: _source, style: _style, zIndex: 45, visible: _visible, updateWhileAnimating: false, updateWhileInteracting: false });
        map.addLayer(_layer);
        return true;
    }

    /** 구역 모양을 한 번 받는다. 실패하면 다음에 켤 때 다시 받는다. [연계] ← setVisible / → GET /api/gale-zones */
    function _loadGeo() {
        if (_geoLoaded || _geoLoading || !_source) return;
        _geoLoading = true;
        fetch(ZONES_URL).then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
            .then(function (gj) {
                _source.addFeatures(new ol.format.GeoJSON().readFeatures(gj, { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }));
                _geoLoaded = true; _geoLoading = false;
            })
            .catch(function (e) { _geoLoading = false; console.warn('[OceanWarnGale] 구역 모양을 받지 못했습니다:', e && e.message); });
    }

    /**
     * 지금 강풍특보를 서버에서 다시 받는다. 바뀌었으면 특보 버튼·범례·지도를 다시 그리게 한다.
     * 받기 실패·서버의 「자료 지연」(fresh:false)이면 구역을 비우고 _fresh=false — 옛 강풍을 지금 것처럼 두지 않는다.
     * 다만 방금까지 강풍이 있었다면 _held=true 로 「있다」를 붙들어 둔다(hasAny) — 색칠 모드가 저절로 꺼지지 않고 범례에 「강풍 자료 지연」이 보인다.
     *   (붙들지 않으면: 강풍만 있는 날 받기가 한 번 실패하면 색칠이 말없이 꺼지고, 다시 받아져도 사용자가 다시 켜야 한다 — 2026-12-25 독립 검토에서 재현)
     * 구역 모양을 아직 못 받았으면 이때 다시 받는다.
     * [연계] ← 처음 한 번 · 'seagnal:alerts-changed'(앱이 특보를 새로 받을 때마다) · 5분 시계(켜져 있는 동안) · setVisible(true) / → GET /api/gale-status · OceanWarnActive.onGaleChanged
     */
    function refresh() {
        if (_visible && _ensureLayer()) _loadGeo();
        if (_fetching) return;
        _fetching = true;
        var done = function (fresh, zones) {
            _fetching = false;
            var next = {}; (zones || []).forEach(function (z) { if (z && z.id) next[z.id] = z; });
            if (fresh) _held = null; else if (!_held && hasAny()) _held = { '강풍': hasKind('강풍'), '태풍': hasKind('태풍') };
            var changed = fresh !== _fresh || JSON.stringify(next) !== JSON.stringify(_byId);
            _fresh = fresh; _byId = next;
            if (!changed) return;
            if (_layer) _layer.changed();
            var ns = window.OceanWarnActive;
            if (ns && typeof ns.onGaleChanged === 'function') ns.onGaleChanged();
        };
        fetch(STATUS_URL, { cache: 'no-store' }).then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
            .then(function (j) { done(!!(j && j.fresh), j && j.fresh ? j.zones : []); })
            .catch(function (e) { console.warn('[OceanWarnGale] 강풍 현황을 받지 못했습니다:', e && e.message); done(false, []); });
    }

    /** 색칠 모드를 켜고 끌 때 함께 부른다. 예: setVisible(true) → 층을 만들고 구역 모양·현황을 받는다. [연계] ← ocean_warn_active4.js _activate·_deactivate */
    function setVisible(on) {
        _visible = !!on;
        if (_visible) { if (_ensureLayer()) _loadGeo(); refresh(); }
        if (_layer) _layer.setVisible(_visible);
    }

    /**
     * 지금 강풍특보가 걸린 구역이 하나라도 있나. 방금까지 있었는데 자료가 끊긴 동안(_held)도 true — 지도에는 안 그리지만 색칠 모드·범례(「강풍 자료 지연」)는 남긴다.
     * 예: hasAny() → true [연계] ← ocean_warn_active1.js _hasAnyColorableActive · ocean_warn_active4.js _renderLegend
     */
    function hasAny() { if (_held) return true; for (var k in _byId) if (Object.prototype.hasOwnProperty.call(_byId, k)) return true; return false; }

    /** 그 종류('강풍'|'태풍')가 걸린 구역이 있나(끊긴 동안은 방금까지 있었나). 예: hasKind('태풍') → true [연계] ← ocean_warn_active4.js _renderLegend(범례의 강풍 줄·태풍 줄) */
    function hasKind(kind) {
        if (_held) return !!_held[kind];
        for (var k in _byId) if (Object.prototype.hasOwnProperty.call(_byId, k) && (_byId[k].kind || '강풍') === kind) return true;
        return false;
    }

    /** 서버가 「강풍 자료 지연」이라고 했나(아직 한 번도 못 받은 것은 지연이 아니다). [연계] ← ocean_warn_active4.js _renderLegend */
    function isStale() { return _fresh === false; }

    /** 시각(ms) → '25일 14시'(한국 시각). 분이 있으면 '25일 14시 30분'. [연계] ← describe */
    function _when(ms) {
        var d = new Date(ms + 9 * 3600e3), m = d.getUTCMinutes();
        return d.getUTCDate() + '일 ' + d.getUTCHours() + '시' + (m ? ' ' + m + '분' : '');
    }

    /**
     * 그 구역을 눌렀을 때 보일 글 — 옛 화면(body.om-mode 가 아닌 화면 · 시험에서만 뜬다)의 아래쪽 안내 글. 새 메뉴 화면은 팝업이다(ocean_warn_active5.js _showGaleBox).
     * 예: 「여수 · 강풍경보 발효 중⏎해제 예고 29일 오전(06시~12시)」 / 「추자도 · 강풍주의보 발표⏎25일 20시 발효」 (⏎ = 줄바꿈 — 한 줄이면 휴대폰에서 잘린다)
     * @param {object} z /api/gale-status 의 구역 @returns {string}
     * [연계] ← tryHandleClick · 검사 scripts/test_gale_map_ui.js
     */
    function describe(z) {
        var name = String(z.name || '').replace(/\./g, '·'), s = name + ' · ' + (z.kind || '강풍') + z.level;
        var nx = z.next && z.next.efMs ? _when(z.next.efMs) + '부터 ' + (z.next.kind || '강풍') + z.next.level : '';
        if (z.upcoming) return s + ' 발표' + (z.efMs ? '\n' + _when(z.efMs) + ' 발효' : '');
        s += ' 발효 중';
        if (z.relMs) s += '\n' + _when(z.relMs) + ' 해제' + (nx ? ' · ' + nx : '');   // 해제 뒤 다시 발표된 것을 숨기지 않는다
        else if (nx) s += '\n' + nx;                                              // 「19일 03시부터 태풍주의보」 — 강풍이 태풍특보로 바뀌는 것도 여기
        else if (z.clr) s += '\n해제 예고 ' + z.clr;
        return s;
    }

    /**
     * 그 누름이 특보가 걸린 육지 구역(또는 그 점) 위인가 — 맞으면 그 구역(/api/gale-status 의 한 칸), 아니면 null.
     * 예: 여수(강풍경보)를 누름 → { id:'L1090700', name:'여수', kind:'강풍', level:'경보', … } / 특보 없는 구역·바다 → null / 색칠을 껐을 때 → null
     * @param {ol.Map} map @param {ol.MapBrowserEvent} evt @returns {object|null}
     * [연계] ← tryHandleClick · ocean_warn_active5.js _omHandleClick(새 메뉴 화면의 팝업)
     */
    function hitZone(map, evt) {
        if (!_visible || !_layer || !evt || !evt.pixel) return null;
        var hit = null, only = { layerFilter: function (l) { return l === _layer; } };
        map.forEachFeatureAtPixel(evt.pixel, function (f) { if (!hit && _byId[f.get('id')]) hit = f; }, only);
        if (!hit) {
            // 점으로 찍힌 작은 섬만 손가락 오차(8px)를 봐준다 — 큰 구역까지 봐주면 바닷가 가까운 바다를 눌러도 강풍 안내가 가로챈다
            var res = map.getView().getResolution();
            only.hitTolerance = 8;
            map.forEachFeatureAtPixel(evt.pixel, function (f) { if (!hit && _byId[f.get('id')] && _biggest(f).size / res < SMALL_PX) hit = f; }, only);
        }
        return hit ? _byId[hit.get('id')] : null;
    }

    /**
     * 옛 화면의 지도 누름 — 특보가 걸린 육지 구역(또는 그 점)을 눌렀으면 아래쪽에 안내 글을 띄우고 true.
     * 예: 여수(강풍경보)를 누름 → 아래쪽에 「여수 · 강풍경보 발효 중 / 해제 예고 …」 두 줄 4.5초 → true(바다 구역 상자·바텀시트는 안 뜬다)
     * @param {ol.Map} map @param {ol.MapBrowserEvent} evt @returns {boolean}
     * [연계] ← ocean_warn_active5.js tryHandleClick(옛 화면 갈래) / → hitZone · _showOceanToast(core/index2_patch.js)
     */
    function tryHandleClick(map, evt) {
        var z = hitZone(map, evt);
        if (!z) return false;
        if (typeof window._showOceanToast === 'function') window._showOceanToast(describe(z), 'bottom', 4500, true);
        return true;
    }

    /**
     * 팝업이 떠 있는 구역에 노란 테두리를 두른다(null 이면 푼다).
     * 예: setSelected('L1090700') → 여수 테두리가 노랑 / setSelected(null) → 원래 색
     * @param {string|null} id 구역 번호 [연계] ← ocean_warn_active5.js _showGaleBox·_hideBox
     */
    function setSelected(id) {
        id = id || null;
        if (id === _selId) return;
        _selId = id;
        if (_layer) _layer.changed();
    }

    window.OceanWarnGale = { setVisible: setVisible, hasAny: hasAny, hasKind: hasKind, isStale: isStale, refresh: refresh, tryHandleClick: tryHandleClick, describe: describe, hitZone: hitZone, setSelected: setSelected };

    // 앱이 특보를 새로 받을 때마다 강풍도 다시 받는다. 처음 한 번은 바로.
    window.addEventListener('seagnal:alerts-changed', refresh);
    // 그 신호는 앱이 바다 특보를 「받는 데 성공했을 때」만 난다 — 통신이 끊기면 신호도 없어 옛 강풍이 지금 것처럼 남는다.
    // 그래서 색칠이 켜져 있는 동안은 5분마다 따로 묻는다(없으면: 통신이 끊긴 동안 옛 강풍이 아무 표시 없이 지금 것으로 보인다). 실패하면 위 refresh 가 비우고 「자료 지연」을 적는다.
    setInterval(function () { if (_visible) refresh(); }, 5 * 60e3);
    refresh();
})();
