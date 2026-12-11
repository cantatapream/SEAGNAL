/**
 * 통보문 기준 푸시 묶기(services/bulletin_push) 검사 — 통보문 상태의 바뀜이 실제 앱 푸시와 같은 꼴(부모 해역 + 괄호 설명)로 묶이는가.
 * 실행: node local_server/scripts/test_bulletin_push.js
 * 사용자 확정 2026-11-20 「부모이름으로 자식해역을 묶어도록 해놓은게 기존의 규칙 아니야 ?」「지금 기준을 통보문 기준에 그대로 적용하면 되는거 아니니 ?」
 *   · 2026-11-30 「MMIS 정보가 아니라 통보문 기준으로 푸시 알림이 나가도록」. 문구는 실제 푸시 함수(push_helpers.generateMessage)로 만들어 본다.
 * 시각은 고정값만 쓴다(Date.now 를 고정 — 푸시 문구가 「29일」의 달을 오늘 날짜로 정하기 때문).
 */
'use strict';
require('../config/zone_split')._forceForTest(true);
const P = require('../services/bulletin_push'), PH = require('../services/push_helpers'), BC = require('../services/bulletin_compare');

let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 600) : '')); } };
const T = Date.parse('2026-11-23T09:00:00+09:00'), H = 3600e3;
Date.now = () => T;
const CN = '충남북부앞바다', CK = ['천수만평수구역', '안면도서쪽평수구역', '당진평수구역', '태안·서산북쪽평수구역'];
const JE = '제주도동부앞바다', JK = ['제주도동부앞바다중북동연안바다', '제주도동부앞바다중남동연안바다', '제주도동부앞바다중우도연안바다'];
const FAR = '동해중부바깥먼바다';
const WIN = '2026년 11월 23일 오전(06시~12시)';
const yebi = (parent, o) => Object.assign({ parent, kind: 'yebi', type: '풍랑', level: '예비', tmFc: '2026년 11월 22일 16시 00분', tmEf: WIN, clr: '', inMs: T - 17 * H, endMs: T + 3 * H }, o);
const formal = (parent, efMs, o) => Object.assign({ parent, kind: 'formal', type: '풍랑', level: '주의보', tmFc: '2026년 11월 23일 09시 00분', tmEf: '2026년 11월 23일 11시 00분', efMs, clr: '24일 오전(09시~12시)', inMs: T, issueMs: T }, o);
const all = (parent, kids, f) => Object.fromEntries([parent, ...kids].map((u) => [u, f(parent)]));
const run = (a, b, t0 = T, t1 = T + 60e3) => P.diffToGroups(a, t0, b, t1);
const msg = (g, on = true) => PH.generateMessage(Object.assign(on ? { showChildZones: true } : {}, g));
const one = (r) => (r.groups.length === 1 ? r.groups[0] : null);

console.log('A. 부모와 자식이 함께 바뀜 → 부모 한 줄 + 「포함」');
{
    const r = run({}, all(CN, CK, (p) => yebi(p)));
    const g = one(r), m = g && msg(g), off = g && msg(g, false);
    ok('함께 예비 발표 = publish 한 묶음, 해역 칸에는 부모만', g && g.templateId === 'publish' && g.items.length === 1 && g.items[0].zones.join() === CN, r.groups);
    ok('켠 사람 글: 「충남북부앞바다(모든 평수구역 포함)」 · 끈 사람 글: 괄호 없음', m && /ㅇ충남북부앞바다\(모든 평수구역 포함\)\n/.test(m.body) && m.title === '📢 풍랑 주의보 발표' && off.body.startsWith('ㅇ충남북부앞바다\n'), [m, off]);
    const r2 = run(all(CN, CK, (p) => formal(p, T - H)), {});
    ok('함께 해제 = release 한 묶음(자식 몫 따로 없음), 괄호 없음', one(r2) && one(r2).templateId === 'release' && msg(one(r2)).body === 'ㅇ충남북부앞바다', r2.groups);
    const r3 = run(Object.assign(all(CN, CK, (p) => yebi(p)), { [FAR]: yebi(FAR) }), Object.assign(all(CN, CK, (p) => formal(p, T + 2 * H)), { [FAR]: formal(FAR, T + 3 * H, { tmEf: '2026년 11월 23일 12시 00분' }) }));
    const m3 = one(r3) && msg(one(r3));
    ok('예비 → 발표(발효 시각 확정) = 발효시각 변경, 해역 둘은 한 묶음에 시각별로', one(r3) && one(r3).templateId === 'time_ef_change' && one(r3).items.length === 2 && /충남북부앞바다\(모든 평수구역 포함\)\n   - 발효예정 : 11월 23일 11시/.test(m3.body) && /ㅇ동해중부바깥먼바다\n   - 발효예정 : 11월 23일 12시/.test(m3.body), m3);
}

console.log('B. 부모만 바뀌고 자식은 빠짐(「평수구역 제외」) — 운영 2026-11-23 대전');
{
    const s0 = all(CN, CK, (p) => yebi(p));
    const s1 = Object.assign({}, s0, { [CN]: formal(CN, T + 2 * H) });           // 09:03 부모만 발표(11시 발효) — 자식은 예비 그대로
    const g1 = one(run(s0, s1));
    ok('발표: 발효시각 변경, 자식은 예비로 따로 있다 → 「(모든 평수구역 제외)」(「미발표」라고 단정하지 않는다 — 2026-12-09 부터 괄호 없음 대신 「제외」)', g1 && g1.templateId === 'time_ef_change' && g1.items[0].childState.unknown === true && msg(g1).body.startsWith('ㅇ충남북부앞바다(모든 평수구역 제외)\n'), g1 && msg(g1));
    const g2 = one(run(s1, s1, T + 60e3, T + 2 * H));                          // 11:00 발효 시각이 됨
    ok('발효: 「(평수구역 미발효)」 — 자식은 정식 특보가 아니다', g2 && g2.templateId === 'active' && /ㅇ충남북부앞바다\(평수구역 미발효\)/.test(msg(g2).body), g2 && msg(g2));
    const s3 = { [CN]: s1[CN] };                                              // 11:04 예비 목록 「없음」 — 자식 예비가 사라짐
    const g3 = one(run(s1, s3, T + 2 * H, T + 2 * H + 4 * 60e3));
    const m3 = g3 && msg(g3);
    ok('자식만 예비 취소 = child_prelim_cancel 한 통 「(모든 평수구역만)」(종전 「(천수만평수구역, …만 취소)」)', g3 && g3.templateId === 'child_prelim_cancel' && m3.title === '✅ 풍랑 예비특보 취소' && m3.body === 'ㅇ충남북부앞바다(모든 평수구역만)', m3);
    ok('「자식 해역 보기」를 끈 사람에게는 이 푸시가 없다(빈 문구)', g3 && !msg(g3, false).title);
}

console.log('C. 자식만 바뀜 → 자식 전용 종류로 부모 한 줄');
{
    const base = all(JE, JK, (p) => formal(p, T - 5 * H, { clr: '25일 새벽(03시~06시)' }));
    const s1 = Object.assign({}, base, { [JK[1]]: formal(JE, T - 5 * H, { clr: '2026년 11월 23일 10시 00분', relMs: T + H }) });
    const g1 = one(run(base, s1)), m1 = g1 && msg(g1);
    ok('자식만 해제 시각이 정해짐 = child_time_yn_change 「(남동연안바다만)」(종전 「…만 시각 변경」)', g1 && g1.templateId === 'child_time_yn_change' && m1.title === '🕐 해제시각 변경' && /ㅇ제주도동부앞바다\(남동연안바다만\)\n   - 해제예정 : 11월 23일 10시/.test(m1.body), m1);
    const s2 = Object.assign({}, base); delete s2[JK[1]];
    const g2 = one(run(s1, s2)), m2 = g2 && msg(g2);
    ok('자식만 해제 = partial_release 「(남동연안바다만)」(종전 「…만 해제」)', g2 && g2.templateId === 'partial_release' && m2.title === '✅ 풍랑 주의보 일부 해제' && m2.body === 'ㅇ제주도동부앞바다(남동연안바다만)', m2);
    const s3 = Object.assign({}, s2, { [JK[1]]: formal(JE, T + 2 * H, { level: '경보', tmEf: '2026년 11월 23일 11시 00분', clr: '23일 밤(21시~24시)' }) });
    const g3 = one(run(s2, s3)), m3 = g3 && msg(g3);
    ok('자식만 새 발표 = child_prelim 「(남동연안바다만)」(종전 「… 추가 발표」), 등급은 그 자식 것(경보)', g3 && g3.templateId === 'child_prelim' && m3.title === '📢 풍랑 경보 추가 발표' && /ㅇ제주도동부앞바다\(남동연안바다만\)\n   - 발효예정 : 11월 23일 11시/.test(m3.body), m3);
    const g4 = one(run(s3, s3, T + 60e3, T + 2 * H)), m4 = g4 && msg(g4);
    ok('그 자식이 발효 = additional_active 「(남동연안바다만)」(종전 「… 추가 발효」)', g4 && g4.templateId === 'additional_active' && m4.title === '📢 풍랑 경보 추가 발효' && /ㅇ제주도동부앞바다\(남동연안바다만\)\n/.test(m4.body), m4);
    const kidOnly = { [JK[0]]: formal(JE, T - H), [JE]: Object.assign(formal(JE, T - H), { derived: true }) };   // 자식만 특보(부모 칸은 화면용으로 채운 것)
    const g5 = one(run({}, kidOnly));
    ok('부모는 특보가 없고 자식만 발효 — 부모 이름 한 줄로 추가 발효(해역 칸은 부모)', g5 && g5.templateId === 'additional_active' && g5.items[0].zones.join() === JE && /ㅇ제주도동부앞바다\(북동연안바다만\)\n/.test(msg(g5).body), g5 && msg(g5));
    const s6 = Object.assign({}, base, { [JK[0]]: formal(JE, T - 5 * H, { clr: '26일 새벽(03시~06시)' }), [JK[2]]: formal(JE, T - 5 * H, { clr: '26일 새벽(03시~06시)' }) });
    const g6 = one(run(base, s6)), m6 = g6 && msg(g6);
    ok('자식 둘만 해제 예고가 같은 값으로 늦춰짐 = 연장 한 줄 「(북동·우도연안바다만)」(종전 「(북동연안바다, 우도연안바다)」)', g6 && g6.templateId === 'yn_extend' && g6.items.length === 1 && /ㅇ제주도동부앞바다\(북동·우도연안바다만\)\n   - 기존 : 11월 25일 03시~06시\n   - 변경 후 : 11월 26일 03시~06시/.test(m6.body), m6);
}

console.log('D. 격상·격하 — 함께 오른 자식은 「포함」, 안 오른 자식은 「제외」 · 자식만 오르내리면 부모용 제목 그대로 「…만」(2026-12-09)');
{
    const s0 = all(JE, JK, (p) => formal(p, T - 5 * H));
    const up = (o) => Object.assign({ type: '풍랑', level: '경보', tmFc: '2026년 11월 23일 09시 00분', tmEf: '2026년 11월 23일 11시 00분', efMs: T + 2 * H, clr: '25일 새벽(03시~06시)', inMs: T, issueMs: T }, o);
    const s1 = Object.assign({}, s0); for (const u of [JE, JK[0], JK[2]]) s1[u] = Object.assign({}, s0[u], { next: up() });
    const g1 = one(run(s0, s1)), m1 = g1 && msg(g1);
    ok('격상 발표(남동연안바다 제외): 「(북동·우도연안바다 포함·남동연안바다 제외)」', g1 && g1.templateId === 'level_upgrade_publish' && m1.title === '📢 풍랑 주의보→경보 격상 발표' && /ㅇ제주도동부앞바다\(북동·우도연안바다 포함·남동연안바다 제외\)\n   - 발효예정 : 11월 23일 11시/.test(m1.body), m1);
    const s2 = Object.assign({}, s0); for (const u of [JE, JK[0], JK[2]]) s2[u] = formal(JE, T + 2 * H, { level: '경보', clr: '25일 새벽(03시~06시)' });
    const g2 = one(run(s1, s2, T + 60e3, T + 2 * H)), m2 = g2 && msg(g2);
    ok('격상 발효: 같은 자식만 포함, 그대로인 남동연안바다는 사건 없이 「제외」', g2 && g2.templateId === 'level_upgrade_active' && /\(북동·우도연안바다 포함·남동연안바다 제외\)/.test(m2.body), m2);
    const s3 = Object.assign({}, s0, { [JE]: Object.assign({}, s0[JE], { next: up() }) });
    const g3 = one(run(s0, s3));
    ok('자식이 아무도 안 오르면 「(모든 연안바다 제외)」(종전 「(연안바다 격상 없음)」)', g3 && /ㅇ제주도동부앞바다\(모든 연안바다 제외\)/.test(msg(g3).body), g3 && msg(g3));
    const s4 = Object.assign({}, s0, { [JK[1]]: formal(JE, T - 5 * H, { level: '경보' }) });
    const r4 = run(s0, s4);
    const g4 = one(r4), m4 = g4 && msg(g4);
    ok('자식만 등급이 오름(부모 그대로) — 부모용 제목 「격상 발효」로 보낸다 「(남동연안바다만)」(종전: 보내지 않고 skipped)', g4 && g4.templateId === 'level_upgrade_active' && r4.skipped.length === 0 && m4.title === '🚨 풍랑 주의보→경보 격상 발효' && /^ㅇ제주도동부앞바다\(남동연안바다만\)\n   - 해제예정 : /.test(m4.body) && g4.items[0].childState.childOnly === true, [r4, m4]);
    ok('「자식 해역 보기」를 끈 사람에게는 이 푸시가 없다(빈 문구 — 부모는 그대로인데 부모 이름만 적힌 격상이 나가지 않게)', g4 && !msg(g4, false).title && !msg(g4, false).body, g4 && msg(g4, false));
    // 운영 2026-11-29 광주 제11-69호: 부모 경보 → 주의보 「변경」(부모 이름만)이 줄곧 주의보였던 평수구역까지 덮음
    const JN = '전남북부서해앞바다', JNK = '전남북부서해앞바다중평수구역';
    const a = { [JN]: formal(JN, T - 5 * H, { level: '경보' }), [JNK]: formal(JN, T - 20 * H) };
    const nx = up({ level: '주의보' });
    const b = { [JN]: Object.assign({}, a[JN], { next: nx }), [JNK]: Object.assign({}, a[JNK], { next: nx }) };
    const r5 = run(a, b), g5 = one(r5);
    ok('이미 그 등급인 자식의 「다음 특보」는 새 소식이 아니다 — 부모 격하 발표 한 통만 「(평수구역 제외)」(종전 「(평수구역 격하 없음)」)', g5 && g5.templateId === 'level_downgrade_publish' && /ㅇ전남광주북부서해앞바다\(평수구역 제외\)|ㅇ전남북부서해앞바다\(평수구역 제외\)/.test(msg(g5).body), [r5.groups.map((g) => g.templateId), g5 && msg(g5)]);
    const c = { [FAR]: formal(FAR, T - 5 * H, { clr: '2026년 11월 23일 10시 00분', relMs: T + H }) };
    const d = { [FAR]: Object.assign({}, c[FAR], { next: up({ level: '주의보', tmEf: '2026년 11월 23일 13시 00분', efMs: T + 4 * H }) }) };
    ok('해제를 앞둔 특보 위의 같은 등급 재발표는 진짜 새 특보 — 발표를 알린다', one(run(c, d)) && one(run(c, d)).templateId === 'publish', run(c, d).groups.map((g) => g.templateId));
}

console.log('E. 해제 예고 연장 — 달·해를 넘겨도(나중 과제 ⑧, 운영 2026-11-29 「29일 밤 → 1일 밤」)');
{
    Date.now = () => Date.parse('2026-11-29T21:58:00+09:00');
    const a = { [FAR]: formal(FAR, T - 5 * H, { clr: '29일 밤(21시~24시)' }) }, b = { [FAR]: formal(FAR, T - 5 * H, { clr: '1일 밤(21시~24시)' }) };
    const g = one(run(a, b)), m = g && msg(g);
    ok('29일 밤 → 1일 밤 = 「해제 예정시각 연장」(종전 「해제시각 변경」)', g && g.templateId === 'yn_extend' && m.title === '🕐 풍랑 주의보 해제 예정시각 연장' && /기존 : 11월 29일 21시~24시\n   - 변경 후 : 12월 1일 21시~24시/.test(m.body), m);
    ok('거꾸로(1일 → 29일)는 연장이 아니다 · 같은 달 안은 종전대로', one(run(b, a)).templateId === 'time_yn_change'
        && BC.templateOf(FAR, formal(FAR, 0, { clr: '24일 오전(09시~12시)' }), formal(FAR, 0, { clr: '24일 밤(21시~24시)' }), null).templateId === 'yn_extend'
        && BC.templateOf(FAR, formal(FAR, 0, { clr: '24일 밤(21시~24시)' }), formal(FAR, 0, { clr: '24일 오전(09시~12시)' }), null).templateId === 'time_yn_change');
    Date.now = () => Date.parse('2026-12-31T22:00:00+09:00');
    const g2 = one(run({ [FAR]: formal(FAR, T - 5 * H, { clr: '31일 밤(21시~24시)' }) }, { [FAR]: formal(FAR, T - 5 * H, { clr: '1일 새벽(03시~06시)' }) }));
    ok('해 넘김(12월 31일 → 1월 1일)도 연장, 글자는 「1월 1일」', g2 && g2.templateId === 'yn_extend' && /변경 후 : 1월 1일 03시~06시/.test(msg(g2).body), g2 && msg(g2));
    Date.now = () => T;
}

console.log('G. 독립 검토(2026-11-30)가 재현한 구멍 — 고친 뒤');
{
    // ① 부모는 예비, 자식 넷은 먼저 발효 중 → 부모가 발표(발효 전)로: 발효 중인 자식에 「미발표」를 달지 않는다
    const a = Object.assign(all(CN, CK, (p) => formal(p, T - 5 * H)), { [CN]: yebi(CN) });
    const b = Object.assign({}, a, { [CN]: formal(CN, T + 2 * H) });
    const g1 = one(run(a, b));
    ok('부모 발표 + 자식은 이미 발효 중: 「(모든 평수구역 제외)」(「평수구역 미발표」는 틀린 말 — 2026-12-09 부터 괄호 없음 대신 「제외」)', g1 && g1.templateId === 'time_ef_change' && msg(g1).body.startsWith('ㅇ충남북부앞바다(모든 평수구역 제외)\n'), g1 && msg(g1));
    // ② 같은 해제 시각인데 글자 꼴이 다름 → 한 통
    const c = all(CN, CK, (p) => formal(p, T - 5 * H));
    const d = Object.assign(all(CN, CK, (p) => formal(p, T - 5 * H, { clr: '23일 21시' })), { [CN]: formal(CN, T - 5 * H, { clr: '2026년 11월 23일 21시 00분' }) });
    const r2 = run(c, d);
    ok('같은 시각인데 글자 꼴만 다르면 같은 사건 — 부모 한 통에 「모든 평수구역 포함」(「…만 시각 변경」 따로 없음)', r2.groups.length === 1 && r2.groups[0].templateId === 'time_yn_change' && r2.groups[0].items.length === 1 && /\(모든 평수구역 포함\)/.test(msg(r2.groups[0]).body), r2.groups.map((g) => [g.templateId, g.items.length]));
    ok('시각 열쇠: 꼴이 달라도 같은 값 · 범위는 날·시', P.timeKey('2026년 11월 23일 21시 00분') === P.timeKey('23일 21시') && P.timeKey('24일 오전(09시~12시)') === '24|9-12' && P.timeKey('23일 21시 30분') !== P.timeKey('23일 21시'));
    // ③ 부모 경보 + 자식 주의보가 함께 끝남 → 해제 한 통
    const e = Object.assign(all(CN, CK, (p) => formal(p, T - 5 * H)), { [CN]: formal(CN, T - 5 * H, { level: '경보' }) });
    const r3 = run(e, {});
    ok('등급이 달라도 함께 끝나면 「해제」 한 통(「일부 해제」 따로 없음)', r3.groups.length === 1 && r3.groups[0].templateId === 'release' && r3.groups[0].level === '경보', r3.groups.map((g) => g.templateId + g.level));
    // ④ 해제를 앞둔 특보가 끝나며 기다리던 다음 특보(발효 전)가 이어받음 → 앞 특보의 해제(다음 특보는 이미 알렸다)
    const nx = { type: '풍랑', level: '경보', tmFc: '2026년 11월 23일 09시 00분', tmEf: '2026년 11월 23일 13시 00분', efMs: T + 4 * H, clr: '24일 오전(09시~12시)', inMs: T, issueMs: T };
    const f = { [FAR]: formal(FAR, T - 5 * H, { clr: '2026년 11월 23일 10시 00분', relMs: T + H, next: nx }) };
    const h = { [FAR]: Object.assign({ parent: FAR, kind: 'formal' }, nx) };
    const r4 = run(f, h, T, T + H);
    ok('이어받는 순간: 앞 특보 「해제」 한 통만(다음 특보를 다시 「발표」하지 않는다)', r4.groups.length === 1 && r4.groups[0].templateId === 'release' && r4.groups[0].level === '주의보', r4.groups.map((g) => g.templateId + g.level));
    const f2 = { [FAR]: formal(FAR, T - 5 * H, { clr: '2026년 11월 23일 10시 00분', relMs: T + H }) };
    const r5 = run(f2, h, T, T + H);
    ok('알린 적 없는 다음 특보면 해제와 발표를 함께', r5.groups.map((g) => g.templateId).sort().join() === 'publish,release', r5.groups.map((g) => g.templateId));
    // 해제 예정(relMs) 없이 정식 → 발효 전으로 바뀜(같은 통보문이 지금 특보를 갈아끼움) = 해제가 아니다 — 거짓 「해제」를 내지 않는다(재검토 2026-11-30)
    const f3 = { [FAR]: formal(FAR, T - 5 * H) };
    const r6 = run(f3, h, T, T + H);
    ok('해제 예정이 없던 특보가 발효 전 특보로 바뀌면 「해제」를 내지 않는다(발표만)', r6.groups.length === 1 && r6.groups[0].templateId === 'publish' && r6.groups[0].level === '경보', r6.groups.map((g) => g.templateId + g.level));
}

console.log('F. 묶음 꼴 — push_sender 가 보내는 payload 와 같다');
{
    const r = run({}, Object.assign(all(CN, CK, (p) => yebi(p)), { [FAR]: formal(FAR, T - H) }));
    ok('종류가 다르면 묶음이 나뉜다(발표·발효), 칸 이름은 templateId·typeName·level·items·prevTypeName·prevLevel', r.groups.length === 2 && r.groups.every((g) => ['templateId', 'typeName', 'level', 'items', 'prevTypeName', 'prevLevel'].every((k) => k in g)) && r.groups.map((g) => g.templateId).sort().join() === 'active,publish', r.groups);
    ok('바뀐 것이 없으면 빈 목록', run(all(CN, CK, (p) => yebi(p)), all(CN, CK, (p) => yebi(p))).groups.length === 0);
    const v = P.viewOf({ [CN]: formal(CN, T + H), [JE]: Object.assign(formal(JE, T - H), { derived: true, upYebi: { type: '풍랑', level: '예비', tmEf: WIN } }) }, T);
    ok('모습: 발효 전 정식 = pending · 자식만 특보인 부모는 자기 것(다가오는 예비)만', v[CN].own.kind === 'pending' && v[JE].own.kind === 'yebi' && v[JE].up === null, v);
}

console.log('H. 「기존」 시각의 달 — 지난 창도 바른 달로(전체 재검토 2026-11-30)');
{
    const K = (x) => Date.parse(x.replace(' ', 'T') + '+09:00');
    ok('달 없는 「D일 …」에 가장 가까운 날짜의 해·달을 붙인다(어제·지난달 말·다음 달 초) · 달이 있으면 그대로',
        P.nearDate('26일 밤(21시~24시)', K('2025-01-27 00:01')) === '2025년 01월 26일 밤(21시~24시)' && P.nearDate('31일 밤(21시~24시)', K('2026-01-01 00:02')) === '2025년 12월 31일 밤(21시~24시)'
        && P.nearDate('1일 밤(21시~24시)', K('2026-11-29 22:00')) === '2026년 12월 01일 밤(21시~24시)' && P.nearDate('2026년 11월 30일 23시 00분', K('2026-11-30 21:00')) === '2026년 11월 30일 23시 00분' && P.nearDate('', 0) === '');
    // 실제 2025-01-27 00:01 제주 제1-50호 꼴: 「26일 밤」 창이 막 끝난 뒤의 해제 예고 연장 — 종전 문구 「기존 : 2월 26일」
    const realNow = Date.now; Date.now = () => K('2025-01-27 00:01');
    try {
        const a = { [FAR]: formal(FAR, K('2025-01-25 00:00'), { clr: '26일 밤(21시~24시)' }) }, b = { [FAR]: formal(FAR, K('2025-01-25 00:00'), { clr: '30일 새벽(03시~06시)' }) };
        const r = P.diffToGroups(a, K('2025-01-27 00:00'), b, K('2025-01-27 00:01'));
        const g = r.groups.find((x) => x.templateId === 'yn_extend');
        const msg = g ? require('../services/push_helpers').generateMessage(g).body : '';
        ok('자정 직후의 해제 예고 연장: 「기존」이 지난달·다음달이 아니라 어제(1월 26일)로 나간다', !!g && /기존 : 1월 26일 21시~24시/.test(msg) && /변경 후 : 1월 30일 03시~06시/.test(msg), [r.groups.map((x) => x.templateId), msg]);
    } finally { Date.now = realNow; }
}

console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
