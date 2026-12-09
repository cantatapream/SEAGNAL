/**
 * 통보문 기준 푸시 — 딸린 구역(평수구역·연안바다)만 바뀔 때의 발송과 해역 줄 괄호 검사(2026-12-09).
 * 실행: node local_server/scripts/test_bulletin_push_child.js
 * 사용자 확정 2026-12-09(원문):
 *   「자식 해역만 격상(주의보→경보)·격하(경보→주의보)될 때 발표(예정)와 발효 푸시를 둘 다 보낸다. 제목은 부모용 기존 제목을 그대로 쓴다」
 *   「제목·아래 줄은 그대로, 해역 줄만 「ㅇ부모해역(괄호)」로 쓴다. 자식 이름은 부모 이름과 「중」을 뺀 짧은 이름 … 부모에 평수구역이 1개뿐이면 「평수구역」, 연안바다가 1개뿐이면 「연안바다」.
 *     괄호 끝말: 「…포함」 = 부모도 함께 바뀜(기존), 「…만」 = 부모는 그대로이고 그 구역만 바뀜(새로), 「…미발효」 = 부모는 특보, 그 구역은 없음(기존), 「…제외」 = 부모는 바뀌는데 그 구역은 이번에 안 바뀜(새로)」
 *   「기존 푸시 제목·아래 줄(발효예정·해제예정)·위치기반 경보·MMIS 쪽 동작은 바꾸지 않는다」
 * 보는 것:
 *   1. 실제 통보문 원문(운영 2026-12-04~09 대구청·광주청 10편 — fixtures/bulletin_child_zone_2026-12.json. seen = 서버가 그 통보문을 처음 본 시각)을
 *      분 단위로 다시 흘려 나가는 푸시 글. 푸시 시각은 「그 통보문을 본 다음 분」이다(운영 기록의 시각과 1분 안팎 다를 수 있다).
 *   2. 사용자 표 A~S 를 만든 사례로
 *   3. 자식만 격상(위험이 커지는 쪽)이 반드시 나가는가 · 「자식 해역 보기」를 끈 사람에게는 안 나가는가
 *   4. 같은 부모가 한 묶음에 두 줄로 들어와도 줄마다 제 괄호를 쓰는가
 *   5. MMIS 기준 묶음(괄호 글 note 가 없는 묶음)의 글은 종전 그대로인가
 * 시각은 고정값만 쓴다(Date.now 를 그때로 고정 — 문구가 달 없는 날짜의 달을 오늘 날짜로 정한다).
 * [연계] → services/bulletin_push(diffToGroups·kidsText·zoneNote) · services/push_helpers(generateMessage) · services/bulletin_status(compute)
 */
'use strict';
require('../config/zone_split')._forceForTest(true);
const path = require('path');
const P = require('../services/bulletin_push'), PH = require('../services/push_helpers'), S = require('../services/bulletin_status');
const { PARENT_TO_CHILDREN } = require('../marine_warning_crawler');

let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 900) : '')); } };
const K = (s) => Date.parse(s.replace(' ', 'T') + '+09:00');
const realNow = Date.now;
const msg = (g, on = true) => PH.generateMessage(Object.assign(on ? { showChildZones: true } : {}, g));
const kidsOf = (p) => PARENT_TO_CHILDREN[p];

// ─────────────────────────────────────────────────────────────────────────────
console.log('1. 실제 통보문 원문을 분 단위로 다시 흘림(대구청 제12-2호 예비 · 12-14 · 12-16 · 12-21 · 12-24 · 12-27 · 12-28호, 광주청 제12-16 · 12-17 · 12-20호)');
{
    const all = require(path.join(__dirname, 'fixtures', 'bulletin_child_zone_2026-12.json')).map((b) => Object.assign({ seenMs: K(b.seen) }, b));
    /** from~to 를 1분씩 돌려 나간 푸시(켠 사람 글·끈 사람 글)와 보내지 않은 바뀜을 모은다. */
    const replay = (from, to) => {
        const out = [], skipped = []; let pv = null, pm = 0;
        for (let t = K(from); t <= K(to); t += 60e3) {
            Date.now = () => t;
            const z = S.compute(all.filter((b) => b.seenMs <= t), t).zones;
            if (pv) { const r = P.diffToGroups(pv, pm, z, t); for (const g of r.groups) out.push({ at: new Date(t + 9 * 3600e3).toISOString().slice(5, 16).replace('T', ' '), g, on: msg(g), off: msg(g, false) }); skipped.push(...r.skipped); }
            pv = z; pm = t;
        }
        Date.now = realNow;
        return { out, skipped };
    };
    const find = (r, at, title) => r.out.find((x) => x.at === at && x.on.title === title);
    const line = (x, zone) => (x ? x.on.body.split('\n').find((l) => l.startsWith('ㅇ') && l.includes(zone)) : null);

    // 12-08 17:56 ~ 12-09 09:01 — 대구청 제12-24호(격상) · 제12-27호(평수구역만 격하) · 제12-28호(부모·연안바다 격하)
    const a = replay('2026-12-08 17:00', '2026-12-09 09:01');
    ok('보내지 않고 버린 바뀜이 없다(종전: 12-09 06:04 평수구역 격하 발표 · 07:00 격하 발효 두 건이 skipped)', a.skipped.length === 0, a.skipped);
    const up1 = find(a, '12-08 17:56', '📢 풍랑 주의보→경보 격상 발표'), up2 = find(a, '12-08 19:00', '🚨 풍랑 주의보→경보 격상 발효');
    ok('12-08 대구청 제12-24호 격상 발표·발효: 지금과 똑같이 「경북남부앞바다(모든 평수구역/연안바다 포함), 경북북부앞바다(연안바다 포함)」',
        up1 && up1.on.body === 'ㅇ경북남부앞바다(모든 평수구역/연안바다 포함), 경북북부앞바다(연안바다 포함)\n   - 발효예정 : 12월 8일 19시\nㅇ동해남부북쪽안쪽먼바다, 동해남부북쪽바깥먼바다\n   - 발효예정 : 12월 8일 20시'
        && up2 && up2.on.body === 'ㅇ경북남부앞바다(모든 평수구역/연안바다 포함), 경북북부앞바다(연안바다 포함)\n   - 해제예정 : 12월 10일 21시~24시', [up1 && up1.on, up2 && up2.on]);
    const d1 = find(a, '12-09 06:04', '📢 풍랑 경보→주의보 격하 발표'), d2 = find(a, '12-09 07:00', '🚨 풍랑 경보→주의보 격하 발효');
    ok('12-09 06:03 대구청 제12-27호 「풍랑주의보 변경 : 경북남부앞바다( 평수구역 )」 → 📢 격하 발표 「ㅇ경북남부앞바다(평수구역만)」 / 발효예정 12월 9일 07시',
        d1 && d1.on.body === 'ㅇ경북남부앞바다(평수구역만)\n   - 발효예정 : 12월 9일 07시', a.out.filter((x) => x.at.startsWith('12-09 06')).map((x) => x.on));
    ok('12-09 07:00 그 평수구역 격하 발효 → 🚨 격하 발효 「ㅇ경북남부앞바다(평수구역만)」 / 해제예정 12월 10일 21시~24시',
        d2 && d2.on.body === 'ㅇ경북남부앞바다(평수구역만)\n   - 해제예정 : 12월 10일 21시~24시', a.out.filter((x) => x.at === '12-09 07:00').map((x) => x.on));
    ok('그 두 통은 「자식 해역 보기」를 끈 사람에게 나가지 않는다(빈 글 → 미발송)', d1 && d2 && !d1.off.title && !d1.off.body && !d2.off.title && !d2.off.body, [d1 && d1.off, d2 && d2.off]);
    const d3 = find(a, '12-09 07:03', '📢 풍랑 경보→주의보 격하 발표'), d4 = find(a, '12-09 09:00', '🚨 풍랑 경보→주의보 격하 발효');
    ok('12-09 07:02 대구청 제12-28호(부모 격하 발표) → 「ㅇ경북남부앞바다(연안바다 포함·평수구역 제외), 경북북부앞바다(연안바다 포함)」 — 평수구역을 두 번 알리지 않는다',
        d3 && line(d3, '경북남부') === 'ㅇ경북남부앞바다(연안바다 포함·평수구역 제외), 경북북부앞바다(연안바다 포함)' && /\n   - 발효예정 : 12월 9일 09시\n/.test(d3.on.body) && a.out.filter((x) => x.at === '12-09 07:03').length === 1, a.out.filter((x) => x.at === '12-09 07:03').map((x) => x.on));
    ok('12-09 09:00 부모 격하 발효 → 같은 해역 줄 / 해제예정 12월 10일 21시~24시 · 끈 사람 글은 괄호 없이 그대로 나간다',
        d4 && d4.on.body === 'ㅇ경북남부앞바다(연안바다 포함·평수구역 제외), 경북북부앞바다(연안바다 포함)\n   - 해제예정 : 12월 10일 21시~24시' && d4.off.body === 'ㅇ경북남부앞바다, 경북북부앞바다\n   - 해제예정 : 12월 10일 21시~24시', d4 && [d4.on, d4.off]);
    const g1 = find(a, '12-09 07:02', '🕐 해제시각 변경');
    ok('12-09 07:01 광주청 제12-20호(해제 시각 확정) → 지금과 똑같이 「서해남부남쪽안쪽먼바다(평수구역 미발효)」',
        g1 && g1.on.body === 'ㅇ서해남부남쪽안쪽먼바다(평수구역 미발효)\n   - 해제예정 : 12월 9일 09시', g1 && g1.on);   // 자료에 이 해역의 통보문만 넣었다(운영 글에는 같은 줄에 서해남부북쪽안쪽먼바다도 있다)

    // 12-05 20:00 ~ 12-06 08:31 — 대구청 제12-14호(발표) · 제12-16호(평수구역만 발효 전 해제) · 제12-21호(평수구역만 다시 발표)
    const b = replay('2026-12-05 20:00', '2026-12-06 08:31');
    const r1 = find(b, '12-05 21:12', '✅ 풍랑 주의보 일부 해제');
    ok('12-05 21:12 대구청 제12-16호 「풍랑주의보 해제 : 경북남부앞바다( 평수구역 )」(발효 전 취소) → ✅ 풍랑 주의보 일부 해제 / 「ㅇ경북남부앞바다(평수구역만)」', r1 && r1.on.body === 'ㅇ경북남부앞바다(평수구역만)', b.out.filter((x) => x.at.startsWith('12-05 21:1')).map((x) => x.on));
    const r2 = find(b, '12-06 07:33', '📢 풍랑 주의보 추가 발표'), r3 = find(b, '12-06 08:30', '📢 풍랑 주의보 추가 발효');
    ok('12-06 07:32 대구청 제12-21호(평수구역만 발표) → 📢 추가 발표 「ㅇ경북남부앞바다(평수구역만)」 / 발효예정 12월 6일 08시 30분', r2 && r2.on.body === 'ㅇ경북남부앞바다(평수구역만)\n   - 발효예정 : 12월 6일 08시 30분', r2 && r2.on);
    ok('12-06 08:30 그 평수구역 발효 → 📢 추가 발효 「ㅇ경북남부앞바다(평수구역만)」 / 해제예정 12월 10일 21시~24시', r3 && r3.on.body === 'ㅇ경북남부앞바다(평수구역만)\n   - 해제예정 : 12월 10일 21시~24시', r3 && r3.on);
    ok('이 구간에 근거 없는 「예비특보 취소」는 없다(12-06 고친 것 그대로)', !b.out.some((x) => /예비특보 취소/.test(x.on.title)) && b.skipped.length === 0, b.out.map((x) => x.at + ' ' + x.on.title));

    // 12-07 06:55 ~ 08:01 — 광주청 제12-16호(부모 발표) · 제12-17호(조도부근평수구역만 발효 전 해제)
    const c = replay('2026-12-07 06:55', '2026-12-07 08:01');
    const p1 = c.out.find((x) => x.on.title === '✅ 풍랑 주의보 일부 해제'), p2 = c.out.find((x) => x.on.title === '🚨 풍랑 주의보 발효');
    ok('평수구역이 하나뿐인 먼바다(서해남부남쪽안쪽먼바다 — 조도부근평수구역): 일부 해제 「(평수구역만)」, 이어진 부모 발효 「(평수구역 미발효)」',
        p1 && p1.on.body === 'ㅇ서해남부남쪽안쪽먼바다(평수구역만)' && p2 && /^ㅇ서해남부남쪽안쪽먼바다\(평수구역 미발효\)\n/.test(p2.on.body), c.out.map((x) => [x.at, x.on]));
}

// ─────────────────────────────────────────────────────────────────────────────
// 아래는 만든 사례. 시각 2026-12-09 09:00 KST.
const T = K('2026-12-09 09:00'), H = 3600e3;
Date.now = () => T;
const formal = (parent, o) => Object.assign({ parent, kind: 'formal', type: '풍랑', level: '주의보', tmFc: '2026년 12월 08일 09시 00분', tmEf: '2026년 12월 08일 10시 00분', efMs: T - 23 * H, clr: '10일 밤(21시~24시)', inMs: T - 24 * H, issueMs: T - 24 * H }, o);
const nextOf = (o) => Object.assign({ type: '풍랑', level: '경보', tmFc: '2026년 12월 09일 09시 00분', tmEf: '2026년 12월 09일 11시 00분', efMs: T + 2 * H, clr: '10일 밤(21시~24시)', inMs: T, issueMs: T }, o);
const yebi = (parent, o) => Object.assign({ parent, kind: 'yebi', type: '풍랑', level: '예비', tmFc: '2026년 12월 08일 16시 00분', tmEf: '2026년 12월 09일 오후(12시~18시)', clr: '', inMs: T - 17 * H, endMs: T + 9 * H }, o);
/** 부모와 자식 전부가 같은 상태인 지도. 예: whole('부산앞바다') → { 부산앞바다: 주의보, …자식 셋: 주의보 } */
const whole = (...parents) => Object.fromEntries(parents.flatMap((p) => [p, ...kidsOf(p)].map((u) => [u, formal(p)])));
const run = (a, b, t1 = T + 60e3) => P.diffToGroups(a, T, b, t1);
const body = (g) => (g ? msg(g).body : null);
/** 주의보 발효 중인 부모에서 names 자식만 「경보 격상 발표」가 붙은 뒤 상태. */
const upKids = (base, names, o) => { const b = Object.assign({}, base); for (const k of names) b[k] = Object.assign({}, base[k], { next: nextOf(o) }); return b; };
const kid = (p, short) => kidsOf(p).find((k) => k === short || k === p + '중' + short);

console.log('2. 자식만 바뀜 — 「…만」(사용자 표 A~K). 자식만 격상 발표로 본다(제목은 부모용 그대로)');
{
    const soloUp = (p, shorts) => { const base = whole(p); const r = run(base, upKids(base, shorts.map((s) => kid(p, s)))); return r.groups.length === 1 && r.skipped.length === 0 ? r.groups[0] : null; };
    const expect = (tag, p, shorts, text) => { const g = soloUp(p, shorts), m = g && msg(g);
        ok(`${tag} → 「ㅇ${text}」`, g && g.templateId === 'level_upgrade_publish' && m.title === '📢 풍랑 주의보→경보 격상 발표' && m.body === `ㅇ${text}\n   - 발효예정 : 12월 9일 11시` && !msg(g, false).title, m); };
    expect('A 평수구역 1개 바다의 그 평수구역만', '경북남부앞바다', ['평수구역'], '경북남부앞바다(평수구역만)');
    expect('B 평수구역 여러 개 중 전부만', '부산앞바다', ['동부평수구역', '서부평수구역'], '부산앞바다(모든 평수구역만)');
    expect('C 여러 개 중 하나만', '부산앞바다', ['동부평수구역'], '부산앞바다(동부평수구역만)');
    expect('D 여러 개 중 일부(2개 이상)만', '인천·경기남부앞바다', ['북부앞평수구역', '남부앞평수구역'], '인천·경기남부앞바다(북부앞·남부앞평수구역만)');
    expect('E 이름 있는 평수구역 하나만', '충남북부앞바다', ['천수만평수구역'], '충남북부앞바다(천수만평수구역만)');
    expect('F 이름 있는 평수구역 전부만', '충남북부앞바다', kidsOf('충남북부앞바다'), '충남북부앞바다(모든 평수구역만)');
    // 이름 안에 가운뎃점이 든 구역(태안·서산북쪽) — 다른 구역과 나열될 때만 쉼표로 가른다(사용자 2026-12-09 「이곳은 나로 하자」). 혼자면 정식 이름 그대로, 다른 나열은 종전대로 가운뎃점.
    expect('이름에 가운뎃점이 든 구역 + 다른 구역 → 쉼표', '충남북부앞바다', ['당진평수구역', '태안·서산북쪽평수구역'], '충남북부앞바다(당진, 태안·서산북쪽평수구역만)');
    expect('이름에 가운뎃점이 든 구역 + 다른 구역 둘 → 쉼표', '충남북부앞바다', ['천수만평수구역', '안면도서쪽평수구역', '태안·서산북쪽평수구역'], '충남북부앞바다(천수만, 안면도서쪽, 태안·서산북쪽평수구역만)');
    expect('이름에 가운뎃점이 든 구역 혼자 → 정식 이름 그대로', '충남북부앞바다', ['태안·서산북쪽평수구역'], '충남북부앞바다(태안·서산북쪽평수구역만)');
    expect('가운뎃점 없는 구역끼리는 종전대로 가운뎃점', '충남북부앞바다', ['천수만평수구역', '당진평수구역'], '충남북부앞바다(천수만·당진평수구역만)');
    expect('G 연안바다 1개 바다의 연안바다만', '경북북부앞바다', ['연안바다'], '경북북부앞바다(연안바다만)');
    expect('H 이름 있는 연안바다 하나만', '제주도동부앞바다', ['우도연안바다'], '제주도동부앞바다(우도연안바다만)');
    expect('I 이름 있는 연안바다 전부만', '동해중부안쪽먼바다', kidsOf('동해중부안쪽먼바다'), '동해중부안쪽먼바다(모든 연안바다만)');
    expect('J 평수구역·연안바다 전부만(부모만 그대로)', '경북남부앞바다', ['평수구역', '연안바다'], '경북남부앞바다(모든 평수구역/연안바다만)');
    expect('K 평수구역 일부 + 연안바다만', '부산앞바다', ['동부평수구역', '연안바다'], '부산앞바다(동부평수구역·연안바다만)');
    expect('평수구역이 여럿 + 연안바다 하나인 바다(경남서부남해앞바다)의 연안바다만 → 하나뿐이라 「연안바다」', '경남서부남해앞바다', ['남해군연안바다'], '경남서부남해앞바다(연안바다만)');
    expect('연안바다가 하나뿐인 먼바다(남해서부서쪽먼바다 — 추자도연안바다) → 「연안바다」', '남해서부서쪽먼바다', ['추자도연안바다'], '남해서부서쪽먼바다(연안바다만)');
    ok('자식 이름 글: 표에 있는 부모 28곳 전부에서 「한 곳만」「전부」가 빈 글 없이 나온다', Object.keys(PARENT_TO_CHILDREN).every((p) => kidsOf(p).every((k) => P.kidsText(p, kidsOf(p), [k])) && P.kidsText(p, kidsOf(p), kidsOf(p))) && Object.keys(PARENT_TO_CHILDREN).length === 28,
        Object.keys(PARENT_TO_CHILDREN).length);
}

console.log('3. 부모와 함께 바뀜 — 「포함」「제외」「미발효」(L·M·N)');
{
    const p = '경북남부앞바다', KP = kid(p, '평수구역'), KC = kid(p, '연안바다');
    const base = whole(p);
    const L = run(base, upKids(base, [p, KP, KC])).groups;
    ok('L 부모와 자식 전부 → 「(모든 평수구역/연안바다 포함)」(기존 그대로)', L.length === 1 && body(L[0]) === 'ㅇ경북남부앞바다(모든 평수구역/연안바다 포함)\n   - 발효예정 : 12월 9일 11시', L.map(body));
    const M = run(base, upKids(base, [p, KC])).groups;
    ok('M 부모와 일부 자식만, 나머지는 이번에 안 바뀜 → 「(연안바다 포함·평수구역 제외)」', M.length === 1 && body(M[0]) === 'ㅇ경북남부앞바다(연안바다 포함·평수구역 제외)\n   - 발효예정 : 12월 9일 11시', M.map(body));
    const N = run({}, { [p]: formal(p, { efMs: T - H }) }).groups;   // 부모만 지금 발효(자식은 특보 없음)
    ok('N 부모는 특보, 자식은 특보 없음 → 「(평수구역/연안바다 미발효)」 — 종전 문구 그대로(「모든」을 붙이지 않는다)', N.length === 1 && N[0].templateId === 'active' && /^ㅇ경북남부앞바다\(평수구역\/연안바다 미발효\)\n/.test(body(N[0])), N.map(body));
    const none = run(base, upKids(base, [p])).groups;
    ok('부모만 격상, 자식은 아무도 안 오름 → 「(모든 평수구역/연안바다 제외)」(종전 「(평수구역/연안바다 격상 없음)」)', none.length === 1 && /^ㅇ경북남부앞바다\(모든 평수구역\/연안바다 제외\)\n/.test(body(none[0])), none.map(body));
    const rel = run(base, { [KP]: base[KP] }).groups;
    ok('부모·연안바다 해제, 평수구역은 주의보 그대로 → ✅ 해제 「(연안바다 포함·평수구역 제외)」(종전: 부모 이름만 — 전체 해제로 읽혔다)', rel.length === 1 && rel[0].templateId === 'release' && body(rel[0]) === 'ㅇ경북남부앞바다(연안바다 포함·평수구역 제외)', rel.map((g) => [g.templateId, body(g)]));
    const relAll = run(base, {}).groups;
    ok('부모와 자식이 함께 해제 → 부모 이름만(기존 그대로)', relAll.length === 1 && body(relAll[0]) === 'ㅇ경북남부앞바다', relAll.map(body));
}

console.log('4. 섞인 경우 — O·P·Q·R·S');
{
    const A = '경북남부앞바다', U = '울산앞바다';
    const base = whole(A, U);
    const O = run(base, upKids(base, [kid(A, '평수구역'), kid(U, '평수구역')])).groups;
    ok('O 여러 바다 자식이 같은 시각 같은 일 → 한 줄에 쉼표 「ㅇ울산앞바다(평수구역만), 경북남부앞바다(평수구역만)」(해역 순서는 해역 표 순서)', O.length === 1 && body(O[0]) === 'ㅇ울산앞바다(평수구역만), 경북남부앞바다(평수구역만)\n   - 발효예정 : 12월 9일 11시', O.map(body));
    const b2 = upKids(upKids(base, [kid(A, '평수구역')]), [kid(U, '평수구역')], { tmEf: '2026년 12월 09일 13시 00분', efMs: T + 4 * H });
    const Pg = run(base, b2).groups;
    ok('P 시각이 다름 → 시각마다 ㅇ 줄을 나눔', Pg.length === 1 && body(Pg[0]) === 'ㅇ울산앞바다(평수구역만)\n   - 발효예정 : 12월 9일 13시\nㅇ경북남부앞바다(평수구역만)\n   - 발효예정 : 12월 9일 11시', Pg.map(body));
    // Q: 같은 부모가 한 묶음에 두 줄 — 평수구역 11시 격상, 부모·연안바다 13시 격상(한 분 안에 두 통보문이 함께 온 꼴)
    const b3 = upKids(upKids(whole(A), [kid(A, '평수구역')]), [A, kid(A, '연안바다')], { tmEf: '2026년 12월 09일 13시 00분', efMs: T + 4 * H });
    const Q = run(whole(A), b3).groups;
    ok('Q 자식 먼저·부모 나중이 한 묶음에 들어와도 줄마다 제 괄호 — 「(평수구역만)」 11시 · 「(연안바다 포함·평수구역 제외)」 13시(뒤 줄 괄호가 앞 줄을 덮지 않는다)',
        Q.length === 1 && Q[0].items.length === 2 && /ㅇ경북남부앞바다\(평수구역만\)\n   - 발효예정 : 12월 9일 11시/.test(body(Q[0])) && /ㅇ경북남부앞바다\(연안바다 포함·평수구역 제외\)\n   - 발효예정 : 12월 9일 13시/.test(body(Q[0])), Q.map(body));
    ok('Q 그 묶음을 「자식 해역 보기」 끈 사람이 받으면 부모 줄(13시)만 남는다', Q.length === 1 && msg(Q[0], false).body === 'ㅇ경북남부앞바다\n   - 발효예정 : 12월 9일 13시', Q.length && msg(Q[0], false));
    // R: 한 자식 격상 발효 · 다른 자식 격하 발효
    const B = '부산앞바다', east = kid(B, '동부평수구역'), west = kid(B, '서부평수구역');
    const r0 = Object.assign(whole(B), { [west]: formal(B, { level: '경보' }) });
    const r1 = Object.assign({}, r0, { [east]: formal(B, { level: '경보' }), [west]: formal(B) });
    const R = run(r0, r1);
    const Rm = R.groups.map((g) => msg(g)).sort((x, y) => x.title.localeCompare(y.title));
    ok('R 한 자식 격상·다른 자식 격하 → 제목이 다르니 두 통', R.groups.length === 2 && R.skipped.length === 0
        && Rm.some((m) => m.title === '🚨 풍랑 주의보→경보 격상 발효' && /^ㅇ부산앞바다\(동부평수구역만\)\n/.test(m.body)) && Rm.some((m) => m.title === '🚨 풍랑 경보→주의보 격하 발효' && /^ㅇ부산앞바다\(서부평수구역만\)\n/.test(m.body)), Rm);
    // S: 부모(와 연안바다) 격하 발효 · 평수구역은 해제
    const s0 = Object.fromEntries([A, ...kidsOf(A)].map((u) => [u, formal(A, { level: '경보' })]));
    const s1 = { [A]: formal(A), [kid(A, '연안바다')]: formal(A) };
    const Sg = run(s0, s1);
    const Sm = Sg.groups.map((g) => msg(g));
    ok('S 부모 격하·자식 해제 → 제목별로 두 통(격하 쪽 「…제외」, 해제 쪽 「…만」)', Sg.groups.length === 2
        && Sm.some((m) => m.title === '🚨 풍랑 경보→주의보 격하 발효' && /^ㅇ경북남부앞바다\(연안바다 포함·평수구역 제외\)\n/.test(m.body)) && Sm.some((m) => m.title === '✅ 풍랑 경보 일부 해제' && m.body === 'ㅇ경북남부앞바다(평수구역만)'), Sm);
    // 독립 검토(2026-12-09) 지적 1: 부모·자식이 같은 순간 같은 일(격상 발효)을 겪는데 해제예고 시각만 다르다 → 한 푸시 안에 Q 와 같은 두 줄(시각이 다른 줄은 따로 — P).
    //   「…만」「…제외」는 이때 「그 시각 줄에 든 구역」을 가리킨다(부모는 다른 줄에서 함께 바뀐다) — 설계 문서 §5.1 「알고 둔 것」.
    const v1 = { [A]: formal(A, { level: '경보' }), [kid(A, '연안바다')]: formal(A, { level: '경보' }), [kid(A, '평수구역')]: formal(A, { level: '경보', clr: '10일 오전(09시~12시)' }) };
    const V = run(whole(A), v1);
    ok('부모·자식이 함께 격상 발효인데 해제예고만 다름 → 한 통 두 줄 「(연안바다 포함·평수구역 제외)」 21시~24시 · 「(평수구역만)」 09시~12시 · 버린 바뀜 없음', V.groups.length === 1 && V.skipped.length === 0
        && body(V.groups[0]) === 'ㅇ경북남부앞바다(연안바다 포함·평수구역 제외)\n   - 해제예정 : 12월 10일 21시~24시\nㅇ경북남부앞바다(평수구역만)\n   - 해제예정 : 12월 10일 09시~12시', V.groups.map(body));
}

console.log('5. 자식만 격상 — 위험이 커지는 쪽이 반드시 나간다(발표·발효 둘 다) · 종류만 바뀜');
{
    const p = '경북남부앞바다', KP = kid(p, '평수구역');
    const base = whole(p);
    const s1 = upKids(base, [KP]);
    const g1 = run(base, s1).groups;
    ok('자식만 격상 발표 → 📢 풍랑 주의보→경보 격상 발표 「ㅇ경북남부앞바다(평수구역만)」 / 발효예정', g1.length === 1 && msg(g1[0]).title === '📢 풍랑 주의보→경보 격상 발표' && body(g1[0]) === 'ㅇ경북남부앞바다(평수구역만)\n   - 발효예정 : 12월 9일 11시', g1.map((g) => msg(g)));
    const s2 = Object.assign({}, base, { [KP]: formal(p, { level: '경보', tmEf: '2026년 12월 09일 11시 00분', efMs: T + 2 * H }) });
    const r2 = P.diffToGroups(s1, T + 60e3, s2, T + 2 * H), g2 = r2.groups;
    ok('그 자식 격상 발효 → 🚨 풍랑 주의보→경보 격상 발효 「ㅇ경북남부앞바다(평수구역만)」 / 해제예정 · 버린 바뀜 없음', g2.length === 1 && r2.skipped.length === 0 && msg(g2[0]).title === '🚨 풍랑 주의보→경보 격상 발효' && body(g2[0]) === 'ㅇ경북남부앞바다(평수구역만)\n   - 해제예정 : 12월 10일 21시~24시', g2.map((g) => msg(g)));
    ok('두 통 모두 자식만 바뀐 줄(childOnly)로 표시된다 — 끈 사람에게는 빈 글', g1[0].items[0].childState.childOnly === true && g2[0].items[0].childState.childOnly === true && !msg(g1[0], false).title && !msg(g2[0], false).title);
    const s3 = Object.assign({}, base, { [KP]: formal(p, { type: '태풍' }) });
    const r3 = run(base, s3), m3 = r3.groups[0] && msg(r3.groups[0]);
    ok('자식만 종류가 바뀜(풍랑주의보 → 태풍주의보) — 기존 제목이 있어 같은 규칙으로 보낸다 「풍랑주의보→태풍주의보 격상 발효 / (평수구역만)」', r3.groups.length === 1 && r3.skipped.length === 0 && m3.title === '🚨 풍랑주의보→태풍주의보 격상 발효' && /^ㅇ경북남부앞바다\(평수구역만\)\n/.test(m3.body), [r3, m3]);
}

console.log('6. 지금 있는 자식 전용 푸시·예비특보 푸시도 같은 「…만」');
{
    const p = '제주도동부앞바다', kids = kidsOf(p), NE = kid(p, '북동연안바다'), UD = kid(p, '우도연안바다');
    const base = whole(p);
    const one = (r) => (r.groups.length === 1 ? r.groups[0] : null);
    const y0 = Object.assign({}, base); delete y0[NE];
    const a = one(run(y0, Object.assign({}, y0, { [NE]: yebi(p) })));
    ok('자식만 예비 발표 → 📢 풍랑 주의보 추가 발표 「(북동연안바다만)」', a && a.templateId === 'child_prelim' && /^ㅇ제주도동부앞바다\(북동연안바다만\)\n   - 발효예정 : /.test(body(a)), a && msg(a));
    const b = one(run(Object.assign({}, y0, { [NE]: yebi(p) }), y0));
    ok('자식만 예비 취소 → ✅ 풍랑 예비특보 취소 「(북동연안바다만)」', b && b.templateId === 'child_prelim_cancel' && msg(b).title === '✅ 풍랑 예비특보 취소' && body(b) === 'ㅇ제주도동부앞바다(북동연안바다만)', b && msg(b));
    const allY = Object.fromEntries([p, ...kids].map((u) => [u, yebi(p)]));
    const c = one(run(allY, { [p]: allY[p] }));
    ok('자식 전부만 예비 취소(부모 예비는 그대로) → 「(모든 연안바다만)」', c && c.templateId === 'child_prelim_cancel' && body(c) === 'ㅇ제주도동부앞바다(모든 연안바다만)', c && msg(c));
    const d = one(run(allY, { [NE]: allY[NE] }));
    ok('부모와 자식 둘 예비 취소, 한 자식 예비는 남음 → ✅ 예비특보 취소 「(남동·우도연안바다 포함·북동연안바다 제외)」', d && d.templateId === 'prelim_cancel' && body(d) === 'ㅇ제주도동부앞바다(남동·우도연안바다 포함·북동연안바다 제외)', d && msg(d));
    const e = one(run(base, Object.assign({}, base, { [NE]: formal(p, { clr: '11일 새벽(03시~06시)' }), [UD]: formal(p, { clr: '11일 새벽(03시~06시)' }) })));
    ok('자식 둘만 해제 예고 연장 → 「(북동·우도연안바다만)」 / 기존·변경 후 줄은 그대로', e && e.templateId === 'yn_extend' && body(e) === 'ㅇ제주도동부앞바다(북동·우도연안바다만)\n   - 기존 : 12월 10일 21시~24시\n   - 변경 후 : 12월 11일 03시~06시', e && msg(e));
    const f = one(run(base, Object.assign({}, base, { [UD]: formal(p, { clr: '2026년 12월 09일 12시 00분', relMs: T + 3 * H }) })));
    ok('자식만 해제 시각 확정 → 🕐 해제시각 변경 「(우도연안바다만)」', f && f.templateId === 'child_time_yn_change' && body(f) === 'ㅇ제주도동부앞바다(우도연안바다만)\n   - 해제예정 : 12월 9일 12시', f && msg(f));
    // 같은 부모의 자식 둘이 서로 다른 시각으로 따로 발표 — 줄마다 제 자식 이름
    const g = one(run(y0, Object.assign({}, y0, { [UD]: Object.assign({}, base[UD], { next: nextOf() }), [kid(p, '남동연안바다')]: Object.assign({}, base[kid(p, '남동연안바다')], { next: nextOf({ tmEf: '2026년 12월 09일 13시 00분', efMs: T + 4 * H }) }) })));
    ok('같은 부모의 자식 둘이 다른 시각으로 격상 발표 → 한 통 두 줄, 줄마다 제 자식(종전 꼴이면 뒤 줄 괄호가 앞 줄을 덮는다)', g && g.items.length === 2 && /ㅇ제주도동부앞바다\(우도연안바다만\)\n   - 발효예정 : 12월 9일 11시/.test(body(g)) && /ㅇ제주도동부앞바다\(남동연안바다만\)\n   - 발효예정 : 12월 9일 13시/.test(body(g)), g && msg(g));
}

console.log('7. MMIS 기준 묶음(괄호 글 note·childOnly 가 없는 묶음)은 종전 글 그대로');
{
    const p = '제주도동부앞바다', kids = kidsOf(p);
    const it = (cs, more) => Object.assign({ zones: [p], tmFc: '', tmEf: '2026년 12월 09일 11시 00분', tmYn: '10일 밤(21시~24시)', childState: Object.assign({ all: kids, active: [] }, cs) }, more);
    const m = (templateId, cs, o, on = true) => PH.generateMessage(Object.assign({ templateId, typeName: '풍랑', level: '주의보', items: [it(cs)], showChildZones: on }, o));
    ok('일부 해제 「(북동연안바다만 해제)」 · 추가 발효 「(북동연안바다 추가 발효)」 · 추가 발표 「(북동연안바다 추가 발표)」', m('partial_release', { active: kids, released: [kids[0]] }).body === 'ㅇ제주도동부앞바다(북동연안바다만 해제)'
        && m('additional_active', { active: kids, added: [kids[0]] }).body.startsWith('ㅇ제주도동부앞바다(북동연안바다 추가 발효)\n') && m('child_prelim', { active: kids, added: [kids[0]] }).body.startsWith('ㅇ제주도동부앞바다(북동연안바다 추가 발표)\n'));
    ok('격상 「(연안바다 격상 없음)」 · 부분 포함 「(북동연안바다, 우도연안바다 포함)」 · 전부 「(모든 연안바다 포함)」 · 없음 「(연안바다 미발효)」', m('level_upgrade_active', {}, { level: '경보', prevLevel: '주의보' }).body.startsWith('ㅇ제주도동부앞바다(연안바다 격상 없음)\n')
        && m('active', { active: [kids[0], kids[2]] }).body.startsWith('ㅇ제주도동부앞바다(북동연안바다, 우도연안바다 포함)\n') && m('active', { active: kids }).body.startsWith('ㅇ제주도동부앞바다(모든 연안바다 포함)\n') && m('active', {}).body.startsWith('ㅇ제주도동부앞바다(연안바다 미발효)\n'));
    ok('예비 취소 「(…만 취소)」 · 시각 변경 「(…만 시각 변경)」 · 연장 「(우도연안바다)」', m('child_prelim_cancel', { active: kids, released: [kids[1]] }).body === 'ㅇ제주도동부앞바다(남동연안바다만 취소)'
        && m('child_time_yn_change', { active: kids, parentTimeUnchanged: true, timeChanged: [kids[2]] }).body.startsWith('ㅇ제주도동부앞바다(우도연안바다만 시각 변경)\n')
        && PH.generateMessage({ templateId: 'yn_extend', typeName: '풍랑', level: '주의보', showChildZones: true, items: [it({ active: kids, extended: [kids[2]] }, { oldTime: '10일 밤(21시~24시)', newTime: '11일 새벽(03시~06시)' })] }).body.startsWith('ㅇ제주도동부앞바다(우도연안바다)\n'));
    ok('끈 사람 글: 괄호 없이 그대로(자식 전용 종류의 빈 글 규칙도 종전 그대로)', m('active', { active: kids }, {}, false).body.startsWith('ㅇ제주도동부앞바다\n') && m('partial_release', { active: kids, released: [kids[0]] }, {}, false).body === 'ㅇ제주도동부앞바다' && !m('child_prelim_cancel', { released: [kids[1]] }, {}, false).title);
}

Date.now = realNow;
console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
