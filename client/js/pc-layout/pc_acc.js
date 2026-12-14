/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_acc.js
 * 역할  : PC 화면 2차 — 「사고분석」을 PC 전용 통계 화면으로 새로 그린다.
 *         ┌ 맨 위 필터 한 줄: 자료(전체/선박/인명) · 기간 · 사고유형 · 관할서 · 특보 · 걸린 조건 칩(✕) · 초기화
 *         ├ 숫자 요약 4칸: 사고 건수 · 연평균 · 사망·실종 · 특보 중 비율
 *         ├ (조건에 맞는 사고가 0건일 때만) 안내 글 한 줄 — 0건인 차트의 제목 옆 글도 「해당하는 사고가 없습니다」
 *         ├ 차트 격자: 연도 · 월 · 시간대 · 요일 · 유형 · 원인 · 관할서 · 선종 — 막대를 누르면 그 값이 필터로 걸린다
 *         ├ 오른쪽 밀도 지도(필터 결과) · [지도 범위로 거르기] — 켜면 꼬리표가 「범위 안 n건 / 전체 n건」
 *         └ 맨 아래 사고 목록(최근 순 200건)
 *         필터 하나가 숫자·차트·지도·목록을 함께 움직인다(조사 근거: 미국 교통안전위원회 · 영국 해양사고조사국 대시보드).
 * ----------------------------------------------------------------------------
 * [자료] 앱의 사고정보가 쓰는 정적 파일을 같은 주소로 읽는다(처음 열 때 한 번): /accident_ships_hk.json · /accident_persons.json
 *   행 모양(accident_info.js 와 같음)
 *     선박 hk : [위도, 경도, YYYYMMDD, 'H:MM', 위치, 유형코드, 원인코드, 선종코드, 관할코드, 인원, 사망, 실종, 특보[], 용도, 톤수, 계절, 특보세부[]]
 *     인명    : [위도, 경도, YYYYMMDD, 위치, 유형코드, 관할코드, 인원, 구조, 사망, 실종, 특보[], 특보세부[]]
 *   제외: ACCIDENT_TYPE_EXCLUDED(accident_codes.js — 앱과 같은 표출 제외 유형) · 한반도 범위 밖 좌표
 *   라벨: accidentLabel + ACCIDENT_*_LABELS (shared/utils/accident_codes.js)
 *   받는 중 = 스켈레톤 + 「사고 자료를 받는 중입니다 …」 · 받지 못함 = 안내 글 + [다시 시도](_begin)
 *   도표 말풍선 = 앱 모양(.pca-tip — data-tip 을 가진 막대 · 칸 · 순위 줄에 마우스를 올리면 바로 뜬다)
 * [지키는 것] PC 화면이 꺼져 있으면 아무것도 하지 않는다 · 저장하지 않는다 · 기존 버튼을 프로그램으로 누르지 않는다.
 * [연계] js/pc-layout/pc_shell.js(막대의 「통계」 → PcAcc.show / 다른 막대 → hide) · 모양은 pc_acc.css
 * [로드 순서] js/pc-layout/pc_life.js 다음
 * ============================================================================
 */
(function () {
    'use strict';

    var BOUNDS = { latMin: 24, latMax: 44, lonMin: 118, lonMax: 144 };      // 앱 사고정보(accident_info.js KOREA_BOUNDS)와 같은 범위
    // 앱이 지도·통계에서 빼는 「좌표를 믿을 수 없는 행」을 같은 규칙으로 뺀다 — 숫자를 앱의 전국 통계와 맞추기 위해서다.
    //  ① 같은 위치 글자를 가진 행들의 좌표 중앙값에서 0.3도 넘게 벗어난 행(findCoordOutliers)
    //  ② 위치 글자가 비었는데 좌표가 완전히 같은 행이 3건 이상(관할서 대표 좌표로 채운 것) · 완전 중복 입력(findMissingLocationClusters)
    //  ③ 따로 적어 둔 좌표 오류(KNOWN_BAD_COORDS)
    //  앱은 여기에 「정수 도 좌표가 육지인 행」도 뺀다(육지 마스크가 필요해 이 화면은 옮기지 않았다 — 몇 건 차이가 남을 수 있다).
    var KNOWN_BAD = { hk: [[37.97333, 128.31917], [38.11667, 128.2]], person: [[37.93028, 128.10611], [37.79333, 128.43917]] };
    function _median(a) { var s = a.slice().sort(function (x, y) { return x - y; }), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
    function _badRows(src, rows) {
        var pos = src === 'hk' ? 4 : 3, ty = src === 'hk' ? 5 : 4, bad = new Set(), g1 = {}, g2 = {};
        rows.forEach(function (r) {
            if (r[pos]) (g1[r[pos]] || (g1[r[pos]] = [])).push(r);
            else { var k = r[0] + ',' + r[1]; (g2[k] || (g2[k] = [])).push(r); }
        });
        Object.keys(g1).forEach(function (k) {
            var g = g1[k]; if (g.length < 2) return;
            var la = _median(g.map(function (r) { return r[0]; })), lo = _median(g.map(function (r) { return r[1]; }));
            g.forEach(function (r) { if (Math.abs(r[0] - la) > 0.3 || Math.abs(r[1] - lo) > 0.3) bad.add(r); });
        });
        Object.keys(g2).forEach(function (k) {
            var g = g2[k]; if (g.length < 3) return;
            var seen = new Set(), uniq = [];
            g.forEach(function (r) { var d = r[2] + '|' + (src === 'hk' ? r[3] : '') + '|' + r[ty]; if (seen.has(d)) bad.add(r); else { seen.add(d); uniq.push(r); } });
            if (uniq.length >= 3) uniq.forEach(function (r) { bad.add(r); });
        });
        rows.forEach(function (r) { KNOWN_BAD[src].forEach(function (b) { if (b[0] === r[0] && b[1] === r[1]) bad.add(r); }); });
        return bad;
    }
    var WD = ['일', '월', '화', '수', '목', '금', '토'];
    var F0 = { src: 'all', y0: 0, y1: 0, type: '', org: '', cause: '', kind: '', month: 0, hour: -1, wd: -1, warn: '', bbox: false };
    var F = JSON.parse(JSON.stringify(F0));
    var PY = null;      // 인명사고 자료가 있는 해 [처음, 끝]
    var R = null, YEARS = [0, 0], _loading = null;
    var _miss = [];          // 받지 못한 자료의 이름 — ['선박사고'] · ['인명사고'] · 둘 다 받았으면 [] (2026-12-12 사용자 「사고자료 알림 … 고치자」)
    var _root = null, _built = false, _on = false, _tabAtShow = '';
    var _map = null, _heat = null, _src = null, _tableSort = 'desc', _w = 0.05, _n = 0;

    function _L(t, c) { return typeof accidentLabel === 'function' ? accidentLabel(t, c) : String(c); }
    function _esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function _fmt(n) { return Math.round(n).toLocaleString('ko-KR'); }

    // ── 자료 ─────────────────────────────────────────────────────────────

    function _load() {
        if (R) return Promise.resolve(R);
        if (_loading) return _loading;
        var get = function (u) { return fetch(u).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); };
        _loading = Promise.all([get('/accident_ships_hk.json'), get('/accident_persons.json')]).then(function (res) {
            _loading = null;
            var rows = [], excl = typeof ACCIDENT_TYPE_EXCLUDED !== 'undefined' ? ACCIDENT_TYPE_EXCLUDED : {};
            var T = typeof ACCIDENT_TYPE_LABELS !== 'undefined' ? ACCIDENT_TYPE_LABELS : {}, C = typeof ACCIDENT_CAUSE_LABELS !== 'undefined' ? ACCIDENT_CAUSE_LABELS : {},
                K = typeof ACCIDENT_SHIP_KIND_LABELS !== 'undefined' ? ACCIDENT_SHIP_KIND_LABELS : {}, O = typeof ACCIDENT_ORG_LABELS !== 'undefined' ? ACCIDENT_ORG_LABELS : {};
            var inK = function (a, b) { return a >= BOUNDS.latMin && a <= BOUNDS.latMax && b >= BOUNDS.lonMin && b <= BOUNDS.lonMax; };
            var base = function (r, ymd) { var s = String(ymd || ''); var y = +s.slice(0, 4), m = +s.slice(4, 6), d = +s.slice(6, 8); return { y: y, m: m, ymd: s, wd: y ? new Date(y, m - 1, d).getDay() : -1 }; };
            var hkRows = (res[0] && res[0].rows) || [], pnRows = (res[1] && res[1].rows) || [];
            // 두 파일 가운데 하나만 못 받으면 건수가 말없이 줄어 보였다 — 어느 쪽을 못 받았는지 적어 두고 화면 위에 알린다(_missHtml)
            _miss = []; if (!res[0] || !Array.isArray(res[0].rows)) _miss.push('선박사고'); if (!res[1] || !Array.isArray(res[1].rows)) _miss.push('인명사고');
            var badHk = _badRows('hk', hkRows), badPn = _badRows('person', pnRows);
            hkRows.forEach(function (r) {
                if (excl[r[5]] || !inK(r[0], r[1]) || badHk.has(r)) return;
                var o = base(r, r[2]), hm = /^(\d{1,2}):/.exec(r[3] || '');
                o.src = 'hk'; o.lat = r[0]; o.lon = r[1]; o.hour = hm ? +hm[1] : -1; o.time = r[3] || ''; o.loc = r[4] || '';
                o.type = _L(T, r[5]); o.cause = _L(C, r[6]); o.kind = _L(K, r[7]); o.org = _L(O, r[8]);
                o.dead = +r[10] || 0; o.miss = +r[11] || 0; o.warn = Array.isArray(r[12]) && r[12].length > 0;
                rows.push(o);
            });
            pnRows.forEach(function (r) {
                if (excl[r[4]] || !inK(r[0], r[1]) || badPn.has(r)) return;
                var o = base(r, r[2]);
                o.src = 'person'; o.lat = r[0]; o.lon = r[1]; o.hour = -1; o.time = ''; o.loc = r[3] || '';
                o.type = _L(T, r[4]); o.cause = ''; o.kind = ''; o.org = _L(O, r[5]);
                o.dead = +r[8] || 0; o.miss = +r[9] || 0; o.resc = +r[7] || 0; o.warn = Array.isArray(r[10]) && r[10].length > 0;
                rows.push(o);
            });
            if (!rows.length) return [];      // 받지 못함 — R · YEARS · F 를 건드리지 않아 [다시 시도](또는 탭을 다시 열 때)가 새로 받는다(8장 8번)
            var ys = rows.map(function (o) { return o.y; }).filter(Boolean);
            YEARS = [Math.min.apply(null, ys), Math.max.apply(null, ys)];
            F0.y0 = YEARS[0]; F0.y1 = YEARS[1];
            if (!F.y0) { F.y0 = YEARS[0]; F.y1 = YEARS[1]; }
            R = rows;
            return R;
        });
        return _loading;
    }

    /** 필터를 건다. skip 에 이름을 주면 그 조건만 빼고 건다(그 차트 자신의 막대는 다른 값도 보이게) */
    function _filter(skip) {
        var ext = F.bbox && _map ? _map.getView().calculateExtent(_map.getSize()) : null, ll = null;
        if (ext) { var a = ol.proj.toLonLat([ext[0], ext[1]]), b = ol.proj.toLonLat([ext[2], ext[3]]); ll = [a[0], a[1], b[0], b[1]]; }
        return R.filter(function (o) {
            if (F.src !== 'all' && o.src !== F.src) return false;
            if (skip !== 'year' && (o.y < F.y0 || o.y > F.y1)) return false;
            if (skip !== 'type' && F.type && o.type !== F.type) return false;
            if (skip !== 'org' && F.org && o.org !== F.org) return false;
            if (skip !== 'cause' && F.cause && o.cause !== F.cause) return false;
            if (skip !== 'kind' && F.kind && o.kind !== F.kind) return false;
            if (skip !== 'month' && F.month && o.m !== F.month) return false;
            if (skip !== 'hour' && skip !== 'wh' && F.hour >= 0 && o.hour !== F.hour) return false;
            if (skip !== 'wd' && skip !== 'wh' && F.wd >= 0 && o.wd !== F.wd) return false;
            if (F.warn === 'on' && !o.warn) return false;
            if (F.warn === 'off' && o.warn) return false;
            if (ll && (o.lon < ll[0] || o.lon > ll[2] || o.lat < ll[1] || o.lat > ll[3])) return false;
            return true;
        });
    }
    function _count(rows, key, keep) {
        var m = {};
        rows.forEach(function (o) { var k = o[key]; if (keep && !keep(o)) return; if (k === '' || k == null || k === -1) return; m[k] = (m[k] || 0) + 1; });
        return m;
    }

    // ── 뼈대 ─────────────────────────────────────────────────────────────

    function _build() {
        _built = true;
        _root = document.createElement('div');
        _root.id = 'pcx-acc';
        _root.innerHTML =
            '<div class="pcx-bar pca-bar">' +
              '<div class="pcx-seg" data-srcseg><button type="button" data-src="all">전체</button><button type="button" data-src="hk">선박</button><button type="button" data-src="person">인명</button></div>' +
              '<label class="pca-f">기간 <select id="pca-y0" aria-label="기간 시작 연도"></select> – <select id="pca-y1" aria-label="기간 끝 연도"></select></label>' +
              '<label class="pca-f">유형 <select id="pca-type"></select></label>' +
              '<label class="pca-f">관할 <select id="pca-org"></select></label>' +
              '<div class="pcx-seg" data-warnseg title="사고 시각에 그 해역에 특보가 발효 중이었는가"><button type="button" data-warn="">특보 전체</button><button type="button" data-warn="on">특보 중</button><button type="button" data-warn="off">특보 없음</button></div>' +
              '<span class="pcx-grow"></span><button type="button" class="pcx-btn pca-reset" data-reset><i class="fa-solid fa-rotate-left"></i>초기화</button>' +
            '</div>' +
            '<div class="pca-main">' +
              '<div class="pca-chips" data-chips></div>' +
              '<div class="pca-kpis" data-kpis></div>' +
              '<div class="pca-none" data-none role="status" hidden></div>' +      // 조건에 맞는 사고가 0건일 때만 보이는 안내 글(_renderNone)
              '<div class="pca-charts" data-charts></div>' +
              '<section class="pca-table"><div class="pca-thead"><h3>사고 목록</h3><span data-tcount></span><span class="pcx-grow"></span>' +
                '<button type="button" class="pcx-btn" data-sort>일자 <i class="fa-solid fa-arrow-down-wide-short"></i></button></div><div data-table></div></section>' +
            '</div>' +
            '<aside class="pca-side"><div class="pca-mapwrap"><div id="pca-map"></div>' +
              '<label class="pca-bbox"><input type="checkbox" id="pca-bbox"> 지도 범위로 거르기</label><div class="pca-maplbl" data-maplbl></div>' +
              '<div class="pca-heatlg" aria-label="색이 밝을수록 사고가 많이 난 곳"><span>사고 적음</span><i></i><span>많음</span></div></div>' +
              '<div class="pca-note">국립해양조사원 개방海 「선박사고(해경)」·「인명사고」. 앱 사고정보와 같은 기준으로 표출 제외 유형과 좌표를 믿기 어려운 사고를 뺐습니다.</div></aside>' +
            '<div class="pca-tip" aria-hidden="true" hidden></div>';      // 도표 말풍선(_tipShow)
        document.body.appendChild(_root);
        _root.addEventListener('click', _onClick);
        // 사고 목록 키보드 — ↑↓ 로 줄을 옮기고 Enter·Space 로 그 사고 자리를 지도에서 본다
        _root.addEventListener('keydown', function (e) {
            var tr = e.target && e.target.closest ? e.target.closest('tr[data-goto]') : null;
            if (!tr || e.altKey || e.ctrlKey || e.metaKey) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                var to = e.key === 'ArrowDown' ? tr.nextElementSibling : tr.previousElementSibling;
                if (to) { e.preventDefault(); tr.setAttribute('tabindex', '-1'); to.setAttribute('tabindex', '0'); to.focus(); }
            } else if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                var p = tr.getAttribute('data-goto').split(',');
                if (_map) _map.getView().animate({ center: ol.proj.fromLonLat([+p[1], +p[0]]), zoom: 11, duration: 350 });
            }
        });
        _root.addEventListener('change', _onChange);
        // 도표 말풍선 — 마우스를 올리자마자(키보드로 섰을 때도) 뜬다. 가운데 칸을 굴리거나 도표를 다시 그리면 숨긴다
        _tipEl = _root.querySelector('.pca-tip');
        var tipOf = function (e) { return e.target && e.target.closest ? e.target.closest('[data-tip]') : null; };
        _root.addEventListener('mouseover', function (e) { var t = tipOf(e); if (t) _tipShow(t); else _tipHide(); });
        _root.addEventListener('mouseleave', _tipHide);
        _root.addEventListener('focusin', function (e) { var t = tipOf(e); if (t && t.matches(':focus-visible')) _tipShow(t); });
        _root.addEventListener('focusout', _tipHide);
        _root.querySelector('.pca-main').addEventListener('scroll', _tipHide, { passive: true });
    }

    function _onClick(e) {
        var b;
        if (e.target.closest('[data-retry]')) { if (_miss.length) R = null; _begin(); return; }      // 받지 못했을 때의 [다시 시도] — 한쪽만 못 받았던 것이면 받아 둔 것을 버리고 둘 다 새로 받는다
        if ((b = e.target.closest('[data-src]'))) {
            F.src = b.getAttribute('data-src'); F.cause = F.src === 'person' ? '' : F.cause; F.kind = F.src === 'person' ? '' : F.kind;
            if (F.src === 'person') F.hour = -1;
            // 바꾼 자료에 없는 유형·관할 조건은 푼다(예: 선박 「기관손상」을 건 채 인명으로 → 0건이 되지 않게)
            ['type', 'org'].forEach(function (k) { if (F[k] && !_count(_filter(k), k)[F[k]]) F[k] = ''; });
            _render(); return;
        }
        if ((b = e.target.closest('[data-warn]'))) { F.warn = b.getAttribute('data-warn'); _render(); return; }
        if (e.target.closest('[data-reset]')) { var bb = F.bbox; F = JSON.parse(JSON.stringify(F0)); F.bbox = bb; _render(); return; }
        if ((b = e.target.closest('[data-unset]'))) { var k = b.getAttribute('data-unset'); if (k === 'year') { F.y0 = F0.y0; F.y1 = F0.y1; } else F[k] = F0[k]; _render(); return; }
        if ((b = e.target.closest('[data-pick]'))) {
            var key = b.getAttribute('data-pick'), v = b.getAttribute('data-v');
            if (key === 'wh') { var wh = v.split(','); if (F.wd === +wh[0] && F.hour === +wh[1]) { F.wd = -1; F.hour = -1; } else { F.wd = +wh[0]; F.hour = +wh[1]; } }   // 요일×시간 칸(2026-12-08)
            else if (key === 'year') { if (F.y0 === +v && F.y1 === +v) { F.y0 = F0.y0; F.y1 = F0.y1; } else { F.y0 = F.y1 = +v; } }
            else if (key === 'month' || key === 'hour' || key === 'wd') { var n = +v; F[key] = F[key] === n ? F0[key] : n; }
            else F[key] = F[key] === v ? '' : v;
            _render(); return;
        }
        if (e.target.closest('[data-sort]')) { _tableSort = _tableSort === 'desc' ? 'asc' : 'desc'; _render(); return; }
        if ((b = e.target.closest('[data-goto]'))) {
            var p = b.getAttribute('data-goto').split(',');
            if (_map) _map.getView().animate({ center: ol.proj.fromLonLat([+p[1], +p[0]]), zoom: 11, duration: 350 });
        }
    }
    function _onChange(e) {
        var id = e.target.id;
        if (id === 'pca-y0') { F.y0 = +e.target.value; if (F.y0 > F.y1) F.y1 = F.y0; }
        else if (id === 'pca-y1') { F.y1 = +e.target.value; if (F.y1 < F.y0) F.y0 = F.y1; }
        else if (id === 'pca-type') F.type = e.target.value;
        else if (id === 'pca-org') F.org = e.target.value;
        else if (id === 'pca-bbox') F.bbox = e.target.checked;
        else return;
        _render();
    }

    // ── 그리기 ───────────────────────────────────────────────────────────

    function _render() {
        if (!_built || !R) return;
        var rows = _filter();
        _renderBar(rows);
        _renderChips();
        _renderKpis(rows);
        _renderNone(rows);
        _renderCharts();
        _renderTable(rows);
        _syncHeat(rows.length);
    }

    function _opts(map, cur, all) {
        var keys = Object.keys(map).sort(function (a, b) { return map[b] - map[a]; });
        return '<option value="">' + all + '</option>' + keys.map(function (k) { return '<option value="' + _esc(k) + '"' + (k === cur ? ' selected' : '') + '>' + _esc(k) + ' (' + _fmt(map[k]) + ')</option>'; }).join('');
    }
    function _renderBar() {
        var segs = _root.querySelectorAll('[data-src]'); for (var i = 0; i < segs.length; i++) segs[i].classList.toggle('on', segs[i].getAttribute('data-src') === F.src);
        var w = _root.querySelectorAll('[data-warn]'); for (i = 0; i < w.length; i++) w[i].classList.toggle('on', w[i].getAttribute('data-warn') === F.warn);
        var yo = ''; for (var y = YEARS[0]; y <= YEARS[1]; y++) yo += '<option value="' + y + '">' + y + '</option>';
        var y0 = _root.querySelector('#pca-y0'), y1 = _root.querySelector('#pca-y1');
        if (y0.options.length !== YEARS[1] - YEARS[0] + 1) { y0.innerHTML = yo; y1.innerHTML = yo; }
        y0.value = F.y0; y1.value = F.y1;
        _root.querySelector('#pca-type').innerHTML = _opts(_count(_filter('type'), 'type'), F.type, '전체 유형');
        _root.querySelector('#pca-org').innerHTML = _opts(_count(_filter('org'), 'org'), F.org, '전체 관할');
        _root.querySelector('#pca-bbox').checked = F.bbox;
    }
    function _renderChips() {
        var c = [];
        if (F.y0 !== F0.y0 || F.y1 !== F0.y1) c.push(['year', F.y0 === F.y1 ? F.y0 + '년' : F.y0 + '–' + F.y1 + '년']);
        if (F.month) c.push(['month', F.month + '월']);
        if (F.wd >= 0) c.push(['wd', WD[F.wd] + '요일']);
        if (F.hour >= 0) c.push(['hour', F.hour + '시대']);
        ['type', 'cause', 'kind', 'org'].forEach(function (k) { if (F[k]) c.push([k, F[k]]); });
        if (F.warn) c.push(['warn', F.warn === 'on' ? '특보 중' : '특보 없음']);
        if (F.bbox) c.push(['bbox', '지도 범위']);
        _root.querySelector('[data-chips]').innerHTML = c.length
            ? '<span class="pca-chiplbl">걸린 조건</span>' + c.map(function (x) { return '<button type="button" class="pcx-chip on" data-unset="' + x[0] + '">' + _esc(x[1]) + ' <i class="fa-solid fa-xmark"></i></button>'; }).join('')
            : '<span class="pca-chiplbl">차트의 막대를 누르면 그 값으로 거릅니다 · 다시 누르면 풀립니다</span>';
    }
    /**
     * 선박 · 인명 건수를 글로 — 그 자료를 받지 못했으면 0 대신 「못 받음」(사용자 2026-12-14 「고침: 인명 못 받음」).
     * 예: _cnt('인명사고', 0) → '못 받음'(인명 파일 실패 때) · _cnt('선박사고', 1234) → '1,234'
     * @param {string} name - '선박사고' · '인명사고'(_miss 에 들어가는 이름) @param {number} n @returns {string}
     */
    function _cnt(name, n) { return _miss.indexOf(name) >= 0 ? '못 받음' : _fmt(n); }
    function _renderKpis(rows) {
        var n = rows.length, hk = rows.filter(function (o) { return o.src === 'hk'; }).length;
        var yrs = Math.max(1, F.y1 - F.y0 + 1);
        var dm = rows.reduce(function (s, o) { return s + o.dead + o.miss; }, 0);
        var wn = rows.filter(function (o) { return o.warn; }).length;
        _root.querySelector('[data-kpis]').innerHTML =
            _kpi('사고 건수', _fmt(n), '건', F.src === 'all' ? '선박 ' + _cnt('선박사고', hk) + ' · 인명 ' + _cnt('인명사고', n - hk) : (F.src === 'hk' ? '선박사고(해경)' : '인명사고')) +
            _kpi('연평균', _fmt(n / yrs), '건', F.y0 === F.y1 ? F.y0 + '년' : F.y0 + '–' + F.y1 + '년 · ' + yrs + '년') +      // 한 해만 고르면 「2023년」이라고만(사용자 2026-12-12 · 8장 4번)
            _kpi('사망 · 실종', _fmt(dm), '명', n ? '사고 100건당 ' + (dm / n * 100).toFixed(1) + '명' : '') +
            _kpi('특보 중 발생', n ? (wn / n * 100).toFixed(1) : '0', '%', _fmt(wn) + '건 · 사고 시각에 그 해역 특보 발효');
    }
    function _kpi(l, v, u, s) { return '<div class="pca-kpi"><span>' + l + '</span><b>' + v + '<small>' + u + '</small></b><em>' + _esc(s) + '</em></div>'; }

    /** 조건에 맞는 사고가 0건일 때 숫자 칸 아래에 안내 글 한 줄(사용자 2026-12-12 · 8장 1번). 0건인 도표의 제목 옆 글은 NONE 으로 바꾼다. */
    var NONE = '해당하는 사고가 없습니다';
    function _renderNone(rows) {
        var el = _root.querySelector('[data-none]');
        if (!el) return;
        el.hidden = rows.length > 0;
        // 「초기화」는 지도 범위 거르기를 풀지 않으므로, 그것이 켜져 있으면 따로 알린다
        el.innerHTML = rows.length ? '' : '<b>조건에 맞는 사고가 없습니다.</b> <span>걸린 조건을 풀어 보세요 — 위 「걸린 조건」의 ✕ 나 오른쪽 위 「초기화」.' +
            (F.bbox ? ' 「지도 범위로 거르기」가 켜져 있으면 지도를 넓히거나 꺼 보세요.' : '') + '</span>';
    }

    function _renderCharts() {
        _tipHide();      // 도표를 다시 그리면 가리키던 막대가 사라진다
        var html = '';
        // 자료의 성격에 맞춰 그림을 달리한다(2026-12-08 · DESIGN.md 7장)
        // ① 연도: 시간 흐름 + 구성(선박/인명) → 쌓은 막대 + 평균 점선
        var yrRows = _filter('year'), yr = _count(yrRows, 'y'), yrP = _count(yrRows, 'y', function (o) { return o.src === 'person'; }), ys = [];
        for (var y = YEARS[0]; y <= YEARS[1]; y++) ys.push([String(y), yr[y] || 0, String(y).slice(2), yrP[y] || 0]);
        html += _ybars(ys, function (k) { return +k >= F.y0 && +k <= F.y1; });
        // ② 월: 한 해 주기(12칸) → 막대 + 평균 점선
        var mo = _count(_filter('month'), 'm'), ms = []; for (var m = 1; m <= 12; m++) ms.push([String(m), mo[m] || 0, m + '월']);
        html += _vbars('월별', 'month', ms, function (k) { return !F.month || +k === F.month; }, '', '월평균');
        // ③ 요일 × 시간대: 두 주기가 겹친다 → 색칸 표 하나(시각은 선박사고에만 있다). 인명만 볼 때는 요일 막대
        if (F.src !== 'person') html += _whHeat();
        else {
            var wd = _count(_filter('wd'), 'wd'), ws = WD.map(function (d, i) { return [String(i), wd[i] || 0, d]; });
            html += _vbars('요일별', 'wd', ws, function (k) { return F.wd < 0 || +k === F.wd; }, '', '요일 평균');
        }
        html += _hbars('사고유형', 'type', _count(_filter('type'), 'type'), 10);
        if (F.src !== 'person') html += _hbars('발생원인' + (F.src === 'all' ? ' · 선박' : ''), 'cause', _count(_filter('cause'), 'cause', function (o) { return o.src === 'hk'; }), 10);
        html += _hbars('관할 해양경찰서', 'org', _count(_filter('org'), 'org'), 10);
        if (F.src !== 'person') html += _hbars('선박 종류' + (F.src === 'all' ? ' · 선박' : ''), 'kind', _count(_filter('kind'), 'kind', function (o) { return o.src === 'hk'; }), 10);
        _root.querySelector('[data-charts]').innerHTML = html;
    }
    /** 세로 막대(월 · 요일). items = [[값, 건수, 이름]] — avgName 을 주면 평균 점선을 긋는다 */
    function _vbars(title, key, items, isOn, cls, avgName) {
        var max = Math.max.apply(null, items.map(function (i) { return i[1]; }).concat([1]));
        var peak = items.reduce(function (a, b) { return b[1] > a[1] ? b : a; }, items[0]);
        var avg = items.reduce(function (s, i) { return s + i[1]; }, 0) / (items.length || 1);
        var none = !peak || !peak[1];      // 이 도표에 그릴 사고가 0건 — 「최다 1월 · 0건」 대신 NONE, 평균 점선도 긋지 않는다
        return '<section class="pca-card ' + (cls || '') + '"><header><h3>' + title + '</h3><span>' + (none ? NONE : '최다 ' + _esc(peak[2] || peak[0]) + (key === 'hour' ? '시' : '') + ' · ' + _fmt(peak[1]) + '건' +
            (avgName ? ' · 점선 = ' + avgName + ' ' + _fmt(avg) + '건' : '')) + '</span></header>' +
            '<div class="pca-vb"><div class="pca-grid" aria-hidden="true"><span>' + _fmt(max) + '</span><span>' + _fmt(max / 2) + '</span></div>' + (avgName && !none ? _avgLine(avg / max) : '') + items.map(function (i) {
                var on = isOn(i[0]);
                return '<button type="button" class="pca-vbar' + (on ? '' : ' off') + '" data-pick="' + key + '" data-v="' + i[0] + '"' + _tip((i[2] || i[0]) + (key === 'hour' ? '시' : '') + ' · ' + _fmt(i[1]) + '건', true) + '>' +
                    '<i style="height:' + (i[1] / max * 100).toFixed(1) + '%"></i><span>' + _esc(i[2]) + '</span></button>';
            }).join('') + '</div></section>';
    }
    function _avgLine(r) { return '<div class="pca-avg" aria-hidden="true" style="bottom:calc(18px + (100% - 18px) * ' + r.toFixed(4) + ')"></div>'; }

    // ── 도표 말풍선(사용자 2026-12-12 · 8장 9번 (다)) ─────────────────────────
    //   브라우저 기본 말풍선(title — 1초쯤 뒤 흰 바탕)을 「해양지도 · 앞으로 3일」 그래프의 말풍선(pc_map.js _fcMove — 남색 #16305c · 테두리 #5a7fb5)과 같은 모양으로 바꾼다.
    //   title 을 떼는 대신 화면 읽기 프로그램이 건수를 읽도록 같은 글을 aria-label 로 준다(withLabel).
    var _tipEl = null, _tipFor = null;
    function _tip(text, withLabel) { var t = _esc(text); return ' data-tip="' + t + '"' + (withLabel ? ' aria-label="' + t + '"' : ''); }
    function _tipShow(el) {
        if (!_tipEl || el === _tipFor) return;
        _tipFor = el;
        _tipEl.textContent = el.getAttribute('data-tip');
        _tipEl.hidden = false;
        var box = _root.getBoundingClientRect(), r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top, a;
        if (el.classList.contains('pca-vbar') && (a = el.querySelector('i'))) y = a.getBoundingClientRect().top;                                                  // 세로 막대 = 막대 꼭대기 위
        else if (el.classList.contains('pca-hbar') && (a = el.querySelector('.pca-ht'))) { a = a.getBoundingClientRect(); x = a.left + a.width * 0.3; }      // 순위 줄 = 막대 자리 앞쪽 위
        var w = _tipEl.offsetWidth, h = _tipEl.offsetHeight;
        var left = Math.max(4, Math.min(box.width - w - 4, x - box.left - w / 2)), top = y - box.top - h - 6;
        if (top < 4) top = r.bottom - box.top + 6;                                                                                                               // 위에 자리가 없으면 아래에
        _tipEl.style.left = Math.round(left) + 'px'; _tipEl.style.top = Math.round(top) + 'px';
    }
    function _tipHide() { if (_tipEl && _tipFor) { _tipEl.hidden = true; _tipFor = null; } }

    /** 연도별 — 시간 흐름과 구성을 함께. items = [[연도, 건수, 두 자리 이름, 그중 인명 건수]]
     *  전체를 볼 때는 한 막대를 선박(아래) · 인명(위)로 쌓고, 인명 자료가 없는 해는 * 로 밝힌다. */
    function _ybars(items, isOn) {
        if (!PY) { var p0 = 9999, p1 = 0; R.forEach(function (o) { if (o.src === 'person' && o.y) { if (o.y < p0) p0 = o.y; if (o.y > p1) p1 = o.y; } }); PY = [p0, p1]; }
        var stack = F.src === 'all';
        var max = Math.max.apply(null, items.map(function (i) { return i[1]; }).concat([1]));
        var peak = items.reduce(function (a, b) { return b[1] > a[1] ? b : a; }, items[0]);
        var inR = items.filter(function (i) { return isOn(i[0]); });
        var avg = inR.reduce(function (s, i) { return s + i[1]; }, 0) / (inR.length || 1);
        var miss = F.src !== 'hk' && PY[1] ? items.filter(function (i) { return +i[0] < PY[0] || +i[0] > PY[1]; }).map(function (i) { return i[0]; }) : [];
        var none = !peak || !peak[1];      // 어느 해에도 사고가 없다(연도 조건은 이 도표에 걸리지 않으므로 드문 경우)
        return '<section class="pca-card wide"><header><h3>연도별</h3><span>' + (none ? NONE : '최다 ' + peak[0] + '년 · ' + _fmt(peak[1]) + '건' + (inR.length > 1 ? ' · 점선 = 연평균 ' + _fmt(avg) + '건' : '')) + '</span>' +
            (stack ? '<span class="pca-lg"><i class="a"></i>선박' + (_miss.indexOf('선박사고') >= 0 ? '(못 받음)' : '') + ' <i class="b"></i>인명' + (_miss.indexOf('인명사고') >= 0 ? '(못 받음)' : '') + '</span>' : '') + '</header>' +
            '<div class="pca-vb' + (stack ? ' stack' : '') + '"><div class="pca-grid" aria-hidden="true"><span>' + _fmt(max) + '</span><span>' + _fmt(max / 2) + '</span></div>' + (inR.length > 1 && !none ? _avgLine(avg / max) : '') + items.map(function (i) {
                var on = isOn(i[0]), no = miss.indexOf(i[0]) >= 0;
                return '<button type="button" class="pca-vbar' + (on ? '' : ' off') + '" data-pick="year" data-v="' + i[0] + '"' + _tip(i[0] + '년 · ' + _fmt(i[1]) + '건' +
                    (stack ? ' (선박 ' + _cnt('선박사고', i[1] - i[3]) + ' · 인명 ' + (no ? '자료 없음' : _cnt('인명사고', i[3])) + ')' : ''), true) + '>' +
                    '<i style="height:' + (i[1] / max * 100).toFixed(1) + '%">' + (stack && i[3] ? '<u style="height:' + (i[3] / i[1] * 100).toFixed(1) + '%"></u>' : '') + '</i>' +
                    '<span>' + _esc(i[2]) + (no ? '*' : '') + '</span></button>';
            }).join('') + '</div>' +
            (miss.length ? '<p class="pca-fn">* ' + miss.join(' · ') + (stack ? '년은 인명사고 자료가 없어 선박사고만 센 값입니다' : '년은 인명사고 자료가 없습니다(0건이라는 뜻이 아닙니다)') + ' · 인명사고 자료 ' + PY[0] + '–' + PY[1] + '년</p>' : '') + '</section>';
    }

    /** 요일 × 시간대 — 색이 밝을수록 많다. 칸 = 그 요일 · 그 시각, 요일 글자 = 그 요일 전체, 아래 숫자 = 그 시각 전체 */
    function _whHeat() {
        var rows = _filter('wh'), m = [], max = 0, pk = null, d, h;
        for (d = 0; d < 7; d++) { m.push([]); for (h = 0; h < 24; h++) m[d].push(0); }
        rows.forEach(function (o) { if (o.src === 'hk' && o.wd >= 0 && o.hour >= 0) m[o.wd][o.hour]++; });
        for (d = 0; d < 7; d++) for (h = 0; h < 24; h++) if (m[d][h] > max) { max = m[d][h]; pk = [d, h]; }
        var html = '<section class="pca-card"><header><h3>요일 × 시간대' + (F.src === 'all' ? ' · 선박' : '') + '</h3><span>' +
            (pk ? '가장 잦은 때 ' + WD[pk[0]] + '요일 ' + pk[1] + '시 · ' + _fmt(max) + '건' : NONE) + '</span></header><div class="pca-wh">';
        for (d = 0; d < 7; d++) {
            var sum = 0, cells = '';
            for (h = 0; h < 24; h++) {
                var v = m[d][h], on = (F.wd < 0 || F.wd === d) && (F.hour < 0 || F.hour === h), lv = v && max ? Math.min(5, Math.floor(v / max * 6)) : 0;
                sum += v;
                cells += '<button type="button" class="pca-whx l' + lv + (on ? '' : ' off') + '" data-pick="wh" data-v="' + d + ',' + h + '" data-tip="' + WD[d] + '요일 ' + h + '시 · ' + _fmt(v) + '건" aria-label="' + WD[d] + '요일 ' + h + '시 ' + _fmt(v) + '건"></button>';
            }
            html += '<div class="pca-whr"><button type="button" class="pca-whd' + (F.wd === d ? ' sel' : '') + '" data-pick="wd" data-v="' + d + '"' + _tip(WD[d] + '요일 전체 · ' + _fmt(sum) + '건', true) + '>' + WD[d] + '</button>' +
                '<div class="pca-whc">' + cells + '</div><span class="pca-whs">' + _fmt(sum) + '</span></div>';
        }
        var ax = '';
        for (h = 0; h < 24; h++) ax += '<button type="button" class="pca-whh' + (F.hour === h ? ' sel' : '') + '" data-pick="hour" data-v="' + h + '" data-tip="' + h + '시 전체" aria-label="' + h + '시 전체">' + (h % 3 === 0 || F.hour === h ? h : '') + '</button>';
        html += '<div class="pca-whr ax"><span></span><div class="pca-whc">' + ax + '</div><span>합계</span></div></div>' +
            '<p class="pca-fn pca-whl">적음 <i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i><i class="l5"></i> 많음 · 칸 · 요일 · 시각을 누르면 그 값으로 거릅니다</p></section>';
        return html;
    }

    /** 가로 막대(유형·원인·관할·선종) — 순위 + 긴 꼬리. 상위 n 을 보이고 나머지는 한 줄로 합쳐 100% 가 맞게 한다.
     *  「정보없음」은 종류가 아니라 '기록에 없다'는 뜻이므로 순위에서 빼고 맨 아래에 따로 적는다(누르면 거르는 것은 같다). */
    function _hbars(title, key, map, n) {
        var UNK = '정보없음', unkN = map[UNK] || 0;
        var ks = Object.keys(map).filter(function (k) { return k !== UNK; }).sort(function (a, b) { return map[b] - map[a]; });
        var sumOf = function (a) { return a.reduce(function (s, k) { return s + map[k]; }, 0); };
        var tot = (sumOf(ks) + unkN) || 1, top = ks.slice(0, n), max = map[top[0]] || 1;
        var rest = ks.length - top.length, restN = sumOf(ks) - sumOf(top);
        var pct = function (v) { return (v / tot * 100).toFixed(1) + '%'; };
        var row = function (k, bar) {
            var on = !F[key] || F[key] === k;
            return '<button type="button" class="pca-hbar' + (on ? '' : ' off') + (F[key] === k ? ' sel' : '') + (bar ? '' : ' unk') + '" data-pick="' + key + '" data-v="' + _esc(k) + '"' + _tip(k + ' · ' + _fmt(map[k]) + '건 · ' + pct(map[k])) + '>' +      // 순위 줄에도 말풍선(8장 9번 (다))
                '<span class="pca-hl">' + _esc(k) + (bar ? '' : ' <small>기록에 없음</small>') + '</span><span class="pca-ht">' + (bar ? '<i style="width:' + (map[k] / max * 100).toFixed(1) + '%"></i>' : '') + '</span>' +
                '<span class="pca-hv">' + _fmt(map[k]) + ' <small>' + pct(map[k]) + '</small></span></button>';
        };
        return '<section class="pca-card"><header><h3>' + title + '</h3><span>' + (!ks.length && !unkN ? NONE : ks.length + '종 중 상위 ' + top.length +      // 0건이면 「0종 중 상위 0」 대신 NONE
            (top.length > 3 ? ' · 상위 3종이 전체의 ' + pct(sumOf(top.slice(0, 3))) : '')) + '</span></header><div class="pca-hb">' +
            top.map(function (k) { return row(k, true); }).join('') +
            (rest > 0 ? '<div class="pca-hrest"><span>그 밖 ' + rest + '종</span><span>' + _fmt(restN) + ' <small>' + pct(restN) + '</small></span></div>' : '') +
            (unkN ? row(UNK, false) : '') +
            '</div></section>';
    }

    function _renderTable(rows) {
        var list = rows.slice().sort(function (a, b) { var c = a.ymd < b.ymd ? -1 : a.ymd > b.ymd ? 1 : 0; return _tableSort === 'desc' ? -c : c; }).slice(0, 200);
        _root.querySelector('[data-tcount]').textContent = _fmt(rows.length) + '건 중 ' + list.length + '건';
        var sb = _root.querySelector('[data-sort] i'); if (sb) sb.className = 'fa-solid ' + (_tableSort === 'desc' ? 'fa-arrow-down-wide-short' : 'fa-arrow-up-short-wide');
        _root.querySelector('[data-table]').innerHTML = '<table class="pca-tbl"><thead><tr><th>일자</th><th>구분</th><th>유형</th><th>위치</th><th>관할</th><th>사망·실종</th><th>특보</th></tr></thead><tbody>' +
            list.map(function (o) {
                var d = o.ymd.slice(0, 4) + '.' + o.ymd.slice(4, 6) + '.' + o.ymd.slice(6, 8);
                // 위치 글이 없으면(선박사고 자료 대부분) 빈칸 대신 사고 자리의 좌표를 적는다(사용자 2026-12-12 · 8장 3번). 줄을 누르면 지도가 가는 그 좌표다.
                var loc = o.loc ? _esc(o.loc) : (+o.lat).toFixed(2) + '°N ' + (+o.lon).toFixed(2) + '°E';
                return '<tr data-goto="' + o.lat + ',' + o.lon + '" tabindex="-1" title="지도에서 보기 (Enter)"><td>' + d + (o.time ? ' <small>' + _esc(o.time) + '</small>' : '') + '</td><td>' + (o.src === 'hk' ? '선박' : '인명') + '</td><td>' + _esc(o.type) +
                    '</td><td class="loc">' + loc + '</td><td>' + _esc(String(o.org).replace('해양경찰서', '')) + '</td><td>' + (o.dead + o.miss ? '<b>' + (o.dead + o.miss) + '</b>' : '–') + '</td><td>' + (o.warn ? '<span class="pca-w">발효</span>' : '') + '</td></tr>';
            }).join('') + '</tbody></table>';
        var first = _root.querySelector('[data-table] tbody tr'); if (first) first.setAttribute('tabindex', '0');     // Tab 으로는 첫 줄에만 서고, 그 뒤는 ↑↓
    }

    // ── 밀도 지도 ─────────────────────────────────────────────────────────

    function _ensureMap() {
        if (_map) { _map.updateSize(); return; }
        if (typeof ol === 'undefined') return;
        var layers = [];
        try { var k = window.oceanCreateKhoaLayer('BASEMAP_RLTMCOAST3857'); layers.push(new ol.layer.Tile({ source: k.getSource(), className: 'pcx-base' })); } catch (e) { /* 배경지도 없이 */ }
        _src = new ol.source.Vector();
        // 점 하나의 무게를 건수에 맞춰 줄인다 — 7만 건을 같은 무게로 겹치면 해안 전체가 한 색으로 포화된다
        _heat = new ol.layer.Heatmap({ source: _src, blur: 13, radius: 5, opacity: .9, weight: function () { return _w; },
            gradient: ['rgba(29,59,92,0)', '#1d4f7a', '#2b7cf0', '#3fb37f', '#f0a43a', '#e5484d', '#ffe0e0'] });
        layers.push(_heat);
        _map = new ol.Map({ target: 'pca-map', layers: layers, view: new ol.View({ center: ol.proj.fromLonLat([127.6, 35.9]), zoom: 6.2, minZoom: 5, maxZoom: 13 }),
            // 확대(+) · 축소(–) 단추는 두지 않는다(사용자 2026-12-09 캔버스 댓글 "플러스 마이너스 버튼 빼줘"). 마우스 휠 · 두 번 누르기 · 끌기는 기본 조작 그대로다.
            controls: ol.control.defaults.defaults({ zoom: false, rotate: false, attribution: false }).extend([new ol.control.Attribution({ collapsible: false })]) });
        var t = 0;
        _map.on('moveend', function () { if (F.bbox) { clearTimeout(t); t = setTimeout(_render, 150); } });
        var zt = 0;
        _map.getView().on('change:resolution', function () { clearTimeout(zt); zt = setTimeout(function () { var w = _weight(); if (Math.abs(w - _w) / _w > 0.2) { _w = w; _src.changed(); } }, 200); });
    }
    /**
     * 점 하나의 무게 — 건수가 많을수록, 지도를 멀리서 볼수록 가볍게.
     * 걸러서 건수가 줄면 무게를 올리되 줄어든 만큼 다 올리지는 않는다(사용자 2026-12-12 · 8장 6번 (다) 「방식은 두고 진하기만 낮춘다」).
     *   전: 1700 ÷ 건수 — 건수가 1/5 이면 무게가 5배라, 걸러 볼수록 해안 전체가 가장 밝은 색으로 찼다.
     *   지금: (1700 ÷ 전체 건수) × (전체 건수 ÷ 건수)^HEAT_K — 조건이 없을 때는 전과 같고, 「인명」만(1/5)이면 전의 3분의 1쯤.
     *         건수가 아주 적으면(1,400건쯤 아래) 그 값으로는 점이 보이지 않으므로 HEAT_FEW ÷ 건수 를 바닥으로 둔다(전 방식의 15분의 1쯤 — 300건 0.37 · 110건부터 1).
     *   값은 실제 화면에서 조건 아홉 가지(71,492건 ~ 19건)로 견줘 정했다(설계기록_통계 10-8).
     * 확대하면 점들이 퍼져 옅어지므로 한 단계마다 무게를 1.8배씩 올려 색 단계가 비슷하게 유지되게 한다(해안선을 따라 줄지어 있어 넓이만큼 퍼지지는 않는다).
     */
    var HEAT_K = 0.3;       // 0 = 걸러도 점의 진하기가 그대로(건수가 줄면 지도가 빔) … 1 = 전의 방식(걸러 볼수록 온통 밝음)
    var HEAT_FEW = 110;     // 건수가 이보다 적으면 점 하나가 가장 진한 무게(1)
    function _weight() {
        var z = _map ? _map.getView().getZoom() : 6.2;
        var all = Math.max(1, R ? R.length : _n), n = Math.max(1, _n);
        return Math.max(0.004, Math.min(1, Math.max(1700 / all * Math.pow(all / n, HEAT_K), HEAT_FEW / n) * Math.pow(1.8, z - 6.2)));
    }
    function _syncHeat(inN) {
        if (!_src) return;
        var save = F.bbox; F.bbox = false; var rows = _filter(); F.bbox = save;       // 지도는 범위 거르기 전 전체 결과를 보여 준다
        _src.clear(true);
        _n = rows.length; _w = _weight();
        _src.addFeatures(rows.map(function (o) { return new ol.Feature(new ol.geom.Point(ol.proj.fromLonLat([o.lon, o.lat]))); }));
        // 「지도 범위로 거르기」를 켜면 숫자 칸(범위 안)과 지도(범위 밖도 그림)의 건수가 달라지므로 둘 다 적는다(사용자 2026-12-12 · 8장 5번 (나))
        var lb = _root.querySelector('[data-maplbl]');
        lb.classList.toggle('two', !!F.bbox);
        if (F.bbox) lb.innerHTML = '<span>범위 안 ' + _fmt(inN) + '건</span><i> / </i><span>전체 ' + _fmt(rows.length) + '건</span>';
        else lb.textContent = '사고 밀도 · ' + _fmt(rows.length) + '건';
    }

    // ── 켜고 끄기 ─────────────────────────────────────────────────────────

    function show() {
        if (!document.body.classList.contains('pc-mode')) return;
        if (!_built) _build();
        _on = true; _tabAtShow = document.body.getAttribute('data-active-tab') || '';
        document.body.classList.add('pcx-acc-on');
        if (window.PcShell) window.PcShell.sync();
        setTimeout(_ensureMap, 30);
        _begin();
    }
    /**
     * 자료를 받아 그린다 — 탭을 열 때와 [다시 시도]를 누를 때.
     * 자료가 없는 동안(받는 중 · 받지 못함)에는 고르기 칸 네 개를 제 넓이로 흐리게 잠그고(.pca-nodata), 받는 중에는 눈에 보이는 글을 적는다(사용자 2026-12-12 · 8장 7번 (라)).
     * 받지 못하면 안내 글 옆에 [다시 시도] 단추(8장 8번 (나)).
     */
    function _begin() {
        var SEL = ['pca-y0', 'pca-y1', 'pca-type', 'pca-org'], lock = function (on) {
            _root.classList.toggle('pca-nodata', on);
            SEL.forEach(function (id) { var e = _root.querySelector('#' + id); if (e) e.disabled = on; });
        };
        if (!R) {                                                                               // 받는 중 = 숫자 칸 4개 + 차트 카드 모양의 스켈레톤(기록 57 — 모양은 pc_shell.css §16)
            var sk = function (w, h) { return '<span class="pcx-sk" style="width:' + w + ';height:' + h + 'px" aria-hidden="true"></span>'; }, kh = '', ch = '';
            for (var ki = 0; ki < 4; ki++) kh += '<div class="pca-kpi" aria-hidden="true"><div class="pcx-skcol">' + sk('52px', 11) + sk('96px', 26) + sk('70%', 11) + '</div></div>';
            for (var ci = 0; ci < 5; ci++) ch += '<section class="pca-card' + (ci ? '' : ' wide') + '" aria-hidden="true"><header>' + sk('120px', 13) + '</header>' + sk('100%', ci ? 150 : 120) + '</section>';
            lock(true);
            _root.querySelector('[data-chips]').innerHTML = '<span class="pca-wait" role="status">사고 자료를 받는 중입니다 …</span>';
            _root.querySelector('[data-kpis]').innerHTML = kh;
            _root.querySelector('[data-charts]').innerHTML = ch;
        }
        _load().then(function (rows) {
            if (!rows || !rows.length) {
                _root.querySelector('[data-chips]').innerHTML = ''; _root.querySelector('[data-kpis]').innerHTML = '';
                _root.querySelector('[data-charts]').innerHTML = '<div class="pcx-empty" role="status">사고 자료를 받지 못했습니다.' +
                    '<button type="button" class="pcx-btn pca-retry" data-retry><i class="fa-solid fa-rotate-right"></i>다시 시도</button></div>';
                return;
            }
            lock(false);
            _ensureMap(); _render();
            _missShow();
        });
    }
    /**
     * 두 자료 가운데 하나를 받지 못했으면 숫자 칸 위에 알림 줄을 보인다(둘 다 받았으면 없앤다).
     * 예: 인명사고 파일만 실패 → 「인명사고 자료를 받지 못했습니다. 아래 숫자에는 선박사고만 들어 있습니다. [다시 시도]」
     * [연계] ← _begin 의 _load().then / [다시 시도]는 _root 의 click(data-retry) → R 을 비우고 _begin
     */
    function _missShow() {
        var old = _root.querySelector('.pca-miss'); if (old) old.parentNode.removeChild(old);
        if (_miss.length !== 1) return;                                                         // 둘 다 못 받은 것은 「사고 자료를 받지 못했습니다」가 따로 알린다
        var kp = _root.querySelector('[data-kpis]'); if (!kp) return;
        var div = document.createElement('div');
        div.className = 'pca-miss'; div.setAttribute('role', 'status');
        div.innerHTML = '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><span><b>' + _esc(_miss[0]) + ' 자료를 받지 못했습니다.</b> 아래 숫자 · 그래프에는 ' +
            (_miss[0] === '선박사고' ? '인명사고' : '선박사고') + '만 들어 있어 실제보다 적습니다.</span>' +
            '<button type="button" class="pcx-btn pca-retry" data-retry><i class="fa-solid fa-rotate-right"></i>다시 시도</button>';
        kp.parentNode.insertBefore(div, kp);
    }
    function hide() {
        if (!_on) return;
        _on = false;
        document.body.classList.remove('pcx-acc-on');
        if (window.PcShell) window.PcShell.sync();
    }
    document.addEventListener('DOMContentLoaded', function () {
        new MutationObserver(function () {
            if (!_on) return;
            if (!document.body.classList.contains('pc-mode') || (document.body.getAttribute('data-active-tab') || '') !== _tabAtShow) hide();
        }).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-active-tab'] });
    });
    window.addEventListener('resize', function () { if (_on && _map) setTimeout(function () { _map.updateSize(); }, 50); });

    window.PcAcc = { show: show, hide: hide, isOn: function () { return _on; }, _f: function () { return F; } };
})();
