/**
 * 역할: 부이 관측 창고(services/buoy_history.js)가 값을 쌓고 · 72시간 지난 것을 버리고 · 파일에 남기고 · 다시 읽는지 확인한다.
 * [연계] services/buoy_history.js
 * [로드 순서] 시험 스크립트 — node local_server/scripts/test_buoy_history.js
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const assert = require('assert');
const bh = require('../services/buoy_history');

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + e.message); } }

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buoy-history-'));
const file = path.join(dir, 'buoy_history.json');
// 시계: 2026-12-09 02:00 한국 시각
let now = Date.UTC(2026, 11, 8, 17, 0);
const reset = () => bh._reset({ file, now: () => now });

try {
    test('시각 읽기 — 한국 시각 12자리 · marine 꼴', () => {
        assert.equal(bh.tmToMs('202612090200'), now);
        assert.ok(isNaN(bh.tmToMs('2026-12-09')));
        assert.equal(bh.marineTm('2026.12.09 01:10'), '202612090110');
        assert.equal(bh.marineTm('2026-12-09 01:10:00'), '202612090110');
        assert.equal(bh.marineTm(''), '');
    });

    test('값을 쌓고 시각 순으로 돌려준다 · 같은 시각은 빈 칸만 채운다', () => {
        reset();
        assert.equal(bh.record('22518', '202612090100', 3.6, null), true);
        assert.equal(bh.record('22518', '202612090000', 3.1, 11.2), true);
        assert.equal(bh.record('22518', '202612090100', 9.9, 12.7), true);   // 파고는 그대로, 풍속만 채움
        assert.equal(bh.record('22518', '202612090100', 3.6, 12.7), false);  // 바뀐 것 없음
        assert.deepEqual(bh.query(['22518'])['22518'], [
            { tm: '202612090000', wh: 3.1, ws: 11.2 },
            { tm: '202612090100', wh: 3.6, ws: 12.7 },
        ]);
    });

    test('결측 · 이상한 값은 쌓지 않는다', () => {
        reset();
        assert.equal(bh.record('22518', '202612090100', -99, -99.0), false);
        assert.equal(bh.record('22518', '202612090100', '', null), false);
        assert.equal(bh.record('../etc', '202612090100', 1, 1), false);
        assert.equal(bh.record('22518', '20261209', 1, 1), false);
        assert.equal(bh.record('22518', '202612050100', 1, 1), false);       // 72시간보다 오래된 것
        assert.equal(bh.record('22518', '202612090500', 1, 1), false);       // 지금보다 3시간 앞선 것
        assert.deepEqual(bh.query(['22518']), { '22518': [] });
    });

    test('sea_obs 글을 읽는다(주석 줄 · 쉼표 붙은 번호 · -99)', () => {
        reset();
        const text = [
            '#START7777',
            '# TP TM STN_ID STN_KO LON LAT WH WD WS WS_GST TW TA PA HM',
            'B 202612090100 22101, 덕적도 126.02 37.23 1.2 310 8.4 11.0 12.1 5.0 1018.2 60',
            'C 202612090100 22483, 간절곶 129.36 35.36 2.2 -99 -99.0 -99.0 16.4 -99 -99 -99',
            'L 202612090109 963, 이덕서 129.4 35.4 -99 33 14.7 18.9 -99 12.2 1017.7 79',
            '#7777END',
        ].join('\n');
        assert.equal(bh.recordSeaObsText(text), 3);
        const q = bh.query(['22101', '22483', '963']);
        assert.deepEqual(q['22101'], [{ tm: '202612090100', wh: 1.2, ws: 8.4 }]);
        assert.deepEqual(q['22483'], [{ tm: '202612090100', wh: 2.2, ws: null }]);
        assert.deepEqual(q['963'], [{ tm: '202612090109', wh: null, ws: 14.7 }]);
    });

    test('marine 목록을 읽는다 — B 는 ws_1, C 는 파고만, L 은 풍속만', () => {
        reset();
        assert.equal(bh.recordMarine([{ stn_id: 22101, obs_tm: '2026.12.09 01:30', sig_wh: '1.3', ws_1: 9.1, ws_2: 7 }], 'B'), 1);
        assert.equal(bh.recordMarine([{ stn_id: '22467', obs_tm: '2026.12.09 01:30', sig_wh: 0.8, ws_1: 5 }], 'C'), 1);
        assert.equal(bh.recordMarine([{ stn_id: '963', obs_tm: '2026.12.09 01:30', sig_wh: 3, ws: 14.2 }, { stn_id: '964', obs_tm: '', ws: 1 }, null], 'L'), 1);
        const q = bh.query(['22101', '22467', '963']);
        assert.deepEqual(q['22101'], [{ tm: '202612090130', wh: 1.3, ws: 9.1 }]);
        assert.deepEqual(q['22467'], [{ tm: '202612090130', wh: 0.8, ws: null }]);
        assert.deepEqual(q['963'], [{ tm: '202612090130', wh: null, ws: 14.2 }]);
    });

    test('marine 값이 온 부이는 sea_obs 값을 겹쳐 쌓지 않는다', () => {
        reset();
        bh.recordMarine([{ stn_id: '22101', obs_tm: '2026.12.09 01:30', sig_wh: 1.3, ws_1: 9.1 }], 'B');
        const n = bh.recordSeaObsText('B 202612090140 22101, 덕적도 126.02 37.23 1.9 310 3.3 11.0 12.1 5.0 1018.2 60\nB 202612090140 22102, 칠발도 125.77 34.79 2.0 300 7.0 9 12 5 1018 60');
        assert.equal(n, 1);
        assert.equal(bh.query(['22101'])['22101'].length, 1);
        assert.equal(bh.query(['22102'])['22102'].length, 1);
    });

    test('파일에 쓰고 다시 읽는다 · 72시간 지난 것은 버린다', () => {
        reset();
        bh.record('22518', '202612062300', 1.0, 5.0);   // 51시간 전
        bh.record('22518', '202612090100', 3.6, 12.7);
        assert.equal(bh.flush(), true);
        assert.ok(fs.existsSync(file));
        reset();                                        // 서버를 다시 켠 것처럼 — 파일에서 읽는다
        assert.equal(bh.query(['22518'])['22518'].length, 2);
        now += 30 * 3600e3;                             // 30시간 뒤 — 앞의 것은 81시간 전이 된다
        assert.deepEqual(bh.query(['22518'])['22518'], [{ tm: '202612090100', wh: 3.6, ws: 12.7 }]);
        bh.flush();
        const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
        assert.deepEqual(saved.items, { '22518': [['202612090100', 3.6, 12.7]] });
        now -= 30 * 3600e3;
    });

    test('latest — 부이마다 마지막 관측 하나, 오래된 것은 뺀다', () => {
        reset();
        const kst = (ms) => new Date(ms + 9 * 3600e3).toISOString().replace(/[-T:]/g, '').slice(0, 12);
        bh.record('30001', kst(now - 2 * 3600e3), 1.1, 5); bh.record('30001', kst(now - 3600e3), 1.7, 8.2);
        bh.record('30002', kst(now - 4 * 3600e3), 2, null); bh.record('30003', kst(now - 3600e3), null, 7.4);
        const l = bh.latest(3 * 3600e3);
        assert.deepEqual([l['30001'], l['30002'], l['30003']], [[1.7, 8.2], undefined, [null, 7.4]]);
    });

    test('깨진 파일이면 빈 창고로 시작한다 · 번호가 여럿이면 중복 없이', () => {
        fs.writeFileSync(file, '{ 깨진');
        reset();
        assert.deepEqual(bh.query(['22518', '22518', 'x', '22483']), { '22518': [], '22483': [] });
        assert.deepEqual(bh.stats(), { stations: 0, rows: 0 });
    });
} finally {
    bh._reset();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* 임시 폴더를 못 지워도 시험 결과와 무관 */ }
}
console.log(`\n${pass} passed, ${fail} failed`);
console.log(`${pass} PASS / ${fail} FAIL`);   // verify_all.sh SUITES 가 읽는 결과줄 꼴
process.exit(fail ? 1 : 0);
