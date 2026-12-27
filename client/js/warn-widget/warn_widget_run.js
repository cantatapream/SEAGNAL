/**
 * ============================================================================
 * 파일명: client/js/warn-widget/warn_widget_run.js
 * 역할  : 특보를 받아 지도에 칠하고, 「지도 창」이면 확인 단추를 잇고 「그림 뽑기」면 다 그려진 지도를
 *         그림 한 장으로 앱 본체에 넘긴다. 자료를 하나라도 못 받으면 그림 대신 실패를 알린다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : warn_widget_boot.js · warn_widget_map.js(window.WarnWidget) · forecast/alerts/data.js(flattenAlertsData) ·
 *                    ocean-map/warnings/ocean_warn_*.js · shared/utils/utils.js(trackUsage)
 *  - 서버 API      : GET /api/warn-widget/state · /api/weather-alerts · /api/gale-status · POST /api/usage
 *  - 마크업        : warn_widget.html #ww-head · #ww-bar · #ww-msg
 *  - 나를 쓰는 곳  : 안드로이드 warnwidget/WarnWidgetMapActivity · WarnWidgetRenderJob — window.SeagnalWarnWidget 으로 결과를 받는다
 * [로드 순서] 마지막 — 순서 변경 금지
 * ============================================================================
 */
(function () {
    'use strict';
    var W = window.WarnWidget, A = window.OceanWarnActive, Z = window.OceanWarnZone, G = window.OceanWarnGale;
    var $ = function (id) { return document.getElementById(id); };
    var app = window.SeagnalWarnWidget;   // 안드로이드 본체
    var track = window.trackUsage;
    window.trackUsage = function () {};   // 색칠 부품이 저절로 세는 「특보구역·현황 켬」은 세지 않는다 — 위젯은 따로 센다

    /** 조건이 참이 될 때까지 기다린다. 예: until(fn, 20000, '구역 모양') → 20초 안에 안 되면 「구역 모양」 실패 */
    function until(ok, ms, name) {
        return new Promise(function (yes, no) {
            var t0 = Date.now();
            (function look() {
                if (ok()) return yes();
                if (Date.now() - t0 > ms) return no(new Error(name + '을(를) 받지 못함'));
                setTimeout(look, 100);
            })();
        });
    }
    function hasFeatures(layer) { return !!(layer && layer.getSource() && layer.getSource().getFeatures().length); }

    /**
     * 특보를 새로 받아 칠한다. 특보가 하나도 없는 날도 구역 선은 보인다.
     * @returns {Promise<void>} 하나라도 못 받으면 실패 — 「못 받음」이 「특보 없음」으로 보이면 안 된다
     * [연계] ← start · 새로 고침(window.WarnWidget.reload) / → data.js flattenAlertsData · ocean_warn_active4.js _activate
     */
    function load() {
        return fetch('/api/warn-widget/state', { cache: 'no-store' }).then(function (r) {
            if (!r.ok) throw new Error('특보 확인 HTTP ' + r.status);
            return r.json();
        }).then(function (s) {
            W.state = s;
            if (!s.fresh) throw new Error('서버의 특보 자료가 오래됨');
            return fetch('/api/weather-alerts', { cache: 'no-store' });
        }).then(function (r) {
            if (!r.ok) throw new Error('특보 HTTP ' + r.status);
            return r.json();
        }).then(function (j) {
            if (!j || !j.current) throw new Error('특보 자료가 비었음');
            flattenAlertsData(j);
            window.setWarnZoneVisible(true);
            G.setVisible(true);
            G.refresh();
            return Promise.all([
                until(function () { return hasFeatures(Z.getMainLayer()) && hasFeatures(Z.getSubLayer()); }, 20000, '특보 구역'),
                until(function () { return G.isReady(); }, 20000, '육지 특보')
            ]);
        }).then(function () {
            A._buildActiveMap();
            A._activate();
            Z.refresh();
        });
    }

    /** 다 그려진 지도의 층들을 한 장으로 합친다. @returns {HTMLCanvasElement} [연계] ← picture */
    W.compose = function () {
        var p = W.picture, out = document.createElement('canvas'), g = out.getContext('2d');
        out.width = Math.round(p.w * p.px); out.height = Math.round(p.h * p.px);
        g.fillStyle = '#ccfcff'; g.fillRect(0, 0, out.width, out.height);
        [].forEach.call(document.querySelectorAll('#ocean-map .ol-layer canvas'), function (c) {
            if (!c.width) return;
            var m = /matrix\(([^)]*)\)/.exec(c.style.transform || ''), t = m ? m[1].split(',').map(Number) : [1 / p.px, 0, 0, 1 / p.px, 0, 0];
            g.globalAlpha = c.parentNode.style.opacity === '' ? 1 : +c.parentNode.style.opacity;
            g.setTransform(t[0] * p.px, t[1] * p.px, t[2] * p.px, t[3] * p.px, t[4] * p.px, t[5] * p.px);
            g.drawImage(c, 0, 0);
        });
        return out;
    };

    /**
     * 위젯 그림 위에 깔 「누름 칸」 — 위젯은 어디를 눌렀는지 알려 주지 않으므로, 지도를 촘촘한 칸으로 나눠 칸마다 어느 구역인지 미리 정한다.
     * 어느 구역인지·무슨 글인지는 앱의 누름(tryHandleClick)과 팝업을 그대로 불러 읽는다(규칙을 또 적지 않는다).
     * 예: → { rows:[[[-1,10],[0,4],…],…], zones:[{ name:'제주도앞바다', badge:'풍랑 주의보', warn:false, text:'발표시각  12월 26일 12시\n…' }] }
     *     rows = 가로줄마다 [구역 번호(-1 = 특보 없음), 이어지는 칸 수]. 한 줄의 칸 수 합은 늘 같다.
     * @param {number} w @param {number} h 지도 크기(화면 점) @returns {{rows:Array, zones:Array}}
     * [연계] ← picture / → ocean_warn_active5.js tryHandleClick·_showBox·_showChildBox·_showGaleBox · 쓰는 곳 WarnWidgetProvider.java
     */
    W.hits = function (w, h) {
        var cols = Math.min(32, Math.max(16, Math.round(w / 12))), rows = Math.round(h * cols / w);
        var cw = w / cols, ch = h / rows, view = W.map.getView(), real = {}, last = null, no = {}, zones = [], out = [];
        view.animate = function (o, cb) { if (cb) cb(); };   // 누른 곳으로 지도를 옮기지 않는다
        ['_showBox', '_showChildBox', '_showGaleBox'].forEach(function (f) {
            real[f] = A[f];
            A[f] = function (z) { last = { f: f, key: f + (z.id || z), args: arguments }; };
        });
        function at(x, y) { last = null; A.tryHandleClick(W.map, { pixel: [x, y], coordinate: W.map.getCoordinateFromPixel([x, y]) }); return last; }
        for (var r = 0; r < rows; r++) {
            var row = [];
            for (var c = 0; c < cols; c++) {
                var x = (c + .5) * cw, y = (r + .5) * ch;
                // 칸 가운데가 비었으면 둘레도 본다 — 좁은 앞바다·작은 섬이 빠지지 않게
                var hit = at(x, y) || at(x - cw / 3, y) || at(x + cw / 3, y) || at(x, y - ch / 3) || at(x, y + ch / 3), i = -1;
                if (hit) {
                    if (!(hit.key in no)) { no[hit.key] = zones.length; zones.push(hit); }
                    i = no[hit.key];
                }
                if (row.length && row[row.length - 1][0] === i) row[row.length - 1][1]++; else row.push([i, 1]);
            }
            out.push(row);
        }
        Object.keys(real).forEach(function (f) { A[f] = real[f]; });
        delete view.animate;
        zones = zones.map(function (z) {
            A[z.f].apply(A, z.args);
            var box = document.querySelector('.warn-active-box'), t = function (e) { return e ? e.textContent.trim() : ''; };
            var lines = [].map.call(box.querySelectorAll('.warn-active-line, .warn-active-section-title'), function (l) {
                var k = l.querySelector('.warn-active-key');
                // 「(내일)」은 뺀다 — 위젯 그림은 자정을 넘겨 남을 수 있다
                return (k ? t(k) + '  ' + t(l.querySelector('.warn-active-val')) : t(l)).replace(/일\([^)]*\)/g, '일');
            });
            var badge = box.querySelector('.warn-om-badge');
            var info = { name: t(box.querySelector('.warn-active-box-title')), badge: t(badge), warn: !!badge && badge.classList.contains('warn'), text: lines.join('\n') };
            A._hideBox();
            return info;
        });
        return { rows: out, zones: zones };
    };

    function picture() {
        load().then(function () {
            return document.fonts.load('700 12px Pretendard', '가').catch(function () {});
        }).then(function () {
            return new Promise(function (yes, no) {
                setTimeout(function () { no(new Error('지도를 다 그리지 못함')); }, 30000);
                W.map.once('rendercomplete', yes);
                W.map.getLayers().forEach(function (l) { l.changed(); });
                W.map.render();
            });
        }).then(function () {
            var png = W.compose().toDataURL('image/png'), more = W.hits(W.picture.w, W.picture.h);
            more.deviceId = window.seagnalDeviceId();   // 위젯에서 구역을 누른 것도 같은 휴대폰으로 세게
            app.picture(png, JSON.stringify(more));
            if (W.count === 'update') track('widget.warn_update');
            if (W.count === 'refresh') track('widget.warn_refresh');
        }).catch(function (e) { console.warn('[WarnWidget]', e); app.fail(String(e && e.message || e)); });
    }

    function windowMode() {
        var say = function (t) { $('ww-msg').textContent = t || ''; };
        // 팝업을 앱이 여는 길 그대로 쓰고, 뜬 순간을 센다
        W.map.on('singleclick', function (e) {
            A.tryHandleClick(W.map, e);
            setTimeout(function () { if (document.querySelector('.warn-active-box')) track('widget.warn_zone'); }, 800);
        });
        $('ww-all').addEventListener('click', function () { A._hideBox(); W.show(null); });
        $('ww-pin').addEventListener('click', function () { app.pin(JSON.stringify(W.now())); });
        W.reload = function () {
            $('ww-refresh').disabled = $('ww-pin').disabled = true; say('');
            return load().then(function () {
                $('ww-time').textContent = new Date(W.state.at + 9 * 36e5).toISOString().slice(11, 16) + ' 확인';
                $('ww-pin').disabled = false;
            }).catch(function (e) {
                console.warn('[WarnWidget]', e);
                $('ww-time').textContent = '확인 못 함';
                say('특보를 불러오지 못했습니다. 새로 고침을 눌러 주세요.');
            }).then(function () { $('ww-refresh').disabled = false; });
        };
        $('ww-refresh').addEventListener('click', function () { track('widget.warn_refresh'); W.reload(); app.refresh(); });
        $('ww-close').addEventListener('click', function () { app.close(); });
        track('widget.warn_open');
        W.reload();
    }

    if (W.picture) picture(); else windowMode();
})();
