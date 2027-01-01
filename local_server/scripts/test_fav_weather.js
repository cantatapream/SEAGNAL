/**
 * ============================================================================
 * 파일명: local_server/scripts/test_fav_weather.js
 * 역할  : 즐겨찾기(★) 위 파고·바람 말풍선을 서버 창구와 실제 브라우저로 확인한다.
 *         (초보자용: 지도를 켜자마자 말풍선이 보이는지, 값이 바텀시트 파고와 같은지, 못 받을 때·끌 때 ★ 와 이름만 남는지 본다.)
 * [사용자 확정 2026-12-29] 「지도를 켰을때부터 미리 표출」·「글자크기 설정에 따라 알약크기와 텍스트가 변화」· 오른쪽 위 「9시 예보」
 * [연계] → routes/ocean4.js(/api/ocean/fav-forecast·/wave) · client/js/ocean-map/layers/fav_weather.js · cctv/ocean_cctv.js(_favLocStyle) ·
 *          menu/ocean_menu.js(favwx 줄)  ← scripts/refactor/verify_all.sh SUITES
 * [실행] NODE_PATH=/opt/node-tools/node_modules node local_server/scripts/test_fav_weather.js
 * ============================================================================
 */
'use strict';
const path = require('path'), assert = require('assert'), express = require('express');
const root = path.join(__dirname, '..', '..'), H = 3600 * 1000;
let chromium;
try { ({ chromium } = require('playwright-core')); } catch (e) { try { ({ chromium } = require('playwright')); } catch (e2) { chromium = null; } }
let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, '—', String(e.message).slice(0, 400)); fail++; } }

// ── 가짜 예보: 지금 칸의 6시간 앞부터 60시간 뒤까지 3시간 간격. 해구마다 값이 다르다. ──
const coords = require(path.join(root, 'client/zone_coords.json'));
const zoneNear = (lat, lon) => Object.keys(coords).reduce((b, z) => { const d = (coords[z].lat - lat) ** 2 + (coords[z].lon - lon) ** 2; return d < b.d ? { z, d } : b; }, { d: Infinity }).z;
const FAVS = [{ id: 'a', name: '울릉도', lat: 37.5, lon: 130.9 }, { id: 'b', name: '제주', lat: 33.2, lon: 126.5 }, { id: 'c', name: '제주 바로 옆', lat: 33.21, lon: 126.52 }, { id: 'd', name: '여수', lat: 34.6, lon: 127.8 }];
const SLOT = Math.floor(Date.now() / (3 * H)) * 3 * H;
// 시험 도중 3시간 칸이 넘어가 값이 바뀌는 일이 없게, 서버와 화면의 시계를 예보 시각 1시간 뒤로 맞춘다
const BASE = SLOT + 1 * H; Date.now = () => BASE;
const tm = (ms) => new Date(ms).toISOString().slice(0, 13).replace(/[-T]/g, '');
const series = (wh, ws, dir) => { const a = []; for (let h = -6; h <= 60; h += 3) a.push({ tm: tm(SLOT + h * H), wh: wh === -999 ? -999 : wh + h / 30, wp: 5, waveDir: 10, ws: ws === -999 ? -999 : ws, windDir: dir }); return a; };
const DATA = { updatedAt: 'x', data: {} };
DATA.data[zoneNear(37.5, 130.9)] = series(1.6, 7.4, 270);
DATA.data[zoneNear(33.2, 126.5)] = series(0.8, 4.0, 90);
DATA.data[zoneNear(34.6, 127.8)] = series(-999, -999, -999);   // 결측
require('../services/cache_manager').readZoneForecastsNow = () => DATA;   // ocean4 를 부르기 전에 바꿔 둔다
const ocean4 = require('../routes/ocean4');

(async () => {
  let browser, server, down = false, favCalls = 0;
  try {
    const app = express();
    app.use('/api/ocean/fav-forecast', (req, res, next) => { favCalls++; if (down) return res.status(503).end(); next(); });
    app.use(ocean4);
    app.get('/', (req, res) => res.sendFile(path.join(root, 'client/index2.html')));
    app.use(express.static(path.join(root, 'client')));
    app.use('/api', (req, res) => res.status(404).json({ ok: false }));
    server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const get = async (u) => { const r = await fetch(base + u); return { status: r.status, j: await r.json().catch(() => null) }; };

    await check('① 서버: 6시간 전부터 24시간 뒤까지, 보낸 순서대로, 결측은 null, 예보 파일만 읽는다', async () => {
      const { j } = await get('/api/ocean/fav-forecast?pts=37.5,130.9;34.6,127.8;33.2,126.5');
      assert.equal(j.success, true); assert.equal(j.points.length, 3);
      assert.deepEqual(j.points[0].map(x => (x.t - SLOT) / H), [-3, 0, 3, 6, 9, 12, 15, 18, 21, 24]);
      assert.deepEqual(j.points[0][1], { t: SLOT, wh: 1.6, ws: 7.4, wd: 270 });
      assert.deepEqual([j.points[1][1].wh, j.points[1][1].ws, j.points[1][1].wd], [null, null, null]);
      assert.equal(j.points[2][1].wh, 0.8);
    });
    await check('② 서버: 값이 바텀시트가 쓰는 /api/ocean/wave 와 같다', async () => {
      const f = (await get('/api/ocean/fav-forecast?pts=37.5,130.9')).j.points[0][1];
      const w = (await get('/api/ocean/wave?lat=37.5&lon=130.9&time=' + new Date(BASE).toISOString())).j;
      assert.deepEqual([f.wh, f.ws, f.wd], [w.waveHeight, w.windSpeed, w.windDir]);
    });
    await check('③ 서버: 좌표가 없거나 이상하거나 너무 많으면 400', async () => {
      for (const q of ['', '?pts=', '?pts=abc,1', '?pts=37.5', '?pts=' + Array(11).fill('37,130').join(';')]) assert.equal((await get('/api/ocean/fav-forecast' + q)).status, 400, q);
    });

    if (!chromium) { console.log('playwright 없음 — 화면 문항 건너뜀'); return; }
    const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
    // 글자 맞춤(hinting)을 끈다 — 검사용 크롬은 글자 폭을 정수로 반올림해 「글자 크기에 비례해 커진다」(⑦)가 어긋난다. 전체판 크롬은 반올림하지 않는다.
    browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox', '--font-render-hinting=none'] });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }), page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    // 말풍선에 적힌 글자를 읽으려고 캔버스의 글자 쓰기를 적어 둔다
    await page.addInitScript((b) => { Date.now = () => b + Math.round(performance.now()); }, BASE);
    await page.addInitScript(() => { window.__t = []; const f = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t) { window.__t.push(String(t)); return f.apply(this, arguments); }; });
    // 글자 폭은 글꼴 크기에 정비례하는 값으로 고정한다(글자마다 0.6배) — GitHub 검사 컴퓨터에서는 글자 폭이 크기에 비례해 늘지 않아(98.67 → 112.33, 높이는 42 → 51 정상)
    //   앱이 배율을 제대로 곱했는데도 ⑦ 이 떨어졌다(main 2026-12-29 부터). 재려는 것은 글꼴이 아니라 앱이 배율을 곱하는지다.
    await page.addInitScript(() => { const f = CanvasRenderingContext2D.prototype.measureText; CanvasRenderingContext2D.prototype.measureText = function (t) { const r = f.apply(this, arguments); Object.defineProperty(r, 'width', { value: String(t).length * 0.6 * parseFloat(/([\d.]+)px/.exec(this.font)[1]) }); return r; }; });
    const open = async () => {
      await page.goto(base + '/');
      await page.waitForFunction(() => typeof window.switchMainTab === 'function' && window.FavWeather && window.OceanMenu && document.getElementById('om-sidebar'));
      await page.evaluate(() => { const s = document.getElementById('splash-screen'); if (s) s.remove(); });
    };
    const openMap = async () => {
      await page.evaluate(() => document.querySelector('.tab-btn[data-target="ocean-map-section"]').click());
      await page.waitForFunction(() => window.getOceanMap && window.getOceanMap() && window.getOceanMap().getLayers().getArray().some(l => l.getZIndex() === 150 && l.getSource().getFeatures && l.getSource().getFeatures().some(f => f.get('kind') === 'location-fav')), null, { timeout: 20000 });
    };
    /** ★ 레이어의 피처마다 말풍선이 있는지·크기를 읽는다. 예: {울릉도: {card:true, w:130, h:40}} */
    const cards = (res) => page.evaluate((res) => {
      const l = window.getOceanMap().getLayers().getArray().find(x => x.getZIndex() === 150 && x.getSource().getFeatures && x.getSource().getFeatures().some(f => f.get('kind') === 'location-fav'));
      const out = {};
      l.getSource().getFeatures().forEach(f => {
        const st = l.getStyleFunction()(f, res), ic = st.map(s => s.getImage && s.getImage()).find(Boolean), im = ic && ic.getImage(1);
        out[f.get('name')] = { card: !!ic, label: st.some(s => s.getText() && s.getText().getText() === f.get('name')), star: st.some(s => s.getText() && s.getText().getText() === '★'), w: im ? im.width / 3 : 0, h: im ? im.height / 3 : 0 };
      });
      return out;
    }, res);
    const NEAR = 20, FAR = 1000;   // 지도 길이(m)/화면점 — 가까이 / 멀리
    const hour = (new Date(SLOT).getUTCHours() + 9) % 24 + '시 예보';

    await open();
    await page.evaluate((f) => localStorage.setItem('ocean_location_favorites_v1', JSON.stringify(f)), FAVS);
    await open(); await page.waitForFunction(() => localStorage.getItem('seagnal_fav_weather_v1'), null, { timeout: 15000 });
    await check('④ 지도를 열기 전에 이미 받아 저장했다(요청 한 번에 4곳)', async () => {
      const d = await page.evaluate(() => JSON.parse(localStorage.getItem('seagnal_fav_weather_v1')));
      assert.equal(Object.keys(d.pts).length, 4); assert.equal(favCalls > 0, true);
    });
    await openMap(); await page.waitForTimeout(800);
    await check('⑤ 지도를 열면 말풍선이 보인다 — 이름·파고·풍속·「N시 예보」, 값이 없는 곳은 ★ 와 이름', async () => {
      const c = await cards(NEAR), t = await page.evaluate(() => window.__t);
      assert.ok(c['울릉도'].card && !c['울릉도'].label && c['울릉도'].star, JSON.stringify(c)); assert.ok(c['제주'].card);
      assert.ok(!c['여수'].card && c['여수'].label && c['여수'].star, '결측 — ★ 와 이름');
      ['울릉도', '1.6', '7.4', 'm/s', hour].forEach(x => assert.ok(t.includes(x), '글자 없음: ' + x));
    });
    await check('⑤-2 시각이 지나면 가장 가까운 예보로 넘어간다 — 1시간 40분 뒤부터 다음 시각, 바텀시트(/api/ocean/wave)가 고르는 값과 같다', async () => {
      for (const min of [80, 100, 170, 280]) {
        const t = await page.evaluate(([ms, res]) => {
          const real = Date.now; Date.now = () => ms; window.__t = [];
          window.MapFont.set(1 + (ms % 7919) / 1e5);   // 크기를 살짝 바꿔 만들어 둔 그림 대신 새로 그리게 한다(글자를 읽으려고)
          window.FavWeather.styleFor('a', res); Date.now = real; return window.__t;
        }, [SLOT + min * 60000, NEAR]);
        const w = (await get('/api/ocean/wave?lat=37.5&lon=130.9&time=' + new Date(SLOT + min * 60000).toISOString())).j;
        const ft = w.forecastTime, h = (Number(ft.slice(8, 10)) + 9) % 24 + '시 예보';
        assert.ok(t.includes(w.waveHeight.toFixed(1)) && t.includes(h), min + '분: ' + t.join(' ') + ' ≠ ' + w.waveHeight + ' ' + h);
      }
      await page.evaluate(() => window.MapFont.set(1));
    });
    await check('⑤-3 수집이 한 시각을 놓쳐 비어 있어도 말풍선이 사라지지 않는다 — 바텀시트처럼 가장 가까운 옆 시각(2026-12-29 운영에서 12시·21시가 빠져 말풍선이 안 보였다)', async () => {
      const z = zoneNear(37.5, 130.9), old = DATA.data[z];
      for (const drop of [[0], [0, 3], [-3, 0, 3, 6]]) {
        DATA.data[z] = old.filter(x => !drop.map(h => tm(SLOT + h * H)).includes(x.tm));
        await page.evaluate(() => window.FavWeather.syncWithSheet(37.5, 130.9)); await page.waitForTimeout(500);
        const w = (await get('/api/ocean/wave?lat=37.5&lon=130.9&time=' + new Date(BASE).toISOString())).j;
        const t = await page.evaluate((res) => { window.__t = []; window.MapFont.set(1 + Math.random() / 50); window.FavWeather.styleFor('a', res); return window.__t; }, NEAR);
        if (!w.success) { assert.deepEqual(t.filter(x => /예보/.test(x)), [], '창도 값이 없는데 말풍선이 있다'); continue; }
        assert.ok(t.includes(w.waveHeight.toFixed(1)) && t.includes((Number(w.forecastTime.slice(8, 10)) + 9) % 24 + '시 예보'), drop + ': ' + t.join(' ') + ' ≠ ' + w.waveHeight + ' ' + w.forecastTime);
      }
      DATA.data[z] = old; await page.evaluate(() => { window.MapFont.set(1); window.FavWeather.syncWithSheet(37.5, 130.9); }); await page.waitForTimeout(500);
    });
    await check('⑥ 멀리서 겹치면 먼저 담은 곳만 말풍선, 가까이 가면 둘 다', async () => {
      const far = await cards(FAR), near = await cards(5);
      assert.ok(far['제주'].card && !far['제주 바로 옆'].card && far['제주 바로 옆'].label, JSON.stringify(far));
      assert.ok(near['제주'].card && near['제주 바로 옆'].card, JSON.stringify(near));
    });
    await check('⑦ 설정 「글자 크기」에 따라 말풍선도 커지고 작아진다', async () => {
      const size = async (k) => { await page.evaluate((k) => window.MapFont.set(k), k); return (await cards(NEAR))['울릉도']; };
      const s = await size(1), b = await size(1.25);
      // CCTV 를 한 번도 안 켰어도 바꾸는 즉시 지도가 다시 그려져야 한다
      const redrawn = await page.evaluate(() => { const l = window.getOceanMap().getLayers().getArray().find(x => x.getZIndex() === 150 && x.getSource().getFeatures && x.getSource().getFeatures().some(f => f.get('kind') === 'location-fav')); const r = l.getRevision(); window.MapFont.set(1.1); return l.getRevision() > r; });
      assert.ok(redrawn, '글자 크기를 바꿔도 다시 그리지 않는다');
      assert.ok(Math.abs(b.w / s.w - 1.25) < 0.06 && b.h > s.h * 1.18, JSON.stringify([s, b]));
      await size(1);
    });
    await check('⑧ 바람 단위를 kts 로 바꾸면 말풍선도 kts(7.4m/s → 14.4kts)', async () => {
      const t = await page.evaluate(async () => { window.__t = []; window.OceanSheet.state.useKts = true; window.OceanSheet.renderCurrentWindValues(); await new Promise(r => setTimeout(r, 500)); return window.__t; });
      assert.ok(t.includes('14.4') && t.includes('kts'), t.join(' '));
      await page.evaluate(() => { window.OceanSheet.state.useKts = false; window.OceanSheet.renderCurrentWindValues(); });
    });
    await check('⑨ 말풍선을 누르면 ★ 를 누른 것처럼 그 자리의 창이 열린다', async () => {
      const r = await page.evaluate(async () => {
        const m = window.getOceanMap(), v = m.getView(); v.setCenter(ol.proj.fromLonLat([130.9, 37.5])); v.setZoom(9); m.renderSync(); await new Promise(r => setTimeout(r, 600));
        const real = window.showOceanBottomSheet; let got = null; window.showOceanBottomSheet = (a, b) => { got = [a, b]; };
        const p = m.getPixelFromCoordinate(ol.proj.fromLonLat([130.9, 37.5]));
        const hit = window.oceanCctv.tryHandleFavLocClick(m, { pixel: [p[0] + 35, p[1] - 32] }); window.showOceanBottomSheet = real; return { hit, got };
      });
      assert.equal(r.hit, true); assert.ok(Math.abs(r.got[0] - 37.5) < 1e-6 && Math.abs(r.got[1] - 130.9) < 1e-6);
    });
    await check('⑨-2 그 사이 예보가 바뀌었으면, 창을 열 때 지도 말풍선도 창과 같은 새 값으로 바뀐다 · 즐겨찾기가 아닌 곳은 받지 않는다', async () => {
      const z = zoneNear(37.5, 130.9), old = DATA.data[z], n0 = favCalls;
      const stored = () => page.evaluate(() => { const l = JSON.parse(localStorage.getItem('seagnal_fav_weather_v1')).pts['37.50000,130.90000']; return [l[1].wh, l[1].ws]; });
      assert.deepEqual(await stored(), [1.6, 7.4]);
      DATA.data[z] = series(2.1, 9.9, 180);
      await page.evaluate(() => window.showOceanBottomSheet(35.5, 130.2)); await page.waitForTimeout(700);
      assert.equal(favCalls, n0, '즐겨찾기가 아닌 곳을 열었는데 받았다'); assert.deepEqual(await stored(), [1.6, 7.4]);
      // 열린 창이 있으면 다른 곳을 눌러도 열리지 않으므로 먼저 닫는다
      await page.evaluate(() => window.OceanSheet.closeSheet()); await page.waitForTimeout(500);
      await page.evaluate(() => { window.__t = []; window.showOceanBottomSheet(37.5, 130.9); });
      await page.waitForFunction(() => /2\.1/.test(document.getElementById('ocean-val-wave').textContent) && window.__t.includes('2.1') && window.__t.includes('9.9'), null, { timeout: 8000 });
      assert.equal(favCalls, n0 + 1); assert.deepEqual(await stored(), [2.1, 9.9]);
      DATA.data[z] = old;
      await page.evaluate(() => window.OceanSheet.closeSheet());
    });
    await check('⑩ [전체 메뉴] 「즐겨찾기 파고·바람」 — 처음에는 켬, 끄면 ★ 와 이름만, 다시 켜면 말풍선', async () => {
      const sw = () => page.evaluate(() => document.querySelector('#om-sidebar [data-om="favwx"]').click());
      const on = () => page.evaluate(() => document.querySelector('#om-sidebar [data-om="favwx"]').getAttribute('aria-checked'));
      assert.equal(await on(), 'true'); await sw(); assert.equal(await on(), 'false');
      let c = await cards(NEAR); assert.ok(!c['울릉도'].card && c['울릉도'].label);
      await sw(); c = await cards(NEAR); assert.ok(c['울릉도'].card);
    });
    await check('⑪ 해양안전 [보기] 화면에서는 말풍선을 숨긴다(해양기상정보를 숨기는 화면)', async () => {
      await page.evaluate(() => document.body.classList.add('ls-safety')); assert.ok(!(await cards(NEAR))['울릉도'].card);
      await page.evaluate(() => document.body.classList.remove('ls-safety')); assert.ok((await cards(NEAR))['울릉도'].card);
    });
    await check('⑫ 즐겨찾기를 새로 담으면 그 곳도 곧 말풍선이 뜬다', async () => {
      await page.evaluate(() => window.oceanFav.locationAdd({ name: '독도', lat: 37.3, lon: 130.8 }));
      await page.waitForTimeout(700); assert.ok((await cards(5))['독도'].card);
    });
    await check('⑬ 서버가 안 되어도 저장된 값으로 바로 그린다 · 저장된 24시간치가 다 지났으면 ★ 와 이름만', async () => {
      down = true; await open(); await openMap(); assert.ok((await cards(NEAR))['울릉도'].card, '저장된 값');
      await page.evaluate((ms) => { const d = JSON.parse(localStorage.getItem('seagnal_fav_weather_v1')); Object.values(d.pts).forEach(a => a.forEach(x => { x.t -= ms; })); localStorage.setItem('seagnal_fav_weather_v1', JSON.stringify(d)); }, 30 * H);
      await open(); await openMap(); const c = await cards(NEAR); assert.ok(!c['울릉도'].card && c['울릉도'].label);
      down = false;
    });
    await check('⑭ 화면 오류 없음', async () => assert.deepEqual(errors, []));
  } catch (e) { console.error('❌ 시험 자체 오류 —', e.message); fail++; }
  finally { if (browser) await browser.close(); if (server) server.close(); console.log(`${pass} PASS / ${fail} FAIL`); process.exit(fail ? 1 : 0); }
})();
