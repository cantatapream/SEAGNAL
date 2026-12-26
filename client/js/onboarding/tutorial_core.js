/**
 * ============================================================================
 * 파일명: client/js/onboarding/tutorial_core.js
 * 역할  : 첫 실행 튜토리얼의 「엔진」. 실제 앱 화면 위에 어두운 덮개를 씌우고, 눌러야 할 곳만
 *         구멍을 내어 노란 테두리로 알려 준 뒤, 사용자가 그 진짜 단추를 누르면 다음 단계로 넘긴다.
 *         단계 내용(무엇을 어디서 누르게 할지)은 tutorial_zone.js · tutorial_steps.js 가 넣는다.
 * ----------------------------------------------------------------------------
 * [사용자 확정 2026-12-11 — 원문] (전체는 tutorial.design.md §1)
 *  「사진으로 반영될게 아니라 실제 화면을 기반으로 움직여야해 모든 과정이.」
 *  「이어서 - 이어서할 때 이전까지 어디까지 진행했었다라고 하는게 좋겠어.」
 *  「텍스트를 전체적으로 어절단위로 끊어주고」
 *  「일단 제대로 작동하는지 보기 위해 해양종합정보 탭을 10회 5초이내 눌러야 인덱스페이지에서 작동하도록 해줘.」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : core/backbutton.js(window.PopupStack — 뒤로가기로 닫기), core/app_init.js(FontSizeManager — 글자 크기는
 *                    rem 으로 따라간다)
 *  - 서버 API      : 없음
 *  - 마크업        : index2.html 설정 창 #settings-tutorial-btn [튜토리얼 다시하기] · #settings-zone-map-btn [지도에서 고르기]
 *                    (하단 탭 10번 숨은 진입은 2026-12-13 사용자 「숨은 진입(탭 10번)을 지울지 - 지우자.」로 지웠다)
 *  - 나를 쓰는 곳  : onboarding/tutorial_zone.js · tutorial_steps.js 가 window.SeagnalTutorial.add() 로 단계를 넣는다
 * [로드 순서] ocean-map/menu/ocean_menu.js · onboarding/zone_setup.js 다음 · tutorial_zone.js · tutorial_steps.js 이전 — 순서 변경 금지
 * ============================================================================
 */
(function () {
    'use strict';
    if (window.__SEAGNAL_PAGE !== 'index2') return;

    var LS_KEY = 'seagnal_tutorial_v1';          // { step:'단계 id', done:true|false, at:시각 }
    // 묶음 순서 — 말풍선 위 진행 막대 · [건너뛰기](다음 묶음으로) · 「조석 확인 3/11」이 같이 쓴다. 번호는 보일 묶음만 세어 붙인다(_groupsNow).
    // 'push'(② 특보 알림)는 알림 허용을 물어야 하는 기기에서만 보인다 — 나머지 기기는 3칸(사용자 2026-12-13 「1-추천대로」).
    // 사용자 2026-12-13: 「현재 3단계에서 4단계로」 · 셋째 칸 이름 「조석 확인이 좋겠는데 ?」
    var _GROUPS = [['zone', '관심해역'], ['push', '특보 알림'], ['tide', '조석 확인'], ['wx', '해양기상정보']];
    var Z = 2147483000;                           // 앱의 어떤 창보다 위

    var _steps = [];        // 전체 단계(순서대로)
    var _idx = -1;          // 지금 단계 번호(-1 = 안 돌고 있음)
    var _root = null;       // 덮개 뿌리
    var _els = null;        // { dim:[4], ring, bubble, full }
    var _raf = 0;           // 대상 추적 루프
    var _cleanup = [];      // 이번 단계가 건 리스너·타이머 치우기
    var _ctx = null;        // 단계에 넘기는 도구 상자
    var _data = {};         // 단계끼리 주고받는 값(고른 곳 좌표 등)
    var _untilHit = false;  // 이번 단계의 until 이 이미 참이 됐는가(다음으로 넘기는 것을 한 번만)
    // 새 전체 화면이 뜬 직후 잠깐 누름을 무시할 시각. 없으면: 단추를 두 번 빨리 누를 때 둘째 누름이 다음 화면의
    // 같은 자리 단추를 눌러 안내 화면을 건너뛰거나(「반드시 허용」 안내 없이 시스템 창) 결과 화면을 건너뛴다(검토 2026-12-13).
    var _tapGuardUntil = 0;
    var TAP_GUARD_MS = 450;

    // ------------------------------------------------------------------
    // [저장] 어디까지 했나
    // ------------------------------------------------------------------

    /**
     * 저장해 둔 진행 상황을 읽는다. 예: { step:'tide-switch', done:false }
     * @returns {Object} 없거나 깨졌으면 {}
     * [연계] ← start(이어서 물어보기) · → localStorage seagnal_tutorial_v1
     */
    function _load() {
        try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {}; } catch (e) { return {}; }
    }

    /**
     * 진행 상황을 저장한다. 예: _save({ step:'tide-switch' })
     * @param {Object} patch - 바꿀 값
     * [연계] ← _go(단계가 바뀔 때마다) · stop
     */
    function _save(patch) {
        try {
            var cur = _load();
            Object.keys(patch).forEach(function (k) { cur[k] = patch[k]; });
            cur.at = Date.now();
            localStorage.setItem(LS_KEY, JSON.stringify(cur));
        } catch (e) { /* 저장 못 해도 튜토리얼은 계속된다 — 다음에 처음부터 시작할 뿐 */ }
    }

    // ------------------------------------------------------------------
    // [화면] 덮개 · 구멍 · 말풍선
    // ------------------------------------------------------------------

    /**
     * 튜토리얼 전용 CSS 를 한 번만 넣는다. 글자는 rem 이라 앱의 글자 크기 설정을 따라간다.
     * [연계] ← _build
     */
    function _css() {
        if (document.getElementById('sgt-css')) return;
        var s = document.createElement('style');
        s.id = 'sgt-css';
        s.textContent = [
            '#sgt-root,#sgt-root *{box-sizing:border-box;word-break:keep-all;overflow-wrap:break-word}',
            '#sgt-root{position:fixed;inset:0;z-index:' + Z + ';pointer-events:none;font-family:inherit}',
            '.sgt-dim{position:fixed;background:rgba(3,8,20,.72);pointer-events:auto}',
            '.sgt-ring{position:fixed;border:2.5px solid #ffd54a;border-radius:12px;pointer-events:none;animation:sgt-ring 1.6s infinite}',
            '@keyframes sgt-ring{0%{box-shadow:0 0 0 0 rgba(255,213,74,.75)}100%{box-shadow:0 0 0 16px rgba(255,213,74,0)}}',
            '.sgt-bubble{position:fixed;left:12px;right:12px;max-width:520px;margin:0 auto;background:#fff;color:#0f172a;border-radius:16px;',
            ' padding:14px 16px 12px;box-shadow:0 12px 32px rgba(0,0,0,.35);pointer-events:auto;display:flex;flex-direction:column;gap:8px}',
            '.sgt-bubble.sgt-compact{padding:10px 12px;gap:6px}',
            '.sgt-prog{display:flex;gap:8px}.sgt-prog>div{flex:1;display:flex;flex-direction:column;gap:4px;font-size:min(.68rem,2.8vw);white-space:nowrap;letter-spacing:-.02em;color:#64748b}',
            '.sgt-prog i{display:block;height:4px;border-radius:2px;background:#e2e8f0}',
            '.sgt-prog .on{color:#1d4ed8;font-weight:700}.sgt-prog .on i{background:#448aff}.sgt-prog .past i{background:rgba(68,138,255,.35)}',
            // 어두운 전체 화면(② 특보 알림 카드) 안의 진행 막대
            '.sgt-card .sgt-prog>div{color:#94a3b8}.sgt-card .sgt-prog i{background:rgba(255,255,255,.14)}.sgt-card .sgt-prog .on{color:#e2e8f0}',
            '.sgt-meta{display:flex;justify-content:space-between;gap:8px;font-size:.75rem;font-weight:700}',
            '.sgt-meta .c{color:#1d4ed8}.sgt-meta .h{color:#b45309}',
            '.sgt-h{margin:0;font-size:1.15rem;line-height:1.35;font-weight:800;color:#0f172a}',
            '.sgt-compact .sgt-h{font-size:.95rem}',
            '.sgt-p{margin:0;font-size:.875rem;line-height:1.6;color:#334155}',
            '.sgt-compact .sgt-p{font-size:.78rem;line-height:1.45}',
            '.sgt-row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding-top:2px}',
            '.sgt-btns{display:flex;gap:8px;margin-left:auto}',
            '.sgt-b{font:inherit;font-size:.875rem;border:0;border-radius:10px;padding:10px 14px;background:#f1f5f9;color:#334155}',
            '.sgt-b.pri{background:#2563eb;color:#fff;font-weight:700;padding:10px 18px}',
            '.sgt-b.txt{background:none;color:#64748b;font-size:.8rem;padding:10px 4px}',
            '.sgt-b:disabled{opacity:.45}',
            '.sgt-full{position:fixed;left:0;right:0;bottom:0;top:env(safe-area-inset-top,0px);background:#0b1426;color:#e2e8f0;pointer-events:auto;display:flex;flex-direction:column;overflow:auto;',
            ' padding:14px 14px calc(env(safe-area-inset-bottom,0px) + 14px)}',   // 위쪽 상태표시줄 자리는 덮지 않는다(top 을 그만큼 내렸다)
            '.sgt-card{background:#1c2338;border:1px solid rgba(255,255,255,.12);border-radius:18px;padding:20px 18px;display:flex;flex-direction:column;gap:12px;',
            ' margin:auto 0;color:#e2e8f0}',
            '.sgt-card h1{margin:0;font-size:1.4rem;line-height:1.35;font-weight:800;color:#fff}',
            '.sgt-card p{margin:0;font-size:.875rem;line-height:1.6;color:#cbd5e1}',
            '.sgt-big{display:block;width:100%;font:inherit;font-size:1rem;font-weight:700;color:#fff;background:#448aff;border:0;border-radius:12px;padding:14px 0}',
            '.sgt-big.ghost{background:none;border:1px solid rgba(255,255,255,.16);color:#cbd5e1;font-weight:400}',
            '.sgt-big:disabled{opacity:.45}'
        ].join('\n');
        document.head.appendChild(s);
    }

    /**
     * 덮개 뼈대를 만든다 — 어두운 판 4장(위·아래·왼·오른, 가운데가 구멍) + 노란 테두리 + 말풍선 + 전체 화면 칸.
     * 구멍은 진짜로 뚫려 있어, 그 안의 실제 단추·지도를 사용자가 직접 누른다.
     * [연계] ← start
     */
    function _build() {
        _css();
        _root = document.createElement('div');
        _root.id = 'sgt-root';
        _els = { dim: [], ring: null, bubble: null, full: null, lock: null };
        for (var i = 0; i < 4; i++) {
            var d = document.createElement('div');
            d.className = 'sgt-dim';
            _root.appendChild(d);
            _els.dim.push(d);
        }
        _els.lock = document.createElement('div'); _els.lock.style.cssText = 'position:fixed;pointer-events:auto;display:none'; _root.appendChild(_els.lock);
        _els.ring = document.createElement('div'); _els.ring.className = 'sgt-ring'; _root.appendChild(_els.ring);
        _els.bubble = document.createElement('div'); _els.bubble.className = 'sgt-bubble'; _root.appendChild(_els.bubble);
        _els.full = document.createElement('div'); _els.full.className = 'sgt-full'; _root.appendChild(_els.full);
        // 잡는 단계(capture)에서 막아야 화면 안 단추의 처리와 root.onclick 이 둘 다 안 돈다. pointer-events 로 막으면 뒤의 앱 화면이 눌린다.
        _els.full.addEventListener('click', function (e) {
            if (Date.now() < _tapGuardUntil) { e.stopPropagation(); e.preventDefault(); }
        }, true);
        document.body.appendChild(_root);
    }

    /**
     * 단계의 대상(실제 화면의 단추나 지도 위 자리)을 화면 좌표 사각형으로 바꾼다.
     * 예: 단추 요소 → {x:275,y:54,w:111,h:54} / 대상이 없거나 안 보이면 null
     * @param {Object} step - 단계
     * @returns {{x:number,y:number,w:number,h:number}|null}
     * [연계] ← _track
     */
    function _rectOf(step) {
        var t = null;
        try { t = typeof step.target === 'function' ? step.target(_ctx) : null; } catch (e) { t = null; }
        if (!t) return null;
        if (t.getBoundingClientRect) {
            var r = t.getBoundingClientRect();
            if (r.width < 2 || r.height < 2) return null;
            t = { x: r.left, y: r.top, w: r.width, h: r.height };
        }
        var pad = step.pad == null ? 4 : step.pad;
        return { x: t.x - pad, y: t.y - pad, w: t.w + pad * 2, h: t.h + pad * 2 };
    }

    /**
     * 덮개·테두리·말풍선을 지금 대상 위치에 맞춘다. 화면이 움직여도 따라가도록 매 프레임 부른다
     * (옛 튜토리얼의 교훈 L-328 — 대상이 밀리면 테두리가 엉뚱한 곳에 남았다).
     * [연계] ← _show(단계 시작) → requestAnimationFrame 으로 자기 자신
     */
    function _track() {
        if (_idx < 0) return;
        var step = _steps[_idx];
        // until: 「시트가 열렸다」처럼 화면이 그 상태가 되면 다음으로(지도 위처럼 단추가 아닌 곳을 누르게 할 때)
        if (step.until && !_untilHit) {
            var ok = false;
            try { ok = !!step.until(_ctx); } catch (e) { ok = false; }
            if (ok) { _untilHit = true; setTimeout(function () { if (_steps[_idx] === step) api.next(); }, step.delay || 350); }
        }
        var W = window.innerWidth, H = window.innerHeight;
        var r = step.full ? null : _rectOf(step);
        var dim = _els.dim, show = !step.full && !step.noDim;
        var st = _safeTop();      // 휴대폰 상태표시줄 자리 — 어두운 판이 거기까지 올라가지 않게(사용자 2026-12-12 「상단 상태표시줄까지 침범」)
        if (r && show) {
            _place(dim[0], 0, st, W, Math.max(0, r.y - st));
            _place(dim[1], 0, r.y + r.h, W, Math.max(0, H - r.y - r.h));
            _place(dim[2], 0, r.y, Math.max(0, r.x), r.h);
            _place(dim[3], r.x + r.w, r.y, Math.max(0, W - r.x - r.w), r.h);
        } else {
            _place(dim[0], 0, st, W, show ? H - st : 0);
            _place(dim[1], 0, 0, 0, 0); _place(dim[2], 0, 0, 0, 0); _place(dim[3], 0, 0, 0, 0);
        }
        if (r && !step.noRing) {
            _place(_els.ring, r.x, r.y, r.w, r.h);
            _els.ring.style.borderRadius = step.round ? '999px' : '12px';
            _els.ring.style.display = '';
        } else { _els.ring.style.display = 'none'; }
        // lock: 구멍 안을 「보기만」 하게 막는다(창 안의 다른 단추를 눌러 화면이 딴 데로 가지 않게)
        if (r && (typeof step.lock === 'function' ? _txt(step.lock) : step.lock)) { _place(_els.lock, r.x, r.y, r.w, r.h); _els.lock.style.display = ''; } else { _els.lock.style.display = 'none'; }
        // 말풍선: 대상의 아래에 자리가 넉넉하면 아래, 아니면 위. 대상이 없으면 아래쪽.
        if (!step.full) {
            var bh = _els.bubble.offsetHeight || 160, top;
            if (step.dock === 'top') top = 12 + _safeTop();
            else if (step.dock === 'bottom' || !r) top = H - bh - 12 - _safeBottom();
            else if (H - (r.y + r.h) > bh + 24) top = r.y + r.h + 12;
            else if (r.y > bh + 24) top = r.y - bh - 12;
            else top = H - bh - 12 - _safeBottom();
            // 자리를 정해 줬어도(dock) 말풍선이 강조 대상을 덮으면 반대쪽으로 — 글자 「크게」에서 말풍선이 길어져
            // ☆ 단추 윗부분을 가렸다(2026-12-12 실측 46×14). 반대쪽도 덮이면(화면을 다 차지한 창) 그대로 둔다.
            if (r && step.dock) {
                var hit = function (t) { return t < r.y + r.h && t + bh > r.y; };
                var other = step.dock === 'top' ? H - bh - 12 - _safeBottom() : 12 + _safeTop();
                if (hit(top) && !hit(other)) top = other;
            }
            _els.bubble.style.top = Math.max(8, top) + 'px';
        }
        _raf = requestAnimationFrame(_track);
    }

    /** 요소를 화면 좌표에 놓는다. 예: _place(el, 0, 0, 390, 100)  [연계] ← _track */
    function _place(el, x, y, w, h) {
        el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.width = w + 'px'; el.style.height = h + 'px';
    }

    /** 화면 아래 안전 영역(홈 막대) 높이(px). 못 재면 0  [연계] ← _track */
    function _safeBottom() { return _probe('bottom'); }
    /** 화면 위 안전 영역(노치) 높이(px). 못 재면 0  [연계] ← _track */
    function _safeTop() { return _probe('top'); }
    var _probeEl = null;
    /**
     * env(safe-area-inset-*) 값을 px 로 잰다. 예: _probe('bottom') → 34
     * @param {string} side - 'top' | 'bottom'
     * @returns {number}
     * [연계] ← _safeTop · _safeBottom
     */
    function _probe(side) {
        try {
            if (!_probeEl) {
                _probeEl = document.createElement('div');
                _probeEl.style.cssText = 'position:fixed;left:0;top:0;width:0;visibility:hidden;pointer-events:none;' +
                    'padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
                document.body.appendChild(_probeEl);
            }
            var cs = getComputedStyle(_probeEl);
            return parseFloat(side === 'top' ? cs.paddingTop : cs.paddingBottom) || 0;
        } catch (e) { return 0; }
    }

    /**
     * 지금 보일 묶음과 번호. 예: 알림을 물은 기기 → [['zone','1 관심해역'],['push','2 특보 알림'],['tide','3 조석 확인'],['wx','4 해양기상정보']]
     *   물을 필요 없는 기기(이미 허용·브라우저·알림 없음) → [['zone','1 관심해역'],['tide','2 조석 확인'],['wx','3 해양기상정보']]
     * @returns {Array<Array<string>>}
     * [연계] ← _renderBubble · api.progHtml / _data.pushNeed 는 tutorial_zone.js 의 zone-done·push-start 가 정한다(이번 실행에서만 — 조석·기상으로 바로 이어 하면 아무도 정하지 않아 3칸이다. ② 는 이미 지난 뒤라 묻지 않는다)
     *   _data.pushShown — 이번 실행에서 ② 를 보였다(push-start). 허용을 마친 뒤 [이전]으로 돌아갔다 와도 4칸이 3칸으로 줄지 않게(검토 2026-12-13)
     */
    function _groupsNow() {
        return _GROUPS.filter(function (g) { return g[0] !== 'push' || _data.pushNeed || _data.pushShown; })
            .map(function (g, i) { return [g[0], (i + 1) + ' ' + g[1]]; });
    }

    /**
     * 진행 막대 HTML. 예: _progHtml('tide') → '<div class="sgt-prog"><div class="past"><i></i>1 관심해역</div>…</div>'
     * @param {string} group - 지금 묶음 id   @returns {string} 그 묶음이 보일 표에 없으면 ''
     * [연계] ← _renderBubble(말풍선) · api.progHtml(② 특보 알림의 전체 화면 — tutorial_zone.js)
     */
    function _progHtml(group) {
        var groups = _groupsNow(), gi = -1;
        groups.forEach(function (g, i) { if (g[0] === group) gi = i; });
        if (gi < 0) return '';
        return '<div class="sgt-prog">' + groups.map(function (g, i) {
            return '<div class="' + (i === gi ? 'on' : (i < gi ? 'past' : '')) + '"><i></i>' + g[1] + '</div>';
        }).join('') + '</div>';
    }

    /**
     * 말풍선 안을 그린다 — 진행 막대 · 「조석 확인 3/11」 · 제목 · 설명 · [건너뛰기][이전][다음].
     * @param {Object} step - 단계
     * [연계] ← _show
     */
    function _renderBubble(step) {
        var b = _els.bubble;
        b.className = 'sgt-bubble' + (step.compact ? ' sgt-compact' : '');
        var html = step.compact ? '' : _progHtml(step.group);
        var pos = _posInGroup(step), adv = _adv(step), nextLabel = _txt(step.nextLabel);
        html += '<div class="sgt-meta"><span class="c">' + (pos ? pos : (step.tag || '')) + '</span><span class="h">' + _txt(step.hint) + '</span></div>';
        var body = _txt(step.body);
        html += '<h2 class="sgt-h">' + _txt(step.title) + '</h2>';
        if (body) html += '<p class="sgt-p">' + body + '</p>';
        html += '<div class="sgt-row">' + (step.noSkip ? '' : '<button class="sgt-b txt" data-a="skip">건너뛰기</button>') +
            '<div class="sgt-btns">' + (_idx > 0 && !step.noPrev ? '<button class="sgt-b" data-a="prev">이전</button>' : '') +
            (step.actions || []).map(function (a, i) { return '<button class="sgt-b" data-a="act" data-i="' + i + '">' + a.label + '</button>'; }).join('') +
            ((adv === 'click' || step.until) && !nextLabel ? '' : '<button class="sgt-b pri" data-a="next">' + (nextLabel || '다음') + '</button>') +
            '</div></div>';
        b.innerHTML = html;    // 고정 글만 넣는다(서버에서 온 값은 단계가 esc 해서 넘긴다)
        b.onclick = function (e) {
            var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
            if (a === 'skip') api.skip();
            else if (a === 'prev') api.prev();
            else if (a === 'next') { if (typeof step.onNext === 'function') step.onNext(_ctx); else api.next(); }
            else if (a === 'act') { step.actions[+e.target.getAttribute('data-i')].fn(_ctx); }
        };
    }

    /** 이 단계가 「진짜 단추를 누르면 넘어가는」 단계인가. advance 는 'click' 이거나 그것을 돌려주는 함수.  [연계] ← _renderBubble · _show */
    function _adv(step) { return typeof step.advance === 'function' ? _txt(step.advance) : step.advance; }
    /** 글 또는 글을 만드는 함수 → 글. 예: _txt(function(){ return '지금 2곳'; }) → '지금 2곳'  [연계] ← _renderBubble · resumeText */
    function _txt(v) { try { return typeof v === 'function' ? v(_ctx) : (v || ''); } catch (e) { return ''; } }

    /**
     * 「조석 확인 3/11」처럼 같은 묶음 안에서 몇 번째인지 만든다(묶음 이름은 _GROUPS 와 같다).
     * @param {Object} step
     * @returns {string} 묶음이 없으면 ''
     * [연계] ← _renderBubble · resumeText
     */
    function _posInGroup(step) {
        var name = ''; _GROUPS.forEach(function (g) { if (g[0] === step.group) name = g[1]; });
        if (!name) return '';
        var same = _steps.filter(function (s) { return s.group === step.group; });
        return name + ' ' + (same.indexOf(step) + 1) + '/' + same.length;
    }

    // ------------------------------------------------------------------
    // [진행]
    // ------------------------------------------------------------------

    /**
     * n 번째 단계를 보여 준다. 앞 단계가 건 것들을 치우고, 새 단계의 준비(enter)가 끝난 뒤 그린다.
     * @param {number} n - 단계 번호
     * [연계] ← next · prev · skip · start
     */
    function _go(n) {
        if (!_root || n < 0 || n >= _steps.length) return;      // 닫힌 뒤에 늦게 온 호출(기다리던 단계의 뒤처리 등)은 버린다
        var prev = _steps[_idx];
        _cleanup.splice(0).forEach(function (f) { try { f(); } catch (e) { /* 치우다 난 오류는 다음 단계와 무관 */ } });
        if (prev && typeof prev.leave === 'function') { try { prev.leave(_ctx); } catch (e) { /* 위와 같음 */ } }
        cancelAnimationFrame(_raf);
        _idx = n;
        var step = _steps[n];
        // [통계 2026-12-14] 어느 대목까지 왔는지 서버에 알린다(폰마다 대목당 한 번 — shared/utils/app_events.js). 「지도에서 고르기」(only)는 튜토리얼이 아니라 알리지 않는다.
        try { if (!_data.only && window.SeagnalAppEvents) window.SeagnalAppEvents.onboard(step.group || '', step.id); }
        catch (e) { console.warn('[튜토리얼] 통계 알림 실패 — 튜토리얼은 그대로 간다', e); }
        if (!step.noSave && !_data.only) _save({ step: step.id, done: false });      // 「이어서 할까요」 화면 자체는 진행으로 적지 않는다(적으면 다음에 그 화면만 되풀이된다)
        _els.bubble.style.display = 'none'; _els.full.style.display = 'none'; _els.full.innerHTML = '';
        var token = n;
        Promise.resolve().then(function () { return typeof step.enter === 'function' ? step.enter(_ctx) : null; })
            .catch(function (e) { console.warn('[튜토리얼] 단계 준비 실패', step.id, e); })
            .then(function () { if (_idx === token && _root) _show(step); });
    }

    /**
     * 준비가 끝난 단계를 화면에 그린다. 전체 화면 단계(full)면 단계가 직접 그리고, 아니면 구멍 + 말풍선.
     * 「눌러서 넘어가는」 단계는 진짜 단추가 눌리는 것을 지켜보다가 다음으로 넘긴다.
     * @param {Object} step
     * [연계] ← _go
     */
    function _show(step) {
        _untilHit = false;
        if (step.full) {
            _els.full.style.display = '';
            _els.full.style.background = step.clear ? 'transparent' : '';   // clear: 뒤의 실제 화면이 보이게(글자 크기 고르기)
            _els.full.style.pointerEvents = step.clear ? 'none' : '';
            step.render(_els.full, _ctx);
            _tapGuardUntil = Date.now() + TAP_GUARD_MS;
        } else {
            _els.bubble.style.display = '';
            _renderBubble(step);
            if (_adv(step) === 'click') {
                var onClick = function (e) {
                    var el = null;
                    try { el = (step.clickTarget || step.target)(_ctx); } catch (err) { el = null; }
                    if (el && el.contains && el.contains(e.target)) setTimeout(function () { if (_steps[_idx] === step) api.next(); }, step.delay || 350);
                };
                document.addEventListener('click', onClick, true);
                _cleanup.push(function () { document.removeEventListener('click', onClick, true); });
            }
        }
        _track();
    }

    var api = {
        /**
         * 단계를 등록한다(파일이 로드되는 순서 = 단계 순서). 예: SeagnalTutorial.add([{ id:'tide-tab', … }])
         * @param {Array<Object>} steps - 단계들. 키는 tutorial.design.md §3 표 참고
         * [연계] ← tutorial_zone.js · tutorial_steps.js
         */
        add: function (steps) { steps.forEach(function (s) { _steps.push(s); }); },

        /**
         * 튜토리얼을 연다. 하던 것이 있으면 「이어서 할까요」부터 보여 준다.
         * @param {Object} [opts] - { fresh:true } 면 묻지 않고 처음부터
         * [연계] ← 설정 창 단추(_bindSettingsBtns) · tutorial_zone.js 저절로 열기 · 콘솔 window.SeagnalTutorial.start()
         */
        start: function (opts) {
            if (_root || !_steps.length) return;
            _build();
            _data = {};
            // only:'zone' = 설정 창의 [지도에서 고르기] — 관심해역 묶음만 하고 닫는다(진행 기록은 건드리지 않는다)
            _data.only = (opts && opts.only) || null;
            _data.firstRun = !!(opts && opts.firstRun);      // 앱 첫 실행 때 저절로 열린 것인가(알림 허용을 튜토리얼이 대신 묻는다 — tutorial_zone.js)
            _ctx = {
                next: api.next, prev: api.prev, goto: api.goto, stop: api.stop, data: _data, resumeText: api.resumeText,
                onLeave: function (f) { _cleanup.push(f); },
                redraw: function () { if (_idx >= 0 && !_steps[_idx].full) _renderBubble(_steps[_idx]); },   // 말풍선 글을 다시 그린다(「지금 2곳」처럼 바뀌는 글)
                // 다음에 이어서 할 때도 필요한 값(고른 곳의 좌표 등)을 휴대폰에 남긴다 / 읽는다
                remember: function (k, v) { var m = _load().mem || {}; m[k] = v; _save({ mem: m }); },
                recall: function (k) { return (_load().mem || {})[k]; }
            };
            try { if (window.PopupStack && window.PopupStack.push) window.PopupStack.push('sgt-root', function () { api.stop(); }); } catch (e) { /* 뒤로가기 등록 실패 — [건너뛰기]로 닫을 수 있다 */ }
            var saved = _load();
            var at = (!opts || !opts.fresh) && saved.step && !saved.done ? api.indexOf(saved.step) : -1;
            _data.resumeAt = at > 0 ? at : -1;
            if (at > 0) {       // 이어서 = 그 묶음의 첫 단계부터(가운데 단계는 앞 단계가 만든 화면 상태에 기대기 때문)
                var g = _steps[at].group, first = at;
                if (g) for (var i = 0; i < _steps.length; i++) { if (_steps[i].group === g && !_steps[i].noResume) { first = i; break; } }
                _data.resumeTo = _steps[first].id;
            }
            _go(_data.only === 'zone' ? api.indexOf('zone-find') : (at > 0 ? api.indexOf('resume') : 0));
        },

        /**
         * 튜토리얼을 닫는다(어디까지 했는지는 남는다 — 다음에 이어서).
         * @param {boolean} [finished] - 끝까지 마쳤으면 true(다음에 이어서 묻지 않는다)
         * @param {boolean} [force] - true 면 「닫기 전에 보여 줄 화면」(api.beforeClose)을 거치지 않고 바로 닫는다
         * [연계] ← 마지막 단계 · 뒤로가기 · [나중에 할게요]
         */
        stop: function (finished, force) {
            if (!_root) return;
            // 닫기 전에 꼭 보여 줄 화면이 있으면 그리로 먼저 간다(예: 알림 허용을 아직 묻지 않았다). 그 화면이 끝나면 force 로 닫는다.
            if (!force && typeof api.beforeClose === 'function') {
                var bid = null;
                try { bid = api.beforeClose(_ctx, !!finished); } catch (e) { console.warn('[튜토리얼] 닫기 전 확인 실패', e); bid = null; }
                var bn = bid ? api.indexOf(bid) : -1;
                if (bn >= 0 && bn !== _idx) {
                    _data.closeFinished = !!finished;
                    // 뒤로가기로 왔으면 닫기 등록이 이미 빠졌다 — 다시 걸어 둔다(단추로 왔으면 빼고 다시 거는 셈)
                    try { if (window.PopupStack && window.PopupStack.remove && window.PopupStack.push) { window.PopupStack.remove('sgt-root'); window.PopupStack.push('sgt-root', function () { api.stop(); }); } } catch (e) { /* 뒤로가기 등록 실패 — 화면의 단추로 닫을 수 있다 */ }
                    _go(bn); return;
                }
            }
            var cur = _steps[_idx];
            _cleanup.splice(0).forEach(function (f) { try { f(); } catch (e) { /* 닫는 중 — 무시 */ } });
            if (cur && typeof cur.leave === 'function') { try { cur.leave(_ctx); } catch (e) { /* 닫는 중 — 무시 */ } }
            _steps.forEach(function (s) { if (typeof s.restore === 'function') { try { s.restore(_ctx); } catch (e) { /* 되돌리기는 단계마다 따로 — 하나가 실패해도 나머지는 한다 */ } } });
            cancelAnimationFrame(_raf);
            if (finished) _save({ done: true });
            try { if (window.PopupStack && window.PopupStack.remove) window.PopupStack.remove('sgt-root'); } catch (e) { /* 이미 빠졌다 */ }
            _root.remove(); _root = null; _els = null; _idx = -1;
        },

        /** 다음 단계로. 마지막이면 닫는다.  [연계] ← 말풍선 [다음] · 단계가 직접 */
        next: function () { if (_idx + 1 >= _steps.length) api.stop(true); else _go(_idx + 1); },
        /** 앞 단계로(「이어서」 안내 화면은 건너뛴다).  [연계] ← 말풍선 [이전] */
        prev: function () {
            var n = _idx - 1;
            while (n > 0 && _steps[n].skipOnPrev) n--;
            _go(Math.max(0, n));
        },
        /** id 로 단계를 찾아 간다. 예: goto('tide-tab')  [연계] ← 단계가 직접(갈림길) */
        goto: function (id) { var n = api.indexOf(id); if (n >= 0) _go(n); },
        /**
         * [건너뛰기] — 지금 묶음만 넘기고 다음 묶음의 첫 단계로 간다(관심해역 → 특보 알림 → 조석 확인 → 해양기상정보 → 마침). 특보 알림 화면에는 [건너뛰기]가 없다(사용자 「2-추천대로하자」).
         * 예: 조석 확인 3/11 에서 누르면 → 해양기상정보 첫 단계(wx-menu) · 해양기상정보에서 → 마침(done) · 묶음 밖(환영 등)에서 → 마침
         * [연계] ← 말풍선 / 묶음 순서는 _GROUPS(말풍선 위 진행 막대와 같은 표)
         * [왜] 사용자 2026-12-13 「말풍선 [건너뛰기]를 묶음 단위로 바꿀지 - 묶음단위로 하는게 좋겠어.」 — 전에는 어디서 눌러도 마침으로 갔다.
         *   묶음만 하는 길(only)에서는 그 묶음이 전부라 닫는다.
         */
        skip: function () {
            var g = _idx >= 0 ? _steps[_idx].group : null, gi = -1, n = -1;
            if (g && _data.only) { api.stop(); return; }
            _GROUPS.forEach(function (x, i) { if (x[0] === g) gi = i; });
            if (gi >= 0) for (var k = gi + 1; k < _GROUPS.length && n < 0; k++) {
                for (var i = 0; i < _steps.length; i++) { if (_steps[i].group === _GROUPS[k][0] && !_steps[i].noResume) { n = i; break; } }
            }
            if (n < 0) n = api.indexOf('done');
            if (n >= 0 && n !== _idx) _go(n); else api.stop();
        },
        /**
         * 진행 막대 HTML(전체 화면 카드에 넣는다). 예: progHtml('push') → 4칸 막대, 둘째 칸이 지금
         * @param {string} group @returns {string}  [연계] ← tutorial_zone.js 의 ② 특보 알림 화면들 / → _progHtml
         */
        progHtml: function (group) { return _progHtml(group); },
        /** 단계 id → 번호. 없으면 -1  [연계] ← start · goto */
        indexOf: function (id) { for (var i = 0; i < _steps.length; i++) if (_steps[i].id === id) return i; return -1; },
        /** 지금 열려 있는가  [연계] ← 시험 · 다른 파일 */
        isActive: function () { return !!_root; },
        /** 지금 단계 id (안 돌면 null)  [연계] ← 시험 */
        current: function () { return _idx >= 0 ? _steps[_idx].id : null; },
        /**
         * 「지난번엔 ○○까지 하셨어요」에 넣을 글. 예: '조석 확인 3/11 — 「조석」 스위치 켜기'
         * @returns {string}
         * [연계] ← tutorial_steps.js 의 resume 단계
         */
        resumeText: function () {
            var s = _steps[_data.resumeAt];
            if (!s) return '';
            var t = _txt(s.title);
            return (_posInGroup(s) || '') + (t ? ' — ' + String(t).replace(/<[^>]+>/g, '') : '');
        },
        /** 저장해 둔 진행 상황(시험·점검용)  [연계] ← 시험 */
        saved: _load
    };
    window.SeagnalTutorial = api;

    // ------------------------------------------------------------------
    // [설정 창 단추] [튜토리얼 다시하기] · [지도에서 고르기] — 사용자가 눌러야 열린다
    // ------------------------------------------------------------------

    /**
     * 설정 창의 두 단추를 듣는다 — 설정 창을 닫고 튜토리얼을 연다(지도에서 고르기는 관심해역 묶음만).
     * 문서(document)에 걸어 두므로 설정 창이 다시 그려져도 계속 듣는다.
     * [연계] → api.start · index2.html #settings-tutorial-btn · #settings-zone-map-btn
     * [지운 것] 하단 「해양종합정보」 탭 5초 안 10번 숨은 진입 — 시험 기간용 문이었다. 사용자 2026-12-13 「지우자.」
     */
    function _bindSettingsBtns() {
        document.addEventListener('click', function (e) {
            if (_root) return;
            // 설정 창의 두 단추(index2.html #settings-tutorial-btn · #settings-zone-map-btn) — 설정 창을 닫고 연다
            var sb = e.target && e.target.closest ? e.target.closest('#settings-tutorial-btn, #settings-zone-map-btn') : null;
            if (!sb) return;
            if (typeof window.closeSettingsModal === 'function') window.closeSettingsModal();
            api.start(sb.id === 'settings-zone-map-btn' ? { fresh: true, only: 'zone' } : { fresh: true });
        }, true);
    }
    _bindSettingsBtns();
})();
