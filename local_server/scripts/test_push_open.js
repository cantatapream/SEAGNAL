/**
 * ============================================================================
 * 파일명: local_server/scripts/test_push_open.js
 * 역할  : 푸시 알림을 눌렀을 때 「다시 불러오기 없이 그 화면을 바로 연다」(client/js/push/push_open.js)와
 *         그것을 부르는 세 길(아이폰 sw.js · 안드로이드 앱 화면 쪽 capacitor-plugins.js · 앱 본체 MainActivity)을 시험한다.
 *         가짜 window 위에서 실제 파일을 돌린다(브라우저·휴대폰 없이).
 * [연계] 시험 대상: client/js/push/push_open.js · client/sw.js(notificationclick) · client/capacitor-plugins.js
 *        · android MainActivity.java · locationalert/LocationAlertNotifier.java · client/index2.html(순서)
 *        설계: client/js/push/push_open.design.md (표의 행마다 시험 하나)
 * 실행: node local_server/scripts/test_push_open.js
 * ============================================================================
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let pass = 0, fail = 0;
function ok(name, cond, extra) {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
}

const ORIGIN = 'https://seagnal-server.fly.dev';
const SRC = read('client/js/push/push_open.js');

/** 가짜 window 를 만들고 push_open.js 를 돌린다. 예: page('?tab=admin', { admin:true }) */
function page(search, opt) {
    opt = opt || {};
    const calls = [];
    const timers = [];
    let now = 1000000;
    const listeners = {};
    const loc = { origin: ORIGIN, pathname: '/', search: search || '' };
    let hrefSet = null;
    Object.defineProperty(loc, 'href', { get() { return ORIGIN + loc.pathname + loc.search; }, set(v) { hrefSet = v; calls.push(['href', v]); } });
    const w = {
        location: loc,
        document: { title: 't', readyState: opt.loading ? 'loading' : 'complete',
            querySelector: (sel) => (opt.adminOpen && sel === '#unified-admin-modal .unified-admin-close') ? { click() { calls.push(['closeAdmin']); } } : null,
            getElementById: (id) => (id === 'unified-admin-modal' ? (w.__modal || null) : null) },
        history: { replaceState(s, t, u) { calls.push(['replace', u]); const q = u.indexOf('?'); loc.search = q >= 0 ? u.slice(q) : ''; } },
        localStorage: { getItem(k) { return k === 'seagnal_admin_mode' && opt.admin ? 'true' : null; } },
        navigator: { serviceWorker: { addEventListener(t, f) { listeners[t] = f; }, startMessages() { calls.push(['startMessages']); } } },
        console: { warn() {}, log() {} },
        URL, URLSearchParams,
        Date: { now: () => now },
        setTimeout(f, ms) { timers.push(f); },
    };
    const fns = {
        openReportModal: () => calls.push(['openReportModal']),
        checkForPushPopup: () => calls.push(['checkForPushPopup', loc.search]),
        switchMainTab: (t) => calls.push(['switchMainTab', t]),
        showUnifiedAdminModal: (t) => calls.push(['showUnifiedAdminModal', t]),
        NariyaChat: { openFromUrl: () => calls.push(['openFromUrl', loc.search]) },
        SeagnalAssistantDeeplink: { run: () => calls.push(['assistantRun', loc.search]) },
    };
    (opt.missing || []).forEach((k) => { delete fns[k]; });
    if (!opt.lateFns) Object.assign(w, fns);
    w.window = w;
    vm.runInNewContext(SRC, Object.assign(w, { window: w }));
    return {
        w, calls, listeners,
        get href() { return hrefSet; },
        tick(ms) { now += ms; },
        addFns() { Object.assign(w, fns); },
        runTimers() { const t = timers.splice(0); t.forEach((f) => f()); },
        open: (u) => w.SeagnalPushOpen.open(u),
        names: () => calls.map((c) => c[0]),
    };
}

console.log('\n[1] 알림 주소 → 화면 (앱이 켜져 있을 때 — 다시 불러오지 않는다)');
{
    let p = page('');
    ok('① 관리자와 대화 → 대화창만 연다', p.open(ORIGIN + '/?popup=admin_chat') === true && p.names().join() === 'startMessages,openReportModal' && p.href === null, p.calls);
    p = page('');
    p.open(ORIGIN + '/?popup=ai_chat&rid=r1');
    ok('② AI 챗봇 답변 → 특보 탭으로 옮긴 뒤(챗봇 단추가 있는 탭) 주소를 바꾸고 챗봇이 그 답변을 복원', p.names().join() === 'startMessages,replace,switchMainTab,openFromUrl' && p.calls[2][1] === 'weather-alert-section' && p.calls[3][1] === '?popup=ai_chat&rid=r1' && p.href === null, p.calls);
    p = page('', { adminOpen: true });
    p.open(ORIGIN + '/?popup=ai_chat&rid=r1');
    ok('②-1 관리자 센터가 열려 있으면 먼저 닫고 특보 탭 → 챗봇(챗봇이 관리자 센터 뒤에 숨지 않는다)', p.names().join() === 'startMessages,replace,closeAdmin,switchMainTab,openFromUrl', p.calls);
    p = page('', { adminOpen: true });
    p.open(ORIGIN + '/?popup=admin_chat');
    ok('②-2 관리자와 대화·특보 등 다른 알림은 관리자 센터를 닫지 않는다', !p.names().includes('closeAdmin'), p.calls);
    p = page('');
    p.open(ORIGIN + '/?tab=weather-alert-section&popup=true&alertType=' + encodeURIComponent('풍랑주의보') + '&status=publish&zones=x');
    ok('③ 특보 → 특보 팝업 함수가 그 주소를 읽는다', p.calls.some((c) => c[0] === 'checkForPushPopup' && /alertType=/.test(c[1])) && p.href === null, p.calls);
    p = page('');
    p.open(ORIGIN + '/?tab=weather-alert-section&status=escalation&zones=a');
    ok('④ 격상 가능성 → 같은 특보 팝업 함수(그 해역 카드)', p.calls.some((c) => c[0] === 'checkForPushPopup' && /status=escalation/.test(c[1])) && p.href === null, p.calls);
    p = page('');
    p.open('/?assistant=ocean&layer=typhoon');
    ok('⑤ 태풍(상대 주소) → 해양지도 태풍 화면', p.calls.some((c) => c[0] === 'assistantRun' && /layer=typhoon/.test(c[1])) && p.href === null, p.calls);
    p = page('');
    p.open(ORIGIN + '/?tab=weather-alert-section&popup=true');
    ok('⑥ 관리자 직접 발송(특보 종류 없음) → 특보 탭', p.calls.some((c) => c[0] === 'switchMainTab' && c[1] === 'weather-alert-section') && !p.names().includes('checkForPushPopup') && p.href === null, p.calls);
    p = page('');
    p.open(ORIGIN + '/?tab=weather-alert-section');
    ok('⑦ 위치 기반 특보 → 특보 탭', p.calls.some((c) => c[0] === 'switchMainTab' && c[1] === 'weather-alert-section'), p.calls);
    p = page('', { admin: true });
    p.open(ORIGIN + '/?tab=admin');
    ok('⑧ 관리자용 알림(관리자 모드) → 관리자 센터 첫 화면', p.names().includes('showUnifiedAdminModal') && p.href === null, p.calls);
    p = page('');
    ok('⑨ 관리자 모드가 아니면 ?tab=admin 이어도 관리자 센터를 열지 않는다(다시 불러오지도 않는다)', p.open(ORIGIN + '/?tab=admin') === true && !p.names().includes('showUnifiedAdminModal') && p.href === null, p.calls);
    p = page('');
    ok('⑩ 주소에 표시가 없음(/) → 앱만 앞으로(아무것도 안 연다)', p.open(ORIGIN + '/') === true && p.href === null && p.calls.length === 1, p.calls);
    p = page('');
    p.open(ORIGIN + '/?something=else');
    ok('⑪ 모르는 주소 → 종전처럼 그 주소로 이동', p.href === ORIGIN + '/?something=else', p.href);
    p = page('', { missing: ['openReportModal'] });
    p.open(ORIGIN + '/?popup=admin_chat');
    ok('⑫ 열 함수가 아직 없다 → 그 주소로 이동(아무것도 안 열리는 것보다 낫다)', p.href === ORIGIN + '/?popup=admin_chat', p.href);
    p = page('');
    ok('⑬ 다른 사이트 주소 → 아무것도 안 하고 false(다른 곳으로 보내지 않는다)', p.open('https://evil.example/?popup=admin_chat') === false && p.href === null && p.calls.length === 1, p.calls);
}

console.log('\n[2] 같은 알림이 두 길로 와도 한 번만 (안드로이드 새 판: 앱 화면 쪽 + 앱 본체)');
{
    const p = page('');
    p.open(ORIGIN + '/?popup=admin_chat'); p.tick(500); p.open(ORIGIN + '/?popup=admin_chat');
    ok('⑭ 3초 안 같은 주소 두 번 → 한 번만 연다', p.calls.filter((c) => c[0] === 'openReportModal').length === 1, p.calls);
    p.tick(3000); p.open(ORIGIN + '/?popup=admin_chat');
    ok('⑮ 3초가 지나면 다시 연다(다음 알림)', p.calls.filter((c) => c[0] === 'openReportModal').length === 2, p.calls);
    const q = page('');
    q.open(ORIGIN + '/?popup=ai_chat&rid=a'); q.open(ORIGIN + '/?popup=ai_chat&rid=b');
    ok('⑯ 다른 알림(주소가 다름)은 곧바로 이어 와도 둘 다 연다', q.calls.filter((c) => c[0] === 'openFromUrl').length === 2, q.calls);
    const r = page('');
    r.open('/?assistant=ocean&layer=typhoon'); r.open(ORIGIN + '/?assistant=ocean&layer=typhoon');
    ok('⑰ 상대·절대 주소로 같은 알림이 와도 한 번(앱 화면 쪽은 상대, 앱 본체는 절대)', r.calls.filter((c) => c[0] === 'assistantRun').length === 1, r.calls);
}

console.log('\n[3] 아이폰 — 서비스 워커가 보낸 「이 화면을 열어라」를 받는다');
{
    const p = page('');
    let reply = null;
    p.listeners.message({ data: { type: 'seagnal-push-open', url: ORIGIN + '/?popup=admin_chat' }, ports: [{ postMessage(v) { reply = v; } }] });
    ok('⑱ 받으면 그 화면을 열고 서비스 워커에 ok:true 로 답한다', p.names().includes('openReportModal') && reply && reply.ok === true, [p.calls, reply]);
    reply = null;
    p.listeners.message({ data: { type: 'other', url: '/?popup=admin_chat' }, ports: [{ postMessage(v) { reply = v; } }] });
    ok('⑲ 다른 종류의 메시지는 무시(답도 안 한다)', reply === null);
    reply = null;
    p.listeners.message({ data: { type: 'seagnal-push-open', url: 'https://evil.example/' }, ports: [{ postMessage(v) { reply = v; } }] });
    ok('⑳ 다른 사이트 주소면 ok:false 로 답한다(서비스 워커가 종전대로 처리)', reply && reply.ok === false, reply);
    ok('메시지 받기를 바로 시작한다(startMessages)', p.names()[0] === 'startMessages');
    const q = page('');
    const order = [];
    q.w.openReportModal = () => { order.push('open'); throw new Error('열다 실패'); };
    let r2 = null;
    q.listeners.message({ data: { type: 'seagnal-push-open', url: ORIGIN + '/?popup=admin_chat' }, ports: [{ postMessage(v) { order.push('reply'); r2 = v; } }] });
    ok('㊲ 답을 먼저 보내고 연다 — 열기가 늦거나 실패해도 서비스 워커가 다시 불러오지 않는다(D-3)', order.join() === 'reply,open' && r2 && r2.ok === true, order);
}

console.log('\n[4] 앱이 꺼져 있다가 알림으로 열렸을 때 — 종전엔 아무도 안 읽던 탭 주소');
{
    let p = page('?tab=admin', { admin: true, lateFns: true });
    ok('㉑ 화면 준비 전에는 기다린다', !p.names().includes('showUnifiedAdminModal'));
    p.addFns(); p.runTimers();
    ok('㉒ 준비되면 관리자 센터를 연다(관리자 모드)', p.names().includes('showUnifiedAdminModal'), p.calls);
    p = page('?tab=weather-alert-section&popup=true');
    ok('㉓ 관리자 직접 발송 주소로 열림 → 특보 탭', p.calls.some((c) => c[0] === 'switchMainTab' && c[1] === 'weather-alert-section'), p.calls);
    p = page('?tab=weather-alert-section&popup=true&alertType=x&status=publish');
    ok('㉔ 특보 주소(특보 종류 있음)는 손대지 않는다(fix_popup_logic.js 몫)', !p.names().includes('switchMainTab'), p.calls);
    p = page('?tab=weather-alert-section&status=escalation&zones=a');
    ok('㉕ 격상 주소도 손대지 않는다', !p.names().includes('switchMainTab'), p.calls);
    p = page('?tab=admin');
    ok('㉖ 관리자 모드가 아니면 관리자 센터를 열지 않는다', !p.names().includes('showUnifiedAdminModal'), p.calls);
    p = page('?tab=admin', { admin: true, lateFns: true });
    for (let i = 0; i < 60; i++) p.runTimers();
    p.addFns(); p.runTimers();
    ok('㉗ 끝내 준비가 안 되면(약 10초) 포기 — 첫 화면 그대로(종전과 같다)', !p.names().includes('showUnifiedAdminModal'), p.calls);
}

console.log('\n[4-2] 관리자 알림 → 관리자 센터 안의 그 화면·방까지 (주소의 &admin=<화면 열쇠> · 2026-12-14)');
{
    /** 가짜 관리자 센터. have: { 선택자: [{text}] } — 그 단추들이 화면에 있다. 누른 단추는 clicks 에 남는다. */
    const fakeModal = (have) => {
        const m = { have, clicks: [] };
        m.on = {}; m.addEventListener = (t, f) => { m.on[t] = f; };   // 사람이 만짐(pointerdown·touchstart) 감시
        m.querySelectorAll = (sel) => (m.have[sel] || []).map((e) => ({ textContent: e.text || '', click() { m.clicks.push(sel + (e.text ? '|' + e.text : '')); } }));
        return m;
    };
    /** 관리자 센터를 열면 그 가짜 모달이 화면에 붙도록 한다. */
    const withModal = (p, m) => { p.w.showUnifiedAdminModal = (t) => { p.calls.push(['showUnifiedAdminModal', t]); p.w.__modal = m; }; };
    const AIB = '#ai-subtab-bar button[data-aisub="chatbot"]', VS = '#nryaVswitch button[data-view="admin"]', ROOM = '#nryaSubtabs .nrya-subtab';
    const rooms = [{ text: '⚠수치검증0' }, { text: '자동반영2' }, { text: '개정검토 1' }, { text: '원문신선도3' }, { text: '원문결손5' }];

    let p = page('', { admin: true }), m = fakeModal({ [AIB]: [{}], [VS]: [{}], [ROOM]: rooms });
    withModal(p, m);
    p.open(ORIGIN + '/?tab=admin&admin=ai.chatbot.mok');
    ok('㊳ 원문결손 알림 → AI 탭으로 관리자 센터를 연다', p.calls.some((c) => c[0] === 'showUnifiedAdminModal' && c[1] === 'ai') && p.href === null, p.calls);
    for (let i = 0; i < 5; i++) p.runTimers();
    ok('㊴ AI 챗봇 → 관리자 검토 → 「원문결손」 방 단추를 차례로 누른다(이름이 비슷한 원문신선도는 안 누른다)', m.clicks.join() === [AIB, VS, ROOM + '|원문결손5'].join(), m.clicks);

    p = page('', { admin: true }); m = fakeModal({});
    withModal(p, m);
    p.open(ORIGIN + '/?tab=admin&admin=alert.error-list.fail');
    p.runTimers(); p.runTimers();
    ok('㊵ 단추가 아직 안 그려졌으면 기다린다(누르지 않는다)', m.clicks.length === 0 && p.calls.some((c) => c[0] === 'showUnifiedAdminModal' && c[1] === 'alert'), m.clicks);
    m.have['.alert-top-tab[data-tab="error-list"]'] = [{}]; p.runTimers();
    m.have["button[onclick*=\"switchErrorSubTab('fail')\"]"] = [{}];
    for (let i = 0; i < 3; i++) p.runTimers();
    ok('㊶ 그려지면 누른다 — 특보 관리 → 수집 오류 → 수집 실패', m.clicks.join() === ['.alert-top-tab[data-tab="error-list"]', "button[onclick*=\"switchErrorSubTab('fail')\"]"].join(), m.clicks);

    p = page('', { admin: true }); m = fakeModal({});
    withModal(p, m);
    p.open(ORIGIN + '/?tab=admin&admin=maintenance.log');
    for (let i = 0; i < 80; i++) p.runTimers();
    m.have['#maint-subtab-log'] = [{}];
    for (let i = 0; i < 5; i++) p.runTimers();
    ok('㊷ 15초(0.2초 × 75) 안에 안 그려지면 그만둔다 — 한참 뒤 갑자기 누르지 않는다', m.clicks.length === 0, m.clicks);

    p = page('', { admin: true }); m = fakeModal({ [AIB]: [{}] });
    withModal(p, m);
    p.open(ORIGIN + '/?tab=admin&admin=ai.chatbot.amend');
    p.runTimers();
    p.w.__modal = null;   // 사람이 관리자 센터를 닫았다
    m.have[VS] = [{}]; m.have[ROOM] = rooms;
    for (let i = 0; i < 5; i++) p.runTimers();
    ok('㊸ 도중에 관리자 센터가 닫히면 그만둔다', m.clicks.join() === AIB, m.clicks);

    p = page('', { admin: true }); m = fakeModal({ '#maint-subtab-log': [{}] });
    withModal(p, m);
    p.open(ORIGIN + '/?tab=admin&admin=storage');
    for (let i = 0; i < 3; i++) p.runTimers();
    ok('㊹ 작은 탭이 없는 화면(저장소) → 큰 탭만 연다', p.calls.some((c) => c[0] === 'showUnifiedAdminModal' && c[1] === 'storage') && m.clicks.length === 0, p.calls);

    p = page('', { admin: true });
    p.open(ORIGIN + '/?tab=admin&admin=nope');
    p.tick(5000);
    p.open(ORIGIN + '/?tab=admin&admin=ai.chat%22%5D%20x');
    const adm = p.calls.filter((c) => c[0] === 'showUnifiedAdminModal');
    ok('㊺ 모르는 열쇠·이상한 글자 → 종전처럼 관리자 센터 첫 화면(인자 없이)', adm.length === 2 && adm.every((c) => c[1] === undefined), adm);

    p = page('', {}); m = fakeModal({ [AIB]: [{}] });
    withModal(p, m);
    p.open(ORIGIN + '/?tab=admin&admin=ai.chatbot.mok');
    p.runTimers();
    ok('㊻ 관리자 모드가 아니면 아무것도 열지 않는다', !p.names().includes('showUnifiedAdminModal') && m.clicks.length === 0, p.calls);

    p = page('?tab=admin&admin=maintenance.data', { admin: true, lateFns: true }); m = fakeModal({ '#maint-subtab-data': [{}] });
    p.runTimers();
    p.addFns(); withModal(p, m);
    for (let i = 0; i < 3; i++) p.runTimers();
    ok('㊼ 앱이 꺼져 있다 알림으로 열려도 그 화면까지 연다(점검 → 데이터 수집현황)', p.calls.some((c) => c[0] === 'showUnifiedAdminModal' && c[1] === 'maintenance') && m.clicks.join() === '#maint-subtab-data', [p.calls, m.clicks]);

    // ── 독립 검토 2026-12-14 반영 3건 ──
    p = page('', { admin: true }); m = fakeModal({ [AIB]: [{}], [VS]: [{}], [ROOM]: rooms });
    withModal(p, m);
    p.w.getStoredAdminToken = () => null; p.w.showUnifiedLoginModal = (mode) => p.calls.push(['login', mode]);
    p.open(ORIGIN + '/?tab=admin&admin=ai.chatbot.mok');
    for (let i = 0; i < 5; i++) p.runTimers();
    ok('(51) 관리자 모드인데 서버 열쇠(로그인)가 없으면 관리자 센터 대신 로그인 창을 띄운다', p.calls.some((c) => c[0] === 'login' && c[1] === 'alert') && !p.names().includes('showUnifiedAdminModal') && m.clicks.length === 0 && p.href === null, p.calls);
    p = page('', { admin: true }); m = fakeModal({ '#maint-subtab-log': [{}] });
    withModal(p, m);
    p.w.getStoredAdminToken = () => 'T'; p.w.showUnifiedLoginModal = (mode) => p.calls.push(['login', mode]);
    p.open(ORIGIN + '/?tab=admin&admin=maintenance.log');
    for (let i = 0; i < 3; i++) p.runTimers();
    ok('(52) 서버 열쇠가 있으면 종전대로 그 화면까지 연다(로그인 창 없음)', !p.names().includes('login') && m.clicks.join() === '#maint-subtab-log', p.calls);

    p = page('', { admin: true }); m = fakeModal({});
    withModal(p, m);
    p.open(ORIGIN + '/?tab=admin&admin=maintenance.log');
    p.runTimers();
    m.on.pointerdown();   // 사람이 관리자 센터를 직접 눌렀다(다른 탭으로 감)
    m.have['#maint-subtab-log'] = [{}];
    for (let i = 0; i < 5; i++) p.runTimers();
    ok('(53) 기다리는 사이 사람이 관리자 센터를 만지면 그 뒤로는 대신 누르지 않는다', typeof m.on.touchstart === 'function' && m.clicks.length === 0, m.clicks);

    p = page('', { admin: true });
    p.open(ORIGIN + '/?tab=admin&admin=constructor');
    ok('(54) Object 에 원래 있는 이름(constructor)은 화면 열쇠가 아니다 → 첫 화면(인자 없이)', p.calls.filter((c) => c[0] === 'showUnifiedAdminModal').every((c) => c[1] === undefined) && p.w.SeagnalPushOpen.adminPlan('constructor') === null
        && JSON.stringify(p.w.SeagnalPushOpen.adminPlan('ai.chatbot.constructor')) === JSON.stringify({ main: 'ai', steps: [{ sel: AIB }] }), p.calls);

    const P = p.w.SeagnalPushOpen.adminPlan;
    ok('㊽ 화면 열쇠 해석 — 대화·신고 → 댓글 신고 / 모르는 방은 AI 챗봇까지만', JSON.stringify(P('report.comment')) === JSON.stringify({ main: 'report', steps: [{ sel: '#report-subtab-comment' }] }) && P('ai.chatbot.xx').steps.length === 1 && P('') === null && P('zone-editor') === null);

    // 선택자가 실제 화면 코드와 맞는가(화면 단추 모양을 바꾸면 여기서 걸린다)
    const adminJs = read('client/js/admin/admin.js'), reportJs = read('client/js/admin/admin_report.js'), aiJs = read('client/js/ai-chat/ai_chat.js');
    ok('㊾ 선택자 ↔ 관리자 센터 원본: 특보 관리 상위 탭·수집 오류 작은 탭·AI 작은 탭·점검 작은 탭·대화·신고 작은 탭',
        /class="alert-top-tab" data-tab="\$\{t\.id\}"/.test(adminJs) && ['bulletin-watch', 'error-log', 'error-list'].every((id) => adminJs.includes("id: '" + id + "'"))
        && /onclick="switchErrorSubTab\('\$\{key\}'\)"/.test(adminJs) && ["tabBtn('review'", "tabBtn('fail'", "tabBtn('dmdw'"].every((x) => adminJs.includes(x))
        && adminJs.includes('<div id="ai-subtab-bar"') && adminJs.includes("'<button data-aisub=\"' + id + '\"")
        && ['maint-subtab-data', 'maint-subtab-log'].every((id) => adminJs.includes('id="' + id + '"'))
        && reportJs.includes('id="report-subtab-comment"'));
    ok('㊿ 선택자 ↔ AI 챗봇 원본: 관리자 검토 단추·방 단추·방 이름 4개',
        aiJs.includes('id="nryaVswitch"') && aiJs.includes('data-view="admin"') && aiJs.includes('id="nryaSubtabs"') && aiJs.includes("b.className = 'nrya-subtab'")
        && ['자동반영', '개정검토', '원문신선도', '원문결손'].every((k) => new RegExp("ADMIN_ORDER = \\[[^\\]]*'" + k + "'").test(aiJs)));
}

console.log('\n[5] 아이폰 서비스 워커(sw.js notificationclick)');
{
    const sw = read('client/sw.js');
    const a = sw.indexOf('const PUSH_OPEN_REPLY_MS'), b = sw.indexOf('\n});', sw.indexOf("self.addEventListener('notificationclick'")) + 4;
    const body = sw.slice(a, b);
    /** 가짜 서비스 워커 환경에서 알림 누름 하나를 돌린다. clientsList: 열린 창들 */
    async function click(clientsList, url) {
        const log = [];
        let handler = null, waited = null;
        const timers = [];
        const ctx = {
            self: { addEventListener(t, f) { if (t === 'notificationclick') handler = f; } },
            clients: { matchAll: async () => clientsList, openWindow: async (u) => { log.push(['openWindow', u]); } },
            MessageChannel: class { constructor() { const p1 = {}; this.port1 = p1; this.port2 = { postMessage(v) { if (p1.onmessage) p1.onmessage({ data: v }); } }; } },
            setTimeout(f) { timers.push(f); },
            console: { warn() {} },
            Promise,
        };
        vm.runInNewContext(body, ctx);
        handler({ notification: { close() { log.push(['close']); }, data: { url } }, waitUntil(p) { waited = p; } });
        await new Promise((r) => setImmediate(r));
        timers.splice(0).forEach((f) => f());
        await waited;
        return log;
    }
    function client(replyOk, log) {
        return {
            focused: true,
            focus: async function () { log.push(['focus']); return this; },
            postMessage(msg, ports) { log.push(['post', msg.url]); if (replyOk !== null) ports[0].postMessage({ ok: replyOk }); },
            navigate: async function (u) { log.push(['navigate', u]); return this; },
        };
    }
    (async () => {
        let l = []; let log = await click([client(true, l)], ORIGIN + '/?popup=ai_chat&rid=1');
        ok('㉘ 창이 있고 답(ok)이 오면 → 앞으로 가져오고 메시지만, 다시 불러오지 않는다', l.some((x) => x[0] === 'focus') && l.some((x) => x[0] === 'post') && !l.some((x) => x[0] === 'navigate'), l);
        l = []; log = await click([client(null, l)], ORIGIN + '/?popup=ai_chat&rid=1');
        ok('㉙ 창이 답을 안 하면(받는 코드가 없는 옛 화면) → 종전처럼 주소로 이동', l.some((x) => x[0] === 'navigate'), l);
        l = []; log = await click([client(false, l)], 'https://evil.example/');
        ok('㉚ 창이 못 한다(ok:false)고 답하면 → 종전처럼 주소로 이동', l.some((x) => x[0] === 'navigate'), l);
        log = await click([], ORIGIN + '/?popup=admin_chat');
        ok('㉛ 열린 창이 없으면(앱이 꺼져 있음) → 종전처럼 새로 연다', log.some((x) => x[0] === 'openWindow' && x[1] === ORIGIN + '/?popup=admin_chat'), log);
        const l1 = [], l2 = [];
        const bg = client(true, l1); bg.focused = false; bg.visibilityState = 'hidden';
        const fg = client(true, l2); fg.focused = true;
        await click([bg, fg], ORIGIN + '/?popup=admin_chat');
        ok('㉜ 창이 여럿이면 앞에 보이는 창에 보낸다', l2.some((x) => x[0] === 'post') && !l1.some((x) => x[0] === 'post'), [l1, l2]);
        ok('답 기다림은 3초 — 없으면 옛 화면에서 아무 일도 안 일어난다(설계 §5)', /const PUSH_OPEN_REPLY_MS = 3000;/.test(sw) && !/return client\.navigate\(targetUrl\)\.then\(client => client\.focus\(\)\);\s*\n\s*}\s*\n\s*}/.test(sw));

        console.log('\n[6] 연결');
        const html = read('client/index2.html');
        const iPo = html.indexOf('js/push/push_open.js'), iFix = html.indexOf('fix_popup_logic.js'), iWg = html.indexOf('js/push/web_push_general.js');
        ok('index2.html — push_open.js 를 fix_popup_logic.js·web_push_general.js 다음에 부른다', iPo > iFix && iPo > iWg && iFix > 0, [iFix, iWg, iPo]);
        const cap = read('client/capacitor-plugins.js');
        ok('안드로이드 앱 화면 쪽 — 누름을 push_open 에 맡기고 주소를 직접 바꾸지 않는다', /SeagnalPushOpen\.open\(data\.url\)/.test(cap) && !/window\.history\.replaceState\(null, '', data\.url\)/.test(cap));
        const ma = read('android/app/src/main/java/com/seagnal/app/MainActivity.java');
        ok('앱 본체 — 켜져 있으면(onNewIntent) loadUrl 대신 push_open 을 부른다', /handleNotificationDeepLink\(intent, true\)/.test(ma) && /if \(warm\) \{[\s\S]{0,400}SeagnalPushOpen\.open\(u\)[\s\S]{0,300}evaluateJavascript\(js, null\)[\s\S]{0,200}return;/.test(ma));
        ok('앱 본체 — 꺼져 있다 열리면(onStart) 종전처럼 loadUrl', /handleNotificationDeepLink\(getIntent\(\), false\)/.test(ma) && /webView\.loadUrl\(target\)/.test(ma));
        ok('앱 본체 — 상대 주소(서버 태풍 푸시)에 서버 주소를 붙인다(종전엔 무시돼 첫 화면)', /url\.startsWith\("\/"\)[\s\S]{0,200}getServerUrl\(\)/.test(ma));
        ok('앱 본체 — 주소를 JSONObject.quote 로 감싸 자바스크립트에 넣는다', /JSONObject\.quote\(target\)/.test(ma) && /import org\.json\.JSONObject;/.test(ma));
        const ln = read('android/app/src/main/java/com/seagnal/app/locationalert/LocationAlertNotifier.java');
        ok('위치 기반 특보 알림 → 특보 탭 주소를 싣는다', /notify\(ctx, title, body, id, ALERT_TAB_URL\)/.test(ln) && /ALERT_TAB_URL = "\/\?tab=weather-alert-section"/.test(ln));
        const ad = read('client/js/assistant/assistant_deeplink.js'), ac = read('client/js/ai-chat/ai_chat.js');
        ok('태풍 주소 처리·AI 챗봇이 「주소를 다시 읽어 여는 함수」를 내보낸다', /window\.SeagnalAssistantDeeplink = \{ run: start \}/.test(ad) && /openFromUrl: function \(\) \{[\s\S]{0,300}checkAnswerDeepLink\(\);/.test(ac));
        ok('㉝ AI 답변 — 답을 기다리는 질문이 있으면 창만 연다(보관 답변을 또 붙여 두 번 보이지 않게, D-2)', /openFromUrl: function \(\) \{\s*if \(chatPending > 0\) \{[\s\S]{0,200}openChat\(\);\s*return;/.test(ac));
        ok('㉞ 안드로이드 1.3.0 이하 앱 → 종전 동작 그대로(본체가 다시 불러오므로 AI 답변 1회용 보관을 먼저 쓰면 안 된다, D-1)', /build >= 18 && window\.SeagnalPushOpen[\s\S]{0,120}SeagnalPushOpen\.open\(data\.url\);[\s\S]{0,40}else \{\s*legacyPushTap\(data\.url\);/.test(cap) && /const legacyPushTap = \(url\) => \{[\s\S]{0,900}popup'\) === 'admin_chat'[\s\S]{0,400}checkForPushPopup[\s\S]{0,200}window\.location\.href = url;/.test(cap));
        ok('㉟ 앱 판 번호를 못 읽으면 옛 판으로 본다(0)', /parseInt\(i && i\.build, 10\) \|\| 0\)\.catch\([\s\S]{0,120}return 0;/.test(cap));
        ok('㊱ JS 로컬 알림(위치 기반 태풍·옛 경로)도 push_open 으로(D-5)', /localNotificationActionPerformed[\s\S]{0,700}SeagnalPushOpen\.open\(url\); return;/.test(cap));
        ok('앱 버전 18 (1.3.1)', /versionCode 18\b/.test(read('android/app/build.gradle')));

        console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
        process.exit(fail ? 1 : 0);
    })().catch((e) => { console.log('  ❌ 시험 실행 오류 ' + (e && e.stack)); console.log(`\n결과: ${pass} PASS / ${fail + 1} FAIL`); process.exit(1); });
}
