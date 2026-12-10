#!/usr/bin/env node
/**
 * 파일명: local_server/scripts/build_synth_ref_curve.js
 * 역할: TideBED 가 그 해 곡선을 주지 않는 기준항의 10분 곡선을 **끼워서 만든다** — 그 기준항의 조석예보 고·저조(시각·높이)를 뼈대로,
 *       이웃 기준항(donor) 진짜 곡선의 모양을 고·저조 사이마다 늘이고 줄여 끼운다.
 *       (초보자용: 향화도항은 2027년 TideBED 자료가 없어 앵커 6곳이 1월 1일부터 곡선을 못 받는다. 고·저조 예보는 있으니
 *        그 사이를 이웃 낙월도의 물결 모양으로 채운 「대용 곡선」을 만든다. 진짜 자료가 나오면 진짜가 이긴다.)
 *
 * [왜 — 2026-12-08 사용자 「진행」 세 번(측정 → 측정 → 만들기)]
 *   측정 1(12-07~12-30, 진짜 곡선과 견줌): 낙월도 모양 끼우기 RMS 8.6cm·최대 32cm (고·저조만 코사인으로 잇기 12.8/49.6cm).
 *   측정 2(운영 지도 보간, 12-08~12-10): 6곳을 비워 두면 영향권 점 42% 값 없음·남는 점 RMS 41.7cm — 끼운 곡선은 RMS 5.3cm(근사).
 *   잔차 2cm 학습 기준에는 못 미치지만 비워 두는 것보다 훨씬 낫다(사용자 승인: 「진행」).
 *
 * [쓰는 법]
 *   node local_server/scripts/build_synth_ref_curve.js 2027 DT_0066 --donor SO_1251
 *   → client/tide_data/ref_curves_2027/DT_0066.synth.refgz  (진짜 파일 <코드>.refgz 와 이름이 달라 수집기가 덮어쓰지도, 건너뛰지도 않는다)
 *     그 해 _index.json 에 기준항 이름이 없으면 넣는다(서버가 이름으로 찾는다).
 *   외부 호출 없음 — 저장소 파일만 읽는다.
 *
 * [읽는 것] Raw_tide_data/<연도-1·연도·연도+1>_hghlw/<코드>.csv(고·저조) · ref_curves_<연도-1·연도·연도+1>/<donor>.refgz(이웃 곡선)
 * [만드는 날] 고·저조 두 개 사이에 드는 10분 칸만 채운다 — 144칸이 다 찬 날만 싣는다(다음 해 고·저조가 아직 없으면 12-31 끝 몇 시간이 비어 그날은 빠진다.
 *   서버는 자정 넘김 몇 분에 다음 날 첫 값을 쓰므로 12-30 도 앵커 곡선을 못 만든다 — 2027 은 12-29 까지. 다음 해 고·저조 + 이웃의 다음 해 곡선 파일을 받은 뒤 다시 돌리면 채워진다).
 * [연계]
 *   - services/tide_ref_curves.js dayArray: 진짜 <코드>.refgz 의 그날이 없을 때만 이 파일을 쓴다 · 쓰는 동안 그 기준항 앵커의 재료는 만료돼도 그대로 쓴다.
 *   - 검사: scripts/test_synth_ref_curve.js (2026-12 진짜 곡선과 견줘 RMS·최대 오차 상한)
 * [로드 순서] 단독 실행 스크립트 · 시험이 require 한다(main 은 직접 실행할 때만).
 */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');

const TD_DEFAULT = path.join(__dirname, '..', '..', 'client', 'tide_data');
const STEP = 10;
/** 'YYYY-MM-DD HH:MM'(KST) → 절대 분. 예: absMin('2027-01-01 02:24') → 28,925,544 */
const absMin = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16)) / 60000;
/** 'YYYYMMDD' → 그날 00:00 절대 분 */
const dayMin = ymd => Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)) / 60000;
const ymdOf = m => new Date(m * 60000).toISOString().slice(0, 10).replace(/-/g, '');

/**
 * 조석예보 고·저조 표(여러 해 이어 붙임, 시각순).
 * 예: loadHL(td, [2026, 2027], 'DT_0066') → [{ t: 28925544, h: 126, k: '저조' }, …]
 * [연계] ← main · 시험
 */
function loadHL(td, years, code) {
    const out = [];
    for (const y of years) {
        let text;
        try { text = fs.readFileSync(path.join(td, 'Raw_tide_data', `${y}_hghlw`, `${code}.csv`), 'utf8'); } catch (e) { continue; }
        for (const line of text.replace(/^\uFEFF/, '').trim().split('\n').slice(1)) {
            const c = line.split(',').map(s => s.replace(/"/g, '').trim());
            if (c.length < 5 || !/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(c[2])) continue;
            out.push({ t: absMin(c[2]), h: parseFloat(c[3]), k: c[4] });
        }
    }
    out.sort((a, b) => a.t - b.t);
    return out.filter((x, i) => i === 0 || x.t !== out[i - 1].t);
}

/**
 * 기준항 10분 곡선(여러 해 파일 이어 붙임) → Map(절대 분 → cm).
 * 예: loadCurve(td, [2026, 2027], 'SO_1251').get(absMin('2027-01-01 00:00')) → 312.4
 * [연계] ← main · 시험
 */
function loadCurve(td, years, code, suffix = '') {
    const m = new Map();
    for (const y of years) {
        let rec;
        try { rec = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(td, `ref_curves_${y}`, `${code}${suffix}.refgz`))).toString()); } catch (e) { continue; }
        for (const [ymd, arr] of Object.entries(rec.days || {})) {
            if (!Array.isArray(arr) || arr.length !== 144) continue;
            const t0 = dayMin(ymd);
            arr.forEach((v, i) => { if (v != null) m.set(t0 + i * STEP, v / 10); });
        }
    }
    return m;
}

/** 곡선의 고·저조(포물선으로 10분 사이 꼭짓점을 다듬는다). 예: extremes(curve) → [{ t, h, k:'고조' }, …] */
function extremes(curve) {
    const ts = [...curve.keys()].sort((a, b) => a - b), out = [];
    for (let i = 1; i < ts.length - 1; i++) {
        if (ts[i + 1] - ts[i - 1] !== 2 * STEP) continue;
        const a = curve.get(ts[i - 1]), b = curve.get(ts[i]), d = curve.get(ts[i + 1]);
        if ((b > a && b >= d) || (b < a && b <= d)) {
            const den = a - 2 * b + d, off = den ? 0.5 * (a - d) / den : 0;
            out.push({ t: ts[i] + STEP * off, h: b - 0.25 * (a - d) * off, k: b > a ? '고조' : '저조' });
        }
    }
    return out;
}

/** 곡선의 임의 시각 값(10분 사이 직선) — 없으면 null */
function valueAt(curve, t) {
    const t0 = Math.floor(t / STEP) * STEP, a = curve.get(t0);
    if (a == null) return null;
    if (t === t0) return a;
    const b = curve.get(t0 + STEP);
    return b == null ? null : a + (b - a) * (t - t0) / STEP;
}

/**
 * 고·저조 뼈대 + 이웃 곡선 모양 → 하루 144칸(0.1cm 정수) 날들.
 *   고·저조 짝(t0→t1)마다 이웃 곡선에서 같은 종류 고·저조 짝(시간차 lag 를 둔 가장 가까운 것)을 골라,
 *   그 사이 모양을 0~1 로 맞춘 값 s 를 뼈대 높이 h0→h1 에 얹는다: 값 = h0 + (h1 − h0) × s.
 * 예: warpDays(hl, donor, '20261231', '20271231') → { days: { '20270101': [1210, …] }, lagMin: -7, skippedPairs: 0 }
 * @param {Array} hl loadHL 결과 @param {Map} donor loadCurve 결과 @param {string} fromYmd @param {string} toYmd (둘 다 포함)
 * [연계] ← main · 시험(2026-12 진짜 곡선과 견줌)
 */
function warpDays(hl, donor, fromYmd, toYmd) {
    const de = extremes(donor);
    // 시간차: 고·저조마다 4시간 안 같은 종류 이웃 극값과의 차 → 가운데 값
    const lags = [];
    for (const x of hl) {
        let best = null;
        for (const e of de) if (e.k === x.k && Math.abs(e.t - x.t) < 240 && (best == null || Math.abs(e.t - x.t) < Math.abs(best))) best = e.t - x.t;
        if (best != null) lags.push(best);
    }
    if (!lags.length) return { days: {}, lagMin: null, skippedPairs: 0 };
    lags.sort((a, b) => a - b);
    const L = lags[Math.floor(lags.length / 2)];
    const near = (t, k) => { let best = null; for (const e of de) if (e.k === k && (best == null || Math.abs(e.t - t - L) < Math.abs(best.t - t - L))) best = e; return best; };
    const lo = dayMin(fromYmd), hi = dayMin(toYmd) + 1440, val = new Map();
    let skipped = 0;
    for (let i = 0; i + 1 < hl.length; i++) {
        const p = hl[i], q = hl[i + 1];
        if (q.t <= lo || p.t >= hi) continue;
        // 같은 종류가 잇달면(고·저조 하나 빠짐) 모양을 맞출 수 없다 — 그 사이는 비워 둔다(그날은 빠진다)
        const a = near(p.t, p.k), b = near(q.t, q.k);
        if (p.k === q.k || !a || !b || b.t <= a.t || a.h === b.h) { skipped++; continue; }
        for (let t = Math.ceil(p.t / STEP) * STEP; t < q.t; t += STEP) {
            if (t < lo || t >= hi) continue;
            const u = (t - p.t) / (q.t - p.t), d = valueAt(donor, a.t + (b.t - a.t) * u);
            if (d == null) continue;
            val.set(t, p.h + (q.h - p.h) * (d - a.h) / (b.h - a.h));
        }
    }
    const days = {};
    for (let t0 = lo; t0 < hi; t0 += 1440) {
        const arr = [];
        for (let i = 0; i < 144; i++) { const v = val.get(t0 + i * STEP); if (v == null) break; arr.push(Math.round(v * 10)); }
        if (arr.length === 144) days[ymdOf(t0)] = arr;
    }
    return { days, lagMin: L, skippedPairs: skipped };
}

/** 그 코드의 기준항 이름 — 어느 해 _index.json 이든 코드가 같은 이름(없으면 null). */
function nameOf(td, code) {
    for (const d of fs.readdirSync(td).filter(x => /^ref_curves_\d{4}$/.test(x)).sort().reverse()) {
        try { const j = JSON.parse(fs.readFileSync(path.join(td, d, '_index.json'), 'utf8')); for (const [n, c] of Object.entries(j)) if (c === code) return n; } catch (e) { /* 없음 */ }
    }
    return null;
}

function main() {
    const args = process.argv.slice(2), year = +args[0], code = args[1];
    const opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
    const donorCode = opt('--donor'), td = process.env.TIDE_DATA_ROOT || TD_DEFAULT;
    if (!year || !code || !donorCode) { console.error('사용: node build_synth_ref_curve.js <연도> <기준항코드> --donor <이웃코드>'); process.exit(1); }
    const years = [year - 1, year, year + 1];
    const hl = loadHL(td, years, code), donor = loadCurve(td, years, donorCode);
    const r = warpDays(hl, donor, `${year - 1}1231`, `${year + 1}0101`);
    const name = nameOf(td, code);
    if (!name) { console.error(`${code} 의 기준항 이름을 어느 _index.json 에서도 못 찾았다 — 멈춘다`); process.exit(1); }
    const n = Object.keys(r.days).length;
    if (!n) { console.error('만든 날이 0 — 멈춘다(고·저조나 이웃 곡선 파일 확인)'); process.exit(1); }
    const out = path.join(td, `ref_curves_${year}`);
    fs.mkdirSync(out, { recursive: true });
    const rec = { code, name, year, step: STEP, synthetic: { method: 'hl_warp', donor: donorCode, donorName: nameOf(td, donorCode), lagMin: r.lagMin, hlYears: years.filter(y => fs.existsSync(path.join(td, 'Raw_tide_data', `${y}_hghlw`, `${code}.csv`))), builtAt: new Date().toISOString(),
        note: '조석예보 고·저조 + 이웃 곡선 모양으로 끼운 대용 곡선 — 2026-12 측정 RMS 8.6cm·최대 32cm. 진짜 <코드>.refgz 의 날이 있으면 서버가 그것을 먼저 쓴다.' }, days: r.days };
    fs.writeFileSync(path.join(out, `${code}.synth.refgz`), zlib.gzipSync(JSON.stringify(rec)));
    const ip = path.join(out, '_index.json');
    let idx = {}; try { idx = JSON.parse(fs.readFileSync(ip, 'utf8')); } catch (e) { /* 새로 */ }
    if (!Object.values(idx).includes(code)) { idx[name] = code; fs.writeFileSync(ip, JSON.stringify(idx, null, 1)); }
    const ds = Object.keys(r.days).sort();
    console.log(`${code} ${name} ← ${donorCode} 모양 · 시간차 ${r.lagMin}분 · ${n}일(${ds[0]}~${ds[ds.length - 1]}) · 건너뛴 고저조 짝 ${r.skippedPairs}`);
}

if (require.main === module) main();
module.exports = { loadHL, loadCurve, extremes, warpDays, absMin, dayMin };
