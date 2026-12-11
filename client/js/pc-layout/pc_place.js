/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_place.js
 * 역할  : PC 화면 2차 — 「지점 ↔ 해역」을 이어 주는 공용 도우미. 화면은 그리지 않는다.
 *         ① 좌표가 어느 특보 해역 안(또는 가까이)에 있는지 — zoneAt(lat, lon)
 *         ② 그 해역의 지금 특보 요약 — zoneInfo(해역 이름)
 *         ③ 해역 안의 한 점(예보를 물어볼 자리) · 해역 범위 — zonePoint · zoneExtent
 *         ④ 좌표 근처의 낚시통제구역 — bansNear(lat, lon, km)
 * ----------------------------------------------------------------------------
 * [자료] 해역 경계: window.OceanWarnZone.loadFeatures()(GET /api/warn-zones) — 한 번만 받는다
 *        낚시통제구역: GET /fishing_ban_zones.json (안전 → 출입통제·낚시금지 지도가 읽는 것과 같은 파일) — 한 번만 받는다
 *        특보: window.appState.alerts (앱이 이미 받아 둔 것)
 * [지키는 것] 저장하지 않는다 · 버튼을 누르지 않는다 · 읽기만 한다.
 *         ⑤ 좌표 근처의 생활지수 지점 — spotsNear(lat, lon, km, n)
 *         ⑥ 바로 가기 — go('zone'|'spot'|'point'|'screen', …) · 주소 끝 #pc=… 읽기(openFromHash)
 * [쓰는 곳] js/pc-layout/pc_life.js(지점마다 해역·특보·낚시금지 배지, 권역 거르기) · pc_warn.js(해역 상세의 3일 그래프 자리) ·
 *           pc_home.js(내 바다) · pc_map.js(지점 창의 「이 지점의 바다」) · pc_search.js(통합 검색) · pc_shell.js(처음 열 때 주소 읽기)
 * [로드 순서] js/pc-layout/pc_shell.js 다음, pc_warn.js 앞
 * ============================================================================
 */
(function () {
    'use strict';

    var NEAR_KM = 40;                    // 해역 경계 밖(뭍·섬)에 있는 지점은 이 거리 안의 가장 가까운 해역으로 본다
    var _main = null, _sub = null, _p = null, _zc = {}, _byName = null;      // _sub — 해역 안의 작은 구역(연안바다 · 평수구역) 도형
    var _bans = null, _bp = null, _bc = {};

    function ready() {
        if (_main) return Promise.resolve(true);
        if (_p) return _p;
        if (typeof ol === 'undefined' || !window.OceanWarnZone || typeof window.OceanWarnZone.loadFeatures !== 'function') return Promise.resolve(false);
        _p = window.OceanWarnZone.loadFeatures().then(function (r) { _main = (r && r.main) || []; _sub = (r && r.sub) || []; _p = null; return true; })
            .catch(function () { _p = null; return false; });
        return _p;
    }
    function _name(f) { try { return window.OceanWarnZone.getMainZoneName(f) || ''; } catch (e) { return ''; } }
    function _feature(name) {
        if (!_main) return null;
        if (!_byName) { _byName = {}; _main.forEach(function (f) { var n = _name(f); if (n && !_byName[n]) _byName[n] = f; }); }
        return _byName[name] || null;
    }

    /** 좌표 → 특보 해역 이름. 해역 안이면 그 해역, 아니면 NEAR_KM 안의 가장 가까운 해역, 그것도 없으면 '' */
    function zoneAt(lat, lon) {
        if (!_main || lat == null || lon == null || !isFinite(lat) || !isFinite(lon)) return '';
        var key = (+lat).toFixed(4) + ',' + (+lon).toFixed(4);
        if (key in _zc) return _zc[key];
        var c = ol.proj.fromLonLat([+lon, +lat]), hit = '', i, g;
        for (i = 0; i < _main.length && !hit; i++) { g = _main[i].getGeometry(); if (g && g.intersectsCoordinate(c)) hit = _name(_main[i]); }
        if (!hit) {
            var lim = NEAR_KM * 1000 / Math.cos(lat * Math.PI / 180), best = Infinity;   // 지도 좌표(3857)는 위도만큼 늘어나 있다
            for (i = 0; i < _main.length; i++) {
                g = _main[i].getGeometry(); if (!g) continue;
                var p = g.getClosestPoint(c), d = Math.sqrt((p[0] - c[0]) * (p[0] - c[0]) + (p[1] - c[1]) * (p[1] - c[1]));
                if (d < best && d <= lim) { best = d; hit = _name(_main[i]); }
            }
        }
        _zc[key] = hit;
        return hit;
    }

    function _rank(a) { return a.isPreliminary ? 1 : a.level === '경보' ? 3 : 2; }
    /** 해역 이름 → { region(동해·서해·남해·제주), sub, top(0 없음·1 예비·2 주의보·3 경보), title, lift(해제 예상 짧게), alerts } */
    function zoneInfo(name) {
        var alerts = ((window.appState && window.appState.alerts) || []).filter(function (a) { return !a.isCoastal && a.zoneName === name; });
        alerts.sort(function (a, b) { return _rank(b) - _rank(a); });
        var top = alerts.length ? _rank(alerts[0]) : 0;
        var sub = (typeof getSubRegion === 'function' && getSubRegion(name)) || '';
        var region = sub && typeof getMainRegion === 'function' ? getMainRegion(sub) : '';
        if (region === '기타') region = '';
        var lift = window.PcWarn && typeof window.PcWarn.liftOf === 'function' ? window.PcWarn.liftOf(alerts) : null;
        return { name: name, region: region, sub: sub, top: top, alerts: alerts,
            title: alerts.map(function (a) { return a.isPreliminary ? a.warnType + ' 예비특보' : a.warnType + a.level; }).join(' · '),
            lift: lift ? lift.short : '', liftKind: lift ? lift.kind : '' };
    }

    /** 해역 안에 확실히 들어 있는 한 점 [lon, lat] — 여러 조각이면 가장 넓은 조각에서 고른다 */
    function zonePoint(name) {
        var f = _feature(name), g = f && f.getGeometry();
        if (!g) return null;
        try {
            var poly = g;
            if (g.getType() === 'MultiPolygon') {
                var ps = g.getPolygons(), a = -1;
                ps.forEach(function (x) { var ar = x.getArea(); if (ar > a) { a = ar; poly = x; } });
            }
            var c = poly.getInteriorPoint().getCoordinates();
            var ll = ol.proj.toLonLat([c[0], c[1]]);
            return [+ll[0].toFixed(3), +ll[1].toFixed(3)];
        } catch (e) { return null; }
    }
    function zoneExtent(name) { var f = _feature(name), g = f && f.getGeometry(); return g ? g.getExtent().slice() : null; }

    // ── 낚시통제구역 ───────────────────────────────────────────────────────

    function _ring(geom) {
        if (!geom || !geom.coordinates) return [];
        var out = [];
        if (geom.type === 'Polygon') out = geom.coordinates[0] || [];
        else if (geom.type === 'MultiPolygon') geom.coordinates.forEach(function (p) { out = out.concat(p[0] || []); });
        return out;
    }
    function _km(lat1, lon1, lat2, lon2) {
        var r = Math.PI / 180, x = (lon2 - lon1) * r * Math.cos((lat1 + lat2) / 2 * r), y = (lat2 - lat1) * r;
        return Math.sqrt(x * x + y * y) * 6371;
    }
    function loadBans() {
        if (_bans) return Promise.resolve(true);
        if (_bp) return _bp;
        _bp = fetch('/fishing_ban_zones.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (d) {
            _bp = null;
            if (!d || !d.features) return false;
            _bans = d.features.map(function (f) {
                var ring = _ring(f.geometry); if (!ring.length) return null;
                var sx = 0, sy = 0; ring.forEach(function (c) { sx += c[0]; sy += c[1]; });
                var lon = sx / ring.length, lat = sy / ring.length, rad = 0;
                ring.forEach(function (c) { var k = _km(lat, lon, c[1], c[0]); if (k > rad) rad = k; });
                var p = f.properties || {};
                return { name: p.name || '낚시통제구역', addr: p.address || '', time: p.control_time || '', lat: lat, lon: lon, rad: rad };
            }).filter(Boolean);
            return true;
        });
        return _bp;
    }
    /** 좌표에서 km 안에 (구역 가장자리 기준) 걸치는 낚시통제구역 — 가까운 순 */
    function bansNear(lat, lon, km) {
        if (!_bans || lat == null || lon == null) return [];
        var key = (+lat).toFixed(4) + ',' + (+lon).toFixed(4) + ',' + km;
        if (_bc[key]) return _bc[key];
        var out = [];
        _bans.forEach(function (b) { var d = _km(lat, lon, b.lat, b.lon) - b.rad; if (d <= km) out.push({ name: b.name, addr: b.addr, time: b.time, km: Math.max(0, d) }); });
        out.sort(function (a, b) { return a.km - b.km; });
        _bc[key] = out;
        return out;
    }

    // ── 생활지수 지점(낚시 · 서핑 · 스쿠버 · 갯벌 · 바다갈라짐 · 해수욕) — 좌표에서 가까운 곳 ───────────────

    var _spots = null, _sp = null;
    function loadSpots() {
        if (_spots) return Promise.resolve(true);
        if (_sp) return _sp;
        if (!window.PcLife || typeof window.PcLife.spots !== 'function') return Promise.resolve(false);
        _sp = window.PcLife.spots().then(function (list) { _spots = list || []; _sp = null; return true; }).catch(function () { _sp = null; return false; });
        return _sp;
    }
    /** 좌표에서 km 안의 생활지수 지점 — 가까운 순, 활동마다 가장 가까운 한 곳씩 최대 n 곳. [{act, sub, name, label, km}] */
    function spotsNear(lat, lon, km, n) {
        if (!_spots || lat == null || lon == null) return [];
        var seen = {}, out = [];
        _spots.map(function (s) { return { s: s, km: _km(lat, lon, s.lat, s.lon) }; }).filter(function (x) { return x.km <= km; })
            .sort(function (a, b) { return a.km - b.km; }).forEach(function (x) {
                if (seen[x.s.act] || out.length >= (n || 4)) return;
                seen[x.s.act] = 1;
                out.push({ act: x.s.act, sub: x.s.sub || '', name: x.s.name, label: x.s.label, km: x.km });
            });
        return out;
    }

    // ── 바로 가기 — 화면 · 해역 · 지점 · 좌표를 한 가지 방법으로 연다(통합 검색 · 내 바다 · 연결 단추 · 주소가 같이 쓴다) ──

    /**
     * 예: go('zone', '경북남부앞바다') → 특보 화면에서 그 해역 / go('spot', 'fish', '거제도', '갯바위') → 생활지수의 그 지점
     *     go('point', 34.6, 128.9) → 해양지도에서 그 좌표의 지점 창 / go('screen', 'life') → 그 화면
     * 사용자가 누른 것에 대한 응답으로만 부른다(지점 창 열기는 지도를 누른 것과 같은 앱 함수 window.showOceanBottomSheet).
     */
    function go(kind, a, b, c) {
        var S = window.PcShell; if (!S) return;
        if (kind === 'screen') { S.go(a); return; }
        if (kind === 'zone') { S.go('warn'); setTimeout(function () { if (window.PcWarn) window.PcWarn.select(a); }, 250); return; }
        if (kind === 'spot') { if (window.PcLife) { S.hideOverlays('life'); window.PcLife.goTo(a, b, c || ''); } return; }
        if (kind === 'point') {
            var lat = +a, lon = +b; if (!isFinite(lat) || !isFinite(lon)) return;
            S.go('map');
            setTimeout(function () {
                var m = typeof window.getOceanMap === 'function' ? window.getOceanMap() : null;
                if (m) { m.updateSize(); m.getView().animate({ center: ol.proj.fromLonLat([lon, lat]), zoom: Math.max(m.getView().getZoom() || 0, 9), duration: 300 }); }
                if (typeof window.showOceanBottomSheet === 'function') window.showOceanBottomSheet(lat, lon);
            }, 450);
        }
    }
    /**
     * 주소 끝의 #pc=… 를 읽어 바로 연다(읽기만 — 주소를 바꾸거나 기록에 남기지 않는다).
     * 예: index.html#pc=warn:경북남부앞바다 · #pc=fish:거제도 · #pc=point:34.6,128.9 · #pc=life
     * @returns {boolean} 열었으면 true
     */
    function openFromHash() {
        var m = /[#&]pc=([^&]+)/.exec(String(window.location.hash || ''));
        if (!m) return false;
        var v = ''; try { v = decodeURIComponent(m[1]); } catch (e) { return false; }
        var i = v.indexOf(':'), head = i < 0 ? v : v.slice(0, i), rest = i < 0 ? '' : v.slice(i + 1);
        var ACTS = ['fish', 'surf', 'scuba', 'flat', 'part', 'swim'], SCREENS = ['home', 'warn', 'chart', 'map', 'safe', 'life', 'stats', 'cctv', 'notice', 'news', 'fishcond'];
        if (head === 'warn' && rest) { go('zone', rest); return true; }
        if (head === 'point' && rest) { var p = rest.split(','); if (p.length === 2 && isFinite(+p[0]) && isFinite(+p[1])) { go('point', +p[0], +p[1]); return true; } return false; }
        if (ACTS.indexOf(head) >= 0 && rest) { var q = rest.split('/'); go('spot', head, q[0], q[1] || ''); return true; }
        if (SCREENS.indexOf(head) >= 0) { go('screen', head); return true; }
        return false;
    }

    window.PcPlace = { ready: ready, isReady: function () { return !!_main; }, zoneAt: zoneAt, zoneInfo: zoneInfo, zonePoint: zonePoint, zoneExtent: zoneExtent,
        features: function () { return (_main || []).slice(); }, nameOf: _name,
        subFeatures: function () { return (_sub || []).slice(); },          // 연안바다 · 평수구역 도형(「내 바다」 지도 — 기록 70). 이름은 OceanWarnZone.getSubFullName(f)
        loadBans: loadBans, bansReady: function () { return !!_bans; }, bansNear: bansNear,
        loadSpots: loadSpots, spotsReady: function () { return !!_spots; }, spotsNear: spotsNear,
        go: go, openFromHash: openFromHash };
})();
