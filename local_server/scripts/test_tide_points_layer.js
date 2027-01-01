/**
 * ============================================================================
 * 파일명: local_server/scripts/test_tide_points_layer.js
 * 역할  : 해양종합정보 [전체 메뉴] 「조석」 스위치(바다타임 지점 구역·핀 · 지점 조석 · 월별 물때)를 실제 브라우저로 눌러 본다.
 *         (초보자용: 켜면 보던 지도 위에 구역이 나오고, 구역을 누르면 확대되고, 지점을 누르면 바텀시트 조석 칸이
 *          지점 파일 값으로 채워지고, 「월별 물때」 창이 그 달 표로 뜨는지 확인한다.)
 * ----------------------------------------------------------------------------
 * [무엇을 보나 — 사용자 확정 2026-12-05]
 *  ① 사이드바 「조석」 → 원래 버튼 켜짐 · 배경은 켜기 전 그대로(2026-12-12 사용자 — 그 전에는 해안도로 바꿨다) · 구역 21개(지점 수 합 = 목록 수) · 끄면 레이어 숨김
 *  ② 구역을 누르면 지점이 보이는 축척(> 9.5)으로 확대
 *  ③ 지점을 누르면 바텀시트 · 조석 칸 = 지점 파일의 고조·저조(시각 「HH:MM」 · 0시 0분도 살아 있다) · 지점 이름(「조석」 자리) · 제목 줄 오른쪽 끝 출처 뱃지 · 「월별 물때」 버튼
 *  ③-4 지점 이름은 한 줄(2026-12-11) — 폭 360 에서 가장 긴 이름(11자)은 자간 → 글자 크기 순으로 줄어 한 줄 · 짧은 이름은 그대로 · 폭이 넓어지면 원래 크기
 *  ③-3 조차 영역(지점 파일 flow·range) · 조류 영역(ㆍ정조/ㆍ최강 유속, 예측 기반 뱃지, 15km 넘거나 실패면 없음) · i 안내 팝업
 *       (/api/ocean/khoa-stream-day 는 고정 응답으로 바꿔 끼움)
 *  ④ 해를 넘기는 날짜(12-31 → 01-01)도 두 해 파일을 이어 붙인다 · 파일 기간 밖 날짜는 null(시트는 평소 길) · 실측 지점 12월도 있다(2026-12-05 수집)
 *  ⑤ 월별 물때 = 자료 있는 날만 · 일(요일)·월령·물때·만조·간조 · 머리 가운데 달 넘기기(끝 달에서 막힘) · 출처 뱃지·위·경도 없음 · 줄 펼침 · 뒤로가기로 닫힘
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
    // 조류 하루치 — 날짜로 경우를 고정한다(20270115: 정조·최강 있음 · 20270116: 그날 칸 없음 · 20270118: 15km 넘음 · 그 밖: 실패)
    app.get('/api/ocean/khoa-stream-day', (req, res) => {
      if (req.query.date === '20270115') return res.json({ success: true, date: '20270115', km: 7.9,
        hours: Array.from({ length: 24 }, (_, h) => ({ h, s: 0.3, d: 22 })), slack: [{ h: 6, m: 390 }, { h: 13, m: 780 }], peak: [{ h: 9, s: 0.49, d: 22 }] });
      if (req.query.date === '20270116') return res.json({ success: true, date: '20270116', km: 7.9, hours: [], slack: [], peak: [] });
      if (req.query.date === '20270118') return res.json({ success: true, date: '20270118', km: 15.3,   // 15km 넘음 → 조류 영역을 그리지 않는다
        hours: [{ h: 0, s: 0.5, d: 0 }, { h: 1, s: 0.1, d: 0 }, { h: 2, s: 0.5, d: 0 }], slack: [{ h: 1, s: 0.1, d: 0 }], peak: [] });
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

    await check('① 사이드바 「조석」 → 원래 버튼 켜짐 · 배경은 켜기 전 그대로(2026-12-12 사용자 「조석을 켜도 평소 지도 그대로」) · 구역 21개(지점 수 합 = 목록 수)', async () => {
      const base0 = await page.evaluate(() => window.oceanGetBasemap && window.oceanGetBasemap());
      await page.evaluate(() => window.OceanMenu.open && window.OceanMenu.open());
      await page.evaluate(() => document.querySelector('#om-sidebar [data-om="sw"][data-id="tide"]').click());
      await page.waitForFunction(() => window.getOceanMap().getLayers().getArray().some(l => l.getZIndex() === 125 && l.getVisible()), null, { timeout: 15000 });
      await wait(2200);
      const s = await page.evaluate(() => ({
        on: document.getElementById('ocean-tide-points-toggle-btn').classList.contains('active'), tp: window.TidePoints.isOn(),
        base: window.oceanGetBasemap && window.oceanGetBasemap(),
        labels: window.getOceanMap().getLayers().getArray().find(l => l.getZIndex() === 125).getSource().getFeatures().filter(f => f.get('label')).map(f => f.get('label'))
      }));
      assert.ok(s.on && s.tp, JSON.stringify(s)); assert.equal(s.base, base0, '조석을 켰는데 배경이 바뀌었다');
      assert.equal(s.labels.length, 21, s.labels.join('|'));
      const sum = s.labels.reduce((a, l) => a + parseInt(l.split('\n')[1], 10), 0);
      assert.equal(sum, index.length);
      // 구역 화면(멀리)에서는 지점 말풍선을 그리지 않는다 · 구역은 테두리 없이 말풍선 21개뿐(시안 2-C)
      const L = await layers(); assert.equal(L.find(l => l.z === 126).n, 0); assert.equal(L.find(l => l.z === 125).n, 21);
    });

    await check('② 구역을 누르면 지점이 보이는 축척으로 확대', async () => {
      await page.evaluate(() => { const v = window.getOceanMap().getView(); v.setCenter(ol.proj.fromLonLat([127.5, 35.5])); v.setZoom(7); });
      await wait(500);
      const z = await page.evaluate(async () => {
        const map = window.getOceanMap();
        const lab = map.getLayers().getArray().find(l => l.getZIndex() === 125).getSource().getFeatures().find(f => f.get('label') && f.get('label').indexOf('통영') === 0);
        const px = map.getPixelFromCoordinate(lab.getGeometry().getCoordinates());
        const hit = window.TidePoints.tryHandleMapClick(map, { pixel: [px[0], px[1] - 12] });   // 말풍선 몸통(꼬리 끝이 좌표)
        await new Promise(r => setTimeout(r, 900));
        return { hit, z: map.getView().getZoom() };
      });
      assert.ok(z.hit && z.z > 9.5, JSON.stringify(z));
    });

    await check('③ 지점을 누르면 바텀시트 · 조석 칸 = 지점 파일(2027-01-15) · 이름 · 「월별 물때」 버튼', async () => {
      const p = index.find(x => x.id === 511);
      await page.evaluate((p) => { const v = window.getOceanMap().getView(); v.setCenter(ol.proj.fromLonLat([p.lon, p.lat])); v.setZoom(15); }, p);   // 묶지 않는 축척
      await wait(900);
      const r = await page.evaluate(async (p) => {
        const map = window.getOceanMap(); map.renderSync();
        const px = map.getPixelFromCoordinate(ol.proj.fromLonLat([p.lon, p.lat]));
        const hit = window.TidePoints.tryHandleMapClick(map, { pixel: [px[0], px[1] - 12] });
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
        const btn = c.querySelector('.tp-30d-btn[data-id="511"]');
        return { html: c.innerHTML, name: (c.querySelector('.ocean-tide-title .ocean-tide-point-title') || {}).textContent, title: c.querySelector('.ocean-tide-title').textContent,
          btn: btn && btn.textContent, nameColor: getComputedStyle(c.querySelector('.ocean-tide-point-title')).color,
          src: (() => { const row = c.querySelector('.ocean-tide-title-row'), b = row && row.querySelector(':scope > .tp-badge'); if (!b) return null;
            const R = row.getBoundingClientRect(), Bb = b.getBoundingClientRect(); return { text: b.textContent, last: row.lastElementChild === b, rightGap: Math.round(R.right - Bb.right) }; })() };
      }, p);
      const row = f511.rows.find(r => r.date === 20270115);
      assert.equal(card.name, '가사도'); assert.equal(card.btn, '월별 물때');
      assert.ok(!card.title.includes('조석'), '지점이면 제목에 「조석」 글자가 없다: ' + card.title);   // 사용자 「"조석"이라는 텍스트는 빼고」
      assert.equal(card.nameColor, 'rgb(159, 211, 255)');
      // 출처 뱃지 — 제목 줄 오른쪽 끝(사용자 「오른쪽 정렬해서 붙여줘」)
      assert.deepEqual(card.src, { text: 'SEA:GNAL 산출', last: true, rightGap: 0 });   // 2026-12-11 「자체 산출」→「산출」(사용자 「seagnal 자체산출은 seagnal 산출로 바꿔줘. 뱃지를.」)
      for (const k of ['highTide1', 'highTide2', 'lowTide1', 'lowTide2']) if (row[k + 'Time'] != null) assert.ok(card.html.includes(hhmm(row[k + 'Time'])), k + ' ' + hhmm(row[k + 'Time']));
    });

    await check('③-4 지점 이름은 한 줄 — 자리가 모자라면 자간 → 글자 크기 순으로 줄인다 · 짧은 이름은 그대로 · 폭이 돌아오면 원래 크기', async () => {
      // 사용자 2026-12-11 「지역명이 다음줄로 넘어가는 경우가 생기는데 자간을 줄려서 한줄로」 · 「너무 길어지면 폰트를 줄여서 보기 좋게 한줄로 자동으로」
      const long = index.find(x => x.name === '삼천포화력발전소방파제'), short = index.find(x => x.id === 511);
      assert.ok(long, '가장 긴 이름(11자) 지점이 목록에 있다');
      const measure = (p) => page.evaluate(async (p) => {
        window.OceanSheet.fetchTideForSheet(p.lat, p.lon, new Date(2027, 0, 15));
        await new Promise(r => setTimeout(r, 800));
        const c = document.getElementById('ocean-card-tide'), el = c.querySelector('.ocean-tide-point-title'), row = c.querySelector('.ocean-tide-title-row');
        const rg = document.createRange(); rg.selectNodeContents(el);
        const kids = [...row.querySelectorAll('.ocean-tide-title > *, :scope > .tp-badge')].map(k => k.getBoundingClientRect());
        let overlap = 0; for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) if (kids[i].right > kids[j].left + 0.5 && kids[j].right > kids[i].left + 0.5) overlap++;
        const cs = getComputedStyle(el), R = row.getBoundingClientRect(), B = row.querySelector(':scope > .tp-badge').getBoundingClientRect();
        return { name: el.textContent, lines: new Set([...rg.getClientRects()].map(r => Math.round(r.top))).size, fs: parseFloat(cs.fontSize), ls: cs.letterSpacing,
          base: parseFloat(getComputedStyle(c.querySelector('.ocean-tide-title')).fontSize), clip: el.scrollWidth > el.clientWidth, overlap, rightGap: Math.round(R.right - B.right) };
      }, p);
      await page.setViewportSize({ width: 360, height: 844 }); await wait(400);
      const L = await measure(long), S = await measure(short);
      assert.equal(L.name, '삼천포화력발전소방파제'); assert.equal(L.lines, 1, JSON.stringify(L)); assert.ok(!L.clip && !L.overlap && L.rightGap === 0, JSON.stringify(L));
      assert.notEqual(L.ls, 'normal', '긴 이름은 자간을 줄였다: ' + JSON.stringify(L)); assert.ok(L.fs < L.base && L.fs >= 9, '그래도 넘쳐 글자 크기를 줄였다: ' + JSON.stringify(L));
      assert.equal(S.lines, 1); assert.equal(S.ls, 'normal', '짧은 이름은 건드리지 않는다: ' + JSON.stringify(S)); assert.equal(S.fs, S.base);
      // 폭이 넓어지면(폰 회전) 다시 맞춘다 — 줄였던 글자 크기가 그대로 남지 않는다
      await measure(long);
      await page.setViewportSize({ width: 700, height: 844 }); await wait(500);
      const W = await page.evaluate(() => { const c = document.getElementById('ocean-card-tide'), el = c.querySelector('.ocean-tide-point-title');
        return { fs: parseFloat(getComputedStyle(el).fontSize), ls: getComputedStyle(el).letterSpacing, base: parseFloat(getComputedStyle(c.querySelector('.ocean-tide-title')).fontSize) }; });
      assert.equal(W.ls, 'normal', JSON.stringify(W)); assert.equal(W.fs, W.base, JSON.stringify(W));
      await page.setViewportSize({ width: 390, height: 844 }); await wait(400);
      await measure(short);   // 다음 검사가 쓰는 지점(511)으로 되돌린다
    });

    await check('③-3b 조류예보 지점(10km 안) — 「제주항 기준」 · 정조는 시각과 시작~끝 · 최강도 분까지 · 날짜 제한 없음', async () => {
      const r = await page.evaluate(() => { const d = document.createElement('div'); d.innerHTML = window.TidePoints._t.curBoxHtml({ success: true, km: 3.9, point: '제주항', hours: [], slack: [{ h: 0, m: 5, from: -20, to: 40 }, { h: 15, m: 900, from: 851, to: 958 }], peak: [{ h: 3, m: 231, s: 0.19, d: 264 }] }); return d.textContent; });
      assert.ok(/제주항 기준/.test(r) && /00:05 23:40~00:40/.test(r) && /15:00 14:11~15:58/.test(r) && /03:51 /.test(r), r);
      // 0.1 m/s 아래로 안 느려지는 정조는 시각만 · 주변 지점 특성으로 어림한 곳은 「약」(사용자 2027-01-01 「지역별 특성 … 반영」)
      const q = await page.evaluate(() => [{ point: '안흥', slack: [{ h: 7, m: 440 }] }, { point: '주변 지점', about: true, slack: [{ h: 7, m: 440 }] }].map(o => { const d = document.createElement('div'); d.innerHTML = window.TidePoints._t.curBoxHtml(Object.assign({ success: true, km: 0, hours: [], peak: [{ h: 3, m: 231, s: 0.19 }] }, o)); return d.textContent; }));
      assert.ok(/07:20/.test(q[0]) && !/~|약|--/.test(q[0]) && /주변 예보 지점으로 어림/.test(q[1]) && /약 07:20/.test(q[1]) && /약 03:51/.test(q[1]), q.join(' | '));
    });
    await check('③-3 조차 영역(flow·range 게이지) · 조류 영역(ㆍ정조 / ㆍ최강 유속 · 머리 오른쪽 예측 기반 뱃지) · i → 안내 팝업(줄 정렬) · 그날 칸 없음 문구 · 실패·15km 넘음은 영역 없음', async () => {
      const row = f511.rows.find(r => r.date === 20270115);
      assert.ok(row.flow != null && row.range != null, '511 2027-01-15 에 flow·range 가 없다');
      const r = await page.evaluate(async () => {
        const c = document.getElementById('ocean-card-tide');
        await new Promise(r => setTimeout(r, 400));
        const flow = c.querySelector('.tp-flow'), cur = c.querySelector('.tp-cur');
        const head = cur && cur.querySelector('.tp-sec-head'), badge = head && head.querySelector('.tp-head-badge'), ib = head && head.querySelector('.tp-i-btn');
        return { flowVal: flow && flow.querySelector('.tp-gauge-val').textContent, flowSub: flow && flow.querySelector('.tp-gauge-sub').textContent,
          fill: flow && flow.querySelector('.tp-gauge-fill').style.width, flowH: flow && flow.getBoundingClientRect().height,
          flowOneRow: flow && (() => { const m = e => { const b = flow.querySelector(e).getBoundingClientRect(); return (b.top + b.bottom) / 2; }; return Math.abs(m('.tp-sec-head') - m('.tp-gauge-bar')) < 4 && Math.abs(m('.tp-sec-head') - m('.tp-gauge-val')) < 4; })(),
          grid: cur && cur.querySelector('.tp-cur-grid').innerText.replace(/\s+/g, ' '), badge: badge && badge.textContent,
          badgeRight: badge && Math.abs(badge.getBoundingClientRect().right - head.getBoundingClientRect().right) < 1.5,
          badgeAfterI: badge && ib && badge.getBoundingClientRect().left > ib.getBoundingClientRect().right,
          keepAll: cur && getComputedStyle(cur).wordBreak,
          order: [...c.querySelectorAll('.tp-flow,.tp-cur,.tp-30d-btn')].map(e => ['tp-flow', 'tp-cur', 'tp-30d-btn'].find(k => e.classList.contains(k))) };
      });
      assert.ok(r.flowVal.startsWith(row.flow + '%'), JSON.stringify(r)); assert.equal(r.fill, row.flow + '%');
      assert.ok(r.flowSub.includes('조차 ' + row.range + ' cm') && r.flowSub.includes('조금') && r.flowSub.includes('사리'), r.flowSub);
      assert.ok(r.flowOneRow && r.flowH < 62, '조차 칸은 두 줄(제목·막대·값 한 줄 — 시안 1-A): ' + JSON.stringify([r.flowOneRow, r.flowH]));
      assert.ok(/ㆍ정조 예측 06:30 ?13:00/.test(r.grid) && /ㆍ최강 유속 09:00 북북동 0\.5 m\/s/.test(r.grid), r.grid);
      assert.ok(!/km|대략/.test(r.grid), '거리·「대략」 문구는 영역에 없다(사용자 「이 텍스트도 빼도록」)');
      assert.equal(r.badge, '국립해양조사원 예측 기반'); assert.ok(r.badgeRight && r.badgeAfterI, JSON.stringify(r));
      assert.equal(r.keepAll, 'keep-all');
      assert.deepEqual(r.order, ['tp-flow', 'tp-cur', 'tp-30d-btn']);
      // i → 앱 「안내」 팝업 틀 + 줄 정렬(제목 문단 tf-h · 문장 끝 줄바꿈)
      // (팝업 글은 줄 맞춤이 낱말 안에 「줄 바꾸지 마」 글자 U+2060 을 넣으므로 빼고 읽는다)
      const pop = await page.evaluate(async () => {
        document.querySelector('#ocean-card-tide .tp-cur .tp-i-btn').click();
        await new Promise(r => setTimeout(r, 200));
        const m = document.getElementById('seagnal-custom-modal');
        const out = { open: !!m && getComputedStyle(m).display !== 'none', text: m && m.innerText.replace(/\u2060/g, ''), tfh: m ? m.querySelectorAll('.ocean-info-panel p.tf-h').length : 0,
          nl: m ? [...m.querySelectorAll('.ocean-info-panel p')].some(p => p.textContent.replace(/\u2060/g, '').includes('예요.\n')) : false };
        if (window.closeSeagnalModal) window.closeSeagnalModal();
        return out;
      });
      assert.ok(pop.open && pop.text.includes('조류 보는 법') && pop.text.includes('최강 유속') && pop.text.includes('15km'), JSON.stringify(pop).slice(0, 300));
      assert.ok(pop.tfh >= 4 && pop.nl, JSON.stringify({ tfh: pop.tfh, nl: pop.nl }));
      const msg = await page.evaluate(async () => {
        const out = [];
        for (const d of [new Date(2027, 0, 16), new Date(2027, 0, 17), new Date(2027, 0, 18)]) {
          window.OceanSheet.fetchTideForSheet(window.OceanSheet.state.lat, window.OceanSheet.state.lon, d);
          await new Promise(r => setTimeout(r, 900));
          const c = document.querySelector('#ocean-card-tide');
          out.push({ cur: c.querySelector('.tp-cur') ? c.querySelector('.tp-cur').innerText : null, flow: !!c.querySelector('.tp-flow') });
        }
        return out;
      });
      assert.ok(msg[0].cur && msg[0].cur.includes('오늘부터 3일 안의 날짜만'), JSON.stringify(msg));
      assert.equal(msg[1].cur, null, '받기 실패면 조류 영역이 없다'); assert.equal(msg[2].cur, null, '15km 넘으면 조류 영역이 없다');
      assert.ok(msg.every(m => m.flow), '조차 영역은 그대로');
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

    await check('⑤ 월별 줄(monthRows) — 2026-12 는 자료 있는 5일부터(1~4일 줄 없음) · 2027-01 31줄 · 월령·물때·만조·간조 「HH:MM (높이)」·조차', async () => {
      const p = index.find(x => x.id === 511);
      const [dec, jan] = await page.evaluate(async (p) => { const T = window.TidePoints, pt = T.pointAt(p.lat, p.lon); return [await T.monthRows(pt, 202612), await T.monthRows(pt, 202701)]; }, p);
      assert.equal(dec[0].date, 20261205); assert.equal(dec.length, 27); assert.equal(dec[dec.length - 1].date, 20261231);
      assert.equal(jan.length, 31); assert.equal(jan[0].date, 20270101);
      const all = dec.concat(jan);
      assert.ok(all.every(r => r.lunar && r.mul && (r.high.length || r.low.length)), JSON.stringify(all.find(r => !(r.lunar && r.mul))));
      assert.ok(all.every(r => r.high.concat(r.low).every(s => /^\d\d:\d\d \(-?\d+\)$/.test(s))), JSON.stringify(all[0]));
      const j15 = jan.find(r => r.date === 20270115), f15 = f511.rows.find(r => r.date === 20270115);
      assert.equal(j15.flow, f15.flow); assert.equal(j15.range, f15.range);
      const t = await page.evaluate(() => { const T = window.TidePoints._t; return [T.addMonth(202612, 1), T.addMonth(202701, -1), T.addMonth(202712, 1)]; });
      assert.deepEqual(t, [202701, 202612, 202801]);
    });

    await check('⑤-2 「월별 물때」 창 — 머리(지명 · 가운데 달 넘기기 · ×, 위·경도·출처 뱃지 없음) · 끝 달에서 버튼 막힘 · 줄 펼침(조차·조류) · 뒤로가기로 닫힘', async () => {
      // 기대 글자는 오늘과 무관하게: 첫 달(2026-12)·끝 달(2027-12)로 직접 넘겨서 본다. 달 이름은 올해가 아니면 연도를 붙인다.
      const thisYear = +new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 4);
      const lab = (y, m) => (y !== thisYear ? y + '년 ' : '') + m + '월';
      await page.evaluate(() => document.querySelector('#ocean-card-tide .tp-30d-btn').click());
      await page.waitForFunction(() => document.querySelectorAll('#tp30-modal tr.mm-day').length > 0, null, { timeout: 8000 });
      const go = async (dir, n) => { for (let i = 0; i < n; i++) { await page.evaluate(d => document.querySelector('#tp30-modal .mm-' + d).click(), dir); await wait(250); } };
      await go('prev', 13);   // 첫 달까지(넘쳐도 막힌다)
      await page.waitForFunction(() => document.querySelector('#tp30-modal tr.mm-day[data-date="20261205"]'), null, { timeout: 8000 });
      const s = await page.evaluate(() => {
        const m = document.getElementById('tp30-modal'), r1 = m.querySelector('.mm-row1').getBoundingClientRect(), nav = m.querySelector('.mm-nav').getBoundingClientRect();
        const box = m.querySelector('.tp30-box');
        return { disp: getComputedStyle(m).display, name: m.querySelector('.mm-name').textContent, label: m.querySelector('.mm-label').textContent,
          prevDis: m.querySelector('.mm-prev').disabled, nextDis: m.querySelector('.mm-next').disabled,
          centered: Math.abs((nav.left + nav.right) / 2 - (r1.left + r1.right) / 2) < 1.5,
          rightOrder: [...m.querySelectorAll('.mm-right button')].map(b => b.textContent),
          noSrc: !m.querySelector('.mm-src, .tp-badge'), noLL: !m.querySelector('.mm-ll, .mm-ll-btn') && !/위·경도|°/.test(m.querySelector('.mm-head').textContent),
          head: [...m.querySelectorAll('th')].map(t => t.textContent).join(','), first: m.querySelector('tr.mm-day td').textContent,
          noEarly: !m.querySelector('tr.mm-day[data-date="20261204"]'), overflow: box.scrollWidth <= box.clientWidth };
      });
      assert.equal(s.disp, 'flex'); assert.equal(s.name, '가사도'); assert.equal(s.label, lab(2026, 12));
      assert.ok(s.prevDis && !s.nextDis, '첫 달이면 [<] 만 막힌다'); assert.ok(s.centered, '달 넘기기가 머리 가운데가 아니다');
      assert.deepEqual(s.rightOrder, ['×']); assert.ok(s.noSrc, '월별 창에 출처 뱃지가 남아 있다(사용자 「여기도 빼주고」)'); assert.ok(s.noLL, '위·경도가 남아 있다(사용자 「위경도를 빼줘」)');
      assert.equal(s.head, '일,월령,물때,만조,간조'); assert.equal(s.first, '5(토)'); assert.ok(s.noEarly); assert.ok(s.overflow, '휴대폰 폭(390)에서 표가 옆으로 넘친다');
      // 줄 펼침 — 2026-12-06(조류 받기 실패 → 조차만) · 다시 누르면 접힘
      const ex = await page.evaluate(async () => { const m = document.getElementById('tp30-modal'), tr = m.querySelector('tr.mm-day[data-date="20261206"]');
        tr.click(); await new Promise(r => setTimeout(r, 600)); const d = tr.nextElementSibling;
        const o = { det: d && d.classList.contains('mm-detail'), flow: !!(d && d.querySelector('.tp-flow')), cur: !!(d && d.querySelector('.tp-cur')), open: tr.classList.contains('open') };
        tr.click(); o.closed = !(tr.nextElementSibling && tr.nextElementSibling.classList.contains('mm-detail')); return o; });
      assert.deepEqual(ex, { det: true, flow: true, cur: false, open: true, closed: true });
      // 하나만 펼친다 — 6일을 펼친 채 7일을 누르면 6일은 접힌다(사용자 「하나가 열리면 다른 하나는 닫히도록 아코디언」)
      const acc = await page.evaluate(() => { const m = document.getElementById('tp30-modal'), q = d => m.querySelector('tr.mm-day[data-date="' + d + '"]');
        q('20261206').click(); q('20261207').click();
        const o = { n: m.querySelectorAll('tr.mm-detail').length, open: [].map.call(m.querySelectorAll('tr.mm-day.open'), t => t.getAttribute('data-date')), under7: q('20261207').nextElementSibling.classList.contains('mm-detail') };
        q('20261207').click(); o.after = m.querySelectorAll('tr.mm-detail').length; return o; });
      assert.deepEqual(acc, { n: 1, open: ['20261207'], under7: true, after: 0 });
      // 2027-01 로 넘겨 15일 펼침 → 조류(정조·최강 유속)
      await go('next', 1);
      await page.waitForFunction(() => document.querySelector('#tp30-modal tr.mm-day[data-date="20270115"]'), null, { timeout: 8000 });
      const ex2 = await page.evaluate(async () => { const m = document.getElementById('tp30-modal'), tr = m.querySelector('tr.mm-day[data-date="20270115"]');
        tr.click(); await new Promise(r => setTimeout(r, 600)); const d = tr.nextElementSibling; return { label: m.querySelector('.mm-label').textContent, prevDis: m.querySelector('.mm-prev').disabled, cur: d.querySelector('.tp-cur') && d.querySelector('.tp-cur').innerText.replace(/\s+/g, ' ') }; });
      assert.equal(ex2.label, lab(2027, 1)); assert.equal(ex2.prevDis, false);
      assert.ok(ex2.cur && /ㆍ정조 예측 06:30 ?13:00/.test(ex2.cur), JSON.stringify(ex2));
      // 남은 시간 안에 없는 줄은 그리지 않는다 · 둘 다 없으면 칸 전체를 그리지 않는다(사용자 2026-12-05 「아예 표출하지 말아줘 그 영역을.」)
      const hide = await page.evaluate(() => { const f = window.TidePoints._t.curBoxHtml, H = [{ h: 20, s: 0.3, d: 0 }];
        return { none: f({ success: true, km: 5, hours: H, slack: [], peak: [] }), slack: f({ success: true, km: 5, hours: H, slack: [{ h: 21 }], peak: [] }), peak: f({ success: true, km: 5, hours: H, slack: [], peak: [{ h: 22, s: 0.4, d: 90 }] }) }; });
      assert.equal(hide.none, '');
      assert.ok(/ㆍ정조/.test(hide.slack) && !/최강 유속/.test(hide.slack) && !/없음/.test(hide.slack), hide.slack);
      assert.ok(/최강 유속/.test(hide.peak) && !/ㆍ정조/.test(hide.peak) && !/없음/.test(hide.peak), hide.peak);
      await go('next', 13);   // 끝 달까지
      const last = await page.evaluate(() => { const m = document.getElementById('tp30-modal'); return [m.querySelector('.mm-label').textContent, m.querySelector('.mm-prev').disabled, m.querySelector('.mm-next').disabled]; });
      assert.deepEqual(last, [lab(2027, 12), false, true]);
      await clean(); await page.evaluate(() => window.PopupStack.popLast());
      await wait(400);   // 닫히는 모습이 0.22초 남는다(2026-12-26 화면 전환)
      assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('tp30-modal')).display), 'none');
      // 표준항 지점은 「국립해양조사원 제공」(바텀시트 제목 줄 뱃지 글자) · 목록에 없는 id 는 빈 글자
      const std = index.find(x => x.method === '표준항');
      const src = await page.evaluate((id) => [window.TidePoints.srcBadgeHtml({ pointId: id }), window.TidePoints.srcBadgeHtml({ pointId: -1 })], std.id);
      assert.ok(/>국립해양조사원 제공</.test(src[0]), src[0]); assert.equal(src[1], '');
    });

    await check('⑥-0 같은 좌표에 지점이 여럿(고현항·통영죽도·오비리)이어도 누른 지점이 시트 기준이 된다', async () => {
      const r = await page.evaluate(async () => {
        const T = window.TidePoints, all = await T.loadIndex();
        const g = all.find(p => p.name === '고현항'), others = all.filter(p => p !== g && p.lat.toFixed(5) === g.lat.toFixed(5) && p.lon.toFixed(5) === g.lon.toFixed(5));
        const map = window.getOceanMap(), v = map.getView();
        v.setCenter(ol.proj.fromLonLat([g.lon, g.lat])); v.setZoom(14.6); map.renderSync();   // 묶지 않는 축척(14.5) 바로 위 — 지도 최대(15)까지 확대되는지 본다
        if (window.OceanSheet.closeSheet) window.OceanSheet.closeSheet();
        await new Promise(r => setTimeout(r, 500)); map.renderSync();
        const px = map.getPixelFromCoordinate(ol.proj.fromLonLat([g.lon, g.lat]));
        // 같은 좌표 지점은 가까이서도 「○○ 등 N개소」 하나로 남고(사용자 「이거는 묶으면 되는거 아니야 ?」),
        // 누르면 확대되면서 지점마다 말풍선이 위로 펼쳐진다(사용자 「같은자리 지점을 누르면 확대되면서 펼쳐지면 되는거잖아.」)
        const lay = () => map.getLayers().getArray().find(l => l.getZIndex() === 126).getSource().getFeatures();
        const grp = lay().filter(f => (f.get('tideGroup') || []).includes(g));
        const z0 = v.getZoom();
        T.tryHandleMapClick(map, { pixel: [px[0], px[1] - 12] });
        await new Promise(r => setTimeout(r, 900)); map.renderSync();
        const same = lay().filter(f => { const q = f.get('tidePoint'); return q && q.lat.toFixed(5) === g.lat.toFixed(5) && q.lon.toFixed(5) === g.lon.toFixed(5); });
        window.__pick = { groups: grp.length, label: grp[0] && grp[0].get('bMain') + grp[0].get('bSub'), z0, z1: v.getZoom(), sheet0: document.getElementById('ocean-bottom-sheet').classList.contains('open'),
          ups: same.map(f => f.get('bDx') || 0).sort((a, b) => a - b), stillGroup: lay().some(f => (f.get('tideGroup') || []).includes(g)) };
        // 펼쳐진 것 가운데 둘째(통영죽도든 무엇이든)를 누른다 — 옆으로 옮겨진 만큼, 띄운 높이(20)만큼 위
        const px2 = map.getPixelFromCoordinate(ol.proj.fromLonLat([g.lon, g.lat])), second = same.find(f => f.get('bDx') === window.__pick.ups[1]);
        T.tryHandleMapClick(map, { pixel: [px2[0] + window.__pick.ups[1], px2[1] - 20 - 7 - 12] });
        window.__pick.want = second && second.get('tidePoint').name;
        await new Promise(r => setTimeout(r, 400));
        // 멀어지면 다시 접힌다
        window.__pick.after = await (async () => { v.setZoom(13); map.renderSync(); await new Promise(r => setTimeout(r, 400)); v.setZoom(15); map.renderSync(); await new Promise(r => setTimeout(r, 400)); return lay().some(f => (f.get('tideGroup') || []).includes(g)); })();
        const picked = T.pointAt(g.lat, g.lon);
        return { pick: window.__pick, n: others.length, picked: picked && picked.name, ids: [g.id].concat(others.map(o => o.id)) , pid: picked && picked.id };
      });
      assert.ok(r.n >= 1, '같은 좌표 지점이 없어졌다 — 사례를 바꿀 것'); assert.ok(r.ids.includes(r.pid), JSON.stringify(r));
      const k = r.pick;
      assert.equal(k.groups, 1, JSON.stringify(k)); assert.ok(new RegExp('^.+ 등 ' + (r.n + 1) + '개소$').test(k.label), k.label);
      assert.ok(k.z1 > k.z0 + 0.3 && !k.sheet0 && !k.stillGroup, '누르면 확대되고 묶음이 풀린다(시트는 아직 안 열림): ' + JSON.stringify(k));
      assert.equal(k.ups.length, r.n + 1); assert.equal(new Set(k.ups).size, k.ups.length, '펼친 말풍선이 서로 다른 자리: ' + k.ups);
      assert.ok(k.ups.every(u => u !== 0) || k.ups.length % 2 === 1, '펼친 말풍선은 지점에서 옆으로 옮겨진다: ' + k.ups);
      assert.equal(r.picked, k.want, '펼쳐진 말풍선 가운데 누른 지점이 시트 기준: ' + JSON.stringify(k));
      assert.equal(k.after, true, '멀어졌다 오면 다시 묶여 있다');
      // 누른 지점(_active)을 돌려준다 — 목록 순서상 마지막(오비리)으로 고정되지 않는다
      const again = await page.evaluate(async () => { const T = window.TidePoints, all = await T.loadIndex(); const g = all.find(p => p.name === '고현항'); return T.pointAt(g.lat, g.lon).name; });
      assert.equal(again, r.picked);
    });

    await check('⑥-1 묶음 말풍선 — 가까운 지점은 「○○ 등 N개소」 · 지점은 하나도 안 빠진다 · 누르면 확대 · 가까이서는 묶지 않는다', async () => {
      const pure = await page.evaluate(() => { const G = window.TidePoints._t.groupPoints;
        const g = G([{ id: 1, mx: 0, my: 0 }, { id: 2, mx: 50, my: 0 }, { id: 3, mx: 5000, my: 0 }, { id: 4, mx: 10, my: 5 }], 1, { 4: true });
        return g.map(x => x.pts.map(p => p.id).join('+')); });
      assert.deepEqual(pure, ['1+2', '3']);   // 4 는 즐겨찾기라 묶음에 들지 않는다
      const mok = index.find(x => x.name === '목포') || index.find(x => x.id === 511);
      const r = await page.evaluate(async (c) => {
        const map = window.getOceanMap(), v = map.getView(), src = () => map.getLayers().getArray().find(l => l.getZIndex() === 126).getSource().getFeatures();
        if (window.OceanSheet.closeSheet) window.OceanSheet.closeSheet();   // 앞 사례가 연 시트를 닫고 본다
        await new Promise(r => setTimeout(r, 400));
        v.setCenter(ol.proj.fromLonLat([c.lon, c.lat])); v.setZoom(11); map.renderSync(); await new Promise(r => setTimeout(r, 500)); map.renderSync();
        const fs = src(), grp = fs.filter(f => f.get('tideGroup')), one = fs.filter(f => f.get('tidePoint'));
        const total = one.length + grp.reduce((a, f) => a + f.get('tideGroup').length, 0);
        const size = map.getSize();
        const g = grp.map(f => ({ f, px: map.getPixelFromCoordinate(f.getGeometry().getCoordinates()) })).filter(o => o.px[0] > 40 && o.px[0] < size[0] - 40 && o.px[1] > 150 && o.px[1] < size[1] - 150)[0];
        const label = g.f.get('bMain') + g.f.get('bSub'), n = g.f.get('tideGroup').length, z0 = v.getZoom();
        const hit = window.TidePoints.tryHandleMapClick(map, { pixel: [g.px[0], g.px[1] - 12] });
        await new Promise(r => setTimeout(r, 900)); map.renderSync();
        const z1 = v.getZoom(), sheet = document.getElementById('ocean-bottom-sheet').classList.contains('open');
        v.setZoom(15); map.renderSync(); await new Promise(r => setTimeout(r, 400));
        const near = src();
        return { groups: grp.length, total, label, n, hit, z0, z1, sheet, nearSameOnly: near.filter(f => f.get('tideGroup')).every(f => { const a = f.get('tideGroup'); return a.every(q => Math.abs(q.lat - a[0].lat) < 1e-3 && Math.abs(q.lon - a[0].lon) < 1e-3); }),
          nearTotal: near.reduce((n, f) => n + (f.get('tideGroup') ? f.get('tideGroup').length : 1), 0) };
      }, mok);
      assert.ok(r.groups > 0, JSON.stringify(r)); assert.equal(r.total, index.length, '묶음+낱개 = 전체 지점: ' + JSON.stringify(r));
      assert.ok(new RegExp('^.+ 등 ' + r.n + '개소$').test(r.label) && r.n >= 2, r.label);
      assert.ok(r.hit && r.z1 >= r.z0 + 1 && !r.sheet, '묶음을 누르면 확대만 한다: ' + JSON.stringify(r));
      // 가까이서는 거리로 묶지 않는다 — 남는 묶음은 같은 자리 지점뿐이고 지점은 하나도 안 빠진다
      assert.ok(r.nearSameOnly, JSON.stringify(r)); assert.equal(r.nearTotal, index.length);
    });

    await check('⑥-2 즐겨찾기 — 조석 지점 시트의 ☆ 로 켜고 끈다 · 붙어 있으면 「★ ○○ 등 N개소」로 묶이고 가장 가까이에서는 각각 · 전국 화면에서도 보인다 · 하단 즐겨찾기 줄에는 안 들어간다', async () => {
      const r = await page.evaluate(async () => {
        const T = window.TidePoints, all = await T.loadIndex(), map = window.getOceanMap(), v = map.getView();
        const lay = z => map.getLayers().getArray().find(l => l.getZIndex() === z), tick = async (ms) => { await new Promise(r => setTimeout(r, ms || 400)); map.renderSync(); };
        const a = all.find(p => p.id === 511);
        // a 에서 가장 가까운 다른 지점 b — 붙어 있는 즐겨찾기 둘
        const b = all.filter(p => p !== a && (p.lat !== a.lat || p.lon !== a.lon)).sort((x, y) => Math.hypot(x.lat - a.lat, x.lon - a.lon) - Math.hypot(y.lat - a.lat, y.lon - a.lon))[0];
        const chips0 = document.querySelectorAll('#ocean-fav-bar .ocean-fav-chip').length, btn = document.getElementById('ocean-sheet-fav-btn');
        const out = { chips0 };
        for (const p of [a, b]) {
          v.setCenter(ol.proj.fromLonLat([p.lon, p.lat])); v.setZoom(15); map.renderSync(); await tick();
          const px = map.getPixelFromCoordinate(ol.proj.fromLonLat([p.lon, p.lat]));
          T.tryHandleMapClick(map, { pixel: [px[0], px[1] - 12] }); await tick(600);
          if (p === a) out.before = btn.classList.contains('active');
          btn.click(); await tick(300);
          if (p === a) { out.after = btn.classList.contains('active'); out.modal = !!document.querySelector('.ocean-fav-name-modal, #ocean-fav-name-modal'); }
        }
        out.fav = [T.isFav(a.id), T.isFav(b.id)]; out.stored = JSON.parse(localStorage.getItem('seagnal_tide_fav_v1'));
        out.ids = [a.id, b.id];
        // 가장 가까이(15)에서는 즐겨찾기 둘이 각각
        out.favNear = lay(127).getSource().getFeatures().map(f => !!f.get('tidePoint'));
        // 묶이는 축척에서는 붙어 있는 즐겨찾기 둘이 「★ ○○ 등 2개소」 하나로(사용자 2026-12-11 「묶어」) · 일반 묶음에는 들지 않는다
        v.setZoom(10.5); map.renderSync(); await tick();
        const favF = lay(127).getSource().getFeatures(), bub = lay(126).getSource().getFeatures();
        out.favN = favF.length; out.favLabels = favF.map(f => f.get('bMain')); out.favKinds = favF.map(f => f.get('bKind'));
        out.favSub = favF.map(f => f.get('bSub')); out.favGrpIds = favF.map(f => (f.get('tideGroup') || []).map(q => q.id).sort((x, y) => x - y));
        out.inGroups = bub.some(f => (f.get('tideGroup') || []).some(q => q.id === a.id || q.id === b.id) || (f.get('tidePoint') && (f.get('tidePoint').id === a.id || f.get('tidePoint').id === b.id)));
        out.total = bub.concat(favF).reduce((n, f) => n + (f.get('tideGroup') ? f.get('tideGroup').length : 1), 0);
        // 전국 화면
        v.setZoom(7); map.renderSync(); await tick();
        out.farVisible = lay(127).getVisible() && lay(127).getSource().getFeatures().length; out.farBub = lay(126).getSource().getFeatures().length;
        out.chips1 = document.querySelectorAll('#ocean-fav-bar .ocean-fav-chip').length;
        // 묶인 즐겨찾기를 누르면 시트가 아니라 풀리는 쪽으로 확대된다
        const gpx = map.getPixelFromCoordinate(lay(127).getSource().getFeatures()[0].getGeometry().getCoordinates());
        document.getElementById('ocean-bottom-sheet').classList.remove('open');
        out.grpHit = T.tryHandleMapClick(map, { pixel: [gpx[0], gpx[1] - 12] }); await tick(900);
        out.grpZoom = v.getZoom(); out.grpSheet = document.getElementById('ocean-bottom-sheet').classList.contains('open');
        // 하나만 남기고(둘째는 끈다) 전국 화면에서 즐겨찾기 말풍선을 눌러 시트를 열고 ☆ 로 끈다
        T.toggleFav(b.id); v.setZoom(7); map.renderSync(); await tick();
        out.farOne = lay(127).getSource().getFeatures().map(f => !!f.get('tidePoint'));
        const fpx = map.getPixelFromCoordinate(ol.proj.fromLonLat([a.lon, a.lat]));
        out.favHit = T.tryHandleMapClick(map, { pixel: [fpx[0], fpx[1] - 12] }); await tick(600);
        // 전국 화면(7)에서 누르면 적당히(12) 확대되고 — 과도하지 않게 — 이미 가까우면(15) 축척은 그대로다
        //   (사용자 「확대되면서(과도한 확대 말고) 해당 바텀시트가 켜지기를 바래」)
        await tick(1600); /* 확대에 1.4초 걸린다(FAV_TAP_MS) */ out.favZoom = v.getZoom(); out.favSheet = document.getElementById('ocean-bottom-sheet').classList.contains('open');
        v.setZoom(15); map.renderSync(); await tick();
        const fpx2 = map.getPixelFromCoordinate(ol.proj.fromLonLat([a.lon, a.lat]));
        T.tryHandleMapClick(map, { pixel: [fpx2[0], fpx2[1] - 12] }); await tick(700); out.favZoomNear = v.getZoom();
        out.openActive = btn.classList.contains('active'); out.picked = T.pointAt(a.lat, a.lon) && [a.id, b.id].includes(T.pointAt(a.lat, a.lon).id);
        T.toggleFav(a.id); await tick(200);
        out.cleared = lay(127).getSource().getFeatures().length; out.stored2 = localStorage.getItem('seagnal_tide_fav_v1');
        return out;
      });
      assert.equal(r.before, false); assert.equal(r.after, true, JSON.stringify(r)); assert.equal(r.modal, false, '이름을 묻지 않는다');
      assert.deepEqual(r.fav, [true, true]); assert.deepEqual(r.stored.sort(), r.ids.slice().sort());
      assert.deepEqual(r.favNear, [true, true], '가장 가까이에서는 둘이 각각: ' + JSON.stringify(r));
      assert.equal(r.favN, 1, JSON.stringify(r)); assert.ok(r.favLabels.every(l => l.startsWith('★ ')) && r.favKinds.every(k => k === 'fav'));
      assert.deepEqual(r.favSub, [' 등 2개소']); assert.deepEqual(r.favGrpIds, [r.ids.slice().sort((x, y) => x - y)], '묶음 안에 그 둘');
      assert.equal(r.inGroups, false); assert.equal(r.total, index.length);
      assert.equal(r.farVisible, 1, '전국 화면에서도 보인다(붙은 둘은 한 묶음)'); assert.equal(r.farBub, 0);
      assert.ok(r.grpHit && r.grpZoom > 7.9 && !r.grpSheet, '묶인 즐겨찾기를 누르면 확대만: ' + r.grpZoom + ' ' + r.grpSheet);
      assert.deepEqual(r.farOne, [true], '하나만 남으면 다시 하나짜리 말풍선');
      assert.ok(Math.abs(r.favZoom - 12) < 0.01 && r.favSheet, '멀리서 즐겨찾기를 누르면 12 로 확대 + 시트: ' + r.favZoom + ' ' + r.favSheet); assert.equal(r.favZoomNear, 15, '가까이서는 축척 그대로');
      assert.equal(r.chips1, r.chips0, '하단 즐겨찾기 줄은 그대로');
      assert.ok(r.favHit && r.openActive && r.picked, JSON.stringify(r));
      assert.equal(r.cleared, 0); assert.equal(r.stored2, '[]');
    });

    await check('⑥-5 묶음이 갈라질 때 말풍선이 묶음 자리에서 나와 제자리로 움직인다(뚝 끊겨 바뀌지 않는다) · 끝나면 정확히 제자리', async () => {
      const r = await page.evaluate(async () => {
        const T = window.TidePoints, map = window.getOceanMap(), v = map.getView();
        const lay = () => map.getLayers().getArray().find(l => l.getZIndex() === 126).getSource().getFeatures(), wait = ms => new Promise(r => setTimeout(r, ms));
        v.setCenter(ol.proj.fromLonLat([126.3, 34.78])); v.setZoom(11); map.renderSync(); await wait(700);
        const grp = lay().filter(f => (f.get('tideGroup') || []).length >= 3).sort((a, b) => b.get('tideGroup').length - a.get('tideGroup').length)[0];
        if (!grp) return { none: true };
        const g0 = grp.getGeometry().getCoordinates(), ids = grp.get('tideGroup').map(q => q.id);
        v.setCenter(g0); v.setZoom(13.5); map.renderSync();
        // 다시 묶인 직후부터 여러 번 잰다 — 묶음에서 떨어져 나온 지점 말풍선 하나를 따라간다
        let seen = null, path = [];
        for (let i = 0; i < 40; i++) {
          await wait(20); map.renderSync();
          const f = lay().find(x => { const q = x.get('tidePoint'); return q && ids.includes(q.id) && Math.hypot(q.mx - g0[0], q.my - g0[1]) > 30 * v.getResolution(); });
          if (!f) continue;
          const q = f.get('tidePoint'), c = f.getGeometry().getCoordinates();
          seen = q; path.push(Math.hypot(c[0] - q.mx, c[1] - q.my) / v.getResolution());
        }
        return { n: ids.length, path, name: seen && seen.name };
      });
      assert.ok(!r.none, '세 곳 넘게 묶인 말풍선이 없다 — 사례 자리를 바꿀 것');
      assert.ok(r.path.length >= 5, '갈라져 나온 지점 말풍선을 못 찾았다: ' + JSON.stringify(r));
      const mid = r.path.filter(d => d > 3), last = r.path[r.path.length - 1];
      assert.ok(mid.length >= 2, '제자리 밖에서 움직이는 모습이 안 잡혔다(뚝 끊겨 바뀜): ' + r.path.map(d => d.toFixed(0)).join(','));
      assert.ok(r.path[0] > last && last < 0.5, '끝나면 정확히 제자리: ' + r.path.map(d => d.toFixed(0)).join(','));
    });

    await check('⑥-3 「SEA:GNAL 산출」 뱃지 — 누르면 산출 방법(기준 항구·조시차·조고비·계산식)이 뜬다 · 해양조사원 뱃지는 누르는 것이 아니다', async () => {
      const r = await page.evaluate(async () => {
        const T = window.TidePoints, all = await T.loadIndex();
        const by = n => all.find(p => p.name === n), det = await (await fetch('tide_data/points_2027/verify_detail.json')).json();
        const b = by('비양도'), d = det.find(x => x.id === b.id), e = all.find(p => p.method === '표준항3곳'), k = all.find(p => p.method === '표준항');
        const h = T.srcInfoHtml(b, d), he = T.srcInfoHtml(e, null);
        const box = document.createElement('div'); box.innerHTML = T.srcBadgeHtml({ pointId: b.id }) + T.srcBadgeHtml({ pointId: k.id }); document.body.appendChild(box);
        const own = box.querySelector('.tp-badge.own'), khoa = box.querySelector('.tp-badge.khoa');
        own.click(); await new Promise(r => setTimeout(r, 900));
        const m = document.getElementById('seagnal-custom-modal'), txt = m ? m.textContent : '';
        const close = m && m.querySelector('button'); if (close) close.click(); box.remove();
        return { h, he, d, ownTag: own.tagName, khoaTag: khoa.tagName, modal: /이 조석은 어떻게 만들었나요/.test(txt) && /화순항/.test(txt) && /0\.942배/.test(txt) };
      });
      assert.ok(r.d.a === 0.9419 && r.d.b === 0.33, '비양도 대조 기록이 바뀌었다 — 사례를 다시 볼 것: ' + JSON.stringify(r.d));
      for (const t of ['화순항', '+67분', '0.942배', '+0.3 cm', '시각 = 화순항 시각 <b>+ 67분</b>', '높이 = 화순항 높이 <b>× 0.942</b> <b>+ 0.3 cm</b>', '시각 1분 · 높이 1cm']) assert.ok(r.h.includes(t), '설명에 「' + t + '」 이 없다');
      assert.ok(r.h.indexOf('알아 둘 점') < r.h.indexOf('이 지점의 계산값') && r.h.indexOf('얼마나 맞나요') < r.h.indexOf('알아 둘 점'), '값 표·계산식은 맨 아래(사용자 「가장 아래에」)');
      assert.ok(!/예\)/.test(r.h), '예시 줄은 뺀다(사용자 「이 부분은 빼도 좋겠는데 ?」)');
      assert.ok(/3곳/.test(r.he) && !/조시차|조고비|얼마나 맞나요/.test(r.he), '동해 북부는 조시차·조고비 칸이 없다');
      assert.equal(r.ownTag, 'BUTTON'); assert.equal(r.khoaTag, 'SPAN'); assert.ok(r.modal, '뱃지를 눌러도 설명 창이 안 뜬다');
    });

    await check('⑥-4 즐겨찾기만 보기 — 전체 메뉴 「조석」 아래 줄 · 켜면 ★ 만 남는다 · 0곳이면 안 켜진다 · 마지막을 지우면 전체 보기로', async () => {
      const r = await page.evaluate(async () => {
        const T = window.TidePoints, all = await T.loadIndex(), map = window.getOceanMap(), v = map.getView();
        const lay = z => map.getLayers().getArray().find(l => l.getZIndex() === z), tick = ms => new Promise(r => setTimeout(r, ms || 300));
        const row = () => document.querySelector('#om-sidebar [data-om="tidefav"]'), vis = () => [125, 126, 127].map(z => lay(z).getVisible());
        const b = all.find(p => p.name === '비양도'), o = {};
        localStorage.removeItem('seagnal_tide_favonly_v1'); if (T.isFav(b.id)) T.toggleFav(b.id);
        v.setZoom(8); map.renderSync(); await tick();
        o.n0 = T.favCount(); o.refuse = T.setFavOnly(true); o.vis0 = vis(); o.rowThere = !!row();
        // 0곳일 때 메뉴 줄을 누르면 안내만 뜨고 켜지지 않는다
        row().click(); await tick(600);
        const m = document.getElementById('seagnal-custom-modal'); o.hint = !!m && /즐겨찾기한 지점이 없어요/.test(m.textContent); const c = m && m.querySelector('button'); if (c) c.click();
        o.stillOff = !T.isFavOnly();
        T.toggleFav(b.id); row().click(); await tick();
        o.on = T.isFavOnly(); o.vis1 = vis(); o.aria1 = row().getAttribute('aria-checked'); o.stored = localStorage.getItem('seagnal_tide_favonly_v1');
        o.favFeat = lay(127).getSource().getFeatures().length;
        T.toggleFav(b.id); await tick();   // 마지막 즐겨찾기를 지운다
        o.off = !T.isFavOnly(); o.vis2 = vis(); o.aria2 = row().getAttribute('aria-checked');
        return o;
      });
      assert.equal(r.n0, 0); assert.equal(r.refuse, false, '0곳인데 켜졌다'); assert.deepEqual(r.vis0, [true, true, true]); assert.ok(r.rowThere, '조석이 켜져 있는데 줄이 없다');
      assert.ok(r.hint && r.stillOff, '0곳일 때 안내만: ' + JSON.stringify(r));
      assert.ok(r.on && r.aria1 === 'true' && r.stored === '1' && r.favFeat === 1, JSON.stringify(r)); assert.deepEqual(r.vis1, [false, false, true], '켜면 구역·지점은 숨고 ★ 만');
      assert.ok(r.off && r.aria2 === 'false', '마지막을 지우면 꺼진다: ' + JSON.stringify(r)); assert.deepEqual(r.vis2, [true, true, true]);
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

    await check('⑧ 켠 채로 다시 열면(해양종합정보 탭을 한참 뒤에 열어도) 지도에 조석이 나온다', async () => {
      // 새 브라우저 칸 = 앱 재실행. 저장값만 「켜짐」으로 두고, 지도가 없는 날씨 탭에서 시작한다.
      // 「한참」은 setTimeout 을 빨리 돌려(최대 5ms) 흉내 낸다 — 종전에는 지도를 60번(=30초) 기다리고 포기해 레이어가 영영 안 생겼다.
      const c2 = await browser.newContext({ viewport: { width: 390, height: 844 } }), p2 = await c2.newPage();
      try {
        await c2.addInitScript(() => {
          try { localStorage.setItem('seagnal_tide_points_visible', 'true'); } catch (e) { /* 저장 불가면 아래 단정이 알려 준다 */ }
          const st = window.setTimeout; window.setTimeout = (f, d, ...a) => st(f, Math.min(d || 0, 5), ...a);
        });
        await p2.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
        await p2.goto(base + '/');
        await p2.waitForFunction(() => window.OceanMenu && window.TidePoints);
        await p2.waitForTimeout(1500);   // 포기하기에 충분한 횟수가 지난다(60회 × 5ms)
        assert.equal(await p2.evaluate(() => window.TidePoints.isOn()), true);
        await p2.evaluate(() => document.querySelector('.tab-btn[data-target="ocean-map-section"]').click());
        await p2.waitForFunction(() => window.getOceanMap && window.getOceanMap(), null, { timeout: 20000 });
        await p2.waitForFunction(() => window.getOceanMap().getLayers().getArray().some(l => l.getZIndex() === 125 && l.getVisible() && l.getSource().getFeatures().length > 0), null, { timeout: 15000 });
        await p2.evaluate(() => window.OceanMenu.open && window.OceanMenu.open());
        assert.equal(await p2.evaluate(() => document.querySelector('#om-sidebar [data-om="sw"][data-id="tide"]').getAttribute('aria-checked')), 'true');
      } finally { await c2.close(); }
    });

    await check('화면 오류 없음', async () => { assert.deepEqual(errors, []); });
  } catch (e) { console.error('❌ 준비 실패 —', e && e.message); fail++; }
  finally { if (browser) await browser.close(); if (server) server.close(); }
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
