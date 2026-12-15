/**
 * ============================================================================
 * 파일명: watchdog/src/core.mjs
 * 역할  : 서버 바깥 감시자의 몸통. ①1분마다 우리 앱 서버를 재고 ②판단(logic.mjs)이 시키는 대로 알림을 보내고
 *         Fly 등급을 바꾸며 ③관리자 앱 화면(public/)과 알림 버튼의 요청에 답한다.
 *         저장소와 통신(fetch)을 바깥에서 넣어 주게 만들어, 검사가 가짜 저장소·가짜 통신으로 그대로 돌린다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : src/logic.mjs(판단) · src/probe.mjs(재기·설정값) · src/push.mjs(알림 신호) · src/fly.mjs(등급 읽기·바꾸기)
 *  - 서버 API      : 내가 내는 것 — GET /api/state · POST /api/cmd · POST /api/subscribe (머리말 X-Key 에 비밀번호)
 *                                   POST /api/notice · POST /api/act (알림을 받은 그 휴대폰만 — 구독 주소가 열쇠)
 *                                   POST /api/push (우리 앱 서버만 — 머리말 X-Push-Key. 문의 도착·예약 세션 보고를 관리자 앱 알림으로)
 *  - 마크업        : watchdog/public/index.html(관리자 앱 화면) · public/sw.js(알림 받기)
 *  - 나를 쓰는 곳  : watchdog/src/worker.mjs(Cloudflare 가 부른다) · local_server/scripts/test_watchdog_core.js
 * [로드 순서] ES 모듈. 앱(index2.html)과 무관.
 * [한 번에 하나씩] 상태를 읽고-고치고-저장하는 일(1분 확인 · 버튼)은 exclusive() 로 줄을 세운다.
 *   통신을 기다리는 사이 다른 요청이 끼어들 수 있어서다 — 줄을 안 세우면 「확인 도중 누른 허가」가 확인이 끝나며 덮여 사라진다.
 * ============================================================================
 */
import { initialState, step, command, scaled, view, note } from './logic.mjs';
import { config, probe } from './probe.mjs';
import { newKeys, send } from './push.mjs';
import { machines, setGuest, label } from './fly.mjs';

const MIN = 60000;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
/** 두 글자열이 같은지 길이만큼 끝까지 견준다(틀린 자리에서 일찍 끝나 비밀번호를 짐작하게 하지 않으려고). @returns {boolean} [연계] ← guard */
function same(a, b) { let d = a.length ^ b.length; for (let i = 0; i < b.length; i++) d |= (a.charCodeAt(i % (a.length || 1)) || 0) ^ b.charCodeAt(i); return d === 0; }

export class Core {
    /**
     * @param {{get:Function, put:Function}} storage 감시자 전용 저장소(운영: Durable Object · 검사: Map)
     * @param {object} env wrangler.toml [vars] + 비밀 값(FLY_API_TOKEN · WATCHDOG_PASSWORD)
     * @param {{fetch?:Function, now?:Function}} [deps] 검사용 주입
     */
    constructor(storage, env, deps = {}) {
        this.st = storage; this.env = env;
        this.fetch = deps.fetch || ((u, i) => fetch(u, i));
        this.now = deps.now || (() => Date.now());
        this.queue = Promise.resolve();
    }

    /** 일을 한 번에 하나씩만 하게 줄을 세운다. 예: await this.exclusive(async () => { … }) @param {Function} fn @returns {Promise<*>} fn 의 결과 [연계] ← tick · cmd */
    exclusive(fn) { const run = this.queue.then(() => fn()); this.queue = run.catch(() => {}); return run; }

    async load() { return (await this.st.get('state')) || initialState(); }
    upGuest() { return { cpu_kind: this.env.UP_CPU_KIND || 'performance', cpus: Number(this.env.UP_CPUS || 2), memory_mb: Number(this.env.UP_MEMORY_MB || 4096) }; }
    downGuest(s) { return s.prevGuest || { cpu_kind: this.env.DOWN_CPU_KIND || 'shared', cpus: Number(this.env.DOWN_CPUS || 8), memory_mb: Number(this.env.DOWN_MEMORY_MB || 2048) }; }

    /** 알림 서명 열쇠 — 처음 한 번 만들어 저장한다. @returns {Promise<object>} [연계] → push.newKeys */
    async keys() {
        let k = await this.st.get('vapid');
        if (!k) { k = await newKeys(); await this.st.put('vapid', k); }
        return k;
    }

    /**
     * 판단이 돌려준 「할 일」을 실제로 한다 — 알림 보내기 · Fly 등급 바꾸기(그 결과로 생긴 할 일도 이어서).
     * @param {object} s 상태 @param {Array} acts @param {number} now @param {object} cfg @returns {Promise<string[]>} 버튼을 누른 사람에게 돌려줄 문장들
     * [연계] ← tick · cmd / → logic.scaled · fly.setGuest · notify
     */
    async run(s, acts, now, cfg) {
        const replies = [];
        for (const a of acts) {
            if (a.t === 'reply') replies.push(a.text);
            if (a.t === 'push') { replies.push(a.body); await this.notify(s, a, now); }
            if (a.t === 'scale') {
                const up = this.upGuest(), res = await setGuest(this.env, a.dir === 'up' ? up : this.downGuest(s), this.fetch);
                // 이미 전용인 상태에서 올린 경우(사람이 손으로 올려 둔 때) 「되돌릴 등급」을 전용으로 기억하지 않는다
                if (res.ok && a.dir === 'up' && res.prevGuest && res.prevGuest.cpu_kind === up.cpu_kind) res.prevGuest = null;
                replies.push(...await this.run(s, scaled(s, a.dir, res, now, cfg, a.by), now, cfg));
            }
        }
        return replies;
    }

    /**
     * 알림 한 건을 「아직 안 가져간 알림」 줄에 세우고, 등록된 휴대폰마다 깨우는 신호를 보낸다. 받은 휴대폰이 없으면 기록에 남긴다(조용히 삼키지 않는다).
     * @param {object} s @param {{title:string,body:string,ask?:boolean,open?:string}} a open=눌렀을 때 열 주소(없으면 감시 화면) @param {number} now
     * [연계] ← run · reapply · subscribe · 바깥 알림(/api/push) / → push.send · public/sw.js 가 POST /api/notice 로 글을 받아 간다
     */
    async notify(s, a, now) {
        const cfg = config(this.env), list = (await this.st.get('notices')) || [], id = (list.length ? list[list.length - 1].id : 0) + 1;
        list.push({ id, title: a.title, body: a.body, ask: !!a.ask, open: a.open || '', at: now });
        await this.st.put('notices', list.slice(-20));   // 휴대폰이 아직 안 가져간 알림을 잠깐 들고 있는 줄 — 20건이면 넉넉하다
        const subs = (await this.st.get('subs')) || [], keys = await this.keys(), self = (await this.st.get('self')) || 'https://seagnal-watchdog.workers.dev';
        let sent = 0; const keep = [];
        for (const sub of subs) { const r = await send(sub, keys, self, now, this.fetch); if (r.ok) sent++; if (!r.gone) keep.push(sub); }
        if (keep.length !== subs.length) await this.st.put('subs', keep);
        if (!sent) note(s, now, `⚠알림 「${a.title}」을 받은 휴대폰이 없음 (등록 ${keep.length}대) — 관리자 앱에서 [알림 켜기]를 눌러 주세요`, cfg);
    }

    /**
     * 전용 CPU 사용 중인데 Fly 의 실제 등급이 되돌아가 있으면 다시 올린다.
     * fly.toml 의 [[vm]] 이 코드 배포 때마다 등급을 덮어쓰기 때문이다(2026-12-14 교훈). 사용 시간·요금은 처음 올린 때부터 그대로 센다.
     * @param {object} s @param {number} now @param {object} cfg
     * [연계] ← tick / → fly.machines · fly.setGuest · notify
     */
    async reapply(s, now, cfg) {
        if (s.phase !== 'up' || now < s.graceUntil) return;
        let g;
        try { g = (await machines(this.env, this.fetch))[0]?.config.guest; } catch (e) { return; }   // Fly 를 못 읽은 것은 다음 분에 다시 본다
        const up = this.upGuest();
        if (!g || g.cpu_kind === up.cpu_kind) return;
        const res = await setGuest(this.env, up, this.fetch);
        if (res.ok) {
            s.graceUntil = now + cfg.GRACE_MIN * MIN; s.reapplyFailAt = 0;
            note(s, now, `서버 등급이 ${label(g)}(으)로 되돌아가 있어 다시 전용 CPU 로 올림 (코드 배포 때 생김)`, cfg);
            await this.notify(s, { title: '등급이 되돌아가 다시 올림', body: `전용 CPU 사용 중인데 서버 등급이 ${label(g)}(으)로 바뀌어 있어 다시 올렸습니다. 코드 배포 때 생기는 일입니다. 내리려면 앱의 [원래대로 내리기]를 눌러 주세요.` }, now);
        } else if (now - (s.reapplyFailAt || 0) >= 10 * MIN) {   // 실패가 이어져도 10분에 한 번만 알린다 — 없으면 매분 같은 알림이 온다
            s.reapplyFailAt = now;
            note(s, now, `서버 등급이 ${label(g)}(으)로 되돌아가 있는데 다시 올리지 못함 — ${res.error}`, cfg);
            await this.notify(s, { title: '등급이 되돌아감', body: `전용 CPU 사용 중인데 서버 등급이 ${label(g)}(으)로 바뀌어 있고, 다시 올리지 못했습니다: ${res.error}` }, now);
        }
    }

    /**
     * 1분마다: 재고(줄 밖에서 — 최대 20초 걸린다) → 줄을 서서 판단하고 → 할 일을 하고 → 저장한다.
     * [연계] ← worker.mjs scheduled / → probe · logic.step · run · reapply
     */
    async tick() {
        const obs = await probe(this.env.TARGET, 20000, this.fetch);
        return this.exclusive(async () => {
            const cfg = config(this.env), s = await this.load(), now = this.now();
            await this.run(s, step(s, obs, now, cfg), now, cfg);
            await this.reapply(s, now, cfg);
            await this.st.put('state', s);
        });
    }

    /** 버튼 하나를 처리한다. @param {string} cmd approve·approve_alert·ignore·down·test @returns {Promise<string>} 결과 문장 [연계] ← handle(/api/cmd · /api/act) → logic.command · run */
    cmd(cmd) {
        return this.exclusive(async () => {
            const cfg = config(this.env), s = await this.load(), now = this.now();
            let text;
            if (cmd === 'test') {
                try { const list = await machines(this.env, this.fetch); text = `Fly 연결 성공 — 머신 ${list.length}대, 지금 등급: ${list.map((m) => label(m.config.guest)).join(' / ')}`; }
                catch (e) { text = `Fly 연결 실패 — ${e.message}`; }
                note(s, now, `${text}`, cfg);
            } else text = (await this.run(s, command(s, cmd, now, cfg), now, cfg)).join(' ');
            await this.st.put('state', s);
            return text;
        });
    }

    /**
     * 비밀번호 확인 — 같은 곳(IP)에서 5번 틀리면 그곳만 10분 잠근다.
     * 까닭: 감시자 주소가 공개 저장소의 작업 기록에 드러나므로 마구 넣어 보는 것을 막아야 한다. 전체를 잠그면 남이 틀려서 관리자가 못 들어온다.
     * @param {Request} req @returns {Promise<Response|null>} 통과면 null
     * [연계] ← handle
     */
    async guard(req) {
        const ip = req.headers.get('CF-Connecting-IP') || '?', now = this.now(), locks = (await this.st.get('locks')) || {}, l = locks[ip] || { n: 0, until: 0 };
        if (now < l.until) return json({ error: '비밀번호를 여러 번 틀려 잠시 잠겼습니다. 10분 뒤 다시 해 주세요.' }, 429);
        if (!this.env.WATCHDOG_PASSWORD) return json({ error: '감시자에 비밀번호가 아직 들어 있지 않습니다(안내서의 GitHub 금고 단계).' }, 503);
        if (same(req.headers.get('X-Key') || '', this.env.WATCHDOG_PASSWORD)) { if (locks[ip]) { delete locks[ip]; await this.st.put('locks', locks); } return null; }
        for (const k of Object.keys(locks)) if (locks[k].until && locks[k].until < now) delete locks[k];
        const keys = Object.keys(locks); if (keys.length > 200) delete locks[keys[0]];
        locks[ip] = l.n + 1 >= 5 ? { n: 0, until: now + 10 * MIN } : { n: l.n + 1, until: 0 };
        await this.st.put('locks', locks);
        return json({ error: '비밀번호가 맞지 않습니다.' }, 401);
    }

    /**
     * /api/ 요청 하나에 답한다.
     * 예: POST /api/cmd {cmd:'test'} (X-Key 맞음) → { text:'Fly 연결 성공 — 머신 1대, 지금 등급: 공유형 CPU 8개 · 2048MB' }
     * @param {Request} req @returns {Promise<Response>}
     * [연계] ← worker.mjs / → guard · cmd · notify · logic.view
     */
    async handle(req) {
        const url = new URL(req.url), path = url.pathname, body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
        // 알림을 받은 휴대폰(sw.js)이 쓰는 두 길 — 비밀번호 대신 그 휴대폰의 구독 주소가 맞아야 한다(주소는 본문에 싣는다)
        if (path === '/api/notice' || path === '/api/act') {
            const subs = (await this.st.get('subs')) || [];
            if (req.method !== 'POST' || !body.e || !subs.some((x) => x.endpoint === body.e)) return json({ error: '등록되지 않은 휴대폰입니다.' }, 403);
            if (path === '/api/notice') {
                // 그 휴대폰이 아직 안 가져간 알림만 준다(여러 건이 한꺼번에 와도 하나씩 다 뜨게). 새 것이 없으면 마지막 것을 다시 준다 — 신호를 받으면 무엇이든 띄워야 한다.
                const list = (await this.st.get('notices')) || [], me = subs.find((x) => x.endpoint === body.e), fresh = list.filter((n) => n.id > (me.seen || 0)).slice(-5);
                if (fresh.length) { me.seen = fresh[fresh.length - 1].id; await this.st.put('subs', subs); }
                return json({ items: fresh.length ? fresh : list.slice(-1) });
            }
            // 알림의 [올리기]는 「그 경고가 아직 살아 있을 때」만 듣는다 — 몇 시간 뒤 묵은 알림을 눌러 서버가 올라가면 안 된다
            return json({ text: await this.cmd({ approve: 'approve_alert', ignore: 'ignore' }[body.cmd] || '') });
        }
        // 우리 앱 서버가 「관리자 앱에 알림을 띄워 달라」고 부탁하는 길(1:1 문의 도착 · 예약 세션 보고 등). 서버와 나눠 가진 열쇠가 맞아야 한다.
        if (path === '/api/push') {
            if (req.method !== 'POST' || !this.env.WATCHDOG_PUSH_KEY || !same(req.headers.get('X-Push-Key') || '', this.env.WATCHDOG_PUSH_KEY)) return json({ error: '열쇠가 맞지 않습니다.' }, 403);
            const title = String(body.title || '').slice(0, 80), text = String(body.body || '').slice(0, 300), open = /^https:\/\//.test(body.open || '') ? String(body.open).slice(0, 500) : '';
            if (!title) return json({ error: '제목이 없습니다.' }, 400);
            return this.exclusive(async () => {
                const s = await this.load();
                await this.notify(s, { title, body: text, open }, this.now());
                await this.st.put('state', s);
                return json({ ok: true });
            });
        }
        const denied = await this.guard(req);
        if (denied) return denied;
        if ((await this.st.get('self')) !== url.origin) await this.st.put('self', url.origin);   // 알림 서명의 연락처 칸에 쓸 내 주소
        if (path === '/api/state') return json({ ...view(await this.load(), this.now(), config(this.env)), vapid: (await this.keys()).publicKey, devices: ((await this.st.get('subs')) || []).length });
        if (path === '/api/cmd' && req.method === 'POST') return json({ text: await this.cmd(['approve', 'ignore', 'down', 'test'].includes(body.cmd) ? body.cmd : '') });
        if (path === '/api/subscribe' && req.method === 'POST') {
            if (!/^https:\/\//.test(body.endpoint || '')) return json({ error: '구독 정보가 올바르지 않습니다.' }, 400);
            const subs = ((await this.st.get('subs')) || []).filter((x) => x.endpoint !== body.endpoint);
            subs.push({ endpoint: body.endpoint, at: this.now() });
            await this.st.put('subs', subs.slice(-5));   // 관리자 한 사람용 — 휴대폰 5대까지만 기억한다
            return this.exclusive(async () => {
                const s = await this.load();
                await this.notify(s, { title: '알림 연결 완료', body: '이 휴대폰으로 서버 감시 알림을 보냅니다.' }, this.now());
                await this.st.put('state', s);
                return json({ ok: true });
            });
        }
        return json({ error: '없는 주소입니다.' }, 404);
    }
}
