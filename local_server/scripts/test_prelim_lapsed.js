'use strict';
/**
 * 「예고시간 지남」 검사 — 예비특보가 발표도 취소도 없이 예고한 시간을 넘긴 때와, 실제로 취소된 때를 가르는가.
 * 실행: node local_server/scripts/test_prelim_lapsed.js   (scripts/refactor/verify_all.sh SUITES 에 등록)
 * 사용자 2026-12-31: 「여기에 어떤 해역의 예고시간이 지났는지를 명시해야할 것 같아. 또한 아코디언에서 바로 삭제가 아니라 회색처리」 → 시안·6시간 승인 「좋아.」
 * 사례: 2026-12-31 제주청 예비 제12-33·34·35호(안쪽먼바다 06~12시) → 12:10 「취소」 푸시 → 12:30 제12-93호 풍랑주의보 발표.
 * [연계] → services/bulletin_status(compute 의 lapsed·trails) · services/bulletin_push(diffToGroups) · services/push_helpers(generateMessage) ·
 *          화면: client/js/forecast/alerts/prelim_lapsed.js · render.js(Chromium). 시각은 고정값만 쓴다(화면 문항은 만료 시각만 지금 기준).
 */
const path = require('path'), S = require('../services/bulletin_status'), P = require('../services/bulletin_push'), PH = require('../services/push_helpers');
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 500) : '')); } };
const K = (s) => Date.parse(s.replace(' ', 'T') + '+09:00'), M = 60e3;
const mk = (rpt) => (ho, tmIn, o, wrnFc) => ({ office: '제주청', rpt, result: Object.assign({ t1Title: ho, tmFc: tmIn + ':00.0', tmIn: tmIn + ':30.0', t1: '', t2: '', t3: '', t4: '', t6: 'o 없음', t7: 'o 없음', other: 'o 없음', wrnFc: wrnFc || '' }, o) });
const W = mk('6'), Y0 = mk('7'), Y = (ho, tmIn, rows, fc) => Y0(ho, tmIn, { t4: '(1) 풍랑 예비특보\n' + rows.map((r) => 'o ' + r).join('\n') }, fc);
const SE = '제주도남동쪽안쪽먼바다', SW = '제주도남서쪽안쪽먼바다', AM = '12월 31일 오전(06시~12시) : ', PM = '12월 31일 오후(12시~18시) : ', NT = '12월 31일 밤(18시~24시) : ';
const y33 = Y('제12-33호', '2026-12-30 04:00', [AM + SE + ', ' + SW]);
const y34 = Y('제12-34호', '2026-12-30 16:10', [AM + SE + ', ' + SW, NT + '제주도앞바다(제주도북부앞바다)']);
const w93 = W('제12-93호', '2026-12-31 12:26', { t2: `(1) 풍랑주의보 발표 : ${SE}, ${SW}`, t3: '(1) 풍랑주의보 발표 : 2026년 12월 31일 15시 00분', t4: '(1) 풍랑주의보 발표\n  o 해제 예고: 3일 오전(09시~12시)' });
/** 두 시각을 견줘 나가는 푸시 */
const push = (l0, t0, l1, t1, c1 = [], d1 = []) => { const a = S.compute(l0, t0), b = S.compute(l1, t1, c1, d1); return P.diffToGroups(a.zones, t0, b.zones, t1, b.lapsed).groups; };
const at = (h) => K('2026-12-31 ' + h), names = (r) => Object.keys(r.lapsed).filter((u) => r.lapsed[u].expMs > r.at).sort().join();   // 화면에 보일 것(서버 주소도 expMs 로 거른다)
const both = [SE, SW].sort().join();

S.compute = ((f) => (l, t, ...a) => Object.assign(f(l, t, ...a), { at: t }))(S.compute);

console.log('A. 2026-12-31 제주 사례');
{
    const L = [y33, y34];
    ok('12:09 까지는 예비 그대로(10분 기다림) — 지남 목록은 비어 있다', S.compute(L, at('12:09')).zones[SE].kind === 'yebi' && !names(S.compute(L, at('12:09'))));
    const r = S.compute(L, at('12:10'));
    ok('12:10 예비가 빠지고 두 해역이 「예고시간 지남」', !r.zones[SE] && names(r) === both, r.lapsed);
    ok('발표시각은 처음 실린 통보문 · 예고시간 · 끝난 뒤 6시간까지', r.lapsed[SE].tmFc === '2026년 12월 30일 04시 00분' && r.lapsed[SE].tmEf === '2026년 12월 31일 오전(06시~12시)' && r.lapsed[SE].expMs === at('18:00'), r.lapsed[SE]);
    ok('📋 가 열 통보문이 남는다', r.trails[SE] && r.trails[SE].list[0].ho === '제12-33호', r.trails[SE]);
    const g = push(L, at('12:09'), L, at('12:10')), m = PH.generateMessage(Object.assign({ showChildZones: true }, g[0]));
    ok('푸시 = 「시간 지남」 한 통', g.length === 1 && g[0].templateId === 'prelim_lapsed' && m.title === '⏱ 풍랑 예비특보 시간 지남', g);
    ok('글: 해역 · 예고시간 · 끝줄', /^ㅇ제주도남(동|서)쪽안쪽먼바다, 제주도남(동|서)쪽안쪽먼바다\n   - 예고시간 : 12월 31일 06시~12시\n※ 특보 발표 없이 예고시간이 지났습니다\. 이후 발표될 수 있습니다\.$/.test(m.body), m.body);
    ok('17:59 까지 남고 18:00 에 사라진다', names(S.compute(L, at('17:59'))) === both && !names(S.compute(L, at('18:00'))));
    ok('12:26 주의보 발표 → 바로 빠진다', !names(S.compute([...L, w93], at('12:27'))) && S.compute([...L, w93], at('12:27')).zones[SE].kind === 'formal');
}
console.log('B. 기다리는 10분 동안 · 그 앞뒤에 다른 일이 일어남');
{
    const L = [y33, y34], cancel = (t) => W('제12-95호', '2026-12-31 ' + t, { t1: '풍랑예비특보 해제', t2: `${SE}, ${SW}`, t3: '(1) 풍랑예비특보 해제 : 2026년 12월 31일 ' + t.replace(':', '시 ') + '분' });
    ok('(전제) 해제 통보문을 예비 해제로 읽는다', S.yebiReleaseUnits(cancel('11:00').result).has(SE));
    let g = push(L, at('10:59'), [...L, cancel('11:00')], at('11:01'));
    ok('창 안에서 취소 통보문 → 종전대로 「취소」, 회색도 없다', g.length === 1 && g[0].templateId === 'prelim_cancel' && !names(S.compute([...L, cancel('11:00')], at('12:30'))), g);
    g = push(L, at('12:04'), [...L, cancel('12:05')], at('12:06'));
    ok('기다리는 동안 취소 통보문 → 「취소」', g.length === 1 && g[0].templateId === 'prelim_cancel', g);
    ok('회색으로 남은 뒤에 온 취소 통보문 → 바로 빠진다', !names(S.compute([...L, cancel('13:00')], at('13:01'))));
    const omitIn = Y('제12-35호', '2026-12-31 11:00', [NT + '제주도앞바다(제주도북부앞바다)']);
    g = push(L, at('10:59'), [...L, omitIn], at('11:01'));
    ok('창이 끝나기 전에 새 목록에서 빠짐 → 「취소」, 회색 없음', g.length === 1 && g[0].templateId === 'prelim_cancel' && !names(S.compute([...L, omitIn], at('12:30'))), g);
    const omitAfter = Y('제12-35호', '2026-12-31 12:05', [NT + '제주도앞바다(제주도북부앞바다)']);
    g = push(L, at('12:04'), [...L, omitAfter], at('12:06'));
    ok('창이 끝난 뒤 새 목록에서 빠짐 → 「시간 지남」(지난 창은 새 목록에 안 적는 것이 당연하다)', g.length === 1 && g[0].templateId === 'prelim_lapsed', g);
    const ext = Y('제12-35호', '2026-12-31 12:05', [PM + SE + ', ' + SW]);
    ok('창이 끝난 뒤 연장 → 예비로 이어지고 회색 없음', !names(S.compute([...L, ext], at('12:30'))) && S.compute([...L, ext], at('12:30')).zones[SE].kind === 'yebi');
    ok('연장한 창을 13시에 취소 → 앞 창이 회색으로 되살아나지 않는다', !names(S.compute([...L, ext, cancel('13:00')], at('13:01'))));
    const ext2 = Y('제12-36호', '2026-12-31 13:00', [NT + '제주도앞바다(제주도북부앞바다)']);
    ok('연장한 창이 새 목록에서 빠짐 → 앞 창이 회색으로 되살아나지 않는다', !names(S.compute([...L, ext, ext2], at('13:01'))));
    const cand = [{ 종류: '예비취소', zones: [SE], office: '제주청', ho: '제12-35호', inMs: at('11:00') }];
    ok('참고사항으로 취소된 해역은 회색이 아니다(다른 해역은 회색)', names(S.compute(L, at('12:10'), cand)) === SW, S.compute(L, at('12:10'), cand).lapsed);
    const dec = [{ id: 'd1', action: '예비취소', office: '제주청', at: at('12:05'), units: [SE] }];
    ok('관리자가 취소한 해역도 회색이 아니다', names(S.compute(L, at('12:10'), [], dec)) === SW);
}
{
    const N = '제주도북부앞바다', y26 = Y('제12-26호', '2026-12-20 16:04', ['12월 20일 밤(18시~24시) : 제주도앞바다(제주도북부앞바다, 제주도남부앞바다)']);
    const y27 = Y0('제12-27호', '2026-12-21 00:00', { t4: 'o 없음', other: 'o 오늘(20일) 밤으로 예정되었던 제주도북부앞바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제하나, 내일(21일) 오전까지 바람이 강하게 불고 물결이 높게 일겠으니, 항해나 조업하는 선박은 각별히 유의하기 바랍니다.' });
    const t = K('2026-12-21 00:01'), g = push([y26], t - M, [y26, y27], t), of = (id) => g.filter((x) => x.templateId === id).flatMap((x) => x.items.map((i) => i.zones[0])).join();
    ok('실자료 제12-27호: 창이 끝난 직후 목록이 「없음」 → 참고사항에 없는 해역까지 모두 「취소」(2027-01-01 바뀜)', of('prelim_cancel').split(',').sort().join() === [N, '제주도남부앞바다'].sort().join() && !of('prelim_lapsed'), g);
    const y27b = Y0('제12-27호', '2026-12-21 00:00', { t4: '(1) 강풍 예비특보\no 12월 21일 밤(18시~24시) : 제주도', other: y27.result.other });
    const g2 = push([y26], t - M, [y26, y27b], t), of2 = (id) => g2.filter((x) => x.templateId === id).flatMap((x) => x.items.map((i) => i.zones[0])).join();
    ok('목록이 「없음」이 아니면 참고사항이 말한 해역만 「취소」, 글에 없는 해역은 「시간 지남」(AI 해석 전이라도)', of2('prelim_cancel') === N && of2('prelim_lapsed') === '제주도남부앞바다', g2);
    const add = Y0('제12-27호', '2026-12-21 00:00', { t4: '(1) 강풍 예비특보\no 12월 21일 밤(18시~24시) : 제주도', other: '<예비특보 추가 발표 현황>\n(1) 강풍 예비특보\no 12월 21일 밤(18시~24시) : 제주도' });
    ok('취소 말이 없는 참고사항은 영향 없음', push([y26], t - M, [y26, add], t).every((x) => x.templateId === 'prelim_lapsed'));
    // 독립 검토 2026-12-31 재현 셋
    const L = [y33, y34], note = (o) => W('제12-88호', '2026-12-31 11:00', { t2: '(1) 한파주의보 발표 : 제주도(제주도산지)', other: o }), at10 = (x) => names(S.compute([...L, x], at('12:10')));
    ok('육상 강풍 예비의 취소 문장은 바다 예비의 취소가 아니다', at10(note('o 오늘(31일) 오전으로 예고되었던 제주도산지의 강풍 예비특보는 발표 가능성이 낮아져 해제합니다.')) === both);
    ok('해역 이름 없는 풍랑 취소 문장은 취소로 본다', at10(note('o 위 해역의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다.')) === '');
    ok('묶음 이름·강풍과 함께 적힌 취소 문장도 취소', at10(note('o 오늘(31일) 오전으로 예고된 제주도남쪽안쪽먼바다의 풍랑예비특보와 제주도산지의 강풍예비특보는 발표 가능성이 낮아져 해제하나, 물결이 1.5~2.5m로 일겠습니다.')) === '');
    const W1 = '제주도서부앞바다', ys = Y('제12-33호', '2026-12-30 04:00', [AM + `제주도앞바다(${W1})`]), kidNote = note('o 제주도서부앞바다 중 북서연안바다와 남서연안바다의 풍랑 예비특보를 해제하나, 유의하기 바랍니다.');
    ok('「A 중 연안바다」만 취소 → 부모 A 는 시간 지남', names(S.compute([ys, kidNote], at('12:10'))).split(',').includes(W1), names(S.compute([ys, kidNote], at('12:10'))));
    const gap = push(L, at('05:00'), L, at('18:30'));
    ok('통보문을 오래 못 받다 돌아와 창 끝 6시간이 넘었어도 「시간 지남」 · 회색 카드는 없다', gap.length === 1 && gap[0].templateId === 'prelim_lapsed' && !names(S.compute(L, at('18:30'))) && !S.compute(L, at('18:30')).trails[SE], gap);
}
console.log('C. 정식 특보를 거친 예비');
{
    const w = W('제12-90호', '2026-12-31 07:00', { t2: `(1) 풍랑주의보 발표 : ${SE}`, t3: '(1) 풍랑주의보 발표 : 2026년 12월 31일 08시 00분' });
    const off = W('제12-91호', '2026-12-31 12:30', { t2: `(1) 풍랑주의보 해제 : ${SE}`, t3: '(1) 풍랑주의보 해제 : 2026년 12월 31일 13시 00분' });
    ok('특보로 넘어간 예비는 그 특보가 해제된 뒤에도 회색이 아니다', names(S.compute([y33, y34, w, off], at('13:01'))) === SW);
    const old = W('제12-80호', '2026-12-29 07:00', { t2: `(1) 풍랑주의보 발표 : ${SE}`, t3: '(1) 풍랑주의보 발표 : 2026년 12월 29일 08시 00분' });
    ok('앞 특보가 발효 중인 동안 끝난 예비도 회색이 아니다', names(S.compute([old, y33, off], at('13:01'))) === SW, S.compute([old, y33, off], at('13:01')).lapsed);
    const back = W('제12-81호', '2026-12-30 20:00', { t2: `(1) 풍랑주의보 해제 : ${SE}`, t3: '(1) 풍랑주의보 해제 : 2026년 12월 30일 21시 00분' });
    ok('앞 특보가 예고시간 전에 끝났으면 회색', names(S.compute([old, y33, back], at('12:10'))) === both);
}
console.log('D. 딸린 구역 · 예고시간이 다른 해역');
{
    const N = '제주도북부앞바다', y = Y('제12-33호', '2026-12-30 04:00', [AM + `제주도앞바다(${N})`, '12월 31일 오전(09시~12시) : ' + SE]);
    const g = push([y], at('12:09'), [y], at('12:10')), m = g[0] && PH.generateMessage(Object.assign({ showChildZones: true }, g[0]));
    ok('부모와 함께 지난 딸린 구역은 부모 한 줄에 묶인다 · 예고시간이 다르면 줄을 나눈다', g.length === 1 && g[0].items.length === 2 && m.body.split('\n').length === 5 && m.body.includes('ㅇ' + N + '\n   - 예고시간 : 12월 31일 06시~12시') && m.body.includes('ㅇ' + SE + '\n   - 예고시간 : 12월 31일 09시~12시'), m);
    const kid = Y('제12-40호', '2026-12-30 04:00', [AM + '제주도동부앞바다(우도연안바다)'], '02'), gk = push([kid], at('12:09'), [kid], at('12:10'));
    ok('딸린 구역만 지나면 자식 전용 종류 — 끈 사람에게는 빈 글', gk.length === 1 && gk[0].templateId === 'child_prelim_lapsed' && PH.generateMessage(Object.assign({ showChildZones: true }, gk[0])).body.includes('(우도연안바다만)') && PH.generateMessage(gk[0]).title === '', gk);
}
{   // 실자료 2027-01-01 부산 — 예비(31일 18~24시, 부모 이름 = 딸린 구역 포함) 뒤 정식 발표가 일부 딸린 구역을 「제외」(부산 제12-86호)
    const B = (b) => Object.assign(b, { office: '부산청' }), BS = '부산앞바다';
    const yb = B(Y('제12-13호', '2026-12-30 16:10', [NT + `남해동부앞바다(${BS})`])), wb = B(W('제12-86호', '2026-12-31 23:05', { t2: `(1) 풍랑주의보 발표 : 남해동부앞바다(${BS})\n o ${BS}(서부평수구역 제외)`, t3: '(1) 풍랑주의보 발표 : 2027년 01월 01일 01시 00분' }));
    const L = [yb, wb], t = K('2027-01-01 00:10'), r = S.compute(L, t), g = push(L, t - M, L, t);
    ok('발표에서 빠진 서부평수구역만 시간 지남 · 부모와 나머지는 특보 그대로', names(r) === BS + '중서부평수구역' && r.lapsed[names(r)].parent === BS && r.zones[BS].kind === 'formal' && r.zones[BS + '중동부평수구역'].kind === 'formal', [names(r), Object.keys(r.zones)]);
    ok('푸시는 「부산앞바다(서부평수구역만)」', g.length === 1 && g[0].templateId === 'child_prelim_lapsed' && PH.generateMessage(Object.assign({ showChildZones: true }, g[0])).body.startsWith('ㅇ부산앞바다(서부평수구역만)\n   - 예고시간 : 12월 31일 18시~24시'), g);
}

/** 실행기(bulletin_live)를 가짜 시계·보내기로 돌린다. ticks = [[시각, 그때까지의 통보문]…] → 회차별 「종류:글」. restart = 그 번째 회차 앞에서 서버를 다시 켠다 */
async function live(ticks, restart = -1, wipe = false) {
    const fs = require('fs'), file = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'pl_')), 's.json'), out = []; let list = [];
    const make = () => require('../services/bulletin_live').createLive({ file, source: { isBulletin: () => true, get: () => ({}) }, status: S, watch: { bulletins: () => list.map((b) => Object.assign({ seenMs: K(b.result.tmIn.slice(0, 19)) }, b)) }, ai: { enabled: false },
        decide: { active: () => [] }, send: async (g) => { out.push(g.map((x) => x.templateId + ':' + PH.generateMessage(Object.assign({ showChildZones: true }, x)).body).join('|')); return true; }, writeTrees: () => {}, dispatch: async () => {}, log: () => {} });
    let L = make();
    for (const [i, [t, l]] of ticks.entries()) {
        if (i === restart) { if (wipe) { const s = JSON.parse(fs.readFileSync(file)); delete s.lapsed; fs.writeFileSync(file, JSON.stringify(s)); } L = make(); }
        list = l; const r = S.compute(l, t);
        await L.tick({ updatedAt: new Date(t).toISOString(), zones: r.zones, current: r.tree, lapsed: r.lapsed, lapseCancels: r.lapseCancels, listsOkMs: t });
    }
    return out;
}

(async () => {
    console.log('D2. 시간이 지난 뒤 온 해제(사용자 2027-01-01 「시간이 지난 후 없음으로 나온경우 해제로 보고 푸시알림도 나가게 해줘」)');
    {
        // 실자료: 대구 예비(1일 00~06시) → 01-3호(평수구역 제외 발표) → 06:10 시간 지남 → 07:21 자식 줄기 예비 01-1호 「o 없음」
        const D = (b) => Object.assign(b, { office: '대구청' }), P0 = '경북남부앞바다', KP = P0 + '중평수구역', d = (h) => K('2027-01-01 ' + h);
        const yd = D(Y('제12-24호', '2026-12-31 04:06', ['01월 01일 새벽(00시~06시) : 동해남부앞바다(경북남부앞바다, 경북북부앞바다)']));
        const wd = D(W('제01-3호', '2027-01-01 03:02', { t2: '(1) 풍랑주의보 발표 : 동해남부앞바다(경북남부앞바다, 경북북부앞바다)\n o 경북남부앞바다(평수구역 제외)', t3: '(1) 풍랑주의보 발표 : 2027년 01월 01일 05시 00분' }));
        const none = D(Y0('제01-1호', '2027-01-01 07:21', { t4: 'o 없음' }, '02')), A = [yd, wd], B = [yd, wd, none];
        ok('「없음」이 오면 회색이 바로 사라진다', names(S.compute(A, d('07:20'))) === KP && !names(S.compute(B, d('07:22'))));
        const base = [[d('06:09'), A], [d('06:10'), A], [d('07:21'), A]];
        let o = await live([...base, [d('07:22'), B], [d('07:23'), B]]);
        ok('푸시: 06:10 시간 지남 → 07:22 취소 한 번(평수구역만) → 다음 분에는 없음', o[1].startsWith('child_prelim_lapsed:') && !o[2] && o[3] === 'child_prelim_cancel:ㅇ경북남부앞바다(평수구역만)' && !o[4], o);
        o = await live([...base, [d('07:22'), B], [d('07:23'), B]], 3);
        ok('취소가 온 그 회차에 서버를 다시 켜도 한 번 나간다', o[3].startsWith('child_prelim_cancel:') && !o[4], o);
        o = await live([[d('06:09'), A], [d('06:10'), A], [d('07:25'), B], [d('07:30'), B], [d('07:31'), B]], 3, true);
        o = o.slice(3);
        ok('이미 「없음」을 받은 뒤 새 코드로 켜면 그 취소는 보내지 않는다(이번 경북남부 건)', o.every((x) => !x), o);
        o = await live([...base, [d('12:30'), A], [d('12:31'), [...A, D(Y0('제01-1호', '2027-01-01 12:30', { t4: 'o 없음' }, '02'))]]]);
        ok('회색이 사라진(6시간) 뒤에 온 「없음」은 알리지 않는다', !o[4], o);
        const rest = D(Y('제01-1호', '2027-01-01 07:21', ['01월 02일 새벽(00시~06시) : 동해남부북쪽안쪽먼바다']));
        ok('다른 예비가 적힌 새 목록은 해제가 아니다 — 회색 그대로', names(S.compute([...A, rest], d('07:22'))) === KP);
        const L = [y33, y34], kidNone = Y0('제12-36호', '2026-12-31 12:30', { t4: 'o 없음' }, '02'), allNone = Y0('제12-36호', '2026-12-31 12:30', { t4: 'o 없음' });
        ok('자식 줄기의 「없음」은 큰 해역의 회색을 지우지 않는다 · 일반 줄기의 「없음」은 지운다', names(S.compute([...L, kidNone], at('12:31'))) === both && !names(S.compute([...L, allNone], at('12:31'))));
        o = await live([[at('12:09'), [y33]], [at('12:10'), [y33]], [at('12:31'), [y33, allNone]], [at('12:32'), [y33, allNone]]]);
        ok('큰 해역도 시간 지남 → 취소 한 통', o[1].startsWith('prelim_lapsed:') && /^prelim_cancel:ㅇ제주도남(동|서)쪽안쪽먼바다, 제주도남(동|서)쪽안쪽먼바다$/.test(o[2]) && !o[3], o);
        const off = W('제12-95호', '2026-12-31 13:00', { t1: '풍랑예비특보 해제', t2: `${SE}, ${SW}`, t3: '(1) 풍랑예비특보 해제 : 2026년 12월 31일 13시 00분' });
        o = await live([[at('12:09'), L], [at('12:10'), L], [at('13:01'), [...L, off]]]);
        ok('시간 지남 뒤 온 해제 통보문도 취소 푸시', /^prelim_cancel:/.test(o[2]), o);
        o = await live([[at('12:09'), L], [at('12:10'), L], [at('12:27'), [...L, w93]]]);
        ok('시간 지남 뒤 정식 발표 → 「취소」는 나가지 않는다', !/cancel/.test(o[2]) && o[2], o);
        // 독립 검토 2027-01-01 재현 넷
        const W1 = '제주도서부앞바다', kids = Y('제12-40호', '2026-12-30 04:00', [AM + `제주도앞바다(${W1})`]);
        const one = W('제12-88호', '2026-12-31 13:00', { t2: '(1) 한파주의보 발표 : 제주도(제주도산지)', other: 'o 제주도서부앞바다 중 북서연안바다의 풍랑 예비특보는 해제하나, 유의하기 바랍니다.' });
        o = await live([[at('12:09'), [kids]], [at('12:10'), [kids]], [at('13:01'), [kids, one]]]);
        ok('참고사항 글만으로는 취소 푸시를 내지 않는다(말하지 않은 연안바다까지 나가던 것)', !o[2], o);
        const yk = D(Y('제12-24호', '2026-12-31 04:06', ['01월 01일 오전(06시~12시) : 동해남부앞바다(경북남부앞바다)'])), wk = D(W('제01-3호', '2027-01-01 07:00', { t2: '(1) 풍랑주의보 발표 : 경북남부앞바다(평수구역)', t3: '(1) 풍랑주의보 발표 : 2027년 01월 01일 08시 00분' }, '02')), n13 = D(Y0('제01-1호', '2027-01-01 13:00', { t4: 'o 없음' }));
        o = await live([[d('12:09'), [yk, wk]], [d('12:10'), [yk, wk]], [d('13:01'), [yk, wk, n13]], [d('13:02'), [yk, wk, n13]]]);
        ok('평수구역만 특보인 큰 해역도 제 예비의 취소가 나간다(부모 한 줄 · 한 번)', /(^|\|)prelim_cancel:ㅇ경북남부앞바다/.test(o[2]) && !/child_prelim_cancel/.test(o[2]) && !o[3], o);
        const f1 = D(W('제01-4호', '2027-01-01 12:20', { t2: '(1) 풍랑주의보 발표 : 동해남부앞바다(경북남부앞바다)', t3: '(1) 풍랑주의보 발표 : 2027년 01월 01일 12시 30분' })), f2 = D(W('제01-5호', '2027-01-01 12:50', { t2: '(1) 풍랑주의보 해제 : 동해남부앞바다(경북남부앞바다)', t3: '(1) 풍랑주의보 해제 : 2027년 01월 01일 13시 00분' }));
        o = await live([[d('12:09'), [yk]], [d('12:10'), [yk]], [d('13:01'), [yk, f1, f2, n13]]]);
        ok('끊긴 사이 정식 특보로 넘어갔다 끝난 예비는 「예비특보 취소」로 알리지 않는다', !/cancel/.test(o[2]), o);
        const Lc = [y33], cand = [{ 종류: '예비취소', zones: [SE], office: '제주청', ho: '제12-35호', inMs: at('12:40') }];
        ok('AI 후보는 회색만 지우고 푸시 근거가 아니다(깜빡여도 푸시가 되풀이되지 않는다)', !S.compute(Lc, at('12:41'), cand).lapsed[SE] && !S.compute(Lc, at('12:41'), cand).lapseCancels[SE]);
        // Fable 독립 검토 셋(2027-01-01) 재현
        const mid = Y('제12-35호', '2026-12-31 12:30', [NT + '제주도앞바다(제주도북부앞바다)']), late17 = Y0('제12-36호', '2026-12-31 17:00', { t4: 'o 없음' });
        o = await live([[at('12:09'), [y33]], [at('12:10'), [y33]], [at('12:31'), [y33, mid]], [at('17:01'), [y33, mid, late17]]]);
        ok('사이에 다른 예비 목록이 한 번 나온 뒤의 「없음」은 앞서 지난 해역의 취소가 아니다(북부앞바다만 취소)', o[3] === 'prelim_cancel:ㅇ제주도북부앞바다' && names(S.compute([y33, mid, late17], at('17:01'))) === both, o);
        const ygen = D(Y('제12-24호', '2026-12-31 04:06', ['01월 01일 새벽(00시~06시) : 동해남부앞바다(경북남부앞바다)']));
        o = await live([[d('06:09'), [ygen]], [d('06:10'), [ygen]], [d('07:22'), [ygen, none]]]);
        ok('큰 해역이 아직 회색이면 자식 줄기의 「없음」으로 딸린 구역만 취소하지 않는다', !o[2] && names(S.compute([ygen, none], d('07:22'))).split(',').length === 3, o);
        const pf = D(W('제12-99호', '2026-12-31 20:00', { t2: '(1) 풍랑주의보 발표 : 동해남부앞바다(경북남부앞바다)\n o 경북남부앞바다(평수구역 제외)', t3: '(1) 풍랑주의보 발표 : 2026년 12월 31일 21시 00분' }));
        const ykid = D(Y('제01-1호', '2027-01-01 00:10', ['01월 01일 오전(06시~12시) : 경북남부앞바다(평수구역)'], '02')), yfar = D(Y('제01-2호', '2027-01-01 00:20', ['01월 01일 오전(06시~12시) : 동해남부북쪽안쪽먼바다'])), nR = D(Y0('제01-3호', '2027-01-01 13:00', { t4: 'o 없음' }));
        o = await live([[d('12:09'), [pf, ykid, yfar]], [d('12:10'), [pf, ykid, yfar]], [d('13:01'), [pf, ykid, yfar, nR]]]);
        ok('일반 줄기의 「없음」은 자식 줄기가 따로 낸 딸린 구역 예비를 취소하지 않는다(먼바다만 취소)', o[2] === 'prelim_cancel:ㅇ동해남부북쪽안쪽먼바다' && names(S.compute([pf, ykid, yfar, nR], d('13:01'))) === KP, [o, names(S.compute([pf, ykid, yfar, nR], d('13:01')))]);
        const fixed = D(Y('제01-1호', '2027-01-01 07:21', ['01월 02일 새벽(00시~06시) : 동해남부북쪽안쪽먼바다'], '02')), none2 = D(Y0('제01-2호', '2027-01-01 09:00', { t4: 'o 없음' }, '02'));
        o = await live([...base, [d('07:22'), B], [d('08:00'), [yd, wd, fixed]], [d('09:01'), [yd, wd, fixed, none2]]]);
        ok('「없음」 통보문이 고쳐졌다가 다시 「없음」이 와도 취소는 한 번', o.filter((x) => /cancel:ㅇ경북남부앞바다/.test(x)).length === 1, o);
        o = await live([[d('06:09'), A], [d('06:10'), A], [d('07:25'), B], [d('08:00'), [yd, wd, fixed]], [d('09:01'), [yd, wd, fixed, none2]]], 3, true);
        ok('이번 경북남부 건: 새 코드로 켠 뒤 그 통보문이 고쳐지고 「없음」이 다시 와도 보내지 않는다', o.slice(3).every((x) => !/경북남부앞바다/.test(x)), o);
        const r0 = S.compute([y33], at('12:10'), [], [{ id: 'd1', action: '예비취소', office: '제주청', at: at('12:10') - 1, units: [SE] }]);
        ok('관리자 취소는 회색만 지우고 푸시 근거가 아니다', !r0.lapsed[SE] && !r0.lapseCancels[SE] && !!r0.lapsed[SW], [r0.lapsed, r0.lapseCancels]);
    }
    console.log('E. 화면 — 회색 카드(Chromium)');
    const express = require('express'), { chromium } = require('playwright'), root = path.join(__dirname, '..', '..');
    let browser, server;
    try {
        const A = (lv) => ({ wrnTp: '풍랑', wrnTpNm: '풍랑', wrnLvl: lv, wrnLvlNm: lv, tmFc: '2026년 01월 01일 01시 00분', tmEf: '2026년 01월 01일 03시 00분', tmYn: '', tmCc: '', clrNtcTm: '', source: 'BULLETIN' });
        const TREE = { 남해: { 남해동부앞바다: { 부산앞바다: { current: A('주의보'), upcoming: null, history: [], children: { 부산앞바다중동부평수구역: A('주의보') } } } }, 제주도: { 제주도먼바다: { 제주도남동쪽바깥먼바다: { current: A('주의보'), upcoming: null, history: [], children: {} } } } };
        const g = (zone, exp) => ({ zone, type: '풍랑', tmFc: '2026년 12월 30일 04시 00분', tmEf: '2026년 12월 31일 오전(06시~12시)', expMs: Date.now() + exp });
        const app = express();
        app.get('/api/weather-alerts', (q, r) => r.json({ updatedAt: new Date().toISOString(), previous: TREE, current: TREE }));
        app.get('/api/zone-escalations', (q, r) => r.json({ at: Date.now(), items: {}, lapsed: [g(SE, 3600e3), g('제주도남동쪽바깥먼바다', 3600e3), g(SW, -1000), g('동해중부바깥먼바다', 3600e3), g('강원북부앞바다', 3600e3)],
            lapsedKids: [g('부산앞바다중서부평수구역', 3600e3), g('부산앞바다중동부평수구역', 3600e3), g('부산앞바다중연안바다', -1000)] }));
        app.get('/api/warn-zones', (q, r) => r.sendFile(path.join(root, 'client/assets/warn_zones.geojson')));          // F 지도 — 실제 구역 모양
        app.get('/api/warn-zones-sub', (q, r) => r.sendFile(path.join(root, 'client/assets/warn_zones_sub.geojson')));
        app.get('/', (q, r) => r.sendFile(path.join(root, 'client/index2.html')));
        app.use(express.static(path.join(root, 'client')));
        app.use('/api', (q, r) => r.status(404).json({ ok: false }));
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port, exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
        browser = await chromium.launch(Object.assign({ headless: true }, exe ? { executablePath: exe } : {}));
        const page = await (await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, timezoneId: 'Asia/Seoul' })).newPage();
        await page.route('**/*', (r) => r.request().url().startsWith(base) ? r.continue() : r.abort());
        await page.goto(base + '/?tab=weather-alert-section');
        await page.waitForFunction(() => document.querySelectorAll('#jeju-sea-list .alert-card').length >= 2, null, { timeout: 30000 });
        const v = await page.evaluate(() => ({
            jeju: [...document.querySelectorAll('#jeju-sea-list .alert-card')].map((c) => c.dataset.zone + (c.classList.contains('prelim-lapsed') ? ':회색' : '')),
            jejuN: document.getElementById('jeju-count').textContent, eastN: document.getElementById('east-count').textContent,
            eastShown: document.getElementById('east-sea-list').parentElement.style.display !== 'none', westShown: document.getElementById('west-sea-list').parentElement.style.display !== 'none',
            head: document.querySelector('#main-accordion-header .header-status').textContent,
        }));
        ok('특보 카드 다음에 회색 카드 · 특보가 있는 해역과 6시간이 지난 해역은 회색으로 안 나온다', v.jeju.join() === '제주도남동쪽바깥먼바다,' + SE + ':회색', v);
        ok('개수에는 넣지 않는다(제주 1개 해역 · 발효 2건)', v.jejuN === '1개 해역' && v.head.replace(/\s/g, '') === '발효2건', v);
        ok('회색만 있는 바다도 보인다(회색 뱃지) · 아무것도 없는 바다는 숨긴다', v.eastShown && v.eastN === '예고시간 지남 2' && !v.westShown, v);
        await page.evaluate((z) => document.querySelector(`.alert-card[data-zone="${z}"]`).click(), SE);
        const d = await page.evaluate((z) => { const x = document.querySelector(`.alert-card[data-zone="${z}"] .alert-details`); return { hidden: x.classList.contains('hidden'), t: x.textContent }; }, SE);
        ok('누르면 예고시간과 안내가 펼쳐진다', !d.hidden && /06시~12시/.test(d.t) && d.t.includes('취소한 것은 아니며'), d);
        if (process.env.SHOT) { await page.evaluate(() => { const s = document.getElementById('jeju-sea-list').parentElement; if (!s.classList.contains('open')) s.querySelector('.sea-header').click(); }); await page.waitForTimeout(900); await page.locator('#jeju-sea-list').locator('..').screenshot({ path: process.env.SHOT }); }
        const kd = await page.evaluate(() => { const c = document.querySelector('.alert-card[data-zone="부산앞바다"]'); c.click(); const it = [...c.querySelectorAll('.coastal-item')], k = c.querySelector('.kid-lapsed'); k.click();
            return { rows: it.map((x) => x.querySelector('span').textContent + ':' + x.querySelectorAll('span')[1].textContent), open: k.querySelector('.coastal-detail-box').style.display, t: k.textContent, card: !c.querySelector('.alert-details').classList.contains('hidden') }; });
        ok('큰 해역 카드 안: 지난 평수구역만 회색 「시간 지남」 · 특보가 있는 구역과 6시간이 지난 구역은 종전대로', kd.rows.slice().sort().join() === ['서부평수구역:시간 지남', '연안바다:특보 없음'].concat(kd.rows.filter((x) => x.startsWith('동부'))).sort().join() && /^동부평수구역:.*풍랑 주의보/.test(kd.rows.find((x) => x.startsWith('동부'))), kd);
        ok('그 줄을 누르면 예고시간이 펼쳐지고 카드는 접히지 않는다', kd.open === 'block' && /06시~12시/.test(kd.t) && kd.card, kd);
        if (process.env.SHOT) { await page.evaluate(() => { const s = document.getElementById('south-sea-list').parentElement; if (!s.classList.contains('open')) s.querySelector('.sea-header').click(); const h = s.querySelector('.sub-region-header'); if (h) h.click(); }); await page.waitForTimeout(1200); await page.locator('.alert-card[data-zone="부산앞바다"]').screenshot({ path: process.env.SHOT.replace('.png', '_kid.png') }); }
        // F. 해양종합정보 지도 「특보 현황」 — 회색 칠 · 범례 · 눌렀을 때(사용자 2027-01-01 시안 확인 「반양하자」)
        console.log('F. 지도 — 회색 「시간 지남」(Chromium)');
        await page.evaluate(() => [...document.querySelectorAll('.tab-btn')].find((e) => /해양종합정보/.test(e.textContent)).click());
        await page.waitForFunction(() => window.OceanWarnZone && window.OceanWarnActive && typeof window.getOceanMap === 'function' && window.getOceanMap(), null, { timeout: 30000 });
        const m = await page.evaluate(async () => {
            const Z = window.OceanWarnZone, A = window.OceanWarnActive, wait = (ms) => new Promise((r) => setTimeout(r, ms));
            document.querySelector('#ocean-warn-zone-toggle-btn').click();                       // 구역 모양은 이 버튼을 처음 켤 때 받는다
            for (let i = 0; i < 100 && !Z.isLoaded(); i++) await wait(200);
            if (!A.isActive()) A._activate(); await wait(600);
            const sub = (n) => Z.getSubSource().getFeatures().find((f) => Z.getSubFullName(f) === n), main = (n) => Z.getMainSource().getFeatures().find((f) => Z.getMainZoneName(f) === n);
            const fillOf = (st) => { const a = [].concat(st || []), f = a.map((x) => x.getFill && x.getFill()).filter(Boolean)[0]; return f ? String(f.getColor()) : ''; };
            const GRAY = 'rgba(100,116,139,0.50)', g = (f, k, fn) => fillOf((fn || A._styler)(f, k)) === GRAY;
            const out = { active: A.isActive(),
                kidGray: g(sub('부산앞바다중서부평수구역'), 'sub'), kidAlert: g(sub('부산앞바다중동부평수구역'), 'sub'), kidExpired: g(sub('부산앞바다중연안바다'), 'sub'),
                mainGray: g(main('강원북부앞바다'), 'main'), mainAlert: g(main('제주도남동쪽바깥먼바다'), 'main'), mainExpired: g(main('제주도남서쪽안쪽먼바다'), 'main'), mainNone: g(main('울산앞바다'), 'main'),
                pc: g(sub('부산앞바다중서부평수구역'), 'sub', A._styleAlways) || g(main('강원북부앞바다'), 'main', A._styleAlways),
                legend: document.getElementById('ocean-warn-active-legend').textContent, legendShown: document.getElementById('ocean-warn-active-legend').style.display !== 'none' };
            // 누름 — 서부평수구역 안쪽 점으로 지도를 옮기고 그 자리를 누른다
            const map = window.getOceanMap(), f = sub('부산앞바다중서부평수구역'), c = f.getGeometry().getInteriorPoints ? f.getGeometry().getInteriorPoints().getFirstCoordinate() : f.getGeometry().getInteriorPoint().getCoordinates();
            map.getView().setCenter(c); map.getView().setZoom(11); map.renderSync(); await wait(900);
            out.handled = A.tryHandleClick(map, { pixel: map.getPixelFromCoordinate(c), coordinate: c }); await wait(1100);
            const box = document.querySelector('.warn-active-box');
            out.box = box ? box.textContent : ''; out.pop = !!box && box.classList.contains('warn-om-pop'); out.sel = A._state.selectedSubName;
            out.selStroke = [].concat(A._styler(f, 'sub')).map((x) => x.getStroke() && String(x.getStroke().getColor())).filter(Boolean)[0];
            box && box.querySelector('.warn-active-box-close').click(); out.closed = !document.querySelector('.warn-active-box') && !A._state.selectedSubName;
            // 회색만 있는 날 · 아무것도 없는 날
            const keepA = window.appState.alerts, keepC = window.appState.coastalAlerts;
            window.appState.alerts = []; window.appState.coastalAlerts = {}; A._buildActiveMap(); A._renderLegend();
            out.onlyLapsed = A._hasAnyColorableActive(); out.onlyLegend = document.getElementById('ocean-warn-active-legend').textContent;
            window.setLapsedPrelims([], []); out.nothing = A._hasAnyColorableActive(); A.onLapsedChanged(); out.offWhenNothing = !A.isActive();
            window.appState.alerts = keepA; window.appState.coastalAlerts = keepC; A._buildActiveMap();
            return out;
        });
        ok('지도: 시간이 지난 평수구역·큰 해역만 회색 — 특보가 있는 곳·6시간이 지난 곳·아무 일 없는 곳은 종전대로', m.active && m.kidGray && m.mainGray && !m.kidAlert && !m.kidExpired && !m.mainAlert && !m.mainExpired && !m.mainNone, m);
        ok('PC 특보 지도(_styleAlways)는 종전 그대로 — 회색을 칠하지 않는다', m.pc === false, m.pc);
        ok('범례에 「예비특보 시간 지남」 한 줄', m.legendShown && m.legend.includes('풍랑') && m.legend.includes('예비특보 시간 지남'), m.legend);
        ok('회색 구역을 누르면 가운데 팝업: 이름 · 시간 지남 · 예고시간 · 안내 글 · 노란 테두리', m.handled === true && m.pop && m.box.includes('부산앞바다중서부평수구역') && m.box.includes('풍랑 예비특보 시간 지남') && /06시~12시/.test(m.box) && m.box.includes('취소한 것은 아니며') && m.sel === '부산앞바다중서부평수구역' && /255, 200, 80/.test(m.selStroke), m);
        ok('닫으면 팝업과 노란 테두리가 풀린다', m.closed, m);
        ok('회색만 있는 날에도 특보 버튼을 켤 수 있고 범례는 그 한 줄만 · 회색도 없어지면 색칠이 꺼진다', m.onlyLapsed === true && m.onlyLegend.trim() === '예비특보 시간 지남' && m.nothing === false && m.offWhenNothing, m);
        if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '_map.png') });
        await page.evaluate(() => [...document.querySelectorAll('.tab-btn')].find((e) => /특보정보/.test(e.textContent)).click());
        await page.evaluate(() => { window.setLapsedPrelims([]); renderApp(); });
        ok('목록이 비면 회색 카드도 사라진다', await page.evaluate(() => !document.querySelector('.prelim-lapsed') && document.getElementById('east-sea-list').parentElement.style.display === 'none'));
        // PC 특보현황
        const pc = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Seoul' })).newPage(), errs = [];
        pc.on('pageerror', (e) => errs.push(e.message));
        await pc.route('**/*', (r) => r.request().url().startsWith(base) ? r.continue() : r.abort());
        await pc.addInitScript(() => { const s = document.createElement('style'); s.textContent = '#sgt-root{display:none!important}'; document.addEventListener('DOMContentLoaded', () => document.head.appendChild(s)); });
        await pc.goto(base + '/'); await pc.waitForSelector('#pcx-rail .pcx-rail-btn[data-rail="warn"]', { timeout: 30000 });
        await pc.evaluate(() => document.querySelector('#pcx-rail .pcx-rail-btn[data-rail="warn"]').click());
        await pc.waitForSelector('#pcx-warn .pcx-cell.lapsed', { timeout: 20000 });
        const w = await pc.evaluate((z) => { document.querySelector('#pcx-warn-only').click(); const rows = [...document.querySelectorAll('#pcx-warn .pcx-row')]; rows.find((r) => r.dataset.zone === z).click();
            return { rows: rows.length, only: [...document.querySelectorAll('#pcx-warn .pcx-row')].map((r) => r.dataset.zone + (r.querySelector('.pcx-cell.lapsed') ? ':회색' : '')).sort().join(), row: document.querySelector(`#pcx-warn .pcx-row[data-zone="${z}"]`).textContent, k: document.querySelector('#pcx-warn [data-kgrps]').textContent, insp: document.querySelector('#pcx-warn [data-insp-panel]').textContent }; }, SE);
        ok('PC 특보현황: 특보가 없는 해역만 회색 「시간 지남」 · 「특보 해역만」에도 남는다', w.only === ['강원북부앞바다:회색', '동해중부바깥먼바다:회색', '부산앞바다', '제주도남동쪽바깥먼바다', SE + ':회색'].sort().join() && w.row.includes('06시~12시'), w);
        ok('PC: 건수에는 넣지 않고(주의보 2) 상세 칸에 예고시간과 안내', /^풍랑2주의보$/.test(w.k.replace(/\s/g, '')) && /06시~12시/.test(w.insp) && w.insp.includes('취소한 것은 아니며') && !errs.length, [w.k, w.insp.slice(0, 200), errs]);
        const pk = await pc.evaluate(() => { document.querySelector('#pcx-warn .pcx-row[data-zone="부산앞바다"]').click(); const q = () => document.querySelector('#pcx-warn [data-sub="부산앞바다중서부평수구역"]'); q().click(); const c = q(); return { b: c.textContent, box: c.parentElement.textContent }; });
        ok('PC 상세 칸의 평수구역 줄도 회색 「시간 지남」', /시간 지남/.test(pk.b) && /06시~12시/.test(pk.box) && !errs.length, [pk, errs]);
        if (process.env.SHOT) await pc.screenshot({ path: process.env.SHOT.replace('.png', '_pc.png') });
    } catch (e) { ok('화면 검사 실행', false, String((e && e.stack) || e)); }
    finally { if (browser) await browser.close(); if (server) server.close(); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
