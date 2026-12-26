/**
 * ============================================================================
 * 파일명: client/js/shared/ui/screen_transitions.js
 * 역할  : 화면이 바뀌고(탭) 창이 열리고 닫히고(팝업) 목록이 펼쳐질 때의 움직임을 한곳에서 붙인다.
 *         각 기능의 코드는 지금처럼 「바로 열고 바로 닫는다」 — 이 파일이 그 순간을 보고 움직임만 덧입힌다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : css/screen_transitions.css (움직임의 모양 전부)
 *  - 서버 API      : 없음
 *  - 마크업        : index2.html 의 탭 줄·.modal·각 기능이 body 에 붙이는 팝업
 *  - 나를 쓰는 곳  : 대부분 스스로 붙는다. 직접 부르는 곳 —
 *                    core/config.js(fold) · onboarding/zone_setup.js(step) · ocean-map/map/ocean_overlay.js(progress) ·
 *                    ocean-map/layers/shrt_forecast_layer.js · vsby_forecast_layer.js(fadeInLayer)
 * [로드 순서] body 끝의 기능 스크립트 전부 다음(맨 마지막 묶음) — 누름을 문서 단계에서 맨 나중에 가로채야
 *             사용량 집계(utils.js)·점검 차단(index2.html)이 사람의 누름을 먼저 본다. 순서 변경 금지
 * ============================================================================
 *
 * [왜 이렇게] 팝업을 여닫는 코드가 40곳이 넘고 방식도 셋(떼어 내기·클래스·style)이라 하나씩 고치면 빠지는 곳이 생긴다.
 *   · 열림 : 화면을 덮는 창이 나타난 것을 보고 data-sgtr="in" 을 단다.
 *   · 닫힘 : 숨긴 창은 0.22초만 더 보이게 하고, 떼어 낸 창은 그림만 남은 사본(id·동작 없음)을 0.22초 보여 준다.
 *            기능 코드에서는 이미 닫힌 상태라 뒤로가기·다시 열기에 영향이 없다.
 *   · 탭   : 사람이 누른 것만 브라우저의 View Transition 으로 감싼다. 코드가 부른 이동은 지금처럼 바로 바뀐다.
 * [끄는 때] PC 화면(body.pc-mode) · 휴대폰의 「동작 줄이기」 — <html> 의 sg-tr 를 떼면 전부 원래대로다.
 */
(function () {
    'use strict';
    if (!window.MutationObserver || !document.body || !document.body.animate) return;

    var html = document.documentElement, body = document.body;
    var IN_MS = 420, OUT_MS = 220, EASE = 'cubic-bezier(.32,.72,0,1)';
    var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

    /** 지금 움직임을 써도 되는가. 예: PC 화면이거나 「동작 줄이기」면 false @returns {boolean} */
    function on() { return !reduce.matches && !body.classList.contains('pc-mode'); }
    function syncOn() {
        var v = on(); if (html.classList.contains('sg-tr') !== v) html.classList.toggle('sg-tr', v);
        // sg-vt = 탭을 옆으로 넘길 수 있는 휴대폰. 탭 칸의 옛 fadeIn 을 늘 끈다(css ⑥) — 움직이는 동안만 끄면 끝난 뒤 처음부터 다시 돌아 화면이 번쩍인다
        var t = v && !!document.startViewTransition; if (html.classList.contains('sg-vt') !== t) html.classList.toggle('sg-vt', t);
    }

    // ========================================================================
    // 1. 팝업 — 가운데에서 커지며 열리고, 가운데에서 사라진다
    // ========================================================================

    /** 처음부터 화면에 들어 있고 숨김/보임만 바뀌는 창 */
    var FIXED_ROOTS = '.modal, .seagnal-modal, .notice-modal-overlay, #blocked-feature-popup, #cctv-modal-backdrop, #mc-fullscreen, ' +
        '.tphn-guide-modal, .tp30-modal, #ocean-basemap-menu, #ocean-search-dropdown';
    /** 바탕 없이 창만 따로 붙는 것(바탕은 형제 요소) */
    var SOLO = '#buoy-info-modal, #tide-detail-popup, #mc-fullscreen, #ocean-basemap-menu, #ocean-search-dropdown, ' +
        '.fishing-guide-popup, .surfing-guide-popup, #sgt-root';
    /** 붙은 뒤에야 누를 수 있게 되는 창 — 처음 볼 때 pointer-events 가 none 이다 */
    var LATE = '#alert-history-modal';
    /** 스스로 움직이거나 팝업이 아닌 것 */
    var SKIP = '#splash-screen, #wdp-overlay, #om-root, #nrya-overlays, #bottom-tab-bar, .app-container, .sgtr-mark, [data-sgtr-ghost]';
    var LOOK = ['display', 'position', 'top', 'left', 'right', 'bottom', 'zIndex', 'alignItems', 'justifyContent', 'flexDirection', 'padding', 'backgroundColor', 'backgroundImage', 'boxSizing', 'fontFamily',
        'width', 'height', 'maxWidth', 'maxHeight', 'transform', 'overflow', 'color', 'fontSize', 'borderRadius', 'border', 'boxShadow'];
    var scrolled = new WeakMap(); // 창 안에서 스크롤된 칸 → 내려간 정도(떼어 낸 뒤에는 읽을 수 없어 미리 적는다)
    var seen = new WeakMap();     // 창 → { shown, sig(열렸다는 표시를 본 적), out(닫히는 움직임을 이미 시작) }

    /** 화면(또는 자기 칸)을 덮는 바탕인가 @param {Element} el @param {DOMRect} [box] 견줄 칸 @returns {boolean} */
    function covers(el, box) {
        var r = el.getBoundingClientRect(), w = box ? box.width : window.innerWidth, h = box ? box.height : window.innerHeight;
        return r.width >= w * 0.95 && r.height >= h * 0.95;
    }
    /** 바탕 안에서 실제 창을 찾는다 — 바탕을 덮는 막은 빼고 가장 큰 자식 @returns {Element|null} */
    function cardOf(root) {
        var box = root.getBoundingClientRect(), best = null, area = 0;
        Array.prototype.forEach.call(root.children, function (c) {
            if (c.tagName === 'STYLE' || c.tagName === 'SCRIPT') return;
            var r = c.getBoundingClientRect(), a = r.width * r.height;
            if (a > area && !(c.children.length === 0 && covers(c, box))) { best = c; area = a; }
        });
        return best;
    }
    /** 창 안에 잠깐 넣어 둔 사본을 치운다 */
    function dropGhosts(root) { root.querySelectorAll('[data-sgtr-ghost]').forEach(function (g) { g.parentNode.removeChild(g); }); }
    /** 열리는 움직임을 단다 @param {Element} root 바탕(또는 바탕 없는 창) */
    function playIn(root) {
        var st = seen.get(root) || {}; seen.set(root, st);
        clearTimeout(st.timer); dropGhosts(root);
        st.shown = true; st.out = false; st.sig = false;
        var cs = getComputedStyle(root);
        st.display = cs.display === 'flex' ? 'flex' : 'block';
        root.removeAttribute('data-sgtr-show');
        if (root.matches(SOLO)) root.setAttribute('data-sgtr-solo', '');
        else {
            var card = cardOf(root);
            if (card && card !== st.card) {
                var pos = getComputedStyle(card).position;
                card.setAttribute('data-sgtr-card', pos === 'static' || pos === 'relative' ? 'flow' : '');
                st.card = card;
            }
        }
        root.setAttribute('data-sgtr', 'in');
        // 떼어 낸 뒤에는 잴 수 없으므로 지금(창 자신의 움직임을 끈 다음) 적어 둔다 — 모양을 #id 로 준 창은 id 를 뗀 사본에서 모양을 잃는다
        st.look = {};
        LOOK.forEach(function (k) { st.look[k] = cs[k]; });
        st.timer = setTimeout(function () { if (root.getAttribute('data-sgtr') === 'in') root.setAttribute('data-sgtr', 'on'); }, IN_MS + 30);
    }
    /** 닫히는 움직임을 단다(숨겨진 창은 그동안만 다시 보이게) @param {Element} root @param {boolean} hidden 이미 숨겨졌는가 */
    function playOut(root, hidden) {
        var st = seen.get(root); if (!st || st.out) return;
        st.out = true; clearTimeout(st.timer);
        if (hidden) root.setAttribute('data-sgtr-show', st.display);
        // 닫으면서 속을 비우는 창(CCTV)은 마지막 모습을 잠깐 다시 넣어 둔다
        var last = hidden && st.card && !st.card.isConnected ? ghostOf(st.card) : null;
        if (last) root.appendChild(last);
        root.setAttribute('data-sgtr', 'out');
        if (hidden) st.timer = setTimeout(function () { root.removeAttribute('data-sgtr'); root.removeAttribute('data-sgtr-show'); dropGhosts(root); }, OUT_MS);
    }
    /** 창의 class·style 이 바뀔 때 — 열렸는지 닫혔는지 가린다 */
    function onAttr(root) {
        if (!on()) return;
        var st = seen.get(root) || { shown: false }; seen.set(root, st);
        var keep = root.getAttribute('data-sgtr-show');
        if (keep) root.removeAttribute('data-sgtr-show');      // 우리가 잠깐 보이게 한 것은 빼고 본다
        var shown = getComputedStyle(root).display !== 'none';
        if (keep && !shown) { root.setAttribute('data-sgtr-show', keep); return; }
        if (shown && !st.shown) { playIn(root); return; }
        if (!shown && st.shown) { st.shown = false; playOut(root, true); return; }
        if (!shown) return;
        // 스스로 닫히는 창(먼저 표시를 바꾸고 0.2~0.3초 뒤에 떼어 낸다) — 표시가 바뀐 그때 바로 닫히기 시작한다
        var card = st.card, open = root.classList.contains('show') || (card && card.style.opacity === '1');
        if (open) { if (st.out) playIn(root); st.sig = true; return; }
        if (root.classList.contains('fade-out') || root.style.opacity === '0' || st.sig) playOut(root, false);
    }
    var attrObs = new MutationObserver(function (list) {
        var done = [];
        list.forEach(function (m) {
            var root = m.target.hasAttribute('data-sgtr-card') ? m.target.parentElement : m.target;
            if (root && done.indexOf(root) < 0) { done.push(root); onAttr(root); }
        });
    });
    var WATCH = { attributes: true, attributeFilter: ['class', 'style', 'hidden'] };
    function watch(root) { attrObs.observe(root, WATCH); var st = seen.get(root); if (st && st.card) attrObs.observe(st.card, WATCH); }

    /** 떼어 낸 창의 사본 — 그림만 남긴다(id·이름·data-*·동작·영상 없음). 뒤로가기·다시 열기가 이것을 진짜로 알지 않게 @returns {Element} */
    function ghostOf(node) {
        var g = node.cloneNode(true);
        [g].concat(Array.prototype.slice.call(g.querySelectorAll('*'))).forEach(function (e) {
            Array.prototype.slice.call(e.attributes).forEach(function (a) { if (/^(id|name|for|autofocus|role|tabindex|on.+|aria-.+|data-.+)$/.test(a.name) && !/^data-sgtr/.test(a.name)) e.removeAttribute(a.name); });
            if (/^(IFRAME|VIDEO|AUDIO)$/.test(e.tagName) && e.parentNode) {
                var d = document.createElement('div'); d.className = e.className; d.style.cssText = e.style.cssText + ';width:100%;height:100%';
                e.parentNode.replaceChild(d, e);
            }
        });
        g.setAttribute('data-sgtr-ghost', ''); g.setAttribute('aria-hidden', 'true');
        return g;
    }
    /** 팝업으로 볼 것인가 — body 에 바로 붙은, 화면에 고정된, 화면을 덮거나 따로 등록한 창 @returns {boolean} */
    function isPopup(el) {
        if (el.nodeType !== 1 || el.matches(SKIP)) return false;
        var cs = getComputedStyle(el);
        if (cs.display === 'none') return false;
        if (el.id === 'sgt-root') { var full = el.querySelector('.sgt-full'); return !!full && getComputedStyle(full).display !== 'none'; }   // 튜토리얼은 화면을 덮는 안내로 시작할 때만
        return (cs.position === 'fixed' && (cs.pointerEvents !== 'none' || el.matches(LATE)) && covers(el)) || el.matches(SOLO);
    }
    /** 새로 붙은 창을 열리는 것으로 다룬다 @param {Element} n @param {boolean} [again] 같은 창을 다시 그린 것이면 움직이지 않는다 */
    function opened(n, again) {
        dropGhosts(body);      // 새 창이 뜨면 앞 창의 사본은 바로 치운다 — 클래스로 창을 찾는 코드가 사본을 집지 않게
        playIn(n);
        if (again) n.setAttribute('data-sgtr', 'on');
        watch(n);
    }
    /** 사본에 원래의 스크롤 자리를 옮긴다 — 읽던 자리에서 사라지게 */
    function keepScroll(from, to) {
        var a = from.querySelectorAll('*'), b = to.querySelectorAll('*');
        if (a.length === b.length) Array.prototype.forEach.call(a, function (e, i) { var y = scrolled.get(e); if (y) b[i].scrollTop = y; });
    }
    function onChildren(list) {
        if (!on()) return;
        var added = [], removed = [];
        list.forEach(function (m) {
            Array.prototype.forEach.call(m.removedNodes, function (n) { if (seen.has(n)) removed.push({ n: n, p: m.target, next: m.nextSibling }); });
            Array.prototype.forEach.call(m.addedNodes, function (n) { if (n.nodeType === 1 && n.isConnected) added.push(n); });
        });
        added.forEach(function (n) {
            if (n.matches(FIXED_ROOTS) && !seen.has(n)) seen.set(n, { shown: false });
            // 튜토리얼은 붙은 바로 뒤에 첫 화면을 그린다 — 다음 그림 차례에 본다
            if (n.id === 'sgt-root') { requestAnimationFrame(function () { if (n.isConnected && isPopup(n)) opened(n); }); return; }
            if (!isPopup(n)) { if (n.matches(FIXED_ROOTS)) watch(n); return; }
            // 같은 창을 떼고 바로 다시 붙인 것(내용만 새로 그림)은 움직이지 않는다
            var again = n.id && removed.some(function (r) { return r.n.id === n.id; });
            opened(n, again);
        });
        removed.forEach(function (r) {
            var st = seen.get(r.n), n = r.n;
            if (n.isConnected || !st || !st.shown || st.out || added.some(function (a) { return n.id && a.id === n.id; })) return;
            seen.delete(n);
            var g = ghostOf(n);
            Object.keys(st.look).forEach(function (k) { if (!g.style[k]) g.style[k] = st.look[k]; });
            g.setAttribute('data-sgtr', 'out');
            r.p.insertBefore(g, r.next && r.next.parentNode === r.p ? r.next : null);
            keepScroll(n, g);
            setTimeout(function () { if (g.parentNode) g.parentNode.removeChild(g); }, OUT_MS);
        });
    }

    // ========================================================================
    // 2. 목록 펼치고 접기 — 실제 높이로 늘고 준다
    // ========================================================================

    var FOLD = '.main-accordion-body, .alert-list, .marine-forecast-sub-body';
    /** 이 목록이 지금 펼쳐진 상태인가 — 각 목록이 쓰는 표시(collapsed / 부모의 open)를 읽는다 @returns {boolean} */
    function unfolded(el) {
        if (el.classList.contains('main-accordion-body')) return !el.classList.contains('collapsed');
        return !!el.parentElement && el.parentElement.classList.contains('open');
    }
    /**
     * 칸의 높이를 from → to 로 움직인다. 화면 아래로 넘치는 만큼은 재지 않는다 — 아주 긴 목록이 순식간에 펼쳐져 보이지 않게.
     * 예: slide(목록, 0, 800) @param {Element} el @param {number} from @param {number} to @param {boolean} [show] 숨겨진 칸을 움직이는 동안만 보이게
     */
    function slide(el, from, to, show) {
        var room = Math.max(120, window.innerHeight - el.getBoundingClientRect().top), a = Math.min(from, room), b = Math.min(to, room);
        if (Math.abs(a - b) < 2) return;
        if (el._sgtrAnim) el._sgtrAnim.cancel();
        var fold = from === 0 || to === 0, f = { maxHeight: a + 'px', overflow: 'hidden' }, t = { maxHeight: b + 'px', overflow: 'hidden' };
        if (fold) { var cs = getComputedStyle(el), z = from === 0 ? f : t; z.opacity = 0; z.paddingTop = z.paddingBottom = '0px'; if (from === 0) { t.opacity = 1; t.paddingTop = cs.paddingTop; t.paddingBottom = cs.paddingBottom; } else f.opacity = 1; }
        if (show) f.display = t.display = 'block';
        el._sgtrAnim = el.animate([f, t], { duration: IN_MS, easing: EASE });
    }
    var foldState = new WeakMap();
    function onFold(list) {
        var els = [];
        list.forEach(function (m) {
            var t = m.target;
            if (t.matches('.main-accordion-body')) els.push(t);
            else if (t.matches('.sea-section, .marine-forecast-sub-accordion')) {
                Array.prototype.forEach.call(t.children, function (c) { if (c.matches(FOLD)) els.push(c); });
            }
        });
        els.forEach(function (el) {
            var now = unfolded(el), was = foldState.has(el) ? foldState.get(el) : !now;
            foldState.set(el, now);
            if (now === was || !on() || !el.offsetParent) return;
            if (now) slide(el, 0, el.scrollHeight); else slide(el, el.scrollHeight, 0);
        });
    }
    /** 누른 뒤 내용이 바뀌어 키가 달라지는 칸 — 달라진 만큼 부드럽게 (브리핑 지역 고르기 · 뉴스 카드) */
    var RESIZE = '.news-card, #station-briefing-accordion-body';
    function watchResize(e) {
        var el = e.target.closest && e.target.closest(RESIZE);
        if (!el) return;
        var els = [el];
        if (el.matches('.news-card')) els = els.concat(Array.prototype.slice.call(document.querySelectorAll('.news-card.open')).filter(function (c) { return c !== el; }));   // 하나를 펼치면 펼쳐 둔 다른 카드가 접힌다
        var before = els.map(function (x) { return x.offsetHeight; });
        setTimeout(function () {
            els.forEach(function (x, i) {
                if (before[i] && x.offsetHeight && !(x._sgtrAnim && x._sgtrAnim.playState === 'running')) slide(x, before[i], x.offsetHeight);
            });
        }, 0);
    }
    /** 지방청 설정(⚙) 칸 — 목록 위에 끼워 넣고 떼어 내는 것을 늘고 줄게 한다. [연계] ← marine_forecast.js openOfficeSettingsPanel */
    function onPanel(list) {
        if (!on()) return;
        list.forEach(function (m) {
            var a = m.addedNodes[0], r = m.removedNodes[0];
            if (a && a.id === 'office-settings-panel') slide(a, 0, a.offsetHeight);
            if (r && r.id === 'office-settings-panel' && !r.isConnected && m.removedNodes.length === 1 && m.nextSibling && m.nextSibling.parentNode === m.target) {
                var g = ghostOf(r); m.target.insertBefore(g, m.nextSibling);
                slide(g, g.offsetHeight, 0);
                var drop = function () { if (g.parentNode) g.parentNode.removeChild(g); };
                if (g._sgtrAnim) g._sgtrAnim.onfinish = drop; else drop();
            }
        });
    }

    // ========================================================================
    // 3. 탭·화면 바꾸기 — 사람이 누른 것만, 브라우저의 View Transition 으로
    // ========================================================================

    var vtSeq = 0, replaying = false, running = null;     // running = 지금 돌고 있는 움직임
    function $(s) { return document.querySelector(s); }
    /** 같은 줄에서 active 인 것과 눌린 것의 앞뒤를 견준다 @returns {string} 'next' | 'prev' | ''(이미 고른 것) */
    function dirIn(btn, sel) {
        var l = Array.prototype.slice.call(btn.parentElement.querySelectorAll(sel)), a = l.findIndex(function (b) { return b.classList.contains('active'); }), i = l.indexOf(btn);
        return i === a ? '' : (i > a ? 'next' : 'prev');
    }
    /**
     * 눌린 것 → 어떻게 바꿀지. pane 은 옮겨 갈 칸(바뀌기 전·후 두 번 찾는다), keep 은 그 위에 그대로 있을 것.
     * page 가 있으면 화면 전체가 옮겨 간다. null 이면 움직이지 않는다.
     */
    var TAPS = [
        ['#bottom-tab-bar .tab-btn', function (b) { return { dir: dirIn(b, '.tab-btn'), page: true, mark: ['#bottom-tab-bar .tab-btn.active', 'top', 3] }; }],
        ['.bottom-sub-tabs .sub-tab-btn', function (b) {
            // 지도 화면끼리(해양안전 ↔ 해양생활)는 같은 지도 위라 서서히 겹친다
            if (b.closest('#weather-sub-tabs')) return { dir: dirIn(b, '.sub-tab-btn'), pane: '.tab-content.active', keep: ['.main-header', '#bottom-tab-bar', '#weather-sub-tabs', '.nrya-fab'] };
            return dirIn(b, '.sub-tab-btn') ? { dir: 'fade' } : null;
        }],
        ['.nhub-tab', function (b) { return { dir: dirIn(b, '.nhub-tab'), pane: '.nhub-panel.active', keep: ['.nhub-head', '#bottom-tab-bar', '.nrya-fab'], mark: ['.nhub-tab.active', 'bottom', 2] }; }],
        ['#news-dateline .news-dbtn, .news-end .news-dbtn, .news-empty .news-dbtn', function (b) {
            if (b.querySelector('.fa-calendar-days') || b.classList.contains('on')) return null;
            var next = b.querySelector('.fa-chevron-right') || b.closest('.rt');
            return { dir: next ? 'next' : 'prev', pane: '#news-list', keep: ['.nhub-head', '#bottom-tab-bar', '.nrya-fab'] };
        }],
        ['#mc-category-tabs .mc-cat-btn', function (b) {
            return { dir: dirIn(b, '.mc-cat-btn'), pane: '#marine-chart-section', keep: ['#marine-chart-section > .section-header-with-info', '#mc-category-tabs', '#bottom-tab-bar', '#weather-sub-tabs', '.nrya-fab'] };
        }],
        ['.settings-tab-btn', function (b) { return { dir: dirIn(b, '.settings-tab-btn'), pane: '#settings-modal .modal-body' }; }],
        ['#nryaChatProf, #nryaChatHist', function () { return { dir: 'next', pane: CHAT }; }],
        ['#nryaChatBack', function () { return { dir: 'prev', pane: CHAT }; }],
        ['.ocean-info-tab-btn', function (b) { return b.classList.contains('active') ? null : { dir: 'fade' }; }],
        ['#om-sidebar [data-om="view"], #om-root [data-om="off"]', function (b) { return b.getAttribute('aria-disabled') === 'true' ? null : { dir: 'fade' }; }]
    ];
    function CHAT() {
        return ['nryaProfPanel', 'nryaHistPanel', 'nryaChatBody'].map(function (id) { return document.getElementById(id); })
            .filter(function (e) { return e && e.offsetHeight; })[0] || null;
    }

    /**
     * 옮겨 가는 칸의 바탕을 재어 CSS 변수로 넣는다. 창 안의 칸이면 그 창의 색, 아니면 화면 바탕(body::before)을 자리 맞춰 깐다.
     * 예: 설정 창 안 → 창 색 · 뉴스 목록 → 화면 바탕 @param {Element} el 옮겨 갈 칸
     */
    function paintPane(el) {
        var bg, size = 'auto', pos = '0 0', card = el.closest('.modal-content, .nrya-chat');
        if (card) {
            var c = getComputedStyle(card);
            bg = c.backgroundImage === 'none' ? c.backgroundColor : c.backgroundImage;
        } else {
            var b = getComputedStyle(body, '::before'), r = el.getBoundingClientRect();
            bg = (b.backgroundImage === 'none' ? '' : b.backgroundImage + ', ') + 'linear-gradient(' + b.backgroundColor + ',' + b.backgroundColor + ')';
            size = window.innerWidth + 'px ' + window.innerHeight + 'px'; pos = -r.left + 'px ' + -r.top + 'px';
        }
        html.style.setProperty('--sgtr-bg', bg); html.style.setProperty('--sgtr-bg-size', size); html.style.setProperty('--sgtr-bg-pos', pos);
        html.setAttribute('data-sgtr-in', card ? 'card' : 'screen');
    }

    /**
     * 화면을 바꾸는 일을 움직임으로 감싼다.
     * 예: go({dir:'next', page:true}, function () { 탭 누르기 })
     * @param {Object} p 위 TAPS 의 답 @param {Function} change 실제로 화면을 바꾸는 일(반드시 한 번 불린다)
     */
    function go(p, change) {
        var my = ++vtSeq, named = [], mark = null, changed = false;
        var name = function (el, n) { if (el && el.offsetHeight) { el.style.viewTransitionName = n; named.push(el); } };
        var clear = function () { named.forEach(function (e) { e.style.viewTransitionName = ''; }); named = []; };
        var set = function () {
            if (p.page) { name($('#bottom-tab-bar'), 'sgtr-bar'); name($('.sub-tabs-visible'), 'sgtr-sub'); name($('.nrya-fab'), 'sgtr-fab'); return; }
            var pane = p.pane && (typeof p.pane === 'function' ? p.pane() : $(p.pane));
            if (pane) { name(pane, 'sgtr-pane'); if (changed === (p.dir === 'next')) paintPane(pane); }
            (p.keep || []).forEach(function (s, i) { name($(s), 'sgtr-keep' + i); });
        };
        var put = function () {
            var a = $(p.mark[0]); if (!a) return;
            var r = a.getBoundingClientRect(), h = p.mark[2];
            mark.style.cssText = 'left:' + r.left + 'px;width:' + r.width + 'px;height:' + h + 'px;top:' + (p.mark[1] === 'top' ? r.top : r.bottom - h) + 'px';
        };
        document.querySelectorAll('.sgtr-mark').forEach(function (m) { m.parentNode.removeChild(m); });
        html.setAttribute('data-sgtr-vt', p.dir);
        html.toggleAttribute('data-sgtr-page', !!p.page); html.toggleAttribute('data-sgtr-mark', !!p.mark);
        if (p.mark) { mark = document.createElement('div'); mark.className = 'sgtr-mark'; put(); body.appendChild(mark); }
        set();
        var end = function () {
            clear();
            if (mark && mark.parentNode) mark.parentNode.removeChild(mark);
            if (running === vt) running = null;
            if (my !== vtSeq) return;      // 그사이 다른 탭을 눌렀다 — 새 것이 치운다
            ['data-sgtr-vt', 'data-sgtr-page', 'data-sgtr-mark', 'data-sgtr-in'].forEach(function (a) { html.removeAttribute(a); });
            ['--sgtr-bg', '--sgtr-bg-size', '--sgtr-bg-pos'].forEach(function (a) { html.style.removeProperty(a); });
        };
        var vt = running = document.startViewTransition(function () { try { change(); } finally { changed = true; clear(); set(); if (mark) put(); } });
        var quiet = function () { /* 연달아 눌러 앞의 것이 건너뛰어진 것 — 화면은 이미 바뀌었다 */ };
        vt.ready.catch(quiet); if (vt.updateCallbackDone) vt.updateCallbackDone.catch(quiet);
        vt.finished.then(end, end);
    }
    /** 움직이는 중에 화면을 누르면 움직임을 바로 끝낸다 — 도는 동안에는 단추가 눌리지 않아(브라우저가 그림으로 바꿔 둔다) 빠른 누름을 잃는다 */
    function onDown() { if (running) running.skipTransition(); }
    function onTap(e) {
        if (replaying || !e.isTrusted || !on() || !e.target.closest) return;
        watchResize(e);
        // 튜토리얼이 떠 있으면 손대지 않는다(누름을 그쪽이 따로 본다)
        if (!document.startViewTransition || document.hidden || document.getElementById('sgt-root')) return;
        var btn = null, plan = null;
        for (var i = 0; i < TAPS.length && !btn; i++) { btn = e.target.closest(TAPS[i][0]); if (btn) plan = TAPS[i][1](btn); }
        if (!btn || btn.disabled || !plan || !plan.dir) return;
        if ((btn.dataset.blocked === 'true' || btn.classList.contains('feat-blocked')) && localStorage.getItem('seagnal_admin_mode') !== 'true') return;
        // 이 누름은 여기서 멈추고, 지금 화면을 찍은 뒤 같은 누름을 다시 보낸다
        e.preventDefault(); e.stopImmediatePropagation();
        var target = e.target, init = { bubbles: true, cancelable: true, composed: true, view: window, detail: 1, clientX: e.clientX, clientY: e.clientY };
        go(plan, function () { replaying = true; try { (target.isConnected ? target : btn).dispatchEvent(new MouseEvent('click', init)); } finally { replaying = false; } });
    }

    // ========================================================================
    // 4. 다른 파일이 직접 부르는 것
    // ========================================================================

    window.ScreenTransitions = {
        on: on,
        /**
         * 창 안의 단계를 옆으로 넘긴다 — 내용을 비우기 **직전에** 부른다. 창 크기도 이어서 바뀐다.
         * 예: step(card, 1) → 새 내용이 오른쪽에서 / step(card, -1) → 왼쪽에서
         * @param {HTMLElement} card @param {number} dir 1 | -1
         * [연계] ← onboarding/zone_setup.js _card() — 안내 → 바다 고르기 → 구역 고르기
         */
        step: function (card, dir) {
            if (!on() || !card.offsetHeight || !card.children.length) return;
            var h0 = card.offsetHeight, w = card.clientWidth, old = card.cloneNode(true);
            old.removeAttribute('id');
            old.querySelectorAll('[id]').forEach(function (e) { e.removeAttribute('id'); });
            old.removeAttribute('data-sgtr-card'); old.setAttribute('aria-hidden', 'true'); old.setAttribute('data-sgtr-old', '');
            Promise.resolve().then(function () {
                if (!card.isConnected || !card.offsetHeight) return;
                var kids = Array.prototype.slice.call(card.children), h1 = card.offsetHeight, opt = { duration: IN_MS, easing: EASE };
                old.style.cssText += ';position:absolute;inset:0;max-width:none;max-height:none;height:' + h0 + 'px;border-color:transparent;background:none;box-shadow:none;pointer-events:none;overflow:hidden';
                card.style.position = 'relative'; card.appendChild(old);
                card.animate([{ height: h0 + 'px', overflow: 'hidden' }, { height: h1 + 'px', overflow: 'hidden' }], opt);
                kids.forEach(function (k) { k.animate([{ transform: 'translateX(' + dir * w + 'px)' }, { transform: 'none' }], opt); });
                old.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateX(' + -dir * w * 0.28 + 'px)', opacity: 0 }], opt).onfinish = function () { if (old.parentNode) old.parentNode.removeChild(old); };
            });
        },
        /**
         * display 로 숨기는 목록을 펼치거나 접는다. 예: fold(목록, false) → 숨김 상태로 바꾸고 줄어드는 모습만 보인다
         * @param {HTMLElement} el @param {boolean} open @returns {boolean} 맡았으면 true(움직임을 못 쓰는 화면이면 false — 부른 쪽이 원래 방식으로)
         * [연계] ← core/config.js slideDown · slideUp (바다 안 구역 묶음)
         */
        fold: function (el, open) {
            if (!on()) return false;
            el.style.opacity = '';
            if (open) { el.style.display = 'block'; slide(el, 0, el.scrollHeight); return true; }
            var h = el.scrollHeight;
            el.style.display = 'none'; slide(el, h, 0, true);
            return true;
        },
        /** 시작한 때부터 지금까지의 진행(0~1). 예: progress(performance.now()) → 0 · 0.42초 뒤 → 1 @param {number} t0 @returns {number} [연계] ← ocean_overlay.js 색칠 층의 진하기 */
        progress: function (t0) { if (!on()) return 1; var t = Math.min(1, Math.max(0, (performance.now() - t0) / IN_MS)); return 1 - Math.pow(1 - t, 3); },
        /**
         * 지도 그림층이 처음 켜질 때, 그림을 다 받은 순간부터 서서히 보이게 한다.
         * @param {ol.layer.Image} layer @param {ol.source.Image} src @param {number} to 원래 진하기 [연계] ← shrt_forecast_layer.js(천기) · vsby_forecast_layer.js(시정예측) buildOrUpdateLayer
         */
        fadeInLayer: function (layer, src, to) {
            if (!on()) return;
            layer.setOpacity(0);
            var started = false, me = this, run = function () {
                if (started) return; started = true;
                var t0 = performance.now();
                (function f() { var k = me.progress(t0); layer.setOpacity(to * k); if (k < 1) requestAnimationFrame(f); })();
            };
            src.on(['imageloadend', 'imageloaderror'], run);
            setTimeout(run, 4000);      // 신호를 놓쳐도 층이 안 보이는 채로 남지 않게
        }
    };

    // ========================================================================
    // 5. 붙이기
    // ========================================================================

    syncOn();
    if (reduce.addEventListener) reduce.addEventListener('change', syncOn);
    new MutationObserver(syncOn).observe(body, { attributes: true, attributeFilter: ['class'] });
    document.querySelectorAll(FIXED_ROOTS).forEach(function (el) { seen.set(el, { shown: getComputedStyle(el).display !== 'none' }); watch(el); });
    var childObs = new MutationObserver(onChildren);
    [body, document.getElementById('ocean-map-section')].forEach(function (el) { if (el) childObs.observe(el, { childList: true }); });
    document.querySelectorAll(FOLD).forEach(function (el) { foldState.set(el, unfolded(el)); });
    var foldHost = document.getElementById('weather-alert-section');
    if (foldHost) new MutationObserver(onFold).observe(foldHost, { subtree: true, attributes: true, attributeFilter: ['class'] });
    var panelHost = document.getElementById('marine-forecast-content');
    if (panelHost) new MutationObserver(onPanel).observe(panelHost, { childList: true });
    document.addEventListener('scroll', function (e) { if (e.target.closest && e.target.closest('[data-sgtr]')) scrolled.set(e.target, e.target.scrollTop); }, { capture: true, passive: true });
    ['pointerdown', 'touchstart'].forEach(function (t) { document.addEventListener(t, onDown, { capture: true, passive: true }); });
    document.addEventListener('click', onTap, true);
})();
