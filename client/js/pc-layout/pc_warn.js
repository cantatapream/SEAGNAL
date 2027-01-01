/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_warn.js
 * 역할  : PC 화면 2차 — 「특보정보」를 PC 전용으로 새로 그린다(휴대폰 아코디언 카드를 옮겨 놓지 않는다).
 *         ┌ 요약·필터 줄: 「풍랑 [n 경보][n 주의보][n 예비특보] │ 태풍 …」 숫자 단추(누르면 그것만 거르기) · 기준시각
 *         ├ 왼쪽 해역 표: 맨 위에 해역(전체/동해/서해/남해/제주) 단추 + 「특보 해역만」. 해역을 한 줄씩 — 특보등급 뱃지 하나 · 발효/해제 시각 ·
 *         │   앞으로 3일 특보 기간 막대(지금 선). 바뀔 예정인 해역은 그 줄만 두 줄(아래 점선 칸에 다가오는 특보)
 *         │   ※ 2026-12-09 특보 캔버스 시안 1단계 반영(설계기록 `PC화면_시안_설계기록_특보.md` 9장). 모양은 pc_warn.css
 *         ├ 가운데 특보 지도: 해역을 가장 센 특보 색으로 칠함(경보 빨강 · 주의보 주황 · 예비 빗금). 표와 마우스가 서로 이어진다
 *         └ 오른쪽 상세 칸: 고른 해역의 특보 시각 · 평균 파고/풍속 · 연안·평수구역 · 최근 통보. 고른 것이 없으면 전국 개요 + 기상청 전망
 * ----------------------------------------------------------------------------
 * [자료] 앱이 이미 받아 둔 것만 읽는다 — 서버에 새로 묻지 않는다.
 *  · window.appState.alerts · appState.coastalAlerts · appState.lastUpdated (forecast/alerts/data.js)
 *  · SEA_REGIONS · SUB_REGION_ZONES · COASTAL_MAPPING (core/config.js — 해역 목록과 묶음)
 *  · window.ZoneAvg.getAverages (forecast/alerts/zone_avg.js — 해역 평균 파고·풍속)
 *  · window.OceanWarnZone.loadFeatures · getMainZoneName · getSubFullName (ocean-map/warnings/ocean_warn_zone.js — 해역 경계)
 *  · window.oceanCreateKhoaLayer (ocean-map/map/ocean_map.js — 배경지도, 어둡게 걸러 쓴다)
 *  · 기상청 전망 글: #ultra-short-forecast-body · #short-term-forecast-body 를 읽기 전용으로 베낀다(outlook/marine_forecast.js 가 그린다)
 *  · window.zoneEscalations (forecast/alerts/escalation.js — 격상 가능성 안내. 읽기만 한다. 뱃지의 ▲▼ 는 기록 68에서 뺐다 — window.zoneTrend 는 이제 쓰지 않는다)
 *  · window.lapsedPrelims · lapsedKid (forecast/alerts/prelim_lapsed.js — 예고시간이 발표 없이 지난 예비. 표의 회색 줄 · 상세 칸 안내)
 *  · window.RegionalForecast (forecast/outlook/marine_forecast.js 의 읽기 전용 창구 — 지방청 단기 전망의 AI 해상 기상 요약. 2026-12-09 사용자 승인)
 *    앱이 그 자료를 받아 두지 않은 기기(관심 기상청을 안 고른 기기)에서는 이 화면이 같은 주소(GET /api/regional-forecast)를 한 번 읽는다 — 「새로 묻지 않는다」의 예외
 *  · 「특보정보 통보 이력」: 특보가 걸린 해역을 고르면 GET /api/zone-bulletins?zone=해역 이름 을 읽는다(휴대폰 📋 창과 같은 자료 — alert_history.js showZoneBulletins.
 *    사용자 2026-12-12, 특보 기록 86) — 「새로 묻지 않는다」의 둘째 예외. 5분 동안 기억하고 저장하지 않는다. 기상부이 「지난 3일 관측」(GET /api/buoy-history)도 같은 식의 읽기다
 * [지키는 것] PC 화면이 꺼져 있으면 아무것도 하지 않는다 · 기존 버튼을 프로그램으로 누르지 않는다.
 *   저장하지 않는다 — 예외: 끌어서 바꾼 너비만 localStorage 에 둔다. 표 · 오른쪽 칸 너비 두 값(pcx_warn_listw · pcx_warn_inspw — 사용자 결정, 특보 기록 56)과
 *   표 머리줄에서 바꾼 네 칸의 비율(pcx_warn_colw — 사용자 결정, 특보 기록 70 · 71). 서버로는 보내지 않는다.
 *   또 하나: 「AI 해상 기상 요약」에서 마지막으로 고른 지방청(pcx_warn_fcoffice — 사용자 결정, 특보 기록 75). 이것도 그 브라우저에만 둔다
 *   [통보문 원문]은 사용자가 누를 때 window.showZoneBulletins(alert_history.js — 휴대폰 📋 와 같은 창)를 부른다.
 *   「격상 가능성」 칸의 [통보문]은 그 안내가 적힌 원문을 바로 연다 — window.openKmaIframeModal(shared/ui/ui_modal.js, 앱의 📋 와 같은 창. 기록 73).
 * [연계] js/pc-layout/pc_shell.js(PcShell.setWarnCount) · js/pc-layout/pc_layout.js(_afterTab — 이 화면이 있으면 1차 특보 지도를 만들지 않는다) ·
 *        다른 화면이 읽어 쓰는 것(window.PcWarn — 읽기 전용): liftOf · when(생활지수 배지 · pc_place.js) · dl · upFormalAt · escDocOpen(해양지도 지점 창의 특보 말풍선 — pc_map.js. 특보 기록 81) ·
 *        모양은 pc_shell.css §5(처음 것) + pc_warn.css(2026-12-09 시안 반영분 — pc_shell.css 뒤에 읽혀 덮어쓴다) ·
 *        지도의 「겹쳐 보기」(파고 · 바람 · 유속 색칠 + 흰 입자)는 js/pc-layout/pc_warn_overlay.js(window.PcWarnOverlay.attach · shown)
 * [로드 순서] js/pc-layout/pc_shell.js 다음 · js/pc-layout/pc_warn_overlay.js 바로 다음
 * ============================================================================
 */
(function () {
    'use strict';

    var RANK = { '경보': 3, '주의보': 2, '예비': 1 };
    var LV_CLASS = { 3: 'warn', 2: 'adv', 1: 'pre' };
    var LV_NAME = { 3: '경보', 2: '주의보', 1: '예비' };
    var REGIONS = ['동해', '서해', '남해', '제주'];
    var SPAN_H = 72;                          // 기간 막대가 보여 주는 시간(지금 3시간 전부터 72시간)

    var S = { region: '', filter: '', onlyActive: false, sel: '', hov: '', insp: true, fcTab: 'ultra', fcOffice: '', hovSub: '', selSub: '', subOpen: {}, histOpen: false, buoy: '' };          // hovSub · selSub = 지도에서 올린 · 고른 연안바다/평수구역(전체 이름) · subOpen = 해역 상세에서 펼친 구역 줄 · histOpen = 통보 이력 펼침 · buoy = 펼친 부이(번호). 뒤의 셋은 해역을 바꾸면 처음으로
    var M = { zones: [], byName: {}, types: [], combos: [], counts: { warn: 0, adv: 0, pre: 0 }, r0: 0, r1: 0 };
    var KST = 9 * 3600e3;
    var LS_W = { list: 'pcx_warn_listw', insp: 'pcx_warn_inspw' };   // 끌어서 바꾼 칸 너비(px, 특보 기록 56)
    var LS_COL = 'pcx_warn_colw';                                    // 표 머리줄에서 바꾼 네 칸의 비율 「특보구역,특보등급,발효/해제,3일 막대」(특보 기록 70 · 71). PC 화면이 저장하는 것은 이 셋과 아래 하나뿐
    var LS_OFF = 'pcx_warn_fcoffice';                                // 「AI 해상 기상 요약」에서 마지막으로 고른 지방청의 번호(특보 기록 75) — 다시 고르기 전까지, 껐다 켜도 그대로
    var _root = null, _built = false, _visible = false;
    var _map = null, _view = null, _mainSrc = null, _subSrc = null, _fillL = null, _lineL = null, _fitted = false, _loading = false;
    var _styleCache = {}, _hatch = null;

    // ── 자료 ─────────────────────────────────────────────────────────────

    function _rank(a) { return a.isPreliminary ? 1 : (RANK[a.level] || 0); }
    function _alertTitle(a) { return a.isPreliminary ? a.warnType + ' 예비특보' : a.warnType + a.level; }
    // 강풍특보는 해상 특보구역과 다른 구역을 쓴다 — 이 화면(해상 특보구역 표 · 지도)에서는 세지도 그리지도 않는다(사용자 2026-12-08, 특보 기록 13)
    function _skip(a) { return String((a && a.warnType) || '').indexOf('강풍') >= 0; }
    function _isTy(a) { return String((a && a.warnType) || '').indexOf('태풍') >= 0; }
    /** 등급 글자만 보고 고른 급 — 앱 자료에서 isPreliminary 는 「아직 발효 전」(발표된 정식 특보 포함)이고, 진짜 예비특보는 level 이 「예비」다(alerts/escalation.js zoneTrend 설명) */
    function _lvOf(a) { var l = String((a && a.level) || ''); return l.indexOf('경보') >= 0 ? 3 : l.indexOf('주의') >= 0 ? 2 : 1; }
    /** 지금 발효 중인 특보를 높은 것부터: 종류 먼저(태풍 > 풍랑 > 그 밖), 같으면 등급(경보 > 주의보) */
    function _curScore(a) { return (_isTy(a) ? 20 : String(a.warnType || '').indexOf('풍랑') >= 0 ? 10 : 0) + _lvOf(a); }
    function _escList(name, cur, ups) {
        try { return typeof window.zoneEscalations === 'function' ? window.zoneEscalations(name, { current: cur, upcoming: ups }) || [] : []; } catch (e) { return []; }
    }
    /** 격상 가능성 안내의 글 — 예: { title:'풍랑 경보 격상 가능성', badge:'풍랑경보', cls:'pcx-lv-warn', day:'9일', word:'오전', span:'(06시~12시)', at:Date|null(예상 구간이 시작하는 시각) } */
    function _escInfo(it) {
        var ty = it.kind === 'typhoon', o = { ty: ty, title: ty ? '태풍 특보 격상 가능성' : '풍랑 경보 격상 가능성', badge: ty ? '' : '풍랑경보', cls: 'pcx-lv-warn', day: '', word: '', span: '', at: null };
        var m = /^([^(]*)(?:\((\d{1,2})시\s*~\s*(\d{1,2})시\))?/.exec(String(it.label || ''));
        o.word = m ? m[1].trim() : ''; o.span = m && m[2] ? '(' + m[2] + '시~' + m[3] + '시)' : '';
        if (typeof it.dayMs === 'number' && isFinite(it.dayMs)) {
            var d = new Date(it.dayMs + KST);          // 날짜는 한국 시각으로 센다(escalation.js whenText 와 같다)
            o.day = d.getUTCDate() + '일';
            if (m && m[2]) o.at = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), +m[2]) - KST);
        }
        return o;
    }
    /** 그 안내가 적힌 원문의 주소 — 앱(alerts/escalation.js renderZoneEscalation 의 📋)과 같은 규칙: 우리 서버 원문 경로나 https 주소만. 없으면 '' */
    function _escDocUrl(it) {
        var doc = (it && it.doc) || {};
        var url = doc.viewUrl || doc.webUrl || (doc.pdfUrl
            ? ((typeof window.canShowPdfInline === 'function' && window.canShowPdfInline()) ? doc.pdfUrl + '#navpanes=0&view=FitH' : 'https://docs.google.com/gview?embedded=true&url=' + encodeURIComponent(doc.pdfUrl))
            : '');
        return /^(?:\/api\/bulletin-doc\/|https:\/\/)[^"'<>\s]+$/.test(url) && typeof window.openKmaIframeModal === 'function' ? url : '';
    }
    /** 사용자가 「격상 가능성」 칸의 [통보문]을 눌렀을 때 — 앱의 원문 창(ui_modal.js openKmaIframeModal)을 그 문서로 연다. 통보문이면 머리줄에 PDF 받기도(앱과 같다) */
    function _escDocOpen(it) {
        var url = _escDocUrl(it); if (!url) return false;
        var doc = it.doc || {}, title = String(doc.title || '원문').replace(/[<>&"'`]/g, '');
        var dl = /^\/api\/bulletin-doc\/[A-Za-z0-9_]+\/pdf$/.test(doc.downloadUrl || '') ? { download: { url: doc.downloadUrl, name: title.replace(/[\\/:*?|]/g, ' ') + '.pdf' } } : undefined;
        window.openKmaIframeModal(url, title, dl);
        return true;
    }
    function _escWhen(e) { return ([e.day, e.word].filter(Boolean).join(' ') + e.span) || '시간대 정보 없음'; }
    /** 곧 다른 정식 특보로 바뀌는 해역인가 — 발표되어 아직 발효 전인 경보 · 주의보가 있다(예비특보는 아니다). 이때 지금 특보의 「해제 예상」은 적지 않는다:
     *  그 시각에 풀리는 것이 아니라 바뀌는 것이다(사용자 2026-12-09, 특보 기록 66. 「내 바다」 해역 카드와 같은 규칙) */
    function _upFormalAt(z) {
        var t = Infinity;
        (z.cur && z.cur.length ? z.ups : []).forEach(function (a) { if (_lvOf(a) === 1) return; var s = _when(a.tmEf, 'start'); t = Math.min(t, s ? s.getTime() : -Infinity); });
        return t;          // Infinity = 그런 것이 없다 · -Infinity = 있는데 시각을 읽지 못함
    }
    /** 「발효/해제」 칸의 두 줄 — 윗줄 줄인 말, 아랫줄 발표된 시간대. 때 이름이 두 낱말(「늦은 오후」 · 「이른 새벽」)이라 칸보다 길면 때 이름을 빼고 날짜 + 시간대만(사용자 2026-12-09, 기록 66)
     *  예: 「10일 밤(21시~24시)」 → 10일 밤 / (21시~24시) · 「10일 늦은 오후(15시~18시)」 → 10일 / (15시~18시) · 「2026년 12월 09일 03시 00분」 → 9일 03시 / '' */
    function _two(full, tail) {
        var sp = _span(full), sh = _short(full), m = /^(\d{1,2}일)\s+\S+\s+\S+$/.exec(sh);
        if (m && sp) sh = m[1];
        return { m: sh + (tail || ''), t: sp };
    }

    /** 「2026년 12월 05일 22시 00분」 → Date */
    function _parseFull(s) {
        var m = /(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*(\d{1,2})시(?:\s*(\d{1,2})분)?/.exec(s || '');
        return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +(m[5] || 0)) : null;
    }
    /** 「10일 밤(21시~24시)」 · 「2026년 12월 05일 밤(18시~24시)」 → Date(which='start' 이면 앞 시각, 'end' 면 뒤 시각) */
    function _parseFuzzy(s, which) {
        var m = /(?:(\d{4})년\s*)?(?:(\d{1,2})월\s*)?(\d{1,2})일[^(]*\((\d{1,2})시\s*~\s*(\d{1,2})시\)/.exec(s || '');
        if (!m) return null;
        var now = new Date(), y = m[1] ? +m[1] : now.getFullYear(), mo = m[2] ? +m[2] - 1 : now.getMonth(), d = +m[3];
        if (!m[2] && d < now.getDate() - 15) mo += 1;          // 「3일」인데 오늘이 28일이면 다음 달
        var h = which === 'end' ? +m[5] : +m[4];
        return new Date(y, mo, d, h, 0);
    }
    function _when(s, which) { return _parseFull(s) || _parseFuzzy(s, which); }
    /** 해제예상 짧게: 「10일 밤(21시~24시)」 → 「10일 밤」, 「2026년 12월 06일 00시 00분」 → 「6일 00시」 */
    function _short(s) {
        if (!s) return '';
        var f = /(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*(\d{1,2})시/.exec(s);
        if (f) return (+f[3]) + '일 ' + f[4] + '시';
        var z = /(\d{1,2})일\s*([^(\s]+(?:\s[^(\s]+)?)/.exec(s);
        return z ? (+z[1]) + '일 ' + z[2] : s;
    }

    function _build_model() {
        var alerts = (window.appState && window.appState.alerts) || [];
        var coastal = (window.appState && window.appState.coastalAlerts) || {};
        var zones = [], byName = {};
        REGIONS.forEach(function (rg) {
            var subs = (typeof SEA_REGIONS !== 'undefined' && SEA_REGIONS[rg]) ? SEA_REGIONS[rg].subRegions : [];
            subs.forEach(function (sub) {
                ((typeof SUB_REGION_ZONES !== 'undefined' && SUB_REGION_ZONES[sub]) || []).forEach(function (name) {
                    var z = { name: name, region: rg, sub: sub, alerts: [], coastal: [], top: 0, ctop: 0 };
                    zones.push(z); byName[name] = z;
                });
            });
        });
        var types = {}, combos = {}, counts = { warn: 0, adv: 0, pre: 0 };
        // 해역 목록(SUB_REGION_ZONES)에 아직 없는 이름으로 특보가 오면(구역 개편 직후 등) 빼지 않고 그 해역을 표에 넣는다 —
        //   앱의 「발효 n건」은 특보가 걸린 해역 이름을 전부 세므로, 여기서 빼면 숫자가 어긋난다(2026-12-06 점검에서 발견)
        alerts.forEach(function (a) {
            if (a.isCoastal || !a.zoneName || byName[a.zoneName] || _skip(a)) return;
            var sub =(typeof getSubRegion === 'function' && getSubRegion(a.zoneName)) || '기타';
            var rg = typeof getMainRegion === 'function' ? getMainRegion(sub) : '기타';
            var nz = { name: a.zoneName, region: rg, sub: sub, alerts: [], coastal: [], top: 0, ctop: 0 };
            var at = -1; zones.forEach(function (x, i) { if (x.sub === sub) at = i; });
            if (at >= 0) zones.splice(at + 1, 0, nz); else zones.push(nz);
            byName[nz.name] = nz;
        });
        alerts.forEach(function (a) {
            if (a.isCoastal || !a.zoneName || _skip(a)) return;
            var z = byName[a.zoneName];
            if (!z) return;
            z.alerts.push(a);
            var r = _rank(a);
            if (r > z.top) z.top = r;
            types[a.warnType] = 1;
            var key = a.warnType + '|' + (a.isPreliminary ? '예비' : a.level);
            combos[key] = (combos[key] || 0) + 1;
            counts[LV_CLASS[r]] = (counts[LV_CLASS[r]] || 0) + 1;
        });
        Object.keys(coastal).forEach(function (full) {
            (coastal[full] || []).forEach(function (a) {
                var parent = a.parentZone || String(full).replace(/중.*$/, '');
                var z = byName[parent];
                if (!z || _skip(a)) return;
                z.coastal.push(a);
                var r = _rank(a); if (r > z.ctop) z.ctop = r;
            });
        });
        zones.forEach(function (z) { z.alerts.sort(function (a, b) { return _rank(b) - _rank(a); }); });
        // 해역마다: 지금 발효 중인 특보(cur, 높은 것부터) · 다가오는 특보(ups — 발표되어 아직 발효 전인 것과 예비특보, 빠른 것부터) · 격상 가능성 안내(esc)
        var lapsedBy = {};
        (typeof window.lapsedPrelims === 'function' ? window.lapsedPrelims() : []).forEach(function (l) { lapsedBy[_nz(l.zone)] = l; });
        zones.forEach(function (z, i) {
            z.cur = z.alerts.filter(function (a) { return !a.isPreliminary; }).sort(function (a, b) { return _curScore(b) - _curScore(a); });
            z.ups = z.alerts.filter(function (a) { return a.isPreliminary; }).map(function (a, k) { var s = _when(a.tmEf, 'start'); return [a, s ? s.getTime() : Infinity, k]; })
                .sort(function (x, y) { return (x[1] - y[1]) || (x[2] - y[2]); }).map(function (x) { return x[0]; });
            z.esc = _escList(z.name, z.cur[0] || null, z.ups);
            z.mapTy = z.cur.some(_isTy);          // 지도 · 범례의 태풍 점무늬 — 지금 발효 중인 것 기준(기록 32 · 55. 「내 바다」 지도와 같다)
            // 정렬 값(특보 기록 14) — 태풍경보 130 → 태풍주의보 120 → 풍랑경보 30 → 풍랑주의보 20 → 예비(발효 전: 태풍 2 · 풍랑 1) → 없음 0
            var sc = 0;
            z.alerts.forEach(function (a) { var r = _rank(a); sc = Math.max(sc, r >= 2 ? (_isTy(a) ? 100 : 0) + r * 10 : _isTy(a) ? 2 : 1); });
            // 예고시간이 발표 없이 지난 예비(회색 줄 — 2026-12-31). 지금 특보 · 예비가 하나도 없는 해역만, 건수에는 넣지 않는다(휴대폰 목록과 같다)
            z.lapsed = z.top || z.ctop ? null : lapsedBy[_nz(z.name)] || null;
            z._score = z.lapsed ? 0.5 : sc; z._i = i;
        });
        // 같은 묶음(sub) 안에서 특보가 있는 해역을 위로 — 묶음의 차례와, 급이 같은 해역끼리의 원래 차례는 그대로 둔다
        var subAt = {};
        zones.forEach(function (z) { if (subAt[z.sub] == null) subAt[z.sub] = z._i; });
        zones.sort(function (a, b) { return (subAt[a.sub] - subAt[b.sub]) || (b._score - a._score) || (a._i - b._i); });
        var base = ['풍랑', '태풍'];
        Object.keys(types).forEach(function (t) { if (base.indexOf(t) < 0) base.push(t); });
        var order = function (k) { var p = k.split('|'); return base.indexOf(p[0]) * 10 + (3 - (RANK[p[1]] || 1)); };
        M.zones = zones; M.byName = byName; M.types = base; M.counts = counts;
        M.mapTy = zones.some(function (z) { return z.top && z.mapTy; });
        M.combos = Object.keys(combos).sort(function (a, b) { return order(a) - order(b); }).map(function (k) { return { key: k, n: combos[k] }; });
        var now = new Date(); now.setMinutes(0, 0, 0);
        M.r0 = now.getTime() - 3 * 3600e3; M.r1 = M.r0 + SPAN_H * 3600e3;
    }

    function _matches(z) {
        if (S.region && z.region !== S.region) return false;
        if (S.onlyActive && !z.top && !z.ctop && !z.lapsed) return false;
        if (S.filter) {
            var p = S.filter.split('|');
            if (!z.alerts.some(function (a) { return a.warnType === p[0] && (a.isPreliminary ? '예비' : a.level) === p[1]; })) return false;
        }
        return true;
    }

    // ── 화면 뼈대 ─────────────────────────────────────────────────────────

    function _build() {
        _built = true;
        _root = document.createElement('div');
        _root.id = 'pcx-warn';
        _root.innerHTML =
            '<div class="pcx-bar"><div class="pcx-kgrps" data-kgrps></div><span class="pcx-grow"></span><span class="pcx-time" data-time></span></div>' +
            '<section class="pcx-list" aria-label="해역별 특보">' +
              '<div class="pcx-tools"><div class="pcx-seg" data-seg role="group" aria-label="해역 고르기"></div>' +
                '<label class="pcx-toggle"><input type="checkbox" id="pcx-warn-only"> 특보 해역만</label></div>' +
              '<div class="pcx-thead" data-thead></div>' +
              '<div class="pcx-rows" data-rows role="listbox" tabindex="0" aria-label="해역 목록"></div>' +
              '<div class="pcx-foot"><span class="pcx-lg"><i class="pcx-sw" style="background:var(--x-warn)"></i>경보</span>' +
                '<span class="pcx-lg"><i class="pcx-sw" style="background:var(--x-adv)"></i>주의보</span>' +
                '<span class="pcx-lg"><i class="pcx-sw pcx-lv-pre"></i>예비특보</span><span class="pcx-grow"></span><span data-shown></span></div>' +
              '<div class="pcx-tip pcx-btip" data-btip hidden></div>' +
            '</section>' +
            '<div class="pcx-mapwrap"><div id="pcx-warn-map"></div>' +
              /* 범례 — 풍랑 / 태풍으로 묶고 지도에 지금 칠해진 것만(_lgDraw. 기록 77 — 「내 바다」 지도와 같은 기준) */
              '<div class="pcx-maplegend" data-lg aria-label="지도 범례" hidden></div>' +
              '<div class="pcx-tip" data-tip hidden></div>' +
              /* 칸 너비를 끌어서 바꾸는 금(기록 41 · 56) + 오른쪽 칸을 접고 펴는 손잡이(기록 28 · 48) */
              '<span class="pcx-resize left" data-rz="list" title="잡고 끌면 칸 너비가 바뀝니다 · 두 번 누르면 처음 너비"><i></i></span>' +
              '<span class="pcx-resize right" data-rz="insp" title="잡고 끌면 칸 너비가 바뀝니다 · 두 번 누르면 처음 너비"><i></i></span>' +
              '<button type="button" class="pcx-insp-handle" data-insp2 title="상세 칸 접기 ( ] )" aria-label="상세 칸 접기"><i class="fa-solid fa-chevron-right"></i></button></div>' +
            '<aside class="pcx-insp" aria-label="해역 상세" data-insp-panel></aside>';
        document.body.appendChild(_root);

        var seg = _root.querySelector('[data-seg]');
        seg.innerHTML = ['', '동해', '서해', '남해', '제주'].map(function (r) { return '<button type="button" data-rg="' + r + '">' + (r || '전체') + '</button>'; }).join('');
        seg.addEventListener('click', function (e) { var b = e.target.closest('[data-rg]'); if (b) { S.region = b.getAttribute('data-rg'); _render(); } });
        _root.querySelector('[data-kgrps]').addEventListener('click', function (e) {
            var c = e.target.closest('[data-combo]'); if (!c) return;
            S.filter = S.filter === c.getAttribute('data-combo') ? '' : c.getAttribute('data-combo'); _render();
        });
        _root.querySelector('[data-insp2]').addEventListener('click', _toggleInsp);
        _root.querySelector('#pcx-warn-only').addEventListener('change', function (e) { S.onlyActive = e.target.checked; _render(); });
        var rows = _root.querySelector('[data-rows]');
        rows.addEventListener('click', function (e) { var r = e.target.closest('[data-zone]'); if (r) _select(r.getAttribute('data-zone'), true); });
        rows.addEventListener('mouseover', function (e) { var r = e.target.closest('[data-zone]'); _hover(r ? r.getAttribute('data-zone') : '', null); });
        rows.addEventListener('mouseleave', function () { _hover('', null); _barOff(); });
        rows.addEventListener('mousemove', _onBarMove);
        rows.addEventListener('scroll', _barOff, { passive: true });
        _resizeInit();
        _colInit();
        var ip = _root.querySelector('[data-insp-panel]');
        ip.addEventListener('click', _onInspClick);
        // 그래프 위의 마우스(기록 20 · 44) — 가장 가까운 시각에 세로 금 · 고리 · 말풍선
        ip.addEventListener('mousemove', _onInspMove);
        ip.addEventListener('mouseleave', _chartOff);
        ip.addEventListener('scroll', _chartOff, true);
        var ft = document.createElement('div'); ft.className = 'pcx-tip pcx-fctip'; ft.setAttribute('data-fctip', ''); ft.hidden = true; _root.appendChild(ft);
        document.addEventListener('keydown', _onKey);
    }

    function _toggleInsp() {
        S.insp = !S.insp; document.body.classList.toggle('pcx-insp-off', !S.insp);
        var h = _root && _root.querySelector('[data-insp2]');
        if (h) { var w = S.insp ? '상세 칸 접기' : '상세 칸 펴기'; h.title = w + ' ( ] )'; h.setAttribute('aria-label', w); }
        setTimeout(function () { if (_map) _map.updateSize(); }, 30);
    }

    // ── 칸 너비 끌어서 바꾸기(특보 기록 41 · 56) ──────────────────────────────
    //    표와 지도 사이 금 = 표 너비(360px ~ 화면 절반), 지도와 오른쪽 칸 사이 금 = 오른쪽 칸 너비(320 ~ 560px).
    //    바꾼 값은 그 브라우저의 localStorage 에만 둔다(서버로 보내지 않는다). 금을 두 번 누르면 처음 너비로 돌아가고 저장한 값도 지운다.
    var RZ = { list: { v: '--pcx-c1', min: 360, max: 0 }, insp: { v: '--pcx-c3', min: 320, max: 560 } };
    function _rzLimit(kind, w) { var c = RZ[kind], max = c.max || Math.max(c.min, Math.floor(_root.clientWidth / 2)); return Math.max(c.min, Math.min(max, Math.round(w))); }
    function _rzApply(kind, w) {
        if (w == null) _root.style.removeProperty(RZ[kind].v);
        else _root.style.setProperty(RZ[kind].v, kind === 'list' ? 'min(' + w + 'px, 50%)' : w + 'px');
        if (_map) _map.updateSize();
        if (kind === 'list') _colGrips();
    }
    function _rzLoad(kind) { try { var n = parseInt(window.localStorage.getItem(LS_W[kind]), 10); return n > 0 && n < 5000 ? n : null; } catch (e) { return null; } }
    function _rzSave(kind, w) { try { if (w == null) window.localStorage.removeItem(LS_W[kind]); else window.localStorage.setItem(LS_W[kind], String(w)); } catch (e) { /* 저장을 막아 둔 브라우저 — 이번에만 바뀐다 */ } }
    function _resizeInit() {
        ['list', 'insp'].forEach(function (kind) {
            var saved = _rzLoad(kind);
            if (saved != null) _rzApply(kind, Math.max(RZ[kind].min, RZ[kind].max ? Math.min(RZ[kind].max, saved) : saved));
            var g = _root.querySelector('[data-rz="' + kind + '"]'), on = false, last = null;
            g.addEventListener('pointerdown', function (e) {
                if (e.button) return;
                on = true; last = null; e.preventDefault();
                try { g.setPointerCapture(e.pointerId); } catch (x) { /* 잡지 못해도 끌 수는 있다 */ }
                _root.classList.add('pcx-rzing');
            });
            g.addEventListener('pointermove', function (e) {
                if (!on) return;
                var rc = _root.getBoundingClientRect();
                last = _rzLimit(kind, kind === 'list' ? e.clientX - rc.left : rc.right - e.clientX);
                _rzApply(kind, last);
            });
            var end = function () {
                if (!on) return;
                on = false; _root.classList.remove('pcx-rzing');
                if (last != null) { _rzSave(kind, last); _sbw(); }
            };
            g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
            g.addEventListener('dblclick', function () { _rzApply(kind, null); _rzSave(kind, null); _sbw(); });
        });
    }
    /** 목록에 스크롤 막대가 생기면 줄의 칸이 그 폭만큼 왼쪽으로 밀린다 — 머리줄의 오른쪽 여백을 같은 만큼 늘려 날짜 눈금과 줄의 구분선을 맞춘다 */
    function _sbw() {
        var rows = _root.querySelector('[data-rows]'), th = _root.querySelector('[data-thead]');
        th.style.setProperty('--pcx-sbw', Math.max(0, rows.offsetWidth - rows.clientWidth) + 'px');
        _colGrips();
    }

    // ── 표의 칸 너비 끌어서 바꾸기(특보 기록 69 · 70 · 71) ─────────────────────
    //    네 칸(특보구역│특보등급│발효/해제│3일 막대)은 비율로 나눈다 — 표 전체 너비가 바뀌면(표와 지도 사이 금 · 창 크기) 네 칸이 함께 늘고 준다(기록 71).
    //    머리줄의 칸 경계 셋에 손잡이. 경계를 끌면 그 양쪽 칸끼리 너비를 주고받는다. 칸마다 더는 줄지 않는 너비(COL_MIN)가 있다.
    //    바꾼 비율은 그 브라우저의 localStorage 에만 둔다(기록 70 — 서버로 보내지 않는다) · 손잡이를 두 번 누르면 처음 비율로 돌아가고 저장한 값도 지운다.
    var COL_MIN = [90, 66, 76, 60];                 // 특보구역 · 특보등급 · 발효/해제 · 3일 막대(px). pc_warn.css 의 --pcx-cols 와 같은 값
    /** 네 칸의 지금 너비(px). 막대 칸의 머리(.pcx-days)는 「지금」 글자 자리만큼 왼쪽을 띄워 두므로(margin-left) 그만큼을 칸에 더한다 */
    function _colW() {
        var th = _root.querySelector('[data-thead]'), k = th.children, st = [], i;
        for (i = 0; i < 4; i++) {
            if (!k[i] || (k[i].hasAttribute && k[i].hasAttribute('data-colrz'))) return null;
            st.push(k[i].getBoundingClientRect().left - (parseFloat(window.getComputedStyle(k[i]).marginLeft) || 0));
        }
        var end = k[3].getBoundingClientRect().right;
        if (!(end > st[0])) return null;            // 화면이 가려져 있어 잴 수 없다
        return { st: st, w: [st[1] - 4 - st[0], st[2] - 4 - st[1], st[3] - 4 - st[2], end - st[3]] };
    }
    function _colApply(w) {
        if (!w) { _root.style.removeProperty('--pcx-cols'); return; }
        _root.style.setProperty('--pcx-cols', w.map(function (v, i) { return 'minmax(' + COL_MIN[i] + 'px, ' + (Math.round(v * 10) / 10) + 'fr)'; }).join(' '));
    }
    /** 저장해 둔 네 값(「130,84,78,156」 꼴). 꼴이 다르면(전에 저장한 세 값 포함) 없는 것으로 본다 */
    function _colLoad() {
        var m = null; try { m = /^(\d{2,4}(?:\.\d)?),(\d{2,4}(?:\.\d)?),(\d{2,4}(?:\.\d)?),(\d{2,4}(?:\.\d)?)$/.exec(window.localStorage.getItem(LS_COL) || ''); } catch (e) { m = null; }
        if (m) _colApply([+m[1], +m[2], +m[3], +m[4]]);
    }
    function _colSave(w) {
        try { if (!w) window.localStorage.removeItem(LS_COL); else window.localStorage.setItem(LS_COL, w.map(function (v) { return Math.round(v * 10) / 10; }).join(',')); } catch (e) { /* 저장을 막아 둔 브라우저 — 이번에만 바뀐다 */ }
    }
    /** 손잡이 셋을 칸 경계(칸 사이 4px 의 가운데)에 놓는다 — 칸이 비율이라 자리를 재서 넣는다. 다시 그린 뒤 · 끄는 동안 · 표 너비를 바꾸는 동안 부른다 */
    function _colGrips() {
        if (!_root) return;
        var th = _root.querySelector('[data-thead]'), c = _colW();
        if (!c) return;
        var o = th.getBoundingClientRect().left;
        ['a', 'b', 'c'].forEach(function (id, i) {
            var g = th.querySelector('[data-colrz="' + id + '"]');
            if (g) g.style.left = (Math.round((c.st[i + 1] - 2 - o) * 2) / 2 - 5) + 'px';
        });
    }
    function _colInit() {
        var th = _root.querySelector('[data-thead]'), on = -1, x0 = 0, w0 = null, last = null, grip = null;
        th.insertAdjacentHTML('beforeend', ['a', 'b', 'c'].map(function (k) {
            return '<span class="pcx-colrz" data-colrz="' + k + '" title="잡고 끌면 칸 너비가 바뀝니다 · 두 번 누르면 처음 너비"><i></i></span>';
        }).join(''));
        _colLoad();
        th.addEventListener('pointerdown', function (e) {
            var g = e.target.closest ? e.target.closest('[data-colrz]') : null, c = g && !e.button ? _colW() : null;
            if (!c) return;
            on = 'abc'.indexOf(g.getAttribute('data-colrz')); grip = g; x0 = e.clientX; w0 = c.w; last = null; e.preventDefault();
            try { g.setPointerCapture(e.pointerId); } catch (x) { /* 잡지 못해도 끌 수는 있다 */ }
            _root.classList.add('pcx-rzing'); g.classList.add('on');
        });
        th.addEventListener('pointermove', function (e) {
            if (on < 0) return;
            // 경계의 왼쪽 칸(on)이 d 만큼 늘고 오른쪽 칸(on + 1)이 그만큼 준다. 다른 두 칸은 그대로
            var lo = COL_MIN[on] - w0[on], hi = w0[on + 1] - COL_MIN[on + 1];
            if (lo > hi) return;
            var d = Math.max(lo, Math.min(hi, e.clientX - x0));
            last = w0.slice(); last[on] = w0[on] + d; last[on + 1] = w0[on + 1] - d;
            _colApply(last); _colGrips();
        });
        var end = function () {
            if (on < 0) return;
            on = -1; _root.classList.remove('pcx-rzing'); if (grip) grip.classList.remove('on'); grip = null;
            if (last) _colSave(last);
            _colGrips();
        };
        th.addEventListener('pointerup', end); th.addEventListener('pointercancel', end);
        th.addEventListener('dblclick', function (e) { if (e.target.closest && e.target.closest('[data-colrz]')) { _colApply(null); _colSave(null); _colGrips(); } });
    }

    // ── 그리기 ───────────────────────────────────────────────────────────

    function _render() {
        if (!_built) return;
        _build_model();
        var k = M.counts;
        if (window.PcShell) window.PcShell.setWarnCount((k.warn || 0) + (k.adv || 0));
        var lu = window.appState && window.appState.lastUpdated;
        _root.querySelector('[data-time]').innerHTML = lu ? '기준 <b>' + _hm(new Date(lu)) + '</b>' : '';

        // 둘째 줄(특보 기록 40) — 종류마다 「풍랑 [6 경보] [16 주의보] [10 예비특보]」. 없는 종류는 묶음째, 0건인 급은 단추째 나오지 않는다. 누르면 그것만 거르고 다시 누르면 풀린다
        var KW = { '경보': ['warn', '경보'], '주의보': ['adv', '주의보'], '예비': ['pre', '예비특보'] };
        _root.querySelector('[data-kgrps]').innerHTML = M.types.map(function (t) {
            var btns = M.combos.filter(function (c) { return c.key.split('|')[0] === t; }).map(function (c) {
                var w = KW[c.key.split('|')[1]] || KW['예비'], on = S.filter === c.key;
                return '<button type="button" class="pcx-kbtn ' + w[0] + (on ? ' on' : '') + '" data-combo="' + _esc(c.key) + '" aria-pressed="' + on + '" title="' + _esc(t + w[1]) + ' 해역만 보기' + (on ? ' — 다시 누르면 풀립니다' : '') + '">' +
                    '<b>' + c.n + '</b><span>' + w[1] + '</span></button>';
            }).join('');
            return btns ? '<div class="pcx-kgrp"><span class="pcx-kgrp-l">' + _esc(t) + '</span>' + btns + '</div>' : '';
        }).filter(Boolean).join('<span class="pcx-vsep"></span>') || '<span class="pcx-knone">발효 중인 해상 특보가 없습니다</span>';
        var segBtns = _root.querySelectorAll('[data-rg]');
        for (var i = 0; i < segBtns.length; i++) segBtns[i].classList.toggle('on', segBtns[i].getAttribute('data-rg') === S.region);

        // 머리줄 — 칸 경계의 손잡이([data-colrz], _colInit 이 한 번 넣는다)는 끄는 도중에 다시 그려져도 그대로 있어야 하므로 글자 칸만 갈아 끼운다.
        // 첫 칸의 이름은 「특보구역」(사용자 2026-12-09, 기록 69 — 전에는 「해역」)
        var th = _root.querySelector('[data-thead]');
        while (th.firstChild && !(th.firstChild.hasAttribute && th.firstChild.hasAttribute('data-colrz'))) th.removeChild(th.firstChild);
        th.insertAdjacentHTML('afterbegin', '<span>특보구역</span><span class="pcx-tcol">특보등급</span>' +
            '<span class="pcx-lifth">발효/해제</span><span class="pcx-days">' + _dayTicks(true) + '</span>');

        var html = '', shown = 0, lastSub = '';
        M.zones.forEach(function (z) {
            if (!_matches(z)) return;
            if (z.sub !== lastSub) {
                lastSub = z.sub;
                var inSub = M.zones.filter(function (x) { return x.sub === z.sub; });
                var act = inSub.filter(function (x) { return x.top; }).length;
                // 건수는 이름 바로 옆에 둔다(기록 71 — 전에는 줄의 오른쪽 끝). 막대 칸 자리는 비워 날짜 세로선이 묶음 줄도 지나가게 한다
                html += '<div class="pcx-grp"><div class="pcx-grp-t">' + z.region + ' <span>' + z.sub.replace(z.region, '').replace('해상', '') + '</span>' +
                    '<em>' + (act ? '특보 <b>' + act + '</b> / ' : '') + inSub.length + '개 해역</em></div></div>';
            }
            shown++;
            html += _rowHtml(z);
        });
        var rows = _root.querySelector('[data-rows]');
        // 날짜가 바뀌는 자리의 세로선을 목록 아래까지 잇는다(기록 71) — 줄 · 묶음 줄의 ::after 가 이 값으로 선을 그린다(pc_warn.css). 1px 선의 왼쪽 끝이 막대 너비의 p% 에 오도록 px 를 더한다
        var dps = _dayPs();
        for (var di = 0; di < 4; di++) {
            if (di < dps.length) rows.style.setProperty('--pcx-d' + (di + 1), 'calc(' + dps[di] + '% + ' + (dps[di] / 100) + 'px)'); else rows.style.removeProperty('--pcx-d' + (di + 1));
        }
        rows.innerHTML = html || '<div class="pcx-empty">조건에 맞는 해역이 없습니다. 필터를 풀어 보세요.</div>';
        _barOff();
        _sbw();
        _root.querySelector('[data-shown]').textContent = shown + ' / ' + M.zones.length + '개 해역';
        if (S.sel && !M.byName[S.sel]) S.sel = '';
        _lgDraw();          // 지도 범례 — 지금 칠해진 것만(기록 77)
        _markRows();
        _renderInsp();
        _restyle();
    }

    /** 뱃지 하나. 표의 첫 줄은 지금 화면의 구분 그대로(발효 전인 것은 「예비」 빗금), 둘째 줄(다가오는 특보)은 발표된 급 그대로 — 예: 풍랑경보 · 태풍주의보(.ty 꽉 찬 색) */
    function _cell(a, real, title) {
        var r = real ? _lvOf(a) : _rank(a);
        return '<span class="pcx-cell pcx-lv-' + LV_CLASS[r] + (_isTy(a) ? ' ty' : '') + '" title="' + _esc(title || _nameFull(a)) + '">' + _esc(a.warnType + LV_NAME[r]) + '</span>';
    }
    /** 말풍선에 쓰는 이름 — 풍랑경보 · 풍랑 예비특보 · 풍랑주의보(발효 예정: 발표되어 아직 발효 전) */
    function _nameFull(a) { return _lvOf(a) === 1 ? a.warnType + ' 예비특보' : a.warnType + LV_NAME[_lvOf(a)] + (a.isPreliminary ? '(발효 예정)' : ''); }
    /** 발표된 시간대 — 「10일 밤(21시~24시)」 → 「(21시~24시)」, 정확한 시각으로 발표된 것은 '' */
    function _span(s) { var m = /\((\d{1,2})시\s*~\s*(\d{1,2})시\)/.exec(s || ''); return m ? '(' + m[1] + '시~' + m[2] + '시)' : ''; }
    function _rowHtml(z) {
        // 뱃지는 하나(특보 기록 54 · 60) — 지금 발효 중인 특보(없으면 가장 먼저 다가오는 것). 세모(▲ · ▼)는 달지 않는다 — 바뀔 것은 바로 아래 줄의 뱃지가 알린다(사용자 2026-12-09, 기록 68)
        var main = z.cur[0] || z.ups[0] || null, esc = z.esc.map(_escInfo);
        var escT = esc.map(function (e) { return e.title + ' · ' + _escWhen(e); }).join(' / ');
        var cell = main ? _cell(main, false, _nameFull(main) + (escT ? ' · ' + escT : ''))
            : z.lapsed ? '<span class="pcx-cell lapsed" title="' + _esc(z.lapsed.type + ' 예비특보 — 예고한 시간에 특보가 발표되지 않았습니다. 이후 발표될 수 있습니다') + '">시간 지남</span>' : '<span class="pcx-cell empty">–</span>';
        // 둘째 줄부터(특보 기록 62) — 점선 칸에 다가오는 특보의 뱃지 + 발효 예상 시각. 발표된 것(예비특보 · 발효 예정) 먼저, 그다음 「격상 가능성」 안내
        var next = (z.cur.length ? z.ups : z.ups.slice(1)).map(function (a) {
            var w = a.tmEf ? _two(a.tmEf, '부터') : { m: '발효 예정', t: '' };
            return { cell: _cell(a, true), when: w.m, span: w.t, tip: _nameFull(a) + (a.tmEf ? ' · 발효 예상 ' + a.tmEf : '') };
        }).concat(esc.map(function (e) {
            var long = /\s/.test(e.word) && e.span, w = [e.day, long ? '' : e.word].filter(Boolean).join(' ');
            // 태풍 쪽 안내는 어느 급(주의보 · 경보)이 될지 자료에 없다 — 급 뱃지 대신 「태풍 특보 격상 가능성」 알약(「내 바다」 카드의 격상 단추와 같은 모양)
            // 「격상 가능성」 줄은 점선 칸을 두르지 않고(발표된 다가오는 특보와 구분), 풍랑 쪽 뱃지 글은 「풍랑경보 가능성」(사용자 2026-12-09, 기록 67).
            // 뱃지는 「특보등급」 칸에, 시각은 위 줄과 같이 「발효/해제」 칸에 둔다(기록 71). 뱃지가 칸보다 길면 칸의 오른쪽 끝에 맞춰 왼쪽으로 넘친다(.pcx-escw)
            return { esc: true, cell: '<span class="pcx-escw">' + (e.ty ? '<span class="pcx-escpill">' + e.title + '</span>' : '<span class="pcx-cell ' + e.cls + '">' + e.badge + ' 가능성</span>') + '</span>',
                when: w ? w + '부터' : '시간대 정보 없음', span: e.span, tip: e.title + ' · ' + _escWhen(e) + ' · 발효 여부와 시점은 조정될 수 있음' };
        }));
        var nx = next.map(function (n, i) {
            return '<span class="pcx-next' + (n.esc ? ' esc' : '') + '" style="grid-row:' + (i + 2) + '" title="' + _esc(n.tip) + '">' + n.cell +
                '<span class="pcx-lift pre"><span class="pcx-lift-m">' + _esc(n.when) + '</span>' + (n.span ? '<small class="pcx-lift-t">' + _esc(n.span) + '</small>' : '') + '</span></span>';
        }).join('');
        var coast = !z.top && z.ctop ? '<small>연안 ' + LV_NAME[z.ctop] + '</small>' : '';
        return '<div class="pcx-row' + (z.top || z.ctop ? '' : ' quiet') + (next.length ? ' pcx-row2' : '') + '"' + (next.length > 1 ? ' style="--pcx-nx:' + next.length + '"' : '') + ' data-zone="' + _esc(z.name) + '" role="option">' +
            '<span class="pcx-zn">' + _esc(z.name) + coast + '</span>' + cell + _liftHtml(z) + _tlHtml(z, esc) + nx + '</div>';
    }
    /** 그 해역 특보가 언제 풀리는가 — 발효 중인 특보의 해제 예상 중 가장 늦은 것. 줄인 말 아래에 발표된 시간대를 작은 글자로(특보 기록 6).
     *  예: 「10일 밤」/「(21시~24시)」 · 예비만 있으면 발효 예상 「9일 밤부터」/「(18시~24시)」 · 정확한 시각(「8일 21시부터」) · 「미정」 · 「–」 는 한 줄 */
    function _liftHtml(z) {
        var l = _liftOf(z.alerts);
        if (!l && z.lapsed) { var lw = _two(z.lapsed.tmEf, ''); return '<span class="pcx-lift none" title="예고시간 ' + _esc(z.lapsed.tmEf) + ' — 지남"><span class="pcx-lift-m">' + _esc(lw.m) + '</span>' + (lw.t ? '<small class="pcx-lift-t">' + _esc(lw.t) + '</small>' : '') + '</span>'; }
        if (!l) return '<span class="pcx-lift none">–</span>';
        // 곧 다른 정식 특보로 바뀌는 해역 — 첫 줄의 시각은 비운다(언제 무엇으로 바뀌는지는 바로 아래 점선 칸에 있다)
        if (_upFormalAt(z) !== Infinity) return '<span class="pcx-lift none" title="아래 줄의 특보로 바뀔 예정입니다"></span>';
        if (l.kind === 'none') return '<span class="pcx-lift none" title="해제 예상 시각이 아직 없습니다">미정</span>';
        var w = _two(l.full, l.kind === 'pre' ? '부터' : '');
        var m = '<span class="pcx-lift-m">' + _esc(w.m) + '</span>' + (w.t ? '<small class="pcx-lift-t">' + w.t + '</small>' : '');
        if (l.kind === 'lift') return '<span class="pcx-lift" title="해제 예상 ' + _esc(l.full) + '">' + m + '</span>';
        return '<span class="pcx-lift pre" title="발효 예상 ' + _esc(l.full) + '">' + m + '</span>';
    }
    /**
     * 특보 묶음에서 「언제 풀리나」 하나를 고른다 — 다른 화면(생활지수 배지 · pc_place.js)도 같이 쓴다.
     * @returns {null | {kind:'lift'|'none'|'pre', short:string, full:string, at:Date|null}}
     *   lift = 발효 중 · 해제 예상 있음(가장 늦은 것) / none = 발효 중 · 해제 예상 없음 / pre = 예비특보뿐(발효 예상 시점, short 끝에 「부터」)
     */
    function _liftOf(alerts) {
        var best = null, bt = -1, be = null;
        (alerts || []).forEach(function (a) {
            if (a.isPreliminary || !a.tmCc) return;
            var e = _when(a.tmCc, 'end'), t = e ? e.getTime() : 0;
            if (t >= bt) { bt = t; best = a; be = e; }
        });
        if (best) return { kind: 'lift', short: _short(best.tmCc), full: best.tmCc, at: be };
        if ((alerts || []).some(function (a) { return !a.isPreliminary; })) return { kind: 'none', short: '미정', full: '', at: null };
        var pre = (alerts || []).filter(function (a) { return a.isPreliminary && a.tmEf; })[0];
        if (pre) return { kind: 'pre', short: _short(pre.tmEf) + '부터', full: pre.tmEf, at: _when(pre.tmEf, 'start') };
        return null;
    }

    function _pct(t) { return Math.max(0, Math.min(100, (t - M.r0) / (M.r1 - M.r0) * 100)); }
    /** 막대에서 날짜가 바뀌는 자리들(%) — 왼쪽부터 */
    function _dayPs() {
        var out = [], d = new Date(M.r0); d.setHours(24, 0, 0, 0);
        while (d.getTime() < M.r1) { out.push(_pct(d.getTime())); d = new Date(d.getTime() + 24 * 3600e3); }
        return out;
    }
    function _dayTicks(withLabels) {
        var out = '', d = new Date(M.r0); d.setHours(24, 0, 0, 0);
        var first = true;
        // 첫 칸(오늘 남은 시간)이 좁아 글자가 다음 날과 겹치면 이름을 뺀다
        var firstW = _pct(d.getTime()), nowP = _pct(Date.now());
        // 머리줄: 「지금」 글자는 흰 선의 왼쪽에 둔다(오른쪽에 두면 다음 날짜 글자와 겹친다). 「오늘」은 그 선 바로 오른쪽에서 시작.
        // 그 글자가 「발효/해제」 칸으로 넘어가지 않게 막대 칸은 왼쪽을 --pcx-nowpad 만큼 띄워 둔다(기록 71, pc_warn.css)
        if (withLabels) out += '<span class="pcx-nowlbl" style="right:calc(100% - ' + nowP + '%)">지금</span>' +
            '<span style="left:' + nowP + '%;border-left:0">' + (firstW > 22 ? _dayLabel(new Date(M.r0)) : '') + '</span>';
        while (d.getTime() < M.r1) {
            var p = _pct(d.getTime());
            out += withLabels ? '<span style="left:' + p + '%">' + _dayLabel(d) + '</span>' : '<i class="pcx-dl" style="left:' + p + '%"></i>';
            d = new Date(d.getTime() + 24 * 3600e3); first = false;
        }
        if (!withLabels) out += '<i class="pcx-now" style="left:' + _pct(Date.now()) + '%"></i>';
        return out;
    }
    function _dayLabel(d) { var today = new Date(); return d.toDateString() === today.toDateString() ? '오늘' : d.getDate() + '일'; }
    /** 한 줄의 3일 막대 — 「내 바다」 해역 카드의 막대와 같은 모양: 바탕 띠(.pcx-tlb) 안에 특보 기간 · 날짜 구분선 · 흰 「지금」 선.
     *  3일을 넘는다는 → 표시(.pcx-more)는 띠 밖(오른쪽)에 둔다 — 띠가 넘치는 것을 가리므로 안에 두면 잘린다 */
    function _tlHtml(z, esc) {
        var bars = _bars(z), more = '';
        // 격상 가능성 — 예상 구간이 시작하는 시각에 붉은 금(특보 기록 50 · 59)
        var mk = (esc || []).map(function (e) {
            var t = e.at ? e.at.getTime() : 0;
            return t > M.r0 && t < M.r1 ? '<i class="pcx-escmk" style="left:' + _pct(t) + '%" title="' + _esc(e.title + ' · ' + _escWhen(e)) + '"></i>' : '';
        }).join('');
        bars = bars.replace(/<em class="pcx-more"[^>]*>[^<]*<\/em>/g, function (m) { more = m; return ''; });
        return '<span class="pcx-tl"><span class="pcx-tlb">' + bars + _dayTicks(false) + mk + '<b class="pcx-hv" hidden></b></span>' + more + '</span>';
    }
    function _bars(z) {
        var chg = _upFormalAt(z);
        return z.alerts.map(function (a) {
            var r = _rank(a), s = _when(a.tmEf, 'start'), e = a.tmCc ? _when(a.tmCc, 'end') : null;
            if (a.isPreliminary && _lvOf(a) === 1) e = null;                                   // 예비특보 — 끝이 정해지지 않았다(흐려지는 꼬리)
            if (!a.isPreliminary && isFinite(chg)) e = new Date(e ? Math.min(e.getTime(), chg) : chg);   // 발효 중인데 곧 다른 특보로 바뀐다 — 그 시각까지만
            var st = s ? s.getTime() : M.r0, en = e ? e.getTime() : M.r1;
            if (en <= M.r0 || st >= M.r1 || en <= st) return '';
            var l = _pct(st), w = Math.max(1.5, _pct(en) - l);
            var over = e && e.getTime() > M.r1;          // 3일 범위를 넘어 이어진다 — 끝에 → 를 붙인다
            return '<i class="' + LV_CLASS[r] + (_isTy(a) ? ' ty' : '') + (e ? '' : ' open') + '" data-n="' + _esc(_nameFull(a)) + '" style="left:' + l + '%;width:' + w + '%"></i>' + (over ? '<em class="pcx-more" aria-hidden="true">→</em>' : '');
        }).join('');
    }
    /** 3일 막대에 마우스를 올리면 — 그 자리가 몇 일 몇 시인지(정시), 그때 걸려 있는 특보(특보 기록 7. 「내 바다」 해역 카드의 막대와 같다) */
    var _barHv = null;
    function _barOff() {
        if (_barHv) { _barHv.hidden = true; _barHv = null; }
        var tip = _root && _root.querySelector('[data-btip]'); if (tip) tip.hidden = true;
    }
    function _onBarMove(e) {
        var tl = e.target.closest ? e.target.closest('.pcx-tl') : null;
        if (!tl) { _barOff(); return; }
        var tlb = tl.querySelector('.pcx-tlb'), hv = tl.querySelector('.pcx-hv'), tip = _root.querySelector('[data-btip]');
        if (_barHv && _barHv !== hv) _barHv.hidden = true;
        var rc = tlb.getBoundingClientRect(), fr = Math.max(0, Math.min(1, (e.clientX - rc.left) / rc.width)), pct = fr * 100;
        var t = new Date(Math.round((M.r0 + fr * (M.r1 - M.r0)) / 3600e3) * 3600e3), names = [], segs = tlb.querySelectorAll('i[data-n]');
        for (var i = 0; i < segs.length; i++) {
            var l = parseFloat(segs[i].style.left), w = parseFloat(segs[i].style.width), n = segs[i].getAttribute('data-n');
            if (pct >= l && pct <= l + w && names.indexOf(n) < 0) names.push(n);
        }
        hv.style.left = pct + '%'; hv.hidden = false; _barHv = hv;
        tip.innerHTML = '<b>' + t.getDate() + '일(' + '일월화수목금토'[t.getDay()] + ') ' + ('0' + t.getHours()).slice(-2) + '시</b><small>' + (names.length ? _esc(names.join(' · ')) : '특보 없음') + '</small>';
        var lr = tip.parentNode.getBoundingClientRect();
        tip.style.left = (e.clientX - lr.left) + 'px'; tip.style.top = (rc.top - lr.top) + 'px'; tip.hidden = false;
    }
    function _hm(d) { return (d.getMonth() + 1) + '.' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }

    function _markRows() {
        var rows = _root.querySelectorAll('.pcx-row');
        for (var i = 0; i < rows.length; i++) {
            var n = rows[i].getAttribute('data-zone');
            rows[i].classList.toggle('sel', n === S.sel);
            rows[i].classList.toggle('hov', n === S.hov && n !== S.sel);
            rows[i].setAttribute('aria-selected', n === S.sel ? 'true' : 'false');
        }
    }

    // ── 오른쪽 상세 칸 ────────────────────────────────────────────────────

    function _renderInsp() {
        var p = _root.querySelector('[data-insp-panel]');
        var z = S.sel ? M.byName[S.sel] : null;
        // 같은 화면(전국 개요끼리 · 같은 해역끼리)을 다시 그릴 때는 굴려 둔 자리를 지킨다 — 지방청 단추를 누르거나 5분마다 다시 그려도 위로 튀지 않게
        var mode = z ? 'z:' + z.name : 'ov', body = p.querySelector('.pcx-ibody'), keep = body && p.getAttribute('data-mode') === mode ? body.scrollTop : 0;
        p.innerHTML = z ? _zoneHtml(z) : _overviewHtml();
        p.setAttribute('data-mode', mode);
        if (keep) { var b2 = p.querySelector('.pcx-ibody'); if (b2) b2.scrollTop = keep; }
        _chartOff();
        if (z) { _zoneChart(); _buoyChart(); }
    }

    // ── AI 해상 기상 요약(특보 기록 26 · 47 · 49) — 지방청 단기 전망을 서버가 간추린 것. 휴대폰 「지방기상청 단기 전망」의 상자와 같은 자료 ──
    var _rfOwn = null, _rfAt = 0, _rfBusy = false, _rfFail = false;
    function _rfData() {
        var RF = window.RegionalForecast, d = null;
        try { d = RF && typeof RF.get === 'function' ? RF.get() : null; } catch (e) { d = null; }
        return d || _rfOwn;
    }
    /** 앱이 받아 둔 것이 없으면(관심 기상청을 고르지 않은 기기) 같은 주소를 한 번 읽는다. 10분이 지나면 다시(서버도 10분 캐시) */
    function _rfLoad() {
        if (_rfBusy || (_rfAt && Date.now() - _rfAt < 10 * 60e3)) return;
        _rfBusy = true; _rfAt = Date.now();
        fetch('/api/regional-forecast').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
            _rfBusy = false; _rfFail = !d; if (d) _rfOwn = d;
            if (_built && !S.sel) _renderInsp();
        }).catch(function () { _rfBusy = false; _rfFail = true; if (_built && !S.sel) _renderInsp(); });
    }
    /** 「2026.12.08 16:40」 → 「12월 8일 16시 40분 발표」 */
    function _rfTime(t) {
        var m = /(\d{4})\.(\d{1,2})\.(\d{1,2})\s+(\d{1,2}):(\d{2})/.exec(t || '');
        return m ? (+m[2]) + '월 ' + (+m[3]) + '일 ' + m[4] + '시 ' + m[5] + '분 발표' : (t ? _esc(t) + ' 발표' : '');
    }
    function _offLoad() { try { var v = window.localStorage.getItem(LS_OFF) || ''; return /^[A-Za-z0-9_-]{1,24}$/.test(v) ? v : ''; } catch (e) { return ''; } }
    function _offSave(code) { try { if (/^[A-Za-z0-9_-]{1,24}$/.test(String(code))) window.localStorage.setItem(LS_OFF, String(code)); } catch (e) { /* 저장을 막아 둔 브라우저 — 이번에만 바뀐다 */ } }
    function _aiHtml() {
        var RF = window.RegionalForecast;
        if (!RF || typeof RF.offices !== 'function') return '';
        var offices = RF.offices() || [], data = _rfData();
        if (!offices.length) return '';
        // 골라져 있는 지방청 = 이 화면에서 마지막으로 고른 곳(저장해 둔 것, 기록 75) → 없으면 휴대폰의 「관심 기상청」 → 그것도 없으면 첫 번째(수도권, 기록 49)
        if (!S.fcOffice) {
            var sv = _offLoad(), ch = null;
            if (sv && !offices.some(function (o) { return String(o.code) === sv; })) sv = '';          // 목록에 없는 값은 쓰지 않는다
            if (!sv) { try { ch = RF.chosen(); } catch (e) { ch = null; } }
            S.fcOffice = sv || ch || offices[0].code;
        }
        if (!data || (_rfOwn && data === _rfOwn)) _rfLoad();          // 앱이 받아 둔 것이 없다 — 이 화면이 읽는다(있으면 10분마다 다시)
        var btns = offices.map(function (o) {
            var on = o.code === S.fcOffice;
            return '<button type="button" class="pcx-ai-off' + (on ? ' on' : '') + '" data-office="' + _esc(o.code) + '" aria-pressed="' + on + '">' + _esc(String(o.name).replace(/지방기상청$|기상청$/, '')) + '</button>';
        }).join('');
        var inner, item = data ? data[S.fcOffice] : null, sm = item && item.seaSummary;
        if (!data) inner = _rfFail ? '<div class="pcx-ai-none">요약을 불러오지 못했습니다.</div>'
            : '<div class="pcx-skbox" aria-busy="true"><span class="pcx-sk" style="width:62%" aria-hidden="true"></span><span class="pcx-sk" style="width:92%" aria-hidden="true"></span><span class="pcx-sk" style="width:78%" aria-hidden="true"></span><span class="pcx-sr">요약을 불러오는 중</span></div>';
        else {
            var name = (item && item.officeName) || (offices.filter(function (o) { return o.code === S.fcOffice; })[0] || {}).name || '';
            var when = item ? _rfTime(item.bulletinPublishTime) : '';
            inner = '<small class="pcx-ai-by">' + _esc(name) + (when ? ' · ' + when : '') + '</small>';
            if (!sm || sm.state === 'none') inner += '<div class="pcx-ai-none">' + (sm ? '해상 기상 내용이 포함되어 있지 않습니다.' : '이 지방청의 요약이 아직 없습니다.') + '</div>';
            else if (sm.state !== 'ok') inner += '<div class="pcx-ai-none">요약을 만들지 못했습니다 — 아래 전망 본문을 보세요.</div>';
            else {
                // 꼴이 어긋난 줄은 그리지 않는다(휴대폰 seaSummaryHtml 과 같은 거르기). 같은 해역이 이어지면 이름은 한 번만
                var zs = (Array.isArray(sm.zones) ? sm.zones : []).filter(function (x) { return x && typeof x === 'object' && String(x.zone || '').trim() && (x.wind || x.wave); });
                var ns = (Array.isArray(sm.notes) ? sm.notes : []).filter(function (n) { return n && typeof n === 'object' && String(n.kind || '').trim() && String(n.text || '').trim(); });
                zs.forEach(function (x, i) {
                    var first = i === 0 || zs[i - 1].zone !== x.zone, last = i === zs.length - 1 || zs[i + 1].zone !== x.zone;
                    if (first) inner += '<div class="pcx-ai-zone"><b>' + _esc(x.zone) + '</b>';
                    inner += '<span class="pcx-ai-zv"><span class="per">' + _esc(x.period || '') + '</span>' + (x.wind ? '<span>바람 <b>' + _esc(x.wind) + '</b>m/s</span>' : '') + (x.wave ? '<span>물결 <b>' + _esc(x.wave) + '</b>m</span>' : '') + '</span>';
                    if (last) inner += '</div>';
                });
                if (ns.length) inner += '<div class="pcx-ai-notes' + (zs.length ? '' : ' first') + '">' + ns.map(function (n) {
                    var col = 'grey'; try { col = RF.chipOf(n.kind) || 'grey'; } catch (e) { col = 'grey'; }
                    var txt = typeof window.renderMarineMarkup === 'function' ? window.renderMarineMarkup(n.text) : _esc(n.text);
                    return '<div class="pcx-ai-note"><span class="pcx-ai-chip ' + _esc(col) + '">' + _esc(n.kind) + '</span><span>' + txt + '</span></div>';
                }).join('') + '</div>';
                if (!zs.length && !ns.length) inner += '<div class="pcx-ai-none">해상 기상 내용이 포함되어 있지 않습니다.</div>';
            }
        }
        return '<div class="pcx-ai"><b class="pcx-ai-ttl">AI 해상 기상 요약</b><div class="pcx-ai-offices" role="group" aria-label="지방청 고르기">' + btns + '</div>' + inner + '</div>';          // 아래의 작은 제목 「전망 본문」은 _overviewHtml 이 붙인다(기록 85)
    }

    /** 전망 글 첫 줄에서 그 전망이 다루는 기간이 끝나는 때(ms)를 읽는다. 못 읽으면 NaN(= 「지난 전망」 표시를 붙이지 않는다). 기록 85 — 특보-13 (다)
     *  초단기 「※ 12월 11일 22시부터 12월 12일 04시까지의 전망입니다.」 · 「※ 12월 11일 10시부터 16시까지의 …」 / 단기 「※ 12월 11일부터 12월 15일까지의 …」(시각이 없으면 그 날이 끝날 때)
     *  해는 글에 없다 — 시작 날짜가 지금과 가장 가까운 해로 본다(연말 · 연초) */
    function _fcEnd(txt, nowMs) {
        var m = /(\d{1,2})월\s*(\d{1,2})일\s*(?:(\d{1,2})시)?\s*부터\s*(?:(\d{1,2})월\s*)?(?:(\d{1,2})일\s*)?(?:(\d{1,2})시)?\s*까지/.exec(String(txt || '').replace(/[\u2060\u200b]/g, ''));
        if (!m || (m[5] == null && m[6] == null)) return NaN;
        var y = new Date(nowMs).getFullYear(), mo1 = +m[1] - 1, d1 = +m[2], h1 = m[3] != null ? +m[3] : 0, st = NaN;
        [y - 1, y, y + 1].forEach(function (yy) { var t = new Date(yy, mo1, d1, h1).getTime(); if (isNaN(st) || Math.abs(t - nowMs) < Math.abs(st - nowMs)) st = t; });
        var d2 = m[5] != null ? +m[5] : d1, mo2 = m[4] != null ? +m[4] - 1 : (d2 < d1 ? mo1 + 1 : mo1);          // 「31일부터 2일까지」 — 달이 넘어감
        var y2 = new Date(st).getFullYear() + (m[4] != null && mo2 < mo1 ? 1 : 0);
        var en = m[6] != null ? new Date(y2, mo2, d2, +m[6]).getTime() : new Date(y2, mo2, d2 + 1, 0).getTime();
        if (en <= st && m[6] != null && m[5] == null) en += 864e5;          // 「22시부터 04시까지」 — 날짜 없이 자정을 넘김
        return en > st ? en : NaN;
    }

    function _overviewHtml() {
        var fcSrc = document.getElementById(S.fcTab === 'ultra' ? 'ultra-short-forecast-body' : 'short-term-forecast-body');
        var fc = fcSrc ? fcSrc.innerHTML : '';
        // 「지난 전망」(사용자 2026-12-11, 기록 85 — 특보-13 (다)): 전망이 다루는 기간이 이미 끝났으면 작은 제목 「전망 본문」 옆에 표시. 글은 기상청 것 그대로 둔다.
        //  기간은 앱이 그려 둔 첫 줄(.marine-forecast-period)에서만 읽는다 — 그 줄이 없거나 꼴이 다르면 표시하지 않는다. 화면은 5분마다 다시 그려져 그때 붙는다
        var per = fc ? fcSrc.querySelector('.marine-forecast-period') : null, fcEnd = per ? _fcEnd(per.textContent, Date.now()) : NaN;
        var old = isFinite(fcEnd) && Date.now() >= fcEnd ? '<span class="pcx-fc-old" title="이 전망이 다루는 기간이 지났습니다. 기상청의 새 전망이 나오면 바뀝니다.">지난 전망</span>' : '';
        var ai = _aiHtml();
        return '<div class="pcx-ihead"><div><h2>전국 특보 현황</h2><p>해역을 고르면 그 해역의 상세가 이 칸에 나옵니다</p></div></div>' +
            '<div class="pcx-ibody">' +
              /* 「해역별」 카드 묶음은 뺐다(기록 11). [초단기] [단기]는 제목과 같은 줄의 오른쪽 끝(기록 18) */
              '<div class="pcx-sec pcx-sec-ov"><div class="pcx-sechead"><h3>기상청 해상 기상 전망</h3><div class="pcx-tabs"><button type="button" data-fc="ultra" class="' + (S.fcTab === 'ultra' ? 'on' : '') + '">초단기</button>' +
                '<button type="button" data-fc="short" class="' + (S.fcTab === 'short' ? 'on' : '') + '">단기</button></div></div>' +
                ai + ((ai || old) ? '<div class="pcx-fc-bodyttl' + (ai ? '' : ' solo') + '">' + (ai ? '전망 본문' : '') + old + '</div>' : '') +          /* solo = AI 요약이 없어 제목 글 없이 표시만 */
                /* 불러오는 동안 = 공통 스켈레톤(pc_shell.css §16, 특보 기록 53) */
                '<div class="pcx-fc">' + (fc || '<div class="pcx-skbox" aria-busy="true"><span class="pcx-sk" style="width:96%" aria-hidden="true"></span><span class="pcx-sk" style="width:100%" aria-hidden="true"></span><span class="pcx-sk" style="width:64%" aria-hidden="true"></span><span class="pcx-sr">전망을 불러오는 중</span></div>') + '</div></div>' +
            '</div>';
    }

    function _dl(a, noLift) {
        return '<dl class="pcx-dl2">' + (a.tmFc ? '<dt>발표</dt><dd>' + _esc(a.tmFc) + '</dd>' : '') +
            (a.tmEf ? '<dt>' + (a.isPreliminary ? '발효 예상' : '발효') + '</dt><dd>' + _esc(a.tmEf) + '</dd>' : '') +
            (a.tmCc && !noLift ? '<dt>해제 예상</dt><dd class="lift">' + _esc(a.tmCc) + '</dd>' : '') + '</dl>';
    }
    // ── 「특보정보 통보 이력」의 자료(사용자 2026-12-12, 기록 86) — 휴대폰 📋 창(alert_history.js showZoneBulletins)과 같은 주소를 읽는다 ──
    //   GET /api/zone-bulletins?zone=해역 이름 → { bulletins: [{ time:'2026.12.10 16:00', reportNo:'제12-27호', title:'풍랑주의보 연장', childOnly, national, … }], cut? }
    //   서버가 그 해역 「지금 특보의 발자취」(예비특보 → 발표 → 변경 · 연장 → 해제)를 새 것부터 준다. 묻는 이름은 앱의 📋 와 같다 — 특보구역(먼바다 · 앞바다) 이름.
    //     연안바다 · 평수구역만 특보인 해역도 그 위 특보구역 이름으로 묻는다(앱의 카드가 그 이름이다 — alerts/render.js createAlertElement)
    //   해역을 고를 때 한 번 읽고 5분 동안은 다시 묻지 않는다(그 사이라도 그 해역의 특보가 바뀌면 다시 읽는다). 못 읽었으면 1분 뒤에 다시.
    //   이 화면이 떠 있는 동안만 기억한다 — 저장하지 않는다. 옛 자료(appState.alerts 의 history — 2026-05-22 에서 멈춘 것)와 그것을 가리던 거르기(기록 84)는 걷어냈다
    var _zb = {}, ZB_KEEP = 5 * 60e3, ZB_RETRY = 60e3;
    function _zbSig(list) { return list.map(function (a) { return [a.zoneName, a.warnType, a.level, a.tmFc, a.tmEf, a.tmCc].join('|'); }).join('/'); }
    /** 그 해역의 통보 이력 — { list: 통보문 배열(아직 못 받았으면 null), cut: 앞부분이 보관 기간이 지나 없음, busy: 읽는 중 }. 읽을 때가 됐으면 읽기 시작하고, 다 읽으면 그 해역이 떠 있을 때만 다시 그린다 */
    function _zbGet(name, sig) {
        var c = _zb[name] || (_zb[name] = { at: 0, busy: false, ok: false, list: null, cut: false, sig: '' });
        if (!c.busy && (!c.at || c.sig !== sig || Date.now() - c.at >= (c.ok ? ZB_KEEP : ZB_RETRY))) {
            c.busy = true; c.at = Date.now(); c.sig = sig;
            var done = function (ok) { c.busy = false; c.ok = ok; c.at = Date.now(); if (_built && S.sel === name) _renderInsp(); };
            fetch('/api/zone-bulletins?zone=' + encodeURIComponent(name)).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
                c.list = (d && Array.isArray(d.bulletins) ? d.bulletins : []).filter(function (b) { return b && typeof b === 'object'; });
                c.cut = !!(d && d.cut);
                done(true);
            }).catch(function () { done(false); });          // 못 읽었을 때 전에 받아 둔 것이 있으면 그것을 그대로 둔다
        }
        return c;
    }
    /** 「2026.12.10 16:00」 → 「2026년 12월 10일 16시 00분」(위 특보 카드의 발표 시각과 같은 꼴). 그 꼴이 아니면 온 그대로 */
    function _zbTime(t) {
        var m = /^(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2})/.exec(String(t || ''));
        return m ? m[1] + '년 ' + m[2] + '월 ' + m[3] + '일 ' + m[4] + '시 ' + m[5] + '분' : String(t || '');
    }
    /** 해역 상세 — 차례: 특보(카드 → 다가오는 특보 → 평수구역 · 연안바다 줄) → 특보정보 통보 이력(접어 둠 · 지금 걸린 특보가 없거나 통보문이 0건이면 칸째 없음, 기록 84 · 86) → 해역 평균 → 앞으로 3일 → 기상부이 관측 */
    function _zoneHtml(z) {
        var chg = _upFormalAt(z) !== Infinity;          // 곧 다른 정식 특보로 바뀐다 — 지금 특보의 「해제 예상」은 적지 않는다(기록 66)
        // 지금 발효 중인 것 먼저, 그다음 다가오는 것(발표되어 아직 발효 전 · 예비특보 — 「다가오는 특보」 이름표, 기록 60)
        // 이름표 「다가오는 특보」는 예비특보만 있는 해역에서는 붙이지 않는다(사용자 2026-12-11, 기록 85 — 특보-5 (나)): 카드 제목에 이미 「예비특보」가 있다.
        //  발효 중인 특보와 함께 있는 해역은 전처럼 붙인다. 발표되어 아직 발효 전인 정식 특보(제목이 「풍랑주의보」처럼 나온다)가 있는 해역도 붙인다 — 이름표가 없으면 발효 중인 것으로 읽힌다
        var upTag = z.cur.length > 0 || z.ups.some(function (a) { return _lvOf(a) !== 1; });
        var cards = z.cur.concat(z.ups).map(function (a) {
            var up = !!a.isPreliminary;
            return '<div class="pcx-wcard ' + LV_CLASS[_rank(a)] + '">' + (up && upTag ? '<span class="pcx-esc-k">다가오는 특보</span>' : '') +
                '<h4>' + _esc(up ? _nameFull(a).replace('(발효 예정)', '') : _alertTitle(a)) + '</h4>' + _dl(a, chg && !up) + '</div>';
        }).join('');
        // 「격상 가능성」 안내(기록 39 · 60 · 64) — 붉은 칸. 태풍 쪽은 어느 급이 될지 · 언제인지 자료에 없을 수 있다(「시간대 정보 없음」, 기록 66)
        // 이 칸에는 「다가오는 특보」 이름표를 붙이지 않는다 — 발표된 것이 아니라 가능성 안내다(사용자 2026-12-09, 기록 73). 제목이 맨 윗줄, 그 오른쪽에 [통보문]
        //  [통보문]은 통보문 목록이 아니라 그 안내가 적힌 원문을 바로 연다(사용자 2026-12-09, 기록 73) — data-escdoc = z.esc 의 차례. 원문 주소가 없는 안내만 목록을 연다
        var escHtml = z.esc.map(_escInfo).map(function (e, i) {
            var has = !!_escDocUrl(z.esc[i]);
            return '<div class="pcx-esc"><div class="pcx-esc-h"><b>' + _esc(e.title) + '</b>' +
                '<button type="button" class="pcx-btn pcx-btn-s" ' + (has ? 'data-escdoc="' + i + '" title="이 안내가 적힌 원문을 바로 엽니다"' : 'data-bulletin title="이 해역의 통보문 목록을 엽니다"') + '><i class="fa-regular fa-file-lines"></i>통보문</button></div>' +
                '<div class="pcx-esc-w">' + _esc(_escWhen(e)) + '</div><small>발효 여부와 시점은 조정될 수 있음</small></div>';
        }).join('');
        if (z.lapsed) cards = '<div class="pcx-note" style="margin-top:0"><b>' + _esc(z.lapsed.type) + ' 예비특보 시간 지남</b><br>예고시간 ' + _esc(typeof formatWarningTime === 'function' ? formatWarningTime(z.lapsed.tmEf) : z.lapsed.tmEf) +
            '<br>예고한 시간에 특보가 발표되지 않았습니다. 기상청이 취소한 것은 아니며, 이후 발표될 수 있습니다.</div>';
        else if (!cards && !escHtml) cards = '<div class="pcx-note" style="margin-top:0">발효 중인 특보가 없습니다.</div>';

        // 평수구역 · 연안바다(기록 46 · 51 · 52) — 줄을 누르면 그 자리에서 발표 · 발효 · 해제 예상이 펼쳐진다. 없는 해역은 아무것도 그리지 않는다(기록 36)
        var subs = (typeof COASTAL_MAPPING !== 'undefined' && COASTAL_MAPPING[z.name]) || [];
        var subHtml = subs.length ? '<div class="pcx-subz">' + subs.map(function (sb) {
            var al = _subAlerts(sb.fullName).slice().sort(function (a, b) { return _rank(b) - _rank(a); }), open = !!S.subOpen[_nz(sb.fullName)];
            var lk = !al.length && typeof window.lapsedKid === 'function' ? window.lapsedKid(sb.fullName) : null;          // 예고시간이 발표 없이 지난 구역(회색)
            var btn = '<button type="button" class="pcx-subrow" data-sub="' + _esc(sb.fullName) + '" aria-expanded="' + open + '"><span class="pcx-subn">' + _esc(sb.name) + '</span>' +
                '<span class="pcx-subb">' + (al.length ? _cell(al[0], false) : lk ? '<span class="pcx-cell lapsed">시간 지남</span>' : '<span class="pcx-subnone">특보 없음</span>') + '</span><i class="fa-solid fa-chevron-' + (open ? 'up' : 'down') + '" aria-hidden="true"></i></button>';
            if (!open) return btn;
            return '<div class="pcx-subbox">' + btn + (al.length ? al.map(function (a) { return (al.length > 1 ? '<b class="pcx-subt">' + _esc(_nameFull(a)) + '</b>' : '') + _dl(a, false); }).join('')
                : lk ? '<p class="pcx-subnote">예고시간 ' + _esc(typeof formatWarningTime === 'function' ? formatWarningTime(lk.tmEf) : lk.tmEf) + '<br>예고한 시간에 특보가 발표되지 않았습니다. 이후 발표될 수 있습니다.</p>'
                : '<p class="pcx-subnote">이 구역에는 발효 중인 특보가 없습니다.</p>') + '</div>';
        }).join('') + '</div>' : '';

        var avg = window.ZoneAvg && typeof window.ZoneAvg.getAverages === 'function' ? window.ZoneAvg.getAverages(z.name) : null;
        var nums = avg ? '<div class="pcx-nums"><div class="pcx-num"><span>평균 유의파고</span><b>' + avg.avgWh + '<small>m</small></b></div>' +
            '<div class="pcx-num"><span>평균 풍속</span><b>' + avg.avgWs + '<small>m/s</small></b></div></div>'          // 아래 설명 글(대해구 몇 곳 · 예보 시각)은 뺌(기록 73)
            : '<div class="pcx-note">평균 파고·풍속 자료가 없습니다.</div>';

        // 특보가 없는 해역에는 [통보문 원문] 단추와 「특보정보 통보 이력」 칸을 아예 그리지 않는다(사용자 2026-12-10, 기록 76 — "불필요하잖아")
        //  · 단추: 발효 중 · 다가오는 특보도, 격상 가능성 안내도, 특보가 걸린 평수구역 · 연안바다도 없을 때 뺀다
        //  · 이력 칸: 지금 걸린 특보(발효 중 · 다가오는 것 · 평수구역 · 연안바다의 것)가 없는 해역은 서버에 묻지도 않고 칸도 없다 — 앱도 그런 해역에는 📋 가 없다.
        //    (그런 해역을 물으면 서버가 지난 특보의 통보문을 준다 — 낡은 이력을 감추기로 한 것(사용자 2026-12-11, 특보-3 (나))과 어긋난다)
        //    걸린 특보가 있어도 받은 통보문이 0건이면 칸째 뺀다(기록 84 — 「0건」 칸을 눌러 「기록이 없습니다」를 보게 하지 않는다)
        var noAlert = !z.cur.length && !z.ups.length;
        var subAl = []; subs.forEach(function (sb) { subAl = subAl.concat(_subAlerts(sb.fullName)); });
        var subHas = subAl.length > 0;
        var docBtn = (noAlert && !z.esc.length && !subHas && !z.lapsed) ? '' : '<button type="button" class="pcx-btn primary" data-bulletin><i class="fa-regular fa-file-lines"></i>통보문 원문</button>';

        // 통보 이력 — 휴대폰 📋 창과 같은 자료(기록 86. 위 _zbGet). 서버가 준 차례(새 것부터) 그대로, 거르지 않고 모두. 줄 = 제목 / 발표 시각 · 호수
        //  받는 동안은 칸 제목만 먼저 그려 둔다(특보가 걸린 해역은 거의 언제나 통보문이 있어, 받은 뒤에 칸이 끼어드는 것보다 덜 흔들린다)
        var zb = (noAlert && !subHas) ? null : _zbGet(z.name, _zbSig(z.cur.concat(z.ups, subAl)));
        var hist = (zb && zb.list) || [], histN = !zb ? '' : zb.list ? hist.length + '건' : zb.busy ? '불러오는 중…' : '불러오지 못함';
        var histHtml = hist.length ? '<ul class="pcx-hist">' + hist.map(function (b) {
            return '<li><b>' + _esc((b.childOnly ? '〔연안/평수〕 ' : '') + String(b.title || '통보문') + (b.national ? ' (전국)' : '')) + '</b>' +
                '<time>' + _esc(_zbTime(b.time) + (b.reportNo ? ' · ' + b.reportNo : '')) + '</time></li>';
        }).join('') + '</ul>' + (zb.cut ? '<div class="pcx-note">이 특보의 앞부분 통보문은 보관 기간이 지나 여기에 없습니다.</div>' : '')
            : '<div class="pcx-note">' + (zb && zb.busy ? '통보 이력을 불러오는 중입니다…' : '통보 이력을 불러오지 못했습니다. 잠시 뒤에 다시 읽습니다.') + '</div>';
        var histSec = (!zb || (zb.list && !hist.length)) ? '' : '<div class="pcx-sec pcx-acc-sec"><button type="button" class="pcx-acc" data-hist aria-expanded="' + S.histOpen + '"><h3>특보정보 통보 이력</h3><small class="pcx-acc-n">' + histN + '</small>' +
            '<i class="fa-solid fa-chevron-' + (S.histOpen ? 'up' : 'down') + '" aria-hidden="true"></i></button>' + (S.histOpen ? histHtml : '') + '</div>';

        var sk = window.PcMap && typeof window.PcMap.sk === 'function' ? window.PcMap.sk() : '<div class="pcx-fc-msg">예보를 불러오는 중…</div>';
        return '<div class="pcx-ihead"><div><h2>' + _esc(z.name) + '</h2><p>' + z.region + ' · ' + _esc(z.sub) + '</p></div>' +
            '<button type="button" class="pcx-iconbtn" data-close title="선택 해제 (Esc)" aria-label="선택 해제"><i class="fa-solid fa-xmark"></i></button></div>' +
            '<div class="pcx-ibody">' +
              /* [통보문 원문]은 「특보」 제목 줄의 오른쪽 끝(기록 21) — 해역의 통보문 전체를 여는 단추라 카드가 여럿이어도 하나 */
              '<div class="pcx-sec"><div class="pcx-sechead"><h3>특보</h3>' + docBtn + '</div>' + cards + escHtml + subHtml + '</div>' +
              histSec +
              '<div class="pcx-sec"><h3>해역 평균</h3>' + nums + '</div>' +
              '<div class="pcx-sec"><h3>앞으로 3일 · 파고와 풍속</h3><div class="pcx-fcbox" data-zfc>' + sk + '</div></div>' +
              _buoyHtml(z) +
            '</div>';
    }

    // ── 기상부이 관측(기록 27 · 43 · 44) — 그 특보구역의 부이 목록. 줄을 누르면 바로 아래에 관측값과 「지난 3일 관측」 그래프가 펼쳐진다(한 번에 하나) ──
    function _n(v) { return v == null || v === '' || !isFinite(+v) ? null : +v; }
    function _buoys(z) {
        var H = window.PcHomeData, out = [];
        try { out = H && typeof H.zoneBuoys === 'function' ? H.zoneBuoys(z.name) || [] : []; } catch (e) { out = []; }
        return out;
    }
    /** 「202612090110」 → 시각(ms). 읽지 못하면 NaN */
    function _bt(tm) { var m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(String(tm || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : NaN; }
    function _bwh(d) { return d ? _n(d.waveHeightSig != null ? d.waveHeightSig : d.waveHeight) : null; }
    function _buoyHtml(z) {
        var list = _buoys(z);
        if (!list.length) return '';
        var H = window.PcHomeData, f1 = function (v) { return v == null ? '—' : v.toFixed(1); };
        var rows = list.map(function (b) {
            var d = b.d, wh = _bwh(d), ws = d ? _n(d.windSpeed) : null, m = /^\d{8}(\d{2})(\d{2})/.exec(String((d && d.tm) || '')), on = S.buoy === b.id;
            var nm = String(b.label || b.name || ''), ty = b.typeName && nm.slice(-b.typeName.length) !== b.typeName ? b.typeName : '';          // 이름에 이미 종류가 붙은 부이(「오륙도 등표」)는 또 적지 않는다
            var row = '<button type="button" class="pcx-buoy' + (on ? ' on' : '') + '" data-buoy="' + _esc(b.id) + '" aria-expanded="' + on + '">' +
                '<span class="pcx-buoy-n" title="' + _esc(nm + (ty ? ' · ' + ty : '')) + '"><b>' + _esc(nm) + '</b>' + (ty ? '<small>' + _esc(ty) + '</small>' : '') + '</span>' +
                '<span>파고 <b>' + f1(wh) + '</b>' + (wh == null ? '' : 'm') + '</span><span>풍속 <b>' + f1(ws) + '</b>' + (ws == null ? '' : 'm/s') + '</span>' +
                '<time>' + (m ? m[1] + ':' + m[2] : '—') + '</time><i class="fa-solid fa-chevron-' + (on ? 'up' : 'down') + '" aria-hidden="true"></i></button>';
            if (!on) return row;
            if (!d) return row + '<div class="pcx-buoy-obs"><p class="pcx-subnote" style="padding:0">지금 들어온 관측값이 없습니다.</p></div>';
            var dir = null; try { dir = d.windDirection != null && H && typeof H.dir16 === 'function' ? H.dir16(d.windDirection) : null; } catch (e) { dir = null; }
            var cell = function (k, v, u, dg, extra) { v = _n(v); return v == null ? '' : '<div class="pcx-num"><span>' + k + '</span><b>' + v.toFixed(dg) + '<small>' + u + '</small></b>' + (extra ? '<small>' + _esc(extra) + '</small>' : '') + '</div>'; };
            var cells = cell('유의파고', wh, 'm', 1) + cell('최대파고', d.waveHeightMax, 'm', 1) + cell('평균파고', d.waveHeightAvg, 'm', 1) + cell('파주기', d.wavePeriod, '초', 1) +
                cell('풍속', d.windSpeed, 'm/s', 1, dir) + cell('돌풍', d.windGust, 'm/s', 1) + cell('수온', d.waterTemp, '℃', 1) + cell('기온', d.airTemp, '℃', 1) +
                cell('기압', d.pressure, 'hPa', 1) + cell('습도', d.humidity, '%', 0);
            return row + '<div class="pcx-buoy-obs">' + (cells ? '<div class="pcx-buoy-cells">' + cells + '</div>' : '') + '<div class="pcx-bh" data-bh="' + _esc(b.id) + '"></div></div>';
        }).join('');
        return '<div class="pcx-sec pcx-buoysec"><div class="pcx-sechead base"><h3>기상부이 관측</h3><small>' + list.length + '곳 · 누르면 그 아래에 펼쳐집니다</small></div><div class="pcx-buoys">' + rows + '</div></div>';
    }

    // 「지난 3일 관측」 — 서버가 쌓아 둔 관측값(GET /api/buoy-history?stn=번호,번호 → { items: { 번호: [{ tm, wh, ws }] } }).
    //   서버에 그 기능이 아직 없으면(404 등) 한 번만 물어보고 그만둔다 — 그때는 지금 들어온 관측값 한 점만 그린다(지어낸 선은 그리지 않는다)
    var _bhStore = {}, _bhAt = 0, _bhBusy = false, _bhNo = false, _bhD = null;
    function _bhLoad(ids) {
        if (_bhNo || _bhBusy || !ids.length || (_bhAt && Date.now() - _bhAt < 10 * 60e3 && ids.every(function (id) { return _bhStore[id]; }))) return;
        _bhBusy = true; _bhAt = Date.now();
        fetch('/api/buoy-history?stn=' + ids.map(encodeURIComponent).join(',')).then(function (r) { if (!r.ok) { _bhNo = true; return null; } return r.json(); }).then(function (j) {
            _bhBusy = false;
            var it = j && j.items && typeof j.items === 'object' ? j.items : null;
            if (!it) { _bhNo = true; return; }
            ids.forEach(function (id) {
                _bhStore[id] = (Array.isArray(it[id]) ? it[id] : []).map(function (x) { return { t: _bt(x && x.tm), wh: _n(x && x.wh), ws: _n(x && x.ws) }; })
                    .filter(function (x) { return isFinite(x.t) && (x.wh != null || x.ws != null); });
            });
            if (_built && S.sel) _buoyChart();
        }).catch(function () { _bhBusy = false; _bhNo = true; });
    }
    function _buoyChart() {
        var box = _root && _root.querySelector('[data-bh]'); _bhD = null;
        if (!box || !S.sel || !S.buoy) return;
        var z = M.byName[S.sel], list = z ? _buoys(z) : [], b = list.filter(function (x) { return x.id === S.buoy; })[0];
        if (!b) return;
        _bhLoad(list.map(function (x) { return x.id; }));
        var now = Date.now(), t0 = now - 72 * 3600e3, pts = (_bhStore[b.id] || []).slice();
        var cur = b.d ? { t: _bt(b.d.tm), wh: _bwh(b.d), ws: _n(b.d.windSpeed) } : null;          // 지금 화면의 관측값도 한 점(쌓인 것에 같은 시각이 없을 때)
        if (cur && isFinite(cur.t) && (cur.wh != null || cur.ws != null) && !pts.some(function (p) { return p.t === cur.t; })) pts.push(cur);
        pts = pts.filter(function (p) { return p.t >= t0 && p.t <= now + 3600e3; }).sort(function (a, c) { return a.t - c.t; });
        var W = Math.max(260, Math.round(box.clientWidth || 323)), L = 26, R = W - 30, T = 18, B = 96;
        var mw = Math.max.apply(null, [0].concat(pts.map(function (p) { return p.wh || 0; }))), ms = Math.max.apply(null, [0].concat(pts.map(function (p) { return p.ws || 0; })));
        // 두 눈금을 3m : 14m/s 로 맞춘다 — 풍랑주의보 기준이 가운데 높이의 주황 점선 하나로 겹친다. 값이 넘으면 둘을 같은 비율로 늘린다
        var whMax = Math.max(6, Math.ceil(Math.max(mw, ms * 3 / 14) / 3) * 3), wsMax = whMax * 14 / 3;
        var x = function (t) { return L + (Math.min(t, now) - t0) / (now - t0) * (R - L); }, yw = function (v) { return B - v / whMax * (B - T); }, ys = function (v) { return B - v / wsMax * (B - T); };
        var hasW = pts.some(function (p) { return p.wh != null; }), hasS = pts.some(function (p) { return p.ws != null; });
        var s = '<svg viewBox="0 0 ' + W + ' 116" height="116" role="img" aria-label="지난 3일 관측 파고와 풍속">';
        var first = pts.length ? x(pts[0].t) : R;
        if (first - L > 4) s += '<rect x="' + L + '" y="' + T + '" width="' + (first - L).toFixed(1) + '" height="' + (B - T) + '" fill="rgba(148,163,184,.06)"/>';
        s += '<line x1="' + L + '" x2="' + R + '" y1="' + B + '" y2="' + B + '" stroke="#223a66"/>';
        var d = new Date(t0); d.setHours(24, 0, 0, 0); var days = '';
        while (d.getTime() < now) {
            var px = x(d.getTime());
            s += '<line x1="' + px.toFixed(1) + '" x2="' + px.toFixed(1) + '" y1="' + T + '" y2="' + B + '" stroke="#223a66" stroke-dasharray="3 3"/>';
            if (R - px > 44) days += '<text class="day" x="' + (px + 3).toFixed(1) + '" y="110">' + d.getDate() + '일(' + '일월화수목금토'[d.getDay()] + ')</text>';
            d = new Date(d.getTime() + 864e5);
        }
        var mid = (T + B) / 2;
        s += '<line x1="' + L + '" x2="' + R + '" y1="' + mid + '" y2="' + mid + '" stroke="#f0a43a" stroke-opacity=".75" stroke-dasharray="5 4"/>';
        var fmt = function (v) { return v % 1 ? v.toFixed(1) : String(v); };
        s += '<text class="wh" x="' + (L - 6) + '" y="' + (B + 3.5) + '" text-anchor="end">0</text><text class="wh" x="' + (L - 6) + '" y="' + (mid + 3.5) + '" text-anchor="end">' + fmt(whMax / 2) + '</text><text class="wh" x="' + (L - 6) + '" y="' + (T + 3.5) + '" text-anchor="end">' + fmt(whMax) + '</text>' +
            '<text class="ws" x="' + (R + 6) + '" y="' + (B + 3.5) + '">0</text><text class="ws" x="' + (R + 6) + '" y="' + (mid + 3.5) + '">' + fmt(wsMax / 2) + '</text><text class="ws" x="' + (R + 6) + '" y="' + (T + 3.5) + '">' + fmt(wsMax) + '</text>' +
            '<text class="wh u" x="' + (L - 6) + '" y="9" text-anchor="end">m</text><text class="ws u" x="' + (R + 6) + '" y="9">m/s</text>';
        if (first - L > 170) s += '<text class="day" x="' + ((L + first) / 2).toFixed(1) + '" y="' + (mid - 8) + '" text-anchor="middle" style="font-size:11px">아직 쌓인 관측값이 없는 구간</text>';
        // 선 — 관측이 3시간 넘게 비면 잇지 않는다
        var path = function (k, y) {
            var out = '', prev = null;
            pts.forEach(function (p) { if (p[k] == null) return; out += (prev != null && p.t - prev <= 3 * 3600e3 ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + y(p[k]).toFixed(1) + ' '; prev = p.t; });
            return out;
        };
        if (hasW) s += '<path d="' + path('wh', yw) + '" fill="none" stroke="#38a3e6" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
        if (hasS) s += '<path d="' + path('ws', ys) + '" fill="none" stroke="#9b8afb" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
        var last = pts[pts.length - 1];
        if (last) {
            var few = pts.length <= 2, lx = x(last.t);
            if (last.wh != null) s += '<circle cx="' + lx.toFixed(1) + '" cy="' + yw(last.wh).toFixed(1) + '" r="3" fill="#38a3e6"/>';
            if (last.ws != null) s += '<circle cx="' + lx.toFixed(1) + '" cy="' + ys(last.ws).toFixed(1) + '" r="3" fill="#9b8afb"/>';
            if (few) {          // 점뿐일 때는 값을 옆에 적는다(두 글이 겹치면 위아래로 벌린다)
                var a1 = last.wh != null ? yw(last.wh) : null, a2 = last.ws != null ? ys(last.ws) : null;
                if (a1 != null && a2 != null && Math.abs(a1 - a2) < 13) { if (a1 >= a2) { a1 += 7; a2 -= 6; } else { a1 -= 6; a2 += 7; } }
                if (a1 != null) s += '<text class="v" x="' + (lx - 7).toFixed(1) + '" y="' + (a1 + 3.5).toFixed(1) + '" text-anchor="end" fill="#38a3e6">파고 ' + last.wh.toFixed(1) + '</text>';
                if (a2 != null) s += '<text class="v" x="' + (lx - 7).toFixed(1) + '" y="' + (a2 + 3.5).toFixed(1) + '" text-anchor="end" fill="#9b8afb">풍속 ' + last.ws.toFixed(1) + '</text>';
            }
        }
        s += '<line class="pcx-bh-sel" x1="0" x2="0" y1="' + T + '" y2="' + B + '" stroke="#e8eef8" stroke-opacity=".55" stroke-dasharray="2 3" visibility="hidden"/>' +
            '<circle class="pcx-bh-r1" r="5" fill="none" stroke="#e8eef8" stroke-width="1.5" visibility="hidden"/><circle class="pcx-bh-r2" r="5" fill="none" stroke="#e8eef8" stroke-width="1.5" visibility="hidden"/>' +
            days + '<text class="now" x="' + (R + 8) + '" y="110" text-anchor="end">지금</text></svg>';
        var miss = !pts.length ? '지난 3일 동안 들어온 관측값이 없습니다.' : !hasW ? '이 지점은 파고를 재지 않습니다' : !hasS ? '이 부이는 풍속을 재지 않습니다' : '';
        box.innerHTML = '<div class="pcx-bh-h"><b>지난 3일 관측</b><span class="pcx-bh-lg">' + (hasW ? '<span><i style="background:#38a3e6"></i>파고</span>' : '') + (hasS ? '<span><i style="background:#9b8afb"></i>풍속</span>' : '') +
            '<span class="n">쌓인 관측값 ' + pts.length + '개</span></span></div>' + s + (miss ? '<div class="pcx-note">' + miss + '</div>' : '');
        _bhD = { pts: pts, W: W, x: x, yw: yw, ys: ys };
    }

    // ── 그래프 위의 마우스(기록 20 · 44) — 가장 가까운 시각에 세로 금 + 고리 + 말풍선 하나(파고 · 풍속) ──
    var _zfc = null;          // 지금 그려져 있는 예보 그래프 { rows, W }
    function _dayHour(t, withMin) { var d = new Date(t), h = ('0' + d.getHours()).slice(-2); return d.getDate() + '일(' + '일월화수목금토'[d.getDay()] + ') ' + h + '시' + (withMin ? ' ' + ('0' + d.getMinutes()).slice(-2) + '분' : ''); }
    function _tipAt(cx, cy, t, wh, ws, withMin) {
        var tip = _root.querySelector('[data-fctip]'); if (!tip) return;
        tip.innerHTML = '<b>' + _dayHour(t, withMin) + '</b><small>' + (wh != null ? '<i style="background:#38a3e6"></i>파고 ' + wh.toFixed(1) + 'm' : '') + (ws != null ? '<i style="background:#9b8afb"></i>풍속 ' + ws.toFixed(1) + 'm/s' : '') + '</small>';
        tip.hidden = false;
        var half = tip.offsetWidth / 2, vw = document.documentElement.clientWidth;
        tip.style.left = Math.max(half + 6, Math.min(vw - half - 6, cx)) + 'px'; tip.style.top = cy + 'px';
    }
    function _chartOff() {
        if (!_root) return;
        var tip = _root.querySelector('[data-fctip]'); if (tip) tip.hidden = true;
        var els = _root.querySelectorAll('[data-insp-panel] .pcx-fc-sel, [data-insp-panel] .pcx-fc-ring, [data-insp-panel] .pcx-bh-sel, [data-insp-panel] .pcx-bh-r1, [data-insp-panel] .pcx-bh-r2');
        for (var i = 0; i < els.length; i++) els[i].setAttribute('visibility', 'hidden');
    }
    function _onInspMove(e) {
        var t = e.target && e.target.closest ? e.target : null;
        var fb = t ? t.closest('[data-zfc]') : null, bh = !fb && t ? t.closest('[data-bh]') : null;
        if (fb && _zfc) { _fcHover(fb, e); return; }
        if (bh && _bhD) { _bhHover(bh, e); return; }
        _chartOff();
    }
    function _fcHover(box, e) {
        var svgs = box.querySelectorAll('svg[role="img"]'); if (!svgs.length) { _chartOff(); return; }
        var rows = _zfc.rows, W = _zfc.W, t0 = rows[0].t, t1 = rows[rows.length - 1].t, rc = svgs[0].getBoundingClientRect();
        if (e.clientY < rc.top - 4 || e.clientY > svgs[svgs.length - 1].getBoundingClientRect().bottom + 18) { _chartOff(); return; }
        var t = t0 + ((e.clientX - rc.left) / rc.width * W - 46) / (W - 56) * (t1 - t0), best = null;
        rows.forEach(function (r) { if ((r.wh != null || r.ws != null) && (!best || Math.abs(r.t - t) < Math.abs(best.t - t))) best = r; });
        if (!best) { _chartOff(); return; }
        var xs = (46 + (best.t - t0) / (t1 - t0) * (W - 56)).toFixed(1), top = rc.top + 10;
        for (var i = 0; i < svgs.length; i++) {
            var sv = svgs[i], sel = sv.querySelector('.pcx-fc-sel'), ring = sv.querySelector('.pcx-fc-ring');
            if (sel) { sel.setAttribute('x1', xs); sel.setAttribute('x2', xs); sel.setAttribute('visibility', 'visible'); }
            if (!ring) { sv.insertAdjacentHTML('beforeend', '<circle class="pcx-fc-ring" r="5" fill="none" stroke="#e8eef8" stroke-width="1.5" visibility="hidden"/>'); ring = sv.querySelector('.pcx-fc-ring'); }
            var dot = null, cs = sv.querySelectorAll('circle:not(.pcx-fc-ring)');
            for (var k = 0; k < cs.length; k++) if (cs[k].getAttribute('cx') === xs) { dot = cs[k]; break; }
            if (dot && ring) { ring.setAttribute('cx', xs); ring.setAttribute('cy', dot.getAttribute('cy')); ring.setAttribute('visibility', 'visible'); if (i === 0) top = dot.getBoundingClientRect().top; }
            else if (ring) ring.setAttribute('visibility', 'hidden');
        }
        _tipAt(rc.left + xs / W * rc.width, top, best.t, best.wh, best.ws, false);
    }
    function _bhHover(box, e) {
        var sv = box.querySelector('svg'), D = _bhD; if (!sv || !D.pts.length) { _chartOff(); return; }
        var rc = sv.getBoundingClientRect(), vx = (e.clientX - rc.left) / rc.width * D.W, best = null;
        D.pts.forEach(function (p) { if (!best || Math.abs(D.x(p.t) - vx) < Math.abs(D.x(best.t) - vx)) best = p; });
        var xs = D.x(best.t).toFixed(1), sel = sv.querySelector('.pcx-bh-sel'), r1 = sv.querySelector('.pcx-bh-r1'), r2 = sv.querySelector('.pcx-bh-r2'), ys = [];
        sel.setAttribute('x1', xs); sel.setAttribute('x2', xs); sel.setAttribute('visibility', 'visible');
        if (best.wh != null) { r1.setAttribute('cx', xs); r1.setAttribute('cy', D.yw(best.wh).toFixed(1)); r1.setAttribute('visibility', 'visible'); ys.push(D.yw(best.wh)); } else r1.setAttribute('visibility', 'hidden');
        if (best.ws != null) { r2.setAttribute('cx', xs); r2.setAttribute('cy', D.ys(best.ws).toFixed(1)); r2.setAttribute('visibility', 'visible'); ys.push(D.ys(best.ws)); } else r2.setAttribute('visibility', 'hidden');
        _tipAt(rc.left + xs / D.W * rc.width, rc.top + Math.min.apply(null, ys.concat([96])) / 116 * rc.height, best.t, best.wh, best.ws, true);
    }

    // ── 해역 상세의 3일 그래프 — 해역 안 한 점의 예보(파고·풍속)에 「해제 예상」 시각을 세로 선으로 겹친다 ──
    //    그래프는 pc_map.js 의 것을 그대로 쓴다(PcMap.series · PcMap.chart). 해역을 빠르게 넘길 때는 0.5초 기다렸다 묻는다.
    var _zfcT = 0, _zfcSeq = 0;
    function _zoneChart() {
        var box = _root && _root.querySelector('[data-zfc]');
        if (!box || !S.sel) return;
        if (!window.PcMap || !window.PcMap.series || !window.PcPlace) { box.innerHTML = '<div class="pcx-fc-msg">예보 그래프를 그릴 수 없습니다.</div>'; return; }
        var name = S.sel, my = ++_zfcSeq;
        clearTimeout(_zfcT);
        window.PcPlace.ready().then(function (ok) {
            if (my !== _zfcSeq || S.sel !== name) return;
            var b = _root.querySelector('[data-zfc]'); if (!b) return;
            var pt = ok ? window.PcPlace.zonePoint(name) : null;
            if (!pt) { b.innerHTML = '<div class="pcx-fc-msg">이 해역의 예보 지점을 찾지 못했습니다.</div>'; return; }
            var hit = window.PcMap.cached(pt[1], pt[0]);
            if (hit) { _zoneChartDraw(b, name, hit, pt); return; }
            _zfcT = setTimeout(function () {
                window.PcMap.series(pt[1], pt[0]).then(function (rows) {
                    if (my !== _zfcSeq || S.sel !== name) return;
                    var b2 = _root.querySelector('[data-zfc]'); if (b2) _zoneChartDraw(b2, name, rows, pt);
                });
            }, 500);
        });
    }
    function _at(rows, k, t) {          // 그 시각의 값(앞뒤 6시간 예보 사이를 곧게 이어 읽는다)
        for (var i = 1; i < rows.length; i++) {
            var a = rows[i - 1], b = rows[i];
            if (t >= a.t && t <= b.t && a[k] != null && b[k] != null) return a[k] + (b[k] - a[k]) * (t - a.t) / (b.t - a.t);
        }
        return null;
    }
    function _zoneChartDraw(box, name, rows, pt) {
        var z = M.byName[name], l = z ? _liftOf(z.alerts) : null, marks = [], note = '';
        var t0 = rows[0].t, t1 = rows[rows.length - 1].t;
        var vals = function (t) {
            var wh = _at(rows, 'wh', t), ws = _at(rows, 'ws', t);
            return [wh != null ? '파고 <b>' + wh.toFixed(1) + 'm</b>' : '', ws != null ? '풍속 <b>' + ws.toFixed(1) + 'm/s</b>' : ''].filter(Boolean).join(' · ');
        };
        // 곧 다른 정식 특보로 바뀌는 해역은 「해제 예상」 금을 긋지 않는다 — 그 시각에 풀리는 것이 아니다(기록 66)
        if (z && _upFormalAt(z) !== Infinity) l = null;
        if (l && l.at) {
            var t = l.at.getTime(), word = l.kind === 'pre' ? '발효 예상' : '해제 예상';
            if (t > t0 && t < t1) {
                marks.push({ t: t, label: word });
                var v = vals(t);
                if (v) note = word + ' 무렵(' + _esc(l.short.replace(/부터$/, '')) + ') 이 지점 예보<br>' + v;          // 두 줄(기록 37 · 38)
            } else if (t >= t1) note = word + '(' + _esc(l.short.replace(/부터$/, '')) + ')은 그래프 3일 범위 뒤입니다.';
        } else if (l && l.kind === 'none') note = '해제 예상 시각이 아직 발표되지 않았습니다.';
        var W = Math.max(280, Math.round((box.clientWidth || 402) - 22));
        var html = window.PcMap.chart(rows, W, { marks: marks,
            th: { wh: { v: 3, label: '풍랑주의보 기준 3m' }, ws: { v: 14, label: '14m/s' } } });
        var mw = Math.max.apply(null, rows.map(function (r) { return r.wh || 0; })), ms = Math.max.apply(null, rows.map(function (r) { return r.ws || 0; }));
        var key = (Math.max(1, mw * 1.2) >= 3 || Math.max(5, ms * 1.2) >= 14) ? '<div class="pcx-fc-key"><i></i>주황 점선 = 풍랑주의보 기준(파고 3m · 풍속 14m/s) · 주황으로 칠한 곳 = 기준을 넘는 시간</div>' : '';
        // 격상 가능성(기록 19 · 57) — 그래프 아래 붉은 글. 시점이 범위면 그 시작 시각의 예보를 읽는다
        var esc = z ? z.esc.map(_escInfo) : [];
        var escNote = esc.map(function (e) {
            var et = e.at ? e.at.getTime() : 0, v = et > t0 && et < t1 ? vals(et) : '';
            return '<div class="pcx-fc-note esc"><b>' + _esc(e.title) + '</b> ' + _esc(_escWhen(e)) + (v ? '<br>그 무렵 이 지점 예보: ' + v : '') + '</div>';
        }).join('');
        box.innerHTML = html + key + (note ? '<div class="pcx-fc-note">' + note + '</div>' : '') + escNote;          // 맨 아래 설명 글(예보 지점 좌표 · 6시간 간격)은 뺌(기록 73)
        // 그래프(pc_map.js 가 그린 것)에 덧그린다 — 그 파일은 해양지도도 쓰므로 건드리지 않는다
        var svgs = box.querySelectorAll('svg[role="img"]'), i, k;
        var addEsc = function (sv, isFirst) {          // 붉은 점선 세로 금 + 첫 그래프에 「격상 가능」
            esc.forEach(function (e) {
                var et = e.at ? e.at.getTime() : 0; if (!(et > t0 && et < t1)) return;
                var mx = 46 + (et - t0) / (t1 - t0) * (W - 56), right = mx > W - 80;
                sv.insertAdjacentHTML('beforeend', '<line x1="' + mx.toFixed(1) + '" x2="' + mx.toFixed(1) + '" y1="12" y2="56" stroke="#e5484d" stroke-width="1.5" stroke-dasharray="4 3"/>' +
                    (isFirst ? '<text class="pcx-fc-mark esc" x="' + (right ? mx - 5 : mx + 5).toFixed(1) + '" y="11" text-anchor="' + (right ? 'end' : 'start') + '">격상 가능</text>' : ''));
            });
        };
        for (i = 0; i < svgs.length; i++) {
            var tt = svgs[i].querySelectorAll('circle > title');          // 점의 기본 말풍선은 뺀다 — 이 화면의 말풍선과 겹친다(기록 20)
            for (k = 0; k < tt.length; k++) tt[k].parentNode.removeChild(tt[k]);
            addEsc(svgs[i], i === 0);
        }
        _zfc = { rows: rows, W: W };
    }

    function _tm(s) { var m = /^(\d{4})(\d{2})(\d{2})(\d{2})/.exec(s || ''); return m ? (+m[2]) + '.' + (+m[3]) + ' ' + m[4] + '시' : ''; }
    function _esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

    function _onInspClick(e) {
        if (e.target.closest('[data-close]')) { _select('', false); return; }
        var of = e.target.closest('[data-office]'); if (of) { S.fcOffice = of.getAttribute('data-office'); _offSave(S.fcOffice); _renderInsp(); return; }          // 고른 지방청을 기억한다(기록 75)
        var fc = e.target.closest('[data-fc]'); if (fc) { S.fcTab = fc.getAttribute('data-fc'); _renderInsp(); return; }
        var ed = e.target.closest('[data-escdoc]');
        if (ed && S.sel) { var zz = M.byName[S.sel], it = zz && zz.esc[+ed.getAttribute('data-escdoc')]; if (it && _escDocOpen(it)) return; if (typeof window.showZoneBulletins === 'function') window.showZoneBulletins(S.sel); return; }
        if (e.target.closest('[data-bulletin]') && S.sel && typeof window.showZoneBulletins === 'function') { window.showZoneBulletins(S.sel); return; }
        var sb = e.target.closest('[data-sub]');          // 평수구역 · 연안바다 줄 — 펼치고 접는다. 펼친 구역은 지도에서도 강조한다
        if (sb && S.sel) {
            var full = sb.getAttribute('data-sub'), k = _nz(full), open = !S.subOpen[k];
            if (open) S.subOpen[k] = true; else delete S.subOpen[k];
            S.selSub = open ? full : (_nz(S.selSub) === k ? '' : S.selSub);
            _renderInsp(); _restyle(); return;
        }
        if (e.target.closest('[data-hist]')) { S.histOpen = !S.histOpen; _renderInsp(); return; }
        var bu = e.target.closest('[data-buoy]');
        if (bu) { var id = bu.getAttribute('data-buoy'); S.buoy = S.buoy === id ? '' : id; _renderInsp(); }
    }

    // ── 고르기 · 마우스 ───────────────────────────────────────────────────

    function _select(name, fromList, sub) {
        if ((name || '') !== S.sel) { S.subOpen = {}; S.histOpen = false; S.buoy = ''; _zfc = null; }          // 해역을 바꾸면 펼쳐 둔 것은 처음으로
        S.sel = name || ''; S.selSub = (S.sel && sub) || '';
        if (S.selSub) { S.subOpen = {}; S.subOpen[_nz(S.selSub)] = true; }          // 지도에서 구역을 눌렀다 — 그 줄을 펼친다(기록 29)
        _markRows();
        _renderInsp();
        _restyle();
        if (S.sel) {
            if (!S.insp) _toggleInsp();
            if (!S.selSub) _focusMap(S.sel);
            if (!fromList) { var r = _root.querySelector('.pcx-row.sel'); if (r) r.scrollIntoView({ block: 'nearest' }); }
        }
    }

    function _hover(name, pixel, sub) {
        if (name === S.hov && !pixel && !S.hovSub) return;
        S.hov = name || ''; S.hovSub = (S.hov && sub) || '';
        _markRows();
        _restyle();
        var tip = _root.querySelector('[data-tip]');
        var z = S.hov ? M.byName[S.hov] : null;
        if (!z || !pixel) { tip.hidden = true; return; }
        // 특보마다 한 줄: 「풍랑경보 · 해제 예상 10일 밤(21시~24시)」 · 「풍랑 예비특보 · 발효 예상 9일 밤(18시~24시)」 — 시각은 발표된 시간까지(특보 기록 6 · 15)
        var tm = function (s) { return _short(s) + _span(s); };
        var chg = _upFormalAt(z) !== Infinity;
        var lines = z.cur.concat(z.ups).map(function (a) {
            var w = a.isPreliminary ? (a.tmEf ? ' · 발효 예상 ' + tm(a.tmEf) : '') : (a.tmCc && !chg ? ' · 해제 예상 ' + tm(a.tmCc) : '');
            return '<small>' + _esc(_nameFull(a).replace('(발효 예정)', '') + w) + '</small>';
        }).join('') || '<small>' + (z.ctop ? '연안 ' + LV_NAME[z.ctop] : '특보 없음') + '</small>';
        var head = _esc(z.name);
        // 연안바다 · 평수구역 위에서는 그 구역의 특보를 적는다(기록 29). 평균 파고 · 풍속은 구역만의 값이 없어 속한 해역의 값이다
        if (S.hovSub) {
            var si = _subInfo(S.hovSub);
            head = _esc(z.name + ' ' + si.label);
            lines = _subAlerts(S.hovSub).map(function (a) {
                var w2 = a.isPreliminary ? (a.tmEf ? ' · 발효 예상 ' + tm(a.tmEf) : '') : (a.tmCc ? ' · 해제 예상 ' + tm(a.tmCc) : '');
                return '<small>' + _esc(_nameFull(a).replace('(발효 예정)', '') + w2) + '</small>';
            }).join('') || '<small>특보 없음</small>';
        }
        // 셋째 줄: 그 해역의 평균 파고 · 풍속(특보 기록 10) — 오른쪽 칸 「해역 평균」과 같은 계산, 이미 받아 둔 자료. 평균을 낼 예보가 없으면 이 줄만 뺀다
        var avg = null; try { avg = window.ZoneAvg && typeof window.ZoneAvg.getAverages === 'function' ? window.ZoneAvg.getAverages(z.name) : null; } catch (e) { avg = null; }
        if (avg && avg.avgWh != null && avg.avgWs != null) lines += '<small class="pcx-tip-avg">' + (S.hovSub ? _esc(z.name) + ' ' : '') + '평균 파고 <b>' + _esc(avg.avgWh) + 'm</b> · 평균 풍속 <b>' + _esc(avg.avgWs) + 'm/s</b></small>';
        tip.innerHTML = head + lines;
        tip.hidden = false;
        // 지도 밖으로 나가지 않게 — 오른쪽 · 아래 끝에서는 마우스의 반대쪽으로 넘긴다(말풍선은 CSS 로 마우스에서 12px 떨어져 있다)
        var box = tip.parentNode, tw = tip.offsetWidth, th = tip.offsetHeight, x = pixel[0], y = pixel[1];
        if (x + 12 + tw > box.clientWidth - 6) x = Math.max(-6, x - tw - 24);
        if (y + 12 + th > box.clientHeight - 6) y = Math.max(-6, y - th - 24);
        tip.style.left = x + 'px'; tip.style.top = y + 'px';
    }

    function _onKey(e) {
        if (!_visible) return;
        if (/(^| )pcx-(life|acc|news|home)-on( |$)/.test(document.body.className)) return;   // 다른 2차 화면이 위에 떠 있으면 그 화면이 키를 받는다
        var t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
        if (document.querySelector('.modal:not(.hidden), .popup-overlay.show')) return;
        if (e.key === 'Escape') {
            if (typing) { t.blur(); return; }
            if (S.sel) { _select('', false); e.preventDefault(); }
            return;
        }
        if (typing) return;
        if (e.key === ']') { _toggleInsp(); return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            var rows = Array.prototype.slice.call(_root.querySelectorAll('.pcx-row'));
            if (!rows.length) return;
            e.preventDefault();
            var i = rows.findIndex(function (r) { return r.getAttribute('data-zone') === S.sel; });
            i = i < 0 ? (e.key === 'ArrowDown' ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
            _select(rows[i].getAttribute('data-zone'), false);
        }
    }

    // ── 지도 ─────────────────────────────────────────────────────────────

    function _hatchPattern() {
        if (_hatch) return _hatch;
        var c = document.createElement('canvas'); c.width = c.height = 10;
        var x = c.getContext('2d');
        x.fillStyle = 'rgba(240,164,58,.10)'; x.fillRect(0, 0, 10, 10);
        x.strokeStyle = 'rgba(240,164,58,.55)'; x.lineWidth = 2;
        x.beginPath(); x.moveTo(-2, 12); x.lineTo(12, -2); x.moveTo(-2, 2); x.lineTo(2, -2); x.moveTo(8, 12); x.lineTo(12, 8); x.stroke();
        _hatch = x.createPattern(c, 'repeat');
        return _hatch;
    }
    /** 태풍 특보 해역의 채움(기록 32) — 급의 색 위에 흰 점무늬. 「내 바다」 지도(pc_home.js _dotPattern)와 같은 무늬 */
    var _dots = {};
    function _dotPattern(lv) {
        if (_dots[lv]) return _dots[lv];
        var c = document.createElement('canvas'); c.width = c.height = 8;          // 점 사이 8px — 더 촘촘하면 점에 가려 급의 색이 안 읽힌다
        var x = c.getContext('2d');
        x.fillStyle = lv === 3 ? 'rgba(229,72,77,.44)' : lv === 2 ? 'rgba(240,164,58,.36)' : 'rgba(240,164,58,.16)'; x.fillRect(0, 0, 8, 8);
        x.fillStyle = 'rgba(255,255,255,.8)'; x.beginPath(); x.arc(4, 4, 1.1, 0, Math.PI * 2); x.fill();
        _dots[lv] = x.createPattern(c, 'repeat');
        return _dots[lv];
    }
    function _fillFor(lv, dim, ty) {
        if (ty && lv && !dim) return _dotPattern(lv);
        if (lv === 3) return dim ? 'rgba(229,72,77,.10)' : 'rgba(229,72,77,.30)';
        if (lv === 2) return dim ? 'rgba(240,164,58,.07)' : 'rgba(240,164,58,.20)';
        if (lv === 1) return dim ? 'rgba(240,164,58,.06)' : _hatchPattern();
        return 'rgba(120,140,160,.03)';
    }
    function _strokeFor(lv) { return lv === 3 ? 'rgba(229,72,77,.95)' : lv === 2 ? 'rgba(240,164,58,.9)' : lv === 1 ? 'rgba(240,164,58,.6)' : 'rgba(148,163,184,.32)'; }

    /** 지도 범례(기록 77 — 사용자 2026-12-10 「특보 범례를 태풍과도 구분」. 「내 바다」 지도의 범례(그쪽 기록 67)와 같은 기준):
     *  종류(풍랑 · 태풍)로 묶고, **지도에 지금 칠해진 것만** 적는다. 아무것도 없으면 상자를 숨긴다.
     *   풍랑 = 민무늬 빨강(경보) · 주황(주의보) · 빗금(예비 — 다가오는 특보만 있는 해역)
     *   태풍 = 같은 색 위에 흰 점무늬(지금 태풍 특보가 발효 중인 해역 — z.mapTy)
     *  「평수구역 · 연안바다」 선은 지도를 가까이 당겨 그 선이 보일 때만. 지도의 + − 단추는 없다(휠 · 두 번 누르기로 확대) */
    var _lgNear = false;
    function _lgDraw() {
        var el = _root && _root.querySelector('[data-lg]'); if (!el) return;
        var lg = { w3: false, w2: false, w1: false, t3: false, t2: false };
        (M.zones || []).forEach(function (z) {
            var lv = Math.max(z.top || 0, z.ctop || 0); if (!lv) return;          // _fillStyle 과 같은 갈래(딸린 연안바다 · 평수구역의 색칠 포함)
            if (z.top && z.mapTy && z.top >= 2) lg['t' + z.top] = true; else lg['w' + lv] = true;
        });
        _lgNear = !!(_view && _view.getResolution() < SUB_NEAR);
        var DOT = 'radial-gradient(rgba(255,255,255,.85) 1px,transparent 1.6px) 0 0/5px 5px,';
        var sw = function (bg, line) { return '<i class="pcx-sw" style="background:' + bg + ';outline:1px solid ' + line + '"></i>'; };
        var grp = function (kind, icon, cls, items) {
            items = items.filter(Boolean);
            return items.length ? '<span class="g ' + cls + '"><b class="k"><i class="fa-solid ' + icon + '" aria-hidden="true"></i>' + kind + '</b>' + items.join('') + '</span>' : '';
        };
        var h = grp('풍랑', 'fa-water', 'wave', [
                lg.w3 && '<span>' + sw('rgba(229,72,77,.6)', 'var(--x-warn)') + '경보</span>',
                lg.w2 && '<span>' + sw('rgba(240,164,58,.5)', 'var(--x-adv)') + '주의보</span>',
                lg.w1 && '<span title="아직 발효 전 — 다가오는 특보만 있는 해역"><i class="pcx-sw pcx-lv-pre"></i>예비</span>']) +
            grp('태풍', 'fa-hurricane', 'ty', [
                lg.t3 && '<span title="지금 태풍경보가 발효 중인 해역">' + sw(DOT + 'rgba(229,72,77,.6)', 'var(--x-warn)') + '경보</span>',
                lg.t2 && '<span title="지금 태풍주의보가 발효 중인 해역">' + sw(DOT + 'rgba(240,164,58,.5)', 'var(--x-adv)') + '주의보</span>']) +
            (_lgNear ? '<span class="g sub"><span><i class="pcx-ln calm"></i>평수구역</span><span><i class="pcx-ln coast"></i>연안바다</span></span>' : '');
        el.innerHTML = h; el.hidden = !h;
    }
    function _mainName(f) { try { return window.OceanWarnZone.getMainZoneName(f); } catch (e) { return ''; } }
    function _fillStyle(f) {
        var name = _mainName(f), z = M.byName[name], lv = z ? z.top : 0, dim = z ? !_matches(z) : true, ty = !!(z && lv && z.mapTy);
        var key = 'f' + lv + (dim ? 'd' : '') + (ty ? 't' : '');
        return _styleCache[key] || (_styleCache[key] = new ol.style.Style({ fill: new ol.style.Fill({ color: _fillFor(lv, dim, ty) }) }));
    }

    // ── 연안바다 · 평수구역(특보 기록 29) — 해역 안의 작은 구역. 특보가 있으면 색칠(지금까지와 같다), 지도를 가까이 당기면 선과 이름표가 따로 보인다 ──
    var SUB_NEAR = 620;          // m/px — 이보다 가까울 때(확대 8 이상, 휴대폰 해양지도의 구역 이름표와 같은 기준) 선 · 이름표 · 마우스 반응
    var SUB_COL = { calm: '#2dd4bf', coast: '#c4b5fd' };          // 평수구역 = 청록 점선, 연안바다 = 연보라 긴 점선
    var _subMap = null;
    function _nz(s) { var t = String(s || '').replace(/\s+/g, ''); return /평수구$/.test(t) ? t + '역' : t; }          // 서버가 「평수구역」을 「평수구」로 줄여 보내는 때가 있다(휴대폰 alerts/render.js 와 같은 처리)
    /** 구역의 전체 이름 → { full, parent(속한 해역), label(해역 이름을 뗀 이름 — 「평수구역」 「북부앞평수구역」), kind('calm' 평수구역 | 'coast' 연안바다 | '') } */
    function _subInfo(full) {
        if (!_subMap) {
            _subMap = {};
            if (typeof COASTAL_MAPPING !== 'undefined') Object.keys(COASTAL_MAPPING).forEach(function (p) {
                (COASTAL_MAPPING[p] || []).forEach(function (x) { _subMap[_nz(x.fullName)] = { parent: p, label: x.name }; });
            });
        }
        var k = _nz(full), m = _subMap[k] || { parent: k.indexOf('중') > 0 ? k.replace(/중.*$/, '') : '', label: k };
        return { full: full, parent: m.parent, label: m.label, kind: /평수/.test(k) ? 'calm' : /연안/.test(k) ? 'coast' : '' };
    }
    function _subAlerts(full) {
        var all = (window.appState && window.appState.coastalAlerts) || {}, hit = all[full];
        if (!hit) { var k = _nz(full); Object.keys(all).some(function (n) { if (_nz(n) === k) { hit = all[n]; return true; } return false; }); }
        return (hit || []).filter(function (a) { return !_skip(a); });
    }
    function _subName(f) { try { return window.OceanWarnZone.getSubFullName ? window.OceanWarnZone.getSubFullName(f) : ''; } catch (e) { return ''; } }
    function _subFillStyle(f, res) {
        var full = _subName(f), near = res < SUB_NEAR, sel = !!full && _nz(full) === _nz(S.selSub), hov = !!full && full === S.hovSub;
        var lv = _subAlerts(full).reduce(function (m, a) { return Math.max(m, _rank(a)); }, 0);
        if (!lv && !near && !sel) return null;
        var info = _subInfo(full), col = SUB_COL[info.kind] || '#a8b8d2', label = near || sel ? info.label : '';
        var key = 's' + lv + (near ? 'n' : '') + (sel ? 's' : hov ? 'h' : '') + info.kind + '|' + label;
        if (_styleCache[key]) return _styleCache[key];
        var stroke = sel ? new ol.style.Stroke({ color: col, width: 3 })
            : hov ? new ol.style.Stroke({ color: '#ffffff', width: 2 })
            : near ? new ol.style.Stroke({ color: col, width: 1.6, lineDash: info.kind === 'calm' ? [2, 4] : [9, 5] })
            : new ol.style.Stroke({ color: _strokeFor(lv), width: 0.8, lineDash: [3, 3] });
        var st = [new ol.style.Style({
            // 특보가 없어도 안쪽에 마우스가 걸리게 거의 투명한 채움을 둔다. 고른 구역은 옅은 흰 덧칠
            fill: new ol.style.Fill({ color: lv ? _fillFor(lv, false) : sel ? 'rgba(255,255,255,.10)' : 'rgba(255,255,255,.004)' }),
            stroke: stroke, zIndex: sel ? 3 : hov ? 2 : 1,
            text: label ? new ol.style.Text({ text: label, font: (sel ? '600 ' : '500 ') + '11px Inter, "Noto Sans KR", sans-serif', fill: new ol.style.Fill({ color: col }),
                stroke: new ol.style.Stroke({ color: 'rgba(6, 14, 34,.92)', width: 3 }), overflow: false }) : undefined
        })];
        if (lv && sel) st.push(new ol.style.Style({ fill: new ol.style.Fill({ color: 'rgba(255,255,255,.10)' }), zIndex: 3 }));
        _styleCache[key] = st;
        return st;
    }
    /** 그 자리에 있는 연안바다/평수구역 — 선이 보이는 거리(가까이 당긴 때)이거나 그 구역에 특보가 있을 때만 잡는다 */
    function _subAt(pixel) {
        if (!_subL) return null;
        var near = _view.getResolution() < SUB_NEAR;
        var f = _map.forEachFeatureAtPixel(pixel, function (x) { return x; }, { layerFilter: function (l) { return l === _subL; } });
        var full = f ? _subName(f) : '';
        if (!full || (!near && !_subAlerts(full).length)) return null;
        var info = _subInfo(full);
        return M.byName[info.parent] ? info : null;
    }
    function _lineStyle(f, res) {
        var name = _mainName(f), z = M.byName[name], lv = z ? z.top : 0;
        var sel = name === S.sel, hov = name === S.hov;
        var label = res < 1400 ? name.replace('앞바다', '').replace('먼바다', '') : '';
        var key = 'l' + lv + (sel ? 's' : hov ? 'h' : '') + '|' + label;
        if (_styleCache[key]) return _styleCache[key];
        var st = [new ol.style.Style({
            stroke: new ol.style.Stroke({ color: sel ? '#6ec1f5' : hov ? '#ffffff' : _strokeFor(lv), width: sel ? 3 : hov ? 2 : lv ? 1.3 : 0.8 }),
            zIndex: sel ? 3 : hov ? 2 : 1,
            text: label ? new ol.style.Text({ text: label, font: (sel ? '600 ' : '500 ') + '11px Inter, "Noto Sans KR", sans-serif', fill: new ol.style.Fill({ color: lv ? '#f1f5f9' : '#8fa1c0' }),
                stroke: new ol.style.Stroke({ color: 'rgba(6, 14, 34,.9)', width: 3 }), overflow: false }) : undefined
        })];
        _styleCache[key] = st;
        return st;
    }
    function _restyle() { if (_fillL) { _styleCache = {}; _fillL.changed(); _lineL.changed(); if (_subL) _subL.changed(); } }
    var _subL = null, _userMoved = false;

    function _ensureMap() {
        if (_map) { _map.updateSize(); _fitOnce(); if (!_mainSrc.getFeatures().length) _load(); return; }
        if (typeof ol === 'undefined' || !window.OceanWarnZone) return;
        var layers = [];
        try {
            var k = window.oceanCreateKhoaLayer('BASEMAP_RLTMCOAST3857');
            layers.push(new ol.layer.Tile({ source: k.getSource(), className: 'pcx-base' }));
        } catch (e) { console.warn('[pc-warn] 배경지도 없이 그립니다', e && e.message); }
        _mainSrc = new ol.source.Vector(); _subSrc = new ol.source.Vector();
        _fillL = new ol.layer.Vector({ source: _mainSrc, style: _fillStyle, zIndex: 10 });
        _subL = new ol.layer.Vector({ source: _subSrc, style: _subFillStyle, zIndex: 11, declutter: true });          // 이름표끼리 겹치지 않게
        _lineL = new ol.layer.Vector({ source: _mainSrc, style: _lineStyle, zIndex: 20, declutter: true });
        _view = new ol.View({ center: ol.proj.fromLonLat([127.8, 35.9]), zoom: 6.4, minZoom: 5, maxZoom: 11 });
        _map = new ol.Map({ target: 'pcx-warn-map', layers: layers.concat([_fillL, _subL, _lineL]), view: _view,
            controls: ol.control.defaults.defaults({ zoom: false, rotate: false, attribution: false }).extend([new ol.control.Attribution({ collapsible: false })]) });
        if (window.PcWarnOverlay) window.PcWarnOverlay.attach(_map, _fillL);          // 「겹쳐 보기」(파고 · 바람 · 유속) — pc_warn_overlay.js
        _map.on('pointermove', function (e) {
            if (e.dragging) return;
            var sub = _subAt(e.pixel);          // 연안바다 · 평수구역이 먼저(해역 위에 얹혀 있다)
            if (sub) { _hover(sub.parent, e.pixel, sub.full); _map.getTargetElement().style.cursor = 'pointer'; return; }
            var f = _map.forEachFeatureAtPixel(e.pixel, function (x) { return x; }, { layerFilter: function (l) { return l === _fillL; } });
            var n = f ? _mainName(f) : '';
            _hover(M.byName[n] ? n : '', n ? e.pixel : null);
            _map.getTargetElement().style.cursor = n ? 'pointer' : '';
        });
        _map.getViewport().addEventListener('mouseleave', function () { _hover('', null); });
        // 사용자가 지도를 직접 움직이기 전까지는, 칸 크기가 바뀌면(창 크기·상세 칸 접기) 해역 전체가 보이게 다시 맞춘다
        _map.on('pointerdrag', function () { _userMoved = true; });
        _map.getViewport().addEventListener('wheel', function () { _userMoved = true; }, { passive: true });
        _map.on('change:size', function () { if (!_userMoved) { _fitted = false; _fitOnce(); } });
        // 범례의 「평수구역 · 연안바다」는 그 선이 보이는 거리에서만
        var lgsub = function () { var near = _view.getResolution() < SUB_NEAR; if (near !== _lgNear) _lgDraw(); };
        _view.on('change:resolution', lgsub); _lgDraw();
        _map.on('singleclick', function (e) {
            var sub = _subAt(e.pixel);
            if (sub) { _select(sub.parent, false, sub.full); return; }          // 구역을 누르면 속한 해역을 고르고 그 구역을 강조한다
            var f = _map.forEachFeatureAtPixel(e.pixel, function (x) { return x; }, { layerFilter: function (l) { return l === _fillL; } });
            var n = f ? _mainName(f) : '';
            _select(M.byName[n] ? n : '', false);
        });
        _load();
    }
    function _load() {
        if (_loading) return;
        _loading = true;
        window.OceanWarnZone.loadFeatures().then(function (r) {
            _loading = false;
            _mainSrc.addFeatures(r.main); _subSrc.addFeatures(r.sub || []);
            _fitOnce();
        }).catch(function (e) { _loading = false; console.warn('[pc-warn] 특보구역을 받지 못했습니다', e && e.message); });
    }
    function _fitOnce() {
        if (_fitted || !_map || !_mainSrc.getFeatures().length) return;
        var sz = _map.getSize(); if (!sz || !(sz[0] > 0)) return;
        _view.fit(_mainSrc.getExtent(), { padding: [30, 30, 50, 30] });
        _fitted = true;
    }
    function _focusMap(name) {
        if (!_map) return;
        var f = _mainSrc.getFeatures().filter(function (x) { return _mainName(x) === name; })[0];
        if (!f) return;
        var ext = f.getGeometry().getExtent(), vext = _view.calculateExtent(_map.getSize());
        var inView = ol.extent.containsExtent(vext, ext);
        var res = _view.getResolutionForExtent(ext, _map.getSize());
        if (inView && _view.getResolution() < res * 4) return;      // 이미 잘 보이면 지도를 흔들지 않는다
        _userMoved = true;
        _view.fit(ext, { padding: [80, 80, 80, 80], maxZoom: 8, duration: 300 });
    }

    // ── 켜고 끄기 ─────────────────────────────────────────────────────────

    function _shouldShow() {
        var b = document.body;
        if (!b.classList.contains('pc-mode') || b.getAttribute('data-active-tab') !== 'weather-group') return false;
        var sec = document.getElementById('weather-alert-section');
        return !!(sec && sec.classList.contains('active'));
    }
    function _sync() {
        var want = _shouldShow();
        if (want && !_built) _build();
        if (want === _visible) { if (want) _ensureMap(); return; }
        _visible = want;
        document.body.classList.toggle('pcx-warn-on', want);
        if (window.PcWarnOverlay) window.PcWarnOverlay.shown(want);          // 안 보이면 겹쳐 보기 애니메이션을 멈춘다
        if (want) { _render(); setTimeout(_ensureMap, 0); }
    }

    var _t = 0, _rt = 0;
    function _schedule() { clearTimeout(_t); _t = setTimeout(_sync, 40); }
    function _scheduleRender() { clearTimeout(_rt); _rt = setTimeout(function () { if (_built) _render(); }, 200); }
    document.addEventListener('DOMContentLoaded', function () {
        new MutationObserver(_schedule).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-active-tab'] });
        var sec = document.getElementById('weather-alert-section');
        if (sec) new MutationObserver(_schedule).observe(sec, { attributes: true, attributeFilter: ['class'] });
        var ac = document.getElementById('alert-content');
        if (ac) new MutationObserver(_scheduleRender).observe(ac, { childList: true });          // 앱이 특보를 새로 그릴 때(renderApp)
        ['ultra-short-forecast-body', 'short-term-forecast-body', 'regional-forecast-body'].forEach(function (id) {          // 셋째 = 앱이 지방청 단기 전망을 새로 받았을 때(AI 요약)
            var el = document.getElementById(id);
            if (el) new MutationObserver(function () { if (_built && !S.sel) _renderInsp(); }).observe(el, { childList: true, subtree: true });
        });
        if (window.ZoneAvg && typeof window.ZoneAvg.onReady === 'function') window.ZoneAvg.onReady(function () { if (_built) _renderInsp(); });
    });
    window.addEventListener('seagnal:alerts-changed', _scheduleRender);
    setInterval(function () { if (_visible) _render(); }, 5 * 60 * 1000);   // 지금 선·기간 막대를 5분마다 다시

    window.addEventListener('resize', function () { if (_visible) _scheduleRender(); });   // 창 폭에 따라 칸 폭을 다시

    /** 다른 화면에서 해역을 골라 들어올 때 — 화면이 아직 없으면 만들고, 거르기에 가려 있으면 거르기를 푼다 */
    function _selectFromOutside(n) {
        if (!_built) _sync();
        if (!_built) return;
        var z = M.byName[n];
        if (z && !_matches(z)) {
            S.region = ''; S.filter = ''; S.onlyActive = false;
            var c = _root.querySelector('#pcx-warn-only'); if (c) c.checked = false;
            _render();
        }
        _select(n, false);
    }

    // ── 다른 화면이 읽어 쓰는 창구(읽기 전용 — 이 화면의 상태를 읽지도 바꾸지도 않는다. 특보 기록 81) ──
    //    해양지도 지점 창의 특보 말풍선(pc_map.js)이 이 화면의 해역 상세와 글자까지 같게 하려는 것이다. 여기 글을 고치면 그쪽도 같이 바뀐다.
    /** 특보 한 건의 「발표 · 발효(발효 예상) · 해제 예상」 줄 — 해역 상세 카드와 같은 글. noLift 가 참이면 「해제 예상」을 뺀다. @returns {string} `<dl class="pcx-dl2">…</dl>`(특보가 없으면 '') */
    function _pubDl(a, noLift) { return a ? _dl(a, !!noLift) : ''; }
    /**
     * 곧 다른 정식 특보(경보 · 주의보)로 바뀌는 해역인가 — 그렇다면 지금 특보의 「해제 예상」은 적지 않는다(기록 66).
     * @param st 그 해역의 특보 배열(appState.alerts 에서 그 해역 것 — 발효 중 · 발효 전을 여기서 가른다) 또는
     *           { cur | current: 지금 발효 중인 특보(배열이나 한 건), ups | upcoming: 발효 전인 특보 배열 }(window.zoneTrend · zoneEscalations 에 주는 것과 같은 꼴)
     * @returns {number} Infinity = 그런 것이 없다(해제 예상을 적는다) · 그 밖 = 바뀐다(바뀌는 시각 ms, 시각을 못 읽으면 -Infinity)
     */
    function _pubUpFormalAt(st) {
        var cur, ups;
        if (Array.isArray(st)) {
            var al = st.filter(function (a) { return a && !_skip(a); });
            cur = al.filter(function (a) { return !a.isPreliminary; }); ups = al.filter(function (a) { return a.isPreliminary; });
        } else {
            st = st || {};
            cur = st.cur != null ? st.cur : st.current; ups = st.ups != null ? st.ups : st.upcoming;
            cur = Array.isArray(cur) ? cur : (cur ? [cur] : []); ups = Array.isArray(ups) ? ups : [];
        }
        return _upFormalAt({ cur: cur, ups: ups });
    }
    /** 격상 가능성 안내(window.zoneEscalations 가 준 한 건)가 적힌 원문을 앱의 원문 창으로 연다 — 사용자가 [통보문]을 눌렀을 때만 부른다.
     *  @returns {boolean} 열었으면 true · 원문 주소가 없으면 아무것도 하지 않고 false(이 화면은 그때 window.showZoneBulletins(해역 이름)으로 목록을 연다) */
    function _pubEscDocOpen(it) { return it ? _escDocOpen(it) : false; }

    window.PcWarn = { sync: _sync, render: _render, select: _selectFromOutside, liftOf: _liftOf, when: _when, isOn: function () { return _visible; },
        dl: _pubDl, upFormalAt: _pubUpFormalAt, escDocOpen: _pubEscDocOpen,
        _debug: function () { return { zoom: _view && _view.getZoom(), n: _mainSrc && _mainSrc.getFeatures().length, size: _map && _map.getSize(), userMoved: _userMoved, fitted: _fitted,
            // 확인용 — 화면 안에 있는 연안바다/평수구역의 이름 · 종류 · 화면 좌표(안쪽 한 점)
            subs: function () { var vext = _view.calculateExtent(_map.getSize()); return _subSrc.getFeatures().filter(function (f) { return ol.extent.intersects(vext, f.getGeometry().getExtent()); }).map(function (f) {
                var g = f.getGeometry(), p = g.getInteriorPoint ? g.getInteriorPoint().getCoordinates() : g.getInteriorPoints ? g.getInteriorPoints().getFirstCoordinate() : ol.extent.getCenter(g.getExtent());
                var i = _subInfo(_subName(f)); return { full: i.full, parent: i.parent, label: i.label, kind: i.kind, alerts: _subAlerts(i.full).length, px: _map.getPixelFromCoordinate(p) }; }); } }; } };
})();
