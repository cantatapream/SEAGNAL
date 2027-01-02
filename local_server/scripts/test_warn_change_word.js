#!/usr/bin/env node
'use strict';
// 「예비특보」와 「변경 예정」을 가르는 규칙 검증 — node local_server/scripts/test_warn_change_word.js
//   위험예측(관광지·바다 상세)과 파출소 브리핑은 「다가오는 특보」를 두 낱말로 적는다.
//     · 예비특보  = 지금 특보가 없는 구역에 「언제쯤 발효될 것」이라고 나온 것(기상청 예비특보 · 발표됐지만 발효 전인 특보)
//     · 변경 예정 = 지금 특보가 있는 구역에 발효 전인 등급 변경이 발표된 것
//   사용자 2027-01-02: *"아예 특보가 없는 상태에서 특보가 언제발효될것으로 예상된다라는게 나오면 예비특보가 맞지만 특보가 있는 상태에서
//     네가 말한것처럼 변경이 나오면 그것은 변경이야. … 특보 카드 아코디언이나 통보문 로직이나 푸시알림 로직등 통보문에 관한 로직이 수정되면 안되고
//     브리핑, 위험예측에 대해서만 수정될 수 있도록 해"*
//   그래서 통보문 계산(bulletin_status·gale_status)이 만든 나무·행을 **그대로** 읽어, 읽는 쪽(risk_store·브리핑 입력·규칙·화면)의 낱말만 본다.
//   지어낸 통보문과 임시 폴더만 쓴다(실제 자료·푸시에 손대지 않는다). 시각은 고정값만 쓴다.
//   경우 표(이 표의 행 = 아래 문항):
//     바다  S1 주의보 발효 중 + 경보 변경(발효 전)        → 변경 예정      S2 그 변경의 발효 시각 뒤            → 경보 발효 중(다가오는 것 없음)
//           S3 특보 없음 + 발표(발효 전)                  → 예비특보       S4 특보 없음 + 기상청 예비특보        → 예비특보
//           S5 주의보 발효 중 + 기상청 예비특보           → 예비특보       S6 경보 발효 중 + 주의보 변경(발효 전) → 변경 예정
//     강풍  G1 주의보 발효 중 + 경보 변경(발효 전)        → 변경 예정      G2 그 변경의 발효 시각 뒤            → 경보 발효 중
//           G3 특보 없음 + 발표(발효 전)                  → 예비특보(종전: 발효 전인데 「발효 중」)   G4 그 발효 시각 뒤 → 발효 중
//   독립 검토 뒤 더한 경우(2027-01-02 밤):
//     바다  S7 통보문 나무에는 지금 특보가 있지만 해제 예고 날짜가 지나 화면에는 없음 + 변경 → 예비특보(화면에 특보가 없으니)
//     강풍  G3b·G3c 발표됐지만 발효 전 — 발효 시각 **뒤 칸**은 발효(그날 브리핑 단계는 등급대로)   G5 = S7 의 강풍판   G6 등급이 같은 변경 → 변경 예정(등급을 견주지 않는다)
//     연안 특보 표: 같은 특보구역의 「변경 예정」·「예비특보」가 둘 다 남는다(순서 무관)
//   [연계] services/risk_store.js(warningsFor·galeFor·coastWarnings·dayNotices) · services/station_briefing_inputs.js(warningsFromTree·dayNoticeSummary)
//          · services/station_briefing_rules.js(preWord 와 그 쓰임) · client risk_sheet.js · station_briefing_render.js · verify_all.sh SUITES
const fs = require('fs'), path = require('path'), os = require('os');
const BS = require('../services/bulletin_status'), F = require('../services/gale_risk_feed'), G = require('../analysis/bulletin_survey/gale_survey');
const io = require('../services/risk_collector_io'), { createStore } = require('../services/risk_store'), SC = require('../services/risk_score');
const I = require('../services/station_briefing_inputs'), R = require('../services/station_briefing_rules');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✅', name); } else { fail++; console.log('  ❌ FAIL:', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 900)); } };
const K = (s) => Date.parse(s.replace(' ', 'T') + ':00+09:00');
const iso = (s) => s.replace(' ', 'T') + ':00+09:00';
const ZONE = '동해중부바깥먼바다', ZONE2 = '동해중부안쪽먼바다';
// 지어낸 바다 통보문(scripts/test_bulletin_status.js 의 G·GY 와 같은 꼴)
const W = (ho, tmIn, o) => ({ office: '강원청', rpt: '6', result: Object.assign({ t1Title: ho, tmFc: tmIn + ':00.0', tmIn: tmIn + ':30.0', t1: '', t2: '', t3: '', t4: '', t6: 'o 없음', t7: 'o 없음' }, o) });
const Y = (ho, tmIn, t4) => ({ office: '강원청', rpt: '7', result: { t1Title: ho, tmFc: tmIn + ':00.0', tmIn: tmIn + ':30.0', t4, t5: '', other: 'o 없음' } });
const adv = W('제1-33호', '2025-01-09 06:00', { t2: '(1) 풍랑주의보 발표 : ' + ZONE, t3: '(1) 풍랑주의보 발표 : 2025년 01월 09일 07시 00분', t4: '(1) 풍랑주의보 발표\n  o 해제 예고: 10일 오후(15시~18시)' });
const toWrn = W('제1-34호', '2025-01-09 08:55', { t2: '(1) 풍랑경보 변경 : ' + ZONE, t3: '(1) 풍랑경보 변경 : 2025년 01월 09일 10시 00분', t4: '(1) 풍랑경보 변경\n  o 해제 예고: 11일 오전(09시~12시)' });
const wrn = W('제1-33호', '2025-01-09 06:00', { t2: '(1) 풍랑경보 발표 : ' + ZONE, t3: '(1) 풍랑경보 발표 : 2025년 01월 09일 07시 00분', t4: '(1) 풍랑경보 발표\n  o 해제 예고: 10일 오후(15시~18시)' });
const toAdv = W('제1-34호', '2025-01-09 08:55', { t2: '(1) 풍랑주의보 변경 : ' + ZONE, t3: '(1) 풍랑주의보 변경 : 2025년 01월 09일 10시 00분', t4: '(1) 풍랑주의보 변경\n  o 해제 예고: 11일 오전(09시~12시)' });
const yebiOnly = Y('제1-8호', '2025-01-09 05:00', '(1) 풍랑 예비특보\n o 01월 09일 오후(12시~18시) : ' + ZONE);
// 주의보 발효 중(20시 해제 대기) + 같은 해역 기상청 예비특보(test_bulletin_status A1c 와 같은 통보문)
const w2 = W('제1-40호', '2025-01-11 10:00', { t2: '(1) 풍랑주의보 발표 : ' + ZONE2, t3: '(1) 풍랑주의보 발표 : 2025년 01월 11일 11시 00분', t4: '(1) 풍랑주의보 발표\n  o 해제 예고: 11일 밤(18시~21시)' });
const rel2 = W('제1-41호', '2025-01-11 18:00', { t2: '(1) 풍랑주의보 해제 : ' + ZONE2, t3: '(1) 풍랑주의보 해제 : 2025년 01월 11일 20시 00분' });
const y2 = Y('제1-9호', '2025-01-11 16:00', '(1) 풍랑 예비특보\n o 01월 12일 오전(06시~12시) : ' + ZONE2);
// 해제 예고 날짜(9일)가 지났는데 해제 통보문은 아직 없는 주의보 + 그 위의 경보 변경(10일 03시) — 통보문 계산은 주의보를 발효로 두지만 위험예측 화면은 해제 예고가 지난 특보를 보이지 않는다
const advLapsed = W('제1-33호', '2025-01-09 06:00', { t2: '(1) 풍랑주의보 발표 : ' + ZONE, t3: '(1) 풍랑주의보 발표 : 2025년 01월 09일 07시 00분', t4: '(1) 풍랑주의보 발표\n  o 해제 예고: 9일 오후(15시~18시)' });
const toWrnLate = W('제1-34호', '2025-01-09 23:00', { t2: '(1) 풍랑경보 변경 : ' + ZONE, t3: '(1) 풍랑경보 변경 : 2025년 01월 10일 03시 00분', t4: '(1) 풍랑경보 변경\n  o 해제 예고: 11일 오전(09시~12시)' });
const CASES = {
    S1: { list: [adv, toWrn], now: K('2025-01-09 09:30'), zone: ZONE },
    S2: { list: [adv, toWrn], now: K('2025-01-09 10:05'), zone: ZONE },
    S3: { list: [adv], now: K('2025-01-09 06:30'), zone: ZONE },
    S4: { list: [yebiOnly], now: K('2025-01-09 06:30'), zone: ZONE },
    S5: { list: [w2, rel2, y2], now: K('2025-01-11 18:30'), zone: ZONE2 },
    S6: { list: [wrn, toAdv], now: K('2025-01-09 09:30'), zone: ZONE },
    S7: { list: [advLapsed, toWrnLate], now: K('2025-01-10 00:30'), zone: ZONE },
};
const treeOf = (c) => BS.compute(c.list, c.now).tree;
const blockOf = (tree, zone) => { let hit = null; (function walk(n) { if (!n || typeof n !== 'object' || hit) return; for (const [k, v] of Object.entries(n)) { if (k === zone && v && Object.hasOwn(v, 'children')) { hit = v; return; } if (v && typeof v === 'object' && !Object.hasOwn(v, 'children')) walk(v); } })(tree); return hit; };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'warn-change-'));
const write = (base, file, value) => io.write(path.join(base, file), value);
const spot = (id, warnZone) => ({ id, name: id + ' 관광지', lat: 37.8, lon: 130.6, sgg_name: '강원특별자치도 강릉시', major: 75, warnZone, galeZone: '', beach: false, station: null, coastCell: '75-1', ripBeach: null, hazard: { count: 0, zones: [] }, geometry: { type: 'Polygon', coordinates: [] } });
const CHUJA = G.TABLE.find((z) => z.leaf && z.head === '제주도' && z.n === '추자도').id;
/** 임시 폴더에 위험예측 저장소를 띄운다. tree = 바다 특보 나무(없으면 빈 것) · galeWatch = 강풍 통보문 목록(없으면 강풍 파일 없음) */
function storeOf(now, { tree = {}, gale = null } = {}) {
    const td = tmp(), tdata = path.join(td, 'data'), trisk = path.join(tdata, 'risk_forecast'), tcfg = path.join(td, 'config'), tcl = path.join(td, 'client');
    write(tcfg, 'risk_spots.json', { _about: { hash: 'test' }, spots: [spot('sea1', ZONE), spot('sea2', ZONE2), spot('gale1', '제주도북부앞바다')] });
    write(tcfg, 'risk_spot_gale_zones.json', { zoneNames: { [CHUJA]: '추자도' }, spots: { gale1: CHUJA } });
    write(tcl, 'assets/warn_zones.geojson', { features: [] });
    write(tdata, 'weather_alerts.json', { updatedAt: new Date(now).toISOString(), current: tree });
    write(tdata, 'zone_forecasts.json', { updatedAt: new Date(now).toISOString(), data: { 75: [] } });
    const d = new Date(now + 9 * 3600e3), ym = d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0');
    write(trisk, 'events_' + ym + '.json', { month: ym.slice(0, 4) + '-' + ym.slice(4), collectedAt: new Date(now).toISOString(), events: [] });
    if (gale) { F._resetForTest(); F.save({ watch: { bulletins: () => gale, listsOkMs: () => now - 30e3, catchingUp: () => false }, dir: tdata, now }); }
    const st = createStore({ dir: trisk, dataDir: tdata, configDir: tcfg, clientDir: tcl, clock: () => now });
    return { st, done: () => fs.rmSync(td, { recursive: true, force: true }) };
}
const warnNotice = (st, id, t) => (st.coastDetail(id, t).notices || []).find((x) => x.key === 'warning') || { effective: [], prelim: [], times: [] };
const dayWarn = (st, id, t) => ((st.coastDayDetail(id, t).daily || {}).notices || []).filter((x) => x.key === 'warning');

console.log('\n[0] 전제 — 통보문 계산이 만든 나무의 꼴(읽기만 한다. 이 꼴이 달라지면 아래 판별 규칙을 다시 봐야 한다)');
{
    const lv = (id) => { const b = blockOf(treeOf(CASES[id]), CASES[id].zone) || {}; return [b.current ? b.current.wrnLvlNm : null, b.upcoming ? b.upcoming.wrnLvlNm : null]; };
    ok('S1 주의보 발효 중 + 경보 변경(발효 전) → 지금 「주의보」 · 다가오는 것 「경보」', JSON.stringify(lv('S1')) === '["주의보","경보"]', lv('S1'));
    ok('S2 변경의 발효 시각 뒤 → 지금 「경보」 · 다가오는 것 없음', JSON.stringify(lv('S2')) === '["경보",null]', lv('S2'));
    ok('S3 특보 없음 + 발표(발효 전) → 지금 없음 · 다가오는 것 「예비」', JSON.stringify(lv('S3')) === '[null,"예비"]', lv('S3'));
    ok('S4 특보 없음 + 기상청 예비특보 → 지금 없음 · 다가오는 것 「예비」', JSON.stringify(lv('S4')) === '[null,"예비"]', lv('S4'));
    ok('S5 주의보 발효 중 + 기상청 예비특보 → 지금 「주의보」 · 다가오는 것 「예비」', JSON.stringify(lv('S5')) === '["주의보","예비"]', lv('S5'));
    ok('S6 경보 발효 중 + 주의보 변경(발효 전) → 지금 「경보」 · 다가오는 것 「주의보」', JSON.stringify(lv('S6')) === '["경보","주의보"]', lv('S6'));
}

console.log('\n[1] 위험예측(관광지) — 바다 특보');
{
    const run = (id, spotId, t) => { const c = CASES[id], { st, done } = storeOf(c.now, { tree: treeOf(c) }); const out = { cw: st.coastWarnings(spotId).warnings.filter((x) => x.source === 'mmis'), n: warnNotice(st, spotId, iso(t)), day: dayWarn(st, spotId, iso(t)) }; done(); return out; };
    const s1 = run('S1', 'sea1', '2025-01-09 12:00');
    ok('S1 관광지 안내: 발효 쪽 「풍랑주의보」 · 다가오는 쪽 「풍랑경보」', JSON.stringify(s1.n.effective) === '["풍랑주의보"]' && JSON.stringify(s1.n.prelim) === '["풍랑경보"]', s1.n);
    const t1 = s1.n.times.find((x) => x.name === '풍랑경보') || {};
    ok('S1 다가오는 「풍랑경보」에 변경 표시(change) + 발효 예정 시각 10:00 · 발효 중 「풍랑주의보」에는 표시 없음', t1.state === '예비' && t1.change === true && /2025-01-09T10:00/.test((t1.effective || {}).start || '') && !s1.n.times.some((x) => x.state === '발효' && x.change), s1.n.times);
    const d1 = s1.day.find((x) => x.name === '풍랑경보') || {};
    ok('S1 하루 안내(화면이 읽는 값)에도 변경 표시 + 발효 예정 시각', d1.state === '예비' && d1.change === true && /2025-01-09T10:00/.test((d1.effective || {}).start || ''), s1.day);
    const c1 = s1.cw.find((x) => x.name === '풍랑경보') || {};
    ok('S1 브리핑이 읽는 관광지 특보 목록에도 변경 표시(발효 중 것에는 없음)', c1.state === '예비' && c1.change === true && s1.cw.some((x) => x.name === '풍랑주의보' && x.state === '발효' && !x.change), s1.cw);
    const s2 = run('S2', 'sea1', '2025-01-09 12:00');
    ok('S2 발효 시각 뒤: 발효 쪽 「풍랑경보」뿐 · 다가오는 것 없음 · 변경 표시 없음', JSON.stringify(s2.n.effective) === '["풍랑경보"]' && !s2.n.prelim.length && !s2.n.times.some((x) => x.change), s2.n);
    for (const [id, sp, t, what] of [['S3', 'sea1', '2025-01-09 09:00', '특보 없음 + 발표(발효 전)'], ['S4', 'sea1', '2025-01-09 09:00', '특보 없음 + 기상청 예비특보'], ['S5', 'sea2', '2025-01-11 21:00', '주의보 발효 중 + 기상청 예비특보']]) {
        const r = run(id, sp, t), pre = r.n.times.filter((x) => x.state === '예비');
        ok(id + ' ' + what + ' → 다가오는 쪽에 있고 변경 표시 없음(예비특보 그대로)', r.n.prelim.length === 1 && pre.length === 1 && !pre[0].change && !r.cw.some((x) => x.change) && !r.day.some((x) => x.change), { n: r.n, cw: r.cw });
    }
    const s6 = run('S6', 'sea1', '2025-01-09 12:00'), t6 = s6.n.times.find((x) => x.name === '풍랑주의보') || {};
    ok('S6 경보 → 주의보(격하) 변경도 변경 표시', JSON.stringify(s6.n.effective) === '["풍랑경보"]' && t6.state === '예비' && t6.change === true, s6.n);
    // S7 — 독립 검토 2027-01-02: 화면에 지금 특보가 없는데 「변경 예정」만 뜨면 사용자 기준(「특보가 없는 상태 → 예비특보」)과 반대다
    const b7 = blockOf(treeOf(CASES.S7), ZONE), s7 = run('S7', 'sea1', '2025-01-10 00:30');
    ok('S7 전제: 통보문 나무에는 지금 「주의보」와 다가오는 「경보」가 함께 있다(통보문 계산은 그대로)', !!(b7 && b7.current && b7.upcoming) && b7.current.wrnLvlNm === '주의보' && b7.upcoming.wrnLvlNm === '경보', b7);
    ok('S7 관광지 화면에 지금 특보가 없으면(해제 예고 날짜 지남) 다가오는 「풍랑경보」는 변경 표시 없이 「예비특보」', !s7.n.effective.length && JSON.stringify(s7.n.prelim) === '["풍랑경보"]' && !s7.n.times.some((x) => x.change) && !s7.cw.some((x) => x.change || x.state === '발효'), { n: s7.n, cw: s7.cw });
    // 바다 상세(해상 칸)의 근거 줄 — 변경 표시가 점수 계산을 지나 화면까지 실려 간다(점수는 그대로)
    const base = { t: iso('2025-01-09 12:00'), now: K('2025-01-09 09:30'), ci: 5, wh: 1, ws: 5 };
    const a = SC.scoreSea({ ...base, warnings: [{ type: '풍랑', level: '경보', state: '예비가정', change: true, from: iso('2025-01-09 10:00') }] }), b = SC.scoreSea({ ...base, warnings: [{ type: '풍랑', level: '경보', state: '예비가정', from: iso('2025-01-09 10:00') }] });
    ok('바다 점수: 변경 표시가 있어도 점수·지수는 같다 · 근거 줄에 표시가 실린다', a.score === b.score && a.index === b.index && (a.factors.find((x) => x.key === 'warning') || {}).change === true && !(b.factors.find((x) => x.key === 'warning') || {}).change, [a.score, b.score]);
}

console.log('\n[2] 위험예측(관광지) — 강풍');
{
    let seq = 0;
    const kor = (s) => { const m = s.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/); return `${m[1]}년 ${m[2]}월 ${m[3]}일 ${m[4]}시 ${m[5]}분`; };
    const B = (at, items) => ({ stn: '184', office: '184', rpt: '6', result: { t1Title: `제10-${++seq}호`, tmFc: at + ':00.0', tmIn: at + ':00.0',
        t2: items.map((x, i) => `(${i + 1}) 강풍${x[0]} : ${x[1]}`).join('<br>'), t3: items.map((x, i) => `(${i + 1}) 강풍${x[0]} : ${kor(x[2])}`).join('<br>'),
        t4: items.map((x, i) => `(${i + 1}) 강풍${x[0]}<br>o 해제 예고: ${x[3]}`).join('<br>'), t6: '' } });
    const g1 = B('2026-10-01 10:00', [['주의보 발표', '제주도(추자도)', '2026-10-01 12:00', '2일 오전(06시~12시)']]);
    const g2 = B('2026-10-01 14:00', [['경보 변경', '제주도(추자도)', '2026-10-01 16:00', '2일 오전(06시~12시)']]);
    const run = (list, now, t) => { const { st, done } = storeOf(K(now), { gale: list }); const out = { n: warnNotice(st, 'gale1', iso(t)), day: dayWarn(st, 'gale1', iso(t)), cw: st.coastWarnings('gale1').warnings.filter((x) => x.source === 'gale'), src: st.sources(true).gale }; done(); return out; };
    const a = run([g1, g2], '2026-10-01 15:00', '2026-10-01 15:00'), ta = a.n.times.find((x) => x.name === '강풍경보') || {};
    ok('G1 주의보 발효 중 + 경보 변경(발효 전): 발효 쪽 「강풍주의보」 · 다가오는 쪽 「강풍경보」에 변경 표시 + 발효 예정 16:00', a.src.status === 'ok' && JSON.stringify(a.n.effective) === '["강풍주의보"]' && JSON.stringify(a.n.prelim) === '["강풍경보"]'
        && ta.change === true && /2026-10-01T16:00/.test((ta.effective || {}).start || '') && !a.n.times.some((x) => x.state === '발효' && x.change), a.n);
    ok('G1 하루 안내·브리핑이 읽는 목록에도 변경 표시', (a.day.find((x) => x.name === '강풍경보') || {}).change === true && (a.cw.find((x) => x.name === '강풍경보') || {}).change === true && !a.cw.some((x) => x.name === '강풍주의보' && x.change), { day: a.day, cw: a.cw });
    const b = run([g1, g2], '2026-10-01 16:05', '2026-10-01 18:00');
    ok('G2 변경의 발효 시각 뒤: 발효 쪽 「강풍경보」뿐 · 변경 표시 없음', JSON.stringify(b.n.effective) === '["강풍경보"]' && !b.n.prelim.length && !b.n.times.some((x) => x.change), b.n);
    const c = run([g1], '2026-10-01 10:30', '2026-10-01 11:00'), tc = c.n.times.find((x) => x.name === '강풍주의보') || {};
    ok('G3 특보 없음 + 발표(12시 발효, 지금 10:30) · 11시 칸: 다가오는 쪽 「강풍주의보」 — 발효 쪽 아님 · 변경 표시 없음(예비특보) · 발효 예정 12:00', !c.n.effective.length && JSON.stringify(c.n.prelim) === '["강풍주의보"]' && tc.state === '예비' && !tc.change && /2026-10-01T12:00/.test((tc.effective || {}).start || '') && !c.cw.some((x) => x.state === '발효' || x.change), { n: c.n, cw: c.cw });
    // 독립 검토 2027-01-02: 지금 시각으로만 가르면 발효 시각 뒤 칸도 「예비」라, 낮에 발효될 강풍경보가 그날 브리핑에서 「관심」에 머문다 → 보는 칸의 시각으로 가른다
    const c2 = run([g1], '2026-10-01 10:30', '2026-10-01 12:00');
    ok('G3b 같은 상황 · 12시 칸(발효 시각부터): 발효 쪽 「강풍주의보」 — 정식 발표라 그 시각부터는 발효로 읽는다', JSON.stringify(c2.n.effective) === '["강풍주의보"]' && !c2.n.prelim.length, c2.n);
    ok('G3b 그날 하루 안내에는 둘 다: 발효 시각 앞 칸의 「예비」와 뒤 칸의 「발효」', c2.day.some((x) => x.name === '강풍주의보' && x.state === '예비' && !x.change) && c2.day.some((x) => x.name === '강풍주의보' && x.state === '발효'), c2.day);
    const gw = B('2026-10-01 10:00', [['경보 발표', '제주도(추자도)', '2026-10-01 12:00', '2일 오전(06시~12시)']]);
    const c3 = run([gw], '2026-10-01 10:30', '2026-10-01 12:00'), land3 = R.landSpot({ index: 10, band: '평소 수준', notices: I.dayNoticeSummary({ daily: { notices: c3.day } }) }, '2026-10-01');
    ok('G3c 아침에 발표된 낮 12시 발효 강풍경보: 그날 브리핑 관광지 단계는 「경계」(3) — 「관심」(1)으로 내려가지 않는다', land3.rank === 3 && land3.changes.some((x) => x.kind === 'prewarn' && !x.change) && land3.changes.some((x) => x.kind === 'warning'), land3);
    const d = run([g1], '2026-10-01 12:05', '2026-10-01 15:00');
    ok('G4 그 발효 시각 뒤: 발효 쪽 「강풍주의보」 · 다가오는 것 없음', JSON.stringify(d.n.effective) === '["강풍주의보"]' && !d.n.prelim.length, d.n);
    // G5 — 지금 특보의 해제 예고 날짜가 지나 화면에서는 이미 걸러진 뒤(통보문 계산은 해제 통보문이 올 때까지 발효로 둔다)에 새 발표가 왔다. 화면에 특보가 없으니 「예비특보」다(독립 검토 2027-01-02)
    const g5a = B('2026-10-01 10:00', [['주의보 발표', '제주도(추자도)', '2026-10-01 12:00', '1일 밤(18시~24시)']]);
    const g5b = B('2026-10-02 00:00', [['주의보 발표', '제주도(추자도)', '2026-10-02 02:00', '2일 오후(12시~18시)']]);
    const e = run([g5a, g5b], '2026-10-02 00:10', '2026-10-02 00:10');
    ok('G5 전제: 강풍 파일에는 지금 행과 기다리는 행이 둘 다 있다(통보문 계산은 그대로)', (() => { F._resetForTest(); const rows = F.rowsOf(require('../services/gale_status').compute([g5a, g5b], K('2026-10-02 00:10')).zones).filter((r) => r.zoneCd === CHUJA); return rows.length === 2 && rows.some((r) => r.src === 'bulletin') && rows.some((r) => r.src === 'bulletinReady'); })());
    ok('G5 화면에 지금 특보가 없으면(해제 예고 날짜 지남) 다가오는 것은 변경 표시 없이 「예비특보」', !e.n.effective.length && JSON.stringify(e.n.prelim) === '["강풍주의보"]' && !e.n.times.some((x) => x.change) && !e.cw.some((x) => x.change) && !e.day.some((x) => x.change), { n: e.n, cw: e.cw });
    // G6 — 등급이 같은 변경(보관 강풍 통보문에 실제로 많다: 「강풍주의보 변경」). 지금 규칙은 등급을 보지 않는다 — 특보가 있는 구역에 온 발효 전 발표·변경이면 「변경 예정」(사용자 2027-01-02 「특보가 있는 상태에서 … 변경이 나오면 그것은 변경」)
    const g6 = B('2026-10-01 14:00', [['주의보 변경', '제주도(추자도)', '2026-10-01 16:00', '3일 오전(06시~12시)']]);
    const f6 = run([g1, g6], '2026-10-01 15:00', '2026-10-01 15:00');
    ok('G6 등급이 같은 변경(주의보 발효 중 + 주의보 변경 16시): 발효 쪽·다가오는 쪽 모두 「강풍주의보」 · 다가오는 쪽에 변경 표시', JSON.stringify(f6.n.effective) === '["강풍주의보"]' && JSON.stringify(f6.n.prelim) === '["강풍주의보"]' && (f6.n.times.find((x) => x.state === '예비') || {}).change === true && !f6.n.times.some((x) => x.state === '발효' && x.change), f6.n);
}

console.log('\n[3] 브리핑 입력 — 바다 특보 나무에서 변경 표시');
const briefWarn = (id) => I.warningsFromTree(treeOf(CASES[id]), new Set([R.zoneKey(CASES[id].zone)]), CASES[id].now);
{
    const w1 = briefWarn('S1'), pre1 = w1.find((x) => x.state === '예비') || {};
    ok('S1: 발효 「주의보」(표시 없음) + 예비 상태 「경보」에 변경 표시', w1.length === 2 && w1.some((x) => x.state === '발효' && x.level === '주의보' && !x.change) && pre1.level === '경보' && pre1.change === true, w1);
    ok('S2: 발효 「경보」 하나 · 표시 없음', JSON.stringify(briefWarn('S2').map((x) => [x.state, x.level, !!x.change])) === '[["발효","경보",false]]', briefWarn('S2'));
    for (const id of ['S3', 'S4', 'S5']) { const pre = briefWarn(id).filter((x) => x.state === '예비'); ok(id + ': 예비 상태 하나 · 변경 표시 없음', pre.length === 1 && !pre[0].change, briefWarn(id)); }
    const pre6 = briefWarn('S6').find((x) => x.state === '예비') || {};
    ok('S6: 경보 → 주의보 변경에도 표시', pre6.level === '주의보' && pre6.change === true, briefWarn('S6'));
    const daily = { daily: { notices: [{ key: 'warning', name: '강풍경보', state: '예비', change: true, effective: { start: iso('2026-10-01 16:00'), range: false } }, { key: 'warning', name: '강풍주의보', state: '발효' }, { key: 'warning', name: '풍랑주의보', state: '예비' }] } };
    const ns = I.dayNoticeSummary(daily);
    ok('관광지 하루 특보 요약: 변경 표시가 상세 칸(detail)에 실린다 — 예비특보에는 없음', JSON.stringify(ns.prelim) === '["강풍경보","풍랑주의보"]' && ns.detail.find((x) => x.name === '강풍경보').change === true && !ns.detail.find((x) => x.name === '풍랑주의보').change && !ns.detail.find((x) => x.name === '강풍주의보').change, ns);
    const old = I.dayNoticeSummary({ notices: [{ key: 'warning', effective: [], prelim: ['강풍경보'], times: [{ name: '강풍경보', state: '예비', change: true }] }] });
    ok('하루 값이 없는 옛 응답 길에서도 변경 표시가 실린다', old.detail[0].change === true, old);
}

console.log('\n[4] 브리핑 글 — 「변경 예정」과 「예비특보」');
{
    const win = R.editionWindow('morning', K('2025-01-09 09:30'));
    const w1 = briefWarn('S1'), rows1 = R.seaWarnRows(w1, win), ev1 = R.warningEvents(w1, win);
    ok('「기상특보 현황」 표 행: 「풍랑경보 변경 예정」 | 「10:00 발효 예정」(예비특보 아님) + 발효 중 「풍랑주의보」', rows1.some((r) => r.name === '풍랑경보 변경 예정' && r.kind === 'prewarn' && r.change === true && /발효 예정$/.test(r.time)) && rows1.some((r) => r.name === '풍랑주의보' && r.kind !== 'prewarn') && !rows1.some((r) => /예비특보/.test(r.name)), rows1);
    const tbl1 = R.warnTable(rows1);
    // 한 특보구역 안에서 강풍 구역이 갈려 한 곳은 변경 예정, 한 곳은 예비특보 — 두 행이 다 남고 관광지 순서를 타지 않는다(독립 검토 2027-01-02: 열쇠에 change 가 없어 먼저 온 쪽 낱말만 남았다)
    const sp = (change, at) => ({ warnZone: '제주도북부앞바다', notices: { detail: [{ name: '강풍주의보', state: '예비', ...(change ? { change: true } : {}), effective: { start: iso(at), range: false } }] } });
    const lw = (list) => R.landWarnRows(list, win).map((r) => r.name).sort().join(' / ');
    ok('연안 특보 표: 같은 특보구역의 「변경 예정」과 「예비특보」가 둘 다 남는다 · 관광지 순서와 무관', lw([sp(true, '2025-01-09 16:00'), sp(false, '2025-01-09 21:00')]) === '강풍주의보 변경 예정 / 강풍주의보 예비특보' && lw([sp(false, '2025-01-09 21:00'), sp(true, '2025-01-09 16:00')]) === '강풍주의보 변경 예정 / 강풍주의보 예비특보', lw([sp(true, '2025-01-09 16:00'), sp(false, '2025-01-09 21:00')]));
    ok('표: 변경 예정 칸은 노랑(예비특보와 같은 색) · 한 줄 요약은 「변경 예정 1곳」', tbl1.rows.some((r) => r[1] && r[1].text === '풍랑경보 변경 예정' && r[1].rank === 1) && /변경 예정 1곳/.test(tbl1.short) && !/예비특보/.test(tbl1.short), tbl1);
    ok('특보 사건 글: 「… 풍랑경보 변경 예정 — … 발효 예정」', ev1.special.some((x) => x.kind === 'prewarn' && x.change === true && new RegExp('^' + ZONE + ' 풍랑경보 변경 예정 — .*발효 예정').test(x.title)) && !ev1.special.some((x) => /예비특보/.test(x.title)), ev1.special);
    ok('분석 문단 한 구절: 「풍랑경보 변경 예정이 있어」', R.warnPhrase(ev1.special) === '풍랑경보 변경 예정이 있어', R.warnPhrase(ev1.special));
    ok('한 구절 — 해제 예고·예비특보·변경 예정이 함께면 각자 낱말로', R.warnPhrase([{ kind: 'release', title: 'A 풍랑주의보 — 06~09시 해제 예고' }, { kind: 'prewarn', title: 'B 강풍주의보 예비특보 — 18시 발효 예정' }, { kind: 'prewarn', change: true, title: 'A 풍랑경보 변경 예정 — 03시 발효 예정' }]) === '풍랑주의보 해제 예고, 강풍주의보 예비특보와 풍랑경보 변경 예정이 있어',
        R.warnPhrase([{ kind: 'release', title: 'A 풍랑주의보 — 06~09시 해제 예고' }, { kind: 'prewarn', title: 'B 강풍주의보 예비특보 — 18시 발효 예정' }, { kind: 'prewarn', change: true, title: 'A 풍랑경보 변경 예정 — 03시 발효 예정' }]));
    // 해상 칸 근거(발효 예정 시각이 든 칸부터 — 판정은 예비특보와 같다)
    const pre1 = w1.find((x) => x.state === '예비'), s12 = K('2025-01-09 09:00'), cellA = R.slotOf({ warnings: [pre1] }, s12, s12 + 3 * 3600e3, { warnings: true }), cellB = R.slotOf({ warnings: [{ ...pre1, change: undefined }] }, s12, s12 + 3 * 3600e3, { warnings: true });
    const srcA = cellA.sources.find((x) => x.kind === 'warning') || {}, srcB = cellB.sources.find((x) => x.kind === 'warning') || {};
    ok('해상 칸 근거: 글은 「… 풍랑경보 변경 예정(발효 예정 시각 이후)」·상태 「변경 예정」 — 단계(rank)는 예비특보일 때와 같다', /풍랑경보 변경 예정\(발효 예정 시각 이후\)$/.test(srcA.label || '') && srcA.warn.state === '변경 예정' && /풍랑경보 예비특보\(발효 예정 시각 이후\)$/.test(srcB.label || '') && srcA.rank === srcB.rank && cellA.rank === cellB.rank, [srcA, srcB]);
    // 예비특보는 그대로
    for (const id of ['S3', 'S4']) { const rows = R.seaWarnRows(briefWarn(id), R.editionWindow('morning', CASES[id].now)); ok(id + ': 표 행은 「… 예비특보」 그대로(변경 예정 아님)', rows.length === 1 && /예비특보$/.test(rows[0].name) && !rows[0].change, rows); }
    // 연안(관광지)
    const td = '2026-10-01', notices = { effective: ['강풍주의보'], prelim: ['강풍경보', '풍랑주의보'], detail: [{ name: '강풍주의보', state: '발효' }, { name: '강풍경보', state: '예비', change: true, effective: { start: iso('2026-10-01 16:00'), range: false } }, { name: '풍랑주의보', state: '예비', effective: { start: iso('2026-10-01 18:00'), range: false } }] };
    const ls = R.landSpot({ name: '시험', notices, peakAt: iso('2026-10-01 15:00') }, td), txt = ls.changes.map((c) => c.text);
    ok('관광지 바뀐 요소: 「강풍경보 변경 예정(16:00 발효 예정)」 · 「풍랑주의보 예비특보(18:00 발효 예정)」', txt.some((t) => /^강풍경보 변경 예정\(.*발효 예정\)$/.test(t)) && txt.some((t) => /^풍랑주의보 예비특보\(.*발효 예정\)$/.test(t)) && !txt.some((t) => /강풍경보 예비특보/.test(t)), txt);
    const land = R.landWarnRows([{ warnZone: '제주도', notices }], { targetDate: td });
    ok('연안 특보 표 행: 「강풍경보 변경 예정」 · 「풍랑주의보 예비특보」 · 발효 중 「강풍주의보」', land.some((r) => r.name === '강풍경보 변경 예정' && r.change === true) && land.some((r) => r.name === '풍랑주의보 예비특보' && !r.change) && land.some((r) => r.name === '강풍주의보' && r.kind === 'on'), land);
    ok('[권고] 이유: 「강풍경보 변경이 예정돼 있어 …」 · 예비특보는 「… 예비특보가 있어 …」', R.landAdvice([{ kind: 'prewarn', change: true, name: '강풍경보' }], 1) === '강풍경보 변경이 예정돼 있어 연안 활동 시 관심이 요구됩니다.' && R.landAdvice([{ kind: 'prewarn', name: '풍랑주의보' }], 1) === '풍랑주의보 예비특보가 있어 연안 활동 시 관심이 요구됩니다.',
        [R.landAdvice([{ kind: 'prewarn', change: true, name: '강풍경보' }], 1), R.landAdvice([{ kind: 'prewarn', name: '풍랑주의보' }], 1)]);
    ok('단계는 낱말과 무관 — 변경 표시를 떼도 관광지 단계가 같다', R.landSpot({ name: '시험', notices: { ...notices, detail: notices.detail.map((d) => ({ ...d, change: undefined })) }, peakAt: iso('2026-10-01 15:00') }, td).rank === ls.rank, ls.rank);
}

console.log('\n[5] 화면 — 위험예측 시트·브리핑 화면이 같은 낱말을 쓰고 칠한다');
{
    const read = (p) => fs.readFileSync(path.join(__dirname, '../../client/js', p), 'utf8');
    const sheet = read('marine-life/risk-forecast/risk_sheet.js'), render = read('forecast/station-briefing/station_briefing_render.js'), basis = read('forecast/station-briefing/station_briefing_basis.js');
    ok('위험예측 관광지 시트: 변경 표시가 있으면 「변경 예정」(하루 안내 · 옛 길 · 바다 근거 줄)', sheet.includes("s.change?' 변경 예정':' 예비특보'") && sheet.includes("' 변경 예정'") && sheet.includes("r.change?name+' 변경 예정':'예비 '+name") && sheet.includes("r.change?'시부터 변경 예정)':'시부터 특보로 가정)'"));
    const sb = { window: {} }; require('vm').runInNewContext(render, sb);
    const H = sb.window.StationBriefingRender.highlightSegments, cls = (t) => JSON.parse(JSON.stringify(H(t, [], []).filter((x) => x.cls).map((x) => x.cls + ':' + x.text)));
    ok('브리핑 분석 문단: 「풍랑경보 변경 예정」이 예비특보와 같은 강조(노랑)로', JSON.stringify(cls('풍랑경보 변경 예정이 있어 상황 변화에 유의해야 합니다.')) === '["warn-pre:풍랑경보 변경 예정"]', cls('풍랑경보 변경 예정이 있어 상황 변화에 유의해야 합니다.'));
    ok('브리핑 [권고]: 「강풍경보 변경이 예정」까지 같은 강조', cls('강풍경보 변경이 예정돼 있어 연안 활동 시 관심이 요구됩니다.')[0] === 'warn-pre:강풍경보 변경이 예정', cls('강풍경보 변경이 예정돼 있어 연안 활동 시 관심이 요구됩니다.'));
    ok('브리핑 화면: 가로 표 칸·근거 줄의 색 규칙에 「변경 예정」(예비특보와 같은 단계 1)', render.includes('/예비특보|변경 예정|해제 뒤/.test(t)) return 1') && render.includes('( 예비특보| 변경 예정| 해제 뒤| 발효)?') && render.includes('/예비특보|변경 예정|해제 뒤/.test(tail) ? 1'));
    ok('브리핑 기준 설명에 「예비특보와 변경 예정」', basis.includes('예비특보와 변경 예정') && basis.includes('「변경 예정」'));
}

console.log('\n[6] 손대지 않은 것 — 통보문 계산·특보 카드·푸시 쪽 코드에 이 낱말·표시가 들어가지 않았다');
{
    const svc = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const files = ['services/bulletin_status.js', 'services/bulletin_live.js', 'services/bulletin_push.js', 'services/gale_status.js', 'services/gale_risk_feed.js', 'services/weather_alerts_tree.js', 'services/risk_time.js'].filter((f) => fs.existsSync(path.join(__dirname, '..', f)));
    const hit = files.filter((f) => /변경 예정|change:\s*true/.test(svc(f)));
    ok('통보문·강풍 계산·푸시·나무·시각 풀이 코드(' + files.length + '개)에 「변경 예정」·change 표시 없음', files.length >= 5 && hit.length === 0, hit);
    ok('브리핑 AI 지시문은 그대로 — 「변경 예정」 낱말이 없다', !/변경 예정/.test(svc('services/station_briefing_ai.js')));
}

console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
