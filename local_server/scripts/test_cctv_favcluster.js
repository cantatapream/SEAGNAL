/**
 * ============================================================================
 * 파일명: local_server/scripts/test_cctv_favcluster.js
 * 역할  : CCTV 「묶음 말풍선 + ★ 상시 표시 + 즐겨찾기만 보기」를 실제 브라우저로 확인한다.
 *         (초보자용: CCTV 를 켜면 가까운 CCTV 는 「○○ 등 N개소」로 묶이고, ★ 한 CCTV 는 묶이지 않고 늘 보이며,
 *          즐겨찾기가 3곳을 넘어도 되고, 「즐겨찾기만 보기」를 켜면 ★ 만 남는지 본다.)
 * [사용자 확정 2026-12-10] 「즐겨찾기는 최대 3곳이 아니라 선택하는대로 … 조석처럼 클러스터 … 즐겨찾기 cctv는 상시 떠있도록」
 * [연계] → client/js/ocean-map/cctv/ocean_cctv.js(_cctvRefresh·window.CctvFavOnly·window.oceanFav) · ocean_menu.js(_cctvFavRowHTML)
 *        ← scripts/refactor/verify_all.sh SUITES
 * [실행] NODE_PATH=/opt/node-tools/node_modules node local_server/scripts/test_cctv_favcluster.js
 * ============================================================================
 */
'use strict';
const path = require('path'), assert = require('assert'), express = require('express');
const root = path.join(__dirname, '..', '..');
let chromium;
try { ({ chromium } = require('playwright-core')); } catch (e) { try { ({ chromium } = require('playwright')); } catch (e2) { chromium = null; } }
let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, '—', String(e.message).slice(0, 300)); fail++; } }

(async () => {
  if (!chromium) { console.log('playwright 없음 — 건너뜀'); console.log('0 PASS / 0 FAIL'); return; }
  let browser, server;
  try {
    const app = express();
    app.get('/', (req, res) => res.sendFile(path.join(root, 'client/index2.html')));
    app.use(express.static(path.join(root, 'client')));
    app.use('/api', (req, res) => res.status(404).json({ ok: false }));
    server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
    browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }), page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    await page.goto(base + '/');
    await page.waitForFunction(() => typeof window.switchMainTab === 'function' && window.OceanMenu && document.getElementById('ocean-buoy-toggle-btn'));
    await page.evaluate(() => { const s = document.getElementById('splash-screen'); if (s) s.remove(); });
    await page.evaluate(() => document.querySelector('.tab-btn[data-target="ocean-map-section"]').click());
    await page.waitForFunction(() => window.getOceanMap && window.getOceanMap(), null, { timeout: 20000 });
    await page.waitForTimeout(1500);
    // 지도에 올라간 CCTV 피처(묶음 포함)를 읽는다
    const shown = () => page.evaluate(() => {
      const out = [];
      window.getOceanMap().getLayers().forEach(l => { if (l.getSource && l.getSource() && l.getSource().getFeatures && l.getVisible()) l.getSource().getFeatures().forEach(f => { if (f.get('cctvGroup') || (f.get('cctvId') != null && f.get('providerKey'))) out.push({ g: f.get('cctvGroup') ? f.get('cctvGroup').length : 0, fav: !!f.get('isFav'), id: f.get('cctvId'), pk: f.get('providerKey') }); }); });
      return out;
    });
    const setView = (zoom) => page.evaluate((z) => { const m = window.getOceanMap(), v = m.getView(); v.setCenter(ol.proj.fromLonLat([126.5, 36.5])); v.setZoom(z); }, zoom);
    await page.evaluate(() => document.querySelector('#om-sidebar [data-om="sw"][data-id="cctv"]').click());
    await page.waitForTimeout(800);
    await setView(7); await page.waitForTimeout(800);

    await check('① 멀리서 보면 가까운 CCTV 는 「○○ 등 N개소」 묶음으로 보인다', async () => {
      const s = await shown(); assert.ok(s.some(x => x.g >= 2), '묶음이 없다 ' + s.length);
    });
    let target;
    await check('② ★ 한 CCTV 는 3곳을 넘어도 되고, 멀리서도 묶이지 않고 하나씩 보인다', async () => {
      const ids = await page.evaluate(() => { const P = window.CCTV_PROVIDERS, out = []; Object.keys(P).forEach(k => P[k].items.slice(0, 2).forEach(it => out.length < 5 && out.push({ k, it }))); return out.map(o => ({ cctvId: o.it.cctvId, name: o.it.name, providerKey: o.k })); });
      for (const o of ids) {
        const ok = await page.evaluate((o) => window.oceanFav.cctvAdd({ id: o.cctvId, cctvId: o.cctvId, name: o.name, providerKey: o.providerKey }).ok, o);
        assert.ok(ok, '추가 실패 ' + o.cctvId);
      }
      target = ids; await page.waitForTimeout(500);
      const s = await shown(), favs = s.filter(x => x.fav && !x.g);
      assert.equal(favs.length, ids.length, '★ ' + ids.length + '곳이 하나씩 보여야 한다: ' + JSON.stringify(favs));
    });
    await check('③ 「즐겨찾기만 보기」를 켜면 ★ 만 남고 묶음은 없다', async () => {
      const r = await page.evaluate(() => window.CctvFavOnly.setFavOnly(true)); assert.equal(r, true);
      await page.waitForTimeout(300); const s = await shown();
      assert.equal(s.length, target.length); assert.ok(s.every(x => x.fav && !x.g), JSON.stringify(s));
      await page.evaluate(() => window.CctvFavOnly.setFavOnly(false)); await page.waitForTimeout(300);
    });
    await check('④ 마지막 ★ 을 지우면 「즐겨찾기만 보기」는 저절로 꺼지고 전체가 다시 보인다', async () => {
      await page.evaluate(() => window.CctvFavOnly.setFavOnly(true));
      for (const o of target) await page.evaluate((o) => window.oceanFav.cctvRemove(o.cctvId), o);
      await page.waitForTimeout(400);
      assert.equal(await page.evaluate(() => window.CctvFavOnly.isFavOnly()), false);
      assert.ok((await shown()).length > 0, '지도가 비었다');
    });
    await check('⑤ 지도 최대 확대(15)에서는 묶지 않고 하나씩 보인다', async () => {
      await setView(15); await page.waitForTimeout(600);
      assert.ok((await shown()).every(x => !x.g));
    });
    await check('화면 오류 없음', async () => { assert.deepEqual(errors, []); });
  } catch (e) { console.error('❌ 시험 준비 실패', e.message); fail++; }
  finally { if (browser) await browser.close(); if (server) server.close(); }
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
