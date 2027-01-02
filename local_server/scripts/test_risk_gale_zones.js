#!/usr/bin/env node
'use strict';
// 관광지 → 강풍 특보구역 번호 표(config/coastal_safety/risk_spot_gale_zones.json) 검증 — node local_server/scripts/test_risk_gale_zones.js
//   위험예측·브리핑은 관광지마다 「이곳에 강풍주의보」를 붙인다. 2027-01-02 까지는 구역 **이름**이 글자가 같을 때만 붙여서
//   1,354곳 가운데 485곳이 안 붙고(통보문 「강릉평지」 ↔ 표 「강릉」) 48곳이 이름만 같은 다른 지역과 붙었다(강원 고성 39곳 ↔ 경남 고성 · 옹진 섬 9곳).
//   지금은 관광지 좌표가 어느 구역 그림 안인지로 정한 **번호** 표로 붙인다(사용자 2027-01-02 「1번은 추천대로.」).
//   이 검사는 ① 표가 낡지 않았는지(다시 계산한 것과 글자까지 같다) ② 붙이는 규칙 셋 ③ 틀리게 붙던 곳이 바로잡혔고 맞던 곳은 그대로인지
//   ④ 위치로 정한 구역이 관광지의 행정구역 이름과 어긋나지 않는지(다른 근거로 한 번 더) ⑤ 위험예측 저장소가 실제로 번호로 붙이는지를 본다.
//   지어낸 강풍 행과 임시 폴더만 쓴다(운영 자료·푸시에 손대지 않는다).
//   [연계] scripts/build_risk_gale_zones.js · services/risk_store.js(galeFor·coastWarnings) · analysis/bulletin_survey/gale_survey.js(구역표) · verify_all.sh SUITES
const fs = require('fs'), path = require('path'), os = require('os');
const B = require('./build_risk_gale_zones'), G = require('../analysis/bulletin_survey/gale_survey'), S = require('../services/gale_status');
const io = require('../services/risk_collector_io'), { createStore } = require('../services/risk_store');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✅', name); } else { fail++; console.log('  ❌ FAIL:', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 900)); } };
const CFG = path.join(__dirname, '..', 'config', 'coastal_safety');
const spots = JSON.parse(fs.readFileSync(path.join(CFG, 'risk_spots.json'), 'utf8')).spots;
const saved = fs.readFileSync(B.OUT, 'utf8'), table = JSON.parse(saved);
const zoneOf = (s) => table.spots[s.id], nameOf = (s) => table.zoneNames[zoneOf(s)];
const idOf = (head, n) => G.TABLE.find((z) => z.leaf && z.head === head && z.n === n).id;

console.log('\n[1] 표가 낡지 않았다 — 지금 관광지 표·강풍 지도로 다시 계산한 것과 글자까지 같다');
{
    const again = B.build();
    ok('저장된 표 = 다시 계산한 표(다르면 node local_server/scripts/build_risk_gale_zones.js 를 돌릴 것)', B.text(again) === saved, { saved: table._about, again: again._about });
    ok('관광지 1,354곳 모두 번호가 있고 남는 번호가 없다', spots.length === 1354 && spots.every((s) => zoneOf(s)) && Object.keys(table.spots).length === spots.length, Object.keys(table.spots).length);
    ok('번호는 모두 강풍 상태 계산이 고른 82곳 안이고, 이름은 통보문 구역표의 이름과 같다', Object.keys(table.zoneNames).length === 82 && Object.entries(table.zoneNames).every(([i, n]) => S.SELECTED.has(i) && G.BY_ID.get(i).leaf && G.BY_ID.get(i).n === n));
    ok('구역 그림 안 1,180곳 + 가장 가까운 구역 174곳 = 1,354곳 · 가장 먼 곳도 한도(3km) 안(1,127m)', table._about.inside === 1180 && table._about.nearest === 174 && table._about.nearestMaxM === 1127 && table._about.nearestMaxM < B.MAX_M, table._about);
}

console.log('\n[2] 붙이는 규칙 — 작은 그림으로');
{
    // 가로 0.1도 × 세로 0.1도 네모 둘(A 서쪽 · B 동쪽, 사이가 0.02도 ≈ 1.8km 떨어짐). A 에는 가운데 구멍이 있다
    const sq = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
    const A = { properties: { id: 'LA', name: '가' }, geometry: { type: 'Polygon', coordinates: [sq(127.0, 35.0, 127.1, 35.1), sq(127.04, 35.04, 127.06, 35.06)] } };
    const Bz = { properties: { id: 'LB', name: '나' }, geometry: { type: 'MultiPolygon', coordinates: [[sq(127.12, 35.0, 127.22, 35.1)]] } };
    const r = B.assign([{ id: 'in', lon: 127.02, lat: 35.02 }, { id: 'hole', lon: 127.05, lat: 35.05 }, { id: 'gapA', lon: 127.105, lat: 35.05 }, { id: 'gapB', lon: 127.117, lat: 35.05 }, { id: 'inB', lon: 127.2, lat: 35.09 }], [A, Bz]);
    ok('그림 안이면 그 구역', r.spots.in === 'LA' && r.spots.inB === 'LB' && r.inside === 2, r.spots);
    ok('구멍 안은 「안」이 아니다 — 가장 가까운 테두리(구멍 테두리)로 붙인다', r.spots.hole === 'LA' && r.nearest.some((o) => o.id === 'hole' && o.m > 800 && o.m < 1200), r.nearest);
    ok('두 구역 사이: 테두리가 더 가까운 쪽', r.spots.gapA === 'LA' && r.spots.gapB === 'LB', r.spots);
    let msg = ''; try { B.assign([{ id: 'far', name: '먼 섬', lon: 128.0, lat: 35.05 }], [A, Bz]); } catch (e) { msg = e.message; }
    ok('한도(3km)보다 멀면 조용히 붙이지 않고 멈춘다(관광지 이름과 거리를 적는다)', /먼 섬/.test(msg) && /나 \d+m/.test(msg), msg);
}

console.log('\n[3] 틀리게 붙던 곳이 바로잡혔고, 맞던 곳은 그대로다');
{
    const nm = (s) => String(s || '').replace(/[.·\s]/g, '');
    const leafIds = new Map(); for (const z of G.TABLE) if (z.leaf) { const k = nm(z.n); if (!leafIds.has(k)) leafIds.set(k, []); leafIds.get(k).push(z.id); }
    // 옛 이름이 맨 아래 구역 이름과 같던 곳 — 그 구역 그대로인가
    const had = spots.filter((s) => s.galeZone && leafIds.has(nm(s.galeZone))), keep = had.filter((s) => leafIds.get(nm(s.galeZone)).includes(zoneOf(s))), moved = had.filter((s) => !leafIds.get(nm(s.galeZone)).includes(zoneOf(s)));
    const kinds = {}; for (const s of moved) { const k = s.galeZone + '→' + nameOf(s); kinds[k] = (kinds[k] || 0) + 1; }
    ok('옛 이름이 맨 아래 구역과 같던 889곳 가운데 841곳은 같은 구역 그대로', had.length === 889 && keep.length === 841, { had: had.length, keep: keep.length });
    ok('바뀐 48곳은 이름만 같던 다른 지역뿐 — 강원 고성 39(→고성평지) · 옹진 섬 9(→백령도.대청도 8 · 연평도.우도 1)', JSON.stringify(Object.entries(kinds).sort()) === JSON.stringify([['고성→고성평지', 39], ['옹진→백령도.대청도', 8], ['옹진→연평도.우도', 1]]), kinds);
    ok('옛 이름이 어느 맨 아래 구역과도 안 맞던 464곳(강릉·인천·제주시(산지제외) …)도 모두 붙었다', spots.filter((s) => s.galeZone && !leafIds.has(nm(s.galeZone))).length === 464 && spots.filter((s) => !s.galeZone).length === 1);
    const GW = idOf('강원도', '고성평지'), GWm = idOf('강원도', '고성산지'), GN = idOf('경상남도', '고성');
    const gw = spots.filter((s) => /^강원.*고성군/.test(s.sgg_name)), gn = spots.filter((s) => /^경상남도 고성군/.test(s.sgg_name));
    ok('강원 고성군 관광지 44곳은 강원 고성(평지·산지)에만, 경남 고성군 관광지 9곳은 경남 고성에만', gw.length === 44 && gw.every((s) => [GW, GWm].includes(zoneOf(s))) && gn.length === 9 && gn.every((s) => zoneOf(s) === GN), { gw: gw.length, gn: gn.length });
    const by = (re) => spots.filter((s) => re.test(s.name));
    ok('백령도·대청도 관광지 → 백령도.대청도 · 연평도 → 연평도.우도 · 추자도 → 추자도', by(/백령도|대청도/).length >= 4 && by(/백령도|대청도/).every((s) => nameOf(s) === '백령도.대청도') && by(/^연평도/).every((s) => nameOf(s) === '연평도.우도') && by(/^추자도/).length === 2 && by(/^추자도/).every((s) => nameOf(s) === '추자도'));
    const cnt = (sgg) => { const o = {}; for (const s of spots) if (s.sgg_name.includes(sgg)) o[nameOf(s)] = (o[nameOf(s)] || 0) + 1; return o; };
    ok('강릉시 관광지는 강릉평지·강릉산지로 갈린다(옛 이름 「강릉」은 어느 통보문 구역과도 안 맞았다)', Object.keys(cnt('강릉시')).sort().join() === '강릉산지,강릉평지', cnt('강릉시'));
    // 양양: 기상청 구역 그림에서 낙산·하조대 쪽 바닷가는 「양양산지」 그림 안이다(양양읍내·남애항은 「양양평지」) — 옛 표도 이 15곳을 「양양평지」와 다른 이름(「양양」)으로 갈라 두었다
    const yy = cnt('양양군');
    ok('양양군 37곳: 양양평지 22 · 양양산지 15(낙산·하조대 쪽 — 기상청 구역 그림 그대로)', yy['양양평지'] === 22 && yy['양양산지'] === 15, yy);
}

console.log('\n[4] 다른 근거로 한 번 더 — 위치로 정한 구역이 관광지의 행정구역 이름과 어긋나지 않는다');
{
    // 구역 이름에서 「평지·산지·동부…」 꼬리와 괄호를 뗀 앞 두 글자가 시군구 이름에 들어 있는가(강릉평지 → 「강릉」 ⊂ 「강원특별자치도 강릉시」)
    const stem = (n) => n.replace(/[.·\s]/g, '').replace(/\(.*\)/g, '').slice(0, 2);
    const odd = spots.filter((s) => !s.sgg_name.replace(/\s/g, '').includes(stem(nameOf(s)))), kinds = {};
    for (const s of odd) { const k = s.sgg_name + '→' + nameOf(s); kinds[k] = (kinds[k] || 0) + 1; }
    // 알려 둔 12곳: 옹진군의 서해5도 9(구역 이름이 섬 이름) · 제주시 추자도 2 · 수룡항 포구 1(원본 표의 시군구는 보령시인데 좌표는 홍성서부 그림 안)
    ok('어긋나는 곳은 알려 둔 12곳뿐(서해5도 9 · 추자도 2 · 수룡항 포구 1) — 늘면 새로 잘못 붙은 곳이 생긴 것', JSON.stringify(Object.entries(kinds).sort()) === JSON.stringify([['인천광역시 옹진군→백령도.대청도', 8], ['인천광역시 옹진군→연평도.우도', 1], ['제주특별자치도 제주시→추자도', 2], ['충청남도 보령시→홍성서부', 1]]), kinds);
}

console.log('\n[5] 위험예측 저장소가 실제로 번호로 붙인다(진짜 관광지 표 + 지어낸 강풍 행)');
{
    const td = fs.mkdtempSync(path.join(os.tmpdir(), 'risk-gale-zones-')), tdata = path.join(td, 'data'), trisk = path.join(tdata, 'risk_forecast'), tcl = path.join(td, 'client');
    const now = Date.parse('2026-10-01T12:30:00+09:00'), write = (base, file, value) => io.write(path.join(base, file), value);
    const row = (zoneCd) => ({ src: 'bulletin', live: true, zoneCd, zoneNm: G.BY_ID.get(zoneCd).n, lvl: '주의보', tmFc: '2026.10.01 10:00', tmEf: '2026.10.01 12:00', tmEd: '', clrNtcTm: '' });
    write(tcl, 'assets/warn_zones.geojson', { features: [] });
    write(tdata, 'weather_alerts.json', { updatedAt: new Date(now).toISOString(), current: {} });
    write(tdata, 'zone_forecasts.json', { updatedAt: new Date(now).toISOString(), data: { 92: [] } });
    write(trisk, 'events_202610.json', { month: '2026-10', collectedAt: new Date(now).toISOString(), events: [] });
    write(trisk, 'gale_status.json', { checkedAt: new Date(now).toISOString() });
    const gales = (st, s) => st.coastWarnings(s.id).warnings.filter((x) => x.type === '강풍').map((x) => x.name);
    const store = (rows) => { write(tdata, 'gale_warnings.json', { savedAt: new Date(now).toISOString(), rows }); return createStore({ dir: trisk, dataDir: tdata, configDir: CFG, clientDir: tcl, clock: () => now }); };
    const gw = spots.find((s) => /^강원.*고성군/.test(s.sgg_name)), gn = spots.find((s) => /^경상남도 고성군/.test(s.sgg_name)), gr = spots.find((s) => s.sgg_name.includes('강릉시') && nameOf(s) === '강릉평지'), bn = spots.find((s) => /백령도/.test(s.name));
    try {
        const a = store([row(idOf('경상남도', '고성'))]);
        ok('경남 고성 강풍주의보: 경남 고성 관광지에만 붙고 강원 고성 관광지에는 안 붙는다(종전에는 강원 쪽에 붙었다)', gales(a, gn).join() === '강풍주의보' && gales(a, gw).length === 0 && a.sources(true).gale.unmatched === 0, [gales(a, gn), gales(a, gw)]);
        const b = store([row(idOf('강원도', '고성평지')), row(idOf('강원도', '강릉평지')), row(idOf('서해5도', '백령도.대청도'))]);
        ok('강원 고성평지 · 강릉평지 · 백령도.대청도 강풍주의보: 그 관광지에 붙는다(종전에는 셋 다 안 붙었다)', gales(b, gw).join() === '강풍주의보' && gales(b, gr).join() === '강풍주의보' && gales(b, bn).join() === '강풍주의보' && gales(b, gn).length === 0, [gales(b, gw), gales(b, gr), gales(b, bn), gales(b, gn)]);
        ok('관광지의 강풍 구역 이름(zones.gale)도 번호 표에서 나온다', b.coastWarnings(gw.id).zones.gale === '고성평지' && b.coastWarnings(gr.id).zones.gale === '강릉평지' && b.coastWarnings(gn.id).zones.gale === '고성', [b.coastWarnings(gw.id).zones, b.coastWarnings(gn.id).zones]);
        const inland = { src: 'bulletin', live: true, zoneCd: 'L0000000', zoneNm: '표에 없는 구역', lvl: '주의보', tmFc: '2026.10.01 10:00', tmEf: '', tmEd: '', clrNtcTm: '' };
        ok('표에 없는 구역의 행은 어느 관광지에도 안 붙고 「표에 없는 행」 수로 드러난다', store([inland]).sources(true).gale.unmatched === 1 && gales(store([inland]), gw).length === 0);
    } finally { fs.rmSync(td, { recursive: true, force: true }); }
}

console.log('\n[6] 서버 코드가 옛 이름 칸으로 강풍을 맞추지 않는다');
{
    const src = fs.readFileSync(path.join(__dirname, '..', 'services', 'risk_store.js'), 'utf8');
    ok('risk_store 에 관광지 옛 이름 칸(galeZone)·옛 육지 구역 그림(warn_zones_land_coastal)을 읽는 곳이 없다', !/\.galeZone\b/.test(src) && !/warn_zones_land_coastal/.test(src));
    ok('강풍 행은 구역 번호(zoneCd)로 고른다', /r\.live&&r\.zoneCd===id/.test(src));
}

console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
