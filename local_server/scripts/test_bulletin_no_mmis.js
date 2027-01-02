/**
 * ============================================================================
 * 파일명: scripts/test_bulletin_no_mmis.js
 * 역할: 통보문 기준 특보(수집·계산·화면 파일·푸시)가 MMIS 수집기 쪽 파일을 부르지 않는지 지킨다.
 *       통보문 실행 묶음이 직접·간접으로 require 하는 파일을 글자로 끝까지 따라가, 그 안에 MMIS 쪽 파일이 하나도 없어야 통과한다.
 *       배경: 2027-01-02 MMIS 걷어내기 1단계 — 통보문 쪽이 marine_warning_crawler.js 에서 빌려 쓰던 해역 이름표·나무 만들기·
 *       특보 파일 쓰기를 공용 파일(config/warn_zone_names.js · services/weather_alerts_tree.js)로, bulletin_compare.js 에서 빌려 쓰던
 *       푸시 종류 판정을 bulletin_push.js 로 옮겼다. 사용자 「통보문 기준 수집방식에는 절대 영향을 미치면 안돼」.
 *       이 검사가 없으면: 누가 통보문 쪽에 require('../marine_warning_crawler') 한 줄을 다시 넣어도 아무도 모르고,
 *       MMIS 파일을 지우는 날 통보문이 함께 멈춘다.
 *       [4단계 2027-01-02] MMIS 수집 파일 8개를 지웠다 — ⑦ 이 「그 파일들이 없고, 서버·검사·감시자 어디에서도 부르지 않는다」를 지킨다
 *       (지운 파일을 부르는 줄이 하나라도 남으면 서버가 뜨다가 죽는다).
 *
 * [연계]
 *   - 보는 파일 : services/bulletin_*.js · services/gale_status.js 와 그것들이 부르는 파일 전부 · ⑦ 은 local_server 의 모든 .js
 *   - 실행      : node local_server/scripts/test_bulletin_no_mmis.js (scripts/refactor/verify_all.sh SUITES 에 등록)
 *   - 이 검사가 안 보는 것 : 글자로 따라갈 수 없는 꼴(require(변수) · require 를 다른 이름에 담기 · import())은 지금 있는 줄만 허용하고 새로 생기면 실패시킨다(③).
 *   - 독립 검토 2027-01-02 : 처음 판은 require ('…')(괄호 앞 빈칸) · '…' + '…' · 허용 파일 안의 새 require(변수) · import() · 자료 파일을 직접 읽는 것을
 *                            놓쳤다(복사본에 넣어 재현) → ①의 정규식을 넓히고 ③을 「파일」이 아니라 「줄」 단위 허용으로, ⑥ 자료 파일 이름 검사를 더했다.
 *
 * [로드 순서] 없음(검사 스크립트). 시계에 기대지 않는다.
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (name, cond, detail) => { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); } };

// 통보문 실행 묶음 — scheduler.runWarningCycle 이 매분 부르는 통보문 모듈 + 푸시 종류 판정 + 지도 강풍특보
//   routes/push.js = 실제 발송 창구(/api/push-custom) — push_sender 가 require 가 아니라 HTTP 로 부르므로 따로 넣는다.
const ENTRY = ['services/bulletin_watch.js', 'services/bulletin_ai_live.js', 'services/bulletin_status.js', 'services/bulletin_escalation.js', 'services/bulletin_escalation_push.js',
    'services/bulletin_docs.js', 'services/bulletin_live.js', 'services/bulletin_admin_decide.js', 'services/bulletin_push.js', 'services/gale_status.js',
    'push_sender.js', 'services/location_alert_dispatch.js', 'routes/push.js',
    // [4단계] 통보문 기록 · 강풍 → 위험예측 · 관찰기 창구(3단계에 새로 생겼거나 MMIS 비교를 떼어 낸 파일).
    //   scheduler.js · routes/weather.js · routes/admin.js 는 넣지 않는다 — 앱 전체(옛 세대 수집기 포함)를 부르는 파일이라 이 묶음의 뜻이 흐려진다. 그 셋은 ⑦ 이 본다.
    'services/bulletin_journal.js', 'services/gale_risk_feed.js', 'routes/bulletin_watch.js'];
// [4단계 2027-01-02 지움] MMIS 수집기와 거기에만 딸린 파일 · MMIS↔통보문 비교 기록 · 「MMIS 기준」 스위치
const GONE = ['marine_warning_crawler.js', 'services/marine_client.js', 'services/child_bulletin.js', 'services/bulletin_cancel_scanner.js', 'services/gale_warning_store.js',
    'services/bulletin_compare.js', 'config/zone_home_office.js', 'services/warning_source.js'];
// 아직 있는 옛 세대 수집기(이번 걷어내기 범위 밖) — 통보문 묶음이 부르면 안 된다
const FORBIDDEN = ['services/dmdw_push_sender.js', 'weather_alerts_crawler.js', 'dmdw_warn_crawler.js'];
// MMIS 수집기만 쓰던 자료 파일 — 통보문 쪽이 이 파일을 직접 읽어도 기대는 것이다(require 로는 안 보인다).
//   gale_warnings.json 은 뺐다(2027-01-02 2단계부터 통보문 쪽 services/gale_risk_feed 가 쓰는 파일이다).
const FORBIDDEN_DATA = ['weather_alerts_mmis.json', 'marine_warning_state.json', 'marine_suspicious_state.json', 'marine_prelim_cancel_verdicts.json', 'marine_child_confirm.json',
    'marine_pushed_pubs.json', 'marine_clr_confirms.json', 'child_bulletin_state.json'];
// 글자로 따라갈 수 없는 줄 — 지금 있는 것만(셋 다 MMIS 와 무관: pdf-parse 옛 판 경로 · 서비스 계정 열쇠 파일 · 강풍 구역 목록 JSON). 「파일|그 줄」 그대로.
const DYNAMIC_OK = [
    "regional_forecast_collector.js|const v1Path = require.resolve('pdf-parse', { paths: [path.join(__dirname, '..')] });",
    'regional_forecast_collector.js|const v1Module = require(v1Path);',
    'services/firebase_admin_lazy.js|const serviceAccount = require(keyPath);',
    "services/gale_status.js|const SELECTED = new Set(require(path.join(__dirname, '..', 'analysis', 'bulletin_survey', 'gale_zones_selected.json')).zones.map((z) => z.id));",
];
// 글자 그대로의 require — 괄호 앞뒤 빈칸·줄바꿈을 받는다. 예: require('./a') · require ( "../b" )
const LITERAL = /\brequire\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g;
/** 주석을 뺀 소스(③⑥ 이 설명 글의 낱말에 걸리지 않게). URL 의 // 는 지키려고 앞 글자가 ':' 이면 두되, 그 밖의 줄 주석·덩어리 주석은 지운다. */
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

/**
 * 파일 하나에서 시작해 require('./…')·require('../…') 를 끝까지 따라간다(함수 안에서 늦게 부르는 것도 글자로 잡는다).
 * 예: closure(['services/bulletin_push.js']) → Map { 'services/bulletin_push.js' => '(시작)', 'analysis/bulletin_survey/lifecycle_check.js' => 'services/bulletin_push.js', … }
 * @param {string[]} entries 뿌리 기준 경로  @returns {Map<string,string>} 파일 → 그것을 부른 파일
 * [연계] ← 아래 문항들
 */
function closure(entries) {
    const seen = new Map();
    const walk = (rel, from) => {
        if (seen.has(rel)) return; seen.set(rel, from);
        const file = path.join(ROOT, rel), src = fs.readFileSync(file, 'utf8');
        for (const m of [...src.matchAll(LITERAL), ...code(src).matchAll(LITERAL)]) {   // 원문(주석 속 require('…') 도 — 넓게 잡는 쪽이 안전하다) + 주석을 뺀 글(require('…' /* 주석 */) 꼴)
            if (!/^\.{1,2}\//.test(m[2])) continue;   // 꾸러미 이름(fs · path · firebase-admin …)
            const p = path.resolve(path.dirname(file), m[2]);
            const hit = [p, p + '.js', path.join(p, 'index.js')].find((x) => fs.existsSync(x) && fs.statSync(x).isFile());
            if (hit && hit.endsWith('.js') && hit.startsWith(ROOT + path.sep)) walk(path.relative(ROOT, hit).split(path.sep).join('/'), rel);
        }
    };
    for (const e of entries) walk(e, '(시작)');
    return seen;
}
/** 어떤 길로 불렸나(보고용). 예: chain(seen, 'a.js') → 'services/bulletin_live.js → … → a.js' */
const chain = (seen, f) => { const out = [f]; for (let p = seen.get(f); p && p !== '(시작)' && out.length < 30; p = seen.get(p)) out.unshift(p); return out.join(' → '); };

console.log('── ① 이 검사가 볼 수 있는가(잡는 힘) ──');
ok('시작 파일·금지 파일이 모두 실제로 있다(이름이 틀려 조용히 통과하지 않게)', ENTRY.concat(FORBIDDEN).every((f) => fs.existsSync(path.join(ROOT, f))), ENTRY.concat(FORBIDDEN).filter((f) => !fs.existsSync(path.join(ROOT, f))));
const probe = closure(['services/bulletin_escalation_push.js']);
ok('따라가기가 맨 위 require 를 찾는다(bulletin_escalation_push → bulletin_watch)', probe.has('services/bulletin_watch.js'));
ok('따라가기가 함수 안에서 늦게 부르는 require 도 찾는다(bulletin_escalation_push → push_sender)', probe.has('push_sender.js'));

console.log('── ② 통보문 실행 묶음은 MMIS 쪽 파일을 부르지 않는다 ──');
const seen = closure(ENTRY);
for (const f of FORBIDDEN) ok(`부르지 않는다: ${f}`, !seen.has(f), seen.has(f) ? chain(seen, f) : undefined);
ok('공용 파일을 부른다: config/warn_zone_names.js(해역 이름표)', seen.has('config/warn_zone_names.js'));
ok('공용 파일을 부른다: services/weather_alerts_tree.js(나무·특보 파일 쓰기)', seen.has('services/weather_alerts_tree.js'));
ok('공용 파일 둘은 MMIS 쪽 파일을 부르지 않는다', [...closure(['config/warn_zone_names.js', 'services/weather_alerts_tree.js']).keys()].every((f) => !FORBIDDEN.includes(f)));

console.log('── ③ 글자로 따라갈 수 없는 줄이 새로 생기지 않았다 ──');
// require 라는 낱말이 나오는 곳마다: 글자 그대로의 require('…') 가 아니면(변수 · 이어 붙인 글자 · require.resolve · 다른 이름에 담기) 그 줄을 모은다. import() 도.
const odd = [];
for (const f of seen.keys()) {
    const src = code(fs.readFileSync(path.join(ROOT, f), 'utf8')), lit = new Set([...src.matchAll(LITERAL)].map((m) => m.index));
    for (const m of src.matchAll(/\brequire\b|\bimport\s*\(/g)) {
        if (lit.has(m.index)) continue;
        if (/^require\s*\.\s*(cache|main)\b/.test(src.slice(m.index, m.index + 40))) continue;   // 읽기만 하는 꼴
        const a = src.lastIndexOf('\n', m.index) + 1, b = src.indexOf('\n', m.index);
        odd.push(f + '|' + src.slice(a, b < 0 ? undefined : b).trim());
    }
}
ok('글자로 따라갈 수 없는 줄은 알려진 것뿐', JSON.stringify([...new Set(odd)].sort()) === JSON.stringify(DYNAMIC_OK.slice().sort()), [...new Set(odd)].sort());

console.log('── ⑥ 통보문 실행 묶음은 MMIS 수집기만 쓰는 자료 파일을 읽지 않는다 ──');
const dataHits = [];
for (const f of seen.keys()) { const src = code(fs.readFileSync(path.join(ROOT, f), 'utf8')); for (const d of FORBIDDEN_DATA) if (src.includes(d)) dataHits.push(f + ' ← ' + d); }
ok('자료 파일 이름 ' + FORBIDDEN_DATA.length + '개가 코드에 없다', dataHits.length === 0, dataHits);

console.log('── ④ 공용 파일 ──');
const T = require('../services/weather_alerts_tree'), N = require('../config/warn_zone_names'), P = require('../services/bulletin_push');
ok('해역 이름표·나무 만들기·파일 쓰기·시각 다듬기·푸시 종류 판정이 공용 파일에 있다', typeof N.PARENT_TO_CHILDREN === 'object' && typeof N.WARN_ZONE_CODE_TO_NAME === 'object'
    && ['buildZoneTree', 'writeTrees', 'normalizeWarnTime'].every((k) => typeof T[k] === 'function') && ['templateOf', 'upTemplate', 'sig1', 'winKey', 'clrKey'].every((k) => typeof P[k] === 'function'));
ok('앱이 읽는 특보 파일 경로는 local_server/data/weather_alerts.json', T.WEATHER_ALERTS_FILE === path.join(ROOT, 'data', 'weather_alerts.json'), T.WEATHER_ALERTS_FILE);

console.log('── ⑤ 공용 함수로 만든 통보문 기준 나무 ──');
const BS = require('../services/bulletin_status');
const NOW = Date.parse('2026-11-20T03:00:00Z');   // 고정 시각(시계에 기대지 않는다)
const zones = { '울산앞바다': { type: '풍랑', level: '주의보', kind: 'formal', efMs: NOW - 3600e3, tmFc: '2026년 11월 20일 09시 00분', tmEf: '2026년 11월 20일 11시 00분', clr: '21일 오전(09시~12시)', parent: '울산앞바다' },
    '울산앞바다중연안바다': { type: '풍랑', level: '주의보', kind: 'formal', efMs: NOW - 3600e3, tmFc: '2026년 11월 20일 09시 00분', tmEf: '2026년 11월 20일 11시 00분', clr: '', parent: '울산앞바다' } };
const tree = BS.toTree(zones, NOW), leaf = tree['동해']['동해남부해상']['동해남부앞바다']['울산앞바다'];
ok('부모 칸: 풍랑 주의보 · 출처 BULLETIN', !!leaf.current && leaf.current.wrnTp === '풍랑' && leaf.current.wrnLvl === '주의보' && leaf.current.source === 'BULLETIN', leaf.current);
ok('자식 칸: 출처 BULLETIN', !!leaf.children['울산앞바다중연안바다'] && leaf.children['울산앞바다중연안바다'].source === 'BULLETIN', leaf.children);
ok('나무 어디에도 MARINE_MMIS 표시가 남지 않는다', !JSON.stringify(tree).includes('MARINE_MMIS'));
ok('빈 상태 = 빈 뼈대', (() => { try { assert.deepStrictEqual(BS.toTree({}, NOW), T.buildZoneTree(null)); return true; } catch (_) { return false; } })());
// 파일 쓰기 — 지난 기록·메타 칸을 지킨다
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'no_mmis_')), file = path.join(dir, 'weather_alerts.json');
const old = T.buildZoneTree(null); old['동해']['동해남부해상']['동해남부앞바다']['울산앞바다'].history = [{ keep: 1 }];
fs.writeFileSync(file, JSON.stringify({ updatedAt: 'x', lastReportId: 'R1', processedReportIds: ['a'], pendingRetries: { q: 1 }, oneTimeBulletinWindowOverride: 12, previous: T.buildZoneTree(null), current: old }));
T.writeTrees(T.buildZoneTree(null), tree, file);
const got = JSON.parse(fs.readFileSync(file, 'utf8'));
ok('파일 쓰기: 지금 나무가 들어가고 지난 기록(history)·메타 칸은 디스크 값 그대로', got.current['동해']['동해남부해상']['동해남부앞바다']['울산앞바다'].current.source === 'BULLETIN'
    && got.current['동해']['동해남부해상']['동해남부앞바다']['울산앞바다'].history[0].keep === 1 && got.lastReportId === 'R1' && got.processedReportIds[0] === 'a' && got.pendingRetries.q === 1 && got.oneTimeBulletinWindowOverride === 12, got.lastReportId);
ok('파일 쓰기: 임시 파일이 남지 않는다', !fs.existsSync(file + '.tmp'));
try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* 임시 폴더 — 못 지워도 검사 결과와 무관 */ }

console.log('── ⑦ 지운 MMIS 파일은 없고, 어디에서도 부르지 않는다(4단계 2027-01-02) ──');
ok('지운 파일 ' + GONE.length + '개가 없다', GONE.every((g) => !fs.existsSync(path.join(ROOT, g))), GONE.filter((g) => fs.existsSync(path.join(ROOT, g))));
for (const g of GONE) ok(`통보문 묶음의 따라가기에도 없다: ${g}`, !seen.has(g));
{
    // local_server 의 모든 .js(검사 포함) + 감시자(watchdog) 가 지운 파일을 require·읽기(경로 글자)로 부르지 않는다. 주석은 뺀다(옛 이름을 설명하는 글은 괜찮다).
    //   이 검사 파일 자신(GONE 목록)과 「그 이름이 require 에 없다」를 보는 다른 검사의 정규식 글자는 부르는 것이 아니다 — 그래서 require(…)·path.join(…) 꼴만 본다.
    const SKIP = new Set(['node_modules', 'data', 'knowledge', '.git', 'raw', 'raw_2024']);
    const all = []; (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (SKIP.has(e.name)) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|mjs|cjs)$/.test(e.name)) all.push(p); } })(ROOT);
    const wd = path.join(ROOT, '..', 'watchdog'); if (fs.existsSync(wd)) (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (SKIP.has(e.name)) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|mjs|cjs)$/.test(e.name)) all.push(p); } })(wd);
    const names = GONE.map((g) => path.basename(g, '.js'));
    //   ① require('…이름') · require.resolve('…이름')  ② 파일 이름 글자('이름.js' — path.join·readFileSync 로 읽는 꼴). 자료 폴더 이름 'bulletin_compare'(.js 없음)는 파일이 아니다.
    const CALL = new RegExp("require(?:\\.resolve)?\\s*\\(\\s*['\"][^'\"\\n]*\\b(" + names.join('|') + ")(?:\\.js)?['\"]|['\"/](" + names.join('|') + ")\\.js['\"]");
    const hits = [];
    for (const p of all) { if (p === __filename) continue; const m = code(fs.readFileSync(p, 'utf8')).match(CALL); if (m) hits.push(path.relative(path.join(ROOT, '..'), p) + ' ← ' + (m[1] || m[2])); }
    ok(`.js 파일 ${all.length}개 어디에서도 지운 파일을 부르지 않는다`, all.length > 300 && hits.length === 0, hits.slice(0, 12));
    ok('이 문항이 부르는 줄을 실제로 잡는다(잡는 힘)', CALL.test("const x = require('../marine_warning_crawler');") && CALL.test("fs.readFileSync(path.join(__dirname, '..', 'services', 'bulletin_compare.js'), 'utf8')") && CALL.test("require('./services/warning_source').isBulletin()") && !CALL.test("!/marine_warning_crawler|bulletin_compare/.test(code)") && !CALL.test("path.join(__dirname, '..', 'data', 'bulletin_compare')"));
    // 워크플로·스케줄러에 MMIS 특보 수집용 계정 변수·수집기 이름이 남지 않는다
    const sch = code(fs.readFileSync(path.join(ROOT, 'scheduler.js'), 'utf8'));
    ok('scheduler.js 에 MMIS 특보 수집기·비교 기록·스위치 이름이 없다', !/marine_warning_crawler|marineWarningCrawler|bulletin_compare|warning_source/.test(sch));
}

console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
