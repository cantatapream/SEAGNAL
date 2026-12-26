/*
  파일명: watchdog/public/manage_claude.js
  역할  : 관리자 앱 관리 탭의 「클로드 작업」 앱 화면 — 관리자 센터 「클로드」 탭(client/js/admin/admin_claude_relay.js)을 틀로 띄우지 않고 이 앱이 직접 그린다.
          (C안 3단계 ② — 사용자 2026-12-16 「C안으로 하자」 · 시안 admin-center-native-1216 의 07)
          첫 화면(#m=claude) = 연결 한 줄 · 정하실 것(보기 단추 · 글로 답하기) · 대화 / 예약 작업 / 보고함.
          대화방(#m=croom.<번호> · 새 대화는 #m=croom.new) = 나 · 클로드 · 진행 줄 · 그 방의 정하실 것 · [다시 보내기] · [보관]/[다시 열기] · 글 쓰는 칸.
          연결 켜고 끄기(창구)는 관리자 센터 화면으로 넘긴다(드물게 하고, 시험 세션을 깨우는 일이라).
  [연계]
   - 서버 API : GET /api/admin/claude-relay/state · GET …/rooms/:id · GET …/tasks/:id · POST …/ask · …/rooms/:id/retry · …/rooms/:id/close · …/decisions/:id/answer
                (local_server/routes/claude_relay.js · services/claude_relay.js — 관리자 열쇠 X-Admin-Token)
   - 쓰는 것 : manage_screens.js(srv · loginAgain · adm · NATIVE 에 두 화면을 더한다) · index.html 전역($ · el · card · go · openFrame · state)
   - 나를 부르는 곳 : manage_screens.js drawNative(NATIVE.claude · NATIVE.croom) · 관리 탭 「처리할 것 · 클로드 작업」(data-m)
  [로드 순서] index.html 에서 manage_screens.js 바로 다음 · 본 스크립트 앞(함수 선언과 NATIVE 등록만 — 바로 돌지 않는다)
  [설계 문서] watchdog/DESIGN.md 「관리자 센터를 앱 화면으로 — C안 3단계 ② 클로드 작업」
*/
'use strict';

// 화면마다 기억하는 것. sub = 첫 화면 아래 칸(대화 · 예약 작업 · 보고함) · v = 마지막으로 받은 state · room = 지금 연 대화방 번호('new' = 새 대화) · rv = 그 방의 답
//   msg = 맨 위 알림 줄 · drafts = 방마다 쓰다 만 글 · dec = 결정마다 적다 만 답 · busy = 보내는 중인 방(그 방 단추만 잠근다) · task = 펼친 예약 작업 · tv = 그 작업 내용 · run = 펼친 실행
//   gen = 화면을 새로 그릴 때마다 1 — 늦게 온 옛 답을 버린다 · timer = 다음 받기(하나만)
adm.cl = { sub: 'chat', v: null, err: '', room: '', rv: null, rerr: '', msg: '', drafts: {}, dec: {}, busy: {}, task: null, tv: null, run: '', gen: 0, timer: 0 };
NATIVE.claude = { title: '클로드 작업', draw: (box) => drawClaude(box) };
NATIVE.croom = { title: '클로드 대화', draw: (box) => drawClaudeRoom(box) };   // 주소는 #m=croom.<방 번호> — 번호는 adm.cl.room (manage_screens.js nativeSpec 이 읽는다)

const CL_JOB = { firing: ['깨우는 중', 'warn'], fired: ['전달됨 — 시작 대기', 'warn'], unknown: ['전달 여부 확인 중', 'warn'], working: ['작업 중', 'up'] };
const CL_STAGE = { start: ['시작', 'up'], progress: ['진행', 'wait'], done: ['끝', ''], failed: ['실패', 'bad'] };
// 글을 보냈는데 세션을 바로 깨우지 못한 까닭(서버 fire.why) — 관리자 센터 WHY 와 같은 말
const CL_WHY = {
    no_config: '세션 연결이 아직 없어(또는 연결 시험 중이라) 글만 저장했습니다 — 연결을 확인해 주세요.',
    not_prod: '운영 서버가 아니라 세션을 깨우지 않았습니다(글은 저장했습니다).',
    rate: '한 시간에 세션을 깨울 수 있는 횟수(20번)를 다 썼습니다 — 잠시 뒤 [다시 보내기]를 눌러 주세요.',
    busy: '세션이 작업 중입니다 — 끝나면 이어서 전달합니다.',
    fire_failed: '세션에 전달하지 못했습니다 — [다시 보내기]를 눌러 주세요.',
    nothing: '보낼 대기 글이 없습니다.',
    dup: '같은 글이 방금 들어가 한 번만 보냈습니다.',
    no_room: '그 물음의 대화방이 지워져 세션에 전달하지 못했습니다.',
};
const CL_MAX = 8000;   // 글자 수(관리자 센터 글 칸 maxlength 와 같다 — 서버 LIMITS.text)

/** 서버가 알려 준 깨우기 결과를 사람 말로. 예: clFired({fired:true}) → '세션에 전달했습니다 — 답이 오면 알림을 보냅니다.' @param {object} f @returns {string} [연계] ← 보내기 · 다시 보내기 · 답하기 */
function clFired(f) { return f && f.fired ? (f.unknown ? '보냈습니다 — 전달됐는지는 세션이 시작하면 알 수 있습니다.' : '세션에 전달했습니다 — 답이 오면 알림을 보냅니다.') : (CL_WHY[f && f.why] || '세션을 깨우지 못했습니다(' + ((f && f.why) || '까닭 모름') + ').'); }
/** 서버 시각(…+09:00) → 「MM-DD HH:MM」(관리자 센터 hm 과 같다). 없으면 '—'. @param {string} iso @returns {string} */
function clHm(iso) { return iso ? String(iso).slice(5, 16).replace('T', ' ') : '—'; }
/** 글자를 HTML 에 넣을 수 있게. @param {*} v @returns {string} [연계] ← clMd(클로드가 쓴 글을 그릴 때만 innerHTML 을 쓴다 — 그 전에 전부 이것을 거친다) */
function clEsc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }

/** 한 줄 안의 꾸밈 — `코드` · **굵게** · [글](https://주소). 먼저 전부 글자로 바꾼 뒤 이 셋만 되살린다(관리자 센터 mdInline 과 같다). @param {string} s @returns {string} HTML */
function clInline(s) {
    return String(s == null ? '' : s).split(/(`[^`\n]+`)/).map((p) => {
        if (p.length > 2 && p[0] === '`' && p[p.length - 1] === '`') return '<code>' + clEsc(p.slice(1, -1)) + '</code>';
        return clEsc(p).replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>').replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    }).join('');
}
/**
 * 클로드가 쓴 글(마크다운)을 읽기 좋게 — 제목 · 목록 · 코드 · 인용 · 가로줄 · 표(휴대폰 폭이라 한 행을 한 묶음으로). 관리자 센터 md 와 같은 규칙.
 * 글자는 전부 clEsc 를 거친다 — 글에 든 태그 · 스크립트는 글자로만 보인다.
 * 예: clMd('## 결과\n- **푸시**: 맞음') → 제목 「결과」 + 목록 줄 @param {string} src @returns {HTMLElement} [연계] ← 대화방 말풍선 · 예약 작업 실행 글
 */
function clMd(src) {
    const L = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n'), out = []; let para = [], i = 0, m;
    const flush = () => { if (para.length) { out.push('<div>' + para.map(clInline).join('<br>') + '</div>'); para = []; } };
    const cells = (line) => { let t = line.trim(); if (t[0] === '|') t = t.slice(1); if (/[^\\]\|$/.test(t) || t === '|') t = t.slice(0, -1); return t.replace(/\\\|/g, '\u0001').split('|').map((c) => c.replace(/\u0001/g, '|').trim()); };
    const isRow = (x) => x != null && /^\s*\|/.test(x), isSep = (x) => x != null && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(x) && x.includes('|');
    const isItem = (x) => /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/.exec(x || ''), isRule = (x) => /^\s*([-*_])(\s*\1){2,}\s*$/.test(x);
    while (i < L.length) {
        const x = L[i];
        if (/^\s*```/.test(x)) { flush(); const code = []; i++; while (i < L.length && !/^\s*```/.test(L[i])) code.push(L[i++]); i++; out.push('<pre>' + clEsc(code.join('\n')) + '</pre>'); }
        else if ((m = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(x))) { flush(); i++; out.push('<div class="mdh">' + clInline(m[2]) + '</div>'); }
        else if (isRow(x) && isSep(L[i + 1])) {
            flush(); const head = cells(x), rows = []; i += 2; while (i < L.length && isRow(L[i])) rows.push(cells(L[i++]));
            out.push(rows.map((r) => '<div class="mdrow"><b>' + (r[0] ? clInline(r[0]) : '—') + '</b>' + head.slice(1).map((h, k) => (r[k + 1] == null ? '' : '<div class="mdkv"><span>' + clInline(h) + '</span><span>' + (r[k + 1] ? clInline(r[k + 1]) : '—') + '</span></div>')).join('') + '</div>').join(''));
        } else if (isRule(x)) { flush(); i++; out.push('<hr>'); }
        else if ((m = /^\s*>\s?(.*)$/.exec(x))) { flush(); const q = []; while (i < L.length && (m = /^\s*>\s?(.*)$/.exec(L[i]))) { q.push(m[1]); i++; } out.push('<blockquote>' + q.map(clInline).join('<br>') + '</blockquote>'); }
        else if ((m = isItem(x))) {
            flush(); const item = [m[3]], lvl = Math.min(3, Math.floor(m[1].replace(/\t/g, '  ').length / 2)), mark = /\d/.test(m[2]) ? m[2] : '•'; i++;
            while (i < L.length && /^\s+\S/.test(L[i]) && !isItem(L[i]) && !isRow(L[i]) && !/^\s*```/.test(L[i])) item.push(L[i++].trim());
            out.push('<div class="mdli" style="padding-left:' + lvl * 14 + 'px"><span>' + clEsc(mark) + '</span><div>' + item.map(clInline).join('<br>') + '</div></div>');
        } else if (!x.trim()) { flush(); i++; } else { para.push(x); i++; }
    }
    flush();
    const d = el('div', 'md'); d.innerHTML = out.join(''); return d;
}

/**
 * 다음 받기를 건다(하나만). 세션이 도는 중이거나 방금 못 받았으면 5초, 아니면 30초(관리자 센터와 같다). 그 화면을 떠났거나 본 화면이 숨었으면 멈춘다. 앱이 뒤에 있으면 그 차례는 건너뛴다.
 * @param {string} name 'claude' | 'croom' @param {Function} fn 한 번 받기 @param {boolean} fast [연계] ← drawClaude · drawClaudeRoom
 */
function clNext(name, fn, fast) {
    clearTimeout(adm.cl.timer);
    adm.cl.timer = setTimeout(function tick() {
        if (adm.shown !== name || $('s-adm').hidden || $('app').hidden) return;
        if (document.visibilityState !== 'visible') { adm.cl.timer = setTimeout(tick, 5000); return; }
        fn();
    }, fast ? 5000 : 30000);
}
/** 글 칸(input · textarea)에 쓰는 중인가 — 그러면 이번 차례는 다시 그리지 않는다(쓰던 칸이 갈리지 않게). @param {HTMLElement} box @returns {boolean} */
function clTyping(box) { const a = document.activeElement; return !!a && box.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.id !== 'cl-text'; }

/** 맨 위 알림 줄(버튼 결과 · 실패). 빈 글이면 숨긴다. @param {string} t [연계] ← 버튼마다 */
function clSay(t) { adm.cl.msg = t || ''; const n = $('cl-msg'); if (n) { n.textContent = adm.cl.msg; n.hidden = !adm.cl.msg; } }

/**
 * 「정하실 것」 한 건 — 질문 · 배경 · 추천 까닭 · 보기 단추(세션이 추천을 맨 앞에 둔다) · 글로 답하기. 답한 뒤에도 세션이 처리하기 전에는 바꿀 수 있다.
 * @param {object} d 서버 decision @param {boolean} showRoom 대화방 이름을 적나 @param {Function} redraw 답한 뒤 다시 그리기 @returns {HTMLElement} [연계] ← drawClaude · drawClaudeRoom → POST …/decisions/:id/answer
 */
function clDecision(d, showRoom, redraw) {
    const K = adm.cl;
    const answer = async (body) => {
        try { const j = await srv('/api/admin/claude-relay/decisions/' + encodeURIComponent(d.id) + '/answer', body); delete K.dec[d.id]; clSay('답했습니다. ' + (j.fire && j.fire.why === 'busy' ? '세션이 이미 깨워져 있습니다 — 아직 시작 전이면 이 답을 바로 받고, 일하는 중이면 그 세션이 끝난 뒤 다음 세션이 받습니다.' : clFired(j.fire))); }
        catch (e) { if (loginAgain(e)) return; clSay('답하지 못했습니다 — ' + e.message); }
        redraw();
    };
    const opts = (d.options || []).map((o, i) => { const on = d.answer && d.answer.choice === i, b = el('button', 'clopt' + (on ? ' on' : ''), (on ? '✓ ' : '') + (typeof o === 'string' ? o : o.label || '')); b.type = 'button'; b.onclick = () => answer({ choice: i }); return b; });
    const t = el('input'); t.maxLength = 1000; t.placeholder = '보기에 없으면 글로 답하기'; t.value = K.dec[d.id] || ''; t.dataset.dec = d.id; t.oninput = () => { K.dec[d.id] = t.value; };
    const tb = Object.assign(el('button', '', '답하기'), { type: 'button', onclick: () => { const v = (K.dec[d.id] || '').trim(); if (!v) { clSay('답을 적어 주세요.'); return; } answer({ text: v }); } });
    const ans = !d.answer ? null : el('p', 'sub' + (d.unhandled ? ' bad' : ''), `답함(${clHm(d.answer.at)}): ${d.answer.label || d.answer.text || ''} — ` + (d.unhandled ? '세션이 이 답으로는 처리하지 못했습니다. 답을 고치면 다시 전달됩니다.' : '세션이 처리하면 사라집니다. 답은 바꿀 수 있습니다.'));
    const c = el('div', 'card cldec' + (d.unhandled ? ' badc' : d.answer ? '' : ' warnc'), null, [el('b', '', d.title || '(제목 없음)'),
        ...(showRoom && d.room_title ? [el('p', 'sub', `대화방: ${d.room_title} · ${clHm(d.at)}`)] : []), ...(d.background ? [el('p', 'clbg', d.background)] : []), ...(d.why ? [el('p', 'sub', '추천 까닭: ' + d.why)] : []),
        el('div', 'clopts', null, opts), el('div', 'clrow', null, [t, tb]), ...(ans ? [ans] : [])]);
    c.dataset.decision = d.id; return c;
}

/** 연결 한 줄 — 관리자 센터 connHtml 과 같은 판단. 켜고 끄기는 관리자 센터 화면으로. @param {object} v state @returns {HTMLElement} */
function clConn(v) {
    const c = v.connection || {}, pe = v.probe_error; let line, tone = 'ok', bad = '';
    if (!c.prod) { line = '운영 서버가 아니라 세션을 깨우지 않습니다'; tone = 'wait'; }
    else if (c.via === 'own') line = '세션 연결됨 — 전용 창구';
    else if (c.via === 'autorun') line = '세션 연결됨 — 법령 자동 반영 창구를 같이 씀';
    else if (c.channel === 'probing') { line = '연결 시험 중 — 시험 세션이 응답하면 켜집니다(길면 5분)'; tone = 'warn'; }
    else if (c.autorun_ready) { line = '세션 연결 전 — 글을 써도 세션에 전달되지 않습니다'; tone = 'warn'; }
    else { line = '세션 연결 전 — 깨우기 주소가 서버에 없습니다'; tone = 'bad'; }
    if (c.prod && !c.session_key) { tone = 'bad'; line = '세션의 답이 돌아오지 못합니다 — 서버에 세션용 열쇠가 없습니다'; }
    else if (c.last_problem && c.via) { tone = 'warn'; bad = `마지막 깨우기가 잘 안 됐습니다(${clHm(c.last_problem.at)} · ${c.last_problem.error || ''})`; }
    else if (pe && !c.via && c.channel !== 'probing') bad = `마지막 연결 시험이 실패했습니다(${clHm(pe.at)} · ${pe.error || ''})`;
    const more = Object.assign(el('button', 'quiet', '연결 켜고 끄기 · 관리자 센터에서 ›'), { type: 'button', onclick: () => openFrame('claude') });
    return el('div', 'card clconn', null, [el('div', 'between', null, [el('span', 'pill ' + tone, null, [el('i', ''), document.createTextNode(line)]), el('small', 'sub', c.fire_limit ? `깨우기 ${c.fires_last_hour || 0}/${c.fire_limit}` : '')]),
        ...(bad ? [el('p', 'sub warnt', bad)] : []), more]);
}

/**
 * 첫 화면 — 경고 · 연결 · 정하실 것 · 대화/예약 작업/보고함. 30초마다(세션이 도는 중이면 5초) 새로 받는다. 정하실 것 글 칸에 쓰는 중이면 그 차례는 그리지 않는다.
 * 예: 정하실 것 1건 → 노란 테두리 카드 + 보기 단추 · 대화 → 방 목록(누르면 #m=croom.<번호>)
 * @param {HTMLElement} box [연계] ← drawNative / → GET /api/admin/claude-relay/state · …/tasks/:id
 */
function drawClaude(box) {
    const K = adm.cl; box.dataset.wait = ''; K.gen++; const gen = K.gen;
    const fetchState = async () => {
        let v = null, tv = K.tv; const want = K.task;   // 받는 동안 다른 작업을 펼치면 이 답의 작업 내용은 버린다(늦게 온 앞 작업이 뒤 작업 칸에 그려지지 않게 — 별도 검토 4)
        try { v = await srv('/api/admin/claude-relay/state'); if (want) tv = await srv('/api/admin/claude-relay/tasks/' + encodeURIComponent(want)).catch((e) => { if (e.login) throw e; return { error: e.message }; }); K.err = ''; }
        catch (e) { if (gen !== K.gen) return; if (loginAgain(e)) return; K.err = e.message; }
        if (gen !== K.gen || adm.shown !== 'claude') return;
        if (v) { K.v = v; if (K.task === want) K.tv = tv; if (K.task && v.tasks && !v.tasks.list.some((x) => x.id === K.task)) { K.task = null; K.tv = null; } }
        if (!clTyping(box)) paint();
        const fast = !!K.err || !!(K.v && ((K.v.connection || {}).channel === 'probing' || (K.v.rooms || []).some((r) => r.job)));
        clNext('claude', fetchState, fast);
    };
    const paint = () => {
        const v = K.v, msg = el('p', 'card clmsg', K.msg); msg.id = 'cl-msg'; msg.hidden = !K.msg;
        if (!v) { box.replaceChildren(msg, card('', [el('p', 'big', K.err ? '클로드 상태를 받지 못했습니다' : '불러오는 중…'), ...(K.err ? [el('p', 'sub', K.err), el('p', 'sub', '세션이 멈춘 것이 아니라 못 본 것입니다 — 잠시 뒤 다시 받아 봅니다.')] : [])])); return; }
        const warns = [...(K.err ? [`상태를 새로 받지 못했습니다(${K.err}) — 아래는 마지막으로 받은 것입니다.`] : []),
            ...(v.push_fail ? [`알림(푸시)이 나가지 못했습니다(${clHm(v.push_fail.at)} · ${v.push_fail.error}) — 「${v.push_fail.title}」. 답은 대화방에 그대로 있습니다.`] : []),
            ...(v.errors && v.errors.save ? [`서버가 대화 기록을 저장하지 못하고 있습니다(${v.errors.save.error}) — 서버가 다시 시작하면 기록이 사라질 수 있습니다.`] : []),
            ...(v.errors && v.errors.read ? [`서버가 대화 기록 파일을 읽지 못해 빈 상태로 시작했습니다(${v.errors.read.error}).`] : [])].map((t) => el('p', 'card clwarn', '⚠ ' + t));
        const decs = v.decisions || [], open = decs.filter((d) => !d.answer || d.unhandled).length;
        const decBlock = [el('div', 'between clhead', null, [el('h3', '', '정하실 것'), el('span', 'sub', `${open}건` + (open < decs.length ? ` · 답하고 처리 기다리는 것 ${decs.length - open}건` : ''))]),
            ...(decs.length ? decs.map((d) => clDecision(d, true, () => { if (adm.shown === 'claude' && !$('s-adm').hidden) { K.gen++; drawClaude(box); } }))  /* 답이 오기 전에 다른 화면으로 갔으면 그 화면을 덮지 않는다(별도 검토 2) */ : [card('', [el('p', 'sub', '지금 답을 기다리는 것이 없습니다')])])];
        const seg = el('div', 'seg', null, [['chat', '대화'], ['tasks', '예약 작업'], ['reports', '보고함']].map(([k, name]) => { const b = el('button', '', name); b.type = 'button'; b.setAttribute('aria-pressed', String(K.sub === k)); b.onclick = () => { K.sub = k; clSay(''); paint(); }; return b; }));
        box.replaceChildren(msg, ...warns, clConn(v), ...decBlock, seg, ...(K.sub === 'tasks' ? clTasks(v, paint, fetchState) : K.sub === 'reports' ? clReports(v) : clRooms(v)));
    };
    paint(); fetchState();
}

/** 대화 목록 — 열린 방 먼저 · 최근 것부터(서버 순서). [새 대화] · 줄을 누르면 그 방. @param {object} v @returns {HTMLElement[]} [연계] ← drawClaude */
function clRooms(v) {
    const add = Object.assign(el('button', 'main', '+ 새 대화'), { type: 'button', onclick: () => go('m=croom.new') });
    const rows = (v.rooms || []).map((r) => {
        const j = r.job && (CL_JOB[r.job.status] || [r.job.status, 'wait']);
        const tag = j ? el('span', 'pill ' + j[1], j[0]) : r.closed ? el('span', 'pill wait', '보관') : r.waiting ? el('span', 'pill bad', '전달 안 된 글 ' + r.waiting) : r.last && r.last.failed ? el('span', 'pill bad', '실패') : null;
        const b = el('button', 'crow' + (r.closed ? ' dim' : '')); b.type = 'button'; b.dataset.room = r.id;
        b.append(el('span', 'cm', null, [el('b', '', r.title || '(제목 없음)'), el('small', '', r.last ? (r.last.role === 'admin' ? '나: ' : '클로드: ') + r.last.text : '')]), el('span', 'ce', null, [el('small', '', clHm(r.updated_at)), ...(tag ? [tag] : [])]));
        b.onclick = () => go('m=croom.' + r.id); return b;
    });
    return [el('div', 'row', null, [add]), rows.length ? el('div', 'card hlist', null, rows) : card('', [el('p', 'sub', '아직 대화가 없습니다. [새 대화]를 눌러 클로드에게 시킬 일이나 물어볼 것을 적어 보내면, 새 세션이 떠서 답을 여기에 남깁니다.')])];
}

/**
 * 예약 작업 — 「몇 시 기준」 · 오래됨 경고 · 줄마다 켜짐/꺼짐 · 주기 · 다음 · 마지막. 번호가 있는 줄을 누르면 하는 일과 실행 기록이 펼쳐지고, 실행을 누르면 그 답 글이 펼쳐진다.
 * 아래에 「다른 방」(그 방의 결정은 그 방에서) — 누르면 관리자 센터 그 화면.
 * @param {object} v @param {Function} paint @param {Function} refetch 펼친 작업 내용을 받으러 @returns {HTMLElement[]} [연계] ← drawClaude
 */
function clTasks(v, paint, refetch) {
    const K = adm.cl, t = v.tasks;
    const out = [el('p', 'sub', t ? `${clHm(t.at)} 기준 · ${t.list.length}개 · ${t.every_hours}시간마다 올라옵니다` : '아직 올라온 목록이 없습니다')];
    if (t && t.stale) out.push(el('p', 'card clwarn', `⚠ 목록이 오래됐습니다 — ${t.every_hours}시간마다 올라와야 하는데 ${clHm(t.at)} 뒤로 새 목록이 없습니다. 목록을 올리는 예약 작업이 멈췄을 수 있습니다.`));
    for (const x of t ? t.list : []) {
        const open = !!x.id && K.task === x.id;
        const head = el('button', 'cltask'); head.type = 'button'; head.setAttribute('aria-expanded', String(open));
        head.append(el('span', 'cm', null, [el('b', '', x.name || '(이름 없음)'), el('small', '', [x.schedule ? '주기 ' + x.schedule : '', x.next ? '다음 ' + x.next : '', '마지막 ' + (x.last_status || '기록 없음') + (x.last_at ? ' ' + x.last_at : '')].filter(Boolean).join(' · '))]),
            el('span', 'pill ' + (x.enabled ? '' : 'wait'), x.enabled ? '켜짐' : '꺼짐'));
        if (x.id) head.onclick = () => { K.task = open ? null : x.id; K.tv = null; K.run = ''; paint(); if (K.task) refetch(); };
        const kids = [head];
        if (open) {
            const r = K.tv;
            if (!r) kids.push(el('p', 'sub', '불러오는 중…'));
            else if (r.error || !r.task) kids.push(el('p', 'sub bad', '이 작업의 내용을 받지 못했습니다' + (r.error ? '(' + r.error + ')' : '') + ' — 잠시 뒤 다시 받아 봅니다.'));
            else {
                const T = r.task;
                kids.push(el('h3', '', '하는 일'), el('p', 'clbg', T.about || '아직 설명을 받아 오지 못했습니다 — 다음에 목록이 올라올 때 채워집니다.'), el('h3', '', `실행 기록${(T.runs || []).length ? ' · ' + T.runs.length + '건' : ''}`));
                if (T.waiting) kids.push(el('p', 'sub', `가장 최근 실행${T.last_at ? '(' + T.last_at + ')' : ''}의 답 글은 아직 읽어 오지 못했습니다.`));
                (T.runs || []).forEach((run, k) => {
                    const id = run.at || 'n' + k, on = K.run === id, rb = el('button', 'clrun'); rb.type = 'button'; rb.setAttribute('aria-expanded', String(on));
                    rb.append(el('b', '', run.at || '시각 모름'), el('span', 'sub' + (run.status === '실패' ? ' bad' : ''), run.status || ''), el('span', 'sub', on ? '접기' : '답 보기'));
                    rb.onclick = () => { K.run = on ? '' : id; paint(); };
                    kids.push(rb);
                    if (on) kids.push(el('div', 'clrunbody', null, [run.none ? el('p', 'sub', '이 실행은 끝에 남긴 답 글이 없거나, 기록을 읽어 오지 못했습니다.') : clMd(run.text), ...(run.cut ? [el('p', 'sub', '글이 길어 앞부분만 담았습니다 — 전체는 Claude 앱에서 이 작업을 열면 보입니다.')] : [])]));
                });
                if (!(T.runs || []).length && !T.waiting) kids.push(el('p', 'sub', T.session ? '받아 둔 답 글이 없습니다.' : '실행 기록이 없거나, 한 대화에 이어 붙는 작업이라 답 글을 따로 읽어 오지 않습니다.'));
                kids.push(el('p', 'sub', `답 글은 목록을 올리는 예약 작업이 ${t.every_hours}시간마다 옮겨 적은 사본입니다.`));
            }
        }
        out.push(el('div', 'card cltaskc' + (open ? ' on' : ''), null, kids));
    }
    const others = (v.others || []).map((o) => { const b = el('button', 'clother', null, [el('span', '', o.name || o.screen), el('span', 'pill ' + (o.pending == null ? 'bad' : o.pending > 0 ? 'warn' : 'wait'), o.pending == null ? '확인 못 함' : o.pending > 0 ? `볼 일 ${o.pending}건` : '볼 일 없음')]); b.type = 'button'; b.onclick = () => openFrame(o.screen); return b; });
    if (others.length) out.push(el('h3', '', '다른 방 — 그 방의 결정은 그 방에서 답합니다'), ...others);
    return out;
}

/** 보고함 — 예약 세션들이 남긴 시작 · 끝 · 실패 줄(최근 50줄, 최근 것부터). @param {object} v @returns {HTMLElement[]} [연계] ← drawClaude */
function clReports(v) {
    const rows = (v.reports || []).map((r) => {
        const m = CL_STAGE[r.stage] || [r.stage, 'wait'], links = [];
        if (r.pr_url && /^https:\/\//.test(r.pr_url)) { const a = el('a', '', '변경 제안 보기'); a.href = r.pr_url; a.target = '_blank'; a.rel = 'noopener'; links.push(a); }
        if (r.session_url && /^https:\/\//.test(r.session_url)) { const a = el('a', '', '세션 열기'); a.href = r.session_url; a.target = '_blank'; a.rel = 'noopener'; links.push(a); }
        return card('', [el('div', 'between', null, [el('b', '', r.task || ''), el('span', 'pill ' + m[1], m[0])]), ...(r.text ? [el('p', 'clbg', r.text)] : []), el('p', 'sub cllinks', clHm(r.at), links)]);
    });
    return rows.length ? rows : [card('', [el('p', 'sub', '아직 보고가 없습니다. 예약 작업이 시작 · 끝 · 실패를 알리면 여기에 한 줄씩 쌓입니다.')])];
}

/**
 * 대화방 하나(또는 새 대화). 글(나 · 클로드 · 진행 줄) · 그 방의 정하실 것 · [다시 보내기](전달 안 된 글이 있고 세션이 쉬고 있을 때) · [보관]/[다시 열기] · 글 쓰는 칸.
 * 글 쓰는 칸은 한 번만 만든다(5초마다 다시 그려도 쓰던 글이 남게) — 쓰다 만 글 · 보내는 중은 방마다 기억한다.
 * [보내기]: 서버는 세션을 깨운 뒤에 답한다(길면 1분) — 그동안 그 방 단추만 「보내는 중」. 새 대화면 받은 방 번호로 옮긴다(그 사이 다른 화면으로 갔으면 옮기지 않는다).
 * @param {HTMLElement} box [연계] ← drawNative / → GET …/rooms/:id · POST …/ask · …/retry · …/close
 */
function drawClaudeRoom(box) {
    const K = adm.cl, id = K.room; box.dataset.wait = ''; K.gen++; const gen = K.gen;
    const msg = el('p', 'card clmsg', K.msg); msg.id = 'cl-msg'; msg.hidden = !K.msg;
    const dyn = el('div', 'cldyn'), text = el('textarea'); text.id = 'cl-text'; text.rows = 3; text.maxLength = CL_MAX; text.placeholder = id === 'new' ? '클로드에게 시킬 일이나 물어볼 것을 적어 주세요' : '이어서 쓰기…'; text.value = K.drafts[id] || '';
    const send = el('button', 'main', '보내기'); send.id = 'cl-send';
    const here = () => adm.shown === 'croom' && K.room === id && !$('s-adm').hidden;   // 아직 이 방을 보고 있나(관리 탭 등으로 가도 adm.shown 은 남는다 — 화면이 숨었는지도 본다)
    // 버튼 결과를 보인다 — 그 사이 같은 방에 다시 들어와 화면을 새로 그렸으면(gen 이 바뀜) 이 화면의 칸 · 단추는 버려진 것이라 새로 그린다(별도 검토 1: 보낸 글이 칸에 남아 두 번 보내짐)
    const again = () => { if (!here()) return; if (gen !== K.gen) { drawNative('croom'); return; } sync(); fetchRoom(); };
    const sync = () => { const busy = !!K.busy[id]; send.disabled = busy || !text.value.trim(); send.textContent = busy ? '보내는 중…' : '보내기'; };
    text.oninput = () => { K.drafts[id] = text.value; sync(); };
    const paint = () => {
        if (id === 'new') {
            dyn.replaceChildren(el('p', 'card clbg', '아래에 글을 적어 보내면 새 세션이 떠서 일을 하고, 답을 이 방에 남긴 뒤 알림을 보냅니다. 코드를 고치는 일은 변경 제안(PR)까지만 올리고, 반영은 직접 승인하실 때만 됩니다. 비밀번호나 열쇠 같은 비밀 값은 여기에 적지 마세요.'),
                ...(K.v && K.v.connection && !K.v.connection.via ? [el('p', 'card clwarn', '⚠ 세션 연결 전입니다 — 지금 보내면 글만 저장되고 세션에 전달되지 않습니다.')] : []));
            sync(); return;
        }
        const rv = K.rv;
        if (!rv) { dyn.replaceChildren(card('', [el('p', K.rerr ? 'big' : 'sub', K.rerr || '불러오는 중…'), ...(K.rerr ? [el('p', 'sub', '대화가 없다는 뜻이 아닙니다.')] : [])])); sync(); return; }
        const R = rv.room, j = R.job && (CL_JOB[R.job.status] || [R.job.status, 'wait']);
        $('title').textContent = R.title || '클로드 대화';
        const arch = Object.assign(el('button', 'quiet', R.closed ? '다시 열기' : '보관'), { type: 'button', onclick: () => closeRoom(!R.closed) });
        const bubbles = R.msgs.map((m) => {
            if (m.role === 'note') return el('p', 'cday', `${m.text} · ${clHm(m.at).slice(6)}`);
            const mine = m.role === 'admin', kids = [mine ? el('p', '', m.text) : clMd(m.text)];
            if (m.pr_url && /^https:\/\//.test(m.pr_url)) { const a = el('a', '', '변경 제안 보기'); a.href = m.pr_url; a.target = '_blank'; a.rel = 'noopener'; kids.push(a); }
            kids.push(el('small', 'ctime', [(mine ? '나' : m.failed ? '클로드 — 실패' : '클로드'), clHm(m.at), m.pending ? '아직 세션이 가져가지 않음' : ''].filter(Boolean).join(' · ')));
            return el('div', 'cb ' + (mine ? 'me' : 'you') + (m.failed ? ' failed' : ''), null, kids);
        });
        const decs = (rv.decisions || []).filter((d) => !d.handled_at).map((d) => clDecision(d, false, again));
        const stuck = !R.job && R.waiting > 0;
        const retry = stuck ? Object.assign(el('button', 'main', '다시 보내기'), { type: 'button', onclick: retryRoom }) : null;
        const sess = R.job && R.job.session_url && /^https:\/\//.test(R.job.session_url) ? Object.assign(el('a', '', '이 세션을 클로드 앱에서 열기'), { href: R.job.session_url, target: '_blank', rel: 'noopener' }) : null;
        dyn.replaceChildren(el('div', 'between', null, [j ? el('span', 'pill ' + j[1], j[0]) : R.closed ? el('span', 'pill wait', '보관') : el('span', '', ''), arch]),
            ...(K.rerr ? [el('p', 'sub bad', '새로 받지 못했습니다 — ' + K.rerr)] : []),
            el('div', 'cmsgs', null, bubbles.length ? bubbles : [el('p', 'sub', '글이 없습니다.')]), ...decs, ...(sess ? [el('p', 'sub', null, [sess])] : []),
            ...(stuck ? [el('p', 'card clwarn', `⚠ 전달되지 않은 글 · 답이 ${R.waiting}건 있습니다.`), el('div', 'row', null, [retry])] : []),
            ...(R.closed ? [el('p', 'sub', '보관한 대화입니다 — 아래에 글을 적어 보내면 다시 열리고, 앞선 대화를 이어받은 세션이 답합니다.')] : []));
        sync();
    };
    const fetchRoom = async () => {
        if (id === 'new') {   // 새 대화로 바로 들어왔으면(「클로드에게 원인 묻기」 · 새로고침) 연결 상태를 한 번 받아 「세션 연결 전」 경고를 보내기 전에 보인다(별도 검토 7)
            if (!K.v) { try { K.v = await srv('/api/admin/claude-relay/state'); } catch (e) { if (gen !== K.gen) return; if (loginAgain(e)) return; } }
            if (gen === K.gen && here()) paint(); return;
        }
        try { const j = await srv('/api/admin/claude-relay/rooms/' + encodeURIComponent(id)); if (gen !== K.gen || K.room !== id) return; K.rv = j; K.rerr = ''; }
        catch (e) {
            if (gen !== K.gen || K.room !== id) return; if (loginAgain(e)) return;
            if (e.status === 404) { if (here()) { clSay('그 대화방은 지워졌습니다.'); history.replaceState(null, '', '#m=claude'); route(); } return; }   // 관리자 센터와 같이 목록으로(별도 검토 5)
            K.rerr = e.message;
        }
        if (adm.shown !== 'croom' || K.room !== id) return;
        const before = dyn.querySelectorAll('.cb').length, atEnd = scrollY + innerHeight >= document.body.scrollHeight - 80;
        if (!clTyping(box)) paint();
        if (dyn.querySelectorAll('.cb').length !== before && (atEnd || !before)) scrollTo(0, document.body.scrollHeight);
        clNext('croom', fetchRoom, !!K.rerr || !!(K.rv && K.rv.room.job));
    };
    async function sendNow() {
        const body = text.value.trim(); if (!body || K.busy[id]) return;
        K.busy[id] = true; sync(); clSay('보내는 중입니다…');
        let j = null;
        try { j = await srv('/api/admin/claude-relay/ask', id === 'new' ? { text: body } : { room: id, text: body }); }
        catch (e) { K.busy[id] = false; if (loginAgain(e)) return; const refused = e.status >= 400 && e.status < 500;
            clSay(refused ? '보내지 못했습니다 — ' + e.message : `나갔는지 모릅니다 — ${e.message}. ` + (id === 'new' ? '다시 보내기 전에 클로드 작업 목록에 새 대화가 생겼는지 먼저 봐 주세요(생겼으면 저장된 것입니다).' : '대화에 내 글이 보이면 저장된 것입니다.'));
            again(); return; }
        K.busy[id] = false;
        if ((K.drafts[id] || '').trim() === body) delete K.drafts[id];   // 보내는 동안 더 쓴 글은 남긴다
        clSay(clFired(j && j.fire));
        if (!here()) return;   // 그 사이 다른 화면으로 갔다 — 끌고 들어가지 않는다
        if (id === 'new' && j && j.room) { if (K.drafts.new) { K.drafts[j.room] = K.drafts.new; delete K.drafts.new; } history.replaceState(null, '', '#m=croom.' + j.room); route(); return; }
        if (gen !== K.gen) { drawNative('croom'); return; }   // 다시 그린 화면 — 칸은 drafts 로 채워진다(보낸 글은 위에서 지웠다)
        if (text.value.trim() === body) text.value = '';
        sync(); fetchRoom();
    }
    async function retryRoom() {
        try { const j = await srv('/api/admin/claude-relay/rooms/' + encodeURIComponent(id) + '/retry', {}); clSay(clFired(j.fire)); }
        catch (e) { if (loginAgain(e)) return; clSay('다시 보내지 못했습니다 — ' + e.message); }
        again();
    }
    async function closeRoom(closed) {
        try { const j = await srv('/api/admin/claude-relay/rooms/' + encodeURIComponent(id) + '/close', { closed }); clSay(j.closed ? '대화를 보관했습니다 — 목록 아래에 남고, 글을 보내면 다시 열립니다.' : '대화를 다시 열었습니다.'); }
        catch (e) { if (loginAgain(e)) return; clSay('바꾸지 못했습니다 — ' + e.message); }
        again();
    }
    send.onclick = sendNow;
    box.replaceChildren(msg, dyn, el('div', 'card creply', null, [text, el('div', 'row', null, [send])]));
    paint(); fetchRoom();
}
