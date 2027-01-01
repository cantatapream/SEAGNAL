/**
 * ============================================================================
 * 파일명: js/ocean_warn_active1.js  (1/5 — 네임스페이스·상수·공유 상태)
 * 역할 : 해양종합정보 지도 위에 "현재 활성/다가오는 특보"를 색칠하고,
 *        부모 특보구역 클릭 시 정보 박스를 띄우는 모듈의 공통 기반.
 * [연계]
 *  - 사용하는 파일 : ocean_warn_zone.js(window.OceanWarnZone), data.js(seagnal:alerts-changed 이벤트·window.appState.alerts)
 *                    forecast/alerts/prelim_lapsed.js(lapsedPrelims·lapsedKids — 예고시간이 지난 예비특보만 있어도 켤 수 있게, _hasLapsed)
 *  - 서버 API      : 없음
 *  - 마크업        : index2.html 우측 컨트롤 "🚨" 토글 버튼(#ocean-warn-zone-toggle-btn 연동)
 *  - 나를 쓰는 곳  : window.OceanWarnActive 네임스페이스 — active2~5.js 가 확장, 공개 API(tryHandleClick 등)는 active5.js 부착
 * ============================================================================
 *
 * [전체 모듈 개요]
 *   ocean_warn_active1.js — 네임스페이스 / 색상 팔레트 / 공유 상태 (이 파일)
 *   ocean_warn_active2.js — 데이터 계산 (appState.alerts → 부모 zone 단위 활성 맵)
 *   ocean_warn_active3.js — 폴리곤 색상 스타일러
 *   ocean_warn_active4.js — 토글 버튼 + 활성/비활성 전환
 *   ocean_warn_active5.js — 클릭 정보박스 + 초기화/이벤트 listener
 *
 * [어디서 호출/사용되나]
 *   - index2.html : 우측 컨트롤 스택의 "🚨 ON/OFF" 토글 버튼이 이 모듈로 바인딩됨
 *   - js/ocean_warn_zone.js : window.OceanWarnZone API 를 통해 폴리곤 스타일을 위임받음
 *   - js/ocean_map.js       : handleMapClick 안에서 window.OceanWarnActive.tryHandleClick 호출
 *   - js/data.js            : window.dispatchEvent('seagnal:alerts-changed') 발화 →
 *                             이 모듈이 listen 하여 색칠/버튼 상태 자동 갱신
 *
 * [네임스페이스 패턴]
 *   ocean_bottom_sheet1~5.js 와 동일하게 IIFE 마다 window.OceanWarnActive 네임스페이스를
 *   확장. 외부 공개 API(tryHandleClick, isActive, refresh) 는 5.js 에서 최종 부착.
 *   내부 공유 상태는 _state, 상수는 _const 에 둠.
 * ============================================================================
 */

(function () {
    'use strict';

    // ── 네임스페이스 보장 ───────────────────────────────────────────────
    // window.OceanWarnActive 는 5개 파일이 점진적으로 메서드를 부착하는 객체.
    // 다른 파일이 먼저 로드돼도 안전하도록 || {} 로 보호.
    var ns = window.OceanWarnActive = window.OceanWarnActive || {};

    // ────────────────────────────────────────────────────────────────────
    // 색상 팔레트
    // ────────────────────────────────────────────────────────────────────
    //
    // [팔레트 결정 근거]
    //   - 베이스맵이 ON 시 "해안도(coast)" 로 전환되는데, 해안도 자체가 옅은 청회색
    //     배경이라 청록/파랑 계열은 가독성이 낮음.
    //   - (2026-12-26 전) 기상청 범례에서 강풍주의보=초록인데, 우리 앱은 강풍 정보를 표출하지
    //     않으므로 그 초록색을 가독성 좋은 풍랑(주의보/경보)에 부여했었다.
    //   - ★2026-12-26 사용자 확정 — 풍랑과 강풍의 색을 맞바꿨다: 풍랑(바다) = 남색 · 강풍(육지) = 초록.
    //     사용자 원문: 「지금 우리가 정한 풍랑색상과 육지의 강풍 색상을 상호 교환한 안을 만들어볼래 ?」(00:07 KST)
    //                 「확정 시안에 바다는 남색으로 반영안되었는데 ? 다시 확인해줘. 맞바꾼 색을 원한거야」(01:34 KST)
    //     (강풍 = 초록은 기상청 범례와도 같다.)
    //   - 태풍은 가장 강한 경보이므로 빨강.
    //   - 폭풍해일은 수집·표시 대상에서 제외되어 팔레트에서도 제거.
    //
    // [팔레트 키]
    //   _resolvePaletteKey(wrnTp) 가 알림의 wrnTp(특보 종류) 문자열을 보고
    //   아래 키 중 하나로 매핑. 매핑 안 되는 종류(강풍 등)는 null → 색칠 제외.
    // ────────────────────────────────────────────────────────────────────
    var ALERT_COLORS = {
        // 풍랑(주의보/경보) — 남색
        //   stripe = 경보에 얹는 대각선 빗금 색(아래 「단계별 그림」). 풍랑·강풍은 밝은 빨강(2026-12-26 전 경보 빗금과 같은 색).
        wave: { rgb: '30, 64, 175', dark: '23, 37, 84', stripe: 'rgba(248, 113, 113, 0.55)' },         // tailwind blue-800 · 경보 테두리 blue-950 · 빗금 red-400
        // 태풍(주의보/경보) — 빨강. 바탕이 빨강이라 밝은 빨강 빗금은 안 보인다 → 빗금만 짙은 빨강(경보 테두리와 같은 색)
        typhoon: { rgb: '220, 38, 38', dark: '127, 29, 29', stripe: 'rgba(127, 29, 29, 0.6)' },        // tailwind red-600 · 경보 테두리 red-900
        // 강풍(육지 바닷가 구역 — ocean_warn_gale.js) — 초록. 처음(2026-12-25)에는 「남색」이었고 2026-12-26 풍랑과 맞바꿨다
        gale: { rgb: '34, 197, 94', dark: '21, 128, 61', stripe: 'rgba(248, 113, 113, 0.55)' }         // tailwind green-500 · 경보 테두리 green-700 · 빗금 red-400
    };

    // ────────────────────────────────────────────────────────────────────
    // 단계별 그림 (3단계) — 사용자 확정 2026-12-26
    // ────────────────────────────────────────────────────────────────────
    //
    // [사용자 원문]
    //   「2.주의보와 경보는 진하기로 구분했으면 좋겠고」(00:46 KST)
    //   「폴리곤 색상은 입히지 않되, 뭔가 표시할 수 있는 방법이 없을까 ? 발 효전이라는 느낌을 말이야.」(00:19 KST)
    //   「강풍의 경우 발효 전인경우에 점을 반영하지말고 테두리만 점선으로 반영해보자. 풍랑의 경우에는 안에 점을 반영하고.」(00:58 KST)
    //   「해상에서 발효전 점이 좀 더 작은 점일 수 없니 ? 너무 점이 많은 것 같기도 하고.」 → 「1-마가 좋겠어.」(연한 점, 01:16 KST)
    //
    // [규칙]
    //   - 발효 전(upcoming) : 면을 칠하지 않는다. 테두리는 점선. 바다 구역은 안에 점무늬(_dotFillPattern, 3.js), 육지 구역은 점선만.
    //   - 주의보            : 연하게(0.34) + 종류 색 테두리
    //   - 경보              : 주의보보다 조금 진하게(0.42) + **붉은 대각선 빗금 한 방향**(_stripeFillPattern, 3.js) + 한 단계 짙은 색(ALERT_COLORS[..].dark)의 굵은 테두리
    //   2026-12-26 전에는 0.25 / 0.40 + 회색 빗금 / 0.55 + 빨간 빗금(새 화면은 ✕ 격자)이었다 — 그날 새벽 빗금을 없애고 경보를 0.82 단색으로 했다가,
    //   운영 화면을 본 사용자가 같은 날 낮에 다시 정했다:
    //   「경보 색상이 좀 진한것 같은데 좀 더 연하게 할 수 있니? … 그 대각선 빨간색 줄이라던가 기존에 넣었던 것처럼 … 시안을 다양하게 만들어봐. … 지금은 너무 진한 것 같아.」(11:30 KST)
    //   → 시안 21장 가운데 「진하기 42%에 빗금으로하자.」 · 「대각선 하나만」(11:43 KST — 시안 「나-3」). 주의보(0.34)·발효 전은 그대로.
    //   태풍 경보의 빗금 색은 사용자가 정하지 않았다 — 빨강 바탕에 밝은 빨강 빗금은 안 보여 짙은 빨강으로 했다(실제 화면에서 밝은 빨강·짙은 빨강·흰색을 견줌).
    // ────────────────────────────────────────────────────────────────────
    var STAGE_FILL_ALPHA = {
        upcoming: 0,      // 발효 전 — 칠하지 않는다(점선 테두리 · 바다는 점무늬)
        '주의보': 0.34,   // 연하게
        '경보':   0.42    // 주의보보다 조금 진하게 + 붉은 대각선 빗금(ALERT_COLORS[..].stripe)
    };

    // 발효 전 테두리(점선)와 바다 구역의 점무늬(간격 9px · 반지름 1.35px · 진하기 0.95)
    //   2026-12-27 사용자 「지도에서 점이 잘 눈에 안 띄는 것 같은데 점을 좀 더 진하게」 → 시안 「2안 진하고 조금 크게」.
    //   간격은 그대로라 점 개수는 늘지 않는다(그 전: 시안 「1-마」 — 반지름 0.95px · 진하기 0.42). 범례 점(index2.html .wal-swatch)도 함께 바꾼다.
    var UPCOMING = {
        strokeAlpha: 0.98,
        seaDash: [7, 5], seaWidth: 2.3,       // 바다 구역
        landDash: [4, 3], landWidth: 1.7,     // 육지 구역(ocean_warn_gale.js)
        dotTile: 9, dotRadius: 1.35, dotAlpha: 0.95
    };

    // 모든 단계 공통 stroke 진하기 (윤곽선 alpha)
    // — 0.95 로 고정해 어떤 단계든 윤곽선이 또렷하게 보이도록.
    var STROKE_ALPHA = 0.95;

    // ────────────────────────────────────────────────────────────────────
    // 공유 상태
    // ────────────────────────────────────────────────────────────────────
    //
    // active        : 토글 ON/OFF 상태 (true 면 색칠 모드)
    // savedBasemap  : ON 진입 직전 베이스맵 종류 ('rltm'/'enc'/'coast').
    //                 OFF 시 이 값으로 복귀.
    // activeMap     : 부모 zoneName 을 키로 하는 활성 특보 맵.
    //                 _buildActiveMap (2.js) 가 채우고, _styler (3.js) 가 조회.
    //                 형식 예시:
    //                   {
    //                     "울산앞바다": {
    //                       paletteKey: 'wave',          // 색상 키
    //                       stage: '경보',                // 단계 ('upcoming'/'주의보'/'경보')
    //                       fillAlpha: 0.75,              // STAGE_FILL_ALPHA[stage]
    //                       currents: [<alertItem>...],   // 현재 발효 중 (color 가능 한정)
    //                       upcomings: [<alertItem>...],  // 다가오는 발표 (color 가능 한정)
    //                       allCurrents: [<alertItem>...],  // 박스 표출용 (강풍 등 모두 포함)
    //                       allUpcomings: [<alertItem>...]
    //                     },
    //                     ...
    //                   }
    // subToParent   : 자식해역 fullName → 부모 zoneName 역색인. 한 번만 빌드.
    // box           : 현재 표출 중인 정보 박스 DOM (없으면 null).
    // boxOutsideHandler : document 에 capture 단계로 등록한 외부 클릭 닫기 핸들러.
    //                     중복 등록 방지를 위해 참조 보관.
    // ────────────────────────────────────────────────────────────────────
    var state = {
        active: false,
        savedBasemap: null,
        activeMap: {},
        subToParent: null,
        box: null,
        boxOutsideHandler: null,
        // 박스 외부 클릭으로 박스가 막 닫힌 시각 (Date.now()).
        // tryHandleClick (5.js) 이 일정 윈도우(예: 400ms) 안의 클릭은 "닫기 의도"로 간주
        // 새 박스/바텀시트 호출을 차단 → 그 다음 클릭부터 정상 동작.
        boxJustClosedAt: 0,
        // 현재 정보박스가 표출 중인 부모 zone 이름 (선택 강조 표시용).
        // _showBox 가 set, _hideBox 가 null 로 reset.
        // _styler (3.js) 가 이 값과 일치하는 feature 의 테두리 색을 노란색으로
        // 강조하여 사용자가 어느 zone 을 선택했는지 시각적으로 식별 가능.
        selectedZone: null,
        // 현재 정보박스가 표출 중인 자식(sub) fullName (자식 단위 선택 강조용).
        // _showChildBox 가 set, _hideBox 가 null 로 reset. selectedZone 과는
        // 상호배타적으로 관리됨 — 자식 클릭 시 selectedZone=null, 부모 클릭 시
        // selectedSubName=null. _styler (3.js) 가 이 값과 일치하는 자식 feature
        // 테두리만 노란색 강조해 자식 단위 선택을 명확히 표시.
        selectedSubName: null
    };

    // 외부 파일에서 접근할 수 있도록 네임스페이스에 장착
    ns._const = {
        ALERT_COLORS: ALERT_COLORS,
        STAGE_FILL_ALPHA: STAGE_FILL_ALPHA,
        UPCOMING: UPCOMING,
        STROKE_ALPHA: STROKE_ALPHA
    };
    ns._state = state;

    // ────────────────────────────────────────────────────────────────────
    // 공통 헬퍼 — 모든 파일에서 사용
    // ────────────────────────────────────────────────────────────────────

    /**
     * appState.alerts 안전 접근
     *
     * data.js 의 fetchAllData 가 끝나기 전(스플래시 단계) 에는 appState.alerts 가
     * undefined/비배열일 수 있으므로 항상 배열을 보장해 반환.
     *
     * [연계] data.js → flattenAlertsData() 가 채움
     */
    ns._getAlerts = function () {
        if (typeof appState === 'undefined' || !appState) return [];
        return Array.isArray(appState.alerts) ? appState.alerts : [];
    };

    /**
     * 색칠 가능한 활성 특보 zone 이 1개 이상 있는지 빠르게 조회.
     * 토글 버튼의 3-state 표시(특보 없음 / ON / OFF) 결정용.
     *
     * [연계] 4.js _renderButton 에서 호출
     */
    ns._hasAnyColorableActive = function () {
        var keys = Object.keys(state.activeMap);
        for (var i = 0; i < keys.length; i++) {
            var info = state.activeMap[keys[i]];
            if (info && info.paletteKey) return true;
        }
        // 예고시간이 지난 예비특보(회색)만 있어도 켤 수 있다 — 첫 화면 목록이 회색 카드만 있어도 보이는 것과 같게(사용자 2027-01-01 시안 확인)
        if (ns._hasLapsed()) return true;
        // 강풍특보(육지 바닷가 구역)만 있어도 색칠 모드를 켤 수 있다 — 2026-12-25 강풍 추가(ocean_warn_gale.js)
        if (window.OceanWarnGale && window.OceanWarnGale.hasAny()) return true;
        return false;
    };

    /**
     * 지금 「시간 지남」(예고시간이 발표 없이 지난 예비특보)인 해역이 하나라도 있나 — 큰 해역이든 연안바다·평수구역이든.
     * 예: 경북남부앞바다 평수구역만 시간 지남 → true
     * @returns {boolean}
     * [연계] ← _hasAnyColorableActive · 4.js _renderLegend / → forecast/alerts/prelim_lapsed.js lapsedPrelims·lapsedKids
     */
    ns._hasLapsed = function () {
        var a = typeof window.lapsedPrelims === 'function' ? window.lapsedPrelims() : [], b = typeof window.lapsedKids === 'function' ? window.lapsedKids() : [];
        return a.length + b.length > 0;
    };

    /**
     * 디버그 로그 — 콘솔에 prefix 통일해서 출력. 운영 환경에서도 가벼워서 그대로 둠.
     */
    ns._log = function () {
        try {
            var args = ['[OceanWarnActive]'].concat(Array.prototype.slice.call(arguments));
            console.log.apply(console, args);
        } catch (e) { /* noop */ }
    };
})();
