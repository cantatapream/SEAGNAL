#!/usr/bin/env node
/**
 * 파일명: local_server/scripts/test_collect_tide_grid.js
 * 역할: 조석 격자 수집 도구(collect_tide_grid.js)를 가짜 TideBED 로 돌려 본다 — 실제 호출 없음.
 *   G1 점 좌표 되살리기 식 · G2 재료 계산(a·b·조시차·격자 식별값) · G3 실행: ok/격자없음 기록·실패는 안 적음
 *   G4 다시 돌리면 받은 점은 건너뛴다(이어받기) · G5 키 한도 응답이면 그 키를 그만 쓴다 · G6 점 목록 파일 꼴
 * [연계] local_server/scripts/collect_tide_grid.js · scripts/refactor/verify_all.sh SUITES
 */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), zlib = require('zlib');
const { spawnSync } = require('child_process');
const SCRIPT = path.join(__dirname, 'collect_tide_grid.js');
const { coord, summarize } = require(SCRIPT);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };

// G1
const c0 = coord(0, 0), c1 = coord(2, 2);
ok(c0.lat === '30.99000' && c0.lon === '122.70000', 'G1 원점');
const dy = (parseFloat(c1.lat) - 30.99) * 111.32, dx = (parseFloat(c1.lon) - 122.7) * 111.32 * Math.cos(35 * Math.PI / 180);
ok(Math.abs(dy - 1) < 1e-3 && Math.abs(dx - 1) < 1e-3, 'G1 두 칸 = 1km');

// G2 — 지점 = 1.2×기준 + 5, 30분 늦게
function items(a, b, shift, n = 144) {
    const out = [];
    for (let k = 0; k < n; k++) {
        const m = k * 10, t = (mm) => `2027-01-05 ${String(Math.floor(((mm % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(((mm % 60) + 60) % 60).padStart(2, '0')}`;
        const x = 100 * Math.sin(m / 745 * 2 * Math.PI);
        out.push({ obsrvnDt: t(m), slctdDt: t(m + shift), obsrvnHgt: String(x.toFixed(1)), slctdHgt: String((a * x + b).toFixed(1)),
            obsvtrNm: '목포', lat: '34.77', lot: '126.37', msl: '250', m2TconstAmp: '1.234', m2TconstTlag: '56.7' });
    }
    return out;
}
const s = summarize(3, 4, items(1.2, 5, 30));
ok(s.s === 'ok' && s.i === 3 && s.j === 4, 'G2 꼴');
ok(Math.abs(s.a - 1.2) < 0.002 && Math.abs(s.b - 5) < 0.2, `G2 a·b (${s.a}, ${s.b})`);
ok(s.sh === 30, `G2 조시차 ${s.sh}`);
ok(s.h === '1234_56700', `G2 격자 식별값 ${s.h}`);
ok(summarize(0, 0, items(1, 0, -20)).sh === -20, 'G2 음수 조시차');

// G3~G5 — 가짜 fetch 로 실제 실행
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tgrid-'));
fs.writeFileSync(path.join(dir, '_points.gridgz'), zlib.gzipSync('0 0 1\n0 2 1\n2 0 2\n1 1 3\n'));
const mock = path.join(dir, 'mock.js');
const good = JSON.stringify({ response: { header: { resultCode: '00' }, body: { items: { item: items(1.1, 2, 15) } } } });
fs.writeFileSync(mock, `
const good = ${JSON.stringify(good)};
global.fetch = async (u) => {
  const lot = new URL(u).searchParams.get('lot'), key = new URL(u).searchParams.get('serviceKey');
  require('fs').appendFileSync(${JSON.stringify(path.join(dir, 'calls.txt'))}, key + ' ' + lot + '\\n');
  if (key === 'LIMITKEY') return { text: async () => '<OpenAPI_ServiceResponse>LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR</OpenAPI_ServiceResponse>' };
  if (lot.startsWith('122.71')) return { text: async () => JSON.stringify({ response: { header: { resultCode: '10' }, body: {} } }) };
  const lat = new URL(u).searchParams.get('lat');
  if (lat === '30.99000' && lot === '122.70000' && process.env.FAIL_ORIGIN) throw new Error('끊김');
  return { text: async () => good };
};`);
function run(env, extra = []) {
    return spawnSync(process.execPath, ['-r', mock, SCRIPT, '--until', '23:59', ...extra],
        { env: { ...process.env, TIDE_GRID_DIR: dir, ...env }, encoding: 'utf8', timeout: 60000 });
}
function lines() {
    const rd = path.join(dir, 'results'); const out = [];
    for (const f of fs.readdirSync(rd)) {
        let t = fs.readFileSync(path.join(rd, f)); if (f.endsWith('.gridgz')) t = zlib.gunzipSync(t);
        out.push(...t.toString().trim().split('\n').filter(Boolean).map(JSON.parse));
    }
    return out;
}
// 원점만 끊김(실패) — 나머지는 기록
let r = run({ TIDEBED_KEYS: 'K1', FAIL_ORIGIN: '1' });
let L = lines();
ok(r.status === 0, 'G3 종료코드 ' + r.status + ' ' + r.stderr);
ok(L.length === 3, `G3 기록 3줄(원점 실패는 안 적음) — ${L.length}`);
const ng = L.filter(o => o.s === 'ng');
ok(ng.length === 1 && ng[0].i === 0 && ng[0].j === 2 && ng[0].c === '10', 'G3 경도 122.71x 점 = 격자없음');
ok(L.some(o => o.s === 'ok' && o.i === 2 && o.j === 0 && o.sh === 15), 'G3 ok 줄');
ok(fs.readdirSync(path.join(dir, 'results')).every(f => f.endsWith('.gridgz')), 'G3 끝나면 .gridgz 로 압축');
// G4 — 다시: 남은 것은 원점 하나뿐
fs.writeFileSync(path.join(dir, 'calls.txt'), '');
r = run({ TIDEBED_KEYS: 'K1' });
const calls = fs.readFileSync(path.join(dir, 'calls.txt'), 'utf8').trim().split('\n');
ok(calls.length === 1 && calls[0] === 'K1 122.70000', `G4 받은 점 건너뜀 — 호출 ${calls.length}`);
ok(lines().length === 4, 'G4 같은 날 두 번 돌려도 한 파일에 합쳐짐 ' + lines().length);
ok(/남음 1/.test(r.stdout), 'G4 시작 때 남음 1');
// G5 — 한도 키는 한 번 뒤 그만 씀, 다른 키로 계속
fs.rmSync(path.join(dir, 'results'), { recursive: true });
fs.writeFileSync(path.join(dir, 'calls.txt'), '');
r = run({ TIDEBED_KEYS: 'LIMITKEY,K2' });
const c5 = fs.readFileSync(path.join(dir, 'calls.txt'), 'utf8').trim().split('\n');
// 동시에 6곳을 물으니 한도 응답이 오기 전에 몇 번 더 나갈 수 있다 — 동시 수(6) 이하면 된다
ok(c5.filter(l => l.startsWith('LIMITKEY')).length <= 6, 'G5 한도 키는 곧 그만 씀 ' + c5.filter(l => l.startsWith('LIMITKEY')).length);
ok(lines().length === 4, 'G5 다른 키로 다 받음');
// G5b — 예산 2 면 2번만 부른다
fs.rmSync(path.join(dir, 'results'), { recursive: true });
fs.writeFileSync(path.join(dir, 'calls.txt'), '');
r = run({ TIDEBED_KEYS: 'K1' }, ['--budget', '2']);
ok(fs.readFileSync(path.join(dir, 'calls.txt'), 'utf8').trim().split('\n').length === 2, 'G5b 예산만큼만 호출');
ok(/키 한도 소진/.test(r.stdout), 'G5b 멈춘 까닭');

// G6 — 저장소의 점 목록 꼴
const P = path.join(__dirname, '..', '..', 'client', 'tide_data', 'tide_grid', '_points.gridgz');
const rows = zlib.gunzipSync(fs.readFileSync(P)).toString().trim().split('\n');
const seen = new Set(); let bad = 0, order = 0, prevT = 1, t1 = 0;
for (const l of rows) {
    const [i, j, t] = l.split(' ').map(Number);
    if (!(t >= 1 && t <= 3) || seen.has(i + ' ' + j)) bad++;
    if (t < prevT) order++; prevT = t; seen.add(i + ' ' + j);
    if ((t === 1 || t === 2) && (i % 2 || j % 2)) bad++;
    if (t === 3 && !(i % 2 || j % 2)) bad++;
    const { lat, lon } = coord(i, j);
    if (parseFloat(lat) >= 36 && parseFloat(lon) >= 128) bad++;      // 동해 36N 이북 빠졌나
    if (t === 1) t1++;
}
ok(bad === 0, 'G6 꼴·중복·짝홀·동해북부 ' + bad);
ok(order === 0, 'G6 해안 1km → 먼바다 1km → 해안 0.5km 순서');
ok(rows.length > 400000 && rows.length < 500000 && t1 > 40000, 'G6 점 수 ' + rows.length);

fs.rmSync(dir, { recursive: true, force: true });
console.log(`test_collect_tide_grid: ${pass} PASS / ${fail} FAIL`);
process.exitCode = fail ? 1 : 0;
