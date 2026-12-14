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
 *   - getSeenSnapshot() / getHoursSnapshot() : 통계 화면용 사본
 *   - init() / flushSync() / stop() : visit_queue.js·usage_queue.js 와 같은 꼴(메모리에 쌓고 5초마다 파일에 쓴다)
 *
 * [연계]
 *  - 사용하는 파일 : config/server_config.js(FILES.DEVICE_SEEN · FILES.USAGE_HOURS)
 *  - 나를 쓰는 곳  : routes/stats.js(GET /api/visit — 머리글 X-Device-Id·X-Client-Kind·X-App-Version·X-Client-Admin)
 *                    · routes/usage.js(POST /api/usage · 통계에서 관리자 폰 빼기) · server.js(종료 때 flushSync)
 *  - 보내는 쪽     : client/js/core/app_init.js updateVisitorStats() · client/js/shared/utils/utils.js trackUsage()
 *  - 백업          : cloud_backup.js(두 파일 모두 매일 백업)
 *  - 시험          : scripts/test_device_activity.js
 * ============================================================================
 */

'use strict';

const fs = require('fs');
const fsp = fs.promises;
const { FILES } = require('../config/server_config');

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

let seen = {};                                   // { 기기번호: { first:'YYYY-MM-DD', last:'YYYY-MM-DD', kind?, ver?, admin? } }
let hours = { byDevice: {}, byFeature: {} };     // byDevice[날짜][기기][시] = 요청 수 · byFeature[날짜][시][기능] = 건수
let newCount = { date: '', n: 0 };               // 오늘 새로 적은 번호 수(메모리에만 — 서버가 다시 뜨면 0부터)
let seenDirty = false;
let hoursDirty = false;
let isFlushing = false;
let flushTimer = null;
let initialized = false;

/** 파일을 읽어 객체로. 없거나 깨졌으면 fallback. 예: _read(FILES.DEVICE_SEEN, {}) → {…}
 * @param {string} filePath  @param {object} fallback  @returns {object}
 * [연계] ← init */
function _read(filePath, fallback) {
    try {
        if (fs.existsSync(filePath)) {
            const v = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            if (v && typeof v === 'object' && !Array.isArray(v)) return v;
        }
    } catch (e) {
        console.error(`[device_activity] 초기 로드 실패 (${filePath}):`, e && e.message);
    }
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
    flushTimer = setInterval(() => {
        _flushAsync().catch(err => console.error('[device_activity] flushAsync 예외:', err && err.message));
    }, FLUSH_INTERVAL_MS);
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

/** 바뀐 것이 있으면 파일에 쓴다(5초마다). 쓰는 동안 들어온 것은 다음 주기에 쓴다.
 * @returns {Promise<void>}
 * [연계] ← init 의 타이머 */
async function _flushAsync() {
    if (isFlushing) return;
    if (!seenDirty && !hoursDirty) return;
    isFlushing = true;
    const writeSeen = seenDirty, writeHours = hoursDirty;
    seenDirty = false; hoursDirty = false;
    try {
        if (writeSeen) {
            try { await fsp.writeFile(FILES.DEVICE_SEEN, JSON.stringify(seen), 'utf8'); }
            catch (e) { console.error('[device_activity] device_seen.json 기록 실패:', e && e.message); seenDirty = true; }
        }
        if (writeHours) {
            try { await fsp.writeFile(FILES.USAGE_HOURS, JSON.stringify(hours), 'utf8'); }
            catch (e) { console.error('[device_activity] usage_hours.json 기록 실패:', e && e.message); hoursDirty = true; }
        }
    } finally {
        isFlushing = false;
    }
}

/** 서버가 꺼질 때 남은 것을 바로 쓴다.
 * @returns {void}
 * [연계] ← server.js 종료 처리 · 시험 */
function flushSync() {
    try {
        fs.writeFileSync(FILES.DEVICE_SEEN, JSON.stringify(seen), 'utf8');
        fs.writeFileSync(FILES.USAGE_HOURS, JSON.stringify(hours), 'utf8');
        seenDirty = false; hoursDirty = false;
    } catch (e) {
        console.error('[device_activity] flushSync 실패:', e && e.message);
    }
}

/** 타이머를 멈춘다(시험용).
 * @returns {void}
 * [연계] ← 시험 */
function stop() {
    if (flushTimer) { clearInterval(flushTimer); flushTimer = null; }
}

module.exports = {
    init, isDeviceId, touch, bumpFeatureHours, adminDeviceSet,
    getSeenSnapshot, getHoursSnapshot, flushSync, stop,
    MAX_NEW_PER_DAY, KINDS
};
