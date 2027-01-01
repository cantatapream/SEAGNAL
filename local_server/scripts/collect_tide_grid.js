#!/usr/bin/env node
/**
 * 파일명: local_server/scripts/collect_tide_grid.js
 * 역할: 「조석 격자」 바다 점마다 TideBED 를 **한 번** 불러, 그 점의 조석 재료
 *       (기준 표준항·조시차·높이 보정식 a·b·격자 식별값)를 모은다. 다 모이면 서버가 해점 클릭 때
 *       TideBED 를 부르지 않고 기준항 1년치 곡선 + 이 재료로 3일치를 바로 계산할 수 있다.
 *       (앱이 도는 중에 쓰는 코드가 아니라, 새벽마다 세션에서 돌리는 수집 도구다.)
 *
 * [사용자 확정 2027-01-01]
 *   「우리 세션에서 순차적으로 계속 호출하면서 1km 격자를 계속 채워나가는 거야 … 1km마다의 격자가 모두
 *    채워졌을 때 그 격자 데이터를 미리 서버에 반영해 놓고 호출하면 바로 계산이 반영될 수 있도록」
 *   「1km 전체 + 해안 0.5km로 진행하자」
 *
 * [쓰는 법]
 *   TIDEBED_KEYS="키1,키2,키3" NODE_USE_ENV_PROXY=1 node --no-warnings local_server/scripts/collect_tide_grid.js \
 *       [--budget 8000] [--until 06:50] [--limit N] [--dry]
 *   --budget  키 하나가 이번 실행에서 부를 수 있는 횟수(기본 8000 — 사용자 확정 2027-01-01 「하루 1만번이네 키당. 그러면 하루 8천회로 하자 키당」.
 *             키 한도는 하루 10,000번이고 운영 앱이 같은 키를 쓰므로 2,000번을 남긴다. 한도 초과 응답이 오면 그 키는 곧바로 그만 쓴다)
 *   --until   이 시각(KST)이 되면 멈춘다(기본 06:50 — TideBED 는 02:40~06:50 에만 부른다)
 *   --limit   이번 실행에서 물을 점 수 제한(시험용)
 *   --dry     부르지 않고 「남은 점 수」만 찍는다
 *   끊겨도 된다 — 받은 점은 바로 파일에 한 줄씩 붙고, 다음 실행이 받은 점을 건너뛴다.
 *
 * [한 번 부르는 방법] min=10(10분 간격)·numOfRows=300·pageNo=1 → 하루치 144줄이 한 번에 온다
 *   (collect_tidebed_verify.js --params 와 같은 요청). 묻는 날은 REQ_DATE 하루로 고정한다 —
 *   재료는 한 해 동안 거의 안 바뀐다(1,363곳·12일: 날짜 간 높이차 중앙 0.10cm · 기준항 바뀜 0).
 *
 * [연계]
 *   - 읽는 것: client/tide_data/tide_grid/_points.gridgz (build_tide_grid_points.py 가 만든 "i j t" 목록)
 *              client/tide_data/tide_grid/results/*.jsonl · *.gridgz (이미 받은 점 — 건너뛴다)
 *   - 쓰는 것: client/tide_data/tide_grid/results/<KST 날짜>.jsonl — 점마다 한 줄
 *       {i,j,s:'ok',ref,refLat,refLon,sh,a,b,r,h,msl}  또는  {i,j,s:'ng',c}  (ng = 격자 없음, c = 결과코드)
 *       ref=기준 표준항 이름 · sh=조시차(분, 지점 시각 − 기준항 시각) · a·b = 지점 높이 = a×기준항 높이 + b
 *       r=맞춤 최대 잔차(cm) · h=격자 식별값(M2 진폭_지각 ×1000 — services/tide_collector.js lookupGridHash 와 같은 식)
 *       끝날 때 그 파일을 <KST 날짜>.gridgz(gzip)로 압축한다(저장소 용량).
 *   - 같은 요청: services/tide_collector.js fetchTideBedPage · scripts/collect_tidebed_verify.js page()
 * [로드 순서] 단독 실행 스크립트(서버·index2.html 과 무관).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const URL_BASE = 'https://apis.data.go.kr/1192136/tidebed/GetTidebedApiService';
const REQ_DATE = '20270105';
const PARALLEL = 6;            // 동시에 묻는 점 수(collect_tidebed_verify.js 와 같다)
const BREAKER = 8;             // 연속 실패가 이만큼이면 멈춘다(TideBED 장애)
// 점 위치 되살리기 — build_tide_grid_points.py 와 같은 값이어야 한다
const LAT0 = 30.99, LON0 = 122.7, DLAT = 0.5 / 111.32, DLON = 0.5 / (111.32 * Math.cos(35 * Math.PI / 180));

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const BUDGET = parseInt(opt('--budget', '8000'), 10);
const UNTIL = opt('--until', '06:50');
const LIMIT = parseInt(opt('--limit', '0'), 10);
const DRY = args.includes('--dry');
const DIR = process.env.TIDE_GRID_DIR || path.join(__dirname, '..', '..', 'client', 'tide_data', 'tide_grid');
const RES = path.join(DIR, 'results');

const keys = (process.env.TIDEBED_KEYS || '').split(',').map(s => s.trim()).filter(Boolean).map(k => ({ k, left: BUDGET }));
let rr = 0, calls = 0, failStreak = 0, stop = null;

function kstMin() { const d = new Date(Date.now() + 9 * 3600000); return d.getUTCHours() * 60 + d.getUTCMinutes(); }
const startKstMin = kstMin();
/** 멈출 시각(KST)을 지났나. 밤(멈출 시각 이후)에 시작하면 다음 날 그 시각까지로 본다. */
function pastUntil() {
    const [h, m] = UNTIL.split(':').map(Number), until = h * 60 + m, now = kstMin();
    if (startKstMin > until) return now <= startKstMin && now >= until;
    return now >= until;
}
function pickKey() {
    for (let i = 0; i < keys.length; i++) { const c = keys[(rr++) % keys.length]; if (c.left > 0) { c.left--; return c; } }
    return null;
}

/** 점 좌표(소수 5자리 문자열). 예) i=0,j=0 → {lat:'30.99000', lon:'122.70000'} */
function coord(i, j) { return { lat: (LAT0 + i * DLAT).toFixed(5), lon: (LON0 + j * DLON).toFixed(5) }; }

/** 받은 점 모음 "i j" → true. results/ 의 .jsonl 과 .gridgz 를 다 읽는다. */
function loadDone() {
    const done = new Set();
    if (!fs.existsSync(RES)) return done;
    for (const f of fs.readdirSync(RES)) {
        if (!/\.(jsonl|gridgz)$/.test(f)) continue;
        let txt = fs.readFileSync(path.join(RES, f));
        if (f.endsWith('.gridgz')) txt = zlib.gunzipSync(txt);
        for (const line of txt.toString('utf8').split('\n')) {
            if (!line.trim()) continue;
            try { const o = JSON.parse(line); done.add(`${o.i} ${o.j}`); } catch (e) { /* 끊겨 반쯤 쓴 마지막 줄 — 다시 묻는다 */ }
        }
    }
    return done;
}

/**
 * TideBED 한 번(하루치 144줄) → 그 점의 재료.
 * @returns {{s:'ok',...}|{s:'ng',c}|null}  null = 실패(다시 불러도 안 됨 — 기록하지 않아 다음 실행이 다시 묻는다)
 */
async function askPoint(i, j) {
    const { lat, lon } = coord(i, j);
    for (let t = 0; t < 5; t++) {
        const c = pickKey();
        if (!c) { stop = stop || '키 한도 소진'; return null; }
        calls++;
        const u = `${URL_BASE}?serviceKey=${encodeURIComponent(c.k)}&lat=${lat}&lot=${lon}&reqDate=${REQ_DATE}&type=json&min=10&numOfRows=300&pageNo=1`;
        let text = '';
        try {
            const r = await fetch(u, { signal: AbortSignal.timeout(40000) });
            text = await r.text();
            const j2 = JSON.parse(text);
            const head = j2.header || (j2.response && j2.response.header) || {};
            const body = j2.body || (j2.response && j2.response.body) || {};
            const rc = String(head.resultCode);
            if (rc === '00') {
                const it = body.items && body.items.item;
                const items = Array.isArray(it) ? it : (it ? [it] : []);
                if (items.length < 100) return null;        // 덜 왔다 — 기록하지 않는다
                return summarize(i, j, items);
            }
            if (rc === '10' || rc === '03') return { i, j, s: 'ng', c: rc };   // 격자 없음(응답은 왔다)
            if (['22', '30', '31', '32', '20'].includes(rc)) { c.left = 0; console.log(`  ⚠ 키 ${c.k.slice(0, 6)}… 응답 ${rc} ${head.resultMsg} — 그만 씀`); continue; }
        } catch (e) { /* 접속 끊김·시간 초과·JSON 아님 → 아래에서 본문 검사 후 다시 */ }
        if (/LIMITED_NUMBER|SERVICE_KEY|ACCESS DENIED|DEADLINE/.test(text)) { c.left = 0; console.log(`  ⚠ 키 ${c.k.slice(0, 6)}… 한도/인증 — 그만 씀`); continue; }
        await new Promise(r => setTimeout(r, 1500 * (t + 1)));
    }
    return null;
}

const mins = s => parseInt(s.slice(11, 13), 10) * 60 + parseInt(s.slice(14, 16), 10);

/** 144줄 → 재료 한 줄. 보정식: 지점 높이(slctdHgt) = a × 기준항 높이(obsrvnHgt) + b (collect_tidebed_verify.js summarize 와 같은 식). */
function summarize(i, j, items) {
    const xs = items.map(x => parseFloat(x.obsrvnHgt)), ys = items.map(x => parseFloat(x.slctdHgt));
    const n = xs.length, mx = xs.reduce((p, q) => p + q, 0) / n, my = ys.reduce((p, q) => p + q, 0) / n;
    let sxy = 0, sxx = 0;
    for (let k = 0; k < n; k++) { sxy += (xs[k] - mx) * (ys[k] - my); sxx += (xs[k] - mx) ** 2; }
    const a = sxx ? sxy / sxx : 1, b = my - a * mx;
    let maxRes = 0;
    for (let k = 0; k < n; k++) maxRes = Math.max(maxRes, Math.abs(ys[k] - (a * xs[k] + b)));
    const f = items[0];
    let sh = mins(f.slctdDt) - mins(f.obsrvnDt);
    if (sh > 720) sh -= 1440; else if (sh < -720) sh += 1440;
    const h = (f.m2TconstAmp !== undefined && f.m2TconstTlag !== undefined)
        ? `${Math.round(parseFloat(f.m2TconstAmp) * 1000)}_${Math.round(parseFloat(f.m2TconstTlag) * 1000)}` : null;
    return { i, j, s: 'ok', ref: f.obsvtrNm, refLat: f.lat, refLon: f.lot, sh,
        a: +a.toFixed(5), b: +b.toFixed(2), r: +maxRes.toFixed(2), h, msl: f.msl };
}

async function main() {
    const all = zlib.gunzipSync(fs.readFileSync(path.join(DIR, '_points.gridgz'))).toString('utf8').trim().split('\n');
    const done = loadDone();
    const todo = all.map(l => l.split(' ').map(Number)).filter(([i, j]) => !done.has(`${i} ${j}`));
    console.log(`점 ${all.length} · 받음 ${done.size} · 남음 ${todo.length}`);
    if (DRY) return;
    if (!keys.length) { console.log('TIDEBED_KEYS 가 비었다'); process.exitCode = 1; return; }
    const queue = LIMIT ? todo.slice(0, LIMIT) : todo;
    fs.mkdirSync(RES, { recursive: true });
    const kst = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10).replace(/-/g, '');
    const out = path.join(RES, `${kst}.jsonl`);
    const fd = fs.openSync(out, 'a');
    let ok = 0, ng = 0, fail = 0, q = 0;
    const t0 = Date.now();
    async function worker() {
        while (!stop && q < queue.length) {
            if (pastUntil()) { stop = stop || `멈출 시각 ${UNTIL} KST`; break; }
            const [i, j] = queue[q++];
            const rec = await askPoint(i, j);
            if (!rec) { fail++; if (!stop && ++failStreak >= BREAKER) stop = `연속 ${BREAKER}회 실패(TideBED 장애 추정)`; continue; }
            failStreak = 0;
            fs.writeSync(fd, JSON.stringify(rec) + '\n');
            if (rec.s === 'ok') ok++; else ng++;
            if ((ok + ng) % 1000 === 0) console.log(`  ${ok + ng} 점 · 호출 ${calls} · ${((Date.now() - t0) / 60000).toFixed(1)}분`);
        }
    }
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    fs.closeSync(fd);
    // 오늘 파일 압축(이미 .gridgz 가 있으면 합친다 — 같은 날 두 번 돌린 경우).
    //   확장자가 .gz 가 아닌 까닭: .gitignore 의 client/**/*.gz(정적 자원 사전 압축 산출물)에 걸려 커밋이 안 된다 — ref_curves 의 .refgz 와 같은 까닭
    const gz = out.replace(/\.jsonl$/, '.gridgz');
    let txt = fs.readFileSync(out);
    if (fs.existsSync(gz)) txt = Buffer.concat([zlib.gunzipSync(fs.readFileSync(gz)), txt]);
    fs.writeFileSync(gz + '.tmp', zlib.gzipSync(txt)); fs.renameSync(gz + '.tmp', gz); fs.unlinkSync(out);
    console.log(`끝: ok ${ok} · 격자없음 ${ng} · 실패 ${fail} · 호출 ${calls} · 키별 남은 ${keys.map(c => c.left).join('/')} · 남은 점 ${todo.length - ok - ng}${stop ? ' · 멈춤: ' + stop : ''}`);
}

if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1; });
module.exports = { coord, summarize, loadDone };
