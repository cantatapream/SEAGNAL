/**
 * test_push_platform_only.js — 관리자 「직접 발송」의 「안드로이드 구독자에게만」·「iOS 구독자에게만」
 * 실행: node local_server/scripts/test_push_platform_only.js
 *
 * 사용자 원문(2026-12-14): 「직접발송에서 구독자 전원에게 발송 외 IOS에게만 그리고 안드로이드에게만 발송하는 기능이 각각 있어야 할 것 같아.」
 * 가장 나쁜 사고 = 「iOS에게만」이라고 눌렀는데 전원에게 나가는 것. 그래서
 *   [1] 서버: platform 이 오면 그 묶음의 구독 줄에만 보낸다 · 모르는 값은 조용히 무시하지 않고 거절한다
 *   [2] 화면: 세 칸(전원·안드로이드·iOS)은 한 번에 하나만 · 확인 창에 적은 대상과 보내는 대상이 같다 · 그 사이 칸이 바뀌면 보내지 않는다
 *   [3] 종전 발송(전원·해역)의 본문은 한 글자도 바뀌지 않는다(platform 열쇠가 실리지 않는다)
 * [연계] routes/push.js(/api/push-custom) · services/subscriber_audit.js platformOf(관리자 「구독 현황」 카드와 같은 가름) · client/js/push/alert_push.js
 * 실제 FCM·웹 푸시·네트워크·data 폴더를 쓰지 않는다(전부 가짜로 바꾼다).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function check(name, cond, extra) {
    if (cond) { pass++; console.log(`  ✅ ${name}`); }
    else { fail++; console.log(`  ❌ ${name} ${extra === undefined ? '' : JSON.stringify(extra)}`); }
}

// ── 가짜 파일(구독자·발송 기록 두 경로만) ───────────────────────────────────
const { DATA_DIR } = require('../config/server_config');
const SUBS = path.join(DATA_DIR, 'subscriptions.json');
const HIST = path.join(DATA_DIR, 'custom_push_history.json');
const mem = {};
const real = { existsSync: fs.existsSync, readFileSync: fs.readFileSync, writeFileSync: fs.writeFileSync };
const mine = (p) => p === SUBS || p === HIST;
fs.existsSync = (p) => (mine(p) ? p in mem : real.existsSync(p));
fs.readFileSync = (p, ...a) => (mine(p) ? mem[p] : real.readFileSync(p, ...a));
fs.writeFileSync = (p, data, ...a) => { if (!mine(p)) return real.writeFileSync(p, data, ...a); mem[p] = String(data); };

// ── 가짜 FCM · 가짜 웹 푸시 · 카운터 ────────────────────────────────────────
const fcmLog = [], webLog = [];
require('../services/firebase_admin_lazy').getAdmin = () => ({ apps: [1], messaging: () => ({ send: async (m) => { fcmLog.push(m.token); return 'mid'; } }) });
require.cache[require.resolve('web-push')] = {
    id: require.resolve('web-push'), filename: require.resolve('web-push'), loaded: true,
    exports: {
        setVapidDetails() { },
        sendNotification: async (sub) => { if (/DEAD/.test(sub.endpoint)) { const e = new Error('gone'); e.statusCode = 410; throw e; } webLog.push(sub.endpoint); },
    },
};
require('../services/push_counter').incrementSend = () => { };
const audit = require('../services/subscriber_audit');
const deadArgs = [];
audit.removeDead = (set) => { deadArgs.push([...set]); return { removed: set.size }; };   // 실제 것은 구독자 파일을 고쳐 쓴다 — 무엇을 지우라고 했는지만 본다

const router = require('../routes/push');
const layer = router.stack.find((l) => l.route && l.route.path === '/api/push-custom' && l.route.methods.post);
const handler = layer.route.stack[layer.route.stack.length - 1].handle;   // 인증 미들웨어 뒤의 본체
function call(body) {
    return new Promise((resolve) => {
        const res = { _s: 200, status(c) { this._s = c; return this; }, json(b) { resolve({ status: this._s, body: b }); return this; } };
        handler({ body, headers: {}, ip: '127.0.0.1' }, res);
    });
}
const quiet = async (fn) => { const e = console.error, l = console.log, w = console.warn; console.error = console.log = console.warn = () => { }; try { return await fn(); } finally { console.error = e; console.log = l; console.warn = w; } };

const fcm = (t, opt) => ({ type: 'fcm', token: t + '_' + 'x'.repeat(30), zones: ['울산앞바다'], options: Object.assign({ target: 'all' }, opt), zoneSchema: 2 });
const web = (ep, platform, opt) => Object.assign({ type: 'web', subscription: { endpoint: 'https://push.example/' + ep, keys: { p256dh: 'k', auth: 'a' } }, zones: ['울산앞바다'], options: Object.assign({ target: 'all' }, opt), zoneSchema: 2 }, platform ? { platform } : {});
const SUBS_ALL = [fcm('A1'), fcm('A2'), web('I1', 'ios-pwa'), web('I2', 'ios-pwa'), web('O1'), fcm('A3', { master: false }), web('I3', 'ios-pwa', { master: false })];
const BODY = { title: '시험 제목', content: '시험 내용', targetZones: '구독자 전원', sendToAllSubscribers: true };
const reset = () => { fcmLog.length = 0; webLog.length = 0; deadArgs.length = 0; mem[SUBS] = JSON.stringify(SUBS_ALL); mem[HIST] = '[]'; };
const short = (a) => a.map((x) => x.replace(/_x+$/, '').replace('https://push.example/', '')).sort().join(',');

(async () => {
    console.log('[1] 서버 — platform 이 오면 그 묶음에만');
    reset();
    let r = await quiet(() => call(BODY));
    check('앞 조건: platform 없이 전원 → 안드로이드 2 + 웹 3(아이폰 2·표시 없는 웹 1), 알림 끈 줄은 빠진다', r.status === 200 && short(fcmLog) === 'A1,A2' && short(webLog) === 'I1,I2,O1', [short(fcmLog), short(webLog)]);

    reset();
    r = await quiet(() => call(Object.assign({}, BODY, { platform: 'android', targetZones: '안드로이드 구독자 전원' })));
    check('★안드로이드에게만 → 설치 앱 2대에만, 웹 푸시는 0통', r.status === 200 && short(fcmLog) === 'A1,A2' && webLog.length === 0, [short(fcmLog), short(webLog)]);
    check('응답 꼴은 종전 그대로(success·successCount·failCount)', r.body.success === true && r.body.successCount === 2 && r.body.failCount === 0, r.body);
    check('발송 이력의 대상에 「안드로이드 구독자 전원」 · 받은 기기 2', (() => { const h = JSON.parse(mem[HIST])[0]; return h.target === '안드로이드 구독자 전원' && h.count === 2 && h.tab === 'custom'; })(), mem[HIST]);

    reset();
    r = await quiet(() => call(Object.assign({}, BODY, { platform: 'ios', targetZones: 'iOS 구독자 전원' })));
    check('★iOS에게만 → 홈 화면 앱 2대에만, FCM 은 0통', r.status === 200 && fcmLog.length === 0 && short(webLog) === 'I1,I2', [short(fcmLog), short(webLog)]);
    check('★표시 없는 웹 줄(아이폰이라고 적히지 않은 구독)은 iOS 에 넣지 않는다', !webLog.some((e) => /O1/.test(e)), webLog);
    check('앱에서 알림을 끈 줄은 묶음 안에서도 빠진다', !webLog.some((e) => /I3/.test(e)));

    console.log('\n[2] 서버 — 모르는 값은 조용히 넘기지 않는다');
    for (const bad of ['pc', '', 'IOS', 'Android', 'all', 123, null, ['ios'], { a: 1 }]) {
        reset();
        r = await quiet(() => call(Object.assign({}, BODY, { platform: bad })));
        check(`platform=${JSON.stringify(bad)} → 400, 한 통도 안 나가고 이력도 안 남는다`, r.status === 400 && fcmLog.length === 0 && webLog.length === 0 && mem[HIST] === '[]', [r.status, fcmLog.length, webLog.length]);
    }
    reset();
    const group = { templateId: 'active', typeName: '풍랑', level: '주의보', items: [{ zones: ['울산앞바다'], tmFc: '202612060400', tmEf: '202612060600' }] };
    r = await quiet(() => call({ isManualGroupSend: true, payload: group, type: 'auto', platform: 'ios' }));
    check('★자동 특보(isManualGroupSend)에 platform 이 실려 오면 거절 — 특보가 한쪽 기기에만 가는 일이 없다', r.status === 400 && fcmLog.length === 0 && webLog.length === 0, [r.status, fcmLog.length, webLog.length]);
    reset();
    r = await quiet(() => call({ isManualGroupSend: true, payload: group, type: 'auto' }));
    check('자동 특보는 종전대로 양쪽 모두에 간다', r.status === 200 && short(fcmLog) === 'A1,A2' && short(webLog) === 'I1,I2,O1', [short(fcmLog), short(webLog)]);

    console.log('\n[3] 서버 — 해역 발송·만료 구독 정리와 함께');
    reset();
    mem[SUBS] = JSON.stringify([fcm('A1', { target: 'custom' }), web('I1', 'ios-pwa', { target: 'custom' }), Object.assign(web('I2', 'ios-pwa', { target: 'custom' }), { zones: ['부산앞바다'] })]);
    r = await quiet(() => call({ title: 't', content: 'c', targetZones: '울산앞바다', sendToAllSubscribers: false, platform: 'ios' }));
    check('platform + 해역 → 그 묶음 가운데 그 해역 구독자만(화면은 안 쓰지만 서버는 좁히기만 한다)', r.status === 200 && fcmLog.length === 0 && short(webLog) === 'I1', [short(fcmLog), short(webLog)]);
    reset();
    mem[SUBS] = JSON.stringify(SUBS_ALL.concat([web('DEAD1', 'ios-pwa')]));
    r = await quiet(() => call(Object.assign({}, BODY, { platform: 'ios' })));
    check('iOS에게만 보내다 만료된 구독을 만나면 그 주소 하나만 지우라고 한다(다른 묶음은 건드리지 않는다)', r.status === 200 && deadArgs.length === 1 && deadArgs[0].length === 1 && /DEAD1/.test(deadArgs[0][0]), deadArgs);
    const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'push.js'), 'utf8');
    check('묶음 가름은 관리자 「구독 현황」과 같은 함수를 쓴다(subscriber_audit.platformOf)', /if \(platform\) subs = subs\.filter\(s => s && subscriberAudit\.platformOf\(s\) === platform\);/.test(src));
    check('가름 함수의 약속: fcm=android · ios-pwa=ios · 그 밖의 웹=other', audit.platformOf(fcm('x')) === 'android' && audit.platformOf(web('y', 'ios-pwa')) === 'ios' && audit.platformOf(web('z')) === 'other');

    console.log('\n[4] 화면 — 세 칸은 한 번에 하나, 확인 창에 적은 대상으로만 나간다');
    const ui = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'js', 'push', 'alert_push.js'), 'utf8');
    const a = ui.indexOf('window.toggleSendThisDevice = function');
    const endOfExec = ui.indexOf('\n};', ui.indexOf('window.executeCustomPush = async function')) + 3;
    const code = ui.slice(a, endOfExec);
    check('화면 코드 구간을 찾았다', a > 0 && endOfExec > a);
    const BOX = { all: 'check-send-all-subscribers', android: 'check-send-android-only', ios: 'check-send-ios-only' };
    /** 가짜 화면으로 확인 → (between) → 발송을 한 번 돌린다. mode = '' | 'all' | 'android' | 'ios' */
    const runUi = async ({ mode = '', zonesChecked = 2, between, stats }) => {
        const els = {
            'check-send-this-device': { checked: false }, 'check-this-device-delay': { checked: false }, 'check-all-zones': { checked: false },
            'custom-push-title': { value: '제목' }, 'custom-push-content': { value: '내용' },
            'confirm-target-text': { textContent: '' }, 'custom-push-confirm-overlay': { style: { display: 'none' } },
            'final-send-btn': { disabled: false, innerHTML: '지금 발송' }, 'this-device-options': { style: {} },
            'zone-selection-area': { style: {} }, 'target-zone-count': { textContent: '' }, 'target-recipient-count': { textContent: '' },
        };
        for (const k of Object.keys(BOX)) els[BOX[k]] = { checked: mode === k, disabled: false };
        const calls = [], alerts = [];
        const ctx = {
            window: { _subscriberStats: stats }, console,
            document: { getElementById: (id) => els[id] || null, querySelectorAll: () => ({ length: zonesChecked, forEach() { }, [Symbol.iterator]: function* () { for (let i = 0; i < zonesChecked; i++) yield { value: '해역' + i }; } }) },
            localStorage: { getItem: () => null }, alert: (m) => alerts.push(m),
            fetch: async (url, opts) => { calls.push({ url, raw: opts.body, body: JSON.parse(opts.body) }); return { status: 200, json: async () => ({ success: true, successCount: 1, failCount: 0 }) }; },
            _invalidateHistoryCache: () => { }, Array, JSON, Promise, Object,
        };
        ctx.window.switchAlertAdminTab = () => { };
        vm.createContext(ctx);
        vm.runInContext(code + '\n;window.__f = { sendAllMode };', ctx);
        ctx.window.confirmCustomPush();
        const shown = els['custom-push-confirm-overlay'].style.display === 'flex';
        if (shown && between) between(els, ctx);
        if (shown) await ctx.window.executeCustomPush();
        return { calls, alerts, shown, target: els['confirm-target-text'].textContent, els, ctx };
    };
    let u = await runUi({ mode: 'ios' });
    check('★iOS 칸 → 확인 창 「iOS 구독자 전원」 · 본문에 platform:ios · sendToAllSubscribers:true', u.target === 'iOS 구독자 전원' && u.calls.length === 1 && u.calls[0].url === '/api/push-custom' && u.calls[0].body.platform === 'ios' && u.calls[0].body.sendToAllSubscribers === true && u.calls[0].body.targetZones === 'iOS 구독자 전원', [u.target, u.calls.map((c) => c.body)]);
    u = await runUi({ mode: 'android' });
    check('★안드로이드 칸 → 확인 창 「안드로이드 구독자 전원」 · platform:android', u.target === '안드로이드 구독자 전원' && u.calls.length === 1 && u.calls[0].body.platform === 'android' && u.calls[0].body.targetZones === '안드로이드 구독자 전원', [u.target, u.calls.map((c) => c.body)]);
    u = await runUi({ mode: 'ios', zonesChecked: 0 });
    check('기기 종류로 보낼 때는 해역을 하나도 안 골라도 된다', u.shown && u.calls.length === 1);
    u = await runUi({ mode: 'all' });
    check('★종전 「구독자 전원」 본문은 한 글자도 안 바뀐다(platform 열쇠 없음)', u.calls.length === 1 && u.calls[0].raw === JSON.stringify({ title: '제목', content: '내용', targetZones: '구독자 전원', sendToAllSubscribers: true }), u.calls[0] && u.calls[0].raw);
    u = await runUi({ mode: '', zonesChecked: 2 });
    check('★종전 해역 발송 본문도 그대로(platform 열쇠 없음 · sendToAllSubscribers:false)', u.calls.length === 1 && u.calls[0].raw === JSON.stringify({ title: '제목', content: '내용', targetZones: '해역0, 해역1', sendToAllSubscribers: false }), u.calls[0] && u.calls[0].raw);

    // 확인 창이 떠 있는 동안 칸이 바뀌면 — 창에 적힌 대상과 다른 곳으로는 나가지 않는다
    const flips = [['ios', 'all'], ['ios', 'android'], ['android', 'ios'], ['android', 'all'], ['all', 'ios'], ['ios', ''], ['', 'ios'], ['', 'all'], ['all', '']];
    for (const [from, to] of flips) {
        u = await runUi({ mode: from, zonesChecked: 3, between: (els) => { for (const k of Object.keys(BOX)) els[BOX[k]].checked = (k === to); } });
        check(`★「${from || '해역'}」로 확인한 뒤 칸이 「${to || '해역'}」로 바뀌면 보내지 않고 다시 확인하게 한다`, u.shown && u.calls.length === 0 && u.alerts.some((m) => /발송 대상을 다시 확인/.test(m)), [u.calls.map((c) => c.body), u.alerts]);
    }
    u = await runUi({ mode: 'ios' });
    u.calls.length = 0; u.alerts.length = 0;
    await u.ctx.window.executeCustomPush();
    check('확인 한 번에 발송은 한 번 — 확인 없이 다시 불리면 보내지 않는다', u.calls.length === 0 && u.alerts.some((m) => /발송 대상을 다시 확인/.test(m)), u.alerts);

    console.log('\n[5] 화면 — 칸을 켜고 끌 때');
    const STATS = { totalSubscribers: 500, activeSubscribers: 418, platforms: { android: { total: 480, active: 400 }, ios: { total: 20, active: 18 } } };
    u = await runUi({ mode: 'all', stats: STATS, zonesChecked: 0 });
    u.els[BOX.ios].checked = true; u.ctx.window.toggleSendAllSubscribers(true, 'ios');
    check('iOS 칸을 켜면 다른 두 칸이 꺼진다(한 번에 하나)', u.els[BOX.all].checked === false && u.els[BOX.android].checked === false && u.els[BOX.ios].checked === true && u.ctx.window.__f.sendAllMode() === 'ios');
    check('해역 선택이 잠기고, 대상 글·받는 수가 iOS 묶음 것으로 바뀐다', u.els['zone-selection-area'].style.pointerEvents === 'none' && u.els['target-zone-count'].textContent === 'iOS 전원' && u.els['target-recipient-count'].textContent === '(실제 수신 약 18명 · 등록 20대)', [u.els['target-zone-count'].textContent, u.els['target-recipient-count'].textContent]);
    u.els[BOX.android].checked = true; u.ctx.window.toggleSendAllSubscribers(true, 'android');
    check('안드로이드 칸을 켜면 iOS 칸이 꺼지고 받는 수는 안드로이드 묶음', u.els[BOX.ios].checked === false && u.els['target-zone-count'].textContent === '안드로이드 전원' && u.els['target-recipient-count'].textContent === '(실제 수신 약 400명 · 등록 480대)', u.els['target-recipient-count'].textContent);
    u.els[BOX.all].checked = true; u.ctx.window.toggleSendAllSubscribers(true);
    check('「구독자 전원」(둘째 인자 없이 — 종전 호출 꼴)도 그대로: 전원 · 총 구독자 수', u.els[BOX.android].checked === false && u.els['target-zone-count'].textContent === '전원' && u.els['target-recipient-count'].textContent === '(실제 수신 약 418명 · 등록 500대)', u.els['target-recipient-count'].textContent);
    u.els[BOX.all].checked = false; u.ctx.window.toggleSendAllSubscribers(false);
    check('끄면 해역 선택이 풀리고 받는 수는 해역 기준으로 되돌아간다', u.els['zone-selection-area'].style.pointerEvents === 'auto' && u.els['target-zone-count'].textContent === 0 && u.els['target-recipient-count'].textContent === '' && u.ctx.window.__f.sendAllMode() === '', [u.els['target-zone-count'].textContent, u.els['target-recipient-count'].textContent]);
    u = await runUi({ mode: '', stats: { totalSubscribers: 500 }, zonesChecked: 0 });
    u.els[BOX.ios].checked = true; u.ctx.window.toggleSendAllSubscribers(true, 'ios');
    check('묶음 숫자를 모르면(옛 서버 답) 받는 수를 비워 둔다 — 틀린 숫자를 적지 않는다', u.els['target-recipient-count'].textContent === '', u.els['target-recipient-count'].textContent);
    u = await runUi({ mode: '', stats: null, zonesChecked: 0 });
    u.els['target-recipient-count'].textContent = '(약 77명)';   // 해역을 고르던 때 적힌 숫자
    u.els[BOX.ios].checked = true; u.ctx.window.toggleSendAllSubscribers(true, 'ios');
    check('★통계를 못 받은 채 칸을 켜면 해역 기준의 옛 숫자를 남기지 않는다(독립 검토 M2)', u.els['target-recipient-count'].textContent === '', u.els['target-recipient-count'].textContent);
    u = await runUi({ mode: '', stats: { totalSubscribers: 500 }, zonesChecked: 0 });
    u.els[BOX.all].checked = true; u.ctx.window.toggleSendAllSubscribers(true);
    check('실제 수신자 수를 안 주는 옛 서버 답이면 등록 수만 적는다', u.els['target-recipient-count'].textContent === '(등록 500대)', u.els['target-recipient-count'].textContent);
    u = await runUi({ mode: '', zonesChecked: 0 });
    u.els[BOX.ios].checked = true;
    u.ctx.window.toggleSendThisDevice(true);
    check('「이 휴대폰에만(시험)」을 켜면 세 칸이 모두 풀리고 잠긴다', Object.keys(BOX).every((k) => u.els[BOX[k]].checked === false && u.els[BOX[k]].disabled === true));
    u.ctx.window.toggleSendThisDevice(false);
    check('끄면 세 칸의 잠금이 풀린다', Object.keys(BOX).every((k) => u.els[BOX[k]].disabled === false));
    check('화면 마크업: 두 칸이 있고 각자 자기 이름으로 토글을 부른다', /id="check-send-android-only" onchange="window\.toggleSendAllSubscribers\(this\.checked, \\'android\\'\)"/.test(ui) && /id="check-send-ios-only" onchange="window\.toggleSendAllSubscribers\(this\.checked, \\'ios\\'\)"/.test(ui));
    check('화면이 싣는 값 = 서버가 받는 값(android·ios 두 가지뿐)', /platform: \(sendAll === 'android' \|\| sendAll === 'ios'\) \? sendAll : undefined/.test(ui) && /platform !== 'android' && platform !== 'ios'/.test(src));
    check('index2.html 이 바뀐 alert_push.js 를 새로 받는다(캐시 번호)', /js\/push\/alert_push\.js\?v=PushPlat_20261214b?/.test(fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'index2.html'), 'utf8')));

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('테스트 실행 중 예외:', e); console.log(`\n결과: ${pass} PASS / ${fail + 1} FAIL`); process.exit(1); });
