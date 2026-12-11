/**
 * ============================================================================
 * 파일명: local_server/scripts/test_tide_field_floor.js
 * 역할  : 갯벌 수위 예측(client/js/ocean-map/layers/tide_field.js)의 「전국에서 고르고 → 확대 → 잠금」을 실제 브라우저로 눌러 본다.
 *         (초보자용: 켜면 대한민국 전체가 보이고 「보고 싶은 곳을 누르세요」 안내가 뜬다. 누르면 그곳으로 확대되고,
 *          확대된 뒤에는 멀리 못 나가게 잠긴다(갯벌이 계속 보이게). 갯벌이 없는 곳을 누르면 알림만 뜬다.)
 * ----------------------------------------------------------------------------
 * [무엇을 보나 — 사용자 확정 2026-12-12]
 *  ① 확대해 보다가 켜도 대한민국 전체 보기로 옮기고 새 안내 글이 뜬다 · 이때 격자 자료(/api/tide-field?)를 받지 않는다
 *     「대한민국 전체가 나오되, 팝업에는 정보를 보고자하는 곳을 클릭하라는 내용을 수정하고, 클릭하면 해당 구역으로 자동 이동되며 확대」
 *  ② 갯벌 자료가 없는 곳(동해안 · 제주 — 서버가 알려 주는 범위 네모 안이어도)을 누르면 옮기지 않고 알림만 「동해안도 그렇게 반영하자」
 *  ③ 갯벌이 있는 곳을 누르면 그곳이 가운데로 오며 표출 줌(11.5) 이상으로 확대 · 안내가 사라지고 자료를 받는다
 *  ④ ★확대된 뒤에는 최소 확대가 11.5 로 잠겨 멀리 못 나간다 「확대된 상태에서는 다시 넓은 범위로 조작할 수 없도록 하자」 · 「확대 잠금 되살려」
 *     (같은 날 먼저 잠금을 없앴다가 되살린 것이다 — tide_field.js 「확대 잠금」 주석)
 *  ⑤ 잠긴 채로도 끌어서 옆으로는 갈 수 있다 ⑥ 끄면 잠금이 풀린다 ⑦ 다시 켜면 다시 전국 보기 + 안내
 * [방법] 저장소의 client/ 를 그대로 올린 작은 서버 + 진짜 크로뮴. /api/tide-field/meta 와 /api/tide-field 만 가짜 자료,
 *        나머지 /api 는 404, 127.0.0.1 밖 요청은 모두 끊는다. 시각에 기대지 않는다(가짜 자료의 시간 범위는 실행 시각 기준으로 만든다).
 * [연계] → client/js/ocean-map/layers/tide_field.js(goWide · zoomToClicked · _belowFloor) · ocean-map/menu/ocean_menu.js([보기] mud)
 *        ← scripts/refactor/verify_all.sh SUITES
 * [실행] NODE_PATH=/opt/node-tools/node_modules node local_server/scripts/test_tide_field_floor.js
 * ============================================================================
 */
'use strict';
const path = require('path'), assert = require('assert'), express = require('express');
let chromium;
try { ({ chromium } = require('playwright-core')); } catch (e) { try { ({ chromium } = require('playwright')); } catch (e2) { chromium = null; } }
const root = path.join(__dirname, '../..');
let pass = 0, fail = 0;
/** 사례 하나를 돌리고 결과를 찍는다. 예: await check('켜면 전국 보기', async () => {...})  @param {string} name @param {Function} fn */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, '—', String(e && e.message).slice(0, 400)); fail++; } }

(async () => {
  if (!chromium) { console.log('playwright 없음 — 건너뜀'); console.log('0 PASS / 0 FAIL'); return; }
  let browser, server;
  const cellReqs = [];
  try {
    const app = express();
    app.get('/api/tide-field/meta', (req, res) => {
      const t0 = new Date(); t0.setUTCMinutes(0, 0, 0);
      res.json({ success: true, ready: true, region_bbox: { lonMin: 124, lonMax: 129.6, latMin: 33.8, latMax: 38.7 }, time_start: t0.toISOString(), time_end: new Date(t0.getTime() + 6 * 3600e3).toISOString(), step_minutes: 60, window_days: 1, cell_deg: 0.0015 });
    });
    // 가짜 자료: 운영처럼 범위(region_bbox)는 동해안까지 들어가는 큰 네모지만, 갯벌 칸은 서쪽(경도 128 미만)에만 있다
    app.get('/api/tide-field', (req, res) => { cellReqs.push(req.originalUrl); const b = String(req.query.bbox || '').split(',').map(Number); const west = b.length === 4 && (b[0] + b[2]) / 2 < 128;
      res.json({ success: true, cells: west ? [{ lon: (b[0] + b[2]) / 2, lat: (b[1] + b[3]) / 2, state: 1, depth_m: -0.1, s: 0.0015 }] : [], cell_deg: 0.0015 }); });
    app.get('/', (req, res) => res.sendFile(path.join(root, 'client/index2.html')));
    app.use(express.static(path.join(root, 'client')));
    app.use('/api', (req, res) => res.status(404).json({ ok: false }));
    server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
    browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (r) => r.request().url().startsWith(base) ? r.continue() : r.abort());
    await page.goto(base + '/');
    await page.waitForFunction(() => typeof window.switchMainTab === 'function' && window.OceanMenu && typeof window.getOceanMap === 'function');
    await page.waitForTimeout(800);
    await page.addStyleTag({ content: '#server-maintenance-popup, #network-error-popup, #survey-user-popup, #sgt-root, #splash-screen { display: none !important; }' });
    await page.evaluate(() => window.switchMainTab('ocean-map-section')); await page.waitForTimeout(1200);
    const W = (ms) => page.waitForTimeout(ms);
    /** 지금 지도의 확대 · 최소 확대 · 가운데(경위도) · 안내 표시 여부 */
    const st = () => page.evaluate(() => { const v = window.getOceanMap().getView(); const h = document.getElementById('mudflat-zoom-hint'); const c = ol.proj.toLonLat(v.getCenter()); return { zoom: v.getZoom(), minZoom: v.getMinZoom(), lon: c[0], lat: c[1], hint: !!h && h.classList.contains('show'), text: h ? h.textContent : '' }; });
    /** 경위도 한 점을 진짜 손가락처럼 누른다(화면 좌표로 바꿔서) */
    const tapAt = async (lon, lat) => { const p = await page.evaluate(([lon, lat]) => { const m = window.getOceanMap(); const q = m.getPixelFromCoordinate(ol.proj.fromLonLat([lon, lat])); const r = m.getTargetElement().getBoundingClientRect(); return [r.left + q[0], r.top + q[1]]; }, [lon, lat]); await page.mouse.click(p[0], p[1]); };
    const wide = (lon, lat) => page.evaluate(([lon, lat]) => { const v = window.getOceanMap().getView(); v.setCenter(ol.proj.fromLonLat([lon, lat])); v.setZoom(7); }, [lon, lat]);

    const min0 = (await st()).minZoom;
    await check('① 줌 13 을 보다 켜도 전국 보기(줌 < 11.5) + 새 안내 글 · 격자 자료 요청 0', async () => {
      await page.evaluate(() => { const v = window.getOceanMap().getView(); v.setCenter(ol.proj.fromLonLat([126.5, 37.4])); v.setZoom(13); }); await W(500);
      await page.evaluate(() => window.OceanMenu.open && window.OceanMenu.open()); await W(400);
      await page.evaluate(() => document.querySelector('#om-sidebar [data-om="view"][data-id="mud"]').click());
      await page.waitForFunction(() => { const h = document.getElementById('mudflat-zoom-hint'); return h && h.classList.contains('show'); }, null, { timeout: 15000 });
      await W(600);
      const s = await st();
      assert.ok(s.zoom < 9, '전국 보기가 아니다: ' + s.zoom);
      assert.ok(/보고 싶은 곳을 누르세요/.test(s.text) && /확대되어/.test(s.text), s.text);
      assert.equal(cellReqs.length, 0, '전국 보기에서 격자를 받았다');   // 누르기 전에는 0 — 누르면 「그 자리에 갯벌이 있는지」를 좁은 범위로 묻는다(_hasCellsNear)
    });
    await check('② 갯벌 자료가 없는 곳(동해안 — 서버 범위 네모 안이지만 칸이 0)을 누르면 옮기지 않고 알림만', async () => {
      await wide(128.6, 37.0); await W(600);
      await tapAt(129.3, 37.3); await W(1500);
      const s = await st();
      assert.ok(s.zoom < 9, '갯벌이 없는 곳인데 확대됐다: ' + s.zoom);
      const toast = await page.evaluate(() => { const t = document.getElementById('ocean-ui-toast'); return t ? t.textContent : ''; });
      assert.ok(/갯벌 예측 자료가 없습니다/.test(toast) && /서해·남해/.test(toast), '알림: ' + toast);
      assert.equal(s.minZoom, min0, '확대하지 않았는데 잠겼다');
      await wide(127.3, 36.0); await W(600);
    });
    await check('③ 갯벌이 있는 곳을 누르면 그곳이 가운데 · 표출 줌 이상 · 안내 사라짐 · 자료를 받는다', async () => {
      await tapAt(126.45, 37.45); await W(1800);
      const s = await st();
      assert.ok(s.zoom >= 11.5, '확대가 안 됐다: ' + s.zoom);
      assert.ok(Math.abs(s.lon - 126.45) < 0.05 && Math.abs(s.lat - 37.45) < 0.05, JSON.stringify(s));
      assert.equal(s.hint, false);
      await W(1200);
      assert.ok(cellReqs.some((u) => /agg=0\.00[0-4]/.test(u) || !/agg=0\.00500/.test(u)), '확대했는데 자료를 안 받았다');
    });
    await check('④ ★확대된 뒤에는 최소 확대가 표출 줌(11.5)으로 잠긴다 — 멀리 나가려 해도 못 나가고 갯벌이 계속 보인다(안내 안 뜸)', async () => {
      assert.equal((await st()).minZoom, 11.5);
      await page.evaluate(() => window.getOceanMap().getView().setZoom(7)); await W(900);
      const s = await st();
      assert.ok(s.zoom >= 11.5, '전국 보기로 나가졌다: ' + s.zoom);
      assert.equal(s.hint, false, '잠긴 뒤에 안내가 떴다');
    });
    await check('⑤ 잠긴 채로도 끌어서 옆으로는 갈 수 있다 — 옮긴 자리의 자료를 받는다', async () => {
      const n0 = cellReqs.length;
      await page.evaluate(() => { const v = window.getOceanMap().getView(); v.setCenter(ol.proj.fromLonLat([126.6, 37.0])); }); await W(1800);
      const s = await st();
      assert.ok(Math.abs(s.lon - 126.6) < 0.05 && s.zoom >= 11.5, JSON.stringify(s));
      assert.ok(cellReqs.length > n0, '옮긴 자리의 자료를 안 받았다');
    });
    await check('⑥ 끄면 안내가 사라지고 최소 확대는 켜기 전 그대로(잠금 풀림)', async () => {
      await page.evaluate(() => window.OceanMenu.closeView && window.OceanMenu.closeView()); await W(900);
      const s = await st();
      assert.equal(s.hint, false); assert.equal(s.minZoom, min0);
    });
    await check('⑦ 다시 켜면 다시 전국 보기 + 안내(다른 지역은 끄고 다시 켜서 고른다)', async () => {
      await page.evaluate(() => window.OceanMenu.open && window.OceanMenu.open()); await W(400);
      await page.evaluate(() => document.querySelector('#om-sidebar [data-om="view"][data-id="mud"]').click());
      await page.waitForFunction(() => { const h = document.getElementById('mudflat-zoom-hint'); return h && h.classList.contains('show'); }, null, { timeout: 15000 });
      const s = await st();
      assert.ok(s.zoom < 9, '전국 보기가 아니다: ' + s.zoom);
      await page.evaluate(() => window.OceanMenu.closeView && window.OceanMenu.closeView()); await W(600);
    });
    assert.deepEqual(errors, []);
    console.log('✅ 화면 오류 없음(pageerror 0)'); pass++;
  } catch (e) {
    console.error('❌ 실행 오류 —', e && e.message); fail++;
  } finally {
    if (browser) await browser.close();
    if (server) server.close();
  }
  console.log(`${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
