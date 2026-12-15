/**
 * test_sheet_pull_close.js — 바텀시트 본문을 아래로 당겨 닫기(client/js/shared/ui/sheet_pull_close.js) 시험
 *
 * [역할] ① 내용이 맨 위일 때 시트 아무 곳이나 아래로 당기면 닫기 단추를 대신 누르는가
 *        ② 내용을 내려 본 상태·위로/옆으로 미는 손짓·손잡이·밀대·PC 화면에서는 아무 일도 안 하는가
 *        ③ 대상 시트 4종(해양종합정보·사고 통계·위험예측·특보 중 사고 내역)이 화면 파일·코드에 실제로 있는가
 * [연계] 실행: node local_server/scripts/test_sheet_pull_close.js · verify_all.sh SUITES
 *        실제 브라우저(크롬의 갤럭시·아이폰 흉내) 확인은 PR 설명에 적었다 — 이 시험은 가짜 화면으로 돈다.
 * [로드 순서] 단독 실행(브라우저·서버 없이)
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ FAIL: ' + name, extra === undefined ? '' : JSON.stringify(extra)); } };

const SRC = read('client/js/shared/ui/sheet_pull_close.js');

/** 가짜 화면에서 sheet_pull_close.js 를 돌린다. @returns {{h, win, body}} */
function boot() {
    const h = {}, bodyClass = new Set();
    const body = { classList: { contains: (c) => bodyClass.has(c), add: (c) => bodyClass.add(c) } };
    const win = { console, document: { body, addEventListener: (t, fn) => { h[t] = fn; } } };
    vm.runInNewContext(SRC, { window: win, console });
    return { h, win, body };
}

/**
 * 가짜 시트: box(시트) > scroller(스크롤 칸) > target(손가락이 닿은 곳). 닫기 단추는 box 안.
 * o.boxSel = 시트 선택자 · o.open = 열림 여부 · o.scroll = 스크롤 칸이 내려간 정도 · o.at = target 이 맞는 선택자들(손잡이·입력칸 등)
 */
function sheet(o) {
    o = Object.assign({ boxSel: '#ocean-bottom-sheet', openSel: '#ocean-bottom-sheet.open', closeSel: '.ocean-sheet-close', open: true, scroll: 0, boxScroll: 0, at: [] }, o);
    const btn = { clicks: 0, click() { this.clicks++; } };
    const box = { style: {}, scrollTop: o.boxScroll, parentElement: null, matches: (s) => s === o.openSel && o.open, querySelector: (s) => (s === o.closeSel ? btn : null) };
    const scroller = { scrollTop: o.scroll, parentElement: box };
    const target = {
        scrollTop: 0, parentElement: scroller,
        closest: (s) => (s === o.boxSel ? box : (o.at.indexOf(s) >= 0 ? {} : null))
    };
    return { btn, box, target };
}
const T = (x, y) => ({ touches: [{ clientX: x, clientY: y }], cancelable: true, prevented: 0, preventDefault() { this.prevented++; } });
function dragOn(h, s, steps, endCancel) {
    const start = T(100, 100); start.target = s.target; h.touchstart(start);
    const moves = steps.map(([x, y]) => { const m = T(x, y); m.target = s.target; h.touchmove(m); return m; });
    if (endCancel) h.touchcancel({}); else h.touchend({ touches: [] });
    return moves;
}
const SKIP = 'input, select, textarea, canvas, [data-chart], .ol-viewport, [data-no-pull-close]';

console.log('\n[1] 맨 위일 때 아래로 당기면 닫힌다');
{
    const { h } = boot();
    let s = sheet();
    let mv = dragOn(h, s, [[100, 103], [100, 140], [100, 200]]);
    ok('★100 당기고 놓음 → 닫기 단추를 한 번 누르고, 글로 넣은 자리를 지운다', s.btn.clicks === 1 && s.box.style.transform === '' && s.box.style.transition === '', [s.btn.clicks, s.box.style]);
    ok('   첫 움직임(3)부터 화면 밀림을 막는다(아이폰 사파리는 첫 움직임을 놓치면 못 막는다)', mv.every((m) => m.prevented === 1), mv.map((m) => m.prevented));
    s = sheet(); mv = dragOn(h, s, [[100, 130], [100, 160]]);
    ok('60 당기고 놓음(80 미만) → 안 닫히고 제자리로', s.btn.clicks === 0 && s.box.style.transform === '', s.box.style);
    s = sheet(); dragOn(h, s, [[100, 104], [100, 106]]);
    ok('살짝(8 미만) = 누르기 → 시트가 안 움직인다', s.btn.clicks === 0 && s.box.style.transform === undefined, s.box.style);
    s = sheet(); const st = T(100, 100); st.target = s.target; h.touchstart(st); const m1 = T(100, 150); m1.target = s.target; h.touchmove(m1);
    ok('끄는 동안 시트가 손가락을 따라 내려온다', s.box.style.transform === 'translateY(50px)' && s.box.style.transition === 'none', s.box.style); h.touchend({ touches: [] });
    s = sheet(); dragOn(h, s, [[100, 220], [100, 130]]);
    ok('많이 내렸다가 도로 올려서 놓음(30) → 안 닫힌다(놓는 순간 거리로 판정)', s.btn.clicks === 0 && s.box.style.transform === '');
    s = sheet(); dragOn(h, s, [[100, 130], [100, 220]], true);
    ok('끄는 도중 끊김(전화·알림 — touchcancel) → 안 닫히고 제자리로', s.btn.clicks === 0 && s.box.style.transform === '');
}

console.log('\n[2] 이럴 때는 아무 일도 안 한다(평소 스크롤)');
{
    const { h, body } = boot();
    let s = sheet({ scroll: 300 }); let mv = dragOn(h, s, [[100, 130], [100, 220]]);
    ok('★내용을 내려 본 상태(스크롤 칸 300) → 안 닫히고 스크롤을 막지 않는다', s.btn.clicks === 0 && s.box.style.transform === undefined && mv.every((m) => m.prevented === 0));
    s = sheet({ boxScroll: 120 }); dragOn(h, s, [[100, 130], [100, 220]]);
    ok('시트 자체가 스크롤 칸이고 내려가 있음(해양종합정보 시트) → 안 닫힌다', s.btn.clicks === 0);
    s = sheet(); mv = dragOn(h, s, [[100, 90], [100, 180], [100, 260]]);
    ok('★첫 움직임이 위로(스크롤 내리기) → 그 손짓은 끝까지 닫기로 안 본다', s.btn.clicks === 0 && s.box.style.transform === undefined && mv.every((m) => m.prevented === 0));
    s = sheet(); mv = dragOn(h, s, [[130, 104], [200, 160]]);
    ok('첫 움직임이 옆으로(표 옆으로 밀기) → 안 닫힌다', s.btn.clicks === 0 && mv.every((m) => m.prevented === 0));
    s = sheet({ at: ['.ocean-sheet-handle'] }); dragOn(h, s, [[100, 130], [100, 220]]);
    ok('해양종합정보 손잡이 → 여기서 안 받는다(원래 손잡이 끌기 코드가 맡는다)', s.btn.clicks === 0 && s.box.style.transform === undefined);
    s = sheet({ boxSel: '#accident-stats-sheet', openSel: '#accident-stats-sheet.open', closeSel: '#accident-stats-close', at: ['.accident-sheet-handle'] }); dragOn(h, s, [[100, 130], [100, 220]]);
    ok('사고 통계 손잡이(높이 조절) → 여기서 안 받는다', s.btn.clicks === 0);
    s = sheet({ at: [SKIP] }); dragOn(h, s, [[100, 130], [100, 220]]);
    ok('밀대·입력칸·그래프·지도에서 시작 → 안 받는다', s.btn.clicks === 0);
    s = sheet({ open: false }); dragOn(h, s, [[100, 130], [100, 220]]);
    ok('닫히는 중(.open 없음) → 안 받는다', s.btn.clicks === 0);
    const two = { touches: [{ clientX: 1, clientY: 1 }, { clientX: 2, clientY: 2 }] }; s = sheet(); two.target = s.target; h.touchstart(two);
    const mm = T(100, 250); mm.target = s.target; h.touchmove(mm); h.touchend({ touches: [] });
    ok('두 손가락(확대) → 시작하지 않는다', s.btn.clicks === 0 && mm.prevented === 0);
    s = sheet(); let st = T(100, 100); st.target = s.target; h.touchstart(st);
    let a = T(100, 160); a.target = s.target; h.touchmove(a);
    h.touchstart({ touches: [{ clientX: 100, clientY: 160 }, { clientX: 200, clientY: 200 }], target: s.target });
    let b = T(100, 260); b.target = s.target; h.touchmove(b); h.touchend({ touches: [] });
    ok('끄는 도중 손가락이 하나 더 닿음 → 제자리로 돌아가고 안 닫힌다(내려간 채 굳지 않는다)', s.btn.clicks === 0 && s.box.style.transform === '', s.box.style);
    body.classList.add('pc-mode'); s = sheet(); dragOn(h, s, [[100, 130], [100, 220]]);
    ok('★PC 화면(body.pc-mode) → 아무 일도 안 한다', s.btn.clicks === 0 && s.box.style.transform === undefined);
}

console.log('\n[3] 대상 시트 4종 — 화면 파일·코드에 실제로 있는가');
{
    const html = read('client/index2.html');
    ok('index2.html 이 이 파일을 불러온다', /<script src="js\/shared\/ui\/sheet_pull_close\.js\?v=[^"]+"><\/script>/.test(html));
    ok('해양종합정보: #ocean-bottom-sheet · .ocean-sheet-close · .ocean-sheet-handle', /id="ocean-bottom-sheet"/.test(html) && /class="ocean-sheet-close" id="ocean-sheet-close"/.test(html) && /class="ocean-sheet-handle"/.test(html));
    ok('사고 통계: #accident-stats-sheet · #accident-stats-close · .accident-sheet-handle', /id="accident-stats-sheet"/.test(html) && /id="accident-stats-close"/.test(html) && /class="accident-sheet-handle"/.test(html));
    ok('위험예측(해양안전·관서 브리핑): .rf-sheet 안 .rf-close', /class="ocean-sheet-close rf-close"/.test(read('client/js/marine-life/risk-forecast/risk_sheet.js')) && /className = 'rf-sheet sb-rf-sheet'/.test(read('client/js/forecast/station-briefing/station_briefing_riskmap.js')));
    ok('특보 중 사고 내역: .ash-detail 안 .ash-detail-x', /'<div class="ash-detail">'/.test(read('client/js/marine-life/safety/accident_info.js')) && /class="ash-detail-x"/.test(read('client/js/marine-life/safety/accident_info.js')));
    ok('열림 표시는 .open — 해양종합정보·사고 통계·위험예측', /sheet\.classList\.contains\('open'\)/.test(read('client/js/ocean-map/bottom-sheet/ocean_bottom_sheet1.js')) && /sheet\.classList\.remove\('open'\)/.test(read('client/js/marine-life/safety/accident_info.js')) && /el\.classList\.add\('open'\)/.test(read('client/js/marine-life/risk-forecast/risk_sheet.js')));
}

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
