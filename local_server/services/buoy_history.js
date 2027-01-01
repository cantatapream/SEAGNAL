/**
 * ============================================================================
 * 파일명: services/buoy_history.js
 * 역할: 부이 · 등표의 관측값(유의파고 · 풍속)을 지난 72시간만큼 쌓아 두는 창고
 * ============================================================================
 *
 * [왜 필요한가]
 * 지금까지 서버는 부이 관측을 "가장 최근 한 번"만 들고 있었다(buoys.json · marine_*.json 은 받을 때마다 덮어쓴다).
 * PC 화면 「특보」의 해역 상세 → 기상부이 관측 → 「지난 3일 관측」 그래프는 지난 값이 있어야 선을 그릴 수 있다.
 * 그래서 부이를 모으는 작업이 끝날 때마다 그 값을 여기에 덧붙이고, 72시간이 지난 것은 버린다.
 *
 * [쌓는 것]
 *   부이 번호마다 [관측 시각(tm, 한국 시각 12자리 「YYYYMMDDHHmm」), 유의파고(m), 풍속(m/s)] — 없는 값은 null.
 *   같은 시각이 다시 오면 덮어쓰지 않고 빈 칸만 채운다(한 부이의 파고와 풍속이 다른 수집에서 올 수 있다).
 *
 * [어디서 부르나]
 *   scheduler.js  collectBuoys()          → recordSeaObsText(text)      (sea_obs.php 글)
 *   scheduler.js  collectMarineBuoys()    → recordMarine(json.data, 'B') (해양기상부이 — 풍속은 위쪽 센서 ws_1)
 *   scheduler.js  collectMarineWhBuoys()  → recordMarine(json.data, 'C') (파고부이 — 풍속 없음)
 *   scheduler.js  collectMarineLhBuoys()  → recordMarine(json.data, 'L') (등표 — 파고 없음)
 *   routes/weather.js  GET /api/buoy-history?stn=22518,22483 → query([...])
 *   services/warn_widget_signal.js  state() → latest(3시간)
 *
 * [같은 부이가 두 수집에 모두 나올 때]
 *   화면(client js/forecast/alerts/data.js)은 sea_obs 값을 바탕으로 깔고 marine 값을 그 위에 덮는다.
 *   여기도 같은 순서를 따른다 — 최근 3시간 안에 marine 에서 값이 온 부이는 sea_obs 값을 쌓지 않는다
 *   (두 수집의 센서 · 관측 시각이 조금 달라 선이 톱니처럼 흔들리는 것을 막는다).
 *
 * [저장]
 *   data/buoy_history.json (fly.toml 의 볼륨 — 서버를 다시 켜도 남는다). 덧붙인 뒤 5초 모아서 한 번 쓴다.
 *   크기: 부이 약 110개 × 72시간 × 시간당 많아야 6번 ≈ 4만 7천 줄, 1.5MB 안쪽.
 *
 * [연계] scheduler.js · routes/weather.js · scripts/test_buoy_history.js
 * ============================================================================
 */
'use strict';
const fs = require('fs');
const path = require('path');

let DATA_DIR;
try { ({ DATA_DIR } = require('../config/server_config')); } catch (_) { DATA_DIR = null; }
if (!DATA_DIR) DATA_DIR = path.resolve(__dirname, '..', 'data');

const FILE_NAME = 'buoy_history.json';
const KEEP_MS = 72 * 3600e3;            // 쌓아 두는 기간
const FUTURE_MS = 2 * 3600e3;           // 시계가 어긋난 관측(지금보다 2시간 넘게 앞선 시각)은 버린다
const MARINE_WINS_MS = 3 * 3600e3;      // marine 값이 이 안에 온 부이는 sea_obs 값을 쌓지 않는다
const MAX_PER_STN = 800;                // 한 부이에 쌓는 최대 줄 수(안전장치 — 72시간 × 10분 간격 = 432)
const KST = 9 * 3600e3;

let _file = path.join(DATA_DIR, FILE_NAME);
let _store = null;                      // { [stn]: [[tm, wh, ws], ...] } — tm 오름차순
let _marineAt = {};                     // { [stn]: 마지막으로 marine 값이 온 시각(ms) }
let _timer = null;
let _now = () => Date.now();

/** 「202612090110」 → ms(UTC). 읽지 못하면 NaN. tm 은 한국 시각이다 */
function tmToMs(tm) {
    const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(String(tm || ''));
    if (!m) return NaN;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - KST;
}
/** marine 의 「2026.12.09 01:10」 · 「2026-12-09 01:10:00」 → 「202612090110」 */
function marineTm(s) {
    const m = String(s || '').match(/(\d{4})[.\-\/]?(\d{2})[.\-\/]?(\d{2})[ T]+(\d{2}):?(\d{2})/);
    return m ? m[1] + m[2] + m[3] + m[4] + m[5] : '';
}
/** 숫자 또는 null — 결측(-99 · -9999 · 빈 칸 · 글자)은 null */
function num(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = parseFloat(v);
    if (!isFinite(n) || n <= -99) return null;
    return Math.round(n * 10) / 10;
}
function validStn(id) { return /^[0-9A-Za-z]{3,8}$/.test(id); }

function _load() {
    if (_store) return _store;
    _store = {};
    try {
        const j = JSON.parse(fs.readFileSync(_file, 'utf8'));
        const items = j && j.items && typeof j.items === 'object' ? j.items : {};
        for (const id of Object.keys(items)) {
            if (!validStn(id) || !Array.isArray(items[id])) continue;
            const rows = items[id].filter(r => Array.isArray(r) && isFinite(tmToMs(r[0])))
                .map(r => [String(r[0]), num(r[1]), num(r[2])])
                .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
            if (rows.length) _store[id] = rows;
        }
    } catch (_) { /* 파일이 없거나 깨졌으면 빈 창고로 시작한다 */ }
    _trimAll();
    return _store;
}

function _trimAll() {
    const cut = _now() - KEEP_MS;
    for (const id of Object.keys(_store)) {
        let rows = _store[id];
        let i = 0;
        while (i < rows.length && tmToMs(rows[i][0]) < cut) i++;
        if (i) rows = rows.slice(i);
        if (rows.length > MAX_PER_STN) rows = rows.slice(rows.length - MAX_PER_STN);
        if (rows.length) _store[id] = rows; else delete _store[id];
    }
}

function _scheduleSave() {
    if (_timer) return;
    _timer = setTimeout(() => { _timer = null; flush(); }, 5000);
    if (_timer.unref) _timer.unref();   // 이 타이머 때문에 프로세스가 안 끝나는 일이 없게
}

/** 지금 창고를 파일에 쓴다(임시 파일에 쓰고 이름을 바꾼다 — 쓰다 끊겨도 앞의 파일은 남는다). 실패해도 수집은 멈추지 않는다 */
function flush() {
    if (_timer) { clearTimeout(_timer); _timer = null; }
    if (!_store) return false;
    try {
        _trimAll();
        const tmp = _file + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify({ updatedAt: new Date(_now()).toISOString(), hours: 72, items: _store }));
        fs.renameSync(tmp, _file);
        return true;
    } catch (_) { return false; }
}

/**
 * 관측값 하나를 덧붙인다.
 * @returns {boolean} 새로 쌓였거나 빈 칸이 채워졌으면 true
 */
function record(stn, tm, wh, ws) {
    const id = String(stn == null ? '' : stn).replace(/,/g, '').trim();
    const t = tmToMs(tm);
    wh = num(wh); ws = num(ws);
    if (!validStn(id) || !isFinite(t) || (wh === null && ws === null)) return false;
    const now = _now();
    if (t < now - KEEP_MS || t > now + FUTURE_MS) return false;
    const store = _load();
    const rows = store[id] || (store[id] = []);
    tm = String(tm);
    // 대부분 맨 뒤에 붙는다 — 뒤에서부터 자리를 찾는다
    let i = rows.length - 1;
    while (i >= 0 && rows[i][0] > tm) i--;
    if (i >= 0 && rows[i][0] === tm) {
        let changed = false;
        if (rows[i][1] === null && wh !== null) { rows[i][1] = wh; changed = true; }
        if (rows[i][2] === null && ws !== null) { rows[i][2] = ws; changed = true; }
        if (changed) _scheduleSave();
        return changed;
    }
    rows.splice(i + 1, 0, [tm, wh, ws]);
    if (rows.length > MAX_PER_STN) rows.splice(0, rows.length - MAX_PER_STN);
    _scheduleSave();
    return true;
}

/**
 * sea_obs.php 의 글(EUC-KR 을 푼 것)을 읽어 쌓는다.
 * 줄 꼴: TP(0) TM(1) STN_ID(2) STN_KO(3) LON(4) LAT(5) WH(6) WD(7) WS(8) … — 화면의 parseBuoyData 와 같은 칸
 * @returns {number} 쌓인 줄 수
 */
function recordSeaObsText(text) {
    if (typeof text !== 'string' || !text) return 0;
    const now = _now();
    let n = 0;
    for (const line of text.split('\n')) {
        if (!line || line.charAt(0) === '#') continue;
        const p = line.split(/\s+/).map(s => s.trim()).filter(Boolean);
        if (p.length < 9) continue;
        const id = p[2].replace(/,/g, '').trim();
        if (_marineAt[id] && now - _marineAt[id] < MARINE_WINS_MS) continue;
        if (record(id, p[1].replace(/,/g, ''), p[6], p[8])) n++;
    }
    return n;
}

/**
 * marine.kma.go.kr 목록(json.data)을 읽어 쌓는다.
 * @param {Array} list
 * @param {'B'|'C'|'L'} kind  B = 해양기상부이(sig_wh · ws_1) / C = 파고부이(sig_wh) / L = 등표(ws)
 * @returns {number} 쌓인 줄 수
 */
function recordMarine(list, kind) {
    if (!Array.isArray(list)) return 0;
    const now = _now();
    let n = 0;
    for (const it of list) {
        if (!it || typeof it !== 'object') continue;
        const id = String(it.stn_id == null ? '' : it.stn_id).trim();
        const tm = marineTm(it.obs_tm);
        const wh = kind === 'L' ? null : num(it.sig_wh);
        const ws = kind === 'B' ? num(it.ws_1) : kind === 'L' ? num(it.ws) : null;
        if (!validStn(id) || !tm || (wh === null && ws === null)) continue;
        _marineAt[id] = now;
        if (record(id, tm, wh, ws)) n++;
    }
    return n;
}

/**
 * 부이 번호들의 지난 72시간 관측.
 * @param {string[]} ids
 * @returns {{[stn:string]: Array<{tm:string, wh:number|null, ws:number|null}>}} — 쌓인 것이 없는 부이는 빈 배열
 */
function query(ids) {
    const store = _load();
    const cut = _now() - KEEP_MS;
    const out = {};
    for (const raw of (Array.isArray(ids) ? ids : [])) {
        const id = String(raw || '').trim();
        if (!validStn(id) || Object.prototype.hasOwnProperty.call(out, id)) continue;
        out[id] = (store[id] || []).filter(r => tmToMs(r[0]) >= cut).map(r => ({ tm: r[0], wh: r[1], ws: r[2] }));
    }
    return out;
}

/**
 * 부이마다 가장 최근 관측 하나. 홈 화면 특보 위젯의 부이 단추(이름 아래 파고)가 쓴다.
 * 예: latest(3 * 3600e3) → { '22101': [1.7, 8.2], '955': [null, 7.4] }  — [유의파고 m, 풍속 m/s]
 * @param {number} withinMs 이보다 오래된 관측은 뺀다 @returns {{[stn:string]: [number|null, number|null]}}
 * [연계] ← services/warn_widget_signal.js state
 */
function latest(withinMs) {
    const store = _load(), cut = _now() - withinMs, out = {};
    for (const id of Object.keys(store)) {
        const r = store[id][store[id].length - 1];
        if (r && tmToMs(r[0]) >= cut) out[id] = [r[1], r[2]];
    }
    return out;
}

/** 쌓인 양(점검용) */
function stats() {
    const store = _load();
    let rows = 0;
    for (const id of Object.keys(store)) rows += store[id].length;
    return { stations: Object.keys(store).length, rows };
}

/** 시험용 — 파일 자리 · 시계를 바꾸고 창고를 비운다 */
function _reset(opts) {
    if (_timer) { clearTimeout(_timer); _timer = null; }
    _store = null; _marineAt = {};
    _file = (opts && opts.file) || path.join(DATA_DIR, FILE_NAME);
    _now = (opts && opts.now) || (() => Date.now());
}

module.exports = { record, recordSeaObsText, recordMarine, query, latest, flush, stats, tmToMs, marineTm, _reset };
