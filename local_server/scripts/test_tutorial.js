/**
 * test_tutorial.js — 첫 실행 튜토리얼(client/js/onboarding/tutorial_*.js)의 뼈대를 고정한다.
 * 실행: node local_server/scripts/test_tutorial.js
 *
 * 무엇을 보나(설계: client/js/onboarding/tutorial.design.md):
 *  [1] 숨은 진입 — 「해양종합정보」 탭을 5초 안에 10번 눌러야만 열린다(9번·느린 10번은 안 열린다 · index2 가 아니면 아예 없다)
 *  [2] 진행 — 다음·이전·건너뛰기·닫기·이어서(그 묶음의 첫 단계부터)·끝까지 마치면 다시 묻지 않음 · 닫을 때 모든 단계의 되돌리기
 *  [3] 단계 표 — 단계 이름이 겹치지 않고, 갈림길(goto)이 가리키는 단계가 실제로 있다
 *  [4] 관심해역 저장 손잡이 — 앱이 모르는 구역 이름만 넘어오면 아무것도 바꾸지 않는다(모든 구역이 꺼지는 사고 방지)
 *  [5] 정보 창 예시 값 — 예시 중에는 서버에 묻는 줄보다 앞에서 돌아간다 · 페이지 로드 순서
 *  [6] 알림 허용 흐름 — 닫기 전 붙잡기 · 첫 실행 스위치 꺼짐 · 관심해역 저장 뒤 알림 대상
 *  [8] 아이폰·아이패드 홈 화면 앱 — 웹 푸시 손잡이(webPushPerm): 서버 스위치·권한·등록 표시에 따른 ② 유무, 누른 자리에서 묻기, 등록 실패 문구, 테스트 알림 주소
 *  [7] ② 특보 알림 · 테스트 알림 · 전에 골라 둔 관심해역 — 가짜 앱(알림 손잡이·관심해역 설정·서버)을 꽂고 단추를 눌러 단계 이동·서버 요청·다시 해 보기를 본다(설계 §19)
 * 시각에 기대지 않는다 — 시계는 시험이 직접 돌린다(clock).
 * 실제 화면에서의 통과 여부(지도·메뉴·정보 창)는 이 시험이 보지 않는다 — 설계 문서 §7 의 화면 시험 기록을 본다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function check(name, cond, extra) {
    if (cond) { pass++; console.log(`  ✅ ${name}`); }
    else { fail++; console.log(`  ❌ ${name} ${extra === undefined ? '' : JSON.stringify(extra)}`); }
}

/** 아주 작은 가짜 화면 — 엔진이 쓰는 것만 흉내 낸다. */
function makeWorld(page) {
    let clock = 1000000;
    const store = {};
    const listeners = [];
    const mkEl = tag => {
        const el = {
            tagName: tag, style: {}, children: [], className: '', innerHTML: '', id: '', offsetHeight: 100, isConnected: true,
            appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
            remove() { this.removed = true; },
            setAttribute() {}, getAttribute() { return null; }, addEventListener(t, fn, cap) { (this.ls = this.ls || []).push({ t, fn, cap }); }, removeEventListener() {},
            querySelector() { return null; }, querySelectorAll() { return []; },
            getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }; }
        };
        return el;
    };
    const document = {
        head: mkEl('head'), body: mkEl('body'), documentElement: mkEl('html'),
        createElement: mkEl, getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; },
        addEventListener(type, fn) { listeners.push({ type, fn }); }, removeEventListener() {}
    };
    const window = {
        __SEAGNAL_PAGE: page, innerWidth: 390, innerHeight: 844,
        PopupStack: { ids: [], push(id) { this.ids.push(id); }, remove(id) { this.ids = this.ids.filter(x => x !== id); } },
        addEventListener() {}, dispatchEvent() {}
    };
    const ctx = {
        window, document, console: { warn() {}, log() {} },
        localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
        requestAnimationFrame() { return 0; }, cancelAnimationFrame() {}, getComputedStyle() { return { paddingTop: '0', paddingBottom: '0' }; },
        setTimeout() { return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
        Promise, JSON, Math, Object, Array, String, Number, Error, isFinite, parseFloat, encodeURIComponent,
        Date: { now: () => clock }
    };
    window.localStorage = ctx.localStorage;
    vm.createContext(ctx);
    return {
        ctx, window, store,
        load: f => vm.runInContext(read(f), ctx, { filename: f }),
        tick: ms => { clock += ms; },
        tapTab: () => listeners.filter(l => l.type === 'click').forEach(l => l.fn({ target: { closest: s => (s.indexOf('ocean-map-section') >= 0 ? {} : null) } })),
        tapElse: () => listeners.filter(l => l.type === 'click').forEach(l => l.fn({ target: { closest: () => null } }))
    };
}
/** 엔진의 단계 넘기기는 Promise 뒤에 그려진다 — 그만큼 기다린다. */
const settle = () => new Promise(r => setImmediate(r));

(async () => {
    console.log('[1] 숨은 진입은 지웠다(사용자 2026-12-13 「지우자.」)');
    {
        const w = makeWorld('index2'); w.load('client/js/onboarding/tutorial_core.js');
        const T = w.window.SeagnalTutorial;
        T.add([{ id: 'a', full: true, render() {} }]);
        for (let i = 0; i < 12; i++) { w.tapTab(); w.tick(100); }
        check('「해양종합정보」 탭을 5초 안에 12번 눌러도 안 열린다', !T.isActive());
        for (let i = 0; i < 20; i++) { w.tapElse(); }
        check('다른 곳을 눌러도 안 열린다', !T.isActive());
        const w3 = makeWorld('index1'); w3.load('client/js/onboarding/tutorial_core.js');
        check('index2 가 아니면 튜토리얼 자체가 없다', w3.window.SeagnalTutorial === undefined);
    }

    console.log('[2] 진행 — 다음·이전·건너뛰기·이어서·되돌리기');
    {
        const w = makeWorld('index2'); w.load('client/js/onboarding/tutorial_core.js');
        const T = w.window.SeagnalTutorial;
        const restored = [];
        const mk = (id, extra) => Object.assign({ id, full: true, render() {}, restore() { restored.push(id); } }, extra || {});
        T.add([mk('welcome'), mk('resume', { skipOnPrev: true, noSave: true }), mk('z1', { group: 'zone' }), mk('z2', { group: 'zone' }),
            mk('t0', { group: 'tide' }), mk('t1', { group: 'tide', noResume: true }), mk('t2', { group: 'tide' }), mk('done'), mk('ask')]);
        T.start({ fresh: true }); await settle();
        check('처음부터 — 첫 단계', T.current() === 'welcome');
        T.goto('z1'); await settle(); T.next(); await settle();
        check('다음', T.current() === 'z2');
        T.prev(); await settle();
        check('이전', T.current() === 'z1');
        T.prev(); await settle();
        check('이전 — 「이어서」 안내는 건너뛴다', T.current() === 'welcome');
        T.goto('t2'); await settle();
        check('어디까지 했는지 저장한다', T.saved().step === 't2' && T.saved().done === false, T.saved());
        T.stop();
        check('닫으면 모든 단계의 되돌리기를 부른다', restored.length === 9, restored.length);
        check('닫아도 어디까지 했는지는 남는다', T.saved().step === 't2' && !T.saved().done);
        check('뒤로가기 목록에서 빠진다', w.window.PopupStack.ids.indexOf('sgt-root') < 0);
        T.start(); await settle();
        check('다시 열면 「이어서」부터', T.current() === 'resume');
        T.stop();
        check('「이어서」 화면에서 닫아도 진행 기록은 그대로(noSave)', T.saved().step === 't2', T.saved());
        let threw = null; try { T.next(); T.prev(); T.goto('done'); } catch (e) { threw = e.message; }
        await settle();
        check('닫힌 뒤 다음·이전·이동을 불러도 아무 일 없다', threw === null && !T.isActive() && T.saved().step === 't2', threw);
        // resumeTo 는 단계에 넘기는 도구 상자(ctx.data)에 담긴다 — render 로 받아 본다
        const w2 = makeWorld('index2'); w2.load('client/js/onboarding/tutorial_core.js');
        const U = w2.window.SeagnalTutorial; let got = null;
        U.add([{ id: 'welcome', full: true, render() {} }, { id: 'resume', full: true, render(root, c) { got = { to: c.data.resumeTo, text: c.resumeText() }; } },
            { id: 't0', group: 'tide', title: '탭 누르기', full: true, render() {} }, { id: 't1', group: 'tide', noResume: true, full: true, render() {} },
            { id: 't2', group: 'tide', title: '스위치 켜기', full: true, render() {} }, { id: 'done', full: true, render() {} }]);
        w2.store.seagnal_tutorial_v1 = JSON.stringify({ step: 't2', done: false });
        U.start(); await settle();
        check('이어서 갈 곳 = 묶음의 첫 단계(t0)', got && got.to === 't0', got);
        check('「지난번엔 여기까지」 글에 묶음·순번·제목', got && got.text === '조석 확인 3/3 — 스위치 켜기', got);
        U.skip(); await settle();
        check('묶음 밖(이어서 화면)에서 건너뛰기 → 마침 화면', U.current() === 'done');
        U.next(); await settle();
        check('마지막에서 다음 → 닫히고 「끝까지 함」으로 남는다', !U.isActive() && U.saved().done === true);
        U.start(); await settle();
        check('끝까지 마친 뒤에는 이어서 묻지 않는다', U.current() === 'welcome');
        // [건너뛰기]는 묶음 단위(사용자 2026-12-13 「묶음단위로 하는게 좋겠어.」) — 다음 묶음의 첫 단계로
        const w5 = makeWorld('index2'); w5.load('client/js/onboarding/tutorial_core.js');
        const K = w5.window.SeagnalTutorial, f = (id, g, o) => Object.assign({ id, group: g, full: true, render() {} }, o || {});
        K.add([f('welcome'), f('z0', 'zone'), f('z1', 'zone'), f('t0', 'tide'), f('t1', 'tide'), f('w0', 'wx', { noResume: true }), f('w1', 'wx'), f('w2', 'wx'), f('done'), f('ask')]);
        K.start({ fresh: true }); await settle(); K.goto('z1'); await settle(); K.skip(); await settle();
        check('관심해역에서 건너뛰기 → 조석 첫 단계', K.current() === 't0', K.current());
        K.goto('t1'); await settle(); K.skip(); await settle();
        check('조석에서 건너뛰기 → 해양기상정보 첫 단계(이어서 못 하는 단계는 넘김)', K.current() === 'w1', K.current());
        K.skip(); await settle();
        check('해양기상정보에서 건너뛰기 → 마침', K.current() === 'done', K.current());
        K.goto('welcome'); await settle(); K.skip(); await settle();
        check('묶음 밖(환영)에서 건너뛰기 → 마침', K.current() === 'done', K.current());
        K.skip(); await settle();
        check('마침에서 건너뛰기 → 닫힘', !K.isActive());
        K.start({ fresh: true, only: 'zone' }); await settle(); K.goto('z0'); await settle(); K.skip(); await settle();
        check('관심해역만 하는 길에서 건너뛰기 → 닫힘(다른 묶음으로 안 감)', !K.isActive());
        U.stop();
    }

    console.log('[3] 단계 표 — 이름·갈림길');
    {
        const w = makeWorld('index2');
        ['tutorial_core', 'tutorial_zone', 'tutorial_steps'].forEach(n => w.load('client/js/onboarding/' + n + '.js'));
        const T = w.window.SeagnalTutorial;
        const src = read('client/js/onboarding/tutorial_zone.js') + read('client/js/onboarding/tutorial_steps.js');
        const ids = (src.match(/\bid: '([a-z0-9-]+)'/g) || []).map(s => s.slice(5, -1));
        const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
        check('단계 이름이 겹치지 않는다', dup.length === 0, dup);
        // 「홈 화면에 추가」 안내(아이폰 사파리) — 일반 웹 푸시 구독이 열리기 전에는 꺼져 있어야 한다
        const H = T._a2hs, IP = v => 'Mozilla/5.0 (iPhone; CPU iPhone OS ' + v + ' like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ';
        const SAF = IP('17_4') + 'Version/17.4 Mobile/15E148 Safari/604.1';
        check('홈 화면 안내 — 켜져 있다(아이폰 웹 푸시 공개, 사용자 2026-12-13 「아이폰도 이제 푸시알림 정상 작동하게 공개하자.」)', H && H.on === true);
        check('홈 화면 안내 대상: 아이폰 사파리(홈 화면 아이콘 아님)', H.should(SAF, false, false) === true);
        check('홈 화면 안내 제외: 이미 홈 화면 아이콘 · 앱 안', H.should(SAF, true, false) === false && H.should(SAF, false, true) === false);
        check('홈 화면 안내 제외: 안드로이드 · PC', H.should('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/125 Mobile Safari/537.36', false, false) === false &&
            H.should('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/125 Safari/537.36', false, false) === false);
        check('홈 화면 안내 제외: 아이폰 크롬 · 카카오톡 안 브라우저', H.should(IP('17_4') + 'CriOS/125.0 Mobile/15E148 Safari/604.1', false, false) === false &&
            H.should(IP('17_4') + 'Mobile/15E148 KAKAOTALK 10.8', false, false) === false);
        check('홈 화면 안내 제외: iOS 16.3(웹 푸시 안 됨) · 포함: 16.4', H.should(IP('16_3') + 'Version/16.3 Mobile/15E148 Safari/604.1', false, false) === false &&
            H.should(IP('16_4') + 'Version/16.4 Mobile/15E148 Safari/604.1', false, false) === true);
        // 아이패드 사파리는 자기를 맥이라고 알린다 — 웹 푸시 쪽 판정(SeagnalWebPush.isIosDevice)이 있으면 그것을 쓰고, 없으면 종전 글자 판정
        const PAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
        const hadWp = w.window.SeagnalWebPush;
        w.window.SeagnalWebPush = undefined;
        check('아이패드 판별 — 같이 쓰는 함수가 없으면 종전 글자 판정(맥 글자는 대상 아님)', H.should(PAD, false, false, 5) === false && H.should(SAF, false, false, 0) === true);
        w.window.SeagnalWebPush = { isIosDevice: (ua, t) => /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && Number(t) > 1) };
        check('아이패드 판별 — 같이 쓰는 함수가 있으면 맥 글자 + 터치 여러 점은 대상, 터치 없는 맥은 아님, 사파리 16.3 은 아님',
            H.should(PAD, false, false, 5) === true && H.should(PAD, false, false, 0) === false && H.should(PAD.replace('17.4', '16.3'), false, false, 5) === false &&
            H.other(PAD.replace('Version/17.4', 'CriOS/125.0'), false, false, 5) === true && H.other(PAD, false, false, 5) === false);
        w.window.SeagnalWebPush = hadWp;
        check('아이폰 사파리 갈림 세 화면(묻기 → 추가 방법 → 홈 화면 아이콘으로 열라)이 관심해역 뒤·조석 앞에 있다',
            T.indexOf('zone-done') < T.indexOf('ios-ask') && T.indexOf('ios-ask') < T.indexOf('ios-a2hs') &&
            T.indexOf('ios-a2hs') < T.indexOf('ios-go') && T.indexOf('ios-go') < T.indexOf('tide-tab'));
        check('「사파리로 열어 주세요」 대상: 아이폰 크롬 · 카카오톡 안 / 제외: 사파리 · 홈 화면 아이콘 · 앱 · 안드로이드',
            H.other(IP('17_4') + 'CriOS/125.0 Mobile/15E148 Safari/604.1', false, false) === true && H.other(IP('17_4') + 'Mobile/15E148 KAKAOTALK 10.8', false, false) === true &&
            H.other(SAF, false, false) === false && H.other(IP('17_4') + 'CriOS/125.0 Mobile/15E148 Safari/604.1', true, false) === false &&
            H.other(IP('17_4') + 'Mobile/15E148 KAKAOTALK 10.8', false, true) === false &&
            H.other('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/125 Mobile Safari/537.36', false, false) === false && T.indexOf('ios-other') > 0);
        check('「사파리로 열어 주세요」 대상: 아이폰 네이버 앱 · 다음 앱',
            H.other(IP('17_4') + 'Mobile/15E148 Safari/604.1 NAVER(inapp; search; 2000; 12.5.3; 15PRO)', false, false) === true &&
            H.other(IP('17_4') + 'Mobile/15E148 DaumApps/9.5.0 DaumDevice/mobile', false, false) === true);
        // 안드로이드 웹 접속자에게 앱을 권하는 화면
        const AND = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/125 Mobile Safari/537.36';
        check('앱 권유 대상: 안드로이드 웹 · 제외: 앱 안 · 아이폰 · PC', T._andApp.should(AND, false) === true && T._andApp.should(AND, true) === false &&
            T._andApp.should(SAF, false) === false && T._andApp.should('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/125 Safari/537.36', false) === false);
        check('앱 권유 화면이 있고 구글 플레이의 우리 앱을 가리킨다', T.indexOf('and-ask') > T.indexOf('zone-done') && T.indexOf('and-ask') < T.indexOf('tide-tab') &&
            T._andApp.url === 'https://play.google.com/store/apps/details?id=com.seagnal.app');
        const missing = ids.filter(id => T.indexOf(id) < 0);
        check('적힌 단계가 모두 등록된다(' + ids.length + '개)', ids.length >= 40 && missing.length === 0, missing);
        const gotos = [...new Set((src.match(/goto\('([a-z0-9-]+)'\)/g) || []).map(s => s.slice(6, -2)))];
        const bad = gotos.filter(id => T.indexOf(id) < 0);
        check('갈림길이 가리키는 단계가 모두 있다(' + gotos.length + '곳)', gotos.length > 0 && bad.length === 0, bad);
        ['welcome', 'resume', 'done'].forEach(id => check('엔진이 찾는 단계 「' + id + '」가 있다', T.indexOf(id) >= 0));
        check('순서: 환영 → 관심해역 → 조석 → 해양기상 → 마침 → 관리자와 대화',
            T.indexOf('welcome') < T.indexOf('zone-find') && T.indexOf('zone-done') < T.indexOf('tide-tab') &&
            T.indexOf('tide-compare') < T.indexOf('wx-menu') && T.indexOf('wx-fav-good') < T.indexOf('done') && T.indexOf('done') < T.indexOf('ask-modal'));
        const steps = read('client/js/onboarding/tutorial_steps.js');
        check('조석·기상 단계는 서버를 직접 부르지 않는다', !/\bfetch\(/.test(steps));
        check('예시 특보를 켠 곳에는 끄는 곳이 있다(되돌리기 포함)', /restore: demoAlertsOff/.test(steps) && /demoAlertsOff\(\); multiOff\(\)/.test(steps));
        check('예시 특보 화면은 「실제 특보가 아닙니다」라고 적는다', (steps.match(/실제 특보가 아닙니다/g) || []).length >= 2);
    }

    console.log('[4] 관심해역 저장 손잡이 — 모르는 이름');
    {
        const w = makeWorld('index2');
        const set = {};
        Object.assign(w.ctx, {
            SEA_REGIONS: { 동해: { subRegions: ['동해남부해상'] }, 제주: { subRegions: ['제주도해상'] } },
            SUB_REGION_ZONES: { 동해남부해상: ['울산앞바다', '경북남부앞바다'], 제주도해상: ['제주도남쪽바깥먼바다'] },
            UserSettings: { set: (k, v) => { set[k] = v; }, save() { set._saved = (set._saved || 0) + 1; }, isVisible: k => set[k] !== false }
        });
        w.load('client/js/onboarding/zone_setup.js');
        const A = w.window.ZoneSetupApi;
        check('손잡이가 있다', !!(A && A.saveZones && A.allZones && A.currentZones));
        check('모르는 이름만 → 저장하지 않는다', A.saveZones(['제주도남서쪽바깥먼바다']) === false && Object.keys(set).length === 0, set);
        check('빈 목록 → 저장하지 않는다', A.saveZones([]) === false && Object.keys(set).length === 0);
        check('처음에는 전부 켜져 있다', A.currentZones().length === 3);
        check('섞여 있으면 아는 이름만 저장', A.saveZones(['제주도남동쪽바깥먼바다', '울산앞바다']) === true && set['울산앞바다'] === true && set['경북남부앞바다'] === false, set);
        check('고른 구역의 부모는 켜고, 고른 것이 없는 바다는 끈다', set['동해'] === true && set['동해남부해상'] === true && set['제주'] === false, set);
        check('저장은 한 번', set._saved === 1);
        const zone = read('client/js/onboarding/tutorial_zone.js');
        check('튜토리얼 지도는 앱이 아는 구역만 그린다', /allZones\(\)/.test(zone) && /\.filter\(function \(f\) \{ return known\[appName/.test(zone));
        check('저장은 손잡이로만 한다(직접 설정을 쓰지 않는다)', !/UserSettings/.test(zone) && /ZoneSetupApi\.saveZones\(names\)/.test(zone));
        check('실제로 저장된 것만 「저장했어요」', /savedZones = ok \? names : \[\]/.test(zone));
    }

    console.log('[5] 정보 창 예시 값 · 로드 순서');
    {
        const s5 = read('client/js/ocean-map/bottom-sheet/ocean_bottom_sheet5.js'), s1 = read('client/js/ocean-map/bottom-sheet/ocean_bottom_sheet1.js');
        const body = s5.slice(s5.indexOf('OS.loadAllForDate = function'));
        const g = body.indexOf('if (OS.demo && typeof OS.renderDemo'), use = body.indexOf("trackUsage('sheet.bottom_sheet')"), fd = body.indexOf('fetchDepth(lat');
        check('예시 중에는 사용량 집계·서버 요청보다 앞에서 돌아간다', g > 0 && g < use && g < fd, { g, use, fd });
        const demo = s5.slice(s5.indexOf('OS.renderDemo = function'));
        check('예시 그리기는 서버를 부르지 않는다', demo.length > 100 && !/fetch|loadWeatherCard|loadVsbyCard|fetchTideForSheet/.test(demo));
        const z = s1.indexOf('if (OS.demo) return;'), zf = s1.indexOf("fetch('/api/ocean/zone-forecasts'");
        check('예시 중에는 예보 범위도 묻지 않는다', z > 0 && z < zf, { z, zf });
        const html = read('client/index2.html');
        const at = n => html.indexOf('js/onboarding/' + n + '.js');
        check('로드 순서: 메뉴·관심해역 설정 → 엔진 → 관심해역 단계 → 조석·기상 단계',
            html.indexOf('js/ocean-map/menu/ocean_menu.js') < at('tutorial_core') && at('zone_setup') < at('tutorial_core') &&
            at('tutorial_core') < at('tutorial_zone') && at('tutorial_zone') < at('tutorial_steps') && at('tutorial_core') > 0);
        const core = read('client/js/onboarding/tutorial_core.js');
        // 2026-12-12: 설정 창의 [튜토리얼 다시하기]·[지도에서 고르기] 두 단추가 더해졌다 — 셋 다 사용자가 눌러야 열린다(클릭 처리기 안)
        const bind = core.slice(core.indexOf('function _bindSettingsBtns'));
        check('엔진은 스스로 열지 않는다 — 엔진 안에서 여는 곳은 설정 창 단추 하나, 클릭 처리기 안(저절로 열기는 tutorial_zone.js 한 곳) · 숨은 진입 코드 없음',
            (core.match(/api\.start\(/g) || []).length === 1 && (bind.match(/api\.start\(/g) || []).length === 1 && bind.indexOf("addEventListener('click'") > 0 &&
            !/TAP_NEED|ocean-map-section/.test(core.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
        check('설정 창에 두 단추가 있다', /id="settings-tutorial-btn"/.test(html) && /id="settings-zone-map-btn"/.test(html));
    }

    console.log('[6] 알림 허용 흐름(설계 §15)');
    {
        // 닫기 전 붙잡기 — 엔진
        const w = makeWorld('index2'); w.load('client/js/onboarding/tutorial_core.js');
        const T = w.window.SeagnalTutorial;
        const mk = (id, extra) => Object.assign({ id, full: true, render() {} }, extra || {});
        T.add([mk('welcome'), mk('hold', { skipOnPrev: true, noSave: true }), mk('done')]);
        let want = 'hold', seen = [];
        T.beforeClose = (ctx, fin) => { seen.push(fin); return want; };
        T.start({ fresh: true, firstRun: true }); await settle();
        T.stop(); await settle();
        check('닫으려 하면 붙잡는 화면으로 간다(닫히지 않는다)', T.isActive() && T.current() === 'hold', T.current());
        check('붙잡은 뒤에도 뒤로가기 목록에 남는다', w.window.PopupStack.ids.indexOf('sgt-root') >= 0);
        T.stop(false, true); await settle();
        check('강제 닫기는 붙잡지 않는다', !T.isActive() && seen.length === 1, seen);
        want = null; T.start({ fresh: true }); await settle(); T.stop(); await settle();
        check('붙잡을 것이 없으면 그대로 닫힌다', !T.isActive());
        want = 'hold'; T.start({ fresh: true }); await settle(); T.stop(true); await settle();
        check('마침으로 닫을 때도 묻고, 마쳤는지를 넘긴다', T.current() === 'hold' && seen[seen.length - 1] === true, seen);
        T.stop(true, true);

        const zone = read('client/js/onboarding/tutorial_zone.js'), cap = read('client/capacitor-plugins.js'), zs = read('client/js/onboarding/zone_setup.js');
        check('첫 실행 스위치는 켜져 있다(사용자 2026-12-13) — 저절로 여는 곳은 첫 실행 판정 안 한 곳뿐', /var FIRST_RUN_ON = true;/.test(zone) && (zone.match(/T\.start\(/g) || []).length === 1 && /if \(_autoRun && !_auBot\) \{\s+_auPending = true;\s+var _auTries/.test(zone));
        check('저절로 열기는 첫 화면·다른 창이 걷히고 조용한 1초 뒤(사용자 2026-12-13 「1초 후 바로」) · 기다리는 중인지 밖에 알린다(설문·공지가 뒤로 미룬다)',
            /if \(_auCalm >= 2\) \{/.test(zone) && /T\.autoPending = function \(\) \{ return _auPending; \};/.test(zone) &&
            /function tutorialBusy\(\)[\s\S]*?T\.autoPending\(\)[\s\S]*?T\.isActive\(\)/.test(read('client/js/engagement/survey_user.js')));
        check('자동 시험 브라우저에서는 저절로 열지 않는다(다른 화면 시험을 덮지 않게) — 시험용 표시가 있으면 연다',
            /_auBot = !!navigator\.webdriver && !localStorage\.getItem\('seagnal_tutorial_auto_test'\);/.test(zone));
        check('저절로 열기는 기기마다 한 번 — 진행 기록·마침·표시가 없을 때만, 열 때 표시를 남긴다',
            /return !sv\.step && !sv\.done && !localStorage\.getItem\(AUTO_KEY\);/.test(zone) && zone.indexOf("localStorage.setItem(AUTO_KEY, '1')") < zone.indexOf('T.start({ fresh: true, firstRun: _firstRun })'));
        check('다른 안내 창·첫 화면이 떠 있으면 기다린다', /getElementById\('splash-screen'\) \|\| !!\(window\.PopupStack && !window\.PopupStack\.isEmpty\(\)\)/.test(zone));
        check('첫 실행 판정은 스위치·설치 앱·처음 온 사람·진행 기록 없음을 모두 본다',
            /return FIRST_RUN_ON && !!\(cap && cap\.isNativePlatform && cap\.isNativePlatform\(\)\) && !isReturning\(\) && !T\.saved\(\)\.step;/.test(zone));
        check('「알림 없이」를 고르면 다시 묻지 않기 표시를 남긴다 — [허용하지 않고 닫기]·[알림 없이 계속하기] 두 곳',
            /a === 'go'\) \{ if \(!ctx\.data\.pushAutoBusy\) pushNoAsk\(\); pushLeave\(ctx\); \}/.test(zone) && /a === 'no'\) \{ pushNoAsk\(\);/.test(zone) && /localStorage\.setItem\('seagnal_push_no_ask_v1', '1'\)/.test(zone));
        check('앱은 그 표시가 있으면 안내 창도 시스템 허용 창도 띄우지 않는다(묻기 전 상태일 때)',
            /if \(permStatus\.receive === 'prompt' && localStorage\.getItem\('seagnal_push_no_ask_v1'\)\) \{[^}]*console\.log[^}]*\} else if \(permStatus\.receive === 'prompt'\) \{/.test(cap));
        const hold = cap.indexOf('holdPushAsk()'), popup = cap.indexOf('showCustomPopup', cap.indexOf('if (!hasAskedBefore) {'));
        check('앱 첫 실행 안내 창보다 앞에서 미룰지 본다', hold > cap.indexOf('if (!hasAskedBefore) {') && hold < popup, { hold, popup });
        const perm = cap.slice(cap.indexOf('window.SeagnalPushPerm = {'), cap.indexOf('window.SeagnalPushPerm = {') + 1500);
        check('권한 손잡이는 허용되면 등록까지 한다', /push_permission_asked/.test(perm) && /register\(\)/.test(perm) && /autoEnableMasterOnGrant/.test(perm));
        const ask = zone.slice(zone.indexOf('function pushAsk('), zone.indexOf('function pushLeave('));
        check('시스템 창은 단추를 누른 자리에서만 부른다', (zone.match(/if \(a === 'ask'\) pushAsk\(ctx, e\.target\)/g) || []).length === 3 && (zone.match(/pushAsk\(ctx/g) || []).length === 4 && /\.request\(\)/.test(ask));
        check('허용이 아니면 모두 「알림이 꺼져 있어요」로 — 처음 거절(다시 물을 수 있음)도 안내 없이 넘기지 않는다',
            /ctx\.data\.pushResult = 'denied'; ctx\.data\.pushReask = \(st === 'prompt'\);/.test(ask) && !/else pushLeave\(ctx\);/.test(ask) && /data-a="ask">' \+ \(allowed \? '알림 켜기 마치기' : '다시 허용 창 열기'\)/.test(zone));
        check('닫기 전 붙잡기는 첫 실행 + 아직 안 물음일 때만', /if \(!ctx\.data\.firstRun \|\| ctx\.data\.pushAsked \|\| !pushPerm\(\)\) return null;/.test(zone));
        for (const id of ['push-start', 'push-why', 'push-on', 'push-denied', 'push-test', 'push-test-sent', 'push-test-fail', 'push-test-ok'])
            check(id + ' 는 ② 특보 알림 묶음의 차례 밖 화면이다', new RegExp("id: '" + id + "', group: 'push', full: true, title: '[^']+', skipOnPrev: true, noSave: true").test(zone));
        check('push-skip 은 묶음 밖 차례 밖 화면이다(닫기 전 붙잡기)', /id: 'push-skip', full: true, title: '[^']+', skipOnPrev: true, noSave: true/.test(zone));
        check('관심해역을 저장하면 알림 대상을 「관심 해역」으로 맞춘다(직접 [모든 해역]을 고른 뒤는 빼고)',
            /A\.pushTarget\(\) === 'all' && !ctx\.data\.pushAllChosen\) A\.setPushInterest\(\)/.test(zone));
        check('「모든 해역」은 추천하지 않는다고 말한다', /모든 해역 알림 받기/.test(zone) && /추천하지 않아요/.test(zone));
        check('알림 대상 손잡이 둘', /setPushInterest: _setPushInterest/.test(zs) && /setPushAll: function \(\) \{ _setPushTarget\('all'\); \}/.test(zs));
        const zd = zone.slice(zone.indexOf("id: 'zone-done'"), zone.indexOf("id: 'ios-ask'"));
        // 2026-12-14 바꿈: 종전 「안보여주는게 좋겠어.」(상자 없음) → 이미 알림을 받는 기기에는 「관심해역만 / 모든 해역」을 묻는다(설계 §22)
        check('관심해역 저장 화면(T17)은 알림 대상을 몰래 바꾸지 않는다 — 묻기만 하고 바꾸는 것은 단추(targetPick)',
            zd.length > 100 && !/targetBoxHtml|targetAuto|targetFlip|setPush/.test(zd) && /\(ask \? targetAskHtml\(\) : ''\)/.test(zd) &&
            /var ask = !!\(names\.length && !ctx\.data\.pushBlocked && A && A\.pushOn && A\.pushOn\(\) && names\.length < A\.allZones\(\)\.length\);/.test(zd) &&
            /else if \(a === 'tgt-int' \|\| a === 'tgt-all'\) targetPick\(root, a === 'tgt-all'\);/.test(zd));
        check('알림 대상 상자는 ② 의 「알림이 켜졌어요」(P3)에만', (zone.match(/targetBoxHtml\(\)/g) || []).length === 3 &&
            /if \(ask\) targetAuto\(ctx\);/.test(zone.slice(zone.indexOf("id: 'push-on'"), zone.indexOf("id: 'push-denied'"))));
    }

    console.log('[7] ② 특보 알림 · 테스트 알림 · 전에 골라 둔 관심해역(설계 §19 · 사용자 2026-12-13)');
    {
        const settleN = async (n) => { for (let i = 0; i < (n || 12); i++) await settle(); };
        /** 앱 한 대를 흉내 낸 세상 — 알림 손잡이·관심해역 설정·서버(fetch)를 가짜로 꽂는다. */
        const mkApp = (o) => {
            const w = makeWorld('index2');
            w.ctx.navigator = { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/125 Mobile Safari/537.36', webdriver: false };
            w.window.Capacitor = { isNativePlatform: () => !o.web };
            const timers = [];
            w.ctx.setTimeout = fn => { if (o.holdTimers) timers.push(fn); else setImmediate(fn); return 0; };   // 다시 해 보기(2초)를 기다리지 않는다(holdTimers 면 시험이 직접 돌린다)
            const zs = { target: o.target || 'all', cur: o.cur || [], all: o.all || ['a', 'b', 'c', 'd', 'e'], sets: [] };
            w.window.ZoneSetupApi = {
                pushTarget: () => zs.target, pushOn: () => !o.pushOff, currentZones: () => zs.cur.slice(), allZones: () => zs.all.slice(),
                setPushInterest: () => { zs.target = 'interest'; zs.sets.push('interest'); }, setPushAll: () => { zs.target = 'all'; zs.sets.push('all'); },
                saveZones: () => true
            };
            // 태풍 알림 손잡이(설계 §23) — o.typhoon 을 준 세상에만 꽂는다('off' 꺼짐 · 'on' 이미 켬 · 'fail' 켜기가 저장되지 않는다). 안 주면 옛 zone_setup.js 처럼 손잡이가 없다.
            if (o.typhoon) {
                zs.ty = o.typhoon === 'on'; zs.tySets = 0;
                w.window.ZoneSetupApi.typhoonOn = () => zs.ty;
                w.window.ZoneSetupApi.setTyphoonOn = () => { zs.tySets++; if (o.typhoon !== 'fail') zs.ty = true; return zs.ty; };
            }
            const net = { calls: [], replies: (o.replies || []).slice() };
            w.ctx.fetch = (url, opt) => {
                net.calls.push({ url, body: opt && opt.body });
                const r = net.replies.length ? net.replies.shift() : { status: 200, body: { success: true } };
                if (r === 'down') return Promise.reject(new Error('down'));
                return Promise.resolve({ status: r.status, ok: r.status === 200, json: () => Promise.resolve(r.body) });
            };
            w.load('client/js/onboarding/tutorial_core.js');
            const T = w.window.SeagnalTutorial;
            const seen = { root: null }, add = T.add;
            T.add = arr => { arr.forEach(st => { const r = st.render; st.render = function (root, c) { seen.root = root; seen.ctx = c; return r.apply(this, arguments); }; }); return add(arr); };
            w.load('client/js/onboarding/tutorial_zone.js');
            T.add([{ id: 'tide-tab', group: 'tide', full: true, render() {} }, { id: 'wx-menu', group: 'wx', full: true, render() {} }, { id: 'done', full: true, render() {} }]);
            const perm = { st: o.st || 'prompt', req: o.req || 'granted', asked: 0, targets: (o.targets || [{ token: 'tok-1' }]).slice() };
            const ad = { platform: o.platform || 'android', state: () => Promise.resolve(perm.st), request: () => { perm.asked++; perm.st = perm.req; return Promise.resolve(perm.req); }, openSettings() {} };
            const gate = { open: null };
            perm.again = [];
            if (o.selfTest !== false) ad.selfTestTarget = (again) => {
                perm.again.push(!!again);
                const v = perm.targets.length > 1 ? perm.targets.shift() : perm.targets[0];
                return o.holdTarget ? new Promise(ok => { gate.open = () => ok(v); }) : Promise.resolve(v);
            };
            T._push.adapter = ad;
            const click = a => seen.root.onclick({ target: { getAttribute: k => (k === 'data-a' ? a : null), closest: () => ({ getAttribute: () => a }) } });
            return { w, T, zs, net, perm, seen, click, timers, gate, html: () => seen.root.innerHTML };
        };
        const slots = h => (h.match(/<i><\/i>/g) || []).length;

        // 이미 허용한 기기 — ② 를 보이지 않고 3칸
        let a = mkApp({ st: 'granted' });
        a.T.start({ fresh: true }); await settleN();
        check('설치 앱을 흉내 낸 세상에서 튜토리얼이 열린다', a.T.current() === 'welcome', a.T.current());
        a.T.goto('zone-done'); await settleN();
        check('이미 허용한 기기: 관심해역 저장 화면 단추 「다음: 조석 확인」', /다음: 조석 확인/.test(a.html()) && !/특보 알림 받기/.test(a.html()));
        check('이미 허용한 기기: 진행 막대 3칸(② 없음 — 「1-추천대로」)', slots(a.T.progHtml('tide')) === 3 && /2 조석 확인/.test(a.T.progHtml('tide')) && a.T.progHtml('push') === '');
        check('이미 허용한 기기: 관심해역 저장 화면에 알림 대상 상자 없음 · 알림 대상도 그대로', !/sgt-tgt/.test(a.html()) && a.zs.sets.length === 0 && a.zs.target === 'all');
        a.click('go'); await settleN();
        check('이미 허용한 기기: [다음] → ② 시작이 스스로 넘겨 조석으로', a.T.current() === 'tide-tab' && a.perm.asked === 0, a.T.current());
        a.T.goto('zone-done'); await settleN(); a.click('skip'); await settleN();
        check('이미 허용한 기기: [건너뛰기] → 조석을 넘어 해양기상정보로', a.T.current() === 'wx-menu', a.T.current());
        a.T.stop(false, true);

        // 아직 안 물은 기기 — 4칸, 처음부터 끝까지
        a = mkApp({ st: 'prompt', target: 'all' });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('zone-done'); await settleN();
        check('물을 기기: 관심해역 저장 화면 단추 「다음: 특보 알림 받기」 · 4칸', /다음: 특보 알림 받기/.test(a.html()) && slots(a.T.progHtml('push')) === 4 && /2 특보 알림/.test(a.T.progHtml('push')) && /3 조석 확인/.test(a.T.progHtml('tide')));
        a.click('go'); await settleN();
        check('[다음] → ② 시작(P0) · 진행 막대 둘째 칸이 지금 · 할 일 셋(테스트 알림 포함)', a.T.current() === 'push-start' && /class="on"><i><\/i>2 특보 알림/.test(a.html()) && /알림 받기 시작/.test(a.html()) && /테스트 알림 받아 보기/.test(a.html()), a.T.current());
        check('② 시작에는 [건너뛰기]가 없다(「2-추천대로하자」)', !/data-a="skip"/.test(a.html()));
        a.click('prev'); await settleN();
        check('② 시작 [이전] → 관심해역 저장 화면', a.T.current() === 'zone-done', a.T.current());
        a.click('go'); await settleN(); a.click('go'); await settleN();
        check('[알림 받기 시작] → 허용 안내(P1)', a.T.current() === 'push-why', a.T.current());
        a.click('ask'); await settleN();
        check('[알림 허용하러 가기] → 시스템 창 한 번 → 허용 → 켜졌어요(P3)', a.perm.asked === 1 && a.T.current() === 'push-on', a.T.current());
        check('켜졌어요: 관심해역을 정하지 않았으면 알림 대상 상자 대신 한 줄 · 대상 그대로', !/sgt-tgt/.test(a.html()) && /지금 알림 대상/.test(a.html()) && a.zs.sets.length === 0);
        check('켜졌어요: 단추 「다음: 테스트 알림 받아 보기」', /다음: 테스트 알림 받아 보기/.test(a.html()));
        a.click('go'); await settleN();
        check('→ 테스트 알림(R1) · [테스트는 나중에] 있음(「1- 두자」)', a.T.current() === 'push-test' && /테스트는 나중에/.test(a.html()), a.T.current());
        a.click('send'); await settleN();
        const c0 = a.net.calls[0] || {};
        check('[테스트 알림 받아 보기] → 서버에 내 기기 주소만 보낸다', a.net.calls.length === 1 && c0.url === '/api/push/self-test' && c0.body === JSON.stringify({ token: 'tok-1' }), a.net.calls);
        check('보냈으면 → 보냈어요(R2)', a.T.current() === 'push-test-sent', a.T.current());
        a.click('again'); await settleN();
        check('[한 번 더 보내기] → 그 화면 그대로 한 번 더', a.T.current() === 'push-test-sent' && a.net.calls.length === 2);
        a.click('ok'); await settleN();
        check('[네, 받았어요] → 확인 끝(R4) · 단추 「다음: 조석 확인」', a.T.current() === 'push-test-ok' && /다음: 조석 확인/.test(a.html()), a.T.current());
        a.click('go'); await settleN();
        check('확인 끝 → 조석(③)', a.T.current() === 'tide-tab', a.T.current());
        a.T.stop(false, true);

        // 관심해역을 방금 저장한 사람 — 켜졌어요 화면에서만 알림 대상을 「관심 해역」으로
        a = mkApp({ st: 'prompt', target: 'all' });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('zone-done'); await settleN();
        a.seen.ctx.data.savedZones = ['a', 'b'];          // zone-all 의 [이대로 저장]이 넣는 값 — 여기서는 직접 넣는다
        a.T.goto('zone-done'); await settleN();
        check('관심해역 2곳 저장: 저장 화면에는 상자 없음 · 알림 대상 그대로', /관심해역 2곳을 저장했어요/.test(a.html()) && !/sgt-tgt/.test(a.html()) && a.zs.sets.length === 0);
        a.click('go'); await settleN();
        check('② 시작 제목이 「방금 정한 바다」 · 할 일 2 「관심해역 특보만 (추천)」', /방금 정한 바다에 특보가 나면/.test(a.html()) && /관심해역 특보만 \(추천\)/.test(a.html()));
        a.click('go'); await settleN(); a.click('ask'); await settleN();
        check('허용 뒤 켜졌어요에서 알림 대상을 「관심 해역」으로 맞추고 상자를 보인다', a.T.current() === 'push-on' && a.zs.target === 'interest' && /sgt-tgt/.test(a.html()) && /관심해역 특보만 알림을 받도록/.test(a.html()), a.zs);
        a.T.stop(false, true);

        // 이미 알림을 받는 기기가 관심해역을 다시 저장 — T17 에서 「관심해역만 / 모든 해역」을 묻는다(사용자 2026-12-14, 설계 §22)
        {
            // only = 설정 창 [지도에서 고르기]로 연 것(start({only:'zone'}) 가 넣는 값 — 그 길의 첫 화면은 이 가짜 화면에서 못 그려 값만 넣는다)
            const toDone = async (o, zones, only) => {
                const b = mkApp(o); b.T.start({ fresh: true }); await settleN();
                b.T.goto('zone-done'); await settleN(); b.seen.ctx.data.savedZones = zones; if (only) b.seen.ctx.data.only = 'zone';
                b.T.goto('zone-done'); await settleN(); return b;
            };
            a = await toDone({ st: 'granted', target: 'all' }, ['a']);
            check('(§22) 이미 허용 · 모든 해역 · 1곳 저장 → 묻는 상자 · 지금 「모든 해역」에 ✓ · 몰래 안 바꿈',
                /sgt-tgt-ask/.test(a.html()) && /지금은 <b[^>]*>모든 해역<\/b>/.test(a.html()) && /✓ 모든 해역/.test(a.html()) && !/✓ 관심해역만/.test(a.html()) && a.zs.sets.length === 0 && a.zs.target === 'all', a.zs);
            check('(§22) 상자가 보일 때 [다음]은 조석 확인(② 없음) · 바꾸는 곳 안내에 「푸시 알림」', /다음: 조석 확인/.test(a.html()) && /앱 설정 › 관심해역 · 푸시 알림/.test(a.html()));
            a.click('tgt-int'); await settleN();
            // 상자 다시 그리기(✓ 옮김)는 이 가짜 화면이 querySelector 를 못 해 여기서 못 본다 — 실제 브라우저(Playwright)로 따로 봤다(설계 §22.2)
            check('(§22) [관심해역만] → 관심 해역으로 저장 · 화면 그대로', a.zs.target === 'interest' && a.zs.sets.join() === 'interest' && a.T.current() === 'zone-done', a.zs);
            a.click('tgt-all'); await settleN();
            check('(§22) [모든 해역] → 모든 해역으로 다시', a.zs.target === 'all' && a.zs.sets.join() === 'interest,all', a.zs);
            a.click('tgt-all'); await settleN();
            check('(§22) 이미 그쪽이어도 저장한다(사용자가 정했다는 표시가 남게)', a.zs.target === 'all' && a.zs.sets.length === 3, a.zs);
            a.click('go'); await settleN();
            check('(§22) [다음] → 조석(③), 알림 대상은 고른 그대로', a.T.current() === 'tide-tab' && a.zs.target === 'all', a.T.current());
            a.T.stop(false, true);
            a = await toDone({ st: 'granted', target: 'interest' }, ['a', 'b']);
            check('(§22) 이미 허용 · 관심 해역 → 묻는 상자 · 「관심해역만」에 ✓ · 안 바꿈', /sgt-tgt-ask/.test(a.html()) && /✓ 관심해역만/.test(a.html()) && a.zs.sets.length === 0);
            a.T.stop(false, true);
            a = await toDone({ st: 'granted', target: 'all' }, []);
            check('(§22) 관심해역을 안 바꿨으면(그대로 두었어요) 묻지 않는다', /관심해역은 그대로 두었어요/.test(a.html()) && !/sgt-tgt-ask/.test(a.html()));
            a.T.stop(false, true);
            a = await toDone({ st: 'granted', target: 'all', pushOff: true }, ['a']);
            check('(§22) 알림을 안 받는 기기(알림 끔 · 브라우저)에는 묻지 않는다', /관심해역 1곳을 저장했어요/.test(a.html()) && !/sgt-tgt-ask/.test(a.html()) && !/푸시 알림<\/span>/.test(a.html()));
            a.T.stop(false, true);
            a = await toDone({ st: 'denied', target: 'all' }, ['a']);
            check('(§22) 알림을 물을 기기(거절 상태 — ② 로 간다)에는 여기서 묻지 않는다', !/sgt-tgt-ask/.test(a.html()) && /다음: 특보 알림 받기/.test(a.html()));
            a.T.stop(false, true);
            // (독립 검토 2026-12-14) 휴대폰이 알림을 막은 기기 · 모든 구역을 다 고른 사람에게는 묻지 않는다
            a = await toDone({ st: 'denied', target: 'all' }, ['a'], true);
            check('(§22) only 길이라도 휴대폰이 알림을 막고 있으면(거절) 「받고 있어요」라고 묻지 않는다', /관심해역 1곳을 저장했어요/.test(a.html()) && !/sgt-tgt-ask/.test(a.html()) && /data-a="go">완료/.test(a.html()));
            a.T.stop(false, true);
            a = await toDone({ st: 'prompt', target: 'all' }, ['a'], true);
            check('(§22) only 길 · 아직 안 물은 기기도 묻지 않는다', !/sgt-tgt-ask/.test(a.html()));
            a.T.stop(false, true);
            a = await toDone({ st: 'granted', target: 'all' }, ['a', 'b', 'c', 'd', 'e']);
            check('(§22) 모든 구역을 다 고른 사람에게는 묻지 않는다(「관심해역만」이 곧 모든 해역)', /관심해역 5곳을 저장했어요/.test(a.html()) && !/sgt-tgt-ask/.test(a.html()));
            a.T.stop(false, true);
            a = await toDone({ st: 'granted', target: 'all' }, ['a'], true);
            check('(§22) 설정 창 [지도에서 고르기](only)로 와도 묻는다', /sgt-tgt-ask/.test(a.html()) && /data-a="go">완료/.test(a.html()));
            a.click('tgt-int'); await settleN(); a.click('go'); await settleN();
            check('(§22) only 길: [관심해역만] → [완료]로 닫힘', a.zs.target === 'interest' && !a.T.isActive(), a.zs);
        }

        // 거절 → 꺼져 있어요 · 다시 묻기
        a = mkApp({ st: 'prompt', req: 'denied' });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('push-start'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN();
        check('[허용 안 함] → 꺼져 있어요(P4) · 진행 막대 있음', a.T.current() === 'push-denied' && /2 특보 알림/.test(a.html()), a.T.current());
        a.click('go'); await settleN();
        check('[알림 없이 계속하기] → 조석 · 다시 묻지 않기 표시', a.T.current() === 'tide-tab' && a.w.store.seagnal_push_no_ask_v1 === '1', a.T.current());
        a.T.stop(false, true);
        // 설치 앱(안드로이드) — 설정에 갔다 돌아와 「다시 물을 수 있음」이면 저절로 묻지 않고 단추만(아이폰 「저절로 등록」은 아이폰 웹 푸시 손잡이에서만 — 2026-12-14)
        a = mkApp({ st: 'prompt', req: 'denied' });
        const docLa = {};
        a.w.ctx.document.addEventListener = (t, fn) => { (docLa[t] = docLa[t] || []).push(fn); };
        a.w.ctx.document.removeEventListener = (t, fn) => { docLa[t] = (docLa[t] || []).filter(f => f !== fn); };
        a.w.ctx.document.visibilityState = 'visible';
        a.w.window.Notification = { permission: 'granted' };       // 웹뷰 권한 값이 「허용」이어도 안드로이드 손잡이면 저절로 부르지 않는다
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('push-start'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN();
        a.perm.st = 'prompt';
        (docLa.visibilitychange || []).forEach(f => f()); await settleN();
        check('설치 앱: 설정에서 돌아와 「다시 물을 수 있음」 → 저절로 묻지 않고 [다시 허용 창 열기]', a.T.current() === 'push-denied' &&
            /data-a="ask">다시 허용 창 열기/.test(a.html()) && a.perm.asked === 1, { cur: a.T.current(), asked: a.perm.asked });
        a.T.stop(false, true);
        a = mkApp({ st: 'denied' });
        a.T.start({ fresh: true }); await settleN(); a.T.goto('push-start'); await settleN();
        check('이미 거절된 기기: ② 시작 → 바로 꺼져 있어요', a.T.current() === 'push-denied', a.T.current());
        a.T.stop(false, true);

        // 관심해역 찾기에서 [건너뛰기] → ② 를 거친다(찾기 화면은 검색칸·지도가 있어 가짜 화면으로 못 그린다 — 글로 본다)
        const zf = read('client/js/onboarding/tutorial_zone.js');
        check('관심해역 찾기 [건너뛰기] → ② 시작(조석으로 돌아올 자리 기억) · ② 시작 [이전]은 온 곳으로',
            /ctx\.data\.afterPush = 'tide-tab'; ctx\.data\.pushFrom = 'zone-find'; ctx\.goto\('push-start'\)/.test(zf) &&
            /ctx\.goto\(ctx\.data\.pushFrom === 'zone-find' \? 'zone-find' : 'zone-done'\)/.test(zf));

        // 해양기상정보로 가는 길(T17 [건너뛰기]) — 마지막 단추 글
        a = mkApp({ st: 'prompt' });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('zone-done'); await settleN(); a.click('skip'); await settleN();
        check('물을 기기: T17 [건너뛰기] → ② 시작(②는 건너뛸 수 없다)', a.T.current() === 'push-start', a.T.current());
        a.click('go'); await settleN(); a.click('ask'); await settleN(); a.click('go'); await settleN();
        a.click('later'); await settleN();
        check('[테스트는 나중에] → 해양기상정보(조석을 넘긴 길)', a.T.current() === 'wx-menu', a.T.current());
        a.T.stop(false, true);

        // 테스트 알림 실패들
        a = mkApp({ st: 'prompt', replies: [{ status: 404, body: { code: 'not_registered' } }, { status: 404, body: { code: 'not_registered' } }, { status: 200, body: { success: true } }] });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('push-start'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN(); a.click('go'); await settleN();
        a.click('send'); await settleN(30);
        check('「아직 등록 안 됨」이면 두 번 더 해 본다 → 세 번째에 보냄', a.net.calls.length === 3 && a.T.current() === 'push-test-sent', { n: a.net.calls.length, cur: a.T.current() });
        check('(2차 검토) 다시 해 볼 때는 손잡이에 「한 번 더 등록해 달라」를 알린다(첫 번째는 아님)', JSON.stringify(a.perm.again) === '[false,true,true]', a.perm.again);
        a.T.stop(false, true);
        a = mkApp({ st: 'prompt', replies: [{ status: 404, body: { code: 'not_registered', error: '이 기기는 아직 등록되지 않았어요.' } }, { status: 404, body: { code: 'not_registered' } }, { status: 404, body: { code: 'not_registered', error: '이 기기는 아직 <b>등록</b>되지 않았어요.' } }] });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('push-start'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN(); a.click('go'); await settleN();
        a.click('send'); await settleN(30);
        check('세 번 다 안 되면 → 안 왔다면(R3) · 서버가 준 까닭을 글자 그대로(태그는 막는다)', a.net.calls.length === 3 && a.T.current() === 'push-test-fail' && /&lt;b&gt;등록&lt;\/b&gt;/.test(a.html()), { n: a.net.calls.length, cur: a.T.current() });
        check('안 왔다면: 확인할 세 가지 · [다시 보내 보기] · [나중에 할게요]', /이 세 가지를/.test(a.html()) && /다시 보내 보기/.test(a.html()) && /나중에 할게요/.test(a.html()));
        a.click('later'); await settleN();
        check('[나중에 할게요] → 조석', a.T.current() === 'tide-tab', a.T.current());
        a.T.stop(false, true);
        a = mkApp({ st: 'prompt', targets: [null, null, null] });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('push-start'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN(); a.click('go'); await settleN();
        a.click('send'); await settleN(30);
        check('기기 주소가 끝내 없으면 서버를 부르지 않고 → 안 왔다면', a.net.calls.length === 0 && a.T.current() === 'push-test-fail', { n: a.net.calls.length, cur: a.T.current() });
        a.T.stop(false, true);
        a = mkApp({ st: 'prompt', replies: [{ status: 429, body: { code: 'too_many', retryAfterSec: 300 } }] });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('push-start'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN(); a.click('go'); await settleN();
        a.click('send'); await settleN();
        check('「너무 자주」(10분에 5번 넘음) → 화면은 그대로(테스트 알림)', a.net.calls.length === 1 && a.T.current() === 'push-test', a.T.current());
        a.T.stop(false, true);
        a = mkApp({ st: 'prompt', replies: ['down'] });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('push-start'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN(); a.click('go'); await settleN();
        a.click('send'); await settleN();
        check('인터넷이 끊기면 → 안 왔다면 · 「인터넷 연결」', a.T.current() === 'push-test-fail' && /인터넷 연결을 확인/.test(a.html()), a.T.current());
        a.T.stop(false, true);

        // 테스트 알림 손잡이가 없는 기기(아이폰 홈 화면 앱 — 웹 푸시 쪽이 아직 안 꽂음)
        a = mkApp({ st: 'prompt', selfTest: false });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('push-start'); await settleN();
        check('테스트 손잡이가 없으면 ② 시작의 할 일은 둘', !/테스트 알림 받아 보기/.test(a.html()));
        a.click('go'); await settleN(); a.click('ask'); await settleN();
        check('테스트 손잡이가 없으면 켜졌어요 단추는 「다음: 조석 확인」', /다음: 조석 확인/.test(a.html()) && !/테스트/.test(a.html()));
        a.click('go'); await settleN();
        check('→ 바로 조석', a.T.current() === 'tide-tab', a.T.current());
        a.T.goto('push-test'); await settleN();
        check('테스트 화면으로 바로 가도 스스로 넘긴다', a.T.current() === 'tide-tab', a.T.current());
        a.T.stop(false, true);

        // 닫는 길(첫 실행 — 닫기 전 붙잡기)에서 허용해도 테스트 알림으로 간다(사용자 2026-12-13 「…다음 테스트 알림 단계가 있었으면 좋겠어.」)
        a = mkApp({ st: 'prompt' });
        a.T.start({ fresh: true, firstRun: true }); await settleN();
        a.T.stop(); await settleN();
        check('첫 실행에서 닫으면 → 닫기 전 붙잡기', a.T.current() === 'push-skip', a.T.current());
        a.click('ask'); await settleN();
        check('(변경) 붙잡기에서 허용 → 켜졌어요 · 단추 「다음: 테스트 알림 받아 보기」 · 진행 막대 없음', a.T.current() === 'push-on' && /data-a="go">다음: 테스트 알림 받아 보기</.test(a.html()) && !/sgt-prog/.test(a.html()), a.T.current());
        a.click('go'); await settleN();
        check('(변경) → 테스트 알림 화면(막대 없음)', a.T.current() === 'push-test' && !/sgt-prog/.test(a.html()), a.T.current());
        a.click('send'); await settleN();
        check('(변경) 보냄 → 보냈어요 · 서버에 한 번', a.T.current() === 'push-test-sent' && a.net.calls.length === 1, a.T.current());
        a.click('ok'); await settleN();
        check('(변경) 확인 끝의 단추는 「닫기」', a.T.current() === 'push-test-ok' && /data-a="go">닫기</.test(a.html()) && !/sgt-prog/.test(a.html()), a.T.current());
        a.click('go'); await settleN();
        check('[닫기] → 닫힌다', !a.T.isActive());
        a = mkApp({ st: 'prompt' });
        a.T.start({ fresh: true, firstRun: true }); await settleN();
        a.T.stop(); await settleN(); a.click('ask'); await settleN(); a.click('go'); await settleN();
        a.click('later'); await settleN();
        check('(변경) 닫는 길의 [테스트는 나중에] → 닫힌다(조석으로 가지 않는다)', !a.T.isActive() && a.net.calls.length === 0);
        a = mkApp({ st: 'prompt', replies: [{ status: 502, body: { code: 'send_failed', error: '알림을 보내지 못했어요.' } }] });
        a.T.start({ fresh: true, firstRun: true }); await settleN();
        a.T.stop(); await settleN(); a.click('ask'); await settleN(); a.click('go'); await settleN(); a.click('send'); await settleN();
        check('(변경) 닫는 길에서 실패 → 안 왔다면 화면', a.T.current() === 'push-test-fail', a.T.current());
        a.click('later'); await settleN();
        check('(변경) 닫는 길의 [나중에 할게요] → 닫힌다', !a.T.isActive());
        // 붙잡는 화면에서 휴대폰 뒤로가기로 닫으면 — [허용하지 않고 닫기]와 같게 다음 실행에 묻지 않는다(사용자 2026-12-13 「나로 진행하자」)
        a = mkApp({ st: 'prompt' });
        a.T.start({ fresh: true, firstRun: true }); await settleN();
        a.T.stop(); await settleN();
        const nb = a.w.store.seagnal_push_no_ask_v1, at = a.T.current();
        a.T.stop(); await settleN();             // 뒤로가기 = PopupStack 에 건 api.stop() — force 없이
        check('(결정) 붙잡는 화면에서 뒤로가기로 닫으면 닫히고 「다시 묻지 않기」 표시가 남는다', at === 'push-skip' && nb === undefined && !a.T.isActive() && a.w.store.seagnal_push_no_ask_v1 === '1' && a.perm.asked === 0,
            { at, nb, act: a.T.isActive(), flag: a.w.store.seagnal_push_no_ask_v1, asked: a.perm.asked });
        a = mkApp({ st: 'prompt' });
        a.T.start({ fresh: true }); await settleN();
        a.T.stop(); await settleN();
        check('(결정) 첫 실행이 아니면 붙잡지도 않고 표시도 남기지 않는다(종전 그대로)', !a.T.isActive() && a.w.store.seagnal_push_no_ask_v1 === undefined, a.w.store.seagnal_push_no_ask_v1);

        // 검토 2026-12-13 뒤 고친 것
        a = mkApp({ st: 'prompt', holdTarget: true });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('push-start'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN(); a.click('go'); await settleN();
        a.click('send'); await settleN();
        a.click('prev'); await settleN(); a.click('go'); await settleN();
        check('(검토) 보내는 중에 [이전] → [다음]으로 같은 화면에 돌아옴', a.T.current() === 'push-test', a.T.current());
        a.gate.open(); await settleN();
        check('(검토) 앞선 요청의 결과는 새로 그린 화면을 옮기지 않는다', a.T.current() === 'push-test', a.T.current());
        a.T.stop(false, true);
        a = mkApp({ st: 'prompt', holdTimers: true, replies: [{ status: 404, body: { code: 'not_registered' } }] });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('push-start'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN(); a.click('go'); await settleN();
        a.click('send'); await settleN();
        check('(검토) 「아직 등록 안 됨」 → 2초 뒤 다시 해 보기를 걸어 둔다', a.net.calls.length === 1 && a.timers.length === 1, { n: a.net.calls.length, t: a.timers.length });
        a.click('later'); await settleN();
        a.timers.shift()(); await settleN();
        check('(검토) [테스트는 나중에]로 떠나면 다시 해 보지 않는다(서버를 더 부르지 않음)', a.T.current() === 'tide-tab' && a.net.calls.length === 1, { n: a.net.calls.length, cur: a.T.current() });
        a.T.stop(false, true);
        a = mkApp({ st: 'prompt' });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('zone-done'); await settleN(); a.click('go'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN(); a.click('go'); await settleN(); a.click('later'); await settleN();
        check('(검토) 허용을 마치고 조석으로 — 4칸', a.T.current() === 'tide-tab' && slots(a.T.progHtml('tide')) === 4, a.T.current());
        a.T.goto('zone-done'); await settleN();
        check('(검토) [이전]으로 관심해역 저장에 돌아가도 막대는 4칸 그대로 · 단추는 실제로 갈 곳(「다음: 조석 확인」)', slots(a.T.progHtml('tide')) === 4 && /다음: 조석 확인/.test(a.html()));
        a.click('go'); await settleN();
        check('(검토) 그 [다음]은 ② 를 다시 거치지 않고 조석으로', a.T.current() === 'tide-tab' && a.perm.asked === 1, a.T.current());
        a.T.stop(false, true);
        const failRow3 = async (o) => {
            const b = mkApp(Object.assign({ st: 'prompt', replies: ['down'] }, o));
            b.T.start({ fresh: true }); await settleN();
            b.T.goto('push-start'); await settleN(); b.click('go'); await settleN(); b.click('ask'); await settleN(); b.click('go'); await settleN(); b.click('send'); await settleN();
            const h = b.html(); b.T.stop(false, true); return h;
        };
        let h = await failRow3({ platform: 'ios' });
        check('(검토) 아이폰 설치 앱: 「안 왔다면」 셋째는 인터넷(홈 화면 아이콘 안내 아님)', /인터넷에 연결되어 있나요/.test(h) && !/홈 화면 아이콘/.test(h));
        h = await failRow3({ platform: 'ios', web: true });
        check('(검토) 아이폰 홈 화면 앱: 셋째는 「홈 화면 아이콘으로 열었나요?」', /홈 화면 아이콘으로 열었나요/.test(h));
        a = mkApp({ cur: ['b', 'd'] });
        check('(검토) 전에 골라 둔 구역을 전부 빼면 「저장하지 않아요 · 2곳이 그대로 남아요」', /저장하지 않아요\. 전에 골라 둔 관심해역 2곳이 그대로 남아요/.test(a.T._zone.emptyNote()), a.T._zone.emptyNote());
        a.zs.cur = ['a', 'b', 'c', 'd', 'e'];
        check('(검토) 처음 쓰는 사람(전부 켜짐)은 종전 글', a.T._zone.emptyNote() === '저장하지 않고 넘어가요. 지금 설정은 그대로 있어요.');
        check('(검토) 진행 막대 글은 한 줄(좁은 화면에서 줄지 않게 글자를 줄인다)', /\.sgt-prog>div\{[^}]*white-space:nowrap/.test(read('client/js/onboarding/tutorial_core.js')));

        // 2차 검토(화면 문구 사실) 뒤 고친 것
        a = mkApp({ st: 'prompt', target: 'all' });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('push-start'); await settleN(); a.click('go'); await settleN();
        check('(2차) 관심해역을 안 고르고 온 사람에게 허용 안내가 「고른 바다에」라고 하지 않는다', a.T.current() === 'push-why' && !/고른 바다에/.test(a.html()) && /특보가 발표되면 바로 알려 드립니다/.test(a.html()));
        a.T.stop(false, true);
        a = mkApp({ st: 'prompt', target: 'all' });
        a.T.start({ fresh: true }); await settleN();
        a.T.goto('zone-done'); await settleN(); a.seen.ctx.data.savedZones = ['a'];
        a.T.goto('push-start'); await settleN(); a.click('go'); await settleN();
        check('(2차) 관심해역을 고른 사람에게는 「고른 바다에」', /고른 바다에/.test(a.html()));
        a.click('ask'); await settleN();
        a.click('tgt'); await settleN();
        check('(2차) 켜졌어요에서 [모든 해역 알림 받기]', a.zs.target === 'all', a.zs);
        a.click('tgt'); await settleN();
        check('(3차) 알림 대상 단추를 0.45초 안에 또 누르면 무시 — 바꿨다가 곧바로 되돌리지 않는다', a.zs.target === 'all' && a.zs.sets.length === 2, a.zs);
        a.w.tick(500); a.click('tgt'); await settleN();
        check('(3차) 0.45초가 지나면 다시 바꿀 수 있다', a.zs.target === 'interest' && a.zs.sets.length === 3, a.zs);
        a.w.tick(500); a.click('tgt'); await settleN();
        {
            // 엔진: 새 전체 화면이 뜬 직후 0.45초 동안 누름을 잡는 단계(capture)에서 막는다
            const full = a.w.ctx.document.body.children[0].children.find(c => c.className === 'sgt-full');
            const cap = (full && full.ls || []).filter(l => l.t === 'click' && l.cap === true);
            const hit = () => { const e = { stopped: 0, prevented: 0, stopPropagation() { this.stopped++; }, preventDefault() { this.prevented++; } }; cap.forEach(l => l.fn(e)); return e; };
            a.click('go'); await settleN();
            const e1 = hit();
            a.w.tick(500);
            const e2 = hit();
            check('(3차) 새 화면이 뜬 직후의 누름은 막고(더블탭) 0.45초 뒤 누름은 통과', a.T.current() === 'push-test' && cap.length === 1 && e1.stopped === 1 && e1.prevented === 1 && e2.stopped === 0, { cur: a.T.current(), n: cap.length, e1, e2 });
        }
        a.click('send'); await settleN(); a.click('ok'); await settleN();
        check('(2차) 모든 해역을 고른 사람에게 확인 끝 화면이 「관심해역에」라고 하지 않는다', a.T.current() === 'push-test-ok' && !/관심해역에/.test(a.html()) && /특보가 발표·해제되면/.test(a.html()), a.T.current());
        a.T.stop(false, true);
        h = await failRow3({});
        check('(2차) 안드로이드 점검표는 휴대폰 설정에 보이는 앱 이름 「바다:그 날」 · ✉ 단추 위치를 말한다', /휴대폰 설정 › 앱 › 바다:그 날 › 알림/.test(h) && !/› SEA:GNAL ›/.test(h) && /화면 위쪽 ✉ 단추/.test(h));
        check('(2차) 안드로이드 앱 이름은 strings.xml 의 app_name 과 같다', /<string name="app_name">바다:그 날<\/string>/.test(read('android/app/src/main/res/values/strings.xml')));

        // 서버 주소를 꽂는 손잡이(앱) — capacitor-plugins.js
        const cap = read('client/capacitor-plugins.js');
        check('앱의 테스트 주소 손잡이 = 이 기기에 저장된 FCM 토큰(없으면 null) · again 이면 등록을 한 번 더 보내고 끝날 때까지 기다린다',
            /selfTestTarget: async \(again\) => \{\s+const t = localStorage\.getItem\('push_token'\);\s+if \(!t\) return null;\s+if \(again\) await window\.subscribeUser\(t\);\s+return \{ token: t \};\s+\}/.test(cap));
        check('(2차 검토) 튜토리얼에서 허용하면 「푸시 알림 받기」를 켠 값으로 등록을 한 번 더 보낸다(토큰이 있을 때)',
            /autoEnableMasterOnGrant\(true\);[^\n]*\n[^\n]*\n[^\n]*\n\s+if \(localStorage\.getItem\('push_token'\)\) window\.subscribeUser\(\);\n\s+\} else if/.test(cap));

        // 전에 골라 둔 관심해역(사용자 2026-12-13 「기존 추가된 내역이 표현된 상태로 지도가 표출」 · 「터치로 선택된 것을 뺄 수도」 · 「앞단계에서 고른 구역은 잠그는게」)
        a = mkApp({ cur: ['b', 'd'] });
        const Z = a.T._zone, OLD = Z.OLD;
        check('전에 골라 둔 구역 = 지금 켜진 관심해역(일부만 켰을 때)', JSON.stringify(Z.oldPicks()) === JSON.stringify({ b: OLD, d: OLD }), Z.oldPicks());
        a.zs.cur = ['a', 'b', 'c', 'd', 'e'];
        check('처음 그대로(전부 켜짐)면 빈 지도로 시작', Object.keys(Z.oldPicks()).length === 0);
        a.zs.cur = [];
        check('하나도 안 켰으면 빈 지도로 시작', Object.keys(Z.oldPicks()).length === 0);
        a.zs.cur = ['b', 'd'];
        Z.pick('b', OLD); Z.pick('d', OLD); Z.pick('a', 0);
        check('고른 순서: 전에 골라 둔 구역이 맨 앞', JSON.stringify(Z.picked()) === JSON.stringify(['b', 'd', 'a']), Z.picked());
        const note = Z.changeNote(3);
        check('저장 화면 안내: 빠지는 곳이 없으면 「이 3곳이 됩니다」만', /저장하면 관심해역이 이 3곳이 됩니다/.test(note) && !/빠집니다/.test(note), note);
        const zsrc = read('client/js/onboarding/tutorial_zone.js');
        check('지도 누르기: 전에 골라 둔 구역은 어느 단계에서든 뺄 수 있다 · 이번에 앞 단계에서 고른 구역은 잠금',
            /if \(_picked\[nm\] != null && _picked\[nm\] !== o\.stage && _picked\[nm\] !== OLD\) return;/.test(zsrc) &&
            /if \(_picked\[nm\] === o\.stage \|\| _picked\[nm\] === OLD\) delete _picked\[nm\]; else _picked\[nm\] = o\.stage;/.test(zsrc));
        check('지도 칠하기: 전에 골라 둔 구역은 지금 단계 것처럼(잠금 표시 없이)', /mine = st === o\.stage \|\| \(st === OLD && o\.stage >= 0\)/.test(zsrc));
        check('찾기에서 고르면 전에 골라 둔 구역으로 새로 채운다 · 이어 하기로 지도에 바로 들어와도 한 번 채운다',
            /var choose = function \(p\) \{ _picked = oldPicks\(\); _pickInit = true;/.test(zsrc) && /if \(!_pickInit\) \{ _picked = oldPicks\(\); _pickInit = true; \}/.test(zsrc));

        // ── 태풍 알림 권하기(설계 §23 · 시안 ⑧ Y1·Y2 · 사용자 2026-12-14 「Y1가안으로 하자.」 · 「추천대로.」 · 「이대로 가자.」) ──
        {
            /** 아직 안 물은 기기가 관심해역 저장 → ② 시작 → 허용 안내 → [허용] → 「알림이 켜졌어요」(P3)까지 간다. */
            const toOn = async (o) => {
                const b = mkApp(Object.assign({ st: 'prompt' }, o)); b.T.start({ fresh: true }); await settleN();
                b.T.goto('zone-done'); await settleN(); b.click('go'); await settleN(); b.click('go'); await settleN(); b.click('ask'); await settleN();
                return b;
            };
            a = await toOn({ typhoon: 'off' });
            check('(§23) 방금 허용 · 태풍 꺼짐: 켜졌어요 단추는 「다음」(테스트 알림이라고 하지 않는다)', a.T.current() === 'push-on' && /data-a="go">다음<\/button>/.test(a.html()) && !/다음: 테스트 알림 받아 보기/.test(a.html()), a.T.current());
            a.click('go'); await settleN();
            check('(§23) [다음] → 태풍 물음(Y1) · 4칸 막대 둘째 칸 · 단추 둘 · 아직 켜지 않음',
                a.T.current() === 'push-typhoon' && /class="on"><i><\/i>2 특보 알림/.test(a.html()) && /data-a="on">태풍 알림도 받기</.test(a.html()) && /data-a="no"[^>]*>괜찮아요, 특보 알림만 받을게요</.test(a.html()) && a.zs.tySets === 0 && a.zs.ty === false, a.T.current());
            check('(§23) Y1 문구 — 발생 때 온다(진로 안내는 발생 알림에만) · 사라질 때도 한 번 · 지금은 꺼져 있다 · 먼 태풍도 · 바꾸는 곳',
                /태풍이 새로 발생하면<\/b> 알림을 보내 드려요\. 알림을 누르면 예상 진로를 바로 볼 수 있어요\. 그 태풍이 사라질\(소멸\) 때도 한 번 알려 드려요/.test(a.html()) && !/발생하거나 소멸하면/.test(a.html()) &&
                /지금은 꺼져 있어요/.test(a.html()) && /먼 바다에 생긴 태풍도/.test(a.html()) && /앱 설정 › 푸시 알림 › 태풍 알림 받기/.test(a.html()));
            check('(§23) Y1 예시 — 서버가 실제로 만드는 모양(이름에 작은따옴표 · 「○월 ○일 ○시 기준, 제주도 …해리 해상에서」)',
                /🌀 제○호 태풍 '△△' 발생/.test(a.html()) && /○월 ○일 ○시 기준, 제주도 남쪽 약 ○○○해리 해상에서 태풍이 발생했습니다\. 앱에서 예상 진로를 확인하세요\./.test(a.html()));
            a.click('on'); await settleN();
            check('(§23) [태풍 알림도 받기] → 한 번 켜고 → 켰어요(Y2) · 이 화면에 테스트 알림 단추와 [테스트는 나중에] · 아직 안 보냄',
                a.zs.tySets === 1 && a.zs.ty === true && a.T.current() === 'push-typhoon-on' && /태풍 알림을 켰어요/.test(a.html()) && /data-a="send">테스트 알림 받아 보기</.test(a.html()) && /data-a="later"[^>]*>테스트는 나중에</.test(a.html()) && a.net.calls.length === 0, a.T.current());
            check('(§23) Y2 — 실제 특보가 아니라는 말 · 끄는 곳 · 태풍 하나마다 두 번(「한 번씩」이라고 뭉뚱그리지 않는다)',
                /실제 특보가 아닙니다 · 이 휴대폰에만 보냅니다/.test(a.html()) && /끄려면 앱 설정 › 푸시 알림 › 태풍 알림 받기/.test(a.html()) && /태풍 하나마다 생길 때 한 번, 사라질 때 한 번/.test(a.html()) && !/한 번씩/.test(a.html()));
            a.click('send'); await settleN();
            check('(§23) Y2 [테스트 알림 받아 보기] → R1 을 거치지 않고 바로 보낸다 → 보냈어요(R2)',
                a.net.calls.length === 1 && a.net.calls[0].url === '/api/push/self-test' && a.net.calls[0].body === JSON.stringify({ token: 'tok-1' }) && a.T.current() === 'push-test-sent', a.T.current());
            a.click('ok'); await settleN(); a.click('go'); await settleN();
            check('(§23) 받았어요 → 확인 끝 → 조석(③)', a.T.current() === 'tide-tab', a.T.current());
            a.T.stop(false, true);

            a = await toOn({ typhoon: 'off' }); a.click('go'); await settleN(); a.click('on'); await settleN(); a.click('later'); await settleN();
            check('(§23) Y2 [테스트는 나중에] → 보내지 않고 조석으로', a.T.current() === 'tide-tab' && a.net.calls.length === 0 && a.zs.ty === true, a.T.current());
            a.T.stop(false, true);

            a = await toOn({ typhoon: 'off', replies: [{ status: 500, body: { code: 'send_failed', error: '보내지 못했어요' } }] }); a.click('go'); await settleN(); a.click('on'); await settleN(); a.click('send'); await settleN();
            check('(§23) Y2 에서 보내기가 실패 → 「알림이 안 왔다면」(R3)으로', a.T.current() === 'push-test-fail', a.T.current());
            a.T.stop(false, true);

            a = await toOn({ typhoon: 'off' }); a.click('go'); await settleN(); a.click('no'); await settleN();
            check('(§23) Y1 [괜찮아요 …] → 켜지 않고 테스트 알림(R1)으로 — 거절 단추가 알림을 보내지 않는다', a.T.current() === 'push-test' && a.zs.tySets === 0 && a.zs.ty === false && a.net.calls.length === 0, a.T.current());
            a.click('prev'); await settleN();
            check('(§23) 거절한 뒤 R1 [이전] → 켜졌어요 단추가 종전 글(「다음: 테스트 알림 받아 보기」) — 이번 튜토리얼에서는 다시 묻지 않는다', a.T.current() === 'push-on' && /다음: 테스트 알림 받아 보기/.test(a.html()), a.T.current());
            a.click('go'); await settleN();
            check('(§23) 거절한 뒤 켜졌어요 [다음] → 태풍 물음을 다시 띄우지 않고 테스트 알림(R1)', a.T.current() === 'push-test' && a.zs.tySets === 0, a.T.current());
            a.click('later'); await settleN(); a.T.goto('zone-done'); await settleN();
            check('(§23) 거절 → 조석까지 간 뒤 관심해역 저장 화면으로 돌아오면 단추는 「다음: 조석 확인」(태풍 물음 예고 「다음」이 아니다)', a.T.current() === 'zone-done' && /data-a="go">다음: 조석 확인<\/button>/.test(a.html()), a.html().slice(-200));
            a.click('go'); await settleN();
            check('(§23) 거절한 사람이 되돌아가 다시 지나가도 태풍 물음·테스트 화면이 또 나오지 않는다 → 바로 조석', a.T.current() === 'tide-tab' && a.zs.tySets === 0 && a.net.calls.length === 0, a.T.current());
            a.T.goto('push-typhoon'); await settleN();
            check('(§23) 거절한 사람이 태풍 물음에 닿아도 스스로 넘긴다(묻지 않는다)', a.T.current() !== 'push-typhoon', a.T.current());
            a.T.stop(false, true);
            a = await toOn({ typhoon: 'off' });
            check('(§23) 튜토리얼을 새로 시작하면 거절 기억이 없다 — 다시 「다음」(묻는다)', /data-a="go">다음<\/button>/.test(a.html()));
            a.T.stop(false, true);

            a = await toOn({ typhoon: 'on' });
            check('(§23) 이미 태풍 알림을 켠 사람: 켜졌어요 단추는 종전대로 「다음: 테스트 알림 받아 보기」', /다음: 테스트 알림 받아 보기/.test(a.html()));
            a.click('go'); await settleN();
            check('(§23) 이미 켠 사람: 태풍 물음 없이 테스트 알림(R1)', a.T.current() === 'push-test' && a.zs.tySets === 0, a.T.current());
            a.T.goto('push-typhoon'); await settleN();
            check('(§23) 이미 켠 사람이 태풍 물음에 닿아도 스스로 넘긴다', a.T.current() === 'push-test', a.T.current());
            a.T.stop(false, true);

            a = await toOn({ typhoon: 'off', selfTest: false }); a.click('go'); await settleN(); a.click('on'); await settleN();
            check('(§23) 테스트 알림을 못 보내는 기기: Y2 에 테스트 단추 없이 「다음: 조석 확인」', a.T.current() === 'push-typhoon-on' && !/data-a="send"/.test(a.html()) && /data-a="go">다음: 조석 확인</.test(a.html()), a.T.current());
            a.click('go'); await settleN();
            check('(§23) → 조석', a.T.current() === 'tide-tab', a.T.current());
            a.T.stop(false, true);

            a = await toOn({ typhoon: 'fail' }); a.click('go'); await settleN(); a.click('on'); await settleN();
            check('(§23) 켜기가 저장되지 않으면 「켰어요」로 가지 않는다(그 화면 그대로)', a.T.current() === 'push-typhoon' && a.zs.tySets === 1 && a.zs.ty === false, a.T.current());
            a.T.goto('push-typhoon-on'); await settleN();
            check('(§23) 켜지 않았는데 「켰어요」에 닿으면 스스로 넘긴다', a.T.current() !== 'push-typhoon-on', a.T.current());
            a.T.stop(false, true);

            // 이미 알림을 받는 기기(② 가 없다) — 관심해역 저장 다음에 한 번 묻는다. 테스트 알림은 없다.
            a = mkApp({ st: 'granted', typhoon: 'off' }); a.T.start({ fresh: true }); await settleN(); a.T.goto('zone-done'); await settleN();
            check('(§23) 이미 받는 기기 · 태풍 꺼짐: 관심해역 저장 화면 단추는 「다음」', /data-a="go">다음<\/button>/.test(a.html()) && !/다음: 조석 확인/.test(a.html()));
            a.click('go'); await settleN();
            check('(§23) 이미 받는 기기: [다음] → 태풍 물음(Y1) · 진행 막대 없음(3칸 기기) · 허용 창은 안 뜬다', a.T.current() === 'push-typhoon' && !/sgt-prog/.test(a.html()) && a.perm.asked === 0, a.T.current());
            a.click('on'); await settleN();
            check('(§23) 이미 받는 기기: 켰어요(Y2)에 테스트 단추 없이 「다음: 조석 확인」', a.T.current() === 'push-typhoon-on' && a.zs.ty === true && !/data-a="send"/.test(a.html()) && /data-a="go">다음: 조석 확인</.test(a.html()), a.T.current());
            a.click('go'); await settleN();
            check('(§23) 이미 받는 기기: → 조석 · 서버에 테스트 알림을 부탁하지 않았다', a.T.current() === 'tide-tab' && a.net.calls.length === 0, a.T.current());
            a.T.goto('zone-done'); await settleN();
            check('(§23) 켠 뒤 다시 저장 화면에 오면 단추는 「다음: 조석 확인」(다시 묻지 않는다)', /다음: 조석 확인/.test(a.html()));
            a.click('go'); await settleN();
            check('(§23) 켠 뒤에는 태풍 물음 없이 조석으로', a.T.current() === 'tide-tab' && a.zs.tySets === 1, a.T.current());
            a.T.stop(false, true);

            a = mkApp({ st: 'granted', typhoon: 'off' }); a.T.start({ fresh: true }); await settleN(); a.T.goto('zone-done'); await settleN(); a.click('skip'); await settleN();
            check('(§23) 이미 받는 기기 [건너뛰기] → 태풍 물음은 거친다', a.T.current() === 'push-typhoon', a.T.current());
            a.click('no'); await settleN();
            check('(§23) → [괜찮아요 …] → 켜지 않고 해양기상정보로(조석을 넘긴다) · 테스트 화면 없음', a.T.current() === 'wx-menu' && a.zs.ty === false, a.T.current());
            a.T.stop(false, true);

            a = mkApp({ st: 'granted', typhoon: 'on' }); a.T.start({ fresh: true }); await settleN(); a.T.goto('zone-done'); await settleN();
            check('(§23) 이미 받는 기기 · 이미 켬: 저장 화면 단추 「다음: 조석 확인」', /다음: 조석 확인/.test(a.html()));
            a.click('go'); await settleN();
            check('(§23) 이미 받는 기기 · 이미 켬: 묻지 않고 조석으로', a.T.current() === 'tide-tab', a.T.current());
            a.T.stop(false, true);

            a = mkApp({ st: 'granted', typhoon: 'off', pushOff: true }); a.T.start({ fresh: true }); await settleN(); a.T.goto('zone-done'); await settleN();
            check('(§23) 알림을 꺼 둔 기기(푸시 알림 받기 끔): 저장 화면 단추 「다음: 조석 확인」', /다음: 조석 확인/.test(a.html()));
            a.click('go'); await settleN();
            check('(§23) 알림을 꺼 둔 기기: 태풍을 묻지 않는다', a.T.current() === 'tide-tab' && a.zs.tySets === 0, a.T.current());
            a.T.stop(false, true);

            a = mkApp({ st: 'denied', typhoon: 'off' }); a.T.start({ fresh: true }); await settleN(); a.T.goto('zone-done'); await settleN(); a.click('go'); await settleN();
            check('(§23) 휴대폰이 알림을 막은 기기: 태풍 물음이 아니라 「알림이 꺼져 있어요」', a.T.current() === 'push-denied', a.T.current());
            a.click('go'); await settleN();
            check('(§23) → [알림 없이 계속하기] → 태풍을 묻지 않고 조석으로', a.T.current() === 'tide-tab' && a.zs.tySets === 0, a.T.current());
            a.T.stop(false, true);

            a = mkApp({ st: 'granted', typhoon: 'off' }); a.T.start({ fresh: true }); await settleN();
            a.T.goto('zone-done'); await settleN(); a.seen.ctx.data.savedZones = ['a']; a.seen.ctx.data.only = 'zone'; a.T.goto('zone-done'); await settleN();
            check('(§23) 설정의 [지도에서 고르기] 길: 단추는 「완료」', /data-a="go">완료</.test(a.html()));
            a.click('go'); await settleN();
            check('(§23) 설정의 [지도에서 고르기] 길: [완료] 에서 끝난다(태풍을 묻지 않는다)', !a.T.isActive() && a.zs.tySets === 0);
        }
    }

    console.log('[8] 아이폰·아이패드 홈 화면 앱 — 웹 푸시 손잡이(설계 §20 · 사용자 2026-12-13 「아이폰도 이제 푸시알림 정상 작동하게 공개하자.」)');
    {
        const settleN = async (n) => { for (let i = 0; i < (n || 12); i++) await settle(); };
        const EP = 'https://web.push.apple.com/EP1';
        /** 아이폰 홈 화면 앱 한 대 — window.SeagnalWebPush(설정 창과 같은 함수)·알림 권한·서비스워커 구독을 가짜로 꽂는다. 시험용 손잡이(T._push.adapter)는 꽂지 않는다. */
        const mkIos = (o) => {
            const w = makeWorld('index2');
            const wp = { open: o.open !== false, known: false, fetched: 0, enabled: 0, resent: 0, replies: (o.enable || [{ ok: true }]).slice() };
            w.ctx.navigator = {
                userAgent: o.ua || 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
                webdriver: false, standalone: o.standalone !== false, maxTouchPoints: 5,
                serviceWorker: { getRegistration: () => Promise.resolve({ pushManager: { getSubscription: () => Promise.resolve(o.noSub ? null : { endpoint: EP }) } }) }
            };
            w.ctx.location = { host: 'seagnal-server.fly.dev', origin: 'https://seagnal-server.fly.dev' };     // 「사파리로 열어 주세요」 화면이 주소를 보인다
            w.window.Notification = { permission: o.perm || 'default' };
            if (o.mark) w.store.web_push_subscribed_v1 = '1';
            w.window.SeagnalWebPush = {
                MARK_KEY: 'web_push_subscribed_v1', isIosDevice: () => true,
                active: () => o.active !== false, supported: () => o.supported !== false,
                visible: () => o.active !== false && ((wp.known && wp.open) || w.store.web_push_subscribed_v1 === '1'),   // 설정 창과 같은 판정의 흉내
                fetchStatus: () => { wp.fetched++; wp.known = true; return Promise.resolve(wp.open); },
                enable: () => {
                    wp.enabled++;
                    const r = wp.replies.length > 1 ? wp.replies.shift() : wp.replies[0];
                    const done = () => {
                        if (r.ok) { w.store.web_push_subscribed_v1 = '1'; w.window.Notification.permission = 'granted'; }
                        if (r.reason === 'denied') w.window.Notification.permission = 'denied';
                        return r;
                    };
                    // wp.hold 이면 답을 붙잡아 둔다 — 시험이 wp.release() 로 놓는다(등록하는 동안 일어나는 일을 보려고)
                    if (wp.hold) return new Promise(ok => { wp.release = () => ok(done()); });
                    return Promise.resolve(done());
                },
                resend: () => { wp.resent++; return Promise.resolve('sent'); }
            };
            const docL = {};
            w.ctx.document.addEventListener = (t, fn) => { (docL[t] = docL[t] || []).push(fn); };
            w.ctx.document.removeEventListener = (t, fn) => { docL[t] = (docL[t] || []).filter(f => f !== fn); };
            w.ctx.document.visibilityState = 'visible';
            w.ctx.setTimeout = fn => { setImmediate(fn); return 0; };
            const zs = { target: 'interest', sets: [] };
            w.window.ZoneSetupApi = {
                pushTarget: () => zs.target, pushOn: () => true, currentZones: () => [], allZones: () => ['a', 'b'],
                setPushInterest: () => { zs.target = 'interest'; zs.sets.push('interest'); }, setPushAll: () => { zs.target = 'all'; zs.sets.push('all'); }, saveZones: () => true
            };
            const net = { calls: [], replies: (o.replies || []).slice() };
            w.ctx.fetch = (url, opt) => {
                net.calls.push({ url, body: opt && opt.body });
                const r = net.replies.length ? net.replies.shift() : { status: 200, body: { success: true } };
                return Promise.resolve({ status: r.status, ok: r.status === 200, json: () => Promise.resolve(r.body) });
            };
            w.load('client/js/onboarding/tutorial_core.js');
            const T = w.window.SeagnalTutorial;
            const seen = { root: null }, add = T.add;
            T.add = arr => { arr.forEach(st => { const r = st.render; st.render = function (root, c) { seen.root = root; seen.ctx = c; return r.apply(this, arguments); }; }); return add(arr); };
            w.load('client/js/onboarding/tutorial_zone.js');
            T.add([{ id: 'tide-tab', group: 'tide', full: true, render() {} }, { id: 'wx-menu', group: 'wx', full: true, render() {} }, { id: 'done', full: true, render() {} }]);
            // 누른 단추 — 실패 문구를 단추 바로 위에 넣을 수 있게 부모를 단다
            const btn = { disabled: false, previousElementSibling: null, notes: [] };
            btn.parentNode = { insertBefore: (el, ref) => { btn.notes.push(el); btn.previousElementSibling = el; } };
            const click = a => seen.root.onclick({ target: Object.assign(btn, { getAttribute: k => (k === 'data-a' ? a : null), closest: () => ({ getAttribute: () => a }) }) });
            const visible = () => (docL.visibilitychange || []).forEach(f => f());
            return { w, T, wp, zs, net, seen, btn, click, visible, html: () => seen.root.innerHTML };
        };
        const toPush = async (a) => { a.T.start({ fresh: true }); await settleN(); a.T.goto('zone-done'); await settleN(); };

        // 사파리 탭·다른 브라우저 안내는 서버 「웹 구독 받기」가 켜져 있을 때만(독립 검토 2026-12-13 — 꺼진 채 안내하면 따라 한 사람이 알림을 켤 길이 없다)
        const CRI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/125.0 Mobile/15E148 Safari/604.1';
        let a = mkIos({ active: false, standalone: false });
        a.T.start({ fresh: true }); await settleN();
        check('사파리 탭 + 스위치 켜짐 → 「홈 화면에 추가」 묻는 화면부터(스위치를 읽고)', a.T.current() === 'ios-ask' && a.wp.fetched === 1, { cur: a.T.current(), f: a.wp.fetched });
        a.T.stop(false, true);
        a = mkIos({ active: false, standalone: false, open: false });
        a.T.start({ fresh: true }); await settleN();
        check('사파리 탭 + 스위치 꺼짐 → 안내 없이 평소 환영 화면', a.T.current() === 'welcome' && /처음 오셨나요|제대로 사용 중이신가요/.test(a.html()), a.T.current());
        a.T.stop(false, true);
        a = mkIos({ active: false, standalone: false, ua: CRI });
        a.T.start({ fresh: true }); await settleN();
        check('아이폰 크롬 + 스위치 켜짐 → 「사파리로 열어 주세요」', a.T.current() === 'ios-other', a.T.current());
        a.T.stop(false, true);
        a = mkIos({ active: false, standalone: false, ua: CRI, open: false });
        a.T.start({ fresh: true }); await settleN();
        check('아이폰 크롬 + 스위치 꺼짐 → 평소 환영 화면', a.T.current() === 'welcome', a.T.current());
        a.T.stop(false, true);
        a = mkIos({});
        a.T.start({ fresh: true }); await settleN();
        check('홈 화면 앱은 안내 대상이 아니다 → 환영 화면 · 여기서는 스위치를 읽지 않는다', a.T.current() === 'welcome' && a.wp.fetched === 0, { cur: a.T.current(), f: a.wp.fetched });
        a.T.stop(false, true);

        a = mkIos({ active: false });
        await toPush(a);
        check('홈 화면 앱이 아니면(사파리 탭 등) 알림 손잡이 없음 → ② 없이 「다음: 조석 확인」 · 서버도 안 묻는다', /다음: 조석 확인/.test(a.html()) && a.wp.fetched === 0, a.wp);
        a.T.stop(false, true);

        a = mkIos({ open: false });
        await toPush(a);
        check('서버 「웹 구독 받기」가 꺼져 있으면(관리자·이미 구독한 기기 아님) ② 없음 — 스위치를 한 번 읽어 보고', /다음: 조석 확인/.test(a.html()) && a.wp.fetched >= 1 && a.wp.enabled === 0, a.wp);
        a.T.stop(false, true);

        a = mkIos({ supported: false });
        await toPush(a);
        check('웹 푸시가 없는 판(iOS 16.4 미만 등)이면 ② 없음', /다음: 조석 확인/.test(a.html()));
        a.T.stop(false, true);

        a = mkIos({ perm: 'granted', mark: true });
        await toPush(a);
        check('이미 구독한 기기(권한 허용 + 등록 표시) → ② 없음 · 스위치를 다시 읽지 않는다', /다음: 조석 확인/.test(a.html()) && a.wp.fetched === 0, a.wp);
        a.T.stop(false, true);

        a = mkIos({ perm: 'granted' });
        await toPush(a);
        check('권한은 있는데 등록 표시가 없는 기기(지난번 등록이 끊김) → ② 를 보인다', /다음: 특보 알림 받기/.test(a.html()));
        a.T.stop(false, true);

        // 처음 — 끝까지
        a = mkIos({});
        await toPush(a);
        check('처음 온 홈 화면 앱(스위치 켜짐) → 「다음: 특보 알림 받기」', /다음: 특보 알림 받기/.test(a.html()));
        a.click('go'); await settleN();
        check('② 시작에 「테스트 알림 받아 보기」가 있다(이 기기 주소를 알 수 있다)', a.T.current() === 'push-start' && /테스트 알림 받아 보기/.test(a.html()), a.T.current());
        a.click('go'); await settleN();
        check('허용 안내는 아이폰 허용 창 그림', a.T.current() === 'push-why' && /‘SEA:GNAL’에서 알림을 보내고자 합니다/.test(a.html()));
        a.click('ask');
        check('★[알림 허용하러 가기]를 누른 그 자리에서(기다림 없이) 구독 함수를 부른다 — 아이폰은 누른 동작 안에서만 창이 뜬다', a.wp.enabled === 1, a.wp);
        await settleN();
        check('허용·등록 끝 → 「알림이 켜졌어요」', a.T.current() === 'push-on', a.T.current());
        a.click('go'); await settleN(); a.click('send'); await settleN();
        const c0 = a.net.calls.find(c => c.url === '/api/push/self-test') || {};
        check('테스트 알림은 이 기기 구독 주소(endpoint) 하나만 보낸다', c0.body === JSON.stringify({ endpoint: EP }) && a.T.current() === 'push-test-sent', a.net.calls);
        a.T.stop(false, true);

        // 테스트 알림 — 서버가 「아직 등록 안 됨」이면 설정을 한 번 더 보낸 뒤 다시
        a = mkIos({ replies: [{ status: 404, body: { code: 'not_registered' } }] });
        await toPush(a); a.click('go'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN(); a.click('go'); await settleN();
        a.click('send'); await settleN(20);
        check('테스트 알림 「아직 등록 안 됨」 → 설정을 서버에 한 번 더 보내고(resend) 다시 → 보냈어요', a.wp.resent === 1 && a.T.current() === 'push-test-sent' &&
            a.net.calls.filter(c => c.url === '/api/push/self-test').length === 2, { resent: a.wp.resent, cur: a.T.current() });
        a.T.stop(false, true);

        // 허용했는데 서버 등록이 안 됨 — 까닭을 보이고 그 자리에 남는다 → 다시 누르면 된다
        a = mkIos({ enable: [{ ok: false, reason: 'server', message: '서버에 등록하지 못했습니다. 다시 눌러 주세요.' }, { ok: true }] });
        await toPush(a); a.click('go'); await settleN(); a.click('go'); await settleN();
        a.click('ask'); await settleN();
        check('허용 뒤 등록 실패 → 허용 안내 그대로 · 단추 위에 까닭 · 단추 다시 누를 수 있음', a.T.current() === 'push-why' && a.btn.notes.length === 1 &&
            a.btn.notes[0].textContent === '서버에 등록하지 못했습니다. 다시 눌러 주세요.' && a.btn.disabled === false, { cur: a.T.current(), notes: a.btn.notes.length, dis: a.btn.disabled });
        a.click('ask'); await settleN();
        check('다시 누르면 → 등록 → 「알림이 켜졌어요」(까닭 줄은 하나 그대로 — 늘지 않는다)', a.T.current() === 'push-on' && a.wp.enabled === 2 && a.btn.notes.length === 1, a.T.current());
        a.T.stop(false, true);

        // 허용 안 함 → 꺼져 있어요(아이폰 길) → 설정에서 허용하고 돌아옴 → 단추를 보이고, 누르면 등록
        a = mkIos({ enable: [{ ok: false, reason: 'denied', message: 'x' }, { ok: true }] });
        await toPush(a); a.click('go'); await settleN(); a.click('go'); await settleN();
        a.click('ask'); await settleN();
        check('[허용 안 함] → 「알림이 꺼져 있어요」 · 아이폰 설정 길 · 「휴대폰 설정 열기」 단추 없음(웹에서 여는 길 확인 못 함)',
            a.T.current() === 'push-denied' && /아이폰 설정 › 알림/.test(a.html()) && !/휴대폰 설정 열기/.test(a.html()) && !/다시 허용 창 열기/.test(a.html()), a.T.current());
        a.visible(); await settleN();
        check('설정을 안 바꾸고 돌아오면 그대로', a.T.current() === 'push-denied' && !/다시 허용 창 열기/.test(a.html()) && a.wp.enabled === 1);
        a.w.window.Notification.permission = 'granted';
        a.visible(); await settleN();
        // 사용자 2026-12-14 「설정에서 알림 허용을 하면 다시 허용 창 열기를 할 필요 없는거 아니야 ?」 → 「추천대로 하는게 좋겠어. 1번으로 해서 업데이트하고 시험해보자」
        check('★설정에서 허용하고 돌아오면 → 누르지 않아도 저절로 등록 → 「알림이 켜졌어요」(등록 한 번)', a.T.current() === 'push-on' && a.wp.enabled === 2, { cur: a.T.current(), wp: a.wp });
        a.T.stop(false, true);

        // 저절로 한 등록을 아이폰이 받아 주지 않으면 → 그때만 단추 [알림 켜기 마치기](창 없이 등록만)
        a = mkIos({ enable: [{ ok: false, reason: 'denied', message: 'x' }, { ok: false, reason: 'subscribe_failed', message: '알림 구독을 만들지 못했습니다: NotAllowedError' }, { ok: true }] });
        await toPush(a); a.click('go'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN();
        a.w.window.Notification.permission = 'granted';
        a.visible(); await settleN();
        check('저절로 등록 실패 → 「알림이 꺼져 있어요」에 「아래 단추를 눌러 알림 켜기를 마쳐 주세요」 + [알림 켜기 마치기]',
            a.T.current() === 'push-denied' && /이 기기의 알림은 허용되어 있어요[^<]*<b[^>]*>아래 단추를 눌러 알림 켜기를 마쳐 주세요/.test(a.html()) && /data-a="ask">알림 켜기 마치기/.test(a.html()) &&
            !/다시 허용 창 열기/.test(a.html()) && a.wp.enabled === 2, { cur: a.T.current(), wp: a.wp });
        a.click('ask'); await settleN();
        check('그 단추 → 등록 → 「알림이 켜졌어요」', a.T.current() === 'push-on' && a.wp.enabled === 3, a.T.current());
        a.T.stop(false, true);

        // 등록하는 동안 — 「켜는 중」 · 돌아오기가 여러 번 와도 한 번만
        a = mkIos({ enable: [{ ok: false, reason: 'denied', message: 'x' }, { ok: true }] });
        await toPush(a); a.click('go'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN();
        a.w.window.Notification.permission = 'granted';
        a.wp.hold = true;
        a.visible(); a.visible(); await settleN(); a.visible(); await settleN();
        check('등록하는 동안 「알림을 켜는 중이에요…」 · 단추 없음 · [기다리지 않고 계속하기] · 돌아오기 세 번에도 등록은 한 번',
            a.T.current() === 'push-denied' && /알림을 켜는 중이에요/.test(a.html()) && !/data-a="ask"/.test(a.html()) &&
            /data-a="go">기다리지 않고 계속하기/.test(a.html()) && !/알림 없이 계속하기/.test(a.html()) && a.wp.enabled === 2,
            { cur: a.T.current(), wp: a.wp.enabled });
        a.wp.release(); await settleN();
        check('→ 등록 끝나면 「알림이 켜졌어요」', a.T.current() === 'push-on', a.T.current());
        a.T.stop(false, true);

        // 등록하는 동안 다른 화면으로 가면 — 답이 와도 화면을 바꾸지 않는다
        a = mkIos({ enable: [{ ok: false, reason: 'denied', message: 'x' }, { ok: true }] });
        await toPush(a); a.click('go'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN();
        a.w.window.Notification.permission = 'granted';
        a.wp.hold = true;
        a.visible(); await settleN();
        a.click('go'); await settleN();
        // 독립 검토 2026-12-14 중간 1: 켜는 중에 누른 것은 「알림 없이」가 아니다 — 등록은 끝까지 가므로(설정에서 직접 켰다) 「알림 없이」 표시를 남기지 않는다
        check('등록하는 동안 [기다리지 않고 계속하기] → 조석으로 · 「알림 없이」 표시 안 남김', a.T.current() === 'tide-tab' && !a.w.store.seagnal_push_no_ask_v1,
            { cur: a.T.current(), noAsk: a.w.store.seagnal_push_no_ask_v1 });
        a.wp.release(); await settleN();
        check('→ 그 뒤 등록 답이 와도 조석 그대로(「켜졌어요」로 끌고 가지 않는다) · 등록은 끝까지 감(서버 명단 표시)', a.T.current() === 'tide-tab' &&
            a.seen.ctx.data.pushAutoBusy === false && a.w.store.web_push_subscribed_v1 === '1', { cur: a.T.current(), mark: a.w.store.web_push_subscribed_v1 });
        a.T.stop(false, true);

        // 저절로 한 등록의 답이 「거절」이면(그 사이 설정에서 다시 끔) — 단추 없이 설정 길 안내 그대로, 다음 돌아오기에 다시 시도할 수 있다
        a = mkIos({ enable: [{ ok: false, reason: 'denied', message: 'x' }, { ok: false, reason: 'denied', message: 'x' }, { ok: true }] });
        await toPush(a); a.click('go'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN();
        a.w.window.Notification.permission = 'granted';
        a.visible(); await settleN();
        check('저절로 등록의 답이 거절 → 「알림이 꺼져 있어요」 설정 길 안내 · 단추 없음', a.T.current() === 'push-denied' && /아이폰 설정 › 알림/.test(a.html()) &&
            !/data-a="ask"/.test(a.html()) && a.wp.enabled === 2 && !a.seen.ctx.data.pushReask, { cur: a.T.current(), wp: a.wp.enabled });
        a.w.window.Notification.permission = 'granted';
        a.visible(); await settleN();
        check('→ 설정에서 다시 켜고 돌아오면 다시 저절로 등록 → 「알림이 켜졌어요」', a.T.current() === 'push-on' && a.wp.enabled === 3, { cur: a.T.current(), wp: a.wp.enabled });
        a.T.stop(false, true);

        // 권한이 아직 허용이 아닌데 돌아오면(아이폰) — 저절로 부르지 않는다(부르면 허용 창이 느닷없이 뜬다) → 종전대로 [다시 허용 창 열기]
        a = mkIos({ enable: [{ ok: false, reason: 'denied', message: 'x' }, { ok: true }] });
        await toPush(a); a.click('go'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN();
        a.w.window.Notification.permission = 'default';
        a.visible(); await settleN();
        check('권한이 허용이 아닌 채(\'default\') 돌아오면 → 저절로 등록하지 않고 [다시 허용 창 열기]', a.T.current() === 'push-denied' &&
            /data-a="ask">다시 허용 창 열기/.test(a.html()) && a.wp.enabled === 1, { cur: a.T.current(), wp: a.wp.enabled });
        a.T.stop(false, true);

        // 이미 거절해 둔 기기 / 창에 답하지 않음
        a = mkIos({ perm: 'denied' });
        await toPush(a);
        check('이미 거절해 둔 기기 → 「다음: 특보 알림 받기」(꺼져 있어요로 안내)', /다음: 특보 알림 받기/.test(a.html()));
        a.click('go'); await settleN();
        check('→ ② 시작이 곧바로 「알림이 꺼져 있어요」로', a.T.current() === 'push-denied', a.T.current());
        a.T.stop(false, true);
        a = mkIos({ enable: [{ ok: false, reason: 'dismissed', message: 'x' }] });
        await toPush(a); a.click('go'); await settleN(); a.click('go'); await settleN(); a.click('ask'); await settleN();
        check('창에 답하지 않음 → 「알림이 꺼져 있어요」 + [다시 허용 창 열기]', a.T.current() === 'push-denied' && /다시 허용 창 열기/.test(a.html()), a.T.current());
        a.T.stop(false, true);

        // 설정 창과 같은 함수만 부른다(웹 푸시 파일을 고치지 않는다)
        const zone = read('client/js/onboarding/tutorial_zone.js');
        const wpp = zone.slice(zone.indexOf('function webPushPerm('), zone.indexOf('function pushState('));
        check('아이폰 손잡이는 SeagnalWebPush 의 공개 함수만 쓴다', /W\.enable\(\)/.test(wpp) && /W\.resend\(\)/.test(wpp) && /W\.fetchStatus\(\)/.test(wpp) && /W\.visible\(\)/.test(wpp) && !/fetch\('/.test(wpp));
        check('종전 계획의 SeagnalTutorial.iosPush 는 더 읽지 않는다', !/T\.iosPush/.test(zone));
    }

    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
