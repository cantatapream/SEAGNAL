/**
 * ============================================================================
 * 파일명: services/slow_request_log.js
 * 역할: 3초 넘게 걸린 요청을 "어느 주소·몇 초·응답 코드"로 서버 로그에 한 줄 남긴다.
 *       Fly 응답시간 그래프는 AI 챗봇 VM 작업자의 25초 대기(codex poll)에 덮여 늘 20~30초로 보여,
 *       실제로 느린 화면을 그래프로는 알아낼 수 없다(사용자 확정 2026-10-15 「좋아」).
 *       일부러 붙잡아 두는 요청(작업자 대기·SSE 진행 스트림)은 느린 게 아니므로 뺀다.
 *       지나가는 요청을 세는 숫자 둘(받은 요청 수 · 3초 넘은 요청 수)도 여기서 센다 — 서버 바깥 감시자가 10분마다 받아 가
 *       「몇 시에 요청이 몰렸나」를 만든다(2026-12-15). 메모리의 숫자 둘뿐이라 요청마다 더하기 한 번이다. 서버가 다시 뜨면 0 부터다.
 *       [2026-12-16 관리자 앱 4-1] 한 시간 칸(한국 시각)마다 「실패한 요청(5xx)」·「기다리다 그만둔 요청(답하기 전에 끊김)」·
 *       「3초 넘은 요청이 어느 기능이었나」도 센다(hourly). 주소는 기능 틀(라우트 모양 — /api/tide-year/:id 등)로 묶고, 한 시간에 30가지가 넘으면 「기타」로 모은다.
 *       메모리에 최근 26시간만 둔다. 서버가 다시 뜨면 사라지므로 감시자가 10분마다 받아 저장한다 — 뜬 때(since)보다 앞의 시간은 「모름」이다.
 *       [2026-12-20 관리자 앱 그래프 — 사용자 「5번까지」] 같은 것을 1분 칸(minutely)으로도 센다 — 받은 요청 · 3초 넘은 요청 · 5xx · 끊김 ·
 *       그 1분에 가장 오래 걸린 요청 하나(기능 틀 · 걸린 ms). 「느림이 몇 시 몇 분에 났고 그때 요청이 몰렸나」를 분 단위로 잇는 자료다.
 *       최근 3시간(180칸)만 두고, 요청이 한 건도 없던 분은 칸이 없다(받는 쪽은 그 분을 0건으로 읽는다 — 덮은 때는 minutesFrom 으로 가른다).
 * ============================================================================
 * [연계]
 *   - config/server_config.js → app.use(slowRequestLog()) — 모든 라우트보다 앞(정적 파일 포함)
 *   - services/server_logger.js → console.warn 이 서버 로그 파일(WARN)로 간다
 *   - services/codex_bridge.js POLL_HOLD_MS(25초) · routes/weather.js /api/force-update/:type/stream(SSE)
 *   - services/watchdog_link.js → requestCounts() 를 읽어 감시자에게 내준다(GET /api/watchdog/summary)
 * [로드 순서] 서버 코드(require 로 로드) — index2.html 과 무관.
 * ============================================================================
 */
'use strict';

// 이 시간 이상 걸린 요청만 남긴다. 앱 API 80개 실측이 0.5~3.5초(2026-10-15)라 3초 넘으면 사람이 기다린다고 느낀다.
const SLOW_MS = 3000;
// 일부러 오래 붙잡는 요청 — 느린 것이 아니라 설계대로 기다리는 것이다.
const HELD = [/^\/api\/legal\/codex\/poll$/, /^\/api\/force-update\/[^/]+\/stream$/];
// 이 프로세스가 뜬 뒤 지나간 요청 수(붙잡는 요청은 뺀다). since 가 바뀌면 숫자가 0 부터 다시 센 것이다(받는 쪽이 그것으로 「다시 시작」을 안다).
const counts = { total: 0, slow: 0, err: 0, cut: 0, since: new Date().toISOString() };
// 한 시간 칸들(열쇠 = 한국 시각 'YYYY-MM-DDTHH'). 최근 KEEP_HOURS 칸만 둔다. 없으면: 감시자가 하루 화면을 「실패 N건 · 그만둔 N건 · 느렸던 기능 3가지」로 그릴 자료가 없다.
const hours = new Map();
const KEEP_HOURS = 26, MAX_FEATS = 30;
// 1분 칸들(열쇠 = 한국 시각 'YYYY-MM-DDTHH:MM'). 없으면: 한 시간 칸만으로는 17:34 의 느림과 17:56 의 알림이 같은 「17시대」로 묶여 앞뒤를 가를 수 없다(2026-12-19 사용자 사진).
// 3시간만 둔다 — 감시자가 10분마다 받아 가 날짜별로 쌓고(watchdog/src/traffic.mjs minuteRows), 3시간 넘게 못 받으면 그 사이는 어차피 버린다(traffic.mjs GAP_MAX_MIN 과 같은 길이).
const minutes = new Map();
const KEEP_MINUTES = 180;

/** 한국 시각 한 시간 칸 열쇠. 예: hourKey(Date.UTC(2026,11,15,16,5)) → '2026-12-16T01' @param {number} ms @returns {string} [연계] ← bump · hourly */
function hourKey(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 13); }
/** 한국 시각 1분 칸 열쇠. 예: minuteKey(Date.UTC(2026,11,15,16,5,30)) → '2026-12-16T01:05' @param {number} ms @returns {string} [연계] ← bump · server_vitals.js sample */
function minuteKey(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 16); }

/**
 * 요청 하나의 「기능 틀」을 정한다 — 주소를 그대로 세면 가짓수가 끝없이 늘어(좌표·번호가 섞인다) 라우트 모양으로 묶는다.
 * 예: req.route.path '/api/admin-chat/rooms/:key' → 'GET /api/admin-chat/rooms/:key' · '/assets/app.js' → '정적 파일' · 라우트 없는 '/api/x/123' → 'GET /api/x/:n'
 * @param {object} req express 요청(끝난 뒤 — req.route 가 채워져 있을 수 있다) @param {string} path 쿼리 없는 경로 @returns {string}
 * [연계] ← slowRequestLogger finish
 */
function featureOf(req, path) {
    if (req.route && typeof req.route.path === 'string') return req.method + ' ' + (req.baseUrl || '') + req.route.path;
    if (/\.[a-z0-9]{1,6}$/i.test(path)) return '정적 파일';
    return req.method + ' ' + (path.split('/').slice(0, 4).map((x) => (/\d/.test(x) ? ':n' : x)).join('/') || '/');
}

/**
 * 끝난 요청 하나를 그 시간 칸에 더한다.
 * 예: bump(now, { err: true }) → 그 시간 칸 err+1 · bump(now, { slow: 'GET /api/tide', ms: 4200 }) → feats['GET /api/tide'] = { n:1, max:4200 }
 * @param {number} ms 끝난 시각 @param {{req?:boolean, err?:boolean, cut?:boolean, slow?:string, ms?:number}} what
 * [연계] ← slowRequestLogger
 */
function bump(ms, what) {
    const k = hourKey(ms);
    let h = hours.get(k);
    if (!h) {
        h = { req: 0, slow: 0, err: 0, cut: 0, feats: {} };
        hours.set(k, h);
        while (hours.size > KEEP_HOURS) hours.delete(hours.keys().next().value);
    }
    if (what.req) h.req++;
    if (what.err) h.err++;
    if (what.cut) h.cut++;
    if (what.slow) {
        h.slow++;
        const name = Object.prototype.hasOwnProperty.call(h.feats, what.slow) || Object.keys(h.feats).length < MAX_FEATS ? what.slow : '기타';
        const f = h.feats[name] || (h.feats[name] = { n: 0, max: 0 });
        f.n++; f.max = Math.max(f.max, Math.round(what.ms || 0));
    }
    // 같은 일을 1분 칸에도 — 칸 하나에 숫자 넷과 「그 1분에 가장 오래 걸린 요청」 하나뿐이다
    const mk = minuteKey(ms);
    let m = minutes.get(mk);
    if (!m) {
        m = { req: 0, slow: 0, err: 0, cut: 0, f: '', fm: 0 };
        minutes.set(mk, m);
        while (minutes.size > KEEP_MINUTES) minutes.delete(minutes.keys().next().value);
    }
    if (what.req) m.req++;
    if (what.err) m.err++;
    if (what.cut) m.cut++;
    if (what.slow) { m.slow++; const t = Math.round(what.ms || 0); if (t >= m.fm) { m.fm = t; m.f = what.slow; } }
}

/**
 * 느린 요청 기록 미들웨어를 만든다.
 * 예: GET /api/tide?lat=… 가 4.2초 → "[slow] 4.2s GET /api/tide 200" (쿼리는 키·좌표가 섞일 수 있어 남기지 않는다)
 * @param {object} [opts] 시험용 주입 — { thresholdMs, log, now }
 * @returns {Function} express 미들웨어 (req, res, next)
 * [연계] ← config/server_config.js
 */
function slowRequestLog(opts = {}) {
    const threshold = opts.thresholdMs || SLOW_MS;
    const log = opts.log || ((line) => console.warn(line));
    const now = opts.now || (() => Date.now());
    return function slowRequestLogger(req, res, next) {
        const path = String(req.originalUrl || req.url || '').split('?')[0];
        if (HELD.some((re) => re.test(path))) return next();
        // 바깥 감시자(watchdog/)가 1분마다 보내는 확인 요청은 세지 않는다 — 세면 아무도 안 온 새벽에도 「요청 126건」이 찍힌다. [slow] 기록은 그대로 남긴다(감시자가 느린 답을 받았다는 것도 사실이다)
        const counted = !/^seagnal-watchdog/.test(String((req.headers || {})['user-agent'] || ''));
        if (counted) counts.total++;
        const started = now();
        if (counted) bump(started, { req: true });
        let done = false;
        const finish = (how) => {
            if (done) return;
            done = true;
            const end = now(), ms = end - started;
            const cut = how === 'close' && !res.writableFinished;   // 답을 다 보내기 전에 끊겼다 = 기다리다 그만둔 요청
            if (counted) {
                if (cut) { counts.cut++; bump(end, { cut: true }); }
                else if (res.statusCode >= 500) { counts.err++; bump(end, { err: true }); }
            }
            if (ms < threshold) return;
            if (counted) { counts.slow++; bump(end, { slow: featureOf(req, path), ms }); }
            log(`[slow] ${(ms / 1000).toFixed(1)}s ${req.method} ${path} ${cut ? '끊김' : res.statusCode}`);
        };
        res.on('finish', () => finish('finish'));
        res.on('close', () => finish('close'));
        next();
    };
}

/**
 * 지금까지 센 요청 수를 돌려준다.
 * 예: requestCounts() → { total: 18234, slow: 12, err: 3, cut: 41, since: '2026-12-15T10:47:02.113Z' }
 * @returns {{total:number, slow:number, err:number, cut:number, since:string}} total = 받은 요청 · slow = 3초 넘은 요청 · err = 5xx 로 답한 요청
 *          · cut = 답하기 전에 끊긴 요청 · since = 세기 시작한 때(서버가 뜬 때)
 * [연계] ← services/watchdog_link.js summary
 */
function requestCounts() { return { ...counts }; }

/**
 * 시간 칸마다 센 값을 돌려준다(최근 26시간 — 서버가 뜬 뒤의 것만). 느렸던 기능은 많이 느렸던 차례로 3가지만.
 * 예: hourly() → { '2026-12-16T13': { req: 9120, slow: 41, err: 2, cut: 17, top: [{ f: 'GET /api/khoa-wms', n: 30, max: 9100 }, …] } }
 * @returns {object} 열쇠 = 한국 시각 'YYYY-MM-DDTHH'. 칸이 없는 시간은 「센 것 없음」이 아니라 「그때 서버가 안 떠 있었거나 since 앞」 — 받는 쪽은 since 로 가른다
 * [연계] ← services/watchdog_link.js summary
 */
function hourly() {
    const out = {};
    for (const [k, h] of hours) {
        const top = Object.entries(h.feats).sort((a, b) => b[1].n - a[1].n || b[1].max - a[1].max).slice(0, 3).map(([f, v]) => ({ f, n: v.n, max: v.max }));
        out[k] = { req: h.req, slow: h.slow, err: h.err, cut: h.cut, top };
    }
    return out;
}

/**
 * 1분 칸마다 센 값을 돌려준다(최근 3시간 — 서버가 뜬 뒤의 것만, 요청이 있던 분만).
 * 예: minutely() → { '2026-12-19T17:34': { req: 182, slow: 1, err: 0, cut: 0, top: { f: 'POST /api/push-custom', ms: 5600 } }, … }
 * @returns {object} 열쇠 = 한국 시각 'YYYY-MM-DDTHH:MM'. top = 그 1분에 3초 넘게 걸린 요청 가운데 가장 오래 걸린 것(없으면 null)
 * [연계] ← services/watchdog_link.js summary(minutes 칸)
 */
function minutely() {
    const out = {};
    for (const [k, m] of minutes) out[k] = { req: m.req, slow: m.slow, err: m.err, cut: m.cut, top: m.slow ? { f: m.f, ms: m.fm } : null };
    return out;
}

module.exports = { slowRequestLog, requestCounts, hourly, minutely, hourKey, minuteKey, featureOf, SLOW_MS, KEEP_MINUTES };
