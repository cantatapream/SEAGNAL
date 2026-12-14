/**
 * test_packed_body.js — 「한 번 눌러(압축해) 두고 보내기」(services/packed_body.js)와 그것을 쓰는 세 주소의 약속을 고정한다.
 *
 * [왜 있나] 2026-12-14 13시 접속 몰림 장애 뒤, 요청마다 새로 누르던 큰 응답 셋을 한 번만 눌러 두기로 했다
 *   (사용자 「좋아 모두 진행하자」 · 「특보정보 등 사용자에게 최신성이 중요한 정보는 늦으면 안돼」).
 *   눌러 둔 것이 「낡은 채로 나가는 길」이 생기면 안 된다 — 특히 첫 화면의 점검 상태.
 *
 * [무엇을 고정하나] 실제 express + 실제 compression 미들웨어를 띄우고 실제 HTTP 로 받아 본다.
 *  ① 받는 쪽이 br·gzip·압축 없음 중 무엇을 원하든 풀어 보면 같은 본문이다 · 미들웨어가 두 번 누르지 않는다
 *  ② 같은 내용을 이미 가진 쪽(If-None-Match)에는 본문 없이 304 · 내용이 다르면 200
 *  ③ 첫 화면(GET /): 점검 설정·화면 파일이 바뀌면 「바로 다음 요청」부터 새 내용 · no-store 머리말은 그대로
 *  ④ 특보구역 경계선(/api/warn-zones): 본문이 warn_zones_split.body() 와 글자까지 같다 · no-cache 그대로
 *  ⑤ 시정 한 번에(/api/vsby-smallzone/zones): 구역마다 옛 주소(?zone=)가 주는 것과 같다 ·
 *     새 수집분이 들어오면 「바로 다음 요청」부터 새 묶음 · 그때 옛 표식으로 물으면 304 가 아니라 200
 *
 * 바깥 요청 없음(자기 자신에게만 붙는다). 실제 data/ 파일은 건드리지 않는다(읽는 함수만 가짜로 바꾼다). 시각에 기대지 않는다.
 *
 * [연계] ← scripts/refactor/verify_all.sh SUITES.
 *        → services/packed_body.js · routes/health.js(_homeForTest) · routes/weather.js · services/warn_zones_split.js
 *          routes/vsby_smallzone.js · services/vsby_smallzone.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (detail ? ' — ' + detail : '')); }
}

// ── 가짜 파일: 실제 data/ 를 건드리지 않고 「파일이 이렇게 바뀌었다」를 흉내 낸다 ──
const fake = {};   // 경로 끝 글자 → 내용(문자열·Buffer). 없으면 실제 파일을 읽는다.
const realExists = fs.existsSync, realRead = fs.readFileSync;
const fakeFor = (p) => Object.keys(fake).find((tail) => String(p).endsWith(tail));
fs.existsSync = (p) => (fakeFor(p) ? true : realExists(p));
fs.readFileSync = (p, enc) => {
  const k = fakeFor(p);
  if (!k) return realRead(p, enc);
  return Buffer.isBuffer(fake[k]) ? fake[k] : (enc ? fake[k] : Buffer.from(fake[k]));
};
const setMaint = (o) => { fake['maintenance_config.json'] = JSON.stringify(o); };
const setVsby = (o) => { fake['vsby_smallzone.json.gz'] = zlib.gzipSync(Buffer.from(JSON.stringify(o))); };

process.env.VSBY_CHECK_STATE_FILE = path.join(os.tmpdir(), 'test_packed_body_vsby_check_' + process.pid + '.json');

/** 자기 서버에 GET 한다. 본문은 풀지 않은 날것(Buffer)으로 돌려준다. */
function get(port, url, headers) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: url, headers: headers || {} }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, raw: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}
/** 응답을 Content-Encoding 에 맞게 풀어 글자로 돌려준다. */
function text(r) {
  const enc = r.headers['content-encoding'];
  if (enc === 'br') return zlib.brotliDecompressSync(r.raw).toString('utf8');
  if (enc === 'gzip') return zlib.gunzipSync(r.raw).toString('utf8');
  return r.raw.toString('utf8');
}

(async () => {
  const log = console.log, warn = console.warn, err = console.error;
  const quiet = () => { console.log = console.warn = console.error = () => {}; };
  const loud = () => { console.log = log; console.warn = warn; console.error = err; };

  setMaint({ active: false, title: '', content: '', blockedFeatures: [] });
  setVsby({ fmt: 2, baseTm: '2026010100', collectedAt: '2026-01-01T00:00:00.000Z', fctTimes: ['t1', 't2', 't3'], cells: { '144-1': [10, 9, 8], '144-2': [7, null, 5], '163-2': [3, 3, 3] } });

  quiet();
  const express = require('express');
  const compression = require('compression');
  const packedBody = require('../services/packed_body');
  const health = require('../routes/health');
  // 진짜 scheduler.js 는 require 하면 수집(바깥 요청)이 시작된다 — 가짜로 끼운다(test_smallzone_forecast.js 와 같은 방법).
  require.cache[require.resolve('../scheduler')] = { id: 'scheduler', loaded: true, exports: { getStatus: () => ({}), collectProgress: { on() { }, off() { } } } };
  const weather = require('../routes/weather');
  const vsbyRoute = require('../routes/vsby_smallzone');
  const sz = require('../services/vsby_smallzone');
  const split = require('../services/warn_zones_split');
  sz.init();
  loud();

  const app = express();
  app.use(compression());   // 운영(config/server_config.js)과 같은 자리 — 눌러 둔 것을 다시 누르지 않는지 함께 본다
  const BIG = JSON.stringify({ k: '가나다'.repeat(20000) });
  let bigPacked = packedBody.pack(BIG);
  app.get('/t/big', (req, res) => packedBody.send(req, res, bigPacked, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' }));
  app.use(health); app.use(weather); app.use(vsbyRoute);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const port = server.address().port;

  try {
    console.log('① 무엇을 원하든 풀면 같은 본문');
    const br = await get(port, '/t/big', { 'Accept-Encoding': 'gzip, deflate, br' });
    const gz = await get(port, '/t/big', { 'Accept-Encoding': 'gzip' });
    const raw = await get(port, '/t/big', {});
    ok('br 을 받는 쪽에는 br', br.headers['content-encoding'] === 'br' && text(br) === BIG, br.headers['content-encoding']);
    ok('gzip 만 받는 쪽에는 gzip', gz.headers['content-encoding'] === 'gzip' && text(gz) === BIG, gz.headers['content-encoding']);
    ok('압축을 안 받는 쪽에는 원본', !raw.headers['content-encoding'] && text(raw) === BIG, String(raw.headers['content-encoding']));
    ok('보낸 크기 = 눌러 둔 크기 그대로(다시 누르지 않았다)', br.raw.length === bigPacked.br.length && gz.raw.length === bigPacked.gzip.length,
      br.raw.length + '/' + bigPacked.br.length + ' · ' + gz.raw.length + '/' + bigPacked.gzip.length);
    ok('Content-Length 가 실제 길이와 같다', Number(br.headers['content-length']) === br.raw.length && Number(raw.headers['content-length']) === raw.raw.length);
    ok('Vary: Accept-Encoding 이 붙는다(중간 저장소가 섞어 주지 않게)', /accept-encoding/i.test(br.headers.vary || ''), br.headers.vary);
    ok('세 응답의 내용 표식(ETag)이 같다', br.headers.etag && br.headers.etag === gz.headers.etag && gz.headers.etag === raw.headers.etag);

    const no = async (h) => (await get(port, '/t/big', { 'Accept-Encoding': h })).headers['content-encoding'];
    ok('받지 않겠다(q=0)는 방식으로는 보내지 않는다', (await no('gzip, br;q=0')) === 'gzip' && (await no('br, gzip;q=0')) === 'br' && (await no('br;q=0.0')) === undefined, (await no('gzip, br;q=0')) + ' ' + (await no('br, gzip;q=0')) + ' ' + (await no('br;q=0.0')));
    ok('대문자로 와도 눌러 둔 것을 쓴다', (await get(port, '/t/big', { 'Accept-Encoding': 'GZIP' })).raw.length === bigPacked.gzip.length);

    console.log('② 이미 가진 쪽에는 304');
    const same = await get(port, '/t/big', { 'Accept-Encoding': 'br', 'If-None-Match': br.headers.etag });
    ok('같은 표식으로 물으면 본문 없이 304', same.status === 304 && same.raw.length === 0, same.status + ' ' + same.raw.length);
    bigPacked = packedBody.pack(BIG + ' ');
    const changed = await get(port, '/t/big', { 'Accept-Encoding': 'br', 'If-None-Match': br.headers.etag });
    ok('내용이 바뀌면 옛 표식으로 물어도 200 과 새 본문', changed.status === 200 && text(changed) === BIG + ' ', String(changed.status));

    console.log('③ 첫 화면 — 점검 상태가 바뀌면 바로 다음 요청부터');
    const html0 = realRead(path.join(__dirname, '..', '..', 'client', 'index2.html'), 'utf8');
    const MARK = '<!--MAINTENANCE_INJECT-->';
    const home1 = await get(port, '/', { 'Accept-Encoding': 'gzip, br' });
    const t1 = text(home1);
    ok('첫 화면이 눌려서 나간다', home1.status === 200 && home1.headers['content-encoding'] === 'br', home1.status + ' ' + home1.headers['content-encoding']);
    ok('no-store 머리말은 그대로', /no-store/.test(home1.headers['cache-control'] || '') && home1.headers.pragma === 'no-cache' && home1.headers.expires === '0', home1.headers['cache-control']);
    ok('점검 꺼짐이 박혀 있다', t1.includes('window.__MAINTENANCE__ = {"active":false'), t1.slice(t1.indexOf('__MAINTENANCE__'), t1.indexOf('__MAINTENANCE__') + 60));
    ok('화면 파일의 표시 자리에만 점검 정보를 넣은 것과 글자까지 같다', html0.split(MARK).length === 2 && t1 === html0.replace(MARK, '<script>window.__MAINTENANCE__ = {"active":false,"title":"","content":"","blockedFeatures":[]};</script>'));
    const home1b = await get(port, '/', { 'Accept-Encoding': 'gzip' });
    ok('gzip 만 받는 쪽도 같은 내용', home1b.headers['content-encoding'] === 'gzip' && text(home1b) === t1);

    setMaint({ active: true, title: '점검 <중>', content: '잠시만요', blockedFeatures: ['a'] });
    quiet(); health._homeForTest.reloadMaintenance(); loud();   // 운영에서는 fs.watch 가 부른다
    const home2 = await get(port, '/', { 'Accept-Encoding': 'gzip, br' });
    const t2 = text(home2);
    ok('점검을 켜면 바로 다음 요청부터 「점검 중」이 나간다', t2.includes('window.__MAINTENANCE__ = {"active":true') && !t2.includes('{"active":false,"title":""'), t2.slice(t2.indexOf('__MAINTENANCE__'), t2.indexOf('__MAINTENANCE__') + 60));
    ok('꺾쇠는 종전처럼 바꿔서 박는다(</script> 막기)', t2.includes('\\u003C중\\u003E') && !t2.includes('점검 <중>'));
    const home2old = await get(port, '/', { 'Accept-Encoding': 'br', 'If-None-Match': home1.headers.etag });
    ok('점검 전 화면을 가진 쪽이 물어도 304 가 아니라 새 화면', home2old.status === 200 && text(home2old) === t2, String(home2old.status));

    setMaint({ active: false, title: '', content: '', blockedFeatures: [] });
    quiet(); health._homeForTest.reloadMaintenance(); loud();
    const home3 = await get(port, '/', { 'Accept-Encoding': 'br' });
    ok('점검을 끄면 바로 다음 요청부터 원래 화면', text(home3) === t1);

    fake['index2.html'] = html0.replace('<head>', '<head><!--새 배포-->');
    quiet(); health._homeForTest.reloadHtml(); loud();
    const home4 = await get(port, '/', { 'Accept-Encoding': 'br' });
    ok('화면 파일이 바뀌면 바로 다음 요청부터 새 화면', text(home4).includes('<!--새 배포-->') && text(home4).includes('window.__MAINTENANCE__ = {"active":false'));
    delete fake['index2.html'];
    quiet(); health._homeForTest.reloadHtml(); loud();

    console.log('④ 특보구역 경계선');
    const wz = await get(port, '/api/warn-zones', { 'Accept-Encoding': 'gzip, br' });
    ok('본문이 body() 와 글자까지 같다', wz.status === 200 && text(wz) === split.body(), wz.status + ' ' + wz.raw.length);
    ok('눌려서 나간다 · no-cache 그대로', wz.headers['content-encoding'] === 'br' && /no-cache/.test(wz.headers['cache-control'] || ''), wz.headers['content-encoding'] + ' ' + wz.headers['cache-control']);
    ok('JSON 으로 나간다', /application\/json/.test(wz.headers['content-type'] || ''), wz.headers['content-type']);
    const wz2 = await get(port, '/api/warn-zones', { 'Accept-Encoding': 'br', 'If-None-Match': wz.headers.etag });
    ok('다시 물으면 본문 없이 304', wz2.status === 304 && wz2.raw.length === 0, String(wz2.status));
    ok('두 번째 요청은 다시 누르지 않는다(같은 꾸러미)', split.packed() === split.packed());

    console.log('⑤ 시정 한 번에');
    const map = JSON.parse(realRead(path.join(__dirname, '..', '..', 'client', 'assets', 'zone_grid_map.json'), 'utf8'));
    const codes = Object.keys(map);
    const all1 = await get(port, '/api/vsby-smallzone/zones', { 'Accept-Encoding': 'gzip, br' });
    const j1 = JSON.parse(text(all1));
    ok('모든 특보구역이 한 응답에 있다', all1.status === 200 && j1.success === true && Object.keys(j1.zones).length === codes.length, all1.status + ' ' + Object.keys(j1.zones || {}).length + '/' + codes.length);
    let diff = 0, withCells = 0;
    for (const code of codes) {
      const one = JSON.parse(text(await get(port, '/api/vsby-smallzone?zone=' + encodeURIComponent(code), {})));
      delete one.success;
      if (JSON.stringify(one) !== JSON.stringify(j1.zones[code])) diff++;
      if (Object.keys(one.cells || {}).length) withCells++;
    }
    ok('구역마다 옛 주소(?zone=)가 주는 것과 같다', diff === 0, '다른 구역 ' + diff + '개');
    ok('(검사 자료가 실제로 값을 담고 있다)', withCells > 0 && j1.baseTm === '2026010100', 'withCells=' + withCells + ' baseTm=' + j1.baseTm);
    ok('no-cache 로 나간다(휴대폰이 혼자 믿고 쓰지 않는다)', /no-cache/.test(all1.headers['cache-control'] || ''), all1.headers['cache-control']);
    const all1b = await get(port, '/api/vsby-smallzone/zones', { 'Accept-Encoding': 'br', 'If-None-Match': all1.headers.etag });
    ok('안 바뀌었으면 본문 없이 304', all1b.status === 304 && all1b.raw.length === 0, String(all1b.status));
    ok('수집이 없었으면 다시 만들지 않는다(같은 꾸러미)', sz.getAllZonesPacked() === sz.getAllZonesPacked());

    setVsby({ fmt: 2, baseTm: '2026010103', collectedAt: '2026-01-01T03:00:00.000Z', fctTimes: ['t4', 't5', 't6'], cells: { '144-1': [1, 2, 3], '144-2': [4, 5, 6], '163-2': [7, 8, 9] } });
    quiet(); sz.init(); loud();   // 새 수집분이 들어온 것과 같다(_cache 가 새 객체로 바뀐다)
    const all2 = await get(port, '/api/vsby-smallzone/zones', { 'Accept-Encoding': 'br', 'If-None-Match': all1.headers.etag });
    const j2 = all2.status === 200 ? JSON.parse(text(all2)) : {};
    ok('새 수집분이 들어오면 옛 표식으로 물어도 200', all2.status === 200, String(all2.status));
    ok('바로 다음 요청부터 새 묶음이다', j2.baseTm === '2026010103' && JSON.stringify(j2.zones) !== JSON.stringify(j1.zones), String(j2.baseTm));
    const z = codes.find((c) => (map[c].smallZones || []).includes('144-1'));
    fake['zone_grid_map.json'] = '{ 깨진 매핑';
    setVsby({ fmt: 2, baseTm: '2026010106', collectedAt: 'x', fctTimes: ['t7'], cells: { '144-1': [1] } });
    quiet(); sz.init(); loud();
    const broken = await get(port, '/api/vsby-smallzone/zones', { 'Accept-Encoding': 'br' });
    const one = await get(port, '/api/vsby-smallzone?zone=' + codes[0], {});
    ok('매핑 파일을 못 읽으면 옛 주소와 같은 모양으로 답한다(200 · success:false → 화면은 「자료 없음」)', broken.status === 200 && text(broken) === text(one) && JSON.parse(text(broken)).success === false, broken.status + ' ' + text(broken) + ' / ' + text(one));
    delete fake['zone_grid_map.json'];
    ok('값도 새것이다', z && j2.zones[z].cells['144-1'][0].v === 1 && j2.zones[z].cells['144-1'][0].t === 't4', z ? JSON.stringify(j2.zones[z].cells['144-1'][0]) : '구역 없음');
  } finally {
    server.close();
    try { fs.unlinkSync(process.env.VSBY_CHECK_STATE_FILE); } catch (e) { /* 없으면 그만 */ }
  }

  console.log('\n' + pass + ' PASS / ' + fail + ' FAIL');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽었다:', e); process.exit(1); });
