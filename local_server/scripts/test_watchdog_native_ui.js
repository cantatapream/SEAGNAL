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

// 클로드 작업(C안 3단계 ②) — 서버 services/claude_relay.js view() · roomView() 꼴을 줄인 가짜. 시각은 서버 꼴(KST +09:00)
function clData() {
    return {
        conn: { prod: true, via: 'own', channel: 'own', own_ready: true, autorun_ready: true, session_key: true, fires_last_hour: 2, fire_limit: 20, last_problem: null },
        rooms: {
            r1: { id: 'r1', title: '어젯밤 브리핑 세션', closed: false, job: null, waiting: 0, msgs: [
                { id: 'm1', role: 'admin', text: '어젯밤 브리핑 세션 어떻게 됐어?', at: '2026-12-16T12:50:00+09:00' },
                { id: 'm2', role: 'note', text: '세션 시작', at: '2026-12-16T12:51:00+09:00' },
                { id: 'm3', role: 'claude', text: '## 결과\n- **브리핑**: 정상\n- 표 `ok`\n<script>window.__x=1</script><img src=x onerror="window.__y=1">\n[변경](https://github.com/x/y/pull/1)', at: '2026-12-16T12:58:00+09:00', pr_url: 'https://github.com/x/y/pull/9' },
                { id: 'm4', role: 'claude', text: '세션이 중간에 끊겼습니다', at: '2026-12-16T12:59:00+09:00', failed: true }] },
            r2: { id: 'r2', title: '서버 느림 원인', closed: false, job: null, waiting: 1, msgs: [{ id: 'm5', role: 'admin', text: '서버가 느린 까닭 봐 줘', at: '2026-12-16T11:00:00+09:00', pending: true }] },
        },
        decisions: [{ id: 'd1', room: 'r1', room_title: '어젯밤 브리핑 세션', title: '브리핑 다시 돌릴까요?', background: '어젯밤 한 번 실패', why: '자료가 들어왔다', options: ['다시 돌리기', '그대로 두기'], at: '2026-12-16T12:58:00+09:00', answer: null }],
        tasks: { at: '2026-12-16T12:00:00+09:00', every_hours: 6, stale: false, list: [{ id: 't1', name: '아침 브리핑 점검', enabled: true, schedule: '매일 07:00', next: '12-17 07:00', last_status: '성공', last_at: '12-16 07:00' }] },
        task: { id: 't1', about: '아침 브리핑이 나갔는지 본다', runs: [{ at: '12-16 07:00', status: '성공', text: '## 점검\n- 모두 정상' }], session: 's1' },
        asks: [], answers: [], retries: [], closes: [], next: 3,
    };
}
function clRoomSummary(r) { const last = r.msgs.filter((m) => m.role !== 'note').pop(); return { id: r.id, title: r.title, closed: r.closed, job: r.job, waiting: r.waiting, updated_at: (last || {}).at, last: last ? { role: r.msgs.length && last.role, text: last.text, at: last.at, failed: !!last.failed } : null }; }

// 통보문 확인(C안 3단계 ③) — 서버 services/bulletin_admin_decide.js items() · detail() · preview() 꼴을 줄인 가짜. 건 열쇠는 「코드:해시」 꼴(콜론이 든다)
const BK1 = 'KTKO123:aa11bb22cc', BK2 = 'KTKO124:dd33ee44ff', BK3 = 'KTKO125:0011223344';
function blData() {
    const at = Date.parse('2026-12-16T13:00:00+09:00');
    const it1 = { key: BK1, office: '대전청', ho: '제11-6호', inMs: at, 종류: '해제예고', 해역표현: '서해중부앞바다', 근거문장: '서해중부앞바다 풍랑주의보 해제 예고를 8일 새벽으로 변경합니다', 까닭: '바뀐 해제 시각(시간_후)이 시각 꼴이 아니거나', state: '결정 대기', notified: null, notifyTries: 2, zoneAi: null };
    const it2 = { key: BK2, office: '광주청', ho: '제12-1호', inMs: at - 3600e3, 종류: '해제', 해역표현: '서해남부앞바다', 근거문장: '서해남부앞바다 해제', 까닭: '…', state: '결정함', decision: { id: 'dabc', action: '해제', units: ['서해남부앞바다'], at: at - 1800e3, applied: [{ unit: '서해남부앞바다', ok: true }] } };
    const it3 = { key: BK3, office: '부산청', ho: '제9-2호', inMs: at - 7200e3, 종류: '예비취소', 해역표현: '남해동부먼바다', 근거문장: '예비특보 취소', 까닭: '…', state: '지나감' };
    const units = [
        { unit: '서해중부앞바다', parent: '서해중부앞바다', isParent: true, now: '풍랑주의보 발효 중 · 해제 예정 7일 밤', actions: ['해제', '해제예고'], rows: [{ time: '2026-12-16 13:00', office: '대전청', ho: '제11-6호', act: '', lines: ['서해중부앞바다 해제 예고 8일 새벽'], state: '풍랑주의보', mine: true }] },
        { unit: '서해중부앞바다중부연안', parent: '서해중부앞바다', isParent: false, now: '풍랑주의보 발효 중', actions: ['해제', '해제예고'], rows: [] },
    ];
    return { head: { aiLastAt: at, listsOkMs: at + 60000, stale: false, aiOff: false, aiFailed: [], notifyFailed: 0 }, items: [it1, it2, it3],
        detail: { item: Object.assign({}, it1, { units: units.map((u) => u.unit), suggest: ['서해중부앞바다'], guess: true }), sections: [{ label: '내용', text: '서해중부앞바다 풍랑주의보 해제 예고를 8일 새벽으로 변경합니다\n<b>태그</b>' }], units,
            compare: { says: '해제 예정 → 8일 새벽(03~06시)', verdict: 'diff', rows: [{ unit: '서해중부앞바다', now: '풍랑주의보 · 해제 예정 7일 밤', same: false }, { unit: '서해중부앞바다중부연안', now: '풍랑주의보', same: null, outside: true }] },
            times: [{ text: '8일 새벽(03시~06시)', from: '내용', ms: null }, { text: '8일 06시', from: '내용', ms: Date.parse('2026-12-18T06:00:00+09:00') }] },
        previews: [], applies: [], dismisses: [], undos: [], pv: 'ok', ap: 'ok', list: 'ok' };
}

// 수집 오류(manage_errors.js) 가짜 자료 — 서버 routes/admin.js 와 같은 꼴. 통보문 열쇠에는 ':' 가 들어 있다(주소에 넣을 때 싸야 한다)
const RK1 = 'KTKO201:20261216', RK2 = 'KTKO202:20261216', PK1 = 'KTKO301:20261216', FK1 = 'KTKO401:20261216';
function erData() {
    return { review: [{ reportId: RK1, title: '서해중부 풍랑 통보 제3호', referenceText: '참고사항 해상키워드: 풍랑, 너울', detectedAt: '2026-12-16T04:40:00.000Z', acknowledged: false },
            { reportId: RK2, title: '남해 통보 제7호', referenceText: '6시간 재시도 실패 (사유: 빈 통보문, 36회 시도)', detectedAt: '2026-12-16T03:10:00.000Z', acknowledged: false },
            { reportId: 'OLD', title: '확인한 것', referenceText: '', detectedAt: '2026-12-15T03:10:00.000Z', acknowledged: true }],
        retry: { [PK1]: { title: '동해 통보 제2호', reason: 'API_RATE_LIMIT', firstSeen: '2026-12-16T02:26:00.000Z', retryCount: 4 } },
        fail: [{ reportId: FK1, title: '제주 통보 제5호', error: 'AI 응답 없음', retriesUsed: 5, failedAt: '2026-12-16T03:55:00.000Z' }],
        dmdw: [{ id: 'dm1', type: 'login_fail_credential', title: '방재기상플랫폼 로그인 실패', body: '아이디나 비밀번호를 확인하세요', detail: 'HTTP 401', detectedAt: '2026-12-16T04:20:00.000Z', acknowledged: false },
            { id: 'dm2', type: 'recovered', title: '방재기상플랫폼 다시 됨', body: '로그인이 다시 됩니다', detectedAt: '2026-12-16T02:00:00.000Z', acknowledged: true, acknowledgedReason: 'auto-recovered', acknowledgedAt: '2026-12-16T02:00:05.000Z' }],
        keys: [{ label: '기본', onCooldown: false, remainingMs: 0 }, { label: '보조', onCooldown: true, remainingMs: 7 * 60000 + 1 }],
        down: {}, act: 'ok', actDelay: 0, calls: [] };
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
        const errs = [], net = { push, hist, sent: [], asked: [], rooms: chatRooms(), replies: [], chat: 'ok', reply: 'ok', cl: clData(), bl: blData(), er: erData() }; p.on('pageerror', (e) => errs.push(String(e)));
        const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,x-admin-token', 'access-control-allow-methods': 'GET,POST,DELETE' };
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
                // ── 클로드 작업(claude-relay) ──
                if (u.pathname.startsWith('/api/admin/claude-relay/')) {
                    const C = net.cl, sub = u.pathname.slice('/api/admin/claude-relay/'.length), body = q.method() === 'POST' ? JSON.parse(q.postData() || '{}') : null;
                    if (sub === 'state') { if (C.state === 500) return json(route, 500, { ok: false, error: '상태 오류' });
                        return json(route, 200, { ok: true, connection: C.conn, rooms: Object.values(C.rooms).map(clRoomSummary), decisions: C.decisions, reports: [{ task: '아침 브리핑', stage: 'done', text: '끝', at: '2026-12-16T07:05:00+09:00', pr_url: 'https://github.com/x/y/pull/2' }], tasks: C.tasks, others: [{ name: '자동반영', screen: 'ai.chatbot.autorun', pending: 1 }, { name: '조석', screen: 'tide', pending: null }] }); }
                    if (sub === 'tasks/t1') { if (C.taskDelay) await new Promise((r) => setTimeout(r, C.taskDelay)); return json(route, 200, { ok: true, task: C.task }); }
                    if (sub === 'tasks/t2') return json(route, 200, { ok: true, task: { id: 't2', about: '저녁 점검을 한다', runs: [], session: 's2' } });
                    if (sub === 'ask') { C.asks.push(body); if (C.askDelay) await new Promise((r) => setTimeout(r, C.askDelay));
                        if (C.ask === 400) return json(route, 400, { ok: false, error: '글이 비었습니다' }); if (C.ask === 'cut') return route.abort('connectionreset');
                        let id = body.room; if (!id) { id = 'r' + C.next++; C.rooms[id] = { id, title: body.text.slice(0, 20), closed: false, job: null, waiting: 0, msgs: [] }; }
                        C.rooms[id].msgs.push({ id: 'n' + C.asks.length, role: 'admin', text: body.text, at: '2026-12-16T13:10:00+09:00' }); C.rooms[id].job = { status: 'fired' };
                        return json(route, 200, { ok: true, room: id, msg: 'n1', fire: { fired: true, run_id: 'cr-1' } }); }
                    const rm = /^rooms\/(r\d+)(\/retry|\/close)?$/.exec(sub), dm = /^decisions\/(d\d+)\/answer$/.exec(sub);
                    if (rm) { const r = C.rooms[rm[1]]; if (!r) return json(route, 404, { ok: false, error: '없는 대화방' });
                        if (rm[2] === '/retry') { C.retries.push(rm[1]); r.waiting = 0; return json(route, 200, { ok: true, fire: { fired: false, why: 'rate' } }); }
                        if (rm[2] === '/close') { C.closes.push(body); r.closed = !!body.closed; return json(route, 200, { ok: true, closed: r.closed }); }
                        return json(route, 200, { ok: true, room: r, decisions: C.decisions.filter((d) => d.room === r.id) }); }
                    if (dm) { C.answers.push([dm[1], body]); if (C.ansDelay) await new Promise((r) => setTimeout(r, C.ansDelay)); const d = C.decisions.find((x) => x.id === dm[1]); d.answer = { choice: body.choice, label: body.choice != null ? d.options[body.choice] : undefined, text: body.text, at: '2026-12-16T13:11:00+09:00' };
                        return json(route, 200, { ok: true, id: d.id, fire: { fired: true } }); }
                }
                // ── 통보문 확인(bulletin-decide) — 서버처럼 거절도 200 + {ok:false} ──
                if (u.pathname.startsWith('/api/admin/bulletin-decide/')) {
                    const B = net.bl, sub = u.pathname.slice('/api/admin/bulletin-decide/'.length), body = q.method() === 'POST' ? JSON.parse(q.postData() || '{}') : null;
                    if (sub === 'list') return B.list === 'html' ? route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: 'null' }) : B.list === 'ok' ? json(route, 200, { ok: true, head: B.head, items: B.items }) : json(route, 500, { ok: false, error: '처리하지 못했습니다: 목록' });
                    if (sub === 'item') return u.searchParams.get('key') === BK1 ? json(route, 200, Object.assign({ ok: true }, B.detail)) : json(route, 200, { ok: false, error: '그 건을 찾을 수 없습니다.' });
                    if (sub === 'preview') { B.previews.push(body); if (B.pvDelay) await new Promise((r) => setTimeout(r, B.pvDelay)); if (B.pv === 'refuse') return json(route, 200, { ok: false, error: '일시가 이미 지났거나 열흘보다 멉니다. 다시 고르세요.' });
                        return json(route, 200, { ok: true, units: body.units.map((x) => ({ unit: x, before: '해제 예정 7일 밤', after: '해제 예정 8일 새벽', applied: B.pv !== 'none', what: B.pv === 'none' ? '걸리지 않는다' : '해제예고' })),
                            pushes: B.pv === 'none' ? [] : [{ title: '[풍랑주의보] 해제 예고 변경', body: '서해중부앞바다\n8일 새벽' }], notes: ['지금은 MMIS 기준이라 이 결정은 사용자 화면·푸시에 나가지 않습니다.'], sig: 'sig' + B.previews.length, canApply: B.pv !== 'none', decision: { action: body.action, timeMs: body.timeMs || null, timeText: body.timeText || (body.band ? '8일 ' + body.band.name : null) } }); }
                    if (sub === 'apply') { B.applies.push(body); if (B.apDelay) await new Promise((r) => setTimeout(r, B.apDelay));
                        if (B.ap === 'changed') { B.ap = 'ok'; return json(route, 200, { ok: false, changed: true, error: '미리보기 뒤에 상태가 바뀌었습니다. 미리보기를 다시 확인하세요.' }); }
                        if (B.ap === 'refuse') return json(route, 200, { ok: false, error: '고른 해역 어디에도 걸리지 않습니다.' }); if (B.ap === 'cut') return route.abort('connectionreset');
                        return json(route, 200, { ok: true, id: 'dnew', at: 1 }); }
                    if (sub === 'dismiss') { B.dismisses.push(body); return json(route, 200, { ok: true }); }
                    if (sub === 'undo') { B.undos.push(body); return json(route, 200, { ok: true }); }
                }
                // ── 수집 오류(routes/admin.js) — down[칸] = 500 이면 그 칸만 못 받는다 · act = 처리의 답('ok' | 500 | 'cut' | 'nope'(200 + success:false)) ──
                const E = net.er, er = /^\/api\/admin\/(review-needed\/pending|review-needed\/acknowledge|review-needed\/acknowledge-all|pending-retries|collect-failures|dmdw-errors|gemini-status)(?:\/([^/]+))?(\/raw|\/acknowledge)?$/.exec(u.pathname);
                if (er) {
                    const [, what, id, tail] = er, m = q.method(), page = (a) => json(route, 200, { data: a, pagination: { page: 1, limit: 100, total: a.length, totalPages: 1 } });
                    const down = { 'review-needed/pending': 'review', 'pending-retries': 'retry', 'collect-failures': 'fail', 'dmdw-errors': 'dmdw', 'gemini-status': 'gem' }[what];
                    if (m === 'GET' && !tail && !id) {
                        if (E.down[down] === 500) return json(route, 500, { error: down + ' 조회 오류' });
                        if (E.down[down] === 'html') return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: '{"x":1}' });
                        if (what === 'review-needed/pending') { const a = E.review.filter((r) => !r.acknowledged); if (E.listDelay) { const d = E.listDelay; E.listDelay = 0; await new Promise((r) => setTimeout(r, d)); } return page(a); }   // 늦게 답해도 내용은 요청이 온 때의 것
                        if (what === 'pending-retries') return page(Object.entries(E.retry).map(([k, v]) => ({ reportId: k, ...v, elapsedMs: 95 * MIN })));
                        if (what === 'collect-failures') return page(E.fail);
                        if (what === 'dmdw-errors') return json(route, 200, E.dmdw);
                        return json(route, 200, { keys: E.keys, count: E.keys.length, hasAnyKey: E.keys.length > 0 });
                    }
                    if (tail === '/raw') { if (E.rawDelay) await new Promise((r) => setTimeout(r, E.rawDelay)); E.calls.push('RAW ' + decodeURIComponent(id)); return E.raw === 500 ? json(route, 500, { error: '원문 오류' }) : json(route, 200, { reportId: decodeURIComponent(id), rawText: '[동해 통보 제2호]\n동해중부앞바다 풍랑주의보' }); }
                    const body = q.postData() ? JSON.parse(q.postData()) : null; E.calls.push(m + ' ' + u.pathname + (body ? ' ' + JSON.stringify(body) : ''));
                    if (E.actDelay) await new Promise((r) => setTimeout(r, E.actDelay));
                    if (E.act === 500) return json(route, 500, { error: '서버 오류' }); if (E.act === 'cut') return route.abort('connectionreset');
                    if (E.act === 'nope') return json(route, 200, { success: false, message: '검토 필요 항목 없음' });
                    if (what === 'review-needed/acknowledge') { const r = E.review.find((x) => x.reportId === body.reportId); if (r) r.acknowledged = true; }
                    else if (what === 'review-needed/acknowledge-all') E.review.forEach((r) => { r.acknowledged = true; });
                    else if (what === 'pending-retries' && m === 'DELETE') { const k = decodeURIComponent(id); if (!E.retry[k]) return json(route, 404, { error: '대기열에 해당 항목이 없습니다.' }); delete E.retry[k]; }
                    else if (what === 'collect-failures' && m === 'DELETE') E.fail = [];
                    else if (what === 'dmdw-errors' && tail === '/acknowledge') E.dmdw.find((x) => x.id === id).acknowledged = true;
                    else if (what === 'dmdw-errors' && m === 'DELETE') E.dmdw = id ? E.dmdw.filter((x) => x.id !== id) : [];
                    return json(route, 200, { success: true });
                }
                if (u.pathname === '/api/push-counter') return net.counter === 500 ? json(route, 500, { error: '조회 실패' }) : net.counter === 'odd' ? json(route, 200, { totalSends: null }) : json(route, 200, { totalSends: 4518, totalCount: 1612070 });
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

        // ───────── 클로드 작업(C안 3단계 ②) ─────────
        await check('관리 탭 「처리할 것 · 클로드 작업」은 앱 화면(#m=claude) — 연결 한 줄 · 정하실 것(보기 단추) · 대화 목록(전달 안 된 글 · 실패) · 모르는 방 번호는 관리 탭', async () => {
            const w = await open({ hash: '#manage' }); await w.p.waitForSelector('#m-todo a.mbtn');
            const a = w.p.locator('#m-todo a.mbtn', { hasText: '클로드 작업' }); assert.equal(await a.getAttribute('href'), '#m=claude');
            await a.click(); await w.p.waitForSelector('#s-adm [data-decision=d1]');
            assert.equal(await w.t('#title'), '클로드 작업'); assert.equal(await w.p.locator('#frame').isHidden(), true);
            assert.match(await w.t('#s-adm .clconn'), /세션 연결됨 — 전용 창구/); assert.match(await w.t('#s-adm .clconn'), /깨우기 2\/20/);
            assert.deepEqual(await w.p.locator('#s-adm [data-decision=d1] button.clopt').allTextContents(), ['다시 돌리기', '그대로 두기']);
            const rows = await w.p.locator('#s-adm button.crow').evaluateAll((bs) => bs.map((b) => b.innerText.replace(/\s+/g, ' ').trim()));
            assert.equal(rows.length, 2); assert.match(rows[0], /어젯밤 브리핑 세션 클로드: 세션이 중간에 끊겼습니다 .*실패/); assert.match(rows[1], /서버 느림 원인 나: 서버가 느린 까닭 봐 줘 .*전달 안 된 글 1/);
            for (const h of ['#m=croom.zz', '#m=croom', '#m=croom.r1x']) { await w.p.evaluate((x) => { location.hash = x; }, h); await w.p.waitForFunction(() => !document.getElementById('s-manage').hidden); }
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★정하실 것: 보기 단추를 누르면 그 번호로 한 번 답하고(choice) 「답함 · 바꿀 수 있음」 · 글로 답하기(text) · 빈 글은 보내지 않는다', async () => {
            const w = await open({ hash: '#m=claude' }); await w.p.waitForSelector('#s-adm [data-decision=d1]');
            await w.p.locator('#s-adm [data-decision=d1] .clrow button').click(); await w.waitText('#cl-msg', /답을 적어 주세요/); assert.equal(w.net.cl.answers.length, 0);
            await w.p.locator('#s-adm button.clopt', { hasText: '그대로 두기' }).click(); await w.waitText('#cl-msg', /답했습니다\. 세션에 전달했습니다/);
            assert.deepEqual(w.net.cl.answers, [['d1', { choice: 1 }]]);
            await w.p.waitForSelector('#s-adm button.clopt.on'); assert.equal(await w.t('#s-adm button.clopt.on'), '✓ 그대로 두기'); assert.match(await w.t('#s-adm [data-decision=d1]'), /답함\(12-16 13:11\): 그대로 두기 — 세션이 처리하면 사라집니다/);
            await w.p.locator('#s-adm [data-decision=d1] input').fill('내일 다시'); await w.p.locator('#s-adm [data-decision=d1] .clrow button').click(); await w.waitText('#s-adm [data-decision=d1]', /답함\(12-16 13:11\): 내일 다시/);
            assert.deepEqual(w.net.cl.answers[1], ['d1', { text: '내일 다시' }]);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★대화방: 나(오른쪽) · 진행 줄 · 클로드 글은 마크다운으로(태그·스크립트는 글자로만) · 실패 말풍선 · 변경 제안 링크 · 그 방의 정하실 것 · [뒤로]는 클로드 작업', async () => {
            const w = await open({ hash: '#m=claude' }); await w.p.waitForSelector('#s-adm button.crow');
            await w.p.locator('#s-adm button.crow').first().click(); await w.p.waitForSelector('#s-adm .cb');
            assert.equal(await w.p.evaluate(() => location.hash), '#m=croom.r1'); assert.equal(await w.t('#title'), '어젯밤 브리핑 세션');
            assert.deepEqual(await w.p.locator('#s-adm .cb').evaluateAll((bs) => bs.map((b) => b.className)), ['cb me', 'cb you', 'cb you failed']);
            assert.match(await w.t('#s-adm .cday'), /^세션 시작 · 12:51$/);
            const md = w.p.locator('#s-adm .cb.you .md').first();
            assert.equal(await md.locator('.mdh').textContent(), '결과'); assert.equal(await md.locator('b').first().textContent(), '브리핑');
            assert.equal(await md.locator('script, img').count(), 0); assert.match(await md.innerText(), /<script>window.__x=1<\/script><img src=x/);
            assert.equal(await w.p.evaluate(() => [window.__x, window.__y].join()), ',');
            assert.equal(await md.locator('a').getAttribute('href'), 'https://github.com/x/y/pull/1');
            assert.equal(await w.p.locator('#s-adm .cb.you > a').first().getAttribute('href'), 'https://github.com/x/y/pull/9');
            assert.match(await w.t('#s-adm .cb.failed small'), /클로드 — 실패/);
            assert.equal(await w.p.locator('#s-adm [data-decision=d1]').count(), 1);
            await w.p.locator('#back').click(); await w.p.waitForFunction(() => location.hash === '#m=claude');
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★새 대화: [+ 새 대화] → 글을 적어 보내면 ask 에 방 번호 없이 한 번만 · 받은 방 번호(#m=croom.r3)로 옮겨 내 글이 보인다 · 「전달됨 — 시작 대기」 · 쓰던 글은 비운다', async () => {
            const w = await open({ hash: '#m=claude' }); await w.p.waitForSelector('#s-adm button.crow');
            await w.p.locator('#s-adm button', { hasText: '+ 새 대화' }).click(); await w.p.waitForSelector('#cl-text');
            assert.equal(await w.p.evaluate(() => location.hash), '#m=croom.new'); assert.equal(await w.p.locator('#cl-send').isDisabled(), true);
            w.net.cl.askDelay = 600; await w.p.locator('#cl-text').fill('오늘 특보 푸시 몇 대 나갔는지 봐 줘'); await w.p.locator('#cl-send').click();
            assert.equal(await w.t('#cl-send'), '보내는 중…'); assert.equal(await w.p.locator('#cl-send').isDisabled(), true);
            await w.p.waitForFunction(() => location.hash === '#m=croom.r3'); await w.p.waitForSelector('#s-adm .cb.me');
            assert.deepEqual(w.net.cl.asks, [{ text: '오늘 특보 푸시 몇 대 나갔는지 봐 줘' }]);
            assert.match(await w.t('#cl-msg'), /세션에 전달했습니다/); assert.match(await w.p.locator('#s-adm').innerText(), /전달됨 — 시작 대기/);
            assert.equal(await w.p.locator('#cl-text').inputValue(), ''); assert.equal(await w.p.evaluate(() => JSON.stringify(adm.cl.drafts)), '{}');
            await w.p.locator('#cl-text').fill('이어서'); await w.p.locator('#cl-send').click(); await w.p.waitForFunction(() => document.querySelectorAll('#s-adm .cb.me').length === 2);
            assert.deepEqual(w.net.cl.asks[1], { room: 'r3', text: '이어서' });
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★보내기가 거절(400)되면 「보내지 못했습니다」 · 답을 못 받으면 「나갔는지 모릅니다」 · 둘 다 쓰던 글은 남는다 · 새 대화에서 실패하면 방을 옮기지 않는다', async () => {
            const w = await open({ hash: '#m=croom.new' }); await w.p.waitForSelector('#cl-text'); w.net.cl.ask = 400;
            await w.p.locator('#cl-text').fill('안녕'); await w.p.locator('#cl-send').click(); await w.waitText('#cl-msg', /보내지 못했습니다 — 글이 비었습니다/);
            assert.equal(await w.p.locator('#cl-text').inputValue(), '안녕'); assert.equal(await w.p.evaluate(() => location.hash), '#m=croom.new');
            w.net.cl.ask = 'cut'; await w.p.locator('#cl-send').click(); await w.waitText('#cl-msg', /나갔는지 모릅니다/);
            assert.equal(await w.p.locator('#cl-text').inputValue(), '안녕'); assert.equal(await w.p.locator('#cl-send').isDisabled(), false);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★전달 안 된 글이 있고 세션이 쉬면 [다시 보내기](retry · 깨우지 못한 까닭을 사람 말로) · [보관] → close {closed:true} · 보관된 방은 [다시 열기]', async () => {
            const w = await open({ hash: '#m=croom.r2' }); await w.p.waitForSelector('#s-adm .cb.me');
            assert.match(await w.t('#s-adm .cb.me small'), /아직 세션이 가져가지 않음/);
            await w.p.locator('#s-adm button', { hasText: '다시 보내기' }).click(); await w.waitText('#cl-msg', /한 시간에 세션을 깨울 수 있는 횟수\(20번\)/);
            assert.deepEqual(w.net.cl.retries, ['r2']);
            await w.p.locator('#s-adm button', { hasText: '보관' }).click(); await w.waitText('#cl-msg', /대화를 보관했습니다/);
            assert.deepEqual(w.net.cl.closes, [{ closed: true }]); await w.p.waitForSelector('#s-adm button:has-text("다시 열기")');
            await w.p.locator('#s-adm button', { hasText: '다시 열기' }).click(); await w.waitText('#cl-msg', /대화를 다시 열었습니다/); assert.deepEqual(w.net.cl.closes[1], { closed: false });
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('예약 작업: 줄을 누르면 하는 일 · 실행 기록 · [답 보기]로 답 글(마크다운) · 다른 방은 건수(세지 못한 방은 「확인 못 함」) · 보고함', async () => {
            const w = await open({ hash: '#m=claude' }); await w.p.waitForSelector('#s-adm button.crow');
            await w.p.locator('#s-adm .seg button', { hasText: '예약 작업' }).click(); await w.p.waitForSelector('#s-adm button.cltask');
            assert.match(await w.t('#s-adm button.cltask'), /아침 브리핑 점검.*주기 매일 07:00.*켜짐/);
            await w.p.locator('#s-adm button.cltask').click(); await w.waitText('#s-adm .cltaskc', /아침 브리핑이 나갔는지 본다/);
            await w.p.locator('#s-adm button.clrun').click(); await w.p.waitForSelector('#s-adm .clrunbody .md .mdh'); assert.equal(await w.t('#s-adm .clrunbody .mdh'), '점검');
            assert.deepEqual(await w.p.locator('#s-adm button.clother').evaluateAll((bs) => bs.map((b) => b.innerText.replace(/\s+/g, ' ').trim())), ['자동반영 볼 일 1건', '조석 확인 못 함']);
            await w.p.locator('#s-adm .seg button', { hasText: '보고함' }).click(); await w.waitText('#s-adm', /아침 브리핑/);
            assert.equal(await w.p.locator('#s-adm a', { hasText: '변경 제안 보기' }).getAttribute('href'), 'https://github.com/x/y/pull/2');
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★클로드 상태를 못 받으면 「받지 못했습니다 · 세션이 멈춘 것이 아니라 못 본 것」 — 빈 목록처럼 보이지 않는다 · 받았던 뒤 실패면 맨 위 경고 + 마지막 것', async () => {
            const w = await open({ hash: '#manage' }); w.net.cl.state = 500; await w.p.evaluate(() => { location.hash = 'm=claude'; });
            await w.waitText('#s-adm', /클로드 상태를 받지 못했습니다/); assert.match(await w.p.locator('#s-adm').innerText(), /세션이 멈춘 것이 아니라 못 본 것입니다/);
            assert.doesNotMatch(await w.p.locator('#s-adm').innerText(), /아직 대화가 없습니다|답을 기다리는 것이 없습니다/);
            w.net.cl.state = 0; await w.p.evaluate(() => drawNative('claude')); await w.p.waitForSelector('#s-adm button.crow');
            w.net.cl.state = 500; await w.p.evaluate(() => drawNative('claude')); await w.waitText('#s-adm', /상태를 새로 받지 못했습니다/);
            assert.equal(await w.p.locator('#s-adm button.crow').count(), 2); await w.close();
        });
        await check('★세션이 도는 방은 5초마다 새로 받지만, 감시자 비밀번호 칸으로 바뀌면(본 화면이 숨음) 멈춘다 · 다른 화면으로 가도 멈춘다', async () => {
            const w = await open({ hash: '#manage' }); w.net.cl.rooms.r1.job = { status: 'working' }; await w.p.evaluate(() => { location.hash = 'm=croom.r1'; }); await w.p.waitForSelector('#s-adm .cb');
            const n0 = () => w.net.asked.filter((x) => x === 'GET /api/admin/claude-relay/rooms/r1').length;
            await w.p.waitForFunction(() => /작업 중/.test(document.getElementById('s-adm').innerText), null, { timeout: 9000 });
            const a = n0(); await w.p.waitForTimeout(5600); assert.ok(n0() > a, '5초 안에 다시 받았다');
            await w.p.evaluate(() => show(false)); const b = n0(); await w.p.waitForTimeout(6000); assert.equal(n0(), b);
            await w.p.evaluate(() => show(true)); await w.p.evaluate(() => { location.hash = 'manage'; }); const c = n0(); await w.p.waitForTimeout(6000); assert.equal(n0(), c);
            assert.deepEqual(w.errs, []); await w.close();
        });

        // ── 별도 검토(C안 3단계 ②)에서 나온 것 ──
        await check('★(검토 1) 보내는 중 목록에 갔다 같은 방으로 돌아와도: 다 되면 칸이 비고 [보내기]가 꺼진다 — 같은 글이 두 번 나가지 않는다', async () => {
            const w = await open({ hash: '#m=croom.r1' }); await w.p.waitForSelector('#s-adm .cb'); w.net.cl.askDelay = 1500;
            await w.p.locator('#cl-text').fill('브리핑 다시 돌려 줘'); await w.p.locator('#cl-send').click();
            await w.p.evaluate(() => { location.hash = 'm=claude'; }); await w.p.waitForSelector('#s-adm button.crow');
            await w.p.evaluate(() => { location.hash = 'm=croom.r1'; }); await w.p.waitForSelector('#cl-text'); assert.equal(await w.t('#cl-send'), '보내는 중…');
            await w.waitText('#cl-msg', /세션에 전달했습니다/); await w.p.waitForFunction(() => document.getElementById('cl-send') && document.getElementById('cl-send').textContent === '보내기');
            assert.equal(await w.p.locator('#cl-text').inputValue(), ''); assert.equal(await w.p.locator('#cl-send').isDisabled(), true); assert.equal(w.net.cl.asks.length, 1);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★(검토 2) 정하실 것에 답한 직후 다른 화면으로 가면 그 화면을 클로드 목록이 덮지 않는다', async () => {
            const w = await open({ hash: '#m=claude' }); await w.p.waitForSelector('#s-adm [data-decision=d1]'); w.net.cl.ansDelay = 1000;
            await w.p.locator('#s-adm button.clopt').first().click(); await w.p.evaluate(() => { location.hash = 'm=chat'; }); await w.p.waitForSelector('#s-adm button.crow[data-key], #s-adm .chips');
            await w.p.waitForTimeout(1500); assert.equal(await w.p.locator('#s-adm [data-decision]').count(), 0); assert.equal(await w.t('#title'), '문의');
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★(검토 3) 로그인이 풀려 로그인 칸이 뜨면 클로드 받기도 멈춘다 — 치던 비밀번호가 지워지지 않는다', async () => {
            const w = await open({ hash: '#manage' }); w.net.cl.rooms.r1.job = { status: 'working' }; await w.p.evaluate(() => { location.hash = 'm=croom.r1'; }); await w.p.waitForSelector('#s-adm .cb');
            await w.p.evaluate(() => localStorage.setItem('watchdog_admin_token', 'old')); await w.p.waitForSelector('#adm-pw', { timeout: 9000 });
            await w.p.locator('#adm-pw').fill('half-typed'); await w.p.waitForTimeout(6500); assert.equal(await w.p.locator('#adm-pw').inputValue(), 'half-typed');
            await w.close();
        });
        await check('★(검토 4) 예약 작업을 빨리 바꿔 펼쳐도 늦게 온 앞 작업 내용이 뒤 작업 칸에 그려지지 않는다', async () => {
            const w = await open({ hash: '#m=claude' }); await w.p.waitForSelector('#s-adm button.crow');
            w.net.cl.tasks.list.push({ id: 't2', name: '저녁 점검', enabled: false, schedule: '매일 19:00' }); w.net.cl.taskDelay = 1500;
            await w.p.evaluate(() => drawNative('claude')); await w.p.waitForFunction(() => adm.cl.v && adm.cl.v.tasks.list.length === 2);
            await w.p.locator('#s-adm .seg button', { hasText: '예약 작업' }).click(); await w.p.waitForSelector('#s-adm button.cltask >> nth=1');
            await w.p.locator('#s-adm button.cltask').first().click(); await w.p.locator('#s-adm button.cltask').nth(1).click();
            await w.waitText('#s-adm .cltaskc.on', /저녁 점검을 한다/); await w.p.waitForTimeout(2000);
            assert.doesNotMatch(await w.t('#s-adm .cltaskc.on'), /아침 브리핑이 나갔는지/);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★(검토 5·7) 지워진 방(404)은 「지워졌습니다」와 함께 클로드 작업 목록으로 · 새 대화로 바로 들어와도 「세션 연결 전」 경고 · 비밀 값을 적지 말라는 안내', async () => {
            const w = await open({ hash: '#m=croom.r9' }); await w.p.waitForFunction(() => location.hash === '#m=claude'); await w.waitText('#cl-msg', /그 대화방은 지워졌습니다/);
            await w.close();
            const v = await open({ hash: '#manage' }); v.net.cl.conn.via = null; await v.p.evaluate(() => { location.hash = 'm=croom.new'; });
            await v.waitText('#s-adm', /세션 연결 전입니다/); assert.match(await v.p.locator('#s-adm').innerText(), /비밀번호나 열쇠 같은 비밀 값은 여기에 적지 마세요/);
            assert.deepEqual(v.errs, []); await v.close();
        });

        // ───────── 통보문 확인(C안 3단계 ③) ─────────
        const BI = '#m=bitem.' + encodeURIComponent(BK1);
        await check('관리 탭 「처리할 것 · 통보문 확인」은 앱 화면(#m=bulletin) — 결정 대기(알림 못 보냄 · 쉬운 까닭) · 결정함([되돌리기]는 한 번 묻는다) · 접힌 나머지 · 특보 기준은 관리자 센터로', async () => {
            const w = await open({ hash: '#manage' }); await w.p.waitForSelector('#m-todo a.mbtn');
            const a = w.p.locator('#m-todo a.mbtn', { hasText: '통보문 확인' }); assert.equal(await a.getAttribute('href'), '#m=bulletin');
            await a.click(); await w.p.waitForSelector('#s-adm .blcard'); assert.equal(await w.t('#title'), '통보문 확인'); assert.equal(await w.p.locator('#frame').isHidden(), true);
            const txt = await w.p.locator('#s-adm').innerText();
            assert.match(txt, /결정 대기\s*1건/); assert.match(txt, /결정함\s*1건/); assert.match(txt, /관리자 알림 2번 못 보냄 — 다시 보내는 중/); assert.match(txt, /넘어온 까닭: 바뀐 해제 시각이 시각 꼴이 아니거나/); assert.doesNotMatch(txt, /시간_후/);
            assert.match(await w.t('#s-adm details.blfold summary'), /지나감 · 이미 반영됨 · 반영 안 함 · 참고 1건/);
            await w.p.locator('#s-adm button', { hasText: '되돌리기' }).click(); await w.p.waitForSelector('#ask:not([hidden])'); assert.match(await w.t('#ak-boxes'), /해제 · 서해남부앞바다 · 지금/);
            await w.p.locator('#ak-no').click(); assert.equal(w.net.bl.undos.length, 0);
            await w.p.locator('#s-adm button', { hasText: '되돌리기' }).click(); await w.p.locator('#ak-go').click(); await w.waitText('#bl-note', /되돌렸습니다 — 1분 안에/);
            assert.deepEqual(w.net.bl.undos, [{ id: 'dabc' }]);
            await w.p.locator('#s-adm button', { hasText: '특보 기준(MMIS · 통보문)' }).click(); await w.p.waitForFunction(() => location.hash.startsWith('#frame=alert.bulletin-watch'));
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★건 화면: 견주기(다름) · 근거 문장 · 원문(태그는 글자로) · 처음 체크는 추천 구역만(딸린 구역은 안 눌림) · [반영]은 미리보기 전엔 꺼짐 · [뒤로]는 목록', async () => {
            const w = await open({ hash: '#m=bulletin' }); await w.p.waitForSelector('#s-adm .blcard');
            await w.p.locator('#s-adm button.blopen').first().click(); await w.p.waitForSelector('#bl-form .blstep');
            assert.equal(await w.p.evaluate(() => location.hash), '#m=bitem.' + encodeURIComponent(BK1)); assert.equal(await w.t('#title'), '대전청 제11-6호');
            assert.match(await w.t('#s-adm .blcmp'), /✖ 다릅니다/); assert.match(await w.t('#s-adm .blcmp'), /견주지 않음/);
            assert.equal(await w.p.locator('#s-adm .blsec b').count(), 0); assert.match(await w.p.locator('#s-adm .blsec').first().textContent(), /<b>태그<\/b>/);
            assert.deepEqual(await w.p.locator('#s-adm button.blzone').evaluateAll((bs) => bs.map((b) => [b.dataset.unit, b.getAttribute('aria-pressed')])), [['서해중부앞바다', 'true'], ['서해중부앞바다중부연안', 'false']]);
            assert.equal(await w.p.locator('#bl-preview').isDisabled(), true); assert.equal(await w.p.locator('#bl-apply').isDisabled(), true);
            await w.p.locator('#back').click(); await w.p.waitForFunction(() => location.hash === '#m=bulletin');
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★결정: 조치 · 통보문 일시(글자) → [미리보기](구역 변화 · 나갈 알림 · 안내) → [반영]은 한 번 묻고, 미리보기 본문 그대로 + 서명(sig)으로 한 번만 → 「저장했습니다」', async () => {
            const w = await open({ hash: BI }); await w.p.waitForSelector('#bl-form .blstep');
            await w.p.locator('#s-adm button.blopt[data-act="해제예고"]').click(); await w.p.locator('#s-adm button.blopt', { hasText: '8일 새벽(03시~06시)' }).click();
            await w.p.locator('#bl-preview').click(); await w.p.waitForSelector('#bl-pv .pvnote');
            assert.deepEqual(w.net.bl.previews, [{ key: BK1, units: ['서해중부앞바다'], action: '해제예고', timeText: '8일 새벽(03시~06시)' }]);
            assert.match(await w.t('#bl-pv'), /해제 예정 7일 밤.*해제 예정 8일 새벽/s); assert.match(await w.t('#bl-pv .pvnote'), /\[풍랑주의보\] 해제 예고 변경/); assert.match(await w.t('#bl-pv'), /MMIS 기준이라/);
            assert.equal(await w.p.locator('#bl-apply').isDisabled(), false);
            await w.p.locator('#bl-apply').click(); await w.p.waitForSelector('#ask:not([hidden])'); assert.match(await w.t('#ak-boxes'), /해제 예정 시각 바꾸기 · 서해중부앞바다 · 8일 새벽/); assert.match(await w.t('#ak-boxes'), /나갈 알림 1개/);
            await w.p.locator('#ak-no').click(); assert.equal(w.net.bl.applies.length, 0); assert.equal(await w.p.locator('#bl-apply').isDisabled(), false);
            await w.p.locator('#bl-apply').click(); await w.p.locator('#ak-go').click(); await w.waitText('#bl-form', /저장했습니다 — 1분 안에 앱 화면과 알림에 반영됩니다/);
            assert.deepEqual(w.net.bl.applies, [{ key: BK1, units: ['서해중부앞바다'], action: '해제예고', timeText: '8일 새벽(03시~06시)', sig: 'sig1' }]);
            await w.p.locator('#bl-foot button', { hasText: '목록으로' }).click(); await w.p.waitForFunction(() => location.hash === '#m=bulletin'); await w.waitText('#bl-note', /반영했습니다/);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★미리보기 뒤에 해역 · 조치 · 일시를 바꾸면 [반영]이 꺼진다(글자를 치는 동안에도) · 큰 해역을 누르면 딸린 구역도 함께 · 직접 고르기 날짜 + 시간대는 band 로', async () => {
            const w = await open({ hash: BI }); await w.p.waitForSelector('#bl-form .blstep');
            await w.p.locator('#s-adm button.blopt[data-act="해제예고"]').click(); await w.p.locator('#s-adm button.blopt', { hasText: '8일 06시' }).click(); await w.p.locator('#bl-preview').click(); await w.p.waitForSelector('#bl-pv .pvnote');
            assert.equal(w.net.bl.previews[0].timeMs, Date.parse('2026-12-18T06:00:00+09:00'));
            await w.p.locator('#s-adm button.blopt', { hasText: '직접 고르기' }).click(); assert.equal(await w.p.locator('#bl-apply').isDisabled(), true);
            await w.p.locator('#s-adm .blcustom input[type=datetime-local]').fill('2026-12-18T09:30'); await w.p.locator('#bl-preview').click(); await w.p.waitForSelector('#bl-pv .pvnote');
            assert.equal(w.net.bl.previews[1].timeMs, Date.parse('2026-12-18T09:30:00+09:00'));
            await w.p.locator('#s-adm .seg button', { hasText: '날짜 + 시간대' }).click(); assert.equal(await w.p.locator('#bl-apply').isDisabled(), true);
            await w.p.locator('#s-adm .blcustom input[type=date]').fill('2026-12-18'); await w.p.locator('#s-adm .blbands button[data-band="밤(21시~24시)"]').click();
            await w.p.locator('#s-adm button.blzone[data-unit="서해중부앞바다"]').click(); assert.equal(await w.p.locator('#bl-preview').isDisabled(), true);   // 해역을 다 풀면 조치가 비워진다
            await w.p.locator('#s-adm button.blzone[data-unit="서해중부앞바다"]').click();
            assert.deepEqual(await w.p.locator('#s-adm button.blzone').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-pressed'))), ['true', 'true']);
            await w.p.locator('#s-adm button.blopt[data-act="해제예고"]').click(); await w.p.locator('#s-adm button.blopt', { hasText: '직접 고르기' }).click();
            await w.p.locator('#s-adm .seg button', { hasText: '날짜 + 시간대' }).click(); await w.p.locator('#s-adm .blcustom input[type=date]').fill('2026-12-18'); await w.p.locator('#s-adm .blbands button[data-band="밤(21시~24시)"]').click();
            const n0 = w.net.bl.previews.length; await w.p.locator('#bl-preview').click(); await w.p.waitForSelector('#bl-pv .pvnote'); assert.equal(w.net.bl.previews.length, n0 + 1);
            const last = w.net.bl.previews[w.net.bl.previews.length - 1];
            assert.deepEqual(last, { key: BK1, units: ['서해중부앞바다', '서해중부앞바다중부연안'], action: '해제예고', band: { date: '2026-12-18', name: '밤(21시~24시)' } });
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★반영 실패: 「미리보기 뒤 상태가 바뀜」이면 미리보기를 다시 받아 보인다 · 서버 거절은 「반영하지 못했습니다」 · 답을 못 받으면 「반영됐는지 모릅니다 — 결정함 먼저 확인」 + [반영] 꺼짐 · 걸리는 곳이 없으면 [반영] 꺼짐', async () => {
            const w = await open({ hash: BI }); await w.p.waitForSelector('#bl-form .blstep');
            const prep = async () => { await w.p.locator('#s-adm button.blopt[data-act="해제"]').click(); await w.p.locator('#bl-preview').click(); await w.p.waitForFunction(() => !document.getElementById('bl-apply').disabled); };
            w.net.bl.ap = 'changed'; await prep(); await w.p.locator('#bl-apply').click(); await w.p.locator('#ak-go').click();
            await w.waitText('#bl-pv', /미리보기 뒤에 상태가 바뀌어 다시 보여 드립니다/); assert.equal(w.net.bl.previews.length, 2); assert.equal(w.net.bl.applies[0].sig, 'sig1');
            await w.p.locator('#bl-apply').click(); await w.p.locator('#ak-go').click(); await w.waitText('#bl-form', /저장했습니다/); assert.equal(w.net.bl.applies[1].sig, 'sig2');
            await w.close();
            const v = await open({ hash: BI }); await v.p.waitForSelector('#bl-form .blstep');
            v.net.bl.ap = 'refuse'; await v.p.locator('#s-adm button.blopt[data-act="해제"]').click(); await v.p.locator('#bl-preview').click(); await v.p.waitForFunction(() => !document.getElementById('bl-apply').disabled);
            await v.p.locator('#bl-apply').click(); await v.p.locator('#ak-go').click(); await v.waitText('#bl-pv', /반영하지 못했습니다\(고른 해역 어디에도 걸리지 않습니다\.\)/);
            v.net.bl.ap = 'cut'; await v.p.locator('#bl-preview').click(); await v.p.waitForFunction(() => !document.getElementById('bl-apply').disabled);
            await v.p.locator('#bl-apply').click(); await v.p.locator('#ak-go').click(); await v.waitText('#bl-pv', /반영됐는지 모릅니다/);
            assert.match(await v.t('#bl-pv'), /결정함」에 이 건이 있는지 먼저 확인/); assert.equal(await v.p.locator('#bl-apply').isDisabled(), true);
            v.net.bl.pv = 'none'; await v.p.locator('#bl-preview').click(); await v.waitText('#bl-pv', /걸리지 않음/); assert.equal(await v.p.locator('#bl-apply').isDisabled(), true);
            v.net.bl.pv = 'refuse'; await v.p.locator('#bl-preview').click(); await v.waitText('#bl-pv', /미리보기를 만들지 못했습니다\(일시가 이미 지났거나/);
            assert.deepEqual(v.errs, []); await v.close();
        });
        await check('★[반영]을 빨리 두 번 눌러도 한 번만 · 보내는 중 다른 화면으로 가도 끌고 오지 않는다 · [조치 필요 없음]은 한 번 묻고 내린 뒤 목록으로', async () => {
            const w = await open({ hash: BI }); await w.p.waitForSelector('#bl-form .blstep'); w.net.bl.apDelay = 1200;
            await w.p.locator('#s-adm button.blopt[data-act="해제"]').click(); await w.p.locator('#bl-preview').click(); await w.p.waitForFunction(() => !document.getElementById('bl-apply').disabled);
            await w.p.locator('#bl-apply').click(); await w.p.locator('#ak-go').click(); await w.p.locator('#bl-apply').click({ force: true }).catch(() => {});
            assert.equal(await w.t('#bl-apply'), '반영하는 중…');
            await w.p.evaluate(() => { location.hash = 'm=bulletin'; }); await w.p.waitForSelector('#s-adm .blcard'); await w.p.waitForTimeout(1500);
            assert.equal(w.net.bl.applies.length, 1); assert.equal(await w.p.evaluate(() => location.hash), '#m=bulletin'); await w.close();
            const v = await open({ hash: BI }); await v.p.waitForSelector('#bl-form .blstep');
            await v.p.locator('#bl-dismiss').click(); await v.p.waitForSelector('#ask:not([hidden])'); await v.p.locator('#ak-no').click(); assert.equal(v.net.bl.dismisses.length, 0);
            await v.p.locator('#bl-dismiss').click(); await v.p.locator('#ak-go').click(); await v.p.waitForFunction(() => location.hash === '#m=bulletin');
            assert.deepEqual(v.net.bl.dismisses, [{ key: BK1 }]); await v.waitText('#bl-note', /목록에서 내렸습니다/);
            assert.deepEqual(v.errs, []); await v.close();
        });
        await check('앱이 이미 통보문대로(same)면 [조치 필요 없음]이 초록으로 맨 위 · 목록을 못 받으면 「확인할 것이 없다는 뜻이 아닙니다」 · 없는 건은 「이 건을 받지 못했습니다」 · 이상한 건 열쇠는 관리 탭', async () => {
            const w = await open({ hash: '#manage' }); w.net.bl.detail.compare.verdict = 'same'; await w.p.evaluate((h) => { location.hash = h.slice(1); }, BI); await w.p.waitForSelector('#bl-foot button');
            assert.equal(await w.p.locator('#bl-foot > button').first().getAttribute('id'), 'bl-dismiss'); assert.match(await w.p.locator('#bl-dismiss').getAttribute('class'), /blsame/);
            assert.match(await w.t('#s-adm .blcmp'), /✔ 같습니다/);
            w.net.bl.list = 500; await w.p.evaluate(() => { adm.bl.list = null; location.hash = 'm=bulletin'; }); await w.waitText('#s-adm', /통보문 확인 목록을 받지 못했습니다/);
            assert.match(await w.p.locator('#s-adm').innerText(), /확인할 것이 없다는 뜻이 아닙니다/); assert.doesNotMatch(await w.p.locator('#s-adm').innerText(), /결정을 기다리는 건이 없습니다/);
            await w.p.evaluate(() => { location.hash = 'm=bitem.' + encodeURIComponent('KTKO9:zz'); }); await w.waitText('#s-adm', /이 건을 받지 못했습니다/); assert.match(await w.p.locator('#s-adm').innerText(), /그 건을 찾을 수 없습니다/);
            await w.p.evaluate(() => { location.hash = 'm=bitem.%ZZ'; }); await w.p.waitForFunction(() => !document.getElementById('s-manage').hidden);
            assert.deepEqual(w.errs, []); await w.close();
        });

        // ── 별도 검토(C안 3단계 ③)에서 나온 것 ──
        await check('★(검토 1) 미리보기를 기다리는 동안 해역 · 조치 · 일시 칸은 잠긴다 · 그래도 고른 것이 바뀌면 늦게 온 미리보기는 버리고 [반영]은 꺼진 채', async () => {
            const w = await open({ hash: BI }); await w.p.waitForSelector('#bl-form .blstep'); w.net.bl.pvDelay = 1200;
            await w.p.locator('#s-adm button.blopt[data-act="해제"]').click(); await w.p.locator('#bl-preview').click();
            assert.equal(await w.p.locator('#s-adm button.blzone[data-unit="서해중부앞바다중부연안"]').isDisabled(), true); assert.equal(await w.p.locator('#s-adm button.blopt[data-act="해제예고"]').isDisabled(), true);
            await w.p.evaluate(() => { adm.bl.sel++; });   // 잠금을 넘어 고른 것이 바뀐 경우(예: 다른 길)
            await w.waitText('#bl-pv', /고른 것이 바뀌어 그 미리보기는 버렸습니다/); assert.equal(await w.p.locator('#bl-apply').isDisabled(), true);
            assert.equal(await w.p.locator('#s-adm button.blzone[data-unit="서해중부앞바다중부연안"]').isDisabled(), false);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★(검토 2) [반영]을 누르고 목록으로 갔다가 같은 건으로 돌아와도: 「반영하는 중…」 뒤 결과(모름)가 그 화면과 목록 위에 남는다', async () => {
            const w = await open({ hash: BI }); await w.p.waitForSelector('#bl-form .blstep'); w.net.bl.apDelay = 1500; w.net.bl.ap = 'cut';
            await w.p.locator('#s-adm button.blopt[data-act="해제"]').click(); await w.p.locator('#bl-preview').click(); await w.p.waitForFunction(() => !document.getElementById('bl-apply').disabled);
            await w.p.locator('#bl-apply').click(); await w.p.locator('#ak-go').click();
            await w.p.evaluate(() => { location.hash = 'm=bulletin'; }); await w.p.waitForSelector('#s-adm .blcard');
            await w.p.evaluate((h) => { location.hash = h.slice(1); }, BI); await w.p.waitForSelector('#bl-form .blstep');
            await w.waitText('#bl-pv', /반영됐는지 모릅니다/); assert.equal(await w.t('#bl-apply'), '반영'); assert.equal(await w.p.locator('#bl-preview').isDisabled(), false);
            await w.p.evaluate(() => { location.hash = 'm=bulletin'; }); await w.waitText('#bl-note', /대전청 제11-6호 — 반영됐는지 모릅니다/);
            assert.equal(w.net.bl.applies.length, 1); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★(검토 3·4) 고른 통보문 일시는 값으로 기억 — 돌아왔을 때 목록 순서가 바뀌어도 같은 일시 · 없어졌으면 비운다 · 목록 답이 이상한 꼴이면 「받지 못했습니다」', async () => {
            const w = await open({ hash: BI }); await w.p.waitForSelector('#bl-form .blstep');
            await w.p.locator('#s-adm button.blopt[data-act="해제예고"]').click(); await w.p.locator('#s-adm button.blopt', { hasText: '8일 06시' }).click();
            w.net.bl.detail.times = [{ text: '9일 밤(21시~24시)', from: '내용', ms: null }, w.net.bl.detail.times[1]];
            await w.p.evaluate(() => { location.hash = 'm=bulletin'; }); await w.p.waitForSelector('#s-adm .blcard'); await w.p.evaluate((h) => { location.hash = h.slice(1); }, BI); await w.p.waitForSelector('#bl-form .blstep');
            await w.p.waitForFunction(() => adm.bl.d && adm.bl.d.times[0].text === '9일 밤(21시~24시)'); await w.p.waitForTimeout(200);
            assert.match(await w.t('#s-adm button.blopt.on >> nth=1'), /✓ 8일 06시/);
            w.net.bl.detail.times = [{ text: '9일 밤(21시~24시)', from: '내용', ms: null }];
            await w.p.evaluate(() => { location.hash = 'm=bulletin'; }); await w.p.waitForSelector('#s-adm .blcard'); await w.p.evaluate((h) => { location.hash = h.slice(1); }, BI);
            await w.p.waitForFunction(() => adm.bl.d && adm.bl.d.times.length === 1); await w.p.waitForTimeout(200);
            assert.equal(await w.p.evaluate(() => [adm.bl.s.mode, adm.bl.s.pick]).then(JSON.stringify), '["",null]');
            w.net.bl.list = 'html'; await w.p.evaluate(() => { adm.bl.list = null; location.hash = 'm=bulletin'; }); await w.waitText('#s-adm', /통보문 확인 목록을 받지 못했습니다/);
            assert.deepEqual(w.errs, []); await w.close();
        });

        // ── 수집 오류(C안 3단계 ④ — manage_errors.js) ──
        await check('관리 탭 「수집 오류」는 앱 화면(#m=errors) — 칸마다 건수 · AI 키(정상 · 쉬는 중) · 검토 필요 목록(까닭 전체) · [뒤로]는 관리 탭', async () => {
            const w = await open({ hash: '#manage' }); await w.p.waitForSelector('#m-links a.mbtn');
            await w.p.locator('#m-links a.mbtn', { hasText: '수집 오류' }).click(); await w.p.waitForFunction(() => location.hash === '#m=errors' && !document.getElementById('s-adm').hidden);
            assert.equal(await w.t('#title'), '수집 오류'); assert.equal(await w.p.locator('#frame').isHidden(), true);
            await w.p.waitForSelector('#s-adm .ercard');
            assert.deepEqual(await w.p.locator('#s-adm .chips button').allTextContents(), ['검토 필요 2', '재시도 중 1', '수집 실패 1', 'dmdw 오류 1']);
            assert.deepEqual(await w.p.locator('#s-adm .ergem .pill').allTextContents(), ['기본 · 정상', '보조 · 쉬는 중 8분 남음']);
            const txt = await w.p.locator('#s-adm').innerText();
            assert.match(txt, /서해중부 풍랑 통보 제3호/); assert.match(txt, /참고사항 해상키워드: 풍랑, 너울/); assert.match(txt, /13:40 감지 · KTKO201:20261216/); assert.doesNotMatch(txt, /확인한 것/);
            assert.doesNotMatch(txt, /모든 칸 0건/);
            await w.p.locator('#back').click(); await w.p.waitForFunction(() => location.hash === '#manage');
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★검토 필요 [확인]은 그 건만(열쇠 그대로) · [전체 확인]은 한 번 묻는다(취소하면 안 보냄) · 끝나면 결과 줄과 새 목록', async () => {
            const w = await open({ hash: '#m=errors' }); await w.p.waitForSelector('#s-adm .ercard');
            await w.p.locator('#s-adm .ercard', { hasText: '남해 통보 제7호' }).locator('button', { hasText: '확인' }).click();
            await w.waitText('#s-adm .clmsg', /확인했습니다 — 남해 통보 제7호/); await w.waitText('#s-adm .chips', /검토 필요 1/);
            assert.deepEqual(w.net.er.calls, ['POST /api/admin/review-needed/acknowledge {"reportId":"KTKO202:20261216"}']);
            await w.p.locator('#s-adm button', { hasText: '전체 확인' }).click(); await w.p.waitForSelector('#ask:not([hidden])');
            assert.match(await w.t('#ak-title'), /검토 필요 1건을 모두 확인할까요/); await w.p.locator('#ak-no').click(); assert.equal(w.net.er.calls.length, 1);
            await w.p.locator('#s-adm button', { hasText: '전체 확인' }).click(); await w.p.locator('#ak-go').click();
            await w.waitText('#s-adm .clmsg', /모두 확인했습니다/); await w.waitText('#s-adm .chips', /검토 필요 0/);
            assert.equal(w.net.er.calls[1], 'POST /api/admin/review-needed/acknowledge-all {}'); assert.match(await w.p.locator('#s-adm').innerText(), /검토할 통보문이 없습니다/);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★재시도 중: [원문 보기](열쇠를 싸서) · 접기 · [대기열에서 빼기]는 한 번 묻고 DELETE · 사유 · 지난 시간 · 다시 해 본 수', async () => {
            const w = await open({ hash: '#m=errors' }); await w.p.waitForSelector('#s-adm .ercard');
            await w.p.locator('#s-adm .chips button', { hasText: '재시도 중' }).click();
            const txt = await w.p.locator('#s-adm').innerText(); assert.match(txt, /AI 사용 한도 초과/); assert.match(txt, /11:26 처음 봄 · 1시간 35분 지남 · 다시 해 본 4번/);
            await w.p.locator('#s-adm button', { hasText: '원문 보기' }).click(); await w.waitText('#s-adm pre.erraw', /동해중부앞바다 풍랑주의보/);
            assert.deepEqual(w.net.er.calls, ['RAW ' + PK1]); assert.ok(w.net.asked.includes('GET /api/admin/pending-retries/KTKO301%3A20261216/raw'));
            await w.p.locator('#s-adm button', { hasText: '원문 접기' }).click(); assert.equal(await w.p.locator('#s-adm pre.erraw').count(), 0);
            await w.p.locator('#s-adm button', { hasText: '원문 보기' }).click(); assert.equal(w.net.er.calls.length, 1);   // 받은 원문은 다시 받지 않는다
            await w.p.locator('#s-adm button', { hasText: '대기열에서 빼기' }).click(); await w.p.waitForSelector('#ask:not([hidden])');
            assert.match(await w.p.locator('#ask').innerText(), /다시 자동으로 읽지 않습니다/); await w.p.locator('#ak-go').click();
            await w.waitText('#s-adm .clmsg', /대기열에서 뺐습니다 — 동해 통보 제2호/); await w.waitText('#s-adm .chips', /재시도 중 0/);
            assert.ok(w.net.asked.includes('DELETE /api/admin/pending-retries/KTKO301%3A20261216'));
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★수집 실패: 한 건씩 지우는 단추는 없다 · [기록 모두 지우기]는 한 번 묻고 DELETE /api/admin/collect-failures', async () => {
            const w = await open({ hash: '#m=errors' }); await w.p.waitForSelector('#s-adm .ercard');
            await w.p.locator('#s-adm .chips button', { hasText: '수집 실패' }).click(); await w.waitText('#s-adm', /제주 통보 제5호/);
            const card = w.p.locator('#s-adm .ercard', { hasText: '제주 통보 제5호' }); assert.equal(await card.locator('button').count(), 0);
            assert.match(await card.innerText(), /AI 응답 없음/); assert.match(await card.innerText(), /12:55 · 5번 해 봄/);
            await w.p.locator('#s-adm button', { hasText: '기록 모두 지우기' }).click(); await w.p.waitForSelector('#ask:not([hidden])'); await w.p.locator('#ak-no').click(); assert.deepEqual(w.net.er.calls, []);
            await w.p.locator('#s-adm button', { hasText: '기록 모두 지우기' }).click(); await w.p.locator('#ak-go').click();
            await w.waitText('#s-adm .clmsg', /수집 실패 기록을 모두 지웠습니다/); assert.deepEqual(w.net.er.calls, ['DELETE /api/admin/collect-failures']);
            await w.waitText('#s-adm .chips', /수집 실패 0/); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('dmdw: 확인 안 한 것만 [확인] · 저절로 확인된 것은 흐리게 · [지우기] · [모두 지우기]는 한 번 묻는다', async () => {
            const w = await open({ hash: '#m=errors' }); await w.p.waitForSelector('#s-adm .ercard');
            await w.p.locator('#s-adm .chips button', { hasText: 'dmdw' }).click(); await w.waitText('#s-adm', /방재기상플랫폼 다시 됨/);
            const done = w.p.locator('#s-adm .ercard', { hasText: '다시 됨' }); assert.match(await done.getAttribute('class'), /dim/); assert.match(await done.innerText(), /다시 되어 저절로 확인됨/);
            assert.deepEqual(await done.locator('button').allTextContents(), ['지우기']);
            await w.p.locator('#s-adm .ercard', { hasText: '로그인 실패' }).locator('button', { hasText: '확인' }).click(); await w.waitText('#s-adm .clmsg', /확인했습니다/);
            assert.deepEqual(w.net.er.calls, ['POST /api/admin/dmdw-errors/dm1/acknowledge {}']); await w.waitText('#s-adm .chips', /dmdw 오류 0/);
            await w.p.locator('#s-adm .ercard', { hasText: '다시 됨' }).locator('button', { hasText: '지우기' }).click(); await w.p.locator('#ak-go').click();
            await w.waitText('#s-adm .clmsg', /지웠습니다/); assert.equal(w.net.er.calls[1], 'DELETE /api/admin/dmdw-errors/dm2');
            await w.p.locator('#s-adm button', { hasText: '모두 지우기' }).click(); await w.p.locator('#ak-go').click();
            await w.waitText('#s-adm .clmsg', /dmdw 기록을 모두 지웠습니다/); assert.equal(w.net.er.calls[2], 'DELETE /api/admin/dmdw-errors');
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★0 과 「받지 못함」: 한 칸을 못 받으면 그 칸만 「?」와 「없다는 뜻이 아닙니다」 · 다른 칸은 그대로 · 이상한 꼴의 답도 못 받음 · 다 비면 「모든 칸 0건」', async () => {
            const w = await open({ hash: '#manage' }); w.net.er.down = { fail: 500, retry: 'html', gem: 500 };
            await w.p.evaluate(() => { location.hash = 'm=errors'; }); await w.p.waitForSelector('#s-adm .ercard');
            assert.deepEqual(await w.p.locator('#s-adm .chips button').allTextContents(), ['검토 필요 2', '재시도 중 ?', '수집 실패 ?', 'dmdw 오류 1']);
            assert.match(await w.p.locator('#s-adm .ergem').innerText(), /AI 키 상태를 받지 못했습니다/);
            await w.p.locator('#s-adm .chips button', { hasText: '수집 실패' }).click();
            const txt = await w.p.locator('#s-adm').innerText(); assert.match(txt, /수집 실패 목록을 받지 못했습니다/); assert.match(txt, /fail 조회 오류/); assert.match(txt, /없다는 뜻이 아닙니다/); assert.doesNotMatch(txt, /수집 실패 기록이 없습니다/);
            await w.p.locator('#s-adm .chips button', { hasText: '재시도 중' }).click(); assert.match(await w.p.locator('#s-adm').innerText(), /서버가 목록이 아닌 답을 보냈습니다/);
            // 받았던 칸을 새로 못 받으면 전에 받은 것을 「그 전에 받은 것」이라고 보인다
            w.net.er.down = { review: 500 }; await w.p.locator('#s-adm button', { hasText: '새로 고침' }).click(); await w.waitText('#s-adm .chips', /검토 필요 \?/);
            await w.p.locator('#s-adm .chips button', { hasText: '검토 필요' }).click(); assert.match(await w.p.locator('#s-adm').innerText(), /새로 받지 못했습니다\(review 조회 오류\) — 아래는 그 전에 받은 것입니다/);
            await w.close();
            const z = await open({ hash: '#manage' }); Object.assign(z.net.er, { review: [], retry: {}, fail: [], dmdw: [] });
            await z.p.evaluate(() => { location.hash = 'm=errors'; }); await z.waitText('#s-adm', /모든 칸 0건/);
            assert.deepEqual(await z.p.locator('#s-adm .chips button').allTextContents(), ['검토 필요 0', '재시도 중 0', '수집 실패 0', 'dmdw 오류 0']);
            assert.deepEqual(z.errs, []); await z.close();
        });
        await check('★처리 결과: 서버 오류는 「처리되지 않았습니다」 · 200 + success:false 도 「처리되지 않았습니다」 · 답을 못 받으면 「처리됐는지 모릅니다」 · 보내는 동안 단추가 잠겨 두 번 눌러도 한 번', async () => {
            const w = await open({ hash: '#m=errors' }); await w.p.waitForSelector('#s-adm .ercard');
            const ack = () => w.p.locator('#s-adm .ercard', { hasText: '남해 통보 제7호' }).locator('button', { hasText: '확인' });
            w.net.er.act = 500; await ack().click(); await w.waitText('#s-adm .clmsg', /처리되지 않았습니다 — 서버 오류/);
            w.net.er.act = 'nope'; await ack().click(); await w.waitText('#s-adm .clmsg', /처리되지 않았습니다 — 검토 필요 항목 없음/);
            w.net.er.act = 'cut'; await ack().click(); await w.waitText('#s-adm .clmsg', /처리됐는지 모릅니다/);
            w.net.er.act = 'ok'; w.net.er.actDelay = 1000; const n0 = w.net.er.calls.length;
            await ack().click(); await w.waitText('#s-adm .clmsg', /보내는 중/);
            assert.equal(await ack().isDisabled(), true); assert.equal(await w.p.locator('#s-adm button', { hasText: '전체 확인' }).isDisabled(), true);
            await ack().click({ force: true }).catch(() => {}); await w.waitText('#s-adm .clmsg', /확인했습니다/);
            assert.equal(w.net.er.calls.length, n0 + 1); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('관리자 열쇠가 풀리면(401) 로그인 칸 — 로그인하면 수집 오류 화면이 다시 그려진다', async () => {
            const w = await open({ hash: '#m=errors', token: false }); await w.p.waitForSelector('#adm-pw');
            await w.p.locator('#adm-pw').fill(ADMIN_PW); await w.p.locator('#s-adm button.main').click(); await w.p.waitForSelector('#s-adm .ercard');
            assert.equal(await w.t('#title'), '수집 오류'); assert.deepEqual(w.errs, []); await w.close();
        });

        // ── 별도 검토(C안 3단계 ④)에서 나온 것 ──
        await check('★(검토 3) 처리 전에 출발한 늦은 받기가 처리 뒤 새 목록을 덮지 않는다 — 확인한 건이 다시 나타나지 않는다', async () => {
            const w = await open({ hash: '#m=errors' }); await w.p.waitForSelector('#s-adm .ercard');
            w.net.er.listDelay = 2000; await w.p.locator('#s-adm button', { hasText: '새로 고침' }).click(); await w.p.waitForTimeout(150);
            await w.p.locator('#s-adm .ercard', { hasText: '남해 통보 제7호' }).locator('button', { hasText: '확인' }).click(); await w.waitText('#s-adm .chips', /검토 필요 1/);
            await w.p.waitForTimeout(2600); assert.match(await w.t('#s-adm .chips'), /검토 필요 1/); assert.equal(await w.p.locator('#s-adm .ercard', { hasText: '남해 통보 제7호' }).count(), 0);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★(검토 4) [모두 …]는 먼저 새로 받아 지금 건수로 묻는다 · 그 칸을 새로 받지 못한 상태면 [모두 …] 단추가 없다', async () => {
            const w = await open({ hash: '#m=errors' }); await w.p.waitForSelector('#s-adm .ercard');
            w.net.er.review.push({ reportId: 'KTKO203:20261216', title: '새로 생긴 통보', referenceText: 'x', detectedAt: '2026-12-16T04:50:00.000Z', acknowledged: false });
            await w.p.locator('#s-adm button', { hasText: '전체 확인' }).click(); await w.p.waitForSelector('#ask:not([hidden])');
            assert.match(await w.t('#ak-title'), /검토 필요 3건을 모두 확인할까요/); assert.match(await w.p.locator('#ask').innerText(), /묻는 사이 새로 생긴 건도/); await w.p.locator('#ak-no').click();
            w.net.er.down = { review: 500 }; await w.p.locator('#s-adm button', { hasText: '새로 고침' }).click(); await w.waitText('#s-adm .chips', /검토 필요 \?/);
            assert.equal(await w.p.locator('#s-adm button', { hasText: '전체 확인' }).count(), 0);
            assert.deepEqual(w.net.er.calls, []); assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★(검토 1·5) 처리 · 원문 중에 로그인이 풀리면: 다시 들어간 뒤 「로그인이 풀려 처리되지 않았습니다」 · 원문은 「받는 중」에 멈추지 않고 다시 받는다', async () => {
            const w = await open({ hash: '#m=errors' }); await w.p.waitForSelector('#s-adm .ercard');
            await w.p.evaluate(() => localStorage.setItem('watchdog_admin_token', 'bad'));
            await w.p.locator('#s-adm .ercard', { hasText: '남해 통보 제7호' }).locator('button', { hasText: '확인' }).click(); await w.p.waitForSelector('#adm-pw');
            await w.p.locator('#adm-pw').fill(ADMIN_PW); await w.p.locator('#s-adm button.main').click(); await w.waitText('#s-adm .clmsg', /로그인이 풀려 처리되지 않았습니다/);
            await w.p.locator('#s-adm .chips button', { hasText: '재시도 중' }).click(); await w.p.evaluate(() => localStorage.setItem('watchdog_admin_token', 'bad'));
            await w.p.locator('#s-adm button', { hasText: '원문 보기' }).click(); await w.p.waitForSelector('#adm-pw');
            await w.p.locator('#adm-pw').fill(ADMIN_PW); await w.p.locator('#s-adm button.main').click(); await w.p.waitForSelector('#s-adm .ercard');
            await w.p.locator('#s-adm .chips button', { hasText: '재시도 중' }).click(); await w.p.locator('#s-adm button', { hasText: '원문 보기' }).click(); await w.waitText('#s-adm pre.erraw', /동해중부앞바다 풍랑주의보/);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★(검토 2) 늦게 온 원문이 로그인 칸을 덮지 않는다(치던 비밀번호가 남는다) · (검토 6) 처리 답이 늦어도 [새로 고침]은 눌린다', async () => {
            const w = await open({ hash: '#m=errors' }); await w.p.waitForSelector('#s-adm .ercard'); w.net.er.rawDelay = 1500;
            await w.p.locator('#s-adm .chips button', { hasText: '재시도 중' }).click(); await w.p.locator('#s-adm button', { hasText: '원문 보기' }).click();
            await w.p.evaluate(() => localStorage.setItem('watchdog_admin_token', 'bad')); await w.p.locator('#s-adm button', { hasText: '새로 고침' }).click(); await w.p.waitForSelector('#adm-pw');
            await w.p.locator('#adm-pw').fill('치는 중'); await w.p.waitForTimeout(1900);
            assert.equal(await w.p.locator('#adm-pw').inputValue(), '치는 중'); await w.close();
            const v = await open({ hash: '#m=errors' }); await v.p.waitForSelector('#s-adm .ercard'); v.net.er.actDelay = 4000;
            await v.p.locator('#s-adm .ercard', { hasText: '남해 통보 제7호' }).locator('button', { hasText: '확인' }).click(); await v.waitText('#s-adm .clmsg', /보내는 중/);
            assert.equal(await v.p.locator('#s-adm button', { hasText: '새로 고침' }).isDisabled(), false);
            assert.deepEqual(v.errs, []); await v.close();
        });

        // ── 특보 알림 관리(C안 3단계 ⑤ — manage_alerts.js) ──
        await check('관리 탭 메뉴 「특보 알림 관리」는 앱 화면(#m=alerts) — 누적 두 숫자 · 직접 보내기 · 보낸 기록 · 태풍/위치기반 기록은 그 종류로 거른 보낸 기록 · 특보별 목록은 관리자 센터 틀', async () => {
            const w = await open({ hash: '#manage' }); await w.p.waitForSelector('#m-menu a.mrow');
            await w.p.locator('#m-menu a.mrow', { hasText: '특보 알림 관리' }).click(); await w.p.waitForFunction(() => location.hash === '#m=alerts' && !document.getElementById('s-adm').hidden);
            assert.equal(await w.t('#title'), '특보 알림 관리'); await w.waitText('#s-adm .alsum', /4,518/);
            assert.deepEqual(await w.p.locator('#s-adm .alnum').allTextContents(), ['4,518', '1,612,070']);
            assert.deepEqual(await w.p.locator('#s-adm button.alrow b').allTextContents(), ['직접 보내기', '보낸 기록', '태풍 발생 · 소멸 알림 기록', '위치기반 알림 기록', '발표 · 발효 · 시각변경 · 해제 · 격상/격하']);
            await w.p.locator('#s-adm button.alrow', { hasText: '태풍 발생' }).click(); await w.p.waitForFunction(() => location.hash === '#m=history');
            await w.p.waitForSelector('#s-adm .chips button[aria-pressed=true]'); assert.ok((await w.p.locator('#s-adm .chips button[aria-pressed=true]').allTextContents()).includes('태풍'));
            await w.p.evaluate(() => { location.hash = 'm=alerts'; }); await w.p.waitForSelector('#s-adm button.alrow');
            await w.p.locator('#s-adm button.alrow', { hasText: '직접 보내기' }).click(); await w.p.waitForFunction(() => location.hash === '#m=send');
            await w.p.evaluate(() => { location.hash = 'm=alerts'; }); await w.p.waitForSelector('#s-adm button.alrow');
            await w.p.locator('#s-adm button.alrow', { hasText: '격상/격하' }).click(); await w.p.waitForFunction(() => location.hash === '#frame=alert.alert-manage');
            await w.waitText('#f-name', /^특보 알림 관리$/);
            assert.deepEqual(w.errs, []); await w.close();
        });
        await check('★누적 값을 못 받거나 이상한 꼴이면 숫자는 「?」 · 「보낸 것이 없다는 뜻이 아닙니다」(0 으로 보이지 않는다) · 갈 곳 단추는 그대로', async () => {
            for (const bad of [500, 'odd']) {
                const w = await open({ hash: '#manage' }); w.net.counter = bad; await w.p.evaluate(() => { location.hash = 'm=alerts'; });
                await w.waitText('#s-adm', /보낸 것이 없다는 뜻이 아닙니다/);
                assert.deepEqual(await w.p.locator('#s-adm .alnum').allTextContents(), ['?', '?']); assert.equal(await w.p.locator('#s-adm button.alrow').count(), 5);
                assert.deepEqual(w.errs, []); await w.close();
            }
        });
    } finally { await browser.close(); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
