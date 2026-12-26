/**
 * ============================================================================
 * 파일명: local_server/scripts/test_api_call_count.js
 * 역할  : 바깥 API 호출 횟수 세기(services/api_call_count.js)를 고정한다.
 *         fetch · node-fetch · https 세 길이 각각 한 번씩만 세지는가 · 실패(오류 번호·끊김·시간 초과·연결 거부) · 키별 나누기 ·
 *         날짜별 저장과 다시 읽기 · 기록 없는 날과 0회 구분 · 코드에 적힌 실제 주소가 빠짐없이 단위에 맞는가.
 * [연계] ← scripts/refactor/verify_all.sh SUITES / → services/api_call_count.js · config/api_key_expiry.json
 *   외부 호출 없음 — 이름을 이 컴퓨터로 돌린 가짜 서버(진짜 주소 이름을 Host 로 쓴다).
 * 실행: node local_server/scripts/test_api_call_count.js
 * ============================================================================
 */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), dns = require('dns');
const FILE = process.env.API_CALL_COUNT_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'api-calls-')), 'x.json');
for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy']) delete process.env[k];
const tcFile = require.resolve('../services/tide_collector');
require.cache[tcFile] = { id: tcFile, filename: tcFile, loaded: true, exports: { tideBedConfig: { keys: [{ key: 'k/1=', owner: 'JIN' }, { key: 'k2', owner: '-' }] } } };
const lookup = dns.lookup;
dns.lookup = (h, o, cb) => { if (typeof o === 'function') { cb = o; o = {}; } return /^127|localhost/.test(h) ? lookup(h, o, cb) : o && o.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4); };
const X = require('../services/api_call_count'), nodeFetch = require('node-fetch');
let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); pass++; console.log('  ✅ ' + name); } catch (e) { fail++; console.log('  ❌ ' + name + ' — ' + (e && e.message)); } }
const unit = (id, t) => X.summary(t).units.find((u) => u.id === id), today = (id) => { const u = unit(id); return u.days[6]; };
const settle = () => new Promise((r) => setTimeout(r, 60));

(async () => {
    const srv = http.createServer((q, r) => { if (/hang/.test(q.url)) return; if (/cut/.test(q.url)) { r.write('a'); return setTimeout(() => r.destroy(), 20); } r.statusCode = /bad/.test(q.url) ? 500 : 200; r.end('{}'); });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const P = ':' + srv.address().port, u = (host, p) => 'http://' + host + P + p, KAKAO = 'dapi.kakao.com', OW = 'api.openweathermap.org', NAV = 'naverapihub.apigw.ntruss.com';
    // 단위 정규식은 포트 없는 실제 주소를 본다 — 시험에서만 포트를 받아 주게 고친다.
    for (const x of X.UNITS) if (x.re) x.re = new RegExp(x.re.source.replace(/^(\^[a-z\\.0-9]+(?:kr|com|ai|org))/, '$1(?::\\d+)?'));
    X.start(); X.start();
    await check('fetch 1번 = 1회(start 를 두 번 불러도)', async () => { await (await fetch(u(KAKAO, '/v2/a'))).text(); await settle(); assert.deepEqual(today('kakao-local'), { n: 1, f: 0 }); assert(unit('kakao-local').lastOk); });
    await check('node-fetch 1번 = 1회 · http.get 1번 = 1회', async () => {
        await (await nodeFetch(u(OW, '/data'))).text(); await settle(); assert.deepEqual(today('openweather'), { n: 1, f: 0 });
        await new Promise((r) => http.get(u(OW, '/data2'), (x) => { x.resume(); x.on('end', r); })); await settle(); assert.deepEqual(today('openweather'), { n: 2, f: 0 });
    });
    await check('실패: 오류 번호 · 시간 초과 · 끊김 · 연결 거부 — fetch', async () => {
        await (await fetch(u(NAV, '/bad'))).text(); await fetch(u(NAV, '/hang'), { signal: AbortSignal.timeout(80) }).catch(() => {});
        await fetch(u(NAV, '/cut')).then((r) => r.text()).catch(() => {}); await fetch('http://' + NAV + ':2222/x').catch(() => {}); await settle();
        assert.deepEqual(today('naver-search'), { n: 4, f: 4 }); assert.equal(unit('naver-search').lastOk, null);
    });
    await check('실패: 오류 번호 · 시간 초과 · 끊김 · 연결 거부 — node-fetch', async () => {
        const H = 'api.upstage.ai'; await (await nodeFetch(u(H, '/bad'))).text(); await nodeFetch(u(H, '/hang'), { signal: AbortSignal.timeout(80) }).catch(() => {});
        await nodeFetch(u(H, '/cut')).then((r) => r.text()).catch(() => {}); await nodeFetch('http://' + H + ':2/x').catch(() => {}); await settle(); assert.deepEqual(today('upstage'), { n: 4, f: 4 });
    });
    await check('실패: 오류 번호만 보고 본문을 안 읽어도 센다', async () => { const n = today('openweather'); await new Promise((r) => http.get(u(OW, '/bad'), r)); await settle(); assert.deepEqual(today('openweather'), { n: n.n + 1, f: n.f + 1 }); });
    await check('물때: 계정별로 나뉜다 · 따로 도는 도구가 부른 수는 고르게 나눠 더한다', async () => {
        const T = (k) => u('apis.data.go.kr', '/1192136/tidebed/GetTidebedApiService?serviceKey=' + k); await (await fetch(T(encodeURIComponent('k/1=')))).text(); await (await fetch(T('k2'))).text(); await (await fetch(T('k2'))).text(); await settle();
        assert.deepEqual(unit('tidebed').parts, [{ label: 'JIN', n: 1 }, { label: '2번 키', n: 2 }]); X.add('tidebed', 5); assert.deepEqual(unit('tidebed').parts.map((p) => p.n), [4, 4]); assert.equal(today('tidebed').n, 8);
    });
    await check('세지 않는 주소는 어디에도 안 들어간다 · 브이월드는 셀 수 없음 · 0회와 기록 없음이 다르다', async () => {
        const before = JSON.stringify(X.summary().units.map((x) => x.days[6])); await (await fetch(u('localhost', '/api/x'))).text(); await settle(); assert.equal(JSON.stringify(X.summary().units.map((x) => x.days[6])), before);
        assert.equal(unit('vworld').counted, false); assert.deepEqual(unit('vworld').days, Array(7).fill(null)); assert.deepEqual(unit('mtis').days, [null, null, null, null, null, null, { n: 0, f: 0 }]);
    });
    await check('목록에 없는 공공데이터 자료는 「그 밖의 자료」로 — 0회면 안 나온다', async () => { assert.equal(unit('data-etc'), undefined); await (await fetch(u('apis.data.go.kr', '/1192136/roms/x'))).text(); await settle(); assert.equal(today('data-etc').n, 1); });
    await check('저장했다 다시 읽는다 · 키 값과 주소는 파일에 없다 · 8일보다 오래된 날은 지운다', () => {
        for (let i = 12; i >= 1; i--) X.record('mtis', null, { n: i }, Date.now() - i * 86400000); X.record('mtis', null, { n: 1 }); X.flushSync();
        const raw = fs.readFileSync(FILE, 'utf8'), s = JSON.parse(raw); assert(!/k2|serviceKey|data\.go\.kr/.test(raw)); assert.equal(Object.keys(s.days).length, 8);
        delete require.cache[require.resolve('../services/api_call_count')]; const Y = require('../services/api_call_count'); assert.deepEqual(Y.summary().units.find((x) => x.id === 'mtis').days.map((d) => d.n), [6, 5, 4, 3, 2, 1, 1]);
    });
    await check('만료일 목록 34개가 모두 어느 단위에든 들어 있다', () => { const have = X.UNITS.flatMap((x) => x.keys || [x.id]); for (const i of require('../config/api_key_expiry.json').items) assert(have.includes(i.id), i.id); });
    await check('수집 코드에 적힌 바깥 API 주소가 알맞은 단위에 맞는다', () => {
        const R = path.join(__dirname, '..'), want = { 'scheduler.js': ['kma-buoy', 'kma-zone-large', 'kma-sea-short', 'kma-sea-mid', 'fishing', 'sea-split', 'mudflat', 'scuba', 'swimming', 'rip-current', 'surfing'], 'services/tide_collector.js': ['tidebed'], 'services/smallzone_forecast.js': ['kma-zone-small'], 'services/sea_accident_collector.js': ['mtis'], 'services/sea_realtime_collector.js': ['mtis'], 'services/sea_traffic_collector.js': ['traffic-density'], 'services/tour_concentration_collector.js': ['tour-concentration'], 'services/coastal_events_collector.js': ['tour-info', 'kakao-local'], 'routes/cctv_seafog.js': ['seafog-cctv'], 'routes/navigational_warning.js': ['nav-warning'], 'routes/pressure.js': ['openweather'], 'routes/tide.js': ['kakao-local'], 'services/naver_search.js': ['naver-search'], 'services/llm_chain.js': ['upstage'] };
        delete require.cache[require.resolve('../services/api_call_count')]; const U = require('../services/api_call_count').UNITS;
        for (const f of Object.keys(want)) {
            const urls = (fs.readFileSync(path.join(R, f), 'utf8').match(/https:\/\/(apis\.data|apihub\.kma|mtisopenapi|dapi\.kakao|api\.openweathermap|naverapihub|api\.upstage)[^'"`\s$?]*/g) || []).map((x) => x.slice(8) + '/');
            const got = new Set(urls.map((x) => (U.find((v) => v.re && v.re.test(x)) || {}).id)); for (const w of want[f]) assert(got.has(w), f + ' → ' + w + ' 없음(' + [...got] + ')');
        }
    });
    srv.close(); srv.closeAllConnections(); console.log(`\n${pass} PASS / ${fail} FAIL`); process.exit(fail ? 1 : 0);
})();
