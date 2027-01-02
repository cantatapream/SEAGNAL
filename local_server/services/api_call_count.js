/**
 * ============================================================================
 * 파일명: local_server/services/api_call_count.js
 * 역할  : 서버가 바깥 API 를 하루에 몇 번 불렀고 몇 번 실패했는지 센다(관리자 센터 「API 설정」 → 「호출 횟수」).
 *         수집 코드마다 세는 줄을 넣지 않고, Node 가 모든 바깥 요청마다 알려 주는 신호 한 곳을 듣는다.
 * ----------------------------------------------------------------------------
 * [사용자 원문 2026-12-25] 「각 api가 몇번 호출되었느닞도 확인할 수 있으면 좋겠어.」 → 시안 2 를 보고 「이대로 만들기」
 *
 * [무엇을 세나] 재시도까지 포함해 서버가 밖으로 보낸 요청 수. 실패 = 응답이 없거나 끊김 · 상태 번호 400 이상.
 *   ⚠응답 번호는 200 인데 내용이 오류인 것(공공데이터포털이 가끔 그렇다)은 성공으로 세어진다 — 화면에 그 뜻을 적어 둔다.
 *   우리가 스스로 그만 받은 응답도 끊김이라 실패로 센다.
 *   조석 1년치 수집은 따로 도는 도구가 부른다 — 도구가 끝나며 알려 준 횟수만 더할 수 있고 실패 수와 도중에 멈춘 몫은 모른다(tool:true → 화면에 그렇게 적는다).
 *   브이월드는 휴대폰이 직접 불러 서버가 셀 수 없다(counted:false).
 * [저장] data/api_call_count.json — 날짜별 {n, f}, 최근 KEEP_DAYS 일. 키 값·주소·질문 글은 적지 않는다.
 *   바뀌었으면 1분마다, 서버가 꺼질 때 한 번 더 쓴다(server.js graceful shutdown).
 * [연계]
 *  - 사용하는 파일 : config/api_key_expiry.json(이름·쓰는 곳) · services/tide_collector.js(물때 키 → 계정 이름) · services/atomic_write.js
 *  - 서버 API      : GET /api/admin/api-calls (routes/api_key_expiry.js)
 *  - 나를 쓰는 곳  : server.js(start · flushSync) · services/tide_year_job.js(add — 따로 도는 수집 도구가 부른 수)
 *  - 검사          : scripts/test_api_call_count.js
 * [로드 순서] server.js 가 다른 서비스보다 먼저 start() 를 부른다(켜질 때 바로 나가는 요청도 세려고).
 * ============================================================================
 */
'use strict';
const fs = require('fs'), path = require('path'), dc = require('diagnostics_channel');
const { DATA_DIR } = require('../config/server_config');
const { writeFileAtomic } = require('./atomic_write');
const { items: ITEMS } = require('../config/api_key_expiry.json');

const FILE = process.env.API_CALL_COUNT_FILE || path.join(DATA_DIR, 'api_call_count.json');
const KEEP_DAYS = 8, SHOW_DAYS = 7;

// 주소(호스트+경로) → 세는 단위. 한도가 걸리는 단위로 나눈다. 위에서부터 처음 맞는 것.
//   keys = 만료일 목록(config)의 id · max = 하루 한도(확인된 것만. part 가 있으면 part 하나의 한도)
//   tool = 조석 1년치 수집 도구도 부르는 것('only' = 그 도구만 불러 실패를 셀 수 없음)
//   한도 근거: tidebed·beach = 각 수집기 코드의 10,000 · mtis = 사용자가 발급 홈페이지에서 확인한 500(2026-12-25)
const UNITS = [
    { id: 'tidebed', name: '물때(TideBED)', keys: ['tidebed-1', 'tidebed-2', 'tidebed-3'], max: 10000, part: tideOwner, tool: true, re: /^apis\.data\.go\.kr\/1192136\/tidebed\// },
    { id: 'tide-hilo', name: '조석예보', keys: ['tide-hilo-1', 'tide-hilo-2', 'tide-hilo-3'], tool: 'only', re: /^apis\.data\.go\.kr\/1192136\/tideFcstHghLw\// },
    { id: 'current-point', name: '지점별 조류예보', keys: [], tool: 'only', re: /^apis\.data\.go\.kr\/1192136\/crntFcstFldEbb\// },
    { id: 'current-time', name: '조류예보(시계열)', keys: [], tool: 'only', re: /^apis\.data\.go\.kr\/1192136\/crntFcstTime\// },
    { id: 'beach-weather', max: 10000, part: (u) => (/getTwBuoyBeach/.test(u) ? '수온' : '예보'), re: /^apis\.data\.go\.kr\/1360000\/BeachInfoservice\// },
    { id: 'mtis', max: 500, re: /^mtisopenapi\.komsa\.or\.kr\// },
    { id: 'fishing', re: /\/fcstFishingv2\// }, { id: 'surfing', re: /\/fcstSurfingv2\// }, { id: 'sea-split', re: /\/fcstSeaSplitv2\// },
    { id: 'scuba', re: /\/fcstSkinScubav2\// }, { id: 'mudflat', re: /\/fcstMudflatv2\// }, { id: 'swimming', re: /\/fcstBeachv2\// },
    { id: 'rip-current', re: /\/ripCurrent\// }, { id: 'seafog-cctv', re: /\/seafogCctv\// }, { id: 'nav-warning', re: /\/NavigationalWarning\// },
    { id: 'traffic-density', re: /\/sea-tfc-congst-fcst\// }, { id: 'tour-concentration', re: /\/TatsCnctrRateService\// }, { id: 'tour-info', re: /\/KorService2\// },
    { id: 'kma-buoy', re: /^apihub\.kma\.go\.kr\/api\/typ01\/url\/(sea_obs|kma_buoy)\.php/ },
    { id: 'kma-sea-short', re: /^apihub\.kma\.go\.kr\/.*\/VilageFcstMsgService\// }, { id: 'kma-sea-mid', re: /^apihub\.kma\.go\.kr\/.*\/MidFcstInfoService\// },
    { id: 'kma-zone-large', re: /^apihub\.kma\.go\.kr\/.*marine_large_zone/ }, { id: 'kma-zone-small', re: /^apihub\.kma\.go\.kr\/.*marine_small_zone/ },
    { id: 'kakao-local', re: /^dapi\.kakao\.com\// }, { id: 'naver-search', re: /^naverapihub\.apigw\.ntruss\.com\// }, { id: 'openweather', re: /^api\.openweathermap\.org\// },
    { id: 'gemini', re: /^generativelanguage\.googleapis\.com\// }, { id: 'claude', re: /^api\.anthropic\.com\/v1\/messages/ }, { id: 'upstage', re: /^api\.upstage\.ai\// },
    { id: 'cloudinary', re: /^api\.cloudinary\.com\// }, { id: 'github-read', re: /^api\.github\.com\/repos\/[^/]+\/[^/]+\/contents\// },
    { id: 'vworld', counted: false },
    // 목록에 없는 자료(ROMS·융합기상 등) — 조용히 빠지지 않게 따로 센다. 0회면 화면에 내보내지 않는다.
    { id: 'data-etc', name: '공공데이터포털 그 밖의 자료', keys: [], re: /^apis\.data\.go\.kr\// }, { id: 'kma-etc', name: '기상청 그 밖의 자료', keys: [], re: /^apihub\.kma\.go\.kr\// },
];

let state = null, dirty = false, timer = null;

/** 한국 날짜. 예: kstDay(Date.parse('2026-12-25T16:00:00Z')) → '2026-12-26' @param {number} t - ms @returns {string} [연계] ← record · summary */
function kstDay(t) { return new Date(t + 9 * 3600000).toISOString().slice(0, 10); }

/** 등록된 물때 키들의 계정 이름. 예: [{key:'abc', label:'JIN'}] @returns {Array<{key:string,label:string}>} [연계] ← tideOwner · add · summary / → services/tide_collector.js */
function tideKeys() {
    return require('./tide_collector').tideBedConfig.keys.map((k, i) => ({ key: k.key, label: k.owner && k.owner !== '-' ? k.owner : (i + 1) + '번 키' }));
}
/** 물때 요청 주소에서 어느 계정 키로 불렀는지. 못 찾으면 null(합계에는 들어간다). @param {string} u - 호스트+경로+물음표 뒤 @returns {string|null} [연계] ← UNITS tidebed */
function tideOwner(u) {
    const q = new URLSearchParams(u.slice(u.indexOf('?') + 1)), got = q.get('serviceKey') || q.get('ServiceKey');
    // 등록된 키가 이미 %인코딩된 글자일 수도 있어 둘 다 견준다.
    const hit = tideKeys().find((k) => k.key === got || encodeURIComponent(got) === k.key);
    return hit ? hit.label : null;
}

/** 파일을 읽는다. 없거나 깨졌으면 지금부터 새로 센다. @returns {object} { since, days:{날짜:{단위:{n,f,parts}}}, last:{단위:시각}, lastOk:{단위:시각} } [연계] ← record · summary */
function load() {
    if (state) return state;
    try { state = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (!state || !state.days || !state.since || !state.last || !state.lastOk) throw new Error('모양이 다름'); }
    catch (e) {
        if (e.code !== 'ENOENT') console.error('[ApiCallCount] 저장된 횟수를 읽지 못해 지금부터 새로 셈:', e.message);
        state = { since: new Date().toISOString(), days: {}, last: {}, lastOk: {} };
        dirty = true;
    }
    return state;
}

/**
 * 한 단위의 오늘 숫자에 더한다.
 * 예: record('mtis', null, { n: 1 }) · record('mtis', null, { f: 1 })
 * @param {string} id @param {string|null} part @param {{n?:number, f?:number}} d @param {number} [t] - ms @returns {void}
 * [연계] ← track · add
 */
function record(id, part, d, t = Date.now()) {
    const s = load(), day = kstDay(t), units = s.days[day] || (s.days[day] = {});
    const u = units[id] || (units[id] = { n: 0, f: 0 });
    const cells = [u];
    if (part) { u.parts = u.parts || {}; cells.push(u.parts[part] || (u.parts[part] = { n: 0, f: 0 })); }
    for (const c of cells) { c.n += d.n || 0; c.f += d.f || 0; }
    if (d.n) s.last[id] = new Date(t).toISOString();
    Object.keys(s.days).sort().slice(0, -KEEP_DAYS).forEach((k) => { delete s.days[k]; });
    dirty = true;
}

/** 주소가 세는 대상이면 1회로 적고, 끝났을 때 부를 함수를 준다(아니면 null). 실패는 부른 날에 적는다. @param {string} u - 호스트+경로 @returns {function(boolean):void|null} [연계] ← start 의 두 신호 */
function track(u) {
    const unit = UNITS.find((x) => x.re && x.re.test(u));
    if (!unit) return null;
    const part = unit.part ? unit.part(u) : null, t = Date.now();
    record(unit.id, part, { n: 1 }, t);
    let done = false;
    return (ok) => {
        if (done) return;
        done = true;
        if (ok) { load().lastOk[unit.id] = new Date().toISOString(); dirty = true; } else record(unit.id, part, { f: 1 }, t);
    };
}

/** 신호를 듣다 난 오류가 실제 요청을 막지 않게 감싼다. @param {function} fn @returns {function} [연계] ← start */
function safe(fn) { return (m) => { try { fn(m); } catch (e) { console.error('[ApiCallCount] 세지 못함:', e.message); } }; }

/**
 * 세기를 시작한다(여러 번 불러도 한 번만). fetch 는 undici 신호, http·https·node-fetch 는 http 신호로 온다 — 서로 겹치지 않는다.
 * 예: start() @returns {void} [연계] ← server.js
 */
function start() {
    if (timer) return;
    load();
    const open = new WeakMap();
    dc.subscribe('undici:request:create', safe(({ request: r }) => { const end = track(String(r.origin).replace(/^https?:\/\//, '') + r.path); if (end) open.set(r, end); }));
    dc.subscribe('undici:request:headers', safe(({ request: r, response }) => { if (open.has(r) && response.statusCode >= 400) open.get(r)(false); }));
    dc.subscribe('undici:request:trailers', safe(({ request: r }) => { if (open.has(r)) open.get(r)(true); }));
    dc.subscribe('undici:request:error', safe(({ request: r }) => { if (open.has(r)) open.get(r)(false); }));
    dc.subscribe('http.client.request.start', safe(({ request: r }) => {
        const end = track(r.host + r.path);
        if (!end) return;
        open.set(r, end);
        r.once('close', () => end(!!(r.res && r.res.complete && r.res.statusCode < 400)));
    }));
    // 오류 번호는 받는 즉시 적는다 — 본문을 안 읽고 버리면 'close' 가 오지 않는다.
    dc.subscribe('http.client.response.finish', safe(({ request: r, response }) => { if (open.has(r) && response.statusCode >= 400) open.get(r)(false); }));
    timer = setInterval(flushSync, 60000);
    timer.unref();
}

/** 바뀐 것이 있으면 파일에 쓴다. 실패하면 콘솔에 남기고 다음 분에 다시 쓴다. @returns {void} [연계] ← 1분 타이머 · server.js graceful shutdown */
function flushSync() {
    if (!dirty) return;
    try { writeFileAtomic(FILE, JSON.stringify(state)); dirty = false; } catch (e) { console.error('[ApiCallCount] 저장 실패:', e.message); }
}

/**
 * 따로 도는 수집 도구(자식 프로세스)가 부른 수를 더한다. 물때는 키를 번갈아 쓰므로 계정마다 똑같이 나눠 적는다.
 * 예: add('tide-hilo', 332) @param {string} id @param {number} n @returns {void} [연계] ← services/tide_year_job.js 수집 도구가 끝났을 때
 */
function add(id, n) {
    const labels = id === 'tidebed' ? tideKeys().map((k) => k.label) : [];
    if (!labels.length) return record(id, null, { n });
    labels.forEach((l, i) => record(id, l, { n: Math.floor(n / labels.length) + (i < n % labels.length ? 1 : 0) }));
}

/**
 * 화면에 줄 요약. days 는 오래된 날부터 오늘까지 7칸 — 그날 기록이 없으면 null(0회가 아니다).
 * 예: summary() → { at, today, since, dates:['2026-12-19',…], units:[{id:'mtis', name, use, keys:['mtis'], counted:true, tool:false, max:500, days:[null,…,{n:96,f:0}], parts:[], last, lastOk}] }
 * @param {number} [t] - ms @returns {object} [연계] ← routes/api_key_expiry.js GET /api/admin/api-calls
 */
function summary(t = Date.now()) {
    const s = load(), dates = Array.from({ length: SHOW_DAYS }, (_, i) => kstDay(t - (SHOW_DAYS - 1 - i) * 86400000)), today = dates[SHOW_DAYS - 1];
    const units = UNITS.map((u) => {
        const it = ITEMS.find((i) => i.id === (u.keys ? u.keys[0] : u.id)) || {}, counted = u.counted !== false;
        const days = dates.map((d) => (!counted || (!s.days[d] && d !== today) ? null : (({ n, f }) => ({ n, f }))((s.days[d] || {})[u.id] || { n: 0, f: 0 })));
        const got = ((s.days[today] || {})[u.id] || {}).parts || {};
        const labels = u.id === 'tidebed' ? tideKeys().map((k) => k.label) : u.id === 'beach-weather' ? ['예보', '수온'] : [];
        return { id: u.id, name: u.name || it.name, use: it.use || '', keys: u.keys || [u.id], counted, tool: u.tool || false, max: u.max || null, days,
            parts: labels.map((label) => ({ label, n: (got[label] || {}).n || 0 })), last: s.last[u.id] || null, lastOk: s.lastOk[u.id] || null };
    }).filter((u) => u.keys.length || u.days.some((d) => d && d.n));
    return { at: new Date(t).toISOString(), today, since: s.since, dates, units };
}

module.exports = { start, add, summary, flushSync, record, UNITS };
