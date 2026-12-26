/**
 * sheet_pull_close.js — 바텀시트 본문을 아래로 당겨 닫기 (2026-12-15)
 *
 * [역할] 화면 아래에서 올라오는 시트(바텀시트)의 내용이 맨 위까지 올라가 있을 때,
 *   손잡이가 아닌 시트 아무 곳이나 잡고 아래로 끌면 시트가 따라 내려오고, 충분히 내리고 놓으면 닫는다.
 *   내용을 아래로 내려 본 상태에서 끌면 평소처럼 스크롤만 된다(그 손짓은 끝날 때까지 닫기로 보지 않는다).
 *   아이폰·갤럭시(안드로이드 앱·브라우저) 모두 같다. PC 화면(body.pc-mode)에서는 아무 일도 하지 않는다.
 * [사용자 원문] 「아이폰 및 갤럭시에서 스와이프, 닫기버튼에 더불어 바텀시트로 구성된 영역에서 바텀시트 정보 표출이
 *   맨 윗쪽에 위치하고 있다면 그 상태에서 손잡이 외 바텀시트 화면을 아래로 당겨도 바텀시트가 닫히도록 해줘」
 * [연계]
 *   - 대상(아래 SHEETS): 해양종합정보 #ocean-bottom-sheet · 사고 통계 #accident-stats-sheet ·
 *     위험예측 .rf-sheet(해양안전 + 관서 브리핑 지도 창 안) · 「특보 중 사고 내역」 .ash-detail
 *   - 닫기는 그 시트의 닫기 단추를 대신 누른다(.click()) — 닫을 때 하는 일(뒤로가기 목록 정리 등)이 × 와 똑같아진다.
 *     ios_ui.js 의 머리줄 끌어 닫기와 같은 방식이다.
 *   - 손잡이 끌기는 원래 코드가 맡는다: ocean_bottom_sheet1.js bindHandleDrag(닫기) ·
 *     accident_info.js bindSheetHandleDrag(높이 조절) — 그 손잡이에서 시작한 손짓은 여기서 받지 않는다.
 *   - 시험: local_server/scripts/test_sheet_pull_close.js
 * [로드 순서] index2.html 에서 ios_ui.js 다음이면 어디든. 문서 전체에 손가락 이벤트만 건다 — 다른 파일에 기대지 않는다.
 */
(function (root) {
    'use strict';
    var doc = root.document;
    if (!doc) return;

    // box = 시트 · open = 열려 있을 때 맞는 선택자 · close = 닫기 단추 · handle = 따로 끌기 코드가 있는 손잡이(여기선 안 받음)
    var SHEETS = [
        { box: '#ocean-bottom-sheet', open: '#ocean-bottom-sheet.open', close: '.ocean-sheet-close', handle: '.ocean-sheet-handle' },
        { box: '#accident-stats-sheet', open: '#accident-stats-sheet.open', close: '#accident-stats-close', handle: '.accident-sheet-handle' },
        { box: '.rf-sheet', open: '.rf-sheet.open', close: '.rf-close' },
        { box: '.ash-detail', open: '.ash-detail', close: '.ash-detail-x' }
    ];
    // 여기서 시작한 손짓은 받지 않는다 — 그 자체가 끄는 손짓을 쓴다(밀대·그래프 확대·지도 끌기·글 입력)
    var SKIP = 'input, select, textarea, canvas, [data-chart], .ol-viewport, [data-no-pull-close]';
    var START = 8;     // 이만큼 내려와야 「끌기」로 본다(누르기와 구분) — ios_ui.js 와 같다
    var CLOSE_AT = 80; // 이만큼 내리고 손을 떼면 닫는다 — 해양종합정보 손잡이(ocean_bottom_sheet1.js)와 같다
    var drag = null;   // { box, btn, x0, y0, dy, on, decided }

    /**
     * 손가락이 닿은 곳이 「당겨 닫기」를 시작할 수 있는 시트 안이면 그 시트와 닫기 단추를 찾는다.
     * 예: 해양종합정보 시트 본문(맨 위까지 올라가 있음)을 누름 → { box: #ocean-bottom-sheet, btn: .ocean-sheet-close }
     *     같은 곳이지만 내용을 내려 본 상태 → null · 손잡이·밀대를 누름 → null · PC 화면 → null
     * @param {Element} target 손가락이 닿은 요소 @returns {{box:Element, btn:Element}|null}
     * [연계] ← onStart
     */
    function findSheet(target) {
        if (!target || !target.closest) return null;
        if (doc.body && doc.body.classList.contains('pc-mode')) return null;
        if (target.closest(SKIP)) return null;
        for (var i = 0; i < SHEETS.length; i++) {
            var s = SHEETS[i];
            var box = target.closest(s.box);
            if (!box || !box.matches(s.open)) continue;
            if (s.handle && target.closest(s.handle)) return null;
            var btn = box.querySelector(s.close);
            if (!btn) return null;
            // 손가락이 닿은 곳부터 시트까지, 내려 본 스크롤 칸이 하나라도 있으면 맨 위가 아니다
            for (var el = target; el; el = el.parentElement) {
                if (el.scrollTop > 0) return null;
                if (el === box) break;
            }
            return { box: box, btn: btn };
        }
        return null;
    }
    function onStart(e) {
        // 끄는 도중 손가락이 하나 더 닿으면 먼저 시트를 제자리로 돌려놓는다(ios_ui.js 와 같은 까닭 — 안 하면 내려간 채 굳는다)
        settle(false);
        if (!e.touches || e.touches.length !== 1) return;
        var s = findSheet(e.target);
        if (!s) return;
        drag = { box: s.box, btn: s.btn, x0: e.touches[0].clientX, y0: e.touches[0].clientY, dy: 0, on: false, decided: false };
    }
    function onMove(e) {
        if (!drag || !e.touches || !e.touches.length) return;
        var dx = e.touches[0].clientX - drag.x0, dy = e.touches[0].clientY - drag.y0;
        if (!drag.decided) {
            if (dx === 0 && dy === 0) return;
            // 첫 움직임으로 정한다 — 위로·옆으로면 평소 스크롤에 맡기고 이 손짓은 끝까지 놓아 준다.
            //   첫 움직임부터 막는 까닭: 아이폰 사파리는 첫 움직임을 스크롤로 받으면 그 뒤에는 막을 수 없다(맨 위에서 고무줄처럼 늘어난다).
            if (dy <= 0 || dy < Math.abs(dx)) { drag = null; return; }
            drag.decided = true;
        }
        if (e.cancelable) e.preventDefault();               // 끄는 동안 시트 안·뒤 화면이 같이 밀리지 않게
        if (!drag.on) {
            if (dy < START) return;
            drag.on = true;
            drag.box.style.transition = 'none';
        }
        drag.dy = Math.max(0, dy);
        drag.box.style.transform = 'translateY(' + drag.dy + 'px)';
    }
    function settle(close) {
        var d = drag; drag = null;
        if (!d || !d.on) return;
        // 글로 넣은 값을 지우면 CSS 의 열림·닫힘 자리로 돌아간다 — 닫을 때는 단추가 .open 을 떼서 지금 자리에서 아래로 내려간다
        d.box.style.transition = '';
        d.box.style.transform = '';
        if (close) {
            try { d.btn.click(); } catch (err) { console.warn('[sheet_pull_close] 닫기 단추를 누르지 못했습니다:', err && err.message); }
        }
    }
    function onEnd() { settle(!!drag && drag.dy >= CLOSE_AT); }
    function onCancel() { settle(false); }
    doc.addEventListener('touchstart', onStart, { passive: true });
    doc.addEventListener('touchmove', onMove, { passive: false });
    doc.addEventListener('touchend', onEnd, { passive: true });
    doc.addEventListener('touchcancel', onCancel, { passive: true });

    root.SheetPullClose = { findSheet: findSheet };   // 시험용
})(typeof window !== 'undefined' ? window : this);
