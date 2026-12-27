/**
 * ============================================================================
 * 파일명: client/js/tide-widget/tide_widget_sync.js
 * 역할  : 안드로이드 홈 화면의 「조석 위젯」에 즐겨찾기(★)한 조석 지점과 그 지점의 조석표를 넘긴다.
 *         (초보자용: 위젯은 앱 화면의 저장소를 못 읽는다 — 그래서 앱이 켜질 때·즐겨찾기가 바뀔 때 여기서 복사해 준다.
 *          조석표를 통째로 넘기므로 통신이 안 되는 바다에서도 위젯이 나온다)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : ocean-map/layers/tide_points_layer.js(window.TidePoints — favIds·toggleFav·monthRows·'tidepoints:fav' 신호) ·
 *                    assets/vendor/suncalc(해·달 시각)
 *  - 앱 본체       : android/.../tidewidget/TideWidgetPlugin.java(Capacitor.Plugins.SeagnalTideWidget — 앱 화면) ·
 *                    TideWidgetPickActivity.java(window.SeagnalTideWidgetPick — 위젯의 지도 창)
 *  - 서버 API      : 없음(tide_data/points_<연도>/ 정적 파일을 TidePoints 가 받는다)
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : index2.html(앱 화면 — 저절로 돈다) · tide_widget_pick.js(지도 창 — window.TideWidgetSync.sync)
 * [로드 순서] tide_points_layer.js 다음
 * ============================================================================
 * 물때 이름(「11물」)은 여기서 날짜마다 계산해 함께 넘긴다 — 음력 표를 자바에 한 번 더 적으면 두 곳이 갈린다.
 */
(function () {
    'use strict';

    var START_DELAY_MS = 5000;   // 앱을 켠 직후의 특보·지도 요청과 겹치지 않게 조금 늦춘다
    var _running = null, _again = false;
    var _touched = {};           // 이 화면에서 ☆ 를 누른 때 {id: 밀리초} — 지도 창에서 고른 것보다 나중이면 이쪽이 맞다

    /**
     * 앱 본체와 말하는 길. 앱 화면은 Capacitor 플러그인, 지도 창은 JavascriptInterface. 둘 다 없으면(웹·아이폰·옛 앱) null.
     * @returns {{state:function():Promise<object>, save:function(object):Promise}|null}
     */
    function _native() {
        var pick = window.SeagnalTideWidgetPick;
        if (pick) {
            return {
                state: function () { return new Promise(function (ok) { ok(JSON.parse(pick.state())); }); },
                save: function (o) { return pick.save(JSON.stringify(o)) ? Promise.resolve() : Promise.reject(new Error('위젯 저장 실패')); }
            };
        }
        var P = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.SeagnalTideWidget;
        if (!P) return null;
        return {
            state: function () { return P.state().then(function (r) { return JSON.parse(r.json); }); },
            save: function (o) { return P.save({ json: JSON.stringify(o) }); }
        };
    }

    /** 한국 날짜의 오늘 'YYYYMMDD'. 예: 2026-12-27 23:30 KST → '20261227' */
    function _today() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10).replace(/-/g, ''); }

    /**
     * 'HH:MM (높이)' 묶음 → [분, 높이, 종류]. 예: _ev(['12:28 (299)'], 'h') → [[748, 299, 'h']]
     * [연계] ← _days (TidePoints.monthRows 의 high·low)
     */
    function _ev(list, kind) {
        return list.map(function (s) {
            var m = /^(\d\d):(\d\d) \((-?[\d.]+)\)$/.exec(s);
            return m ? [m[1] * 60 + +m[2], Math.round(+m[3]), kind] : null;
        }).filter(Boolean);
    }

    /** 시각 → 한국 시계의 분. 그날 뜨거나 지지 않으면 null. 예: 07:36 KST → 456 */
    function _min(d) { return d && !isNaN(d) ? Math.floor(((+d + 9 * 3600000) % 86400000) / 60000) : null; }
    /**
     * 그날의 일출·일몰(s)·월출·월몰(n)·달 위상(p)을 붙인다 — 앱 화면(tide.js getAstronomyInfo)과 같은 SunCalc 계산.
     * 예: _sky(서귀포, 20261227, {}) → {s:[456,1054], n:[1268,613], p:0.615}
     * [연계] ← _days / → TideWidgetStore.Tide
     */
    function _sky(pt, date, o) {
        var SC = window.SunCalc;
        if (!SC) return o;   // 못 불러왔으면 해·달만 빠지고 조석은 그대로 넘어간다
        var noon = new Date(Date.UTC(Math.floor(date / 10000), Math.floor(date / 100) % 100 - 1, date % 100, 3));   // 한국 정오
        var sun = SC.getTimes(noon, pt.lat, pt.lon), moon = SC.getMoonTimes(noon, pt.lat, pt.lon);
        o.s = [_min(sun.sunrise), _min(sun.sunset)];
        o.n = [_min(moon.rise), _min(moon.set)];
        o.p = Math.round(SC.getMoonIllumination(noon).phase * 1000) / 1000;
        return o;
    }

    /**
     * 한 지점의 날짜별 조석표를 위젯이 읽는 모양으로 모은다.
     * 예: _days(pt) → {"20261227":{m:"11물", e:[[346,-11,"l"],[748,299,"h"],[1126,74,"l"]], f:88, s:[456,1054], n:[1268,613], p:0.615}, …}
     * @param {object} pt @returns {Promise<object|null>} 받은 날이 하나도 없으면 null
     */
    function _days(pt) {
        var T = window.TidePoints, yms = [];
        for (var ym = T.months[0]; ym <= T.months[1]; ym = T.addMonth(ym, 1)) yms.push(ym);
        return Promise.all(yms.map(function (y) { return T.monthRows(pt, y); })).then(function (months) {
            var out = {};
            months.forEach(function (rows) {
                rows.forEach(function (r) {
                    out[r.date] = _sky(pt, r.date, { m: r.mul, e: _ev(r.high, 'h').concat(_ev(r.low, 'l')).sort(function (a, b) { return a[0] - b[0]; }), f: r.flow });
                });
            });
            // 한 해 파일을 못 받으면 그 해의 달이 통째로 빈다 — 반쪽을 넘기면 멀쩡하던 위젯 자료를 덮어쓴다. 다음에 다시 받는다
            return months.every(function (rows) { return rows.length; }) ? out : null;
        });
    }

    /** 실제로 한 번 맞춘다. @returns {Promise<number[]>} 위젯에 들어간 지점 id 목록 */
    function _once(N) {
        var T = window.TidePoints, inPick = !!window.SeagnalTideWidgetPick;
        return N.state().then(function (st) {
            if (!inPick) {
                T.reloadFav();
                // 지도 창에서 고른 것 — 저장소로 이미 와 있으면 그대로, 안 왔으면 여기서 맞춘다
                Object.keys(st.picked).forEach(function (id) {
                    var p = st.picked[id];
                    if (!(_touched[id] > p.at) && T.isFav(+id) !== p.on) T.toggleFav(+id);
                });
            }
            var favs = T.favIds(), today = _today();
            var need = favs.filter(function (id) { return !st.saved[id] || (st.widgets > 0 && st.saved[id] !== today); });
            var same = favs.join() === st.order.join();
            if (same && !need.length && !Object.keys(st.picked).length) return favs;
            return (favs.length ? T.loadIndex() : Promise.resolve([])).then(function (pts) {
                if (favs.length && !pts.length) throw new Error('지점 목록을 못 받음');
                var by = {}, data = {};
                pts.forEach(function (p) { by[p.id] = p; });
                return Promise.all(need.filter(function (id) { return by[id]; }).map(function (id) {
                    return _days(by[id]).then(function (d) { if (d) data[id] = { at: today, days: d }; });
                })).then(function () {
                    var points = favs.filter(function (id) { return by[id] && (data[id] || st.saved[id]); })
                        .map(function (id) { return { id: id, name: by[id].name, lat: by[id].lat, lon: by[id].lon }; });
                    return N.save({ points: points, data: data, picked: st.picked }).then(function () { return points.map(function (p) { return p.id; }); });
                });
            });
        });
    }

    /**
     * 즐겨찾기를 위젯에 맞춘다. 도는 중에 또 부르면 끝난 뒤 한 번 더 돈다(그 사이 바뀐 즐겨찾기를 놓치지 않게).
     * 예: TideWidgetSync.sync() → Promise<[72, 1211]>
     * @returns {Promise<number[]>} [연계] ← 아래 신호들 · tide_widget_pick.js
     */
    function sync() {
        var N = _native();
        if (!N || !window.TidePoints) return Promise.resolve([]);
        if (_running) { _again = true; return _running; }
        _running = (function loop() {
            _again = false;
            return _once(N).then(function (ids) { return _again ? loop() : ids; });
        })();
        var done = function () { _running = null; };
        _running.then(done, done);
        return _running;
    }
    function _quiet() { sync().catch(function (e) { console.warn('[TideWidget] 위젯에 넘기지 못함(다음에 다시):', e); }); }

    window.TideWidgetSync = { sync: sync, _t: { ev: _ev, days: _days } };

    /** 앱 설정 「글자 크기」를 위젯에 알린다 — 위젯은 앱 화면의 저장소를 못 읽는다. [연계] ← core/app_init.js FontSizeManager(data-font-size) */
    function _font() {
        var P = window.Capacitor.Plugins && window.Capacitor.Plugins.SeagnalTideWidget;
        if (P && P.font) P.font({ size: document.documentElement.getAttribute('data-font-size') || 'medium' }).catch(function () { /* 옛 앱 */ });
    }

    if (!window.SeagnalTideWidgetPick && window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) {
        window.addEventListener('load', function () { setTimeout(_quiet, START_DELAY_MS); _font(); });
        window.addEventListener('fontsizechange', _font);
        window.addEventListener('tidepoints:fav', function (e) { _touched[e.detail.id] = Date.now(); _quiet(); });
        document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') _quiet(); });
    }
})();
