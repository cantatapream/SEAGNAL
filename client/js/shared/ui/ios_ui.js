/**
 * ios_ui.js — 아이폰·아이패드로 접속했을 때만 켜지는 화면 보정 (2026-12-12)
 *
 * [역할] 아이폰에는 '뒤로가기' 단추가 없다. 그래서 아이폰·아이패드(사파리 탭·홈 화면 앱)일 때만
 *   ① <html> 에 sg-ios 표시를 달아 전용 스타일(css/ios_ui.css — 둥근 닫기 단추·손잡이)이 걸리게 하고
 *   ② 창 머리줄을 아래로 끌면 닫히게 하고  ③ 해양지도 시트가 「전체 메뉴」 단추 밑으로 들어가면 그 단추를 잠깐 감춘다.
 *   ④ 입력칸을 누를 때 화면이 저절로 확대되지 않게 화면 배율 설정에 「최대 1배」를 붙인다(2026-12-13 「2번 진행하자. 아이폰 한정하여.」).
 *   안드로이드 앱·다른 브라우저에서는 아무 일도 하지 않는다.
 * [사용자 결정] 「Ios로 접속한 경우에만 그렇게 뜨도록 수정하고자해」 · 시안 ①~⑨ 전부 B안 · 「한번에 진행하자.」
 *   설계·근거: 같은 폴더 ios_ui.design.md
 * [연계]
 *   - 스타일: css/ios_ui.css (html.sg-ios …)
 *   - 내보내는 것: window.SeagnalIosUi { isIos, safeTop } → ai-chat/ai_chat.js fitChat(위 여백)
 *   - 끌어내려 닫기는 각 창의 닫기 단추를 대신 눌러 준다(.click()) — 창마다 닫는 코드를 따로 부르지 않는다.
 *   - 기기 판별 규칙은 push/web_push_general.js isIosDevice · engagement/report_user.js chatSource 와 같다
 *     (맨 먼저 실행돼야 해서 그 파일들을 기다리지 않고 같은 규칙을 여기 둔다).
 * [로드 순서] index2.html 에서 앱 스크립트 가운데 맨 앞(tide.js 앞). 다른 파일에 기대지 않는다.
 */
(function (root) {
    'use strict';
    var doc = root.document;

    /**
     * 아이폰·아이패드 브라우저(또는 홈 화면 앱)인가. 우리 안드로이드 앱 안(Capacitor)은 아니다.
     * 예: isIos('… iPhone …', 5, false) → true · ('… Macintosh …', 5, false) → true(아이패드) · ('… Android …', 5, false) → false
     * @param {string} ua 브라우저 정보 @param {number} touch 손가락 터치 점 수 @param {boolean} native 우리 앱 안인가
     * @returns {boolean}
     * [연계] ← 이 파일 시작(표시 달기) · 시험 test_ios_ui.js
     */
    function isIos(ua, touch, native) {
        if (native) return false;
        var u = String(ua || '');
        if (/iPhone|iPad|iPod/i.test(u)) return true;
        return /Macintosh/i.test(u) && Number(touch) > 1;   // 아이패드는 맥이라고 자기를 알린다
    }

    var nav = root.navigator || {};
    var cap = root.Capacitor;
    var ON = isIos(nav.userAgent, nav.maxTouchPoints, !!(cap && cap.isNativePlatform && cap.isNativePlatform()));
    if (ON && doc && doc.documentElement) doc.documentElement.classList.add('sg-ios');

    /**
     * 화면 배율 설정(viewport)에 「최대 1배」를 붙인 값을 돌려준다 — 이미 있으면 그대로.
     * 예: noZoomViewport('width=device-width, initial-scale=1.0, viewport-fit=cover')
     *     → 'width=device-width, initial-scale=1.0, viewport-fit=cover, maximum-scale=1'
     * @param {string} content 지금 viewport meta 의 content @returns {string}
     * [연계] ← 바로 아래(아이폰·아이패드일 때만 meta 를 고친다) · 시험 test_ios_ui.js
     * [왜] 아이폰은 글자가 16px 보다 작은 입력칸을 누르면 화면을 자동으로 확대하고, 입력이 끝나도 그대로 둔다.
     *   「최대 1배」가 있으면 그 자동 확대를 하지 않는다. 사용자 결정(2026-12-13): 「2번 진행하자. 아이폰 한정하여.」
     *   user-scalable=no 는 넣지 않는다 — 아이폰은 iOS 10 부터 두 손가락 벌려 확대를 이 설정과 상관없이 허용한다.
     *   안드로이드에서는 같은 설정이 벌려 확대까지 막으므로 아이폰·아이패드(ON)에만 건다.
     */
    function noZoomViewport(content) {
        var c = String(content || '');
        return /maximum-scale\s*=/i.test(c) ? c : (c ? c + ', ' : '') + 'maximum-scale=1';
    }
    if (ON && doc && doc.querySelector) {
        var vp = doc.querySelector('meta[name="viewport"]');
        if (vp) vp.setAttribute('content', noZoomViewport(vp.getAttribute('content')));
    }

    var probe = null;
    /**
     * 화면 위쪽 「카메라 자리」 여백(px) — 기기가 스스로 알려 주는 값(env(safe-area-inset-top))을 읽는다.
     * 예: 아이폰 홈 화면 앱 → 47 같은 값 · 값이 없는 기기·아이폰이 아닌 기기 → 0
     * @returns {number}
     * [연계] ← ai-chat/ai_chat.js fitChat
     * [왜 표를 안 쓰나] 기종별 값을 표로 넣으면 새 기종마다 틀린다. 기기가 주는 값이 0 이면 지금 모양 그대로다.
     */
    function safeTop() {
        if (!ON || !doc || !doc.body) return 0;
        try {
            if (!probe) {
                probe = doc.createElement('div');
                probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top);';
                doc.body.appendChild(probe);
            }
            return parseFloat(root.getComputedStyle(probe).paddingTop) || 0;
        } catch (e) { console.warn('[ios_ui] 위 여백을 읽지 못했습니다:', e && e.message); return 0; }
    }

    root.SeagnalIosUi = { isIos: isIos, on: ON, safeTop: safeTop, noZoomViewport: noZoomViewport };
    if (!ON || !doc) return;

    // ── 끌어내려 닫기 ────────────────────────────────────────────────
    // 머리줄(head)을 아래로 끌면 그 창(box)이 따라 내려오고, 충분히 내리면 닫기 단추(close)를 대신 누른다.
    // 창 안쪽 내용은 끌어도 닫히지 않는다(스크롤과 부딪힌다 — 사용자 동의 「머리줄을 끌 때만」).
    var SHEETS = [
        { head: '.modal-header', box: '.modal-content', close: '.modal-close' },
        { head: '.promo-detail-head', box: '.modal-content', close: '.promo-detail-close' },
        { head: '.fishing-bs-header', box: '.fishing-bottomsheet', close: '.fishing-bs-close' },
        { head: '.surfing-popup-header', box: '.surfing-popup', close: '.surfing-popup-close' },
        { head: '.tphn-guide-head', box: '.tphn-guide-card', close: '.tphn-guide-close' },
        { head: '.nrya-chat-top', box: '.nrya-chat', close: '#nryaChatX' },
        { head: '.sea-zone-info-header', box: '.sea-zone-info-content', close: '.sea-zone-info-close' },
        { head: '.kma-iframe-header', box: '.kma-iframe-content', close: '.kma-iframe-close' },
        { head: '.windy-modal-header', box: '.windy-modal-content', close: '.windy-close-btn' },
        { head: '.zone-windy-header', box: '.zone-windy-content', close: '.zone-windy-close' }
    ];
    var START = 8;     // 이만큼 내려와야 「끌기」로 본다(누르기와 구분)
    var CLOSE_AT = 90; // 이만큼 내리고 손을 떼면 닫는다
    var drag = null;   // { box, btn, x0, y0, dy, on }

    /**
     * 손가락이 닿은 곳이 끌 수 있는 머리줄이면 그 창과 닫기 단추를 찾는다.
     * 예: 설정 창 제목을 누름 → { box: .modal-content, btn: .modal-close } · 단추·입력칸을 누름 → null
     * @param {Element} target @returns {{box:Element, btn:Element}|null}
     * [연계] ← onStart
     */
    function findSheet(target) {
        if (!target || !target.closest) return null;
        if (target.closest('button, a, input, textarea, select, label')) return null;
        if (target.closest('#unified-admin-modal')) return null;   // 관리자 화면은 뺀다
        for (var i = 0; i < SHEETS.length; i++) {
            var head = target.closest(SHEETS[i].head);
            if (!head) continue;
            var box = head.closest(SHEETS[i].box);
            var btn = box && box.querySelector(SHEETS[i].close);
            // 글쓰기 편집기(관리자 전용)는 뺀다 — 닫으면 쓰던 글이 확인 없이 사라져, 실수로 끌려 닫히면 안 된다(독립 검토 2026-12-12).
            // 설정 창도 뺀다 — 닫으면 저장 안 한 변경이 확인 없이 되돌아간다(closeSettingsModal). 사용자 확정 2026-12-12 「끌어닫기 빼고 머지하자」.
            if (btn && /closePromoEditor|closeSettingsModal/.test(btn.getAttribute('onclick') || '')) return null;
            if (box && btn) return { box: box, btn: btn };
        }
        return null;
    }
    function onStart(e) {
        // 끄는 도중 손가락이 하나 더 닿으면 여기로 온다 — 먼저 창을 제자리로 돌려놓는다.
        //   없으면 뭐가 잘못되나: 창이 내려간 채 굳고, 닫았다 열어도 그대로다(독립 검토 2026-12-12 재현).
        settle(false);
        if (!e.touches || e.touches.length !== 1) return;
        var s = findSheet(e.target);
        if (!s) return;
        drag = { box: s.box, btn: s.btn, x0: e.touches[0].clientX, y0: e.touches[0].clientY, dy: 0, on: false };
    }
    function onMove(e) {
        if (!drag || !e.touches || !e.touches.length) return;
        var dx = e.touches[0].clientX - drag.x0, dy = e.touches[0].clientY - drag.y0;
        if (!drag.on) {
            if (dy < START || dy < Math.abs(dx)) return;   // 옆으로·위로 움직이면 끌기가 아니다
            drag.on = true;
            drag.box.style.transition = 'none';
        }
        drag.dy = Math.max(0, dy);
        drag.box.style.translate = '0 ' + drag.dy + 'px';   // transform 과 따로 놀아 창의 가운데 맞춤·등장 효과를 건드리지 않는다
        if (e.cancelable) e.preventDefault();               // 끄는 동안 뒤 화면이 같이 밀리지 않게
    }
    function settle(close) {
        var d = drag; drag = null;
        if (!d || !d.on) return;
        if (close) {
            try { d.btn.click(); } catch (e) { console.warn('[ios_ui] 닫기 단추를 누르지 못했습니다:', e && e.message); }
            // 창이 사라진 뒤 자리를 되돌린다(다음에 열 때 내려간 채로 뜨지 않게)
            root.setTimeout(function () { d.box.style.translate = ''; d.box.style.transition = ''; }, 350);
        } else {
            d.box.style.transition = 'translate .2s ease';
            d.box.style.translate = '';
            root.setTimeout(function () { d.box.style.transition = ''; }, 220);
        }
    }
    function onEnd() { settle(!!drag && drag.dy >= CLOSE_AT); }
    function onCancel() { settle(false); }
    doc.addEventListener('touchstart', onStart, { passive: true });
    doc.addEventListener('touchmove', onMove, { passive: false });
    doc.addEventListener('touchend', onEnd, { passive: true });
    doc.addEventListener('touchcancel', onCancel, { passive: true });

    // ── 해양지도 시트 ↔ 「전체 메뉴」 단추 ──────────────────────────────
    // 화면이 낮으면(사파리 탭) 시트가 메뉴 단추 밑까지 올라와 시트의 × 를 눌러도 메뉴가 열린다.
    // 실제로 겹칠 때만 메뉴 단추를 감춘다(body.sg-ios-menu-under). 시트를 닫거나 안 겹치면 다시 보인다.
    function checkMenu() {
        var sheet = doc.getElementById('ocean-bottom-sheet'), menu = doc.getElementById('om-menu-btn');
        var under = false;
        if (sheet && menu && sheet.classList.contains('open')) {
            var a = sheet.getBoundingClientRect(), b = menu.getBoundingClientRect();
            under = b.width > 0 && a.height > 0 && a.top < b.bottom && a.bottom > b.top && a.left < b.right && a.right > b.left;
        }
        doc.body.classList.toggle('sg-ios-menu-under', under);
    }
    function watchSheet() {
        var sheet = doc.getElementById('ocean-bottom-sheet');
        if (!sheet || !root.MutationObserver) return;
        var later = function () { checkMenu(); root.setTimeout(checkMenu, 450); };   // 450 = 시트가 다 올라온 뒤(등장 효과가 끝난 뒤) 한 번 더
        new root.MutationObserver(later).observe(sheet, { attributes: true, attributeFilter: ['class', 'style'] });
        root.addEventListener('resize', later);
        // 탭을 옮기는 것은 시트가 안 바뀌어 위 둘에 안 잡힌다 — 누를 때마다 다시 잰다(사각형 두 개 읽기라 가볍다).
        //   없으면 뭐가 잘못되나: 다른 탭에 있는 동안 화면 크기가 바뀌면 「안 겹침」으로 굳어, 돌아왔을 때 메뉴가 다시 × 를 덮는다(독립 검토 재현).
        doc.addEventListener('click', later, true);
        later();
    }
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', watchSheet); else watchSheet();
})(typeof window !== 'undefined' ? window : this);
