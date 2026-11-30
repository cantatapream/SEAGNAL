/**
 * MMIS 크롤러의 「그림자」 모드를 실제로 돌려 본다 — 통보문 기준일 때 MMIS 쪽이 사용자 푸시·위치기반 신호를 내지 않고,
 *   앱이 읽는 특보현황 파일(weather_alerts.json)을 건드리지 않으며, MMIS 기준으로 되돌렸을 때 밀린 푸시가 쏟아지지 않는가.
 * 실행: node local_server/scripts/test_crawler_shadow.js
 * 배경: 2026-11-30 통보문 기준 전환(services/bulletin_live.design.md §2). 독립 검토 지적 —
 *   「그림자 분기 검사가 소스 글자 대조뿐이라 실제로 푸시를 막는지는 증명되지 않는다」 → run() 을 가짜 MMIS 자료로 돌린다.
 * 저장소 data 폴더를 건드리지 않게 path.join 을 바꿔 data 아래 경로를 임시 폴더로 돌리고, MMIS 접속·푸시·스위치는 가짜를 끼운다.
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module');
const ROOT = path.join(__dirname, '..'), DATA = path.join(ROOT, 'data'), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow_'));
const realJoin = path.join;
path.join = (...a) => { const r = realJoin(...a); return r === DATA || r.startsWith(DATA + path.sep) ? TMP + r.slice(DATA.length) : r; };
process.env.ZONE_SPLIT_STATE_FILE = realJoin(TMP, 'zone_split_state.json');

const env = { mode: 'mmis', rows: [], sent: [], dispatched: 0, childTicks: 0 };
const stub = (rel, exp) => { const f = Module._resolveFilename(realJoin(ROOT, rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports: exp, children: [], paths: [] }; };
stub('services/marine_client.js', {
    fetchAllRealtimeEndpoints: async () => ({ warnList: env.rows, warnSascList: [], warnReady: [], warnSascReady: [] }),
    fetchWarnLatest: async () => [], fetchWarnSascLatest: async () => [], fetchWarnEfList: async () => [], fetchNtfctnList: async () => [],
});
stub('push_sender.js', { processChanges: async (changes) => { env.sent.push(changes); return true; }, retryPendingPushes: async () => true, isPushBlocked: () => false, sendGroups: async () => true });
stub('services/location_alert_dispatch.js', { dispatchOnLatest: async () => { env.dispatched++; return { sent: 0 }; } });
stub('services/child_bulletin.js', { registerChildChanges() {}, tick: async () => { env.childTicks++; } });
stub('services/warning_source.js', { isBulletin: () => env.mode === 'bulletin', get: () => ({ source: env.mode }) });
stub('services/collect_fail_alert.js', { report() {}, reasonOf: () => '' });
stub('services/bulletin_cancel_scanner.js', { scan: async () => ({ scannedCount: 0, releases: [] }) });
stub('services/gale_warning_store.js', { save() {} });

const C = require('../marine_warning_crawler');
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 400) : '')); } };
const row = (cd) => ({ warn_zone_cd: cd, warn_tp: 'V', warn_tp_nm: '풍랑', warn_lvl: '2', warn_lvl_nm: '주의보', tm_fc: '202611230900', tm_ef: '202611230900', clr_ntc_tm: '24일 오전(09시~12시)' });
const A = 'S1132110', B = 'S1132120', D = 'S1131100', E = 'S1131200';   // 동해남부남쪽안쪽먼바다 · 동해남부남쪽바깥먼바다 · 울산앞바다 · 경북남부앞바다
const APP = realJoin(TMP, 'weather_alerts.json'), SHADOW = realJoin(TMP, 'weather_alerts_mmis.json');
const leafNames = (file) => { const out = []; (function w(o) { if (!o || typeof o !== 'object') return; for (const [k, v] of Object.entries(o)) { if (v && typeof v === 'object' && 'current' in v && 'children' in v) { if (v.current) out.push(k); } else w(v); } })(JSON.parse(fs.readFileSync(file, 'utf8')).current); return out.sort(); };
const zonesSent = (changes) => (changes || []).filter((c) => c.type === 'CURRENT_CHANGE').map((c) => c.zone).sort();

(async () => {
    console.log('A. MMIS 기준(종전) — 푸시·신호·앱 파일');
    env.rows = [row(A)];
    await C.run({});
    ok('처음 켠 주기: 푸시 없이 앱 파일만 쓴다(종전 그대로)', env.sent.length === 0 && fs.existsSync(APP) && !fs.existsSync(SHADOW) && leafNames(APP).join() === '동해남부남쪽안쪽먼바다', [env.sent.length, fs.existsSync(APP)]);
    env.rows = [row(A), row(B)];
    await C.run({});
    ok('새 발효가 생기면 사용자 푸시 1번(그 해역) · 위치기반 신호 · 자식 통보문 보강이 돈다', env.sent.length === 1 && zonesSent(env.sent[0]).join() === '동해남부남쪽바깥먼바다' && env.dispatched === 1 && env.childTicks === 1, [env.sent.map(zonesSent), env.dispatched, env.childTicks]);
    ok('앱 파일에 두 해역', leafNames(APP).join() === '동해남부남쪽바깥먼바다,동해남부남쪽안쪽먼바다');

    console.log('B. 통보문 기준 — MMIS 는 그림자');
    env.mode = 'bulletin';
    const appBefore = fs.readFileSync(APP, 'utf8'), n0 = env.sent.length, d0 = env.dispatched, c0 = env.childTicks;
    env.rows = [row(A), row(B), row(D)];
    await C.run({});
    ok('새 발효가 생겨도 사용자 푸시 0 · 위치기반 신호 0 · 자식 통보문 보강 0', env.sent.length === n0 && env.dispatched === d0 && env.childTicks === c0, [env.sent.length - n0, env.dispatched - d0, env.childTicks - c0]);
    ok('앱 파일은 그대로이고, 그림자 파일에 MMIS 기준 현황(세 해역)을 쓴다', fs.readFileSync(APP, 'utf8') === appBefore && leafNames(SHADOW).join() === '동해남부남쪽바깥먼바다,동해남부남쪽안쪽먼바다,울산앞바다', fs.existsSync(SHADOW) && leafNames(SHADOW));
    // 전환 직전에 MMIS 가 보류해 둔 발표(자식 확정 관찰창)가 그림자 동안 얼어 있다가 되돌린 뒤 낡은 채로 나가면 안 된다(전체 재검토 2026-11-30)
    C._applyChildConfirmGate([{ type: 'UPCOMING_CHANGE', zone: '제주도북부앞바다', curr: { wrnTp: '풍랑', wrnLvl: '주의보', tmEf: '옛 발표' }, childState: { all: [], active: [], meta: {} } }],
        new C.StateSnapshot({ parents: new Map(), upcomings: new Map([['제주도북부앞바다', { wrnTpNm: '풍랑', wrnLvlNm: '예비', tmFc: 'x', tmEf: 'a' }]]), children: new Map() }), Date.now() - 20 * 60e3);
    const parked = C._childConfirmPending.size;
    await C.run({});
    ok('그림자 주기도 보류실(자식 확정 관찰창)을 돌려서 비운다 — 전환 전에 보류된 발표가 얼어 있지 않다(보내지는 않는다)', parked === 1 && C._childConfirmPending.size === 0 && env.sent.length === n0, [parked, C._childConfirmPending.size, env.sent.length - n0]);
    await C.run({ forceBaselinePush: true, adminToken: 'tok' });
    ok('관리자 수동 실행(시험 푸시)도 통보문 기준일 때는 그림자 — 보내지 않고 앱 파일을 건드리지 않는다', env.sent.length === n0 && fs.readFileSync(APP, 'utf8') === appBefore);
    console.log('C. MMIS 기준으로 되돌림 — 밀린 푸시가 쏟아지지 않는다');
    env.mode = 'mmis';
    await C.run({});
    ok('되돌린 첫 주기: 그림자 동안 생긴 발효(울산앞바다)를 뒤늦게 보내지 않는다 · 앱 파일은 다시 MMIS 기준(세 해역)', env.sent.slice(n0).every((ch) => zonesSent(ch).length === 0) && leafNames(APP).join() === '동해남부남쪽바깥먼바다,동해남부남쪽안쪽먼바다,울산앞바다', [env.sent.slice(n0).map(zonesSent), leafNames(APP)]);
    env.rows = [row(A), row(B), row(D), row(E)];
    await C.run({});
    ok('그 뒤 새 바뀜(경북남부앞바다 발효)은 종전대로 푸시', zonesSent(env.sent[env.sent.length - 1]).join() === '경북남부앞바다', env.sent.slice(n0).map(zonesSent));
    //   (해제는 이 검사에서 다루지 않는다 — MMIS 쪽은 해제를 1분 30초 지켜본 뒤 알리는데(부모 해제 디바운스) 이 검사는 시계를 흘리지 않는다.)

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* 임시 폴더 — 못 지워도 검사 결과와 무관 */ }
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
