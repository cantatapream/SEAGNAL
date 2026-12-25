/**
 * ============================================================================
 * 파일명: client/js/marine-life/risk-forecast/risk_format.js
 * 역할  : 서버가 계산한 점수·배수를 글자와 표시색으로 바꾼다. 점수 판정은 하지 않는다.
 *         몇 글자 넘친 글 줄의 자간 줄이기(fitLines, 2026-10-18)도 여기 둔다 — 기준 상세·시트가 같은 규칙을 쓰게.
 * [연계]
 *  - 사용하는 파일 : 같은 폴더 위험예측 모듈 / OpenLayers(지도 모듈)
 *  - 서버 API      : /api/risk-forecast/* (routes/risk_forecast.js)
 *  - 마크업        : index2.html #risk-forecast-sheet / #risk-forecast-legend
 *  - 나를 쓰는 곳  : risk_forecast.js 또는 index2.html / risk_forecast_preview.html
 * [로드 순서] ocean_map.js 다음 · risk_api.js 이전
 * ============================================================================
 */
(function (w) {
    'use strict';
    var RGB = [[47,179,107],[242,194,48],[251,146,60],[224,50,44]];
    // fitLines 가 차례로 시험하는 자간(사용자 2026-10-18 「자간을 조금 줄여서 한줄에」 — 작은 값부터, -0.05em 아래로는 줄이지 않는다)
    var FIT_STEPS = ['-0.02em', '-0.035em', '-0.05em'];
    /**
     * 상대 배수를 배 또는 증감률 문장으로 표시한다.
     * 예: fmt(1.54) → +54%
     * @param {number} rr - 서버 상대 배수
     * @returns {string} 배수 문구
     * [연계] RiskSheet → 화면 문장
     */
    function fmt(rr) {
        if (!Number.isFinite(rr)) return '자료 없음';
        if (rr >= 2) return '약 ' + (rr >= 10 ? Math.round(rr) : Math.round(rr * 10) / 10) + '배';
        var p = Math.round((rr - 1) * 100);
        return (p > 0 ? '+' : p < 0 ? '−' : '±') + Math.abs(p) + '%';
    }
    /**
     * 상대 배수의 방향을 빼고 변화량을 표시한다.
     * 예: amt(.58) → 42%
     * @param {number} rr - 서버 상대 배수
     * @returns {string} 방향 없는 변화량
     * [연계] RiskSheet → 비교 문장
     */
    function amt(rr) { return rr >= 2 ? fmt(rr) : Math.round(Math.abs(rr - 1) * 100) + '%'; }
    /**
     * 배수에 해당하는 문장 강조색 클래스를 선택한다.
     * 예: tone(4) → o
     * @param {number} rr - 서버 상대 배수
     * @returns {string} g·y·o·r
     * [연계] RiskSheet → CSS 강조색
     */
    function tone(rr) { return rr < 1.5 ? 'g' : rr < 4 ? 'y' : rr < 8 ? 'o' : 'r'; }
    /**
     * 서버 점수를 확정된 색 기준 사이에서 보간한다.
     * 예: col(2) → 주황 RGB
     * @param {number|null} s - 서버 점수, 점수 재계산 없음
     * @returns {string} RGB 표시색
     * [연계] RiskMapLayer·RiskSheet → 색
     */
    function col(s) {
        if (!Number.isFinite(s)) return 'rgb(120,130,145)';
        s = Math.max(0, Math.min(3, s));
        var stops = [0, Math.log2(1.5), 2, 3];
        for (var i = 1; i < stops.length; i++) if (s <= stops[i]) {
            var t = (s - stops[i-1]) / (stops[i] - stops[i-1]);
            return 'rgb(' + RGB[i-1].map(function (v, j) { return Math.round(v + (RGB[i][j] - v) * t); }).join(',') + ')';
        }
    }
    /**
     * sRGB를 WCAG 상대 휘도로 바꾼다.
     * 예: luminance([255,255,255]) → 1
     * @param {number[]} rgb - 0~255 R·G·B
     * @returns {number} 상대 휘도
     * [연계] ink·서식 시험 → 명암비
     */
    function luminance(rgb) {
        var c = rgb.map(function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
        return 0.2126*c[0] + 0.7152*c[1] + 0.0722*c[2];
    }
    /**
     * 배경과 명암비 4.5 이상인 숫자 글자색을 선택한다.
     * 예: ink(col(2)) → 어두운 글자색
     * @param {string} bg - rgb(r,g,b) 배경
     * @returns {string} 흰색·짙은색·검정색
     * [연계] RiskSheet → 위험지수 상자
     */
    function ink(bg) {
        var l = luminance((bg.match(/[\d.]+/g) || [0,0,0]).slice(0,3).map(Number));
        var white=1.05/(l+0.05),dark=(l+0.05)/(luminance([16,21,31])+0.05);
        return Math.max(white,dark)<4.5?'#000000':white>dark?'#ffffff':'#10151f';
    }
    /**
     * API 문자열을 HTML 본문과 속성에 안전하게 넣는다.
     * 예: escape('<b>') → &lt;b&gt;
     * @param {unknown} v - API 문자열 또는 숫자
     * @returns {string} 이스케이프 문자열
     * [연계] RiskSheet → HTML 템플릿
     */
    function escape(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
    /**
     * 행사 출처의 HTTP·HTTPS 링크만 허용한다.
     * 예: safeURL('javascript:x') → 빈 문자열
     * @param {unknown} v - 출처 URL
     * @returns {string} 허용 URL 또는 빈 문자열
     * [연계] RiskSheet → 행사 링크
     */
    function safeURL(v) {
        try { var u = new URL(String(v)); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch (_) { return ''; }
    }
    /**
     * 좌표를 정수 초 DMS로 표시하며 초 올림을 처리한다.
     * 예: dms(35.5,true) → 35°30′00″N
     * @param {number} v - 위경도; lat가 true이면 위도
     * @returns {string} DMS 좌표
     * [연계] RiskSheet → 지점 위치
     */
    function dms(v, lat) {
        if (!Number.isFinite(v)) return '좌표 없음';
        var secs = Math.round(Math.abs(v) * 3600), d = Math.floor(secs / 3600), m = Math.floor(secs % 3600 / 60), s = secs % 60;
        return d + '°' + String(m).padStart(2,'0') + '′' + String(s).padStart(2,'0') + '″' + (lat ? (v < 0 ? 'S' : 'N') : (v < 0 ? 'W' : 'E'));
    }
    /**
     * 서버 ISO 시각을 한국 시간의 날짜·요일·시각으로 표시한다.
     * 예: time('2026-10-09T15:00:00Z') → 10월10일 00:00
     * @param {string} v - ISO 시각
     * @returns {string} KST 시각 문구
     * [연계] RiskSlider → 말풍선
     */
    function time(v) {
        var d = new Date(v), k = new Date(d.getTime() + 9*3600000);
        if (!Number.isFinite(k.getTime())) return '';
        return "'" + String(k.getUTCFullYear()).slice(-2) + '. ' + (k.getUTCMonth()+1) + '. ' + k.getUTCDate() + '.(' + ['일','월','화','수','목','금','토'][k.getUTCDay()] + ') ' + String(k.getUTCHours()).padStart(2,'0') + ':' + String(k.getUTCMinutes()).padStart(2,'0');
    }
    /**
     * 시트 시각 조작 위의 고정 표시를 「'26.10.14(수) 15:00」 꼴로 만든다.
     * 예: stamp('2026-10-14T15:00:00+09:00') → '26.10.14(수) 15:00
     * @param {string} v - ISO 시각(시트 selected.at)
     * @returns {string} KST 날짜·요일·시각, 잘못된 시각은 빈 문자열
     * [연계] RiskSlider → 슬라이더 위 고정 표시 / time()과 달리 점 뒤 공백·월일 앞자리 0 없이 쓰지 않는다
     */
    function stamp(v) {
        var k = new Date(new Date(v).getTime() + 9*3600000), pad = function (n) { return String(n).padStart(2,'0'); };
        if (!Number.isFinite(k.getTime())) return '';
        return "'" + pad(k.getUTCFullYear() % 100) + '.' + pad(k.getUTCMonth()+1) + '.' + pad(k.getUTCDate()) + '(' + ['일','월','화','수','목','금','토'][k.getUTCDay()] + ') ' + pad(k.getUTCHours()) + ':' + pad(k.getUTCMinutes());
    }
    /**
     * 방위각을 가장 가까운 16방위 한국어로 표시한다.
     * 예: direction(45) → 북동
     * @param {number} deg - 방위각(도)
     * @returns {string} 16방위 명칭
     * [연계] RiskSheet → 해구 부제목
     */
    function direction(deg) { return ['북','북북동','북동','동북동','동','동남동','남동','남남동','남','남남서','남서','서남서','서','서북서','북서','북북서'][Math.round(((deg%360)+360)%360 / 22.5) % 16]; }
    /**
     * 관할 문구를 「<해양경찰서> <파출소> 관할」로 만든다(사용자 요청 2026-10-15).
     * 예: stationLabel('한림파출소','제주해양경찰서') → 제주해양경찰서 한림파출소 관할
     *     stationLabel('광안리',null) → 광안리파출소 관할 (경찰서를 모르면 파출소 이름만)
     * @param {string|null} police - 파출소·출장소 이름(위험구역 자료처럼 「파출소」가 빠진 이름도 받는다)
     * @param {string|null} office - 소속 해양경찰서(서버 office 필드, 모르면 null)
     * @returns {string} 관할 문구, 파출소가 없으면 빈 문자열
     * [연계] RiskSheet → 해상·연안 시트 부제와 위험구역 아코디언 / 서버 marine_fusion.analyze·risk_store.coastDetail 의 office
     */
    function stationLabel(police, office) {
        if (!police) return '';
        var name = /(파출소|출장소)$/.test(police) ? police : police + '파출소';
        return (office ? office + ' ' : '') + name + ' 관할';
    }
    // 연안 단계 말 4개의 색(2026-10-16 T7 — 연안 시트 시각 막대 칸·범례). 단계 경계(지수 20·67·100 = 점수 log2(1.5)·2·3)가 col()의 색 기준점과
    // 같으므로 각 단계는 그 단계가 시작하는 기준점의 색이다: 평소 수준 초록 · 다소 높음 노랑 · 높음 주황 · 매우 높음 빨강. 키 순서 = 범례 순서.
    var BAND_COLORS = {};
    ['평소 수준','다소 높음','높음','매우 높음'].forEach(function (band, i) { BAND_COLORS[band] = '#' + RGB[i].map(function (v) { return (v < 16 ? '0' : '') + v.toString(16); }).join(''); });
    /**
     * 연안 점수를 0~100 위험지수로, 위험지수를 단계 말로 바꾼다 — 서버 risk_points.scoreToIndex·scoreBand 와 **같은 식·같은 경계**(한 곳에만 둔다).
     * 왜: 지도 연안 프레임은 점수만 보내 화면이 단계를 정해야 하는데, 경계를 여러 곳에 적으면 서버(슬라이더 칸·단계 글자)와 어긋난다.
     *     test_risk_format 이 서버 함수와 0~3점 전 구간을 대조한다.
     * 예: scoreIndex(0.57) → 19 · bandOf(19) → '평소 수준' · bandOf(20) → '다소 높음' · bandOf(67) → '높음' · bandOf(100) → '매우 높음'
     * @param {number} s - 서버 점수 @returns {number} 0~100 정수 [연계] ← bandColor / 서버 local_server/services/risk_points.js
     */
    function scoreIndex(s) { return Math.round(Math.min(3, Math.max(0, Number(s) || 0)) / 3 * 100); }
    /** @param {number} index - 0~100 위험지수 @returns {string} 단계 말(평소 수준·다소 높음·높음·매우 높음) [연계] ← bandColor — 경계는 서버 scoreBand 와 같다 */
    function bandOf(index) { return index < 20 ? '평소 수준' : index < 67 ? '다소 높음' : index < 100 ? '높음' : '매우 높음'; }
    /**
     * 연안 위험지수 상자·지도 연안 면·관광지 점 테두리의 색 = 단계 4색(BAND_COLORS, 사용자 2026-10-16 (가) — 종전 col() 연속 색은 지수 19 가 거의 노랑이라
     * 같은 19 인데 상자는 노랑·슬라이더 칸·단계 글자는 초록(평소 수준)으로 어긋났다).
     * 예: bandColor('다소 높음') → 'rgb(242,194,48)' · bandColor(0.57)(지수 19) → 'rgb(47,179,107)' · bandColor(null) → 회색
     * @param {string|number|null} v - 서버 단계 말(있으면 그대로) 또는 점수(지도 프레임 — scoreIndex·bandOf 로 단계를 정함)
     * @returns {string} rgb(r,g,b) — col() 과 같은 꼴이라 rgba 변환·ink 에 그대로 쓴다
     * [연계] ← RiskSheet.summary(상자)·RiskMapLayer colorStyle·drawCoast(지도) / 0~100 막대(.rf-ramp)는 위치 표시라 연속 색 그대로
     */
    function bandColor(v) {
        var band = typeof v === 'string' && Object.prototype.hasOwnProperty.call(BAND_COLORS, v) ? v : typeof v === 'number' && Number.isFinite(v) ? bandOf(scoreIndex(v)) : null;
        if (!band) return 'rgb(120,130,145)';
        var i = Object.keys(BAND_COLORS).indexOf(band);
        return 'rgb(' + RGB[i].join(',') + ')';
    }
    /**
     * 몇 글자 넘쳐 한 줄이 더 생긴 문단·글머리 줄만 자간을 조금 줄여 한 줄 덜 쓰게 한다(전체 일괄로 줄이지 않는다).
     * -0.02em → -0.035em → -0.05em 순으로 시험해 줄 수가 줄어드는 첫 값(가장 작게 줄인 값)만 남기고, 셋 다 안 되면 자간을 원래대로 둔다.
     * 왜: 사용자 2026-10-18 「텍스트 한 두개 때문에 다음줄로 넘어가는 경우에는 자간을 조금 줄여서 한줄에 표시」. -0.05em 으로도 안 줄면
     *     넘친 글자가 많다는 뜻이라 손대지 않는다(글자가 빽빽해지는 것을 막는다). 줄 수 = 높이 ÷ line-height(반올림).
     * 예: 380px 기준 상세에서 「…표시합니다.」의 「다.」만 다음 줄 → -0.02em 으로 한 줄 / 반 줄 넘게 넘친 문장 → 그대로
     * @param {Element[]|NodeList} els - 화면에 붙은(display 된) 글 블록(p·li). 다시 부르면 자간을 지우고 처음부터 잰다(창 폭이 바뀐 때).
     * @returns {void}
     * [연계] ← RiskBasis.open(기준 상세 문단·글머리 줄) / 시트 글 줄도 같은 규칙이면 이것을 쓴다.
     */
    function fitLines(els) {
        Array.prototype.forEach.call(els || [], function (el) {
            try {
                el.style.letterSpacing = '';
                var lh = parseFloat(getComputedStyle(el).lineHeight), lines = function () { return Math.round((el.offsetHeight || el.getBoundingClientRect().height) / lh); }, base;   // offsetHeight — 창이 커지며 열리는 동안(screen_transitions.js)에도 제 높이로 잰다
                if (!(lh > 0) || (base = lines()) < 2) return;
                for (var i = 0; i < FIT_STEPS.length; i++) { el.style.letterSpacing = FIT_STEPS[i]; if (lines() < base) return; }
                el.style.letterSpacing = '';
            } catch (e) { el.style.letterSpacing = ''; }
        });
    }
    w.RiskFormat = {fmt:fmt, amt:amt, tone:tone, col:col, ink:ink, escape:escape, safeURL:safeURL, dms:dms, time:time, stamp:stamp, direction:direction, luminance:luminance, stationLabel:stationLabel, BAND_COLORS:BAND_COLORS, scoreIndex:scoreIndex, bandOf:bandOf, bandColor:bandColor, fitLines:fitLines, FIT_STEPS:FIT_STEPS};
})(window);
