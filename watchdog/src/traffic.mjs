/**
 * ============================================================================
 * 파일명: watchdog/src/traffic.mjs
 * 역할  : 우리 앱 서버가 알려 준 숫자(시간대별 접속 수 · 요청 수 · 3초 넘은 요청 수 · 보낸 알림)를
 *         시간대별로 쌓고, 「몇 시에 붐볐나」를 사람이 읽는 문장과 그림용 숫자로 바꾼다.
 *         서버가 관리자 알림을 관리자 앱으로 넘기는 일의 상태(relay — 마지막 성공·실패와 까닭)도 받아 두었다가 화면용 한 줄로 바꾼다.
 *         네트워크를 쓰지 않는 순수 함수다(받아 오는 일은 core.mjs pull 이 한다).
 *         ⚠이 자료는 분석·브리핑에만 쓴다. 경고할지·전용 CPU 로 올릴지는 logic.mjs 가 바깥에서 잰 응답 시간만으로 정한다 —
 *           서버가 멈추면 이 자료도 같이 끊기므로 판단을 여기에 기대면 안 된다. 그래서 저장 칸도 따로 쓴다('srv').
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : src/logic.mjs(kst)
 *  - 서버 API      : 없음(자료의 출처는 우리 앱 서버 GET /api/watchdog/summary — local_server/services/watchdog_link.js summary)
 *  - 마크업        : watchdog/public/index.html 분석·브리핑·감시 항목 화면이 여기서 만든 값을 그린다
 *  - 나를 쓰는 곳  : src/core.mjs(pull · handle) · src/report.mjs(dayReport · weekReport · rangeLine) · local_server/scripts/test_watchdog_logic.js
 * [로드 순서] ES 모듈(import). 앱(index2.html)과 무관.
 * ============================================================================
 */
import { kst } from './logic.mjs';

const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const p2 = (n) => String(n).padStart(2, '0');
const hm = (t) => kst(t).hm.slice(6);
/** 큰 수에 쉼표. 예: num(18234) → '18,234' [연계] ← 문장들 */
export const num = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ',');
/** 0 이상의 수만 받는다(소수는 내림). 숫자도 숫자 글자도 아니면(null · 빈 글자 · true 등) null — null 을 0 으로 읽지 않는다. 예: nonNeg('12') → 12 · nonNeg(null) → null */
const nonNeg = (v) => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null; };

export const PULL_MIN = 10;      // 10분에 한 번 받아 온다(정각 · 10분 · 20분 …의 첫 확인 때)
// 이만큼 넘게 못 받아 온 뒤의 「요청 수 차이」는 버린다 — 없으면 며칠 쉬었다 돌아온 뒤의 차이를 그 사이 시간대에 고르게 펴 넣어, 실제로는 모르는 시간대별 모양을 지어내게 된다
const GAP_MAX_MIN = 180;
const KEEP_HOURS = 192;          // 시간대별 값은 8일치 — 응답 시간 통계(logic.mjs STAT_HOURS)와 같은 길이(한 주 정리가 지난 7일을 본다)
const PUSH_DAYS = 8;             // 보낸 알림도 8일치(시간대별 값과 같은 길이)
const KEEP_PUSHES = 300;         // 그 안에서도 300건까지만 — 없으면 알림이 쏟아진 주에 저장 칸이 한도를 넘는다(넘쳐서 지운 때는 pushFrom 에 적어 「그 날은 모른다」고 말한다)
export const STALE_MIN = 25;            // 이만큼 넘게 새로 받지 못했으면 화면에 「받지 못함」으로 보인다(10분 주기를 두 번 넘게 놓친 것) — 없으면 받아 오기가 조용히 멈춰도 「받는 중」으로 보인다

/** 처음 저장 칸. at = 마지막으로 받은 때 · tried = 마지막으로 받아 보려 한 때 · err = 못 받은 까닭(받았으면 '') [연계] ← core.mjs pull · 검사 */
export function emptySrv() { return { at: 0, tried: 0, err: '', since: '', req: 0, slow: 0, hours: {}, pushes: [], pushErr: false, pushFrom: 0, relay: null, sending: null, todo: null }; }

/** 지금 받아 올 차례인가(10분 칸이 바뀐 뒤 첫 확인). 예: due({tried:<13:10:05>}, <13:20:02>) → true · <13:19:58> → false @param {object} srv @param {number} now @returns {boolean} [연계] ← core.mjs pull */
export function due(srv, now) { return Math.floor(now / (PULL_MIN * MIN)) !== Math.floor((srv.tried || 0) / (PULL_MIN * MIN)); }

/**
 * 요청 수의 차이를 그 사이(from~to)에 걸친 시간대들에 시간 길이만큼 나눠 담는다. 나눈 값의 합은 원래 차이와 같다.
 * 예: spread(hours, <12:50>, <13:10>, 300, 2) → 12시대 { r:150, q:1, m:10 } · 13시대 { r:150, q:1, m:10 }
 * @param {object} hours 시간대별 칸(이 함수가 고친다) @param {number} from ms @param {number} to ms @param {number} dr 요청 수 차이 @param {number} dq 3초 넘은 요청 수 차이
 * [연계] ← absorb
 */
function spread(hours, from, to, dr, dq) {
    let doneR = 0, doneQ = 0;
    for (let t = from; t < to;) {
        const end = Math.min(to, (Math.floor(t / HOUR) + 1) * HOUR), h = (hours[kst(t).hourKey] ||= {}), part = (end - from) / (to - from);   // 한국 시각의 정각은 UTC 의 정각과 같다(9시간 차)
        const r = Math.round(dr * part) - doneR, q = Math.round(dq * part) - doneQ;
        h.r = (h.r || 0) + r; h.q = (h.q || 0) + q; h.m = (h.m || 0) + (end - t) / MIN;
        doneR += r; doneQ += q; t = end;
    }
}

/**
 * 서버가 준 요약을 저장 칸에 쌓는다.
 *  · 접속 수는 서버가 시간대별로 세어 둔 값을 그대로 덮어쓴다. 서버는 접속이 있던 시간만 칸을 만들므로, 칸이 없는 지난 시간은 「0번」으로 적는다(자료 없음이 아니다).
 *  · 요청 수는 서버가 「뜬 뒤로 지금까지」 센 값을 주므로, 앞에 받은 값과의 차이를 그 사이의 시간대들에 시간 길이만큼 나눠 담는다.
 *    서버가 그 사이에 다시 떴으면(since 가 바뀜) 0 부터 다시 센 것이라 받은 값이 곧 「뜬 때부터 지금까지」의 차이다(뜨기 전의 몫은 알 수 없다 — 받아 온 분 수에도 넣지 않는다).
 *    처음 받을 때와 3시간 넘게 못 받다가 받을 때는 차이를 버리고 기준만 새로 잡는다.
 * 예: absorb(srv, { since:'A', req:1500, slow:2, visits:{'2026-12-15':{'13':40}}, pushes:[…] }, <13:10>) → srv.hours['2026-12-15T13'] = { v:40, r:300, q:1, m:10 }
 * @param {object} srv 저장 칸(이 함수가 고친다) @param {object} data 서버가 준 요약 @param {number} now ms @returns {object} srv
 * [연계] ← core.mjs pull / → spread
 */
export function absorb(srv, data, now) {
    const req = nonNeg(data.req), slow = nonNeg(data.slow), today = kst(now);
    if (req != null && slow != null) {
        const same = data.since === srv.since && req >= srv.req && slow >= srv.slow, boot = Date.parse(data.since);
        const from = same || !(boot > srv.at) ? srv.at : Math.min(boot, now);   // 다시 떴으면 뜬 때부터(뜬 때를 못 읽으면 앞에 받은 때부터)
        if (srv.at && now > from && now - srv.at <= GAP_MAX_MIN * MIN) spread(srv.hours, from, now, same ? req - srv.req : req, same ? slow - srv.slow : slow);
        Object.assign(srv, { since: String(data.since || ''), req, slow });
    }
    for (const [day, hourly] of Object.entries(data.visits || {})) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today.day || !hourly || typeof hourly !== 'object') continue;
        for (let h = 0, upto = day === today.day ? today.hour : 23; h <= upto; h++) {
            const hh = p2(h), n = Object.hasOwn(hourly, hh) ? nonNeg(hourly[hh]) : 0;   // 꼴이 다른 값(null)은 건드리지 않는다
            if (n != null) (srv.hours[`${day}T${hh}`] ||= {}).v = n;
        }
    }
    srv.pushErr = !Array.isArray(data.pushes);   // 서버가 발송 이력을 못 읽었다 — 「보낸 알림 없음」과 다르다
    if (!srv.pushErr) {
        const seen = new Map(srv.pushes.map((x) => [x.at, x]));
        for (const x of data.pushes) if (x && nonNeg(x.at)) seen.set(nonNeg(x.at), { at: nonNeg(x.at), title: String(x.title || '').slice(0, 60), count: nonNeg(x.count) || 0, missed: x.missed == null ? null : nonNeg(x.missed) });
        const all = [...seen.values()].filter((x) => x.at > now - PUSH_DAYS * DAY).sort((a, b) => a.at - b.at);
        if (all.length > KEEP_PUSHES) srv.pushFrom = all[all.length - KEEP_PUSHES].at;   // 이보다 앞의 알림은 넘쳐서 지웠다
        srv.pushes = all.slice(-KEEP_PUSHES);
    }
    const keys = Object.keys(srv.hours).sort();
    while (keys.length > KEEP_HOURS) delete srv.hours[keys.shift()];
    // 서버가 관리자 알림을 관리자 앱으로 넘기는 일의 상태(서버가 뜬 뒤로 센 값 — local_server/services/watchdog_push.js status). 이 칸이 없는 옛 서버면 건드리지 않는다.
    if (data.relay && typeof data.relay === 'object') {
        const r = data.relay, f = r.lastFail, prev = srv.relay && srv.relay.lastFail, lastOk = nonNeg(r.lastOk) || 0;
        const lastFail = f && nonNeg(f.at) ? { at: nonNeg(f.at), why: String(f.why || '').slice(0, 120), title: String(f.title || '').slice(0, 60) } : null;
        // 서버가 다시 떠서 세던 값이 0 으로 돌아가도, 그 뒤에 성공한 적이 없으면 앞서 본 마지막 실패를 그대로 든다 — 「못 넘기고 있다」는 고쳐질 때까지 이어지는 상태라, 다시 떴다고 화면에서 사라지면 안 된다
        srv.relay = { ok: nonNeg(r.ok) || 0, fail: nonNeg(r.fail) || 0, lastOk, key: r.key === 'memory' || r.key === 'file' ? r.key : '', lastFail: lastFail || (prev && !(lastOk > prev.at) ? prev : null) };
    }
    // 서버가 지금 특보 알림을 보내는 중인가(고른 기능 3-1 — [서버 다시 시작] 묻는 창). 서버 쪽은 곧 싣는다 — 칸이 없으면 null(모름)이고, 0·false 와 섞지 않는다.
    // 받는 꼴: sending: true|false 또는 { on|now: true|false, title?: '풍랑경보 발효', since?: ms 또는 ISO 글자 }. 꼴이 아니면 모름
    // 서버 쪽 실제 꼴(2026-12-16, local_server/services/watchdog_link.design.md): roll.sending = [{ sid, at, label, stale }](보내는 중인 특보 알림 · 없으면 []) — 칸이 있으면 그것을 쓴다
    srv.sending = data.roll && typeof data.roll === 'object' && Object.hasOwn(data.roll, 'sending') ? rollSending(data.roll.sending, now) : sendingOf(data.sending, now);
    // 처리할 것 건수(고른 기능 마-1 — 홈 「처리할 것」 줄 · 관리 탭 숫자 · 아래 탭 숫자). 서버 꼴 todo { chat:{n,oldest}, claude:{n,oldest}, bulletin:{n,oldest}, reports:{n,oldest}, legal:숫자 } → 화면 꼴로
    srv.todo = todoFrom(data.todo, now);
    return Object.assign(srv, { at: now, tried: now, err: '' });
}

/**
 * 서버 요약의 roll.sending(보내는 중인 특보 알림 목록)을 저장할 꼴로. 목록이 아니면 모름(null) — 빈 목록은 「보내는 중 없음」이다.
 * 예: rollSending([], T) → { on:false, title:'', since:0, at:T } · rollSending([{ at:T0, label:'풍랑경보 발효' }], T) → { on:true, title:'풍랑경보 발효', since:T0, at:T } · rollSending(null, T) → null
 * stale(30분 넘게 안 끝남 — 끊겼는지 모름)인 것도 「보내는 중」으로 센다(다시 시작해도 되는지 모르는 것을 「없음」으로 보이지 않게).
 * @param {*} list @param {number} now @returns {{on:boolean,title:string,since:number,at:number}|null} [연계] ← absorb
 */
function rollSending(list, now) {
    if (!Array.isArray(list)) return null;
    const xs = list.filter((x) => x && typeof x === 'object'), first = xs[0], since = first ? (typeof first.at === 'number' ? first.at : Date.parse(first.at || '')) : 0;
    return { on: xs.length > 0, title: first ? String(first.label || '').slice(0, 60) + (xs.length > 1 ? ` 외 ${xs.length - 1}건` : '') : '', since: Number.isFinite(since) && since > 0 ? since : 0, at: now };
}
/**
 * 서버의 처리할 것 건수를 화면 꼴로 바꾼다. 못 센 칸은 null(0 이 아니다) — 화면이 회색 「?」로 보인다.
 * 예: todoFrom({ chat:{n:2}, claude:{n:1}, bulletin:null, reports:{n:0}, legal:3 }, T) → { inquiry:2, decide:1, bulletin:null, report:0, legal:3, at:T } · todoFrom(undefined, T) → null
 * @param {*} t @param {number} now @returns {object|null} [연계] ← absorb → core.mjs /api/state(todo) → public/index.html todoOf
 */
function todoFrom(t, now) {
    if (!t || typeof t !== 'object') return null;
    const n = (x) => (x && typeof x === 'object' ? nonNeg(x.n) : null) ?? null;
    return { inquiry: n(t.chat), decide: n(t.claude), bulletin: n(t.bulletin), report: n(t.reports), legal: nonNeg(t.legal) ?? null, at: now };
}

/**
 * 서버 요약의 sending 칸을 저장할 꼴로. 예: sendingOf(true, T) → { on:true, title:'', since:0, at:T } · sendingOf({ now:false }, T) → { on:false, … } · sendingOf(undefined, T) → null · sendingOf('yes', T) → null
 * @param {*} v @param {number} now @returns {{on:boolean,title:string,since:number,at:number}|null} [연계] ← absorb
 */
function sendingOf(v, now) {
    const o = typeof v === 'boolean' ? { on: v } : v && typeof v === 'object' ? v : null, on = o && (typeof o.on === 'boolean' ? o.on : typeof o.now === 'boolean' ? o.now : null);
    if (on == null) return null;
    const since = typeof o.since === 'number' ? o.since : Date.parse(o.since || '');
    return { on, title: on ? String(o.title || '').slice(0, 60) : '', since: on && Number.isFinite(since) && since > 0 ? since : 0, at: now };
}
/**
 * 화면에 내줄 「특보 알림을 보내는 중인가」. 받은 지 10분이 넘었으면 모름(null) — 디자인 보고서 「제가 정한 것」 「서버 값은 받은 지 10분이 넘으면 모름」(시안 값).
 * 예: sendingView({ sending:{ on:false, at:T } }, T + 3분) → { on:false, title:'', since:0, at:T } · T + 11분 → null
 * @param {object} srv @param {number} now @returns {object|null} [연계] ← core.mjs /api/state(sending) → public/index.html 다시 시작 묻는 창
 */
export function sendingView(srv, now) { const x = srv && srv.sending; return x && now - x.at <= 10 * MIN ? x : null; }

/**
 * 감시 항목 화면에 보일 「서버 알림을 관리자 앱으로 넘기기」 상태 한 줄. 서버가 보내려 했는데 못 간 알림은 감시자 쪽에 흔적이 없으므로, 서버가 10분마다 알려 준 값으로만 보인다.
 * 마지막 실패가 마지막 성공보다 뒤면 「실패」다(그 뒤에 성공할 때까지 계속 그렇게 보인다 — 한 번 보였다고 사라지지 않는다).
 * 예: '마지막으로 넘긴 때 12/15 20:05 · 서버가 뜬 뒤 성공 12번 · 실패 0번 (12/15 20:10 에 받은 값)'
 *     '⚠마지막 넘기기 실패 12/15 20:07 「💬 관리자와 대화」 — 감시자 응답 500 · 서버가 뜬 뒤 성공 12번 · 실패 1번 (12/15 20:10 에 받은 값)'
 * @param {object} srv @returns {{ok:boolean,text:string}|null} 서버가 이 값을 준 적이 없으면 null(옛 서버 · 아직 받아 오지 못함)
 * [연계] ← core.mjs handle(/api/state 의 relay) · 값을 받아 두는 곳은 absorb
 */
export function relayView(srv) {
    const r = srv.relay;
    if (!r) return null;
    const f = r.lastFail, tail = ` · 서버가 뜬 뒤 성공 ${num(r.ok)}번 · 실패 ${num(r.fail)}번${r.key === 'memory' ? ' · ⚠서버가 서명 열쇠를 파일에 남기지 못했습니다(다시 뜨면 열쇠가 바뀝니다)' : ''} (${kst(srv.at).hm} 에 받은 값)`;
    if (f && f.at >= r.lastOk) return { ok: false, text: `⚠마지막 넘기기 실패 ${kst(f.at).hm} 「${f.title}」 — ${f.why}${tail}` };
    if (!r.lastOk) return { ok: true, text: `서버가 뜬 뒤 넘긴 알림이 아직 없습니다${tail}` };
    return { ok: true, text: `마지막으로 넘긴 때 ${kst(r.lastOk).hm}${f ? ` · 그 앞의 실패 ${kst(f.at).hm} — ${f.why}` : ''}${tail}` };
}

/**
 * 감시 항목 화면에 보일 「감시자가 서버 알림을 마지막으로 받은 때」 한 줄. 감시자가 직접 아는 값이라 10분을 기다리지 않고 바로 바뀐다
 * (relayView 는 서버가 10분마다 알려 준 값이라, 문의를 보내 보고 바로 확인할 수가 없었다 — 2026-12-15 사용자 「실시간으로 들어오지는 않는거야?」).
 * 예: gotView([{ srv: 1, at: T, title: '💬 관리자와 대화' }]) → '감시자가 마지막으로 받은 서버 알림 12/15 22:46 「💬 관리자와 대화」 — 휴대폰에 신호를 보냄'
 * @param {object[]} notices 저장 칸 'notices'(서버가 부탁한 알림은 srv:1, 받은 휴대폰이 없었으면 miss:true) @returns {string}
 * [연계] ← core.mjs handle(/api/state 의 got) · 줄을 쌓는 곳은 core.mjs notify
 */
export function gotView(notices) {
    const n = (notices || []).filter((x) => x.srv).pop();
    if (!n) return '감시자가 받은 서버 알림이 아직 없습니다';
    return `감시자가 마지막으로 받은 서버 알림 ${kst(n.at).hm} 「${n.title}」 — ${n.miss ? '⚠받은 휴대폰이 없습니다(설정에서 [이 휴대폰에서 알림 켜기])' : '휴대폰에 신호를 보냄'}`;
}

/**
 * 감시 항목 화면에 보일 「받아 오기」 상태 한 줄. 까닭이 적혀 있지 않아도 25분 넘게 새로 받지 못했으면 「받지 못함」이다(조용히 멈춘 것이 「받는 중」으로 보이지 않게).
 * 예: '10분마다 · 마지막으로 받은 때 12/15 20:10' · 못 받았으면 '⚠받지 못함 — 서버 응답 404 · 마지막으로 받은 때 없음'
 * @param {object} srv @param {number} now ms @returns {{ok:boolean,text:string}} [연계] ← core.mjs handle(/api/state)
 */
export function srvView(srv, now) {
    const last = srv.at ? kst(srv.at).hm : '없음';
    if (!srv.tried && !srv.err && !srv.at) return { ok: false, text: '아직 받아 온 적이 없습니다(10분마다 받아 옵니다)' };
    if (srv.err || !srv.at || now - srv.at > STALE_MIN * MIN) return { ok: false, text: `⚠받지 못함 — ${srv.err || '까닭이 기록되지 않았습니다'} · 마지막으로 받은 때 ${last}` };
    return { ok: true, text: `10분마다 · 마지막으로 받은 때 ${last}` };
}

/**
 * 하루치 접속·요청·알림을 정리한다.
 * 예: dayTraffic(srv, '2026-12-15').visits[13] → 420 · .peak → { hour:13, visits:420 } · .facts[0] → '접속 1,830번 · 가장 붐빈 시간 13시대(420번).'
 * @param {object|undefined} srv @param {string} day 'YYYY-MM-DD'(한국 날짜)
 * @returns {object} { have, visits[24], reqs[24], slowReqs[24], cover[24], totalVisits, totalReqs, totalSlow, coverMin, peak, pushes[], pushKnown, lines[{at,text}], facts[] }
 *   값이 없는 시간은 null(0 이 아니다) · cover = 그 시간대에 요청 수를 받아 온 분 수 · have = 이 날 자료가 하나라도 있나
 *   pushKnown = 이 날 보낸 알림 수를 말할 수 있나(서버가 발송 이력을 못 읽었거나, 오래되어 넘쳐서 지운 날이면 false — 「0번」이라고 하지 않는다)
 * [연계] ← report.mjs dayReport / → index.html 분석(하루 시간표 · 있었던 일) · 브리핑(매일)
 */
export function dayTraffic(srv, day) {
    const hs = Array.from({ length: 24 }, (_, h) => (srv && srv.hours[`${day}T${p2(h)}`]) || null);
    const col = (k) => hs.map((h) => (h && h[k] != null ? h[k] : null)), add = (a) => a.reduce((x, v) => x + (v || 0), 0);
    const visits = col('v'), reqs = hs.map((h) => (h && h.m > 0 ? h.r : null)), slowReqs = hs.map((h) => (h && h.m > 0 ? h.q : null)), cover = hs.map((h) => (h && h.m > 0 ? Math.round(h.m) : null));
    const totalVisits = add(visits), totalReqs = add(reqs), totalSlow = add(slowReqs), coverMin = add(cover);
    const top = Math.max(0, ...visits.map((v) => v || 0)), peak = top ? { hour: visits.indexOf(top), visits: top } : null;
    const dayStart = Date.parse(day + 'T00:00:00+09:00'), have = hs.some((h) => h);
    const cut = !!(srv && srv.pushFrom && dayStart < srv.pushFrom), unread = !!(srv && srv.pushErr && dayStart + DAY > srv.at - 2 * DAY);   // 서버는 최근 48시간의 발송 이력만 준다
    const near = (at) => { const h = srv.hours[kst(at).hourKey]; return h && h.v != null ? `${kst(at).hour}시대 ${num(h.v)}번` : ''; };
    /** 알림 하나를 문장으로 — 보낸 시간대와 그 앞뒤 시간대의 접속을 차례로 늘어놓는다(무엇이 알림 덕인지는 말하지 않는다). 예: '알림 「풍랑경보 발효」 760명에게 보냄(못 받은 기기 3) — 접속: 12시대 60번 · 13시대 420번 · 14시대 380번' */
    const pushText = (x) => { const seq = [near(x.at - HOUR), near(x.at), near(x.at + HOUR)].filter(Boolean); return `알림 「${x.title}」 ${num(x.count)}명에게 보냄${x.missed ? `(못 받은 기기 ${num(x.missed)})` : ''}${seq.length ? ` — 접속: ${seq.join(' · ')}` : ''}`; };
    const pushes = ((srv && srv.pushes) || []).filter((x) => kst(x.at).day === day).map((x) => ({ at: x.at, hm: hm(x.at), title: x.title, text: pushText(x) })), facts = [];
    if (visits.some((v) => v != null)) facts.push(`접속 ${num(totalVisits)}번${peak ? ` · 가장 붐빈 시간 ${peak.hour}시대(${num(peak.visits)}번)` : ''}.`);
    if (coverMin) facts.push(`요청 ${num(totalReqs)}건${totalSlow ? ` · 그 가운데 3초 넘게 걸린 요청 ${num(totalSlow)}건` : ''}(받아 온 ${coverMin >= 60 ? `약 ${Math.round(coverMin / 60)}시간` : `${coverMin}분`}치).`);
    if (pushes.length) facts.push(`알림을 ${pushes.length}번 보냈습니다(${pushes.slice(0, 3).map((x) => `${x.hm} 「${x.title}」`).join(', ')}${pushes.length > 3 ? ' 등' : ''}).`);
    if (unread) facts.push('⚠서버가 알림 발송 이력을 읽지 못해, 보낸 알림은 이 정리에 빠져 있을 수 있습니다.');
    if (cut && have) facts.push('이 날 보낸 알림 기록은 오래되어 일부가 지워졌습니다(보낸 알림 수를 말할 수 없습니다).');
    return { have, visits, reqs, slowReqs, cover, totalVisits, totalReqs, totalSlow, coverMin, peak, pushKnown: !cut && !unread, pushes: pushes.map((x) => ({ hm: x.hm, text: x.text })), lines: pushes.map((x) => ({ at: x.at, text: `${x.hm} ${x.text}` })), facts };
}

/** 하루 접속·요청을 알림에 붙일 한 구절로. 예: ' 접속 1,830번(가장 붐빈 13시대 420번).' · 자료가 없으면 '' @param {object} t dayTraffic 의 결과 @returns {string} [연계] ← report.mjs dayLine */
export function trafficLine(t) {
    return t && t.peak ? ` 접속 ${num(t.totalVisits)}번(가장 붐빈 ${t.peak.hour}시대 ${num(t.peak.visits)}번).${t.pushes.length ? ` 알림 ${t.pushes.length}번 보냄.` : ''}` : '';   // 접속이 하루 내내 0번이면 붙이지 않는다
}

/**
 * 방금 끝난 몇 시간의 접속·요청을 한 구절로(「몇 시간마다」 브리핑). 그 구간을 끝까지 받지 못했으면 어디까지의 값인지 밝힌다.
 * 예: rangeTraffic(srv, <15:00>, 3) → ' 접속 310번 · 요청 12,400건.' · 정각의 받아 오기를 놓쳤으면 ' 접속 290번(14:50 까지 받은 값) · 요청 11,900건(받아 온 170분치).' · 그 구간 자료가 없으면 ''
 * @param {object|undefined} srv @param {number} end 구간이 끝나는 정각(ms) @param {number} n 몇 시간 @returns {string}
 * [연계] ← report.mjs rangeLine
 */
export function rangeTraffic(srv, end, n) {
    const hs = Array.from({ length: n }, (_, i) => srv && srv.hours[kst(end - (n - i) * HOUR).hourKey]).filter(Boolean);
    const v = hs.filter((h) => h.v != null), r = hs.filter((h) => h.m > 0), cover = Math.round(r.reduce((a, h) => a + h.m, 0)), parts = [];
    // 접속 수는 마지막으로 받은 때의 값이다 — 구간이 끝난 뒤에 받은 적이 없으면 끝까지의 값이 아니다
    if (v.length) parts.push(`접속 ${num(v.reduce((a, h) => a + h.v, 0))}번${srv.at < end ? `(${kst(srv.at).day === kst(end - 1).day ? hm(srv.at) : kst(srv.at).hm} 까지 받은 값)` : ''}`);
    if (r.length) parts.push(`요청 ${num(r.reduce((a, h) => a + h.r, 0))}건${cover < n * 60 - 5 ? `(받아 온 ${cover}분치)` : ''}`);
    return parts.length ? ` ${parts.join(' · ')}.` : '';
}

/**
 * 한 주의 접속을 요일 × 3시간 칸으로 묶는다(붐비는 요일과 시간대).
 * 예: weekTraffic(srv, ['2026-12-09', …, '2026-12-15'], ['12/9 (수)', …]).grid[6].slots[4] → 630 (12~15시 접속 수, 자료가 없으면 null)
 * @param {object|undefined} srv @param {string[]} days 7일(오래된 날부터) @param {string[]} labels 날 이름 7개
 * @returns {{have:boolean, top:number, grid:Array<{label:string,slots:Array<number|null>}>, fact:string}} top = 가장 큰 칸의 값(색의 밝기를 정한다)
 * [연계] ← report.mjs weekReport / → index.html 분석(한 주)
 */
export function weekTraffic(srv, days, labels) {
    let top = 0, best = '';
    const grid = days.map((d, di) => ({ label: labels[di], slots: Array.from({ length: 8 }, (_, i) => {
        const vs = [0, 1, 2].map((j) => srv && srv.hours[`${d}T${p2(i * 3 + j)}`]).filter((h) => h && h.v != null);
        if (!vs.length) return null;
        const v = vs.reduce((a, h) => a + h.v, 0);
        if (v > top) { top = v; best = `${labels[di]} ${i * 3}~${i * 3 + 3}시`; }
        return v;
    }) }));
    return { have: grid.some((g) => g.slots.some((x) => x != null)), top, grid, fact: top ? `접속이 가장 많았던 시간대는 ${best}입니다(${num(top)}번).` : '' };
}
