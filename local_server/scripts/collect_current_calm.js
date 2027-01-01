#!/usr/bin/env node
/**
 * 파일명: local_server/scripts/collect_current_calm.js
 * 역할: 국립해양조사원 「조류예보(시계열)」을 지점·날마다 5분 간격으로 받아, 물살이 0.1 m/s 보다 느린 구간만 남긴다.
 *       (초보자용: 정조가 「몇 시부터 몇 시까지」인지 어림하지 않고 해양조사원 값으로 1년 치 적어 두는 도구)
 *
 * [왜] 사용자 2027-01-02 00:00 「방금 올린 api도 1년치를 수집하는 방식이라면 통합관리자센터 조석탭에 추가반영해야할것같아」.
 *      지점별 조류예보(collect_current_points.js)에는 정조 시각과 최강뿐이라 시작·끝을 어림했다. 정조 1,825번을 견줘 보니 차이는 보통 4분이지만,
 *      29%는 물 방향이 바뀔 때도 0.1 m/s 아래로 느려지지 않아 있지도 않은 구간을 보여 줬다.
 * [API 의 버릇 — 2027-01-02 확인] 한 번에 한 지점의 하루치만 온다(5분 간격 288줄 = 1번). 접속이 자주 끊긴다 → 다시 묻는다. 아직 없는 날은 resultCode 03.
 *   186곳 × 365일 = 67,890번 → 키 하나로 하루 9,000번씩 8일쯤. 그해가 이미 시작됐으면 처음 돌린 날부터만 받는다(지난 날은 쓸 데가 없다).
 * [쓰는 법] TIDEBED_KEYS="키1,키2" NODE_USE_ENV_PROXY=1 node local_server/scripts/collect_current_calm.js 2027 [--budget 9000]   (끊겨도 이어받는다)
 * [읽는 것] currents_<연도>/_index.json (TIDE_DATA_ROOT 먼저, 없으면 저장소)
 *   저장소의 calm_<연도>/ — 이미 받아 둔 날은 건너뛴다(2027년 것은 작업 세션이 받아 저장소에 넣는다 — 사용자 2027-01-02 「이 세션에서 받도록해」)
 * [쓰는 것] <TIDE_DATA_ROOT 또는 client/tide_data>/calm_<연도>/
 *   <코드>.json { code, days: { 'MMDD': [[시작, 끝](분)…] } }   빈 배열 = 하루 내내 0.1 m/s 이상 · null = 자료 없음(어림을 쓴다)
 *   _progress.json { from:'MMDD', of, done }
 * [연계] ← services/tide_year_job.js 「⑦ 정조 시작·끝」 단계 · 손으로 / → services/current_points.js(intervals · 읽어서 쓰기)
 * [로드 순서] 단독 실행 스크립트.
 */
'use strict';
const fs = require('fs'), path = require('path');
const { intervals } = require('../services/current_points');

const API = 'https://apis.data.go.kr/1192136/crntFcstTime/GetCrntFcstTimeApiService';
const args = process.argv.slice(2), YEAR = +args[0], BUDGET = +(args[args.indexOf('--budget') + 1] || 9000);
const REPO = path.join(__dirname, '..', '..', 'client', 'tide_data'), TD = process.env.TIDE_DATA_ROOT || REPO, OUT = path.join(TD, 'calm_' + YEAR);
const WORKERS = 4, TRIES = 12, BREAKER = 12, FLUSH = 200;
const keys = (process.env.TIDEBED_KEYS || '').split(',').map(s => s.trim()).filter(Boolean).map(k => ({ k, left: BUDGET }));
let calls = 0, stop = null, failStreak = 0, refused = 0;
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const write = (f, o) => { fs.writeFileSync(f + '.tmp', JSON.stringify(o)); fs.renameSync(f + '.tmp', f); };

/** 한 지점의 하루치 → 느린 구간. 예: day('02JJ-1','0102') → [[93,140],…] @returns {Promise<Array|'none'|null>} 'none' = 자료 없음 · null = 못 받음 */
async function day(code, md) {
    for (let t = 0; t < TRIES && !stop; t++) {
        const c = keys.find(x => x.left > 0);
        if (!c) { stop = refused === keys.length ? 'breaker' : 'quota'; return null; }
        c.left--; calls++;
        try {
            const r = await fetch(`${API}?serviceKey=${encodeURIComponent(c.k)}&type=json&obsCode=${code}&reqDate=${YEAR}${md}&min=5&pageNo=1&numOfRows=300`, { signal: AbortSignal.timeout(15000) });
            const text = await r.text();
            if (/LIMITED_NUMBER/.test(text)) { c.left = 0; continue; }
            if (/SERVICE_KEY|ACCESS_DENIED|DEADLINE/.test(text) || r.status === 401 || r.status === 403) { c.left = 0; refused++; console.log(`키 …${c.k.slice(-4, -2)} 는 이 서비스를 쓸 수 없다(HTTP ${r.status})`); continue; }
            const j = JSON.parse(text), rc = String((j.header || {}).resultCode), it = rc === '00' && ((j.body || {}).items || {}).item;
            if (rc === '03') return 'none';
            if (Array.isArray(it) && it.length === 288) return intervals(it.map(x => +x.crsp));
        } catch (e) { if (e.name === 'TypeError') { c.left++; calls--; } /* 연결조차 안 된 것은 포털이 세지 않는다 · 시간 초과는 센 것으로 친다 → 다시 */ }
        await new Promise(res => setTimeout(res, 300 * (t + 1)));
    }
    return null;
}

(async () => {
    const list = readJson(path.join(TD, 'currents_' + YEAR, '_index.json'), null) || readJson(path.join(REPO, 'currents_' + YEAR, '_index.json'), null);
    if (!(YEAR >= 2026) || !keys.length || !list) { console.error('쓰는 법: TIDEBED_KEYS=키 node collect_current_calm.js <연도> — 먼저 collect_current_points.js 로 그해 지점을 받는다'); process.exit(2); }
    fs.mkdirSync(OUT, { recursive: true });
    const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10), pf = path.join(OUT, '_progress.json');
    const from = readJson(pf, {}).from || readJson(path.join(REPO, 'calm_' + YEAR, '_progress.json'), {}).from || (today.startsWith(YEAR + '-') ? today.slice(5).replace('-', '') : '0101');
    const mds = []; for (let t = Date.UTC(YEAR, 0, 1); new Date(t).getUTCFullYear() === YEAR; t += 86400000) { const md = new Date(t).toISOString().slice(5, 10).replace('-', ''); if (md >= from) mds.push(md); }
    // 저장소에 이미 있는 날은 다시 받지 않는다(없으면: 2027년 것을 저장소에 넣어 두어도 서버가 볼륨에 67,890번을 처음부터 다시 부른다)
    const all = list.map(s => { const own = readJson(path.join(OUT, s.code + '.json'), {}), had = TD === REPO ? {} : readJson(path.join(REPO, 'calm_' + YEAR, s.code + '.json'), {}); return { code: s.code, days: Object.assign({}, had.days, own.days) }; }), dirty = new Set(all);
    const flush = () => {
        for (const s of dirty) write(path.join(OUT, s.code + '.json'), s);
        dirty.clear();
        write(pf, { from, of: all.length * mds.length, done: all.reduce((n, s) => n + mds.filter(md => md in s.days).length, 0) });
    };
    const left = []; for (const md of mds) for (const s of all) if (!(md in s.days)) left.push([s, md]);   // 가까운 날부터
    process.on('SIGTERM', () => { stop = 'killed'; });   // 받은 것을 적고 끝낸다
    flush();
    let got = 0, none = 0;
    await Promise.all(Array.from({ length: WORKERS }, async () => {
        while (left.length && !stop) {
            const [s, md] = left.shift(), r = await day(s.code, md);
            if (r === null) { if (++failStreak >= BREAKER) stop = stop || 'breaker'; continue; }
            failStreak = 0;
            if (r === 'none') { if (!got && ++none >= 3) { stop = 'notyet'; return; } if (!got) continue; }   // 처음부터 없으면 그해 것이 아직 안 나온 것
            s.days[md] = r === 'none' ? null : r; dirty.add(s);
            if (++got % FLUSH === 0) { flush(); console.log(`${md} 까지 — ${got}개 받음`); }
        }
    }));
    flush();
    const p = readJson(pf, {});
    console.log('TIDE_TOOL_RESULT ' + JSON.stringify({ stop: stop || (p.done >= p.of ? 'done' : 'breaker'), calls }));
})();
