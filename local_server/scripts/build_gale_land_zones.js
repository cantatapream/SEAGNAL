'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/build_gale_land_zones.js
 * 역할  : 날씨누리 특보구역 지도에서 **사용자가 고른 강풍 표시 구역(82곳)** 만 뽑아 앱이 읽는 그림 파일을 만든다.
 *         구역 지도가 바뀌거나(기상청 구역 개편) 고른 구역이 바뀌었을 때만 사람이 한 번 돌린다.
 * 실행  : node local_server/scripts/build_gale_land_zones.js <wrnArea.geojson>
 *         원본: https://www.weather.go.kr/wnuri-map/data/boundary/wrnArea.geojson (2026-12-17 판으로 처음 만들었다)
 * 결과  : client/assets/gale_land_zones.geojson — feature.properties = { id(구역 번호), name(통보문에 적히는 이름) }
 *         좌표는 소수 넷째 자리(약 10m)로 둥글리고, 둥글려서 같아진 이웃 점은 하나로 합친다. 모양은 줄이지 않는다.
 * [연계] 읽는 것: analysis/bulletin_survey/gale_zones_selected.json(고른 구역) / 쓰는 곳: routes/weather.js GET /api/gale-zones → client ocean_warn_gale.js
 * [로드 순서] 없음(사람이 실행)
 * ============================================================================
 */
const fs = require('fs'), path = require('path');
const src = process.argv[2];
if (!src) { console.error('쓰는 법: node build_gale_land_zones.js <wrnArea.geojson>'); process.exit(1); }
const sel = require(path.join(__dirname, '..', 'analysis', 'bulletin_survey', 'gale_zones_selected.json')).zones;
const by = new Map(JSON.parse(fs.readFileSync(src, 'utf8')).features.map((f) => [f.properties.regid, f]));
const r4 = (v) => Math.round(v * 1e4) / 1e4;
/** 고리 하나: 둥글리고 연달아 같은 점을 뺀다. 점이 4개 못 되면(면이 사라짐) 버린다. */
const ring = (r) => { const o = []; for (const p of r) { const q = [r4(p[0]), r4(p[1])]; const l = o[o.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) o.push(q); } return o.length >= 4 ? o : null; };
const poly = (p) => { const rs = p.map(ring).filter(Boolean); return rs.length && ring(p[0]) ? rs : null; };
const missing = [], features = [];
for (const z of sel) {
    const f = by.get(z.id); if (!f) { missing.push(z.id + ' ' + z.name); continue; }
    const g = f.geometry, polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(poly).filter(Boolean);
    features.push({ type: 'Feature', properties: { id: z.id, name: f.properties.regko }, geometry: { type: 'MultiPolygon', coordinates: polys } });
}
if (missing.length) { console.error('지도에 없는 구역 번호 — 구역이 개편됐는지 확인할 것:', missing.join(', ')); process.exit(1); }
const out = path.join(__dirname, '..', '..', 'client', 'assets', 'gale_land_zones.geojson');
fs.writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features }));
console.log(`구역 ${features.length}곳 → ${path.relative(process.cwd(), out)} (${fs.statSync(out).size} bytes)`);
