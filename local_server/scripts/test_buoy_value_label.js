/**
 * ============================================================================
 * 파일명: local_server/scripts/test_buoy_value_label.js
 * 역할  : 해양종합정보 지도의 부이 아래 값(파고·풍속)과 「못 받는 부이」 표시(빨간 이름 + X)를 실제 브라우저로 확인한다.
 * ----------------------------------------------------------------------------
 * [무엇을 보나 — 사용자 2026-12-29 「파고관축을 안하는 부이는 풍속이 우선되어 표출」·「정보를 수신하지못하는 부이는 이름을 빨간색으로 부이에 빨간색 x 표시」]
 *  ① 파고가 있으면 파고 알약, 파고가 없고 풍속만 있으면 풍속 알약(둘 다 노란 이름, X 없음)
 *  ② 값이 없거나 · 전부 비었거나 · 관측한 지 3시간이 넘으면 빨간 이름 + X, 알약 없음
 *  ③ 자료를 통째로 못 받으면(켜는 중·인터넷 끊김) 어느 부이에도 X 가 없다
 *  ④ 즐겨찾기와 겹치면 알약만 숨는다
 *  ⑤ 부이마다 관측 시각이 더 새로운 값을 남기고, 하나도 못 받으면 갖고 있던 값을 지우지 않는다(data.js setBuoyData)
 * [방법] client/ 를 그대로 올린 작은 서버 + 진짜 크로뮴. /api 는 404, 부이 값은 setBuoyData 로 넣고 부이 레이어의 스타일을 읽는다.
 *        관측 시각은 「지금」에서 뺀 값으로 만들어 시각에 매이지 않는다.
 * [연계] → client/js/ocean-map/observation/ocean_buoy.js · client/js/forecast/alerts/data.js  ← scripts/refactor/verify_all.sh SUITES
 * [실행] NODE_PATH=/opt/node-tools/node_modules node local_server/scripts/test_buoy_value_label.js
 * ============================================================================
 */
'use strict';
const path = require('path'), assert = require('assert'), express = require('express');
let chromium;
try { ({ chromium } = require('playwright-core')); } catch (e) { try { ({ chromium } = require('playwright')); } catch (e2) { chromium = null; } }
const root = path.join(__dirname, '../..');
let pass = 0, fail = 0;
/** 사례 하나를 돌리고 결과를 찍는다. @param {string} name @param {Function} fn */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, '—', String(e.message).slice(0, 500)); fail++; } }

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
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    await page.goto(base + '/');
    await page.waitForFunction(() => typeof window.switchMainTab === 'function' && window.OceanGridSampler);
    await page.evaluate(() => document.querySelector('.tab-btn[data-target="ocean-map-section"]').click());
    await page.waitForFunction(() => window.getOceanMap && window.getOceanMap(), null, { timeout: 15000 });
    await page.waitForTimeout(1500);

    // 지귀도(등표 960)·위미(22515)·기상1호(22003)가 떨어져 보이는 자리
    await page.evaluate(() => {
      const v = window.getOceanMap().getView(); v.setCenter(ol.proj.fromLonLat([126.66, 33.215])); v.setZoom(11.2);
      const b = document.getElementById('ocean-buoy-toggle-btn'); if (!b.classList.contains('active')) b.click();
      /** ago 시간 전 관측 시각(한국 12자리) */
      window.__tm = ago => new Date(Date.now() + (9 - ago) * 3600e3).toISOString().replace(/\D/g, '').slice(0, 12);
      /** 부이 하나가 지금 어떻게 그려지나 → {red, icons, pill} (icons: 부이 그림 말고 얹힌 그림 수, pill: 알약 폭 / 없으면 0) */
      window.__look = id => {
        const map = window.getOceanMap(), all = []; (function w(g) { g.getLayers().forEach(l => l.getLayers ? w(l) : all.push(l)); })(map.getLayerGroup());
        for (const l of all) {
          const f = l.getSource && l.getSource() && l.getSource().getFeatures && l.getSource().getFeatures().find(x => x.get('buoyId') === id);
          if (!f) continue;
          const st = l.getStyleFunction()(f, map.getView().getResolution()), text = st.map(s => s.getText()).find(Boolean);
          const over = st.filter(s => s.getImage() instanceof ol.style.Icon).slice(1);
          return { red: text.getFill().getColor() === '#ff4d4d', cross: over.filter(s => !s.getZIndex()).length, pill: over.filter(s => s.getZIndex() === 1).length };
        }
        return null;
      };
      window.__put = async d => { appState.buoyData = {}; setBuoyData(d); await new Promise(r => setTimeout(r, 700)); };
    });
    await page.waitForTimeout(800);
    const look = (data) => page.evaluate(async d => { const o = {}; for (const [k, v] of Object.entries(d)) { const { ago, ...x } = v; o[k] = { id: k, tm: window.__tm(ago || 0), waveHeight: null, windSpeed: null, ...x }; } await window.__put(o); return ['960', '22515', '22003'].map(window.__look); }, data);
    const VALUE = { red: false, cross: 0, pill: 1 }, OFF = { red: true, cross: 1, pill: 0 }, PLAIN = { red: false, cross: 0, pill: 0 };

    await check('① 파고가 있으면 파고, 파고가 없으면 풍속 알약 · ② 값이 없는 부이는 빨간 이름 + X', async () => {
      assert.deepEqual(await look({ 960: { windSpeed: 4.2, windDirection: 29 }, 22003: { waveHeight: 0.8, windSpeed: 5 } }), [VALUE, OFF, VALUE]);
    });
    await check('② 값이 전부 비었거나 관측한 지 3시간이 넘어도 빨간 이름 + X', async () => {
      assert.deepEqual(await look({ 960: { windSpeed: 4.2 }, 22515: {}, 22003: { waveHeight: 0.8, ago: 4 }, 22187: { waveHeight: 0.8 } }), [VALUE, OFF, OFF]);
    });
    await check('③ 통째로 못 받으면 X 없음 · 등표 자료만 빠져도 등표에 X 없음', async () => {
      assert.deepEqual(await look({}), [PLAIN, PLAIN, PLAIN]);
      assert.deepEqual(await look({ 22003: { windSpeed: 2.7, windDirection: 200 } }), [PLAIN, OFF, VALUE]);
    });
    await check('④ 즐겨찾기 자리와 겹치면 알약만 숨는다', async () => {
      const r = await page.evaluate(async () => {
        const old = window.FavWeather.boxes; window.FavWeather.boxes = () => [{ x0: -1e9, y0: -1e9, x1: 1e9, y1: 1e9 }];
        window.dispatchEvent(new Event('favweatherchange')); const hid = window.__look('22003');
        window.FavWeather.boxes = old; window.dispatchEvent(new Event('favweatherchange')); return [hid, window.__look('22003')];
      });
      assert.deepEqual(r, [PLAIN, VALUE]);
    });
    await check('⑤ 더 새로운 관측값을 남긴다 · 하나도 못 받으면 갖고 있던 값 그대로', async () => {
      const r = await page.evaluate(() => {
        appState.buoyData = { a: { tm: '202601011130', waveHeight: 1 }, b: { tm: '202601011100', waveHeight: 1 } };
        setBuoyData({ a: { tm: '202601011100', waveHeight: 2 }, b: { tm: '202601011110', waveHeight: 2 } }); setBuoyData({});
        return [appState.buoyData.a.waveHeight, appState.buoyData.b.waveHeight];
      });
      assert.deepEqual(r, [1, 2]);
    });
    await check('화면 오류 없음', async () => { assert.deepEqual(errors, []); });
  } catch (e) { console.error('❌ 준비 실패 —', e && e.message); fail++; }
  finally { if (browser) await browser.close(); if (server) server.close(); }
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
