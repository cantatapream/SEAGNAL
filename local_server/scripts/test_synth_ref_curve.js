/**
 * ============================================================================
 * 파일명: local_server/scripts/test_synth_ref_curve.js
 * 역할  : 끼운 기준항 곡선(scripts/build_synth_ref_curve.js — TideBED 가 주지 않는 해의 대용 곡선)과
 *         그것을 쓰는 서버 규칙(services/tide_ref_curves.js — 진짜 우선 · 끼운 곡선뿐이면 재료 유지)을 고정한다. 외부 호출 없음.
 *   S1 정확도 — 2026-12 향화도항 진짜 곡선과 견줘 RMS·최대 오차가 측정값(8.6cm·32cm)보다 나빠지지 않는다(저장소 파일로)
 *   S2 2027 향화도항 파일 — 끼운 곡선 표식·날 수·_index 등록
 *   S3 같은 날 진짜·끼운 곡선이 다 있으면 진짜 · 끼운 곡선뿐이면 끼운 곡선(상태 synthRef 에 드러남)
 *   S4 재료 유지 — 기한 지난 재료: 오늘 곡선이 끼운 것뿐이면 쓴다 · 진짜가 있으면 null(다시 배우러 간다) · 곡선이 없어도 null
 *   S5 수집기는 진짜 이름(<코드>.refgz)에만 쓴다 — 끼운 파일을 「받은 날」로 보고 건너뛰지 않는다
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : scripts/build_synth_ref_curve.js · services/tide_ref_curves.js · client/tide_data(읽기만) · scripts/collect_tide_ref_curves.js(소스 읽기만)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 실행: node local_server/scripts/test_synth_ref_curve.js
 * ============================================================================
 */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'synth-ref-'));
process.env.TIDE_REF_PARAMS_FILE = path.join(tmp, 'params.json');
const S = require('./build_synth_ref_curve');
const RC = require('../services/tide_ref_curves');
const TD = path.join(__dirname, '..', '..', 'client', 'tide_data');
let pass = 0, fail = 0;
function check(name, fn) { try { fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e && e.message)); } }

check('S1 2026-12 향화도항: 낙월도 모양 끼우기가 진짜 곡선과 RMS 9cm·최대 33cm 안(측정 8.6·32.0)', () => {
    const hl = S.loadHL(TD, [2026], 'DT_0066'), donor = S.loadCurve(TD, [2026], 'SO_1251'), truth = S.loadCurve(TD, [2026], 'DT_0066');
    const r = S.warpDays(hl, donor, '20261207', '20261230'), e = [];
    for (const [ymd, arr] of Object.entries(r.days)) { const t0 = S.dayMin(ymd); arr.forEach((v, i) => { const t = truth.get(t0 + i * 10); if (t != null) e.push(v / 10 - t); }); }
    assert.ok(e.length >= 3000, '견준 칸 ' + e.length);
    const rms = Math.sqrt(e.reduce((s, x) => s + x * x, 0) / e.length), max = Math.max(...e.map(Math.abs));
    assert.ok(rms <= 9 && max <= 33, `RMS ${rms.toFixed(2)} 최대 ${max.toFixed(1)}`);
});

check('S2 2027 향화도항 끼운 곡선 — 표식·2026-12-31~2027-12-30 365일·_index 에 향화도항', () => {
    const rec = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(TD, 'ref_curves_2027', 'DT_0066.synth.refgz'))).toString());
    assert.strictEqual(rec.code, 'DT_0066'); assert.strictEqual(rec.name, '향화도항');
    assert.ok(rec.synthetic && rec.synthetic.method === 'hl_warp' && rec.synthetic.donor === 'SO_1251', '표식');
    const ds = Object.keys(rec.days).sort();
    assert.ok(ds.length >= 365 && ds[0] === '20261231' && ds.includes('20271230'), `${ds.length}일 ${ds[0]}~${ds[ds.length - 1]}`);
    assert.ok(Object.values(rec.days).every(a => a.length === 144 && a.every(Number.isInteger)), '144칸 정수');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(TD, 'ref_curves_2027', '_index.json'), 'utf8'))['향화도항'], 'DT_0066');
});

// 가짜 기준항: 진짜 파일엔 20000101 만, 끼운 파일엔 20000101·20000102(오늘이 될 수 없는 날 — 2027-01-01 하루 실패하던 것, 독립 검토 3) + 오늘·내일(자정 넘김 칸이 내일 첫 표본을 쓴다)
const ymdAt = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10).replace(/-/g, '');
const todayYmd = ymdAt(Date.now()), tomorrowYmd = ymdAt(Date.now() + 86400000);
function setup(withRealToday) {
    const root = fs.mkdtempSync(path.join(tmp, 'r-'));
    const real = { '20000101': 1000 }, syn = { '20000101': 2000, '20000102': 2000, [todayYmd]: 2000, [tomorrowYmd]: 2000 };
    if (withRealToday) Object.assign(real, { [todayYmd]: 1000, [tomorrowYmd]: 1000 });
    const files = {};   // 'YYYY/파일' → days — 날마다 그 해 파일에
    for (const [suffix, src] of [['', real], ['.synth', syn]]) for (const [ymd, v] of Object.entries(src)) {
        const k = `${ymd.slice(0, 4)}/DT_7777${suffix}.refgz`; (files[k] = files[k] || {})[ymd] = Array(144).fill(v);
    }
    for (const [k, days] of Object.entries(files)) {
        const [y, f] = k.split('/'), dir = path.join(root, `ref_curves_${y}`);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, f), zlib.gzipSync(JSON.stringify({ code: 'DT_7777', name: '시험항', days })));
        fs.writeFileSync(path.join(dir, '_index.json'), JSON.stringify({ 시험항: 'DT_7777' }));
    }
    return root;
}
function params(atMsAgo, ref = '시험항') {
    fs.writeFileSync(path.join(tmp, 'params.json'), JSON.stringify({ '35.00000,126.00000': { ref, shift: 0, a: 1, b: 0, maxRes: 0.5, at: new Date(Date.now() - atMsAgo).toISOString() } }));
}

check('S3 같은 날 진짜·끼운 곡선이 다 있으면 진짜 · 끼운 곡선뿐인 날은 끼운 곡선 · 상태 synthRef 에 드러남', () => {
    RC._setPathsForTest(path.join(tmp, 'params.json'), setup(false));
    assert.strictEqual(RC.refValue('DT_7777', S.dayMin('20000101') + 30), 100, '진짜(100cm)');
    assert.strictEqual(RC.refValue('DT_7777', S.dayMin('20000102') + 30), 200, '끼운 곡선(200cm)');
    assert.ok(RC.getStats().synthRef.includes('시험항'), JSON.stringify(RC.getStats().synthRef));
});

const DAY = 86400000;
check('S4 기한(60~62일) 지난 재료 — 오늘 곡선이 끼운 것뿐이면 쓴다(곡선도 만든다) · 진짜가 있거나 곡선이 없으면 null', () => {
    params(100 * DAY); RC._setPathsForTest(path.join(tmp, 'params.json'), setup(false));
    assert.ok(RC.getParams(35, 126), '끼운 곡선뿐 → 유지');
    assert.ok(RC.hasParams(35, 126), 'hasParams 도 같다(수집기가 격자 조회를 건너뜀)');
    assert.strictEqual(RC.getStats().keptParams, 1);
    const rows = RC.synthDay(35, 126, todayYmd);
    assert.ok(rows && rows.length === 1440 && rows[0].slctdHgt === 200, '오늘 곡선을 끼운 곡선으로 만든다');
    params(100 * DAY); RC._setPathsForTest(path.join(tmp, 'params.json'), setup(true));
    assert.strictEqual(RC.getParams(35, 126), null, '진짜가 있으면 다시 배우러 간다');
    params(100 * DAY, '없는항'); RC._setPathsForTest(path.join(tmp, 'params.json'), setup(false));
    assert.strictEqual(RC.getParams(35, 126), null, '곡선 없는 기준항은 종전대로 만료');
    params(10 * DAY); RC._setPathsForTest(path.join(tmp, 'params.json'), setup(true));
    assert.ok(RC.getParams(35, 126), '기한 안이면 종전대로 쓴다');
    assert.strictEqual(RC.getStats().keptParams, 0, '기한 안은 유지로 세지 않는다');
});

check('S5 수집기(collect_tide_ref_curves.js)는 <코드>.refgz 에만 쓰고 끼운 파일 이름을 모른다', () => {
    const s = fs.readFileSync(path.join(__dirname, 'collect_tide_ref_curves.js'), 'utf8');
    assert.ok(/path\.join\(OUT, ref\.code \+ '\.refgz'\)/.test(s), '진짜 이름으로 쓴다');
    assert.ok(!/synth\.refgz/.test(s), '끼운 파일을 읽거나 쓰지 않는다');
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
