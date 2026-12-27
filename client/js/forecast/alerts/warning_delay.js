/**
 * ============================================================================
 * 파일명: client/js/forecast/alerts/warning_delay.js
 * 역할  : 서버가 특보를 10분 넘게 확인하지 못하면 「17:02 기준 · 특보 확인이 늦어지고 있습니다」 안내 띠를 보인다.
 *         메인 「해역별 특보현황」 머리 바로 아래와 해양종합정보 지도 위, 두 곳. 다시 확인되면 띠를 걷고 특보를 새로 받는다.
 * 사용자 확정 2026-12-27 (결정 카드 「잠그지 않고 안내 띠 보이기」): 종전에는 이때 화면을 「점검 중인 기능입니다」로 잠갔다.
 *   없으면: 메인의 「최근 업데이트」는 늘 지금 시각이라, 낡은 특보가 최신처럼 보인다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 서버 API      : GET /api/block-status 의 warningDelay { delayed, okMs } (서버 services/bulletin_live.js publicDelay)
 *  - 호출처        : client/index2.html checkBlockStatus(시작할 때 + 5분마다 — 띠가 떠 있는 동안은 1분마다)
 *  - 사용하는 함수 : data.js refreshAlertData · render.js renderApp(다시 확인된 때)
 *  - 마크업·색     : client/index2.html #warning-delay-main · #warning-delay-map · .warning-delay
 * [로드 순서] data.js 다음(index2.html). 불릴 때까지 아무 일도 하지 않는다.
 * ============================================================================
 */
(function (w) {
    'use strict';
    var shown = false, timer = null;

    /**
     * 띠에 적을 글. 오늘이 아니면 날짜도 붙인다. 한 번도 확인하지 못했으면 기준 시각을 뺀다.
     * 예: textOf(오늘 17:02, 지금) → '17:02 기준 · 특보 확인이 늦어지고 있습니다. …'
     * @param {number|null} okMs 마지막으로 제대로 확인한 때 @param {number} nowMs @returns {string}
     * [연계] ← apply(이 파일) · 검사 test_warning_check_first
     */
    function textOf(okMs, nowMs) {
        var kst = function (ms) { return new Date(ms + 9 * 3600e3).toISOString(); };
        var head = '';
        if (okMs) {
            var a = kst(okMs);
            head = (a.slice(0, 10) === kst(nowMs).slice(0, 10) ? '' : +a.slice(5, 7) + '월 ' + +a.slice(8, 10) + '일 ') + a.slice(11, 16) + ' 기준 · ';
        }
        return head + '특보 확인이 늦어지고 있습니다. 알림도 늦을 수 있으니 기상청 발표를 함께 확인해 주세요.';
    }

    /**
     * 서버 답대로 띠를 보이거나 걷는다. 답이 없으면(옛 서버·판정 실패) 지금 모습을 그대로 둔다.
     * 예: WarningDelay.apply({ delayed:true, okMs:… }) → 두 곳에 띠 · apply({ delayed:false }) → 걷고 특보를 새로 받음
     * @param {{delayed:boolean, okMs?:number|null}|null|undefined} d
     * [연계] ← index2.html checkBlockStatus / → refreshAlertData · renderApp
     */
    function apply(d) {
        if (!d) return;
        ['warning-delay-main', 'warning-delay-map'].forEach(function (id) {
            var el = document.getElementById(id);
            if (!el) return;
            if (d.delayed) el.querySelector('span').textContent = textOf(d.okMs, Date.now());
            el.hidden = !d.delayed;
        });
        clearTimeout(timer);
        if (d.delayed && typeof w.checkBlockStatus === 'function') timer = setTimeout(w.checkBlockStatus, 60000);   // 없으면: 풀린 뒤에도 최대 5분 동안 띠가 남는다
        if (shown && !d.delayed && typeof w.refreshAlertData === 'function') {
            w.refreshAlertData().then(function () { if (typeof w.renderApp === 'function') w.renderApp(); });   // 없으면: 띠만 걷히고 카드는 끊긴 동안의 옛 특보로 남는다
        }
        shown = !!d.delayed;
    }

    w.WarningDelay = { apply: apply, textOf: textOf };
})(window);
