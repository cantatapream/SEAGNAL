/**
 * ============================================================================
 * 파일명: local_server/scripts/test_map_font.js
 * 역할  : 설정 「글자 크기」(작게·보통·크게)가 해양종합정보 **지도 위 글자**에도 먹는지 실제 브라우저로 확인한다.
 *         (초보자용: 지도 글자는 크기가 숫자로 박혀 있어 설정을 따라오지 않았다. 이제 「작게」= 종전 크기, 「보통」·「크게」는 화면 글자와 같은 비율로
 *          커지고, 말풍선 높이·묶는 간격도 같이 커지며, 설정을 바꾸면 지도를 움직이지 않아도 바로 다시 그려지는지 본다.)
 * [사용자 확정 2026-12-11] 「커지지 않는 요소를 모두 파악하고, 그 설정에 따라 커지도록 … 클러스터가 텍스트 크기에 맞추어 적절하게 적용되어야」 ·
 *   기준 「2안이 좋겠어.」(지금 크기 = 작게) · 범위 「해양종합정보 먼저」 · 즐겨찾기 말풍선 「묶어」 · 「여백을 반으로 줄이면」
 * [연계] → client/js/shared/ui/map_font.js(MapFont) · core/app_init.js(FontSizeManager.apply) ·
 *          ocean-map/layers/tide_points_layer.js · cctv/ocean_cctv.js · observation/ocean_buoy.js · warnings/ocean_warn_zone.js ·
 *          ocean_warn_active3.js · map/ocean_overlay_labels.js · index2.html(.warn-active-* · .tphn-bubble) · layers/tide_points_layer.css
 *        ← scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사 — 자기 서버(정적 파일)를 띄우고 외부 호출은 막는다.
 * [실행] NODE_PATH=/opt/node-tools/node_modules node local_server/scripts/test_map_font.js
 * ============================================================================
 */
'use strict';
const path = require('path'), assert = require('assert'), express = require('express');
const root = path.join(__dirname, '..', '..');
let chromium;
try { ({ chromium } = require('playwright-core')); } catch (e) { try { ({ chromium } = require('playwright')); } catch (e2) { chromium = null; } }
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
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
    // 폭 440 — 기준 글자 16 이라 배율이 딱 떨어진다(작게 1 · 보통 1.125 · 크게 1.25)
    const ctx = await browser.newContext({ viewport: { width: 440, height: 860 }, serviceWorkers: 'block' }), page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    await page.goto(base + '/');
    await page.waitForFunction(() => typeof window.switchMainTab === 'function' && window.OceanMenu && window.FontSizeManager && window.MapFont);
    await page.evaluate(() => { const s = document.getElementById('splash-screen'); if (s) s.remove(); window.__fsEv = 0; window.addEventListener('fontsizechange', () => window.__fsEv++); });
    await page.evaluate(() => document.querySelector('.tab-btn[data-target="ocean-map-section"]').click());
    await page.waitForFunction(() => window.getOceanMap && window.getOceanMap(), null, { timeout: 20000 });
    await page.waitForTimeout(1500);
    /** 설정을 바꾼다(지도는 건드리지 않는다). @param {'small'|'medium'|'large'} size */
    const setSize = async (size) => { await page.evaluate((s) => window.FontSizeManager.set(s), size); await page.waitForTimeout(450); await page.evaluate(() => window.getOceanMap().renderSync()); };
    const sw = (id, on) => page.evaluate(([id, on]) => { const e = document.querySelector('#om-sidebar [data-om="sw"][data-id="' + id + '"]'); if ((e.getAttribute('aria-checked') === 'true') !== on) e.click(); }, [id, on]);
    const view = async (c, z) => { await page.evaluate(([c, z]) => { const v = window.getOceanMap().getView(); v.setCenter(ol.proj.fromLonLat(c)); v.setZoom(z); }, [c, z]); await page.waitForTimeout(700); };

    await check('① 배율 — 작게 1 · 보통 1.125 · 크게 1.25(폭 440) · CSS 변수 · 바뀔 때만 신호 · 글꼴 문자열·길이 환산', async () => {
      const r = await page.evaluate(() => {
        const F = window.FontSizeManager, M = window.MapFont, css = () => document.documentElement.style.getPropertyValue('--map-font-scale'), o = {};
        F.set('small'); o.s = [M.scale(), css(), M.font('bold 12px "P"'), M.px(24)]; const e0 = window.__fsEv;
        F.set('small'); o.same = window.__fsEv - e0;
        F.set('medium'); o.m = [M.scale(), css()]; o.ev1 = window.__fsEv - e0;
        F.set('large'); o.l = [M.scale(), css(), M.font('bold 12px "P"'), M.font('700 11.5px x'), M.px(24)]; o.ev2 = window.__fsEv - e0;
        F.apply('small'); o.back = M.scale();   // 설정 취소(되돌리기)도 같은 길
        M.set(NaN); o.bad = M.scale(); F.apply('small');
        return o;
      });
      assert.deepEqual(r.s, [1, '1', 'bold 12px "P"', 24]); assert.equal(r.same, 0, '같은 값이면 신호 없음');
      assert.deepEqual(r.m, [1.125, '1.125']); assert.equal(r.ev1, 1);
      assert.deepEqual(r.l, [1.25, '1.25', 'bold 15px "P"', '700 14.4px x', 30]); assert.equal(r.ev2, 2);
      assert.equal(r.back, 1); assert.equal(r.bad, 1, '이상한 값은 1');
    });

    // 지도 벡터 층의 글자(ol.style.Text) 크기를 모은다 — 층·피처 순서가 같으므로 설정만 바꿔 같은 자리끼리 견준다
    const textPx = () => page.evaluate(() => {
      const m = window.getOceanMap(), res = m.getView().getResolution(), out = [];
      m.getLayers().getArray().forEach((l, li) => {
        if (!l.getVisible() || !l.getSource || !l.getSource() || !l.getSource().getFeatures || !l.getStyleFunction || !l.getStyleFunction()) return;
        const z = m.getView().getZoom(); if ((l.getMinZoom && z <= l.getMinZoom()) || (l.getMaxZoom && z > l.getMaxZoom())) return;
        l.getSource().getFeatures().slice(0, 40).forEach((f, fi) => {
          let st = f.getStyle() || l.getStyleFunction()(f, res); if (typeof st === 'function') st = st(f, res);
          [].concat(st || []).forEach((s, si) => { const t = s && s.getText && s.getText(); if (t && t.getText() && t.getFont()) { const px = /([\d.]+)px/.exec(t.getFont()); if (px) out.push([li + ':' + fi + ':' + si, +px[1], t.getOffsetY() || 0]); } });
        });
      });
      return out;
    });
    await check('② 지도에 그리는 글자 전부(특보구역 이름·연안바다/평수구역·부이·관측소·해구 번호·위치 즐겨찾기 ★) — 보통 1.125배 · 크게 1.25배, 설정만 바꿔도 바로', async () => {
      await page.evaluate(() => window.oceanFav.locationAdd({ id: 'loc-mf', name: '시험지점', lat: 34.6, lon: 128.4 }));
      for (const id of ['zone', 'buoy', 'grid']) await sw(id, true);
      await view([128.45, 34.85], 9.2);
      await setSize('small'); const a = await textPx();
      await setSize('medium'); const b = await textPx();
      await setSize('large'); const c = await textPx();
      assert.ok(a.length >= 20, '글자가 너무 적다(층이 안 켜짐): ' + a.length);
      assert.equal(b.length, a.length); assert.equal(c.length, a.length);
      const r1 = (x) => Math.round(x * 10) / 10, bad = [];
      a.forEach((x, i) => { if (b[i][0] !== x[0] || c[i][0] !== x[0] || b[i][1] !== r1(x[1] * 1.125) || c[i][1] !== r1(x[1] * 1.25)) bad.push([x, b[i], c[i]]); });
      assert.deepEqual(bad.slice(0, 5), [], '배율이 안 맞는 글자 ' + bad.length + '개');
      assert.ok(new Set(a.map(x => x[1])).size >= 3, '여러 크기의 글자가 섞여 있어야 한다: ' + [...new Set(a.map(x => x[1]))]);
      // 위로 띄운 글자(부이·관측소 이름, ★ 이름)는 커진 만큼 더 위로 — 아이콘을 덮지 않게
      const up = a.map((x, i) => [x[2], c[i][2]]).filter(p => p[0] < -10);
      assert.ok(up.length > 0 && up.every(p => p[1] < p[0]), '위로 띄운 글자가 더 올라가야 한다: ' + JSON.stringify(up.slice(0, 5)));
      await page.evaluate(() => window.oceanFav.locationRemoveById('loc-mf'));
      for (const id of ['zone', 'buoy', 'grid']) await sw(id, false);
    });

    // 말풍선(그림) 상자 — 화면 안의 것만
    const boxes = (zs) => page.evaluate((zs) => {
      const m = window.getOceanMap(), sz = m.getSize(), res = m.getView().getResolution(), out = [];
      m.getLayers().getArray().forEach(l => {
        if (zs.indexOf(l.getZIndex()) < 0 || !l.getVisible() || !l.getSource || !l.getSource().getFeatures) return;
        l.getSource().getFeatures().forEach(f => {
          const p = m.getPixelFromCoordinate(f.getGeometry().getCoordinates()); if (!p || p[0] < 0 || p[1] < 0 || p[0] > sz[0] || p[1] > sz[1]) return;
          const st = [].concat(l.getStyleFunction()(f, res)), ic = st[st.length - 1].getImage(), img = ic.getImage(1), sc = ic.getScale(), an = ic.getAnchor();
          out.push({ n: (f.get('tideGroup') || f.get('cctvGroup') || [0]).length, name: f.get('bMain') || f.get('name'), box: [p[0] - an[0] * sc, p[1] - an[1] * sc, img.width * sc, img.height * sc] });
        });
      });
      return out;
    }, zs);
    const overlaps = (bs) => { let n = 0; for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { const p = bs[i].box, q = bs[j].box; if (p[0] < q[0] + q[2] - 2 && q[0] < p[0] + p[2] - 2 && p[1] < q[1] + q[3] - 2 && q[1] < p[1] + p[3] - 2) n++; } return n; };

    await check('③ 조석 말풍선 — 높이가 글자와 같이 커지고(24→27→30), 묶는 간격도 커져 말풍선 수는 줄고, 겹치는 쌍은 종전(글자 고정 때 37쌍)보다 늘지 않는다 · 설정만 바꿔도 바로', async () => {
      await sw('tide', true); await page.waitForTimeout(1200);
      await view([128.45, 34.85], 10.6);
      const o = {};
      for (const s of ['small', 'medium', 'large']) { await setSize(s); const b = await boxes([126]); o[s] = { n: b.length, h: Math.round(Math.max(...b.map(x => x.box[3]))) }; }
      // 말풍선 그림 높이 = 몸통 + 꼬리 7 + 테두리 여백 2
      assert.deepEqual([o.small.h, o.medium.h, o.large.h], [33, 36, 39], JSON.stringify(o));
      assert.ok(o.small.n > 10 && o.medium.n <= o.small.n && o.large.n < o.small.n, '글자가 커지면 더 묶인다: ' + JSON.stringify(o));
      // 겹침 — 지도 화면 30장(확대 10~13.5 × 연안 6곳)에서 화면 안 말풍선 몸통끼리 겹치는 쌍. 종전(묶음 92·여백 9·글자 고정)은 37쌍이었다(2026-12-11 실측)
      const tot = {};
      for (const s of ['small', 'medium', 'large']) {
        await setSize(s); tot[s] = 0;
        for (const z of [10, 10.6, 11.5, 12.5, 13.5]) for (const c of [[128.45, 34.85], [126.4, 34.6], [126.5, 37.3], [129.3, 35.6], [127.7, 34.7], [126.5, 33.4]]) {
          await page.evaluate(([c, z]) => { const v = window.getOceanMap().getView(); v.setCenter(ol.proj.fromLonLat(c)); v.setZoom(z); }, [c, z]); await page.waitForTimeout(450);
          await page.evaluate(() => window.getOceanMap().renderSync());
          tot[s] += overlaps((await boxes([126])).map(x => ({ box: [x.box[0], x.box[1], x.box[2], x.box[3] - 7] })));   // 꼬리 7 은 뺀다
        }
      }
      assert.ok(tot.small <= 37 && tot.medium <= 37 && tot.large <= 37, '겹치는 쌍이 종전(37)보다 늘면 안 된다: ' + JSON.stringify(tot));
      // 구역 말풍선(멀리)도 바로 바뀐다
      await view([127.5, 35.5], 7); await setSize('small'); const r0 = await boxes([125]); await setSize('large'); const r1 = await boxes([125]);
      assert.ok(r0.length > 3 && r1.length === r0.length && r1.every((x, i) => x.box[3] > r0[i].box[3] && x.box[2] > r0[i].box[2]), '구역 말풍선도 커진다');
      await sw('tide', false);
    });

    await check('④ CCTV 말풍선 — 높이가 글자와 같이 커지고, 「크게」에서도 묶음끼리 겹치지 않는다(확대 7~12, 연안 4곳)', async () => {
      await sw('cctv', true); await page.waitForTimeout(900);
      await view([126.5, 36.5], 8); await setSize('small'); const hs = Math.round(Math.max(...(await boxes([100])).map(x => x.box[3])));
      await setSize('large'); const hl = Math.round(Math.max(...(await boxes([100])).map(x => x.box[3])));
      assert.deepEqual([hs, hl], [34, 40], '몸통 24→30 + 꼬리 6 + 그림자 여백 4');
      const bad = [];
      for (const z of [7, 8, 9, 10, 11, 12]) for (const c of [[126.5, 36.5], [129.3, 35.5], [126.6, 34.8], [128.9, 37.9]]) {
        await page.evaluate(([c, z]) => { const v = window.getOceanMap().getView(); v.setCenter(ol.proj.fromLonLat(c)); v.setZoom(z); }, [c, z]); await page.waitForTimeout(200);
        const b = (await boxes([100])).filter(x => x.n >= 2); if (overlaps(b)) bad.push(z + '@' + c);
      }
      assert.deepEqual(bad, []);
      await sw('cctv', false);
    });

    await check('⑤ 선 위 숫자(풍속·파고 등치선, 유향·유속) — 글자 크기에 배율이 곱해진다', async () => {
      const r = await page.evaluate(() => {
        const L = window.OceanOverlayLabels, fonts = [], ctx = { save() {}, restore() {}, set font(v) { fonts.push(v); } };
        const o = { layer: 'wind', useKts: false, w: 400, h: 700, isSea: () => true, avoid: [], pxPerDeg: 100, lonRange: [0, 0], latRange: [0, 0], toPixel: () => null, sample: () => null, screenAngle: () => 0 };
        window.FontSizeManager.set('small'); L.drawContourLabels(ctx, [], o); L.drawCurrentLabels(ctx, o);
        window.FontSizeManager.set('large'); L.drawContourLabels(ctx, [], o); L.drawCurrentLabels(ctx, o);
        return fonts.map(f => /([\d.]+)px/.exec(f)[1]);
      });
      assert.deepEqual(r, ['11.5', '12.5', '14.375', '15.625']);
    });

    await check('⑥ 지도 위 팝업(특보 팝업·태풍 말풍선·조석 시트 버튼) — CSS 변수로 같이 커진다', async () => {
      const px = (size) => page.evaluate((size) => {
        window.FontSizeManager.set(size);
        return ['warn-active-box-title', 'warn-active-val', 'tphn-bubble', 'tp-30d-btn'].map(c => { const d = document.createElement('div'); d.className = c; document.body.appendChild(d); const v = parseFloat(getComputedStyle(d).fontSize); d.remove(); return Math.round(v * 100) / 100; });
      }, size);
      const s = await px('small'), m = await px('medium'), l = await px('large');
      assert.deepEqual(s, [13, 11.5, 11, 14], '작게 = 종전 크기');
      assert.deepEqual(m, [14.63, 12.94, 12.38, 15.75]);
      assert.deepEqual(l.slice(0, 2).concat(l[3]), [16.25, 14.38, 17.5]); assert.equal(l[2], 15, '태풍 말풍선 「크게」는 종전 15 그대로');
    });

    await check('⑦ 페이지 오류 없음', async () => { assert.deepEqual(errors, []); });
  } catch (e) { console.error('❌ 준비 실패 —', e && e.message); fail++; }
  finally { if (browser) await browser.close(); if (server) server.close(); }
  console.log(pass + ' PASS / ' + fail + ' FAIL');
  process.exit(fail ? 1 : 0);
})();
