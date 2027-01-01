'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/build_gale_land_zones.js
 * 역할  : 날씨누리 특보구역 지도에서 **사용자가 고른 강풍 표시 구역(82곳)** 만 뽑아 앱이 읽는 그림 파일을 만든다.
 *         구역 지도가 바뀌거나(기상청 구역 개편) 고른 구역이 바뀌었을 때만 사람이 한 번 돌린다.
 * 실행  : node local_server/scripts/build_gale_land_zones.js <wrnArea.geojson>
 *         원본: https://www.weather.go.kr/wnuri-map/data/boundary/wrnArea.geojson (2026-12-17 판으로 처음 만들었다)
 *         ⚠여기까지는 부속 섬이 거의 없는 바탕이다. 앱이 그리는 gale_land_zones.geojson 은 이 결과에 섬을 더한 것 → 이어서 scripts/gale_islets/README.md 순서를 돌린다.
 * 결과  : client/assets/gale_land_zones_base.geojson — feature.properties = { id(구역 번호), name(통보문에 적히는 이름), coast(바다와 맞닿은 테두리) }
 *         좌표는 소수 넷째 자리(약 10m)로 둥글리고, 둥글려서 같아진 이웃 점은 하나로 합친다. 모양은 줄이지 않는다.
 *         coast = [[조각 번호, 고리 번호, 첫 점, 끝 점], …] — 그 구역 테두리 가운데 **바다 구역과 맞닿은 구간**(좌표를 또 싣지 않고 자리만 적는다).
 *         육지 태풍특보 때 이 구간에만 가는 흰 선을 그어 바다 태풍(같은 빨강)과 가른다 — 사용자 2026-12-26
 *         「태풍의 경우 해상과 맞닿는 테두리 부분만 다른색 선으로 구분했으면 좋겠는데」 · 「가는흰선이 좋겠어.」
 * [연계] 읽는 것: analysis/bulletin_survey/gale_zones_selected.json(고른 구역) / 쓰는 곳: routes/weather.js GET /api/gale-zones → client ocean_warn_gale.js
 * [로드 순서] 없음(사람이 실행)
 * ============================================================================
 */
const fs = require('fs'), path = require('path');
const src = process.argv[2];
if (!src) { console.error('쓰는 법: node build_gale_land_zones.js <wrnArea.geojson>'); process.exit(1); }
const sel = require(path.join(__dirname, '..', 'analysis', 'bulletin_survey', 'gale_zones_selected.json')).zones;
const all = JSON.parse(fs.readFileSync(src, 'utf8')).features;
const by = new Map(all.map((f) => [f.properties.regid, f]));
const r4 = (v) => Math.round(v * 1e4) / 1e4;
/** 고리 하나: 둥글리고 연달아 같은 점을 뺀다. 점이 4개 못 되면(면이 사라짐) 버린다. */
const ring = (r) => { const o = []; for (const p of r) { const q = [r4(p[0]), r4(p[1])]; const l = o[o.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) o.push(q); } return o.length >= 4 ? o : null; };
const poly = (p) => { const rs = p.map(ring).filter(Boolean); return rs.length && ring(p[0]) ? rs : null; };

// ── 바다와 맞닿은 테두리(coast) ─────────────────────────────────────────────
//   변 하나의 가운데에서 양쪽으로 조금(0.006도 ≈ 600m) 나간 점을 본다. 그 점이 어느 육지 구역(L…) 안이면 그쪽은 육지다(제 구역 안쪽이거나 이웃 구역).
//   육지가 아닌 쪽으로 0.006·0.02·0.05도 나간 점 가운데 하나라도 바다 구역(S…) 안이면 그 변은 「바다와 맞닿았다」.
//   (바다 구역 그림은 해안선에 딱 붙어 있지 않아 한 거리만 보면 놓친다. 강·호수처럼 5km 안에 바다 구역이 없는 물가는 넣지 않는다.)
const polysOf = (f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);
const boxed = (f) => { let b = [1e9, 1e9, -1e9, -1e9]; for (const p of polysOf(f)) for (const q of p[0]) { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); } return { b, g: polysOf(f) }; };
const LAND = all.filter((f) => String(f.properties.regid)[0] === 'L').map(boxed), SEA = all.filter((f) => String(f.properties.regid)[0] === 'S').map(boxed);
/** 점이 그 구역(여러 조각·구멍 포함) 안인가 — 짝홀 규칙. */
const inG = (g, x, y) => { let c = false; for (const p of g) for (const r of p) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const inAny = (L, x, y) => L.some((z) => x >= z.b[0] && x <= z.b[2] && y >= z.b[1] && y <= z.b[3] && inG(z.g, x, y));
/** 고리 하나에서 바다와 맞닿은 구간들 — [[첫 점, 끝 점], …](끝 점 포함). 예: 섬 전체가 바다에 둘러싸였으면 [[0, 마지막 점]] */
const coastRuns = (r) => {
    const KX = Math.cos(r[0][1] * Math.PI / 180), runs = []; let cur = null;
    for (let i = 0; i < r.length - 1; i++) {
        const a = r[i], b = r[i + 1], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        const dx = (b[0] - a[0]) * KX, dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l / KX, ny = dx / l;
        let sea = false;
        for (const sg of [1, -1]) { if (inAny(LAND, mx + nx * 0.006 * sg, my + ny * 0.006 * sg)) continue; if ([0.006, 0.02, 0.05].some((t) => inAny(SEA, mx + nx * t * sg, my + ny * t * sg))) sea = true; }
        if (sea) { if (cur) cur[1] = i + 1; else runs.push(cur = [i, i + 1]); } else cur = null;
    }
    return runs;
};

const missing = [], features = [];
for (const z of sel) {
    const f = by.get(z.id); if (!f) { missing.push(z.id + ' ' + z.name); continue; }
    const g = f.geometry, polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(poly).filter(Boolean);
    const coast = []; polys.forEach((p, pi) => p.forEach((r, ri) => coastRuns(r).forEach((u) => coast.push([pi, ri, u[0], u[1]]))));
    features.push({ type: 'Feature', properties: { id: z.id, name: f.properties.regko, coast }, geometry: { type: 'MultiPolygon', coordinates: polys } });
}
if (missing.length) { console.error('지도에 없는 구역 번호 — 구역이 개편됐는지 확인할 것:', missing.join(', ')); process.exit(1); }
const out = path.join(__dirname, '..', '..', 'client', 'assets', 'gale_land_zones_base.geojson');
fs.writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features }));
console.log(`구역 ${features.length}곳 → ${path.relative(process.cwd(), out)} (${fs.statSync(out).size} bytes) · 바다와 맞닿은 구간 ${features.reduce((n, f) => n + f.properties.coast.length, 0)}개(구간이 없는 구역 ${features.filter((f) => !f.properties.coast.length).length}곳)`);
