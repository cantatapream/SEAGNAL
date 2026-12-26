/**
 * ============================================================================
 * 파일명: client/js/onboarding/tutorial_zone.js
 * 역할  : 첫 실행 튜토리얼의 앞부분 — 환영 · 이어서 하기 · 글자 크기 고르기 · 「관심해역」을 지도에서
 *         가까운 바다부터 먼바다까지 4단계로 골라 저장하는 화면. 지도는 단계마다 축척이 고정돼 있고
 *         (확대·축소 없음), 앞 단계에서 고른 구역은 「✓」로 잠겨 다시 고를 수 없다.
 * ----------------------------------------------------------------------------
 * [사용자 확정 2026-12-11 — 원문] (전체는 tutorial.design.md §1.2·§1.3·§1.6)
 *  「통영을 검색하거나 내 위치로 찾았을 때 내 위치 주변으로 지도가 이동하고 … 확대한 지도에서 한번 활동구역 선택 … 확대 축소 없이.
 *    그리고 지도 는 충분히 크게 … 좀 더 지도를 축소해서 멀리보이게(이미 선택한 해역에 대해서는 또 선택되지 않도록 미리 선택한 표시 필요)」
 *  「3단계 먼바다에서 혹시 더 멀리나가냐고 물어보고 … 4단계까지 말이야.」
 *  「관심해역 3곳을 저장했어요 이 전에 최종 선택한 해역이 모두 표현된 지도가 나와야 할 것 같아.」
 *  「기존사용자에게는 처음오셧나요보다 제대로 사용 중이신가요 ? 처럼」「이어서할 때 이전까지 어디까지 진행했었다라고」
 *  「처음 화면 시작할 때 처음 오셨나요 할 때 글짜크기 설정부터 해주는게 좋을 것 같아.」「이전으로 돌아가도록 하자.」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : onboarding/tutorial_core.js(window.SeagnalTutorial.add), onboarding/zone_setup.js(window.ZoneSetupApi — 저장 규칙·푸시 대상·태풍 알림 켜기),
 *                    core/app_init.js(FontSizeManager), core/zone_split.js(ZoneSplit.mapLabel — 지도 이름표),
 *                    ocean-map/warnings/ocean_warn_zone.js(OceanWarnZone.normalizeZoneName), ocean-map/map/ocean_map.js(oceanCreateKhoaLayer — 배경 지도),
 *                    core/capacitor-plugins.js(getCurrentPositionViaCapacitor — 내 위치)
 *  - 서버 API      : GET /api/search-place?q=(이름 → 좌표, routes/tide.js) · GET /api/warn-zones(구역 경계, routes/weather.js)
 *  - 마크업        : 없음(튜토리얼 덮개 안에 직접 그린다)
 *  - 나를 쓰는 곳  : tutorial_core.js 가 등록된 단계를 순서대로 보여 준다
 * [로드 순서] onboarding/tutorial_core.js 다음 · onboarding/tutorial_steps.js 이전 — 순서 변경 금지(단계 순서가 곧 로드 순서)
 * ============================================================================
 */
(function () {
    'use strict';
    var T = window.SeagnalTutorial;
    if (!T) return;

    // 단계별 지도 — 축척(zoom)과 이름. 고른 곳을 기준으로 바다 쪽으로 조금 밀어서 보여 준다.
    var STAGES = [
        { id: 'zone-1', tab: '1 가까이', zoom: 9.3, title: '주변, 주로 나가는 구역을 누르세요' },
        { id: 'zone-2', tab: '2 조금 멀리', zoom: 8.2, title: '조금 더 멀리, 나가는 구역이 있나요?' },
        { id: 'zone-3', tab: '3 먼바다', zoom: 7.2, title: '먼바다까지 나가시면 눌러 주세요' },
        { id: 'zone-4', tab: '4 더 먼바다', zoom: 6.3, title: '더 먼 바다, 나가는 구역을 누르세요' }
    ];

    var _geo = null;          // /api/warn-zones 응답(한 번만 받는다)
    var _map = null;          // 지금 떠 있는 지도
    var _picked = {};         // { 구역 이름: 고른 단계 번호(0~3) 또는 OLD(전에 골라 둔 구역) }
    var _pickInit = false;    // 이번 실행에서 _picked 를 「전에 골라 둔 구역」으로 채웠나
    // 전에 골라 둔 관심해역 표시 — 어느 단계에서든 칠해져 보이고, 눌러서 뺄 수 있다(앞 단계 잠금의 예외).
    // 이번 튜토리얼의 앞 단계에서 고른 구역은 지금처럼 잠근다.
    // 사용자 2026-12-13: 「기존에 관심해역을 설정해놓은 사람은 기존 추가된 내역이 표현된 상태로 지도가 표출되어야 할 것 같은데 ?」 ·
    //   「이미 선택이 되어있지만 터치로 선택된 것을 뺄 수도 있어야 할 것 같아 각 지도 표출 영역에서」 ·
    //   「앞단계에서 고른 구역은 잠그는게 나을것같은데 이미 거기서 확정하고 온것이라서 말이야.」
    var OLD = -10;            // 숫자로 둔다 — pickedNames 가 번호 순으로 줄 세운다(전에 골라 둔 구역이 맨 앞)

    /** HTML 에 넣을 글을 안전하게 바꾼다. 예: esc('<b>') → '&lt;b&gt;'  [연계] ← 이 파일의 그리기 함수들 */
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

    /** 지도 자료의 구역 이름을 앱 이름으로 맞춘다. 예: '동해남부 남쪽 안쪽먼바다' → '동해남부남쪽안쪽먼바다'  [연계] → OceanWarnZone.normalizeZoneName */
    function appName(name) {
        if (window.OceanWarnZone && typeof window.OceanWarnZone.normalizeZoneName === 'function') return window.OceanWarnZone.normalizeZoneName(name);
        return String(name || '').replace(/\s+/g, '').replace(/\./g, '·');
    }

    /** 화면에 보일 구역 이름. 예: '전남광주…' 표기 규칙을 따른다  [연계] → core/zone_split.js displayName */
    function showName(n) { return (window.ZoneSplit && window.ZoneSplit.displayName) ? window.ZoneSplit.displayName(n) : n; }

    /**
     * 특보구역 경계를 한 번만 받아 둔다.
     * @returns {Promise<Object|null>} GeoJSON(못 받으면 null)
     * [연계] → GET /api/warn-zones (해양종합정보 지도와 같은 자료)
     */
    function loadZones() {
        if (_geo) return Promise.resolve(_geo);
        return fetch('/api/warn-zones').then(function (r) { return r.ok ? r.json() : null; })
            .then(function (j) { _geo = j; return j; }).catch(function () { return null; });
    }

    /**
     * 전에 골라 둔 관심해역으로 채운 고르기 표. 처음 설치 그대로(전부 켜짐)이거나 하나도 없으면 빈 표 — 빈 지도로 시작한다.
     * 예: 5곳을 켜 둔 사람 → { '경남서부남해앞바다': OLD, … 5개 } · 처음 쓰는 사람 → {}
     * @returns {Object} { 구역 이름: OLD }
     * [연계] ← zone-find 의 고르기(choose) · 지도 단계 enter(이어 하기로 바로 들어온 경우) / → zone_setup.js ZoneSetupApi.currentZones·allZones
     */
    function oldPicks() {
        var A = window.ZoneSetupApi, out = {};
        if (!A || !A.currentZones || !A.allZones) return out;
        var cur = A.currentZones(), all = A.allZones();
        if (!cur.length || cur.length >= all.length) return out;
        cur.forEach(function (z) { out[z] = OLD; });
        return out;
    }

    /** 고른 구역 이름들(고른 순서 = 전에 골라 둔 구역, 그다음 가까운 단계부터).  [연계] ← 칩 · 저장 */
    function pickedNames() {
        return Object.keys(_picked).sort(function (a, b) { return _picked[a] - _picked[b]; });
    }

    /** 떠 있는 지도를 치운다.  [연계] ← 각 단계의 leave */
    function killMap() { if (_map) { try { _map.setTarget(null); } catch (e) { /* 이미 떼어졌다 */ } _map = null; } }

    /**
     * 구역 지도를 만든다. 손가락으로 밀거나 확대할 수 없고(고정), 구역을 누르면 onTap 으로 알려 준다.
     * 예: makeMap(box, { stage:1, center:[128.43,34.83], zoom:8.2 }) → 2단계 지도(1단계에서 고른 곳은 ✓ 잠금)
     * @param {HTMLElement} box - 지도를 넣을 칸(높이는 px 로 못박혀 있어야 한다 — flex 로 늘리면 터치가 안 먹는다, onboarding/README.md §5)
     * @param {Object} o - { stage:단계 번호(-1 이면 「전부 보기」— 누를 수 없음), center:[경도,위도], zoom, onChange:함수 }
     * @returns {Promise<void>}
     * [연계] ← zone-1~4 · zone-all 단계 / → loadZones · window.oceanCreateKhoaLayer
     */
    function makeMap(box, o) {
        return loadZones().then(function (geo) {
            if (!geo || typeof ol === 'undefined') {
                box.innerHTML = '<div style="padding:24px;text-align:center;color:#94a3b8;font-size:.85rem;line-height:1.6">지도를 불러오지 못했습니다.<br>앱 설정 › 관심해역에서 고를 수 있습니다.</div>';
                return;
            }
            // 앱의 구역 목록에 있는 구역만 그린다(zone_setup.js 의 지도와 같은 규칙) — 지도 자료에만 있는 구역을 고르면 저장할 자리가 없다
            var known = {};
            ((window.ZoneSetupApi && window.ZoneSetupApi.allZones()) || []).forEach(function (z) { known[z] = true; });
            var feats = new ol.format.GeoJSON().readFeatures(geo, { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' })
                .filter(function (f) { return known[appName(f.get('name'))]; });
            var src = new ol.source.Vector({ features: feats });
            var layer = new ol.layer.Vector({
                source: src, declutter: true,
                style: function (f) {
                    var nm = appName(f.get('name')), st = _picked[nm];
                    var mine = st === o.stage || (st === OLD && o.stage >= 0), locked = st != null && !mine, all = o.stage < 0 && st != null;
                    var on = mine || all;
                    var label = (window.ZoneSplit && window.ZoneSplit.mapLabel) ? window.ZoneSplit.mapLabel(nm) : nm;
                    return new ol.style.Style({
                        fill: new ol.style.Fill({ color: on ? 'rgba(68,138,255,.45)' : (locked ? 'rgba(100,116,139,.45)' : 'rgba(13,24,48,.08)') }),
                        stroke: new ol.style.Stroke({ color: on ? '#2563eb' : 'rgba(13,24,48,.55)', width: on ? 2.5 : 1.2 }),
                        text: new ol.style.Text({
                            text: (on || locked ? '✓ ' : '') + label, overflow: true,
                            font: '700 11px "Noto Sans KR",sans-serif',
                            fill: new ol.style.Fill({ color: on ? '#fff' : (locked ? '#f1f5f9' : '#0f172a') }),
                            stroke: new ol.style.Stroke({ color: on || locked ? 'rgba(6,11,24,.85)' : 'rgba(255,255,255,.9)', width: 3 })
                        }),
                        zIndex: on ? 3 : (/먼바다/.test(nm) ? 2 : 1)
                    });
                }
            });
            var base = (typeof window.oceanCreateKhoaLayer === 'function') ? window.oceanCreateKhoaLayer('BASEMAP_RLTM3857') : new ol.layer.Tile({ source: new ol.source.OSM() });
            base.setVisible(true);
            killMap();
            _map = new ol.Map({
                target: box, layers: [base, layer], interactions: [],     // 밀기·확대 없음(사용자: 「확대 축소 없이」)
                controls: ol.control.defaults.defaults({ attribution: false, zoom: false, rotate: false }),
                view: new ol.View({ center: ol.proj.fromLonLat(o.center), zoom: o.zoom || 8 })
            });
            _map.updateSize();
            window.__sgtZoneMap = _map;      // 시험용 손잡이
            if (o.stage < 0) {
                var ext = ol.extent.createEmpty();
                feats.forEach(function (f) { if (_picked[appName(f.get('name'))] != null) ol.extent.extend(ext, f.getGeometry().getExtent()); });
                if (!ol.extent.isEmpty(ext)) _map.getView().fit(ext, { size: _map.getSize(), padding: [28, 28, 28, 28] });
                return;
            }
            // 고른 곳에 점 하나(여기가 내가 찾은 곳)
            var pin = new ol.Feature(new ol.geom.Point(ol.proj.fromLonLat(o.place)));
            _map.addLayer(new ol.layer.Vector({
                source: new ol.source.Vector({ features: [pin] }), zIndex: 10,
                style: new ol.style.Style({ image: new ol.style.Circle({ radius: 6, fill: new ol.style.Fill({ color: '#fbbf24' }), stroke: new ol.style.Stroke({ color: '#0f172a', width: 2 }) }) })
            }));
            _map.on('singleclick', function (evt) {
                var hit = null;
                _map.forEachFeatureAtPixel(evt.pixel, function (f) { hit = f; return true; }, { layerFilter: function (l) { return l === layer; } });
                if (!hit) return;
                var nm = appName(hit.get('name'));
                if (_picked[nm] != null && _picked[nm] !== o.stage && _picked[nm] !== OLD) return;      // 앞 단계에서 고른 곳 — 잠금([이전]으로 돌아가 뺀다)
                if (_picked[nm] === o.stage || _picked[nm] === OLD) delete _picked[nm]; else _picked[nm] = o.stage;   // 전에 골라 둔 곳은 어느 단계에서든 뺄 수 있다
                layer.changed();
                if (o.onChange) o.onChange();
            });
        });
    }

    /**
     * 고른 곳에서 바다 쪽으로 조금 민 지도 중심을 구한다(항구는 화면 위쪽, 바다가 넓게 보이도록).
     * 예: 통영(128.43,34.83) 3단계 → 남쪽으로 조금 내려간 좌표
     * @param {Array<number>} place - [경도, 위도]
     * @param {number} zoom - 그 단계의 축척
     * @returns {Array<number>} [경도, 위도]
     * [연계] ← zone-1~4 단계
     */
    function seaCenter(place, zoom) {
        if (!_geo || !_geo.features) return place;
        var sx = 0, sy = 0, n = 0, reach = 360 / Math.pow(2, zoom) * 1.6;      // 그 축척에서 화면에 들어오는 대략의 범위(도)
        _geo.features.forEach(function (f) {
            var g = f.geometry; if (!g) return;
            var polys = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
            polys.forEach(function (p) {
                (p[0] || []).forEach(function (c) {
                    if (Math.abs(c[0] - place[0]) < reach && Math.abs(c[1] - place[1]) < reach) { sx += c[0]; sy += c[1]; n++; }
                });
            });
        });
        if (!n) return place;
        var k = 0.35;       // 바다 쪽으로 35% 만 민다 — 고른 곳이 화면 밖으로 나가지 않게
        return [place[0] + (sx / n - place[0]) * k, place[1] + (sy / n - place[1]) * k];
    }

    /**
     * 저장하면 지금 설정이 어떻게 바뀌는지 한 줄로 알려 준다. 전에 골라 둔 구역은 지도에 이미 칠해져 있으므로(oldPicks),
     * 사용자가 직접 뺀 것만 「빠집니다」라고 짚는다. 처음 쓰는 사람(전부 켜진 상태)에게는 「이 구역만 봅니다」라고만 한다.
     * 예: 5곳을 켜 둔 사람이 그중 1곳을 빼고 2곳을 더함 → '전에 골라 둔 구역 중 1곳은 빠집니다. 저장하면 관심해역이 이 6곳이 됩니다.'
     * @param {number} n - 이번에 저장할 구역 수 @returns {string} HTML(고른 것이 없으면 '')
     * [연계] ← zone-all / → zone_setup.js ZoneSetupApi.currentZones·allZones
     */
    function changeNote(n) {
        var A = window.ZoneSetupApi;
        if (!n || !A || !A.currentZones) return '';
        var cur = A.currentZones(), all = A.allZones().length;
        var custom = cur.length > 0 && cur.length < all, keep = {};
        pickedNames().forEach(function (z) { keep[z] = true; });
        var gone = custom ? cur.filter(function (z) { return !keep[z]; }).length : 0;
        return '<div style="font-size:.8rem;line-height:1.55;border-radius:10px;padding:9px 11px;margin-bottom:10px;' +
            (gone ? 'background:rgba(251,191,36,.14);color:#fde68a;border:1px solid rgba(251,191,36,.4)' : 'background:rgba(255,255,255,.06);color:#cbd5e1') + '">' +
            (gone ? '<b>전에 골라 둔 구역 중 ' + gone + '곳은 빠집니다.</b> ' : '') +
            (custom ? '저장하면 관심해역이 이 ' + n + '곳이 됩니다. ' : '저장하면 첫 화면에서 이 ' + n + '곳만 봅니다. ') +
            // 푸시 한 줄은 푸시를 실제로 받는 기기(앱 · 알림 켬 · 대상 「관심 해역」)에만 — 모바일 웹·PC 웹에는 푸시가 없다(사용자 2026-12-12)
            (A.pushOn && A.pushOn() && A.pushTarget() === 'interest' ? '특보 알림도 이 구역 기준으로 바뀝니다(알림 대상이 「관심 해역」으로 되어 있어요).' : '') + '</div>';
    }

    /**
     * 한 곳도 고르지 않았을 때 「한 지도에서 확인」 화면의 안내. 하나도 고르지 않으면 저장하지 않는다(모든 구역이 꺼지는 사고 방지 — 설계 §5).
     * 예: 전에 3곳을 골라 둔 사람이 지도에서 셋 다 뺐다 → '…전에 골라 둔 관심해역 3곳이 그대로 남아요. 바꾸려면 [이전]으로 돌아가 한 곳 이상 고르세요.'
     *     처음 쓰는 사람 → '저장하지 않고 넘어가요. 지금 설정은 그대로 있어요.'
     * @returns {string} 글(HTML 아님)
     * [연계] ← zone-all 의 render
     * [왜] 검토 2026-12-13: 칠해진 구역을 전부 눌러 뺐는데 「그대로 있어요」만 보여, 뺀 것이 반영되지 않는다는 뜻으로 읽히지 않았다.
     */
    function emptyNote() {
        var A = window.ZoneSetupApi, cur = (A && A.currentZones) ? A.currentZones().length : 0, all = (A && A.allZones) ? A.allZones().length : 0;
        if (cur > 0 && cur < all) return '하나도 고르지 않으면 저장하지 않아요. 전에 골라 둔 관심해역 ' + cur + '곳이 그대로 남아요. 바꾸려면 [이전]으로 돌아가 한 곳 이상 고르세요.';
        return '저장하지 않고 넘어가요. 지금 설정은 그대로 있어요.';
    }

    /** 고른 구역을 칩으로. 예: [경남서부남해앞바다][남해동부안쪽먼바다]  [연계] ← 지도 단계 · 저장 화면 */
    function chipsHtml(color) {
        var names = pickedNames();
        if (!names.length) return '<span style="font-size:.8rem;color:#94a3b8">아직 고른 구역이 없어요</span>';
        return names.map(function (n) {
            return '<span style="font-size:.8rem;font-weight:700;padding:5px 9px;border-radius:8px;' + (color || 'color:#bfdbfe;background:rgba(68,138,255,.18)') + '">' + esc(showName(n)) + '</span>';
        }).join('');
    }

    /**
     * 지도 단계 하나를 그린다(머리 탭 · 제목 · 지도 · 고른 구역 · [이전][다음]).
     * @param {number} k - 단계 번호 0~3
     * @returns {Object} 튜토리얼 단계
     * [연계] → makeMap · seaCenter / ← T.add
     */
    function stageStep(k) {
        var S = STAGES[k];
        return {
            id: S.id, group: 'zone', full: true, title: S.title,
            enter: function (ctx) {
                var p = ctx.data.place || ctx.recall('place');
                if (!p) { ctx.goto('zone-find'); return Promise.reject(new Error('고른 곳이 없어 찾기 화면으로')); }
                ctx.data.place = p;
                if (!_pickInit) { _picked = oldPicks(); _pickInit = true; }       // 이어 하기로 찾기 화면을 거치지 않고 들어왔다
                return loadZones();
            },
            leave: killMap,
            render: function (root, ctx) {
                var p = ctx.data.place, mapH = Math.max(240, Math.round(window.innerHeight * 0.54));
                var hasOld = Object.keys(_picked).some(function (z) { return _picked[z] === OLD; });
                // 고른 구역이 많아도 아래 단추가 밀리지 않게: 화면 높이는 고정, 지도가 먼저 줄고(180px 까지) 고른 구역 상자는 안에서 스크롤(사용자 2026-12-12)
                root.style.overflow = 'hidden';
                root.innerHTML =
                    '<div style="display:flex;gap:6px;margin-bottom:10px">' + STAGES.map(function (s, i) {
                        return '<span style="flex:1;text-align:center;font-size:.72rem;font-weight:700;padding:6px 2px;border-radius:8px;' +
                            (i === k ? 'background:#fbbf24;color:#0f172a' : 'background:rgba(255,255,255,.08);color:#94a3b8') + '">' + s.tab + '</span>';
                    }).join('') + '</div>' +
                    '<h1 style="margin:0 0 4px;font-size:1.15rem;line-height:1.35;font-weight:800;color:#fff">' + esc(p.name) + ' ' + S.title + '</h1>' +
                    '<p style="margin:0 0 8px;font-size:.8rem;color:#94a3b8;line-height:1.5">' +
                    (hasOld ? '<b style="color:#fde68a">전에 골라 둔 관심해역이 칠해져 있어요.</b> 그대로 두거나, 눌러서 빼거나 더하세요.' : '누르면 파랗게 칠해져요. 다시 누르면 빠져요.') +
                    (k ? ' 회색 ✓는 앞에서 고른 구역이에요.' : '') + ' 없으면 그냥 넘어가세요.</p>' +
                    '<div id="sgt-zone-map" style="flex:1 1 ' + mapH + 'px;min-height:180px;max-height:' + mapH + 'px;border-radius:14px;overflow:hidden;background:#dbeafe"></div>' +
                    '<div id="sgt-zone-chips" style="flex:0 1 auto;min-height:2.4rem;max-height:5.4rem;overflow-y:auto;display:flex;flex-wrap:wrap;align-content:flex-start;gap:6px;margin:10px 0"></div>' +
                    '<div id="sgt-zone-ask" style="display:none;flex:0 0 auto;background:#1c2338;border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:12px;margin-bottom:10px">' +
                    '<div style="font-size:.95rem;font-weight:800;color:#fff;margin-bottom:8px">이보다 더 멀리도 나가세요?</div>' +
                    '<div style="display:flex;gap:8px"><button class="sgt-big ghost" data-a="no" style="flex:1">아니요, 여기까지</button><button class="sgt-big" data-a="far" style="flex:1">네, 더 멀리</button></div></div>' +
                    '<div id="sgt-zone-btns" style="display:flex;flex:0 0 auto;gap:8px;margin-top:auto"><button class="sgt-big ghost" data-a="prev" style="flex:0 0 30%">이전</button>' +
                    '<button class="sgt-big" data-a="next" style="flex:1">' + (k === 3 ? '다음: 고른 해역 확인' : '다음') + '</button></div>';
                var chips = root.querySelector('#sgt-zone-chips');
                var fitMap = function () { var zm = window.__sgtZoneMap; if (zm && zm.updateSize) setTimeout(function () { zm.updateSize(); }, 0); };   // 상자 높이가 바뀌면 지도도 다시 맞춘다
                var paint = function () { chips.innerHTML = '<span style="font-size:.8rem;color:#94a3b8;align-self:center">고른 구역</span>' + chipsHtml(); fitMap(); };
                paint();
                makeMap(root.querySelector('#sgt-zone-map'), { stage: k, place: [p.lon, p.lat], center: seaCenter([p.lon, p.lat], S.zoom), zoom: S.zoom, onChange: paint });
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'prev') ctx.prev();
                    else if (a === 'next') {
                        if (k === 2) {       // 3단계 — 더 멀리 나가는지 묻는다
                            root.querySelector('#sgt-zone-ask').style.display = '';
                            root.querySelector('#sgt-zone-btns').style.display = 'none';
                            fitMap();
                        } else if (k === 3) ctx.goto('zone-all');
                        else ctx.next();
                    } else if (a === 'far') ctx.goto('zone-4');
                    else if (a === 'no') {
                        // 「여기까지」 — 4단계에서 골랐다가 돌아온 구역은 뺀다(말한 것과 저장되는 것이 같게)
                        Object.keys(_picked).forEach(function (z) { if (_picked[z] === 3) delete _picked[z]; });
                        ctx.goto('zone-all');
                    }
                };
            }
        };
    }

    /**
     * 이름으로 곳을 찾는다. 예: searchPlace('통영') → [{ name:'통영항', address:'경남 통영시…', lat:34.83, lon:128.43 }, …]
     * @param {string} q - 두 글자 이상
     * @returns {Promise<Array<Object>>} 못 찾거나 실패하면 빈 배열
     * [연계] → GET /api/search-place (해양종합정보 「위치 검색」과 같은 서버 길 — ocean_map.js searchLocation)
     */
    function searchPlace(q) {
        return fetch('/api/search-place?q=' + encodeURIComponent(q)).then(function (r) { return r.ok ? r.json() : null; })
            .then(function (j) {
                return ((j && j.documents) || []).slice(0, 5).map(function (d) {
                    return { name: d.place_name, address: d.address_name, lat: parseFloat(d.y), lon: parseFloat(d.x) };
                }).filter(function (d) { return isFinite(d.lat) && isFinite(d.lon); });
            }).catch(function () { return []; });
    }

    /**
     * 이 기기를 전부터 쓰던 사람인가 — 환영 화면 글을 가른다(처음: 「처음 오셨나요?」 / 쓰던 사람: 「제대로 사용 중이신가요?」).
     * 기준(사용자 확정 2026-12-11 「신규사용자는 처음 앱을 켠 사람이 되어야 할 것 같은데?」·「네가 추천한 방식으로 하자」):
     *   ① 사용자가 직접 남긴 것(관심해역 설정·조석 즐겨찾기·위치 즐겨찾기)이 하나라도 있으면 쓰던 사람
     *   ② 없더라도 이 기기에서 앱을 켠 것이 두 번째 이상이면 쓰던 사람
     *   둘 다 아니면 처음 켠 사람. 예: 새로 깐 앱 첫 실행 → false / 관심해역을 골라 둔 사람 → true
     * 앱이 켜질 때 스스로 적는 값(zone_guide_first_seen·기기 번호 등)은 보지 않는다 — 처음 켠 사람에게도 이미 있다(새 브라우저에서 실측).
     * 한계: 앱을 지웠다 다시 깔거나 휴대폰을 바꾼 사람은 처음 켠 사람으로 보인다(서버에 회원 정보가 없어 가릴 길이 없다).
     * @returns {boolean}
     * [연계] ← welcome / → localStorage 'seagnal_launch_count'(engagement/survey_user.js 가 실행마다 센다)
     */
    function isReturning() {
        try {
            if (['weatherAppSettings_v1', 'seagnal_tide_fav_v1', 'ocean_location_favorites_v1'].some(function (k) { return localStorage.getItem(k) != null; })) return true;
            return (parseInt(localStorage.getItem('seagnal_launch_count'), 10) || 0) >= 2;
        } catch (e) { return false; }
    }

    /**
     * 「홈 화면에 추가」 안내를 켤지 — **켰다(2026-12-13).** 사용자 「아이폰도 이제 푸시알림 정상 작동하게 공개하자.」
     * 켜 두어도 실제로 내는 것은 서버 「웹 구독 받기」 스위치가 켜져 있을 때만이다(welcome 의 enter → webSubOpen, tutorial.design.md §20).
     *   스위치가 꺼져 있으면 홈 화면 앱에서 구독할 곳이 없다 — 그때 「홈 화면에 추가하세요」를 말하지 않는다(독립 검토 2026-12-13).
     */
    var A2HS_ON = true;

    /**
     * 아이폰·아이패드인가 — 웹 푸시 쪽과 **같은 판정 한 곳**을 쓴다(window.SeagnalWebPush.isIosDevice, js/push/web_push_general.js).
     * 예: iosDevice('… iPhone …', 0) → true / iosDevice('… Macintosh …', 5) → 그 함수가 있으면 true(아이패드), 없으면 false
     * @param {string} ua - navigator.userAgent @param {number} [touch] - navigator.maxTouchPoints(안 주면 지금 기기 값) @returns {boolean}
     * [연계] ← a2hsShould · iosOtherShould / 웹 푸시 세션 인계 2026-12-12 「아이폰·아이패드 판별은 한 곳을 같이 씁니다 … 함수가 없으면 종전 글자 판정으로」
     * [왜] 아이패드 사파리는 자기를 맥이라고 알린다 — 글자(iPhone|iPad|iPod)만 보면 아이패드가 PC 로 빠진다.
     *   ⚠실제 아이패드에서 그렇게 읽히는지는 실기 확인 전(웹 푸시 세션 인계글 — 내가 확인한 것이 아니다).
     */
    function iosDevice(ua, touch) {
        var W = window.SeagnalWebPush;
        if (W && typeof W.isIosDevice === 'function') return !!W.isIosDevice(ua, touch === undefined ? navigator.maxTouchPoints : touch);
        return /iPhone|iPad|iPod/i.test(String(ua || ''));
    }

    /**
     * 이 접속자에게 「홈 화면에 추가」 안내를 낼 사람인가(켜짐 여부와 무관한 순수 판정).
     * 예: a2hsShould('…iPhone OS 17_4… Version/17.4 Mobile/15E148 Safari/604.1', false, false) → true
     *     같은 글자 + 홈 화면 아이콘(standalone=true) → false / 안드로이드 → false / 아이폰 크롬(CriOS) → false / iOS 16.3 → false
     * @param {string} ua - navigator.userAgent @param {boolean} standalone - 홈 화면 아이콘으로 열었나 @param {boolean} native - 앱(Capacitor) 안인가
     * @param {number} [touch] - navigator.maxTouchPoints(안 주면 지금 기기 값 — 아이패드 판별용, iosDevice)
     * @returns {boolean}
     * [연계] ← a2hsWanted · 시험(test_tutorial.js)  / 판별식은 2026-12-14 까지 push/web_push.js(관리자 시험 카드 — 뺐다)에 있던 isIos·isStandalone·isNative 와 같다
     * [왜 이 범위] 사용자 「아이폰 사파리 웹으로 접속한 사람이면(홈화면 x)」. 안드로이드 웹은 앱으로 받게 한다(사용자 결정 2026-12-11).
     *   아이폰의 다른 브라우저·앱 안 브라우저는 홈 화면 추가가 되는지 확인하지 못해 뺐다. iOS 16.4 미만은 추가해도 웹 푸시가 안 된다(애플 공개 조건).
     */
    function a2hsShould(ua, standalone, native, touch) {
        var u = String(ua || '');
        if (native || standalone || !iosDevice(u, touch)) return false;
        if (!/Safari\//i.test(u) || /CriOS|FxiOS|EdgiOS|NAVER\(inapp|DaumApps|KAKAOTALK|Whale\//i.test(u)) return false;
        // 아이패드 사파리는 자기를 맥이라고 알려 「OS 17_4」 글자가 없다 — 그때는 사파리 판(Version/17.4)으로 본다
        var m = u.match(/OS (\d+)_(\d+)/) || u.match(/Version\/(\d+)\.(\d+)/);
        return !!m && (parseInt(m[1], 10) > 16 || (parseInt(m[1], 10) === 16 && parseInt(m[2], 10) >= 4));
    }

    /**
     * 아이폰인데 사파리가 아닌 곳(크롬·네이버·다음·카카오톡 안 브라우저 등)으로 들어온 사람인가 — 「사파리로 열어 주세요」를 먼저 알린다.
     * 예: iosOtherShould('…iPhone OS 17_4… CriOS/125.0 Mobile/15E148 Safari/604.1', false, false) → true / 사파리 → false / 홈 화면 아이콘·앱 → false
     * @param {string} ua @param {boolean} standalone @param {boolean} native @returns {boolean}
     * [연계] ← iosOtherWanted · test_tutorial.js / 사용자 2026-12-12 「아이폰의 크롬·카카오톡 안 브라우저에는 사파리로 열라는 문구와 그냥 보기」 · 「네이버, 다음도 포함해줘」
     * [왜 16.4 를 안 따지나] 여기서는 홈 화면 추가를 시키지 않고 사파리로 보내기만 한다 — 판은 사파리에 가서 a2hsShould 가 따진다.
     */
    function iosOtherShould(ua, standalone, native, touch) {
        var u = String(ua || '');
        return !native && !standalone && iosDevice(u, touch) && !a2hsShould(u, false, false, touch) &&
            (!/Safari\//i.test(u) || /CriOS|FxiOS|EdgiOS|NAVER\(inapp|DaumApps|KAKAOTALK|Whale\//i.test(u));
    }
    /**
     * 글자를 복사한다 — 새 방식(navigator.clipboard)이 없거나 막히면 옛 방식(임시 입력 칸 + execCommand)으로 한 번 더.
     * 예: copyText('https://seagnal-server.fly.dev').then(성공, 실패)
     * @param {string} text @returns {Promise<void>} 둘 다 안 되면 reject
     * [연계] ← ios-other 의 주소 상자 / [왜 두 번] 카카오톡 같은 앱 안 브라우저는 새 방식이 막혀 있을 수 있다(기기로 확인하지 못함)
     */
    function copyText(text) {
        var old = function () {
            return new Promise(function (resolve, reject) {
                var t = document.createElement('textarea');
                t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;left:-9999px;top:0;font-size:16px';
                document.body.appendChild(t); t.select(); t.setSelectionRange(0, text.length);
                var ok = false, err = null;
                try { ok = document.execCommand('copy'); } catch (e) { err = e; }
                document.body.removeChild(t);
                if (ok) resolve(); else reject(err || new Error('execCommand copy 가 false'));
            });
        };
        if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(old);
        return old();
    }

    function iosOtherWanted() {
        if (!A2HS_ON) return false;
        var standalone = false;
        try { standalone = !!((window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true); } catch (e) { standalone = false; }
        var cap = window.Capacitor;
        return iosOtherShould(navigator.userAgent, standalone, !!(cap && cap.isNativePlatform && cap.isNativePlatform()));
    }

    /** 지금 이 화면에서 안내를 낼까 — 켜져 있고(A2HS_ON) 대상일 때만.  [연계] ← welcome 의 enter · ios-ask·ios-a2hs·ios-go 의 enter */
    function a2hsWanted() {
        if (!A2HS_ON) return false;
        var standalone = false;
        try { standalone = !!((window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true); } catch (e) { standalone = false; }
        var cap = window.Capacitor;
        return a2hsShould(navigator.userAgent, standalone, !!(cap && cap.isNativePlatform && cap.isNativePlatform()));
    }

    /**
     * 서버 「웹 구독 받기」 스위치가 켜져 있나 — 웹 푸시 쪽 함수(SeagnalWebPush.fetchStatus)로 그 자리에서 읽는다. 읽지 못하면 false.
     * 예: 스위치 켜짐 → Promise<true> · 꺼짐·서버 응답 없음·웹 푸시 파일 없음 → Promise<false>
     * @returns {Promise<boolean>}
     * [연계] ← welcome 의 enter(아이폰 사파리·다른 브라우저 안내를 낼지) / → js/push/web_push_general.js fetchStatus → GET /api/web-subscribe-status
     * [왜] 설정 창의 같은 안내 카드(SeagnalWebPush.guideKind)도 이 스위치가 켜져 있을 때만 나온다 — 꺼져 있으면 홈 화면 앱에서 구독할 곳이 없다.
     *   없으면: 스위치를 켜기 전에 이 파일이 배포되거나, 운영 중 스위치를 끄면 「홈 화면에 추가해야 알림을 받는다」를 따라 한 사람이 알림을 켤 길이 없다(독립 검토 2026-12-13).
     */
    function webSubOpen() {
        var W = window.SeagnalWebPush;
        if (!W || typeof W.fetchStatus !== 'function') return Promise.resolve(false);
        return Promise.resolve().then(function () { return W.fetchStatus(); }).then(function (v) { return v === true; }, function () { return false; });
    }

    /** 구글 플레이의 SEA:GNAL 앱 주소 — 안드로이드 웹 접속자에게 권한다.  [연계] → and-ask 의 [앱 다운로드 하기] */
    var ANDROID_APP_URL = 'https://play.google.com/store/apps/details?id=com.seagnal.app';

    /**
     * 안드로이드에서 앱이 아니라 웹 브라우저로 들어온 사람인가 — 「앱을 써 보세요」를 먼저 권한다.
     * 예: andShould('… Android 14 … Chrome/125 Mobile Safari/537.36', false) → true / 앱 안(native) → false / 아이폰·PC → false
     * @param {string} ua - navigator.userAgent @param {boolean} native - 앱(Capacitor) 안인가 @returns {boolean}
     * [연계] ← andWanted() · test_tutorial.js / 사용자 결정 2026-12-11 「(안드로이드는) 반드시 앱을 통해서」 · 2026-12-12 「SEA:GNAL 앱을 사용해보세요」
     */
    function andShould(ua, native) { return !native && /Android/i.test(String(ua || '')); }
    function andWanted() {
        var cap = window.Capacitor;
        return andShould(navigator.userAgent, !!(cap && cap.isNativePlatform && cap.isNativePlatform()));
    }

    // ========================================================================
    // [알림 허용을 튜토리얼 안에서 묻기] (2026-12-12 · 설계 tutorial.design.md §15)
    // ========================================================================

    /**
     * 「앱을 처음 켠 사람에게 튜토리얼을 저절로 띄우고, 알림 허용도 튜토리얼이 대신 묻는다」 스위치 — **켰다(2026-12-13).**
     * 켜면: ①새로 설치한 앱의 첫 실행에서 튜토리얼이 저절로 열리고 ②앱을 켜자마자 뜨던 알림 허용 창을 미뤄 관심해역 저장 다음에 묻는다.
     * 꺼져 있으면 ①②는 없고, 손으로 연 튜토리얼에서 「아직 허용하지 않은 기기」에만 알림 화면이 나온다.
     * [왜 켰나] 사용자 2026-12-13(실기 사진과 함께): 「아직 앱 시작할때 이렇게 나오는데 반영이 안된거야? … 중간에 허용하는절차 가지는건 반영하자고햇잖아」
     *   — 2026-12-12 「아직 트리거는 놔두고」로 꺼 두었던 것을 이 말로 켠다. 대상은 새로 설치한 앱의 첫 실행뿐이다(쓰던 사람·브라우저는 그대로).
     */
    var FIRST_RUN_ON = true;
    T._push = { adapter: null };        // 시험·점검용 손잡이(adapter 를 꽂으면 그 기기인 것처럼 돈다)

    /**
     * 이번 실행이 「첫 실행 튜토리얼」 대상인가 — 스크립트가 읽힐 때 한 번만 정한다(앱 쪽 알림 코드와 튜토리얼이 같은 답을 봐야 한다).
     * 대상: 스위치 켜짐 + 설치 앱 + 쓰던 흔적 없음(isReturning 아님) + 튜토리얼을 연 적 없음.
     * [연계] → T.holdPushAsk(capacitor-plugins.js initPushNotifications 가 묻는다) · 아래 자동 열기
     */
    var _firstRun = (function () {
        try {
            var cap = window.Capacitor;
            return FIRST_RUN_ON && !!(cap && cap.isNativePlatform && cap.isNativePlatform()) && !isReturning() && !T.saved().step;
        } catch (e) { return false; }
    })();

    /** 앱을 켜자마자 묻던 알림 허용을 이번 실행에서는 미룰까 — 첫 실행 튜토리얼이 대신 묻는다.  [연계] ← capacitor-plugins.js initPushNotifications */
    T.holdPushAsk = function () { return _firstRun; };

    /**
     * 이 기기에서 알림 허용을 다루는 손잡이. 없으면(null) 알림 화면은 아예 나오지 않는다.
     * 모양: { platform:'android'|'ios', state():Promise<글자>, request():Promise<글자>, openSettings?:함수 }
     *   state — 지금 허용 상태(시스템 창을 띄우지 않는다) / request — 시스템 허용 창을 띄우고, 허용되면 구독까지 건다
     * 설치 앱: capacitor-plugins.js 가 window.SeagnalPushPerm 으로 내놓는다.
     * 아이폰·아이패드 홈 화면 아이콘: webPushPerm() — 설정 창 「푸시 알림 받기」와 같은 함수(js/push/web_push_general.js)를 부른다.
     *   (종전 계획은 웹 푸시 쪽이 SeagnalTutorial.iosPush 에 꽂는 것이었다 — 그쪽 파일을 건드리지 않으려고 이쪽에서 그 함수들을 불러 만든다. 2026-12-13)
     * [연계] ← push-why·push-on·push-denied·push-skip · T.beforeClose
     */
    function pushPerm() {
        if (T._push.adapter) return T._push.adapter;                 // 시험용
        var cap = window.Capacitor;
        if (cap && cap.isNativePlatform && cap.isNativePlatform()) return window.SeagnalPushPerm || null;
        return webPushPerm();
    }

    /**
     * 아이폰·아이패드 홈 화면 앱의 알림 손잡이(pushPerm 과 같은 모양). 홈 화면 앱이 아니면(사파리 탭·안드로이드 웹·PC) null — 알림 화면이 안 나온다.
     * 모두 window.SeagnalWebPush(js/push/web_push_general.js)의 공개 함수만 부른다 — 설정 창과 판정·구독이 갈리지 않게.
     *   state — 서버가 구독을 받지 않으면(「웹 구독 받기」 꺼짐 · 관리자·이미 구독한 기기 아님 = 설정 창에 「푸시 알림」 탭이 없는 기기) null.
     *           알림 권한이 'denied' → 'denied' / 권한 'granted' 이고 서버 명단에 넣은 표시(MARK_KEY)가 있으면 → 'granted' / 그 밖 → 'prompt'.
     *           (권한만 있고 표시가 없으면 — 지난번 서버 등록이 끊긴 기기 — 'prompt': 물으면 창 없이 곧바로 등록까지 마친다)
     *           (표시가 있는데 「푸시 알림 받기」를 꺼 둔 기기는 'granted' — 설치 앱처럼 그 선택을 튜토리얼이 되돌리지 않는다)
     *   request — enable()(권한 묻기 → 구독 → 서버 명단). ★누른 그 자리에서 기다림 없이 불러야 한다 — pushAsk 가 그렇게 부른다.
     *           허용·등록 끝 → 'granted' / 허용 안 함 → 'denied' / 답 없음 → 'prompt' / 허용했는데 등록 실패 → Error(userMessage: 까닭)
     *   selfTestTarget — 이 기기 구독 주소 {endpoint}(서버 routes/push_self_test.js 가 명단과 대조). again 이면 설정을 서버에 한 번 더 보낸 뒤(resend).
     *   openSettings 는 없다 — 웹에서 아이폰 설정 앱을 여는 길을 확인하지 못했다(「휴대폰 설정 열기」 단추가 안 나온다).
     * 예: 홈 화면 앱 + 스위치 켜짐 + 처음 → state() → 'prompt' · request() → 아이폰 허용 창 → [허용] → 'granted'
     * @returns {Object|null}
     * [연계] ← pushPerm / → SeagnalWebPush.active·supported·fetchStatus·visible·enable·resend·MARK_KEY · navigator.serviceWorker(구독 주소)
     * [왜] 사용자 2026-12-13 「아이폰도 이제 푸시알림 정상 작동하게 공개하자.」 — 사파리에서 홈 화면 추가를 권한 뒤(A2HS_ON),
     *   홈 화면 앱의 튜토리얼이 ② 특보 알림을 묻지 않으면 알림을 켜는 길이 설정 창뿐이다.
     */
    function webPushPerm() {
        var W = window.SeagnalWebPush;
        if (!W || typeof W.active !== 'function' || !W.active()) return null;
        return {
            platform: 'ios',
            state: function () {
                if (!W.supported()) return Promise.resolve(null);                 // iOS 16.4 미만 등 — 웹 푸시 자체가 없다
                // 화면을 열 때 읽어 둔 값(syncOnOpen)이 아직 없거나 닫힘이면 한 번 더 읽는다(튜토리얼이 그보다 먼저 이 화면에 올 수 있다)
                return Promise.resolve(W.visible() || W.fetchStatus()).then(function () {
                    if (!W.visible()) return null;
                    var perm = window.Notification && window.Notification.permission;
                    if (perm === 'denied') return 'denied';
                    var mark = false;
                    try { mark = localStorage.getItem(W.MARK_KEY) === '1'; } catch (e) { mark = false; }
                    return (perm === 'granted' && mark) ? 'granted' : 'prompt';
                });
            },
            request: function () {
                return W.enable().then(function (r) {
                    if (r && r.ok) return 'granted';
                    if (r && r.reason === 'denied') return 'denied';
                    if (r && r.reason === 'dismissed') return 'prompt';
                    var e = new Error((r && r.message) || '알림을 켜지 못했어요.');
                    e.userMessage = e.message; e.reason = r && r.reason;
                    throw e;
                });
            },
            selfTestTarget: function (again) {
                return Promise.resolve(again ? W.resend() : null).then(function () {
                    return navigator.serviceWorker.getRegistration();
                }).then(function (reg) { return reg ? reg.pushManager.getSubscription() : null; })
                    .then(function (sub) { return sub && sub.endpoint ? { endpoint: sub.endpoint } : null; });
            }
        };
    }

    /**
     * 지금 알림 허용 상태를 세 가지로 줄여 읽는다. 예: 'prompt-with-rationale'·'default' → 'prompt'
     * @returns {Promise<string|null>} 'granted' | 'denied' | 'prompt' | null(손잡이 없음·읽기 실패·모르는 값)
     * [연계] ← 알림 화면들의 enter
     */
    function pushState() {
        var p = pushPerm();
        if (!p) return Promise.resolve(null);
        return Promise.resolve().then(function () { return p.state(); }).then(pushNorm, function (e) { console.warn('[튜토리얼] 알림 허용 상태 읽기 실패', e); return null; });
    }
    function pushNorm(v) {
        if (v === 'granted' || v === 'denied') return v;
        return (v === 'prompt' || v === 'prompt-with-rationale' || v === 'default') ? 'prompt' : null;
    }

    /**
     * 관심해역을 방금 정한 사람의 알림 대상이 「모든 해역」이면 「관심 해역」으로 맞춘다(이 화면에서 직접 [모든 해역]을 고른 뒤에는 건드리지 않는다).
     * @param {Object} ctx - 단계 문맥(ctx.data.pushAllChosen: 이번 튜토리얼에서 [모든 해역 알림 받기]를 눌렀다)
     * [연계] ← zone-done · push-on 의 render / → ZoneSetupApi.setPushInterest(zone_setup.js)
     * [왜] 사용자 원문(2026-12-13): 「관심해역 알림만 받기가 아니라 관심해역만 알림받기가 설정되었다, 모든 해역 알림받기를 하려면
     *      버튼을 눌러라 라고하고 특보 알림이 많아져 추천하지 않는다는식으로 수정 필요」
     */
    function targetAuto(ctx) {
        var A = window.ZoneSetupApi;
        if (A && A.pushTarget() === 'all' && !ctx.data.pushAllChosen) A.setPushInterest();
    }

    /**
     * 알림 대상 상자(붉은 계열). 「관심 해역」이면 [모든 해역 알림 받기](추천하지 않음), 「모든 해역」이면 [관심해역만 받기로 되돌리기].
     * @returns {string} HTML
     * [연계] ← zone-done · push-on 의 render · targetFlip / 마크업: #sgt-tgt, data-a="tgt"
     * [왜] 사용자 원문(2026-12-13): 「그리고 약간 붉은색 계열로 바꿔줬으면 좋겠는데」
     */
    function targetBoxHtml() {
        var all = window.ZoneSetupApi.pushTarget() === 'all';
        return '<div id="sgt-tgt" style="background:rgba(248,113,113,.1);border:1px solid rgba(248,113,113,.35);border-radius:12px;padding:12px">' +
            '<div style="font-weight:700;color:#fff">' + (all ? '모든 해역의 특보 알림을 받도록 바꿨어요' : '관심해역 특보만 알림을 받도록 설정했어요') + '</div>' +
            '<div style="font-size:.8rem;color:#cbd5e1;margin:4px 0 8px">' + (all ? '<b style="color:#fca5a5">특보 알림이 매우 많아질 수 있어요.</b>'
                : '모든 해역의 알림을 받으려면 아래 단추를 누르세요. <b style="color:#fca5a5">특보 알림이 매우 많아져 추천하지 않아요.</b>') + '</div>' +
            '<button class="sgt-big" data-a="tgt" style="padding:10px 0;font-size:.9rem;' + (all ? 'background:transparent;border:1px solid #475569;color:#e2e8f0' : 'background:rgba(248,113,113,.16);border:1px solid #f87171;color:#fecaca') + '">' +
            (all ? '관심해역만 받기로 되돌리기' : '모든 해역 알림 받기') + '</button></div>';
    }

    /**
     * 알림 대상 상자의 단추 — 「관심 해역」↔「모든 해역」을 바꿔 저장하고 상자를 다시 그린다.
     * @param {Object} ctx - 단계 문맥   @param {HTMLElement} root - 화면 뿌리
     * [연계] ← zone-done · push-on 의 단추(data-a="tgt") / → ZoneSetupApi.setPushAll · setPushInterest
     */
    function targetFlip(ctx, root) {
        // 다시 그린 단추가 같은 자리에 생겨 두 번 빨리 누르면 바꿨다가 곧바로 되돌린다 — 0.45초 안의 둘째 누름은 무시(검토 2026-12-13).
        var now = Date.now();
        if (now - (ctx.data.tgtFlipAt || 0) < 450) return;
        ctx.data.tgtFlipAt = now;
        var A = window.ZoneSetupApi, toAll = A.pushTarget() !== 'all';
        if (toAll) A.setPushAll(); else A.setPushInterest();
        ctx.data.pushAllChosen = toAll;
        var box = root.querySelector('#sgt-tgt');
        if (box) box.outerHTML = targetBoxHtml();
    }

    /**
     * 관심해역 저장 화면(T17)의 알림 대상 물음 — 이미 알림을 받는 기기가 관심해역을 다시 정했을 때 「관심해역만 / 모든 해역」을 고르게 한다.
     *   지금 고른 쪽에 ✓ 를 단다. 고르지 않고 넘어가면 알림 대상은 그대로다(몰래 바꾸지 않는다).
     * 예: 모든 해역을 받던 사람이 [튜토리얼 다시하기]로 제주 1곳을 저장 → 「지금은 모든 해역의 특보 알림을 받고 있어요」 + [관심해역만 (추천)] [✓ 모든 해역]
     * @returns {string} HTML
     * [연계] ← zone-done 의 render · targetPick / 마크업: #sgt-tgt-ask, data-a="tgt-int" | "tgt-all"
     * [왜] 사용자 원문(2026-12-14): 「아이폰에서 튜토리얼 다시하기로 일부해역에 대해서만 관심해역 지정했는데 설정들어가보니 이렇게 모든해역받기로
     *      되어있는데 다시 관심해역을 설정하는경우 다시한번 관심해역만 받을건지 모든해역 받을건지 물어보는 절차가필요할것같은데? 확인해봐」 ·
     *      「안드로이드도 마찬가지야」 — 종전(2026-12-13 「안보여주는게 좋겠어.」)에는 이미 허용한 기기에 아무것도 묻지 않았다(설계 §22).
     */
    function targetAskHtml() {
        var all = window.ZoneSetupApi.pushTarget() === 'all';
        var on = 'background:rgba(255,255,255,.14);border:1px solid #e2e8f0;color:#fff;font-weight:700';
        var off = 'background:transparent;border:1px solid #475569;color:#94a3b8;font-weight:400';
        return '<div id="sgt-tgt-ask" style="background:rgba(248,113,113,.1);border:1px solid rgba(248,113,113,.35);border-radius:12px;padding:12px">' +
            '<div style="font-weight:700;color:#fff">특보 알림은 어느 바다 것을 받을까요?</div>' +
            '<div style="font-size:.8rem;color:#cbd5e1;margin:4px 0 8px">지금은 <b style="color:#fff">' + (all ? '모든 해역' : '관심해역') + '</b>의 특보 알림을 받고 있어요. ' +
            '<b style="color:#fca5a5">모든 해역은 특보 알림이 매우 많아져 추천하지 않아요.</b></div>' +
            '<div style="display:flex;gap:8px">' +
            '<button class="sgt-big" data-a="tgt-int" style="flex:1;padding:10px 0;font-size:.85rem;' + (all ? off : on) + '">' + (all ? '' : '✓ ') + '관심해역만 (추천)</button>' +
            '<button class="sgt-big" data-a="tgt-all" style="flex:1;padding:10px 0;font-size:.85rem;' + (all ? on : off) + '">' + (all ? '✓ ' : '') + '모든 해역</button>' +
            '</div></div>';
    }

    /**
     * 알림 대상 물음의 단추 — 고른 쪽으로 저장하고 상자를 다시 그린다. 이미 그쪽이어도 저장한다(「사용자가 정했다」 표시가 남아 한 번 맞춤이 뒤에 되돌리지 않는다).
     * @param {HTMLElement} root - 화면 뿌리   @param {boolean} toAll - true 면 모든 해역
     * [연계] ← zone-done 의 단추(data-a="tgt-int" | "tgt-all") / → ZoneSetupApi.setPushAll · setPushInterest(zone_setup.js _setPushTarget — push_interest_migrated_v1 표시)
     */
    function targetPick(root, toAll) {
        var A = window.ZoneSetupApi;
        if (toAll) A.setPushAll(); else A.setPushInterest();
        var box = root.querySelector('#sgt-tgt-ask');
        if (box) box.outerHTML = targetAskHtml();
    }

    /**
     * 「곧 이런 창이 나옵니다」 그림 — 기기에 맞는 시스템 허용 창 모양([허용]에 노란 테두리). 진짜 창이 아니라 예시 그림이다.
     * @param {string} platform - 'ios' 면 아이폰 모양, 그 밖은 안드로이드 모양
     * [연계] ← push-why · push-skip / 시안 ⑥ P1 · ⑦ Q1
     */
    function sysBoxHtml(platform) {
        var cap = '<div style="font-size:.7rem;font-weight:700;color:#94a3b8;margin-bottom:6px">곧 이런 창이 나옵니다 (예시 그림)</div>';
        if (platform === 'ios') {
            return '<div>' + cap + '<div style="background:#f2f2f7;border-radius:14px;overflow:hidden">' +
                '<div style="padding:16px 14px 12px;text-align:center;color:#000"><div style="font-weight:700;font-size:.9rem;line-height:1.35">‘SEA:GNAL’에서 알림을 보내고자 합니다.</div>' +
                '<div style="font-size:.75rem;line-height:1.4;margin-top:6px">경고, 사운드 및 아이콘 배지가 알림에 포함될 수 있습니다.</div></div>' +
                '<div style="display:flex;border-top:1px solid #c6c6c8"><span style="flex:1;text-align:center;color:#007aff;padding:11px 0;border-right:1px solid #c6c6c8">허용 안 함</span>' +
                '<span style="flex:1;text-align:center;color:#007aff;font-weight:700;padding:11px 0;box-shadow:inset 0 0 0 3px #ffd54a">허용</span></div></div></div>';
        }
        // 안드로이드: 화면 아래에서 올라오는 어두운 창(사용자 실기 사진 2026-12-13 · 앱 표시 이름 「바다:그 날」)
        return '<div>' + cap + '<div style="background:#3a3644;border-radius:18px;padding:14px 14px 10px;text-align:center">' +
            '<i class="fa-regular fa-bell" aria-hidden="true" style="color:#3b6cff;font-size:1.2rem"></i>' +
            '<div style="font-size:.85rem;font-weight:700;line-height:1.5;color:#fff;margin:8px 0 8px">바다:그 날에서 알림을 보내도록 허용하시겠습니까?</div>' +
            '<div style="font-size:.9rem;font-weight:700;color:#fff;padding:9px 0;border-radius:10px;outline:3px solid #ffd54a;outline-offset:-2px;margin:0 22%">허용</div>' +
            '<div style="font-size:.9rem;font-weight:700;color:#fff;padding:9px 0;opacity:.55">허용 안함</div></div></div>';
    }

    /**
     * 알림 화면에서 [알림 허용하러 가기]를 눌렀을 때 — 시스템 허용 창을 띄우고, 답에 따라 다음 화면으로 간다.
     * 허용 → push-on / 허용 안 함 → push-denied / 창을 그냥 닫음·오류 → 하던 길(조석 또는 닫기)
     * @param {Object} ctx @param {HTMLElement} btn - 누른 단추(두 번 누르지 못하게 잠근다)
     * [연계] ← push-why · push-skip · push-denied / → pushPerm().request (앱: capacitor-plugins.js SeagnalPushPerm.request — 허용되면 등록까지 한다 ·
     *        아이폰 홈 화면 앱: webPushPerm().request → SeagnalWebPush.enable)
     */
    function pushAsk(ctx, btn) {
        var p = pushPerm(), from = T.current(), fail = null;
        if (!p) { pushLeave(ctx); return; }
        if (btn) btn.disabled = true;
        ctx.data.pushAsked = true;                       // 이번 튜토리얼에서 한 번 물었다 — 닫을 때 다시 붙잡지 않는다
        // ★request 는 누른 그 자리에서 기다림 없이 부른다 — 아이폰은 사용자가 누른 동작 안에서만 권한 창을 띄운다(2026-12-13 아이폰 공개).
        //   종전에는 한 박자 뒤(Promise.then)에 불렀다 — 그래도 창이 뜨는지는 확인하지 못해 확실한 쪽으로 바꿨다. 던진 오류는 실패로 받는다.
        var asked;
        try { asked = p.request(); } catch (e0) { asked = Promise.reject(e0); }
        Promise.resolve(asked).then(pushNorm, function (e) { console.warn('[튜토리얼] 알림 허용 요청 실패', e); fail = e; return null; })
            .then(function (st) {
                if (!T.isActive() || T.current() !== from) return;      // 창이 떠 있는 사이 튜토리얼이 닫혔거나 다른 화면으로 갔다
                if (st === 'granted') { ctx.data.pushResult = 'granted'; ctx.goto('push-on'); return; }
                // 허용은 했는데 등록이 안 됐다(아이폰 홈 화면 앱 — 인터넷 끊김 등): 까닭을 단추 위에 보이고 그 자리에 남는다. 다시 누르면 창 없이 등록만 다시 한다.
                //   없으면: [허용]을 눌렀는데 아무 말 없이 다음 단계로 넘어가, 알림이 켜진 줄 안다.
                if (!st && fail && fail.userMessage && btn) { pushFailNote(btn, fail.userMessage); btn.disabled = false; return; }
                if (!st) { pushLeave(ctx); return; }                    // 요청이 실패했거나 값을 못 읽음 — 붙잡지 않는다
                // 허용이 아니면 모두 「알림이 꺼져 있어요」로. 안드로이드는 처음 한 번 거절하면 'denied' 가 아니라
                //   'prompt-with-rationale'(한 번 더 물을 수 있음)을 준다 — 그때는 [다시 허용 창 열기]를 보여 준다(pushReask).
                //   (실기 2026-12-13: [허용 안함]을 눌렀는데 안내 없이 다음 단계로 넘어갔다 — 이 값을 「창만 닫음」으로 다뤘던 탓)
                ctx.data.pushResult = 'denied'; ctx.data.pushReask = (st === 'prompt');
                if (from === 'push-denied') { if (ctx.data.pushDeniedRoot) pushDeniedDraw(ctx.data.pushDeniedRoot, ctx); }
                else ctx.goto('push-denied');
            });
    }

    /**
     * 알림 단추 바로 위에 실패 까닭 한 줄을 보인다(이미 있으면 글만 바꾼다).
     * 예: pushFailNote(단추, '서버에 등록하지 못했습니다. 다시 눌러 주세요.')
     * @param {HTMLElement} btn - 누른 단추  @param {string} text - 보일 글(글자 그대로 넣는다 — HTML 아님)
     * [연계] ← pushAsk(아이폰 홈 화면 앱에서 허용 뒤 등록 실패 — webPushPerm().request 의 userMessage)
     */
    function pushFailNote(btn, text) {
        var prev = btn.previousElementSibling, el = (prev && prev.className === 'sgt-push-fail') ? prev : null;
        if (!el) {
            el = document.createElement('div');
            el.className = 'sgt-push-fail';
            el.style.cssText = 'font-size:.8rem;line-height:1.5;color:#fde68a;white-space:pre-line';
            btn.parentNode.insertBefore(el, btn);
        }
        el.textContent = text;
    }

    /**
     * 「알림이 꺼져 있어요」 화면을 그린다. 한 번 더 물을 수 있는 상태(ctx.data.pushReask)면 [다시 허용 창 열기]가 맨 위에 온다.
     * 예: 안드로이드 처음 거절 → 「지금 다시 허용할 수 있어요」 + [다시 허용 창 열기] /
     *     아이폰 홈 화면 앱이 설정에서 허용하고 돌아와 저절로 등록하는 중(ctx.data.pushAutoBusy) → 「알림을 켜는 중이에요…」(단추 없음) /
     *     그 등록을 아이폰이 받아 주지 않음(pushReask + 권한은 허용) → 「이 기기의 알림은 허용되어 있어요. 아래 단추를 눌러 알림 켜기를 마쳐 주세요.」 + [알림 켜기 마치기](창 없이 등록만)
     * @param {HTMLElement} root - 화면 뿌리   @param {Object} ctx - 단계 문맥
     * [연계] ← push-denied 의 render·돌아오기(back) · pushAsk(이 화면에서 다시 물은 뒤) / → pushAsk · pushLeave · SeagnalPushPerm.openSettings
     */
    // 안드로이드 휴대폰 설정의 앱 목록에는 「바다:그 날」로 보인다(android/app/src/main/res/values/strings.xml app_name) — 「SEA:GNAL」로 쓰면 못 찾는다(검토 2026-12-13).
    //   아이폰 홈 화면 앱 이름은 manifest.json short_name 「SEA:GNAL」.
    function pushDeniedDraw(root, ctx) {
        var p = pushPerm(), ios = !!(p && p.platform === 'ios'), busy = !!ctx.data.pushAutoBusy, re = !busy && !!ctx.data.pushReask;
        // 아이폰에서 권한은 이미 허용(설정에서 켬) — 단추는 창을 띄우지 않고 등록만 한다(사용자 2026-12-14 「1번으로 해서 업데이트하고 시험해보자」)
        var allowed = ios && !!(window.Notification && window.Notification.permission === 'granted');
        root.innerHTML = '<div class="sgt-card">' + pushProg(ctx) + '<span style="font-size:.8rem;font-weight:700;color:#fca5a5">알림이 꺼져 있어요</span>' +
            '<h1>지금은 특보 알림을<br>받을 수 없어요</h1>' +
            '<p>' + (busy ? '설정에서 알림을 허용하셨어요. <b style="color:#fff">알림을 켜는 중이에요…</b>'
                // 「설정에서 허용하셨어요」·「누르면 끝나요」라고 단정하지 않는다 — 시스템 창에서 허용한 채 등록만 안 된 사람도 여기 오고, 인터넷이 끊겼으면 눌러도 또 실패한다(독립 검토 2026-12-14)
                : re && allowed ? '이 기기의 알림은 허용되어 있어요. <b style="color:#fff">아래 단추를 눌러 알림 켜기를 마쳐 주세요.</b>'
                : '이 기기에서 SEA:GNAL 알림이 허용되어 있지 않습니다. ' + (re ? '<b style="color:#fff">지금 다시 허용할 수 있어요.</b> 아래 단추를 누르고, 뜨는 창에서 [허용]을 눌러 주세요.'
                : '<b style="color:#fff">' + (ios ? '아이폰 설정 › 알림 › SEA:GNAL › 알림 허용' : '휴대폰 설정 › 앱 › 바다:그 날 › 알림') + '</b>에서 켤 수 있어요.')) + '</p>' +
            (re ? '<button class="sgt-big" data-a="ask">' + (allowed ? '알림 켜기 마치기' : '다시 허용 창 열기') + '</button>' : '') +
            (p && typeof p.openSettings === 'function' ? '<button class="sgt-big' + (re ? ' ghost' : '') + '" data-a="set">휴대폰 설정 열기</button>' : '') +
            // 켜는 중(busy)에는 [알림 없이 계속하기]가 아니다 — 등록은 멈출 수 없어 끝까지 가므로(사용자가 설정에서 직접 켰다) 그 글은 거짓이 된다.
            //   그래서 「기다리지 않고 계속하기」로 보이고, 「알림 없이」 표시(pushNoAsk)도 남기지 않는다(독립 검토 2026-12-14 중간 1).
            '<button class="sgt-big ghost" data-a="go">' + (ctx.data.pushClosing ? '닫기' : busy ? '기다리지 않고 계속하기' : '알림 없이 계속하기') + '</button></div>';
        root.onclick = function (e) {
            var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
            if (a === 'ask') pushAsk(ctx, e.target);
            else if (a === 'set') { try { p.openSettings(); } catch (err) { console.warn('[튜토리얼] 휴대폰 설정 열기 실패', err); } }
            else if (a === 'go') { if (!ctx.data.pushAutoBusy) pushNoAsk(); pushLeave(ctx); }
        };
    }

    /**
     * 「알림 없이」를 고른 기기라고 적는다 — 다음 실행부터 앱이 알림 허용을 다시 묻지 않는다(capacitor-plugins.js 가 이 표시를 본다).
     * 예: [허용하지 않고 닫기] · [알림 없이 계속하기]를 누르면 localStorage 'seagnal_push_no_ask_v1' = '1'
     * [연계] ← push-skip 의 [허용하지 않고 닫기]·뒤로가기(T.beforeClose) · push-denied 의 [알림 없이 계속하기]/[닫기] / → capacitor-plugins.js initPushNotifications
     * [왜] 사용자 2026-12-13 「알림을 허용하지 않고 닫은 사람에게 다음 실행 때 다시 물을지 - 아니 묻지 말자」.
     *   표시가 없으면 다음 실행에 원래 안내 창 + 시스템 허용 창이 다시 뜬다(권한이 아직 「묻기 전」이라서).
     *   알림은 설정 창의 「푸시 알림 받기」로 언제든 켤 수 있다.
     */
    function pushNoAsk() {
        try { localStorage.setItem('seagnal_push_no_ask_v1', '1'); } catch (e) { console.warn('[튜토리얼] 다시 묻지 않기 표시를 못 남김', e); }
    }

    /** 알림 화면을 떠난다 — 닫는 길이었으면 닫고, 아니면 조석 묶음으로.  [연계] ← 알림 화면의 단추들 */
    function pushLeave(ctx) {
        if (ctx.data.pushClosing) ctx.stop(ctx.data.closeFinished, true); else ctx.goto(ctx.data.afterPush || 'tide-tab');
    }

    /** ② 특보 알림을 마치고 갈 곳의 단추 글. 예: 조석으로 → '다음: 조석 확인' · 관심해역 저장 화면에서 [건너뛰기]로 왔으면 → '다음: 해양기상정보'  [연계] ← push-on · push-test-ok */
    function pushNextLabel(ctx) {
        if (ctx.data.pushClosing) return '닫기';
        return ctx.data.afterPush === 'wx-menu' ? '다음: 해양기상정보' : '다음: 조석 확인';
    }

    /** ② 특보 알림 화면 맨 위의 진행 막대(닫기 전에 붙잡는 길에서는 없다).  [연계] → tutorial_core.js api.progHtml */
    function pushProg(ctx) { return (ctx.data.pushClosing || typeof T.progHtml !== 'function') ? '' : T.progHtml('push'); }

    // ========================================================================
    // [태풍 알림 권하기] (2026-12-14 · 설계 §23 · 시안 ⑧ Y1·Y2)
    //   사용자: 「우리 앱에는 태풍 발생 시 푸시 알림 보내는 로직이 있는데 기본적으로는 꺼져있어. 그 부분도 알림 설정할 때 같이 물어봐서
    //           받을 수 있는 단계를 두면 안돼 ? 이런기능도 있어요. 이러면서 받겠냐고 물어보는거지.」 · 「Y1가안으로 하자.」 · 「추천대로.」
    // ========================================================================

    /**
     * 태풍 알림을 권할 기기인가 — 아직 안 켠 기기만(이미 켠 사람에게는 묻지 않는다). 손잡이가 없는 옛 zone_setup.js 면 묻지 않는다.
     *   이번 튜토리얼에서 이미 [괜찮아요 …]를 누른 사람에게도 다시 묻지 않는다(ctx.data.typhoonNo — 한 번 도는 동안 물음은 한 번.
     *   [이전]으로 돌아가 다시 지나가도 같은 물음·같은 테스트 화면이 또 나오지 않게. 「튜토리얼 다시하기」는 새로 시작이라 다시 묻는다).
     * @param {Object} ctx @returns {boolean}
     * [연계] ← zone-done·push-on(단추 글·갈 곳) · push-start(이미 알림을 받는 기기) · push-typhoon 의 enter / → ZoneSetupApi.typhoonOn(zone_setup.js)
     */
    function typhoonWanted(ctx) {
        var A = window.ZoneSetupApi;
        return !!(!ctx.data.typhoonNo && A && typeof A.typhoonOn === 'function' && typeof A.setTyphoonOn === 'function' && !A.typhoonOn());
    }

    /**
     * 이번 튜토리얼에서 알림을 방금 허용했고 테스트 알림을 보낼 수 있는 기기인가 — 테스트 알림(R1~R4)은 이 길에만 있다.
     *   이미 알림을 받던 기기는 ② 가 없어 테스트도 없다(설계 §19 「1-추천대로」).
     * @param {Object} ctx @returns {boolean}
     * [연계] ← typhoonLeave · push-typhoon-on
     */
    function testAfterAllow(ctx) { return ctx.data.pushResult === 'granted' && selfTestOk(); }

    /**
     * 태풍 물음을 떠난다([괜찮아요 …]·물을 것이 없을 때) — 방금 허용한 길이면 테스트 알림(R1)으로, 아니면 알림 화면을 떠난다(조석 또는 닫기).
     * @param {Object} ctx
     * [연계] ← push-typhoon · push-typhoon-on / → push-test · pushLeave
     */
    function typhoonLeave(ctx) { if (testAfterAllow(ctx)) ctx.goto('push-test'); else pushLeave(ctx); }

    // ========================================================================
    // [테스트 알림 받아 보기] (2026-12-13 · 시안 ⑥ R1~R4 · 서버 routes/push_self_test.js)
    //   사용자 2026-12-13: 「알림 테스트과정과 연계해서 시안을 재구성해봐.」 · 「ㄴ까지 하자」(사용자용 테스트 알림까지 만든 뒤 함께 연다)
    // ========================================================================

    /**
     * 이 기기가 테스트 알림을 받아 볼 수 있나 — 알림 손잡이가 「내 주소」(selfTestTarget)를 알려 줄 수 있어야 한다.
     * 설치 앱: capacitor-plugins.js SeagnalPushPerm.selfTestTarget → {token}. 아이폰 홈 화면 앱: webPushPerm().selfTestTarget → {endpoint}.
     * @returns {boolean}  없으면 R1~R4 를 건너뛰고 P3 에서 바로 조석으로 간다.
     * [연계] ← push-on
     */
    function selfTestOk() { var p = pushPerm(); return !!(p && typeof p.selfTestTarget === 'function'); }

    /**
     * 서버에 「내 기기 한 대에만 테스트 알림」을 부탁한다.
     * 허용 직후에는 이 기기 등록(/api/subscribe)이 아직 가는 중일 수 있다 — 주소가 없거나 서버가 「아직 등록 안 됨」이면 2초 간격으로 두 번 더 해 본다
     *   (없으면: [허용]을 누르고 바로 테스트를 누른 사람 대부분이 「보내지 못했어요」를 본다).
     *   다시 해 볼 때는 손잡이에 selfTestTarget(true) 로 알린다 — 앱이 이 기기 등록을 한 번 더 보낸다(등록 요청이 끊긴 경우).
     * 예: selfTestSend().then(…) → 보냈으면 true / 실패면 Error(code: 'too_many'·'push_off'·'not_registered'·'send_failed'·'net'·'cancelled' …, retryAfterSec)
     * @param {function():boolean} [alive] - 다시 해 보기 전에 묻는다 — false 면(화면을 떠났다) 멈춘다
     * @returns {Promise<boolean>}
     * [연계] ← push-test · push-test-sent · push-test-fail / → POST /api/push/self-test (routes/push_self_test.js)
     */
    function selfTestSend(alive) {
        var p = pushPerm(), tries = 0;
        if (!selfTestOk()) { var e0 = new Error('이 기기에서는 테스트 알림을 보낼 수 없어요.'); e0.code = 'no_target'; return Promise.reject(e0); }
        function once() {
            if (tries && alive && !alive()) { var ec = new Error('화면을 떠났다'); ec.code = 'cancelled'; return Promise.reject(ec); }   // 떠난 뒤에는 다시 해 보지 않는다(보내지도 않는다)
            return Promise.resolve().then(function () { return p.selfTestTarget(tries > 0); }).then(function (target) {
                if (!target) return { status: 404, body: { code: 'not_registered' } };
                return fetch('/api/push/self-test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(target) })
                    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { return { status: r.status, body: b || {} }; }); },
                        function () { return { status: 0, body: { code: 'net', error: '인터넷 연결을 확인해 주세요.' } }; });
            }).then(function (res) {
                if (res.status === 200 && res.body.success) return true;
                if (res.body.code === 'not_registered' && ++tries < 3) return new Promise(function (ok) { setTimeout(ok, 2000); }).then(once);
                var e = new Error(res.body.error || '알림을 보내지 못했어요.'); e.code = res.body.code || ('http_' + res.status); e.retryAfterSec = res.body.retryAfterSec;
                throw e;
            });
        }
        return once();
    }

    /**
     * 테스트 알림 단추 하나를 눌렀을 때 — 보내는 동안 단추를 잠그고, 결과에 따라 화면을 옮긴다.
     * 보냄 → push-test-sent(이미 그 화면이면 「다시 보냈어요」만) / 「잠시 뒤에」(10분에 5번 넘음) → 그 자리에 안내 / 그 밖의 실패 → push-test-fail(까닭을 맨 위에)
     * @param {Object} ctx @param {HTMLElement} btn - 누른 단추 @param {HTMLElement} root - 화면 뿌리(안내 글 자리 #sgt-test-msg)
     * [연계] ← push-test · push-test-sent · push-test-fail 의 단추 / → selfTestSend
     */
    function selfTestPress(ctx, btn, root) {
        var from = T.current(), label = btn ? btn.textContent : '', view = ctx.data.testView;
        // 이 화면을 그린 그 차례에서 누른 결과만 쓴다 — 떠났다 같은 화면으로 다시 오면 testView 가 바뀌어 앞선 결과는 버린다
        //   (검토 2026-12-13: 보내는 중에 [이전] → [다음]으로 돌아오면 앞선 요청의 결과가 새 화면을 옮겼다)
        var alive = function () { return T.isActive() && T.current() === from && ctx.data.testView === view; };
        if (btn) { btn.disabled = true; btn.textContent = '보내는 중…'; }
        var msg = function (html) { var m = root && root.querySelector('#sgt-test-msg'); if (m) { m.innerHTML = html; m.style.display = html ? '' : 'none'; } };
        selfTestSend(alive).then(function () {
            if (!alive()) return;
            ctx.data.testSent = (ctx.data.testSent || 0) + 1; ctx.data.testErr = '';
            if (from === 'push-test-sent') { if (btn) { btn.disabled = false; btn.textContent = label; } msg('다시 보냈어요. 몇 초 기다려 보세요.'); }
            else ctx.goto('push-test-sent');
        }, function (e) {
            if (!alive()) return;
            if (btn) { btn.disabled = false; btn.textContent = label; }
            if (e && e.code === 'too_many') { msg('여러 번 보냈어요. <b>' + Math.max(1, Math.ceil((e.retryAfterSec || 60) / 60)) + '분쯤 뒤에</b> 다시 해 보세요.'); return; }
            ctx.data.testErr = esc((e && e.message) || '알림을 보내지 못했어요.');
            if (from === 'push-test-fail') msg(ctx.data.testErr); else ctx.goto('push-test-fail');
        });
    }

    /**
     * 닫기 전에 붙잡을 화면 — 첫 실행 튜토리얼인데 알림 허용을 아직 묻지 않았으면 「알림 허용만은 지금 해 두세요」로 보낸다.
     * [연계] ← tutorial_core.js api.stop(건너뛰기 끝·[나중에 할게요]·뒤로가기·마침) / 사용자 2026-12-12 「건너뛰더라도, 알림을 허용해 놓으세요 …」
     */
    T.beforeClose = function (ctx) {
        if (!ctx.data.firstRun || ctx.data.pushAsked || !pushPerm()) return null;
        // 그 붙잡는 화면에서 다시 닫는다(휴대폰 뒤로가기 — 화면 단추는 모두 force 로 닫는다) → [허용하지 않고 닫기]와 같게 다음 실행에 묻지 않는다.
        //   사용자 2026-12-13 「나로 진행하자」(설계 §19.6c — 전에는 뒤로가기로 닫으면 다음 실행에 원래 안내 창 + 시스템 허용 창이 다시 물었다)
        if (T.current() === 'push-skip') { pushNoAsk(); ctx.data.pushAsked = true; return null; }
        ctx.data.pushClosing = true;
        return 'push-skip';
    };

    /**
     * 「기기마다 한 번, 튜토리얼을 저절로 연다」 — 새로 설치한 사람뿐 아니라 쓰던 사람·브라우저 접속자에게도(2026-12-13).
     * 대상: 첫 실행(_firstRun)이거나, 튜토리얼을 연 적도(진행 기록) 저절로 뜬 적도(AUTO_KEY) 없는 기기.
     * 언제: 첫 화면(스플래시)이 걷히고 다른 안내 창(업데이트·점검 등 PopupStack 에 오른 것)이 없는 채로 1초가 이어졌을 때.
     *       설문·공지·해역 안내는 튜토리얼이 끝나고 3초 뒤로 미룬다 — engagement/survey_user.js initSurveyCheck 가 T.autoPending()·T.isActive() 를 본다
     *       (사용자 2026-12-13 「설문, 공지는 튜토리얼보다 늦게 떠야하고, 처음 사용자는 튜토리얼이 화면 로딩되자마자 1초 후 바로 뜨도록 하고 싶어.
     *        겹쳐뜨지 않도록 해줘. 만약 동시에 있는 날은 튜토리얼이 끝나면 3초 후 뜨게 만들어줘.」 — 전에는 설문을 먼저 띄우려고 5초를 기다렸다).
     *       60초 안에 그런 때가 안 오면 이번 실행에서는 열지 않는다 — 표시를 안 남기므로 다음 실행에서 다시 본다
     *       (없으면: 다른 창을 한참 보다 닫는 순간 느닷없이 튜토리얼이 덮는다).
     * 한 번 열면 표시(AUTO_KEY)를 남겨 다시는 저절로 열지 않는다 — 다시 보려면 설정 창의 [튜토리얼 다시하기].
     * 쓰던 사람은 firstRun 이 아니므로 닫을 때 붙잡지 않는다(push-skip 은 새 설치만).
     * [연계] → T.start / ← 이 파일이 읽힐 때 · PopupStack(js/core/backbutton.js) · #splash-screen(index2.html)
     * [왜] 사용자 원문(2026-12-13): 「기존사용자에게도 저절로 뜨게 해야하지 않을까 ?」 ·
     *      「아이폰은 아직 공지하지 않아서 그 방법을 사람들이 모를거고, 브라우져로 오는 사람들에게까지 반영하고자해. 트리거를 제거해보자 이제」
     */
    var AUTO_KEY = 'seagnal_tutorial_auto_v1';
    var _autoRun = _firstRun || (function () {
        try { var sv = T.saved(); return !sv.step && !sv.done && !localStorage.getItem(AUTO_KEY); } catch (e) { return false; }
    })();
    /* 자동 시험 브라우저(navigator.webdriver)에서는 저절로 열지 않는다 — 다른 화면 시험 49종이 앱을 새 기기처럼 띄우는데,
     * 5초 뒤 튜토리얼이 화면을 덮어 그 시험들의 누르기를 막았다(2026-12-13 전체 검사 실패 3종: test_overlay_solo ·
     * test_station_briefing_ui · test_forecast_gear_ui). 사람이 쓰는 브라우저·설치 앱은 이 값이 false 라 영향이 없다.
     * 저절로 열기 자체를 시험할 때는 localStorage 'seagnal_tutorial_auto_test' 를 넣고 띄운다. */
    var _auBot = false;
    try { _auBot = !!navigator.webdriver && !localStorage.getItem('seagnal_tutorial_auto_test'); } catch (e) { /* 저장소가 막힌 기기 — 사람 기기로 본다 */ }
    var _auPending = false;
    if (_autoRun && !_auBot) {
        _auPending = true;
        var _auTries = 0, _auCalm = 0, _auTimer = setInterval(function () {
            if (T.isActive()) { clearInterval(_auTimer); _auPending = false; return; }            // 그 사이 사용자가 직접 열었다
            // PC 화면(body.pc-mode, js/pc-layout/pc_layout.js)에서는 이 휴대폰용 튜토리얼을 저절로 열지 않는다 — 막대·칸 배치가 달라 안내가 엉뚱한 곳을 가리킨다.
            // 표시(AUTO_KEY)는 남기지 않는다: 같은 기기에서 모바일 화면으로 쓰면 그때 연다. PC용 튜토리얼은 따로 만든다
            // (사용자 2026-12-14 「pc용은 별도로 화면을 만들자.」).
            if (document.body && document.body.classList.contains('pc-mode')) { clearInterval(_auTimer); _auPending = false; return; }
            var busy = !!document.getElementById('splash-screen') || !!(window.PopupStack && !window.PopupStack.isEmpty());
            _auCalm = busy ? 0 : _auCalm + 1;
            if (_auCalm >= 2) {                                                   // 0.5초 × 2 = 조용한 1초
                clearInterval(_auTimer);
                try { localStorage.setItem(AUTO_KEY, '1'); } catch (e) { /* 저장소가 막힌 기기 — 실행마다 다시 뜰 수 있다 */ }
                T.start({ fresh: true, firstRun: _firstRun });
                _auPending = false;
            } else if (++_auTries >= 120) { clearInterval(_auTimer); _auPending = false; }
        }, 500);
    }
    /**
     * 이번 실행에서 튜토리얼이 곧 저절로 열릴 참인가(기다리는 중).
     * 예: 처음 온 기기의 첫 화면 동안 → true · 열린 뒤·60초 지나 포기한 뒤·대상이 아닌 기기 → false
     * @returns {boolean}
     * [연계] ← engagement/survey_user.js initSurveyCheck(설문·공지·해역 안내를 튜토리얼 뒤로 미룬다)
     */
    T.autoPending = function () { return _auPending; };

    T.add([
        // ── 환영 ────────────────────────────────────────────────────────
        {
            id: 'welcome', full: true, title: '환영',
            // 아이폰 사파리로 들어온 사람은 먼저 「홈 화면에 추가」를 권하는 화면부터(한 번 [그냥 보기]를 고르면 다시 묻지 않는다)
            // 아이폰인데 사파리가 아니면(크롬·카카오톡 안 브라우저 등) 「사파리로 열어 주세요」부터
            //   둘 다 서버 「웹 구독 받기」가 켜져 있을 때만(webSubOpen) — 꺼져 있으면 평소대로 환영 화면
            enter: function (ctx) {
                var ios = ctx.data.iosAsked ? null : (a2hsWanted() ? 'ios-ask' : (iosOtherWanted() ? 'ios-other' : null));
                if (ios) return webSubOpen().then(function (open) {
                    if (!open || !T.isActive() || T.current() !== 'welcome') return;
                    ctx.goto(ios);
                    return Promise.reject(new Error(ios === 'ios-ask' ? '아이폰 사파리 — 먼저 묻는 화면으로' : '아이폰 다른 브라우저 — 먼저 알리는 화면으로'));
                });
                // 안드로이드 웹으로 들어온 사람은 먼저 앱을 권하는 화면부터(한 번 [그냥 보기]를 고르면 다시 묻지 않는다)
                if (andWanted() && !ctx.data.andAsked) { ctx.goto('and-ask'); return Promise.reject(new Error('안드로이드 웹 — 먼저 묻는 화면으로')); } },
            render: function (root, ctx) {
                var back = isReturning();
                var items = [
                    ['관심해역 정하기', '내가 나가는 곳을 찾아, 지도에서 가까운 바다부터 먼바다까지 골라요'],
                    ['조석 지점 즐겨찾기', '자주 가는 곳의 물때를 지도에 ★로 남겨요'],
                    ['해양기상정보 켜고 끄기', '특보구역·파고·기상부이를 지도에 켜 보고, 바다를 눌러 날씨를 본 뒤 즐겨찾기해요']
                ];
                root.innerHTML = '<div class="sgt-card"><span style="font-size:.8rem;font-weight:700;color:#93c5fd">' + (back ? '제대로 사용 중이신가요?' : '처음 오셨나요?') + '</span>' +
                    '<h1>' + (back ? '놓치고 있는 기능이 없는지<br>세 가지만 같이 봐요' : '내 바다에 맞게<br>세 가지만 같이 해 볼게요') + '</h1>' +
                    items.map(function (it, i) {
                        return '<div style="display:flex;gap:12px"><span style="flex:none;width:28px;height:28px;border-radius:14px;background:rgba(68,138,255,.18);color:#93c5fd;font-weight:800;display:flex;align-items:center;justify-content:center">' + (i + 1) +
                            '</span><div><div style="font-size:.95rem;font-weight:700;color:#f1f5f9">' + it[0] + '</div><div style="font-size:.8rem;color:#94a3b8;line-height:1.5">' + it[1] + '</div></div></div>';
                    }).join('') +
                    (back ? '<p style="font-size:.8rem">이미 해 둔 설정은 그대로 두고, 바꾸고 싶은 것만 바꾸면 돼요.</p>' : '') +
                    '<button class="sgt-big" data-a="go">시작하기</button><button class="sgt-big ghost" data-a="later">나중에 할게요</button></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'go') ctx.goto('font'); else if (a === 'later') ctx.stop();
                };
            }
        },
        // ── 이어서 하기(하던 것이 있을 때만 start 가 이리로 보낸다) ──────────
        {
            id: 'resume', full: true, skipOnPrev: true, noSave: true, title: '이어서 하기',
            render: function (root, ctx) {
                var at = ctx.data.resumeAt, name = ctx.resumeText();
                root.innerHTML = '<div class="sgt-card"><span style="font-size:.8rem;font-weight:700;color:#93c5fd">이어서 할까요?</span>' +
                    '<h1>지난번엔 여기까지 하셨어요</h1>' +
                    '<p style="background:#0f1729;border-radius:12px;padding:12px;color:#fff;font-weight:700">' + esc(name) + '</p>' +
                    '<p>그 묶음의 처음부터 이어서 할게요. 앞에서 저장한 것은 그대로 있어요.</p>' +
                    '<button class="sgt-big" data-a="go">이어서 하기</button><button class="sgt-big ghost" data-a="first">처음부터 다시</button>' +
                    '<button class="sgt-big ghost" data-a="later">나중에 할게요</button></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'go') ctx.goto(ctx.data.resumeTo || 'welcome');
                    else if (a === 'first') ctx.goto('welcome');
                    else if (a === 'later') ctx.stop();
                };
                void at;
            }
        },
        // ── 글자 크기(뒤의 실제 화면 글자가 바로 바뀐다) ────────────────────
        {
            id: 'font', full: true, clear: true, title: '글자 크기 고르기',
            render: function (root, ctx) {
                var F = window.FontSizeManager;
                var draw = function () {
                    var cur = F ? F.get() : 'medium';
                    var opt = function (v, label, fs) {
                        var on = v === cur;
                        return '<button data-size="' + v + '" style="flex:1;font:inherit;display:flex;flex-direction:column;align-items:center;gap:4px;padding:12px 0;border-radius:12px;' +
                            (on ? 'background:#448aff;color:#fff;border:1px solid #448aff' : 'background:#0f1729;color:#cbd5e1;border:1px solid rgba(255,255,255,.16)') +
                            '"><span style="font-size:' + fs + 'px;font-weight:800;line-height:1.2;pointer-events:none">가</span><span style="font-size:.8rem;font-weight:700;pointer-events:none">' + label + '</span></button>';
                    };
                    root.innerHTML = '<div class="sgt-card" style="margin:auto 0 0;pointer-events:auto;box-shadow:0 -8px 40px rgba(0,0,0,.6)">' +
                        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span style="font-size:.8rem;font-weight:700;color:#93c5fd">시작하기 전에</span>' +
                        '<span style="font-size:.75rem;font-weight:800;color:#082f49;background:#7dd3fc;padding:4px 9px;border-radius:8px">뒤 화면 글자가 바로 바뀌어요</span></div>' +
                        '<h1>글자 크기부터 골라 주세요</h1><p>눌러 보면서 보기 편한 크기를 고르세요. 안내 글자도 같은 크기로 나와요.</p>' +
                        '<div style="display:flex;gap:8px">' + opt('small', '작게', 16) + opt('medium', '보통', 20) + opt('large', '크게', 24) + '</div>' +
                        '<button class="sgt-big" data-a="ok">이 크기로 할게요</button>' +
                        '<button class="sgt-big ghost" data-a="prev" style="padding:10px 0;font-size:.9rem">이전</button>' +
                        '<span style="font-size:.75rem;color:#94a3b8;text-align:center">나중에 앱 설정에서 바꿀 수 있어요</span></div>';
                };
                draw();
                root.onclick = function (e) {
                    var b = e.target && e.target.closest ? e.target.closest('[data-size],[data-a]') : null;
                    if (!b) return;
                    if (b.getAttribute('data-size')) { if (F) F.set(b.getAttribute('data-size')); draw(); }
                    else if (b.getAttribute('data-a') === 'prev') ctx.goto('welcome');
                    else ctx.next();
                };
            }
        },
        // ── 관심해역 1/7 — 내 바다 찾기 ────────────────────────────────────
        {
            id: 'zone-find', group: 'zone', full: true, title: '내가 주로 나가는 곳 찾기',
            render: function (root, ctx) {
                root.innerHTML = '<div class="sgt-card" style="margin:0"><span style="font-size:.8rem;font-weight:700;color:#93c5fd">관심해역</span>' +
                    '<h1>어디서 주로 나가세요?</h1><p>항구나 지역 이름을 찾거나, 지금 있는 곳으로 찾을 수 있어요. 지도가 그곳으로 옮겨 가요.</p>' +
                    '<div style="display:flex;gap:8px"><input id="sgt-q" type="search" placeholder="예: 통영, 속초항" enterkeyhint="search" style="flex:1;min-width:0;font:inherit;font-size:1rem;padding:12px;border-radius:10px;border:1px solid rgba(255,255,255,.2);background:#0f1729;color:#fff">' +
                    '<button class="sgt-big" data-a="find" style="width:auto;padding:0 18px">찾기</button></div>' +
                    '<div id="sgt-res" style="display:flex;flex-direction:column;gap:6px"></div>' +
                    '<button class="sgt-big ghost" data-a="loc"><i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i> 내 위치로 찾기</button>' +
                    '<div style="display:flex;gap:8px"><button class="sgt-big ghost" data-a="back" style="flex:1;font-size:.85rem">이전</button>' +
                    '<button class="sgt-big ghost" data-a="skip" style="flex:1;font-size:.85rem">건너뛰기</button></div></div>';
                var res = root.querySelector('#sgt-res'), q = root.querySelector('#sgt-q');
                var choose = function (p) { _picked = oldPicks(); _pickInit = true; ctx.data.place = p; ctx.remember('place', p); ctx.next(); };
                var run = function () {
                    var v = q.value.trim();
                    if (v.length < 2) { res.innerHTML = '<span style="font-size:.8rem;color:#fca5a5">두 글자 이상 적어 주세요</span>'; return; }
                    res.innerHTML = '<span style="font-size:.8rem;color:#94a3b8">찾는 중…</span>';
                    searchPlace(v).then(function (list) {
                        if (!root.isConnected) return;
                        if (!list.length) { res.innerHTML = '<span style="font-size:.8rem;color:#fca5a5">찾지 못했어요. 다른 이름으로 찾거나 「내 위치로 찾기」를 눌러 보세요.</span>'; return; }
                        res.innerHTML = '';
                        list.forEach(function (p) {
                            var b = document.createElement('button');
                            b.style.cssText = 'font:inherit;text-align:left;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:#0f1729;color:#fff';
                            b.innerHTML = '<div style="font-weight:700;pointer-events:none">' + esc(p.name) + '</div><div style="font-size:.75rem;color:#94a3b8;pointer-events:none">' + esc(p.address) + '</div>';
                            b.onclick = function (e) { e.stopPropagation(); choose(p); };
                            res.appendChild(b);
                        });
                    });
                };
                q.addEventListener('keydown', function (e) { if (e.key === 'Enter') run(); });
                root.onclick = function (e) {
                    var b = e.target && e.target.closest ? e.target.closest('[data-a]') : null, a = b && b.getAttribute('data-a');
                    if (a === 'find') run();
                    else if (a === 'skip' || a === 'back') {
                        if (ctx.data.only) ctx.stop();
                        else if (a === 'back') ctx.goto('font');
                        else { ctx.data.afterPush = 'tide-tab'; ctx.data.pushFrom = 'zone-find'; ctx.goto('push-start'); }   // 관심해역만 넘긴다 — ② 특보 알림은 건너뛸 수 없다(사용자 「2-추천대로하자」)
                    }
                    else if (a === 'loc') {
                        res.innerHTML = '<span style="font-size:.8rem;color:#94a3b8">위치 확인 중…</span>';
                        var get = window.getCurrentPositionViaCapacitor ? window.getCurrentPositionViaCapacitor() :
                            new Promise(function (ok, no) { navigator.geolocation ? navigator.geolocation.getCurrentPosition(ok, no, { timeout: 10000 }) : no(new Error('위치 기능 없음')); });
                        Promise.resolve(get).then(function (pos) {
                            if (!root.isConnected) return;
                            choose({ name: '내 위치', address: '', lat: pos.coords.latitude, lon: pos.coords.longitude });
                        }).catch(function () {
                            if (root.isConnected) res.innerHTML = '<span style="font-size:.8rem;color:#fca5a5">위치를 확인하지 못했어요. 이름으로 찾아 주세요.</span>';
                        });
                    }
                };
            }
        },
        stageStep(0), stageStep(1), stageStep(2), stageStep(3),
        // ── 관심해역 6/7 — 고른 해역을 한 지도에서 ──────────────────────────
        {
            id: 'zone-all', group: 'zone', full: true, title: '고른 해역을 한 지도에서 확인',
            enter: function (ctx) { if (!ctx.data.place) { ctx.goto('zone-find'); return Promise.reject(new Error('고른 곳 없음')); } return loadZones(); },
            leave: killMap,
            render: function (root, ctx) {
                var n = pickedNames().length, p = ctx.data.place, mapH = Math.max(240, Math.round(window.innerHeight * 0.5));
                root.style.overflow = 'hidden';       // 지도 단계와 같게 — 단추는 늘 아래에, 고른 구역은 상자 안 스크롤
                root.innerHTML = '<h1 style="margin:0 0 4px;font-size:1.15rem;font-weight:800;color:#fff">' + (n ? '고른 해역을 한 지도에서 확인하세요' : '고른 해역이 없어요') + '</h1>' +
                    '<p style="margin:0 0 8px;font-size:.8rem;color:#94a3b8;line-height:1.5">' + (n ? '파랗게 칠한 곳이 관심해역이 돼요. 고치려면 [이전]으로 돌아가요.' : emptyNote()) + '</p>' +
                    '<div id="sgt-zone-map" style="flex:1 1 ' + mapH + 'px;min-height:180px;max-height:' + mapH + 'px;border-radius:14px;overflow:hidden;background:#dbeafe"></div>' +
                    '<div style="flex:0 1 auto;min-height:2.4rem;max-height:5.4rem;overflow-y:auto;display:flex;flex-wrap:wrap;align-content:flex-start;gap:6px;margin:10px 0">' + chipsHtml() + '</div>' + changeNote(n) +
                    '<div style="display:flex;flex:0 0 auto;gap:8px;margin-top:auto"><button class="sgt-big ghost" data-a="prev" style="flex:0 0 30%">이전</button><button class="sgt-big" data-a="save" style="flex:1">' + (n ? '이대로 저장' : '저장 없이 다음') + '</button></div>';
                makeMap(root.querySelector('#sgt-zone-map'), { stage: -1, center: [p.lon, p.lat], zoom: 7 });
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'prev') ctx.goto('zone-3');
                    else if (a === 'save') {
                        var names = pickedNames(), ok = !!(names.length && window.ZoneSetupApi && window.ZoneSetupApi.saveZones(names));
                        ctx.data.savedZones = ok ? names : [];        // 실제로 저장된 것만 「저장했어요」라고 말한다
                        if (ok) {
                            try { localStorage.setItem('zone_guide_dismissed', 'true'); } catch (err) { /* 같은 안내를 두 번 안 띄우려는 표시 — 못 남겨도 저장은 끝났다 */ }
                        }
                        ctx.next();
                    }
                };
            }
        },
        // ── 관심해역 7/7 — 저장했어요 ──────────────────────────────────────
        {
            id: 'zone-done', group: 'zone', full: true, title: '관심해역 저장',
            // 다음이 ② 특보 알림인지 정한다 — 진행 막대 칸 수와 [다음] 단추 글이 이 값을 따른다(tutorial_core.js _groupsNow)
            //   pushBlocked = 휴대폰이 알림을 막고 있다(아직 안 물음·거절) — 설정 창에서 온 길(only)은 ② 로 가지 않지만 이 기기에는 「받고 있어요」라고 말하면 안 된다
            enter: function (ctx) { return pushState().then(function (st) { ctx.data.pushBlocked = (st === 'prompt' || st === 'denied'); ctx.data.pushNeed = !ctx.data.only && ctx.data.pushBlocked; }); },
            render: function (root, ctx) {
                var names = ctx.data.savedZones || [];
                var only = ctx.data.only === 'zone';      // 설정 창의 [지도에서 고르기]로 들어왔다 — 여기서 끝낸다
                // 알림 대상 — 알림을 물을 기기(pushNeed)는 ② 의 P3(push-on)에서 본다. 이미 알림을 받는 기기가 관심해역을 방금 저장했으면
                //   여기서 「관심해역만 / 모든 해역」을 묻는다(targetAskHtml). 고르지 않고 넘어가면 알림 대상은 그대로다(몰래 바꾸지 않는다).
                //   종전 2026-12-13 「안보여주는게 좋겠어.」 → 2026-12-14 「다시 관심해역을 설정하는경우 다시한번 관심해역만 받을건지
                //   모든해역 받을건지 물어보는 절차가필요할것같은데?」 · 「안드로이드도 마찬가지야」로 바꿨다(설계 §22).
                var A = window.ZoneSetupApi;
                //   모든 구역을 다 고른 사람에게는 묻지 않는다 — 「관심해역만」이 곧 모든 해역이라 물음이 뜻이 없다(설정 창의 askInterestPush 와 같은 규칙).
                var ask = !!(names.length && !ctx.data.pushBlocked && A && A.pushOn && A.pushOn() && names.length < A.allZones().length);
                root.style.overflow = '';
                root.innerHTML = '<div class="sgt-card"><span style="font-size:.8rem;font-weight:700;color:#93c5fd">관심해역</span>' +
                    '<h1>' + (names.length ? '관심해역 ' + names.length + '곳을 저장했어요' : '관심해역은 그대로 두었어요') + '</h1>' +
                    '<div style="display:flex;flex-wrap:wrap;align-content:flex-start;gap:8px;max-height:8.2rem;overflow-y:auto">' + (names.length ? chipsHtml('color:#fbbf24;background:rgba(251,191,36,.12)') : '') + '</div>' +
                    '<p id="sgt-one-line" style="white-space:nowrap;letter-spacing:-.045em">' + (names.length ? '첫 화면 「관심해역별 특보현황」이 이 구역 위주로 보여요.' : '나중에 앱 설정 › 관심해역에서 정할 수 있어요.') + '</p>' +
                    (ask ? targetAskHtml() : '') +
                    '<span style="font-size:.75rem;color:#94a3b8">나중에 바꾸려면 앱 설정 › 관심해역' + (ask ? ' · 푸시 알림' : '') + '</span>' +
                    // 이미 알림을 받는 기기가 태풍 알림을 아직 안 켰으면 다음 화면이 태풍 물음이라 「다음」(설계 §23 — 실제로 넘길지는 push-start 가 정한다)
                    '<button class="sgt-big" data-a="go">' + (only ? '완료' : (ctx.data.pushNeed ? '다음: 특보 알림 받기' : (!ctx.data.pushBlocked && A && A.pushOn && A.pushOn() && typhoonWanted(ctx) ? '다음' : '다음: 조석 확인'))) + '</button>' +
                    // [다음]만 파란 단추, 그 아래 한 줄에 [건너뛰기](왼쪽)·[이전] — 테두리만 있는 단추(사용자 2026-12-13). 설정 창에서 들어온 길(only)은 남은 단계가 없어 [이전]만.
                    '<div style="display:flex;gap:8px">' + (only ? '' : '<button class="sgt-big ghost" data-a="skip" style="flex:1;padding:10px 0;font-size:.85rem">건너뛰기</button>') +
                    '<button class="sgt-big ghost" data-a="prev" style="flex:1;padding:10px 0;font-size:.85rem">이전</button></div></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    // [건너뛰기]는 ③ 조석 확인만 넘긴다 — ② 특보 알림은 그대로 거친다(사용자 「2-추천대로하자」). 물을 기기가 아니면 push-start 가 스스로 넘긴다.
                    if (a === 'skip') { ctx.data.afterPush = 'wx-menu'; ctx.data.pushFrom = 'zone-done'; ctx.goto('push-start'); }
                    else if (a === 'go') { if (only) ctx.stop(); else { ctx.data.afterPush = 'tide-tab'; ctx.data.pushFrom = 'zone-done'; ctx.goto('push-start'); } }
                    else if (a === 'prev') ctx.goto(ctx.data.place ? 'zone-all' : 'zone-find');
                    else if (a === 'tgt-int' || a === 'tgt-all') targetPick(root, a === 'tgt-all');
                };
                // 한 줄에 안 들어가면(글자 「크게」·좁은 화면) 들어갈 때까지 글자를 조금씩 줄인다
                var one = root.querySelector('#sgt-one-line'), fs = 0.875;
                while (one && one.scrollWidth > one.clientWidth + 1 && fs > 0.6) { fs -= 0.025; one.style.fontSize = fs + 'rem'; }
            }
        },
        // ───────── 아이폰 사파리(홈 화면 아이콘 아님) 전용 세 화면 — A2HS_ON 이 꺼져 있으면 아무에게도 안 나온다 ─────────
        // 흐름(사용자 확정 2026-12-12): 먼저 묻기 → [제대로 사용하는 방법 알아보기] → 홈 화면 추가 방법 → 「이제 홈 화면에 추가된 SEA:GNAL 로 접속하세요」(여기서 끝)
        //                              → [그냥 보기] → 평소 튜토리얼(환영부터). 푸시 글은 브라우저 접속자에게 원래 안 나온다(ZoneSetupApi.pushOn).
        // 셋 다 차례 밖 화면이다 — 단추로만 오가고(goto), [이전]으로 지나칠 때는 건너뛰며(skipOnPrev), 진행 기록에 적지 않는다(noSave).
        {
            id: 'ios-ask', full: true, title: '아이폰 사파리', skipOnPrev: true, noSave: true,
            enter: function (ctx) { if (!a2hsWanted()) { ctx.goto('tide-tab'); return Promise.reject(new Error('아이폰 사파리 안내 대상이 아님')); } },
            render: function (root, ctx) {
                root.innerHTML = '<div class="sgt-card"><span style="font-size:.8rem;font-weight:700;color:#93c5fd">아이폰 사용자 안내</span>' +
                    '<h1>아이폰 사파리로<br>접속하셨나요?</h1>' +
                    '<p>사파리로 바로 접속하면 <b style="color:#fde68a">특보 알림을 받아 볼 수 없어요.</b> 홈 화면에 SEA:GNAL 아이콘을 만들어 그 아이콘으로 열어야 알림까지 제대로 쓸 수 있습니다.</p>' +
                    '<button class="sgt-big" data-a="how">제대로 사용하는 방법 알아보기</button>' +
                    '<button class="sgt-big ghost" data-a="just">그냥 보기</button></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'how') ctx.goto('ios-a2hs');
                    else if (a === 'just') { ctx.data.iosAsked = true; ctx.goto('welcome'); }
                };
            }
        },
        {
            id: 'ios-a2hs', full: true, title: '홈 화면에 추가', skipOnPrev: true, noSave: true,
            enter: function (ctx) { if (!a2hsWanted()) { ctx.goto('tide-tab'); return Promise.reject(new Error('아이폰 사파리 안내 대상이 아님')); } },
            render: function (root, ctx) {
                var row = function (n, icon, t, d) {
                    return '<div style="display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-top:1px solid rgba(255,255,255,.08)">' +
                        '<span style="flex:0 0 1.9rem;height:1.9rem;border-radius:999px;background:#448aff;color:#fff;font-weight:800;display:flex;align-items:center;justify-content:center">' + n + '</span>' +
                        '<div><div style="font-weight:700;color:#fff"><i class="fa-solid ' + icon + '" aria-hidden="true" style="color:#93c5fd;margin-right:6px"></i>' + t + '</div>' +
                        '<div style="font-size:.8rem;color:#94a3b8;line-height:1.5;margin-top:2px">' + d + '</div></div></div>';
                };
                root.innerHTML = '<div class="sgt-card"><span style="font-size:.8rem;font-weight:700;color:#93c5fd">아이폰에서 제대로 쓰는 방법</span>' +
                    '<h1>홈 화면에 추가해 주세요</h1>' +
                    row(1, 'fa-arrow-up-from-bracket', '사파리의 공유 단추', '네모에서 화살표가 올라가는 단추를 누릅니다. <b>안 보이면</b> 주소 칸 오른쪽의 <b>「⋯」(점 세 개)</b>를 먼저 누르면 「공유」가 나옵니다.') +
                    row(2, 'fa-square-plus', '「홈 화면에 추가」', '목록에서 「홈 화면에 추가」를 고르고 [추가]를 누릅니다. <b>목록에 없으면</b> 아래로 내려 <b>「더 보기」</b>를 누르면 나옵니다.') +
                    '<button class="sgt-big" data-a="next">추가했어요</button>' +
                    '<button class="sgt-big ghost" data-a="prev" style="border:0;padding:8px 0;font-size:.85rem">이전</button></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'next') ctx.goto('ios-go'); else if (a === 'prev') ctx.goto('ios-ask');
                };
            }
        },
        {
            id: 'ios-go', full: true, title: '홈 화면 아이콘으로 접속', skipOnPrev: true, noSave: true,
            enter: function (ctx) { if (!a2hsWanted()) { ctx.goto('tide-tab'); return Promise.reject(new Error('아이폰 사파리 안내 대상이 아님')); } },
            render: function (root, ctx) {
                root.innerHTML = '<div class="sgt-card"><span style="font-size:.8rem;font-weight:700;color:#93c5fd">아이폰에서 제대로 쓰는 방법</span>' +
                    '<h1>이제 홈 화면에 추가된<br>SEA:GNAL 로 접속하세요</h1>' +
                    '<p>이 사파리 화면은 닫고, 홈 화면에 새로 생긴 <b style="color:#fff">SEA:GNAL 아이콘</b>으로 열어 주세요. 홈 화면 아이콘으로 열면 처음 안내부터 다시 나옵니다.</p>' +
                    '<button class="sgt-big" data-a="close">닫기</button>' +
                    '<button class="sgt-big ghost" data-a="prev" style="border:0;padding:8px 0;font-size:.85rem">이전</button></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'close') ctx.stop(); else if (a === 'prev') ctx.goto('ios-a2hs');
                };
            }
        },
        // ── 아이폰인데 사파리가 아닌 곳(크롬·카카오톡 안 브라우저 등) — 사파리로 열라고 알리고, [그냥 보기]면 평소대로 ──
        {
            id: 'ios-other', full: true, title: '아이폰 다른 브라우저', skipOnPrev: true, noSave: true,
            enter: function (ctx) { if (!iosOtherWanted()) { ctx.goto('tide-tab'); return Promise.reject(new Error('아이폰 다른 브라우저 안내 대상이 아님')); } },
            render: function (root, ctx) {
                root.innerHTML = '<div class="sgt-card"><span style="font-size:.8rem;font-weight:700;color:#93c5fd">아이폰 사용자 안내</span>' +
                    '<h1>아이폰에서는<br>사파리로 열어 주세요</h1>' +
                    '<p>지금 여신 곳(크롬·네이버·다음·카카오톡 등)에서는 <b style="color:#fde68a">특보 알림을 받아 볼 수 없어요.</b> <b style="color:#fff">사파리</b>에서 아래 주소로 접속하면 알림까지 쓰는 방법을 안내해 드립니다.</p>' +
                    // 주소 상자 — 누르면 복사된다(사용자 2026-12-12 「저 주소를 누르면 바로 복사되는거야 ?」 → 「시안대로 만들자.」)
                    '<button id="sgt-addr" data-a="copy" style="display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;box-sizing:border-box;font:inherit;text-align:left;padding:13px 14px;border-radius:12px;background:#0f1729;border:1px solid rgba(147,197,253,.45);color:#fff">' +
                    '<span style="font-weight:700;word-break:break-all;pointer-events:none;user-select:all;-webkit-user-select:all">' + location.host + '</span>' +
                    '<span id="sgt-addr-st" style="flex:0 0 auto;font-size:.8rem;font-weight:700;color:#93c5fd;pointer-events:none"><i class="fa-regular fa-copy" aria-hidden="true" style="margin-right:5px"></i>눌러서 복사</span></button>' +
                    '<span id="sgt-addr-msg" style="display:none;font-size:.8rem;line-height:1.5;text-align:center"></span>' +
                    '<button class="sgt-big ghost" data-a="just">그냥 보기</button></div>';
                var copied = function (ok) {
                    var box = root.querySelector('#sgt-addr'), st = root.querySelector('#sgt-addr-st'), msg = root.querySelector('#sgt-addr-msg');
                    if (!box || !st || !msg) return;                       // 그 사이 다른 화면으로 넘어갔다
                    var c = ok ? '#86efac' : '#fde68a';
                    box.style.borderColor = c; st.style.color = c; msg.style.color = c; msg.style.display = 'block';
                    st.innerHTML = ok ? '<i class="fa-solid fa-check" aria-hidden="true" style="margin-right:5px"></i>복사됨' : '복사 안 됨';
                    msg.innerHTML = ok ? '주소를 복사했어요.<br>사파리를 열어 주소 칸에 붙여 넣어 주세요.' : '복사가 되지 않았어요.<br>주소를 직접 적어 사파리에서 열어 주세요.';
                };
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'just') { ctx.data.iosAsked = true; ctx.goto('welcome'); }
                    else if (a === 'copy') copyText(location.origin).then(function () { copied(true); }, function (err) { console.warn('[튜토리얼] 주소 복사 실패', err); copied(false); });
                };
            }
        },
        // ── 안드로이드 웹 접속자 (사용자 지시 2026-12-12 「안드로이드 웹으로 접속했을 때 화면도 별도로 만들어보자 … SEA:GNAL 앱을 사용해보세요.
        //    특보 실시간 알림 등 더 많은 기능을 제공한다고 써주고 앱 다운로드 하기 버튼(구글 플레이스토어 연결)과 그냥 보기로 하고,
        //    그냥 보기 한 경우 특보 푸시 알림 설정 그 부분은 빠져야 할 거야」) ──
        // welcome 대신 먼저 나온다. [그냥 보기] → 평소 튜토리얼. 푸시 글은 브라우저 접속자에게 원래 안 나온다(ZoneSetupApi.pushOn).
        {
            id: 'and-ask', full: true, title: '안드로이드 웹', skipOnPrev: true, noSave: true,
            enter: function (ctx) { if (!andWanted()) { ctx.goto('tide-tab'); return Promise.reject(new Error('안드로이드 웹 안내 대상이 아님')); } },
            render: function (root, ctx) {
                root.innerHTML = '<div class="sgt-card"><span style="font-size:.8rem;font-weight:700;color:#93c5fd">안드로이드 사용자 안내</span>' +
                    '<h1>안드로이드 웹으로<br>접속하셨나요?</h1>' +
                    '<p><b style="color:#fff">SEA:GNAL 앱을 사용해 보세요.</b> <b style="color:#fde68a">특보 실시간 알림</b> 등 더 많은 기능을 제공합니다.</p>' +
                    '<a class="sgt-big" data-a="store" href="' + ANDROID_APP_URL + '" target="_blank" rel="noopener" style="display:block;text-align:center;text-decoration:none;box-sizing:border-box">' +
                    '<i class="fa-brands fa-google-play" aria-hidden="true" style="margin-right:8px"></i>앱 다운로드 하기</a>' +
                    '<button class="sgt-big ghost" data-a="just">그냥 보기</button></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'just') { ctx.data.andAsked = true; ctx.goto('welcome'); }
                };
            }
        },
        // ───────── 알림 허용 네 화면 (2026-12-12 · 설계 §15 · 시안 ⑥ P1·P3·P4·P5, ⑦ Q1·Q3) ─────────
        // 사용자: 「튜토리얼 진행하는 과정에서 T17 관심해역 받기 누른다음 다음화면에서 그 시스템 알림이 나오면 반드시 허용을 눌러라 안누르면 알림 못받는다 그 문구가 나오도록」
        // 넷 다 차례 밖 화면이다 — 단추로만 오가고, [이전]으로 지나칠 때는 건너뛰며(skipOnPrev), 진행 기록에 적지 않는다(noSave).
        // 순서로 닿으면(조석 앞) 스스로 가린다: 물을 기기가 아니면 조석으로 넘긴다.
        // ── ② 특보 알림 0 — 시작(P0). 건너뛰기 없음 ──────────────────────────
        // 사용자 2026-12-13: 「특보를 알림으로 받아보겠냐고 권한 허용하는 과정이 필요하다 그 절차를 진행하겠다는 화면이 나와야하는것 아니니 ? 단계가 하나 더 생기는거지」
        //   · 「1-추천대로」(물을 필요 없는 기기는 ②를 안 보이고 3칸) · 「2-추천대로하자」(②는 건너뛸 수 없다)
        {
            id: 'push-start', group: 'push', full: true, title: '특보 알림 받기', skipOnPrev: true, noSave: true,
            enter: function (ctx) {
                return pushState().then(function (st) {
                    if (!T.isActive() || T.current() !== 'push-start') return Promise.reject(new Error('그 사이 다른 화면으로 갔다'));
                    ctx.data.pushNeed = (st === 'prompt' || st === 'denied');
                    if (st === 'prompt') return;
                    if (st === 'denied') { ctx.data.pushResult = 'denied'; ctx.goto('push-denied'); }
                    // 이미 알림을 받는 기기(② 가 없다)에게도 태풍 알림은 한 번 권한다 — 사용자 2026-12-14 「추천대로.」(설계 §23). 알림을 꺼 둔 기기·웹 접속은 묻지 않는다.
                    else if (st === 'granted' && window.ZoneSetupApi && window.ZoneSetupApi.pushOn && window.ZoneSetupApi.pushOn() && typhoonWanted(ctx)) ctx.goto('push-typhoon');
                    else ctx.goto(ctx.data.afterPush || 'tide-tab');  // 이미 허용했거나 알림이 없는 접속 — ② 없이 다음 묶음으로
                    return Promise.reject(new Error('알림 허용을 물을 기기가 아님(' + st + ')'));
                });
            },
            render: function (root, ctx) {
                var names = ctx.data.savedZones || [], test = selfTestOk();
                var item = function (n, t, d) {
                    return '<div style="display:flex;gap:12px;align-items:flex-start"><span style="flex:none;width:26px;height:26px;border-radius:13px;background:rgba(68,138,255,.18);color:#93c5fd;font-weight:800;font-size:.8rem;display:flex;align-items:center;justify-content:center">' + n + '</span>' +
                        '<div><div style="font-weight:700;color:#f1f5f9">' + t + '</div><div style="font-size:.78rem;color:#94a3b8;line-height:1.5">' + d + '</div></div></div>';
                };
                ctx.data.pushShown = true;       // 이번 실행에서 ② 를 보였다 — 뒤로 갔다 와서 허용이 끝난 뒤에도 막대는 4칸 그대로(tutorial_core.js _groupsNow)
                root.innerHTML = '<div class="sgt-card">' + pushProg(ctx) +
                    '<span style="font-size:.8rem;font-weight:700;color:#93c5fd">특보 알림 받기</span>' +
                    '<h1>' + (names.length ? '방금 정한 바다에 특보가 나면<br>휴대폰으로 알려 드릴게요' : '특보가 발표되면<br>휴대폰으로 알려 드릴게요') + '</h1>' +
                    '<p>이 단계에서 <b style="color:#fff">함께 맞춥니다.</b></p>' +
                    item(1, '알림 허용', '휴대폰이 묻는 창에서 [허용]') +
                    item(2, '알림 받을 바다', names.length ? '관심해역 특보만 (추천)' : '지금 설정 확인') +
                    (test ? item(3, '테스트 알림 받아 보기', '실제로 오는지 한 번 확인') : '') +
                    '<button class="sgt-big" data-a="go">알림 받기 시작</button>' +
                    '<button class="sgt-big ghost" data-a="prev" style="padding:10px 0;font-size:.85rem">이전</button></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'go') ctx.goto('push-why');
                    else if (a === 'prev') ctx.goto(ctx.data.pushFrom === 'zone-find' ? 'zone-find' : 'zone-done');
                };
            }
        },
        {
            id: 'push-why', group: 'push', full: true, title: '알림 허용 안내', skipOnPrev: true, noSave: true,
            enter: function (ctx) {
                return pushState().then(function (st) {
                    if (!T.isActive() || T.current() !== 'push-why') return Promise.reject(new Error('그 사이 다른 화면으로 갔다'));
                    if (st === 'prompt') return;
                    if (st === 'denied') { ctx.data.pushResult = 'denied'; ctx.goto('push-denied'); }
                    else ctx.goto(ctx.data.afterPush || 'tide-tab');  // 이미 허용했거나(관심해역 저장 화면이 이미 물었다) 알림이 없는 접속
                    return Promise.reject(new Error('알림 허용을 물을 기기가 아님(' + st + ')'));
                });
            },
            render: function (root, ctx) {
                var p = pushPerm(), picked = (ctx.data.savedZones || []).length > 0;
                root.innerHTML = '<div class="sgt-card">' + pushProg(ctx) + '<span style="font-size:.8rem;font-weight:700;color:#93c5fd">특보 알림 · 허용</span>' +
                    '<h1>다음 창에서 반드시<br>[허용]을 눌러 주세요</h1>' +
                    '<p>' + (picked ? '고른 바다에 ' : '') + '<b style="color:#fff">특보가 발표되면 바로 알려 드립니다.</b> <b style="color:#fca5a5">[허용]을 누르지 않으면 특보 알림을 받을 수 없어요.</b></p>' +
                    sysBoxHtml(p && p.platform) +
                    '<button class="sgt-big" data-a="ask">알림 허용하러 가기</button>' +
                    '<span style="font-size:.75rem;color:#94a3b8;text-align:center">알림은 앱 설정에서 언제든 끌 수 있어요</span>' +
                    '<button class="sgt-big ghost" data-a="prev" style="border:0;padding:8px 0;font-size:.85rem">이전</button></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'ask') pushAsk(ctx, e.target); else if (a === 'prev') ctx.goto('push-start');
                };
            }
        },
        {
            id: 'push-on', group: 'push', full: true, title: '알림이 켜졌어요', skipOnPrev: true, noSave: true,
            enter: function (ctx) { if (ctx.data.pushResult !== 'granted') { ctx.goto('tide-tab'); return Promise.reject(new Error('방금 허용한 것이 아님')); } },
            render: function (root, ctx) {
                var A = window.ZoneSetupApi, names = ctx.data.savedZones || [];
                var ask = !!(A && names.length);          // 관심해역을 방금 정했을 때만 알림 대상을 말한다(토큰은 아직 오는 중일 수 있어 보지 않는다)
                if (ask) targetAuto(ctx);
                // 닫는 길(push-skip 에서 허용)에서도 테스트 알림으로 간다 — 테스트 화면들의 마지막 단추가 [닫기]다(pushNextLabel · pushLeave).
                //   사용자 2026-12-13: 「a3- ① [알림 허용하러 가기] → [허용] … 단계에서 다음 테스트 알림 단계가 있었으면 좋겠어.」(종전: 닫는 길에서는 [닫기] 하나)
                var test = selfTestOk();
                // 태풍 알림을 아직 안 켠 기기는 다음 화면에서 권한다(설계 §23) — 그때 단추 글은 「다음」.
                var ty = typhoonWanted(ctx);
                root.innerHTML = '<div class="sgt-card">' + pushProg(ctx) + '<span style="font-size:.8rem;font-weight:700;color:#86efac">알림이 켜졌어요</span>' +
                    '<h1>이제 특보가 발표되면<br>바로 알려 드려요</h1>' +
                    (ask ? targetBoxHtml() : '<p>지금 알림 대상: <b style="color:#fff">' + (A && A.pushTarget() === 'all' ? '모든 해역' : '관심 해역') + '</b></p>') +
                    '<span style="font-size:.75rem;color:#94a3b8">나중에 바꾸려면 앱 설정 › 푸시 알림</span>' +
                    '<button class="sgt-big" data-a="go">' + (ty ? '다음' : (test ? '다음: 테스트 알림 받아 보기' : pushNextLabel(ctx))) + '</button></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'tgt') targetFlip(ctx, root);
                    else if (a === 'go') { if (ty) ctx.goto('push-typhoon'); else if (test) ctx.goto('push-test'); else pushLeave(ctx); }
                };
            }
        },
        // ── 태풍 알림 권하기(시안 ⑧ Y1·Y2 · 설계 §23). 둘 다 차례 밖 화면 ─────────────────────
        //   오는 길: 방금 허용한 기기 = push-on 의 [다음] / 이미 알림을 받는 기기 = push-start 가 넘긴다(관심해역 저장 다음).
        {
            id: 'push-typhoon', group: 'push', full: true, title: '태풍 알림 권하기', skipOnPrev: true, noSave: true,
            enter: function (ctx) { if (!typhoonWanted(ctx)) { typhoonLeave(ctx); return Promise.reject(new Error('태풍 알림을 권할 기기가 아님')); } },
            render: function (root, ctx) {
                root.innerHTML = '<div class="sgt-card">' + pushProg(ctx) + '<span style="font-size:.8rem;font-weight:700;color:#93c5fd">이런 알림도 있어요</span>' +
                    '<h1>태풍이 생기면<br>알려 드릴까요?</h1>' +
                    // 예상 진로 안내는 「발생」 알림에만 붙는다(소멸 알림에는 없다 — 서버 services/typhoon_message.js buildDissipation). 그래서 문장을 나눴다.
                    '<p><b style="color:#fff">태풍이 새로 발생하면</b> 알림을 보내 드려요. 알림을 누르면 예상 진로를 바로 볼 수 있어요. 그 태풍이 사라질(소멸) 때도 한 번 알려 드려요.</p>' +
                    // 알림 예시 — 서버 services/typhoon_message.js buildOnset 이 만드는 모양(제목 「🌀 제N호 태풍 '이름' 발생」 · 본문 「○월 ○일 ○시 기준, 제주도 ○쪽 약 N해리 해상에서 …」)
                    '<div style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:10px 12px">' +
                    '<div style="font-size:.7rem;font-weight:700;color:#94a3b8;margin-bottom:4px">이런 알림이 와요 (예시)</div>' +
                    '<div style="font-weight:700;color:#fff">🌀 제○호 태풍 \'△△\' 발생</div>' +
                    '<div style="font-size:.8rem;color:#cbd5e1;line-height:1.5">○월 ○일 ○시 기준, 제주도 남쪽 약 ○○○해리 해상에서 태풍이 발생했습니다. 앱에서 예상 진로를 확인하세요.</div></div>' +
                    '<span style="font-size:.78rem;color:#94a3b8">지금은 꺼져 있어요. 우리나라에서 먼 바다에 생긴 태풍도 알려 드리고, 태풍이 없을 때는 알림이 오지 않아요.</span>' +
                    '<div id="sgt-ty-msg" style="display:none;font-size:.8rem;line-height:1.5;color:#fde68a"></div>' +
                    '<button class="sgt-big" data-a="on">태풍 알림도 받기</button>' +
                    '<button class="sgt-big ghost" data-a="no" style="padding:10px 0;font-size:.85rem">괜찮아요, 특보 알림만 받을게요</button>' +
                    '<span style="font-size:.75rem;color:#94a3b8">나중에 바꾸려면 앱 설정 › 푸시 알림 › 태풍 알림 받기</span></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'on') {
                        // 저장소에서 다시 읽어 켜진 것을 확인한 뒤에만 「켰어요」로 간다 — 저장이 안 됐는데 켰다고 말하지 않는다.
                        if (window.ZoneSetupApi.setTyphoonOn()) { ctx.data.typhoonJustOn = true; ctx.goto('push-typhoon-on'); }
                        else { var m = root.querySelector('#sgt-ty-msg'); if (m) { m.innerHTML = '태풍 알림을 켜지 못했어요. <b>앱 설정 › 푸시 알림 › 태풍 알림 받기</b>에서 켜 주세요.'; m.style.display = ''; } }
                    } else if (a === 'no') { ctx.data.typhoonNo = true; typhoonLeave(ctx); }      // 이번 튜토리얼에서는 다시 묻지 않는다
                };
            }
        },
        {
            id: 'push-typhoon-on', group: 'push', full: true, title: '태풍 알림을 켰어요', skipOnPrev: true, noSave: true,
            enter: function (ctx) { if (!ctx.data.typhoonJustOn) { typhoonLeave(ctx); return Promise.reject(new Error('방금 태풍 알림을 켠 것이 아님')); } },
            render: function (root, ctx) {
                // 방금 허용한 길이면 이 화면의 단추가 테스트 알림을 바로 보낸다(R1 을 거치지 않는다) —
                //   사용자 2026-12-14: 「다음 테스트 알림 받아보기 여기서 왼쪾 화면에서 누르면 바로 받아지게 하면 되지 않아 ? R1화면이 꼭 필요한거야 ?」 · 「이대로 가자.」
                var test = testAfterAllow(ctx);
                ctx.data.testView = (ctx.data.testView || 0) + 1;      // 이 차례 표시(selfTestPress — 앞선 차례의 결과는 버린다)
                root.innerHTML = '<div class="sgt-card">' + pushProg(ctx) + '<span style="font-size:.8rem;font-weight:700;color:#86efac">태풍 알림을 켰어요</span>' +
                    '<h1>태풍이 생길 때·사라질 때<br>알려 드려요</h1>' +
                    '<p>특보 알림과는 따로 옵니다. 관심해역과 상관없이 <b style="color:#fff">태풍 하나마다 생길 때 한 번, 사라질 때 한 번</b> 알려 드려요.</p>' +
                    '<span style="font-size:.75rem;color:#94a3b8">끄려면 앱 설정 › 푸시 알림 › 태풍 알림 받기</span>' +
                    (test ? '<div style="height:1px;background:rgba(255,255,255,.12)"></div>' +
                        '<p>이제 알림이 실제로 오는지 받아 볼까요? 아래 단추를 누르면 <b style="color:#fff">이 휴대폰으로 테스트 알림을 한 번</b> 보냅니다.</p>' +
                        '<span style="font-size:.75rem;color:#94a3b8">실제 특보가 아닙니다 · 이 휴대폰에만 보냅니다</span>' +
                        '<div id="sgt-test-msg" style="display:none;font-size:.8rem;line-height:1.5;color:#fde68a"></div>' +
                        '<button class="sgt-big" data-a="send">테스트 알림 받아 보기</button>' +
                        '<button class="sgt-big ghost" data-a="later" style="padding:10px 0;font-size:.85rem">테스트는 나중에</button>'
                        : '<button class="sgt-big" data-a="go">' + pushNextLabel(ctx) + '</button>') + '</div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'send') selfTestPress(ctx, e.target, root);
                    else if (a === 'later' || a === 'go') pushLeave(ctx);
                };
            }
        },
        {
            id: 'push-denied', group: 'push', full: true, title: '알림이 꺼져 있어요', skipOnPrev: true, noSave: true,
            enter: function (ctx) { if (ctx.data.pushResult !== 'denied') { ctx.goto('tide-tab'); return Promise.reject(new Error('허용 안 함 상태가 아님')); } },
            render: function (root, ctx) {
                ctx.data.pushDeniedRoot = root;
                pushDeniedDraw(root, ctx);
                // 설정에서 켜고 돌아오면 — 다시 읽어 허용이면 등록까지 하고 「켜졌어요」로
                var back = function () {
                    if (document.visibilityState !== 'visible') return;
                    pushState().then(function (st) {
                        if (!T.isActive() || T.current() !== 'push-denied') return;
                        // 아이폰 홈 화면 앱은 설정에서 허용하고 돌아오면 'prompt'(권한은 있는데 서버 등록 전 — webPushPerm)로 읽힌다.
                        //   이때는 **먼저 저절로 한 번 등록해 본다** — 되면 곧바로 「알림이 켜졌어요」, 아이폰이 받아 주지 않으면 그때만
                        //   [알림 켜기 마치기]를 보인다(누르면 창 없이 등록만 — pushAsk). 시도하는 동안은 「켜는 중」(pushAutoBusy).
                        //   [왜] 사용자 2026-12-14 「설정에서 알림 허용을 하면 다시 허용 창 열기를 할 필요 없는거 아니야 ?」 →
                        //        「추천대로 하는게 좋겠어. 1번으로 해서 업데이트하고 시험해보자」. 전에 단추부터 보였던 까닭
                        //        (「누른 동작 안에서만 아이폰이 받아 준다」)은 실기로 시험한 적 없는 추정이었다 — 그래서 저절로 해 보고, 안 되면 단추로 물러선다.
                        //   안드로이드·권한이 아직 허용이 아닌 아이폰은 종전대로 단추만 보인다(저절로 부르면 허용 창이 느닷없이 뜬다).
                        if (st === 'prompt' && !ctx.data.pushReask) {
                            var pp = pushPerm();
                            if (!(pp && pp.platform === 'ios' && window.Notification && window.Notification.permission === 'granted')) {
                                ctx.data.pushReask = true; pushDeniedDraw(root, ctx); return;
                            }
                            if (ctx.data.pushAutoBusy) return;                  // 이미 시도 중 — 돌아오기가 여러 번 와도 한 번만
                            ctx.data.pushAutoBusy = true;
                            pushDeniedDraw(root, ctx);
                            var asked;
                            try { asked = pp.request(); } catch (e0) { asked = Promise.reject(e0); }
                            return Promise.resolve(asked).then(pushNorm, function (e) { console.warn('[튜토리얼] 돌아온 뒤 저절로 등록 실패', e); return null; })
                                .then(function (r) {
                                    ctx.data.pushAutoBusy = false;
                                    if (!T.isActive() || T.current() !== 'push-denied') return;   // 그 사이 닫았거나 다른 화면으로 갔다
                                    if (r === 'granted') { ctx.data.pushResult = 'granted'; ctx.goto('push-on'); return; }
                                    if (r !== 'denied') ctx.data.pushReask = true;               // 거절(denied)이면 설정 길 안내 그대로
                                    pushDeniedDraw(root, ctx);
                                });
                        }
                        if (st !== 'granted') return;
                        return Promise.resolve().then(function () { return pushPerm().request(); }).then(function () {
                            if (T.isActive() && T.current() === 'push-denied') { ctx.data.pushResult = 'granted'; ctx.goto('push-on'); }
                        });
                    }).catch(function (err) { console.warn('[튜토리얼] 돌아온 뒤 알림 등록 실패', err); });
                };
                document.addEventListener('visibilitychange', back);
                ctx.onLeave(function () { document.removeEventListener('visibilitychange', back); });
            }
        },
        // ── ② 특보 알림 — 테스트 알림(시안 ⑥ R1·R2·R3·R4). 넷 다 차례 밖 화면 ─────────────
        {
            id: 'push-test', group: 'push', full: true, title: '테스트 알림 받아 보기', skipOnPrev: true, noSave: true,
            enter: function (ctx) { if (!selfTestOk()) { pushLeave(ctx); return Promise.reject(new Error('테스트 알림을 보낼 수 없는 기기')); } },
            render: function (root, ctx) {
                ctx.data.testView = (ctx.data.testView || 0) + 1;      // 이 차례 표시(selfTestPress — 앞선 차례의 결과는 버린다)
                root.innerHTML = '<div class="sgt-card">' + pushProg(ctx) + '<span style="font-size:.8rem;font-weight:700;color:#86efac">알림 확인</span>' +
                    '<h1>알림이 실제로 오는지<br>한번 받아 볼까요?</h1>' +
                    '<p>아래 단추를 누르면 <b style="color:#fff">이 휴대폰으로 테스트 알림을 한 번</b> 보냅니다. 특보가 발표됐을 때도 똑같은 모양으로 도착해요.</p>' +
                    '<span style="font-size:.75rem;color:#94a3b8">실제 특보가 아닙니다 · 이 휴대폰에만 보냅니다</span>' +
                    '<div id="sgt-test-msg" style="display:none;font-size:.8rem;line-height:1.5;color:#fde68a"></div>' +
                    '<button class="sgt-big" data-a="send">테스트 알림 받아 보기</button>' +
                    // [테스트는 나중에] — ② 자체는 건너뛸 수 없지만 테스트만은 미룰 수 있다(사용자 2026-12-13 「1- 두자」)
                    '<div style="display:flex;gap:8px"><button class="sgt-big ghost" data-a="later" style="flex:1;padding:10px 0;font-size:.85rem">테스트는 나중에</button>' +
                    '<button class="sgt-big ghost" data-a="prev" style="flex:1;padding:10px 0;font-size:.85rem">이전</button></div></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'send') selfTestPress(ctx, e.target, root);
                    else if (a === 'later') pushLeave(ctx);
                    else if (a === 'prev') ctx.goto('push-on');
                };
            }
        },
        {
            id: 'push-test-sent', group: 'push', full: true, title: '테스트 알림을 보냈어요', skipOnPrev: true, noSave: true,
            enter: function (ctx) { if (!ctx.data.testSent) { ctx.goto('push-test'); return Promise.reject(new Error('아직 보내지 않았다')); } },
            render: function (root, ctx) {
                ctx.data.testView = (ctx.data.testView || 0) + 1;      // 이 차례 표시(selfTestPress — 앞선 차례의 결과는 버린다)
                root.innerHTML = '<div class="sgt-card">' + pushProg(ctx) + '<span style="font-size:.8rem;font-weight:700;color:#86efac">테스트 알림을 보냈어요</span>' +
                    '<h1>화면 위쪽에<br>알림이 보이나요?</h1>' +
                    '<p>보내고 도착하기까지 <b style="color:#fff">몇 초</b> 걸릴 수 있어요. 소리나 진동도 함께 오는지 봐 주세요.</p>' +
                    '<div id="sgt-test-msg" style="display:none;font-size:.8rem;line-height:1.5;color:#fde68a"></div>' +
                    '<button class="sgt-big" data-a="ok">네, 받았어요</button>' +
                    '<div style="display:flex;gap:8px"><button class="sgt-big ghost" data-a="again" style="flex:1;padding:10px 0;font-size:.85rem">한 번 더 보내기</button>' +
                    '<button class="sgt-big ghost" data-a="no" style="flex:1;padding:10px 0;font-size:.85rem">안 왔어요</button></div></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'ok') ctx.goto('push-test-ok');
                    else if (a === 'again') selfTestPress(ctx, e.target, root);
                    else if (a === 'no') { ctx.data.testErr = ''; ctx.goto('push-test-fail'); }
                };
            }
        },
        {
            id: 'push-test-fail', group: 'push', full: true, title: '알림이 안 왔다면', skipOnPrev: true, noSave: true,
            render: function (root, ctx) {
                ctx.data.testView = (ctx.data.testView || 0) + 1;      // 이 차례 표시(selfTestPress — 앞선 차례의 결과는 버린다)
                var p = pushPerm(), ios = !!(p && p.platform === 'ios'), cap = window.Capacitor;
                // 「홈 화면 아이콘으로 열었나요?」는 아이폰 홈 화면 앱(웹 푸시)에만 — 설치 앱(Capacitor)에는 맞지 않는다(검토 2026-12-13)
                var pwa = ios && !(cap && cap.isNativePlatform && cap.isNativePlatform());
                var row = function (n, t, d) {
                    return '<div style="display:flex;gap:12px;align-items:flex-start"><span style="flex:none;width:26px;height:26px;border-radius:13px;background:rgba(68,138,255,.18);color:#93c5fd;font-weight:800;font-size:.8rem;display:flex;align-items:center;justify-content:center">' + n + '</span>' +
                        '<div><div style="font-weight:700;color:#f1f5f9">' + t + '</div><div style="font-size:.78rem;color:#94a3b8;line-height:1.5">' + d + '</div></div></div>';
                };
                var err = ctx.data.testErr || '';
                root.innerHTML = '<div class="sgt-card">' + pushProg(ctx) + '<span style="font-size:.8rem;font-weight:700;color:#fca5a5">알림이 안 왔다면</span>' +
                    '<h1>이 세 가지를<br>확인해 주세요</h1>' +
                    '<div id="sgt-test-msg" style="' + (err ? '' : 'display:none;') + 'font-size:.8rem;line-height:1.5;color:#fde68a">' + err + '</div>' +
                    row(1, '알림이 허용되어 있나요?', ios ? '아이폰 설정 › 알림 › SEA:GNAL › 알림 허용' : '휴대폰 설정 › 앱 › 바다:그 날 › 알림') +
                    row(2, ios ? '집중 모드(방해 금지)가 켜져 있나요?' : '방해 금지 모드가 켜져 있나요?', ios ? '켜져 있으면 알림이 조용히 쌓이기만 해요' : '켜져 있으면 알림이 와도 소리·화면이 안 떠요') +
                    row(3, pwa ? '홈 화면 아이콘으로 열었나요?' : '인터넷에 연결되어 있나요?', pwa ? '사파리로 바로 열면 알림을 받을 수 없어요' : '와이파이나 데이터가 끊기면 늦게 도착해요') +
                    '<button class="sgt-big" data-a="send">다시 보내 보기</button>' +
                    '<div style="display:flex;gap:8px">' + (p && typeof p.openSettings === 'function' ? '<button class="sgt-big ghost" data-a="set" style="flex:1;padding:10px 0;font-size:.85rem">휴대폰 설정 열기</button>' : '') +
                    '<button class="sgt-big ghost" data-a="later" style="flex:1;padding:10px 0;font-size:.85rem">나중에 할게요</button></div>' +
                    '<span style="font-size:.75rem;color:#94a3b8">그래도 안 오면 화면 위쪽 ✉ 단추(관리자와 대화)로 알려 주세요</span></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'send') selfTestPress(ctx, e.target, root);
                    else if (a === 'set') { try { p.openSettings(); } catch (err2) { console.warn('[튜토리얼] 휴대폰 설정 열기 실패', err2); } }
                    else if (a === 'later') pushLeave(ctx);
                };
            }
        },
        {
            id: 'push-test-ok', group: 'push', full: true, title: '알림 확인 끝', skipOnPrev: true, noSave: true,
            render: function (root, ctx) {
                var A = window.ZoneSetupApi, names = ctx.data.savedZones || [];
                var mine = names.length && !(A && A.pushTarget && A.pushTarget() === 'all');     // 알림 대상이 「모든 해역」이면 「관심해역에」라고 하지 않는다(검토 2026-12-13)
                root.innerHTML = '<div class="sgt-card">' + pushProg(ctx) + '<span style="font-size:.8rem;font-weight:700;color:#86efac">확인 끝</span>' +
                    '<h1>좋아요,<br>알림이 잘 도착합니다</h1>' +
                    '<p>이제 <b style="color:#fff">' + (mine ? '관심해역에 ' : '') + '특보가 발표·해제되면</b> 방금처럼 알려 드려요.</p>' +
                    '<button class="sgt-big" data-a="go">' + pushNextLabel(ctx) + '</button></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'go') pushLeave(ctx);
                };
            }
        },
        {
            id: 'push-skip', full: true, title: '닫기 전에 — 알림 허용', skipOnPrev: true, noSave: true,
            enter: function (ctx) {
                if (!ctx.data.pushClosing) { ctx.goto('tide-tab'); return Promise.reject(new Error('닫는 길이 아님')); }
                return pushState().then(function (st) {
                    if (!T.isActive() || T.current() !== 'push-skip') return Promise.reject(new Error('그 사이 다른 화면으로 갔다'));
                    if (st === 'prompt') return;
                    ctx.data.pushAsked = true; ctx.stop(ctx.data.closeFinished, true);       // 이미 허용·거절됐거나 읽지 못함 — 붙잡지 않고 닫는다
                    return Promise.reject(new Error('닫기 전에 물을 것이 없음(' + st + ')'));
                });
            },
            render: function (root, ctx) {
                var p = pushPerm();
                root.innerHTML = '<div class="sgt-card"><span style="font-size:.8rem;font-weight:700;color:#93c5fd">닫기 전에 하나만</span>' +
                    '<h1>알림 허용만은<br>지금 해 두세요</h1>' +
                    '<p>안내는 나중에 보셔도 됩니다. 다만 <b style="color:#fff">특보 알림은 지금 [허용]을 눌러 둬야 나중에 받을 수 있어요.</b> <b style="color:#fca5a5">지금 누르지 않으면 특보가 발표돼도 알림이 오지 않습니다.</b></p>' +
                    sysBoxHtml(p && p.platform) +
                    '<button class="sgt-big" data-a="ask">알림 허용하러 가기</button>' +
                    '<span style="font-size:.75rem;color:#94a3b8;text-align:center">알림은 앱 설정에서 언제든 끌 수 있어요</span>' +
                    '<button class="sgt-big ghost" data-a="no" style="border:0;padding:8px 0;font-size:.85rem">허용하지 않고 닫기</button></div>';
                root.onclick = function (e) {
                    var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
                    if (a === 'ask') pushAsk(ctx, e.target);
                    else if (a === 'no') { pushNoAsk(); ctx.data.pushAsked = true; ctx.stop(ctx.data.closeFinished, true); }
                };
            }
        }
    ]);

    // 시험·점검용 손잡이
    T._a2hs = { on: A2HS_ON, should: a2hsShould, other: iosOtherShould };
    T._andApp = { should: andShould, url: ANDROID_APP_URL };
    T._push.on = FIRST_RUN_ON; T._push.firstRun = _firstRun; T._push.autoRun = _autoRun; T._push.norm = pushNorm;
    T._zone = { picked: function () { return pickedNames(); }, pick: function (n, stage) { _picked[n] = stage || 0; }, searchPlace: searchPlace,
        OLD: OLD, state: function () { return JSON.parse(JSON.stringify(_picked)); }, oldPicks: oldPicks, changeNote: changeNote, emptyNote: emptyNote };
})();
