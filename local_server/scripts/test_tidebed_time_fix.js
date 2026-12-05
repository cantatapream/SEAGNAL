/**
 * ============================================================================
 * 파일명: local_server/scripts/test_tidebed_time_fix.js
 * 역할  : TideBED 지점 시각(slctdDt) 날짜 바로잡기(services/tidebed_time_fix.js)와 표준항 원자료 섞임 거르기
 *         (scripts/tide_hghlw_clean.js)를 고정한다. 둘 다 2026-11-29 실제 응답에서 찾은 문제다.
 *   A. 날짜 바로잡기 — 벽파진처럼 날짜만 하루 이른 줄은 고치고, 맞게 온 줄(자정 넘김·음수 조시차 포함)은 그대로
 *   B. 바텀시트·앵커 수집기 공통 입구(tide_collector.collectTideBedPages)가 돌려주기 전에 바로잡는지(코드 자리)
 *   C. 원자료 섞임 — 5곳 이상 똑같이 가진 줄은 고조·저조가 번갈아 이어지는 주인에게만 남고, 이웃끼리 자연스럽게 같은 줄(번갈아 이어짐)은 남는다 ·
 *      하루 같은 종류 4건 초과 규칙 · 다른 지점에 없는 줄은 절대 안 뺀다
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/tidebed_time_fix.js · scripts/tide_hghlw_clean.js · services/tide_collector.js(소스 읽기만)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 실행: node local_server/scripts/test_tidebed_time_fix.js
 * ============================================================================
 */
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const { fixSlctdDates } = require('../services/tidebed_time_fix');
const { cleanForeign } = require('./tide_hghlw_clean');
let pass = 0, fail = 0;
function check(name, fn) { try { fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e && e.message)); } }

// ── A. 날짜 바로잡기 ──
check('A1 벽파진 꼴(조시차 +8분, 날짜 하루 이름) → 날짜를 고친다', () => {
    const it = [{ obsrvnDt: '2027-01-03 00:00', slctdDt: '2027-01-02 00:08' }, { obsrvnDt: '2027-01-03 23:59', slctdDt: '2027-01-03 00:07' }];
    assert.strictEqual(fixSlctdDates(it), 2);
    assert.strictEqual(it[0].slctdDt, '2027-01-03 00:08');
    assert.strictEqual(it[1].slctdDt, '2027-01-04 00:07');
});
check('A2 맞게 온 줄(자정 넘김 +7분)은 그대로', () => {
    const it = [{ obsrvnDt: '2027-01-03 23:59', slctdDt: '2027-01-04 00:06' }, { obsrvnDt: '2027-01-03 00:00', slctdDt: '2027-01-03 00:07' }];
    assert.strictEqual(fixSlctdDates(it), 0);
    assert.strictEqual(it[0].slctdDt, '2027-01-04 00:06');
});
check('A3 음수 조시차(−4분)로 전날로 넘어간 줄은 맞으면 그대로, 하루 틀리면 고친다', () => {
    const ok = [{ obsrvnDt: '2027-01-03 00:02', slctdDt: '2027-01-02 23:58' }];
    assert.strictEqual(fixSlctdDates(ok), 0);
    const bad = [{ obsrvnDt: '2027-01-03 00:02', slctdDt: '2027-01-03 23:58' }];
    assert.strictEqual(fixSlctdDates(bad), 1);
    assert.strictEqual(bad[0].slctdDt, '2027-01-02 23:58');
});
check('A4 한 시간 넘는 조시차(+1시간6분, 한림 꼴)도 맞으면 그대로', () => {
    const it = [{ obsrvnDt: '2027-01-03 00:00', slctdDt: '2027-01-03 01:06' }];
    assert.strictEqual(fixSlctdDates(it), 0);
});
check('A5 obsrvnDt 없는 줄·빈 배열·배열 아님은 건드리지 않는다', () => {
    const it = [{ slctdDt: '2027-01-02 00:08' }];
    assert.strictEqual(fixSlctdDates(it), 0);
    assert.strictEqual(it[0].slctdDt, '2027-01-02 00:08');
    assert.strictEqual(fixSlctdDates([]), 0);
    assert.strictEqual(fixSlctdDates(null), 0);
});

check('A6 조시차가 ±4시간을 넘으면(형식이 바뀐 응답 등) 손대지 않는다', () => {
    const it = [{ obsrvnDt: '2027-01-03 10:00', slctdDt: '2027-01-03 22:30' }];
    assert.strictEqual(fixSlctdDates(it), 0);
    assert.strictEqual(it[0].slctdDt, '2027-01-03 22:30');
});
check('A7 초가 붙은 시각은 초를 지키고, T 로 구분된 형식은 건드리지 않는다', () => {
    const sec = [{ obsrvnDt: '2027-01-03 00:00:00', slctdDt: '2027-01-02 00:08:00' }];
    assert.strictEqual(fixSlctdDates(sec), 1);
    assert.strictEqual(sec[0].slctdDt, '2027-01-03 00:08:00');
    const t = [{ obsrvnDt: '2027-01-03T00:00', slctdDt: '2027-01-02T00:08' }];
    assert.strictEqual(fixSlctdDates(t), 0);
});
check('A8 연말·윤년 경계 — 맞게 온 줄은 그대로, 하루 틀린 줄만 고친다', () => {
    const ok = [{ obsrvnDt: '2027-12-31 23:55', slctdDt: '2028-01-01 00:03' }, { obsrvnDt: '2028-02-28 23:59', slctdDt: '2028-02-29 00:07' }];
    assert.strictEqual(fixSlctdDates(ok), 0);
    const bad = [{ obsrvnDt: '2028-03-01 00:00', slctdDt: '2028-02-28 00:08' }];
    assert.strictEqual(fixSlctdDates(bad), 1);
    assert.strictEqual(bad[0].slctdDt, '2028-03-01 00:08');
});

// ── B. 공통 입구 ──
check('B1 collectTideBedPages 가 돌려주기 전에 fixSlctdDates(allItems) 를 부른다', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'services', 'tide_collector.js'), 'utf8');
    const body = src.slice(src.indexOf('async function collectTideBedPages'), src.indexOf('async function collectTideBedData'));
    const iFix = body.indexOf('fixSlctdDates(allItems)'), iRet = body.lastIndexOf('return { items: allItems');
    assert.ok(iFix > 0, 'fixSlctdDates(allItems) 없음');
    assert.ok(iRet > iFix, 'return 보다 뒤에 있다');
});
check('B2 1년치 미리 받기 두 스크립트도 바로잡는다', () => {
    for (const f of ['collect_tidebed_verify.js', 'collect_tidebed_fullyear.js'])
        assert.ok(/fixSlctdDates\(all\)/.test(fs.readFileSync(path.join(__dirname, f), 'utf8')), f);
});

check('B3 세 앵커 수집기는 바로잡기 전 파일(timeFix 없음)의 spill 을 옆날 메우기에 쓰지 않고, 새 파일에 timeFix 를 단다', () => {
    for (const f of ['tide_field_collector.js', 'hazard_rocks_tide_collector.js', 'jeju_isolation_tide_collector.js']) {
        const src = fs.readFileSync(path.join(__dirname, '..', 'services', f), 'utf8');
        assert.ok(/readNeighbor: \(ymd\) => \{ const j = Edges\.readJson\(curvePath\(anchor\.id, ymd\)\); return j && j\.timeFix \? j : null; \}/.test(src), f + ' readNeighbor');
        assert.ok(/\.\.\.rec,\s*\n\s*timeFix: 1/.test(src), f + ' writeCurve timeFix');
    }
});

// ── C. 원자료 섞임 ──
const row = (dt, lv, hl) => ({ dt, lv, hl });
const FOREIGN = [row('2027-01-02 05:51', 2, '저조'), row('2027-01-02 13:24', 12, '고조'), row('2027-01-02 22:49', 21, '고조')];
// 실제 자료처럼 다음 날 첫 줄도 둔다(시각순 끝에 놓인 섞인 줄은 비교할 이웃이 없어 남을 수 있다 — tide_hghlw_clean.js 머리말 「한계」)
function station(own, next) { return own.concat(FOREIGN.map(r => ({ ...r })), [next]); }
check('C1 5곳 이상 섞인 줄은 주인(번갈아 이어지는 곳)에게만 남는다', () => {
    const raw = {
        OWNER: [row('2027-01-01 22:06', 20, '고조'), ...FOREIGN.map(r => ({ ...r })), row('2027-01-02 16:24', 11, '저조'), row('2027-01-03 06:53', -1, '저조')],
        S1: station([row('2027-01-02 02:53', 74, '저조'), row('2027-01-02 09:48', 257, '고조'), row('2027-01-02 15:57', 129, '저조'), row('2027-01-02 21:44', 225, '고조')], row('2027-01-03 03:58', 74, '저조')),
        S2: station([row('2027-01-02 02:37', 32, '고조'), row('2027-01-02 09:16', 13, '저조'), row('2027-01-02 15:41', 32, '고조'), row('2027-01-02 21:14', 18, '저조')], row('2027-01-03 03:53', 31, '고조')),
        S3: station([row('2027-01-02 03:00', 80, '저조'), row('2027-01-02 10:00', 300, '고조'), row('2027-01-02 16:00', 120, '저조'), row('2027-01-02 22:00', 290, '고조')], row('2027-01-03 04:00', 82, '저조')),
        S4: station([row('2027-01-02 04:00', 50, '고조'), row('2027-01-02 10:30', 10, '저조'), row('2027-01-02 16:40', 48, '고조'), row('2027-01-02 23:00', 14, '저조')], row('2027-01-03 05:00', 49, '고조'))
    };
    const removed = cleanForeign(raw);
    assert.strictEqual(raw.OWNER.length, 6, '주인 줄은 그대로');
    for (const s of ['S1', 'S2', 'S3', 'S4']) {
        assert.strictEqual(raw[s].length, 5, s + ' 은 제 줄 5개(그날 4 + 다음 날 1)만');
        assert.ok(!raw[s].some(r => r.lv === 2 || r.lv === 12 || r.lv === 21), s + ' 에 섞인 줄이 남음');
    }
    assert.strictEqual(removed.length, 12);
});
check('C1b 섞인 고조·저조 한 쌍이 번갈아 끼어 ①을 빠져나가도, 공유 줄을 가장 많이 가진 주인에게만 남는다(포항 꼴)', () => {
    const PAIR = [row('2027-01-02 13:24', 12, '고조'), row('2027-01-02 16:24', 11, '저조')];
    const owner = [row('2027-01-02 05:51', 2, '저조'), ...PAIR, row('2027-01-02 22:49', 21, '고조')];
    const victim = () => [row('2027-01-02 06:27', 9, '저조'), ...PAIR.map(r => ({ ...r })), row('2027-01-02 23:07', 21, '고조')];
    const raw = { OWNER: owner.map(r => ({ ...r })), P1: victim(), P2: victim(), P3: victim(), P4: victim() };
    // 주인의 05:51·22:49 도 5곳 공유로 만들기 위해 다른 지점에 넣어 둔다(실제: 28곳 공유) — 그 지점에서는 ①로 빠진다
    for (const k of ['P1', 'P2', 'P3', 'P4']) raw[k].push(row('2027-01-02 05:51', 2, '저조'), row('2027-01-02 22:49', 21, '고조'));
    cleanForeign(raw);
    assert.strictEqual(raw.OWNER.length, 4, '주인 4줄 그대로');
    for (const k of ['P1', 'P2', 'P3', 'P4']) assert.deepStrictEqual(raw[k].map(r => r.dt.slice(11)).sort(), ['06:27', '23:07'], k);
});
check('C2 이웃 5곳이 자연스럽게 같은 줄(번갈아 이어짐)은 남는다', () => {
    const mk = () => [row('2027-10-20 18:00', 30, '고조'), row('2027-10-21 00:00', 23, '저조'), row('2027-10-21 06:10', 31, '고조')];
    const raw = { A: mk(), B: mk(), C: mk(), D: mk(), E: mk() };
    assert.strictEqual(cleanForeign(raw).length, 0);
    for (const k of Object.keys(raw)) assert.strictEqual(raw[k].length, 3);
});
check('C3 하루 같은 종류 4건 초과면 다른 지점에도 있는 줄만 뺀다(종전 규칙)', () => {
    const raw = {
        X: [row('2027-01-02 01:00', 5, '고조'), row('2027-01-02 07:00', 6, '고조'), row('2027-01-02 12:00', 7, '고조'), row('2027-01-02 18:00', 8, '고조'), row('2027-01-02 23:00', 9, '고조')],
        Y: [row('2027-01-02 07:00', 6, '고조'), row('2027-01-02 13:00', 1, '저조')]
    };
    const removed = cleanForeign(raw);
    assert.deepStrictEqual(removed.map(r => r.code + ' ' + r.dt), ['X 2027-01-02 07:00']);
    assert.strictEqual(raw.Y.length, 2, '하루 4건 이하인 Y 는 그대로');
});
check('C4 다른 지점에 없는 줄은 하루 5건이어도 빼지 않는다', () => {
    const raw = { X: [row('2027-11-23 01:00', 5, '고조'), row('2027-11-23 05:00', 1, '저조'), row('2027-11-23 09:00', 6, '고조'), row('2027-11-23 15:00', 2, '저조'), row('2027-11-23 21:00', 7, '고조')] };
    assert.strictEqual(cleanForeign(raw).length, 0);
    assert.strictEqual(raw.X.length, 5);
});

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
