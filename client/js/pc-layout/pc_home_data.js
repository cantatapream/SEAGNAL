/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_home_data.js
 * 역할  : PC 화면 「내 바다」(pc_home.js)가 쓰는 자료만 모아 읽는 곳 — 화면은 건드리지 않는다.
 *         ① 관심 지점 카드의 기상 6칸(날씨 · 수온 · 유속 · 시정 · 기압)  ② 물때(조석 지점 / 해점)  ③ 일출 · 일몰
 *         ④ 부이 관측(해역의 부이 목록 / 지점에서 20km 안의 부이)        ⑤ 해역의 칸별 시정(소해구)
 * ----------------------------------------------------------------------------
 * [지키는 것] 읽기 요청(GET)만 보낸다 · 아무것도 저장하지 않는다 · 앱의 단추를 대신 누르지 않는다.
 *   해점의 물때만은 앱이 스스로도 부르는 「미리 받기」(OceanSheet.prefetchFavoriteTides — 화면 없이 즐겨찾기 해점의 조석을 받아
 *   기기에 보관)를 한 번 더 불러 줄 뿐이고, 보관은 그 함수가 한다. 이 파일은 보관된 값(tideCache:v1)을 읽기만 한다.
 * [자료가 오는 곳 — 해양지도 지점 창(바텀시트)이 보여 주는 값과 같은 주소 · 같은 규칙]
 *   수온 · 유속 GET /api/ocean/khoa-stream-nearest   시정 GET /api/vsby-smallzone/point   기압 GET /api/ocean/pressure
 *   날씨 · 강수 · 기온 window._shrtForecastSamplePointAt (ocean-map/layers/shrt_forecast_layer.js)
 *   물때(조석 지점) window.TidePoints.monthRows   물때(해점) localStorage 'tideCache:v1' (ocean-map/bottom-sheet/ocean_bottom_sheet3.js 가 보관)
 *   부이 window.appState.buoyData · BUOY_MAPPING(js/shared/utils/mappings.js) · BUOY_LOCATIONS(buoyLocations.js)
 *   칸별 시정 GET /api/vsby-smallzone?zone= · 계산 · 해역↔칸 표(/assets/zone_grid_map.json · /marine_zone_area.json)는 앱의 것(window.OceanWarnVsby.calc — ocean-map/warnings/ocean_warn_vsby.js. 기록 83 내-19)
 * [연계] js/pc-layout/pc_home.js 가 window.PcHomeData 로 부른다
 * [로드 순서] js/pc-layout/pc_home.js 앞
 * [설계 근거] PC화면_시안_설계기록.md 3-3 · 3-4 (기록 16 · 19 · 21 · 28 · 32 · 33)
 * ============================================================================
 */
(function () {
    'use strict';

    var TTL = 30 * 60 * 1000;            // 예보값(6칸)을 다시 묻지 않는 시간 — PcMap.series 와 같다
    var TTL_FAIL = 2 * 60 * 1000;        // 하나도 못 받았으면 2분 뒤에 다시
    var NEAR_KM = 20;                    // 관심 지점 카드에 「가까운 부이」로 넣는 거리(기록 21)
    var DIRS = ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'];

    function _num(v) { return v == null || v === '' || !isFinite(+v) ? null : +v; }
    function _pad(n) { return (n < 10 ? '0' : '') + n; }
    function _json(url) { return fetch(url).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }
    function km(lat1, lon1, lat2, lon2) {
        var r = Math.PI / 180, x = (lon2 - lon1) * r * Math.cos((lat1 + lat2) / 2 * r), y = (lat2 - lat1) * r;
        return Math.sqrt(x * x + y * y) * 6371;
    }
    /** 도 → 16방위 한글. 예: dir16(46) → '북동'. 앱의 지점 창과 같은 함수(OceanSheet.windDirToText)를 쓰고, 없으면 같은 표로 */
    function dir16(deg) {
        var d = _num(deg); if (d == null) return '';
        var OS = window.OceanSheet;
        if (OS && typeof OS.windDirToText === 'function') { var t = OS.windDirToText(d); if (t && t !== '--') return t; }
        return DIRS[Math.round((((d % 360) + 360) % 360) / 22.5) % 16];
    }

    // ── ① 기상 6칸 가운데 수온 · 유속 · 시정 · 기압 · 날씨 ─────────────────────────────

    /** 시정 계산은 앱의 것을 빌려 쓴다(기록 83 내-19 — 사용자 2026-12-11 「나」). 앱의 시정 파일(ocean-map/warnings/ocean_warn_vsby.js)이 내어 주는
     *  window.OceanWarnVsby.calc — 지금과 가장 가까운 시각 고르기(1시간 넘게 떨어지면 「정보 없음」) · 20km 상한 · 색 · 글 · 칸 나누기.
     *  전에는 같은 규칙을 이 파일에 한 벌 더 적어 두었다. 이제 규칙이 바뀌면 앱 한 곳만 고치면 된다. 그 파일이 없으면 시정은 「정보 없음」 */
    function _V() { var v = window.OceanWarnVsby; return v && v.calc ? v.calc : null; }
    /** 시각별 시정 [{t, v}] → 지금의 시정 km(20 상한). 예: _visAt([{t:'2026.12.11 22:00', v:31.2}, …]) → 20 / 1시간 안의 값이 없으면 null */
    function _visAt(series) {
        var V = _V(); if (!V || !Array.isArray(series) || !series.length) return null;
        var pick = V.pickNearestTimeIndex({ p: series });
        if (!pick || pick.stale) return null;
        return V.clamp(_num(V.valueAt(series, pick.index, pick.t)));
    }
    /** 강수 글 — 지점 창과 같은 규칙(ocean_bottom_sheet_weather.js _buildRainText). 예: '비 1.5mm (60%)' · '강수확률 32%' */
    function _rainText(pty, pcp, pop) {
        var hasPty = !!(pty && pty.label), hasPcp = !!(pcp && pcp.value != null), hasPop = !!(pop && pop.value != null);
        var p = hasPty ? pty.label : '강수', mm = hasPcp ? (pcp.value === 0 ? '0' : String(Math.round(pcp.value * 10) / 10)) + 'mm' : '';
        if (hasPcp && hasPop) return p + ' ' + mm + ' (' + pop.value + '%)';
        if (hasPcp) return p + ' ' + mm;
        if (hasPop) return hasPty ? p + ' (' + pop.value + '%)' : '강수확률 ' + pop.value + '%';
        return hasPty ? p : '';
    }
    function _wxSample(lat, lon) {
        var f = window._shrtForecastSamplePointAt, g = window._shrtForecastNearestFctTm;
        if (typeof f !== 'function' || typeof g !== 'function') return Promise.resolve(null);
        if (lon < 123.27 || lon > 132.88 || lat < 31.58 || lat > 43.45) return Promise.resolve(null);   // 단기예보 그림의 범위 밖
        var job; try { job = Promise.resolve(f(lat, lon, g(new Date()))).catch(function () { return null; }); } catch (e) { return Promise.resolve(null); }
        return Promise.race([job, new Promise(function (ok) { setTimeout(function () { ok(null); }, 12000); })]);   // 그림을 못 받아 멈춰 있어도 다른 칸은 나오게
    }

    var _wx = {};
    function _wxKey(lat, lon) { return (+lat).toFixed(3) + ',' + (+lon).toFixed(3); }
    /**
     * 그 지점의 지금 날씨 · 수온 · 유속 · 시정 · 기압. 30분 동안 같은 지점은 다시 묻지 않는다.
     * 예: weather(35.05, 129.2) → Promise<{sky:'흐림', rain:'비 1.5mm (60%)', ta:14.5, sst:18.4, cs:0.73, cdir:'북북동', vis:20, hpa:1012}>
     * 못 받은 값은 null — 화면은 「–」로 그린다(지어내지 않는다).
     */
    function weather(lat, lon) {
        lat = +lat; lon = +lon;
        var key = _wxKey(lat, lon), c = _wx[key];
        if (c && Date.now() - c.at < (c.bad ? TTL_FAIL : TTL)) return c.p;
        var now = new Date(), ymd = '' + now.getFullYear() + _pad(now.getMonth() + 1) + _pad(now.getDate());
        var out = { sky: null, rain: null, ta: null, sst: null, cs: null, cdir: null, vis: null, hpa: null };
        var q = 'lat=' + lat + '&lon=' + lon;
        var p = Promise.all([
            _json('/api/ocean/khoa-stream-nearest?' + q + '&date=' + ymd + '&hour=' + _pad(now.getHours())).then(function (j) {
                if (!j || !j.success) return;
                out.sst = _num(j.wtem);
                if (_num(j.crsp) != null && _num(j.crdir) != null) { out.cs = +j.crsp / 100; out.cdir = dir16(j.crdir); }   // cm/s → m/s (지점 창과 같다)
            }),
            _json('/api/vsby-smallzone/point?lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lon)).then(function (j) {
                if (j && j.success === true && Array.isArray(j.series)) out.vis = _visAt(j.series);
            }),
            _json('/api/ocean/pressure?' + q + '&off=0').then(function (j) { if (j && j.success) out.hpa = _num(j.pressure); }),
            _wxSample(lat, lon).then(function (w) {
                if (!w) return;
                if (w.sky && w.sky.label) out.sky = w.sky.label;
                out.rain = _rainText(w.pty, w.pcp, w.pop) || null;
                if (w.tmp && w.tmp.value != null) out.ta = _num(w.tmp.value);
            })
        ]).then(function () {
            var e = _wx[key]; if (e) { e.data = out; e.bad = Object.keys(out).every(function (k) { return out[k] == null; }); }
            return out;
        });
        _wx[key] = { at: Date.now(), p: p, data: c ? c.data : null, bad: false };
        return p;
    }
    /** 이미 받아 둔 값(없으면 null) — 화면을 다시 그릴 때 기다리지 않고 쓴다 */
    function weatherCached(lat, lon) { var c = _wx[_wxKey(lat, lon)]; return c ? c.data : null; }
    /** 30분이 지나 다시 받아야 하는가 */
    function weatherStale(lat, lon) { var c = _wx[_wxKey(lat, lon)]; return !c || Date.now() - c.at >= (c.bad ? TTL_FAIL : TTL); }

    /** 일출 · 일몰(계산만 — 요청 없음. tide.js getAstronomyInfo). 예: sun(35.05, 129.2) → {sr:'07:19', ss:'17:12'} */
    function sun(lat, lon) {
        try {
            if (typeof getAstronomyInfo !== 'function') return null;
            var a = getAstronomyInfo(+lat, +lon, new Date());
            return a && a.sunrise && a.sunrise !== '--:--' ? { sr: a.sunrise, ss: a.sunset } : null;
        } catch (e) { return null; }
    }

    // ── ② 물때 ───────────────────────────────────────────────────────────

    function _mul(lat, lon) {
        try { var m = typeof computeMulddae === 'function' ? computeMulddae(null, null, null, null, new Date(), +lat, +lon) : null; return m ? m.label : ''; } catch (e) { return ''; }
    }
    function _hm(s) { var m = /(\d{1,2}):(\d{2})/.exec(String(s || '')); return m ? _pad(+m[1]) + ':' + m[2] : ''; }

    /** 즐겨찾기한 조석 지점 목록. 목록을 한 번에 주는 함수가 앱에 없어, 지점 목록을 받은 뒤 isFav 로 거른다. → Promise<[{id,name,lat,lon}]> */
    var _tpIndex = null;
    function tideFavs() {
        var T = window.TidePoints;
        if (!T || typeof T.loadIndex !== 'function') return Promise.resolve([]);
        return T.loadIndex().then(function (arr) { _tpIndex = arr || []; return tideFavsNow(); }).catch(function () { return []; });
    }
    /** 조석 지점 전체 목록(지도에서 골라 추가할 때 — 기록 35). 예: tideIndex() → Promise<[{id:1, name:'부산', lat:35.10, lon:129.04, …}, … 1,500여 곳]>. 못 받으면 빈 목록 */
    function tideIndex() {
        var T = window.TidePoints;
        if (!T || typeof T.loadIndex !== 'function') return Promise.resolve([]);
        return T.loadIndex().then(function (arr) { _tpIndex = arr || []; return _tpIndex; }).catch(function () { return []; });
    }
    /** 지점 목록을 받아 둔 뒤에는 기다리지 않고 지금의 즐겨찾기를 돌려준다(4초 확인용) */
    function tideFavsNow() {
        var T = window.TidePoints;
        if (!_tpIndex || !T || typeof T.isFav !== 'function') return [];
        return _tpIndex.filter(function (p) { return T.isFav(p.id); });
    }
    var _tt = {};
    /** 조석 지점의 오늘 물때. 예: tidePoint(pt) → Promise<{mul:'6물', hi:['04:05','16:36'], lo:['10:15','23:00']}> (자료가 없으면 null) */
    function tidePoint(pt) {
        var T = window.TidePoints;
        if (!T || typeof T.monthRows !== 'function') return Promise.resolve(null);
        var k = new Date(Date.now() + 9 * 3600000), di = k.getUTCFullYear() * 10000 + (k.getUTCMonth() + 1) * 100 + k.getUTCDate();   // 한국 날짜
        var key = pt.id + ':' + di;
        if (_tt[key]) return _tt[key];
        _tt[key] = T.monthRows(pt, Math.floor(di / 100)).then(function (rows) {
            var r = (rows || []).filter(function (x) { return x.date === di; })[0];
            if (!r) return null;
            return { mul: r.mul || _mul(pt.lat, pt.lon), hi: (r.high || []).map(_hm).filter(Boolean), lo: (r.low || []).map(_hm).filter(Boolean) };
        }).catch(function () { delete _tt[key]; return null; });
        return _tt[key];
    }

    /**
     * 해점의 오늘 물때 — 앱이 tidebed 방식으로 받아 기기에 보관해 둔 값(지점 창의 조석 칸과 같은 값). 없으면 null.
     * 예: locTide(35.05, 129.2) → {mul:'7물', hi:['08:02','19:53'], lo:['01:19','13:58'], idw:false}
     */
    function locTide(lat, lon) {
        var raw; try { raw = JSON.parse(localStorage.getItem('tideCache:v1') || '{}'); } catch (e) { raw = null; }
        if (!raw || typeof raw !== 'object') return null;
        var key = (Math.round(+lat * 100000) / 100000) + '_' + (Math.round(+lon * 100000) / 100000);   // 앱의 pointKey 와 같은 반올림
        var d = new Date(), dk = d.getFullYear() + '-' + _pad(d.getMonth() + 1) + '-' + _pad(d.getDate());
        var ent = raw[key] && raw[key].days && raw[key].days[dk], data = ent && ent.data;
        if (!data) return null;
        var hi = [], lo = [];
        for (var i = 1; i <= 4; i++) {
            if (data['highTide' + i] && data['highTide' + i].time) hi.push(_hm(data['highTide' + i].time));
            if (data['lowTide' + i] && data['lowTide' + i].time) lo.push(_hm(data['lowTide' + i].time));
        }
        if (!hi.length && !lo.length && Array.isArray(data.analysis)) data.analysis.forEach(function (p) { (p.type === 'high' ? hi : lo).push(_hm(p.time)); });
        hi = hi.filter(Boolean).sort(); lo = lo.filter(Boolean).sort();
        if (!hi.length && !lo.length) return null;
        return { mul: _mul(lat, lon), hi: hi, lo: lo, idw: !!ent.isIdw };
    }
    /**
     * 해점의 물때 받기 — 한 곳씩 차례로, 도착한 것부터 화면에(기록 43 — 사용자 2026-12-08:
     *   「다수의 임의해점을 동시에 추가한 경우 … 요청 순서대로 순차적으로 호출 및 전시가 진행될 수 있도록」).
     *  · 서버에 묻는 일은 앱의 「미리 받기」(OceanSheet.prefetchFavoriteTides — ocean_bottom_sheet3.js)가 한다.
     *    그 함수는 즐겨찾기 순서(= 추가한 순서)대로 **한 곳이 끝나야 다음 곳**을 묻는다(해점당 최대 60초). PC 화면은 서버에 직접 묻지 않는다.
     *  · 여기서는 ① 받아야 할 해점을 그 순서로 줄 세워 두고(_pfQ) ② 앱이 받는 동안 2초마다 보관함을 보아 **도착한 해점부터** 화면에 알리고
     *    ③ 받는 도중에 새로 추가된 해점은 그 차례가 끝난 뒤 한 번 더 돌려 받게 한다. 한 번에 한 차례만 돈다(_pfBusy).
     *  · 앱이 이미 다른 데서(앱을 켤 때) 돌리는 중이면 그 함수가 곧바로 끝난 것처럼 돌려준다 — 그때는 5초 뒤 다시 본다(여덟 번 = 40초까지).
     * @param {Array} pts - [{lat, lon}] 보관된 값이 없는 해점들
     * @param {function} done - 줄에서 빠진 해점이 생길 때마다(도착했거나 받지 못했거나) 불린다. 값이 생겼는지는 locTide · locTideState 로 본다
     */
    var _pfQ = [], _pfBusy = false, _pfTried = {}, _pfCb = null;
    var PF_SWEEP_MS = 2000, PF_RETRY_MS = 5000, PF_QUICK_MAX = 8;
    function _pfKey(p) { return (+p.lat).toFixed(5) + '_' + (+p.lon).toFixed(5); }
    function locTideTried(lat, lon) { return !!_pfTried[_pfKey({ lat: lat, lon: lon })]; }
    /**
     * 그 해점이 줄의 어디에 있는가. 예: locTideState(35.05, 129.2) → {st:'wait', n:2, of:3}
     * st: 'now' 지금 받는 중(줄의 맨 앞) · 'wait' 차례를 기다리는 중(n번째) · 'tried' 받지 못함 · '' 줄에 없음
     */
    function locTideState(lat, lon) {
        var k = _pfKey({ lat: lat, lon: lon });
        if (_pfTried[k]) return { st: 'tried' };
        for (var i = 0; i < _pfQ.length; i++) if (_pfQ[i].k === k) return { st: i === 0 ? 'now' : 'wait', n: i + 1, of: _pfQ.length };
        return { st: '' };
    }
    function _pfTell(list) { if (list.length && _pfCb) { try { _pfCb(list); } catch (e) { /* 화면 쪽 실패가 줄을 멈추면 안 된다 */ } } }
    /** 줄을 앱이 받는 순서(즐겨찾기 순서)로 맞춘다 — 「지금 받는 중」이 실제로 받는 해점을 가리키게 */
    function _pfSort() {
        var ord = {}; try { window.oceanFav.locationGetAll().forEach(function (it, i) { ord[_pfKey(it)] = i; }); } catch (e) { return; }
        _pfQ.sort(function (a, b) { return (ord[a.k] == null ? 99 : ord[a.k]) - (ord[b.k] == null ? 99 : ord[b.k]); });
    }
    /** 보관함에 도착한 해점을 줄에서 빼고 화면에 알린다 */
    function _pfSweep() {
        var got = [];
        _pfQ = _pfQ.filter(function (q) { if (locTide(q.lat, q.lon)) { got.push(q); return false; } return true; });
        _pfTell(got);
    }
    function _pfRun() {
        var OS = window.OceanSheet;
        if (!OS || typeof OS.prefetchFavoriteTides !== 'function') {                             // 앱의 받는 함수가 없다 — 받지 못한 것으로
            var all = _pfQ; _pfQ = []; all.forEach(function (q) { _pfTried[q.k] = 1; }); _pfTell(all); return;
        }
        _pfBusy = true; _pfSort();
        var inRun = _pfQ.slice(), t0 = Date.now(), timer = setInterval(_pfSweep, PF_SWEEP_MS);
        Promise.resolve().then(function () { return OS.prefetchFavoriteTides(); }).catch(function () { }).then(function () {
            clearInterval(timer); _pfSweep();
            var quick = Date.now() - t0 < 1500, failed = [];
            inRun.forEach(function (q) {
                if (_pfQ.indexOf(q) < 0) return;                                                // 도착했다
                if (quick && ++q.quick < PF_QUICK_MAX) return;                                  // 앱이 다른 데서 받는 중일 수 있다 — 한 번 더 본다
                _pfTried[q.k] = 1; failed.push(q);                                              // 차례가 다 돌았는데도 없다 — 받지 못함
            });
            _pfQ = _pfQ.filter(function (q) { return failed.indexOf(q) < 0; });
            _pfTell(failed);
            if (!_pfQ.length) { _pfBusy = false; return; }
            if (quick) setTimeout(function () { _pfBusy = false; if (_pfQ.length) _pfRun(); }, PF_RETRY_MS);
            else { _pfBusy = false; _pfRun(); }                                                 // 받는 도중에 새로 줄 선 해점 — 한 차례 더
        });
    }
    function locTideFetch(pts, done) {
        _pfCb = done;
        (pts || []).forEach(function (p) {
            var k = _pfKey(p);
            if (_pfTried[k] || _pfQ.some(function (q) { return q.k === k; })) return;
            _pfQ.push({ k: k, lat: +p.lat, lon: +p.lon, quick: 0 });
        });
        _pfSort();
        if (_pfQ.length && !_pfBusy) _pfRun();
    }
    /** 화면을 다시 열 때 — 못 받았던 해점을 한 번 더 시도할 수 있게 한다 */
    function locTideReset() { if (!_pfBusy) _pfTried = {}; }

    // ── ④ 부이 ───────────────────────────────────────────────────────────

    function _bd() { return (window.appState && window.appState.buoyData) || {}; }
    function _typeName(t) { try { return (typeof BUOY_TYPES !== 'undefined' && BUOY_TYPES[t] && BUOY_TYPES[t].name) || ''; } catch (e) { return ''; } }
    /** 관측 시각 "YYYYMMDDHHmm" → '14:00' (오늘이 아니면 '12/7 23:00') */
    function obsTime(tm) {
        var s = String(tm || ''); if (s.length < 12) return '';
        var n = new Date(), today = '' + n.getFullYear() + _pad(n.getMonth() + 1) + _pad(n.getDate());
        var hm = s.slice(8, 10) + ':' + s.slice(10, 12);
        return s.slice(0, 8) === today ? hm : (+s.slice(4, 6)) + '/' + (+s.slice(6, 8)) + ' ' + hm;
    }
    function _wave(d) { var v = _num(d && d.waveHeightSig); return v != null ? v : _num(d && d.waveHeight); }
    /**
     * 해역의 부이 목록 — 앱의 BUOY_MAPPING 순서 그대로(휴대폰 특보 카드와 같은 목록).
     * 예: zoneBuoys('강원북부앞바다') → [{id:'22515', name:'토성', label:'토성', type:'C', typeName:'파고부이', d:{…관측값} | null}, …]
     */
    function zoneBuoys(zone) {
        var list; try { list = (typeof BUOY_MAPPING !== 'undefined' && BUOY_MAPPING[zone]) || []; } catch (e) { list = []; }
        var data = _bd(), cnt = {};
        list.forEach(function (b) { cnt[b.name] = (cnt[b.name] || 0) + 1; });
        return list.map(function (b) {
            // 한 해역에 이름이 같은 부이가 둘이면(부산앞바다의 오륙도) 등표 쪽에 종류를 붙여 구별한다
            var label = b.name + (cnt[b.name] > 1 && b.type !== 'C' && b.type !== 'B' ? ' ' + _typeName(b.type) : '');
            return { id: String(b.id), name: b.name, label: label, type: b.type, typeName: _typeName(b.type), lat: +b.lat, lon: +b.lon, d: data[String(b.id)] || null };
        });
    }
    var _all = null;
    function _allBuoys() {
        if (_all) return _all;
        var out = {}, k;
        try { if (typeof BUOY_LOCATIONS !== 'undefined') for (k in BUOY_LOCATIONS) { var b = BUOY_LOCATIONS[k]; if (b && isFinite(+b.lat) && isFinite(+b.lon)) out[String(k)] = { id: String(k), name: b.name, type: b.type, lat: +b.lat, lon: +b.lon }; } } catch (e) { /* 목록 없이 */ }
        try { if (typeof BUOY_MAPPING !== 'undefined') for (k in BUOY_MAPPING) BUOY_MAPPING[k].forEach(function (b) { if (!out[String(b.id)]) out[String(b.id)] = { id: String(b.id), name: b.name, type: b.type, lat: +b.lat, lon: +b.lon }; }); } catch (e) { /* */ }
        _all = Object.keys(out).map(function (id) { return out[id]; });
        return _all;
    }
    /**
     * 관심 지점 카드의 부이 줄(기록 21): ① 20km 안의 부이는 해역에 상관없이 모두(가까운 순)
     *   ② 20km 안에 없으면 그 지점이 속한 특보 해역의 부이 가운데 가장 가까운 하나(far:true) ③ 그것도 없으면 빈 목록.
     *   파고도 풍속도 주지 않는 부이는 뺀다(기록 16).
     * 예: buoysNear(38.2, 128.6, '강원북부앞바다') → [{name:'토성', typeName:'', km:8.9, wh:2.6, ws:null, tm:'14:00', far:false}, …]
     */
    function buoysNear(lat, lon, zone) {
        var data = _bd();
        var pack = function (b, far) {
            var d = data[b.id]; if (!d) return null;
            var wh = _wave(d), ws = _num(d.windSpeed);
            if (wh == null && ws == null) return null;
            return { id: b.id, name: b.name, type: b.type, typeName: '', km: km(+lat, +lon, b.lat, b.lon), wh: wh, ws: ws, tm: obsTime(d.tm), far: !!far };
        };
        var near = _allBuoys().map(function (b) { return pack(b, false); }).filter(function (x) { return x && x.km <= NEAR_KM; }).sort(function (a, b) { return a.km - b.km; });
        if (!near.length && zone) {
            var inz = zoneBuoys(zone).map(function (b) { return pack(b, true); }).filter(Boolean).sort(function (a, b) { return a.km - b.km; });
            near = inz.slice(0, 1);
        }
        var cnt = {}; near.forEach(function (x) { cnt[x.name] = (cnt[x.name] || 0) + 1; });
        near.forEach(function (x) { if (cnt[x.name] > 1) x.typeName = _typeName(x.type); });   // 이름이 같은 부이가 함께 나올 때만 종류를 적는다
        return near;
    }

    // ── ⑤ 해역의 칸별 시정 ─────────────────────────────────────────────────

    var _zc = {};                        // 해역 코드 → { at, p } — 칸별 시정 응답(10분 동안 다시 묻지 않는다). 받는 일만 여기서 하고 계산은 앱의 것(_V)
    function fmtKm(v) { var V = _V(); return V ? V.fmtKm(v) : ''; }
    /**
     * 해역의 칸(소해구)별 시정 — 앱의 「시정 0.2~5km」 뱃지를 눌렀을 때 지도에 그려지는 것과 같은 자료 · 같은 규칙.
     * 예: visZone('강원북부앞바다', 38.2, 128.6) → Promise<{zone, hour:15, min:5, max:20, mine:10,
     *        cells:[{key:'55-4', box:[lonMin,latMin,lonMax,latMax], v:10, label:'10km', color:'#1fb6d6', fill:true, mine:true}, …]}>
     * 그 해역의 시정 자료가 없거나 1시간 안의 예측이 없으면 null.
     */
    function visZone(zone, lat, lon) {
        var V = _V(); if (!V) return Promise.resolve(null);
        return Promise.all([V.loadGridMap(), V.loadParentBoxes()]).then(function (r) {
            var grid = r[0] || {}, boxes = r[1] || {}, want = V.normName(zone), code = '';
            Object.keys(grid).forEach(function (c) { if (!code && grid[c] && V.normName(grid[c].name) === want) code = c; });
            if (!code) return null;
            var c = _zc[code];
            var job = c && Date.now() - c.at < 10 * 60 * 1000 ? c.p : (_zc[code] = { at: Date.now(), p: _json('/api/vsby-smallzone?zone=' + encodeURIComponent(code)) }).p;
            return job.then(function (j) {
                if (!j || !j.success || !j.cells) { delete _zc[code]; return null; }
                var cells = j.cells, pick = V.pickNearestTimeIndex(cells);
                if (!pick || pick.stale) return null;
                var small = (grid[code] && grid[code].smallZones) || Object.keys(cells), out = [], min = Infinity, max = -Infinity, mine = null;
                small.forEach(function (key) {
                    var k = V.splitCellKey(key), b = k && boxes[k.parent];
                    if (!b) return;
                    var v = V.clamp(_num(V.valueAt(cells[key], pick.index, pick.t)));
                    if (v == null) return;
                    var ring = V.subRing(b, k.sub), box = [ring[0][0], ring[0][1], ring[2][0], ring[2][1]];   // 칸의 네모 [서, 남, 동, 북] — 1 = 북서쪽 칸
                    var me = lat != null && lon != null && +lon >= box[0] && +lon <= box[2] && +lat >= box[1] && +lat <= box[3];
                    if (me) mine = v;
                    if (v < min) min = v; if (v > max) max = v;
                    out.push({ key: key, box: box, v: v, label: V.fmtKm(v), color: V.STOPS[V.bucketIndex(v)].color, fill: v <= V.FILL_MAX, mine: me });
                });
                if (!out.length) return null;
                return { zone: zone, code: code, hour: new Date(V.parseTm(pick.t)).getHours(), min: min, max: max, mine: mine, cells: out };
            });
        }).catch(function () { return null; });
    }

    window.PcHomeData = { km: km, dir16: dir16, weather: weather, weatherCached: weatherCached, weatherStale: weatherStale, sun: sun,
        tideFavs: tideFavs, tideFavsNow: tideFavsNow, tideIndex: tideIndex, tidePoint: tidePoint, locTide: locTide, locTideFetch: locTideFetch, locTideTried: locTideTried, locTideState: locTideState, locTideReset: locTideReset,
        zoneBuoys: zoneBuoys, buoysNear: buoysNear, obsTime: obsTime, wave: _wave, visZone: visZone, fmtKm: fmtKm };
})();
