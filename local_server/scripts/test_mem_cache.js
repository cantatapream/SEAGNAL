/**
 * test_mem_cache.js — 메모리 창고(services/mem_cache.js)의 약속을 고정한다.
 *
 * [왜 있나] 2026-12-14 13시 접속 몰림 장애 뒤, 기상청 예보 그림·해상일기도 목록·수심 파일·바람 현재값을
 *   서버 메모리에 잠깐 두기로 했다(사용자 「좋아 모두 진행하자」). 네 곳이 이 창고 하나를 함께 쓴다.
 *   창고가 약속과 다르게 움직이면 네 곳이 한꺼번에 틀린다.
 *
 * [무엇을 고정하나]
 *  ① 넣은 것은 그대로 나온다 · 없는 것은 null
 *  ② 보관 시간이 지나면 없다고 답한다(= 다시 받게 된다) · 지나기 전에는 준다
 *  ③ 보관 시간 0 은 「시간으로는 버리지 않는다」
 *  ④ 한도를 넘으면 가장 오래 안 쓴 것부터 버린다 · 방금 꺼내 쓴 것은 남는다
 *  ⑤ 한도보다 큰 한 개는 넣지 않는다 · 같은 열쇠로 다시 넣으면 크기를 두 번 세지 않는다
 *  ⑥ 같은 열쇠의 일을 동시에 여럿이 시켜도 한 번만 돈다 · 끝나면(성공·실패 모두) 다음은 새로 돈다
 *
 * 바깥 요청 없음. 시각에 기대지 않는다(받은 시각을 직접 과거로 돌려서 잰다).
 *
 * [연계] ← scripts/refactor/verify_all.sh SUITES. → local_server/services/mem_cache.js
 */
let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (detail ? ' — ' + detail : '')); }
}

(async () => {
  const { createMemCache, createOnce } = require('../services/mem_cache');

  console.log('① 넣고 꺼내기');
  let c = createMemCache({ maxBytes: 100, ttlMs: 60000 });
  c.put('a', 'A', 10);
  ok('넣은 것이 그대로 나온다', c.get('a') && c.get('a').value === 'A');
  ok('없는 것은 null', c.get('zz') === null);
  ok('개수·크기를 센다', c.stats().items === 1 && c.stats().bytes === 10, JSON.stringify(c.stats()));

  console.log('② 보관 시간');
  c.get('a').at -= 59000;
  ok('보관 시간 전에는 준다', c.get('a') !== null);
  c.get('a').at -= 2000;   // 합쳐 61초 전에 받은 것이 된다
  ok('보관 시간이 지나면 없다고 답한다', c.get('a') === null);
  ok('버린 만큼 크기도 줄었다', c.stats().items === 0 && c.stats().bytes === 0, JSON.stringify(c.stats()));

  console.log('③ 보관 시간 0 = 시간으로는 버리지 않는다');
  c = createMemCache({ maxBytes: 100, ttlMs: 0 });
  c.put('a', 'A', 10);
  c.get('a').at -= 10 * 365 * 24 * 3600 * 1000;
  ok('10년 전에 받은 것도 준다', c.get('a') !== null);

  console.log('④ 한도를 넘으면 가장 오래 안 쓴 것부터');
  c = createMemCache({ maxBytes: 30, ttlMs: 0 });
  c.put('a', 1, 10); c.put('b', 2, 10); c.put('c', 3, 10);
  c.get('a');                // a 를 방금 썼다 → 가장 오래 안 쓴 것은 b
  c.put('d', 4, 10);
  ok('가장 오래 안 쓴 b 가 버려졌다', c.get('b') === null);
  ok('방금 쓴 a 와 나머지는 남았다', c.get('a') && c.get('c') && c.get('d'));
  ok('크기는 한도 안', c.stats().bytes === 30, JSON.stringify(c.stats()));

  console.log('⑤ 큰 것·같은 열쇠');
  c.put('huge', 9, 31);
  ok('한도보다 큰 한 개는 넣지 않는다(다른 것은 그대로)', c.get('huge') === null && c.stats().items === 3);
  c.put('c', 99, 31);
  ok('같은 열쇠에 한도보다 큰 것이 오면 옛 것도 남기지 않는다(옛 것이 새것인 척하지 않게)', c.get('c') === null && c.stats().items === 2 && c.stats().bytes === 20, JSON.stringify(c.stats()));
  c.put('c', 3, 10);
  c.put('a', 11, 10);
  ok('같은 열쇠로 다시 넣으면 새 값 · 크기는 한 번만 센다', c.get('a').value === 11 && c.stats().bytes === 30, JSON.stringify(c.stats()));
  c.clear();
  ok('비우면 0', c.stats().items === 0 && c.stats().bytes === 0);

  console.log('⑥ 같은 일은 한 번만');
  const once = createOnce();
  let runs = 0;
  const work = async () => { runs++; await new Promise((r) => setTimeout(r, 20)); return 'done' + runs; };
  const got = await Promise.all(Array.from({ length: 50 }, () => once.run('k', work)));
  ok('50곳이 동시에 시켜도 일은 1번', runs === 1, 'runs=' + runs);
  ok('50곳이 같은 결과를 받는다', got.every((v) => v === 'done1'));
  ok('끝나면 목록이 빈다', once.size() === 0);
  await once.run('k', work);
  ok('끝난 뒤의 요청은 새로 돈다', runs === 2, 'runs=' + runs);
  await Promise.all([once.run('x', work), once.run('y', work)]);
  ok('열쇠가 다르면 따로 돈다', runs === 4, 'runs=' + runs);

  let failRuns = 0;
  const bad = async () => { failRuns++; await new Promise((r) => setTimeout(r, 10)); throw new Error('boom'); };
  const res = await Promise.all(Array.from({ length: 5 }, () => once.run('f', bad).then(() => 'ok', (e) => e.message)));
  ok('실패도 한 번만 돌고 모두가 같은 실패를 받는다', failRuns === 1 && res.every((v) => v === 'boom'), JSON.stringify(res));
  ok('실패한 뒤에도 목록이 빈다', once.size() === 0);
  await once.run('f', bad).catch(() => {});
  ok('실패한 뒤의 요청은 새로 돈다', failRuns === 2, 'failRuns=' + failRuns);
  let threw = 0;
  await once.run('sync', () => { throw new Error('sync'); }).catch(() => { threw++; });
  ok('바로 던지는 일도 실패로 돌려준다(서버를 죽이지 않는다)', threw === 1 && once.size() === 0);

  console.log('\n' + pass + ' PASS / ' + fail + ' FAIL');
  process.exit(fail ? 1 : 0);
})();
