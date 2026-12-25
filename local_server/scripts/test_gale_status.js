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

console.log('\n[T6b] 태풍특보로 바뀐 육지 구역 — 「강풍 해제」 줄이 없어도 강풍은 태풍 발효 시각에 끝난다 · 태풍에서 강풍으로 돌아오는 「변경」도 읽는다');
{
    // 지어낸 통보문: 강풍주의보 발효 중 → 14시에 「태풍주의보 변경」(16시 발효) → 다음 날 「강풍주의보 변경」(태풍에서 내려옴)
    const TY = (stn, at, line, when) => { const b = B(stn, at, []); b.result.t2 = '(1) ' + line; b.result.t3 = `(1) ${line.split(' : ')[0]} : ${kor(when)}`; return b; };
    const t1 = a1.concat([TY('184', '2026-10-01 14:00', '태풍주의보 변경 : 제주도(추자도), 제주도앞바다(제주도북부앞바다)', '2026-10-01 16:00')]);
    const u = []; S.computeOffice(S.latest(t1), ms('2026-10-01 15:00'), u);
    const z15 = at(t1, '2026-10-01 15:00').zones[CHUJA];
    ok('태풍 발효 전(15시): 강풍주의보는 아직 발효 중 · 16시부터 태풍주의보라고 안다', z15 && z15.level === '주의보' && !z15.upcoming && z15.relMs === ms('2026-10-01 16:00') && z15.toTy === '주의보', z15);
    ok('태풍 발효 뒤(16시~): 그 구역의 강풍은 없다 — 해제 줄이 없어도', !at(t1, '2026-10-01 16:00').zones[CHUJA] && !at(t1, '2026-10-03 09:00').zones[CHUJA]);
    ok('태풍 줄의 바다 구역 말은 「모르는 말」로 세지 않는다', u.length === 0, u);
    const t2 = t1.concat([B('184', '2026-10-02 09:00', [['주의보 변경', '제주도(추자도)', '2026-10-02 09:00', '3일 새벽(00시~06시)']])]);
    const zb = at(t2, '2026-10-02 10:00').zones[CHUJA];
    ok('태풍에서 내려온 「강풍주의보 변경」(앞에 강풍이 없던 구역) → 강풍주의보 발효 중', zb && zb.level === '주의보' && !zb.upcoming && !zb.relMs && zb.clr === '3일 새벽(00시~06시)', zb);
    const t3 = [B('184', '2026-10-01 10:00', [['경보 발표', '제주도', '2026-10-01 10:00']]), TY('184', '2026-10-01 11:00', '태풍경보 발표 : 제주도(추자도 제외)', '2026-10-01 11:00')];
    const r3 = at(t3, '2026-10-01 12:00').zones;
    ok('「태풍경보 발표 : 제주도(추자도 제외)」 → 추자도만 강풍이 남는다', Object.keys(r3).length === 1 && r3[CHUJA] && r3[CHUJA].level === '경보', Object.keys(r3).length);
    ok('시·도 없이 혼자 온 「흑산도.홍도」도 푼다(「광주」·「전남광주」를 두 번 세지 않는다)', (() => { const uu = [], r = G.resolve(G.parseToken('흑산도.홍도'), uu); return r.size === 1 && !uu.length && G.BY_ID.get([...r][0]).n === '흑산도.홍도'; })());
    // 실제 자료(2024-01~): 태풍 발표·변경 줄에 든 육지 구역은 그 통보문의 발효 중 칸 강풍 줄에 없다(규칙 자체의 근거) · 우리 계산에도 남지 않는다
    const all = G.load(['raw_2024', 'raw', 'raw_gale']).filter((b) => b.rpt === '6'), by = {}; for (const b of all) (by[b.stn] = by[b.stn] || []).push(b);
    let zonesN = 0, hadGale = 0; const both = [], left = [];
    for (const stn of Object.keys(by)) {
        const list = S.latest(by[stn]), t = list.map((b) => Date.parse(String(b.result.tmIn).slice(0, 19).replace(' ', 'T') + '+09:00'));
        for (let i = 0, lo = 0; i < list.length; i++) {
            while (t[i] - t[lo] > 13 * 86400e3) lo++;
            const ty = S.typhoonItems(list[i].result.t2); if (!ty.length) continue;
            const cur = new Set(); for (const c of G.parseCurrent(list[i].result.t6)) for (const tk of c.toks) for (const k of G.resolve(tk, [])) cur.add(k);
            const before = i > lo ? S.computeOffice(list.slice(lo, i), t[i], []) : new Map(), st = S.computeOffice(list.slice(lo, i + 1), t[i], []);
            for (const it of ty) for (const tk of it.toks) for (const k of G.resolve(tk, [])) {
                zonesN++; if (before.has(k)) hadGale++;
                if (cur.has(k)) both.push(stn + ' ' + list[i].result.tmFc + ' ' + G.BY_ID.get(k).n);
                const z = st.get(k); if (z && !z.relMs) left.push(stn + ' ' + list[i].result.tmFc + ' ' + G.BY_ID.get(k).n);
            }
        }
    }
    // ⚠이 자료에는 「직전에 강풍이 있던」 구역이 없다(hadGale 0 — 2024-12 전의 강풍 단독 통보문은 받지 않았다). 그래서 여기서 확인되는 것은 「함께 적힌 적 없음」뿐이고,
    //   「강풍 → 태풍으로 넘어가는 순간」은 위의 지어낸 문항으로만 확인된다. 2022~2024 태풍 통보문(다른 작업 가지)이 들어오면 그것으로 되돌려 볼 것.
    ok(`실제 자료(2024 종다리): 태풍 발표·변경 줄의 육지 구역 ${zonesN}곳 — 발효 중 칸에 강풍과 함께 적힌 적 0 · 우리 계산에도 강풍이 안 남는다(직전에 강풍이 있던 곳 ${hadGale})`, zonesN > 0 && !both.length && !left.length, { zonesN, hadGale, both: both.slice(0, 3), left: left.slice(0, 3) });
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
            const got = {}; for (const [k, z] of st) { if (z.relMs && !z.next) continue; got[k] = z.next ? z.next.level : z.level; }   // 발효 중 칸은 해제 통보문이 나오면 바로 빼고, 발효 전 변경도 새 등급으로 적는다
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
    ok('목록을 10분 넘게 못 받음 → fresh:false · 구역 비움', (() => { const r = S.snapshot({ watch: W(11 * 60e3), now: () => NOW }); return r.fresh === false && r.zones.length === 0; })());
    ok('끊긴 동안을 보충하는 중 → fresh:false', S.snapshot({ watch: W(60e3, true), now: () => NOW }).fresh === false);
    const src = require('fs').readFileSync(path.join(__dirname, '..', 'services', 'gale_status.js'), 'utf8');
    ok('MMIS·푸시 모듈을 부르지 않는다', !/marine_warning_crawler|marine_client|push|gale_warning_store/.test((src.match(/require\([^)]*\)/g) || []).join(' ')));
    const geo = JSON.parse(require('fs').readFileSync(path.join(__dirname, '..', '..', 'client', 'assets', 'gale_land_zones.geojson'), 'utf8'));
    ok('구역 모양 파일 = 고른 구역과 번호가 똑같다', geo.features.length === S.SELECTED.size && geo.features.every((f) => S.SELECTED.has(f.properties.id) && f.geometry.coordinates.length), geo.features.length);
}

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
