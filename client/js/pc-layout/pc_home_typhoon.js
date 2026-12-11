/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_home_typhoon.js
 * 역할  : PC 화면 「내 바다」의 태풍 — 태풍이 있을 때만 둘째 줄 아래에 **태풍 띠**를 깔고, 오른쪽 지도에 **진로 · 반경**을 그린다.
 *         태풍이 없으면 아무것도 나오지 않는다(띠 · 진로 · 범례 모두 없음).
 *         ┌ 띠(한 태풍에 한 줄): 제○호 태풍 이름 · 강도 | 지금 위치 | 중심기압 · 최대풍속 | 이동 | 내 관심 지점이 강풍반경에 드는 때 … [진로 자세히]
 *         └ 지도: 예상 진로(붉은 점선) · 예상 위치(붉은 점 + 시각) · 강풍반경(노란 원) · 폭풍반경(붉은 원) · 70% 확률 반경(흰 점선 원) · 지나온 길(회색 선)
 * ----------------------------------------------------------------------------
 * [설계도] PC화면_시안_설계기록.md 3-6 (기록 8 · 23 · 48)
 * [자료 — 해양지도의 태풍 화면(js/typhoon/ocean_typhoon.js)과 같은 주소 · 같은 읽기]
 *   GET /api/typhoon → { year, hasActive, typhoons[]: { seq, name, nameEn, bulletins[] } }
 *   통보문 하나 = { code, kind('TYP'|'TD'), tmFc, name, nameEn, rem, current, forecast[] }
 *   current · forecast[] 의 한 칸 = { time('YYYYMMDDHHmm' 한국 시각), lat, lon, pressure, windMs, dir, speedKmh,
 *                                    radStrong(강풍반경 km), radStrongS · radStrongD(짧은 쪽 반경 · 그 방위), radStorm(폭풍반경), radProb(70% 확률 반경), grade(0~5) }
 *   없는 값은 그리지 않는다(지어내지 않는다).
 * [무엇을 태풍으로 보나] 가장 새 통보문이 태풍 단계(kind 가 'TD' 가 아님)이고, 그 통보문에 「종료」가 적혀 있지 않은 것.
 *   열대저압부 단계 · 종료된 태풍은 띠에 올리지 않는다(앱의 태풍 화면이 목록에서 TD 단계를 빼는 것과 같은 기준).
 * [강풍반경에 드는 때] 앱 태풍 화면의 「강풍반경 도달」(ocean_typhoon.js landArrivalInfo)과 같은 계산 —
 *   예상 위치와 강풍반경을 시각 사이에서 곧게 이어(10분 간격), 지점까지의 거리가 강풍반경보다 작아지는 첫 시각.
 *   반경은 긴 쪽 값 하나로 본다(지도의 원은 짧은 쪽이 들어간 달걀 모양이라, 원 밖인데 「든다」고 나올 수 있다 — 넉넉한 쪽으로 알린다).
 * [지난 태풍으로 미리 보기] 체험판에만 있던 것(주소 끝 #pctyphoon=… · PcHomeTy.demo)은 운영 저장소에 넣을 때 뺐다(사용자 2026-12-12, 기록 83 내-13).
 * [지키는 것] 읽기 요청(GET)만 보낸다 · 아무것도 저장하지 않는다 · 앱의 단추를 대신 누르지 않는다.
 *   [진로 자세히]는 해양지도로 가서 앱의 태풍 화면을 여는 함수(window.OceanTyphoon.show / 지난 자료 · 태풍이 둘 이상일 때는 demoFocus — 누른 그 태풍)를 부른다.
 * [연계] js/pc-layout/pc_home.js 가 window.PcHomeTy 로 부른다(띠 글 · 지도 층 · 범례). 모양은 pc_home.css 의 「태풍」 묶음.
 * [로드 순서] js/pc-layout/pc_home.js 앞
 * ============================================================================
 */
(function () {
    'use strict';

    var PULL_MS = 5 * 60 * 1000;         // 태풍 자료를 다시 묻는 간격 — 앱의 태풍 화면과 같은 5분
    var STEP_MS = 10 * 60000;            // 「드는 때」를 찾는 간격(앱과 같다)
    var PAST_MAX = 8;                    // 지난 자료로 볼 때 지나온 길에 쓰는 앞 통보문 수(6시간 간격이면 이틀치)
    var GRADE = { 0: '열대저압부', 1: '약', 2: '중', 3: '강', 4: '매우 강', 5: '초강력' };   // 앱의 태풍 화면과 같은 이름
    var DIRS = ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'];
    var DIR_DEG = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };
    // 지금 위치를 「○○ △△쪽 약 Nkm」로 적을 때의 기준 — 가장 가까운 곳 하나를 고른다
    var REFS = [['서귀포', 33.25, 126.56], ['부산', 35.10, 129.04], ['목포', 34.81, 126.38], ['여수', 34.74, 127.74], ['포항', 36.03, 129.37], ['강릉', 37.75, 128.90],
        ['울릉도', 37.48, 130.90], ['독도', 37.24, 131.87], ['인천', 37.46, 126.60], ['백령도', 37.97, 124.71], ['흑산도', 34.68, 125.43]];
    var C_TRACK = 'rgb(255,138,138)', C_STRONG = '#f6c453', C_STORM = '#e5484d';
    var FONT = '600 11px Inter, "Noto Sans KR", sans-serif', FONT_B = '700 12px Inter, "Noto Sans KR", sans-serif';

    var _list = [], _sig = '', _at = 0, _busy = false, _demo = null, _demoSeq = 0, _cb = null;
    var _src = null, _layer = null, _drawn = null, _styles = {};

    function _esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function _pad(n) { return (n < 10 ? '0' : '') + n; }
    function _num(v) { return v == null || v === '' || !isFinite(+v) ? null : +v; }
    function _json(url) { return fetch(url).then(function (r) { return r.ok ? r.json() : null; }); }

    // ── 시각 — 자료의 시각은 한국 시각의 벽시계다. 앱처럼 「한국 벽시계를 UTC 칸에 넣은 ms」로 다루고, 읽을 때도 getUTC* 로 읽는다 ──
    /** 예: _tms('202610250900') → 그 벽시계의 ms / 못 읽으면 NaN */
    function _tms(s) {
        var d = String(s || '').replace(/[^0-9]/g, '');
        return d.length < 12 ? NaN : Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10), +d.slice(10, 12));
    }
    function _nowKst() { return Date.now() + 9 * 3600000; }
    /** 그 태풍을 그릴 때의 「지금」 — 지난 자료로 볼 때는 그 통보문의 현재 위치 시각 */
    function _now(ty) { return ty.demo ? ty.cur._t : _nowKst(); }
    /** 예: 「26일 03시」 · 분이 있으면 「26일 03:30」 */
    function _dayHour(ms) { var d = new Date(ms), mi = d.getUTCMinutes(); return d.getUTCDate() + '일 ' + _pad(d.getUTCHours()) + (mi ? ':' + _pad(mi) : '시'); }
    function _monDayHour(ms) { var d = new Date(ms); return (d.getUTCMonth() + 1) + '월 ' + _dayHour(ms); }

    // ── 거리 · 방위 ──
    function _hav(la1, lo1, la2, lo2) {
        var r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2), b = Math.sin((lo2 - lo1) * r / 2);
        return 2 * 6371.0088 * Math.asin(Math.sqrt(a * a + Math.cos(la1 * r) * Math.cos(la2 * r) * b * b));
    }
    /** (la1, lo1) 에서 (la2, lo2) 를 바라보는 방위(도, 0 = 북) */
    function _bearing(la1, lo1, la2, lo2) {
        var r = Math.PI / 180, y = Math.sin((lo2 - lo1) * r) * Math.cos(la2 * r);
        var x = Math.cos(la1 * r) * Math.sin(la2 * r) - Math.sin(la1 * r) * Math.cos(la2 * r) * Math.cos((lo2 - lo1) * r);
        return (Math.atan2(y, x) / r + 360) % 360;
    }
    function _dest(lon, lat, deg, km) {
        var r = Math.PI / 180, d = km / 6371.0088, la1 = lat * r, lo1 = lon * r, br = deg * r;
        var la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(br));
        var lo2 = lo1 + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2));
        return [lo2 / r, la2 / r];
    }
    function _dirKo(code) { var deg = code == null ? null : DIR_DEG[String(code).trim().toUpperCase()]; return deg == null ? '' : DIRS[Math.round(deg / 22.5) % 16]; }
    /** 방위마다의 반경 — 짧은 쪽 방위에서 rShort, 그 반대쪽에서 rLong, 사이는 매끈하게(앱 ocean_typhoon.js radAt 과 같은 식) */
    function _radAt(rLong, rShort, edDeg, brng) {
        if (edDeg == null || rShort == null || !(rShort > 0) || rShort >= rLong) return rLong;
        var d = Math.abs(brng - edDeg) % 360; if (d > 180) d = 360 - d;
        return rShort + (rLong - rShort) * (1 - Math.cos(Math.PI * d / 180)) / 2;
    }
    function _ring(lon, lat, rLong, rShort, edCode) {
        var ed = edCode == null ? null : DIR_DEG[String(edCode).trim().toUpperCase()], out = [];
        for (var i = 0; i <= 72; i++) { var deg = i * 5; out.push(ol.proj.fromLonLat(_dest(lon, lat, deg, _radAt(rLong, _num(rShort), ed == null ? null : ed, deg)))); }
        return out;
    }

    // ── 자료 → 그릴 모양 ──
    function _frames(b) {
        var arr = [];
        if (b.current && b.current.lat != null) arr.push(b.current);
        (b.forecast || []).forEach(function (f) { if (f && f.lat != null) arr.push(f); });
        arr = arr.map(function (f) { var o = {}; for (var k in f) o[k] = f[k]; o.lat = +f.lat; o.lon = +f.lon; o._t = _tms(f.time); return o; })
            .filter(function (f) { return isFinite(f._t) && isFinite(f.lat) && isFinite(f.lon); });
        arr.sort(function (a, b2) { return a._t - b2._t; });
        return arr;
    }
    /** 통보문 하나(+ 그 앞의 통보문들) → 띠 · 지도가 쓰는 모양. 지금 위치가 없으면 null */
    function _model(year, seq, b, older, demo) {
        if (!b || !b.current || b.current.lat == null) return null;
        var fr = _frames(b); if (!fr.length || !fr[0].isCurrent && fr[0].time !== b.current.time) return null;
        var seen = {}, past = [];
        (older || []).forEach(function (o) {
            var c = o && o.current, t = c ? _tms(c.time) : NaN;
            if (!c || c.lat == null || !isFinite(t) || t >= fr[0]._t || seen[t]) return;
            seen[t] = 1; past.push({ _t: t, lat: +c.lat, lon: +c.lon });
        });
        past.sort(function (a, b2) { return a._t - b2._t; });
        return { year: +year, seq: String(seq), name: String(b.name || '').replace(/^제\s*\d+\s*호\s*/, '').trim(), nameEn: b.nameEn || '',
            code: b.code, tmFc: _tms(b.tmFc), frames: fr, cur: fr[0], past: past, demo: !!demo };
    }
    function _set(out) {
        var sig = out.map(function (t) { return t.code + (t.demo ? ':d' : '') + ':' + t.past.length; }).join('|');
        _list = out;
        if (sig === _sig) return false;
        _sig = sig; _drawn = null;
        if (_cb) try { _cb(); } catch (e) { /* 화면이 못 그려도 자료는 그대로 둔다 */ }
        return true;
    }

    /**
     * 지금의 태풍을 받는다(5분 안에 다시 부르면 아무 일도 하지 않는다). 못 받았으면 보던 것을 그대로 둔다.
     * @returns {Promise<boolean>} 목록이 바뀌었으면 true
     */
    function load(force) {
        if (_demo || _busy || (!force && _at && Date.now() - _at < PULL_MS)) return Promise.resolve(false);
        _busy = true; _at = Date.now();
        return _json('/api/typhoon').then(function (j) {
            _busy = false;
            if (!j || _demo) return false;
            var out = [];
            if (j.hasActive) (j.typhoons || []).forEach(function (t) {
                var bs = (t.bulletins || []).filter(function (b) { return b && b.tmFc; }).slice().sort(function (a, b) { return String(b.tmFc).localeCompare(String(a.tmFc)); });
                var b0 = bs[0];
                if (!b0 || b0.kind === 'TD' || (b0.rem && String(b0.rem).indexOf('종료') >= 0)) return;
                if (!b0.name && t.name) b0 = Object.assign({}, b0, { name: t.name, nameEn: b0.nameEn || t.nameEn });
                var m = _model(j.year, t.seq, b0, bs.slice(1), false);
                if (m) out.push(m);
            });
            return _set(out);
        }).catch(function () { _busy = false; return false; });
    }

    // ── 강풍반경에 드는 때(앱 ocean_typhoon.js landArrivalInfo 와 같은 계산) ──
    function _interp(fr, ms) {
        if (ms <= fr[0]._t) return { lat: fr[0].lat, lon: fr[0].lon, rad: +fr[0].radStrong || 0 };
        for (var i = 0; i < fr.length - 1; i++) {
            var a = fr[i], b = fr[i + 1];
            if (ms >= a._t && ms <= b._t) {
                var t = b._t - a._t ? (ms - a._t) / (b._t - a._t) : 0, ra = +a.radStrong || 0, rb = +b.radStrong || 0;
                return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t, rad: ra + (rb - ra) * t };
            }
        }
        var L = fr[fr.length - 1];
        return { lat: L.lat, lon: L.lon, rad: +L.radStrong || 0 };
    }
    /**
     * @returns {{status: 'inside'|'eta'|'none', etaMs?: number}} 이미 안 / etaMs 에 든다 / 예상 진로로는 들지 않는다
     * 예: arrival(ty, 33.25, 126.56) → { status: 'eta', etaMs: … }
     */
    function arrival(ty, lat, lon) {
        var fr = ty.frames, start = Math.max(_now(ty), fr[0]._t), end = fr[fr.length - 1]._t;
        if (end < start) return { status: 'none' };
        var s0 = _interp(fr, start);
        if (s0.rad > 0 && _hav(lat, lon, s0.lat, s0.lon) <= s0.rad) return { status: 'inside' };
        for (var ms = start; ms <= end; ms += STEP_MS) {
            var p = _interp(fr, ms);
            if (p.rad > 0 && _hav(lat, lon, p.lat, p.lon) <= p.rad) return { status: 'eta', etaMs: ms };
        }
        return { status: 'none' };
    }

    // ── 띠 ──
    /** 예: 「서귀포 남남서쪽 약 290km」 · 30km 안이면 「서귀포 부근」 */
    function _place(c) {
        var best = null, bd = Infinity;
        REFS.forEach(function (r) { var d = _hav(r[1], r[2], c.lat, c.lon); if (d < bd) { bd = d; best = r; } });
        if (!best) return '';
        if (bd < 30) return best[0] + ' 부근';
        var km = Math.round(bd / 10) * 10;
        return best[0] + ' ' + DIRS[Math.round(_bearing(best[1], best[2], c.lat, c.lon) / 22.5) % 16] + '쪽 약 ' + String(km).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + 'km';
    }
    function _reach(ty, points) {
        if (!points || !points.length) return { text: '내 관심 지점 없음', html: '내 관심 지점 없음', none: true };
        if (!ty.frames.some(function (f) { return +f.radStrong > 0; })) return { text: '발표 자료에 강풍반경이 없습니다', html: '강풍반경 없음', none: true };
        var items = [];
        points.forEach(function (p) {
            var a = arrival(ty, p.lat, p.lon);
            if (a.status === 'inside') items.push({ t: 0, name: p.name, when: '이미 반경 안' });
            else if (a.status === 'eta') items.push({ t: a.etaMs, name: p.name, when: _dayHour(Math.round(a.etaMs / 3600000) * 3600000) + '쯤' });
        });
        if (!items.length) return { text: '내 관심 지점은 강풍반경 밖', html: '내 관심 지점은 강풍반경 밖', none: true };
        items.sort(function (a, b) { return a.t - b.t; });
        return { text: '강풍반경에 드는 때 — ' + items.map(function (x) { return x.name + ' ' + x.when; }).join(' · '),
            html: '강풍반경에 드는 때 — ' + items.map(function (x) { return _esc(x.name) + ' <b>' + _esc(x.when) + '</b>'; }).join(' · '), none: false };
    }
    var REACH_NOTE = '예상 위치와 강풍반경(초속 15m 이상)을 시각 사이에서 곧게 이어, 지점까지의 거리가 강풍반경보다 작아지는 첫 시각입니다(앱 태풍 화면의 「강풍반경 도달」과 같은 계산). 진로가 바뀌면 달라집니다';
    /**
     * 태풍 띠의 글(태풍마다 한 줄). 태풍이 없으면 ''.
     * @param {Array<{name, lat, lon}>} points - 내 관심 지점
     */
    function bandHtml(points) {
        return _list.map(function (ty) {
            var c = ty.cur, g = _num(c.grade), gname = g != null && GRADE[g] ? GRADE[g] : '', rc = _reach(ty, points), dir = _dirKo(c.dir), h = '';
            h += '<div class="pch-tyrow' + (ty.demo ? ' is-demo' : '') + '" data-tyrow="' + _esc(ty.seq) + '">';
            h += '<i class="fa-solid fa-hurricane ic" aria-hidden="true"></i><b class="nm">제' + _esc(ty.seq) + '호 태풍 ' + _esc(ty.name) + '</b>';
            if (gname) h += '<span class="pch-tytag' + (g ? '' : ' td') + '">' + (g ? '강도 ' : '') + _esc(gname) + '</span>';
            if (ty.demo) h += '<span class="pch-tytag demo" title="지난 태풍의 통보문을 그때를 「지금」으로 놓고 그린 것입니다. 태풍 띠와 지도의 진로만 그때 자료이고, 나머지 화면은 오늘 자료입니다">지난 자료<span class="d"> · ' + _esc(_monDayHour(ty.tmFc)) + ' 발표</span></span>';
            else if (isFinite(ty.tmFc)) h += '<span class="iss">' + _esc(_dayHour(ty.tmFc)) + ' 발표</span>';
            h += '<span class="sep"></span><span class="loc" title="북위 ' + c.lat + '° · 동경 ' + c.lon + '° (' + _esc(_dayHour(c._t)) + ' 현재)">' + _esc(_place(c)) + '</span>';
            var pw = [];
            if (_num(c.pressure) != null) pw.push('중심기압 <b>' + _esc(c.pressure) + '</b>hPa');
            if (_num(c.windMs) != null) pw.push('최대풍속 <b>' + _esc(c.windMs) + '</b>m/s');
            if (pw.length) h += '<span class="sep"></span><span class="pw">' + pw.join(' · ') + '</span>';
            if (dir || _num(c.speedKmh) != null) h += '<span class="sep mv"></span><span class="mv">이동 ' + (dir ? '<b>' + _esc(dir) + '</b> ' : '') + (_num(c.speedKmh) != null ? _esc(c.speedKmh) + 'km/h' : '') + '</span>';
            h += '<span class="sep"></span><span class="reach' + (rc.none ? ' none' : '') + '" title="' + _esc(rc.text + '\n' + REACH_NOTE) + '"><i class="fa-solid fa-star" aria-hidden="true"></i>' + rc.html + '</span>';
            h += '<span class="grow"></span><button type="button" class="pcx-btn" data-tygo="' + _esc(ty.seq) + '" title="해양지도의 태풍 화면에서 진로 · 통보문을 자세히 봅니다">진로 자세히<i class="fa-solid fa-arrow-right"></i></button>';
            if (ty.demo) h += '<button type="button" class="pcx-btn" data-tyoff title="지난 자료 보기를 끝냅니다">닫기</button>';
            return h + '</div>';
        }).join('');
    }
    function legendHtml() {
        if (!_list.length) return '';
        var past = _list.some(function (t) { return t.past.length; });
        return '<span><i class="ln trk"></i>예상 진로</span><span><i class="rg st"></i>강풍반경 (15m/s 이상)</span><span><i class="rg sm"></i>폭풍반경 (25m/s 이상)</span>' +
            '<span><i class="rg pb"></i>70% 확률 반경</span>' + (past ? '<span><i class="ln past"></i>지나온 길</span>' : '');
    }

    // ── 지도 ──
    function _style(f) {
        var k = f.get('k'), lbl = f.get('lbl') || '', ck = k + '|' + lbl;
        if (_styles[ck]) return _styles[ck];
        var S = ol.style, halo = new S.Stroke({ color: 'rgba(6, 14, 34, .92)', width: 3 }), st;
        if (k === 'past') st = new S.Style({ stroke: new S.Stroke({ color: 'rgba(170, 180, 195, .85)', width: 2 }) });
        else if (k === 'pastpt') st = new S.Style({ image: new S.Circle({ radius: 2.6, fill: new S.Fill({ color: 'rgb(170, 180, 195)' }) }) });
        else if (k === 'track') st = new S.Style({ stroke: new S.Stroke({ color: C_TRACK, width: 2.2, lineDash: [7, 6] }) });
        else if (k === 'prob') st = new S.Style({ stroke: new S.Stroke({ color: 'rgba(255, 255, 255, .75)', width: 1.2, lineDash: [4, 4] }), fill: new S.Fill({ color: 'rgba(255, 255, 255, .03)' }) });
        else if (k === 'strong') st = new S.Style({ stroke: new S.Stroke({ color: C_STRONG, width: 1.6 }), fill: new S.Fill({ color: 'rgba(246, 196, 83, .10)' }) });
        else if (k === 'storm') st = new S.Style({ stroke: new S.Stroke({ color: C_STORM, width: 1.6 }), fill: new S.Fill({ color: 'rgba(229, 72, 77, .18)' }) });
        else if (k === 'fc') st = new S.Style({ image: new S.Circle({ radius: 4, fill: new S.Fill({ color: C_TRACK }), stroke: new S.Stroke({ color: 'rgba(6, 14, 34, .9)', width: 1.5 }) }),
            text: new S.Text({ text: lbl, offsetY: -13, font: FONT, fill: new S.Fill({ color: '#ffd9d9' }), stroke: halo }), zIndex: 3 });
        else st = new S.Style({ image: new S.Circle({ radius: 7, fill: new S.Fill({ color: C_STORM }), stroke: new S.Stroke({ color: '#ffffff', width: 2 }) }),
            text: new S.Text({ text: lbl, offsetY: 19, font: FONT_B, fill: new S.Fill({ color: '#ffffff' }), stroke: halo }), zIndex: 4 });
        _styles[ck] = st;
        return st;
    }
    function _feat(geom, k, props) { var f = new ol.Feature({ geometry: geom }); f.set('k', k); if (props) for (var p in props) f.set(p, props[p]); return f; }
    function _pt(lon, lat) { return new ol.geom.Point(ol.proj.fromLonLat([lon, lat])); }
    function _tipOf(ty, f, what) {
        var a = [];
        if (_num(f.pressure) != null) a.push('중심기압 ' + f.pressure + 'hPa');
        if (_num(f.windMs) != null) a.push('최대풍속 ' + f.windMs + 'm/s');
        if (+f.radStrong > 0) a.push('강풍반경 ' + f.radStrong + 'km');
        if (+f.radStorm > 0) a.push('폭풍반경 ' + f.radStorm + 'km');
        if (+f.radProb > 0) a.push('70% 확률 반경 ' + f.radProb + 'km');
        return _esc(ty.name + ' ' + _dayHour(f._t) + ' ' + what) + (a.length ? '<small>' + _esc(a.join(' · ')) + '</small>' : '');
    }
    /**
     * 그 지도에 태풍 층을 맞춘다 — 없으면 만들고, 자료가 바뀌었을 때만 다시 그린다.
     * @param {ol.Map} map @param {boolean} visible - 지도에서 다른 것을 고르는 중이면 false(잠깐 숨김)
     */
    function mapSync(map, visible) {
        if (!map || typeof ol === 'undefined') return;
        if (!_layer) { _src = new ol.source.Vector(); _layer = new ol.layer.Vector({ source: _src, style: _style, zIndex: 13 }); map.addLayer(_layer); }
        _layer.setVisible(!!visible && _list.length > 0);
        if (_drawn === _sig) return;
        _drawn = _sig; _src.clear();
        _list.forEach(function (ty) {
            var fr = ty.frames, c = ty.cur, line = function (arr) { return new ol.geom.LineString(arr.map(function (p) { return ol.proj.fromLonLat([p.lon, p.lat]); })); };
            if (ty.past.length) {
                _src.addFeature(_feat(line(ty.past.concat([c])), 'past'));
                ty.past.forEach(function (p) { _src.addFeature(_feat(_pt(p.lon, p.lat), 'pastpt', { tip: _esc(ty.name + ' ' + _dayHour(p._t) + ' 위치') + '<small>지나온 길</small>' })); });
            }
            fr.forEach(function (f, i) { if (i && +f.radProb > 0) _src.addFeature(_feat(new ol.geom.Polygon([_ring(f.lon, f.lat, +f.radProb)]), 'prob')); });
            if (+c.radStrong > 0) _src.addFeature(_feat(new ol.geom.Polygon([_ring(c.lon, c.lat, +c.radStrong, c.radStrongS, c.radStrongD)]), 'strong'));
            if (+c.radStorm > 0) _src.addFeature(_feat(new ol.geom.Polygon([_ring(c.lon, c.lat, +c.radStorm, c.radStormS, c.radStormD)]), 'storm'));
            if (fr.length > 1) _src.addFeature(_feat(line(fr), 'track'));
            fr.forEach(function (f, i) { if (i) _src.addFeature(_feat(_pt(f.lon, f.lat), 'fc', { lbl: _dayHour(f._t), tip: _tipOf(ty, f, '예상') })); });
            _src.addFeature(_feat(_pt(c.lon, c.lat), 'cur', { lbl: ty.name + ' · ' + _dayHour(c._t) + (_num(c.pressure) != null ? ' · ' + c.pressure + 'hPa' : ''), tip: _tipOf(ty, c, '현재') }));
        });
    }
    /** 지도의 그 자리에 태풍의 점(지금 · 예상 · 지나온 위치)이 있으면 말풍선 글, 없으면 '' */
    function tipAt(map, pixel) {
        if (!_layer || !_layer.getVisible()) return '';
        var hit = map.forEachFeatureAtPixel(pixel, function (f) { return f.get('tip') ? f : null; }, { layerFilter: function (l) { return l === _layer; }, hitTolerance: 5 });
        return hit ? hit.get('tip') : '';
    }

    /** [진로 자세히] — 해양지도로 가서 앱의 태풍 화면을 연다(사용자가 누른 것에 대한 응답으로만 부른다).
     *  태풍이 둘 이상이면 **누른 그 태풍**을 연다(기록 83 내-4 — 사용자 「나」). 앱의 태풍 화면에서 「이 태풍 · 이 통보문으로 열어 달라」는 길은
     *  demoFocus({year, seq, code}) 하나다(알림을 눌렀을 때 그 태풍을 여는 데 쓰는 함수 — 드롭다운에서 고른 것과 같은 길로 자료를 받는다). 앱 파일은 고치지 않았다.
     *  show() 는 늘 앱이 고르는 태풍(제주에 가장 가까운 것)을 열고, 그 뒤에 다른 태풍으로 바꿔 주는 길은 밖에 나와 있지 않다.
     *  demoFocus 로 열면 show() 와 한 가지가 다르다 — 태풍 화면을 끌 때 지도가 보던 자리에 남지 않고 우리나라 전체로 돌아간다(앱이 그렇게 만들어 둔 것).
     *  그래서 태풍이 하나뿐일 때는 전처럼 show() 를 쓴다(앱이 고르는 태풍 = 그 태풍) */
    function go(seq) {
        var ty = _list.filter(function (t) { return t.seq === String(seq); })[0] || _list[0];
        if (!ty || !window.PcShell) return;
        var pick = ty.demo || _list.length > 1;
        window.PcShell.go('map');
        setTimeout(function () {
            var T = window.OceanTyphoon; if (!T) return;
            if (pick && typeof T.demoFocus === 'function') T.demoFocus({ year: ty.year, seq: ty.seq, code: ty.code });
            else if (typeof T.show === 'function') T.show();
        }, 450);
    }
    /** 지도를 태풍까지 넓힐 때 넣을 점들 — 태풍마다 지금 위치와 예상 위치 [[경도, 위도], …]. 태풍이 없으면 빈 목록(기록 83 내-6) */
    function points() {
        var out = [];
        _list.forEach(function (ty) { ty.frames.forEach(function (f) { out.push([f.lon, f.lat]); }); });
        return out;
    }

    window.PcHomeTy = {
        /** 화면이 켜질 때 한 번 — 자료가 바뀌면 cb 를 부른다 */
        start: function (cb) { _cb = cb; load(); },
        load: load, list: function () { return _list.slice(); }, count: function () { return _list.length; },
        bandHtml: bandHtml, legendHtml: legendHtml, mapSync: mapSync, tipAt: tipAt, arrival: arrival, go: go, points: points
    };
})();
