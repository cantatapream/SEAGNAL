/**
 * test_ocean_point_cache.js — 지도에서 한 점을 눌렀을 때 쓰는 자료(바람·파고 예보 · 바람 현재값)를
 *   메모리에서 꺼내도 「예전과 같은 답 · 늦지 않은 답」인지 고정한다.
 *
 * [왜 있나] 2026-12-14 13시 접속 몰림 장애 뒤, 요청마다 파일을 다시 읽거나 기상청에 다시 묻던 곳을 메모리에서
 *   꺼내도록 바꿨다(사용자 「좋아 모두 진행하자」 · 「최신성이 중요한 정보는 늦으면 안돼」).
 *
 * [무엇을 고정하나]
 *  ① 예보 파일(zone_forecasts.json): 안 바뀌었으면 다시 읽지 않는다 · 바뀌면 「바로 다음 요청」부터 새 값(0초) ·
 *     파일이 없으면 종전 안내 · 파일이 깨졌으면 종전처럼 실패(500)이고 옛 값을 몰래 주지 않는다 · 고쳐지면 바로 새 값
 *     — /api/ocean/wave · /api/ocean/zone-forecasts · /api/ocean/weather?time= 세 주소 모두
 *  (수심은 넣지 않았다 — 운영의 수심 파일이 수백 MB 라 메모리에 둘 수 없다. 사용자 2026-12-14 「수심은 캐싱하기 힘들거야」)
 *  ② 바람 현재값: 같은 칸(약 1km)을 1분 안에 또 물으면 기상청에 가지 않는다 · 동시에 여럿이 물어도 한 번 ·
 *     1분이 지나면 다시 간다 · 다른 칸은 따로 간다 · 실패는 보관하지 않는다
 *
 * 바깥 요청 없음(가짜 fetch · 자기 자신에게만 붙는다). 실제 data/ 는 건드리지 않는다(읽는 함수만 가짜). 시각에 기대지 않는다.
 *
 * [연계] ← scripts/refactor/verify_all.sh SUITES.
 *        → services/cache_manager.js(readZoneForecastsNow) · routes/ocean4.js · routes/ocean3.js(_wxNowCacheForTest)
 *          services/mem_cache.js
 */
const fs = require('fs');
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
let kmaOpts = null;   // 마지막 호출에 준 옵션(끊는 시간 확인용)
let kmaAnswer = () => '# tm,lon,lat,wd,ws,rn,ta\n202601010000, 129.07, 35.13, 270, 5.5, 0, 12.3\n';
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch', loaded: true,
  exports: async (url, opts) => { kmaCalls++; kmaOpts = opts || null; await new Promise((r) => setTimeout(r, 20)); const t = kmaAnswer(url); if (t instanceof Error) throw t; return { ok: true, status: 200, text: async () => t }; },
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
  const ocean3 = require('../routes/ocean3');
  const ocean4 = require('../routes/ocean4');
  loud();
  const app = express(); app.use(ocean3); app.use(ocean4);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const port = server.address().port;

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

    console.log('② 바람 현재값');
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
    ok('기상청 호출에 끊는 시간이 걸려 있다(답 없이 붙들려도 같은 칸의 요청이 끝없이 묶이지 않는다)', !!kmaOpts && kmaOpts.timeout > 0 && kmaOpts.timeout <= 30000, JSON.stringify(kmaOpts));
    kmaAnswer = () => '# tm,lon,lat,wd,ws,rn,ta\n202601010200, 129.07, 35.13, 90, 2.2, 0, 9.0\n';
    const back = await get(port, now);
    ok('기상청이 돌아오면 바로 새 값', back.json.success === true && back.json.windSpeed === 2.2, back.body);
  } finally {
    server.close();
  }

  console.log('\n' + pass + ' PASS / ' + fail + ' FAIL');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽었다:', e); process.exit(1); });
