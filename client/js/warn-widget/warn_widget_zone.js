/**
 * ============================================================================
 * 파일명: client/js/warn-widget/warn_widget_zone.js
 * 역할  : 홈 화면 특보 위젯에서 고른 바다의 「기상예보」(기상청 단기·중기예보) 또는 「윈디」 팝업을 띄운다.
 *         「부이」면 그 부이의 관측 창을 띄운다. 예보·윈디 팝업은 앱의 것 그대로다. 팝업이 닫히면 창도 닫으라고 알린다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : core/config.js(WINDY_URL_MAPPING) · forecast/outlook/forecast.js(showSeaForecastTable) ·
 *                    forecast/outlook/windy.js(showWindyPopup) ·
 *                    forecast/alerts/data.js(fetchBuoyData) · shared/utils/mappings.js(BUOY_MAPPING·BUOY_TYPES) · shared/utils/utils.js(trackUsage)
 *  - 서버 API      : 없음(예보는 forecast.js, 부이는 data.js 가 받는다)
 *  - 마크업        : client/warn_widget_zone.html?show=forecast|windy&zone=부산앞바다 · ?show=buoy&zone=부산앞바다&buoy=부이번호 (#wz-buoy)
 *  - 나를 쓰는 곳  : 안드로이드 warnwidget/WarnWidgetZoneActivity — seagnal-widget://close 로 옮겨 가면 창을 닫는다
 * [로드 순서] 마지막 — 순서 변경 금지
 * ============================================================================
 */
(function () {
    'use strict';
    var q = new URLSearchParams(location.search), zone = q.get('zone'), show = q.get('show');
    var DIR = '북 북북동 북동 동북동 동 동남동 남동 남남동 남 남남서 남서 서남서 서 서북서 북서 북북서'.split(' ');
    var close = function () { location.href = 'seagnal-widget://close'; };
    // 앱 설정 「글자 크기」 — 앱(core/app_init.js FontSizeManager)이 <html> 에 거는 것과 같은 값을 위젯이 셈해 준다. 예: ?rem=17&font=1.13
    if (+q.get('rem')) document.documentElement.style.fontSize = +q.get('rem') + 'px';
    if (+q.get('font')) document.documentElement.style.setProperty('--map-font-scale', +q.get('font'));
    // 주소에 적힌 글이 팝업 제목에 그대로 들어간다 → 앱이 아는 구역 이름만 받는다
    if (!Object.prototype.hasOwnProperty.call(WINDY_URL_MAPPING, zone)) return close();
    // 부이 창 네모 칸의 그림 기호(아래 줄이 바로 창을 열고 끝나므로 그보다 먼저) — [색 이름(warn_widget_zone.html 의 .wz-*), 선]. 파도 파랑 · 바람 주황 · 물과 공기 초록
    var ICON = {
        wave: ['wz-sea', '<path d="M2 9c2.5-3 5-3 7 0s4.5 3 7 0 4-2 6-1M2 16c2.5-3 5-3 7 0s4.5 3 7 0 4-2 6-1"/>'],
        max: ['wz-sea', '<path d="M12 3v13M7 8l5-5 5 5M3 20c3-2 6-2 9 0s6 2 9 0"/>'],
        period: ['wz-sea', '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'],
        wind: ['wz-wind', '<path d="M3 9h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M3 19h7"/>'],
        gust: ['wz-wind', '<path d="M2 7h9M2 12h13M2 17h9M16 6l6 6-6 6"/>'],
        temp: ['wz-air', '<path d="M10 14V5a2 2 0 1 1 4 0v9a4 4 0 1 1-4 0zM12 11v6"/>'],
        humid: ['wz-air', '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>'],
        press: ['wz-air', '<path d="M4 17a9 9 0 1 1 16 0M12 14l4-5"/>']
    };
    if (show === 'buoy') return buoyWindow((BUOY_MAPPING[zone] || []).filter(function (b) { return b.id === q.get('buoy'); })[0]);
    window.trackUsage(show === 'windy' ? 'widget.warn_windy' : 'widget.warn_forecast');
    if (show === 'windy') {
        window.showWindyPopup(zone);
        // 윈디가 다 올 때까지 앱의 물결 고리(css/spinner.css)로 덮는다
        var wait = document.createElement('div'), frame = document.querySelector('.windy-iframe-container iframe');
        wait.id = 'wz-windy'; wait.innerHTML = '<div class="sg-spinner"></div>';
        frame.after(wait);
        frame.addEventListener('load', function () { wait.remove(); });
    } else window.showSeaForecastTable(zone);
    new MutationObserver(function () {
        if (!document.querySelector('#windy-modal, #sea-forecast-modal')) close();
    }).observe(document.body, { childList: true });

    /**
     * 부이 하나의 관측 창. 재지 않는 항목은 적지 않는다. 예: 덕적도 기상부이 — 유의파고 1.7m · 풍속 8.2m/s 북서 …
     * @param {{id:string, name:string, type:string}|undefined} b 없으면(주소가 틀림) 창을 닫는다 [연계] → data.js fetchBuoyData
     */
    function buoyWindow(b) {
        if (!b) return close();
        window.trackUsage('widget.warn_buoy');
        var box = document.getElementById('wz-buoy'), body = box.querySelector('.wz-body');
        box.querySelector('b').textContent = b.name;
        box.querySelector('header span').textContent = BUOY_TYPES[b.type].name;
        box.querySelector('button').onclick = close;
        box.onclick = function (e) { if (e.target === box) close(); };
        box.hidden = false;
        fetchBuoyData().then(function (all) {
            var o = all[b.id], list = document.createElement('dl');
            // 하나도 못 받은 것과 이 부이만 값이 없는 것은 다르다
            if (!Object.keys(all).length) { body.textContent = '관측 자료를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.'; return; }
            var has = function (v) { return v !== null && v !== undefined; };
            // 값마다 네모 칸 하나 — 그림 기호 · 이름 · 값(사용자 2026-12-28 「2안이 좋겠어」). 재지 않는 값은 칸을 만들지 않는다
            var put = function (icon, name, v, unit, digits) {
                if (!has(v)) return;
                var cell = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
                cell.innerHTML = '<svg class="' + ICON[icon][0] + '" viewBox="0 0 24 24" aria-hidden="true">' + ICON[icon][1] + '</svg>';
                dt.textContent = name; dd.textContent = v.toFixed(digits === undefined ? 1 : digits) + unit;
                cell.append(dt, dd); list.append(cell);
            };
            if (o) {
                put('wave', '유의파고', o.waveHeight, 'm'); put('max', '최대파고', o.waveHeightMax, 'm'); put('period', '파주기', o.wavePeriod, '초');
                put('wind', '풍속' + (has(o.windDirection) ? ' · ' + DIR[Math.round(o.windDirection / 22.5) % 16] : ''), o.windSpeed, 'm/s');
                put('gust', '돌풍', o.windGust, 'm/s'); put('temp', '수온', o.waterTemp, '°C'); put('temp', '기온', o.airTemp, '°C');
                put('humid', '습도', o.humidity, '%', 0); put('press', '기압', o.pressure, 'hPa');
            }
            if (!list.children.length) { body.textContent = '해당 부이에서는 기상정보가 관측되지 않았습니다.'; return; }
            var tm = /^\d{4}(\d{2})(\d{2})(\d{2})(\d{2})/.exec(o.tm || '');
            box.querySelector('small').textContent = tm ? tm[1] + '.' + tm[2] + '. ' + tm[3] + ':' + tm[4] + ' 관측' : '';
            body.replaceChildren(list);
        });
    }
})();
