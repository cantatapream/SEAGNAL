'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/build_risk_gale_zones.js
 * 역할  : 위험예측 관광지 1,354곳마다 「이곳은 어느 강풍 특보구역인가」를 **위치로** 정해 표 하나로 적는다.
 *         이름으로 맞추던 때는 485곳이 안 붙고 48곳이 이름만 같은 다른 지역(강원 고성 ↔ 경남 고성 등)과 붙었다.
 *         관광지 표(risk_spots.json)나 강풍 지도(gale_land_zones.geojson)가 바뀌었을 때만 사람이 한 번 돌린다.
 * 실행  : node local_server/scripts/build_risk_gale_zones.js          → 표를 다시 쓴다
 *         (검사 test_risk_gale_zones.js 가 「다시 계산한 것 = 저장된 표」를 본다 — 안 돌리고 넘어가면 검사가 잡는다)
 * 규칙  : ① 관광지 좌표가 어느 구역 그림 안이면 그 구역
 *         ② 어느 그림 안도 아니면(방파제·갯바위·작은 섬 — 그림이 물가에서 조금 안쪽이다) 테두리가 가장 가까운 구역
 *         ③ 가장 가까운 테두리가 MAX_M(3km) 보다 멀면 **멈춘다** — 엉뚱한 구역을 조용히 붙이지 않는다(종전 build_risk_static.py 의 3km 와 같은 값)
 * 결과  : config/coastal_safety/risk_spot_gale_zones.json
 *         { _about:{…센 숫자}, zoneNames:{ 'L1022510':'강릉평지', … 82곳 }, spots:{ '<관광지 id>':'L1022510', … } }
 * 사용자 2027-01-02 「1번은 추천대로.」(추천 = 이름 대신 위치와 구역 번호로 다시 붙이기)
 * [연계] 읽는 것: config/coastal_safety/risk_spots.json(id·lon·lat) · client/assets/gale_land_zones.geojson(강풍 지도 82곳 — 통보문 구역 번호 id)
 *        쓰는 곳: services/risk_store.js galeFor(강풍 행의 zoneCd 와 이 표의 번호가 같을 때 붙인다) · coastWarnings(zones.gale 이름)
 * [로드 순서] 없음(사람이 실행 · 검사가 require)
 * ============================================================================
 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const SPOTS = path.join(ROOT, 'local_server', 'config', 'coastal_safety', 'risk_spots.json');
const ZONES = path.join(ROOT, 'client', 'assets', 'gale_land_zones.geojson');
const OUT = path.join(ROOT, 'local_server', 'config', 'coastal_safety', 'risk_spot_gale_zones.json');
const MAX_M = 3000;

const polysOf = (f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);
/** 점이 고리 안인가 — 짝홀 규칙. */
const inRing = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
/** 점이 그 구역(여러 조각 · 구멍 포함) 안인가. */
const inside = (g, x, y) => g.some((p) => inRing(p[0], x, y) && !p.slice(1).some((h) => inRing(h, x, y)));
/** 점에서 그 구역 테두리까지 거리(m) — 그 위도에서 1도의 길이로 편 평면 거리(몇 km 안에서만 쓴다). */
const distM = (g, x, y) => {
    const kx = Math.cos(y * Math.PI / 180) * 111320, ky = 110540; let best = Infinity;
    for (const p of g) for (const r of p) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const ax = (r[j][0] - x) * kx, ay = (r[j][1] - y) * ky, dx = (r[i][0] - x) * kx - ax, dy = (r[i][1] - y) * ky - ay, L = dx * dx + dy * dy;
        const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0, px = ax + t * dx, py = ay + t * dy, d = px * px + py * py;
        if (d < best) best = d;
    }
    return Math.sqrt(best);
};

/**
 * 관광지마다 강풍 구역을 정한다.
 * 예: assign([{id:'a',lon:128.63,lat:38.12}], 지도.features) → { spots:{a:'L1022320'}, zoneNames:{…}, inside:1, nearest:[], … }
 * @param {Array<{id:string, name?:string, lon:number, lat:number}>} spots 관광지
 * @param {Array<object>} features 강풍 지도 구역(properties.id · properties.name · geometry)
 * @returns {{spots:object, zoneNames:object, inside:number, nearest:Array<{id:string,name:string,zone:string,m:number}>}}
 * @throws 어느 구역 테두리에서도 MAX_M 보다 먼 관광지가 있으면 — 그 관광지 이름과 거리를 적어 멈춘다
 * [연계] ← 아래 build() · scripts/test_risk_gale_zones.js(작은 그림으로 규칙 셋을 본다)
 */
function assign(spots, features) {
    const Z = features.map((f) => {
        const g = polysOf(f), b = [Infinity, Infinity, -Infinity, -Infinity];
        for (const p of g) for (const q of p[0]) { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); }
        return { id: f.properties.id, name: f.properties.name, g, b };
    });
    const out = {}, nearest = []; let n = 0;
    for (const p of spots) {
        const x = Number(p.lon), y = Number(p.lat);
        const hit = Z.find((z) => x >= z.b[0] && x <= z.b[2] && y >= z.b[1] && y <= z.b[3] && inside(z.g, x, y));
        if (hit) { out[p.id] = hit.id; n++; continue; }
        let best = null;
        for (const z of Z) { const d = distM(z.g, x, y); if (!best || d < best.d) best = { z, d }; }
        if (!best || best.d > MAX_M) throw new Error('강풍 구역을 정할 수 없는 관광지: ' + (p.name || p.id) + ' — 가장 가까운 구역 ' + (best ? best.z.name + ' ' + Math.round(best.d) + 'm' : '없음') + ' (한도 ' + MAX_M + 'm)');
        out[p.id] = best.z.id; nearest.push({ id: p.id, name: p.name || '', zone: best.z.name, m: Math.round(best.d) });
    }
    return { spots: out, zoneNames: Object.fromEntries(Z.map((z) => [z.id, z.name])), inside: n, nearest };
}

/**
 * 저장소의 두 원본으로 표를 만든다(쓰지는 않는다).
 * 예: build() → { _about:{ spots:1354, inside:1182, nearest:172, … }, zoneNames:{…82}, spots:{…1354} }
 * @returns {{_about:object, zoneNames:object, spots:object}}
 * [연계] ← 이 파일을 직접 실행할 때 · scripts/test_risk_gale_zones.js(저장된 표와 글자까지 같은지)
 */
function build() {
    const spots = JSON.parse(fs.readFileSync(SPOTS, 'utf8')).spots, features = JSON.parse(fs.readFileSync(ZONES, 'utf8')).features;
    const r = assign(spots, features), far = r.nearest.filter((o) => o.m > 300).sort((a, b) => b.m - a.m);
    return {
        _about: {
            what: '위험예측 관광지 → 강풍 특보구역 번호(통보문 구역 번호). 이름이 아니라 위치로 정했다.',
            madeBy: 'local_server/scripts/build_risk_gale_zones.js',
            from: ['local_server/config/coastal_safety/risk_spots.json', 'client/assets/gale_land_zones.geojson'],
            rule: '구역 그림 안이면 그 구역 · 아니면 테두리가 가장 가까운 구역(' + MAX_M + 'm 넘으면 만들기를 멈춘다)',
            spots: spots.length, zones: features.length, inside: r.inside, nearest: r.nearest.length,
            nearestMaxM: r.nearest.reduce((m, o) => Math.max(m, o.m), 0),
            nearestOver300m: far.map((o) => o.name + ' → ' + o.zone + ' ' + o.m + 'm'),
        },
        zoneNames: r.zoneNames, spots: r.spots,
    };
}

/** 표를 파일에 적는 글자 — 관광지 한 곳이 한 줄(바뀐 곳이 diff 에 그대로 보인다). */
const text = (t) => JSON.stringify(t, null, 1) + '\n';

module.exports = { assign, build, text, OUT, MAX_M };

if (require.main === module) {
    const t = build();
    fs.writeFileSync(OUT, text(t));
    console.log('[risk_gale_zones] 관광지 ' + t._about.spots + '곳 — 구역 그림 안 ' + t._about.inside + ' · 가장 가까운 구역 ' + t._about.nearest + '(가장 먼 곳 ' + t._about.nearestMaxM + 'm) → ' + path.relative(ROOT, OUT));
}
