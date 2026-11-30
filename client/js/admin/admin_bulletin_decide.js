/**
 * ============================================================================
 * 파일명: client/js/admin/admin_bulletin_decide.js
 * 역할  : 관리자 → 특보 관리 → 「통보문 관찰」 탭 맨 위의 「⚠ 관리자 확인 필요」 상자와 건 화면(겹쳐 뜨는 창).
 *         참고사항 AI 가 「관리자 확인 필요」로 넘긴 통보문을 목록으로 보이고, 건마다 통보문 원문 · 구역별 생애주기 표를 보여 준 뒤
 *         관리자가 해역 · 조치 · 일시를 골라 [미리보기] → [반영] 하게 한다. 반영은 저장만 하며 앱 화면·알림은 다음 분에 나간다.
 *         (사용자 확정 2026-11-30 「관리자가 판단하여 결정한 경우 그 결정을 반영할 수 있는 기능」 · 설계 local_server/services/bulletin_admin_decide.design.md)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : admin/admin.js (window.fetch 관리자 토큰 래퍼 — /api/admin/* 에 X-Admin-Token 자동 첨부) · shared/ui/wheel_date_picker.js (날짜·날짜시각 칸을 누르면 휠이 뜸 — 칸만 두면 된다) ·
 *                    core/backbutton.js (PopupStack — 있으면 뒤로가기로 창을 닫음)
 *  - 서버 API      : GET /api/admin/bulletin-decide/list · GET …/item?key= · POST …/preview · POST …/apply · POST …/dismiss · POST …/undo
 *                    (services/bulletin_admin_decide.js · routes/bulletin_watch.js — 관리자 토큰만)
 *  - 마크업        : 없음(admin_bulletin_watch.js 가 그린 #bw-decide-box 안에 그린다)
 *  - 나를 쓰는 곳  : admin/admin_bulletin_watch.js renderBulletinWatchAdminTab → window.__bdMount() · 검사 test_bulletin_decide_ui
 * [로드 순서] index2.html 에서 admin/admin_bulletin_watch.js 뒤(서로 window 로만 부르므로 순서가 바뀌어도 동작은 같다).
 * ============================================================================
 */
(function () {
    'use strict';

    var ACT_LABEL = { '예비취소': '예비특보 취소', '해제': '해제', '해제예고': '해제 예정 시각 바꾸기', '발효시각': '발효 시각 바꾸기', '발표취소': '발표 취소' };
    var ACT_ORDER = ['예비취소', '해제', '해제예고', '발효시각', '발표취소'];
    var BANDS = ['새벽', '오전', '오후', '밤'];
    var STATE_TONE = { '결정 대기': '251,191,36', '결정함': '52,211,153', '지나감': '154,167,180', '이미 반영됨': '96,165,250', '반영 안 함': '154,167,180', '참고': '154,167,180' };
    var SAVED_TEXT = '저장했습니다 — 1분 안에 앱 화면과 알림에 반영됩니다';

    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

    // ───────────────────────── 순수 함수(검사 대상) ─────────────────────────

    /** 시각(ms 숫자 또는 ISO 글자)을 ms 로. 못 읽으면 null. 예: toMs('2026-11-30T06:00:00.000Z') → 1796018400000 [연계] ← hm */
    function toMs(v) { if (v == null || v === '') return null; var n = typeof v === 'number' ? v : Date.parse(v); return isFinite(n) ? n : null; }
    /** KST 「MM-DD HH:MM」. 예: hm(Date.parse('2026-11-30T06:00:00Z')) → '11-30 15:00' · 없으면 '—'. [연계] ← 머리·건 줄·결정 글 */
    function hm(v) { var ms = toMs(v); return ms == null ? '—' : new Date(ms + 9 * 3600e3).toISOString().slice(5, 16).replace('T', ' '); }
    /**
     * datetime-local 값을 KST 로 풀어 ms 로 — 휴대폰 시간대와 무관하다.
     * 예: kstMs('2026-11-30T21:00') → 1796040000000(= 2026-11-30 21:00 KST) · 빈칸·이상한 값 → null
     * [연계] ← buildBody
     */
    function kstMs(v) {
        if (!v) return null;
        var s = String(v); if (s.length === 16) s += ':00';
        var ms = Date.parse(s + '+09:00');
        return isFinite(ms) ? ms : null;
    }
    /**
     * 체크한 구역들의 조치 중 모두에게 있는 것만(표시 순서 고정).
     * 예: commonActions([{unit:'A',actions:['해제','해제예고']},{unit:'B',actions:['해제예고']}], ['A','B']) → ['해제예고']
     * @param {Array<{unit:string, actions:string[]}>} units 건 화면의 구역들  @param {string[]} checked 체크한 구역 이름  @returns {string[]}
     * [연계] ← renderForm
     */
    function commonActions(units, checked) {
        var sel = (units || []).filter(function (u) { return checked.indexOf(u.unit) >= 0; });
        if (!sel.length) return [];
        var acc = sel[0].actions.slice();
        sel.slice(1).forEach(function (u) { acc = acc.filter(function (a) { return u.actions.indexOf(a) >= 0; }); });
        return ACT_ORDER.filter(function (a) { return acc.indexOf(a) >= 0; });
    }
    /** 목록을 상태별 묶음으로. 예: groupItems([{state:'결정 대기'},{state:'지나감'}]) → {wait:[…1], done:[], rest:[…1]} [연계] ← listHtml */
    function groupItems(items) {
        var g = { wait: [], done: [], rest: [] };
        (items || []).forEach(function (it) { (it.state === '결정 대기' ? g.wait : it.state === '결정함' ? g.done : g.rest).push(it); });
        return g;
    }
    /**
     * 목록 머리의 경고 줄들. 예: headNotes({stale:true, aiOff:true, aiFailed:[{…}]}) → [{tone:'bad',text:'⚠ 통보문 목록을 10분 넘게 못 받고 있습니다'}, …]
     * @param {object} h GET /list 의 head  @returns {Array<{tone:string,text:string}>}
     * [연계] ← listHtml
     */
    function headNotes(h) {
        var out = [];
        if (h.stale) out.push({ tone: 'bad', text: '⚠ 통보문 목록을 10분 넘게 못 받고 있습니다' });
        if (h.aiOff) out.push({ tone: 'warn', text: 'AI 해석이 꺼져 있습니다' });
        if ((h.aiFailed || []).length) out.push({ tone: 'bad', text: 'AI 가 읽지 못한 통보문 ' + h.aiFailed.length + '건 — 직접 읽어 보세요' });
        return out;
    }
    /** 요청이 실패했을 때 화면에 쓰는 문구(빈 목록과 실패가 같아 보이면 안 된다). 예: failText('HTTP 500') → '불러오지 못했습니다(HTTP 500)' */
    function failText(why) { return '불러오지 못했습니다(' + (why || '까닭을 알 수 없음') + ')'; }
    /**
     * 고른 것으로 미리보기·반영 본문을 만든다. 모자라면 { error }.
     * 해제예고는 통보문 글에서 고르면 ms 가 있을 때 timeMs · 없으면 timeText(글자 그대로), 직접 고르면 정확한 시각 → timeMs · 시간대 → band.
     * 예: buildBody({key:'k', units:['A'], action:'해제', mode:'custom', customDt:'2026-11-30T21:00'}) → { body:{key:'k', units:['A'], action:'해제', timeMs:1796040000000} }
     * @param {{key:string, units:string[], action:string, mode:string, pick:?{ms?:number,text:string}, customDt:string, customKind:string, bandDate:string, bandName:string}} s
     * @returns {{body?:object, error?:string}}
     * [연계] ← 미리보기·반영 버튼 / → POST /api/admin/bulletin-decide/preview · apply
     */
    function buildBody(s) {
        if (!s.units || !s.units.length) return { error: '해역을 하나 이상 고르세요.' };
        if (!s.action) return { error: '조치를 고르세요.' };
        var body = { key: s.key, units: s.units.slice(), action: s.action };
        var a = s.action, ms;
        if (a === '예비취소' || a === '발표취소') return { body: body };
        if (a === '해제') {
            if (s.mode === 'now' || !s.mode) return { body: body };
            ms = s.mode === 'list' ? (s.pick && s.pick.ms) : kstMs(s.customDt);
            if (ms == null) return { error: '해제 일시를 고르세요.' };
            body.timeMs = ms; return { body: body };
        }
        if (a === '발효시각') {
            ms = s.mode === 'list' ? (s.pick && s.pick.ms) : s.mode === 'custom' ? kstMs(s.customDt) : null;
            if (ms == null) return { error: '발효 시각을 고르세요.' };
            body.timeMs = ms; return { body: body };
        }
        if (a === '해제예고') {
            if (s.mode === 'list' && s.pick) { if (s.pick.ms != null) body.timeMs = s.pick.ms; else body.timeText = s.pick.text; return { body: body }; }
            if (s.mode === 'custom' && s.customKind === 'band') {
                if (!s.bandDate || BANDS.indexOf(s.bandName) < 0) return { error: '날짜와 시간대(새벽·오전·오후·밤)를 고르세요.' };
                body.band = { date: s.bandDate, name: s.bandName }; return { body: body };
            }
            if (s.mode === 'custom') { ms = kstMs(s.customDt); if (ms == null) return { error: '정확한 시각을 고르세요.' }; body.timeMs = ms; return { body: body }; }
            return { error: '바꿀 해제 예정 시각을 고르세요.' };
        }
        return { error: '알 수 없는 조치입니다.' };
    }
    /** 결정 한 줄 글. 예: decisionText({action:'해제', units:['A'], timeMs:…}) → '해제 · A · 11-30 21:00' */
    function decisionText(d) {
        var t = d.timeMs ? hm(d.timeMs) : (d.timeText || '');
        return (ACT_LABEL[d.action] || d.action) + ' · ' + (d.units || []).join(', ') + (t ? ' · ' + t : (d.action === '해제' ? ' · 지금' : ''));
    }

    // ───────────────────────── 그리기(문자열만 만든다) ─────────────────────────

    function btn(label, attrs, tone, off) {
        return '<button type="button" ' + attrs + (off ? ' disabled' : '') + ' style="padding:6px 11px;margin:6px 6px 0 0;border-radius:8px;border:1px solid rgba(' + tone + ',' + (off ? '0.2' : '0.5') + ');background:rgba(' + tone + ',0.12);color:rgb(' + tone + ');font-size:0.8rem;cursor:' + (off ? 'not-allowed' : 'pointer') + ';opacity:' + (off ? '0.45' : '1') + '">' + esc(label) + '</button>';
    }
    function pill(state) { var t = STATE_TONE[state] || '154,167,180'; return '<span style="display:inline-block;padding:1px 7px;border-radius:10px;font-size:0.72rem;border:1px solid rgba(' + t + ',0.6);color:rgb(' + t + ')">' + esc(state) + '</span>'; }
    var TONE_COLOR = { bad: '#f87171', warn: '#f0b35a' };

    /** 건 한 줄. [연계] ← listHtml */
    function itemHtml(it) {
        var dec = '';
        if (it.state === '결정함' && it.decision) {
            var ap = (it.decision.applied || []).map(function (x) { return esc(x.unit) + ' ' + (x.ok ? '<span style="color:#34d399">걸림</span>' : '<span style="color:#9aa7b4">걸리지 않음(' + esc(x.what || '') + ')</span>'); }).join(' · ');
            dec = '<div style="margin-top:4px;font-size:0.78rem;color:#34d399">결정: ' + esc(decisionText(it.decision)) + ' (' + esc(hm(it.decision.at)) + ')</div>'
                + (ap ? '<div style="font-size:0.76rem;color:#cdd6e0">' + ap + '</div>' : '')
                + btn('되돌리기', 'data-bd="undo" data-id="' + esc(it.decision.id) + '"', '248,113,113');
        }
        return '<div style="border-top:1px solid #2a3340;padding:8px 0">'
            + '<div data-bd="open" data-key="' + esc(it.key) + '" style="cursor:pointer">'
            + '<div style="font-size:0.8rem;color:#cdd6e0"><b>' + esc(it.office) + ' ' + esc(it.ho) + '</b> · 입력 ' + esc(hm(it.inMs)) + ' · ' + esc(it['종류']) + ' · ' + esc(it['해역표현'] || '해역 표현 없음') + ' ' + pill(it.state) + '</div>'
            + '<div style="font-size:0.78rem;color:#9aa7b4;margin-top:2px">「' + esc(it['근거문장']) + '」</div>'
            + '<div style="font-size:0.76rem;color:#f0b35a;margin-top:2px">넘어온 까닭: ' + esc(it['까닭']) + '</div></div>' + dec + '</div>';
    }
    /**
     * 목록 상자의 안쪽 HTML(머리 · 결정 대기 · 결정함 · 접힌 나머지).
     * @param {object} j GET /list 응답  @returns {string}
     * [연계] ← mount · 검사
     */
    function listHtml(j) {
        var h = j.head || {}, g = groupItems(j.items);
        var out = '<div style="font-size:0.8rem;color:#9aa7b4">참고사항 AI 마지막 해석 ' + esc(hm(h.aiLastAt)) + ' · 통보문 목록 마지막 수신 ' + esc(hm(h.listsOkMs || null)) + '</div>';
        headNotes(h).forEach(function (n) { out += '<div style="font-size:0.8rem;color:' + TONE_COLOR[n.tone] + ';margin-top:3px"><b>' + esc(n.text) + '</b></div>'; });
        (h.aiFailed || []).forEach(function (f) { out += '<div style="font-size:0.76rem;color:#f87171;margin-left:8px">· ' + esc(f.office) + ' ' + esc(f.ho) + ' (입력 ' + esc(String(f.tmIn || '').slice(5, 16)) + ')</div>'; });
        out += '<div style="margin-top:6px"><b style="color:#fbbf24;font-size:0.85rem">결정 대기 ' + g.wait.length + '건</b></div>';
        out += g.wait.length ? g.wait.map(itemHtml).join('') : '<div style="font-size:0.8rem;color:#9aa7b4;padding:6px 0">결정을 기다리는 건이 없습니다.</div>';
        if (g.done.length) out += '<div style="margin-top:8px"><b style="color:#34d399;font-size:0.85rem">결정함 ' + g.done.length + '건</b></div>' + g.done.map(itemHtml).join('');
        if (g.rest.length) out += '<details style="margin-top:8px"><summary style="cursor:pointer;font-size:0.82rem;color:#9aa7b4">지나감 · 이미 반영됨 · 반영 안 함 · 참고 ' + g.rest.length + '건 (눌러서 펼침)</summary>' + g.rest.map(itemHtml).join('') + '</details>';
        return out;
    }
    function boxHtml(inner) {
        return '<div style="background:#161b22;border:1px solid #2a3340;border-radius:10px;padding:10px 12px;margin:10px 0"><div style="font-weight:700;color:#cdd6e0;font-size:0.9rem;margin-bottom:4px">⚠ 관리자 확인 필요 '
            + btn('새로 고침', 'data-bd="refresh"', '96,165,250') + '</div>' + inner + '</div>';
    }

    /** 글에서 근거 문장을 강조. 못 찾으면 그냥 글. [연계] ← detailHtml */
    function markText(text, sentence) {
        var i = sentence ? String(text).indexOf(sentence) : -1;
        if (i < 0) return esc(text);
        return esc(text.slice(0, i)) + '<mark style="background:#fbbf24;color:#111;padding:0 2px">' + esc(sentence) + '</mark>' + esc(text.slice(i + sentence.length));
    }
    /** 구역별 생애주기 표 한 개. [연계] ← detailHtml */
    function lifeHtml(u) {
        var head = '<th>통보문 입력 시각</th><th>통보문</th><th>무슨 일</th><th>통보문에 적힌 글(이 구역 줄)</th><th>그 통보문까지로 다시 계산한 상태</th>';
        var rows = (u.rows || []).map(function (r) {
            return '<tr' + (r.mine ? ' style="background:rgba(251,191,36,0.16);font-weight:700"' : '') + '><td>' + esc(r.time) + '</td><td>' + esc(r.office) + ' ' + esc(r.ho) + (r.mine ? ' ◀ 문제의 통보문' : '') + '</td><td>' + esc(r.act || '') + '</td><td>'
                + ((r.lines || []).length ? r.lines.map(esc).join('<br>') : '<span style="color:#9aa7b4">(이 구역을 말한 줄 없음)</span>') + '</td><td>' + esc(r.state) + '</td></tr>';
        }).join('');
        return '<details style="margin:6px 0"><summary style="cursor:pointer;font-size:0.82rem;color:#cdd6e0"><b>' + esc(u.unit) + '</b>' + (u.isParent ? '' : ' <span style="color:#9aa7b4">(' + esc(u.parent) + ' 딸린 구역)</span>') + ' · 지금: ' + esc(u.now) + '</summary>'
            + '<div style="overflow-x:auto;-webkit-overflow-scrolling:touch"><table class="bd-tbl" style="border-collapse:collapse;min-width:640px;width:100%;font-size:0.76rem;color:#cdd6e0"><tr style="color:#9aa7b4;text-align:left">' + head + '</tr>' + rows + '</table></div></details>';
    }
    var TBL_CSS = '<style>.bd-tbl th,.bd-tbl td{border:1px solid #2a3340;padding:4px 6px;vertical-align:top}</style>';

    /** 미리보기 결과 HTML. [연계] ← 미리보기 버튼 · 검사 */
    function pvHtml(pv) {
        if (!pv.ok) return '<div style="color:#f87171;font-size:0.82rem">' + esc(pv.error || '미리보기를 만들지 못했습니다.') + '</div>';
        var out = '<div style="font-size:0.82rem;color:#cdd6e0"><b>미리보기</b></div>';
        out += (pv.units || []).map(function (u) {
            return '<div style="font-size:0.8rem;margin:3px 0;' + (u.applied ? '' : 'opacity:0.5;') + '"><b>' + esc(u.unit) + '</b> : ' + esc(u.before) + ' → ' + (u.applied ? '<b style="color:#34d399">' + esc(u.after) + '</b>' : '걸리지 않음(' + esc(u.what || '') + ')') + '</div>';
        }).join('');
        out += '<div style="margin-top:6px;font-size:0.8rem;color:#cdd6e0"><b>나갈 알림</b></div>';
        out += (pv.pushes || []).length ? pv.pushes.map(function (p) { return '<div style="font-size:0.78rem;margin:2px 0;padding:4px 8px;border-left:3px solid #60a5fa;color:#cdd6e0"><b>' + esc(p.title) + '</b>' + (p.childOnly ? ' <span style="color:#9aa7b4">(딸린 구역 알림을 켠 사용자만)</span>' : '') + '<br>' + esc(p.body).replace(/\n/g, '<br>') + '</div>'; }).join('') : '<div style="font-size:0.78rem;color:#9aa7b4">나가는 알림 없음</div>';
        out += (pv.notes || []).map(function (n) { return '<div style="font-size:0.76rem;color:#f0b35a;margin-top:3px">· ' + esc(n) + '</div>'; }).join('');
        return out;
    }

    // ───────────────────────── 서버 부르기 ─────────────────────────

    /**
     * 관리자 창구 호출 — 절대 던지지 않고 { ok:false, error } 로 돌려준다(실패를 조용히 삼키지 않으려고 호출한 쪽이 error 를 화면에 쓴다).
     * 예: api('GET','/api/admin/bulletin-decide/list') → { ok:true, head:{…}, items:[…] } | { ok:false, error:'HTTP 401 …' }
     * [연계] ← mount · openItem · 미리보기·반영·되돌리기·반영 안 함
     */
    function api(method, url, body) {
        var o = { method: method, cache: 'no-store' };
        if (body) { o.headers = { 'Content-Type': 'application/json' }; o.body = JSON.stringify(body); }
        return fetch(url, o).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (j) {
                if (!r.ok || j.ok === false) { j.ok = false; j.error = j.error || (r.status === 401 || r.status === 403 ? '관리자 로그인이 필요합니다 — HTTP ' + r.status : 'HTTP ' + r.status); } else j.ok = true;
                return j;
            });
        }).catch(function (e) { return { ok: false, error: '서버에 닿지 못했습니다 — ' + ((e && e.message) || e) }; });
    }
    var BASE = '/api/admin/bulletin-decide/';

    // ───────────────────────── 목록 상자 ─────────────────────────

    function closest(t, attr) { while (t && t.getAttribute) { if (t.getAttribute(attr) != null) return t; t = t.parentNode; } return null; }

    /**
     * 목록 상자를 불러와 그린다. 실패하면 「불러오지 못했습니다(까닭)」.
     * [연계] ← admin_bulletin_watch.js renderBulletinWatchAdminTab(window.__bdMount) · 새로 고침 · 반영·되돌리기 뒤
     */
    function mount() {
        var el = document.getElementById('bw-decide-box'); if (!el) return Promise.resolve();
        if (!el.innerHTML) el.innerHTML = boxHtml('<div style="font-size:0.8rem;color:#9aa7b4">불러오는 중…</div>');
        el.onclick = function (e) {
            var b = closest(e.target, 'data-bd'); if (!b) return;
            var k = b.getAttribute('data-bd');
            if (k === 'refresh') mount();
            else if (k === 'open') openItem(b.getAttribute('data-key'));
            else if (k === 'undo') undoDecision(b.getAttribute('data-id'));
        };
        return api('GET', BASE + 'list').then(function (j) {
            var now = document.getElementById('bw-decide-box'); if (!now) return;
            now.innerHTML = boxHtml(j.ok ? listHtml(j) : '<div style="font-size:0.84rem;color:#f87171"><b>' + esc(failText(j.error)) + '</b></div>');
        });
    }
    function undoDecision(id) {
        if (!window.confirm('이 결정을 되돌립니다. 되돌아가며 생기는 바뀜도 앱 화면과 알림에 나갈 수 있습니다. 되돌릴까요?')) return;
        api('POST', BASE + 'undo', { id: id }).then(function (j) { if (!j.ok) window.alert('되돌리지 못했습니다(' + j.error + ')'); else window.alert('되돌렸습니다 — 1분 안에 앱 화면과 알림에 반영됩니다'); mount(); });
    }

    // ───────────────────────── 건 화면(겹쳐 뜨는 창) ─────────────────────────

    var S = null, modal = null;   // S = 지금 열린 건의 화면 상태

    function closeModal() {
        if (modal && modal.parentNode) modal.parentNode.removeChild(modal);
        modal = null; S = null;
        try { if (window.PopupStack) window.PopupStack.remove('bulletin-decide'); } catch (e) { /* 없어도 된다 */ }
    }
    function openModal() {
        if (modal) return modal;
        modal = document.createElement('div');
        modal.style.cssText = 'position:fixed;inset:0;z-index:10010;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.7)';
        modal.onclick = onModalClick; modal.onchange = onModalChange; modal.oninput = onModalChange;
        document.body.appendChild(modal);
        try { if (window.PopupStack) window.PopupStack.push('bulletin-decide', closeModal); } catch (e) { /* 없어도 된다 */ }
        return modal;
    }
    function shell(inner) {
        return '<div style="background:#0f1419;border:1px solid #2a3340;border-radius:12px;width:min(960px,96vw);max-height:92vh;overflow:auto;padding:12px 14px;color:#cdd6e0;-webkit-overflow-scrolling:touch">'
            + '<div style="display:flex;justify-content:space-between;align-items:center"><b>⚠ 관리자 확인 필요 — 건 화면</b>' + btn('닫기', 'data-bd="close"', '154,167,180') + '</div>' + inner + '</div>';
    }
    /** 건 화면을 연다. [연계] ← 목록 줄 누름 / → GET /api/admin/bulletin-decide/item */
    function openItem(key) {
        openModal().innerHTML = shell('<div style="font-size:0.84rem;color:#9aa7b4;padding:14px 0">불러오는 중…</div>');
        api('GET', BASE + 'item?key=' + encodeURIComponent(key)).then(function (d) {
            if (!modal) return;
            if (!d.ok) { modal.innerHTML = shell('<div style="color:#f87171;font-size:0.86rem;padding:14px 0"><b>' + esc(failText(d.error)) + '</b></div>'); return; }
            var it = d.item, checked = {};
            // 처음 체크 = 서버가 준 추천(suggest — AI 구역 판독이 고른 구역, 없으면 규칙이 풀어 본 구역)만. 추천이 없으면 아무것도 체크하지 않는다
            //   (관련 구역을 전부 체크해 두면 문장이 딸린 구역 하나만 말한 건에서 큰 해역까지 한 번에 반영될 수 있다).
            (it.suggest || []).forEach(function (u) { if ((it.units || []).indexOf(u) >= 0) checked[u] = true; });
            S = { d: d, key: key, checked: checked, action: '', mode: '', pickIdx: -1, customDt: '', customKind: 'exact', bandDate: '', bandName: '', pv: null, body: null, msg: '', done: false };
            modal.innerHTML = shell(detailHtml(d) + '<div id="bd-form"></div>');
            renderForm();
        });
    }
    function detailHtml(d) {
        var it = d.item;
        var out = TBL_CSS + '<div style="margin:8px 0;padding:8px 10px;border:1px solid #fbbf24;border-radius:8px"><div style="font-size:0.78rem;color:#9aa7b4">' + esc(it.office) + ' ' + esc(it.ho) + ' · 입력 ' + esc(hm(it.inMs)) + ' ' + pill(it.state) + '</div>'
            + '<div style="font-size:0.9rem;margin-top:4px"><mark style="background:#fbbf24;color:#111;padding:0 2px">' + esc(it['근거문장']) + '</mark></div>'
            + '<div style="font-size:0.78rem;color:#cdd6e0;margin-top:4px">AI 가 읽은 값: ' + esc(it['종류']) + ' · ' + esc(it['해역표현'] || '해역 표현 없음') + (it['시간_전'] ? ' · 바뀌기 전 ' + esc(it['시간_전']) : '') + (it['시간_후'] ? ' · 바뀐 시각 ' + esc(it['시간_후']) : '') + '</div>'
            + '<div style="font-size:0.78rem;color:#f0b35a;margin-top:2px">넘어온 까닭: ' + esc(it['까닭']) + '</div></div>';
        out += '<details style="margin:6px 0"><summary style="cursor:pointer;font-size:0.84rem"><b>통보문 원문</b></summary>' + ((d.sections || []).length ? d.sections.map(function (s) {
            return '<div style="margin:6px 0"><div style="font-size:0.76rem;color:#9aa7b4">[' + esc(s.label) + ']</div><div style="white-space:pre-wrap;font-size:0.8rem">' + markText(s.text, it['근거문장']) + '</div></div>';
        }).join('') : '<div style="font-size:0.8rem;color:#9aa7b4">통보문 원문을 찾지 못했습니다(보관 기간이 지났을 수 있습니다).</div>') + '</details>';
        out += '<div style="margin-top:8px;font-size:0.84rem"><b>구역별 생애주기</b> <span style="font-size:0.74rem;color:#9aa7b4">(상태 칸은 그 통보문까지만 넣고 다시 계산한 것이라 그때 앱에 보인 것과 몇 분 다를 수 있습니다)</span></div>';
        out += (d.units || []).map(lifeHtml).join('') || '<div style="font-size:0.8rem;color:#9aa7b4">구역이 없습니다.</div>';
        return out;
    }
    function checkedList() { return S.d.units.filter(function (u) { return S.checked[u.unit]; }).map(function (u) { return u.unit; }); }
    function radio(name, val, checked, label) { return '<label style="display:block;font-size:0.8rem;margin:3px 0"><input type="radio" name="' + name + '" value="' + esc(val) + '"' + (checked ? ' checked' : '') + '> ' + label + '</label>'; }
    /** 결정 양식(해역 · 조치 · 일시 · 미리보기·반영) — 고른 것이 바뀔 때마다 다시 그린다. [연계] ← openItem · onModalChange */
    function renderForm() {
        var f = document.getElementById('bd-form'); if (!f || !S) return;
        var d = S.d, it = d.item, chk = checkedList(), acts = commonActions(d.units, chk);
        if (S.action && acts.indexOf(S.action) < 0) { S.action = ''; S.mode = ''; }
        if (S.done) { f.innerHTML = '<div style="margin:10px 0;padding:10px;border:1px solid #34d399;border-radius:8px;color:#34d399;font-size:0.9rem"><b>' + esc(SAVED_TEXT) + '</b></div>'; return; }
        var out = '<div style="margin-top:10px;border-top:2px solid #2a3340;padding-top:8px"><b style="font-size:0.9rem">결정하기</b></div>';
        out += '<div style="margin-top:6px;font-size:0.82rem"><b>① 해역</b></div>';
        if (!it.guess) out += '<div style="font-size:0.76rem;color:#f0b35a">문장에서 해역을 찾지 못해 그 관서 해역 전부를 보입니다.</div>';
        out += '<div style="font-size:0.76rem;color:#9aa7b4">' + ((it.suggest || []).length ? '미리 체크된 것은 AI·규칙이 읽은 구역입니다 — 통보문을 보고 맞는지 확인하세요.' : '미리 체크된 해역이 없습니다 — 통보문을 보고 직접 고르세요.') + '</div>';
        out += d.units.map(function (u) { return '<label style="display:block;font-size:0.8rem;margin:2px 0 2px ' + (u.isParent ? 0 : 20) + 'px"><input type="checkbox" data-bd-unit="' + esc(u.unit) + '"' + (S.checked[u.unit] ? ' checked' : '') + '> ' + esc(u.unit) + (u.isParent ? '' : ' <span style="color:#9aa7b4">(딸린 구역)</span>') + ' <span style="color:#9aa7b4">— ' + esc(u.now) + '</span></label>'; }).join('');
        out += '<div style="margin-top:8px;font-size:0.82rem"><b>② 조치</b></div>';
        if (!chk.length) out += '<div style="font-size:0.78rem;color:#9aa7b4">먼저 해역을 고르세요.</div>';
        else if (!acts.length) out += '<div style="font-size:0.78rem;color:#f0b35a">고른 해역들의 상태가 서로 달라 한 번에 할 수 없습니다 — 상태가 같은 해역끼리 고르세요.</div>';
        else out += acts.map(function (a) { return radio('bd-act', a, S.action === a, esc(ACT_LABEL[a])); }).join('');
        if (S.action) out += '<div style="margin-top:8px;font-size:0.82rem"><b>③ 일시</b></div>' + timeHtml();
        var pvOk = S.pv && S.pv.ok && S.pv.canApply;
        out += '<div style="margin-top:8px">' + btn('미리보기', 'data-bd="preview"', '96,165,250', !S.action) + btn('반영', 'data-bd="apply"', '52,211,153', !pvOk) + btn('반영 안 함', 'data-bd="dismiss"', '154,167,180') + '</div>';
        if (S.msg) out += '<div style="margin-top:6px;font-size:0.82rem;color:#f87171"><b>' + esc(S.msg) + '</b></div>';
        if (S.pv) out += '<div style="margin-top:8px;padding:8px 10px;border:1px solid #2a3340;border-radius:8px">' + pvHtml(S.pv) + '</div>';
        f.innerHTML = out;
    }
    function timeHtml() {
        var d = S.d, a = S.action, times = d.times || [], out = '';
        if (a === '예비취소' || a === '발표취소') return '<div style="font-size:0.78rem;color:#9aa7b4">이 조치는 일시를 고르지 않습니다.</div>';
        var cand = times.map(function (t, i) { return { t: t, i: i }; }).filter(function (x) { return a === '해제예고' || x.t.ms != null; });
        if (a === '해제') out += radio('bd-mode', 'now', S.mode === 'now', '지금');
        out += cand.map(function (x) { return radio('bd-mode', 'list:' + x.i, S.mode === 'list' && S.pickIdx === x.i, esc(x.t.text) + (x.t.ms != null ? ' (' + esc(hm(x.t.ms)) + ')' : '') + ' <span style="color:#9aa7b4">— 출처: ' + esc(x.t.from) + '</span>'); }).join('');
        if (!cand.length) out += '<div style="font-size:0.76rem;color:#9aa7b4">통보문에서 읽은 일시가 없습니다 — 직접 고르세요.</div>';
        out += radio('bd-mode', 'custom', S.mode === 'custom', '직접 고르기');
        if (S.mode === 'custom') {
            if (a === '해제예고') out += '<div style="margin-left:20px">' + radio('bd-ckind', 'exact', S.customKind === 'exact', '정확한 시각') + radio('bd-ckind', 'band', S.customKind === 'band', '시간대(통보문처럼 새벽·오전·오후·밤)') + '</div>';
            if (a === '해제예고' && S.customKind === 'band') {
                out += '<div style="margin-left:20px"><input type="date" data-bd-in="bandDate" value="' + esc(S.bandDate) + '" style="padding:5px;background:#161b22;color:#cdd6e0;border:1px solid #2a3340;border-radius:6px"> '
                    + '<select data-bd-in="bandName" style="padding:5px;background:#161b22;color:#cdd6e0;border:1px solid #2a3340;border-radius:6px"><option value="">시간대</option>' + BANDS.map(function (b) { return '<option' + (S.bandName === b ? ' selected' : '') + '>' + b + '</option>'; }).join('') + '</select></div>';
            } else out += '<div style="margin-left:20px"><input type="datetime-local" data-bd-in="customDt" value="' + esc(S.customDt) + '" style="padding:5px;background:#161b22;color:#cdd6e0;border:1px solid #2a3340;border-radius:6px"> <span style="font-size:0.74rem;color:#9aa7b4">한국 시각</span></div>';
        }
        return out;
    }
    function selection() {
        var times = S.d.times || [];
        return { key: S.key, units: checkedList(), action: S.action, mode: S.mode, pick: S.mode === 'list' ? times[S.pickIdx] || null : null, customDt: S.customDt, customKind: S.customKind, bandDate: S.bandDate, bandName: S.bandName };
    }
    function onModalChange(e) {
        if (!S) return;
        var t = e.target, changed = false;
        if (t.hasAttribute && t.hasAttribute('data-bd-unit')) {
            var name = t.getAttribute('data-bd-unit'), u = S.d.units.filter(function (x) { return x.unit === name; })[0];
            S.checked[name] = t.checked;
            if (u && u.isParent) S.d.units.forEach(function (x) { if (!x.isParent && x.parent === name) S.checked[x.unit] = t.checked; });   // 큰 해역을 체크하면 딸린 구역도 함께(따로 풀 수 있다)
            changed = true;
        } else if (t.name === 'bd-act') { S.action = t.value; S.mode = S.action === '해제' ? 'now' : ''; S.pickIdx = -1; changed = true; }
        else if (t.name === 'bd-mode') { if (t.value.indexOf('list:') === 0) { S.mode = 'list'; S.pickIdx = +t.value.slice(5); } else S.mode = t.value; changed = true; }
        else if (t.name === 'bd-ckind') { S.customKind = t.value; changed = true; }
        else if (t.hasAttribute && t.hasAttribute('data-bd-in')) { S[t.getAttribute('data-bd-in')] = t.value; if (e.type === 'change') changed = true; else { S.pv = null; S.body = null; } }
        if (changed) { S.pv = null; S.body = null; S.msg = ''; renderForm(); }
    }
    function runPreview(note) {
        var b = buildBody(selection());
        if (b.error) { S.msg = b.error; S.pv = null; renderForm(); return; }
        S.msg = ''; S.body = b.body;
        return api('POST', BASE + 'preview', b.body).then(function (pv) { if (!S) return; S.pv = pv; if (note && pv.ok) S.msg = note; if (!pv.ok) S.body = null; renderForm(); });
    }
    function doApply() {
        if (!S.pv || !S.pv.ok || !S.pv.canApply || !S.body) return;
        if (!window.confirm('이 결정은 사용자 화면과 알림에 나갑니다. 반영할까요?')) return;
        var body = Object.assign({}, S.body, { sig: S.pv.sig });
        api('POST', BASE + 'apply', body).then(function (j) {
            if (!S) return;
            if (j.ok) { S.done = true; renderForm(); mount(); return; }
            if (j.changed) { runPreview('미리보기 뒤에 상태가 바뀌어 다시 보여 드립니다 — 내용을 확인하고 다시 [반영]을 눌러 주세요.'); return; }
            S.msg = '반영하지 못했습니다(' + j.error + ')'; renderForm();
        });
    }
    function doDismiss() {
        if (!window.confirm('이 건을 손대지 않고 목록에서 내립니다. 계속할까요?')) return;
        api('POST', BASE + 'dismiss', { key: S.key }).then(function (j) { if (!S) return; if (j.ok) { closeModal(); mount(); } else { S.msg = '내리지 못했습니다(' + j.error + ')'; renderForm(); } });
    }
    function onModalClick(e) {
        var b = closest(e.target, 'data-bd');
        if (!b) { if (e.target === modal) closeModal(); return; }
        var k = b.getAttribute('data-bd');
        if (k === 'close') closeModal();
        else if (!S) return;
        else if (k === 'preview') runPreview();
        else if (k === 'apply') doApply();
        else if (k === 'dismiss') doDismiss();
    }

    window.__bdMount = mount;
    window.__bdPure = { toMs: toMs, hm: hm, kstMs: kstMs, commonActions: commonActions, groupItems: groupItems, headNotes: headNotes, failText: failText, buildBody: buildBody, listHtml: listHtml, pvHtml: pvHtml, decisionText: decisionText, lifeHtml: lifeHtml, markText: markText, api: api, SAVED_TEXT: SAVED_TEXT };   // 검사용
})();
