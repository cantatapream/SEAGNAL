/**
 * ============================================================================
 * 파일명: local_server/scripts/test_tide_points_layer.js
 * 역할  : 해양종합정보 [전체 메뉴] 「조석」 스위치(바다타임 지점 구역·핀 · 지점 조석 · 30일 물때)를 실제 브라우저로 눌러 본다.
 *         (초보자용: 켜면 해안도 위에 구역이 나오고, 구역을 누르면 확대되고, 지점을 누르면 바텀시트 조석 칸이
 *          지점 파일 값으로 채워지고, 「30일 물때」 창이 30줄로 뜨는지 확인한다.)
 * ----------------------------------------------------------------------------
 * [무엇을 보나 — 사용자 확정 2026-12-05]
 *  ① 사이드바 「조석」 → 원래 버튼 켜짐 · 배경 해안도 · 구역 21개(지점 수 합 = 목록 수) · 끄면 레이어 숨김
 *  ② 구역을 누르면 지점이 보이는 축척(> 9.5)으로 확대
 *  ③ 지점을 누르면 바텀시트 · 조석 칸 = 지점 파일의 고조·저조(시각 「HH:MM」 · 0시 0분도 살아 있다) · 지점 이름 · 「30일 물때」 버튼
 *  ③-3 「조차」 줄(지점 파일 flow·range, 누르면 설명) · 「조류」 줄(/api/ocean/khoa-stream-day 를 고정 응답으로 바꿔 끼움)
 *  ④ 해를 넘기는 날짜(12-31 → 01-01)도 두 해 파일을 이어 붙인다 · 파일 기간 밖 날짜는 null(시트는 평소 길) · 실측 지점 12월도 있다(2026-12-05 수집)
 *  ⑤ 30일 표 = 30줄 · 월령(음력)·물때·만조·간조 · 뒤로가기로 창 닫힘
 * [시각 의존 없음] 날짜는 모두 고정값(2027-01-15 · 2026-12-20 등)으로 직접 넘긴다. 창 줄 수(30)는 오늘과 무관하다.
 * [방법] client/ 를 그대로 올린 작은 서버 + 진짜 크로뮴. /api 는 404(조류 하루치만 고정 응답) · 127.0.0.1 밖 요청은 끊는다.
 * [연계] → client/js/ocean-map/layers/tide_points_layer.js(window.TidePoints) · ocean_menu.js(SWITCHES.tide) ·
 *          ocean_bottom_sheet3.js(fetchTideForSheet 지점 길) · ocean_map.js(handleMapClick)
 *        ← scripts/refactor/verify_all.sh SUITES
 * [실행] NODE_PATH=/opt/node-tools/node_modules node local_server/scripts/test_tide_points_layer.js
 * ============================================================================
 */
'use strict';
const path = require('path'), fs = require('fs'), assert = require('assert'), express = require('express');
let chromium;
try { ({ chromium } = require('playwright-core')); } catch (e) { try { ({ chromium } = require('playwright')); } catch (e2) { chromium = null; } }
const root = path.join(__dirname, '../..');
let pass = 0, fail = 0;
/** 사례 하나를 돌리고 결과를 찍는다. @param {string} name @param {Function} fn */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, '—', String(e.message).slice(0, 400)); fail++; } }
const hhmm = t => { const s = String(t).padStart(4, '0'); return s.slice(0, 2) + ':' + s.slice(2); };

(async () => {
  if (!chromium) { console.log('playwright 없음 — 건너뜀'); console.log('0 PASS / 0 FAIL'); return; }
  const P27 = path.join(root, 'client/tide_data/points_2027');
  const index = JSON.parse(fs.readFileSync(path.join(P27, 'index.json'), 'utf8')).filter(p => p.ready);
  const f511 = JSON.parse(fs.readFileSync(path.join(P27, 'p/511.json'), 'utf8'));
  // 0시대 물때가 있는 줄을 하나 찾는다(정수 0~59 가 '00:MM' 으로 살아야 한다)
  let zeroCase = null;
  for (const p of index) {
    const f = JSON.parse(fs.readFileSync(path.join(P27, 'p', p.id + '.json'), 'utf8'));
    const r = (f.rows || []).find(r => ['highTide1Time', 'lowTide1Time'].some(k => r[k] != null && r[k] < 60));
    if (r) { zeroCase = { id: p.id, row: r }; break; }
  }
  let browser, server;
  try {
    const app = express();
    app.get('/', (req, res) => res.sendFile(path.join(root, 'client/index2.html')));
    app.use(express.static(path.join(root, 'client')));
    // 조류 하루치 — 날짜로 세 경우를 고정한다(20270115: 정조·가장 셈 있음 · 20270116: 예측 칸 없음 · 그 밖: 실패)
    app.get('/api/ocean/khoa-stream-day', (req, res) => {
      if (req.query.date === '20270115') return res.json({ success: true, date: '20270115', km: 7.9,
        hours: Array.from({ length: 24 }, (_, h) => ({ h, s: 0.3, d: 22 })), slack: [{ h: 6, s: 0.14, d: 118 }, { h: 13, s: 0.13, d: 238 }], peak: [{ h: 9, s: 0.49, d: 22 }] });
      if (req.query.date === '20270116') return res.json({ success: true, date: '20270116', km: null, hours: [], slack: [], peak: [] });
      res.status(500).json({ success: false });
    });
    app.use('/api', (req, res) => res.status(404).json({ ok: false }));
    server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
    browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    await page.goto(base + '/');
    await page.waitForFunction(() => typeof window.switchMainTab === 'function' && window.OceanMenu && window.TidePoints);
    await page.waitForTimeout(600);
    // 앱은 날씨 탭으로 시작한다 — 해양종합정보 탭을 열어야 지도가 만들어진다
    await page.evaluate(() => document.querySelector('.tab-btn[data-target="ocean-map-section"]').click());
    await page.waitForFunction(() => window.getOceanMap && window.getOceanMap(), null, { timeout: 20000 });
    await page.waitForTimeout(800);
    const clean = () => page.evaluate(() => { ['splash-screen', 'server-maintenance-popup', 'network-error-popup'].forEach((id) => { const e = document.getElementById(id); if (e) e.remove(); if (window.PopupStack) window.PopupStack.remove(id); }); });
    await clean();
    const wait = (ms = 500) => page.waitForTimeout(ms);
    const layers = () => page.evaluate(() => window.getOceanMap().getLayers().getArray().filter(l => [125, 126, 127].includes(l.getZIndex())).map(l => ({ z: l.getZIndex(), v: l.getVisible(), n: l.getSource().getFeatures().length })));

    await check('① 사이드바 「조석」 → 원래 버튼 켜짐 · 배경 해안도 · 구역 21개(지점 수 합 = 목록 수)', async () => {
      await page.evaluate(() => window.OceanMenu.open && window.OceanMenu.open());
      await page.evaluate(() => document.querySelector('#om-sidebar [data-om="sw"][data-id="tide"]').click());
      await page.waitForFunction(() => window.getOceanMap().getLayers().getArray().some(l => l.getZIndex() === 125 && l.getVisible()), null, { timeout: 15000 });
      await wait(2200);
      const s = await page.evaluate(() => ({
        on: document.getElementById('ocean-tide-points-toggle-btn').classList.contains('active'), tp: window.TidePoints.isOn(),
        base: window.oceanGetBasemap && window.oceanGetBasemap(),
        labels: window.getOceanMap().getLayers().getArray().find(l => l.getZIndex() === 125).getSource().getFeatures().filter(f => f.get('label')).map(f => f.get('label'))
      }));
      assert.ok(s.on && s.tp, JSON.stringify(s)); assert.equal(s.base, 'coast');
      assert.equal(s.labels.length, 21, s.labels.join('|'));
      const sum = s.labels.reduce((a, l) => a + parseInt(l.split('\n')[1], 10), 0);
      assert.equal(sum, index.length);
      const L = await layers(); assert.equal(L.find(l => l.z === 126).n, index.length);
    });

    await check('② 구역을 누르면 지점이 보이는 축척으로 확대', async () => {
      await page.evaluate(() => { const v = window.getOceanMap().getView(); v.setCenter(ol.proj.fromLonLat([127.5, 35.5])); v.setZoom(7); });
      await wait(500);
      const z = await page.evaluate(async () => {
        const map = window.getOceanMap();
        const lab = map.getLayers().getArray().find(l => l.getZIndex() === 125).getSource().getFeatures().find(f => f.get('label') && f.get('label').indexOf('통영') === 0);
        const px = map.getPixelFromCoordinate(lab.getGeometry().getCoordinates());
        const hit = window.TidePoints.tryHandleMapClick(map, { pixel: px });
        await new Promise(r => setTimeout(r, 900));
        return { hit, z: map.getView().getZoom() };
      });
      assert.ok(z.hit && z.z > 9.5, JSON.stringify(z));
    });

    await check('③ 지점을 누르면 바텀시트 · 조석 칸 = 지점 파일(2027-01-15) · 이름 · 「30일 물때」 버튼', async () => {
      const p = index.find(x => x.id === 511);
      await page.evaluate((p) => { const v = window.getOceanMap().getView(); v.setCenter(ol.proj.fromLonLat([p.lon, p.lat])); v.setZoom(12.5); }, p);
      await wait(900);
      const r = await page.evaluate(async (p) => {
        const map = window.getOceanMap(); map.renderSync();
        const hit = window.TidePoints.tryHandleMapClick(map, { pixel: map.getPixelFromCoordinate(ol.proj.fromLonLat([p.lon, p.lat])) });
        await new Promise(r => setTimeout(r, 1200));
        window.OceanSheet && 0;
        const sheet = document.getElementById('ocean-bottom-sheet');
        return { hit, open: sheet.classList.contains('open') };
      }, p);
      assert.ok(r.hit && r.open, JSON.stringify(r));
      // 날짜를 고정해 다시 채운다(시각 의존 없음)
      const card = await page.evaluate(async (p) => {
        window.OceanSheet.fetchTideForSheet(p.lat, p.lon, new Date(2027, 0, 15));
        await new Promise(r => setTimeout(r, 800));
        const c = document.getElementById('ocean-card-tide');
        return { html: c.innerHTML, name: (c.querySelector('.ocean-tide-point-name') || {}).textContent, btn: !!c.querySelector('.tp-30d-btn[data-id="511"]') };
      }, p);
      const row = f511.rows.find(r => r.date === 20270115);
      assert.equal(card.name, '가사도'); assert.ok(card.btn);
      for (const k of ['highTide1', 'highTide2', 'lowTide1', 'lowTide2']) if (row[k + 'Time'] != null) assert.ok(card.html.includes(hhmm(row[k + 'Time'])), k + ' ' + hhmm(row[k + 'Time']));
    });

    await check('③-3 「조차」 줄 = 지점 파일 flow·range · 누르면 쉬운 설명 · 「조류」 줄 = 정조·가장 셈·거리 · 예측 없음/실패 문구', async () => {
      const row = f511.rows.find(r => r.date === 20270115);
      assert.ok(row.flow != null && row.range != null, '511 2027-01-15 에 flow·range 가 없다');
      const r = await page.evaluate(async () => {
        const c = document.getElementById('ocean-card-tide');
        await new Promise(r => setTimeout(r, 400));
        const flow = c.querySelector('.tp-flow'), cur = c.querySelector('.tp-cur');
        const before = flow && getComputedStyle(flow.querySelector('.tp-row-tip')).display;
        flow && flow.click();
        const after = flow && getComputedStyle(flow.querySelector('.tp-row-tip')).display;
        return { flowText: flow && flow.querySelector('.tp-flow-val').textContent, tip: flow && flow.querySelector('.tp-row-tip').textContent,
          before, after, cur: cur && cur.querySelector('.tp-cur-body').textContent, order: [...c.querySelectorAll('.tp-flow,.tp-cur,.tp-30d-btn')].map(e => ['tp-flow', 'tp-cur', 'tp-30d-btn'].find(k => e.classList.contains(k))) };
      });
      assert.ok(r.flowText.startsWith(row.flow + '%'), JSON.stringify(r));
      assert.ok(r.tip.includes(row.range + ' cm') && r.tip.includes('만조') && r.tip.includes('간조'), r.tip);
      assert.equal(r.before, 'none'); assert.equal(r.after, 'block');
      assert.ok(/정조 약 06:00 · 13:00/.test(r.cur) && /가장 셈 약 09:00 0\.5 m\/s 북북동/.test(r.cur) && r.cur.includes('7.9km'), r.cur);
      assert.deepEqual(r.order, ['tp-flow', 'tp-cur', 'tp-30d-btn']);
      const msg = await page.evaluate(async () => {
        const out = [];
        for (const d of [new Date(2027, 0, 16), new Date(2027, 0, 17)]) {
          window.OceanSheet.fetchTideForSheet(window.OceanSheet.state.lat, window.OceanSheet.state.lon, d);
          await new Promise(r => setTimeout(r, 900));
          const b = document.querySelector('#ocean-card-tide .tp-cur-body'); out.push(b && b.textContent);
        }
        return out;
      });
      assert.ok(msg[0] && msg[0].includes('조류 예측이 없어요'), JSON.stringify(msg));
      assert.ok(msg[1] && msg[1].includes('불러오지 못했어요'), JSON.stringify(msg));
    });

    await check('③-2 0시대 물때(정수 0~59)도 「00:MM」 으로 살아 있다', async () => {
      assert.ok(zeroCase, '0시대 물때가 있는 줄을 못 찾음');
      const p = index.find(x => x.id === zeroCase.id), di = zeroCase.row.date;
      const d = await page.evaluate(async ([p, di]) => {
        const r = await window.TidePoints.dayData(window.TidePoints.pointAt(p.lat, p.lon), new Date(Math.floor(di / 10000), Math.floor(di / 100) % 100 - 1, di % 100));
        return r && r.today;
      }, [p, di]);
      const k = zeroCase.row.highTide1Time != null && zeroCase.row.highTide1Time < 60 ? 'highTide1' : 'lowTide1';
      assert.equal(d[k].time, hhmm(zeroCase.row[k + 'Time']));
    });

    await check('④ 해 넘김(2026-12-31 → 내일 2027-01-01) · 파일 기간 밖(2026-12-01)은 null · 실측 지점 12월도 있다', async () => {
      const p = index.find(x => x.id === 511), w = index.find(x => x.method === 'tidebed실측');
      const r = await page.evaluate(async ([p, w]) => {
        const T = window.TidePoints;
        const a = await T.dayData(T.pointAt(p.lat, p.lon), new Date(2026, 11, 31));
        const b = await T.dayData(T.pointAt(w.lat, w.lon), new Date(2026, 11, 1));
        const b2 = await T.dayData(T.pointAt(w.lat, w.lon), new Date(2026, 11, 10));
        const c = await T.dayData(T.pointAt(w.lat, w.lon), new Date(2027, 0, 10));
        return { a: a && [a.today.requestDate, a.tomorrow && a.tomorrow.requestDate, a.yesterday && a.yesterday.requestDate], b, b2: !!(b2 && b2.today), c: !!(c && c.today) };
      }, [p, w]);
      assert.deepEqual(r.a, [20261231, 20270101, 20261230]); assert.equal(r.b, null); assert.equal(r.b2, true); assert.equal(r.c, true);
    });

    await check('⑤ 30일 표(2026-12-20 부터) — 30줄 · 해를 넘겨 이어짐 · 월령·물때 · 만조·간조 「HH:MM (높이)」', async () => {
      const p = index.find(x => x.id === 511);
      const rows = await page.evaluate(async (p) => window.TidePoints.table30(window.TidePoints.pointAt(p.lat, p.lon), 20261220), p);
      assert.equal(rows.length, 30); assert.equal(rows[0].date, 20261220); assert.equal(rows[29].date, 20270118);
      assert.ok(rows.every(r => r.lunar && r.mul && r.high && r.high.length && r.low && r.low.length), JSON.stringify(rows.find(r => !(r.lunar && r.mul && r.high && r.low))));
      assert.ok(rows.every(r => r.high.concat(r.low).every(s => /^\d\d:\d\d \(-?\d+\)$/.test(s))), JSON.stringify(rows[0]));
      const jan = f511.rows.find(r => r.date === 20270101), j = rows.find(r => r.date === 20270101);
      assert.ok(j.high[0].startsWith(hhmm(Math.min(...[jan.highTide1Time, jan.highTide2Time].filter(x => x != null)))));
    });

    await check('⑤-2 「30일 물때」 버튼 → 창(30줄) · 뒤로가기로 닫힘', async () => {
      await page.evaluate(() => document.querySelector('#ocean-card-tide .tp-30d-btn').click());
      await page.waitForFunction(() => document.querySelectorAll('#tp30-modal .tp30-table tbody tr').length === 30, null, { timeout: 8000 });
      const s = await page.evaluate(() => ({ disp: getComputedStyle(document.getElementById('tp30-modal')).display, title: document.querySelector('#tp30-modal .tp30-title').textContent,
        head: [...document.querySelectorAll('#tp30-modal th')].map(t => t.textContent).join(','), stack: window.PopupStack.list ? window.PopupStack.list() : null,
        overflow: document.querySelector('#tp30-modal .tp30-box').scrollWidth <= document.querySelector('#tp30-modal .tp30-box').clientWidth }));
      assert.equal(s.disp, 'flex'); assert.equal(s.title, '가사도 · 30일 물때'); assert.equal(s.head, '날짜,월령,물때,만조,간조');
      assert.ok(s.overflow, '휴대폰 폭(390)에서 표가 옆으로 넘친다');
      await clean(); await page.evaluate(() => window.PopupStack.popLast());
      await wait(200);
      assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('tp30-modal')).display), 'none');
    });

    await check('⑥-0 같은 좌표에 지점이 여럿(고현항·통영죽도·오비리)이어도 누른 지점이 시트 기준이 된다', async () => {
      const r = await page.evaluate(async () => {
        const T = window.TidePoints, all = await T.loadIndex();
        const g = all.find(p => p.name === '고현항'), others = all.filter(p => p !== g && p.lat.toFixed(5) === g.lat.toFixed(5) && p.lon.toFixed(5) === g.lon.toFixed(5));
        const map = window.getOceanMap(), v = map.getView();
        v.setCenter(ol.proj.fromLonLat([g.lon, g.lat])); v.setZoom(12.5); map.renderSync();
        if (window.OceanSheet.closeSheet) window.OceanSheet.closeSheet();
        await new Promise(r => setTimeout(r, 500));
        T.tryHandleMapClick(map, { pixel: map.getPixelFromCoordinate(ol.proj.fromLonLat([g.lon, g.lat])) });
        const picked = T.pointAt(g.lat, g.lon);
        return { n: others.length, picked: picked && picked.name, ids: [g.id].concat(others.map(o => o.id)) , pid: picked && picked.id };
      });
      assert.ok(r.n >= 1, '같은 좌표 지점이 없어졌다 — 사례를 바꿀 것'); assert.ok(r.ids.includes(r.pid), JSON.stringify(r));
      // 누른 지점(_active)을 돌려준다 — 목록 순서상 마지막(오비리)으로 고정되지 않는다
      const again = await page.evaluate(async () => { const T = window.TidePoints, all = await T.loadIndex(); const g = all.find(p => p.name === '고현항'); return T.pointAt(g.lat, g.lon).name; });
      assert.equal(again, r.picked);
    });

    await check('⑥ 조석 지점이 아닌 자리는 평소 길(pointAt = null)', async () => {
      assert.equal(await page.evaluate(() => window.TidePoints.pointAt(35.0, 128.0)), null);
    });

    await check('⑦ 끄면 레이어 모두 숨김', async () => {
      await page.evaluate(() => { if (window.OceanSheet && window.OceanSheet.closeSheet) window.OceanSheet.closeSheet(); });
      await page.evaluate(() => document.getElementById('ocean-tide-points-toggle-btn').click());
      await wait(300);
      const L = await layers(); assert.ok(L.length === 3 && L.every(l => !l.v), JSON.stringify(L));
    });

    await check('화면 오류 없음', async () => { assert.deepEqual(errors, []); });
  } catch (e) { console.error('❌ 준비 실패 —', e && e.message); fail++; }
  finally { if (browser) await browser.close(); if (server) server.close(); }
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
