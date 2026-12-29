/**
 * ============================================================================
 * 파일명: js/shared/ui/map_font.js
 * 역할: 설정의 「글자 크기」(작게·보통·크게)를 **지도 위에 직접 그리는 글자**에도 적용하기 위한 배율 하나를 들고 있다.
 *       지도 글자는 'bold 12px' 처럼 숫자가 박혀 있어 화면 글자(rem)처럼 저절로 커지지 않는다 — 그 숫자에 이 배율을 곱해 쓴다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 배율을 정하는 곳 : core/app_init.js FontSizeManager.apply() → MapFont.set(최종 글자 ÷ 「작게」 글자)
 *  - 나를 쓰는 곳     : ocean-map/ 의 지도 글자·말풍선·묶음 간격
 *                       (layers/tide_points_layer.js · layers/fav_weather.js · cctv/ocean_cctv.js · observation/ocean_buoy.js · map/ocean_map.js ·
 *                        map/ocean_overlay_labels.js · map/ocean_overlay.js · warnings/ocean_warn_zone.js · ocean_warn_active3.js ·
 *                        ocean_warn_vsby.js · typhoon/ocean_typhoon.js)
 *  - 마크업·CSS       : <html style="--map-font-scale: 1.125"> — 지도 위 팝업 CSS 가 calc(11px * var(--map-font-scale, 1)) 로 쓴다
 *  - 서버 API         : 없음
 * [로드 순서] 지도 스크립트(ocean-map/…)보다 먼저. core/app_init.js 는 더 뒤에 있어도 된다(그 전에는 배율 1).
 * ============================================================================
 *
 * [사용자 확정 2026-12-11]
 *   「이것 선택에 따라 각 요소들의 텍스트가 커져야 하는데 지도 위에서는 커지지 않는 것 같아. 커지지 않는 요소를 모두 파악하고, 그 설정에 따라 커지도록.」
 *   기준은 「2안이 좋겠어.」 — 지금 지도 글자 크기가 「작게」이고, 「보통」·「크게」는 화면 글자와 같은 비율로 커진다
 *   (화면 폭 431 이상: 보통 1.125배 · 크게 1.25배. 좁은 화면은 기준 글자가 작아 비율이 조금 더 크다).
 *   범위는 「해양종합정보 먼저」.
 */
(function () {
    'use strict';

    var _scale = 1;

    window.MapFont = {
        /**
         * 지금 배율. 예: 「작게」 → 1 · 「보통」 → 1.125 · 「크게」 → 1.25 (화면 폭 431 이상일 때)
         * @returns {number}
         */
        scale: function () { return _scale; },

        /**
         * 화면점 숫자에 배율을 곱한다(소수 한 자리). 예: 「크게」에서 MapFont.px(24) → 30
         * @param {number} n @returns {number}
         * [연계] 말풍선 높이·묶음 간격·글자 위치처럼 글자와 같이 커져야 하는 길이에 쓴다.
         */
        px: function (n) { return Math.round(n * _scale * 10) / 10; },

        /**
         * 글꼴 문자열 속 px 숫자에 배율을 곱한다. 예: 「크게」에서 MapFont.font('bold 12px "Pretendard"') → 'bold 15px "Pretendard"'
         * @param {string} str @returns {string}
         * [연계] ol.style.Text 의 font · canvas ctx.font 에 넣는 문자열.
         */
        font: function (str) {
            if (_scale === 1) return str;
            return String(str).replace(/(\d+(?:\.\d+)?)px/g, function (m, n) { return (Math.round(n * _scale * 10) / 10) + 'px'; });
        },

        /**
         * 배율을 바꾼다. 달라졌으면 CSS 변수를 고치고 'fontsizechange' 신호를 낸다 — 지도 모듈이 받아 다시 그린다.
         * 예: MapFont.set(1.25) → <html style="--map-font-scale:1.25"> + window 'fontsizechange'
         * @param {number} s - 0.5~3 밖이거나 숫자가 아니면 1
         * [연계] ← core/app_init.js FontSizeManager.apply (시작할 때·설정 저장·설정 취소)
         */
        set: function (s) {
            s = (typeof s === 'number' && s >= 0.5 && s <= 3) ? s : 1;
            try { document.documentElement.style.setProperty('--map-font-scale', String(s)); } catch (e) { /* 문서가 없으면 숫자만 바꾼다 */ }
            if (s === _scale) return;
            _scale = s;
            try { window.dispatchEvent(new CustomEvent('fontsizechange', { detail: { scale: s } })); } catch (e2) { /* 옛 브라우저 — 다음에 그릴 때 반영된다 */ }
        }
    };
})();
