/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_map.js
 * 역할  : PC 화면 2차 — 「해양종합정보」 지도 화면에 PC 에만 있는 것.
 *         ① 지점 상세 칸의 「앞으로 3일」 그래프(파고·풍속, 방향 화살표, 날짜 경계, 지금 선, 시트가 보는 시각 선)
 *            + 마우스를 올리면 세로선 · 큰 점 · 「10일 12시 · 파고 2.5m」 말풍선
 *         ② 키보드 ←/→ 로 시간 이동(지도 아래 시간 막대 · 없으면 지점 창의 시간 막대)
 *         ③ 「해양지도」 · 「안전」 탭의 지점 창(2026-12-11 · PC화면_시안_설계기록_해양지도.md 8장 · 안전 탭은 기록 53 — 공통-16):
 *            제목 줄(이 지점의 바다 + 특보 뱃지 + 위경도) · 뱃지를 누르면 특보 말풍선 ·
 *            몸통(한 줄 날씨 · 큰 칸 셋 · 작은 칸 넷 · 수위 게이지 조석 칸 · 일출 일몰 월상) · 그래프 말풍선
 *         ④ 「해양지도」 탭에서만: 지도 양쪽 세로선을 끌어 폭 바꾸기(바꾼 폭은 이 브라우저에 기억) · 왼쪽 메뉴 이름(화면 읽기용)
 * ----------------------------------------------------------------------------
 * [자료] 지점 창이 쓰는 것과 같은 주소를 시각만 바꿔 읽는다: GET /api/ocean/wave?lat&lon&time=ISO
 *        (파고·주기·파향·풍속·풍향을 한 번에 준다). 6시간 간격 13번(0~72시간). 같은 지점은 30분 동안 다시 묻지 않는다.
 * [지키는 것] PC 화면이 꺼져 있으면 아무것도 하지 않는다 · 버튼을 프로그램으로 누르지 않는다.
 *   저장하는 것은 끌어서 바꾼 폭 두 값뿐(localStorage 'pcx_map_menuw' · 'pcx_map_sidew' — 사용자가 허락한 예외, 공통-2 · 2026-12-11). 서버로 보내지 않는다.
 *   지점 창의 값(기록 53 — 8-3-3): 파고 · 수온 · 수심 · 시정 · 기압은 앱이 건네주는 값(OceanSheet.state._cardVals — ocean_bottom_sheet1.js 의 읽기 전용 두 줄),
 *   바람 · 유속은 앱이 state 에 두는 원래 값(rawWindSpeed · rawWindDir · rawCrsp · rawCrdir)을 읽는다. 그 줄이 없는 앱 파일이면 전처럼 칸의 글자를 읽는다.
 *   날씨 한 줄 · 조석 · 일출 일몰 월상은 앱이 자기 칸(#ocean-card-weather · #ocean-card-tide · #ocean-card-astro · #ocean-card-moon)에 그려 둔 글자를 읽어 옮긴다.
 *   [월별 물때] · 「SEA:GNAL 자체 산출」 · ⓘ 는 앱과 같은 class(.tp-30d-btn · .tp-badge.own · .tp-i-btn)로 그려, 앱이 문서 전체에서 듣는 누름 처리가 그대로 받는다.
 *   ←/→ 는 사용자가 누른 키로 시간 막대(입력 칸)의 값을 한 칸 옮기고, 막대를 손으로 움직였을 때와 같은 input·change 를 보낸다.
 * [연계] window.OceanSheet.state(lat·lon · _cardVals · raw* · useKts) · OceanSheet.windDirToText · SheetTL.getCurrentDate (ocean-map/bottom-sheet/*) ·
 *        #ocean-sheet-body · #ocean-cards-grid · #ocean-timeline-slider · #ocean-sheet-slider · 모양은 pc_map.css §3 · §6
 *        PcPlace.zoneAt · zoneInfo(pc_place.js) · PcWarn.dl · upFormalAt · escDocOpen · when(pc_warn.js — 없으면 이 파일의 같은 내용으로)
 *        window.zoneEscalations · zoneTrend(forecast/alerts/escalation.js) · window.showZoneBulletins — 모두 읽기만
 * [로드 순서] js/pc-layout/pc_warn.js 다음
 * ============================================================================
 */
(function () {
    'use strict';

    var STEP_H = 6, SPAN_H = 72, TTL = 30 * 60 * 1000;
    var _cache = {}, _last = '', _seq = 0;

    function _pc() { return document.body.classList.contains('pc-mode'); }
    function _sheetOpen() { var s = document.getElementById('ocean-bottom-sheet'); return !!(s && s.classList.contains('open') && s.style.display !== 'none'); }
    function _state() { return window.OceanSheet && window.OceanSheet.state; }
    function _el(id) { return document.getElementById(id); }
    /** 「해양지도」 탭인가 — 「안전」 탭(같은 지도 + pcx-safe)과 생활의 [보기] 지도는 아니다. pc_map.css §6 의 범위와 같다 */
    function _scope() { var b = document.body; return b.classList.contains('pc-mode') && b.getAttribute('data-active-tab') === 'ocean-map-section' && !b.classList.contains('pcx-safe'); }
    /** 새 모양 지점 창을 그리는 곳인가 — 「해양지도」와 「안전」 탭(같은 지도). 생활의 [보기] 지도는 아니다. pc_map.css §6-8 ~ 6-13 의 범위와 같다(공통-16) */
    function _pt() { var b = document.body; return b.classList.contains('pc-mode') && b.getAttribute('data-active-tab') === 'ocean-map-section'; }
    function _esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

    // ── ① 3일 예보 ──────────────────────────────────────────────────────

    function _box() {
        var body = document.getElementById('ocean-sheet-body');
        if (!body) return null;
        var box = document.getElementById('pcx-ptfc');
        if (!box) {
            box = document.createElement('section'); box.id = 'pcx-ptfc'; box.setAttribute('aria-label', '앞으로 3일 예보');
            box.addEventListener('mousemove', _fcMove); box.addEventListener('mouseleave', _fcOut);
        }
        var grid = document.getElementById('ocean-cards-grid');
        var after = grid && grid.parentElement === body ? grid : null;
        if (after && box.previousElementSibling !== after) body.insertBefore(box, after.nextSibling);
        else if (!after && box.parentElement !== body) body.appendChild(box);
        return box;
    }

    function _times() {
        var now = new Date(), base = new Date(now); base.setMinutes(0, 0, 0); base.setHours(base.getHours() - base.getHours() % 3);
        var out = [];
        for (var h = 0; h <= SPAN_H; h += STEP_H) out.push(h === 0 ? now : new Date(base.getTime() + h * 3600e3));
        return out;
    }

    function _load(lat, lon) {
        var key = lat.toFixed(3) + ',' + lon.toFixed(3), c = _cache[key];
        if (c && Date.now() - c.at < TTL) return Promise.resolve(c.rows);
        var ts = _times();
        return Promise.all(ts.map(function (t) {
            var url = '/api/ocean/wave?lat=' + lat + '&lon=' + lon + '&time=' + encodeURIComponent(t.toISOString());
            return fetch(url).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (d) {
                return { t: t.getTime(), wh: d && d.success && d.waveHeight != null ? d.waveHeight : null, wp: d && d.wavePeriod, wd: d && d.waveDir,
                    ws: d && d.success && d.windSpeed != null ? d.windSpeed : null, wdir: d && d.windDir };
            });
        })).then(function (rows) { _cache[key] = { at: Date.now(), rows: rows }; return rows; });
    }

    /** 스켈레톤(기록 57 — 모양은 pc_shell.css §16). 불러오는 동안 글 대신 놓는 회색 자리 */
    function _sk(w, h) { return '<span class="pcx-sk" style="width:' + w + ';height:' + h + 'px" aria-hidden="true"></span>'; }
    /** 예보 그래프 자리의 스켈레톤 — 요약 한 줄 + 파고 그래프 + 풍속 그래프. 해역 상세(pc_warn.js)도 PcMap.sk() 로 같은 것을 쓸 수 있다 */
    function _fcSk() { return '<div class="pcx-skbox" aria-busy="true">' + _sk('62%', 11) + _sk('100%', 78) + _sk('100%', 78) + '<span class="pcx-sr">예보를 불러오는 중</span></div>'; }

    function _check() {
        if (!_pc() || !_sheetOpen()) return;
        var st = _state(); if (!st || st.lat == null || st.lon == null) return;
        var key = st.lat.toFixed(3) + ',' + st.lon.toFixed(3);
        var box = _box(); if (!box) return;
        _nowDraw();
        if (key === _last && box.getAttribute('data-key') === key) { _badgeRefresh(st); return; }
        _last = key; box.setAttribute('data-key', key);
        var my = ++_seq;
        box.innerHTML = '<div class="pcx-fc-head"><b>앞으로 3일</b><span>6시간 간격 예보</span></div>' + _fcSk();
        _load(st.lat, st.lon).then(function (rows) { if (my === _seq) _draw(box, rows); });
        _head(st.lat, st.lon, my);
        _place(st.lat, st.lon, my);
    }

    // ── ①-2 지점 창 제목 줄 — 「이 지점의 바다」 + 특보 뱃지 + 위경도. 뱃지를 누르면 말풍선(지금 특보 → 다가오는 특보 → 격상 가능성) ──
    //   옛 「이 지점의 바다」 상자(#pcx-ptplace — 해역 줄 · 가까운 생활지수 지점)는 「해양지도」(기록 33 · 35) · 「안전」 탭(기록 53)에서 없앴다.
    //   생활의 [보기] 지도의 지점 창에서는 전과 같이 그린다 → 아래 ①-2b.

    var KST = 9 * 3600e3, WC = { 3: 'warn', 2: 'adv', 1: 'pre' };
    var _zone = null;      // 지금 보는 지점의 해역 — { name, cur:[발효 중], ups:[발효 전], esc:[격상 가능성 안내], trend:'up'|'down'|'' }

    function _coordTxt(lat, lon) { return Math.abs(lat).toFixed(3) + '°' + (lat >= 0 ? 'N' : 'S') + ' · ' + Math.abs(lon).toFixed(3) + '°' + (lon >= 0 ? 'E' : 'W'); }
    /** 등급 글자만 보고 고른 급(3 경보 · 2 주의보 · 1 예비) — pc_warn.js _lvOf 와 같다 */
    function _lvOf(a) { var l = String((a && a.level) || ''); return l.indexOf('경보') >= 0 ? 3 : l.indexOf('주의') >= 0 ? 2 : 1; }
    function _curScore(a) { var t = String((a && a.warnType) || ''); return (t.indexOf('태풍') >= 0 ? 20 : t.indexOf('풍랑') >= 0 ? 10 : 0) + _lvOf(a); }
    function _nameOf(a) { var lv = _lvOf(a); return lv === 1 ? a.warnType + ' 예비특보' : a.warnType + (lv === 3 ? '경보' : '주의보'); }
    function _startAt(a) {
        var W = window.PcWarn;
        try { var d = W && typeof W.when === 'function' ? W.when(a.tmEf, 'start') : null; return d ? d.getTime() : Infinity; } catch (e) { return Infinity; }
    }

    function _headBox() {
        var sheet = _el('ocean-bottom-sheet'); if (!sheet) return null;
        var h = _el('pcx-pthead');
        if (!h) { h = document.createElement('div'); h.id = 'pcx-pthead'; h.addEventListener('click', _headClick); }
        if (sheet.firstElementChild !== h) sheet.insertBefore(h, sheet.firstChild);
        return h;
    }
    function _head(lat, lon, my) {
        var h = _headBox(); if (!h) return;
        _zone = null;
        h.innerHTML = '<b>이 지점의 바다</b><span class="pcx-pt-badgewrap"></span><span class="pcx-pt-coord">' + _coordTxt(lat, lon) + '</span>';
        var P = window.PcPlace; if (!P || typeof P.ready !== 'function') return;
        P.ready().then(function () { if (my !== _seq) return; _zoneRead(lat, lon); _badgeDraw(); }, function () { /* 해역 경계를 못 받으면 뱃지 없이 둔다 */ });
    }
    /** 누른 좌표가 속한 해역의 특보를 읽는다(읽기만) — 강풍특보는 해상 특보구역이 아니라 뺀다(「특보」 화면과 같다) */
    function _zoneRead(lat, lon) {
        var P = window.PcPlace, name = P && P.isReady() ? P.zoneAt(lat, lon) : '';
        if (!name) { _zone = null; return; }
        var al = ((P.zoneInfo(name) || {}).alerts || []).filter(function (a) { return a && String(a.warnType || '').indexOf('강풍') < 0; });
        var cur = al.filter(function (a) { return !a.isPreliminary; }).sort(function (a, b) { return _curScore(b) - _curScore(a); });
        var ups = al.filter(function (a) { return a.isPreliminary; }).map(function (a, k) { return [a, _startAt(a), k]; })
            .sort(function (x, y) { return (x[1] - y[1]) || (x[2] - y[2]); }).map(function (x) { return x[0]; });
        var st = { current: cur[0] || null, upcoming: ups }, esc = [], tr = '';
        try { if (typeof window.zoneEscalations === 'function') esc = window.zoneEscalations(name, st) || []; } catch (e) { esc = []; }
        try { if (typeof window.zoneTrend === 'function') tr = window.zoneTrend(st) || ''; } catch (e) { tr = ''; }
        _zone = { name: name, cur: cur, ups: ups, esc: esc, trend: esc.length ? 'up' : tr };
    }
    /**
     * 뱃지 — 지금 발효 중인 것(여럿이면 가장 센 것), 발효 중인 것이 없으면 가장 먼저 발효되는 것의 이름 + ▲(더 높아질 수 있음) · ▼(낮아질 예정).
     * 나머지 특보는 말풍선 안에만 적는다(「+1」 같은 개수는 붙이지 않는다 — 기록 54, 사용자 확-1).
     * 특보가 없는 바다는 흐린 글자 「특보 없음」(누를 수 없다). 특보구역 밖이거나 해역을 아직 못 읽었으면 아무것도 그리지 않는다.
     */
    function _badgeDraw() {
        var h = _el('pcx-pthead'), w = h && h.querySelector('.pcx-pt-badgewrap'); if (!w) return;
        var z = _zone, main = z && (z.cur[0] || z.ups[0]);
        if (!z) { if (w.firstChild) w.innerHTML = ''; w.removeAttribute('data-k'); return; }
        if (!main) {
            var nk = z.name + '|none';
            if (w.getAttribute('data-k') !== nk) { w.setAttribute('data-k', nk); w.innerHTML = '<span class="pcx-pt-none">특보 없음</span>'; }
            return;
        }
        var up = !z.cur.length, lv = up ? 1 : _lvOf(main);
        var label = _nameOf(main) + (up && _lvOf(main) > 1 ? '(발효 예정)' : '');
        var key = z.name + '|' + label + '|' + z.trend + '|' + z.cur.length + '|' + z.ups.length + '|' + z.esc.length;
        if (w.getAttribute('data-k') === key) return;          // 바뀐 것이 없으면 열려 있는 말풍선을 건드리지 않는다
        w.setAttribute('data-k', key);
        w.innerHTML = '<button type="button" class="pcx-pt-badge pcx-cell pcx-lv-' + WC[lv] + '" aria-expanded="false" aria-haspopup="dialog" title="눌러서 이 바다의 특보 자세히 보기">' + _esc(label) +
            (z.trend === 'up' ? '<span class="tr up" title="더 높은 특보로 바뀔 수 있음">▲</span>' : z.trend === 'down' ? '<span class="tr down" title="낮은 특보로 바뀔 예정">▼</span>' : '') +
            '<i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button><div class="pcx-pt-pop" role="dialog" aria-label="이 바다의 특보" hidden></div>';
    }
    function _badgeRefresh(st) {
        var P = window.PcPlace;
        if (!P || !P.isReady() || !_el('pcx-pthead')) return;
        _zoneRead(st.lat, st.lon); _badgeDraw();
    }

    /** PcWarn.dl 이 없을 때 쓰는 같은 내용(「발표 · 발효 · 해제 예상」 줄) */
    function _dlOwn(a, noLift) {
        return '<dl class="pcx-dl2">' + (a.tmFc ? '<dt>발표</dt><dd>' + _esc(a.tmFc) + '</dd>' : '') +
            (a.tmEf ? '<dt>' + (a.isPreliminary ? '발효 예상' : '발효') + '</dt><dd>' + _esc(a.tmEf) + '</dd>' : '') +
            (a.tmCc && !noLift ? '<dt>해제 예상</dt><dd class="lift">' + _esc(a.tmCc) + '</dd>' : '') + '</dl>';
    }
    /** 격상 가능성 안내의 글 — 「특보」 화면(pc_warn.js _escInfo · _escWhen)과 같은 규칙. 예: { title:'풍랑 경보 격상 가능성', when:'9일 오전(06시~12시)' } */
    function _escText(it) {
        var ty = it && it.kind === 'typhoon', day = '';
        var m = /^([^(]*)(?:\((\d{1,2})시\s*~\s*(\d{1,2})시\))?/.exec(String((it && it.label) || ''));
        var word = m ? m[1].trim() : '', span = m && m[2] ? '(' + m[2] + '시~' + m[3] + '시)' : '';
        if (it && typeof it.dayMs === 'number' && isFinite(it.dayMs)) day = new Date(it.dayMs + KST).getUTCDate() + '일';
        return { title: ty ? '태풍 특보 격상 가능성' : '풍랑 경보 격상 가능성', when: ([day, word].filter(Boolean).join(' ') + span) || '시간대 정보 없음' };
    }
    function _popHtml(z) {
        var W = window.PcWarn, hasDl = !!(W && typeof W.dl === 'function'), chg = false;
        // 곧 다른 정식 특보로 바뀌는 해역이면 지금 특보의 「해제 예상」은 적지 않는다(특보 기록 66)
        if (z.cur.length) {
            try { chg = W && typeof W.upFormalAt === 'function' ? W.upFormalAt({ current: z.cur, upcoming: z.ups }) !== Infinity : z.ups.some(function (a) { return _lvOf(a) > 1; }); }
            catch (e) { chg = false; }
        }
        var dl = function (a, noLift) { var s = ''; try { s = hasDl ? W.dl(a, noLift) : ''; } catch (e) { s = ''; } return s || _dlOwn(a, noLift); };
        var first = true, h = '';
        var card = function (a, cls, noLift) {
            var s = '<div class="pcx-pt-card ' + cls + '">' + (first ? '<small>' + _esc(z.name) + '</small>' : '') + '<h4>' + _esc(_nameOf(a)) + '</h4>' + dl(a, noLift) + '</div>';
            first = false; return s;
        };
        z.cur.forEach(function (a) { h += card(a, _lvOf(a) === 3 ? 'warn' : 'adv', chg); });
        if (z.cur.length && z.ups.length) h += '<div class="pcx-pt-k">다가오는 특보</div>';
        z.ups.forEach(function (a) { h += card(a, 'pre', false); });
        z.esc.forEach(function (it, i) {
            var e = _escText(it);
            h += '<div class="pcx-pt-esc"><div><b>' + _esc(e.title) + '</b><button type="button" data-escdoc="' + i + '" title="이 안내가 적힌 통보문을 엽니다"><i class="fa-regular fa-file-lines" aria-hidden="true"></i>통보문</button></div>' +
                '<div class="w">' + _esc(e.when) + '</div><small>발효 여부와 시점은 조정될 수 있음</small></div>';
        });
        return h;
    }
    function _popEls() { var h = _el('pcx-pthead'); return h ? { badge: h.querySelector('.pcx-pt-badge'), pop: h.querySelector('.pcx-pt-pop') } : {}; }
    function _popOpen() { var p = _popEls().pop; return !!p && !p.hidden; }
    function _popSet(open) {
        var e = _popEls(); if (!e.badge || !e.pop) return;
        if (open) {
            var st = _state(); if (st && st.lat != null) _zoneRead(st.lat, st.lon);       // 누르는 순간의 특보로
            if (!_zone || !(_zone.cur.length || _zone.ups.length)) { _badgeDraw(); return; }
            e.pop.innerHTML = _popHtml(_zone);
        }
        e.pop.hidden = !open;
        e.badge.classList.toggle('on', open); e.badge.setAttribute('aria-expanded', open ? 'true' : 'false');
        var ic = e.badge.querySelector('i'); if (ic) ic.className = 'fa-solid ' + (open ? 'fa-chevron-up' : 'fa-chevron-down');
    }
    function _headClick(e) {
        var b = e.target.closest('[data-escdoc]');
        if (b) {            // [통보문] — 그 안내가 적힌 원문. 원문 주소가 없으면 그 해역의 통보문 목록(「특보」 화면과 같다)
            var it = _zone && _zone.esc[+b.getAttribute('data-escdoc')], ok = false, W = window.PcWarn;
            try { ok = !!(it && W && typeof W.escDocOpen === 'function' && W.escDocOpen(it)); } catch (err) { ok = false; }
            if (!ok && _zone && typeof window.showZoneBulletins === 'function') window.showZoneBulletins(_zone.name);
            _popSet(false);
            return;
        }
        if (e.target.closest('.pcx-pt-badge')) _popSet(!_popOpen());
    }

    function _fmtT(ms) { var d = new Date(ms); return d.getDate() + '일 ' + ('0' + d.getHours()).slice(-2) + '시'; }

    function _draw(box, rows) {
        box._rows = rows;
        var W = Math.max(280, Math.round(box.clientWidth - 24 || 380));
        box.innerHTML = '<div class="pcx-fc-head"><b>앞으로 3일</b><span>6시간 간격 예보</span></div>' + _chartsHtml(rows, W, null);
        _hov = null;
        _fcTips(box);
        _markSel();
        _nowDraw();          // 큰 칸의 「3일 최대」
    }

    // ── ①-2b 옛 「이 지점의 바다」 상자 — 「해양지도」 · 「안전」 탭 밖(생활의 [보기] 지도)의 지점 창에서만. 전과 같은 코드 ──
    //   누른 좌표가 속한 특보 해역 · 지금 특보 · 가까운 생활지수 지점(pc_place.js). 모양은 pc_shell.css §15.

    function _placeBox() {
        var body = _el('ocean-sheet-body'); if (!body) return null;
        var box = _el('pcx-ptplace');
        if (!box) {
            box = document.createElement('section'); box.id = 'pcx-ptplace'; box.setAttribute('aria-label', '이 지점의 바다');
            box.addEventListener('click', function (e) {
                var P = window.PcPlace, b;
                if (!P) return;
                if ((b = e.target.closest('[data-zone]'))) { P.go('zone', b.getAttribute('data-zone')); return; }
                if ((b = e.target.closest('[data-spot]'))) P.go('spot', b.getAttribute('data-act'), b.getAttribute('data-spot'), b.getAttribute('data-sub') || '');
            });
        }
        var fc = _el('pcx-ptfc');
        if (fc && fc.parentElement === body) { if (box.nextElementSibling !== fc) body.insertBefore(box, fc); }
        else if (box.parentElement !== body) body.appendChild(box);
        return box;
    }
    function _place(lat, lon, my) {
        var P = window.PcPlace, box;
        if (_pt()) { box = _el('pcx-ptplace'); if (box) box.innerHTML = ''; return; }      // 해양지도 · 안전에서는 제목 줄(①-2)이 대신한다
        box = _placeBox();
        if (!P || !box) return;
        // 해역 경계 · 생활지수 지점을 아직 받는 중이면 그 자리에 스켈레톤(이미 받아 두었으면 바로 그려지므로 비워 둔다)
        box.innerHTML = P.isReady() && P.spotsReady() ? '' : '<div class="pcx-fc-head"><b>이 지점의 바다</b></div><div class="pcx-skbox" aria-busy="true">' + _sk('100%', 34) + _sk('58%', 12) + '<span class="pcx-sr">불러오는 중</span></div>';
        Promise.all([P.ready(), P.loadSpots()]).then(function () {
            if (my !== _seq || _pt()) return;
            var zone = P.isReady() ? P.zoneAt(lat, lon) : '', z = zone ? P.zoneInfo(zone) : null;
            var near = P.spotsReady() ? P.spotsNear(lat, lon, 30, 3) : [];
            if (!z && !near.length) { box.innerHTML = ''; return; }
            var h = '<div class="pcx-fc-head"><b>이 지점의 바다</b></div>';
            if (z) h += '<button type="button" class="pcx-pl-zone" data-zone="' + _esc(zone) + '" title="특보 화면에서 이 해역 보기"><span><b>' + _esc(zone) + '</b>' + (z.region ? '<em>' + z.region + '</em>' : '') + '</span>' +
                (z.top ? '<span class="pcx-cell pcx-lv-' + WC[z.top] + '">' + _esc(z.title) + '</span>' + (z.lift ? '<small>' + (z.liftKind === 'pre' ? '발효 예상 ' : '해제 예상 ') + _esc(z.lift) + '</small>' : '')
                    : '<span class="pcx-pl-ok">특보 없음</span>') + '<i class="fa-solid fa-chevron-right"></i></button>';
            if (near.length) h += '<div class="pcx-pl-near"><span>가까운 생활지수 지점</span>' + near.map(function (s) {
                return '<button type="button" data-act="' + s.act + '" data-sub="' + _esc(s.sub) + '" data-spot="' + _esc(s.name) + '" title="생활지수에서 이 지점 보기"><em>' + _esc(s.label) + '</em><b>' + _esc(s.name) + '</b><small>' + s.km.toFixed(0) + 'km</small></button>';
            }).join('') + '</div>';
            box.innerHTML = h;
        });
    }

    // ── ①-3 그래프에 마우스를 올리면 — 가장 가까운 예보 칸에 세로선 · 큰 점 · 말풍선(「10일 12시 · 파고 2.5m」) ──
    //   그리는 함수(_chartsHtml · _chart)는 「특보」 해역 상세(pc_warn.js)와 같이 쓰므로 그대로 두고, 지점 창의 그래프에서만
    //   점마다의 작은 글(<title>)을 떼어 data-tip 으로 옮긴다(기다려야 뜨는 작은 글과 말풍선이 겹치지 않게).
    //   「해양지도」 · 「안전」 탭에서만 — 생활 [보기] 지도의 지점 창 그래프는 전과 같이 작은 글(<title>)을 그대로 둔다(탭을 옮기면 되돌린다).

    var _hov = null;
    function _fcTips(box) {
        if (!box) return;
        var on = _pt(), cs = box.querySelectorAll('svg[role="img"] > circle'), i, t;
        for (i = 0; i < cs.length; i++) {
            t = cs[i].querySelector('title');
            if (on) { if (t) { cs[i].setAttribute('data-tip', t.textContent); cs[i].removeChild(t); } }
            else if (!t && cs[i].hasAttribute('data-tip')) {
                t = document.createElementNS('http://www.w3.org/2000/svg', 'title'); t.textContent = cs[i].getAttribute('data-tip');
                cs[i].appendChild(t); cs[i].removeAttribute('data-tip');
            }
        }
    }
    function _fcOut() {
        if (!_hov) return;
        var g = _hov.ownerSVGElement && _hov.ownerSVGElement.querySelector('.pcx-fc-hov');
        if (g) g.parentNode.removeChild(g);
        _hov = null;
    }
    function _fcMove(e) {
        var svg = e.target && e.target.closest ? e.target.closest('svg[role="img"]') : null;
        if (!svg || !_pt()) { _fcOut(); return; }
        var r = svg.getBoundingClientRect(), W = svg.viewBox.baseVal.width, H = svg.viewBox.baseVal.height;
        if (!r.width || !W) return;
        var mx = (e.clientX - r.left) / r.width * W, cs = svg.querySelectorAll('circle[data-tip]'), best = null, bd = Infinity;
        for (var i = 0; i < cs.length; i++) { var d = Math.abs(+cs[i].getAttribute('cx') - mx); if (d < bd) { bd = d; best = cs[i]; } }
        if (!best || best === _hov) return;
        _fcOut(); _hov = best;
        var cx = +best.getAttribute('cx'), cy = +best.getAttribute('cy');
        var g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.setAttribute('class', 'pcx-fc-hov');
        g.innerHTML = '<line x1="' + cx + '" x2="' + cx + '" y1="12" y2="' + (H - 22) + '" stroke="#e8eef8" stroke-opacity=".6"/>' +
            '<circle cx="' + cx + '" cy="' + cy + '" r="4.5" fill="' + _esc(best.getAttribute('fill') || '#38a3e6') + '" stroke="#fff" stroke-width="1.5"/>' +
            '<rect rx="5" fill="#16305c" stroke="#5a7fb5"/><text text-anchor="middle">' + _esc(best.getAttribute('data-tip')) + '</text>';
        svg.appendChild(g);
        var tx = g.querySelector('text'), rc = g.querySelector('rect');
        var tw = Math.ceil(tx.getComputedTextLength()) + 16, th = 22;
        var bx = Math.max(tw / 2 + 1, Math.min(W - tw / 2 - 1, cx)), by = cy - 11 - th;      // 점 위, 왼쪽 · 오른쪽 끝을 넘지 않게
        rc.setAttribute('x', (bx - tw / 2).toFixed(1)); rc.setAttribute('y', by.toFixed(1)); rc.setAttribute('width', tw); rc.setAttribute('height', th);
        tx.setAttribute('x', bx.toFixed(1)); tx.setAttribute('y', (by + 15.5).toFixed(1));
    }

    /**
     * 요약 한 줄 + 파고 그래프 + 풍속 그래프 + 날짜 축 — 지점 상세(이 파일)와 해역 상세(pc_warn.js)가 같이 쓴다.
     * @param {Array} rows  _load 가 준 13칸
     * @param {number} W    그릴 폭(px)
     * @param {?{marks:Array<{t:number,label:string}>, th:{wh:?{v:number,label:string}, ws:?{v:number,label:string}}}} ex
     *        marks = 세로 선(예: 해제 예상 시각) · th = 가로 기준선(예: 주의보 기준 — 그래프 높이 안에 들어올 때만 그린다)
     */
    function _chartsHtml(rows, W, ex) {
        var okW = rows.filter(function (r) { return r.wh != null; }), okS = rows.filter(function (r) { return r.ws != null; });
        if (!okW.length && !okS.length) return '<div class="pcx-fc-msg">이 지점은 예보 범위 밖입니다.</div>';
        var maxW = okW.reduce(function (m, r) { return r.wh > m.wh ? r : m; }, okW[0] || { wh: 0 });
        var maxS = okS.reduce(function (m, r) { return r.ws > m.ws ? r : m; }, okS[0] || { ws: 0 });
        var t0 = rows[0].t, t1 = rows[rows.length - 1].t;
        var x = function (t) { return 46 + (t - t0) / (t1 - t0) * (W - 56); };
        var sum = (okW.length ? '최대 파고 <b>' + maxW.wh.toFixed(1) + 'm</b> (' + _fmtT(maxW.t) + ')' : '') +
            (okS.length ? (okW.length ? ' · ' : '') + '최대 풍속 <b>' + maxS.ws.toFixed(1) + 'm/s</b> (' + _fmtT(maxS.t) + ')' : '');
        var th = (ex && ex.th) || {}, marks = (ex && ex.marks) || [];
        return '<div class="pcx-fc-sum">' + sum + '</div>' +
            (okW.length ? _chart(rows, 'wh', 'wd', '파고', 'm', 1, '#38a3e6', W, x, marks, th.wh, true) : '') +
            (okS.length ? _chart(rows, 'ws', 'wdir', '풍속', 'm/s', 5, '#9b8afb', W, x, marks, th.ws, !okW.length) : '') +
            _axis(rows, W, x);
    }

    var _clipN = 0;     // 그래프마다 오려 내는 틀(clipPath) 이름을 다르게
    function _chart(rows, k, dk, label, unit, minMax, color, W, x, marks, th, markLabel) {
        var H = 78, top = 14, bot = 22, vals = rows.map(function (r) { return r[k]; }).filter(function (v) { return v != null; });
        var vmax = Math.max(minMax, Math.max.apply(null, vals) * 1.2);
        var y = function (v) { return top + (1 - v / vmax) * (H - top - bot); };
        var pts = rows.filter(function (r) { return r[k] != null; });
        var line = pts.map(function (r, i) { return (i ? 'L' : 'M') + x(r.t).toFixed(1) + ' ' + y(r[k]).toFixed(1); }).join(' ');
        var area = line + ' L' + x(pts[pts.length - 1].t).toFixed(1) + ' ' + (H - bot) + ' L' + x(pts[0].t).toFixed(1) + ' ' + (H - bot) + ' Z';
        var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" height="' + H + '" role="img" aria-label="' + label + ' 3일 예보">';
        s += _grid(rows, W, H, top, bot, x);
        s += '<text class="pcx-fc-lbl" x="0" y="11">' + label + '</text><text class="pcx-fc-day" x="0" y="' + (H - bot) + '">0</text>';
        if (th && th.v <= vmax) {                       // 기준선(예: 풍랑주의보 3m) — 그래프 높이 안에 들어올 때만
            var ty = y(th.v).toFixed(1);
            s += '<line x1="46" x2="' + (W - 10) + '" y1="' + ty + '" y2="' + ty + '" stroke="#f0a43a" stroke-opacity=".75" stroke-dasharray="5 4"><title>' + th.label + '</title></line>';
        }
        (marks || []).forEach(function (m) {            // 세로 선(예: 해제 예상 시각)
            if (m.t <= rows[0].t || m.t >= rows[rows.length - 1].t) return;
            var mx = x(m.t).toFixed(1), right = +mx > W - 90;
            s += '<line x1="' + mx + '" x2="' + mx + '" y1="' + (top - 2) + '" y2="' + (H - bot) + '" stroke="#f0a43a" stroke-width="1.5"/>';
            if (markLabel) s += '<text class="pcx-fc-mark" x="' + (right ? +mx - 5 : +mx + 5) + '" y="11" text-anchor="' + (right ? 'end' : 'start') + '">' + m.label + '</text>';
        });
        s += '<path d="' + area + '" fill="' + color + '" fill-opacity=".16"/><path d="' + line + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round"/>';
        // 기준(예: 풍랑주의보 3m)을 넘는 부분만(2026-12-08) 주의보색으로 덧칠한다 — '언제부터 언제까지 넘는가'가 바로 보이게
        var over = !!th && th.v <= vmax && Math.max.apply(null, vals) > th.v;
        if (over) {
            var cid = 'pcxfc-' + k + '-' + (++_clipN);
            s += '<clipPath id="' + cid + '"><rect x="0" y="0" width="' + W + '" height="' + y(th.v).toFixed(1) + '"/></clipPath><g clip-path="url(#' + cid + ')">' +
                '<path d="' + area + '" fill="#f0a43a" fill-opacity=".30"/><path d="' + line + '" fill="none" stroke="#f0a43a" stroke-width="2.4" stroke-linejoin="round"/></g>';
        }
        pts.forEach(function (r, i) {
            var cx = x(r.t), cy = y(r[k]);
            s += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="2.6" fill="' + (over && r[k] > th.v ? '#f0a43a' : color) + '"><title>' + _fmtT(r.t) + ' · ' + label + ' ' + r[k].toFixed(1) + unit + '</title></circle>';
            if (i % 2 === 0) s += '<text class="pcx-fc-val" x="' + cx.toFixed(1) + '" y="' + (cy - 6).toFixed(1) + '" text-anchor="middle">' + r[k].toFixed(1) + '</text>';
            if (r[dk] != null) s += '<g transform="translate(' + cx.toFixed(1) + ' ' + (H - 9) + ') rotate(' + ((+r[dk] + 180) % 360).toFixed(0) + ')"><path d="M0 -6 L3.5 3 L0 1 L-3.5 3 Z" fill="#a8b8d2"/></g>';
        });
        return s + '</svg>';
    }

    function _grid(rows, W, H, top, bot, x) {
        var s = '<line x1="46" x2="' + (W - 10) + '" y1="' + (H - bot) + '" y2="' + (H - bot) + '" stroke="#223a66"/>';
        var t0 = rows[0].t, t1 = rows[rows.length - 1].t, d = new Date(t0); d.setHours(24, 0, 0, 0);
        while (d.getTime() < t1) { var px = x(d.getTime()).toFixed(1); s += '<line x1="' + px + '" x2="' + px + '" y1="' + top + '" y2="' + (H - bot) + '" stroke="#223a66" stroke-dasharray="3 3"/>'; d = new Date(d.getTime() + 864e5); }
        s += '<line class="pcx-fc-sel" x1="0" x2="0" y1="' + top + '" y2="' + (H - bot) + '" stroke="#e8eef8" stroke-opacity=".55" stroke-dasharray="2 3" visibility="hidden"/>';
        return s;
    }

    function _axis(rows, W, x) {
        var s = '<svg viewBox="0 0 ' + W + ' 16" height="16" aria-hidden="true">';
        var t0 = rows[0].t, t1 = rows[rows.length - 1].t, d = new Date(t0); d.setHours(24, 0, 0, 0);
        s += '<text class="pcx-fc-day" x="46" y="11">지금</text>';
        while (d.getTime() < t1) {
            var px = x(d.getTime());
            if (px - 46 > 30) s += '<text class="pcx-fc-day" x="' + (px + 3).toFixed(1) + '" y="11">' + d.getDate() + '일(' + '일월화수목금토'[d.getDay()] + ')</text>';
            d = new Date(d.getTime() + 864e5);
        }
        return s + '</svg>';
    }

    /** 지점 창의 시간 막대가 가리키는 시각에 세로 점선을 긋는다 */
    function _markSel() {
        var box = document.getElementById('pcx-ptfc'); if (!box || !box._rows) return;
        var STL = window.OceanSheet && window.OceanSheet.SheetTL;
        var d = STL && typeof STL.getCurrentDate === 'function' ? STL.getCurrentDate() : null;
        var rows = box._rows, t0 = rows[0].t, t1 = rows[rows.length - 1].t;
        var lines = box.querySelectorAll('.pcx-fc-sel');
        for (var i = 0; i < lines.length; i++) {
            var svg = lines[i].ownerSVGElement, W = svg.viewBox.baseVal.width;
            if (!d || d.getTime() - t0 < 30 * 60 * 1000 || d.getTime() > t1) { lines[i].setAttribute('visibility', 'hidden'); continue; }
            var px = (46 + (d.getTime() - t0) / (t1 - t0) * (W - 56)).toFixed(1);
            lines[i].setAttribute('x1', px); lines[i].setAttribute('x2', px); lines[i].setAttribute('visibility', 'visible');
        }
    }

    // ── ①-4 지점 창 몸통 — 한 줄 날씨 → 큰 칸 셋(파고 · 바람 · 수온) → 작은 칸 넷 → 조석(수위 게이지) → 일출 · 일몰 · 월상 → 기압 출처 ──
    //   값(기록 53 — 8-3-3): 숫자 칸 일곱은 앱이 건네주는 값을 읽는다(_cv · _vec). 날씨 한 줄 · 조석 · 일출 일몰 월상은 앱이 자기 칸에 그려 둔 글자를 읽어 옮긴다.
    //   앱이 칸을 다시 채우면(시간 막대 · 날짜 · 다른 지점) 따라 다시 그린다. 칸을 보일지(앱이 감췄으면 「—」)는 앱 칸의 상태를 그대로 따른다.
    //   다 그렸을 때만 #ocean-sheet-body 에 pcx-now-on 을 붙이고, 그때만 CSS 가 앱의 칸을 감춘다(이 코드가 멈추면 앱의 칸이 그대로 보인다).

    var DIRS = ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'];
    function _dirDeg(t) { var i = DIRS.indexOf(String(t || '').replace(/\s/g, '')); return i < 0 ? null : i * 22.5; }
    function _shown(id) { var e = _el(id); return !!e && e.style.display !== 'none'; }
    /** 칸의 글자 — 아직 받는 중(앱의 진행 막대가 들어 있음)이면 null */
    function _txt(e) { if (!e) return ''; if (e.querySelector && e.querySelector('.ocean-progress-bar')) return null; return e.textContent.replace(/\s+/g, ' ').trim(); }
    function _q(root, sel) { return root ? root.querySelector(sel) : null; }
    /** 칸의 값 — 앱이 건네준 것(OceanSheet.state._cardVals — ocean_bottom_sheet1.js 의 setCardValue · resetCardToProgress 가 적어 둔다)을 읽는다.
     *  예: _cv('ocean-val-wave') → '1.2 m' · 아직 받는 중이면 null. 그 줄이 없는 앱 파일이면 전처럼 칸에 그려진 글자를 읽는다 */
    function _cv(id) {
        var st = _state(), m = st && st._cardVals;
        if (m && Object.prototype.hasOwnProperty.call(m, id)) return m[id] == null ? null : String(m[id]);
        return _txt(_el(id));
    }
    /** 바람 · 유속 — 앱이 state 에 둔 원래 값을 읽어 앱과 같은 글로 만든다(ocean_bottom_sheet5.js renderCurrentWindValues 와 같은 셈).
     *  예: _vec('ocean-val-wind', 'rawWindSpeed', 'rawWindDir', 1, 1) → { num: '7.2 m/s', dir: '북북서' } · _vec('ocean-val-current', 'rawCrsp', 'rawCrdir', 100, 2) → { num: '0.35 m/s', dir: '남서' }
     *  원래 값이 아직 없으면(받는 중 · 자료 없음) 칸의 글을 읽는다 → { num: null(받는 중) 또는 '데이터 없음', dir: '' } */
    function _vec(id, sp, dir, div, dec) {
        var st = _state(), OS = window.OceanSheet;
        if (st && typeof st[sp] === 'number' && isFinite(st[sp]) && st[dir] != null && OS && typeof OS.windDirToText === 'function') {
            var ms = st[sp] / div;
            return { num: st.useKts ? (ms * 1.944).toFixed(dec) + ' kts' : ms.toFixed(dec) + ' m/s', dir: OS.windDirToText(st[dir]) };
        }
        var e = _el(id), n = _q(e, '.ocean-val-num-text'), d = _q(e, '.ocean-val-dir-text');
        return n ? { num: _txt(n), dir: d ? _txt(d) || '' : '' } : { num: _cv(id), dir: '' };
    }
    /** 「10.8 m/s」 → ['10.8', 'm/s'] · 숫자로 시작하지 않으면 null */
    function _split(s) { var m = /^(-?\d[\d.,]*)\s*(.*)$/.exec(s || ''); return m ? [m[1], m[2]] : null; }
    function _arrow(deg) {            // 바람이 불어 가는 쪽(그래프의 화살표와 같다)
        return '<svg width="12" height="12" viewBox="-6 -6 12 12" aria-hidden="true"><g transform="rotate(' + ((deg + 180) % 360).toFixed(0) + ')"><path d="M0 -6 L3.5 3 L0 1 L-3.5 3 Z" fill="#a8b8d2"/></g></svg>';
    }
    function _hm(t) { var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim()); return m ? (+m[1]) * 60 + (+m[2]) : null; }

    function _nowBox(id, tide, before) {
        var body = _el('ocean-sheet-body'); if (!body) return null;
        var b = _el(id);
        if (!b) {
            b = document.createElement('section'); b.id = id;
            if (id === 'pcx-ptnow') { b.setAttribute('aria-label', '지금 이 지점'); b.addEventListener('click', _unitClick); }
        }
        var ref = tide && tide.parentElement === body ? (before ? tide : tide.nextSibling) : body.firstChild;
        if (b.parentElement !== body || b.nextSibling !== ref) { if (ref !== b) body.insertBefore(b, ref); }
        return b;
    }
    /** 단위(m/s ↔ kts) — 앱의 풍향·속 · 유향·속 칸 아이콘을 눌렀을 때와 같은 일을 한다(그 칸을 PC 에서는 감추므로 이 자리로 옮겼다) */
    function _unitClick(e) {
        if (!e.target.closest('.pcx-unit')) return;
        var OS = window.OceanSheet; if (!OS || !OS.state || typeof OS.renderCurrentWindValues !== 'function') return;
        OS.state.useKts = !OS.state.useKts;
        OS.renderCurrentWindValues();
        // 지도의 색 범례 · 수치 라벨도 같은 단위로 — 범례가 지금 보일 때만. 메뉴에서 켠 것이 없는데(범례가 감춰져 있는데) 부르면 앱이 범례 · 시간 막대를 꺼내 놓는다(기록 54)
        var lg = _el('ocean-legend');
        if (lg && getComputedStyle(lg).display !== 'none' && typeof window.oceanOverlayUpdateLegend === 'function') { try { window.oceanOverlayUpdateLegend(); } catch (err) { /* 범례가 아직 없으면 칸의 단위만 바뀐다 */ } }
        _nowSchedule();
    }
    /** 단위 단추 — 테두리 + ⇄ (기록 54, 사용자 8-6-다 (다)). 예: _unitBtn('m/s') → '<button class="pcx-unit" …>m/s<i>⇄</i></button>' */
    function _unitBtn(u) {
        if (!/m\/s|kts?/i.test(u)) return _esc(u);
        var to = /kts?/i.test(u) ? 'm/s' : 'kts';
        return '<button type="button" class="pcx-unit" title="눌러서 ' + to + ' 로 바꾸기" aria-label="단위 ' + _esc(u) + ' — 눌러서 ' + to + ' 로 바꾸기">' + _esc(u) + '<i aria-hidden="true">⇄</i></button>';
    }

    function _hero(name, raw, small, unitHtml) {
        var v;
        if (raw == null) v = _sk('64px', 26);
        else { var sp = _split(raw); v = sp ? '<b>' + _esc(sp[0]) + '</b><em>' + (unitHtml ? unitHtml(sp[1]) : _esc(sp[1])) + '</em>' : '<b class="t">' + _esc(raw || '—') + '</b>'; }
        return '<div class="pcx-hero"><span class="k">' + name + '</span><span class="v">' + v + '</span><small>' + (small || '') + '</small></div>';
    }
    function _stat(name, card, val, html) {
        var v = !_shown(card) ? '—' : val == null ? _sk('70%', 14) : (html || _esc(val || '—'));
        return '<div><span class="k">' + name + '</span><b>' + v + '</b></div>';
    }

    function _nowHtml() {
        var st = _state(), rows = st && st.lat != null ? _cached(st.lat, st.lon) : null, h = '';
        // 한 줄 날씨(천기 칸의 하늘 · 강수 · 적설. 기온은 수온 칸의 작은 글로)
        if (_shown('ocean-card-weather')) {
            var parts = ['ocean-val-wx-sky', 'ocean-val-wx-rain', 'ocean-val-wx-sno'].map(function (id) { return _txt(_el(id)); });
            h += '<div class="pcx-sky"><i class="fa-solid fa-cloud-sun-rain" aria-hidden="true"></i>' +
                (parts.every(function (p) { return p == null; }) ? _sk('60%', 13) : '<span>' + _esc(parts.filter(Boolean).join(' · ')) + '</span>') + '</div>';
        }
        // 큰 칸 셋
        var wave = _cv('ocean-val-wave'), temp = _cv('ocean-val-temp');
        var wv = _vec('ocean-val-wind', 'rawWindSpeed', 'rawWindDir', 1, 1);
        var wind = wv.num, wdTxt = wv.dir, kts = /kt/i.test(wind || '');
        var mxW = null, mxS = null;
        (rows || []).forEach(function (r) { if (r.wh != null && (mxW == null || r.wh > mxW)) mxW = r.wh; if (r.ws != null && (mxS == null || r.ws > mxS)) mxS = r.ws; });
        var deg = _dirDeg(wdTxt);
        var windSmall = (deg != null ? _arrow(deg) : '') + [wdTxt ? _esc(wdTxt) : '', mxS != null ? '최대 ' + (kts ? mxS * 1.944 : mxS).toFixed(1) : ''].filter(Boolean).join(' · ');
        var air = _shown('ocean-card-weather') ? _txt(_el('ocean-val-wx-tmp')) : '';
        h += '<div class="pcx-heroes">' +
            _hero('파고', _shown('ocean-card-wave') ? wave : '', mxW != null ? '3일 최대 ' + mxW.toFixed(1) + 'm' : '') +
            _hero('바람', _shown('ocean-card-wind') ? wind : '', windSmall, _unitBtn) +
            _hero('수온', _shown('ocean-card-temp') ? temp : '', air ? _esc(air) : '') + '</div>';
        // 작은 칸 넷
        var cv = _vec('ocean-val-current', 'rawCrsp', 'rawCrdir', 100, 2);
        var cur = cv.num, cSp = _split(cur), cHtml = null;
        if (cSp) cHtml = (cv.dir ? _esc(cv.dir) + ' ' : '') + _esc(cSp[0]) + ' ' + _unitBtn(cSp[1]);
        h += '<div class="pcx-g-stats">' + _stat('유향·속', 'ocean-card-current', cur, cHtml) + _stat('수심', 'ocean-card-depth', _cv('ocean-val-depth')) +
            _stat('시정', 'ocean-card-vsby', _cv('ocean-val-vsby')) + _stat('기압', 'ocean-card-pressure', _cv('ocean-val-pressure')) + '</div>';
        return h;
    }

    /** 조석 칸 「수위 게이지」 — 앱의 조석 칸(#ocean-card-tide)에 그려진 것을 읽어 다시 그린다.
     *  @returns {string|null} '' = 앱이 조석 칸을 감춰 둠(그릴 것 없음) · null = 아직 받는 중이거나 오류 안내(앱의 칸을 그대로 보인다) */
    function _tideHtml() {
        var card = _el('ocean-card-tide');
        if (!card || card.style.display === 'none') return '';
        var gs = card.querySelectorAll('.ocean-tide-peak-group'), rows = [], i, j;
        for (i = 0; i < gs.length; i++) {
            var hi = !!gs[i].querySelector('.ocean-tide-peak-label.is-high'), rs = gs[i].querySelectorAll('.ocean-tide-peak-row');
            for (j = 0; j < rs.length; j++) {
                var c = (_txt(_q(rs[j], '.ocean-tide-peak-cm')) || '').replace(/[()]/g, '').trim(), d = _q(rs[j], '.ocean-tide-peak-right');
                rows.push({ hi: hi, t: _txt(_q(rs[j], '.ocean-tide-peak-time')) || '', c: c, cm: parseFloat(c), d: d ? d.textContent.replace(/\s+/g, '') : '' });
            }
        }
        if (!rows.length) return null;
        rows.sort(function (a, b) { return a.t < b.t ? -1 : a.t > b.t ? 1 : 0; });          // 시간 순서
        var nm = _q(card, '.ocean-tide-point-title'), mul = _q(card, '.ocean-tide-mulddae-badge'), bd = _q(card, '.ocean-tide-title-row .tp-badge'), mon = _q(card, '.tp-30d-btn');
        var h = '<div class="pcx-tide"><div class="pcx-tide-h"><i class="fa-solid fa-water" aria-hidden="true"></i><b>' + _esc(nm ? _txt(nm) : '조석') + '</b>' +
            (mul ? '<span class="m">' + _esc(_txt(mul)) + '</span>' : '') + (bd ? bd.outerHTML : '') +
            (mon ? '<button type="button" class="tp-30d-btn" data-id="' + (+mon.getAttribute('data-id')) + '">월별 물때<i class="fa-solid fa-chevron-right" aria-hidden="true" style="font-size:9px"></i></button>' : '') + '</div>';
        // 왼쪽: 물기둥(맨 위 = 그날 가장 높은 고조, 맨 아래 = 가장 낮은 저조) + 지금 조위 — 앱이 「예상 조위」를 그린 날(오늘)에만
        var cv = _q(card, '.ocean-tide-current-val'), now = cv ? parseFloat(cv.textContent) : NaN, g = '';
        if (isFinite(now)) {
            var cms = rows.map(function (r) { return r.cm; }).filter(isFinite);
            var his = rows.filter(function (r) { return r.hi && isFinite(r.cm); }).map(function (r) { return r.cm; });
            var los = rows.filter(function (r) { return !r.hi && isFinite(r.cm); }).map(function (r) { return r.cm; });
            var mx = Math.max.apply(null, his.length ? his : cms), mn = Math.min.apply(null, los.length ? los : cms);
            var pct = mx > mn ? Math.max(0, Math.min(1, (now - mn) / (mx - mn))) * 100 : 50;
            var ar = _q(card, '.ocean-tide-current-arrow'), up = !!ar && ar.classList.contains('is-up'), rm = _txt(_q(card, '.ocean-tide-progress-remain')) || '';
            g = '<div class="pcx-tide-g"><div class="pcx-tube" title="맨 위 = 오늘 가장 높은 고조 ' + mx + ' cm · 맨 아래 = 가장 낮은 저조 ' + mn + ' cm"><span style="height:' + pct.toFixed(0) + '%"></span><i style="bottom:' + pct.toFixed(0) + '%"></i></div>' +
                '<div class="pcx-tide-now"><span>' + _esc(_txt(_q(card, '.ocean-tide-current-label')) || '예상 조위') + '</span><b>' + _esc(_txt(cv)) + (ar ? '<em class="' + (up ? 'up' : 'down') + '">' + (up ? '▲' : '▼') + '</em>' : '') + '</b>' +
                (rm ? '<span>' + _esc(rm.replace(/\s*남은시간\s*/, ' ')) + '</span>' : '') + '</div></div>';
        }
        h += '<div class="pcx-tide-b' + (g ? '' : ' nog') + '">' + g + '<div class="pcx-tide-rows">' + rows.map(function (r) {
            var k = r.hi ? 'hi' : 'lo';
            return '<div class="pcx-tide-r"><span class="l ' + k + '">' + (r.hi ? '고조' : '저조') + '</span><span class="t">' + _esc(r.t) + '</span><span class="c">' + _esc(r.c) + '</span><span class="d ' + k + '">' + _esc(r.d) + '</span></div>';
        }).join('') + '</div></div>';
        // 조차 한 줄 · 조류 두 줄(조석 지점에만 있다 — 임의로 누른 바다에는 앱의 칸에 이 줄들이 없다)
        var fl = _q(card, '.tp-flow');
        if (fl) {
            var sub = fl.querySelectorAll('.tp-gauge-sub span'), rg = sub[1] ? (_txt(sub[1]) || '').replace(/^조차\s*/, '') : '';
            h += '<div class="pcx-tide-ln"><span class="k">조차</span>' + (rg ? '<b>' + _esc(rg) + '</b>' : '') + '<span>' + _esc(_txt(_q(fl, '.tp-gauge-val')) || '') + '</span>' +
                '<button type="button" class="tp-i-btn" data-info="flow" aria-label="조차 설명">i</button></div>';
        }
        var cu = _q(card, '.tp-cur');
        if (cu) {
            var ib = '<button type="button" class="tp-i-btn" data-info="cur" aria-label="조류 설명">i</button>', tb = _q(cu, '.tp-head-badge'), none = _q(cu, '.tp-cur-none');
            var join = function (list) { var o = []; for (var n = 0; n < list.length; n++) o.push(_esc(_txt(list[n]))); return o.join(' · '); };
            if (none) h += '<div class="pcx-tide-ln"><span class="k">조류</span><span>' + _esc(_txt(none)) + '</span>' + ib + '</div>';
            else {
                var sl = join(cu.querySelectorAll('.tp-times b')), pk = join(cu.querySelectorAll('.tp-peaks > div'));
                h += '<div class="pcx-tide-ln"><span class="k">조류</span>' + (sl ? '<span>정조 예측</span><b>' + sl + '</b>' : '') + ib + (tb ? tb.outerHTML : '') + '</div>' +
                    (pk ? '<div class="pcx-tide-ln"><span class="k">최강 유속</span><span>' + pk + '</span></div>' : '');
            }
        }
        return h + '</div>';
    }

    /** 일출 · 일몰 · 월상 — 0~24시 띠(해 = 주황, 달 = 가는 회색, 「지금」 = 지점 창이 보는 시각) + 오른쪽 월상 */
    function _astroHtml() {
        var ac = _el('ocean-card-astro'), ts = ac ? ac.querySelectorAll('.ocean-astro-t') : [];
        if (!_shown('ocean-card-astro') || ts.length < 2) return '';
        var t = []; for (var i = 0; i < ts.length; i++) t.push(_txt(ts[i]) || '');
        var sr = _hm(t[0]), ss = _hm(t[1]), mr = _hm(t[2]), ms = _hm(t[3]);
        var pc = function (m) { return (m / 1440 * 100).toFixed(2) + '%'; };
        var seg = function (cls, a, b) { return '<span class="' + cls + '" style="left:' + pc(a) + ';width:' + pc(b - a) + '"></span>'; };
        var band = '<span class="tr"></span>' + (sr != null && ss != null && ss > sr ? seg('sun', sr, ss) : '');
        if (mr != null && ms != null) band += ms > mr ? seg('moon', mr, ms) : seg('moon', 0, ms) + seg('moon', mr, 1440);
        else if (mr != null) band += seg('moon', mr, 1440);
        else if (ms != null) band += seg('moon', 0, ms);
        var sol = _txt(_el('ocean-sheet-solar')) || '', nm = /(\d{1,2}):(\d{2})\s*$/.exec(sol);
        if (nm) band += '<span class="now" style="left:' + pc((+nm[1]) * 60 + (+nm[2])) + '"></span>';
        [0, 6, 12, 18, 24].forEach(function (hh) { band += '<span class="tk" style="left:' + (hh / 24 * 100) + '%">' + hh + '</span>'; });
        var mc = _el('ocean-card-moon'), ph = _q(mc, '.ocean-moon-emoji'), md = mc ? mc.querySelectorAll('.ocean-moon-data') : [];
        var moon = _shown('ocean-card-moon') && (ph || md.length) ? '<div class="pcx-moon"><span class="ph" aria-hidden="true">' + (ph ? ph.innerHTML : '') + '</span>' +
            (md[0] ? '<span>월령 ' + _esc((_txt(md[0]) || '').replace(/\s+/g, '')) + '</span>' : '') + (md[1] ? '<span>밝기 ' + _esc((_txt(md[1]) || '').replace(/\s+/g, '')) + '</span>' : '') + '</div>' : '';
        return '<div class="pcx-g-astro"><span class="k">일출 · 일몰 · 월상</span><div class="pcx-band" aria-hidden="true">' + band + '</div>' + moon +
            '<div class="pcx-astro-t"><div><span>일출</span> ' + _esc(t[0] || '—') + ' <span>· 일몰</span> ' + _esc(t[1] || '—') + '</div>' +
            (t.length >= 4 ? '<div><span>달</span> ' + _esc(t[2] || '—') + ' ~ ' + _esc(t[3] || '—') + '</div>' : '') + '</div></div>';
    }

    function _nowDraw() {
        var body = _el('ocean-sheet-body');
        if (!body || !_pt() || !_sheetOpen()) return;
        try {
            var tide = _el('ocean-card-tide'), a = _nowBox('pcx-ptnow', tide, true), b = _nowBox('pcx-ptnow2', tide, false);
            if (!a || !b) return;
            var h1 = _nowHtml(), th = _tideHtml();
            var h2 = (th || '') + _astroHtml() +
                (_shown('ocean-card-pressure') ? '<div class="pcx-src">기압 출처 <a href="https://openweathermap.org/" target="_blank" rel="noopener noreferrer">OpenWeather</a></div>' : '');
            if (a._h !== h1) { a.innerHTML = h1; a._h = h1; }
            if (b._h !== h2) { b.innerHTML = h2; b._h = h2; }
            body.classList.add('pcx-now-on');
            body.classList.toggle('pcx-tide-own', !!th);
        } catch (e) {            // 앱의 칸 모양이 바뀌어 읽지 못하면 — 앱의 칸을 그대로 보인다
            body.classList.remove('pcx-now-on', 'pcx-tide-own');
        }
    }
    var _nt = 0;
    function _nowSchedule() { clearTimeout(_nt); _nt = setTimeout(_nowDraw, 60); }

    // ── ② ←/→ 시간 이동 ───────────────────────────────────────────────────

    function _visible(el) { return !!(el && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden'); }
    function _onKey(e) {
        if (!_pc() || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey) return;
        if (document.body.getAttribute('data-active-tab') !== 'ocean-map-section') return;
        if (/(^| )pcx-(life|acc|news|home)-on( |$)/.test(document.body.className)) return;   // 2차 화면이 위에 떠 있으면 그 화면이 키를 받는다
        var t = e.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
        var s = document.getElementById('ocean-timeline-slider');
        if (!_visible(s)) s = document.getElementById('ocean-sheet-slider');
        if (!_visible(s)) return;
        var step = parseFloat(s.step) || 3, v = parseFloat(s.value) || 0;
        var nv = Math.max(parseFloat(s.min) || 0, Math.min(parseFloat(s.max) || 0, v + (e.key === 'ArrowRight' ? step : -step)));
        if (nv === v) return;
        e.preventDefault();
        s.value = String(nv);
        s.dispatchEvent(new Event('input', { bubbles: true }));
        s.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // ── ③ 지도 양쪽 세로선을 끌어 폭 바꾸기(「해양지도」 탭에서만) ──────────────────────
    //   폭 변수(--pc-menu = 왼쪽 막대 + 메뉴 폭 · --pc-side = 오른쪽 칸 폭)는 공용이라 파일은 그대로 두고 body 에 값만 덮어쓴다.
    //   끌어서 바꾼 폭은 이 브라우저에 기억한다(localStorage — 사용자가 허락한 예외, 공통-2 · 기록 53). 다음에 열어도 · 새로 고쳐도 그 폭.
    //   적어 두는 값은 숫자 둘: 'pcx_map_menuw' = 메뉴 폭(왼쪽 막대 빼고. 예: '320') · 'pcx_map_sidew' = 오른쪽 칸 폭(예: '520'). 서버로 보내지 않는다.
    //   두 번 누르면 처음 폭으로 돌아가고 기억한 값도 지운다 · 다른 탭으로 가면 처음 폭, 「해양지도」로 돌아오면 기억한 폭.
    //   오른쪽 칸은 처음 폭보다 좁아지지 않는다(넓히기만 — 기록 54, 사용자 확-2 (다): 좁히면 숫자 끝이 잘린다). 전에 적어 둔 더 좁은 값은 없는 것으로 본다. 메뉴는 220 까지 좁힐 수 있다.

    var RZ = { l: { v: '--pc-menu', min: 220, max: 400, key: 'pcx_map_menuw' }, r: { v: '--pc-side', min: 360, max: 640, key: 'pcx_map_sidew' } }, MAP_MIN = 320;
    var _rzSet = false, _rzRaf = 0, _rzT = 0;
    function _rzLoad(k) { try { var n = parseInt(window.localStorage.getItem(RZ[k].key), 10); return n >= (k === 'r' ? _rzMinR() + 1 : RZ[k].min) && n <= RZ[k].max ? n : null; } catch (e) { return null; } }
    /** 오른쪽 칸의 처음 폭(px) = 좁힐 수 있는 끝. body 에 덮어쓴 값을 잠깐 떼고 잰다(같은 순간에 되돌리므로 화면은 바뀌지 않는다). 예: 440 */
    function _rzMinR() {
        var b = document.body, cur = b.style.getPropertyValue(RZ.r.v);
        if (cur) b.style.removeProperty(RZ.r.v);
        var w = Math.round(_varPx(RZ.r.v));
        if (cur) b.style.setProperty(RZ.r.v, cur);
        return Math.max(RZ.r.min, Math.min(RZ.r.max, w || RZ.r.min));
    }
    /** 예: _rzSave('r', 520) → 'pcx_map_sidew' = '520' · _rzSave('r', null) → 그 이름을 지움 */
    function _rzSave(k, w) { try { if (w == null) window.localStorage.removeItem(RZ[k].key); else window.localStorage.setItem(RZ[k].key, String(Math.round(w))); } catch (e) { /* 저장을 막아 둔 브라우저 — 이번에만 바뀐다 */ } }
    function _railPx() { return parseFloat(getComputedStyle(document.body).getPropertyValue('--pc-rail')) || 64; }
    /** 폭 변수의 지금 값(px) — 보이지 않는 토막에 걸어서 잰다. 예: _varPx('--pc-side') → 440 */
    function _varPx(name) {
        var p = document.createElement('div'); p.style.cssText = 'position:fixed;left:0;top:0;height:0;visibility:hidden;pointer-events:none;width:var(' + name + ')';
        document.body.appendChild(p); var w = p.getBoundingClientRect().width; document.body.removeChild(p); return w;
    }
    /** 기억해 둔 폭을 건다(「해양지도」 탭에서만). 창이 좁아 지도가 MAP_MIN 보다 좁아질 때는 오른쪽 칸 → 메뉴 순서로 그만큼만 줄여서 건다(기억한 값은 그대로 둔다) */
    function _rzApply() {
        if (!_scope()) return;
        var sl = _rzLoad('l'), sr = _rzLoad('r'), b = document.body;
        if (sl == null && sr == null) return;
        var rail = _railPx(), room = window.innerWidth - rail - MAP_MIN;
        var curL = b.style.getPropertyValue(RZ.l.v).trim(), curR = b.style.getPropertyValue(RZ.r.v).trim();
        var l = sl != null ? sl : _varPx(RZ.l.v) - rail, r = sr != null ? sr : _varPx(RZ.r.v);
        if (sr != null) r = Math.max(_rzMinR(), Math.min(sr, room - l));
        if (sl != null) l = Math.max(RZ.l.min, Math.min(sl, room - r));
        var nl = sl != null ? (rail + Math.round(l)) + 'px' : curL, nr = sr != null ? Math.round(r) + 'px' : curR;
        if (nl === curL && nr === curR) return;
        if (sl != null) b.style.setProperty(RZ.l.v, nl);
        if (sr != null) b.style.setProperty(RZ.r.v, nr);
        _rzSet = true; _rzAfter(true);
    }
    function _rzMake() {
        ['l', 'r'].forEach(function (k) {
            if (_el('pcx-rz-' + k)) return;
            var d = document.createElement('div');
            d.id = 'pcx-rz-' + k; d.className = 'pcx-rz'; d.setAttribute('role', 'separator'); d.setAttribute('aria-orientation', 'vertical');
            d.title = k === 'r' ? '끌어서 넓히기 · 두 번 누르면 처음 폭으로' : '끌어서 폭 바꾸기 · 두 번 누르면 처음 폭으로';
            d.addEventListener('pointerdown', function (e) { _rzDown(e, k, d); });
            d.addEventListener('dblclick', function () { document.body.style.removeProperty(RZ[k].v); _rzSave(k, null); _rzAfter(true); });
            document.body.appendChild(d);
        });
    }
    function _rzDown(e, k, d) {
        if (e.button !== 0 || !_scope()) return;
        e.preventDefault();
        var rail = _railPx(), moved = null;          // moved = 이번에 끌어서 정한 폭(끌지 않고 누르기만 했으면 null — 기억하지 않는다)
        var minR = k === 'r' ? _rzMinR() : 0;
        var other = _el('pcx-rz-' + (k === 'l' ? 'r' : 'l')), ob = other ? other.getBoundingClientRect() : null;
        try { d.setPointerCapture(e.pointerId); } catch (err) { /* 잡지 못해도 끌기는 된다 */ }
        d.classList.add('on'); document.body.classList.add('pcx-rz-on');
        var move = function (ev) {
            var vw = window.innerWidth, w;
            if (k === 'l') {             // 메뉴 폭 = 마우스 x − 왼쪽 막대. 지도는 MAP_MIN 보다 좁아지지 않게
                w = Math.max(RZ.l.min, Math.min(RZ.l.max, ev.clientX - rail, (ob ? ob.right : vw) - MAP_MIN - rail));
                document.body.style.setProperty(RZ.l.v, (rail + Math.round(w)) + 'px');
            } else {
                w = Math.max(minR, Math.min(RZ.r.max, vw - ev.clientX, vw - (ob ? ob.left : 0) - MAP_MIN));
                document.body.style.setProperty(RZ.r.v, Math.round(w) + 'px');
            }
            moved = Math.round(w);
            _rzSet = true; _rzAfter(false);
        };
        var up = function () {
            d.removeEventListener('pointermove', move); d.removeEventListener('pointerup', up); d.removeEventListener('pointercancel', up);
            d.classList.remove('on'); document.body.classList.remove('pcx-rz-on');
            if (moved != null) {                          // 놓았을 때 한 번만 적는다. 오른쪽 칸을 처음 폭까지 되돌렸으면 적어 둔 값을 지운다(처음 폭 = 기억할 것 없음)
                if (k === 'r' && moved <= minR) { document.body.style.removeProperty(RZ.r.v); _rzSave('r', null); }
                else _rzSave(k, moved);
            }
            _rzAfter(true);
        };
        d.addEventListener('pointermove', move); d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
    }
    /** 폭이 바뀐 뒤 — 지도가 새 칸 크기를 알도록 창 크기 바뀜을 알리고, 다 끝나면 그래프를 새 폭으로 다시 그린다 */
    function _rzAfter(done) {
        if (!_rzRaf) _rzRaf = requestAnimationFrame(function () { _rzRaf = 0; window.dispatchEvent(new Event('resize')); });
        if (done) setTimeout(function () { window.dispatchEvent(new Event('resize')); _last = ''; _check(); }, 80);
    }

    // ── ④ 「해양지도」 탭에 들어오고 나갈 때 · 새 모양 지점 창의 범위(해양지도 · 안전)에 들어오고 나갈 때 ──────────
    var _inScope = null, _inPt = null, MENU_NAME = '해양종합기상 메뉴';
    function _scopeSync() {
        var on = _scope(), pt = _pt();
        if (pt !== _inPt) {                    // 생활의 [보기] 지도 ↔ 해양지도 · 안전 — 지점 창이 열린 채 옮기면 다시 그린다(옛 상자 ①-2b ↔ 제목 줄 ①-2)
            _inPt = pt;
            _fcOut(); _fcTips(_el('pcx-ptfc'));    // 그래프 말풍선은 새 모양 지점 창에서만(①-3)
            _last = ''; _schedule();
            if (!pt) _popSet(false);
        }
        if (on === _inScope) return;
        _inScope = on;
        var sb = _el('om-sidebar');           // 메뉴 이름(화면 읽기용) — 보이는 글자는 pc_map.css §6-1 이 바꾼다
        if (sb) {
            if (on) { if (sb.getAttribute('aria-label') !== MENU_NAME) { sb.setAttribute('data-pcx-label', sb.getAttribute('aria-label') || ''); sb.setAttribute('aria-label', MENU_NAME); } }
            else if (sb.hasAttribute('data-pcx-label')) { sb.setAttribute('aria-label', sb.getAttribute('data-pcx-label')); sb.removeAttribute('data-pcx-label'); }
        }
        _last = ''; _schedule();               // 폭이 달라지므로(아래) 그래프를 새 폭으로 다시 그린다
        if (on) { _rzMake(); _rzApply(); return; }     // 기억해 둔 폭이 있으면 그 폭으로
        _popSet(false);
        if (_rzSet) {                          // 끌어서 바꾼 폭은 이 탭에서만 — 떠나면 처음 폭으로(기억한 값은 그대로, 돌아오면 다시 건다)
            document.body.style.removeProperty(RZ.l.v); document.body.style.removeProperty(RZ.r.v); _rzSet = false;
            window.dispatchEvent(new Event('resize'));
        }
    }

    // ── 연결 ─────────────────────────────────────────────────────────────

    var _t = 0;
    function _schedule() { clearTimeout(_t); _t = setTimeout(_check, 250); }
    document.addEventListener('DOMContentLoaded', function () {
        var sheet = document.getElementById('ocean-bottom-sheet');
        if (sheet) new MutationObserver(_schedule).observe(sheet, { attributes: true, attributeFilter: ['class', 'style'] });
        var head = sheet && sheet.querySelector('.ocean-sheet-header');
        if (head) new MutationObserver(_schedule).observe(head, { childList: true, subtree: true, characterData: true });   // 같은 칸에서 다른 지점을 다시 열 때
        var ss = document.getElementById('ocean-sheet-slider');
        if (ss) { ss.addEventListener('input', _markSel); ss.addEventListener('change', _markSel); }
        document.addEventListener('keydown', _onKey);
        // 앱이 지점 창의 칸을 다시 채우면(값 도착 · 시간 막대 · 날짜 · 단위) 몸통을 따라 다시 그린다 — 앱의 칸 셋만 본다(이 파일이 그리는 칸은 보지 않는다)
        ['ocean-card-tide', 'ocean-card-weather', 'ocean-cards-grid'].forEach(function (id) {
            var c = _el(id);
            if (c) new MutationObserver(_nowSchedule).observe(c, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style', 'class'] });
        });
        // 탭이 바뀌는 것(body 의 data-active-tab · pcx-safe)을 본다
        new MutationObserver(_scopeSync).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-active-tab'] });
        _scopeSync();
        // 창 크기가 바뀌면 기억해 둔 폭을 새 창 크기에 맞춰 다시 건다(이 파일이 알리는 가짜 resize 는 빼고 — 사람이 창을 바꿨을 때만)
        window.addEventListener('resize', function (e) { if (!e.isTrusted || !_scope()) return; clearTimeout(_rzT); _rzT = setTimeout(_rzApply, 150); });
        // 특보 말풍선 — 바깥을 누르거나 Esc 로 닫는다
        document.addEventListener('click', function (e) {
            if (_popOpen() && !(e.target.closest && e.target.closest('.pcx-pt-badgewrap'))) _popSet(false);
        }, true);
        document.addEventListener('keydown', function (e) {
            if (e.key !== 'Escape' || !_popOpen() || document.getElementById('seagnal-custom-modal')) return;
            e.preventDefault(); e.stopPropagation(); _popSet(false);
            var b = _popEls().badge; if (b) b.focus();
        }, true);
        // 조석 「월별 물때」 창(앱 tide_points_layer.js)이 떠 있으면 Esc 로 닫는다 — 앱은 휴대폰 뒤로가기로 닫는데 PC 에는 그 단추가 없다.
        //   설명 팝업(i)이 그 위에 떠 있으면 그쪽이 먼저다(건드리지 않는다). 다른 Esc 동작(선택 해제 등)보다 먼저 받으려고 capture.
        document.addEventListener('keydown', function (e) {
            if (e.key !== 'Escape' || !document.body.classList.contains('pc-mode')) return;
            var m = document.getElementById('tp30-modal');
            if (!m || m.style.display === 'none' || !m.style.display || document.getElementById('seagnal-custom-modal')) return;
            if (window.TidePoints && typeof window.TidePoints.closeMonth === 'function') { e.preventDefault(); e.stopPropagation(); window.TidePoints.closeMonth(); }
        }, true);
    });

    function _cached(lat, lon) { var c = _cache[lat.toFixed(3) + ',' + lon.toFixed(3)]; return c && Date.now() - c.at < TTL ? c.rows : null; }

    /** refresh = 지점 상세 그래프 다시 / series(lat, lon) = 3일 예보 13칸(Promise) / cached = 받아 둔 것이 있으면 바로 / chart(rows, 폭, {marks, th}) = 그래프 HTML */
    window.PcMap = { refresh: function () { _last = ''; _check(); }, series: _load, cached: _cached, chart: _chartsHtml, sk: _fcSk };
})();
