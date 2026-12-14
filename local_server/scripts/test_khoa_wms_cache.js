/**
 * test_khoa_wms_cache.js — 지도 타일 임시 저장(/api/ocean/khoa-wms)이 약속대로 움직이는지 고정한다.
 *
 * [왜 있나] 2026-12-14 13시, 특보 푸시 뒤 수백 명이 한꺼번에 앱을 열어 서버가 느려졌다.
 *   종전에는 타일 한 장을 볼 때마다 상류(해양조사원)에 새로 받았다. 이제 받은 타일을 메모리에 두고
 *   같은 타일은 다시 받지 않는다. 그 약속 여섯 가지를 여기서 지킨다.
 *
 * [무엇을 고정하나]
 *  ① 같은 타일을 여럿이 동시에 요청해도 상류에는 한 번만 간다
 *  ② 한 번 받은 타일은 다시 요청해도 상류에 가지 않는다 · 내용은 그대로다
 *  ③ 다른 타일(BBOX·layer 가 다르다)은 따로 받는다
 *  ④ 보관 시간이 지나면 다시 받는다
 *  ⑤ 한도를 넘으면 가장 오래 안 쓴 것부터 버린다
 *  ⑥ 실패(상류 오류·끊김)는 저장하지 않는다 — 다음 요청은 상류에 다시 간다
 *
 * 실제 라우트 본체를 가짜 fetch 로 돌린다. 바깥 요청은 없다. 시각에 기대지 않는다(보관 시간을 줄여서 잰다).
 *
 * [연계] ← scripts/refactor/verify_all.sh SUITES.
 *        → local_server/routes/ocean1.js (_khoaWmsGet · _khoaWmsPut · router._khoaWmsCacheForTest)
 */
let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (detail ? ' — ' + detail : '')); }
}

(async () => {
  const quiet = (fn) => { const e = console.error, l = console.log, w = console.warn; console.error = console.log = console.warn = () => {}; try { return fn(); } finally { console.error = e; console.log = l; console.warn = w; } };
  const router = quiet(() => require('../routes/ocean1'));
  const layer = router.stack.find((x) => x.route && x.route.path === '/api/ocean/khoa-wms');
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
  const T = router._khoaWmsCacheForTest;
  const keep = { maxBytes: T.opts.maxBytes, ttlMs: T.opts.ttlMs };

  let calls = 0;
  let upstream = async () => ({ ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => Buffer.alloc(1000, 7) });
  const realFetch = global.fetch, realErr = console.error;
  global.fetch = async (url) => { calls++; await new Promise((r) => setTimeout(r, 20)); return upstream(url); };
  console.error = () => {};

  /** 중계 본체를 한 번 부른다. 예: await get('1,2,3,4') → { status: 200, body: <Buffer>, type: 'image/png' } */
  const get = (bbox, lyr) => new Promise((resolve) => {
    const res = { _s: 200, _h: {}, status(c) { this._s = c; return this; }, set(k, v) { this._h[k] = v; return this; },
      send(b) { resolve({ status: this._s, body: b, type: this._h['Content-Type'] }); return this; } };
    handler({ query: { layer: lyr || 'BASEMAP_RLTM3857', REQUEST: 'GetMap', BBOX: bbox }, headers: {} }, res);
  });

  console.log('\n── 지도 타일 임시 저장 ──');

  // ① 동시 50건 → 상류 1번
  T.clear(); calls = 0;
  const many = await Promise.all(Array.from({ length: 50 }, () => get('1,1,2,2')));
  ok('① 같은 타일 동시 50건 — 상류에는 1번만 간다', calls === 1 && many.every((m) => m.status === 200 && m.body.length === 1000), 'calls=' + calls);
  ok('① 받는 중 목록이 비워진다', T.stats().inflight === 0, JSON.stringify(T.stats()));

  // ② 다시 요청 → 상류 0번
  calls = 0;
  const again = await get('1,1,2,2');
  ok('② 한 번 받은 타일은 상류에 다시 가지 않는다', calls === 0 && again.status === 200 && again.type === 'image/png' && again.body.equals(many[0].body), 'calls=' + calls);

  // ③ 다른 타일은 따로
  calls = 0;
  await get('3,3,4,4'); await get('1,1,2,2', 'BASEMAP_RLTMCOAST3857');
  ok('③ BBOX 나 layer 가 다르면 따로 받는다', calls === 2 && T.stats().tiles === 3, 'calls=' + calls + ' ' + JSON.stringify(T.stats()));

  // ④ 보관 시간이 지나면 다시 받는다
  T.clear(); calls = 0; T.opts.ttlMs = 30;
  await get('1,1,2,2');
  await new Promise((r) => setTimeout(r, 60));
  await get('1,1,2,2');
  ok('④ 보관 시간이 지나면 다시 받는다', calls === 2 && T.stats().tiles === 1 && T.stats().bytes === 1000, 'calls=' + calls + ' ' + JSON.stringify(T.stats()));
  T.opts.ttlMs = keep.ttlMs;

  // ⑤ 한도(2,500B = 2장)를 넘으면 가장 오래 안 쓴 것부터 버린다
  T.clear(); calls = 0; T.opts.maxBytes = 2500;
  await get('a'); await get('b');
  await get('a');            // a 를 방금 썼다 → 가장 오래 안 쓴 것은 b
  await get('c');            // 3장째 → b 가 나간다
  ok('⑤ 한도를 넘지 않는다', T.stats().tiles === 2 && T.stats().bytes === 2000, JSON.stringify(T.stats()));
  calls = 0; await get('a'); await get('c');
  ok('⑤ 방금 쓴 것(a)과 새로 들어온 것(c)은 남는다', calls === 0, 'calls=' + calls);
  calls = 0; await get('b');
  ok('⑤ 가장 오래 안 쓴 것(b)이 버려져 다시 받는다', calls === 1, 'calls=' + calls);
  T.opts.maxBytes = keep.maxBytes;

  // ⑥ 실패는 저장하지 않는다
  T.clear(); calls = 0;
  upstream = async () => ({ ok: false, status: 503, headers: { get: () => 'text/html' }, arrayBuffer: async () => Buffer.alloc(0) });
  const bad = await Promise.all([get('1,1,2,2'), get('1,1,2,2')]);
  ok('⑥ 상류 오류(503)는 그 상태코드로 돌려주고 저장하지 않는다', bad.every((b) => b.status === 503) && T.stats().tiles === 0 && T.stats().inflight === 0, bad.map((b) => b.status).join(',') + ' ' + JSON.stringify(T.stats()));
  upstream = async () => { throw new Error('무언가 잘못됐다'); };
  const thrown = await Promise.all([get('5,5,6,6'), get('5,5,6,6')]);
  ok('⑥ 상류가 끊기면 함께 기다리던 요청도 500 을 받고 저장하지 않는다', thrown.every((b) => b.status === 500 && /^proxy error: /.test(String(b.body))) && T.stats().tiles === 0 && T.stats().inflight === 0, thrown.map((b) => b.status + ':' + b.body).join(' | '));
  upstream = async () => ({ ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => Buffer.alloc(1000, 7) });
  calls = 0;
  const healed = await get('5,5,6,6');
  ok('⑥ 실패 뒤 다음 요청은 상류에 다시 가서 받는다', calls === 1 && healed.status === 200, 'calls=' + calls);

  global.fetch = realFetch; console.error = realErr; T.clear();
  console.log(`\n  ${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
