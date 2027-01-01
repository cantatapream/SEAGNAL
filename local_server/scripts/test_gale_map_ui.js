/**
 * ============================================================================
 * 파일명: local_server/scripts/test_gale_map_ui.js
 * 역할  : 해양종합정보 지도의 강풍특보 색칠(ocean_warn_gale.js)을 실제 Chromium 으로 본다 —
 *         초록으로 칠해지는가 · 발효 전은 점선만·주의보 연하게·경보는 조금 진하게 + 붉은 대각선 빗금 한 방향인가 · 태풍 구역의 바다 쪽 가는 흰 선 · 다음 특보의 ▲▼ · 특보 없는 구역은 안 그리는가 · 작은 섬은 점이 찍히는가 ·
 *         누르면 바다 구역과 같은 가운데 팝업이 뜨는가(옛 화면은 안내 글) · 서버가 「자료 지연」이라 하거나 받기에 실패하면 옛 강풍을 지우는가 · 범례·켜고 끄기에 이어졌는가.
 * 사용자 2026-12-25: 「강풍 특보를 … 해양종합정보 탭의 특보 현황 지도에」 · 색 「남색」(결정 카드) → 2026-12-26 풍랑과 맞바꿔 초록(「맞바꾼 색을 원한거야」).
 * 사용자 2026-12-26: 「육상 강풍 또는 육상 태풍 구역을 눌렀을 때에도 바다를 눌렀을 때와 마찬가지로 화면에 팝업으로 동일한 방식으로 표출되어야 함.」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상 : client/js/ocean-map/warnings/ocean_warn_gale.js · ocean_warn_active1·3·4·5.js(잇는 자리 · 5 = 누름 팝업) · client/index2.html(로드 순서·범례 색)
 *                client/js/shared/utils/utils.js(formatWarningTime — 팝업의 시각 글)
 *                client/assets/gale_land_zones.geojson(실제 구역 모양)
 *  - 서버      : 자체 express(임의 포트) — 빈 쪽 + OpenLayers + 위 파일들. /api/gale-status 는 검사가 값을 바꿔 가며 준다
 *  - 나를 쓰는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사.
 * [실행] NODE_PATH=/opt/node-tools/node_modules:/home/user/SEAGNAL/local_server/node_modules node local_server/scripts/test_gale_map_ui.js
 * ============================================================================
 */
'use strict';
const path = require('path'), fs = require('fs'), assert = require('assert'), express = require('express'), { chromium } = require('playwright-core');
const root = path.join(__dirname, '../..'), W = path.join(root, 'client/js/ocean-map/warnings');

let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn [연계] ← 아래 시나리오 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

const geo = JSON.parse(fs.readFileSync(path.join(root, 'client/assets/gale_land_zones.geojson'), 'utf8'));
const zid = (name) => geo.features.find((f) => f.properties.name === name).properties.id;
/** 구역 안의 한 점(경도·위도) — 가장 큰 조각의 테두리 점들 평균이 그 조각 안에 들어오는 구역만 골라 쓴다 */
const YEOSU = zid('여수'), GOHEUNG = zid('고흥남부'), ULJIN = zid('울진평지'), ULL = zid('울릉도.독도'), POHANG = zid('포항');
const NOW = Date.parse('2026-10-18T13:00:00+09:00');
const Z = (id, level, more) => Object.assign({ id, name: geo.features.find((f) => f.properties.id === id).properties.name, level, upcoming: false, efMs: NOW - 3600e3, clr: '19일 오전(06시~12시)', relMs: 0, next: null }, more || {});
let hits = 0;   // 서버에 닿은 /api/gale-status 요청 수
let status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '경보'), Z(GOHEUNG, '주의보'), Z(ULJIN, '주의보', { upcoming: true, efMs: NOW + 2 * 3600e3 }), Z(ULL, '경보')] } };

(async () => {
    let browser, server;
    try {
        const app = express();
        app.get('/', (req, res) => res.send('<!doctype html><html><body style="margin:0;background:#fff"><div id="m" style="width:400px;height:600px"></div>'
            + '<div id="ocean-warn-active-legend"></div><script src="/ol.js"></script>'
            + '<script>window.OceanWarnZone={setActiveStyler:function(){},refresh:function(){},setSubMinZoomDisabled:function(){},getMainLayer:function(){return null},getSubLayer:function(){return null}};window.appState={alerts:[]};window._showOceanToast=function(m,p,d,ml){window.__toast={m:m,ml:ml}};</script>'
            + '<script src="/u/utils.js"></script>'
            + ['ocean_warn_active1', 'ocean_warn_active2', 'ocean_warn_active3', 'ocean_warn_gale', 'ocean_warn_active4', 'ocean_warn_active5'].map((f) => `<script src="/w/${f}.js"></script>`).join('') + '</body></html>'));
        app.use('/u', express.static(path.join(root, 'client/js/shared/utils')));
        app.get('/ol.js', (req, res) => res.sendFile(path.join(root, 'client/assets/vendor/ol/ol.js')));
        app.use('/w', express.static(W));
        app.get('/api/gale-zones', (req, res) => res.sendFile(path.join(root, 'client/assets/gale_land_zones.geojson')));
        app.get('/api/gale-status', (req, res) => { hits++; if (status.hang) return; res.status(status.code).json(status.body); });   // hang = 답을 안 준다(응답 없이 멈춘 요청)
        server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
        browser = await chromium.launch();
        const pg = await (await browser.newContext({ viewport: { width: 400, height: 600 }, deviceScaleFactor: 1 })).newPage();
        const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
        await pg.goto('http://127.0.0.1:' + server.address().port + '/');
        await pg.evaluate(() => {
            // 검사용 지도 — 배경 없이. 남해안(여수·고흥)이 보이게.
            window.tm = new ol.Map({ target: 'm', layers: [], controls: [], view: new ol.View({ center: ol.proj.fromLonLat([127.5, 34.7]), zoom: 10 }) });
            window.getOceanMap = function () { return window.tm; };
        });
        const G = (fn, a) => pg.evaluate(fn, a);
        const wait = (ms) => pg.waitForTimeout(ms);
        /** 다시 받기를 시키고 끝날 때까지 기다린다 */
        const refetch = async () => { await G(() => window.OceanWarnGale.refresh()); await wait(400); };
        /** 그 구역의 가장 큰 조각 안쪽 점을 화면 가운데에 놓고, 이름표를 피해 26px쯤 떨어진(그 구역 안인지 확인한) 자리의 9×9 평균 색을 잰다. 잰 자리는 window.__at. 그림이 없으면 a:0 */
        const colorAt = (id) => G((id) => {
            const lyr = window.tm.getLayers().getArray().find((l) => l.getZIndex() === 45), f = lyr.getSource().getFeatures().find((x) => x.get('id') === id);
            let best = null, ba = -1; f.getGeometry().getPolygons().forEach((p) => { if (p.getArea() > ba) { ba = p.getArea(); best = p; } });
            window.tm.getView().setCenter(best.getInteriorPoint().getCoordinates().slice(0, 2)); window.tm.renderSync();
            const at = [[200, 326], [200, 274], [226, 300], [174, 300], [220, 320], [180, 280]].find((q) => [[0, 0], [-5, -5], [5, 5], [-5, 5], [5, -5]].every((o) => best.intersectsCoordinate(window.tm.getCoordinateFromPixel([q[0] + o[0], q[1] + o[1]]))));
            const inside = !!at; window.__at = at || [200, 326];
            const cv = document.querySelector('#m canvas');
            if (!cv || !at) return { r: 0, g: 0, b: 0, a: 0, inside };
            const d = cv.getContext('2d').getImageData(at[0] - 4, at[1] - 4, 9, 9).data;
            let r = 0, gg = 0, b = 0, a = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; a += d[i + 3]; }
            const n = d.length / 4; return { r: Math.round(r / n), g: Math.round(gg / n), b: Math.round(b / n), a: Math.round(a / n), inside };
        }, id);

        await check('처음 한 번 강풍 현황을 받아 둔다 — 색칠 모드 전에도 「강풍이 있다」를 안다(특보 버튼이 강풍만으로도 보이게)', async () => {
            await wait(500);
            const r = await G(() => ({ any: window.OceanWarnGale.hasAny(), stale: window.OceanWarnGale.isStale(), layers: window.tm.getLayers().getLength(), colorable: window.OceanWarnActive._hasAnyColorableActive() }));
            assert.ok(r.any && !r.stale && r.layers === 0 && r.colorable === true, JSON.stringify(r));
        });
        await check('★색칠 모드를 켜면(setVisible) 층이 생기고 구역 82곳 모양을 받는다', async () => {
            await G(() => window.OceanWarnGale.setVisible(true)); await wait(800);
            const r = await G(() => { const l = window.tm.getLayers().getArray().find((x) => x.getZIndex() === 45); return { n: l ? l.getSource().getFeatures().length : -1, vis: l && l.getVisible() }; });
            assert.ok(r.n === 82 && r.vis === true, JSON.stringify(r));
        });
        let cW, cJ, cU, cNone;
        await check('★초록으로 칠한다(초록이 빨강·파랑보다 뚜렷이 크다 — 2026-12-26 풍랑과 색을 맞바꿈) · 특보 없는 구역(포항)은 그리지 않는다', async () => {
            cW = await colorAt(YEOSU); cJ = await colorAt(GOHEUNG); cU = await colorAt(ULJIN); cNone = await colorAt(POHANG);
            assert.ok(cW.inside && cJ.inside && cU.inside && cNone.inside && cJ.a > 0 && cJ.g > cJ.r + 40 && cJ.g > cJ.b + 40 && cW.g > cW.r + 40 && cW.g > cW.b + 40 && cNone.a === 0, JSON.stringify({ cW, cJ, cU, cNone }));
        });
        await check('★[2026-12-26 확정] 발효 전은 칠하지 않는다 · 주의보는 연하게(0.34) · 경보는 조금 진하게(0.42 + 빗금) — 바다 구역과 같은 규칙', async () => {
            // 사용자 원문: 「폴리곤 색상은 입히지 않되」(발효 전) · 「주의보와 경보는 진하기로 구분했으면 좋겠고」 · 경보는 같은 날 낮 「지금은 너무 진한 것 같아」 → 「진하기 42%에 빗금으로하자.」
            // 순서만 보면 단계를 뒤섞어도 통과하므로 범위로 본다(0.34 → 87 · 0.42 → 107 에 빗금이 지나는 만큼 더해진 평균 · 종전 0.82 → 209 는 걸린다)
            assert.ok(cU.a === 0 && cJ.a >= 82 && cJ.a <= 92 && cW.a >= 104 && cW.a <= 132, JSON.stringify({ 발효전: cU.a, 주의보: cJ.a, 경보: cW.a }));
        });
        /** 그 구역의 그림(층의 style 함수가 돌려준 것)을 읽기 쉬운 값으로 — 테두리(색·굵기·점선) · 칠 · 흰 선(바닷가) · 세모 */
        const look = (id, res) => G((a) => {
            const l = window.tm.getLayers().getArray().find((x) => x.getZIndex() === 45), f = l.getSource().getFeatures().find((x) => x.get('id') === a.id);
            const S = l.getStyle()(f, a.res); if (!S) return null;
            const c = (x) => String(x).replace(/\s/g, ''), sk = S[0].getStroke();
            const white = S.find((x) => x.getStroke() && c(x.getStroke().getColor()) === '#ffffff' && x.getGeometry());
            const tri = S.map((x) => x.getText()).find((t) => t && /[▲▼]/.test(t.getText()));
            const dot = S.map((x) => x.getImage()).find((x) => x);
            // 칠이 무늬(경보의 대각선 빗금 — CanvasPattern)이면 두 칸(28px)을 칠해 본다: 바탕 두 자리(「\」 방향 선이 지날 자리) · 빗금 자리(「/」 방향 선 위)의 색
            const fc = S[0].getFill().getColor(); let pat = null;
            if (typeof fc !== 'string') {
                const dpr = window.devicePixelRatio || 1, n = Math.round(28 * dpr), cv = document.createElement('canvas'); cv.width = cv.height = n;
                const x = cv.getContext('2d'); x.fillStyle = fc; x.fillRect(0, 0, n, n);
                const px = (cx, cy) => Array.from(x.getImageData(Math.floor(cx * dpr), Math.floor(cy * dpr), 1, 1).data);
                pat = { base: px(4.5, 4.5), base2: px(10.5, 10.5), line: px(9.5, 4.5), line2: px(4.5, 9.5) };
            }
            return { n: S.length, fill: pat ? 'pattern' : c(fc), pat, stroke: c(sk.getColor()), width: sk.getWidth(), dash: sk.getLineDash() || null,
                white: white ? { width: white.getStroke().getWidth(), z: white.getZIndex(), lines: white.getGeometry().getLineStrings().length, pts: white.getGeometry().getCoordinates().reduce((n, x) => n + x.length, 0) } : null,
                tri: tri ? { t: tri.getText(), color: c(tri.getFill().getColor()), dx: tri.getOffsetX() } : null,
                dot: dot ? { r: dot.getRadius(), fill: dot.getFill() ? c(dot.getFill().getColor()) : null, ring: dot.getStroke() ? c(dot.getStroke().getColor()) : null } : null };
        }, { id, res: res || 100 });
        await check('★[2026-12-26 확정] 테두리 — 발효 전은 초록 점선(칠은 진하기 0) · 주의보는 가는 초록 실선 · 경보는 짙은 초록 굵은 실선', async () => {
            // 사용자 원문: 「강풍의 경우 발효 전인경우에 점을 반영하지말고 테두리만 점선으로 반영해보자.」
            const u = await look(ULJIN), j = await look(GOHEUNG), w = await look(YEOSU);
            assert.ok(u.fill === 'rgba(34,197,94,0)' && u.stroke === 'rgba(34,197,94,0.98)' && JSON.stringify(u.dash) === '[4,3]' && u.width === 1.7, JSON.stringify(u));
            assert.ok(j.fill === 'rgba(34,197,94,0.34)' && j.dash === null && j.width === 1.2 && /^rgba\(34,197,94,/.test(j.stroke), JSON.stringify(j));
            assert.ok(w.fill === 'pattern' && w.dash === null && w.width === 2.2 && w.stroke === 'rgb(21,128,61)', JSON.stringify(w));
        });
        /** 빗금 무늬가 「바탕 = 그 색 0.42(107) · 「/」 방향 선만 있고 「\」 방향 선은 없다」인가 — look() 의 pat 을 본다 */
        const stripeOk = (p, rgb) => {
            const isBase = (q) => Math.abs(q[0] - rgb[0]) <= 6 && Math.abs(q[1] - rgb[1]) <= 6 && Math.abs(q[2] - rgb[2]) <= 6 && Math.abs(q[3] - 107) <= 4;
            return !!p && isBase(p.base) && isBase(p.base2) && p.line[3] >= 150 && p.line2[3] >= 150;
        };
        await check('★[2026-12-26 낮 확정] 경보 = 진하기 0.42 + 붉은 대각선 빗금 한 방향(✕ 아님) — 강풍은 밝은 빨강 빗금 · 육지 태풍은 짙은 빨강 빗금 · 주의보·발효 전에는 빗금이 없다', async () => {
            // 사용자 원문: 「경보 색상이 좀 진한것 같은데 좀 더 연하게 할 수 있니? … 지금은 너무 진한 것 같아.」 → 「진하기 42%에 빗금으로하자.」 · 「대각선 하나만」
            const w = await look(YEOSU), j = await look(GOHEUNG), u = await look(ULJIN);
            assert.ok(stripeOk(w.pat, [34, 197, 94]), '바탕은 초록 0.42 · 「/」 선 위는 더 진하고 「\\」 선 자리는 바탕 그대로 ' + JSON.stringify(w.pat));
            assert.ok(w.pat.line[0] > w.pat.line[1] + 30 && w.pat.line[0] > w.pat.line[2] + 30, '강풍 경보의 빗금은 빨강 ' + JSON.stringify(w.pat.line));
            assert.ok(!j.pat && !u.pat, JSON.stringify({ j: j.fill, u: u.fill }));
            const keep = status;
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '경보', { kind: '태풍' })] } }; await refetch();
            const t = await look(YEOSU);
            status = keep; await refetch();
            assert.ok(stripeOk(t.pat, [220, 38, 38]), '태풍 경보 바탕은 빨강 0.42 ' + JSON.stringify(t.pat));
            // 빨강 바탕에 밝은 빨강 빗금은 안 보인다 → 빗금 자리는 바탕보다 어두워야 한다(짙은 빨강 127,29,29)
            assert.ok(t.pat.line[0] < 190 && t.pat.line[0] > t.pat.line[1] + 60, '태풍 경보의 빗금은 바탕보다 짙은 빨강 ' + JSON.stringify(t.pat.line));
            assert.ok(!u.white && !j.white && !w.white && !u.tri && !j.tri && !w.tri, '강풍 구역에는 흰 선·세모가 없다 ' + JSON.stringify({ u, j, w }));
        });
        await check('★발효 전 구역은 칠이 없어도 구역 안 어디를 눌러도 잡힌다(테두리만 눌러야 하면 안 된다)', async () => {
            const c = await colorAt(ULJIN);
            const r = await G(() => { const z = window.OceanWarnGale.hitZone(window.tm, { pixel: window.__at }); return z && z.name; });
            assert.ok(c.inside && c.a === 0 && r === '울진평지', JSON.stringify({ c, r }));
        });
        await check('작은 섬(울릉도·독도)은 전국 화면에서 점도 찍는다 · 확대하면 점은 없다', async () => {
            const r = await G((id) => { const l = window.tm.getLayers().getArray().find((x) => x.getZIndex() === 45), f = l.getSource().getFeatures().find((x) => x.get('id') === id), st = l.getStyle();
                const dots = (z, res) => st(z, res).filter((x) => x.getImage()).length;
                return { far: dots(f, 2000), near: dots(f, 20), mainland: dots(l.getSource().getFeatures().find((x) => x.get('name') === '여수'), 2000) }; }, ULL);
            assert.ok(r.far === 1 && r.near === 0 && r.mainland === 0, JSON.stringify(r));   // 점(동그라미 그림)이 있는 줄만 센다
        });
        await check('★[2026-12-26 확정] 작은 섬의 점은 흰 테 없는 작은 점 — 주의보는 종류 색, 경보는 짙은 색, 발효 전은 속이 빈 고리 · 섬 모양은 그대로 그린다', async () => {
            // 사용자 원문: 「그런데 왜 이렇게 똥그랗게 표현된거야 ? 섬이?」 → 시안 셋(지금 / 실제 섬 모양만 / 흰 테 없는 작은 점) 가운데 「흰 테 없는 작은 점」
            const keep = status;
            const one = async (level, more) => { status = { code: 200, body: { fresh: true, zones: [Z(ULL, level, more)] } }; await refetch(); return look(ULL, 2000); };
            const w = await one('경보'), j = await one('주의보'), u = await one('주의보', { upcoming: true, efMs: NOW + 3600e3 });
            assert.ok(w.dot.r === 2.8 && w.dot.fill === 'rgb(21,128,61)' && w.dot.ring === null && j.dot.r === 2.8 && j.dot.fill === 'rgba(34,197,94,0.75)' && j.dot.ring === null, JSON.stringify({ w: w.dot, j: j.dot }));
            assert.ok(u.dot.r === 2.8 && u.dot.fill === null && u.dot.ring === 'rgb(34,197,94)' && w.fill === 'pattern' && u.fill === 'rgba(34,197,94,0)', '발효 전은 고리만 · 점이 찍혀도 섬 모양(칠·테두리)은 그대로 ' + JSON.stringify({ u, w: w.fill }));
            status = keep; await refetch();
        });
        await check('★강풍 구역을 누르면 이름·등급·해제 예고를 두 줄 안내 글로 띄우고 true(바다 팝업·바텀시트를 막는다)', async () => {
            await colorAt(YEOSU);
            const r = await G(() => { window.__toast = null; const ok = window.OceanWarnGale.tryHandleClick(window.tm, { pixel: window.__at }); return { ok, t: window.__toast }; });
            assert.ok(r.ok === true && r.t && /^여수 · 강풍경보 발효 중\n해제 예고 19일 오전\(06시~12시\)$/.test(r.t.m) && r.t.ml === true, JSON.stringify(r));
        });
        await check('특보 없는 구역(포항)·색칠 모드가 꺼진 때는 누름을 가로채지 않는다(false)', async () => {
            await colorAt(POHANG);
            const a = await G(() => window.OceanWarnGale.tryHandleClick(window.tm, { pixel: window.__at }));
            await colorAt(YEOSU);
            const b = await G(() => { window.OceanWarnGale.setVisible(false); const r = window.OceanWarnGale.tryHandleClick(window.tm, { pixel: window.__at }); window.OceanWarnGale.setVisible(true); return r; });
            assert.ok(a === false && b === false, JSON.stringify({ a, b }));
        });
        await check('★누름 오차(8px)는 점으로 찍힌 작은 섬만 — 큰 구역 바깥 6px(바닷가 가까운 바다)는 가로채지 않는다', async () => {
            const r = await G((ids) => {
                const lyr = window.tm.getLayers().getArray().find((l) => l.getZIndex() === 45), F = (id) => lyr.getSource().getFeatures().find((x) => x.get('id') === id);
                const big = (f) => { let b = null, ba = -1; f.getGeometry().getPolygons().forEach((p) => { if (p.getArea() > ba) { ba = p.getArea(); b = p; } }); return b; };
                const v = window.tm.getView(), z0 = v.getZoom(), c0 = v.getCenter();
                // 여수: 가장 큰 조각의 오른쪽 끝에서 6px 바깥(다른 강풍 구역이 아닌 자리)
                const py = big(F(ids.y)), e = py.getExtent(), ring = py.getLinearRing(0).getCoordinates(), east = ring.reduce((a, b) => (b[0] > a[0] ? b : a));
                v.setZoom(10); v.setCenter(east); window.tm.renderSync();
                const px = window.tm.getPixelFromCoordinate(east), out = [px[0] + 6, px[1]];
                const outFree = !lyr.getSource().getFeaturesAtCoordinate(window.tm.getCoordinateFromPixel(out)).length;
                const edge = window.OceanWarnGale.tryHandleClick(window.tm, { pixel: out });
                // 울릉도: 전국 화면에서는 점 — 점에서 6px 옆
                v.setZoom(6); v.setCenter(big(F(ids.u)).getInteriorPoint().getCoordinates().slice(0, 2)); window.tm.renderSync();
                const dot = window.OceanWarnGale.tryHandleClick(window.tm, { pixel: [206, 300] });
                v.setZoom(z0); v.setCenter(c0); window.tm.renderSync();
                return { outFree, edge, dot };
            }, { y: YEOSU, u: ULL });
            assert.ok(r.outFree === true && r.edge === false && r.dot === true, JSON.stringify(r));
        });
        await check('안내 글 — 발효 전 · 해제 시각이 정해진 때 · 등급 변경이 기다리는 때', async () => {
            const r = await G((t) => [
                window.OceanWarnGale.describe({ name: '추자도', level: '주의보', upcoming: true, efMs: t }),
                window.OceanWarnGale.describe({ name: '울릉도.독도', level: '경보', upcoming: false, relMs: t + 30 * 60e3, clr: 'x' }),
                window.OceanWarnGale.describe({ name: '여수', level: '주의보', upcoming: false, next: { level: '경보', efMs: t }, clr: 'x' }),
                window.OceanWarnGale.describe({ name: '추자도', level: '주의보', upcoming: false, relMs: t, next: { level: '주의보', efMs: t + 6 * 3600e3 }, clr: '' }),
                window.OceanWarnGale.describe({ name: '흑산도.홍도', kind: '강풍', level: '주의보', upcoming: false, relMs: 0, next: { kind: '태풍', level: '경보', efMs: t }, clr: 'x' }),
                window.OceanWarnGale.describe({ name: '부산동부', kind: '태풍', level: '경보', upcoming: false, relMs: 0, next: null, clr: '' }),
                window.OceanWarnGale.describe({ name: '부산동부', kind: '태풍', level: '주의보', upcoming: true, efMs: t, next: null, clr: '' }),
                window.OceanWarnGale.describe({ name: '부산동부', kind: '태풍', level: '경보', upcoming: false, relMs: 0, next: { kind: '강풍', level: '주의보', efMs: t }, clr: '' })
            ], Date.parse('2026-10-18T14:00:00+09:00'));
            assert.deepStrictEqual(r, ['추자도 · 강풍주의보 발표\n18일 14시 발효', '울릉도·독도 · 강풍경보 발효 중\n18일 14시 30분 해제', '여수 · 강풍주의보 발효 중\n18일 14시부터 강풍경보',
                '추자도 · 강풍주의보 발효 중\n18일 14시 해제 · 18일 20시부터 강풍주의보', '흑산도·홍도 · 강풍주의보 발효 중\n18일 14시부터 태풍경보',
                '부산동부 · 태풍경보 발효 중', '부산동부 · 태풍주의보 발표\n18일 14시 발효', '부산동부 · 태풍경보 발효 중\n18일 14시부터 강풍주의보']);   // 해제 뒤 다시 발표된 것을 숨기지 않는다(「끝난다」로만 읽히면 안 된다)
        });
        await check('범례 — 강풍 줄(발효 전·주의보·경보 3칸)이 생기고 이름 아래 「육지」 · 아래 설명 줄은 없다', async () => {
            // 사용자 원문(2026-12-26 01:16, 범례 아래 설명 줄 사진과 함께): 「그리고 아래 설명부분은 빠지는게 맞지 ?」
            const r = await G(() => { window.OceanWarnActive._renderLegend(); const lg = document.getElementById('ocean-warn-active-legend'); return { rows: [...lg.querySelectorAll('tbody tr')].map((t) => t.getAttribute('data-type')), sw: lg.querySelectorAll('tr[data-type="gale"] .wal-swatch').length, note: !!lg.querySelector('.wal-note'),
                head: [...lg.querySelectorAll('thead th')].map((t) => t.textContent).join('|'), where: lg.querySelector('tr[data-type="gale"] .wal-where').textContent, trs: lg.querySelectorAll('tr').length }; });
            assert.ok(r.rows.join() === 'gale' && r.sw === 3 && r.note === false && r.head === '|발효 전|주의보|경보' && r.where === '육지' && r.trs === 2, JSON.stringify(r));
        });
        await check('★육지 태풍특보는 바다 태풍과 같은 빨강 — 강풍(초록)과 한 지도에 함께 · 범례는 강풍 줄 다음에 태풍 줄(이름 아래 「육지」)', async () => {
            const keep = status;
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '경보', { kind: '태풍' }), Z(GOHEUNG, '주의보', { kind: '강풍' })] } }; await refetch();
            const cT = await colorAt(YEOSU), cG = await colorAt(GOHEUNG);
            const r = await G(() => { window.OceanWarnActive._renderLegend(); const lg = document.getElementById('ocean-warn-active-legend');
                return { rows: [...lg.querySelectorAll('tbody tr')].map((t) => t.getAttribute('data-type')), ty: window.OceanWarnGale.hasKind('태풍'), ga: window.OceanWarnGale.hasKind('강풍'), where: lg.querySelector('tr[data-type="typhoon"] .wal-where').textContent }; });
            await colorAt(YEOSU);
            const t = await G(() => { window.__toast = null; window.OceanWarnGale.tryHandleClick(window.tm, { pixel: window.__at }); return window.__toast && window.__toast.m; });
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '경보', { kind: '태풍' })] } }; await refetch();
            const only = await G(() => { window.OceanWarnActive._renderLegend(); return [...document.getElementById('ocean-warn-active-legend').querySelectorAll('tbody tr')].map((t) => t.getAttribute('data-type')).join(); });
            status = keep; await refetch();
            assert.ok(cT.a > 0 && cT.r > cT.b + 40 && cT.r > cT.g + 40 && cG.g > cG.r + 40 && cG.g > cG.b + 40 && r.rows.join() === 'gale,typhoon' && r.where === '육지' && r.ty && r.ga && /^여수 · 태풍경보 발효 중/.test(t) && only === 'typhoon', JSON.stringify({ cT, cG, r, t, only }));
        });
        await check('★[2026-12-26 확정] 육지 태풍 구역은 바다와 맞닿은 테두리에만 가는 흰 선 — 강풍 구역·발효 전 태풍 구역에는 없다 · 전국 화면에서는 작은 섬 둘레를 빼고 선을 다듬는다', async () => {
            // 사용자 원문: 「태풍의 경우 해상과 맞닿는 테두리 부분만 다른색 선으로 구분했으면 좋겠는데」 · 「선이 두꺼워서 너무 지저분한데」 → 「가는흰선이 좋겠어.」
            const keep = status;
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '경보', { kind: '태풍' }), Z(GOHEUNG, '주의보', { kind: '강풍' }), Z(ULJIN, '주의보', { kind: '태풍', upcoming: true, efMs: NOW + 2 * 3600e3 })] } }; await refetch();
            const near = await look(YEOSU, 20), far = await look(YEOSU, 2000), g = await look(GOHEUNG, 20), u = await look(ULJIN, 20);
            assert.ok(near.white && near.white.width === 1.3 && near.white.z > 0 && far.white && far.white.lines >= 1, JSON.stringify({ near, far }));
            assert.ok(far.white.lines < near.white.lines && far.white.pts < near.white.pts, '전국 화면: 작은 섬 둘레는 빠지고 선은 다듬어진다 ' + JSON.stringify({ near: near.white, far: far.white }));
            assert.ok(!g.white && !u.white && JSON.stringify(u.dash) === '[4,3]' && u.fill === 'rgba(220,38,38,0)', JSON.stringify({ g, u }));
            // 흰 선은 구역 테두리의 일부여야 한다(이웃 육지 구역과 맞닿은 쪽에는 없다) — 선의 점이 모두 그 구역 테두리의 점이고, 길이는 테두리 전체보다 짧다
            const geomOk = await G((id) => {
                const l = window.tm.getLayers().getArray().find((x) => x.getZIndex() === 45), f = l.getSource().getFeatures().find((x) => x.get('id') === id);
                const key = (p) => Math.round(p[0]) + ',' + Math.round(p[1]), ring = new Set(); let peri = 0;
                f.getGeometry().getPolygons().forEach((p) => p.getLinearRings().forEach((r) => { r.getCoordinates().forEach((q) => ring.add(key(q))); peri += new ol.geom.LineString(r.getCoordinates()).getLength(); }));
                const w = l.getStyle()(f, 20).find((x) => x.getStroke() && x.getGeometry() && x.getGeometry().getLineStrings).getGeometry();
                let off = 0, len = 0; w.getLineStrings().forEach((ls) => { len += ls.getLength(); ls.getCoordinates().forEach((q) => { if (!ring.has(key(q))) off++; }); });
                return { off, share: Math.round(len / peri * 100) };
            }, YEOSU);
            assert.ok(geomOk.off === 0 && geomOk.share > 20 && geomOk.share < 100, JSON.stringify(geomOk));
            // 화면에 실제로 흰 선이 그려진다 — 흰 선의 한 점 둘레 5×5 에 흰빛 점이 있다(빨강 칠·짙은 테두리만 있으면 초록·파랑 값이 낮다)
            const px = await G((id) => {
                const l = window.tm.getLayers().getArray().find((x) => x.getZIndex() === 45), f = l.getSource().getFeatures().find((x) => x.get('id') === id), v = window.tm.getView();
                const w = l.getStyle()(f, v.getResolution()).find((x) => x.getStroke() && x.getGeometry() && x.getGeometry().getLineStrings).getGeometry();
                const ls = w.getLineStrings().reduce((a, b) => (b.getLength() > a.getLength() ? b : a)), mid = ls.getCoordinateAt(0.5);
                v.setCenter(mid); window.tm.renderSync();
                const d = document.querySelector('#m canvas').getContext('2d').getImageData(198, 298, 5, 5).data; let best = 0;
                for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) best = Math.max(best, Math.min(d[i + 1], d[i + 2]));
                return best;
            }, YEOSU);
            assert.ok(px > 120, '흰 선 자리의 가장 흰 점(초록·파랑 중 작은 값) ' + px);
            status = keep; await refetch();
        });
        await check('★육지 구역 ▲▼ — 다음 특보가 더 높으면 ▲, 낮으면 ▼(태풍 > 강풍, 경보 > 주의보) · 같거나 없거나 아직 발효 전이면 없다', async () => {
            // 바다 구역 규칙(escalation.js zoneTrend)은 강풍을 모른다(0) — 강풍 등급 변경·태풍→강풍에서 세모가 빠졌다(2026-12-26 01:17 「육상에도 다가오는 특보 반영하여 표출되도록」 확인 때 찾음)
            const r = await G(() => { const T = window.OceanWarnGale.trendOf, z = (k, l, nk, nl, up) => ({ kind: k, level: l, upcoming: !!up, next: nk ? { kind: nk, level: nl } : null });
                return [T(z('강풍', '주의보', '강풍', '경보')), T(z('강풍', '경보', '강풍', '주의보')), T(z('강풍', '경보', '태풍', '주의보')), T(z('태풍', '주의보', '태풍', '경보')), T(z('태풍', '경보', '강풍', '주의보')),
                    T(z('강풍', '주의보', '강풍', '주의보')), T(z('강풍', '주의보')), T(z('강풍', '주의보', '강풍', '경보', true)), T(null)].join(); });
            assert.strictEqual(r, 'up,down,up,up,down,,,,');
            const keep = status;
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '주의보', { kind: '강풍', next: { kind: '강풍', level: '경보', efMs: NOW + 3600e3, clr: '', tmFc: '' } }),
                Z(GOHEUNG, '경보', { kind: '태풍', next: { kind: '강풍', level: '주의보', efMs: NOW + 3600e3, clr: '', tmFc: '' } }), Z(ULL, '주의보', { kind: '강풍', next: { kind: '강풍', level: '경보', efMs: NOW + 3600e3, clr: '', tmFc: '' } })] } }; await refetch();
            const up = await look(YEOSU, 20), down = await look(GOHEUNG, 20), hidden = await look(YEOSU, 2000), isle = await look(ULL, 2000);
            assert.ok(up.tri && up.tri.t === '▲' && up.tri.color === '#ff3b3b' && up.tri.dx > 10 && down.tri && down.tri.t === '▼' && down.tri.color === '#10b981', JSON.stringify({ up, down }));
            assert.ok(hidden.tri && hidden.tri.dx === 0 && isle.tri && isle.tri.dx === 10 && isle.dot, '이름이 숨는 축척에서는 구역 가운데, 점으로 찍힌 섬은 점 오른쪽 ' + JSON.stringify({ hidden, isle }));
            status = keep; await refetch();
        });
        const st = () => G(() => { window.OceanWarnActive._renderLegend(); const lg = document.getElementById('ocean-warn-active-legend');
            return { any: window.OceanWarnGale.hasAny(), stale: window.OceanWarnGale.isStale(), colorable: window.OceanWarnActive._hasAnyColorableActive(), note: /육지 특보 자료 지연/.test(lg.textContent) }; });
        await check('★서버가 「자료 지연」(fresh:false) → 옛 강풍을 지도에서 지운다 · 방금까지 있었으니 색칠 모드는 붙들고 범례에 「강풍 자료 지연」', async () => {
            status = { code: 200, body: { fresh: false, zones: [] } }; await refetch();
            const c = await colorAt(YEOSU), r = await st();
            assert.ok(c.a === 0 && r.any === true && r.stale === true && r.colorable === true && r.note === true, JSON.stringify({ c, r }));
        });
        await check('자료가 돌아왔는데 강풍이 없다 → 더는 「있다」가 아니다 · 처음부터 지연이면(있던 적 없음) 붙들지 않는다', async () => {
            status = { code: 200, body: { fresh: true, zones: [] } }; await refetch(); const a = await st();
            status = { code: 200, body: { fresh: false, zones: [] } }; await refetch(); const b = await st();
            assert.ok(a.any === false && a.stale === false && a.colorable === false && a.note === false && b.any === false && b.stale === true && b.colorable === false, JSON.stringify({ a, b }));
        });
        await check('★받기 실패(500)도 같다 — 옛 것을 지도에 두지 않고, 「지연」을 적는다', async () => {
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '경보')] } }; await refetch();
            const before = await G(() => window.OceanWarnGale.hasAny());
            status = { code: 500, body: { error: 'x' } }; await refetch();
            const c = await colorAt(YEOSU), r = await st();
            assert.ok(before === true && c.a === 0 && r.any === true && r.stale === true && r.note === true, JSON.stringify({ before, c, r }));
        });
        await check('강풍이 다시 들어오면 다시 칠한다 · 특보를 새로 받았다는 신호(seagnal:alerts-changed)에 다시 받는다', async () => {
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '주의보')] } };
            await G(() => window.dispatchEvent(new Event('seagnal:alerts-changed'))); await wait(500);
            const c = await colorAt(YEOSU);
            assert.ok(c.a > 0 && c.g > c.r + 40 && c.g > c.b + 40, JSON.stringify(c));
        });
        // ── 누름 팝업(새 메뉴 화면) — 바다 구역 팝업과 같은 상자 ──
        /** 그 구역을 새 메뉴 화면에서 누르고(지도가 움직인 뒤 팝업이 뜰 때까지 기다림) 팝업·테두리·안내 글을 읽는다 */
        const tap = async (id) => {
            await colorAt(id);
            return G(async (id) => {
                const ns = window.OceanWarnActive; ns._state.active = true; document.body.classList.add('om-mode'); window.__toast = null;
                const px = window.__at, ret = ns.tryHandleClick(window.tm, { pixel: px, coordinate: window.tm.getCoordinateFromPixel(px) });
                await new Promise((r) => setTimeout(r, 900));
                const box = document.querySelector('.warn-active-box'), lyr = window.tm.getLayers().getArray().find((l) => l.getZIndex() === 45);
                const stroke = (i) => { const f = lyr.getSource().getFeatures().find((x) => x.get('id') === i); return String(lyr.getStyle()(f, 100)[0].getStroke().getColor()).replace(/\s/g, ''); };
                const T = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
                return { ret, toast: window.__toast, pop: !!box && box.classList.contains('warn-om-pop'), title: box && T(box.querySelector('.warn-active-box-title')),
                    badge: box && T(box.querySelector('.warn-om-badge')), badgeWarn: !!(box && box.querySelector('.warn-om-badge.warn')), tri: box && T(box.querySelector('.warn-om-badge .badge-trend')),
                    sections: box ? [...box.querySelectorAll('.warn-active-section')].map((sec) => ({ head: T(sec.querySelector('.warn-active-section-title')),
                        items: [...sec.querySelectorAll('.warn-active-item')].map((it) => [...it.querySelectorAll('.warn-active-line')].map((l) => T(l.querySelector('.warn-active-key')) ? T(l.querySelector('.warn-active-key')) + '=' + T(l.querySelector('.warn-active-val')) : T(l))) })) : null,
                    sel: stroke(id), boxes: document.querySelectorAll('.warn-active-box').length };
            }, id);
        };
        const closePop = () => G(() => { window.OceanWarnActive._hideBox(); window.OceanWarnActive._state.boxJustClosedAt = 0; });
        const YELLOW = 'rgba(255,200,80,0.95)', EF = Date.parse('2026-10-18T07:00:00+09:00');
        await check('★새 메뉴 화면: 강풍 구역을 누르면 바다 구역과 같은 가운데 팝업 — 이름 · 뱃지 · 「강풍경보 발효」 · 발표시각·발효시각·해제예정 · 안내 글은 안 뜬다 · 그 구역은 노란 테두리', async () => {
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '경보', { kind: '강풍', tmFc: '2026-10-18 06:00:00.0', efMs: EF }), Z(GOHEUNG, '주의보', { kind: '강풍', tmFc: '2026-10-18 06:00:00.0', efMs: EF })] } }; await refetch();
            const r = await tap(YEOSU), L = r.sections && r.sections[0] && r.sections[0].items[0];
            assert.ok(r.ret === true && r.toast === null && r.pop && r.boxes === 1 && r.title === '여수' && r.badge === '강풍 경보' && r.badgeWarn && r.sections.length === 1 && r.sections[0].head === null, JSON.stringify(r));
            assert.ok(L.length === 4 && L[0] === '• 강풍경보 발효' && L[1] === '발표시각=10월 18일 06시' && L[2] === '발효시각=10월 18일 07시' && /^해제예정=\d+월 19일(\([^)]*\))? 06시~12시$/.test(L[3]), JSON.stringify(L));
            assert.strictEqual(r.sel, YELLOW);
        });
        await check('★팝업을 닫으면 노란 테두리가 풀린다 · 다른 육지 구역을 누르면 팝업은 하나만, 테두리도 그 구역만', async () => {
            const r = await tap(GOHEUNG);
            const y = await G((id) => { const lyr = window.tm.getLayers().getArray().find((l) => l.getZIndex() === 45), f = lyr.getSource().getFeatures().find((x) => x.get('id') === id); return String(lyr.getStyle()(f, 100)[0].getStroke().getColor()).replace(/\s/g, ''); }, YEOSU);
            await closePop();
            const after = await G((id) => { const lyr = window.tm.getLayers().getArray().find((l) => l.getZIndex() === 45), f = lyr.getSource().getFeatures().find((x) => x.get('id') === id); return { c: String(lyr.getStyle()(f, 100)[0].getStroke().getColor()).replace(/\s/g, ''), boxes: document.querySelectorAll('.warn-active-box').length }; }, GOHEUNG);
            assert.ok(r.boxes === 1 && r.title === '고흥남부' && r.badge === '강풍 주의보' && !r.badgeWarn && r.sel === YELLOW && y !== YELLOW && after.c !== YELLOW && after.boxes === 0, JSON.stringify({ r, y, after }));
        });
        await check('★발효 전인 구역 — 「강풍주의보 발표」와 발표·발효·해제예정(다가오는 특보의 줄 이름) · 육지 태풍 — 해제 예고가 없으면 그 줄이 없다(지어내지 않는다)', async () => {
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '주의보', { kind: '강풍', upcoming: true, tmFc: '2026-10-18 06:00:00.0', efMs: EF }), Z(GOHEUNG, '경보', { kind: '태풍', tmFc: '2026-10-18 06:00:00.0', efMs: EF, clr: '' })] } }; await refetch();
            const u = await tap(YEOSU), UL = u.sections[0].items[0]; await closePop();
            const t = await tap(GOHEUNG), TL = t.sections[0].items[0]; await closePop();
            assert.ok(u.badge === '강풍 주의보' && UL.length === 4 && UL[0] === '• 강풍주의보 발표' && UL[1] === '발표=10월 18일 06시' && UL[2] === '발효=10월 18일 07시' && /^해제예정=/.test(UL[3]), JSON.stringify(u));
            assert.ok(t.badge === '태풍 경보' && t.badgeWarn && TL.join('|') === '• 태풍경보 발효|발표시각=10월 18일 06시|발효시각=10월 18일 07시', JSON.stringify(t));
        });
        await check('★다음 특보가 기다리는 구역(강풍 → 태풍 변경) — 「다가오는 특보」 칸에 태풍경보 · 지금 강풍에는 옛 해제 예고를 적지 않는다 · 해제 시각이 정해졌으면 그 시각 · 발표 시각을 모르면(빈칸) 줄이 없다', async () => {
            status = { code: 200, body: { fresh: true, zones: [
                Z(YEOSU, '주의보', { kind: '강풍', tmFc: '2026-10-18 06:00:00.0', efMs: EF, next: { kind: '태풍', level: '경보', efMs: EF + 9 * 3600e3, clr: '', tmFc: '2026-10-18 11:00:00.0' } }),
                Z(GOHEUNG, '주의보', { kind: '강풍', tmFc: '', efMs: 0, relMs: EF + 14 * 3600e3 }),
                Z(ULJIN, '경보', { kind: '태풍', tmFc: '', efMs: 0, clr: '', next: { kind: '강풍', level: '주의보', efMs: EF + 9 * 3600e3, clr: '', tmFc: '' } })] } }; await refetch();
            const n = await tap(YEOSU); await closePop();
            const c = await tap(GOHEUNG); await closePop();
            const d = await tap(ULJIN); await closePop();
            // 팝업 뱃지의 세모 — 강풍주의보 → 태풍경보는 ▲, 태풍경보 → 강풍주의보는 ▼(바다 규칙 zoneTrend 는 강풍을 몰라 ▼ 가 빠졌었다), 다음 특보가 없으면 없다
            assert.ok(n.tri === '▲' && c.tri === null && d.badge === '태풍 경보 ▼' && d.tri === '▼', JSON.stringify({ n: n.tri, c: c.tri, d: [d.badge, d.tri] }));
            assert.ok(n.sections.length === 2 && n.sections[0].items[0].join('|') === '• 강풍주의보 발효|발표시각=10월 18일 06시|발효시각=10월 18일 07시'
                && n.sections[1].head === '다가오는 특보' && n.sections[1].items[0].join('|') === '• 태풍경보 발표|발표=10월 18일 11시|발효=10월 18일 16시', JSON.stringify(n));
            assert.ok(c.sections.length === 1 && c.sections[0].items[0].join('|') === '• 강풍주의보 발효|해제예정=10월 18일 21시', JSON.stringify(c));
        });
        await check('★육지 현황이 바뀌면 떠 있는 육지 팝업을 닫는다(옛 자료를 띄워 두지 않는다) · 팝업 바깥을 누르면 닫히고 그 누름은 새 팝업을 열지 않는다', async () => {
            const a = await tap(YEOSU);
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '경보', { kind: '강풍', tmFc: '2026-10-18 06:00:00.0', efMs: EF })] } }; await refetch();
            const closed = await G(() => document.querySelectorAll('.warn-active-box').length);
            const b = await tap(YEOSU);
            const out = await G(() => {
                document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
                const n1 = document.querySelectorAll('.warn-active-box').length, px = window.__at;
                const ret = window.OceanWarnActive.tryHandleClick(window.tm, { pixel: px, coordinate: window.tm.getCoordinateFromPixel(px) });
                return { n1, ret, moving: !!window.OceanWarnActive._state.omMoving };
            });
            await wait(900);
            const n2 = await G(() => document.querySelectorAll('.warn-active-box').length);
            assert.ok(a.pop && closed === 0 && b.pop && b.badge === '강풍 경보' && out.n1 === 0 && out.ret === true && out.moving === false && n2 === 0, JSON.stringify({ a: a.pop, closed, b: b.pop, out, n2 }));
        });
        await check('특보 없는 육지 구역(포항)은 새 메뉴 화면에서도 가로채지 않는다(false — 종전 흐름) · 옛 화면은 종전대로 아래쪽 안내 글', async () => {
            await colorAt(POHANG);
            const none = await G(() => { const px = window.__at; return window.OceanWarnActive.tryHandleClick(window.tm, { pixel: px, coordinate: window.tm.getCoordinateFromPixel(px) }); });
            await colorAt(YEOSU);
            const old = await G(async () => { document.body.classList.remove('om-mode'); window.__toast = null; const px = window.__at;
                const ret = window.OceanWarnActive.tryHandleClick(window.tm, { pixel: px, coordinate: window.tm.getCoordinateFromPixel(px) }); await new Promise((r) => setTimeout(r, 900));
                const out = { ret, toast: window.__toast && window.__toast.m, boxes: document.querySelectorAll('.warn-active-box').length }; window.OceanWarnActive._state.active = false; return out; });
            assert.ok(none === false && old.ret === true && /^여수 · 강풍경보 발효 중/.test(old.toast) && old.boxes === 0, JSON.stringify({ none, old }));
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '주의보')] } }; await refetch();
        });
        // ── 2026-12-26 독립 검토에서 나온 것 ──
        await check('★받기가 응답 없이 멈추면 15초 뒤 실패로 본다 — 옛 특보를 지우고 「지연」을 적고, 그 뒤 다시 받기가 막히지 않는다', async () => {
            // 종전: 멈춘 요청 하나가 「받는 중」 표시를 붙든 채 남아 그 뒤 다시 받기가 전부 막혔고, 해제된 특보가 지연 표시 없이 남았다(검토 재현: 멈춘 1번 뒤 10번이 서버에 닿지 않음)
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '경보')] } }; await refetch();
            const before = await G(() => ({ any: window.OceanWarnGale.hasAny(), stale: window.OceanWarnGale.isStale() }));
            status = { hang: true }; const h0 = hits;
            // 15초를 기다리지 않게 긴 시계(10초 이상)만 30ms 로 당긴다 — 이 문항 동안만
            await G(() => { window.__st = window.setTimeout; window.setTimeout = function (f, ms) { return window.__st(f, ms >= 10000 ? 30 : ms); }; window.OceanWarnGale.refresh(); });
            await wait(400);
            const mid = await G(() => { window.setTimeout = window.__st; return { any: window.OceanWarnGale.hasAny(), stale: window.OceanWarnGale.isStale() }; });
            const c = await colorAt(YEOSU), h1 = hits;
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '주의보')] } }; await refetch();
            const after = await G(() => ({ any: window.OceanWarnGale.hasAny(), stale: window.OceanWarnGale.isStale() })), c2 = await colorAt(YEOSU);
            assert.ok(before.any && !before.stale && h1 === h0 + 1 && mid.stale === true && mid.any === true && c.a === 0, JSON.stringify({ before, mid, c, h0, h1 }));
            assert.ok(hits === h1 + 1 && after.stale === false && after.any === true && c2.a > 0, '멈춘 뒤의 다시 받기가 서버에 닿고 화면이 돌아온다 ' + JSON.stringify({ hits, h1, after, c2 }));
        });
        await check('★처음 써보기의 예시 단계용 숨김(setMuted) — 숨긴 동안 지도·범례·누름에서 실제 육지 특보가 빠지고, 풀면 그대로 돌아온다', async () => {
            // 「연습용 예시」라고 적힌 화면에 진짜 강풍·태풍이 섞여 나왔다(검토 지적). 색칠 모드는 꺼 둔 상태에서 본다(켜져 있고 바다 특보가 없으면 숨기는 순간 색칠 모드가 꺼진다 — 튜토리얼은 예시 특보를 먼저 넣는다)
            await colorAt(YEOSU);
            const r = await G(() => { const g = window.OceanWarnGale, lyr = window.tm.getLayers().getArray().find((l) => l.getZIndex() === 45), f = lyr.getSource().getFeatures().find((x) => x.get('name') === '여수');
                const snap = () => { window.tm.renderSync(); window.OceanWarnActive._renderLegend(); return { any: g.hasAny(), ga: g.hasKind('강풍'), stale: g.isStale(), drawn: !!lyr.getStyle()(f, 100), hit: !!g.hitZone(window.tm, { pixel: window.__at }), rows: document.querySelectorAll('#ocean-warn-active-legend tbody tr').length }; };
                const on = snap(); g.setMuted(true); const muted = snap(); g.setMuted(false); const back = snap(); return { on, muted, back }; });
            assert.ok(r.on.any && r.on.ga && r.on.drawn && r.on.hit && r.on.rows === 1, JSON.stringify(r.on));
            assert.ok(!r.muted.any && !r.muted.ga && !r.muted.stale && !r.muted.drawn && !r.muted.hit && r.muted.rows === 0, JSON.stringify(r.muted));
            assert.deepStrictEqual(r.back, r.on);
            const tut = fs.readFileSync(path.join(root, 'client/js/onboarding/tutorial_steps.js'), 'utf8'), on = tut.slice(tut.indexOf('function demoAlertsOn'), tut.indexOf('function demoAlertsOff')), off = tut.slice(tut.indexOf('function demoAlertsOff'), tut.indexOf('function warnBox'));
            assert.ok(on.indexOf('A.refresh()') > 0 && on.indexOf('A.refresh()') < on.indexOf('setMuted(true)') && /setMuted\(false\)/.test(off), '튜토리얼: 예시 특보를 먼저 넣고 숨긴다 · 끝나면 푼다');
        });
        await check('설정 「글자 크기」를 바꾸면 육지 구역 이름도 바로 다시 그린다(지도를 움직이지 않아도)', async () => {
            const n = await G(() => { const lyr = window.tm.getLayers().getArray().find((l) => l.getZIndex() === 45); let k = 0; const f = () => { k++; }; lyr.on('change', f); window.dispatchEvent(new Event('fontsizechange')); lyr.un('change', f); return k; });
            assert.strictEqual(n, 1);
        });
        await check('★해제예정의 달 — 「18일 밤」은 오늘과 가장 가까운 18일이다(자정이 지나도 다음 달로 넘어가지 않는다)', async () => {
            // 종전(가장 가까운 미래): 3월 19일 00:05 에 「4월 18일 21시~24시」. 시계는 이 문항 안에서만 고정한다(실제 날짜에 기대지 않는다).
            const r = await G(() => { const real = Date.now, at = (iso, raw) => { Date.now = () => new Date(iso).getTime(); try { return formatWarningTime(raw); } finally { Date.now = real; } };
                return [at('2025-03-18T23:50:00+09:00', '18일 밤(21시~24시)'), at('2025-03-19T00:05:00+09:00', '18일 밤(21시~24시)'), at('2025-03-20T10:00:00+09:00', '22일 오전(06시~12시)'),
                    at('2025-03-28T10:00:00+09:00', '2일 새벽(00시~06시)'), at('2025-04-01T00:10:00+09:00', '31일 밤(21시~24시)'), at('2026-01-01T00:05:00+09:00', '31일 밤(21시~24시)'), at('2025-12-30T10:00:00+09:00', '1일 오전(06시~12시)'),
                    at('2025-04-16T10:00:00+09:00', '1일 오전(06시~12시)'), at('2025-02-28T10:00:00+09:00', '31일 밤(21시~24시)')]; });   // 끝의 둘: 앞뒤 거리가 같으면 앞날 · 그 달에 없는 날(2월 31일)은 후보가 아니다
            assert.deepStrictEqual(r, ['3월 18일(오늘) 21시~24시', '3월 18일 21시~24시', '3월 22일(모레) 06시~12시', '4월 2일 00시~06시', '3월 31일 21시~24시', '12월 31일 21시~24시', '1월 1일(모레) 06시~12시', '5월 1일 06시~12시', '1월 31일 21시~24시']);
        });
        await check('색칠 모드를 끄면 층이 안 보인다', async () => {
            const r = await G(() => { window.OceanWarnGale.setVisible(false); return window.tm.getLayers().getArray().find((x) => x.getZIndex() === 45).getVisible(); });
            assert.strictEqual(r, false);
        });
        await check('쪽 오류 없음', async () => { assert.deepStrictEqual(errs, []); });

        // ── 잇는 자리(글자 대조) ──
        const src = (f) => fs.readFileSync(path.join(W, f), 'utf8'), html = fs.readFileSync(path.join(root, 'client/index2.html'), 'utf8');
        await check('켜고 끄기(4.js)가 강풍 층을 함께 켜고 끈다 · 누름(5.js)은 강풍을 맨 먼저 본다 · 강풍이 바뀌면 버튼·범례를 다시 맞춘다', async () => {
            const a4 = src('ocean_warn_active4.js'), a5 = src('ocean_warn_active5.js');
            assert.ok(/OceanWarnGale\.setVisible\(true\)/.test(a4) && /OceanWarnGale\.setVisible\(false\)/.test(a4));
            const t = a5.slice(a5.indexOf('ns.tryHandleClick = function'));
            assert.ok(t.indexOf('OceanWarnGale.tryHandleClick(map, evt)') > 0 && t.indexOf('OceanWarnGale.tryHandleClick(map, evt)') < t.indexOf('_isOm()) return _omHandleClick'));
            // 새 메뉴 화면 갈래도 육지 구역(hitZone)을 바다 구역 찾기(_findHit)보다 먼저 본다
            const o = a5.slice(a5.indexOf('function _omHandleClick'));
            assert.ok(o.indexOf('OceanWarnGale.hitZone(map, evt)') > 0 && o.indexOf('OceanWarnGale.hitZone(map, evt)') < o.indexOf('_findHit(map, evt.pixel)'));
            assert.ok(/ns\.onGaleChanged = function/.test(a5) && /onGaleChanged\(\)/.test(src('ocean_warn_gale.js')));
        });
        await check('index2.html — 강풍 파일이 3 뒤·4 앞에 실린다 · 범례 색 3칸이 지도와 같은 초록이다', async () => {
            const at = (f) => html.indexOf('<script src="js/ocean-map/warnings/' + f), i3 = at('ocean_warn_active3.js'), ig = at('ocean_warn_gale.js'), i4 = at('ocean_warn_active4.js');
            assert.ok(i3 > 0 && i3 < ig && ig < i4, JSON.stringify({ i3, ig, i4 }));
            // 범례 색 칸은 지도 그림과 같다 — 발효 전 = 흰 바탕 + 초록 점선 · 주의보 = 0.34 · 경보 = 0.42 + 붉은 대각선 빗금 + 짙은 테두리
            const sw = (st) => (html.match(new RegExp('tr\\[data-type="gale"\\]\\s+\\.wal-swatch\\[data-stage="' + st + '"\\]\\s*\\{([^}]*)\\}')) || [])[1] || '';
            assert.ok(/background:\s*#fff;/.test(sw('upcoming')) && /dashed rgba\(34,197,94,0\.98\)/.test(sw('upcoming')), sw('upcoming'));
            assert.ok(/rgba\(34,197,94,0\.34\)/.test(sw('watch')) && /rgba\(34,197,94,0\.42\)/.test(sw('warn')) && /repeating-linear-gradient\(-45deg,[^;]*rgba\(248,113,113,/.test(sw('warn')) && /solid rgb\(21,128,61\)/.test(sw('warn')), sw('watch') + sw('warn'));
            const swT = (html.match(/tr\[data-type="typhoon"\]\s+\.wal-swatch\[data-stage="warn"\]\s*\{([^}]*)\}/) || [])[1] || '', swW = (html.match(/tr\[data-type="wave"\]\s+\.wal-swatch\[data-stage="warn"\]\s*\{([^}]*)\}/) || [])[1] || '';
            assert.ok(/rgba\(220,38,38,0\.42\)/.test(swT) && /repeating-linear-gradient\(-45deg,[^;]*rgba\(127,29,29,/.test(swT) && /rgba\(30,64,175,0\.42\)/.test(swW) && /repeating-linear-gradient\(-45deg,[^;]*rgba\(248,113,113,/.test(swW), swT + swW);
        });
        await check('[2026-12-27 확정] 범례의 바다 발효 전 점(풍랑·태풍)은 지도 점과 같은 진하기다', async () => {
            // 사용자 원문: 「지도에서 점이 잘 눈에 안 띄는 것 같은데 점을 좀 더 진하게」 → 시안 「2안 진하고 조금 크게」. 지도 점 자체는 test_ocean_menu_ui.js 가 본다
            const alpha = (src('ocean_warn_active1.js').match(/dotAlpha:\s*([\d.]+)/) || [])[1];
            [['wave', '30,64,175'], ['typhoon', '220,38,38']].forEach(([t, c]) => {
                const u = (html.match(new RegExp('tr\\[data-type="' + t + '"\\]\\s+\\.wal-swatch\\[data-stage="upcoming"\\]\\s*\\{([^}]*)\\}')) || [])[1] || '';
                assert.ok(alpha && u.includes('radial-gradient(rgba(' + c + ',' + alpha + ')'), t + ' ' + alpha + ' ' + u);
            });
        });
        await check('강풍 화면 파일은 MMIS 특보 자료(appState.alerts)를 읽지 않는다 — 통보문 기준 주소만 부른다', async () => {
            const g = src('ocean_warn_gale.js').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
            assert.ok(!/appState|weather-alerts/.test(g) && /\/api\/gale-status/.test(g) && /\/api\/gale-zones/.test(g));
        });
    } catch (e) { console.error('❌ 시험 준비 실패', e); fail++; }
    finally { if (browser) await browser.close(); if (server) server.close(); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
