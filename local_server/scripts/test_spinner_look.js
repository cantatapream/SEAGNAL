/**
 * ============================================================================
 * 파일명: local_server/scripts/test_spinner_look.js
 * 역할  : 앱의 로딩 표시가 한 모양(css/spinner.css 「바다 물결 고리」)으로 남아 있는지 본다.
 *         누가 화면 하나에 도는 고리를 따로 그려 넣으면 여기서 걸린다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : client/css/spinner.css · client/index2.html · client 의 js·css(글자로만 읽는다)
 *  - 사용자 결정(2026-12-27): 「F안이 좋겠어」 · 「챗봇과 위치정보 확인은 현재상태를 유지해」 · 크기 「이대로 좋아 그대로 반영」(2026-12-28)
 *  - 나를 쓰는 곳 : scripts/refactor/verify_all.sh SUITES
 * [실행] node local_server/scripts/test_spinner_look.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), path = require('path');
const C = path.join(__dirname, '..', '..', 'client');
let pass = 0, fail = 0;
/** 결과 한 줄을 찍고 센다. 예: ok('이름', true) */
function ok(name, cond, more) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (more ? ' — ' + more : '')); } }
const read = (f) => fs.readFileSync(path.join(C, f), 'utf8');

const css = read('css/spinner.css'), html = read('index2.html');
ok('index2.html 이 spinner.css 를 글꼴 아이콘·style.css 뒤에 부른다',
    html.indexOf('href="css/spinner.css') > Math.max(html.indexOf('href="style.css'), html.indexOf('fontawesome/css/all.min.css')) && html.includes('href="css/spinner.css'));
['.sg-spinner', '.spinner', '.ocean-tide-spinner', '.ocean-tide-gauge-spinner', '.mudflat-loading-spin', '.fa-spin.fa-spinner', '.fa-spin.fa-circle-notch', '.ptr i'].forEach((s) =>
    ok(s + ' 가 고리(::before)와 물(::after)을 둘 다 입는다', css.includes(s + '::before') && css.includes(s + '::after')));

// 그대로 두기로 한 곳(사용자 결정)과, 화면에서 더 부르지 않는 옛 코드
const KEEP = { 'js/shared/ui/locate_toast.js': '.lt-spinner', 'css/ai_chat.css': '.nrya-spin' };
const OLD = ['seaZones.js', 'tide.js'];
Object.keys(KEEP).forEach((f) => ok(f + ' 의 ' + KEEP[f] + ' 는 옛 모양 그대로', read(f).includes(KEEP[f]) && /border-top-color/.test(read(f))));
ok('챗봇 「생각하고 있습니다」 점 세 개 그대로', read('js/ai-chat/ai_chat.js').includes('nrya-think-dots"><i></i><i></i><i></i>'));

/** 폴더 안의 js·css·html 을 모은다(남의 꾸러미·시안 제외). 예: walk('') → ['style.css', 'js/…'] */
function walk(d) {
    return fs.readdirSync(path.join(C, d), { withFileTypes: true }).flatMap((e) => {
        const p = d ? d + '/' + e.name : e.name;
        if (e.isDirectory()) return /^(assets|mockups|images|tide_data)$/.test(p) ? [] : walk(p);
        return /\.(js|css|html)$/.test(e.name) ? [p] : [];
    });
}
// 따로 그린 고리 = 테두리 한쪽만 색(border-top[-color])을 주고, 가까이에 둥근 모양(50%)과 끝없는 움직임이 함께 있는 것
const stray = walk('').filter((f) => !KEEP[f] && !OLD.includes(f)).filter((f) => {
    const s = read(f), re = /border-top(-color)?\s*:/g; let m;
    while ((m = re.exec(s))) { const w = s.slice(Math.max(0, m.index - 220), m.index + 220); if (/border-radius:\s*50%/.test(w) && /animation:[^;]*infinite/.test(w)) return true; }
    return false;
});
// 크기 두 가지(사용자 「이대로 좋아 그대로 반영」 2026-12-28): 자리가 있으면 48px, 좁은 칸·버튼은 24px
ok('기본 48px · sg-lg 48px · sg-sm 24px · 당겨서 새로고침 48px', /width: var\(--sg-s, 48px\); height: var\(--sg-s, 48px\)/.test(css) && /\.fa-spin\.sg-lg \{ --sg-s: 48px;/.test(css) && /\.fa-spin\.sg-sm \{ --sg-s: 24px;/.test(css) && /\.ptr i \{ --sg-s: 48px; \}/.test(css));
// 홈 화면 특보 위젯과 그 창은 앱 화면이 아니라 따로 정한 크기(휴대폰 폭의 약 18%)를 쓴다 — 사용자 2026-12-28 「로딩스피너의 크기가 충분히 보일수 있도록」 · 「전부반영.」
const WIDGET = ['css/warn_widget.css', 'warn_widget_zone.html'];
const own = walk('').filter((f) => f !== 'css/spinner.css' && !WIDGET.includes(f) && /--sg-s\s*:/.test(read(f)));
ok('크기(--sg-s)를 정하는 곳은 spinner.css 하나(홈 화면 위젯만 따로)', own.length === 0, own.join(', '));
// 크기 이름을 안 붙여도 되는 곳 = 관리자·PC 화면, 그리고 부르지 않는 옛 코드. promo.js 는 관리자 글쓰기 1곳, ai_chat.js 는 관리자 방
const FREE = /^(js\/admin\/|admin\/|js\/pc-layout\/|js\/push\/alert_push\.js|js\/ai-chat\/|js\/settings\/settings\.js|js\/marine-life\/safety\/(accident_info|hazard_rocks)\.js|js\/notice\/board\/promo\.js|seaZones\.js|css\/spinner\.css|admin_zone_editor|zone_editor)/;
const bare = walk('').filter((f) => !FREE.test(f)).filter((f) => (read(f).match(/<i class="[^"]*\bfa-spin\b[^"]*"/g) || []).some((t) => !/\bsg-(lg|sm)\b/.test(t)));
ok('사용자 화면의 도는 아이콘에는 크기 이름(sg-lg·sg-sm)이 붙어 있다', bare.length === 0, bare.join(', '));
// 닫는 괄호가 하나 남으면 바로 뒤 규칙이 버려진다 — 지수 설명 창 표시가 왼쪽 구석에 붙었던 까닭(2026-12-28)
ok('.guide-popup-spinner(가운데 놓기) 앞에 남는 } 가 없다', !/\}\s*\}\s*\.guide-popup-spinner \{/.test(read('style.css').replace(/\/\*[\s\S]*?\*\//g, '')));
ok('따로 그린 도는 고리가 없다', stray.length === 0, stray.join(', '));

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
