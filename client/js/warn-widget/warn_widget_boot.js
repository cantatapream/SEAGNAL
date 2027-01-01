/**
 * ============================================================================
 * 파일명: client/js/warn-widget/warn_widget_boot.js
 * 역할  : 홈 화면 특보 위젯의 지도 화면을 여는 준비. 주소에 적힌 값(그림 크기·고정한 위치)을 읽고,
 *         화면 없이 그림만 뽑을 때도 지도가 그려지게 한다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : 없음
 *  - 서버 API      : 없음
 *  - 마크업        : client/warn_widget.html
 *  - 나를 쓰는 곳  : warn_widget_map.js · warn_widget_run.js (window.WarnWidget)
 * [로드 순서] 가장 먼저(ol.js 이전) — 순서 변경 금지
 * ============================================================================
 */
(function () {
    'use strict';
    var q = new URLSearchParams(location.search), W = window.WarnWidget = {};

    /** 그림 크기(화면 점). 있으면 「그림 뽑기」, 없으면 「지도 창」. 예: ?w=360&h=380&px=2.5 */
    W.picture = q.get('w') ? { w: +q.get('w'), h: +q.get('h'), px: +q.get('px') || 2 } : null;
    /** 고정한 화면. 예: ?view=126.5,33.4,300000,320000 (경도, 위도, 담을 폭·높이 m). 없으면 관심해역, 그것도 없으면 전국 */
    var v = (q.get('view') || '').split(',').map(Number);
    W.view = v.length === 4 && v.every(isFinite) ? v : null;
    /** 앱에서 고른 관심해역 이름들. 예: ?zones=제주도남부앞바다,제주도서부앞바다. 없으면 [] */
    W.zones = (q.get('zones') || '').split(',').filter(Boolean);
    /** 글자 배율 — 앱 설정 「글자 크기」(「작게」 = 1). 예: ?font=1.27 */
    W.font = +q.get('font') || 1;
    /** 이 그림을 왜 그리나 — 'update' 바뀐 특보를 보여 주려고 · 'refresh' 사람이 새로 고침을 눌러서 · 없음(크기·고정 화면만 바뀜)은 세지 않는다 */
    W.count = q.get('count');

    if (W.picture) {
        // 화면에 붙지 않은 웹 화면에서는 requestAnimationFrame 이 돌지 않아 지도가 영영 안 그려진다
        // (setTimeout 은 안 보이는 화면에서 1초에 한 번으로 느려지므로 MessageChannel 로 대신한다)
        var ch = new MessageChannel(), jobs = new Map(), n = 0;
        ch.port1.onmessage = function (e) { var f = jobs.get(e.data); jobs.delete(e.data); if (f) f(performance.now()); };
        window.requestAnimationFrame = function (f) { jobs.set(++n, f); ch.port2.postMessage(n); return n; };
        window.cancelAnimationFrame = function (id) { jobs.delete(id); };
    }
    // 특보 구역 켜짐은 앱 화면과 저장소를 함께 쓴다 — 여기서 켠 것이 앱의 스위치를 바꾸지 않게 적지 않는다
    var set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, val) { if (k !== 'seagnal_warn_zone_visible') set.call(this, k, val); };
})();
