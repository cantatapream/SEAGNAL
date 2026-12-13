/**
 * test_ios_ui.js — 아이폰·아이패드 전용 화면 보정(client/js/shared/ui/ios_ui.js · client/css/ios_ui.css) 시험
 *
 * [역할] ① 아이폰·아이패드일 때만 켜지는가(안드로이드 앱·다른 브라우저는 아무것도 안 바뀌는가)
 *        ② 머리줄을 끌어내려 닫기 — 설계 표(ios_ui.design.md §4)의 행마다 하나씩
 *        ③ 전용 스타일이 전부 html.sg-ios 아래에만 걸려 있는가  ④ 화면 파일·공지 팝업·AI 챗봇에 연결돼 있는가
 * [연계] 실행: NODE_PATH=/opt/node-tools/node_modules node local_server/scripts/test_ios_ui.js · verify_all.sh SUITES
 * [로드 순서] 단독 실행(브라우저·서버 없이 — 가짜 화면으로 돌린다)
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ FAIL: ' + name, extra === undefined ? '' : JSON.stringify(extra)); } };

const SRC = read('client/js/shared/ui/ios_ui.js');
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/26.6.1 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15';

/** 가짜 화면을 만들어 ios_ui.js 를 돌린다. @returns {{win, handlers, htmlClass:Set, bodyClass:Set}} */
function boot(ua, touch, native, els) {
    const handlers = {}, htmlClass = new Set(), bodyClass = new Set();
    const cls = (set) => ({ add: (c) => set.add(c), contains: (c) => set.has(c), toggle: (c, on) => { if (on) set.add(c); else set.delete(c); } });
    const win = {
        navigator: { userAgent: ua, maxTouchPoints: touch },
        Capacitor: native ? { isNativePlatform: () => true } : undefined,
        setTimeout: (fn) => { fn(); return 0; },
        addEventListener(type, fn) { handlers['win:' + type] = fn; },
        MutationObserver: function (fn) { handlers.mutation = fn; this.observe = () => { }; },
        console,
        document: {
            readyState: 'complete', documentElement: { classList: cls(htmlClass) }, body: { classList: cls(bodyClass) },
            getElementById: (id) => (els && els[id]) || null,
            querySelector: (sel) => (sel === 'meta[name="viewport"]' && els && els.__viewport) || null,
            addEventListener: (type, fn) => { handlers[type] = fn; }
        }
    };
    vm.runInNewContext(SRC, { window: win, console });
    return { win, handlers, htmlClass, bodyClass };
}

/** 가짜 창: 머리줄(head) → 창(box) → 닫기 단추(btn). target.closest 가 주어진 표대로 답한다. */
function sheet(headSel, boxSel, closeSel, extra) {
    const btn = { clicks: 0, click() { this.clicks++; }, getAttribute: (k) => (extra && extra.onclick) || null };
    const box = { style: {}, querySelector: (s) => (s === closeSel ? btn : null) };
    const head = { closest: (s) => (s === boxSel ? box : null) };
    const target = { closest: (s) => (extra && extra[s]) ? extra[s] : (s === headSel ? head : null) };
    return { btn, box, target };
}
const T = (x, y) => ({ touches: [{ clientX: x, clientY: y }], cancelable: true, prevented: 0, preventDefault() { this.prevented++; } });
function dragOn(h, s, steps, endCancel) {
    const start = T(100, 100); start.target = s.target; h.touchstart(start);
    let last = null;
    steps.forEach(([x, y]) => { last = T(x, y); last.target = s.target; h.touchmove(last); });
    if (endCancel) h.touchcancel({}); else h.touchend({ touches: [] });
    return last;
}

console.log('\n[1] 언제 켜지나');
{
    const a = boot(IPHONE, 5, false), b = boot(ANDROID, 5, false), c = boot(MAC, 5, false), d = boot(MAC, 0, false), e = boot(IPHONE, 5, true), f = boot(ANDROID, 5, true);
    ok('아이폰 브라우저 → <html> 에 sg-ios, 끌기 듣는 귀 4개', a.htmlClass.has('sg-ios') && ['touchstart', 'touchmove', 'touchend', 'touchcancel'].every(k => typeof a.handlers[k] === 'function'));
    ok('안드로이드 브라우저 → 표시 없음, 듣는 귀 없음', !b.htmlClass.has('sg-ios') && Object.keys(b.handlers).length === 0, Object.keys(b.handlers));
    ok('아이패드(맥 글자 + 터치) → 켜짐', c.htmlClass.has('sg-ios'));
    ok('맥 컴퓨터(터치 없음) → 꺼짐', !d.htmlClass.has('sg-ios'));
    ok('우리 앱 안(Capacitor) → 아이폰 글자여도 꺼짐', !e.htmlClass.has('sg-ios') && Object.keys(e.handlers).length === 0);
    ok('안드로이드 앱 → 꺼짐', !f.htmlClass.has('sg-ios'));
    ok('내보내는 것: isIos · on · safeTop', typeof a.win.SeagnalIosUi.isIos === 'function' && a.win.SeagnalIosUi.on === true && b.win.SeagnalIosUi.on === false && typeof b.win.SeagnalIosUi.safeTop === 'function');
    ok('아이폰이 아니면 위 여백은 0(종전과 같다)', b.win.SeagnalIosUi.safeTop() === 0);

    // 입력칸을 누를 때 자동 확대 막기(2026-12-13 「2번 진행하자. 아이폰 한정하여.」) — 아이폰·아이패드에만 maximum-scale=1
    const VP = 'width=device-width, initial-scale=1.0, viewport-fit=cover';
    const meta = () => { const m = { c: VP, getAttribute: () => m.c, setAttribute: (k, v) => { if (k === 'content') m.c = v; } }; return m; };
    const mi = meta(), ma = meta(), mn = meta(), mm = meta();
    boot(IPHONE, 5, false, { __viewport: mi }); boot(ANDROID, 5, false, { __viewport: ma });
    boot(IPHONE, 5, true, { __viewport: mn }); boot(MAC, 5, false, { __viewport: mm });
    ok('★아이폰 — 화면 배율에 「최대 1배」가 붙는다(나머지는 그대로)', mi.c === VP + ', maximum-scale=1', mi.c);
    ok('아이패드(맥으로 알리는) — 같다', mm.c === VP + ', maximum-scale=1', mm.c);
    ok('★안드로이드 브라우저·우리 앱 안은 그대로(벌려 확대를 막지 않는다)', ma.c === VP && mn.c === VP, [ma.c, mn.c]);
    ok('user-scalable=no 는 넣지 않는다', !/user-scalable/.test(mi.c));
    const nz = a.win.SeagnalIosUi.noZoomViewport;
    ok('이미 maximum-scale 이 있으면 두 번 붙이지 않는다', nz(VP + ', maximum-scale=1') === VP + ', maximum-scale=1' && nz('') === 'maximum-scale=1');
    ok('index2.html 의 viewport 원본은 그대로(아이폰에서만 실행 중에 바꾼다)', read('client/index2.html').includes('<meta name="viewport" content="' + VP + '">'));
}

console.log('\n[2] 끌어내려 닫기 — 설계 표의 행마다');
{
    const h = boot(IPHONE, 5, false).handlers;
    let s = sheet('.modal-header', '.modal-content', '.modal-close');
    dragOn(h, s, [[100, 104], [100, 106]]);
    ok('① 살짝(8 미만) 움직임 = 누르기 → 창이 안 움직이고 안 닫힌다', s.btn.clicks === 0 && s.box.style.translate === undefined, s.box.style);
    s = sheet('.modal-header', '.modal-content', '.modal-close');
    let last = dragOn(h, s, [[100, 120], [100, 150]]);
    ok('② 50 내리고 놓음 → 안 닫히고 제자리로', s.btn.clicks === 0 && s.box.style.translate === '', s.box.style);
    ok('   끄는 동안 뒤 화면이 같이 밀리지 않게 막는다', last.prevented === 1);
    s = sheet('.modal-header', '.modal-content', '.modal-close');
    dragOn(h, s, [[100, 130], [100, 200]]);
    ok('③ 100 내리고 놓음 → 닫기 단추를 한 번 누르고 자리를 되돌린다', s.btn.clicks === 1 && s.box.style.translate === '', [s.btn.clicks, s.box.style]);
    s = sheet('.modal-header', '.modal-content', '.modal-close');
    dragOn(h, s, [[160, 110], [220, 115]]);
    ok('④ 옆으로 밀기(왼쪽 가장자리 밀기 등) → 끌기로 안 본다', s.btn.clicks === 0 && s.box.style.translate === undefined);
    s = sheet('.modal-header', '.modal-content', '.modal-close');
    dragOn(h, s, [[100, 60], [100, 20]]);
    ok('⑤ 위로 밀기 → 아무 일 없음', s.btn.clicks === 0 && s.box.style.translate === undefined);
    s = sheet('.modal-header', '.modal-content', '.modal-close', { 'button, a, input, textarea, select, label': {} });
    dragOn(h, s, [[100, 130], [100, 220]]);
    ok('⑥ 단추·입력칸에서 시작 → 끌기 아님(그 단추가 제 일을 한다)', s.btn.clicks === 0 && s.box.style.translate === undefined);
    s = sheet('.modal-header', '.modal-content', '.modal-close', { '#unified-admin-modal': {} });
    dragOn(h, s, [[100, 130], [100, 220]]);
    ok('⑦ 관리자 화면 안 → 끌기 아님', s.btn.clicks === 0);
    s = sheet('.modal-header', '.modal-content', '.modal-close');
    dragOn(h, s, [[100, 130], [100, 220]], true);
    ok('⑧ 끄는 도중 끊김(전화·알림 — touchcancel) → 안 닫히고 제자리로', s.btn.clicks === 0 && s.box.style.translate === '');
    s = sheet('.modal-header', '.modal-content', '.modal-close');
    dragOn(h, s, [[100, 220], [100, 130]]);
    ok('⑨ 많이 내렸다가 도로 올려서 놓음(40) → 안 닫힌다', s.btn.clicks === 0 && s.box.style.translate === '');
    s = sheet('.nope', '.modal-content', '.modal-close');
    dragOn(h, s, [[100, 130], [100, 220]]);
    ok('⑩ 머리줄이 아닌 곳(창 안쪽 내용) → 끌기 아님', s.btn.clicks === 0);
    const two = { touches: [{ clientX: 1, clientY: 1 }, { clientX: 2, clientY: 2 }], target: sheet('.modal-header', '.modal-content', '.modal-close').target };
    const s2 = sheet('.modal-header', '.modal-content', '.modal-close'); two.target = s2.target;
    h.touchstart(two); const mv = T(100, 250); mv.target = s2.target; h.touchmove(mv); h.touchend({ touches: [] });
    ok('⑪ 두 손가락으로 시작 → 끌기가 시작되지 않는다', s2.btn.clicks === 0 && s2.box.style.translate === undefined && mv.prevented === 0, s2.box.style);
    s = sheet('.modal-header', '.modal-content', '.modal-close');
    let st = T(100, 100); st.target = s.target; h.touchstart(st);
    let m1 = T(100, 160); m1.target = s.target; h.touchmove(m1);
    const moved = s.box.style.translate;
    const st2 = { touches: [{ clientX: 100, clientY: 160 }, { clientX: 200, clientY: 200 }], target: s.target }; h.touchstart(st2);
    let m2 = T(100, 260); m2.target = s.target; h.touchmove(m2); h.touchend({ touches: [] });
    ok('⑫ 끄는 도중 손가락이 하나 더 닿음 → 창이 제자리로 돌아가고 안 닫힌다(내려간 채 굳지 않는다)', moved === '0 60px' && s.box.style.translate === '' && s.box.style.transition === '' && s.btn.clicks === 0, [moved, s.box.style]);
    s = sheet('.modal-header', '.modal-content', '.modal-close', { onclick: 'closePromoEditor()' });
    dragOn(h, s, [[100, 130], [100, 220]]);
    ok('⑬ 글쓰기 편집기(닫으면 쓰던 글이 사라진다) → 끌어 닫기 대상이 아니다', s.btn.clicks === 0 && s.box.style.translate === undefined);
    s = sheet('.modal-header', '.modal-content', '.modal-close', { onclick: 'closeSettingsModal()' });
    dragOn(h, s, [[100, 130], [100, 220]]);
    ok('⑭ 설정 창(닫으면 저장 안 한 변경이 되돌아간다) → 끌어 닫기 대상이 아니다', s.btn.clicks === 0 && s.box.style.translate === undefined);
    ok('⑭ 설정 창에는 손잡이도 안 그린다', /:not\(\[onclick\*="closeSettingsModal"\]\)\)::before/.test(read('client/css/ios_ui.css')) && /<button class="modal-close" onclick="closeSettingsModal\(\)"/.test(read('client/index2.html')));
    const each = [['.promo-detail-head', '.modal-content', '.promo-detail-close'], ['.fishing-bs-header', '.fishing-bottomsheet', '.fishing-bs-close'], ['.surfing-popup-header', '.surfing-popup', '.surfing-popup-close'],
        ['.tphn-guide-head', '.tphn-guide-card', '.tphn-guide-close'], ['.nrya-chat-top', '.nrya-chat', '#nryaChatX'], ['.sea-zone-info-header', '.sea-zone-info-content', '.sea-zone-info-close'],
        ['.kma-iframe-header', '.kma-iframe-content', '.kma-iframe-close'], ['.windy-modal-header', '.windy-modal-content', '.windy-close-btn'], ['.zone-windy-header', '.zone-windy-content', '.zone-windy-close']];
    const bad = each.filter(([a, b, c]) => { const x = sheet(a, b, c); dragOn(h, x, [[100, 130], [100, 220]]); return x.btn.clicks !== 1; });
    ok('나머지 창 9종도 같은 방식으로 닫힌다', bad.length === 0, bad);
}

console.log('\n[2-2] 해양지도 시트 ↔ 「전체 메뉴」 — 겹칠 때만 감춘다');
{
    const rect = (l, t, w, h2) => ({ left: l, top: t, width: w, height: h2, right: l + w, bottom: t + h2 });
    const open = new Set(['open']);
    const sheetEl = { classList: { contains: (c) => open.has(c) }, r: rect(0, 100, 390, 500), getBoundingClientRect() { return this.r; } };
    const menuEl = { r: rect(281, 107, 99, 42), getBoundingClientRect() { return this.r; } };
    const b = boot(IPHONE, 5, false, { 'ocean-bottom-sheet': sheetEl, 'om-menu-btn': menuEl });
    ok('시트가 메뉴 단추와 겹침 → 메뉴를 감춘다', b.bodyClass.has('sg-ios-menu-under'));
    sheetEl.r = rect(0, 200, 390, 400); b.handlers.mutation();
    ok('시트가 메뉴 아래로 내려감(안 겹침) → 메뉴가 다시 보인다', !b.bodyClass.has('sg-ios-menu-under'));
    sheetEl.r = rect(0, 100, 390, 500); b.handlers['win:resize']();
    ok('화면 크기가 바뀌어 다시 겹침 → 감춘다', b.bodyClass.has('sg-ios-menu-under'));
    open.delete('open'); b.handlers.mutation();
    ok('시트를 닫음 → 메뉴가 다시 보인다', !b.bodyClass.has('sg-ios-menu-under'));
    // 다른 탭에 가 있는 동안(메뉴 너비 0) 화면 크기가 바뀌어 「안 겹침」으로 굳은 뒤, 돌아와서 한 번 누르면 다시 잰다
    open.add('open'); menuEl.r = rect(0, 0, 0, 0); b.handlers['win:resize']();
    const stale = b.bodyClass.has('sg-ios-menu-under');
    menuEl.r = rect(281, 107, 99, 42); b.handlers.click();
    ok('★다른 탭에서 굳은 판정 → 돌아와 누르면 다시 재서 감춘다', stale === false && b.bodyClass.has('sg-ios-menu-under'));
}

console.log('\n[3] 전용 스타일은 아이폰 표시 아래에만');
{
    const css = read('client/css/ios_ui.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const sels = [];
    css.replace(/(^|\})\s*([^{}@]+)\{/g, (m, a, s) => { s.split(',').forEach(x => { const t = x.trim(); if (t) sels.push(t); }); return m; });
    const loose = sels.filter(s => !/^html\.sg-ios\s/.test(s) && s !== '.sg-ios-only');
    ok('규칙 ' + sels.length + '개가 전부 html.sg-ios 로 시작한다(아이폰이 아니면 하나도 안 걸린다)', sels.length > 40 && loose.length === 0, loose);
    ok('아이폰 전용 요소는 기본이 안 보임', /\.sg-ios-only\s*\{\s*display:\s*none\s*!important/.test(css));
    ok('닿는 영역은 44×44', /width:\s*44px;\s*height:\s*44px;/.test(css));
    ok('옛 사파리는 통째로 건너뛴다(@supports contain: layout)', /@supports\s*\(contain:\s*layout\)/.test(css));
    ok('원래 고정(sticky)인 머리줄의 position 을 덮지 않는다(.tphn-guide-head)', /\.tphn-guide-head\{[^}]*position:sticky/.test(read('client/index2.html')) && !/\.tphn-guide-head\s*(,[^{]*)?\{[^}]*position\s*:/.test(css));
    ok('닫기 단추에 display 를 강제하지 않는다(숨겨 둔 단추가 드러나면 안 된다)', !/html\.sg-ios[^{]*\{[^}]*display:\s*(flex|inline-flex|block)\s*!important[^}]*border-radius: 50%/.test(css));
}

console.log('\n[4] 연결');
{
    const html = read('client/index2.html'), trig = read('client/js/admin/admin_trigger.js'), chat = read('client/js/ai-chat/ai_chat.js');
    const iJs = html.indexOf('js/shared/ui/ios_ui.js'), iTide = html.indexOf('<script src="tide.js');
    ok('index2.html — ios_ui.js 가 앱 스크립트 맨 앞(tide.js 앞)에 있다', iJs > 0 && iJs < iTide, [iJs, iTide]);
    ok('index2.html — ios_ui.css 를 부른다', /<link rel="stylesheet" href="css\/ios_ui\.css\?v=/.test(html));
    ok('공지 팝업 — × 는 「확인」과 같은 함수(closeNoticePopup)를 부르고 아이폰에서만 보인다', /class="notice-x sg-ios-only"[^>]*onclick="closeNoticePopup\(\$\{noticeData\.id\}\)"/.test(trig) && /class="notice-close-btn" onclick="closeNoticePopup\(\$\{noticeData\.id\}\)"/.test(trig));
    ok('AI 챗봇 — 위 여백에 기기가 알려 주는 값을 쓴다(없으면 종전 28)', /SeagnalIosUi\.safeTop\(\)/.test(chat) && /Math\.max\(margin, safe \+ 8\)/.test(chat));
}

console.log('\n결과: ' + pass + ' PASS / ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
