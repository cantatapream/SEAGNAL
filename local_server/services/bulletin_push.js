'use strict';
/**
 * ============================================================================
 * 파일명: local_server/services/bulletin_push.js
 * 역할  : 통보문 기준 특보 상태(bulletin_status 의 zones)가 앞 분과 달라진 곳을 찾아,
 *         **실제 앱 푸시와 같은 꼴의 발송 묶음**으로 만든다(보내지는 않는다 — 보내기는 bulletin_live).
 *         해역 목록에는 부모 해역만 적고, 딸린 해역(연안바다·평수구역) 사정은 괄호 설명(childState)으로 붙인다.
 * 사용자 확정(원문):
 *   2026-11-30 「통보문 방식으로 전환을 하고자 해 … MMIS 정보가 아니라 통보문 기준으로 푸시 알림이 나가도록」
 *   2026-11-20 「부모이름으로 자식해역을 묶어도록 해놓은게 기존의 규칙 아니야 ? 왜 그런데 다 풀어놓은거야 ?」 ·
 *              「나중에 지금 기준을 통보문 기준에 그대로 적용하면 되는거 아니니 ? … 본격 전환하였을때 말하는거야.」(README 한곳 모음 ⑥)
 *   2026-11-15 「통보문만 정확하게 나왔다면 디바운스 같은 기능이 필요가 없는것」 · 2026-11-19 「가로 하자 그럼」(3분 기다리지 않는다)
 *   2026-12-09 「자식 해역만 격상(주의보→경보)·격하(경보→주의보)될 때 발표(예정)와 발효 푸시를 둘 다 보낸다. 제목은 부모용 기존 제목을 그대로 쓴다」 ·
 *              「제목·아래 줄은 그대로, 해역 줄만 「ㅇ부모해역(괄호)」로 쓴다 … 괄호 끝말: 「…포함」 = 부모도 함께 바뀜(기존), 「…만」 = 부모는 그대로이고 그 구역만 바뀜(새로),
 *               「…미발효」 = 부모는 특보, 그 구역은 없음(기존), 「…제외」 = 부모는 바뀌는데 그 구역은 이번에 안 바뀜(새로)」 ·
 *              「이 규칙을 지금 있는 자식 전용 푸시(추가 발표·추가 발효·일부 해제·시각 변경·연장)와 예비특보 관련 푸시(예비특보 취소·격상 가능성 등)에도 똑같이 적용한다」
 * 규칙(어느 바뀜이 어느 푸시 종류인가)은 새로 만들지 않았다 — 비교 기록이 22개월 실자료로 맞춰 온
 *   bulletin_compare.templateOf · upTemplate 을 그대로 쓴다. 이 파일이 더하는 것은 「부모·자식을 한 줄로 묶기」뿐이다.
 * ----------------------------------------------------------------------------
 * [묶는 법 — 해역 칸에는 부모만 적고, 딸린 구역 사정은 줄마다 괄호(childState.note)로 붙인다. 괄호 글은 이 파일이 짓는다(zoneNote · soloNote)]
 *   ① 부모가 바뀌었다 → 부모 한 줄. 같은 바뀜(같은 종류·등급·시각)을 함께 겪은 자식 = 「…포함」.
 *      함께 겪지 않은 자식 가운데 제 상태가 따로 있거나(시각이 다름·이미 그 등급·원문이 「제외」) 이번에 따로 알리는 자식 = 「…제외」.
 *      함께 겪은 자식도 「제외」도 없으면(자식은 특보가 없다) 「(평수구역 미발표)」(발표 단계) · 「(평수구역 미발효)」(발효 단계). 해제·예비 취소는 「제외」가 있을 때만 괄호를 단다.
 *   ② 부모는 그대로인데 자식만 바뀌었다(또는 부모와 다른 바뀜) → 부모 한 줄에 「(…만)」:
 *      발표 → child_prelim(추가 발표) · 발효 → additional_active(추가 발효) · 해제 → partial_release(일부 해제) ·
 *      예비 취소 → child_prelim_cancel · 예비 시간 지남 → child_prelim_lapsed · 시각 변경 → child_time_ef_change / child_time_yn_change · 연장 → ef_extend / yn_extend(extended) ·
 *      **등급·종류 격상·격하 → 부모용 종류 그대로**(level_*·type_* — 제목이 같다. 2026-12-09 부터. 그 전에는 보내지 않고 skipped 에만 적었다 —
 *      운영 2026-12-09 대구청 제12-27호 「풍랑주의보 변경 : 경북남부앞바다( 평수구역 )」의 격하 발표·발효 두 통이 안 나갔다).
 *      이 줄들(childState.childOnly)은 「자식 해역 보기」를 켠 사람(기본 켬)만 받는다 — routes/push.js(종류로) · push_helpers.generateMessage(childOnly 로) 가 가린다.
 *   ③ 자식 이름 적는 법(kidsText): 부모 이름과 「중」을 뺀 짧은 이름. 그 부모에 평수구역이 하나뿐이면 「평수구역」, 연안바다가 하나뿐이면 「연안바다」.
 *      한 종류 전부 = 「모든 평수구역」, 자식 전부 = 「모든 평수구역/연안바다」, 같은 종류 여럿 = 「북부앞·남부앞평수구역」, 종류가 섞이면 「동부평수구역·연안바다」.
 *   ④ 예비가 사라진 까닭을 둘로 가른다(2026-12-31): 기상청·관리자가 취소 = prelim_cancel 「✅ … 예비특보 취소」 · 발표 없이 예고시간만 지남 = prelim_lapsed 「⏱ … 예비특보 시간 지남」.
 *      시간 지남을 알린 뒤(6시간 안) 취소가 오면 prelim_cancel 을 한 번 더 보낸다(사용자 확정 2027-01-01 「시간이 지난 후 없음으로 나온경우 해제로 보고 푸시알림도 나가게 해줘」 — diffToGroups 의 lateCancels).
 * [MMIS 쪽과의 관계] 괄호 글(note)·childOnly 는 이 파일이 만든 묶음에만 있다 — MMIS 기준 묶음(push_sender)은 종전대로 push_helpers.buildChildQualifier 가 괄호를 짓는다.
 * [연계]
 *  - 사용하는 파일 : services/bulletin_compare(templateOf·upTemplate·sig1·winKey·clrKey — 바뀜 → 종류) ·
 *                   analysis/bulletin_survey/lifecycle_check(PARENTS·childrenOf — 부모·자식 표)
 *  - 서버 API      : 없음   - 마크업 : 없음
 *  - 나를 쓰는 곳  : services/bulletin_live(매분 — 보내기) · 검사 test_bulletin_push
 *  - 설계 문서     : services/bulletin_live.design.md
 * [로드 순서] 없음(서버 모듈)
 * ============================================================================
 */
const BC = require('./bulletin_compare');
const LC = require('../analysis/bulletin_survey/lifecycle_check');
const { templateOf, upTemplate, sig1, winKey, clrKey } = BC;

// 자식만 바뀔 때의 종류(앱 push_sender 의 CHILD_* 와 같은 짝)
const CHILD_T = { publish: 'child_prelim', active: 'additional_active', release: 'partial_release', prelim_cancel: 'child_prelim_cancel', prelim_lapsed: 'child_prelim_lapsed',
    time_ef_change: 'child_time_ef_change', time_yn_change: 'child_time_yn_change', ef_extend: 'ef_extend', yn_extend: 'yn_extend' };
// 발효 예정 시각을 알리는 종류(아직 효력 전) — 나머지는 해제 예정 시각을 알린다(push_helpers.TIME_KEY_BY_EVENT 와 같은 가름)
const EF_STAGE = /^(publish|time_ef_change|ef_extend|child_prelim|child_time_ef_change|prelim_lapsed|level_(up|down)grade_publish|type_(up|down)grade_publish)$/;
const LEVEL_FAMILY = /^(level|type)_(up|down)grade_/;
const TIMELESS = /^(release|prelim_cancel)$/;   // 괄호 설명이 없는 종류 — 시각이 달라도 부모 한 줄에 묶는다
const QUIET_NOTE = /^(release|prelim_cancel|prelim_lapsed)$/;   // 「제외」가 있을 때만 괄호를 다는 종류

/**
 * zones(단위별 상태) → 푸시 판정용 모습. 단위마다 { own: 그 단위 자신의 상태, up: 다가오는 특보 }.
 *   - 정식 특보인데 발효 시각이 아직이면 kind 'pending'(발표 — 발효 전). bulletin_compare.pendingOf 와 같다.
 *   - 화면용으로 채운 「자식만 특보」 부모(derived)는 부모 자신의 특보가 아니다 → 부모 자신의 것은 갖고 있던 다가오는 예비뿐(bulletin_compare 의 own 과 같다).
 *   - bulletin_compare 와 달리 자식의 다가오는 특보도 둔다 — 부모의 「격상 발표」에 어느 자식이 함께인지 가리려고.
 * 예: viewOf({ 울산앞바다: {kind:'formal', level:'주의보', efMs: 22:00} }, 21:12) → { 울산앞바다: { own:{…kind:'pending'}, up:null } }
 * @param {Object<string, object>} zones  @param {number} nowMs
 * @returns {Object<string, {own: object|null, up: object|null}>}
 * [연계] ← diffToGroups(이 파일) · bulletin_live
 */
function viewOf(zones, nowMs) {
    const out = {};
    for (const [u, z] of Object.entries(zones || {})) {
        const up = z.next ? Object.assign({ parent: z.parent, kind: 'pending' }, z.next) : z.upYebi ? Object.assign({ parent: z.parent, kind: 'yebi' }, z.upYebi) : null;
        if (z.derived) { if (up) out[u] = { own: up, up: null }; continue; }
        out[u] = { own: (z.kind === 'formal' && z.efMs && z.efMs > nowMs) ? Object.assign({}, z, { kind: 'pending' }) : z, up };
    }
    return out;
}

/**
 * 시각 글자를 견줄 수 있는 꼴로 — 범위는 날·시(winKey·clrKey), 정확한 시각은 「일|시:분」.
 *   같은 시각인데 글자 꼴만 다른 것(「2026년 11월 23일 21시 00분」 · 「23일 21시」)을 다른 사건으로 보면 부모 줄과 「…만 시각 변경」 자식 줄이 따로 나간다(독립 검토 2026-11-30).
 * 예: timeKey('2026년 11월 23일 21시 00분') → '23|21:0' · timeKey('23일 21시') → '23|21:0' · timeKey('24일 오전(09시~12시)') → '24|9-12'
 * @param {string} t  @returns {string}
 * [연계] ← unitEvents(이 파일)
 */
function timeKey(t) {
    const s = String(t || '');
    if (/\(\s*\d{1,2}시\s*~\s*\d{1,2}시\s*\)/.test(s)) return /\d{4}년/.test(s) ? winKey(s) : clrKey(s);
    const m = s.match(/(\d{1,2})일\s*(\d{1,2})시(?:\s*(\d{1,2})분)?\s*$/);
    return m ? `${+m[1]}|${+m[2]}:${+(m[3] || 0)}` : s.replace(/\s+/g, '');
}

/** 부모 꼴로 본다 — templateOf 는 parent 칸이 제 이름과 다르면 자식 전용 종류를 낸다(묶기는 이 파일이 한다). */
const asP = (u, z) => (z ? Object.assign({}, z, { parent: u }) : null);

/**
 * 단위 하나의 바뀜 → 사건들(부모 꼴 종류). bulletin_compare.run 의 가상 푸시 판정과 같은 순서다.
 * 예: unitEvents('울산앞바다', {own:예비}, {own:발표(22시)}) → [{ templateId:'time_ef_change', typeName:'풍랑', level:'주의보', st:{…}, key:'…' }]
 * @param {string} u  @param {{own,up}|undefined} a 앞  @param {{own,up}|undefined} b 지금
 * @returns {Array<{templateId, typeName, level, prevLevel?, prevTypeName?, oldTime?, newTime?, st: object, key: string}>}
 *   st = 문구에 쓸 시각이 든 상태(지금 상태, 사라졌으면 앞 상태 — 다가오는 특보 사건은 그 다가오는 특보)
 * [연계] ← diffToGroups(이 파일) / → bulletin_compare.templateOf · upTemplate
 */
function unitEvents(u, a, b, lapsed) {
    const A = a || {}, B = b || {}, ev = [];
    const p = asP(u, A.own), c = asP(u, B.own);
    const mk = (tp, st) => {
        //   부모·자식이 「같은 사건」인지 가리는 열쇠. 해제·예비 취소는 괄호 설명이 없으니 시각도 등급도 보지 않는다
        //   (부모 경보 + 자식 주의보가 함께 끝나면 한 통 — 등급까지 보면 「경보 해제」와 「주의보 일부 해제」 두 통이 된다. 독립 검토 2026-11-30).
        if (TIMELESS.test(tp.templateId)) { ev.push(Object.assign({}, tp, { st, key: tp.templateId + '|' + tp.typeName })); return; }
        const tKey = tp.oldTime ? `${timeKey(tp.oldTime)}>${timeKey(tp.newTime)}` : timeKey(EF_STAGE.test(tp.templateId) ? st.tmEf : st.clr);
        ev.push(Object.assign({}, tp, { st, key: [tp.templateId, tp.typeName, tp.level, tp.prevLevel || '', tp.prevTypeName || '', tKey].join('|') }));
    };
    if (sig1(p) !== sig1(c)) {
        // 해제를 앞둔 특보(relMs)가 끝나며 기다리던 다음 특보(발효 전)가 이어받는 순간 = 앞 특보의 「해제」다.
        //   다음 특보는 「다가오는 특보」로 이미 알렸으므로 다시 「발표」하지 않는다(알린 적 없는 것이면 발표도 낸다).
        //   그대로 templateOf 에 넘기면 「정식 → 발표(발효 전)」 = 「📢 발표」 한 통만 나가고 해제는 안 나간다(독립 검토 2026-11-30 — 실자료 22개월 0건, 합성 재현).
        //   relMs 없이 정식 → 발효 전으로 바뀌는 길(같은 통보문이 지금 특보를 통째로 갈아끼움 — 앞 통보문이 목록 창 밖으로 나갈 때)은 해제가 아니다:
        //   앞 특보는 새 특보 발효까지 이어진다. 그때는 종전대로 templateOf 가 「발표」로 알린다(재검토 2026-11-30 — 합성 재현, 거짓 「해제」가 나갔다).
        const handover = p && p.kind === 'formal' && !!p.relMs && c && c.kind === 'pending';
        const tp = handover ? { templateId: 'release', typeName: p.type, level: p.level } : templateOf(u, p, c, null, false);
        //   예비가 사라졌는데 취소 통보문이 없고 예고한 시간만 지났으면 「취소」가 아니라 「시간 지남」(사용자 확정 2026-12-31 — 판정은 bulletin_status.compute 의 lapsed)
        if (tp && tp.templateId === 'prelim_cancel' && lapsed && lapsed[u] && lapsed[u].type === p.type) tp.templateId = 'prelim_lapsed';
        if (tp) mk(tp, handover ? p : (c || p));
        if (handover && sig1(A.up) !== sig1(c)) mk({ templateId: 'publish', typeName: c.type, level: c.level }, c);
        // 정식 특보가 끝나고 곧바로 예비로 넘어갔는데 그 예비를 「다가오는 특보」로 알린 적이 없으면 해제와 함께 발표도 낸다(bulletin_compare.run 과 같은 조건)
        if (p && p.kind === 'formal' && c && c.kind === 'yebi' && (c.inMs || 0) > (p.issueMs || p.inMs || 0)) {
            const ub = A.up;
            const announced = ub && ub.kind === 'yebi' && ub.type === c.type && winKey(ub.tmEf) === winKey(c.tmEf);
            if (!announced && ub && ub.kind === 'yebi' && ub.type === c.type) { const t2 = upTemplate(p, ub, c, false); if (t2) mk(t2, c); }
            else if (!announced) mk({ templateId: 'publish', typeName: c.type, level: '주의보' }, c);
        }
    }
    // 다가오는 특보가 나타나거나 바뀜(사라질 때는 따로 알리지 않는다 — 정식으로 넘어가면 위 사건이 알린다)
    //   지금 특보와 종류·등급이 같은 「다음 정식 특보」는 새 소식이 아니다 — 부모 이름만 적은 「변경」이 이미 그 등급인 자식까지 덮을 때 생긴다
    //   (운영 2026-11-29 광주 제11-69호 「풍랑주의보 변경 : 전남북부서해앞바다」 — 평수구역은 줄곧 주의보였는데 「추가 발표」가 나올 뻔했다).
    //   지금 특보가 해제를 앞둔(relMs) 때의 재발표는 진짜 새 특보라 그대로 알린다.
    const restated = B.own && B.up && B.up.kind === 'pending' && B.own.kind === 'formal' && !B.own.relMs && B.up.type === B.own.type && B.up.level === B.own.level;
    if (B.own && B.up && !restated && sig1(A.up) !== sig1(B.up)) { const tp = upTemplate(B.own, A.up || null, B.up, false); if (tp) mk(tp, B.up); }
    return ev;
}

/**
 * 「D일 …」처럼 달이 없는 시각 글자에 해·달을 붙인다 — 지금에서 **가장 가까운** 날짜로(지난 달·이번 달·다음 달 중).
 * 예: nearDate('26일 밤(21시~24시)', 2025-01-27 00:01 KST) → '2025년 01월 26일 밤(21시~24시)'  ·  nearDate('1일 밤(21시~24시)', 11-29 22:00) → '2026년 12월 01일 밤(21시~24시)'
 *     nearDate('2026년 11월 30일 23시 00분', …) → 그대로(달이 이미 있다)
 * 왜: 문구 함수(push_helpers.formatWarnTimeKST)는 달 없는 날짜를 「가장 가까운 **미래**」로 읽는다(해제 예고는 앞날이라는 전제). 그런데 연장 푸시의 「기존」 시각은
 *     이미 지난 창일 수 있다 — 자정 직후(00:00~00:04) 「26일 밤」 창이 막 끝난 뒤의 연장이 「기존 : **2월** 26일」로 한 달 뒤로 찍혔다(전체 재검토 2026-11-30 — 22개월 168건 중 8건).
 * @param {string} text  @param {number} nowMs  @returns {string}
 * [연계] ← diffToGroups(이 파일 — 묶음의 oldTime)
 */
function nearDate(text, nowMs) {
    const m = String(text || '').match(/^(\d{1,2})\s*일\s*(.*)$/);
    if (!m) return text;
    const d = +m[1], n = new Date(nowMs + 9 * 3600e3), y = n.getUTCFullYear(), mo = n.getUTCMonth();
    let best = null;
    for (const off of [-1, 0, 1]) {
        const c = new Date(Date.UTC(y, mo + off, d));
        if (c.getUTCDate() !== d) continue;   // 그 달에 없는 날(30일·31일)
        const gap = Math.abs(c.getTime() - Date.UTC(y, mo, n.getUTCDate()));
        if (!best || gap < best.gap) best = { c, gap };
    }
    if (!best) return text;
    const p2 = (x) => String(x).padStart(2, '0');
    return `${best.c.getUTCFullYear()}년 ${p2(best.c.getUTCMonth() + 1)}월 ${p2(d)}일 ${m[2]}`.trim();
}

const KID_KINDS = ['평수구역', '연안바다'];
const kidKind = (k) => (/연안바다$/.test(k) ? '연안바다' : '평수구역');

/**
 * 딸린 구역들을 푸시 해역 줄 괄호에 적을 글로(끝말 「포함·만·제외·미발효」는 부르는 쪽이 붙인다).
 * 예: kidsText('경북남부앞바다', [평수구역, 연안바다], [평수구역]) → '평수구역'(그 부모에 평수구역이 하나뿐)
 *     kidsText('부산앞바다', [동부평수구역, 서부평수구역, 연안바다], [동부평수구역]) → '동부평수구역' · [동부, 서부] → '모든 평수구역' · [동부, 연안바다] → '동부평수구역·연안바다' · 셋 다 → '모든 평수구역/연안바다'
 *     kidsText('인천·경기남부앞바다', [먼, 북부앞, 남부앞 평수구역], [북부앞, 남부앞]) → '북부앞·남부앞평수구역' · kidsText('충남북부앞바다', […넷], ['천수만평수구역']) → '천수만평수구역'
 *     이름 안에 가운뎃점이 든 구역이 다른 구역과 나열될 때만 쉼표: kidsText('충남북부앞바다', […넷], [당진, 태안·서산북쪽]) → '당진, 태안·서산북쪽평수구역'(혼자면 '태안·서산북쪽평수구역' 그대로)
 * @param {string} P 부모 해역  @param {string[]} kids 그 부모의 딸린 구역 전부(정식 이름)  @param {string[]} names 적을 딸린 구역(정식 이름)
 * @returns {string} 적을 것이 없으면 ''
 * [연계] ← zoneNote · soloNote(이 파일) — 사용자 확정 2026-12-09(머리말 ③)
 */
function kidsText(P, kids, names) {
    const sel = kids.filter((k) => names.includes(k));
    if (!sel.length) return '';
    if (sel.length === kids.length) return (kids.length > 1 ? '모든 ' : '') + KID_KINDS.filter((t) => kids.some((k) => kidKind(k) === t)).join('/');
    return KID_KINDS.map((t) => {
        const all = kids.filter((k) => kidKind(k) === t), mine = sel.filter((k) => kidKind(k) === t);
        if (!mine.length) return '';
        if (all.length === 1) return t;
        if (mine.length === all.length) return '모든 ' + t;
        const short = mine.map((k) => (k.startsWith(P + '중') ? k.slice(P.length + 1) : k).slice(0, -t.length));
        return short.join(short.length > 1 && short.some((n) => n.includes('·')) ? ', ' : '·') + t;   // 이름 안에 가운뎃점이 든 구역(태안·서산북쪽)이 끼면 쉼표로 가른다 — 둘인지 셋인지 헷갈리지 않게(사용자 2026-12-09 「이곳은 나로 하자」)
    }).filter(Boolean).join('·');
}

/**
 * 부모가 바뀐 줄의 괄호 — 「…포함」(함께 바뀐 자식) · 「…제외」(이번 바뀜에 들지 않은 자식) · 둘 다 없으면 「…미발표/미발효」(자식은 특보가 없다).
 * 예: zoneNote('경북남부앞바다', kids, 'level_downgrade_publish', [연안바다], [평수구역]) → '(연안바다 포함·평수구역 제외)'
 *     zoneNote('경북남부앞바다', kids, 'active', kids, []) → '(모든 평수구역/연안바다 포함)' · zoneNote('서해남부남쪽안쪽먼바다', [조도부근평수구역], 'time_yn_change', [], []) → '(평수구역 미발효)'
 *     zoneNote(P, kids, 'release', kids, []) → ''(함께 해제 — 부모 이름만. 종전 그대로)
 * @param {string} P  @param {string[]} kids  @param {string} templateId 부모 사건의 종류  @param {string[]} joined 함께 바뀐 자식  @param {string[]} excl 「제외」로 적을 자식
 * @returns {string} 괄호째 글 또는 ''
 * [연계] ← diffToGroups(이 파일) → childState.note → push_helpers.generateMessage(decorateZone)
 */
function zoneNote(P, kids, templateId, joined, excl) {
    if (!kids.length) return '';
    if (QUIET_NOTE.test(templateId) && !excl.length) return '';
    const parts = [];
    if (joined.length) parts.push(kidsText(P, kids, joined) + ' 포함');
    if (excl.length) parts.push(kidsText(P, kids, excl) + ' 제외');
    //   자식이 아무도 함께 바뀌지 않았고 따로 가진 상태도 없다 = 그 자식들에는 특보가 없다. 「모든」을 붙이지 않는 것은 종전 문구 그대로다(「(평수구역 미발효)」).
    if (!parts.length) parts.push(KID_KINDS.filter((t) => kids.some((k) => kidKind(k) === t)).join('/') + (EF_STAGE.test(templateId) ? ' 미발표' : ' 미발효'));
    return '(' + parts.join('·') + ')';
}

/** 자식만 바뀐 줄의 괄호 — 「(평수구역만)」. 예: soloNote('부산앞바다', kids, [동부평수구역, 연안바다]) → '(동부평수구역·연안바다만)'  [연계] ← diffToGroups(이 파일) */
const soloNote = (P, kids, names) => '(' + kidsText(P, kids, names) + '만)';

/**
 * 앞 상태·지금 상태 → 발송 묶음들(push_sender 가 /api/push-custom 에 보내는 payload 와 같은 꼴).
 * 예: diffToGroups({…}, 21:11, {…울산 발표}, 21:12) →
 *     { groups:[{ templateId:'publish', typeName:'풍랑', level:'주의보', prevTypeName:null, prevLevel:null,
 *                 items:[{ zones:['울산앞바다'], childState:{ all:[…], active:[…] }, tmFc, tmEf, tmYn }] }], skipped:[] }
 * @param {Object} prevZones 앞 분의 zones  @param {number} prevMs 그 계산 시각  @param {Object} currZones  @param {number} nowMs
 * @param {Object} [lapsed] 발표도 취소도 없이 시간창이 끝난 예비(bulletin_status.compute 의 lapsed) — 주지 않으면 사라진 예비는 전부 「취소」
 * @param {Object} [lateCancels] 「시간 지남」으로 알린 뒤 취소된 예비(단위 → 앞 회차의 lapsed 칸) — 앞 상태에 예비로 되돌려 놓고 견주므로 여느 예비 취소와 같은 「취소」 푸시가 된다
 * @returns {{groups: Array<object>, skipped: Array<{unit, templateId, 까닭}>}}  skipped = 맞는 종류가 없어 보내지 않은 바뀜(기록용)
 * [연계] ← services/bulletin_live.tick · test_bulletin_push / → push_sender.sendGroups → routes/push.js(/api/push-custom) → push_helpers.generateMessage
 */
function diffToGroups(prevZones, prevMs, currZones, nowMs, lapsed = {}, lateCancels = {}) {
    prevZones = Object.assign({}, prevZones);
    for (const [u, z] of Object.entries(lateCancels)) if (!prevZones[u] || (prevZones[u].derived && !prevZones[u].next && !prevZones[u].upYebi)) prevZones[u] = { parent: z.parent, kind: 'yebi', type: z.type, level: '예비', tmFc: z.tmFc, tmEf: z.tmEf, clr: '' };
    const A = viewOf(prevZones, prevMs), B = viewOf(currZones, nowMs);
    const groups = {}, skipped = [];
    const add = (e, item) => {
        // 묶음 열쇠는 push_sender.addToGroup 과 같다(종류 격상·격하는 이전 종류·등급이 다르면 따로)
        const k = `${e.templateId}_${e.typeName}_${e.level}` + (e.templateId.startsWith('type_') ? `_${e.prevTypeName || ''}${e.prevLevel || ''}` : '');
        const g = groups[k] = groups[k] || { templateId: e.templateId, typeName: e.typeName, level: e.level, prevTypeName: e.prevTypeName || null, prevLevel: e.prevLevel || null, items: [] };
        g.items.push(Object.assign({ tmFc: e.st.tmFc || '', tmEf: e.st.tmEf || '', tmYn: e.st.clr || '' }, e.oldTime ? { oldTime: nearDate(e.oldTime, nowMs), newTime: e.newTime } : {}, item));
    };
    for (const P of LC.PARENTS) {
        const kids = LC.childrenOf(P);
        if (!A[P] && !B[P] && !kids.some((k) => A[k] || B[k])) continue;
        const pEv = unitEvents(P, A[P], B[P], lapsed);
        const kEv = new Map(kids.map((k) => [k, unitEvents(k, A[k], B[k], lapsed)]));
        const live = kids.filter((k) => B[k] && B[k].own);                      // 지금 상태가 있는 자식
        const taken = new Map(kids.map((k) => [k, new Set()]));                 // 자식 사건 가운데 부모 줄에 묶인 것
        //   먼저 부모 사건마다 함께 바뀐 자식을 다 정한다 — 괄호의 「제외」가 「어느 부모 사건에도 안 묶인 자식 사건」을 보기 때문이다(뒤 사건이 묶어 갈 것을 앞 사건이 「따로 알림」으로 보면 안 된다).
        const pJoin = pEv.map((e) => kids.filter((k) => kEv.get(k).some((x, i) => x.key === e.key && (taken.get(k).add(i), true))));
        const hasOwnNews = (k) => kEv.get(k).some((x, i) => !taken.get(k).has(i));   // 이번에 따로 알리는 자식(아래 「자식만 바뀐 줄」로 나간다)
        pEv.forEach((e, n) => {
            const joined = pJoin[n];
            const cs = { all: kids, active: joined };
            const ef = EF_STAGE.test(e.templateId);
            if (!joined.length && !LEVEL_FAMILY.test(e.templateId)) {
                // 같은 단계에 따로 있는 자식이 있으면 「미발표·미발효」라고 단정하지 않는다
                //   발표 단계(발효 예정을 알림): 상태가 있는 자식이 하나라도 있으면 「미발표」가 아니다 — 예비로 따로 있거나, **이미 발효 중**일 수도 있다
                //     (부모는 밤 예비인데 평수구역만 먼저 주의보 — 수도권 2026 2-37호 꼴. 독립 검토 2026-11-30: 발효 중인 자식에 「(평수구역 미발표)」가 붙는 것을 재현).
                //   발효 단계(해제 예정을 알림): 정식 특보인 자식이 따로 있으면 「미발효」가 아니다. 예비뿐인 자식은 「미발효」가 맞다.
                if (ef ? live.length > 0 : live.some((k) => B[k].own.kind === 'formal')) cs.unknown = true;
            }
            // 괄호 글(2026-12-09 — 머리말 ①). 「제외」 = 함께 바뀌지 않은 자식 가운데 ⓐ 이번에 따로 알리는 자식 ⓑ 그 단계의 제 상태가 따로 있는 자식.
            //   그 단계의 상태: 발표 단계 = 무엇이든 있다 · 발효 단계 = 정식 특보(예비·발효 전뿐이면 「미발효」가 맞다) ·
            //   해제 = 아직 특보(정식·발효 전)가 남은 자식 · 예비 취소 = 아직 예비가 남은 자식(이 둘은 ⓐ를 보지 않는다 — 종전처럼 부모 이름만 적는 경우를 그대로 둔다).
            const own = (k) => (B[k] && B[k].own) || null;
            const stays = e.templateId === 'release' ? (k) => !!own(k) && own(k).kind !== 'yebi' : /^prelim_(cancel|lapsed)$/.test(e.templateId) ? (k) => !!own(k) && own(k).kind === 'yebi'
                : ef ? (k) => !!own(k) || hasOwnNews(k) : (k) => (!!own(k) && own(k).kind === 'formal') || hasOwnNews(k);
            cs.note = zoneNote(P, kids, e.templateId, joined, kids.filter((k) => !joined.includes(k) && stays(k)));
            add(e, { zones: [P], childState: cs });
        });
        // 부모 줄에 안 묶인 자식 사건 — 같은 종류·같은 시각끼리 모아 부모 한 줄로
        const solo = {};
        for (const k of kids) kEv.get(k).forEach((e, i) => {
            if (taken.get(k).has(i)) return;
            //   등급·종류 격상·격하는 부모용 종류(제목) 그대로 보낸다(2026-12-09 사용자 확정 — 머리말 ②). 그 밖에 모르는 종류는 보내지 않고 적어 둔다.
            const tid = CHILD_T[e.templateId] || (LEVEL_FAMILY.test(e.templateId) ? e.templateId : null);
            if (!tid) { skipped.push({ unit: k, templateId: e.templateId, 까닭: '자식만 바뀜 — 맞는 푸시 종류가 없다' }); return; }
            const sk = tid + '|' + e.key;
            (solo[sk] = solo[sk] || { e: Object.assign({}, e, { templateId: tid }), names: [] }).names.push(k);
        });
        for (const { e, names } of Object.values(solo)) {
            //   childOnly = 자식만 바뀐 줄(「자식 해역 보기」를 끈 사람에게는 이 줄을 뺀다 — push_helpers.generateMessage) · note = 「(평수구역만)」
            const cs = { all: kids, active: live, childOnly: true, note: soloNote(P, kids, names) };
            if (e.templateId === 'child_prelim' || e.templateId === 'additional_active') cs.added = names;
            else if (e.templateId === 'partial_release' || /^child_prelim_(cancel|lapsed)$/.test(e.templateId)) cs.released = names;
            else if (e.templateId === 'ef_extend' || e.templateId === 'yn_extend') cs.extended = names;
            else if (!LEVEL_FAMILY.test(e.templateId)) { cs.parentTimeUnchanged = true; cs.timeChanged = names; }   // 격상·격하는 괄호(note)와 childOnly 만 쓴다
            add(e, { zones: [P], childState: cs });
        }
    }
    return { groups: Object.values(groups), skipped };
}

module.exports = { diffToGroups, viewOf, unitEvents, timeKey, nearDate, kidsText, zoneNote, CHILD_T };
