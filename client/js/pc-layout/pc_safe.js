/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_safe.js
 * 역할  : PC 화면 — 왼쪽 막대 「안전」 탭(body.pcx-safe)만의 동작. (설계: PC화면_시안_설계기록_안전.md 6-2 · 6-3 · 10-2)
 *         ① 왼쪽 메뉴 맨 위에 해역 단추(전체 · 동해 · 서해 · 남해 · 제주)를 넣는다.
 *            누르면 지도가 그 해역의 「…앞바다」로 옮겨 가고, 오른쪽 목록(위험예측 · 출입통제 · 관제구역)은 그 해역 것만 남는다.
 *            목록이 없는 화면(처음 화면 · 항행경보 · 위험지형 · 갯벌 · 사고이력)에서는 지도만 옮긴다. 「전체」는 전국 보기.
 *            안전 탭 안에서는 메뉴를 바꿔도 고른 해역이 남고, 안전 탭을 떠나면 「전체」로 돌아간다.
 *         ② 고른 줄(또는 사고이력의 [선박] [인명])을 한 번 더 누르면 그 화면이 꺼진다 — 지도 위 띠와 [끄기]가 없어졌기 때문.
 *         ③ 지도에서 누른 것의 상세 정보를 말풍선 · 가운데 창 대신 오른쪽 칸(#pcx-safe-detail)에 보여 준다 — 항행경보 · 위험지형 · 사고이력 · 갯벌.
 *            글만 있는 것(항행경보 창 · 위험지형 글 말풍선 · 사고 말풍선)은 내용을 옮겨 적고, 단추가 있는 것(위험지형 조석 곡선 · 갯벌 지점 창)은
 *            창 자체를 칸 안으로 옮겨 온다(닫히면 제자리로). 누른 마커에는 테두리(.pcx-safe-ring)를 두른다 — 다른 것을 누르거나 닫으면 풀린다.
 *         ④ 사고이력을 끄면(다른 메뉴로 바꾸거나 안전 탭을 떠나도) 남아 있던 사고 말풍선과 펼쳐 둔 「필터 선택」을 닫는다.
 *         ⑤ 오른쪽 안내의 글을 안전 탭에 맞춘다 — 「왼쪽 메뉴」 줄 · 갯벌 화면의 큰 안내.
 *         ⑥ PC 화면에서는 지도의 CCTV 층을 끈다(이것만 안전 탭 밖에서도 — PC 화면 전체). PC 에서는 CCTV 를 왼쪽 막대 「CCTV」 탭(pc_cctv.js)에서 본다.
 *            휴대폰 화면에서 켠 채 PC 화면으로 들어오면 그때 끄고, PC 화면인 동안 다른 길로 켜져도 다시 끈다. 메뉴의 CCTV 줄은 pc_safe.css §9 가 감춘다.
 * ----------------------------------------------------------------------------
 * [지키는 것 — pc_layout.js 와 같다]
 *  · PC 화면이 꺼져 있거나 「안전」 탭이 아니면 아무것도 하지 않는다.
 *  · 저장하지 않는다(고른 해역은 이 파일의 변수에만 있다).
 *  · 앱 파일을 고치지 않고, 앱 단추를 대신 누르지 않는다. 화면을 끌 때는 앱이 내놓은 함수 window.OceanMenu.closeView() 만 부른다
 *    (지도 위 띠의 [끄기] · 왼쪽 막대 「안전」이 부르는 것과 같은 함수).
 *    ③ ④ 에서 쓰는 것도 앱이 내놓은 것뿐이다: 지도의 말풍선 객체(ol.Overlay — getPosition · setPosition(undefined) · 'change:position') ·
 *    window.closeSeagnalModal()(가운데 창 닫기) · 필터 줄의 열림 표시(#accident-filter-bar.om-open — ocean_menu.js _syncFilterHead 와 같은 세 줄).
 *    ⑥ 에서 쓰는 것은 window.oceanCctv.isActive() · setActive(false)(ocean-map/cctv/ocean_cctv.js 가 내놓은 함수 — 스위치가 부르는 것과 같다).
 *    끌 때 앱이 「끔」을 기기에 적어 두는 것은 앱 스스로의 동작이다(그래서 휴대폰 화면으로 돌아가도 꺼져 있다 — 사용자 2026-12-11 공통-1 가).
 *  · 서버에 보내는 것이 없다. 해역 경계는 PcPlace.ready() 가 이미 받아 두는 것(GET /api/warn-zones)을 같이 쓴다.
 * [연계]
 *  - 읽는 것 : window.PcLayout.isOn()(pc_layout.js) · body.pcx-safe(pc_shell.js 가 켜고 끈다) ·
 *              window.OceanMenu.state().view · closeView()(ocean-map/menu/ocean_menu.js) ·
 *              window.PcPlace.ready · isReady · features · nameOf · zoneInfo(pc_place.js) · window.getOceanMap()(ocean-map/map/ocean_map.js)
 *  - 알리는 곳 : window.PcSpotList.setRegion(해역)(pc_spot_list.js — 오른쪽 목록을 그 해역 것만으로)
 *  - 그리는 곳 : #om-sidebar .om-body 안, .om-folders 앞에 .pcx-safe-rg 를 한 번 넣는다 · 모양은 pc_safe.css §2 · pc_shell.css §3(.pcx-seg)
 *                body 에 #pcx-safe-detail 을 한 번 넣는다(pc_safe.css §7) · 지도에 테두리 말풍선(.pcx-safe-ring) 하나
 *  - 지켜보는 것 : 지도의 말풍선들(marine-life/safety/hazard_rocks.js .hazard-rock-popup · accident_info.js .accident-popup ·
 *                ocean-map/layers/tide_field.js #mudflat-popup) · 가운데 창 #seagnal-custom-modal(navigational_warning.js 가 .navwarn-detail-scroll 를 붙인 것만) ·
 *                오른쪽 안내 #pc-side-hint(pc_layout.js 가 만든 글 두 곳을 안전 탭에서만 바꿔 적고, 떠나면 되돌린다)
 * [로드 순서] pc_spot_list.js · pc_shell.js · pc_place.js 다음
 * ============================================================================
 */
(function () {
    'use strict';

    var REGIONS = ['', '동해', '서해', '남해', '제주'];          // '' = 전체
    var ALL_VIEW = { lon: 127.8, lat: 35.9, zoom: 7 };            // 「전체」를 눌렀을 때의 전국 보기
    var FIT_PAD = [40, 40, 40, 40];

    var _rg = '';            // 고른 해역('' = 전체)
    var _box = null;         // .pcx-safe-rg
    var _wasSafe = false;    // 바로 앞에 「안전」 탭이었는가
    var _ext = {};           // 해역 → 「…앞바다」 구역을 모두 품는 범위(한 번 구하면 적어 둔다)
    var _asking = false;

    var KIND = { navw: '항행경보', bubble: '위험지형', tide: '위험지형', acc: '사고이력', mud: '갯벌 수위 예측' };
    var HINT_MENU = '줄을 눌러 지도에 보기 · 한 번 더 누르면 끄기';                                   // 11-17 — 「왼쪽 메뉴」 줄
    var HINT_MUD = '지도에서 보고 싶은 곳을 누르면<br>그곳으로 확대되어 갯벌이 표시됩니다';          // 갯벌 화면의 큰 안내(이 화면은 상세 칸이 아니라 확대가 먼저다)
    var _dock = null;        // #pcx-safe-detail
    var _dockKind = '';      // 지금 칸에 있는 것('' = 없음)
    var _dockOv = null;      // 그 말풍선(ol.Overlay). 항행경보는 null
    var _moved = null;       // 칸 안으로 옮겨 온 창(닫히면 _pcxHome 으로 되돌린다)
    var _ring = null;        // 누른 마커의 테두리(ol.Overlay)
    var _hooked = [];        // 지켜보는 말풍선들
    var _ovMap = null;       // 말풍선 목록을 지켜보기 시작한 지도
    var _navModal = null;    // 칸에 옮겨 적은 항행경보 창
    var _lastView = '';      // 바로 앞에 보던 화면(안전 탭이 아니면 '')

    function _on() { return !!(window.PcLayout && typeof window.PcLayout.isOn === 'function' && window.PcLayout.isOn()); }
    function _safe() { return _on() && document.body.classList.contains('pcx-safe'); }
    function _place() { return window.PcPlace || null; }
    function _zonesReady() { var P = _place(); return !!(P && P.isReady()); }
    function _still() { try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } }

    // ── ① 해역 단추 ─────────────────────────────────────────────────────────

    /** 왼쪽 메뉴에 해역 단추 줄을 한 번 넣는다. 메뉴가 아직 없으면 null(다음 번에 다시) */
    function _ensureBox() {
        if (_box && document.body.contains(_box)) return _box;
        var body = document.querySelector('#om-sidebar .om-body'), folders = body && body.querySelector('.om-folders');
        if (!folders) return null;
        _box = document.createElement('div');
        _box.className = 'pcx-safe-rg';
        _box.innerHTML = '<div class="pcx-seg wait" role="group" aria-label="해역">' + REGIONS.map(function (r) {
            return '<button type="button" data-rg="' + r + '" aria-pressed="' + (r === _rg) + '"' + (r === _rg ? ' class="on"' : '') + '>' + (r || '전체') + '</button>';
        }).join('') + '</div>';
        _box.addEventListener('click', function (e) {
            var b = e.target && e.target.closest ? e.target.closest('[data-rg]') : null;
            if (!b || !_safe()) return;
            var r = b.getAttribute('data-rg') || '';
            if (r && !_zonesReady()) return;                  // 경계 자료가 아직 없으면 해역을 가릴 수 없다
            _set(r, true);
        });
        body.insertBefore(_box, folders);
        return _box;
    }

    /** 단추의 켜짐 표시 · 받는 중 표시를 지금 상태로 */
    function _paintSeg() {
        if (!_box) return;
        var seg = _box.querySelector('.pcx-seg'), btns = _box.querySelectorAll('[data-rg]');
        if (seg) seg.classList.toggle('wait', !_zonesReady());
        for (var i = 0; i < btns.length; i++) {
            var on = (btns[i].getAttribute('data-rg') || '') === _rg;
            btns[i].classList.toggle('on', on);
            btns[i].setAttribute('aria-pressed', String(on));
        }
    }

    /** 해역 경계 자료를 받아 둔다(이미 있으면 바로). 오면 단추를 누를 수 있게 한다 */
    function _askZones() {
        var P = _place();
        if (!P || P.isReady() || _asking) return;
        _asking = true;
        P.ready().then(function () { _asking = false; _paintSeg(); }, function () { _asking = false; });
    }

    /**
     * 해역을 고른다. 예: _set('동해', true) → 단추 「동해」에 불 · 목록은 동해 것만 · 지도는 동해 앞바다로
     * @param {string} r    '' · 동해 · 서해 · 남해 · 제주
     * @param {boolean} move 지도도 옮길지(안전 탭을 떠나며 「전체」로 되돌릴 때는 옮기지 않는다)
     */
    function _set(r, move) {
        _rg = r || '';
        _paintSeg();
        if (window.PcSpotList && typeof window.PcSpotList.setRegion === 'function') window.PcSpotList.setRegion(_rg);
        if (move) _fit(_rg);
    }

    /** 그 해역의 「…앞바다」 특보 구역을 모두 품는 범위(지도 좌표). 없으면 null */
    function _extentOf(r) {
        if (_ext[r]) return _ext[r];
        var P = _place(), out = null;
        if (!P || !P.isReady() || typeof ol === 'undefined') return null;
        P.features().forEach(function (f) {
            var n = P.nameOf(f), g = f.getGeometry();
            if (!g || !/앞바다$/.test(n) || P.zoneInfo(n).region !== r) return;
            out = out ? ol.extent.extend(out, g.getExtent()) : g.getExtent().slice();
        });
        if (out) _ext[r] = out;
        return out;
    }

    /** 지도를 그 해역으로(「전체」는 전국 보기로) 옮긴다 */
    function _fit(r) {
        var map = typeof window.getOceanMap === 'function' ? window.getOceanMap() : null;
        if (!map || typeof ol === 'undefined') return;
        var size = map.getSize(), view = map.getView(), ms = _still() ? 0 : 250;
        if (!view || !size || !size[0] || !size[1]) return;
        if (!r) { view.animate({ center: ol.proj.fromLonLat([ALL_VIEW.lon, ALL_VIEW.lat]), zoom: ALL_VIEW.zoom, duration: ms }); return; }
        var ext = _extentOf(r);
        if (ext) view.fit(ext, { padding: FIT_PAD, duration: ms });
    }

    // ── ② 고른 줄을 한 번 더 누르면 끄기 ─────────────────────────────────────

    /**
     * 메뉴가 누름을 받기 전에 먼저 본다. 지금 보고 있는 화면의 줄(또는 [선박] [인명])을 다시 눌렀으면
     * 앱이 그 화면을 다시 여는 대신 닫게 한다. 그 밖의 누름은 건드리지 않고 그대로 흘려보낸다.
     */
    function _onMenuClick(e) {
        if (!_safe() || !e.target || !e.target.closest) return;
        var el = e.target.closest('[data-om="view"][data-id]');
        if (!el || !el.closest('#om-sidebar') || el.getAttribute('aria-disabled') === 'true') return;
        var M = window.OceanMenu;
        if (!M || typeof M.state !== 'function' || typeof M.closeView !== 'function') return;
        var st = M.state();
        if (!st || !st.view || st.view !== el.getAttribute('data-id')) return;
        e.stopPropagation();
        e.preventDefault();
        M.closeView();
    }

    // ── ③ 상세 정보를 오른쪽 칸에 ───────────────────────────────────────────

    function _map() { return typeof window.getOceanMap === 'function' ? window.getOceanMap() : null; }
    function _esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

    /** 오른쪽 칸의 상세 상자를 한 번 만든다 */
    function _ensureDock() {
        if (_dock) return _dock;
        _dock = document.createElement('aside');
        _dock.id = 'pcx-safe-detail';
        _dock.hidden = true;
        _dock.setAttribute('aria-label', '상세 정보');
        _dock.innerHTML = '<div class="pcx-sd-head"><span class="pcx-sd-kind"></span><span class="pcx-sd-title"></span>' +
            '<button type="button" class="pcx-sd-x">닫기</button></div><div class="pcx-sd-body"></div>';
        _dock.querySelector('.pcx-sd-x').addEventListener('click', _closeDock);
        document.body.appendChild(_dock);
        return _dock;
    }

    /** 옮겨 온 창이 있으면 지도의 제자리로 돌려놓는다 */
    function _restoreMoved() {
        var el = _moved;
        _moved = null;
        if (!el) return;
        var home = el._pcxHome;
        el._pcxHome = null;
        if (home && el.parentNode !== home) home.appendChild(el);
    }

    /**
     * 칸에 상세를 띄운다. 예: _showDock('acc', '충돌', '<div class="row">…</div>', 말풍선) / _showDock('tide', '', '', 말풍선, 창)
     * @param {string} kind   KIND 의 열쇠
     * @param {string} title  제목(옮겨 온 창은 제 머리를 쓰므로 '')
     * @param {string} html   옮겨 적을 내용(앱이 만든 글 그대로)
     * @param {ol.Overlay} [ov] 그 말풍선(닫기 · 테두리 자리에 쓴다)
     * @param {HTMLElement} [el] 칸 안으로 옮겨 올 창
     */
    function _showDock(kind, title, html, ov, el) {
        var d = _ensureDock(), body = d.querySelector('.pcx-sd-body');
        _restoreMoved();
        d.querySelector('.pcx-sd-kind').textContent = KIND[kind] || '';
        d.querySelector('.pcx-sd-title').textContent = title || '';
        d.classList.toggle('moved', !!el);
        body.innerHTML = el ? '' : html;
        if (el) { el._pcxHome = el.parentNode; body.appendChild(el); _moved = el; }
        body.scrollTop = 0;
        _dockKind = kind;
        _dockOv = ov || null;
        d.hidden = false;
        _setRing(ov && kind !== 'mud' ? ov.getPosition() : null);     // 갯벌은 앱이 누른 자리에 핀을 꽂는다
    }

    /** 칸을 비운다(앱의 말풍선 · 창은 건드리지 않는다) */
    function _hideDock() {
        _restoreMoved();
        _dockKind = '';
        _dockOv = null;
        _setRing(null);
        if (!_dock) return;
        _dock.hidden = true;
        _dock.querySelector('.pcx-sd-body').innerHTML = '';
    }

    /** [닫기]를 눌렀을 때 — 칸을 비우고, 감춰 둔 앱의 말풍선 · 창도 닫는다 */
    function _closeDock() {
        var kind = _dockKind, ov = _dockOv;
        _hideDock();
        if (kind === 'navw') { if (typeof window.closeSeagnalModal === 'function') window.closeSeagnalModal(); }
        else if (ov) ov.setPosition(undefined);
    }

    /** 누른 마커에 테두리를 두른다. pos 가 없으면 걷는다 */
    function _setRing(pos) {
        var map = _map();
        if (!map || typeof ol === 'undefined') return;
        if (!_ring) {
            if (!pos) return;
            var el = document.createElement('div');
            el.className = 'pcx-safe-ring';
            _ring = new ol.Overlay({ element: el, positioning: 'center-center', stopEvent: false });
            map.addOverlay(_ring);
        }
        _ring.setPosition(pos || undefined);
    }

    function _kindOf(el) {
        if (!el || !el.classList) return '';
        if (el.classList.contains('rock-tide-popup')) return 'tide';
        if (el.classList.contains('hazard-rock-popup')) return 'bubble';
        if (el.classList.contains('accident-popup')) return 'acc';
        if (el.classList.contains('mudflat-popup')) return 'mud';
        return '';
    }

    /** 지도의 말풍선 가운데 우리가 아는 것(위험지형 · 사고이력 · 갯벌)의 자리 바뀜을 지켜본다. 말풍선은 처음 누를 때 생기므로 새로 생기는 것도 본다 */
    function _hookOverlays() {
        var map = _map();
        if (!map || typeof map.getOverlays !== 'function') return;
        var col = map.getOverlays();
        if (_ovMap !== map) { _ovMap = map; col.on('add', function (e) { _hookOne(e.element); }); }
        col.getArray().forEach(_hookOne);
    }
    function _hookOne(ov) {
        if (!ov || typeof ov.getElement !== 'function' || _hooked.indexOf(ov) >= 0) return;
        var kind = _kindOf(ov.getElement());
        if (!kind) return;
        _hooked.push(ov);
        ov.on('change:position', function () { _onOv(ov, kind); });
    }

    /** 말풍선이 뜨거나(자리가 생김) 닫혔을 때(자리가 없어짐). 앱은 내용을 먼저 넣고 자리를 정하므로 이때 내용을 읽으면 된다(조석 곡선 · 갯벌 창은 창째 옮겨 오므로 순서와 상관없다) */
    function _onOv(ov, kind) {
        var pos = ov.getPosition(), el = ov.getElement();
        if (!pos) { if (_dockOv === ov) _hideDock(); return; }
        if (!_safe() || !el) return;
        if (kind === 'tide' || kind === 'mud') { _showDock(kind, '', '', ov, el); return; }
        if (kind === 'acc') {
            if (el.querySelector('button, a, input')) return;         // 검수용 단추가 든 말풍선은 옮겨 적으면 못 누른다 — 그대로 둔다(감춰져 있으므로 드문 경우)
            var title = '사고 정보', rows = el.querySelectorAll('.row');
            for (var i = 0; i < rows.length; i++) {
                var sp = rows[i].querySelectorAll('span');
                if (sp.length === 2 && sp[0].textContent === '사고유형') title = sp[1].textContent;
            }
            _showDock('acc', title, el.innerHTML, ov);
            return;
        }
        // 위험지형의 글 말풍선 — 한 곳이면 글 한 줄, 겹친 곳이면 번호 매긴 여러 줄
        var lines = [], kids = el.children;
        if (kids.length) { for (var k = 0; k < kids.length; k++) lines.push(kids[k].textContent); } else lines.push(el.textContent);
        _showDock('bubble', lines.length === 1 ? lines[0].split(' · ')[0] : '겹친 지점 ' + lines.length + '곳',
            lines.map(function (t) { return '<div class="pcx-sd-line">' + _esc(t) + '</div>'; }).join(''), ov);
    }

    /** 가운데 창이 생기거나 없어졌을 때 — 항행경보의 창이면(안전 탭) 내용을 칸에 옮겨 적는다. 창 자체는 pc_safe.css §7 이 감춘다 */
    function _onBodyKids() {
        var m = document.getElementById('seagnal-custom-modal');
        var nav = !!(m && !m.classList.contains('fade-out') && m.querySelector('.navwarn-detail-scroll'));
        if (nav && _safe()) {
            if (m === _navModal) return;
            _navModal = m;
            var t = m.querySelector('.seagnal-modal-title'), msg = m.querySelector('.seagnal-modal-message');
            _showDock('navw', t ? t.textContent : '', msg ? msg.innerHTML : '');
            return;
        }
        _navModal = null;
        if (_dockKind === 'navw') _hideDock();
    }

    // ── ④ 보던 화면이 바뀔 때 치우기 · ⑤ 안내 글 ─────────────────────────────

    function _viewNow() {
        var M = window.OceanMenu;
        try { var st = M && typeof M.state === 'function' ? M.state() : null; return (st && st.view) || ''; } catch (e) { return ''; }
    }
    function _isAcc(v) { return v === 'accShip' || v === 'accPerson'; }

    /** 사고이력의 펼쳐 둔 「필터 선택」을 접는다 — ocean_menu.js _syncFilterHead 가 하는 세 가지와 같다 */
    function _closeAccFilter() {
        var bar = document.getElementById('accident-filter-bar'), head = document.getElementById('om-acc-filter-head');
        if (bar) bar.classList.remove('om-open');
        if (head) head.setAttribute('aria-expanded', 'false');
        document.body.classList.remove('om-filter-open');
    }

    /** 오른쪽 안내의 글 두 곳을 안전 탭에 맞게 적는다(떠나면 pc_layout.js 가 적어 둔 글로 되돌린다) */
    function _paintHint() {
        var side = document.getElementById('pc-side-hint');
        if (!side) return;
        var safe = _safe();
        var span = side.querySelector('.pc-hint-keys li:last-child span');
        if (span) {
            if (span._pcxOld == null) span._pcxOld = span.textContent;
            var t = safe ? HINT_MENU : span._pcxOld;
            if (span.textContent !== t) span.textContent = t;
        }
        var p = side.querySelector('p.pc-hint-view');
        if (p) {
            if (p._pcxOld == null) p._pcxOld = p.innerHTML;
            var mud = safe && _viewNow() === 'mud';
            if (mud !== !!p._pcxMud) { p._pcxMud = mud; p.innerHTML = mud ? HINT_MUD : p._pcxOld; }
        }
    }

    /** 보던 화면이 바뀌었으면(끔 · 다른 메뉴 · 안전 탭을 떠남) 앞 화면의 상세를 치운다 */
    function _viewCheck() {
        var v = _safe() ? _viewNow() : '';
        _paintHint();
        if (v === _lastView) return;
        var prev = _lastView;
        _lastView = v;
        if (_dockKind) {
            var kind = _dockKind, ov = _dockOv;
            _hideDock();
            // 감춰 둔 것이 남아 있으면 다른 화면에서 불쑥 보인다 — 함께 닫는다
            if (kind === 'navw') { if (typeof window.closeSeagnalModal === 'function') window.closeSeagnalModal(); }
            else if (kind === 'bubble' && ov && ov.getPosition()) ov.setPosition(undefined);
        }
        if (_isAcc(prev)) {
            _hooked.forEach(function (ov) { if (_kindOf(ov.getElement()) === 'acc' && ov.getPosition()) ov.setPosition(undefined); });   // 11-14 — 남는 사고 말풍선
            if (!_isAcc(v)) _closeAccFilter();
        }
    }

    var _vt1 = 0, _vt2 = 0;
    /** 메뉴 · 왼쪽 막대를 누른 뒤 화면이 바뀌었는지 본다(앱이 화면을 바꾸는 데 걸리는 시간을 두 번에 나눠 기다린다) */
    function _viewCheckSoon() {
        clearTimeout(_vt1); clearTimeout(_vt2);
        _vt1 = setTimeout(_viewCheck, 200);
        _vt2 = setTimeout(_viewCheck, 1200);
    }
    function _onAnyClick(e) {
        if (!_on() || !e.target || !e.target.closest) return;
        if (e.target.closest('#om-sidebar, #pcx-rail')) _viewCheckSoon();
    }

    // ── 켜고 끄는 신호 ──────────────────────────────────────────────────────

    // ── ⑥ PC 화면에서는 지도 CCTV 층을 끈다 (사용자 2026-12-11 공통-1 가 · 공통-8 · 공통-9 가) ─────────────────────
    /**
     * PC 화면이고 지도 CCTV 층이 켜져 있으면 끈다. 예: 휴대폰 화면에서 CCTV 를 켠 채 PC 화면으로 들어옴 → 꺼짐(카메라 창이 떠 있었으면 앱이 함께 닫는다)
     * 앱 단추를 누르지 않고 앱이 내놓은 window.oceanCctv.setActive(false) 를 부른다. 지도가 아직 없으면 앱이 아무것도 하지 않으므로,
     * 지도가 생겨 앱이 지난번 「켬」을 되살리는 순간(body.ocean-cctv-on 이 붙는다)에 다시 불려 그때 끈다.
     * [연계] ← body class 지켜보기(아래) · _sync / → ocean_cctv.js _setCctvActive
     */
    function _cctvOff() {
        var C = window.oceanCctv;
        if (!_on() || !C || typeof C.isActive !== 'function' || typeof C.setActive !== 'function') return;
        try { if (C.isActive()) C.setActive(false); } catch (e) { /* 앱 쪽이 바뀌어 던지면 그대로 둔다 — 줄은 CSS 가 감춘다 */ }
    }

    /** 지금 상태(PC 화면 · 「안전」 탭)에 맞춘다 */
    function _sync() {
        _cctvOff();
        var safe = _safe();
        if (safe) { _ensureBox(); _askZones(); _paintSeg(); _hookOverlays(); }
        if (_box && _box.hidden === safe) _box.hidden = !safe;
        _viewCheck();
        if (safe === _wasSafe) return;
        _wasSafe = safe;
        if (!safe && _rg) _set('', false);                    // 안전 탭을 떠나면 「전체」로(지도는 그대로 둔다)
        // 띠 자리만큼 지도의 위치가 달라지므로(pc_safe.css §1) 지도가 크기를 다시 재게 한다
        if (_on()) setTimeout(function () { try { window.dispatchEvent(new Event('resize')); } catch (e2) { /* 다음 화면 전환 때 맞춰진다 */ } }, 60);
    }

    var _t = 0;
    document.addEventListener('DOMContentLoaded', function () {
        document.addEventListener('click', _onMenuClick, true);
        document.addEventListener('click', _onAnyClick, true);
        new MutationObserver(_onBodyKids).observe(document.body, { childList: true });
        // CCTV 는 켜진 것이 한 번도 그려지지 않게 그 자리에서 끈다(나머지는 조금 모아서)
        new MutationObserver(function () { _cctvOff(); clearTimeout(_t); _t = setTimeout(_sync, 60); })
            .observe(document.body, { attributes: true, attributeFilter: ['class'] });
        _sync();
    });

    /** 점검용 창구 */
    window.PcSafe = { region: function () { return _rg; }, sync: _sync };
})();
