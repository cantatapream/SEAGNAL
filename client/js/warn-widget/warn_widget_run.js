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
 *  - 마크업        : warn_widget.html #ww-head · #ww-bar · #ww-msg · #ww-guide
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

    /** 확인한 때를 위젯 제목 옆과 같은 꼴로 적는다(한국 시각). 예: → '12.27.(일) 16:05 기준' [연계] ← windowMode · 같은 꼴 WarnWidgetProvider.basis */
    function basis(ms) {
        var d = new Date(ms + 9 * 36e5), two = function (n) { return (n < 10 ? '0' : '') + n; };
        return two(d.getUTCMonth() + 1) + '.' + two(d.getUTCDate()) + '.(' + '일월화수목금토'[d.getUTCDay()] + ') ' + two(d.getUTCHours()) + ':' + two(d.getUTCMinutes()) + ' 기준';
    }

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
            if (!W.view && !W.fitted) W.show(W.interest());   // 저장한 화면이 없으면 관심해역이 모두 보이게. 구역 모양이 있어야 셈할 수 있어 여기서 한다
            W.fitted = true;   // 창에서 새로 고침을 눌러도 옮겨 둔 지도를 되돌리지 않는다
            A._buildActiveMap();
            A._activate();
            Z.refresh();
        });
    }

    /**
     * 위젯 그림의 구역 이름표가 서로 겹치거나 가장자리에서 잘리지 않게 자리를 비킨다. 비킬 곳이 없으면 그 이름만 뺀다(눌러 보면 이름이 나온다).
     * 앱에서는 확대하면 풀리지만 위젯은 그림 한 장이라 확대할 수 없다.
     * 예: 전남과 제주 사이 — 「남해서부서쪽먼바다」가 「제주도북부앞바다」를 피해 위로 옮겨 간다
     * [연계] ← picture / → 앱 색칠 부품이 만든 이름표 글자(ol.style.Text)를 읽고 자리(offset)만 바꾼다
     */
    W.spread = function () {
        var view = W.map.getView(), res = view.getResolution(), size = W.map.getSize(), kept = [], names = [], big = [], g = document.createElement('canvas').getContext('2d');
        var layers = W.map.getLayers().getArray().filter(function (l) { return l instanceof ol.layer.Vector && l.getVisible(); });
        for (var k = 1.1; k < W.font - .04; k += .1) big.push({ k: k });   // 1 배에서 설정한 크기까지 조금씩 키워 본다
        if (W.font > 1) big.push({ k: W.font });
        var list = function (s) { return !s ? [] : Array.isArray(s) ? s : [s]; };
        var isName = function (s) { return !!s.getText() && /[가-힣]/.test(s.getText().getText() || ''); };
        /** 이 층의 구역마다 지금 글자 크기의 이름표가 놓일 자리와 넓이를 into 에 모은다. */
        function collect(l, draw, spot, into) {
            l.getSource().getFeatures().forEach(function (f) {
                var geo = f.getGeometry(), many = geo.getType() === 'MultiPolygon', styles = list(draw(f, res)), style = styles.filter(isName)[0];
                if (!style) return;
                var t = style.getText(), lines = t.getText().split('\n');
                g.font = t.getFont();
                var w = Math.max.apply(null, lines.map(function (s) { return g.measureText(s).width; })) + 3, h = lines.length * (parseFloat(/([\d.]+)px/.exec(t.getFont())[1]) * 1.25) + 2;
                // 이름표는 조각마다 하나씩 그려진다. 가장 큰 조각을 기준으로 옮긴다
                (many ? geo.getInteriorPoints().getCoordinates() : [geo.getInteriorPoint().getCoordinates()]).forEach(function (c) {
                    var p = W.map.getPixelFromCoordinate(c);
                    if (into === names && !t.getOverflow() && c[2] / res < w) return;   // 지도가 스스로 숨기는 이름표
                    if (p[0] < -w || p[1] < -h || p[0] > size[0] + w || p[1] > size[1] + h) return;
                    into.push({ f: f, at: c, spot: spot, styles: styles, geo: geo, x: p[0] + t.getOffsetX(), y: p[1] + t.getOffsetY(), w: w, h: h, area: ol.extent.getArea(geo.getExtent()) });
                });
            });
        }
        layers.forEach(function (l) {
            var draw = l.getStyleFunction(), spot = new Map();
            window.MapFont.set(1); collect(l, draw, spot, names);
            big.forEach(function (b) { window.MapFont.set(b.k); collect(l, draw, spot, b.names = b.names || []); });
            window.MapFont.set(W.font);
            l.setStyle(function (f, r) {
                var to = spot.get(f);
                if (to === undefined) return draw(f, r);
                return (to ? to.styles : list(draw(f, r))).flatMap(function (one) {
                    if (!one.getText()) return one;
                    var c = one.clone();
                    if (to && !(to.at && isName(one))) c.setText(moved(one, to)); else if (isName(one)) c.setText(null);
                    return to && to.at && isName(one) ? [c, new ol.style.Style({ geometry: new ol.geom.Point(to.at), text: moved(one, to), zIndex: one.getZIndex() })] : c;
                });
            });
        });
        /** 비켜 놓은 이름표 글자. */
        function moved(style, to) {
            var t = style.getText().clone();
            t.setOffsetX(t.getOffsetX() + to.dx); t.setOffsetY(t.getOffsetY() + to.dy);
            return t;
        }
        /** 이름표 n 이 놓일 수 있는 가장 가까운 자리. old 는 자기 자신의 앞선 자리라 겹쳐도 된다. 없으면 null */
        function room(n, old) {
            for (var r = 0; r <= 72; r += 6) for (var k = 0; k < (r ? 12 : 1); k++) {
                var dx = Math.round(r * Math.sin(k * Math.PI / 6)), dy = -Math.round(r * Math.cos(k * Math.PI / 6)), x = n.x + dx, y = n.y + dy;
                if (x - n.w / 2 < 2 || y - n.h / 2 < 2 || x + n.w / 2 > size[0] - 2 || y + n.h / 2 > size[1] - 2) continue;
                if (r && !n.geo.intersectsCoordinate(W.map.getCoordinateFromPixel([x, y]))) continue;   // 이름은 제 구역 위에
                if (kept.some(function (o) { return o !== old && Math.abs(o.x - x) < (o.w + n.w) / 2 && Math.abs(o.y - y) < (o.h + n.h) / 2; })) continue;
                return { f: n.f, at: n.at, area: n.area, x: x, y: y, w: n.w, h: n.h, dx: dx, dy: dy, styles: n.styles };
            }
            return null;
        }
        // 이름표를 「작게」 크기로 하나씩 놓는다. 좁은 구역 먼저 — 넓은 구역은 비킬 곳이 많다
        names.sort(function (a, b) { return a.area - b.area; }).forEach(function (n) {
            if (n.spot.get(n.f)) return;
            var at = room(n);
            n.spot.set(n.f, at && { dx: at.dx, dy: at.dy, styles: at.styles });
            if (at) kept.push(at);
        });
        // 그다음 한 단계씩 다 함께 키운다. 옆 이름과 부딪치면 그 이름만 앞 단계에 머문다 — 글자를 키웠다고 구역 이름이 사라지거나 몇 개만 커지지 않게
        big.forEach(function (b) {
            b.names.forEach(function (n) {
                var i = kept.findIndex(function (o) { return o.f === n.f && o.at[0] === n.at[0] && o.at[1] === n.at[1]; });
                var at = i < 0 ? null : room(n, kept[i]);
                if (!at) return;
                kept[i] = at;
                n.spot.set(n.f, { dx: at.dx, dy: at.dy, styles: at.styles, at: n.at.slice(0, 2) });   // 구역보다 넓은 이름은 지도가 숨기므로 한 점에 붙인다
            });
        });
    };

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

    var KIND = { wave: '풍랑', typhoon: '태풍', gale: '강풍' };

    /**
     * 특보 이름 배지 그림 — 지도에서 그 구역을 칠한 색·무늬·테두리 그대로(사용자 2026-12-27 「그 특보 구역의 색상과 그 스타일에 맞게」).
     * 색과 무늬를 여기에 또 적지 않고 지도가 쓰는 값(ocean_warn_active1.js _const)과 무늬 함수를 읽는다 — 앱의 색을 바꾸면 배지도 따라 바뀐다.
     * 예: ('wave', '경보', '') → 남색 바탕 + 붉은 빗금 + 짙은 남색 굵은 테두리의 「풍랑경보」 / ('gale', 'upcoming', '') → 초록 점선 테두리의 「강풍예비」
     * 글자는 띄어 쓰지 않는다(사용자 2026-12-27 「풍랑주의보 이렇게 다 모두 붙여야」).
     * @param {string} key 'wave'|'typhoon'|'gale' @param {string} stage 'upcoming'|'주의보'|'경보' @param {string} trend 'up'|'down'|''(이름 옆 세모)
     * @param {boolean} [land] 육지 구역인가 — 발효 전에 점무늬 없이 점선만 @returns {{text:string, pic:string, line:string}} line = 팝업에서 이 배지와 같은 말인 줄 · pic = 높이 18점 PNG(구역 이름 글자 높이와 같게 — 사용자 2026-12-27)
     * [연계] ← badgeOf / → ocean_warn_active3.js _stripeFillPattern·_dotFillPattern
     */
    W.badge = function (key, stage, trend, land) {
        var K = A._const, pal = K.ALERT_COLORS[key], up = stage === 'upcoming', warn = stage === '경보', U = K.UPCOMING;
        var text = KIND[key] + (up ? '예비' : stage), mark = trend === 'up' ? '▲' : trend === 'down' ? '▼' : '';
        var c = document.createElement('canvas'), g = c.getContext('2d'), dpr = window.devicePixelRatio || 1, H = 18, font = 'bold 11px "Pretendard", sans-serif';
        g.font = font;
        var tw = g.measureText(text).width, w = Math.ceil(tw + 12 + (mark ? 12 : 0)), line = (up ? (land ? U.landWidth : U.seaWidth) : warn ? 2.6 : 1.5) * .75;   // 배지가 작아 선은 지도의 3/4 굵기
        c.width = Math.round(w * dpr); c.height = Math.round(H * dpr);
        // 무늬 타일은 화면 점 단위로 만들어져 있다 → 칠할 때는 배율을 걸지 않는다
        var shape = function (inset, r) {
            var a = inset * dpr, x2 = c.width - a, y2 = c.height - a; r *= dpr;
            g.beginPath(); g.moveTo(a + r, a); g.arcTo(x2, a, x2, y2, r); g.arcTo(x2, y2, a, y2, r); g.arcTo(a, y2, a, a, r); g.arcTo(a, a, x2, a, r); g.closePath();
        };
        var base = 'rgba(' + pal.rgb + ',' + K.STAGE_FILL_ALPHA[stage] + ')';
        shape(0, 5); g.fillStyle = land ? '#ffffff' : '#ccfcff'; g.fill();   // 지도 바탕(육지 흰색·바다 하늘색) — 그 위에 칠해야 지도와 같은 색이 된다
        g.fillStyle = up ? (land ? 'transparent' : A._dotFillPattern(pal.rgb)) : warn ? A._stripeFillPattern(base, pal.stripe) : base; g.fill();
        shape(line / 2, 5 - line / 2);
        g.lineWidth = line * dpr;
        g.strokeStyle = up ? 'rgba(' + pal.rgb + ',' + U.strokeAlpha + ')' : warn ? 'rgb(' + pal.dark + ')' : 'rgba(' + pal.rgb + ',' + K.STROKE_ALPHA + ')';
        g.setLineDash(up ? (land ? U.landDash : U.seaDash).map(function (n) { return n * .75 * dpr; }) : []);
        g.stroke();
        g.setLineDash([]); g.scale(dpr, dpr); g.font = font; g.textBaseline = 'middle'; g.lineJoin = 'round';
        var put = function (t, x, color) { g.lineWidth = 2.5; g.strokeStyle = 'rgba(255,255,255,0.95)'; g.strokeText(t, x, H / 2 + .5); g.fillStyle = color; g.fillText(t, x, H / 2 + .5); };
        put(text, 6, '#0b2545');
        if (mark) put(mark, 6 + tw + 1, trend === 'up' ? '#ff3b3b' : '#10b981');
        return { text: text, line: KIND[key] + (up ? '주의보 발표' : stage + ' 발효'), pic: c.toDataURL('image/png') };
    };

    /** 누른 구역의 배지 — 그 구역이 지도에서 칠해진 종류·단계 그대로. 색칠이 없으면 null. @param {string} f 앱이 부른 팝업 함수 @param {IArguments|Array} args 그 인자 [연계] ← W.hits · windowMode */
    function badgeOf(f, args) {
        var z = args[0];
        if (f === '_showGaleBox') return W.badge(z.kind === '태풍' ? 'typhoon' : 'gale', z.upcoming ? 'upcoming' : z.level, G.trendOf(z), true);
        var info = f === '_showBox' ? A._state.activeMap[z] : A._buildChildInfoForStyle(z);
        return info && info.paletteKey ? W.badge(info.paletteKey, info.stage, f === '_showBox' ? A._zoneTrendOf(z, info) : '') : null;
    }

    /**
     * 「다가오는 특보」인가 — 지금 발효 중인 특보의 급이나 종류가 바뀐다고 발표된 것만이다. 새로 내려질 예비특보는 아니다.
     * 사용자 2026-12-27: 「주의보에서 경보로 격상되거나 또는 경보에서 주의보로 격화되거나 또는 예를 들면 풍랑에서 태풍으로 그 종류가 격상되고 태풍에서 풍랑으로 격화될 때 … 그것이 격화될 것이라는 것이 발표가 되었을 때」(격화 = 격하)
     * 예: 풍랑주의보 발효 중 + 풍랑경보 발표 → true / 풍랑주의보 발효 중 + 풍랑 예비특보 → false / 강풍주의보 발효 중 + 해제 뒤 다시 강풍주의보 → false / 발효 중인 것 없음 → false
     * @param {{warnType:string, level:string}} up 아직 발효 전인 것 @param {Array} now 지금 발효 중인 것들 @returns {boolean} [연계] ← tidy
     */
    W.isChange = function (up, now) {
        return /주의보|경보/.test(up.level) && now.length > 0 && !now.some(function (n) { return n.warnType === up.warnType && n.level === up.level; });
    };

    /**
     * 앱 팝업의 글을 위젯에 맞게 다듬는다.
     *  ① 급·종류가 바뀌는 것이 아니면 「다가오는 특보」 제목 아래에 두지 않고, 그 줄을 「풍랑예비」로 적는다(발표만 된 경보는 급을 알 수 있게 「강풍경보 발표」로 둔다).
     *  ② 첫 특보의 줄이 배지와 같은 말이면 지운다 — 사용자 2026-12-27 「위에 배지가 들어가 있고 … 굳이 풍랑주의보 발효와 같은 한 줄이 들어갈 필요가 없을 것 같고」.
     * @param {string} f 앱이 부른 팝업 함수 @param {IArguments|Array} args 그 인자 @param {{text:string, line:string}|null} b 배지 [연계] ← W.hits · windowMode
     */
    function tidy(f, args, b) {
        var z = args[0], box = document.querySelector('.warn-active-box'), now = [], ups = [];
        if (f === '_showGaleBox') { (z.upcoming ? ups : now).push({ warnType: z.kind || '강풍', level: z.level }); if (z.next) ups.push({ warnType: z.next.kind || '강풍', level: z.next.level }); }
        else if (f === '_showBox') { now = A._state.activeMap[z].allCurrents; ups = A._state.activeMap[z].allUpcomings; }
        if (box.dataset.tidy) return;   // 지도 창에서는 팝업을 열 때 이미 다듬었다
        box.dataset.tidy = '1';
        var items = box.querySelectorAll('.warn-active-item'), title = box.querySelector('.warn-active-section-title'), change = false;
        ups.forEach(function (u, i) {   // 팝업은 발효 중 → 발효 전 차례로 한 칸씩 적는다(ocean_warn_active5.js _boxHtml)
            if (W.isChange(u, now)) { change = true; return; }
            var item = items[now.length + i];
            if (u.level !== '경보') item.querySelector('.warn-active-type').textContent = '• ' + String(u.warnType).replace(/예비$/, '') + '예비';
            if (title) title.parentNode.insertBefore(item, title);
        });
        if (title && !change) title.remove();
        var first = items[0] && items[0].querySelector('.warn-active-type'), t = first && first.textContent.replace(/^[•\s]+/, '').trim();
        if (b && first && (t === b.text || t === b.line)) first.remove();
    }

    /**
     * 그 바다의 부이 이름과 번호. 같은 이름이 둘이면 등표 쪽에 「등표」를 붙여 가린다.
     * 예: '부산앞바다' → […, { id:'22…', name:'오륙도' }, { id:'9…', name:'오륙도 등표' }] / 부이가 없는 바다·육지 → []
     * 파고는 여기 싣지 않는다 — 이 글은 특보가 바뀔 때만 새로 만들어져 몇 시간 묵는다. 파고는 약 10분마다 받는 /api/warn-widget/state 에 있다.
     * @param {string} sea 앱이 쓰는 바다 구역 이름 [연계] ← W.hits / → mappings.js BUOY_MAPPING
     */
    W.buoys = function (sea) {
        var all = BUOY_MAPPING[sea] || [];
        return all.map(function (b) {
            var twin = b.type === 'L' && all.some(function (o) { return o !== b && o.name === b.name; });
            return { id: b.id, name: b.name + (twin ? ' 등표' : '') };
        });
    };

    /**
     * 위젯 그림 위에 깔 「누름 칸」 — 위젯은 어디를 눌렀는지 알려 주지 않으므로, 지도를 촘촘한 칸으로 나눠 칸마다 어느 구역인지 미리 정한다.
     * 어느 구역인지·무슨 글인지는 앱의 누름(tryHandleClick)과 팝업을 그대로 불러 읽는다(규칙을 또 적지 않는다).
     * 예: → { rows:[[[-1,10],[0,4],…],…], zones:[{ name:'제주도앞바다', badge:'풍랑주의보', pic:0, text:'발표시각  12월 26일 12시\n…', up:'다가오는 특보\n• 풍랑경보 발표\n…' }], badges:['data:image/png;base64,…'] }
     *     pic = badges 의 몇 번째 그림인가(같은 배지를 쓰는 구역이 많아 그림은 한 번만 싣는다. 배지가 없으면 -1)
     *     up = 중간선 아래에 적을 글(없으면 '') — 앱 팝업처럼 지금 특보와 다가오는 특보를 선으로 나눈다(사용자 2026-12-27 「중간선으로 구분」)
     *     sea = 앱이 쓰는 바다 구역 이름(「기상예보」·「윈디로 보기」가 쓴다. 육지 구역은 '' — 해상 예보가 없다). 특보가 없는 바다도 싣는다(배지 없음)
     *     buoys = 그 바다의 부이(W.buoys)
     *     rows = 가로줄마다 [구역 번호(-1 = 구역 없음), 이어지는 칸 수]. 한 줄의 칸 수 합은 늘 같다.
     * @param {number} w @param {number} h 지도 크기(화면 점) @returns {{rows:Array, zones:Array, badges:Array<string>}}
     * [연계] ← picture / → ocean_warn_active5.js tryHandleClick·_showBox·_showChildBox·_showGaleBox · 쓰는 곳 WarnWidgetProvider.java
     */
    W.hits = function (w, h) {
        var cols = Math.min(32, Math.max(16, Math.round(w / 12))), rows = Math.round(h * cols / w);
        var cw = w / cols, ch = h / rows, view = W.map.getView(), real = {}, last = null, no = {}, zones = [], out = [], badges = [];
        view.animate = function (o, cb) { if (cb) cb(); };   // 누른 곳으로 지도를 옮기지 않는다
        ['_showBox', '_showChildBox', '_showGaleBox'].forEach(function (f) {
            real[f] = A[f];
            A[f] = function (z) { last = { f: f, key: f + (z.id || z), args: arguments }; };
        });
        /** 특보가 없는 바다 — 그 구역의 예보·윈디를 볼 수 있게 구역만 알아낸다. 앱이 윈디 자리를 아는 구역(우리 특보 구역)만 */
        function calm(x, y) {
            var f = Z.getMainSource().getFeaturesAtCoordinate(W.map.getCoordinateFromPixel([x, y])).filter(function (q) { return WINDY_URL_MAPPING[Z.getMainZoneName(q)]; })[0];
            return f ? { key: 'calm' + Z.getMainZoneName(f), sea: Z.getMainZoneName(f) } : null;
        }
        function at(x, y) { last = null; A.tryHandleClick(W.map, { pixel: [x, y], coordinate: W.map.getCoordinateFromPixel([x, y]) }); return last; }
        for (var r = 0; r < rows; r++) {
            var row = [];
            for (var c = 0; c < cols; c++) {
                var x = (c + .5) * cw, y = (r + .5) * ch;
                // 칸 가운데가 비었으면 둘레도 본다 — 좁은 앞바다·작은 섬이 빠지지 않게
                var hit = at(x, y) || at(x - cw / 3, y) || at(x + cw / 3, y) || at(x, y - ch / 3) || at(x, y + ch / 3) || calm(x, y), i = -1;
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
            if (!z.f) return { name: window.ZoneSplit.displayName(z.sea).replace(/\s+/g, ''), badge: '', pic: -1, text: '기준 시각에 내려진 특보 없음', up: '', sea: z.sea, buoys: W.buoys(z.sea) };
            A[z.f].apply(A, z.args);
            var box = document.querySelector('.warn-active-box'), t = function (e) { return e ? e.textContent.trim() : ''; };
            var b = badgeOf(z.f, z.args), n = b ? badges.indexOf(b.pic) : -1;
            tidy(z.f, z.args, b);
            var lines = function (el) { return el ? [].map.call(el.querySelectorAll('.warn-active-line, .warn-active-section-title'), function (l) {
                var k = l.querySelector('.warn-active-key');
                // 「(내일)」은 뺀다 — 위젯 그림은 자정을 넘겨 남을 수 있다
                return (k ? t(k) + '  ' + t(l.querySelector('.warn-active-val')) : t(l)).replace(/일\([^)]*\)/g, '일');
            }).join('\n') : ''; };
            var up = box.querySelector('.warn-active-section-upcoming');   // 발효 중인 특보 아래에 중간선으로 나뉘는 칸(발효 중인 것이 없으면 이 칸이 따로 없다)
            if (b && n < 0) n = badges.push(b.pic) - 1;
            var info = { name: t(box.querySelector('.warn-active-box-title')).replace(/\s+/g, ''), badge: b ? b.text : '', pic: n, text: lines(box.querySelector('.warn-active-section')), up: lines(up), sea: z.f === '_showBox' ? z.args[0] : z.f === '_showChildBox' ? z.args[1] || '' : '' };
            info.buoys = W.buoys(info.sea);
            A._hideBox();
            return info;
        });
        return { rows: out, zones: zones, badges: badges };
    };

    function picture() {
        load().then(function () {
            return document.fonts.load('700 12px Pretendard', '가').catch(function () {});
        }).then(function () {
            return new Promise(function (yes, no) {
                setTimeout(function () { no(new Error('지도를 다 그리지 못함')); }, 30000);
                W.map.renderSync();   // 화면 점과 좌표를 바꾸는 셈이 준비된 뒤에
                W.spread();
                W.map.once('rendercomplete', yes);
                W.map.getLayers().forEach(function (l) { l.changed(); });
                W.map.render();
            });
        }).then(function () { return Promise.all(W.keeping); }).then(function () {
            var png = W.compose().toDataURL('image/png'), more = W.hits(W.picture.w, W.picture.h);
            more.deviceId = window.seagnalDeviceId();   // 위젯에서 구역을 누른 것도 같은 휴대폰으로 세게
            app.picture(png, JSON.stringify(more));
            if (W.count === 'update') track('widget.warn_update');
            if (W.count === 'refresh') track('widget.warn_refresh');
        }).catch(function (e) { console.warn('[WarnWidget]', e); app.fail(String(e && e.message || e)); });
    }

    function windowMode() {
        var say = function (t) { $('ww-msg').textContent = t || ''; };
        /**
         * 창을 열 때마다 사용법을 토스트처럼 띄운다 — 사용자 2026-12-27 「안내 메시지가 좀 토스트 메시지처럼 … 저장을 하면 다음부터는 위젯에 그 조절한 모양대로 표현이 된다라는 내용」.
         * 8초 뒤, 또는 지도를 만지기 시작하고 1.5초 뒤에 사라진다. [연계] ← windowMode · 마크업 #ww-guide
         */
        W.guide = function () {
            var el = $('ww-guide'), hide = function () { el.classList.remove('on'); };
            el.textContent = '지도를 손가락으로 옮기고 두 손가락으로 확대·축소한 뒤 「저장」을 누르세요.\n다음부터 위젯에 이 모양대로 나옵니다.';
            el.classList.add('on');
            clearTimeout(W.guide.t);
            W.guide.t = setTimeout(hide, 8000);
            $('ocean-map').addEventListener('pointerdown', function () { clearTimeout(W.guide.t); W.guide.t = setTimeout(hide, 1500); }, { once: true, capture: true });
        };
        // 지도 창의 팝업도 위젯과 같은 배지로 바꿔 단다
        ['_showBox', '_showChildBox', '_showGaleBox'].forEach(function (f) {
            var real = A[f];
            A[f] = function () {
                real.apply(A, arguments);
                var title = document.querySelector('.warn-active-box-title'), old = document.querySelector('.warn-active-box .warn-om-badge'), b = title && badgeOf(f, arguments);
                if (!b) return;
                tidy(f, arguments, b);
                if (old) old.remove();
                var img = document.createElement('img');
                img.className = 'ww-badge'; img.alt = b.text; img.src = b.pic;
                title.parentNode.insertBefore(img, title.nextSibling);
            };
        });
        // 팝업을 앱이 여는 길 그대로 쓰고, 뜬 순간을 센다
        // 앱은 누른 곳으로 지도를 옮기지만 여기서는 옮기지 않는다 — 맞추던 화면이 틀어진 채 저장된다(가상 휴대폰에서 확인)
        W.map.on('singleclick', function (e) {
            var view = W.map.getView();
            view.animate = function (o, cb) { if (cb) cb(); };
            A.tryHandleClick(W.map, e);
            delete view.animate;
            setTimeout(function () { if (document.querySelector('.warn-active-box')) track('widget.warn_zone'); }, 800);
        });
        $('ww-all').addEventListener('click', function () { A._hideBox(); W.show(null); });
        // 「관심해역」를 누르고 그대로 저장하면 화면을 고정하지 않는다 — 앱에서 관심해역을 바꾸면 위젯도 따라가게
        var follow = null;
        $('ww-mine').hidden = !W.zones.length;
        $('ww-mine').addEventListener('click', function () { A._hideBox(); W.show(W.interest()); follow = String(W.now()); });
        $('ww-pin').addEventListener('click', function () { app.pin(JSON.stringify(String(W.now()) === follow ? [] : W.now())); });
        W.reload = function () {
            $('ww-refresh').disabled = $('ww-pin').disabled = true; $('ww-busy').hidden = false; say('');
            return load().then(function () {
                $('ww-time').textContent = basis(W.state.at);
                // 지도가 다 그려질 때까지 기다린다. 10초 = 배경 그림 한 장이 안 와도 지도를 가린 채 멈춰 있지 않게
                return new Promise(function (done) { setTimeout(done, 10000); W.map.once('rendercomplete', done); W.map.render(); });
            }).then(function () {
                $('ww-pin').disabled = false;
            }).catch(function (e) {
                console.warn('[WarnWidget]', e);
                $('ww-time').textContent = '확인 못 함';
                say('특보를 불러오지 못했습니다. 새로 고침을 눌러 주세요.');
            }).then(function () { $('ww-refresh').disabled = false; $('ww-busy').hidden = true; });
        };
        $('ww-refresh').addEventListener('click', function () { track('widget.warn_refresh'); W.reload(); app.refresh(); });
        $('ww-close').addEventListener('click', function () { app.close(); });
        track('widget.warn_open');
        W.guide();
        W.reload();
    }

    if (W.picture) picture(); else windowMode();
})();
