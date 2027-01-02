/**
 * 관리자 확인·결정(services/bulletin_admin_decide + bulletin_status 의 결정 끼워 넣기) 검사.
 * 실행: node local_server/scripts/test_bulletin_admin_decide.js
 * 사용자 2026-11-30 「관리자가 판단하여 결정한 경우 그 결정을 반영할 수 있는 기능」「해역을 선택하고 해제, 발효 등 선택할 수 있도록 …」 · 2026-12-01 「4-2」「5-1」「6-3」「7-1」.
 * 설계: services/bulletin_admin_decide.design.md(§6·§10.5 의 「대기 중·결정 뒤 생기는 일」을 문항 이름에 #번호로 적었다).
 * 네트워크·실제 푸시 없음. 시각은 고정값만 쓴다.
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const S = require('../services/bulletin_status');
const P = require('../services/bulletin_push');
const D = require('../services/bulletin_admin_decide');

let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 500) : '')); } };
const K = (s) => Date.parse(s.replace(' ', 'T') + '+09:00');
const W = (ho, tmIn, o) => ({ code: 'W' + ho, office: '제주청', rpt: '6', result: Object.assign({ t1Title: ho, tmFc: tmIn + ':00.0', tmIn: tmIn + ':30.0', t1: '', t2: '', t3: '', t4: '', t6: 'o 없음', t7: 'o 없음', other: 'o 없음' }, o) });
const Y = (ho, tmIn, t4) => ({ code: 'Y' + ho, office: '제주청', rpt: '7', result: { t1Title: ho, tmFc: tmIn + ':00.0', tmIn: tmIn + ':30.0', t4, t5: '', other: 'o 없음' } });
const U = '제주도서부앞바다', KID = '제주도서부앞바다중남서연안바다';
const ALL = [U, ...require('../analysis/bulletin_survey/lifecycle_check').childrenOf(U)];   // 큰 해역 + 딸린 구역 전부(화면의 기본 고름)
const dec = (id, at, action, units, o) => Object.assign({ id, at: K(at), office: '제주청', units, action }, o);
const src = (b, units) => ({ srcs: Object.fromEntries(units.map((u) => [u, { ho: b.result.t1Title, inMs: K(b.result.tmIn.slice(0, 19)) }])) });   // 그 특보를 낸 통보문(발효시각·발표취소 결정에 적히는 것)
const tmpl = (a, b, ms) => P.diffToGroups(a, ms, b, ms).groups.map((g) => g.templateId).sort().join(',');
// 14일 10:00 주의보 발표(13시 발효, 해제 예고 15일 오전) — 부모 이름만 = 자식 포함
const issue = W('제11-1호', '2026-11-14 10:00', { t1: '풍랑주의보 발표', t2: '(1) 풍랑주의보 발표 : 제주도서부앞바다', t3: '(1) 풍랑주의보 발표 : 2026년 11월 14일 13시 00분', t4: '(1) 풍랑주의보 발표\n  o 해제 예고: 15일 오전(06시~12시)' });
const upgrade = W('제11-2호', '2026-11-14 15:00', { t1: '풍랑경보 변경', t2: '(1) 풍랑경보 변경 : 제주도서부앞바다', t3: '(1) 풍랑경보 변경 : 2026년 11월 14일 18시 00분', t4: '(1) 풍랑경보 변경\n  o 해제 예고: 16일 오전(06시~12시)' });
const extend = W('제11-3호', '2026-11-14 17:00', { t1: '풍랑주의보 해제예고연장', t2: '(1) 풍랑주의보 해제예고연장 : 제주도서부앞바다', t4: '(1) 풍랑주의보 해제예고연장\n  o 해제 예고: 16일 밤(18시~24시)' });

(async () => {
    console.log('A. 해제 — 규칙의 해제와 같은 길');
    {
        const list = [issue], t = K('2026-11-14 14:30');
        const base = S.compute(list, t).zones;
        ok('바탕: 14:30 주의보 발효 중(큰 해역 + 딸린 구역)', base[U] && base[U].kind === 'formal' && !(base[U].efMs > t) && !!base[KID]);
        const d = [dec('d1', '2026-11-14 14:20', '해제', [U, ...Object.keys(base).filter((u) => u !== U && base[u].parent === U)])];
        const r = S.compute(list, t, [], d);
        ok('「지금 해제」: 다음 계산에서 그 구역이 빠진다', !r.zones[U] && !r.zones[KID], Object.keys(r.zones));
        ok('푸시는 평소 「해제」 한 묶음', tmpl(base, r.zones, t) === 'release', tmpl(base, r.zones, t));
        ok('결정 기록(adminApplied): 구역마다 걸림', r.adminApplied.length >= 2 && r.adminApplied.every((x) => x.ok && x.id === 'd1'), r.adminApplied);
        ok('결정한 시각 전으로 계산하면 결정이 없다(#14 — 켠 첫 회차의 앞 상태)', !!S.compute(list, K('2026-11-14 14:10'), [], d).zones[U]);

        const later = [dec('d2', '2026-11-14 14:20', '해제', ALL, { timeMs: K('2026-11-14 16:00') })];
        const r2 = S.compute(list, t, [], later).zones;
        ok('일시를 고른 해제: 그 전에는 남고 해제 예정 시각이 그 시각으로 바뀐다', r2[U] && r2[U].clr === '2026년 11월 14일 16시 00분' && r2[U].relMs === K('2026-11-14 16:00'), r2[U]);
        ok('그 시각이 되면 빠진다', !S.compute(list, K('2026-11-14 16:01'), [], later).zones[U]);
        const late = [dec('d2b', '2026-11-14 14:20', '해제', ALL, { timeMs: K('2026-11-14 20:00') })];
        ok('#6 결정한 해제 시각(20시) 전에 새 통보문(17시 해제예고연장)이 오면 새 통보문이 이긴다 — 20시가 지나도 해제되지 않는다', (() => { const z = S.compute([issue, extend], K('2026-11-14 21:00'), [], late).zones[U]; return z && z.clr === '16일 밤(18시~24시)' && !z.relMs; })());
        ok('해제 시각(16시)이 지난 뒤에 온 연장(17시)은 끝난 특보를 되살리지 않는다(규칙과 같다)', !S.compute([issue, extend], K('2026-11-14 18:00'), [], later).zones[U]);

        // 해제 뒤 이어받기 — 다음 특보(next)·다가오는 예비
        const tn = K('2026-11-14 16:00');
        const n0 = S.compute([issue, upgrade], tn).zones[U];
        ok('바탕: 16:00 주의보 발효 중 + 다음 특보(경보 18시)', n0 && n0.level === '주의보' && n0.next && n0.next.level === '경보');
        const n1 = S.compute([issue, upgrade], tn, [], [dec('d3', '2026-11-14 15:30', '해제', ALL)]).zones[U];
        ok('지금 해제하면 아직 발효 전인 다음 특보도 함께 끝난다(규칙이 해제 통보문을 읽는 것과 같다 — 해제 시각이 그 발효 시각보다 앞)', !n1, n1);
        const one = S.compute([issue], K('2026-11-14 14:30'), [], [dec('d3b', '2026-11-14 14:20', '해제', [U])]).zones[U];
        ok('큰 해역만 해제하고 딸린 구역을 남기면 큰 해역 카드는 「일부 해역만」으로 남는다', one && one.derived === true, one);
        const yb = Y('제11-9호', '2026-11-14 16:00', `(1) 풍랑 예비특보\n o 11월 16일 오후(12시~18시) : ${U}`);
        const y1 = S.compute([issue, yb], K('2026-11-14 17:00'), [], [dec('d4', '2026-11-14 16:30', '해제', ALL)]).zones[U];
        ok('지금 해제해도 다가오는 예비특보는 예비로 남는다(말없이 사라지지 않는다)', y1 && y1.kind === 'yebi', y1);
    }

    console.log('B. 해제 예정 시각 바꾸기');
    {
        const t = K('2026-11-14 14:30');
        const r = S.compute([issue], t, [], [dec('d1', '2026-11-14 14:20', '해제예고', [U], { timeText: '15일 밤(18시~24시)' })]);
        ok('해제 예정 글자가 고른 것으로 바뀐다 · 관리자 표시가 붙는다', r.zones[U].clr === '15일 밤(18시~24시)' && r.zones[U].admin === 'd1' && r.zones[KID].clr === '15일 오전(06시~12시)', r.zones[U]);
        ok('푸시는 평소 「해제시각 변경/연장」 묶음', /time_yn_change|yn_extend/.test(tmpl(S.compute([issue], t).zones, r.zones, t)), tmpl(S.compute([issue], t).zones, r.zones, t));
        const rel = W('제11-4호', '2026-11-14 14:00', { t1: '풍랑주의보 해제', t2: `(1) 풍랑주의보 해제 : ${U}`, t3: '(1) 풍랑주의보 해제 : 2026년 11월 14일 15시 00분' });
        const z = S.compute([issue, rel], K('2026-11-14 15:30'), [], [dec('d2', '2026-11-14 14:20', '해제예고', [U], { timeText: '15일 밤(18시~24시)' })]).zones[U];
        ok('해제 시각을 기다리던 구역의 해제 예정을 바꾸면 그 해제도 물린다(옛 시각에 빠지지 않는다)', z && !z.relMs && z.clr === '15일 밤(18시~24시)', z);
        ok('#1 결정 뒤에 온 통보문이 해제 예고를 다시 적으면 통보문이 이긴다', S.compute([issue, extend], K('2026-11-14 18:00'), [], [dec('d3', '2026-11-14 14:20', '해제예고', [U], { timeText: '15일 밤(18시~24시)' })]).zones[U].clr === '16일 밤(18시~24시)');
    }

    console.log('C. 예비특보 취소 — 예비 해제 통보문과 같은 길');
    {
        const y1 = Y('제11-1호', '2026-11-15 16:00', `(1) 풍랑 예비특보\n o 11월 16일 오후(12시~18시) : ${U}`), t = K('2026-11-15 17:00');
        const b = S.compute([y1], t).zones;
        ok('바탕: 예비특보', b[U] && b[U].kind === 'yebi');
        const d = [dec('d1', '2026-11-15 16:30', '예비취소', ALL)];
        const r = S.compute([y1], t, [], d);
        ok('예비특보 취소: 그 구역 예비가 빠진다 · 기록에 걸림', !r.zones[U] && r.adminApplied.some((x) => x.unit === U && x.ok), r.adminApplied);
        ok('푸시는 평소 「예비특보 취소」 묶음', /prelim_cancel/.test(tmpl(b, r.zones, t)), tmpl(b, r.zones, t));
        const y2 = Y('제11-2호', '2026-11-15 22:00', `(1) 풍랑 예비특보\n o 11월 16일 오후(12시~18시) : ${U}`);
        const r2 = S.compute([y1, y2], K('2026-11-15 23:00'), [], d);
        ok('#17 다음 예비 목록이 그 구역을 다시 적으면 예비가 되살아난다(통보문이 이긴다) · 기록에 「걸리지 않음」', r2.zones[U] && r2.zones[U].kind === 'yebi' && r2.adminApplied.some((x) => x.unit === U && !x.ok), r2.adminApplied);
        const up = S.compute([issue, Y('제11-9호', '2026-11-14 16:00', `(1) 풍랑 예비특보\n o 11월 16일 오후(12시~18시) : ${U}`)], K('2026-11-14 17:00'), [], [dec('d2', '2026-11-14 16:30', '예비취소', [U])]).zones[U];
        ok('발효 중 특보 뒤의 다가오는 예비만 빠지고 특보는 그대로', up && up.kind === 'formal' && !up.upYebi, up);
    }

    console.log('D. 발효 시각 바꾸기 · 발표 취소');
    {
        const t = K('2026-11-14 11:00');
        const r = S.compute([issue], t, [], [dec('d1', '2026-11-14 10:30', '발효시각', [U], Object.assign({ timeMs: K('2026-11-14 15:00') }, src(issue, [U])))]).zones;
        ok('발효 전 특보의 발효 시각이 바뀐다(딸린 구역은 고르지 않았으니 그대로)', r[U].efMs === K('2026-11-14 15:00') && r[U].tmEf === '2026년 11월 14일 15시 00분' && r[KID].efMs === K('2026-11-14 13:00'), [r[U].tmEf, r[KID].tmEf]);
        ok('푸시는 평소 「발효시각 변경」 묶음', /time_ef_change/.test(tmpl(S.compute([issue], t).zones, r, t)), tmpl(S.compute([issue], t).zones, r, t));
        const mid = S.compute([issue], K('2026-11-14 14:00'), [], [dec('d1', '2026-11-14 10:30', '발효시각', [U], Object.assign({ timeMs: K('2026-11-14 15:00') }, src(issue, [U])))]).zones[U];
        ok('늦춘 발효 시각이 아직이면 원래 시각이 지나도 발효 전으로 남는다', mid && mid.efMs > K('2026-11-14 14:00'));
        // 발효 중 특보 + 다음 특보(경보 18시)를 20시로 늦춤 — 원래 시각(18시)이 지난 19시에 다시 계산해도 주의보가 지금 특보로 남아야 한다
        const dl = [dec('d2', '2026-11-14 16:00', '발효시각', [U], Object.assign({ timeMs: K('2026-11-14 20:00') }, src(upgrade, [U])))];
        const z19 = S.compute([issue, upgrade], K('2026-11-14 19:00'), [], dl).zones[U];
        ok('다음 특보의 발효 시각을 늦추면, 원래 시각이 지난 뒤에도 앞 특보가 지금 특보로 남고 다음 특보는 기다린다', z19 && z19.level === '주의보' && z19.next && z19.next.level === '경보' && z19.next.efMs === K('2026-11-14 20:00'), z19);
        const z21 = S.compute([issue, upgrade], K('2026-11-14 21:00'), [], dl).zones[U];
        ok('늦춘 시각이 되면 다음 특보가 이어받는다', z21 && z21.level === '경보', z21);
        const early = S.compute([issue, upgrade], K('2026-11-14 16:30'), [], [dec('d3', '2026-11-14 16:00', '발효시각', [U], Object.assign({ timeMs: K('2026-11-14 16:10') }, src(upgrade, [U])))]).zones[U];
        ok('다음 특보의 발효 시각을 당겨 그 시각이 지났으면 다음 특보가 지금 특보가 된다', early && early.level === '경보', early);
        ok('결정한 시각 전으로 계산하면 발효 시각은 원래대로다', S.compute([issue, upgrade], K('2026-11-14 15:30'), [], dl.filter((d) => d.at <= K('2026-11-14 15:30'))).zones[U].next.efMs === K('2026-11-14 18:00'));
        // 독립 검토(2026-12-01)가 재현한 꼴 — 발효 전 특보가 겹침(05:00 주의보 07시 발효 · 06:30 경보 11:30 발효) + 발표취소
        const a5 = W('제11-5호', '2026-11-13 05:00', { t1: '풍랑주의보 발표', t2: `(1) 풍랑주의보 발표 : ${U}`, t3: '(1) 풍랑주의보 발표 : 2026년 11월 13일 07시 00분', t4: '(1) 풍랑주의보 발표\n  o 해제 예고: 15일 오전(06시~12시)' });
        const b5 = W('제11-6호', '2026-11-13 06:30', { t1: '풍랑경보 변경', t2: `(1) 풍랑경보 변경 : ${U}`, t3: '(1) 풍랑경보 변경 : 2026년 11월 13일 11시 30분', t4: '(1) 풍랑경보 변경\n  o 해제 예고: 15일 오전(06시~12시)' });
        const cx = [dec('dx', '2026-11-13 07:37', '발표취소', ALL, src(b5, ALL))];
        ok('겹친 발효 전 특보에서 뒤 특보를 발표 취소해도, 그 원래 발효 시각(11:30)이 지난 뒤 앞 특보(주의보)가 그대로 남는다(가짜 「해제」가 없다)', (() => { const z = S.compute([a5, b5], K('2026-11-13 12:00'), [], cx).zones[U]; return z && z.level === '주의보' && !z.next; })());
        ok('같은 구역에 결정 둘(당긴 뒤 발표 취소): 앞 특보가 남는다', (() => { const two = [dec('e1', '2026-11-14 16:00', '발효시각', [U], Object.assign({ timeMs: K('2026-11-14 17:00') }, src(upgrade, [U]))), dec('e2', '2026-11-14 16:30', '발표취소', [U], src(upgrade, [U]))]; const z = S.compute([issue, upgrade], K('2026-11-14 17:30'), [], two).zones[U]; return z && z.level === '주의보' && !z.next; })());
        ok('같은 구역에 결정 둘(당긴 뒤 다시 늦춤): 뒤 결정이 이긴다 — 주의보 + 다음 경보(20시)', (() => { const two = [dec('e1', '2026-11-14 16:00', '발효시각', [U], Object.assign({ timeMs: K('2026-11-14 17:00') }, src(upgrade, [U]))), dec('e2', '2026-11-14 16:30', '발효시각', [U], Object.assign({ timeMs: K('2026-11-14 20:00') }, src(upgrade, [U])))]; const z = S.compute([issue, upgrade], K('2026-11-14 17:30'), [], two).zones[U]; return z && z.level === '주의보' && z.next && z.next.efMs === K('2026-11-14 20:00'); })());

        const c1 = S.compute([issue], K('2026-11-14 11:00'), [], [dec('d4', '2026-11-14 10:30', '발표취소', ALL, src(issue, ALL))]);
        ok('발효 전 특보 발표 취소: 그 구역이 빠진다', !c1.zones[U] && !c1.zones[KID] && c1.adminApplied.every((x) => x.ok), c1.adminApplied);
        ok('원래 발효 시각이 지난 뒤 다시 계산해도 취소된 채다', !S.compute([issue], K('2026-11-14 14:00'), [], [dec('d4', '2026-11-14 10:30', '발표취소', ALL, src(issue, ALL))]).zones[U]);
        const c2 = S.compute([issue, upgrade], K('2026-11-14 19:00'), [], [dec('d5', '2026-11-14 16:00', '발표취소', [U], src(upgrade, [U]))]).zones[U];
        ok('다음 특보만 발표 취소: 지금 특보(주의보)는 그대로 남는다(원래 시각이 지난 뒤에도)', c2 && c2.level === '주의보' && !c2.next, c2);
        const none = S.compute([issue], K('2026-11-14 14:30'), [], [dec('d6', '2026-11-14 14:20', '발효시각', [U], { timeMs: K('2026-11-14 16:00') })]);
        ok('이미 발효 중이고 기다리는 특보가 없으면 발효 시각 바꾸기는 걸리지 않는다(기록에 까닭)', none.zones[U].efMs === K('2026-11-14 13:00') && none.adminApplied.some((x) => !x.ok && /발효 전인 특보가 없다/.test(x.what)), none.adminApplied);
        ok('#11 특보가 없는 구역의 결정은 아무 일도 없다(기록에 까닭)', S.compute([issue], K('2026-11-14 14:30'), [], [dec('d7', '2026-11-14 14:20', '해제', ['제주도동부앞바다'])]).adminApplied.some((x) => !x.ok && /특보가 없다/.test(x.what)));
        ok('#16 통보문과 같은 시각의 결정은 그 통보문 뒤에 걸린다(관리자는 그 통보문을 보고 결정했다)', !S.compute([issue], K('2026-11-14 14:30'), [], [Object.assign(dec('d8', '2026-11-14 10:00', '발표취소', ALL, src(issue, ALL)), { at: K('2026-11-14 10:00') + 30e3 })]).zones[U]);
    }

    console.log('D1-b. 발표 취소 = 그 특보보다 먼저 나온 예비특보도 함께 없앤다(2026-12-06)');
    {
        // 사용자 2026-12-06: (설명) 「관리자가 「발표취소」를 누르면 예비특보도 함께 없앨까요?」 → 「3번 수정」.
        //   종전: 발표 취소 = 그 발표가 없던 것으로 읽어 옛 예비가 되살아났고, 시간창이 끝날 때 근거 없는 「예비특보 취소」 푸시가 한 번 더 나갔다(고치기 전 코드로는 「종전:」 문항이 실패한다).
        const yb = Y('제11-13호', '2026-11-13 16:00', '(1) 풍랑 예비특보\n o 11월 14일 오후(12시~18시) : 제주도앞바다(제주도서부앞바다)');
        const cxl = [dec('p1', '2026-11-14 10:30', '발표취소', ALL, src(issue, ALL))];
        const at = (t, list, decs) => S.compute(list, K(t), [], decs.filter((d) => d.at <= K(t))).zones;
        ok('바탕: 발표 전에는 예비 · 발표 뒤(결정 전)에는 발효 전 주의보', at('2026-11-14 09:50', [yb], [])[U].kind === 'yebi' && at('2026-11-14 10:20', [yb, issue], cxl)[U].kind === 'formal');
        ok('발표 취소 뒤 예비로 돌아가지 않는다 — 큰 해역도 딸린 구역도 없음(종전: 예비로 되살아남)', (() => { const z = at('2026-11-14 11:00', [yb, issue], cxl); return !z[U] && !z[KID]; })(), at('2026-11-14 11:00', [yb, issue], cxl)[U]);
        const pushes = (list, decs) => { const out = []; let pv = null; for (let t = K('2026-11-14 09:50'); t <= K('2026-11-14 18:20'); t += 60e3) { const z = S.compute(list.filter((b) => K(b.result.tmIn.slice(0, 19)) <= t), t, [], decs.filter((d) => d.at <= t)).zones; if (pv) for (const g of P.diffToGroups(pv, t - 60e3, z, t).groups) out.push(new Date(t + 9 * 3600e3).toISOString().slice(11, 16) + ' ' + g.templateId); pv = z; } return out; };
        const ps = pushes([yb, issue], cxl);
        ok('푸시: 결정한 시각의 「해제」 뒤로 아무것도 안 나간다(종전: 저녁에 「예비특보 취소」가 한 번 더)', ps.filter((x) => x >= '10:30').join(' · ') === '10:30 release', ps);
        const yT = Y('제11-14호', '2026-11-13 16:00', '(1) 태풍 예비특보\n o 11월 14일 오후(12시~18시) : 제주도앞바다(제주도서부앞바다)');
        ok('종류가 다른 예비(태풍)는 풍랑주의보 발표 취소로 없어지지 않는다', (() => { const z = at('2026-11-14 11:00', [yT, issue], cxl)[U]; return z && z.kind === 'yebi' && z.type === '태풍'; })());
        const yNew = Y('제11-15호', '2026-11-14 10:10', '(1) 풍랑 예비특보\n o 11월 14일 오후(12시~18시) : 제주도앞바다(제주도서부앞바다)');
        ok('그 발표보다 나중에 온 예비 목록이 다시 적은 예비는 남는다(기상청이 다시 적은 것)', (() => { const z = at('2026-11-14 11:00', [yb, issue, yNew], cxl)[U]; return z && z.kind === 'yebi'; })());
        // 앞 특보가 남는 경우: 05:00 주의보(07시 발효) · 06:00 예비 목록(13일 오후) · 06:30 경보 변경(11:30 발효) → 07:37 경보 변경을 발표 취소
        const a5 = W('제11-5호', '2026-11-13 05:00', { t1: '풍랑주의보 발표', t2: `(1) 풍랑주의보 발표 : ${U}`, t3: '(1) 풍랑주의보 발표 : 2026년 11월 13일 07시 00분', t4: '(1) 풍랑주의보 발표\n  o 해제 예고: 15일 오전(06시~12시)' });
        const b5 = W('제11-6호', '2026-11-13 06:30', { t1: '풍랑경보 변경', t2: `(1) 풍랑경보 변경 : ${U}`, t3: '(1) 풍랑경보 변경 : 2026년 11월 13일 11시 30분', t4: '(1) 풍랑경보 변경\n  o 해제 예고: 15일 오전(06시~12시)' });
        const yMid = Y('제11-12호', '2026-11-13 06:00', '(1) 풍랑 예비특보\n o 11월 13일 오후(12시~18시) : 제주도앞바다(제주도서부앞바다)');
        const cx5 = [dec('p5', '2026-11-13 07:37', '발표취소', ALL, src(b5, ALL))];
        ok('앞 특보가 남는 발표 취소: 취소한 특보보다 먼저 나온 예비가 「다가오는 특보」 칸으로도 되살아나지 않는다(종전: 되살아남)', (() => { const z = at('2026-11-13 12:00', [a5, yMid, b5], cx5)[U]; return z && z.level === '주의보' && !z.next && !z.upYebi; })(), at('2026-11-13 12:00', [a5, yMid, b5], cx5)[U]);
        //   [독립 검토 2026-12-06] 정식 특보가 남는 가지의 「종류」 비교를 지워도 통과하던 빈틈 — 종류가 다른 예비(태풍)는 다가오는 칸에 남아야 한다
        ok('앞 특보가 남는 발표 취소: 종류가 다른 예비(태풍)는 다가오는 칸에 그대로 남는다', (() => {
            const yTy = Y('제11-12호', '2026-11-13 06:00', '(1) 태풍 예비특보\n o 11월 13일 오후(12시~18시) : 제주도앞바다(제주도서부앞바다)');
            const z = at('2026-11-13 12:00', [a5, yTy, b5], cx5)[U]; return z && z.level === '주의보' && !z.next && z.upYebi && z.upYebi.type === '태풍'; })());
        ok('결정이 없으면 그 예비는 종전 그대로다(경보가 이어받아 예비 칸 없음) · 취소한 특보보다 나중에 온 예비는 다가오는 칸에 남는다', (() => {
            const z0 = at('2026-11-13 12:00', [a5, yMid, b5], [])[U];
            const yLate = Y('제11-13호', '2026-11-13 07:00', '(1) 풍랑 예비특보\n o 11월 13일 오후(12시~18시) : 제주도앞바다(제주도서부앞바다)');
            const z1 = at('2026-11-13 12:00', [a5, yMid, b5, yLate], cx5)[U];
            return z0 && z0.level === '경보' && !z0.upYebi && z1 && z1.level === '주의보' && !!z1.upYebi; })());
    }

    console.log('D2. 결정 뒤에야 도착한 통보문(입력 시각은 결정보다 앞)');
    {
        const d = [dec('d1', '2026-11-14 17:10', '해제', ALL)];   // 17:10 지금 해제
        const lateSeen = Object.assign({}, extend, { seenMs: K('2026-11-14 17:20') });   // 입력 17:00 인데 우리가 본 것은 17:20(결정 뒤)
        ok('결정보다 입력이 앞이어도 결정 뒤에 도착한 통보문은 결정 뒤에 읽는다 — 관리자가 못 본 통보문이 이긴다', (() => { const z = S.compute([issue, lateSeen], K('2026-11-14 17:30'), [], d).zones[U]; return z && z.clr === '16일 밤(18시~24시)' && !z.relMs; })());
        ok('결정 전에 이미 본 통보문이면 결정이 이긴다(해제)', !S.compute([issue, Object.assign({}, extend, { seenMs: K('2026-11-14 17:01') })], K('2026-11-14 17:30'), [], d).zones[U]);
    }

    console.log('D3. 화면에서 고른 발효 시각 바꾸기가 그 특보를 낸 통보문을 찾아 걸린다(미리보기 → 반영 → 계산)');
    {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bad3-')), file = path.join(dir, 'd.json'), stFile = path.join(dir, 'st.json'); let clock = K('2026-11-14 11:00');
        const entries = [{ ok: true, code: issue.code, office: '제주청', rpt: '6', ho: '제11-1호', tmIn: issue.result.tmIn, inMs: K('2026-11-14 10:00') + 30e3, at: 'x', events: [{ 판정: '확인필요', 종류: '정확해제시각', 해역표현: U, 근거문장: `${U}의 풍랑주의보는 발효 시각이 늦어질 수 있습니다 해제`, 까닭: '시험' }] }];
        const dz = D.createDecide({ file, now: () => clock, watch: { bulletins: () => [issue] }, ai: { entries: () => entries, candidates: () => [] }, status: Object.assign({}, S, { read: () => { try { return JSON.parse(fs.readFileSync(stFile, 'utf8')); } catch (_) { return null; } } }), adminPush: async () => ({ sent: 1 }) });
        const tick = () => { const r = S.compute([issue], clock, [], dz.active(clock)); fs.writeFileSync(stFile, JSON.stringify({ zones: r.zones, trails: r.trails, adminApplied: r.adminApplied, listsOkMs: clock })); return r; };
        tick(); const it = dz.items()[0];
        ok('발효 전 특보의 구역은 고를 수 있는 조치에 「발효시각」「발표취소」가 있다', dz.detail(it.key).units.find((x) => x.unit === U).actions.includes('발효시각') && dz.detail(it.key).units.find((x) => x.unit === U).actions.includes('발표취소'));
        const pv = dz.preview({ key: it.key, units: ALL, action: '발효시각', timeMs: K('2026-11-14 15:00') });
        ok('미리보기: 구역마다 발효 예정이 15시로 바뀐다 · 나갈 알림이 있다', pv.ok && pv.canApply && pv.units.every((x) => x.applied && /15시/.test(x.after)) && pv.pushes.length >= 1, pv);
        const ap = dz.apply({ key: it.key, units: ALL, action: '발효시각', timeMs: K('2026-11-14 15:00'), sig: pv.sig });
        clock += 60e3; const r = tick();
        ok('반영 뒤 계산: 발효 시각이 15시 · 원래 시각(13시)이 지나도 아직 발효 전', ap.ok && r.zones[U].efMs === K('2026-11-14 15:00') && S.compute([issue], K('2026-11-14 14:00'), [], dz.active(K('2026-11-14 14:00'))).zones[U].efMs > K('2026-11-14 14:00'), [ap, r.zones[U]]);
        ok('결정에 그 특보를 낸 통보문이 적힌다(srcs)', dz.active(clock)[0].srcs[U].ho === '제11-1호');
    }

    console.log('E. 결정 기능(목록 · 미리보기 · 반영 · 되돌리기)');
    {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bad-')), file = path.join(dir, 'd.json'), stFile = path.join(dir, 'st.json');
        const yb = Y('제11-1호', '2026-11-15 16:00', `(1) 풍랑 예비특보\n o 11월 16일 오후(12시~18시) : ${U}`);
        yb.result.other = `o ${U} 중 남서연안바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다.`;
        let bulletins = [yb], clock = K('2026-11-15 17:00');
        const ev = (o) => Object.assign({ 종류: '예비취소', 해역표현: `${U} 중 남서연안바다`, 근거문장: `${U} 중 남서연안바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다.`, 판정: '확인필요', 까닭: '근거 문장이 딸린 해역을 말한다' }, o);
        let entries = [{ ok: true, code: yb.code, office: '제주청', rpt: '7', ho: '제11-1호', tmIn: yb.result.tmIn, inMs: K('2026-11-15 16:00') + 30e3, at: '2026-11-15T07:01:00Z', events: [ev(), ev({ 종류: '안내', 해역표현: '강원동해안', 근거문장: '항해하는 선박은 유의하기 바랍니다 유의' })] }];
        const pushed = [];
        const mk = () => D.createDecide({ file, now: () => clock, watch: { bulletins: () => bulletins }, ai: { entries: () => entries, candidates: () => [] },
            status: Object.assign({}, S, { read: () => { try { return JSON.parse(fs.readFileSync(stFile, 'utf8')); } catch (_) { return null; } } }), adminPush: async (t, b, d) => { pushed.push({ t, b, d }); return { sent: 1, failed: 0 }; } });
        const tick = (dz) => { const r = S.compute(bulletins, clock, [], dz.active(clock)); fs.writeFileSync(stFile, JSON.stringify({ zones: r.zones, trails: r.trails, adminApplied: r.adminApplied, listsOkMs: clock, updatedAt: new Date(clock).toISOString() })); return r; };
        const dz = mk(); tick(dz);

        const n0 = await dz.notifyNew();
        ok('처음 켠 때: 이미 있던 건은 알리지 않고 기준선만 적는다', n0.baseline === true && pushed.length === 0 && fs.existsSync(file), [n0, pushed.length]);
        let its = dz.items();
        const it = its.find((x) => x.종류 === '예비취소');
        ok('목록: 자동 반영 종류는 「결정 대기」, 안내 문장은 「참고」', its.length === 2 && it.state === '결정 대기' && its.find((x) => x.종류 === '안내').state === '참고', its.map((x) => x.state));
        ok('관련 구역 = 문장에 나온 큰 해역과 딸린 구역', it.units.includes(U) && it.units.includes(KID) && !it.units.includes('제주도동부앞바다'), it.units);
        ok('처음 체크할 구역(suggest): AI·규칙이 읽은 것이 없으면 비어 있다(관련 구역을 전부 체크해 두지 않는다)', Array.isArray(it.suggest) && it.suggest.length === 0, it.suggest);
        entries[0].events[0].구역판독 = { 결과: '목록에 없는 구역 이름이 들어 있다', units: [KID, '없는구역'] };
        ok('AI 구역 판독이 고른 구역이 있으면 그것만(관련 구역 밖의 이름은 뺀다) · 판독 결과도 함께', (() => { const x = dz.items().find((y) => y.key === it.key); return x.suggest.join() === KID && /목록에 없는/.test(x.zoneAi); })());
        delete entries[0].events[0].구역판독; entries[0].events[0].zones = [U];
        ok('AI 답이 없고 규칙이 큰 해역으로 풀어 본 것이 있으면 그 해역과 딸린 구역', (() => { const x = dz.items().find((y) => y.key === it.key); return x.suggest.includes(U) && x.suggest.includes(KID); })());
        delete entries[0].events[0].zones;
        const dt = dz.detail(it.key);
        ok('건 화면: 통보문 원문 · 구역별 지금 상태 · 고를 수 있는 조치 · 생애주기 표(그 통보문 줄 표시)', dt.sections.some((x) => x.label === '참고사항') && dt.units.find((x) => x.unit === KID).actions.join() === '예비취소' && dt.units.find((x) => x.unit === KID).rows.some((r) => r.mine && r.lines.length && /예비/.test(r.state)), dt.units.find((x) => x.unit === KID));
        ok('일시 목록: 통보문에 적힌 것이 출처와 함께', dt.times.length >= 1 && dt.times.every((x) => x.from && x.text), dt.times);

        const pv = dz.preview({ key: it.key, units: [KID], action: '예비취소' });
        ok('미리보기: 구역별 지금 → 반영 뒤 · 나갈 푸시 제목·본문 · 예비 취소 안내', pv.ok && pv.canApply && pv.units[0].applied && /예비/.test(pv.units[0].before) && pv.units[0].after === '특보 없음' && pv.pushes.length === 1 && pv.pushes[0].title && pv.notes.some((x) => /다음 예비특보 목록/.test(x)), pv);
        ok('미리보기는 저장하지 않는다', dz.active(clock).length === 0);
        ok('#9 미리보기 뒤 상태가 바뀌면 반영을 거절한다', dz.apply({ key: it.key, units: [KID], action: '예비취소', sig: 'x' }).changed === true && dz.active(clock).length === 0);
        ok('고를 수 없는 조치·남의 관서 해역·지난 일시·열흘 넘는 일시는 거절', !dz.preview({ key: it.key, units: [KID], action: '지우기' }).ok && !dz.preview({ key: it.key, units: ['울산앞바다'], action: '예비취소' }).ok
            && !dz.preview({ key: it.key, units: [KID], action: '해제', timeMs: clock - 3600e3 }).ok && !dz.preview({ key: it.key, units: [KID], action: '해제', timeMs: clock + 11 * 86400e3 }).ok && !dz.preview({ key: it.key, units: [], action: '예비취소' }).ok);
        ok('걸리는 구역이 없는 결정은 반영할 수 없다(특보 없는 구역에 해제)', (() => { const p = dz.preview({ key: it.key, units: ['제주도동부앞바다'], action: '해제' }); return p.ok && !p.canApply && !dz.apply({ key: it.key, units: ['제주도동부앞바다'], action: '해제', sig: p.sig }).ok; })());
        const band = dz.preview({ key: it.key, units: [KID], action: '해제예고', band: { date: '2026-11-16', name: '밤(21시~24시)' } });
        ok('시간대로 고르면 통보문과 같은 꼴 글자가 된다(「16일 밤(21시~24시)」) · 정확한 시각은 연·월·일·시·분', band.ok && band.decision.timeText === '16일 밤(21시~24시)' && dz.preview({ key: it.key, units: [KID], action: '해제예고', timeMs: K('2026-11-16 21:00') }).decision.timeText === '2026년 11월 16일 21시 00분', band.decision);

        // 독립 검토(2026-12-01) 뒤 보강 — 일시 검사 · sig
        const eve = K('2026-11-15 22:00'), keep = clock; clock = eve;
        const bad = (band) => dz.preview({ key: it.key, units: [KID], action: '해제예고', band });
        ok('이미 지난 시간대(밤 10시에 「오늘 새벽」「오늘 늦은 오후」「오늘 저녁」)는 거절 · 없는 날짜(11-31 · 12-32)도 거절', !bad({ date: '2026-11-15', name: '새벽(03시~06시)' }).ok && !bad({ date: '2026-11-15', name: '늦은 오후(15시~18시)' }).ok && !bad({ date: '2026-11-15', name: '저녁(18시~21시)' }).ok && !bad({ date: '2026-11-31', name: '밤(21시~24시)' }).ok && !bad({ date: '2026-12-32', name: '밤(21시~24시)' }).ok, [bad({ date: '2026-11-15', name: '저녁(18시~21시)' }).error, bad({ date: '2026-12-32', name: '밤(21시~24시)' }).error]);
        ok('아직 안 끝난 시간대(「오늘 밤」)는 일시 검사를 지난다(예비 구역이라 걸리지는 않는다)', (() => { const r = bad({ date: '2026-11-15', name: '밤(21시~24시)' }); return r.ok && r.decision.timeText === '15일 밤(21시~24시)' && r.canApply === false; })());
        //   사용자 2026-12-11 「1, 2 권장대로」 — 시간대는 통보문 해제 예고와 같은 3시간 여덟 칸(종전 6시간 네 칸)
        ok('시간대 여덟 칸 = 통보문 해제 예고 꼴 그대로(3시간) · 끝 시가 03·06·…·24', JSON.stringify(Object.entries(D.BANDS)) === JSON.stringify([['새벽(00시~03시)', 3], ['새벽(03시~06시)', 6], ['아침(06시~09시)', 9], ['오전(09시~12시)', 12], ['낮(12시~15시)', 15], ['늦은 오후(15시~18시)', 18], ['저녁(18시~21시)', 21], ['밤(21시~24시)', 24]]), D.BANDS);
        ok('여덟 칸 모두 「D일 이름」 글자가 되고, 그 글자를 whenOf 가 날·시 범위·낱말로 읽는다', Object.keys(D.BANDS).every((name) => { const r = bad({ date: '2026-11-17', name }), w = r.ok && D.whenOf(r.decision.timeText); return r.ok && r.decision.timeText === '17일 ' + name && w && w.day === 17 && w.hours === (D.BANDS[name] - 3) + '-' + D.BANDS[name] && !!w.word; }), Object.keys(D.BANDS).map((name) => bad({ date: '2026-11-17', name }).decision));
        ok('옛 이름(「밤」「오전」)·옛 6시간 꼴·목록 밖 이름(constructor · 빈 값)은 거절', ['밤', '오전', '새벽', '오후', '밤(18시~24시)', 'constructor', '__proto__', 'toString', '', null, undefined].every((name) => { const r = bad({ date: '2026-11-17', name }); return !r.ok && r.error === '날짜와 시간대를 고르세요.'; }), ['밤', 'constructor'].map((name) => bad({ date: '2026-11-17', name })));
        ok('시간대가 끝난 바로 그 시각에는 거절 · 1분 전에는 받는다(21시에 「오늘 저녁(18시~21시)」)', (() => { const c0 = clock; clock = K('2026-11-15 21:00'); const at = bad({ date: '2026-11-15', name: '저녁(18시~21시)' }).ok; clock = K('2026-11-15 20:59'); const before = bad({ date: '2026-11-15', name: '저녁(18시~21시)' }).ok; clock = c0; return !at && before; })());
        clock = keep;
        const free = (t) => dz.preview({ key: it.key, units: [KID], action: '해제예고', timeText: t });
        ok('임의 글자(「내일 폭풍 예정」 · 줄바꿈 · 「99일 밤(18시~24시)」)는 거절 — 통보문 목록의 글자만 받는다', !free('내일 폭풍 예정').ok && !free('16일 밤\n\n[긴급] 전원 대피').ok && !free('99일 밤(18시~24시)').ok && free(dz.detail(it.key).times.find((x) => !x.ms).text).ok, free('내일 폭풍 예정'));
        ok('미리보기 확인값(sig)은 조치·일시·구역에 묶인다 — 다른 구역으로는 반영되지 않는다', (() => { const a1 = dz.preview({ key: it.key, units: [KID], action: '예비취소' }); return dz.apply({ key: it.key, units: [U, KID], action: '예비취소', sig: a1.sig }).changed === true && dz.active(clock).length === 0; })());
        const ap = dz.apply({ key: it.key, units: [KID], action: '예비취소', sig: pv.sig });
        ok('반영: 결정이 쌓인다', ap.ok && dz.active(clock).length === 1 && dz.active(clock)[0].units[0] === KID, ap);
        clock += 60e3; const r1 = tick(dz);
        ok('다음 분 계산에서 그 구역 예비가 빠지고 큰 해역 예비는 남는다', !r1.zones[KID] && r1.zones[U] && r1.zones[U].kind === 'yebi');
        its = dz.items();
        ok('목록: 그 건이 「결정함」 · 걸린 구역이 적힌다', its.find((x) => x.key === it.key).state === '결정함' && its.find((x) => x.key === it.key).decision.applied.some((x) => x.ok), its.find((x) => x.key === it.key).decision);
        ok('#7 서버가 다시 켜져도(새 기능 객체) 결정은 파일에서 다시 읽힌다', mk().active(clock).length === 1);
        const un = dz.undo(ap.id);
        clock += 60e3; const r2 = tick(dz);
        ok('되돌리기: 다음 계산부터 결정이 빠진다 · 되돌린 뒤로는 살아 있는 결정이 아니다 · 그 전 시각으로 보면 살아 있었다', un.ok && r2.zones[KID] && dz.active(clock).length === 0 && dz.active(clock - 90e3).length === 1 && !dz.undo(ap.id).ok);
        ok('되돌린 건은 다시 「결정 대기」', dz.items().find((x) => x.key === it.key).state === '결정 대기');
        ok('「반영 안 함」: 목록에서 내려간다', dz.dismiss(it.key).ok && dz.items().find((x) => x.key === it.key).state === '반영 안 함');

        // 새 건 알림 — 건마다 한 번
        const yb2 = Y('제11-2호', '2026-11-15 18:00', `(1) 풍랑 예비특보\n o 11월 16일 오후(12시~18시) : ${U}`);
        bulletins = [yb, yb2]; clock = K('2026-11-15 18:05'); tick(dz);
        entries = entries.concat([{ ok: true, code: yb2.code, office: '제주청', rpt: '7', ho: '제11-2호', tmIn: yb2.result.tmIn, inMs: K('2026-11-15 18:00') + 30e3, at: '2026-11-15T09:01:00Z', events: [ev({ 근거문장: `${U} 중 남서연안바다의 풍랑 예비특보는 해제합니다 다시.` })] }]);
        const n1 = await dz.notifyNew(), n2 = await dz.notifyNew();
        ok('새 「결정 대기」 건: 관리자 푸시 한 번 — 다시 불러도 되풀이하지 않는다', n1.sent === 1 && n2.sent === 0 && pushed.length === 1 && /확인 필요/.test(pushed[0].t) && /제11-2호/.test(pushed[0].b), [n1, n2, pushed]);
        ok('알림 결과가 건에 적힌다', /보냄 1대/.test(dz.items().find((x) => x.ho === '제11-2호').notified.result));
        // 알림을 못 보내면 다음 분에 다시 — 세 번까지
        {
            const f2 = path.join(dir, 'n.json'); fs.writeFileSync(f2, JSON.stringify({ records: [] })); let tries = 0;
            const dn = D.createDecide({ file: f2, now: () => clock, watch: { bulletins: () => bulletins }, ai: { entries: () => entries.slice(-1), candidates: () => [] }, status: Object.assign({}, S, { read: () => JSON.parse(fs.readFileSync(stFile, 'utf8')) }), adminPush: async () => { tries++; return { sent: 0, failed: 0 }; } });
            await dn.notifyNew(); await dn.notifyNew();
            ok('관리자 푸시를 못 보낸 건은 다음 분에 다시 시도한다 · 목록 머리에 그 수가 보인다', tries === 2 && !dn.items()[0].notified && dn.head().notifyFailed === 1, [tries, dn.head().notifyFailed]);
            await dn.notifyNew(); await dn.notifyNew();
            ok('세 번 못 보내면 「못 보냄」으로 적고 그만둔다', tries === 3 && /못 보냄\(3번 시도\)/.test(dn.items()[0].notified.result) && dn.head().notifyFailed === 1, [tries, dn.items()[0].notified]);
        }
        ok('같은 문장에서 시각만 다른 사건 둘은 서로 다른 건이다', (() => { const save = entries; entries = [{ ok: true, code: yb2.code, office: '제주청', rpt: '7', ho: '제11-2호', tmIn: yb2.result.tmIn, inMs: K('2026-11-15 18:00') + 30e3, at: 'x', events: [ev({ 종류: '해제예고연장', 시간_후: '16일 오전' }), ev({ 종류: '해제예고연장', 시간_후: '16일 밤' })] }]; const ks = dz.items().map((x) => x.key); entries = save; return ks.length === 2 && ks[0] !== ks[1]; })());
        ok('「후보」인데 덧씌워지지 않은 사건은 건으로 보인다 · 덧씌워진 후보는 보이지 않는다', (() => {
            const save = entries; entries = [{ ok: true, code: yb2.code, office: '제주청', rpt: '7', ho: '제11-2호', tmIn: yb2.result.tmIn, inMs: K('2026-11-15 18:00') + 30e3, at: 'x', events: [ev({ 판정: '후보', zones: [KID], exact: true, 까닭: '검사 통과 (AI 구역 판독)' })] }];
            const shown = dz.items().filter((x) => x.ho === '제11-2호'); const st0 = JSON.parse(fs.readFileSync(stFile, 'utf8'));
            fs.writeFileSync(stFile, JSON.stringify(Object.assign({}, st0, { aiApplied: [{ office: '제주청', ho: '제11-2호', unit: KID, 종류: '예비취소', what: '예비 뺌' }] })));
            const hidden = dz.items().filter((x) => x.ho === '제11-2호'); fs.writeFileSync(stFile, JSON.stringify(st0)); entries = save;
            return shown.length === 1 && shown[0].state === '결정 대기' && /덧씌워지지 않았다/.test(shown[0].까닭) && hidden.length === 0;
        })());
        // #1 지나감 — 더 새 예비 목록이 그 구역의 근거가 되면 옛 통보문의 건은 내려간다
        ok('#1 새 통보문이 그 구역을 다시 정리하면 옛 건은 「지나감」', (() => { entries[0].events[0] = ev({ 근거문장: '다른 문장으로 다시 만든 옛 건 — 풍랑 예비특보는 해제합니다 ' + U }); return dz.items().find((x) => x.ho === '제11-1호' && x.종류 === '예비취소').state === '지나감'; })());
        // 이미 반영됨 — 해제 예고가 벌써 그 글자
        bulletins = [issue]; clock = K('2026-11-14 14:30'); tick(dz);
        entries = [{ ok: true, code: issue.code, office: '제주청', rpt: '6', ho: '제11-1호', tmIn: issue.result.tmIn, inMs: K('2026-11-14 10:00') + 30e3, at: 'x', events: [ev({ 종류: '해제예고변경', 해역표현: U, 시간_후: '15일 오전(06시~12시)', 근거문장: `${U}의 풍랑주의보 해제 예고는 15일 오전(06시~12시)입니다 변경` })] }];
        ok('#21 규칙이 이미 반영한 건은 「이미 반영됨」(결정 대기·알림 대상이 아니다)', dz.items()[0].state === '이미 반영됨', dz.items()[0].state);
        // 글자 꼴만 다른 같은 시간대 — 사용자 2026-12-08(부산청 제12-20호 화면): 「이미 앱 상에는 제대로 반영되어있는것 같은데 왜 내게 물아본거지?? 푸시알림으로 말이야.」 → 「수정해. 날짜 없이 적은 경우도 같이」
        //   [내용] 칸은 「8일 새벽(03시~06시)」, 참고사항은 「8일 새벽(03~06시)」 — 종전에는 글자가 달라 「결정 대기」가 되고 관리자 푸시가 나갔다(고치기 전 코드로는 「종전:」 문항이 실패한다).
        {
            const save = entries;
            const stateOf = (after, inAt) => { entries = [{ ok: true, code: issue.code, office: '제주청', rpt: '6', ho: '제11-1호', tmIn: issue.result.tmIn, inMs: K(inAt || '2026-11-14 10:00') + 30e3, at: 'x', events: [ev({ 종류: '해제예고연장', 해역표현: U, 시간_후: after, 근거문장: `당초 14일 밤으로 예고되었던 ${U}의 풍랑주의보 해제 예고를 ${after}으로 연장합니다.` })] }]; return dz.items()[0].state; };
            ok('화면이 「15일 오전(06시~12시)」일 때 AI 가 「15일 오전(06~12시)」로 읽은 건은 「이미 반영됨」(종전: 결정 대기)', stateOf('15일 오전(06~12시)') === '이미 반영됨', stateOf('15일 오전(06~12시)'));
            ok('날짜 없이 「내일 오전(06~12시)」(통보문 입력 14일) = 15일 → 「이미 반영됨」(종전: 결정 대기)', stateOf('내일 오전(06~12시)') === '이미 반영됨', stateOf('내일 오전(06~12시)'));
            ok('「내일(15일) 오전」처럼 괄호 안에 날짜를 적고 시는 없는 꼴 → 「이미 반영됨」(종전: 결정 대기)', stateOf('내일(15일) 오전') === '이미 반영됨', stateOf('내일(15일) 오전'));
            ok('시가 다르면 그대로 「결정 대기」 — 「15일 오전(09~12시)」', stateOf('15일 오전(09~12시)') === '결정 대기');
            ok('날이 다르면 그대로 「결정 대기」 — 「모레 오전(06~12시)」 · 「16일 오전(06~12시)」', stateOf('모레 오전(06~12시)') === '결정 대기' && stateOf('16일 오전(06~12시)') === '결정 대기');
            ok('정확한 시각(「15일 오전(11시)」)은 시간대와 같다고 보지 않는다 — 「결정 대기」', stateOf('15일 오전(11시)') === '결정 대기');
            ok('검토: 입력 23:57(발표 00:00) 통보문이 날짜 없이 적은 「내일 오전(06~12시)」은 접지 않는다 — 「결정 대기」', stateOf('내일 오전(06~12시)', '2026-11-14 23:57') === '결정 대기', stateOf('내일 오전(06~12시)', '2026-11-14 23:57'));
            ok('종전에 맞던 꼴은 그대로 — 「15일 오전(06시~12시)」 · 「15일 오전」', stateOf('15일 오전(06시~12시)') === '이미 반영됨' && stateOf('15일 오전') === '이미 반영됨');
            // 관리자 푸시 — 「이미 반영됨」 건으로는 나가지 않는다
            const f3 = path.join(dir, 'same.json'); fs.writeFileSync(f3, JSON.stringify({ records: [] })); const sentAdmin = [];
            const mk3 = () => D.createDecide({ file: f3, now: () => clock, watch: { bulletins: () => bulletins }, ai: { entries: () => entries, candidates: () => [] }, status: Object.assign({}, S, { read: () => JSON.parse(fs.readFileSync(stFile, 'utf8')) }), adminPush: async (t, b2) => { sentAdmin.push(t + ' ' + b2); return { sent: 1, failed: 0 }; } });
            const d3 = mk3(); await d3.notifyNew();   // 첫 회차는 기준선(있던 건은 알리지 않는다)
            stateOf('15일 오전(06~12시)'); entries[0].ho = '제11-9호'; const nA = await d3.notifyNew();
            ok('그런 건으로는 관리자 푸시가 나가지 않는다(종전: 「확인 필요」 푸시 1통)', nA.sent === 0 && sentAdmin.length === 0, [nA, sentAdmin]);
            stateOf('15일 오전(09~12시)'); entries[0].ho = '제11-10호'; const nB = await d3.notifyNew();
            ok('시가 다른 건은 종전대로 관리자 푸시가 나간다', nB.sent === 1 && sentAdmin.length === 1 && /제11-10호/.test(sentAdmin[0]), [nB, sentAdmin]);
            // 화면 맨 위 비교 칸의 자료(detail().compare) — 사용자 2026-12-08: 「지금 앱상에는 어떻게 반영되어 있는지가 보여야 … 어떤 부분이 문제가 있다라고 나에게 이야기하는구나 라고 판단할 수 있잖아」
            const cmpOf = (after) => { stateOf(after); const it2 = dz.items()[0]; return { st: it2.state, c: dz.detail(it2.key).compare }; };
            const cS = cmpOf('15일 오전(06~12시)'), rowU = (c) => c.rows.find((r) => r.unit === U);
            ok('비교: 통보문이 말하는 것 = 「해제 예정 → 15일 오전(06~12시)」 · 그 구역의 지금 앱 상태 글 · 같음', cS.c && cS.c.says === '해제 예정 → 15일 오전(06~12시)' && /해제 예정 15일 오전\(06시~12시\)/.test(rowU(cS.c).now) && rowU(cS.c).same === true, cS.c);
            ok('비교: 같은 건은 판정 same — 건 상태 「이미 반영됨」과 늘 같이 간다', cS.c.verdict === 'same' && cS.st === '이미 반영됨', [cS.c.verdict, cS.st]);
            const cD = cmpOf('15일 오전(09~12시)');
            ok('비교: 시가 다른 건은 그 구역 다름 · 판정 diff — 건 상태 「결정 대기」', rowU(cD.c).same === false && cD.c.verdict === 'diff' && cD.st === '결정 대기', [cD.c, cD.st]);
            { const save1 = entries; entries = [Object.assign({}, entries[0], { events: [ev({ 종류: '해제예고연장', 해역표현: '제주도동부앞바다', 시간_후: '15일 오전(06~12시)', 근거문장: '제주도동부앞바다의 풍랑주의보 해제 예고를 15일 오전(06~12시)으로 연장합니다' })] })]; const it1 = dz.items()[0], c1 = dz.detail(it1.key).compare;
              ok('비교: 견줄 특보가 없는 구역(지금 특보 없음)은 same 이 null · 판정 none — 건 상태 「지나감」', it1.state === '지나감' && c1.verdict === 'none' && c1.rows.length === it1.units.length && c1.rows.length > 0 && c1.rows.every((r) => r.same === null && r.now === '특보 없음'), [it1.state, c1]); entries = save1; }
            { const save2 = entries; entries = [Object.assign({}, entries[0], { events: [ev({ 종류: '해제예고연장', 해역표현: U, 시간_전: '14일 밤', 시간_후: '15일 오전(06~12시)', 근거문장: 'x' })] })]; const it3 = dz.items()[0];
              ok('비교: 바뀌기 전 시각이 있으면 따로 싣는다(was) · 없으면 null', dz.detail(it3.key).compare.says === '해제 예정 → 15일 오전(06~12시)' && dz.detail(it3.key).compare.was === '14일 밤' && cS.c.was === null, dz.detail(it3.key).compare); entries = save2; }
            { entries = [Object.assign({}, entries[0], { events: [ev({ 종류: '안내', 판정: '확인필요', 해역표현: U, 근거문장: 'y' })] })]; const it4 = dz.items()[0], c4 = dz.detail(it4.key).compare;
              ok('비교: 자동 반영 종류가 아닌 건(참고)은 기계가 견주지 않는다 — unknown · 구역 전부 null', it4.state === '참고' && c4.verdict === 'unknown' && c4.rows.every((r) => r.same === null), [it4.state, c4]); }
            entries = save;
        }
        // sameWhen — 날·시로 견준다
        {
            const W2 = D.sameWhen;
            ok('실제 글자: 「8일 새벽(03시~06시)」 = 「8일 새벽(03~06시)」', W2('8일 새벽(03시~06시)', '8일 새벽(03~06시)', K('2026-12-08 00:01')) === true);
            ok('실제 22개월 문장의 꼴: 「오늘 밤(21~24시)」 · 「내일(7일) 아침(06~09시)」 · 「11일 늦은 오후(15~18시)」', W2('31일 밤(21시~24시)', '오늘 밤(21~24시)', K('2026-03-31 16:00')) && W2('7일 아침(06시~09시)', '내일(7일) 아침(06~09시)', K('2026-03-06 22:00')) && W2('11일 늦은 오후(15시~18시)', '11일 늦은 오후(15~18시)', K('2026-03-10 22:00')));
            ok('달이 넘어가는 「내일」 — 11월 30일 통보문의 「내일 새벽(03~06시)」 = 1일', W2('1일 새벽(03시~06시)', '내일 새벽(03~06시)', K('2026-11-30 16:00')) === true && W2('30일 새벽(03시~06시)', '내일 새벽(03~06시)', K('2026-11-30 16:00')) === false);
            // 독립 검토(2026-12-08)가 재현한 것 — 고치기 전 코드로는 아래 「검토:」 문항이 실패한다
            //   자정에 발표되는 통보문(입력 23:50~00:59)은 「오늘·내일」을 전날 기준으로도 당일 기준으로도 적는다(22개월 59회 가운데 입력 날 기준 34 · 아님 25) — 한쪽으로 세면 실제로 바뀐 것이 접힌다
            ok('검토: 입력 23:57(발표 00:00) 통보문의 날짜 없는 「내일 새벽」은 어느 날과도 같다고 보지 않는다', W2('8일 새벽(03시~06시)', '내일 새벽(03~06시)', K('2026-12-07 23:57')) === false && W2('9일 새벽(03시~06시)', '내일 새벽(03~06시)', K('2026-12-07 23:57')) === false);
            ok('검토: 입력 00:01 · 00:30 통보문의 날짜 없는 「내일 새벽」도 같다고 보지 않는다', [W2('29일 새벽(03시~06시)', '내일 새벽(03~06시)', K('2025-11-29 00:01')), W2('30일 새벽(03시~06시)', '내일 새벽(03~06시)', K('2025-11-29 00:01')), W2('29일 새벽(03시~06시)', '내일 새벽(03~06시)', K('2025-11-29 00:30')), W2('30일 새벽(03시~06시)', '내일 새벽(03~06시)', K('2025-11-29 00:59'))].every((x) => x === false));
            ok('그 시간대여도 숫자 날짜가 적혀 있으면 그대로 견준다 — 「내일(29일) 새벽(03~06시)」', W2('29일 새벽(03시~06시)', '내일(29일) 새벽(03~06시)', K('2025-11-29 00:01')) === true && W2('29일 새벽(03시~06시)', '내일(30일) 새벽(03~06시)', K('2025-11-29 00:01')) === false && W2('8일 새벽(03시~06시)', '8일 새벽(03~06시)', K('2026-12-07 23:57')) === true);
            ok('그 밖 시간(23:49 · 01:00)의 「오늘·내일」은 입력 날로 센다', W2('8일 새벽(03시~06시)', '내일 새벽(03~06시)', K('2026-12-07 23:49')) === true && W2('8일 새벽(03시~06시)', '오늘 새벽(03~06시)', K('2026-12-08 01:00')) === true && W2('29일 새벽(03시~06시)', '내일 새벽(03~06시)', K('2025-11-29 04:00')) === false && W2('30일 새벽(03시~06시)', '내일 새벽(03~06시)', K('2025-11-29 04:00')) === true);
            ok('검토: 뜻을 바꾸는 꼬리말(이후 · 이전 · 부터 · 까지 · 늦게 · 경)이 붙으면 같다고 보지 않는다', ['8일 새벽 이후', '8일 새벽 이전', '8일 새벽(03~06시) 이후', '8일 새벽부터', '8일 새벽까지', '8일 새벽 늦게', '8일 새벽(03~06시)경'].map((t) => W2('8일 새벽(03시~06시)', t, K('2026-12-07 16:00'))).every((x) => x === false));
            ok('검토: 날이 둘인 글 — 「8일 밤(21~24시)에서 9일」 · 「내일부터 모레까지 …」 · 「오늘 밤(21~24시)부터 내일(8일)」', [W2('8일 밤(21시~24시)', '8일 밤(21~24시)에서 9일', K('2026-12-07 16:00')), W2('8일 새벽(03시~06시)', '내일부터 모레까지 새벽(03~06시)', K('2026-12-07 16:00')), W2('8일 밤(21시~24시)', '오늘 밤(21~24시)부터 내일(8일)', K('2026-12-07 16:00')), W2('8일 밤(21시~24시)', '8일 9일 밤(21~24시)', K('2026-12-07 16:00'))].every((x) => x === false));
            ok('시간대 낱말이 둘 · 시 범위가 둘인 글 — 「8일 새벽에서 오전」 · 「8일 새벽(03~06시)(06~09시)」', W2('8일 새벽(03시~06시)', '8일 새벽에서 오전', K('2026-12-07 16:00')) === false && W2('8일 새벽(03시~06시)', '8일 새벽오전', K('2026-12-07 16:00')) === false && W2('8일 새벽(03시~06시)', '8일 새벽(03~06시)(06~09시)', K('2026-12-07 16:00')) === false && W2('8일 새벽(03시~06시)', '8일 (03~06시)(03~06시)', K('2026-12-07 16:00')) === false);
            ok('검토: 달이 적힌 글 · 시:분 꼴 · 끝에 「시」가 없는 범위는 같다고 보지 않는다', [W2('8일 새벽(03시~06시)', '1월 8일 새벽(03~06시)', K('2026-12-07 16:00')), W2('8일 오후(12시~18시)', '8일 오후 15:00', K('2026-12-07 16:00')), W2('8일 새벽(03시~06시)', '8일 새벽(03~06)', K('2026-12-07 16:00'))].every((x) => x === false));
            // 날에 달·요일이 붙은 글(사용자 2026-12-11 「추천대로 하자」 — design §11.11): 그 통보문 무렵의 실제 달력과 맞을 때만 읽는다. 고치기 전 코드로는 아래 「달·요일:」 첫 세 문항이 실패한다
            ok('달·요일: 3년 치에서 헛알림이 된 실제 글자 여섯 꼴 — 앱과 같은 시각이면 같다', [
                W2('30일 늦은 오후(15시~18시)', '11월 30일 늦은 오후', K('2024-11-28 22:06')), W2('30일 늦은 오후(15시~18시)', '11월 30일 늦은 오후', K('2024-11-30 00:03')), W2('11일 밤(21시~24시)', '1월 11일 밤', K('2026-01-11 04:03')),
                W2('7일 오전(09시~12시)', '7일(목) 오전(09~12시)', K('2024-11-05 16:01')), W2('7일 오전(09시~12시)', '7일(목) 오전', K('2024-11-05 16:01')),
                W2('1일 오전(09시~12시)', '그글피(8월 1일) 오전', K('2025-07-28 16:01')), W2('1일 밤(21시~24시)', '모레(12월 1일) 밤', K('2026-11-29 21:58')),
            ].every((x) => x === true));
            ok('달·요일: 달과 요일이 함께 붙어도 둘 다 맞으면 읽는다 — 「11월 30일(토) 밤(21~24시)」 · 해가 넘어가는 「1월 1일 새벽」', W2('30일 밤(21시~24시)', '11월 30일(토) 밤(21~24시)', K('2024-11-29 16:00')) === true && W2('1일 새벽(03시~06시)', '1월 1일 새벽(03~06시)', K('2026-12-31 16:00')) === true);
            ok('달·요일: whenOf 가 읽은 값 — 날·시 범위·낱말만 남는다', JSON.stringify(D.whenOf('7일(목) 오전(09~12시)', K('2024-11-05 16:01'))) === JSON.stringify({ day: 7, hours: '9-12', word: '오전' }) && JSON.stringify(D.whenOf('11월 30일 늦은 오후', K('2024-11-28 22:06'))) === JSON.stringify({ day: 30, hours: null, word: '늦은오후' }));
            ok('달·요일: 달이 달력과 안 맞으면 같다고 보지 않는다 — 11월 말의 「10월 30일」 · 12월 7일의 「1월 8일」 · 12월 20일의 「11월 8일」', [W2('30일 늦은 오후(15시~18시)', '10월 30일 늦은 오후', K('2024-11-28 22:06')), W2('8일 새벽(03시~06시)', '1월 8일 새벽(03~06시)', K('2026-12-07 16:00')), W2('8일 새벽(03시~06시)', '11월 8일 새벽(03~06시)', K('2026-12-20 10:00'))].every((x) => x === false));
            ok('달·요일: 요일이 달력과 안 맞으면 같다고 보지 않는다 — 2024-11-07 은 목요일', W2('7일 오전(09시~12시)', '7일(금) 오전(09~12시)', K('2024-11-05 16:01')) === false && W2('30일 밤(21시~24시)', '11월 30일(일) 밤(21~24시)', K('2024-11-29 16:00')) === false);
            ok('달·요일: 통보문 입력 시각을 모르면 확인할 수 없으니 같다고 보지 않는다 · 화면 쪽 글자에 달·요일이 있으면(입력 시각 없이 읽는다) 같다고 보지 않는다', W2('30일 늦은 오후(15시~18시)', '11월 30일 늦은 오후', 0) === false && W2('7일(목) 오전(09시~12시)', '7일 오전(09~12시)', K('2024-11-05 16:01')) === false && D.whenOf('7일(목) 오전') === null);
            ok('달·요일: 달이 붙어도 시·낱말이 다르면 다르다 — 「오후」 ≠ 「늦은 오후」는 그대로(사용자 결정: 고치지 않는다)', W2('30일 늦은 오후(15시~18시)', '11월 30일 오후', K('2024-11-28 22:06')) === false && W2('30일 늦은 오후(15시~18시)', '11월 30일 늦은 오후(12~18시)', K('2024-11-28 22:06')) === false && W2('15일 늦은 오후(15시~18시)', '15일 오후', K('2026-07-11 09:38')) === false);
            ok('달·요일: 그 밖의 글자는 여전히 남는다 — 날에 안 붙은 달 · 달이 둘 · 정확한 시각 · 꼬리말', [W2('30일 밤(21시~24시)', '11월 밤(21~24시) 30일', K('2024-11-29 16:00')), W2('30일 밤(21시~24시)', '11월 30일 밤에서 12월 30일', K('2024-11-29 16:00')), W2('30일 밤(21시~24시)', '30일(11월) 밤', K('2024-11-29 16:00')), W2('5일 오후(12시~18시)', '12월 5일(토) 오후(15시)', K('2026-12-05 10:00')), W2('7일 오전(09시~12시)', '7일(목) 오전 이후', K('2024-11-05 16:01'))].every((x) => x === false));
            // 독립 검토(2026-12-11)가 재현한 것 — 검토 전 코드로는 아래 「검토(달·요일):」 세 문항이 실패한다
            ok('검토(달·요일): 오늘·내일·모레가 그 날짜와 어긋나면 같다고 보지 않는다 — 「내일 11월 9일(토)」(내일은 10월 17일) · 「모레(11월 30일(일))」(모레는 5일) · 「모레(2일(월))」(모레는 23일)', [W2('9일 새벽(03시~06시)', '내일 11월 9일(토) 새벽', K('2024-10-16 03:57')), W2('30일 밤(21시~24시)', '모레(11월 30일(일)) 밤(21~24시)', K('2025-11-03 01:26')), W2('2일 새벽(03시~06시)', '모레(2일(월)) 새벽(03시~06시)', K('2023-09-21 04:30'))].every((x) => x === false));
            ok('검토(달·요일): 달 앞에 숫자가 더 붙은 글은 건드리지 않는다 — 「012월9일」「112월9일」', [W2('9일 새벽(03시~06시)', '012월9일새벽', K('2026-12-08 12:00')), W2('9일 새벽(03시~06시)', '0 12월 9일새벽', K('2026-12-08 12:00')), W2('9일 새벽(03시~06시)', '112월9일새벽', K('2026-12-08 12:00'))].every((x) => x === false));
            ok('검토(달·요일): 이미 지난 날짜는 맞는 달력 날로 치지 않는다 — 12월 2일 통보문의 「12월 1일 새벽」 · 같은 날은 읽는다(00:03 통보문의 「11월 30일」)', W2('1일 새벽(03시~06시)', '12월 1일 새벽', K('2026-12-02 10:00')) === false && W2('30일 늦은 오후(15시~18시)', '11월 30일 늦은 오후', K('2024-11-30 00:03')) === true);
            ok('달·요일: 없는 날짜 · 윤년 — 「4월 31일」은 읽지 않는다 · 「2월 29일」은 윤년(2028)에만 읽는다', W2('31일 밤(21시~24시)', '4월 31일 밤', K('2026-04-25 10:00')) === false && W2('29일 밤(21시~24시)', '2월 29일 밤', K('2027-02-20 10:00')) === false && W2('29일 밤(21시~24시)', '2월 29일 밤', K('2028-02-20 10:00')) === true);
            ok('달·요일: 자정 무렵 통보문 — 숫자 날짜에 붙은 달은 읽는다 · 발표 날 기준으로 적은 「내일(12월 1일)」(입력 11월 29일 23:57)은 같다고 보지 않는다', W2('30일 밤(21시~24시)', '11월 30일 밤', K('2026-11-29 23:57')) === true && W2('1일 밤(21시~24시)', '내일(12월 1일) 밤', K('2026-11-29 23:57')) === false && W2('1일 밤(21시~24시)', '내일(12월 1일) 밤', K('2026-11-30 16:00')) === true);
            ok('날만 적은 글(시도 시간대 낱말도 없음)은 같다고 보지 않는다 — 「내일(20일)」', W2('20일 밤(18시~24시)', '내일(20일)', K('2026-12-19 16:00')) === false && W2('20일', '20일', K('2026-12-19 16:00')) === false);
            ok('시간대 낱말만 적은 꼴 — 「오늘 밤」 = 14일 밤 · 「15일 늦은 오후」 ≠ 「15일 오후(12시~18시)」', W2('14일 밤(18시~24시)', '오늘 밤', K('2026-11-14 10:00')) === true && W2('15일 오후(12시~18시)', '15일 늦은 오후', K('2026-11-14 10:00')) === false && W2('15일 늦은 오후(15시~18시)', '15일 늦은 오후', K('2026-11-14 10:00')) === true);
            ok('「(21~00시)」의 0시는 24시로 본다', W2('8일 밤(21시~24시)', '8일 밤(21~00시)', K('2026-12-07 16:00')) === true);
            ok('같다고 보지 않는 것: 날이 둘 · 정확한 시각 · 화면 쪽에 시 범위가 없음 · 빈 글자 · 날을 모름', [
                W2('27일 오전(09시~12시)', '27일 오전과 28일 오후', K('2025-12-26 22:00')), W2('5일 오후(12시~18시)', '오늘(12월 5일) 오후(15시)', K('2026-12-05 10:00')), W2('8일 03시', '8일 새벽(03~06시)', K('2026-12-07 22:00')),
                W2('2026년 12월 8일 03시 00분', '8일 새벽(03~06시)', K('2026-12-07 22:00')), W2('8일 새벽(03시~06시)', '', K('2026-12-07 22:00')), W2('', '8일 새벽(03~06시)', K('2026-12-07 22:00')), W2('8일 새벽(03시~06시)', '새벽(03~06시)', K('2026-12-07 22:00')), W2('8일 새벽(03시~06시)', '내일 새벽(03~06시)', 0),
            ].every((x) => x === false));
        }
        ok('목록 머리: 마지막 해석 시각 · 읽은 수 · 실패 목록 · 통보문 수신이 멈췄는지', (() => { const h = dz.head(); return h.aiRead === 1 && Array.isArray(h.aiFailed) && h.stale === false; })(), dz.head());
        // #20 결정 파일이 깨지면 「결정 없음」으로 넘어가지 않는다
        fs.writeFileSync(file, '{깨진');
        let threw = false; try { dz.active(clock); } catch (e) { threw = true; }
        ok('#20 결정 파일을 못 읽으면 던진다(결정 없음으로 계산하지 않는다)', threw);
        fs.writeFileSync(file, '{"records":"x"}'); threw = false; try { dz.active(clock); } catch (e) { threw = true; }
        ok('#20 꼴이 깨진 결정 파일도 던진다', threw);
    }

    console.log('E2. 한 문장에 해역마다 다른 시각 — 건마다 자기 구역만 자기 시각과 견준다(2026-12-10 대구청 제12-31호)');
    //   사용자 2026-12-10: 「통보문 하나 안에 참고사항으로 3개가 들어가 있거든. … 지금 각각 연장하겠다고 나왔거든」
    //   통보문 [내용] 칸에는 (1)(2)(3) 항목별 해제 예고가 있어 앱은 세 해역 모두 통보문대로였다. AI 도 사건 셋으로 제대로 나눴다(셋 다 검사 통과).
    //   그런데 건마다 「문장에 나온 해역 전부」를 자기 시각 하나와 견줘 셋 다 「결정 대기」 → 「⚠ 통보문 확인 필요」가 나갔다(고치기 전 코드로는 ★ 문항이 실패한다).
    {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bad2-')), file = path.join(dir, 'd.json'), stFile = path.join(dir, 'st.json');
        const A = '경북북부앞바다', B = '동해남부북쪽안쪽먼바다', C = '동해남부북쪽바깥먼바다', AK = A + '중연안바다';
        const TA = '11일 오전(09시~12시)', TB = '12일 늦은 오후(15시~18시)', TC = '12일 밤(21시~24시)';
        const DG = (ho, tmIn, o) => Object.assign(W(ho, tmIn, o), { code: 'DG' + ho, office: '대구청' });
        const first = DG('제12-28호', '2026-12-09 10:00', { t1: '풍랑주의보 발표', t2: `(1) 풍랑주의보 발표 : 동해남부앞바다(${A}), ${B}, ${C}`, t3: '(1) 풍랑주의보 발표 : 2026년 12월 09일 12시 00분', t4: '(1) 풍랑주의보 발표\n  o 해제 예고: 10일 밤(21시~24시)' });
        const SENT = `o 오늘(10일) 밤으로 예고되었던 ${A}의 풍랑주의보 해제 예고를 ${TA}, ${B}의 풍랑주의보 해제 예고를 ${TB}, ${C}의 풍랑주의보 해제 예고를 ${TC}으로 연장합니다.`;
        const ext = DG('제12-31호', '2026-12-10 16:00', { t1: '풍랑주의보 해제예고연장', t2: `(1) 풍랑주의보 연장 : 동해남부앞바다(${A})\n(2) 풍랑주의보 연장 : ${B}\n(3) 풍랑주의보 연장 : ${C}`,
            t3: '(1) 풍랑주의보 연장 : 2026년 12월 10일 16시 00분\n(2) 풍랑주의보 연장 : 2026년 12월 10일 16시 00분\n(3) 풍랑주의보 연장 : 2026년 12월 10일 16시 00분',
            t4: `(1) 풍랑주의보 연장\n  o 해제 예고: ${TA}\n(2) 풍랑주의보 연장\n  o 해제 예고: ${TB}\n(3) 풍랑주의보 연장\n  o 해제 예고: ${TC}`, other: SENT });
        const bulletins = [first, ext], clock = K('2026-12-10 16:10'), inMs = K('2026-12-10 16:00') + 30e3;
        const ev = (zone, after, o) => Object.assign({ 종류: '해제예고연장', 해역표현: zone, zones: zone ? [zone] : [], 시간_전: '오늘(10일) 밤', 시간_후: after, 근거문장: SENT.slice(2), 판정: '후보', 까닭: '검사 통과' }, o);
        const three = () => [ev(A, TA), ev(B, TB), ev(C, TC)];
        let events = three(), ho = '제12-31호';
        const pushed = [];
        const dz = D.createDecide({ file, now: () => clock, watch: { bulletins: () => bulletins }, ai: { entries: () => [{ ok: true, code: ext.code, office: '대구청', rpt: '6', ho, tmIn: ext.result.tmIn, inMs, at: 'x', events }], candidates: () => [] },
            status: Object.assign({}, S, { read: () => JSON.parse(fs.readFileSync(stFile, 'utf8')) }), adminPush: async (t, b) => { pushed.push(t + ' ' + b); return { sent: 1, failed: 0 }; } });
        const base = S.compute(bulletins, clock);
        const put = (zones, more) => fs.writeFileSync(stFile, JSON.stringify(Object.assign({ zones, trails: base.trails, adminApplied: [], listsOkMs: clock, updatedAt: new Date(clock).toISOString() }, more)));
        const alter = (u, clr) => { const z = JSON.parse(JSON.stringify(base.zones)); z[u].clr = clr; return z; };
        put(base.zones);
        ok('바탕: 앱(통보문 기준 상태)은 세 해역 모두 통보문대로 — 해역마다 해제 예정이 다르다', base.zones[A].clr === TA && base.zones[AK].clr === TA && base.zones[B].clr === TB && base.zones[C].clr === TC, [A, AK, B, C].map((u) => base.zones[u] && base.zones[u].clr));
        const by = (zone) => dz.items().find((x) => x.해역표현 === zone);
        const eq = (got, want) => JSON.stringify(got.slice().sort()) === JSON.stringify(want.slice().sort());   // 순서는 보지 않는다(관서 해역 목록 순서를 따른다)
        let its = dz.items();
        ok('★세 건 모두 「이미 반영됨」(종전: 셋 다 「결정 대기」)', its.length === 3 && its.every((x) => x.state === '이미 반영됨'), its.map((x) => x.해역표현 + '=' + x.state));
        ok('건마다 다른 건이 맡은 구역을 others 로 뺀다 — 자기 구역(딸린 구역 포함)은 남는다', eq(by(A).others, [B, C]) && eq(by(B).others, [A, AK, C]) && eq(by(A).suggest, [A, AK]), [by(A).others, by(B).others, by(A).suggest]);
        ok('관리자가 고를 수 있는 구역(units)은 줄이지 않는다 — 문장에 나온 해역 전부', [A, AK, B, C].every((u) => by(A).units.includes(u)) && by(A).units.length === 4, by(A).units);
        await dz.notifyNew();   // 첫 회차 = 기준선
        ho = '제12-32호'; const n1 = await dz.notifyNew();
        ok('★그런 통보문으로는 관리자 푸시가 나가지 않는다(종전: 「확인 필요」 3통)', n1.sent === 0 && pushed.length === 0, [n1, pushed]);
        ho = '제12-31호';
        const cmp = dz.detail(by(A).key).compare, row = (u) => cmp.rows.find((r) => r.unit === u);
        ok('화면 비교 칸: 자기 구역은 같음 · 다른 건의 구역은 견주지 않고 other 표시 · 판정 same', cmp.verdict === 'same' && row(A).same === true && row(AK).same === true && row(B).same === null && row(B).other === true && row(C).other === true && !('other' in row(A)), cmp);

        // 맡은 구역이 실제로 다르면 — 그 건만 알린다
        put(alter(B, '10일 밤(21시~24시)'));
        its = dz.items();
        ok('맡은 구역의 앱 시각이 통보문과 실제로 다르면 그 건만 「결정 대기」(나머지 둘은 「이미 반영됨」)', by(B).state === '결정 대기' && by(A).state === '이미 반영됨' && by(C).state === '이미 반영됨', its.map((x) => x.해역표현 + '=' + x.state));
        ho = '제12-33호'; pushed.length = 0; const n2 = await dz.notifyNew(); ho = '제12-31호';
        ok('그때 관리자 푸시는 그 건 하나(종전: 3통)', n2.sent === 1 && pushed.length === 1, [n2, pushed]);
        ok('비교 칸 판정도 그 건은 diff', dz.detail(by(B).key).compare.verdict === 'diff' && dz.detail(by(A).key).compare.verdict === 'same');
        put(alter(AK, '10일 밤(21시~24시)'));
        ok('자기 큰 해역에 딸린 구역만 달라도 그 건은 「결정 대기」', by(A).state === '결정 대기' && by(B).state === '이미 반영됨', dz.items().map((x) => x.해역표현 + '=' + x.state));
        put(base.zones);

        // 넘기지 않는 경우 — 종전대로 전부 견준다(조용히 사라지지 않게)
        events = [ev(A, TA), ev('', TB, { 해역표현: '먼바다', 판정: '확인필요', 까닭: '해역 표현을 규칙이 펼치지 못했다' })];
        ok('다른 사건이 구역을 못 풀었으면 넘기지 않는다 — 이 건이 종전대로 그 구역도 견준다(「결정 대기」)', by(A).state === '결정 대기' && by(A).others.length === 0, [by(A).state, by(A).others]);
        ok('자기 구역을 못 푼 건은 종전대로 문장의 해역 전부를 견준다(「결정 대기」 · others 없음)', by('먼바다').state === '결정 대기' && by('먼바다').others.length === 0 && by('먼바다').suggest.length === 0, [by('먼바다').state, by('먼바다').others]);
        // 독립 검토 2026-12-10 재현: AI 가 B 사건을 빠뜨리고 TA 사건에 B 를 잘못 붙였는데(검사에서 떨어진 구역 판독) 앱의 B 가 우연히 TA → 종전 판(확인필요도 구역을 맡음)에서는 두 건 모두 「이미 반영됨」·알림 0
        events = [ev(A, TA, { 판정: '확인필요', 까닭: '구역은 정했으나 다른 검사에 걸림', 구역판독: { 결과: '구역은 정했으나 다른 검사에 걸림', units: [A, AK, B] } }), ev(C, TC)];
        put(alter(B, TA));
        ok('★「확인필요」 사건은 구역을 맡지 않는다 — 검사에서 떨어진 구역 판독이 다른 건의 견주기를 끄지 못한다(그 구역은 다른 건이 종전대로 견줘 「결정 대기」)', by(C).state === '결정 대기' && eq(by(C).others, []) && eq(by(A).others, [C]), dz.items().map((x) => [x.해역표현, x.others, x.state]));
        events = [ev(A, TA, { 판정: '확인필요', 까닭: '바뀐 해제 시각이 시각 꼴이 아니다' }), ev(C, TC)];
        ok('규칙이 구역을 푼 「확인필요」 사건도 맡지 않는다', eq(by(C).others, []) && by(C).state === '결정 대기', [by(C).others, by(C).state]);
        events = [ev(A, TA, { 구역판독: { 결과: 'AI 가 모르겠다고 함', units: [A, AK, B] } }), ev(C, TC)];
        ok('「후보」라도 통과하지 못한 구역 판독의 구역은 맡지 않는다 — 규칙이 푼 구역만', eq(by(C).others, [A, AK]) && by(C).state === '결정 대기', [by(C).others, by(C).state]);
        put(base.zones);
        events = [ev(A, TA), ev(B, null, { 종류: '안내', 판정: '참고', 까닭: '자동으로 덧씌우지 않는 종류(기록만)' }), ev(C, TC)];
        ok('자동 반영 종류가 아닌 사건(참고)은 구역을 맡지 않는다 — 이 건이 그 구역도 견준다', eq(by(A).others, [C]) && by(A).state === '결정 대기', [by(A).others, by(A).state]);
        events = [ev(A, TA), ev(B, null, { 종류: '예비취소', 시간_전: null }), ev(C, TC)];
        ok('견주는 것이 다른 종류(예비취소)는 해제 예정을 견주는 건의 구역을 가져가지 않는다', eq(by(A).others, [C]) && by(A).state === '결정 대기', [by(A).others, by(A).state]);
        events = [ev(A, TA, { zones: [A, B] }), ev(B, TB), ev(C, TC)];
        ok('두 건이 함께 맡은 구역은 둘 다 견준다 — 이 건 시각과 다르면 「결정 대기」', eq(by(A).others, [C]) && by(A).state === '결정 대기' && by(B).state === '이미 반영됨', [by(A).others, by(A).state, by(B).state]);

        // 이미 덧씌워져 건이 되지 않는 사건 — 실제로 덧씌워진 구역만 넘긴다
        events = [ev(A, TA), ev(B, TB, { zones: [B, C], 해역표현: `${B}, ${C}` })];
        put(alter(C, TB), { aiApplied: [{ office: '대구청', ho: '제12-31호', unit: B, 종류: '해제예고연장', what: '해제 예고 → ' + TB }] });
        its = dz.items();
        ok('덧씌워진 사건은 건이 아니다 · 덧씌워진 구역만 넘기고, 덧씌워지지 않은 구역은 이 건이 종전대로 견준다', its.length === 1 && eq(its[0].others, [B]) && its[0].state === '결정 대기', its.map((x) => [x.해역표현, x.others, x.state]));
        put(alter(C, TB), { aiApplied: [B, C].map((u) => ({ office: '대구청', ho: '제12-31호', unit: u, 종류: '해제예고연장', what: '해제 예고 → ' + TB })) });
        its = dz.items();
        ok('둘 다 덧씌워졌으면 둘 다 넘긴다 — 이 건은 자기 구역만 보고 「이미 반영됨」', its.length === 1 && eq(its[0].others, [B, C]) && its[0].state === '이미 반영됨', its.map((x) => [x.해역표현, x.others, x.state]));
        put(base.zones);

        // 사건이 하나뿐인 통보문은 종전과 같다
        events = [ev(A, TA)];
        ok('사건이 하나뿐이면 종전대로 문장의 해역 전부를 견준다(others 없음 → 「결정 대기」)', by(A).others.length === 0 && by(A).state === '결정 대기', [by(A).others, by(A).state]);
    }

    console.log('E3. 정확한 시각끼리 견주기 · 묶음 이름 문장은 자기 구역만 (사용자 2026-12-11 강원청 제12-30호 「이거 제대로 반영된건가?」)');
    {
        const at = K('2026-12-11 11:02') + 30e3, T = (s) => K(s);
        ok('exactMs: 「오늘(11일) 13시」 = 12월 11일 13:00', D.exactMs('오늘(11일) 13시', at) === T('2026-12-11 13:00'), D.exactMs('오늘(11일) 13시', at));
        ok('exactMs: 날짜 없는 「13시」「13시 10분」은 입력 뒤 가장 가까운 그 시각', D.exactMs('13시', at) === T('2026-12-11 13:00') && D.exactMs('13시 10분', at) === T('2026-12-11 13:10'), [D.exactMs('13시', at), D.exactMs('13시 10분', at)]);
        ok('exactMs: 입력 몇 분 앞의 시각(「11시」 — 11:02 입력)은 그날 11:00 · 1시간보다 더 앞(「10시」)이면 다음 날', D.exactMs('11시', at) === T('2026-12-11 11:00') && D.exactMs('10시', at) === T('2026-12-12 10:00'), [D.exactMs('11시', at), D.exactMs('10시', at)]);
        ok('exactMs: 「11일 13시」「12월 11일(금) 13시 00분」「내일 03시」「내일(12일) 03시 30분」', D.exactMs('11일 13시', at) === T('2026-12-11 13:00') && D.exactMs('12월 11일(금) 13시 00분', at) === T('2026-12-11 13:00') && D.exactMs('내일 03시', at) === T('2026-12-12 03:00') && D.exactMs('내일(12일) 03시 30분', at) === T('2026-12-12 03:30'));
        ok('exactMs: 숫자 날짜는 입력 하루 앞 ~ 열흘 뒤에서만 찾는다(「10일 23시 50분」 — 00:05 입력 → 어제 · 달이 넘어가는 「1일 06시」 · 범위 밖 「25일 06시」는 null · 달이 안 맞으면 null)',
            D.exactMs('10일 23시 50분', K('2026-12-11 00:05')) === T('2026-12-10 23:50') && D.exactMs('1일 06시', K('2026-12-31 20:00')) === T('2027-01-01 06:00') && D.exactMs('25일 06시', at) === null && D.exactMs('11월 11일 13시', at) === null);
        ok('exactMs: 자정 무렵(23:50~00:59) 입력의 날짜 없는 「오늘·내일」은 null — 숫자 날짜가 있으면 읽는다', D.exactMs('오늘 01시', K('2026-12-11 00:10')) === null && D.exactMs('내일 01시', K('2026-12-11 23:55')) === null && D.exactMs('오늘(11일) 01시', K('2026-12-11 00:10')) === T('2026-12-11 01:00'));
        ok('exactMs: 정확한 시각만 있는 글자가 아니면 null(시간대 · 꼬리말 · 범위 · 틀린 수 · 빈 것 · 입력 시각 없음)', ['11일 밤', '오늘(11일) 밤(21시~24시)', '13시경', '13시부터', '13~15시', '13:00', '25시', '13시 70분', '', null, '오늘(11일)'].every((x) => D.exactMs(x, at) === null) && D.exactMs('13시', 0) === null,
            ['11일 밤', '13시경', '13시부터', '13~15시', '13:00', '25시', '13시 70분'].map((x) => D.exactMs(x, at)));

        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bad3-')), file = path.join(dir, 'd.json'), stFile = path.join(dir, 'st.json');
        const F = ['강원북부앞바다', '강원중부앞바다', '강원남부앞바다'], FAR = ['동해중부안쪽먼바다', '동해중부바깥먼바다'];
        const GW = (ho, tmIn, o) => Object.assign(W(ho, tmIn, o), { code: 'GW' + ho, office: '강원청' });
        const first = GW('제12-28호', '2026-12-10 10:00', { t1: '풍랑주의보 발표', t2: `(1) 풍랑주의보 발표 : 동해중부앞바다(${F.join(', ')}), ${FAR.join(', ')}`, t3: '(1) 풍랑주의보 발표 : 2026년 12월 10일 12시 00분', t4: '(1) 풍랑주의보 발표\n  o 해제 예고: 12일 밤(21시~24시)' });
        const SENT = 'o 동해중부앞바다의 풍랑특보는 오늘(11일) 13시에 해제되겠으나, 당분간 물결이 높게 일겠으니 유의하기 바랍니다.';
        const rel = GW('제12-30호', '2026-12-11 11:02', { t1: '풍랑주의보 해제', t2: `(1) 풍랑주의보 해제 : 동해중부앞바다(${F.join(', ')})`, t3: '(1) 풍랑주의보 해제 : 2026년 12월 11일 13시 00분', t4: '(1) 풍랑주의보 해제', other: SENT });
        const bulletins = [first, rel], clock = K('2026-12-11 11:10'), inMs = K('2026-12-11 11:02') + 30e3;
        const ev = (o) => Object.assign({ 종류: '정확해제시각', 해역표현: '동해중부앞바다', zones: F.slice(), 시간_전: null, 시간_후: '오늘(11일) 13시', 근거문장: SENT.slice(2), 판정: '후보', 까닭: '검사 통과' }, o);
        let events = [ev()], ho = '제12-30호';
        const pushed = [];
        const dz = D.createDecide({ file, now: () => clock, watch: { bulletins: () => bulletins }, ai: { entries: () => [{ ok: true, code: rel.code, office: '강원청', rpt: '6', ho, tmIn: rel.result.tmIn, inMs, at: 'x', events }], candidates: () => [] },
            status: Object.assign({}, S, { read: () => JSON.parse(fs.readFileSync(stFile, 'utf8')) }), adminPush: async (t, b) => { pushed.push(t + ' ' + b); return { sent: 1, failed: 0 }; } });
        const base = S.compute(bulletins, clock);
        const put = (zones) => fs.writeFileSync(stFile, JSON.stringify({ zones, trails: base.trails, adminApplied: [], listsOkMs: clock, updatedAt: new Date(clock).toISOString() }));
        const alter = (fn) => { const z = JSON.parse(JSON.stringify(base.zones)); fn(z); return z; };
        const eq = (got, want) => JSON.stringify(got.slice().sort()) === JSON.stringify(want.slice().sort());
        const kids = (ps) => ps.flatMap((p) => [p, ...require('../analysis/bulletin_survey/lifecycle_check').childrenOf(p)]), one = () => dz.items()[0];
        put(base.zones);
        ok('바탕: 앱은 통보문대로 — 앞바다 셋은 해제 시각 12월 11일 13:00(정확한 시각) · 먼바다 둘은 해제 예정 12일 밤', F.every((u) => base.zones[u].relMs === T('2026-12-11 13:00')) && FAR.every((u) => base.zones[u].clr === '12일 밤(21시~24시)' && !base.zones[u].relMs), [...F, ...FAR].map((u) => [base.zones[u].clr, base.zones[u].relMs]));
        ok('바탕: 묶음 이름 「동해중부앞바다」는 이름 찾기가 못 찾아 고를 수 있는 구역이 강원청 바다 전부다(guess 아님)', one().guess === false && eq(one().units, kids([...F, ...FAR])), [one().guess, one().units]);
        ok('★앱이 통보문대로면 「이미 반영됨」(종전: 글자가 달라 · 먼바다까지 견줘 「결정 대기」)', one().state === '이미 반영됨', one().state);
        ok('문장이 말하지 않은 구역(먼바다)은 outside — 고를 수 있는 구역(units)에서는 빼지 않는다', eq(one().outside, kids(FAR)) && FAR.every((u) => one().units.includes(u)), one().outside);
        await dz.notifyNew(); ho = '제12-31호'; const n1 = await dz.notifyNew(); ho = '제12-30호';
        ok('★그런 통보문으로는 관리자 푸시가 나가지 않는다', n1.sent === 0 && pushed.length === 0, [n1, pushed]);
        const cmp = dz.detail(one().key).compare, row = (u) => cmp.rows.find((r) => r.unit === u);
        ok('화면 비교 칸: 앞바다는 같음 · 먼바다는 견주지 않고 outside 표시(지금 상태 글은 그대로) · 판정 same', cmp.verdict === 'same' && F.every((u) => row(u).same === true && !('outside' in row(u))) && FAR.every((u) => row(u).same === null && row(u).outside === true && /12일 밤/.test(row(u).now)), cmp);

        // 실제로 다르면 종전대로 알린다
        events = [ev({ 시간_후: '오늘(11일) 14시' })];
        ok('통보문 시각이 앱과 실제로 다르면(14시 ≠ 13시) 「결정 대기」 · 비교 칸 diff', one().state === '결정 대기' && dz.detail(one().key).compare.verdict === 'diff', one().state);
        events = [ev({ 시간_후: '내일(12일) 13시' })];
        ok('날이 다르면(내일 13시 ≠ 오늘 13시) 「결정 대기」', one().state === '결정 대기', one().state);
        events = [ev({ 시간_후: '13시경' })];
        ok('읽지 못하는 글자(「13시경」)는 종전대로 「결정 대기」', one().state === '결정 대기', one().state);
        events = [ev()];
        put(alter((z) => { z[F[1]].relMs = T('2026-12-11 15:00'); z[F[1]].clr = '2026년 12월 11일 15시 00분'; }));
        ok('자기 구역 하나의 앱 시각이 다르면 「결정 대기」', one().state === '결정 대기', one().state);
        put(alter((z) => { for (const u of F) { delete z[u].relMs; z[u].clr = '11일 낮(12시~15시)'; } }));
        ok('앱이 시간대(「11일 낮」)만 쥐고 있으면 정확한 시각과 같다고 보지 않는다 — 「결정 대기」', one().state === '결정 대기', one().state);
        ho = '제12-32호'; pushed.length = 0; const n2 = await dz.notifyNew(); ho = '제12-30호';
        ok('그때는 관리자 푸시가 나간다', n2.sent === 1 && pushed.length === 1, [n2, pushed]);
        put(base.zones);

        // 자기 구역만 견주기를 하지 않는 경우 — 종전대로 관서 전부
        events = [ev({ 판정: '확인필요', 까닭: '다른 검사에 걸림' })];
        ok('★「확인필요」 사건은 종전대로 관서 전부를 견준다(outside 없음 — 먼바다가 달라 「결정 대기」)', one().outside.length === 0 && one().state === '결정 대기', [one().outside, one().state]);
        events = [ev({ zones: [] })];
        ok('자기 구역을 못 푼 사건도 종전대로 관서 전부(outside 없음 · 「결정 대기」)', one().outside.length === 0 && one().state === '결정 대기', [one().outside, one().state]);
        events = [ev({ 구역판독: { 결과: 'AI 가 모르겠다고 함', units: [F[0]] } })];
        ok('통과하지 못한 구역 판독은 쓰지 않는다 — 규칙이 푼 구역(앞바다 셋)으로 견준다', eq(one().outside, kids(FAR)) && one().state === '이미 반영됨', [one().outside, one().state]);
        events = [ev({ 구역판독: { 결과: '통과', units: kids(F) } })];
        ok('통과한 구역 판독이 있으면 그 구역으로 견준다', eq(one().outside, kids(FAR)) && one().state === '이미 반영됨', [one().outside, one().state]);
        events = [ev({ 구역판독: { 결과: '통과', units: [F[0]] } })];
        ok('통과한 구역 판독이 문장에 적힌 해역(앞바다 셋)보다 좁으면 빼지 않는다 — 종전대로 관서 전부', one().outside.length === 0 && one().state === '결정 대기', [one().outside, one().state]);
        // 독립 검토 2026-12-11 재현: 문장은 묶음 둘(앞바다·먼바다)을 말하는데 AI 가 앞바다만 사건으로 냈다 — 먼바다(앱은 12일 밤)가 조용히 빠지면 안 된다
        const BOTH = '동해중부앞바다와 동해중부먼바다의 풍랑특보는 오늘(11일) 13시에 해제되겠으나, 당분간 물결이 높게 일겠으니 유의하기 바랍니다.';
        events = [ev({ 근거문장: BOTH })];
        ok('★문장이 자기 구역 밖의 바다(묶음 이름)도 말하면 빼지 않는다 — 먼바다가 달라 「결정 대기」', one().outside.length === 0 && one().state === '결정 대기' && dz.detail(one().key).compare.verdict === 'diff', [one().outside, one().state]);
        events = [ev({ 근거문장: BOTH, 해역표현: '동해중부앞바다와 동해중부먼바다', zones: [...F, ...FAR] })];
        ok('그 문장을 사건이 전부 맡았으면 자기 구역(앞바다·먼바다)을 견준다 — 먼바다가 달라 「결정 대기」', one().state === '결정 대기' && !one().outside.some((u) => FAR.includes(u)), [one().outside, one().state]);
        events = [ev({ 근거문장: '동해중부앞바다와 동해남쪽해상의 풍랑특보는 오늘(11일) 13시에 해제되겠으나, 유의하기 바랍니다.' })];
        ok('★문장에 풀지 못하는 바다 낱말(「동해남쪽해상」)이 있으면 빼지 않는다', one().outside.length === 0 && one().state === '결정 대기', [one().outside, one().state]);
        events = [ev({ 근거문장: '동해중부앞바다의 풍랑특보는 오늘(11일) 13시에 해제되겠으나, 먼바다와 해상에서는 물결이 높게 일겠으니 해상 안전에 유의하기 바랍니다.' })];
        ok('이름이 아닌 바다 낱말(「먼바다와 해상에서는」「해상 안전」)은 막지 않는다 — 자기 구역만 견줘 「이미 반영됨」', eq(one().outside, kids(FAR)) && one().state === '이미 반영됨', [one().outside, one().state]);
        events = [ev({ 종류: '안내', 판정: '확인필요', 까닭: '자동으로 덧씌우지 않는 종류', 시간_후: null })];
        ok('자동 반영 종류가 아닌 건(참고)은 outside 없음', one().outside.length === 0 && one().state === '참고', [one().outside, one().state]);
        // 이름을 찾은 문장은 종전과 같다(outside 없음)
        events = [ev({ 해역표현: F[0], zones: [F[0]], 근거문장: `${F[0]}의 풍랑특보는 오늘(11일) 13시에 해제되겠으나, 유의하기 바랍니다.` })];
        ok('큰 해역 이름이 문장에 있으면 종전대로 그 해역만(guess · outside 없음) — 「이미 반영됨」', one().guess === true && one().outside.length === 0 && eq(one().units, kids([F[0]])) && one().state === '이미 반영됨', [one().guess, one().outside, one().units, one().state]);
    }

    console.log('F. 창구·연결');
    {
        const express = require('express'), http = require('http');
        const { createRouter } = require('../routes/bulletin_watch');
        const KEY = 'k'.repeat(40), calls = [];
        const adminStub = (q, r, n) => (q.get('X-Admin-Token') === 'admin-ok' ? n() : r.status(401).json({ code: 'ADMIN_AUTH_REQUIRED' }));
        const ar = require('../services/nariya_autorun').createAutorun({ file: path.join(os.tmpdir(), 'bad_autorun_' + process.pid + '.json'), env: { NARIYA_AUTOMATION_TOKEN: KEY }, adminCheck: adminStub });
        const app = express(); app.use(express.json());
        const stub = { head: () => ({}), items: () => [], detail: () => ({ item: {} }), preview: (p) => { calls.push(['preview', p]); return { ok: true }; }, apply: (p) => { calls.push(['apply', p]); return { ok: true }; }, dismiss: (k) => { calls.push(['dismiss', k]); return { ok: true }; }, undo: (id) => { calls.push(['undo', id]); return { ok: true }; } };
        app.use(createRouter({ watch: { days: () => [], readDay: () => [] }, authorize: adminStub, readAuth: ar.requireAdminOrAutomation, decide: stub }));
        const srv = http.createServer(app); await new Promise((r) => srv.listen(0, r));
        const hit = (method, p2, h, body) => new Promise((r) => { const q = http.request({ port: srv.address().port, path: p2, method, headers: Object.assign({ 'Content-Type': 'application/json' }, h) }, (rs) => { rs.resume(); rs.on('end', () => r(rs.statusCode)); }); q.end(method === 'POST' ? JSON.stringify(body || {}) : undefined); });
        const PATHS = [['GET', '/api/admin/bulletin-decide/list'], ['GET', '/api/admin/bulletin-decide/item?key=a'], ['POST', '/api/admin/bulletin-decide/preview'], ['POST', '/api/admin/bulletin-decide/apply'], ['POST', '/api/admin/bulletin-decide/dismiss'], ['POST', '/api/admin/bulletin-decide/undo']];
        const auto = []; for (const [m, p2] of PATHS) auto.push(await hit(m, p2, { 'X-Automation-Token': KEY }, { key: 'a', id: 'b' }));
        ok('자동 반영 열쇠로는 여섯 창구가 모두 401 — 아무것도 불리지 않는다', auto.every((c) => c === 401) && calls.length === 0, { auto, calls });
        const none = []; for (const [m, p2] of PATHS) none.push(await hit(m, p2, {}));
        ok('열쇠가 없어도 401', none.every((c) => c === 401), none);
        const admin = []; for (const [m, p2] of PATHS) admin.push(await hit(m, p2, { 'X-Admin-Token': 'admin-ok' }, { key: 'a', id: 'b' }));
        ok('관리자 토큰으로는 열린다', admin.every((c) => c === 200) && calls.map((c) => c[0]).join() === 'preview,apply,dismiss,undo', { admin, calls });
        srv.close();
        const live = fs.readFileSync(path.join(__dirname, '..', 'services', 'bulletin_live.js'), 'utf8'), st = fs.readFileSync(path.join(__dirname, '..', 'services', 'bulletin_status.js'), 'utf8'), sch = fs.readFileSync(path.join(__dirname, '..', 'scheduler.js'), 'utf8');
        ok('#14 켠 첫 회차의 「다시 읽어 맞추기」는 결정을 결정한 시각으로 거른다(decide.active(ms))', /status\.compute\(list, ms, cands, decide\.active\(ms\)\)/.test(live));
        ok('매분 계산이 결정을 넣는다 · 결정을 못 읽으면 감싸 삼키지 않는다', /const t = now\(\);[\s\S]{0,200}compute\(list, t, cands, decide\.active\(t\)\)/.test(st) && !/try\s*\{[^}]*decide\.active/.test(st));
        ok('매분 새 건 알림을 부른다(통보문 특보 기록 뒤 — 기록이 던져도 제 try…catch 로 막혀 알림까지 간다)', /try \{ require\('\.\/services\/bulletin_journal'\)\.run\(\); \} catch \(err\) \{[^\n]*\n[\s\S]{0,300}bulletin_admin_decide'\)\.notifyNew\(\)/.test(sch));
    }

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
