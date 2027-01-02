#!/usr/bin/env node
'use strict';
// 통보문 강풍 → 위험예측 파일(services/gale_risk_feed.js) 검증 — node local_server/scripts/test_gale_risk_feed.js
//   통보문으로 계산한 육상 강풍특보가 위험예측(services/risk_store)이 읽는 꼴로 옳게 써지는지, 그리고 위험예측이 그것을 실제로 읽어
//   관광지 안내(발효 중·발표·발효·해제 예고 시각)로 내는지를 끝에서 끝까지 고정한다. 지어낸 통보문과 임시 폴더만 쓴다(실제 자료·푸시에 손대지 않는다).
//   2027-01-02 사용자 「더이상 mmis 수집은 하지않을거야」 — 종전에는 MMIS 수집기가 이 파일을 썼다(설계 services/bulletin_live.design.md §13.3).
//   [연계] services/gale_risk_feed.js · services/gale_status.js · services/risk_store.js · services/risk_time.js · scheduler.js(feedGale) · verify_all.sh SUITES
const fs = require('fs'), path = require('path'), os = require('os');
const F = require('../services/gale_risk_feed'), S = require('../services/gale_status'), T = require('../services/risk_time');
const G = require('../analysis/bulletin_survey/gale_survey');
const io = require('../services/risk_collector_io'), { createStore } = require('../services/risk_store');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✅', name); } else { fail++; console.log('  ❌ FAIL:', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 700)); } };
const ms = (s) => Date.parse(s.replace(' ', 'T') + ':00+09:00');
const kor = (s) => { const m = s.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/); return `${m[1]}년 ${m[2]}월 ${m[3]}일 ${m[4]}시 ${m[5]}분`; };
let seq = 0;
/** 지어낸 특보 통보문(scripts/test_gale_status.js 의 B 와 같은 꼴). kind = '강풍'|'태풍' */
const B = (stn, at, items, t6 = '', kind = '강풍') => ({ stn, office: stn, rpt: '6', result: { t1Title: `제10-${++seq}호`, tmFc: at + ':00.0', tmIn: at + ':00.0',
    t2: items.map((x, i) => `(${i + 1}) ${kind}${x[0]} : ${x[1]}`).join('<br>'), t3: items.map((x, i) => x[2] ? `(${i + 1}) ${kind}${x[0]} : ${kor(x[2])}` : '').filter(Boolean).join('<br>'),
    t4: items.map((x, i) => x[3] ? `(${i + 1}) ${kind}${x[0]}<br>o 해제 예고: ${x[3]}` : '').filter(Boolean).join('<br>'), t6 } });
const id = (head, name) => G.TABLE.find((z) => z.leaf && z.head === head && z.n === name).id;
const CHUJA = id('제주도', '추자도'), YEOSU = id('전남광주', '여수');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gale-feed-'));
const watchOf = (list, okMs, catching) => ({ bulletins: () => list, listsOkMs: () => okMs, catchingUp: () => !!catching });
const read = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'gale_warnings.json'), 'utf8')); } catch (_) { return null; } };
const beat = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'risk_forecast', 'gale_status.json'), 'utf8')).checkedAt; } catch (_) { return null; } };

console.log('\n[1] 행의 꼴 — 위험예측이 읽는 칸');
const a1 = [B('184', '2026-10-01 10:00', [['주의보 발표', '제주도(추자도)', '2026-10-01 12:00', '2일 오전(06시~12시)']])];
{
    const rows = F.rowsOf(S.compute(a1, ms('2026-10-01 12:30')).zones);
    ok('한 구역 한 행: 구역 번호·이름·등급·발표·발효·해제 예고', rows.length === 1 && rows[0].zoneCd === CHUJA && rows[0].zoneNm === '추자도' && rows[0].lvl === '주의보' && rows[0].live === true && rows[0].src === 'bulletin'
        && rows[0].tmFc === '2026.10.01 10:00' && rows[0].tmEf === '2026.10.01 12:00' && rows[0].clrNtcTm === '2일 오전(06시~12시)' && rows[0].tmEd === '', rows);
    ok('시각 글자는 KST', F.stamp(Date.UTC(2026, 9, 18, 3, 5)) === '2026.10.18 12:05' && F.stamp(Date.UTC(2026, 11, 31, 15, 0)) === '2027.01.01 00:00');
    const up = F.rowsOf(S.compute(a1, ms('2026-10-01 11:00')).zones);
    ok('발표됐지만 발효 전인 특보도 한 행(발효 시각이 함께 간다)', up.length === 1 && up[0].tmEf === '2026.10.01 12:00');
}
{
    const a2 = a1.concat([B('184', '2026-10-01 14:00', [['경보 변경', '제주도(추자도)', '2026-10-01 16:00', '2일 오전(06시~12시)']])]);
    const rows = F.rowsOf(S.compute(a2, ms('2026-10-01 15:00')).zones);
    ok('발효 중 주의보 + 발효 전 경보 변경 = 두 행(지금 것·기다리는 것)', rows.length === 2 && rows.map((r) => r.lvl).sort().join() === '경보,주의보' && rows.find((r) => r.lvl === '경보').tmEf === '2026.10.01 16:00', rows);
    ok('기다리는 행은 「다가오는 것」 표식(src …Ready) · 지금 것은 아니다', rows.find((r) => r.lvl === '경보').src === 'bulletinReady' && rows.find((r) => r.lvl === '주의보').src === 'bulletin', rows.map((r) => r.src));
    ok('발효 시각이 되면 한 행(경보 · 지금 것)', (() => { const r2 = F.rowsOf(S.compute(a2, ms('2026-10-01 16:00')).zones); return r2.length === 1 && r2[0].lvl === '경보' && r2[0].src === 'bulletin'; })());
    const tyThenGale = [B('184', '2026-08-20 10:00', [['주의보 발표', '제주도(추자도)', '2026-08-20 10:00']], '', '태풍'), B('184', '2026-08-21 04:00', [['주의보 변경', '제주도(추자도)', '2026-08-21 09:00']])];
    const tz = S.compute(tyThenGale, ms('2026-08-21 05:00')).zones, tr = F.rowsOf(tz);
    ok('태풍특보 중에 기다리는 강풍: 다가오는 행 하나(지금 발효로 보이지 않는다)', Object.values(tz)[0].kind === '태풍' && !!Object.values(tz)[0].next && tr.length === 1 && tr[0].src === 'bulletinReady' && tr[0].tmEf === '2026.08.21 09:00', [tz, tr]);
    const inland = F.rowsOf(S.compute([B('109', '2026-10-01 10:00', [['주의보 발표', '경기도(광명)', '2026-10-01 10:00']])], ms('2026-10-01 11:00')).zones);
    ok('지도용으로 고르지 않은 구역도 쓴다(거르지 않는다)', inland.length === 1 && inland[0].zoneNm === '광명' && !S.SELECTED.has(inland[0].zoneCd), inland);
    const a3 = a2.concat([B('184', '2026-10-02 05:00', [['경보 해제', '제주도(추자도)', '2026-10-02 07:00']])]);
    const rel = F.rowsOf(S.compute(a3, ms('2026-10-02 06:00')).zones);
    ok('해제 통보문이 나온 특보: 해제 예고 칸에 그 해제 시각(분 단위)', rel.length === 1 && rel[0].lvl === '경보' && rel[0].clrNtcTm === '2026.10.02 07:00', rel);
    ok('해제 시각이 지나면 행이 없다', F.rowsOf(S.compute(a3, ms('2026-10-02 07:00')).zones).length === 0);
}
{
    const ty = [B('184', '2026-08-20 10:00', [['주의보 발표', '제주도(추자도)', '2026-08-20 10:00']], '', '태풍')];
    ok('육지 태풍특보는 강풍 행이 아니다(종전 MMIS 도 강풍 행만 골랐다)', Object.keys(S.compute(ty, ms('2026-08-20 11:00')).zones).length === 1 && F.rowsOf(S.compute(ty, ms('2026-08-20 11:00')).zones).length === 0);
    const cut = [B('184', '2026-10-01 10:00', [], 'o 강풍주의보 : 제주도(추자도)')];
    const rows = F.rowsOf(S.compute(cut, ms('2026-10-01 11:00')).zones);
    ok('보관 기간보다 먼저 시작한 특보: 발표·발효 시각을 지어내지 않는다(빈칸)', rows.length === 1 && rows[0].tmFc === '' && rows[0].tmEf === '', rows);
}

console.log('\n[2] 쓰기 — 바뀔 때만 본문, 확인 시각은 매번, 못 받는 중이면 아무것도 안 쓴다');
{
    const dir = tmp(), now = ms('2026-10-01 12:30'); F._resetForTest();
    const r1 = F.save({ watch: watchOf(a1, now - 60e3), dir, now });
    ok('처음: 본문과 확인 시각을 쓴다', r1.wrote === true && r1.count === 1 && read(dir).rows.length === 1 && read(dir).count === 1 && read(dir).savedAt === new Date(now).toISOString() && beat(dir) === new Date(now).toISOString(), [r1, read(dir)]);
    const r2 = F.save({ watch: watchOf(a1, now), dir, now: now + 60e3 });
    ok('같은 내용: 본문은 그대로(바뀐 때 그대로), 확인 시각만 새로', r2.wrote === false && read(dir).savedAt === new Date(now).toISOString() && beat(dir) === new Date(now + 60e3).toISOString(), [r2, beat(dir)]);
    const r3 = F.save({ watch: watchOf(a1, now - 10 * 60e3), dir, now: now + 120e3 });
    ok('통보문 목록을 10분 넘게 못 받음: 안 쓴다 — 확인 시각이 멈춘다(위험예측이 낡음으로 본다)', r3.skipped === 'stale' && beat(dir) === new Date(now + 60e3).toISOString(), r3);
    const r4 = F.save({ watch: watchOf(a1, now + 120e3, true), dir, now: now + 180e3 });
    ok('끊긴 동안을 보충하는 중: 안 쓴다', r4.skipped === 'stale' && beat(dir) === new Date(now + 60e3).toISOString(), r4);
    const r5 = F.save({ watch: watchOf([], now + 240e3), dir, now: now + 240e3 });
    ok('특보가 없어지면 0행으로 쓴다(옛 행이 남지 않는다)', r5.wrote === true && r5.count === 0 && read(dir).rows.length === 0, r5);
    fs.rmSync(path.join(dir, 'gale_warnings.json'));
    const r6 = F.save({ watch: watchOf([], now + 300e3), dir, now: now + 300e3 });
    ok('파일이 사라졌으면 내용이 같아도 다시 쓴다', r6.wrote === true && read(dir).rows.length === 0, r6);
    F._resetForTest();
    const r7 = F.save({ watch: watchOf([B('184', '2026-10-01 10:00', [['주의보 발표', '제주도(없는구역)', '2026-10-01 10:00']])], now + 360e3), dir, now: now + 360e3 });
    ok('모르는 구역 이름은 개수를 돌려준다(조용히 넘기지 않는다)', r7.unknown === 1 && r7.count === 0, r7);
    // 계산이 던지면 확인 시각을 새로 쓰지 않는다 — 쓰면 계산이 계속 실패해도 옛 강풍이 「정상」으로 보인다(독립 검토 2027-01-02)
    const before = beat(dir); let threw = '';
    try { F.save({ status: { STALE_MS: S.STALE_MS, compute: () => { throw new Error('계산 고장'); } }, watch: watchOf(a1, now + 420e3), dir, now: now + 420e3 }); } catch (e) { threw = e.message; }
    ok('계산이 던지면: 그대로 던지고(스케줄러가 「안 됨」으로 적는다) 확인 시각·본문은 그대로', threw === '계산 고장' && beat(dir) === before && read(dir).savedAt !== new Date(now + 420e3).toISOString(), [threw, before, beat(dir)]);
    fs.rmSync(dir, { recursive: true, force: true });
}

console.log('\n[3] 위험예측의 시각 풀이가 이 행을 읽는다');
{
    const now = ms('2026-10-01 12:30'), end = ms('2026-10-02 21:00');
    const row = F.rowsOf(S.compute(a1, now).zones)[0];
    const w = (t) => T.warningAt(Object.assign({}, row, { type: '강풍', level: row.lvl, preliminary: false }), new Date(ms(t)).toISOString(), now, end, { assumePreliminary: false });
    ok('해제 예고(2일 오전) 전 칸은 발효 · 그 날이 지나면 없음', w('2026-10-01 15:00').state === '발효' && w('2026-10-02 09:00').state === '발효' && w('2026-10-03 00:00') === null, [w('2026-10-01 15:00'), w('2026-10-03 00:00')]);
    const a3 = a1.concat([B('184', '2026-10-02 05:00', [['주의보 해제', '제주도(추자도)', '2026-10-02 07:00']])]);
    const n2 = ms('2026-10-02 06:00'), r2 = F.rowsOf(S.compute(a3, n2).zones)[0];
    const w2 = (t) => T.warningAt(Object.assign({}, r2, { type: '강풍', level: r2.lvl, preliminary: false }), new Date(ms(t)).toISOString(), n2, end, { assumePreliminary: false });
    ok('해제 시각이 정해진 특보: 그 시각 전 칸까지만 발효', w2('2026-10-02 06:30').state === '발효' && w2('2026-10-02 07:00') === null && w2('2026-10-02 09:00') === null, [w2('2026-10-02 06:30'), w2('2026-10-02 07:00')]);
}

console.log('\n[4] 끝에서 끝까지 — 통보문 → 쓰기 → 위험예측 저장소가 관광지 안내로 낸다');
{
    const td = tmp(), tdata = path.join(td, 'data'), trisk = path.join(tdata, 'risk_forecast'), tcfg = path.join(td, 'config'), tcl = path.join(td, 'client');
    const now = ms('2026-10-01 12:30');
    const write = (base, file, value) => io.write(path.join(base, file), value);
    write(tcfg, 'risk_spots.json', { _about: { hash: 'test' }, spots: [
        { id: 'one', name: '추자 관광지', lat: 33.9, lon: 126.3, sgg_name: '제주특별자치도 제주시', major: 92, warnZone: '제주도북부앞바다', galeZone: '추자도', beach: false, station: null, coastCell: '92-1', ripBeach: null, hazard: { count: 0, zones: [] }, geometry: { type: 'Polygon', coordinates: [] } },
        { id: 'two', name: '여수 관광지', lat: 34.7, lon: 127.7, sgg_name: '전라남도 여수시', major: 92, warnZone: '남해서부앞바다', galeZone: '여수', beach: false, station: null, coastCell: '92-1', ripBeach: null, hazard: { count: 0, zones: [] }, geometry: { type: 'Polygon', coordinates: [] } }] });
    write(tcl, 'assets/warn_zones.geojson', { features: [] }); write(tcl, 'assets/warn_zones_land_coastal.geojson', { features: [{ properties: { name: '추자도' } }, { properties: { name: '여수' } }] });
    write(tdata, 'weather_alerts.json', { updatedAt: new Date(now).toISOString(), current: {} });
    write(tdata, 'zone_forecasts.json', { updatedAt: new Date(now).toISOString(), data: { 92: [] } });
    write(trisk, 'events_202610.json', { month: '2026-10', collectedAt: new Date(now).toISOString(), events: [] });
    F._resetForTest();
    const r = F.save({ watch: watchOf(a1, now - 30e3), dir: tdata, now });
    const st = createStore({ dir: trisk, dataDir: tdata, configDir: tcfg, clientDir: tcl, clock: () => now });
    const src = st.sources(true).gale, one = st.coastWarnings('one'), two = st.coastWarnings('two');
    ok('위험예측이 강풍 자료를 「정상」으로 본다(확인 시각 · 행 수 · 이름 안 맞는 행 0)', r.wrote && src.status === 'ok' && src.rows === 1 && src.unmatched === 0 && src.checkedAt === new Date(now).toISOString(), src);
    const g = one.warnings.find((x) => x.type === '강풍');
    ok('그 구역 관광지: 강풍주의보 발효 + 발표·발효·해제 예고 시각', !!g && g.name === '강풍주의보' && g.state === '발효' && g.source === 'gale' && /2026-10-01T10:00/.test(g.issued.start) && /2026-10-01T12:00/.test(g.effective.start)
        && g.release.range === true && /2026-10-02T06:00/.test(g.release.start) && /2026-10-02T12:00/.test(g.release.end), g);
    ok('다른 구역 관광지에는 없다', !two.warnings.some((x) => x.type === '강풍'), two);
    const d = st.coastDetail('one', '2026-10-01T15:00:00+09:00');
    ok('관광지 상세의 특보 안내에 「강풍주의보」(발효 쪽)', JSON.stringify(d.notices).includes('강풍주의보') && !d.missing.includes('gale'), d.notices);
    // 10분 뒤 — 확인 시각이 그대로면 낡음
    const late = createStore({ dir: trisk, dataDir: tdata, configDir: tcfg, clientDir: tcl, clock: () => now + 11 * 60e3 });
    ok('확인 시각이 10분 넘게 멈추면 위험예측이 강풍을 「낡음」으로 본다 — 안내에서 빼고 자료 없음을 알린다', late.sources(true).gale.status === 'stale' && !late.coastWarnings('one').warnings.some((x) => x.type === '강풍'), late.sources(true).gale);
    // 발효 전인 경보 변경(16시) — 15시에는 발효 쪽에 주의보만, 경보는 다가오는 쪽에(지금 「강풍경보 발효」로 보이지 않는다)
    const a2e = a1.concat([B('184', '2026-10-01 14:00', [['경보 변경', '제주도(추자도)', '2026-10-01 16:00', '2일 오전(06시~12시)']])]), n2 = ms('2026-10-01 15:00');
    F._resetForTest(); F.save({ watch: watchOf(a2e, n2 - 30e3), dir: tdata, now: n2 });
    const st2 = createStore({ dir: trisk, dataDir: tdata, configDir: tcfg, clientDir: tcl, clock: () => n2 });
    const wn = (st2.coastDetail('one', '2026-10-01T15:00:00+09:00').notices || []).find((x) => x.key === 'warning') || {};
    ok('발효 전인 경보 변경: 발효 쪽은 「강풍주의보」뿐 · 「강풍경보」는 다가오는 쪽', JSON.stringify(wn.effective) === '["강풍주의보"]' && JSON.stringify(wn.prelim) === '["강풍경보"]', wn);
    fs.rmSync(td, { recursive: true, force: true });
}

console.log('\n[4-2] 관광지의 강풍 구역 이름 — 맞는 곳과 안 맞는 곳(알려 둔 빈칸을 숫자로 붙잡아 둔다)');
{
    //   위험예측은 관광지의 강풍 구역 이름(risk_spots.galeZone)과 행의 구역 이름이 **글자가 같을 때만** 붙인다(risk_store.galeFor).
    //   통보문(그리고 종전 MMIS)은 말단 구역 이름(강릉평지·인천남부·제주시북부 …)으로 오는데, 관광지 표에는 부모·옛 이름(강릉·인천·제주시(산지제외) …)이 섞여 있다.
    //   → 그 관광지에는 강풍이 붙지 않는다. MMIS 때도 같았다(운영 2027-01-02 13:16 KST — 강릉평지·속초평지·삼척평지·제주시북부·울릉도.독도에 강풍주의보가 있는데
    //     강릉·속초·삼척·제주시(산지제외)·울릉도독도 관광지 상세에는 강풍이 없었고, 영덕·포항·고성평지에는 있었다). 이번 작업에서 고치지 않았다 — 어느 말단 구역으로 볼지는 따로 정할 일.
    const spots = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'coastal_safety', 'risk_spots.json'), 'utf8')).spots, nm = (s) => String(s || '').replace(/\./g, '·').replace(/\s/g, '');
    const leaf = new Set(G.TABLE.filter((z) => z.leaf).map((z) => nm(z.n))), cnt = {};
    for (const s of spots) if (s.galeZone) cnt[s.galeZone] = (cnt[s.galeZone] || 0) + 1;
    const hit = Object.keys(cnt).filter((g) => leaf.has(nm(g))), miss = Object.keys(cnt).filter((g) => !leaf.has(nm(g))), sum = (a) => a.reduce((x, g) => x + cnt[g], 0);
    ok('관광지 1,354곳: 이름 36가지(868곳)는 말단 구역 이름과 맞고, 18가지(485곳)는 안 맞는다 — 숫자가 바뀌면 설계 문서 §13.3 도 고칠 것', spots.length === 1354 && hit.length === 36 && sum(hit) === 868 && miss.length === 18 && sum(miss) === 485, { hit: hit.length, hitSpots: sum(hit), miss: miss.map((g) => g + ':' + cnt[g]) });
}

console.log('\n[5] 실제 통보문(2년 치 보관 자료) — 쓴 행을 위험예측의 두 시각 풀이가 모두 읽는다');
{
    const all = G.load(['raw_2024', 'raw', 'raw_gale']).filter((b) => String(b.rpt) === '6');
    const W = require('../services/marine_fusion').warnTime;
    let rowsN = 0, bad = 0, times = 0; const ex = [];
    // 달마다 하루(15일 12시)에 계산 — 그 시각까지 들어온 통보문만
    for (let y = 2025; y <= 2026; y++) for (let m = 1; m <= 12; m++) {
        const now = Date.parse(`${y}-${String(m).padStart(2, '0')}-15T12:00:00+09:00`);
        const list = all.filter((b) => { const t = Date.parse(String(b.result.tmIn).slice(0, 19).replace(' ', 'T') + '+09:00'); return t <= now && t > now - 14 * 86400e3; });
        times++;
        for (const row of F.rowsOf(S.compute(list, now).zones)) {
            rowsN++;
            const anchor = row.tmFc ? T.parseMmisTime(row.tmFc, now) : { start: now };
            const okFc = !row.tmFc || (anchor && W(row.tmFc, now)), okEf = !row.tmEf || (T.parseMmisTime(row.tmEf, anchor.start) && W(row.tmEf, anchor.start)), okClr = !row.clrNtcTm || (T.parseMmisTime(row.clrNtcTm, anchor.start) && W(row.clrNtcTm, anchor.start));
            if (!(okFc && okEf && okClr && row.zoneNm && /^(주의보|경보)$/.test(row.lvl))) { bad++; if (ex.length < 5) ex.push(row); }
        }
    }
    ok(`${times}개 시각 · 행 ${rowsN}개 — 이름·등급이 있고 발표·발효·해제 예고 글을 두 풀이가 모두 읽는다(못 읽은 행 0)`, rowsN > 0 && bad === 0, { rowsN, bad, ex });
}

console.log('\n[6] 코드 연결 — 스케줄러 · 수집기');
{
    const sch = fs.readFileSync(path.join(__dirname, '..', 'scheduler.js'), 'utf8'), feed = fs.readFileSync(path.join(__dirname, '..', 'services', 'gale_risk_feed.js'), 'utf8');
    ok('스케줄러: 통보문을 다 받은 회차 바로 뒤에 쓴다', /\.then\(bulletinGate\)[^\n]*\n\s*\.then\(feedGale\)/.test(sch));
    const fn = sch.slice(sch.indexOf('function feedGale()'), sch.indexOf('function runWarningCycle()'));
    ok('스케줄러: 그 걸음은 통째로 try/catch — 던지지 않는다(특보 계산 사슬 한가운데)', /^function feedGale\(\) \{\s+try \{[\s\S]+\} catch \(err\) \{[^}]+\}\s+\}\s/.test(fn) && !/\bthrow\b/.test(fn) && !/\breturn\b/.test(fn), fn.slice(0, 200));
    ok('쓰는 파일은 MMIS 쪽 파일을 부르지 않는다', !/marine_warning_crawler|marine_client|gale_warning_store|bulletin_compare/.test((feed.match(/require\([^)]*\)/g) || []).join(' ')));
    const cr = path.join(__dirname, '..', 'marine_warning_crawler.js');
    ok('MMIS 수집기는 강풍 파일을 쓰지 않는다(두 자료가 같은 파일을 번갈아 덮지 않게)', !fs.existsSync(cr) || !/galeStore|gale_warning_store'\)/.test(fs.readFileSync(cr, 'utf8').replace(/\/\/[^\n]*/g, '')));
}

console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
