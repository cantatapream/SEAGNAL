/**
 * ============================================================================
 * 파일명: local_server/scripts/test_web_push_general.js
 * 역할  : 아이폰·아이패드 홈 화면 앱의 일반 웹 푸시 구독(client/js/push/web_push_general.js)을 가짜 브라우저로 본다.
 *         설계서 client/js/push/web_push_stage2.design.md §5 「대기·중간 상태」 표의 행마다 사례 하나씩(행 번호를 이름에 적는다).
 * ----------------------------------------------------------------------------
 * [연계] 시험 대상: client/js/push/web_push_general.js · 연결(settings.js · capacitor-plugins.js · zone_setup.js · ai_chat.js · web_push.js · index2.html)
 *        나를 쓰는 곳: scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사 — 네트워크·실제 브라우저를 쓰지 않는다. 실제 아이폰에서 알림이 뜨는지는 이 검사가 보지 않는다(실기 시험 항목).
 * [실행] node local_server/scripts/test_web_push_general.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '../..');
const SRC = fs.readFileSync(path.join(root, 'client/js/push/web_push_general.js'), 'utf8');
let pass = 0, fail = 0;
/** 사례 하나. @param {string} name @param {boolean} cond @param {*} [extra] */
function check(name, cond, extra) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + ' ' + (extra === undefined ? '' : JSON.stringify(extra))); } }

const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const UA_IPAD_AS_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const UA_CRIOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';

/**
 * 가짜 브라우저 하나를 만들고 그 안에서 시험 대상을 읽는다.
 * @param {object} o ua·touch·standalone·native·perm(권한 창의 답)·sub(이미 있는 브라우저 구독)·subscribeFail·gateOpen·postStatus·postCode·store(저장소 처음 값)·noZones·noPush
 * @returns {{W:object, api:object, posts:Array, store:object, state:object}}
 */
function make(o) {
    o = o || {};
    const store = Object.assign({}, o.store || {});
    const posts = [];
    const state = { sub: o.sub || null, asked: 0, subscribed: 0, order: [] };
    const W = {
        navigator: {
            userAgent: o.ua || UA_IPHONE, maxTouchPoints: o.touch === undefined ? 5 : o.touch, standalone: o.standalone !== false,
            serviceWorker: {
                getRegistration: async () => reg, get ready() { return Promise.resolve(reg); }
            }
        },
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
        sessionStorage: { getItem: () => null },
        matchMedia: () => ({ matches: false }),
        Notification: { permission: o.permNow || 'default', requestPermission: () => { state.asked++; state.order.push('ask'); const p = o.perm || 'granted'; W.Notification.permission = p; return Promise.resolve(p); } },
        PushManager: function () {},
        atob: (s) => Buffer.from(s, 'base64').toString('binary'),
        setTimeout: () => 0,
        fetch: async (url, init) => {
            state.order.push('fetch:' + url);
            if (url === '/api/web-subscribe-status') return { ok: true, status: 200, json: async () => ({ open: !!o.gateOpen }) };
            if (url === '/api/vapid-public-key') return { ok: true, status: 200, json: async () => ({ publicKey: 'AAAA' }) };
            if (url === '/api/subscribe') {
                posts.push({ headers: init.headers, body: JSON.parse(init.body) });
                if (o.postThrow) throw new Error('net');
                const st = o.postStatus || 200;
                return { ok: st === 200, status: st, json: async () => (o.postCode ? { code: o.postCode } : { success: true }) };
            }
            throw new Error('모르는 주소 ' + url);
        },
        SeagnalPushZones: o.noZones ? undefined : { selected: (opt, us) => (opt.target === 'all' ? ['A', 'B', 'C'] : ['A', 'B', 'C'].filter(z => us[z] !== false)) }
    };
    if (o.native) W.Capacitor = { isNativePlatform: () => true };
    if (o.noPush) delete W.PushManager;
    const mkSub = (ep) => ({ endpoint: ep, toJSON: () => ({ endpoint: ep, keys: { p256dh: 'p', auth: 'a' } }) });
    if (state.sub) state.sub = mkSub(state.sub);
    const reg = { pushManager: {
        getSubscription: async () => state.sub,
        subscribe: async () => { state.subscribed++; if (o.subscribeFail) { const e = new Error('푸시 서비스 오류'); e.name = 'AbortError'; throw e; } state.sub = mkSub('https://web.push.apple.com/NEW'); return state.sub; }
    } };
    W.window = W;
    vm.runInNewContext(SRC, W);
    return { W, api: W.SeagnalWebPush, posts, store, state };
}
const NS = 'notificationSettings_v1', MARK = 'web_push_subscribed_v1';
const master = (store) => { try { return JSON.parse(store[NS] || '{}').master; } catch (_) { return undefined; } };

(async () => {
    console.log('[1] 누구인가 — 아이폰·아이패드 홈 화면 앱만');
    let t = make();
    check('아이폰 글자 → 아이폰', t.api.isIosDevice(UA_IPHONE, 5) === true);
    check('맥 글자 + 터치 여러 점 → 아이패드로 본다', t.api.isIosDevice(UA_IPAD_AS_MAC, 5) === true && t.api.isIpad(UA_IPAD_AS_MAC, 5) === true);
    check('맥 글자 + 터치 없음 → 맥 컴퓨터(PC)', t.api.isIosDevice(UA_IPAD_AS_MAC, 0) === false);
    check('안드로이드 → 아님', t.api.isIosDevice(UA_ANDROID, 5) === false);
    check('아이폰 홈 화면 앱 → 대상', make().api.active() === true);
    check('아이패드(맥 글자) 홈 화면 앱 → 대상', make({ ua: UA_IPAD_AS_MAC }).api.active() === true);
    check('아이폰 사파리 탭 → 대상 아님', make({ standalone: false }).api.active() === false);
    check('안드로이드 브라우저(홈 화면 추가했어도) → 대상 아님', make({ ua: UA_ANDROID }).api.active() === false);
    check('맥 컴퓨터 → 대상 아님', make({ ua: UA_IPAD_AS_MAC, touch: 0 }).api.active() === false);
    check('앱(안드로이드 패키지) 안 → 대상 아님', make({ native: true }).api.active() === false);

    console.log('[2] 무엇이 보이나 — 공개 스위치');
    t = make(); await t.api.fetchStatus();
    check('스위치 꺼짐 + 일반 사용자 → 푸시 탭 안 보임', t.api.visible() === false);
    t = make({ store: { seagnal_admin_token: 'tok' } }); await t.api.fetchStatus();
    check('스위치 꺼짐 + 관리자 열쇠 있음 → 보임', t.api.visible() === true);
    t = make({ gateOpen: true }); await t.api.fetchStatus();
    check('스위치 켜짐 → 일반 사용자에게도 보임', t.api.visible() === true);
    t = make({ store: { [MARK]: '1' } }); await t.api.fetchStatus();
    check('스위치 꺼짐이어도 이미 구독한 기기는 보임(끌 수 있어야 한다)', t.api.visible() === true);
    t = make({ gateOpen: true, ua: UA_ANDROID }); await t.api.fetchStatus();
    check('스위치 켜짐이어도 안드로이드에는 안 보임', t.api.visible() === false && t.api.guideKind() === null);
    t = make({ gateOpen: true, standalone: false }); await t.api.fetchStatus();
    check('사파리 탭 + 스위치 켜짐 → 홈 화면 추가 안내', t.api.guideKind() === 'safari' && t.api.visible() === false);
    t = make({ gateOpen: true, standalone: false, ua: UA_CRIOS }); await t.api.fetchStatus();
    check('아이폰 크롬 + 스위치 켜짐 → 「사파리로 여세요」 안내', t.api.guideKind() === 'other');
    t = make({ standalone: false }); await t.api.fetchStatus();
    check('사파리 탭 + 스위치 꺼짐 → 안내 없음', t.api.guideKind() === null);
    t = make({ gateOpen: true }); await t.api.fetchStatus();
    check('홈 화면 앱에는 안내 없음', t.api.guideKind() === null);
    const el = { hidden: true, innerHTML: 'x' };
    t.api.renderGuide(el);
    check('안내가 없으면 카드를 비우고 숨긴다', el.hidden === true && el.innerHTML === '');
    t = make({ gateOpen: true, standalone: false }); await t.api.fetchStatus(); t.api.renderGuide(el);
    check('안내가 있으면 카드를 보인다(홈 화면에 추가 글자)', el.hidden === false && /홈 화면에 추가/.test(el.innerHTML));

    console.log('[3] 켜기 — 설계서 §5 표');
    t = make({ perm: 'denied' });
    let r = await t.api.enable();
    check('행1 「허용 안 함」 → 실패(denied) · 서버에 안 보냄 · 표시·켬 없음', !r.ok && r.reason === 'denied' && t.posts.length === 0 && !t.store[MARK] && master(t.store) !== true && /설정/.test(r.message), r);
    t = make({ perm: 'default' });
    r = await t.api.enable();
    check('행2 권한 창을 닫음 → 실패(dismissed) · 서버에 안 보냄', !r.ok && r.reason === 'dismissed' && t.posts.length === 0 && !t.store[MARK], r);
    r = await t.api.enable();
    check('행2 다시 누르면 다시 묻는다', t.state.asked === 2);
    t = make({ subscribeFail: true });
    r = await t.api.enable();
    check('행3 브라우저 구독 실패 → 실패(subscribe_failed)+이유 · 서버에 안 보냄', !r.ok && r.reason === 'subscribe_failed' && /AbortError/.test(r.message) && t.posts.length === 0 && !t.store[MARK], r);
    t = make({ postStatus: 500 });
    r = await t.api.enable();
    check('행4 서버 저장 실패 → 실패(server) · 표시·켬을 남기지 않는다', !r.ok && r.reason === 'server' && !t.store[MARK] && master(t.store) !== true && /다시 눌러/.test(r.message), r);
    t = make({ postThrow: true });
    r = await t.api.enable();
    check('행4 네트워크가 끊겨도 같은 결과(던지지 않는다)', !r.ok && r.reason === 'server' && !t.store[MARK]);
    t = make({ postStatus: 500 });
    await t.api.enable();
    const epFirst = t.state.sub.endpoint; const madeOnce = t.state.subscribed;
    r = await t.api.enable();
    check('행4 다시 누르면 남아 있는 브라우저 구독으로 이어서 보낸다(새로 만들지 않는다)', t.state.subscribed === madeOnce && t.posts[1].body.subscription.endpoint === epFirst);
    t = make({ postStatus: 400, postCode: 'platform_required' });
    r = await t.api.enable();
    check('행12 서버가 경로를 거절(400) → 「이 브라우저에서는 구독할 수 없습니다」', !r.ok && r.reason === 'platform' && /구독할 수 없습니다/.test(r.message) && !t.store[MARK], r);
    t = make({ postStatus: 403, postCode: 'web_subscribe_closed' });
    r = await t.api.enable();
    check('서버 스위치가 꺼져 있어 거절(403) → 실패(closed) · 표시 없음', !r.ok && r.reason === 'closed' && !t.store[MARK], r);
    t = make({ noPush: true });
    r = await t.api.enable();
    check('iOS 16.4 미만(푸시 기능 없음) → 실패(unsupported) · 묻지도 않는다', !r.ok && r.reason === 'unsupported' && t.state.asked === 0, r);
    t = make({ noZones: true });
    r = await t.api.enable();
    check('해역 계산 함수가 아직 없으면 보내지 않는다(zones)', !r.ok && r.reason === 'zones' && t.posts.length === 0, r);

    t = make({ store: { [NS]: JSON.stringify({ master: false, target: 'interest', typhoon: true }), weatherAppSettings_v1: JSON.stringify({ B: false }), push_master_user_off: '1' } });
    const p = t.api.enable();
    check('★권한 묻기는 기다림 없이 첫 일로 한다(누른 동작 안)', t.state.asked === 1 && t.state.order[0] === 'ask', t.state.order);
    r = await p;
    const b = t.posts[0] && t.posts[0].body;
    check('성공 → 표시 저장 + 저장소의 「푸시 알림 받기」 켬 + 「직접 껐음」 표시 지움', r.ok && t.store[MARK] === '1' && master(t.store) === true && !('push_master_user_off' in t.store), { r, store: t.store });
    check('서버로 간 내용 — 경로·구독·기기 번호·구역표 번호', b && b.platform === 'ios-pwa' && b.subscription.endpoint === 'https://web.push.apple.com/NEW' && /^dev_/.test(b.deviceId) && b.zoneSchema === 2 && !('token' in b), b);
    check('서버로 간 내용 — 관심 해역만(끈 해역 제외) · 켬 · 다른 설정 유지', b && JSON.stringify(b.zones) === '["A","C"]' && b.options.master === true && b.options.typhoon === true, b);
    check('서버로 간 내용 — 권한 낱말은 앱과 같게(granted) · 이름표에 아이폰', b && b.osPermission === 'granted' && /아이폰/.test(b.label), b);
    check('관리자 열쇠가 없으면 싣지 않는다', !('X-Admin-Token' in t.posts[0].headers));
    check('만든 기기 번호를 저장해 다음에도 같은 번호를 쓴다', t.store.seagnal_device_id === b.deviceId);
    check('구독한 기기로 읽힌다(subscribed)', t.api.subscribed() === true);
    t = make({ ua: UA_IPAD_AS_MAC, store: { seagnal_admin_token: 'ADM', seagnal_device_id: 'dev_keep' } });
    r = await t.api.enable();
    check('관리자 열쇠가 있으면 싣는다(스위치 꺼진 동안의 시험) · 있던 기기 번호 그대로 · 이름표에 아이패드', r.ok && t.posts[0].headers['X-Admin-Token'] === 'ADM' && t.posts[0].body.deviceId === 'dev_keep' && /아이패드/.test(t.posts[0].body.label), t.posts[0]);

    console.log('[4] 다시 보내기 — 설계서 §5 표');
    const on = (extra) => Object.assign({ [MARK]: '1', [NS]: JSON.stringify({ master: true, target: 'interest' }), weatherAppSettings_v1: '{}' }, extra || {});
    t = make({ sub: 'https://web.push.apple.com/OLD', store: on(), permNow: 'granted' });
    t.store.weatherAppSettings_v1 = JSON.stringify({ A: false });
    let res = await t.api.resend();
    check('행5 관심해역을 바꾼 뒤 → 같은 주소로 바뀐 해역을 다시 보낸다', res === 'sent' && t.posts.length === 1 && t.posts[0].body.subscription.endpoint === 'https://web.push.apple.com/OLD' && JSON.stringify(t.posts[0].body.zones) === '["B","C"]', t.posts);
    t = make({ sub: 'https://web.push.apple.com/OLD', store: on(), postThrow: true });
    res = await t.api.resend();
    check('행6 보내다 끊김 → fail(던지지 않는다) · 표시는 그대로', res === 'fail' && t.store[MARK] === '1');
    t = make({ sub: 'https://web.push.apple.com/OLD', store: on() });
    res = await t.api.syncOnOpen();
    check('행6 다음에 화면을 열 때 다시 보낸다', res === 'sent' && t.posts.length === 1);
    t = make({ sub: 'https://web.push.apple.com/CHANGED', store: on() });
    res = await t.api.syncOnOpen();
    check('행7 브라우저가 주소를 바꿨으면 화면을 열 때 새 주소를 보낸다', res === 'sent' && t.posts[0].body.subscription.endpoint === 'https://web.push.apple.com/CHANGED');
    t = make({ store: on() });
    res = await t.api.resend();
    check('행9 브라우저 구독이 사라짐(아이콘 삭제 등) → 표시를 지우고 켬을 내린다 · 서버에 안 보냄 · 「직접 껐음」은 안 남김', res === 'gone' && !t.store[MARK] && master(t.store) === false && t.posts.length === 0 && !('push_master_user_off' in t.store), t.store);
    t = make({ store: on() });
    t.W.navigator.serviceWorker.getRegistration = async () => { throw new Error('잠깐 오류'); };
    res = await t.api.resend();
    check('구독을 읽다 오류가 나면 「사라짐」으로 치지 않는다 — 표시·켬 그대로(fail)', res === 'fail' && t.store[MARK] === '1' && master(t.store) === true && t.posts.length === 0, t.store);
    t = make({ sub: 'https://web.push.apple.com/OLD', store: on({ [NS]: JSON.stringify({ master: false, target: 'all' }) }) });
    res = await t.api.resend();
    check('끄고 [저장] → 끔(master=false)으로 서버에 보낸다(명단에는 남고 발송에서 빠진다)', res === 'sent' && t.posts[0].body.options.master === false && t.api.subscribed() === false, t.posts[0]);
    t = make({ sub: 'https://web.push.apple.com/ADMIN-TEST', store: { [NS]: JSON.stringify({ master: true }) } });
    res = await t.api.syncOnOpen();
    check('표시가 없으면(관리자 시험 구독만 있는 기기 등) 아무것도 보내지 않는다', res === 'skip' && t.posts.length === 0);
    t = make({ ua: UA_ANDROID, sub: 'https://fcm.googleapis.com/x', store: on() });
    res = await t.api.resend();
    check('안드로이드 브라우저는 표시가 있어도 보내지 않는다', res === 'skip' && t.posts.length === 0);
    t = make({ native: true, store: on() });
    res = await t.api.syncOnOpen();
    check('앱 안에서는 아무것도 하지 않는다(스위치 조회도 안 한다)', res === 'skip' && t.state.order.length === 0, t.state.order);

    console.log('[5] 연결(글자 확인)');
    const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8');
    const cap = rd('client/capacitor-plugins.js'), set = rd('client/js/settings/settings.js'), html = rd('client/index2.html');
    check('해역 목록은 한 곳(selectedPushZones) — subscribeUser 가 그것을 부르고 창에도 내보낸다', /const selectedZones = selectedPushZones\(pushSettings, userSettings\);/.test(cap) && /window\.SeagnalPushZones = \{ selected: selectedPushZones \}/.test(cap) && (cap.match(/'부산앞바다'/g) || []).length === 1);
    check('앱 주소가 없을 때만 웹으로 넘긴다(앱 발송 경로는 그대로)', /if \(!token\) \{[\s\S]{0,400}window\.SeagnalWebPush\.resend\(\)/.test(cap));
    const iWeb = set.indexOf('window.SeagnalWebPush.enable()'), iAwait = set.indexOf('await pending');
    const clickStart = set.indexOf('master.onclick = async');
    check('★스위치를 누른 뒤 enable() 까지 기다림(await)이 없다', iWeb > clickStart && iAwait > iWeb && !/await /.test(set.slice(clickStart, iWeb)), set.slice(clickStart, iWeb).length);
    check('설정 저장 때 웹 구독 기기는 다시 보낸다(NotificationSettings.set)', /else if \(window\.SeagnalWebPush\) \{[\s\S]{0,300}window\.SeagnalWebPush\.resend\(\)/.test(set));
    check('푸시 탭은 앱 또는 웹 구독 대상에게만 · 위치 카드는 웹에서 숨김', /const showPush = isNative \|\| webPush;/.test(set) && /if \(locReady && typeof locReady\.then === 'function'\) locReady\.then\(hideLoc, hideLoc\);/.test(set));
    check('관심해역 화면의 「푸시를 받는 기기인가」가 웹 구독도 본다', /window\.SeagnalWebPush\.subscribed\(\)\) return true;/.test(rd('client/js/onboarding/zone_setup.js')));
    check('AI 챗봇의 답변완료 알림 요청이 웹 구독도 본다', /isNativeApp\(\) \|\| !!\(window\.SeagnalWebPush && window\.SeagnalWebPush\.subscribed\(\)\)/.test(rd('client/js/ai-chat/ai_chat.js')));
    // [2026-12-14] 관리자 시험 카드를 뺐다 — 종전에는 「카드의 구독 해지가 일반 구독 중이면 브라우저 구독을 없애지 않는다」를 봤다. 이제 그 화면에는 구독을 없애는 코드 자체가 없다.
    check('관리자 스위치 화면(web_push.js)에는 브라우저 구독을 없애는 코드가 없다', !/\.unsubscribe\(|pushManager/.test(rd('client/js/push/web_push.js').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
    check('첫 화면이 새 파일을 읽는다(web_push.js 다음) + 안내 카드 자리', /web_push\.js\?v=[^"]+"><\/script>\s*<script src="js\/push\/web_push_general\.js\?v=/.test(html) && /id="web-push-guide-card" hidden/.test(html));

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
