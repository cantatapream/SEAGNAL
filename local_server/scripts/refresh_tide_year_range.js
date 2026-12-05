#!/usr/bin/env node
/**
 * 파일명: local_server/scripts/refresh_tide_year_range.js
 * 역할: 앱이 지금 쓰는 연간 표준항 파일(client/tide_data/tide_data_<연도>.js)의 **정한 날짜 구간만** 조석예보(고, 저조) API 값으로 다시 쓴다.
 *       (초보자용: 올해 파일 중 남은 날짜가 틀려 있을 때, 그 날짜만 공식 API 로 바로잡는다. 다른 날짜·다른 칸은 손대지 않는다.)
 *
 * [왜 — 2026-11-29 전수조사]
 *   운영 중인 tide_data_2026.js 의 11-29~12-31 을 API 와 견주니 164곳 중 161곳이 달랐다 — 93곳은 1분·1cm 이하(예보 개정 수준)였지만
 *   원평항(SO_1278)·어란진항(SO_1279)은 최대 5시간·4m 넘게(다른 지점 값), 어청도(DT_0037) 27분·23cm, 동해 여러 곳은 수십 분 달랐다.
 *   옛 2027 파일에서도 같은 다섯 곳이 틀려 있었다(TIDE_YEAR_COLLECT_README.md 「확정 사항」).
 *
 * [쓰는 법]
 *   TIDE_HGHLW_KEYS="키1,키2,키3" NODE_USE_ENV_PROXY=1 node local_server/scripts/refresh_tide_year_range.js 2026 20261129 20261231 [--cache <json>] [--write]
 *   --cache 가 있으면 그 파일의 API 응답을 쓰고(없으면 받아서 그 파일에 저장), --write 가 없으면 바뀔 줄 수만 찍는다.
 *   캐시 꼴: { 앱코드: { 'YYYYMMDD': [{t:HHMM정수, h:cm, k:'h'|'l'}] | {err} } }
 *
 * [규칙]
 *   - API 가 그날 값을 준 지점·날짜만 바꾼다. 「자료 없음」·오류면 기존 줄을 그대로 둔다. 파일에 없던 지점-날은 새로 넣는다.
 *   - 다른 지점 줄이 섞여 온 것은 tide_hghlw_clean.js cleanForeign 으로 먼저 뺀다(같은 날 전 지점을 함께 봐야 해서 구간 전체를 모은 뒤).
 *   - 독도·향화도는 API 코드가 바뀌었다 — 파일의 앱 이름표(DT_0040·SO_0565)로 적는다(build_tide_year_file.js ALIAS 와 같음).
 *   - 줄 꼴·칸 순서는 build_tide_year_file.js toRows 와 같다(고조1·2 → 저조1·2 → 고조3·4 → 저조3·4). 파일 머리말은 그대로 둔다.
 *
 * [연계]
 *   - 읽는 것·쓰는 것: client/tide_data/tide_data_<연도>.js (client/tide.js loadTideData 와 서버 hazard_rocks_submersion 이 읽는다)
 *   - 쓰는 모듈: ./tide_hghlw_clean.js
 * [로드 순서] 단독 실행 스크립트.
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { cleanForeign } = require('./tide_hghlw_clean');

const URL = 'https://apis.data.go.kr/1192136/tideFcstHghLw/GetTideFcstHghLwApiService';
const APICODE = { DT_0040: 'DT_0903', SO_0565: 'DT_0066' };   // 앱 이름표 → API 코드
const args = process.argv.slice(2);
const [YEAR, FROM, TO] = args;
const opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const WRITE = args.includes('--write');
const FILE = path.join(__dirname, '..', '..', 'client', 'tide_data', `tide_data_${YEAR}.js`);
const keys = (process.env.TIDE_HGHLW_KEYS || '').split(',').map(s => s.trim()).filter(Boolean);
let rr = 0;

/** 조석예보 API 하루치 → [{t,h,k}] | {err}. 6번까지 다시 부른다. */
async function api(code, ymd) {
    for (let t = 0; t < 6; t++) {
        try {
            const r = await fetch(`${URL}?serviceKey=${encodeURIComponent(keys[(rr++) % keys.length])}&obsCode=${code}&reqDate=${ymd}&type=json&numOfRows=300`, { signal: AbortSignal.timeout(40000) });
            const j = JSON.parse(await r.text()), b = j.body || (j.response || {}).body, h = j.header || (j.response || {}).header || {};
            if (String(h.resultCode) === '00') {
                let it = b.items.item; it = Array.isArray(it) ? it : [it];
                const iso = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
                return it.filter(x => String(x.predcDt).startsWith(iso))
                    .map(x => ({ t: +String(x.predcDt).slice(11, 16).replace(':', ''), h: +x.predcTdlvVl, k: (x.extrSe == 1 || x.extrSe == 3) ? 'h' : 'l' }));
            }
            return { err: `${h.resultCode} ${h.resultMsg}` };
        } catch (e) { await new Promise(res => setTimeout(res, 2000)); }
    }
    return { err: 'fail' };
}

async function main() {
    if (!YEAR || !FROM || !TO) { console.error('사용: node refresh_tide_year_range.js <연도> <YYYYMMDD 부터> <YYYYMMDD 까지> [--cache f] [--write]'); process.exit(1); }
    const src = fs.readFileSync(FILE, 'utf8');
    const marker = `window.TIDE_DATA_STORAGE['${YEAR}'] = `;
    const head = src.slice(0, src.indexOf(marker) + marker.length);
    const sb = { window: {} }; vm.runInNewContext(src, sb);
    const rows = sb.window.TIDE_DATA_STORAGE[YEAR];
    if (head + JSON.stringify(rows, null, 2) + ';' !== src) { console.error('파일을 같은 꼴로 다시 쓸 수 없다 — 손대지 않는다'); process.exit(1); }
    const codes = [...new Set(rows.map(r => r.stationCode))].sort();
    const days = [];
    for (let d = Date.UTC(+FROM.slice(0, 4), +FROM.slice(4, 6) - 1, +FROM.slice(6, 8)); d <= Date.UTC(+TO.slice(0, 4), +TO.slice(4, 6) - 1, +TO.slice(6, 8)); d += 86400000)
        days.push(new Date(d).toISOString().slice(0, 10).replace(/-/g, ''));

    // API 값(캐시가 있으면 그것)
    const cacheFile = opt('--cache');
    let cache = cacheFile && fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')) : {};
    const need = codes.flatMap(c => days.filter(d => !(cache[c] && cache[c][d])).map(d => [c, d]));
    if (need.length) {
        if (!keys.length) { console.error(`API 값이 ${need.length}건 비었다 — TIDE_HGHLW_KEYS 가 필요하다`); process.exit(1); }
        let i = 0, got = 0;
        // 실패({err})는 캐시에 넣지 않는다 — 넣으면 다음 실행이 다시 묻지 않아 영영 빈칸이 된다(2026-11-29 독립 검토 H1).
        //   받은 것은 200번마다 캐시에 써 둔다 — 중간에 끊겨도 헛수고가 되지 않게(L4).
        await Promise.all(Array.from({ length: 10 }, async () => {
            while (i < need.length) {
                const [c, d] = need[i++], v = await api(APICODE[c] || c, d);
                if (Array.isArray(v)) { (cache[c] = cache[c] || {})[d] = v; if (++got % 200 === 0 && cacheFile) fs.writeFileSync(cacheFile, JSON.stringify(cache)); }
            }
        }));
        if (cacheFile) fs.writeFileSync(cacheFile, JSON.stringify(cache));
        console.log(`API 호출 ${need.length}번`);
    }

    // 섞여 온 줄 빼기 — 구간 전체를 cleanForeign 꼴로
    const raw = {};
    for (const c of codes) {
        raw[c] = [];
        for (const d of days) {
            const v = cache[c] && cache[c][d];
            if (!Array.isArray(v)) continue;
            for (const e of v) raw[c].push({ dt: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)} ${String(e.t).padStart(4, '0').slice(0, 2)}:${String(e.t).padStart(4, '0').slice(2)}`, lv: e.h, hl: e.k === 'h' ? '고조' : '저조' });
        }
    }
    cleanForeign(raw, msg => console.log(msg));

    // 줄 바꾸기
    let changed = 0, same = 0, kept = 0, noRow = 0;
    const idx = new Map(rows.map((r, i) => [r.stationCode + '_' + r.date, i]));
    for (const c of codes) for (const d of days) {
        const list = raw[c].filter(x => x.dt.slice(0, 10).replace(/-/g, '') === d).sort((a, b) => a.dt.localeCompare(b.dt));
        const i = idx.get(c + '_' + Number(d));
        if (!list.length) { if (i != null) kept++; continue; }
        // 파일에 그 지점·날짜 줄이 없으면 새로 넣는다(2026 파일은 소무의도·서거차도·선재도가 1년에 5~6줄뿐이었다)
        const old = i != null ? rows[i] : { date: Number(d), stationName: (rows.find(r => r.stationCode === c) || {}).stationName, stationCode: c };
        const row = { date: old.date, stationName: old.stationName, stationCode: old.stationCode };
        const hi = list.filter(x => x.hl === '고조'), lo = list.filter(x => x.hl === '저조');
        const put = (arr, key, base) => arr.forEach((x, k) => { row[`${key}${k + base}Time`] = Number(x.dt.slice(11).replace(':', '')); row[`${key}${k + base}Level`] = x.lv; });
        put(hi.slice(0, 2), 'highTide', 1); put(lo.slice(0, 2), 'lowTide', 1); put(hi.slice(2, 4), 'highTide', 3); put(lo.slice(2, 4), 'lowTide', 3);
        if (i == null) { rows.push(row); noRow++; }
        else if (JSON.stringify(row) === JSON.stringify(old)) same++; else { rows[i] = row; changed++; }
    }
    // 새 줄을 넣었으면 파일 순서(지점 코드 → 날짜)로 다시 늘어놓는다 — 원래 그 순서였다(main 첫머리에서 같은 꼴 재현을 확인)
    if (noRow) rows.sort((a, b) => a.stationCode < b.stationCode ? -1 : a.stationCode > b.stationCode ? 1 : a.date - b.date);
    console.log(`${YEAR} 파일 ${FROM}~${TO}: 지점 ${codes.length} · 바뀐 줄 ${changed} · 그대로 ${same} · API 자료 없어 둔 줄 ${kept} · 새로 넣은 줄 ${noRow}`);
    if (WRITE) { fs.writeFileSync(FILE, head + JSON.stringify(rows, null, 2) + ';'); console.log('저장:', FILE); }
    // 서버(services/tide_year_job.js 「⑤-b 캐시」)가 읽는 마지막 한 줄 + 세션이 보고에 싣는 결과
    const missing = codes.flatMap(c => days.filter(d => !(cache[c] && Array.isArray(cache[c][d])))).length;
    console.log('TIDE_TOOL_RESULT ' + JSON.stringify({ stop: missing && need.length ? 'other' : 'done', calls: need.length, changed, same, kept, inserted: noRow, apiMissing: missing }));
}
main();
