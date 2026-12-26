/**
 * ============================================================================
 * 파일명: watchdog/src/probe.mjs
 * 역할  : 감시자가 우리 앱 서버를 「한 번 재는」 일과, 설정값(기본값 + wrangler.toml 의 바꾼 값)을 만드는 일.
 *         worker.mjs 는 Cloudflare 전용 부품을 불러서 검사에서 못 읽으므로, 검사할 수 있는 부분을 이 파일로 떼었다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : src/logic.mjs(DEFAULTS)
 *  - 서버 API      : <TARGET>/ 와 <TARGET>/api/health (우리 앱 서버 routes/health.js)
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : watchdog/src/worker.mjs(tick) · local_server/scripts/test_watchdog_logic.js
 * [로드 순서] ES 모듈. 앱(index2.html)과 무관.
 * ============================================================================
 */
import { DEFAULTS } from './logic.mjs';

/** 설정값을 만든다 — 기본값 위에 wrangler.toml [vars] 의 같은 이름을 덮는다. 예: config({SLOW_MS:'4000'}).SLOW_MS → 4000 @param {object} env @returns {object} [연계] ← Watchdog 여러 곳 */
export function config(env) {
    const c = { ...DEFAULTS };
    for (const k of Object.keys(c)) {
        if (env[k] === undefined || env[k] === '') continue;
        if (typeof c[k] !== 'number') c[k] = String(env[k]);
        else if (Number.isFinite(Number(env[k]))) c[k] = Number(env[k]);   // 숫자가 아닌 값(예: "1h")은 버리고 기본값을 쓴다 — NaN 이 들어가면 비교가 전부 거짓이 되어 영영 안 내린다
    }
    c.AUTO_MODE = c.AUTO_MODE.toLowerCase();
    if (!['always', 'never', 'night'].includes(c.AUTO_MODE)) c.AUTO_MODE = DEFAULTS.AUTO_MODE;   // 오타는 기본값으로 — 화면의 안내(view.rules)와 실제 동작이 어긋나지 않게
    return c;
}

/**
 * 우리 앱 서버를 한 번 잰다 — 첫 화면과 상태 확인 주소를 함께 불러 더 오래 걸린 쪽을 값으로 삼는다.
 * 상태 확인 주소의 답(100자 남짓)에서 「서버가 켜진 시각」(startedAt)도 읽는다 — 그 값이 바뀌면 서버가 다시 시작한 것이다(logic.track).
 * 예: await probe('https://seagnal-server.fly.dev', 20000) → { ok:true, ms:640, started:'2026-12-15T09:11:35.554Z' } · 답이 없으면 { ok:false, ms:20000, started:'' }
 * @param {string} target 앱 서버 주소 @param {number} timeoutMs 이보다 오래 걸리면 「답 없음」 @param {Function} [fetcher]
 * @returns {Promise<{ok:boolean, ms:number, started:string}>} started 는 못 읽으면 ''
 * [연계] ← Watchdog.tick → logic.step
 */
export async function probe(target, timeoutMs, fetcher = fetch) {
    const one = async (path, read) => {
        const t0 = Date.now();
        try {
            const r = await fetcher(target + path, { signal: AbortSignal.timeout(timeoutMs), headers: { 'Cache-Control': 'no-cache', 'User-Agent': 'seagnal-watchdog' } });
            const ms = Date.now() - t0;   // 머리말이 온 시각까지만 잰다
            let started = '', build = '';
            // 상태 확인 주소의 짧은 답만 읽는다. 읽다 실패해도 잰 값은 그대로 쓴다(켜진 시각·버전 표식은 분석용일 뿐이다)
            if (read && r.status === 200) { try { const j = await r.json(); started = String(j.startedAt || '').slice(0, 40); build = String(j.build || '').slice(0, 40); } catch (e) { /* 켜진 시각 없이 간다 */ } }
            else if (r.body) await r.body.cancel();   // 첫 화면 본문(약 470KB)은 받지 않는다
            return { ok: r.status === 200, ms, started, build };
        } catch (e) { return { ok: false, ms: Date.now() - t0, started: '', build: '' }; }
    };
    const [a, b] = await Promise.all([one('/'), one('/api/health', true)]);
    return { ok: a.ok && b.ok, ms: Math.max(a.ms, b.ms), started: b.started, build: b.build };
}
