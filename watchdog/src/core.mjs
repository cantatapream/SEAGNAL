/**
 * ============================================================================
 * 파일명: watchdog/src/core.mjs
 * 역할  : 서버 바깥 감시자의 몸통. ①1분마다 우리 앱 서버를 재고 ②판단(logic.mjs)이 시키는 대로 알림을 보내고
 *         Fly 등급을 바꾸며 ③관리자 앱 화면(public/)과 알림 버튼의 요청에 답한다.
 *         저장소와 통신(fetch)을 바깥에서 넣어 주게 만들어, 검사가 가짜 저장소·가짜 통신으로 그대로 돌린다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : src/logic.mjs(판단) · src/report.mjs(정리 문장·정기 브리핑·「살펴볼 것」·알림 종류 묶음) · src/traffic.mjs(서버가 알려 준 접속·요청 쌓기) · src/probe.mjs(재기·설정값) · src/push.mjs(알림 신호·서버용 서명) · src/fly.mjs(등급 읽기·바꾸기)
 *  - 서버 API      : 내가 내는 것 — GET /api/state · GET /api/report · GET /api/mins · GET /api/smin · POST /api/cmd · POST /api/prefs · POST /api/subscribe (머리말 X-Key 에 비밀번호)
 *                                   (/api/cmd 의 ping = 시험 알림 · approve·hold 에 올려 둘 시간 hold — 2026-12-16 고른 기능 1단계)
 *                                   (3단계 2026-12-16: /api/state 에 checks(감시 항목 8가지) · looks 에 서버 항목 · /api/report 에 roll·srvHours·screen·boot·apps·disk·gaps·warn·briefs)
 *                                   GET /api/pubkey (누구나 — 내 공개 열쇠. 우리 앱 서버가 내 서명을 확인할 때 받아 간다)
 *                                   POST /api/notice · POST /api/act (알림을 받은 그 휴대폰만 — 구독 주소가 열쇠)
 *                                   POST /api/push (우리 앱 서버만 — 머리말 X-Sv-Time · X-Sv-Sig 의 서버 서명. 문의 도착·예약 세션 보고 등 서버의 관리자 알림을 관리자 앱 알림으로
 *                                                   — 본문 kind(묶음)·urgent(급함)로 「목록에만」을 가른다(report.mjs KINDS)
 *                                                   — 보내는 쪽은 local_server/services/watchdog_push.js)
 *                    내가 부르는 것 — GET <우리 앱 서버>/api/watchdog/summary (10분마다, 서명을 실어 — local_server/routes/watchdog_link.js)
 *                                   GET <우리 앱 서버>/api/watchdog/pubkey (서버의 공개 열쇠 — /api/push 의 서명이 갖고 있는 열쇠로 안 맞을 때만, 5분에 한 번까지)
 *  - 마크업        : watchdog/public/index.html(관리자 앱 화면) · public/sw.js(알림 받기)
 *  - 나를 쓰는 곳  : watchdog/src/worker.mjs(Cloudflare 가 부른다) · local_server/scripts/test_watchdog_core.js
 * [로드 순서] ES 모듈. 앱(index2.html)과 무관.
 * [저장 칸] state(상태) · srv(서버가 알려 준 값) · sh:<한국 날짜>(서버가 준 시간마다의 값 — 3단계, 하루 한 칸 · 9개 날짜) · 그 밖에 notices · subs · 1분 값 칸
 * [저장 순서] 등급을 바꾼 직후에 상태부터 저장하고 알림은 그 뒤에 보낸다 — 알림 보내기가 실패해도 「올렸다」는 사실을 잃어 매분 다시 올리지 않게.
 * [한 번에 하나씩] 상태를 읽고-고치고-저장하는 일(1분 확인 · 버튼)은 exclusive() 로 줄을 세운다.
 *   통신을 기다리는 사이 다른 요청이 끼어들 수 있어서다 — 줄을 안 세우면 「확인 도중 누른 허가」가 확인이 끝나며 덮여 사라진다.
 * ============================================================================
 */
import { initialState, step, command, scaled, restarted, view, note, kst, minKey, minAdd, BOOT_WHY } from './logic.mjs';
import { report, briefs, setPrefs, incidentReport, lookItems, applyLooks, prefsText, kindOf, KINDS, ALWAYS, checks } from './report.mjs';
import { config, probe } from './probe.mjs';
import { newKeys, send, signLink, serverKey, verifyPush } from './push.mjs';
import { emptySrv, due, absorb, srvView, relayView, gotView, sendingView, hourRows, mergeDay, minuteRows, mergeMinutes } from './traffic.mjs';
import { machines, setGuest, restart, label } from './fly.mjs';

const MIN = 60000;
const BODY_MAX = 4096;    // 요청 본문 한도(가장 긴 것이 푸시 구독 주소 수백 자) — 없으면 비밀번호도 없는 남이 수십 MB 를 보내 감시자를 죽일 수 있다
const PENDING_MIN = 10;   // 답을 못 받은 등급 변경 시도를 기억하는 시간 — 없으면 며칠 뒤 사람이 손으로 올린 것을 감시자가 제 것으로 알고 내린다
// 서버가 보낸 부탁(/api/push)의 서명에 적힌 시각이 내 시계와 이만큼 넘게 다르면 받지 않는다 — 없으면 한 번 엿본 요청을 언제까지나 다시 쓸 수 있다(서버 쪽 watchdog_link.js MAX_SKEW_MS 와 같은 값).
const SKEW_MS = 5 * MIN;
// 서버의 공개 열쇠를 다시 받아 오는 것은 이 간격에 한 번까지 — 없으면 틀린 서명을 퍼붓는 것만으로 감시자가 (느려져 있을 수도 있는) 우리 앱 서버를 계속 두드리게 된다.
const REFETCH_MS = 5 * MIN;
// 「휴대폰이 아직 안 가져간 알림」 줄의 길이 — 감시자 자신의 알림과 서버가 부탁한 알림을 따로 센다(각각 이만큼).
// 따로 세지 않으면: 서버 알림이 몰려올 때(자료 수집 실패가 연달아 등) 감시 경고가 줄에서 밀려나 휴대폰이 가져가기 전에 사라진다.
const NOTICE_KEEP = 20;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
/** 알림 줄을 줄인다. 예: 감시자 알림 3건 + 서버 알림 25건 → 감시자 알림 3건 + 서버 알림 새것 20건(차례는 그대로) @param {Array} list @returns {Array} [연계] ← notify */
function trim(list) {
    const cut = (srv) => { const a = list.filter((n) => !!n.srv === srv); return a.length > NOTICE_KEEP ? a[a.length - NOTICE_KEEP].id : 0; }, own = cut(false), ext = cut(true);
    return list.filter((n) => n.id >= (n.srv ? ext : own));
}
/**
 * 알림을 등록한 화면이 어떤 것이었는지 기록용 한 줄로 만든다. 휴대폰 안은 볼 수 없으니, 등록이 끊겼을 때 「어느 브라우저가 · 관리자 앱 안에서였나 · 화면은 알림 권한을 뭐라고 봤나」를 기록으로 본다
 * (2026-12-15 밤: 관리자 앱(APK)에서 켤 때마다 「한 번 보내면 410」이 되풀이됐는데 어디서 끊기는지 볼 길이 없어 추정이 두 번 틀렸다).
 * 예: who('… SamsungBrowser/26.0 Chrome/122 …', { app: true, perm: 'granted', push: 'granted' }) → '삼성 인터넷 26 · 관리자 앱 안 · 화면이 본 알림 권한 허용(푸시 허용)'
 * @param {string} ua 요청 머리말 User-Agent @param {{app?:boolean,alone?:boolean,perm?:string,push?:string}} d 화면이 보낸 것(public/index.html notifyDiag) @returns {string} [연계] ← handle(/api/subscribe)
 */
const PERM = { granted: '허용', denied: '거부', default: '묻기 전', prompt: '묻기 전' };
function who(ua, d) {
    const hit = [['SamsungBrowser', '삼성 인터넷'], ['EdgA', '엣지'], ['Whale', '네이버 웨일'], ['OPR', '오페라'], ['Firefox', '파이어폭스'], ['Chrome', '크롬']]
        .map(([k, n]) => { const m = new RegExp(k + '/(\\d+)').exec(ua || ''); return m && `${n} ${m[1]}`; }).find(Boolean) || '알 수 없는 브라우저';
    return `${hit} · ${d.app ? '관리자 앱 안' : d.alone ? '주소창 없는 화면' : '브라우저 화면'} · 화면이 본 알림 권한 ${PERM[d.perm] || '?'}(푸시 ${PERM[d.push] || '?'})`;
}
/**
 * 요청 본문을 글자 그대로 BODY_MAX 까지만 읽는다(서버 서명은 본문 글자 그대로에 대한 것이라 JSON 으로 바꾸기 전의 글자가 필요하다).
 * 예: await readText(req) → '{"cmd":"test"}' · POST 가 아니면 '' · 너무 크면 null
 * @param {Request} req @returns {Promise<string|null>} [연계] ← handle
 */
async function readText(req) {
    if (req.method !== 'POST' || !req.body) return '';
    if (Number(req.headers.get('Content-Length') || 0) > BODY_MAX) return null;
    const reader = req.body.getReader(), dec = new TextDecoder(); let text = '', n = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if ((n += value.length) > BODY_MAX) { await reader.cancel(); return null; }
        text += dec.decode(value, { stream: true });
    }
    return text;
}
/** 본문 글자를 JSON 으로 읽는다. 예: parse('{"cmd":"test"}') → { cmd:'test' } · 비었거나 JSON 이 아니면 {} @param {string} text @returns {object} [연계] ← handle */
function parse(text) { try { const o = JSON.parse(text); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
/**
 * Fly 에 물어본 결과를 상태 s.fly 에 적는다 — 「살펴볼 것」의 「등급을 바꿀 수 없음 · Fly 열쇠 문제」와 설정의 Fly 연결 줄이 이것을 본다(따로 저장하지 않는다 — 상태와 함께 저장된다).
 * key = 열쇠가 없거나 Fly 가 받아 주지 않았다(401·403). 다른 실패(Fly 가 답을 안 줌 · 500 등)는 열쇠 문제로 치지 않는다.
 * odd = 감시자가 올리지 않았는데 전용 CPU 다 — 등급을 읽은 곳만 넘긴다(넘기지 않으면 앞의 값을 그대로 둔다).
 * seen = 마지막으로 Fly 에서 읽은 서버 상태 { at, state(started · stopped 등 Fly 가 준 글자 그대로), kind(cpu_kind) } — 고른 기능 라-3 「서버 켜져 있음 · 기본 등급」.
 *   Fly 를 더 자주 부르지 않는다 — 이미 부르는 때(reconcile · 9시 gradeLine · [Fly 연결 시험] · 등급 바꾸기 · 다시 시작)에 받은 값을 버리지 않고 적을 뿐이다. 이번에 못 읽었으면 앞의 seen 을 그대로 둔다(「확인 못 함 · 마지막으로 읽은 것」).
 * 예: flyMark(s, now, false, 'Fly 응답 401 — unauthorized') → s.fly = { at, ok:false, key:true, odd:false, text:'Fly 응답 401 — unauthorized', seen:(앞의 것) }
 *     flyMark(s, now, true, '지금 등급 …', undefined, { state:'started', config:{ guest:{ cpu_kind:'shared' } } }) → s.fly.seen = { at:now, state:'started', kind:'shared' }
 * @param {object} s @param {number} now @param {boolean} ok @param {string} text @param {boolean} [odd] @param {object} [m] 이번에 읽은 첫 머신(Fly 목록의 한 줄) 또는 { state, kind }
 * [연계] ← Core.run · cmd('test') · gradeLine · reconcile / → report.lookItems · /api/state(fly) · public/index.html flyLine
 */
const KEY_BAD = /열쇠가 감시자에 들어 있지 않습니다|Fly 응답 40[13]\b/;
function flyMark(s, now, ok, text, odd, m) {
    const seen = m && (m.state || m.config) ? { at: now, state: String(m.state || ''), kind: String((m.config && m.config.guest && m.config.guest.cpu_kind) || m.kind || '') } : (s.fly && s.fly.seen) || null;
    s.fly = { at: now, ok, key: !ok && KEY_BAD.test(String(text)), odd: odd === undefined ? !!(s.fly && s.fly.odd) : !!odd, text: String(text).slice(0, 160), seen };
}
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
        this.pullLimitMs = deps.pullLimitMs || 10000;   // 받아 오기를 기다려 주는 가장 긴 시간(검사가 짧게 바꿔 넣는다)
        this.queue = Promise.resolve();
        this.relays = Promise.resolve();   // 서버가 부탁한 알림(/api/push)이 한 건씩 차례로 큰 줄(queue)에 서게 하는 작은 줄 — handle 의 /api/push 참조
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
            if (a.t === 'restart') {   // [서버 다시 시작](고른 기능 3-1) — 받아 줬으면 판정 쉼·자동 올림 미룸을 걸고 상태부터 저장한다(머리말 [저장 순서])
                this.scaledNow = true;   // 이 분에는 Fly 의 등급을 맞춰 보지 않는다(reconcile) — 방금 요청했다
                const res = await restart(this.env, this.fetch);
                flyMark(s, now, res.ok, res.ok ? '다시 시작 요청을 받아 줌' : res.error || '까닭 모름', undefined, res.state ? { state: res.state, kind: s.fly && s.fly.seen ? s.fly.seen.kind : '' } : undefined);
                const next = restarted(s, res, now, cfg);
                await this.st.put('state', s);
                replies.push(...await this.run(s, next, now, cfg));
            }
            if (a.t === 'push') { replies.push(a.body); await this.notify(s, a, now); }
            if (a.t === 'scale') {
                this.scaledNow = true;
                const res = await setGuest(this.env, a.dir === 'up' ? this.upGuest() : this.downGuest(s), this.fetch);
                flyMark(s, now, res.ok, res.ok ? `등급 ${a.dir === 'up' ? '올리기' : '내리기'} 요청을 받아 줌` : res.error || '까닭 모름', res.ok && res.same && a.dir === 'up' && s.phase !== 'up' ? true : undefined);
                if (res.ok && res.same && a.dir === 'up') {
                    // 올리려고 보니 이미 전용이다 = 감시자가 올린 것이 아니다(사람이 손으로 올려 둔 것 — 2026-12-14 처럼). 건드리지 않고, 나중에 내리지도 않는다.
                    if (s.phase === 'alerted') Object.assign(s, { phase: 'ignored', ignoredAt: now });
                    const text = '서버가 이미 전용 CPU 입니다(감시자가 올린 것이 아닙니다). 등급은 그대로 두었고 감시자가 자동으로 내리지도 않습니다. 전용 CPU 인데도 느리면 CPU 가 원인이 아닐 수 있으니 직접 확인이 필요합니다.';
                    note(s, now, '올리려 했으나 이미 전용 CPU — 등급을 바꾸지 않음', cfg);
                    replies.push(text);
                    if (a.by === 'auto') await this.notify(s, { title: '이미 전용 CPU', body: text, slot: 'alert' }, now);
                    continue;
                }
                if (res.ok) s.fly.odd = false;   // 감시자가 방금 등급을 바꿨다 — 「감시자가 올리지 않았는데 전용」은 더는 아니다(바로 위의 이미 전용인 경우는 continue 로 지나간다)
                const next = scaled(s, a.dir, res, now, cfg, a.by, a.hold);
                await this.st.put('state', s);   // 등급이 바뀐 사실부터 저장한다(머리말 [저장 순서])
                replies.push(...await this.run(s, next, now, cfg));
            }
        }
        return replies;
    }

    /**
     * 알림 한 건을 「아직 안 가져간 알림」 줄에 세우고, 등록된 휴대폰마다 깨우는 신호를 보낸다. 받은 휴대폰이 없으면 기록에 남긴다(조용히 삼키지 않는다).
     * 「목록에만」인 알림은 줄에 only 로 남기고 휴대폰을 깨우지 않는다(고른 기능 4-21) — 브리핑 탭 「감시자가 최근 보낸 알림」에 「목록에만」으로 보인다.
     *   목록에만이 되는 때: a.only(별일 없는 정리 — report.applyLooks · 서버 알림 묶음 — /api/push) · 일 정리(kind 'after')를 설정에서 끔 · 서버 다시 시작(kind 'boot')을 설정에서 끔
     * @param {object} s @param {{title:string,body:string,ask?:boolean,open?:string,srv?:boolean,slot?:string,quiet?:boolean,only?:boolean,kind?:string,test?:boolean}} a
     *   open=눌렀을 때 열 주소(없으면 감시 화면) · srv=우리 앱 서버가 부탁한 알림(줄에서 따로 센다) · slot=알림 자리(sw.js 의 tag — 같은 자리는 한 장) · quiet=소리 없이 바꿈 · test=시험 알림
     * @param {number} now
     * [연계] ← run · reapply · subscribe · 바깥 알림(/api/push) / → push.send · public/sw.js 가 POST /api/notice 로 글을 받아 간다
     */
    async notify(s, a, now) {
        const cfg = config(this.env);
        try {
            const list = (await this.st.get('notices')) || [], id = (list.length ? list[list.length - 1].id : 0) + 1;
            const only = !!a.only || (a.kind === 'after' && !s.prefs.after) || (a.kind === 'boot' && !s.prefs.boot) || (a.kind === 'deploy' && s.prefs.deploy === false);
            // ref = 경고 알림이 가리키는 경고(알림창 [그냥 두기]가 그 경고일 때만 듣게) · down = 알림창 [원래 등급으로 내리기]가 가리키는 올림(올린 때) — sw.js 가 단추와 누른 뒤의 길에 쓴다(고른 기능 2단계)
            list.push({ id, title: a.title, body: a.body, ask: !!a.ask, open: a.open || '', at: now, ...(a.srv ? { srv: 1 } : {}), ...(a.slot ? { slot: a.slot } : {}), ...(a.quiet ? { quiet: 1 } : {}), ...(only ? { only: 1 } : {}), ...(a.test ? { test: 1 } : {}),
                ...(a.ref ? { ref: a.ref } : {}), ...(a.down ? { down: a.down } : {}) });
            await this.st.put('notices', trim(list));   // 휴대폰이 아직 안 가져간 알림을 잠깐 들고 있는 줄 — 감시자 알림 20건 + 서버가 부탁한 알림 20건(trim)
            if (only) return undefined;   // 목록에만 — 휴대폰을 깨우지 않는다(받은 휴대폰 없음으로 적지도 않는다: 보내려 하지 않았다)
            const subs = (await this.st.get('subs')) || [], keys = await this.keys(), self = (await this.st.get('self')) || 'https://seagnal-watchdog.workers.dev';
            const res = await Promise.all(subs.map((sub) => send(sub, keys, self, now, this.fetch)));
            // 보내는 사이에 휴대폰이 글을 받아 가며(/api/notice) 등록 줄을 고쳤을 수 있다 → 다시 읽어 그 위에 고친다(옛 줄을 덮어쓰면 「어디까지 가져갔나」가 되돌아가 같은 알림이 또 뜬다)
            const gone = subs.filter((_, i) => res[i].gone), cur = (await this.st.get('subs')) || [], keep = cur.filter((x) => !gone.some((g) => g.endpoint === x.endpoint));
            // 등록마다 「신호를 몇 번 보냈나」를 센다 — 휴대폰이 글을 받으러 온 횟수(got, /api/notice)와 견줘 「신호가 휴대폰의 알림 띄우는 부분(sw.js)까지 갔나」를 본다
            keep.forEach((x) => { const i = subs.findIndex((y) => y.endpoint === x.endpoint); if (i >= 0 && res[i].ok) x.sent = (x.sent || 0) + 1; });
            if (gone.length || keep.some((x) => x.sent)) await this.st.put('subs', keep);
            if (gone.length) {
                // 등록이 지워진 것을 기록에 남긴다(조용히 지우면 「왜 알림이 끊겼나」를 뒤에 알 길이 없다 — 2026-12-15 22:55 등록이 사라졌는데 까닭을 못 봤다).
                // 그 등록이 어떤 화면에서 만들어졌고(who) 그 뒤 무슨 일이 있었는지를 같이 적는다 — 끊긴 까닭을 추정이 아니라 이 줄로 본다.
                // (그날 밤 「앱의 알림 허용이 꺼져 있어서」라고 적었으나, 허용을 켠 뒤에도 똑같이 끊겨 그것만이 까닭이 아님이 드러났다)
                const told = gone.map((g) => { const x = cur.find((y) => y.endpoint === g.endpoint) || g; return `${kst(x.at).hm} 에 등록(${x.by || '등록한 화면 모름'}) · 그 뒤 신호를 ${x.sent || 0}번 보냈고 휴대폰이 글을 받으러 온 것은 ${x.got || 0}번`; }).join(' / ');
                note(s, now, `알림 받는 휴대폰 등록 ${gone.length}개를 지움 — 푸시 회사가 「없는 등록」이라고 답함(응답 ${res.filter((r) => r.gone).map((r) => r.status).join('·')}). [${told}] 그 휴대폰에서 앱을 열면 스스로 다시 등록합니다`, cfg);
            }
            if (!res.some((r) => r.ok)) {
                // 서버가 부탁한 알림이 연달아 못 가는 동안에는 기록에 첫 줄만 남긴다(건마다의 표시는 아래 miss — 브리핑 탭 「최근 보낸 알림」에 다 보인다).
                // 없으면: 휴대폰이 못 받는 동안 서버 알림마다 한 줄씩 쌓여 기록 200줄(등급을 올리고 내린 줄이 여기 있다)을 밀어낸다(다른 눈의 검토 2026-12-15 1-1). 감시자 자신의 알림은 드물고 중요해 건마다 남긴다.
                const before = list.slice(0, -1).filter((n) => n.srv).pop();
                if (!(a.srv && before && before.miss)) note(s, now, `⚠알림 「${a.title}」을 받은 휴대폰이 없음 (등록 ${keep.length}대) — 관리자 앱에서 [알림 켜기]를 눌러 주세요${a.srv ? ' · 서버 알림이 이어서 못 가는 동안에는 이 줄 하나만 남깁니다' : ''}`, cfg);
                list[list.length - 1].miss = true;   // 브리핑 탭 「최근 보낸 알림」에 「받은 휴대폰 없음」으로 보이게 — 안 나간 알림이 나간 것처럼 남지 않게
                await this.st.put('notices', trim(list));
            }
            return res.filter((r) => r.ok).length;   // 신호가 닿은 휴대폰 수(/api/push 가 서버에 돌려준다)
        } catch (e) { note(s, now, `⚠알림 「${a.title}」 보내기 실패 — ${e && e.message || e}`, cfg); return 0; }   // 알림이 안 나가도 판단·등급 변경은 이어 간다
    }

    /**
     * 감시자가 아는 상태와 Fly 의 실제 등급이 어긋났으면 맞춘다. 세 경우다.
     *  ① 전용 CPU 사용 중인데 등급이 되돌아가 있다 → 다시 올린다. fly.toml 의 [[vm]] 이 코드 배포 때마다 등급을 덮어쓰기 때문이다(2026-12-14 교훈).
     *     사용 시간·요금은 처음 올린 때부터 그대로 센다.
     *  ② 올리기 요청의 답을 못 받았는데(PENDING_MIN 안) 실제로는 올라가 있다 → 「전용 CPU 사용 중」으로 받아들인다(안 그러면 영영 안 내리고 요금도 안 센다).
     *  ③ 내리기 요청의 답을 못 받았는데 실제로는 내려가 있다 → 「내렸다」로 받아들인다(안 그러면 ①이 다시 올린다).
     * 읽은 머신 상태(켜짐·멈춤)는 버리지 않고 s.fly.seen 에 적는다(flyMark — 고른 기능 라-3). 손으로 다시 시작한 뒤에는 「Fly 에서 켜져 있음」을 볼 때까지(길어야 10분) 매분 읽는다 — 내린 직후와 같은 방식이다.
     * ①의 기록·알림은 까닭을 가려 적는다: 10분 안에 서버가 「새 버전 배포」로 다시 시작한 것을 봤으면 배포 때문이고(서버가 두 번 다시 시작한다 — 배포 한 번 · 다시 올림 한 번), 아니면 까닭을 모른다고 적는다.
     * @param {object} s @param {number} now @param {object} cfg
     * [연계] ← tick(그 분에 등급을 바꾸지 않았을 때만) / → fly.machines · fly.setGuest · logic.scaled · notify
     */
    async reconcile(s, now, cfg) {
        const live = (x) => x && now - x.at <= PENDING_MIN * MIN;
        if (!live(s.upTry)) s.upTry = null;
        if (!live(s.downTry)) s.downTry = null;
        // 이 분에 Fly 목록을 읽는 것은 한 번까지(앞에서 읽었으면 그것을 쓴다)
        let got;
        const read = async () => (got = got || (async () => { const m0 = (await machines(this.env, this.fetch))[0]; if (m0) flyMark(s, now, true, `지금 등급 ${label(m0.config.guest)}`, undefined, m0); if (m0 && s.rs && !s.rs.fail && !s.rs.live && m0.state === 'started') s.rs.live = now; return m0; })());
        // 내린 직후: Fly 에서 「원래 등급으로 내려갔나」를 읽어 진행 게이지에 적는다(logic.moveView). 본 것만 적는다 — 못 읽으면 다음 분에 다시 보고, 끝내 못 보면 logic.step 이 기록에 남긴다
        // 손으로 다시 시작한 직후: 「Fly 에서 켜져 있음」(logic.restartView 의 마지막 단계)을 볼 때까지 같은 방식으로 읽는다
        const mv = s.move, rs = s.rs;
        const moveDown = mv && mv.dir === 'down' && !mv.grade && !mv.closed && s.phase !== 'up', rsWait = rs && !rs.fail && !rs.live && !rs.closed;
        if ((moveDown || rsWait) && now >= s.graceUntil) {
            try { const g0 = (await read())?.config.guest; if (moveDown && g0 && g0.cpu_kind !== this.upGuest().cpu_kind) mv.grade = now; } catch (e) { flyMark(s, now, false, e && e.message || e); /* 다음 분에 다시 본다 */ }
        }
        if (s.phase === 'up' ? now < s.graceUntil : !s.upTry) return;
        let g;
        try { g = (await read())?.config.guest; }
        catch (e) {   // 못 읽은 것은 다음 분에 다시 본다. 전용 CPU 사용 중이면 10분에 한 번 기록에 남긴다 — 화면의 「사용 중」이 확인 못 한 값임을 알 수 있게
            flyMark(s, now, false, e && e.message || e);
            if (s.phase === 'up' && now - (s.readFailAt || 0) >= 10 * MIN) { s.readFailAt = now; note(s, now, `Fly 의 지금 등급을 읽지 못함 — ${e && e.message || e} (전용 CPU 사용 중으로 계속 셉니다)`, cfg); }
            return;
        }
        if (!g) return;
        const up = this.upGuest(), isUp = g.cpu_kind === up.cpu_kind;
        if (s.phase !== 'up') {   // ②
            if (!isUp) return;
            const tried = s.upTry;
            note(s, now, '올리기 요청의 답은 못 받았지만 Fly 에는 적용돼 있음 — 전용 CPU 사용 중으로 셈', cfg);
            await this.run(s, scaled(s, 'up', { ok: true, prevGuest: tried.prev }, now, cfg, tried.by, tried.hold), now, cfg);   // hold = 그때 고른 올려 둘 시간(같은 검토 M1 — 없으면 고른 시간이 사라졌다)
            s.upAt = tried.at;   // 요금은 요청한 때부터 센다
            if (s.move) Object.assign(s.move, { at: tried.at, grade: now });   // 진행 게이지도 요청한 때부터(그 사이에 본 「서버가 다시 켜짐」을 놓치지 않게) · 방금 Fly 에서 전용 CPU 를 읽었다
            return;
        }
        // 올린 뒤 Fly 에서 읽은 실제 등급을 진행 게이지의 마지막 단계에 적는다. 전용이 아니면(배포가 되돌렸다) 지운다 — 다시 올리지 못하는 동안 「✓ 확인」으로 남지 않게.
        // 지켜보는 10분이 끝난 뒤에 처음 봤으면 기록에도 남긴다(기록의 「확인하지 못한 것」 줄과 화면이 어긋나지 않게)
        if (mv && mv.dir === 'up') {
            if (isUp && !mv.grade) { mv.grade = now; if (mv.closed) note(s, now, 'Fly 에서 전용 CPU 확인 — 앞서 확인하지 못했던 것을 지금 봄', cfg); }
            if (!isUp) mv.grade = 0;
        }
        if (isUp) return;
        if (s.downTry) {   // ③
            const triedAt = s.downTry.at;
            note(s, now, '내리기 요청의 답은 못 받았지만 Fly 에는 적용돼 있음', cfg);
            await this.run(s, scaled(s, 'down', { ok: true }, now, cfg, s.downTry.by), now, cfg);
            if (s.move) Object.assign(s.move, { at: triedAt, grade: now });   // 방금 Fly 에서 내려간 것을 읽었다
            return;
        }
        const res = await setGuest(this.env, up, this.fetch);   // ①
        if (res.ok) {
            s.graceUntil = now + cfg.GRACE_MIN * MIN; s.reapplyFailAt = 0;
            s.goodSince = 0;   // 서버가 방금 공유형으로 돌았고 또 한 번 다시 켜진다 — 「연속 정상」을 처음부터 센다. 없으면 쉬는 3분 뒤 옛 값으로 곧바로 내려 3분 사이에 재시작이 세 번 난다(별도 검토 「중간 2」)
            // 까닭(고른 기능 4-24): 10분 안에 「새 버전 배포」로 다시 시작한 것을 봤으면 배포가 fly.toml 의 등급으로 되돌린 것이다 — 그때는 서버가 두 번 다시 시작한다(배포 · 다시 올림).
            // 못 봤으면 까닭을 지어내지 않는다(손으로 `fly scale` 했거나, 배포를 감시자가 아직 못 봤을 수 있다)
            const dep = (s.boots || []).filter((at) => now - at <= 10 * MIN && (s.bootWhy || {})[at] === 'deploy').pop();
            const why = dep ? `${kst(dep).hm.slice(6)} ${BOOT_WHY.deploy}가 fly.toml 의 등급으로 되돌림 — 서버가 배포로 한 번, 다시 올리며 한 번 다시 시작합니다` : '까닭은 모릅니다(새 버전 배포나 손으로 바꾼 것일 수 있습니다)';
            note(s, now, `서버 등급이 ${label(g)}(으)로 되돌아가 있어 다시 전용 CPU 로 올림 — ${why}`, cfg);
            await this.st.put('state', s);
            await this.notify(s, { title: '등급이 되돌아가 다시 올림', body: `전용 CPU 사용 중인데 서버 등급이 ${label(g)}(으)로 바뀌어 있어 다시 올렸습니다. ${why}. 내리려면 앱의 [원래대로 내리기]를 눌러 주세요.`, slot: 'cpu' }, now);
        } else if (now - (s.reapplyFailAt || 0) >= 10 * MIN) {   // 실패가 이어져도 10분에 한 번만 알린다 — 없으면 매분 같은 알림이 온다
            s.reapplyFailAt = now;
            note(s, now, `서버 등급이 ${label(g)}(으)로 되돌아가 있는데 다시 올리지 못함 — ${res.error}`, cfg);
            await this.notify(s, { title: '등급이 되돌아감', body: `전용 CPU 사용 중인데 서버 등급이 ${label(g)}(으)로 바뀌어 있고, 다시 올리지 못했습니다: ${res.error}`, slot: 'cpu' }, now);
        }
    }

    /**
     * 매일 「감시 정상」 알림에 붙일 Fly 실제 등급 한 줄. 감시자가 올리지 않았는데 전용이면 경고를 단다
     * (감시자는 평소에 Fly 등급을 보지 않으므로, 손으로 올려 두고 잊은 것을 하루 한 번은 드러낸다).
     * 예: ' · Fly 등급: 공유형 CPU 8개 · 2048MB'
     * 읽은 결과는 s.fly 에 적는다(flyMark — 「살펴볼 것」).
     * @param {object} s @param {number} now @returns {Promise<string>} [연계] ← judge / → fly.machines · flyMark
     */
    async gradeLine(s, now) {
        try {
            const m0 = (await machines(this.env, this.fetch))[0], g = m0 && m0.config.guest;
            const odd = g && s.phase !== 'up' && g.cpu_kind === this.upGuest().cpu_kind;
            flyMark(s, now, true, `지금 등급 ${label(g)}`, !!odd, m0);   // odd 는 「살펴볼 것」의 「감시자가 올리지 않았는데 전용 CPU」 — 다음 9시까지(또는 다른 곳에서 등급을 다시 읽을 때까지) 남는다
            return ` · Fly 등급: ${label(g)}${odd ? ' ⚠감시자가 올린 것이 아닌데 전용 CPU 입니다. 자동으로 내리지 않으니 요금을 확인해 주세요.' : ''}`;
        } catch (e) { flyMark(s, now, false, e && e.message || e); return ` · Fly 등급을 읽지 못했습니다(${e && e.message || e})`; }
    }

    /**
     * 방금 끝난 「일」(경고부터 정상까지 · 올렸다 내릴 때까지)이 있으면 「일 정리」 알림을 한 번 보낸다(설정에서 「목록에만」으로 돌릴 수 있다).
     * 예: 내린 직후 → 알림 「일 정리」 '12/15 13:00 ~ 14:40 · 응답 장애 — 1시간 40분 동안 이어졌습니다. … 순서는 앱의 [브리핑]에 있습니다.'
     * @param {object} s @param {number} now @param {object} cfg
     * [연계] ← tick · cmd(저장 직전) / → report.incidentReport · notify
     */
    async afterwards(s, now, cfg) {
        for (const inc of s.incidents) {
            if (inc.told) continue;
            inc.told = 1;
            // 설정에서 끈 경우(prefs.after false)에도 만든다 — 울리지 않고 목록에만 남는다(notify 가 kind 로 가른다). 경고 자리(alert)에 소리 없이 둔다 — 풀린 경고 한 장이 정리로 바뀐다(시안 notif_BadDay ③)
            const r = incidentReport(s, inc, now, cfg);
            await this.notify(s, { title: '일 정리', open: '/#brief', body: `${r.title} — ${r.summary} 순서는 앱의 [브리핑]에 있습니다.`, slot: 'alert', quiet: true, kind: 'after' }, now);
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
            for (const a of acts) if (a.daily) a.body += await this.gradeLine(s, now);
            let srv;
            try { srv = await this.st.get('srv'); } catch (e) { /* 분석용 칸을 못 읽어도 경고·전환은 그대로 한다(정리 문장에서 접속·요청만 빠진다) */ }
            briefs(s, acts, now, cfg, srv);   // 정기 브리핑(어제 정리 · 몇 시간 정리 · 한 주 정리)을 설정대로 보탠다. 서버가 알려 준 접속·요청이 있으면 한 구절 붙는다
            // 「살펴볼 것」 — 9시 알림이나 정리 브리핑이 있는 분에만 센다(알림 받는 휴대폰 수를 읽는 저장소 읽기가 하루 몇 번으로 그치게 — 매분 읽지 않는다)
            if (acts.some((a) => a.daily || a.slot === 'brief')) {
                let devices;
                try { devices = ((await this.st.get('subs')) || []).length; } catch (e) { /* 모르면 「휴대폰 없음」 항목은 건너뛴다 */ }
                applyLooks(acts, lookItems(s, srv, now, cfg, { devices }), s);
            }
            this.scaledNow = false;
            await this.run(s, acts, now, cfg);
            if (!this.scaledNow) await this.reconcile(s, now, cfg);   // 방금 등급을 바꾼 분에는 맞춰 보지 않는다 — Fly 가 아직 반영 중일 수 있어서(다음 분에 본다)
            await this.afterwards(s, now, cfg);
            await this.st.put('state', s);
            await this.keepMin(obs, now, cfg);
        });
    }

    /**
     * 방금 잰 값을 1분 값 저장 칸(한 시간에 한 칸, 'm:<시>')에 보탠다 — 홈 그래프의 6시간·24시간 보기용이다. 경고·전환 판단에는 쓰지 않는다.
     * 상태를 저장한 뒤에 한다(이 칸을 못 써도 감시는 그대로 돈다 — 못 쓴 분은 그래프에서 빈 곳으로 보인다). 새 시간 칸을 처음 만들 때 MIN_HOURS 보다 오래된 칸을 지운다.
     * 무료 사용량: 1분에 읽기 1번 · 쓰기 1번(하루 1,440번씩), 한 시간에 한 번 목록 보기.
     * 예: 15:03 의 확인(0.04초) → 저장 칸 'm:499254' 이 [..., 182, 40]
     * @param {{ok:boolean,ms:number}} obs 방금 잰 값 @param {number} now ms @param {object} cfg @returns {Promise<void>}
     * [연계] ← judge / → logic.minKey · minAdd / 읽는 곳 → handle(/api/mins)
     */
    async keepMin(obs, now, cfg) {
        try {
            const k = minKey(now), row = await this.st.get(k);
            await this.st.put(k, minAdd(row, now, obs.ok ? obs.ms : -1));
            if (row) return;
            const old = await this.st.list({ prefix: 'm:', end: minKey(now - cfg.MIN_HOURS * 3600000), limit: 100 });
            if (old.size) await this.st.delete([...old.keys()]);
        } catch (e) { /* 보여 주기용 칸이다 — 못 써도 감시·경고·전환은 그대로 한다 */ }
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
        let data = null;
        try {
            const r = await this.fetch(this.env.TARGET + path, { headers: { ...(await signLink(await this.keys(), now, 'GET', path)), 'User-Agent': 'seagnal-watchdog' }, signal: AbortSignal.timeout(8000) });
            if (r.status !== 200) {
                const why = await r.json().then((j) => j && j.error, () => '');
                throw new Error(r.status === 404 ? '서버에 이 기능이 아직 없거나 꺼져 있습니다(404)' : r.status === 403 ? `서버가 감시자의 서명을 확인하지 못했습니다(${{ time: '시각이 5분 넘게 다름', sig: '서명이 안 맞음', nokey: '서버가 감시자의 공개 열쇠를 받지 못함' }[why] || why || '403'})` : `서버 응답 ${r.status}`);
            }
            data = await r.json();
            absorb(srv, data, now);
        } catch (e) { Object.assign(srv, { tried: now, err: String((e && e.message) || e).slice(0, 120) }); data = null; }
        await this.st.put('srv', srv);
        if (data) { await this.keepHours(data, now); await this.keepMinutes(data, now); }
    }

    /**
     * 서버가 준 1분 값(요청 수 · 느린 요청 · 밀림 — 최근 3시간)을 한 시간 칸 'sm:<한국 시각 YYYY-MM-DDTHH>' 에 얹는다(2026-12-20, 홈 그래프의 「그때 서버에서는」).
     * keepHours 와 비슷한 꼴이다: 10분에 한 번(pull 과 같은 때) · 바뀐 칸만 쓴다(보통 지금 시간 한 칸 — 정각을 넘긴 첫 번은 둘) · 새 칸을 처음 만들 때 9일보다 오래된 칸을 지운다 · 못 써도 감시는 그대로 돈다.
     * 한 시간에 한 칸인 까닭: 하루 한 칸이면 가장 크게 찼을 때 128KiB(저장 값 한도)를 넘는다(검사 「1분 값 크기」).
     * 예: 17:40 에 받은 minutes.rows['2026-12-19T17:34'] → 저장 칸 'sm:2026-12-19T17' 의 m['34']
     * @param {object} data 서버 요약 @param {number} now @returns {Promise<void>}
     * [연계] ← pull / → traffic.minuteRows · traffic.mergeMinutes / 읽는 곳 → handle(/api/smin)
     */
    async keepMinutes(data, now) {
        try {
            for (const [hour, add] of Object.entries(minuteRows(data, now))) {
                const k = 'sm:' + hour, old = await this.st.get(k), next = mergeMinutes(old, add);
                if (JSON.stringify(next) === JSON.stringify(old)) continue;
                await this.st.put(k, next);
                if (old) continue;
                try { const gone = await this.st.list({ prefix: 'sm:', end: 'sm:' + kst(now - 9 * 86400000).hourKey, limit: 100 }); if (gone.size) await this.st.delete([...gone.keys()]); }
                catch (e) { /* 지우기를 못 해도 다음 새 칸에 다시 한다(읽는 쪽은 고른 때의 시간 칸만 본다) */ }
            }
        } catch (e) { /* 보여 주기용 칸이다 — 못 써도 감시·경고·전환은 그대로 한다 */ }
    }

    /**
     * 서버가 준 시간마다의 값(요청 실패·끊김·느렸던 기능 · 서버 속 사정 · 화면 오류)을 날짜 칸 'sh:<한국 날짜>' 에 얹는다(3단계). 서버는 26시간만 들고 있어 감시자가 8일치를 쌓는다.
     * 'srv' 한 칸에 넣지 않는 까닭: 8일치가 다 차면 한 칸이 수백 KB 가 될 수 있다(DESIGN.md 「3단계」 잰 값) — 하루 한 칸이면 가장 크게 차도 수십 KB 다.
     * 바뀐 날만 쓴다(보통 오늘 한 칸 — 10분에 한 번, pull 과 같은 때. 1분마다 쓰는 것은 늘지 않는다). 새 날 칸을 처음 만들 때 9일보다 오래된 칸을 지운다.
     * 보여 주기용이라 못 써도 감시는 그대로 돈다. 판단에는 쓰지 않는다.
     * 예: 13:10 에 받은 hours['2026-12-15T13'] → 저장 칸 'sh:2026-12-15' 의 h['2026-12-15T13']
     * @param {object} data 서버 요약 @param {number} now @returns {Promise<void>}
     * [연계] ← pull / → traffic.hourRows · traffic.mergeDay / 읽는 곳 → hourDays(/api/report)
     */
    async keepHours(data, now) {
        try {
            for (const [day, add] of Object.entries(hourRows(data, now))) {
                const k = 'sh:' + day, old = await this.st.get(k), next = mergeDay(old, add);
                if (JSON.stringify(next) === JSON.stringify(old)) continue;
                await this.st.put(k, next);
                if (old) continue;
                try { const gone = await this.st.list({ prefix: 'sh:', end: 'sh:' + kst(now - 9 * 86400000).day, limit: 50 }); if (gone.size) await this.st.delete([...gone.keys()]); }
                catch (e) { /* 지우기를 못 해도 다음 새 날에 다시 한다(읽는 쪽은 9개 날짜만 본다) */ }
            }
        } catch (e) { /* 보여 주기용 칸이다 — 못 써도 감시·경고·전환은 그대로 한다 */ }
    }

    /**
     * 날짜 칸 'sh:<날>' 들을 읽어 최근 8일(9개 날짜)의 시간 값을 하나로 모은다 — /api/report 의 srvHours · screen · marks.load 가 쓴다.
     * 예: await this.hourDays(now) → { h: { '2026-12-15T13': { err:2, … } }, s: { '2026-12-15T13': { n:14, … } } } · 못 읽으면 { h:{}, s:{} }
     * @param {number} now @returns {Promise<{h:object, s:object}>} [연계] ← handle(/api/report) / 쓰는 곳 → keepHours
     */
    async hourDays(now) {
        const out = { h: {}, s: {} };
        try {
            const got = await this.st.get(Array.from({ length: 9 }, (_, i) => 'sh:' + kst(now - i * 86400000).day));
            if (got && typeof got.values === 'function') for (const d of got.values()) { Object.assign(out.h, d && d.h); Object.assign(out.s, d && d.s); }
        } catch (e) { /* 못 읽으면 빈 값 — 화면은 「모름」으로 그린다 */ }
        return out;
    }

    /**
     * 우리 앱 서버의 공개 열쇠를 서버 주소(TARGET)에서 받아 온다. 열쇠 꼴이 아니면 던진다(받은 값을 그대로 믿어 갖고 있던 열쇠를 덮지 않게).
     * 예: await this.loadServerKey() → 'BPx…'(87자)
     * @returns {Promise<string>} [연계] ← fromServer / → push.serverKey · 서버 GET /api/watchdog/pubkey(local_server/routes/watchdog_link.js)
     */
    async loadServerKey() {
        const r = await this.fetch(this.env.TARGET + '/api/watchdog/pubkey', { headers: { 'User-Agent': 'seagnal-watchdog' }, signal: AbortSignal.timeout(5000) });
        if (r.status !== 200) throw new Error('pubkey ' + r.status);
        const key = String((await r.json()).key || '');
        await serverKey(key);
        return key;
    }

    /**
     * 요청이 우리 앱 서버가 방금 보낸 것인지 서명으로 확인한다(2단계 — 서버가 감시자를 확인하는 services/watchdog_link.js verify — 의 거울상).
     * 서버의 공개 열쇠는 저장 칸 'svkey' 에 둔다(감시자가 메모리를 잃어도 다시 받지 않게). 갖고 있는 열쇠로 안 맞으면 서버가 열쇠를 새로 만들었을 수 있으니
     * 서버 주소에서 다시 받아 보되 REFETCH_MS 에 한 번만이고, 못 받아 와도 갖고 있던 열쇠는 버리지 않는다. 받아 오는 중에 겹쳐 온 요청은 같이 기다린다.
     * 예: await this.fromServer(req, url, '{"title":"💬 관리자와 대화"}') → 'ok'
     * @param {Request} req 머리말 X-Sv-Time(ms) · X-Sv-Sig(base64url 64바이트) @param {URL} url 요청 주소(내 주소가 서명에 들어 있다) @param {string} raw 본문 글자 그대로
     * @returns {Promise<'ok'|'time'|'sig'|'nokey'>} time = 시각이 5분 넘게 다름 · sig = 서명이 안 맞음 · nokey = 서버의 공개 열쇠를 못 받아 옴
     * [연계] ← handle(/api/push) / → push.verifyPush · loadServerKey
     */
    async fromServer(req, url, raw) {
        const ts = req.headers.get('X-Sv-Time') || '', sig = req.headers.get('X-Sv-Sig') || '', now = this.now();
        if (!/^\d{10,16}$/.test(ts) || Math.abs(now - Number(ts)) > SKEW_MS) return 'time';
        const sv = (await this.st.get('svkey')) || {}, good = (pub) => !!pub && verifyPush(pub, ts, sig, url.origin, raw);
        // svKey = 방금 받아 온 열쇠(메모리) — 받아 오는 일이 끝난 바로 뒤에, 그 전에 저장 칸을 읽어 둔 요청이 묵은 열쇠만 보고 떨어지지 않게 같이 본다
        if (await good(sv.key) || (this.svKey && this.svKey !== sv.key && await good(this.svKey))) return 'ok';
        if (!this.svPending) {
            // 마지막으로 받으러 간 때는 메모리(svAt)와 저장 칸 둘 다 본다 — 메모리는 겹친 요청이 묵은 저장 값을 보고 또 받으러 가지 않게, 저장 칸은 메모리를 잃은 뒤에도 간격을 지키게
            const at = Math.max(this.svAt || 0, sv.at || 0);
            if (at && now - at < REFETCH_MS) return sv.key ? 'sig' : 'nokey';
            this.svAt = now;
            this.svPending = (async () => {
                await this.st.put('svkey', { ...sv, at: now });   // 받으러 가기 전에 「이때 갔다」부터 적는다
                const key = await this.loadServerKey();
                await this.st.put('svkey', { key, at: now });
                this.svKey = key;
                return key;
            })().catch(() => '').finally(() => { this.svPending = null; });
        }
        const got = await this.svPending;
        return (await good(got)) ? 'ok' : got ? 'sig' : 'nokey';
    }

    /**
     * 버튼 하나를 처리한다.
     * ping = 설정 맨 위 [시험 알림 보내기](고른 기능 나-4) — 단추 없는 알림 한 건을 「연결」 자리로 보내고 s.ping 에 보낸 때를 적는다. 도착은 휴대폰이 글을 받으러 온 때(/api/notice 의 pong)로 본다.
     * hold = 전용 CPU 사용 중 [시간 바꾸기] · approve 는 올려 둘 시간(hold)을 함께 받는다(logic.command).
     * restart = [서버 다시 시작](고른 기능 3-1) · down_alert = 알림창 [원래 등급으로 내리기]를 앱에서 확인한 것(ref = 그 알림의 올림) · ignore_alert = 알림창 [그냥 두기](ref = 그 알림의 경고) — logic.command
     * @param {string} cmd approve·approve_alert·ignore·ignore_alert·down·down_alert·hold·restart·test·ping·forget @param {number} [hold] 올려 둘 시간(분, logic.HOLDS — 밖의 값은 command 가 버린다)
     * @param {number} [ref] 알림이 가리키는 것(올린 때 · 경고 표식) @returns {Promise<string>} 결과 문장
     * [연계] ← handle(/api/cmd · /api/act) → logic.command · run · notify
     */
    cmd(cmd, hold, ref) {
        return this.exclusive(async () => {
            const cfg = config(this.env), s = await this.load(), now = this.now();
            let text;
            if (cmd === 'test') {
                try {
                    const list = await machines(this.env, this.fetch), up = this.upGuest().cpu_kind;
                    text = `Fly 연결 성공 — 머신 ${list.length}대, 지금 등급: ${list.map((m) => label(m.config.guest)).join(' / ')}`;
                    flyMark(s, now, true, `서버 ${list.length}대 · 지금 등급 ${list.map((m) => label(m.config.guest)).join(' / ')}`, s.phase !== 'up' && list.some((m) => m.config.guest.cpu_kind === up), list[0]);
                } catch (e) { text = `Fly 연결 실패 — ${e.message}`; flyMark(s, now, false, e.message); }
                note(s, now, `${text}`, cfg);
            } else if (cmd === 'forget') {   // 휴대폰을 잃어버렸거나 구독 주소가 샜을 때 — 구독 주소는 알림 버튼의 열쇠라 지울 길이 있어야 한다
                await this.st.put('subs', []);
                text = '알림 받는 휴대폰을 모두 지웠습니다. 다시 받으려면 [이 휴대폰에서 알림 켜기]를 눌러 주세요.';
                note(s, now, '알림 받는 휴대폰을 모두 지움', cfg);
            } else if (cmd === 'ping') {
                const subs = (await this.st.get('subs')) || [], at = kst(now).hm.slice(6);
                if (!subs.length) text = '알림 받는 휴대폰이 없습니다. 먼저 [이 휴대폰에서 알림 켜기]를 눌러 주세요.';
                else {
                    s.ping = { at: now, n: subs.length };
                    note(s, now, `시험 알림을 보냄 (등록 ${subs.length}대)`, cfg);
                    await this.notify(s, { title: `시험 알림 · ${at}`, body: '연습입니다. 서버에는 아무 일도 없습니다. 이 알림이 보이면 알림 길은 정상입니다.', slot: 'link', test: true }, now);
                    text = `${at} 시험 알림을 보냈습니다.`;
                }
            } else text = (await this.run(s, command(s, cmd, now, cfg, hold, ref), now, cfg)).join(' ');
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
        const url = new URL(req.url), path = url.pathname, raw = await readText(req);
        if (raw === null) return json({ error: '요청이 너무 큽니다.' }, 413);
        const body = parse(raw);
        // 알림을 받은 휴대폰(sw.js)이 쓰는 두 길 — 비밀번호 대신 그 휴대폰의 구독 주소가 맞아야 한다(주소는 본문에 싣는다)
        if (path === '/api/notice' || path === '/api/act') {
            const subs = (await this.st.get('subs')) || [];
            if (req.method !== 'POST' || !body.e || !subs.some((x) => x.endpoint === body.e)) return json({ error: '등록되지 않은 휴대폰입니다.' }, 403);
            if (path === '/api/notice') {
                // 그 휴대폰이 아직 안 가져간 알림만 준다(여러 건이 한꺼번에 와도 하나씩 다 뜨게). 새 것이 없으면 마지막 것을 다시 준다 — 신호를 받으면 무엇이든 띄워야 한다.
                // 「목록에만」(only)인 알림은 휴대폰에 띄우지 않는다 — 다른 알림의 신호에 묻어 떠도 안 된다
                const list = (await this.st.get('notices')) || [], shown = list.filter((n) => !n.only), me = subs.find((x) => x.endpoint === body.e), unseen = shown.filter((n) => n.id > (me.seen || 0));
                // 휴대폰이 신호를 받고 여기까지 온 횟수를 센다(notify 의 sent 와 짝). 그쪽에서 본 알림 권한(p)이 허용이 아니거나 알림을 띄우다 오류(err)가 났으면 기록에 남긴다 — 같은 말은 한 번만.
                // 없으면: 「신호는 갔는데 화면에 안 뜬다」를 휴대폰 밖에서 알 길이 없다(조용한 실패).
                const said = body.err ? `알림을 띄우지 못함 — ${String(body.err).replace(/[^\p{L}\p{N} .,:'()_-]/gu, ' ').slice(0, 120)}` : body.p && body.p !== 'granted' ? `그쪽에서 본 알림 권한이 「${PERM[body.p] || '?'}」` : '';
                // 기록 줄은 등록 줄을 저장한 뒤에 쓴다(tell) — 줄을 서서 기다리는 사이 notify 가 등록 줄을 고치면 여기서 든 옛 줄로 덮어쓰게 된다
                const fresher = said && me.said !== said, tell = () => fresher && this.exclusive(async () => { const s = await this.load(); note(s, this.now(), `⚠휴대폰이 신호를 받았지만 ${said} (${me.by || '등록한 화면 모름'})`, config(this.env)); await this.st.put('state', s); });
                if (fresher) me.said = said;
                if (body.err) { await this.st.put('subs', subs); await tell(); return json({ ok: true }); }
                me.got = (me.got || 0) + 1;
                if (unseen.some((n) => n.test)) me.pong = this.now();   // 시험 알림이 이 휴대폰에 닿았다(설정 「알림이 오는가」 줄 — /api/state 의 ping)
                // 같은 자리(slot)의 알림은 가장 새것 한 장만 띄운다 — 휴대폰 알림창에서도 같은 자리는 한 장이라(sw.js tag), 옛것을 띄우면 곧바로 덮인다.
                // 허가를 묻는 경고(ask)도 그 자리의 가장 새것일 때만 띄운다 — 경고 뒤 「정상」이 왔으면 풀린 경고를 다시 띄우지 않는다
                const last = new Map(); for (const n of unseen) last.set(n.slot || 'id' + n.id, n.id);
                const pick = unseen.filter((n) => last.get(n.slot || 'id' + n.id) === n.id);
                // 한 번에 5건까지만 띄운다. 감시자가 스스로 낸 알림(경고·전환·정리)을 먼저 담고, 남는 자리에 서버가 부탁한 알림(srv — 문의·예약 세션 보고 등)을 새것부터 채운다
                // — 서버 알림이 몰려와도 감시 알림이 5건 밖으로 밀려 빠지지 않게. 띄우는 차례는 온 차례 그대로다.
                const tail = (a, n) => (n > 0 ? a.slice(-n) : []), own = tail(pick.filter((n) => !n.srv), 5);
                const fresh = [...own, ...tail(pick.filter((n) => n.srv), 5 - own.length)].sort((a, b) => a.id - b.id);
                // 허가를 묻는 경고는 감시자 알림이 5건을 넘어도 빠지지 않게 한다
                const ask = pick.filter((n) => n.ask).pop();
                if (ask && !fresh.includes(ask)) fresh[0] = ask;
                if (fresh.length) me.seen = unseen[unseen.length - 1].id;
                await this.st.put('subs', subs);
                await tell();
                // more = 못 띄운 것 — 5건에 못 든 것 + 같은 묶음의 앞선 서버 알림(자리를 덮여 안 띄운 것. 서로 다른 문의일 수 있어 센다 — 감시자 자신의 옛 경고처럼 새 글로 바뀐 것은 세지 않는다)
                // 같은 자리에서 덮인 앞의 알림이 울리는 것이었으면 가장 새것을 울린다 — 휴대폰이 꺼져 있다 켜지면 「경고 → 올림 → 풀림(조용히)」이 한꺼번에 와서
                //   조용한 풀림 한 장만 뜨고 아무 소리도 안 나는 일을 막는다(1단계 별도 검토 M2). 줄에 든 값은 고치지 않는다(이 휴대폰에 줄 글만)
                const rang = new Set(unseen.filter((n) => !n.quiet && !pick.includes(n)).map((n) => n.slot || 'id' + n.id));
                for (let i = 0; i < fresh.length; i++) if (fresh[i].quiet && rang.has(fresh[i].slot)) fresh[i] = { ...fresh[i], quiet: 0 };
                // 새 것이 없는데 신호가 왔으면(한 분에 두 건이 와서 앞 신호에 둘 다 가져간 때) 마지막 것을 소리 없이 다시 준다 — 같은 알림이 두 번 울리지 않게(같은 검토 M4)
                const items = fresh.length ? fresh : shown.slice(-1).map((n) => ({ ...n, quiet: 1 })), more = pick.length - fresh.length + unseen.filter((n) => n.srv && !pick.includes(n)).length;
                // 5건에 못 들어 안 띄운 알림이 있으면 몇 건인지 한 건으로 알린다 — 조용히 빠지지 않게(문의 알림이 다른 서버 알림에 밀린 것을 알 수 있게). 글은 브리핑 탭 「감시자가 최근 보낸 알림」에 남아 있다
                if (more > 0) items.push({ id: 'more', title: `알림 ${more}건이 더 있습니다`, body: '한꺼번에 많이 와서 최근 것만 띄웠습니다. 앱의 [브리핑] 「감시자가 최근 보낸 알림」에서 확인해 주세요.', ask: false, open: '/#brief' });
                return json({ items });
            }
            // 알림의 [올리기]는 「그 경고가 아직 살아 있을 때」만 듣는다 — 몇 시간 뒤 묵은 알림을 눌러 서버가 올라가면 안 된다
            // [그냥 두기]는 그 알림의 경고(ref)가 지금 살아 있는 경고일 때만 듣는다(고른 기능 4-25 — 묵은 알림이 새 경고의 자동 올림을 30분 막지 않게)
            return json({ text: await this.cmd({ approve: 'approve_alert', ignore: 'ignore_alert' }[body.cmd] || '', undefined, Number(body.ref) || 0) });
        }
        // 우리 앱 서버가 「관리자 앱에 알림을 띄워 달라」고 부탁하는 길(1:1 문의 도착 · 예약 세션 보고 등 서버의 관리자 알림 — local_server/services/watchdog_push.js).
        // 서버의 서명이 맞아야 한다(fromServer). 나눠 갖는 비밀 값은 쓰지 않는다 — 종전의 머리말 X-Push-Key 길은 2026-12-15 에 없앴다(쓰이지 않는 문을 남겨 두지 않는다).
        if (path === '/api/push') {
            const verdict = req.method === 'POST' ? await this.fromServer(req, url, raw) : 'sig';
            // 까닭(time·sig·nokey)을 그대로 돌려준다 — 서버가 「왜 못 넘겼나」를 적어 감시 화면에 보이게. 비밀이 아니다(서명 없이는 어차피 아무것도 못 띄운다)
            if (verdict !== 'ok') return json({ error: verdict }, 403);
            // 눌렀을 때 열 주소는 우리 앱 서버나 감시자 자신만 — 서버 열쇠가 새도 알림으로 엉뚱한 사이트를 열게 할 수 없게
            const mine = (u) => { try { const o = new URL(u).origin; return o === url.origin || o === new URL(this.env.TARGET).origin; } catch (e) { return false; } };
            const title = String(body.title || '').slice(0, 80), text = String(body.body || '').slice(0, 300), open = mine(body.open) ? String(body.open).slice(0, 500) : '';
            if (!title) return json({ error: '제목이 없습니다.' }, 400);
            // 서버가 부탁한 알림은 작은 줄(relays)에서 한 건씩만 큰 줄(exclusive)에 선다 — 몰려와도 1분 판단(judge)이 그 사이에 끼어들 수 있게.
            // 없으면: 푸시 회사가 답이 없을 때(건당 최대 10초) 서버 알림 N건이 큰 줄을 N×10초 차지해 경고·등급 전환이 그만큼 늦는다.
            // 묶음(group — 서버 쪽 칸 이름. 옛 이름 kind 도 받는다)과 급함(urgent) — 우리 앱 서버가 본문에 싣는다(local_server/services/admin_push.js adminGroupFor).
            // 급함이 아닌데 설정에서 그 묶음을 「목록에만」으로 골랐으면 휴대폰을 깨우지 않는다. 급함은 묶음과 상관없이 늘 울린다.
            // ★묶음 표시가 없는 알림은 설정과 상관없이 늘 울린다 — 옛 서버는 특보 쪽 경고(방재기상플랫폼 로그인 실패 등 끌 수 없는 알림)에도 묶음·급함을 싣지 않아,
            //   「그 밖」을 끄면 그것까지 조용해졌다(1단계 별도 검토 H1).
            // 자리(slot)는 주지 않는다 — 알림마다 한 장. 묶음마다 한 장으로 두면 서로 다른 문의·서버 알림이 휴대폰 알림창에서 소리 없이 앞의 것을 덮는다(같은 검토 M3).
            const given = body.group != null ? body.group : body.kind, kind = kindOf(given), urgent = body.urgent === true, marked = given != null && String(given).trim() !== '';
            const run = this.relays.then(() => this.exclusive(async () => {
                const s = await this.load();
                const sent = await this.notify(s, { title, body: text, open, srv: true, only: marked && !urgent && (s.prefs.only || []).includes(kind) }, this.now());
                await this.st.put('state', s);
                // devices = 알림 신호가 닿은 휴대폰 수 — 서버의 「한 번만 알림」이 0대면 「못 갔다」로 본다. 목록에만(설정이 그렇게 고름)이면 칸을 싣지 않는다(일부러 안 띄운 것이라 「못 갔다」가 아니다)
                return json(Number.isFinite(sent) ? { ok: true, devices: sent } : { ok: true });
            }));
            this.relays = run.catch(() => {});
            return run;
        }
        // 내 공개 열쇠 — 우리 앱 서버가 내 서명을 확인하려고 받아 간다. 공개 열쇠는 비밀이 아니다(휴대폰이 알림을 구독할 때도 같은 값을 쓴다)
        if (path === '/api/pubkey' && req.method === 'GET') return json({ key: (await this.keys()).publicKey });
        const denied = await this.guard(req);
        if (denied) return denied;
        if ((await this.st.get('self')) !== url.origin) await this.st.put('self', url.origin);   // 알림 서명의 연락처 칸에 쓸 내 주소
        if (path === '/api/state') {
            const L = (await this.st.get('locks')) || {}, s = await this.load(), now = this.now(), cfg = config(this.env), subs = (await this.st.get('subs')) || [], srv = { ...emptySrv(), ...(await this.st.get('srv')) };
            // ping = 마지막 시험 알림 — at(보낸 때) · n(그때 등록 수) · got(그 뒤로 글을 받으러 온 휴대폰 수) · first(가장 먼저 닿은 때, 아직이면 0). 보낸 적이 없으면 null
            const arrived = s.ping ? subs.filter((x) => x.pong >= s.ping.at).map((x) => x.pong) : [];
            const v = String(this.env.WATCHDOG_VERSION || ''), d = String(this.env.WATCHDOG_INSTALLED || '');
            return json({ ...view(s, now, cfg), target: this.env.TARGET, vapid: (await this.keys()).publicKey, devices: subs.length, badKeys: L.day === kst(now).day ? L.n : 0, srv: srvView(srv, now),
                // relay = 서버가 관리자 알림을 관리자 앱으로 넘기는 일이 잘 되고 있는지(서버가 10분마다 알려 준 값 — 「보내려 했는데 못 간 것」은 감시자에 흔적이 없어 서버가 알려 줘야 보인다). 모르면 null
                relay: relayView(srv),
                // got = 서버가 부탁한 알림을 감시자가 마지막으로 받은 때(감시자가 직접 아는 값 — 바로 바뀐다)
                got: gotView(await this.st.get('notices')),
                // ── 고른 기능 1단계(2026-12-16) ── looks = 「살펴볼 것」(9시 알림과 같은 함수 — 화면용) · kinds·always = 설정 「알림 종류」 · fly = 마지막으로 Fly 에 물어본 결과
                looks: lookItems(s, srv, now, cfg, { devices: subs.length }), kinds: KINDS.map((k) => ({ id: k.id, name: k.name, sub: k.sub })), always: ALWAYS, fly: s.fly,
                // sending = 서버가 지금 특보 알림을 보내는 중인가(서버 요약 — traffic.sendingView). 받은 지 10분이 넘었거나 서버가 아직 싣지 않으면 null(모름) — [서버 다시 시작] 묻는 창(고른 기능 3-1)
                sending: sendingView(srv, now),
                // todo = 서버가 센 처리할 것 건수(traffic.todoFrom — 못 센 칸 null · at = 받아 온 때, 화면이 오래된 값을 따로 보인다). 서버가 아직 싣지 않으면 null(모름)
                todo: srv.todo || null,
                // checks = 감시 항목 8가지(report.checks — 시안 watchlist_Watch*) · srvAt = 서버 값을 마지막으로 받은 때(못 받았으면 0). 서버가 알려 준 것은 받은 지 10분이 넘으면 「모름」
                checks: checks(s, srv, now, cfg),
                ping: s.ping ? { at: s.ping.at, n: s.ping.n, got: arrived.length, first: arrived.length ? Math.min(...arrived) : 0 } : null,
                // version = 배포 작업(.github/workflows/watchdog-deploy.yml)이 넘긴 실행 번호와 설치 날짜(한국 날짜 MM/DD). 꼴이 아니면 ''(화면이 「모름」)
                version: { n: /^\d{1,9}$/.test(v) ? v : '', at: /^\d\d\/\d\d$/.test(d) ? d : '' } });
        }
        // 분석·브리핑·기록 탭의 자료(8일치라 크다) — 그 탭을 열었을 때만 받아 간다
        // sent = 감시자가 최근에 보낸 알림(새것부터 — 감시자 알림 20건 + 서버가 부탁한 알림 20건까지) — 잘 나간 알림도 화면에서 확인할 수 있게(「조용한 것」이 「안 보낸 것」인지 「보냈는데 못 본 것」인지 가른다)
        // srv = 우리 앱 서버가 부탁한 알림(문의·예약 세션 보고 등)
        if (path === '/api/report') {
            // only = 목록에만(휴대폰을 깨우지 않음) · quiet = 소리 없이 바꿈 · slot = 알림 자리 — 화면이 「울림 · 조용히 · 목록에만 · 받은 휴대폰 없음」을 단다
            const sent = ((await this.st.get('notices')) || []).map((n) => ({ at: kst(n.at).hm, title: n.title, body: n.body, miss: !!n.miss, srv: !!n.srv, only: !!n.only, quiet: !!n.quiet, slot: n.slot || '' })).reverse();
            // srvHours · screen · marks.load 의 서버 시간 값은 날짜 칸 'sh:' 에서(3단계 — keepHours). 이 탭을 열었을 때만 읽는다
            const now = this.now();
            return json({ ...report(await this.load(), now, config(this.env), await this.st.get('srv'), await this.hourDays(now)), sent });
        }
        // 1분 값 — 홈 그래프에서 6시간·24시간을 골랐을 때만 받아 간다(한 번에 길어야 24시간 = 저장 칸 25개). 화면은 처음에 한 번 통째로, 그 뒤로는 1분에 한 번 마지막 시간 칸만 받는다
        // rows = [[시(1970년부터 센 시간 수), [몇 초째, 응답 ms, …]], …] · since = 1분 값이 남아 있는 가장 이른 때(ms, 하나도 없으면 0 — 그 전은 화면이 한 시간 점으로 그린다)
        if (path === '/api/mins') {
            const H = 3600000, now = this.now(), to = Math.min(now, Number(url.searchParams.get('to')) || now), from = Math.max(to - 24 * H, Number(url.searchParams.get('from')) || 0), keys = [];
            for (let h = Math.floor(from / H); h <= Math.floor(to / H); h++) keys.push('m:' + h);
            const got = await this.st.get(keys), first = [...(await this.st.list({ prefix: 'm:', limit: 1 }))][0];
            return json({ from, to, since: first ? Number(first[0].slice(2)) * H + first[1][0] * 1000 : 0, rows: keys.filter((k) => got.get(k)).map((k) => [Number(k.slice(2)), got.get(k)]) });
        }
        // 서버가 알려 준 1분 값(요청 수 · 느린 요청 · 밀림) — 홈 그래프에서 느림을 눌렀을 때만 그 앞뒤 몇십 분을 받아 간다(한 번에 길어야 6시간 — 시간 칸 일곱 개까지)
        // rows = [[그 분의 시작(ms), 요청, 3초 넘은 요청, 실패, 끊김, 밀림 ms, 가장 오래 걸린 기능, 그 ms], …] · cov = 서버가 「다 셌다」고 한 때(그 안의 칸 없는 분 = 0건, 밖 = 모름)
        // at = 서버 값을 마지막으로 받은 때(못 받았으면 0) — 화면이 「아직 받지 않은 때」를 가른다
        if (path === '/api/smin') {
            const H = 3600000, now = this.now(), to = Math.min(now, Number(url.searchParams.get('to')) || now), from = Math.max(to - 6 * H, Number(url.searchParams.get('from')) || 0), hours = [];
            for (let h = Math.floor(from / H); h <= Math.floor(to / H); h++) hours.push(kst(h * H).hourKey);
            const got = await this.st.get(hours.map((h) => 'sm:' + h)), rows = [], cov = [];
            for (const h of hours) {
                const x = got.get('sm:' + h); if (!x) continue;
                for (const [mm, v] of Object.entries(x.m || {})) { const at = Date.parse(`${h}:${mm}:00+09:00`); if (at + 60000 > from && at <= to) rows.push([at, ...v]); }
                for (const c of x.cov || []) if (c[1] > from && c[0] < to) cov.push([Math.max(c[0], from), Math.min(c[1], to)]);
            }
            return json({ from, to, rows: rows.sort((a, b) => a[0] - b[0]), cov, at: ((await this.st.get('srv')) || {}).at || 0 });
        }
        if (path === '/api/prefs' && req.method === 'POST') {
            return this.exclusive(async () => {
                const s = await this.load(), now = this.now(), { changed, text } = setPrefs(s, body, now);
                if (!changed) return json({ ok: true, prefs: s.prefs, text: '바뀐 것이 없습니다.' });   // 기록도 남기지 않는다 — 같은 값을 여러 번 보내 기록 200줄을 밀어내지 않게
                note(s, now, `알림 설정 바꿈 — ${prefsText(s.prefs, text)}`, config(this.env));
                await this.st.put('state', s);
                return json({ ok: true, prefs: s.prefs, text: `저장했습니다 — ${prefsText(s.prefs, text)}` });
            });
        }
        // hold = [올리기]·[시간 바꾸기]에서 고른 올려 둘 시간(분) — logic.command 가 HOLDS 밖의 값은 버린다
        // restart = [서버 다시 시작] · down_alert = 알림창 [원래 등급으로 내리기]를 누르고 앱에서 확인한 것(up = 그 알림의 올림 때) — 고른 기능 2단계
        if (path === '/api/cmd' && req.method === 'POST') return json({ text: await this.cmd(['approve', 'ignore', 'down', 'hold', 'test', 'ping', 'forget', 'restart', 'down_alert'].includes(body.cmd) ? body.cmd : '', Number(body.hold), Number(body.up) || 0) });
        // 새 버전 올리기가 실패했다(고른 기능 4-26) — .github/workflows/deploy.yml 의 실패 단계가 감시자 비밀번호(WATCHDOG_PASSWORD — 감시자 배포용으로 GitHub 금고에 이미 있는 값)로 부른다.
        // 알림 한 건(자리 deploy · 설정 「새 버전이 올라가지 못했을 때」에서 목록에만으로 돌릴 수 있다) + 기록 한 줄. 판단(경고·전환)에는 쓰지 않는다
        if (path === '/api/deploy-failed' && req.method === 'POST') {
            const run = /^\d{1,9}$/.test(String(body.run || '')) ? String(body.run) : '', sha = /^[0-9a-f]{7,40}$/.test(String(body.sha || '')) ? String(body.sha).slice(0, 7) : '';
            const where = String(body.step || '') === 'deploy' ? 'Fly 에 올리는 단계' : String(body.step || '') === 'before' ? '올리기 전 준비 단계' : '';
            return this.exclusive(async () => {
                const s = await this.load(), now = this.now(), what = [run ? `작업 ${run}번` : '', sha ? `코드 ${sha}` : '', where ? `${where}에서 멈춤` : ''].filter(Boolean).join(' · ');
                note(s, now, `새 버전이 올라가지 못했습니다${what ? ` — ${what}` : ''} (GitHub 배포 작업이 알려 옴)`, config(this.env));
                await this.notify(s, { title: '새 버전이 올라가지 못했습니다', body: `${what ? what + '. ' : ''}서버가 지금 어떤 상태인지는 홈 화면의 응답으로 봐 주세요. 까닭은 GitHub › Actions 의 「Deploy to Fly.io」 기록에 있습니다.`, slot: 'deploy', kind: 'deploy', open: '/#log' }, now);
                await this.st.put('state', s);
                return json({ ok: true });
            });
        }
        if (path === '/api/subscribe' && req.method === 'POST') {
            if (!/^https:\/\//.test(body.endpoint || '')) return json({ error: '구독 정보가 올바르지 않습니다.' }, 400);
            const all = (await this.st.get('subs')) || [];
            // keep = 화면이 열릴 때마다 묻는 「내 등록이 살아 있나」(public/index.html keepNotify). 이미 아는 등록이면 아무것도 하지 않는다(알림도 보내지 않는다).
            // 모르는 등록이면 = 등록이 사라져 있었다(푸시 회사가 「없는 등록」이라고 답해 지웠거나 브라우저가 새 주소를 줬다) → 다시 넣고, 그랬다고 알린다.
            if (body.keep && all.some((x) => x.endpoint === body.endpoint)) return json({ ok: true, kept: true });
            const subs = all.filter((x) => x.endpoint !== body.endpoint);
            const by = who(req.headers.get('User-Agent'), body.diag && typeof body.diag === 'object' ? body.diag : {});
            // 새 등록은 「지금까지의 알림은 이미 본 것」으로 시작한다(seen). 없으면: 새로 등록한 휴대폰이 첫 신호에 줄에 남아 있던 묵은 알림 5건과 「N건이 더 있습니다」를 한꺼번에 띄운다
            // (2026-12-15 23:54 사용자 화면 — 「알림 연결 완료」 하나를 기다렸는데 「서버가 다시 시작됨」 등 지난 알림과 「22건이 더」가 같이 떴다). 지난 알림은 브리핑 탭에 그대로 있다.
            const seen = (((await this.st.get('notices')) || []).pop() || { id: 0 }).id;
            subs.push({ endpoint: body.endpoint, at: this.now(), by, seen });
            await this.st.put('subs', subs.slice(-5));   // 관리자 한 사람용 — 휴대폰 5대까지만 기억한다
            return this.exclusive(async () => {
                const s = await this.load();
                note(s, this.now(), body.keep ? `이 휴대폰의 알림 등록이 사라져 있어, 앱을 열 때 스스로 다시 등록함 — ${by}` : `[알림 켜기]로 이 휴대폰을 등록함 — ${by}`, config(this.env));
                await this.notify(s, body.keep ? { title: '알림 다시 연결', body: '이 휴대폰의 알림 등록이 사라져 있어 다시 연결했습니다. 그 사이에 못 받은 알림은 앱의 [브리핑] 맨 아래에 있습니다.', open: '/#brief', slot: 'link' }
                    : { title: '알림 연결 완료', body: '이 휴대폰으로 서버 감시 알림을 보냅니다.', slot: 'link' }, this.now());
                await this.st.put('state', s);
                return json({ ok: true });
            });
        }
        return json({ error: '없는 주소입니다.' }, 404);
    }
}
