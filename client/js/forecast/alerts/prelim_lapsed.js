/**
 * ============================================================================
 * 파일명: client/js/forecast/alerts/prelim_lapsed.js
 * 역할  : 「예고시간 지남」 회색 카드 — 예비특보가 예고한 시간까지 특보로 발표되지도, 취소되지도 않은 해역을
 *         특보현황 목록에서 바로 지우지 않고 맨 아래에 회색으로 6시간 남긴다. 해역·시각은 서버가 통보문에서 가려 준 것을 그대로 쓴다.
 * 사용자 2026-12-31: 「아코디언에서 바로 삭제가 아니라 회색처리를하는게 좋을것같은데」 → 시안 승인 「좋아.」(회색 6시간 · 「○개 해역」 숫자에는 넣지 않음)
 *   계기: 제주 안쪽먼바다에 12:10 「예비특보 취소」가 나갔는데 취소 통보문은 없었고, 12:26 에 풍랑주의보가 발표됐다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 서버 API      : 없음(escalation.js 가 받는 GET /api/zone-escalations 의 lapsed 칸 — [{ zone, type, tmFc, tmEf, expMs }]. 판정은 서버 services/bulletin_status.js)
 *  - 사용하는 함수 : shared/utils formatWarningTime(시각 글) · core/zone_split.js ZoneSplit.displayName(보이는 이름) · alert_history.js showZoneBulletins(통보문 보기)
 *  - 마크업        : 없음(카드를 직접 만든다)
 *  - 나를 쓰는 곳  : escalation.js(setLapsedPrelims) · render.js renderApp(lapsedPrelims · createLapsedPrelimCard)
 * [로드 순서] escalation.js 다음, render.js 앞(index2.html)
 * ============================================================================
 */
(function (w) {
    'use strict';
    var list = [];

    /**
     * 서버에서 받은 목록을 갈아 끼운다. 예: setLapsedPrelims([{ zone:'제주도남동쪽안쪽먼바다', type:'풍랑', … }])
     * @param {Array} [next] 없으면 빈 목록
     * [연계] ← escalation.js loadZoneEscalations(특보 자료와 나란히 받는다)
     */
    w.setLapsedPrelims = function (next) { list = Array.isArray(next) ? next : []; };

    /**
     * 지금 보일 것만 — 6시간이 지난 것은 뺀다(화면을 켜 둔 채 새로 받지 못해도 스스로 사라진다).
     * @returns {Array<{zone:string, type:string, tmFc:string, tmEf:string, expMs:number}>}
     * [연계] ← render.js renderApp
     */
    w.lapsedPrelims = function () { return list.filter(function (z) { return z && z.zone && z.expMs > Date.now(); }); };

    /** 요소 하나(글은 textContent 로만). 예: el('span', 'color:#fff', '발표시각') */
    function el(tag, css, text) {
        var e = document.createElement(tag);
        if (css) e.style.cssText = css;
        if (text) e.textContent = text;
        return e;
    }

    /**
     * 회색 카드 한 장. 누르면 예고시간과 안내가 펼쳐진다(다른 카드는 접힌다 — 특보 카드와 같은 규칙).
     * 예: createLapsedPrelimCard({ zone:'제주도남동쪽안쪽먼바다', type:'풍랑', tmFc:'2026년 12월 30일 04시 00분', tmEf:'2026년 12월 31일 오전(06시~12시)' })
     * @param {object} z lapsedPrelims 의 한 항목 @returns {HTMLElement}
     * [연계] ← render.js renderApp / → showZoneBulletins(📋)
     */
    w.createLapsedPrelimCard = function (z) {
        var card = el('div', 'padding:10px 12px;margin-bottom:6px;border-radius:8px;background:rgba(20,23,31,0.6);border:1px dashed rgba(148,163,184,0.35);box-shadow:none;cursor:pointer;');
        card.className = 'alert-card prelim-lapsed';
        card.setAttribute('data-zone', z.zone);
        var head = el('div', 'flex-wrap:wrap;row-gap:6px;gap:8px;align-items:center;');
        head.className = 'alert-header';
        var name = el('h3', 'font-size:0.9rem;font-weight:600;color:#98a2b3;', (w.ZoneSplit && w.ZoneSplit.displayName) ? w.ZoneSplit.displayName(z.zone) : z.zone);
        name.className = 'zone-name';
        var btn = el('button', 'background:rgba(148,163,184,0.1);border:1px solid rgba(148,163,184,0.25);width:28px;height:28px;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:0.82rem;color:#98a2b3;flex-shrink:0;cursor:pointer;');
        btn.type = 'button'; btn.className = 'alert-history-btn'; btn.title = '통보문 보기';
        var ic = el('i'); ic.className = 'fa-solid fa-file-lines'; ic.setAttribute('aria-hidden', 'true'); btn.appendChild(ic);
        btn.addEventListener('click', function (e) { e.stopPropagation(); if (typeof w.showZoneBulletins === 'function') w.showZoneBulletins(z.zone); });
        var badge = el('span', 'white-space:nowrap;color:#b4bdca;background:rgba(148,163,184,0.13);border:1px solid rgba(148,163,184,0.35);', '예고시간 지남');
        badge.className = 'status-badge';
        var badges = el('div', 'margin-left:auto;'); badges.className = 'alert-badges'; badges.appendChild(badge);   // 특보 카드와 같은 칸 — 뱃지 오른쪽 끝이 나란하다
        head.appendChild(name); head.appendChild(btn); head.appendChild(badges);

        var details = el('div'); details.className = 'alert-details hidden';
        var fmt = function (t) { return typeof formatWarningTime === 'function' ? formatWarningTime(t) : t; };
        [['발표시각', fmt(z.tmFc)], ['예고시간', fmt(z.tmEf)], ['상태', z.type + ' 예비특보 시간 지남']].forEach(function (r) {
            var row = el('div', 'display:flex;justify-content:space-between;margin-bottom:4px;font-size:0.85rem;');
            row.appendChild(el('span', 'color:#8b949e;', r[0])); row.appendChild(el('span', 'color:#e6edf3;font-weight:500;', r[1]));
            details.appendChild(row);
        });
        details.appendChild(el('div', 'margin-top:8px;padding:8px 10px;border-radius:8px;background:rgba(148,163,184,0.12);border:1px dashed rgba(226,232,240,0.3);color:#d5dce6;font-size:0.82rem;line-height:1.5;',
            '예고한 시간에 특보가 발표되지 않았습니다. 기상청이 취소한 것은 아니며, 이후 발표될 수 있습니다.'));
        card.appendChild(head); card.appendChild(details);
        card.addEventListener('click', function (e) {
            e.stopPropagation();
            var open = details.classList.contains('hidden');
            document.querySelectorAll('.alert-details').forEach(function (d) { d.classList.add('hidden'); });
            if (open) details.classList.remove('hidden');
        });
        return card;
    };
})(window);
