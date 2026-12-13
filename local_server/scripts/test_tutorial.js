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
            setAttribute() {}, getAttribute() { return null; }, addEventListener() {}, removeEventListener() {},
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
        check('「지난번엔 여기까지」 글에 묶음·순번·제목', got && got.text === '조석 즐겨찾기 3/3 — 스위치 켜기', got);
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
        check('홈 화면 안내 — 지금은 꺼져 있다(웹 푸시 일반 구독과 같은 배포에서 켠다)', H && H.on === false);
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
            /a === 'go'\) \{ pushNoAsk\(\); pushLeave\(ctx\); \}/.test(zone) && /a === 'no'\) \{ pushNoAsk\(\);/.test(zone) && /localStorage\.setItem\('seagnal_push_no_ask_v1', '1'\)/.test(zone));
        check('앱은 그 표시가 있으면 안내 창도 시스템 허용 창도 띄우지 않는다(묻기 전 상태일 때)',
            /if \(permStatus\.receive === 'prompt' && localStorage\.getItem\('seagnal_push_no_ask_v1'\)\) \{[^}]*console\.log[^}]*\} else if \(permStatus\.receive === 'prompt'\) \{/.test(cap));
        const hold = cap.indexOf('holdPushAsk()'), popup = cap.indexOf('showCustomPopup', cap.indexOf('if (!hasAskedBefore) {'));
        check('앱 첫 실행 안내 창보다 앞에서 미룰지 본다', hold > cap.indexOf('if (!hasAskedBefore) {') && hold < popup, { hold, popup });
        const perm = cap.slice(cap.indexOf('window.SeagnalPushPerm = {'), cap.indexOf('window.SeagnalPushPerm = {') + 1500);
        check('권한 손잡이는 허용되면 등록까지 한다', /push_permission_asked/.test(perm) && /register\(\)/.test(perm) && /autoEnableMasterOnGrant/.test(perm));
        const ask = zone.slice(zone.indexOf('function pushAsk('), zone.indexOf('function pushLeave('));
        check('시스템 창은 단추를 누른 자리에서만 부른다', (zone.match(/if \(a === 'ask'\) pushAsk\(ctx, e\.target\)/g) || []).length === 3 && (zone.match(/pushAsk\(ctx/g) || []).length === 4 && /\.request\(\)/.test(ask));
        check('허용이 아니면 모두 「알림이 꺼져 있어요」로 — 처음 거절(다시 물을 수 있음)도 안내 없이 넘기지 않는다',
            /ctx\.data\.pushResult = 'denied'; ctx\.data\.pushReask = \(st === 'prompt'\);/.test(ask) && !/else pushLeave\(ctx\);/.test(ask) && /data-a="ask">다시 허용 창 열기/.test(zone));
        check('닫기 전 붙잡기는 첫 실행 + 아직 안 물음일 때만', /if \(!ctx\.data\.firstRun \|\| ctx\.data\.pushAsked \|\| !pushPerm\(\)\) return null;/.test(zone));
        for (const id of ['push-why', 'push-on', 'push-denied', 'push-skip'])
            check(id + ' 는 차례 밖 화면이다', new RegExp("id: '" + id + "', full: true, title: '[^']+', skipOnPrev: true, noSave: true").test(zone));
        check('관심해역을 저장하면 알림 대상을 「관심 해역」으로 맞춘다(직접 [모든 해역]을 고른 뒤는 빼고)',
            /A\.pushTarget\(\) === 'all' && !ctx\.data\.pushAllChosen\) A\.setPushInterest\(\)/.test(zone));
        check('「모든 해역」은 추천하지 않는다고 말한다', /모든 해역 알림 받기/.test(zone) && /추천하지 않아요/.test(zone));
        check('알림 대상 손잡이 둘', /setPushInterest: _setPushInterest/.test(zs) && /setPushAll: function \(\) \{ _setPushTarget\('all'\); \}/.test(zs));
        check('브라우저 접속자에게는 알림 대상을 말하지 않는다', /var ask = !!\(names\.length && A && A\.pushOn\(\)\);/.test(zone));
    }

    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
