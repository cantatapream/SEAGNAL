/**
 * ============================================================================
 * 파일명: services/device_activity.js
 * 역할: 「어느 폰이 언제 앱을 열었나」를 적어 두는 서비스.
 *       ① 폰마다 처음 온 날·마지막으로 온 날·폰 종류·앱 버전·관리자 폰 여부 (device_seen.json)
 *       ② 날짜×폰×시(몇 시에 썼나) · 날짜×시×기능(어떤 기능을 몇 시에 썼나) (usage_hours.json)
 * ----------------------------------------------------------------------------
 * [왜 필요한가] (2026-12-14 사용자 「현재보다 더 고도화된 통계시스템을 만들고 싶어」)
 *   지금까지는 방문 수가 「하루 몇 번」으로만 쌓여 어느 폰인지 몰랐고(visit_queue.js),
 *   기능 사용은 날짜까지만 적혀 시간대를 몰랐다(usage_queue.js). 그래서 「최근 30일 사용자」·「휴면」·
 *   「특보가 나간 뒤 몇 시간 안에 들어온 사람」·「시간대별 이용」을 낼 수 없었다.
 *   또 관리자 폰의 시험 사용이 통계에 섞였는데, 어느 폰이 관리자 폰인지 서버가 몰랐다.
 *
 * [무엇을 하나]
 *   - isDeviceId(id)      : 기기 번호 꼴 검사(아래 DEVICE_ID_RE)
 *   - touch()             : 폰이 왔다고 적는다 — 마지막 온 날 + 그 시(時) 칸 +1 (+폰 종류·버전·관리자 여부)
 *   - bumpFeatureHours()  : 기능 사용을 시(時) 칸에 적는다
 *   - adminDeviceSet()    : 관리자 폰 번호 모음 — 통계에서 빼는 데 쓴다
 *   - peek(id)            : 그 폰의 종류·관리자 폰 여부만 본다(머문 시간 기록이 관리자 폰을 거르는 데)
 *   - getSeenSnapshot() / getHoursSnapshot() : 통계 화면용 사본
 *   - 시간대 기록은 최근 KEEP_DAYS(180)일만 둔다 — 날이 바뀌어 첫 폰이 올 때 그보다 오래된 날을 지운다(2026-12-14 4단계)
 *   - init() / flushSync() / stop() : 메모리에 쌓고 5초마다 파일에 쓴다. 쓰기는 임시 파일에 쓴 뒤 이름 바꾸기(쓰다 꺼져도 반쪽 파일이 안 남는다),
 *                                     읽을 때 깨진 파일은 `<이름>.broken-<시각>` 으로 옮겨 두고 빈 기록으로 시작한다(2026-12-14 — push_open_log.js 와 같은 방식)
 *
 * [연계]
 *  - 사용하는 파일 : config/server_config.js(FILES.DEVICE_SEEN · FILES.USAGE_HOURS) · services/atomic_write.js(writeFileAtomic)
 *  - 나를 쓰는 곳  : routes/stats.js(GET /api/visit — 머리글 X-Device-Id·X-Client-Kind·X-App-Version·X-Client-Admin)
 *                    · routes/usage.js(POST /api/usage · 통계에서 관리자 폰 빼기) · server.js(종료 때 flushSync)
 *                    · routes/usage.js(GET /api/admin/stats/insight — 사본을 services/stats_insight.js 에 넘긴다) · services/subscriber_snapshot.js(일별 기록의 use 칸)
 *                    · services/app_events.js(readOrSetAside · isDeviceId · KINDS) · routes/usage.js(POST /api/app-event — touch · peek)
 *  - 보내는 쪽     : client/js/core/app_init.js updateVisitorStats() · client/js/shared/utils/utils.js trackUsage()
 *  - 백업          : cloud_backup.js(두 파일 모두 매일 백업)
 *  - 시험          : scripts/test_device_activity.js
 * ============================================================================
 */

'use strict';

const fs = require('fs');
const { FILES } = require('../config/server_config');
const { writeFileAtomic } = require('./atomic_write');

// 기기 번호 꼴. 앱이 만드는 번호는 두 가지다 — 'dev_<시각>_<무작위>'(survey_user.js 등) · UUID(promo_comment1.js).
// 둘 다 받도록 「글자·숫자·_·- 8~64자, 글자나 숫자로 시작, 숫자가 하나는 있음」으로 넓게 잡는다.
// 숫자를 요구하는 까닭: 'constructor'·'__proto__' 같은 자바스크립트 내부 이름이 번호로 들어오면 객체의 그 칸을 덮어쓴다.
const DEVICE_ID_RE = /^(?=.*\d)[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;
const KINDS = ['android', 'ios', 'web'];        // 안드로이드 앱 · 아이폰 홈 화면 앱 · 그 밖(브라우저 탭·PC)
const VERSION_RE = /^\d{1,4}(\.\d{1,4}){0,3}$/;  // 앱 버전 꼴(예: 1.3.1)
// 하루에 새로 적는 기기 번호 한도 — 없으면: 로그인 없는 창구(/api/visit · /api/usage)로 지어낸 번호를 끝없이 보내 파일을 키울 수 있다.
// 이미 아는 번호는 한도와 상관없이 늘 적는다. 지금 등록 기기가 1,500대쯤이라 정상 사용으로는 닿지 않는다.
const MAX_NEW_PER_DAY = 3000;
const FLUSH_INTERVAL_MS = 5000;                  // visit_queue.js·usage_queue.js 와 같은 주기
// 시간대 기록(usage_hours.json)을 두는 날 수 — 없으면: 파일이 끝없이 커지고, 5초마다 통째로 다시 쓰는 시간도 함께 늘어 그동안 서버가 다른 요청을 못 받는다.
// 180일인 까닭: 화면이 보는 가장 긴 것이 「다시 오는 비율 8주」(처음 온 날 + 62일)와 「최근 90일」이라 그 두 배쯤이면 넉넉하다.
// device_seen.json(폰마다 한 줄)은 지우지 않는다 — 「휴면」을 세려면 오래 안 온 폰의 줄이 있어야 한다.
const KEEP_DAYS = 180;

let seen = {};                                   // { 기기번호: { first:'YYYY-MM-DD', last:'YYYY-MM-DD', kind?, ver?, admin? } }
let hours = { byDevice: {}, byFeature: {} };     // byDevice[날짜][기기][시] = 요청 수 · byFeature[날짜][시][기능] = 건수
let newCount = { date: '', n: 0 };               // 오늘 새로 적은 번호 수(메모리에만 — 서버가 다시 뜨면 0부터)
let seenDirty = false;
let hoursDirty = false;
let flushTimer = null;
let initialized = false;

/** 파일을 읽어 객체로. 없으면 fallback. 깨졌으면(JSON 이 아니거나 객체가 아님) 그 파일을 `<이름>.broken-<시각>` 으로 옮겨 두고 fallback 으로 시작한다.
 * 예: _read(FILES.DEVICE_SEEN, {}) → {…}
 * @param {string} filePath  @param {object} fallback  @returns {object}
 * [연계] ← init. 옮겨 두는 까닭: 그대로 두면 5초 뒤 쓰기가 빈 기록으로 덮어써 살릴 수 있던 내용까지 잃는다(2단계 독립 검토 2026-12-14 — 설계 기록 6-9).
 *   옮기기도 실패하면 로그만 남기고 계속한다(접속 기록보다 서버가 뜨는 것이 먼저다). */
function _read(filePath, fallback) {
    if (!fs.existsSync(filePath)) return fallback;
    let why = '객체 꼴이 아님';
    try {
        const v = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    } catch (e) { why = e && e.message; }
    let n = Date.now(), keep = filePath + '.broken-' + n;
    while (fs.existsSync(keep)) keep = filePath + '.broken-' + (++n);   // 같은 순간에 두 파일이 깨져 있어도 앞서 옮겨 둔 것을 덮지 않는다
    try { fs.renameSync(filePath, keep); console.error(`[device_activity] 깨진 파일을 ${keep} 로 옮겨 두고 빈 기록으로 시작한다 (${why})`); }
    catch (e) { console.error(`[device_activity] 깨진 파일(${filePath} — ${why})을 옮겨 두지도 못했다:`, e && e.message); }
    return fallback;
}

/** 서버가 뜰 때 한 번 — 두 파일을 메모리에 올리고 5초 쓰기 타이머를 건다(여러 번 불러도 한 번만).
 * @returns {void}
 * [연계] ← routes/stats.js · routes/usage.js (불러올 때) */
function init() {
    if (initialized) return;
    initialized = true;
    seen = _read(FILES.DEVICE_SEEN, {});
    const h = _read(FILES.USAGE_HOURS, {});
    hours = {
        byDevice: (h.byDevice && typeof h.byDevice === 'object') ? h.byDevice : {},
        byFeature: (h.byFeature && typeof h.byFeature === 'object') ? h.byFeature : {}
    };
    flushTimer = setInterval(flushSync, FLUSH_INTERVAL_MS);
    if (flushTimer.unref) flushTimer.unref();   // 시험·스크립트가 이 타이머 때문에 안 끝나는 일이 없게
}

/** 기기 번호 꼴이 맞나. 예: isDeviceId('dev_1733650000000_ab12cd34') → true · isDeviceId('constructor') → false
 * @param {*} id  @returns {boolean}
 * [연계] ← touch · routes/usage.js(POST /api/usage) */
function isDeviceId(id) {
    return typeof id === 'string' && DEVICE_ID_RE.test(id);
}

/** KST 시각 객체에서 날짜·시 글자를 뽑는다. 예: (2026-12-14 09:05 KST) → { date:'2026-12-14', hour:'09' }
 * @param {Date} kstDate - UTC 칸에 KST 값을 넣은 Date(routes 가 +9시간 해서 넘긴다 — visit_queue.js 와 같은 약속)
 * @returns {{date:string, hour:string}}
 * [연계] ← touch · bumpFeatureHours */
function _when(kstDate) {
    return { date: kstDate.toISOString().split('T')[0], hour: String(kstDate.getUTCHours()).padStart(2, '0') };
}

/**
 * 폰이 왔다고 적는다 — 마지막 온 날을 오늘로, 그 시(時) 칸을 +1.
 * 예: touch({ deviceId:'dev_1733650000000_ab12cd34', kind:'android', ver:'1.3.1', isAdmin:false, kstDate })
 *     → true (device_seen 에 last=오늘 · usage_hours.byDevice[오늘][번호]['09'] += 1)
 * @param {object} p
 * @param {string} p.deviceId - 기기 번호
 * @param {string} [p.kind] - 'android'|'ios'|'web'. 모르는 값이면 적지 않는다(앞서 적힌 값을 그대로 둔다)
 * @param {string} [p.ver] - 앱 버전. 꼴이 안 맞으면 적지 않는다
 * @param {boolean} [p.isAdmin] - 관리자 폰 여부. undefined 면 건드리지 않는다(/api/usage 는 이 값을 모른다)
 * @param {Date} p.kstDate
 * @returns {boolean} 적었으면 true. 번호 꼴이 틀렸거나 오늘 새 번호 한도를 넘었으면 false(부르는 쪽은 'anonymous' 로 센다)
 * [연계] ← routes/stats.js(/api/visit) · routes/usage.js(/api/usage) — 「최근 30일 사용자」·「휴면」·시간대 통계의 바탕
 */
function touch({ deviceId, kind, ver, isAdmin, kstDate }) {
    try {
        if (!isDeviceId(deviceId)) return false;
        const { date, hour } = _when(kstDate);
        let row = Object.prototype.hasOwnProperty.call(seen, deviceId) ? seen[deviceId] : null;
        if (!row) {
            if (newCount.date !== date) newCount = { date, n: 0 };
            if (newCount.n >= MAX_NEW_PER_DAY) return false;
            newCount.n++;
            row = seen[deviceId] = { first: date, last: date };
            seenDirty = true;
        }
        if (row.last !== date) { row.last = date; seenDirty = true; }
        if (KINDS.indexOf(kind) !== -1 && row.kind !== kind) { row.kind = kind; seenDirty = true; }
        if (typeof ver === 'string' && VERSION_RE.test(ver) && row.ver !== ver) { row.ver = ver; seenDirty = true; }
        if (isAdmin === true && row.admin !== true) { row.admin = true; seenDirty = true; }
        if (isAdmin === false && row.admin) { delete row.admin; seenDirty = true; }

        if (!hours.byDevice[date]) _prune(date);   // 그날의 첫 폰 — 오래된 날을 지운다(하루 한 번)
        const day = hours.byDevice[date] || (hours.byDevice[date] = {});
        const dev = Object.prototype.hasOwnProperty.call(day, deviceId) ? day[deviceId] : (day[deviceId] = {});
        dev[hour] = (dev[hour] || 0) + 1;
        hoursDirty = true;
        return true;
    } catch (e) {
        console.error('[device_activity] touch 실패:', e && e.message);
        return false;
    }
}

/** 시간대 기록에서 오래된 날(오늘에서 KEEP_DAYS 일보다 앞)을 지운다. 예: _prune('2026-12-14') → 2026-06-17 까지의 날짜 칸 삭제
 * @param {string} today - 'YYYY-MM-DD'(KST)  @returns {number} 지운 날짜 칸 수
 * [연계] ← touch(그날의 첫 폰이 올 때 한 번). 날짜 글자가 아닌 열쇠는 건드리지 않는다.
 *   ⚠「다시 오는 비율」은 처음 온 날이 남아 있는 기록보다 앞인 폰을 견주지 않는다(services/stats_insight.js patterns) — 지운 날을 「안 왔다」로 읽지 않게. */
function _prune(today) {
    const t = Date.parse(today + 'T00:00:00Z');
    if (Number.isNaN(t)) return 0;
    const cut = new Date(t - (KEEP_DAYS - 1) * 86400000).toISOString().split('T')[0];   // 이 날짜부터 남긴다
    let n = 0;
    [hours.byDevice, hours.byFeature].forEach((m) => {
        Object.keys(m).forEach((d) => { if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d < cut) { delete m[d]; n++; } });
    });
    if (n) { hoursDirty = true; console.log(`[device_activity] 시간대 기록에서 ${cut} 앞의 날짜 칸 ${n}개를 지웠다(최근 ${KEEP_DAYS}일만 둔다)`); }
    return n;
}

/**
 * 기능 사용을 시(時) 칸에 적는다(기기 구분 없이 — 「어떤 기능을 몇 시에 많이 쓰나」용).
 * 예: bumpFeatureHours({ features:['ocean.wind','ocean.wave'], kstDate }) → byFeature[오늘]['09']['ocean.wind'] += 1 …
 * @param {object} p
 * @param {string[]} p.features - 이름표에 있는 기능 키만 넘긴다(검사는 routes/usage.js 가 한다)
 * @param {Date} p.kstDate
 * @returns {void}
 * [연계] ← routes/usage.js(POST /api/usage)
 */
function bumpFeatureHours({ features, kstDate }) {
    try {
        if (!Array.isArray(features) || !features.length) return;
        const { date, hour } = _when(kstDate);
        const day = hours.byFeature[date] || (hours.byFeature[date] = {});
        const slot = day[hour] || (day[hour] = {});
        for (let i = 0; i < features.length; i++) {
            const f = features[i];
            slot[f] = (Object.prototype.hasOwnProperty.call(slot, f) ? slot[f] : 0) + 1;
        }
        hoursDirty = true;
    } catch (e) {
        console.error('[device_activity] bumpFeatureHours 실패:', e && e.message);
    }
}

/** 관리자 폰 번호 모음. 예: adminDeviceSet().has('dev_…') → true
 * @returns {Set<string>}
 * [연계] ← routes/usage.js computeUsageAggregation — 관리자 폰의 시험 사용을 통계에서 빼기 위해 */
function adminDeviceSet() {
    const out = new Set();
    Object.keys(seen).forEach(id => { if (seen[id] && seen[id].admin === true) out.add(id); });
    return out;
}

/** 그 폰의 종류·관리자 폰 여부·앱 버전만 본다. 예: peek('dev_…') → { kind:'android', admin:false, ver:'1.3.1' } · 모르는 번호 → null
 * @param {string} id  @returns {{kind:string, admin:boolean, ver:string}|null} ver 를 모르면 ''
 * [연계] ← routes/usage.js(POST /api/app-event — 머문 시간을 폰 종류 칸에 넣고 관리자 폰은 빼는 데)
 *          · services/client_error_log.js(화면 오류가 어느 앱 버전에서 났나 — 휴대폰이 보내는 버전을 믿지 않고 여기서 찾는다) */
function peek(id) {
    if (!Object.prototype.hasOwnProperty.call(seen, id) || !seen[id]) return null;
    return { kind: seen[id].kind || '', admin: seen[id].admin === true, ver: seen[id].ver || '' };
}

/** 기기별 기록 사본. 예: getSeenSnapshot()['dev_…'] → { first:'2026-12-14', last:'2026-12-14', kind:'android', ver:'1.3.1' }
 * @returns {object}
 * [연계] ← 통계 화면용 조회(다음 단계) · 시험 */
function getSeenSnapshot() {
    try { return JSON.parse(JSON.stringify(seen)); } catch (e) { return {}; }
}

/** 시간대 기록 사본. 예: getHoursSnapshot().byDevice['2026-12-14']['dev_…']['09'] → 3
 * @returns {{byDevice:object, byFeature:object}}
 * [연계] ← 통계 화면용 조회(다음 단계) · 시험 */
function getHoursSnapshot() {
    try { return JSON.parse(JSON.stringify(hours)); } catch (e) { return { byDevice: {}, byFeature: {} }; }
}

/** 바뀐 파일만 쓴다(임시 파일에 쓴 뒤 이름 바꾸기). 쓰기에 실패한 파일은 「바뀜」 표시를 그대로 둬 다음 주기에 다시 쓴다.
 * @returns {void}
 * [연계] ← init 의 5초 타이머 · server.js 종료 처리 · 시험
 * [왜 동기 쓰기 하나로] 종전에는 5초 타이머가 비동기 쓰기, 종료 때가 동기 쓰기였다 — 둘이 겹치면 같은 파일에 두 쓰기가 섞일 수 있었다(설계 기록 6-9).
 *   쓰는 길을 하나로 줄이고, 임시 파일에 다 쓴 뒤 이름을 바꿔 반쪽 파일이 남지 않게 한다. */
function flushSync() {
    if (seenDirty) {
        try { writeFileAtomic(FILES.DEVICE_SEEN, JSON.stringify(seen), 'utf8'); seenDirty = false; }
        catch (e) { console.error('[device_activity] device_seen.json 기록 실패 — 다음 주기에 다시 쓴다:', e && e.message); }
    }
    if (hoursDirty) {
        try { writeFileAtomic(FILES.USAGE_HOURS, JSON.stringify(hours), 'utf8'); hoursDirty = false; }
        catch (e) { console.error('[device_activity] usage_hours.json 기록 실패 — 다음 주기에 다시 쓴다:', e && e.message); }
    }
}

/** 타이머를 멈춘다(시험용).
 * @returns {void}
 * [연계] ← 시험 */
function stop() {
    if (flushTimer) { clearInterval(flushTimer); flushTimer = null; }
}

module.exports = {
    init, isDeviceId, touch, bumpFeatureHours, adminDeviceSet, peek,
    getSeenSnapshot, getHoursSnapshot, flushSync, stop,
    readOrSetAside: _read,   // 깨진 파일을 옮겨 두고 읽기 — services/app_events.js 가 같은 방식으로 쓴다
    MAX_NEW_PER_DAY, KINDS, KEEP_DAYS
};
