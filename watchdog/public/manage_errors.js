/*
  파일명: watchdog/public/manage_errors.js
  역할  : 관리자 앱 관리 탭의 「수집 오류」 앱 화면 — 관리자 센터 「특보 관리 → 특보 수집 오류」 탭(client/js/admin/admin.js renderErrorListTab)을
          틀로 띄우지 않고 이 앱이 직접 그린다. (C안 3단계 ④ — 사용자 2026-12-16 「C안으로 하자」 · 시안 admin-center-native-1216 의 11)
          한 화면(#m=errors) = AI(Gemini) 키 상태 · 작은 탭 넷(검토 필요 · 재시도 중 · 수집 실패 · dmdw 오류 — 칸마다 건수) · 고른 칸의 목록.
          30초마다 새로 받는다(관리자 센터와 같다). 칸마다 따로 받는다 — 한 칸을 못 받으면 그 칸만 「받지 못함(없다는 뜻이 아님)」이고 건수는 「?」다.
          할 수 있는 일 = 검토 필요 [확인] · [전체 확인] / 재시도 중 [원문 보기] · [대기열에서 빼기] / 수집 실패 [기록 모두 지우기] / dmdw [확인] · [지우기] · [모두 지우기].
          지우기 · 빼기 · 전체 확인은 한 번 더 묻는다. 수집 실패를 한 건씩 지우는 단추는 두지 않는다 — 서버에 한 건 지우는 주소가 없어
          관리자 센터는 「전체를 받아 → 모두 지우고 → 나머지를 한 건씩 다시 넣는」 방식이라, 그 사이 새로 생긴 실패 기록이 사라질 수 있다.
  [연계]
   - 서버 API(local_server/routes/admin.js — 관리자 열쇠 X-Admin-Token) :
       GET /api/admin/review-needed/pending · POST …/acknowledge {reportId} · POST …/acknowledge-all
       GET /api/admin/pending-retries · GET …/:reportId/raw · DELETE …/:reportId
       GET /api/admin/collect-failures · DELETE /api/admin/collect-failures
       GET /api/admin/dmdw-errors · POST …/:id/acknowledge · DELETE …/:id · DELETE /api/admin/dmdw-errors
       GET /api/admin/gemini-status
   - 같은 일을 하는 관리자 센터 화면 : client/js/admin/admin.js(renderErrorListTab · renderGeminiKeysBadge · _render*Html · acknowledgeReviewItem · removePendingRetry · …DmdwError)
   - 쓰는 것 : manage_screens.js(srv · loginAgain · adm · NATIVE) · index.html 전역($ · el · card · clock · openFrame · askSheet)
   - 나를 부르는 곳 : manage_screens.js drawNative(NATIVE.errors) · 관리 탭 「자주 하는 일 · 수집 오류」(data-m)
  [로드 순서] index.html 에서 manage_bulletin.js 다음 · 본 스크립트 앞(함수 선언과 NATIVE 등록만 — 바로 돌지 않는다)
  [설계 문서] watchdog/DESIGN.md 「관리자 센터를 앱 화면으로 — C안 3단계 ④ 수집 오류」
*/
'use strict';

// tab = 고른 작은 탭 · d = 칸마다 마지막으로 받은 것(null = 아직 못 받음) · e = 칸마다 이번에 못 받은 까닭('' = 받음) · at = 마지막으로 받은 때(ms)
// busy = 서버에 처리를 보내는 중인 일 이름('' = 없음 — 그동안 처리 단추를 모두 잠근다) · note/tone = 맨 위 결과 줄
// raw = 재시도 건마다 받은 원문 { text, err, busy } · open = 원문을 펼친 건 · gen = 화면을 새로 그릴 때마다 1(늦게 온 옛 답을 버린다) · timer = 다음 받기(하나만)
adm.er = { tab: 'review', d: { review: null, retry: null, fail: null, dmdw: null, gem: null }, e: { review: '', retry: '', fail: '', dmdw: '', gem: '' }, at: 0,
    busy: '', note: '', tone: '', raw: {}, open: {}, gen: 0, timer: 0, seq: 0 };   // seq = 받기 순번 — 늦게 온 옛 받기가 처리 뒤 새 목록을 덮지 않게(별도 검토 3)
NATIVE.errors = { title: '수집 오류', draw: (box) => drawErrors(box) };

const ER_TABS = [['review', '검토 필요'], ['retry', '재시도 중'], ['fail', '수집 실패'], ['dmdw', 'dmdw 오류']];
const ER_LIMIT = 100;   // 한 칸에 받는 건수(서버 한도 200). 더 있으면 「앞 100건만」이라고 적는다
const ER_DMDW = { recovered: ['ok', '다시 됨'], login_fail_credential: ['bad', '로그인 실패(계정)'], login_fail_network: ['warn', '로그인 실패(연결)'] };

/** 시각(ISO 또는 ms)을 한국 시각 글로(오늘이면 HH:MM, 아니면 M/D HH:MM). 없거나 못 읽으면 '—'. 예: erAt('2026-12-16T05:10:00Z') → '14:10' @param {*} v @returns {string} */
function erAt(v) { const ms = typeof v === 'number' ? v : Date.parse(v || ''); return Number.isFinite(ms) ? clock(ms, Date.now()) : '—'; }
/** 지난 시간(ms)을 글로. 예: erDur(95 * 60000) → '1시간 35분' · erDur(null) → '—' @param {number} ms @returns {string} */
function erDur(ms) { if (!Number.isFinite(ms) || ms < 0) return '—'; const m = Math.floor(ms / 60000); return m < 60 ? m + '분' : Math.floor(m / 60) + '시간' + (m % 60 ? ' ' + (m % 60) + '분' : ''); }

/**
 * 목록 칸 하나의 답을 { items, total } 로. 페이지 꼴({data, pagination})과 옛 꼴(배열) 둘 다 받는다. 그 밖의 꼴이면 오류(「없음」으로 보이지 않게).
 * 예: erList({ data:[a], pagination:{ total: 3 } }) → { items:[a], total:3 } · erList([a, b]) → { items:[a,b], total:2 } · erList({}) → throw
 * @param {*} j @param {boolean} [unack] 옛 꼴일 때 확인 안 된 것만(검토 필요) @returns {{items:object[], total:number}}
 */
function erList(j, unack) {
    if (j && Array.isArray(j.data) && j.pagination) return { items: j.data, total: Number.isFinite(j.pagination.total) ? j.pagination.total : j.data.length };
    if (Array.isArray(j)) { const a = unack ? j.filter((x) => x && !x.acknowledged) : j; return { items: a, total: a.length }; }
    throw new Error('서버가 목록이 아닌 답을 보냈습니다');
}

/**
 * 다섯 가지를 한꺼번에(칸마다 따로) 받는다. 받은 칸은 d 를 바꾸고, 못 받은 칸은 e 에 까닭만 남긴다(전에 받은 것은 그대로 — 화면에 「HH:MM 것」이라고 적는다).
 * 받는 사이 더 새 받기가 출발했으면 이 답은 버린다(마지막 순번의 답만 쓴다).
 * @returns {Promise<boolean|null>} 받아 넣음 true · 더 새 받기가 있어 버림 null · 로그인이 풀려 로그인 칸으로 갔으면(또는 열쇠가 없으면) false
 * [연계] ← drawErrors(처음 · 30초 · 새로 고침) · erDo(처리 뒤) · erFresh([모두 …] 묻기 전)
 */
async function erLoad() {
    const K = adm.er, q = `?page=1&limit=${ER_LIMIT}`, my = ++K.seq;
    if (!localStorage.getItem(ADM_TOKEN)) return false;   // 로그인 칸이 떠 있다 — 부르면 401 로 로그인 칸을 다시 그려 치던 비밀번호가 지워진다(별도 검토 8e)
    const jobs = [['review', () => srv('/api/admin/review-needed/pending' + q).then((j) => erList(j, true))],
        ['retry', () => srv('/api/admin/pending-retries' + q).then((j) => erList(j))],
        ['fail', () => srv('/api/admin/collect-failures' + q).then((j) => erList(j))],
        ['dmdw', () => srv('/api/admin/dmdw-errors').then((j) => { if (!Array.isArray(j)) throw new Error('서버가 목록이 아닌 답을 보냈습니다'); return { items: j, total: j.length }; })],
        ['gem', () => srv('/api/admin/gemini-status').then((j) => { if (!j || !Array.isArray(j.keys)) throw new Error('서버가 알 수 없는 답을 보냈습니다'); return j; })]];
    const got = await Promise.allSettled(jobs.map(([, f]) => f()));
    if (got.some((r) => r.status === 'rejected' && r.reason && r.reason.login)) { loginAgain(got.find((r) => r.reason && r.reason.login).reason); return false; }
    if (my !== K.seq) return null;
    got.forEach((r, i) => { const k = jobs[i][0]; if (r.status === 'fulfilled') { K.d[k] = r.value; K.e[k] = ''; } else K.e[k] = (r.reason && r.reason.message) || '알 수 없는 오류'; });
    K.at = Date.now();
    return true;
}

/** 칸의 건수 글. 못 받았으면 '?'(0 과 다르다). dmdw 는 확인 안 된 것만 센다. 예: erCount('fail') → '2' · 받지 못함 → '?' @param {string} k @returns {string} */
function erCount(k) {
    const x = adm.er.d[k]; if (!x || adm.er.e[k]) return '?';
    return String(k === 'dmdw' ? x.items.filter((e) => e && !e.acknowledged).length : x.total);
}

/**
 * 서버에 처리를 보낸다(한 번에 하나 — 그동안 처리 단추를 잠근다). 끝나면 결과를 맨 위 줄에 적고 목록을 새로 받는다.
 * 서버가 거절했는지(답이 옴) · 답을 못 받았는지(처리됐는지 모름)를 갈라 적는다.
 * 예: erDo(box, 'ack:K1', '확인했습니다', () => srv('/api/admin/review-needed/acknowledge', { reportId: 'K1' }))
 * @param {HTMLElement} box @param {string} name 일 이름 @param {string} ok 됐을 때 글 @param {Function} fn 서버 부르기(Promise) [연계] ← 처리 단추마다
 */
async function erDo(box, name, ok, fn) {
    const K = adm.er; if (K.busy) return;
    K.busy = name; K.note = '보내는 중…'; K.tone = ''; erPaint(box);
    try {
        const j = await fn();
        if (j && j.success === false) { K.note = '처리되지 않았습니다 — ' + (j.message || j.error || '서버가 받지 않았습니다'); K.tone = 'bad'; }
        else { K.note = ok; K.tone = 'ok'; }
    } catch (e) {
        if (loginAgain(e)) { K.busy = ''; K.note = '로그인이 풀려 처리되지 않았습니다 — 다시 들어간 뒤 한 번 더 눌러 주세요.'; K.tone = 'bad'; return; }   // 「보내는 중…」이 남지 않게(별도 검토 5)
        K.note = e.status ? `처리되지 않았습니다 — ${e.message}` : `답을 받지 못했습니다(${e.message}) — 처리됐는지 모릅니다. 목록을 새로 받아 확인해 주세요.`;
        K.tone = e.status ? 'bad' : 'warn';
    }
    K.busy = '';
    if (adm.shown !== 'errors') return;
    const gen = K.gen; if (!(await erLoad())) return;
    if (gen === K.gen && adm.shown === 'errors' && !$('s-adm').hidden) erPaint(box);
}

/**
 * [모두 …]를 묻기 전에 목록을 새로 받아 지금 건수를 센다 — 오래된 화면의 숫자로 묻지 않게(별도 검토 4). 못 받았거나 0건이면 null(맨 위 줄에 까닭).
 * ⚠서버의 「모두」 처리는 그 순간 파일 전체에 대해 한다 — 묻는 사이 새로 생긴 건도 함께 처리된다(묻는 창에 적는다).
 * @param {HTMLElement} box @param {string} k 칸 이름 @returns {Promise<number|null>} [연계] ← 검토 필요 [전체 확인] · 수집 실패 [기록 모두 지우기] · dmdw [모두 지우기]
 */
async function erFresh(box, k) {
    const K = adm.er; if (K.busy) return null;
    K.busy = 'fresh:' + k; K.note = '지금 건수를 확인하는 중…'; K.tone = ''; erPaint(box);
    const r = await erLoad(); K.busy = '';
    if (r === false) return null;
    if (adm.shown !== 'errors' || $('s-adm').hidden) return null;
    const x = K.d[k], n = !x || K.e[k] ? null : k === 'dmdw' ? x.items.length : x.total;
    K.note = n == null ? '지금 목록을 받지 못해 처리하지 않았습니다 — ' + (K.e[k] || '알 수 없는 오류') : n === 0 ? '지금은 처리할 건이 없습니다.' : '';
    K.tone = n ? '' : 'bad'; erPaint(box);
    return n || null;
}

/** 처리 단추 하나. 다른 일을 보내는 중이면 잠근다. @param {string} text @param {string} cls @param {Function} fn @returns {HTMLButtonElement} */
function erBtn(text, cls, fn) { const b = Object.assign(el('button', cls, text), { type: 'button', onclick: fn }); b.disabled = !!adm.er.busy; return b; }

/**
 * 수집 오류 화면. 처음 열 때 다섯 가지를 받고, 30초마다 새로 받는다(화면을 떠났거나 숨었으면 멈춘다 · 앱이 뒤에 있으면 그 차례는 건너뛴다).
 * @param {HTMLElement} box [연계] ← drawNative / → erLoad · erPaint
 */
function drawErrors(box) {
    const K = adm.er; box.dataset.wait = ''; K.gen++; const gen = K.gen;
    erPaint(box);
    const once = async () => {
        const r = await erLoad(); if (r === false) return;
        if (gen !== K.gen || adm.shown !== 'errors' || $('s-adm').hidden) return;
        if (r) erPaint(box);   // null = 그 사이 더 새 받기(처리 뒤 받기)가 그린다
        next();
    };
    const next = () => {
        clearTimeout(K.timer);
        K.timer = setTimeout(function tick() {
            if (gen !== K.gen || adm.shown !== 'errors' || $('s-adm').hidden || $('app').hidden) return;
            if (document.visibilityState !== 'visible' || !$('ask').hidden) { K.timer = setTimeout(tick, 5000); return; }   // 묻는 창이 떠 있으면 그 뒤로 미룬다(처리 중이어도 읽기는 돈다 — 답 없는 처리 하나에 화면이 굳지 않게)
            once();
        }, 30000);
    };
    once();
}

/**
 * 화면을 그린다(받은 것으로만 — 서버를 부르지 않는다). [연계] ← drawErrors · erDo · 작은 탭 · 원문 펼치기
 * @param {HTMLElement} box
 */
function erPaint(box) {
    const K = adm.er, D = K.d;
    const note = el('p', 'card clmsg' + (K.tone ? ' er' + K.tone : ''), K.note); note.hidden = !K.note;
    const refresh = Object.assign(el('button', 'quiet', '새로 고침'), { type: 'button', onclick: () => { K.note = ''; drawErrors(box); } });   // 읽기라 처리 중에도 누를 수 있다(별도 검토 6)
    const head = el('div', 'between', null, [el('p', 'sub', K.at ? `${erAt(K.at)} 받음 · 30초마다 새로 받음` : '받는 중…'), refresh]);
    const more = Object.assign(el('button', 'quiet', '관리자 센터 「특보 수집 오류」 화면에서 ›'), { type: 'button', onclick: () => openFrame('alert.error-list') });
    if (!K.at) { box.replaceChildren(head, card('', [el('p', 'sub', '불러오는 중…')]), more); return; }

    // AI(Gemini) 키 — 쉬는 중이면 AI 해석이 늦어져 「재시도 중」이 쌓인다
    const g = D.gem, gl = [];
    if (!g) gl.push(el('p', 'sub bad', 'AI 키 상태를 받지 못했습니다 — ' + K.e.gem));
    else {
        if (K.e.gem) gl.push(el('p', 'sub bad', `새로 받지 못했습니다(${K.e.gem}) — 아래는 마지막으로 받은 것입니다`));
        if (!g.keys.length) gl.push(el('p', 'sub bad', 'AI(Gemini) 키가 하나도 없습니다 — 통보문을 AI 로 읽지 못합니다'));
        gl.push(el('div', 'blchips', null, g.keys.map((k) => el('span', 'pill ' + (k.onCooldown ? 'warn' : ''), `${k.label || '키'} · ` + (k.onCooldown ? `쉬는 중 ${Math.ceil((k.remainingMs || 0) / 60000)}분 남음` : '정상')))));
    }
    const gem = el('div', 'card ergem', null, [el('b', '', 'AI(Gemini) 키'), ...gl]);

    const allOk = ER_TABS.every(([k]) => D[k] && !K.e[k] && erCount(k) === '0');
    const tabs = el('div', 'chips', null, ER_TABS.map(([k, name]) => {
        const n = erCount(k), b = el('button', '', `${name} ${n}`); b.type = 'button'; b.setAttribute('aria-pressed', String(K.tab === k));
        if (n !== '0' && n !== '?') b.classList.add('has'); b.onclick = () => { K.tab = k; erPaint(box); }; return b;
    }));
    box.replaceChildren(note, head, gem, ...(allOk ? [el('p', 'card okc', '모든 칸 0건 — 지금 처리할 수집 오류가 없습니다')] : []), tabs, ...erSection(box, K.tab), more);
}

/**
 * 고른 칸의 목록. 못 받았으면 「받지 못함 · 없다는 뜻이 아닙니다」. 전에 받은 것이 있으면 그것을 보이되 「HH:MM 것」이라고 적는다.
 * @param {HTMLElement} box @param {string} k 칸 이름 @returns {HTMLElement[]} [연계] ← erPaint / → erReview · erRetry · erFail · erDmdw
 */
function erSection(box, k) {
    const K = adm.er, x = K.d[k], name = ER_TABS.find((t) => t[0] === k)[1];
    if (!x) return [card('', [el('p', 'big', name + ' 목록을 받지 못했습니다'), el('p', 'sub', K.e[k]), el('p', 'sub', '없다는 뜻이 아닙니다.'), el('div', 'row', null, [erBtn('다시 받기', 'main', () => drawErrors(box))])])];
    const out = [];
    if (K.e[k]) out.push(el('p', 'card blbad', `⚠ ${name} 목록을 새로 받지 못했습니다(${K.e[k]}) — 아래는 그 전에 받은 것입니다.`));
    if (x.total > x.items.length && k !== 'dmdw') out.push(el('p', 'sub', `모두 ${x.total}건 가운데 앞 ${x.items.length}건만 보입니다 — 나머지는 관리자 센터에서 보세요.`));
    return out.concat(k === 'review' ? erReview(box, x) : k === 'retry' ? erRetry(box, x) : k === 'fail' ? erFail(box, x) : erDmdw(box, x));
}

/** 검토 필요 — AI 가 스스로 정하지 못해 사람이 봐야 하는 통보문. [확인]하면 목록과 1시간마다 오는 「미확인 항목 알림」에서 빠진다. @returns {HTMLElement[]} */
function erReview(box, x) {
    const n = x.total, rows = x.items.map((r) => {
        const id = String(r.reportId || '');
        return el('div', 'card ercard warnc', null, [el('div', 'between', null, [el('b', '', r.title || id), el('span', 'pill warn', '검토 필요')]),
            el('p', 'erref', r.referenceText || '(까닭이 적혀 있지 않습니다)'), el('p', 'sub', `${erAt(r.detectedAt)} 감지 · ${id}`),
            el('div', 'row', null, [erBtn('확인', 'main', () => erDo(box, 'ack:' + id, `확인했습니다 — ${r.title || id}`, () => srv('/api/admin/review-needed/acknowledge', { reportId: id })))])]);
    });
    const all = n && !adm.er.e.review ? erBtn('전체 확인', 'quiet', async () => {
        const m = await erFresh(box, 'review'); if (!m) return;
        if (!(await askSheet({ title: `검토 필요 ${m}건을 모두 확인할까요?`, sub: '확인한 건은 이 목록과 1시간마다 오는 「미확인 항목 알림」에서 빠집니다.',
            boxes: [{ tone: 'warn', head: '하나씩 읽어 보셨을 때만 누르세요', lines: ['확인은 되돌리는 단추가 없습니다(기록은 서버에 남습니다).', '화면에 안 보이는 건과, 묻는 사이 새로 생긴 건도 함께 확인됩니다.'] }], go: `모두 확인` }))) return;
        erDo(box, 'ackall', '검토 필요를 모두 확인했습니다', () => srv('/api/admin/review-needed/acknowledge-all', {}));
    }) : null;
    return [el('div', 'between clhead', null, [el('h3', '', `검토 필요 ${n}건`), ...(all ? [all] : [])]), el('p', 'sub', 'AI 가 스스로 정하지 못한 통보문입니다. 읽어 보고 [확인]을 누르면 목록과 1시간마다 오는 알림에서 빠집니다.'),
        ...(rows.length ? rows : [card('', [el('p', 'sub', '검토할 통보문이 없습니다.')])])];
}

/**
 * 재시도 중 — AI 가 아직 읽지 못해 서버가 다시 해 보는 통보문. [원문 보기](기상청 원문 — 참고사항은 빼고 온다) · [대기열에서 빼기](한 번 묻는다).
 * @returns {HTMLElement[]} [연계] → GET /api/admin/pending-retries/:id/raw · DELETE /api/admin/pending-retries/:id
 */
function erRetry(box, x) {
    const K = adm.er, rows = x.items.map((p) => {
        const id = String(p.reportId || ''), why = p.reason === 'API_RATE_LIMIT' ? ['bad', 'AI 사용 한도 초과'] : ['warn', '빈 통보문으로 읽힘'];
        const raw = K.raw[id] || {}, open = !!K.open[id];
        const toggle = Object.assign(el('button', 'quiet', open ? '원문 접기' : '원문 보기'), { type: 'button', onclick: async () => {
            K.open[id] = !open; if (!K.open[id] || raw.text != null || raw.busy) { erPaint(box); return; }
            K.raw[id] = { busy: true }; erPaint(box); const gen = K.gen;
            try { const j = await srv('/api/admin/pending-retries/' + encodeURIComponent(id) + '/raw'); K.raw[id] = { text: (j && typeof j.rawText === 'string') ? j.rawText : '' }; }
            catch (e) { if (e.login) { delete K.raw[id]; K.open[id] = false; } if (loginAgain(e)) return; K.raw[id] = { err: e.message }; }   // 로그인이 풀리면 「받는 중」을 남기지 않는다(별도 검토 1)
            if (gen === K.gen && adm.shown === 'errors' && !$('s-adm').hidden && localStorage.getItem(ADM_TOKEN)) erPaint(box);   // 로그인 칸 · 새로 연 화면을 덮지 않는다(별도 검토 2)
        } });
        const drop = erBtn('대기열에서 빼기', 'risk', async () => {
            if (!(await askSheet({ title: '재시도 대기열에서 뺄까요?', sub: p.title || id,
                boxes: [{ tone: 'warn', head: '이 통보문은 다시 자동으로 읽지 않습니다', lines: ['AI 자동 재시도가 멈춥니다.', '이 건의 관리자 알림도 더 오지 않습니다.', '이미 다른 방법으로 반영하셨을 때만 빼세요.'] }], go: '대기열에서 빼기' }))) return;
            erDo(box, 'drop:' + id, `대기열에서 뺐습니다 — ${p.title || id}`, () => srv('/api/admin/pending-retries/' + encodeURIComponent(id), null, 'DELETE'));
        });
        const kids = [el('div', 'between', null, [el('b', '', p.title || id), el('span', 'pill ' + why[0], why[1])]),
            el('p', 'sub', `${erAt(p.firstSeen)} 처음 봄 · ${erDur(p.elapsedMs)} 지남 · 다시 해 본 ${Number(p.retryCount) || 0}번`), el('div', 'row', null, [toggle, drop])];
        if (open) kids.push(el('pre', 'erraw', raw.busy ? '원문을 받는 중…' : raw.err ? '원문을 받지 못했습니다 — ' + raw.err : raw.text && raw.text.trim() ? raw.text : '(원문이 비어 있습니다)'));
        return el('div', 'card ercard', null, kids);
    });
    return [el('div', 'between clhead', null, [el('h3', '', `재시도 중 ${x.total}건`)]), el('p', 'sub', 'AI 사용 한도 초과나 빈 통보문 때문에 아직 반영하지 못해 서버가 다시 해 보는 통보문입니다(오래 끝나지 않으면 「검토 필요」로 옮겨집니다).'),
        ...(rows.length ? rows : [card('', [el('p', 'sub', '다시 해 보는 통보문이 없습니다.')])])];
}

/** 수집 실패 — 여러 번 해 봐도 읽지 못한 통보문 기록. 한 건씩 지우는 단추는 없다(파일 머리 설명). [기록 모두 지우기]는 한 번 묻는다. @returns {HTMLElement[]} */
function erFail(box, x) {
    const n = x.total, rows = x.items.map((f) => el('div', 'card ercard badc', null, [el('div', 'between', null, [el('b', '', f.title || f.reportId || ''), el('span', 'pill bad', '실패')]),
        ...(f.error ? [el('p', 'erref', String(f.error))] : []), el('p', 'sub', `${erAt(f.failedAt)} · ${f.retriesUsed != null ? f.retriesUsed + '번 해 봄' : '해 본 수 모름'} · ${f.reportId || ''}`)]));
    const clear = n && !adm.er.e.fail ? erBtn('기록 모두 지우기', 'risk', async () => {
        const m = await erFresh(box, 'fail'); if (!m) return;
        if (!(await askSheet({ title: `수집 실패 기록 ${m}건을 모두 지울까요?`, sub: '지우면 1시간마다 오는 「미확인 항목 알림」에서도 빠집니다.',
            boxes: [{ tone: 'bad', head: '지운 기록은 되살릴 수 없습니다', lines: ['통보문을 다시 읽어 오지는 않습니다 — 기록만 지웁니다.', '화면에 안 보이는 기록과, 묻는 사이 새로 생긴 기록도 함께 지워집니다.'] }], go: '모두 지우기' }))) return;
        erDo(box, 'failall', '수집 실패 기록을 모두 지웠습니다', () => srv('/api/admin/collect-failures', null, 'DELETE'));
    }) : null;
    return [el('div', 'between clhead', null, [el('h3', '', `수집 실패 ${n}건`), ...(clear ? [clear] : [])]), el('p', 'sub', '여러 번 해 봐도 읽지 못한 통보문입니다. 한 건씩 지우는 단추는 두지 않았습니다 — 그 사이 새로 생긴 기록까지 지워질 수 있어서입니다.'),
        ...(rows.length ? rows : [card('', [el('p', 'sub', '수집 실패 기록이 없습니다.')])])];
}

/** dmdw 오류 — 방재기상플랫폼(dmdw) 자식 해역 수집기의 로그인 실패 · 다시 됨 기록. 확인 안 된 것은 진하게, 확인한 것은 흐리게. @returns {HTMLElement[]} */
function erDmdw(box, x) {
    const rows = x.items.map((e) => {
        const id = String(e.id || ''), t = ER_DMDW[e.type] || ['wait', e.type || '기타'], ack = !!e.acknowledged;
        const btns = [...(ack ? [] : [erBtn('확인', 'main', () => erDo(box, 'dack:' + id, '확인했습니다', () => srv('/api/admin/dmdw-errors/' + encodeURIComponent(id) + '/acknowledge', {})))]),
            erBtn('지우기', 'risk', async () => {
                if (!(await askSheet({ title: '이 dmdw 기록을 지울까요?', sub: e.title || id, boxes: [{ tone: 'bad', head: '지운 기록은 되살릴 수 없습니다', lines: [] }], go: '지우기' }))) return;
                erDo(box, 'ddel:' + id, '지웠습니다', () => srv('/api/admin/dmdw-errors/' + encodeURIComponent(id), null, 'DELETE'));
            })];
        return el('div', 'card ercard' + (ack ? ' dim' : t[0] === 'bad' ? ' badc' : t[0] === 'warn' ? ' warnc' : ''), null, [el('div', 'between', null, [el('b', '', e.title || id), el('span', 'pill ' + t[0], t[1])]),
            ...(e.body ? [el('p', 'erref', String(e.body))] : []), ...(e.detail ? [el('p', 'sub', String(e.detail))] : []),
            el('p', 'sub', `${erAt(e.detectedAt)}` + (ack ? ` · ${e.acknowledgedReason === 'auto-recovered' ? '다시 되어 저절로 확인됨' : '확인함'} ${e.acknowledgedAt ? erAt(e.acknowledgedAt) : ''}` : ' · 확인 안 함')),
            el('div', 'row', null, btns)]);
    });
    const n = x.items.length, clear = n && !adm.er.e.dmdw ? erBtn('모두 지우기', 'risk', async () => {
        const m = await erFresh(box, 'dmdw'); if (!m) return;
        if (!(await askSheet({ title: `dmdw 기록 ${m}건을 모두 지울까요?`, sub: '확인한 것과 안 한 것 모두 지워집니다.', boxes: [{ tone: 'bad', head: '지운 기록은 되살릴 수 없습니다', lines: ['묻는 사이 새로 생긴 기록도 함께 지워집니다.'] }], go: '모두 지우기' }))) return;
        erDo(box, 'dall', 'dmdw 기록을 모두 지웠습니다', () => srv('/api/admin/dmdw-errors', null, 'DELETE'));
    }) : null;
    return [el('div', 'between clhead', null, [el('h3', '', `dmdw 오류 · 확인 안 함 ${erCount('dmdw')}건`), ...(clear ? [clear] : [])]), el('p', 'sub', '방재기상플랫폼(dmdw) 자식 해역 수집기의 로그인 실패와 다시 된 기록입니다. 최신순.'),
        ...(rows.length ? rows : [card('', [el('p', 'sub', 'dmdw 오류 기록이 없습니다.')])])];
}
