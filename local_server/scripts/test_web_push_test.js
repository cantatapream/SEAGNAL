/**
 * test_web_push_test.js — 「웹 푸시 관리자 시험」을 뺀 뒤 남은 것 검증
 * 실행: node local_server/scripts/test_web_push_test.js
 *
 * 2026-12-06~12-14 에는 관리자 시험 카드·시험 기기 명단·시험 발송을 검사했다. 2026-12-14 사용자 결정으로 그것을 전부 뺐다
 * (사용자 원문: 「카드 자체를 없애자고 했었잖아 ? 제대로 로직이 짜져서 더이상 오류가 발생하지 않는다면 더이상 필요없는 카드 아니니 ?」).
 * 지금은 ①빠진 것이 정말 빠졌나(카드·서버 창구·명단 모듈) ②빼면서 옮긴 것(구독 정보 확인)이 그대로 도나
 * ③남긴 것(직접 발송 탭의 「일반 사용자 웹 구독 받기」 스위치 · 서비스워커 알림 · 첫 화면 연결)이 그대로 도나를 본다.
 * [1] 구독 정보 확인(옮긴 함수)  [2] 서버 — 빠진 창구는 404 · 실제 구독 창구는 그대로 검사한다  [3] 화면 — 스위치만 그린다
 * [4] 서비스워커 — 알림은 그대로 · 서버에 따로 알리지 않는다  [5] 연결 — 카드 자리·부르는 곳이 없다
 * 실제 푸시 서비스·네트워크·운영 자료 폴더를 쓰지 않는다(임시 폴더).
 * [연계] → services/subscriber_audit.js · routes/push.js · client/js/push/web_push.js · client/sw.js · client/index2.html · client/js/settings/settings.js
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const http = require('http');

let pass = 0, fail = 0;
function check(name, cond, extra) {
    if (cond) { pass++; console.log(`  ✅ ${name}`); }
    else { fail++; console.log(`  ❌ ${name} ${extra === undefined ? '' : JSON.stringify(extra).slice(0, 500)}`); }
}

// 운영 자료 폴더 대신 임시 폴더를 쓴다 — config 를 읽는 모든 모듈(routes/push.js 포함)이 이 폴더를 본다.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-'));
const realConfig = require('../config/server_config');
const stub = (rel, exports) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
stub('../config/server_config', Object.assign({}, realConfig, {
    DATA_DIR: TMP,
    FILES: Object.assign({}, realConfig.FILES, { SUBSCRIPTIONS: path.join(TMP, 'subscriptions.json') }),
}));

const ROOT = path.join(__dirname, '..', '..');
const rd = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
// 주석을 뗀다. 「//」는 앞이 「:」가 아닐 때만 주석으로 본다 — 'https://…' 같은 글자 뒤쪽 줄을 통째로 지워 「없다」 검사가 거짓 통과하지 않게(독립 검토 2026-12-14).
const noComment = (src) => src.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');
const SUB = (n) => ({ endpoint: `https://push.example.test/send/${n}`, keys: { p256dh: 'P' + n, auth: 'A' + n } });

(async () => {
    console.log('[1] 구독 정보 확인 — services/web_push_test.js 에서 subscriber_audit.js 로 옮긴 함수');
    const A = require('../services/subscriber_audit');
    check('정상 구독 → 통과(주소·열쇠만 남긴다)', (() => { const v = A.validateSubscription(Object.assign({ expirationTime: null, extra: 1 }, SUB(1))); return v.ok && Object.keys(v.subscription).join() === 'endpoint,keys' && v.subscription.keys.auth === 'A1'; })());
    check('주소 없음 → 거절', A.validateSubscription({ keys: SUB(1).keys }).ok === false);
    check('http 주소 → 거절(https 만)', A.validateSubscription({ endpoint: 'http://push.example.test/x', keys: SUB(1).keys }).ok === false);
    check('주소 꼴이 아님 → 거절', A.validateSubscription({ endpoint: 'not a url', keys: SUB(1).keys }).ok === false);
    check('주소가 배열·객체 → 거절', !A.validateSubscription({ endpoint: ['https://a.test'], keys: SUB(1).keys }).ok && !A.validateSubscription({ endpoint: { a: 1 }, keys: SUB(1).keys }).ok);
    check('열쇠 없음 → 거절', !A.validateSubscription({ endpoint: SUB(1).endpoint }).ok && !A.validateSubscription({ endpoint: SUB(1).endpoint, keys: { p256dh: 'x' } }).ok);
    check('본문이 통째로 없어도 죽지 않고 거절', A.validateSubscription(undefined).ok === false && A.validateSubscription(null).ok === false);
    check('★너무 긴 주소(2049자)·너무 긴 열쇠(513자) → 거절 / 한도(2048·512)까지는 통과', (() => {
        const ep = (n) => 'https://a.test/' + 'x'.repeat(n - 'https://a.test/'.length);
        return A.validateSubscription({ endpoint: ep(2048), keys: { p256dh: 'p'.repeat(512), auth: 'a'.repeat(512) } }).ok === true
            && A.validateSubscription({ endpoint: ep(2049), keys: SUB(1).keys }).ok === false
            && A.validateSubscription({ endpoint: SUB(1).endpoint, keys: { p256dh: 'p'.repeat(513), auth: 'a' } }).ok === false
            && A.validateSubscription({ endpoint: SUB(1).endpoint, keys: { p256dh: 'p', auth: 'a'.repeat(513) } }).ok === false;
    })());
    check('★실제 구독 창구의 몸통 검사(checkSubscribeBody)가 이 함수를 쓴다 — 통과·거절이 같다', (() => {
        const ok = A.checkSubscribeBody({ subscription: SUB(2) }), bad = A.checkSubscribeBody({ subscription: { endpoint: 'http://x.test/a', keys: SUB(2).keys } });
        return ok.ok === true && ok.type === 'web' && ok.subscription.endpoint === SUB(2).endpoint && bad.ok === false && /https/.test(bad.error);
    })());
    check('옛 모듈 파일(services/web_push_test.js)은 없고, 서버 코드 어디서도 부르지 않는다', !fs.existsSync(path.join(ROOT, 'local_server/services/web_push_test.js'))
        && !/require\(['"][^'"]*web_push_test['"]\)/.test(noComment(rd('local_server/routes/push.js')) + noComment(rd('local_server/services/subscriber_audit.js'))));

    console.log('\n[2] 서버 — 빠진 창구는 404 · 실제 구독 창구는 그대로 검사한다');
    stub('../services/admin_auth', {
        verifyToken: (t) => t === 'GOOD',
        requireAdminToken: (req, res, next) => (req.get('X-Admin-Token') === 'GOOD' ? next() : res.status(401).json({ error: 'auth' })),
    });
    const webSent = [];
    stub('web-push', { setVapidDetails: () => { }, sendNotification: async (subscription, payload) => { webSent.push({ subscription, payload }); } });
    process.env.VAPID_PUBLIC_KEY = 'test-public'; process.env.VAPID_PRIVATE_KEY = 'test-private';
    const realLog = console.log, realErr = console.error, realWarn = console.warn;
    const mute = () => { console.log = console.error = console.warn = () => { }; };
    const unmute = () => { console.log = realLog; console.error = realErr; console.warn = realWarn; };
    mute();
    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use(require('../routes/push'));
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const call = async (method, url, body, token) => {
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['X-Admin-Token'] = token;
        const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
        let j = null; try { j = await res.json(); } catch (_) { /* JSON 아님 */ }
        return { status: res.status, body: j };
    };
    const T = '/api/admin/web-push-test';
    const gone = [
        await call('GET', T + '/devices', undefined, 'GOOD'), await call('POST', T + '/register', { subscription: SUB(5) }, 'GOOD'),
        await call('POST', T + '/unregister', { endpoint: SUB(5).endpoint }, 'GOOD'), await call('POST', T + '/send', { all: true }, 'GOOD'),
        await call('POST', '/api/web-push-test/ack', { ackId: 'a'.repeat(24) }),
    ];
    const subBad = await call('POST', '/api/subscribe', { subscription: { endpoint: 'http://web.push.apple.com/x', keys: SUB(6).keys }, platform: 'ios-pwa' });
    const subNoKey = await call('POST', '/api/subscribe', { subscription: { endpoint: 'https://web.push.apple.com/x' }, platform: 'ios-pwa' });
    const gateRead = await call('GET', '/api/web-subscribe-status');
    unmute();
    check('★빠진 창구 다섯(명단·등록·해지·발송·받음)은 관리자 열쇠가 맞아도 404', gone.every((r) => r.status === 404), gone.map((r) => r.status));
    check('★시험 발송 창구가 없으니 아무것도 나가지 않았고, 시험 명단 파일도 생기지 않았다', webSent.length === 0 && !fs.existsSync(path.join(TMP, 'web_push_test_devices.json')), [webSent.length, fs.readdirSync(TMP)]);
    check('★실제 구독 창구(/api/subscribe)는 그대로 — http 주소·열쇠 없는 구독을 400 으로 거절하고 명단에 쓰지 않는다', subBad.status === 400 && subNoKey.status === 400 && !fs.existsSync(path.join(TMP, 'subscriptions.json')), [subBad, subNoKey]);
    check('「웹 구독 받기」 스위치 읽는 창구는 그대로 있다(200 · open 값)', gateRead.status === 200 && gateRead.body && typeof gateRead.body.open === 'boolean', gateRead);
    await new Promise((r) => server.close(r));

    console.log('\n[3] 화면(web_push.js) — 직접 발송 탭의 「일반 사용자 웹 구독 받기」 스위치만 그린다');
    const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
    global.localStorage = store(); global.sessionStorage = store();
    const panel = { isConnected: true, innerHTML: '' };
    let pButtons = [];
    panel.querySelectorAll = () => { if (!pButtons.length || pButtons[0].html !== panel.innerHTML) { pButtons = (panel.innerHTML.match(/<button type="button" data-wpt="[^>]*>/g) || []).map((tag) => ({ html: panel.innerHTML, disabled: / disabled/.test(tag), style: {}, getAttribute: (n) => { const m = tag.match(new RegExp(n + '="([^"]*)"')); return m ? m[1] : null; }, addEventListener(_, cb) { this.click = cb; } })); } return pButtons; };
    let gateOpen = true, gateReadFail = false, gatePutOk = true;
    const gatePuts = [], panelCalls = [];
    const realFetch = global.fetch;
    global.fetch = async (url, init) => {
        const u = String(url); panelCalls.push(u);
        if (u.includes('/api/web-subscribe-status')) { if (gateReadFail) throw new Error('offline'); return { status: 200, ok: true, json: async () => ({ open: gateOpen }) }; }
        if (u.includes('/api/admin/web-subscribe')) { gatePuts.push({ method: init.method, token: init.headers['X-Admin-Token'], body: JSON.parse(init.body) }); if (gatePutOk) gateOpen = JSON.parse(init.body).open; return { status: gatePutOk ? 200 : 500, ok: gatePutOk, json: async () => ({}) }; }
        return { status: 404, ok: false, json: async () => ({}) };
    };
    const UI = require('../../client/js/push/web_push.js');
    global.localStorage.setItem('seagnal_admin_token', 'GOOD');
    const gateBtn = () => panel.querySelectorAll().find((b) => b.getAttribute('data-wpt') === 'gate');
    const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
    check('★내놓는 것은 스위치 그리기(renderAdminPanel)와 글자 바꾸기(esc)뿐 — 카드용 함수(initSettingsCard·refresh)는 없다', Object.keys(UI).sort().join() === 'esc,renderAdminPanel' && global.WebPushTest === UI, Object.keys(UI));
    check('esc — 꺾쇠·따옴표를 무해하게', UI.esc('<b a="1">\'&') === '&lt;b a=&quot;1&quot;&gt;&#39;&amp;' && UI.esc(null) === '');
    await UI.renderAdminPanel(panel);
    check('★직접 발송 탭: 「일반 사용자 웹 구독 받기: 켜짐」 + [끄기] 만 그린다', /일반 사용자 웹 구독 받기: <span[^>]*>켜짐/.test(panel.innerHTML) && gateBtn() && gateBtn().getAttribute('data-open') === '0' && />끄기<\/button>/.test(panel.innerHTML), panel.innerHTML.slice(0, 200));
    check('★시험 기기 목록·[전체에 보내기]·[보내기]·[삭제]는 없다 — 단추는 스위치 하나', panel.querySelectorAll().length === 1 && !/시험 기기/.test(panel.innerHTML) && !/send-all|send-one|data-wpt="remove"|data-wpt="reload"/.test(panel.innerHTML), panel.querySelectorAll().map((b) => b.getAttribute('data-wpt')));
    check('★그리는 동안 스위치 값(/api/web-subscribe-status)만 읽는다 — 빠진 시험 창구를 부르지 않는다', panelCalls.length === 1 && panelCalls[0].includes('/api/web-subscribe-status'), panelCalls);
    global.confirm = () => false;
    gateBtn().click(); await settle();
    check('확인 창에서 「취소」 → 서버 값을 바꾸지 않는다', gatePuts.length === 0 && gateOpen === true);
    global.confirm = () => true;
    gateBtn().click(); await settle();
    check('★[끄기] → 관리자 열쇠로 PUT {open:false} 한 번 → 「꺼짐」 + [켜기] + 결과 문구', gatePuts.length === 1 && gatePuts[0].method === 'PUT' && gatePuts[0].token === 'GOOD' && gatePuts[0].body.open === false
        && /꺼짐/.test(panel.innerHTML) && gateBtn().getAttribute('data-open') === '1' && /웹 구독 받기를 껐습니다\./.test(panel.innerHTML), [gatePuts, panel.innerHTML.slice(-160)]);
    gateBtn().click(); await settle();
    check('[켜기] → PUT {open:true} → 「켜짐」', gatePuts.length === 2 && gatePuts[1].body.open === true && /켜짐/.test(panel.innerHTML) && /웹 구독 받기를 켰습니다\./.test(panel.innerHTML));
    gatePutOk = false;
    gateBtn().click(); await settle();
    check('★서버가 거절하면 「바꾸지 못했습니다」 — 바뀐 척하지 않는다(값은 서버 것 그대로 「켜짐」)', /바꾸지 못했습니다\./.test(panel.innerHTML) && /켜짐/.test(panel.innerHTML) && gateOpen === true, panel.innerHTML.slice(-160));
    gatePutOk = true;
    // 연달아 두 번 누름 — 첫 요청이 끝나기 전의 두 번째는 받지 않는다(exclusive)
    {
        let release; const hold = new Promise((r) => { release = r; });
        const fetchGate = global.fetch;
        global.fetch = async (url, init) => { if (String(url).includes('/api/admin/web-subscribe')) await hold; return fetchGate(url, init); };
        const before = gatePuts.length, b = gateBtn();
        b.click(); b.click(); release(); await settle();
        global.fetch = fetchGate;
        check('★[끄기]를 연달아 두 번 눌러도 서버에는 한 번만 간다', gatePuts.length === before + 1, [before, gatePuts.length]);
    }
    gateReadFail = true;
    mute(); await UI.renderAdminPanel(panel); unmute();
    check('★스위치 값을 못 읽으면 「읽지 못함」 + 단추 없음(모르는 채로 바꾸지 않는다)', /읽지 못함/.test(panel.innerHTML) && panel.querySelectorAll().length === 0, panel.innerHTML.slice(0, 200));
    gateReadFail = false;
    {
        const gonePanel = { isConnected: false, innerHTML: 'old', querySelectorAll: () => [] };
        await UI.renderAdminPanel(gonePanel); await UI.renderAdminPanel(null);
        check('칸이 화면에서 떨어졌거나 없으면 아무것도 그리지 않는다(오류 없음)', gonePanel.innerHTML === 'old');
    }
    delete global.confirm; global.fetch = realFetch;
    const uiSrc = noComment(rd('client/js/push/web_push.js'));
    check('★화면 코드는 구독·발송·시험 창구를 부르지 않는다(스위치 두 창구만)', !/api\/subscribe|api\/push-custom|api\/push-typhoon|web-push-test\/|vapid-public-key/.test(uiSrc.replace(/web-push-test-admin-panel/g, ''))
        && /\/api\/web-subscribe-status/.test(uiSrc) && /\/api\/admin\/web-subscribe/.test(uiSrc));
    check('★화면 코드에 카드·권한·구독 만들기가 남아 있지 않다', !/initSettingsCard|renderCard|web-push-test-card|pushManager|requestPermission|showNotification|SeagnalBackLog|wpt_seen_endpoint/.test(uiSrc));

    console.log('\n[4] 서비스워커 — 알림은 그대로 뜨고 · 서버에 따로 알리지 않는다');
    const shownN = [], handlers = {}, swFetched = [];
    const self = {
        addEventListener: (type, fn) => { handlers[type] = fn; },
        registration: { showNotification: (title, options) => { shownN.push({ title, options }); return Promise.resolve(); } },
        location: { origin: 'https://example.invalid' },
    };
    const swFetch = (url, init) => { swFetched.push({ url, init }); return Promise.resolve({ ok: true }); };
    vm.runInNewContext(rd('client/sw.js'), { self, console: { log() { }, warn() { }, error() { } }, URL, Promise, setTimeout, clearTimeout, fetch: swFetch });
    const push = async (payload) => { const waits = []; handlers.push({ data: { json: () => payload }, waitUntil: (p) => waits.push(p) }); await Promise.all(waits); return waits.length; };
    const w1 = await push({ title: '🚨 풍랑주의보 발표', body: '제주도남쪽먼바다', url: '/?popup=1' });
    check('★특보 푸시 → 알림을 띄우고(waitUntil 로 끝까지 붙든다) 서버에 아무것도 알리지 않는다', shownN.length === 1 && w1 === 1 && swFetched.length === 0
        && shownN[0].title === '🚨 풍랑주의보 발표' && shownN[0].options.body === '제주도남쪽먼바다' && shownN[0].options.data.url === '/?popup=1', [shownN, swFetched]);
    await push({ title: '옛 시험 푸시', body: '번호가 실려 와도', ackId: 'a'.repeat(24) });
    check('★번호(ackId)가 실린 푸시가 와도 알림만 띄운다 — 없어진 창구(/api/web-push-test/ack)를 부르지 않는다', shownN.length === 2 && swFetched.length === 0, swFetched);
    check('서비스워커 코드에 시험 창구 주소가 남아 있지 않다', !/web-push-test/.test(noComment(rd('client/sw.js'))));
    const icon = shownN[0].options.icon;
    check('알림 아이콘이 실제 있는 파일이다(종전 icon-192.png 는 없는 파일)', icon === shownN[0].options.badge && fs.existsSync(path.join(ROOT, 'client', icon)), icon);

    console.log('\n[5] 연결 — 첫 화면 · 설정 창 · 직접 발송 탭');
    const html = rd('client/index2.html');
    const manifest = JSON.parse(rd('client/manifest.json'));
    check('첫 화면이 홈 화면 추가용 설정 파일을 연결한다(아이폰 홈 화면 아이콘 경로에 필요)', /<link rel="manifest" href="\/manifest\.json">/.test(html) && manifest.display === 'standalone');
    check('브라우저의 「앱 설치」 권유는 띄우지 않는다', /addEventListener\('beforeinstallprompt', function \(e\) \{ e\.preventDefault\(\); \}\)/.test(html));
    check('설정 파일의 아이콘 파일이 실제로 있다', manifest.icons.every((i) => fs.existsSync(path.join(ROOT, 'client', i.src.split('?')[0]))));   // 주소 뒤 ?v=(캐시 번호)는 떼고 본다
    check('★설정 창에 관리자 시험 카드 자리가 없다(#web-push-test-card) — 「홈 화면에 추가」 안내 자리는 그대로', !/web-push-test-card/.test(html) && /<div id="web-push-guide-card" hidden><\/div>/.test(html));
    const iAdmin = html.indexOf('js/admin/admin.js'), iWeb = html.indexOf('js/push/web_push.js'), iAlert = html.indexOf('js/push/alert_push.js');
    check('불러오는 순서 — admin.js → web_push.js → alert_push.js', iAdmin !== -1 && iAdmin < iWeb && iWeb < iAlert, [iAdmin, iWeb, iAlert]);
    check('★첫 화면이 줄어든 web_push.js·settings.js 를 새로 받는다(캐시 번호) — 옛 settings.js 가 남으면 없어진 initSettingsCard 를 불러 설정 창이 죽는다',
        /js\/push\/web_push\.js\?v=NoCard_20261214/.test(html) && /js\/settings\/settings\.js\?v=NoCardZoneMig_20261214/.test(html));
    const clientDir = path.join(ROOT, 'client');
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(d, e.name))) : (/\.(js|html)$/.test(e.name) ? [path.join(d, e.name)] : []));
    const callers = walk(clientDir).filter((f) => /initSettingsCard|WebPushTest\.refresh/.test(noComment(fs.readFileSync(f, 'utf8')))).map((f) => path.relative(ROOT, f));
    check('★화면 코드 어디서도 없어진 카드 함수(initSettingsCard·refresh)를 부르지 않는다', callers.length === 0, callers);
    const settingsSrc = rd('client/js/settings/settings.js');
    // [3단계 2026-12-12] 사용자 「3단계 진행」 — 탭은 앱 또는 「아이폰·아이패드 홈 화면 앱(공개 스위치·관리자·이미 구독)」에만 보인다. 그 판정은 test_web_push_general.js 가 본다.
    check('★일반 사용자용 「푸시 알림」 탭은 앱 또는 웹 구독 대상(SeagnalWebPush.visible)에게만 보인다', /const webPush = !isNative && !!\(window\.SeagnalWebPush && window\.SeagnalWebPush\.visible\(\)\);/.test(settingsSrc) && /pushTabBtn\.style\.display = showPush \? '' : 'none';/.test(settingsSrc));
    const alertSrc = rd('client/js/push/alert_push.js');
    check('직접 발송 탭이 스위치 칸을 만들고 그리게 한다', /id="web-push-test-admin-panel"/.test(alertSrc) && /window\.WebPushTest\.renderAdminPanel\(document\.getElementById\('web-push-test-admin-panel'\)\)/.test(alertSrc));

    fs.rmSync(TMP, { recursive: true, force: true });
    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);   // verify_all.sh 가 「N PASS / M FAIL」 꼴의 줄을 찾는다 — 다른 꼴이면 「결과줄 없음」으로 실패 처리된다
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 중 오류:', e); process.exit(1); });
