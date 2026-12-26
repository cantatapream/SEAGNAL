/**
 * 파일: client/js/onboarding/zone_setup.js
 *
 * 역할: 앱을 처음 켠 사람이 **관심 해역을 고르는 화면**입니다.
 *       ①"설정해보세요" 안내 → ②어느 바다인지 고르기(동해·서해·남해·제주)
 *       → ③고른 바다마다 지도에서 구역을 눌러 고르기 → ④설정에 저장.
 *       → ⑤「관심해역을 설정했습니다」 안내 + 푸시 알림 대상이 「모든 해역」이면 「관심 해역만 받을까요?」 묻기(2026-12-10).
 *       ③에는 그 바다의 특보구역을 한 번에 다 고르는 「모든 특보구역 선택」 단추가 있다(2026-12-10).
 *       그리고 앱을 열 때 기기마다 한 번, 관심해역을 정해 둔 기기의 알림 대상이 「모든 해역」이면
 *       「관심 해역」으로 바꾸고 안내 창을 띄운다(_migratePushTargetOnce, 2026-12-10).
 *
 * [연계]
 *  - 사용파일 : js/core/config.js (SEA_REGIONS · SUB_REGION_ZONES — 바다/구역 목록)
 *               js/ocean-map/map/ocean_map.js (oceanCreateKhoaLayer — 배경 바다지도)
 *               js/settings/settings.js (UserSettings — weatherAppSettings_v1 저장)
 *               js/ocean-map/warnings/ocean_warn_zone.js (normalizeZoneName — 이름 맞추기)
 *               assets/vendor/ol/ol.js (지도)
 *  - 서버API  : GET /api/warn-zones (특보구역 실제 경계 44개, GeoJSON)
 *  - 마크업   : 없음 — 이 파일이 덮개를 통째로 만들어 body 에 붙인다
 *  - 호출처   : js/forecast/alerts/render.js 의 「해역별 특보현황」 ⚙(관심해역 안 골랐을 때만 보임 —
 *               window.openZoneSetup(끝났을때호출할함수), 2026-10-17)
 *               js/onboarding/tutorial_zone.js 의 첫 실행 튜토리얼(window.ZoneSetupApi — 저장 규칙·구역 목록·푸시 대상만 빌려 쓴다, 2026-12-11)
 *
 * [로드 순서] index2.html 맨 끝(누를 때만 열리므로 앞 스크립트가 모두 올라온 뒤면 된다)
 *
 * 2026-11-15: 이 화면을 먼저 띄우던 온보딩 튜토리얼(js/tutorial/)을 지우면서,
 *   튜토리얼에서 열 때만 붙던 「관심해역 설정 시험 모드」 딱지와 그것을 끄던 testFlag 도 함께 지웠다.
 */
(function () {
    'use strict';

    // ========================================================================
    // [모양 값] 화면 색
    // ========================================================================
    var C_CARD   = '#1c2338';
    var C_ACCENT = '#448aff';
    var C_TEXT   = '#cbd5e1';
    var C_SUB    = '#94a3b8';
    var C_BORDER = 'rgba(255,255,255,0.12)';
    var C_DIM    = 'rgba(6,11,24,0.88)';
    var WARN_ZONES_URL = '/api/warn-zones';

    var _root = null;      // 덮개
    var _onDone = null;    // 끝나면 부를 함수(⚙ 의 뒷정리)
    var _didSave = false;  // 이번에 연 화면에서 관심해역을 저장했는가(뒤로가기로 닫을 때 「건너뛰기」인지 가른다)
    var _macroSel = [];    // 고른 바다 이름들 ('동해' …)
    var _queueIdx = 0;     // 지금 몇 번째 바다를 고르는 중인가
    var _picked = {};      // { 구역명: true } — 고른 구역
    var _keep = null;      // [PC 화면 고리 — 2026-12-08] 「이미 고른 해역은 그대로 두고 더하기」로 열었을 때 그 해역들 { 구역명: true }. 보통은 null
    var _geo = null;       // /api/warn-zones 응답(한 번만 받아 둔다)
    var _map = null;       // 지도
    var _layer = null;     // 구역 폴리곤 레이어

    // ========================================================================
    // [자료 읽기]
    // ========================================================================

    /**
     * 한 바다(대분류)에 속한 구역 이름을 모두 모은다.
     * @param {string} macro - '동해' | '서해' | '남해' | '제주'
     * @returns {Array<string>} 구역 이름들 (없으면 빈 배열)
     * [연계] config.js 의 SEA_REGIONS · SUB_REGION_ZONES
     */
    function _zonesOf(macro) {
        if (typeof SEA_REGIONS === 'undefined' || typeof SUB_REGION_ZONES === 'undefined') return [];
        var subs = (SEA_REGIONS[macro] && SEA_REGIONS[macro].subRegions) || [];
        var out = [];
        subs.forEach(function (sub) {
            (SUB_REGION_ZONES[sub] || []).forEach(function (z) { out.push(z); });
        });
        return out;
    }

    /**
     * 지도 자료의 구역 이름을 앱에서 쓰는 이름으로 맞춘다.
     *
     * 왜 필요한가?
     *   같은 구역인데 자료마다 적는 법이 다르다 — 지도는 "동해남부 남쪽 안쪽먼바다",
     *   앱은 "동해남부남쪽안쪽먼바다"(띄어쓰기 없음), "인천.경기" vs "인천·경기".
     *   앱에 이미 그 변환 함수가 있어 그대로 쓰고, 없을 때만 같은 규칙으로 대신한다.
     *
     * @param {string} name - 지도 자료의 이름
     * @returns {string} 앱에서 쓰는 이름
     */
    function _appName(name) {
        if (window.OceanWarnZone && typeof window.OceanWarnZone.normalizeZoneName === 'function') {
            return window.OceanWarnZone.normalizeZoneName(name);
        }
        return String(name || '').replace(/\s+/g, '').replace(/\./g, '·');
    }

    /**
     * 특보구역 경계(44개)를 한 번만 받아 둔다.
     * @param {Function} done - 받아오면 부를 함수(실패하면 null 을 넘긴다)
     * [연계] GET /api/warn-zones — 해양종합정보 지도가 쓰는 것과 같은 자료
     */
    function _loadZones(done) {
        if (_geo) { done(_geo); return; }
        fetch(WARN_ZONES_URL)
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (j) { _geo = j; done(j); })
            .catch(function () { done(null); });
    }

    // ========================================================================
    // [화면 조각]
    // ========================================================================

    /**
     * 덮개를 만들어 화면에 붙인다(터치는 덮개가 모두 받는다).
     * @returns {HTMLElement}
     */
    function _build() {
        var root = document.createElement('div');
        root.id = 'zone-setup-overlay';
        root.style.cssText = 'position:fixed;inset:0;z-index:100000;background:' + C_DIM
            + ';display:flex;align-items:center;justify-content:center;'
            + 'padding:calc(16px + env(safe-area-inset-top,0px)) 14px calc(16px + env(safe-area-inset-bottom,0px));'
            + 'box-sizing:border-box;font-family:\'Noto Sans KR\',sans-serif;';

        var card = document.createElement('div');
        card.id = 'zone-setup-card';
        card.style.cssText = 'width:100%;max-width:420px;max-height:100%;box-sizing:border-box;'
            + 'background:linear-gradient(145deg,#1e293b,#0f172a);border:1px solid ' + C_BORDER
            + ';border-radius:20px;padding:24px 18px;box-shadow:0 20px 60px rgba(0,0,0,0.5);'
            + 'display:flex;flex-direction:column;overflow-y:auto;';
        root.appendChild(card);
        // 휴대폰 뒤로가기로도 닫히게 등록한다(core/backbutton.js PopupStack) — 안 하면 이 창은 그대로 있고 앱 종료 안내가 뜬다(독립 검토 2026-12-10).
        _didSave = false;
        if (window.PopupStack) window.PopupStack.push('zone-setup-overlay', function () { _close(!_didSave); });
        return root;
    }

    /**
     * 카드 속을 비운다. 앞 단계가 있었으면 새 단계가 옆에서 들어오게 한다(뒤 단계로 = 오른쪽에서, 앞 단계로 = 왼쪽에서).
     * @param {number} [step] - 몇 번째 단계인지(1 안내 · 2 바다 · 3~ 구역 · 99 마침)
     * @returns {HTMLElement} 카드
     * [연계] → shared/ui/screen_transitions.js ScreenTransitions.step (2026-12-26 화면 전환)
     */
    function _card(step) {
        var c = _root.querySelector('#zone-setup-card');
        var before = +c.dataset.step || 0;
        if (before && step && before !== step && window.ScreenTransitions) window.ScreenTransitions.step(c, step > before ? 1 : -1);
        c.dataset.step = step || '';
        c.innerHTML = '';
        return c;
    }

    /**
     * 큰 버튼 하나를 만든다.
     * @param {string} label - 글자
     * @param {boolean} primary - true 면 파란 강조 버튼
     * @param {Function} onClick
     * @returns {HTMLElement}
     */
    function _btn(label, primary, onClick) {
        var b = document.createElement('button');
        b.textContent = label;
        b.style.cssText = 'width:100%;padding:' + (primary ? '14px' : '12px')
            + ';border-radius:12px;font-size:' + (primary ? '1rem' : '0.88rem')
            + ';font-weight:' + (primary ? '700' : '500') + ';cursor:pointer;'
            + (primary
                ? 'background:linear-gradient(135deg,#448aff,#2f6fe0);border:none;color:#fff;'
                  + 'box-shadow:0 4px 15px rgba(68,138,255,0.3);'
                : 'background:transparent;border:1px solid rgba(255,255,255,0.08);color:#64748b;');
        b.onclick = onClick;
        return b;
    }

    /**
     * [뒤로가기] 와 [확인] 을 한 줄에 나란히 놓는다(뒤로가기 왼쪽 1칸 · 확인 오른쪽 2칸).
     * 예: c.appendChild(_btnRow(_btn('뒤로가기', false, fn), ok))
     * @param {HTMLElement} back - 뒤로가기 버튼
     * @param {HTMLElement} ok - 확인 버튼
     * @returns {HTMLElement} 두 버튼을 담은 줄
     * [연계] _stepMacro · _stepZone 의 맨 아래 줄 (2026-11-18 사용자 요청 — 확인 왼쪽에 뒤로가기)
     */
    function _btnRow(back, ok) {
        var row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:10px;';
        back.style.flex = '1 1 0';
        back.style.color = C_TEXT;
        back.style.borderColor = C_BORDER;
        ok.style.flex = '2 1 0';
        row.appendChild(back);
        row.appendChild(ok);
        return row;
    }

    // ========================================================================
    // [1단계] 안내
    // ========================================================================

    function _stepGate() {
        var c = _card(1);
        c.style.textAlign = 'center';
        c.innerHTML = '<div style="width:60px;height:60px;margin:0 auto 16px;'
            + 'background:linear-gradient(135deg,#f59e0b,#d97706);border-radius:16px;'
            + 'display:flex;align-items:center;justify-content:center;font-size:1.6rem;">★</div>'
            + '<h3 style="color:#fff;font-size:1.15rem;margin:0 0 8px;font-weight:700;line-height:1.4;">'
            + '관심 해역을 설정해보세요</h3>'
            + '<p style="color:' + C_SUB + ';font-size:0.85rem;margin:0 0 20px;line-height:1.6;">'
            + '관심 해역만 선택하면<br>꼭 필요한 특보 알림만 받을 수 있어요</p>';
        var go = _btn('관심 해역 설정하기', true, _stepMacro);
        go.style.marginBottom = '10px';
        c.appendChild(go);
        c.appendChild(_btn('건너뛰기', false, function () { _close(true); }));
    }

    // ========================================================================
    // [2단계] 어느 바다인지 고르기
    // ========================================================================

    function _stepMacro() {
        var c = _card(2);
        c.style.textAlign = 'left';
        c.innerHTML = '<h3 style="color:#fff;font-size:1.1rem;margin:0 0 6px;font-weight:700;">'
            + '관심해역을 클릭해보세요</h3>'
            + '<p style="color:' + C_SUB + ';font-size:0.82rem;margin:0 0 20px;line-height:1.55;">'
            + (_keep ? '더하거나 바꿀 바다를 고르세요.<br>이미 고른 해역은 그대로 남습니다.' : '화면에서 관심해역 위주로 표시됩니다.') + '</p>';

        var grid = document.createElement('div');
        grid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:22px;';
        var names = (typeof SEA_REGIONS !== 'undefined') ? Object.keys(SEA_REGIONS) : [];
        names.forEach(function (m) {
            var info = SEA_REGIONS[m] || {};
            var chip = document.createElement('button');
            chip.dataset.macro = m;
            chip.textContent = (info.icon || '') + ' ' + (info.displayName || m);
            chip.onclick = function () {
                var i = _macroSel.indexOf(m);
                if (i === -1) _macroSel.push(m); else _macroSel.splice(i, 1);
                _paintChip(chip, i === -1);
                ok.disabled = _macroSel.length === 0;
                ok.style.opacity = ok.disabled ? '0.45' : '1';
            };
            _paintChip(chip, _macroSel.indexOf(m) !== -1);
            grid.appendChild(chip);
        });
        c.appendChild(grid);

        var ok = _btn('확인', true, function () {
            if (!_macroSel.length) return;
            // [뒤로가기로 돌아와 바다를 뺀 경우] 뺀 바다에서 이미 고른 구역은 지운다 — 안 그러면 저장된다.
            var keep = {};
            _macroSel.forEach(function (m) { _zonesOf(m).forEach(function (z) { keep[z] = true; }); });
            Object.keys(_picked).forEach(function (z) { if (!keep[z] && !(_keep && _keep[z])) delete _picked[z]; });   // [PC 화면 고리] 전부터 골라 둔 해역은 그 바다를 안 눌러도 남긴다
            _queueIdx = 0;
            _stepZone();
        });
        ok.disabled = _macroSel.length === 0;
        ok.style.opacity = ok.disabled ? '0.45' : '1';
        // 뒤로가기 → ① 안내 화면(고른 바다는 그대로 기억)
        c.appendChild(_btnRow(_keep ? _btn('닫기', false, function () { _close(true); }) : _btn('뒤로가기', false, _stepGate), ok));
    }

    /**
     * 바다 칩 하나의 색을 고른 상태/안 고른 상태로 칠한다.
     * @param {HTMLElement} chip
     * @param {boolean} on - 고른 상태면 true
     */
    function _paintChip(chip, on) {
        chip.style.cssText = 'padding:14px 8px;border-radius:12px;font-size:0.9rem;font-weight:600;'
            + 'cursor:pointer;transition:0.15s;'
            + (on
                ? 'background:rgba(68,138,255,0.18);border:1.5px solid ' + C_ACCENT + ';color:#fff;'
                : 'background:rgba(255,255,255,0.04);border:1.5px solid ' + C_BORDER + ';color:' + C_TEXT + ';');
    }

    // ========================================================================
    // [3단계] 지도에서 구역 고르기 (고른 바다마다 한 번씩)
    // ========================================================================

    function _stepZone() {
        var macro = _macroSel[_queueIdx];
        var c = _card(3 + _queueIdx);
        c.style.textAlign = 'left';

        var head = document.createElement('div');
        head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;';
        head.innerHTML = '<h3 style="color:#fff;font-size:1.05rem;margin:0;font-weight:700;">'
            + macro + ' 특보구역을 선택해주세요</h3>'
            + '<span style="font-size:0.7rem;font-weight:700;color:' + C_SUB + ';">'
            + (_queueIdx + 1) + ' / ' + _macroSel.length + '</span>';
        c.appendChild(head);

        var desc = document.createElement('p');
        desc.style.cssText = 'color:' + C_SUB + ';font-size:0.78rem;margin:0 0 12px;line-height:1.5;';
        desc.textContent = '선택한 구역이 관심해역으로 등록됩니다. 지도를 눌러 구역을 고르고, '
            + '확대·이동해서 경계를 확인해보세요.';
        c.appendChild(desc);

        var box = document.createElement('div');
        box.id = 'zone-setup-map';
        // [주의] 높이를 flex 로 늘리면 지도 알맹이(.ol-viewport)의 height:100% 가 0 으로 풀려
        //   지도가 그려지긴 해도 **터치가 안 먹는다**(실측 확인). 그래서 높이를 화면 비율(vh)로
        //   못박아 부모 높이를 확정해 준다.
        box.style.cssText = 'position:relative;width:100%;flex:0 0 auto;height:46vh;min-height:240px;'
            + 'border-radius:14px;overflow:hidden;border:1px solid ' + C_BORDER + ';margin-bottom:10px;'
            + 'background:#0d1830;';
        c.appendChild(box);

        // [모두 선택] 그 바다의 특보구역을 한 번에 다 고른다 / 다 골라져 있으면 한 번에 다 푼다 (2026-12-10 사용자 요청 —
        //   「지금은 하나하나 모두 눌러 줘야 되잖아」). 글자는 _updateCount 가 고른 상태에 맞춰 바꾼다.
        var allBtn = _btn('', false, function () {
            var zs = _zonesOf(macro);
            var every = zs.length && zs.every(function (z) { return _picked[z]; });
            zs.forEach(function (z) { if (every) delete _picked[z]; else _picked[z] = true; });
            if (_layer) _layer.changed();
            _updateCount(count, macro);
        });
        allBtn.id = 'zone-setup-all';
        allBtn.style.color = C_TEXT;
        allBtn.style.borderColor = C_BORDER;
        allBtn.style.marginBottom = '10px';
        c.appendChild(allBtn);

        var count = document.createElement('div');
        count.id = 'zone-setup-count';
        count.style.cssText = 'color:' + C_SUB + ';font-size:0.76rem;margin:0 0 10px;';
        c.appendChild(count);
        _updateCount(count, macro);   // 지도 자료가 오기 전에도 「모두 선택」 단추 글자와 고른 구역 글이 보이게

        var ok = _btn(_queueIdx + 1 < _macroSel.length ? '확인 (다음 해역)' : '확인 (설정 마치기)', true, function () {
            _queueIdx += 1;
            _destroyMap();
            if (_queueIdx < _macroSel.length) _stepZone();
            else if (_save()) _stepDone(Object.keys(_picked).length);   // 저장했으면 「설정했습니다」+ 알림 대상 묻기
            else _close(false);
        });
        // 뒤로가기 → 앞 바다의 지도(2번째 이후) / 첫 바다면 ② 바다 고르기. 이미 고른 구역은 그대로 기억한다.
        var back = _btn('뒤로가기', false, function () {
            _destroyMap();
            if (_queueIdx > 0) { _queueIdx -= 1; _stepZone(); }
            else _stepMacro();
        });
        c.appendChild(_btnRow(back, ok));

        _makeMap(box, macro, count);
    }

    /**
     * 지도를 만들고 그 바다의 구역만 그린다.
     *
     * @param {HTMLElement} box - 지도를 담을 칸
     * @param {string} macro - 지금 고르는 바다
     * @param {HTMLElement} countEl - "n개 선택" 을 적을 자리
     * [연계] /api/warn-zones · ol.js — 다른 화면(낚시·갯벌 지도)과 같은 방식
     */
    function _makeMap(box, macro, countEl) {
        var mine = {};
        _zonesOf(macro).forEach(function (z) { mine[z] = true; });

        _loadZones(function (geo) {
            if (!_root || !geo || typeof ol === 'undefined') {
                box.innerHTML = '<div style="padding:24px;color:' + C_SUB + ';font-size:0.85rem;'
                    + 'text-align:center;line-height:1.6;">지도를 불러오지 못했습니다.<br>'
                    + '설정(<i class="fa-solid fa-gear" aria-hidden="true"></i>) → 관심해역 에서 고를 수 있습니다.</div>';
                return;
            }
            var all = new ol.format.GeoJSON().readFeatures(geo, {
                dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857'
            });
            var feats = all.filter(function (f) { return mine[_appName(f.get('name'))]; });

            var src = new ol.source.Vector({ features: feats });
            // declutter: 구역 이름이 겹치면 한쪽을 숨긴다 — 앞바다들이 붙어 있어
            //   겹친 글자가 서로를 덮어 읽을 수 없기 때문(확대하면 다시 보인다).
            _layer = new ol.layer.Vector({ source: src, style: _zoneStyle, declutter: true });
            // 배경 지도는 앱의 해아름(KHOA) 바다지도를 그대로 쓴다(관리자 구역편집기와 같은 방식).
            var base = (typeof window.oceanCreateKhoaLayer === 'function')
                ? window.oceanCreateKhoaLayer('BASEMAP_RLTM3857')
                : new ol.layer.Tile({ source: new ol.source.OSM() });
            base.setVisible(true);
            _map = new ol.Map({
                target: box,
                layers: [base, _layer],
                view: new ol.View({ center: ol.proj.fromLonLat([128, 36]), zoom: 6, minZoom: 5, maxZoom: 12 }),
                controls: ol.control.defaults.defaults({ attribution: false, zoom: false })
            });
            _map.updateSize();
            if (feats.length) {
                _map.getView().fit(src.getExtent(), { size: _map.getSize(), padding: [24, 24, 24, 24] });
            }
            window.__zsMap = _map; window.__zsLayer = _layer;   // 시험용 손잡이
            _map.on('singleclick', function (evt) {
                var hit = null;
                _map.forEachFeatureAtPixel(evt.pixel, function (f) { hit = f; return true; },
                    { layerFilter: function (l) { return l === _layer; } });
                if (!hit) return;
                var nm = _appName(hit.get('name'));
                if (_picked[nm]) delete _picked[nm]; else _picked[nm] = true;
                _layer.changed();
                _updateCount(countEl, macro);
            });
            _updateCount(countEl, macro);
        });
    }

    /**
     * 구역 하나를 어떻게 칠할지 정한다(고른 것은 파랗게).
     * @param {Object} feature - ol feature
     * @returns {Object} ol.style.Style
     */
    /**
     * 지도 이름표 글 — 보이는 이름(「전남광주…」 — core/zone_split.js)을 두 줄로 줄여 쓴다(규칙은 zone_split.js mapLabel).
     *   먼바다 이름은 길어(「서해중부북쪽안쪽먼바다」 11자) 붙은 구역끼리 이름표가 겹치고, 겹치면 한쪽이 숨는다(declutter) —
     *   2026-11-28 서해중부 2→4 개편 뒤 사용자 화면에서 안쪽 두 구역 이름이 빠져 안 나뉜 것처럼 보였다. 앞 줄 = 권역, 뒷 줄 = 방향·거리.
     * 예: '서해중부북쪽안쪽먼바다' → '서해중부\n북쪽안쪽먼바다' · '제주도남서쪽바깥먼바다' → '제주도남서쪽\n바깥먼바다' · '제주도북부앞바다' → '제주도\n북부앞바다' · '울산앞바다' → '울산앞바다'
     * @param {ol.Feature} feature @returns {string} [연계] ← _zoneStyle
     */
    function _labelOf(feature) {
        var nm = _appName(feature.get('name'));
        // 두 줄 나누기 규칙은 한 곳(core/zone_split.js mapLabel — 해양종합정보 특보구역 지도와 같다, 사용자 2026-11-28 「제주도/북부앞바다 · 제주도남서쪽/바깥먼바다 · 서해중부/북쪽바깥먼바다」)
        if (window.ZoneSplit && window.ZoneSplit.mapLabel) return window.ZoneSplit.mapLabel(nm);
        return (window.ZoneSplit && window.ZoneSplit.displayName) ? window.ZoneSplit.displayName(nm) : nm;
    }


    function _zoneStyle(feature) {
        var on = !!_picked[_appName(feature.get('name'))];
        // [2026-11-28] 먼바다 이름표를 앞바다보다 먼저 살린다(겹치면 숨기는 declutter 는 zIndex 가 높은 쪽을 남긴다 — OpenLayers 규칙).
        //   없으면: 해안에 붙은 「서해중부북쪽안쪽·남쪽안쪽먼바다」 이름표가 인천·충남 앞바다 이름표에 밀려 숨어, 나뉜 구역이 안 나뉜 것처럼 보였다(사용자 화면 2026-11-28).
        var far = /먼바다/.test(String(feature.get('name') || ''));
        // [주의] 배경이 밝은 바다지도라, 안 고른 구역의 선·글자는 **어둡게** 해야 보인다
        //   (흰 선으로 두면 배경에 묻혀 경계가 안 보였다 — 실제 화면으로 확인).
        return new ol.style.Style({
            fill: new ol.style.Fill({ color: on ? 'rgba(68,138,255,0.45)' : 'rgba(13,24,48,0.10)' }),
            stroke: new ol.style.Stroke({ color: on ? C_ACCENT : 'rgba(13,24,48,0.55)', width: on ? 2.5 : 1.2 }),
            text: new ol.style.Text({
                text: _labelOf(feature),
                font: (far ? '10px' : '11px') + ' "Noto Sans KR",sans-serif',   // 먼바다는 한 치수 작게 — 붙은 먼바다 이름표끼리 덜 겹친다(2026-11-28)
                fill: new ol.style.Fill({ color: on ? '#ffffff' : '#0f172a' }),
                stroke: new ol.style.Stroke({ color: on ? 'rgba(6,11,24,0.85)' : 'rgba(255,255,255,0.9)', width: 3 }),
                overflow: true
            }),
            zIndex: far ? 2 : 1
        });
    }

    /**
     * "n개 선택" 글을 갱신한다.
     * @param {HTMLElement} el
     * @param {string} macro
     */
    function _updateCount(el, macro) {
        if (!el) return;
        // [왜 이름까지 적나] 구역이 붙어 있으면 지도 위 이름표가 겹쳐 일부가 숨는다(declutter).
        //   그래서 고른 구역 이름을 여기에 적어 무엇을 골랐는지 확실히 보이게 한다.
        var got = _zonesOf(macro).filter(function (z) { return _picked[z]; });
        el.textContent = got.length
            ? ('고른 구역 ' + got.length + '개 — ' + got.map(function (z) { return (window.ZoneSplit && window.ZoneSplit.displayName ? window.ZoneSplit.displayName(z) : z); }).join(', '))
            : '아직 고른 구역이 없습니다. 지도를 눌러 고르세요.';
        // 「모두 선택」 단추 글자 — 다 골라져 있으면 「모두 해제」로 바꾼다
        var allBtn = document.getElementById('zone-setup-all');
        var zs = _zonesOf(macro);
        if (allBtn) allBtn.textContent = (zs.length && got.length === zs.length) ? macro + ' 특보구역 모두 해제' : macro + ' 모든 특보구역 선택';
    }

    /** 지도를 치운다(다음 바다로 넘어가거나 닫을 때). */
    function _destroyMap() {
        if (_map) { _map.setTarget(null); _map = null; }
        _layer = null;
    }

    // ========================================================================
    // [저장]
    // ========================================================================

    /**
     * 고른 구역을 앱 설정에 적는다.
     *
     * 무엇을 하나?
     *   고른 구역만 켜고 나머지는 끈다. 고른 구역이 속한 바다·중분류는 켜 둔다
     *   (부모가 꺼져 있으면 자식도 안 보이기 때문 — UserSettings.isVisible 규칙).
     *   하나도 안 골랐으면 아무것도 바꾸지 않는다(지금까지 보던 대로 둔다).
     *
     * [연계] settings.js 의 UserSettings(weatherAppSettings_v1)
     */
    function _save() {
        if (typeof UserSettings === 'undefined') return false;
        var picked = Object.keys(_picked);
        if (!picked.length) return false;

        Object.keys(SEA_REGIONS).forEach(function (macro) {
            var subs = (SEA_REGIONS[macro].subRegions) || [];
            var macroOn = false;
            subs.forEach(function (sub) {
                var subOn = false;
                (SUB_REGION_ZONES[sub] || []).forEach(function (z) {
                    var on = !!_picked[z];
                    UserSettings.set(z, on);
                    if (on) subOn = true;
                });
                UserSettings.set(sub, subOn);
                if (subOn) macroOn = true;
            });
            UserSettings.set(macro, macroOn);
        });
        UserSettings.save();
        _didSave = true;   // 이 뒤로는 뒤로가기로 닫아도 「건너뛰기」가 아니다

        // 설정(⚙️) 화면에서 [저장]을 눌렀을 때와 **같은 뒷정리**를 한다
        // (settings.js 의 saveSettingsAndClose 와 같은 순서) — 푸시 알림 대상 갱신 +
        // 특보·기상현황·예보 화면 다시 그리기. 없는 함수는 건너뛴다.
        try {
            if (typeof window.subscribeUser === 'function') window.subscribeUser();
            if (typeof window.renderApp === 'function') window.renderApp();
            if (typeof window.renderMarineWeatherStatus === 'function') window.renderMarineWeatherStatus();
            if (typeof window.loadRegionalForecast === 'function') window.loadRegionalForecast();
        } catch (e) { /* 다시 그리기 실패는 설정 저장과 무관 — 저장은 이미 끝났다 */ }
        return true;
    }

    // ========================================================================
    // [마지막] 「설정했습니다」 + 푸시 알림 대상 묻기 (2026-12-10 사용자 요청)
    // ========================================================================

    /**
     * 지금 저장된 푸시 「알림 대상」을 읽는다. 예: 'all'(모든 해역) / 'interest'(관심 해역)
     * @returns {string} 못 읽으면 기본값 'interest'
     * [연계] settings.js NotificationSettings(notificationSettings_v1) — 설정 ⚙ → 푸시 알림 탭의 「알림 대상」
     */
    function _pushTarget() {
        try { return JSON.parse(localStorage.getItem('notificationSettings_v1') || '{}').target || 'interest'; }
        catch (e) { return 'interest'; }
    }

    /**
     * 이 기기에 푸시 알림 대상을 물을 까닭이 있는가 — 푸시 토큰이 있고(알림을 받을 수 있는 기기) 「푸시 알림 받기」가 켜져 있을 때만 true.
     * 예: 브라우저로 들어온 사람(토큰 없음 · 설정 창에 푸시 알림 탭도 없다) → false / 알림을 꺼 둔 앱 → false
     * @returns {boolean}
     * [연계] capacitor-plugins.js(push_token 저장 · subscribeUser 는 토큰이 없으면 아무것도 안 보낸다) · settings.js openSettingsModal(앱이 아니면 푸시 알림 탭을 숨긴다)
     * [왜] 독립 검토 2026-12-10 — 푸시가 없는 사람에게 「모든 해역의 알림을 받도록 되어 있습니다」·「설정 → 푸시 알림」(없는 메뉴)을 말하지 않게.
     */
    function _pushOn() {
        try {
            // 앱(push_token) 또는 아이폰·아이패드 홈 화면 앱의 웹 구독(js/push/web_push_general.js subscribed — master 까지 본다)
            if (window.SeagnalWebPush && window.SeagnalWebPush.subscribed()) return true;
            return !!localStorage.getItem('push_token')
                && !!JSON.parse(localStorage.getItem('notificationSettings_v1') || '{}').master;
        } catch (e) { return false; }
    }

    /**
     * 푸시 「알림 대상」을 바꿔 저장하고 서버 구독도 다시 보낸다. 예: _setPushTarget('all') → 모든 해역
     * @param {string} target - 'interest'(관심 해역) / 'all'(모든 해역)
     * [연계] settings.js NotificationSettings · capacitor-plugins.js subscribeUser(저장값을 읽어 /api/subscribe 로 보낸다)
     *        ← _setPushInterest · tutorial_zone.js(관심해역 저장 화면의 [모든 해역 알림 받기] — ZoneSetupApi.setPushAll)
     */
    function _setPushTarget(target) {
        try {
            if (typeof NotificationSettings !== 'undefined') {
                NotificationSettings.init();                       // 저장소의 최신 값부터(메모리가 낡았을 수 있다)
                NotificationSettings.settings.target = target;
                NotificationSettings.save();
            }
            if (typeof window.subscribeUser === 'function') window.subscribeUser();
            // 알림 대상을 사용자가 정했다(튜토리얼의 [모든 해역 알림 받기]·이 화면의 [관심 해역만 받기] 등) — 기기마다 한 번 맞춤(_migratePushTargetOnce)이
            //   다음 실행에서 이 선택을 되돌리지 않게 「했음」 표시를 남긴다(사용자 실기 2026-12-14 — 그 맞춤이 튜토리얼에서 고른 「모든 해역」을 되돌렸다).
            localStorage.setItem(LS_MIGRATED, '1');
        } catch (e) { /* 저장 실패 — 설정 ⚙ → 푸시 알림에서 직접 바꿀 수 있다 */ }
    }

    /** 푸시 「알림 대상」을 「관심 해역」으로 바꾼다. [연계] → _setPushTarget / ← _stepDone · _migratePushTargetOnce · tutorial_zone.js */
    function _setPushInterest() { _setPushTarget('interest'); }

    /**
     * 「관심해역을 설정했습니다」 안내. 푸시 알림 대상이 「모든 해역」이면 「관심 해역만 받을까요?」를 묻는다.
     * 예: 3곳을 고르고 [확인 (설정 마치기)] → 이 화면 → [관심 해역만 받기] 또는 [모든 해역 그대로 받기]
     *     알림 대상이 이미 「관심 해역」이면 묻지 않고 [확인] 하나만 보인다.
     * @param {number} [count] - 고른 구역 수(없으면 숫자를 빼고 말한다)
     * [연계] ← _stepZone 의 마지막 [확인] · askInterestPush(설정 창에서 관심해역을 바꿔 저장했을 때)
     * [왜] 사용자 원문(2026-12-10): 「관심해역을 설정하면 관심해역을 설정했다고 나오고, 관심해역만 푸시알림을 받을거냐
     *      물어보는 과정이 있어야겠어」 — 관심해역을 정해도 알림 대상이 「모든 해역」으로 남아 전 해역 알림이 계속 왔다.
     */
    function _stepDone(count) {
        var c = _card(99);
        c.style.textAlign = 'center';
        var push = _pushOn();                         // 푸시를 안 쓰는 기기에는 알림 이야기를 하지 않는다
        var all = push && _pushTarget() === 'all';
        c.innerHTML = '<div style="width:60px;height:60px;margin:0 auto 16px;'
            + 'background:linear-gradient(135deg,#22c55e,#15803d);border-radius:16px;color:#fff;'
            + 'display:flex;align-items:center;justify-content:center;font-size:1.6rem;">'
            + '<i class="fa-solid fa-check" aria-hidden="true"></i></div>'
            + '<h3 style="color:#fff;font-size:1.15rem;margin:0 0 8px;font-weight:700;line-height:1.4;">'
            + '관심해역을 설정했습니다</h3>'
            + '<p style="color:' + C_SUB + ';font-size:0.85rem;margin:0 0 20px;line-height:1.6;">'
            + (count ? '관심해역 ' + count + '곳을 저장했습니다.<br>' : '')
            + (all
                ? '지금은 <b style="color:' + C_TEXT + ';">모든 해역</b>의 특보 푸시 알림을 받도록 되어 있습니다.<br>'
                  + '<b style="color:#fff;">관심 해역의 알림만</b> 받을까요?'
                : (push ? '특보 푸시 알림도 관심 해역만 받습니다.' : ''))
            + '</p>';
        if (all) {
            var yes = _btn('관심 해역만 받기', true, function () { _setPushInterest(); _close(false); });
            yes.style.marginBottom = '10px';
            c.appendChild(yes);
            // 「모든 해역 그대로」도 사용자가 정한 것 — 한 번 맞춤이 뒤에 되돌리지 않게 표시를 남긴다(위 _setPushTarget 과 같은 까닭, 2026-12-14).
            var no = _btn('모든 해역 그대로 받기', false, function () { try { localStorage.setItem(LS_MIGRATED, '1'); } catch (e) { /* 저장 실패는 무시 */ } _close(false); });
            no.style.color = C_TEXT;
            c.appendChild(no);
        } else {
            c.appendChild(_btn('확인', true, function () { _close(false); }));
        }
    }

    /**
     * 설정 창에서 관심해역을 바꿔 저장한 뒤, 알림 대상이 「모든 해역」이면 같은 물음을 띄운다.
     * 예: 설정 ⚙ → 관심해역 탭에서 구역을 바꾸고 [저장 및 닫기] → 「관심 해역의 알림만 받을까요?」
     * [연계] ← settings.js saveSettingsAndClose (window.askInterestPush)
     */
    function askInterestPush() {
        if (_root || !_pushOn() || _pushTarget() !== 'all' || !_hasInterestZones()) return;   // 구역을 전부 켠 것이면(관심해역 없음) 묻지 않는다
        _onDone = null;
        _root = _build();
        document.body.appendChild(_root);
        _stepDone(0);
    }

    // ========================================================================
    // [열기 / 닫기]
    // ========================================================================

    /**
     * 관심해역 설정 화면을 연다.
     *
     * @param {Function} [onDone] - 다 고르거나 건너뛰면 부를 함수. 인자 skipped(건너뛰기면 true)
     * @param {{keepCurrent?: boolean}} [opts] - [PC 화면 고리 — 2026-12-08] keepCurrent = 이미 고른 관심 해역을 고른 채로 시작한다
     *        (PC 「내 바다」의 [관심 해역 추가] — pc-layout/pc_home.js _zoneSetup). 안 주면 예전과 같다(휴대폰 화면은 안 준다)
     * [연계] forecast/alerts/render.js openAlertZoneSetup()(「해역별 특보현황」 ⚙, 2026-10-17).
     *        콘솔에서 window.openZoneSetup() 로도 열린다.
     */
    function open(onDone, opts) {
        if (_root) return;
        _onDone = (typeof onDone === 'function') ? onDone : null;
        _macroSel = [];
        _queueIdx = 0;
        _picked = {};
        _keep = null;
        // [PC 화면 고리 — 2026-12-08] 이미 관심 해역이 있는 사람이 「더하려고」 열면, 지금 켜져 있는 해역을 고른 채로 시작한다.
        //   이 창은 처음 설정용이라 _save 가 「고른 것만 켜고 나머지는 끈다」 — 그대로 열면 전에 고른 해역이 꺼졌다.
        if (opts && opts.keepCurrent && typeof UserSettings !== 'undefined' && typeof SEA_REGIONS !== 'undefined'
            && typeof UserSettings.hasInterestZones === 'function' && UserSettings.hasInterestZones()) {
            _keep = {};
            Object.keys(SEA_REGIONS).forEach(function (m) {
                _zonesOf(m).forEach(function (z) { if (UserSettings.isVisible(z)) { _picked[z] = true; _keep[z] = true; } });
            });
        }
        _root = _build();
        document.body.appendChild(_root);
        if (_keep) _stepMacro(); else _stepGate();                                              // 더하려고 연 것이면 「설정해보세요」 안내는 건너뛴다
    }

    /**
     * 화면을 닫는다.
     *
     * @param {boolean} skipped - 건너뛰기로 닫았으면 true
     * [연계] 닫을 때 zone_guide 의 "관심 해역을 설정해보세요" 팝업을 끈다 —
     *        같은 말을 두 번 하지 않기 위해서다(설계 인수인계 문서의 요청).
     */
    function _close(skipped) {
        if (window.PopupStack) window.PopupStack.remove('zone-setup-overlay');
        _destroyMap();
        if (_root) { _root.remove(); _root = null; }
        try { localStorage.setItem('zone_guide_dismissed', 'true'); } catch (e) { /* 저장 실패는 무시 */ }
        var done = _onDone;
        _onDone = null;
        if (done) done(skipped);
    }

    // ========================================================================
    // [한 번만] 이미 관심해역을 정해 둔 기기 — 알림 대상을 「관심 해역」으로 맞추고 알린다 (2026-12-10 사용자 요청)
    // ========================================================================

    var LS_MIGRATED = 'push_interest_migrated_v1';   // 이 맞춤을 이미 했다는 표시(기기마다 한 번)

    /**
     * 관심해역을 정해 둔 기기인가 — 특보구역 가운데 끈 것이 하나라도 있고 켠 것도 하나라도 있으면 true.
     * 예: 제주 7곳만 켜 둠 → true / 아무것도 안 건드림(전부 켜짐) → false
     * @returns {boolean}
     * [연계] settings.js UserSettings(weatherAppSettings_v1 — 끈 구역만 false 로 적힌다) · config.js SUB_REGION_ZONES
     */
    function _hasInterestZones() {
        if (typeof SUB_REGION_ZONES === 'undefined') return false;
        var saved;
        try { saved = JSON.parse(localStorage.getItem('weatherAppSettings_v1') || '{}'); } catch (e) { return false; }
        var on = 0, off = 0;
        Object.keys(SUB_REGION_ZONES).forEach(function (sub) {
            (SUB_REGION_ZONES[sub] || []).forEach(function (z) { if (saved[z] === false) off += 1; else on += 1; });
        });
        return off > 0 && on > 0;
    }

    /**
     * 「관심 해역만 알림을 받도록 바뀌었습니다」 안내 창(확인 단추 하나).
     * [연계] ← _migratePushTargetOnce
     */
    function _noticeMigrated() {
        if (_root) return;
        _onDone = null;
        _root = _build();
        document.body.appendChild(_root);
        var c = _card();
        c.style.textAlign = 'center';
        c.innerHTML = '<div style="width:60px;height:60px;margin:0 auto 16px;'
            + 'background:linear-gradient(135deg,#448aff,#2f6fe0);border-radius:16px;color:#fff;'
            + 'display:flex;align-items:center;justify-content:center;font-size:1.6rem;">'
            + '<i class="fa-solid fa-bell" aria-hidden="true"></i></div>'
            + '<h3 style="color:#fff;font-size:1.1rem;margin:0 0 8px;font-weight:700;line-height:1.4;">'
            + '관심 해역의 특보 알림만 받도록<br>바뀌었습니다</h3>'
            + '<p style="color:' + C_SUB + ';font-size:0.85rem;margin:0 0 20px;line-height:1.6;">'
            + '설정해 두신 관심해역에 맞춰 푸시 알림 대상을 <b style="color:#fff;">관심 해역</b>으로 바꿨습니다.<br>'
            + '관심 해역 밖의 알림도 받으려면<br>설정 <i class="fa-solid fa-gear" aria-hidden="true"></i> → 푸시 알림 → 알림 대상을<br>'
            + '<b style="color:' + C_TEXT + ';">모든 해역</b>으로 바꿔 주세요.</p>';
        c.appendChild(_btn('확인', true, function () { _close(false); }));
    }

    /**
     * 기기마다 한 번: 관심해역을 정해 뒀는데 알림 대상이 「모든 해역」이면 「관심 해역」으로 바꾸고 안내 창을 띄운다.
     * 예: 제주만 켜 두고 알림 대상은 「모든 해역」인 기기 → 앱을 열면 「관심 해역」으로 바뀌고 안내 창이 한 번 뜬다.
     *     관심해역을 안 정했거나 이미 「관심 해역」인 기기 → 아무 일도 없다(표시만 남긴다).
     * [연계] ← 이 파일이 실행될 때(앱을 열 때) / → _setPushInterest · _noticeMigrated
     * [왜] 사용자 원문(2026-12-10): 「기존에 관심 해역 설정해 놓은 사람들도 그 관심 해역대로 알림을 받도록 자동으로 세팅이
     *      되어야 될 것 같아 … 관심 해역 이외의 해역도 알림을 받고 싶으면 설정에 들어가서 모든 해역으로 변경해 줘야 된다.
     *      그 팝업이 나왔으면 좋겠어.」 — 이 뒤에 관심해역을 새로 정하는 사람은 _stepDone 이 그 자리에서 묻는다.
     */
    function _migratePushTargetOnce() {
        try {
            if (localStorage.getItem(LS_MIGRATED)) return;
            // 앱을 연 이 시점에 관심해역이 정해져 있지 않은 기기(새로 깐 앱·아직 안 정한 사람)는 맞출 것이 없다 — 표시만 남기고 끝낸다.
            //   이 뒤에 정하는 관심해역은 튜토리얼·관심해역 화면·설정 창이 알림 대상을 직접 다룬다.
            //   없으면: 새로 깐 앱에서 튜토리얼로 관심해역을 정하고 [모든 해역 알림 받기]를 골라도, 알림 허용(토큰)이 생긴 뒤 앱을 다시 열 때
            //   이 맞춤이 「관심 해역」으로 되돌리고 「바뀌었습니다」 창을 띄웠다(사용자 실기 2026-12-14 — 안드로이드, 데이터 삭제 뒤 첫 실행:
            //   「내가 튜토리얼 상에서 모든 해역 받겠다고 선택했는데 관심해역으로 자동으로 바뀌는건 문제있는것 같은데」 ·
            //   「예전에 기존 사용자들에 대해서 관심해역만 받도록 돌리는 작업을 했었는데 그 영향인것같은데」).
            if (!_hasInterestZones()) { localStorage.setItem(LS_MIGRATED, '1'); return; }
            // 푸시 토큰이 아직 없는 기기(브라우저 · 알림 허용 전)는 표시를 남기지 않고 넘어간다 — 토큰이 생긴 뒤 앱을 열 때 본다.
            if (!localStorage.getItem('push_token')) return;
            // 다른 창이 떠 있으면(이 화면 · 설정 창) 조금 뒤에 다시 본다 — 설정 창이 열려 있으면 그 창의 「알림 대상」 단추가
            //   옛 값으로 남아 [저장]이 「모든 해역」으로 되덮고, 이 화면이 떠 있으면 안내 창을 못 띄운다(독립 검토 2026-12-10).
            //   튜토리얼이 곧 저절로 뜨거나 열려 있어도 기다린다 — 안내 창이 튜토리얼 위에 겹치지 않게(사용자 2026-12-13 「겹쳐뜨지 않도록 해줘」).
            var sm = document.getElementById('settings-modal'), T = window.SeagnalTutorial;
            var tut = !!(T && ((T.autoPending && T.autoPending()) || (T.isActive && T.isActive())));
            if (_root || tut || (sm && !sm.classList.contains('hidden'))) { setTimeout(_migratePushTargetOnce, 5000); return; }
            localStorage.setItem(LS_MIGRATED, '1');          // 먼저 남긴다 — 아래가 실패해도 창이 매번 뜨지는 않게
            if (_pushTarget() !== 'all' || !_hasInterestZones()) return;
            var tell = _pushOn();                            // 알림을 꺼 둔 기기는 대상만 맞추고 창은 띄우지 않는다
            _setPushInterest();
            if (tell) _noticeMigrated();
        } catch (e) { /* 저장소를 못 쓰는 기기 — 건드리지 않는다 */ }
    }
    // 화면이 다 뜬 뒤에(첫 화면의 다른 안내와 겹치지 않게 조금 늦춰) 한 번 본다.
    setTimeout(_migratePushTargetOnce, 2500);

    window.openZoneSetup = open;
    window.askInterestPush = askInterestPush;

    /** 앱이 아는 모든 구역 이름(네 바다를 합친 것). 예: ['울산앞바다', '경북남부앞바다', …]  @returns {Array<string>}  [연계] → _zonesOf · config.js SEA_REGIONS */
    function _allZones() {
        if (typeof SEA_REGIONS === 'undefined') return [];
        var out = [];
        Object.keys(SEA_REGIONS).forEach(function (m) { _zonesOf(m).forEach(function (z) { out.push(z); }); });
        return out;
    }

    /**
     * 첫 실행 튜토리얼이 자기 지도에서 고른 구역을 **이 파일의 저장 규칙 그대로** 저장하도록 내주는 손잡이.
     * 예: window.ZoneSetupApi.saveZones(['경남서부남해앞바다','남해동부안쪽먼바다']) → true(저장함) / 빈 배열이면 false(아무것도 안 바꿈)
     * [연계] ← onboarding/tutorial_zone.js (관심해역 단계의 [이대로 저장] · 「알림도 관심해역만 받기」)
     *        → _save(고른 구역만 켜고 부모도 켠 뒤 화면 다시 그리기) · _pushOn · _pushTarget · _setPushInterest
     * [왜] 저장·푸시 대상 바꾸기를 튜토리얼에 다시 쓰지 않고 검토를 거친 이 코드 한 곳만 쓰게 하려고(2026-12-11).
     */
    window.ZoneSetupApi = {
        saveZones: function (names) {
            // 앱의 구역 목록에 있는 이름만 받는다. 모르는 이름만 들어오면 저장하지 않는다 —
            //   _save 는 「고른 것만 켜고 나머지는 끈다」라서, 목록에 없는 이름 하나만 넘어오면 모든 구역이 꺼진다
            //   (지도 자료에는 아직 앱에 없는 새 구역 「제주도남서쪽·남동쪽바깥먼바다」가 이미 들어 있다 — 2026-12-11 실측).
            var known = {};
            _allZones().forEach(function (z) { known[z] = true; });
            var good = (names || []).filter(function (n) { return known[n]; });
            if (!good.length) return false;
            _picked = {};
            good.forEach(function (n) { _picked[n] = true; });
            var ok = _save();
            _picked = {};
            return ok;
        },
        /** 앱이 아는 모든 구역 이름(47곳 — config.js). 예: ['울산앞바다', …]  [연계] ← tutorial_zone.js(지도에 이 구역만 그린다) */
        allZones: _allZones,
        /** 지금 켜져 있는 관심해역 이름들. 예: 처음 쓰는 사람 → 전부(47곳)  [연계] ← tutorial_zone.js(저장하면 무엇이 바뀌는지 알려 준다) */
        currentZones: function () {
            if (typeof UserSettings === 'undefined') return [];
            return _allZones().filter(function (z) { try { return UserSettings.isVisible(z); } catch (e) { return false; } });
        },
        pushOn: _pushOn,
        pushTarget: _pushTarget,
        setPushInterest: _setPushInterest,
        setPushAll: function () { _setPushTarget('all'); },
        /**
         * 태풍 알림이 켜져 있나 — 설정 ⚙ → 푸시 알림의 「태풍 알림 받기」와 같은 값(기본 꺼짐). 예: 처음 쓰는 사람 → false
         * @returns {boolean}
         * [연계] settings.js NotificationSettings(notificationSettings_v1 의 typhoon) / ← tutorial_zone.js(태풍 알림 권하기 — 이미 켠 사람에게는 묻지 않는다)
         */
        typhoonOn: function () {
            try { return JSON.parse(localStorage.getItem('notificationSettings_v1') || '{}').typhoon === true; }
            catch (e) { return false; }
        },
        /**
         * 태풍 알림을 켜고 서버 구독도 다시 보낸다. 예: ZoneSetupApi.setTyphoonOn() → true(켜졌다) / 저장하지 못했으면 false
         * @returns {boolean} 켠 뒤 저장소에서 다시 읽은 값 — 화면이 「켰어요」라고 말해도 되는지
         * [연계] settings.js NotificationSettings.set(저장 + 앱이면 subscribeUser · 아이폰 홈 화면 앱이면 SeagnalWebPush.resend)
         *        ← tutorial_zone.js 의 [태풍 알림도 받기] / 서버 routes/push.js /api/push-typhoon(options.typhoon === true 인 기기에만 보낸다)
         * [왜] 사용자 원문(2026-12-14): 「우리 앱에는 태풍 발생 시 푸시 알림 보내는 로직이 있는데 기본적으로는 꺼져있어. 그 부분도 알림 설정할 때
         *      같이 물어봐서 받을 수 있는 단계를 두면 안돼 ? 이런기능도 있어요. 이러면서 받겠냐고 물어보는거지.」
         */
        setTyphoonOn: function () {
            try { if (typeof NotificationSettings !== 'undefined') NotificationSettings.set({ typhoon: true }); }
            catch (e) { console.warn('[관심해역] 태풍 알림을 켜지 못함', e); }
            return window.ZoneSetupApi.typhoonOn();
        }
    };
})();
