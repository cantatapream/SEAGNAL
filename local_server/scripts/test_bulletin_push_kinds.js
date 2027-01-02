/**
 * ============================================================================
 * 파일명: local_server/scripts/test_bulletin_push_kinds.js
 * 역할  : 통보문 기준 특보 푸시의 「종류 판정」 검사 — 앞 상태·지금 상태를 주면 어떤 푸시(발표·발효·해제·격상·시각 변경·연장 …)가 되는가.
 *         services/bulletin_push 의 templateOf · upTemplate · unitEvents · winKey · clrKey 와, 기록기(services/bulletin_journal)의 pendingOf · sig 를 직접 본다.
 * 왜 따로 있나(2027-01-02):
 *   이 문항들은 지운 검사 test_bulletin_compare 의 A·A2 절에 있었다. 그 검사를 「MMIS ↔ 통보문 비교 전용」으로 보고 통째로 지웠는데,
 *   이 절들이 보던 함수는 1단계에서 bulletin_push 로 옮겨 **지금도 매분 푸시 종류를 정하는 코드**였다(독립 검토 2027-01-02 — 고장 37가지 가운데 13가지가 이 문항이 없어 안 잡혔다).
 *   MMIS 나무 펼치기·비교 표에 기대던 문항만 빼고 옮겼다. 「가상 푸시」 순서 문항은 같은 판정 순서를 쓰는 실제 길(viewOf → unitEvents)로 돌린다.
 * 실행  : node local_server/scripts/test_bulletin_push_kinds.js
 * [연계] services/bulletin_push.js(templateOf · upTemplate · unitEvents · viewOf · winKey · clrKey) · services/bulletin_journal.js(pendingOf · sig)
 *        묶음·문구(diffToGroups)는 test_bulletin_push · test_bulletin_push_child 가 본다.
 * 시각은 고정값만 쓴다.
 * ============================================================================
 */
'use strict';
const BP = require('../services/bulletin_push');
const J = require('../services/bulletin_journal');

let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 400) : '')); } };
const T0 = Date.parse('2026-11-16T03:00:00Z');
const Z = (kind, level, extra) => Object.assign({ parent: '제주도남쪽바깥먼바다', kind, type: '풍랑', level, tmFc: '2026년 11월 16일 12시 00분', tmEf: kind === 'yebi' ? '2026년 11월 16일 오후(12시~18시)' : '2026년 11월 16일 13시 00분', clr: '' }, extra);

console.log('A. 푸시 종류 — 앞 상태 → 지금 상태');
{
    const t = (b, a, pn) => (BP.templateOf('제주도남쪽바깥먼바다', b, a, pn) || {}).templateId;
    ok('없음→예비 publish · 예비→정식 active · 정식→없음 release · 예비→없음 prelim_cancel', t(null, Z('yebi', '예비')) === 'publish' && t(Z('yebi', '예비'), Z('formal', '주의보')) === 'active' && t(Z('formal', '주의보'), null) === 'release' && t(Z('yebi', '예비'), null) === 'prelim_cancel');
    ok('주의보→경보 level_upgrade_active · 해제 예고만 바뀜 time_yn_change · 예비 시간창만 바뀜 time_ef_change', t(Z('formal', '주의보'), Z('formal', '경보')) === 'level_upgrade_active' && t(Z('formal', '주의보'), Z('formal', '주의보', { clr: '17일' })) === 'time_yn_change' && t(Z('yebi', '예비'), Z('yebi', '예비', { tmEf: 'x' })) === 'time_ef_change');
    const kid = (b, a) => (BP.templateOf('제주도서부앞바다중북서연안바다', b && Object.assign({}, b, { parent: '제주도서부앞바다' }), a && Object.assign({}, a, { parent: '제주도서부앞바다' }), Z('formal', '주의보', { parent: '제주도서부앞바다' })) || {}).templateId;
    ok('부모가 정식 중인 자식: 추가 = additional_active, 빠짐 = partial_release', kid(null, Z('formal', '주의보')) === 'additional_active' && kid(Z('formal', '주의보'), null) === 'partial_release');
    ok('바뀐 게 없으면 null', BP.templateOf('x', Z('formal', '주의보'), Z('formal', '주의보'), null) === null);
    // 2026-11-19 운영 기록(제주 제11-49호 → 제11-50호): 발표(발효 전)가 취소되고 옛 예비가 남는 경우 = 「해제」 한 통(종전: 「주의보→주의보 격하 발효」)
    { const pend = { parent: '제주도동부앞바다', kind: 'pending', type: '풍랑', level: '주의보', tmEf: '2026년 11월 18일 13시 00분' }, yb = { parent: '제주도동부앞바다', kind: 'yebi', type: '풍랑', level: '예비', tmEf: '2026년 11월 18일 오후(12시~18시)' };
      const u = '제주도동부앞바다중남동연안바다', a1 = BP.templateOf(u, pend, yb, pend, false), a2 = BP.templateOf(u, pend, null, pend, false);
      ok('발표(발효 전) → 옛 예비로 = 해제 한 통(격하 발효가 아니다) · 발표 → 없음 도 해제', a1 && a1.templateId === 'release' && a1.level === '주의보' && a2 && a2.templateId === 'release', JSON.stringify([a1, a2])); }
}

console.log('A2. 발표(발효 전) · 다가오는 특보 · 시각 표기');
{
    const now = Date.parse('2026-11-16T01:40:00+09:00');
    const raw = { 강원북부앞바다: { parent: '강원북부앞바다', kind: 'formal', type: '풍랑', level: '주의보', tmEf: '2026년 11월 16일 04시 30분', efMs: Date.parse('2026-11-16T04:30:00+09:00'), clr: '17일 새벽(03시~06시)' } };
    const b = J.pendingOf(raw, now);
    ok('통보문 「주의보, 발효 시각 아직」 = 발표(발효 전)', b['강원북부앞바다'].kind === 'pending' && /^pending\|풍랑\|/.test(J.sig(b['강원북부앞바다'])), J.sig(b['강원북부앞바다']));
    ok('발효 시각이 지나면 정식', J.pendingOf(raw, Date.parse('2026-11-16T04:31:00+09:00'))['강원북부앞바다'].kind === 'formal');
    const P = { parent: 'x', kind: 'pending', type: '풍랑', level: '주의보', tmEf: '04시 30분' }, F = Object.assign({}, P, { kind: 'formal' });
    ok('푸시 두 걸음: 예비 없이 나타나면 publish(📢 발표) → 발효 시각에 active(🚨 발효)', BP.templateOf('x', null, P).templateId === 'publish' && BP.templateOf('x', P, F).templateId === 'active');
    // 앱 규칙(2026-11-16 사용자 「발효시각 변경이라는 명칭은 맞음 … 범위형 … 확정된 발효시간」 · 「앱과 맞춰」) — push_sender isPreToAdvisory
    ok('예비(범위) → 발표(정확한 시각) = 🕐 발효시각 변경(time_ef_change)', BP.templateOf('x', Z('yebi', '예비', { parent: 'x' }), P).templateId === 'time_ef_change');
    const Y1 = Z('yebi', '예비', { parent: 'x', tmEf: '2026년 11월 16일 오전(06시~12시)' }), Y2 = Object.assign({}, Y1, { tmEf: '2026년 11월 16일 오후(12시~18시)' });
    const e1 = BP.templateOf('x', Y1, Y2);
    ok('예비 06~12시 → 12~18시(같은 종류, 더 늦은 범위) = 발효 예정시각 연장(ef_extend, 기존·변경 후)', e1.templateId === 'ef_extend' && e1.oldTime === Y1.tmEf && e1.newTime === Y2.tmEf, e1);
    ok('예비 12~18시 → 06~12시(앞당김) = 발효시각 변경', BP.templateOf('x', Y2, Y1).templateId === 'time_ef_change');
    const F1 = Z('formal', '주의보', { parent: 'x', clr: '17일 오전(09시~12시)' });
    ok('해제 예고 오전 → 오후(같은 종류·등급, 더 늦은 범위) = 해제 예정시각 연장(yn_extend)', BP.templateOf('x', F1, Object.assign({}, F1, { clr: '17일 오후(12시~18시)' })).templateId === 'yn_extend');
    ok('해제 예고 범위 → 정확한 해제 시각 = 🕐 해제시각 변경(time_yn_change)', BP.templateOf('x', F1, Object.assign({}, F1, { clr: '2026년 11월 17일 11시 00분' })).templateId === 'time_yn_change');
    const kidY = (b, a, pc) => (BP.templateOf('x중연안바다', Object.assign({}, b, { parent: 'x' }), Object.assign({}, a, { parent: 'x' }), Z('formal', '주의보', { parent: 'x' }), pc) || {}).templateId || null;
    ok('적대검증 #4 예비 연장도 부모가 같이 바뀌면 자식 몫은 안 냄', (BP.templateOf('x중연안바다', Object.assign({}, Y1, { parent: 'x' }), Object.assign({}, Y2, { parent: 'x' }), null, true) || null) === null && BP.templateOf('x중연안바다', Object.assign({}, Y1, { parent: 'x' }), Object.assign({}, Y2, { parent: 'x' }), null, false).templateId === 'ef_extend');
    const cur = Z('formal', '주의보', { parent: 'x' }), nxt = { kind: 'pending', type: '풍랑', level: '경보', tmEf: '2025년 01월 09일 10시 00분' };
    ok('적대검증 #2 주의보 발효 중 다음 경보 = 격상 발표(level_upgrade_publish) · 경보 중 다음 주의보 = 격하 발표 · 다음 특보 시각만 바뀜 = 발효시각 변경',
        BP.upTemplate(cur, null, nxt, false).templateId === 'level_upgrade_publish' && BP.upTemplate(Z('formal', '경보', { parent: 'x' }), null, Object.assign({}, nxt, { level: '주의보' }), false).templateId === 'level_downgrade_publish'
        && BP.upTemplate(cur, nxt, Object.assign({}, nxt, { tmEf: '2025년 01월 09일 11시 00분' }), false).templateId === 'time_ef_change');
    // 2026-11-17 사용자 「풍랑주의보 발효 중인경우 같은 해역에 예비 특보가 나오는 경우 다가오는 특보로」 — 앱: 예비 = 주의보 동급(push_sender LVL_RANK)
    const upY = { kind: 'yebi', type: '풍랑', level: '예비', tmEf: '2026년 11월 16일 밤(18시~24시)' };
    ok('주의보 발효 중 + 같은 해역 예비 = 📢 발표(publish) · 경보 발효 중 + 예비 = 격하 발표', BP.upTemplate(cur, null, upY, false).templateId === 'publish' && BP.upTemplate(Z('formal', '경보', { parent: 'x' }), null, upY, false).templateId === 'level_downgrade_publish');
    ok('풍랑경보 발효 중 + 태풍 예비(종류 다름) = 「풍랑경보→태풍주의보 격상 발표」(앱과 같음 — 2026-11-17 사용자 확정)', (() => { const t = BP.upTemplate(Z('formal', '경보', { parent: 'x' }), null, Object.assign({}, upY, { type: '태풍' }), false); return t.templateId === 'type_upgrade_publish' && t.prevTypeName === '풍랑' && t.prevLevel === '경보'; })());
    ok('태풍주의보 발효 중 + 다가오는 풍랑 예비 → 태풍 예비(예비끼리 종류만) = 종류 격상 발표(앱 「예비 단계 종류 격상」)', BP.upTemplate(Z('formal', '주의보', { parent: 'x', type: '태풍' }), upY, Object.assign({}, upY, { type: '태풍' }), false).templateId === 'type_upgrade_publish');
    ok('다가오는 예비 시간창이 더 늦게 = 발효 예정시각 연장 · 다가오는 예비 → 정확한 발표 = 발효시각 변경',
        BP.upTemplate(cur, Object.assign({}, upY, { tmEf: '2026년 11월 16일 오후(12시~18시)' }), upY, false).templateId === 'ef_extend'
        && BP.upTemplate(cur, upY, { kind: 'pending', type: '풍랑', level: '주의보', tmEf: '2026년 11월 16일 19시 00분' }, false).templateId === 'time_ef_change');
    {   // 통보문의 다가오는 예비(upYebi) · 다음 정식 특보(next)는 부모 줄의 up 칸으로
        const bz = J.pendingOf({ 동해중부안쪽먼바다: { parent: '동해중부안쪽먼바다', kind: 'formal', type: '풍랑', level: '주의보', clr: '2025년 01월 11일 20시 00분', upYebi: { type: '풍랑', level: '예비', tmEf: '2025년 01월 12일 오전(06시~12시)' } } }, 0)['동해중부안쪽먼바다'];
        ok('통보문 upYebi = 지금 주의보 + up 예비(서명에 다가오는 칸이 든다)', bz.kind === 'formal' && bz.up && bz.up.kind === 'yebi' && / \^ yebi\|풍랑\|/.test(J.sig(bz)), J.sig(bz));
        const noUp = Object.assign({}, bz); delete noUp.up;
        ok('다가오는 칸만 달라도 서명이 다르다', J.sig(bz) !== J.sig(noUp));
        const nx = J.pendingOf({ P: { parent: 'P', kind: 'formal', type: '풍랑', level: '주의보', clr: '10일 밤(21시~24시)', next: { type: '풍랑', level: '경보', tmEf: '2025년 01월 09일 10시 00분', efMs: 9e15 } } }, 0).P;
        ok('통보문 「주의보 + next 경보」 = up 이 발표(발효 전)', nx.up.kind === 'pending' && nx.up.level === '경보', nx.up);
    }
    {   // 적대검증 2026-11-17 회귀
        const bz = J.pendingOf({ P: { parent: 'P', kind: 'formal', type: '풍랑', level: '주의보', clr: 'x', upYebi: { type: '풍랑', level: '예비', tmEf: '2026년 01월 19일 밤(18시~24시)' } },
            P중연안바다: { parent: 'P', kind: 'formal', type: '풍랑', level: '주의보', clr: 'x', upYebi: { type: '풍랑', level: '예비', tmEf: '2026년 01월 19일 밤(18시~24시)' } } }, 0);
        ok('D1 다가오는 특보는 부모에만(자식엔 up 없음)', bz.P.up && !bz['P중연안바다'].up);
    }
    {   // 주의보 해제 → 곧바로 예비: 그 예비를 다가오는 특보로 알린 적이 없으면 해제 + 발표(부산 2025 2-70호 — 같은 1분에 겹쳐 발표가 빠졌다, 2026-11-17)
        //   종전에는 비교 기록의 「가상 푸시」로 보던 문항 — 같은 판정 순서를 쓰는 실제 길(bulletin_push.viewOf → unitEvents)로 돌린다.
        const F = { parent: 'P', kind: 'formal', type: '풍랑', level: '주의보', clr: '2025년 02월 24일 12시 00분', tmFc: '', tmEf: '', issueMs: 1000, inMs: 1000 };   // 주의보를 낸 통보문 = 1000
        const Yb = { parent: 'P', kind: 'yebi', type: '풍랑', level: '예비', clr: '', tmFc: '2025년 02월 24일 12시 00분', tmEf: '2025년 02월 25일 오후(12시~18시)', inMs: 2000 };   // 예비 목록 = 그보다 나중(2000)
        const mk = (seq) => { const out = []; for (let i = 1; i < seq.length; i++) { const A = BP.viewOf(seq[i - 1], T0 + (i - 1) * 60e3), B = BP.viewOf(seq[i], T0 + i * 60e3);
            for (const u of new Set([...Object.keys(A), ...Object.keys(B)])) for (const e of BP.unitEvents(u, A[u], B[u], {})) out.push(e.templateId + ':' + u); } return out; };
        const r1 = mk([{ P: F }, { P: Yb }]);
        ok('같은 1분에 해제와 새 예비가 겹침(다가오는 특보로 알린 적 없음) → 해제 + 발표', r1.includes('release:P') && r1.includes('publish:P'), r1);
        const r2 = mk([{ P: F }, { P: Object.assign({}, F, { upYebi: { type: '풍랑', level: '예비', tmEf: Yb.tmEf } }) }, { P: Yb }]);
        ok('먼저 다가오는 특보로 「발표」를 냈으면, 해제 때는 해제만(발표 중복 없음)', r2.filter((x) => x === 'publish:P').length === 1 && r2[r2.length - 1] === 'release:P', r2);
        // 화면용 「자식만 특보」 부모(bulletin_status.fillParents, derived)는 부모 자신의 특보가 아니다 → 가상 푸시는 자식 몫만(적대검증 2026-11-18)
        const Kf = { parent: 'P', kind: 'formal', type: '풍랑', level: '주의보', clr: '14일 새벽(00시~03시)', tmFc: '', tmEf: '2025년 08월 13일 09시 10분', issueMs: 1000, inMs: 1000 };
        const Pd = Object.assign({}, Kf, { derived: true });
        const rk4 = mk([{}, { P중먼평수구역: Kf, P: Pd }, {}]);
        ok('평수구역만 발표·해제(수도권 2025 8-29 → 8-37호 꼴) → 자식 「발효」·「해제」 하나씩, 부모 해역 이름으로는 안 나감', rk4.length === 2 && rk4[0] === 'active:P중먼평수구역' && rk4[1] === 'release:P중먼평수구역', rk4);
        const Py = { parent: 'P', kind: 'yebi', type: '풍랑', level: '예비', clr: '', tmFc: '', tmEf: '2026년 02월 21일 밤(18시~24시)', inMs: 500 };
        const Pp = { parent: 'P', kind: 'formal', type: '풍랑', level: '주의보', clr: '23일 새벽(00시~03시)', tmFc: '', tmEf: '2026년 11월 16일 18시 00분', efMs: T0 + 9 * 3600e3, issueMs: 3000, inMs: 3000 };
        const rk5 = mk([{ P: Py }, { P중먼평수구역: Kf, P: Py }, { P중먼평수구역: Kf, P: Pp }]);
        ok('부모 예비 중 평수구역만 발표(부모는 예비 그대로) → 자식 「발효」만, 뒤에 부모가 발표되면 「발효시각 변경」(2026 2-37 → 2-38호 꼴)', rk5.join(' / ') === 'active:P중먼평수구역 / time_ef_change:P', rk5);
        // 적대검증 2026-11-17 D1 — 정식 특보보다 먼저 나온 목록의 「옛 예비」(그 정식으로 넘어간 것)는 해제 때 다시 알리지 않는다(수도권 2025-10-27 06:00)
        const r5 = mk([{ P: F }, { P: Object.assign({}, Yb, { inMs: 500 }) }]);
        ok('D1 정식보다 먼저 나온 옛 예비가 해제 뒤 남아도 「발표」를 안 냄(해제만)', r5.includes('release:P') && !r5.some((x) => /^publish|^child_prelim/.test(x)), r5);
        // D2 — 알린 다가오는 예비(25일 오후)가 해제와 같은 1분에 25일 밤으로 바뀜 → 발표가 아니라 연장
        const r6 = mk([{ P: F }, { P: Object.assign({}, F, { upYebi: { type: '풍랑', level: '예비', tmEf: Yb.tmEf, inMs: 2000 } }) }, { P: Object.assign({}, Yb, { tmEf: '2025년 02월 25일 밤(18시~24시)' }) }]);
        ok('D2 알린 다가오는 예비가 해제와 같은 1분에 더 늦은 시간창으로 → 「발효 예정시각 연장」(발표 아님)', r6.includes('ef_extend:P') && r6.filter((x) => x === 'publish:P').length === 1, r6);
    }
    ok('자식만 시각이 바뀌면 child_time_*, 부모도 같이 바뀌면 자식 몫은 안 냄(부모 푸시가 맡음)', kidY(F1, Object.assign({}, F1, { clr: '2026년 11월 17일 11시 00분' }), false) === 'child_time_yn_change' && kidY(F1, Object.assign({}, F1, { clr: '2026년 11월 17일 11시 00분' }), true) === null);
    ok('예비 시간창 이름만 다른 건 같음(아침=오전, 저녁 18~00시=밤 18~24시)', BP.winKey('2026년 11월 16일 아침(06시~12시)') === BP.winKey('2026년 11월 16일 오전(06시~12시)') && BP.winKey('2026년 11월 16일 저녁(18시~00시)') === BP.winKey('2026년 11월 16일 밤(18시~24시)'));
    ok('해제 예고도 시각으로', BP.clrKey('17일 오전(09시~12시)') === BP.clrKey('17일  오전(09시~12시)') && BP.clrKey('17일 오전(09시~12시)') !== BP.clrKey('17일 오후(12시~18시)'));
}

console.log('A3. 그 밖의 갈래 — 고장을 넣어 보니 어느 검사도 못 잡던 곳(2027-01-02, 지금 동작을 고정)');
{
    const id = (t) => (t ? t.templateId : null);
    const cur = Z('formal', '주의보', { parent: 'x' });
    const yb = (type, tmEf) => ({ kind: 'yebi', type, level: '예비', tmEf });
    const pm = '2026년 11월 16일 오후(12시~18시)', night = '2026년 11월 16일 밤(18시~24시)';
    // 다가오는 특보(upTemplate)
    ok('다가오는 예비 → 정확한 발표(같은 종류): 자식 줄이면 child_time_ef_change · 더 늦은 시간창(연장)은 자식 줄이면 내지 않는다',
        id(BP.upTemplate(cur, yb('풍랑', pm), { kind: 'pending', type: '풍랑', level: '주의보', tmEf: '2026년 11월 16일 19시 00분' }, true)) === 'child_time_ef_change' && !BP.upTemplate(cur, yb('풍랑', pm), yb('풍랑', night), true));
    const d1 = BP.upTemplate(Z('formal', '주의보', { parent: 'x', type: '태풍' }), yb('태풍', night), yb('풍랑', night), false);
    ok('다가오는 태풍 예비 → 풍랑 예비(예비끼리 종류만) = 종류 격하 발표(앞 종류 = 태풍)', id(d1) === 'type_downgrade_publish' && d1.typeName === '풍랑' && d1.prevTypeName === '태풍' && d1.prevLevel === '주의보', d1);
    const d2 = BP.upTemplate(Z('formal', '주의보', { parent: 'x', type: '태풍' }), null, yb('풍랑', night), false);
    ok('태풍주의보 발효 중 + 새로 나온 풍랑 예비 = 종류 격하 발표(앞 종류·등급 = 지금 특보)', id(d2) === 'type_downgrade_publish' && d2.prevTypeName === '태풍' && d2.prevLevel === '주의보', d2);
    // 상태 바뀜(templateOf)
    const kid = (b, a, pn, pc) => BP.templateOf('x중연안바다', b && Object.assign({}, b, { parent: 'x' }), a && Object.assign({}, a, { parent: 'x' }), pn, pc);
    const pend = (tmEf) => ({ parent: 'x', kind: 'pending', type: '풍랑', level: '주의보', tmEf });
    ok('자식: 예비 → 발표(정확한 시각) = child_time_ef_change · 부모도 같이 바뀌면 내지 않는다', id(kid(Z('yebi', '예비'), pend('04시 30분'), null, false)) === 'child_time_ef_change' && kid(Z('yebi', '예비'), pend('04시 30분'), null, true) === null);
    ok('발표(발효 전)끼리 발효 시각만 바뀜 = 발효시각 변경 · 같으면 없음 · 자식 줄이면 child_time_ef_change',
        id(BP.templateOf('x', pend('04시 30분'), pend('05시 00분'))) === 'time_ef_change' && BP.templateOf('x', pend('04시 30분'), pend('04시 30분')) === null && id(kid(pend('04시 30분'), pend('05시 00분'), null, false)) === 'child_time_ef_change');
    ok('자식에 예비가 새로: 부모 상태가 있으면 child_prelim(추가 발표) · 없으면 publish', id(kid(null, Z('yebi', '예비'), Z('formal', '주의보', { parent: 'x' }))) === 'child_prelim' && id(kid(null, Z('yebi', '예비'), null)) === 'publish');
    const tu = BP.templateOf('x', cur, Z('formal', '주의보', { parent: 'x', type: '태풍' })), td = BP.templateOf('x', Z('formal', '주의보', { parent: 'x', type: '태풍' }), cur);
    ok('발효 중 종류가 바뀜: 풍랑 → 태풍 = 종류 격상 발효 · 태풍 → 풍랑 = 종류 격하 발효(앞 종류·등급을 싣는다)', id(tu) === 'type_upgrade_active' && tu.prevTypeName === '풍랑' && tu.prevLevel === '주의보' && id(td) === 'type_downgrade_active' && td.prevTypeName === '태풍', [tu, td]);
    const ld = BP.templateOf('x', Z('formal', '경보', { parent: 'x' }), cur);
    ok('경보 → 주의보 = 등급 격하 발효(앞 등급 = 경보)', id(ld) === 'level_downgrade_active' && ld.prevLevel === '경보' && ld.level === '주의보', ld);
}

console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
