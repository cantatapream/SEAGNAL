/**
 * ============================================================================
 * 파일명: local_server/scripts/test_ocean_marker_glide.js
 * 역할  : 해양종합정보 지도의 기상부이·CCTV 표시가 확대·축소 때 「가까운 표시 자리에서 나와 제자리로 / 가까운 표시 자리로 모여」
 *         움직이는지 실제 브라우저로 잰다. (초보자용: 뚝 끊겨 나타나지 않고 0.3초쯤 미끄러지는지, 끝나면 정확히 제자리인지,
 *         주요지점은 움직이지 않는지 본다.)
 * ----------------------------------------------------------------------------
 * [무엇을 보나 — 사용자 2026-12-06 「기상부이에도 그런 작동방식을 … 동일한 속도감으로」·「CCTV에도 반영해줘. 주요지점에는 반영 불필요」]
 *  ① 확대 — 새로 나타난 표시가 제자리 밖에서 시작해 제자리에서 끝난다(부이·CCTV)
 *  ② 축소 — 빠질 표시가 움직이는 동안 남아 있다가 빠지고, 좌표는 제자리로 돌아와 있다
 *  ③ 주요지점(station)은 움직이지 않는다 · 지도를 밀기만 하면 아무것도 움직이지 않는다
 *  ④ 조석 말풍선과 같은 시간(320ms)·감속(세제곱)을 쓴다
 *  ⑤ CCTV 켬 상태는 앱을 다시 열어도 그대로(사용자 2026-12-07 「cctv는 그냥 켜고 껐는데 다시 들어가면 꺼져있어 토글이」 · ocean_cctv.js _restoreOn)
 * [방법] client/ 를 그대로 올린 작은 서버 + 진짜 크로뮴. /api 는 404 — 표시는 window.OceanGridSampler.register 로 가짜 30곳을 끼운다
 *        (같은 type 을 다시 등록하면 덮어쓴다). 127.0.0.1 밖 요청은 끊는다. 시각 의존 없음.
 * [연계] → client/js/ocean-map/observation/ocean_buoy.js(OceanGridSampler · _glidePlan · _stopGlide) · tide_points_layer.js(GLIDE_MS)
 *        ← scripts/refactor/verify_all.sh SUITES
 * [실행] NODE_PATH=/opt/node-tools/node_modules node local_server/scripts/test_ocean_marker_glide.js
 * ============================================================================
 */
'use strict';
const path = require('path'), fs = require('fs'), assert = require('assert'), express = require('express');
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
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    await page.goto(base + '/');
    await page.waitForFunction(() => typeof window.switchMainTab === 'function' && window.OceanGridSampler);
    await page.evaluate(() => document.querySelector('.tab-btn[data-target="ocean-map-section"]').click());
    await page.waitForFunction(() => typeof window.getOceanMap === 'function' && window.getOceanMap(), null, { timeout: 15000 });
    await page.waitForTimeout(1500);

    // 가짜 표시 30곳(6×5, 약 2.2km 간격)을 세 종류로 끼운다 — 축척 9 에서는 일부만, 13 에서는 더 많이 보인다
    await page.evaluate(() => {
      const map = window.getOceanMap(), S = window.OceanGridSampler; S.attach(map);
      window.__g = {};
      ['buoy', 'station', 'cctv'].forEach((type, ti) => {
        const feats = [];
        for (let i = 0; i < 30; i++) {
          const f = new ol.Feature({ geometry: new ol.geom.Point(ol.proj.fromLonLat([126.2 + (i % 6) * 0.024 + ti * 0.004, 34.6 + Math.floor(i / 6) * 0.02 + ti * 0.003])) });
          f.set('_sampleType', type); f.set('markerType', type); f.set('__home', f.getGeometry().getCoordinates()); f.set('__i', i);
          feats.push(f);
        }
        const sink = new ol.source.Vector();
        map.addLayer(new ol.layer.Vector({ source: sink, zIndex: 300 + ti, style: new ol.style.Style({ image: new ol.style.Circle({ radius: 4, fill: new ol.style.Fill({ color: '#f00' }) }) }) }));
        window.__g[type] = { feats, sink };
        S.register({ type, getAll: () => feats, getVisible: () => true, sink });
      });
      // 앱의 CCTV 모듈이 늦게 준비되며 같은 type 을 다시 등록해 덮어쓸 수 있다 — 잴 때마다 가짜가 등록돼 있는지 본다
      const _reg = S.register; let mine = false;
      S.register = function (e) { if (mine || !window.__g[e.type]) return _reg.call(S, e); };
      window.__lock = () => { mine = true; ['buoy', 'station', 'cctv'].forEach(type => { const g = window.__g[type]; _reg.call(S, { type, getAll: () => g.feats, getVisible: () => true, sink: g.sink }); }); mine = false; };
      // 한 번 재는 도구 — 지금 sink 에 든 표시가 제자리에서 화면 몇 점 떨어져 있나(가장 큰 값)·몇 개인가
      window.__off = type => { const v = map.getView().getResolution(); let m = 0; const fs = window.__g[type].sink.getFeatures();
        fs.forEach(f => { const c = f.getGeometry().getCoordinates(), h = f.get('__home'); m = Math.max(m, Math.hypot(c[0] - h[0], c[1] - h[1]) / v); }); return { n: fs.length, off: m }; };
      window.__zoom = async (z, type) => { const v = map.getView(); v.setCenter(ol.proj.fromLonLat([126.26, 34.64])); v.setZoom(z); map.renderSync();
        const path = []; for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 20)); const o = {}; ['buoy', 'station', 'cctv'].forEach(t => o[t] = window.__off(t)); path.push(o); } return path; };
    });
    await page.waitForTimeout(2500);   // 앱 모듈들이 다 준비된 뒤에
    await page.evaluate(() => window.__lock());
    const settle = async z => page.evaluate(z => window.__zoom(z), z);

    await check('① 확대 — 부이·CCTV 가 제자리 밖에서 시작해 제자리에서 끝난다 · ③ 주요지점은 움직이지 않는다', async () => {
      const a = await settle(9), b = await settle(13);
      const n9 = a[a.length - 1], n13 = b[b.length - 1];
      for (const t of ['buoy', 'cctv']) {
        assert.ok(n13[t].n > n9[t].n, t + ': 확대해도 표시가 늘지 않는다 — 사례를 다시 볼 것 ' + n9[t].n + '→' + n13[t].n);
        const offs = b.map(x => x[t].off), moving = offs.filter(d => d > 3).length;
        assert.ok(moving >= 2, t + ': 제자리 밖에서 움직이는 모습이 안 잡혔다(뚝 끊겨 나타남): ' + offs.map(d => d.toFixed(0)).join(','));
        assert.ok(offs[offs.length - 1] < 0.01, t + ': 끝나도 제자리가 아니다 ' + offs[offs.length - 1]);
        assert.ok(Math.max(...offs) <= 400 * 1.5, t + ': 너무 먼 데서 날아온다 ' + Math.max(...offs).toFixed(0));
      }
      assert.ok(b.every(x => x.station.off < 0.01), '주요지점이 움직였다: ' + b.map(x => x.station.off.toFixed(0)).join(','));
    });

    await check('② 축소 — 빠질 표시가 움직이는 동안 남아 있다가 빠지고, 모든 표시의 좌표가 제자리로 돌아와 있다', async () => {
      const b = await settle(9), last = b[b.length - 1];
      for (const t of ['buoy', 'cctv']) {
        const ns = b.map(x => x[t].n), offs = b.map(x => x[t].off);
        assert.ok(Math.max(...ns) > last[t].n, t + ': 움직이는 동안 남아 있지 않았다(바로 빠짐): ' + ns.join(','));
        assert.ok(offs.filter(d => d > 3).length >= 2, t + ': 모이는 모습이 안 잡혔다: ' + offs.map(d => d.toFixed(0)).join(','));
        assert.ok(last[t].off < 0.01, t + ': 끝난 뒤 남은 표시가 제자리가 아니다');
      }
      const strayed = await page.evaluate(() => { let n = 0; ['buoy', 'cctv', 'station'].forEach(t => window.__g[t].feats.forEach(f => { const c = f.getGeometry().getCoordinates(), h = f.get('__home'); if (c[0] !== h[0] || c[1] !== h[1]) n++; })); return n; });
      assert.equal(strayed, 0, '빠진 표시의 좌표가 제자리로 안 돌아왔다(다음에 고를 때 엉뚱한 칸에 든다)');
    });

    await check('③ 지도를 밀기만 하면 아무것도 움직이지 않는다 · 움직이는 도중 다시 확대해도 좌표가 어긋나지 않는다', async () => {
      const r = await page.evaluate(async () => {
        const map = window.getOceanMap(), v = map.getView(), wait = ms => new Promise(r => setTimeout(r, ms));
        await wait(500);
        v.setCenter(ol.proj.fromLonLat([126.30, 34.66])); map.renderSync();
        const pan = []; for (let i = 0; i < 15; i++) { await wait(20); pan.push(Math.max(window.__off('buoy').off, window.__off('cctv').off)); }
        // 움직이는 도중(60ms)에 한 번 더 확대
        v.setZoom(12); map.renderSync(); await wait(60); v.setZoom(13.4); map.renderSync(); await wait(700);
        let stray = 0; ['buoy', 'cctv', 'station'].forEach(t => window.__g[t].feats.forEach(f => { const c = f.getGeometry().getCoordinates(), h = f.get('__home'); if (c[0] !== h[0] || c[1] !== h[1]) stray++; }));
        return { pan: Math.max(...pan), stray };
      });
      assert.ok(r.pan < 0.01, '밀기만 했는데 움직였다: ' + r.pan); assert.equal(r.stray, 0, '도중에 다시 확대하니 좌표가 어긋났다');
    });

    await check('④ 조석 말풍선과 같은 시간·감속을 쓴다(320ms · 세제곱 감속)', async () => {
      const b = fs.readFileSync(path.join(root, 'client/js/ocean-map/observation/ocean_buoy.js'), 'utf8'), t = fs.readFileSync(path.join(root, 'client/js/ocean-map/layers/tide_points_layer.js'), 'utf8');
      const ms = s => (s.match(/GLIDE_MS = (\d+)/) || [])[1], ease = s => /1 - Math\.pow\(1 - t, 3\)/.test(s);
      assert.ok(ms(b) && ms(b) === ms(t), '시간이 다르다: 부이 ' + ms(b) + ' · 조석 ' + ms(t)); assert.ok(ease(b) && ease(t), '감속식이 다르다');
    });

    await check('⑤ CCTV 를 켠 채 앱을 다시 열면(해양종합정보 탭을 한참 뒤에 열어도) 켬 그대로 · 끄면 끔 그대로', async () => {
      // 사용자 2026-12-07 「cctv는 그냥 켜고 껐는데 다시 들어가면 꺼져있어 토글이」 — 켬 상태를 저장하지 않았다(기상부이·조석은 저장).
      //   새 브라우저 칸 = 앱 재실행. setTimeout 을 최대 5ms 로 줄여 「한참」을 흉내 낸다(시계 의존 없음).
      const reopen = async (saved) => {
        const c2 = await browser.newContext({ viewport: { width: 390, height: 844 } }), p2 = await c2.newPage(), errs = [];
        p2.on('pageerror', e => errs.push(e.message));
        try {
          await c2.addInitScript((v) => {
            try { if (v != null) localStorage.setItem('seagnal_cctv_visible', v); } catch (e) { /* 저장 불가면 아래 단정이 알려 준다 */ }
            const st = window.setTimeout; window.setTimeout = (f, d, ...a) => st(f, Math.min(d || 0, 5), ...a);
          }, saved);
          await p2.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
          await p2.goto(base + '/');
          await p2.waitForFunction(() => window.oceanCctv && window.OceanMenu);
          await p2.waitForTimeout(1500);   // 지도 없이 한참(5ms × 300번)
          await p2.evaluate(() => document.querySelector('.tab-btn[data-target="ocean-map-section"]').click());
          await p2.waitForFunction(() => window.getOceanMap && window.getOceanMap(), null, { timeout: 20000 });
          await p2.waitForTimeout(800);
          const r = await p2.evaluate(() => ({ on: window.oceanCctv.isActive(), btn: document.getElementById('ocean-cctv-toggle-btn').classList.contains('active'), body: document.body.classList.contains('ocean-cctv-on') }));
          // 켜 둔 채 끄면 저장값도 끔으로 바뀐다
          let after = null;
          if (r.on) { await p2.evaluate(() => document.getElementById('ocean-cctv-toggle-btn').click()); after = await p2.evaluate(() => localStorage.getItem('seagnal_cctv_visible')); }
          return { ...r, after, errs };
        } finally { await c2.close(); }
      };
      const on = await reopen('true');
      assert.deepEqual([on.on, on.btn, on.body], [true, true, true], '켜 둔 채 다시 열었는데 CCTV 가 꺼져 있다: ' + JSON.stringify(on));
      assert.equal(on.after, 'false', '끄면 저장값도 끔이어야 한다');
      const off = await reopen('false'), none = await reopen(null);
      assert.deepEqual([off.on, off.btn, none.on, none.btn], [false, false, false, false], '꺼 둔 채(또는 처음) 열면 꺼져 있어야 한다');
      assert.deepEqual([...on.errs, ...off.errs, ...none.errs], [], '화면 오류');
    });

    await check('화면 오류 없음', async () => { assert.deepEqual(errors, []); });
  } catch (e) { console.error('❌ 준비 실패 —', e && e.message); fail++; }
  finally { if (browser) await browser.close(); if (server) server.close(); }
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
