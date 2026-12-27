/**
 * 파일 : js/pc-layout/pc_cctv.js
 * 역할 : PC 화면 2차 — 「CCTV 상황실」(왼쪽 막대의 CCTV 단추). CCTV 여러 곳을 칸으로 나눠 한꺼번에 보고, 오른쪽 지도의 말풍선에서 골라 넣는다.
 *        설계: PC화면_시안_설계기록_CCTV.md 5장 · 11장 · 14장(운영 서버 2026-12-11 목록) · 15장 · 16장(사용자 답 2026-12-12). 모양은 pc_cctv.css.
 * 규칙 : · 저장하는 것은 [배치 저장] 을 눌렀을 때의 칸 배치 하나(localStorage 'pcx_cctv_wall_v1' — 사용자가 허락한 예외, 공통-2). 이 PC 의 이 브라우저에만 남는다.
 *        · 앱 단추를 코드로 누르지 않는다. 앱의 한 곳 창(cctv4.js showCctvPopup)은 쓰지 않고 칸마다 따로 그린다(받는 주소 · 순서는 그 창과 같게).
 *        · 서버에는 읽기(GET)만: /api/cctv-status · /api/ocean/coastal-cctv-image/… · /api/seafog-cctv · /api/cctv-relay/…(영상)
 *          기관에는 읽기만: 해양조사원 영상 주소 창구(cctv1.js seafog.liveApi) · 기상청 marine.kma.go.kr(사진 주소) · 각 기관의 영상 · 사진
 *        · 화면이 보이지 않으면(다른 탭 · 가려진 창) 영상 · 사진 받기를 모두 멈춘다(KBS 화면을 20초마다 바꿔 넣는 것도 함께 멈춘다).
 *        · 기관 화면(KBS) 안의 단추는 코드로 누르지 않는다 — 화면을 통째로 새것으로 바꿔 넣을 뿐이다.
 *        · 칸의 이름표 = 「기관:cctvId」. 칸 안에는 앱의 cctv-* 이름을 쓰지 않는다(앱 CSS · 코드와 엉키지 않게).
 * 연계 : ← pc_shell.js(_go · _current · _over — window.PcCctv 가 있어야 막대 단추가 보인다) · pc_place.js(#pc=cctv)
 *        → window.CCTV_PROVIDERS(cctv1.js, 읽기만) · window.oceanCctv.pc.group(ocean_cctv.js 의 PC 화면 고리 — 앱과 같은 묶음 규칙)
 *          · window.CctvFavorites.has(읽기만 — 즐겨찾기 말풍선을 앱처럼 노랗게) · window.oceanCreateKhoaLayer(배경지도) · window.Hls(assets/vendor/hls.js)
 */
(function () {
    'use strict';

    // ── 정해 둔 값 ────────────────────────────────────────────────────────
    var LAYOUTS = [
        { id: '1', n: 1, lb: '1', nm: '1칸', sub: '한 곳만 크게' }, { id: '4', n: 4, lb: '4', nm: '4칸', sub: '가로 2 × 세로 2' },
        { id: '6', n: 6, lb: '6', nm: '6칸', sub: '가로 3 × 세로 2' }, { id: '9', n: 9, lb: '9', nm: '9칸', sub: '가로 3 × 세로 3' },
        { id: '16', n: 16, lb: '16', nm: '16칸', sub: '가로 4 × 세로 4 · 칸이 작습니다' },                 // 사용자 2026-12-12 「나-4 나」
        { id: '15', n: 6, lb: '1+5', nm: '큰 1 + 작은 5', sub: '한 곳을 크게, 다섯 곳을 곁에' }];
    var MAX = 16;                             // 칸을 가장 많이 둘 때의 수 = 한 사람당 동시에 트는 상한(사용자 2026-12-14 C-4 「한 사람당 16칸」). 줄여도 넘친 칸의 내용은 버리지 않고 숨겨 둔다 — 확-10 가
    var KIND = { live: '영상', photo: '사진' };
    var SEAS = ['동해', '서해', '남해', '제주'];
    var PHOTO_MS = 30000;                     // 사진(연안침식) 새로 받는 간격 — 30초(사용자 2026-12-12 「나-12 다」)
    var KMA_MS = 300000;                      // 기상청 사진을 다시 묻는 간격 — 5분(기관이 약 10분마다 올린다. 사용자 2026-12-13 C-2 「가」)
    var KHOA_MS = 600000;                     // 해양조사원이 사진으로 바뀌어 있을 때 영상을 다시 물어보는 간격 — 10분
    var STATUS_MS = 300000;                   // 고장 목록을 다시 묻는 간격 — 5분
    var HLS_WAIT_MS = 20000;                  // 영상이 이 시간 안에 안 나오면 「오지 않습니다」
    var OLD_MS = 600000;                      // 사진이 찍힌 지 10분이 넘으면 주황 점(앱 cctv4.js COAST_OLD_MS 와 같은 값)
    var SEEN_MS = 1800000;                    // 칸에서 직접 본 결과(사진 없음 · 사진으로 바뀜)가 서버 목록보다 앞서는 시간 — 30분(앱과 같음)
    var NOGROUP_ZOOM = 14.99;                 // 앱(ocean_cctv.js CCTV_NOGROUP_ZOOM)과 같은 값 — 최대 확대에서는 묶지 않는다
    var NUM = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯';
    var SAVE_KEY = 'pcx_cctv_wall_v1';        // [배치 저장] — { v: 1, layout: '9', slots: ['geoje:101693', '', …] }
    var KMA = 'https://marine.kma.go.kr';
    // 끼워 넣는 기관 화면에서 영상 그림만 잘라 낼 자리(사용자 2026-12-12 「13-7 ③ 나」). 화면을 폭 480 · 높이 fh 로 끼웠을 때 그림이 놓이는 곳(화면점).
    // KBS: 2026-12-12 에 잰 값(영상 720×406 이 480×242 상자 안에 가운데로 → 그림 429×242). ★ KBS 가 화면을 바꾸면 어긋난다 — 그때 다시 재서 고친다. 없는 기관은 자르지 않는다.
    var CROP = { kbs: { x: 25.4, y: 91.8, w: 429.2, h: 242, fh: 435 } };
    // 끼워 넣은 화면을 저절로 새것으로 바꿔 넣는 간격(사용자 2026-12-12 「kbs 관련 넣는다로 하자」). KBS 는 영상이 30초 나오면 「계속 보시겠습니까」 를 묻는다 →
    // 20초마다 새 화면을 밑에 먼저 넣고, 새 화면이 뜬 4초 뒤 옛 화면을 뗀다(끊김 없음 · 2026-12-12 시험). 기관 화면의 단추는 누르지 않는다. 요청은 모두 KBS 쪽으로 간다(우리 서버 0).
    var SWAP = { kbs: 20000 }, SWAP_HOLD_MS = 4000, SWAP_MAX_MS = 9000;

    // ── 상태(저장은 [배치 저장] 을 누를 때만) ─────────────────────────────────
    var _built = false, _on = false, _root = null, _tabAtShow = '';
    var _all = null, _byKey = {}, _pts = null;
    var S = { layout: '', slots: [], pick: -1, replace: false, solo: -1, fold: false, type: 'all', sea: 'all' };   // layout '' = 아직 칸 수를 고르지 않음(처음 고르기 화면)
    for (var _k = 0; _k < MAX; _k++) S.slots.push('');
    var _cells = [];                          // 칸 16개: { el, sig, stop, retry }
    var _solo = { sig: '', stop: null, retry: 0 };
    var _down = {}, _stale = {}, _photo = {}, _seenDown = {}, _seenPhoto = {}, _downAt = '', _statusT = 0, _statusTimer = 0;
    var _map = null, _ovs = [], _homeZoom = 0, _noteTx = '', _noteT = 0, _hiKey = '', _hiT = 0, _bubT = 0, _saveT = 0;
    var _find = { open: false, hits: [], sel: 0 };     // 이름 검색 칸(C-6) — 열림 · 맞은 곳 · 고른 줄
    var _kmaBridge = { at: 0, p: null };      // 기상청 교량 사진 목록(한 번 받으면 모든 교량 칸이 1분 동안 같이 쓴다)

    // ── 작은 도구 ─────────────────────────────────────────────────────────
    function _e(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function _q(sel) { return _root.querySelector(sel); }
    function _p2(n) { return (n < 10 ? '0' : '') + n; }
    function _hms() { var d = new Date(); return _p2(d.getHours()) + ':' + _p2(d.getMinutes()) + ':' + _p2(d.getSeconds()); }
    function _dur(ms) { return (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 0 : ms; }
    function _lay(id) { for (var i = 0; i < LAYOUTS.length; i++) if (LAYOUTS[i].id === id) return LAYOUTS[i]; return null; }
    function _n() { var l = _lay(S.layout); return l ? l.n : 0; }
    function _live() { return _on && !document.hidden; }
    function _firstEmpty() { for (var i = 0, n = _n(); i < n; i++) if (!S.slots[i]) return i; return -1; }
    function _hidden() { var h = 0; for (var i = _n(); i < MAX; i++) if (S.slots[i]) h++; return h; }
    /** 사진이 앞 장과 같은지 가리는 값 — 길이 + FNV-1a. 예: _hash(buf) → '48211:9f3a01c2' */
    function _hash(buf) {
        var a = new Uint8Array(buf), h = 0x811c9dc5;
        for (var i = 0; i < a.length; i++) { h ^= a[i]; h = (h * 0x01000193) >>> 0; }
        return a.length + ':' + h.toString(16);
    }
    /** 해역 — 위도 · 경도로 가른다(어림). 예: _sea(38.2, 128.6) → '동해' · _sea(34.8, 126.4) → '서해' · _sea(35.1, 129.0) → '남해' */
    function _sea(lat, lon) {
        if (lat < 33.7) return '제주';
        if (lon >= 129.19 || (lat >= 35.9 && lon >= 128.3)) return '동해';      // 부산 기장 · 울산 · 경북 · 강원 · 울릉 · 독도
        if (lon < 126.0 || (lat >= 34.6 && lon < 127.0)) return '서해';         // 인천 · 경기 · 충남 · 전북 · 목포 · 신안
        return '남해';
    }
    /** 사진 시각 글 — 앱 창(cctv4.js _coastAgoText)과 같은 글. 예: _ago(Date.now() - 25 * 60000) → '25분 전 (00:27)' */
    function _ago(t) {
        var d = new Date(t), hm = _p2(d.getHours()) + ':' + _p2(d.getMinutes()), min = Math.floor((Date.now() - t) / 60000);
        if (min < 1) return '방금 (' + hm + ')';
        if (min < 60) return min + '분 전 (' + hm + ')';
        return Math.floor(min / 60) + '시간 전 (' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + hm + ')';
    }
    /** 멈춘 시각(ISO)을 한국 시각 글로 — 앱 창과 같은 글. 예: _fmtStale('2026-11-20T23:38:13.000Z') → '11월 21일 08:38' */
    function _fmtStale(iso) {
        var d = new Date(Date.parse(iso) + 9 * 3600000);
        return isNaN(d) ? '' : (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일 ' + _p2(d.getUTCHours()) + ':' + _p2(d.getUTCMinutes());
    }
    /** 기상청 사진 파일 이름에서 찍힌 시각(ms)을 읽는다 — 이름에 「_YYYYMMDDHHmm」(한국 시각). 예: '…_202612091050_44007.jpg' → 2026-12-09 10:50 KST */
    function _kmaTime(file) {
        var m = /_(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(String(file || '').split('/').pop());
        return m ? Date.parse(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':00+09:00') : NaN;
    }

    // ── 자료 ─────────────────────────────────────────────────────────────
    /**
     * 앱의 CCTV 목록(window.CCTV_PROVIDERS)을 상황실이 쓰는 꼴로 한 번만 바꾼다.
     * kind: live(영상 — KBS 화면 끼워 넣기 · 직접 재생 · 서버가 대신 받는 영상 · 해양조사원 실시간) / photo(사진 — 연안침식 · 기상청).
     * 해양조사원은 영상이 먼저이고 안 되면 사진으로 바뀐다(_photo — 지금 사진으로 보이는 곳).
     * 모르는 방식(type)의 기관 · 보안 연결(https)이 아닌 끼워 넣기 화면은 넣지 않는다 — 앱 목록에 새 방식이 생기면 여기에 갈래를 더해야 한다.
     */
    function _data() {
        if (_all) return _all;
        var P = window.CCTV_PROVIDERS || {}, out = [];
        Object.keys(P).forEach(function (pk) {
            var p = P[pk]; if (!p || !p.items) return;
            p.items.forEach(function (it) {
                var lat = parseFloat(it.lat), lon = parseFloat(it.lng), kind = '', link = '';
                if (!isFinite(lat) || !isFinite(lon)) return;
                try {
                    if (p.type === 'iframe') { link = p.shareUrl(it.cctvId, it); kind = /^https:/i.test(link) ? 'live' : ''; }
                    else if (p.type === 'hls') kind = 'live';
                    else if (p.type === 'image' || p.type === 'kma') kind = 'photo';
                    else if (p.type === 'seafog') kind = (p.liveApi && (it.khoaCode || it.khoaPath)) ? 'live' : it.obsName ? 'photo' : '';
                } catch (e) { kind = ''; }
                if (!kind) return;
                if (!link) link = (p.links && p.links[0] && p.links[0].url) || p.pageUrl || '';
                var c = { key: pk + ':' + it.cctvId, pk: pk, id: it.cctvId, name: it.name || '', sub: it.subtitle || '', lat: lat, lon: lon, kind: kind, org: p.name || '', link: link, item: it, prov: p, sea: _sea(lat, lon) };
                out.push(c); _byKey[c.key] = c;
                // 카메라가 2대 이상인 곳(부산시) — 카메라마다 칸을 따로 쓴다(사용자 2026-12-13 C-1 「나. 그 카메라를 추가하면 2칸이 자동으로 추가되도록」).
                // 지도 말풍선은 한 곳 그대로(out 에는 c 하나), 칸 이름표만 카메라마다 「기관:cctvId#N」(N = 2, 3 …). 첫 카메라는 c.key 그대로.
                var nCam = 1; try { if (p.type === 'hls' && typeof p.streamUrls === 'function') nCam = p.streamUrls(it.cctvId).length; } catch (e) { nCam = 1; }
                if (nCam > 1) {
                    c.cams = nCam; c.cam = 0;
                    for (var k = 1; k < nCam; k++) { var v = Object.create(c); v.key = c.key + '#' + (k + 1); v.cam = k; _byKey[v.key] = v; }
                }
            });
        });
        return (_all = out);
    }
    /** 지금 안 나오는 까닭(없으면 ''). 칸에서 30분 안에 직접 본 결과가 서버 목록보다 앞선다(앱의 window.cctvMarkDown 과 같은 뜻). */
    function _why(key) {
        key = String(key).split('#')[0];                         // 카메라별 칸(「…#2」)도 그곳의 고장 상태를 따른다
        var s = _seenDown[key];
        if (s && Date.now() - s.at < SEEN_MS) return s.why;
        return _down[key] || '';
    }
    function _markDown(key, why) { var old = _why(key); _seenDown[key] = { why: why || '', at: Date.now() }; if (old !== (why || '')) _bubblesSoon(); }
    /** 이 곳이 지금 사진으로 보이는가 — 연안침식 · 기상청은 늘 사진, 해양조사원은 영상이 안 돼 사진으로 바뀐 때만(앱 _cctvIsPhoto 와 같은 뜻). */
    function _isPhoto(c) { return c.kind === 'photo' || !!_photo[c.key]; }
    function _markPhoto(key, on) {
        var old = !!_photo[key]; _seenPhoto[key] = { p: !!on, at: Date.now() };
        if (on) _photo[key] = true; else delete _photo[key];
        if (old !== !!on) _bubblesSoon();
    }
    function _fav(c) { try { return !!(window.CctvFavorites && window.CctvFavorites.has(c.id)); } catch (e) { return false; } }
    /** 한 곳이 칸에서 쓰는 이름표들 — 카메라가 2대면 2개. 예: _keys(부산 2대) → ['busan:A,B', 'busan:A,B#2'] · _keys(거제 한 곳) → ['geoje:101693'] */
    function _keys(c) { var a = [c.key]; for (var k = 2; k <= (c.cams || 1); k++) a.push(c.key + '#' + k); return a; }
    /** 칸 머리에 보일 이름 — 카메라가 여럿인 곳은 「이름 · 카메라 N」. */
    function _nm(c) { return c.cams > 1 ? c.name + ' · 카메라 ' + (c.cam + 1) : c.name; }
    function _match(c) { return (S.type === 'all' || c.kind === S.type) && (S.sea === 'all' || c.sea === S.sea); }
    /** 고장 목록(읽기만) — down(안 나옴 · 까닭) · stale(사진이 멈춘 시각) · photo(해양조사원 가운데 지금 사진인 곳). 앱도 같은 주소를 받지만 값이 ocean_cctv.js 안에 갇혀 있어 화면이 따로 받는다. */
    function _status() {
        if (Date.now() - _statusT < STATUS_MS - 5000) return;
        _statusT = Date.now();
        fetch('/api/cctv-status').then(function (r) { return r.json(); }).then(function (j) {
            if (!j || !j.ok) return;
            _down = j.down || {}; _stale = j.stale || {}; _downAt = j.checkedAt || '';
            _photo = {}; Object.keys(j.photo || {}).forEach(function (k) { _photo[k] = true; });
            Object.keys(_seenPhoto).forEach(function (k) {
                var s = _seenPhoto[k];
                if (Date.now() - s.at > SEEN_MS) { delete _seenPhoto[k]; return; }
                if (s.p) _photo[k] = true; else delete _photo[k];
            });
            if (_on) _sync();
        }).catch(function () { /* 못 받으면 고장 표시 없이 그대로 */ });
    }
    function _timers() {
        clearInterval(_statusTimer); _statusTimer = 0;
        if (_live()) _statusTimer = setInterval(_status, STATUS_MS);
    }
    /** 저장해 둔 배치를 읽는다(없거나 꼴이 다르면 false — 그때는 처음 고르기 화면이 나온다). 목록에서 없어진 곳은 _sync 가 비운다. */
    function _load() {
        try {
            var o = JSON.parse(window.localStorage.getItem(SAVE_KEY) || 'null');
            if (!o || o.v !== 1 || !_lay(o.layout) || !Array.isArray(o.slots)) return false;
            S.layout = o.layout;
            for (var i = 0; i < MAX; i++) S.slots[i] = typeof o.slots[i] === 'string' ? o.slots[i] : '';
            return true;
        } catch (e) { return false; }
    }
    function _save() {
        try { window.localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 1, layout: S.layout, slots: S.slots.slice(0, MAX) })); return true; } catch (e) { return false; }
    }

    // ── 화면 틀 ──────────────────────────────────────────────────────────
    /** 배치 그림(가로 w × 세로 h 안에 칸을 그린 작은 그림). 예: _pic('15', 120, 84) → 큰 칸 하나 + 작은 칸 다섯 */
    function _pic(id, w, h) {
        var g = w > 40 ? 4 : 1.2, r = w > 40 ? 3.5 : 0.8, rc = function (x, y, a, b) { return '<rect x="' + x.toFixed(2) + '" y="' + y.toFixed(2) + '" width="' + a.toFixed(2) + '" height="' + b.toFixed(2) + '" rx="' + r + '"/>'; }, s = '', x, y;
        var grid = function (cols, rows) { var cw = (w - g * (cols - 1)) / cols, ch = (h - g * (rows - 1)) / rows; for (y = 0; y < rows; y++) for (x = 0; x < cols; x++) s += rc(x * (cw + g), y * (ch + g), cw, ch); };
        if (id === '1') grid(1, 1); else if (id === '4') grid(2, 2); else if (id === '6') grid(3, 2); else if (id === '9') grid(3, 3); else if (id === '16') grid(4, 4);
        else { var cw = (w - g * 2) / 3, ch = (h - g * 2) / 3; s += rc(0, 0, cw * 2 + g, ch * 2 + g) + rc(2 * (cw + g), 0, cw, ch) + rc(2 * (cw + g), ch + g, cw, ch); for (x = 0; x < 3; x++) s += rc(x * (cw + g), 2 * (ch + g), cw, ch); }
        return '<svg aria-hidden="true" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" fill="currentColor">' + s + '</svg>';
    }
    // 말풍선 안의 그림 — 앱(ocean_cctv.js _grpBubble)이 그리는 선 그림과 같은 모양(24칸 기준). 카메라 · 카메라에 빨간 사선(안 나옴) · 액자(사진)
    var I_CAM = '<path d="M3 7L17 11L15.4 16.5L2 12.6Z"/><path d="M17 11L21 10V15L16.4 14"/><path d="M7 15V19H3"/>';
    var I_SVG = function (inner) { return '<svg aria-hidden="true" viewBox="0 0 24 24">' + inner + '</svg>'; };
    var I_VIDEO = I_SVG(I_CAM), I_DOWN = I_SVG(I_CAM + '<path class="sl" d="M1 2L23 22"/>');
    var I_PHOTO = I_SVG('<rect class="fr" x="2.5" y="4" width="19" height="16" rx="2.5"/><circle class="f" cx="16" cy="9" r="1.9"/><path d="M4 18L9.5 12L13 15.5L15.5 13.5L20 18"/>');

    function _build() {
        _built = true;
        var d = _data(), cnt = { live: 0, photo: 0 };
        d.forEach(function (c) { cnt[c.kind]++; });
        var seg = function (name, label, arr) {
            return '<span class="pcc-lb">' + label + '</span><div class="pcx-seg" data-seg="' + name + '" role="group" aria-label="' + label + '">' +
                arr.map(function (o) { return '<button type="button" data-v="' + o[0] + '"' + (o[2] ? ' title="' + o[2] + '"' : '') + '>' + o[1] + '</button>'; }).join('') + '</div>';
        };
        _root = document.createElement('div');
        _root.id = 'pcx-cctv';
        _root.setAttribute('role', 'region'); _root.setAttribute('aria-label', 'CCTV 상황실');
        _root.innerHTML =
            '<div class="pcx-bar pcc-bar">' +
              '<span class="pcc-title">CCTV 상황실</span><span class="pcx-vsep"></span>' +
              seg('type', '유형', [['all', '전체', '지도에 모든 CCTV 를 보입니다'], ['live', '영상<small>' + cnt.live + '</small>', '지도에 영상 CCTV 만 보입니다'], ['photo', '사진<small>' + cnt.photo + '</small>', '지도에 사진 CCTV 만 보입니다']]) +
              seg('sea', '해역', [['all', '전체']].concat(SEAS.map(function (s) { return [s, s, '지도에 ' + s + ' 의 CCTV 만 보입니다']; }))) +
              '<span class="pcc-gap"></span>' +
              '<span class="pcc-hid" data-hid hidden title="배치를 늘리면 숨겨 둔 곳이 원래 자리에 다시 나옵니다"></span>' +
              seg('layout', '배치', LAYOUTS.map(function (l) { return [l.id, _pic(l.id, 16, 12) + l.lb, l.nm]; })) +
              '<button type="button" class="pcx-btn pcc-save" data-act="save" title="지금 칸 배치를 이 PC 의 이 브라우저에 기억합니다. 다음에 열면 이 배치로 시작합니다"><i class="fa-solid fa-floppy-disk" aria-hidden="true"></i><span data-savetx>배치 저장</span></button>' +
            '</div>' +
            '<div class="pcc-main">' +
              '<div class="pcc-start" data-start>' +
                '<div class="pcc-start-h"><h2>몇 칸으로 볼까요?</h2><p>고르면 그 수만큼 빈 칸이 나오고, 칸을 눌러 오른쪽 지도에서 CCTV 를 하나씩 넣습니다.</p></div>' +
                '<div class="pcc-cards">' + LAYOUTS.map(function (l) {
                    return '<button type="button" class="pcc-card" data-act="start" data-v="' + l.id + '">' + _pic(l.id, 120, 84) + '<span><b>' + l.nm + '</b><small>' + l.sub + '</small></span></button>';
                }).join('') + '</div>' +
                '<p class="pcc-start-f">위쪽 「배치」 단추로 언제든 바꿀 수 있습니다.</p>' +
              '</div>' +
              '<div class="pcc-wall" data-wall></div>' +
              '<div class="pcc-solo" data-solo><div class="pcc-sh" data-sh></div><div class="pcc-scr" data-sscr></div><div class="pcc-thumbs" data-th></div></div>' +
              '<div class="pcc-stat">각 기관이 공개한 화면입니다. 본 앱은 영상을 수집저장하지 않습니다.</div>' +   // 사용자 2026-12-12 「나-11」 이 말한 글자 그대로(가운뎃점 · 띄어쓰기를 고치지 않는다)
            '</div>' +
            '<aside class="pcc-side" aria-label="CCTV 현황 지도">' +
              '<button type="button" class="pcc-fold" data-act="fold" title="지도 접기" aria-label="지도 접기">›</button>' +
              '<div class="pcc-mh"><b>CCTV 현황</b><small data-cnt>전국 ' + d.length + '곳</small>' +
                '<button type="button" class="pcx-btn pcc-find" data-act="find" aria-pressed="false" aria-controls="pcc-find" title="CCTV 이름으로 찾기"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i> 이름 검색</button>' +
                '<button type="button" class="pcx-btn" data-act="home" disabled>‹ 전국</button></div>' +
              '<div class="pcc-mapbox"><div id="pcc-map"></div>' +
                // 이름 검색 칸(사용자 2026-12-13 C-6 「나. 넣음」 · 시안 1 「돋보기 단추」) — 단추를 누르면 지도 위에 열린다
                '<div class="pcc-find-box" id="pcc-find" data-find hidden><div class="pcc-find-in"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>' +
                  '<input type="text" data-findq placeholder="CCTV 이름 · 지역으로 찾기 (예: 해운대)" aria-label="CCTV 이름으로 찾기" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="pcc-find-list">' +
                  '<button type="button" data-act="findx" title="닫기 (Esc)" aria-label="검색 닫기">✕</button></div>' +
                  '<div class="pcc-find-list" id="pcc-find-list" role="listbox" data-findlist></div><div class="pcc-find-ft" data-findft></div></div>' +
                '<div class="pcc-strip" data-strip hidden role="status"><span data-striptx></span><button type="button" class="pcx-btn" data-act="pickstop">그만 Esc</button></div>' +
                '<div class="pcx-tip pcc-tipbox" data-tip hidden></div></div>' +
              '<div class="pcc-lg">' +
                '<span><i class="b">' + I_VIDEO + '○○ <em>외 N</em></i>묶음</span><span><i class="b">' + I_VIDEO + '</i>한 곳</span><span><i class="b on"><u>2</u>' + I_VIDEO + '</i>칸에 올라감</span>' +
                '<span><i class="b">' + I_PHOTO + '</i>사진</span><span><i class="b down">' + I_DOWN + '</i>안 나옴</span>' +
                '<p>말풍선을 누르면 가장 앞 빈 칸에 들어갑니다. 「○○ 외 N」 묶음은 누르면 확대됩니다.</p></div>' +
              '<button type="button" class="pcc-unfold" data-act="fold" aria-label="지도 펴기">‹ 지도 펴기</button>' +
            '</aside>';
        document.body.appendChild(_root);
        var wall = _q('[data-wall]');
        for (var i = 0; i < MAX; i++) {
            var el = document.createElement('section');
            el.className = 'pcc-cell'; el.setAttribute('data-i', i); el.setAttribute('aria-label', (i + 1) + '번 칸');
            wall.appendChild(el);
            _cells.push({ el: el, sig: null, stop: null, retry: 0 });
        }
        _root.addEventListener('click', _click);
        var fq = _q('[data-findq]');
        fq.addEventListener('input', function () { _find.sel = 0; _findDraw(); });
        fq.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { var n = _find.hits.length; if (n) { _find.sel = (_find.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; _findDraw(); } e.preventDefault(); }
            else if (e.key === 'Enter') { if (_find.hits[_find.sel]) _findGo(_find.hits[_find.sel]); e.preventDefault(); }
            else if (e.key === 'Escape') { _findOpen(false); e.preventDefault(); }     // 아래 문서 글쇠보다 먼저 쓴다(고르기 · 크게 보기는 그대로)
        });
        _root.addEventListener('dblclick', function (e) {
            if (e.target.closest('button, a, .pcc-nav')) return;
            var host = e.target.closest('.pcc-cell'); if (!host) return;
            var i = +host.getAttribute('data-i'); if (S.slots[i]) { S.solo = i; S.pick = -1; _sync(); }
        });
        // 글쇠는 Esc 하나(사용자 2026-12-12 「나-11」) — 고르기를 그만두거나, 크게 보기에서 격자로 돌아간다. 다른 창(단축키 안내 등)이 먼저 쓴 Esc 는 건드리지 않는다.
        document.addEventListener('keydown', function (e) {
            if (!_on || e.key !== 'Escape' || e.defaultPrevented) return;
            if (S.pick >= 0) { S.pick = -1; S.replace = false; _sync(); e.preventDefault(); }
            else if (S.solo >= 0) { S.solo = -1; _sync(); e.preventDefault(); }
        });
    }

    // ── 칸 안에 그리기 ───────────────────────────────────────────────────
    var M_LOAD = '<i class="fa-solid fa-spinner fa-spin big" aria-hidden="true"></i><span>불러오는 중…</span>';
    var M_PAUSE = '<i class="fa-solid fa-pause big" aria-hidden="true"></i><span>멈춤</span>';
    var B_RETRY = '<button type="button" class="pcx-btn" data-act="retry">다시 시도</button>', B_SWAP = '<button type="button" class="pcx-btn" data-act="swap">다른 곳 고르기</button>';
    var M_BTNS = '<div class="row">' + B_RETRY + B_SWAP + '</div>';
    var M_NOFEED = '<i class="fa-solid fa-video-slash big" aria-hidden="true"></i><b>지금 영상이 오지 않습니다</b><small>기관 쪽 점검이나 야간 중단일 수 있습니다</small>' + M_BTNS;
    var M_NOPHOTO = '<i class="fa-solid fa-image big" aria-hidden="true"></i><b>지금 사진이 오지 않습니다</b><small>기관 쪽 점검일 수 있습니다</small>' + M_BTNS;
    var M_NOKMA = '<i class="fa-solid fa-moon big" aria-hidden="true"></i><b>지금은 기상청 사진이 없습니다</b><small>밤에는 사진이 없는 곳이 많습니다</small><div class="row">' + B_SWAP + '</div>';
    var M_NOKHOA = '<i class="fa-solid fa-video-slash big" aria-hidden="true"></i><b>해양조사원이 지금 이 영상을 주지 않습니다</b>' + M_BTNS;
    /** 서버가 대신 받는 영상(옹진 · 제주 · 부산)이 안 올 때 — 기관 화면이 따로 있으면 [기관 화면 새 창] 을 붙인다(앱 창의 안내와 같은 뜻). */
    function _relayMsg(c) {
        var page = c.prov.pageUrl || c.link || '';
        return '<i class="fa-solid fa-video-slash big" aria-hidden="true"></i><b>지금 영상을 받을 수 없습니다</b><small>기관 쪽 점검이거나 서버가 대신 받지 못했습니다</small><div class="row">' + B_RETRY +
            (page ? '<a class="pcx-btn" href="' + _e(page) + '" target="_blank" rel="noopener noreferrer">기관 화면 새 창</a>' : '') + B_SWAP + '</div>';
    }

    /** 시각 글자(아랫줄 · 구석 딱지)를 바꾼다. flash 면 2.3초 빛난다(새 사진이 왔을 때만). */
    function _setTime(scope, text, flash) {
        var els = scope.querySelectorAll('[data-tm]');
        for (var i = 0; i < els.length; i++) {
            els[i].textContent = text;
            if (flash) { els[i].classList.remove('pcc-flash'); void els[i].offsetWidth; els[i].classList.add('pcc-flash'); }
        }
    }
    /** 화면 오른쪽 위의 넘김 단추 ‹ 글 ›. onGo(새 번호) 를 부른다. 돌려주는 set(i, n) 으로 글과 단추 상태를 맞춘다. */
    function _nav(scr, fmt, onGo) {
        var el = document.createElement('div'), cur = 0, cnt = 1;
        el.className = 'pcc-nav';
        el.innerHTML = '<button type="button" aria-label="앞">‹</button><span></span><button type="button" aria-label="다음">›</button>';
        var bs = el.querySelectorAll('button'), tx = el.querySelector('span');
        bs[0].addEventListener('click', function (e) { e.stopPropagation(); if (cur > 0) onGo(cur - 1); });
        bs[1].addEventListener('click', function (e) { e.stopPropagation(); if (cur < cnt - 1) onGo(cur + 1); });
        scr.appendChild(el);
        return { set: function (i, n) { cur = i; cnt = n; tx.textContent = fmt(i, n); bs[0].disabled = i <= 0; bs[1].disabled = i >= n - 1; } };
    }
    /** 해양조사원 공식 창구에서 한 지점의 영상 주소를 받는다(없거나 오류면 null). 예: _khoaAsk(seafog, 'SF_0003') → 'https://www.khoa.go.kr/SEAFOG/…/s.m3u8' */
    function _khoaAsk(P, code) {
        var wait = new Promise(function (res) { setTimeout(function () { res(null); }, 10000); });
        var ask = fetch(P.liveApi + encodeURIComponent(code)).then(function (r) { return r.status === 200 ? r.json() : null; })
            .then(function (j) { return (typeof j === 'string' && /^https:\/\//.test(j)) ? j : null; }).catch(function () { return null; });
        return Promise.race([ask, wait]);
    }
    /** 해양조사원 한 곳의 영상 주소 — 앱 창(cctv4.js _initKhoaLive)과 같은 순서. 공식 목록 밖 지점(khoaPath)은 다른 지점의 주소를 받아 지점 이름 자리만 바꾼다. */
    function _khoaUrl(P, it) {
        if (!it.khoaPath) return _khoaAsk(P, it.khoaCode);
        var codes = (P.items || []).filter(function (x) { return x.khoaCode; }).slice(0, 3), i = 0;
        var re = /^(https:\/\/www\.khoa\.go\.kr\/SEAFOG\/[^/]+\/hls\/khoa\/)[^/]+(\/s\.m3u8)$/;
        var next = function () {
            if (i >= codes.length || !/^[A-Za-z_]+$/.test(it.khoaPath)) return Promise.resolve(null);
            return _khoaAsk(P, codes[i++].khoaCode).then(function (u) { return (u && re.test(u)) ? u.replace(re, '$1' + it.khoaPath + '$2') : next(); });
        };
        return next();
    }
    /** 기상청 사진 한 장의 주소와 찍힌 시각 — 앱 창(cctv4.js _initKmaPhoto)과 같은 두 주소를 읽기만. 사진이 없으면 { file: '' }. */
    function _kmaFile(c) {
        if (c.pk === 'kma_bridge') {
            if (!_kmaBridge.p || Date.now() - _kmaBridge.at > 60000) {
                _kmaBridge.at = Date.now();
                _kmaBridge.p = fetch(KMA + '/mmis_marine_api/v1/kma/svc/bridge-cctv/list', { cache: 'no-store' }).then(function (r) { return r.json(); });
                _kmaBridge.p.catch(function () { _kmaBridge.p = null; });
            }
            return _kmaBridge.p.then(function (j) {
                var cam = null;
                ((j && j.data) || []).forEach(function (g) { (g.svc || []).forEach(function (x) { if (x.eng_nm === String(c.id)) cam = x; }); });
                var t = cam ? Date.parse(cam.img_file_time || '') : NaN;
                return { file: (cam && cam.img_file_nm) || '', t: isFinite(t) ? t : _kmaTime(cam && cam.img_file_nm) };
            });
        }
        return fetch(KMA + '/mmis_marine_api/v1/kma/obs/vs/cctv/img?eng_cd=' + encodeURIComponent(c.item.engCd || '') + '&stn_id=' + encodeURIComponent(c.id), { cache: 'no-store' })
            .then(function (r) { return r.json(); }).then(function (j) { var f = (j && j.data && j.data.img_file) || ''; return { file: f, t: _kmaTime(f) }; });
    }
    function _tagText(c, photo) {
        if (!photo) return KIND.live;
        var t = c.prov.type;
        return t === 'image' ? '사진 · ' + (PHOTO_MS / 1000) + '초' : t === 'kma' ? '사진 · ' + (KMA_MS / 60000) + '분' : KIND.photo;
    }
    function _tag(c) { var ph = _isPhoto(c); return '<span class="pcc-tag ' + (ph ? 'photo' : 'live') + '" data-tag>' + _tagText(c, ph) + '</span>'; }

    /**
     * CCTV 한 곳을 화면 칸(scr)에 올린다. 방식마다 갈래가 다르다. 돌려주는 함수를 부르면 재생 · 받기를 모두 멈춘다.
     * @param {HTMLElement} scr - .pcc-scr @param {object} c - _data() 의 한 곳 @param {HTMLElement} scope - 시각 글자([data-tm]) · 꼬리표([data-tag]) · 카메라 단추([data-cams])가 든 칸
     * @returns {function():void}
     */
    function _mount(scr, c, scope) {
        var dead = false, stops = [], mEl = null, ptEl = null, ptT = NaN, ptTimer = 0;
        function msg(html) {
            if (!mEl) { mEl = document.createElement('div'); mEl.className = 'pcc-msg'; scr.appendChild(mEl); }
            mEl.hidden = !html; mEl.innerHTML = html || '';
        }
        /** 머리 줄의 꼬리표(영상 ↔ 사진)를 지금 보이는 방식으로 고친다 — 해양조사원이 사진으로 바뀌거나 영상으로 돌아올 때. */
        function tag(photo) {
            var el = scope.querySelector('[data-tag]');
            if (el) { el.className = 'pcc-tag ' + (photo ? 'photo' : 'live'); el.textContent = _tagText(c, photo); }
        }
        /** 사진이 찍힌 시각 배지(화면 오른쪽 위 「3분 전 (00:49)」 + 초록 점 = 10분 안 · 주황 점 = 10분 넘음). 시각을 모르면 숨긴다(지어내지 않는다). */
        function pt(t) {
            ptT = t;
            if (!ptEl) {
                ptEl = document.createElement('span'); ptEl.className = 'pcc-pt'; ptEl.innerHTML = '<i></i><span></span>'; scr.appendChild(ptEl);
                ptTimer = setInterval(function () { if (!dead && isFinite(ptT)) pt(ptT); }, 30000);   // 「N분 전」 글이 낡지 않게
                stops.push(function () { clearInterval(ptTimer); });
            }
            ptEl.hidden = !isFinite(t);
            if (isFinite(t)) { ptEl.classList.toggle('old', Date.now() - t > OLD_MS); ptEl.lastChild.textContent = _ago(t); }
        }
        /** 영상 한 줄을 튼다(소리는 끈다). 처음 나오면 onOk, 끝내 안 나오거나 끊기면 onFail. 돌려주는 함수를 부르면 뗀다. */
        function play(url, onOk, onFail) {
            var v = document.createElement('video'), hls = null, ok = false, gone = false, rec = false, wt = 0;
            v.muted = true; v.autoplay = true; v.setAttribute('playsinline', ''); v.setAttribute('title', c.name + ' CCTV 영상');
            scr.insertBefore(v, scr.firstChild);
            var stop = function () {
                if (gone) return; gone = true; clearTimeout(wt);
                if (hls) { try { hls.destroy(); } catch (e) { /* 이미 정리된 재생기 — 그대로 둔다 */ } hls = null; }
                v.removeAttribute('src'); try { v.load(); } catch (e) { /* 비우는 중의 오류는 화면에 영향 없음 */ }
                if (v.parentNode) v.parentNode.removeChild(v);
            };
            var fail = function () { if (dead || gone) return; stop(); onFail(); };
            wt = setTimeout(fail, HLS_WAIT_MS);
            v.addEventListener('playing', function () { if (dead || gone || ok) return; ok = true; clearTimeout(wt); onOk(); });
            if (window.Hls && window.Hls.isSupported()) {
                hls = new window.Hls({ enableWorker: false });
                hls.on(window.Hls.Events.ERROR, function (ev, d) {
                    if (!d || !d.fatal) return;
                    if (d.type === window.Hls.ErrorTypes.MEDIA_ERROR && !rec) { rec = true; try { hls.recoverMediaError(); } catch (e) { /* 되살리기 실패 — 아래 오류 처리로 넘어간다 */ } return; }   // 영상 해석 오류는 한 번 되살려 본다(앱 창과 같음)
                    fail();
                });
                hls.on(window.Hls.Events.MANIFEST_PARSED, function () { v.play().catch(function () {}); });
                hls.loadSource(url); hls.attachMedia(v);
            } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
                v.addEventListener('error', fail);
                v.addEventListener('loadedmetadata', function () { v.play().catch(function () {}); });
                v.src = url;
            } else setTimeout(fail, 0);
            return stop;
        }
        var t = c.prov.type;
        if (_stale[c.key]) {                                     // 서버가 「사진이 멈췄다」 고 알려 준 곳 — 사진은 보이되 지금 바다가 아님을 화면 위쪽에 적는다(앱 창과 같은 글)
            var sl = document.createElement('div'); sl.className = 'pcc-stale';
            sl.innerHTML = '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>' + _e(_fmtStale(_stale[c.key])) + '에 멈춘 사진입니다';
            scr.appendChild(sl);
        }

        if (t === 'iframe') {                                    // 영상 — 기관 화면 끼워 넣기(KBS)
            // 기관 화면은 창 폭에 따라 모양이 달라진다(KBS 는 영상이 제 크기 약 430×242 로만 나온다). 그래서 늘 폭 480 으로 끼운 뒤 통째로 키우거나 줄인다.
            // 자를 자리(CROP)를 아는 기관은 영상 그림만 남긴다. 가로 · 세로를 따로 늘여 화면을 꽉 채운다(확-16 — 격자 칸도, 한 곳만 크게 볼 때도).
            var box = document.createElement('div'), W0 = 480, cr = CROP[c.pk] || null, clip = c.prov.iframeTopClip || 0;
            var bw = cr ? cr.w : W0, bh = cr ? cr.h : (c.prov.iframeWrapHeight || 270);
            box.className = 'pcc-box'; box.style.width = bw + 'px'; box.style.height = bh + 'px'; box.style.marginLeft = (-bw / 2) + 'px'; box.style.marginTop = (-bh / 2) + 'px';
            scr.appendChild(box);
            var fit = function () {
                var w = scr.clientWidth, h = scr.clientHeight; if (!w || !h) return;
                box.style.transform = 'scale(' + (w / bw).toFixed(4) + ',' + (h / bh).toFixed(4) + ')';
            };
            fit();
            if (window.ResizeObserver) { var ro = new ResizeObserver(fit); ro.observe(scr); stops.push(function () { ro.disconnect(); }); }
            msg(M_LOAD);
            var frame = function () {                            // 새 화면 하나를 맨 밑에 넣는다(먼저 있던 화면이 위에 남아 가린다)
                var f = document.createElement('iframe');
                f.setAttribute('title', c.name + ' CCTV 영상'); f.setAttribute('scrolling', 'no');
                f.setAttribute('allow', 'autoplay; encrypted-media; fullscreen'); f.setAttribute('allowfullscreen', '');
                f.style.width = W0 + 'px';
                if (cr) { f.style.left = (-cr.x) + 'px'; f.style.top = (-cr.y) + 'px'; f.style.height = cr.fh + 'px'; }
                else { f.style.left = '0'; f.style.top = (-clip) + 'px'; f.style.height = (bh + clip + (clip > 0 ? 60 : 0)) + 'px'; }
                f.src = c.link; box.insertBefore(f, box.firstChild);
                return f;
            };
            var cur = frame(), nx = null;
            cur.addEventListener('load', function () { if (!dead) { msg(''); _setTime(scope, '실시간'); } });   // 남의 화면이라 안에서 영상이 실제로 나오는지는 알 수 없다
            if (SWAP[c.pk]) {
                var swT = setInterval(function () {
                    if (dead || nx) return;
                    var f = nx = frame(), done = false;
                    var fin = function () { if (dead || done) return; done = true; var old = cur; cur = f; nx = null; if (old && old.parentNode) old.parentNode.removeChild(old); };
                    f.addEventListener('load', function () { setTimeout(fin, SWAP_HOLD_MS); });
                    setTimeout(fin, SWAP_MAX_MS);                // 「다 받음」 이 안 와도 옛 화면이 30초를 넘기기 전에 바꾼다
                }, SWAP[c.pk]);
                stops.push(function () { clearInterval(swT); });
            }
            stops.push(function () { box.innerHTML = ''; });
        } else if (t === 'hls') {                                // 영상 — 직접 재생(거제시) · 서버가 대신 받는 영상(옹진군 · 제주 · 부산시)
            var urls = []; try { urls = typeof c.prov.streamUrls === 'function' ? c.prov.streamUrls(c.id) : [c.prov.streamUrl(c.id)]; } catch (e) { urls = []; }
            if (c.cams > 1) urls = urls[c.cam] ? [urls[c.cam]] : [];     // 카메라마다 칸이 따로다(C-1 나) — 이 칸은 제 카메라 하나만 튼다
            var relay = /^\/api\/cctv-relay\//.test(urls[0] || ''), cur = null, cams = urls.length > 1 ? scope.querySelector('[data-cams]') : null;
            var go = function (k) {
                if (cur) { cur(); cur = null; }
                msg(M_LOAD); _setTime(scope, '');
                if (cams) { var bs = cams.querySelectorAll('button'); for (var x = 0; x < bs.length; x++) { bs[x].classList.toggle('on', x === k); bs[x].setAttribute('aria-pressed', x === k ? 'true' : 'false'); } }
                cur = play(urls[k], function () { msg(''); _setTime(scope, urls.length > 1 ? '실시간 · 카메라 ' + (k + 1) : '실시간'); },
                    function () {
                        cur = null;
                        // 카메라가 여럿인 곳에서 한 대만 안 올 때(부산 둘째 카메라가 자주 그렇다) — 그 카메라만 안 온다고 적고, 머리 줄의 [1][2] 로 다른 카메라를 볼 수 있게 둔다
                        if (urls.length > 1) msg('<i class="fa-solid fa-video-slash big" aria-hidden="true"></i><b>카메라 ' + (k + 1) + ' 영상이 지금 오지 않습니다</b><small>칸 머리의 [1] [2] 로 다른 카메라를 볼 수 있습니다</small>' + M_BTNS);
                        else msg(relay ? _relayMsg(c) : M_NOFEED);
                    });
            };
            if (cams) {                                          // 한 칸에 주소가 여럿 남는 경우만(지금은 없다 — 부산 2대는 카메라마다 칸을 따로 쓴다, C-1 나)
                cams.innerHTML = urls.map(function (u, k) { return '<button type="button" data-cam="' + k + '" title="카메라 ' + (k + 1) + '" aria-label="카메라 ' + (k + 1) + '">' + (k + 1) + '</button>'; }).join('');
                cams.onclick = function (e) { var b = e.target.closest('[data-cam]'); if (b && !dead) go(+b.getAttribute('data-cam')); };
                stops.push(function () { cams.onclick = null; cams.innerHTML = ''; });
            }
            if (urls.length) go(0); else msg(M_NOFEED);
            stops.push(function () { if (cur) cur(); });
        } else if (t === 'image') {                              // 사진(연안침식) — 30초마다 받아 앞 장과 다를 때만 바꾸고 「받음」 시각이 빛난다
            var img = document.createElement('img'), camN = Math.max(1, parseInt(c.item.cameraCount, 10) || 1), cam = 0, last = '', curU = '', busy = false, got = false, pn = null;
            img.alt = c.name + ' 사진'; img.hidden = true; scr.insertBefore(img, scr.firstChild); msg(M_LOAD);
            var tick = function () {
                if (dead || busy) return;
                busy = true;
                var want = cam;
                fetch(c.prov.imageBaseUrl(c.id, want) + '?' + Date.now(), { cache: 'no-store' })
                    .then(function (r) {
                        var ct = r.headers.get('content-type') || '', when = Date.parse(r.headers.get('X-Photo-Time') || '');   // 찍힌 시각 — 서버가 알려 줄 때만(다른 주소에서 열면 못 읽는다)
                        if (!r.ok || !/^image\//i.test(ct)) throw new Error('사진 아님');
                        return r.arrayBuffer().then(function (b) { return { b: b, ct: ct, when: when }; });
                    })
                    .then(function (o) {
                        if (dead || want !== cam) return;
                        if (got) pt(o.when);
                        var sig = want + ':' + _hash(o.b);
                        if (sig === last) return;                                   // 앞 장과 같은 사진 — 시각도 빛도 그대로 둔다
                        var first = !got, u = URL.createObjectURL(new Blob([o.b], { type: o.ct })), pre = new Image();
                        pre.onload = function () {                                  // 다 받은 뒤에 바꿔 끼운다(받는 동안 칸이 비지 않게)
                            if (dead || want !== cam) { URL.revokeObjectURL(u); return; }
                            var old = curU; curU = u; img.src = u; img.hidden = false; msg(''); last = sig; got = true;
                            if (old) URL.revokeObjectURL(old);
                            pt(o.when); _setTime(scope, _hms() + ' 받음', !first);
                        };
                        pre.onerror = function () { URL.revokeObjectURL(u); if (!dead && !got) msg(M_NOPHOTO); };
                        pre.src = u;
                    })
                    .catch(function () { if (!dead && !got) msg(M_NOPHOTO); })
                    .then(function () { busy = false; });
            };
            if (camN > 1) {
                pn = _nav(scr, function (i, n) { return '카메라 ' + (i + 1) + '/' + n; }, function (k) { cam = k; last = ''; got = false; busy = false; pn.set(k, camN); pt(NaN); msg(M_LOAD); tick(); });
                pn.set(0, camN);
            }
            tick();
            var ptm = setInterval(tick, PHOTO_MS);
            stops.push(function () { clearInterval(ptm); if (curU) URL.revokeObjectURL(curU); });
        } else if (t === 'kma') {                                // 사진(기상청 해상 · 교량) — 가장 최근 한 장. 5분마다 다시 묻고, 새 사진일 때만 바꾼다
            var ki = document.createElement('img'), kLast = '', kBusy = false, kGot = false;
            ki.alt = c.name + ' 사진'; ki.hidden = true; ki.setAttribute('referrerpolicy', 'no-referrer'); scr.insertBefore(ki, scr.firstChild); msg(M_LOAD);
            var kTick = function () {
                if (dead || kBusy) return;
                kBusy = true;
                _kmaFile(c).then(function (o) {
                    if (dead) return;
                    if (!o.file) {                                                  // 기상청이 「지금 사진 없음」 — 밤에 많다. 말풍선도 「안 나옴」 으로(앱과 같음). 사진이 오면 저절로 돌아온다
                        _markDown(c.key, '기상청: 지금 사진 없음');
                        ki.hidden = true; kGot = false; kLast = ''; pt(NaN); msg(M_NOKMA); _setTime(scope, _hms().slice(0, 5) + ' 확인');
                        return;
                    }
                    _markDown(c.key, '');
                    if (o.file === kLast) { pt(o.t); return; }
                    var first = !kGot, pre = new Image();
                    pre.referrerPolicy = 'no-referrer';
                    pre.onload = function () { if (dead) return; ki.src = pre.src; ki.hidden = false; msg(''); kLast = o.file; kGot = true; pt(o.t); _setTime(scope, _hms() + ' 받음', !first); };
                    pre.onerror = function () { if (!dead && !kGot) msg(M_NOPHOTO); };
                    pre.src = KMA + o.file;
                }).catch(function () { if (!dead && !kGot) msg(M_NOPHOTO); }).then(function () { kBusy = false; });
            };
            kTick();
            var ktm = setInterval(kTick, KMA_MS);
            stops.push(function () { clearInterval(ktm); });
        } else if (t === 'seafog') {                             // 해양조사원 — 실시간 영상이 먼저, 안 되면 가장 최근 사진 한 장. 사진인 동안 10분마다 영상을 다시 물어본다(앱 창과 같은 순서)
            var it = c.item, P = c.prov, mode = '', curV = null, si = null, asking = false;
            var photo = function () {                            // 가장 최근 사진 한 장
                if (!si) { si = document.createElement('img'); si.alt = c.name + ' 사진'; si.hidden = true; scr.insertBefore(si, scr.firstChild); }
                fetch('/api/seafog-cctv?obs=' + encodeURIComponent(it.obsName)).then(function (r) { return r.json(); }).then(function (j) {
                    if (dead || mode !== 'photo' || !si) return;
                    var arr = (j && j.ok && j.stations && j.stations[it.obsName]) || [];
                    // 가장 최근 사진 한 장 = 찍힌 시각(imgDt 「YYYY-MM-DD HH:MM」 — 글자 순서가 곧 시각 순서)이 가장 늦은 것. 배열의 차례를 믿지 않는다(앱 cctv4.js 와 같게 · 확-11)
                    var s = arr.length ? arr.reduce(function (a, b) { return String(b.imgDt) > String(a.imgDt) ? b : a; }) : null;
                    if (!s) { if (si.hidden) msg(M_NOPHOTO); return; }
                    if (si.getAttribute('data-uri') === s.uri) return;
                    var first = si.hidden, el = si;
                    el.onload = function () { if (dead || el !== si) return; el.hidden = false; msg(''); pt(Date.parse(String(s.imgDt || '').replace(' ', 'T') + ':00+09:00')); _setTime(scope, _hms() + ' 받음', !first); };
                    el.onerror = function () { if (!dead && el === si && el.hidden) msg(M_NOPHOTO); };
                    el.setAttribute('data-uri', s.uri); el.src = s.uri;
                }).catch(function () { if (!dead && mode === 'photo' && si && si.hidden) msg(M_NOPHOTO); });
            };
            var toPhoto = function () {                          // 영상이 안 된다 → 사진(사진도 없는 곳은 안내). 지도 말풍선도 액자로 바뀐다
                if (dead) return;
                _markPhoto(c.key, true); tag(true);
                if (!it.obsName) { mode = 'none'; _setTime(scope, _hms().slice(0, 5) + ' 확인'); msg(M_NOKHOA); return; }
                mode = 'photo'; if (!si || si.hidden) msg(M_LOAD); photo();
            };
            var live = function () {                             // 영상 주소를 물어보고, 주면 튼다
                if (dead || asking || curV) return;
                asking = true;
                var was = mode;
                var p = (P.liveApi && (it.khoaCode || it.khoaPath)) ? _khoaUrl(P, it) : Promise.resolve(null);
                p.then(function (url) {
                    asking = false;
                    if (dead) return;
                    if (!url) { if (was === 'photo') photo(); else if (was !== 'none') toPhoto(); return; }
                    curV = play(url, function () {
                        mode = 'live'; if (si) { if (si.parentNode) si.parentNode.removeChild(si); si = null; }
                        pt(NaN); msg(''); _markPhoto(c.key, false); tag(false); _setTime(scope, '실시간');
                    }, function () { curV = null; if (was === 'photo') { mode = 'photo'; photo(); } else if (was === 'none') mode = 'none'; else toPhoto(); });
                });
            };
            msg(M_LOAD); live();
            var stm = setInterval(function () { if (mode === 'photo' || mode === 'none') live(); }, KHOA_MS);
            stops.push(function () { clearInterval(stm); if (curV) curV(); if (si) si.onload = si.onerror = null; });
        }
        return function () { dead = true; stops.forEach(function (f) { try { f(); } catch (e) { /* 멈춤 함수 하나가 실패해도 나머지는 멈춘다 */ } }); };
    }

    function _src(c) { return c.link ? '<a href="' + _e(c.link) + '" target="_blank" rel="noopener noreferrer" title="기관 화면을 새 창으로">원본 ↗</a>' : ''; }
    function _downMsg(c) {
        var at = _downAt ? new Date(_downAt) : null, when = at && !isNaN(at) ? _p2(at.getHours()) + ':' + _p2(at.getMinutes()) + ' 확인' : '';
        return '<div class="pcc-msg down"><i class="fa-solid fa-ban big" aria-hidden="true"></i><b>안 나옴</b><small>' + _e(_why(c.key)) + (when ? ' · ' + when : '') + '</small>' +
            '<div class="row">' + B_SWAP + '</div></div>';
    }
    function _unmount(o) { if (o.stop) { try { o.stop(); } catch (e) { /* 이미 멈춘 칸 */ } o.stop = null; } }
    /**
     * 칸에 올린 곳의 상태 — down(안 나옴 안내만) · play · pause.
     * 고장인 곳도 칸에 넣을 수 있다(사용자 2026-12-12 「나-7 가」). 다만 기상청 사진은 칸이 직접 물어보고(밤에 없다가 아침에 온다),
     * 「사진이 멈춘 곳」 은 멈춘 사진을 안내 줄과 함께 보이므로(앱 창과 같음) 둘은 「안 나옴」 칸으로 바꾸지 않는다.
     */
    function _state(c, key, playing) {
        if (_why(key) && c.prov.type !== 'kma' && !_stale[key]) return 'down';
        return playing ? 'play' : 'pause';
    }

    /** 칸 하나를 다시 그린다. st: empty · pick · play · pause · down */
    function _cellRender(cell, i, c, st) {
        var el = cell.el;
        if (!c) {
            el.innerHTML = '<header class="pcc-ch"><span class="pcc-no">' + (i + 1) + '</span><span class="pcc-rg">' + (st === 'pick' ? '지도에서 고르는 중…' : '빈 칸') + '</span></header>' +
                '<div class="pcc-scr"><button type="button" class="pcc-msg" data-act="pick">' + (st === 'pick'
                    ? '<i class="fa-solid fa-location-crosshairs big" aria-hidden="true"></i><b>지도에서 고르는 중…</b><small>오른쪽 지도에서 CCTV 를 누르세요 · 그만두려면 Esc 또는 이 칸을 다시 누르기</small>'
                    : '<i class="fa-solid fa-plus big" aria-hidden="true"></i><span>빈 칸 — 눌러서 지도에서 CCTV 고르기</span>') + '</button></div>';
            return;
        }
        el.innerHTML =
            '<header class="pcc-ch"><span class="pcc-no">' + (i + 1) + '</span><span class="pcc-cams" data-cams></span><b class="pcc-nm" title="' + _e(_nm(c)) + '">' + _e(_nm(c)) + '</b><span class="pcc-rg">' + _e(c.sub) + '</span>' + _tag(c) +   // [1][2] 는 번호 바로 뒤 — 오른쪽에 두면 작은 칸에서 마우스 올림 단추에 가린다
              '<span class="pcc-cb">' +
                '<button type="button" data-act="locate" title="지도에서 위치 보기" aria-label="지도에서 위치 보기"><i class="fa-solid fa-location-dot" aria-hidden="true"></i></button>' +
                '<button type="button" data-act="swap" title="이 칸에 다른 곳 고르기" aria-label="이 칸에 다른 곳 고르기"><i class="fa-solid fa-right-left" aria-hidden="true"></i></button>' +
                '<button type="button" data-act="solo" title="크게 보기" aria-label="크게 보기"><i class="fa-solid fa-expand" aria-hidden="true"></i></button>' +
                '<button type="button" data-act="clear" title="칸 비우기" aria-label="칸 비우기"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>' +
              '</span></header>' +
            '<div class="pcc-scr" data-scr></div>' +
            '<footer class="pcc-cf"><span class="org">' + _e(c.org) + '</span>' + _src(c) + '<span class="tm" data-tm></span></footer>';
        var scr = el.querySelector('[data-scr]');
        var orgChip = '<span class="pcc-chip org">' + _e(c.org) + '</span>';   // 작은 칸(아랫줄이 없는 칸)의 출처 — 재생 중이 아닐 때(멈춤 · 안 나옴)도 늘 붙인다
        if (st === 'down') scr.innerHTML = _downMsg(c) + orgChip;
        else if (st === 'pause') scr.innerHTML = '<div class="pcc-msg">' + M_PAUSE + '</div>' + orgChip;
        else {
            scr.insertAdjacentHTML('beforeend', orgChip + '<span class="pcc-chip tm" data-tm></span>');
            cell.stop = _mount(scr, c, el);
        }
    }

    // ── 맞추기: 상태(S)대로 화면을 고친다. 바뀐 칸만 다시 그린다(다른 칸의 영상이 끊기지 않게) ──
    function _sync() {
        if (!_built) return;
        var n = _n(), live = _live(), i, seen = {};
        for (i = 0; i < MAX; i++) {                              // 같은 곳이 두 칸에 있으면 뒤의 것을 비운다(숨겨 둔 칸에 남은 것 포함). 목록에서 없어진 곳도 비운다
            if (!S.slots[i]) continue;
            if (seen[S.slots[i]] || !_byKey[S.slots[i]]) S.slots[i] = ''; else seen[S.slots[i]] = 1;
        }
        if (S.pick >= n) { S.pick = -1; S.replace = false; }
        if (S.solo >= 0 && (S.solo >= n || !S.slots[S.solo])) S.solo = -1;
        _q('[data-wall]').className = 'pcc-wall l' + S.layout;
        _root.classList.toggle('start', !S.layout);             // 아직 칸 수를 고르지 않았다 → 가운데에 「몇 칸으로 볼까요?」
        _root.classList.toggle('solo', S.solo >= 0);
        _root.classList.toggle('fold', S.fold);
        for (i = 0; i < MAX; i++) {
            var cell = _cells[i], key = S.slots[i] || '', c = key ? _byKey[key] : null, vis = i < n;
            var st = !vis ? 'off' : !c ? (S.pick === i ? 'pick' : 'empty') : _state(c, key, live && S.solo < 0);
            var sig = st + '|' + key + '|' + cell.retry + (_stale[key] ? '|s' : '');   // 멈춘 사진 안내는 고장 목록이 온 뒤에야 알 수 있다 → 오면 다시 그린다
            cell.el.hidden = !vis;
            if (sig !== cell.sig) {
                _unmount(cell); cell.sig = sig;
                if (vis) _cellRender(cell, i, c, st); else cell.el.innerHTML = '';
            }
            cell.el.classList.toggle('pick', S.pick === i);
            cell.el.classList.toggle('empty', !c);
        }
        _syncSolo(n, live); _syncBar(); _syncStrip(); _bubbles();
    }
    function _syncSolo(n, live) {
        var box = _q('[data-solo]'), key = S.solo >= 0 ? S.slots[S.solo] : '', c = key ? _byKey[key] : null;
        var st = !c ? '' : _state(c, key, live), sig = c ? S.solo + '|' + key + '|' + st + '|' + _solo.retry + (_stale[key] ? '|s' : '') : '';
        if (sig !== _solo.sig) {
            _unmount(_solo); _solo.sig = sig;
            var sh = _q('[data-sh]'), scr = _q('[data-sscr]');
            sh.innerHTML = ''; scr.innerHTML = '';
            if (c) {
                box.setAttribute('data-i', S.solo);
                sh.innerHTML = '<span class="pcc-no">' + (S.solo + 1) + '</span><b class="pcc-nm">' + _e(_nm(c)) + '</b><span class="pcc-rg">' + _e(c.sub) + '</span>' + _tag(c) + '<span class="pcc-cams" data-cams></span>' +
                    '<span class="org">' + _e(c.org) + '</span>' + _src(c) + '<span class="tm" data-tm></span><span class="pcc-gap"></span>' +
                    '<button type="button" class="pcx-btn" data-act="prev">‹ 이전 칸</button><button type="button" class="pcx-btn" data-act="next">다음 칸 ›</button>' +
                    '<button type="button" class="pcx-btn" data-act="grid">격자로 돌아가기 <kbd>Esc</kbd></button>';
                if (st === 'down') scr.innerHTML = _downMsg(c);
                else if (st === 'pause') scr.innerHTML = '<div class="pcc-msg">' + M_PAUSE + '</div>';
                else _solo.stop = _mount(scr, c, box);
            }
        }
        var th = '';
        if (c) for (var i = 0; i < n; i++) {
            var o = S.slots[i] ? _byKey[S.slots[i]] : null; if (!o) continue;
            th += '<button type="button" class="pcc-thumb' + (i === S.solo ? ' on' : '') + '" data-act="sologo" data-i="' + i + '"' + (i === S.solo ? ' aria-current="true"' : '') + '><b>' + _e(_nm(o)) + '</b><small>' + _e(o.sub) + '</small>' +
                '<span class="st">' + (i === S.solo ? '크게 보는 중' : '<i class="fa-solid fa-pause" aria-hidden="true"></i> 멈춤') + '</span><span class="pcc-no">' + (i + 1) + '</span></button>';
        }
        _q('[data-th]').innerHTML = th;
    }
    function _syncBar() {
        var val = { type: S.type, sea: S.sea, layout: S.layout };
        var bs = _root.querySelectorAll('[data-seg] button');
        for (var i = 0; i < bs.length; i++) {
            var on = bs[i].getAttribute('data-v') === val[bs[i].parentNode.getAttribute('data-seg')];
            bs[i].classList.toggle('on', on); bs[i].setAttribute('aria-pressed', on ? 'true' : 'false');
        }
        // 배치를 줄여 숨겨 둔 곳(확-10 가) — 아래 줄에는 한 문장만 두기로 해서(나-11) 「배치」 단추 바로 앞에 알린다
        var hid = _hidden(), hb = _q('[data-hid]');
        hb.hidden = !hid; if (hid) hb.textContent = hid + '곳 숨겨 둠';
        _q('[data-act="save"]').disabled = !S.layout;
        var all = _data().length, m = 0;
        if (S.type !== 'all' || S.sea !== 'all') { _data().forEach(function (c) { if (_match(c)) m++; }); _q('[data-cnt]').textContent = '전국 ' + all + '곳 가운데 ' + m + '곳'; }
        else _q('[data-cnt]').textContent = '전국 ' + all + '곳';
    }
    function _syncStrip() {
        var st = _q('[data-strip]'), tx = _q('[data-striptx]'), stop = st.querySelector('[data-act="pickstop"]');
        if (S.pick >= 0) {
            st.hidden = false; st.classList.remove('note'); stop.hidden = false;
            tx.textContent = _noteTx || (NUM.charAt(S.pick) + ' 번 칸' + (S.replace ? '을 바꿀' : '에 넣을') + ' CCTV 를 누르세요');
        } else if (_noteTx) { st.hidden = false; st.classList.add('note'); stop.hidden = true; tx.textContent = _noteTx; }
        else st.hidden = true;
    }
    /** 지도 위 띠에 잠깐(3.5초) 뜨는 알림. 예: _note('이미 2번 칸에 나오고 있습니다') */
    function _note(text) {
        _noteTx = text; clearTimeout(_noteT);
        _noteT = setTimeout(function () { _noteTx = ''; if (_built) _syncStrip(); }, 3500);
        _syncStrip();
    }
    function _hit(i) {
        var el = _cells[i].el; el.classList.add('hit');
        setTimeout(function () { el.classList.remove('hit'); }, 1500);
    }

    // ── 하는 일 ──────────────────────────────────────────────────────────
    /** 칸 i 에 넣을 곳을 지도에서 고르기 시작한다(같은 칸을 다시 누르면 그만둔다). 지도가 접혀 있으면 편다. */
    function _pick(i) {
        if (S.pick === i) { S.pick = -1; S.replace = false; }
        else { S.pick = i; S.replace = !!S.slots[i]; S.solo = -1; if (S.fold) { S.fold = false; setTimeout(_ensureMap, 30); } }
        _sync();
    }
    /** 말풍선에서 고른 곳을 칸에 넣는다 — 고르는 중인 칸, 없으면 가장 앞 빈 칸(확-5 가). 빈 칸을 눌러 시작했으면 다음 빈 칸으로 이어 간다. */
    function _put(c) {
        if (!S.layout) { _note('먼저 가운데에서 몇 칸으로 볼지 골라 주세요'); return; }
        var n = _n(), need = _keys(c).filter(function (k) { var a = S.slots.indexOf(k); return a < 0 || a >= n; });   // 아직 보이는 칸에 없는 카메라
        if (!need.length) { var at = S.slots.indexOf(c.key); _note('이미 ' + (at + 1) + '번 칸에 나오고 있습니다'); _hit(at); return; }
        var i = S.pick >= 0 ? S.pick : _firstEmpty();
        if (i < 0) { _note('빈 칸이 없습니다 — 칸을 비우거나 칸 머리의 [바꾸기] 단추를 누르세요'); return; }
        var left = 0;
        need.forEach(function (k, x) {                           // 카메라가 2대면 둘째는 다음 빈 칸에 저절로 들어간다(C-1 나)
            var j = x === 0 ? i : _firstEmpty();
            if (j < 0) { left++; return; }
            var at = S.slots.indexOf(k); if (at >= n) S.slots[at] = '';   // 숨겨 둔 칸에 있던 것이면 그 자리에서 꺼내 온다
            S.slots[j] = k;
        });
        if (left) _note('빈 칸이 모자라 카메라 ' + left + '대는 넣지 못했습니다 — 칸을 늘리거나 비운 뒤 다시 누르세요');
        if (S.pick >= 0) { S.pick = S.replace ? -1 : _firstEmpty(); S.replace = false; }
        _sync();
    }
    /** 배치를 고른다(처음 고르기 화면의 카드 · 위쪽 「배치」 단추). 줄여서 숨겨지는 곳이 생기면 잠깐 알린다. */
    function _setLayout(v) {
        if (!_lay(v) || S.layout === v) return;
        var before = _hidden();
        S.layout = v;
        _sync();
        var hid = _hidden();
        if (hid > before) _note(hid + '곳은 숨겨 두었습니다 — 배치를 늘리면 다시 나옵니다');
        setTimeout(_ensureMap, 30);
    }
    function _soloStep(d) {
        var n = _n(), i = S.solo;
        for (var k = 0; k < n; k++) { i = (i + d + n) % n; if (S.slots[i]) break; }
        S.solo = i; _sync();
    }
    function _click(e) {
        var b = e.target.closest('[data-act], [data-seg] button');
        if (!b || !_root.contains(b)) return;
        var seg = b.parentNode.getAttribute && b.parentNode.getAttribute('data-seg');
        if (seg) {
            var v = b.getAttribute('data-v');
            if (seg === 'layout') { _setLayout(v); return; }
            if (S[seg] === v) return;
            S[seg] = v; _sync();                                 // 유형 · 해역은 지도의 말풍선만 거른다(사용자 2026-12-12 「확-6 다」). 칸은 그대로
            var m = _points().filter(function (q) { return _match(q.f.c); });
            if (m.length) { if (S.fold) return; _ensureMap(); _fit(m, true); } else _note('고른 유형 · 해역에 CCTV 가 없습니다');
            return;
        }
        var act = b.getAttribute('data-act'), host = b.closest('[data-i]'), i = host ? +host.getAttribute('data-i') : -1;
        if (act === 'pick') _pick(i);
        else if (act === 'start') _setLayout(b.getAttribute('data-v'));
        else if (act === 'pickstop') { S.pick = -1; S.replace = false; _sync(); }
        else if (act === 'swap') { if (i >= 0) { S.pick = -1; _pick(i); } }
        else if (act === 'clear') { if (i >= 0) { S.slots[i] = ''; if (S.pick === i) { S.replace = false; } _sync(); } }
        else if (act === 'solo' || act === 'sologo') { if (i >= 0 && S.slots[i]) { S.solo = i; S.pick = -1; S.replace = false; _sync(); } }
        else if (act === 'grid') { S.solo = -1; _sync(); }
        else if (act === 'prev') _soloStep(-1);
        else if (act === 'next') _soloStep(1);
        else if (act === 'retry') { if (S.solo >= 0) _solo.retry++; else if (i >= 0) _cells[i].retry++; _sync(); }
        else if (act === 'locate') { if (i >= 0 && S.slots[i]) _locate(_byKey[S.slots[i]]); }
        else if (act === 'save') {
            if (!S.layout) return;
            var ok = _save(), tx = _q('[data-savetx]');
            b.classList.toggle('ok', ok); tx.textContent = ok ? '저장했습니다' : '저장하지 못했습니다';
            clearTimeout(_saveT); _saveT = setTimeout(function () { b.classList.remove('ok'); tx.textContent = '배치 저장'; }, 2200);
        }
        else if (act === 'fold') { S.fold = !S.fold; if (S.fold) { S.pick = -1; S.replace = false; } _sync(); setTimeout(_ensureMap, 30); }
        else if (act === 'home') _home(true);
        else if (act === 'find') _findOpen(!_find.open);
        else if (act === 'findx') _findOpen(false);
        else if (act === 'findgo') { var h = _find.hits[+b.getAttribute('data-k')]; if (h) _findGo(h); }
    }

    // ── 이름 검색(사용자 2026-12-13 C-6 「나. 넣음」 · 시안 1) ─────────────────────
    /** 찾는 말을 맞추기 쉬운 꼴로 — 띄어쓰기를 없애고 영문은 소문자. 예: _fnorm('해운대 해수욕장') → '해운대해수욕장' */
    function _fnorm(t) { return String(t || '').replace(/\s+/g, '').toLowerCase(); }
    /** 검색 칸을 열거나 닫는다. 열면 글자 칸에 바로 쓸 수 있다. 지도가 접혀 있으면 편다. @param {boolean} on */
    function _findOpen(on) {
        _find.open = !!on;
        if (on && S.fold) { S.fold = false; _sync(); setTimeout(_ensureMap, 30); }
        var box = _q('[data-find]'), q = _q('[data-findq]'), bt = _q('[data-act="find"]');
        box.hidden = !on; bt.classList.toggle('on', !!on); bt.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (on) { q.value = ''; _find.sel = 0; _findDraw(); q.focus(); } else { _find.hits = []; q.setAttribute('aria-expanded', 'false'); }
    }
    /**
     * 글자에 맞는 곳을 찾아 목록을 그린다 — 이름이나 지역(sub)에 그 글자가 들어 있으면 맞음. 이름이 그 글자로 시작하는 곳이 먼저, 그다음 이름 짧은 순. 많아도 8곳까지만.
     * 예: '해운' → 해운대해수욕장 · 해운대 미포항 … (지도의 유형 · 해역 거르기와 관계없이 전국에서 찾는다)
     */
    function _findDraw() {
        var q = _fnorm(_q('[data-findq]').value), list = _q('[data-findlist]'), ft = _q('[data-findft]'), inp = _q('[data-findq]');
        var all = q ? _data().filter(function (c) { return _fnorm(c.name).indexOf(q) >= 0 || _fnorm(c.sub).indexOf(q) >= 0; }) : [];
        all.sort(function (a, b) { var sa = _fnorm(a.name).indexOf(q) === 0 ? 0 : 1, sb = _fnorm(b.name).indexOf(q) === 0 ? 0 : 1; return sa - sb || a.name.length - b.name.length; });
        _find.hits = all.slice(0, 8); if (_find.sel >= _find.hits.length) _find.sel = 0;
        list.innerHTML = _find.hits.map(function (c, k) {
            var ph = _isPhoto(c), why = _why(c.key);
            return '<button type="button" role="option" class="pcc-find-it' + (k === _find.sel ? ' sel' : '') + '" data-act="findgo" data-k="' + k + '" aria-selected="' + (k === _find.sel) + '">' +
                (why ? I_DOWN : ph ? I_PHOTO : I_VIDEO) + '<b>' + _e(c.name) + '</b><small>' + _e(c.sub || c.org) + '</small>' +
                '<span class="pcc-find-tg">' + (why ? '안 나옴' : KIND[ph ? 'photo' : 'live']) + (c.cams > 1 ? ' · 카메라 ' + c.cams : '') + '</span></button>';
        }).join('');
        inp.setAttribute('aria-expanded', _find.hits.length ? 'true' : 'false');
        ft.textContent = !q ? '이름이나 지역을 쓰면 맞는 곳이 여기에 나옵니다' : !all.length ? '맞는 CCTV 가 없습니다' :
            '↑↓ 로 고르고 Enter · ' + all.length + '곳' + (all.length > _find.hits.length ? ' 가운데 ' + _find.hits.length + '곳만 보입니다 — 더 자세히 써 주세요' : '');
    }
    /** 찾은 곳을 고른다 — 검색 칸을 닫고, 지도를 그곳으로 옮겨 밝힌 뒤, 말풍선을 누른 것과 같이 칸에 넣는다(_put). */
    function _findGo(c) { _findOpen(false); _locate(c); _put(c); }

    // ── 지도 ─────────────────────────────────────────────────────────────
    function _points() {
        if (_pts) return _pts;
        _pts = _data().map(function (c) {
            var xy = ol.proj.fromLonLat([c.lon, c.lat]);
            // 앱의 묶음 함수는 f.get('name') · 'providerKey' · 'cctvId' 를 읽는다(대표 이름은 영상인 곳 가운데 가장 짧은 것)
            return { x: xy[0], y: xy[1], f: { c: c, get: function (k) { return k === 'providerKey' ? c.pk : k === 'cctvId' ? c.id : c[k]; } } };
        });
        return _pts;
    }
    /** 지금 지도에 보일 곳 — 고른 유형 · 해역에 드는 곳 + 칸에 올라가 있는 곳(걸러져도 번호가 보여야 한다). */
    function _shown() {
        var n = _n(), on = {}, i;
        for (i = 0; i < n; i++) if (S.slots[i]) on[S.slots[i].split('#')[0]] = 1;   // 카메라별 칸(「…#2」)은 그곳 말풍선으로
        return _points().filter(function (p) { return on[p.f.c.key] || _match(p.f.c); });
    }
    /** 앱의 고리(window.oceanCctv.pc)가 없을 때만 쓰는 같은 규칙의 묶음 — 첫 지점에서 가로 120 · 세로 40 화면점 안이면 한 묶음, 대표는 영상인 곳 가운데 가장 짧은 이름. */
    function _group(pts, res) {
        var gx = 120 * res, gy = 40 * res, out = [];
        pts.forEach(function (p) {
            for (var k = 0; k < out.length; k++) if (Math.abs(out[k].x - p.x) < gx && Math.abs(out[k].y - p.y) < gy) { out[k].items.push(p); return; }
            out.push({ x: p.x, y: p.y, items: [p] });
        });
        out.forEach(function (g) {
            var vids = g.items.filter(function (p) { return !_isPhoto(p.f.c); }), pool = vids.length ? vids : g.items;
            g.rep = pool[0]; pool.forEach(function (p) { if (p.f.c.name.length < g.rep.f.c.name.length) g.rep = p; });
        });
        return out;
    }
    function _fit(pts, anim) {
        if (!_map || !pts.length) return;
        var ext = ol.extent.boundingExtent(pts.map(function (p) { return [p.x, p.y]; }));
        _map.getView().fit(ext, { padding: [52, 68, 40, 68], maxZoom: 13, duration: anim ? _dur(350) : 0 });   // 양옆 68 = 말풍선 반 폭(59)이 잘리지 않게
    }
    function _home(anim) {
        if (!_map) return;
        _fit(_points(), anim);
        if (!anim) _homeZoom = _map.getView().getZoom();
    }
    function _ensureMap() {
        if (!_built || !_on || S.fold || typeof ol === 'undefined') return;
        if (_map) { _map.updateSize(); return; }
        var layers = [];
        try { var k = window.oceanCreateKhoaLayer('BASEMAP_RLTMCOAST3857'); layers.push(new ol.layer.Tile({ source: k.getSource(), className: 'pcx-base' })); } catch (e) { /* 배경지도 없이 말풍선만 */ }
        _map = new ol.Map({ target: 'pcc-map', layers: layers, view: new ol.View({ center: ol.proj.fromLonLat([128.25, 35.55]), zoom: 6.2, minZoom: 5, maxZoom: 15 }),
            controls: ol.control.defaults.defaults({ zoom: true, rotate: false, attribution: false }).extend([new ol.control.Attribution({ collapsible: false })]) });
        _home(false);
        _map.on('moveend', _bubbles);
        _map.on('movestart', _tipHide);
        _bubbles();
    }
    function _bubblesSoon() { clearTimeout(_bubT); _bubT = setTimeout(function () { if (_built && _on) _bubbles(); }, 80); }
    /**
     * 지도 말풍선을 지금 축척에 맞게 다시 올린다. 묶는 규칙과 모양은 앱의 것(ocean_cctv.js _cctvRefresh · _grpBubble)을 그대로 따른다:
     * 「○○ 외 N」 묶음(대표 = 영상인 곳 가운데 가장 짧은 이름) · 한 곳도 남색 알약 · 사진은 액자 그림(묶음은 모두 사진일 때만) ·
     * 즐겨찾기는 노란 카메라 · 노란 이름(즐겨찾기끼리 따로 묶는다) · 안 나옴은 빨간 테두리(묶음은 모두 안 나올 때만).
     * 상황실이 덧붙이는 것은 칸 번호(하늘색 테두리) 하나. 화면 밖의 것은 만들지 않는다.
     */
    function _bubbles() {
        if (!_map || S.fold) return;
        var view = _map.getView(), res = view.getResolution(), z = view.getZoom(), size = _map.getSize();
        if (!res || !size) return;
        _ovs.forEach(function (o) { _map.removeOverlay(o); }); _ovs = [];
        _tipHide();
        var hb = _q('[data-act="home"]'); if (hb) hb.disabled = !(z > _homeZoom + 0.25);
        var G = window.oceanCctv && window.oceanCctv.pc, grp = (G && typeof G.group === 'function') ? G.group : _group, n = _n(), groups = [], rest = [], favs = [];
        _shown().forEach(function (p) { (_fav(p.f.c) ? favs : rest).push(p); });
        var add = function (pts, fav) {
            if (!pts.length) return;
            var gs = z >= NOGROUP_ZOOM ? pts.map(function (p) { return { x: p.x, y: p.y, items: [p], rep: p }; }) : grp(pts, res);
            gs.forEach(function (g) { g.fav = fav; groups.push(g); });
        };
        add(rest, false); add(favs, true);                       // 즐겨찾기를 마지막에 올려 묶음 위에 둔다(앱과 같음)
        var ext = ol.extent.buffer(view.calculateExtent(size), 130 * res);
        groups.forEach(function (g) {
            if (!ol.extent.containsCoordinate(ext, [g.x, g.y])) return;
            var items = g.items.map(function (p) { return p.f.c; }), c0 = g.rep.f.c, single = items.length === 1, on = [], hi = false, allDown = true, allPhoto = true;
            items.forEach(function (c) {
                _keys(c).forEach(function (k) { var at = S.slots.indexOf(k); if (at >= 0 && at < n) on.push(at + 1); });
                if (!_why(c.key)) allDown = false;
                if (!_isPhoto(c)) allPhoto = false;
                if (c.key === _hiKey) hi = true;
            });
            on.sort(function (a, b) { return a - b; });
            var el = document.createElement('button'); el.type = 'button';
            el.className = 'pcc-bub' + (single ? ' one' : '') + (g.fav && !allDown ? ' fav' : '') + (allDown ? ' down' : '') + (on.length ? ' on' : '') + (hi ? ' hi' : '');
            el.innerHTML = (on.length ? '<span class="n">' + on.join('·') + '</span>' : '') + (allDown ? I_DOWN : allPhoto ? I_PHOTO : I_VIDEO) + '<b>' + _e(c0.name) + '</b>' + (single ? '' : '<em>외 ' + (items.length - 1) + '</em>');
            el.setAttribute('aria-label', single ? c0.name + ' · ' + c0.sub + ' · ' + (allDown ? '안 나옴' : KIND[_isPhoto(c0) ? 'photo' : 'live']) : c0.name + ' 외 ' + (items.length - 1) + '곳 묶음 — 누르면 확대');
            var tip = function () { _tip(el, items, c0, on); };
            el.addEventListener('mouseenter', tip); el.addEventListener('focus', tip);
            el.addEventListener('mouseleave', _tipHide); el.addEventListener('blur', _tipHide);
            el.addEventListener('click', function () {
                if (single) { _put(c0); return; }
                var gx = ol.extent.boundingExtent(g.items.map(function (p) { return [p.x, p.y]; }));
                view.fit(gx, { padding: [70, 60, 60, 60], maxZoom: 15, duration: _dur(350) });      // 앱과 같이 — 묶음이 다 보이게 확대
            });
            var ov = new ol.Overlay({ element: el, position: [g.x, g.y], positioning: 'bottom-center', offset: [0, -6], stopEvent: true });
            _map.addOverlay(ov); _ovs.push(ov);
        });
    }
    /** 말풍선에 마우스를 올리면 뜨는 작은 창 — 이름 · 지역 · 기관 · 유형 + 누르면 어떻게 되는지 */
    function _tip(el, items, c0, on) {
        var tip = _q('[data-tip]'), box = _q('.pcc-mapbox'); if (!tip || !box) return;
        var html, act;
        if (items.length > 1) {
            html = '<b>' + _e(c0.name) + ' 외 ' + (items.length - 1) + '</b><small>이 묶음에 ' + items.length + '곳' + (on.length ? ' · 칸에 올라간 곳 ' + on.length : '') + '</small>';
            act = '누르면 이 묶음이 펼쳐지게 확대됩니다';
        } else {
            html = '<b>' + _e(c0.name) + '</b><small>' + _e(c0.sub) + ' · ' + _e(c0.org) + ' · ' + KIND[_isPhoto(c0) ? 'photo' : 'live'] + '</small>';
            var t = S.pick >= 0 ? S.pick : _firstEmpty(), why = _why(c0.key);
            if (!S.layout) act = '먼저 가운데에서 몇 칸으로 볼지 골라 주세요';
            else if (on.length) act = '이미 ' + on[0] + '번 칸에 나오고 있습니다';
            else if (why) act = '지금 안 나오는 곳입니다(' + why + ')' + (t >= 0 ? ' — 누르면 ' + (t + 1) + '번 칸에 들어갑니다' : '');
            else act = t >= 0 ? '누르면 ' + (t + 1) + '번 칸에 들어갑니다' : '빈 칸이 없습니다';
        }
        tip.innerHTML = html + '<em>' + _e(act) + '</em>';
        tip.hidden = false;
        var r = el.getBoundingClientRect(), b = box.getBoundingClientRect(), tw = tip.offsetWidth, thh = tip.offsetHeight;
        var left = Math.max(6, Math.min(b.width - tw - 6, r.left - b.left + r.width / 2 - tw / 2));
        var top = r.bottom - b.top + 12; if (top + thh > b.height - 6) top = r.top - b.top - thh - 6;
        tip.style.left = left + 'px'; tip.style.top = Math.max(6, top) + 'px';
    }
    function _tipHide() { if (!_built) return; var t = _q('[data-tip]'); if (t) t.hidden = true; }
    /** 칸 머리의 [위치 보기] — 지도를 펴고 그곳으로 옮긴 뒤 말풍선을 3초 밝힌다. */
    function _locate(c) {
        if (!c) return;
        if (S.fold) { S.fold = false; _sync(); }
        setTimeout(function () {
            _ensureMap(); if (!_map) return;
            _hiKey = c.key.split('#')[0]; clearTimeout(_hiT);
            _hiT = setTimeout(function () { _hiKey = ''; _bubbles(); }, 3000);
            var v = _map.getView();
            v.animate({ center: ol.proj.fromLonLat([c.lon, c.lat]), zoom: Math.max(v.getZoom(), 12), duration: _dur(350) });
            _bubbles();
        }, 40);
    }

    // ── 켜고 끄기 ─────────────────────────────────────────────────────────
    // ── 관리자 잠금(사용자 2026-12-14 「cctv 부분의 경우는 부하를 많이 줄 수 있으니, 해당 탭의 사용은 비활성화 해놓고 관리자만 비밀번호를 치고 접속할 수 있도록」) ──
    //   관리자 열쇠(admin/admin.js 가 로그인 때 저장하는 'seagnal_admin_token')가 이 브라우저에 없으면 상황실을 만들지 않고(영상 · 사진을 하나도 받지 않는다)
    //   비밀번호 칸만 보인다. 비밀번호는 서버 POST /api/admin/login 이 확인한다(관리자 화면 로그인과 같은 곳 · 같은 30일 열쇠).
    //   ⚠ 이 잠금은 PC 화면의 이 탭만 막는다 — 휴대폰 화면의 CCTV(앱 지도) 와 서버 중계 주소 자체는 그대로 열려 있다.
    var ADMIN_KEY = 'seagnal_admin_token', _locked = false, _lockEl = null;
    /** 이 브라우저에 관리자 열쇠가 있나. 예: 관리자 화면에 한 번 로그인한 PC → true */
    function _adminOk() { try { return !!(localStorage.getItem(ADMIN_KEY) || sessionStorage.getItem(ADMIN_KEY)); } catch (e) { return false; } }
    /** 잠금 화면을 (처음이면 만들고) 띄운다. */
    function _lockShow() {
        if (!_lockEl) {
            _lockEl = document.createElement('div');
            _lockEl.id = 'pcx-cctv-lock'; _lockEl.setAttribute('role', 'region'); _lockEl.setAttribute('aria-label', 'CCTV 상황실 잠금');
            _lockEl.innerHTML = '<form class="pcl-box" data-lockf><i class="fa-solid fa-lock pcl-ico" aria-hidden="true"></i><h2>CCTV 상황실은 관리자만 열 수 있습니다</h2>' +
                '<p>영상을 여러 개 한꺼번에 틀면 서버에 부담이 커서 잠가 두었습니다. 관리자 비밀번호를 넣어 주세요.</p>' +
                '<div class="pcl-row"><input type="password" data-lockpw autocomplete="current-password" placeholder="관리자 비밀번호" aria-label="관리자 비밀번호">' +
                '<button type="submit" class="pcx-btn" data-lockgo>열기</button></div><p class="pcl-msg" data-lockmsg role="status"></p>' +
                '<small>한 번 열면 이 PC 의 이 브라우저에서 30일 동안 다시 묻지 않습니다(관리자 화면 로그인과 같습니다).</small></form>';
            document.body.appendChild(_lockEl);
            _lockEl.querySelector('[data-lockf]').addEventListener('submit', function (e) { e.preventDefault(); _lockTry(); });
        }
        _lockEl.querySelector('[data-lockmsg]').textContent = '';
        document.body.classList.add('pcx-cctv-lock');
        setTimeout(function () { var i = _lockEl.querySelector('[data-lockpw]'); if (i) i.focus(); }, 30);
    }
    /** 넣은 비밀번호를 서버에 확인받는다. 맞으면 열쇠를 저장하고 상황실을 연다. */
    function _lockTry() {
        var pw = _lockEl.querySelector('[data-lockpw]'), msg = _lockEl.querySelector('[data-lockmsg]'), go = _lockEl.querySelector('[data-lockgo]');
        if (!pw.value) { msg.textContent = '비밀번호를 넣어 주세요'; return; }
        go.disabled = true; msg.textContent = '확인하는 중…';
        fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw.value, longTerm: true }) })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (d) {
                go.disabled = false; pw.value = '';
                if (!d || !d.token) { msg.textContent = '비밀번호가 맞지 않습니다'; pw.focus(); return; }
                // 관리자 화면(admin/admin.js)과 같은 곳 · 같은 방식으로 저장한다 — 그 파일의 함수가 있으면 그것을 쓴다(로그인 상태 알림까지 같이)
                if (typeof window.saveAdminToken === 'function') window.saveAdminToken(d.token, true); else { try { localStorage.setItem(ADMIN_KEY, d.token); } catch (e) { /* 저장 못 하면 이번만 연다 */ } }
                if (typeof window.setAdminAuthState === 'function') window.setAdminAuthState(true);
                _lockHide(); _open();
            })
            .catch(function () { go.disabled = false; msg.textContent = '서버와 통신할 수 없습니다. 잠시 뒤 다시 해 주세요'; });
    }
    function _lockHide() { _locked = false; _on = false; document.body.classList.remove('pcx-cctv-lock', 'pcx-cctv-on'); if (window.PcShell) window.PcShell.sync(); }

    function show() {
        if (!document.body.classList.contains('pc-mode')) return;
        if (!_adminOk()) {                                       // 잠금 — 상황실을 만들지도, 아무것도 받지도 않는다
            _locked = true; _on = true; _tabAtShow = document.body.getAttribute('data-active-tab') || '';
            document.body.classList.add('pcx-cctv-on');
            _lockShow();
            if (window.PcShell) window.PcShell.sync();
            return;
        }
        _open();
    }
    function _open() {
        if (!_built) { _build(); _load(); }                      // 저장해 둔 배치가 있으면 그 배치로 바로 연다. 없으면 「몇 칸으로 볼까요?」
        _on = true; _tabAtShow = document.body.getAttribute('data-active-tab') || '';
        document.body.classList.add('pcx-cctv-on');
        if (window.PcShell) window.PcShell.sync();
        _timers(); _status(); _sync();
        setTimeout(_ensureMap, 30);
    }
    function hide() {
        if (!_on) return;
        if (_locked) { _lockHide(); return; }
        _on = false; S.pick = -1; S.replace = false;
        document.body.classList.remove('pcx-cctv-on');
        _timers(); _sync();                                      // 보이지 않으면 모든 칸을 멈춘다(끼워 넣은 화면 · 영상 · 사진 받기를 뗀다 — 확-9 가)
        if (window.PcShell) window.PcShell.sync();
    }
    document.addEventListener('DOMContentLoaded', function () {
        new MutationObserver(function () {
            if (!_on) return;
            if (!document.body.classList.contains('pc-mode') || (document.body.getAttribute('data-active-tab') || '') !== _tabAtShow) hide();
        }).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-active-tab'] });
    });
    document.addEventListener('visibilitychange', function () { if (_on && !_locked) { _timers(); if (!document.hidden) _status(); _sync(); } });   // 창이 가려지면 멈추고, 돌아오면 다시
    window.addEventListener('resize', function () { if (_on && !_locked && _map) setTimeout(function () { _map.updateSize(); _bubbles(); }, 50); });

    window.PcCctv = { show: show, hide: hide, isOn: function () { return _on; } };
})();
