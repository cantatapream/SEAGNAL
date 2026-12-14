/**
 * ============================================================================
 * 파일명: client/js/admin/admin_bulletin_decide.js
 * 역할  : 관리자 → 특보 관리 → 「통보문 관찰」 탭 맨 위의 「⚠ 관리자 확인 필요」 카드 목록과 건 화면(아래에서 올라오는 창).
 *         참고사항 AI 가 「관리자 확인 필요」로 넘긴 통보문을 건마다 카드 한 장으로 보이고, 건 화면에서는
 *         ⓪통보문과 지금 앱 견주기(통보문이 말하는 것 / 지금 앱에 보이는 것 / 같다·다르다) ①무슨 건인가 ②구역별 지금 상태
 *         ③결정하기(1 해역 → 2 조치 → 3 일시 → 4 미리보기) 차례로 보여 준 뒤
 *         아래 고정 줄의 [미리보기] → [반영] 또는 [조치 필요 없음](손대지 않고 목록에서 내림)으로 마친다. 반영은 저장만 하며 앱 화면·알림은 다음 분에 나간다.
 *         (⓪과 [조치 필요 없음] 버튼 — 사용자 2026-12-08 「지금 앱상에는 어떻게 반영되어 있는지가 보여야」 「이거 조치할 필요 없다 … 하는 기능이 없는 것 같아」.
 *          종전에는 지금 상태가 접힌 줄의 작은 회색 글씨였고, 내리는 길은 밑줄 글씨 「반영 안 함」뿐이었다.)
 *         조치할 것이 없는 건(앱이 이미 통보문대로 · 견줄 특보 없음)은 [조치 필요 없음] 버튼을 그리지 않는다 — 접힌 묶음에 이력으로만 남는다(사용자 2026-12-14, footHtml).
 *         (사용자 확정 2026-11-30 「관리자가 판단하여 결정한 경우 그 결정을 반영할 수 있는 기능」 · 설계 local_server/services/bulletin_admin_decide.design.md)
 *         모양(2026-11-30 사용자 「앱 스타일에 맞게 개선」): 어두운 반투명 카드·알약(둥근 칩)·주황 그라데이션 주 버튼 등 앱 본 화면
 *         (forecast/alerts/render.js 의 카드·칩·버튼, index2.html 의 모달) 색과 모서리를 가져왔다. 서버 규격·요청 본문은 그대로.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : admin/admin.js (window.fetch 관리자 토큰 래퍼 — /api/admin/* 에 X-Admin-Token 자동 첨부) · shared/ui/wheel_date_picker.js (날짜·날짜시각 칸을 누르면 휠이 뜸 — 칸만 두면 된다) ·
 *                    core/backbutton.js (PopupStack — 있으면 뒤로가기로 창을 닫음)
 *  - 서버 API      : GET /api/admin/bulletin-decide/list · GET …/item?key= · POST …/preview · POST …/apply · POST …/dismiss · POST …/undo
 *                    (services/bulletin_admin_decide.js · routes/bulletin_watch.js — 관리자 토큰만)
 *  - 마크업        : 없음(admin_bulletin_watch.js 가 그린 #bw-decide-box 안에 그린다). 스타일은 이 파일이 글에 같이 넣는 <style>(이름은 전부 bd- 로 시작).
 *  - 나를 쓰는 곳  : admin/admin_bulletin_watch.js renderBulletinWatchAdminTab → window.__bdMount() · 검사 test_bulletin_decide_ui
 * [로드 순서] index2.html 에서 admin/admin_bulletin_watch.js 뒤(서로 window 로만 부르므로 순서가 바뀌어도 동작은 같다).
 * ============================================================================
 */
(function () {
    'use strict';

    var ACT_LABEL = { '예비취소': '예비특보 취소', '해제': '해제', '해제예고': '해제 예정 시각 바꾸기', '발효시각': '발효 시각 바꾸기', '발표취소': '발표 취소' };
    var ACT_DESC = { '예비취소': '아직 발효 전인 예비특보를 없앱니다', '해제': '이 구역의 특보를 끝냅니다', '해제예고': '해제 예정 글자만 바꿉니다', '발효시각': '특보가 시작되는 시각만 바꿉니다', '발표취소': '아직 발효 전인 특보를 없앱니다' };
    var ACT_ORDER = ['예비취소', '해제', '해제예고', '발효시각', '발표취소'];
    //   해제 예정 시각을 시간대로 고를 때의 여덟 칸 — 통보문 [내용] 칸의 「해제 예고:」 글자 그대로(3시간 단위). 서버 bulletin_admin_decide.js BANDS 의 이름과 같아야 한다(다르면 서버가 거절).
    //   사용자 2026-12-11 「1, 2 권장대로」 — 종전 6시간 네 칸(새벽·오전·오후·밤)으로는 통보문이 쓰는 「밤(21시~24시)」를 고를 수 없었다.
    var BANDS = ['새벽(00시~03시)', '새벽(03시~06시)', '아침(06시~09시)', '오전(09시~12시)', '낮(12시~15시)', '늦은 오후(15시~18시)', '저녁(18시~21시)', '밤(21시~24시)'];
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
     * 관리자 알림(푸시)을 못 보낸 건이 있으면(notifyFailed) 그 수도 알린다.
     * @param {object} h GET /list 의 head  @returns {Array<{tone:string,text:string}>}
     * [연계] ← listHtml
     */
    function headNotes(h) {
        var out = [];
        if (h.stale) out.push({ tone: 'bad', text: '통보문 목록을 10분 넘게 못 받고 있습니다', warnIcon: true });
        if (h.aiOff) out.push({ tone: 'warn', text: 'AI 해석이 꺼져 있습니다' });
        if ((h.aiFailed || []).length) out.push({ tone: 'bad', text: 'AI 가 읽지 못한 통보문 ' + h.aiFailed.length + '건 — 직접 읽어 보세요' });
        if (h.notifyFailed > 0) out.push({ tone: 'bad', text: '관리자 알림을 못 보낸 건 ' + h.notifyFailed + '건 — 이 화면에서 직접 확인하세요' });
        return out;
    }
    /** 요청이 실패했을 때 화면에 쓰는 문구(빈 목록과 실패가 같아 보이면 안 된다). 예: failText('HTTP 500') → '불러오지 못했습니다(HTTP 500)' */
    function failText(why) { return '불러오지 못했습니다(' + (why || '까닭을 알 수 없음') + ')'; }
    /**
     * 「넘어온 까닭」 글의 내부 칸 이름을 화면에서만 쉬운 말로(서버 글자는 그대로).
     * 예: friendlyReason('바뀐 해제 시각(시간_후)이 시각 꼴이 아니거나') → '바뀐 해제 시각이 시각 꼴이 아니거나'
     * [연계] ← itemHtml · detailHtml
     */
    function friendlyReason(t) {
        return String(t == null ? '' : t).replace(/\s*\((?:시간_후|시간_전)\)/g, '').replace(/시간_후/g, '바뀐 시각').replace(/시간_전/g, '바뀌기 전 시각').replace(/\bsuggest\b/g, '추천 구역');
    }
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
                if (!s.bandDate || BANDS.indexOf(s.bandName) < 0) return { error: '날짜와 시간대를 고르세요.' };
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

    // ───────────────────────── 스타일(앱 본 화면의 카드·칩·버튼 색을 가져옴) ─────────────────────────

    /*
     * 색·모양 출처: 카드 바탕 rgba(30,40,60,0.6) + 글자 #e6edf3 / 흐린 글자 #8b949e (forecast/alerts/render.js 641·1046행) ·
     * 알약 모서리 16px (render.js 1188행 구역 칩) · 주황 그라데이션 주 버튼 #ffd54f→#ff9800→#f57c00 (render.js 1247행) ·
     * 강조 파랑 #60a5fa (index2.html 1663행) · 창 바탕 #1e2435 + 흰 8% 테두리 (index2.html 2809행) · 경고 주황 #ffb74d(render.js 1073행).
     */
    var BD_CSS = '<style>'
        + '.bd-root{--c-card:rgba(30,40,60,0.6);--c-line:rgba(255,255,255,0.1);--c-ink:#e6edf3;--c-dim:#8b949e;--c-blue:#60a5fa;--c-warn:#ffb74d;--c-ok:#69f0ae;--c-bad:#f87171;color:var(--c-ink);font-size:0.85rem;line-height:1.45;text-align:left}'
        + '.bd-root *{box-sizing:border-box}'
        + '.bd-root button{font-family:inherit}'
        + '.bd-box{background:#161b26;border:1px solid var(--c-line);border-radius:14px;padding:12px;margin:10px 0}'
        + '.bd-title{display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:800;font-size:0.95rem}'
        + '.bd-dim{color:var(--c-dim);font-size:0.74rem}'
        + '.bd-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:34px;padding:6px 12px;border-radius:16px;border:1px solid rgba(96,165,250,0.5);background:rgba(96,165,250,0.12);color:var(--c-blue);font-size:0.8rem;font-weight:600;cursor:pointer}'
        + '.bd-btn[disabled]{opacity:0.4;cursor:not-allowed}'
        + '.bd-danger{border-color:rgba(248,113,113,0.5);background:rgba(248,113,113,0.1);color:var(--c-bad);min-height:30px;padding:4px 12px;font-size:0.76rem}'
        + '.bd-sec{display:flex;align-items:center;gap:6px;margin:14px 2px 6px;font-weight:800;font-size:0.85rem}'
        + '.bd-sec i{display:inline-block;width:8px;height:8px;border-radius:50%}'
        + '.bd-card{display:block;background:var(--c-card);border:1px solid var(--c-line);border-radius:12px;padding:11px 12px;margin:8px 0}'
        + '.bd-card.wait{border-color:rgba(255,183,77,0.45)}'
        + '.bd-open{display:block;cursor:pointer;-webkit-tap-highlight-color:rgba(255,255,255,0.08)}'
        + '.bd-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap}'
        + '.bd-who{font-weight:700;font-size:0.82rem}'
        + '.bd-arrow{margin-left:auto;color:var(--c-dim);font-size:1.3rem;line-height:1}'
        + '.bd-badge{display:inline-block;padding:2px 9px;border-radius:12px;font-size:0.7rem;font-weight:700;border:1px solid rgba(139,148,158,0.5);color:#b6bec8;background:rgba(139,148,158,0.12)}'
        + '.bd-badge.wait{border-color:rgba(255,183,77,0.7);color:#ffb74d;background:rgba(255,167,38,0.14)}'
        + '.bd-badge.done{border-color:rgba(105,240,174,0.6);color:#69f0ae;background:rgba(105,240,174,0.12)}'
        + '.bd-sent{margin:8px 0 6px;font-size:0.86rem;line-height:1.5;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;cursor:pointer}'
        + '.bd-sent.open{display:block;-webkit-line-clamp:unset}'
        + '.bd-moreh{font-size:0.7rem;color:var(--c-blue);cursor:pointer;margin:-2px 0 6px}'
        + '.bd-sent.open + .bd-moreh{display:none}'
        + '.bd-chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:2px}'
        + '.bd-chip{display:inline-block;padding:3px 10px;border-radius:14px;font-size:0.74rem;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.12);color:#d5dbe2}'
        + '.bd-chip.kind{background:rgba(68,138,255,0.16);border-color:rgba(68,138,255,0.4);color:#9cc2ff}'
        + '.bd-sub{margin-top:6px;font-size:0.72rem;color:var(--c-dim);line-height:1.45}'
        + '.bd-sub.warn{color:var(--c-warn)} .bd-sub.bad{color:var(--c-bad)}'
        + '.bd-decided{margin-top:8px;padding:8px 10px;border-radius:10px;background:rgba(105,240,174,0.08);border:1px solid rgba(105,240,174,0.3)}'
        + '.bd-decided b{color:var(--c-ok);font-size:0.8rem}'
        + '.bd-note{margin-top:8px;padding:8px 10px;border-radius:10px;font-size:0.78rem;line-height:1.5}'
        + '.bd-note.bad{background:rgba(248,113,113,0.1);border:1px solid rgba(248,113,113,0.4);color:#fca5a5}'
        + '.bd-note.warn{background:rgba(255,193,7,0.1);border:1px solid rgba(255,193,7,0.4);color:#ffd98a}'
        + '.bd-fold{margin-top:10px;border:1px solid var(--c-line);border-radius:12px;background:rgba(30,40,60,0.4);padding:0 12px}'
        + '.bd-fold>summary{display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;padding:11px 0;font-size:0.8rem;color:#c3cad2;font-weight:600;list-style:none}'
        + '.bd-fold>summary::-webkit-details-marker{display:none}'
        + '.bd-fold>summary:after{content:"▾";color:var(--c-dim);flex:0 0 auto}'
        + '.bd-fold[open]>summary:after{content:"▴"}'
        + '.bd-fold .bd-fbody{padding:0 0 10px}'
        // 건 화면 창(아래에서 올라오는 창)
        + '.bd-back{position:fixed;inset:0;z-index:10010;display:flex;align-items:flex-end;justify-content:center;background:rgba(0,0,0,0.65)}'
        + '.bd-sheet{display:flex;flex-direction:column;width:min(560px,100vw);max-height:94vh;background:#1e2435;border:1px solid rgba(255,255,255,0.08);border-radius:18px 18px 0 0;box-shadow:0 -8px 30px rgba(0,0,0,0.5)}'
        + '.bd-shead{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;border-bottom:1px solid var(--c-line);flex:0 0 auto}'
        + '.bd-sbody{flex:1 1 auto;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:4px 14px 18px}'
        + '.bd-sfoot{flex:0 0 auto;padding:10px 14px calc(10px + env(safe-area-inset-bottom,0px));border-top:1px solid var(--c-line);background:#1a2030}'
        + '.bd-hl{background:#fbbf24;color:#111;padding:0 2px;border-radius:2px}'
        + '.bd-quote{margin:8px 0 6px;font-size:0.92rem;line-height:1.55;font-weight:600}'
        // 결정하기 단계
        + '.bd-step{margin-top:14px;padding:12px;border-radius:12px;background:var(--c-card);border:1px solid var(--c-line)}'
        + '.bd-sh{display:flex;align-items:center;gap:8px;font-weight:800;font-size:0.88rem;margin-bottom:8px}'
        + '.bd-n{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:linear-gradient(135deg,#ffd54f,#ff9800);color:#1a1e2e;font-size:0.76rem;font-weight:800}'
        + '.bd-zgroup{margin:8px 0;padding:8px;border-radius:12px;border:1px solid var(--c-line);background:rgba(0,0,0,0.18)}'
        + '.bd-zone{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;text-align:left;padding:8px 10px;border-radius:12px;border:1.5px solid rgba(255,255,255,0.14);border-left-width:4px;background:rgba(255,255,255,0.05);color:var(--c-ink);cursor:pointer}'
        + '.bd-zone .bd-zt{flex:1;min-width:0}'
        + '.bd-zone b{display:block;font-size:0.84rem}'
        + '.bd-zone small{display:block;font-size:0.68rem;color:var(--c-dim);line-height:1.35;margin-top:1px}'
        + '.bd-tick{flex:0 0 auto;width:20px;height:20px;border-radius:50%;border:1.5px solid rgba(255,255,255,0.3);display:inline-flex;align-items:center;justify-content:center;font-size:0.72rem;color:transparent}'
        + '.bd-zone.on{border-color:#60a5fa;background:rgba(96,165,250,0.16)} .bd-zone.on .bd-tick{background:#60a5fa;border-color:#60a5fa;color:#0b1220}'
        + '.bd-kids{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:6px}'
        + '.bd-kids .bd-zone{min-height:48px;padding:6px 8px;gap:6px}'
        + '.bd-kids .bd-zone b{font-size:0.78rem}'
        + '.bd-t0{border-left-color:rgba(255,255,255,0.25)} .bd-t1{border-left-color:#ffd54f} .bd-t2{border-left-color:#ff9800} .bd-t3{border-left-color:#ef5350}'
        + '.bd-opt{display:flex;align-items:flex-start;gap:10px;width:100%;min-height:52px;text-align:left;margin:6px 0;padding:10px 12px;border-radius:12px;border:1.5px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.05);color:var(--c-ink);cursor:pointer}'
        + '.bd-opt .bd-ot{flex:1;min-width:0}'
        + '.bd-opt b{display:block;font-size:0.9rem}'
        + '.bd-opt small{display:block;font-size:0.72rem;color:var(--c-dim);margin-top:2px;line-height:1.4}'
        + '.bd-opt .bd-tick{margin-top:1px}'
        + '.bd-opt.on{border-color:#60a5fa;background:rgba(96,165,250,0.16)} .bd-opt.on .bd-tick{background:#60a5fa;border-color:#60a5fa;color:#0b1220}'
        + '.bd-opt[disabled]{opacity:0.4;cursor:not-allowed}'
        + '.bd-opt.big b{font-size:1rem}'
        + '.bd-seg{display:flex;gap:6px;margin:6px 0}'
        + '.bd-seg .bd-pill{flex:1}'
        + '.bd-seg4{display:grid;grid-template-columns:repeat(4,1fr)}'
        + '.bd-seg4 .bd-pill{word-break:keep-all}'
        + '.bd-pill{min-height:40px;padding:6px 8px;border-radius:20px;border:1.5px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.06);color:var(--c-ink);font-size:0.82rem;font-weight:600;cursor:pointer;text-align:center}'
        + '.bd-pill small{display:block;font-size:0.64rem;color:var(--c-dim);font-weight:400}'
        + '.bd-pill.on{border-color:#60a5fa;background:rgba(96,165,250,0.2);color:#bcd8ff}'
        + '.bd-in{display:block;width:100%;min-height:44px;margin:6px 0;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,0.2);background:#12182a;color:var(--c-ink);font-size:0.95rem;color-scheme:dark}'
        + '.bd-custom{margin:-2px 0 6px;padding:8px 10px;border-radius:0 0 12px 12px;background:rgba(0,0,0,0.2)}'
        // 미리보기
        + '.bd-cmp{display:grid;grid-template-columns:1fr auto 1fr;align-items:stretch;gap:6px;margin:6px 0}'
        + '.bd-cmp>div{padding:8px 9px;border-radius:10px;background:rgba(255,255,255,0.05);border:1px solid var(--c-line);font-size:0.76rem;line-height:1.4}'
        + '.bd-cmp>div.after{background:rgba(105,240,174,0.1);border-color:rgba(105,240,174,0.45)}'
        + '.bd-cmp small{display:block;font-size:0.66rem;color:var(--c-dim);margin-bottom:2px}'
        + '.bd-cmp .bd-to{align-self:center;color:var(--c-dim);background:none;border:none;padding:0;font-size:1.1rem}'
        + '.bd-zname{margin-top:8px;font-weight:700;font-size:0.82rem}'
        + '.bd-push{display:flex;gap:9px;margin:6px 0;padding:10px 11px;border-radius:14px;background:#2b3345;border:1px solid rgba(255,255,255,0.12);box-shadow:0 2px 10px rgba(0,0,0,0.35)}'
        + '.bd-push .ic{flex:0 0 auto;width:30px;height:30px;border-radius:8px;background:linear-gradient(135deg,#448aff,#1e3c72);display:flex;align-items:center;justify-content:center;font-size:0.9rem}'
        + '.bd-push b{display:block;font-size:0.86rem}'
        + '.bd-push p{margin:2px 0 0;font-size:0.78rem;color:#cfd6df;line-height:1.45}'
        + '.bd-push .tag{display:inline-block;margin-top:4px;font-size:0.66rem;color:var(--c-dim)}'
        // 생애주기 타임라인
        + '.bd-tl{overflow-x:auto;-webkit-overflow-scrolling:touch}'
        + '.bd-tr{margin:6px 0;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,0.04);border-left:3px solid rgba(255,255,255,0.2);font-size:0.76rem}'
        + '.bd-tr.mine{background:rgba(251,191,36,0.14);border-left-color:#fbbf24}'
        + '.bd-tr .l{margin-top:3px;color:#c3cad2;word-break:break-word}'
        + '.bd-foot-row{display:flex;gap:8px;align-items:stretch}'
        + '.bd-foot-row .bd-btn{min-height:46px;border-radius:23px;font-size:0.9rem}'
        + '.bd-go{flex:1.5;border:none;background:linear-gradient(135deg,#ffd54f,#ff9800,#f57c00);color:#1a1e2e;box-shadow:0 2px 8px rgba(255,152,0,0.3);font-weight:800}'
        + '.bd-go[disabled]{background:rgba(255,255,255,0.1);color:#8b949e;box-shadow:none;opacity:1}'
        + '.bd-prev{flex:1}'
        + '.bd-none{display:flex;width:100%;min-height:46px;border-radius:23px;font-size:0.9rem;font-weight:700;border:1px solid rgba(255,255,255,0.35);background:rgba(255,255,255,0.08);color:var(--c-ink)}'
        + '.bd-none.same{border:none;background:linear-gradient(135deg,#69f0ae,#2ecc71);color:#10231a;font-weight:800;box-shadow:0 2px 8px rgba(46,204,113,0.3)}'
        + '.bd-vs{border-radius:12px;border:1px solid var(--c-line);background:var(--c-card);padding:11px 12px;margin:8px 0}'
        + '.bd-vs.same{border-color:rgba(105,240,174,0.6)}.bd-vs.diff{border-color:rgba(255,152,0,0.7)}'
        + '.bd-vs h5{margin:0 0 3px;font-size:0.7rem;font-weight:700;color:var(--c-dim)}'
        + '.bd-vs .say{font-size:0.95rem;font-weight:800;line-height:1.45;margin-bottom:10px;word-break:break-word}'
        + '.bd-vs .say small{display:block;font-size:0.74rem;font-weight:500;color:var(--c-dim)}'
        + '.bd-vs .row{display:flex;gap:8px;align-items:flex-start;padding:7px 9px;margin:4px 0;border-radius:10px;background:rgba(255,255,255,0.05);font-size:0.86rem;line-height:1.45}'
        + '.bd-vs .row b{display:block;font-weight:800;word-break:break-word}'
        + '.bd-vs .row small{display:block;font-size:0.72rem;color:var(--c-dim)}'
        + '.bd-vs .mk{flex:none;min-width:44px;text-align:center;font-size:0.72rem;font-weight:800;padding:2px 6px;border-radius:9px;margin-top:1px}'
        + '.bd-vs .mk.s{background:rgba(105,240,174,0.18);color:#69f0ae}.bd-vs .mk.d{background:rgba(255,152,0,0.2);color:#ffb74d}.bd-vs .mk.n{background:rgba(255,255,255,0.08);color:var(--c-dim)}'
        + '.bd-vs .row.n{opacity:0.65}'
        + '.bd-verdict{margin-top:10px;padding:9px 11px;border-radius:10px;font-size:0.9rem;font-weight:800;line-height:1.45;background:rgba(255,255,255,0.06)}'
        + '.bd-verdict small{display:block;font-weight:500;font-size:0.76rem;margin-top:2px;color:#c3cad2}'
        + '.bd-verdict.same{background:rgba(105,240,174,0.14);color:#69f0ae}.bd-verdict.diff{background:rgba(255,152,0,0.16);color:#ffb74d}'
        + '</style>';

    // ───────────────────────── 그리기(문자열만 만든다) ─────────────────────────

    function badge(state) { return '<span class="bd-badge' + (state === '결정 대기' ? ' wait' : state === '결정함' ? ' done' : '') + '">' + esc(state) + '</span>'; }
    /** 구역 이름을 짧게(큰 해역 이름이 앞에 붙은 딸린 구역은 앞을 뗀다). 예: shortUnit({unit:'제주도서부앞바다중남서연안바다', parent:'제주도서부앞바다', isParent:false}) → '남서연안바다' [연계] ← 해역 칩 · 생애주기 */
    function shortUnit(u) {
        if (u.isParent || !u.parent || String(u.unit).indexOf(u.parent) !== 0) return u.unit;
        return String(u.unit).slice(u.parent.length).replace(/^\s*중\s*/, '') || u.unit;
    }

    /** 건 카드 한 장. [연계] ← listHtml */
    function itemHtml(it) {
        var sent = String(it['근거문장'] == null ? '' : it['근거문장']);
        var dec = '';
        if (it.state === '결정함' && it.decision) {
            var ap = (it.decision.applied || []).map(function (x) { return esc(x.unit) + ' ' + (x.ok ? '<span style="color:#69f0ae">걸림</span>' : '<span style="color:#8b949e">걸리지 않음(' + esc(x.what || '') + ')</span>'); }).join(' · ');
            dec = '<div class="bd-decided"><b>결정: ' + esc(decisionText(it.decision)) + '</b> <span class="bd-dim">(' + esc(hm(it.decision.at)) + ')</span>'
                + (ap ? '<div class="bd-sub" style="color:#cdd6e0">' + ap + '</div>' : '')
                + '<div style="margin-top:6px"><button type="button" class="bd-btn bd-danger" data-bd="undo" data-id="' + esc(it.decision.id) + '">되돌리기</button></div></div>';
        }
        var nt = '';
        if (it.state === '결정 대기') {
            if (it.notified && /못 보냄/.test(it.notified.result || '')) nt = '<div class="bd-sub bad">관리자 알림을 보내지 못했습니다 — 이 화면에서 확인하세요</div>';
            else if (!it.notified && it.notifyTries > 0) nt = '<div class="bd-sub warn">관리자 알림 ' + esc(it.notifyTries) + '번 못 보냄 — 다시 보내는 중</div>';
        }
        return '<div class="bd-card' + (it.state === '결정 대기' ? ' wait' : '') + '">'
            + '<div class="bd-open" data-bd="open" data-key="' + esc(it.key) + '">'
            + '<div class="bd-top">' + badge(it.state) + '<span class="bd-who">' + esc(it.office) + ' ' + esc(it.ho) + '</span><span class="bd-dim">· ' + esc(hm(it.inMs)) + '</span><span class="bd-arrow">›</span></div>'
            + '<div class="bd-sent" data-bd="more">「' + esc(sent) + '」</div>' + (sent.length > 60 ? '<div class="bd-moreh" data-bd="more">펼치기 ▾</div>' : '')
            + '<div class="bd-chips"><span class="bd-chip kind">' + esc(it['종류']) + '</span><span class="bd-chip">' + esc(it['해역표현'] || '해역 표현 없음') + '</span></div>'
            + '<div class="bd-sub warn">넘어온 까닭: ' + esc(friendlyReason(it['까닭'])) + '</div>'
            + (it.zoneAi ? '<div class="bd-sub">AI 구역 판독 결과: ' + esc(it.zoneAi) + '</div>' : '')
            + nt + '</div>' + dec + '</div>';
    }
    /**
     * 목록 상자의 안쪽 HTML(머리 · 결정 대기 · 결정함 · 접힌 나머지).
     * @param {object} j GET /list 응답  @returns {string}
     * [연계] ← mount · 검사
     */
    function listHtml(j) {
        var h = j.head || {}, g = groupItems(j.items);
        var out = '<div class="bd-dim">참고사항 AI 마지막 해석 ' + esc(hm(h.aiLastAt)) + ' · 통보문 목록 마지막 수신 ' + esc(hm(h.listsOkMs || null)) + '</div>';
        headNotes(h).forEach(function (n) { out += '<div class="bd-note ' + (n.tone === 'bad' ? 'bad' : 'warn') + '" style="margin-top:6px"><b>' + (n.warnIcon ? '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ' : '') + esc(n.text) + '</b></div>'; });
        (h.aiFailed || []).forEach(function (f) { out += '<div class="bd-sub bad" style="margin-left:8px">· ' + esc(f.office) + ' ' + esc(f.ho) + ' (입력 ' + esc(String(f.tmIn || '').slice(5, 16)) + ')</div>'; });
        out += '<div class="bd-sec" style="color:#ffb74d"><i style="background:#ffb74d"></i>결정 대기 ' + g.wait.length + '건</div>';
        out += g.wait.length ? g.wait.map(itemHtml).join('') : '<div class="bd-card bd-dim" style="text-align:center">결정을 기다리는 건이 없습니다.</div>';
        if (g.done.length) out += '<div class="bd-sec" style="color:#69f0ae"><i style="background:#69f0ae"></i>결정함 ' + g.done.length + '건</div>' + g.done.map(itemHtml).join('');
        if (g.rest.length) out += '<details class="bd-fold"><summary>지나감 · 이미 반영됨 · 반영 안 함 · 참고 ' + g.rest.length + '건 (눌러서 펼침)</summary><div class="bd-fbody">' + g.rest.map(itemHtml).join('') + '</div></details>';
        return out;
    }
    function boxHtml(inner) {
        return BD_CSS + '<div class="bd-root bd-box"><div class="bd-title"><span><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> 관리자 확인 필요</span><button type="button" class="bd-btn" data-bd="refresh">새로 고침</button></div>' + inner + '</div>';
    }

    /** 글에서 근거 문장을 강조. 못 찾으면 그냥 글. [연계] ← detailHtml */
    function markText(text, sentence) {
        var i = sentence ? String(text).indexOf(sentence) : -1;
        if (i < 0) return esc(text);
        return esc(text.slice(0, i)) + '<mark class="bd-hl" style="background:#fbbf24;color:#111;padding:0 2px">' + esc(sentence) + '</mark>' + esc(text.slice(i + sentence.length));
    }
    /** 구역별 생애주기 한 개(눌러 펼침). open 이 참이면 처음부터 펼친다. [연계] ← detailHtml */
    function lifeHtml(u, open) {
        var rows = (u.rows || []).map(function (r) {
            return '<div class="bd-tr' + (r.mine ? ' mine' : '') + '"><div><b>' + esc(r.time) + '</b> · ' + esc(r.office) + ' ' + esc(r.ho) + (r.act ? ' · ' + esc(r.act) : '') + (r.mine ? ' <span class="bd-badge wait">◀ 문제의 통보문</span>' : '') + '</div>'
                + '<div class="l">' + ((r.lines || []).length ? r.lines.map(esc).join('<br>') : '<span class="bd-dim">(이 구역을 말한 줄 없음)</span>') + '</div>'
                + '<div class="bd-dim" style="margin-top:3px">그 통보문까지로 다시 계산한 상태: ' + esc(r.state) + '</div></div>';
        }).join('');
        return '<details class="bd-fold"' + (open ? ' open' : '') + '><summary><span style="min-width:0"><b>' + esc(shortUnit(u)) + '</b>' + (u.isParent ? '' : ' <span class="bd-dim">(' + esc(u.parent) + ' 딸린 구역)</span>') + '<div class="bd-dim" style="font-weight:400;margin-top:1px">지금: ' + esc(u.now) + '</div></span></summary>'
            + '<div class="bd-tl bd-fbody" style="overflow-x:auto">' + rows + '</div></details>';
    }

    /** 미리보기 결과 HTML — 구역별 「지금 → 반영 뒤」 비교 · 실제 푸시처럼 생긴 알림 · 노란 안내 상자. [연계] ← renderForm · 검사 */
    function pvHtml(pv) {
        if (!pv.ok) return '<div class="bd-note bad" style="margin-top:0">' + esc(pv.error || '미리보기를 만들지 못했습니다.') + '</div>';
        var out = '<div class="bd-dim" style="margin-bottom:2px">구역별로 어떻게 바뀌는지</div>';
        out += (pv.units || []).map(function (u) {
            return '<div style="' + (u.applied ? '' : 'opacity:0.5;') + '"><div class="bd-zname">' + esc(u.unit) + '</div>'
                + '<div class="bd-cmp"><div><small>지금</small>' + esc(u.before) + '</div><span class="bd-to">→</span><div class="after"><small>반영 뒤</small>'
                + (u.applied ? '<b style="color:#69f0ae">' + esc(u.after) + '</b>' : '걸리지 않음(' + esc(u.what || '') + ')') + '</div></div></div>';
        }).join('');
        out += '<div class="bd-dim" style="margin-top:10px">나갈 알림</div>';
        out += (pv.pushes || []).length ? pv.pushes.map(function (p) { return '<div class="bd-push"><span class="ic"><i class="fa-solid fa-bell" aria-hidden="true"></i></span><div><b>' + esc(p.title) + '</b><p>' + esc(p.body).replace(/\n/g, '<br>') + '</p>' + (p.childOnly ? '<span class="tag">딸린 구역 알림을 켠 사용자만 받습니다</span>' : '') + '</div></div>'; }).join('') : '<div class="bd-card bd-dim" style="margin:6px 0">나가는 알림 없음</div>';
        if ((pv.notes || []).length) out += '<div class="bd-note warn"><b>알아두세요</b>' + pv.notes.map(function (n) { return '<div style="margin-top:3px">· ' + esc(n) + '</div>'; }).join('') + '</div>';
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
        if (!el.innerHTML) el.innerHTML = boxHtml('<div class="bd-dim" style="padding:8px 0">불러오는 중…</div>');
        el.onclick = function (e) {
            var b = closest(e.target, 'data-bd'); if (!b) return;
            var k = b.getAttribute('data-bd');
            if (k === 'refresh') mount();
            else if (k === 'more') { var card = closest(b, 'data-key'); var s = card && card.querySelector('.bd-sent'); if (s) s.classList.toggle('open'); }   // 근거 문장 펼침/접기(카드는 열지 않는다)
            else if (k === 'open') openItem(b.getAttribute('data-key'));
            else if (k === 'undo') undoDecision(b.getAttribute('data-id'));
        };
        return api('GET', BASE + 'list').then(function (j) {
            var now = document.getElementById('bw-decide-box'); if (!now) return;
            now.innerHTML = boxHtml(j.ok ? listHtml(j) : '<div class="bd-note bad"><b>' + esc(failText(j.error)) + '</b></div>');
        });
    }
    function undoDecision(id) {
        if (!window.confirm('이 결정을 되돌립니다. 되돌아가며 생기는 바뀜도 앱 화면과 알림에 나갈 수 있습니다. 되돌릴까요?')) return;
        api('POST', BASE + 'undo', { id: id }).then(function (j) { if (!j.ok) window.alert('되돌리지 못했습니다(' + j.error + ')'); else window.alert('되돌렸습니다 — 1분 안에 앱 화면과 알림에 반영됩니다'); mount(); });
    }

    // ───────────────────────── 건 화면(아래에서 올라오는 창) ─────────────────────────

    var S = null, modal = null;   // S = 지금 열린 건의 화면 상태

    function closeModal() {
        if (modal && modal.parentNode) modal.parentNode.removeChild(modal);
        modal = null; S = null;
        try { if (window.PopupStack) window.PopupStack.remove('bulletin-decide'); } catch (e) { /* 없어도 된다 */ }
    }
    function openModal() {
        if (modal) return modal;
        modal = document.createElement('div');
        modal.className = 'bd-back';
        modal.onclick = onModalClick; modal.onchange = onModalChange; modal.oninput = onModalChange;
        document.body.appendChild(modal);
        try { if (window.PopupStack) window.PopupStack.push('bulletin-decide', closeModal); } catch (e) { /* 없어도 된다 */ }
        return modal;
    }
    /** 창 틀 — 위(제목·닫기) · 가운데(스크롤) · 아래 고정 줄. [연계] ← openItem */
    function shell(inner, foot) {
        return BD_CSS + '<div class="bd-root bd-sheet"><div class="bd-shead"><b style="font-size:0.95rem"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> 관리자 확인 필요</b><button type="button" class="bd-btn" data-bd="close">닫기</button></div>'
            + '<div class="bd-sbody" id="bd-body">' + inner + '</div>' + (foot ? '<div class="bd-sfoot" id="bd-foot">' + foot + '</div>' : '') + '</div>';
    }
    /** 건 화면을 연다. [연계] ← 목록 카드 누름 / → GET /api/admin/bulletin-decide/item */
    function openItem(key) {
        openModal().innerHTML = shell('<div class="bd-dim" style="padding:18px 0">불러오는 중…</div>');
        api('GET', BASE + 'item?key=' + encodeURIComponent(key)).then(function (d) {
            if (!modal) return;
            if (!d.ok) { modal.innerHTML = shell('<div class="bd-note bad"><b>' + esc(failText(d.error)) + '</b></div>'); return; }
            var it = d.item, checked = {};
            // 처음 체크 = 서버가 준 추천(suggest — AI 구역 판독이 고른 구역, 없으면 규칙이 풀어 본 구역)만. 추천이 없으면 아무것도 체크하지 않는다
            //   (관련 구역을 전부 체크해 두면 문장이 딸린 구역 하나만 말한 건에서 큰 해역까지 한 번에 반영될 수 있다).
            (it.suggest || []).forEach(function (u) { if ((it.units || []).indexOf(u) >= 0) checked[u] = true; });
            S = { d: d, key: key, checked: checked, action: '', mode: '', pickIdx: -1, customDt: '', customKind: 'exact', bandDate: '', bandName: '', pv: null, body: null, msg: '', msgTone: 'bad', done: false };
            modal.innerHTML = shell(detailHtml(d, checked) + '<div id="bd-form"></div>', '<div id="bd-footin"></div>');
            renderForm();
        });
    }
    var VERDICT = {
        same: ['✔ 같습니다 — 앱이 이미 통보문대로 보이고 있습니다', '누를 것이 없습니다 — 이 건은 이력으로만 남습니다.'],
        diff: ['✖ 다릅니다 — 앱이 아직 통보문대로가 아닙니다', '아래 「결정하기」에서 고쳐 [반영]하거나, 고칠 것이 없으면 [조치 필요 없음]을 누르세요.'],
        none: ['견줄 특보가 지금 없습니다', '이 구역들에는 이 통보문으로 손댈 특보가 없습니다(이미 끝났거나 더 새 통보문이 정리했습니다). 누를 것이 없습니다 — 이 건은 이력으로만 남습니다.'],
        unknown: ['기계가 견주지 않는 종류입니다', '아래 통보문 글과 지금 앱 상태를 직접 견줘 보세요.']
    };
    /**
     * ⓪통보문과 지금 앱 견주기 — 통보문이 말하는 것 / 지금 앱에 보이는 것(구역별 · 같음·다름 표) / 한 줄 판정.
     * 지금 상태와 같음 여부가 같은 구역은 한 줄로 묶고(이름 셋까지 · 넘으면 「외 N곳」), 견줄 구역을 먼저 보인다.
     * 같은 통보문의 다른 건이 맡은 구역(rows[].other)은 「다른 건」으로 적는다 — 이 건이 견주지 않는 구역이다.
     * 통보문 문장이 말하지 않은 구역(rows[].outside)은 「견주지 않음」으로 적는다 — 지우지 않고 지금 상태를 그대로 보인다.
     * 예: cmpHtml({ compare:{ says:'해제 예정 → 8일 새벽(03~06시)', verdict:'same', rows:[{unit:'남해동부앞바다', now:'풍랑주의보 발효 중 · 해제 예정 8일 새벽(03시~06시)', same:true}] }, units:[…] })
     *     → 「통보문이 말하는 것 …」「지금 앱에 보이는 것 … 같음」「✔ 같습니다 …」이 든 상자 글. 서버가 compare 를 안 주면 ''.
     * @param {object} d GET …/item 응답  @returns {string} HTML
     * [연계] ← detailHtml / 자료 = services/bulletin_admin_decide.js compareOf · 검사 test_bulletin_decide_ui
     */
    function cmpHtml(d) {
        var c = d && d.compare; if (!c) return '';
        var byUnit = {}; (d.units || []).forEach(function (u) { byUnit[u.unit] = u; });
        var groups = [], idx = {};
        (c.rows || []).forEach(function (r) {
            var k = String(r.same) + '|' + (r.other ? 'o' : r.outside ? 'x' : '') + '|' + r.now;
            if (!(k in idx)) { idx[k] = groups.length; groups.push({ same: r.same, other: !!r.other, outside: !!r.outside, now: r.now, names: [] }); }
            groups[idx[k]].names.push(shortUnit(byUnit[r.unit] || { unit: r.unit, isParent: true }));
        });
        groups.sort(function (a, b) { return (a.same === null ? 1 : 0) - (b.same === null ? 1 : 0); });
        var v = VERDICT[c.verdict] || VERDICT.unknown, cls = c.verdict === 'same' || c.verdict === 'diff' ? ' ' + c.verdict : '';
        return '<div class="bd-sec" style="margin-top:4px"><i style="background:#69f0ae"></i>통보문과 지금 앱 견주기</div>'
            + '<div class="bd-vs' + cls + '"><h5>통보문이 말하는 것</h5><div class="say">' + esc(c.says) + (c.was ? '<small>바뀌기 전 ' + esc(c.was) + '</small>' : '') + '</div>'
            + '<h5>지금 앱에 보이는 것</h5>'
            + (groups.length ? groups.map(function (g) {
                //   「다른 건」 = 같은 통보문의 다른 건이 맡아 견주는 구역(서버 compareOf rows[].other) — 이 건의 시각과는 견주지 않는다(한 문장에 해역마다 다른 시각, 2026-12-10)
                //   「견주지 않음」 = 통보문 문장이 말하지 않은 구역(서버 compareOf rows[].outside) — 묶음 이름(「동해중부앞바다」)으로 적힌 문장에서 그 밖의 관서 구역(2026-12-11)
                var m = g.same === true ? ['s', '같음'] : g.same === false ? ['d', '다름'] : g.other ? ['n', '다른 건'] : g.outside ? ['n', '견주지 않음'] : ['n', '—'];
                var names = g.names.length > 3 ? g.names.slice(0, 2).join(', ') + ' 외 ' + (g.names.length - 2) + '곳' : g.names.join(', ');
                return '<div class="row ' + m[0] + '"><span class="mk ' + m[0] + '">' + m[1] + '</span><span style="min-width:0"><b>' + esc(g.now) + '</b><small>' + esc(names) + '</small></span></div>';
            }).join('') : '<div class="bd-dim">구역이 없습니다.</div>')
            + '<div class="bd-verdict' + cls + '">' + esc(v[0]) + '<small>' + esc(v[1]) + '</small></div></div>';
    }
    /** ⓪통보문과 지금 앱 견주기 · ①무슨 건인가 · ②구역별 지금 상태. 문제의 구역(처음 체크된 구역)만 펼쳐 둔다. [연계] ← openItem */
    function detailHtml(d, checked) {
        var it = d.item, any = Object.keys(checked || {}).length > 0;
        var out = cmpHtml(d) + '<div class="bd-sec"><i style="background:#ffb74d"></i>무슨 건인가</div>'
            + '<div class="bd-card wait"><div class="bd-top">' + badge(it.state) + '<span class="bd-who">' + esc(it.office) + ' ' + esc(it.ho) + '</span><span class="bd-dim">· 입력 ' + esc(hm(it.inMs)) + '</span></div>'
            + '<div class="bd-quote"><mark class="bd-hl" style="background:#fbbf24;color:#111;padding:0 2px">' + esc(it['근거문장']) + '</mark></div>'
            + '<div class="bd-sub" style="margin-top:2px">AI 가 읽은 값</div><div class="bd-chips" style="margin-top:3px"><span class="bd-chip kind">' + esc(it['종류']) + '</span><span class="bd-chip">' + esc(it['해역표현'] || '해역 표현 없음') + '</span>'
            + (it['시간_전'] ? '<span class="bd-chip">바뀌기 전 ' + esc(it['시간_전']) + '</span>' : '') + (it['시간_후'] ? '<span class="bd-chip">바뀐 시각 ' + esc(it['시간_후']) + '</span>' : '') + '</div>'
            + '<div class="bd-sub warn">넘어온 까닭: ' + esc(friendlyReason(it['까닭'])) + '</div>'
            + (it.zoneAi ? '<div class="bd-sub">AI 구역 판독 결과: ' + esc(it.zoneAi) + '</div>' : '') + '</div>';
        out += '<details class="bd-fold"><summary>통보문 원문 보기</summary><div class="bd-fbody">' + ((d.sections || []).length ? d.sections.map(function (s) {
            return '<div style="margin:8px 0"><div class="bd-dim">[' + esc(s.label) + ']</div><div style="white-space:pre-wrap;font-size:0.8rem;word-break:break-word">' + markText(s.text, it['근거문장']) + '</div></div>';
        }).join('') : '<div class="bd-dim">통보문 원문을 찾지 못했습니다(보관 기간이 지났을 수 있습니다).</div>') + '</div></details>';
        out += '<div class="bd-sec"><i style="background:#60a5fa"></i>구역별 지금 상태</div><div class="bd-dim" style="margin:-2px 2px 4px">상태는 그 통보문까지만 넣고 다시 계산한 것이라 그때 앱에 보인 것과 몇 분 다를 수 있습니다. ' + (any ? '문제의 구역만 펼쳐 두었습니다.' : '구역을 눌러 펼쳐 보세요.') + '</div>';
        out += (d.units || []).map(function (u) { return lifeHtml(u, !!(checked && checked[u.unit])); }).join('') || '<div class="bd-dim">구역이 없습니다.</div>';
        return out;
    }
    function checkedList() { return S.d.units.filter(function (u) { return S.checked[u.unit]; }).map(function (u) { return u.unit; }); }
    function tickCls(now) { var t = String(now || ''); return /경보/.test(t) ? 'bd-t3' : /주의보/.test(t) ? 'bd-t2' : /예비/.test(t) ? 'bd-t1' : 'bd-t0'; }
    function zoneBtn(u, label) {
        return '<button type="button" class="bd-zone ' + tickCls(u.now) + (S.checked[u.unit] ? ' on' : '') + '" data-bd="zone" data-unit="' + esc(u.unit) + '"><span class="bd-tick">✓</span><span class="bd-zt"><b>' + esc(label) + '</b><small>' + esc(u.now) + '</small></span></button>';
    }
    /** 1 해역 — 큰 해역 카드 한 장 아래 딸린 구역 칩들. [연계] ← renderForm */
    function zonesHtml(units) {
        var groups = [], idx = {};
        units.forEach(function (u) {
            var p = u.isParent ? u.unit : (u.parent || u.unit);
            if (!(p in idx)) { idx[p] = groups.length; groups.push({ p: p, head: null, kids: [] }); }
            if (u.isParent) groups[idx[p]].head = u; else groups[idx[p]].kids.push(u);
        });
        return groups.map(function (g) {
            return '<div class="bd-zgroup">' + (g.head ? zoneBtn(g.head, g.head.unit + ' (큰 해역)') : '<div class="bd-dim" style="margin-bottom:4px">' + esc(g.p) + ' 딸린 구역</div>')
                + (g.kids.length ? '<div class="bd-kids">' + g.kids.map(function (k) { return zoneBtn(k, shortUnit(k)); }).join('') + '</div>' : '') + '</div>';
        }).join('');
    }
    function stepHead(n, t) { return '<div class="bd-sh"><span class="bd-n">' + n + '</span>' + esc(t) + '</div>'; }
    /** 결정 양식(1 해역 · 2 조치 · 3 일시 · 4 미리보기)과 아래 고정 줄 — 고른 것이 바뀔 때마다 다시 그린다. [연계] ← openItem · 누름 처리 */
    function renderForm() {
        var f = document.getElementById('bd-form'); if (!f || !S) return;
        var d = S.d, it = d.item, chk = checkedList(), acts = commonActions(d.units, chk);
        if (S.action && acts.indexOf(S.action) < 0) { S.action = ''; S.mode = ''; }
        if (S.done) {
            f.innerHTML = '<div class="bd-note" style="background:rgba(105,240,174,0.1);border:1px solid rgba(105,240,174,0.45);color:#69f0ae;font-size:0.9rem;margin-top:16px"><b>' + esc(SAVED_TEXT) + '</b></div>';
            setFoot('<button type="button" class="bd-btn bd-go" style="width:100%;min-height:46px;border-radius:23px" data-bd="close">닫기</button>');
            return;
        }
        var out = '<div class="bd-sec" style="margin-top:18px"><i style="background:#69f0ae"></i>결정하기</div>';
        // 1 해역
        out += '<div class="bd-step">' + stepHead(1, '해역 고르기');
        if (!it.guess) out += '<div class="bd-sub warn" style="margin:0 0 6px">문장에서 해역을 찾지 못해 그 관서 해역 전부를 보입니다.</div>';
        out += '<div class="bd-dim" style="margin-bottom:4px">' + ((it.suggest || []).length ? '미리 눌러 둔 것은 AI·규칙이 읽은 구역입니다 — 통보문을 보고 맞는지 확인하세요.' : '미리 눌러 둔 해역이 없습니다 — 통보문을 보고 직접 고르세요.') + ' 큰 해역을 누르면 딸린 구역도 함께 눌립니다.</div>' + zonesHtml(d.units) + '</div>';
        // 2 조치
        out += '<div class="bd-step">' + stepHead(2, '조치 고르기');
        if (!chk.length) out += '<div class="bd-dim">먼저 위에서 해역을 고르세요.</div>';
        else {
            if (!acts.length) out += '<div class="bd-note warn" style="margin-top:0">고른 해역들의 상태가 서로 달라 한 번에 할 수 없습니다 — 상태가 같은 해역끼리 고르세요.</div>';
            var anyAct = {}; d.units.forEach(function (u) { if (S.checked[u.unit]) (u.actions || []).forEach(function (a) { anyAct[a] = true; }); });
            out += ACT_ORDER.filter(function (a) { return anyAct[a]; }).map(function (a) {
                var can = acts.indexOf(a) >= 0;
                return '<button type="button" class="bd-opt' + (S.action === a ? ' on' : '') + '" data-bd="act" data-act="' + esc(a) + '"' + (can ? '' : ' disabled') + '><span class="bd-tick">✓</span><span class="bd-ot"><b>' + esc(ACT_LABEL[a]) + '</b><small>' + esc(ACT_DESC[a]) + (can ? '' : ' — 고른 해역 중 이 조치를 할 수 없는 곳이 있습니다') + '</small></span></button>';
            }).join('');
        }
        out += '</div>';
        // 3 일시
        if (S.action) out += '<div class="bd-step">' + stepHead(3, '일시 고르기') + timeHtml() + '</div>';
        // 4 미리보기
        out += '<div class="bd-step" id="bd-pvstep">' + stepHead(S.action ? 4 : 3, '미리보기')
            + (S.pv ? pvHtml(S.pv) : '<div class="bd-dim">조치를 고른 뒤 아래 [미리보기]를 누르면, 구역이 어떻게 바뀌고 어떤 알림이 나가는지 여기에 보입니다.</div>')
            + (S.msg ? '<div class="bd-note ' + (S.msgTone === 'warn' ? 'warn' : 'bad') + '"><b>' + esc(S.msg) + '</b></div>' : '') + '</div>';
        f.innerHTML = out;
        renderFoot();
    }
    function setFoot(h) { var el = document.getElementById('bd-footin'); if (el) el.innerHTML = h; }
    /**
     * 아래 고정 줄의 글 — [미리보기] → [반영](미리보기를 본 뒤에만 눌림) 한 줄과, 같은 높이의 진짜 버튼 [조치 필요 없음](손대지 않고 목록에서 내림 — 종전 밑줄 글씨 「반영 안 함」).
     * 조치할 것이 없는 건(settled — 앱이 이미 통보문대로이거나, 더 새 통보문이 정리해 견줄 특보가 없다)은 [조치 필요 없음] 버튼을 그리지 않는다.
     *   사용자 2026-12-14 「앱에서 조치필요없음이라면 이력만 남기고 내가 누를 필요 없게 만들어줘」 — 그런 건은 서버가 이미 「이미 반영됨·지나감」으로 접어 둔다(목록의 접힌 묶음 = 이력).
     *   종전에는 그 건 화면에도 버튼이 있어(같으면 초록으로 맨 위) 눌러야 끝나는 것처럼 보였다. [미리보기][반영]은 남긴다 — 관리자가 그래도 고치려 할 때 쓴다.
     * 예: footHtml({ hasAction:false, pvOk:false, settled:true }) → 안내 「조치할 것이 없는 건입니다 …」 + [미리보기][반영](버튼 [조치 필요 없음] 없음)
     * @param {{hasAction:boolean, pvOk:boolean, settled:boolean}} o  @returns {string} HTML
     * [연계] ← renderFoot · 검사 test_bulletin_decide_ui / 누름은 onModalClick 의 data-bd="dismiss" → doDismiss
     */
    function footHtml(o) {
        var none = '<button type="button" class="bd-btn bd-none" data-bd="dismiss">조치 필요 없음 (목록에서 내리기)</button>';
        var row = '<div class="bd-foot-row"><button type="button" class="bd-btn bd-prev" data-bd="preview"' + (o.hasAction ? '' : ' disabled') + '>미리보기</button><button type="button" class="bd-btn bd-go" data-bd="apply"' + (o.pvOk ? '' : ' disabled') + '>반영</button></div>';
        var hint = '<div class="bd-dim" style="text-align:center;margin-bottom:6px">' + (o.pvOk ? '내용을 확인했으면 [반영]을 누르세요.' : o.settled ? '조치할 것이 없는 건입니다 — 누를 것이 없습니다(이력으로만 남습니다).' : '고치려면 [미리보기] → [반영], 고칠 것이 없으면 [조치 필요 없음].') + '</div>';
        return hint + row + (o.settled ? '' : '<div style="height:8px"></div>' + none);
    }
    /** 아래 고정 줄을 다시 그린다. [연계] ← renderForm · 글자 입력 */
    function renderFoot() {
        if (!S || S.done) return;
        setFoot(footHtml({ hasAction: !!S.action, pvOk: !!(S.pv && S.pv.ok && S.pv.canApply), settled: !!(S.d.compare && (S.d.compare.verdict === 'same' || S.d.compare.verdict === 'none')) }));
    }
    function optBtn(on, attrs, title, sub, cls) {
        return '<button type="button" class="bd-opt ' + (cls || '') + (on ? ' on' : '') + '" ' + attrs + '><span class="bd-tick">✓</span><span class="bd-ot"><b>' + title + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span></button>';
    }
    function timeHtml() {
        var d = S.d, a = S.action, times = d.times || [], out = '';
        if (a === '예비취소' || a === '발표취소') return '<div class="bd-dim">이 조치는 일시를 고르지 않습니다.</div>';
        var cand = times.map(function (t, i) { return { t: t, i: i }; }).filter(function (x) { return a === '해제예고' || x.t.ms != null; });
        out += '<div class="bd-dim" style="margin-bottom:2px">통보문에 적힌 일시</div>';
        if (a === '해제') out += optBtn(S.mode === 'now', 'data-bd="mode" data-mode="now"', '지금', '바로 해제합니다', 'big');
        out += cand.map(function (x) {
            return optBtn(S.mode === 'list' && S.pickIdx === x.i, 'data-bd="mode" data-mode="list" data-idx="' + x.i + '"', esc(x.t.text), (x.t.ms != null ? esc(hm(x.t.ms)) + ' · ' : '') + '출처: ' + esc(x.t.from), 'big');
        }).join('');
        if (!cand.length) out += '<div class="bd-dim" style="margin:4px 0">통보문에서 읽은 일시가 없습니다 — 아래에서 직접 고르세요.</div>';
        out += optBtn(S.mode === 'custom', 'data-bd="mode" data-mode="custom"', '직접 고르기', '통보문에 없는 일시를 직접 정합니다');
        if (S.mode === 'custom') {
            out += '<div class="bd-custom">';
            if (a === '해제예고') out += '<div class="bd-seg"><button type="button" class="bd-pill' + (S.customKind === 'exact' ? ' on' : '') + '" data-bd="ckind" data-v="exact">정확한 시각</button><button type="button" class="bd-pill' + (S.customKind === 'band' ? ' on' : '') + '" data-bd="ckind" data-v="band">날짜 + 시간대</button></div>';
            if (a === '해제예고' && S.customKind === 'band') {
                out += '<div class="bd-dim">날짜</div><input class="bd-in" type="date" data-bd-in="bandDate" value="' + esc(S.bandDate) + '">'
                    + '<div class="bd-dim">시간대(통보문처럼 3시간 단위)</div><div class="bd-seg bd-seg4">' + BANDS.map(function (b) { var i = b.indexOf('('); return '<button type="button" class="bd-pill' + (S.bandName === b ? ' on' : '') + '" data-bd="band" data-v="' + b + '">' + b.slice(0, i) + '<small>' + b.slice(i + 1, -1).replace(/시~/, '~') + '</small></button>'; }).join('') + '</div>';
            } else out += '<div class="bd-dim">정확한 시각(한국 시각)</div><input class="bd-in" type="datetime-local" data-bd-in="customDt" value="' + esc(S.customDt) + '">';
            out += '</div>';
        }
        return out;
    }
    function selection() {
        var times = S.d.times || [];
        return { key: S.key, units: checkedList(), action: S.action, mode: S.mode, pick: S.mode === 'list' ? times[S.pickIdx] || null : null, customDt: S.customDt, customKind: S.customKind, bandDate: S.bandDate, bandName: S.bandName };
    }
    /** 고른 것이 바뀌었으니 미리보기·메시지를 비우고 다시 그린다. [연계] ← 누름 처리 */
    function changed() { S.pv = null; S.body = null; S.msg = ''; S.msgTone = 'bad'; renderForm(); }
    /** 해역 칩 누름: 켜고 끈다. 큰 해역이면 딸린 구역도 함께(따로 풀 수 있다). [연계] ← onModalClick */
    function toggleZone(name) {
        var u = S.d.units.filter(function (x) { return x.unit === name; })[0], on = !S.checked[name];
        S.checked[name] = on;
        if (u && u.isParent) S.d.units.forEach(function (x) { if (!x.isParent && x.parent === name) S.checked[x.unit] = on; });
        changed();
    }
    /** 글자·날짜 칸 입력(칸은 다시 그리지 않는다 — 입력 중 커서가 날아가지 않게). 값이 바뀌면 미리보기는 낡았으니 비우고 반영을 잠근다. [연계] ← modal.oninput/onchange */
    function onModalChange(e) {
        if (!S) return;
        var t = e.target;
        if (t.hasAttribute && t.hasAttribute('data-bd-in')) {
            S[t.getAttribute('data-bd-in')] = t.value;
            if (e.type === 'change') changed();
            else {
                S.pv = null; S.body = null; renderFoot();
                var box = document.getElementById('bd-pvstep'); if (box) { var tail = box.querySelectorAll('.bd-cmp,.bd-push,.bd-note'); [].forEach.call(tail, function (n) { n.parentNode.removeChild(n); }); }
            }
        }
    }
    function runPreview(note) {
        var b = buildBody(selection());
        if (b.error) { S.msg = b.error; S.msgTone = 'bad'; S.pv = null; renderForm(); return; }
        S.msg = ''; S.msgTone = 'bad'; S.body = b.body;
        return api('POST', BASE + 'preview', b.body).then(function (pv) {
            if (!S) return;
            S.pv = pv; if (note && pv.ok) { S.msg = note; S.msgTone = 'warn'; } if (!pv.ok) S.body = null; renderForm();
            try { var el = document.getElementById('bd-pvstep'); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) { /* 스크롤은 덤 */ }
        });
    }
    function doApply() {
        if (!S.pv || !S.pv.ok || !S.pv.canApply || !S.body) return;
        if (!window.confirm('이 결정은 사용자 화면과 알림에 나갑니다. 반영할까요?')) return;
        var body = Object.assign({}, S.body, { sig: S.pv.sig });
        api('POST', BASE + 'apply', body).then(function (j) {
            if (!S) return;
            if (j.ok) { S.done = true; renderForm(); mount(); return; }
            if (j.changed) { runPreview('미리보기 뒤에 상태가 바뀌어 다시 보여 드립니다 — 내용을 확인하고 다시 [반영]을 눌러 주세요.'); return; }
            S.msg = '반영하지 못했습니다(' + j.error + ')'; S.msgTone = 'bad'; renderForm();
        });
    }
    function doDismiss() {
        if (!window.confirm('조치 필요 없음 — 이 건을 손대지 않고 목록에서 내립니다(앱 화면·알림은 바뀌지 않습니다). 계속할까요?')) return;
        api('POST', BASE + 'dismiss', { key: S.key }).then(function (j) { if (!S) return; if (j.ok) { closeModal(); mount(); } else { S.msg = '내리지 못했습니다(' + j.error + ')'; S.msgTone = 'bad'; renderForm(); } });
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
        else if (k === 'zone') toggleZone(b.getAttribute('data-unit'));
        else if (k === 'act') { S.action = b.getAttribute('data-act'); S.mode = S.action === '해제' ? 'now' : ''; S.pickIdx = -1; changed(); }
        else if (k === 'mode') { var m = b.getAttribute('data-mode'); S.mode = m; S.pickIdx = m === 'list' ? +b.getAttribute('data-idx') : -1; changed(); }
        else if (k === 'ckind') { S.customKind = b.getAttribute('data-v'); changed(); }
        else if (k === 'band') { S.bandName = b.getAttribute('data-v'); changed(); }
    }

    window.__bdMount = mount;
    window.__bdPure = { BANDS: BANDS, toMs: toMs, hm: hm, kstMs: kstMs, commonActions: commonActions, groupItems: groupItems, headNotes: headNotes, failText: failText, friendlyReason: friendlyReason, buildBody: buildBody, listHtml: listHtml, pvHtml: pvHtml, decisionText: decisionText, lifeHtml: lifeHtml, markText: markText, cmpHtml: cmpHtml, footHtml: footHtml, detailHtml: detailHtml, api: api, SAVED_TEXT: SAVED_TEXT };   // 검사용
})();
