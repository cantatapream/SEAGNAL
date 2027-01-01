/**
 * ============================================================================
 * 파일명: js/ocean-map/warnings/ocean_warn_gale.js
 * 역할 : 해양종합정보 지도의 「특보 현황」 색칠에 **육지 바닷가 구역 82곳의 강풍특보(초록)와 태풍특보(바다 태풍과 같은 빨강)** 를 더한다.
 *        태풍이 오면 육지의 강풍특보는 태풍특보로 바뀌어 강풍 쪽에서 사라진다 — 강풍만 그리면 바람이 가장 셀 때 지도가 빈다(사용자 2026-12-25 「함께 반영하자.」).
 *        바다 구역(풍랑·태풍)과 같은 규칙으로 칠한다(사용자 확정 2026-12-26) — 주의보는 연하게, 경보는 조금 진하게(0.42) + 붉은 대각선 빗금 + 짙은 테두리,
 *        발효 전은 칠 없이 점선 테두리만(바다와 달리 점무늬는 없다 — 「강풍의 경우 발효 전인경우에 점을 반영하지말고 테두리만 점선으로」).
 *        육지 태풍은 바다 태풍과 색이 같아 경계가 안 보인다 → **바다와 맞닿은 테두리에만 가는 흰 선**(_coastLine).
 *        사용자 2026-12-26 「태풍의 경우 해상과 맞닿는 테두리 부분만 다른색 선으로 구분했으면 좋겠는데」 · 「가는흰선이 좋겠어.」
 *        다음 특보가 기다리는 구역은 이름 옆에 ▲(오를 예정)·▼(내릴 예정)를 단다(trendOf — 바다 구역 이름표와 같은 표시).
 *        구역을 누르면 바다 구역과 같은 가운데 팝업(발표시각·발효시각·해제예정)이 뜬다 — 팝업은 ocean_warn_active5.js 가 띄우고, 여기서는 「어느 구역을 눌렀나」(hitZone)와
 *        팝업이 떠 있는 구역의 노란 테두리(setSelected)를 맡는다. 옛 화면(시험에서만 뜬다)은 종전대로 아래쪽 안내 글. 푸시·메인 화면과는 무관하다.
 * 사용자 2026-12-26: 「육상 강풍 또는 육상 태풍 구역을 눌렀을 때에도 바다를 눌렀을 때와 마찬가지로 화면에 팝업으로 동일한 방식으로 표출되어야 함.」
 * 사용자 2026-12-25: 「강풍 특보를 … 해양종합정보 탭의 특보 현황 지도에 … 해안가 위주로 나오도록」 ·
 *        「해안가에 홋줄 걸어놓은 선박들에 대해서」 · 색은 처음 결정 카드에서 「남색」, 2026-12-26 풍랑과 맞바꿔 초록(「맞바꾼 색을 원한거야」) · 구역 82곳은 사용자가 지도에서 직접 고름.
 * [연계]
 *  - 사용하는 파일 : ocean_warn_active1.js(_const 색·단계별 진하기·발효 전 점선) ·
 *                   core/index2_patch.js(_showOceanToast) · ocean-map/map(window.getOceanMap)
 *  - 서버 API      : GET /api/gale-zones?v=2(부속 섬이 든 구역 모양 + 바다와 맞닿은 구간 coast — 한 번. scripts/gale_islets/ 가 만든다) · GET /api/gale-status(지금 강풍·육지 태풍특보(구역마다 kind) — services/gale_status.js · 특보 갱신 신호 때 + 켜져 있는 동안 5분마다)
 *  - 마크업        : 없음(범례 줄은 ocean_warn_active4.js _renderLegend 가 그린다 · 색은 index2.html .wal-swatch[gale])
 *  - 나를 쓰는 곳  : window.OceanWarnGale — ocean_warn_active1.js(_hasAnyColorableActive) · 4.js(_activate·_deactivate·_renderLegend) ·
 *                   5.js(tryHandleClick · _omHandleClick(hitZone) · _showGaleBox·_hideBox(setSelected)) ·
 *                   ocean_warn_zone.js(_landHoleStart → filledRings — 색이 칠해진 육지 구역 자리에는 바다 색을 칠하지 않는다. 2026-12-26)
 * [로드 순서] ocean_warn_active1~3.js 뒤, ocean_warn_active4.js 앞(4·5 가 window.OceanWarnGale 을 부른다 — 없어도 죽지는 않는다)
 * ============================================================================
 */
(function () {
    'use strict';

    // 강풍 = 초록(2026-12-26 사용자 확정 — 풍랑과 색을 맞바꿈. 그 전에는 남색) · 육지 태풍 = 바다 태풍과 같은 빨강(사용자 2026-12-25 「함께 반영하자」) — 색은 ocean_warn_active1.js ALERT_COLORS 의 gale·typhoon
    var PALETTE = { '강풍': 'gale', '태풍': 'typhoon' };
    var COAST_MIN_PX = 10;                // 태풍 때 바다 쪽 흰 선: 화면에서 이보다 작은 조각(섬)은 긋지 않는다 — 사용자 2026-12-26 「선이 두꺼워서 너무 지저분한데」(전국 화면에서 작은 섬마다 흰 고리가 생겼다)
    var STATUS_URL = '/api/gale-status', ZONES_URL = '/api/gale-zones?v=2';   // v=2 = 부속 섬이 든 모양(이 표시가 없으면 서버가 섬 없는 옛 모양을 준다 — 옛 화면이 새 모양을 받으면 느려진다)
    var ISLET_MIN_PX = 2;                 // 화면에서 이보다 작은 부속 섬은 그리지 않는다(확대하면 나온다) — _lod
    var HOLE_MIN_PX = 8;                  // 화면에서 이보다 작은 섬은 바다 색을 비우지 않는다(섬 색은 그대로 칠한다) — 다 비우면 지도를 끌 때 끊긴다. filledRings
    var SMALL_PX = 12;                    // 화면에서 이보다 작은 구역(섬)은 점도 함께 찍는다 — 없으면: 전국 화면에서 울릉도·흑산도 같은 섬의 특보가 안 보인다
    var SMALL_DOT_R = 2.8;                // 그 점의 반지름(px) — 확정 시안 「흰 테 없는 작은 점」의 값

    var _layer = null, _source = null, _geoLoaded = false, _geoLoading = false;
    var _visible = false;
    var _byId = {};                       // 구역 번호 → /api/gale-status 의 그 구역
    var _fresh = null;                    // null = 아직 못 받음 · true = 최신 · false = 서버가 「자료 지연」이라고 함(또는 받기 실패)
    var _fetching = false;
    var _held = null;                     // 방금까지 특보가 있었는데 자료가 끊긴 동안 { 강풍: 있었나, 태풍: 있었나 } (refresh·hasAny·hasKind)
    var _selId = null;                    // 팝업이 떠 있는 구역 번호 — 그 구역만 노란 테두리(setSelected)
    var _muted = false;                   // 처음 써보기(튜토리얼)가 「예시 특보」를 보여주는 동안 true — 실제 육지 특보를 그리지 않는다(setMuted)
    // 받기 제한 시간 — 없으면: 응답이 오지도 끊기지도 않는 요청 하나가 _fetching 을 붙든 채 남아 그 뒤의 다시 받기(5분 시계·특보 갱신 신호)가 전부 막히고,
    //   해제된 특보가 「자료 지연」 표시도 없이 지도에 남는다(2026-12-26 독립 검토에서 재현: 멈춘 요청 1번 뒤 다시 받기 10번이 서버에 닿지 않았다)
    var FETCH_TIMEOUT_MS = 15000;

    /**
     * 그 구역의 단계 — 바다 구역과 같은 열쇠('upcoming' 발표·발효 전 | '주의보' | '경보').
     * 예: { level:'경보', upcoming:false } → '경보' / { level:'주의보', upcoming:true } → 'upcoming'
     * [연계] ← _style · legendStages
     */
    function _stage(z) { return z.upcoming ? 'upcoming' : z.level; }

    /**
     * 다음 특보가 지금보다 높은가 낮은가 — 'up'(▲) · 'down'(▼) · ''(다음 특보 없음·같은 단계·아직 발효 전).
     * 순서는 바다 구역 규칙(forecast/alerts/escalation.js zoneTrend — 태풍 > 풍랑, 경보 > 주의보)을 육지에 옮긴 것: 태풍 > 강풍, 경보 > 주의보.
     * 예: 강풍주의보 발효 + 강풍경보 대기 → 'up' / 태풍경보 발효 + 강풍주의보 대기 → 'down' / 강풍경보 발효 + 태풍주의보 대기 → 'up'
     * @param {object} z /api/gale-status 의 구역 @returns {'up'|'down'|''}
     * [연계] ← _style(이름 옆 세모) · ocean_warn_active5.js _showGaleBox(팝업 뱃지의 세모)
     */
    function trendOf(z) {
        if (!z || z.upcoming || !z.next) return '';
        var rank = function (k, l) { return (k === '태풍' ? 20 : 10) + (l === '경보' ? 2 : 1); };
        var cur = rank(z.kind, z.level), nx = rank(z.next.kind, z.next.level);
        return nx > cur ? 'up' : nx < cur ? 'down' : '';
    }

    /**
     * 모양 하나의 고리들을 좌표로 풀어 둔 것 — [조각][고리] = { e: 범위, c: 좌표들 }. 한 번 풀어 그 모양에 적어 둔다.
     * 없으면: 확대할 때마다 바닷가 구간 하나하나에 고리 전체를 다시 복사한다(느린 휴대폰 흉내에서 태풍 때 한 번 그리기 67 → 1,131ms — 2027-01-01 실측).
     * 예: _rings(진도 모양)[0][0].c → 진도 본섬 바깥 고리의 좌표들
     * @param {ol.geom.Polygon|ol.geom.MultiPolygon} g @returns {Array<Array<{e: number[], c: number[][]}>>}
     * [연계] ← _coastLine · filledRings
     */
    function _rings(g) {
        var c = g.get('_galeRings');
        if (!c) {
            c = (g.getPolygons ? g.getPolygons() : [g]).map(function (p) { return p.getLinearRings().map(function (r) { return { e: r.getExtent(), c: r.getCoordinates() }; }); });
            g.set('_galeRings', c, true);
        }
        return c;
    }

    /**
     * 그 구역 테두리 가운데 바다와 맞닿은 구간을 선으로 — 지금 축척에서 그릴 것만(작은 섬은 빼고, 구불구불한 선은 다듬어서). 없으면 null.
     * 예: 전국 화면의 거제 → 본섬 바깥 해안선 한두 줄(딸린 작은 섬 고리는 없음) / 확대하면 작은 섬 둘레도 나온다
     * 구간은 구역 그림 파일의 coast([[조각, 고리, 첫 점, 끝 점], …] — scripts/gale_islets/final.py)에서 온다. 축척이 같으면 만들어 둔 것을 다시 쓴다.
     * @param {ol.Feature} feature @param {number} resolution @returns {ol.geom.MultiLineString|null}
     * [연계] ← _style(태풍 구역)
     */
    function _coastLine(feature, resolution) {
        var c = feature.get('_galeCoast');
        if (c && c.res === resolution) return c.geom;
        var runs = feature.get('coast') || [], polys = _rings(feature.getGeometry()), lines = [];
        for (var i = 0; i < runs.length; i++) {
            var u = runs[i], ring = polys[u[0]] && polys[u[0]][u[1]];
            if (!ring) continue;
            if (Math.max(ring.e[2] - ring.e[0], ring.e[3] - ring.e[1]) / resolution < COAST_MIN_PX) continue;
            lines.push(ring.c.slice(u[2], u[3] + 1));
        }
        var geom = lines.length ? new ol.geom.MultiLineString(lines).simplify(0.9 * resolution) : null;
        feature.set('_galeCoast', { res: resolution, geom: geom }, true);
        return geom;
    }

    /**
     * 강풍·태풍 구역 하나의 그림. 특보가 없는 구역은 그리지 않는다(null).
     * 예: 여수 강풍주의보 → 초록 연하게(0.34) + 초록 테두리 / 여수 강풍경보 → 초록 0.42 + 붉은 대각선 빗금 + 짙은 초록 굵은 테두리
     *     태안 강풍주의보 발표(발효 전) → 칠 없이 초록 점선 테두리만 / 거제 태풍경보 → 빨강 0.42 + 짙은 빨강 빗금 + 바다와 맞닿은 테두리에 가는 흰 선
     *     다음 특보가 더 높으면 이름 옆 빨간 ▲, 낮으면 초록 ▼(이름이 안 들어가는 축척에서는 세모만 구역 가운데에)
     * @param {ol.Feature} feature @param {number} resolution @returns {Array<ol.style.Style>|null}
     * [연계] ← _ensureLayer(층의 style) / → OceanWarnActive._const(ALERT_COLORS·STAGE_FILL_ALPHA·UPCOMING·STROKE_ALPHA) · _coastLine · trendOf
     */
    function _style(feature, resolution) {
        var z = _muted ? null : _byId[feature.get('id')];
        var ns = window.OceanWarnActive;
        if (!z || !ns || !ns._const) return null;
        var C = ns._const, stage = _stage(z), up = stage === 'upcoming', warn = stage === '경보';
        var pal = C.ALERT_COLORS[PALETTE[z.kind] || 'gale'], RGB = pal.rgb, sel = z.id === _selId;
        var font = window.MapFont ? window.MapFont.font('bold 11px "Pretendard", sans-serif') : 'bold 11px "Pretendard", sans-serif';
        var big = _biggest(feature), small = big.size / resolution < SMALL_PX;
        var name = String(feature.get('name') || '').replace(/\./g, '·');
        var shape = _lod(feature, resolution), parts = (warn && !sel) ? _split(shape, COAST_MIN_PX * resolution) : null;
        var styles = [new ol.style.Style({
            geometry: parts ? parts.big : shape,
            // 발효 전은 칠하지 않는다 — 다만 속이 빈 그림은 테두리를 눌러야만 잡히므로, 안 보이는 칠(진하기 0)을 깔아 구역 안 어디를 눌러도 팝업이 뜨게 한다
            // 경보는 바다 구역과 같은 대각선 빗금을 얹는다(ocean_warn_active3.js _stripeFillPattern — 사용자 2026-12-26 「진하기 42%에 빗금으로하자.」 · 「대각선 하나만」)
            fill: new ol.style.Fill({ color: (warn && pal.stripe && ns._stripeFillPattern) ? ns._stripeFillPattern('rgba(' + RGB + ',' + C.STAGE_FILL_ALPHA[stage] + ')', pal.stripe) : 'rgba(' + RGB + ',' + C.STAGE_FILL_ALPHA[stage] + ')' }),
            // 팝업이 떠 있는 구역은 바다 구역과 같은 노란 테두리(ocean_warn_active3.js _coloredStyle 의 선택 강조와 같은 색·굵기)
            stroke: sel ? new ol.style.Stroke({ color: 'rgba(255, 200, 80, 0.95)', width: 2.5 })
                : up ? new ol.style.Stroke({ color: 'rgba(' + RGB + ',' + C.UPCOMING.strokeAlpha + ')', width: C.UPCOMING.landWidth, lineDash: C.UPCOMING.landDash })
                : warn ? new ol.style.Stroke({ color: 'rgb(' + pal.dark + ')', width: 2.2 })
                : new ol.style.Stroke({ color: 'rgba(' + RGB + ',' + C.STROKE_ALPHA + ')', width: 1.2 }),
            zIndex: sel ? 3 : 0   // 이웃 구역의 테두리·흰 선에 노란 선이 덮이지 않게 위에 그린다
        })];
        // 육지 태풍 — 바다와 맞닿은 테두리에만 가는 흰 선(발효 전은 칠이 없어 가를 것이 없다)
        var coast = (z.kind === '태풍' && !up) ? _coastLine(feature, resolution) : null;
        if (coast) styles.push(new ol.style.Style({ geometry: coast, stroke: new ol.style.Stroke({ color: '#ffffff', width: 1.3, lineCap: 'round', lineJoin: 'round' }), zIndex: 2 }));
        // 경보의 작은 부속 섬 — 굵은 테두리(2.2)면 섬이 짙은 덩어리로 뭉개져서 얇은 테두리로 따로 그린다
        if (parts) styles.push(new ol.style.Style({ geometry: parts.small, fill: styles[0].getFill(), stroke: new ol.style.Stroke({ color: 'rgb(' + pal.dark + ')', width: 0.8 }), zIndex: 0 }));
        styles.push(new ol.style.Style({
            geometry: big.poly,   // 이름표는 가장 큰 조각에 한 번만 — 구역 전체에 달면 섬마다 같은 이름이 찍힌다(강화가 두 번)
            text: new ol.style.Text({
                text: name, font: font, overflow: false,   // 조각 안에 안 들어가면 이름을 숨긴다(확대하면 나온다)
                fill: new ol.style.Fill({ color: '#0b2545' }), stroke: new ol.style.Stroke({ color: 'rgba(255,255,255,0.95)', width: 3 })
            }),
            zIndex: 4
        }));
        if (small) {
            // 작은 섬의 점 — 흰 테 없는 작은 점(사용자 2026-12-26 「왜 이렇게 똥그랗게 표현된거야 ? 섬이?」 → 시안 셋 가운데 「흰 테 없는 작은 점」. 그 전: 반지름 5 + 흰 테 2).
            //   주의보 = 종류 색, 경보 = 짙은 색, 발효 전 = 속이 빈 종류 색 고리(발효 전은 칠하지 않는다는 규칙 그대로). 섬 모양은 그대로 그리고 그 위에 덧찍는다.
            styles.push(new ol.style.Style({
                geometry: big.point,
                image: new ol.style.Circle({ radius: SMALL_DOT_R, fill: up ? null : new ol.style.Fill({ color: warn ? 'rgb(' + pal.dark + ')' : 'rgba(' + RGB + ',0.75)' }),
                    stroke: up ? new ol.style.Stroke({ color: 'rgb(' + RGB + ')', width: 1.2 }) : null }),
                zIndex: 4
            }));
        }
        var trend = trendOf(z);
        if (trend) {
            // 이름이 그 조각에 들어가면 이름 오른쪽, 안 들어가면(이름이 숨는 축척) 구역 가운데, 점으로 찍힌 섬이면 점 오른쪽.
            //   「들어가나」는 OL 이 이름을 숨길 때 보는 것과 같은 값이다(조각 안쪽 점을 지나는 가로 폭 = getInteriorPoint 의 셋째 값).
            var w = _labelWidth(name, font), fits = big.point.getCoordinates()[2] / resolution >= w;
            styles.push(new ol.style.Style({
                geometry: big.point,
                text: new ol.style.Text({
                    text: trend === 'down' ? '▼' : '▲',
                    font: window.MapFont ? window.MapFont.font('bold 14px Arial, sans-serif') : 'bold 14px Arial, sans-serif',   // 바다 구역 세모와 같은 크기·색(ocean_warn_active3.js)
                    fill: new ol.style.Fill({ color: trend === 'down' ? '#10b981' : '#ff3b3b' }),
                    stroke: new ol.style.Stroke({ color: 'rgba(255,255,255,0.95)', width: 2.5 }),
                    offsetX: small ? 10 : fits ? Math.round(w / 2 + 10) : 0
                }),
                zIndex: 5
            }));
        }
        return styles;
    }

    /**
     * 그 구역을 지금 축척에 맞게 덜어 낸 모양 — 화면에서 ISLET_MIN_PX 보다 작은 섬은 빼고, 테두리는 한 픽셀 안에서 다듬는다. 많이 확대하면 원래 모양 그대로.
     * 없으면: 부속 섬 1,900여 조각을 전국 화면에서도 다 그려 한 번 그리는 데 17 → 429ms 가 걸리고, 바닷가가 초록 점으로 지저분하다(2027-01-01 실측).
     * 예: 전국 화면의 진도 → 진도 본섬과 큰 섬 몇 개 / 조도를 확대 → 관매도·병풍도까지 전부
     * @param {ol.Feature} feature @param {number} resolution @returns {ol.geom.MultiPolygon}
     * [연계] ← _style(칠·테두리) · filledRings(바다 색을 비울 자리 — 칠과 같은 모양이어야 틈이 안 생긴다)
     */
    function _lod(feature, resolution) {
        var res = Math.pow(2, Math.floor(Math.log(resolution) / Math.LN2)), all = feature.get('_galeLod');
        if (!all) feature.set('_galeLod', all = {}, true);
        if (all[res]) return all[res];
        for (var k in all) if (k / res > 4 || res / k > 4) delete all[k];   // 지금 축척에서 먼 단계는 버린다 — 없으면 확대·축소할수록 기억이 쌓인다
        var g = feature.getGeometry(), big = _biggest(feature).poly.getExtent(), keep = [];
        (g.getPolygons ? g.getPolygons() : [g]).forEach(function (p) {
            var e = p.getExtent();
            if (Math.max(e[2] - e[0], e[3] - e[1]) < ISLET_MIN_PX * res && !ol.extent.equals(e, big)) return;
            var q = p.simplify(res);
            keep.push(q.getArea() > 0 ? q : p);
        });
        return (all[res] = new ol.geom.MultiPolygon(keep));
    }

    /**
     * 모양을 큰 조각과 작은 조각(긴 쪽이 size 미만)으로 나눈다. 한쪽이 비면 나눌 것이 없어 null. 같은 축척이면 나눠 둔 것을 다시 쓴다.
     * 예: 신안(전국 화면) → { big: 큰 섬들, small: 화면에서 10px 이 안 되는 섬들 }
     * @param {ol.geom.MultiPolygon} g _lod 의 모양 @param {number} size m @returns {{big: ol.geom.MultiPolygon, small: ol.geom.MultiPolygon}|null}
     * [연계] ← _style(경보)
     */
    function _split(g, size) {
        var c = g.get('_galeSplit');
        if (c && c.size === size) return c.parts;
        var b = [], s = [];
        g.getPolygons().forEach(function (p) { var e = p.getExtent(); (Math.max(e[2] - e[0], e[3] - e[1]) < size ? s : b).push(p); });
        c = { size: size, parts: b.length && s.length ? { big: new ol.geom.MultiPolygon(b), small: new ol.geom.MultiPolygon(s) } : null };
        g.set('_galeSplit', c, true);
        return c.parts;
    }

    /** 이름표 글자 폭(px) — 세모를 이름 바로 오른쪽에 놓으려고 잰다. 같은 이름·글꼴은 한 번만. [연계] ← _style */
    var _lw = {}, _lwCtx = null;
    function _labelWidth(name, font) {
        var k = font + '|' + name;
        if (_lw[k]) return _lw[k];
        try { if (!_lwCtx) _lwCtx = document.createElement('canvas').getContext('2d'); _lwCtx.font = font; return (_lw[k] = _lwCtx.measureText(name).width); }
        catch (e) { return name.length * 11; }   // 캔버스를 못 쓰는 환경 — 글자 수로 어림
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
        var settled = false, ac = (typeof AbortController === 'function') ? new AbortController() : null;
        var done = function (fresh, zones) {
            if (settled) return;          // 제한 시간이 먼저 끝냈으면 뒤늦은 답은 버린다(다음 받기가 새로 받는다)
            settled = true; clearTimeout(timer);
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
        var timer = setTimeout(function () {
            console.warn('[OceanWarnGale] 강풍 현황 받기가 ' + (FETCH_TIMEOUT_MS / 1000) + '초 안에 끝나지 않아 실패로 봅니다');
            done(false, []);
            if (ac) ac.abort();
        }, FETCH_TIMEOUT_MS);
        fetch(STATUS_URL, ac ? { cache: 'no-store', signal: ac.signal } : { cache: 'no-store' }).then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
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
    function hasAny() { if (_muted) return false; if (_held) return true; for (var k in _byId) if (Object.prototype.hasOwnProperty.call(_byId, k)) return true; return false; }

    /** 그 종류('강풍'|'태풍')가 걸린 구역이 있나(끊긴 동안은 방금까지 있었나). 예: hasKind('태풍') → true [연계] ← ocean_warn_active4.js _renderLegend(범례의 강풍 줄·태풍 줄) */
    function hasKind(kind) {
        if (_muted) return false;
        if (_held) return !!_held[kind];
        for (var k in _byId) if (Object.prototype.hasOwnProperty.call(_byId, k) && (_byId[k].kind || '강풍') === kind) return true;
        return false;
    }

    /** 서버가 「강풍 자료 지연」이라고 했나(아직 한 번도 못 받은 것은 지연이 아니다). [연계] ← ocean_warn_active4.js _renderLegend */
    function isStale() { return !_muted && _fresh === false; }

    /** 구역 모양과 최신 강풍 현황을 둘 다 받았나. 예: 아직 받는 중이거나 「자료 지연」이면 false. [연계] ← warn-widget/warn_widget_run.js load(못 받은 채 위젯 그림을 만들지 않게) */
    function isReady() { return _geoLoaded && _fresh === true; }

    /**
     * 실제 육지 특보를 잠깐 숨긴다/다시 보인다 — 처음 써보기(튜토리얼)의 「예시 특보」 단계용.
     * 그 단계는 화면에 「지금 보이는 것은 연습용 예시」라고 적는데, 숨기지 않으면 진짜 강풍·태풍과 범례 「강풍」 줄이 예시와 섞여 나온다(2026-12-26 독립 검토 지적).
     * 숨긴 동안: 지도에 안 그리고 · hasAny·hasKind·isStale 이 false · 눌러도 안 잡힌다. 자료 받기는 그대로 돈다(풀면 바로 지금 것이 보인다).
     * 예: setMuted(true) → 육지 구역·범례 강풍 줄이 사라진다 / setMuted(false) → 다시 나온다
     * @param {boolean} on  [연계] ← js/onboarding/tutorial_steps.js demoAlertsOn·demoAlertsOff / → OceanWarnActive.onGaleChanged
     */
    function setMuted(on) {
        on = !!on;
        if (on === _muted) return;
        _muted = on;
        if (_layer) _layer.changed();
        var ns = window.OceanWarnActive;
        if (ns && typeof ns.onGaleChanged === 'function') ns.onGaleChanged();
    }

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
        // 숨김(setMuted) 중에는 _style 이 아무것도 안 그리므로 여기서도 잡히지 않는다(그려진 것만 눌린다 — 검사 「숨김」 문항이 확인)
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

    /**
     * 지금 색이 칠해진(발효 중) 육지 구역의 테두리 고리들 — 바다 구역 색칠이 그 자리를 비우는 데 쓴다.
     * 바다 구역 그림은 섬과 바닷가 땅까지 덮고 있어(원본이 그렇다), 그대로 두면 같은 강풍주의보라도 바다 색이 깔린 섬은 청록, 뭍은 연두로 달리 보인다.
     * 예: 신안 강풍주의보 + 서해 풍랑주의보 → 신안 섬 고리들을 돌려준다(그 자리에는 바다 남색을 칠하지 않는다) / 발효 전(칠 없음)·숨김·꺼짐 → 빈 배열
     * @param {Array<number>} extent 지금 화면 범위(EPSG:3857) — 화면 밖 구역은 뺀다
     * @param {number} [resolution] 지금 축척 — 주면 그 축척에 그려지는 모양(_lod)으로, 안 주면 원래 모양으로
     * @returns {Array<Array<Array<number>>>} 고리마다 [[x, y], …]
     * [연계] ← ocean_warn_zone.js _landHoleStart(바다 색칠 층의 prerender)
     */
    function filledRings(extent, resolution) {
        var out = [];
        if (!_visible || _muted || !_source) return out;
        var fs = _source.getFeatures();
        for (var i = 0; i < fs.length; i++) {
            var f = fs[i], z = _byId[f.get('id')], g = f.getGeometry();
            if (!z || _stage(z) === 'upcoming' || !g || (extent && !ol.extent.intersects(g.getExtent(), extent))) continue;
            if (resolution) g = _lod(f, resolution);
            _rings(g).forEach(function (p) { p.forEach(function (r) {
                if (extent && !ol.extent.intersects(r.e, extent)) return;                                              // 화면 밖 섬
                if (resolution && Math.max(r.e[2] - r.e[0], r.e[3] - r.e[1]) < HOLE_MIN_PX * resolution) return;       // 아주 작은 섬
                out.push(r.c);
            }); });
        }
        return out;
    }

    window.OceanWarnGale = { setVisible: setVisible, hasAny: hasAny, hasKind: hasKind, isStale: isStale, isReady: isReady, refresh: refresh, tryHandleClick: tryHandleClick, describe: describe, hitZone: hitZone, setSelected: setSelected, trendOf: trendOf, setMuted: setMuted, filledRings: filledRings };

    // 설정 「글자 크기」가 바뀌면 구역 이름표를 새 크기로 다시 그린다(바다 구역 ocean_warn_zone.js 와 같게 — 없으면 지도를 움직여야 바뀐다). [연계] js/shared/ui/map_font.js 'fontsizechange'
    window.addEventListener('fontsizechange', function () { if (_layer) _layer.changed(); });
    // 앱이 특보를 새로 받을 때마다 강풍도 다시 받는다. 처음 한 번은 바로.
    window.addEventListener('seagnal:alerts-changed', refresh);
    // 그 신호는 앱이 바다 특보를 「받는 데 성공했을 때」만 난다 — 통신이 끊기면 신호도 없어 옛 강풍이 지금 것처럼 남는다.
    // 그래서 색칠이 켜져 있는 동안은 5분마다 따로 묻는다(없으면: 통신이 끊긴 동안 옛 강풍이 아무 표시 없이 지금 것으로 보인다). 실패하면 위 refresh 가 비우고 「자료 지연」을 적는다.
    setInterval(function () { if (_visible) refresh(); }, 5 * 60e3);
    refresh();
})();
