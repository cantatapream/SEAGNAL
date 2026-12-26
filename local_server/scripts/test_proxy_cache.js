/**
 * test_proxy_cache.js — 기상청 것을 대신 받아 주는 두 주소가 「한 번 받은 것을 잠깐 들고 있어도」 예전보다 늦지 않은지 고정한다.
 *   · /api/kma-png-proxy      (천기·시정예측 그림)
 *   · /api/marine-chart/list  (해상일기도 목록)
 *
 * [왜 있나] 2026-12-14 13시 접속 몰림 장애 뒤, 사람마다 기상청에 새로 받아 오던 것을 서버 메모리에 잠깐 두기로 했다
 *   (사용자 「좋아 모두 진행하자」 · 「최신성이 중요한 정보는 늦으면 안돼」).
 *   예전에도 브라우저가 그림 1시간·목록 1분을 들고 있었다. 서버가 또 들고 있으면 그만큼 더 늦어질 수 있으므로,
 *   서버가 들고 있던 시간만큼 브라우저 보관 시간(max-age)을 줄여 보낸다 — 합쳐서 예전과 같아야 한다.
 *
 * [무엇을 고정하나]
 *  ① 같은 것을 동시에 여럿이 달라고 해도 기상청에는 한 번만 간다 · 모두 같은 내용을 받는다
 *  ② 한 번 받은 것은 보관 시간 안에 다시 달라고 해도 기상청에 가지 않는다 · 내용·머리말은 그대로
 *  ③ 다른 것(주소·조건이 다르다)은 따로 받는다
 *  ④ 브라우저 보관 시간 = 「원래 시간 − 서버가 들고 있던 시간」 (합쳐서 예전과 같다)
 *  ⑤ 보관 시간이 지나면 다시 받는다(새 내용이 나간다)
 *  ⑥ 실패(기상청 오류·끊김)와 빈 응답·목록이 아닌 응답은 보관하지 않는다 — 다음 요청은 다시 간다 · 답하는 모양은 종전과 같다
 *  ⑦ 허용하지 않는 주소·조건은 종전처럼 400 이고 기상청에 가지 않는다
 *  ⑧ 그림 창고는 한도를 넘으면 오래 안 쓴 것부터 버린다
 *  ⑨ 그림은 「온전한 PNG」이고 주소가 깨끗할 때만 보관한다 — 기상청이 오류 안내문·잘린 그림을 성공(200)으로 주어도
 *     그것이 1시간 동안 모든 사람에게 나가지 않는다(예전처럼 그 한 번만 그대로 전한다) · 물음표 꼬리를 바꿔 창고를 채울 수 없다
 *
 * 바깥 요청 없음(가짜 fetch · 자기 자신에게만 붙는다). 시각에 기대지 않는다(받은 시각을 직접 과거로 돌려서 잰다).
 *
 * [연계] ← scripts/refactor/verify_all.sh SUITES.
 *        → routes/weather.js(_kmaPngCacheForTest · _isWholePng) · routes/marine_chart.js(_listCacheForTest) · services/mem_cache.js
 */
const http = require('http');

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (detail ? ' — ' + detail : '')); }
}

function get(port, url) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: url }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, raw: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}
/** 온전한 PNG 꼴의 가짜 그림(머리 서명 8바이트 + fill + 꼬리 IEND 조각). 전체 길이 len. */
function png(len, fill) {
  const b = Buffer.alloc(len, fill);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]).copy(b, len - 12);
  return b;
}
// 가짜 기상청(node-fetch): 그림(marine.kma.go.kr)과 목록(www.weather.go.kr)을 주소로 갈라 아래의 가짜에게 넘긴다.
let pngFetch = null, listFetch = null;
require.cache[require.resolve('node-fetch')] = {
  id: 'node-fetch', loaded: true,
  exports: (url, opts) => (String(url).startsWith('https://marine.kma.go.kr') ? pngFetch : listFetch)(url, opts),
};
const maxAge = (r) => { const m = /max-age=(\d+)/.exec(r.headers['cache-control'] || ''); return m ? Number(m[1]) : null; };

(async () => {
  const log = console.log, warn = console.warn, err = console.error;
  const quiet = () => { console.log = console.warn = console.error = () => {}; };
  const loud = () => { console.log = log; console.warn = warn; console.error = err; };

  quiet();
  const express = require('express');
  const compression = require('compression');
  // 진짜 scheduler.js 는 require 하면 수집(바깥 요청)이 시작된다 — 가짜로 끼운다(test_smallzone_forecast.js 와 같은 방법).
  require.cache[require.resolve('../scheduler')] = { id: 'scheduler', loaded: true, exports: { getStatus: () => ({}), collectProgress: { on() { }, off() { } } } };
  const weather = require('../routes/weather');
  const chart = require('../routes/marine_chart');
  loud();
  const app = express(); app.use(compression()); app.use(weather); app.use(chart);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const port = server.address().port;

  try {
    // ───────────────────────── 그림 ─────────────────────────
    const P = weather._kmaPngCacheForTest;
    const keepMax = P.cache.opts.maxBytes;
    let calls = 0, lastUrl = '', lastOpts = null;
    let upstream = () => ({ ok: true, status: 200, buffer: async () => png(1000, 7) });
    pngFetch = async (url, opts) => { calls++; lastUrl = url; lastOpts = opts; await new Promise((r) => setTimeout(r, 20)); const u = upstream(url); if (u instanceof Error) throw u; return u; };
    const A = '/resources/fct/shrt_gemd_img/202601/01/00/DFS_SHRT_GRD_GEMD_HR13_POP_H001.png';
    const B = '/resources/mdl/khope/mvis/img/202601/01/KHOPE_KIM_RDPS_2026010100_VIS_31.png';
    const u = (p) => '/api/kma-png-proxy?path=' + encodeURIComponent(p);

    console.log('그림 ① 동시에 여럿');
    P.cache.clear();
    const many = await Promise.all(Array.from({ length: 30 }, () => get(port, u(A))));
    ok('30곳이 동시에 달라고 해도 기상청에는 1번', calls === 1, 'calls=' + calls);
    ok('30곳이 같은 그림을 받는다', many.every((r) => r.status === 200 && r.raw.equals(png(1000, 7))));
    ok('기상청 주소·시간 제한은 종전과 같다 · 한 장 5MB 까지만 받는다', lastUrl === 'https://marine.kma.go.kr' + A && lastOpts.timeout === 20000 && lastOpts.size === 5 * 1024 * 1024, lastUrl);
    ok('머리말은 종전과 같다(PNG · 어디서나 읽기 허용) · 누르지 않는다', many[0].headers['content-type'] === 'image/png' && many[0].headers['access-control-allow-origin'] === '*' && !many[0].headers['content-encoding'], JSON.stringify(many[0].headers));

    console.log('그림 ②③ 다시 달라고 하면 · 다른 그림');
    const again = await get(port, u(A));
    ok('같은 그림을 또 달라고 해도 기상청에 가지 않는다 · 내용 그대로', calls === 1 && again.raw.equals(many[0].raw), 'calls=' + calls);
    await get(port, u(B));
    ok('다른 그림은 따로 받는다', calls === 2, 'calls=' + calls);

    console.log('그림 ④ 브라우저 보관 시간 = 1시간 − 서버가 들고 있던 시간');
    ok('방금 받은 그림은 약 1시간', maxAge(again) > 3590 && maxAge(again) <= 3600, String(maxAge(again)));
    P.cache.get(A).at -= 50 * 60 * 1000;   // 50분 전에 받은 것으로 만든다
    const old = await get(port, u(A));
    ok('50분 들고 있던 그림은 약 10분만 더 쓰라고 한다(합쳐서 1시간)', calls === 2 && maxAge(old) > 590 && maxAge(old) <= 600, String(maxAge(old)));

    console.log('그림 ⑤ 1시간이 지나면');
    upstream = () => ({ ok: true, status: 200, buffer: async () => png(500, 9) });
    P.cache.get(A).at -= 11 * 60 * 1000;   // 합쳐 61분
    const renew = await get(port, u(A));
    ok('다시 받아 새 그림을 준다', calls === 3 && renew.raw.equals(png(500, 9)) && maxAge(renew) > 3590, 'calls=' + calls + ' len=' + renew.raw.length);

    console.log('그림 ⑥ 실패·빈 응답은 보관하지 않는다');
    P.cache.clear(); calls = 0;
    upstream = () => ({ ok: false, status: 404, buffer: async () => Buffer.alloc(0) });
    const e1 = await get(port, u(A)); const e2 = await get(port, u(A));
    ok('기상청 오류는 종전처럼 502 「upstream 404」 · 매번 다시 간다', e1.status === 502 && e1.raw.toString() === 'upstream 404' && e2.status === 502 && calls === 2, e1.status + ' ' + e1.raw.toString() + ' calls=' + calls);
    upstream = () => new Error('끊김');
    quiet(); const e3 = await get(port, u(A)); loud();
    ok('끊기면 종전처럼 500 「proxy error」', e3.status === 500 && e3.raw.toString() === 'proxy error', e3.status + ' ' + e3.raw.toString());
    upstream = () => ({ ok: true, status: 200, buffer: async () => Buffer.alloc(0) });
    await get(port, u(A)); await get(port, u(A));
    ok('빈 응답은 보관하지 않는다', P.cache.stats().items === 0 && P.once.size() === 0, JSON.stringify(P.cache.stats()));
    upstream = () => ({ ok: true, status: 200, buffer: async () => png(1000, 5) });
    const back = await get(port, u(A));
    ok('기상청이 돌아오면 바로 받아 준다', back.status === 200 && back.raw.equals(png(1000, 5)));

    console.log('그림 ⑦ 허용하지 않는 주소');
    calls = 0;
    const bad = await get(port, u('/etc/passwd'));
    const bad2 = await get(port, '/api/kma-png-proxy');
    ok('종전처럼 400 이고 기상청에 가지 않는다', bad.status === 400 && bad2.status === 400 && calls === 0, bad.status + ' ' + bad2.status);

    console.log('그림 ⑧ 한도');
    const C = '/resources/fct/shrt_gemd_img/202601/01/00/DFS_SHRT_GRD_GEMD_HR13_SKY_H001.png';
    P.cache.clear(); P.cache.opts.maxBytes = 2500;   // 1,000바이트 그림 2장까지
    await get(port, u(A)); await get(port, u(B)); await get(port, u(C));   // 셋째가 들어오면 가장 오래 안 쓴 A 가 나간다
    ok('한도를 넘으면 오래 안 쓴 것부터 버린다', P.cache.stats().items === 2 && P.cache.get(A) === null && P.cache.get(B) !== null, JSON.stringify(P.cache.stats()));
    P.cache.opts.maxBytes = keepMax; P.cache.clear();

    console.log('그림 ⑨ 온전한 PNG · 깨끗한 주소만 보관');
    calls = 0;
    upstream = () => ({ ok: true, status: 200, buffer: async () => Buffer.from('<html><body>502 Bad Gateway — 잠시 후 다시 시도하십시오</body></html>') });
    const h1 = await get(port, u(A));
    ok('오류 안내문(200)은 예전처럼 그 한 번만 그대로 전한다', h1.status === 200 && /502 Bad Gateway/.test(h1.raw.toString()), h1.status + ' ' + h1.raw.toString().slice(0, 30));
    ok('…보관하지 않는다', P.cache.stats().items === 0, JSON.stringify(P.cache.stats()));
    upstream = () => ({ ok: true, status: 200, buffer: async () => png(1000, 3) });
    const h2 = await get(port, u(A));
    ok('★기상청이 정상으로 돌아오면 바로 다음 요청부터 진짜 그림이 나간다(안내문이 1시간 남지 않는다)', calls === 2 && h2.raw.equals(png(1000, 3)), 'calls=' + calls);
    P.cache.clear(); calls = 0;
    upstream = () => ({ ok: true, status: 200, buffer: async () => png(1000, 3).subarray(0, 600) });   // 받다가 잘린 그림
    await get(port, u(A)); await get(port, u(A));
    ok('잘린 그림은 보관하지 않는다(매번 다시 받는다)', P.cache.stats().items === 0 && calls === 2, 'items=' + P.cache.stats().items + ' calls=' + calls);
    upstream = () => ({ ok: true, status: 200, buffer: async () => png(1000, 3) });
    calls = 0;
    for (let i = 0; i < 5; i++) await get(port, u(A + '?x=' + i));
    ok('물음표 꼬리를 바꿔 붙인 주소는 예전처럼 전하되 보관하지 않는다(창고를 채워 진짜 그림을 밀어낼 수 없다)', calls === 5 && P.cache.stats().items === 0, 'calls=' + calls + ' items=' + P.cache.stats().items);
    P.cache.clear();

    // ───────────────────────── 목록 ─────────────────────────
    const L = chart._listCacheForTest;
    let lcalls = 0, lurl = '', lopts = null;
    let listUp = () => ({ ok: true, status: 200, json: async () => [{ name: 'a', tm: '2026010100', url: '/w/x.gif' }, { name: 'b', tm: '2026010103', url: 'https://other/y.gif' }] });
    listFetch = async (url, opts) => { lcalls++; lurl = url; lopts = opts; await new Promise((r) => setTimeout(r, 20)); const x = listUp(url); if (x instanceof Error) throw x; return x; };
    const Q = '/api/marine-chart/list?type=R3&data=kim_rww3_wave_ft03_pa4_';

    console.log('목록 ① 동시에 여럿');
    L.cache.clear();
    const lm = await Promise.all(Array.from({ length: 20 }, () => get(port, Q)));
    ok('20곳이 동시에 달라고 해도 기상청에는 1번', lcalls === 1, 'calls=' + lcalls);
    const j = JSON.parse(lm[0].raw.toString());
    ok('20곳이 같은 목록을 받는다 · 그림 주소는 종전처럼 기상청 주소를 붙여 준다', lm.every((r) => r.status === 200 && r.raw.equals(lm[0].raw)) && j.length === 2 && j[0].url === 'https://www.weather.go.kr/w/x.gif' && j[1].url === 'https://other/y.gif', lm[0].raw.toString());
    ok('기상청에 보내는 주소·머리말은 종전과 같다', /ocean-wave\.do\?type=R3&data=kim_rww3_wave_ft03_pa4_&unit=km%2Fh&leaflet=0&kmap=0$/.test(lurl) && lopts.timeout === 8000 && lopts.headers['X-Requested-With'] === 'XMLHttpRequest' && /wave-model\.do$/.test(lopts.headers.Referer), lurl);

    console.log('목록 ②③ 다시 달라고 하면 · 다른 조건');
    const l2 = await get(port, Q);
    ok('같은 목록을 1분 안에 또 달라고 해도 기상청에 가지 않는다', lcalls === 1 && l2.raw.equals(lm[0].raw), 'calls=' + lcalls);
    await get(port, '/api/marine-chart/list?type=G6&data=kim_rww3_wave_ft03_pa4_');
    await get(port, '/api/marine-chart/list?type=S&data=abc&cat=surge');
    await get(port, '/api/marine-chart/list?type=S&data=abc&cat=current');   // surge 와 기상청 주소·조건이 같아도 Referer 가 다르다 → 따로
    ok('조건·카테고리가 다르면 따로 받는다', lcalls === 4, 'calls=' + lcalls);

    console.log('목록 ④ 브라우저 보관 시간 = 1분 − 서버가 들고 있던 시간');
    ok('방금 받은 목록은 약 1분', maxAge(l2) > 55 && maxAge(l2) <= 60, String(maxAge(l2)));
    const keyR3 = 'wave?type=R3&data=kim_rww3_wave_ft03_pa4_&unit=km%2Fh&leaflet=0&kmap=0';
    ok('(검사가 보는 열쇠가 실제 열쇠다)', L.cache.get(keyR3) !== null);
    L.cache.get(keyR3).at -= 40 * 1000;
    const l3 = await get(port, Q);
    ok('40초 들고 있던 목록은 약 20초만 더 쓰라고 한다(합쳐서 1분)', lcalls === 4 && maxAge(l3) > 15 && maxAge(l3) <= 20, String(maxAge(l3)));

    console.log('목록 ⑤ 1분이 지나면');
    listUp = () => ({ ok: true, status: 200, json: async () => [{ name: 'new', tm: '2026010106', url: '/w/z.gif' }] });
    L.cache.get(keyR3).at -= 21 * 1000;   // 합쳐 61초
    const l4 = await get(port, Q);
    ok('다시 받아 새 목록을 준다(새 일기도가 보인다)', lcalls === 5 && JSON.parse(l4.raw.toString())[0].name === 'new', 'calls=' + lcalls + ' ' + l4.raw.toString());

    console.log('목록 ⑥ 실패·목록이 아닌 응답은 보관하지 않는다');
    L.cache.clear(); lcalls = 0;
    listUp = () => ({ ok: false, status: 503, json: async () => ({}) });
    const le1 = await get(port, Q); const le2 = await get(port, Q);
    ok('기상청 오류는 종전처럼 502 · 매번 다시 간다', le1.status === 502 && JSON.parse(le1.raw.toString()).error === 'upstream 503' && le2.status === 502 && lcalls === 2, le1.status + ' ' + le1.raw.toString());
    listUp = () => new Error('끊김');
    const le3 = await get(port, Q);
    ok('끊기면 종전처럼 500 과 까닭', le3.status === 500 && JSON.parse(le3.raw.toString()).error === '끊김', le3.status + ' ' + le3.raw.toString());
    listUp = () => ({ ok: true, status: 200, json: async () => ({ message: '점검 중' }) });
    const lo1 = await get(port, Q); await get(port, Q);
    ok('목록이 아닌 응답은 종전처럼 그대로 전하되 보관하지 않는다', lo1.status === 200 && JSON.parse(lo1.raw.toString()).message === '점검 중' && L.cache.stats().items === 0 && lcalls === 5, 'items=' + L.cache.stats().items + ' calls=' + lcalls);
    listUp = () => ({ ok: true, status: 200, json: async () => [] });
    const lz1 = await get(port, Q); await get(port, Q);
    ok('빈 목록은 그대로 전하되 보관하지 않는다(종전처럼 매번 다시 간다)', lz1.status === 200 && lz1.raw.toString() === '[]' && L.cache.stats().items === 0 && lcalls === 7, 'items=' + L.cache.stats().items + ' calls=' + lcalls + ' ' + lz1.raw.toString());
    ok('끝난 일은 목록에 남지 않는다', L.once.size() === 0);

    console.log('목록 ⑦ 허용하지 않는 조건');
    lcalls = 0;
    const lb = await get(port, '/api/marine-chart/list?type=ZZ&data=abc');
    const lb2 = await get(port, '/api/marine-chart/list?type=R3&data=a%20b');
    ok('종전처럼 400 이고 기상청에 가지 않는다', lb.status === 400 && lb2.status === 400 && lcalls === 0, lb.status + ' ' + lb2.status);
  } finally {
    server.close();
  }

  console.log('\n' + pass + ' PASS / ' + fail + ' FAIL');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽었다:', e); process.exit(1); });
