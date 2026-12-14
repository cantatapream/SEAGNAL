/**
 * ============================================================================
 * 파일명: local_server/scripts/test_sync_time_log.js
 * 역할  : 시각 동기화(scheduler.js syncTime)가 「성공했는데 실패라고 적는」 일이 없는지 확인한다.
 *         (초보자용: 서버는 매분 바깥 서버에 「지금 몇 시냐」를 묻는다. 답을 잘 받고도 5초 뒤 「실패: timeout」을
 *          적던 것을 고쳤다 — 가짜 서버에 대고 그 함수를 돌려, 성공이면 조용하고 진짜 무응답일 때만 실패를 적는지 본다.)
 * [사용자 확정 2026-12-14 — 원문] 「시각동기화 부분도 검토해봐.」
 * [무엇이 문제였나] 응답을 읽지 않아 연결이 남았고, 「조용하면 끊는다」(timeout) 장치가 그 남은 연결을 끊으며
 *      매분 「🕒 시각 동기화 실패: timeout」을 찍었다. 동기화 자체는 성공이라 피해는 없었지만, 진짜 실패와 구별이 안 됐다.
 * [어떻게 보나] scheduler.js 를 require 하면 실제 수집이 시작되므로, **syncTime 함수 글만 꺼내** 가짜 https(로컬 http 서버로
 *      보내고 끊는 시간을 줄인다)와 가짜 log 를 끼워 돌린다. 함수 글이 바뀌어 못 꺼내면 검사가 멈춘다.
 *  ① 바로 답하는 서버: 약속이 끝나고 · 끊는 시간이 지나도 실패 로그가 없다 · 시계 오차가 계산된다
 *  ② 답하지 않는 서버: 끊는 시간에 맞춰 약속이 끝나고(1분 주기를 붙들지 않는다) · 실패 로그를 한 번 적는다
 *  ③ 연결조차 안 되는 서버: 실패 로그를 적고 약속이 끝난다
 * [시각 의존 없음] 가짜 서버가 주는 Date 는 고정 값이다. 기다림은 줄여 둔 끊는 시간(0.3초)뿐이다.
 * [연계] → local_server/scheduler.js(syncTime) / ← scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 시험 스크립트 — node local_server/scripts/test_sync_time_log.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'scheduler.js'), 'utf8');
const m = SRC.match(/async function syncTime\(\) \{[\s\S]*?\n\}\n/);
if (!m) { console.error('scheduler.js 에서 syncTime 함수를 못 찾았다 — 이 검사를 맞춰야 한다'); process.exit(1); }
const TIMEOUT_MS = 300;   // 운영은 5000 — 검사에서는 줄인다
let pass = 0, fail = 0;
function ok(name, cond, detail) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (detail ? ' — ' + detail : '')); } }

/** syncTime 글을 가짜 https·log 와 함께 함수로 만든다. port 로 보내고, 끊는 시간은 TIMEOUT_MS. */
function build(port) {
  const logs = [];
  const fakeHttps = { request: (url, opts, cb) => http.request({ host: '127.0.0.1', port, method: opts.method, timeout: TIMEOUT_MS }, cb) };
  const make = new Function('https', 'log', 'let timeDriftOffset = 0;\n' + m[0] + '\nreturn { syncTime, offset: () => timeDriftOffset };');
  const made = make(fakeHttps, (s) => logs.push(s));
  return { run: made.syncTime, offset: made.offset, logs };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));

(async () => {
  // ① 바로 답하는 서버 — Date 는 고정 값(2001-01-01)
  const good = http.createServer((q, r) => { r.setHeader('Date', 'Mon, 01 Jan 2001 00:00:00 GMT'); r.end(); });
  const gp = await listen(good);
  const a = build(gp);
  const t0 = Date.now(); await a.run(); const took = Date.now() - t0;
  await wait(TIMEOUT_MS * 3);   // 끊는 시간이 지나도록 기다린다 — 예전에는 여기서 「실패: timeout」이 찍혔다
  ok('① 바로 답하면 약속이 곧 끝난다', took < TIMEOUT_MS, took + 'ms');
  ok('① 성공했으면 끊는 시간이 지나도 실패 로그가 없다', !a.logs.some((l) => /실패/.test(l)), JSON.stringify(a.logs));
  ok('① 시계 오차가 계산된다(고정 날짜와의 차이라 아주 크다)', Math.abs(a.offset()) > 1000 && a.logs.some((l) => /오차 감지/.test(l)), a.offset() + ' ' + JSON.stringify(a.logs));
  good.close();

  // ② 연결은 받지만 답하지 않는 서버
  const socks = [];
  const mute = http.createServer(() => { /* 답하지 않는다 */ });
  mute.on('connection', (s) => socks.push(s));
  const mp = await listen(mute);
  const b = build(mp);
  const t1 = Date.now(); await b.run(); const took2 = Date.now() - t1;
  ok('② 답이 없으면 끊는 시간에 맞춰 약속이 끝난다(1분 주기를 붙들지 않는다)', took2 >= TIMEOUT_MS - 50 && took2 < TIMEOUT_MS * 5, took2 + 'ms');
  ok('② 진짜 무응답은 실패 로그를 한 번 적는다', b.logs.filter((l) => /시각 동기화 실패: timeout/.test(l)).length === 1, JSON.stringify(b.logs));
  socks.forEach((s) => s.destroy()); mute.close();

  // ③ 연결조차 안 되는 서버(방금 닫은 자리)
  const c = build(mp);
  await c.run();
  ok('③ 연결이 안 되면 실패 로그를 적고 약속이 끝난다', c.logs.filter((l) => /시각 동기화 실패/.test(l)).length === 1, JSON.stringify(c.logs));

  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽었다:', e); process.exit(1); });
