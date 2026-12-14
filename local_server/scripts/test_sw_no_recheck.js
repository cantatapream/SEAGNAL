/**
 * ============================================================================
 * 파일명: local_server/scripts/test_sw_no_recheck.js
 * 역할  : 「확인된 파일은 서버에 다시 묻지 않는다」(client/sw.js, 2026-12-14)를 실제 브라우저의 서비스워커로 시험한다.
 *         (초보자용: 가짜 앱을 열고 닫고 "배포"해 보며, 휴대폰에 이미 있는 파일을 서버에 다시 묻지 않는지,
 *          그러면서도 새로 배포한 내용이 예전보다 늦게 보이지는 않는지 본다.)
 * [사용자 확정 2026-12-14 — 원문]
 *  「좋아 모두 진행하자. 단 진행하고나서 다시한번 다양한 측면의 에이전트를 작동시켜서 검토할 수 있도록 해.
 *    특히, 특보정보 등 사용자에게 최신성이 중요한 정보는 늦으면 안돼.」
 * [왜] 종전에는 앱을 열 때마다 파일마다 서버에 「바뀌었나」를 물었다(운영 앱을 한 번 열어 잰 값 약 215건 — 저장소에 기록은 없다).
 *      특보 푸시 뒤 수백 명이 한꺼번에 열면 그 물음이 서버에 몰린다. 내용이 확인된 파일은 묻지 않고, 대신 열 때마다
 *      「지금 배포가 그대로인가」를 한 번만 묻게 했다 — 새 배포가 종전보다 늦게 보이면 안 된다.
 * [무엇을 보나] 같은 가짜 앱을 「종전 방식」(표식이 있어도 파일마다 묻게 고친 sw.js)과 「지금 방식」으로 똑같이 돌려 견준다.
 *  ① 다시 열 때: 코드·모양 파일을 서버에 묻지 않고 「배포가 그대로인가」만 한 번 묻는다(종전은 파일마다 묻는다) · 화면(HTML)과 자료(/api/)는 매번 서버에서 받는다
 *  ② 자료 파일(json)은 종전처럼 매번 묻는다(표식은 코드·모양·글꼴·그림에만 단다)
 *  ③ ★배포 뒤: 새 내용이 보이는 때가 종전보다 늦지 않다(몇 번째로 열었을 때 새 코드가 도는지를 종전과 견준다)
 *  ④ 배포 뒤 다시 안정되면 또 묻지 않는다 · 옛 배포의 표식 창고는 지워진다
 *  ⑤ 목록을 못 받은 배포(404): 표식을 달지 않는다 → 종전처럼 매번 묻는다 · 새 내용이 보이는 때도 종전과 같다
 *  ⑥ 표식 없는 옛 내용이 캐시에 끼어 있으면(옛 SW 가 넣은 꼴) 종전처럼 한 번 열면 고쳐진다 · 고쳐진 뒤에는 묻지 않는다
 *  ⑦ 서버가 목록과 다른 내용을 주면(다음 배포로 넘어가는 중) 표식을 달지 않는다 → 매번 물어 늘 서버의 새 내용을 따라간다
 *  ⑧ 브라우저가 저장분을 통째로 비워도 앱이 열린다 · 다시 채워지면 또 묻지 않는다
 *  ⑨ ★브라우저가 새 SW 를 아직 안 깔았어도(짧게 열고 닫는 사용) 새 코드가 종전과 같은 때에 보인다 — 2026-12-14 독립 검토가 찾은 구멍
 *  ⑩ 목록에 없는 파일은 표식을 달지 않고 매번 묻는다 · 다른 배포의 목록(버전 다름)으로는 표식을 달지 않는다
 *  ⑪ 내용 없이 표식만 남은 주소는 서버에서 받는다 · 쿼리가 바뀌어 지운 항목은 표식도 뗀다
 * [시각 의존 없음] 버전은 고정 글자. 기다림은 백그라운드 받기가 끝나길 기다리는 짧은 대기뿐이다.
 * [연계] → client/sw.js(OK_CACHE · markIfSame · getManifest · dropChangedEntries · staleWhileRevalidate) · scripts/build_sw_manifest.js
 *        ← scripts/refactor/verify_all.sh SUITES · 짝: scripts/test_sw_cache_keep.js(바뀐 파일만 지우기)
 * [로드 순서] 시험 스크립트 — node local_server/scripts/test_sw_no_recheck.js (playwright 필요)
 * ============================================================================
 */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const express = require('express');
const { buildManifest } = require('./build_sw_manifest');
const ROOT = path.join(__dirname, '..', '..');
const SW_NOW = fs.readFileSync(path.join(ROOT, 'client', 'sw.js'), 'utf8');
// 「종전 방식」 = 「표식이 있으면 캐시에서 바로 준다」는 갈래에 들어가지 않게 한 것(나머지는 같다) → 파일마다 서버에 묻는다.
//   줄이 바뀌어 못 바꾸면 견줄 수 없으니 멈춘다.
const SKIP_LINE = "    if (cached && await isMarked(req)) {\n";
assert.ok(SW_NOW.split(SKIP_LINE).length === 2, 'sw.js 에서 「표식이 있으면 묻지 않는다」 줄을 못 찾았다 — 이 검사의 SKIP_LINE 을 맞춰야 한다');
const SW_OLD = SW_NOW.replace(SKIP_LINE, "    if (false) {\n");
const CACHE = 'seagnal-static-v1';
let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, '—', String(e.message).slice(0, 500)); fail++; } }

/** 가짜 앱 하나(폴더·서버·브라우저 화면)를 만든다. swSrc 로 「종전 방식」과 「지금 방식」을 갈아 끼운다. */
async function makeApp(browser, swSrc) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swnore-'));
  const site = path.join(dir, 'client'), svc = path.join(dir, 'services');
  fs.mkdirSync(site, { recursive: true }); fs.mkdirSync(svc);
  const w = (rel, body) => fs.writeFileSync(path.join(site, rel), body);
  w('a.js', 'window.A=1;'); w('b.js', 'window.B=1;'); w('c.css', 'body{color:#000}'); w('d.json', '{"d":1}');
  const html = '<!doctype html><link rel="stylesheet" href="c.css"><script src="a.js"></script><script src="b.js?v=1"></script>' +
    '<script>window.D=fetch("/d.json").then(function(r){return r.json()});window.API=fetch("/api/now").then(function(r){return r.json()});' +
    'window.addEventListener("load",function(){navigator.serviceWorker.register("/sw.js")})</script>';
  /** 배포한다. manifest: 'ok' | 'none'(목록 없음). opt.keepSw: sw.js 는 그대로 둔다(= 브라우저가 새 SW 를 아직 못 깐 꼴).
   *  opt.manifestVersion: 목록에만 다른 버전을 적는다(= 다른 배포의 목록이 온 꼴). */
  function deploy(version, manifest, opt) {
    opt = opt || {};
    if (!opt.keepSw) w('sw.js', swSrc.replace('__CACHE_VERSION__', version));
    const f = path.join(site, 'sw_manifest.json');
    if (manifest === 'none') { if (fs.existsSync(f)) fs.unlinkSync(f); return; }
    fs.writeFileSync(f, JSON.stringify(buildManifest(site, svc, opt.manifestVersion || version)));
  }
  const hits = {};   // 서버에 닿은 요청 수(경로별) — 304 로 끝난 「바뀌었나」 물음도 센다
  let apiN = 0;
  const app = express();
  app.use((q, r, next) => { hits[q.path] = (hits[q.path] || 0) + 1; next(); });
  app.get('/', (q, r) => r.set('Cache-Control', 'no-store').type('html').send(html));
  app.get('/api/now', (q, r) => r.json({ n: ++apiN }));
  app.use(express.static(site, { setHeaders: (r) => r.setHeader('Cache-Control', 'no-cache') }));
  const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const pg = await (await browser.newContext()).newPage();
  const settle = () => pg.waitForTimeout(700);   // 백그라운드 받기·캐시 넣기·표식 달기가 끝나길
  /** 앱을 한 번 연다. 그 한 번 동안 서버에 닿은 요청 수(경로별)와 화면이 본 값을 돌려준다. */
  async function open() {
    for (const k of Object.keys(hits)) delete hits[k];
    await pg.goto(base + '/'); await pg.waitForLoadState('load'); await settle();
    const seen = await pg.evaluate(async () => ({ A: window.A, B: window.B, D: (await window.D).d, api: (await window.API).n, css: getComputedStyle(document.body).color }));
    return { hits: Object.assign({}, hits), seen };
  }
  /** 새 sw.js 확인을 시키고, 깔리는 중인 SW 가 없어질 때까지(=새것이 활성화될 때까지) 기다린다.
   *  브라우저는 화면을 열 때 스스로도 확인하므로 이미 새것이 깔려 있을 수 있다 — 그때는 바로 끝난다. */
  const update = () => pg.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg.update();
    await new Promise((res, rej) => { const t0 = Date.now(); (function poll() {
      if (!reg.installing && !reg.waiting && reg.active && reg.active.state === 'activated') return res();
      if (Date.now() - t0 > 30000) return rej(new Error('새 SW 가 활성화되지 않았다')); setTimeout(poll, 50); })(); });
  });
  const cacheNames = () => pg.evaluate(() => caches.keys().then((k) => k.sort()));
  const marks = (v) => pg.evaluate(async (n) => (await (await caches.open(n)).keys()).map((k) => { const u = new URL(k.url); return u.pathname + u.search; }).sort(), 'seagnal-ok-' + v);
  /** 화면에서 파일 하나를 받아 본다. 그동안 서버에 닿은 요청 수(경로별)와 받은 글. */
  async function get(url) {
    for (const k of Object.keys(hits)) delete hits[k];
    const text = await pg.evaluate((u) => fetch(u).then((r) => r.text()), url); await settle();
    return { hits: Object.assign({}, hits), text };
  }
  const close = async () => { await pg.context().close(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { w, deploy, open, get, update, settle, pg, cacheNames, marks, close, hits };
}
const CODE = ['/a.js', '/b.js', '/c.css'];
const asked = (h) => CODE.reduce((n, p) => n + (h[p] || 0), 0);   // 코드·모양 파일을 서버에 물은 횟수

/** 처음 깔고 안정될 때까지 연다(첫 방문은 SW 가 아직 화면을 맡지 않는다). */
async function install(app, version) {
  app.deploy(version, 'ok');
  await app.open();
  await app.pg.evaluate(() => navigator.serviceWorker.ready);
  await app.pg.waitForFunction(() => navigator.serviceWorker.controller);
  await app.open(); await app.open();
}
/** 배포한 뒤 세 번 연다 — 몇 번째에 새 코드(A)가 도는지, 그때마다 서버에 몇 번 물었는지. 첫 번째 연 뒤에 새 SW 가 깔린다(브라우저의 자동 확인). */
async function afterDeploy(app) {
  const o1 = await app.open();
  await app.update(); await app.settle();
  const o2 = await app.open(); const o3 = await app.open();
  return [o1, o2, o3];
}

(async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const now = await makeApp(browser, SW_NOW), old = await makeApp(browser, SW_OLD);
  try {
    await install(now, 'V1'); await install(old, 'V1');

    let nowRe, oldRe;
    await check('① 다시 열 때 — 코드·모양 파일을 서버에 묻지 않고 「배포가 그대로인가」만 한 번 묻는다(종전은 파일마다 묻는다) · 화면과 자료는 매번 서버에서', async () => {
      nowRe = await now.open(); oldRe = await old.open();
      assert.equal(asked(oldRe.hits), 3, '종전 방식은 파일마다 물어야 이 견줌이 뜻이 있다: ' + JSON.stringify(oldRe.hits));
      assert.equal(asked(nowRe.hits), 0, '지금 방식이 서버에 물었다: ' + JSON.stringify(nowRe.hits));
      assert.equal(nowRe.hits['/sw_manifest.json'], 1, '「배포가 그대로인가」는 열 때 한 번만 물어야 한다: ' + JSON.stringify(nowRe.hits));
      assert.equal(nowRe.hits['/'], 1, '화면(HTML)은 매번 서버에서 받아야 한다');
      assert.equal(nowRe.hits['/api/now'], 1, '자료(/api/)는 매번 서버에서 받아야 한다');
      const again = await now.open();
      assert.equal(again.seen.api, nowRe.seen.api + 1, '자료가 캐시에서 나왔다(옛 값): ' + JSON.stringify(again.seen));
      assert.deepEqual([nowRe.seen.A, nowRe.seen.B, nowRe.seen.D], [1, 1, 1]);
      assert.deepEqual(await now.marks('V1'), ['/a.js', '/b.js?v=1', '/c.css', '/sw_manifest.json']);
    });

    await check('② 자료 파일(json)은 종전처럼 매번 묻는다', async () => {
      assert.equal(nowRe.hits['/d.json'], 1, JSON.stringify(nowRe.hits));
      now.w('d.json', '{"d":2}');                       // 배포 없이 서버에서 고친 자료 파일
      await now.open(); const o = await now.open();
      assert.equal(o.seen.D, 2, '고친 자료가 종전처럼 한 번 연 뒤에는 보여야 한다');
      now.w('d.json', '{"d":1}'); await now.open(); await now.open();
    });

    let nowDep, oldDep;
    await check('③ ★배포 뒤 — 새 내용이 보이는 때가 종전보다 늦지 않다', async () => {
      // 두 앱을 똑같은 순서·간격으로 돌린다(배포 → 곧바로 열기). 배포해 놓고 한참 뒤에 열면 브라우저가 쉬는 동안 스스로 새 SW 를 깔아 버려 견줌이 틀어진다.
      const run = async (app) => { app.w('a.js', 'window.A=2;'); app.w('c.css', 'body{color:rgb(1, 2, 3)}'); app.deploy('V2', 'ok'); return afterDeploy(app); };
      nowDep = await run(now); oldDep = await run(old);
      const firstNew = (runs, pick, want) => runs.findIndex((r) => pick(r.seen) === want) + 1;   // 몇 번째로 열었을 때 새것이 보였나(0 = 끝내 안 보임)
      const nA = firstNew(nowDep, (s) => s.A, 2), oA = firstNew(oldDep, (s) => s.A, 2);
      const nC = firstNew(nowDep, (s) => s.css, 'rgb(1, 2, 3)'), oC = firstNew(oldDep, (s) => s.css, 'rgb(1, 2, 3)');
      assert.ok(oA >= 1 && oC >= 1, '종전 방식에서도 새것이 보여야 견줄 수 있다: A ' + oA + ' · css ' + oC);
      assert.ok(nA >= 1 && nA <= oA, '새 코드가 종전(' + oA + '번째)보다 늦게 보였다: ' + nA + '번째');
      assert.ok(nC >= 1 && nC <= oC, '새 모양이 종전(' + oC + '번째)보다 늦게 보였다: ' + nC + '번째');
      assert.equal(nowDep[2].seen.A, 2); assert.equal(nowDep[2].seen.B, 1, '안 바뀐 파일은 그대로');
    });

    await check('④ 배포 뒤 다시 안정되면 또 묻지 않는다 · 옛 배포의 표식 창고는 지워진다', async () => {
      const o = await now.open();
      assert.equal(asked(o.hits), 0, JSON.stringify(o.hits));
      assert.equal(o.seen.A, 2);
      assert.deepEqual(await now.cacheNames(), ['seagnal-ok-V2', CACHE]);
      assert.deepEqual(await now.marks('V2'), ['/a.js', '/b.js?v=1', '/c.css', '/sw_manifest.json']);
    });

    await check('⑨ ★브라우저가 새 SW 를 아직 안 깔았어도 새 코드가 종전과 같은 때에 보인다(짧게 열고 닫는 사용)', async () => {
      // 서버는 새 배포(목록 버전·a.js 가 바뀜)인데 sw.js 는 그대로 둔다 = 브라우저의 sw.js 확인이 아직 안 돈 꼴(화면을 연 지 1.5~2초 안에 닫으면 이렇다).
      const run = async (app) => { app.w('a.js', 'window.A=7;'); app.deploy('V2b', 'ok', { keepSw: true }); return [await app.open(), await app.open(), await app.open()]; };
      const n = await run(now), o = await run(old);
      const first = (runs) => runs.findIndex((r) => r.seen.A === 7) + 1;
      assert.equal(first(o), 2, '종전 방식은 두 번째로 열 때 새 코드가 보여야 이 견줌이 뜻이 있다: ' + first(o));
      assert.ok(first(n) >= 1 && first(n) <= first(o), '새 코드가 종전(' + first(o) + '번째)보다 늦게 보였다: ' + first(n) + '번째(0 = 끝내 안 보임)');
      assert.equal(asked(n[0].hits), 3, '배포가 달라졌으면 종전처럼 파일마다 새로 받아 둬야 한다: ' + JSON.stringify(n[0].hits));
      assert.deepEqual(await now.cacheNames(), ['seagnal-ok-V2', CACHE], '이 시험은 SW 가 옛 배포 그대로여야 한다');
      const m = await now.marks('V2');
      assert.ok(!m.includes('/a.js'), '바뀐 파일에 옛 배포의 표식이 남았다: ' + m);
      assert.ok(m.includes('/b.js?v=1') && m.includes('/c.css'), '안 바뀐 파일의 표식이 사라졌다: ' + m);
      assert.equal(n[2].seen.B, 1);
    });

    await check('⑤ 목록을 못 받은 배포(404) — 표식을 달지 않고 종전처럼 매번 묻는다 · 새 내용이 보이는 때도 종전과 같다', async () => {
      const run = async (app) => { app.w('a.js', 'window.A=3;'); app.deploy('V3', 'none'); return afterDeploy(app); };
      const n = await run(now), o = await run(old);
      const first = (runs) => runs.findIndex((r) => r.seen.A === 3) + 1;
      assert.ok(first(o) >= 1 && first(n) >= 1 && first(n) <= first(o), '새 코드: 지금 ' + first(n) + '번째 · 종전 ' + first(o) + '번째');
      assert.equal(asked(n[2].hits), 3, '목록이 없으면 종전처럼 파일마다 물어야 한다: ' + JSON.stringify(n[2].hits));
      assert.deepEqual(await now.marks('V3'), [], '목록 없이 표식이 달렸다');
    });

    await check('⑥ 표식 없는 옛 내용이 끼어 있으면 종전처럼 한 번 열면 고쳐진다 · 고쳐진 뒤에는 묻지 않는다', async () => {
      now.deploy('V4', 'ok'); await now.open(); await now.update(); await now.settle(); await now.open(); await now.open();
      assert.equal(asked((await now.open()).hits), 0, '안정된 상태여야 한다');
      // 표식을 떼고 캐시 내용을 옛것으로 바꾼다 = 옛 SW 가 뒤늦게 옛 내용을 넣은 꼴
      await now.pg.evaluate(async (n) => {
        await (await caches.open('seagnal-ok-V4')).delete('/a.js');
        await (await caches.open(n)).put('/a.js', new Response('window.A=999;', { headers: { 'Content-Type': 'application/javascript' } }));
      }, CACHE);
      const o1 = await now.open(); const o2 = await now.open(); const o3 = await now.open();
      assert.equal(o1.hits['/a.js'], 1, '표식이 없으면 서버에 물어야 한다');
      assert.equal(o2.seen.A, 3, '한 번 연 뒤에는 서버 내용으로 고쳐져야 한다(종전과 같다): ' + JSON.stringify([o1.seen.A, o2.seen.A]));
      assert.equal(asked(o3.hits), 0, '고쳐진 뒤에는 다시 묻지 않는다: ' + JSON.stringify(o3.hits));
    });

    await check('⑦ 서버가 목록과 다른 내용을 주면 표식을 달지 않는다 → 매번 물어 서버의 새 내용을 따라간다', async () => {
      // 캐시와 표식에서 a.js 를 비우고, 서버의 a.js 를 목록과 다른 내용으로 바꾼다(= 서버는 이미 다음 배포, 이 SW 는 아직 옛 배포)
      await now.pg.evaluate(async (n) => { await (await caches.open('seagnal-ok-V4')).delete('/a.js'); await (await caches.open(n)).delete('/a.js'); }, CACHE);
      now.w('a.js', 'window.A=4;');
      const o1 = await now.open(); const o2 = await now.open();
      assert.equal(o1.seen.A, 4, '캐시에 없으면 서버 것을 바로 보여 준다');
      assert.ok(!(await now.marks('V4')).includes('/a.js'), '목록과 다른 내용에 표식이 달렸다');
      assert.equal(o2.hits['/a.js'], 1, '표식이 없으니 매번 물어야 한다');
      now.w('a.js', 'window.A=5;');
      await now.open(); const o4 = await now.open();
      assert.equal(o4.seen.A, 5, '서버가 또 바뀌어도 종전처럼 따라간다');
      assert.equal(o4.hits['/b.js'] || 0, 0, '다른 파일은 여전히 묻지 않는다');
    });

    await check('⑧ 브라우저가 저장분을 통째로 비워도 앱이 열린다 · 다시 채워지면 또 묻지 않는다', async () => {
      now.deploy('V5', 'ok'); await now.open(); await now.update(); await now.settle(); await now.open(); await now.open();
      await now.pg.evaluate(async () => { for (const k of await caches.keys()) await caches.delete(k); });
      const o1 = await now.open();
      assert.deepEqual([o1.seen.A, o1.seen.B, o1.seen.css], [5, 1, 'rgb(1, 2, 3)'], '비운 직후에도 서버에서 받아 열려야 한다');
      assert.equal(asked(o1.hits), 3);
      const o2 = await now.open();
      assert.equal(asked(o2.hits), 0, '다시 채워진 뒤에는 묻지 않는다: ' + JSON.stringify(o2.hits));
      assert.deepEqual(await now.marks('V5'), ['/a.js', '/b.js?v=1', '/c.css', '/sw_manifest.json']);
    });

    await check('⑩ 목록에 없는 파일은 표식을 달지 않고 매번 묻는다 · 다른 배포의 목록(버전 다름)으로는 표식을 달지 않는다', async () => {
      now.w('e.js', 'window.E=1;');                     // 목록을 만든 뒤에 생긴 파일 = 목록에 없다
      await now.get('/e.js'); const g = await now.get('/e.js');
      assert.equal(g.hits['/e.js'], 1, '목록에 없는 파일은 매번 물어야 한다: ' + JSON.stringify(g.hits));
      assert.ok(!(await now.marks('V5')).includes('/e.js'), '목록에 없는 파일에 표식이 달렸다');
      // sw.js 는 V6 인데 서버의 목록은 다른 배포 것(버전 V6x). 내용 해시는 전부 맞지만 믿으면 안 된다.
      now.deploy('V6', 'ok', { manifestVersion: 'V6x' }); await now.open(); await now.update(); await now.settle(); await now.open();
      const o = await now.open();
      assert.deepEqual(await now.marks('V6'), [], '다른 배포의 목록으로 표식이 달렸다');
      assert.equal(asked(o.hits), 3, '표식이 없으니 종전처럼 파일마다 물어야 한다: ' + JSON.stringify(o.hits));
      assert.deepEqual([o.seen.A, o.seen.B], [5, 1]);
    });

    await check('⑪ 내용 없이 표식만 남은 주소는 서버에서 받는다 · 쿼리가 바뀌어 지운 항목은 표식도 뗀다', async () => {
      now.deploy('V7', 'ok'); await now.open(); await now.update(); await now.settle(); await now.open(); await now.open();
      assert.equal(asked((await now.open()).hits), 0, '안정된 상태여야 한다');
      await now.pg.evaluate(async (n) => { await (await caches.open(n)).delete('/a.js'); }, CACHE);   // 내용만 지운다(표식은 남는다)
      const o = await now.open();
      assert.equal(o.seen.A, 5, '표식만 있고 내용이 없으면 서버에서 받아 열려야 한다: ' + JSON.stringify(o.seen));
      assert.equal(o.hits['/a.js'], 1);
      const g = await now.get('/b.js?v=9');             // 같은 파일을 다른 쿼리로 — 옛 쿼리 항목(/b.js?v=1)은 지워진다
      assert.equal(g.text, 'window.B=1;');
      const m = await now.marks('V7');
      assert.ok(m.includes('/b.js?v=9') && !m.includes('/b.js?v=1'), '지운 항목의 표식이 남았다: ' + m);
    });
  } finally { await now.close(); await old.close(); await browser.close(); }

  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽었다:', e); process.exit(1); });
