/**
 * ============================================================================
 * 파일명: local_server/scripts/test_sw_cache_keep.js
 * 역할  : 배포 뒤 「바뀐 파일만 다시 받기」를 실제 브라우저의 서비스워커로 시험한다.
 *         (초보자용: 가짜 앱을 여러 번 "배포"해 보며, 내용이 그대로인 파일은 휴대폰 저장분에 남고
 *          바뀐 파일만 지워지는지, 대조표가 없거나 어긋나면 예전처럼 전부 지우는지 본다.)
 * [무엇을 보나 — 사용자 확정 2026-12-05 「바뀐 파일만 받도록 검토해줘」·「다시 한번 더 검토해보고 진행해줘.」]
 *  ① 해시 목록(build_sw_manifest.js): 경로·별칭(/vendor/…)·뺄 것(tide_data·.gz·.br)·내용이 바뀌면 해시가 바뀜
 *  ② 첫 설치: 종전 이름 캐시(seagnal-<버전>)를 지운다 · 캐시가 채워진다 · 목록 자신과 HTML 은 캐시 안 함
 *  ③ 배포(파일 하나만 바뀜): 그 경로(와 그 ?v= 항목)만 지워지고 나머지는 남는다 · 목록에 없는 주소는 지워진다
 *  ④ 같은 경로의 다른 ?쿼리 옛 항목은 새로 넣을 때 지워진다(쌓이지 않는다)
 *  ⑤ 안전장치 — 목록의 버전이 sw.js 와 다르면 전부 지운다
 *  ⑥ 안전장치 — 목록이 없으면(404) 전부 지운다 · 그다음 정상 배포에서는 다시 채운 것이 남는다(지난 기록에 기대지 않는다)
 *  ⑦ 목록 응답이 늦어도 **화면은 멈추지 않는다**(기다리는 동안 새 화면 열기·요청이 바로 된다) ·
 *     10초 넘게 안 오면 전부 지우고 설치는 끝난다
 *  ⑧ 바뀐 것 없는 배포: 아무것도 지워지지 않는다
 *  ⑧-2 캐시에 든 내용이 목록과 다르면(배포를 건너뛰었거나 되돌린 배포) 주소가 같아도 지운다 — 본문 해시로 견준다
 *  ⑨ 서버 ETag: mtime 만 바뀌면(=재배포) 304 · 내용이 바뀌면 200 · 눌러 둔 .br 로 답해도 원본과 같은 표시(단 .br 이 원본보다 낡았으면 아님)
 *  ⑩ server.js 가 그 설정(lastModified:false + contentEtag)을 실제로 쓴다 · Dockerfile 이 bump 다음에 목록을 만든다
 * [시각 의존 없음] 버전은 고정 글자. ⑦만 실제 10초를 기다린다(sw.js MANIFEST_TIMEOUT_MS).
 * [연계] → client/sw.js · scripts/build_sw_manifest.js · services/static_etag.js · server.js · Dockerfile
 *        ← scripts/refactor/verify_all.sh SUITES
 * [실행] node local_server/scripts/test_sw_cache_keep.js   (playwright 필요: NODE_PATH=/opt/node-tools/node_modules)
 * ============================================================================
 */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const express = require('express');
const { buildManifest } = require('./build_sw_manifest');
const { contentEtag } = require('../services/static_etag');
const ROOT = path.join(__dirname, '..', '..');
const SW_SRC = fs.readFileSync(path.join(ROOT, 'client', 'sw.js'), 'utf8');
const CACHE = 'seagnal-static-v1';
let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, '—', String(e.message).slice(0, 400)); fail++; } }

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swkeep-'));
  const site = path.join(dir, 'client'), svc = path.join(dir, 'services');
  fs.mkdirSync(path.join(site, 'assets', 'vendor'), { recursive: true }); fs.mkdirSync(path.join(site, 'tide_data')); fs.mkdirSync(svc);
  const w = (rel, body) => fs.writeFileSync(path.join(site, rel), body);
  w('a.js', 'window.A=1;'); w('b.js', 'window.B=1;'); w('c.css', 'body{color:#000}');
  w('assets/vendor/lib.js', 'window.L=1;'); w('tide_data/big.json', '{}'); w('a.js.br', 'x'); w('a.js.gz', 'x');
  fs.writeFileSync(path.join(svc, 'typhoon_radius.js'), '1'); fs.writeFileSync(path.join(svc, 'typhoon_message.js'), '2');
  const html = bv => '<!doctype html><link rel="stylesheet" href="c.css"><script src="a.js"></script><script src="b.js?v=' + bv + '"></script><script src="/vendor/lib.js"></script>' +
    '<script>window.addEventListener("load",function(){navigator.serviceWorker.register("/sw.js")})</script>';
  // 가짜 배포: sw.js 에 버전을 박고(운영의 bump_cache_version.js), 목록을 만든다(build_sw_manifest.js). manifest: 'ok'|'none'|'badver'
  let manifestDelay = 0, manifestDelayFor = '';
  function deploy(version, manifest) {
    w('sw.js', SW_SRC.replace('__CACHE_VERSION__', version));
    const f = path.join(site, 'sw_manifest.json');
    if (manifest === 'none') { if (fs.existsSync(f)) fs.unlinkSync(f); return; }
    fs.writeFileSync(f, JSON.stringify(buildManifest(site, svc, manifest === 'badver' ? version + '-other' : version)));
  }

  await check('① 해시 목록 — 경로·별칭·뺄 것·내용이 바뀌면 해시가 바뀐다', async () => {
    const m = buildManifest(site, svc, 'V');
    assert.equal(m.version, 'V');
    for (const p of ['/a.js', '/b.js', '/c.css', '/assets/vendor/lib.js', '/vendor/lib.js', '/services/typhoon_radius.js', '/services/typhoon_message.js']) assert.ok(m.files[p], p + ' 없음');
    assert.equal(m.files['/vendor/lib.js'], m.files['/assets/vendor/lib.js'], '별칭은 같은 해시');
    for (const p of ['/tide_data/big.json', '/a.js.br', '/a.js.gz', '/sw_manifest.json']) assert.equal(m.files[p], undefined, p + ' 는 빠져야 한다');
    const before = m.files['/b.js']; w('b.js', 'window.B=2;');
    const m2 = buildManifest(site, svc, 'V'); assert.notEqual(m2.files['/b.js'], before); assert.equal(m2.files['/a.js'], m.files['/a.js']);
    w('b.js', 'window.B=1;');
  });

  const app = express();
  app.get('/', (q, r) => r.type('html').send(html(app.locals.bv || 1)));
  // 늦추는 것은 「지금 깔리는 SW 의 목록 요청」(?v=manifestDelayFor)뿐이다. 이미 돌고 있는 옛 SW 가 화면을 열 때 묻는
  //   「배포가 그대로인가」(2026-12-14, ?v=옛 버전)까지 늦추면, 옛 SW 가 그 답을 기다렸다가 install 이 비운 캐시를 뒤늦게 다시 채워 ⑦의 마지막 확인이 흐려진다.
  app.get('/sw_manifest.json', (q, r, next) => (manifestDelay && q.query.v === manifestDelayFor) ? setTimeout(next, manifestDelay) : next());
  app.use(express.static(site, { setHeaders: r => r.setHeader('Cache-Control', 'no-cache') }));
  app.use(express.static(path.join(site, 'assets'), { setHeaders: r => r.setHeader('Cache-Control', 'no-cache') }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const pg = await (await browser.newContext()).newPage();
  // 캐시에 든 주소(경로+쿼리) 목록
  const keys = () => pg.evaluate(async (n) => (await (await caches.open(n)).keys()).map(k => { const u = new URL(k.url); return u.pathname + u.search; }).sort(), CACHE);
  // 새 sw.js 를 받아 활성화가 끝날 때까지 기다린다(페이지를 다시 열지 않는다 — install 이 지운 직후의 캐시를 보려고)
  const update = () => pg.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration(); const old = reg.active;
    await reg.update();
    await new Promise((res, rej) => { const t0 = Date.now(); (function poll() {
      if (reg.active && reg.active !== old && reg.active.state === 'activated') return res();
      if (Date.now() - t0 > 30000) return rej(new Error('새 SW 가 활성화되지 않았다')); setTimeout(poll, 50); })(); });
  });
  const settle = () => pg.waitForTimeout(700);   // 백그라운드 받기·캐시 넣기가 끝나길

  try {
    await check('② 첫 설치 — 종전 이름 캐시 삭제 · 캐시가 채워진다 · 목록·HTML 은 캐시 안 함', async () => {
      deploy('V1', 'ok');
      await pg.goto(base + '/');
      await pg.evaluate(async () => { await (await caches.open('seagnal-20261205-085702')).put('/old.js', new Response('old')); });
      await pg.evaluate(() => navigator.serviceWorker.ready);
      await pg.waitForFunction(() => navigator.serviceWorker.controller);
      // 위에서 만든 종전 이름 캐시는 SW 설치 전에 만들어졌을 수도, 뒤일 수도 있다 — 다음 배포(V1b)에서 지워지는지로 본다
      deploy('V1b', 'ok'); await update();
      assert.deepEqual(await pg.evaluate(() => caches.keys()), [CACHE]);
      await pg.reload(); await settle();
      const k = await keys();
      for (const p of ['/a.js', '/b.js?v=1', '/c.css', '/vendor/lib.js']) assert.ok(k.includes(p), p + ' 가 캐시에 없다: ' + k);
      assert.ok(!k.some(p => p.startsWith('/sw_manifest.json')), '목록 자신이 캐시됐다');
      assert.ok(!k.includes('/'), 'HTML 이 캐시됐다');
    });

    await check('③ 배포(b.js 만 바뀜) — 그 경로만 지워지고 나머지는 남는다 · 목록에 없는 주소는 지워진다', async () => {
      await pg.evaluate(async (n) => { await (await caches.open(n)).put('/ghost.js', new Response('g')); }, CACHE);
      w('b.js', 'window.B=2;'); app.locals.bv = 2; deploy('V2', 'ok');
      await update();
      const k = await keys();
      assert.ok(k.includes('/a.js') && k.includes('/c.css') && k.includes('/vendor/lib.js'), '안 바뀐 것이 지워졌다: ' + k);
      assert.ok(!k.some(p => p.startsWith('/b.js')), '바뀐 b.js 가 남았다: ' + k);
      assert.ok(!k.includes('/ghost.js'), '목록에 없는 주소가 남았다');
      await pg.reload(); await settle();
      const k2 = await keys();
      assert.ok(k2.includes('/b.js?v=2') && !k2.includes('/b.js?v=1'), String(k2));
      assert.equal(await pg.evaluate(() => window.B), 2, '새 b.js 가 실행돼야 한다');
    });

    await check('④ 같은 경로의 다른 ?쿼리 옛 항목은 새로 넣을 때 지워진다', async () => {
      await pg.evaluate(() => fetch('/a.js?v=9').then(r => r.text())); await settle();
      const k = await keys();
      assert.ok(k.includes('/a.js?v=9') && !k.includes('/a.js'), String(k));
      await pg.evaluate(() => fetch('/a.js').then(r => r.text())); await settle();
      const k2 = await keys();
      assert.ok(k2.includes('/a.js') && !k2.includes('/a.js?v=9'), String(k2));
    });

    await check('⑤ 목록의 버전이 sw.js 와 다르면 전부 지운다', async () => {
      deploy('V3', 'badver'); await update();
      assert.deepEqual(await keys(), []);
    });

    await check('⑥ 목록이 없으면(404) 전부 지운다 · 그다음 정상 배포에서는 다시 채운 것이 남는다', async () => {
      await pg.reload(); await settle(); assert.ok((await keys()).includes('/a.js'));
      deploy('V4', 'none'); await update();
      assert.deepEqual(await keys(), []);
      await pg.reload(); await settle(); const filled = await keys(); assert.ok(filled.includes('/a.js'));
      deploy('V5', 'ok'); await update();
      assert.deepEqual(await keys(), filled, '지난 기록이 없어도 내용이 맞으면 남아야 한다');
    });

    await check('⑦ 목록이 늦어도 화면은 멈추지 않는다 · 10초 넘게 안 오면 전부 지우고 설치는 끝난다', async () => {
      manifestDelay = 14000; manifestDelayFor = 'V6'; deploy('V6', 'ok');
      const t0 = Date.now(); const done = update();
      await pg.waitForTimeout(1500);                                    // 새 SW 가 목록을 기다리는 중
      const t1 = Date.now();
      const body = await pg.evaluate(() => fetch('/a.js').then(r => r.text()));
      const pg2 = await pg.context().newPage(); await pg2.goto(base + '/'); const b2 = await pg2.evaluate(() => window.B); await pg2.close();
      const waited = Date.now() - t1;
      assert.equal(body, 'window.A=1;'); assert.equal(b2, 2);
      assert.ok(waited < 3000, '목록을 기다리는 동안 요청·새 화면이 멈췄다: ' + waited + 'ms');
      assert.ok(Date.now() - t0 < 9000, '이 확인은 타임아웃(10초) 전에 끝나야 뜻이 있다');
      await done; const took = Date.now() - t0; manifestDelay = 0;
      assert.ok(took >= 9500 && took < 13500, '타임아웃(10초)에 맞춰 끝나야 한다: ' + took + 'ms');
      assert.deepEqual(await keys(), []);
    });

    await check('⑧ 바뀐 것 없는 배포 — 아무것도 지워지지 않는다', async () => {
      await pg.reload(); await settle();
      const before = await keys(); assert.ok(before.includes('/a.js') && before.includes('/b.js?v=2'), String(before));
      deploy('V8', 'ok'); await update();
      assert.deepEqual(await keys(), before);
    });

    await check('⑧-2 캐시에 든 내용이 목록과 다르면 주소가 같아도 지운다(건너뛴 배포·되돌린 배포)', async () => {
      // 서버·목록은 그대로인데 캐시의 /c.css 만 다른 내용(= 그사이 다른 배포의 내용이 들어와 있던 꼴)
      await pg.evaluate(async (n) => { await (await caches.open(n)).put('/c.css', new Response('body{color:red}', { headers: { 'Content-Type': 'text/css' } })); }, CACHE);
      const before = await keys(); assert.ok(before.includes('/c.css'));
      deploy('V9', 'ok'); await update();
      assert.deepEqual(await keys(), before.filter(p => p !== '/c.css'));
    });
  } finally { await browser.close(); server.close(); }

  await check('⑨ 서버 ETag — mtime 만 바뀌면 304 · 내용이 바뀌면 200 · .br 로 답해도 원본과 같은 표시', async () => {
    const f = path.join(site, 'c.css');
    const t1 = contentEtag(f); assert.ok(/^W\/"c-[0-9a-f]{20}"$/.test(t1), t1);
    fs.writeFileSync(f + '.br', 'x'); const now = new Date(), old = new Date(now - 60000);
    fs.utimesSync(f, old, old); fs.utimesSync(f + '.br', now, now);
    assert.equal(contentEtag(f + '.br'), contentEtag(f), '눌러 둔 파일이 원본보다 새것이면 원본의 해시');
    fs.utimesSync(f, now, now); fs.utimesSync(f + '.br', old, old);
    assert.equal(contentEtag(f + '.br'), null, '눌러 둔 파일이 원본보다 낡았으면 원본 해시를 쓰면 안 된다(옛 본문 + 새 표시)');
    fs.unlinkSync(f + '.br');
    assert.equal(contentEtag(path.join(site, 'nope.js')), null);
    // server.js 와 같은 설정으로 실제 응답을 본다
    const app2 = express();
    app2.use(express.static(site, { lastModified: false, setHeaders: (res, p) => { const t = contentEtag(p); if (t) res.setHeader('ETag', t); } }));
    const s2 = app2.listen(0, '127.0.0.1'); await new Promise(r => s2.once('listening', r));
    const u = 'http://127.0.0.1:' + s2.address().port + '/c.css';
    // node 의 fetch 는 조건부 요청에 Cache-Control: no-cache 를 덧붙여(fetch 규격) 서버가 늘 200 을 준다 — 브라우저 재검증처럼 원시 요청으로 본다
    const get = headers => new Promise((res, rej) => require('http').get(u, { headers: headers || {} }, r => { r.resume(); r.on('end', () => res({ status: r.statusCode, h: r.headers })); }).on('error', rej));
    try {
      let r = await get(); assert.equal(r.status, 200); const tag = r.h.etag; assert.equal(tag, t1);
      assert.equal(r.h['last-modified'], undefined, 'Last-Modified 를 내면 fresh 가 304 를 안 준다');
      const later = new Date(Date.now() + 86400000); fs.utimesSync(f, later, later);          // 재배포 = mtime 만 바뀜
      r = await get({ 'If-None-Match': tag }); assert.equal(r.status, 304, 'mtime 만 바뀌었는데 다시 내려갔다');
      fs.writeFileSync(f, 'body{color:#111}');                                                  // 내용이 바뀜(크기는 같다)
      r = await get({ 'If-None-Match': tag }); assert.equal(r.status, 200);
      assert.notEqual(r.h.etag, tag);
    } finally { s2.close(); }
  });

  await check('⑩ server.js·Dockerfile 이 실제로 그 설정을 쓴다', async () => {
    const srv = fs.readFileSync(path.join(ROOT, 'local_server', 'server.js'), 'utf8');
    assert.ok(/lastModified: false,\s*\n\s*setHeaders: function \(res, filePath\) \{\s*\n\s*var contentTag = contentEtag\(filePath\);\s*\n\s*if \(contentTag\) res\.setHeader\('ETag', contentTag\);/.test(srv), 'server.js STATIC_GZIP_OPTS');
    const dock = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
    const i = dock.indexOf('RUN node local_server/scripts/bump_cache_version.js'), j = dock.indexOf('RUN node local_server/scripts/build_sw_manifest.js');
    assert.ok(i > 0 && j > i, 'Dockerfile: 목록은 bump 다음에 만들어야 한다');
    assert.ok(/'\/sw_manifest\.json'/.test(SW_SRC) && /const CACHE_VERSION = '__CACHE_VERSION__';/.test(SW_SRC), 'sw.js 블랙리스트·플레이스홀더');
  });

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
