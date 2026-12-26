/**
 * ============================================================================
 * 파일명: watchdog/src/fly.mjs
 * 역할  : Fly(우리 앱 서버를 빌려 쓰는 곳)에 직접 말을 건다 — 지금 서버 등급을 읽고, 등급(CPU 종류·개수·메모리)을 바꾼다.
 *         사람이 PowerShell 에서 `fly scale vm …` 을 치던 일을 감시자가 대신 한다.
 *         ⚠이 파일의 요청 꼴은 Fly 문서 기억으로 썼고 만든 곳에서는 fly 주소가 막혀 실제로 불러 보지 못했다.
 *           그래서 앱의 [Fly 연결 시험] 버튼(읽기만 한다)으로 먼저 확인하게 했다 — DESIGN.md 「직접 하실 일」.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : 없음
 *  - 서버 API      : https://api.machines.dev/v1/apps/<앱>/machines (GET 목록 · POST <id> 설정 바꾸기 · POST <id>/restart 다시 시작)
 *                    다시 시작의 꼴은 flyctl 이 쓰는 fly-go 의 flaps 코드(flaps_machines.go Restart — POST /apps/<앱>/machines/<id>/restart?force_stop=false, 본문 없음)를
 *                    2026-12-16 에 읽어 맞췄다. ⚠실제 Fly 에 불러 보지는 못했다(이 작업 공간에서 fly 주소가 막혀 있다) — 감시자 열쇠(deploy token)로 되는지도 확인하지 못했다
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : watchdog/src/worker.mjs(scale · 시험 · 배포가 등급을 되돌렸는지 확인) · 검사
 * [로드 순서] ES 모듈(import). 앱(index2.html)과 무관.
 * ============================================================================
 */

const API = 'https://api.machines.dev/v1/apps/';
// Fly 열쇠는 두 꼴이 있다 — 'FlyV1 …' 로 시작하면 그대로, 아니면 Bearer 를 붙인다.
// Fly 가 답을 안 줄 때 기다리는 한도 — 없으면 감시자의 줄(core.exclusive)이 멈춰 다음 확인·버튼이 전부 밀린다
const WAIT_MS = 20000;
const auth = (token) => (/^FlyV1 /.test(token) ? token : `Bearer ${token}`);

/**
 * 우리 앱의 서버(머신) 목록을 읽는다.
 * 예: await machines(env) → [{ id:'148e…', state:'started', config:{ guest:{cpu_kind:'shared',cpus:8,memory_mb:2048}, … } }]
 * @param {{FLY_APP:string, FLY_API_TOKEN:string}} env @param {Function} [fetcher] 검사용 주입
 * @returns {Promise<Array>} 실패하면 예외(문장에 응답 코드가 들어간다)
 * [연계] ← setGuest · worker.mjs(시험 · 등급 되돌아감 확인)
 */
export async function machines(env, fetcher = fetch) {
    if (!env.FLY_API_TOKEN) throw new Error('Fly 열쇠가 감시자에 들어 있지 않습니다');
    const r = await fetcher(`${API}${env.FLY_APP}/machines`, { signal: AbortSignal.timeout(WAIT_MS), headers: { Authorization: auth(env.FLY_API_TOKEN) } });
    if (!r.ok) throw new Error(`Fly 응답 ${r.status} — ${(await r.text()).slice(0, 120)}`);
    return (await r.json()).filter((m) => m.config && m.config.guest && m.state !== 'destroyed');
}

/** 등급을 한 줄로. 예: label({cpu_kind:'shared',cpus:8,memory_mb:2048}) → '공유형 CPU 8개 · 2048MB' @param {object} g @returns {string} [연계] ← worker.mjs(시험·기록) */
export function label(g) {
    return g ? `${g.cpu_kind === 'performance' ? '전용' : '공유형'} CPU ${g.cpus}개 · ${g.memory_mb}MB` : '모름';
}

/**
 * 모든 머신의 등급을 바꾼다(나머지 설정은 읽은 그대로 돌려보낸다). 바꾸면 Fly 가 그 머신을 재시작한다.
 * 예: await setGuest(env, {cpu_kind:'performance',cpus:2,memory_mb:4096}) → { ok:true, prevGuest:{cpu_kind:'shared',cpus:8,memory_mb:2048} }
 * @param {object} env @param {{cpu_kind:string,cpus:number,memory_mb:number}} guest @param {Function} [fetcher]
 * @returns {Promise<{ok:boolean, same?:boolean, prevGuest?:object, state?:string, error?:string}>} 예외를 던지지 않는다 — 실패 까닭을 문장으로 준다. state = 목록을 읽었을 때 첫 머신의 상태(started · stopped 등 — 화면 「서버 켜져 있음」)
 *   prevGuest(바꾸기 전 등급)는 목록을 읽었으면 실패 때도 준다 — 답을 못 받았는데 Fly 에는 적용된 경우 core.reconcile 이 쓴다
 * [연계] ← worker.mjs scale → logic.scaled 가 결과를 상태에 반영
 */
export async function setGuest(env, guest, fetcher = fetch) {
    let prevGuest;
    try {
        const list = await machines(env, fetcher);
        if (!list.length) return { ok: false, error: 'Fly 에서 머신을 찾지 못했습니다' };
        const g = list[0].config.guest;
        prevGuest = { cpu_kind: g.cpu_kind, cpus: g.cpus, memory_mb: g.memory_mb };
        const state = String(list[0].state || '');
        // 모든 머신이 이미 그 종류(전용/공유형)면 요청하지 않는다 — 같은 요청으로 서버를 재시작시키지 않으려고. 올릴 때 same 이면 「사람이 이미 올려 둔 것」이다(core.run).
        if (list.every((m) => m.config.guest.cpu_kind === guest.cpu_kind)) return { ok: true, same: true, prevGuest, state };
        for (const m of list) {
            const r = await fetcher(`${API}${env.FLY_APP}/machines/${m.id}`, {
                method: 'POST', signal: AbortSignal.timeout(WAIT_MS), headers: { Authorization: auth(env.FLY_API_TOKEN), 'Content-Type': 'application/json' },
                body: JSON.stringify({ config: { ...m.config, guest: { ...m.config.guest, ...guest } } }),
            });
            if (!r.ok) return { ok: false, prevGuest, state, error: `Fly 응답 ${r.status} — ${(await r.text()).slice(0, 120)}` };
        }
        return { ok: true, prevGuest, state };
    } catch (e) { return { ok: false, prevGuest, error: String(e && e.message || e) }; }
}

/**
 * 모든 머신을 다시 시작한다(등급은 그대로). 사람이 `fly machine restart` 를 치던 일을 관리자 앱의 [서버 다시 시작](고른 기능 3-1)이 대신한다.
 * 요청 꼴은 flyctl 이 쓰는 fly-go flaps 의 Restart 와 같다: POST <API>/<앱>/machines/<id>/restart?force_stop=false (본문 없음).
 * 예: await restart(env) → { ok:true, state:'started' } · Fly 가 거절하면 { ok:false, state:'started', error:'Fly 응답 403 — …' }
 * @param {{FLY_APP:string, FLY_API_TOKEN:string}} env @param {Function} [fetcher] 검사용 주입
 * @returns {Promise<{ok:boolean, state?:string, error?:string}>} 예외를 던지지 않는다. state = 요청 전에 읽은 첫 머신의 상태
 * [연계] ← core.mjs run(할 일 'restart') → logic.restarted 가 결과를 상태에 반영
 */
export async function restart(env, fetcher = fetch) {
    let state;
    try {
        const list = await machines(env, fetcher);
        if (!list.length) return { ok: false, error: 'Fly 에서 머신을 찾지 못했습니다' };
        state = String(list[0].state || '');
        for (const m of list) {
            const r = await fetcher(`${API}${env.FLY_APP}/machines/${m.id}/restart?force_stop=false`, { method: 'POST', signal: AbortSignal.timeout(WAIT_MS), headers: { Authorization: auth(env.FLY_API_TOKEN) } });
            if (!r.ok) return { ok: false, state, error: `Fly 응답 ${r.status} — ${(await r.text()).slice(0, 120)}` };
        }
        return { ok: true, state };
    } catch (e) { return { ok: false, state, error: String(e && e.message || e) }; }
}
