/**
 * ============================================================================
 * 파일명: services/app_events.js
 * 역할: 통계 고도화 4단계의 새 기록 셋을 적어 두는 서비스.
 *       ① 처음 설정 과정(튜토리얼)에서 폰마다 어디까지 갔나            (onboard_stages.json)
 *       ② 폰마다 고른 관심해역 — 알림 등록을 안 한 폰도                 (device_zones.json)
 *       ③ 한 번 열어 얼마나 머물렀나 — 날짜×폰 종류로 합친 값(폰별로는 적지 않는다) (dwell_time.json)
 * ----------------------------------------------------------------------------
 * [왜 필요한가] (2026-12-14 사용자 「현재보다 더 고도화된 통계시스템을 만들고 싶어」 · 「고도화는 네가 말한대로 모든 안에 대해서 작동하도록 수정해줘. 진행하자」)
 *   - 새로 온 사람이 튜토리얼의 어느 대목에서 그만두는지 알 길이 없었다(진행 상황은 폰 안에만 있었다).
 *   - 관심해역은 알림을 등록한 폰 것만 서버에 왔다(/api/subscribe) — 등록 안 한 폰의 해역 분포를 몰랐다.
 *   - 머문 시간은 어디에도 없었다.
 *
 * [무엇을 하나]
 *   - recordStage()  : 「이 폰이 튜토리얼의 이 대목까지 왔다」 — 대목마다 처음 온 날짜 하나만 남긴다
 *   - recordZones()  : 「이 폰의 관심해역」 — 올 때마다 통째로 바꿔 적는다(전부 켜 둔 폰은 all:true)
 *   - recordDwell()  : 「한 번 열어 N초 머물렀다」 — 날짜×폰 종류 칸에 더한다
 *   - getOnboard() / getZones() / getDwell() : 통계 화면용 사본
 *   - init() / flushSync() / stop() : 메모리에 쌓고 5초마다 바뀐 파일만 쓴다(임시 파일에 쓴 뒤 이름 바꾸기 — device_activity.js 와 같은 방식)
 *
 * [연계]
 *  - 사용하는 파일 : config/server_config.js(FILES.ONBOARD_STAGES · DEVICE_ZONES · DWELL_TIME) · services/atomic_write.js
 *                    · services/device_activity.js(readOrSetAside — 깨진 파일을 옮겨 두고 읽기)
 *                    · services/push_helpers.js(ZONE_HIERARCHY · expandToMinorZones — 받을 해역 이름)
 *  - 나를 쓰는 곳  : routes/usage.js(POST /api/app-event · GET /api/admin/stats/insight) · server.js(종료 때 flushSync)
 *  - 보내는 쪽     : client/js/shared/utils/app_events.js
 *  - 백업          : cloud_backup.js(세 파일 모두)
 *  - 시험          : scripts/test_app_events.js
 *  - 설계          : services/stats_upgrade.design.md 8장
 * ============================================================================
 */

'use strict';

const { FILES } = require('../config/server_config');
const { writeFileAtomic } = require('./atomic_write');
const deviceActivity = require('./device_activity');
const { ZONE_HIERARCHY, expandToMinorZones } = require('./push_helpers');

// 튜토리얼의 대목(차례대로). 'push' 는 알림 허용을 물어야 하는 폰에만 나온다(client/js/onboarding/tutorial_core.js _GROUPS).
const STAGES = ['start', 'zone', 'zone_done', 'push', 'tide', 'wx', 'done'];
// 머문 시간을 나눠 적는 아래 큰 탭(client 의 #bottom-tab-bar data-target 과 짝 — client/js/shared/utils/app_events.js TAB_OF)
const DWELL_TABS = ['weather', 'ocean_map', 'ocean_life', 'news_hub'];
// 머문 시간 분포의 경계(초): 30초 미만 / 2분 미만 / 10분 미만 / 30분 미만 / 그 이상 → 5칸
const DWELL_EDGES = [30, 120, 600, 1800];
// 한 번에 셀 수 있는 가장 긴 시간(초). 없으면: 화면을 켜 둔 채 둔 PC·태블릿 한 대, 또는 지어낸 큰 숫자 하나가 평균을 통째로 끌어올린다.
// 넘는 값은 버리지 않고 이 값으로 줄여 센다(「30분 이상」 칸에는 그대로 들어간다).
const DWELL_CAP_SEC = 3600;
const KINDS = deviceActivity.KINDS;
const FLUSH_INTERVAL_MS = 5000;

const stores = {
    onboard: { file: FILES.ONBOARD_STAGES, data: {}, dirty: false },   // { 기기번호: { start:'YYYY-MM-DD', zone:'…', … } }
    zones: { file: FILES.DEVICE_ZONES, data: {}, dirty: false },       // { 기기번호: { all:true, at:'YYYY-MM-DD' } | { z:['해역',…], at } }
    dwell: { file: FILES.DWELL_TIME, data: {}, dirty: false }          // { 날짜: { android|ios|web|etc: { n, sec, b:[5칸], tabs:{ weather:초, … } } } }
};
let minorSet = null;        // 받을 해역 이름(소분류 전부)
let flushTimer = null;
let initialized = false;

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const dateOf = (kstDate) => kstDate.toISOString().split('T')[0];

/** 받을 해역 이름 모음(소분류 전부 — 구역 개편으로 갈린 새 이름 포함). 예: _minors().has('부산앞바다') → true
 * @returns {Set<string>}
 * [연계] ← recordZones. 처음 부를 때 한 번 만든다(push_helpers 의 표가 기준) */
function _minors() {
    if (!minorSet) minorSet = new Set(expandToMinorZones(Object.keys(ZONE_HIERARCHY)));
    return minorSet;
}

/** 서버가 뜰 때 한 번 — 세 파일을 메모리에 올리고 5초 쓰기 타이머를 건다(여러 번 불러도 한 번만).
 * @returns {void}
 * [연계] ← routes/usage.js (불러올 때) */
function init() {
    if (initialized) return;
    initialized = true;
    Object.keys(stores).forEach((k) => { stores[k].data = deviceActivity.readOrSetAside(stores[k].file, {}); });
    flushTimer = setInterval(flushSync, FLUSH_INTERVAL_MS);
    if (flushTimer.unref) flushTimer.unref();   // 시험·스크립트가 이 타이머 때문에 안 끝나는 일이 없게
}

/**
 * 「이 폰이 튜토리얼의 이 대목까지 왔다」를 적는다. 대목마다 처음 온 날짜만 남는다(다시 와도 그대로).
 * 예: recordStage({ deviceId:'dev_1733650000000_ab12cd34', stage:'zone', kstDate }) → 'ok' · 또 부르면 'dup' · stage:'x' → 'bad'
 *     (「시작」이 아직 안 적힌 폰이면 같은 날짜로 「시작」도 함께 적는다)
 * @param {object} p
 * @param {string} p.deviceId - 이미 꼴을 본 기기 번호(routes 가 device_activity.touch 로 확인해 넘긴다)
 * @param {string} p.stage - STAGES 중 하나
 * @param {Date} p.kstDate
 * @returns {'ok'|'dup'|'bad'}
 * [연계] ← routes/usage.js(POST /api/app-event t:'onboard') → 화면 「처음 설정 과정」(stats_insight.js funnel)
 */
function recordStage({ deviceId, stage, kstDate }) {
    if (!deviceActivity.isDeviceId(deviceId) || STAGES.indexOf(stage) === -1) return 'bad';
    const all = stores.onboard.data;
    const row = own(all, deviceId) && all[deviceId] && typeof all[deviceId] === 'object' ? all[deviceId] : (all[deviceId] = {});
    if (own(row, stage)) return 'dup';
    row[stage] = dateOf(kstDate);
    // 어느 대목이든 왔다는 것은 튜토리얼을 시작했다는 뜻이다 — 「시작」 알림만 길에서 잃어도 뒤 대목이 시작보다 많아지지(100% 넘지) 않게 같이 적는다
    if (!own(row, 'start')) row.start = row[stage];
    stores.onboard.dirty = true;
    return 'ok';
}

/**
 * 「이 폰의 관심해역」을 적는다(올 때마다 통째로 바꾼다). 전부 켜 둔 폰(=고르지 않은 폰)은 이름 대신 all:true 로 적는다.
 * 예: recordZones({ deviceId, all:true, kstDate }) → 'ok'
 *     recordZones({ deviceId, zones:['부산앞바다','없는바다'], kstDate }) → 'ok' (z:['부산앞바다'] — 모르는 이름은 버린다)
 *     recordZones({ deviceId, zones:[], kstDate }) → 'ok' (z:[] — 전부 끈 폰)
 *     recordZones({ deviceId, zones:['없는바다'], kstDate }) → 'bad' (아는 이름이 하나도 없으면 적혀 있던 것을 지우지 않는다) · zones:'x' → 'bad'
 * @param {object} p
 * @param {string} p.deviceId  @param {boolean} [p.all]  @param {string[]} [p.zones]  @param {Date} p.kstDate
 * @returns {'ok'|'same'|'bad'} 'same' = 적혀 있는 것과 같아 파일을 다시 쓰지 않는다(날짜만 바뀌는 쓰기를 줄인다)
 * [연계] ← routes/usage.js(POST /api/app-event t:'zones') → 화면 「관심해역(모든 폰)」(stats_insight.js zonesAll)
 *   받는 이름은 push_helpers 의 소분류 표에 있는 것만 — 로그인 없는 창구라 아무 글자나 적히지 않게.
 *   앱은 소분류 이름만 보낸다 → 대분류·중분류를 풀어 주지 않는다(push_helpers.expandToMinorZones 를 여기서 쓰지 않는다:
 *   모르는 이름 5만 개에 8초가 걸려 요청 하나로 서버가 멈춘다 — 2026-12-14 실측). 이름마다 표에 있는지만 본다(길이에 비례).
 */
function recordZones({ deviceId, all, zones, kstDate }) {
    if (!deviceActivity.isDeviceId(deviceId)) return 'bad';
    let next;
    if (all === true) next = { all: true };
    else if (Array.isArray(zones)) {
        const ok = _minors();
        const picked = Array.from(new Set(zones.filter((z) => typeof z === 'string' && ok.has(z)))).sort();
        if (zones.length && !picked.length) return 'bad';
        next = picked.length >= ok.size ? { all: true } : { z: picked };
    } else return 'bad';
    const cur = own(stores.zones.data, deviceId) ? stores.zones.data[deviceId] : null;
    const same = cur && (next.all ? cur.all === true : (Array.isArray(cur.z) && cur.z.join('|') === next.z.join('|') && cur.all !== true));
    if (same) return 'same';
    next.at = dateOf(kstDate);
    stores.zones.data[deviceId] = next;
    stores.zones.dirty = true;
    return 'ok';
}

/**
 * 「한 번 열어 N초 머물렀다」를 날짜×폰 종류 칸에 더한다. 폰별로는 적지 않는다(한 대를 따라가 보는 기록을 만들지 않는다).
 * 예: recordDwell({ kind:'android', sec:95, tabs:{ weather:60, ocean_map:35 }, kstDate }) → 'ok'
 *     (그날 android 칸: n+1 · sec+95 · b[1]+1(30초~2분) · tabs.weather+60 · tabs.ocean_map+35)
 *     recordDwell({ kind:'android', sec:0, … }) → 'bad' · sec:99999 → 3600 으로 줄여 센다
 * @param {object} p
 * @param {string} p.kind - 'android'|'ios'|'web' (그 밖이면 'etc' 칸 — 「전체」에만 들어간다. 이용 패턴 탭이 종류 모르는 기기를 다루는 것과 같게)
 * @param {number} p.sec - 화면이 보인 시간(초)
 * @param {object} [p.tabs] - 아래 큰 탭별 초. 모르는 탭은 버린다. 합이 sec 을 넘으면 비율대로 줄인다
 * @param {Date} p.kstDate
 * @returns {'ok'|'bad'}
 * [연계] ← routes/usage.js(POST /api/app-event t:'dwell' — 관리자 폰·번호 모르는 폰은 거기서 거른다) → 화면 「한 번 열면 얼마나 머무나」(stats_insight.js dwell)
 */
function recordDwell({ kind, sec, tabs, kstDate }) {
    if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 1) return 'bad';
    const s = Math.min(Math.round(sec), DWELL_CAP_SEC);
    const k = KINDS.indexOf(kind) !== -1 ? kind : 'etc';
    const date = dateOf(kstDate);
    const day = own(stores.dwell.data, date) ? stores.dwell.data[date] : (stores.dwell.data[date] = {});
    const cell = own(day, k) ? day[k] : (day[k] = { n: 0, sec: 0, b: [0, 0, 0, 0, 0], tabs: {} });
    cell.n++; cell.sec += s;
    let bi = DWELL_EDGES.findIndex((edge) => s < edge);
    if (bi === -1) bi = DWELL_EDGES.length;
    cell.b[bi]++;
    if (tabs && typeof tabs === 'object') {
        const part = {};
        let sum = 0;
        DWELL_TABS.forEach((t) => {
            const v = own(tabs, t) ? Number(tabs[t]) : 0;
            if (Number.isFinite(v) && v > 0) { part[t] = v; sum += v; }
        });
        const scale = sum > s ? s / sum : 1;   // 탭별 합이 전체보다 크면(전체가 한도로 줄었거나 지어낸 값) 비율대로 줄인다
        Object.keys(part).forEach((t) => { const v = Math.round(part[t] * scale); if (v > 0) cell.tabs[t] = (cell.tabs[t] || 0) + v; });
    }
    stores.dwell.dirty = true;
    return 'ok';
}

/** 사본 하나. @param {string} k @returns {object} [연계] ← 아래 셋 */
function _copy(k) { try { return JSON.parse(JSON.stringify(stores[k].data)); } catch (e) { console.error(`[app_events] ${k} 사본을 못 만듦 — 화면에는 기록 없음으로 나간다:`, e && e.message); return {}; } }
/** 처음 설정 과정 기록 사본. 예: getOnboard()['dev_…'] → { start:'2026-12-14', zone:'2026-12-14' }  @returns {object}  [연계] ← routes/usage.js insight */
function getOnboard() { return _copy('onboard'); }
/** 관심해역 기록 사본. 예: getZones()['dev_…'] → { z:['부산앞바다'], at:'2026-12-14' }  @returns {object}  [연계] ← routes/usage.js insight */
function getZones() { return _copy('zones'); }
/** 머문 시간 기록 사본. 예: getDwell()['2026-12-14'].android → { n:3, sec:410, b:[0,2,1,0,0], tabs:{ weather:300 } }  @returns {object}  [연계] ← routes/usage.js insight */
function getDwell() { return _copy('dwell'); }
/** 받는 해역 이름 전부(화면이 「아무도 안 고른 해역」까지 보이게). 예: allZones().length → 48  @returns {string[]}  [연계] ← routes/usage.js insight */
function allZones() { return Array.from(_minors()); }

/** 바뀐 파일만 쓴다(임시 파일에 쓴 뒤 이름 바꾸기). 실패한 파일은 「바뀜」 표시를 그대로 둬 다음 주기에 다시 쓴다.
 * @returns {void}
 * [연계] ← init 의 5초 타이머 · server.js 종료 처리 · 시험 */
function flushSync() {
    Object.keys(stores).forEach((k) => {
        const st = stores[k];
        if (!st.dirty) return;
        try { writeFileAtomic(st.file, JSON.stringify(st.data), 'utf8'); st.dirty = false; }
        catch (e) { console.error(`[app_events] ${k} 기록 실패 — 다음 주기에 다시 쓴다:`, e && e.message); }
    });
}

/** 타이머를 멈춘다(시험용). @returns {void} [연계] ← 시험 */
function stop() {
    if (flushTimer) { clearInterval(flushTimer); flushTimer = null; }
}

module.exports = {
    init, recordStage, recordZones, recordDwell, getOnboard, getZones, getDwell, allZones, flushSync, stop,
    STAGES, DWELL_TABS, DWELL_EDGES, DWELL_CAP_SEC
};
