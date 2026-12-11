/**
 * ============================================================================
 * 파일명: local_server/scripts/test_cctv_favcluster.js
 * 역할  : CCTV 「묶음 말풍선 + ★ 상시 표시 + 즐겨찾기만 보기」를 실제 브라우저로 확인한다.
 *         (초보자용: CCTV 를 켜면 가까운 CCTV 는 「○○ 외 N」 남색 말풍선으로 묶이고(서로 안 겹침), ★ 한 CCTV 는 묶이지 않고 늘 보이며,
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
    // 연안침식 사진 — 강문(51)은 25분 전, 경포(52)는 3분 전 사진이라고 알려 준다(사진 시각 표시 시험)
    const JPG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
    app.get('/x.jpg', (req, res) => res.type('image/jpeg').send(JPG));   // 해무 사진(잘 나오는 것). /bad.jpg 는 없음(404)
    app.get('/api/ocean/coastal-cctv-image/:b/:c', (req, res) => { if (req.params.b === '53') return res.status(500).end(); const ago = req.params.b === '51' ? 25 : 3; res.set('Content-Type', 'image/jpeg'); res.set('X-Photo-Time', new Date(Date.now() - ago * 60000).toISOString()); res.send(JPG); });
    // 해양조사원 해무 사진 — 23·3·13분 전 세 장(한국 시각 「YYYY-MM-DD HH:MM」). 앱은 가장 최근(3분 전) 한 장만 보여야 한다
    const kst = (ago) => new Date(Date.now() + 9 * 3600000 - ago * 60000).toISOString();
    app.get('/api/seafog-cctv', (req, res) => res.json({ ok: true, stations: { [req.query.obs]: [23, 3, 13].map(ago => ({ imgDt: kst(ago).slice(0, 16).replace('T', ' '), uri: req.query.obs === '인천항' ? '/bad.jpg' : '/x.jpg' })) } }));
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
      window.getOceanMap().getLayers().forEach(l => { if (l.getSource && l.getSource() && l.getSource().getFeatures && l.getVisible()) l.getSource().getFeatures().forEach(f => { if (f.get('cctvGroup') || (f.get('cctvId') != null && f.get('providerKey'))) out.push({ g: f.get('cctvGroup') ? f.get('cctvGroup').length : 0, gFav: !!f.get('gFav'), gHasFav: (f.get('cctvGroup') || []).some(x => x.get('isFav')), fav: !!f.get('isFav'), id: f.get('cctvId'), pk: f.get('providerKey') }); }); });
      return out;
    });
    const setView = (zoom) => page.evaluate((z) => { const m = window.getOceanMap(), v = m.getView(); v.setCenter(ol.proj.fromLonLat([126.5, 36.5])); v.setZoom(z); }, zoom);
    await page.evaluate(() => document.querySelector('#om-sidebar [data-om="sw"][data-id="cctv"]').click());
    await page.waitForTimeout(800);
    await setView(7); await page.waitForTimeout(800);

    await check('① 멀리서 보면 가까운 CCTV 는 「○○ 외 N」 묶음으로 보인다', async () => {
      const s = await shown(); assert.ok(s.some(x => x.g >= 2), '묶음이 없다 ' + s.length);
    });
    let target;
    // [2026-12-11 사용자 「묶어」] ★ 는 일반 묶음에는 들지 않고 언제나 보이되, ★ 끼리 말풍선이 겹칠 만큼 가까우면 ★ 묶음(노란 글자)으로 묶인다
    await check('② ★ 한 CCTV 는 3곳을 넘어도 되고, 멀리서도 일반 묶음에 들지 않고 보인다 — 가까운 ★ 끼리는 ★ 묶음, 최대 확대에서는 하나씩', async () => {
      const ids = await page.evaluate(() => { const P = window.CCTV_PROVIDERS, out = []; Object.keys(P).forEach(k => P[k].items.slice(0, 2).forEach(it => out.length < 5 && out.push({ k, it }))); return out.map(o => ({ cctvId: o.it.cctvId, name: o.it.name, providerKey: o.k })); });
      for (const o of ids) {
        const ok = await page.evaluate((o) => window.oceanFav.cctvAdd({ id: o.cctvId, cctvId: o.cctvId, name: o.name, providerKey: o.providerKey }).ok, o);
        assert.ok(ok, '추가 실패 ' + o.cctvId);
      }
      target = ids; await page.waitForTimeout(500);
      const s = await shown(), favN = s.reduce((n, x) => n + (x.gFav ? x.g : (x.fav && !x.g ? 1 : 0)), 0);
      assert.equal(favN, ids.length, '★ ' + ids.length + '곳이 다 보여야 한다(하나짜리 + ★ 묶음 안): ' + JSON.stringify(s.filter(x => x.fav || x.gFav)));
      assert.ok(s.some(x => x.gFav && x.g >= 2), '같은 기관의 가까운 ★ 둘은 ★ 묶음이어야 한다(확대 7)');
      assert.ok(!s.some(x => x.g && !x.gFav && x.gHasFav), '일반 묶음 안에 ★ 가 들어 있다');
      await setView(15); await page.waitForTimeout(600);
      const near = await shown();
      assert.ok(!near.some(x => x.gFav) && near.filter(x => x.fav && !x.g).length === ids.length, '최대 확대에서는 ★ 가 하나씩: ' + JSON.stringify(near.filter(x => x.fav || x.gFav)));
      await setView(7); await page.waitForTimeout(600);
    });
    await check('③ 「즐겨찾기만 보기」를 켜면 ★ 만 남고 묶음은 없다', async () => {
      const r = await page.evaluate(() => window.CctvFavOnly.setFavOnly(true)); assert.equal(r, true);
      await page.waitForTimeout(300); const s = await shown();
      assert.equal(s.reduce((n, x) => n + (x.g || 1), 0), target.length); assert.ok(s.every(x => x.g ? x.gFav : x.fav), JSON.stringify(s));
      await page.evaluate(() => window.CctvFavOnly.setFavOnly(false)); await page.waitForTimeout(300);
    });
    await check('④ 마지막 ★ 을 지우면 「즐겨찾기만 보기」는 저절로 꺼지고 전체가 다시 보인다', async () => {
      await page.evaluate(() => window.CctvFavOnly.setFavOnly(true));
      for (const o of target) await page.evaluate((o) => window.oceanFav.cctvRemove(o.cctvId), o);
      await page.waitForTimeout(400);
      assert.equal(await page.evaluate(() => window.CctvFavOnly.isFavOnly()), false);
      assert.ok((await shown()).length > 0, '지도가 비었다');
    });
    // [2026-12-10 A안] 묶음 말풍선 = 남색 알약 그림(「교암 외 11」) · 화면에서 서로 덮이지 않는다
    const groupBoxes = () => page.evaluate(() => {
      const m = window.getOceanMap(), sz = m.getSize(), out = [];
      m.getLayers().forEach(l => { if (!l.getVisible() || !l.getSource || !l.getSource() || !l.getSource().getFeatures) return; l.getSource().getFeatures().forEach(f => {
        if (!f.get('cctvGroup')) return;
        const p = m.getPixelFromCoordinate(f.getGeometry().getCoordinates()); if (p[0] < 0 || p[1] < 0 || p[0] > sz[0] || p[1] > sz[1]) return;
        const st = l.getStyleFunction()(f, m.getView().getResolution()), ic = st[st.length - 1].getImage(), img = ic.getImage(1), sc = ic.getScale(), an = ic.getAnchor();
        out.push({ name: f.get('name'), main: f.get('gMain'), sub: f.get('gSub'), n: f.get('cctvGroup').length, canvas: img instanceof HTMLCanvasElement, box: [p[0] - an[0] * sc, p[1] - an[1] * sc, img.width * sc, img.height * sc] });
      }); });
      return out;
    });
    await check('⑥ 묶음 말풍선은 그림(캔버스)이고 글은 「대표 외 N」 — N 은 묶음 대수 − 1', async () => {
      await setView(8); await page.waitForTimeout(600);
      const g = await groupBoxes(); assert.ok(g.length > 0, '묶음 없음');
      g.forEach(x => { assert.ok(x.canvas, '그림 아님 ' + x.name); assert.equal(x.sub, ' 외 ' + (x.n - 1)); assert.equal(x.name, x.main + x.sub); assert.ok(!/개소/.test(x.name), x.name); });
    });
    await check('⑦ 묶음 말풍선끼리 화면에서 겹치지 않는다(확대 7~12, 연안 4곳)', async () => {
      const bad = [];
      for (const z of [7, 8, 9, 10, 11, 12]) for (const c of [[126.5, 36.5], [129.3, 35.5], [126.6, 34.8], [128.9, 37.9]]) {
        await page.evaluate(([c, z]) => { const v = window.getOceanMap().getView(); v.setCenter(ol.proj.fromLonLat(c)); v.setZoom(z); }, [c, z]); await page.waitForTimeout(200);
        const b = (await groupBoxes()).map(x => x.box);
        for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) { const p = b[i], q = b[j]; if (p[0] < q[0] + q[2] - 2 && q[0] < p[0] + p[2] - 2 && p[1] < q[1] + q[3] - 2 && q[1] < p[1] + p[3] - 2) bad.push(z + '@' + c); }
      }
      assert.deepEqual(bad, []);
    });
    await check('⑤ 지도 최대 확대(15)에서는 묶지 않고 하나씩 보인다', async () => {
      await setView(15); await page.waitForTimeout(600);
      assert.ok((await shown()).every(x => !x.g));
    });
    await check('⑧ CCTV 를 켠 채로도 위치 즐겨찾기 칩은 아래 줄에 보인다(2026-12-11 사용자 「조석, cctv와는 별개로 별도 칩이 하단에」) — CCTV 칩은 없다 · 끄면 그대로 · 지우면 줄이 사라진다', async () => {
      const bar = () => page.evaluate(() => { const b = document.getElementById('ocean-fav-bar'); return { on: document.body.classList.contains('ocean-cctv-on'), empty: b.classList.contains('empty'), display: getComputedStyle(b).display, chips: [...b.querySelectorAll('.ocean-fav-chip')].map(c => c.dataset.kind + ':' + c.querySelector('.chip-name').textContent) }; });
      const r = await page.evaluate(() => window.oceanFav.locationAdd({ id: 'loc-t1', name: '시험지점', lat: 32.5, lon: 126.0 }));
      assert.ok(r && r.ok, JSON.stringify(r));
      assert.deepEqual(await bar(), { on: true, empty: false, display: 'flex', chips: ['location:시험지점'] }, 'CCTV 켬');
      await page.evaluate(() => document.querySelector('#om-sidebar [data-om="sw"][data-id="cctv"]').click()); await page.waitForTimeout(500);
      assert.deepEqual(await bar(), { on: false, empty: false, display: 'flex', chips: ['location:시험지점'] }, 'CCTV 끔');
      await page.evaluate(() => document.querySelector('#om-sidebar [data-om="sw"][data-id="cctv"]').click()); await page.waitForTimeout(500);
      await page.evaluate(() => window.oceanFav.locationRemoveById('loc-t1'));
      assert.deepEqual(await bar(), { on: true, empty: true, display: 'none', chips: [] }, '지운 뒤');
    });
    await check('⑧ 연안침식 창 — 사진 오른쪽 위 시각: 25분 전이면 주황 점(10분 넘음) · 3분 전이면 초록 점 · 창 아래 모서리는 각짐 (2026-12-10)', async () => {
      const look = async (id, name) => {
        await page.evaluate(([id, name]) => { if (window.closeCctvPopup) window.closeCctvPopup(); window.showCctvPopup({ cctvId: id, name, subtitle: '강원 강릉', providerKey: 'coastal', providerName: '연안침식 모니터링', cnt: '1', cameraCount: 1 }); }, [id, name]);
        await page.waitForFunction(() => { const t = document.getElementById('cctv-coast-time-0'); return t && t.style.display !== 'none'; }, null, { timeout: 8000 });
        return page.evaluate(() => { const t = document.getElementById('cctv-coast-time-0'), c = document.querySelector('.cctv-modal-card');
          return { txt: t.textContent, old: t.classList.contains('old'), r: getComputedStyle(c).borderBottomLeftRadius, img: document.getElementById('cctv-coast-img-0').style.display }; });
      };
      const a = await look(51, '강문');
      assert.ok(/^25분 전 \(\d\d:\d\d\)$/.test(a.txt) && a.old, JSON.stringify(a));
      assert.equal(a.r, '0px', '아래 모서리 각짐'); assert.notEqual(a.img, 'none', '사진이 보인다');
      const b = await look(52, '경포');
      assert.ok(/^3분 전 \(\d\d:\d\d\)$/.test(b.txt) && !b.old, JSON.stringify(b));
      await page.evaluate(() => window.closeCctvPopup && window.closeCctvPopup());
    });
    await check('⑨ 기상청·해양조사원 사진도 같은 시각 배지 — 기상청 25분 전 주황 · 해양조사원 3분 전 초록 (2026-12-11 「다른 그림으로 나오는 부분도 통일성있게」)', async () => {
      await page.route('https://marine.kma.go.kr/**', r => {
        if (/\.jpg/.test(r.request().url())) return r.fulfill({ contentType: 'image/jpeg', body: JPG });
        const t = kst(25).slice(0, 16).replace(/[-T:]/g, '');
        r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { img_file: '/x/SEAVIS_IMG_' + t + '_44007.jpg' } }) });
      });
      const badge = async (id) => { await page.waitForFunction((id) => { const t = document.getElementById(id); return t && t.style.display !== 'none'; }, id, { timeout: 8000 });
        return page.evaluate((id) => { const t = document.getElementById(id); return { txt: t.textContent, old: t.classList.contains('old') }; }, id); };
      await page.evaluate(() => { const it = CCTV_PROVIDERS.kma_sea.items[0]; window.showCctvPopup({ cctvId: it.cctvId, name: it.name, subtitle: '', providerKey: 'kma_sea', providerName: '기상청' }); });
      const k = await badge('cctv-kma-time');
      assert.ok(/^25분 전 \(\d\d:\d\d\)$/.test(k.txt) && k.old, JSON.stringify(k));
      await page.evaluate(() => { window.closeCctvPopup(); const it = CCTV_PROVIDERS.seafog.items.find(x => x.obsName); window.showCctvPopup({ cctvId: it.cctvId, name: it.name, subtitle: '', providerKey: 'seafog', providerName: '해양조사원', obsName: it.obsName }); });
      const f = await badge('cctv-seafog-time');
      assert.ok(/^3분 전 \(\d\d:\d\d\)$/.test(f.txt) && !f.old, JSON.stringify(f));
      assert.equal(await page.evaluate(() => document.querySelectorAll('.cctv-seafog-nav-btn, .cctv-seafog-fs-btn').length), 0, '넘김 버튼 없음(가장 최근 한 장만, 2026-12-11)');
      await page.evaluate(() => window.closeCctvPopup());
    });
    await check('⑩ 사진을 못 불러오면 시각 배지를 숨긴다 — 연안침식·기상청·해양조사원 (2026-12-11 사용자 「사진 못 불러오면 시각 배지 숨겨줘」)', async () => {
      const hidden = (errSel, id) => page.waitForFunction(([e, id]) => { const x = document.querySelector(e), t = document.getElementById(id); return x && getComputedStyle(x).display !== 'none' && /불러올 수 없습니다/.test(x.textContent) && t && t.style.display === 'none'; }, [errSel, id], { timeout: 8000 });
      await page.evaluate(() => window.showCctvPopup({ cctvId: 53, name: '안목', subtitle: '', providerKey: 'coastal', providerName: '연안침식 모니터링', cnt: '1', cameraCount: 1 }));
      await hidden('#cctv-coast-err-0', 'cctv-coast-time-0').catch(e => { throw new Error('연안 ' + e.message); });
      // 같은 사진 주소면 ⑨에서 받은 것이 브라우저에 남아 있으니, 다른 이름(없는 사진)을 알려 준다
      await page.route('https://marine.kma.go.kr/**', r => /\.jpg/.test(r.request().url()) ? r.fulfill({ status: 404, body: '' })
        : r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { img_file: '/x/NONE_IMG_' + kst(5).slice(0, 16).replace(/[-T:]/g, '') + '_1.jpg' } }) }));
      await page.evaluate(() => { window.closeCctvPopup(); const it = CCTV_PROVIDERS.kma_sea.items[0]; window.showCctvPopup({ cctvId: it.cctvId, name: it.name, subtitle: '', providerKey: 'kma_sea', providerName: '기상청' }); });
      await hidden('#cctv-kma-msg', 'cctv-kma-time').catch(e => { throw new Error('기상청 ' + e.message); });
      await page.evaluate(() => { window.closeCctvPopup(); const it = CCTV_PROVIDERS.seafog.items.find(x => x.obsName === '인천항'); window.showCctvPopup({ cctvId: it.cctvId, name: it.name, subtitle: '', providerKey: 'seafog', providerName: '해양조사원', obsName: it.obsName }); });
      await hidden('.cctv-seafog-error', 'cctv-seafog-time').catch(e => { throw new Error('해무 ' + e.message); });
      await page.evaluate(() => window.closeCctvPopup());
    });
    await check('⑪ 사진 CCTV 는 액자 그림 — 기상청은 액자 · KBS 는 카메라 · 해양조사원은 영상이면 카메라, 사진으로 바뀌면 액자 · 섞인 묶음 대표는 영상 (2026-12-11 사용자 「A안」)', async () => {
      // 말풍선 그림에서 아이콘 칸(왼쪽 7~21 화소)만 떼어 비교한다
      const iconOf = (pk, id) => page.evaluate(([pk, id]) => {
        let out = null;
        window.getOceanMap().getLayers().forEach(l => {
          if (out || !l.getSource || !l.getSource() || !l.getSource().getFeatures || !l.getVisible()) return;
          const f = l.getSource().getFeatures().find(x => x.get('providerKey') === pk && (id == null || String(x.get('cctvId')) === String(id)) && !x.get('cctvGroup'));
          if (!f) return;
          const st = [].concat(l.getStyleFunction()(f, 1)), img = st[st.length - 1].getImage().getImage(1);
          const dpr = img.width && st[st.length - 1].getImage().getScale ? Math.round(1 / st[st.length - 1].getImage().getScale()) : 1;
          const d = img.getContext('2d').getImageData(9 * dpr, 2 * dpr, 14 * dpr, 24 * dpr).data;
          let h = 0; for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) % 1000000007;
          out = { id: f.get('cctvId'), h };
        });
        return out;
      }, [pk, id]);
      await page.evaluate(() => { const v = window.getOceanMap().getView(); v.setCenter(ol.proj.fromLonLat([127.76, 34.75])); v.setZoom(15); }); await page.waitForTimeout(1200);
      const kma = await iconOf('kma_sea', '44016'), kbs = await iconOf('kbs', '9994'), sf = await iconOf('seafog', '9005');
      assert.ok(kma && kbs && sf, JSON.stringify({ kma, kbs, sf }));
      assert.notEqual(kma.h, kbs.h, '기상청(사진)과 KBS(영상) 아이콘이 달라야 한다');
      assert.equal(sf.h, kbs.h, '해양조사원 영상이면 카메라');
      await page.evaluate(() => window.cctvMarkPhoto('seafog', 9005, true)); await page.waitForTimeout(300);
      assert.equal((await iconOf('seafog', '9005')).h, kma.h, '사진으로 바뀌면 액자');
      await page.evaluate(() => window.cctvMarkPhoto('seafog', 9005, false)); await page.waitForTimeout(300);
      assert.equal((await iconOf('seafog', '9005')).h, kbs.h, '영상으로 돌아오면 카메라');
      // 멀리서: 영상이 하나라도 섞인 묶음은 대표 이름이 영상 CCTV
      await setView(7); await page.waitForTimeout(800);
      const bad = await page.evaluate(() => {
        const P = window.CCTV_PROVIDERS, photo = f => ['image', 'kma'].includes((P[f.get('providerKey')] || {}).type), bad = []; let mixed = 0;
        window.getOceanMap().getLayers().forEach(l => { if (l.getSource && l.getSource() && l.getSource().getFeatures && l.getVisible()) l.getSource().getFeatures().forEach(g => {
          const it = g.get('cctvGroup'); if (!it || it.every(photo) || it.every(f => !photo(f))) return; mixed++;
          const rep = it.find(f => f.get('name') === g.get('gMain')); if (!rep || photo(rep)) bad.push(g.get('name'));
        }); });
        return { mixed, bad };
      });
      assert.ok(bad.mixed > 0 && bad.bad.length === 0, JSON.stringify(bad));
    });
    await check('⑫ 묶음 전체가 안 나오면 묶음 말풍선도 빨간 테두리 · 하나라도 나오면 보통 묶음 (2026-12-11 사용자)', async () => {
      await setView(7); await page.waitForTimeout(800);
      const red = (which) => page.evaluate((which) => {
        let out = null;
        window.getOceanMap().getLayers().forEach(l => { if (out || !l.getSource || !l.getSource() || !l.getSource().getFeatures || !l.getVisible()) return;
          const gs = l.getSource().getFeatures().filter(x => x.get('cctvGroup') && x.get('cctvGroup').length >= 2); if (!gs.length) return;
          const g = gs[0], it = g.get('cctvGroup');
          if (which === 'all') it.forEach(f => window.cctvMarkDown(f.get('providerKey'), f.get('cctvId'), '시험'));
          if (which === 'one') window.cctvMarkDown(it[0].get('providerKey'), it[0].get('cctvId'), null);
          const st = [].concat(l.getStyleFunction()(g, 1)), img = st[st.length - 1].getImage().getImage(1), d = img.getContext('2d').getImageData(0, 0, img.width, img.height).data;
          let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 100 && d[i + 2] < 100 && d[i + 3] > 200) n++;
          out = { name: g.get('name'), red: n };
        });
        return out;
      }, which);
      const before = await red('none'), all = await red('all'), one = await red('one');
      assert.ok(before && before.red === 0, JSON.stringify(before));
      assert.ok(all.red > 50, '전체 안 나옴 → 빨강 ' + JSON.stringify(all));
      assert.ok(one.red === 0, '하나라도 나오면 보통 ' + JSON.stringify(one));
    });
    await check('화면 오류 없음', async () => { assert.deepEqual(errors, []); });
  } catch (e) { console.error('❌ 시험 준비 실패', e.message); fail++; }
  finally { if (browser) await browser.close(); if (server) server.close(); }
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
