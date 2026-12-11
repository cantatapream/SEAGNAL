/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_spot_list.js
 * 역할  : PC 화면 — 왼쪽 메뉴의 [보기]로 지도 화면을 볼 때, 오른쪽 빈 칸에 그 화면의 「전체 목록」을 보여 준다.
 *         휴대폰은 지도를 손가락으로 찾아 눌러야 하지만, PC 는 칸이 넓으니 목록 + 지도를 함께 쓴다.
 *         · 해양생활 : 바다낚시 · 서핑 · 스킨스쿠버 · 갯벌체험 · 해수욕 — 지수 좋은 순
 *         · 해양안전 : 위험예측(연안 위험지수 높은 순) · 출입통제·낚시금지 · 관제구역·항로
 *         · 이름 검색 · 종류/등급별 거르기
 *         · 해역 거르기(안전 목록만) — 「안전」 탭 왼쪽 메뉴의 해역 단추(pc_safe.js)가 setRegion('동해') 로 알려 주면 그 해역 것만 남긴다
 *         · 줄에 마우스를 올리면 지도에서 그 자리에 고리가 뜬다
 *         · 줄을 누르면 지도가 그곳으로 가고, 지도에서 그 자리를 누른 것과 똑같이 상세 창이 열린다
 *         · 지도에서 누르면 목록에서도 그 줄이 표시된다(이름을 알 수 있는 화면만)
 * ----------------------------------------------------------------------------
 * [지키는 것 — pc_layout.js 와 같다]
 *  · PC 화면이 꺼져 있으면 아무것도 하지 않는다(window.PcLayout.isOn()).
 *  · 저장하지 않는다(localStorage·URL 등에 쓰지 않는다).
 *  · 각 화면의 파일을 고치지 않는다. 지도(OpenLayers)의 feature 를 읽기만 하고, 줄을 누르면 사용자가 지도에서
 *    그 자리를 누른 것과 같은 지도 이벤트(생활 지도 'singleclick' · 해양종합정보 지도 'click')를 보낸다 — 그래서 상세 창·선택 표시·
 *    사용량 집계가 지도를 직접 누른 때와 똑같다(사용자가 직접 고른 곳이므로 집계가 새는 것이 아니다).
 * [연계]
 *  - 읽는 것 : window.OceanMenu.state().view(ocean-map/menu/ocean_menu.js) ·
 *              생활 — window.getFishingMap · window._surfing.map · getScubaMap · getMudflatMap · getSwimmingMap (feature 의 placeName/beachName · level)
 *              안전 — window.getOceanMap(ocean-map/map/ocean_map.js): 위험예측 feature(kind·id·score — risk_map_layer.js) ·
 *                     출입통제(notice_no… — access_control.js) · 낚시금지(name·penalty_basis… — fishing_ban.js) ·
 *                     관제구역(name·tel — vts_zone.js) · 항로(name·category — seaway.js)
 *              위험지수 단계는 risk_format.js 와 같은 식(점수 0~3 → 지수 0~100, 20·67·100 경계)
 *              해역 — window.PcPlace.zoneAt · zoneInfo(pc_place.js): 줄의 자리(면이면 안쪽 점)가 어느 특보 해역인지 → 동해·서해·남해·제주
 *  - 그리는 곳 : #pc-side-hint(pc_layout.js 가 만든다) 안에 #pc-spot-list 를 덧붙인다 · 모양은 pc_layout.css §8 · pc_shell.css §6
 * [로드 순서] js/pc-layout/pc_layout.js 다음
 * ============================================================================
 */
(function () {
    'use strict';

    // 생활지수 등급 — 좋은 것이 위. 색은 활동 파일들의 마커 색과 같은 계열
    var LIFE_LV = [['매우좋음', '#42a5f5'], ['좋음', '#66bb6a'], ['보통', '#fbc02d'], ['나쁨', '#fb8c00'], ['매우나쁨', '#e53935'], ['체험불가', '#78909c']];
    var RISK_LV = [['매우 높음', '#e53935'], ['높음', '#fb8c00'], ['다소 높음', '#fbc02d'], ['평소 수준', '#3fb37f']];
    function _riskIndex(s) { return Math.round(Math.min(3, Math.max(0, Number(s) || 0)) / 3 * 100); }
    function _riskBand(i) { return i < 20 ? '평소 수준' : i < 67 ? '다소 높음' : i < 100 ? '높음' : '매우 높음'; }

    function _oceanMap() { return window.getOceanMap && window.getOceanMap(); }
    /** 지도의 벡터 feature 를 전부 훑는다(묶음 층·클러스터 소스 포함). cb(feature) */
    function _each(map, cb) {
        (function walk(layers) {
            layers.forEach(function (l) {
                if (l.getLayers) { walk(l.getLayers()); return; }
                if (l.getVisible && !l.getVisible()) return;
                var src = l.getSource && l.getSource();
                if (src && !src.getFeatures && src.getSource) src = src.getSource();
                if (!src || typeof src.getFeatures !== 'function') return;
                _hook(src);
                src.getFeatures().forEach(cb);
            });
        })(map.getLayers());
    }
    function _life(prop) {
        return function (map) { var out = []; _each(map, function (f) { var n = f.get(prop); if (n) out.push({ name: String(n), level: f.get('level') || '보통', f: f }); }); return out; };
    }

    // [보기] id → 지도 · 목록 만드는 법 · 칸 제목
    var VIEWS = {
        fish:  { label: '바다낚시 지점', evt: 'singleclick', levels: LIFE_LV, order: '지수 좋은 순', nameProp: 'placeName', map: function () { return window.getFishingMap && window.getFishingMap(); }, collect: _life('placeName') },
        surf:  { label: '서핑 해변', evt: 'singleclick', levels: LIFE_LV, order: '지수 좋은 순', nameProp: 'beachName', map: function () { return window._surfing && window._surfing.map; }, collect: _life('beachName') },
        scuba: { label: '스킨스쿠버 지점', evt: 'singleclick', levels: LIFE_LV, order: '지수 좋은 순', nameProp: 'placeName', map: function () { return window.getScubaMap && window.getScubaMap(); }, collect: _life('placeName') },
        flat:  { label: '갯벌체험 지점', evt: 'singleclick', levels: LIFE_LV, order: '지수 좋은 순', nameProp: 'placeName', map: function () { return window.getMudflatMap && window.getMudflatMap(); }, collect: _life('placeName') },
        swim:  { label: '해수욕장', evt: 'singleclick', levels: LIFE_LV, order: '지수 좋은 순', nameProp: 'placeName', map: function () { return window.getSwimmingMap && window.getSwimmingMap(); }, collect: _life('placeName') },
        risk:  { label: '연안 위험 지점', evt: 'click', levels: RISK_LV, order: '위험지수 높은 순', map: _oceanMap, noun: '곳', rg: true,
            collect: function (map) {
                var out = [];
                _each(map, function (f) {
                    if (!f.get('kind') || f.get('score') == null || !f.get('id')) return;
                    var id = String(f.get('id')), idx = _riskIndex(f.get('score'));
                    out.push({ key: id, name: id.split('|')[1] || id, level: _riskBand(idx), val: idx, tag: '지수 ' + idx, f: f });
                });
                return out;
            } },
        ban:   { label: '출입통제 · 낚시금지', evt: 'click', levels: [['출입통제', '#e5484d'], ['낚시금지', '#f0a43a']], order: '종류 · 이름순', map: _oceanMap, noun: '곳', rg: true,
            collect: function (map) {
                var out = [];
                _each(map, function (f) {
                    if (f.get('notice_no')) out.push({ key: 'a' + f.get('notice_no') + (f.get('location') || ''), name: String(f.get('location') || f.get('address') || f.get('notice') || '출입통제 구역'), level: '출입통제', sub: [f.get('station'), f.get('control_period')].filter(Boolean).join(' · '), f: f,
                        info: [['고시', f.get('notice_no')], ['기간', f.get('control_period')], ['시간', f.get('control_time')], ['대상', f.get('target')], ['사유', f.get('reason')], ['과태료', f.get('penalty')], ['주소', f.get('address')], ['문의', f.get('contact')]] });
                    else if (f.get('penalty_basis') != null || (f.get('location_desc') != null && f.get('name'))) out.push({ key: 'b' + f.get('name') + (f.get('address') || ''), name: String(f.get('name')), level: '낚시금지', sub: f.get('address') || '', f: f,
                        info: [['주소', f.get('address')], ['기간', f.get('control_period')], ['대상', f.get('target')], ['사유', f.get('reason')], ['근거', f.get('law')], ['과태료', f.get('penalty')]] });
                });
                return out;
            } },
        vts:   { label: '관제구역 · 항로', evt: 'click', levels: [['관제구역', '#38a3e6'], ['항로', '#9b8afb']], order: '종류 · 이름순', map: _oceanMap, noun: '곳', rg: true,
            collect: function (map) {
                var out = [];
                _each(map, function (f) {
                    if (!f.get('name')) return;
                    if (f.get('tel') != null) out.push({ key: 'v' + f.get('name'), name: String(f.get('name')), level: '관제구역', sub: f.get('description') || '', f: f,
                        info: [['관제 해역', f.get('description')], ['주소', f.get('address')], ['전화', f.get('tel')], ['팩스', f.get('fax')]] });
                    else if (f.get('category') != null) out.push({ key: 's' + f.get('name'), name: String(f.get('name')), level: '항로', sub: f.get('category') || '', f: f,
                        info: [['종류', f.get('category')], ['근거', f.get('reference_doc')]] });
                });
                return out;
            } }
    };

    var _cur = '';            // 지금 보여 주는 [보기] id('' = 목록 없음)
    var _filter = '';         // 등급·종류 거르기('' = 전체)
    var _query = '';          // 검색어
    var _region = '';         // 해역 거르기('' = 전체 · 동해 · 서해 · 남해 · 제주) — 「안전」 탭의 해역 단추가 정한다(pc_safe.js). 화면이 바뀌어도 남는다
    var _zoneRg = {};         // 특보 해역 이름 → 권역(다시 묻지 않게)
    var _selected = '';       // 표시해 둔 줄의 key
    var _items = [];          // 지금 목록(거르기 전)
    var _hooked = typeof WeakSet === 'function' ? new WeakSet() : null;   // 리스너를 붙인 지도·소스
    var _rings = typeof WeakMap === 'function' ? new WeakMap() : null;    // 지도마다 마우스 고리 Overlay
    var _renderT = 0, _retryT = 0, _tries = 0;
    var _box = null, _ringOv = null;

    function _on() { return !!(window.PcLayout && window.PcLayout.isOn()); }
    function _viewId() {
        var st = window.OceanMenu && typeof window.OceanMenu.state === 'function' ? window.OceanMenu.state() : null;
        return st && st.view && VIEWS[st.view] ? st.view : '';
    }

    /** 소스의 feature 가 바뀌면(갯바위↔선상 · 날짜 이동 · 새로 받기) 목록을 다시 그린다 — 소스·지도마다 한 번만 붙인다 */
    function _hook(target) {
        if (!_hooked || _hooked.has(target)) return;
        _hooked.add(target);
        if (target.getLayers) {          // 지도: 지도에서 누르면 목록 줄도 표시(이름 속성이 있는 생활 지도만)
            target.on('singleclick', function (evt) {
                var cfg = VIEWS[_cur];
                if (!_on() || !cfg || !cfg.nameProp || cfg.map() !== target) return;
                var f = target.forEachFeatureAtPixel(evt.pixel, function (x) { return x; });
                var n = f && f.get(cfg.nameProp);
                if (n) { _selected = String(n); _mark(true); }
            });
        } else {
            target.on(['addfeature', 'removefeature', 'clear', 'changefeature'], _schedule);
        }
    }

    function _schedule() { clearTimeout(_renderT); _renderT = setTimeout(_render, 200); }

    /** 지금 상태(PC 화면 · [보기])에 맞춰 목록을 켜고 끈다. 지도·자료가 아직 없으면 잠시 뒤 다시 본다. */
    function _sync() {
        var id = _on() ? _viewId() : '';
        if (id !== _cur) { if (_ringOv) _ringOv.setPosition(undefined);   // 앞 화면에서 고른 곳의 고리가 지도에 남지 않게
            _cur = id; _filter = ''; _query = ''; _selected = ''; _tries = 0; if (_box) { var q = _box.querySelector('.pc-spot-search'); if (q) q.value = ''; } }
        document.body.classList.toggle('pc-spots-on', !!_cur);
        _render();
    }

    function _ensureBox() {
        if (_box && document.body.contains(_box)) return _box;
        var host = document.getElementById('pc-side-hint');
        if (!host) return null;
        _box = document.createElement('div');
        _box.id = 'pc-spot-list';
        _box.innerHTML =
            '<div class="pc-spot-tools"><div class="pc-spot-searchwrap"><i class="fa-solid fa-magnifying-glass"></i>' +
            '<input type="search" class="pc-spot-search" placeholder="이름 검색" autocomplete="off" spellcheck="false"></div>' +
            '<div class="pc-spot-chips"></div></div>' +
            '<div class="pc-spot-meta"></div><ul class="pc-spot-rows" role="listbox" tabindex="0" aria-label="지점 목록 — 위·아래 화살표로 옮기고 Enter 로 지도에서 봅니다"></ul>';
        host.appendChild(_box);
        var input = _box.querySelector('.pc-spot-search');
        input.addEventListener('input', function () { _query = input.value.trim(); _paint(); });
        input.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { var first = _box.querySelector('.pc-spot-row'); if (first) _open(first.getAttribute('data-key')); }
            if (e.key === 'Escape') { input.value = ''; _query = ''; _paint(); }
            if (e.key === 'ArrowDown') { var f1 = _box.querySelector('.pc-spot-row'); if (f1) { e.preventDefault(); f1.focus(); } }
        });
        _box.querySelector('.pc-spot-chips').addEventListener('click', function (e) {
            var c = e.target.closest('[data-lv]');
            if (!c) return;
            _filter = c.getAttribute('data-lv') === _filter ? '' : c.getAttribute('data-lv');
            _paint();
        });
        var rows = _box.querySelector('.pc-spot-rows');
        rows.addEventListener('click', function (e) {
            var r = e.target.closest('.pc-spot-row');
            if (r) _open(r.getAttribute('data-key'));
        });
        rows.addEventListener('mouseover', function (e) {
            var r = e.target.closest('.pc-spot-row');
            _ring(r ? r.getAttribute('data-key') : '');
        });
        rows.addEventListener('mouseleave', function () { var sel = _find(_selected); _ring(sel && sel.info ? _selected : ''); });
        // 키보드 — ↑↓ 로 줄을 옮기고(지도에 고리 표시) Enter·Space 로 그 곳을 지도에서 본다(마우스로 누른 것과 같다)
        rows.addEventListener('keydown', function (e) {
            if (e.altKey || e.ctrlKey || e.metaKey) return;
            var list = Array.prototype.slice.call(rows.querySelectorAll('.pc-spot-row'));
            if (!list.length) return;
            var cur = document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('pc-spot-row') ? document.activeElement : null;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
                e.preventDefault(); e.stopPropagation();
                var i = cur ? list.indexOf(cur) : -1;
                if (e.key === 'Home') i = 0; else if (e.key === 'End') i = list.length - 1;
                else if (i < 0) { var on = rows.querySelector('.pc-spot-row.on'); i = on ? list.indexOf(on) : 0; }
                else i = Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
                list[i].focus(); _ring(list[i].getAttribute('data-key'));
            } else if ((e.key === 'Enter' || e.key === ' ') && cur) {
                e.preventDefault(); e.stopPropagation();
                var key = cur.getAttribute('data-key');
                _open(key);
                setTimeout(function () {                     // 줄을 다시 그렸으면(금지구역 안내가 펼쳐질 때) 초점을 그 줄로 되돌린다
                    var again = Array.prototype.filter.call(rows.querySelectorAll('.pc-spot-row'), function (r) { return r.getAttribute('data-key') === key; })[0];
                    if (again && document.activeElement !== again) again.focus();
                }, 0);
            }
        });
        return _box;
    }

    /** 지도에서 목록을 새로 모은다 */
    function _render() {
        clearTimeout(_retryT);
        if (!_cur) return;
        var box = _ensureBox(); if (!box) return;
        var cfg = VIEWS[_cur], map = cfg.map();
        var head = document.querySelector('#pc-side-hint .pc-head-label');
        if (head) head.textContent = cfg.label;
        var raw = map ? (_hook(map), cfg.collect(map)) : [];
        if (!raw.length) {            // 지도·자료를 아직 받는 중 — 1초 뒤 다시(30번까지)
            _items = [];
            box.querySelector('.pc-spot-chips').innerHTML = '';
            // 받는 중 = 목록 줄 모양의 스켈레톤(기록 57 — 모양은 pc_shell.css §16). 1초마다 다시 오므로 이미 그려 두었으면 그대로 둔다(흐르는 빛이 끊기지 않게)
            var rowsEl = box.querySelector('.pc-spot-rows'), metaEl = box.querySelector('.pc-spot-meta');
            if (_tries < 30) {
                if (!rowsEl.querySelector('.pcx-skrow')) {
                    var skh = '';
                    for (var si = 0; si < 9; si++) skh += '<li class="pcx-skrow" aria-hidden="true"><span class="pcx-sk" style="width:10px;height:10px;border-radius:50%"></span><span class="pcx-sk" style="width:' + (38 + (si * 29) % 40) + '%"></span></li>';
                    rowsEl.innerHTML = skh;
                    metaEl.innerHTML = '<span class="pcx-sk i" style="width:92px;height:11px" aria-hidden="true"></span><span class="pcx-sr">목록을 불러오는 중</span>';
                }
            } else { rowsEl.innerHTML = ''; metaEl.textContent = '지도에 표시된 곳이 없습니다.'; }
            if (_tries++ < 30) _retryT = setTimeout(_render, 1000);
            return;
        }
        _tries = 0;
        // 같은 곳이 여러 층에 겹쳐 들어오는 경우(색칠 층 + 선 층)를 한 번만
        var seen = {}, uniq = [];
        raw.forEach(function (s) { var k = s.key || s.name; s.key = k; if (!seen[k]) { seen[k] = 1; uniq.push(s); } });
        var lvIdx = {}; cfg.levels.forEach(function (l, i) { lvIdx[l[0]] = i; });
        var rank = function (lv) { return lv in lvIdx ? lvIdx[lv] : 99; };
        uniq.sort(function (a, b) { return (b.val != null && a.val != null ? b.val - a.val : 0) || rank(a.level) - rank(b.level) || a.name.localeCompare(b.name, 'ko'); });
        _items = uniq;
        _paint();
    }

    /** 모아 둔 목록에 거르기·검색을 걸어 그린다 */
    function _paint() {
        if (!_box || !_cur) return;
        var cfg = VIEWS[_cur], colors = {}, noun = cfg.noun || '곳';
        cfg.levels.forEach(function (l) { colors[l[0]] = l[1]; });
        var rg = _regionOn(cfg) ? _region : '';
        var base = rg ? _items.filter(function (s) { return _rgOf(s) === rg; }) : _items;      // 해역을 골랐으면 그 해역 것만 — 종류 단추의 숫자 · 글귀도 이것으로 센다
        if (rg && _selected && !base.some(function (s) { return s.key === _selected; })) { _selected = ''; if (_ringOv) _ringOv.setPosition(undefined); }
        var counts = {};
        base.forEach(function (s) { counts[s.level] = (counts[s.level] || 0) + 1; });
        _box.querySelector('.pc-spot-chips').innerHTML = cfg.levels.filter(function (l) { return counts[l[0]]; }).map(function (l) {
            return '<button type="button" class="pc-spot-chip' + (_filter === l[0] ? ' on' : '') + '" data-lv="' + l[0] + '">' +
                '<i style="background:' + l[1] + '"></i>' + l[0] + ' <b>' + counts[l[0]] + '</b></button>';
        }).join('');
        var shown = base.filter(function (s) { return (!_filter || s.level === _filter) && (!_query || s.name.indexOf(_query) >= 0 || (s.sub || '').indexOf(_query) >= 0); });
        var cap = 400, list = shown.slice(0, cap);        // 위험예측은 1,300곳이 넘는다 — 위에서 400곳만 그리고 나머지는 검색·거르기로
        // 예: 「전체 233곳 · 종류 · 이름순」 / 해역을 고르면 「동해 26곳 · 종류 · 이름순」 / 종류까지 거르면 「동해 26곳 중 9곳 · …」
        _box.querySelector('.pc-spot-meta').textContent = (shown.length === base.length ? (rg || '전체') + ' ' + base.length + noun : (rg ? rg + ' ' : '') + base.length + noun + ' 중 ' + shown.length + noun) +
            ' · ' + cfg.order + (shown.length > cap ? ' · 위 ' + cap + noun + '만 표시' : '');
        _box.querySelector('.pc-spot-rows').innerHTML = list.length ? list.map(function (s) {
            var c = colors[s.level] || '#7587a8';
            return '<li class="pc-spot-row' + (s.sub ? ' two' : '') + '" role="option" tabindex="-1" data-key="' + _esc(s.key) + '"><i class="pc-spot-dot" style="background:' + c + '"></i>' +
                '<span class="pc-spot-name">' + _esc(s.name) + (s.sub ? '<small>' + _esc(s.sub) + '</small>' : '') + '</span>' +
                '<span class="pc-spot-lv" style="color:' + c + ';border-color:' + c + '55">' + _esc(s.tag || s.level) + '</span></li>' +
                (s.info && s.key === _selected ? '<li class="pc-spot-info"><dl>' + s.info.filter(function (x) { return x[1] != null && String(x[1]).trim() !== ''; }).map(function (x) { return '<dt>' + x[0] + '</dt><dd>' + _esc(x[1]) + '</dd>'; }).join('') + '</dl></li>' : '');
        }).join('') : '<li class="pc-spot-empty">맞는 곳이 없습니다</li>';
        _mark(false);
    }

    /** 표시해 둔 줄에 .on 을 단다(scroll=true 면 그 줄이 보이게 굴린다) */
    function _mark(scroll) {
        if (!_box) return;
        var rows = _box.querySelectorAll('.pc-spot-row');
        for (var i = 0; i < rows.length; i++) {
            var on = rows[i].getAttribute('data-key') === _selected;
            rows[i].classList.toggle('on', on);
            if (on && scroll && rows[i].scrollIntoView) rows[i].scrollIntoView({ block: 'nearest' });
        }
    }

    function _find(key) { for (var i = 0; i < _items.length; i++) if (_items[i].key === key) return _items[i]; return null; }
    /** feature 안쪽의 한 점(점이면 그 자리, 면이면 안쪽 점) */
    function _anchor(f) {
        var g = f.getGeometry(), t = g.getType();
        if (t === 'Point') return g.getCoordinates();
        if (t === 'Polygon' && g.getInteriorPoint) return g.getInteriorPoint().getCoordinates().slice(0, 2);
        if (t === 'MultiPolygon' && g.getInteriorPoints) return g.getInteriorPoints().getFirstCoordinate().slice(0, 2);
        return ol.extent.getCenter(g.getExtent());
    }

    /** 이 화면에서 해역 거르기를 쓰는가 — 안전 목록(rg)이고, 해역을 골랐고, 해역 경계 자료가 와 있을 때만 */
    function _regionOn(cfg) { return !!(_region && cfg && cfg.rg && window.PcPlace && window.PcPlace.isReady()); }
    /** 줄 하나의 권역(동해·서해·남해·제주, 모르면 '') — 줄의 자리가 든(또는 가까운) 특보 해역으로 가린다. 한 번 가리면 줄에 적어 둔다 */
    function _rgOf(s) {
        if (s.rg != null) return s.rg;
        var P = window.PcPlace, out = '';
        try {
            var ll = ol.proj.toLonLat(_anchor(s.f)), z = P.zoneAt(ll[1], ll[0]);
            if (z) out = z in _zoneRg ? _zoneRg[z] : (_zoneRg[z] = P.zoneInfo(z).region || '');
        } catch (e) { out = ''; }
        s.rg = out;
        return out;
    }
    /** 해역 거르기를 바꾼다. 예: setRegion('동해') → 동해 것만 / setRegion('') → 전체. [연계] ← pc_safe.js(「안전」 탭의 해역 단추) */
    function _setRegion(r) {
        r = r || '';
        if (r === _region) return;
        _region = r;
        _paint();
    }

    /** 줄을 누름 → 지도를 그곳으로 옮긴 뒤, 그 자리를 누른 것과 같은 지도 이벤트를 보낸다(상세 창이 열린다) */
    function _open(key) {
        var s = _find(key), cfg = VIEWS[_cur], map = cfg && cfg.map();
        if (!s || !map) return;
        var again = _selected === key && !!s.info;
        _selected = again ? '' : key;                    // 상세를 펼친 줄을 다시 누르면 접는다
        if (s.info) { _paint(); _ring(_selected); if (again) return; } else _mark(false);
        var view = map.getView(), g = s.f.getGeometry(), c = _anchor(s.f);
        var fire = function () {
            if (s.info) return;                          // 상세를 목록에 바로 펼치는 화면(출입통제·관제구역)은 지도만 옮긴다
            map.renderSync();
            var px = map.getPixelFromCoordinate(c), rect = map.getViewport().getBoundingClientRect();
            var ev = new MouseEvent('click', { clientX: rect.left + px[0], clientY: rect.top + px[1], bubbles: true });
            map.dispatchEvent(new ol.MapBrowserEvent(cfg.evt, map, ev));
        };
        if (g.getType() === 'Point') view.animate({ center: c, zoom: Math.max(view.getZoom() || 0, 9), duration: 350 }, fire);
        else view.fit(g.getExtent(), { padding: [90, 90, 90, 90], maxZoom: 13, duration: 350, callback: fire });
    }

    /** 줄에 마우스를 올림 → 그 자리에 고리(지도마다 Overlay 하나). key 가 비면 숨긴다 */
    function _ring(key) {
        var cfg = VIEWS[_cur], map = cfg && cfg.map();
        if (!map || !_rings) return;
        var ov = _rings.get(map);
        if (!ov) {
            var el = document.createElement('div'); el.className = 'pc-spot-ring';
            ov = new ol.Overlay({ element: el, positioning: 'center-center', stopEvent: false });
            map.addOverlay(ov); _rings.set(map, ov);
        }
        var s = key ? _find(key) : null;
        _ringOv = ov;
        ov.setPosition(s ? _anchor(s.f) : undefined);
    }

    function _esc(s) { return String(s).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }); }

    // 켜고 끄는 신호 — body 의 class(pc-mode · om-view · ls-life …)와 data-active-tab 이 바뀔 때마다 다시 본다
    var _syncT = 0;
    document.addEventListener('DOMContentLoaded', function () {
        new MutationObserver(function () { clearTimeout(_syncT); _syncT = setTimeout(_sync, 60); })
            .observe(document.body, { attributes: true, attributeFilter: ['class', 'data-active-tab'] });
        // 안전 화면끼리 바로 넘어가면(위험예측 → 출입통제) body 의 class 가 그대로라 위 신호가 오지 않는다 — [보기] id 를 가볍게 지켜본다
        setInterval(function () { if ((_on() ? _viewId() : '') !== _cur) _sync(); }, 600);
    });

    /** 점검용 창구 */
    window.PcSpotList = { refresh: _sync, current: function () { return _cur; }, count: function () { return _items.length; },
        setRegion: _setRegion, region: function () { return _region; } };
})();
