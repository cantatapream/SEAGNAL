/**
 * ============================================================================
 * 파일명: local_server/services/tide_ref_curves.js
 * 역할  : 앵커(물빠짐·간출암·제주 고립판정) 조위 곡선을 TideBED 를 부르지 않고 만든다 —
 *         「앵커 높이 = a × 기준항 높이 + b · 앵커 시각 = 기준항 시각 + 조시차」 (사용자 결정 2026-11-29 「C로 하자」).
 *         (초보자용: 기준 표준항의 1년치 곡선은 한 해에 한 번 받아 저장소에 둔다. 앵커마다 a·b·조시차(재료)는
 *          평소 하던 TideBED 수집 한 번에서 저절로 배워 둔다. 그다음부터 그 앵커는 새벽에 부르지 않는다.)
 * ----------------------------------------------------------------------------
 * [왜 — 2026-11-29 측정, local_server/scripts/TIDE_YEAR_COLLECT_README.md 진행 기록]
 *   서해·남해 앵커 40곳 × 사리·중간·조금 3일, 실제 1분 곡선과 견줌: 이 방식 최대 오차 1.3cm(평균 0.3cm).
 *   새벽 앵커 수집이 하루 약 2,000번이던 것을 0번으로(기준항 곡선은 해마다 한 번 약 4만 5천 번).
 *
 * [동작]
 *   - 재료 배우기 learnParams: 수집기가 평소처럼 하루치(1분 곡선)를 받으면 그 줄들(obsrvnHgt ↔ slctdHgt)로 a·b 를 최소제곱으로 맞추고
 *     조시차·기준항 이름과 함께 DATA_DIR/tide_ref_params.json 에 둔다(좌표 5소수점 열쇠). 맞춤 잔차가 2cm 를 넘거나 줄이 1,000개 미만이면 배우지 않는다. 60일 지나면 다시 배우고 옛 재료와 견준다.
 *   - 곡선 만들기 synthPages: 재료가 있고 그 기준항의 곡선 파일(client/tide_data/ref_curves_<연도>/<코드>.refgz — scripts/collect_tide_ref_curves.js)이
 *     그날을 덮으면, TideBED min=1 응답과 같은 꼴의 1,440줄(obsrvnDt·obsrvnHgt·slctdDt·slctdHgt·obsvtrNm)을 만들어 요청한 페이지만 돌려준다.
 *     기준항 곡선은 10분 간격 — 사이 분은 직선으로 메운다(측정: 직선 메움 오차 최대 1.7cm). slctdHgt 는 TideBED 처럼 정수 cm.
 *   - 못 만들면 null → 호출처(tide_collector.collectTideBedPages)가 예전처럼 TideBED 를 부른다(그 결과로 재료를 배운다).
 *   - 끼운 곡선(<코드>.synth.refgz — scripts/build_synth_ref_curve.js, 2026-12-08): TideBED 가 그 해 곡선을 주지 않는 기준항(2027 향화도항)의 대용. 진짜 날이 우선 ·
 *     오늘 곡선이 끼운 것뿐이면 그 기준항 재료는 만료돼도 유지(getParams). 검사 scripts/test_synth_ref_curve.js.
 *   - 격자 없음 기억 markNoGrid/isNoGrid: 앵커 원좌표가 격자 밖(코드 10)이면(인근 좌표로 보정해 받는 앵커) 7일 동안 다시 묻지 않게.
 *
 * [연계]
 *  - 사용하는 파일 : services/tidebed_time_fix.js(toAbsMin·fromAbsMin) · client/tide_data/ref_curves_<연도>/(저장소 — 배포 이미지에 들어간다)
 *  - 서버 API      : 없음(상태는 getStats — tide_field_collector getStatus 가 싣는다)
 *  - 나를 쓰는 곳  : services/tide_collector.js collectTideBedPages(opts.synthetic) ·
 *                    services/tide_field_collector.js · hazard_rocks_tide_collector.js · jeju_isolation_tide_collector.js(격자 조회 생략 판단)
 *  - 검사          : scripts/test_tide_ref_curves.js
 * [로드 순서] require 전용. 파일은 처음 쓸 때 읽는다.
 * ============================================================================
 */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { toAbsMin, fromAbsMin } = require('./tidebed_time_fix');

const DATA_DIR = path.join(__dirname, '..', 'data');
// 시험은 TIDE_REF_PARAMS_FILE 로 임시 파일을 쓴다 — 안 그러면 시험의 가짜 「격자 없음」 답이 진짜 재료 파일에 남는다(2026-11-29 실제로 남았다).
let PARAMS_FILE = process.env.TIDE_REF_PARAMS_FILE || path.join(DATA_DIR, 'tide_ref_params.json');
let REF_ROOT = path.join(__dirname, '..', '..', 'client', 'tide_data');
// 기준항 곡선을 찾는 두 자리: 저장소(배포 이미지) → 서버 볼륨(관리자 「조석」 탭이 받아 둔 곳 — DATA_DIR/tide_year/<연도>/, services/tide_year_job.design.md)
let VOLUME_ROOT = path.join(DATA_DIR, 'tide_year');
// 맞춤 잔차 상한 2cm: 이 상한이 없으면 기준항이 바뀐 날·깨진 응답으로 맞춘 엉뚱한 a·b 가 그 앵커의 곡선을 계속 틀리게 만든다
//   (임의항 1,363곳 실측 최대 잔차 1.44cm — 2026-11-29 독립 검토 5 로 3→2cm).
const MAX_FIT_RES_CM = 2;
// 격자 없음 기억 7일·코드 10 만: 이 기한이 없으면 격자가 바뀌어 생긴 좌표도 영원히 다시 묻지 않는다. 30일이던 것을 독립 검토 1 로 줄였다
//   (일시 이상 응답 하나가 한 달짜리 기억이 되지 않게).
const NOGRID_TTL_MS = 7 * 24 * 3600000;
// 재료 유효 60일(사용자 결정 2026-12-05 「60일마다 하자」 — 같은 날 앞서 1년(「나로 하자.」)으로 늘렸다가 되돌렸다).
//   이 기한이 없으면 한 번 배운 재료를 다시 맞춰 볼 일이 없다(재료가 있으면 TideBED 를 부르지 않으므로). 지나면 한 번 TideBED 로 받아 다시 배우고,
//   옛 재료와 2cm 넘게 다르면 상태에 남긴다(독립 검토 2 — 임의항 12일 맞춤은 한 해 안에서 a 의 흔들림 중앙 0.0005 였다).
const PARAMS_TTL_MS = 60 * 24 * 3600000;
// 재확인을 사흘로 나눈다(사용자 결정 2026-12-05 「315곳을 105곳씩 나눠서 하는게 좋겠다. 3일간 나눠서」).
//   이게 없으면 같은 밤에 배운 앵커 전부가 60일 뒤 같은 밤에 한꺼번에 TideBED 를 부른다(315곳 × 5번).
//   좌표 열쇠로 0·1·2 조를 정해 기한에 0·1·2일을 더한다 — 좌표가 고르게 흩어져 조마다 대략 3분의 1(정확히 105 는 아니다).
const SPLIT_DAYS = 3;
/** 그 좌표의 재확인 조(0·1·2). 예: splitOf('34.50000,126.30000') → 1 */
const splitOf = key => { let h = 0; for (const ch of String(key)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % SPLIT_DAYS; };
const DRIFT_WARN_CM = 2;
const CACHE_MAX = 40;   // 메모리에 둘 기준항 곡선 파일 수(한 파일 약 300KB 풀린 크기)
const norm = s => String(s || '').replace(/\(.*?\)/g, '').replace(/(항|도)$/, '');
const keyOf = (lat, lon) => `${(Math.round(+lat * 100000) / 100000).toFixed(5)},${(Math.round(+lon * 100000) / 100000).toFixed(5)}`;

let _params = null;
const _refCache = new Map(), _index = new Map();
const stats = { synth: 0, learned: 0, refused: 0, missingRef: new Set(), noCurveRef: new Set(), noCurveDay: 0, fallbackWithParams: 0, drift: [], synthRef: new Set(), keptParams: new Set() };

function loadParams() {
    if (_params) return _params;
    try { _params = JSON.parse(fs.readFileSync(PARAMS_FILE, 'utf8')) || {}; } catch (e) { _params = {}; }
    return _params;
}
function saveParams() {
    try {
        fs.mkdirSync(path.dirname(PARAMS_FILE), { recursive: true });
        fs.writeFileSync(PARAMS_FILE + '.tmp', JSON.stringify(_params));
        fs.renameSync(PARAMS_FILE + '.tmp', PARAMS_FILE);
    } catch (e) { console.warn('[tide_ref_curves] 재료 저장 실패:', e.message); }
}

// [못 배운 까닭 기록 — 2026-12-06 사용자 「진행」] 운영에서 앵커 67곳이 재료를 못 배웠는데 거른 횟수(stats.refused)는 서버가 다시 켜지면 0 이 되고
//   까닭은 어디에도 남지 않아 가릴 수 없었다. 좌표마다 마지막 까닭을 재료 파일 옆(…_why.json)에 적는다 — 없으면: 왜 못 배웠는지 알 길이 없다.
//   why: 'rows'(쓸 줄이 1000 미만) · 'ref'(하루치에 기준항 이름이 여럿) · 'shift'(조시차가 한 값이 아님) · 'flat'(기준항 높이가 한 값) · 'fit'(맞춤 잔차 2cm 초과) ·
//        'grid_code'(격자 조회가 10 아닌 코드로 빈 답) · 'grid_error'(격자 조회 실패). 배우면 지운다. 수집 동작에는 쓰지 않는다(읽기는 진단뿐).
let _why = null;
const whyFile = () => PARAMS_FILE.replace(/\.json$/, '') + '_why.json';
function loadWhy() {
    if (_why) return _why;
    try { _why = JSON.parse(fs.readFileSync(whyFile(), 'utf8')) || {}; } catch (e) { _why = {}; }
    return _why;
}
/** 그 좌표의 못 배운 까닭을 적는다(why 가 null 이면 지운다). 예: noteWhy(34.656, 125.424, { why: 'fit', maxRes: 3.1 })
 *  [연계] ← learnParams · services/tide_field_collector.js collectOne(격자 조회 답) / → whyOf */
function noteWhy(lat, lon, why) {
    const W = loadWhy(), k = keyOf(lat, lon);
    if (!why && !W[k]) return;
    if (why) W[k] = Object.assign({ at: new Date().toISOString() }, why); else delete W[k];
    try {
        fs.mkdirSync(path.dirname(whyFile()), { recursive: true });
        fs.writeFileSync(whyFile() + '.tmp', JSON.stringify(W));
        fs.renameSync(whyFile() + '.tmp', whyFile());
    } catch (e) { console.warn('[tide_ref_curves] 까닭 저장 실패:', e.message); }
}
/** 그 좌표에 적힌 마지막 까닭(없으면 null). 예: whyOf(34.656, 125.424) → { at:'2026-12-06T17:03:11.000Z', why:'fit', maxRes:3.1, … } */
function whyOf(lat, lon) { return loadWhy()[keyOf(lat, lon)] || null; }

/**
 * 그 해 기준항 이름 → 코드 표. 예: indexOf(2027) → Map{'벽파진' → 'SO_0537', …}
 * @param {number} year @returns {Map<string,string>}
 * [연계] ← refCodeFor. scripts/collect_tide_ref_curves.js 가 쓴 _index.json 을 읽는다.
 */
function indexOf(year) {
    if (_index.has(year)) return _index.get(year);
    let m = new Map();
    for (const root of [REF_ROOT, path.join(VOLUME_ROOT, String(year))]) {
        try { const j = JSON.parse(fs.readFileSync(path.join(root, `ref_curves_${year}`, '_index.json'), 'utf8')); for (const [n, c] of Object.entries(j)) if (!m.has(norm(n))) m.set(norm(n), c); } catch (e) { /* 그 자리에 그 해 파일 없음 */ }
    }
    _index.set(year, m);
    return m;
}

/**
 * 기준항 코드·날짜의 10분 곡선 하루치(144개, 0.1cm 정수) — 그 해 파일, 없으면 앞뒤 해 파일(각 파일은 전해 12-31·다음 해 01-01 도 담는다).
 * 예: dayArray('SO_0537', '20270124') → [3330, 3412, …]  | null
 * [연계] ← refValue
 */
function dayArray(code, ymd) {
    const r = dayRec(code, ymd);
    return r ? r.arr : null;
}

/** 그 해 파일 하나(진짜 <코드>.refgz 또는 끼운 <코드>.synth.refgz)를 읽어 캐시에 둔다 — 없으면 null. */
function refFile(yr, code, suffix) {
    const k = `${yr}/${code}${suffix}`;
    let rec = _refCache.get(k);
    if (rec === undefined) {
        rec = null;
        for (const root of [REF_ROOT, path.join(VOLUME_ROOT, String(yr))]) {
            try { rec = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, `ref_curves_${yr}`, `${code}${suffix}.refgz`))).toString()); break; }
            catch (e) { /* 이 자리에 없음 */ }
        }
        if (_refCache.size >= CACHE_MAX) _refCache.delete(_refCache.keys().next().value);
        _refCache.set(k, rec);
    }
    return rec;
}

/**
 * 그날 144개와 출처. 진짜 파일(그 해·다음 해·전해)을 먼저 다 보고, 어디에도 그날이 없을 때만 끼운 곡선(<코드>.synth.refgz)을 본다.
 *   [끼운 곡선 — 2026-12-08 사용자 「진행」] TideBED 가 2027 향화도항 곡선을 주지 않아(resultCode 03) 조석예보 고·저조 + 낙월도 모양으로 만든 대용
 *   (scripts/build_synth_ref_curve.js — 12월 측정 RMS 8.6cm). 진짜를 나중에 받으면(수집기가 <코드>.refgz 에 쓴다) 그날부터 진짜가 이긴다 —
 *   이 순서가 없으면 대용이 진짜를 가리거나, 수집기가 대용 날을 「받은 날」로 보고 건너뛴다(그래서 파일 이름도 따로).
 * 예: dayRec('DT_0066', '20270124') → { arr:[1210, …], synth:true } · dayRec('SO_0537', '20270124') → { arr:[…], synth:false } | null
 * [연계] ← dayArray · getParams(재료 유지 판단)
 */
function dayRec(code, ymd) {
    const y = +ymd.slice(0, 4), yrs = [y, y + 1, y - 1];
    for (const suffix of ['', '.synth']) {
        for (const yr of yrs) {
            const rec = refFile(yr, code, suffix), arr = rec && rec.days && rec.days[ymd];
            if (Array.isArray(arr) && arr.length === 144) {
                if (suffix) stats.synthRef.add(rec.name || code);
                return { arr, synth: !!suffix };
            }
        }
    }
    return null;
}

/** 오늘(KST) 그 기준항 곡선이 끼운 곡선뿐인가. 예: todayIsSynth('향화도항') → true(2027 향화도항) · todayIsSynth('벽파진') → false */
function todayIsSynth(ref) {
    const ymd = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10).replace(/-/g, '');
    const code = refCodeFor(ref, ymd);
    const r = code ? dayRec(code, ymd) : null;
    return !!(r && r.synth);
}

/** 기준항 이름 → 코드(그 해, 없으면 전해·다음 해 목록). 예: refCodeFor('향화도항', '20270124') → 'DT_0066' | null  [연계] ← synthDay · todayIsSynth */
function refCodeFor(ref, ymd) {
    const y = +ymd.slice(0, 4);
    return indexOf(y).get(norm(ref)) || indexOf(y - 1).get(norm(ref)) || indexOf(y + 1).get(norm(ref)) || null;
}

/**
 * 기준항 시각(절대 분)의 높이(cm, 소수) — 10분 표본 사이는 직선.
 * 예: refValue('SO_0537', toAbsMin('2027-01-24 06:45')) → -60.4
 * @returns {number|null}
 * [연계] ← synthDay
 */
function refValue(code, absMin) {
    const ymd = fromAbsMin(absMin - (absMin % 1440)).slice(0, 10).replace(/-/g, '');
    const m = absMin % 1440, i = Math.floor(m / 10), f = (m % 10) / 10;
    const a = dayArray(code, ymd);
    if (!a) return null;
    if (f === 0) return a[i] / 10;
    let b;
    if (i < 143) b = a[i + 1];
    else { const nxt = dayArray(code, fromAbsMin(absMin - m + 1440).slice(0, 10).replace(/-/g, '')); if (!nxt) return null; b = nxt[0]; }
    return (a[i] + (b - a[i]) * f) / 10;
}

/**
 * TideBED 하루치 줄들로 그 좌표의 재료(기준항·조시차·a·b)를 배워 둔다.
 * 예: learnParams(34.5, 126.3, items) → {ref:'벽파진', shift:8, a:0.98, b:0.2, maxRes:0.6}  (줄 1,000개 미만·잔차 3cm 넘음 → null)
 * @param {number} lat @param {number} lon @param {Array} items TideBED 줄(obsrvnDt·obsrvnHgt·slctdDt·slctdHgt·obsvtrNm — 날짜는 tidebed_time_fix 로 바로잡은 뒤)
 * [연계] ← services/tide_collector.js collectTideBedPages(opts.synthetic 인데 못 만들어 TideBED 를 부른 뒤) — 다음 수집부터 부르지 않으려고
 */
function learnParams(lat, lon, items) {
    const rows = (items || []).filter(i => i && i.obsrvnDt && i.slctdDt && i.obsrvnHgt != null && i.slctdHgt != null && !i._synthetic);
    if (rows.length < 1000) { noteWhy(lat, lon, { why: 'rows', rows: rows.length, items: (items || []).length }); return null; }
    const ref = rows[0].obsvtrNm;
    if (!ref || rows.some(r => r.obsvtrNm !== ref)) { stats.refused++; noteWhy(lat, lon, { why: 'ref', refs: [...new Set(rows.map(r => r.obsvtrNm))].slice(0, 4) }); return null; }
    const shifts = new Set(rows.map(r => toAbsMin(r.slctdDt) - toAbsMin(r.obsrvnDt)));
    if (shifts.size !== 1) { stats.refused++; noteWhy(lat, lon, { why: 'shift', ref, shifts: [...shifts].slice(0, 6), kinds: shifts.size }); return null; }
    const shift = [...shifts][0];
    const xs = rows.map(r => parseFloat(r.obsrvnHgt)), ys = rows.map(r => parseFloat(r.slctdHgt)), n = xs.length;
    const mx = xs.reduce((s, x) => s + x, 0) / n, my = ys.reduce((s, y) => s + y, 0) / n;
    let sxy = 0, sxx = 0;
    for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
    if (!sxx) { stats.refused++; noteWhy(lat, lon, { why: 'flat', ref }); return null; }
    const a = sxy / sxx, b = my - a * mx;
    let maxRes = 0;
    for (let i = 0; i < n; i++) maxRes = Math.max(maxRes, Math.abs(ys[i] - (a * xs[i] + b)));
    if (maxRes > MAX_FIT_RES_CM) { stats.refused++; noteWhy(lat, lon, { why: 'fit', ref, shift, maxRes: +maxRes.toFixed(2), a: +a.toFixed(4), b: +b.toFixed(2) }); return null; }
    const p = { ref, shift, a: +a.toFixed(6), b: +b.toFixed(3), maxRes: +maxRes.toFixed(2), at: new Date().toISOString() };
    const old = loadParams()[keyOf(lat, lon)];
    if (old && !old.noGrid) {   // 다시 배울 때 옛 재료와 견준다 — 그날 높이 범위에서 두 식의 차가 2cm 넘거나 조시차·기준항이 바뀌었으면 남긴다
        const lo = Math.min(...xs), hi = Math.max(...xs);
        const driftCm = Math.max(...[lo, hi].map(h => Math.abs((p.a * h + p.b) - (old.a * h + old.b))));
        if (driftCm > DRIFT_WARN_CM || old.shift !== p.shift || old.ref !== p.ref) {
            stats.drift.push({ key: keyOf(lat, lon), ref: p.ref, oldRef: old.ref, driftCm: +driftCm.toFixed(1), shift: p.shift, oldShift: old.shift, at: p.at });
            if (stats.drift.length > 50) stats.drift.shift();
            console.warn(`[tide_ref_curves] 재료가 바뀜 ${keyOf(lat, lon)}: ${old.ref}→${p.ref} 조시차 ${old.shift}→${p.shift} · 높이 차 최대 ${driftCm.toFixed(1)}cm`);
        }
    }
    loadParams()[keyOf(lat, lon)] = p;
    saveParams();
    noteWhy(lat, lon, null);
    stats.learned++;
    return p;
}

/** 그 좌표의 재료(격자 없음 표시·60일(+조에 따라 0~2일) 지난 재료는 null — 지나면 수집기가 TideBED 로 한 번 받아 다시 배운다).
 *  [재료 유지 — 2026-12-08 사용자 「진행」 「6곳은 새로 배울 수 없을 때 기존 보정값을 계속 쓰게」] 기한이 지났어도 오늘 그 기준항 곡선이
 *  끼운 곡선뿐이면(진짜가 없음 = TideBED 가 그 기준항 자료를 안 줌) 그대로 쓴다 — 없으면: 다시 배우려고 TideBED 를 부르지만 자료가 없어(03) 못 배우고,
 *  재료가 없으니 끼운 곡선도 못 써 그 앵커는 곡선이 끊긴다(2027 향화도항 6곳 — 2월쯤). 진짜 날이 생기면 이 예외는 저절로 풀려 다시 배운다. */
function getParams(lat, lon) {
    const k = keyOf(lat, lon), p = loadParams()[k];
    if (!p || p.noGrid) return null;
    if (Date.now() - Date.parse(p.at) < PARAMS_TTL_MS + splitOf(k) * 24 * 3600000) return p;
    if (todayIsSynth(p.ref)) { stats.keptParams.add(k); return p; }
    return null;
}
/** 재료가 있나 — 있으면 그 좌표는 격자가 있다(수집기가 격자 조회를 건너뛴다). */
function hasParams(lat, lon) { return !!getParams(lat, lon); }
/** 그 좌표가 격자 밖이라는 답(코드 10)을 받았다 — 7일 동안 다시 묻지 않게 적어 둔다. 코드 10 이 아니면(빈 정상 응답 등) 적지 않는다 ·
 *  재료가 있는 좌표는 건드리지 않는다. 예: markNoGrid(33.4, 126.2, '10') */
function markNoGrid(lat, lon, code) {
    if (String(code) !== '10') return;
    const P = loadParams(), k = keyOf(lat, lon);
    if (P[k] && !P[k].noGrid) return;
    P[k] = { noGrid: true, at: new Date().toISOString() };
    saveParams();
}
/** 7일 안에 격자 밖이라는 답을 받은 좌표인가. */
function isNoGrid(lat, lon) {
    const p = loadParams()[keyOf(lat, lon)];
    return !!(p && p.noGrid && Date.now() - Date.parse(p.at) < NOGRID_TTL_MS);
}

/**
 * 재료 + 기준항 곡선으로 그날 1,440줄을 만든다(TideBED min=1 하루치와 같은 꼴·순서). 못 만들면 null.
 * 예: synthDay(34.5, 126.3, '20270124') → [{obsrvnDt:'2027-01-24 00:00', obsrvnHgt:333.0, slctdDt:'2027-01-24 00:08', slctdHgt:327, obsvtrNm:'벽파진', _synthetic:true}, …]
 * [연계] ← synthPages
 */
function synthDay(lat, lon, ymd) {
    const p = getParams(lat, lon);
    if (!p) return null;
    const code = refCodeFor(p.ref, ymd);
    if (!code) { stats.missingRef.add(p.ref); stats.fallbackWithParams++; return null; }
    const t0 = toAbsMin(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)} 00:00`), out = [];
    for (let m = 0; m < 1440; m++) {
        const h = refValue(code, t0 + m);
        if (h == null) { stats.noCurveDay++; stats.noCurveRef.add(`${p.ref}(${code})`); stats.fallbackWithParams++; return null; }
        out.push({ obsrvnDt: fromAbsMin(t0 + m), obsrvnHgt: +h.toFixed(2), slctdDt: fromAbsMin(t0 + m + p.shift), slctdHgt: Math.round(p.a * h + p.b), obsvtrNm: p.ref, _synthetic: true });
    }
    return out;
}

/**
 * 요청한 페이지만 돌려준다(1페이지 = 0~299번째 줄 … 5페이지 = 1200~1439번째 줄 — TideBED numOfRows 300 과 같다).
 * 예: synthPages(lat, lon, '20270124', [5]) → 240줄 | null
 * [연계] ← services/tide_collector.js collectTideBedPages(opts.synthetic)
 */
function synthPages(lat, lon, reqDate, pages) {
    const all = synthDay(lat, lon, String(reqDate));
    if (!all) return null;
    stats.synth++;
    return pages.flatMap(pg => all.slice((pg - 1) * 300, pg * 300));
}

/** 상태(관리자·진단): 만든 횟수·배운 재료 수·거른 수·곡선 없는 기준항. */
function getStats() {
    const P = loadParams();
    return { synth: stats.synth, learned: stats.learned, refused: stats.refused, noCurveDay: stats.noCurveDay, missingRef: [...stats.missingRef],
        noCurveRef: [...stats.noCurveRef], fallbackWithParams: stats.fallbackWithParams, drift: stats.drift.slice(-10),
        synthRef: [...stats.synthRef], keptParams: stats.keptParams.size,   // 끼운 곡선을 쓴 기준항 · 그 때문에 기한 지나도 유지한 재료 수(2026-12-08)
        note: '서버가 다시 켜지면 숫자는 0 부터 다시 센다(재료·격자 없음 수는 파일에서)',
        params: Object.values(P).filter(p => !p.noGrid).length, noGrid: Object.values(P).filter(p => p.noGrid).length };
}

/** 재료 파일에 든 좌표 열쇠들(진단용 — 기한이 지난 것도 넣는다). 예: listKeys() → { params: ['34.65600,125.42400', …], noGrid: ['34.68450,125.18400', …] }
 *  [연계] ← services/tide_field_collector.js getAnchorReport(앵커마다 배웠는지 가린다) */
function listKeys() {
    const P = loadParams(), out = { params: [], noGrid: [] };
    Object.keys(P).forEach(k => (P[k].noGrid ? out.noGrid : out.params).push(k));
    return out;
}

/** 그 기준항의 1년치 곡선이 그 해(또는 앞뒤 해) 목록에 있나 — 없으면 재료가 있어도 못 만들어 TideBED 로 되돌아간다(진단용). 예: hasRefCurve('벽파진', 2026) → true · hasRefCurve('영광', 2026) → false
 *  @param {string} name 기준항 이름 @param {number} year @returns {boolean}  [연계] ← services/tide_field_collector.js getAnchorReport / synthDay 와 같은 찾기 순서 */
function hasRefCurve(name, year) { return [year, year - 1, year + 1].some(y => indexOf(y).has(norm(name))); }

/** 시험용 — 파일 위치를 바꾸고 메모리를 비운다. */
function _setPathsForTest(paramsFile, refRoot, volumeRoot) {
    PARAMS_FILE = paramsFile; REF_ROOT = refRoot; VOLUME_ROOT = volumeRoot || path.join(refRoot, '_volume'); _params = null; _why = null; _refCache.clear(); _index.clear();
    stats.synth = stats.learned = stats.refused = stats.noCurveDay = stats.fallbackWithParams = 0; stats.missingRef.clear(); stats.noCurveRef.clear(); stats.drift.length = 0; stats.synthRef.clear(); stats.keptParams.clear();
}

module.exports = { learnParams, getParams, hasParams, markNoGrid, isNoGrid, synthDay, synthPages, refValue, getStats, listKeys, noteWhy, whyOf, hasRefCurve, keyOf, splitOf, _setPathsForTest };
