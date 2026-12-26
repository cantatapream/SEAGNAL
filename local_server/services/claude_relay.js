/**
 * ============================================================================
 * 파일명: local_server/services/claude_relay.js
 * 역할  : 관리자 센터 「클로드」 방의 중계소 — 사장님이 앱에서 쓴 글을 클라우드 Claude 세션(예약 작업)에 전달하고,
 *         세션의 답·조치·「정하실 것」과 예약 작업 현황을 받아 보관했다가 화면과 관리자 푸시로 내보낸다.
 *         (초보자용: 서버는 「대화방 공책」을 들고 있다. 글이 오면 세션을 깨우고, 세션이 와서 공책을 읽고 답을 적어 간다.
 *          바깥에서 깨운 세션은 늘 새 세션이라 앞 대화를 모른다 — 그래서 공책(앞 대화 전체)을 통째로 내어 준다.)
 *         설계안(명세): services/claude_relay.design.md — §3.3 대기 중 상태 변화 표 · §7 알림 · §8 안전.
 * ----------------------------------------------------------------------------
 * [사용자 확정 2026-12-15 원문 — 설계안 §0]
 *   「네이티브 앱에서 그 세션에 대해서 얘기를 하면 그 내가 요구한 내용이 세션으로 전달돼서 그 세션 대화 내용이 다시 네이티브 앱으로 전달되도록」
 *   「예약된 세션에서 어떤 답변이 왔다. 어떤 조치가 이루어졌다. 이런 부분이 알림을 통해서 왔으면 좋겠어. 앱으로.」
 *
 * [무엇을 들고 있나 — DATA_DIR/claude_relay_state.json (재시작에도 남게)]
 *   channel   : 'off'|'autorun' — 전용 깨우기 주소(CLAUDE_RELAY_*)가 없을 때 법령 자동 반영 창구(NARIYA_ROUTINE_*)를 같이 쓸지(관리자 화면에서 켠다).
 *   rooms     : [{id, title, createdAt, updatedAt, closed, branch, active(run_id|null), msgs:[{id, role:'admin'|'claude'|'note', text, at, run_id, pr_url?, failed?}]}]
 *               admin 글의 run_id = 그 글을 가져간 일감(null = 아직 대기). note = 진행 글·안내(일감마다 한 줄).
 *   jobs      : [{run_id, kind:'ask'|'tasks'(tasks = 연결 시험 — 이름은 옛 쓰임에서 왔다. 깨우는 신호의 글이라 바꾸지 않는다), room, status, at, firedAt, claimedAt, lastSeen, doneAt, session_url, error, msgIds}] 최근 100개
 *               status: firing(깨우는 중) → fired(전달됨)|unknown(전달 여부 모름) → working(작업 중) → done|failed|lost(시작 안 됨·응답 없음)
 *   decisions : [{id, room, run_id, title, background, options, why, at, answer:{choice,label,text,at}|null, handledAt}] 「정하실 것」
 *   reports   : [{id, task, run_id, stage:'start'|'progress'|'done'|'failed', text, at, pr_url, session_url}] 작업 보고함(최근 200줄)
 *   tasks     : {at, every, list:[{name, enabled, schedule, next, last_status, last_at}]}|null — 예약 작업 목록(uploadTasks 가 받아 둔다. every = 올리는 쪽이 알려 준 주기(시간))
 *   taskInfo  : {<작업 번호 trig_…>: {about, ver, runs:[{session, at, status, text, cut, none, got}] 최근 8개(글자 수 합 32,000자 안)}} (실행 하나의 짝 = session + at — 한 세션에 이어 붙는 작업은 세션 번호가 그대로라 시각까지 봐야 새 실행을 가린다) — 작업을 눌렀을 때 펼쳐 보일 것(uploadTaskInfo 가 받아 둔다. 목록에서 빠진 작업은 지운다)
 *   probeError: {at, error}|null — 마지막 연결 시험(같이 쓰기 켜기)이 실패한 까닭
 *   fires · pushes : 최근 1시간의 깨우기·푸시 시각(시간당 상한용) · pushFail : 마지막으로 푸시가 한 통도 못 나간 일
 *
 * [연계]
 *  - 사용하는 파일 : services/admin_push.js sendAdminPush(푸시 — 운영 seagnal-server 일 때만, 쓸 때 require. 이 파일은 그 함수만 부른다)
 *                    · services/nariya_autorun.js sameKey·cleanText(열쇠 비교·글 다듬기 — 규칙을 한 곳에만 두려고 빌려 쓴다)
 *                    · Node 내장 fetch(예약 작업 깨우기 POST)
 *  - 환경 변수     : CLAUDE_RELAY_FIRE_URL · CLAUDE_RELAY_TOKEN(전용 창구 — 있으면 이것을 쓴다) · NARIYA_ROUTINE_FIRE_URL · NARIYA_ROUTINE_TOKEN(channel 'autorun' 일 때)
 *                    · NARIYA_AUTOMATION_TOKEN(세션이 서버를 부를 때 쓰는 열쇠 — 32자 이상) · FLY_APP_NAME
 *                    · TIDE_YEAR_AUTOMATION_TOKEN(예약 작업 목록 올리기 문만 이 열쇠도 받는다 — requireTasksKey)
 *  - 서버 API      : routes/claude_relay.js (관리자: /api/admin/claude-relay/* · 세션: /api/claude-relay/*)
 *  - 나를 부르는 곳 : routes/claude_relay.js · server.js(시작 때 start() — 1분 점검 시계)
 *  - 검사          : scripts/test_claude_relay.js (설계안 §3.3 표 1:1)
 * [로드 순서] require 부작용 없음. 기본 인스턴스는 처음 쓸 때 만든다. start() 를 불러야 1분 점검 시계가 돈다.
 * ============================================================================
 */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { sameKey, cleanText } = require('./nariya_autorun');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DEFAULT_FILE = path.join(DATA_DIR, 'claude_relay_state.json');
// 5분: 이 상한이 없으면 깨우기는 됐는데 세션이 뜨지 못했을 때 그 대화방이 영원히 「전달됨」으로 묶여 대기 글이 다시는 안 나간다(설계안 §3.3 #5).
const CLAIM_WAIT_MS = 5 * 60000;
// 30분: 이 상한이 없으면 세션이 끝 보고를 못 하고 죽었을 때 그 대화방이 영원히 「작업 중」으로 묶인다(§3.3 #11). 세션은 진행 글로 살아 있음을 알린다.
const SILENT_MS = 30 * 60000;
// 60초: 이 상한이 없으면 응답이 안 오는 연결 하나가 그 대화방을 「깨우는 중」으로 붙든다(§3.3 #4).
const FIRE_TIMEOUT_MS = 60000;
// 시간당 20번: 이 상한이 없으면 고장으로 깨우기가 되풀이될 때 구독 사용량을 다 써 버린다(클로드 쪽 한도는 예약 작업 하나당 시간당 30번 — §3.3 #16).
const FIRE_PER_HOUR = 20;
// 시간당 20통: 이 상한이 없으면 고장 난 세션이 보고를 쏟아낼 때 관리자 휴대폰이 푸시로 덮인다(넘으면 화면에만 — §7).
const PUSH_PER_HOUR = 20;
// 시간당 10통: 작업 보고 푸시는 대화방 답 푸시와 따로 센다 — 이 상한이 없으면(또는 같이 세면) 보고를 쏟아내는 세션 하나가 진짜 답 알림을 한 시간 막는다(독립 검토 M2).
const REPORT_PUSH_PER_HOUR = 10;
// 2초: 이 상한이 없으면 [보내기]를 연달아 두 번 눌렀을 때 같은 글이 두 번 전달된다(§3.3 #15).
const DUP_MS = 2000;
// 크기 상한 — 이 상한들이 없으면 상태 파일이 끝없이 커져 서버가 시작할 때마다 통째로 읽고 쓰는 시간이 늘어난다(§3.2).
//   about·runText·runs: 예약 작업을 눌렀을 때 보일 「하는 일」과 최근 실행의 답 글. 답 글은 올리는 세션이 손으로 옮겨 적으므로(도구 결과를 파일로 못 받는다) 길게 받을수록 그 세션이 느리고 비싸진다 — 그래서 앞 8,000자·최근 8번까지만 둔다(통보문 점검의 긴 답이 5,500자쯤 — 2026-12-15 실측). 8번 = 화면의 「실행 기록」 줄 수(6시간마다 도는 작업의 이틀 치 — 사용자 2026-12-15 23:39 「리스트가 한개밖에 안보이네?」로 3 → 8).
//   runChars: 한 작업이 쌓아 두는 답 글의 글자 수 합 — 이 상한이 없으면 runs 를 8 로 늘린 만큼 상태 파일의 최악 크기도 8/3 배가 된다(작업 30 × 8번 × 8,000자). 넘으면 오래된 실행부터 밀어낸다(가장 최근 것 하나는 늘 남긴다). 답이 짧은 작업은 8번, 8,000자를 꽉 채우는 작업은 4번이 남는다.
//   infoTasks: 설명·답 글을 받아 두는 작업 수 — 이 상한이 없으면 목록 열쇠를 가진 쪽이 작업 100개에 글을 가득 채워 상태 파일을 몇 MB 로 키울 수 있다(독립 검토 실측: 답 글 4,000자일 때 3.8MB).
const LIMITS = { text: 8000, title: 60, msgs: 200, rooms: 50, jobs: 100, reports: 200, decisions: 10, openDecisions: 20, options: 4, optLen: 80, tasks: 100, history: 60000, about: 600, runText: 8000, runs: 8, runChars: 32000, infoTasks: 30 };
const PROD_APP = 'seagnal-server';   // 운영 앱 이름(fly.toml). 스테이징·개발은 깨우기·푸시 안 함(nariya_autorun 과 같은 까닭).
const RUN_ID_RE = /^[A-Za-z0-9._:-]{1,64}$/;
const PR_URL_RE = /^https:\/\/github\.com\/cantatapream\/SEAGNAL\/pull\/\d+$/;
const BRANCH_RE = /^claude\/relay-[A-Za-z0-9_-]{1,70}$/;   // 세션 지침이 정한 꼴만(claude/relay-<방>-<일감>) — 「..」·빗금·엉뚱한 가지 이름을 다음 세션에 넘기지 않는다
const SESSION_URL_RE = /^https:\/\/claude\.ai\/[A-Za-z0-9._\/?=&%-]{1,200}$/;
const TRIG_ID_RE = /^trig_[A-Za-z0-9]{8,40}$/;                    // 예약 작업 번호(목록 도구가 주는 id)
const SESSION_ID_RE = /^(?:cse|session)_[A-Za-z0-9]{8,60}$/;      // 마지막 실행의 세션 번호(목록 도구의 last_run.session_id)
const ACTIVE = ['firing', 'fired', 'unknown', 'working'];
const STAGES = ['start', 'progress', 'done', 'failed'];

/** ms → 'YYYY-MM-DDTHH:mm:ss+09:00'(KST). 예: 0 → '1970-01-01T09:00:00+09:00'. @param {number} ms @returns {string|null} */
function iso(ms) { return Number.isFinite(ms) ? new Date(ms + 9 * 3600000).toISOString().slice(0, 19) + '+09:00' : null; }
const isPlain = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
/** 빈 상태. [연계] ← readState */
function blank() { return { v: 1, seq: 0, channel: 'off', rooms: [], jobs: [], decisions: [], reports: [], tasks: null, taskInfo: {}, probeError: null, fires: [], pushes: [], reportPushes: [], pushFail: null }; }
/** 글을 다듬는다 — 문자열이 아니면 '', 위험 문자 빼고 n 자까지. 예: txt(' a\u0000b ', 10) → 'ab' @param {*} v @param {number} n @returns {string} */
const txt = (v, n) => (typeof v === 'string' ? cleanText(v, n).trim() : '');

/**
 * 상태 파일을 읽는다. 없으면 빈 상태. 깨졌으면 `.corrupt-<ms>` 로 옮겨 두고 빈 상태(대화 기록을 조용히 잃지 않게 옮겨 둔다).
 * 예: readState('/없는/파일', 0) → {state: blank(), error: null}
 * @param {string} file @param {number} nowMs @returns {{state:object, error:string|null}} [연계] ← createRelay.load
 */
function readState(file, nowMs) {
    let raw;
    try {
        if (!fs.existsSync(file)) return { state: blank(), error: null };
        raw = fs.readFileSync(file, 'utf8');
    } catch (e) {
        console.error('[claude_relay] 상태 파일을 읽지 못해 빈 상태로 시작:', e && e.message);
        return { state: blank(), error: '읽기 실패: ' + String((e && e.message) || e).slice(0, 120) };
    }
    try {
        const o = JSON.parse(raw);
        if (!isPlain(o) || o.v !== 1) throw Error('형식이 맞지 않음');
        const s = Object.assign(blank(), o);
        for (const k of ['rooms', 'jobs', 'decisions', 'reports', 'fires', 'pushes', 'reportPushes']) if (!Array.isArray(s[k])) s[k] = [];
        s.rooms = s.rooms.filter((r) => isPlain(r) && typeof r.id === 'string' && Array.isArray(r.msgs));
        for (const r of s.rooms) r.msgs = r.msgs.filter((m) => isPlain(m) && typeof m.text === 'string');
        s.decisions = s.decisions.filter(isPlain);
        s.jobs = s.jobs.filter((j) => isPlain(j) && typeof j.run_id === 'string');
        if (s.channel !== 'autorun') s.channel = 'off';
        // 목록·설명 칸이 어긋난 파일(손으로 고친 것 등)에서도 던지지 않게 고른다 — 안 고르면 3시간마다 목록 올리기가 계속 500 이 된다.
        if (s.tasks && !(isPlain(s.tasks) && Array.isArray(s.tasks.list))) s.tasks = null;
        if (s.tasks) s.tasks.list = s.tasks.list.filter((t) => isPlain(t) && typeof t.name === 'string');
        const info = isPlain(s.taskInfo) ? s.taskInfo : {};
        s.taskInfo = {};
        for (const k of Object.keys(info)) {
            const e = info[k];
            if (!TRIG_ID_RE.test(k) || !isPlain(e)) continue;
            s.taskInfo[k] = { about: typeof e.about === 'string' ? e.about : '', ver: typeof e.ver === 'string' ? e.ver : '',
                runs: (Array.isArray(e.runs) ? e.runs : []).filter((r) => isPlain(r) && typeof r.session === 'string' && typeof r.text === 'string') };
        }
        return { state: s, error: null };
    } catch (e) {
        const moved = file + '.corrupt-' + nowMs;
        try { fs.renameSync(file, moved); } catch (e2) { console.error('[claude_relay] 깨진 상태 파일을 옮기지 못함:', e2 && e2.message); }
        console.error('[claude_relay] 상태 파일이 깨져 ' + path.basename(moved) + ' 로 옮기고 빈 상태로 시작:', e && e.message);
        return { state: blank(), error: '깨진 파일 → ' + path.basename(moved) };
    }
}

/**
 * 세션이 보낸 「정하실 것」 목록을 검사해 실을 것만 남긴다(제목 없는 것·보기 2개 미만은 버린다 — 버튼으로 답할 수 없다).
 * 예: cleanDecisions([{title:'가지 이름', options:['A(추천)','B']}]) → [{title:'가지 이름', background:'', options:['A(추천)','B'], why:''}]
 * @param {*} a @returns {Array<{title:string, background:string, options:string[], why:string}>} [연계] ← done
 */
function cleanDecisions(a) {
    if (!Array.isArray(a)) return [];
    return a.filter(isPlain).map((d) => ({
        title: txt(d.title, 200), background: txt(d.background, 1500), why: txt(d.why, 600),
        options: (Array.isArray(d.options) ? d.options : []).map((x) => txt(x, LIMITS.optLen)).filter(Boolean).slice(0, LIMITS.options),
    })).filter((d) => d.title && d.options.length >= 2).slice(0, LIMITS.decisions);
}

/**
 * 올라온 예약 작업 목록을 검사한다(이름 없는 줄은 버린다. 배열이 아니면 null).
 * id(작업 번호)·ver(지침이 마지막으로 바뀐 때)·session(마지막 실행의 세션 번호)은 「눌러서 안 보기」에 쓴다 — 꼴이 틀리면 빈 글(그 줄은 눌러도 펼쳐지지 않는다). 같은 id 가 두 번 오면 뒤의 것은 id 를 비운다.
 * 예: cleanTasks([{name:'밤 판', enabled:true, last_status:'성공'}]) → [{name:'밤 판', enabled:true, schedule:'', next:'', last_status:'성공', last_at:'', id:'', ver:'', session:''}]
 * @param {*} a @returns {object[]} [연계] ← uploadTasks
 */
function cleanTasks(a) {
    if (!Array.isArray(a)) return null;
    const seen = new Set();
    return a.filter(isPlain).map((t) => {
        const id = typeof t.id === 'string' && TRIG_ID_RE.test(t.id) && !seen.has(t.id) ? t.id : '';
        if (id) seen.add(id);
        return {
            name: txt(t.name, 80), enabled: t.enabled === true, schedule: txt(t.schedule, 80), next: txt(t.next, 40),
            last_status: txt(t.last_status, 40), last_at: txt(t.last_at, 40),
            id, ver: txt(t.ver, 40), session: typeof t.session === 'string' && SESSION_ID_RE.test(t.session) ? t.session : '',
        };
    }).filter((t) => t.name).slice(0, LIMITS.tasks);
}

/**
 * 중계소 인스턴스를 만든다(시험은 시계·fetch·푸시·환경을 주입한다).
 * 예: const r = createRelay({file:'/tmp/s.json', env:{FLY_APP_NAME:'seagnal-server', …}}); await r.ask({text:'안녕'})
 * @param {object} [o] file·now·fetch·push·env·setTick(1분 시계)·clearTick
 * @returns {object} ask·retry·closeRoom·answer·uploadTasks·uploadTaskInfo·taskView·setChannel·claim·progress·done·report·note·sweep·view·roomView·start·requireAutomation·requireTasksKey
 * [연계] ← forDefault(운영 싱글톤) · scripts/test_claude_relay.js
 */
function createRelay({
    file = DEFAULT_FILE,
    now = Date.now,
    fetch: doFetch = (url, init) => fetch(url, init),
    push = (t, b, d) => require('./admin_push').sendAdminPush(t, b, d),
    env = process.env,
    setTick = (fn, ms) => { const t = setInterval(fn, ms); if (t && t.unref) t.unref(); return t; },
} = {}) {
    let state = null, readError = null, saveError = null, tick = null;

    function load() {
        if (!state) { const r = readState(file, now()); state = r.state; if (r.error) readError = { at: now(), error: r.error }; }
        return state;
    }
    /** 원자적으로 쓴다(임시 파일 → 이름 바꾸기). 실패해도 메모리 상태로 계속 간다(콘솔 + view 에 오류). */
    function save() {
        const tmp = file + '.' + process.pid + '.tmp';
        try {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(tmp, JSON.stringify(state));
            fs.renameSync(tmp, file);
            saveError = null;
        } catch (e) {
            try { fs.unlinkSync(tmp); } catch (_) { /* 임시 파일이 안 생겼으면 지울 것도 없다 */ }
            saveError = { at: now(), error: String((e && e.message) || e).slice(0, 120) };
            console.error('[claude_relay] 상태 저장 실패(재시작하면 대화 기록이 사라질 수 있음):', e && e.message);
        }
    }
    const isProd = () => env.FLY_APP_NAME === PROD_APP;
    /** 지금 쓸 깨우기 창구. 전용이 있으면 전용, 없고 관리자가 켰으면 자동 반영 창구, 둘 다 아니면 null. [연계] ← fire · view */
    function channel(probe) {
        if (env.CLAUDE_RELAY_FIRE_URL && env.CLAUDE_RELAY_TOKEN) return { url: env.CLAUDE_RELAY_FIRE_URL, token: env.CLAUDE_RELAY_TOKEN, via: 'own' };
        const c = load().channel;   // 'probing'(연결 시험 중)에는 시험 일감만 이 창구를 쓴다
        if ((c === 'autorun' || (probe && c === 'probing')) && env.NARIYA_ROUTINE_FIRE_URL && env.NARIYA_ROUTINE_TOKEN) return { url: env.NARIYA_ROUTINE_FIRE_URL, token: env.NARIYA_ROUTINE_TOKEN, via: 'autorun' };
        return null;
    }
    const nextId = (p) => p + (++load().seq);
    // 뒤 16글자는 무작위 64비트 — 번호만 맞으면 claim·done 이 통과하므로 같은 열쇠를 가진 다른 세션이 맞힐 수 없게 한다(독립 검토 M1).
    const newRunId = () => 'cr-' + iso(now()).slice(0, 16).replace(/[-T:]/g, '') + '-' + crypto.randomBytes(8).toString('hex');
    const roomOf = (id) => load().rooms.find((r) => r.id === id) || null;
    const jobOf = (id) => load().jobs.find((j) => j.run_id === id) || null;
    const activeJob = (room) => { const j = room && room.active ? jobOf(room.active) : null; return j && ACTIVE.includes(j.status) ? j : null; };
    /** 최근 1시간 안의 시각만 남긴 뒤 개수를 센다. [연계] ← fire · notify */
    function lastHour(key) { const s = load(); s[key] = s[key].filter((t) => Number.isFinite(t) && now() - t < 3600000); return s[key].length; }

    /** 대화방에 글 한 줄을 붙인다(200개가 넘으면 오래된 것부터 뺀다). @returns {object} 붙인 글 [연계] ← ask · progress · done · lose */
    function addMsg(room, m) {
        const msg = Object.assign({ id: nextId('m'), at: now(), run_id: null }, m);
        room.msgs.push(msg);
        // 오래된 것부터 빼되, 아직 세션에 전달 안 된 사장님 글은 빼지 않는다(전달도 안 됐는데 사라지면 안 된다 — 대기 글 상한은 ask 가 따로 막는다).
        while (room.msgs.length > LIMITS.msgs) {
            const i = room.msgs.findIndex((m) => m !== msg && !(m.role === 'admin' && !m.run_id));
            if (i < 0) break;
            room.msgs.splice(i, 1);
        }
        room.updatedAt = msg.at;
        return msg;
    }
    /** 일감 하나의 진행 글은 한 줄만 둔다(새 글이 오면 그 줄을 바꾼다 — 진행 글이 대화를 덮지 않게). [연계] ← progress · fire · lose */
    function setNote(room, run_id, text) {
        const old = room.msgs.find((m) => m.role === 'note' && m.run_id === run_id);
        if (old) { old.text = text; old.at = now(); room.updatedAt = old.at; return old; }
        return addMsg(room, { role: 'note', text, run_id });
    }

    /**
     * 관리자 푸시(운영만, 시간당 20통). 한 통도 못 나갔으면 pushFail 에 남겨 화면이 알리게 한다(조용함이 이상 없음처럼 보이지 않게).
     * 예: notify('🤖 클로드 답변 — 시험', '안녕하세요', {type:'claude_relay_answer'})
     * @param {string} title @param {string} body @param {object} data @param {'pushes'|'reportPushes'} [bucket] 어느 상한으로 셀지(작업 보고는 따로 — 시간당 10통)
     * @returns {Promise<{sent:boolean, why?:string}>} [연계] → push(admin_push.sendAdminPush — data.adminScreen 이 누르면 열 관리자 화면)
     */
    async function notify(title, body, data, bucket) {
        const s = load(), key = bucket || 'pushes', cap = key === 'pushes' ? PUSH_PER_HOUR : REPORT_PUSH_PER_HOUR;
        if (!isProd()) { console.log('[claude_relay] 운영 아님 — 관리자 푸시 생략: ' + title); return { sent: false, why: 'not_prod' }; }
        if (lastHour(key) >= cap) {
            // 상한에 걸려 안 보낸 것도 화면이 알 수 있게 남긴다 — 조용히 빠지면 「알림이 없으니 아무 일 없다」로 보인다.
            console.warn('[claude_relay] 시간당 푸시 상한 — 화면에만 남김: ' + title);
            s.pushFail = { at: now(), title, error: `한 시간 알림 상한(${cap}통)을 넘어 보내지 않았습니다` }; save();
            return { sent: false, why: 'rate' };
        }
        s[key].push(now());
        let err = null;
        try {
            const r = await push(title, String(body || '').slice(0, 600), Object.assign({ adminScreen: 'claude' }, data));
            if (!(r && r.sent > 0)) err = '받은 기기 0대';
        } catch (e) { err = String((e && e.message) || e).slice(0, 120); }
        if (err) { console.error('[claude_relay] 푸시 실패:', title, err); s.pushFail = { at: now(), title, error: err }; }
        else s.pushFail = null;
        save();
        return { sent: !err, why: err || undefined };
    }

    /** 그 일감이 가져갔던 사장님 글을 다시 「대기」로 돌린다(다시 보내면 새 세션이 받게). [연계] ← fire(실패) · done(실패) · lose */
    function release(job) {
        const room = roomOf(job.room);
        if (room) for (const m of room.msgs) if (m.role === 'admin' && m.run_id === job.run_id) m.run_id = null;
        for (const d of load().decisions) if (d.served && d.served.run_id === job.run_id) d.served = null;   // 그 일감이 받아 간 결정 답도 다시 「전달 전」으로
    }
    /** 일감을 끝난 것으로 치고 대화방을 푼다. [연계] ← fire(실패) · done · lose */
    function finish(job, status, error) {
        job.status = status; job.doneAt = now(); if (error) job.error = error;
        const room = roomOf(job.room);
        if (room && room.active === job.run_id) room.active = null;
    }
    /** 응답 없는 일감을 「잃음」으로 치고 알린다(§3.3 #5·#11). [연계] ← sweep */
    async function lose(job, why) {
        release(job); finish(job, 'lost', why);
        const s = load(), room = roomOf(job.room);
        if (room) setNote(room, job.run_id, '⚠ ' + why + ' — [다시 보내기]를 눌러 주세요.');
        // 연결 시험(같이 쓰기 켜기) 일감이 응답 없이 끝났으면 창구를 켜지 않는다 — 안내 문단이 없는 예약 작업을 계속 깨우게 두지 않는다.
        const probeFailed = job.probe && s.channel === 'probing';
        if (probeFailed) { s.channel = 'off'; s.probeError = { at: now(), error: '연결 시험 실패 — 세션이 응답하지 않아 「같이 쓰기」를 켜지 않았습니다. 예약 작업 지침에 안내 문단이 들어갔는지 확인해 주세요.' }; }
        save();
        if (room) await notify('⚠ 클로드 작업 실패 — ' + room.title, why, { type: 'claude_relay_failed', room: room.id });
        else if (probeFailed) await notify('⚠ 클로드 연결 시험 실패', '세션이 응답하지 않아 「같이 쓰기」를 켜지 않았습니다. 예약 작업 지침에 안내 문단이 들어갔는지 확인해 주세요.', { type: 'claude_relay_failed' });
    }

    /**
     * 예약 작업을 깨운다(§3.1-2). 신호에는 일감 번호만 싣는다 — 글은 세션이 claim 으로 꺼내 간다(신호 크기 한도를 확인하지 못했다).
     * 예: fire('ask', room) → {fired:true, run_id:'cr-…'} · 설정 전 → {fired:false, why:'no_config'}
     * @param {'ask'|'tasks'} kind @param {?object} room @param {{probe?:boolean}} [o] probe = 「같이 쓰기」 연결 시험 일감(창구가 아직 '시험 중'이어도 깨운다)
     * @returns {Promise<{fired:boolean, why?:string, run_id?:string}>}
     * [연계] ← kick · setChannel → fetch(깨우기 주소) · notify
     */
    async function fire(kind, room, o) {
        const s = load(), probe = !!(o && o.probe);
        if (!isProd()) return { fired: false, why: 'not_prod' };
        const ch = channel(probe);
        if (!ch) return { fired: false, why: 'no_config' };
        if (lastHour('fires') >= FIRE_PER_HOUR) return { fired: false, why: 'rate' };
        const job = { run_id: newRunId(), kind, room: room ? room.id : null, status: 'firing', at: now(), firedAt: null, claimedAt: null, lastSeen: null, doneAt: null, session_url: null, error: null, msgIds: [], decRevs: {}, via: ch.via, probe: probe || undefined };
        s.jobs.push(job);
        if (s.jobs.length > LIMITS.jobs) s.jobs = s.jobs.filter((j, i) => ACTIVE.includes(j.status) || i >= s.jobs.length - LIMITS.jobs);
        s.fires.push(now());
        // 새 일감이 나가면 그 대화방의 옛 진행·실패 줄은 지운다 — 「[다시 보내기]를 눌러 주세요」가 다시 보낸 뒤에도 남아 있으면 안 된다.
        if (room) { room.active = job.run_id; room.msgs = room.msgs.filter((m) => m.role !== 'note'); }
        save();
        let error = null, timedOut = false, session_url = null;
        try {
            const res = await doFetch(ch.url, {
                method: 'POST',
                headers: { Authorization: 'Bearer ' + ch.token, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'experimental-cc-routine-2026-04-01', 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: `claude-relay run_id=${job.run_id} kind=${kind}` }),
                signal: AbortSignal.timeout(FIRE_TIMEOUT_MS),
            });
            if (!res || !res.ok) error = 'HTTP ' + (res ? res.status : '응답 없음');
            else {
                let j = null;
                try { j = await res.json(); } catch (e) { console.warn('[claude_relay] 깨우기 응답이 JSON 이 아님 — 세션 링크 없이 계속:', e && e.message); }
                if (j && typeof j.claude_code_session_url === 'string' && SESSION_URL_RE.test(j.claude_code_session_url)) session_url = j.claude_code_session_url;
            }
        } catch (e) {
            timedOut = !!e && (e.name === 'TimeoutError' || e.name === 'AbortError');
            error = timedOut ? '시간초과' : '연결 실패: ' + String((e && e.message) || e).slice(0, 80);
        }
        if (session_url) job.session_url = session_url;
        // 응답을 기다리는 사이 세션이 이미 claim 했거나 끝냈으면(§3.3 #4) 전달된 것이다 — 그 상태를 덮지 않는다.
        if (job.status !== 'firing') { save(); return { fired: true, run_id: job.run_id }; }
        if (!error || timedOut) {
            job.status = timedOut ? 'unknown' : 'fired'; job.firedAt = now();
            if (room) setNote(room, job.run_id, timedOut ? '전달 여부를 확인하지 못했습니다 — 세션이 시작하면 바뀝니다.' : '세션에 전달했습니다 — 시작을 기다리는 중.');
            save();
            return { fired: true, run_id: job.run_id, unknown: timedOut };
        }
        console.error('[claude_relay] 세션 깨우기 실패:', error);
        release(job); finish(job, 'failed', error);
        if (room) setNote(room, job.run_id, '⚠ 세션에 전달하지 못했습니다(' + error + ') — [다시 보내기]를 눌러 주세요.');
        save();
        if (room) await notify('⚠ 클로드 전달 실패 — ' + room.title, '세션을 깨우지 못했습니다(' + error + '). 앱에서 [다시 보내기]를 눌러 주세요.', { type: 'claude_relay_failed', room: room.id });
        return { fired: false, why: 'fire_failed', error };
    }

    /** 대화방에 세션이 가져갈 것(대기 글·답이 달린 「정하실 것」)이 있는가. [연계] ← kick · view */
    function waiting(room) {
        const s = load();
        // 결정 답은 「아직 어느 세션도 받아 가지 않은 답」만 센다 — 세션이 받아 가고도 처리하지 못한 답을 또 세면,
        //   그 세션이 끝날 때마다 같은 답으로 새 세션이 뜬다(독립 검토 높음: 글 1·답 1로 세션 20개). 답을 고치면(rev 가 바뀌면) 다시 센다.
        return room.msgs.filter((m) => m.role === 'admin' && !m.run_id).length
            + s.decisions.filter((d) => d.room === room.id && d.answer && !d.handledAt && !(d.served && d.served.rev === d.rev)).length;
    }
    /**
     * 쉬는 대화방에 가져갈 것이 있으면 세션을 깨운다. 작업 중이면 깨우지 않는다 — 한 대화방에 한 번에 세션 하나(§3.2).
     * 예: kick(room) → {fired:true, run_id} · 작업 중 → {fired:false, why:'busy'}
     * @returns {Promise<object>} [연계] ← ask · answer · retry · done → fire
     */
    async function kick(room) {
        if (activeJob(room)) return { fired: false, why: 'busy' };
        if (!waiting(room)) return { fired: false, why: 'nothing' };
        return fire('ask', room);
    }

    /**
     * 사장님 글을 받는다(§3.3 #1·#7·#15·#16·#17). 대화방이 없으면 새로 만든다.
     * 예: ask({text:'어젯밤 브리핑 세션 어떻게 됐어?'}) → {ok:true, room:'r1', msg:'m2', fire:{fired:true, run_id:'cr-…'}}
     * @param {{room?:string, title?:string, text:string}} b @returns {Promise<object>} [연계] ← routes POST /api/admin/claude-relay/ask → kick
     */
    async function ask(b) {
        const s = load();
        if (!isPlain(b) || typeof b.text !== 'string') return { ok: false, status: 400, error: '글이 없습니다.' };
        if (b.text.length > LIMITS.text) return { ok: false, status: 400, error: `글이 너무 깁니다 — ${LIMITS.text.toLocaleString('ko-KR')}자까지 보낼 수 있습니다.` };
        const text = txt(b.text, LIMITS.text);
        if (!text) return { ok: false, status: 400, error: '글이 없습니다.' };
        let room = b.room ? roomOf(String(b.room)) : null;
        if (b.room && !room) return { ok: false, status: 404, error: '없는 대화방입니다.' };
        // 같은 글 연달아 두 번(§3.3 #15) — 새 대화방 요청이면 방금 만든 방에서 찾는다.
        const dupIn = room ? [room] : s.rooms;
        for (const r of dupIn) {
            const last = r.msgs.filter((m) => m.role === 'admin').pop();
            if (last && last.text === text && now() - last.at < DUP_MS) return { ok: true, dup: true, room: r.id, msg: last.id, fire: { fired: false, why: 'dup' } };
        }
        if (!room) {
            const open = s.rooms.filter((r) => !r.closed);
            if (open.length >= LIMITS.rooms) return { ok: false, status: 409, error: `열린 대화방이 ${LIMITS.rooms}개입니다 — 안 쓰는 대화방을 보관해 주세요.` };
            room = { id: nextId('r'), title: txt(b.title, LIMITS.title) || text.replace(/\s+/g, ' ').slice(0, 30), createdAt: now(), updatedAt: now(), closed: false, branch: null, active: null, msgs: [] };
            s.rooms.push(room);
            // 닫은 방까지 합쳐 상한을 넘으면 가장 오래 전에 닫은 방부터 지운다(열린 방은 지우지 않는다).
            while (s.rooms.length > LIMITS.rooms) {
                const old = s.rooms.filter((r) => r.closed && !activeJob(r)).sort((a, c) => a.updatedAt - c.updatedAt)[0];
                if (!old) break;
                s.rooms.splice(s.rooms.indexOf(old), 1);
                s.decisions = s.decisions.filter((d) => d.room !== old.id);
            }
        }
        if (room.msgs.filter((m) => m.role === 'admin' && !m.run_id).length >= LIMITS.msgs) return { ok: false, status: 409, error: `전달 안 된 글이 ${LIMITS.msgs}개입니다 — 세션 연결을 먼저 확인해 주세요.` };
        room.closed = false;
        const msg = addMsg(room, { role: 'admin', text });
        save();
        const f = await kick(room);
        return { ok: true, room: room.id, msg: msg.id, fire: f };
    }

    /** [다시 보내기] — 쉬는 대화방의 대기 글을 다시 전달한다. [연계] ← routes POST …/rooms/:id/retry → kick */
    async function retry(roomId) {
        const room = roomOf(String(roomId));
        if (!room) return { ok: false, status: 404, error: '없는 대화방입니다.' };
        const f = await kick(room);
        return { ok: true, room: room.id, fire: f };
    }
    /** 대화방을 닫거나 다시 연다(닫은 방은 목록 아래로 가고, 상한을 넘으면 오래된 것부터 지워진다). [연계] ← routes POST …/rooms/:id/close */
    function closeRoom(roomId, closed) {
        const room = roomOf(String(roomId));
        if (!room) return { ok: false, status: 404, error: '없는 대화방입니다.' };
        room.closed = closed !== false; save();
        return { ok: true, room: room.id, closed: room.closed };
    }

    /**
     * 「정하실 것」에 답한다(보기 번호 또는 글). 처리되기 전에는 답을 바꿀 수 있다. 답하면 그 대화방의 세션을 깨운다(작업 중이면 끝난 뒤).
     * 예: answer('d3', {choice:0}) → {ok:true, id:'d3', fire:{fired:true,…}}
     * @param {string} id @param {{choice?:number, text?:string}} b @returns {Promise<object>} [연계] ← routes POST …/decisions/:id/answer → kick
     */
    async function answer(id, b) {
        const d = load().decisions.find((x) => x.id === String(id));
        if (!d) return { ok: false, status: 404, error: '없는 결정입니다.' };
        if (d.handledAt) return { ok: false, status: 409, error: '이미 처리된 결정입니다.' };
        const choice = Number.isInteger(b && b.choice) && b.choice >= 0 && b.choice < d.options.length ? b.choice : null;
        const text = txt(b && b.text, 1000);
        if (choice === null && !text) return { ok: false, status: 400, error: '보기를 고르거나 글을 적어 주세요.' };
        d.answer = { choice, label: choice === null ? null : d.options[choice], text, at: now() };
        d.rev = (d.rev || 0) + 1;   // 답이 바뀔 때마다 오른다 — 세션이 받아 간 답과 지금 답이 같은지 가르는 번호(§3.3 #21)
        save();
        const room = roomOf(d.room);
        const f = room ? await kick(room) : { fired: false, why: 'no_room' };
        return { ok: true, id: d.id, fire: f };
    }

    /**
     * 예약 작업 목록을 받아 둔다 — 화면 「예약 작업」 탭이 「몇 시 기준」과 함께 보인다(설계안 §4 ①).
     * 깨워진 세션은 계정의 예약 작업 목록을 읽지 못한다(2026-12-15 운영에서 확인) — 그래서 목록을 읽을 수 있는 쪽(프로젝트의 예약 작업)이 주기마다 여기로 올린다.
     * 빈 목록은 받지 않는다(「못 읽음」과 「0개」를 가를 수 없어, 있던 목록을 지우지 않는다 — 올리는 예약 작업 자신이 늘 1개는 있다).
     * 예: uploadTasks({every_hours:3, tasks:[{name:'밤 판', enabled:true, schedule:'매일 21:59', last_status:'성공'}]}) → {ok:true, tasks:1, every_hours:3}
     * @param {object} b {tasks:[{name, enabled, schedule, next, last_status, last_at}], every_hours?:1~48(올리는 주기 — 화면이 「오래됨」을 가르는 데 쓴다. 없으면 12)}
     * @returns {object} tasks = 실제로 받아들인 줄 수 [연계] ← routes POST /api/claude-relay/tasks → view
     */
    function uploadTasks(b) {
        const list = cleanTasks(isPlain(b) ? b.tasks : null);
        if (!list) return { ok: false, status: 400, error: 'tasks 는 배열이어야 합니다.' };
        if (!list.length) return { ok: false, status: 400, error: '이름 있는 줄이 하나도 없습니다 — 있던 목록을 지우지 않습니다.' };
        const every = Number.isInteger(b.every_hours) && b.every_hours >= 1 && b.every_hours <= 48 ? b.every_hours : 12;
        const s = load(), ids = new Set(list.map((t) => t.id).filter(Boolean));
        s.tasks = { at: now(), every, list };
        // 목록에서 빠진(지워진) 작업의 설명·답 글은 같이 지운다 — 안 지우면 끝없이 쌓인다. 다만 번호가 하나도 없는 목록이면 지우지 않는다(올리는 세션이 번호를 빠뜨린 차례 한 번에 전부 지워져 다시 옮겨 적게 되면 안 된다 — 독립 검토).
        if (ids.size) for (const k of Object.keys(s.taskInfo)) if (!ids.has(k)) delete s.taskInfo[k];
        save();
        // need = 서버에 아직 없는 것만 — 올리는 세션은 설명·답 글을 손으로 옮겨 적으므로, 이미 받은 것을 다시 보내게 하면 3시간마다 같은 글을 또 적느라 느리고 비싸다.
        const need = { about: [], runs: [] };
        for (const t of list) {
            if (!t.id) continue;
            const inf = s.taskInfo[t.id];
            if (!inf || !inf.about || inf.ver !== t.ver) need.about.push(t.id);
            if (t.session && !hasRun(inf, t)) need.runs.push({ id: t.id, session: t.session });
        }
        return { ok: true, tasks: list.length, every_hours: every, need };
    }
    /** 그 줄의 마지막 실행(세션 번호 + 시각)의 답 글을 이미 받았나. 시각까지 보는 까닭: 한 세션에 이어 붙는 작업은 실행이 바뀌어도 세션 번호가 그대로다. [연계] ← uploadTasks · uploadTaskInfo · taskView */
    const hasRun = (inf, row) => !!(inf && inf.runs.some((r) => r.session === row.session && r.at === row.last_at));
    /**
     * 예약 작업을 눌렀을 때 펼쳐 보일 것을 받아 둔다 — 「하는 일」 한두 문장(about)과 마지막 실행에서 세션이 남긴 답 글(text). 사용자 2026-12-15 22:48 「열어서 내용을 확인할수는없는거야?」.
     * 지금 목록에 있는 작업 번호만 받는다. 답 글은 그 작업 줄의 session 과 같은 세션 것만 받는다(목록에 올린 「마지막 실행」의 시각·결과와 짝이 맞아야 한다).
     * 예: uploadTaskInfo({items:[{id:'trig_0123456789', about:'6시간마다 해상 특보 표출을 점검합니다.', session:'cse_0123456789', text:'해상 특보 7건 점검 — 문제 없음'}]}) → {ok:true, about:1, runs:1, skipped:0}
     * @param {object} b {items:[{id, about?, session?, text?, cut?(앞부분만 옮겼으면 true), none?(끝 답 글이 없거나 읽지 못했으면 true — text 없이)}]}
     * @returns {object} about·runs = 받아 둔 건수 · skipped = 아무것도 받지 못한 줄 수(목록에 없는 번호 · 그 줄의 session 과 다른 세션 · 받아 두는 작업 수 상한) [연계] ← routes POST /api/claude-relay/task-info → taskView
     */
    function uploadTaskInfo(b) {
        if (!isPlain(b) || !Array.isArray(b.items)) return { ok: false, status: 400, error: 'items 는 배열이어야 합니다.' };
        const s = load();
        if (!s.tasks) return { ok: false, status: 409, error: '목록이 아직 없습니다 — 먼저 목록을 올려 주세요.' };
        let about = 0, runs = 0, skipped = 0;
        for (const it of b.items.slice(0, LIMITS.tasks)) {
            const row = isPlain(it) ? s.tasks.list.find((t) => t.id && t.id === it.id) : null;
            const a = row ? txt(it.about, LIMITS.about) : '';
            // 다듬은 글(위험 문자 빼고 앞뒤 공백 뗀 것)의 길이로 자르고 잘렸는지 가린다 — 자른 뒤에 다듬으면 잃은 글이 있어도 표시가 안 붙는다(독립 검토).
            const full = row ? txt(it.text, LIMITS.runText * 25) : '', text = full.slice(0, LIMITS.runText);
            // none = 「읽어 봤는데 끝 답 글이 없다(또는 기록을 읽지 못했다)」 — 이것을 받아 두지 않으면 그런 실행은 3시간마다 영원히 다시 요구되고 화면은 계속 「아직 못 읽음」이다.
            const run = !!(row && row.session && it.session === row.session && (text || it.none === true));
            if (!row || (!a && !run) || (!s.taskInfo[row.id] && Object.keys(s.taskInfo).length >= LIMITS.infoTasks)) { skipped++; continue; }
            const inf = s.taskInfo[row.id] || (s.taskInfo[row.id] = { about: '', ver: '', runs: [] });
            if (a) { inf.about = a; inf.ver = row.ver; about++; }
            if (run) {
                inf.runs = inf.runs.filter((r) => !(r.session === row.session && r.at === row.last_at));
                inf.runs.push({ session: row.session, at: row.last_at, status: row.last_status, text, cut: !!text && (it.cut === true || full.length > LIMITS.runText), none: !text, got: now() });
                if (inf.runs.length > LIMITS.runs) inf.runs.splice(0, inf.runs.length - LIMITS.runs);
                while (inf.runs.length > 1 && inf.runs.reduce((n, r) => n + r.text.length, 0) > LIMITS.runChars) inf.runs.shift();
                runs++;
            }
        }
        if (about || runs) save();
        return { ok: true, about, runs, skipped };
    }
    /**
     * 예약 작업 하나를 눌렀을 때 보일 것 — 목록의 그 줄 + 하는 일 + 최근 실행의 답 글(최근 것부터).
     * waiting = 마지막 실행의 답 글을 아직 못 받았다(화면이 「아직 읽어 오지 못함」으로 보인다 — 빈 칸이 「답이 없었다」로 읽히면 안 된다).
     * 예: taskView('trig_0123456789') → {ok:true, task:{id, name, …, about:'…', runs:[{at:'12-15 20:17', status:'성공', text:'…', cut:false, none:false}], waiting:false}}
     * @param {string} id @returns {object} [연계] ← routes GET /api/admin/claude-relay/tasks/:id
     */
    function taskView(id) {
        const s = load(), row = s.tasks && s.tasks.list.find((t) => t.id && t.id === String(id));
        if (!row) return { ok: false, status: 404, error: '목록에 없는 작업입니다.' };
        const inf = s.taskInfo[row.id] || { about: '', runs: [] };
        return { ok: true, at: iso(s.tasks.at), task: Object.assign({}, row, {
            about: inf.about || '',
            runs: inf.runs.slice().reverse().map((r) => ({ at: r.at, status: r.status, text: r.text, cut: !!r.cut, none: !!r.none })),
            waiting: !!row.session && !hasRun(inf, row),
        }) };
    }
    /**
     * 전용 창구가 없을 때 법령 자동 반영 창구를 같이 쓸지 정한다. 켜기는 두 단계다(§3.3 #28) — 먼저 「시험 중」으로 두고 예약 작업 목록만 읽는
     * 시험 세션을 한 번 깨운 뒤, 그 세션이 실제로 claim 해 와야 켜진다(claim). 5분 안에 안 오면 꺼지고 알린다(lose).
     * 까닭: 예약 작업 지침에 안내 문단이 없는데 켜면, 글을 쓸 때마다 무슨 일인지 모르는 세션이 깨어난다.
     * 예: setChannel('autorun') → {ok:true, channel:'probing', fire:{fired:true,…}} · setChannel('off') → {ok:true, channel:'off', via:null}
     * @param {'autorun'|'off'} use @returns {Promise<object>} [연계] ← routes POST …/channel → fire
     */
    async function setChannel(use) {
        const s = load();
        if (use !== 'autorun') { s.channel = 'off'; save(); return { ok: true, channel: 'off', via: (channel() || {}).via || null }; }
        if (s.channel === 'autorun') return { ok: true, channel: 'autorun', via: (channel() || {}).via || null };
        if (!(env.NARIYA_ROUTINE_FIRE_URL && env.NARIYA_ROUTINE_TOKEN)) return { ok: false, status: 409, error: '자동 반영 창구의 깨우기 주소가 서버에 없습니다.' };
        const busy = s.jobs.find((j) => j.probe && ACTIVE.includes(j.status));
        if (s.channel === 'probing' && busy) return { ok: true, channel: 'probing', fire: { fired: false, why: 'busy', run_id: busy.run_id } };
        s.channel = 'probing'; s.probeError = null; save();
        const f = await fire('tasks', null, { probe: true });
        if (!f.fired) { s.channel = 'off'; save(); return { ok: false, status: 409, error: '연결 시험 세션을 깨우지 못했습니다(' + (f.error || f.why) + ').', fire: f }; }
        return { ok: true, channel: 'probing', fire: f };
    }

    /**
     * 「잃음」으로 친 일감을 되살린다(§3.3 #19·#23) — 그 대화방을 다른 세션이 맡고 있지 않을 때만.
     * 한 번 claim 했던 일감이면 제 몫이던 글·답만 다시 잡는다(그 사이 쌓인 대기 글은 다음 세션 몫 — #7 과 같은 규칙).
     * @returns {boolean} 되살렸으면 true [연계] ← claim · progress
     */
    function revive(job, room) {
        if (room && activeJob(room)) return false;
        job.status = 'working'; job.doneAt = null; job.error = null; job.lastSeen = now();
        if (room) { room.active = job.run_id; take(job, room, false); setNote(room, job.run_id, '세션이 다시 응답했습니다 — 작업 중.'); }
        return true;
    }
    /**
     * 그 대화방의 글·결정 답을 이 일감 몫으로 잡는다. first=true(처음 claim)면 대기 중인 것 전부, 아니면 예전에 제 몫이던 것 가운데 아직 풀려 있는 것만.
     * 답은 「받아 간 판(rev)」을 일감에 적어 둔다 — done 때 그 판과 같은 답만 처리됨으로 닫는다(#21).
     * [연계] ← claim · revive · done(늦은 끝 보고)
     */
    function take(job, room, first) {
        const s = load();
        if (!Array.isArray(job.msgIds)) job.msgIds = [];
        if (!isPlain(job.decRevs)) job.decRevs = {};
        for (const m of room.msgs) {
            if (m.role !== 'admin' || m.run_id) continue;
            if (first) { m.run_id = job.run_id; job.msgIds.push(m.id); }
            else if (job.msgIds.includes(m.id)) m.run_id = job.run_id;
        }
        for (const d of s.decisions) {
            if (d.room !== room.id || !d.answer || d.handledAt) continue;
            const mine = d.served && d.served.run_id === job.run_id;
            const free = !d.served || d.served.rev !== d.rev || (!mine && !ACTIVE.includes((jobOf(d.served.run_id) || {}).status));
            if (mine || !free) continue;
            if (first || job.decRevs[d.id] === d.rev) { d.served = { run_id: job.run_id, rev: d.rev }; job.decRevs[d.id] = d.rev; }
        }
    }

    /**
     * 세션이 일감을 가져간다(§3.3 #6·#13·#19·#24·#27). 처음 claim 때 그 대화방의 대기 글·답 달린 결정을 이 일감 몫으로 잡는다. 다시 부르면(심장박동) 같은 것을 다시 준다.
     * 예: claim({run_id:'cr-…'}) → {ok:true, kind:'ask', room:{…}, history:[…], new:[…], answers:[…], open:[…]}
     * @param {{run_id:string}} b @returns {object} [연계] ← routes POST /api/claude-relay/claim
     */
    function claim(b) {
        const s = load();
        const job = isPlain(b) && typeof b.run_id === 'string' && RUN_ID_RE.test(b.run_id) ? jobOf(b.run_id) : null;
        if (!job) return { ok: false, status: 404, error: '모르는 일감입니다 — 아무것도 하지 말고 끝내세요.' };
        const room = roomOf(job.room);
        if (job.status === 'done' || job.status === 'failed') return { ok: false, status: 409, ended: true, error: '이미 끝난 일감입니다 — 아무것도 하지 말고 끝내세요.' };
        if (job.kind === 'ask' && !room) {   // 대화방이 지워졌다(#27)
            finish(job, 'failed', '대화방이 지워짐'); save();
            return { ok: false, status: 409, ended: true, error: '이 대화방은 지워졌습니다 — 아무것도 하지 말고 끝내세요.' };
        }
        const first = !job.claimedAt;
        if (job.status === 'lost') {
            // 늦게 시작한 세션 — 그 사이 다른 세션이 그 대화방을 맡았으면 물러나게 한다. 이미 다른 세션이 다 처리해 할 일이 없어도 물러나게 한다
            //   (받아 주면 할 일 없는 세션이 그 방을 30분 묶고 「응답 없음」 푸시가 한 번 더 나간다 — 독립 검토 중간 3).
            if (room && activeJob(room)) return { ok: false, status: 409, busy: true, error: '다른 세션이 이 대화방을 맡았습니다 — 아무것도 하지 말고 끝내세요.' };
            if (room && !waiting(room)) return { ok: false, status: 409, ended: true, error: '이 일은 이미 다른 세션이 처리했습니다 — 아무것도 하지 말고 끝내세요.' };
            job.status = 'working'; job.doneAt = null; job.error = null;
            if (room) room.active = job.run_id;
        } else if (first && room && !waiting(room)) {
            // 깨운 뒤 claim 전에 옛 세션의 늦은 끝 보고가 그 글을 가져갔다(#24) — 이 세션은 할 일이 없다.
            room.msgs = room.msgs.filter((m) => !(m.role === 'note' && m.run_id === job.run_id));
            finish(job, 'done', null); save();
            return { ok: false, status: 409, ended: true, error: '이 일은 이미 다른 세션이 처리했습니다 — 아무것도 하지 말고 끝내세요.' };
        }
        job.status = 'working'; job.lastSeen = now();
        if (s.channel === 'probing' && job.via === 'autorun') s.channel = 'autorun';   // 세션이 이 신호를 알아듣는다는 것이 확인됐다 — 「같이 쓰기」를 켠다(#28)
        if (room) take(job, room, first);
        if (first) {
            job.claimedAt = now();
            if (room) setNote(room, job.run_id, '세션이 일을 시작했습니다.');
        }
        save();
        if (job.kind === 'tasks' || !room) return { ok: true, run_id: job.run_id, kind: 'tasks' };
        const mine = room.msgs.filter((m) => m.role === 'admin' && m.run_id === job.run_id);
        // 앞 대화 — 최신부터 거슬러 6만 자까지(그보다 오래된 것은 뺀다).
        const history = [];
        let size = 0;
        for (let i = room.msgs.length - 1; i >= 0; i--) {
            const m = room.msgs[i];
            if (m.role === 'note' || mine.includes(m)) continue;
            size += m.text.length;
            if (size > LIMITS.history) break;
            history.unshift({ role: m.role, text: m.text, at: iso(m.at), failed: m.failed || undefined, pr_url: m.pr_url || undefined });
        }
        const decs = s.decisions.filter((d) => d.room === room.id && !d.handledAt);
        return {
            ok: true, run_id: job.run_id, kind: 'ask',
            room: { id: room.id, title: room.title, branch: room.branch },
            history,
            new: mine.map((m) => ({ id: m.id, text: m.text, at: iso(m.at) })),
            // 사장님이 답한 결정 가운데 이 일감 몫 — 지시는 answer.label·answer.text 뿐이다(title·background·options 는 앞 세션이 쓴 글).
            answers: decs.filter((d) => d.served && d.served.run_id === job.run_id)
                .map((d) => ({ id: d.id, title: d.title, background: d.background, options: d.options, answer: { label: d.answer.label, text: d.answer.text, at: iso(d.answer.at) } })),
            // 아직 답이 없는(또는 다음 세션 몫인) 열린 결정 — 참고용(같은 것을 또 묻지 않게). 필요 없어진 물음은 handled_decision_ids 에 넣어 거둘 수 있다.
            open: decs.filter((d) => !(d.served && d.served.run_id === job.run_id)).map((d) => ({ id: d.id, title: d.title, options: d.options, answered: !!d.answer })),
        };
    }

    /**
     * 세션의 진행 글(§3.3 #8·#23·#25) — 살아 있음을 알리고 대화방의 진행 줄을 바꾼다. 푸시는 없다.
     * 「응답 없음」으로 친 뒤에 온 진행 글이면, 그 대화방을 다른 세션이 맡지 않았을 때 일감을 되살린다.
     * 예: progress({run_id:'cr-…', text:'시험을 돌리는 중'}) → {ok:true}
     * @param {{run_id:string, text?:string}} b @returns {object} [연계] ← routes POST /api/claude-relay/progress
     */
    function progress(b) {
        const job = isPlain(b) && typeof b.run_id === 'string' ? jobOf(b.run_id) : null;
        if (!job) return { ok: false, status: 404, error: '모르는 일감입니다.' };
        if (!job.claimedAt) return { ok: false, status: 409, error: 'claim 을 먼저 하세요.' };
        const room = roomOf(job.room);
        if (job.status === 'lost' && !revive(job, room)) return { ok: false, status: 409, busy: true, error: '응답이 없어 다른 세션이 이 대화방을 맡았습니다 — 하던 일을 멈추고 끝내세요.' };
        if (job.status !== 'working') return { ok: false, status: 409, ended: true, error: '이미 끝난 일감입니다.' };
        job.lastSeen = now();
        const text = txt(b.text, 300);
        if (room && text) setNote(room, job.run_id, text);
        save();
        return { ok: true };
    }

    /**
     * 세션의 끝 보고(§3.3 #9·#10·#14·#21·#22·#24~#27) — 답·조치·「정하실 것」·처리한 결정을 받아 대화방에 붙이고 푸시한다.
     * 예: done({run_id:'cr-…', outcome:'answer', text:'확인했습니다…', pr_url:'https://github.com/cantatapream/SEAGNAL/pull/9'}) → {ok:true, accepted:{…}}
     * @param {object} b {run_id, outcome:'answer'|'failed', text, pr_url?, branch?, decisions?, handled_decision_ids?}
     * @returns {Promise<object>} accepted = 서버가 실제로 받아들인 값(꼴이 틀려 버린 값은 null — 세션이 보고 고쳐 다시 보낼 수는 없지만 무엇이 빠졌는지 안다)
     * [연계] ← routes POST /api/claude-relay/done → notify · kick
     */
    async function done(b) {
        const s = load();
        if (!isPlain(b) || typeof b.run_id !== 'string' || !RUN_ID_RE.test(b.run_id)) return { ok: false, status: 400, error: 'run_id 가 없거나 형식이 틀렸습니다.' };
        if (!['answer', 'failed'].includes(b.outcome)) return { ok: false, status: 400, error: "outcome 은 'answer'|'failed' 중 하나여야 합니다." };
        const job = jobOf(b.run_id);
        if (!job) return { ok: false, status: 404, error: '모르는 일감입니다.' };
        if (job.status === 'done' || job.status === 'failed') return { ok: true, dup: true };
        // claim 한 적 없는 일감의 끝 보고는 받지 않는다(#25) — 받으면 글은 대기로 남은 채 답만 붙어 곧바로 다음 세션이 뜨고, 번호만 맞힌 쪽이 가짜 답을 넣을 수 있다.
        if (!job.claimedAt) return { ok: false, status: 409, error: 'claim 을 먼저 하세요.' };
        const room = roomOf(job.room), failed = b.outcome === 'failed', wasLost = job.status === 'lost';
        const text = txt(b.text, LIMITS.text) || (failed ? '세션이 까닭을 남기지 않고 실패했습니다.' : '(세션이 답 글 없이 끝냈습니다.)');
        const pr_url = typeof b.pr_url === 'string' && PR_URL_RE.test(b.pr_url.trim().replace(/\/+$/, '')) ? b.pr_url.trim().replace(/\/+$/, '') : null;
        if (!room) {
            finish(job, failed ? 'failed' : 'done', failed ? text.slice(0, 200) : null); save();
            // 대화방이 지워진 뒤 도착한 답(#27) — 답과 PR 주소가 흔적 없이 사라지지 않게 보고함에 남기고 알린다.
            if (job.kind === 'ask') await report({ task: '지워진 대화방의 답', stage: failed ? 'failed' : 'done', text, pr_url: pr_url || undefined, run_id: job.run_id });
            return { ok: true, accepted: { pr_url: job.kind === 'ask' ? pr_url : null } };
        }

        // 가지 이름 — 「응답 없음」으로 친 뒤 늦게 온 보고는 이미 정해진 가지를 바꾸지 못한다(다시 보낸 새 세션의 가지를 덮지 않게 — 독립 검토 중간 4-나).
        const branch = typeof b.branch === 'string' && BRANCH_RE.test(b.branch) ? b.branch : null;
        if (branch && (!wasLost || !room.branch)) room.branch = branch;
        // 늦게 온 끝 보고(잃음으로 친 뒤) — 그때 풀어 준 글·답을 다시 이 일감 몫으로 잡는다(이미 다른 세션이 가져갔으면 그대로 둔다).
        if (!failed && wasLost) take(job, room, false);
        room.msgs = room.msgs.filter((m) => !(m.role === 'note' && m.run_id === job.run_id));
        addMsg(room, { role: 'claude', text, run_id: job.run_id, pr_url: pr_url || undefined, failed: failed || undefined });
        let added = 0, dropped = 0;
        const handled = [], notHandled = [];
        if (!failed) {
            let open = s.decisions.filter((d) => d.room === room.id && !d.handledAt).length;
            for (const d of cleanDecisions(b.decisions)) {
                // 열린 결정은 방마다 20개까지 — 이 상한이 없으면 고장 난 세션이 물음을 끝없이 쌓아 첫 화면이 물음으로 덮인다.
                if (open >= LIMITS.openDecisions) { dropped++; continue; }
                s.decisions.push(Object.assign({ id: nextId('d'), room: room.id, run_id: job.run_id, at: now(), answer: null, rev: 0, served: null, handledAt: null }, d));
                added++; open++;
            }
            for (const id of (Array.isArray(b.handled_decision_ids) ? [...new Set(b.handled_decision_ids.map(String))] : [])) {
                const d = s.decisions.find((x) => x.id === id && x.room === room.id && !x.handledAt);
                if (!d) { notHandled.push(id); continue; }
                // 답이 없는 물음은 세션이 거둘 수 있다(필요 없어짐). 답이 있으면 「이 세션이 받아 간 그 답」일 때만 닫는다 —
                //   일하는 사이 사장님이 답을 바꿨으면 닫지 않고 다음 세션에 넘긴다(#21: 옛 답대로 한 일이 새 답으로 「처리됨」이 되면 안 된다).
                if (!d.answer) { d.handledAt = now(); d.withdrawn = true; handled.push(id); }
                else if (job.decRevs && job.decRevs[id] === d.rev) { d.handledAt = now(); handled.push(id); }
                else notHandled.push(id);
            }
            // 끝난 결정은 방마다 최근 20개만 둔다.
            const old = s.decisions.filter((d) => d.room === room.id && d.handledAt).sort((a, c) => c.handledAt - a.handledAt).slice(20);
            if (old.length) s.decisions = s.decisions.filter((d) => !old.includes(d));
        } else release(job);
        finish(job, failed ? 'failed' : 'done', failed ? text.slice(0, 200) : null);
        save();
        const head = failed ? '⚠ 클로드 작업 실패 — ' : pr_url ? '🛠 클로드 조치 — ' : '🤖 클로드 답변 — ';
        const body = text.replace(/\s+/g, ' ').slice(0, 300) + (added ? `\n❓ 정하실 것 ${added}건` : '') + (pr_url ? '\n변경 제안: ' + pr_url : '');
        // 푸시와 다음 세션 깨우기는 서로 기다리지 않는다(푸시가 늦어도 대기 글이 묶이지 않게).
        const pushing = notify(head + room.title, body, { type: failed ? 'claude_relay_failed' : pr_url ? 'claude_relay_action' : 'claude_relay_answer', room: room.id });
        const next = failed ? { fired: false, why: 'failed' } : await kick(room);   // 그 사이 쌓인 대기 글이 있으면 곧바로 다음 세션(§3.3 #9)
        // 다음 세션을 못 깨웠으면(상한 등) 대화방에 알린다 — 1분 점검이 다시 시도한다(#26). 실패로 끝난 깨우기는 fire 가 이미 알렸다.
        if (!failed && !next.fired && !['nothing', 'busy', 'fire_failed'].includes(next.why) && waiting(room)) {
            setNote(room, 'wait', '뒤에 보내신 글·답은 아직 세션에 전달하지 못했습니다 — 서버가 1분마다 다시 시도합니다.'); save();
        }
        await pushing;
        return { ok: true, decisions: added, next, accepted: { pr_url, branch: branch && room.branch === branch ? branch : null, handled, not_handled: notHandled, decisions_dropped: dropped } };
    }

    /**
     * 작업 보고함에 한 줄 남긴다(§4 ②) — 예약 세션이 직접 부르거나(push 기본 켜짐), 서버의 기존 보고 창구가 옮겨 적는다(note — 푸시 없음).
     * 예: report({task:'통보문 특보 6시간 점검', stage:'done', text:'해상 특보 3건 점검 — 문제 없음'}) → {ok:true, id:'p7'}
     * @param {object} b {task, stage, text, run_id?, pr_url?, session_url?} @param {{push?:boolean}} [o]
     * @returns {Promise<object>} [연계] ← routes POST /api/claude-relay/report · note → notify
     */
    async function report(b, o) {
        const s = load();
        const task = txt(b && b.task, 60), stage = b && b.stage;
        if (!task || !STAGES.includes(stage)) return { ok: false, status: 400, error: "task(작업 이름)와 stage('start'|'progress'|'done'|'failed')가 필요합니다." };
        const r = {
            id: nextId('p'), task, stage, text: txt(b.text, 2000), at: now(),
            run_id: typeof b.run_id === 'string' && RUN_ID_RE.test(b.run_id) ? b.run_id : null,
            pr_url: typeof b.pr_url === 'string' && PR_URL_RE.test(b.pr_url) ? b.pr_url : null,
            session_url: typeof b.session_url === 'string' && SESSION_URL_RE.test(b.session_url) ? b.session_url : null,
        };
        s.reports.push(r);
        if (s.reports.length > LIMITS.reports) s.reports.splice(0, s.reports.length - LIMITS.reports);
        save();
        if (!(o && o.push === false) && (stage === 'done' || stage === 'failed')) {
            // 제목 앞에 고정 머리말을 붙인다 — 작업 이름은 세션이 적어 보내는 글이라, 그대로 제목이 되면 다른 알림처럼 꾸밀 수 있다.
            await notify((stage === 'failed' ? '⚠ 작업 보고(실패) — ' : '📋 작업 보고 — ') + task, r.text.replace(/\s+/g, ' ').slice(0, 300) || (stage === 'failed' ? '실패했습니다.' : '끝났습니다.'), { type: 'claude_relay_report', report: r.id }, 'reportPushes');
        }
        return { ok: true, id: r.id };
    }
    /** 서버의 기존 보고 창구가 보고함에 옮겨 적는다 — 그 창구가 이미 푸시하므로 여기서는 푸시하지 않는다(같은 일로 두 번 울리지 않게). 실패해도 부른 쪽을 막지 않는다. */
    function note(task, stage, text, extra) {
        report(Object.assign({ task, stage, text }, extra || {}), { push: false }).catch((e) => console.error('[claude_relay] 보고함에 옮겨 적지 못함:', e && e.message));
    }

    /**
     * 1분 점검 — 응답 없는 일감을 가려낸다(§3.3 #4·#5·#11·#12). 시각만 보므로 서버가 재시작해도 그대로 이어진다.
     * 예: 전달 뒤 5분 동안 claim 이 없으면 그 일감을 「잃음」으로 치고 푸시.
     * @returns {Promise<number>} 잃음으로 친 일감 수 [연계] ← start(1분 시계) · scripts/test_claude_relay.js
     */
    async function sweep() {
        let n = 0;
        for (const job of load().jobs.filter((j) => ACTIVE.includes(j.status))) {
            const t = now();
            // 깨우는 중에 서버가 꺼졌다 켜진 경우 — 응답을 받을 길이 없으니 「전달 여부 모름」으로 넘긴다.
            if (job.status === 'firing' && t - job.at >= FIRE_TIMEOUT_MS + 10000) { job.status = 'unknown'; job.firedAt = job.at; save(); }
            if ((job.status === 'fired' || job.status === 'unknown') && t - job.firedAt >= CLAIM_WAIT_MS) { await lose(job, '세션이 시작되지 않았습니다(5분 동안 응답 없음)'); n++; }
            else if (job.status === 'working' && t - (job.lastSeen || job.claimedAt || job.at) >= SILENT_MS) { await lose(job, '세션이 30분 동안 응답이 없습니다'); n++; }
        }
        // 답은 왔는데 그 뒤 대기 글·답을 넘길 다음 세션을 못 깨운 방(#26 — 시간당 상한에 걸렸거나, 끝 보고를 저장한 직후 서버가 재시작) → 다시 깨운다.
        //   마지막 일감이 「답으로 끝난」 방만 본다: 실패·잃음으로 끝난 방은 사장님이 [다시 보내기]를 누르는 몫이다(#3·#5·#10·#11). 닫은 방은 건드리지 않는다.
        for (const room of load().rooms) {
            if (room.closed || activeJob(room) || !waiting(room)) continue;
            const last = load().jobs.filter((j) => j.room === room.id).pop();
            if (last && last.status === 'done') await kick(room);
        }
        return n;
    }
    /** 서버 시작 때 1분 점검 시계를 건다. [연계] ← server.js */
    function start() {
        if (!tick) tick = setTick(() => { sweep().catch((e) => console.error('[claude_relay] 1분 점검 오류:', e && e.message)); }, 60000);
        const act = load().jobs.filter((j) => ACTIVE.includes(j.status)).length;
        if (act) console.log(`[claude_relay] 복원 — 진행 중 일감 ${act}개`);
        return { active: act };
    }

    const jobView = (j) => (j ? { run_id: j.run_id, kind: j.kind, status: j.status, at: iso(j.at), last_seen: iso(j.lastSeen || j.firedAt || j.at), session_url: j.session_url, error: j.error } : null);
    const decisionView = (d) => ({ id: d.id, room: d.room, room_title: (roomOf(d.room) || {}).title || '', title: d.title, background: d.background, options: d.options, why: d.why, at: iso(d.at),
        answer: d.answer ? { choice: d.answer.choice, label: d.answer.label, text: d.answer.text, at: iso(d.answer.at) } : null, handled_at: iso(d.handledAt),
        // 세션이 이 답을 받아 가고도 처리하지 못하고 끝났다(#22) — 화면이 「답을 고쳐 주세요」로 보인다. 답을 고치면 다시 전달된다.
        unhandled: !!(d.answer && !d.handledAt && d.served && d.served.rev === d.rev && !ACTIVE.includes((jobOf(d.served.run_id) || {}).status)) });
    /**
     * 「클로드」 방 첫 화면에 필요한 것 전부(대화방은 요약만 — 글은 roomView).
     * 예: view() → {ok:true, connection:{…}, rooms:[…], decisions:[…], reports:[…], tasks:{…}, push_fail:null}
     * @returns {object} [연계] ← routes GET /api/admin/claude-relay/state
     */
    function view() {
        const s = load(), ch = channel();
        // 가장 최근 일감이 「깨우기 실패」나 「세션이 시작 안 됨·응답 없음」으로 끝났으면 연결 줄이 초록으로만 보이지 않게 알린다.
        const lj = s.jobs[s.jobs.length - 1];
        const lastProblem = lj && (lj.status === 'lost' || (lj.status === 'failed' && !lj.claimedAt)) ? { at: iso(lj.doneAt || lj.at), error: lj.error || '' } : null;
        return {
            ok: true, now: iso(now()),
            connection: {
                prod: isProd(), via: ch ? ch.via : null, channel: s.channel,
                own_ready: !!(env.CLAUDE_RELAY_FIRE_URL && env.CLAUDE_RELAY_TOKEN),
                autorun_ready: !!(env.NARIYA_ROUTINE_FIRE_URL && env.NARIYA_ROUTINE_TOKEN),
                session_key: (env.NARIYA_AUTOMATION_TOKEN || '').length >= 32,
                fires_last_hour: lastHour('fires'), fire_limit: FIRE_PER_HOUR, last_problem: lastProblem,
            },
            rooms: s.rooms.slice().sort((a, b) => (a.closed - b.closed) || (b.updatedAt - a.updatedAt)).map((r) => {
                const last = r.msgs.filter((m) => m.role !== 'note').pop();
                return { id: r.id, title: r.title, closed: !!r.closed, updated_at: iso(r.updatedAt), job: jobView(activeJob(r)), waiting: waiting(r),
                    last: last ? { role: last.role, text: last.text.replace(/\s+/g, ' ').slice(0, 120), at: iso(last.at), failed: !!last.failed } : null };
            }),
            decisions: s.decisions.filter((d) => !d.handledAt).sort((a, b) => (!!a.answer - !!b.answer) || (b.at - a.at)).map(decisionView).sort((a, b) => ((b.unhandled || !b.answer) - (a.unhandled || !a.answer))),
            reports: s.reports.slice(-50).reverse().map((r) => Object.assign({}, r, { at: iso(r.at) })),
            // stale = 올리는 주기의 두 배가 지나도록 새 목록이 없다 — 올리는 예약 작업이 멈췄을 수 있다(화면이 「오래됨」으로 알린다. 조용히 옛 목록만 보이면 안 된다).
            tasks: s.tasks ? { at: iso(s.tasks.at), every_hours: s.tasks.every || 12, stale: now() - s.tasks.at > 2 * (s.tasks.every || 12) * 3600000, list: s.tasks.list } : null,
            probe_error: s.probeError ? { at: iso(s.probeError.at), error: s.probeError.error } : null,
            push_fail: s.pushFail ? { at: iso(s.pushFail.at), title: s.pushFail.title, error: s.pushFail.error } : null,
            errors: { read: readError && { at: iso(readError.at), error: readError.error }, save: saveError && { at: iso(saveError.at), error: saveError.error } },
        };
    }
    /** 대화방 하나의 글 전부와 그 방의 「정하실 것」. 예: roomView('r1') → {ok:true, room:{…, msgs:[…]}, decisions:[…]} [연계] ← routes GET …/rooms/:id */
    function roomView(id) {
        const r = roomOf(String(id));
        if (!r) return { ok: false, status: 404, error: '없는 대화방입니다.' };
        return {
            ok: true, now: iso(now()),
            room: { id: r.id, title: r.title, closed: !!r.closed, branch: r.branch, job: jobView(activeJob(r)), waiting: waiting(r),
                msgs: r.msgs.map((m) => ({ id: m.id, role: m.role, text: m.text, at: iso(m.at), pr_url: m.pr_url || null, failed: !!m.failed, pending: m.role === 'admin' && !m.run_id })) },
            decisions: load().decisions.filter((d) => d.room === r.id).sort((a, b) => b.at - a.at).map(decisionView),
        };
    }

    /** X-Automation-Token 이 NARIYA_AUTOMATION_TOKEN(32자 이상)과 같아야 통과. 틀리면 401. [연계] ← routes 세션 경로 넷 */
    function requireAutomation(req, res, next) {
        if (sameKey(req.get('X-Automation-Token') || '', env.NARIYA_AUTOMATION_TOKEN || '')) return next();
        return res.status(401).json({ ok: false, error: '자동화 열쇠가 필요합니다.', code: 'AUTOMATION_AUTH_REQUIRED' });
    }

    /**
     * 예약 작업 목록 올리기 전용 문 — X-Automation-Token 이 NARIYA_AUTOMATION_TOKEN 이나 TIDE_YEAR_AUTOMATION_TOKEN(둘 다 32자 이상)과 같으면 통과.
     * 까닭: 목록을 읽을 수 있는 쪽(프로젝트 작업 공간)에는 조석 열쇠만 들어 있다. 이 문으로는 목록 덮어쓰기와 그 목록에 딸린 설명·답 글 올리기만 된다(대화방의 글·답·보고는 못 만든다 — 설계안 §8).
     * [연계] ← routes POST /api/claude-relay/tasks · POST /api/claude-relay/task-info
     */
    function requireTasksKey(req, res, next) {
        const k = req.get('X-Automation-Token') || '';
        if (sameKey(k, env.NARIYA_AUTOMATION_TOKEN || '') || sameKey(k, env.TIDE_YEAR_AUTOMATION_TOKEN || '')) return next();
        return res.status(401).json({ ok: false, error: '자동화 열쇠가 필요합니다.', code: 'AUTOMATION_AUTH_REQUIRED' });
    }

    return { ask, retry, closeRoom, answer, uploadTasks, uploadTaskInfo, taskView, setChannel, claim, progress, done, report, note, sweep, start, view, roomView, requireAutomation, requireTasksKey, _state: () => load() };
}

let def = null;
/** 운영 싱글톤. [연계] ← routes/claude_relay.js · server.js */
function forDefault() { return def || (def = createRelay()); }

module.exports = {
    createRelay, forDefault, cleanDecisions, cleanTasks,
    // 기존 보고 창구(routes/legal.js · station_briefing.js · tide_year.js)가 부른다. Fly 위(운영·스테이징)에서만 적는다 —
    //   개발 PC·시험은 그 경로들을 가짜 서비스로 돌리므로, 여기서 적으면 시험이 운영 기본 파일(data/claude_relay_state.json)에 가짜 줄을 쌓는다(독립 검토 낮음 4).
    note: (task, stage, text, extra) => { if (process.env.FLY_APP_NAME) forDefault().note(task, stage, text, extra); },
    CLAIM_WAIT_MS, SILENT_MS, FIRE_TIMEOUT_MS, FIRE_PER_HOUR, PUSH_PER_HOUR, REPORT_PUSH_PER_HOUR, DUP_MS, LIMITS,
};
