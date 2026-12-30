/**
 * ============================================================================
 * 파일명: local_server/scripts/test_stats_insight.js
 * 역할  : 2026-12-14 통계 고도화 3단계 — 종합 통계 새 화면에 들어가는 숫자와 화면이 약속대로 나오는지 본다.
 *         ① 계산(stats_insight.js): 사용 상태(최근 30일·31~60일·휴면·기록 없음) · 최근 30일 사용자 · 빈도 무리 · 다시 오는 비율
 *            · 시간대 · 하루 사용자(기록 전 날은 null) · 특보 반응(받은 폰·누른 폰·앞뒤 3시간·한도 참 표시) · 직군별 이용·이용률
 *         ② 조회 주소(GET /api/admin/stats/insight): 관리자 열쇠 없이는 401 · 기간·종류 값은 정해진 것만 · 응답 꼴
 *         ③ 저장(device_activity.js): 깨진 파일은 옮겨 두고 시작 · 임시 파일로 쓴다 · 일별 구독 기록에 사용 상태 칸이 붙는다
 *         ④ 화면(admin_stats_insight.js · admin.js): 탭 7개 · 탭마다 맞는 내용 · 「사용 상태」 접었다 펴기와 기억 · 기록이 없을 때 「0」이 아니라 안내
 *         4단계에서 붙은 것: ① 처음 설정 과정(funnel) · 관심해역 모든 폰(zonesAll) · 머문 시간(dwell) · 지운 날짜보다 앞서 처음 온 폰은 다시 오는 비율에서 뺀다
 *            ④ 이용자 탭의 접는 칸 둘 · 이용 패턴 탭의 「한 번 열면 얼마나 머무나」  (기록을 받는 쪽은 test_app_events.js 가 본다)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/services/stats_insight.js · services/device_activity.js · services/subscriber_snapshot.js · routes/usage.js
 *                client/js/admin/admin_stats_insight.js · client/js/admin/admin.js(renderUnifiedComprehensiveStats)
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사 — 자료 폴더는 임시 폴더, 외부 호출 없음. 계산에는 「오늘」을 직접 넘긴다(오늘 날짜에 기대지 않는다).
 * [실행] node local_server/scripts/test_stats_insight.js   (Chromium 자리는 PW_CHROME · 화면 사진은 SHOT_DIR=<폴더>)
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('assert'), { createRequire } = require('module');
const express = require('express'), { chromium } = require('playwright-core');
const SHOT = process.env.SHOT_DIR || '';   // 주면 탭마다 화면 사진을 그 폴더에 남긴다(눈으로 확인용 — 판정 아님)
const root = path.join(__dirname, '../..');
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

const SI = require(path.join(root, 'local_server/services/stats_insight'));
const SA = require(path.join(root, 'local_server/services/subscriber_audit'));
const CSI = require(path.join(root, 'client/js/admin/admin_stats_insight.js'));   // 화면 파일 — 「눈에 띄는 점」·요약 그리기는 브라우저 없이도 돈다
const TODAY = '2026-03-31';                                   // 시험의 「오늘」(정해 둔 날짜)
/** 오늘에서 n일 전 날짜. 예: ago(1) → '2026-03-30' @param {number} n @returns {string} [연계] ← 아래 사례 */
const ago = (n) => SI.dayStr(SI.dayNum(TODAY) - n);
/** 그 날짜 KST 몇 시의 시각(밀리초). 예: at('2026-03-30', 14, 20) @returns {number} [연계] ← 아래 사례 */
const at = (date, h, m) => Date.parse(date + 'T' + String(h).padStart(2, '0') + ':' + String(m || 0).padStart(2, '0') + ':00+09:00');
/** 등록 줄 하나. 예: sub('t1', 'dev_1', ago(3)) @returns {object} [연계] ← ① */
const sub = (token, deviceId, lastDate, extra) => Object.assign({ type: 'fcm', token, deviceId: deviceId || undefined, updatedAt: lastDate ? at(lastDate, 12) : undefined }, extra || {});
const iosSub = (ep, deviceId, lastDate) => ({ type: 'web', platform: 'ios-pwa', subscription: { endpoint: ep }, deviceId, updatedAt: lastDate ? at(lastDate, 12) : undefined });

(async () => {
    // ------------------------------------------------------------------ ① 계산
    await check('① 날짜 도우미 — dayNum·dayStr 는 서로 반대 · 틀린 글자는 NaN · kstDay 는 KST 날짜', () => {
        assert.equal(SI.dayStr(SI.dayNum('2026-03-31')), '2026-03-31');
        assert.equal(SI.dayNum('2026-03-31') - SI.dayNum('2026-03-01'), 30);
        for (const bad of ['', null, undefined, '2026-3-1', 'x']) assert.ok(Number.isNaN(SI.dayNum(bad)), String(bad));
        assert.equal(SI.kstDay(Date.UTC(2026, 2, 30, 15, 0)), '2026-03-31', 'UTC 15시 = KST 다음 날 0시');
        assert.equal(SI.kstDay(Date.UTC(2026, 2, 30, 14, 59)), '2026-03-30');
        assert.deepStrictEqual(SI.recordInfo({ a: { first: '2026-03-20' }, b: { first: '2026-03-12' }, c: {} }, TODAY), { start: '2026-03-12', days: 20 });
        assert.deepStrictEqual(SI.recordInfo({}, TODAY), { start: null, days: 0 });
    });

    await check('① 사용 상태 — 경계: 29일 전까지 최근 30일 · 30~59일 전은 31~60일 · 60일 전부터 휴면 · 날짜를 모르면 휴면이 아니라 「기록 없음」', () => {
        const subs = [sub('t0', 'dev_00000001', ago(0)), sub('t29', 'dev_00000002', ago(29)), sub('t30', 'dev_00000003', ago(30)),
            sub('t59', 'dev_00000004', ago(59)), sub('t60', 'dev_00000005', ago(60)), sub('t400', 'dev_00000006', ago(400)), sub('tx', 'dev_00000007', null), sub('ty', '', null)];
        const r = SI.status({ today: TODAY, subs, seen: {}, platformOf: SA.platformOf, subId: SA.subId });
        assert.deepStrictEqual(r.all, { registered: 8, d30: 2, d60: 2, dormant: 2, unknown: 2 });
        assert.deepStrictEqual(r.android, r.all);
        assert.deepStrictEqual(r.ios, { registered: 0, d30: 0, d60: 0, dormant: 0, unknown: 0 });
        assert.equal(r.rows, 8); assert.equal(r.noDeviceId, 1); assert.equal(r.dormantDays, 60);
        assert.equal(r.all.d30 + r.all.d60 + r.all.dormant + r.all.unknown, r.all.registered, '네 칸을 더하면 등록 폰 수');
    });

    await check('① 사용 상태 — 같은 폰의 줄 여러 개는 한 대 · 마지막으로 연 날은 「새 기록」과 「갱신 시각」 중 더 최근 것 · ANDROID/iOS 따로', () => {
        const subs = [sub('a1', 'dev_0000000A', ago(100)), sub('a2', 'dev_0000000A', ago(45)),   // 같은 폰 두 줄 → 45일 전
            sub('b1', 'dev_0000000B', ago(90)),                                                   // 갱신은 90일 전이지만 새 기록은 2일 전
            iosSub('https://web.push.apple.com/x', 'dev_0000000C', ago(70)),
            { type: 'web', subscription: { endpoint: 'https://other/1' }, deviceId: 'dev_0000000D', updatedAt: at(ago(1), 9) }];   // 표시 없는 웹 줄 → 합계에만
        const seen = { dev_0000000B: { first: ago(5), last: ago(2), kind: 'android' }, dev_0000000C: { first: ago(80), last: ago(75), kind: 'ios' } };
        const r = SI.status({ today: TODAY, subs, seen, platformOf: SA.platformOf, subId: SA.subId });
        assert.deepStrictEqual(r.android, { registered: 2, d30: 1, d60: 1, dormant: 0, unknown: 0 });
        assert.deepStrictEqual(r.ios, { registered: 1, d30: 0, d60: 0, dormant: 1, unknown: 0 }, '새 기록(75일 전)보다 갱신 시각(70일 전)이 최근 — 그래도 휴면');
        assert.deepStrictEqual(r.all, { registered: 4, d30: 2, d60: 1, dormant: 1, unknown: 0 });
        assert.equal(r.rows, 5);
    });

    await check('① 최근 30일 사용자 = 등록 폰 중 최근 30일 + 등록 없이 앱으로 쓰는 폰 · 관리자 폰·브라우저·종류 모름은 안 넣고 따로 센다', () => {
        const subs = [sub('a', 'dev_0000000A', ago(3)), sub('b', 'dev_0000000B', ago(40))];
        const seen = {
            dev_0000000A: { first: ago(10), last: ago(1), kind: 'android' },   // 등록 폰 — 두 번 세지 않는다
            dev_0000000N: { first: ago(10), last: ago(5), kind: 'android' },   // 등록 없이 쓰는 폰
            dev_0000000I: { first: ago(10), last: ago(29), kind: 'ios' },      // 등록 없이 쓰는 아이폰(경계 29일)
            dev_0000000O: { first: ago(50), last: ago(30), kind: 'ios' },      // 30일 전 — 빠진다
            dev_0000000M: { first: ago(10), last: ago(0), kind: 'android', admin: true },
            dev_0000000W: { first: ago(10), last: ago(0), kind: 'web' },
            dev_0000000U: { first: ago(10), last: ago(0) }
        };
        const r = SI.status({ today: TODAY, subs, seen, platformOf: SA.platformOf, subId: SA.subId });
        assert.deepStrictEqual(r.recent30, { total: 3, registered: 1, unregistered: 2, android: 2, ios: 1 });
        assert.equal(r.web30, 1); assert.equal(r.unknownKind30, 1);
    });

    // 이용 패턴용 기록: 기록 시작 = 100일 전
    const START = 100;
    const seenP = {}, byDevice = {};
    /** 폰 하나가 며칠 전들에 왔다고 적는다. 예: come('dev_0000000A', 'android', [0, 1, 2], 8) @returns {void} [연계] ← ① 이용 패턴 */
    const come = (id, kind, daysAgo, hour, extra) => {
        const sorted = daysAgo.slice().sort((a, b) => b - a);
        seenP[id] = Object.assign({ first: ago(sorted[0]), last: ago(sorted[sorted.length - 1]) }, kind ? { kind } : {}, extra || {});
        daysAgo.forEach((n) => { const d = ago(n); (byDevice[d] || (byDevice[d] = {}))[id] = { [String(hour).padStart(2, '0')]: 1 }; });
    };
    const range = (a, b) => { const o = []; for (let i = a; i <= b; i++) o.push(i); return o; };
    come('dev_00000OLD', 'android', [START], 7);                                  // 기록 시작일에만 옴
    come('dev_0000DAY1', 'android', range(0, 19), 7);                              // 최근 30일 중 20일 → 매일형
    come('dev_0000OFT1', 'android', range(0, 18), 7);                              // 19일 → 자주형
    come('dev_0000OFT2', 'ios', range(0, 7), 18);                                  // 8일 → 자주형
    come('dev_0000SOM1', 'ios', range(0, 6), 18);                                  // 7일 → 가끔형
    come('dev_0000SOM2', 'web', [3, 29], 12);                                      // 2일 → 가끔형(29일 전 = 경계 안)
    come('dev_0000ONE1', 'android', [0, 30], 12);                                  // 30일 전은 창 밖 → 1일 → 한 번형
    come('dev_0000ADM1', 'android', range(0, 25), 7, { admin: true });             // 관리자 폰 — 안 넣는다
    come('dev_0000UNK1', '', [2], 3);                                              // 종류 모름 — 전체에만
    // 다시 오는 비율용: 처음 온 날이 기록 시작 30일 뒤(=70일 전) 이후인 폰만 「새로 온 폰」
    come('dev_0000NEW1', 'android', [70, 63, 42], 9);                              // 1주 뒤(63일 전) 옴 · 2주 뒤 안 옴 · 4주 뒤(42일 전) 옴
    come('dev_0000NEW2', 'android', [70, 57], 9);                                  // 1주 뒤 창(63~57일 전)의 마지막 날 옴
    come('dev_0000NEW3', 'android', [70, 56], 9);                                  // 56일 전 = 2주 뒤 창의 첫날(1주 뒤는 아님)
    come('dev_0000EARL', 'android', [71, 64], 9);                                  // 처음 온 날이 기록 시작 29일 뒤 → 새로 온 폰이 아니다
    come('dev_0000LATE', 'android', [12, 5], 9);                                   // 1주 뒤 창이 아직 다 안 지남(12-7-6 = -1일) → 1주 줄에도 못 넣는다
    come('dev_0000LAT2', 'android', [13, 6], 9);                                   // 13일 전 처음 → 1주 줄에 들어간다(오늘이 창의 마지막 날)

    await check('① 빈도 무리 — 최근 30일 가운데 쓴 날 수: 매일형 20일 이상 · 자주형 8~19 · 가끔형 2~7 · 한 번형 1 · 관리자 폰 제외', () => {
        const r = SI.patterns({ today: TODAY, days: 30, kind: 'all', seen: seenP, byDevice });
        // 최근 30일 안에 온 폰: DAY1 · OFT1 · OFT2 · SOM1 · SOM2 · ONE1 · UNK1 · LATE(2일) · LAT2(2일)
        assert.deepStrictEqual(r.freq, { daily: 1, often: 2, sometimes: 4, once: 2, total: 9 });
        assert.deepStrictEqual(SI.patterns({ today: TODAY, days: 30, kind: 'ios', seen: seenP, byDevice }).freq, { daily: 0, often: 1, sometimes: 1, once: 0, total: 2 });
        assert.deepStrictEqual(SI.patterns({ today: TODAY, days: 30, kind: 'web', seen: seenP, byDevice }).freq, { daily: 0, often: 0, sometimes: 1, once: 0, total: 1 });
        assert.deepStrictEqual(SI.patterns({ today: TODAY, days: 7, kind: 'all', seen: seenP, byDevice }).freq, r.freq, '기간을 바꿔도 빈도 무리는 최근 30일 기준 그대로');
    });

    await check('① 다시 오는 비율 — 기록 시작 30일 뒤부터 처음 보인 폰만 · k주 뒤의 7일 창 · 아직 창이 안 지난 폰은 빼고 · 낼 수 없으면 「언제부터」', () => {
        const r = SI.patterns({ today: TODAY, days: 30, kind: 'all', seen: seenP, byDevice }).retention;
        assert.deepStrictEqual(r.map((x) => x.weeks), [1, 2, 4, 8]);
        // 1주(처음 온 날이 13일 전보다 앞): NEW1·NEW2·NEW3·LAT2 + 최근에 처음 온 DAY1(19일 전)·OFT1(18)·SOM2(29)·ONE1(30) = 8대
        //   다시 옴 = NEW1(63일 전)·NEW2(57)·LAT2(6)·DAY1·OFT1(매일 옴) → 5 (SOM2·ONE1 은 그 창에 안 옴)
        assert.deepStrictEqual([r[0].cohort, r[0].back], [8, 5]);
        // 2주(20일 전보다 앞): NEW1·NEW2·NEW3·SOM2·ONE1 = 5대 — 2주 뒤 창에 온 폰 = NEW3(56일 전 = 창의 첫날) → 1
        assert.deepStrictEqual([r[1].cohort, r[1].back], [5, 1]);
        // 4주: 창 42~36일 전 — NEW1 → 1
        assert.deepStrictEqual([r[2].cohort, r[2].back], [3, 1]);
        // 8주: 70-56-6 = 8일 전에 창이 끝남 → 3대, 다시 온 폰 없음
        assert.deepStrictEqual([r[3].cohort, r[3].back], [3, 0]);
        assert.equal(r[0].readyDay, SI.dayStr(SI.dayNum(ago(START)) + 30 + 13), '1주 숫자가 처음 나올 수 있는 날 = 기록 시작 + 30 + 13일');
        const young = SI.patterns({ today: TODAY, days: 30, kind: 'all', seen: { dev_0000000A: { first: ago(3), last: ago(0), kind: 'android' } }, byDevice: { [ago(3)]: { dev_0000000A: { '09': 1 } }, [ago(0)]: { dev_0000000A: { '09': 1 } } } }).retention;
        assert.ok(young.every((x) => x.cohort === 0 && x.back === 0 && x.readyDay > TODAY), '기록 3일째 — 전부 「아직」');
        assert.ok(SI.patterns({ today: TODAY, days: 30, kind: 'all', seen: {}, byDevice: {} }).retention.every((x) => x.readyDay === null), '기록이 아예 없으면 날짜도 없다');
    });

    await check('① 시간대·하루 사용자 — 기간 안만 · 그 시에 쓴 폰 수를 날마다 더한다 · 기록 시작 전 날은 0 이 아니라 null', () => {
        const r7 = SI.patterns({ today: TODAY, days: 7, kind: 'all', seen: seenP, byDevice });
        assert.equal(r7.daily.length, 7); assert.equal(r7.daily[6].date, TODAY);
        // 오늘 온 폰(관리자 제외): DAY1·OFT1(7시) · OFT2·SOM1(18시) · ONE1(12시) → 5
        assert.equal(r7.daily[6].n, 5);
        assert.equal(r7.hours.length, 24);
        // 7시: DAY1·OFT1 이 7일 모두 → 14 / 18시: OFT2·SOM1 7일 → 14 / 12시: ONE1(오늘)·SOM2(3일 전) → 2 / 3시: UNK1(2일 전) → 1 / 9시: LATE(5일 전)·LAT2(6일 전) → 2
        assert.deepStrictEqual([r7.hours[7], r7.hours[18], r7.hours[12], r7.hours[3], r7.hours[9]], [14, 14, 2, 1, 2]);
        assert.equal(r7.hours.reduce((a, b) => a + b, 0), 33);
        const early = SI.patterns({ today: TODAY, days: 7, kind: 'all', seen: { dev_0000000A: { first: ago(2), last: ago(2), kind: 'android' } }, byDevice: { [ago(2)]: { dev_0000000A: { '09': 4 } } } });
        assert.deepStrictEqual(early.daily.map((x) => x.n), [null, null, null, null, 1, 0, 0], '기록 시작(2일 전) 앞은 null · 뒤의 안 온 날은 0');
        assert.equal(early.hours[9], 1, '요청 수(4)가 아니라 폰 수(1)');
    });

    // 특보 반응용
    const NOW = at(TODAY, 20, 0);
    const seenA = { dev_0000000A: { first: ago(9), last: ago(0), kind: 'android' }, dev_0000000B: { first: ago(9), last: ago(0), kind: 'ios' }, dev_0000000C: { first: ago(9), last: ago(0), kind: 'android' }, dev_0000ADM1: { first: ago(9), last: ago(0), kind: 'android', admin: true } };
    const hrs = { [ago(1)]: { dev_0000000A: { '11': 1, '14': 2 }, dev_0000000B: { '15': 1 }, dev_0000000C: { '16': 1, '17': 1 }, dev_0000ADM1: { '12': 1, '14': 1 } }, [ago(2)]: { dev_0000000A: { '23': 1 } } };
    const sends = {
        '1000000000001': { at: at(ago(1), 14, 20), max: 60, count: 50, missed: 2, src: 'auto', tid: 'publish', alert: '풍랑주의보' },
        '1000000000002': { at: at(ago(1), 0, 30), max: 5, count: 2, missed: 0, src: 'auto', tid: 'release', alert: '풍랑주의보' },
        '1000000000003': { at: at(TODAY, 18, 10), max: 9, count: 9, missed: 0, src: 'manual', tid: 'custom', title: '직접 보낸 글' },   // 뒤 3칸이 아직 안 지남(지금 20시)
        '1000000000004': { at: at(ago(3), 10, 0), max: 9 },                                                                             // 마무리 기록 없음
        '1000000000005': { at: at(ago(40), 10, 0), max: 9, count: 9, missed: 0, tid: 'publish' },                                      // 기간 밖
        '1000000000006': { at: at(ago(5), 10, 0), max: 9, count: 0, missed: 0, tid: 'publish' }                                        // 받은 폰 0대
    };
    const opens = {
        '1000000000001': { d: { dev_0000000A: 30, dev_0000000B: 300, dev_0000000C: 301, dev_0000ADM1: 5, dev_0000ZZZZ: 1801 }, anon: 3 },
        '1000000000002': { d: { dev_0000000A: 10, dev_0000000B: 20 }, anon: 0 }
    };
    const opensOf = (sid) => opens[sid] || { d: {}, anon: 0 };

    await check('① 특보 반응 — 받은 폰·누른 폰(관리자 폰 제외)·번호 없는 누름 따로 · 마무리 없는 발송은 목록에서 빼고 수만 · 기간 밖은 뺀다 · 최신순', () => {
        const r = SI.alerts({ today: TODAY, days: 30, now: NOW, sends, opensOf, seen: seenA, byDevice: hrs });
        assert.deepStrictEqual(r.sends.map((s) => s.sid), ['1000000000003', '1000000000001', '1000000000002', '1000000000006']);
        assert.equal(r.unfinished, 1);
        const a = r.sends[1];
        assert.deepStrictEqual([a.count, a.missed, a.opened, a.anon, a.capFilled], [50, 2, 4, 3, false], '누른 폰 5대 중 관리자 폰 1대를 뺀 4대');
        assert.deepStrictEqual([a.tid, a.alert, a.src], ['publish', '풍랑주의보', 'auto']);
        assert.equal(r.sends[0].title, '직접 보낸 글');
        assert.deepStrictEqual(SI.alerts({ today: TODAY, days: 1, now: NOW, sends, opensOf, seen: seenA, byDevice: hrs }).sends.map((s) => s.sid), ['1000000000003'], '기간 1일 = 오늘만');
    });

    await check('① 특보 반응 — 받은 폰 수를 넘는 누름은 받은 폰 수로 맞추고 · 한도(받은 폰+못 받은 폰)까지 찼으면 표시한다', () => {
        const b = SI.alerts({ today: TODAY, days: 30, now: NOW, sends, opensOf, seen: seenA, byDevice: hrs }).sends[2];
        assert.deepStrictEqual([b.count, b.opened, b.capFilled], [2, 2, true]);
        const over = SI.alerts({ today: TODAY, days: 30, now: NOW, sends: { '1000000000009': { at: at(ago(1), 9), count: 1, missed: 2 } }, opensOf: () => ({ d: { dev_0000000A: 1, dev_0000000B: 2, dev_0000000C: 3 }, anon: 0 }), seen: seenA, byDevice: {} }).sends[0];
        assert.deepStrictEqual([over.opened, over.capFilled], [1, true], '3대가 눌렀어도 받은 폰이 1대면 1대');
        const zero = SI.alerts({ today: TODAY, days: 30, now: NOW, sends, opensOf, seen: seenA, byDevice: hrs }).sends[3];
        assert.deepStrictEqual([zero.count, zero.opened, zero.capFilled], [0, 0, false], '받은 폰 0대인 발송은 「찼다」가 아니다');
    });

    await check('① 특보 반응 — 앞뒤 3시간(시 단위): 발송한 시를 넣어 뒤 3칸 · 그 앞 3칸 · 자정을 넘어 센다 · 아직 안 지났으면 null', () => {
        const r = SI.alerts({ today: TODAY, days: 30, now: NOW, sends, opensOf, seen: seenA, byDevice: hrs });
        // 14:20 발송 → 앞 11·12·13시: A(11시) 1대(관리자 폰 12시는 뺀다) / 뒤 14·15·16시: A·B·C 3대(17시는 창 밖)
        assert.deepStrictEqual([r.sends[1].before, r.sends[1].after], [1, 3]);
        // 00:30 발송 → 앞 = 전날 21·22·23시: A(23시) 1대 / 뒤 0·1·2시: 0대
        assert.deepStrictEqual([r.sends[2].before, r.sends[2].after], [1, 0]);
        assert.equal(r.sends[0].after, null, '18:10 발송 · 지금 20:00 → 20시 칸이 아직 안 끝났다');
        assert.equal(SI.alerts({ today: TODAY, days: 30, now: at(TODAY, 21, 0), sends, opensOf, seen: seenA, byDevice: hrs }).sends[0].after, 0, '21시가 되면 낸다');
    });

    await check('① 특보 반응 — 누르기까지: 5분 안(300초까지)·30분 안(1800초까지)·그 뒤 · 알림 종류별 합계는 받은 폰 많은 순', () => {
        const r = SI.alerts({ today: TODAY, days: 30, now: NOW, sends, opensOf, seen: seenA, byDevice: hrs });
        // 1번 발송: 30·300 → 5분 안 2, 301 → 30분 안, 1801 → 그 뒤(관리자 폰 5초는 뺀다) / 2번 발송: 10·20 → 5분 안 2
        assert.deepStrictEqual(r.delay, { m5: 4, m30: 1, later: 1, total: 6 });
        assert.deepStrictEqual(r.byType, [{ tid: 'publish', sends: 2, count: 50, opened: 4 }, { tid: 'custom', sends: 1, count: 9, opened: 0 }, { tid: 'release', sends: 1, count: 2, opened: 2 }]);
    });

    await check('① 직군 — 쓴 폰·건수·가장 많이 본 기능 · 탭 누름과 관리자 폰·anonymous 는 빼고 · 설문에 답 안 한 폰은 「소속 미정」 한 줄(맨 아래)', () => {
        const seenJ = { dev_0000000A: { kind: 'android' }, dev_0000000B: { kind: 'ios' }, dev_0000ADM1: { kind: 'android', admin: true }, dev_0000000E: { kind: 'android' } };
        const usage = {
            [ago(1)]: { dev_0000000A: { 'ocean.wind': 3, 'tab.weather': 9 }, dev_0000000B: { 'ocean.wave': 5, 'ocean.wind': 1 }, dev_0000ADM1: { 'ocean.wind': 99 }, anonymous: { 'ocean.wind': 50 }, dev_0000OLD1: { 'life.tide': 2 } },
            [ago(29)]: { dev_0000000A: { 'ocean.wind': 2 }, dev_0000000D: { 'tab.weather': 4 } },
            [ago(30)]: { dev_0000000A: { 'ocean.wind': 100 } }
        };
        const affMap = { dev_0000000A: '해양경찰', dev_0000000B: '해양경찰', dev_0000000C: '어업종사자', dev_0000000D: '어업종사자', dev_0000000E: '어업종사자', dev_0000ADM1: '해양경찰' };
        const byDev = { [ago(2)]: { dev_0000000E: { '09': 1 } } };
        const r = SI.jobs({ today: TODAY, days: 30, kind: 'all', seen: seenJ, byDevice: byDev, usage, affMap, navPrefix: 'tab.' });
        assert.deepStrictEqual(r.rows, [{ name: '해양경찰', devices: 2, events: 11, top: 'ocean.wind' }, { name: '소속 미정', devices: 1, events: 2, top: 'life.tide' }]);
        // 이용률: 해양경찰 답한 폰 2(관리자 폰 제외) 중 2 · 어업종사자 3 중 2(D=탭만 눌렀어도 「썼다」, E=새 기록에 온 날 있음, C=안 씀)
        assert.deepStrictEqual(r.rate, [{ name: '어업종사자', respondents: 3, used: 2 }, { name: '해양경찰', respondents: 2, used: 2 }]);
        assert.equal(r.respondents, 5);
        const ios = SI.jobs({ today: TODAY, days: 30, kind: 'ios', seen: seenJ, byDevice: byDev, usage, affMap, navPrefix: 'tab.' });
        assert.deepStrictEqual(ios.rows, [{ name: '해양경찰', devices: 1, events: 6, top: 'ocean.wave' }]);
        assert.deepStrictEqual(ios.rate, [{ name: '해양경찰', respondents: 1, used: 1 }], '종류를 고르면 새 기록의 종류가 맞는 폰만');
        assert.deepStrictEqual(SI.jobs({ today: TODAY, days: 1, kind: 'all', seen: seenJ, byDevice: byDev, usage, affMap, navPrefix: 'tab.' }).rows, [], '기간 1일 = 오늘만(어제 기록은 밖)');
    });

    await check('① 내부 이름이 번호·종류로 와도 계산이 깨지지 않는다(__proto__ · constructor)', () => {
        const weird = { '__proto__x': 1 };
        const seenW = JSON.parse('{"__proto__":{"first":"2026-03-01","last":"2026-03-30","kind":"android"},"constructor":{"first":"2026-03-01","last":"2026-03-30","kind":"android"}}');
        const byW = JSON.parse('{"' + ago(1) + '":{"__proto__":{"09":1},"constructor":{"09":1},"toString":{"09":1}}}');
        const p = SI.patterns({ today: TODAY, days: 7, kind: 'all', seen: seenW, byDevice: byW });
        assert.equal(p.freq.total, 2, 'seen 에 실제로 있는 두 번호만(toString 은 기록에 없으니 안 센다)');
        assert.doesNotThrow(() => SI.status({ today: TODAY, subs: [{ type: 'fcm', token: 't', deviceId: '__proto__', updatedAt: at(ago(1), 9) }], seen: seenW, platformOf: SA.platformOf, subId: SA.subId }));
        assert.doesNotThrow(() => SI.jobs({ today: TODAY, days: 7, kind: 'all', seen: seenW, byDevice: byW, usage: byW, affMap: { constructor: '해양경찰' }, navPrefix: 'tab.' }));
        assert.equal(({}).first, undefined); assert.equal(weird.kind, undefined);
    });

    // 아래 넷은 독립 검토(2026-12-14)가 짚은 것과, 검토자가 코드를 일부러 망가뜨려도 시험이 못 잡은 자리(경계값)다.
    await check('① 틀린 값·이름 없는 줄 — 틀린 시각은 건너뛰고(서버가 죽지 않는다) · 번호도 고유값도 없는 줄끼리 한 대로 뭉치지 않고 · 등록 폰 중 관리자 폰 수를 따로 준다', () => {
        const seenR = { dev_0000ADM1: { first: ago(9), last: ago(0), kind: 'android', admin: true }, dev_0000000A: { first: ago(9), last: ago(40), kind: 'android' } };
        const st = SI.status({ today: TODAY, seen: seenR, platformOf: SA.platformOf, subId: SA.subId, subs: [
            { type: 'fcm', token: 'a', deviceId: 'dev_0000000A', updatedAt: 1e20 },   // 날짜가 될 수 없는 숫자 → 새 기록의 40일 전을 쓴다
            { type: 'fcm', token: 'b', deviceId: 'dev_0000ADM1', updatedAt: 'x' },
            { type: 'web' }, { type: 'web', updatedAt: -1e20 }                        // 번호도 고유값도 없는 줄 둘
        ] });
        assert.deepStrictEqual(st.all, { registered: 4, d30: 1, d60: 1, dormant: 0, unknown: 2 }, '이름 없는 두 줄은 두 대(하나로 뭉치지 않는다) · 날짜를 모르니 「모름」');
        assert.equal(st.adminRegistered, 1); assert.equal(st.noDeviceId, 2);
        assert.equal(SI.status({ today: TODAY, seen: seenR, platformOf: SA.platformOf, subId: SA.subId, subs: [{ type: 'fcm', token: 'a', deviceId: 'dev_0000000A' }] }).adminRegistered, 0);
        const r = SI.alerts({ today: TODAY, days: 30, now: NOW, opensOf: () => ({ d: {}, anon: 0 }), seen: seenA, byDevice: {},
            sends: { 1: { at: 'abc', count: 1 }, 2: { at: 1e20, count: 1 }, 3: { at: NaN }, 4: null, 5: { at: at(ago(1), 9), count: 1 } } });
        assert.deepStrictEqual([r.sends.map((x) => x.sid), r.unfinished], [['5'], 0], '시각이 틀린 줄은 목록에도 「마무리 없음」에도 넣지 않는다');
    });

    await check('① 특보 반응 — 누르기까지의 경계(300초·1800초) · 앞 3시간이 기록을 시작한 날에 걸치면 견주지 않는다(null) · 종류 이름이 __proto__ 여도 한 줄', () => {
        const one = (d) => SI.alerts({ today: TODAY, days: 30, now: NOW, sends: { 9: { at: at(ago(1), 9), count: 9, missed: 0, tid: '__proto__' } }, opensOf: () => ({ d, anon: 0 }), seen: seenA, byDevice: {} });
        assert.deepStrictEqual(one({ a: 300, b: 301, c: 1800, d: 1801, e: 0 }).delay, { m5: 2, m30: 2, later: 1, total: 5 });
        assert.deepStrictEqual(one({ a: 1 }).byType, [{ tid: '__proto__', sends: 1, count: 9, opened: 1 }]);
        // 기록 시작 = 1일 전. ①그날 14시 발송 ②오늘 01시 발송(앞 칸 22·23·00시가 시작일에 걸침) → 앞을 못 견준다 / ③오늘 03시 발송(앞 칸 00·01·02시 = 전부 오늘) → 견준다
        const seenS = { dev_0000000A: { first: ago(1), last: ago(0), kind: 'android' } };
        const byS = { [ago(1)]: { dev_0000000A: { '13': 1, '23': 1 } }, [ago(0)]: { dev_0000000A: { '02': 1, '04': 1 } } };
        const r = SI.alerts({ today: TODAY, days: 30, now: NOW, opensOf: () => ({ d: {}, anon: 0 }), seen: seenS, byDevice: byS,
            sends: { 1: { at: at(ago(1), 14), count: 1 }, 2: { at: at(ago(0), 1), count: 1 }, 3: { at: at(ago(0), 3), count: 1 } } });
        assert.deepStrictEqual(r.sends.map((x) => [x.sid, x.before, x.after]), [['3', 1, 1], ['2', null, 1], ['1', null, 0]]);
        assert.equal(SI.alerts({ today: TODAY, days: 30, now: NOW, opensOf: () => ({ d: {}, anon: 0 }), seen: {}, byDevice: {}, sends: { 3: { at: at(ago(0), 3), count: 1 } } }).sends[0].before, null, '새 기록이 아예 없으면 견줄 것이 없다');
    });

    await check('① 직군 — 설문에 「소속 미정」이라고 답한 폰은 이용률에서 빼고 · 소속 이름이 __proto__ 여도 한 줄로 센다', () => {
        const r = SI.jobs({ today: TODAY, days: 30, kind: 'all', seen: {}, byDevice: {}, navPrefix: 'tab.',
            usage: { [ago(1)]: { dev_1: { x: 2 }, dev_2: { x: 1 }, dev_3: { y: 4 } } }, affMap: { dev_1: '__proto__', dev_2: '__proto__', dev_3: ' 소속 미정 ', dev_4: '해양경찰' } });
        assert.deepStrictEqual(r.rows, [{ name: '__proto__', devices: 2, events: 3, top: 'x' }, { name: '소속 미정', devices: 1, events: 4, top: 'y' }]);
        assert.deepStrictEqual(r.rate, [{ name: '__proto__', respondents: 2, used: 2 }, { name: '해양경찰', respondents: 1, used: 0 }]);
        assert.equal(r.respondents, 3, '「소속 미정」이라고 답한 폰은 답한 폰 수에도 넣지 않는다');
    });

    await check('① 눈에 띄는 점 — 앞 3시간이 5대는 돼야 · 1.2배는 돼야 · 직군은 쓴 폰 3대부터 · 휴면이 0이면 적지 않는다(억지로 채우지 않는다)', () => {
        const mk = (before, after, devices, dormant) => CSI.highlights({ alerts: { sends: [{ at: at(ago(1), 14, 20), tid: 'publish', alert: '풍랑주의보', before, after }] },
            jobs: { rows: [{ name: '해양경찰', devices, events: devices * 4 }, { name: '소속 미정', devices: 99, events: 9999 }] }, status: { all: { dormant }, dormantDays: 60 } });
        assert.deepStrictEqual(mk(4, 40, 2, 0), [], '앞 4대 · 쓴 폰 2대 · 휴면 0 → 아무것도 없다');
        assert.deepStrictEqual(mk(5, 5, 2, 0), [], '1.0배');
        assert.deepStrictEqual(mk(10, 11, 2, 0), [], '1.1배');
        assert.deepStrictEqual(mk(null, 40, 2, 0), [], '앞을 못 견주는 푸시');
        assert.deepStrictEqual(mk(5, null, 2, 0), [], '아직 3시간이 안 지난 푸시');
        const full = mk(5, 6, 3, 7);
        assert.equal(full.length, 3);
        assert.ok(/03\.30 14:20 푸시\(풍랑주의보 · 발표\) — 보낸 시\(時\)부터 3시간 접속이 그 앞 3시간의 <b>1\.2배<\/b>/.test(full[0]), full[0]);
        assert.ok(full[1].includes('<b>해양경찰</b> (4.0건)'), '소속 미정은 한 대당이 더 커도 내세우지 않는다: ' + full[1]);
        assert.ok(full[2].includes('60일 넘게 안 연 휴면 폰 <b>7대</b>'));
    });

    // ---- 4단계 계산
    const STG = ['start', 'zone', 'zone_done', 'push', 'tide', 'wx', 'done'];
    await check('① 처음 설정 과정 — 대목마다 폰 수 · 관리자 폰 제외 · 틀린 날짜·모르는 대목은 안 센다 · 기록 시작 = 가장 이른 날짜 · 기록이 없으면 null', () => {
        const ob = JSON.parse('{"__proto__":{"start":"2026-03-02"}}');
        Object.assign(ob, {
            dev_a: { start: '2026-03-10', zone: '2026-03-10', zone_done: '2026-03-11', done: '2026-03-12' }, dev_b: { start: '2026-03-05' },
            dev_adm: { start: '2026-03-01', done: '2026-03-01' }, dev_bad: null, dev_c: { start: '틀림', zone: '2026-03-20', other: '2026-03-01' }, dev_d: { other: '2026-03-01' }
        });
        const r = SI.funnel({ onboard: ob, seen: { dev_adm: { admin: true } }, stages: STG });
        assert.deepStrictEqual(r.stages.map((x) => x.id), STG, '차례는 넘겨받은 그대로');
        assert.deepStrictEqual(r.stages.map((x) => x.n), [3, 2, 1, 0, 0, 0, 1], '__proto__ 이름의 폰·dev_a·dev_b 가 시작 / dev_a·dev_c 가 관심해역');
        assert.equal(r.devices, 4, '대목이 하나라도 적힌 폰(관리자 폰·빈 줄·모르는 대목뿐인 폰 제외)');
        assert.equal(r.since, '2026-03-02');
        assert.deepStrictEqual(SI.funnel({ onboard: {}, seen: {}, stages: STG }), { stages: STG.map((id) => ({ id, n: 0 })), devices: 0, since: null });
        assert.deepStrictEqual(SI.funnel({ stages: STG }).devices, 0, '기록이 아예 안 와도 죽지 않는다');
    });
    await check('① 관심해역(모든 폰) — 최근 30일 안에 온 폰만(29일 전까지) · 관리자 폰·기록에 없는 폰 제외 · 「전부 켬」은 안 고른 폰 · 같은 해역 두 번은 한 번 · 모르는 해역은 안 센다 · 많은 순', () => {
        const seen = { p1: { last: ago(0) }, p2: { last: ago(29) }, p3: { last: ago(30) }, adm: { last: ago(0), admin: true }, p5: { last: ago(1) }, p6: { last: ago(1) }, p7: { last: ago(-1) }, p8: { last: '틀림' } };
        const zones = { p1: { z: ['가', '나', '가'] }, p2: { all: true }, p3: { z: ['가'] }, adm: { z: ['가'] }, p5: { z: ['나', '모르는해역', '__proto__'] }, ghost: { z: ['가'] }, p6: { z: '가' }, p7: { z: ['다'] }, p8: { z: ['다'] }, p9: null };
        const r = SI.zonesAll({ today: TODAY, zones, seen, all: ['가', '나', '다'] });
        assert.deepStrictEqual(r, { devices: 3, picked: 2, notPicked: 1, counts: [{ zone: '나', n: 2 }, { zone: '가', n: 1 }, { zone: '다', n: 0 }] });
        assert.deepStrictEqual(SI.zonesAll({ today: TODAY, zones: {}, seen: {}, all: ['가'] }), { devices: 0, picked: 0, notPicked: 0, counts: [{ zone: '가', n: 0 }] });
        assert.deepStrictEqual(SI.zonesAll({ today: TODAY, zones: { p1: { z: [] } }, seen, all: ['가', '나'] }).counts.map((c) => c.zone), ['가', '나'], '같은 수면 넘겨받은 차례 그대로');
    });
    await check('① 머문 시간 — 기간 안만(오늘부터 days일) · 폰 종류로 거르기 · 틀린 숫자는 0 · 모르는 탭은 버린다 · 기록 시작은 기간과 관계없이 가장 이른 날', () => {
        const D = {
            [ago(0)]: { android: { n: 2, sec: 200, b: [0, 2, 0, 0, 0], tabs: { weather: 150, ocean_map: 50, zzz: 9, __proto__: 5 } }, ios: { n: 1, sec: 40, b: [0, 1, 0, 0, 0], tabs: { weather: 40 } }, web: 'x', tv: { n: -3, sec: NaN, b: [-1, 'a'] } },
            [ago(6)]: { android: { n: 1, sec: 3600, b: [0, 0, 0, 0, 1], tabs: {} } },
            [ago(7)]: { android: { n: 5, sec: 50, b: [5, 0, 0, 0, 0] } },
            [ago(-1)]: { android: { n: 9, sec: 9, b: [9, 0, 0, 0, 0] } },
            '날짜아님': { android: { n: 100, sec: 100, b: [100] } }
        };
        const tabs = ['weather', 'ocean_map', 'ocean_life', 'news_hub'];
        const r = SI.dwell({ today: TODAY, days: 7, kind: 'all', dwell: D, tabs });
        assert.deepStrictEqual(r, { n: 4, sec: 3840, buckets: [0, 3, 0, 0, 1], tabs: [{ id: 'weather', sec: 190 }, { id: 'ocean_map', sec: 50 }, { id: 'ocean_life', sec: 0 }, { id: 'news_hub', sec: 0 }], since: ago(7) });
        const ios = SI.dwell({ today: TODAY, days: 7, kind: 'ios', dwell: D, tabs });
        assert.deepStrictEqual([ios.n, ios.sec, ios.buckets, ios.tabs[0].sec], [1, 40, [0, 1, 0, 0, 0], 40]);
        assert.equal(SI.dwell({ today: TODAY, days: 30, kind: 'all', dwell: D, tabs }).n, 9, '7일 전 것도 30일 기간에는 든다 · 내일 날짜는 안 든다');
        assert.equal(SI.dwell({ today: TODAY, days: 7, kind: 'web', dwell: D, tabs }).n, 0, '글자로 깨진 칸은 건너뛴다');
        assert.deepStrictEqual(SI.dwell({ today: TODAY, days: 30, kind: 'all', dwell: {}, tabs }), { n: 0, sec: 0, buckets: [0, 0, 0, 0, 0], tabs: tabs.map((id) => ({ id, sec: 0 })), since: null });
        assert.equal(SI.dwell({ today: TODAY, days: 30, kind: 'all', tabs }).since, null, '기록이 아예 안 와도 죽지 않는다');
    });
    await check('① 다시 오는 비율 — 오래된 날짜를 지운 뒤에는, 남은 가장 이른 날보다 앞서 처음 온 폰을 「새로 온 폰」에 넣지 않는다(지워진 날을 「안 왔다」로 세지 않게)', () => {
        const seen = { dev_0000OLD0: { first: ago(100), last: ago(100), kind: 'android' }, dev_0000NEWX: { first: ago(40), last: ago(20), kind: 'android' }, dev_0000NEWY: { first: ago(30), last: ago(23), kind: 'android' } };
        const kept = { [ago(30)]: { dev_0000NEWY: { '09': 1 } }, [ago(23)]: { dev_0000NEWY: { '09': 1 } }, [ago(20)]: { dev_0000NEWX: { '09': 1 } } };   // 40일 전 날짜는 지워졌다
        const cut = SI.patterns({ today: TODAY, days: 30, kind: 'all', seen, byDevice: kept }).retention;
        assert.deepStrictEqual([cut[0].cohort, cut[0].back], [1, 1], '1주: NEWY 만(30일 전 처음 · 23일 전 = 1주 뒤 창의 첫날에 다시 옴) — NEWX 는 처음 온 날의 기록이 지워져 뺀다');
        assert.deepStrictEqual([cut[1].cohort, cut[1].back], [1, 0], '2주: NEWY 만');
        const full = SI.patterns({ today: TODAY, days: 30, kind: 'all', seen, byDevice: Object.assign({ [ago(40)]: { dev_0000NEWX: { '09': 1 } } }, kept) }).retention;
        assert.deepStrictEqual([full[0].cohort, full[0].back], [2, 1], '지우지 않았으면 NEWX 도 든다(40일 전 처음 · 1주 뒤 창에 안 옴)');
    });

    // ------------------------------------------------------------------ ②③ 조회 주소 · 저장
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-insight-'));
    const dataDir = path.join(tmp, 'data'); fs.mkdirSync(dataDir);
    let server, web, browser;
    try {
        // 자료 파일은 전부 임시 폴더로(서비스·라우터가 불러올 때 경로를 정하므로 그 전에 바꾼다 — test_device_activity 와 같은 방식)
        const cfgPath = require.resolve(path.join(root, 'local_server/config/server_config'));
        const realCfg = require(cfgPath);
        const FILES = {}; Object.keys(realCfg.FILES).forEach((k) => { FILES[k] = path.join(dataDir, path.basename(realCfg.FILES[k])); });
        require.cache[cfgPath].exports = Object.assign({}, realCfg, { DATA_DIR: dataDir, FILES });
        delete require.cache[require.resolve(path.join(root, 'local_server/services/subscriber_audit'))];   // 위에서 계산 도우미로 먼저 불러 둔 것 — 서버가 임시 폴더의 명단을 읽게 다시 불러오게 한다
        const authFile = path.join(root, 'local_server/services/admin_auth.js'), authMod = { exports: {} };
        vm.runInNewContext(fs.readFileSync(authFile, 'utf8'), { module: authMod, exports: authMod.exports, require: createRequire(authFile), __dirname: path.join(tmp, 'auth', 'services'), __filename: authFile,
            process: { env: { ADMIN_PASSWORD: 'test-only-password' } }, console: { log() {}, warn() {}, error() {} }, Buffer, Date, Map, setInterval: () => ({ unref() {} }), clearInterval() {} }, { filename: authFile });
        fs.mkdirSync(path.join(tmp, 'auth', 'data'), { recursive: true });
        require.cache[require.resolve(authFile)] = { id: authFile, filename: authFile, loaded: true, exports: authMod.exports };
        const token = authMod.exports.issueToken('test-only-password', false).token;

        // 서버는 「지금」으로 오늘을 정한다 → 기록은 「지금에서 며칠 전」으로 만들고, 하루 어긋나도 답이 같은 것만 본다(10일 전·45일 전·200일 전).
        const nowDay = SI.dayNum(SI.kstDay(Date.now())), rel = (n) => SI.dayStr(nowDay - n), relMs = (n) => Date.now() - n * 86400000;
        const P = 'dev_1700000000000_', dev = (x) => P + x;
        fs.writeFileSync(FILES.DEVICE_SEEN, JSON.stringify({
            [dev('reg1')]: { first: rel(50), last: rel(10), kind: 'android' }, [dev('free')]: { first: rel(12), last: rel(10), kind: 'ios' },
            [dev('adm1')]: { first: rel(50), last: rel(10), kind: 'android', admin: true }, [dev('web1')]: { first: rel(50), last: rel(10), kind: 'web' }
        }));
        fs.writeFileSync(FILES.USAGE_HOURS, JSON.stringify({ byDevice: { [rel(10)]: { [dev('reg1')]: { '09': 2 }, [dev('free')]: { '21': 1 }, [dev('adm1')]: { '09': 5 }, [dev('web1')]: { '09': 1 } } }, byFeature: {} }));
        fs.writeFileSync(FILES.SUBSCRIPTIONS, JSON.stringify([
            { type: 'fcm', token: 'tok-reg1', deviceId: dev('reg1'), updatedAt: relMs(45) },      // 갱신은 45일 전 · 새 기록은 10일 전 → 최근 30일
            { type: 'fcm', token: 'tok-old', deviceId: dev('old1'), updatedAt: relMs(200) },        // 휴면
            { type: 'web', platform: 'ios-pwa', subscription: { endpoint: 'https://web.push.apple.com/a' }, deviceId: dev('mid1'), updatedAt: relMs(45) }   // 31~60일
        ]));
        fs.writeFileSync(FILES.PUSH_SEND_LOG, JSON.stringify({ '1700000000001': { at: relMs(10), max: 3, count: 3, missed: 0, src: 'auto', tid: 'publish', alert: '풍랑주의보' } }));
        const sendMonth = new Date(relMs(10) + 9 * 3600000).toISOString().slice(0, 7);
        fs.writeFileSync(FILES.PUSH_OPENS_PREFIX + sendMonth + '.json', JSON.stringify({ '1700000000001': { d: { [dev('reg1')]: 60, [dev('adm1')]: 5 }, anon: 1 } }));

        const L = console.log; console.log = () => {};
        const app = express(); app.use(express.json());
        try { app.use(require(path.join(root, 'local_server/routes/usage'))); } finally { console.log = L; }
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        const get = (q, t) => fetch(base + '/api/admin/stats/insight' + (q || ''), { headers: t === null ? {} : { 'X-Admin-Token': t || token } });

        await check('② 조회 주소 — 관리자 열쇠가 없거나 틀리면 401(숫자를 주지 않는다)', async () => {
            const r0 = await get('', null); assert.equal(r0.status, 401); assert.equal(JSON.stringify(await r0.json()).includes('status'), false);
            assert.equal((await get('', 'wrong-token')).status, 401);
        });
        await check('② 조회 주소 — 응답 꼴과 기록에서 나온 숫자(사용 상태·최근 30일 사용자·푸시 누름·관리자 폰 제외)', async () => {
            const r = await get(''); assert.equal(r.status, 200);
            const d = await r.json();
            assert.deepStrictEqual(Object.keys(d).sort(), ['alerts', 'days', 'dwell', 'jobs', 'kind', 'onboard', 'patterns', 'record', 'status', 'today', 'widgets', 'zones']);
            assert.equal(d.days, 30); assert.equal(d.kind, 'all'); assert.match(d.today, /^\d{4}-\d{2}-\d{2}$/);
            assert.deepStrictEqual(d.status.all, { registered: 3, d30: 1, d60: 1, dormant: 1, unknown: 0 });
            assert.deepStrictEqual(d.status.android, { registered: 2, d30: 1, d60: 0, dormant: 1, unknown: 0 });
            assert.deepStrictEqual(d.status.ios, { registered: 1, d30: 0, d60: 1, dormant: 0, unknown: 0 });
            assert.deepStrictEqual(d.status.recent30, { total: 2, registered: 1, unregistered: 1, android: 1, ios: 1 }, '등록 폰 1 + 등록 없이 쓰는 아이폰 1(관리자 폰·브라우저는 아니다)');
            assert.equal(d.status.web30, 1);
            assert.equal(d.patterns.freq.total, 3, '관리자 폰을 뺀 3대(등록 폰·등록 없는 폰·브라우저)');
            assert.equal(d.patterns.hours.length, 24); assert.equal(d.patterns.daily.length, 30); assert.equal(d.patterns.retention.length, 4);
            assert.equal(d.alerts.sends.length, 1);
            assert.deepStrictEqual([d.alerts.sends[0].count, d.alerts.sends[0].opened, d.alerts.sends[0].anon], [3, 1, 1], '누른 폰 2대 중 관리자 폰을 뺀 1대');
            assert.ok(d.record.start && d.record.days >= 50);
            // 4단계 칸 — 기록이 아직 없을 때의 꼴(0 이 아니라 「언제부터」가 null)
            assert.deepStrictEqual([d.onboard.devices, d.onboard.since, d.onboard.stages.map((x) => x.id)], [0, null, STG]);
            assert.deepStrictEqual([d.zones.devices, d.zones.counts.length], [0, 48], '해역 이름 48곳이 0 으로 온다');
            assert.deepStrictEqual([d.dwell.n, d.dwell.since, d.dwell.tabs.map((x) => x.id)], [0, null, ['weather', 'ocean_map', 'ocean_life', 'news_hub']]);
        });
        await check('② 조회 주소 — 기간은 7·30·90 만, 종류는 android·ios·web 만 받는다(그 밖은 30일·전체)', async () => {
            const j = async (q) => (await get(q)).json();
            assert.equal((await j('?days=7')).patterns.daily.length, 7); assert.equal((await j('?days=90')).patterns.daily.length, 90);
            for (const bad of ['?days=0', '?days=100000', '?days=abc', '?days=-7', '?days=7.5']) assert.equal((await j(bad)).days, 30, bad);
            assert.equal((await j('?days=7')).alerts.sends.length, 0, '10일 전 푸시는 7일 기간 밖');
            const ios = await j('?kind=ios'); assert.equal(ios.kind, 'ios'); assert.equal(ios.patterns.freq.total, 1);
            assert.equal(ios.status.all.registered, 3, '사용 상태는 종류를 골라도 전체 그대로(그 안에서 ANDROID·iOS 를 따로 준다)');
            for (const bad of ['?kind=__proto__', '?kind=tv', '?kind=', '?kind[]=ios']) assert.equal((await j(bad)).kind, 'all', bad);
        });

        await check('③ 일별 구독 기록 — 사용 상태 칸(use)이 화면과 같은 계산으로 붙고, 종전 칸은 그대로다', () => {
            const L2 = console.log; console.log = () => {};
            try { require(path.join(root, 'local_server/services/subscriber_snapshot')).takeSnapshot(); } finally { console.log = L2; }
            const snap = JSON.parse(fs.readFileSync(FILES.SUBSCRIBER_STATS, 'utf8')), row = snap[Object.keys(snap)[0]];
            assert.deepStrictEqual([row.use.recent30, row.use.d30, row.use.d60, row.use.dormant], [2, 1, 1, 1]);
            assert.ok(row.use.recordDays >= 50 && row.use.recordDays <= 52, '그날이 새 기록 며칠째였나(50일 전 시작): ' + row.use.recordDays);
            assert.deepStrictEqual(Object.keys(row.use).sort(), ['d30', 'd60', 'dormant', 'recent30', 'recordDays']);
            assert.deepStrictEqual([row.total, row.fcm, row.web, typeof row.active, typeof row.android, typeof row.ios], [3, 2, 1, 'number', 'object', 'object']);
        });
        await check('③ 접속 기록 저장 — 깨진 파일은 옮겨 두고 빈 기록으로 시작한다(덮어쓰지 않는다) · 쓰기는 임시 파일을 거친다', () => {
            const svcPath = require.resolve(path.join(root, 'local_server/services/device_activity'));
            require(svcPath).stop(); delete require.cache[svcPath];
            fs.writeFileSync(FILES.DEVICE_SEEN, '{"반쯤 쓰다 만');
            fs.writeFileSync(FILES.USAGE_HOURS, '[1,2,3]');   // JSON 이지만 객체 꼴이 아님
            const E = console.error; console.error = () => {};
            let DA; try { DA = require(svcPath); DA.init(); } finally { console.error = E; }
            assert.deepStrictEqual(DA.getSeenSnapshot(), {});
            const kept = fs.readdirSync(dataDir).filter((f) => /\.broken-\d+$/.test(f)).sort();
            assert.equal(kept.length, 2, kept.join(','));
            assert.equal(fs.readFileSync(path.join(dataDir, kept.find((f) => f.startsWith('device_seen'))), 'utf8'), '{"반쯤 쓰다 만', '깨진 내용이 그대로 남아 있다');
            assert.equal(fs.existsSync(FILES.DEVICE_SEEN), false, '옮겨 뒀으니 제자리에는 없다');
            DA.touch({ deviceId: dev('new1'), kind: 'android', kstDate: new Date('2026-01-15T09:05:00Z') });
            const src = fs.readFileSync(svcPath, 'utf8');
            assert.ok(/writeFileAtomic\(FILES\.DEVICE_SEEN/.test(src) && /writeFileAtomic\(FILES\.USAGE_HOURS/.test(src) && !/fsp\.writeFile|fs\.writeFileSync\(FILES/.test(src), '두 파일 모두 임시 파일 쓰기 한 길로만');
            DA.flushSync(); DA.stop();
            assert.deepStrictEqual(Object.keys(JSON.parse(fs.readFileSync(FILES.DEVICE_SEEN, 'utf8'))), [dev('new1')]);
            assert.equal(fs.readdirSync(dataDir).filter((f) => /\.tmp$/.test(f)).length, 0, '임시 파일이 남지 않는다');
            assert.equal(fs.readdirSync(dataDir).filter((f) => /\.broken-\d+$/.test(f)).length, 2, '옮겨 둔 것은 그대로');
        });

        // ------------------------------------------------------------------ ④ 화면
        // 화면에는 정해 둔 숫자를 준다(위 ①의 계산 함수로 만든 응답 — 꼴이 서버와 같다). 장면: rich(기록이 넉넉함) · early(기록 3일째) · fail(서버 오류)
        const manySends = {}; for (let i = 0; i < 25; i++) manySends[String(2000000000000 + i)] = { at: at(ago(2), 1, i), max: 10, count: 10, missed: 0, src: 'auto', tid: i % 2 ? 'time_ef_change' : 'active', alert: '풍랑주의보' };
        const richSends = Object.assign({}, sends, manySends, { '1000000000007': { at: at(ago(4), 9, 0), max: 5, count: 5, missed: 0, src: 'manual', tid: 'custom', title: '<img src=x onerror="window.__xss=1">공지' } });
        const hrsRich = JSON.parse(JSON.stringify(hrs));
        ['dev_0000000D', 'dev_0000000E', 'dev_0000000F', 'dev_0000000G', 'dev_0000000H', 'dev_0000000J'].forEach((id) => { seenA[id] = { first: ago(9), last: ago(1), kind: 'android' }; });
        Object.assign(hrsRich[ago(1)], { dev_0000000D: { '11': 1, '14': 1 }, dev_0000000E: { '12': 1, '15': 1 }, dev_0000000F: { '13': 1, '15': 1 }, dev_0000000G: { '13': 1, '16': 1 }, dev_0000000H: { '14': 1 }, dev_0000000J: { '15': 1 }, dev_0000000B: { '13': 1, '15': 1 }, dev_0000000C: { '14': 1, '16': 1 } });
        const subsRich = [sub('r1', 'dev_0000000A', ago(2)), sub('r2', 'dev_0000000C', ago(40)), sub('r3', 'dev_0000ZZZ1', ago(70)), sub('r4', 'dev_0000ZZZ2', ago(300)), sub('r5', '', ago(3)), sub('r6', 'dev_0000ADM1', ago(1)), iosSub('https://web.push.apple.com/b', 'dev_0000000B', ago(1))];
        const usageRich = { [ago(1)]: { dev_0000000A: { 'ocean.wind': 30, 'tab.weather': 5 }, dev_0000000B: { 'ocean.wind': 12 }, dev_0000000C: { 'ocean.wave': 9, 'tab.ocean_map': 2 }, dev_0000000D: { 'ocean.wave': 3 }, dev_0000000E: { 'ocean.wave': 1 } } };
        const affRich = { dev_0000000A: '해양경찰', dev_0000000B: '해양경찰', dev_0000000C: '해양경찰', dev_0000000D: '어업종사자', dev_0000000E: '<b>굵게</b>', dev_0000NONE: '어업종사자' };
        // 4단계 화면용: 처음 설정 과정(관리자 폰 한 대는 빠진다) · 관심해역(최근 30일 안에 온 폰만) · 머문 시간(어제 + 20일 전)
        const obRich = { dev_0000ADM1: { start: ago(5), done: ago(5) } };
        [7, 7, 6, 2, 5, 4, 3].forEach((cnt, si) => { for (let i = 0; i < cnt; i++) { const id = 'dev_ob' + i; (obRich[id] = obRich[id] || {})[STG[si]] = ago(6 - (i % 3)); } });
        const ZALL = ['부산앞바다', '거제시동부앞바다', '<b>울산</b>앞바다', '제주도남쪽먼바다'];
        const znRich = { dev_0000DAY1: { z: ['부산앞바다', '거제시동부앞바다'], at: ago(0) }, dev_0000OFT1: { z: ['부산앞바다'], at: ago(0) }, dev_0000OFT2: { z: ['부산앞바다', '<b>울산</b>앞바다'], at: ago(0) },
            dev_0000SOM1: { all: true, at: ago(0) }, dev_0000SOM2: { all: true, at: ago(3) }, dev_0000ADM1: { z: ['제주도남쪽먼바다'], at: ago(0) }, dev_00000OLD: { z: ['제주도남쪽먼바다'], at: ago(START) } };
        const dwRich = { [ago(1)]: { android: { n: 6, sec: 600, b: [1, 3, 2, 0, 0], tabs: { weather: 300, ocean_map: 200, ocean_life: 60, news_hub: 40 } }, ios: { n: 2, sec: 2000, b: [0, 1, 0, 0, 1], tabs: { weather: 500, ocean_map: 1500 } } },
            [ago(20)]: { android: { n: 4, sec: 100, b: [4, 0, 0, 0, 0], tabs: { weather: 100 } } } };
        // 위젯(2026-12-29) — 기록 40일째. DAY1 은 특보+조석, OFT1 은 글자형, OFT2 는 사흘 만에 지움, SOM1 은 소식 끊김
        const wg = (k, a, z, h) => Object.assign({ i: a, k, a: ago(a), h, full: true }, z == null ? {} : { z: ago(z) });
        const wgRich = { start: ago(39), at: at(TODAY, 9, 12), dev: { dev_0000DAY1: { last: ago(0), font: 'medium', ws: [wg('warn', 39, null, 57), wg('graph5', 5, null, 60)] }, dev_0000OFT1: { last: ago(0), font: 'large', ws: [wg('text3', 20, null, 34)] },
            dev_0000OFT2: { last: ago(0), font: 'small', ws: [wg('warn', 12, 9, 25)] }, dev_0000SOM1: { last: ago(10), font: 'small', ws: [wg('warn', 30, null, 57)] } } };
        /** 화면에 줄 응답을 계산 함수로 만든다. @param {string} scene @param {number} days @param {string} kind @returns {object} [연계] ← 아래 가짜 서버 */
        const build = (scene, days, kind) => {
            const early = scene === 'early';
            const seen = early ? { dev_0000000A: { first: ago(2), last: ago(0), kind: 'android' } } : Object.assign({}, seenP, seenA);
            const byDev = early ? { [ago(2)]: { dev_0000000A: { '09': 1 } }, [ago(0)]: { dev_0000000A: { '10': 1 } } } : Object.assign({}, byDevice, { [ago(1)]: Object.assign({}, byDevice[ago(1)], hrsRich[ago(1)]) });
            return {
                today: TODAY, days, kind, record: SI.recordInfo(seen, TODAY),
                status: SI.status({ today: TODAY, subs: early ? [sub('e1', 'dev_0000000A', ago(0))] : subsRich, seen, platformOf: SA.platformOf, subId: SA.subId }),
                patterns: SI.patterns({ today: TODAY, days, kind, seen, byDevice: byDev }),
                alerts: SI.alerts({ today: TODAY, days, now: NOW, sends: early ? {} : richSends, opensOf, seen, byDevice: byDev }),
                jobs: SI.jobs({ today: TODAY, days, kind, seen, byDevice: byDev, usage: early ? {} : usageRich, affMap: early ? {} : affRich, navPrefix: 'tab.' }),
                onboard: SI.funnel({ onboard: early ? {} : obRich, seen, stages: STG }),
                zones: SI.zonesAll({ today: TODAY, zones: early ? {} : znRich, seen, all: ZALL }),
                dwell: SI.dwell({ today: TODAY, days, kind, dwell: early ? {} : dwRich, tabs: ['weather', 'ocean_map', 'ocean_life', 'news_hub'] }),
                widgets: SI.widgets({ today: TODAY, days, data: early ? { start: null, at: 0, dev: {} } : wgRich, seen })
            };
        };
        let scene = 'rich', slowKind = ''; const asked = [];   // slowKind = 이 종류를 묻는 요청만 늦게 답한다(늦게 온 답 시험)
        web = express();
        web.get('/api/admin/stats/insight', (req, res) => { asked.push(req.url); if (scene === 'fail') return res.status(500).json({ error: 'x' });
            const body = build(scene, Number(req.query.days) || 30, req.query.kind || 'all');
            if (slowKind && req.query.kind === slowKind) setTimeout(() => res.json(body), 700); else res.json(body); });
        web.get('/api/push-subscriber-stats', (req, res) => res.json({ totalSubscribers: 6, activeSubscribers: 5, masterOffCount: 1, osBlockedCount: 0, recent30Count: 3, fcmCount: 5, webCount: 1, typhoonOptIn: 1, zoneCounts: {},
            platforms: { android: { total: 5, active: 4, masterOff: 1, osBlocked: 0, recent30: 2 }, ios: { total: 1, active: 1, masterOff: 0, osBlocked: 0, recent30: 1 } } }));
        web.get('/api/subscriber-history', (req, res) => res.json({
            [ago(30)]: { total: 4, fcm: 4, web: 0, active: 4, masterOff: 0, osBlocked: 0, android: { active: 4 }, ios: { active: 0 }, use: { recent30: 1, d30: 1, d60: 0, dormant: 0, recordDays: 30 } },
            [ago(1)]: { total: 6, fcm: 5, web: 1, active: 7, masterOff: 1, osBlocked: 0, android: { active: 6 }, ios: { active: 1 } } }));
        web.get('/api/subscriber-events', (req, res) => res.json({}));
        web.get('/api/admin/subscriber-audit', (req, res) => res.json({}));
        web.get('/api/stats/affiliations', (req, res) => res.json({ order: [], distribution: [{ name: '해양경찰', count: 3 }, { name: '어업종사자', count: 2 }], totalRespondents: 5 }));
        web.get('/api/stats/visitors', (req, res) => res.json({}));
        web.get('/api/push-history', (req, res) => res.json([]));
        web.get('/api/stats/usage', (req, res) => { asked.push(req.url); res.json({ period: 'daily', start: req.query.start, end: req.query.end, affiliation: '전체', affiliationOrder: ['소속 미정'], trend: [{ bucket: ago(1), total: 55 }], trendByFeature: {}, byAffiliation: { '소속 미정': 55 },
            affiliationDistribution: [{ name: '소속 미정', total: 55 }], byFeature: { 'ocean.wind': 42, 'ocean.wave': 13 }, byNav: { 'tab.weather': 30, 'tab.ocean_map': 10 }, totalEvents: 55, topFeature: { key: 'ocean.wind', count: 42 }, deviceCount: 5, assignedDeviceCount: 0, unassignedDeviceCount: 5, excludedAdminDevices: 0 }); });
        web.get('/', (req, res) => res.sendFile(path.join(root, 'client/index2.html')));
        web.use(express.static(path.join(root, 'client')));
        web.use('/api', (req, res) => res.status(404).json({ ok: false }));
        const ws = web.listen(0, '127.0.0.1'); await new Promise((r) => ws.once('listening', r));
        const wbase = 'http://127.0.0.1:' + ws.address().port;
        try {
            const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
            browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
            const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, timezoneId: 'Asia/Seoul' }), pg = await ctx.newPage(), errors = [];
            pg.on('pageerror', (e) => errors.push(e.message));
            await pg.route('**/*', (r) => r.request().url().startsWith(wbase) ? r.continue() : r.abort());
            await pg.goto(wbase + '/');
            await pg.waitForFunction(() => window.AdminStatsInsight && typeof renderUnifiedComprehensiveStats === 'function' && typeof renderUsageStatsContent === 'function', null, { timeout: 20000 });
            /** 종합 통계를 새로 연다(다른 화면은 가린다). @returns {Promise<void>} [연계] ← ④ */
            const openStats = async () => {
                await pg.evaluate(() => {
                    [...document.body.children].forEach((e) => { if (e.id !== 'csi-host') e.style.display = 'none'; });
                    let h = document.getElementById('csi-host');
                    if (!h) { h = document.createElement('div'); h.id = 'csi-host'; h.style.cssText = 'width:412px;box-sizing:border-box;padding:10px;background:#0c1120;min-height:900px'; document.body.appendChild(h); document.body.style.overflow = 'auto'; }
                    renderUnifiedComprehensiveStats(h);
                });
                await pg.waitForFunction(() => !document.querySelector('#comp-stats-sub-content .fa-spin'), null, { timeout: 10000 });
            };
            /** 탭을 사람처럼 눌러 연다. @param {string} id @returns {Promise<void>} [연계] ← ④ */
            const tab = async (id) => { await pg.click('.csi-tab[data-tab="' + id + '"]'); await pg.waitForFunction(() => !document.querySelector('#comp-stats-sub-content > .csi-empty .fa-spin, #csi-jobs-new .fa-spin, #csi-feat-extra .fa-spin, #csi-use-status .fa-spin, #csi-onboard .fa-spin, #csi-zones .fa-spin'), null, { timeout: 10000 }); await pg.waitForTimeout(150); };
            const text = (sel) => pg.evaluate((q) => { const e = document.querySelector(q); return e ? e.innerText.replace(/\s+/g, ' ').trim() : null; }, sel);
            const shot = async (name) => { if (SHOT) { await pg.waitForTimeout(400); await (await pg.$('#csi-host')).screenshot({ path: path.join(SHOT, name + '.png') }); } };

            await check('④ 틀 — 탭 7개(요약·이용자·이용 패턴·특보 반응·기능·직군·위젯) · 처음은 요약 · 종전 두 겹 탭은 없다 · 요약에는 조건 줄이 없다', async () => {
                await openStats();
                assert.deepStrictEqual(await pg.$$eval('.csi-tab', (bs) => bs.map((b) => b.innerText.trim())), ['요약', '이용자', '이용 패턴', '특보 반응', '기능', '직군', '위젯']);
                assert.deepStrictEqual(await pg.$$eval('.csi-tab.active', (bs) => bs.map((b) => b.dataset.tab)), ['summary']);
                assert.equal(await pg.$$eval('.comp-stats-sub-tab, .users-sub-tab', (x) => x.length), 0);
                assert.equal(await pg.$eval('#csi-filter', (e) => getComputedStyle(e).display), 'none');
                assert.equal(await pg.evaluate(() => typeof window.switchUsersSubTab + typeof window.switchComprehensiveStatsSubTab), 'undefinedundefined');
            });
            await check('④ 위젯 — 숫자 4칸 · 종류별 · 추이를 누르면 그날 숫자 · 기간만 고를 수 있다 · 기록이 없으면 0 이 아니라 안내', async () => {
                await openStats(); await tab('widgets');
                let t = await text('#comp-stats-sub-content');
                for (const s of ['위젯을 쓰는 기기 2대', '위젯은 모두 3개', '+3 −1', '일주일 뒤에도 남음 75%', '특보 지도 1대', '조석 그래프형 1대', '조석 글자형 1대', '특보와 조석을 함께 쓰는 기기 1대', '쓰는 기기 2대 · 놓음 0 · 지움 0', '작게 0%', '크게 50%', '오늘 소식을 보낸 기기 2대 · 마지막 소식 03.31 09:12', '끊긴 기기 1대는 뺐습니다']) assert.ok(t.includes(s), s + ' ← ' + t);
                assert.ok(!t.includes('기록 시작'), '40일째면 안내가 없다');
                assert.deepStrictEqual(await pg.$$eval('#csi-filter select', (x) => x.map((e) => e.id)), ['csi-days']);
                await shot('7_위젯');
                const box = await (await pg.$('.csi-trend')).boundingBox();
                await pg.locator('.csi-trend').click({ position: { x: box.width * (4 + 292 * 17 / 29) / 300, y: 30 } });
                assert.ok((await text('#csi-w-day')).startsWith('3월 19일 · 쓰는 기기 4대 · 놓음 1 · 지움 0'), await text('#csi-w-day'));
                await pg.selectOption('#csi-days', '90'); await pg.waitForFunction(() => /최근 90일/.test(document.querySelector('#comp-stats-sub-content').innerText));
                assert.ok((await text('#comp-stats-sub-content')).includes('+5 −1')); await pg.selectOption('#csi-days', '30');
                scene = 'early'; await openStats(); await tab('widgets'); t = await text('#comp-stats-sub-content');
                assert.ok(t.includes('아직 위젯 소식을 보낸 휴대폰이 없습니다'), t); scene = 'rich'; await openStats();
                assert.deepStrictEqual(errors, []);
            });
            await check('④ 요약 — 숫자 4칸(최근 30일 사용자·알림 받는 사람·이용률·다시 오는 비율)과 증감 · 눈에 띄는 점 · 추이', async () => {
                const exp = build('rich', 30, 'all');
                const t = await text('#comp-stats-sub-content');
                assert.ok(t.includes('최근 30일 사용자 ' + exp.status.recent30.total + '명'), t.slice(0, 200));
                assert.ok(t.includes('등록 폰 ' + exp.status.recent30.registered + ' + 등록 없이 쓰는 폰 ' + exp.status.recent30.unregistered));
                assert.ok(t.includes('▲ ' + (exp.status.recent30.total - 1) + ' 30일 전보다'), '30일 전 일별 기록의 use.recent30(1)과 견준다');
                assert.ok(t.includes('알림 받는 사람 5명') && t.includes('▼ 2 어제보다'), '어제 기록 7 → 지금 5');
                assert.ok(t.includes('이용률 ' + Math.round(exp.status.all.d30 / exp.status.all.registered * 100) + '%'));
                const r4 = exp.patterns.retention[2]; assert.ok(r4.cohort > 0);
                assert.ok(t.includes('다시 오는 비율 ' + Math.round(r4.back / r4.cohort * 100) + '%'));
                assert.ok(/푸시\(풍랑주의보 · 발표\) — 보낸 시\(時\)부터 3시간 접속이 그 앞 3시간의 \d+\.\d배/.test(t), '눈에 띄는 점: 접속 변화');
                assert.ok(t.includes('한 대당 사용이 가장 많은 직군은 해양경찰'), '쓴 폰 3대 이상인 직군만');
                assert.ok(t.includes('60일 넘게 안 연 휴면 폰 2대'));
                assert.ok(await pg.$('#comp-stats-sub-content svg.csi-trend path'));
                await shot('1_요약');
                // 30일 전 기록이 「새 기록 30일이 차기 전」에 찍힌 것이면 견주지 않는다(작게 찍힌 값과 견줘 「크게 늘었다」로 보이지 않게)
                const hist = (use) => ({ [ago(30)]: { total: 4, use } });
                assert.ok(CSI.drawSummary(exp, null, hist({ recent30: 1, recordDays: 30 })).includes('30일 전보다'));
                assert.ok(!CSI.drawSummary(exp, null, hist({ recent30: 1, recordDays: 29 })).includes('30일 전보다'), '기록 29일째에 찍힌 값');
                assert.ok(!CSI.drawSummary(exp, null, hist({ recent30: 1 })).includes('30일 전보다'), '며칠째였는지 모르는 값');
                assert.ok(!CSI.drawSummary(exp, null, null).includes('30일 전보다'));
            });
            await check('④ 이용자 — 구독 현황이 그대로 나오고 그 안에 「사용 상태」가 접힌 채(요약 숫자 보임) · 누르면 막대 그림 · 펼침을 그 폰에 기억', async () => {
                await pg.evaluate(() => localStorage.removeItem('seagnal_admin_use_status_open'));
                await tab('users');
                await pg.waitForSelector('[data-sub-card="all"]', { timeout: 10000 });
                await pg.waitForSelector('#csi-use-toggle', { timeout: 10000 });
                const exp = build('rich', 30, 'all').status;
                assert.equal(await pg.$eval('#csi-use-toggle', (b) => b.getAttribute('aria-expanded')), 'false');
                assert.ok((await text('#csi-use-status')).includes('사용 상태 최근 30일 사용자 ' + exp.recent30.total + ' · 휴면 ' + exp.all.dormant));
                assert.equal(await pg.$$eval('#csi-use-status .csi-stack', (x) => x.length), 0, '접혀 있을 때는 막대가 없다');
                // 자리는 총계·ANDROID·iOS 카드 다음, 증감 현황 앞
                assert.ok(await pg.evaluate(() => { const u = document.getElementById('csi-use-status'), a = document.querySelector('[data-sub-card="ios"]'), t = document.getElementById('sub-diff-table');
                    return !!(a.compareDocumentPosition(u) & Node.DOCUMENT_POSITION_FOLLOWING) && !!(u.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING); }));
                await shot('2_이용자_접힘');
                await pg.click('#csi-use-toggle');
                assert.equal(await pg.$eval('#csi-use-toggle', (b) => b.getAttribute('aria-expanded')), 'true');
                assert.equal(await pg.$$eval('#csi-use-status .csi-stack', (x) => x.length), 3, '합계·ANDROID·iOS');
                const t = await text('#csi-use-status');
                assert.ok(t.includes('합계 등록 폰 ' + exp.all.registered) && t.includes('ANDROID 등록 폰 ' + exp.android.registered) && t.includes('iOS 등록 폰 ' + exp.ios.registered), t);
                assert.ok(t.includes('등록 폰 중 ' + exp.recent30.registered + ' + 알림 등록 없이 쓰는 폰 ' + exp.recent30.unregistered));
                assert.ok(t.includes('휴면 폰에도 특보 알림은 그대로 나갑니다'));
                assert.ok(t.includes('등록 줄 1개는 폰 번호가 없습니다'), '폰 번호 없는 등록 줄이 있으면 겹쳐 셀 수 있다고 알린다');
                assert.ok(t.includes('등록 폰에는 관리자 폰 1대도 들어 있습니다'), '등록 폰 막대에 관리자 폰이 섞여 있으면 몇 대인지 알린다');
                assert.equal(await pg.evaluate(() => localStorage.getItem('seagnal_admin_use_status_open')), '1');
                await shot('2_이용자_펼침');
                await tab('summary'); await tab('users'); await pg.waitForSelector('#csi-use-toggle');
                assert.equal(await pg.$eval('#csi-use-toggle', (b) => b.getAttribute('aria-expanded')), 'true', '다시 열어도 펼쳐져 있다');
                await pg.click('#csi-use-toggle');
                assert.equal(await pg.evaluate(() => localStorage.getItem('seagnal_admin_use_status_open')), '0');
                assert.equal(await pg.$$eval('#csi-use-status .csi-stack', (x) => x.length), 0);
            });
            await check('④ 이용자 — 「방문자」는 접힌 채로 있다가 펼칠 때 방문자 통계 화면이 그려진다', async () => {
                await pg.evaluate(() => localStorage.removeItem('seagnal_admin_visitors_open'));
                await tab('users');
                assert.equal(await pg.$eval('#csi-visit-body', (e) => e.style.display), 'none');
                assert.equal(await pg.$('#stats-dashboard'), null, '펼치기 전에는 그리지 않는다');
                await pg.click('#csi-visit-toggle');
                await pg.waitForSelector('#csi-visit-body #stats-loading, #csi-visit-body #stats-dashboard', { state: 'attached', timeout: 10000 });
                assert.equal(await pg.evaluate(() => localStorage.getItem('seagnal_admin_visitors_open')), '1');
                await pg.click('#csi-visit-toggle');
                assert.equal(await pg.$eval('#csi-visit-body', (e) => e.style.display), 'none');
                await pg.evaluate(() => localStorage.removeItem('seagnal_admin_visitors_open'));
            });
            await check('④ 이용 패턴 — 조건 줄 둘(기간·나눠 보기) · 빈도 무리 · 다시 오는 비율 · 시간대 24칸 · 종류를 바꾸면 서버에 다시 묻고 숫자가 바뀐다', async () => {
                await tab('patterns');
                assert.deepStrictEqual(await pg.$$eval('#csi-filter select', (x) => x.map((e) => e.id)), ['csi-days', 'csi-kind']);
                const exp = build('rich', 30, 'all').patterns;
                let t = await text('#comp-stats-sub-content');
                assert.ok(t.includes('최근 30일 안에 쓴 폰 ' + exp.freq.total + '대'));
                assert.ok(t.includes('매일형') && t.includes('자주형') && t.includes('가끔형') && t.includes('한 번형'));
                assert.ok(t.includes('1주 뒤') && t.includes(exp.retention[0].cohort + '대 중 ' + exp.retention[0].back));
                assert.equal(await pg.$$eval('.csi-hours > i', (x) => x.length), 24);
                assert.ok(t.includes('다시 깐 폰도 「새로 온 폰」으로 잡힙니다') && t.includes('기간과 관계없이 전체 기록으로 냅니다'), '다시 오는 비율의 한계를 적는다');
                await shot('3_이용패턴');
                asked.length = 0;
                await pg.selectOption('#csi-kind', 'ios');
                await pg.waitForFunction((n) => document.querySelector('#comp-stats-sub-content').innerText.includes('최근 30일 안에 쓴 폰 ' + n + '대'), build('rich', 30, 'ios').patterns.freq.total, { timeout: 10000 });
                assert.ok(asked.some((u) => /days=30&kind=ios/.test(u)), asked.join(' '));
                await pg.selectOption('#csi-days', '7');
                await pg.waitForFunction(() => document.querySelector('#comp-stats-sub-content').innerText.includes('최근 7일'), null, { timeout: 10000 });
                assert.ok(asked.some((u) => /days=7&kind=ios/.test(u)));
                await pg.selectOption('#csi-kind', 'all'); await pg.selectOption('#csi-days', '30');
                await pg.waitForFunction((n) => document.querySelector('#comp-stats-sub-content').innerText.includes('최근 30일 안에 쓴 폰 ' + n + '대'), exp.freq.total, { timeout: 10000 });
            });
            await check('④ 이용자 — 「처음 설정 과정」·「관심해역 (모든 폰)」은 접힌 채 요약 숫자가 보이고 · 누르면 막대가 나오고 · 펼침을 그 폰에 기억한다 · 해역 이름의 꺾쇠는 글자로만', async () => {
                await pg.evaluate(() => { localStorage.removeItem('seagnal_admin_onboard_open'); localStorage.removeItem('seagnal_admin_zones_all_open'); });
                await tab('users'); await pg.waitForSelector('#csi-onboard-toggle'); await pg.waitForSelector('#csi-zones-toggle');
                const exp = build('rich', 30, 'all');
                assert.deepStrictEqual(exp.onboard.stages.map((x) => x.n), [7, 7, 6, 2, 5, 4, 3], '관리자 폰은 빠진 숫자');
                assert.deepStrictEqual([exp.zones.devices, exp.zones.picked, exp.zones.notPicked], [5, 3, 2], '관리자 폰·오래 안 온 폰은 빠진 숫자');
                assert.deepStrictEqual(await pg.$$eval('#csi-onboard-toggle, #csi-zones-toggle', (bs) => bs.map((b) => b.getAttribute('aria-expanded'))), ['false', 'false']);
                assert.ok((await text('#csi-onboard')).includes('처음 설정 과정 시작 7대 → 끝까지 3대(43%)'), await text('#csi-onboard'));
                assert.ok((await text('#csi-zones')).includes('관심해역 (모든 폰) 해역을 고른 폰 3대 · 안 고른 폰 2대'), await text('#csi-zones'));
                assert.equal(await pg.$$eval('#csi-onboard .csi-bar-row, #csi-zones .csi-bar-row', (x) => x.length), 0, '접혀 있을 때는 막대가 없다');
                // 자리: 구독 현황 다음 · 방문자 앞
                assert.ok(await pg.evaluate(() => { const s = document.getElementById('csi-users-sub'), o = document.getElementById('csi-onboard'), z = document.getElementById('csi-zones'), v = document.getElementById('csi-visitors'), F = Node.DOCUMENT_POSITION_FOLLOWING;
                    return !!(s.compareDocumentPosition(o) & F) && !!(o.compareDocumentPosition(z) & F) && !!(z.compareDocumentPosition(v) & F); }));
                await pg.click('#csi-onboard-toggle');
                let t = await text('#csi-onboard');
                assert.equal(await pg.$$eval('#csi-onboard .csi-bar-row', (x) => x.length), 7, '대목 7줄');
                assert.ok(t.includes('튜토리얼 시작 7대 · 100%') && t.includes('① 관심해역 저장 6대 · 86%') && t.includes('② 특보 알림 2대 · 29%') && t.includes('끝까지 마침 3대 · 43%'), t);
                assert.ok(t.includes('알림 허용을 물어야 하는 폰에서만 나오는 대목') && t.includes('그 뒤에 튜토리얼을 연 폰만 셉니다') && t.includes('기록 시작 ' + (+exp.onboard.since.slice(5, 7)) + '월 ' + (+exp.onboard.since.slice(8)) + '일'), '숫자를 잘못 읽지 않게 하는 안내');
                await pg.click('#csi-zones-toggle');
                t = await text('#csi-zones');
                assert.ok(t.includes('고른 폰 3대 · 60%') && t.includes('안 고른 폰 2대 · 40%'), t);
                assert.ok(t.includes('부산앞바다 3대 · 100%') && t.includes('거제시동부앞바다 1대 · 33%') && t.includes('<b>울산</b>앞바다 1대 · 33%'), t);
                assert.ok(!t.includes('제주도남쪽먼바다') && t.includes('아무도 고르지 않은 해역 1곳은 줄였습니다'), '관리자 폰·오래 안 온 폰만 고른 해역은 0 → 줄인다');
                assert.equal(await pg.$('#csi-zones b:not([style])'), null, '해역 이름이 태그로 들어가지 않았다');
                assert.deepStrictEqual(await pg.evaluate(() => [localStorage.getItem('seagnal_admin_onboard_open'), localStorage.getItem('seagnal_admin_zones_all_open')]), ['1', '1']);
                await shot('2_이용자_새칸_펼침');
                await tab('summary'); await tab('users'); await pg.waitForSelector('#csi-onboard-toggle');
                assert.deepStrictEqual(await pg.$$eval('#csi-onboard-toggle, #csi-zones-toggle', (bs) => bs.map((b) => b.getAttribute('aria-expanded'))), ['true', 'true'], '다시 열어도 펼쳐져 있다');
                await pg.click('#csi-onboard-toggle'); await pg.click('#csi-zones-toggle');
                assert.deepStrictEqual(await pg.evaluate(() => [localStorage.getItem('seagnal_admin_onboard_open'), localStorage.getItem('seagnal_admin_zones_all_open')]), ['0', '0']);
                assert.equal(await pg.$$eval('#csi-onboard .csi-bar-row, #csi-zones .csi-bar-row', (x) => x.length), 0);
            });
            await check('④ 이용 패턴 — 「한 번 열면 얼마나 머무나」: 평균 · 길이별 5줄 · 탭별 시간 · 기간과 폰 종류를 따른다 · 1시간 한도를 적는다', async () => {
                await tab('patterns');
                const card = () => pg.evaluate(() => { const c = [...document.querySelectorAll('#comp-stats-sub-content .csi-card')].find((e) => e.innerText.includes('한 번 열면 얼마나 머무나')); return c ? c.innerText.replace(/\s+/g, ' ').trim() : null; });
                let t = await card();
                // 30일·전체: 12번 · 2700초 → 평균 225초 = 3분 45초
                assert.ok(t.includes('최근 30일') && t.includes('12번 열어 본 것의 평균') && t.includes('3분 45초'), t);
                assert.ok(t.includes('30초 미만 5번 · 42%') && t.includes('30초~2분 4번 · 33%') && t.includes('2~10분 2번 · 17%') && t.includes('10~30분 0번 · 0%') && t.includes('30분 넘게 1번 · 8%'), t);
                assert.ok(t.includes('특보정보 33% · 15분') && t.includes('해양종합정보 63% · 28분 20초') && t.includes('해양안전생활 2% · 1분') && t.includes('뉴스·공지·어황 1% · 40초'), t);
                assert.ok(t.includes('1시간을 넘으면 1시간으로 셉니다') && t.includes('폰별로 적지 않고') && t.includes('기록 시작 ' + (+ago(20).slice(5, 7)) + '월 ' + (+ago(20).slice(8)) + '일'), t);
                await pg.selectOption('#csi-kind', 'ios');
                await pg.waitForFunction(() => document.querySelector('#comp-stats-sub-content').innerText.includes('2번 열어 본 것의 평균'), null, { timeout: 10000 });
                assert.ok((await card()).includes('16분 40초'), '아이폰만: 2000초 ÷ 2번');
                await pg.selectOption('#csi-kind', 'all'); await pg.selectOption('#csi-days', '7');
                await pg.waitForFunction(() => document.querySelector('#comp-stats-sub-content').innerText.includes('8번 열어 본 것의 평균'), null, { timeout: 10000 });
                assert.ok((await card()).includes('5분 25초'), '7일: 20일 전 것은 빠진다 — 2600초 ÷ 8번');
                await pg.selectOption('#csi-kind', 'web');
                await pg.waitForFunction(() => document.querySelector('#comp-stats-sub-content').innerText.includes('이 기간·이 폰 종류에는 기록이 없습니다'), null, { timeout: 10000 });
                await pg.selectOption('#csi-kind', 'all'); await pg.selectOption('#csi-days', '30');
                await pg.waitForFunction(() => document.querySelector('#comp-stats-sub-content').innerText.includes('12번 열어 본 것의 평균'), null, { timeout: 10000 });
                // 그리기 조각 — 서버가 아직 이 칸을 안 주면(앱 화면만 먼저 새로 받은 경우) 「0」이 아니라 그렇다고 적는다
                assert.ok(CSI.drawDwell(undefined, 30).includes('아직 반영되지 않았습니다') && CSI.drawOnboard(undefined).body.includes('아직 반영되지 않았습니다') && CSI.drawZonesAll(undefined).body.includes('아직 반영되지 않았습니다'));
                assert.deepStrictEqual([CSI.dur(0), CSI.dur(59), CSI.dur(60), CSI.dur(95), CSI.dur(3600), CSI.dur(3700)], ['0초', '59초', '1분', '1분 35초', '1시간', '1시간 1분']);
            });
            await check('④ 늦게 온 답이 다른 탭을 덮어쓰지 않는다 · 탭을 누를 때마다 서버에 새로 묻는다(오래 열어 둔 화면에 옛 숫자가 남지 않게)', async () => {
                await tab('patterns');
                slowKind = 'ios';
                await pg.selectOption('#csi-kind', 'ios');            // 0.7초 뒤에 올 답을 기다리는 중에
                await pg.click('.csi-tab[data-tab="alerts"]');        // 다른 탭으로 옮긴다
                await pg.waitForFunction(() => /푸시별 반응/.test(document.querySelector('#comp-stats-sub-content').innerText), null, { timeout: 10000 });
                await pg.waitForTimeout(1100);
                const t = await text('#comp-stats-sub-content');
                assert.ok(t.includes('푸시별 반응') && !t.includes('얼마나 자주 쓰나'), '늦게 온 이용 패턴 답이 특보 반응 화면을 덮어썼다');
                slowKind = '';
                await tab('patterns'); await pg.selectOption('#csi-kind', 'all');
                await pg.waitForFunction((n) => document.querySelector('#comp-stats-sub-content').innerText.includes('최근 30일 안에 쓴 폰 ' + n + '대'), build('rich', 30, 'all').patterns.freq.total, { timeout: 10000 });
                asked.length = 0;
                await tab('alerts'); await tab('patterns'); await tab('alerts');   // 셋 다 같은 조건(30일·전체)을 묻는다
                assert.equal(asked.filter((u) => /stats\/insight\?days=30&kind=all/.test(u)).length, 3, asked.join(' '));
            });
            await check('④ 특보 반응 — 조건은 기간만 · 표는 20줄씩(더 보기) · 한도까지 찬 발송은 표시 · 푸시 제목의 꺾쇠는 글자로만 나온다', async () => {
                await tab('alerts');
                assert.deepStrictEqual(await pg.$$eval('#csi-filter select', (x) => x.map((e) => e.id)), ['csi-days']);
                const exp = build('rich', 30, 'all').alerts;
                assert.equal(await pg.$$eval('.csi-table tbody tr', (x) => x.length), 20);
                assert.ok((await text('#csi-alert-more')).includes((exp.sends.length - 20) + '건 남음'));
                await pg.click('#csi-alert-more');
                assert.equal(await pg.$$eval('.csi-table tbody tr', (x) => x.length), exp.sends.length);
                assert.equal(await pg.$('#csi-alert-more'), null);
                const t = await text('#comp-stats-sub-content');
                assert.ok(t.includes('기록 한도 참'), '2번 발송(받은 폰 2 · 누른 폰 2)');
                assert.ok(t.includes('+ 번호 없는 누름 3'));
                assert.ok(t.includes('마무리 기록이 없는 발송 1건'));
                assert.ok(t.includes('<img src=x onerror="window.__xss=1">공지 · 직접 발송'), '제목이 글자 그대로 보인다');
                assert.equal(await pg.evaluate(() => window.__xss), undefined); assert.equal(await pg.$('#comp-stats-sub-content img'), null);
                assert.ok(t.includes('5분 안') && t.includes('30분 안') && t.includes('그 뒤'));
                assert.ok(t.includes('시각 변경') && t.includes('발효') && t.includes('발표') && t.includes('해제') && t.includes('직접 발송'), '종류는 묶음 이름으로');
                await shot('4_특보반응');
            });
            await check('④ 기능 — 전부터 있던 사용량 통계가 그대로 나오고 그 아래 「어느 탭을 많이 누르나」「거의 안 쓰는 기능」이 붙는다', async () => {
                asked.length = 0;
                await tab('features');
                await pg.waitForSelector('#csi-feat-main #usage-root', { timeout: 10000 });
                await pg.waitForFunction(() => /어느 탭을 많이 누르나/.test(document.getElementById('csi-feat-extra').innerText), null, { timeout: 10000 });
                assert.equal(await pg.$eval('#csi-filter', (e) => getComputedStyle(e).display), 'none', '이 탭은 사용량 통계의 제 조건 줄을 쓴다');
                const t = await text('#csi-feat-extra');
                assert.ok(t.includes('특보정보 탭') && t.includes('30 · 75%') && t.includes('해양종합정보 탭') && t.includes('10 · 25%'), t.slice(0, 300));
                assert.equal(await pg.$$eval('#csi-feat-extra .csi-chips span', (x) => x.length), 10);
                assert.ok(!/옛 기능|탭 · 누름/.test(await text('#csi-feat-extra .csi-chips')), '옛 기능·탭 누름은 「안 쓰는 기능」에 넣지 않는다');
                assert.ok(asked.some((u) => /\/api\/stats\/usage\?period=daily&start=\d{4}-\d{2}-\d{2}&end=\d{4}-\d{2}-\d{2}$/.test(u)), asked.join(' '));
                await shot('5_기능');
            });
            await check('④ 직군 — 직군별 이용 표·이용률 + 전부터 있던 직군 분포 · 소속 이름의 꺾쇠는 글자로만', async () => {
                await tab('jobs');
                await pg.waitForFunction(() => /직군별 이용률/.test(document.getElementById('csi-jobs-new').innerText), null, { timeout: 10000 });
                assert.deepStrictEqual(await pg.$$eval('#csi-filter select', (x) => x.map((e) => e.id)), ['csi-days', 'csi-kind']);
                const t = await text('#csi-jobs-new');
                assert.ok(/해양경찰 3 17\.0건 /.test(t), '쓴 폰 3대 · 51건 ÷ 3 (탭 누름 제외): ' + t.slice(0, 200));
                assert.ok(t.includes('<b>굵게</b>'), '소속 이름이 글자 그대로'); assert.equal(await pg.$('#csi-jobs-new td b b'), null);
                assert.ok(t.includes('어업종사자') && t.includes('2대 중 1 · 50%'), '어업종사자: 답한 폰 2대 중 1대가 씀');
                assert.ok(await pg.$('#csi-jobs-dist #affiliation-chart'), '전부터 있던 직군 분포 도넛');
                await shot('6_직군');
            });
            await check('④ 기록이 막 시작됐을 때 — 「0」이 아니라 안내가 나온다(기록 시작 N일째 · 아직 · 푸시 없음)', async () => {
                scene = 'early'; await openStats();
                let t = await text('#comp-stats-sub-content');
                assert.ok(t.includes('기록 시작 ' + (+ago(2).slice(5, 7)) + '월 ' + (+ago(2).slice(8)) + '일(3일째)') && t.includes('30일이 차기 전에는'), t.slice(0, 300));
                assert.ok(/다시 오는 비율 아직 \d+월 \d+일부터 낼 수 있습니다/.test(t)); assert.ok(!/다시 오는 비율 0%/.test(t));
                assert.ok(t.includes('아직 내세울 만큼 기록이 쌓이지 않았습니다'));
                await shot('7_요약_기록3일째');
                await tab('patterns'); t = await text('#comp-stats-sub-content');
                assert.equal((t.match(/아직 · \d+월 \d+일부터/g) || []).length, 4, '다시 오는 비율 네 줄 모두 「아직」');
                await tab('alerts'); t = await text('#comp-stats-sub-content');
                assert.ok(t.includes('이 기간에 발송 번호가 붙어 나간 푸시가 없습니다')); assert.equal(await pg.$('.csi-table'), null);
                await tab('jobs'); t = await text('#csi-jobs-new');
                assert.ok(t.includes('이 기간에 기능을 쓴 기록이 없습니다') && t.includes('설문(소속 문항)에 답한 폰이 없습니다'));
                await tab('patterns');
                assert.ok((await text('#comp-stats-sub-content')).includes('한 번 열면 얼마나 머무나 최근 30일 아직 기록이 없습니다. 이 기능을 반영한 뒤 앱을 연 폰부터 잽니다.'), '머문 시간 — 0초가 아니라 안내');
                await tab('users'); await pg.waitForSelector('#csi-use-toggle'); await pg.click('#csi-use-toggle');
                assert.ok((await text('#csi-use-status')).includes('30일이 차기 전에는 실제보다 작게 나옵니다'));
                await pg.click('#csi-use-toggle');
                await pg.waitForSelector('#csi-onboard-toggle');
                assert.ok((await text('#csi-onboard')).includes('처음 설정 과정 아직 기록 없음') && (await text('#csi-zones')).includes('관심해역 (모든 폰) 아직 기록 없음'), '접힌 줄에 0대가 아니라 「아직 기록 없음」');
                await pg.click('#csi-onboard-toggle');
                assert.ok((await text('#csi-onboard')).includes('튜토리얼을 연 폰부터 셉니다')); assert.equal(await pg.$$eval('#csi-onboard .csi-bar-row', (x) => x.length), 0);
                await pg.click('#csi-onboard-toggle');
            });
            await check('④ 서버가 숫자를 못 주면 — 빈 화면이 아니라 실패를 적고, 구독 현황은 그대로 보인다 · 다시 열면 다시 받는다', async () => {
                scene = 'fail'; await openStats();
                assert.ok((await text('#comp-stats-sub-content')).includes('통계를 불러오지 못했습니다'));
                await tab('users'); await pg.waitForSelector('[data-sub-card="all"]');
                await pg.waitForFunction(() => /불러오지 못했습니다/.test(document.getElementById('csi-use-status').innerText), null, { timeout: 10000 });
                assert.ok(await pg.$('#sub-diff-table'), '구독 현황의 나머지는 그대로');
                assert.ok((await text('#csi-onboard')).includes('처음 설정 과정 불러오지 못했습니다') && (await text('#csi-zones')).includes('관심해역 (모든 폰) 불러오지 못했습니다'), '새 칸 둘도 실패를 적는다');
                scene = 'rich'; await openStats();
                assert.ok((await text('#comp-stats-sub-content')).includes('최근 30일 사용자 ' + build('rich', 30, 'all').status.recent30.total + '명'));
            });
            await check('④ 화면에서 난 오류가 없다', () => { assert.deepStrictEqual(errors, []); });
        } finally { ws.close(); }
    } finally { if (browser) await browser.close(); if (server) server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }

    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽음:', e); process.exit(1); });
