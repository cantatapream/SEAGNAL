/*
  파일명: watchdog/public/manage_bulletin.js
  역할  : 관리자 앱 관리 탭의 「통보문 확인」 앱 화면 — 관리자 센터 「특보 관리 → 통보문 관찰」 탭 맨 위 「⚠ 관리자 확인 필요」
          (client/js/admin/admin_bulletin_decide.js)를 틀로 띄우지 않고 이 앱이 직접 그린다. (C안 3단계 ③ — 사용자 2026-12-16 「C안으로 하자」 · 시안 admin-center-native-1216 의 10)
          목록(#m=bulletin) = 머리 경고 · 결정 대기 · 결정함([되돌리기]) · 접힌 나머지.
          건 화면(#m=bitem.<건 열쇠>) = ⓪통보문과 지금 앱 견주기 · ①무슨 건인가 · 원문 · ②구역별 지금 상태 · ③결정하기(1 해역 → 2 조치 → 3 일시 → 미리보기) ·
          아래 줄 [미리보기] → [반영](미리보기를 본 뒤에만) · [조치 필요 없음]. 반영 · 되돌리기 · 조치 필요 없음은 한 번 더 묻는다(관리자 센터와 같다).
          ⚠[반영]은 실제 사용자의 특보 화면 · 푸시를 바꾼다 — 서버가 미리보기 때의 서명(sig)이 같을 때만 받는다(미리보기와 다른 것은 반영되지 않는다).
          통보문 특보 상태 · 기록 내려받기는 관리자 센터 화면으로 넘긴다(드물게 쓰는 일이라 원래 화면 그대로. 종전의 특보 기준 스위치(MMIS/통보문)는 2027-01-02 통보문으로 고정하며 없앴다).
  [연계]
   - 서버 API : GET /api/admin/bulletin-decide/list · GET …/item?key= · POST …/preview · …/apply · …/dismiss · …/undo
                (local_server/routes/bulletin_watch.js · services/bulletin_admin_decide.js — 관리자 열쇠 X-Admin-Token. 거절은 200 + {ok:false, error})
   - 같은 규칙의 원본 : client/js/admin/admin_bulletin_decide.js(BANDS · ACT_* · commonActions · buildBody · friendlyReason · VERDICT 와 문구)
   - 쓰는 것 : manage_screens.js(srv · loginAgain · adm · NATIVE) · index.html 전역($ · el · card · go · openFrame · askSheet)
   - 나를 부르는 곳 : manage_screens.js drawNative(NATIVE.bulletin · NATIVE.bitem) · 관리 탭 「처리할 것 · 통보문 확인」(data-m)
  [로드 순서] index.html 에서 manage_screens.js 다음 · 본 스크립트 앞(함수 선언과 NATIVE 등록만 — 바로 돌지 않는다)
  [설계 문서] watchdog/DESIGN.md 「관리자 센터를 앱 화면으로 — C안 3단계 ③ 통보문 확인」
*/
'use strict';

// list = 마지막으로 받은 목록 · err = 목록을 못 받은 까닭 · key = 연 건 열쇠 · d = 그 건 자료 · derr = 그 건을 못 받은 까닭
// s = 고른 것(해역 · 조치 · 일시 — 통보문 일시는 번호가 아니라 값 pick{text, ms}로 기억한다: 목록 순서가 바뀌어도 다른 일시로 옮겨 가지 않게) · pv = 미리보기 답 · body = 미리보기에 쓴 본문(반영에 그대로) · msg/tone = 결정하기 아래 알림 · done = 반영함 · busy = 서버에 묻는 중(단추 잠금)
// gen = 화면을 새로 그릴 때마다 1 — 늦게 온 옛 답을 버린다
// busy/busyKey = 그 건에 서버를 묻는 중(그 건의 단추 · 고르기 칸을 잠근다) · undoing = 목록의 [되돌리기] 중 · sel = 고른 것이 바뀔 때마다 1 — 늦게 온 미리보기가 바뀐 선택에 붙지 않게(별도 검토 1)
adm.bl = { list: null, err: '', key: '', d: null, derr: '', s: null, pv: null, body: null, msg: '', tone: 'bad', done: false, busy: false, busyKey: '', undoing: false, sel: 0, gen: 0, note: '' };
NATIVE.bulletin = { title: '통보문 확인', draw: (box) => drawBulletin(box) };
NATIVE.bitem = { title: '통보문 확인 · 건', draw: (box) => drawBulletinItem(box) };   // 주소는 #m=bitem.<encodeURIComponent(건 열쇠)> — manage_screens.js nativeSpec 이 adm.bl.key 에 넣는다

const BL_BASE = '/api/admin/bulletin-decide/';
const BL_ACT = { '예비취소': '예비특보 취소', '해제': '해제', '해제예고': '해제 예정 시각 바꾸기', '발효시각': '발효 시각 바꾸기', '발표취소': '발표 취소' };
const BL_DESC = { '예비취소': '아직 발효 전인 예비특보를 없앱니다', '해제': '이 구역의 특보를 끝냅니다', '해제예고': '해제 예정 글자만 바꿉니다', '발효시각': '특보가 시작되는 시각만 바꿉니다', '발표취소': '아직 발효 전인 특보를 없앱니다' };
const BL_ORDER = ['예비취소', '해제', '해제예고', '발효시각', '발표취소'];
// 해제 예정 시각을 시간대로 고를 때의 여덟 칸 — 서버 bulletin_admin_decide.js BANDS 이름과 같아야 한다(다르면 서버가 거절)
const BL_BANDS = ['새벽(00시~03시)', '새벽(03시~06시)', '아침(06시~09시)', '오전(09시~12시)', '낮(12시~15시)', '늦은 오후(15시~18시)', '저녁(18시~21시)', '밤(21시~24시)'];
const BL_VERDICT = {
    same: ['✔ 같습니다 — 앱이 이미 통보문대로 보이고 있습니다', '더 할 것이 없으면 맨 아래 [조치 필요 없음]을 누르세요.'],
    diff: ['✖ 다릅니다 — 앱이 아직 통보문대로가 아닙니다', '아래 「결정하기」에서 고쳐 [반영]하거나, 고칠 것이 없으면 [조치 필요 없음]을 누르세요.'],
    none: ['견줄 특보가 지금 없습니다', '이 구역들에는 이 통보문으로 손댈 특보가 없습니다(이미 끝났거나 더 새 통보문이 정리했습니다).'],
    unknown: ['기계가 견주지 않는 종류입니다', '아래 통보문 글과 지금 앱 상태를 직접 견줘 보세요.'],
};

/** 시각(ms 숫자 또는 ISO)을 KST 「MM-DD HH:MM」. 없거나 못 읽으면 '—'. 예: blHm(Date.parse('2026-11-30T06:00:00Z')) → '11-30 15:00' @param {*} v @returns {string} */
function blHm(v) { if (v == null || v === '') return '—'; const ms = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(ms) ? new Date(ms + 9 * 3600e3).toISOString().slice(5, 16).replace('T', ' ') : '—'; }
/** datetime-local 값(휴대폰 시간대와 무관하게 KST 로 읽는다) → ms. 예: blKstMs('2026-11-30T21:00') → 2026-11-30 21:00 KST · 빈칸 → null @param {string} v @returns {?number} */
function blKstMs(v) { if (!v) return null; let s = String(v); if (s.length === 16) s += ':00'; const ms = Date.parse(s + '+09:00'); return Number.isFinite(ms) ? ms : null; }
/** 「넘어온 까닭」의 내부 칸 이름을 쉬운 말로(관리자 센터 friendlyReason 과 같다). @param {string} t @returns {string} */
function blReason(t) { return String(t == null ? '' : t).replace(/\s*\((?:시간_후|시간_전)\)/g, '').replace(/시간_후/g, '바뀐 시각').replace(/시간_전/g, '바뀌기 전 시각').replace(/\bsuggest\b/g, '추천 구역'); }
/** 딸린 구역 이름을 짧게(큰 해역 이름을 뗀다). 예: {unit:'제주도서부앞바다중남서연안바다', parent:'제주도서부앞바다'} → '남서연안바다' @param {object} u @returns {string} */
function blShort(u) { if (u.isParent || !u.parent || String(u.unit).indexOf(u.parent) !== 0) return u.unit; return String(u.unit).slice(u.parent.length).replace(/^\s*중\s*/, '') || u.unit; }
/** 고른 구역 모두에게 있는 조치만(순서 고정). 예: blCommon([{unit:'A',actions:['해제','해제예고']},{unit:'B',actions:['해제예고']}], ['A','B']) → ['해제예고'] */
function blCommon(units, checked) {
    const sel = (units || []).filter((u) => checked.includes(u.unit)); if (!sel.length) return [];
    let acc = sel[0].actions.slice(); for (const u of sel.slice(1)) acc = acc.filter((a) => u.actions.includes(a));
    return BL_ORDER.filter((a) => acc.includes(a));
}
/**
 * 고른 것으로 미리보기 · 반영 본문을 만든다(관리자 센터 buildBody 와 같은 규칙). 모자라면 { error }.
 * 예: blBody({key:'k', units:['A'], action:'해제', mode:'now'}) → { body:{key:'k', units:['A'], action:'해제'} }
 * @param {object} s @returns {{body?:object, error?:string}} [연계] ← [미리보기] / → POST …/preview
 */
function blBody(s) {
    if (!s.units || !s.units.length) return { error: '해역을 하나 이상 고르세요.' };
    if (!s.action) return { error: '조치를 고르세요.' };
    const body = { key: s.key, units: s.units.slice(), action: s.action }, a = s.action; let ms;
    if (a === '예비취소' || a === '발표취소') return { body };
    if (a === '해제') {
        if (s.mode === 'now' || !s.mode) return { body };
        ms = s.mode === 'list' ? (s.pick && s.pick.ms) : blKstMs(s.customDt);
        if (ms == null) return { error: '해제 일시를 고르세요.' };
        body.timeMs = ms; return { body };
    }
    if (a === '발효시각') {
        ms = s.mode === 'list' ? (s.pick && s.pick.ms) : s.mode === 'custom' ? blKstMs(s.customDt) : null;
        if (ms == null) return { error: '발효 시각을 고르세요.' };
        body.timeMs = ms; return { body };
    }
    if (a === '해제예고') {
        if (s.mode === 'list' && s.pick) { if (s.pick.ms != null) body.timeMs = s.pick.ms; else body.timeText = s.pick.text; return { body }; }
        if (s.mode === 'custom' && s.customKind === 'band') { if (!s.bandDate || !BL_BANDS.includes(s.bandName)) return { error: '날짜와 시간대를 고르세요.' }; body.band = { date: s.bandDate, name: s.bandName }; return { body }; }
        if (s.mode === 'custom') { ms = blKstMs(s.customDt); if (ms == null) return { error: '정확한 시각을 고르세요.' }; body.timeMs = ms; return { body }; }
        return { error: '바꿀 해제 예정 시각을 고르세요.' };
    }
    return { error: '알 수 없는 조치입니다.' };
}
/** 결정 한 줄. 예: blDecision({action:'해제', units:['A'], timeMs:…}) → '해제 · A · 11-30 21:00' */
function blDecision(d) { const t = d.timeMs ? blHm(d.timeMs) : (d.timeText || ''); return (BL_ACT[d.action] || d.action) + ' · ' + (d.units || []).join(', ') + (t ? ' · ' + t : d.action === '해제' ? ' · 지금' : ''); }
/** 상태 알약. @param {string} st @returns {HTMLElement} */
function blBadge(st) { return el('span', 'pill ' + (st === '결정 대기' ? 'warn' : st === '결정함' ? '' : 'wait'), st || ''); }
/**
 * 서버를 부른다 — 서버가 거절하면(200 + ok:false) 그 까닭으로 오류를 던진다(e.refused = 서버가 받지 않았다는 것이 확실). 로그인 풀림은 srv 가 e.login.
 * @param {string} path BL_BASE 뒤 @param {object} [body] @returns {Promise<object>} [연계] ← 이 파일의 모든 서버 요청
 */
async function blSrv(path, body) {
    const j = await srv(BL_BASE + path, body);
    if (!j || j.ok === false) { const e = new Error((j && j.error) || '서버가 알 수 없는 답을 보냈습니다'); e.refused = !!j; e.changed = !!(j && j.changed); throw e; }
    return j;
}

/**
 * 목록 화면. 받으면 머리 경고 · 결정 대기 · 결정함 · 접힌 나머지. 못 받으면 「확인할 것이 없다는 뜻이 아닙니다」.
 * 예: 결정 대기 1건 → 노란 테두리 카드(관서 · 호 · 근거 문장 · 종류 · 넘어온 까닭) — 누르면 #m=bitem.<열쇠>
 * @param {HTMLElement} box [연계] ← drawNative / → GET /api/admin/bulletin-decide/list
 */
function drawBulletin(box) {
    const K = adm.bl; box.dataset.wait = ''; K.gen++; const gen = K.gen;
    const paint = () => {
        const note = el('p', 'card clmsg', K.note); note.id = 'bl-note'; note.hidden = !K.note;
        const refresh = Object.assign(el('button', 'quiet', '새로 고침'), { type: 'button', onclick: () => { K.note = ''; drawBulletin(box); } });
        const more = Object.assign(el('button', 'quiet', '통보문 특보 상태 · 관찰 기록 내려받기 · 관리자 센터에서 ›'), { type: 'button', onclick: () => openFrame('alert.bulletin-watch') });
        const j = K.list;
        if (!j) {
            box.replaceChildren(note, card('', K.err ? [el('p', 'big', '통보문 확인 목록을 받지 못했습니다'), el('p', 'sub', K.err), el('p', 'sub', '확인할 것이 없다는 뜻이 아닙니다.'), el('div', 'row', null, [Object.assign(el('button', 'main', '다시 받기'), { type: 'button', onclick: () => drawBulletin(box) })])] : [el('p', 'sub', '불러오는 중…')]), more);
            return;
        }
        const h = j.head || {}, items = j.items || [], wait = items.filter((x) => x.state === '결정 대기'), done = items.filter((x) => x.state === '결정함'), rest = items.filter((x) => x.state !== '결정 대기' && x.state !== '결정함');
        const warns = [];
        if (K.err) warns.push(['bad', `목록을 새로 받지 못했습니다(${K.err}) — 아래는 마지막으로 받은 것입니다.`]);
        if (h.stale) warns.push(['bad', '통보문 목록을 10분 넘게 못 받고 있습니다']);
        if (h.aiOff) warns.push(['warn', 'AI 해석이 꺼져 있습니다']);
        if ((h.aiFailed || []).length) warns.push(['bad', `AI 가 읽지 못한 통보문 ${h.aiFailed.length}건 — 직접 읽어 보세요: ` + h.aiFailed.map((f) => `${f.office} ${f.ho}`).join(', ')]);
        if (h.notifyFailed > 0) warns.push(['bad', `관리자 알림을 못 보낸 건 ${h.notifyFailed}건 — 이 화면에서 직접 확인하세요`]);
        const head = el('div', 'between', null, [el('p', 'sub', `참고사항 AI 마지막 해석 ${blHm(h.aiLastAt)} · 통보문 목록 마지막 수신 ${blHm(h.listsOkMs || null)}`), refresh]);
        box.replaceChildren(note, head, el('p', 'sub', '기계가 스스로 정하지 못한 통보문만 여기 옵니다.'), ...warns.map(([t, x]) => el('p', 'card ' + (t === 'bad' ? 'blbad' : 'clwarn'), '⚠ ' + x)),
            el('div', 'between clhead', null, [el('h3', '', '결정 대기'), el('span', 'sub', wait.length + '건')]),
            ...(wait.length ? wait.map((it) => blCard(it, box)) : [card('', [el('p', 'sub', '결정을 기다리는 건이 없습니다.')])]),
            ...(done.length ? [el('div', 'between clhead', null, [el('h3', '', '결정함'), el('span', 'sub', done.length + '건')]), ...done.map((it) => blCard(it, box))] : []),
            ...(rest.length ? [el('details', 'blfold', null, [el('summary', '', `지나감 · 이미 반영됨 · 반영 안 함 · 참고 ${rest.length}건`), ...rest.map((it) => blCard(it, box))])] : []),
            more);
    };
    paint();
    (async () => {
        try { const j = await srv(BL_BASE + 'list'); if (!j || !Array.isArray(j.items)) throw new Error('서버가 목록이 아닌 답을 보냈습니다'); if (gen !== K.gen) return; K.list = j; K.err = ''; }
        catch (e) { if (gen !== K.gen) return; if (loginAgain(e)) return; K.err = e.message; }   // 이상한 꼴의 답도 여기로 — 「불러오는 중」에 멈추지 않는다(별도 검토 4)
        if (gen === K.gen && adm.shown === 'bulletin' && !$('s-adm').hidden) paint();
    })();
}

/**
 * 건 카드 한 장(목록). 누르면 건 화면. 결정함이면 그 결정 · 구역마다 걸림/걸리지 않음 · [되돌리기](한 번 묻는다).
 * @param {object} it 서버 items[] @param {HTMLElement} box 목록 화면(되돌린 뒤 다시 그린다) @returns {HTMLElement} [연계] ← drawBulletin
 */
function blCard(it, box) {
    const K = adm.bl, sent = String(it['근거문장'] == null ? '' : it['근거문장']);
    const open = el('button', 'blopen'); open.type = 'button'; open.dataset.key = it.key; open.onclick = () => go('m=bitem.' + encodeURIComponent(it.key));
    let notify = null;
    if (it.state === '결정 대기') {
        if (it.notified && /못 보냄/.test(it.notified.result || '')) notify = el('p', 'sub bad', '관리자 알림을 보내지 못했습니다 — 이 화면에서 확인하세요');
        else if (!it.notified && it.notifyTries > 0) notify = el('p', 'sub warnt', `관리자 알림 ${it.notifyTries}번 못 보냄 — 다시 보내는 중`);
    }
    open.append(el('div', 'between', null, [el('span', '', null, [blBadge(it.state), el('b', 'blwho', ` ${it.office || ''} ${it.ho || ''}`)]), el('small', 'sub', blHm(it.inMs) + ' ›')]),
        el('p', 'blsent', `「${sent}」`), el('div', 'blchips', null, [el('span', 'pill up', it['종류'] || ''), el('span', 'pill wait', it['해역표현'] || '해역 표현 없음')]),
        el('p', 'sub warnt', '넘어온 까닭: ' + blReason(it['까닭'])), ...(it.zoneAi ? [el('p', 'sub', 'AI 구역 판독 결과: ' + it.zoneAi)] : []), ...(notify ? [notify] : []));
    const kids = [open];
    if (it.state === '결정함' && it.decision) {
        const d = it.decision, undo = Object.assign(el('button', 'risk', '되돌리기'), { type: 'button' });
        undo.onclick = async () => {
            if (K.undoing) return; K.undoing = true; undo.disabled = true;
            try {
                if (!(await askSheet({ title: '이 결정을 되돌릴까요?', sub: '되돌아가며 생기는 바뀜도 앱 화면과 알림에 나갈 수 있습니다.', boxes: [{ tone: 'warn', head: blDecision(d) }], go: '되돌리기' }))) return;
                try { await blSrv('undo', { id: d.id }); K.note = '되돌렸습니다 — 1분 안에 앱 화면과 알림에 반영됩니다.'; }
                catch (e) { if (loginAgain(e)) return; K.note = e.refused ? `되돌리지 못했습니다(${e.message})` : `되돌렸는지 모릅니다(${e.message}) — 목록을 새로 받아 「결정함」에 아직 있는지 확인하세요.`; }
                if (adm.shown === 'bulletin' && !$('s-adm').hidden) drawBulletin(box);
            } finally { K.undoing = false; undo.disabled = false; }
        };
        kids.push(el('div', 'bldecided', null, [el('b', '', '결정: ' + blDecision(d)), el('small', 'sub', ' ' + blHm(d.at)),
            ...((d.applied || []).length ? [el('p', 'sub', d.applied.map((x) => x.unit + ' ' + (x.ok ? '걸림' : `걸리지 않음(${x.what || ''})`)).join(' · '))] : []), el('div', 'row', null, [undo])]));
    }
    return el('div', 'card blcard' + (it.state === '결정 대기' ? ' warnc' : ''), null, kids);
}

/**
 * ⓪ 통보문과 지금 앱 견주기 — 통보문이 말하는 것 / 지금 앱에 보이는 것(같음 · 다름 · 다른 건 · 견주지 않음 — 같은 것끼리 한 줄) / 한 줄 판정. compare 가 없으면 null.
 * @param {object} d GET …/item @returns {?HTMLElement} [연계] ← drawBulletinItem · 같은 규칙: admin_bulletin_decide.js cmpHtml
 */
function blCompare(d) {
    const c = d && d.compare; if (!c) return null;
    const byUnit = {}; for (const u of d.units || []) byUnit[u.unit] = u;
    const groups = [], idx = {};
    for (const r of c.rows || []) {
        const k = String(r.same) + '|' + (r.other ? 'o' : r.outside ? 'x' : '') + '|' + r.now;
        if (!(k in idx)) { idx[k] = groups.length; groups.push({ same: r.same, other: !!r.other, outside: !!r.outside, now: r.now, names: [] }); }
        groups[idx[k]].names.push(blShort(byUnit[r.unit] || { unit: r.unit, isParent: true }));
    }
    groups.sort((a, b) => (a.same === null ? 1 : 0) - (b.same === null ? 1 : 0));
    const v = BL_VERDICT[c.verdict] || BL_VERDICT.unknown, tone = c.verdict === 'same' ? ' okc' : c.verdict === 'diff' ? ' warnc' : '';
    const rows = groups.map((g) => {
        const m = g.same === true ? ['', '같음'] : g.same === false ? ['warn', '다름'] : g.other ? ['wait', '다른 건'] : g.outside ? ['wait', '견주지 않음'] : ['wait', '—'];
        const names = g.names.length > 3 ? g.names.slice(0, 2).join(', ') + ' 외 ' + (g.names.length - 2) + '곳' : g.names.join(', ');
        return el('div', 'blvs', null, [el('span', 'pill ' + m[0], m[1]), el('span', '', null, [el('b', '', g.now), el('small', 'sub', names)])]);
    });
    return el('div', 'card blcmp' + tone, null, [el('small', 'sub', '통보문이 말하는 것'), el('p', 'blsay', c.says || ''), ...(c.was ? [el('small', 'sub', '바뀌기 전 ' + c.was)] : []),
        el('small', 'sub', '지금 앱에 보이는 것'), ...(rows.length ? rows : [el('p', 'sub', '구역이 없습니다.')]), el('p', 'blverdict' + (c.verdict === 'same' ? ' ok' : c.verdict === 'diff' ? ' warn' : ''), null, [el('b', '', v[0]), el('small', '', v[1])])]);
}
/** 구역 하나의 생애주기(펼침). @param {object} u @param {boolean} open @returns {HTMLElement} */
function blLife(u, open) {
    const rows = (u.rows || []).map((r) => el('div', 'bltr' + (r.mine ? ' mine' : ''), null, [el('b', '', `${r.time} · ${r.office} ${r.ho}` + (r.act ? ' · ' + r.act : '') + (r.mine ? ' ◀ 문제의 통보문' : '')),
        el('p', '', (r.lines || []).length ? r.lines.join('\n') : '(이 구역을 말한 줄 없음)'), el('small', 'sub', '그 통보문까지로 다시 계산한 상태: ' + (r.state || ''))]));
    const dl = el('details', 'blfold', null, [el('summary', '', null, [el('b', '', blShort(u)), el('small', 'sub', (u.isParent ? '' : `(${u.parent} 딸린 구역) `) + '지금: ' + (u.now || ''))]), ...rows]);
    dl.open = !!open; return dl;
}

/**
 * 건 화면. 그 건을 받아 ⓪ · ① · 원문 · ② 를 그리고 ③ 결정하기와 아래 줄을 붙인다. 못 받으면 까닭 + [다시 받기].
 * 처음 체크 = 서버 suggest 만(없으면 아무것도 — 관련 구역 전부를 체크해 두면 딸린 구역 하나를 말한 건에서 큰 해역까지 반영될 수 있다 · 관리자 센터와 같다).
 * @param {HTMLElement} box [연계] ← drawNative / → GET /api/admin/bulletin-decide/item
 */
function drawBulletinItem(box) {
    const K = adm.bl, key = K.key; box.dataset.wait = ''; K.gen++; const gen = K.gen;
    // 다른 건이면 전부 비운다. 같은 건으로 돌아왔으면 고른 것(해역 · 조치 · 일시)만 남기고 자료는 새로 받는다 — 미리보기는 낡았을 수 있어 지운다(서버도 서명이 다르면 받지 않는다)
    if (!K.d || K.d.item.key !== key) { K.d = null; K.s = null; }
    K.derr = ''; K.pv = null; K.body = null; K.done = false; K.sel++; if (!blBusy()) K.msg = '';   // 그 건에 묻는 중이면 결과가 오면 적는다
    const paint = () => {
        const d = K.d;
        if (!d || !K.s) { box.replaceChildren(card('', K.derr ? [el('p', 'big', '이 건을 받지 못했습니다'), el('p', 'sub', K.derr), el('div', 'row', null, [Object.assign(el('button', 'main', '다시 받기'), { type: 'button', onclick: () => { K.derr = ''; drawBulletinItem(box); } })])] : [el('p', 'sub', '불러오는 중…')])); return; }
        const it = d.item;
        $('title').textContent = `${it.office || ''} ${it.ho || ''}`.trim() || '통보문 확인 · 건';
        const one = el('div', 'card warnc', null, [el('div', 'between', null, [el('span', '', null, [blBadge(it.state), el('b', 'blwho', ` ${it.office || ''} ${it.ho || ''}`)]), el('small', 'sub', '입력 ' + blHm(it.inMs))]),
            el('p', 'blquote', it['근거문장'] || ''), el('small', 'sub', 'AI 가 읽은 값'),
            el('div', 'blchips', null, [el('span', 'pill up', it['종류'] || ''), el('span', 'pill wait', it['해역표현'] || '해역 표현 없음'), ...(it['시간_전'] ? [el('span', 'pill wait', '바뀌기 전 ' + it['시간_전'])] : []), ...(it['시간_후'] ? [el('span', 'pill wait', '바뀐 시각 ' + it['시간_후'])] : [])]),
            el('p', 'sub warnt', '넘어온 까닭: ' + blReason(it['까닭'])), ...(it.zoneAi ? [el('p', 'sub', 'AI 구역 판독 결과: ' + it.zoneAi)] : [])]);
        const src = el('details', 'blfold', null, [el('summary', '', '통보문 원문 보기'), ...((d.sections || []).length ? d.sections.map((s) => el('div', 'blsec', null, [el('small', 'sub', `[${s.label}]`), el('p', '', s.text)])) : [el('p', 'sub', '통보문 원문을 찾지 못했습니다(보관 기간이 지났을 수 있습니다).')])]);
        const any = Object.keys(K.s.checked).some((u) => K.s.checked[u]);
        const lives = (d.units || []).map((u) => blLife(u, !!K.s.checked[u.unit]));
        const cmp = blCompare(d);
        box.replaceChildren(...(cmp ? [el('h3', 'clhead', '통보문과 지금 앱 견주기'), cmp] : []), el('h3', 'clhead', '무슨 건인가'), one, src,
            el('h3', 'clhead', '구역별 지금 상태'), el('p', 'sub', '상태는 그 통보문까지만 넣고 다시 계산한 것이라 그때 앱에 보인 것과 몇 분 다를 수 있습니다. ' + (any ? '문제의 구역만 펼쳐 두었습니다.' : '구역을 눌러 펼쳐 보세요.')),
            ...(lives.length ? lives : [el('p', 'sub', '구역이 없습니다.')]), el('h3', 'clhead', '결정하기'), Object.assign(el('div'), { id: 'bl-form' }), Object.assign(el('div', 'blfoot'), { id: 'bl-foot' }));
        blForm(box);
    };
    paint();
    blSrv('item?key=' + encodeURIComponent(key)).then((j) => {
        if (gen !== K.gen || K.key !== key) return;
        if (!j.item || !Array.isArray(j.units)) throw new Error('서버가 건이 아닌 답을 보냈습니다');
        K.d = j;
        if (K.s) {   // 같은 건으로 돌아왔다 — 고른 것은 그대로(받은 구역에 없는 것은 blChecked 가 뺀다). 고른 통보문 일시가 새 목록에 없으면 일시만 비운다(별도 검토 3)
            if (K.s.mode === 'list' && !(j.times || []).some((t) => blSame(t, K.s.pick))) { K.s.mode = ''; K.s.pick = null; }
            return;
        }
        const checked = {}; for (const u of j.item.suggest || []) if ((j.item.units || []).includes(u)) checked[u] = true;
        K.s = { checked, action: '', mode: '', pick: null, customDt: '', customKind: 'exact', bandDate: '', bandName: '' };
    }).catch((e) => { if (gen !== K.gen || K.key !== key) return Promise.reject(e); if (loginAgain(e)) return Promise.reject(e); K.derr = e.message; })
        .then(() => { if (gen === K.gen && K.key === key && adm.shown === 'bitem' && !$('s-adm').hidden) paint(); }, () => {});
}

/** 고른 구역(목록 순서). @returns {string[]} */
function blChecked() { const K = adm.bl; return K.d.units.filter((u) => K.s.checked[u.unit]).map((u) => u.unit); }
/** 고른 것이 바뀌었다 — 미리보기 · 알림을 비우고 결정하기를 다시 그린다. @param {HTMLElement} box */
function blChanged(box) { const K = adm.bl; K.sel++; K.pv = null; K.body = null; K.msg = ''; K.tone = 'bad'; blForm(box); }
/** 지금 연 건에 서버를 묻는 중인가('preview' | 'ask' | 'apply' | 'dismiss' 또는 false). @returns {string|false} */
function blBusy() { const K = adm.bl; return K.busy && K.busyKey === K.key ? K.busy : false; }
/** 통보문 일시 둘이 같은 것인가(글자와 시각 둘 다). @param {object} t @param {?object} p @returns {boolean} */
function blSame(t, p) { return !!p && t.text === p.text && (t.ms == null ? null : t.ms) === (p.ms == null ? null : p.ms); }
/** 그 건 화면이 지금 떠 있나(떠난 사이에 온 결과는 K.note 로만 남긴다 — 돌아와 같은 건을 열었으면 다시 그린다). @param {string} key @returns {boolean} */
function blOpen(key) { const K = adm.bl; return adm.shown === 'bitem' && K.key === key && !$('s-adm').hidden && !!$('bl-form') && !!K.d && K.d.item.key === key && !!K.s; }

/**
 * ③ 결정하기(1 해역 · 2 조치 · 3 일시 · 미리보기)와 아래 줄. 고른 것이 바뀔 때마다 이 부분만 다시 그린다(위 ⓪ · ① · ② 의 펼침은 그대로).
 * @param {HTMLElement} box [연계] ← drawBulletinItem · 누름 처리
 */
function blForm(box) {
    const K = adm.bl, d = K.d, s = K.s, form = $('bl-form'), foot = $('bl-foot');
    if (!form || !foot) return;
    if (K.done) {
        form.replaceChildren(el('div', 'card okc', null, [el('b', '', '저장했습니다 — 1분 안에 앱 화면과 알림에 반영됩니다'), el('p', 'sub', '되돌리려면 목록의 「결정함」에서 [되돌리기]를 누르세요.')]));
        foot.replaceChildren(Object.assign(el('button', 'main', '목록으로'), { type: 'button', onclick: () => go('m=bulletin') })); return;
    }
    const chk = blChecked(), acts = blCommon(d.units, chk);
    if (s.action && !acts.includes(s.action)) { s.action = ''; s.mode = ''; }
    // 1 해역 — 큰 해역 한 줄 아래 딸린 구역들. 큰 해역을 누르면 딸린 구역도 함께(따로 풀 수 있다)
    const zone = (u, label) => { const b = el('button', 'blzone' + (s.checked[u.unit] ? ' on' : ''), null, [el('b', '', (s.checked[u.unit] ? '✓ ' : '') + label), el('small', '', u.now || '')]); b.type = 'button'; b.dataset.unit = u.unit; b.setAttribute('aria-pressed', String(!!s.checked[u.unit]));
        b.onclick = () => { const on = !s.checked[u.unit]; s.checked[u.unit] = on; if (u.isParent) for (const x of d.units) if (!x.isParent && x.parent === u.unit) s.checked[x.unit] = on; blChanged(box); }; return b; };
    const groups = [], idx = {};
    for (const u of d.units) { const p = u.isParent ? u.unit : (u.parent || u.unit); if (!(p in idx)) { idx[p] = groups.length; groups.push({ p, head: null, kids: [] }); } if (u.isParent) groups[idx[p]].head = u; else groups[idx[p]].kids.push(u); }
    const step1 = el('div', 'card blstep', null, [el('b', '', '1 해역 고르기'), ...(!d.item.guess ? [el('p', 'sub warnt', '문장에서 해역을 찾지 못해 그 관서 해역 전부를 보입니다.')] : []),
        el('p', 'sub', ((d.item.suggest || []).length ? '미리 눌러 둔 것은 AI · 규칙이 읽은 구역입니다 — 통보문을 보고 맞는지 확인하세요.' : '미리 눌러 둔 해역이 없습니다 — 통보문을 보고 직접 고르세요.') + ' 큰 해역을 누르면 딸린 구역도 함께 눌립니다.'),
        ...groups.map((g) => el('div', 'blzg', null, [g.head ? zone(g.head, g.head.unit + ' (큰 해역)') : el('small', 'sub', g.p + ' 딸린 구역'), ...(g.kids.length ? [el('div', 'blkids', null, g.kids.map((k) => zone(k, blShort(k))))] : [])]))]);
    // 2 조치
    const any = {}; for (const u of d.units) if (s.checked[u.unit]) for (const a of u.actions || []) any[a] = true;
    const step2 = el('div', 'card blstep', null, [el('b', '', '2 조치 고르기'), ...(!chk.length ? [el('p', 'sub', '먼저 위에서 해역을 고르세요.')] : [
        ...(!acts.length ? [el('p', 'sub warnt', '고른 해역들의 상태가 서로 달라 한 번에 할 수 없습니다 — 상태가 같은 해역끼리 고르세요.')] : []),
        ...BL_ORDER.filter((a) => any[a]).map((a) => { const can = acts.includes(a), b = el('button', 'blopt' + (s.action === a ? ' on' : ''), null, [el('b', '', (s.action === a ? '✓ ' : '') + BL_ACT[a]), el('small', '', BL_DESC[a] + (can ? '' : ' — 고른 해역 중 이 조치를 할 수 없는 곳이 있습니다'))]);
            b.type = 'button'; b.disabled = !can; b.dataset.act = a; b.onclick = () => { s.action = a; s.mode = a === '해제' ? 'now' : ''; s.pick = null; blChanged(box); }; return b; })])]);
    // 3 일시
    const steps = [step1, step2];
    if (s.action) steps.push(el('div', 'card blstep', null, [el('b', '', '3 일시 고르기'), ...blTime(box)]));
    // 미리보기 결과
    const pv = K.pv, pvKids = [];
    if (pv && pv.ok) {
        pvKids.push(el('small', 'sub', '구역별로 어떻게 바뀌는지'), ...(pv.units || []).map((u) => el('div', 'blpvz' + (u.applied ? '' : ' dim'), null, [el('b', '', u.unit), el('div', 'blcmp2', null, [el('span', '', null, [el('small', 'sub', '지금'), document.createTextNode(u.before || '')]), el('span', 'blto', '→'), el('span', u.applied ? 'after' : '', null, [el('small', 'sub', '반영 뒤'), document.createTextNode(u.applied ? (u.after || '') : `걸리지 않음(${u.what || ''})`)])])])),
            el('small', 'sub', '나갈 알림'), ...((pv.pushes || []).length ? pv.pushes.map((p) => el('div', 'pvnote', null, [el('small', '', '알림 미리보기' + (p.childOnly ? ' · 딸린 구역 알림을 켠 사용자만' : '')), el('b', '', p.title || ''), el('p', '', p.body || '')])) : [el('p', 'sub', '나가는 알림 없음')]),
            ...((pv.notes || []).length ? [el('div', 'card clwarn', null, [el('b', '', '알아두세요'), ...pv.notes.map((n) => el('p', '', '· ' + n))])] : []));
    } else pvKids.push(el('p', 'sub', '조치를 고른 뒤 아래 [미리보기]를 누르면, 구역이 어떻게 바뀌고 어떤 알림이 나가는지 여기에 보입니다.'));
    if (K.msg) pvKids.push(el('p', 'card ' + (K.tone === 'warn' ? 'clwarn' : 'blbad'), K.msg));
    steps.push(el('div', 'card blstep', null, [el('b', '', (s.action ? '4' : '3') + ' 미리보기'), ...pvKids]));
    steps[steps.length - 1].id = 'bl-pv';
    form.replaceChildren(...steps);
    const busy = blBusy();
    if (busy) for (const x of form.querySelectorAll('button, input')) x.disabled = true;   // 묻는 동안에는 고른 것을 바꿀 수 없다 — 미리보기 · 묻는 창 · 보낸 것이 화면과 어긋나지 않게(별도 검토 1)
    // 아래 줄 — [미리보기] [반영](미리보기를 본 뒤에만) · [조치 필요 없음]. 앱이 이미 통보문대로면(same) [조치 필요 없음]을 초록으로 맨 위에
    const same = !!(d.compare && d.compare.verdict === 'same'), pvOk = !!(pv && pv.ok && pv.canApply && K.body);
    const bPv = Object.assign(el('button', '', busy === 'preview' ? '미리보는 중…' : '미리보기'), { type: 'button', onclick: () => blPreview(box) }); bPv.disabled = !s.action || !!busy; bPv.id = 'bl-preview';
    const bGo = Object.assign(el('button', 'main', busy === 'apply' ? '반영하는 중…' : '반영'), { type: 'button', onclick: () => blApply(box) }); bGo.disabled = !pvOk || !!busy; bGo.id = 'bl-apply';
    const bNo = Object.assign(el('button', same ? 'main blsame' : '', '조치 필요 없음 (목록에서 내리기)'), { type: 'button', onclick: () => blDismiss(box) }); bNo.disabled = !!busy; bNo.id = 'bl-dismiss';
    const hint = el('p', 'sub', pvOk ? '내용을 확인했으면 [반영]을 누르세요.' : same ? '앱이 이미 통보문대로입니다 — [조치 필요 없음]을 누르면 목록에서 내려갑니다.' : '고치려면 [미리보기] → [반영], 고칠 것이 없으면 [조치 필요 없음].');
    const row = el('div', 'blrow', null, [bPv, bGo]);
    foot.replaceChildren(hint, ...(same ? [bNo, row] : [row, bNo]));
}

/** 3 일시 — 통보문에 적힌 일시(해제는 「지금」도) · 직접 고르기(정확한 시각 / 해제예고는 날짜 + 시간대). @param {HTMLElement} box @returns {HTMLElement[]} */
function blTime(box) {
    const K = adm.bl, s = K.s, a = s.action, times = K.d.times || [], out = [];
    if (a === '예비취소' || a === '발표취소') return [el('p', 'sub', '이 조치는 일시를 고르지 않습니다.')];
    const opt = (on, title, sub, fn) => { const b = el('button', 'blopt' + (on ? ' on' : ''), null, [el('b', '', (on ? '✓ ' : '') + title), ...(sub ? [el('small', '', sub)] : [])]); b.type = 'button'; b.onclick = fn; return b; };
    out.push(el('small', 'sub', '통보문에 적힌 일시'));
    if (a === '해제') out.push(opt(s.mode === 'now', '지금', '바로 해제합니다', () => { s.mode = 'now'; s.pick = null; blChanged(box); }));
    const cand = times.map((t, i) => ({ t, i })).filter((x) => a === '해제예고' || x.t.ms != null);
    for (const x of cand) out.push(opt(s.mode === 'list' && blSame(x.t, s.pick), x.t.text || '', (x.t.ms != null ? blHm(x.t.ms) + ' · ' : '') + '출처: ' + (x.t.from || ''), () => { s.mode = 'list'; s.pick = { text: x.t.text, ms: x.t.ms == null ? null : x.t.ms }; blChanged(box); }));
    if (!cand.length) out.push(el('p', 'sub', '통보문에서 읽은 일시가 없습니다 — 아래에서 직접 고르세요.'));
    out.push(opt(s.mode === 'custom', '직접 고르기', '통보문에 없는 일시를 직접 정합니다', () => { s.mode = 'custom'; s.pick = null; blChanged(box); }));
    if (s.mode === 'custom') {
        // 글자를 칠 때는 다시 그리지 않는다(커서가 날아가지 않게) — 값만 적고 낡은 미리보기를 지운다. 칸을 떠날 때(change) 다시 그린다
        const field = (type, k) => { const i = el('input'); i.type = type; i.value = s[k]; i.dataset.bl = k; i.oninput = () => { s[k] = i.value; K.sel++; K.pv = null; K.body = null; const g = $('bl-apply'); if (g) g.disabled = true; }; i.onchange = () => { s[k] = i.value; blChanged(box); }; return i; };
        const kids = [];
        if (a === '해제예고') kids.push(el('div', 'seg', null, [['exact', '정확한 시각'], ['band', '날짜 + 시간대']].map(([k, t]) => { const b = el('button', '', t); b.type = 'button'; b.setAttribute('aria-pressed', String(s.customKind === k)); b.onclick = () => { s.customKind = k; blChanged(box); }; return b; })));
        if (a === '해제예고' && s.customKind === 'band') {
            kids.push(el('small', 'sub', '날짜'), field('date', 'bandDate'), el('small', 'sub', '시간대(통보문처럼 3시간 단위)'),
                el('div', 'blbands', null, BL_BANDS.map((b) => { const i = b.indexOf('('), x = el('button', s.bandName === b ? 'on' : '', null, [el('b', '', b.slice(0, i)), el('small', '', b.slice(i + 1, -1).replace(/시~/, '~'))]); x.type = 'button'; x.dataset.band = b; x.onclick = () => { s.bandName = b; blChanged(box); }; return x; })));
        } else kids.push(el('small', 'sub', '정확한 시각(한국 시각)'), field('datetime-local', 'customDt'));
        out.push(el('div', 'blcustom', null, kids));
    }
    return out;
}

/** 서버에 묻기 시작 / 끝. 끝나면 그 건 화면이 떠 있을 때 다시 그린다. @param {string} key @param {string|false} what */
function blSetBusy(key, what) { const K = adm.bl; K.busy = what; K.busyKey = what ? key : ''; }

/**
 * [미리보기] — 고른 것을 서버에 보내 구역별 변화 · 나갈 알림 · 안내를 받는다(저장하지 않는다).
 * 묻는 동안 고르기 칸은 잠긴다. 그래도 답이 왔을 때 고른 것(sel)이 바뀌었으면 그 답은 버린다 — 그 본문으로 [반영]이 켜지지 않게.
 * @param {HTMLElement} box @param {string} [note] 다시 보일 때 위에 적을 말 [연계] → POST …/preview
 */
async function blPreview(box, note) {
    const K = adm.bl, s = K.s, key = K.key; if (blBusy()) return;
    const b = blBody({ key, units: blChecked(), action: s.action, mode: s.mode, pick: s.mode === 'list' ? s.pick : null, customDt: s.customDt, customKind: s.customKind, bandDate: s.bandDate, bandName: s.bandName });
    if (b.error) { K.msg = b.error; K.tone = 'bad'; K.pv = null; K.body = null; blForm(box); return; }
    const sel = K.sel; blSetBusy(key, 'preview'); K.msg = ''; blForm(box);
    let pv = null, err = null;
    try { pv = await blSrv('preview', b.body); } catch (e) { err = e; }
    blSetBusy(key, false);
    if (err && loginAgain(err)) return;
    if (!blOpen(key)) return;
    if (K.sel !== sel) { K.pv = null; K.body = null; K.msg = '고른 것이 바뀌어 그 미리보기는 버렸습니다 — 다시 [미리보기]를 눌러 주세요.'; K.tone = 'warn'; }
    else if (err) { K.pv = null; K.body = null; K.msg = '미리보기를 만들지 못했습니다(' + err.message + ')'; K.tone = 'bad'; }
    else { K.pv = pv; K.body = b.body; K.msg = note || ''; K.tone = 'warn'; }
    blForm(box); const p = $('bl-pv'); if (p && p.scrollIntoView) p.scrollIntoView({ block: 'nearest' });
}

/**
 * [반영] — 한 번 더 묻고(무엇이 바뀌고 몇 개 알림이 나가는지), 미리보기 때의 본문 + 서명으로 보낸다. 서버가 「미리보기 뒤 상태가 바뀜」이면 미리보기를 다시 보인다.
 * 결과(반영함 · 거절 · 모름)는 언제나 목록 위 알림 줄(K.note)에도 남긴다 — 보내는 사이 화면을 떠났다 와도 결과를 놓치지 않게(별도 검토 2).
 * @param {HTMLElement} box [연계] → POST …/apply(실제 사용자 화면 · 푸시가 바뀐다)
 */
async function blApply(box) {
    const K = adm.bl, key = K.key, pv = K.pv, body = K.body, sel = K.sel;
    if (blBusy() || !pv || !pv.ok || !pv.canApply || !body) return;
    blSetBusy(key, 'ask'); blForm(box);
    const n = (pv.pushes || []).length;
    const ok = await askSheet({ title: '이 결정을 반영할까요?', sub: '사용자 특보 화면과 알림에 나갑니다. 1분 안에 반영됩니다.',
        boxes: [{ tone: 'warn', head: blDecision(Object.assign({}, body, pv.decision || {})), lines: [n ? `나갈 알림 ${n}개: ` + pv.pushes.map((p) => p.title).join(' · ') : '나가는 알림 없음(화면만 바뀝니다)'] }], go: '반영' });
    blSetBusy(key, false);
    if (!ok || !blOpen(key) || K.pv !== pv || K.sel !== sel) { if (blOpen(key)) blForm(box); return; }   // 취소 · 묻는 동안 화면이나 고른 것이 바뀜 — 보내지 않는다
    blSetBusy(key, 'apply'); blForm(box);
    let err = null;
    try { await blSrv('apply', Object.assign({}, body, { sig: pv.sig })); } catch (e) { err = e; }
    blSetBusy(key, false);
    if (err && loginAgain(err)) return;
    const name = `${(K.d && K.d.item.key === key && K.d.item.office) || ''} ${(K.d && K.d.item.key === key && K.d.item.ho) || ''}`.trim();
    if (!err) { K.note = `${name} — 반영했습니다. 1분 안에 앱 화면과 알림에 나갑니다.`; K.list = null; if (blOpen(key)) { K.done = true; blForm(box); } return; }
    if (err.changed) { K.note = ''; if (blOpen(key)) blPreview(box, '미리보기 뒤에 상태가 바뀌어 다시 보여 드립니다 — 내용을 확인하고 다시 [반영]을 눌러 주세요.'); else K.note = `${name} — 미리보기 뒤에 상태가 바뀌어 반영하지 않았습니다. 다시 미리보기부터 해 주세요.`; return; }
    K.msg = err.refused ? '반영하지 못했습니다(' + err.message + ')' : `반영됐는지 모릅니다(${err.message}) — 다시 누르기 전에 목록의 「결정함」에 이 건이 있는지 먼저 확인하세요.`;
    K.note = name + ' — ' + K.msg; K.tone = 'bad';
    if (blOpen(key)) { K.pv = null; K.body = null; blForm(box); }
}

/** [조치 필요 없음] — 한 번 묻고 손대지 않고 목록에서 내린다(앱 화면 · 알림은 바뀌지 않는다). 내리면 목록으로. @param {HTMLElement} box [연계] → POST …/dismiss */
async function blDismiss(box) {
    const K = adm.bl, key = K.key; if (blBusy()) return;
    blSetBusy(key, 'ask'); blForm(box);
    const ok = await askSheet({ title: '조치 필요 없음으로 내릴까요?', sub: '이 건을 손대지 않고 목록에서 내립니다. 앱 화면 · 알림은 바뀌지 않습니다.', boxes: [], go: '목록에서 내리기' });
    blSetBusy(key, false);
    if (!ok || !blOpen(key)) { if (blOpen(key)) blForm(box); return; }
    blSetBusy(key, 'dismiss'); blForm(box);
    let err = null;
    try { await blSrv('dismiss', { key }); } catch (e) { err = e; }
    blSetBusy(key, false);
    if (err && loginAgain(err)) return;
    if (!err) { K.note = '목록에서 내렸습니다.'; K.list = null; if (blOpen(key)) go('m=bulletin'); return; }
    K.msg = '내리지 못했습니다(' + err.message + ')'; K.tone = 'bad'; K.note = K.msg;
    if (blOpen(key)) blForm(box);
}
