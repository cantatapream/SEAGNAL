#!/usr/bin/env node
/**
 * 파일명: local_server/scripts/test_current_points.js
 * 역할: 받아 둔 지점별 조류예보(services/current_points.js)와 그것을 내주는 창구 둘(routes/ocean1.js)을 확인한다.
 *  ① 10km 안 가장 가까운 지점 · 밖이면 null(사용자 2027-01-01 「10km로 하자」) · 여러 날 · 해를 넘기는 날 · 없는 날
 *  ② 서버 볼륨(관리자 탭이 받은 것)이 저장소보다 먼저 · 목록(_index.json)이 없으면(받는 중) 쓰지 않는다
 *  ③ 창구: khoa-stream-day 가 지점 이름과 분 단위 시각을 준다 · current-days · 잘못된 입력 400
 *  ④ 저장소에 넣은 2027년치: 지점마다 1년이 채워져 있고 제주항 1월 1일이 해양조사원 값과 같다
 * [연계] → services/current_points.js · routes/ocean1.js · client/tide_data/currents_2027
 * [로드 순서] 단독 실행: node local_server/scripts/test_current_points.js
 */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const CP = require('../services/current_points');
let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e && e.message)); } }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crnt-')), A = path.join(tmp, 'vol'), B = path.join(tmp, 'repo');
function put(root, year, list, index = true) {
    const d = path.join(root, 'currents_' + year); fs.mkdirSync(d, { recursive: true });
    for (const s of list) fs.writeFileSync(path.join(d, s.code + '.json'), JSON.stringify(s));
    if (index) fs.writeFileSync(path.join(d, '_index.json'), JSON.stringify(list.map(({ code, name, lat, lon }) => ({ code, name, lat, lon }))));
}
const near = { code: 'N', name: '가까운곳', lat: 35.05, lon: 129, days: { '0101': [[95, 0], [298, 14, 25], [473, 0]], '1231': [[1425, 0]] } };
const far = { code: 'F', name: '먼곳', lat: 35.2, lon: 129, days: { '0101': [[1, 0]] } };

(async () => {
    await check('① 10km 안 가장 가까운 지점 · 밖이면 null · 해를 넘기는 날 · 없는 날', () => {
        put(B, 2027, [far, near]); put(B, 2028, [Object.assign({}, near, { days: { '0101': [[7, 0]] } })]);
        CP._setRoots(() => [A, B]);
        const r = CP.days(35, 129, '20270101', 2);
        assert.strictEqual(r.name, '가까운곳'); assert.strictEqual(r.km, 5.6);
        assert.deepStrictEqual(r.days, { 20270101: { slack: [[95, 95, 198], [473, 384, 473]], peak: [[298, 0.14, 25]] } });
        assert.deepStrictEqual(Object.keys(CP.days(35, 129, '20271231', 2).days), ['20271231', '20280101']);
        assert.strictEqual(CP.days(34.9, 129, '20270101', 1), null, '16km');
        assert.strictEqual(CP.days(35, 129, '20290101', 1), null, '받지 않은 해');
    });
    await check('①-2 정조의 시작·끝 — 0.1 m/s 보다 느린 동안(사용자 2027-01-01 「시작과 끝」) · 이웃 최강이 그보다 약하면 그 최강까지 · 전날 최강에서 이어짐', () => {
        assert.deepStrictEqual(CP.calm([[0, 20, 0], [180, 0], [360, 10, 0]], 1), [180, 120, 360]);   // 20cm/s 의 절반 = 사인 30° = 3분의 1
        put(B, 2027, [Object.assign({}, near, { days: { '0101': [[1320, 20, 0]], '0102': [[60, 0], [240, 20, 0]] } })]); CP._setRoots(() => [B]);
        assert.strictEqual(JSON.stringify(CP.days(35, 129, "20270102", 1).days["20270102"].slack), "[[60,0,120]]");
        put(B, 2027, [far, near]); CP._setRoots(() => [A, B]);
    });
    await check('② 볼륨이 저장소보다 먼저 · 받는 중(_index.json 없음)이면 저장소 것', () => {
        put(A, 2027, [Object.assign({}, near, { name: '볼륨' })], false); CP._setRoots(() => [A, B]);
        assert.strictEqual(CP.days(35, 129, '20270101', 1).name, '가까운곳');
        put(A, 2027, [Object.assign({}, near, { name: '볼륨' })]); CP._setRoots(() => [A, B]);
        assert.strictEqual(CP.days(35, 129, '20270101', 1).name, '볼륨');
    });
    await check('③ 창구 둘 — 지점 이름·분 단위 · 가까운 지점이 없으면 point 없음 · 400', async () => {
        CP._setRoots(() => [B]);
        const app = require('express')(); app.use(require('../routes/ocean1'));
        const srv = app.listen(0), get = async p => { const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/ocean/${p}`); return { status: r.status, body: await r.json() }; };
        try {
            const d = (await get('khoa-stream-day?lat=35&lon=129&date=20270101')).body;
            assert.strictEqual(d.point, '가까운곳'); assert.deepStrictEqual(d.slack, [{ h: 1, m: 95, from: 95, to: 198 }, { h: 7, m: 473, from: 384, to: 473 }]); assert.deepStrictEqual(d.peak, [{ h: 4, m: 298, s: 0.14, d: 25 }]);
            assert.ok(!('point' in (await get('khoa-stream-day?lat=34&lon=129&date=20270101')).body));
            const m = (await get('current-days?lat=35&lon=129&from=20270101&days=40')).body;
            assert.strictEqual(m.point, '가까운곳'); assert.deepStrictEqual(m.days['20270101'].slack.map(q => q[0]), [95, 473]);
            assert.deepStrictEqual((await get('current-days?lat=34&lon=129&from=20270101&days=3')).body, { success: true, point: null, km: null, days: {} });
            assert.strictEqual((await get('current-days?lat=x&lon=129&from=20270101')).status, 400);
        } finally { srv.close(); }
    });
    await check('④ 저장소의 2027년치 — 지점마다 1년 · 제주항 1월 1일', () => {
        const dir = path.join(__dirname, '..', '..', 'client', 'tide_data', 'currents_2027'), list = JSON.parse(fs.readFileSync(path.join(dir, '_index.json'), 'utf8'));
        assert.ok(list.length > 150, '지점 ' + list.length);
        for (const p of list) {
            const s = JSON.parse(fs.readFileSync(path.join(dir, p.code + '.json'), 'utf8'));
            assert.ok(Object.keys(s.days).length >= 364, p.name + ' ' + Object.keys(s.days).length + '일');
            assert.ok(p.lat > 32 && p.lat < 39 && p.lon > 123 && p.lon < 132, p.name);
        }
        CP._setRoots(() => [path.dirname(dir)]);
        const j = CP.days(33.5333, 126.55, '20270101', 1);
        assert.strictEqual(j.name, '제주항'); assert.deepStrictEqual(j.days['20270101'].slack.map(q => q[0]), [58, 447, 900, 1257]);   // 00:58 07:27 15:00 20:57
    });
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
