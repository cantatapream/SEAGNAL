/**
 * test_ocean_point_cache.js — 지도에서 한 점을 눌렀을 때 쓰는 자료(바람·파고 예보 · 수심 · 바람 현재값)를
 *   메모리에서 꺼내도 「예전과 같은 답 · 늦지 않은 답」인지 고정한다.
 *
 * [왜 있나] 2026-12-14 13시 접속 몰림 장애 뒤, 요청마다 파일을 다시 읽거나 기상청에 다시 묻던 곳을 메모리에서
 *   꺼내도록 바꿨다(사용자 「좋아 모두 진행하자」 · 「최신성이 중요한 정보는 늦으면 안돼」).
 *
 * [무엇을 고정하나]
 *  ① 예보 파일(zone_forecasts.json): 안 바뀌었으면 다시 읽지 않는다 · 바뀌면 「바로 다음 요청」부터 새 값(0초) ·
 *     파일이 없으면 종전 안내 · 파일이 깨졌으면 종전처럼 실패(500)이고 옛 값을 몰래 주지 않는다 · 고쳐지면 바로 새 값
 *     — /api/ocean/wave · /api/ocean/zone-forecasts · /api/ocean/weather?time= 세 주소 모두
 *  ② 수심: 메모리에서 찾은 답이 파일을 훑어 찾은 답(종전 방식)과 같다 · 파일은 한 번만 읽는다(동시 요청 포함) ·
 *     파일이 바뀌면 다시 읽는다 · 너무 큰 파일은 메모리에 올리지 않고 종전 방식으로 답한다 · 점이 없으면 null ·
 *     서로 다른 파일을 동시에 처음 눌러도 한 번에 한 파일씩만 올린다(앞 파일이 실패해도 줄이 막히지 않는다)
 *  ③ 바람 현재값: 같은 칸(약 1km)을 1분 안에 또 물으면 기상청에 가지 않는다 · 동시에 여럿이 물어도 한 번 ·
 *     1분이 지나면 다시 간다 · 다른 칸은 따로 간다 · 실패는 보관하지 않는다
 *
 * 바깥 요청 없음(가짜 fetch · 자기 자신에게만 붙는다). 실제 data/ 는 건드리지 않는다(읽는 함수만 가짜). 시각에 기대지 않는다.
 *
 * [연계] ← scripts/refactor/verify_all.sh SUITES.
 *        → services/cache_manager.js(readZoneForecastsNow) · routes/ocean4.js · routes/ocean3.js(_wxNowCacheForTest)
 *          routes/ocean1.js(_depthCacheForTest) · services/mem_cache.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (detail ? ' — ' + detail : '')); }
}

// ── 가짜 파일 두 개: 예보 파일(내용·수정 시각을 바꿔 본다) · 기상청 열쇠 ──
const ZF = 'zone_forecasts.json';
let zf = null;          // { text, mtimeMs } · null 이면 「파일 없음」
let zfReads = 0;
const realExists = fs.existsSync, realRead = fs.readFileSync, realStat = fs.statSync;
const isZf = (p) => String(p).endsWith(path.sep + ZF);
fs.existsSync = (p) => (isZf(p) ? !!zf : String(p).endsWith('api_config.json') ? true : realExists(p));
fs.statSync = (p, o) => {
  if (!isZf(p)) return realStat(p, o);
  if (!zf) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }
  return { mtimeMs: zf.mtimeMs, size: zf.text.length };
};
fs.readFileSync = (p, enc) => {
  if (isZf(p)) { if (!zf) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; } zfReads++; return zf.text; }
  if (String(p).endsWith('api_config.json')) return JSON.stringify({ KMA_HUB_KEY: 'TESTKEY' });
  return realRead(p, enc);
};

// ── 가짜 기상청(node-fetch): 부른 횟수를 세고, 답을 바꿔 볼 수 있다 ──
let kmaCalls = 0;
let kmaAnswer = () => '# tm,lon,lat,wd,ws,rn,ta\n202601010000, 129.07, 35.13, 270, 5.5, 0, 12.3\n';
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch', loaded: true,
  exports: async (url) => { kmaCalls++; await new Promise((r) => setTimeout(r, 20)); const t = kmaAnswer(url); if (t instanceof Error) throw t; return { ok: true, status: 200, text: async () => t }; },
};

function get(port, url) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: url }, (res) => {
      let b = ''; res.on('data', (c) => (b += c));
      res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch (e) { /* 그대로 둔다 */ } resolve({ status: res.statusCode, json: j, body: b }); });
    }).on('error', reject);
  });
}

(async () => {
  const log = console.log, warn = console.warn, err = console.error;
  const quiet = () => { console.log = console.warn = console.error = () => {}; };
  const loud = () => { console.log = log; console.warn = warn; console.error = err; };

  quiet();
  const express = require('express');
  const cm = require('../services/cache_manager');
  const ocean1 = require('../routes/ocean1');
  const ocean3 = require('../routes/ocean3');
  const ocean4 = require('../routes/ocean4');
  loud();
  const app = express(); app.use(ocean3); app.use(ocean4);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const port = server.address().port;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'test_ocean_point_'));

  try {
    // 실제 소해구 좌표에서 하나를 골라 그 자리로 묻는다
    const coords = JSON.parse(realRead(path.join(__dirname, '..', '..', 'client', 'zone_coords.json'), 'utf8'));
    const zid = Object.keys(coords)[0];
    const { lat, lon } = coords[zid];
    const T = '2026-01-01T00:00:00Z';   // 묻는 시각을 주소에 직접 준다 → 오늘 날짜에 기대지 않는다
    const file = (wh, ws) => JSON.stringify({ updatedAt: 'x', data: { [zid]: [{ tm: '2026010100', wh, wp: 5, waveDir: 'N', ws, windDir: 'NW' }] } });
    const q = '?lat=' + lat + '&lon=' + lon + '&time=' + encodeURIComponent(T);

    console.log('① 예보 파일 — 없을 때');
    zf = null;
    ok('파일이 없으면 null', cm.readZoneForecastsNow() === null);
    const w0 = await get(port, '/api/ocean/wave' + q);
    ok('파고: 종전 안내(아직 수집되지 않았습니다)', w0.status === 200 && w0.json.success === false && /수집되지 않았습니다/.test(w0.json.error), w0.body);
    const z0 = await get(port, '/api/ocean/zone-forecasts?time=' + encodeURIComponent(T));
    ok('전 해구: 종전 안내(데이터가 없습니다)', z0.status === 200 && z0.json.success === false, z0.body);
    const x0 = await get(port, '/api/ocean/weather' + q);
    ok('바람(시각 지정): 종전 안내', x0.status === 200 && x0.json.success === false && kmaCalls === 0, x0.body);

    console.log('① 예보 파일 — 생기면 바로, 안 바뀌면 다시 읽지 않는다');
    zf = { text: file(1.5, 7), mtimeMs: 1000 }; zfReads = 0;
    const w1 = await get(port, '/api/ocean/wave' + q);
    ok('파고: 파일이 생긴 바로 다음 요청에 값이 나온다', w1.json.success === true && w1.json.waveHeight === 1.5 && w1.json.zone === zid && w1.json.forecastTime === '2026010100', w1.body);
    const x1 = await get(port, '/api/ocean/weather' + q);
    ok('바람(시각 지정): 같은 파일에서 값이 나온다', x1.json.success === true && x1.json.windSpeed === 7 && x1.json.source === 'forecast', x1.body);
    const z1 = await get(port, '/api/ocean/zone-forecasts?time=' + encodeURIComponent(T));
    ok('전 해구: 값이 나온다', z1.json.success === true && JSON.stringify(z1.json).includes('1.5'), z1.body.slice(0, 200));
    for (let i = 0; i < 20; i++) await get(port, '/api/ocean/wave' + q);
    ok('23번을 물어도 파일은 1번만 읽었다', zfReads === 1, 'reads=' + zfReads);
    ok('같은 객체를 돌려준다(다시 풀지 않는다)', cm.readZoneForecastsNow() === cm.readZoneForecastsNow());

    console.log('① 예보 파일 — 바뀌면 바로 다음 요청부터(0초)');
    zf = { text: file(3.2, 14), mtimeMs: 2000 };
    const w2 = await get(port, '/api/ocean/wave' + q);
    const x2 = await get(port, '/api/ocean/weather' + q);
    const z2 = await get(port, '/api/ocean/zone-forecasts?time=' + encodeURIComponent(T));
    ok('파고가 새 값이다', w2.json.waveHeight === 3.2, w2.body);
    ok('바람(시각 지정)이 새 값이다', x2.json.windSpeed === 14, x2.body);
    ok('전 해구가 새 값이다', JSON.stringify(z2.json).includes('3.2') && !JSON.stringify(z2.json).includes('1.5'), z2.body.slice(0, 200));
    ok('바뀐 뒤에도 한 번만 더 읽었다', zfReads === 2, 'reads=' + zfReads);

    console.log('① 예보 파일 — 깨졌을 때');
    zf = { text: '{"data": {', mtimeMs: 3000 };
    quiet();
    const w3 = await get(port, '/api/ocean/wave' + q);
    const x3 = await get(port, '/api/ocean/weather' + q);
    loud();
    ok('파고: 종전처럼 실패(500) — 옛 값을 몰래 주지 않는다', w3.status === 500 && w3.json.success === false, w3.status + ' ' + w3.body);
    ok('바람(시각 지정): 종전처럼 실패(500)', x3.status === 500 && x3.json.success === false, x3.status + ' ' + x3.body);
    zf = { text: file(0.8, 3), mtimeMs: 4000 };
    const w4 = await get(port, '/api/ocean/wave' + q);
    ok('파일이 고쳐지면 바로 다음 요청부터 새 값', w4.status === 200 && w4.json.waveHeight === 0.8, w4.body);
    zf = null;
    const w5 = await get(port, '/api/ocean/wave' + q);
    ok('파일이 사라지면 종전 안내로 돌아간다(옛 값을 주지 않는다)', w5.json.success === false && /수집되지 않았습니다/.test(w5.json.error), w5.body);

    console.log('② 수심');
    const D = ocean1._depthCacheForTest;
    const keep = { fileMaxBytes: D.opts.fileMaxBytes, maxBytes: D.cache.opts.maxBytes };
    let seed = 12345;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };   // 정해진 순서의 난수 — 돌릴 때마다 같다
    const lines = ['# 머리말 줄', 'bad,line', ''];
    for (let i = 0; i < 3000; i++) lines.push((126 + rnd()).toFixed(5) + ',' + (34 + rnd()).toFixed(5) + ',' + (rnd() * 200).toFixed(1));
    lines.push('126.5,34.5,77.7', '126.5,34.5,88.8');   // 같은 자리 두 줄 — 먼저 나온 줄이 이긴다(종전 규칙)
    const f1 = path.join(tmp, 'lat34lat_lon126');
    fs.writeFileSync(f1, lines.join('\n'));
    D.cache.clear();
    let same = 0; const N = 200;
    for (let i = 0; i < N; i++) {
      const la = 34 + rnd(), lo = 126 + rnd();
      if (JSON.stringify(await D.find(f1, la, lo)) === JSON.stringify(await D.scan(f1, la, lo))) same++;
    }
    ok('메모리에서 찾은 답 = 파일을 훑어 찾은 답 (' + N + '곳)', same === N, same + '/' + N);
    const tie = await D.find(f1, 34.5, 126.5);
    ok('같은 거리면 먼저 나온 줄(종전 규칙)', tie.depth === 77.7 && JSON.stringify(tie) === JSON.stringify(await D.scan(f1, 34.5, 126.5)), JSON.stringify(tie));
    ok('메모리에 파일 하나가 올라갔다(점 3,002개 × 24바이트)', D.cache.stats().items === 1 && D.cache.stats().bytes === 3002 * 24, JSON.stringify(D.cache.stats()));

    D.cache.clear();
    let opens = 0; const realCreate = fs.createReadStream;
    fs.createReadStream = (...a) => { opens++; return realCreate(...a); };
    await Promise.all(Array.from({ length: 30 }, (_, i) => D.find(f1, 34.1 + i * 0.01, 126.2)));
    ok('30곳이 동시에 처음 눌러도 파일은 1번만 읽는다', opens === 1, 'opens=' + opens);
    await D.find(f1, 34.7, 126.7); await D.find(f1, 34.2, 126.9);
    ok('그다음부터는 파일을 열지 않는다', opens === 1, 'opens=' + opens);

    fs.writeFileSync(f1, '126.5,34.5,11.1\n');
    fs.utimesSync(f1, new Date(2001, 0, 1), new Date(2001, 0, 1));   // 수정 시각이 확실히 달라지게
    const after = await D.find(f1, 34.5, 126.5);
    ok('파일이 바뀌면 다시 읽어 새 값을 준다', after.depth === 11.1 && opens === 2, JSON.stringify(after) + ' opens=' + opens);

    D.opts.fileMaxBytes = 5; D.cache.clear(); opens = 0;
    const big1 = await D.find(f1, 34.5, 126.5); const big2 = await D.find(f1, 34.5, 126.5);
    ok('너무 큰 파일은 메모리에 올리지 않고 종전 방식으로 답한다', big1.depth === 11.1 && big2.depth === 11.1 && D.cache.stats().items === 0 && opens === 2, JSON.stringify(D.cache.stats()) + ' opens=' + opens);
    D.opts.fileMaxBytes = keep.fileMaxBytes;

    const f2 = path.join(tmp, 'lat35lat_lon126');
    fs.writeFileSync(f2, '# 점이 하나도 없다\n');
    ok('점이 없는 파일은 null(종전과 같다)', (await D.find(f2, 35.5, 126.5)) === null && (await D.scan(f2, 35.5, 126.5)) === null);
    let threw = false;
    await D.find(path.join(tmp, 'nope'), 1, 1).catch(() => { threw = true; });
    ok('없는 파일은 실패로 돌려준다(주소 쪽이 500 으로 답한다) · 목록에 남지 않는다', threw && D.once.size() === 0);

    D.cache.clear(); D.cache.opts.maxBytes = 24 * 3;   // 점 3개까지만
    fs.writeFileSync(f2, '126.1,35.1,1\n126.2,35.2,2\n');
    fs.writeFileSync(f1, '126.5,34.5,5\n126.6,34.6,6\n');
    await D.find(f2, 35.1, 126.1); await D.find(f1, 34.5, 126.5);
    ok('한도를 넘으면 오래 안 쓴 파일부터 버린다', D.cache.stats().items === 1 && D.cache.stats().bytes === 48, JSON.stringify(D.cache.stats()));
    ok('버려진 파일도 물으면 다시 읽어 답한다', (await D.find(f2, 35.2, 126.2)).depth === 2);
    D.cache.opts.maxBytes = keep.maxBytes; D.cache.clear();

    // 서로 다른 파일 다섯을 동시에 처음 누른다 — 메모리에 올리는 일이 겹치지 않아야 한다(올리는 동안 파일 크기의 약 3배를 쓴다)
    const five = [];
    for (let i = 0; i < 5; i++) { const f = path.join(tmp, 'lat3' + i + 'lat_lon127'); fs.writeFileSync(f, lines.join('\n')); five.push(f); }
    let open = 0, maxOpen = 0;
    fs.createReadStream = (...a) => { const st = realCreate(...a); open++; maxOpen = Math.max(maxOpen, open); st.on('end', () => { open--; }); return st; };   // 'end' = 파일을 다 읽었다
    const fiveGot = await Promise.all(five.map((f) => D.find(f, 34.5, 126.5)));
    ok('서로 다른 파일을 동시에 처음 눌러도 한 번에 한 파일씩만 올린다', maxOpen === 1 && fiveGot.every((r) => r && r.depth === 77.7) && D.cache.stats().items === 5, 'maxOpen=' + maxOpen + ' items=' + D.cache.stats().items);
    let bad = false;
    const mixed = await Promise.all([D.find(path.join(tmp, 'none1'), 1, 1).catch(() => { bad = true; return null; }), D.find(f2, 35.2, 126.2)]);
    ok('앞 파일이 실패해도 뒤 파일은 올라간다(줄이 막히지 않는다)', bad && mixed[1] && mixed[1].depth === 2, JSON.stringify(mixed));
    D.cache.clear();
    fs.createReadStream = realCreate;

    console.log('③ 바람 현재값');
    const W = ocean3._wxNowCacheForTest;
    W.cache.clear(); kmaCalls = 0;
    const now = '/api/ocean/weather?lat=35.1312&lon=129.0711';
    const many = await Promise.all(Array.from({ length: 20 }, () => get(port, now)));
    ok('20곳이 동시에 물어도 기상청에는 1번', kmaCalls === 1, 'calls=' + kmaCalls);
    ok('20곳이 같은 답을 받는다', many.every((r) => r.status === 200 && r.json.success === true && r.json.windSpeed === 5.5 && r.json.windDir === 270 && r.json.temperature === 12.3), many[0].body);
    const again = await get(port, '/api/ocean/weather?lat=35.1349&lon=129.0733');   // 같은 칸(35.13,129.07)
    ok('같은 칸을 1분 안에 또 물으면 기상청에 가지 않는다 · 답은 같다', kmaCalls === 1 && JSON.stringify(again.json) === JSON.stringify(many[0].json), 'calls=' + kmaCalls);
    await get(port, '/api/ocean/weather?lat=35.2000&lon=129.0711');
    ok('다른 칸은 따로 간다', kmaCalls === 2, 'calls=' + kmaCalls);

    kmaAnswer = () => '# tm,lon,lat,wd,ws,rn,ta\n202601010100, 129.07, 35.13, 180, 9.9, 0, 10.0\n';
    W.cache.get('35.13,129.07').at -= 61 * 1000;   // 1분 넘게 지난 것으로 만든다
    const fresh = await get(port, now);
    ok('1분이 지나면 다시 가서 새 값을 준다', kmaCalls === 3 && fresh.json.windSpeed === 9.9 && fresh.json.obsTime === '202601010100', 'calls=' + kmaCalls + ' ' + fresh.body);

    W.cache.clear(); kmaCalls = 0;
    kmaAnswer = () => '# 자료 없음\n';
    const bad1 = await get(port, now); const bad2 = await get(port, now);
    ok('해석 못 한 답은 종전 안내 그대로 · 보관하지 않는다(매번 다시 간다)', bad1.json.success === false && /파싱/.test(bad1.json.error) && bad2.json.success === false && kmaCalls === 2, 'calls=' + kmaCalls + ' ' + bad1.body);
    kmaAnswer = () => new Error('끊김');
    quiet(); const down = await get(port, now); loud();
    ok('기상청이 끊기면 종전처럼 실패(500) · 보관하지 않는다', down.status === 500 && W.cache.stats().items === 0 && W.once.size() === 0, down.status + ' ' + JSON.stringify(W.cache.stats()));
    kmaAnswer = () => '# tm,lon,lat,wd,ws,rn,ta\n202601010200, 129.07, 35.13, 90, 2.2, 0, 9.0\n';
    const back = await get(port, now);
    ok('기상청이 돌아오면 바로 새 값', back.json.success === true && back.json.windSpeed === 2.2, back.body);
  } finally {
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  console.log('\n' + pass + ' PASS / ' + fail + ' FAIL');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽었다:', e); process.exit(1); });
