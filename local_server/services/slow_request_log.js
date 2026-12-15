/**
 * ============================================================================
 * 파일명: services/slow_request_log.js
 * 역할: 3초 넘게 걸린 요청을 "어느 주소·몇 초·응답 코드"로 서버 로그에 한 줄 남긴다.
 *       Fly 응답시간 그래프는 AI 챗봇 VM 작업자의 25초 대기(codex poll)에 덮여 늘 20~30초로 보여,
 *       실제로 느린 화면을 그래프로는 알아낼 수 없다(사용자 확정 2026-10-15 「좋아」).
 *       일부러 붙잡아 두는 요청(작업자 대기·SSE 진행 스트림)은 느린 게 아니므로 뺀다.
 *       지나가는 요청을 세는 숫자 둘(받은 요청 수 · 3초 넘은 요청 수)도 여기서 센다 — 서버 바깥 감시자가 10분마다 받아 가
 *       「몇 시에 요청이 몰렸나」를 만든다(2026-12-15). 메모리의 숫자 둘뿐이라 요청마다 더하기 한 번이다. 서버가 다시 뜨면 0 부터다.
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
const counts = { total: 0, slow: 0, since: new Date().toISOString() };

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
        let done = false;
        const finish = (how) => {
            if (done) return;
            done = true;
            const ms = now() - started;
            if (ms < threshold) return;
            if (counted) counts.slow++;
            log(`[slow] ${(ms / 1000).toFixed(1)}s ${req.method} ${path} ${how === 'close' && !res.writableFinished ? '끊김' : res.statusCode}`);
        };
        res.on('finish', () => finish('finish'));
        res.on('close', () => finish('close'));
        next();
    };
}

/**
 * 지금까지 센 요청 수를 돌려준다.
 * 예: requestCounts() → { total: 18234, slow: 12, since: '2026-12-15T10:47:02.113Z' }
 * @returns {{total:number, slow:number, since:string}} total = 받은 요청 · slow = 3초 넘은 요청 · since = 세기 시작한 때(서버가 뜬 때)
 * [연계] ← services/watchdog_link.js summary
 */
function requestCounts() { return { ...counts }; }

module.exports = { slowRequestLog, requestCounts, SLOW_MS };
