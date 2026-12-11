/**
 * ============================================================================
 * 파일명: local_server/scripts/test_tide_ref_curves.js
 * 역할  : C 방식(services/tide_ref_curves.js — 기준항 1년치 곡선 × 재료로 앵커 곡선 만들기)을 고정한다.
 *         실제 API·실제 data 파일 없이(임시 폴더에 가짜 기준항 곡선·재료 파일).
 *   A. 재료 배우기 — a·b·조시차를 맞게 배운다 · 줄이 모자라거나·기준항이 섞이거나·조시차가 여럿이거나·잔차(2cm)가 크면 배우지 않는다
 *   B. 곡선 만들기 — TideBED min=1 하루치와 같은 꼴(1,440줄·시각·정수 cm) · 10분 사이 직선 · 자정 넘김(다음 날 첫 표본) · 페이지 자르기 ·
 *      곡선 파일·기준항 표가 없으면 null(호출처가 TideBED 로 내려간다)
 *   C. 격자 없음 기억(코드 10·7일) · 재료 1년 만료·drift · 곡선 없음이 상태에 드러남 · 서버 볼륨에서도 찾음 (2026-11-29 독립 검토 반영)
 *   D. 연결 자리 — collectTideBedPages(opts.synthetic) 먼저 만들고 못 하면 부른 뒤 배움 · 세 수집기가 synthetic 을 넘기고 재료가 있으면 격자 조회를 건너뜀
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/tide_ref_curves.js · services/tide_collector.js·세 수집기(소스 읽기만)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 실행: node local_server/scripts/test_tide_ref_curves.js
 * ============================================================================
 */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-ref-'));
process.env.TIDE_REF_PARAMS_FILE = path.join(tmp, 'params.json');
const RC = require('../services/tide_ref_curves');
const { toAbsMin, fromAbsMin } = require('../services/tidebed_time_fix');
RC._setPathsForTest(path.join(tmp, 'params.json'), tmp);
let pass = 0, fail = 0;
function check(name, fn) { try { fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e && e.message)); } }

// 가짜 기준항 곡선: 반일주조 진폭 200cm + 평균 250cm (분 단위 연속 함수)
const refH = absMin => 250 + 200 * Math.cos(2 * Math.PI * absMin / 745);
const A = 0.9789, B = 0.23, SHIFT = 8;
// 2027 파일: 전해 12-31 ~ 01-03 네 날만, 10분 표본(0.1cm 정수)
fs.mkdirSync(path.join(tmp, 'ref_curves_2027'), { recursive: true });
const days = {};
for (const ymd of ['20261231', '20270101', '20270102', '20270103']) {
    const t0 = toAbsMin(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)} 00:00`);
    days[ymd] = Array.from({ length: 144 }, (_, i) => Math.round(refH(t0 + i * 10) * 10));
}
fs.writeFileSync(path.join(tmp, 'ref_curves_2027', 'SO_0537.refgz'), zlib.gzipSync(JSON.stringify({ code: 'SO_0537', name: '벽파진', year: 2027, step: 10, days })));
fs.writeFileSync(path.join(tmp, 'ref_curves_2027', '_index.json'), JSON.stringify({ 벽파진: 'SO_0537' }));
// 가짜 TideBED 하루치(그 좌표의 실제 응답 꼴)
function tidebedDay(ymd, opt = {}) {
    const t0 = toAbsMin(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)} 00:00`);
    return Array.from({ length: opt.n || 1440 }, (_, m) => {
        const h = refH(t0 + m);
        return { obsrvnDt: fromAbsMin(t0 + m), obsrvnHgt: h.toFixed(2), slctdDt: fromAbsMin(t0 + m + (opt.shiftAt && m >= opt.shiftAt ? SHIFT + 1 : SHIFT)),
            slctdHgt: String(Math.round(A * h + B + (opt.noise && m === 500 ? opt.noise : 0))), obsvtrNm: opt.mixRef && m > 700 ? '목포' : '벽파진' };
    });
}
const LAT = 34.5675, LON = 126.3225;

// ── A ──
check('A1 하루치에서 a·b·조시차·기준항을 배운다', () => {
    const p = RC.learnParams(LAT, LON, tidebedDay('20270124'));
    assert.ok(p, '배우지 못함');
    assert.strictEqual(p.ref, '벽파진'); assert.strictEqual(p.shift, SHIFT);
    assert.ok(Math.abs(p.a - A) < 0.002 && Math.abs(p.b - B) < 0.6, `a=${p.a} b=${p.b}`);
    assert.ok(p.maxRes <= 0.6, 'maxRes ' + p.maxRes);
    assert.ok(RC.hasParams(LAT + 0.000001, LON), '5소수점 열쇠로 찾는다');
});
check('A2 줄 1,000개 미만·기준항 섞임·조시차 여럿·잔차 3cm 초과면 배우지 않는다', () => {
    assert.strictEqual(RC.learnParams(1, 1, tidebedDay('20270124', { n: 900 })), null);
    assert.strictEqual(RC.learnParams(1, 2, tidebedDay('20270124', { mixRef: true })), null);
    assert.strictEqual(RC.learnParams(1, 3, tidebedDay('20270124', { shiftAt: 600 })), null);
    assert.strictEqual(RC.learnParams(1, 4, tidebedDay('20270124', { noise: 40 })), null);
    assert.ok(!RC.hasParams(1, 1) && !RC.hasParams(1, 2) && !RC.hasParams(1, 3) && !RC.hasParams(1, 4));
});

// ── B ──
check('B1 만든 하루치 = 1,440줄 · TideBED 와 같은 칸 · 시각은 기준항+조시차 · 높이 정수', () => {
    const d = RC.synthDay(LAT, LON, '20270102');
    assert.strictEqual(d.length, 1440);
    assert.strictEqual(d[0].obsrvnDt, '2027-01-02 00:00'); assert.strictEqual(d[0].slctdDt, '2027-01-02 00:08');
    assert.strictEqual(d[1439].slctdDt, '2027-01-03 00:07');
    assert.ok(d.every(x => Number.isInteger(x.slctdHgt) && x.obsvtrNm === '벽파진' && x._synthetic));
});
check('B2 실제(분 단위 곡선) 대비 오차 2cm 안 — 10분 사이는 직선', () => {
    const d = RC.synthDay(LAT, LON, '20270102'), real = tidebedDay('20270102');
    const worst = Math.max(...d.map((x, i) => Math.abs(x.slctdHgt - +real[i].slctdHgt)));
    assert.ok(worst <= 2, 'worst ' + worst);
});
check('B3 하루 마지막 10분(23:50~23:59)은 다음 날 첫 표본과 잇는다 · 다음 날이 없으면 null', () => {
    const v = RC.refValue('SO_0537', toAbsMin('2027-01-02 23:55'));
    const want = (days['20270102'][143] + days['20270103'][0]) / 2 / 10;
    assert.ok(Math.abs(v - want) < 0.01, `${v} vs ${want}`);
    assert.strictEqual(RC.synthDay(LAT, LON, '20270103'), null, '01-04 곡선이 없으니 01-03 23:51~ 를 못 만든다');
});
check('B4 페이지 자르기 — 1페이지 300줄(00:00~) · 5페이지 240줄(20:00~)', () => {
    const p1 = RC.synthPages(LAT, LON, '20270102', [1]), p5 = RC.synthPages(LAT, LON, '20270102', [5]);
    assert.strictEqual(p1.length, 300); assert.strictEqual(p1[0].obsrvnDt, '2027-01-02 00:00');
    assert.strictEqual(p5.length, 240); assert.strictEqual(p5[0].obsrvnDt, '2027-01-02 20:00');
});
check('B5 재료 없는 좌표·곡선 없는 날·기준항 표에 없는 기준항은 null(호출처가 TideBED 로)', () => {
    assert.strictEqual(RC.synthDay(35, 127, '20270102'), null);
    assert.strictEqual(RC.synthDay(LAT, LON, '20270301'), null);
    RC.learnParams(33, 126, tidebedDay('20270124').map(x => ({ ...x, obsvtrNm: '목포' })));
    assert.strictEqual(RC.synthDay(33, 126, '20270102'), null);
    assert.ok(RC.getStats().missingRef.includes('목포'));
});

// ── C ──
check('C1 격자 없음 기억 — 코드 10 만 · 7일 · 재료가 있는 좌표는 덮지 않는다', () => {
    RC.markNoGrid(37, 126, '00');
    assert.ok(!RC.isNoGrid(37, 126), '코드 00(빈 정상 응답)은 기억하지 않는다');
    RC.markNoGrid(36, 126, '10');
    assert.ok(RC.isNoGrid(36, 126) && !RC.hasParams(36, 126));
    const P = JSON.parse(fs.readFileSync(path.join(tmp, 'params.json'), 'utf8'));
    P[RC.keyOf(36, 126)].at = new Date(Date.now() - 8 * 24 * 3600000).toISOString();
    fs.writeFileSync(path.join(tmp, 'params.json'), JSON.stringify(P));
    RC._setPathsForTest(path.join(tmp, 'params.json'), tmp);
    assert.ok(!RC.isNoGrid(36, 126), '8일 지난 기억은 무효');
    RC.markNoGrid(LAT, LON, '10');
    assert.ok(RC.hasParams(LAT, LON), '재료 좌표는 격자 없음으로 덮지 않음');
});
check('C1-1 진단 — listKeys 가 재료 좌표와 격자 없음 좌표를 갈라 주고(기한 지난 것도), 앵커 목록이 그것으로 배움 여부를 붙인다', () => {
    const k = RC.listKeys();
    assert.ok(k.params.includes(RC.keyOf(LAT, LON)) && !k.noGrid.includes(RC.keyOf(LAT, LON)), '재료 좌표');
    assert.ok(k.noGrid.includes(RC.keyOf(36, 126)) && !k.params.includes(RC.keyOf(36, 126)), '8일 지난 격자 없음 기억도 목록에는 있다');
    const s = fs.readFileSync(path.join(__dirname, '../services/tide_field_collector.js'), 'utf8');
    assert.ok(/learn: lv/.test(s) && /pOrig = nudged \? RefCurves\.getParams\(a\.lat, a\.lon\) : null, pUse = pOrig \|\| RefCurves\.getParams\(cLat, cLon\)/.test(s), '앵커마다 learn 을 수집기와 같은 순서(제자리 좌표 재료 먼저 → 보정 좌표)로 가린다');
    assert.ok(RC.hasRefCurve('벽파진', 2027) && !RC.hasRefCurve('없는항', 2027), '기준항 곡선이 목록에 있나');
    assert.ok(/return \{ count: anchors\.length, secured, nudged: nudgedCount, learn, origMemo, noRefCurve, paramKeys/.test(s), '합계를 함께 돌려준다');
});
check('C1-2 진단 — 못 배운 까닭을 좌표마다 남기고(서버가 다시 켜져도 남게 파일로), 배우면 지운다', () => {
    const la = 35.5, lo = 126.1, day = tidebedDay('20270124');
    assert.equal(RC.whyOf(la, lo), null);
    RC.learnParams(la, lo, day.slice(0, 500));
    assert.equal(RC.whyOf(la, lo).why, 'rows'); assert.equal(RC.whyOf(la, lo).rows, 500);
    RC.learnParams(la, lo, day.map((x, i) => (i === 7 ? { ...x, obsvtrNm: '다른항' } : x)));
    assert.equal(RC.whyOf(la, lo).why, 'ref'); assert.ok(RC.whyOf(la, lo).refs.includes('다른항'));
    RC.learnParams(la, lo, day.map((x, i) => (i % 2 ? { ...x, slctdHgt: String(+x.slctdHgt + 9) } : x)));
    assert.equal(RC.whyOf(la, lo).why, 'fit'); assert.ok(RC.whyOf(la, lo).maxRes > 2);
    RC._setPathsForTest(path.join(tmp, 'params.json'), tmp);
    assert.equal(RC.whyOf(la, lo).why, 'fit', '다시 켜져도(메모리를 비워도) 파일에서 읽는다');
    assert.ok(RC.learnParams(la, lo, day), '온전한 하루치는 배운다');
    assert.equal(RC.whyOf(la, lo), null, '배우면 까닭을 지운다');
    const s = fs.readFileSync(path.join(__dirname, '../services/tide_field_collector.js'), 'utf8');
    assert.ok(/noteWhy\(qLat, qLon, \{ why: 'grid_code'/.test(s) && /row\.learnWhy = w1/.test(s) && /row\.origWhy = w0/.test(s), '수집기가 격자 답을 남기고 앵커 목록이 까닭을 붙인다');
});
check('C2 재료는 60일 지나면 무효(다시 배우게 — 사용자 결정 2026-12-05 「60일마다 하자」) · 다시 배울 때 2cm 넘게 바뀌면 drift 에 남는다', () => {
    const P = JSON.parse(fs.readFileSync(path.join(tmp, 'params.json'), 'utf8'));
    // 30·59일 지난 재료는 아직 쓴다
    for (const days of [30, 59]) {
        P[RC.keyOf(LAT, LON)].at = new Date(Date.now() - days * 24 * 3600000).toISOString();
        fs.writeFileSync(path.join(tmp, 'params.json'), JSON.stringify(P));
        RC._setPathsForTest(path.join(tmp, 'params.json'), tmp);
        assert.ok(RC.hasParams(LAT, LON), days + '일 지난 재료는 아직 쓴다');
    }
    P[RC.keyOf(LAT, LON)].at = new Date(Date.now() - 63 * 24 * 3600000).toISOString();   // 사흘 나눔(조에 따라 +0~2일)을 넘긴 날
    fs.writeFileSync(path.join(tmp, 'params.json'), JSON.stringify(P));
    RC._setPathsForTest(path.join(tmp, 'params.json'), tmp);
    assert.ok(!RC.hasParams(LAT, LON) && RC.synthDay(LAT, LON, '20270102') === null, '63일 지난 재료로는 만들지 않는다');
    RC.learnParams(LAT, LON, tidebedDay('20270124').map(x => ({ ...x, slctdHgt: String(+x.slctdHgt + 5) })));
    assert.ok(RC.hasParams(LAT, LON), '다시 배움');
    const d = RC.getStats().drift;
    assert.ok(d.length === 1 && d[0].driftCm >= 4.5, JSON.stringify(d));
    RC.learnParams(LAT, LON, tidebedDay('20270124'));   // 원래대로 되돌려 둔다
});
check('C2-1 재확인을 사흘로 나눈다(사용자 「105곳씩 … 3일간 나눠서」) — 좌표가 세 조에 고르게 · 조마다 기한이 하루씩 다르다', () => {
    // 앵커 목록은 운영 서버에만 있다 — 여기서는 격자 좌표 315곳으로 본다(운영 좌표 311곳 실측 2026-12-05: 94 / 107 / 110)
    const keys = [], n = [0, 0, 0];
    for (let i = 0; i < 315; i++) keys.push(RC.keyOf(34 + (i % 21) * 0.1037, 125 + Math.floor(i / 21) * 0.2113));
    keys.forEach(k => n[RC.splitOf(k)]++);
    assert.ok(n.every(c => c > 315 / 3 * 0.75 && c < 315 / 3 * 1.25), '조별 ' + n);
    const P = JSON.parse(fs.readFileSync(path.join(tmp, 'params.json'), 'utf8')), src = P[RC.keyOf(LAT, LON)];
    const pick = g => keys.find(k => RC.splitOf(k) === g);
    for (const g of [0, 1, 2]) P[pick(g)] = { ...src, at: new Date(Date.now() - 60.5 * 24 * 3600000).toISOString() };
    fs.writeFileSync(path.join(tmp, 'params.json'), JSON.stringify(P));
    RC._setPathsForTest(path.join(tmp, 'params.json'), tmp);
    const live = [0, 1, 2].map(g => { const [la, lo] = pick(g).split(',').map(Number); return RC.hasParams(la, lo); });
    assert.deepStrictEqual(live, [false, true, true], '60.5일째: 0조만 다시 받는다 ' + live);
});
check('C3 곡선 파일이 없는 기준항·날은 상태(noCurveRef·fallbackWithParams)에 드러난다', () => {
    const before = RC.getStats().fallbackWithParams;
    assert.strictEqual(RC.synthDay(LAT, LON, '20270301'), null);
    const st = RC.getStats();
    assert.ok(st.fallbackWithParams === before + 1 && st.noCurveRef.some(x => x.startsWith('벽파진')), JSON.stringify(st));
});
check('C4 저장소에 없으면 서버 볼륨(DATA_DIR/tide_year/<연도>/ref_curves_<연도>)에서 찾는다', () => {
    const vol = path.join(tmp, 'vol');
    fs.mkdirSync(path.join(vol, '2027', 'ref_curves_2027'), { recursive: true });
    fs.writeFileSync(path.join(vol, '2027', 'ref_curves_2027', 'DT_9999.refgz'), zlib.gzipSync(JSON.stringify({ code: 'DT_9999', days })));
    fs.writeFileSync(path.join(vol, '2027', 'ref_curves_2027', '_index.json'), JSON.stringify({ 시험항: 'DT_9999' }));
    RC._setPathsForTest(path.join(tmp, 'params.json'), tmp, vol);
    RC.learnParams(30, 120, tidebedDay('20270124').map(x => ({ ...x, obsvtrNm: '시험항' })));
    assert.ok(RC.synthDay(30, 120, '20270102'), '볼륨 곡선으로 만든다');
});

// ── D ──
const src = f => fs.readFileSync(path.join(__dirname, '..', 'services', f), 'utf8');
check('D1 collectTideBedPages — synthetic 이면 먼저 만들고, 하루치를 다 받으면 배운다', () => {
    const s = src('tide_collector.js'), body = s.slice(s.indexOf('async function collectTideBedPages'), s.indexOf('async function collectTideBedData'));
    const iSyn = body.indexOf('synthPages(lat, lon, reqDate, pageList)'), iFetch = body.indexOf('fetchTideBedPage(');
    assert.ok(iSyn > 0 && iSyn < iFetch, '만들기가 TideBED 부르기보다 먼저');
    assert.ok(/opts\.synthetic && pageList\.length === 5 && remainingFailed\.length === 0[\s\S]{0,120}learnParams\(lat, lon, allItems\)/.test(body), '다 받은 하루치로 배움');
});
check('D2 세 수집기 — synthetic 을 넘기고, 재료가 있으면·격자 없음 기억이 있으면 격자 조회를 건너뛴다', () => {
    for (const f of ['tide_field_collector.js', 'hazard_rocks_tide_collector.js', 'jeju_isolation_tide_collector.js']) {
        const s = src(f);
        assert.ok(/String\(yyyymmdd\), null, \{ synthetic: true \}\)/.test(s), f + ' 하루치 synthetic');
        assert.ok(/String\(reqYmd\), \[page\], \{ synthetic: true \}\)/.test(s), f + ' 옆날 페이지 synthetic');
        assert.ok(/RefCurves\.hasParams\(qLat, qLon\)\) g = \{ hash: 'params', error: false \}/.test(s), f + ' 재료 → 격자 조회 생략');
        assert.ok(/RefCurves\.markNoGrid\(qLat, qLon, g\.code\)/.test(s), f + ' 격자 없음 기억(코드를 넘김 — 10 일 때만 기억)');
    }
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
