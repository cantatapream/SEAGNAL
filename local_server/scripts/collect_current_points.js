#!/usr/bin/env node
/**
 * 파일명: local_server/scripts/collect_current_points.js
 * 역할: 국립해양조사원 「조류예보 최강창낙조 및 전류」(지점별 조류예보) 한 해 치를 지점마다 한 파일로 받아 둔다.
 *       (초보자용: 제주항·부산항입구처럼 정해진 지점의 「물 방향이 바뀌는 때」와 「가장 센 때」를 1년치 미리 받아 두는 도구)
 *
 * [왜] 사용자 2027-01-01 「조석 정보랑 같이 받게 … 1년치 받아온것도 추가」. 앱·위젯은 이 저장본만 읽는다(사용자 휴대폰은 API 를 부르지 않는다).
 * [API 의 버릇 — 2027-01-01 에 확인]
 *   - 날짜를 고르는 항목이 없다. 지점을 물으면 작년 1월 1일부터 올해 12월 31일까지 시간순으로 온다(지점당 약 5,600줄, 한 번에 300줄까지).
 *     → 전체 줄 수를 먼저 묻고 **뒤쪽부터** 받아 그해 1월 1일이 나오면 멈춘다(지점당 약 11번 → 전체 약 2,000번).
 *   - 유속이 0 인 줄이 전류(정조), 나머지가 최강 창·낙조다. 구분 칸은 없다.
 *   - 접속이 자주 끊긴다(8번 중 3번) → 다시 묻는다. 활용가이드 목록 가운데 열 곳쯤은 「잘못된 요청」(10)으로 답한다 → 없는 지점으로 적고 넘어간다.
 *   - 다음 해 치가 언제 나오는지는 모른다 → 아직 없으면 몇 번 안 부르고 stop:'notyet' 로 끝낸다(서버가 날마다 한 번 다시 묻는다).
 *
 * [쓰는 법] TIDEBED_KEYS="키1,키2" NODE_USE_ENV_PROXY=1 node local_server/scripts/collect_current_points.js 2027 [--budget 9000]
 *   이 서비스에 신청하지 않은 키는 첫 답에서 걸러진다. 끊겨도 받은 지점은 남아 이어받는다.
 * [쓰는 것] <TIDE_DATA_ROOT 또는 client/tide_data>/currents_<연도>/
 *   <코드>.json  { code, name, lat, lon, year, days: { 'MMDD': [[0시부터 몇 분, 유속 cm/s(정조는 0), 흘러가는 방향 °], …] } }
 *   _index.json  [{ code, name, lat, lon }] — **다 받은 뒤에만** 쓴다(services/current_points.js 가 이것이 있어야 그해를 쓴다)
 *   _progress.json { of, done, none:[없는 코드] } — 관리자 「조석」 탭 게이지
 * [연계] ← services/tide_year_job.js 「⑥ 지점별 조류예보」 단계 · 손으로 / → services/current_points.js
 * [로드 순서] 단독 실행 스크립트.
 */
'use strict';
const fs = require('fs'), path = require('path');

const API = 'https://apis.data.go.kr/1192136/crntFcstFldEbb/GetCrntFcstFldEbbApiService';
// 활용가이드(2025-12-12 판) 예보지점 목록
const CODES = `
    01MP-2 01SR-1 02JJ-1 03DS-1 03PT-1 05GH-5 06GH01 06GH07 06GS07 06JD01 06SA01 06SA10 06SA18 06YME1
    06YME4 06YME5 06YME6 06YME8 06YS03 06YS04 06YS09 07DS02 07GG03 07GG06 07GG11 07JB12 07JB14 07KS01
    07TA03 07TA04 07TA05 08GA01 08GY-5 08JJ03 08JJ07 09IC01 09IC07 10GD03 10MP07 11JD02 11JD09 12JB11
    12JB14 12YS08 13PT01 13WD01 14BP01 14IC03 14IC04 14JD03 15HD05 15LTC01 15LTC02 15LTC03 15LTC04 15LTC05
    15LTC06 15LTC07 15LTC08 15LTC09 15LTC10 15SE01 16DJ04 16LTC01 16LTC02 16LTC03 16LTC04 16LTC05 16LTC06 16LTC07
    16LTC08 16LTC09 16LTC10 16LTC11 16LTC12 16LTC13 16LTC14 16MTC01 16MTC16 17LTC01 17LTC02 17LTC03 17LTC04 17LTC05
    17LTC06 17LTC07 17LTC08 17LTC09 17LTC10 17LTC11 17LTC12 17LTC13 17LTC14 17MTC14 17MTC19 17MTC20 18LTC01 18LTC02
    18LTC03 18LTC04 18LTC05 18LTC06 18LTC07 18LTC08 18LTC09 18LTC10 18LTC11 18LTC12 18LTC13 18LTC14 18MTC10 19LTC01
    19LTC02 19LTC03 19LTC04 19LTC05 19LTC06 19LTC07 19LTC08 19LTC09 19LTC10 19LTC11 19LTC12 19LTC13 19LTC14 20LTC01
    20LTC02 20LTC03 20LTC04 20LTC05 20LTC06 20LTC07 20LTC08 20LTC09 20LTC11 20LTC12 20LTC13 20LTC14 20LTC15 21LTC01
    21LTC02 21LTC03 21LTC04 21LTC05 21LTC06 21LTC07 21LTC08 21LTC09 21LTC10 21LTC11 21LTC12 21LTC13 21LTC14 22EW01
    22LTC01 22LTC02 22LTC03 22LTC04 22LTC05 22LTC06 22LTC07 22LTC08 22LTC09 22LTC10 22LTC12 22LTC13 22LTC14 22LTC15
    22MTC03 23GA01 23LTC01 23LTC02 23LTC03 23LTC04 23LTC05 23LTC06 23LTC07 23LTC08 23LTC09 23YG03 24GW02 24LTC01
    24LTC02 24LTC03 24LTC04 24LTC05 24LTC06 24LTC07 24LTC08 24LTC09 24LTC10 24LTC11 24TJ02 24TJ04 24TJ05 98HG-1
`.trim().split(/\s+/);

const args = process.argv.slice(2), YEAR = +args[0];
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const TD = process.env.TIDE_DATA_ROOT || path.join(__dirname, '..', '..', 'client', 'tide_data');
const OUT = path.join(TD, `currents_${YEAR}`);
const ROWS = 300, WORKERS = 4, TRIES = 12, BREAKER = 6;
const keys = (process.env.TIDEBED_KEYS || '').split(',').map(s => s.trim()).filter(Boolean).map(k => ({ k, left: +opt('--budget', '9000') }));
let calls = 0, stop = null, failStreak = 0, refused = 0;

/**
 * 한 쪽을 받는다. 예: page('02JJ-1', 10, 300) → { total: 5641, rows: [...] }
 * @returns {Promise<{total:number, rows:Array}|'none'|null>} 'none' = 그런 지점 없음 · null = 여러 번 물어도 못 받음
 */
async function page(code, no, rows) {
    for (let t = 0; t < TRIES && !stop; t++) {
        const c = keys.find(x => x.left > 0);
        if (!c) { stop = refused === keys.length ? 'breaker' : 'quota'; return null; }
        c.left--; calls++;
        try {
            const r = await fetch(`${API}?serviceKey=${encodeURIComponent(c.k)}&type=json&numOfRows=${rows}&pageNo=${no}&obsCode=${code}`, { signal: AbortSignal.timeout(15000) });
            const text = await r.text();
            if (/LIMITED_NUMBER/.test(text)) { c.left = 0; continue; }
            if (/SERVICE_KEY|ACCESS_DENIED|DEADLINE/.test(text) || r.status === 401 || r.status === 403) { c.left = 0; refused++; console.log(`키 …${c.k.slice(-4, -2)} 는 이 서비스를 쓸 수 없다(HTTP ${r.status})`); continue; }
            const j = JSON.parse(text), rc = String((j.header || {}).resultCode);
            if (rc === '10' || rc === '03') return 'none';
            if (rc === '00' && j.body) { const it = (j.body.items || {}).item || []; return { total: +j.body.totalCount, rows: Array.isArray(it) ? it : [it] }; }
        } catch (e) { /* 끊김·시간 초과 → 다시 */ }
        await new Promise(res => setTimeout(res, 300 * (t + 1)));
    }
    return null;
}

/** 지점 하나의 그해 치를 받아 쓴다. @returns {Promise<'ok'|'none'|'notyet'|null>} */
async function station(code) {
    const head = await page(code, 1, 1);
    if (!head || head === 'none') return head;
    const all = [];
    for (let no = Math.ceil(head.total / ROWS); no >= 1; no--) {
        const p = await page(code, no, ROWS);
        if (!p || p === 'none') return null;
        if (!all.length && !(p.rows.length && p.rows[p.rows.length - 1].predcDt >= `${YEAR}-12-25`)) return 'notyet';   // 그해 끝까지 나오지 않았다
        all.unshift(...p.rows);
        if (p.rows[0].predcDt < `${YEAR}-01-01`) break;
    }
    const days = {};
    for (const r of all) {
        if (!r.predcDt.startsWith(YEAR + '-')) continue;
        const d = r.predcDt.slice(5, 7) + r.predcDt.slice(8, 10), s = +r.crsp;
        (days[d] = days[d] || []).push(s === 0 ? [+r.predcDt.slice(11, 13) * 60 + +r.predcDt.slice(14, 16), 0] : [+r.predcDt.slice(11, 13) * 60 + +r.predcDt.slice(14, 16), Math.round(s), Math.round(+r.crdir) % 360]);
    }
    for (const list of Object.values(days)) list.sort((a, b) => a[0] - b[0]);
    const f = path.join(OUT, code + '.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify({ code, name: all[0].obsvtrNm, lat: +all[0].lat, lon: +all[0].lot, year: YEAR, days }));
    fs.renameSync(f + '.tmp', f);
    return 'ok';
}

(async () => {
    if (!(YEAR >= 2026) || !keys.length) { console.error('쓰는 법: TIDEBED_KEYS=키 node collect_current_points.js <연도>'); process.exit(2); }
    fs.mkdirSync(OUT, { recursive: true });
    const has = code => fs.existsSync(path.join(OUT, code + '.json'));
    let none = []; try { none = JSON.parse(fs.readFileSync(path.join(OUT, '_progress.json'), 'utf8')).none || []; } catch (e) { /* 처음 */ }
    const left = CODES.filter(c => !has(c) && !none.includes(c));
    const progress = () => fs.writeFileSync(path.join(OUT, '_progress.json'), JSON.stringify({ of: CODES.length, done: CODES.filter(has).length, none }));
    let later = 0;
    const work = async () => {
        while (left.length && !stop) {
            const code = left.shift(), r = await station(code);
            if (r === 'notyet') { if (++later >= 3) stop = 'notyet'; continue; }
            if (r === null) { if (++failStreak >= BREAKER) stop = stop || 'breaker'; continue; }
            failStreak = 0;
            if (r === 'none') none.push(code);
            progress();
            console.log(`${code} ${r === 'ok' ? '받음' : '없는 지점'} — ${CODES.filter(has).length + none.length} / ${CODES.length}`);
        }
    };
    await Promise.all(Array.from({ length: WORKERS }, work));
    progress();
    const got = CODES.filter(has), full = got.length && got.length + none.length === CODES.length;
    if (full) fs.writeFileSync(path.join(OUT, '_index.json'), '[\n' + got.map(c => { const s = JSON.parse(fs.readFileSync(path.join(OUT, c + '.json'), 'utf8')); return JSON.stringify({ code: c, name: s.name, lat: s.lat, lon: s.lon }); }).join(',\n') + '\n]\n');
    console.log('TIDE_TOOL_RESULT ' + JSON.stringify({ stop: stop || (later ? 'notyet' : full ? 'done' : 'breaker'), calls }));
})();
