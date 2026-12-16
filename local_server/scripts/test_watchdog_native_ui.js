'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/test_watchdog_native_ui.js
 * 역할  : 관리자 앱(감시자 화면) 관리 탭의 「앱 화면」(watchdog/public/manage_screens.js — 특보 직접 보내기 · 보낸 알림 기록)을 실제 화면(Chromium)으로 띄워 본다.
 *         ★보낸 것이 「묻는 창에 적힌 것」과 같은지(창을 연 뒤 칸을 바꿔도) · ★두 번 나가지 않는지 · ★취소하면 아무것도 안 나가는지 ·
 *         ★서버가 거절한 것(안 나감)과 답을 못 받은 것(나갔는지 모름)을 다르게 적는지 · ★로그인이 풀리면 로그인 칸으로 돌아가는지 ·
 *         ★보내는 본문이 관리자 센터 직접 발송(client/js/push/alert_push.js executeCustomPush)과 같은지 · 보낸 기록을 못 받았을 때 「없음」으로 보이지 않는지를 붙잡아 둔다.
 *         감시자 쪽은 진짜 코드(watchdog/src/core.mjs · logic.mjs)를 가짜 저장소로 돌리고, 우리 앱 서버 자리(APP)에는 가짜 관리자 주소를 둔다
 *         (진짜 서버처럼 다른 주소에서 오는 요청을 허락하는 머리말 — cors() — 을 붙인다. 없으면 브라우저가 막는다).
 * 사용자 2026-12-16: 「왜 창안에 창을 또 넣는거야?」 → 「C안으로 하자」(자주 쓰는 화면은 앱 화면으로 새로)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상 : watchdog/public/manage_screens.js(drawLogin · drawSend · sendNow · drawHistory) · watchdog/public/index.html(route 의 #m= · 관리 탭 data-m · askSheet)
 *  - 견주는 원본 : client/js/push/alert_push.js(SEND_ALL_LABEL · executeCustomPush 의 본문 칸) · local_server/routes/push.js(/api/push-custom 이 받는 칸)
 *  - 실행      : node local_server/scripts/test_watchdog_native_ui.js   (scripts/refactor/verify_all.sh SUITES 에 등록)
 *  - 설계      : watchdog/DESIGN.md 「관리자 센터를 앱 화면으로 — C안 2단계」
 *  - 시각      : 상태는 고정 시각으로 만든다(언제 돌려도 같다)
 * [로드 순서] 없음(시험)
 * ============================================================================
 */
const fs = require('fs'), path = require('path'), assert = require('assert'), { pathToFileURL } = require('url');
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const WD = path.join(__dirname, '..', '..', 'watchdog'), ROOT = path.join(__dirname, '..', '..');
const load = (f) => import(pathToFileURL(path.join(WD, 'src', f)).href);
const PW = 'correct-horse-battery', ADMIN_PW = 'admin-secret-1', TOKEN = 'tok-abc', MIN = 60000, T = Date.UTC(2026, 11, 16, 4, 1), APP = 'https://app.example';
const STATS = { totalSubscribers: 2140, activeSubscribers: 2000, platforms: { android: { total: 1560, active: 1500 }, ios: { total: 4, active: 1 } } };
const HIST = [
    { id: 5, time: '26.12.16 13:01', type: 'auto', tab: 'publish', title: '풍랑주의보 발표', content: '동해중부 앞바다\n풍랑주의보', count: 760 },
    { id: 4, time: '26.12.16 11:20', type: 'manual', tab: 'custom', title: '긴급 안내', content: '출항 전 확인', count: 2138 },
    { id: 3, time: '26.12.16 09:05', type: 'auto', tab: 'time_ef_change', title: '발효 시각 변경', content: '…', count: 0 },
    { id: 2, time: '26.12.15 22:40', type: 'auto', tab: 'release', title: '강풍주의보 해제', content: '…', count: 288 },
];

// 문의 대화방 둘(열쇠 24자). A = 답장 필요(사용자 글이 마지막) · B = 끝난 대화. 시각은 서버 꼴(KST +09:00)
const KA = 'a'.repeat(24), KB = 'b'.repeat(24);
function chatRooms() {
    return {
        [KA]: { deviceId: 'dev_a', nickname: '어민 이용자', status: 'open', seq: 2, userReadSeq: 2, adminReadSeq: 1, blocked: null,
            messages: [{ seq: 1, from: 'user', text: '물때표가 어제랑 다르게 나와요', images: [], at: '2026-12-16T12:55:00.000+09:00', topic: '오류 제보', source: 'app' },
                { seq: 2, from: 'user', text: '묵호항 기준이에요', images: ['a'.repeat(24) + '_' + 'c'.repeat(24) + '.jpg'], at: '2026-12-16T12:56:00.000+09:00', source: 'app' }] },
        [KB]: { deviceId: 'dev_b', nickname: null, status: 'closed', seq: 2, userReadSeq: 2, adminReadSeq: 2, blocked: { until: 'permanent', reason: 'x' },
            messages: [{ seq: 1, from: 'user', text: '감사합니다', images: [], at: '2026-12-15T09:00:00.000+09:00', source: 'pc' }, { seq: 2, from: 'admin', text: '네', images: [], at: '2026-12-15T09:10:00.000+09:00' }] },
    };
}
function chatSummary(key, r) {
    const last = r.messages[r.messages.length - 1];
    return { key, deviceId: r.deviceId, nickname: r.nickname, status: r.status, lastSeq: r.seq, lastAt: last.at, lastFrom: last.from, preview: last.text, unreadForAdmin: r.messages.filter((m) => m.from === 'user' && m.seq > r.adminReadSeq).length,
        needsReply: r.status === 'open' && last.from === 'user', source: [...r.messages].reverse().find((m) => m.source)?.source || null, topic: r.messages.find((m) => m.topic)?.topic || null, blocked: r.blocked };
}

let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    const { Core } = await load('core.mjs'), L = await load('logic.mjs');
    const cfg = { ...L.DEFAULTS };
    function base() { const s = L.initialState(); s.daily = L.kst(T).day; for (let i = 0; i < 61; i++) L.step(s, { ok: true, ms: 40, started: '2026-12-16T00:00:00.000Z', build: 'v1' }, T - (60 - i) * MIN, cfg); return s; }
    const browser = await chromium.launch();
    /**
     * 화면 하나를 연다. srv = 가짜 우리 앱 서버의 행동 { push: 'ok'|400|401|'cut' , hist: 'ok'|500 } · token = 처음부터 관리자 열쇠가 있나 · hash = 처음 주소
     * @returns {Promise<object>} sent = /api/push-custom 에 온 본문들
     */
    async function open({ hash = '', token = true, push = 'ok', hist = 'ok' } = {}) {
        const map = new Map([['state', base()], ['subs', [{ endpoint: 'https://push.example/0' }]]]), t0 = Date.now();
        const one = (k) => (map.has(k) ? structuredClone(map.get(k)) : undefined);
        const core = new Core({ get: async (k) => (Array.isArray(k) ? new Map(k.map((x) => [x, one(x)]).filter((x) => x[1] !== undefined)) : one(k)), put: async (k, v) => { map.set(k, structuredClone(v)); },
            list: async ({ prefix = '', end, limit = Infinity } = {}) => new Map([...map.keys()].filter((k) => k.startsWith(prefix) && (end === undefined || k < end)).sort().slice(0, limit).map((k) => [k, one(k)])), delete: async (keys) => { for (const k of keys) map.delete(k); } },
            { TARGET: APP, FLY_APP: 'x', FLY_API_TOKEN: 't', WATCHDOG_PASSWORD: PW }, { fetch: async () => { throw new Error('바깥 통신 없음(시험)'); }, now: () => T + 20000 + (Date.now() - t0) });
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }), p = await ctx.newPage();
        const errs = [], net = { push, hist, sent: [], asked: [], rooms: chatRooms(), replies: [], chat: 'ok', reply: 'ok' }; p.on('pageerror', (e) => errs.push(String(e)));
        const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,x-admin-token', 'access-control-allow-methods': 'GET,POST' };
        const json = (route, status, body) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
        await ctx.route('**/*', async (route) => {
            const q = route.request(), u = new URL(q.url());
            if (u.origin === APP) {
                if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
                net.asked.push(q.method() + ' ' + u.pathname);
                if (u.pathname === '/api/admin/login') { const b = JSON.parse(q.postData() || '{}'); return b.password === ADMIN_PW && b.longTerm === true ? json(route, 200, { token: TOKEN, expiresAt: 1 }) : json(route, 401, { error: '비밀번호가 일치하지 않습니다.' }); }
                // 사진은 열쇠 없이(<img> 는 머리말을 못 붙인다 — 서버도 열쇠를 묻지 않는다)
                if (u.pathname.startsWith('/api/admin-chat/image/')) return route.fulfill({ status: 200, headers: CORS, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
                if (q.headers()['x-admin-token'] !== TOKEN) return json(route, 401, { error: '인증이 필요합니다.' });
                if (u.pathname === '/api/push-subscriber-stats') return json(route, 200, STATS);
                if (u.pathname === '/api/admin-chat/rooms') return net.chat === 'ok' ? json(route, 200, { rooms: Object.entries(net.rooms).map(([k, r]) => chatSummary(k, r)) }) : json(route, 500, { error: '목록 오류' });
                const cm = /^\/api\/admin-chat\/rooms\/([0-9a-f]{24})(\/messages|\/close)?$/.exec(u.pathname);
                if (cm) {
                    const r = net.rooms[cm[1]]; if (!r) return json(route, 404, { error: '대화방을 찾을 수 없어요.' });
                    if (!cm[2]) { if (u.searchParams.get('markRead') === '1') r.adminReadSeq = r.seq; const after = Number(u.searchParams.get('after')) || 0;
                        return json(route, 200, { key: cm[1], deviceId: r.deviceId, nickname: r.nickname, status: r.status, lastSeq: r.seq, userReadSeq: r.userReadSeq, adminReadSeq: r.adminReadSeq, blocked: r.blocked, messages: r.messages.filter((m) => m.seq > after), summary: chatSummary(cm[1], r) }); }
                    if (cm[2] === '/close') { r.status = 'closed'; return json(route, 200, { success: true }); }
                    const body = q.postData() || '', field = (n) => { const m = new RegExp('name="' + n + '"\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--').exec(body); return m ? m[1] : null; };
                    net.replies.push({ type: q.headers()['content-type'] || '', text: field('text'), sendPush: field('sendPush') });
                    if (net.replyDelay) await new Promise((r) => setTimeout(r, net.replyDelay));
                    if (net.reply === 500) return json(route, 500, { error: '서버 오류' });
                    if (net.reply === 400) return json(route, 400, { error: '보낼 내용이 없어요.' });
                    if (net.reply === 'cut') return route.abort('connectionreset');
                    r.seq++; r.messages.push({ seq: r.seq, from: 'admin', text: field('text'), images: [], at: '2026-12-16T13:01:00.000+09:00' }); r.adminReadSeq = r.seq; r.status = 'open';
                    return json(route, 200, { success: true, message: r.messages[r.messages.length - 1], pushed: field('sendPush') === 'true' ? (net.reply === 'nopush' ? 0 : 1) : 0 });
                }
                if (u.pathname === '/api/push-history') { if (net.histDelay) await new Promise((r) => setTimeout(r, net.histDelay)); return net.hist === 'ok' ? json(route, 200, HIST) : json(route, 500, { error: '이력 조회 실패' }); }
                if (u.pathname === '/api/push-custom' && q.method() === 'POST') {
                    net.sent.push(JSON.parse(q.postData()));
                    if (net.push === 'cut') return route.abort('connectionreset');
                    if (net.push === 401) return json(route, 401, { error: '인증이 필요합니다.' });
                    if (net.push === 400) return json(route, 400, { error: '제목, 내용, 발송 대상은 필수입니다.' });
                    if (net.push === 502) return route.fulfill({ status: 502, headers: { ...CORS, 'content-type': 'text/html' }, body: '<html>bad gateway</html>' });
                    if (net.push === 'zero') return json(route, 200, { success: true, successCount: 0, failCount: 0, sentUsers: 0 });
                    if (net.push === 'slow') await new Promise((r) => setTimeout(r, 800));
                    return json(route, 200, { success: true, successCount: 2100, failCount: 3, sentUsers: 2098 });
                }
                return json(route, 404, { error: 'none' });
            }
            if (u.pathname.startsWith('/api/')) {
                const r = await core.handle(new Request('https://wd.test' + u.pathname + u.search, { method: q.method(), headers: q.headers(), body: q.postData() || undefined }));
                return route.fulfill({ status: r.status, contentType: 'application/json', body: await r.text() });
            }
            const f = path.join(WD, 'public', u.pathname === '/' ? 'index.html' : u.pathname);
            return fs.existsSync(f) ? route.fulfill({ path: f }) : route.fulfill({ status: 404, body: '' });
        });
        await p.addInitScript(([pw, tok]) => { if (location.host === 'wd.test') { localStorage.setItem('watchdog_key', pw); if (tok) localStorage.setItem('watchdog_admin_token', tok); } }, [PW, token ? TOKEN : '']);
        await p.goto('https://wd.test/' + hash); await p.waitForFunction(() => document.querySelector('#n-line svg'));
        const t = (sel) => p.locator(sel).first().textContent();
        const waitText = (sel, re) => p.waitForFunction(([s, r]) => { const e = document.querySelector(s); return !!e && new RegExp(r).test(e.textContent); }, [sel, re.source], { timeout: 10000 });
        return { p, ctx, net, errs, t, waitText, close: () => ctx.close() };
    }
    /** 직접 보내기 칸을 채운다. */
    async function fill(w, to, title, body) {
        await w.p.locator('#s-adm .seg button[data-to=' + to + ']').click();
        await w.p.locator('#adm-title').fill(title); await w.p.locator('#adm-body').fill(body);
    }

    try {
        await check('관리 탭 「자주 하는 일」의 특보 직접 보내기 · 보낸 알림 기록은 앱 화면(#m=…)으로 — 머리 이름 · 아래 탭은 관리 · [뒤로]는 관리 탭 · 모르는 화면은 관리 탭', async () => {
            const w = await open();
            await w.p.locator('nav button[data-go=manage]').click(); await w.p.waitForFunction(() => !document.getElementById('s-manage').hidden);
            assert.deepEqual(await w.p.locator('#m-links a.mbtn b').allTextContents(), ['특보 직접 보내기', '보낸 알림 기록', '수집 오류', '자료 수집 현황']);
            await w.p.locator('#m-links a.mbtn', { hasText: '특보 직접 보내기' }).click(); await w.p.waitForFunction(() => location.hash === '#m=send' && !document.getElementById('s-adm').hidden);
            assert.equal(await w.t('#title'), '특보 직접 보내기'); assert.equal(await w.p.locator('nav button[data-go=manage]').getAttribute('aria-current'), 'page');
            assert.equal(await w.p.locator('#frame').isHidden(), true);   // 틀(iframe)이 아니다
            await w.p.locator('#back').click(); await w.p.waitForFunction(() => location.hash === '#manage');
            await w.p.evaluate(() => { location.hash = 'm=zzz'; }); await w.p.waitForFunction(() => !document.getElementById('s-manage').hidden);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★관리자 열쇠가 없으면 로그인 칸 — 틀린 비밀번호는 「맞지 않습니다」 · 맞으면 열쇠만 저장(비밀번호는 저장 안 함)하고 그 화면', async () => {
            const w = await open({ hash: '#m=send', token: false });
            await w.p.waitForSelector('#adm-pw');
            assert.match(await w.p.locator('#s-adm').innerText(), /관리자 센터 비밀번호로 한 번 들어가면/);
            await w.p.locator('#adm-pw').fill('wrong'); await w.p.locator('#s-adm button.main').click(); await w.waitText('#s-adm', /비밀번호가 맞지 않습니다/);
            await w.p.locator('#adm-pw').fill(ADMIN_PW); await w.p.locator('#adm-pw').press('Enter');
            await w.p.waitForSelector('#adm-title');
            assert.equal(await w.p.evaluate(() => localStorage.getItem('watchdog_admin_token')), TOKEN);
            assert.equal(await w.p.evaluate(() => Object.values(localStorage).some((v) => v === 'admin-secret-1')), false);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('[보내기…]는 받는 곳 · 제목 · 내용을 다 채워야 켜진다 · 받는 수는 구독 현황의 두 숫자(실제 수신 · 등록) · 미리보기 · 글자 수', async () => {
            const w = await open({ hash: '#m=send' }); await w.p.waitForSelector('#adm-go');
            assert.equal(await w.p.locator('#adm-go').isDisabled(), true); assert.equal(await w.t('#adm-recv'), '받는 곳을 고르세요');
            await w.p.locator('#s-adm .seg button[data-to=ios]').click(); await w.waitText('#adm-recv', /실제 수신 약 1명 · 등록 4대/);
            await w.p.locator('#s-adm .seg button[data-to=all]').click(); assert.equal(await w.t('#adm-recv'), '실제 수신 약 2000명 · 등록 2140대');
            assert.equal(await w.p.locator('#adm-go').isDisabled(), true);
            await w.p.locator('#adm-title').fill('안내'); assert.equal(await w.p.locator('#adm-go').isDisabled(), true);
            await w.p.locator('#adm-body').fill('   '); assert.equal(await w.p.locator('#adm-go').isDisabled(), true);   // 빈칸만은 내용이 아니다
            await w.p.locator('#adm-body').fill('출항 전 확인'); assert.equal(await w.p.locator('#adm-go').isDisabled(), false);
            assert.equal(await w.t('.pvnote b'), '안내'); assert.match(await w.p.locator('#s-adm').innerText(), /7 \/ 500자/);   // 띄어쓰기도 센다(관리자 센터 alert_push.js 와 같다)
            assert.equal(await w.p.locator('#adm-body').getAttribute('maxlength'), '500');
            assert.deepEqual(w.net.sent, []); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★묻는 창: 받는 곳 · 받는 수 · 제목 · 내용 · 「거둘 수 없습니다」 — [취소]·바깥을 누르면 아무것도 안 나간다', async () => {
            const w = await open({ hash: '#m=send' }); await w.p.waitForSelector('#adm-go');
            await fill(w, 'ios', '안내', '출항 전 확인'); await w.waitText('#adm-recv', /등록 4대/);
            await w.p.locator('#adm-go').click(); await w.p.waitForFunction(() => !document.getElementById('ask').hidden);
            assert.equal(await w.t('#ak-title'), '정말 보낼까요?'); assert.equal(await w.t('#ak-sub'), '보낸 알림은 거둘 수 없습니다.');
            const txt = await w.p.locator('#ak-boxes').innerText();
            assert.match(txt, /받는 곳: iOS 구독자 전원/); assert.match(txt, /실제 수신 약 1명 · 등록 4대/); assert.match(txt, /안내/); assert.match(txt, /출항 전 확인/);
            await w.p.locator('#ak-no').click(); await w.p.waitForTimeout(300);
            await w.p.locator('#adm-go').click(); await w.p.locator('#ask').click({ position: { x: 10, y: 10 } }); await w.p.waitForTimeout(300);
            assert.deepEqual(w.net.sent, []); assert.equal(await w.p.locator('#adm-title').inputValue(), '안내');   // 쓰던 글은 그대로
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★보낸 본문 = 관리자 센터 직접 발송과 같은 칸(targetZones 글 · sendToAllSubscribers · platform) — 전원에는 platform 이 없다 · 받은 휴대폰 수 · 칸을 비운다', async () => {
            // 원본의 「받는 곳 글」과 같아야 보낸 기록에 같은 글로 남는다
            const src = fs.readFileSync(path.join(ROOT, 'client', 'js', 'push', 'alert_push.js'), 'utf8');
            const orig = JSON.parse(/var SEND_ALL_LABEL = (\{[^}]*\})/.exec(src)[1].replace(/(\w+):/g, '"$1":').replace(/'/g, '"'));
            const w = await open({ hash: '#m=send' }); await w.p.waitForSelector('#adm-go');
            assert.deepEqual(await w.p.evaluate(() => Object.fromEntries(Object.entries(SEND_TO).map(([k, v]) => [k, v.label]))), orig);
            await fill(w, 'all', ' 안내 ', ' 출항 전 확인 '); await w.p.locator('#adm-go').click(); await w.p.locator('#ak-go').click();
            await w.waitText('#s-adm .card.okc', /보냈습니다 · 구독자 전원/);
            assert.deepEqual(w.net.sent, [{ title: '안내', content: '출항 전 확인', targetZones: '구독자 전원', sendToAllSubscribers: true }]);
            assert.match(await w.p.locator('#s-adm .card.okc').innerText(), /받은 휴대폰 2098대 · 보낸 조각 2100 · 실패 3/);
            assert.equal(await w.p.locator('#adm-title').inputValue(), ''); assert.equal(await w.p.locator('#adm-go').isDisabled(), true);   // 다시 누르면 또 나가지 않게 비운다
            await fill(w, 'android', '두 번째', '내용'); await w.p.locator('#adm-go').click(); await w.p.locator('#ak-go').click(); await w.waitText('#s-adm .card.okc', /안드로이드 구독자 전원/);
            assert.deepEqual(w.net.sent[1], { title: '두 번째', content: '내용', targetZones: '안드로이드 구독자 전원', sendToAllSubscribers: true, platform: 'android' });
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★묻는 창을 연 뒤 칸을 바꿔도 창에 적힌 것만 나간다 · 보내는 동안 다시 눌러도 한 번만', async () => {
            const w = await open({ hash: '#m=send', push: 'slow' }); await w.p.waitForSelector('#adm-go');
            await fill(w, 'ios', '창에 적힌 제목', '창에 적힌 내용'); await w.p.locator('#adm-go').click(); await w.p.waitForFunction(() => !document.getElementById('ask').hidden);
            await w.p.evaluate(() => { adm.send.to = 'all'; adm.send.title = '바뀐 제목'; document.getElementById('adm-title').value = '바뀐 제목'; });   // 창 뒤에서 칸이 바뀜(키보드 등)
            await w.p.locator('#ak-go').click();
            await w.p.evaluate(() => { sendNow(document.getElementById('s-adm')); sendNow(document.getElementById('s-adm')); });   // 보내는 중에 또 누름
            await w.waitText('#s-adm .card.okc', /보냈습니다/); await w.p.waitForTimeout(300);
            assert.equal(w.net.sent.length, 1); assert.deepEqual(w.net.sent[0], { title: '창에 적힌 제목', content: '창에 적힌 내용', targetZones: 'iOS 구독자 전원', sendToAllSubscribers: true, platform: 'ios' });
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★서버가 거절(400) = 「보내지 못했습니다」 · 답을 못 받음 = 「나갔는지 모릅니다 — 보낸 기록을 먼저」 · 둘 다 쓰던 글은 남는다', async () => {
            const a = await open({ hash: '#m=send', push: 400 }); await a.p.waitForSelector('#adm-go');
            await fill(a, 'all', '안내', '내용'); await a.p.locator('#adm-go').click(); await a.p.locator('#ak-go').click();
            await a.waitText('#s-adm .card.badc', /보내지 못했습니다/); assert.match(await a.p.locator('#s-adm .card.badc').innerText(), /필수입니다/);
            assert.equal(await a.p.locator('#adm-title').inputValue(), '안내'); await a.close();
            const c = await open({ hash: '#m=send', push: 'cut' }); await c.p.waitForSelector('#adm-go');
            await fill(c, 'all', '안내', '내용'); await c.p.locator('#adm-go').click(); await c.p.locator('#ak-go').click();
            await c.waitText('#s-adm .card.warnc', /나갔는지 모릅니다/); assert.match(await c.p.locator('#s-adm .card.warnc').innerText(), /\[보낸 알림 기록\]에서 나갔는지 먼저/);
            assert.doesNotMatch(await c.p.locator('#s-adm .card.warnc').innerText(), /보냈습니다/); await c.close();
            // ★5xx(서버 안 오류 · 프록시) = 일부가 이미 나갔을 수 있다 → 「보내지 못했습니다」가 아니라 「모릅니다」(다시 보내기를 부추기지 않는다 — 별도 검토 1)
            const d = await open({ hash: '#m=send', push: 502 }); await d.p.waitForSelector('#adm-go');
            await fill(d, 'all', '안내', '내용'); await d.p.locator('#adm-go').click(); await d.p.locator('#ak-go').click();
            await d.waitText('#s-adm .card.warnc', /나갔는지 모릅니다 — 서버 오류\(서버 응답 502\)/); assert.equal(await d.p.locator('#s-adm .card.badc').count(), 0); await d.close();
        });
        await check('★받은 휴대폰 0대(서버는 성공이라고 답함)는 초록 「보냈습니다」가 아니다 — 노란 「받은 휴대폰이 0대입니다」', async () => {
            const w = await open({ hash: '#m=send', push: 'zero' }); await w.p.waitForSelector('#adm-go');
            await fill(w, 'ios', '안내', '내용'); await w.p.locator('#adm-go').click(); await w.p.locator('#ak-go').click();
            await w.waitText('#s-adm .card.warnc', /받은 휴대폰이 0대입니다 · iOS 구독자 전원/); assert.equal(await w.p.locator('#s-adm .card.okc').count(), 0);
            assert.doesNotMatch(await w.p.locator('#s-adm').innerText(), /보냈습니다/); await w.close();
        });
        await check('★묻는 창을 띄운 채 휴대폰 [뒤로](화면 옮김) = 취소 — 창이 다른 화면 위에 남지 않고 아무것도 안 나간다', async () => {
            const w = await open({ hash: '#manage' }); await w.p.waitForSelector('#m-links a.mbtn');
            await w.p.locator('#m-links a.mbtn', { hasText: '특보 직접 보내기' }).click(); await w.p.waitForSelector('#adm-go');
            await fill(w, 'all', '안내', '내용'); await w.p.locator('#adm-go').click(); await w.p.waitForSelector('#ask:not([hidden])');
            await w.p.goBack(); await w.p.waitForFunction(() => !document.getElementById('s-manage').hidden);
            assert.equal(await w.p.locator('#ask').isHidden(), true); await w.p.waitForTimeout(200); assert.equal(w.net.sent.length, 0);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★감시자 [로그아웃]은 관리자 열쇠(30일)도 지운다', async () => {
            const w = await open({ hash: '#m=send' }); await w.p.waitForSelector('#adm-go');
            await w.p.evaluate(() => document.getElementById('logout').click());
            assert.equal(await w.p.evaluate(() => localStorage.getItem('watchdog_admin_token')), null); await w.close();
        });
        await check('★보내다가 로그인이 풀리면(401) 열쇠를 지우고 로그인 칸 — 「보냈습니다」가 뜨지 않는다', async () => {
            const w = await open({ hash: '#m=send', push: 401 }); await w.p.waitForSelector('#adm-go');
            await fill(w, 'all', '안내', '내용'); await w.p.locator('#adm-go').click(); await w.p.locator('#ak-go').click();
            await w.p.waitForSelector('#adm-pw'); assert.equal(await w.p.evaluate(() => localStorage.getItem('watchdog_admin_token')), null);
            assert.doesNotMatch(await w.p.locator('#s-adm').innerText(), /보냈습니다/);
            // 다시 로그인하면 「로그인이 풀려 보내지 않았습니다」가 남아 있고, 쓰던 글은 그대로 · [보내기…]가 다시 켜진다
            w.net.push = 'ok'; await w.p.locator('#adm-pw').fill('admin-secret-1'); await w.p.locator('#s-adm button.main').click(); await w.p.waitForSelector('#adm-go');
            assert.match(await w.p.locator('#s-adm .card.badc').innerText(), /로그인이 풀려 보내지 않았습니다/);
            assert.equal(await w.p.locator('#adm-title').inputValue(), '안내'); assert.equal(await w.p.locator('#adm-go').isDisabled(), false); await w.close();
        });
        await check('보낸 알림 기록: 날짜별 줄(시각 · 제목 · 받은 수 · 자동/수동) · 자동/수동 · 종류(시각변경 묶음) · 줄을 누르면 내용 · 받은 수가 없으면 「기록 없음」(0명 아님)', async () => {
            const w = await open({ hash: '#m=history' }); await w.p.waitForSelector('#s-adm .hlist');
            assert.equal(await w.t('#title'), '보낸 알림 기록');
            assert.deepEqual(await w.p.locator('#s-adm .hlist h2').allTextContents(), ['2026년 12월 16일', '2026년 12월 15일']);
            const rows = await w.p.locator('#s-adm button.hrow').evaluateAll((bs) => bs.map((b) => b.innerText.replace(/\s+/g, ' ').trim()));
            assert.deepEqual(rows, ['13:01 풍랑주의보 발표 760명에게 자동', '11:20 긴급 안내 2138명에게 수동', '09:05 발효 시각 변경 받은 수 기록 없음 자동', '22:40 강풍주의보 해제 288명에게 자동']);
            await w.p.locator('#s-adm button.hrow').first().click(); assert.equal(await w.t('#s-adm .hbody'), '동해중부 앞바다\n풍랑주의보');
            await w.p.locator('#s-adm .chips button', { hasText: '수동' }).click(); assert.equal(await w.p.locator('#s-adm button.hrow').count(), 1);
            await w.p.locator('#s-adm .chips button', { hasText: /^전체$/ }).first().click(); await w.p.locator('#s-adm .chips button', { hasText: '시각변경' }).click();
            assert.deepEqual(await w.p.locator('#s-adm button.hrow .hm b').allTextContents(), ['발효 시각 변경']);
            await w.p.locator('#s-adm .chips button', { hasText: '격상 가능성' }).click(); assert.match(await w.p.locator('#s-adm').innerText(), /고른 칸에 맞는 기록이 없습니다/);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('보낸 알림 기록을 못 받으면 「받지 못했습니다 · 보낸 것이 없다는 뜻이 아닙니다」 + [다시 받기]', async () => {
            const w = await open({ hash: '#m=history', hist: 500 }); await w.waitText('#s-adm', /기록을 받지 못했습니다/);
            assert.match(await w.p.locator('#s-adm').innerText(), /보낸 것이 없다는 뜻이 아닙니다/); assert.doesNotMatch(await w.p.locator('#s-adm').innerText(), /보낸 기록이 아직 없습니다/);
            w.net.hist = 'ok'; await w.p.locator('#s-adm button', { hasText: '다시 받기' }).click(); await w.p.waitForSelector('#s-adm .hlist');
            await w.close();
        });
        await check('보낸 뒤 [보낸 알림 기록]을 열면 새로 받는다(먼저 받아 둔 것을 그대로 보이지 않는다)', async () => {
            const w = await open({ hash: '#m=history' }); await w.p.waitForSelector('#s-adm .hlist');
            const before = w.net.asked.filter((x) => x === 'GET /api/push-history').length;
            await w.p.evaluate(() => { location.hash = 'm=send'; }); await w.p.waitForSelector('#adm-go');
            await fill(w, 'all', '안내', '내용'); await w.p.locator('#adm-go').click(); await w.p.locator('#ak-go').click(); await w.waitText('#s-adm .card.okc', /보냈습니다/);
            await w.p.evaluate(() => { location.hash = 'm=history'; }); await w.p.waitForSelector('#s-adm .hlist');
            assert.equal(w.net.asked.filter((x) => x === 'GET /api/push-history').length, before + 1);
            await w.close();
        });
        await check('★기록을 받는 중에 보냈으면 늦게 온 옛 답은 버리고 다시 열 때 새로 받는다(별도 검토 2) · 확인 창이 떠 있는 동안 로그인이 풀려도 단추가 잠기지 않는다(별도 검토 3)', async () => {
            const w = await open({ hash: '#m=history' }); w.net.histDelay = 1500; await w.p.locator('#s-adm button', { hasText: '새로 고침' }).click();
            await w.p.evaluate(() => { location.hash = 'm=send'; }); await w.p.waitForSelector('#adm-go');
            await fill(w, 'all', '안내', '내용'); await w.p.locator('#adm-go').click(); await w.p.locator('#ak-go').click(); await w.waitText('#s-adm .card.okc', /보냈습니다/);
            await w.p.waitForTimeout(1800); assert.equal(await w.p.evaluate(() => adm.hist.items), null);
            w.net.histDelay = 0; const n = w.net.asked.filter((x) => x === 'GET /api/push-history').length;
            await w.p.evaluate(() => { location.hash = 'm=history'; }); await w.p.waitForSelector('#s-adm .hlist');
            assert.equal(w.net.asked.filter((x) => x === 'GET /api/push-history').length, n + 1);
            // 확인 창을 띄운 채 화면이 로그인 칸으로 바뀌었다(구독 현황이 401) → [지금 보내기]를 눌러도 오류 없이, 다시 로그인하면 단추가 켜진다
            await w.p.evaluate(() => { location.hash = 'm=send'; }); await w.p.waitForSelector('#adm-go');
            await fill(w, 'all', '안내', '내용'); await w.p.locator('#adm-go').click(); await w.p.waitForSelector('#ask:not([hidden])');
            await w.p.evaluate(() => { localStorage.removeItem('watchdog_admin_token'); drawNative('send'); });
            await w.p.locator('#ak-go').click(); await w.p.waitForTimeout(300);
            assert.equal(await w.p.evaluate(() => adm.send.busy), false); assert.deepEqual(w.errs, []);
            await w.close();
        });
        // ───────── 문의(C안 3단계 ①) ─────────
        await check('관리 탭 「처리할 것 · 문의」는 앱 화면 문의 목록(#m=chat) — 답장 필요 1 · 전체 · 끝난 것 · 이름(별명 없으면 관리자 센터와 같은 규칙) · 보낸 곳 · 차단됨 · 모르는 대화방 열쇠는 관리 탭', async () => {
            const w = await open({ hash: '#manage' }); await w.p.waitForSelector('#m-todo a.mbtn');
            assert.equal(await w.p.locator('#m-todo a.mbtn').first().getAttribute('href'), '#m=chat');
            await w.p.locator('#m-todo a.mbtn').first().click(); await w.p.waitForSelector('#s-adm button.crow');
            assert.equal(await w.t('#title'), '문의'); assert.equal(await w.p.locator('nav button[data-go=manage]').getAttribute('aria-current'), 'page');
            assert.deepEqual(await w.p.locator('#s-adm .chips button').allTextContents(), ['답장 필요 1', '전체', '끝난 것']);
            const rows = () => w.p.locator('#s-adm button.crow').evaluateAll((bs) => bs.map((b) => b.innerText.replace(/\s+/g, ' ').trim()));
            assert.deepEqual(await rows(), ['어 어민 이용자 앱 · 묵호항 기준이에요 12:56 답장 필요 새 글 1']);
            await w.p.locator('#s-adm .chips button', { hasText: '전체' }).click(); assert.equal((await rows()).length, 2);
            const b = (await rows())[1]; assert.match(b, /PC 웹 · 네/); assert.match(b, /끝남/); assert.match(b, /차단됨/); assert.match(b, /^\S (파란|깊은|맑은|넓은|잔잔한|거센|투명한|청명한|푸른|고요한|빛나는|신비한|용감한|씩씩한|빠른)\S+\d{3} /);
            await w.p.locator('#s-adm .chips button', { hasText: '끝난 것' }).click(); assert.equal((await rows()).length, 1);
            await w.p.evaluate(() => { location.hash = 'm=room.zz'; }); await w.p.waitForFunction(() => !document.getElementById('s-manage').hidden);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★문의 대화방: 말풍선(사용자 왼쪽 · 관리자 오른쪽 · 주제 · 사진 · 날짜 줄) · 머리 이름 · 보는 동안만 읽음(markRead=1) · [뒤로]는 문의 목록', async () => {
            const w = await open({ hash: '#m=chat' }); await w.p.waitForSelector('#s-adm button.crow');
            await w.p.locator('#s-adm button.crow').first().click(); await w.p.waitForSelector('#s-adm .cb');
            assert.equal(await w.p.evaluate(() => location.hash), '#m=room.' + 'a'.repeat(24)); assert.equal(await w.t('#title'), '어민 이용자');
            assert.deepEqual(await w.p.locator('#s-adm .cb').evaluateAll((bs) => bs.map((b) => [b.className, b.innerText.replace(/\s+/g, ' ').trim()])), [['cb you', '오류 제보 물때표가 어제랑 다르게 나와요 앱 · 12:55'], ['cb you', '묵호항 기준이에요 앱 · 12:56']]);
            assert.equal(await w.t('#s-adm .cday'), '2026년 12월 16일');
            assert.equal(await w.p.locator('#s-adm .cpic img').getAttribute('src'), APP + '/api/admin-chat/image/' + 'a'.repeat(24) + '_' + 'c'.repeat(24) + '.jpg');
            assert.ok(w.net.asked.some((x) => x === 'GET /api/admin-chat/rooms/' + 'a'.repeat(24)), '대화방을 받았다'); assert.equal(w.net.rooms['a'.repeat(24)].adminReadSeq, 2);   // 화면에 떠 있으니 읽음
            assert.match(await w.p.locator('#s-adm').innerText(), /앱 · 오류 제보/);
            await w.p.locator('#back').click(); await w.p.waitForFunction(() => location.hash === '#m=chat');
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★답장: 글 + 「사용자 휴대폰에 알림」(기본 켜짐)을 multipart 로 · 보내는 동안 한 번만 · 다 되면 칸을 비우고 내 말풍선이 오른쪽에 · 알림을 끄면 sendPush=false', async () => {
            const w = await open({ hash: '#m=room.' + 'a'.repeat(24) }); await w.p.waitForSelector('#s-adm .cb');
            assert.equal(await w.p.locator('#adm-send').isDisabled(), true); assert.equal(await w.p.locator('#adm-push').isChecked(), true);
            await w.p.locator('#adm-reply').fill('확인해 보니 새 해 조석 자료로 바뀌었습니다'); await w.p.locator('#adm-send').click(); await w.p.locator('#adm-send').click({ force: true, trial: false }).catch(() => {});
            await w.waitText('#s-adm .creply .sub', /보냈습니다 · 사용자 휴대폰 1대에 알림/);
            assert.equal(w.net.replies.length, 1); assert.match(w.net.replies[0].type, /^multipart\/form-data/); assert.deepEqual([w.net.replies[0].text, w.net.replies[0].sendPush], ['확인해 보니 새 해 조석 자료로 바뀌었습니다', 'true']);
            assert.equal(await w.p.locator('#adm-reply').inputValue(), '');
            await w.p.waitForFunction(() => document.querySelectorAll('#s-adm .cb.me').length === 1); assert.match(await w.t('#s-adm .cb.me'), /확인해 보니/);
            await w.p.locator('#adm-push').uncheck(); await w.p.locator('#adm-reply').fill('두 번째'); await w.p.locator('#adm-send').click(); await w.waitText('#s-adm .creply .sub', /알림 없이/);
            assert.equal(w.net.replies[1].sendPush, 'false');
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★답장이 거절(400)되면 「보내지 못했습니다」 · 답을 못 받으면 「나갔는지 모릅니다 — 아래 대화에 내 글이 보이면 나간 것」 · 둘 다 쓰던 글은 남는다', async () => {
            const w = await open({ hash: '#m=room.' + 'a'.repeat(24) }); await w.p.waitForSelector('#s-adm .cb'); w.net.reply = 400;
            await w.p.locator('#adm-reply').fill('안내'); await w.p.locator('#adm-send').click(); await w.waitText('#s-adm .creply .sub', /보내지 못했습니다 — 보낼 내용이 없어요/);
            assert.equal(await w.p.locator('#adm-reply').inputValue(), '안내');
            w.net.reply = 'cut'; await w.p.locator('#adm-send').click(); await w.waitText('#s-adm .creply .sub', /나갔는지 모릅니다/);
            assert.match(await w.t('#s-adm .creply .sub'), /아래 대화에 내 글이 보이면 나간 것/); assert.equal(await w.p.locator('#adm-reply').inputValue(), '안내');
            assert.doesNotMatch(await w.t('#s-adm .creply .sub'), /보냈습니다/); await w.close();
        });
        await check('★보는 동안 5초마다 새 글을 받아 붙인다 — 쓰던 답장은 지워지지 않는다 · [대화 끝내기]', async () => {
            const w = await open({ hash: '#m=room.' + 'a'.repeat(24) }); await w.p.waitForSelector('#s-adm .cb');
            await w.p.locator('#adm-reply').fill('쓰는 중'); const r = w.net.rooms['a'.repeat(24)];
            r.seq = 3; r.messages.push({ seq: 3, from: 'user', text: '아 그렇군요 감사합니다', images: [], at: '2026-12-16T13:05:00.000+09:00', source: 'app' });
            await w.p.waitForFunction(() => document.querySelectorAll('#s-adm .cb').length === 3, null, { timeout: 9000 });
            assert.equal(await w.p.locator('#adm-reply').inputValue(), '쓰는 중'); assert.equal(r.adminReadSeq, 3);
            await w.p.locator('#s-adm button', { hasText: '대화 끝내기' }).click(); await w.p.waitForSelector('#ask:not([hidden])');   // 한 번 묻는다(관리자 센터와 같다)
            await w.p.locator('#ak-no').click(); assert.equal(r.status, 'open');
            await w.p.locator('#s-adm button', { hasText: '대화 끝내기' }).click(); await w.p.locator('#ak-go').click(); await w.waitText('#s-adm .creply .sub', /대화를 끝냈습니다/);
            assert.equal(r.status, 'closed'); assert.match(await w.p.locator('#s-adm').innerText(), /끝난 대화 — 사용자가 다시 쓰면 다시 열립니다/);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★보내는 도중 나갔다 같은 방으로 돌아와도: 다 되면 칸이 비고 결과가 보인다(두 번 보내기 막기) · 알림 0대는 노란 「0대」 · 보내는 동안 알림 칸은 잠김', async () => {
            const A = 'a'.repeat(24), w = await open({ hash: '#m=room.' + A }); await w.p.waitForSelector('#s-adm .cb'); w.net.replyDelay = 1500; w.net.reply = 'nopush';
            await w.p.locator('#adm-reply').fill('첫 답장'); await w.p.locator('#adm-send').click(); assert.equal(await w.p.locator('#adm-push').isDisabled(), true);
            await w.p.locator('#back').click(); await w.p.waitForFunction(() => location.hash === '#m=chat');
            await w.p.evaluate((k) => { location.hash = 'm=room.' + k; }, A); await w.p.waitForSelector('#adm-reply');
            assert.equal(await w.t('#adm-send'), '보내는 중…');
            await w.waitText('#adm-note', /글은 보냈습니다 · 사용자 휴대폰 알림은 0대/); assert.match(await w.p.locator('#adm-note').getAttribute('class'), /warnt/);
            assert.equal(await w.p.locator('#adm-reply').inputValue(), ''); assert.equal(await w.p.locator('#adm-send').isDisabled(), true); assert.equal(w.net.replies.length, 1);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★A 방에서 보내는 중에 B 방으로 가도: B 의 단추는 잠기지 않고, A 로 돌아오면 A 의 결과(「나갔는지 모릅니다」)와 쓰던 글이 그대로', async () => {
            const A = 'a'.repeat(24), B = 'b'.repeat(24), w = await open({ hash: '#m=room.' + A }); await w.p.waitForSelector('#s-adm .cb'); w.net.replyDelay = 1500; w.net.reply = 500;
            await w.p.locator('#adm-reply').fill('A 에 쓴 긴 답장'); await w.p.locator('#adm-send').click();
            await w.p.evaluate((k) => { location.hash = 'm=room.' + k; }, B); await w.p.waitForSelector('#s-adm .cb');
            assert.equal(await w.t('#adm-send'), '보내기'); assert.equal(await w.p.locator('#adm-reply').inputValue(), '');
            await w.p.waitForTimeout(1800);
            await w.p.evaluate((k) => { location.hash = 'm=room.' + k; }, A); await w.p.waitForSelector('#s-adm .cb');
            assert.match(await w.t('#adm-note'), /나갔는지 모릅니다/); assert.equal(await w.p.locator('#adm-reply').inputValue(), 'A 에 쓴 긴 답장');
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★감시자 비밀번호 칸으로 바뀌면(본 화면이 숨음) 5초 확인이 멈춰 읽음 처리하지 않는다 · 관리자 로그인 칸에서도 멈춘다', async () => {
            const A = 'a'.repeat(24), w = await open({ hash: '#m=room.' + A }); await w.p.waitForSelector('#s-adm .cb'); const r = w.net.rooms[A];
            await w.p.evaluate(() => show(false)); r.seq = 3; r.messages.push({ seq: 3, from: 'user', text: '새 글', images: [], at: '2026-12-16T13:05:00.000+09:00', source: 'app' });
            const n = w.net.asked.length; await w.p.waitForTimeout(6000);
            assert.equal(r.adminReadSeq, 2); assert.equal(w.net.asked.length, n); await w.close();
            const v = await open({ hash: '#m=room.' + A }); await v.p.waitForSelector('#s-adm .cb');
            await v.p.evaluate(() => localStorage.setItem('watchdog_admin_token', 'old')); await v.p.waitForSelector('#adm-pw', { timeout: 9000 });
            await v.p.locator('#adm-pw').fill('admin-sec'); await v.p.waitForTimeout(6000); assert.equal(await v.p.locator('#adm-pw').inputValue(), 'admin-sec');
            await v.close();
        });
        await check('문의 목록을 못 받으면 「받지 못했습니다 · 문의가 없다는 뜻이 아닙니다」 + [다시 받기] · 없는 대화방은 「대화방이 없습니다」', async () => {
            const w = await open({ hash: '#m=chat' }); w.net.chat = 500;
            await w.p.evaluate(() => { adm.chat.rooms = null; drawNative('chat'); }); await w.waitText('#s-adm', /문의 목록을 받지 못했습니다/);
            assert.match(await w.p.locator('#s-adm').innerText(), /문의가 없다는 뜻이 아닙니다/); assert.doesNotMatch(await w.p.locator('#s-adm').innerText(), /문의가 아직 없습니다/);
            w.net.chat = 'ok'; await w.p.locator('#s-adm button', { hasText: '다시 받기' }).click(); await w.p.waitForSelector('#s-adm button.crow');
            await w.p.evaluate(() => { location.hash = 'm=room.' + 'f'.repeat(24); }); await w.waitText('#s-adm', /대화방이 없습니다/);
            assert.equal(await w.p.locator('#adm-send').isDisabled(), true); await w.close();
        });
    } finally { await browser.close(); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
