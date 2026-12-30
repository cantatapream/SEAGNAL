/**
 * ============================================================================
 * 파일명: services/widget_installs.js
 * 역할: 「어느 폰에 어떤 홈 화면 위젯이 놓여 있나」를 적어 두는 서비스(안드로이드). 관리자 「종합 통계 → 위젯」 탭의 바탕이다.
 * ----------------------------------------------------------------------------
 * [왜 필요한가] (2026-12-29 사용자 「위젯을 깔아놓은 사람을 카운트할수있을까 어떤종류로 깔앗는지 등 통계낼수잇게」 → 시안 「가안 · 한 장 요약」)
 *
 * [어떻게 세나]
 *   - 폰은 「지금 놓인 위젯 목록」을 통째로 보낸다(위젯을 놓거나 지우거나 크기를 바꿨을 때, 그리고 하루 한 번).
 *     놓음·지움은 앞서 받은 목록과 견줘 여기서 낸다 → 소식 하나를 길에서 잃어도 다음 소식에서 맞춰진다.
 *   - 앱을 통째로 지운 폰은 소식이 끊길 뿐 「지웠다」고 알리지 못한다 → 계산(stats_insight.js widgets)이 소식이 끊긴 폰을 뺀다.
 *   - 위젯이 저절로 보내는 소식이라 「그 폰이 앱에 왔다」(device_activity.touch)로 적지 않는다 — 방문·휴면 통계가 틀어진다.
 *
 * [무엇을 하나]
 *   - record()  : 받은 목록을 그 폰의 줄에 맞춘다
 *   - get()     : 통계 화면용 사본
 *   - init() / flushSync() / stop() : 메모리에 쌓고 5초마다 바뀌었을 때만 쓴다(app_events.js 와 같은 방식)
 *
 * [연계]
 *  - 사용하는 파일 : config/server_config.js(FILES.WIDGET_INSTALLS) · services/atomic_write.js · services/device_activity.js(readOrSetAside)
 *  - 나를 쓰는 곳  : routes/usage.js(POST /api/widget-state · GET /api/admin/stats/insight) · server.js(종료 때 flushSync)
 *  - 보내는 쪽     : android …/widgetstats/WidgetStatsJob.java
 *  - 백업          : cloud_backup.js(widget_installs.json)
 *  - 시험          : scripts/test_widget_installs.js
 *  - 설계          : services/stats_upgrade.design.md 9장
 * ============================================================================
 */

'use strict';

const { FILES } = require('../config/server_config');
const { writeFileAtomic } = require('./atomic_write');
const deviceActivity = require('./device_activity');

// 위젯 본체(안드로이드 클래스 이름) → 통계의 종류. 위젯을 새로 만들면 여기와 화면(admin_stats_insight.js WIDGET_KINDS)에 한 줄씩 보탠다.
// 모르는 이름은 버리지 않고 'etc' 로 센다 — 이름표를 빠뜨린 것이 화면에 「이름표 없는 위젯」으로 보이게.
const KIND_OF = {
    WarnWidgetProvider: 'warn',
    TideWidgetProvider: 'graph5', TideWidgetMid: 'graph3', TideWidgetSmall: 'graph2',
    TideWidgetText: 'text5', TideWidgetTextMid: 'text3', TideWidgetTextSmall: 'text2'
};
const FONTS = ['small', 'medium', 'large'];
// 지운 위젯 줄과 소식이 끊긴 폰을 두는 날 수 — 없으면: 파일이 끝없이 커진다. 화면이 보는 가장 긴 것이 「최근 90일」과 「일주일 뒤에도 남음」(97일 전까지)이다.
const KEEP_DAYS = 120;
// 한 폰의 위젯 줄 한도(지운 것 포함) — 없으면: 로그인 없는 창구로 지어낸 목록을 번갈아 보내 한 폰의 줄을 끝없이 늘릴 수 있다.
const MAX_ROWS = 100;
const FLUSH_INTERVAL_MS = 5000;

let data = { start: null, at: 0, dev: {} };   // start = 기록을 시작한 날 · at = 마지막 소식의 시각(ms) · dev[기기번호] = { last, font, ws:[{ i, k, a, z?, h, full }] }
let prunedOn = '';
let dirty = false, flushTimer = null, initialized = false;

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const dayBefore = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') - n * 86400000).toISOString().slice(0, 10);

/** 서버가 뜰 때 한 번 — 파일을 메모리에 올리고 5초 쓰기 타이머를 건다(여러 번 불러도 한 번만).
 * @returns {void}
 * [연계] ← routes/usage.js (불러올 때) */
function init() {
    if (initialized) return;
    initialized = true;
    const d = deviceActivity.readOrSetAside(FILES.WIDGET_INSTALLS, {});
    data = { start: d.start || null, at: d.at || 0, dev: (d.dev && typeof d.dev === 'object') ? d.dev : {} };
    flushTimer = setInterval(flushSync, FLUSH_INTERVAL_MS);
    if (flushTimer.unref) flushTimer.unref();   // 시험·스크립트가 이 타이머 때문에 안 끝나는 일이 없게
}

/** 오래된 것을 지운다(하루 한 번) — KEEP_DAYS 보다 앞서 지운 위젯 줄 · 그보다 오래 소식이 없는 폰.
 * @param {string} today - 'YYYY-MM-DD'  @returns {void}
 * [연계] ← record */
function _prune(today) {
    if (prunedOn === today) return;
    prunedOn = today;
    const cut = dayBefore(today, KEEP_DAYS);
    Object.keys(data.dev).forEach((id) => {
        const row = data.dev[id];
        if (row.last < cut) { delete data.dev[id]; return; }
        row.ws = row.ws.filter((w) => !w.z || w.z >= cut);
    });
}

/** 폰이 보낸 위젯 하나를 저장하는 꼴로. 예: _clean({ i:7, c:'WarnWidgetProvider', w:360, h:452 }, { w:360, h:800 }) → { i:7, k:'warn', h:56, full:true }
 * @param {object} w - { i:위젯 번호, c:본체 이름, w·h:크기(dp) }  @param {{w:number,h:number}} screen - 화면 크기(dp)
 * @returns {object|null} 번호·이름이 틀리면 null. 크기를 모르면(0) h·full 이 없다
 * [연계] ← record
 * [왜 화면 높이의 몇 %로] 폰은 칸 수를 알려 주지 않고, 같은 5칸도 폰에 따라 452dp·649dp 로 다르다(PR 1855 실측). 화면 높이로 나누면 둘 다 0.6 근처다. */
function _clean(w, screen) {
    if (!w || !Number.isInteger(w.i) || w.i < 1 || typeof w.c !== 'string') return null;
    const out = { i: w.i, k: own(KIND_OF, w.c) ? KIND_OF[w.c] : 'etc' };
    if (w.w > 0 && w.h > 0 && screen.w > 0 && screen.h > 0) {
        out.h = Math.min(100, Math.round(w.h / screen.h * 100));
        out.full = w.w / screen.w >= 0.85;   // 홈 화면 좌우 여백을 빼면 가로 전체도 화면 폭보다 좁다
    }
    return out;
}

/**
 * 폰이 보낸 「지금 놓인 위젯 목록」을 그 폰의 줄에 맞춘다 — 새 것은 놓음, 없어진 것은 지움, 있던 것은 크기만 고친다.
 * 예: record({ deviceId, body:{ font:'medium', sw:360, sh:800, ws:[{ i:7, c:'WarnWidgetProvider', w:350, h:452 }] }, kstDate, now }) → 'ok'
 *     빈 목록 ws:[] → 있던 위젯이 모두 「지움」 · ws 가 배열이 아니면 'bad' · 위젯을 놓은 적 없는 폰의 빈 목록 → 'none'(적지 않는다)
 * @param {object} p
 * @param {string} p.deviceId - 이미 아는 기기 번호(routes 가 device_activity.peek 로 확인해 넘긴다)
 * @param {object} p.body  @param {Date} p.kstDate  @param {number} p.now - 받은 시각(ms)
 * @returns {'ok'|'none'|'bad'}
 * [연계] ← routes/usage.js(POST /api/widget-state) → 화면 「위젯」 탭(stats_insight.js widgets)
 */
function record({ deviceId, body, kstDate, now }) {
    if (!deviceActivity.isDeviceId(deviceId) || !body || !Array.isArray(body.ws)) return 'bad';
    const today = kstDate.toISOString().slice(0, 10);
    const screen = { w: Number(body.sw), h: Number(body.sh) };
    const list = new Map();   // 같은 위젯이 두 번 와도 한 번만
    body.ws.slice(0, MAX_ROWS).forEach((w) => { const c = _clean(w, screen); if (c) list.set(c.i + c.k, c); });
    if (body.ws.length && !list.size) return 'bad';   // 하나도 못 읽은 목록을 「다 지웠다」로 적지 않는다
    _prune(today);
    let row = own(data.dev, deviceId) ? data.dev[deviceId] : null;
    if (!row && !list.size) return 'none';
    row = data.dev[deviceId] = row || { ws: [] };
    row.last = today;
    if (FONTS.indexOf(body.font) !== -1) row.font = body.font;
    row.ws.forEach((w) => {
        if (w.z) return;
        const c = list.get(w.i + w.k);
        if (!c) { w.z = today; return; }
        Object.assign(w, c);
        list.delete(w.i + w.k);
    });
    list.forEach((c) => row.ws.push(Object.assign({ a: today }, c)));
    // 한도를 넘으면 지운 것부터 버린다(오래된 순)
    for (let over = row.ws.length - MAX_ROWS; over > 0; over--) { const at = row.ws.findIndex((w) => w.z); row.ws.splice(at === -1 ? 0 : at, 1); }
    if (!data.start) data.start = today;
    data.at = now;
    dirty = true;
    return 'ok';
}

/** 기록 사본. 예: get() → { start:'2027-01-11', at:1799…, dev:{ 'dev_…':{ last:'2027-01-12', font:'medium', ws:[{ a:'2027-01-11', i:7, k:'warn', h:56, full:true }] } } }
 * @returns {{start:string|null, at:number, dev:object}}
 * [연계] ← routes/usage.js insight · 시험 */
function get() { return JSON.parse(JSON.stringify(data)); }

/** 바뀌었으면 쓴다(임시 파일에 쓴 뒤 이름 바꾸기). 실패하면 다음 주기에 다시 쓴다.
 * @returns {void}
 * [연계] ← init 의 5초 타이머 · server.js 종료 처리 · 시험 */
function flushSync() {
    if (!dirty) return;
    try { writeFileAtomic(FILES.WIDGET_INSTALLS, JSON.stringify(data), 'utf8'); dirty = false; }
    catch (e) { console.error('[widget_installs] 기록 실패 — 다음 주기에 다시 쓴다:', e && e.message); }
}

/** 타이머를 멈춘다(시험용). @returns {void} [연계] ← 시험 */
function stop() {
    if (flushTimer) { clearInterval(flushTimer); flushTimer = null; }
}

module.exports = { init, record, get, flushSync, stop, KIND_OF, KEEP_DAYS, MAX_ROWS };
