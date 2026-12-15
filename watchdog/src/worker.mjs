/**
 * ============================================================================
 * 파일명: watchdog/src/worker.mjs
 * 역할  : Cloudflare 와 감시자 몸통(core.mjs)을 잇는 얇은 껍데기. Cloudflare 가 ①1분마다 깨우고(scheduled)
 *         ②주소 요청(/api/…)을 넘겨주면, 감시자 전용 저장소를 가진 한 몸(Watchdog)에게 그대로 전한다.
 *         우리 앱 서버 안에 있지 않으므로 서버가 멈춰도 감시·알림·전환이 그대로 된다(사용자 결정 2026-12-15 — DESIGN.md 「결정 기록」).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : src/core.mjs(실제 일) · cloudflare:workers(Durable Object — Cloudflare 안에서만 있다)
 *  - 서버 API      : core.mjs 머리말 참조
 *  - 마크업        : watchdog/public/(Cloudflare 가 직접 내준다 — wrangler.toml [assets])
 *  - 나를 쓰는 곳  : Cloudflare(wrangler.toml) · .github/workflows/watchdog-deploy.yml(올리기)
 * [로드 순서] ES 모듈. 앱(index2.html)과 무관.
 * [저장] 상태는 Durable Object 한 곳(이름 'main')에 둔다 — 1분마다 다른 곳에서 돌아도 같은 값을 읽게(중복 알림 방지).
 * ============================================================================
 */
import { DurableObject } from 'cloudflare:workers';
import { Core } from './core.mjs';

/** 감시자 한 몸(상태를 가진 곳). */
export class Watchdog extends DurableObject {
    constructor(ctx, env) { super(ctx, env); this.core = new Core(ctx.storage, env); }
    /** 주소 요청 → core.handle [연계] ← default.fetch */
    fetch(req) { return this.core.handle(req); }
    /** 1분 확인 → core.tick [연계] ← default.scheduled */
    async tick() { await this.core.tick(); }
}

const one = (env) => env.WATCHDOG.get(env.WATCHDOG.idFromName('main'));

export default {
    /** 주소 요청 — 화면 파일(public/)은 Cloudflare 가 먼저 내주고, 나머지만 이리로 온다. [연계] → Watchdog.fetch */
    async fetch(req, env) {
        if (!new URL(req.url).pathname.startsWith('/api/')) return new Response('없는 주소입니다.', { status: 404 });
        return one(env).fetch(req);
    },
    /** 1분 예약 — wrangler.toml [triggers]. [연계] → Watchdog.tick */
    async scheduled(event, env, ctx) { ctx.waitUntil(one(env).tick()); },
};
