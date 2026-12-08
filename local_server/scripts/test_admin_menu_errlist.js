/**
 * ============================================================================
 * 파일명: scripts/test_admin_menu_errlist.js
 * 역할: 관리자 센터 4차 정리(2026-12-07)가 그대로 있는지 본다.
 *       ① 수집 오류 목록이 특보 관리 탭에 다시 붙어 있다 ② 휴대폰에서 메뉴가 한 줄이다
 *       ③ AI 비서 기능이 지워졌고, 태풍 알림이 쓰는 바로가기 파일은 남아 있다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 읽는 파일 : client/js/admin/admin.js · client/style.css · client/index2.html ·
 *                local_server/server.js · routes/admin.js · services/typhoon_message.js
 *  - 실행      : node local_server/scripts/test_admin_menu_errlist.js (scripts/refactor/verify_all.sh SUITES)
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
let pass = 0, fail = 0;
/** 검사 한 줄을 찍고 센다. @param {string} name @param {boolean} ok @returns {void} */
function check(name, ok) { if (ok) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name); } }

const admin = read('client', 'js', 'admin', 'admin.js');
const css = read('client', 'style.css');
const idx = read('client', 'index2.html');

console.log('1. 수집 오류 목록이 다시 붙어 있다');
check('특보 관리 상위 탭에 「수집 오류」(error-list)가 있다', /\{ id: 'error-list',\s+name: '수집 오류'/.test(admin));
check('그 탭을 누르면 renderErrorListTab 이 그린다', /topTabId === 'error-list'\) \{\s*renderErrorListTab\(topContent\);/.test(admin));
check('수집 오류 탭이 열려 있을 때만 그린다(늦게 끝난 단추 처리가 다른 탭을 덮지 않는다)', /if \(!_activeTop \|\| _activeTop\.dataset\.tab !== 'error-list'\) return;/.test(admin));
check('다른 탭으로 옮기면 늦게 온 응답을 버린다(요청 번호 올림)', /if \(topTabId !== 'error-list'\) _errorListSeq\+\+;/.test(admin));

console.log('2. 휴대폰에서 메뉴가 한 줄이다');
const media = (css.match(/@media \(max-width: 768px\) \{\s*\.unified-admin-main-tabs \{[\s\S]*?\n\}\n/) || [''])[0];
check('좁은 화면에서 메뉴 줄바꿈을 끈다', /flex-wrap: nowrap;/.test(media));
check('메뉴 단추가 줄어들지 않는다(옆으로 민다)', /\.admin-main-tab \{\s*flex: 0 0 auto;/.test(media));
check('고른 메뉴를 보이는 곳으로 당겨 온다', /btn\.scrollIntoView\(\{ block: 'nearest', inline: 'center' \}\)/.test(admin));

console.log('3. AI 비서 기능이 지워졌다');
for (const f of [['client', 'assistant.html'], ['client', 'js', 'assistant', 'assistant.js'], ['local_server', 'routes', 'assistant.js'],
    ['local_server', 'services', 'assistant_log.js'], ['local_server', 'services', 'user_memory.js'], ['local_server', 'services', 'topic_embedding.js']])
    check(f.join('/') + ' 가 없다', !fs.existsSync(path.join(root, ...f)));
check('서버가 AI 비서 주소를 달지 않는다', !/routes\/assistant'/.test(read('local_server', 'server.js')));
check('관리자 대화 내역 주소가 없다', !/assistant-log/.test(read('local_server', 'routes', 'admin.js')));
check('관리자 화면이 AI 비서 주소를 부르지 않는다', !/api\/assistant\/|assistant-log/.test(admin));
check('AI 탭 첫 하위 탭은 「AI 사용량」', /mkTabBtn\('usage', 'AI 사용량'\)/.test(admin) && !/mkTabBtn\('assistant'/.test(admin));
check('Gemini 호출량·위치 권한 상자는 남아 있다', /api\/admin\/gemini-status/.test(admin) && /ai-perm-gps/.test(admin));

console.log('4. 태풍 알림 바로가기는 남아 있다');
check('index2.html 이 assistant_deeplink.js 를 불러온다', /js\/assistant\/assistant_deeplink\.js/.test(idx));
check('서버 태풍 알림이 그 주소를 만든다', /TYPHOON_DEEPLINK_URL = '\/\?assistant=ocean&layer=typhoon'/.test(read('local_server', 'services', 'typhoon_message.js')));
check('바로가기 파일이 태풍 레이어를 처리한다', /typhoon/.test(read('client', 'js', 'assistant', 'assistant_deeplink.js')));

console.log('5. 「조석 조회 차단」 목록이 지워졌다 · 차단 관리 단추 모양 (2026-12-08)');
const rep = read('client', 'js', 'admin', 'admin_report.js');
const repRoute = read('local_server', 'routes', 'report.js');
const tideRoute = read('local_server', 'routes', 'tide.js');
check('관리자 화면에 조석 조회 차단 단추·목록이 없다', !/조석 조회 차단|tideBlocks|data-bfilter="tide"/.test(rep));
check('서버가 tide 차단 유형을 받지 않는다', (repRoute.match(/const validTypes = \['report', 'app'\];/g) || []).length === 2 && !/'tide'/.test(repRoute));
check('옛 파일에 남은 tideBlocks 는 읽을 때 버린다', /delete blocks\.tideBlocks;/.test(repRoute));
check('차단 확인 응답에 tideBlocked 가 없다', !/tideBlocked/.test(repRoute));
check('조석 조회가 차단 목록에 자동 등록하지 않는다', !/tideBlocks|FILES\.BLOCKS/.test(tideRoute));
check('조석 하루 한도도 없다(2026-12-08 사용자 「조석 하루 한도 없애자.」)', !/TIDE_DAILY_LIMIT|checkTideRateLimit|status\(429\)|TIDE_USAGE/.test(tideRoute) && !/resetDailyTideUsage/.test(read('local_server', 'server.js')));
check('제보·차단 탭이 같은 모양 함수를 부른다(차단 탭을 먼저 열어도 단추가 깨지지 않는다)', (rep.match(/^    _ensureReportAdminStyles\(\);/gm) || []).length === 2);

console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
