/*
  파일명: watchdog/public/manage_screens.js
  역할  : 관리자 앱 관리 탭의 「앱 화면」들 — 관리자 센터 화면을 틀(iframe)로 띄우지 않고 이 앱이 직접 그리는 화면이다.
          사용자 2026-12-16 「왜 창안에 창을 또 넣는거야?」 → 시안을 보고 「C안으로 하자」(자주 쓰는 화면은 앱 화면으로 새로, 나머지는 겉 창 없이).
          지금 있는 화면 = 특보 직접 보내기(#m=send) · 보낸 알림 기록(#m=history) · 문의 목록(#m=chat) · 문의 대화방(#m=room.<열쇠>).
          클로드(manage_claude.js) · 통보문 확인(manage_bulletin.js) · 수집 오류(manage_errors.js) · 특보 알림 관리(manage_alerts.js)는 따로 선 파일이 이 표(NATIVE)에 더한다.
          우리 앱 서버(state.target)의 관리자 주소를 직접 부른다 — 관리자 센터 비밀번호로 한 번 로그인해 받은 열쇠(30일)를 X-Admin-Token 에 싣는다.
          (이 앱의 감시자 비밀번호와 다르다. 서버는 다른 주소에서 오는 요청을 받도록 열려 있다 — local_server/config/server_config.js cors())
  [연계]
   - 서버 API : POST /api/admin/login(관리자 열쇠 받기) · GET /api/push-subscriber-stats(받는 수) · POST /api/push-custom(직접 보내기) · GET /api/push-history(보낸 기록)
                · GET /api/admin-chat/rooms · GET /api/admin-chat/rooms/:key · POST …/messages · POST …/close · GET /api/admin-chat/image/:file(문의 — routes/admin_chat.js)
                — local_server/routes/admin.js · routes/push.js(requireAdminOrInternal — 관리자 열쇠가 있어야 한다)
   - 같은 일을 하는 관리자 센터 화면 : client/js/push/alert_push.js(renderCustomPushTab · confirmCustomPush · executeCustomPush · renderHistoryTab) — 보내는 본문을 그것과 같게 맞춘다
   - 쓰는 것(index.html 의 전역) : $ · el · card · state · go · openFrame · askSheet · clock(한국 시각 HH:MM — 보낸 때 · 받은 때)
   - 나를 부르는 곳 : index.html route()(#m=<화면>) · renderState(상태를 처음 받았을 때 다시 그림) · 관리 탭 「자주 하는 일」(data-m)
  [로드 순서] index.html 의 본 스크립트 바로 앞(<script src="/manage_screens.js">) — 함수 선언만 있고 바로 돌지 않는다. 본 스크립트가 route() 로 부른다.
  [설계 문서] watchdog/DESIGN.md 「관리자 센터를 앱 화면으로 — C안 2단계」 · 시안 /mnt/project-files/admin-app-mockups/admin-center-native-1216/(04·05·06)
*/
'use strict';

const ADM_TOKEN = 'watchdog_admin_token';   // 관리자 센터 열쇠(우리 앱 서버가 준 것 — 30일). 감시자 비밀번호(watchdog_key)와 다르다
// 앱 화면 표. title = 머리 이름 · draw = 그리는 함수(본문 상자를 받는다)
const NATIVE = {
    send: { title: '특보 직접 보내기', draw: (box) => drawSend(box) },
    history: { title: '보낸 알림 기록', draw: (box) => drawHistory(box) },
    chat: { title: '문의', draw: (box) => drawChatList(box) },
    room: { title: '문의 대화', draw: (box) => drawRoom(box) },   // 주소는 #m=room.<대화방 열쇠 24자> — 열쇠는 adm.chat.key
};
// 받는 곳 셋. label = 서버에 싣는 targetZones 글(관리자 센터 alert_push.js SEND_ALL_LABEL 과 같다 — 보낸 기록에 이 글이 남는다) · platform = 서버 platform 값
const SEND_TO = {
    all: { name: '구독자 전원', label: '구독자 전원' },
    android: { name: '안드로이드만', label: '안드로이드 구독자 전원', platform: 'android' },
    ios: { name: 'iOS만', label: 'iOS 구독자 전원', platform: 'ios' },
};
const MAX_BODY = 500;   // 관리자 센터 직접 발송과 같은 글자 수(그 화면의 「N / 500자」)
// 화면마다 기억하는 것. send.stats = /api/push-subscriber-stats 의 답(null = 아직 · false = 못 받음) · send.last = 방금 보낸 결과
// hist.seq = 기록 요청 순번 — 늦게 온 옛 답이 「보낸 뒤 새로 받기」를 덮지 않게 마지막 순번의 답만 쓴다(관리자 센터 _historySeq 와 같은 뜻)
const adm = { shown: '', send: { to: '', title: '', body: '', stats: null, busy: false, last: null }, hist: { items: null, err: '', type: 'all', cat: 'all', n: 30, open: {}, seq: 0 },
    // 문의. rooms = 대화 목록(null = 아직) · key = 지금 연 대화방 열쇠 · room = 그 방의 받은 내용(메시지는 쌓는다) · gen = 화면을 새로 열 때마다 1 올린다(늦게 온 옛 방의 답을 버린다)
    // drafts = 방마다 쓰던 답장 · 알림 켜짐 · 보내는 중 · 결과 { text, push, busy, last } — 보내는 도중 다른 방으로 가거나 나갔다 와도 그 방의 글과 결과가 남는다(별도 검토 1·2)
    // fseq = 방 받기 요청 순번(마지막 것의 답만 쓴다 — 늦게 온 옛 답이 「끝남」 같은 상태를 되돌리지 않게)
    chat: { filter: 'need', rooms: null, err: '', at: '', key: '', room: null, roomErr: '', drafts: {}, timer: 0, gen: 0, fseq: 0 } };

/**
 * 주소의 #m=<화면> 을 읽는다. 모르는 화면이면 ''(관리 탭으로 돌린다). 예: '#m=send' → 'send' · '#home' → null · '#m=zzz' → ''
 * @returns {string|null} [연계] ← index.html route
 */
function nativeSpec() {
    const h = location.hash.slice(1); if (!h.startsWith('m=')) return null;
    const k = h.slice(2), rm = /^room\.([0-9a-f]{24})$/.exec(k);   // 대화방 열쇠 꼴(서버 routes/admin_chat.js isKey 와 같다 — 주소에서 오므로 좁힌다)
    if (rm) { if (adm.chat.key !== rm[1]) { adm.chat.key = rm[1]; adm.chat.room = null; adm.chat.roomErr = ''; } return 'room'; }   // 쓰던 답장은 방마다 drafts 에 남는다
    const cm = /^croom\.(new|r\d{1,9})$/.exec(k);   // 클로드 대화방(manage_claude.js — 서버 방 번호 꼴 r<숫자> · 새 대화는 new)
    if (cm) { if (adm.cl.room !== cm[1]) { adm.cl.room = cm[1]; adm.cl.rv = null; adm.cl.rerr = ''; } return 'croom'; }
    const bm = /^bitem\.([A-Za-z0-9%._~-]{1,300})$/.exec(k);   // 통보문 확인 건(manage_bulletin.js — 건 열쇠는 encodeURIComponent 로 싸서 온다)
    if (bm) { let key = ''; try { key = decodeURIComponent(bm[1]); } catch (e) { return ''; } if (adm.bl.key !== key) adm.bl.key = key; return 'bitem'; }
    return k !== 'room' && k !== 'croom' && k !== 'bitem' && Object.hasOwn(NATIVE, k) ? k : '';
}

/**
 * 앱 화면을 그린다(route 가 그 화면을 보일 때 · 상태를 처음 받았을 때). 감시자 상태(state.target = 우리 앱 서버 주소)가 있어야 서버를 부를 수 있다.
 * 관리자 열쇠가 없으면 로그인 칸부터. 예: drawNative('send')
 * @param {string} name NATIVE 의 이름 [연계] ← route · renderState(nativeTick) / → drawLogin · NATIVE[name].draw
 */
function drawNative(name) {
    const box = $('s-adm'); adm.shown = name;
    if (!state) { box.dataset.wait = '1'; box.replaceChildren(card('', [el('p', 'big', '불러오는 중…'), el('p', 'sub', '감시자 상태를 받는 중입니다')])); return; }   // 상태를 받으면 nativeTick 이 다시 그린다
    if (!localStorage.getItem(ADM_TOKEN)) { drawLogin(box, name); return; }
    NATIVE[name].draw(box);
}
/** 상태를 새로 받았을 때 — 앱 화면이 「불러오는 중」으로 떠 있었으면 다시 그린다(그린 뒤에는 건드리지 않는다 — 쓰던 글이 지워지지 않게). [연계] ← index.html renderState */
function nativeTick() { if (!$('s-adm').hidden && adm.shown && $('s-adm').dataset.wait === '1') drawNative(adm.shown); }

/**
 * 우리 앱 서버의 관리자 주소를 부른다(관리자 열쇠를 머리말에). 열쇠가 틀리거나 만료되면(401) 열쇠를 지우고 로그인 칸으로 돌아간다.
 * 읽기는 20초 안에 답이 없으면 그만둔다. 보내기(POST)에는 시간 제한을 걸지 않는다 — 중간에 그만두면 「나갔는지」를 모르게 된다.
 * 예: await srv('/api/push-history') → [...] · await srv('/api/push-custom', { title, … }) → { success, … }
 * @param {string} path @param {object} [body] 있으면 POST @param {string} [method] 'DELETE' 처럼 따로 줄 때 @returns {Promise<object>} 실패면 Error(.status · .login)
 * [연계] → local_server/routes/push.js · admin.js
 */
async function srv(path, body, method) {
    const form = typeof FormData !== 'undefined' && body instanceof FormData;   // 사진도 받는 주소(문의 답장)는 multipart — 머리말은 브라우저가 붙인다
    const m = method || (body ? 'POST' : 'GET');   // 지우기는 'DELETE'(수집 오류 — manage_errors.js). 읽기(GET)에만 시간 제한
    const r = await fetch(state.target + path, { method: m, cache: 'no-store',
        headers: { 'X-Admin-Token': localStorage.getItem(ADM_TOKEN) || '', ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? (form ? body : JSON.stringify(body)) : undefined, signal: m === 'GET' && AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined });
    const j = await r.json().catch(() => null);
    if (r.status === 401) { localStorage.removeItem(ADM_TOKEN); const e = new Error('관리자 로그인이 풀렸습니다'); e.status = 401; e.login = true; throw e; }
    if (!r.ok) { const e = new Error((j && (j.error || j.message)) || ('서버 응답 ' + r.status)); e.status = r.status; throw e; }
    return j;
}
/** 서버 요청이 로그인 풀림으로 실패했으면 로그인 칸으로. 예: catch (e) { if (loginAgain(e)) return; … } @returns {boolean} [연계] ← drawSend · drawHistory */
function loginAgain(e) { if (!e || !e.login) return false; clearInterval(adm.chat.timer); if (adm.cl) clearTimeout(adm.cl.timer); if (adm.er) clearTimeout(adm.er.timer); if (adm.shown) drawNative(adm.shown); return true; }   // 로그인 칸에서는 5초 확인을 멈춘다(치던 비밀번호가 다시 그려져 지워지지 않게 — 별도 검토 4)

/**
 * 관리자 센터 로그인 칸 — 비밀번호를 서버에 보내 열쇠(30일)를 받는다. 비밀번호는 저장하지 않는다(열쇠만).
 * 예: 맞으면 그 화면이 바로 그려진다 · 틀리면 「비밀번호가 맞지 않습니다」
 * @param {HTMLElement} box @param {string} name 로그인 뒤 그릴 화면 [연계] ← drawNative / → POST /api/admin/login(local_server/routes/admin.js)
 */
function drawLogin(box, name) {
    const pw = el('input'); pw.type = 'password'; pw.autocomplete = 'current-password'; pw.placeholder = '관리자 센터 비밀번호'; pw.id = 'adm-pw';
    const msg = el('p', 'sub', ''), go = el('button', 'main', '들어가기');
    const login = async () => {
        if (!pw.value) { msg.textContent = '비밀번호를 넣어 주세요.'; return; }
        go.disabled = true; msg.textContent = '확인하는 중…';
        try {
            const r = await fetch(state.target + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw.value, longTerm: true }) });
            const j = await r.json().catch(() => null);
            if (r.ok && j && j.token) { localStorage.setItem(ADM_TOKEN, j.token); drawNative(name); return; }
            msg.textContent = r.status === 401 ? '비밀번호가 맞지 않습니다.' : ((j && j.error) || ('서버 응답 ' + r.status));
        } catch (e) { msg.textContent = '서버에 닿지 못했습니다 — ' + e.message; }
        go.disabled = false;
    };
    go.onclick = login; pw.onkeydown = (e) => { if (e.key === 'Enter') login(); };
    box.dataset.wait = '';
    box.replaceChildren(card('관리자 센터 로그인', [el('p', 'sub', '이 화면은 우리 앱 서버의 관리자 기능을 씁니다. 관리자 센터 비밀번호로 한 번 들어가면 이 휴대폰에서 30일 동안 기억합니다(이 앱의 감시자 비밀번호와 다릅니다).'),
        pw, el('div', 'row', null, [go]), msg]));
}

// ───────── 특보 직접 보내기 ─────────
/**
 * 받는 곳의 받는 수 글. 서버 구독 현황(/api/push-subscriber-stats)에서 — 관리자 센터 직접 발송과 같은 두 숫자(실제 수신자 · 등록 기기).
 * 예: recvText('ios') → '실제 수신 약 1명 · 등록 4대' · 못 받았으면 '받는 수 모름 — 구독 현황을 받지 못했습니다'
 * @param {string} to SEND_TO 의 이름 @returns {string} [연계] ← drawSend · sendNow(묻는 창)
 */
function recvText(to) {
    const st = adm.send.stats;
    if (st === null) return '받는 수를 세는 중…';
    if (!st) return '받는 수 모름 — 구독 현황을 받지 못했습니다';
    const p = to === 'all' ? { total: st.totalSubscribers, active: st.activeSubscribers } : (st.platforms && st.platforms[to]);
    if (!p || p.total == null) return '받는 수 모름';
    return p.active == null ? `등록 ${p.total}대` : `실제 수신 약 ${p.active}명 · 등록 ${p.total}대`;
}

/**
 * 특보 직접 보내기 화면 — 받는 곳(구독자 전원 · 안드로이드만 · iOS만) · 제목 · 내용 · 받는 사람 휴대폰 미리보기 · [보내기…].
 * 해역을 골라 보내는 일은 관리자 센터 화면으로 넘긴다(해역 목록·해역별 수가 그쪽에만 있다). 「이 휴대폰에만(시험)」도 그쪽 — 이 앱에는 그 휴대폰 푸시 주소가 없다.
 * 예: 받는 곳을 고르고 제목·내용을 쓰면 [보내기…]가 켜진다 → 한 번 더 묻는 창(sendNow)
 * @param {HTMLElement} box [연계] ← drawNative / → srv('/api/push-subscriber-stats') · sendNow
 */
function drawSend(box) {
    const S = adm.send; box.dataset.wait = '';
    if (S.stats === null) srv('/api/push-subscriber-stats').then((j) => { S.stats = j || false; }, (e) => { if (loginAgain(e)) return; S.stats = false; }).then(() => { if (adm.shown === 'send' && !$('s-adm').hidden) { const r = $('adm-recv'); if (r) r.textContent = S.to ? recvText(S.to) : '받는 곳을 고르세요'; } });
    const seg = el('div', 'seg', null, Object.entries(SEND_TO).map(([k, x]) => { const b = el('button', '', x.name); b.type = 'button'; b.dataset.to = k; b.setAttribute('aria-pressed', String(S.to === k)); b.onclick = () => { S.to = k; drawSend(box); }; return b; }));
    const recv = el('p', 'sub', S.to ? recvText(S.to) : '받는 곳을 고르세요'); recv.id = 'adm-recv';
    const zones = el('button', 'quiet', '해역을 골라 보내기 · 이 휴대폰에만(시험) — 관리자 센터 화면에서 ›'); zones.type = 'button'; zones.onclick = () => openFrame('alert.alert-manage');
    const title = el('input'); title.id = 'adm-title'; title.placeholder = '예: 🌊 긴급 해양 안전 안내'; title.value = S.title;
    const body = el('textarea'); body.id = 'adm-body'; body.rows = 5; body.maxLength = MAX_BODY; body.placeholder = '보낼 내용을 쓰세요'; body.value = S.body;
    const count = el('span', 'sub', `${S.body.length} / ${MAX_BODY}자`);
    const pvT = el('b', '', S.title || '(제목 미리보기)'), pvB = el('p', '', S.body || '(내용 미리보기)');
    const go = el('button', 'risk', S.busy ? '보내는 중…' : '보내기…'); go.id = 'adm-go';   // 보내는 동안 다시 그려도(받는 곳을 눌러도) 「보내는 중」 그대로
    const sync = () => { S.title = title.value; S.body = body.value; count.textContent = `${S.body.length} / ${MAX_BODY}자`; pvT.textContent = S.title.trim() || '(제목 미리보기)'; pvB.textContent = S.body.trim() || '(내용 미리보기)'; go.disabled = S.busy || !S.to || !S.title.trim() || !S.body.trim(); };
    title.oninput = body.oninput = sync;
    go.onclick = () => sendNow(box);
    const last = S.last ? el('div', 'card ' + (S.last.ok ? 'okc' : S.last.warn ? 'warnc' : 'badc'), null, S.last.lines.map((t, i) => el(i ? 'p' : 'b', i ? 'sub' : '', t))) : null;
    const down = state.lastLevel === 'down' && !state.stale ? el('p', 'sub bad', '서버가 방금 답하지 않았습니다 — 보내기가 안 될 수 있습니다') : null;
    box.replaceChildren(...[last, down].filter(Boolean),
        card('받는 곳', [seg, recv, zones]),
        card('', [el('label', 'flabel', '제목'), title, el('div', 'between flabel', null, [el('span', '', '내용'), count]), body]),
        card('받는 사람 휴대폰에는 이렇게 보입니다', [el('div', 'pvnote', null, [el('small', '', 'SEA:GNAL · 지금'), pvT, pvB])]),
        el('div', 'row', null, [go]));
    sync();
}

/**
 * [보내기…] — 한 번 더 묻고(받는 곳 · 받는 수 · 제목 · 내용 · 「거둘 수 없습니다」), 고른 그 순간의 글로 보낸다.
 * 묻는 창을 연 뒤에 칸을 바꿔도 창에 적힌 것만 나간다(창을 열 때 붙잡아 둔다) — 관리자 센터에서 「창에는 iOS, 나간 것은 전원」이 날 뻔했던 것과 같은 틈을 막는다.
 * 보내는 동안 단추를 막아 두 번 나가지 않게 한다. 답이 끊기면(망) 「나갔는지 모른다 — 보낸 기록을 먼저 보라」고 적고 다시 보내기를 권하지 않는다.
 * 예: 구독자 전원 · '안내' · '내용' → POST /api/push-custom { title:'안내', content:'내용', targetZones:'구독자 전원', sendToAllSubscribers:true }
 * @param {HTMLElement} box [연계] ← drawSend / → askSheet(index.html) · srv('/api/push-custom')(local_server/routes/push.js) — 본문은 client/js/push/alert_push.js executeCustomPush 와 같다
 */
async function sendNow(box) {
    const S = adm.send; if (S.busy) return;
    const snap = { to: S.to, title: S.title.trim(), body: S.body.trim() };
    if (!SEND_TO[snap.to] || !snap.title || !snap.body) return;
    const ok = await askSheet({ title: '정말 보낼까요?', sub: '보낸 알림은 거둘 수 없습니다.',
        boxes: [{ tone: 'warn', head: `받는 곳: ${SEND_TO[snap.to].label}`, lines: [recvText(snap.to)] }, { tone: 'ok', head: snap.title, lines: [snap.body] }], go: '지금 보내기' });
    if (!ok || S.busy) return;
    const hm = clock(Date.now(), Date.now());   // 한국 시각(휴대폰 시간대와 상관없이 — index.html clock)
    try {
        S.busy = true;
        const g = $('adm-go'); if (g) { g.disabled = true; g.textContent = '보내는 중…'; }   // 창이 떠 있는 동안 로그인 칸으로 바뀌었으면 단추가 없다
        const t = SEND_TO[snap.to];
        const j = await srv('/api/push-custom', { title: snap.title, content: snap.body, targetZones: t.label, sendToAllSubscribers: true, ...(t.platform ? { platform: t.platform } : {}) });
        if (!j || !j.success) throw new Error((j && j.error) || '서버가 성공이라고 답하지 않았습니다');
        // 서버가 성공이라고 답해도 받은 휴대폰이 0대면 아무에게도 가지 않았다(서버 푸시 준비가 안 됐을 때도 이렇게 답한다 — routes/push.js) — 초록으로 두지 않는다
        const none = j.sentUsers === 0;
        S.last = { ok: !none, warn: none, lines: [none ? `${hm} 받은 휴대폰이 0대입니다 · ${t.label}` : `${hm} 보냈습니다 · ${t.label}`, `받은 휴대폰 ${j.sentUsers == null ? '모름' : j.sentUsers + '대'} · 보낸 조각 ${j.successCount} · 실패 ${j.failCount}`,
            ...(none ? ['서버는 성공이라고 답했지만 아무 휴대폰에도 가지 않았습니다. 관리자 센터의 서버 기록을 먼저 보세요.'] : []),
            ...(j.historySaved === false ? ['⚠ 알림은 나갔지만 보낸 기록을 저장하지 못했습니다(기록에 안 보입니다). 다시 보내지 마세요.'] : [])] };
        if (S.to === snap.to && S.title.trim() === snap.title && S.body.trim() === snap.body) { S.title = ''; S.body = ''; S.to = ''; }   // 보내는 동안 새로 쓴 글은 지우지 않는다
        adm.hist.items = null; adm.hist.err = ''; adm.hist.seq++;   // 보낸 기록을 다음에 열 때 새로 받는다(그 전에 나간 요청의 답은 버린다)
    } catch (e) {
        if (e.login) { S.last = { ok: false, lines: [`${hm} 로그인이 풀려 보내지 않았습니다`, '다시 로그인한 뒤 [보내기…]를 눌러 주세요.'] }; S.busy = false; loginAgain(e); return; }   // 서버 401 은 보내기 전 문지기에서 난다
        // 서버가 보내기 전에 거절했다(4xx) = 나가지 않았다 · 5xx(서버 안 오류 · 프록시)나 답을 못 받음 = 일부가 이미 나갔을 수 있다 → 「모른다」
        const refused = e.status >= 400 && e.status < 500;
        S.last = { ok: false, warn: !refused, lines: refused ? [`${hm} 보내지 못했습니다`, e.message]
            : [`${hm} 나갔는지 모릅니다 — ${e.status ? '서버 오류(' + e.message + ')' : '서버 답을 받지 못했습니다(' + e.message + ')'}`, '다시 보내기 전에 [보낸 알림 기록]에서 나갔는지 먼저 보세요.'] };
        adm.hist.items = null; adm.hist.err = ''; adm.hist.seq++;
    } finally { S.busy = false; }
    if (adm.shown === 'send' && !$('s-adm').hidden) drawSend(box);
}

// ───────── 보낸 알림 기록 ─────────
// 종류 칩(관리자 센터 발송 이력과 같은 칸 — client/js/push/alert_push.js renderHistoryTab categories · normalizeTab)
const HIST_CATS = [['all', '전체'], ['publish', '발표'], ['active', '발효'], ['change-time', '시각변경'], ['release', '해제'], ['level', '격상/격하'], ['escalation', '격상 가능성'], ['custom', '직접 발송'], ['typhoon', '태풍'], ['location', '위치기반']];
/** 기록의 tab 값을 칩 이름으로. 예: histTab('time_ef_change') → 'change-time' · histTab('escalation_change') → 'escalation' @param {string} t @returns {string} [연계] ← drawHistory */
function histTab(t) { return /^(child_)?time_(ef_change|yn_change|yn_confirm)$/.test(t || '') ? 'change-time' : t === 'escalation_change' ? 'escalation' : t; }

/**
 * 보낸 알림 기록 — 자동/수동 · 종류 칩 · 날짜별 줄(시각 · 제목 · 받은 수 · 자동/수동). 줄을 누르면 내용이 펼쳐진다. 30줄씩 더 보기.
 * 읽기만 한다(지우기는 관리자 센터 발송 이력에서). 못 받았으면 「기록 없음」이 아니라 까닭을 적는다.
 * 예: 「12.16 (오늘이 아니면 날짜만)」 → 「13:01 · 풍랑주의보 발표 · 760명 · 자동」
 * @param {HTMLElement} box [연계] ← drawNative / → srv('/api/push-history')(local_server/routes/push.js — 최신순 배열)
 */
function drawHistory(box) {
    const H = adm.hist; box.dataset.wait = '';
    const head = el('div', 'between', null, [el('span', 'sub', H.at ? `${H.at} 받은 기록` : ''), Object.assign(el('button', 'quiet', '새로 고침'), { type: 'button', onclick: () => { H.items = null; drawHistory(box); } })]);
    if (H.items === null && !H.err) {
        box.replaceChildren(head, card('', [el('p', 'big', '불러오는 중…')]));
        const seq = ++H.seq;
        srv('/api/push-history').then((j) => { if (seq !== H.seq) return; if (!Array.isArray(j)) { H.err = '서버 답의 모양이 기록 목록이 아닙니다'; return; } H.items = j; H.err = ''; H.at = clock(Date.now(), Date.now()); },   // 목록이 아닌 답을 「기록 없음」으로 바꾸지 않는다
            (e) => { if (seq !== H.seq) return; if (loginAgain(e)) return Promise.reject(e); H.err = e.message; })
            .then(() => { if (adm.shown === 'history' && !$('s-adm').hidden) drawHistory(box); }, () => {});
        return;
    }
    if (H.err) { const again = Object.assign(el('button', '', '다시 받기'), { type: 'button', onclick: () => { H.err = ''; H.items = null; drawHistory(box); } }); box.replaceChildren(head, card('기록을 받지 못했습니다', [el('p', 'sub', H.err), el('p', 'sub', '보낸 것이 없다는 뜻이 아닙니다.'), el('div', 'row', null, [again])])); return; }
    const chip = (list, key, redraw) => el('div', 'chips', null, list.map(([k, name]) => { const b = el('button', '', name); b.type = 'button'; b.setAttribute('aria-pressed', String(H[key] === k)); b.onclick = () => { H[key] = k; H.n = 30; redraw(); }; return b; }));
    const redraw = () => drawHistory(box);
    const rows = H.items.filter((h) => (H.cat === 'all' || histTab(h.tab) === H.cat) && (H.type === 'all' || h.type === H.type));
    const shown = rows.slice(0, H.n), groups = [];
    for (const h of shown) { const day = String(h.time || '').slice(0, 8) || '날짜 모름'; if (!groups.length || groups[groups.length - 1][0] !== day) groups.push([day, []]); groups[groups.length - 1][1].push(h); }
    const line = (h) => {
        const b = el('button', 'hrow'); b.type = 'button'; b.setAttribute('aria-expanded', String(!!H.open[h.id]));
        b.append(el('span', 'ht', String(h.time || '').slice(9) || '-'), el('span', 'hm', null, [el('b', '', h.title || '(제목 없음)'), el('small', '', h.count > 0 ? `${h.count}명에게` : '받은 수 기록 없음')]), el('span', 'pill' + (h.type === 'manual' ? ' blue' : ''), h.type === 'manual' ? '수동' : '자동'));
        if (H.open[h.id]) b.append(el('p', 'hbody', h.content || '(내용 없음)'));
        b.onclick = () => { H.open[h.id] = !H.open[h.id]; redraw(); };
        return b;
    };
    const more = rows.length > H.n ? Object.assign(el('button', 'quiet', `${rows.length - H.n}개 더 보기`), { type: 'button', onclick: () => { H.n += 30; redraw(); } }) : null;
    box.replaceChildren(head, chip([['all', '전체'], ['auto', '자동'], ['manual', '수동']], 'type', redraw), chip(HIST_CATS, 'cat', redraw),
        ...(rows.length ? groups.map(([day, list]) => el('div', 'card hlist', null, [el('h2', '', day.replace(/^(\d\d)\.(\d\d)\.(\d\d)$/, '20$1년 $2월 $3일')), ...list.map(line)])) : [card('', [el('p', 'sub', H.items.length ? '고른 칸에 맞는 기록이 없습니다.' : '보낸 기록이 아직 없습니다.')])]),
        ...(more ? [el('div', 'row', null, [more])] : []), el('p', 'sub', '지우기는 관리자 센터의 「발송 이력」에서 합니다.'));
}

// ───────── 문의(관리자와 대화) ─────────
// 서버 routes/admin_chat.js 의 관리자 주소를 쓴다. 관리자 센터 화면(client/js/admin/admin_chat.js)과 같은 자료 · 같은 5초 확인.
// 이 앱에서 하는 것 = 목록 · 읽기 · 글 답장(사용자 휴대폰 알림 켜고 끄기) · 대화 끝내기. 사진 보내기 · 차단 · 기기 열쇠 초기화 · 대화방 삭제는 관리자 센터 화면으로 넘긴다.
const CHAT_POLL = 5000;          // 새로 받는 간격(관리자 센터 POLL_MS 와 같다)
const CHAT_MAX = 1000;           // 답장 글자 수(서버 MAX_TEXT 와 같다)
const CHAT_FILTERS = [['need', '답장 필요'], ['all', '전체'], ['closed', '끝난 것']];
const CHAT_SRC = { app: '앱', ios: 'iOS', mobile: '모바일 웹', pc: 'PC 웹' };   // 보낸 곳(서버 SOURCES · 관리자 센터 _sourceTag 와 같은 이름)
// 별명이 없는 사람의 이름 — 관리자 센터 _reportDisplayName(client/js/admin/admin_report.js)과 같은 규칙 · 같은 낱말표(promo_comment1.js) — 두 화면에서 같은 사람이 같은 이름이어야 한다
const NICK_ADJ = ['파란', '깊은', '맑은', '넓은', '잔잔한', '거센', '투명한', '청명한', '푸른', '고요한', '빛나는', '신비한', '용감한', '씩씩한', '빠른'];
const NICK_NOUN = ['돌고래', '오징어', '해파리', '고래', '문어', '상어', '갈치', '참치', '가오리', '복어', '성게', '전복', '소라', '조개', '불가사리', '해마', '물개', '갈매기', '바닷가재', '대게'];

/** 대화 상대 이름. 예: chatName({ nickname:'어민' }) → '어민' · chatName({ deviceId:'dev_1' }) → '푸른고래123' 꼴 @param {object} r 목록 줄이나 대화방 @returns {string} [연계] ← drawChatList · drawRoom */
function chatName(r) {
    if (r && r.nickname) return r.nickname;
    const id = r && r.deviceId ? String(r.deviceId) : ''; let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    return NICK_ADJ[h % NICK_ADJ.length] + NICK_NOUN[Math.floor(h / NICK_ADJ.length) % NICK_NOUN.length] + String(h % 1000).padStart(3, '0');
}
/** 서버 시각 글('2026-12-16T14:05:00.000+09:00') → 한국 시각. 오늘이면 HH:MM, 아니면 M/D HH:MM. 못 읽으면 ''. @param {string} at @returns {string} [연계] ← 목록 · 말풍선 */
function chatTime(at) { const t = Date.parse(at || ''); return Number.isFinite(t) ? clock(t, Date.now()) : ''; }

/**
 * 5초 확인을 하나만 돌린다. 그 화면이 아니거나 앱이 뒤로 가 있으면 그 차례는 쉬고, 화면을 떠나면 멈춘다.
 * @param {string} name 'chat' | 'room' @param {Function} fn 한 번 받기 [연계] ← drawChatList · drawRoom
 */
function chatPoll(name, fn) {
    clearInterval(adm.chat.timer);
    adm.chat.timer = setInterval(() => {
        if (adm.shown !== name || $('s-adm').hidden || $('app').hidden) { clearInterval(adm.chat.timer); return; }   // 감시자 비밀번호 칸으로 바뀌었으면(본 화면이 숨음) 멈춘다 — 안 보이는데 읽음 처리하지 않게(별도 검토 3)
        if (document.visibilityState === 'visible') fn();
    }, CHAT_POLL);
}

/**
 * 문의 목록 — 답장 필요 · 전체 · 끝난 것. 줄 = 이름 · 마지막 글 · 시각 · 답장 필요/새 글/끝남 · 보낸 곳 · 차단됨. 누르면 대화방(#m=room.<열쇠>).
 * 위쪽 [댓글 신고]와 맨 아래 [삭제 · 차단 · 기기 열쇠]는 관리자 센터 화면으로 연다. 보는 동안 5초마다 새로 받는다.
 * 예: 답장 필요 1 → 「어민 이용자 · 물때표가 … · 14:05 · 답장 필요」
 * @param {HTMLElement} box [연계] ← drawNative / → GET /api/admin-chat/rooms
 */
function drawChatList(box) {
    const C = adm.chat; box.dataset.wait = '';
    const fetchRooms = () => { const g = C.gen; return srv('/api/admin-chat/rooms').then((j) => { if (g !== C.gen) return; if (!j || !Array.isArray(j.rooms)) { C.err = '서버 답의 모양이 대화 목록이 아닙니다'; return; } C.rooms = j.rooms; C.err = ''; C.at = clock(Date.now(), Date.now()); },
        (e) => { if (g !== C.gen) return; if (loginAgain(e)) return Promise.reject(e); C.err = e.message; }).then(() => { if (adm.shown === 'chat' && !$('s-adm').hidden) paint(); }, () => {}); };
    const paint = () => {
        const top = el('div', 'seg', null, [Object.assign(el('button', '', '문의 대화'), { type: 'button' }), Object.assign(el('button', '', '댓글 신고 ›'), { type: 'button', onclick: () => openFrame('report.comment') })]);
        top.firstChild.setAttribute('aria-pressed', 'true'); top.lastChild.setAttribute('aria-pressed', 'false');
        const foot = el('p', 'sub', null, [Object.assign(el('button', 'quiet', '사진 보내기 · 차단 · 기기 열쇠 초기화 · 대화방 삭제는 관리자 센터에서 ›'), { type: 'button', onclick: () => openFrame('report.chat') })]);
        if (C.rooms === null) { box.replaceChildren(top, card('', [el('p', 'big', C.err ? '문의 목록을 받지 못했습니다' : '불러오는 중…'), ...(C.err ? [el('p', 'sub', C.err), el('p', 'sub', '문의가 없다는 뜻이 아닙니다.'), el('div', 'row', null, [Object.assign(el('button', '', '다시 받기'), { type: 'button', onclick: () => { C.err = ''; paint(); fetchRooms(); } })])] : [])]), foot); return; }
        const need = C.rooms.filter((r) => r.needsReply).length;
        const chips = el('div', 'chips', null, CHAT_FILTERS.map(([k, name]) => { const b = el('button', '', k === 'need' ? `${name} ${need}` : name); b.type = 'button'; b.setAttribute('aria-pressed', String(C.filter === k)); b.onclick = () => { C.filter = k; paint(); }; return b; }));
        const rows = C.rooms.filter((r) => (C.filter === 'need' ? r.needsReply : C.filter === 'closed' ? r.status === 'closed' : true));
        const line = (r) => {
            const b = el('button', 'crow'); b.type = 'button'; b.dataset.key = r.key; const name = chatName(r);
            const tags = [...(r.needsReply ? [el('span', 'pill warn', '답장 필요')] : r.status === 'closed' ? [el('span', 'pill wait', '끝남')] : [el('span', 'pill wait', '답함')]),
                ...(r.unreadForAdmin > 0 ? [el('span', 'pill up', `새 글 ${r.unreadForAdmin}`)] : []), ...(r.blocked ? [el('span', 'pill bad', '차단됨')] : [])];
            b.append(el('span', 'cav', name.slice(0, 1)), el('span', 'cm', null, [el('b', '', name), el('small', '', [CHAT_SRC[r.source], r.preview || '(내용 없음)'].filter(Boolean).join(' · '))]), el('span', 'ce', null, [el('small', '', chatTime(r.lastAt)), ...tags]));
            b.onclick = () => go('m=room.' + r.key);
            return b;
        };
        box.replaceChildren(top, el('div', 'between', null, [el('span', 'sub', C.err ? `새로 받지 못함 · ${C.at} 목록` : `${C.at} 받은 목록 · 5초마다 새로 받음`), el('span', '', '')]), chips,
            rows.length ? el('div', 'card hlist', null, rows.map(line)) : card('', [el('p', 'sub', C.filter === 'need' ? '답장할 문의가 없습니다.' : C.filter === 'closed' ? '끝난 대화가 없습니다.' : '문의가 아직 없습니다.')]), foot);
    };
    C.gen++; paint(); fetchRooms();
    chatPoll('chat', fetchRooms);
}

/**
 * 대화방 하나 — 말풍선(사용자 왼쪽 · 관리자 오른쪽 · 사진 · 시각 · 날짜 줄) · 답장 칸 · [보내기] · 「사용자 휴대폰에 알림」 · [대화 끝내기].
 * 보는 동안(앱이 앞에 있을 때만) 5초마다 새 글을 받고 읽음 처리(markRead=1)한다 — 화면에 없을 때는 읽음으로 남기지 않는다.
 * 답장 칸은 다시 그리지 않는다(쓰던 글이 지워지지 않게) — 새 글은 말풍선 칸만 다시 그린다. 쓰던 글 · 보내는 중 · 결과는 방마다 기억한다(chatDraft).
 * 예: 사용자가 「물때표가 …」 → [보내기] 「확인해 보니 …」 → 오른쪽 말풍선 + 사용자 휴대폰 알림
 * @param {HTMLElement} box [연계] ← drawNative / → GET /api/admin-chat/rooms/:key · POST …/messages · POST …/close (local_server/routes/admin_chat.js)
 */
function drawRoom(box) {
    const C = adm.chat, key = C.key, D = chatDraft(key); box.dataset.wait = '';
    const head = el('div', 'card'), msgs = el('div', 'cmsgs'), note = el('p', 'sub'); note.id = 'adm-note';
    const text = el('textarea'); text.id = 'adm-reply'; text.rows = 3; text.maxLength = CHAT_MAX; text.placeholder = '답장 쓰기…'; text.value = D.text;
    const push = el('input'); push.type = 'checkbox'; push.checked = D.push; push.id = 'adm-push';
    const send = el('button', 'main', '보내기'); send.id = 'adm-send';
    text.oninput = () => { D.text = text.value; chatSync(key); }; push.onchange = () => { D.push = push.checked; };
    const paint = () => {
        const R = C.room;
        if (!R) { head.replaceChildren(el('p', C.roomErr ? 'big' : 'sub', C.roomErr || '불러오는 중…'), ...(C.roomErr ? [el('p', 'sub', '대화가 없다는 뜻이 아닙니다.')] : [])); msgs.replaceChildren(); chatSync(key); return; }
        $('title').textContent = chatName(R);
        const s = R.summary || {}, bits = [CHAT_SRC[s.source], s.topic, R.status === 'closed' ? '끝난 대화 — 사용자가 다시 쓰면 다시 열립니다' : null].filter(Boolean);
        const end = R.status !== 'closed' ? Object.assign(el('button', 'quiet', '대화 끝내기'), { type: 'button', onclick: closeRoom }) : null;
        head.replaceChildren(el('div', 'between', null, [el('span', 'sub', bits.join(' · ') || ' '), ...(end ? [end] : [])]),
            ...(R.blocked ? [el('p', 'sub bad', '차단된 사용자입니다' + (R.blocked.until === 'permanent' ? '(영구)' : R.blocked.until ? ` (${String(R.blocked.until).slice(0, 10)}까지)` : ''))] : []),
            ...(C.roomErr ? [el('p', 'sub bad', '새 글을 받지 못했습니다 — ' + C.roomErr)] : []));
        let day = '';
        msgs.replaceChildren(...R.messages.flatMap((m) => {
            const out = [], d = String(m.at || '').slice(0, 10);
            if (d && d !== day) { day = d; out.push(el('p', 'cday', d.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$1년 $2월 $3일'))); }
            const pics = (m.images || []).map((f) => { const a = el('a', 'cpic'); a.href = state.target + '/api/admin-chat/image/' + encodeURIComponent(f); a.target = '_blank'; a.rel = 'noopener'; const im = el('img'); im.src = a.href; im.alt = '보낸 사진'; im.loading = 'lazy'; a.append(im); return a; });
            const gone = m.imagesExpired ? [el('small', '', `사진 ${m.imagesExpired}장 — 30일이 지나 지웠습니다`)] : [];
            out.push(el('div', 'cb ' + (m.from === 'admin' ? 'me' : 'you'), null, [...(m.topic ? [el('small', 'ctopic', m.topic)] : []), ...(m.text ? [el('p', '', m.text)] : []), ...pics, ...gone,
                el('small', 'ctime', [m.from === 'user' ? CHAT_SRC[m.source] : '', chatTime(m.at), m.from === 'admin' && m.seq <= (R.userReadSeq || 0) ? '읽음' : ''].filter(Boolean).join(' · '))]));
            return out;
        }));
        chatSync(key);
    };
    // 새 글 받기(after = 받은 마지막 번호). 첫 받기와 5초 확인이 같은 길. 앱이 앞에 있을 때만 읽음 처리. 마지막 요청의 답만 쓴다(fseq).
    const fetchRoom = () => {
        const g = C.gen, f = ++C.fseq, after = C.room ? C.room.lastSeq || 0 : 0, read = document.visibilityState === 'visible' && !$('app').hidden ? '&markRead=1' : '';
        return srv(`/api/admin-chat/rooms/${key}?after=${after}${read}`).then((j) => {
            if (g !== C.gen || f !== C.fseq || C.key !== key) return;
            if (!j || !Array.isArray(j.messages)) { C.roomErr = '서버 답의 모양이 대화방이 아닙니다'; return; }
            const old = C.room ? C.room.messages : [], seen = new Set(old.map((m) => m.seq));
            C.room = Object.assign({}, j, { messages: [...old, ...j.messages.filter((m) => !seen.has(m.seq))].sort((a, b) => a.seq - b.seq) }); C.roomErr = '';
        }, (e) => { if (g !== C.gen || f !== C.fseq || C.key !== key) return; if (loginAgain(e)) return Promise.reject(e); C.roomErr = e.status === 404 ? '대화방이 없습니다(지워졌을 수 있습니다)' : e.message; })
            .then(() => { if (adm.shown === 'room' && C.key === key && !$('s-adm').hidden) { const atEnd = scrollY + innerHeight >= document.body.scrollHeight - 80, n = msgs.childElementCount; paint(); if (atEnd && msgs.childElementCount !== n) scrollTo(0, document.body.scrollHeight); } }, () => {});
    };
    // [보내기] — 글만(사진은 관리자 센터). 보낸 그 순간의 글 · 알림 켜짐으로 결과를 적는다. 거절(4xx)이면 「보내지 못했습니다」 · 5xx·답 없음이면 「나갔는지 모릅니다」
    //   (서버가 글을 저장한 뒤 알림에서 멈췄을 수 있다) — 둘 다 쓰던 글은 남기고 대화를 새로 받는다. 끝난 뒤에는 지금 떠 있는 화면의 칸을 다시 찾아 맞춘다(그 사이 나갔다 왔을 수 있다).
    async function sendReply() {
        const body = D.text.trim(), wantPush = D.push; if (!body || D.busy || !C.room) return;
        const f = new FormData(); f.append('text', body); f.append('sendPush', wantPush ? 'true' : 'false');
        D.busy = true; D.last = null; chatSync(key);
        try {
            const j = await srv(`/api/admin-chat/rooms/${key}/messages`, f);
            if (!j || !j.success) throw Object.assign(new Error((j && j.error) || '서버가 성공이라고 답하지 않았습니다'), { status: 0 });
            if (D.text.trim() === body) D.text = '';   // 보내는 동안 새로 쓴 글은 지우지 않는다
            // 0대 = 알림을 받는 휴대폰이 없거나 푸시 서버 오류(서버 sendUserPush 는 둘 다 0 — 관리자 센터 문구와 같다) → 노랑
            D.last = !wantPush ? { ok: true, text: '보냈습니다 · 알림 없이' } : j.pushed > 0 ? { ok: true, text: `보냈습니다 · 사용자 휴대폰 ${j.pushed}대에 알림` } : { warn: true, text: '글은 보냈습니다 · 사용자 휴대폰 알림은 0대(알림 구독이 없거나 푸시 서버 오류)' };
        } catch (e) {
            if (e.login) { D.last = { bad: true, text: '로그인이 풀려 보내지 않았습니다. 다시 로그인한 뒤 보내 주세요.' }; D.busy = false; loginAgain(e); return; }
            const refused = e.status >= 400 && e.status < 500;
            D.last = refused ? { bad: true, text: '보내지 못했습니다 — ' + e.message } : { warn: true, text: `나갔는지 모릅니다 — ${e.message}. 아래 대화에 내 글이 보이면 나간 것입니다.` };
        } finally { D.busy = false; }
        if (adm.shown === 'room' && C.key === key) { chatSync(key, true); fetchRoom(); }
    }
    // [대화 끝내기] — 한 번 묻는다(관리자 센터와 같다 — 끝내면 「답장 필요」에서 빠진다). 사용자 쪽은 막히지 않고 다시 쓰면 다시 열린다. 끝낸 뒤 서버에서 다시 받는다.
    async function closeRoom() {
        const ok = await askSheet({ title: '이 대화를 끝낼까요?', sub: '「답장 필요」 목록에서 빠집니다. 사용자가 다시 쓰면 다시 열립니다.', boxes: [], go: '대화 끝내기' });
        if (!ok || C.key !== key) return;
        try { await srv(`/api/admin-chat/rooms/${key}/close`, {}); D.last = { ok: true, text: '대화를 끝냈습니다 · 사용자가 다시 쓰면 다시 열립니다' }; C.rooms = null; }
        catch (e) { if (loginAgain(e)) return; D.last = { bad: true, text: '끝내지 못했습니다 — ' + e.message }; }
        if (adm.shown === 'room' && C.key === key) { chatSync(key); fetchRoom(); }
    }
    send.onclick = sendReply;
    const more = el('p', 'sub', null, [Object.assign(el('button', 'quiet', '사진 보내기 · 차단 · 기기 열쇠 초기화 · 대화방 삭제는 관리자 센터에서 ›'), { type: 'button', onclick: () => openFrame('report.chat') })]);
    box.replaceChildren(head, msgs, el('div', 'card creply', null, [text, el('label', 'ckrow', null, [push, el('span', '', '사용자 휴대폰에 알림 보내기')]), el('div', 'row', null, [send]), note]), more);
    C.gen++; paint(); fetchRoom().then(() => { if (adm.shown === 'room' && C.key === key) scrollTo(0, document.body.scrollHeight); });
    chatPoll('room', fetchRoom);
}
/** 방마다 쓰던 답장 · 알림 켜짐 · 보내는 중 · 결과. 예: chatDraft('aaa…') → { text:'', push:true, busy:false, last:null } @param {string} key @returns {object} [연계] ← drawRoom · chatSync */
function chatDraft(key) { return adm.chat.drafts[key] || (adm.chat.drafts[key] = { text: '', push: true, busy: false, last: null }); }
/**
 * 지금 떠 있는 대화방 화면의 답장 칸 · 단추 · 알림 칸 · 결과 줄을 그 방의 기억(chatDraft)에 맞춘다 — 요소를 매번 새로 찾는다(보내는 도중 나갔다 오면 화면이 새로 그려져 있다).
 * @param {string} key @param {boolean} [setText] 답장 칸 글도 기억대로(보낸 뒤 비울 때) [연계] ← drawRoom(paint · 입력 · 보내기 · 끝내기)
 */
function chatSync(key, setText) {
    if (adm.shown !== 'room' || adm.chat.key !== key) return;
    const D = chatDraft(key), t = $('adm-reply'), b = $('adm-send'), p = $('adm-push'), n = $('adm-note'); if (!t || !b) return;
    if (setText) t.value = D.text;
    b.disabled = D.busy || !D.text.trim() || !adm.chat.room; b.textContent = D.busy ? '보내는 중…' : '보내기';
    if (p) p.disabled = D.busy;   // 보내는 동안 알림 켜짐을 바꾸지 못하게(결과 문구가 거꾸로 되지 않게 — 별도 검토 5)
    if (n) { n.className = 'sub' + (D.last && D.last.bad ? ' bad' : D.last && D.last.warn ? ' warnt' : ''); n.textContent = D.last ? D.last.text : ''; }
}
