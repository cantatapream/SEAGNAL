/**
 * ============================================================================
 * 파일명: local_server/scripts/test_tidal_current_day.js
 * 역할  : 조석 칸 「조류」 줄 계산(정조·가장 센 때)과 그 창구(GET /api/ocean/khoa-stream-day)를 시험한다.
 *         (초보자용: 1시간 간격 조류 예측에서 흐름이 가장 약한 때·센 때를 바르게 고르는지, 받아 둔 칸만 쓰는지 본다.)
 * [무엇을 보나 — 사용자 확정 2026-12-05 「조류시각 넣는게 좋겠어 안 처럼」]
 *  ① 실제 예측(운영 서버 2026-12-06 · 목포 앞/인천 앞/부산 앞/제주) → 정조·가장 셈이 손으로 읽은 값과 같다
 *  ② 0.05 m/s 보다 작은 출렁임은 세지 않는다 · 평평한 구간은 첫 칸 · 처음·끝 칸은 고르지 않는다
 *  ③ 빠진 시간을 건너 이웃으로 보지 않는다(이어진 덩어리마다)
 *  ④ 창구: 받아 둔 칸만(peekStream) 쓰고 getStream(외부 호출)은 부르지 않는다 · 가장 가까운 칸·거리 · 칸이 없으면 hours 빈 배열(거리는 다른 칸으로) · 잘못된 입력 400
 * [시각 의존 없음] 날짜는 고정 글자, 캐시는 가짜로 바꿔 끼운다.
 * [연계] → services/tidal_current_day.js · routes/ocean1.js · services/khoa_stream_cache.js(peekStream)
 *        ← scripts/refactor/verify_all.sh SUITES
 * [실행] node local_server/scripts/test_tidal_current_day.js
 * ============================================================================
 */
'use strict';
const assert = require('assert'), path = require('path');
const T = require('../services/tidal_current_day');
let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, '—', String(e.message).slice(0, 400)); fail++; } }
const ser = str => str.trim().split(/\s+/).map(t => { const m = /(\d+):([\d.]+)\/(\d+)/.exec(t); return { h: +m[1], s: +m[2], d: +m[3] }; });
const hs = a => a.map(p => p.h);

(async () => {
  await check('① 실제 예측 4곳 — 정조·가장 셈', async () => {
    const mokpo = ser('00:0.12/98 01:0.31/140 02:0.43/140 03:0.47/145 04:0.43/196 05:0.32/178 06:0.14/118 07:0.36/29 08:0.48/22 09:0.49/22 10:0.48/28 11:0.39/29 12:0.24/321 13:0.13/238 14:0.30/202 15:0.40/200 16:0.43/200 17:0.39/203 18:0.26/200 19:0.11/111 20:0.29/22 21:0.36/17 22:0.36/338 23:0.29/331');
    const busan = ser('00:0.39/39 01:0.26/44 02:0.15/54 03:0.11/88 04:0.12/144 05:0.11/155 06:0.07/104 07:0.06/64 08:0.12/91 09:0.19/87 10:0.23/83 11:0.23/88 12:0.21/25 13:0.18/358 14:0.16/320 15:0.16/287 16:0.16/280 17:0.17/293 18:0.18/329 19:0.22/22 20:0.27/72 21:0.31/87 22:0.31/90 23:0.26/90');
    const jeju = ser('00:0.76/79 01:0.90/82 02:0.94/85 03:0.86/86 04:0.67/87 05:0.41/89 06:0.14/90 07:0.13/274 08:0.29/275 09:0.34/278 10:0.27/287 11:0.16/319 12:0.25/57 13:0.44/71 14:0.60/76 15:0.67/77 16:0.62/77 17:0.46/75 18:0.27/68 19:0.14/42 20:0.13/333 21:0.14/317 22:0.11/353 23:0.15/80');
    let e = T.currentEvents(mokpo); assert.deepEqual(hs(e.slack), [6, 13, 19]); assert.deepEqual(hs(e.peak), [3, 9, 16, 21]);
    e = T.currentEvents(busan); assert.deepEqual(hs(e.slack), [7, 14]); assert.deepEqual(hs(e.peak), [10, 21]);   // 0.15~0.18 출렁임은 하나로
    e = T.currentEvents(jeju); assert.deepEqual(hs(e.slack), [7, 11, 22]); assert.deepEqual(hs(e.peak), [2, 9, 15]);
  });
  await check('①-2 정조 = 물 방향이 바뀌는 때 — 실제 예측(2026-12-31~2027-01-02) · 조금 무렵에도 빠지지 않는다', async () => {
    const day = str => T.turns(str.split(' ').map((t, h) => { const [s, d] = t.split('/'); return { h, s: s / 100, d: +d }; })).filter(m => m >= 1440 && m < 2880).map(m => m - 1440);
    const at = h => Math.round(h * 60), near = (a, b) => { assert.equal(a.length, b.length, a.join()); a.forEach((m, i) => assert.ok(Math.abs(m - at(b[i])) <= 20, a.join())); };
    // 가장 약해지는 때로 고르던 때에는 부산 14·23시, 제주 3·14·20시뿐이었다(사용자 2027-01-01 「표시된게정조가 맞니」)
    near(day('9/290 6/309 7/13 13/23 18/28 20/31 18/65 14/22 8/10 7/313 8/301 9/300 8/310 6/337 10/26 17/72 24/79 27/81 26/81 21/81 14/86 7/140 10/182 14/192 16/193 16/190 14/181 12/167 11/147 13/130 14/121 14/117 13/118 10/132 10/151 10/165 10/172 10/166 9/143 12/105 17/90 23/85 27/83 27/83 23/82 16/82 9/93 6/60 9/276 10/205 10/267 9/184 7/147 10/111 14/95 17/87 17/82 16/76 16/34 15/35 15/40 15/43 17/90 19/90 22/90 22/87 23/86 23/89 20/93 14/98 7/125 8/186'), [3.5, 10.5, 13.3, 23.5]);
    near(day('28/77 10/33 15/304 23/289 25/291 18/304 11/6 23/67 38/78 49/82 50/84 42/85 28/83 12/63 10/278 17/284 19/283 14/262 10/141 21/106 39/107 55/105 63/105 62/106 51/108 35/118 21/143 18/188 22/212 24/217 22/208 20/186 21/158 25/135 30/121 31/117 25/121 17/138 13/189 18/241 25/259 27/265 23/271 15/280 12/90 26/93 40/93 48/94 49/96 41/99 26/107 13/141 16/236 25/258 30/265 28/272 21/280 12/316 13/86 25/87 33/89 35/91 32/95 24/105 16/126 13/172 14/202 15/204 14/181 17/136 27/114 38/108'), [2.9, 7.1, 13.9, 19.6]);
    near(day('61/215 94/217 101/212 88/196 71/174 57/87 41/68 64/28 81/26 81/26 63/18 38/293 30/218 69/213 92/207 90/198 76/170 63/138 49/99 46/49 64/43 67/48 52/60 37/163 33/206 66/198 93/201 97/195 89/183 78/161 64/136 44/107 45/48 65/42 70/46 57/51 39/128 32/208 49/200 68/204 70/196 60/162 46/127 30/87 48/36 63/38 64/39 49/45 30/130 26/213 58/213 82/212 84/207 73/195 59/169 42/131 27/83 44/36 62/38 67/35 57/31 37/33 27/223 40/203 65/207 74/201 67/190 54/157 38/124 24/64 42/45 50/44'), [6.7, 11.9, 18.3, 23.9]);
  });
  await check('①-3 정조 — 한쪽으로만 흐르면 없고, 살짝 넘어갔다 온 것·빠진 시간을 건넌 것은 세지 않는다', async () => {
    const s = (...v) => v.map((x, h) => ({ h, s: Math.abs(x), d: x < 0 ? 270 : 90 }));
    assert.deepEqual(T.turns(s(.3, .1, -.1, -.3)), [90]);
    assert.deepEqual(T.turns(s(.5, .2, .1, .3, .6)), []);
    assert.deepEqual(T.turns(s(.3, .1, -.01, .1, .3)), []);
    assert.deepEqual(T.turns(s(.3, .2, .1, -.1, -.3).filter(p => p.h !== 2)), []);
    assert.deepEqual(T.turns([]), []);
  });
  await check('② 작은 출렁임 무시 · 평평한 구간은 첫 칸 · 처음·끝 칸 제외', async () => {
    const s = [0.5, 0.3, 0.1, 0.1, 0.1, 0.3, 0.5, 0.52, 0.5, 0.3].map((v, h) => ({ h, s: v, d: 0 }));
    const e = T.currentEvents(s);
    assert.deepEqual(hs(e.slack), [2]); assert.deepEqual(hs(e.peak), [7]);
    const w = [0.2, 0.21, 0.2, 0.21, 0.2].map((v, h) => ({ h, s: v, d: 0 }));
    assert.deepEqual(T.currentEvents(w), { slack: [], peak: [] });
  });
  await check('③ 빠진 시간을 건너 이웃으로 보지 않는다', async () => {
    const s = [{ h: 10, s: 0.5 }, { h: 11, s: 0.2 }, { h: 14, s: 0.6 }, { h: 15, s: 0.9 }, { h: 16, s: 0.4 }];
    const e = T.currentEvents(s);
    assert.deepEqual(hs(e.slack), []);   // 11시는 앞뒤가 이어지지 않아 정조로 고르지 않는다
    assert.deepEqual(hs(e.peak), [15]);
  });
  await check('④ 창구 — 받아 둔 칸만 · 가장 가까운 칸·거리 · 빈 날 · 400', async () => {
    const cache = require('../services/khoa_stream_cache');
    let upstream = 0;
    const origPeek = cache.peekStream, origGet = cache.getStream;
    cache.getStream = async () => { upstream++; throw new Error('부르면 안 된다'); };
    const pts = h => [{ lat: 34.80, lon: 126.30, s: h === 18 ? 0.1 : 0.2 + Math.abs(18 - h) * 0.05, d: h < 18 ? 20 : 200 }, { lat: 36.0, lon: 126.0, s: 9, d: 0 }];
    let noCache = false;
    // 20261206 은 15시부터만 · 20261210 은 없음 · 그 밖 날짜(= 지금~72시간 자리)는 있음 — 시각과 무관하게 같은 결과
    cache.peekStream = (date, h) => noCache || date === '20261210' || (date === '20261206' && h < 15) ? null : { ts: Date.now(), points: pts(h) };
    const express = require('express'), app = express();
    app.use(require('../routes/ocean1'));
    const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    try {
      let j = await (await fetch(base + '/api/ocean/khoa-stream-day?lat=34.75&lon=126.38&date=20261206')).json();
      assert.equal(j.success, true); assert.deepEqual(hs(j.hours), [15, 16, 17, 18, 19, 20, 21, 22, 23]);
      assert.ok(j.hours.every(p => p.s < 1), '먼 칸(36.0,126.0)을 골랐다');
      assert.deepEqual(j.slack, [{ h: 17, m: 1060 }, { h: 23, m: 1400 }]);   // 뒤엣것은 다음 날 0시와 이어 봐야 나온다
      assert.ok(j.km > 8 && j.km < 10, 'km=' + j.km);
      j = await (await fetch(base + '/api/ocean/khoa-stream-day?lat=34.75&lon=126.38&date=20261210')).json();
      assert.equal(j.success, true); assert.deepEqual(j.hours, []);
      assert.ok(j.km > 8 && j.km < 10, '그날 칸이 없어도 받아 둔 다른 칸으로 거리를 잰다 km=' + j.km);
      noCache = true;
      j = await (await fetch(base + '/api/ocean/khoa-stream-day?lat=34.75&lon=126.38&date=20261210')).json();
      assert.equal(j.km, null, '받아 둔 칸이 하나도 없으면 거리도 없다'); noCache = false;
      // 폴백은 캐시를 채우는 쪽(refreshCycle._toDateHour)과 같은 열쇠 — 서버 현지 시각 — 로 열어야 한다
      //   (2026-12-05 독립 검토: UTC+9 로 열면 TZ 가 한국이 아닌 서버에서 어긋나 km 이 null). 지금 현지 시각 칸만 있는 캐시로 본다.
      const local = t => t.getFullYear() + String(t.getMonth() + 1).padStart(2, '0') + String(t.getDate()).padStart(2, '0') + '_' + t.getHours();
      cache.peekStream = (date, h) => date + '_' + Number(h) === local(new Date()) ? { ts: Date.now(), points: pts(h) } : null;
      j = await (await fetch(base + '/api/ocean/khoa-stream-day?lat=34.75&lon=126.38&date=20261210')).json();
      assert.ok(j.km > 8 && j.km < 10, '폴백이 서버 현지 시각 열쇠로 찾는다 km=' + j.km);
      cache.peekStream = (date, h) => noCache || date === '20261210' || (date === '20261206' && h < 15) ? null : { ts: Date.now(), points: pts(h) };
      assert.equal((await fetch(base + '/api/ocean/khoa-stream-day?lat=Infinity&lon=126&date=20261206')).status, 400);
      const r = await fetch(base + '/api/ocean/khoa-stream-day?lat=x&lon=126&date=20261206'); assert.equal(r.status, 400);
      assert.equal(upstream, 0);
    } finally { server.close(); cache.peekStream = origPeek; cache.getStream = origGet; }
  });
  await check('④-2 peekStream 은 외부 호출 없이 빈 캐시에서 null', async () => {
    const cache = require('../services/khoa_stream_cache');
    assert.equal(cache.peekStream('20991231', 5), null);
  });
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
