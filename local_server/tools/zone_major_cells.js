// 특보구역마다 「바다 부분의 2/3 이상이 그 구역 안에 드는 대해구」를 센다 — 파고·풍속 평균에 쓸 칸(zone_grid_map.json 의 majorZones) 고르기용.
// 사용자 확정 2026-12-05: 「그 특보구역에 들어가 있는 대해구를 자동으로 선별하되, 특보구역 내 해당 대해구의 크기 2/3이상이
//   포함되어있지 않다면 해당 대해구는 제외하자」 · 「바다부분으로만」(육지는 분모에서 뺀다).
// 방법: 대해구 칸(marine_zone_area.json) 하나를 40×40 점으로 찍어, 바다인 점(land_mask_korea.json 밖) 중 구역 경계 안에 든 비율 B 를 낸다(어림값).
//   B 가 2/3 언저리(0.55~0.80)이거나 칸 대부분이 육지(바다 30% 미만)면 바다 점이 적어 판정이 흔들린다 → 그 칸만 200×200 으로 다시 센다(결과 N=200).
//   (2026-12-05 독립 검토: 40×40 에서 113 칸 0.6675 → 촘촘히 0.659, 육지 97.7% 인 5098 칸 0.703 → 0.62 로 뒤집혔다)
//   칸 번호는 유일하지 않다(390·7432 가 혼슈 쪽 칸과 겹친다) — 육지 캐시는 칸 순번으로 잡는다.
// 실행(약 25분): node local_server/tools/zone_major_cells.js <특보구역 geojson(/api/warn-zones 응답)> <결과.json>
//   결과 = { 코드: { name, cells:[{ no, A(칸 전체 대비), B(바다 대비), sea(칸의 바다 비율), N }] } } — B >= 2/3 인 칸이 후보.
// [연계] 결과를 client/assets/zone_grid_map.json majorZones 에 옮긴다(손으로 — 어느 구역에 옮길지는 사용자 결정, client/js/core/zone_split.design.md 끝 절).
//        파고·풍속 계산 client/js/forecast/alerts/zone_avg.js _resolveLzones(majorZones 가 있으면 그것만 쓴다).
const fs = require('fs');
const R = require('path').join(__dirname, '..', '..', 'client') + '/';
const GEO = JSON.parse(fs.readFileSync(R + 'marine_zone_area.json', 'utf8'));
const WZ = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const LAND = JSON.parse(fs.readFileSync(R + 'land_mask_korea.json', 'utf8')).rings;
const MAP = JSON.parse(fs.readFileSync(R + 'assets/zone_grid_map.json', 'utf8'));
const inRing = (x, y, r) => { let ins = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) ins = !ins; } return ins; };
const bb = (r) => { let a = [1e9, 1e9, -1e9, -1e9]; for (const [x, y] of r) { a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y); a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y); } return a; };
const landR = LAND.map(r => ({ r, b: bb(r) }));
// 0.25° 버킷 색인
const BK = {}; const key = (i, j) => i + ',' + j;
for (const o of landR) { for (let i = Math.floor(o.b[0] * 4); i <= Math.floor(o.b[2] * 4); i++) for (let j = Math.floor(o.b[1] * 4); j <= Math.floor(o.b[3] * 4); j++) (BK[key(i, j)] = BK[key(i, j)] || []).push(o); }
const isLand = (x, y) => (BK[key(Math.floor(x * 4), Math.floor(y * 4))] || []).some(o => x >= o.b[0] && x <= o.b[2] && y >= o.b[1] && y <= o.b[3] && inRing(x, y, o.r));
const landCache = {};
const cells = GEO.features.map((f, idx) => { let r = f.geometry.coordinates; while (Array.isArray(r[0][0])) r = r[0]; return { idx, no: String(f.properties.marine_zone_no), b: bb(r) }; });
const N = 40, N2 = 200;
const out = {};
for (const f of WZ.features) {
  const code = f.properties.WarnCode; const g = f.geometry; const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(p => ({ r: p[0], b: bb(p[0]) }));
  const zb = polys.reduce((a, p) => [Math.min(a[0], p.b[0]), Math.min(a[1], p.b[1]), Math.max(a[2], p.b[2]), Math.max(a[3], p.b[3])], [1e9, 1e9, -1e9, -1e9]);
  const inZ = (x, y) => polys.some(p => x >= p.b[0] && x <= p.b[2] && y >= p.b[1] && y <= p.b[3] && inRing(x, y, p.r));
  const res = [];
  for (const c of cells) {
    if (c.b[2] < zb[0] || c.b[0] > zb[2] || c.b[3] < zb[1] || c.b[1] > zb[3]) continue;
    const count = (n) => {
      let tot = 0, sea = 0, inA = 0, inSea = 0;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const x = c.b[0] + (i + .5) / n * (c.b[2] - c.b[0]), y = c.b[1] + (j + .5) / n * (c.b[3] - c.b[1]);
        tot++; const lk = n + ':' + c.idx + ':' + i + ':' + j; const land = lk in landCache ? landCache[lk] : (landCache[lk] = isLand(x, y)); if (!land) sea++; const z = inZ(x, y); if (z) inA++; if (z && !land) inSea++;
      }
      return { no: c.no, A: inA / tot, B: sea ? inSea / sea : 0, sea: sea / tot, N: n };
    };
    let r = count(N);
    if (r.A === 0) continue;
    if ((r.B >= 0.55 && r.B <= 0.80) || (r.sea < 0.3 && r.B > 0)) r = count(N2);
    res.push(r);
  }
  out[code] = { name: MAP[code] && MAP[code].name, cells: res.sort((a, b) => b.A - a.A) };
}
fs.writeFileSync(process.argv[3], JSON.stringify(out));
