/**
 * ============================================================================
 * 파일명: services/push_open_log.js
 * 역할: 「푸시를 몇 대에 보냈고, 그중 몇 대가 눌러서 들어왔나」를 적어 두는 서비스.
 *       ① 발송 장부(push_send_log.json) — 발송 한 번마다 한 줄: 언제·무슨 종류·받은 기기 수·못 받은 기기 수
 *       ② 누름 기록(push_opens_<YYYY-MM>.json) — 발송 번호마다 「어느 폰이 발송 몇 초 뒤에 눌렀나」
 * ----------------------------------------------------------------------------
 * [왜 필요한가] (2026-12-14 사용자 「특보 이후 접속현황 … 현재보다 더 고도화된 통계시스템을 만들고 싶어」)
 *   지금까지 푸시는 보내면 끝이었다 — 알림에 발송 번호가 없어 누가 눌렀는지 서버가 알 길이 없었고,
 *   발송 이력(custom_push_history.json)은 최근 500건만 남아 오래된 발송은 통계를 낼 수 없었다.
 *
 * [어떻게 도나]
 *   1) 보내기 **직전** beginSend() 가 발송 번호(sid)를 만든다 → 그 번호를 알림 주소 끝에 &sid=… 로 싣는다(withSid).
 *      먼저 받은 사람이 발송이 다 끝나기 전에 눌러도 그 번호를 서버가 이미 안다.
 *   2) 다 보낸 뒤 endSend() 가 받은 기기 수·못 받은 기기 수를 채운다. 서버가 보내다 꺼지면 이 칸이 비어 남는다(= 끝을 못 본 발송).
 *   3) 사람이 알림을 누르면 화면이 POST /api/push-open 으로 번호를 알린다 → recordOpen().
 *      같은 폰이 같은 발송을 여러 번 눌러도(나눠 보낸 (1/2)(2/2) 둘 다 등) 처음 한 번만 적는다.
 *   ※ 발송 이력(custom_push_history.json)의 id 는 종전대로 「다 보낸 뒤의 시각」이다. 발송 번호는 그 줄의 `sid` 칸에 따로 적는다 —
 *      id 를 「보낸 차례」로 읽는 곳(services/bulletin_compare.js lastPushId)이 있어, 보내기 직전에 만든 번호를 id 로 쓰면
 *      발송 둘이 겹칠 때 먼저 시작해 늦게 끝난 발송을 그쪽이 영영 못 본다(독립 검토 2026-12-14).
 *
 * [받지 않는 것]
 *   - 장부에 없는 번호(지어낸 번호·시험 발송) → 'unknown'
 *   - 한 발송의 누름 수가 보낸 기기 수를 넘으려 할 때 → 'full'
 *     (없으면: 알림 주소에 실린 번호를 아는 사람이 가짜 기기 번호를 바꿔 가며 보내 누름 수를 받은 사람보다 크게 부풀리고 파일을 끝없이 키울 수 있다)
 *     한도는 「기기 번호가 있는 누름」과 「번호 없는 누름」을 **따로** 센다 — 같이 세면 머리글 없이 번호만 되풀이해 보내는 것으로
 *     한도를 채워 진짜 누름을 버리게 만들 수 있다(독립 검토 2026-12-14 재현). 번호 없는 누름은 같은 폰이 여러 번 세어질 수 있어
 *     통계의 「누른 비율」에는 넣지 않는다(따로 보여 준다).
 *   ⚠이 한도는 **상한만** 막는다. 로그인 없는 창구라, 번호를 아는 사람이 지어낸 기기 번호로 한도까지 채우는 것 자체는 막지 못한다.
 *
 * [파일을 달마다 나누는 까닭]
 *   누름 기록은 발송 한 번에 수백 줄이 될 수 있다(바쁜 날 발송 20번 남짓). 한 파일이면 해마다 수 MB 씩 자라고
 *   누를 때마다 그 전체를 다시 써야 한다. 달마다 나누면 이번 달 파일만 다시 쓴다. 발송 장부는 한 줄이 작아 한 파일로 둔다.
 *
 * [파일을 잃지 않게] (독립 검토 2026-12-14 — 둘 다 재현됐다)
 *   - 쓰기는 임시 파일에 다 쓴 뒤 이름을 바꾼다(services/atomic_write.js). 쓰는 도중 서버가 꺼져도 파일이 반쯤 잘리지 않는다.
 *     5초 타이머도 같은 동기 쓰기를 쓴다 — 비동기로 쓰면 종료 때의 쓰기와 겹쳐 옛 내용이 새 내용을 덮을 수 있다. 파일이 작아(장부 한 줄 100바이트 남짓) 동기로 써도 된다.
 *   - 읽다가 깨진 파일을 만나면 그 파일을 `<이름>.broken-<시각>` 으로 **옮겨 둔 뒤** 빈 기록으로 시작한다. 그냥 두면 다음 쓰기가 덮어써 남은 내용까지 잃는다.
 *
 * [연계]
 *  - 사용하는 파일 : config/server_config.js(FILES.PUSH_SEND_LOG · FILES.PUSH_OPENS_PREFIX)
 *  - 나를 쓰는 곳  : routes/push.js(/api/push-custom · /api/push-typhoon — beginSend·withSid·endSend)
 *                    · services/watchdog_link.js(getSends·getOpens — 감시자 요약의 발송별 「누른 휴대폰 수」)
 *  - 부르는 곳     : services/push_roll.js begin·end(「보내는 중」 표식 — 관리자 앱 출석부. 터져도 발송은 그대로)
 *                    · routes/usage.js(POST /api/push-open — recordOpen) · server.js(종료 때 flushSync)
 *  - 보내는 쪽     : client/js/push/push_tap_report.js(알림 주소의 sid 를 읽어 알린다)
 *  - 백업          : cloud_backup.js(발송 장부 + 달별 누름 기록 전부, 매일)
 *  - 시험          : scripts/test_push_open_log.js
 *  - 설계          : services/stats_upgrade.design.md 2단계
 * ============================================================================
 */

'use strict';

const fs = require('fs');
const { FILES } = require('../config/server_config');
const { writeFileAtomic } = require('./atomic_write');

const SID_RE = /^\d{13,16}$/;        // 발송 번호 꼴 — 만든 시각(밀리초) 숫자. 숫자뿐이라 객체의 내부 이름('constructor' 등)과 겹치지 않는다
const FLUSH_INTERVAL_MS = 5000;      // visit_queue.js·usage_queue.js·device_activity.js 와 같은 주기
const KST_MS = 9 * 60 * 60 * 1000;

let sends = {};                      // { 발송번호: { at, src, tid, alert?, tmRef?, title?, max, count?, missed? } }
let months = {};                     // { 'YYYY-MM': { 발송번호: { d: { 기기번호: 발송 뒤 몇 초 }, anon: 기기 번호 없이 온 누름 수 } } }
let sendsDirty = false;
const dirtyMonths = new Set();
let flushTimer = null;
let initialized = false;

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** 파일을 읽어 객체로. 없으면 빈 객체. 깨졌으면(JSON 이 아니거나 객체가 아님) 그 파일을 `<이름>.broken-<시각>` 으로 옮겨 두고 빈 객체로 시작한다.
 * 예: _read(FILES.PUSH_SEND_LOG) → { '1765678901234': {…} }
 * @param {string} filePath  @returns {object}
 * [연계] ← init · _month. 옮겨 두는 까닭: 그대로 두면 다음 쓰기가 덮어써 살릴 수 있던 내용까지 잃는다. 옮기기도 실패하면 로그만 남기고 계속한다(발송·접속이 먼저다). */
function _read(filePath) {
    if (!fs.existsSync(filePath)) return {};
    let why = '객체 꼴이 아님';
    try {
        const v = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    } catch (e) { why = e && e.message; }
    let n = Date.now(), keep = filePath + '.broken-' + n;
    while (fs.existsSync(keep)) keep = filePath + '.broken-' + (++n);   // 같은 순간에 두 번 깨져도 앞서 옮겨 둔 것을 덮지 않는다
    try { fs.renameSync(filePath, keep); console.error(`[push_open_log] 깨진 파일을 ${keep} 로 옮겨 두고 빈 기록으로 시작한다 (${why})`); }
    catch (e) { console.error(`[push_open_log] 깨진 파일(${filePath} — ${why})을 옮겨 두지도 못했다:`, e && e.message); }
    return {};
}

/** 시각(밀리초)이 KST 로 어느 달인가. 예: monthOf(Date.UTC(2026, 11, 31, 15, 0)) → '2027-01'
 * @param {number} ms  @returns {string} 'YYYY-MM'
 * [연계] ← recordOpen · getOpens — 누름 기록 파일은 **발송한 달** 파일에 적는다(누른 달이 아니다) */
function monthOf(ms) {
    return new Date(ms + KST_MS).toISOString().slice(0, 7);
}

/** 그 달 누름 기록 파일 자리. 예: opensFile('2026-12') → …/data/push_opens_2026-12.json
 * @param {string} month  @returns {string}
 * [연계] ← _month · flushSync / 같은 이름 규칙으로 찾는 곳: cloud_backup.js */
function opensFile(month) {
    return FILES.PUSH_OPENS_PREFIX + month + '.json';
}

/** 그 달 누름 기록을 메모리에 올려 돌려준다(처음 한 번만 파일을 읽는다).
 * @param {string} month  @returns {object}
 * [연계] ← recordOpen · getOpens */
function _month(month) {
    if (!own(months, month)) months[month] = _read(opensFile(month));
    return months[month];
}

/** 서버가 뜰 때 한 번 — 발송 장부를 메모리에 올리고 5초 쓰기 타이머를 건다(여러 번 불러도 한 번만).
 * @returns {void}
 * [연계] ← beginSend · recordOpen · 조회 함수(처음 불릴 때) */
function init() {
    if (initialized) return;
    initialized = true;
    sends = _read(FILES.PUSH_SEND_LOG);
    flushTimer = setInterval(flushSync, FLUSH_INTERVAL_MS);
    if (flushTimer.unref) flushTimer.unref();   // 시험·스크립트가 이 타이머 때문에 안 끝나는 일이 없게
}

/**
 * 발송 번호를 만들고 발송 장부에 「보내기 시작」 한 줄을 적는다. 보내기 **직전**에 부른다.
 * 예: beginSend({ src:'auto', tid:'publish', alert:'풍랑주의보', tmRef:'202612140400', max:1300 }) → 1765678901234
 * @param {object} p
 * @param {number} p.max - 보낼 수 있는 가장 많은 기기 수(구독 줄 수). 발송이 끝나기 전에는 이 수가 누름 수의 한도다
 * @param {string} [p.src] - 'auto'(자동 특보) | 'manual'(관리자) 등 — 발송 이력의 type 과 같은 값
 * @param {string} [p.tid] - 알림 종류('publish'·'active'·'release'… · 'custom' · 'typhoon')
 * @param {string} [p.alert] - 특보 종류+단계(예: '풍랑주의보')
 * @param {string} [p.tmRef] - 특보 기준 시각
 * @param {string} [p.title] - 관리자 직접 발송의 제목(앞 60자) — 발송 이력이 500건을 넘어 지워진 뒤에도 무엇이었는지 알 수 있게
 * @param {number} [p.now] - 시험용 시각(밀리초)
 * @returns {number} 발송 번호 — 발송 이력 줄의 sid 칸에도 적는다(routes/push.js)
 * [연계] ← routes/push.js(/api/push-custom · /api/push-typhoon). 던질 수 있다 — 부르는 쪽이 잡아 번호 없이 보낸다(통계 때문에 발송이 막히면 안 된다)
 */
function beginSend({ max, src, tid, alert, tmRef, title, now }) {
    init();
    const at = Number.isFinite(now) ? now : Date.now();
    let sid = at + Math.floor(Math.random() * 1000);   // 종전 발송 이력 id 와 같은 꼴
    while (own(sends, String(sid))) sid++;               // 같은 순간에 두 발송이 나가도 번호가 겹치지 않게
    const row = { at, max: Math.max(0, Number(max) || 0) };
    const put = (k, v, n) => { if (typeof v === 'string' && v) row[k] = v.slice(0, n); };
    put('src', src, 20); put('tid', tid, 40); put('alert', alert, 30); put('tmRef', tmRef, 30); put('title', title, 60);
    sends[String(sid)] = row;
    sendsDirty = true;
    // [관리자 앱 출석부 2026-12-16] 「보내는 중」 표식 — 서버가 보내다 꺼지면 다시 켜진 뒤 「끊긴 발송」으로 남는다(services/push_roll.js). 터져도 발송 번호는 그대로 돌려준다
    try { require('./push_roll').begin(sid, row); } catch (e) { console.warn('[push_open_log] 출석부 표식 실패(발송은 그대로):', e && e.message); }
    return sid;
}

/**
 * 발송이 끝났다고 적는다 — 받은 기기 수·못 받은 기기 수.
 * 예: endSend(1765678901234, { count: 1284, missed: 3 }) → true
 * @param {number|string} sid - beginSend 가 준 번호
 * @param {object} r
 * @param {number} r.count - 한 조각이라도 받은 기기 수(발송 이력의 「○○명」과 같은 수)
 * @param {number} [r.missed] - 보내려 했으나 하나도 못 받은 기기 수
 * @returns {boolean} 장부에 그 번호가 없으면 false
 * [연계] ← routes/push.js — 이 뒤로는 누름 수 한도가 max 가 아니라 count + missed 다(recordOpen)
 */
function endSend(sid, { count, missed }) {
    init();
    const key = String(sid);
    if (!own(sends, key)) return false;
    sends[key].count = Math.max(0, Number(count) || 0);
    if (Number.isFinite(missed)) sends[key].missed = Math.max(0, missed);
    sendsDirty = true;
    try { require('./push_roll').end(sid); } catch (e) { console.warn('[push_open_log] 출석부 표식 지우기 실패:', e && e.message); }
    return true;
}

/**
 * 알림 주소 끝에 발송 번호를 붙인다. 번호가 없으면 주소를 그대로 돌려준다.
 * 예: withSid('/?assistant=ocean&layer=typhoon', 1765678901234) → '/?assistant=ocean&layer=typhoon&sid=1765678901234'
 *     withSid('https://seagnal-server.fly.dev/', 1765678901234) → 'https://seagnal-server.fly.dev/?sid=1765678901234'
 *     withSid('/x#y', 5) → '/x?sid=5#y' · withSid('/x', null) → '/x'
 * @param {string} url  @param {number|null} sid  @returns {string}
 * [연계] ← routes/push.js(/api/push-typhoon — 부르는 쪽이 준 주소에 붙인다) → 읽는 곳: client/js/push/push_tap_report.js sidOf
 */
function withSid(url, sid) {
    if (!sid) return url;
    const s = String(url), h = s.indexOf('#');
    const base = h < 0 ? s : s.slice(0, h), hash = h < 0 ? '' : s.slice(h);
    return base + (base.indexOf('?') < 0 ? '?' : '&') + 'sid=' + sid + hash;
}

/** 장부에 있는 발송 번호인가. 예: knows('1765678901234') → true · knows('constructor') → false
 * @param {*} sid  @returns {boolean}
 * [연계] ← routes/usage.js(POST /api/push-open) — 모르는 번호면 그 폰의 접속 기록(device_activity.touch)도 남기지 않으려고 먼저 본다 */
function knows(sid) {
    init();
    const key = String(sid || '');
    return SID_RE.test(key) && own(sends, key);
}

/**
 * 누름 한 번을 적는다.
 * 예: recordOpen({ sid:'1765678901234', deviceId:'dev_1733650000000_ab12cd34' }) → 'ok' (그 폰이 처음 누름)
 *     같은 폰이 또 누르면 'dup' · 장부에 없는 번호면 'unknown' · 보낸 기기 수만큼 이미 찼으면 'full'
 *     한도: 발송이 끝났으면 받은 기기 수 + 못 받은 기기 수(「못 받음」으로 센 폰에도 실제로는 닿았을 수 있다), 아직이면 구독 줄 수(max).
 *           기기 번호가 있는 누름과 번호 없는 누름을 따로 센다(이 파일 머리글 [받지 않는 것]).
 * @param {object} p
 * @param {string} p.sid - 알림 주소에 실려 온 발송 번호
 * @param {string} [p.deviceId] - 꼴 검사를 통과한 기기 번호(routes/usage.js 가 device_activity.touch 로 본다). 없으면 번호 없는 누름으로 센다
 * @param {number} [p.now] - 시험용 시각(밀리초)
 * @returns {'ok'|'dup'|'unknown'|'full'}
 * [연계] ← routes/usage.js(POST /api/push-open)
 */
function recordOpen({ sid, deviceId, now }) {
    init();
    const key = String(sid || '');
    if (!SID_RE.test(key) || !own(sends, key)) return 'unknown';
    const s = sends[key];
    const month = monthOf(s.at);
    const book = _month(month);
    let e = own(book, key) ? book[key] : null;
    if (e && !(e.d && typeof e.d === 'object' && Number.isFinite(e.anon))) e = null;   // 파일에서 읽은 줄이 꼴이 아니면 새로 적는다
    if (e && deviceId && own(e.d, deviceId)) return 'dup';
    const limit = Number.isFinite(s.count) ? s.count + (s.missed || 0) : s.max;
    if ((e ? (deviceId ? Object.keys(e.d).length : e.anon) : 0) >= limit) return 'full';
    const row = e || (book[key] = { d: {}, anon: 0 });
    if (deviceId) row.d[deviceId] = Math.max(0, Math.round(((Number.isFinite(now) ? now : Date.now()) - s.at) / 1000));
    else row.anon++;
    dirtyMonths.add(month);
    return 'ok';
}

/** 발송 장부 사본. 예: getSends()['1765678901234'] → { at:1765678901234, src:'auto', tid:'publish', max:1300, count:1284, missed:3 }
 * @returns {object}
 * [연계] ← 통계 화면용 조회(다음 단계) · 시험 */
function getSends() {
    init();
    try { return JSON.parse(JSON.stringify(sends)); } catch (e) { return {}; }
}

/** 한 발송의 누름 기록 사본. 예: getOpens(1765678901234) → { d: { 'dev_…': 42 }, anon: 0 } (42 = 발송 42초 뒤에 누름)
 * @param {number|string} sid  @returns {{d:object, anon:number}} 장부에 없는 번호·누름이 없는 발송이면 빈 기록
 * [연계] ← 통계 화면용 조회(다음 단계) · 시험 */
function getOpens(sid) {
    init();
    const key = String(sid);
    if (!own(sends, key)) return { d: {}, anon: 0 };
    const book = _month(monthOf(sends[key].at));
    try { return own(book, key) ? JSON.parse(JSON.stringify(book[key])) : { d: {}, anon: 0 }; } catch (e) { return { d: {}, anon: 0 }; }
}

/** 바뀐 파일만 쓴다(임시 파일에 쓴 뒤 이름 바꾸기). 쓰기에 실패한 파일은 「바뀜」 표시를 그대로 둬 다음 주기에 다시 쓴다(다른 파일은 계속 쓴다).
 * @returns {void}
 * [연계] ← init 의 5초 타이머 · server.js 종료 처리 · 시험 */
function flushSync() {
    if (sendsDirty) {
        try { writeFileAtomic(FILES.PUSH_SEND_LOG, JSON.stringify(sends), 'utf8'); sendsDirty = false; }
        catch (e) { console.error('[push_open_log] 발송 장부 기록 실패 — 다음 주기에 다시 쓴다:', e && e.message); }
    }
    Array.from(dirtyMonths).forEach((m) => {
        try { writeFileAtomic(opensFile(m), JSON.stringify(months[m]), 'utf8'); dirtyMonths.delete(m); }
        catch (e) { console.error(`[push_open_log] 누름 기록(${m}) 기록 실패 — 다음 주기에 다시 쓴다:`, e && e.message); }
    });
}

/** 타이머를 멈춘다(시험용).
 * @returns {void}
 * [연계] ← 시험 */
function stop() {
    if (flushTimer) { clearInterval(flushTimer); flushTimer = null; }
}

module.exports = {
    init, beginSend, endSend, withSid, knows, recordOpen, getSends, getOpens, monthOf, flushSync, stop, SID_RE
};
