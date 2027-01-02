#!/usr/bin/env node
'use strict';
// 관리자 「특보 수집 테스트」가 다시 살아나지 않는지 — node local_server/scripts/test_no_collect_test.js
//   사용자 2027-01-02 「1 특보수집테스트 제거」. 그 창은 여는 단추가 없어 화면에서는 못 열었지만 서버 주소가 살아 있었다:
//     · report-collect 는 옛 1세대 방식(AI 해석)으로 바뀜을 계산해 **전체 사용자에게 실제 푸시**를 보내고 특보 파일을 옛 꼴로 덮어썼다
//     · crawl-toggle 은 **통보문 수집 자체**를 멈췄다   · alerts-reset·children-reset 은 특보 파일을 비웠다
//   특보 상태·푸시는 통보문 묶음(services/bulletin_live) 하나가 맡는다. 이 검사는 그 옛 길이 서버·화면 어디에도 없음을 고정한다.
//   소스 글자만 읽는다(서버를 띄우지 않는다 · 시각에 기대지 않는다). 주석 **줄**만 빼고 본다 — 삭제 기록은 주석 줄로 남아 있다.
//   ⚠블록 주석(/* … */)을 정규식으로 지우지 않는다(독립 검토 2027-01-02): 글자열 '/api/admin/*' 의 「/*」에서 지우기가 시작돼 다음 「*/」까지 진짜 코드가
//     사라졌고(admin.js 149~289줄 등), 그 구간에 옛 호출을 되살려도 통과했다. 줄 맨 앞이 // · * · /* 인 줄만 뺀다 — 코드 뒤에 붙은 주석은 남아
//     옛 이름을 적으면 실패로 잡힌다(조용히 놓치는 쪽이 아니라 시끄러운 쪽으로 틀린다).
//   ⚠못 잡는 것(알고 둔다): 주소를 쪼개 이어 붙인 것('/api/admin/' + 'report-' + 'collect'), 이름을 바꿔 새로 만든 수집 정지 길(단 setCrawlPaused 호출은 잡는다).
//   [연계] routes/admin.js · client/js/admin/admin_collect.js · admin.js · watchdog/ · scripts/refactor/baseline/simulate_baseline.json · verify_all.sh SUITES
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✅', name); } else { fail++; console.log('  ❌ FAIL:', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 700)); } };
/** 주석을 뺀 코드(줄 주석 · 블록 주석). 글자열 안의 // 는 남긴다(주소 글자 'https://' 등) — 줄 맨 앞(공백 뒤)의 // 와 * 만 주석으로 본다. */
const code = (file) => fs.readFileSync(path.join(REPO, file), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
/** 폴더 아래 .js·.mjs·.html 파일 경로(저장소 기준). node_modules·data·knowledge·scripts(검사 자신이 옛 이름을 적는다)·assets 는 뺀다. */
const walk = (d, out = []) => { if (!fs.existsSync(path.join(REPO, d))) return out; for (const f of fs.readdirSync(path.join(REPO, d), { withFileTypes: true })) { if (['node_modules', 'data', 'knowledge', 'scripts', 'assets', '.git'].includes(f.name)) continue; const p = d + '/' + f.name; if (f.isDirectory()) walk(p, out); else if (/\.(js|mjs|html)$/.test(f.name)) out.push(p); } return out; };
/** 지운 주소가 어떤 따옴표·상대 경로로 적혀도 잡는 정규식(앞의 / 는 없어도 된다 · 뒤에 글자·- 가 이어지면 다른 주소). */
const GONE_RE = () => new RegExp('api/admin/(' + ['crawl-status', 'crawl-toggle', 'alerts-reset', 'children-reset', 'report-collect', 'reports-collect-all', 'processed-reports', 'report-cache', 'test-alerts', 'test-cleanup', 'reports'].join('|') + ')(?![\\w-])', 'g');
const GONE_PATHS = ['crawl-status', 'crawl-toggle', 'alerts-reset', 'children-reset', 'report-collect', 'reports-collect-all', 'processed-reports', 'report-cache', 'test-alerts', 'test-cleanup'];
const GONE_FUNCS = ['openAlertTestModal', 'switchAlertTestTab', 'renderCollectTestSubTab', 'renderATMStatus', 'renderATMCollect', 'renderATMForecast', 'atmReset', 'atmResetChildren', 'atmCrawlToggle', 'atmCollectOne', 'atmCollectAll', 'isAdminTestMode', 'getTestModeParams', '_atmTestMode'];

console.log('\n[1] 서버 — 옛 주소가 없다');
{
    const admin = code('local_server/routes/admin.js');
    const routes = [...admin.matchAll(/router\.(get|post|put|delete|patch|all)\(\s*['"`]([^'"`]+)['"`]/g)].map((m) => m[1].toUpperCase() + ' ' + m[2]);
    ok('전제: 관리자 주소 목록을 읽었다(' + routes.length + '개) — 남긴 「수집 실패」·「재시도 중」 주소는 있다', routes.length > 20 && routes.includes('GET /api/admin/collect-failures') && routes.includes('GET /api/admin/pending-retries'), routes.length);
    const left = routes.filter((r) => GONE_PATHS.some((p) => r.endsWith('/api/admin/' + p) || r.includes('/api/admin/' + p + '/')) || r === 'GET /api/admin/reports');
    ok('지운 주소 11개가 등록돼 있지 않다', left.length === 0, left);
    ok('관리자 주소 파일이 옛 푸시 길·AI 해석·수집 정지를 부르지 않는다(processChanges · parseNoticeWithAI · detectChanges · createFullForm · setCrawlPaused · forgetChild)', !/processChanges|parseNoticeWithAI|detectChanges|createFullForm|setCrawlPaused|forgetChild|updateZoneStatus|resolvePendingStatuses/.test(admin));
    ok('관리자 주소 파일이 push_sender · ai_report_parser · dmdw_push_sender · scheduler 를 불러오지 않는다', !/require\('\.\.\/(push_sender|ai_report_parser|services\/dmdw_push_sender|scheduler)'\)/.test(admin));
    const writes = [...admin.matchAll(/(writeFileSync|writeFileAtomic|renameSync|unlinkSync|copyFileSync)\(([^\n]*)/g)].filter((m) => /OUTPUT_FILE|outputFile|weather_alerts/.test(m[2])).map((m) => m[0].slice(0, 90));
    ok('관리자 주소 파일에서 특보 파일을 쓰는 곳은 「재시도 중」 항목 지우기 하나뿐(옛 수집기의 대기열 칸만 고친다)', writes.length === 1, writes);
    // 서버 전체(routes·services·server.js·scheduler.js …) — 따옴표 꼴·파일이 달라도 잡는다
    const srv = walk('local_server'), others = [], pausers = [];
    ok('전제: 서버 파일을 읽었다(' + srv.length + '개 · server.js·scheduler.js 포함)', srv.length > 100 && srv.includes('local_server/server.js') && srv.includes('local_server/scheduler.js'), srv.length);
    for (const f of srv) { const c = code(f); for (const m of c.matchAll(GONE_RE())) others.push(f + ' ' + m[1]); if (/setCrawlPaused\s*\(/.test(c)) pausers.push(f); }
    ok('서버 어디에도 그 주소가 없다(작은·큰따옴표 · 템플릿 글자 · server.js 포함)', others.length === 0, others.slice(0, 8));
    const sched = code('local_server/scheduler.js'), sets = sched.match(/(?<![\w.])crawlPaused\s*=(?!=)/g) || [];
    ok('통보문 수집을 멈추는 setCrawlPaused 를 부르는 곳이 서버에 없다 — 정의만 남았고, crawlPaused 에 값을 넣는 곳은 처음 값(false)과 그 정의 둘뿐', pausers.length === 0 && sched.includes('setCrawlPaused: (val) => { crawlPaused = !!val; }') && /let crawlPaused = false;/.test(sched) && sets.length === 2, { pausers, sets: sets.length });
}

console.log('\n[2] 화면·감시자 — 옛 창과 부르는 곳이 없다');
{
    const files = [...walk('client'), ...walk('watchdog')];
    ok('전제: 화면·감시자 파일을 읽었다(' + files.length + '개)', files.length > 100 && files.includes('client/js/admin/admin.js') && files.includes('client/index2.html'), files.length);
    const hitsF = [], hitsP = [];
    for (const f of files) { const c = code(f); for (const n of GONE_FUNCS) if (new RegExp('(?<![\\w$])' + n + '(?![\\w$])').test(c)) hitsF.push(f + ' ' + n); for (const m of c.matchAll(GONE_RE())) hitsP.push(f + ' ' + m[1]); }
    ok('옛 창의 함수·시험 모드 이름이 코드에 없다', hitsF.length === 0, hitsF.slice(0, 8));
    ok('지운 서버 주소를 부르는 곳이 없다(따옴표 꼴 · 상대 경로 포함)', hitsP.length === 0, hitsP.slice(0, 8));
    ok('남긴 것: 관리자 토큰 읽기(getAdminToken)는 그대로 — 다른 화면이 쓴다', /function getAdminToken\(\)/.test(code('client/js/admin/admin_collect.js')));
    const base = JSON.parse(fs.readFileSync(path.join(REPO, 'scripts/refactor/baseline/simulate_baseline.json'), 'utf8'));
    ok('화면 주행 기준선(전역 함수 목록)에도 그 이름이 없다', !GONE_FUNCS.some((n) => base.globalFunctions.includes(n)), GONE_FUNCS.filter((n) => base.globalFunctions.includes(n)));
}

console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
