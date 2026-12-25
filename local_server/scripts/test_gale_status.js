'use strict';
// ============================================================================
// 강풍특보 상태 계산 검증 — node local_server/scripts/test_gale_status.js
//   services/gale_status.js 가 통보문에서 육상 구역별 강풍 주의보·경보를 옳게 가려내는지 고정한다.
//   ① 지어낸 통보문으로 규칙 하나씩(발표·발효 전·변경·해제 시각·연장·제외·옛 이름·첫 통보문·모르는 이름)
//   ② 실제 통보문 2년치 되돌려 보기 — 운영처럼 「최근 13일치만 들고」 계산한 결과가 그 순간 통보문의 발효 중 칸(t6)과 같은가
//   기준일은 전부 지난 날짜다(시각에 기대는 시험 금지 — CLAUDE.md).
//   [연계] services/gale_status.js · analysis/bulletin_survey/gale_survey.js · raw_2024·raw·raw_gale
// ============================================================================
const path = require('path');
const S = require(path.join(__dirname, '..', 'services', 'gale_status.js'));
const G = require(path.join(__dirname, '..', 'analysis', 'bulletin_survey', 'gale_survey.js'));

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✅', name); } else { fail++; console.log('  ❌ FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); } };
const ms = (s) => Date.parse(s.replace(' ', 'T') + ':00+09:00');
const kor = (s) => { const m = s.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/); return `${m[1]}년 ${m[2]}월 ${m[3]}일 ${m[4]}시 ${m[5]}분`; };
const id = (head, name) => G.TABLE.find((z) => z.leaf && z.head === head && z.n === name).id;
let seq = 0;
/** 지어낸 특보 통보문. items = [['주의보 발표', '제주도(추자도)', '2026-10-01 12:00', '2일 오전(06시~12시)'], …], t6 = 발효 중 칸 글 */
const B = (stn, at, items, t6 = '') => ({ stn, office: stn, rpt: '6', result: { t1Title: `제10-${++seq}호`, tmFc: at + ':00.0', tmIn: at + ':00.0',
    t2: items.map((x, i) => `(${i + 1}) 강풍${x[0]} : ${x[1]}`).join('<br>'), t3: items.map((x, i) => x[2] ? `(${i + 1}) 강풍${x[0]} : ${kor(x[2])}` : '').filter(Boolean).join('<br>'),
    t4: items.map((x, i) => x[3] ? `(${i + 1}) 강풍${x[0]}<br>o 해제 예고: ${x[3]}` : '').filter(Boolean).join('<br>'), t6 } });
const CHUJA = id('제주도', '추자도'), YEOSU = id('전남광주', '여수'), ULL = G.TABLE.find((z) => z.leaf && /울릉/.test(z.n)).id;
const at = (list, when) => S.compute(list, ms(when));

console.log('\n[T1] 발표 — 발효 시각 전에는 「발효 전」, 지나면 발효 중');
const a1 = [B('184', '2026-10-01 10:00', [['주의보 발표', '제주도(추자도)', '2026-10-01 12:00', '2일 오전(06시~12시)']])];
ok('발효 전: upcoming', at(a1, '2026-10-01 11:00').zones[CHUJA].upcoming === true && at(a1, '2026-10-01 11:00').zones[CHUJA].level === '주의보');
ok('발효 뒤: 발효 중 + 해제 예고 글', at(a1, '2026-10-01 12:30').zones[CHUJA].upcoming === false && at(a1, '2026-10-01 12:30').zones[CHUJA].clr === '2일 오전(06시~12시)');
ok('적힌 구역만(제주도의 다른 구역은 없음)', Object.keys(at(a1, '2026-10-01 12:30').zones).length === 1);
ok('고른 82곳 표시(selected)', at(a1, '2026-10-01 12:30').zones[CHUJA].selected === S.SELECTED.has(CHUJA));

console.log('\n[T2] 변경 — 발효 중 주의보 위에 발효 전 경보: 지금 것은 두고 다음으로');
const a2 = a1.concat([B('184', '2026-10-01 14:00', [['경보 변경', '제주도(추자도)', '2026-10-01 16:00', '2일 오전(06시~12시)']])]);
{ const z = at(a2, '2026-10-01 15:00').zones[CHUJA]; ok('15시: 주의보 발효 중 + 다음 = 경보', z.level === '주의보' && !z.upcoming && z.next && z.next.level === '경보' && z.next.efMs === ms('2026-10-01 16:00'), z); }
{ const z = at(a2, '2026-10-01 16:30').zones[CHUJA]; ok('16시 뒤: 경보 발효 중', z.level === '경보' && !z.upcoming && !z.next, z); }

console.log('\n[T3] 해제 — 해제 시각이 되어야 지운다 · 발효 전 해제는 바로 뺀다');
const a3 = a2.concat([B('184', '2026-10-02 05:00', [['경보 해제', '제주도(추자도)', '2026-10-02 07:00']])]);
{ const z = at(a3, '2026-10-02 06:00').zones[CHUJA]; ok('해제 시각 전: 경보 그대로 + relMs', z && z.level === '경보' && z.relMs === ms('2026-10-02 07:00'), z); }
ok('해제 시각 뒤: 없음', !at(a3, '2026-10-02 07:00').zones[CHUJA]);
const a3b = [B('184', '2026-10-01 10:00', [['주의보 발표', '제주도(추자도)', '2026-10-01 15:00']]), B('184', '2026-10-01 11:00', [['주의보 해제', '제주도(추자도)', '2026-10-01 13:00']])];
ok('발효(15시) 전에 해제(13시) → 바로 없음', !at(a3b, '2026-10-01 11:30').zones[CHUJA]);
const a3c = a3.concat([B('184', '2026-10-02 06:00', [['주의보 발표', '제주도(추자도)', '2026-10-02 09:00']])]);
{ const z = at(a3c, '2026-10-02 06:30').zones[CHUJA]; ok('해제 예정(07시) + 재발표(09시): 지금 경보, 다음 주의보', z && z.level === '경보' && z.next && z.next.level === '주의보', z); }
{ const z = at(a3c, '2026-10-02 08:00').zones[CHUJA]; ok('해제 뒤 재발표가 이어받음(발효 전)', z && z.level === '주의보' && z.upcoming, z); }

console.log('\n[T4] 연장 — 해제 예고만 바꾸고, 앞선 해제도 물린다');
const a4 = a1.concat([B('184', '2026-10-02 05:00', [['주의보 해제', '제주도(추자도)', '2026-10-02 07:00']]), B('184', '2026-10-02 06:00', [['주의보 연장', '제주도(추자도)', '', '2일 밤(18시~24시)']])]);
{ const z = at(a4, '2026-10-02 08:00').zones[CHUJA]; ok('연장 뒤: 해제 시각이 지나도 남고 해제 예고가 바뀜', z && z.level === '주의보' && !z.relMs && z.clr === '2일 밤(18시~24시)', z); }
{ const l = a1.concat([B('184', '2026-10-02 05:00', [['주의보 해제', '제주도(추자도)', '2026-10-02 07:00']]), B('184', '2026-10-02 09:00', [['주의보 연장', '제주도(추자도)', '', '2일 밤(18시~24시)']])]);
  ok('해제 시각이 지난 뒤에 온 연장은 끝난 특보를 되살리지 않는다', !at(l, '2026-10-02 10:00').zones[CHUJA]); }

console.log('\n[T5] 구역 말 — 시·도만 · 제외 · 이름 안의 괄호 · 옛 이름 · 전남광주통합시');
const jeju = G.TABLE.filter((z) => z.leaf && z.head === '제주도').map((z) => z.id);
{ const r = at([B('184', '2026-10-01 10:00', [['주의보 발표', '제주도', '2026-10-01 10:00']])], '2026-10-01 11:00'); ok('「제주도」 = 제주도 구역 전부', jeju.every((i) => r.zones[i]) && Object.keys(r.zones).length === jeju.length, Object.keys(r.zones).length); }
{ const r = at([B('184', '2026-10-01 10:00', [['주의보 발표', '제주도(추자도, 제주시서부 제외)', '2026-10-01 10:00']])], '2026-10-01 11:00'); ok('「제주도(가, 나 제외)」 = 둘 뺀 나머지', !r.zones[CHUJA] && Object.keys(r.zones).length === jeju.length - 2, Object.keys(r.zones).length); }
{ const r = at([B('156', '2026-11-28 10:00', [['주의보 발표', '전남광주통합시(여수, 신안(흑산면 제외), 흑산도.홍도)', '2026-11-28 10:00']])], '2026-11-28 11:00'); ok('「전남광주통합시(여수, 신안(흑산면 제외), 흑산도.홍도)」 = 3곳', r.zones[YEOSU] && Object.keys(r.zones).length === 3 && !r.unknown.length, Object.values(r.zones).map((z) => z.name)); }
{ const r = at([B('156', '2026-03-01 10:00', [['주의보 발표', '전라남도(여수)', '2026-03-01 10:00']])], '2026-03-01 11:00'); ok('옛 머리말 「전라남도」도 같은 구역', !!r.zones[YEOSU] && !r.unknown.length); }
{ const r = at([B('105', '2026-03-01 10:00', [['주의보 발표', '강원도(강원북부산지)', '2026-03-01 10:00']])], '2026-03-01 11:00'); ok('옛 이름 「강원북부산지」 = 산지 5곳', Object.keys(r.zones).length === 5 && !r.unknown.length, Object.values(r.zones).map((z) => z.name)); }
{ const r = at([B('143', '2026-10-01 10:00', [['경보 변경', '울릉도.독도', '2026-10-01 10:00']])], '2026-10-01 11:00'); ok('시·도 자리에 혼자 오는 「울릉도.독도」', r.zones[ULL] && r.zones[ULL].level === '경보'); }
{ const r = at([B('184', '2026-10-01 10:00', [['주의보 발표', '제주도(추자도, 없는구역)', '2026-10-01 10:00']])], '2026-10-01 11:00'); ok('모르는 이름은 unknown 에 적는다(조용히 넘기지 않는다) · 아는 구역은 그대로', r.unknown.length === 1 && /없는구역/.test(r.unknown[0].word) && !!r.zones[CHUJA], r.unknown); }

console.log('\n[T6] 첫 통보문 — 발효 중 칸으로 시작 · 같은 호는 마지막 판 · 관서끼리 섞이지 않는다 · 강풍 아닌 줄은 읽지 않는다');
{ const r = at([B('184', '2026-10-01 10:00', [], 'o 강풍주의보 : 제주도(추자도)<br>o 풍랑주의보 : 제주도앞바다')], '2026-10-01 11:00'); ok('발효 중 칸의 강풍만 잡는다', r.zones[CHUJA] && Object.keys(r.zones).length === 1 && r.zones[CHUJA].efMs === 0); }
{ const b1 = B('184', '2026-10-01 10:00', [['주의보 해제', '제주도(추자도)', '2026-10-01 13:00']], ''); ok('첫 통보문이 해제(해제 시각 전) → 그 시각까지 둔다', !!at([b1], '2026-10-01 12:00').zones[CHUJA] && !at([b1], '2026-10-01 13:00').zones[CHUJA]); }
{ const x = B('184', '2026-10-01 10:00', [['주의보 발표', '제주도(추자도)', '2026-10-01 10:00']]); const y = JSON.parse(JSON.stringify(x)); y.result.tmIn = '2026-10-01 10:05:00.0'; y.result.t2 = '(1) 강풍경보 발표 : 제주도(추자도)';
  ok('같은 호를 고쳐 다시 낸 판 = 마지막 판만', at([x, y], '2026-10-01 11:00').zones[CHUJA].level === '경보'); }
{ const r = at([B('184', '2026-10-01 10:00', [['주의보 발표', '제주도(추자도)', '2026-10-01 10:00']]), B('156', '2026-10-01 10:30', [], 'o 강풍경보 : 전남광주통합시(여수)')], '2026-10-01 11:00'); ok('다른 관서의 첫 통보문이 남의 구역을 지우지 않는다', r.zones[CHUJA] && r.zones[YEOSU] && r.zones[YEOSU].level === '경보'); }
{ const b = B('184', '2026-10-01 10:00', []); b.result.t2 = '(1) 풍랑주의보 발표 : 제주도앞바다<br>(2) 강풍주의보 발표 : 제주도(추자도)'; b.result.t3 = '(1) 풍랑주의보 발표 : 2026년 10월 01일 11시 00분<br>(2) 강풍주의보 발표 : 2026년 10월 01일 12시 00분';
  const z = at([b], '2026-10-01 10:30').zones; ok('풍랑과 섞인 통보문: 강풍 항목 번호의 시각을 쓴다', z[CHUJA] && z[CHUJA].efMs === ms('2026-10-01 12:00') && Object.keys(z).length === 1, z); }
{ const b = B('184', '2026-10-01 10:00', [['주의보 발표', '제주도(추자도)', '2026-10-01 10:00']]); b.rpt = '7'; ok('예비특보 통보문(rpt 7)은 읽지 않는다', !Object.keys(at([b], '2026-10-01 11:00').zones).length); }

{
    const u1 = []; S.computeOffice([B('184', '2026-10-01 10:00', [['주의보 해제예고 연장', '제주도(추자도)', '', '2일 밤(18시~24시)']])], ms('2026-10-01 11:00'), u1);
    ok('모르는 종류 말(「해제예고 연장」)은 조용히 버리지 않고 모르는 말로 남긴다', u1.length === 1 && /해제예고/.test(u1[0].word), u1);
    const b2 = B('184', '2026-10-01 10:00', [['주의보 발표', '제주도(추자도)', '2026-10-01 10:00']]); b2.result.t2 += '<br>(2) 강풍주의보 발표 - 제주도(추자도)';
    const u2 = []; S.computeOffice([b2], ms('2026-10-01 11:00'), u2);
    ok('꼴이 달라 읽지 못한 강풍 줄도 모르는 말로 남긴다', u2.length === 1 && /읽지 못한/.test(u2[0].word), u2);
}

console.log('\n[T6b] 육지 태풍특보 — 「변경」은 앞의 특보를 해제 줄 없이 바꾼다(강풍 ↔ 태풍) · 태풍 해제 · 호우 특보로만 바뀌며 끝나는 태풍');
{
    // 지어낸 통보문. TY(관서, 시각, 변경 칸 줄들, 발효 시각들, 발효 중 칸)
    const TY = (stn, at, ls, whens, t6 = '') => { const b = B(stn, at, [], t6); b.result.t2 = ls.map((l, i) => `(${i + 1}) ${l}`).join('<br>'); b.result.t3 = ls.map((l, i) => `(${i + 1}) ${l.split(' : ')[0]} : ${kor(whens[i])}`).join('<br>'); return b; };
    const t1 = a1.concat([TY('184', '2026-10-01 14:00', ['태풍주의보 변경 : 제주도(추자도), 제주도앞바다(제주도북부앞바다)'], ['2026-10-01 16:00'])]);
    const u = []; S.computeOffice(S.latest(t1), ms('2026-10-01 15:00'), u);
    const z15 = at(t1, '2026-10-01 15:00').zones[CHUJA], z16 = at(t1, '2026-10-01 16:00').zones[CHUJA];
    ok('강풍 → 태풍, 태풍 발효 전(15시): 강풍주의보가 아직 발효 중 · 다음은 16시 태풍주의보', z15 && z15.kind === '강풍' && z15.level === '주의보' && !z15.upcoming && z15.next && z15.next.kind === '태풍' && z15.next.level === '주의보' && z15.next.efMs === ms('2026-10-01 16:00'), z15);
    ok('태풍 발효 뒤(16시~): 그 구역은 태풍주의보 — 강풍은 해제 줄 없이 끝났다', z16 && z16.kind === '태풍' && z16.level === '주의보' && !z16.upcoming && !z16.next && z16.clr === '', z16);
    ok('태풍 줄의 바다 구역 말은 「모르는 말」로 세지 않는다 · 육지의 모르는 이름은 센다', u.length === 0 && (() => { const uu = []; S.computeOffice([TY('184', '2026-10-01 14:00', ['태풍주의보 발표 : 제주도(없는곳), 제주도앞바다'], ['2026-10-01 14:00'])], ms('2026-10-01 15:00'), uu); return uu.length === 1 && /없는곳/.test(uu[0].word); })(), u);
    const t2 = t1.concat([TY('184', '2026-10-02 03:00', ['태풍경보 변경 : 제주도(추자도)'], ['2026-10-02 03:00'])]);
    ok('태풍주의보 → 태풍경보(등급 변경)', at(t2, '2026-10-02 04:00').zones[CHUJA].kind === '태풍' && at(t2, '2026-10-02 04:00').zones[CHUJA].level === '경보');
    const t3 = t2.concat([B('184', '2026-10-02 09:00', [['주의보 변경', '제주도(추자도)', '2026-10-02 11:00', '3일 새벽(00시~06시)']])]);
    const z10 = at(t3, '2026-10-02 10:00').zones[CHUJA], z11 = at(t3, '2026-10-02 11:00').zones[CHUJA];
    ok('태풍 → 강풍(「강풍주의보 변경」, 11시 발효): 10시에는 태풍경보 발효 중 · 다음은 강풍주의보', z10.kind === '태풍' && z10.level === '경보' && z10.next && z10.next.kind === '강풍' && z10.next.level === '주의보', z10);
    ok('11시부터 강풍주의보 — 태풍은 해제 줄 없이 끝났다 · 해제 예고가 붙는다', z11.kind === '강풍' && z11.level === '주의보' && !z11.next && z11.clr === '3일 새벽(00시~06시)', z11);
    const t4 = t2.concat([TY('184', '2026-10-02 09:00', ['태풍경보 해제 : 제주도(추자도)'], ['2026-10-02 10:00'])]);
    ok('태풍 해제 — 해제 시각(10시)까지 두고 그 뒤에는 없다', at(t4, '2026-10-02 09:30').zones[CHUJA].relMs === ms('2026-10-02 10:00') && !at(t4, '2026-10-02 10:00').zones[CHUJA]);
    const t5 = [B('184', '2026-10-01 10:00', [['경보 발표', '제주도', '2026-10-01 10:00']]), TY('184', '2026-10-01 11:00', ['태풍경보 발표 : 제주도(추자도 제외)'], ['2026-10-01 11:00'])];
    const r5 = at(t5, '2026-10-01 12:00').zones, k5 = Object.keys(r5);
    ok('「태풍경보 발표 : 제주도(추자도 제외)」 → 추자도만 강풍, 나머지는 태풍', k5.length === jeju.length && r5[CHUJA].kind === '강풍' && k5.filter((k) => r5[k].kind === '태풍' && r5[k].level === '경보').length === jeju.length - 1, k5.length);
    // 태풍이 호우 특보로만 바뀌며 끝나는 구역: 「호우주의보 변경」 줄에 있고 발효 중 칸에서 태풍이 빠졌을 때만 끝낸다
    const rain = (t6) => t2.concat([TY('184', '2026-10-02 09:00', ['호우주의보 변경 : 제주도(추자도)'], ['2026-10-02 09:00'], t6)]);
    ok('「호우주의보 변경」 + 발효 중 칸에 태풍이 없다 → 태풍 끝', !at(rain('o 호우주의보 : 제주도(추자도)'), '2026-10-02 10:00').zones[CHUJA]);
    ok('「호우주의보 변경」이어도 발효 중 칸에 태풍이 그대로면 태풍은 남는다(호우 등급만 바뀐 것)', (() => { const z = at(rain('o 태풍경보 : 제주도(추자도)<br>o 호우주의보 : 제주도(추자도)'), '2026-10-02 10:00').zones[CHUJA]; return z && z.kind === '태풍' && z.level === '경보'; })());
    ok('다른 종류의 해제는 지금 특보를 지우지 않는다(강풍 발효 중에 「태풍주의보 해제」)', (() => { const z = at(a1.concat([TY('184', '2026-10-01 14:00', ['태풍주의보 해제 : 제주도(추자도)'], ['2026-10-01 14:00'])]), '2026-10-01 15:00').zones[CHUJA]; return z && z.kind === '강풍'; })());
    // 2026-12-26 독립 검토: 강풍 해제가 기다리던 태풍 변경까지 지워, 해제 시각 ~ 태풍 발효 시각 사이에 그 구역이 비어 보였다(태풍 발효 뒤에는 다시 나왔다)
    { const l = [B('184', '2026-10-01 10:00', [['주의보 발표', '제주도(추자도)', '2026-10-01 10:00']]), TY('184', '2026-10-01 12:00', ['태풍주의보 변경 : 제주도(추자도)'], ['2026-10-01 18:00']), B('184', '2026-10-01 13:00', [['주의보 해제', '제주도(추자도)', '2026-10-01 16:00']])];
      const z15 = at(l, '2026-10-01 15:00').zones[CHUJA], z17 = at(l, '2026-10-01 16:30').zones[CHUJA], z19 = at(l, '2026-10-01 18:30').zones[CHUJA];
      ok('강풍 해제(16시)가 기다리던 태풍 변경(18시)을 지우지 않는다 — 15시: 강풍 발효 중 + 다음 태풍 · 16시 30분: 태풍 발효 전 · 18시 30분: 태풍 발효 중',
          z15 && z15.kind === '강풍' && z15.relMs === ms('2026-10-01 16:00') && z15.next && z15.next.kind === '태풍'
          && z17 && z17.kind === '태풍' && z17.upcoming === true && z17.efMs === ms('2026-10-01 18:00') && z19 && z19.kind === '태풍' && !z19.upcoming, { z15, z17, z19 }); }
    ok('발효 중 칸의 「…전해상」은 모르는 구역으로 세지 않는다(바다 이름이다) · 진짜 모르는 육지 이름은 그대로 센다', (() => {
        const a = at([TY('184', '2026-10-01 14:00', ['풍랑주의보 발표 : 제주도앞바다'], ['2026-10-01 14:00'], 'o 태풍경보 : 제주도(추자도), 제주도전해상, 남해동부전해상')], '2026-10-01 15:00');
        const b = at([TY('184', '2026-10-01 14:00', ['풍랑주의보 발표 : 제주도앞바다'], ['2026-10-01 14:00'], 'o 태풍경보 : 제주도(추자도), 없는마을')], '2026-10-01 15:00');
        return a.unknown.length === 0 && !!a.zones[CHUJA] && b.unknown.length === 1 && /없는마을/.test(b.unknown[0].word); })());
    ok('첫 통보문의 발효 중 칸에 든 태풍도 씨앗으로 잡는다', (() => { const z = at([TY('184', '2026-10-01 14:00', ['풍랑주의보 발표 : 제주도앞바다'], ['2026-10-01 14:00'], 'o 태풍경보 : 제주도(추자도), 제주도앞바다')], '2026-10-01 15:00').zones[CHUJA]; return z && z.kind === '태풍' && z.level === '경보'; })());
    ok('시·도 없이 혼자 온 「흑산도.홍도」도 푼다(「광주」·「전남광주」를 두 번 세지 않는다)', (() => { const uu = [], r = G.resolve(G.parseToken('흑산도.홍도'), uu); return r.size === 1 && !uu.length && G.BY_ID.get([...r][0]).n === '흑산도.홍도'; })());
    // 실제 자료(2024-01~, 종다리): 태풍 줄이 든 통보문마다 — 우리 계산의 태풍 구역 = 그 통보문 발효 중 칸의 육지 태풍 구역(등급까지). 강풍과 함께 적힌 적도 없어야 한다.
    //   ⚠2024-12 전의 강풍 단독 통보문은 이 폴더에 없다. 그래서 여기서는 태풍 쪽만 견준다(태풍이 든 통보문은 다 있다).
    const all = G.load(['raw_2024', 'raw', 'raw_gale']).filter((b) => b.rpt === '6'), by = {}; for (const b of all) (by[b.stn] = by[b.stn] || []).push(b);
    let nB = 0, nZ = 0; const bad = [], both = []; let unk = 0;
    for (const stn of Object.keys(by)) {
        const list = S.latest(by[stn]), t = list.map((b) => Date.parse(String(b.result.tmIn).slice(0, 19).replace(' ', 'T') + '+09:00'));
        for (let i = 0, lo = 0; i < list.length; i++) {
            while (t[i] - t[lo] > 13 * 86400e3) lo++;
            const want = {}, gale = new Set();
            for (const c of S.windCurrent(list[i].result.t6)) for (const tk of c.toks) for (const k of G.resolve(tk, [])) { if (c.kind === '태풍') want[k] = c.level; else gale.add(k); }
            const uu = [], st = S.computeOffice(list.slice(lo, i + 1), t[i], uu), got = {};
            for (const [k, z] of st) { const e = z.next || z; if (z.relMs && !z.next) continue; if (e.kind === '태풍') got[k] = e.level; }
            if (!Object.keys(want).length && !Object.keys(got).length) continue;
            nB++; nZ += Object.keys(want).length; unk += uu.length;
            for (const k of Object.keys(want)) if (gale.has(k)) both.push(stn + ' ' + list[i].result.tmFc + ' ' + G.BY_ID.get(k).n);
            const ks = new Set([...Object.keys(got), ...Object.keys(want)]);
            for (const k of ks) if (got[k] !== want[k]) bad.push(stn + ' ' + list[i].result.tmFc + ' ' + G.BY_ID.get(k).n + ' 계산=' + got[k] + ' 원문=' + want[k]);
        }
    }
    ok(`실제 자료(2024 종다리): 육지 태풍이 걸린 통보문 ${nB}편·구역 ${nZ}곳 — 우리 계산 = 발효 중 칸(등급까지) · 강풍과 함께 적힌 적 0 · 모르는 말 0`, nB > 0 && nZ > 0 && !bad.length && !both.length && unk === 0, { nB, nZ, unk, bad: bad.slice(0, 5), nBad: bad.length, both: both.slice(0, 3) });
}

console.log('\n[T6c] 실제 태풍 통보문 되돌려 보기(2022 에어리·송다·힌남노·난마돌 · 2023 카눈 · 2024 종다리·산산 — raw_typhoon) — 계산 = 그 통보문의 발효 중 칸(강풍·태풍, 등급까지)');
{
    const all = G.load(['raw_typhoon']).filter((b) => b.rpt === '6'), by = {}; for (const b of all) (by[b.stn] = by[b.stn] || []).push(b);
    let n = 0, nTy = 0, zTy = 0; const bad = [], unk = {};
    for (const stn of Object.keys(by)) {
        const list = S.latest(by[stn]), t = list.map((b) => Date.parse(String(b.result.tmIn).slice(0, 19).replace(' ', 'T') + '+09:00'));
        for (let i = 0, lo = 0; i < list.length; i++) {
            if (i > 0 && t[i] - t[i - 1] > 3 * 86400e3) lo = i;   // 태풍과 태풍 사이(자료가 없는 기간)는 잇지 않는다 — 새로 시작(첫 통보문 씨앗 길)
            const u = [], st = S.computeOffice(list.slice(lo, i + 1), t[i], u); for (const x of u) unk[x.word] = (unk[x.word] || 0) + 1;
            const got = {}; for (const [k, z] of st) { if (z.relMs && !z.next) continue; const e = z.next || z; got[k] = e.kind + e.level; }
            const want = {}; for (const c of S.windCurrent(list[i].result.t6)) for (const tk of c.toks) for (const k of G.resolve(tk, [])) want[k] = c.kind + c.level;
            n++; const ty = Object.values(want).filter((v) => /태풍/.test(v)).length; if (ty) { nTy++; zTy += ty; }
            for (const k of new Set([...Object.keys(got), ...Object.keys(want)])) if (got[k] !== want[k]) bad.push({ at: stn + ' ' + list[i].result.tmFc.slice(0, 16), zone: G.BY_ID.get(k).n, got: got[k], want: want[k] });
        }
    }
    // 알려진 어긋남: 2022-07~08 제주. 그때 제주에는 「중산간」 구역이 없었다 — 「강풍주의보 발표 : 제주도」를 지금 구역표로 풀면 중산간 둘이 끼고, 그 뒤 해제는 옛 구역 이름으로만 나와 둘이 남는다.
    const known = (x) => /^184 2022-0[78]/.test(x.at) && /중산간$/.test(x.zone) && x.got === '강풍주의보' && x.want === undefined;
    const rest = bad.filter((x) => !known(x));
    ok(`통보문 ${n}편(육지 태풍이 발효 중인 것 ${nTy}편 · 구역 ${zTy}곳) — 발효 중 칸과 같다(2022년 제주 중산간 ${bad.length - rest.length}건은 그때 없던 구역이라 뺀다)`, n > 400 && nTy > 100 && zTy > 1500 && !rest.length && bad.length - rest.length <= 10, rest.slice(0, 5).concat(rest.length));
    // 모르는 말: 「경상북도(군위)」뿐이어야 한다 — 군위는 2023-07 대구로 옮겨 지금 구역표에서는 대구(군위)다. 고른 82곳이 아니다.
    ok('되돌려 보는 동안 모르는 말은 옛 「경상북도(군위)」뿐', Object.keys(unk).join() === '경상북도(군위)', unk);
    // 2023-08-10 09시(카눈 상륙): 고른 82곳이 전부 태풍특보
    const T = ms('2023-08-10 09:00'), r = S.compute(all.filter((b) => { const x = Date.parse(String(b.result.tmIn).slice(0, 19).replace(' ', 'T') + '+09:00'); return x <= T && T - x < 13 * 86400e3; }), T);
    const sel = Object.values(r.zones).filter((z) => z.selected);
    ok('2023-08-10 09시 카눈: 고른 82곳이 전부 태풍특보(경보 46 · 주의보 36)', sel.length === 82 && sel.every((z) => z.kind === '태풍' && !z.upcoming) && sel.filter((z) => z.level === '경보').length === 46, { n: sel.length, w: sel.filter((z) => z.level === '경보').length });
}

console.log('\n[T7] 실제 통보문 되돌려 보기 — 운영처럼 최근 13일치만 들고 계산한 것 = 그 통보문의 발효 중 칸');
{
    const all = G.load(['raw_2024', 'raw', 'raw_gale']).filter((b) => b.rpt === '6' && b.result.tmFc >= '2024-12');
    const by = {}; for (const b of all) (by[b.stn] = by[b.stn] || []).push(b);
    for (const days of [13, 1]) {   // 13일 = 운영이 들고 있는 기간 · 1일 = 특보 도중에 시작하는 경우(첫 통보문의 발효 중 칸으로 시작하는 길)를 시험
    let n = 0, withGale = 0, bad = [], unk = 0;
    for (const stn of Object.keys(by)) {
        const list = S.latest(by[stn]), t = list.map((b) => Date.parse(String(b.result.tmIn).slice(0, 19).replace(' ', 'T') + '+09:00'));
        for (let i = 1, lo = 0; i < list.length; i++) {
            while (t[i] - t[lo] > days * 86400e3) lo++;
            const u = [], st = S.computeOffice(list.slice(lo, i + 1), t[i], u); unk += u.length;
            const got = {}; for (const [k, z] of st) { if (z.relMs && !z.next) continue; const e = z.next || z; if (e.kind === '강풍') got[k] = e.level; }   // 발효 중 칸은 해제 통보문이 나오면 바로 빼고, 발효 전 변경도 새 등급으로 적는다
            const want = {}; for (const c of G.parseCurrent(list[i].result.t6)) for (const tk of c.toks) for (const k of G.resolve(tk, [])) want[k] = c.level;
            const ks = new Set([...Object.keys(got), ...Object.keys(want)]); n++; if (/강풍/.test(list[i].result.t2 || '')) withGale++;
            if ([...ks].some((k) => got[k] !== want[k])) bad.push(stn + ' ' + list[i].result.tmFc + ' ' + list[i].result.t1Title);
        }
    }
    ok(`[최근 ${days}일치] 통보문 ${n}편(그중 강풍 변경 ${withGale}편) 모두 발효 중 칸과 같다`, n > 5000 && withGale > 2000 && !bad.length, bad.slice(0, 5).concat(bad.length));
    ok(`[최근 ${days}일치] 되돌려 보는 동안 못 푼 구역 말 0`, unk === 0, unk);
    }
    // 첫 통보문이 「발효 전인 등급 변경」인 경우 — 그 통보문 하나만 들고 계산한 것(씨앗) = 앞선 13일치를 다 들고 계산한 것. (2026-12-25 독립 검토: 예전에는 지금 발효 중인 옛 등급을 잃었다)
    let seedN = 0; const seedBad = [];
    for (const stn of Object.keys(by)) {
        const list = S.latest(by[stn]), t = list.map((b) => Date.parse(String(b.result.tmIn).slice(0, 19).replace(' ', 'T') + '+09:00'));
        for (let i = 1, lo = 0; i < list.length; i++) {
            while (t[i] - t[lo] > 13 * 86400e3) lo++;
            const ef = G.parseTimes(list[i].result.t3), late = G.parseItems(list[i].result.t2).filter((it) => it.act === '변경' && ef[it.n] > t[i]);
            if (!late.length || lo === i) continue;
            const full = S.computeOffice(list.slice(lo, i + 1), t[i], []), solo = S.computeOffice([list[i]], t[i], []);
            for (const it of late) for (const tk of it.toks) for (const k of G.resolve(tk, [])) {
                seedN++; const f = full.get(k), o = solo.get(k), sig = (z) => z && [z.level, z.efMs > t[i], z.next && z.next.level, z.next && z.next.efMs].join('|');
                if (sig(f) !== sig(o)) seedBad.push(stn + ' ' + list[i].result.tmFc + ' ' + G.BY_ID.get(k).n + ' 전체=' + sig(f) + ' 하나=' + sig(o));
            }
        }
    }
    ok(`실제 「발효 전 등급 변경」 구역 ${seedN}건: 그 통보문 하나로 시작해도 지금 등급·다음 등급이 같다`, seedN > 20 && !seedBad.length, seedBad.slice(0, 5).concat(seedBad.length));
}

console.log('\n[T8] 앱에 주는 현황(snapshot) — 고른 구역만 · 목록이 낡으면 비우고 fresh:false');
{
    const NOW = ms('2026-10-01 12:30'), inland = G.TABLE.find((z) => z.leaf && !S.SELECTED.has(z.id) && z.head === '경상북도');
    const list = [B('184', '2026-10-01 10:00', [['주의보 발표', '제주도(추자도)', '2026-10-01 12:00', '2일 오전(06시~12시)']]), B('143', '2026-10-01 10:00', [['주의보 발표', `경상북도(${inland.n})`, '2026-10-01 10:00']])];
    const W = (okAgo, catching) => ({ bulletins: () => list, listsOkMs: () => NOW - okAgo, catchingUp: () => !!catching });
    const a = S.snapshot({ watch: W(60e3), now: () => NOW });
    ok('고른 구역만 나간다(안 고른 내륙 구역은 빠짐)', a.fresh === true && a.zones.length === 1 && a.zones[0].id === CHUJA && a.zones[0].level === '주의보' && a.zones[0].clr === '2일 오전(06시~12시)', a.zones);
    // 누름 팝업(ocean_warn_active5.js _showGaleBox)의 「발표시각」 줄에 쓰는 값 — 사용자 2026-12-26 「바다를 눌렀을 때와 마찬가지로 … 팝업으로 동일한 방식으로」
    ok('발표 시각(tmFc)이 함께 나간다 — 통보문에 적힌 그대로', a.zones[0].tmFc === '2026-10-01 10:00:00.0', a.zones[0]);
    { const z = S.snapshot({ watch: { bulletins: () => a2, listsOkMs: () => ms('2026-10-01 15:00'), catchingUp: () => false }, now: () => ms('2026-10-01 15:00') }).zones.find((x) => x.id === CHUJA);
      ok('다음 특보(next)에도 그 발표 시각·해제 예고가 붙는다', z && z.tmFc === '2026-10-01 10:00:00.0' && z.next && z.next.tmFc === '2026-10-01 14:00:00.0' && z.next.clr === '2일 오전(06시~12시)' && z.next.efMs === ms('2026-10-01 16:00'), z); }
    { const seed = [B('184', '2026-10-01 10:00', [], 'o 강풍주의보 : 제주도(추자도)')], t = ms('2026-10-01 11:00');
      const z = S.snapshot({ watch: { bulletins: () => seed, listsOkMs: () => t, catchingUp: () => false }, now: () => t }).zones.find((x) => x.id === CHUJA);
      ok('보관 기간보다 먼저 시작한 특보(발효 중 칸으로만 안 것)는 발표 시각을 모른다 → 빈칸(다른 통보문의 시각을 내보내지 않는다)', z && z.tmFc === '' && z.efMs === 0 && S.compute(seed, t).zones[CHUJA].cut === true, z); }
    ok('목록을 10분 넘게 못 받음 → fresh:false · 구역 비움', (() => { const r = S.snapshot({ watch: W(11 * 60e3), now: () => NOW }); return r.fresh === false && r.zones.length === 0; })());
    ok('끊긴 동안을 보충하는 중 → fresh:false', S.snapshot({ watch: W(60e3, true), now: () => NOW }).fresh === false);
    const src = require('fs').readFileSync(path.join(__dirname, '..', 'services', 'gale_status.js'), 'utf8');
    ok('MMIS·푸시 모듈을 부르지 않는다', !/marine_warning_crawler|marine_client|push|gale_warning_store/.test((src.match(/require\([^)]*\)/g) || []).join(' ')));
    const geo = JSON.parse(require('fs').readFileSync(path.join(__dirname, '..', '..', 'client', 'assets', 'gale_land_zones.geojson'), 'utf8'));
    ok('구역 모양 파일 = 고른 구역과 번호가 똑같다', geo.features.length === S.SELECTED.size && geo.features.every((f) => S.SELECTED.has(f.properties.id) && f.geometry.coordinates.length), geo.features.length);
}

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
