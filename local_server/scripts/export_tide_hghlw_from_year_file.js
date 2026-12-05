#!/usr/bin/env node
/**
 * 파일명: local_server/scripts/export_tide_hghlw_from_year_file.js
 * 역할: 앱이 쓰는 연간 표준항 파일(client/tide_data/tide_data_<연도>.js)의 **정한 날짜 구간**을
 *       조석예보 원자료 꼴(Raw_tide_data/<연도>_hghlw/<API코드>.csv)로 옮겨 적는다.
 *       (초보자용: 이미 앱에 들어 있는 표준항 고조·저조를, 지점 파일을 만드는 도구가 읽는 모양으로 바꿔 놓는 것. API 호출 0번.)
 *
 * [왜 — 2026-12-05 사용자 「2026년 12월 6일부터의 것도 수집하여서 진행할 수 있도록 하자」]
 *   바다타임 지점 30일 물때(오늘부터 30일)는 해를 넘긴다 → 2026-12 지점 파일이 있어야 한다.
 *   tide_data_2026.js 의 11-29~12-31 은 refresh_tide_year_range.js 로 조석예보 API 값과 맞춰 놓았다(커밋 d6af7690) —
 *   그래서 API 를 다시 부르지 않고 그 값을 원자료로 쓴다.
 *
 * [쓰는 법]
 *   node local_server/scripts/export_tide_hghlw_from_year_file.js 2026 20261204 20261231
 *   → Raw_tide_data/2026_hghlw/<코드>.csv (구간만) · _coords.csv(다음 해 것 복사 — 기준항 이름 → 코드) ·
 *     _edge.csv(다음 해 01-01 — 다음 해 원자료에서. 음수 조시차 지점의 12-31 을 채운다)
 *   다음 단계: node local_server/scripts/build_tide_points_year.js 2026 --meta-year 2027 --from 20261205 --write
 *   앱 파일에 아예 없는 표준항(2026 파일엔 교동대교 DT_0064 · 임원항 SO_1281 이 없다)은 TIDE_HGHLW_KEYS="키1,…" 를 주면
 *   그 구간만 조석예보 API 로 받아 같은 꼴로 쓴다(지점·날 하나에 1번 — 두 곳 × 28일 = 56번). 키가 없으면 빠진 곳을 찍기만 한다.
 *
 * [규칙]
 *   - 파일의 앱 이름표 코드를 API 코드로 되돌린다(DT_0040→DT_0903 · SO_0565→DT_0066 — build_tide_year_file.js ALIAS 의 반대).
 *   - 칸 = 조석예보 원자료와 같다: 관측소코드,관측소명,날짜시간(YYYY-MM-DD HH:MM),조위(cm),고저구분(고조|저조).
 *
 * [연계]
 *   - 읽는 것: client/tide_data/tide_data_<연도>.js · Raw_tide_data/<연도+1>_hghlw/(_coords.csv·<코드>.csv)
 *   - 쓰는 것: client/tide_data/Raw_tide_data/<연도>_hghlw/
 *   - 다음 도구: build_tide_points_year.js(--meta-year·--from)
 * [로드 순서] 단독 실행 스크립트.
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

const [YEAR, FROM, TO] = process.argv.slice(2);
const TD = path.join(__dirname, '..', '..', 'client', 'tide_data');
const OUT = path.join(TD, 'Raw_tide_data', `${YEAR}_hghlw`);
const NEXT = path.join(TD, 'Raw_tide_data', `${+YEAR + 1}_hghlw`);
const BACK = { DT_0040: 'DT_0903', SO_0565: 'DT_0066' };   // 앱 이름표 → API 코드
const HEAD = '﻿"관측소코드","관측소명","날짜시간","조위(cm)","고저구분"';

/**
 * 연간 파일을 읽어 줄 배열로 돌려준다. 예: loadYear('2026') → [{date:20261204, stationName:'인천', stationCode:'DT_0001', highTide1Time:59, …}]
 * @param {string} y 연도
 * @returns {Array<object>} 날짜·지점별 줄
 */
function loadYear(y) {
    const ctx = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(TD, `tide_data_${y}.js`), 'utf8'), ctx);
    return ctx.window.TIDE_DATA_STORAGE[y];
}

/** HHMM 정수(59 → '00:59')와 YYYYMMDD 정수로 원자료 시각 글자를 만든다. 예: dt(20261204, 59) → '2026-12-04 00:59' */
const dt = (date, hhmm) => { const d = String(date), t = String(hhmm).padStart(4, '0'); return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)} ${t.slice(0, 2)}:${t.slice(2, 4)}`; };
const q = s => `"${s}"`;

/** 조석예보 API 하루치 → 원자료 줄 글자들 | null. refresh_tide_year_range.js api() 와 같은 요청. 예: apiDay('DT_0064','20261204', key) */
async function apiDay(code, ymd, key) {
    const url = `https://apis.data.go.kr/1192136/tideFcstHghLw/GetTideFcstHghLwApiService?serviceKey=${encodeURIComponent(key)}&obsCode=${code}&reqDate=${ymd}&type=json&numOfRows=300`;
    for (let t = 0; t < 6; t++) {
        try {
            const j = JSON.parse(await (await fetch(url, { signal: AbortSignal.timeout(40000) })).text());
            const b = j.body || (j.response || {}).body, h = j.header || (j.response || {}).header || {};
            if (String(h.resultCode) !== '00') { console.warn(`[export] ${code} ${ymd} API ${h.resultCode} ${h.resultMsg}`); return null; }
            let it = b.items.item; it = Array.isArray(it) ? it : [it];
            const iso = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
            return it.filter(x => String(x.predcDt).startsWith(iso)).map(x => ({ s: String(x.predcDt).slice(0, 16),
                line: [q(code), q(x.obsvtrNm || code), q(String(x.predcDt).slice(0, 16)), q(Math.round(+x.predcTdlvVl)), q((x.extrSe == 1 || x.extrSe == 3) ? '고조' : '저조')].join(',') }));
        } catch (e) { console.warn(`[export] ${code} ${ymd} 다시 부름(${t + 1}/6):`, e && e.message); await new Promise(r => setTimeout(r, 2000)); }
    }
    return null;
}

async function main() {
    if (!/^\d{4}$/.test(YEAR || '') || !/^\d{8}$/.test(FROM || '') || !/^\d{8}$/.test(TO || '')) {
        console.error('사용: node export_tide_hghlw_from_year_file.js <연도> <시작 YYYYMMDD> <끝 YYYYMMDD>'); process.exit(1);
    }
    const rows = loadYear(YEAR).filter(r => r.date >= +FROM && r.date <= +TO);
    const by = new Map();   // API 코드 → 줄 글자들
    for (const r of rows) {
        const code = BACK[r.stationCode] || r.stationCode;
        if (!by.has(code)) by.set(code, []);
        const ev = [];
        for (const [kind, hl] of [['highTide', '고조'], ['lowTide', '저조']]) for (let i = 1; i <= 4; i++) {
            const t = r[`${kind}${i}Time`], lv = r[`${kind}${i}Level`];
            if (t != null && lv != null) ev.push({ s: dt(r.date, t), line: [q(code), q(r.stationName), q(dt(r.date, t)), q(lv), q(hl)].join(',') });
        }
        by.get(code).push(...ev);
    }
    // 앱 파일에 없는 표준항 — 다음 해 원자료엔 있는데 이 구간 줄이 없는 곳
    const missing = fs.existsSync(NEXT) ? fs.readdirSync(NEXT).filter(x => /^[A-Z]{2}_\d+\.csv$/.test(x)).map(x => x.slice(0, -4)).filter(c => !by.has(c)) : [];
    const keys = (process.env.TIDE_HGHLW_KEYS || '').split(',').map(s => s.trim()).filter(Boolean);
    if (missing.length && !keys.length) console.warn(`[export] 앱 파일에 없는 표준항 ${missing.length}곳(${missing.join('·')}) — TIDE_HGHLW_KEYS 를 주면 API 로 채운다`);
    let calls = 0;
    if (missing.length && keys.length) for (const code of missing) {
        const ev = [];
        for (let d = Date.UTC(+FROM.slice(0, 4), +FROM.slice(4, 6) - 1, +FROM.slice(6, 8)); d <= Date.UTC(+TO.slice(0, 4), +TO.slice(4, 6) - 1, +TO.slice(6, 8)); d += 86400000) {
            const day = await apiDay(code, new Date(d).toISOString().slice(0, 10).replace(/-/g, ''), keys[calls++ % keys.length]);
            if (day) ev.push(...day);
        }
        if (ev.length) by.set(code, ev);
        console.log(`[export] ${code}: API 로 ${ev.length}줄`);
    }
    fs.mkdirSync(OUT, { recursive: true });
    for (const [code, ev] of by) fs.writeFileSync(path.join(OUT, code + '.csv'), [HEAD, ...ev.sort((a, b) => a.s < b.s ? -1 : 1).map(e => e.line)].join('\n') + '\n');
    // 기준항 이름 → 코드(다음 해 것과 같다 — 표준항 목록은 해마다 같다)
    if (fs.existsSync(path.join(NEXT, '_coords.csv'))) fs.copyFileSync(path.join(NEXT, '_coords.csv'), path.join(OUT, '_coords.csv'));
    // 다음 해 01-01 — 조시차가 음수인 지점의 12-31 늦은 물때가 다음 해 01-01 기준항 물때에서 온다
    const nextDay = `${+YEAR + 1}-01-01`, edge = [HEAD];
    if (fs.existsSync(NEXT)) for (const f of fs.readdirSync(NEXT).filter(x => /^[A-Z]{2}_\d+\.csv$/.test(x)))
        for (const l of fs.readFileSync(path.join(NEXT, f), 'utf8').split(/\r?\n/)) if (l.includes(`"${nextDay} `)) edge.push(l);
    fs.writeFileSync(path.join(OUT, '_edge.csv'), edge.join('\n') + '\n');
    console.log(`${YEAR} ${FROM}~${TO}: 표준항 ${by.size}곳(API 호출 ${calls}번) · 줄 ${[...by.values()].reduce((s, e) => s + e.length, 0)} · 다음 해 01-01 ${edge.length - 1}줄 → ${path.relative(process.cwd(), OUT)}`);
}
main().catch(e => { console.error(e); process.exit(1); });
