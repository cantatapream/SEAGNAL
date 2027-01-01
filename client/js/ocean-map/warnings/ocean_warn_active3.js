/**
 * ============================================================================
 * 파일명: js/ocean_warn_active3.js  (3/5 — 폴리곤 색상 스타일러)
 * 역할 : OceanWarnZone.setActiveStyler 에 등록할 스타일 함수 구현.
 *        부모/자식 feature 별로 활성 맵을 조회해 색칠 또는 기본 outline fallback.
 * [연계]
 *  - 사용하는 파일 : ocean_warn_active1.js(네임스페이스), ocean_warn_active2.js(활성 맵/_buildChildInfoForStyle),
 *                    ocean_warn_zone.js(buildSubZoneTextStyle/getSubFullName/getMainZoneName), OpenLayers(ol.style.*)
 *                    forecast/alerts/prelim_lapsed.js(lapsedZone·lapsedKid — 예고시간이 지난 예비특보 구역을 회색으로, _styler 에서만)
 *  - 서버 API      : 없음
 *  - 마크업        : 없음 (폴리곤 OL Style 만 반환)
 *  - 나를 쓰는 곳  : ns._styler — ocean_warn_active4.js _activate 가 OceanWarnZone.setActiveStyler(ns._styler)로 등록
 *                    ns._styleAlways(켜짐 여부와 무관) — js/pc-layout/pc_alert_map.js(PC 화면 특보 전용 지도)
 * ============================================================================
 *
 * [등록 흐름]
 *   1. 4.js 의 _activate() 가 OceanWarnZone.setActiveStyler(ns._styler) 호출
 *   2. ocean_warn_zone.js 가 _zoneStyle / _subZoneStyle 마다 _styler 우선 호출
 *   3. _styler 가 OL Style 반환하면 그 스타일 적용, null 반환하면 기본 outline
 *
 * [핵심 정책]
 *   - 활성 맵에 paletteKey 가 있는 zone   → 채색 스타일 반환
 *   - 활성 맵에 zone 자체 없음            → null 반환 (기본 점선 outline 그대로)
 *   - 자식 feature 는 부모 zone 색상을 따라감 (자식 단위 분리는 추후 고도화 예정)
 * ============================================================================
 */

(function () {
    'use strict';

    var ns = window.OceanWarnActive;
    if (!ns) return;

    // ────────────────────────────────────────────────────────────────────
    // 발효 전 점무늬 (바다 구역)
    // ────────────────────────────────────────────────────────────────────
    //   2026-12-26 새벽에 주의보·경보 빗금 무늬를 없앴다가(단계 구분을 「진하기」로), 같은 날 낮 경보에만 한 방향 빗금을 되살렸다
    //   (ocean_warn_active1.js 「단계별 그림」의 사용자 원문 — 「진하기 42%에 빗금으로하자.」 · 「대각선 하나만」).
    var _patternCache = {};

    /**
     * 경보 구역 안에 까는 무늬(CanvasPattern) — 바탕 색 위에 대각선 빗금(/ 방향) 한 줄.
     * 예: _stripeFillPattern('rgba(30, 64, 175,0.42)', 'rgba(248, 113, 113, 0.55)') → 연한 남색 바탕 + 14px 간격의 밝은 빨강 빗금
     * 타일 14px · 선 두께 1.25px 는 2026-12-26 전 앱의 경보 빗금과 같다(그때는 새 화면에서 ✕ 격자였다 — 지금은 한 방향만).
     * 무늬는 화면 픽셀 단위라 지도를 확대·축소해도 간격이 같다. 같은 색·배율은 한 번만 만든다.
     * @param {string} baseRgba 바탕 색 @param {string} stripeRgba 빗금 색 @returns {CanvasPattern}
     * [연계] ← _coloredStyle(바다 경보) · ocean_warn_gale.js _style(육지 경보 — ns._stripeFillPattern) / 색 → ocean_warn_active1.js ALERT_COLORS[..].stripe
     */
    function _stripeFillPattern(baseRgba, stripeRgba) {
        var dpr = window.devicePixelRatio || 1, key = baseRgba + '|' + stripeRgba + '|' + dpr;
        if (_patternCache[key]) return _patternCache[key];
        var T = 14, c = document.createElement('canvas');
        c.width = c.height = Math.round(T * dpr);
        var x = c.getContext('2d');
        x.scale(dpr, dpr);   // 이후 좌표는 CSS px
        x.fillStyle = baseRgba;
        x.fillRect(0, 0, T, T);
        x.strokeStyle = stripeRgba;
        x.lineWidth = 1.25;
        x.lineCap = 'square';
        x.beginPath();
        x.moveTo(-3, 3); x.lineTo(3, -3);                  // 왼쪽 위 모서리(앞 타일에서 이어지는 선)
        x.moveTo(0, T); x.lineTo(T, 0);                    // 타일을 가로지르는 선
        x.moveTo(T - 3, T + 3); x.lineTo(T + 3, T - 3);    // 오른쪽 아래 모서리(다음 타일로 이어지는 선)
        x.stroke();
        return (_patternCache[key] = x.createPattern(c, 'repeat'));
    }
    ns._stripeFillPattern = _stripeFillPattern;   // 강풍 층(ocean_warn_gale.js)이 바다 구역과 같은 빗금을 쓴다

    /**
     * 발효 전인 바다 구역 안에 까는 점무늬(CanvasPattern). 바탕은 투명 — 면을 칠하지 않는다.
     * 예: _dotFillPattern('30, 64, 175') → 9px 간격으로 남색 점(반지름 1.35px · 진하기 0.95)이 찍힌 무늬
     * 무늬는 화면 픽셀 단위로 깔리므로 지도를 확대·축소해도 점 간격은 같다. 캔버스는 기기 배율(devicePixelRatio)만큼 크게 만들어
     * 고해상도 폰에서도 같은 CSS 픽셀 간격이 되게 한다(같은 색·배율은 한 번만 만든다).
     * @param {string} rgb 특보 종류 색 'r, g, b' @returns {CanvasPattern}
     * [연계] ← _coloredStyle / → ocean_warn_active1.js _const.UPCOMING(점 간격·크기·진하기)
     */
    function _dotFillPattern(rgb) {
        var dpr = window.devicePixelRatio || 1, U = ns._const.UPCOMING;
        var key = rgb + '|' + dpr;
        if (_patternCache[key]) return _patternCache[key];
        var c = document.createElement('canvas');
        c.width = c.height = Math.round(U.dotTile * dpr);
        var x = c.getContext('2d');
        x.scale(dpr, dpr);   // 이후 좌표는 CSS px
        x.fillStyle = 'rgba(' + rgb + ',' + U.dotAlpha + ')';
        x.beginPath();
        x.arc(U.dotTile / 2, U.dotTile / 2, U.dotRadius, 0, Math.PI * 2);
        x.fill();
        return (_patternCache[key] = x.createPattern(c, 'repeat'));
    }
    ns._dotFillPattern = _dotFillPattern;   // 홈 화면 위젯의 특보 배지(warn-widget/warn_widget_run.js)가 바다 구역과 같은 점무늬를 쓴다

    /**
     * 색칠된 OL Style 객체 생성.
     *
     * [디자인]
     *   - fill (사용자 확정 2026-12-26 — ocean_warn_active1.js 「단계별 그림」):
     *       · upcoming(발효 전): 칠하지 않는다 — 점무늬만(_dotFillPattern)
     *       · 주의보          : 종류별 RGB + 알파 0.34 (연하게)
     *       · 경보            : 종류별 RGB + 알파 0.42 + 붉은 대각선 빗금(_stripeFillPattern — 태풍은 짙은 빨강 빗금)
     *   - stroke:
     *       · upcoming : 종류 색 점선 [7,5] 2.3px
     *       · 주의보   : 종류 색 1.5px
     *       · 경보     : 한 단계 짙은 색(palette.dark) 2.6px
     *   - 메인(부모) feature 는 라벨 표시(기존과 동일하게 흰색 글씨 + 검은 외곽)
     *   - 자식 feature 는 라벨 미표시 (부모 색을 따라가는 것이므로 라벨 중복 방지)
     *
     * [선택 강조 모드 (isSelected=true)]
     *   stroke 색을 OFF 상태 메인 outline 과 동일한 노란색
     *   (rgba(255, 200, 80, 0.95)) + 굵기 2.5px + 실선 으로 변경.
     *   fill 색은 그대로 유지하여 종류·단계 정보는 보존하되, 사용자가 어느 zone
     *   을 선택했는지 즉시 식별 가능.
     *
     * @param {Object} info - state.activeMap[zoneName] 항목
     * @param {string} kind - 'main' | 'sub'
     * @param {ol.Feature} feature - 라벨 텍스트 추출용
     * @param {boolean} isSelected - true 면 선택 강조 (노란 테두리)
     * @returns {ol.style.Style}
     */
    // [S13-B 추가] _holedGeometry (GeoJSON) → ol.geom (EPSG:3857) lazy 변환·캐시
    //   build_warn_zones_holed.js 가 warn_zones.geojson 각 부모 feature 의
    //   properties._holedGeometry 에 "자식 영역을 도려낸" polygon (EPSG:4326 GeoJSON)
    //   을 미리 계산해 저장. 클라이언트는 첫 사용 시 ol.format.GeoJSON 으로 변환해
    //   feature 에 캐시. 두 번째 사용부터는 메모리에서 즉시 사용.
    //
    //   적용 대상: 메인(부모) feature 의 활성 fill 만. stroke·text 는 원본 geometry 그대로.
    //   결과: 자식 영역엔 부모 fill 안 칠해짐 → 자식 fill 과 겹쳐 색 짙어지는 현상 해소.
    var _geojsonFormat = null;
    function _getHoledOlGeom(feature) {
        if (!feature) return null;
        var cached = feature.get('_holedOlGeom');
        if (cached) return cached;
        var holed = feature.get('_holedGeometry');
        if (!holed) return null;
        try {
            if (!_geojsonFormat) _geojsonFormat = new ol.format.GeoJSON();
            var olGeom = _geojsonFormat.readGeometry(holed, {
                featureProjection: 'EPSG:3857',
                dataProjection: 'EPSG:4326'
            });
            feature.set('_holedOlGeom', olGeom);
            return olGeom;
        } catch (e) {
            // 변환 실패 시 원본 geometry 로 fallback (사용자 명세 6 위반 안 됨)
            return null;
        }
    }

    /** 이름표 글자 폭(px) — 세모를 이름 바로 오른쪽에 놓기 위해 잰다. 같은 이름은 한 번만 잰다. [연계] ← _coloredStyle */
    var _lwCache = {}, _lwCtx = null;
    /** 글꼴 문자열의 px 에 지도 글자 배율(설정 「글자 크기」)을 곱한다. 예: 「크게」 _mf('bold 12px x') → 'bold 15px x' [연계] js/shared/ui/map_font.js */
    function _mf(str) { return window.MapFont ? window.MapFont.font(str) : str; }
    // 글자 크기가 바뀌면 재 둔 이름표 폭은 틀린 값이 된다 — 비운다(다시 그리기는 ocean_warn_zone.js 가 층을 changed() 한다)
    window.addEventListener('fontsizechange', function () { _lwCache = {}; });
    function _labelWidth(name) {
        if (_lwCache[name]) return _lwCache[name];
        try {
            if (!_lwCtx) { _lwCtx = document.createElement('canvas').getContext('2d'); }
            _lwCtx.font = _mf('bold 11px "Pretendard", sans-serif');   // 이름표와 같은 크기로 재야 세모가 제자리에 선다
            // 두 줄 이름표(「서해중부\n북쪽바깥먼바다」 — core/zone_split.js mapLabel)는 긴 줄의 폭(2026-11-28)
            return (_lwCache[name] = String(name).split('\n').reduce(function (w, l) { return Math.max(w, _lwCtx.measureText(l).width); }, 0));
        } catch (e) { return String(name).split('\n').reduce(function (n, l) { return Math.max(n, l.length); }, 0) * 11; }   // 캔버스를 못 쓰는 환경 — 글자 수로 어림
    }

    /**
     * 그 특보구역에 달 세모 — 'up'(더 높은 단계로 오를 수 있음) · 'down'(더 낮은 특보가 다가옴) · ''(없음).
     * 첫 화면 특보 카드(forecast/alerts/render.js)와 같은 규칙이다: 다가오는 특보로 본 오르내림(zoneTrend)이 먼저이고,
     * 그것이 없으면 기상청이 글로 알린 「경보·태풍 변경 가능성」(zoneEscalations)이 있을 때 'up'.
     * 예: 풍랑주의보 발효 + 풍랑경보 발표 → 'up' / 풍랑경보 발효 + 풍랑주의보 발표 → 'down' / 주의보만 → ''
     * @param {string} zoneName 특보구역 이름 @param {object} info state.activeMap 의 그 구역(allCurrents·allUpcomings) @returns {'up'|'down'|''}
     * [연계] ← _coloredStyle(지도 이름표) · ocean_warn_active5.js(팝업 머리 뱃지) / → window.zoneTrend·zoneEscalations(forecast/alerts/escalation.js)
     */
    /** 카드가 쓰는 꼴({current, upcoming})로 바꾼다 — 발효 중인 것 가운데 풍랑·태풍 특보(높은 것 먼저)를 대표로 삼는다(강풍 등은 오르내림을 견주지 않는다). */
    ns._zoneCardState = function (info) {
        var rank = function (a) {
            var t = String((a && a.warnType) || ''), l = String((a && a.level) || '');
            return (t.indexOf('태풍') >= 0 ? 20 : t.indexOf('풍랑') >= 0 ? 10 : 0) + (l.indexOf('경보') >= 0 ? 2 : l.indexOf('주의') >= 0 ? 1 : 0);
        };
        var curs = ((info && info.allCurrents) || []).slice().sort(function (a, b) { return rank(b) - rank(a); });
        return { current: curs[0] || null, upcoming: (info && info.allUpcomings) || [] };
    };
    ns._zoneTrendOf = function (zoneName, info) {
        if (!info) return '';
        var st = ns._zoneCardState(info);
        var t = typeof window.zoneTrend === 'function' ? window.zoneTrend(st) : '';
        if (t === 'up' || t === 'down') return t;
        var esc = typeof window.zoneEscalations === 'function' ? window.zoneEscalations(zoneName, st) : [];
        return esc && esc.length ? 'up' : '';
    };

    function _coloredStyle(info, kind, feature, isSelected) {
        var palette = ns._const.ALERT_COLORS[info.paletteKey];
        if (!palette) return null;

        var rgb = palette.rgb;
        var fillAlpha = info.fillAlpha;
        var strokeAlpha = ns._const.STROKE_ALPHA;

        var stroke;
        if (isSelected) {
            // 선택 강조: ocean_warn_zone.js OFF 상태 메인 outline 색(노란) 사용
            // 굵기·실선으로 종류 색(남색/빨강) 위에서도 또렷이 식별
            stroke = new ol.style.Stroke({
                color: 'rgba(255, 200, 80, 0.95)',
                width: 2.5,
                lineDash: null
            });
        } else {
            // 단계별 테두리(2026-12-26): 발효 전 = 점선 · 주의보 = 종류 색 · 경보 = 짙은 색 굵게.
            //   자식(연안바다·평수구역)은 종전대로 가는 점선 [5,3] 1.6px — 색만 단계를 따른다.
            var U = ns._const.UPCOMING, up = info.stage === 'upcoming', warn = info.stage === '경보';
            stroke = new ol.style.Stroke({
                color: up ? 'rgba(' + rgb + ',' + U.strokeAlpha + ')' : (warn && palette.dark) ? 'rgb(' + palette.dark + ')' : 'rgba(' + rgb + ',' + strokeAlpha + ')',
                width: (kind !== 'main') ? 1.6 : up ? U.seaWidth : warn ? 2.6 : 1.5,
                lineDash: (kind !== 'main') ? [5, 3] : up ? U.seaDash : null
            });
        }
        // fill: 발효 전은 칠 없이 점무늬(CanvasPattern — OL Fill 은 글자·CanvasPattern 둘 다 받는다), 주의보는 연한 단색, 경보는 조금 진한 바탕 + 대각선 빗금.
        var baseRgba = 'rgba(' + rgb + ',' + fillAlpha + ')';
        var fillColorOrPattern = info.stage === 'upcoming' ? _dotFillPattern(rgb) : (info.stage === '경보' && palette.stripe) ? _stripeFillPattern(baseRgba, palette.stripe) : baseRgba;
        var fill = new ol.style.Fill({ color: fillColorOrPattern });

        // [S13-B] 메인(부모) feature 의 fill 만 _holedGeometry 적용 (있을 때),
        //   stroke·text 는 원본 geometry. 자식 영역에 부모 fill 이 안 칠해져
        //   자식 fill 과 겹쳐 색이 짙어지는 현상 해소.
        //   자식(sub) feature 는 holed 적용 대상 아님 (자식 자체가 차감 대상).
        var holedGeom = (kind === 'main') ? _getHoledOlGeom(feature) : null;

        var styles;
        if (holedGeom) {
            // fill 전용 Style (geometry = holed) + stroke·text 전용 Style (원본 geometry)
            var fillStyle = new ol.style.Style({
                fill: fill,
                geometry: holedGeom
            });
            var strokeStyle = new ol.style.Style({ stroke: stroke });
            styles = [fillStyle, strokeStyle];
        } else {
            // 자식 영역 없는 부모 또는 자식(sub) feature → 단일 Style 로 fill+stroke
            styles = [new ol.style.Style({ stroke: stroke, fill: fill })];
        }

        // 선택된 zone 은 같은 layer 안에서 최상단으로 그려지도록 zIndex 1000 부여.
        // [이유] 인접 zone 의 stroke 가 일부 구간에서 선택 테두리를 덮는 현상 방지.
        //        OL Style.zIndex 는 같은 layer 내 렌더 순서를 결정 (높을수록 위).
        if (isSelected) {
            for (var i = 0; i < styles.length; i++) styles[i].setZIndex(1000);
        }

        // 메인 feature 만 라벨 부여 (기존 _zoneStyle 의 라벨 위치/폰트 유지)
        // 라벨은 stroke 와 같은 (원본) geometry 에 부착 — 항상 마지막 Style 에 추가.
        if (kind === 'main' && feature) {
            // ocean_warn_zone.js 의 _normalizeZoneName 과 동일 규칙
            var name = ((feature.get('name') || '') + '')
                .replace(/\./g, '·')
                .replace(/\s+/g, '');
            var lbl = (window.ZoneSplit && window.ZoneSplit.mapLabel) ? window.ZoneSplit.mapLabel(name) : name, far = /먼바다/.test(name);
            var shown = lbl;   // 세모 자리 계산(_labelWidth)도 보이는 이름표 그대로 — 두 줄이면 긴 줄 폭(2026-11-28)
            styles[styles.length - 1].setText(new ol.style.Text({
                text: lbl,   // 이름표: 보이는 이름을 두 줄로(core/zone_split.js mapLabel — 사용자 2026-11-28)
                font: _mf((far ? 'bold 10px' : 'bold 11px') + ' "Pretendard", sans-serif'),   // 먼바다는 한 치수 작게(2026-11-28)
                fill: new ol.style.Fill({ color: '#ffffff' }),
                stroke: new ol.style.Stroke({ color: 'rgba(0,0,0,0.85)', width: 3 }),
                overflow: far && !!(window.OceanWarnZone && window.OceanWarnZone.farLabelFits && window.OceanWarnZone.farLabelFits(feature, lbl, 10)),   // 먼바다: 가장 넓은 곳에 들어가면 그린다(ocean_warn_zone.js farLabelFits)
                placement: 'point'
            }));
            // [새 메뉴 화면 — 2026-11-23] 구역 이름 오른쪽에 격상(빨강 ▲)·격하(초록 ▼) 세모 — 첫 화면 특보 카드의 세모와 같은 규칙.
            //   사용자 「구역명칭 오른쪽에 격상, 격하를 의미하는 화살표 … 그 해역은 격상, 격하 가능성이 있다는 사항을 나타내고자」.
            //   글자색을 한 이름표 안에서 나눌 수 없어, 이름 폭을 재서 그 오른쪽에 세모만 따로 그린다.
            var trend = document.body.classList.contains('om-mode') ? ns._zoneTrendOf(name, info) : '';
            if (trend) {
                var tri = new ol.style.Style({ text: new ol.style.Text({
                    text: trend === 'down' ? '▼' : '▲',
                    // 크기 — 사용자 2026-11-23 「세모가 너무 작은것 같은데 글씨크기의 3/4정도는 되어야」. 세모 글자는 제 글자 크기의 약 6할 높이로 그려져,
                    //   이름표(11px) 높이의 3/4(약 8px)이 되려면 14px 로 적는다.
                    font: _mf('bold 14px Arial, sans-serif'),
                    fill: new ol.style.Fill({ color: trend === 'down' ? '#10b981' : '#ff3b3b' }),
                    stroke: new ol.style.Stroke({ color: 'rgba(255,255,255,0.95)', width: 2.5 }),
                    offsetX: Math.round(_labelWidth(shown) / 2 + 10 * (window.MapFont ? window.MapFont.scale() : 1)),   // 세모도 커지므로 이름과의 간격도 같이
                    overflow: true,          // 세모는 작다 — 이름표가 보이는 한 같이 보이게(이름표가 가려질 만큼 좁은 구역에서는 세모만 남는다)
                    placement: 'point'
                }) });
                tri._omTrend = true;         // ocean_warn_zone.js _onlyStrokeAndText 가 이 표시를 보고 선·이름표 층에 함께 싣는다
                tri._omLabelW = _labelWidth(shown);   // 이름표 폭 — 이름표가 숨는 축척에서는 세모를 구역 안(이름표 자리)으로 옮긴다(ocean_warn_zone.js _placeTrend, 2026-11-28)
                if (isSelected) tri.setZIndex(1000);
                styles.push(tri);
            }
        }
        // 자식(sub) feature 의 라벨은 _styler 가 _subLabelOnlyStyle 로 분기해 처리.
        // 여기까지 'sub' kind 가 도달하지 않으므로 별도 분기 불필요.

        // 단일 Style 이면 그 객체, 두 개면 배열 반환 (OL 둘 다 지원)
        return styles.length === 1 ? styles[0] : styles;
    }

    /**
     * 메인 라벨만 그리고 fill/stroke 는 거의 투명하게 만드는 "비활성 zone" 용 스타일.
     *
     * [용도]
     *   토글 ON 상태에서, 활성 특보가 없는 부모 zone 도 노란 점선 그대로 두면
     *   색칠된 zone 과 시각적으로 충돌. 색칠된 영역만 부각시키기 위해
     *   비활성 zone 은 매우 옅은 회색으로 죽여서 색칠된 zone 을 돋보이게.
     *
     *   ※ 단, 자식 feature 는 minZoom 해제로 멀리서도 그려지면 너무 복잡해질 수
     *     있어 자식은 _styler 에서 null 반환 → 기존 청록 점선 그대로 (이는
     *     "active 모드에서 자식을 어떻게 보여줄까" 디자인 선택; 자식이 부모와
     *     동일 색을 따라가야 하는 경우만 _coloredStyle 로 칠하므로 OK).
     *
     * @param {string} kind - 'main' | 'sub'
     * @param {ol.Feature} feature
     * @returns {ol.style.Style}
     */
    function _dimmedOutlineStyle(kind, feature) {
        // [2026-12-11 사용자 「특보구역 선이 희미해서 눈에 잘 안들어오는데 눈에 잘 들어도록」 — 시안 「묶음 1」]
        //   옅은 회색 점선 → 진한 회색 실선. 해안도 바탕(밝은 회색·하늘색)과 색이 겹치지 않는다.
        var stroke = new ol.style.Stroke({
            color: 'rgba(51, 65, 85, 0.85)',
            width: 1.4
        });
        var fill = new ol.style.Fill({
            color: 'rgba(140, 140, 140, 0.03)'
        });
        var style = new ol.style.Style({ stroke: stroke, fill: fill });

        if (kind === 'main' && feature) {
            var name = ((feature.get('name') || '') + '')
                .replace(/\./g, '·')
                .replace(/\s+/g, '');
            var lbl2 = (window.ZoneSplit && window.ZoneSplit.mapLabel) ? window.ZoneSplit.mapLabel(name) : name;
            style.setText(new ol.style.Text({
                text: lbl2,   // 이름표: 보이는 이름을 두 줄로(core/zone_split.js mapLabel — 사용자 2026-11-28)
                // [2026-12-11 사용자 「특보구역명이 눈에 더 잘띄게」 — 시안 「묶음 1」] 옅은 회색 10 → 진한 남색 굵게 11 + 흰 테두리.
                font: _mf('bold 11px "Pretendard", sans-serif'),
                fill: new ol.style.Fill({ color: '#0b2545' }),
                stroke: new ol.style.Stroke({ color: 'rgba(255,255,255,0.95)', width: 3 }),
                overflow: /먼바다/.test(name) && !!(window.OceanWarnZone && window.OceanWarnZone.farLabelFits && window.OceanWarnZone.farLabelFits(feature, lbl2, 11)),   // 먼바다: 가장 넓은 곳에 들어가면 그린다(2026-11-28)
                placement: 'point'
            }));
        }
        // 자식(sub) feature 의 라벨은 _styler 가 _subLabelOnlyStyle 로 분기해 처리.
        // 여기까지 'sub' kind 가 도달하지 않으므로 별도 분기 불필요.
        return style;
    }

    /**
     * "자식 외곽선 + 라벨" 스타일 — 활성 모드에서 자식해역이 비활성일 때 사용.
     *
     * [정책 변경 이력]
     *   (a) 640afb7 (2026-04): 활성 모드에서 비활성 자식은 _EMPTY_STYLE 로 완전 숨김.
     *       이유: setSubMinZoomDisabled(true) 로 minZoom 해제되어 줌 6~8 에서도
     *       자식 청록 점선 + 라벨 다수 표출 → 시각 노이즈.
     *   (b) 5acafbe (2026-05): 라벨만 그리고 fill/stroke 는 미표출. 사용자 식별성 부분 회복.
     *   (c) 본 수정 (v7 머지 후): 라벨 + **얇은 회색 점선 외곽선** 추가.
     *       이유: 사용자 보고 — "특보구역 ON 시 자식 zone (연안바다/평수구역) 의
     *       테두리가 안 보임". 부모가 활성으로 색칠된 zone 에선 _holedGeometry
     *       로 자식 영역을 도려내 부모 fill 의 경계가 자연스러운 자식 테두리
     *       역할을 했지만, **부모가 비활성**인 zone 에선 그 경계조차 없어 자식
     *       구역이 보이지 않음. 부분 회귀 (일부 zone OK, 일부 NG) 가 이 차이에서
     *       기인.
     *
     * [선 사양]
     *   _dimmedOutlineStyle (메인 비활성) 과 동일 색조(rgba(140,140,140,0.55))
     *   + 점선 [5,4] + width 1.0 → 비활성 메인과 통일된 시각 무게.
     *   fill 은 미설정 (활성 색칠과 alpha 합성 부작용 회피).
     *
     * [텍스트/오프셋 규칙]
     *   ocean_warn_zone.js 의 _buildSubZoneTextStyle 공유 — SUBZONE_LABEL_MAP,
     *   _shortLabel, SUBZONE_LABEL_OFFSET 동일 적용. 색만 활성 색칠 위 가독성을
     *   위해 흰색 + 검은 stroke 3.5px 로 오버라이드.
     *
     * @param {ol.Feature} feature
     * @returns {ol.style.Style}
     */
    // [2026-12-11 연안바다·평수구역 이름 — 시안 「묶음 1」 + 사용자 「연안바다와 평수구역은 충분히 확대된 상태에서 명칭이 나오도록」]
    //   ① 모양: 흰 글자+검은 테두리 → 작은 회색 글자+흰 테두리. 특보구역명(진한 남색 굵게)보다 뒤로 물러나게.
    //   ② 멀리서는 이름을 안 그린다. 줌이 SUB_LABEL_MIN_ZOOM(8) 이상일 때만 그린다 — 사용자 2026-12-11 「확대 8단계가 좋겠어.」(경계선·색칠은 그대로 보인다).
    //   [연계] ocean_warn_zone.js buildSubZoneTextStyle(opts.font·fillColor·strokeColor·strokeWidth) · 지도는 window.getOceanMap()
    var SUB_LABEL_LOOK = { font: '500 9px "Pretendard", sans-serif', fillColor: '#475569', strokeColor: 'rgba(255,255,255,0.9)', strokeWidth: 2.5 };
    var SUB_LABEL_MIN_ZOOM = 8;

    /**
     * 연안바다·평수구역 이름을 지금 그려도 되나 — 지도가 충분히 확대됐을 때만 true.
     * 예: 줌 7.9 → false(이름 숨김) · 줌 8 → true. 지도를 못 찾으면 true(이름을 잃지 않게).
     * @returns {boolean}
     * [연계] _subLabelOnlyStyle · ns._styler(둘 다 이 파일) — 줌이 바뀌면 OL 이 스타일 함수를 다시 불러 저절로 반영된다.
     */
    function _subLabelShown() {
        var map = typeof window.getOceanMap === 'function' ? window.getOceanMap() : null;
        var z = map && map.getView() ? map.getView().getZoom() : null;
        return typeof z !== 'number' || z >= SUB_LABEL_MIN_ZOOM;
    }

    function _subLabelOnlyStyle(feature) {
        var style = new ol.style.Style({
            stroke: new ol.style.Stroke({
                color: 'rgba(140, 140, 140, 0.55)',
                width: 1.0,
                lineDash: [5, 4]
            })
        });
        if (feature && window.OceanWarnZone
            && window.OceanWarnZone.buildSubZoneTextStyle) {
            var subText = _subLabelShown() ? window.OceanWarnZone.buildSubZoneTextStyle(feature, SUB_LABEL_LOOK) : null;
            if (subText) style.setText(subText);
        }
        return style;
    }

    /**
     * 「시간 지남」 구역의 회색 칠 — 예비특보가 예고한 시간까지 발표도 취소도 없이 지난 해역(첫 화면 목록의 회색 카드와 같은 것).
     *   회색 반투명 + 회색 점선 테두리. 누른 구역은 다른 특보처럼 노란 테두리. 이름표는 특보 없는 구역과 같은 모양.
     * 사용자 2027-01-01: 「회색으로 나오는 경우 해양종합정보의 특보햔황을 눌렀을때 지도에 표출도 회색으로 반영해야하는거아니니?」 → 시안 확인 「반양하자」
     * 예: _lapsedStyle('sub', 경북남부앞바다중평수구역, false) → 회색 칠 + 점선 + 「평수구역」 이름표
     * @param {string} kind 'main'|'sub' @param {ol.Feature} feature @param {boolean} isSelected 팝업이 떠 있는 구역인가
     * @returns {ol.style.Style|ol.style.Style[]}
     * [연계] ← _styleAlways(withLapsed 일 때만 — 해양종합정보 지도) / 색은 index2.html .wal-lapsed-swatch(범례)와 같다
     */
    function _lapsedStyle(kind, feature, isSelected) {
        var fill = new ol.style.Fill({ color: 'rgba(100,116,139,0.50)' });
        var stroke = isSelected ? new ol.style.Stroke({ color: 'rgba(255, 200, 80, 0.95)', width: 2.5 }) : new ol.style.Stroke({ color: '#475569', width: 1.5, lineDash: [5, 4] });
        var holed = kind === 'main' ? _getHoledOlGeom(feature) : null;   // 큰 해역의 칠은 딸린 구역 자리를 비운다(딸린 구역은 제 상태대로 따로 칠한다)
        var styles = holed ? [new ol.style.Style({ fill: fill, geometry: holed }), new ol.style.Style({ stroke: stroke })] : [new ol.style.Style({ fill: fill, stroke: stroke })];
        var text = kind === 'main' ? _dimmedOutlineStyle(kind, feature).getText()
            : (_subLabelShown() && window.OceanWarnZone && window.OceanWarnZone.buildSubZoneTextStyle ? window.OceanWarnZone.buildSubZoneTextStyle(feature, SUB_LABEL_LOOK) : null);
        if (text) styles[styles.length - 1].setText(text);
        if (isSelected) styles.forEach(function (s) { s.setZIndex(1000); });
        return styles.length === 1 ? styles[0] : styles;
    }

    /**
     * OceanWarnZone 에 등록할 스타일러 본체.
     *
     * @param {ol.Feature} feature - 그려질 폴리곤 feature
     * @param {string} kind        - 'main' (44개 부모) | 'sub' (자식 49개)
     * @returns {ol.style.Style|ol.style.Style[]|null}
     *          truthy 반환 시 ocean_warn_zone.js 가 그 스타일 사용,
     *          null 반환 시 ocean_warn_zone.js 의 기본 outline 사용.
     * [켜짐 여부와 무관하게 계산] 색칠 모드(_state.active)를 보지 않는다 — PC 화면의 특보 전용 지도
     *          (js/pc-layout/pc_alert_map.js)가 쓴다. 해양종합정보 지도는 아래 _styler(켜졌을 때만)를 쓴다.
     * @param {boolean} [withLapsed] 참이면 특보가 없는 구역 가운데 「시간 지남」인 곳을 회색으로 칠한다(_styler 만 준다 — PC 특보 지도는 종전 그대로)
     */
    ns._styleAlways = function (feature, kind, withLapsed) {
        // [자식(sub) feature 정책 — main S9-D 자체 색칠 + 우리 자식 라벨 결합]
        //
        // 두 개의 머지된 정책을 함께 적용:
        //
        // (A) main S9-D — 자식 폴리곤 독립 색칠:
        //   자식에 active 한 dmdw 데이터가 있으면 자식 자체의 (wrnTp, wrnLvl) 로
        //   부모 팔레트 재활용해 색칠. 자식 fillLayer (zIndex=41) 가 부모(zIndex=40) 위라
        //   자식 색이 부모 색을 정확히 덮음.
        //
        // (B) 우리 라벨 정책 — 자식 라벨 항상 표출:
        //   일반 모드(_subZoneStyle) 와 활성 모드에서 자식해역 라벨이 동일한
        //   위치·텍스트로 보여야 UX 일관. 부모와 자식 라벨이 함께 보여 자식해역
        //   단위 식별 가능. 텍스트/오프셋은 ocean_warn_zone.js 의 buildSubZoneTextStyle 공유.
        //
        // 결합 동작:
        //   • 자식 자체 active dmdw → _coloredStyle(자체 색칠) + 자식 라벨
        //   • 자식 active 없음     → 라벨만 (_subLabelOnlyStyle), 부모 색이 영역 덮음
        //
        // [클릭 hit] 자식 active 면 자식 전용 팝업(S9-E), 아니면 부모 main polygon 으로 환원.
        if (kind === 'sub') {
            var subFullName = window.OceanWarnZone && typeof window.OceanWarnZone.getSubFullName === 'function'
                ? window.OceanWarnZone.getSubFullName(feature)
                : null;
            if (subFullName) {
                var subInfo = ns._buildChildInfoForStyle(subFullName);
                if (subInfo && subInfo.paletteKey) {
                    // 자식 자체 active → 색칠 + 라벨 결합. _coloredStyle 은 sub 일 때 라벨 미설정 →
                    // 공용 빌더로 만든 라벨을 명시적으로 setText.
                    // 자식 단위 선택 강조 — selectedSubName 과 일치하면 노란 stroke 적용.
                    var isSubSelected = !!ns._state.selectedSubName
                        && subFullName === ns._state.selectedSubName;
                    var coloredStyle = _coloredStyle(subInfo, kind, feature, isSubSelected);
                    if (coloredStyle) {
                        var subText = _subLabelShown() && window.OceanWarnZone && typeof window.OceanWarnZone.buildSubZoneTextStyle === 'function'
                            ? window.OceanWarnZone.buildSubZoneTextStyle(feature, SUB_LABEL_LOOK)
                            : null;
                        if (subText) coloredStyle.setText(subText);
                        return coloredStyle;
                    }
                }
            }
            // 특보는 없는데 예고시간이 지난 예비가 있던 구역 → 회색
            if (withLapsed && subFullName && typeof window.lapsedKid === 'function' && window.lapsedKid(subFullName)) return _lapsedStyle(kind, feature, subFullName === ns._state.selectedSubName);
            // 자식 active 없음 → 라벨만 (부모 색이 자식 영역 덮음).
            return _subLabelOnlyStyle(feature);
        }

        // 이하 메인(부모) feature 만 처리.
        var parentZone = window.OceanWarnZone.getMainZoneName(feature);
        var info = parentZone ? ns._state.activeMap[parentZone] : null;
        // 사용자가 클릭하여 정보박스가 떠 있는 zone 인지 — 선택 강조 표시 용도.
        // 부모 main 의 polygon 이 zone 영역 전체 외곽을 한 줄로 그리므로
        // 노란 테두리가 영역 전체에 깔끔히 적용됨.
        var isSelected = !!parentZone && parentZone === ns._state.selectedZone;

        // 활성 맵에 항목 있고 paletteKey 까지 있으면 색칠
        if (info && info.paletteKey) {
            return _coloredStyle(info, kind, feature, isSelected);
        }

        // 특보는 없는데 예고시간이 지난 예비가 있던 큰 해역 → 회색(이 해역의 특보 자료가 아예 없을 때만 — 첫 화면 목록과 같다)
        if (withLapsed && !info && parentZone && typeof window.lapsedZone === 'function' && window.lapsedZone(parentZone)) return _lapsedStyle(kind, feature, isSelected);

        // 활성 zone 아님 (해제됐거나 처음부터 색칠 가능 특보 없음)
        // 메인은 옅은 회색 점선 + 라벨 → 활성 zone 을 시각적으로 부각
        return _dimmedOutlineStyle(kind, feature);
    };

    /** 색칠 모드가 켜져 있을 때만 색칠 스타일을 준다(해양종합정보 지도용 — 동작은 종전과 같다). [연계] ← ocean_warn_zone.js / → _styleAlways */
    ns._styler = function (feature, kind) {
        // 토글 OFF 상태에선 절대 색칠 안 함 (안전망 — 보통 setActiveStyler(null) 로
        // 이미 해제되어 있지만 race condition 대비)
        if (!ns._state.active) return null;
        return ns._styleAlways(feature, kind, true);
    };
})();
