#!/usr/bin/env node
/**
 * 파일명: local_server/scripts/collect_tide_ref_curves.js
 * 역할: 기준 표준항(TideBED 가 임의 지점의 기준으로 쓰는 표준항)마다 **1년치 10분 간격 물높이 곡선**을 받아 둔다.
 *       (초보자용: 새벽마다 앵커 355곳의 곡선을 받는 대신, 기준항 곡선을 한 해에 한 번 받아 두고
 *        「앵커 높이 = a × 기준항 높이 + b, 시각 = 기준항 + 조시차」로 서버가 스스로 만든다 — 사용자 결정 「C로 하자」.)
 *
 * [왜 — 2026-11-29 측정 (TIDE_YEAR_COLLECT_README.md 진행 기록)]
 *   앵커 40곳 × 3일, 실제 1분 곡선과 견줌: 기준항 곡선 × 재료 = 최대 오차 1.3cm. 고·저조만 잇는 반정현파는 최대 114cm 라 못 쓴다.
 *   우리가 받아 둔 표준항 자료(조석예보 API)는 고·저조뿐이라 곡선이 따로 있어야 한다.
 *
 * [어떻게 받나]
 *   기준항 좌표는 대개 뭍·항구 안이라 TideBED 가 격자를 안 준다(2026-11-29 표준항 10곳 중 8곳 「자료 없음」).
 *   그래서 **그 기준항을 쓰는 임의항 좌표**(points_<연도>/tidebed_verify/<id>.json — 기준항 이름·물은 좌표가 있다)로 묻고,
 *   응답의 기준항 곡선(obsrvnDt·obsrvnHgt)을 쓴다. min=10 이면 하루 144줄이 한 번에 온다(하루 1번 호출).
 *   날짜는 전해 12-31 ~ 다음 해 01-01(367일 — 조시차로 넘는 자정 몫).
 *
 * [쓰는 법]
 *   TIDEBED_KEYS="키1,키2,키3" NODE_USE_ENV_PROXY=1 node local_server/scripts/collect_tide_ref_curves.js 2027 [--budget 7000] [--until 06:50] [--codes DT_0001,SO_0537]
 *   ⚠TideBED 는 02:40~06:50 KST 에만(사용자 규칙 — 운영 앱이 같은 키를 쓴다). 끊겨도 받은 날까지 남아 이어받는다.
 *
 * [쓰는 것] client/tide_data/ref_curves_<연도>/<코드>.refgz (gzip 한 JSON — 확장자 .gz 는 .gitignore 의 정적 압축 산출물 규칙에 걸려 바꿨다)
 *   { code, name, year, step:10, from:{id,lat,lon}, days: { 'YYYYMMDD': [144개 — 0.1cm 정수, 그날 00:00 부터 10분마다] } }
 *   client/tide_data/ref_curves_<연도>/_index.json  { 기준항이름: 코드 } — 서버(services/tide_ref_curves.js)가 이름으로 찾는다.
 *
 * [연계]
 *   - 읽는 것: points_<연도>/tidebed_verify/*.json · Raw_tide_data/<연도>_hghlw/_coords.csv(이름 → 코드)
 *   - 다음 단계: services/tide_ref_curves.js 가 이 곡선 + 앵커 재료로 앵커 1분 곡선을 만든다(새벽 API 수집 대신).
 * [로드 순서] 단독 실행 스크립트.
 */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');

const URL_BASE = 'https://apis.data.go.kr/1192136/tidebed/GetTidebedApiService';
const args = process.argv.slice(2);
const YEAR = +args[0];
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const BUDGET = parseInt(opt('--budget', '7000'), 10);
const UNTIL = opt('--until', '06:50');
// TIDE_DATA_ROOT: 출력 뿌리(기본 저장소 client/tide_data) — 운영 서버 「조석」 탭은 볼륨을 넘긴다(services/tide_year_job.design.md)
const TD = process.env.TIDE_DATA_ROOT || path.join(__dirname, '..', '..', 'client', 'tide_data');
const OUT = path.join(TD, `ref_curves_${YEAR}`);
const BREAKER = 8;
// 해의 일부만(2026-12-05 사용자 「지금할 수 있는 작업은 지금 당장 … 새벽 앵커 대체」 — 2026 기준항 곡선이 없어 12월 앵커를 못 만들었다):
//   --from YYYYMMDD : 그 전날 ~ 다음 해 01-01 만 받는다 · --meta-year Y : 기준항마다 물을 좌표(tidebed_verify)를 그 해 폴더에서 읽는다
//   예: … collect_tide_ref_curves.js 2026 --meta-year 2027 --from 20261205  (122곳 × 29일)
const FROM = opt('--from', ''), META = opt('--meta-year', String(YEAR));
const START_T = FROM ? Date.UTC(+FROM.slice(0, 4), +FROM.slice(4, 6) - 1, +FROM.slice(6, 8)) - 86400000 : Date.UTC(YEAR - 1, 11, 31);
const DAYS_SPAN = FROM ? Math.round((Date.UTC(YEAR + 1, 0, 1) - START_T) / 86400000) + 1
    : (YEAR % 4 === 0 && (YEAR % 100 !== 0 || YEAR % 400 === 0) ? 366 : 365) + 2;   // 전해 12-31 ~ 다음 해 01-01 — 2028(윤년)은 368일(독립 검토)
// 다음 해 01-01 은 API 가 아직 안 주는 해가 있다(2026-11-30 실측: 2028-01-01 → 「자료 없음」, 표준항 API 도 17곳만 준다).
// 그날은 있으면 받고 없으면 「끝」으로 친다 — 실행마다 한 번씩 다시 물어 나오면 채운다(서버 ① --edge 와 같은 취급, 설계 §9-13).
const EDGE_YMD = `${YEAR + 1}0101`, REQUIRED = DAYS_SPAN - 1;
const isComplete = days => Object.keys(days).length >= DAYS_SPAN || (Object.keys(days).length >= REQUIRED && !days[EDGE_YMD]);
const EDGE_MISSING = new Set();   // 이번 실행에서 다음 해 01-01 이 「자료 없음」이던 기준항
const PROG = {};   // 기준항 코드 → 받은 날 수(진행표 _progress.json — 받는 도중에도 쓴다)
let REFS_TOTAL = 0;
/** 진행표를 쓴다 — 서버 「조석」 탭 게이지가 gz 를 풀지 않고 읽는다. 끊겨도(중단·배포) 받은 데까지 보이게 저장할 때마다(독립 검토 M2). */
function writeProgress() { try { fs.writeFileSync(path.join(OUT, '_progress.json'), JSON.stringify({ at: new Date().toISOString(), of: REFS_TOTAL, daysPerRef: DAYS_SPAN, required: REQUIRED, edgeMissing: EDGE_MISSING.size, days: PROG })); } catch (e) { /* 진행표 실패는 수집을 막지 않는다 */ } }
const norm = s => String(s).replace(/\(.*?\)/g, '').replace(/(항|도)$/, '');

const keys = (process.env.TIDEBED_KEYS || '').split(',').map(s => s.trim()).filter(Boolean).map(k => ({ k, left: BUDGET }));
let rr = 0, calls = 0, stop = null, failStreak = 0;
const kstMin = () => { const d = new Date(Date.now() + 9 * 3600000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const startMin = kstMin();
/** 멈출 시각(KST)을 지났나 — 밤에 시작해 새벽까지 도는 경우도 셈한다(collect_tidebed_fullyear.js 와 같다). */
function pastUntil() {
    const [h, m] = UNTIL.split(':').map(Number), until = h * 60 + m, now = kstMin();
    return startMin > until ? (now <= startMin && now >= until) : now >= until;
}
function pickKey() {
    for (let i = 0; i < keys.length; i++) { const c = keys[(rr++) % keys.length]; if (c.left > 0) { c.left--; return c; } }
    return null;
}

/**
 * 그 좌표·날짜의 TideBED 10분 곡선 한 번 → { ref, h:[144] } | 'nogrid' | null(실패)
 * 예: (34.55, 126.29, '20270124') → { ref:'벽파진', h:[3330, 3412, …] }  (0.1cm 정수, obsrvnDt 00:00 부터 10분마다)
 * [연계] ← doRef. collect_tidebed_verify.js page() 와 같은 요청에 min=10 만 다르다.
 */
async function day(lat, lon, ymd) {
    for (let t = 0; t < 8; t++) {
        const c = pickKey();
        if (!c) { stop = stop || '키 한도 소진'; return null; }
        calls++;
        try {
            const r = await fetch(`${URL_BASE}?serviceKey=${encodeURIComponent(c.k)}&lat=${lat}&lot=${lon}&reqDate=${ymd}&type=json&min=10&numOfRows=300&pageNo=1`, { signal: AbortSignal.timeout(40000) });
            const text = await r.text();
            if (/LIMITED_NUMBER|SERVICE_KEY|DEADLINE/.test(text)) { c.left = 0; continue; }
            const j = JSON.parse(text), rc = String((j.header || {}).resultCode);
            if (rc === '10' || rc === '03') return 'nogrid';
            if (rc === '00') {
                let it = j.body && j.body.items && j.body.items.item; it = Array.isArray(it) ? it : (it ? [it] : []);
                const iso = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
                const h = new Array(144).fill(null);
                for (const x of it) {
                    if (!String(x.obsrvnDt).startsWith(iso)) continue;
                    const m = +x.obsrvnDt.slice(11, 13) * 60 + +x.obsrvnDt.slice(14, 16);
                    if (m % 10 === 0) h[m / 10] = Math.round(parseFloat(x.obsrvnHgt) * 10);
                }
                if (h.some(v => v == null)) { /* 몇 칸이 비었다 — 다시 */ }
                else return { ref: it[0] && it[0].obsvtrNm, h };
            }
        } catch (e) { /* 끊김·시간 초과 → 다시 */ }
        await new Promise(res => setTimeout(res, Math.min(1500 * (t + 1), 15000)));
    }
    return null;
}

const ymdOf = d => d.toISOString().slice(0, 10).replace(/-/g, '');
/** 기준항 하나의 367일을 받아 gz 파일에 쌓는다(받은 날은 건너뜀). @returns 받은 날 수 */
async function doRef(ref) {
    const file = path.join(OUT, ref.code + '.refgz');
    const rec = fs.existsSync(file) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString())
        : { code: ref.code, name: ref.name, year: YEAR, step: 10, from: ref.from, days: {} };
    const save = () => { fs.writeFileSync(file + '.tmp', zlib.gzipSync(JSON.stringify(rec))); fs.renameSync(file + '.tmp', file); PROG[ref.code] = Object.keys(rec.days).length; writeProgress(); };
    let n = 0;
    for (let t = START_T; t <= Date.UTC(YEAR + 1, 0, 1); t += 86400000) {
        const ymd = ymdOf(new Date(t));
        if (rec.days[ymd]) continue;
        if (stop || pastUntil()) { stop = stop || `멈출 시각(${UNTIL} KST)`; break; }
        const r = await day(ref.from.lat, ref.from.lon, ymd);
        if (r === null) { if (++failStreak >= BREAKER) stop = stop || `연속 ${BREAKER}회 실패`; break; }
        failStreak = 0;
        if (r === 'nogrid' && ymd === EDGE_YMD) { EDGE_MISSING.add(ref.code); break; }   // 다음 해 첫날은 아직 없을 수 있다 — 위 EDGE_YMD 설명
        if (r === 'nogrid') { console.log(`  ⚠ ${ref.name}: ${ref.from.id} 좌표가 ${ymd} 에 격자 없음 — 이 기준항은 멈춘다`); break; }
        if (norm(r.ref) !== norm(ref.name)) { console.log(`  ⚠ ${ref.name}: ${ymd} 응답 기준항이 「${r.ref}」 — 싣지 않는다`); continue; }
        rec.days[ymd] = r.h; n++;
        if (n % 30 === 0) save();
    }
    save();
    return Object.keys(rec.days).length;
}

/** 서버(services/tide_year_job.js)가 읽는 마지막 한 줄 — 멈춘 까닭을 기계가 읽는 꼴로(2026-11-29 설계 §9-2). */
const toolResult = (stop, calls) => console.log('TIDE_TOOL_RESULT ' + JSON.stringify({ stop: !stop ? 'done' : /한도/.test(stop) ? 'quota' : /멈출 시각/.test(stop) ? 'until' : /연속/.test(stop) ? 'breaker' : 'other', calls, reason: stop || null }));

async function main() {
    if (!YEAR || !keys.length) { console.error('사용: TIDEBED_KEYS=… node collect_tide_ref_curves.js <연도> [--budget N] [--until HH:MM] [--codes a,b]'); process.exit(1); }
    fs.mkdirSync(OUT, { recursive: true });
    const nameToCode = new Map(fs.readFileSync(path.join(TD, 'Raw_tide_data', `${YEAR}_hghlw`, '_coords.csv'), 'utf8').trim().split('\n').map(l => l.split(',')).map(c => [norm(c[1]), c[0]]));
    // 기준항마다 그 기준항을 쓰는 임의항 하나(물은 좌표 그대로) — id 가 작은 것부터
    const VD = path.join(TD, `points_${META}`, 'tidebed_verify');
    const refs = new Map();
    // .json 만 — 서버 기동 때 build-gzip.js 가 옆에 .gz·.br 를 만들어 둔다(2026-12-05 실제로 그것을 JSON 으로 읽다 멈췄다)
    for (const f of fs.readdirSync(VD).filter(x => x.endsWith('.json')).sort((a, b) => parseInt(a) - parseInt(b))) {
        const v = JSON.parse(fs.readFileSync(path.join(VD, f), 'utf8'));
        if (v.status !== 'ok' || !v.ref || v.refChanged) continue;
        const code = nameToCode.get(norm(v.ref));
        if (!code || refs.has(code)) continue;
        refs.set(code, { code, name: v.ref, from: { id: v.id, lat: v.qLat || v.lat, lon: v.qLon || v.lon } });
    }
    // [앵커만 쓰는 기준항 — 2026-12-07 사용자 「진행」] 위 목록은 임의항이 쓰는 기준항뿐이라 앵커만 쓰는 어청도·향화도항·영광이 빠졌다
    //   (운영에서 앵커 8곳이 재료는 있는데 곡선이 없어 밤마다 TideBED 로 되돌아갔다 — status.refCurve.missingRef). 그 기준항을 쓰는 앵커 좌표로 묻는다.
    //   없으면: 그 앵커들은 새벽마다 TideBED 를 부른다. 파일이 없거나 깨졌으면 종전대로(임의항 기준항만).
    try {
        const ex = JSON.parse(fs.readFileSync(path.join(TD, 'ref_curves_extra.json'), 'utf8'));
        for (const r of (ex.refs || [])) if (r && r.code && r.name && r.from && !refs.has(r.code)) refs.set(r.code, { code: r.code, name: r.name, from: r.from });
    } catch (e) { /* 없음 — 종전대로 */ }
    const index = {}; for (const r of refs.values()) index[r.name] = r.code;
    fs.writeFileSync(path.join(OUT, '_index.json'), JSON.stringify(index, null, 1));
    REFS_TOTAL = refs.size;
    for (const r of refs.values()) { const f = path.join(OUT, r.code + '.refgz'); if (fs.existsSync(f)) { try { PROG[r.code] = Object.keys(JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString()).days).length; } catch (e) { /* 깨진 파일 — 다시 받는다 */ } } }
    let list = [...refs.values()];
    if (opt('--codes')) { const want = new Set(opt('--codes').split(',')); list = list.filter(r => want.has(r.code)); }
    const total = list.length * DAYS_SPAN;
    console.log(`기준항 곡선 받기 ${YEAR}: ${list.length}곳 × ${DAYS_SPAN}일 · 키 ${keys.length}개 × ${BUDGET}번 · ${UNTIL} KST 까지`);
    let have = 0;
    for (const r of list) {
        if (stop) break;
        const n = await doRef(r);
        have += n;
        if (n < DAYS_SPAN) console.log(`  ${r.code} ${r.name}: ${n}/${DAYS_SPAN}일${EDGE_MISSING.has(r.code) && n >= REQUIRED ? ` — 다 받음(${EDGE_YMD} 은 API 에 아직 없음)` : ''}`);
    }
    // 끝난 곳 수를 다시 센다(멈춘 뒤 남은 곳은 위 반복에서 빠졌으므로 파일로)
    let done = 0, days = 0; const prog = {};
    for (const r of [...refs.values()]) { const f = path.join(OUT, r.code + '.refgz'); if (!fs.existsSync(f)) continue; const dd = JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString()).days, d = Object.keys(dd).length; prog[r.code] = d; if (list.includes(r)) { days += d; if (isComplete(dd)) done++; } }
    // 진행표 — 서버 「조석」 탭 게이지가 gz 122개를 풀지 않고 읽는다(설계 §9-7)
    Object.assign(PROG, prog); REFS_TOTAL = refs.size; writeProgress();
    console.log(`끝: 호출 ${calls}번 · 다 받은 기준항 ${done}/${list.length}${EDGE_MISSING.size ? `(${EDGE_YMD} 은 API 에 아직 없어 ${EDGE_MISSING.size}곳 빼고 셈)` : ''} · 날 ${days}/${total} · 멈춘 까닭: ${stop || '남은 것 없음'} · 키별 남은 횟수 ${keys.map(k => k.left)}`);
    toolResult(stop, calls);
}
main();
