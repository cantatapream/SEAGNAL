/**
 * ============================================================================
 * 파일명: js/ocean_bottom_sheet5.js
 * 역할: 7개 일반 카드 + 전체 오케스트레이터
 * [연계]
 *  - 사용하는 파일 : ocean_bottom_sheet3.js(OS.fetchTideForSheet), ocean_bottom_sheet4.js(OS.renderAstroCard/renderMoonCard),
 *                    ocean_bottom_sheet_weather/vsby.js(OS.loadWeatherCard/loadVsbyCard), ocean_bottom_sheet1.js(OS 유틸)
 *  - 서버 API      : GET /api/ocean/depth · GET /api/ocean/pressure
 *  - 마크업        : index2.html #ocean-card-{tide,astro,moon,depth,temp,current,wind,wave,vsby,pressure},
 *                    #ocean-val-{depth,temp,current,wind,wave,vsby,pressure}, #ocean-icon-{current,wind}
 *  - 나를 쓰는 곳  : OS.loadAllForDate — ocean_bottom_sheet1.js(showOceanBottomSheet),
 *                    ocean_bottom_sheet2.js(goPrev/goNext/SheetTL.onRelease)
 * ============================================================================
 *
 * [오케스트레이터 loadAllForDate]
 * 1. 모든 카드 reset (조석/천문은 1.js show, 6카드는 진행바 복원)
 * 2. 천문 카드 즉시 렌더 (SunCalc 동기) — 4.js
 * 3. 조석 카드 비동기 로딩 시작 — 3.js
 * 4. 7개 일반 카드: 오늘이면 호출, 아니면 즉시 숨김
 *    (현재 단계에서 백엔드 오류 시에는 자동으로 카드 숨김)
 *
 * [카드 자동 숨김 정책]
 * 응답이 success === false 거나 catch로 빠지면 hideCard() 호출.
 * 백엔드가 정상화되면 자동으로 카드가 다시 나타남.
 * ============================================================================
 */

(function () {
    'use strict';

    var OS = window.OceanSheet = window.OceanSheet || {};

    /* --------------------------------------------------------------
     * 오케스트레이터
     *
     * @param {Object} [opts]
     *   - skipHeavy {boolean}: true 면 조석 API + 천문 렌더 skip.
     *       시트 슬라이더 release 가 "같은 날 안의 시간 변경" 인 경우 사용.
     *       이 때 호출자가 별도로 OS.refreshTideGaugeForTime() 을 호출해 게이지만 갱신.
     *       시간 의존 카드(천기/파고/풍/유향속/수온) 는 skipHeavy 무관하게 항상 갱신.
     *
     * [fetch race 토큰]
     *   진입 시 OS.state._loadEpoch++. 각 fetch 응답 시 epoch 비교해 stale 응답 무시.
     *   ◀/▶ 빠른 연타 / closeSheet 직후 응답 도착 / 슬라이더 release 후 사용자 즉시 다른 동작
     *   같은 race 시나리오에서 카드 데이터 비대칭 (wind 만 보이는 등) 방지.
     * ------------------------------------------------------------ */
    /**
     * 시트 높이를 붙잡아 두었다가, 칸 구성이 정해지면 한 번만 부드럽게 맞춘다.
     * 사용자 2026-11-24 「화면이 버벅이면서 깜빡이는 문제」 → 「자료없는 칸은 빠지되 부드럽게 한번만 바뀌도록」.
     * 종전: 시트는 화면 아래에 붙어 있고 높이가 내용을 따라가는데, 칸(파고·풍향·천기·기압·조석…)이 자기 자료가 오는 대로
     *       제각각 켜지고 꺼져 시트 윗변이 여러 번 출렁였다(재어 본 값: 날짜를 한 번 넘기면 0.1초 안에 324→254→324→254→324px).
     * 지금: 자료를 받기 시작할 때 지금 높이로 고정 → 받는 중인 칸이 없고 0.5초 조용하면 → 새 높이로 0.28초에 부드럽게 움직임.
     *       숨었던 칸이 그 뒤 늦게 다시 나타나면 그때도 같은 식으로(튀지 않고) 한 번 더 움직인다. 2.5초 더 조용하면 고정을 푼다.
     *       아무리 오래 걸려도 HOLD_MAX_MS 뒤에는 푼다.
     * 예: OS.holdSheetHeight() — 다음 날 버튼을 누른 직후
     * @returns {void}
     * [연계] ← OS.loadAllForDate(시트를 열거나 날짜·시각을 옮길 때) / 마크업 #ocean-bottom-sheet · 조석 로딩 표시 .ocean-tide-loading(3.js)
     */
    var HOLD_QUIET_MS = 500, HOLD_IDLE_MS = 2500, HOLD_MAX_MS = 12000, HOLD_ANIM_MS = 280, PEND_WAIT_MS = 4000;
    var _hold = null;
    OS.holdSheetHeight = function () {
        var sheet = document.getElementById('ocean-bottom-sheet');
        if (!sheet || !window.MutationObserver) return;
        if (_hold) { _hold.touch(); return; }                        // 이미 붙잡는 중(연달아 넘김) — 기다림만 다시 시작
        var h = sheet.getBoundingClientRect().height;
        if (!h || sheet.style.display === 'none' || !sheet.classList.contains('open')) return;   // 아직 안 떠 있으면 그대로 둔다
        var locked = Math.round(h);
        var prevTr = sheet.style.transition;
        sheet.style.height = locked + 'px';
        var quietTimer = null, idleTimer = null, maxTimer = null, obs = null, done = false, selfTouch = false;
        var finish = function () {                                   // 붙잡기를 끝낸다 — 이때 높이는 이미 내용과 같다
            if (done) return; done = true;
            clearTimeout(quietTimer); clearTimeout(idleTimer); clearTimeout(maxTimer); if (obs) obs.disconnect();
            _hold = null;
            sheet.style.height = ''; sheet.style.transition = prevTr;
        };
        var isBusy = function () {
            // 아직 받는 중인 칸 — 조석(「불러오는 중」)과, 값 자리에 진행 막대가 도는 보이는 칸
            if (sheet.querySelector('#ocean-card-tide .ocean-tide-loading')) return true;
            // 받는 중인 요청(칸이 숨어 있어 진행 막대로는 알 수 없는 것 포함). 끝나지 않는 요청에 묶이지 않게 PEND_WAIT_MS 까지만 기다린다
            //   (천기는 범위 밖 날짜에서 응답이 끝내 안 오는 경우가 있었다 — 화면 기록).
            var st = OS.state || {}, now = Date.now();
            if (st._pendN > 0 && now - (st._pendAt || 0) < PEND_WAIT_MS) return true;
            if (st._wxPending && now - st._wxPending < PEND_WAIT_MS) return true;
            if (st._vsbyPending && now - st._vsbyPending < PEND_WAIT_MS) return true;
            var bars = sheet.querySelectorAll('.ocean-progress-bar');
            for (var i = 0; i < bars.length; i++) if (bars[i].offsetParent !== null) return true;
            return false;
        };
        var settle = function (force) {
            if (done) return;
            if (!force && isBusy()) { quietTimer = setTimeout(settle, HOLD_QUIET_MS); return; }
            // 시트가 안 보이는 동안(다른 탭에 가 있음 — 시트는 탭을 바꿔도 안 닫히고 함께 숨는다)에는 재지 않는다.
            //   숨은 채 재면 높이가 0 으로 나와 0px 로 굳고, 돌아와도 1~2.5초 안 보였다(독립 검토 2026-11-24 — 재현함). 보일 때 다시 잰다.
            if (sheet.offsetParent === null && sheet.getBoundingClientRect().height === 0) {
                if (force) { finish(); return; }
                quietTimer = setTimeout(settle, HOLD_QUIET_MS); return;
            }
            // 내용대로 두었을 때의 높이를 잰다(잠깐 풀었다 바로 되돌리므로 화면에는 안 보인다)
            selfTouch = true;
            sheet.style.transition = 'none';
            sheet.style.height = '';
            var to = Math.round(sheet.getBoundingClientRect().height);
            sheet.style.height = locked + 'px';
            void sheet.offsetHeight;
            if (Math.abs(to - locked) >= 2) {
                // 한 번에 부드럽게 — 숨었던 칸이 늦게 다시 나타나는 등으로 뒤에 또 바뀌면, 그때도 튀지 않고 같은 식으로 움직인다
                sheet.style.transition = 'transform 0.3s cubic-bezier(0.22, 1, 0.36, 1), height ' + HOLD_ANIM_MS + 'ms ease';
                sheet.style.height = to + 'px';
                locked = to;
            } else {
                sheet.style.transition = prevTr;
            }
            setTimeout(function () { selfTouch = false; }, 0);
            clearTimeout(idleTimer); idleTimer = setTimeout(finish, HOLD_IDLE_MS);   // 이만큼 더 조용하면 끝낸다
        };
        var touch = function () {
            if (done || selfTouch) return;                           // 우리가 높이를 건드린 것은 변화로 치지 않는다
            clearTimeout(idleTimer);
            clearTimeout(quietTimer); quietTimer = setTimeout(settle, HOLD_QUIET_MS);
        };
        obs = new MutationObserver(touch);
        obs.observe(sheet, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
        // 한도에 걸려 끝낼 때도 튀지 않게 — 받는 중이든 아니든 한 번 재서 부드럽게 맞춘 뒤 푼다(조석이 오래 「불러오는 중」인 날)
        maxTimer = setTimeout(function () { settle(true); clearTimeout(idleTimer); idleTimer = setTimeout(finish, HOLD_ANIM_MS + 80); }, HOLD_MAX_MS);
        _hold = { touch: touch, cancel: function () { if (done) return; done = true; clearTimeout(quietTimer); clearTimeout(idleTimer); clearTimeout(maxTimer); if (obs) obs.disconnect(); _hold = null; sheet.style.transition = prevTr; } };
        touch();
    };
    /** 붙잡아 둔 높이를 바로 푼다(움직임 없이) — 시트를 닫을 때. [연계] ← ocean_bottom_sheet1.js OS.closeSheet */
    OS.dropSheetHeightHold = function () {
        var sheet = document.getElementById('ocean-bottom-sheet');
        if (_hold) _hold.cancel();
        if (sheet) { sheet.style.height = ''; }
    };

    OS.loadAllForDate = function (opts) {
        opts = opts || {};
        // [첫 실행 튜토리얼] 예시 값 보기 중이면 서버에 묻지 않고 예시 값만 그린다(로딩 표시 없음 — 아래 OS.renderDemo).
        if (OS.demo && typeof OS.renderDemo === 'function') { OS.renderDemo(OS.demo); return; }
        var skipHeavy = !!opts.skipHeavy;
        OS.holdSheetHeight();      // 같은 날 시간 막대를 놓을 때(skipHeavy)도 칸들이 다시 채워지므로 붙잡는다
        // [사용량] 바텀시트를 통해 데이터를 얻으면(열기/날짜 변경 = full load) '바텀시트' 1건으로 통합 집계.
        //   같은 날 게이지 갱신(skipHeavy)은 새 데이터를 받는 게 아니므로 카운트하지 않는다.
        //   개별 요소(조석/천문/월령/수심/수온/바람/조류/파고/천기)는 더 이상 따로 집계하지 않는다.
        if (!skipHeavy && window.trackUsage) window.trackUsage('sheet.bottom_sheet');
        var lat = OS.state.lat;
        var lon = OS.state.lon;
        var d = OS.state.date;

        // epoch 토큰 발급 — 이번 호출의 응답만 유효
        OS.state._loadEpoch = (OS.state._loadEpoch || 0) + 1;
        var myEpoch = OS.state._loadEpoch;

        // (1) 조석/천문/월상 카드 일단 표시 (3.js, 4.js가 채울 자리)
        OS.showCard('ocean-card-tide');
        OS.showCard('ocean-card-astro');
        OS.showCard('ocean-card-moon');

        // (2) 7개 일반카드 reset → 진행바 표시 + 카드 보이기
        ['ocean-val-depth', 'ocean-val-temp', 'ocean-val-current',
         'ocean-val-wind', 'ocean-val-wave', 'ocean-val-vsby', 'ocean-val-pressure'
        ].forEach(function (id) { OS.resetCardToProgress(id); });

        ['ocean-card-depth', 'ocean-card-temp', 'ocean-card-current',
         'ocean-card-wind', 'ocean-card-wave', 'ocean-card-vsby', 'ocean-card-pressure'
        ].forEach(function (id) { OS.showCard(id); });

        // raw 값 초기화 (날짜/위치 변경 시 이전 값 잔류 방지)
        OS.state.rawCrsp = null; OS.state.rawCrdir = null;
        OS.state.rawWindSpeed = null; OS.state.rawWindDir = null;

        // KTS 토글 클릭 핸들러 (해류/바람 아이콘)
        ['ocean-icon-current', 'ocean-icon-wind'].forEach(function (iconId) {
            var el = document.getElementById(iconId);
            if (el) {
                el.onclick = function () {
                    OS.state.useKts = !OS.state.useKts;
                    OS.renderCurrentWindValues();
                    // [양방향 동기] 카드 아이콘 클릭으로도 지도 범례 갱신 — 사용자가 어디서
                    //   토글하든 범례/카드 단위 일관성 유지 (사용자 명세).
                    if (typeof window.oceanOverlayUpdateLegend === 'function') {
                        try { window.oceanOverlayUpdateLegend(); } catch (e) { /* 남의 범례를 새로 그리는 일이다 — 저쪽이 아직 없으면 범례만 그대로 있다 */ }
                    }
                };
            }
        });

        // (3) 천문 / 월상 / 조석 — heavy. 같은 날 갱신 시 skip.
        if (!skipHeavy) {
            if (OS.renderAstroCard) OS.renderAstroCard(lat, lon, d);
            if (OS.renderMoonCard)  OS.renderMoonCard(lat, lon, d);
            if (OS.fetchTideForSheet) OS.fetchTideForSheet(lat, lon, d);
        }

        // (4) 천기 카드 — forceRefresh: 풀 재로드만 imgList 캐시 무효화.
        if (OS.loadWeatherCard) OS.loadWeatherCard(lat, lon, d, /*forceRefresh*/ !skipHeavy);
        // (4-1) 시정 카드 — 클릭 팝업과 동일 RDPS 시정 점 샘플.
        if (OS.loadVsbyCard) OS.loadVsbyCard(lat, lon, d);

        // (5) 시간 의존 카드 — 항상 호출. epoch 토큰으로 stale 응답 차단.
        fetchDepth(lat, lon, myEpoch);
        fetchRoms(lat, lon, d, myEpoch);
        fetchWeather(lat, lon, d, myEpoch);
        fetchWave(lat, lon, d, myEpoch);
        if (window.FavWeather) window.FavWeather.syncWithSheet(lat, lon);   // 즐겨찾기한 곳이면 지도 ★ 말풍선도 같은 새 값으로
        fetchPressure(lat, lon, d, myEpoch);

    };

    /**
     * 「받는 중인 요청」을 센다 — 시트 높이를 붙잡는 쪽(holdSheetHeight)이 「아직 올 것이 남았다」를 알 수 있게.
     * 범위 밖 날짜에서는 칸이 먼저 숨었다가(_enforceForecastRangeVisibility) 자료가 오면 다시 나타나는데, 숨어 있는 동안은
     * 진행 막대로 알 수 없다(화면 기록: 3.4초 뒤 수온·유속이 다시 나타나며 높이가 한 번 더 움직였다 — 파고·풍향도 같다).
     * 예: var done = _pendBegin(myEpoch); fetch(...).then(function () { done(); ... })
     * @param {number} myEpoch - 이번 loadAllForDate 의 번호 @returns {function} 요청이 끝났을 때 부를 함수(여러 번 불러도 한 번만 센다)
     * [연계] ← fetchDepth·fetchRoms·fetchPressure·fetchWeather·fetchWave / → OS.state._pendEpoch·_pendN·_pendAt (isBusy 가 읽는다)
     */
    function _pendBegin(myEpoch) {
        var st = OS.state;
        if (st._pendEpoch !== myEpoch) { st._pendEpoch = myEpoch; st._pendN = 0; st._pendAt = Date.now(); }
        st._pendN++;
        var done = false;
        return function () { if (done) return; done = true; if (st._pendEpoch === myEpoch && st._pendN > 0) st._pendN--; };
    }

    /** epoch 검증 — fetch 응답 도착 시 myEpoch 가 현재 _loadEpoch 와 일치하지 않으면 stale. */
    function _isStaleEpoch(myEpoch) {
        return myEpoch !== (OS.state && OS.state._loadEpoch);
    }

    /* --------------------------------------------------------------
     * 6개 일반 카드 fetch — 응답이 없거나 실패하면 카드 숨김
     * ------------------------------------------------------------ */
    function fetchDepth(lat, lon, myEpoch) {
        var pendDone = _pendBegin(myEpoch);       // 받는 중 표시(시트 높이 붙잡기 holdSheetHeight 가 본다)
        fetch('/api/ocean/depth?lat=' + lat + '&lon=' + lon)
            .then(function (r) { return r.json(); })
            .then(function (data) {
                pendDone();
                if (_isStaleEpoch(myEpoch)) return;  // stale 응답 무시
                if (data && data.success && data.depth != null) {
                    OS.setCardValue('ocean-val-depth', data.depth.toFixed(1) + ' m');
                    OS.showCard('ocean-card-depth');
                } else {
                    OS.hideCard('ocean-card-depth');
                }
            })
            .catch(function () {
                pendDone();
                if (_isStaleEpoch(myEpoch)) return;
                OS.hideCard('ocean-card-depth');
            });
    }

    /**
     * 수온(wtem) + 유향·유속(crsp/crdir) 카드를 KHOA 해아름 stream-vector
     * 격자 캐시로 채움. 이전엔 공공데이터포털 ROMS API 단일좌표 호출이었지만
     * 격자 캐시(서버 1시간 TTL) 가 더 빠르고 안정적이라 교체된 형태.
     *
     * [표시 동작]
     *   - data.wtem 있음 → ocean-val-temp 갱신 + ocean-card-temp 표시
     *   - data.crsp/crdir 있음 → state.rawCrsp/rawCrdir 저장 후
     *     OS.renderCurrentWindValues() 가 단위·방향 텍스트 합성
     *   - 데이터 없음/오류 → "데이터 없음" 텍스트
     *
     * @param {number} lat
     * @param {number} lon
     * @param {Date=} dateObj - 미지정 시 now
     */
    function fetchRoms(lat, lon, dateObj, myEpoch) {
        // KHOA 해아름 stream-vector(전 해역 격자) 캐시에서 가장 가까운 점 1개 조회.
        // 기존 공공데이터포털 ROMS API 단일좌표 호출보다 빠르고, 같은 시각이면
        // 서버 캐시(1시간 TTL)로 즉시 응답된다.
        var dateStr = '', hourStr = '';
        try {
            var d = dateObj || new Date();
            dateStr = d.getFullYear() +
                String(d.getMonth() + 1).padStart(2, '0') +
                String(d.getDate()).padStart(2, '0');
            // dateObj는 이미 슬라이더 오프셋이 반영된 시각이므로 해당 시각의 시(hour) 사용
            hourStr = String(d.getHours()).padStart(2, '0');
        } catch (e) { /* fall through */ }

        var url = '/api/ocean/khoa-stream-nearest?lat=' + lat + '&lon=' + lon;
        if (dateStr) url += '&date=' + dateStr + '&hour=' + hourStr;

        var pendDone = _pendBegin(myEpoch);       // 받는 중 표시(시트 높이 붙잡기 holdSheetHeight 가 본다)
        fetch(url)
            .then(function (r) { return r.json(); })
            .then(function (data) {
                pendDone();
                if (_isStaleEpoch(myEpoch)) return;
                if (!data || !data.success) {
                    OS.setCardValue('ocean-val-temp', '데이터 없음');
                    OS.setCardValue('ocean-val-current', '데이터 없음');
                    return;
                }
                if (data.wtem != null) {
                    OS.setCardValue('ocean-val-temp', data.wtem.toFixed(1) + '\u00B0C');
                    OS.showCard('ocean-card-temp');
                } else {
                    OS.setCardValue('ocean-val-temp', '데이터 없음');
                }
                if (data.crsp != null && data.crdir != null) {
                    OS.state.rawCrsp = data.crsp;
                    OS.state.rawCrdir = data.crdir;
                    OS.renderCurrentWindValues();
                    OS.showCard('ocean-card-current');
                } else {
                    OS.setCardValue('ocean-val-current', '데이터 없음');
                }
            })
            .catch(function () {
                pendDone();
                if (_isStaleEpoch(myEpoch)) return;
                OS.setCardValue('ocean-val-temp', '데이터 없음');
                OS.setCardValue('ocean-val-current', '데이터 없음');
            });
    }

    /**
     * 기압 카드를 /api/ocean/pressure 로부터 채움 — 슬라이더가 가리키는 시각의 해면기압.
     * 예: 슬라이더가 모레 09시면 그 시각 예보 기압 '1008 hPa' 을 표시.
     * 값이 없으면(키 미설정 · 예보 범위 5일 밖 · 과거 시각 · 상류 실패) 카드를 숨긴다 —
     * 다른 일반 카드들과 같은 정책.
     *
     * @param {number} lat
     * @param {number} lon
     * @param {Date=} dateObj - 슬라이더 시각 (없으면 지금). 서버에는 이 시각 자체가 아니라
     *                            지금과의 차이(오프셋)를 보낸다 — 단말 시계 오차 차단.
     * @param {number} myEpoch - 오래된 응답 차단용 토큰
     * [연계] ← OS.loadAllForDate (같은 파일) — 시트를 열거나 시각을 옮길 때마다 부른다.
     *          → local_server/routes/pressure.js 의 GET /api/ocean/pressure — 우리 서버가
     *            OpenWeather 를 대신 호출하므로 인증키가 브라우저에 노출되지 않는다.
     */
    function fetchPressure(lat, lon, dateObj, myEpoch) {
        // 절대 시각이 아니라 "지금으로부터 몇 ms 뒤"(오프셋)를 보낸다. 휴대폰 시계가
        // 틀어져 있어도 서버가 자기 시각(KST)에 오프셋을 더해 판단하므로 값이 흔들리지 않는다.
        var off = dateObj ? (dateObj.getTime() - Date.now()) : 0;
        var url = '/api/ocean/pressure?lat=' + lat + '&lon=' + lon + '&off=' + Math.round(off);
        var pendDone = _pendBegin(myEpoch);       // 받는 중 표시(시트 높이 붙잡기 holdSheetHeight 가 본다)
        fetch(url)
            .then(function (r) { return r.json(); })
            .then(function (data) {
                pendDone();
                if (_isStaleEpoch(myEpoch)) return;
                if (data && data.success && data.pressure != null) {
                    OS.setCardValue('ocean-val-pressure', data.pressure + ' hPa');
                    OS.showCard('ocean-card-pressure');
                } else {
                    OS.hideCard('ocean-card-pressure');
                }
            })
            .catch(function () {
                pendDone();
                if (_isStaleEpoch(myEpoch)) return;
                OS.hideCard('ocean-card-pressure');
            });
    }

    /**
     * 풍향·풍속 카드를 /api/ocean/weather 로부터 채움.
     * data.windDir/windSpeed 있을 때만 표시, 없으면 카드 자체 숨김.
     * (예: 좌표가 예보 범위 밖이거나 응답 실패)
     *
     * @param {number} lat
     * @param {number} lon
     * @param {Date=} dateObj - 슬라이더 시각 (있으면 ISO 문자열로 ?time=...)
     */
    function fetchWeather(lat, lon, dateObj, myEpoch) {
        var url = '/api/ocean/weather?lat=' + lat + '&lon=' + lon;
        if (dateObj) url += '&time=' + encodeURIComponent(dateObj.toISOString());
        var pendDone = _pendBegin(myEpoch);       // 받는 중 표시(시트 높이 붙잡기 holdSheetHeight 가 본다)
        fetch(url)
            .then(function (r) { return r.json(); })
            .then(function (data) {
                pendDone();
                if (_isStaleEpoch(myEpoch)) return;
                if (!data || !data.success) {
                    OS.hideCard('ocean-card-wind');
                    return;
                }
                if (data.windDir != null && data.windSpeed != null) {
                    OS.state.rawWindSpeed = data.windSpeed;
                    OS.state.rawWindDir = data.windDir;
                    OS.renderCurrentWindValues();
                    OS.showCard('ocean-card-wind');
                } else {
                    OS.hideCard('ocean-card-wind');
                }
            })
            .catch(function () {
                pendDone();
                if (_isStaleEpoch(myEpoch)) return;
                OS.hideCard('ocean-card-wind');
            });
    }

    /**
     * 파고 카드를 /api/ocean/wave 로부터 채움.
     * data.waveHeight 있을 때만 표시, 없으면 카드 자체 숨김.
     *
     * @param {number} lat
     * @param {number} lon
     * @param {Date=} dateObj - 슬라이더 시각 (있으면 ISO 문자열로 ?time=...)
     */
    function fetchWave(lat, lon, dateObj, myEpoch) {
        var url = '/api/ocean/wave?lat=' + lat + '&lon=' + lon;
        if (dateObj) url += '&time=' + encodeURIComponent(dateObj.toISOString());
        var pendDone = _pendBegin(myEpoch);       // 받는 중 표시(시트 높이 붙잡기 holdSheetHeight 가 본다)
        fetch(url)
            .then(function (r) { return r.json(); })
            .then(function (data) {
                pendDone();
                if (_isStaleEpoch(myEpoch)) return;
                if (data && data.success && data.waveHeight != null) {
                    OS.setCardValue('ocean-val-wave', data.waveHeight.toFixed(1) + ' m');
                    OS.showCard('ocean-card-wave');
                } else {
                    OS.hideCard('ocean-card-wave');
                }
            })
            .catch(function () {
                pendDone();
                if (_isStaleEpoch(myEpoch)) return;
                OS.hideCard('ocean-card-wave');
            });
    }

    /* --------------------------------------------------------------
     * 해류/바람 단위 렌더 (m/s ↔ kts 토글)
     * rawCrsp(cm/s), rawWindSpeed(m/s) 원시값으로부터 계산.
     * 해류/바람 아이콘 클릭 시 호출.
     * ------------------------------------------------------------ */
    /* 조류·바람 값을 방향(위)과 수치(아래) 2줄로 렌더링합니다.
     * 예시:
     *   동남동       ← 방향 (16방위)
     *   5.3 m/s      ← 수치 (m/s 또는 kts)
     *
     * 아이콘 클릭으로 m/s ↔ kts 전환 시에도 동일 구조를 유지합니다.
     * 값이 없을 때("데이터 없음")는 이 함수가 호출되지 않으므로
     * 2줄 구조는 실제 데이터가 있을 때만 적용됩니다. */
    OS.renderCurrentWindValues = function () {
        var useKts = OS.state.useKts;
        if (window.FavWeather) window.FavWeather.redraw();   // 지도 ★ 말풍선의 바람도 같은 단위로 (layers/fav_weather.js)

        // 조류: cm/s → m/s 또는 kts 변환 후 2줄 HTML로 삽입
        if (OS.state.rawCrsp != null && OS.state.rawCrdir != null) {
            var crMs = OS.state.rawCrsp / 100;
            var crDir = OS.windDirToText(OS.state.rawCrdir);
            var crNum = useKts
                ? (crMs * 1.944).toFixed(2) + ' kts'
                : crMs.toFixed(2) + ' m/s';
            var crEl = document.getElementById('ocean-val-current');
            if (crEl) {
                crEl.classList.remove('ocean-skeleton');
                // 방향 한 줄 + 수치 한 줄 구조로 삽입
                crEl.innerHTML =
                    '<div class="ocean-val-dir-wrap">' +
                      '<span class="ocean-val-dir-text">' + crDir + '</span>' +
                      '<span class="ocean-val-num-text">' + crNum + '</span>' +
                    '</div>';
            }
            var crIcon = document.getElementById('ocean-icon-current');
            if (crIcon) crIcon.classList.toggle('kts-active', useKts);
        }

        // 바람: m/s 또는 kts 변환 후 2줄 HTML로 삽입
        if (OS.state.rawWindSpeed != null && OS.state.rawWindDir != null) {
            var wMs = OS.state.rawWindSpeed;
            var wDir = OS.windDirToText(OS.state.rawWindDir);
            var wNum = useKts
                ? (wMs * 1.944).toFixed(1) + ' kts'
                : wMs.toFixed(1) + ' m/s';
            var wEl = document.getElementById('ocean-val-wind');
            if (wEl) {
                wEl.classList.remove('ocean-skeleton');
                wEl.innerHTML =
                    '<div class="ocean-val-dir-wrap">' +
                      '<span class="ocean-val-dir-text">' + wDir + '</span>' +
                      '<span class="ocean-val-num-text">' + wNum + '</span>' +
                    '</div>';
            }
            var wIcon = document.getElementById('ocean-icon-wind');
            if (wIcon) wIcon.classList.toggle('kts-active', useKts);
        }
    };

    /* --------------------------------------------------------------
     * 저질 + 해도 수심 AI 분석
     * - 클라이언트 뷰포트 캡처 방식 제거
     * - 서버에서 해아름 WMS 이미지를 직접 취득하여 Gemini 분석
     * ------------------------------------------------------------ */

    /* --------------------------------------------------------------
     * [예보 범위 외 가시성 정책]
     *
     * 시트의 현재 표시 시각(OS.state.date) 이 wave/wind 예보 범위 안인지 판정해서
     * 슬라이더 + 5개 예보 의존 카드의 표시 여부 결정.
     *
     * - 범위 안: 슬라이더 표시. 5개 카드는 fetch 결과로 자체 표시/숨김.
     * - 범위 밖: 슬라이더 숨김. 5개 카드(wave/wind/current/temp/weather) 강제 hide.
     *   조석/천문/수심 3개만 표시.
     *
     * [판정 기준 — 새 정책]
     *   value=0 ↔ real now (deltaH ≈ 0). 슬라이더의 left edge 가 항상 "지금".
     *   ◀ 가 today 차단이라 음수 deltaH 거의 없음 (1분 buffer 만으로 충분).
     *   ▶ 로 미래 진입 가능 → deltaH 가 lmax 초과면 out-of-range.
     * ------------------------------------------------------------ */
    OS._enforceForecastRangeVisibility = function () {
        var sheetDate = OS.state && OS.state.date;
        if (!sheetDate) return;

        var nowMs = Date.now();
        var sheetMs = sheetDate.getTime();

        var layerSlider = document.getElementById('ocean-timeline-slider');
        var lmax = layerSlider ? (parseFloat(layerSlider.max) || 72) : 72;

        // 1분 과거 buffer (init/release 사이 미세 클럭 드리프트 흡수)
        var inRange = (sheetMs >= nowMs - 60000) && (sheetMs <= nowMs + lmax * 3600000);

        if (inRange) {
            if (OS.SheetTL && typeof OS.SheetTL.setVisible === 'function') {
                OS.SheetTL.setVisible(true);
            }
            // 5개 카드는 loadAllForDate 가 fetch 결과로 자체 처리
        } else {
            if (OS.SheetTL && typeof OS.SheetTL.setVisible === 'function') {
                OS.SheetTL.setVisible(false);
            }
            ['ocean-card-wave', 'ocean-card-wind', 'ocean-card-current',
             'ocean-card-temp', 'ocean-card-weather', 'ocean-card-vsby'].forEach(function (id) {
                if (typeof OS.hideCard === 'function') OS.hideCard(id);
            });
        }
    };

    /* --------------------------------------------------------------
     * [시트 ↔ 레이어 슬라이더 동기]
     *
     * 시트 슬라이더 release 시점에 호출 (ocean_bottom_sheet2.js OS.SheetTL.onRelease 안).
     * 시트 슬라이더 시각 → 레이어 슬라이더 value 로 변환 + 활성 레이어 reload.
     *
     * 단방향 — 시트 슬라이더 → 레이어 슬라이더만 동기 (시트 열린 동안 레이어
     * 슬라이더 가려져 사용자 조작 불가).
     * ------------------------------------------------------------ */
    // [이슈 1.6 대응] ◀/▶ 버튼 연타·슬라이더 release 가 짧은 시간에 연달아
    // 발생할 때 oceanOverlaySetTime() 이 매 호출마다 무거운 히트맵 fetch 를
    // 트리거. 250ms debounce 로 마지막 의도 1건만 실행 — 사용자가 멈춘 시각의
    // 배경만 그려 KHOA / 격자 fetch 부담 절감.
    var _syncLayerDebounceTimer = null;
    var _SYNC_LAYER_DEBOUNCE_MS = 250;
    OS._syncLayerSliderToSheet = function () {
        if (!OS.SheetTL) return;
        var layerSlider = document.getElementById('ocean-timeline-slider');
        if (!layerSlider) return;

        var sheetDate = OS.SheetTL.getCurrentDate();
        var deltaH = (sheetDate.getTime() - Date.now()) / 3600000;
        var layerHours = Math.max(0, Math.round(deltaH));

        var step = parseInt(layerSlider.step, 10) || 3;
        layerHours = Math.round(layerHours / step) * step;

        var lmax = parseFloat(layerSlider.max) || 72;
        layerHours = Math.min(layerHours, lmax);

        // 슬라이더 DOM 값은 즉시 반영 (UI 일관성)
        layerSlider.value = layerHours;

        // 무거운 히트맵 reload 만 debounce
        if (_syncLayerDebounceTimer) clearTimeout(_syncLayerDebounceTimer);
        _syncLayerDebounceTimer = setTimeout(function () {
            _syncLayerDebounceTimer = null;
            if (typeof window.oceanOverlaySetTime === 'function') {
                try { window.oceanOverlaySetTime(layerHours); } catch (e) { /* swallow */ }
            }
        }, _SYNC_LAYER_DEBOUNCE_MS);
    };

    /**
     * 닫기 시 호출 — 보류 중인 _syncLayerSliderToSheet debounce 캔슬.
     * 250ms 이내에 release → close 가 연속 발생하면 timer 가 살아남아
     * 닫힌 시트의 의도로 oceanOverlaySetTime 이 발화될 수 있다. closeSheet 에서
     * 이 함수를 호출해 명시적으로 캔슬한다.
     */
    OS._cancelSyncLayerDebounce = function () {
        if (_syncLayerDebounceTimer) {
            clearTimeout(_syncLayerDebounceTimer);
            _syncLayerDebounceTimer = null;
        }
    };

    /**
     * 「예시 값」으로 정보 창을 한 번에 채운다 — 서버에 묻지 않으므로 로딩 표시가 없다.
     * 첫 실행 튜토리얼이 「이 창에 무엇이 나오는지」를 보여 줄 때만 쓴다(OS.demo 가 있을 때 loadAllForDate 가 이리로 보낸다).
     * 예: OS.demo = { wave: 1.5, windSpeed: 8, windDir: 315, ... }  →  바다를 누르면 파고 칸에 '1.5 m' 가 바로 뜬다.
     * 사용자 확정(2026-12-11) 원문: 「꼭 실시간 정보가 아니어도 되니 로딩이 없도록 해줘 조석부분이나 기타 등등부분 말이야.」
     * @param {Object} v - 예시 값 { depth, temp, curSpeed(cm/s), curDir, windSpeed(m/s), windDir, wave, vsby, pressure, sky, rain, sno, tmp, tide }
     * [연계] ← OS.loadAllForDate(같은 파일 — 시트를 열 때·시간 막대를 놓을 때) / 값을 넣는 쪽: onboarding/tutorial_steps.js
     *        → OS.showCard·setCardValue(1.js), OS.renderTideData(3.js), OS.renderAstroCard·renderMoonCard(4.js — 해·달은 계산이라 실제 값)
     */
    OS.renderDemo = function (v) {
        var lat = OS.state.lat, lon = OS.state.lon, d = OS.state.date;
        ['tide', 'astro', 'moon', 'depth', 'temp', 'current', 'wind', 'wave', 'vsby', 'pressure', 'weather'].forEach(function (k) {
            OS.showCard('ocean-card-' + k);
        });
        OS.setCardValue('ocean-val-depth', v.depth.toFixed(1) + ' m');
        OS.setCardValue('ocean-val-temp', v.temp.toFixed(1) + '\u00B0C');
        OS.setCardValue('ocean-val-wave', v.wave.toFixed(1) + ' m');
        OS.setCardValue('ocean-val-vsby', v.vsby + 'km');
        OS.setCardValue('ocean-val-pressure', v.pressure + ' hPa');
        OS.state.rawCrsp = v.curSpeed; OS.state.rawCrdir = v.curDir;
        OS.state.rawWindSpeed = v.windSpeed; OS.state.rawWindDir = v.windDir;
        OS.renderCurrentWindValues();
        ['sky', 'rain', 'sno', 'tmp'].forEach(function (k) {
            var el = document.getElementById('ocean-val-wx-' + k);
            if (el) el.textContent = v[k];
        });
        if (OS.renderAstroCard) OS.renderAstroCard(lat, lon, d);
        if (OS.renderMoonCard) OS.renderMoonCard(lat, lon, d);
        // 어제·내일도 같은 예시를 넘긴다 — 밤늦게는 「다음 물때」가 내일 것이라, 없으면 물때 막대가 「불러오는 중」으로 남는다
        if (OS.renderTideData && v.tide) OS.renderTideData(v.tide, false, d, { lat: lat, lon: lon, yesterday: v.tide, tomorrow: v.tide });
    };
})();
