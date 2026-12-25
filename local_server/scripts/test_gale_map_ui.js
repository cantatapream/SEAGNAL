/**
 * ============================================================================
 * 파일명: local_server/scripts/test_gale_map_ui.js
 * 역할  : 해양종합정보 지도의 강풍특보 색칠(ocean_warn_gale.js)을 실제 Chromium 으로 본다 —
 *         남색으로 칠해지는가 · 발표<주의보<경보 순으로 진한가 · 특보 없는 구역은 안 그리는가 · 작은 섬은 점이 찍히는가 ·
 *         누르면 바다 구역과 같은 가운데 팝업이 뜨는가(옛 화면은 안내 글) · 서버가 「자료 지연」이라 하거나 받기에 실패하면 옛 강풍을 지우는가 · 범례·켜고 끄기에 이어졌는가.
 * 사용자 2026-12-25: 「강풍 특보를 … 해양종합정보 탭의 특보 현황 지도에」 · 색 「남색」(결정 카드).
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
        app.get('/api/gale-status', (req, res) => res.status(status.code).json(status.body));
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
        await check('★남색으로 칠한다(파랑이 빨강·초록보다 뚜렷이 크다) · 특보 없는 구역(포항)은 그리지 않는다', async () => {
            cW = await colorAt(YEOSU); cJ = await colorAt(GOHEUNG); cU = await colorAt(ULJIN); cNone = await colorAt(POHANG);
            assert.ok(cW.inside && cJ.inside && cU.inside && cNone.inside && cJ.a > 0 && cJ.b > cJ.r + 40 && cJ.b > cJ.g + 40 && cU.b > cU.r + 40 && cNone.a === 0, JSON.stringify({ cW, cJ, cU, cNone }));
        });
        await check('★발표(발효 전) < 주의보 < 경보 순으로 진하다(바다 구역과 같은 규칙)', async () => {
            // 진하기 = 바다 구역의 값(발표 0.25 → 64 · 주의보 0.40 + 회색 빗금 → 102~ · 경보 0.55 + 빨간 빗금 → 140~). 순서만 보면 빗금이 걸린 자리 차이로 우연히 통과한다(단계를 전부 같게 망가뜨려도 통과했다) — 범위로 본다
            assert.ok(cU.a >= 58 && cU.a <= 70 && cJ.a >= 98 && cJ.a <= 134 && cW.a >= 138, JSON.stringify({ 발표: cU.a, 주의보: cJ.a, 경보: cW.a }));
        });
        await check('작은 섬(울릉도·독도)은 전국 화면에서 점도 찍는다 · 확대하면 점은 없다', async () => {
            const r = await G((id) => { const l = window.tm.getLayers().getArray().find((x) => x.getZIndex() === 45), f = l.getSource().getFeatures().find((x) => x.get('id') === id), st = l.getStyle();
                return { far: st(f, 2000).length, near: st(f, 20).length, mainland: st(l.getSource().getFeatures().find((x) => x.get('name') === '여수'), 2000).length }; }, ULL);
            assert.ok(r.far === 3 && r.near === 2 && r.mainland === 2, JSON.stringify(r));   // 그림 2개(칠 + 이름표) + 작을 때 점 1개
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
        await check('범례 — 강풍 줄(발표·주의보·경보 3칸)이 생긴다', async () => {
            const r = await G(() => { window.OceanWarnActive._renderLegend(); const lg = document.getElementById('ocean-warn-active-legend'); return { rows: [...lg.querySelectorAll('tbody tr')].map((t) => t.getAttribute('data-type')), sw: lg.querySelectorAll('tr[data-type="gale"] .wal-swatch').length, note: !!lg.querySelector('.wal-note') }; });
            assert.ok(r.rows.join() === 'gale' && r.sw === 3 && r.note === false, JSON.stringify(r));
        });
        await check('★육지 태풍특보는 바다 태풍과 같은 빨강 — 강풍(남색)과 한 지도에 함께 · 범례는 태풍 줄과 강풍 줄', async () => {
            const keep = status;
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '경보', { kind: '태풍' }), Z(GOHEUNG, '주의보', { kind: '강풍' })] } }; await refetch();
            const cT = await colorAt(YEOSU), cG = await colorAt(GOHEUNG);
            const r = await G(() => { window.OceanWarnActive._renderLegend(); const lg = document.getElementById('ocean-warn-active-legend');
                return { rows: [...lg.querySelectorAll('tbody tr')].map((t) => t.getAttribute('data-type')), ty: window.OceanWarnGale.hasKind('태풍'), ga: window.OceanWarnGale.hasKind('강풍') }; });
            await colorAt(YEOSU);
            const t = await G(() => { window.__toast = null; window.OceanWarnGale.tryHandleClick(window.tm, { pixel: window.__at }); return window.__toast && window.__toast.m; });
            status = { code: 200, body: { fresh: true, zones: [Z(YEOSU, '경보', { kind: '태풍' })] } }; await refetch();
            const only = await G(() => { window.OceanWarnActive._renderLegend(); return [...document.getElementById('ocean-warn-active-legend').querySelectorAll('tbody tr')].map((t) => t.getAttribute('data-type')).join(); });
            status = keep; await refetch();
            assert.ok(cT.a > 0 && cT.r > cT.b + 40 && cT.r > cT.g + 40 && cG.b > cG.r + 40 && r.rows.join() === 'typhoon,gale' && r.ty && r.ga && /^여수 · 태풍경보 발효 중/.test(t) && only === 'typhoon', JSON.stringify({ cT, cG, r, t, only }));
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
            assert.ok(c.a > 0 && c.b > c.r + 40, JSON.stringify(c));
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
                    badge: box && T(box.querySelector('.warn-om-badge')), badgeWarn: !!(box && box.querySelector('.warn-om-badge.warn')),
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
                Z(GOHEUNG, '주의보', { kind: '강풍', tmFc: '', efMs: 0, relMs: EF + 14 * 3600e3 })] } }; await refetch();
            const n = await tap(YEOSU); await closePop();
            const c = await tap(GOHEUNG); await closePop();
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
        await check('index2.html — 강풍 파일이 3 뒤·4 앞에 실린다 · 범례 색 3칸이 남색이다', async () => {
            const at = (f) => html.indexOf('<script src="js/ocean-map/warnings/' + f), i3 = at('ocean_warn_active3.js'), ig = at('ocean_warn_gale.js'), i4 = at('ocean_warn_active4.js');
            assert.ok(i3 > 0 && i3 < ig && ig < i4, JSON.stringify({ i3, ig, i4 }));
            assert.strictEqual((html.match(/tr\[data-type="gale"\]\s+\.wal-swatch\[data-stage="(upcoming|watch|warn)"\][^\n]*30,64,175/g) || []).length, 3);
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
