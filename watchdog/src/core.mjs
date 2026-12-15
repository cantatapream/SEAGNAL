/**
 * ============================================================================
 * 파일명: watchdog/src/core.mjs
 * 역할  : 서버 바깥 감시자의 몸통. ①1분마다 우리 앱 서버를 재고 ②판단(logic.mjs)이 시키는 대로 알림을 보내고
 *         Fly 등급을 바꾸며 ③관리자 앱 화면(public/)과 알림 버튼의 요청에 답한다.
 *         저장소와 통신(fetch)을 바깥에서 넣어 주게 만들어, 검사가 가짜 저장소·가짜 통신으로 그대로 돌린다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : src/logic.mjs(판단) · src/report.mjs(정리 문장·정기 브리핑) · src/traffic.mjs(서버가 알려 준 접속·요청 쌓기) · src/probe.mjs(재기·설정값) · src/push.mjs(알림 신호·서버용 서명) · src/fly.mjs(등급 읽기·바꾸기)
 *  - 서버 API      : 내가 내는 것 — GET /api/state · GET /api/report · POST /api/cmd · POST /api/prefs · POST /api/subscribe (머리말 X-Key 에 비밀번호)
 *                                   GET /api/pubkey (누구나 — 내 공개 열쇠. 우리 앱 서버가 내 서명을 확인할 때 받아 간다)
 *                    내가 부르는 것 — GET <우리 앱 서버>/api/watchdog/summary (10분마다, 서명을 실어 — local_server/routes/watchdog_link.js)
 *                                   POST /api/notice · POST /api/act (알림을 받은 그 휴대폰만 — 구독 주소가 열쇠)
 *                                   POST /api/push (우리 앱 서버만 — 머리말 X-Push-Key. 문의 도착·예약 세션 보고를 관리자 앱 알림으로)
 *  - 마크업        : watchdog/public/index.html(관리자 앱 화면) · public/sw.js(알림 받기)
 *  - 나를 쓰는 곳  : watchdog/src/worker.mjs(Cloudflare 가 부른다) · local_server/scripts/test_watchdog_core.js
 * [로드 순서] ES 모듈. 앱(index2.html)과 무관.
 * [저장 순서] 등급을 바꾼 직후에 상태부터 저장하고 알림은 그 뒤에 보낸다 — 알림 보내기가 실패해도 「올렸다」는 사실을 잃어 매분 다시 올리지 않게.
 * [한 번에 하나씩] 상태를 읽고-고치고-저장하는 일(1분 확인 · 버튼)은 exclusive() 로 줄을 세운다.
 *   통신을 기다리는 사이 다른 요청이 끼어들 수 있어서다 — 줄을 안 세우면 「확인 도중 누른 허가」가 확인이 끝나며 덮여 사라진다.
 * ============================================================================
 */
import { initialState, step, command, scaled, view, note, kst } from './logic.mjs';
import { report, briefs, setPrefs, incidentReport } from './report.mjs';
import { config, probe } from './probe.mjs';
import { newKeys, send, signLink } from './push.mjs';
import { emptySrv, due, absorb, srvView } from './traffic.mjs';
import { machines, setGuest, label } from './fly.mjs';

const MIN = 60000;
const BODY_MAX = 4096;    // 요청 본문 한도(가장 긴 것이 푸시 구독 주소 수백 자) — 없으면 비밀번호도 없는 남이 수십 MB 를 보내 감시자를 죽일 수 있다
const PENDING_MIN = 10;   // 답을 못 받은 등급 변경 시도를 기억하는 시간 — 없으면 며칠 뒤 사람이 손으로 올린 것을 감시자가 제 것으로 알고 내린다
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
/** 두 글자열이 같은지 길이만큼 끝까지 견준다(틀린 자리에서 일찍 끝나 비밀번호를 짐작하게 하지 않으려고). @returns {boolean} [연계] ← guard */
/**
 * 요청 본문(JSON)을 BODY_MAX 까지만 읽는다. 예: await readJson(req) → { cmd:'test' } · POST 가 아니거나 JSON 이 아니면 {} · 너무 크면 null
 * @param {Request} req @returns {Promise<object|null>} [연계] ← handle
 */
async function readJson(req) {
    if (req.method !== 'POST' || !req.body) return {};
    if (Number(req.headers.get('Content-Length') || 0) > BODY_MAX) return null;
    const reader = req.body.getReader(), dec = new TextDecoder(); let text = '', n = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if ((n += value.length) > BODY_MAX) { await reader.cancel(); return null; }
        text += dec.decode(value, { stream: true });
    }
    try { const o = JSON.parse(text); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; }
}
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
        this.pullLimitMs = deps.pullLimitMs || 10000;   // 받아 오기를 기다려 주는 가장 긴 시간(검사가 짧게 바꿔 넣는다)
        this.queue = Promise.resolve();
    }

    /** 일을 한 번에 하나씩만 하게 줄을 세운다. 예: await this.exclusive(async () => { … }) @param {Function} fn @returns {Promise<*>} fn 의 결과 [연계] ← tick · cmd */
    exclusive(fn) { const run = this.queue.then(() => fn()); this.queue = run.catch(() => {}); return run; }

    /** 저장된 상태를 읽는다. 나중에 생긴 칸(분석·브리핑용)이 옛 저장분에 없어도 처음 값으로 채워 준다. @returns {Promise<object>} [연계] ← tick · cmd · handle */
    async load() { const saved = await this.st.get('state'), s = Object.assign(initialState(), saved); s.prefs = { ...initialState().prefs, ...(saved && saved.prefs) }; return s; }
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
                this.scaledNow = true;
                const res = await setGuest(this.env, a.dir === 'up' ? this.upGuest() : this.downGuest(s), this.fetch);
                if (res.ok && res.same && a.dir === 'up') {
                    // 올리려고 보니 이미 전용이다 = 감시자가 올린 것이 아니다(사람이 손으로 올려 둔 것 — 2026-12-14 처럼). 건드리지 않고, 나중에 내리지도 않는다.
                    if (s.phase === 'alerted') Object.assign(s, { phase: 'ignored', ignoredAt: now });
                    const text = '서버가 이미 전용 CPU 입니다(감시자가 올린 것이 아닙니다). 등급은 그대로 두었고 감시자가 자동으로 내리지도 않습니다. 전용 CPU 인데도 느리면 CPU 가 원인이 아닐 수 있으니 직접 확인이 필요합니다.';
                    note(s, now, '올리려 했으나 이미 전용 CPU — 등급을 바꾸지 않음', cfg);
                    replies.push(text);
                    if (a.by === 'auto') await this.notify(s, { title: '이미 전용 CPU', body: text }, now);
                    continue;
                }
                const next = scaled(s, a.dir, res, now, cfg, a.by);
                await this.st.put('state', s);   // 등급이 바뀐 사실부터 저장한다(머리말 [저장 순서])
                replies.push(...await this.run(s, next, now, cfg));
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
        const cfg = config(this.env);
        try {
            const list = (await this.st.get('notices')) || [], id = (list.length ? list[list.length - 1].id : 0) + 1;
            list.push({ id, title: a.title, body: a.body, ask: !!a.ask, open: a.open || '', at: now });
            await this.st.put('notices', list.slice(-20));   // 휴대폰이 아직 안 가져간 알림을 잠깐 들고 있는 줄 — 20건이면 넉넉하다
            const subs = (await this.st.get('subs')) || [], keys = await this.keys(), self = (await this.st.get('self')) || 'https://seagnal-watchdog.workers.dev';
            const res = await Promise.all(subs.map((sub) => send(sub, keys, self, now, this.fetch))), keep = subs.filter((_, i) => !res[i].gone);
            if (keep.length !== subs.length) await this.st.put('subs', keep);
            if (!res.some((r) => r.ok)) {
                note(s, now, `⚠알림 「${a.title}」을 받은 휴대폰이 없음 (등록 ${keep.length}대) — 관리자 앱에서 [알림 켜기]를 눌러 주세요`, cfg);
                list[list.length - 1].miss = true;   // 브리핑 탭 「최근 보낸 알림」에 「받은 휴대폰 없음」으로 보이게 — 안 나간 알림이 나간 것처럼 남지 않게
                await this.st.put('notices', list.slice(-20));
            }
        } catch (e) { note(s, now, `⚠알림 「${a.title}」 보내기 실패 — ${e && e.message || e}`, cfg); }   // 알림이 안 나가도 판단·등급 변경은 이어 간다
    }

    /**
     * 감시자가 아는 상태와 Fly 의 실제 등급이 어긋났으면 맞춘다. 세 경우다.
     *  ① 전용 CPU 사용 중인데 등급이 되돌아가 있다 → 다시 올린다. fly.toml 의 [[vm]] 이 코드 배포 때마다 등급을 덮어쓰기 때문이다(2026-12-14 교훈).
     *     사용 시간·요금은 처음 올린 때부터 그대로 센다.
     *  ② 올리기 요청의 답을 못 받았는데(PENDING_MIN 안) 실제로는 올라가 있다 → 「전용 CPU 사용 중」으로 받아들인다(안 그러면 영영 안 내리고 요금도 안 센다).
     *  ③ 내리기 요청의 답을 못 받았는데 실제로는 내려가 있다 → 「내렸다」로 받아들인다(안 그러면 ①이 다시 올린다).
     * @param {object} s @param {number} now @param {object} cfg
     * [연계] ← tick(그 분에 등급을 바꾸지 않았을 때만) / → fly.machines · fly.setGuest · logic.scaled · notify
     */
    async reconcile(s, now, cfg) {
        const live = (x) => x && now - x.at <= PENDING_MIN * MIN;
        if (!live(s.upTry)) s.upTry = null;
        if (!live(s.downTry)) s.downTry = null;
        if (s.phase === 'up' ? now < s.graceUntil : !s.upTry) return;
        let g;
        try { g = (await machines(this.env, this.fetch))[0]?.config.guest; }
        catch (e) {   // 못 읽은 것은 다음 분에 다시 본다. 전용 CPU 사용 중이면 10분에 한 번 기록에 남긴다 — 화면의 「사용 중」이 확인 못 한 값임을 알 수 있게
            if (s.phase === 'up' && now - (s.readFailAt || 0) >= 10 * MIN) { s.readFailAt = now; note(s, now, `Fly 의 지금 등급을 읽지 못함 — ${e && e.message || e} (전용 CPU 사용 중으로 계속 셉니다)`, cfg); }
            return;
        }
        if (!g) return;
        const up = this.upGuest(), isUp = g.cpu_kind === up.cpu_kind;
        if (s.phase !== 'up') {   // ②
            if (!isUp) return;
            const tried = s.upTry;
            note(s, now, '올리기 요청의 답은 못 받았지만 Fly 에는 적용돼 있음 — 전용 CPU 사용 중으로 셈', cfg);
            await this.run(s, scaled(s, 'up', { ok: true, prevGuest: tried.prev }, now, cfg, tried.by), now, cfg);
            s.upAt = tried.at;   // 요금은 요청한 때부터 센다
            return;
        }
        if (isUp) return;
        if (s.downTry) {   // ③
            note(s, now, '내리기 요청의 답은 못 받았지만 Fly 에는 적용돼 있음', cfg);
            await this.run(s, scaled(s, 'down', { ok: true }, now, cfg, s.downTry.by), now, cfg);
            return;
        }
        const res = await setGuest(this.env, up, this.fetch);   // ①
        if (res.ok) {
            s.graceUntil = now + cfg.GRACE_MIN * MIN; s.reapplyFailAt = 0;
            note(s, now, `서버 등급이 ${label(g)}(으)로 되돌아가 있어 다시 전용 CPU 로 올림 (코드 배포 때 생김)`, cfg);
            await this.st.put('state', s);
            await this.notify(s, { title: '등급이 되돌아가 다시 올림', body: `전용 CPU 사용 중인데 서버 등급이 ${label(g)}(으)로 바뀌어 있어 다시 올렸습니다. 코드 배포 때 생기는 일입니다. 내리려면 앱의 [원래대로 내리기]를 눌러 주세요.` }, now);
        } else if (now - (s.reapplyFailAt || 0) >= 10 * MIN) {   // 실패가 이어져도 10분에 한 번만 알린다 — 없으면 매분 같은 알림이 온다
            s.reapplyFailAt = now;
            note(s, now, `서버 등급이 ${label(g)}(으)로 되돌아가 있는데 다시 올리지 못함 — ${res.error}`, cfg);
            await this.notify(s, { title: '등급이 되돌아감', body: `전용 CPU 사용 중인데 서버 등급이 ${label(g)}(으)로 바뀌어 있고, 다시 올리지 못했습니다: ${res.error}` }, now);
        }
    }

    /**
     * 매일 「감시 정상」 알림에 붙일 Fly 실제 등급 한 줄. 감시자가 올리지 않았는데 전용이면 경고를 단다
     * (감시자는 평소에 Fly 등급을 보지 않으므로, 손으로 올려 두고 잊은 것을 하루 한 번은 드러낸다).
     * 예: ' · Fly 등급: 공유형 CPU 8개 · 2048MB'
     * @param {object} s @returns {Promise<string>} [연계] ← tick / → fly.machines
     */
    async gradeLine(s) {
        try {
            const g = (await machines(this.env, this.fetch))[0]?.config.guest;
            const odd = g && s.phase !== 'up' && g.cpu_kind === this.upGuest().cpu_kind;
            return ` · Fly 등급: ${label(g)}${odd ? ' ⚠감시자가 올린 것이 아닌데 전용 CPU 입니다. 자동으로 내리지 않으니 요금을 확인해 주세요.' : ''}`;
        } catch (e) { return ` · Fly 등급을 읽지 못했습니다(${e && e.message || e})`; }
    }

    /**
     * 방금 끝난 「일」(경고부터 정상까지 · 올렸다 내릴 때까지)이 있으면 「일 정리」 알림을 한 번 보낸다(설정에서 끌 수 있다).
     * 예: 내린 직후 → 알림 「일 정리」 '12/15 13:00 ~ 14:40 · 응답 장애 — 1시간 40분 동안 이어졌습니다. … 순서는 앱의 [브리핑]에 있습니다.'
     * @param {object} s @param {number} now @param {object} cfg
     * [연계] ← tick · cmd(저장 직전) / → report.incidentReport · notify
     */
    async afterwards(s, now, cfg) {
        for (const inc of s.incidents) {
            if (inc.told) continue;
            inc.told = 1;
            if (!s.prefs.after) continue;
            const r = incidentReport(s, inc, now, cfg);
            await this.notify(s, { title: '일 정리', open: '/#brief', body: `${r.title} — ${r.summary} 순서는 앱의 [브리핑]에 있습니다.` }, now);
        }
    }

    /**
     * 1분마다: 재고(줄 밖에서 — 최대 20초 걸린다) → 줄을 서서 판단하고 → 할 일을 하고 → 저장한다.
     * 판단 앞에, 10분에 한 번 서버에서 접속·요청 요약을 받아 온다(방금 잰 응답이 정상일 때만 · 길어야 8초 · 따로 저장).
     * 앞에 두는 까닭: 정각의 「몇 시간 정리」가 방금 끝난 시간대의 마지막 10분까지 담게 하려고(뒤에 두면 정리가 50분까지의 값으로 나간다).
     * 받아 오기가 터지거나 멈춰도 판단은 그대로 한다 — 10초를 넘기면 기다리지 않고 넘어간다(없으면 답을 끝까지 안 주는 서버 하나가 감시를 통째로 멈춘다). 받아 온 자료는 판단에 쓰이지 않는다.
     * [연계] ← worker.mjs scheduled / → probe · pull · judge
     */
    async tick() {
        const obs = await probe(this.env.TARGET, 20000, this.fetch);
        let timer;
        try { await Promise.race([this.pull(obs), new Promise((done) => { timer = setTimeout(done, this.pullLimitMs); })]); }
        catch (e) { /* 분석용 자료를 못 받은 것이 감시를 멈추게 하지 않는다(못 받은 까닭은 pull 이 저장 칸에 적는다) */ }
        finally { clearTimeout(timer); }
        return this.judge(obs);
    }

    /** tick 의 뒤 토막 — 줄을 서서 판단하고 할 일을 하고 저장한다. @param {{ok:boolean,ms:number,started?:string}} obs 방금 잰 값 [연계] ← tick / → logic.step · report.briefs · gradeLine · run · reconcile · afterwards */
    judge(obs) {
        return this.exclusive(async () => {
            const cfg = config(this.env), s = await this.load(), now = this.now(), acts = step(s, obs, now, cfg);
            for (const a of acts) if (a.daily) a.body += await this.gradeLine(s);
            let srv;
            try { srv = await this.st.get('srv'); } catch (e) { /* 분석용 칸을 못 읽어도 경고·전환은 그대로 한다(정리 문장에서 접속·요청만 빠진다) */ }
            briefs(s, acts, now, cfg, srv);   // 정기 브리핑(어제 정리 · 몇 시간 정리 · 한 주 정리)을 설정대로 보탠다. 서버가 알려 준 접속·요청이 있으면 한 구절 붙는다
            this.scaledNow = false;
            await this.run(s, acts, now, cfg);
            if (!this.scaledNow) await this.reconcile(s, now, cfg);   // 방금 등급을 바꾼 분에는 맞춰 보지 않는다 — Fly 가 아직 반영 중일 수 있어서(다음 분에 본다)
            await this.afterwards(s, now, cfg);
            await this.st.put('state', s);
        });
    }

    /**
     * 10분에 한 번, 우리 앱 서버에서 「접속 수 · 요청 수 · 보낸 알림」 요약을 받아 와 저장 칸 'srv' 에 쌓는다(분석·브리핑용).
     * 서버 응답이 방금 나빴으면(느림·무응답) 받아 오지 않는다 — 힘든 서버에 일을 더 얹지 않는다. 그 사실과 못 받은 까닭은 저장 칸에 적어 화면에 보인다.
     * 감시자가 보내는 요청에는 User-Agent 'seagnal-watchdog' 를 단다 — 서버가 요청 수를 셀 때 감시자 자신의 요청을 빼게(services/slow_request_log.js).
     * 요청에는 내 열쇠로 만든 서명을 싣는다(서버가 /api/pubkey 로 내 공개 열쇠를 받아 확인한다 — 나눠 갖는 비밀 값이 없다).
     * 예: 13:10 의 첫 확인 때 → GET https://<서버>/api/watchdog/summary → srv.hours['2026-12-15T13'] = { v:40, r:300, q:1, m:10 }
     * @param {{ok:boolean,ms:number}} obs 방금 잰 값 @returns {Promise<void>}
     * [연계] ← tick / → traffic.due · traffic.absorb · push.signLink
     */
    async pull(obs) {
        const now = this.now(), srv = { ...emptySrv(), ...(await this.st.get('srv')) };
        if (!due(srv, now)) return;
        const path = '/api/watchdog/summary';
        if (!obs.ok || obs.ms > config(this.env).SLOW_MS) {
            // 이 10분 칸은 「물어봤다」로 치지 않는다 — 다음 분에 응답이 정상이면 바로 받는다(붐벼서 느려진 바로 그때의 값을 정각 정리가 빠뜨리지 않게)
            const err = '서버 응답이 느리거나 없어 받아 오지 않았습니다';
            if (srv.err !== err) await this.st.put('srv', { ...srv, err });
            return;
        }
        await this.st.put('srv', { ...srv, tried: now });   // 묻기 전에 「이 칸은 물어봤다」부터 적는다 — 도중에 멈추거나 뒤의 저장이 안 돼도 매분 다시 묻지 않게
        try {
            const r = await this.fetch(this.env.TARGET + path, { headers: { ...(await signLink(await this.keys(), now, 'GET', path)), 'User-Agent': 'seagnal-watchdog' }, signal: AbortSignal.timeout(8000) });
            if (r.status !== 200) {
                const why = await r.json().then((j) => j && j.error, () => '');
                throw new Error(r.status === 404 ? '서버에 이 기능이 아직 없거나 꺼져 있습니다(404)' : r.status === 403 ? `서버가 감시자의 서명을 확인하지 못했습니다(${{ time: '시각이 5분 넘게 다름', sig: '서명이 안 맞음', nokey: '서버가 감시자의 공개 열쇠를 받지 못함' }[why] || why || '403'})` : `서버 응답 ${r.status}`);
            }
            absorb(srv, await r.json(), now);
        } catch (e) { Object.assign(srv, { tried: now, err: String((e && e.message) || e).slice(0, 120) }); }
        await this.st.put('srv', srv);
    }

    /** 버튼 하나를 처리한다. @param {string} cmd approve·approve_alert·ignore·down·test·forget @returns {Promise<string>} 결과 문장 [연계] ← handle(/api/cmd · /api/act) → logic.command · run */
    cmd(cmd) {
        return this.exclusive(async () => {
            const cfg = config(this.env), s = await this.load(), now = this.now();
            let text;
            if (cmd === 'test') {
                try { const list = await machines(this.env, this.fetch); text = `Fly 연결 성공 — 머신 ${list.length}대, 지금 등급: ${list.map((m) => label(m.config.guest)).join(' / ')}`; }
                catch (e) { text = `Fly 연결 실패 — ${e.message}`; }
                note(s, now, `${text}`, cfg);
            } else if (cmd === 'forget') {   // 휴대폰을 잃어버렸거나 구독 주소가 샜을 때 — 구독 주소는 알림 버튼의 열쇠라 지울 길이 있어야 한다
                await this.st.put('subs', []);
                text = '알림 받는 휴대폰을 모두 지웠습니다. 다시 받으려면 [이 휴대폰에서 알림 켜기]를 눌러 주세요.';
                note(s, now, '알림 받는 휴대폰을 모두 지움', cfg);
            } else text = (await this.run(s, command(s, cmd, now, cfg), now, cfg)).join(' ');
            await this.afterwards(s, now, cfg);
            await this.st.put('state', s);
            return text;
        });
    }

    /**
     * 비밀번호 확인 — 같은 곳(IP)에서 5번 틀리면 그곳만 10분 잠근다.
     * 까닭: 감시자 주소가 공개 저장소의 작업 기록에 드러나므로 마구 넣어 보는 것을 막아야 한다. 전체를 잠그면 남이 틀려서 관리자가 못 들어온다.
     * ⚠주소를 바꿔 가며 넣어 보는 것은 이 잠금으로 못 막는다 — 진짜 방어는 비밀번호의 길이다(배포 작업이 16자 이상만 받는다).
     *   그래서 틀린 횟수를 날마다 세어 화면에 보여 준다(조용히 두드리는 것이 안 보이지 않게).
     * @param {Request} req @returns {Promise<Response|null>} 통과면 null
     * [연계] ← handle
     */
    async guard(req) {
        if (!this.env.WATCHDOG_PASSWORD) return json({ error: '감시자에 비밀번호가 아직 들어 있지 않습니다(안내서의 GitHub 금고 단계).' }, 503);
        const key = req.headers.get('X-Key');
        // 비밀번호를 아예 안 실은 요청은 세지 않는다 — 남의 웹페이지가 관리자 휴대폰에서 빈 요청 5번을 일으켜 관리자를 잠글 수 없게
        if (key === null) return json({ error: '비밀번호가 필요합니다.' }, 401);
        const ip = req.headers.get('CF-Connecting-IP') || '?', now = this.now(), L = (await this.st.get('locks')) || {}, ips = L.ips || (L.ips = {}), l = ips[ip] || { n: 0, until: 0 };
        if (now < l.until) return json({ error: '비밀번호를 여러 번 틀려 잠시 잠겼습니다. 10분 뒤 다시 해 주세요.' }, 429);
        if (same(key, this.env.WATCHDOG_PASSWORD)) { if (ips[ip]) { delete ips[ip]; await this.st.put('locks', L); } return null; }
        for (const k of Object.keys(ips)) if (ips[k].until && ips[k].until < now) delete ips[k];
        // 200곳을 넘으면 「아직 안 잠긴」 오래된 곳부터 버린다 — 잠긴 곳을 버리면 주소를 바꿔 가며 남의 잠금을 지울 수 있다
        const loose = Object.keys(ips).filter((k) => !ips[k].until);
        while (Object.keys(ips).length >= 200 && loose.length) delete ips[loose.shift()];
        ips[ip] = l.n + 1 >= 5 ? { n: 0, until: now + 10 * MIN } : { n: l.n + 1, until: 0 };
        const day = kst(now).day;
        if (L.day !== day) Object.assign(L, { day, n: 0 });
        L.n++;
        await this.st.put('locks', L);
        return json({ error: '비밀번호가 맞지 않습니다.' }, 401);
    }

    /**
     * /api/ 요청 하나에 답한다.
     * 예: POST /api/cmd {cmd:'test'} (X-Key 맞음) → { text:'Fly 연결 성공 — 머신 1대, 지금 등급: 공유형 CPU 8개 · 2048MB' }
     * @param {Request} req @returns {Promise<Response>}
     * [연계] ← worker.mjs / → guard · cmd · notify · logic.view
     */
    async handle(req) {
        const url = new URL(req.url), path = url.pathname, body = await readJson(req);
        if (!body) return json({ error: '요청이 너무 큽니다.' }, 413);
        // 알림을 받은 휴대폰(sw.js)이 쓰는 두 길 — 비밀번호 대신 그 휴대폰의 구독 주소가 맞아야 한다(주소는 본문에 싣는다)
        if (path === '/api/notice' || path === '/api/act') {
            const subs = (await this.st.get('subs')) || [];
            if (req.method !== 'POST' || !body.e || !subs.some((x) => x.endpoint === body.e)) return json({ error: '등록되지 않은 휴대폰입니다.' }, 403);
            if (path === '/api/notice') {
                // 그 휴대폰이 아직 안 가져간 알림만 준다(여러 건이 한꺼번에 와도 하나씩 다 뜨게). 새 것이 없으면 마지막 것을 다시 준다 — 신호를 받으면 무엇이든 띄워야 한다.
                const list = (await this.st.get('notices')) || [], me = subs.find((x) => x.endpoint === body.e), unseen = list.filter((n) => n.id > (me.seen || 0)), fresh = unseen.slice(-5);
                // 한 번에 5건까지만 띄우되, 허가를 묻는 경고는 다른 알림(문의 등)에 밀려 빠지지 않게 한다
                const ask = unseen.filter((n) => n.ask).pop();
                if (ask && !fresh.includes(ask)) fresh[0] = ask;
                if (fresh.length) { me.seen = unseen[unseen.length - 1].id; await this.st.put('subs', subs); }
                return json({ items: fresh.length ? fresh : list.slice(-1) });
            }
            // 알림의 [올리기]는 「그 경고가 아직 살아 있을 때」만 듣는다 — 몇 시간 뒤 묵은 알림을 눌러 서버가 올라가면 안 된다
            return json({ text: await this.cmd({ approve: 'approve_alert', ignore: 'ignore' }[body.cmd] || '') });
        }
        // 우리 앱 서버가 「관리자 앱에 알림을 띄워 달라」고 부탁하는 길(1:1 문의 도착 · 예약 세션 보고 등). 서버와 나눠 가진 열쇠가 맞아야 한다.
        if (path === '/api/push') {
            // 열쇠가 없거나 32자보다 짧으면 이 길은 닫혀 있다(잠금이 없는 길이라 열쇠 길이가 방어의 전부다)
            const pk = this.env.WATCHDOG_PUSH_KEY || '';
            if (req.method !== 'POST' || pk.length < 32 || !same(req.headers.get('X-Push-Key') || '', pk)) return json({ error: '열쇠가 맞지 않습니다.' }, 403);
            // 눌렀을 때 열 주소는 우리 앱 서버나 감시자 자신만 — 열쇠가 새도 알림으로 엉뚱한 사이트를 열게 할 수 없게
            const mine = (u) => { try { const o = new URL(u).origin; return o === url.origin || o === new URL(this.env.TARGET).origin; } catch (e) { return false; } };
            const title = String(body.title || '').slice(0, 80), text = String(body.body || '').slice(0, 300), open = mine(body.open) ? String(body.open).slice(0, 500) : '';
            if (!title) return json({ error: '제목이 없습니다.' }, 400);
            return this.exclusive(async () => {
                const s = await this.load();
                await this.notify(s, { title, body: text, open }, this.now());
                await this.st.put('state', s);
                return json({ ok: true });
            });
        }
        // 내 공개 열쇠 — 우리 앱 서버가 내 서명을 확인하려고 받아 간다. 공개 열쇠는 비밀이 아니다(휴대폰이 알림을 구독할 때도 같은 값을 쓴다)
        if (path === '/api/pubkey' && req.method === 'GET') return json({ key: (await this.keys()).publicKey });
        const denied = await this.guard(req);
        if (denied) return denied;
        if ((await this.st.get('self')) !== url.origin) await this.st.put('self', url.origin);   // 알림 서명의 연락처 칸에 쓸 내 주소
        if (path === '/api/state') {
            const L = (await this.st.get('locks')) || {};
            return json({ ...view(await this.load(), this.now(), config(this.env)), target: this.env.TARGET, vapid: (await this.keys()).publicKey, devices: ((await this.st.get('subs')) || []).length, badKeys: L.day === kst(this.now()).day ? L.n : 0, srv: srvView({ ...emptySrv(), ...(await this.st.get('srv')) }, this.now()) });
        }
        // 분석·브리핑·기록 탭의 자료(8일치라 크다) — 그 탭을 열었을 때만 받아 간다
        // sent = 감시자가 최근에 보낸 알림(새것부터 20건까지) — 잘 나간 알림도 화면에서 확인할 수 있게(「조용한 것」이 「안 보낸 것」인지 「보냈는데 못 본 것」인지 가른다)
        if (path === '/api/report') {
            const sent = ((await this.st.get('notices')) || []).map((n) => ({ at: kst(n.at).hm, title: n.title, body: n.body, miss: !!n.miss })).reverse();
            return json({ ...report(await this.load(), this.now(), config(this.env), await this.st.get('srv')), sent });
        }
        if (path === '/api/prefs' && req.method === 'POST') {
            return this.exclusive(async () => {
                const s = await this.load(), now = this.now(), { changed, text } = setPrefs(s, body, now);
                if (!changed) return json({ ok: true, prefs: s.prefs, text: '바뀐 것이 없습니다.' });   // 기록도 남기지 않는다 — 같은 값을 여러 번 보내 기록 200줄을 밀어내지 않게
                note(s, now, `브리핑 설정 바꿈 — 정리 브리핑 ${text} · 일이 끝난 뒤 보고 ${s.prefs.after ? '켬' : '끔'} · 서버 다시 시작 알림 ${s.prefs.boot ? '켬' : '끔'}`, config(this.env));
                await this.st.put('state', s);
                return json({ ok: true, prefs: s.prefs, text: `저장했습니다 — 정리 브리핑 ${text} · 일이 끝난 뒤 보고 ${s.prefs.after ? '켬' : '끔'} · 서버 다시 시작 알림 ${s.prefs.boot ? '켬' : '끔'}` });
            });
        }
        if (path === '/api/cmd' && req.method === 'POST') return json({ text: await this.cmd(['approve', 'ignore', 'down', 'test', 'forget'].includes(body.cmd) ? body.cmd : '') });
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
