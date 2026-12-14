/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_life.js
 * 역할  : PC 화면 2차 — 「해양생활지수」를 PC 전용으로 새로 그린다.
 *         ┌ 위 줄: 활동(바다낚시·서핑·스킨스쿠버·갯벌체험·바다갈라짐·해수욕) · 등급 칩(거르기)
 *         ├ 가운데: 지점 × 7일 오전·오후 색칸 표 — 칸 머리를 누르면 그 시간대로 정렬하고 지도 색이 바뀐다.
 *         │        표 머리 왼쪽 위에 갯바위/선상 · 서핑 실력(초·중·상급) 고르기. 바다갈라짐은 날짜 단추 + 고른 하루의 9~18시 막대
 *         └ 오른쪽: 지도(밝은 기본맵 · 고른 시간대의 지수 색 점 + 지점 이름) + 지점 상세(7일 표 · 어종별/실력별 지수 · [지도에서 보기])
 * [2026-12-11] 캔버스 시안 1~13 반영 — PC화면_시안_설계기록_생활.md 8장. 고치기 전 것은 _원본_백업/pc_life_20261211_시안반영전.js
 * [2026-12-12] 남은 결정 20건의 답 반영(기록 34) — 매우나쁨도 낱말 · 좁은 창에서도 낱말(글자 사이 · 폭을 좁힘) · 걸러진 점 숨김 ·
 *              단추 없는 활동은 「지점 · 해역 특보」 를 윗줄로 · 표 아래 빈 자리 없앰 · 줄어든 이름에 올리면 전체 이름 · 말풍선 자리 ·
 *              색 설명 먼저 · 켜진 칩은 0곳이어도 · 색 설명에 폐장 · 「N일 예보」 · 주말을 끄면 오늘로 · 지점을 닫으면 전체 지도.
 *              같은 날 남은 6건의 답(기록 35) — 네 글자는 글자 사이 → 글자 크기 순으로 좁힘 · 표 머리 높이를 여섯 활동이 같게(pc_life.css).
 *              고치기 전 것은 _원본_백업/pc_life_20261212_기록84전.js
 *              같은 날 「특보 해역 하나로 좁혀 보기」 를 걷어냄(기록 36 · 공통-11 (2)) — 들어오는 길(특보 화면의 단추)이 이미 없던 코드:
 *              PcLife.openZone · S.zone · 도구 줄의 해역 칩. 걷기 전 것은 _원본_백업/pc_life_20261212_좁혀보기걷기전.js
 *              같은 날 다시 대조(기록 37) — 반나절 한 칸의 체험불가 · 폐장도 낱말 전체(「불」 · 「폐」 를 없앰) ·
 *              줄어든 이름의 전체 이름은 브라우저 기본 말풍선(title) 대신 앱 모양 말풍선으로 바로. 고치기 전 것은 _원본_백업/pc_life_20261212_낱말전체·이름말풍선전.js
 * ----------------------------------------------------------------------------
 * [자료] 앱의 각 활동 화면이 읽는 것과 같은 주소를 읽는다(GET, 10분 동안 다시 묻지 않는다):
 *   /api/fishing-index · /api/surfing-index · /api/scuba-index · /api/mudflat-index · /api/swimming-index
 * [지키는 것] PC 화면이 꺼져 있으면 아무것도 하지 않는다 · 저장하지 않는다 · 기존 버튼을 프로그램으로 누르지 않는다.
 *   [지도에서 보기]는 사용자가 누를 때 window.OceanMenu.openView(그 활동) — 왼쪽 메뉴의 [보기]와 같은 함수.
 * [연계] js/pc-layout/pc_shell.js(막대의 「생활」 → PcLife.show / 다른 막대 → hide) ·
 *        ocean-map/map/ocean_map.js(window.oceanCreateKhoaLayer — 배경지도) · 모양은 pc_life.css
 * [로드 순서] js/pc-layout/pc_map.js 다음
 * ============================================================================
 */
(function () {
    'use strict';

    var LV = ['매우좋음', '좋음', '보통', '나쁨', '매우나쁨', '체험불가', '폐장'];
    var LV_RANK = { '매우좋음': 5, '좋음': 4, '보통': 3, '나쁨': 2, '매우나쁨': 1, '체험불가': 0, '폐장': -1 };
    // 칸 안에 넣는 등급 글자 — 색을 구분하기 어려워도 읽히게(색 + 글자 + 나쁨 쪽은 빗금)
    // 일곱 등급 모두 어느 창 폭에서나 낱말 전체로 적는다(한 글자로 줄이지 않는다). 네 글자(매우좋음 · 매우나쁨 · 체험불가)는 칸이 좁으면 글자 사이 → 글자 크기 순으로 좁힌다 — _fitWords
    // 체험불가 · 폐장이 하루 칸이거나 이어진 칸이면 낱말 막대(pcl-run)로 그린다 — _renderRows
    var LV_WORD = { '매우좋음': '매우좋음', '좋음': '좋음', '보통': '보통', '나쁨': '나쁨', '매우나쁨': '매우나쁨', '체험불가': '체험불가', '폐장': '폐장' };
    // 네 글자 낱말을 좁히는 값 — 글자 크기(px) 본래 · 바닥, 글자 사이(글자 크기의 배) 본래 · 가장 좁게(이보다 좁히면 글자가 겹쳐 보인다)
    var W4_FS = 11, W4_FS_MIN = 9.5, W4_LS0 = -0.8 / 11, W4_LS1 = -1.2 / 11;
    // 바다갈라짐 시간 축(시) — 서버 자료가 09:00~18:00 안으로 온다. 축 끝에 닿은 막대는 그쪽을 각지게 + ‹ ›
    var PART_A0 = 9, PART_A1 = 18;
    var LV_CLS = { '매우좋음': 'l5', '좋음': 'l4', '보통': 'l3', '나쁨': 'l2', '매우나쁨': 'l1', '체험불가': 'l0', '폐장': 'lx' };

    function _num(v) { var n = parseFloat(v); return isFinite(n) ? n : null; }
    function _rng(a, b, unit, d) {
        var x = _num(a), y = _num(b); d = d == null ? 1 : d;
        if (x == null && y == null) return '';
        if (x == null || y == null || Math.abs(x - y) < 1e-9) return (x != null ? x : y).toFixed(d) + unit;
        return x.toFixed(d) + '–' + y.toFixed(d) + unit;
    }
    function _one(v, unit, d) { var n = _num(v); return n == null ? '' : n.toFixed(d == null ? 1 : d) + unit; }

    /** 시간대(체험 가능 · 갈라짐) 하나를 표준 모양으로 — 갯벌체험 · 바다갈라짐이 같이 쓴다. b·e 는 'HH:MM' */
    function _winSlot(s) {
        var has = s.bgng && s.end && !(s.bgng === '00:00' && s.end === '00:00');
        return { level: s.totalIndex || '', air: _rng(s.minArtmp, s.maxArtmp, '°'), wind: _rng(s.minWspd, s.maxWspd, ''), weather: s.weather || '', window: has ? s.bgng + '–' + s.end : '', b: has ? s.bgng : '', e: has ? s.end : '' };
    }
    function _hm(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] + (+m[2]) / 60 : null; }

    /** 활동마다: 주소 · 지점 꺼내기 · 칸 하나(오전/오후/하루)를 표준 모양으로 */
    var ACT = {
        fish: { label: '바다낚시', url: '/api/fishing-index', view: 'fish', sub: ['갯바위', '선상'],
            places: function (d, S) { return d && d[S.fishSub] || {}; },
            slot: function (s) { return { level: s.totalIndex || '', wave: _rng(s.minWvhgt, s.maxWvhgt, 'm'), wtem: _rng(s.minWtem, s.maxWtem, '°'), wind: _rng(s.minWspd, s.maxWspd, ''), cur: _rng(s.minCrsp, s.maxCrsp, ''), air: _rng(s.minArtmp, s.maxArtmp, '°'), tide: s.tdlvHrCn || '', items: s.items || [] }; } },
        surf: { label: '서핑', url: '/api/surfing-index', view: 'surf', sub: ['초급', '중급', '상급'],
            places: function (d) { return d && d.beaches || {}; },
            slot: function (s, S) { var g = s.grades || {}; return { level: g[S.surfSub] || '', wave: _one(s.avgWvhgt, 'm'), period: _one(s.avgWvpd, '초'), wind: _one(s.avgWspd, ''), wtem: _one(s.avgWtem, '°'), grades: g }; } },
        scuba: { label: '스킨스쿠버', url: '/api/scuba-index', view: 'scuba',
            places: function (d) { return d && d.places || {}; },
            slot: function (s) { return { level: s.totalIndex || '', wave: _rng(s.minWvhgt, s.maxWvhgt, 'm'), wtem: _rng(s.minWtem, s.maxWtem, '°'), cur: _rng(s.minCrsp, s.maxCrsp, ''), tide: s.tdlvHrCn || '' }; } },
        flat: { label: '갯벌체험', url: '/api/mudflat-index', view: 'flat',
            places: function (d) { return d && d.places || {}; },
            slot: _winSlot },
        part: { label: '바다갈라짐', url: '/api/sea-split-index', view: 'part', dayBars: true,
            places: function (d) { return d && d.places || {}; },
            slot: _winSlot },
        swim: { label: '해수욕', url: '/api/swimming-index', view: 'swim',
            places: function (d) { return d && d.places || {}; },
            slot: function (s) { return { level: s.totalIndex || (s.opnStat === '폐장' ? '폐장' : ''), wave: _one(s.maxWvhgt, 'm'), wtem: _one(s.avgWtem, '°'), air: _one(s.avgArtmp, '°'), wind: _one(s.maxWspd, ''), open: s.opnStat || '' }; } }
    };
    var ORDER = ['fish', 'surf', 'scuba', 'flat', 'part', 'swim'];

    // region = 권역(동해·서해·남해·제주) / weekend = 주말 묶음 번호(-1 꺼짐) / calm = 특보 없는 곳만
    var S = { act: 'fish', fishSub: '갯바위', surfSub: '초급', slot: -1, filter: '', sel: '', hov: '', region: '', weekend: -1, calm: false };
    var RANK_LV = { '5': '매우좋음', '4': '좋음', '3': '보통', '2': '나쁨', '1': '매우나쁨', '0': '체험불가', '-1': '폐장' };
    var WARN_CLS = { 3: 'warn', 2: 'adv', 1: 'pre' }, WARN_NAME = { 3: '경보', 2: '주의보', 1: '예비' };
    var BAN_KM = 2;                          // 지점에서 이 거리 안의 낚시통제구역을 「근처」로 본다
    var D = {}, LOAD = {};
    var M = { days: [], spots: [], updated: '' };
    var _root = null, _built = false, _on = false, _tabAtShow = '';
    var _map = null, _src = null, _layer = null, _fitKey = '';

    // ── 자료 ─────────────────────────────────────────────────────────────

    function _ymd(k) { return String(k).replace(/-/g, ''); }
    function _load(act) {
        var a = ACT[act];
        if (D[act] && Date.now() - D[act].at < 10 * 60 * 1000) return Promise.resolve(D[act].data);
        if (LOAD[act]) return LOAD[act];
        LOAD[act] = fetch(a.url).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (d) {
            LOAD[act] = null; if (d) D[act] = { at: Date.now(), data: d }; return d;
        });
        return LOAD[act];
    }

    /** 지점 목록 + 7일 + 칸(14) 을 만든다. slots[i] = 표준 칸 또는 null, 하루짜리면 오전·오후 둘 다 같은 칸(span 표시) */
    function _model() {
        var a = ACT[S.act], data = D[S.act] && D[S.act].data;
        var places = a.places(data, S);
        var today = new Date(), tk = today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
        var daySet = {};
        Object.keys(places).forEach(function (n) { Object.keys((places[n] && places[n].forecasts) || {}).forEach(function (k) { if (+_ymd(k) >= tk) daySet[_ymd(k)] = 1; }); });
        var days = Object.keys(daySet).sort().slice(0, 7);
        var spots = Object.keys(places).map(function (n) {
            var p = places[n] || {}, f = p.forecasts || {}, byDay = {};
            Object.keys(f).forEach(function (k) { byDay[_ymd(k)] = f[k]; });
            var slots = [], span = [];
            days.forEach(function (dk) {
                var v = byDay[dk];
                if (!v) { slots.push(null, null); span.push(false, false); return; }
                if (Array.isArray(v)) {
                    var ws = v.map(function (w) { return a.slot(w, S); }).sort(function (x, y) { return String(x.b).localeCompare(String(y.b)); });
                    var best = ws.reduce(function (m, w) { return !m || _rank(w.level) > _rank(m.level) ? w : m; }, null), one = null;
                    if (best) { one = {}; Object.keys(best).forEach(function (k) { one[k] = best[k]; }); one.windows = ws; one.window = ws.map(function (w) { return w.window; }).filter(Boolean).join(' · '); }
                    slots.push(one, one); span.push(true, true); return;
                }
                if (v['오전'] || v['오후']) { slots.push(v['오전'] ? a.slot(v['오전'], S) : null, v['오후'] ? a.slot(v['오후'], S) : null); span.push(false, false); return; }
                var k1 = Object.keys(v)[0], s1 = k1 ? a.slot(v[k1], S) : null;
                slots.push(s1, s1); span.push(true, true);
            });
            return { name: n, lat: _num(p.lat), lon: _num(p.lot), slots: slots, span: span, alert: p.alert || '' };
        });
        // 지점마다 해역 · 권역 · 특보 · (낚시만) 근처 낚시통제구역 — pc_place.js. 경계 자료가 아직 없으면 비워 두고, 오면 다시 그린다
        var P = window.PcPlace, zi = {};
        spots.forEach(function (sp) {
            sp.zone = P && P.isReady() && sp.lat != null ? P.zoneAt(sp.lat, sp.lon) : '';
            var info = sp.zone ? (zi[sp.zone] || (zi[sp.zone] = P.zoneInfo(sp.zone))) : null;
            sp.zinfo = info; sp.region = info ? info.region : ''; sp.warn = info ? info.top : 0;
            sp.bans = S.act === 'fish' && P && P.bansReady() && sp.lat != null ? P.bansNear(sp.lat, sp.lon, BAN_KM) : [];
        });
        // 주말 묶음 — 7일 안의 토·일을 이어진 것끼리. 오늘 오전이 이미 지났으면 그 칸은 뺀다
        var wk = [], hourNow = today.getHours();
        days.forEach(function (dk, di) {
            var d = new Date(+dk.slice(0, 4), +dk.slice(4, 6) - 1, +dk.slice(6, 8)), w = d.getDay();
            if (w !== 0 && w !== 6) return;
            var g = wk[wk.length - 1];
            if (!g || g.last !== di - 1) { g = { days: [], slots: [], last: di }; wk.push(g); }
            g.last = di; g.days.push(d);
            if (!(+dk === tk && hourNow >= 12)) g.slots.push(di * 2);
            g.slots.push(di * 2 + 1);
        });
        wk.forEach(function (g) { g.label = g.days.map(function (d) { return d.getDate() + '일(' + '일월화수목금토'[d.getDay()] + ')'; }).join(' · '); });
        M.wk = wk;
        if (S.weekend >= wk.length) S.weekend = -1;
        M.days = days; M.spots = spots; M.updated = data && data.updatedAt || '';
        M.key = S.act + '|' + (S.act === 'fish' ? S.fishSub : '') + '|' + spots.length;   // 지도 점을 다시 만들지 정하는 열쇠(서핑 실력은 색만 바뀐다)
        if (S.slot < 0 || S.slot >= days.length * 2) {
            var ti = days.indexOf(String(tk));
            S.slot = ti >= 0 ? ti * 2 + (today.getHours() >= 12 ? 1 : 0) : 0;
        }
    }

    function _lvAt(sp, i) { var s = sp.slots[i]; return s && s.level ? s.level : ''; }
    function _rank(lv) { return lv in LV_RANK ? LV_RANK[lv] : -2; }
    /** 주말 보기일 때 그 지점의 주말 칸 평균 순위(자료 없으면 null) */
    function _wkMean(sp) {
        var g = M.wk && M.wk[S.weekend]; if (!g) return null;
        var sum = 0, n = 0;
        g.slots.forEach(function (i) { var lv = _lvAt(sp, i); if (lv && lv in LV_RANK) { sum += LV_RANK[lv]; n++; } });
        return n ? sum / n : null;
    }
    /** 지금 보는 기준(고른 시간대 · 또는 주말 평균)의 등급. 주말 평균이 두 등급 한가운데면 나쁜 쪽으로 읽는다 */
    function _lvCur(sp) {
        if (S.weekend < 0) return _lvAt(sp, S.slot);
        var m = _wkMean(sp);
        return m == null ? '' : RANK_LV[String(Math.max(-1, Math.min(5, Math.ceil(m - 0.5))))];
    }
    function _curName() { return S.weekend >= 0 && M.wk[S.weekend] ? '주말 ' + M.wk[S.weekend].label + ' 평균' : _slotName(S.slot); }
    function _dimmed(sp) {          // 등급 말고 다른 거르기에 걸렸나(권역 · 특보 없는 곳만)
        if (S.region && sp.region !== S.region) return true;
        if (S.calm && sp.warn >= 2) return true;
        return false;
    }
    function _visibleSpots() {
        var list = M.spots.filter(function (sp) {
            if (_dimmed(sp)) return false;
            if (S.filter && _lvCur(sp) !== S.filter) return false;
            return true;
        });
        if (S.weekend >= 0) {
            list.forEach(function (sp) { var m = _wkMean(sp); sp._sc = m == null ? -9 : m; });
            list.sort(function (a, b) { return b._sc - a._sc || a.name.localeCompare(b.name, 'ko'); });
        } else list.sort(function (a, b) { return _rank(_lvAt(b, S.slot)) - _rank(_lvAt(a, S.slot)) || a.name.localeCompare(b.name, 'ko'); });
        return list;
    }

    // ── 뼈대 ─────────────────────────────────────────────────────────────

    function _build() {
        _built = true;
        _root = document.createElement('div');
        _root.id = 'pcx-life';
        _root.innerHTML =
            '<div class="pcx-bar pcl-bar">' +
              '<div class="pcl-acts" role="tablist" aria-label="활동">' + ORDER.map(function (k) { return '<button type="button" role="tab" data-act="' + k + '">' + ACT[k].label + '</button>'; }).join('') + '</div>' +
              '<span class="pcx-vsep"></span><div class="pcx-chips" data-lvchips></div><span class="pcx-grow"></span>' +
              '<span class="pcx-time" data-upd></span>' +
            '</div>' +
            '<section class="pcl-grid" aria-label="지점별 지수">' +
              '<div class="pcx-tools pcl-tools">' +
                '<div class="pcx-seg" data-rgseg role="group" aria-label="권역">' + ['', '동해', '서해', '남해', '제주'].map(function (r) { return '<button type="button" data-rg="' + r + '">' + (r || '전체') + '</button>'; }).join('') + '</div>' +
                '<div class="pcl-wk" data-wk></div>' +
                '<label class="pcx-toggle" title="풍랑·강풍 등 주의보·경보가 걸린 해역의 지점을 뺍니다"><input type="checkbox" id="pcl-calm"> 특보 없는 곳만</label>' +
                '<span class="pcx-grow"></span><span class="pcl-count" data-count></span>' +
              '</div>' +
              '<div class="pcl-head" data-head></div><div class="pcl-rows" data-rows role="listbox" tabindex="0" aria-label="지점 목록"></div>' +
              '<div class="pcx-foot pcl-foot" data-legend></div></section>' +
            '<aside class="pcl-side"><div class="pcl-mapwrap"><div id="pcl-map"></div><div class="pcx-tip" data-tip hidden></div></div>' +
              '<div class="pcl-detail" data-detail></div></aside>' +
            '<div class="pcx-tip pcl-ntip" data-ntip hidden></div>';      // 줄어든 이름의 전체 이름 말풍선 — _nameTip
        document.body.appendChild(_root);
        _root.addEventListener('click', _onClick);
        var rows = _root.querySelector('[data-rows]');
        rows.addEventListener('mouseover', function (e) { var r = e.target.closest('[data-spot]'); _hover(r ? r.getAttribute('data-spot') : '', null); });
        // 줄어든 이름의 전체 이름 말풍선 — 이름 위에 올리면 띄우고, 벗어나거나 목록 · 상세 칸이 굴러가면 감춘다
        _root.addEventListener('mouseover', function (e) { _nameTip(e.target.closest ? e.target.closest('[data-full]') : null); });
        _root.addEventListener('mouseleave', function () { _nameTip(null); });
        _root.addEventListener('scroll', function () { _nameTip(null); }, true);
        rows.addEventListener('mouseleave', function () { _hover('', null); });
        // 칸 폭이 바뀌면(창 크기 · 왼쪽 막대) 네 글자 등급을 얼마나 좁힐지 다시 잰다
        if (window.ResizeObserver) new ResizeObserver(function () { _fitWords(); }).observe(_root.querySelector('[data-head]'));
        _root.querySelector('#pcl-calm').addEventListener('change', function (e) { S.calm = e.target.checked; _render(); });
        document.addEventListener('keydown', _onKey);
    }

    function _onClick(e) {
        var b;
        if ((b = e.target.closest('button[data-act]'))) { if (S.act !== b.getAttribute('data-act')) { S.act = b.getAttribute('data-act'); S.sel = ''; S.filter = ''; S.slot = -1; S.weekend = -1; _fitKey = ''; _refresh(); } return; }
        if ((b = e.target.closest('[data-rg]'))) { S.region = b.getAttribute('data-rg'); _render(); _fitVisible(); return; }
        if ((b = e.target.closest('[data-wkg]'))) {
            var gi = +b.getAttribute('data-wkg');
            S.weekend = S.weekend === gi ? -1 : gi; S.filter = '';
            if (S.weekend < 0) S.slot = -1;                                                            // 주말을 끄면 오늘의 지금 시간대로(_model 이 다시 잡는다)
            else if (M.wk[gi] && M.wk[gi].slots.length) S.slot = M.wk[gi].slots[0];                    // 상세 칸이 주말 첫 칸을 보게
            _render(); return;
        }
        if (e.target.closest('[data-gozone]')) { _goZone(); return; }
        if ((b = e.target.closest('[data-subv]'))) { if (S.act === 'fish') S.fishSub = b.getAttribute('data-subv'); else S.surfSub = b.getAttribute('data-subv'); S.sel = ''; _fitKey = ''; _refresh(); return; }
        if ((b = e.target.closest('[data-lv]'))) { S.filter = S.filter === b.getAttribute('data-lv') ? '' : b.getAttribute('data-lv'); _render(); return; }
        if ((b = e.target.closest('[data-slot]'))) { S.slot = +b.getAttribute('data-slot'); if (S.weekend >= 0) { S.weekend = -1; S.filter = ''; } _render(); return; }
        if ((b = e.target.closest('[data-spot]'))) { _select(b.getAttribute('data-spot'), 'list'); return; }
        if (e.target.closest('[data-close]')) { _select('', ''); return; }
        if (e.target.closest('[data-openmap]')) { _openOnMap(); return; }
    }

    // ── 그리기 ───────────────────────────────────────────────────────────

    function _refresh() {
        if (!_built) return;
        _renderBar();
        _renderLegend();                                                      // 색 설명 줄은 자료를 받기 전에도 그려 둔다
        var rows = _root.querySelector('[data-rows]');
        if (!D[S.act]) {
            // 받는 중 = 목록 줄 모양의 스켈레톤(기록 57 — 모양은 pc_shell.css §16)
            var skh = '<span class="pcx-sr">' + ACT[S.act].label + ' 지수를 불러오는 중</span>';
            for (var si = 0; si < 16; si++) skh += '<div class="pcx-skrow" style="height:30px" aria-hidden="true"><span class="pcx-sk" style="width:' + (64 + (si * 37) % 70) + 'px"></span><span class="pcx-sk g"></span></div>';
            rows.innerHTML = '<div aria-busy="true">' + skh + '</div>';
            _root.querySelector('[data-lvchips]').innerHTML = '';             // 앞 활동의 칩·머리가 남지 않게
            var seg = _subSeg();                                              // 머리는 비우되 고르기 단추(갯바위/선상 · 서핑 실력)는 받는 중에도 둔다
            _root.querySelector('[data-head]').innerHTML = seg ? '<div class="pcl-hname pcl-hseg">' + seg + '</div>' : '';
        }
        _load(S.act).then(function (d) {
            if (!d) { rows.innerHTML = '<div class="pcx-empty">지수를 받지 못했습니다. 잠시 뒤 다시 열어 주세요.</div>'; return; }
            _render();
        });
    }

    function _renderBar() {
        _root.setAttribute('data-act', S.act);          // 화면별 모양(바다갈라짐은 줄을 크게) — pc_life.css
        var acts = _root.querySelectorAll('[data-act]');
        for (var i = 0; i < acts.length; i++) { var on = acts[i].getAttribute('data-act') === S.act; acts[i].classList.toggle('on', on); acts[i].setAttribute('aria-selected', on ? 'true' : 'false'); }
    }
    /** 표 머리 왼쪽 위의 고르기 단추 — 바다낚시 [갯바위|선상] · 서핑 [초급|중급|상급]. 고를 것이 없는 활동은 빈 글 */
    function _subSeg() {
        var sub = ACT[S.act].sub, cur = S.act === 'fish' ? S.fishSub : S.surfSub;
        if (!sub) return '';
        return '<div class="pcx-seg" data-sub role="group" aria-label="' + (S.act === 'fish' ? '낚시 종류' : '서핑 실력') + '">' +
            sub.map(function (v) { return '<button type="button" data-subv="' + v + '" class="' + (v === cur ? 'on' : '') + '" aria-pressed="' + (v === cur) + '">' + v + '</button>'; }).join('') + '</div>';
    }

    function _render() {
        if (!_built || !D[S.act]) return;
        _model();
        _renderBar();
        _root.querySelector('[data-upd]').textContent = M.updated ? '갱신 ' + M.updated.replace(/^\d{4}\.\s*/, '') : '';
        // 등급 칩 — 고른 시간대 기준
        var counts = {};
        M.spots.forEach(function (sp) { if (_dimmed(sp)) return; var lv = _lvCur(sp); if (lv) counts[lv] = (counts[lv] || 0) + 1; });
        _root.querySelector('[data-lvchips]').innerHTML = LV.filter(function (lv) { return counts[lv] || S.filter === lv; }).map(function (lv) {     // 켜 둔 칩은 0곳이어도 남긴다(끌 수 있게)
            return '<button type="button" class="pcx-chip' + (S.filter === lv ? ' on' : '') + '" data-lv="' + lv + '" aria-pressed="' + (S.filter === lv) + '"><i class="pcx-sw pcl-' + LV_CLS[lv] + '"></i>' + lv + ' <b>' + (counts[lv] || 0) + '</b></button>';
        }).join('');
        _renderTools();
        _renderHead();
        _renderRows();
        _renderLegend();
        _fitWords();
        _renderDetail();
        _ensureMap();
        _syncMarkers();
    }
    /** 표 아래 색 설명 줄 — 등급 색 + 쓰는 법. 해수욕은 「폐장」 도. 자료와 상관없어 받는 중에도 그린다 */
    function _renderLegend() {
        var lvs = LV.slice(0, 6).concat(S.act === 'swim' ? ['폐장'] : []);
        _root.querySelector('[data-legend]').innerHTML = lvs.map(function (lv) { return '<span class="pcx-lg"><i class="pcx-sw pcl-' + LV_CLS[lv] + '"></i>' + lv + '</span>'; }).join('') +
            '<span class="pcx-grow"></span><span>' + (ACT[S.act].dayBars ? '날짜를 누르면 그날의 갈라지는 시간 · <kbd>←</kbd><kbd>→</kbd> 날짜' : '칸 머리를 누르면 그 시간대로 정렬 · <kbd>←</kbd><kbd>→</kbd> 시간대') + ' · <kbd>↑</kbd><kbd>↓</kbd> 지점</span>';
    }
    /** 반나절 칸의 폭을 재서 네 글자 등급(매우좋음 · 매우나쁨 · 체험불가)이 칸 안에 들어가게 좁힌다 — 한 글자로 줄이지 않는다.
     *  순서: ① 글자 사이를 좁힘(W4_LS0 → W4_LS1) ② 그래도 모자라면 글자 크기를 줄임(W4_FS → W4_FS_MIN, 글자 사이는 크기에 비례)
     *        ③ PC 화면이 켜지는 가장 좁은 창처럼 그래도 모자랄 때만 글자 폭(장평)을 좁힘. 값은 #pcx-life 의 --pcl-w4-* (pc_life.css) */
    function _fitWords() {
        if (!_built) return;
        var b = _root.querySelector('.pcl-hslot'), w = b ? b.getBoundingClientRect().width : 0;
        if (!w) return;
        var m = document.createElement('span');
        m.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font-weight:700;font-size:' + W4_FS + 'px;line-height:1;letter-spacing:0';
        m.textContent = '매우좋음'; _root.appendChild(m);
        var em4 = (m.getBoundingClientRect().width || 4 * W4_FS) / W4_FS; _root.removeChild(m);      // 네 글자의 폭(글자 크기의 배)
        var avail = w - 2, fs = W4_FS, ls = W4_LS0, sx = 1;
        if (fs * (em4 + 4 * ls) > avail) {
            ls = Math.max(W4_LS1, (avail / fs - em4) / 4);
            if (fs * (em4 + 4 * ls) > avail) {
                fs = Math.max(W4_FS_MIN, Math.floor(avail / (em4 + 4 * ls) * 10) / 10);
                if (fs * (em4 + 4 * ls) > avail) sx = avail / (fs * (em4 + 4 * ls));
            }
        }
        _root.style.setProperty('--pcl-w4-fs', fs + 'px');
        _root.style.setProperty('--pcl-w4-ls', (ls * fs).toFixed(2) + 'px');
        _root.style.setProperty('--pcl-w4-sx', sx.toFixed(3));
        // 반나절 한 칸의 「체험불가」 는 낱말 뒤에 짙은 바탕을 깐다 — 그 바탕의 좌우 여백(최대 3px)을 칸에 남는 만큼만 준다(바탕이 칸을 넘지 않게).
        //   줄의 칸은 목록의 스크롤 막대만큼 표 머리의 칸보다 조금 좁아서, 줄이 있으면 줄의 칸을 잰다
        var rc = _root.querySelector('.pcl-row .pcl-c:not(.d2):not(.pcl-run)'), cw = rc && !rc.style.gridColumn ? rc.getBoundingClientRect().width : w - 1;
        _root.style.setProperty('--pcl-l0-px', Math.max(0, Math.min(3, (cw / sx - fs * (em4 + 4 * ls)) / 2 - 0.2)).toFixed(2) + 'px');
    }
    /** 칸이 좁아 「…」 로 줄어든 이름(표의 지점 이름 · 상세 칸의 낚시통제구역 이름 — [data-full])에 마우스를 올리면 전체 이름을 앱 모양 말풍선(.pcx-tip)으로 바로 띄운다.
     *  브라우저 기본 말풍선(title)은 1초쯤 늦고 흰 바탕이라 쓰지 않는다. 줄어들지 않은 이름에는 띄우지 않는다. el 이 없으면 감춘다 */
    var _ntEl = null;
    function _nameTip(el) {
        var tip = _root && _root.querySelector('[data-ntip]');
        if (!tip) return;
        if (!el || el.scrollWidth <= el.clientWidth + 0.5) { tip.hidden = true; _ntEl = null; return; }
        if (_ntEl === el && !tip.hidden) return;
        _ntEl = el; tip.textContent = el.textContent; tip.hidden = false;
        // 자리 — 이름 바로 아래, 글의 왼쪽 끝을 맞춘다. 아래에 자리가 없으면 이름 위에, 오른쪽으로 넘치면 화면 안으로 당긴다
        var rr = _root.getBoundingClientRect(), r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
        var x = r.left - rr.left - 10, y = r.bottom - rr.top + 6;
        if (y + th > rr.height - 4) y = r.top - rr.top - th - 6;
        tip.style.left = Math.max(4, Math.min(rr.width - tw - 4, x)) + 'px'; tip.style.top = Math.max(4, y) + 'px';
    }

    function _renderTools() {
        var rg = _root.querySelectorAll('[data-rg]');
        for (var i = 0; i < rg.length; i++) rg[i].classList.toggle('on', rg[i].getAttribute('data-rg') === S.region);
        _root.querySelector('[data-rgseg]').classList.toggle('wait', !(window.PcPlace && window.PcPlace.isReady()));
        _root.querySelector('[data-wk]').innerHTML = (M.wk || []).map(function (g, gi) {
            return '<button type="button" class="pcx-chip' + (S.weekend === gi ? ' on' : '') + '" data-wkg="' + gi + '" aria-pressed="' + (S.weekend === gi) + '" title="' + g.label + ' 의 평균 지수가 좋은 순으로 줄을 세웁니다">' +
                '<i class="fa-regular fa-calendar"></i>' + (gi === 0 ? '이번 주말' : '다음 주말') + ' <b>' + g.label + '</b></button>';
        }).join('');
        _root.querySelector('#pcl-calm').checked = S.calm;
    }

    function _dayLbl(dk) {
        var d = new Date(+dk.slice(0, 4), +dk.slice(4, 6) - 1, +dk.slice(6, 8)), t = new Date();
        var w = '일월화수목금토'[d.getDay()];
        return { top: d.toDateString() === t.toDateString() ? '오늘' : (d.getMonth() + 1) + '.' + d.getDate(), w: w, we: d.getDay() === 0 || d.getDay() === 6 };
    }
    function _slotName(i) { var dk = M.days[Math.floor(i / 2)]; if (!dk) return ''; var l = _dayLbl(dk); return l.top + '(' + l.w + ')' + (ACT[S.act].dayBars ? '' : ' ' + (i % 2 ? '오후' : '오전')); }

    /** 표 머리 오른쪽에 적는 「지금 보는 기준」 — 짧게: 오늘 오전 / 12.11(금) 오후 / 주말 평균 */
    function _headCur() {
        if (S.weekend >= 0 && M.wk[S.weekend]) return '주말 평균';
        var dk = M.days[Math.floor(S.slot / 2)]; if (!dk) return '';
        var l = _dayLbl(dk);
        return (l.top === '오늘' ? '오늘' : l.top + '(' + l.w + ')') + ' ' + (S.slot % 2 ? '오후' : '오전');
    }

    function _renderHead() {
        var n = M.days.length * 2;
        _root.style.setProperty('--pcl-n', n || 14);
        var wkOn = S.weekend >= 0 && !!M.wk[S.weekend];
        var wks = wkOn ? M.wk[S.weekend].slots : [];
        var isWk = function (di) { return wks.indexOf(di * 2) >= 0 || wks.indexOf(di * 2 + 1) >= 0; };
        var h, i;
        if (ACT[S.act].dayBars) {
            // 바다갈라짐 — 첫 줄: 날짜 단추 일곱 개(고른 날이 파란색) · 둘째 줄: 시간 눈금
            var curDay = Math.floor(S.slot / 2), span = PART_A1 - PART_A0;
            h = '<div class="pcl-hname">지점 · 해역 특보</div><div class="pcl-days" role="group" aria-label="날짜">';
            M.days.forEach(function (dk, di) {
                var l = _dayLbl(dk);
                h += '<button type="button" class="' + (l.we ? 'we' : '') + (isWk(di) ? ' wk' : '') + (di === curDay ? ' on' : '') + '" data-slot="' + (di * 2) + '" aria-pressed="' + (di === curDay) + '" title="' + _slotName(di * 2) + ' 의 갈라지는 시간 보기"><b>' + l.top + '</b> ' + l.w + '</button>';
            });
            h += '</div><div class="pcl-hmet">갈라지는 동안 · 이번 주</div><div class="pcl-hname pcl-hsub"></div><div class="pcl-hax" aria-hidden="true">';
            for (i = PART_A0; i <= PART_A1; i++) h += '<s class="' + (i % 3 === 0 ? 'maj' : '') + '" style="left:' + ((i - PART_A0) / span * 100).toFixed(2) + '%' + (i === PART_A0 ? ';transform:none' : i === PART_A1 ? ';transform:translateX(-100%)' : '') + '">' + i + (i === PART_A1 ? '시' : '') + '</s>';
            h += '</div><div class="pcl-hmet pcl-hsub"></div>';
            _root.querySelector('[data-head]').innerHTML = h;
            return;
        }
        // 첫 칸: 고르기 단추(갯바위/선상 · 서핑 실력)가 있으면 윗줄 = 단추 · 아랫줄 = 「지점 · 해역 특보」. 단추가 없는 활동은 그 글을 윗줄에 적고 아랫줄을 비운다
        var seg = _subSeg();
        h = seg ? '<div class="pcl-hname pcl-hseg">' + seg + '</div>' : '<div class="pcl-hname">지점 · 해역 특보</div>';
        M.days.forEach(function (dk, di) {
            var l = _dayLbl(dk);
            h += '<div class="pcl-hday' + (l.we ? ' we' : '') + (isWk(di) ? ' wk' : '') + '" style="grid-column:span 2"><b>' + l.top + '</b> ' + l.w + '</div>';
        });
        // 마지막 칸: 한 줄 — 「오늘 오전 파고 · 수온」(앞의 시간대만 하늘색). 주말 보기면 값이 평균 등급이라 「주말 평균」 만
        h += '<div class="pcl-hmet"><span class="pcl-hcur">' + _headCur() + '</span>' + (wkOn ? '' : ' ' + _metLabel()) + '</div>';
        h += '<div class="pcl-hname pcl-hsub">' + (seg ? '지점 · 해역 특보' : '') + '</div>';
        for (i = 0; i < n; i++) h += '<button type="button" class="pcl-hslot' + ((wks.length ? wks.indexOf(i) >= 0 : i === S.slot) ? ' on' : '') + '" data-slot="' + i + '" title="' + _slotName(i) + ' 기준으로 정렬">' + (i % 2 ? '오후' : '오전') + '</button>';
        h += '<div class="pcl-hmet pcl-hsub"></div>';
        _root.querySelector('[data-head]').innerHTML = h;
    }
    function _metLabel() { return S.act === 'part' ? '갈라지는 시간' : S.act === 'flat' ? '기온 · 풍속' : '파고 · 수온'; }
    function _met(s) {
        if (!s) return '';
        if (S.act === 'part') return s.window || '갈라짐 없음';
        if (S.act === 'flat') return [s.air, s.wind ? s.wind + 'm/s' : ''].filter(Boolean).join(' · ');
        return [s.wave, s.wtem].filter(Boolean).join(' · ');
    }

    function _renderRows() {
        _nameTip(null);          // 줄을 새로 그리면 말풍선이 가리키던 이름이 없어진다
        var list = _visibleSpots(), n = M.days.length * 2, h = '';
        var wks = S.weekend >= 0 && M.wk[S.weekend] ? M.wk[S.weekend].slots : null;
        var isCur = function (i) { return wks ? wks.indexOf(i) >= 0 : i === S.slot; };
        var cnt = _root.querySelector('[data-count]'); if (cnt) cnt.textContent = list.length + ' / ' + M.spots.length + '곳';
        var part = !!ACT[S.act].dayBars;
        list.forEach(function (sp) {
            h += '<div class="pcl-row' + (sp.name === S.sel ? ' sel' : '') + '" data-spot="' + _esc(sp.name) + '" role="option" aria-selected="' + (sp.name === S.sel) + '">';
            h += '<div class="pcl-name"><span data-full>' + _esc(sp.name) + '</span>' + _badges(sp) + '</div>';
            if (part) { h += _partCells(sp) + '</div>'; return; }
            // 칸을 먼저 모은다(하루짜리는 오전 칸이 두 칸을 차지) — 이어진 폐장 · 체험불가는 날짜 구분 없이 하나의 막대로 잇는다
            var cells = [], i, c;
            for (i = 0; i < n; i++) {
                if (sp.span[i] && i % 2 === 1) continue;
                var s0 = sp.slots[i];
                cells.push({ i: i, w: sp.span[i] ? 2 : 1, s: s0, lv: s0 && s0.level ? s0.level : '' });
            }
            for (c = 0; c < cells.length; c++) {
                var x = cells[c], lv = x.lv, run = 1, cols = x.w;
                if (lv === '폐장' || lv === '체험불가') while (c + run < cells.length && cells[c + run].lv === lv) { cols += cells[c + run].w; run++; }
                if (run > 1) {       // 묶인 막대 — 고른 시간대의 흰 테는 그리지 않는다(표 머리의 켜진 단추가 알려 준다)
                    h += '<span class="pcl-c pcl-' + LV_CLS[lv] + ' pcl-run' + (cols >= 3 ? ' wide' : '') + '" style="grid-column:span ' + cols + '" title="' + lv + '" aria-label="' + lv + '"><b>' + lv + '</b></span>';
                    c += run - 1; continue;
                }
                var cur = isCur(x.i) || (x.w === 2 && isCur(x.i + 1));
                var cls = 'pcl-c ' + (lv ? 'pcl-' + (LV_CLS[lv] || 'lu') : 'pcl-none') + (cur ? ' cur' : '');
                var tip = _slotName(x.i) + (x.w === 2 ? '(하루)' : '') + ' · ' + (lv || '자료 없음') + (x.s ? ' · ' + _met(x.s) : '');
                var txt;
                if (lv === '체험불가' && x.w === 2) { txt = '<b>체험불가</b>'; cls += ' pcl-run'; }                             // 하루 칸 하나 — 막대와 같은 모양
                else if (lv === '폐장' && x.w === 2) txt = '폐장';
                else if (LV_WORD[lv]) { txt = '<span class="w">' + LV_WORD[lv] + '</span>'; if (x.w === 2) cls += ' d2'; }        // 늘 낱말 전체(반나절 한 칸의 체험불가 · 폐장도). 하루 칸(d2)은 넓어 좁히지 않는다
                else txt = '';
                h += '<span class="' + cls + '"' + (x.w === 2 ? ' style="grid-column:span 2"' : '') + ' title="' + _esc(tip) + '" aria-label="' + _esc(tip) + '">' + txt + '</span>';
            }
            var met = wks ? (_lvCur(sp) ? '평균 ' + _lvCur(sp) : '자료 없음') : _met(sp.slots[S.slot]);
            h += '<div class="pcl-met" title="' + _esc(met) + '">' + _esc(met) + '</div></div>';
        });
        var rows = _root.querySelector('[data-rows]');
        rows.innerHTML = h || '<div class="pcx-empty">조건에 맞는 지점이 없습니다. 거르기를 풀어 보세요.</div>';
    }

    // ── 바다갈라짐: 고른 하루의 시간 축(PART_A0~PART_A1 시)에 갈라지는 시간 막대 ─────────────

    function _dur(m) { var hh = Math.floor(m / 60), mm = m % 60; return hh ? hh + '시간' + (mm ? ' ' + mm + '분' : '') : mm + '분'; }
    /** 그날의 갈라지는 시간대(시작 · 끝이 있는 것만) — 시작 시각 순서(서버 순서가 뒤바뀌어 오는 날이 있다) */
    function _wins(s) {
        return ((s && s.windows) || []).map(function (w) { return { b: w.b, e: w.e, level: w.level, hb: _hm(w.b), he: _hm(w.e) }; })
            .filter(function (w) { return w.hb != null && w.he != null && w.he > w.hb; })
            .sort(function (a, b) { return a.hb - b.hb; });
    }
    function _winBest(ws) { return ws.reduce(function (m, w) { return !m || _rank(w.level) > _rank(m.level) ? w : m; }, null); }
    /** 바다갈라짐 한 줄의 가운데(시간 축 + 막대 + 막대 아래 갈라지는 시간) · 오른쪽 칸(합친 시간 + 이번 주 띠) */
    function _partCells(sp) {
        var di = Math.floor(S.slot / 2), s = sp.slots[di * 2], ws = _wins(s), span = PART_A1 - PART_A0;
        var pos = function (x) { return Math.max(0, Math.min(100, (x - PART_A0) / span * 100)); };
        var day = _slotName(di * 2), g = '', bars = '', un = '', tot = 0, said = [], t;
        for (t = PART_A0 + 1; t < PART_A1; t++) g += '<u class="' + (t % 3 === 0 ? 'maj' : '') + '" style="left:' + pos(t).toFixed(2) + '%"></u>';
        ws.forEach(function (w) {
            var l = pos(w.hb), r = pos(w.he), wd = r - l, mins = Math.round((w.he - w.hb) * 60);
            var oL = w.hb <= PART_A0 + 1e-6, oR = w.he >= PART_A1 - 1e-6;      // 축 끝에 닿음 — 그 전부터 / 그 뒤까지 이어질 수 있다
            var inL = !oL && l < 7, inR = !oR && r > 93;                       // 축 끝에 바짝 붙은 시각 글은 막대 안쪽에 적는다(오른쪽 칸과 겹치지 않게)
            var cls = LV_CLS[w.level] || 'lu', dk = cls === 'l1' ? ' in1' : '';
            var tip = day + ' · ' + w.b + '–' + w.e + ' · ' + (w.level || '등급 없음') + ' · ' + _dur(mins);
            tot += mins; said.push(w.b + '–' + w.e + ' ' + (w.level || '') + ' ' + _dur(mins));
            if (!oL) bars += '<span class="' + (inL ? 'in' + dk : 'b') + '" style="left:' + l.toFixed(2) + '%">' + _esc(w.b) + '</span>';
            bars += '<i class="pcl-' + cls + (oL ? ' ol' : '') + (oR ? ' or' : '') + '" style="left:' + l.toFixed(2) + '%;width:' + wd.toFixed(2) + '%" title="' + _esc(tip) + '">' +
                (oL ? '<em class="l">‹</em>' : '') + (wd > 12 ? _esc(w.level || '') : '') + (oR ? '<em class="r">›</em>' : '') + '</i>';
            if (!oR) bars += '<span class="' + (inR ? 'b in' + dk : '') + '" style="left:' + r.toFixed(2) + '%">' + _esc(w.e) + '</span>';
            un += '<s style="' + (wd < 12 && oL ? 'left:0' : wd < 12 && oR ? 'right:0' : 'left:' + ((l + r) / 2).toFixed(2) + '%;transform:translateX(-50%)') + '">' + _dur(mins) + '</s>';
        });
        var none = s ? '갈라짐 없음' : '자료 없음';
        var h = '<span class="pcl-tl" role="img" aria-label="' + _esc(day + ' · ' + (ws.length ? said.join(', ') : none)) + '"><span class="pcl-tlbar">' + g + (bars || '<span class="none">' + none + '</span>') + '</span><span class="pcl-tldur">' + un + '</span></span>';
        var wkTip = [];
        var strip = M.days.map(function (dk, i) {
            var b = _winBest(_wins(sp.slots[i * 2])), l = _dayLbl(dk);
            wkTip.push(l.top + '(' + l.w + ') ' + (b ? b.level || '갈라짐' : '없음'));
            return '<i class="' + (b ? 'pcl-' + (LV_CLS[b.level] || 'lu') : 'none') + (i === di ? ' on' : '') + '"></i>';
        }).join('');
        h += '<div class="pcl-met pcl-wkc" title="' + _esc('이번 주 — ' + wkTip.join(' · ')) + '"><span>' + (ws.length ? _dur(tot) + (ws.length > 1 ? '<small>' + ws.length + '번</small>' : '') : '–') + '</span><em aria-hidden="true">' + strip + '</em></div>';
        return h;
    }
    /** 꼬리표에 적는 특보 이름 — 종류까지(풍랑주의보 · 풍랑경보 · 풍랑예비). 그 해역에 둘 이상이면 가장 높은 것 + 「+1」. alerts 는 pc_place.js zoneInfo 가 높은 순으로 준다 */
    function _warnName(z) {
        var a = z.alerts && z.alerts[0];
        if (!a || !a.warnType) return WARN_NAME[z.top];
        return a.warnType + (a.isPreliminary ? '예비' : (a.level || '')) + (z.alerts.length > 1 ? ' +' + (z.alerts.length - 1) : '');
    }
    /** 지점 이름 옆 꼬리표 — 그 지점이 속한 해역의 특보, (낚시) 근처 낚시통제구역 수 */
    function _badges(sp) {
        var h = '', z = sp.zinfo;
        if (z && z.top) h += '<span class="pcl-wb pcx-lv-' + WARN_CLS[z.top] + '" title="' + _esc(z.name + ' · ' + z.title + (z.lift ? ' · ' + (z.liftKind === 'pre' ? '발효 예상 ' : '해제 예상 ') + z.lift : '')) + '">' + _esc(_warnName(z)) + '</span>';
        if (sp.bans && sp.bans.length) h += '<span class="pcl-ban" title="' + _esc(BAN_KM + 'km 안 낚시통제구역 ' + sp.bans.length + '곳: ' + sp.bans.slice(0, 4).map(function (b) { return b.name; }).join(', ') + (sp.bans.length > 4 ? ' 외' : '')) + '"><i class="fa-solid fa-ban"></i>' + sp.bans.length + '</span>';
        return h;
    }

    // ── 지점 상세 ─────────────────────────────────────────────────────────

    function _renderDetail() {
        var box = _root.querySelector('[data-detail]');
        _nameTip(null);
        var sp = S.sel ? M.spots.filter(function (x) { return x.name === S.sel; })[0] : null;
        if (!sp) {
            var list = _visibleSpots().filter(function (x) { return _rank(_lvCur(x)) >= 4; }).slice(0, 5);
            box.innerHTML = '<div class="pcx-ihead"><div><h2>' + ACT[S.act].label + (ACT[S.act].sub ? ' · ' + (S.act === 'fish' ? S.fishSub : S.surfSub) : '') + '</h2><p>' + _curName() + ' 기준 · 지점을 고르면 ' + M.days.length + '일 상세가 나옵니다</p></div></div>' +
                '<div class="pcx-ibody"><div class="pcx-sec"><h3>' + (S.weekend >= 0 ? '주말에 좋은 곳' : '이 시간대 좋은 곳') + '</h3>' +
                (list.length ? '<div class="pcx-subz">' + list.map(function (x) { var lv = _lvCur(x); return '<div data-spot="' + _esc(x.name) + '" style="cursor:pointer"><span>' + _esc(x.name) + '</span>' + _chip(lv) + '</div>'; }).join('') + '</div>'
                    : '<div class="pcx-note">이 시간대에 「좋음」 이상인 지점이 없습니다.</div>') + '</div></div>';
            return;
        }
        var cur = sp.slots[S.slot];
        var rows = M.days.map(function (dk, di) {
            var am = sp.slots[di * 2], pm = sp.slots[di * 2 + 1], one = sp.span[di * 2], l = _dayLbl(dk), ref = pm || am;
            var cells = one ? '<td colspan="2">' + _chip(am && am.level) + '</td>' : '<td>' + _chip(am && am.level) + '</td><td>' + _chip(pm && pm.level) + '</td>';
            return '<tr class="' + (Math.floor(S.slot / 2) === di ? 'cur' : '') + '"><th>' + l.top + ' <small>' + l.w + '</small></th>' + cells + '<td>' + _esc(_met(ref)) + '</td></tr>';
        }).join('');
        var extra = '';
        if (cur && cur.items && cur.items.length) extra = '<div class="pcx-sec"><h3>어종별 · ' + _slotName(S.slot) + '</h3><div class="pcl-items">' + cur.items.map(function (it) { return '<div><span>' + _esc(it.fishName) + '</span>' + _chip(it.totalIndex) + '</div>'; }).join('') + '</div></div>';
        if (cur && cur.grades) extra = '<div class="pcx-sec"><h3>실력별 · ' + _slotName(S.slot) + '</h3><div class="pcl-items">' + ['초급', '중급', '상급'].map(function (g) { return '<div><span>' + g + '</span>' + _chip(cur.grades[g]) + '</div>'; }).join('') + '</div></div>';
        if (cur && cur.windows && cur.windows.length && cur.windows.some(function (w) { return w.window; })) extra = '<div class="pcx-sec"><h3>시간대 · ' + _slotName(S.slot).replace(/ 오[전후]$/, '') + '</h3><div class="pcl-items one">' + cur.windows.filter(function (w) { return w.window; }).map(function (w) { return '<div><span>' + _esc(w.window) + '</span>' + _chip(w.level) + '</div>'; }).join('') + '</div></div>';
        var facts = cur ? [['파고', cur.wave], ['주기', cur.period], ['수온', cur.wtem], ['기온', cur.air], ['풍속', cur.wind ? cur.wind + ' m/s' : ''], ['유속', cur.cur ? cur.cur + ' m/s' : ''], ['물때', cur.tide], ['날씨', cur.weather], ['개장', cur.open]]
            .filter(function (f) { return f[1]; }) : [];
        box.innerHTML = '<div class="pcx-ihead"><div><h2>' + _esc(sp.name) + '</h2><p>' + ACT[S.act].label + (sp.alert ? ' · ' + _esc(sp.alert) : '') + '</p></div>' +
            '<button type="button" class="pcx-iconbtn" data-close title="닫기 (Esc)" aria-label="닫기"><i class="fa-solid fa-xmark"></i></button></div>' +
            '<div class="pcx-ibody">' +
              '<div class="pcx-sec"><h3>' + _slotName(S.slot) + '</h3><div class="pcl-now">' + _chip(cur && cur.level, true) + '</div>' +
                (facts.length ? '<div class="pcl-facts">' + facts.map(function (f) { return '<div><span>' + f[0] + '</span><b>' + _esc(f[1]) + '</b></div>'; }).join('') + '</div>' : '') + '</div>' +
              _zoneSec(sp) +
              extra +
              '<div class="pcx-sec"><h3>' + M.days.length + '일 예보</h3><table class="pcl-week"><thead><tr><th></th><th>오전</th><th>오후</th><th>' + _metLabel() + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
              '<div class="pcx-sec"><div class="pcx-actions"><button type="button" class="pcx-btn" data-openmap><i class="fa-solid fa-map-location-dot"></i>지도 화면에서 보기</button></div></div>' +
            '</div>';
    }
    /** 지점 상세의 「이 지점의 바다」 — 속한 해역 · 지금 특보 · 해제 예상 · [이 해역 특보 보기] · (낚시) 근처 낚시통제구역 */
    function _zoneSec(sp) {
        var z = sp.zinfo;
        if (!z) return (window.PcPlace && window.PcPlace.isReady()) ? '' : '<div class="pcx-sec"><h3>이 지점의 바다</h3><div class="pcx-skbox" aria-busy="true"><span class="pcx-sk" style="width:62%;height:18px" aria-hidden="true"></span><span class="pcx-sk" style="width:40%" aria-hidden="true"></span><span class="pcx-sr">해역 경계를 불러오는 중</span></div></div>';
        var st = z.top ? '<span class="pcx-cell pcx-lv-' + WARN_CLS[z.top] + '">' + _esc(z.title) + '</span>' : '<span class="pcl-ok">특보 없음</span>';
        var lift = z.top && z.lift ? '<small>' + (z.liftKind === 'pre' ? '발효 예상 ' : '해제 예상 ') + _esc(z.lift) + '</small>' : '';
        var bans = '';
        if (sp.bans && sp.bans.length) bans = '<div class="pcl-banbox"><h4><i class="fa-solid fa-ban"></i>' + BAN_KM + 'km 안 낚시통제구역 ' + sp.bans.length + '곳</h4><ul>' +
            sp.bans.slice(0, 5).map(function (b) { return '<li><span data-full>' + _esc(b.name) + '</span><small>' + (b.km < 0.05 ? '바로 근처' : b.km.toFixed(1) + 'km') + (b.time ? ' · ' + _esc(b.time) : '') + '</small></li>'; }).join('') +
            '</ul><p>정확한 구역 경계는 「안전 → 출입통제·낚시금지」 지도에서 확인하세요.</p></div>';
        return '<div class="pcx-sec"><h3>이 지점의 바다</h3><div class="pcl-zone"><div><b>' + _esc(z.name) + '</b>' + (z.region ? '<em>' + z.region + '</em>' : '') + '</div><div>' + st + lift + '</div></div>' + bans +
            '<div class="pcx-actions" style="margin-top:10px"><button type="button" class="pcx-btn" data-gozone><i class="fa-solid fa-triangle-exclamation"></i>이 해역 특보 보기</button></div></div>';
    }
    /** [이 해역 특보 보기] — 사용자가 눌렀을 때: 특보 화면으로 가서 그 해역을 고른다 */
    function _goZone() {
        var sp = S.sel ? M.spots.filter(function (x) { return x.name === S.sel; })[0] : null;
        if (!sp || !sp.zone || !window.PcShell) return;
        var zn = sp.zone;
        window.PcShell.go('warn');
        setTimeout(function () { if (window.PcWarn) window.PcWarn.select(zn); }, 200);
    }
    /** 권역을 바꿨을 때 · 지점을 닫았을 때(orAll) 지도를 남은 점들에 맞춘다. orAll = 남은 점이 없으면 모든 지점에 맞춘다 */
    function _fitVisible(orAll) {
        if (!_map || !_src) return;
        var ext = ol.extent.createEmpty(), n = 0;
        _visibleSpots().forEach(function (sp) { if (sp.lat != null && sp.lon != null) { ol.extent.extend(ext, ol.proj.fromLonLat([sp.lon, sp.lat]).concat(ol.proj.fromLonLat([sp.lon, sp.lat]))); n++; } });
        if (!n && orAll && _src.getFeatures().length) { ext = _src.getExtent(); n = 1; }
        if (n) _map.getView().fit(ext, { padding: [40, 40, 40, 40], maxZoom: 9, duration: 250 });
    }
    function _chip(lv, big) { if (!lv) return '<span class="pcl-chip pcl-none">–</span>'; return '<span class="pcl-chip pcl-' + (LV_CLS[lv] || 'lu') + (big ? ' big' : '') + '">' + _esc(lv) + '</span>'; }
    function _esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

    function _openOnMap() {
        var v = ACT[S.act].view;
        hide();
        if (window.OceanMenu && typeof window.OceanMenu.openView === 'function') {
            if (document.body.getAttribute('data-active-tab') !== 'ocean-map-section' && typeof window.switchMainTab === 'function') window.switchMainTab('ocean-map-section');
            setTimeout(function () { window.OceanMenu.openView(v); }, 120);
        }
    }

    // ── 고르기 · 마우스 · 키보드 ───────────────────────────────────────────

    /** how: 'list' = 표에서 줄을 누름(줄은 제자리) · 'map' = 지도에서 점을 누름(그 줄을 올라올 수 있는 데까지 위로 — 표 아래에 빈 자리는 두지 않는다) ·
     *       그 밖(키보드 · 검색) = 보이는 곳까지만 움직임. name 이 비면 닫기 — 지도를 전체가 보이게 되돌린다 */
    function _select(name, how) {
        var had = !!S.sel;
        S.sel = name || '';
        var rows = _root.querySelectorAll('.pcl-row');
        for (var i = 0; i < rows.length; i++) { var on = rows[i].getAttribute('data-spot') === S.sel; rows[i].classList.toggle('sel', on); rows[i].setAttribute('aria-selected', on ? 'true' : 'false'); }
        _renderDetail();
        _restyle();
        if (!S.sel && had) _fitVisible(true);
        if (S.sel) {
            var sp = M.spots.filter(function (x) { return x.name === S.sel; })[0];
            if (sp && _map && sp.lat != null) {
                var c = ol.proj.fromLonLat([sp.lon, sp.lat]);
                if (!ol.extent.containsCoordinate(_map.getView().calculateExtent(_map.getSize()), c) || _map.getView().getZoom() < 8)
                    _map.getView().animate({ center: c, zoom: Math.max(_map.getView().getZoom(), 8), duration: 300 });
            }
            var r = _root.querySelector('.pcl-row.sel');
            if (r && how === 'map') { var box = _root.querySelector('[data-rows]'); box.scrollTop = r.offsetTop - box.querySelector('.pcl-row').offsetTop; }
            else if (r && how !== 'list') r.scrollIntoView({ block: 'nearest' });
        }
    }
    function _hover(name, px) {
        if (name === S.hov && !px) return;
        S.hov = name || '';
        var rows = _root.querySelectorAll('.pcl-row');
        for (var i = 0; i < rows.length; i++) rows[i].classList.toggle('hov', rows[i].getAttribute('data-spot') === S.hov);
        _restyle();
        var tip = _root.querySelector('[data-tip]');
        if (!S.hov || !px) { tip.hidden = true; return; }
        var sp = M.spots.filter(function (x) { return x.name === S.hov; })[0], s = sp && sp.slots[S.slot];
        tip.innerHTML = _esc(S.hov) + '<small>' + _curName() + ' · ' + _esc((sp && _lvCur(sp)) || '자료 없음') + (S.weekend < 0 && s && _met(s) ? ' · ' + _esc(_met(s)) : '') +
            (sp && sp.zinfo && sp.zinfo.top ? ' · ' + _esc(sp.zinfo.title) : '') + '</small>';
        // 자리 — 보통 점의 오른쪽 아래. 오른쪽(아래)에 자리가 없으면 왼쪽(위)에 띄우고, 그래도 넘치면 지도 안으로 당긴다
        tip.hidden = false; tip.style.transform = 'none';
        var wrap = tip.parentNode, tw = tip.offsetWidth, th = tip.offsetHeight, ww = wrap.clientWidth, wh = wrap.clientHeight;
        var x = px[0] + 12, y = px[1] + 12;
        if (x + tw > ww - 4) x = px[0] - 12 - tw;
        if (y + th > wh - 4) y = px[1] - 12 - th;
        tip.style.left = Math.max(4, Math.min(ww - tw - 4, x)) + 'px'; tip.style.top = Math.max(4, Math.min(wh - th - 4, y)) + 'px';
    }
    function _onKey(e) {
        if (!_on) return;
        var t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
        if (e.key === 'Escape') { if (typing) { t.blur(); return; } if (S.sel) _select('', ''); return; }
        if (typing) return;
        var n = M.days.length * 2;
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && n) {
            e.preventDefault();
            var st = ACT[S.act].dayBars ? 2 : 1;                       // 바다갈라짐은 하루씩, 나머지는 반나절씩
            S.slot = Math.max(0, Math.min(n / st - 1, Math.floor(S.slot / st) + (e.key === 'ArrowRight' ? 1 : -1))) * st;
            if (S.weekend >= 0) { S.weekend = -1; S.filter = ''; }
            _render(); return;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            var list = _visibleSpots(); if (!list.length) return;
            e.preventDefault();
            var i = list.findIndex(function (x) { return x.name === S.sel; });
            i = i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
            _select(list[i].name, '');
        }
    }

    // ── 지도 ─────────────────────────────────────────────────────────────

    // 지도 점 — 모바일 「해양생활」 지도와 같은 빛나는 점 + 점 아래 지점 이름
    //   (js/marine-life/fishing/fishing.js 의 LEVEL_COLORS · _resetMarkerStyle · _selectMarker 와 같은 그림. 그 파일은 본뜨기만 한다)
    //   [가운데 색, 바깥 색, 빛 색(r,g,b)]. 체험불가 · 폐장 · 자료 없음은 회색
    var DOT = { '매우좋음': ['#81D4FA', '#1565C0', '21,101,192'], '좋음': ['#81C784', '#2E7D32', '46,125,50'], '보통': ['#FFD54F', '#F9A825', '249,168,37'],
        '나쁨': ['#FFB74D', '#E65100', '230,81,0'], '매우나쁨': ['#EF9A9A', '#C62828', '198,40,40'] };
    var DOT_GRAY = ['#6B7280', '#111827', '0,0,0'];
    var _icons = {}, _styles = {};
    /** mode: '' 보통 때(14px) · 'h' 마우스를 올린 점(18px + 흰 테) · 's' 고른 점(22px · 가운데 흰색 + 흰 테) */
    function _icon(lv, mode) {
        var k = (DOT[lv] ? lv : '-') + mode;
        if (_icons[k]) return _icons[k];
        var c = DOT[lv] || DOT_GRAY, size = mode === 's' ? 22 : mode === 'h' ? 18 : 14;
        var cv = document.createElement('canvas'); cv.width = size; cv.height = size;
        var x = cv.getContext('2d'), cx = size / 2, r = size / 2 - 1;
        x.beginPath(); x.arc(cx, cx, r, 0, 2 * Math.PI); x.fillStyle = 'rgba(' + c[2] + ',' + (mode === 's' ? 0.8 : DOT[lv] ? 0.5 : 0.4) + ')'; x.fill();
        var g = x.createRadialGradient(cx, cx, 0, cx, cx, r - 1);
        if (mode === 's') { g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, c[0]); } else g.addColorStop(0, c[0]);
        g.addColorStop(1, c[1]);
        x.beginPath(); x.arc(cx, cx, r - 1, 0, 2 * Math.PI); x.fillStyle = g; x.fill();
        if (mode) { x.beginPath(); x.arc(cx, cx, r - 1, 0, 2 * Math.PI); x.strokeStyle = mode === 's' ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.9)'; x.lineWidth = 1.5; x.stroke(); }
        return (_icons[k] = cv);
    }
    function _style(f) {
        var name = f.get('name'), sp = f.get('sp'), lv = _lvCur(sp), dim = _dimmed(sp) || (S.filter && lv !== S.filter);
        var mode = name === S.sel ? 's' : name === S.hov ? 'h' : '';
        var key = name + '|' + (lv || '-') + '|' + mode + (dim ? 'd' : '');
        if (_styles[key]) return _styles[key];
        if (dim && !mode) return null;       // 거르기(권역 · 특보 없는 곳만 · 등급)에 걸린 점은 지도에서 숨긴다. 고른 지점만은 걸러져도 회색으로 남긴다
        var z = mode === 's' ? 30 : mode === 'h' ? 20 : _rank(lv) + 3;
        var cv = _icon(dim ? '' : lv, mode);
        var st = new ol.style.Style({
            image: new ol.style.Icon({ img: cv, imgSize: [cv.width, cv.height], anchor: [0.5, 0.5] }),
            text: new ol.style.Text({ text: name, font: 'bold 12px "Noto Sans KR", sans-serif', offsetY: mode === 's' ? 18 : mode === 'h' ? 16 : 14,
                fill: new ol.style.Fill({ color: '#ffffff' }), stroke: new ol.style.Stroke({ color: '#000000', width: 3 }) }),
            zIndex: z
        });
        return (_styles[key] = st);
    }
    function _restyle() { if (_layer) { _layer.changed(); } }
    function _ensureMap() {
        if (_map) { _map.updateSize(); return; }
        if (typeof ol === 'undefined') return;
        var layers = [];
        // 바탕 = 모바일 「해양생활」 지도의 「기본맵」 과 같은 층(밝은 그대로 — 어둡게 덮지 않는다)
        try { var k = window.oceanCreateKhoaLayer('BASEMAP_RLTM3857'); layers.push(new ol.layer.Tile({ source: k.getSource(), className: 'pcx-base' })); } catch (e) { /* 배경지도 없이 점만 */ }
        _src = new ol.source.Vector();
        _layer = new ol.layer.Vector({ source: _src, style: _style, zIndex: 10 });
        layers.push(_layer);
        _map = new ol.Map({ target: 'pcl-map', layers: layers, view: new ol.View({ center: ol.proj.fromLonLat([127.8, 35.9]), zoom: 6.3, minZoom: 5, maxZoom: 13 }),
            // [+] [−] 단추는 두지 않는다(휠 · 두 번 누르기 확대는 그대로)
            controls: ol.control.defaults.defaults({ zoom: false, rotate: false, attribution: false }).extend([new ol.control.Attribution({ collapsible: false })]) });
        _map.on('pointermove', function (e) {
            if (e.dragging) return;
            var f = _map.forEachFeatureAtPixel(e.pixel, function (x) { return x; }, { hitTolerance: 4 });
            _hover(f ? f.get('name') : '', f ? e.pixel : null);
            _map.getTargetElement().style.cursor = f ? 'pointer' : '';
        });
        _map.getViewport().addEventListener('mouseleave', function () { _hover('', null); });
        _map.on('singleclick', function (e) { var f = _map.forEachFeatureAtPixel(e.pixel, function (x) { return x; }, { hitTolerance: 4 }); if (f) _select(f.get('name'), 'map'); });
    }
    function _syncMarkers() {
        if (!_src || M.key == null) return;                    // 자료가 아직 없으면(지도가 먼저 준비됨) 그리지 않는다
        var key = M.key;
        _styles = {};
        if (key !== _src.get('key')) {
            _src.clear();
            _src.addFeatures(M.spots.filter(function (sp) { return sp.lat != null && sp.lon != null; }).map(function (sp) {
                var f = new ol.Feature({ geometry: new ol.geom.Point(ol.proj.fromLonLat([sp.lon, sp.lat])), name: sp.name }); f.set('sp', sp); return f;
            }));
            _src.set('key', key);
        } else {
            var by = {}; M.spots.forEach(function (sp) { by[sp.name] = sp; });
            _src.getFeatures().forEach(function (f) { if (by[f.get('name')]) f.set('sp', by[f.get('name')], true); });
        }
        if (_fitKey !== key && _src.getFeatures().length && _map.getSize() && _map.getSize()[0] > 0) {
            _map.getView().fit(_src.getExtent(), { padding: [40, 40, 40, 40], maxZoom: 9 }); _fitKey = key;
        }
        _restyle();
    }

    // ── 켜고 끄기 ─────────────────────────────────────────────────────────

    function show() {
        if (!document.body.classList.contains('pc-mode')) return;
        if (!_built) _build();
        _on = true; _tabAtShow = document.body.getAttribute('data-active-tab') || '';
        document.body.classList.add('pcx-life-on');
        _refresh();
        var P = window.PcPlace;
        if (P && !P.isReady()) P.ready().then(function (ok) { if (ok && _on) _render(); });
        if (P && !P.bansReady()) P.loadBans().then(function (ok) { if (ok && _on && S.act === 'fish') _render(); });
        setTimeout(function () { _ensureMap(); if (_map) _map.updateSize(); _syncMarkers(); }, 30);
        if (window.PcShell) window.PcShell.sync();
    }
    function hide() {
        if (!_on) return;
        _on = false; _nameTip(null);
        document.body.classList.remove('pcx-life-on');
        if (window.PcShell) window.PcShell.sync();
    }
    // 다른 길(특보 알약 · 메뉴)로 앱 화면이 바뀌거나 PC 화면이 꺼지면 물러난다
    document.addEventListener('DOMContentLoaded', function () {
        new MutationObserver(function () {
            if (!_on) return;
            if (!document.body.classList.contains('pc-mode') || (document.body.getAttribute('data-active-tab') || '') !== _tabAtShow) hide();
        }).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-active-tab'] });
    });
    window.addEventListener('resize', function () { if (_on) setTimeout(function () { if (_map) _map.updateSize(); _fitWords(); }, 50); });

    /** 통합 검색(pc_search.js)용 — 모든 활동의 지점 이름. 처음 부를 때 다섯 주소를 한 번씩 받는다 */
    function names() {
        return Promise.all(ORDER.map(_load)).then(function () {
            var out = [];
            ORDER.forEach(function (act) {
                var d = D[act] && D[act].data; if (!d) return;
                if (act === 'fish') ['갯바위', '선상'].forEach(function (sub) { Object.keys(d[sub] || {}).forEach(function (n) { out.push({ act: act, sub: sub, name: n, label: ACT[act].label + ' · ' + sub }); }); });
                else Object.keys(ACT[act].places(d, S)).forEach(function (n) { out.push({ act: act, name: n, label: ACT[act].label }); });
            });
            return out;
        });
    }
    /** 통합 검색에서 지점을 고름 → 그 활동 화면을 띄우고 그 지점을 고른다 */
    function goTo(act, name, sub) {
        if (!ACT[act]) return;
        S.act = act; if (sub) S.fishSub = sub; S.sel = ''; S.filter = ''; S.slot = -1; S.region = ''; S.weekend = -1; S.calm = false; _fitKey = '';
        show();
        _load(act).then(function (d) { if (d) { _render(); _select(name, ''); } });
    }

    /** 모든 활동의 지점 좌표 — 「좌표에서 가까운 지점」 찾기(pc_place.js spotsNear)용. [{act, sub, name, label, lat, lon}] */
    function spots() {
        return Promise.all(ORDER.map(_load)).then(function () {
            var out = [];
            var add = function (act, sub, places) {
                Object.keys(places || {}).forEach(function (n) {
                    var p = places[n] || {}, lat = _num(p.lat), lon = _num(p.lot);
                    if (lat != null && lon != null) out.push({ act: act, sub: sub, name: n, label: ACT[act].label + (sub ? ' · ' + sub : ''), lat: lat, lon: lon });
                });
            };
            ORDER.forEach(function (act) {
                var d = D[act] && D[act].data; if (!d) return;
                if (act === 'fish') { add(act, '갯바위', d['갯바위']); add(act, '선상', d['선상']); }
                else add(act, '', ACT[act].places(d, S));
            });
            return out;
        });
    }

    window.PcLife = { show: show, hide: hide, isOn: function () { return _on; }, names: names, goTo: goTo, spots: spots,
        raw: function (act) { return ACT[act] ? _load(act) : Promise.resolve(null); }, _state: S,
        _debug: function () { return { n: _src && _src.getFeatures().length, z: _map && _map.getView().getZoom(), size: _map && _map.getSize(), fit: _fitKey, layers: _map && _map.getLayers().getLength() }; } };
})();
