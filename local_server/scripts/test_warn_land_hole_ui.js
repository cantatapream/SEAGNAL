/**
 * ============================================================================
 * 파일명: local_server/scripts/test_warn_land_hole_ui.js
 * 역할  : 「특보 현황」 지도에서 **색이 칠해진 육지 구역 자리에는 바다 색을 칠하지 않는가**를 실제 Chromium 으로 본다.
 *         바다 구역 그림(warn_zones.geojson)은 섬과 바닷가 땅까지 덮고 있어, 그대로 두면 바다 남색 위에 육지 초록이 겹쳐
 *         같은 강풍주의보라도 섬은 청록, 뭍은 연두로 달리 보인다(전국 82곳 넓이의 8.8%가 겹친다 — 2026-12-26 실측).
 * 사용자 2026-12-26: 「폴리곤이 제대로 반영된게 맞는지 확인해줄래?」 · 「경계를 말하는거야」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상 : client/js/ocean-map/warnings/ocean_warn_zone.js(_landHoleStart·_landHoleEnd — 바다 색칠 층 둘의 prerender·postrender)
 *                client/js/ocean-map/warnings/ocean_warn_gale.js(filledRings — 지금 색이 칠해진 육지 구역의 고리)
 *                client/assets/warn_zones.geojson · warn_zones_sub.geojson · gale_land_zones.geojson(실제 구역 모양)
 *  - 서버      : 자체 express(임의 포트) — 빈 쪽 + OpenLayers + 위 파일들. /api/gale-status 는 검사가 값을 바꿔 가며 준다
 *  - 나를 쓰는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사.
 * [실행] NODE_PATH=/opt/node-tools/node_modules:/home/user/SEAGNAL/local_server/node_modules node local_server/scripts/test_warn_land_hole_ui.js
 * ============================================================================
 */
'use strict';
const path = require('path'), fs = require('fs'), assert = require('assert'), express = require('express'), { chromium } = require('playwright-core');
const root = path.join(__dirname, '../..'), W = path.join(root, 'client/js/ocean-map/warnings'), A = path.join(root, 'client/assets');

let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn [연계] ← 아래 시나리오 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

const geo = JSON.parse(fs.readFileSync(path.join(A, 'gale_land_zones.geojson'), 'utf8'));
const zid = (name) => geo.features.find((f) => f.properties.name === name).properties.id;
const SINAN = zid('신안(흑산면제외)'), HAMPYEONG = zid('함평'), JINDO = zid('진도'), YEONGAM = zid('영암'), HAENAM = zid('해남북부');
const NOW = Date.parse('2026-10-18T13:00:00+09:00');
/** 육지 구역 현황 한 줄. 예: Z(SINAN, '주의보') → 신안 강풍주의보 발효 중 */
const Z = (id, level, more) => Object.assign({ id, name: geo.features.find((f) => f.properties.id === id).properties.name, kind: '강풍', level, upcoming: false, efMs: NOW - 3600e3, clr: '', relMs: 0, next: null, tmFc: '' }, more || {});
let status = { fresh: true, zones: [Z(SINAN, '주의보'), Z(HAMPYEONG, '주의보')] };

(async () => {
    let browser, server;
    try {
        const app = express();
        app.get('/', (req, res) => res.send('<!doctype html><html><body style="margin:0;background:#fff"><div id="m" style="width:400px;height:600px"></div>'
            + '<button id="ocean-warn-zone-toggle-btn"></button><script src="/ol.js"></script>'
            + '<script>window.tm = new ol.Map({ target: "m", layers: [], controls: [], view: new ol.View({ center: ol.proj.fromLonLat([126.2, 34.85]), zoom: 10 }) }); window.getOceanMap = function () { return window.tm; };</script>'
            + ['ocean_warn_active1', 'ocean_warn_gale', 'ocean_warn_zone'].map((f) => `<script src="/w/${f}.js"></script>`).join('') + '</body></html>'));
        app.get('/ol.js', (req, res) => res.sendFile(path.join(root, 'client/assets/vendor/ol/ol.js')));
        app.use('/w', express.static(W));
        app.get('/api/warn-zones', (req, res) => res.sendFile(path.join(A, 'warn_zones.geojson')));
        app.get('/api/warn-zones-sub', (req, res) => res.sendFile(path.join(A, 'warn_zones_sub.geojson')));
        app.get('/api/gale-zones', (req, res) => res.sendFile(path.join(A, 'gale_land_zones.geojson')));
        app.get('/api/gale-status', (req, res) => res.json(status));
        server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
        browser = await chromium.launch();
        const ctx = await browser.newContext({ viewport: { width: 400, height: 600 }, deviceScaleFactor: 1 });
        await ctx.addInitScript(() => { try { localStorage.setItem('seagnal_warn_zone_visible', 'true'); } catch (e) { /* 저장이 막힌 브라우저 — 아래에서 버튼으로 켠다 */ } });
        const pg = await ctx.newPage();
        const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
        await pg.goto('http://127.0.0.1:' + server.address().port + '/');
        const G = (fn, a) => pg.evaluate(fn, a);
        const wait = (ms) => pg.waitForTimeout(ms);
        /** 육지 현황을 바꾸고 다시 받게 한 뒤 그려질 때까지 기다린다 */
        const setLand = async (zones) => { status = { fresh: true, zones }; await G(() => window.OceanWarnGale.refresh()); await wait(400); };

        await G(() => {
            // 바다 구역은 모두 풍랑주의보 색(남색 0.34)으로 칠한다 — 메인·자식 둘 다(자식 색칠 층도 잘리는지 보려고)
            window.OceanWarnZone.setActiveStyler(function () { return new ol.style.Style({ fill: new ol.style.Fill({ color: 'rgba(30,64,175,0.34)' }) }); });
            window.OceanWarnGale.setVisible(true);
        });
        await pg.waitForFunction(() => window.OceanWarnZone.isLoaded() && window.tm.getLayers().getArray().some((l) => l.getZIndex() === 45 && l.getSource().getFeatures().length === 82), null, { timeout: 20000 });
        await wait(600);

        /**
         * 잴 자리 셋을 고른다(지도 좌표) — island: 신안의 한 섬 안이면서 바다 메인 구역·자식 구역 그림 안 / main: 함평 안이면서 어느 바다 그림에도 안 드는 곳 / sea: 바다 그림 안이면서 어느 육지 구역에도 안 드는 곳.
         * 이름표를 피하려고 조각의 「안쪽 점」에서 조금씩 비켜난 자리들 가운데 조건에 맞는 첫 자리를 쓴다.
         */
        const spots = await G(([sinan, hampyeong]) => {
            const L = window.tm.getLayers().getArray(), land = L.find((l) => l.getZIndex() === 45).getSource().getFeatures();
            const mains = window.OceanWarnZone.getMainSource().getFeatures(), subs = window.OceanWarnZone.getSubSource().getFeatures();
            const inAny = (fs, c) => fs.some((f) => f.getGeometry().intersectsCoordinate(c));
            const res = window.tm.getView().getResolution(), offs = [[26, 26], [-26, 26], [26, -26], [-26, -26], [40, 0], [0, 40]];
            /** 그 구역의 조각마다 안쪽 점 주변에서, 9px 둘레까지 조건(ok)에 맞는 첫 자리 */
            const pick = (id, ok) => {
                const f = land.find((x) => x.get('id') === id), polys = f.getGeometry().getPolygons().sort((a, b) => b.getArea() - a.getArea());
                for (const p of polys) { const ip = p.getInteriorPoint().getCoordinates();
                    for (const o of offs) { const c = [ip[0] + o[0] * res, ip[1] + o[1] * res];
                        if ([[0, 0], [9, 9], [-9, 9], [9, -9], [-9, -9]].every((d) => { const q = [c[0] + d[0] * res, c[1] + d[1] * res]; return p.intersectsCoordinate(q) && ok(q); })) return c; } }
                return null;
            };
            const island = pick(sinan, (q) => inAny(mains, q) && inAny(subs, q));
            const main = pick(hampyeong, (q) => !inAny(mains, q) && !inAny(subs, q));
            const sea = ol.proj.fromLonLat([125.75, 34.6]);
            return { island, main, sea, seaOk: inAny(mains, sea) && !inAny(land, sea) };
        }, [SINAN, HAMPYEONG]);
        /** 그 자리를 화면 가운데에 놓고 9×9 가운데 가장 흔한 색을 잰다(이름표 글자가 걸쳐도 바탕색이 나온다). 그림이 없으면 a:0 */
        const colorAt = (c) => G((c) => {
            window.tm.getView().setCenter(c); window.tm.renderSync();
            const d = document.querySelector('#m canvas').getContext('2d').getImageData(196, 296, 9, 9).data, n = {};
            let best = null; for (let i = 0; i < d.length; i += 4) { const k = d[i] + ',' + d[i + 1] + ',' + d[i + 2] + ',' + d[i + 3]; n[k] = (n[k] || 0) + 1; if (!best || n[k] > n[best]) best = k; }
            const v = best.split(',').map(Number); return { r: v[0], g: v[1], b: v[2], a: v[3] };
        }, c);
        const near = (x, y, t) => Math.abs(x.r - y.r) <= t && Math.abs(x.g - y.g) <= t && Math.abs(x.b - y.b) <= t && Math.abs(x.a - y.a) <= t;
        const green = (c) => c.a > 0 && c.g > c.r + 60 && c.g > c.b + 60;     // 육지 초록만
        const navy = (c) => c.a > 0 && c.b > c.r + 60 && c.b > c.g + 60;      // 바다 남색만
        const S = (o) => JSON.stringify(o);

        await check('잴 자리 — 신안의 섬(바다 메인·자식 그림 안) · 함평 뭍(바다 그림 밖) · 먼 바다(육지 구역 밖)를 실제 구역 모양에서 찾는다', async () => {
            assert.ok(spots.island && spots.main && spots.seaOk, S(spots));
        });
        let cIsland, cMain;
        await check('★섬에 강풍주의보가 칠해져 있으면 그 자리에 바다 남색을 칠하지 않는다 — 섬 색 = 뭍 색(초록 0.34만)', async () => {
            cIsland = await colorAt(spots.island); cMain = await colorAt(spots.main);
            assert.ok(green(cIsland) && green(cMain) && near(cIsland, cMain, 6) && Math.abs(cIsland.a - 87) <= 6, S({ cIsland, cMain }));
        });
        await check('바다(육지 구역 밖)는 그대로 남색이다', async () => {
            const c = await colorAt(spots.sea);
            assert.ok(navy(c) && Math.abs(c.a - 87) <= 6, S(c));
        });
        await check('★강풍경보(0.42 + 빗금)도 같다 — 섬에 초록만(가장 많은 색 = 빗금 사이 바탕)', async () => {
            await setLand([Z(SINAN, '경보')]);
            const c = await colorAt(spots.island);
            assert.ok(green(c) && Math.abs(c.a - 107) <= 6, S(c));
        });
        await check('★발효 전(칠 없음)인 육지 구역은 자르지 않는다 — 섬 위에 바다 남색이 그대로', async () => {
            await setLand([Z(SINAN, '주의보', { upcoming: true, efMs: NOW + 2 * 3600e3 })]);
            const c = await colorAt(spots.island);
            assert.ok(navy(c) && Math.abs(c.a - 144) <= 6, S(c));   // 144 = 메인 0.34 + 자식 0.34 가 겹친 진하기(이 시험은 둘 다 칠한다) — 두 층 모두 그대로라는 뜻
        });
        await check('★육지 특보가 없는 구역은 자르지 않는다 — 종전 그대로 바다 남색', async () => {
            await setLand([Z(HAMPYEONG, '주의보')]);
            const c = await colorAt(spots.island);
            assert.ok(navy(c) && Math.abs(c.a - 144) <= 6, S(c));
        });
        await check('★처음 써보기 예시용 숨김(setMuted) 동안은 자르지 않고, 풀면 다시 자른다', async () => {
            await setLand([Z(SINAN, '주의보')]);
            await G(() => window.OceanWarnGale.setMuted(true)); const m = await colorAt(spots.island);
            await G(() => window.OceanWarnGale.setMuted(false)); const u = await colorAt(spots.island);
            assert.ok(navy(m) && green(u), S({ m, u }));
        });
        await check('★육지 층을 끄면(색칠 모드 꺼짐) 자르지 않는다 · 다시 켜면 자른다', async () => {
            await G(() => window.OceanWarnGale.setVisible(false)); const off = await colorAt(spots.island);
            await G(() => window.OceanWarnGale.setVisible(true)); await wait(400); const on = await colorAt(spots.island);
            assert.ok(navy(off) && green(on), S({ off, on }));
        });
        await check('★자른 것은 바다 색칠 층에만 걸린다 — 바다 구역 선·이름표 층은 섬 위에서도 그려진다(그림판 상태를 되돌려 놓는다)', async () => {
            // 바다 메인 구역의 테두리 한 점을 골라, 그 점이 색칠된 육지 구역 안일 때도 선(진한 색)이 찍히는지 본다(바다 구역 선이 땅 위를 지나는 진도·영암·해남북부)
            await setLand([Z(JINDO, '주의보'), Z(YEONGAM, '주의보'), Z(HAENAM, '주의보')]);
            const r = await G((ids) => {
                const lands = window.tm.getLayers().getArray().find((l) => l.getZIndex() === 45).getSource().getFeatures().filter((x) => ids.indexOf(x.get('id')) >= 0).map((x) => x.getGeometry());
                const mains = window.OceanWarnZone.getMainSource().getFeatures(), res = window.tm.getView().getResolution();
                let at = null;
                for (const f of mains) { const g = f.getGeometry(), ps = g.getPolygons ? g.getPolygons() : [g];
                    for (const p of ps) { const cs = p.getLinearRing(0).getCoordinates();
                        for (let i = 0; i < cs.length - 1 && !at; i++) { const c = [(cs[i][0] + cs[i + 1][0]) / 2, (cs[i][1] + cs[i + 1][1]) / 2];
                            // 선의 양옆 8px 까지 그 육지 구역 안인 자리만(육지 구역 가장자리에 걸친 자리는 뺀다)
                            if (lands.some((l) => [[0, 0], [8, 8], [-8, 8], [8, -8], [-8, -8]].every((d) => l.intersectsCoordinate([c[0] + d[0] * res, c[1] + d[1] * res])))) at = c; } } }
                if (!at) return { at: null };
                window.OceanWarnZone.setActiveStyler(function () { return new ol.style.Style({ fill: new ol.style.Fill({ color: 'rgba(30,64,175,0.34)' }), stroke: new ol.style.Stroke({ color: 'rgb(200,0,200)', width: 5 }) }); });
                window.tm.getView().setCenter(at); window.tm.renderSync();
                const d = document.querySelector('#m canvas').getContext('2d').getImageData(197, 297, 7, 7).data; let hit = 0;
                for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i + 2] > 150 && d[i + 1] < 90) hit++;
                window.OceanWarnZone.setActiveStyler(function () { return new ol.style.Style({ fill: new ol.style.Fill({ color: 'rgba(30,64,175,0.34)' }) }); });
                return { at, hit };
            }, [JINDO, YEONGAM, HAENAM]);
            assert.ok(r.at && r.hit >= 5, S(r));
        });
        // ── 부속 섬(2027-01-01) — 사용자: 「육상의 경우 부속도서가 표시되지 않는 문제가 있어」
        await check('★부속 섬이 제 구역에 들어 있다 — 관매도·병풍도(진도) · 외연도(보령도서) · 우도(연평도.우도) · 입파도(화성) · 격렬비도(태안)', async () => {
            const at = await G((pts) => { const fs = window.tm.getLayers().getArray().find((l) => l.getZIndex() === 45).getSource().getFeatures();
                return pts.map((q) => { const c = ol.proj.fromLonLat(q), f = fs.filter((x) => { const e = [c[0] - 400, c[1] - 400, c[0] + 400, c[1] + 400]; return x.getGeometry().intersectsExtent(e); }); return f.map((x) => x.get('name')).join(); });
            }, [[126.05, 34.235], [125.94, 34.14], [126.08, 36.225], [125.975, 37.609], [126.539, 37.105], [125.575, 36.617]]);
            assert.deepStrictEqual(at, ['진도', '진도', '보령도서', '연평도.우도', '화성', '태안']);
        });
        await check('★구역 82곳 모두 전국 화면에서도 모양이 남고, 작은 섬은 덜어 낸다 · 확대하면 다 나온다', async () => {
            await setLand(geo.features.map((f) => Z(f.properties.id, '주의보')));
            const n = await G(() => { const L = window.tm.getLayers().getArray().find((l) => l.getZIndex() === 45), st = L.getStyle(), fs = L.getSource().getFeatures();
                const c = (res) => fs.map((f) => st(f, res)[0].getGeometry().getPolygons().length); const far = c(1000), near = c(4);
                return { min: Math.min.apply(null, far), far: far.reduce((a, b) => a + b), near: near.reduce((a, b) => a + b), all: fs.reduce((a, f) => a + f.getGeometry().getPolygons().length, 0) }; });
            assert.ok(n.min >= 1 && n.far < 700 && n.near === n.all && n.all > 1500, S(n));
        });
        await check('★바다 색을 비울 고리는 화면 안의 것만, 너무 작은 섬은 빼고 준다(지도를 끌 때 끊기지 않게)', async () => {
            const r = await G(() => { const e = ol.proj.transformExtent([125.8, 34.1, 126.4, 34.8], 'EPSG:4326', 'EPSG:3857'), rs = window.OceanWarnGale.filledRings(e, 150);
                return { n: rs.length, bad: rs.filter((q) => { const b = ol.extent.boundingExtent(q); return !ol.extent.intersects(b, e) || Math.max(b[2] - b[0], b[3] - b[1]) < 8 * 150; }).length }; });
            assert.ok(r.n > 5 && r.n < 200 && r.bad === 0, S(r));
        });
        await check('★육지 태풍의 흰 선은 고리를 한 번만 풀어 만든다(축척을 바꿔도 다시 복사하지 않는다)', async () => {
            await setLand([Z(JINDO, '경보', { kind: '태풍' })]);
            const n = await G((id) => { const L = window.tm.getLayers().getArray().find((l) => l.getZIndex() === 45), st = L.getStyle(), f = L.getSource().getFeatures().find((x) => x.get('id') === id), P = ol.geom.LinearRing.prototype, o = P.getCoordinates;
                st(f, 101); let k = 0; P.getCoordinates = function () { k++; return o.call(this); }; const coast = st(f, 102)[1].getGeometry(); P.getCoordinates = o; return { k, lines: coast.getLineStrings().length }; }, JINDO);
            assert.ok(n.k === 0 && n.lines > 0, S(n));
        });
        await check('경보의 작은 섬은 얇은 테두리로 따로 그린다 — 큰 조각 + 작은 조각 = 전체', async () => {
            const r = await G((id) => { const L = window.tm.getLayers().getArray().find((l) => l.getZIndex() === 45), f = L.getSource().getFeatures().find((x) => x.get('id') === id), t = L.getStyle()(f, 101);
                const isl = t.find((x) => x.getStroke() && x.getStroke().getWidth() === 0.8), n = (g) => g.getPolygons().length; return { big: n(t[0].getGeometry()), small: isl ? n(isl.getGeometry()) : 0, bigW: t[0].getStroke().getWidth() }; }, JINDO);
            assert.ok(r.big > 0 && r.small > 20 && r.bigW === 2.2, S(r));
        });
        await check('구역 파일 — coast 가 가리키는 자리가 모두 있고, 크기가 2MB 아래다', async () => {
            const bad = geo.features.filter((f) => f.properties.coast.some((u) => { const r = (f.geometry.coordinates[u[0]] || [])[u[1]]; return !r || u[2] < 0 || u[3] >= r.length || u[2] >= u[3]; }));
            assert.deepStrictEqual(bad.map((f) => f.properties.name), []);
            assert.ok(fs.statSync(path.join(A, 'gale_land_zones.geojson')).size < 2e6);
        });
        await check('쪽 오류 없음', async () => { assert.deepStrictEqual(errs, []); });
    } catch (e) { console.error('❌ 시험 준비 실패', e); fail++; }
    finally { if (browser) await browser.close(); if (server) server.close(); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
