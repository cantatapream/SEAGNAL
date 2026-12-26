/**
 * ============================================================================
 * 파일명: local_server/scripts/test_app_events.js
 * 역할  : 2026-12-14 통계 고도화 4단계 — 「튜토리얼 대목 · 관심해역(모든 폰) · 머문 시간」을 받아 적는 길이 약속대로 도는지 본다.
 *         ① 서비스(app_events.js): 대목은 처음 날짜만 · 해역은 아는 이름만(중복·대분류 풀기) · 머문 시간은 칸 경계·1시간 한도·탭 시간 줄이기 · 파일에 쓰고 다시 읽기 · 깨진 파일
 *         ② 창구(POST /api/app-event): 기기 번호 없으면 안 적는다 · 틀린 본문 · 관리자 폰의 머문 시간은 안 적는다 · 늘 200 · 조회(insight)에 그대로 나온다
 *         ③ 오래된 기록 지우기(device_activity.js): 180일보다 앞의 날짜 칸만 · 날마다 첫 폰이 올 때 한 번 · peek
 *         ④ 앱(shared/utils/app_events.js): 대목은 서버가 받았다고 답한 것만 폰에 적는다(못 보내면 다시) · 해역은 하루 한 번 + 바뀌었을 때
 *            · 머문 시간은 가려질 때 한 번(탭별) · 잠든 사이는 안 센다 · 기기 번호는 머리글로만
 *         ⑤ 이어 붙인 곳: index2.html 차례 · 튜토리얼 한 줄 · 새 집계 키 5개 · 백업 목록 · 서버 끌 때 쓰기 · 앱이 보내는 해역 이름을 서버가 전부 안다
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/services/app_events.js · services/device_activity.js · routes/usage.js · cloud_backup.js · server.js
 *                client/js/shared/utils/app_events.js · client/js/onboarding/tutorial_core.js · client/capacitor-plugins.js(해역 목록) · client/js/core/zone_split.js
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES
 *  - 화면(종합 통계의 새 칸 셋)과 계산은 test_stats_insight.js 가 본다.
 * [로드 순서] 독립 검사 — 자료 폴더는 임시 폴더, 외부 호출 없음. 서비스에는 날짜를 직접 넘긴다(오늘 날짜에 기대지 않는다).
 *             창구는 서버 시각으로 날짜를 정하지만, 검사는 「어느 날짜든 그 안에 무엇이 적혔나」만 본다.
 * [실행] node local_server/scripts/test_app_events.js   (Chromium 자리는 PW_CHROME 로 줄 수 있다)
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('assert'), { createRequire } = require('module');
const root = path.join(__dirname, '../..'), express = require('express');
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }
/** KST 값을 UTC 칸에 넣은 Date(라우터가 서비스에 넘기는 꼴). 예: kst('2026-01-15', 9) @returns {Date} [연계] ← ①③ */
const kst = (date, hour) => new Date(date + 'T' + String(hour == null ? 9 : hour).padStart(2, '0') + ':05:00Z');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'app-events-'));
    const dataDir = path.join(tmp, 'data'); fs.mkdirSync(dataDir);
    let server, browser;
    try {
        // 자료 파일은 전부 임시 폴더로(서비스·라우터가 불러올 때 경로를 정하므로 그 전에 바꾼다 — test_device_activity 와 같은 방식)
        const cfgPath = require.resolve(path.join(root, 'local_server/config/server_config'));
        const realCfg = require(cfgPath);
        const FILES = {}; Object.keys(realCfg.FILES).forEach((k) => { FILES[k] = path.join(dataDir, path.basename(realCfg.FILES[k])); });
        require.cache[cfgPath].exports = Object.assign({}, realCfg, { DATA_DIR: dataDir, FILES });
        const daPath = require.resolve(path.join(root, 'local_server/services/device_activity'));
        const aePath = require.resolve(path.join(root, 'local_server/services/app_events'));
        let DA = require(daPath); DA.init();
        let AE = require(aePath); AE.init();
        /** 서비스 둘을 새로 불러온다(파일에서 다시 읽게). @returns {void} [연계] ← ①②③ */
        const reload = () => { AE.stop(); DA.stop(); delete require.cache[aePath]; delete require.cache[daPath]; DA = require(daPath); DA.init(); AE = require(aePath); AE.init(); };
        const A = 'dev_1700000000000_abcd1234', B = 'dev_1700000000000_bbbb2222', C = 'dev_1700000000000_cccc3333';
        const ALL = AE.allZones();

        // ---------------------------------------------------------------- ① 서비스
        await check('① 대목 — 아는 대목만 · 폰마다 대목당 처음 온 날짜만 남긴다(다시 와도 날짜가 안 바뀐다) · 틀린 번호·내부 이름은 안 적는다', () => {
            assert.deepStrictEqual(AE.STAGES, ['start', 'zone', 'zone_done', 'push', 'tide', 'wx', 'done']);
            assert.equal(AE.recordStage({ deviceId: A, stage: 'start', kstDate: kst('2026-01-15') }), 'ok');
            assert.equal(AE.recordStage({ deviceId: A, stage: 'start', kstDate: kst('2026-01-20') }), 'dup');
            assert.equal(AE.recordStage({ deviceId: A, stage: 'done', kstDate: kst('2026-01-20') }), 'ok');
            for (const bad of ['', 'Start', 'finish', '__proto__', 'constructor', 'toString', 7, null, undefined, ['start'], {}]) assert.equal(AE.recordStage({ deviceId: A, stage: bad, kstDate: kst('2026-01-21') }), 'bad', String(bad));
            for (const bad of ['__proto__', 'constructor', 'anonymous', '', null, undefined, 'x']) assert.equal(AE.recordStage({ deviceId: bad, stage: 'start', kstDate: kst('2026-01-21') }), 'bad', String(bad));
            assert.deepStrictEqual(AE.getOnboard(), { [A]: { start: '2026-01-15', done: '2026-01-20' } });
            const copy = AE.getOnboard(); copy[A].start = 'x'; assert.equal(AE.getOnboard()[A].start, '2026-01-15', '내주는 것은 사본이다');
            assert.equal(({}).start, undefined, '서버 객체가 오염되지 않았다');
            // 「시작」 알림만 길에서 잃은 폰 — 뒤 대목이 오면 같은 날짜로 「시작」도 적힌다(뒤 대목이 시작보다 많아지지 않게)
            assert.equal(AE.recordStage({ deviceId: C, stage: 'zone', kstDate: kst('2026-01-22') }), 'ok');
            assert.deepStrictEqual(AE.getOnboard()[C], { zone: '2026-01-22', start: '2026-01-22' });
            assert.equal(AE.recordStage({ deviceId: C, stage: 'start', kstDate: kst('2026-01-23') }), 'dup', '뒤늦게 온 「시작」은 이미 있는 것');
            assert.equal(AE.getOnboard()[C].start, '2026-01-22');
        });
        await check('① 해역 — 아는 이름만 · 같은 이름은 한 번 · 전부면 「전부」로 · 내용이 같으면 날짜도 그대로 · 바뀌면 덮어쓴다 · 아는 이름이 하나도 없으면 적혀 있던 것을 지우지 않는다', () => {
            assert.equal(ALL.length, 48, '서버가 아는 해역(소분류) 수');
            assert.equal(AE.recordZones({ deviceId: A, zones: ['부산앞바다', '거제시동부앞바다', '부산앞바다', '없는바다', '__proto__', 7, null, { a: 1 }], kstDate: kst('2026-01-15') }), 'ok');
            assert.deepStrictEqual(AE.getZones()[A], { z: ['거제시동부앞바다', '부산앞바다'], at: '2026-01-15' });
            assert.equal(AE.recordZones({ deviceId: A, zones: ['부산앞바다', '거제시동부앞바다'], kstDate: kst('2026-01-16') }), 'same', '차례만 다른 것은 같은 내용');
            assert.equal(AE.getZones()[A].at, '2026-01-15');
            assert.equal(AE.recordZones({ deviceId: A, zones: ['부산앞바다'], kstDate: kst('2026-01-17') }), 'ok');
            assert.deepStrictEqual(AE.getZones()[A], { z: ['부산앞바다'], at: '2026-01-17' });
            assert.equal(AE.recordZones({ deviceId: B, all: true, kstDate: kst('2026-01-15') }), 'ok');
            assert.deepStrictEqual(AE.getZones()[B], { all: true, at: '2026-01-15' });
            assert.equal(AE.recordZones({ deviceId: B, zones: ALL.slice().reverse(), kstDate: kst('2026-01-16') }), 'same', '이름을 전부 보낸 것도 「전부」');
            assert.equal(AE.recordZones({ deviceId: B, zones: [], kstDate: kst('2026-01-17') }), 'ok', '전부 끈 폰 — 고른 해역 0곳');
            assert.deepStrictEqual(AE.getZones()[B], { z: [], at: '2026-01-17' });
            assert.equal(AE.recordZones({ deviceId: B, all: true, kstDate: kst('2026-01-18') }), 'ok'); assert.equal(AE.getZones()[B].all, true);
            assert.equal(AE.recordZones({ deviceId: C, zones: ['제주', '남해동부해상'], kstDate: kst('2026-01-15') }), 'bad', '대분류·중분류 이름은 풀어 주지 않는다(앱은 소분류만 보낸다)');
            assert.equal(AE.getZones()[C], undefined);
            assert.equal(AE.recordZones({ deviceId: A, zones: ['없는바다', '__proto__'], kstDate: kst('2026-01-19') }), 'bad');
            assert.deepStrictEqual(AE.getZones()[A], { z: ['부산앞바다'], at: '2026-01-17' }, '모르는 이름뿐인 요청이 전에 고른 것을 지우지 않았다');
            // 이름이 아주 많아도 금방 끝난다(전에는 모르는 이름 5만 개에 8초 — 요청 하나로 서버가 멈췄다)
            const huge = []; for (let i = 0; i < 300000; i++) huge.push('없는바다' + i); huge.push('울산앞바다');
            const t0 = Date.now();
            assert.equal(AE.recordZones({ deviceId: C, zones: huge, kstDate: kst('2026-01-15') }), 'ok');
            assert.ok(Date.now() - t0 < 3000, '이름 30만 개: ' + (Date.now() - t0) + 'ms');
            assert.deepStrictEqual(AE.getZones()[C].z, ['울산앞바다']);
            for (const bad of [{ zones: '부산앞바다' }, { zones: { 0: '부산앞바다' } }, {}, { all: 'true' }, { all: 1 }]) assert.equal(AE.recordZones(Object.assign({ deviceId: C, kstDate: kst('2026-01-16') }, bad)), 'bad', JSON.stringify(bad));
            assert.equal(AE.recordZones({ deviceId: 'constructor', all: true, kstDate: kst('2026-01-16') }), 'bad');
        });
        await check('① 머문 시간 — 칸 경계(30초·2분·10분·30분) · 1시간을 넘으면 1시간으로 · 폰 종류를 모르면 etc 칸 · 1초 안 되거나 숫자가 아니면 안 적는다 · 폰 번호는 어디에도 안 남는다', () => {
            for (const bad of ['5', NaN, 0, 0.4, -1, Infinity, null, undefined, [5], {}]) assert.equal(AE.recordDwell({ kind: 'android', sec: bad, kstDate: kst('2026-01-15') }), 'bad', String(bad));
            assert.deepStrictEqual(AE.getDwell(), {}, '틀린 값은 날짜 칸도 만들지 않는다');
            for (const s of [1, 29, 30, 119, 120, 599, 600, 1799, 1800, 99999]) assert.equal(AE.recordDwell({ kind: 'android', sec: s, kstDate: kst('2026-01-15') }), 'ok');
            const c = AE.getDwell()['2026-01-15'].android;
            assert.deepStrictEqual(c.b, [2, 2, 2, 2, 2], '30초 미만 / 2분 미만 / 10분 미만 / 30분 미만 / 그 이상');
            assert.equal(c.n, 10); assert.equal(c.sec, 1 + 29 + 30 + 119 + 120 + 599 + 600 + 1799 + 1800 + 3600, '99999초는 3600초로 센다');
            AE.recordDwell({ kind: 'ios', sec: 10.6, kstDate: kst('2026-01-15') }); AE.recordDwell({ kind: 'tv', sec: 5, kstDate: kst('2026-01-15') }); AE.recordDwell({ kind: '', sec: 5, kstDate: kst('2026-01-16') });
            const d = AE.getDwell();
            assert.deepStrictEqual([d['2026-01-15'].ios.sec, d['2026-01-15'].etc.n, d['2026-01-16'].etc.n], [11, 1, 1], '반올림 · 모르는 종류는 etc(「전체」에만 든다) · 날짜마다 따로');
            assert.deepStrictEqual(Object.keys(d['2026-01-15']).sort(), ['android', 'etc', 'ios']);
            assert.equal(/dev_/.test(JSON.stringify(d)), false);
        });
        await check('① 머문 시간의 탭별 시간 — 아는 탭·양수만 · 합이 전체보다 크면 비율대로 줄인다(한도로 줄었을 때도)', () => {
            AE.recordDwell({ kind: 'android', sec: 100, tabs: { weather: 60, ocean_map: 40, settings: 99, __proto__: 5, ocean_life: -3, news_hub: 'x' }, kstDate: kst('2026-02-01') });
            assert.deepStrictEqual(AE.getDwell()['2026-02-01'].android.tabs, { weather: 60, ocean_map: 40 });
            AE.recordDwell({ kind: 'android', sec: 100, tabs: { weather: 150, ocean_map: 50 }, kstDate: kst('2026-02-02') });
            assert.deepStrictEqual(AE.getDwell()['2026-02-02'].android.tabs, { weather: 75, ocean_map: 25 }, '합 200 → 100 에 맞춘다');
            AE.recordDwell({ kind: 'android', sec: 7200, tabs: { weather: 7200 }, kstDate: kst('2026-02-03') });
            assert.deepStrictEqual(AE.getDwell()['2026-02-03'].android, { n: 1, sec: 3600, b: [0, 0, 0, 0, 1], tabs: { weather: 3600 } });
            for (const t of ['weather', 7, null, [1, 2]]) assert.equal(AE.recordDwell({ kind: 'android', sec: 10, tabs: t, kstDate: kst('2026-02-04') }), 'ok', '탭 칸이 틀려도 전체 시간은 적는다');
            assert.deepStrictEqual(AE.getDwell()['2026-02-04'].android.tabs, {});
        });
        await check('① 파일에 쓰고 다시 읽기 — 세 파일 모두 임시 파일을 거쳐 쓰고, 새로 불러와도 같은 값 · 깨진 파일은 옮겨 두고 빈 기록으로 시작한다', () => {
            const before = [AE.getOnboard(), AE.getZones(), AE.getDwell()];
            AE.flushSync();
            for (const f of [FILES.ONBOARD_STAGES, FILES.DEVICE_ZONES, FILES.DWELL_TIME]) assert.ok(fs.existsSync(f), f);
            assert.equal(fs.readdirSync(dataDir).filter((f) => /\.tmp$/.test(f)).length, 0, '임시 파일이 남지 않는다');
            const src = read('local_server/services/app_events.js');
            assert.ok(/writeFileAtomic\(st\.file/.test(src) && !/fs\.writeFileSync|fsp\.writeFile/.test(src), '쓰기는 임시 파일 쓰기 한 길로만');
            reload();
            assert.deepStrictEqual([AE.getOnboard(), AE.getZones(), AE.getDwell()], before);
            AE.stop(); delete require.cache[aePath];
            fs.writeFileSync(FILES.ONBOARD_STAGES, '{"반쯤 쓰다 만'); fs.writeFileSync(FILES.DWELL_TIME, '[1,2]');
            const E = console.error; console.error = () => {};
            try { AE = require(aePath); AE.init(); } finally { console.error = E; }
            assert.deepStrictEqual([AE.getOnboard(), AE.getDwell()], [{}, {}]);
            assert.deepStrictEqual(AE.getZones(), before[1], '멀쩡한 파일은 그대로 읽는다');
            const kept = fs.readdirSync(dataDir).filter((f) => /\.broken-\d+$/.test(f));
            assert.equal(kept.length, 2, kept.join(','));
            assert.equal(fs.readFileSync(path.join(dataDir, kept.find((f) => f.startsWith('onboard_stages'))), 'utf8'), '{"반쯤 쓰다 만', '깨진 내용이 그대로 남아 있다');
        });

        // ---------------------------------------------------------------- ③ 오래된 기록 지우기 · peek (창구를 띄우기 전에 — 날짜를 직접 넘길 수 있을 때)
        await check('③ 시간대 기록 — 그날의 첫 폰이 올 때 180일보다 앞의 날짜 칸을 지운다(딱 180일째는 남긴다) · 날짜가 아닌 열쇠와 폰 명단은 그대로', () => {
            AE.stop(); DA.stop(); delete require.cache[daPath];
            assert.equal(require(daPath).KEEP_DAYS, 180); delete require.cache[daPath];
            // 오늘 = 2026-07-10 → 남기는 첫날 = 2026-01-12 (오늘까지 180일)
            fs.writeFileSync(FILES.DEVICE_SEEN, JSON.stringify({ [A]: { first: '2025-12-01', last: '2026-07-09', kind: 'android' } }));
            fs.writeFileSync(FILES.USAGE_HOURS, JSON.stringify({
                byDevice: { '2025-12-01': { [A]: { '09': 1 } }, '2026-01-11': { [A]: { '09': 1 } }, '2026-01-12': { [A]: { '09': 1 } }, '2026-07-09': { [A]: { '09': 1 } }, '메모': { x: 1 } },
                byFeature: { '2025-12-01': { '09': { 'ocean.wind': 1 } }, '2026-01-11': { '09': { 'ocean.wind': 1 } }, '2026-01-12': { '09': { 'ocean.wind': 1 } } } }));
            const L = console.log; const said = []; console.log = (...a) => said.push(a.join(' '));
            try {
                DA = require(daPath); DA.init();
                assert.deepStrictEqual(Object.keys(DA.getHoursSnapshot().byDevice).sort(), ['2025-12-01', '2026-01-11', '2026-01-12', '2026-07-09', '메모'], '읽기만 해서는 지우지 않는다');
                DA.touch({ deviceId: A, kstDate: kst('2026-07-09', 23) });
                assert.equal(Object.keys(DA.getHoursSnapshot().byDevice).length, 5, '그날 칸이 이미 있으면(첫 폰이 아니면) 지우지 않는다');
                DA.touch({ deviceId: A, kstDate: kst('2026-07-10', 0) });
            } finally { console.log = L; }
            const h = DA.getHoursSnapshot();
            assert.deepStrictEqual(Object.keys(h.byDevice).sort(), ['2026-01-12', '2026-07-09', '2026-07-10', '메모']);
            assert.deepStrictEqual(Object.keys(h.byFeature).sort(), ['2026-01-12']);
            assert.ok(said.some((s) => /2026-01-12 앞의 날짜 칸 4개를 지웠다/.test(s)), '지운 것을 서버 기록에 남긴다: ' + said.join(' / '));
            assert.equal(DA.getSeenSnapshot()[A].first, '2025-12-01', '폰 명단(처음 온 날)은 지우지 않는다');
            DA.flushSync();
            assert.deepStrictEqual(Object.keys(JSON.parse(fs.readFileSync(FILES.USAGE_HOURS, 'utf8')).byDevice).sort(), ['2026-01-12', '2026-07-09', '2026-07-10', '메모'], '지운 것이 파일에도 반영된다');
        });
        await check('③ peek — 그 폰의 종류·관리자 여부·앱 버전(2026-12-16 화면 오류의 버전 묶음용)만 · 모르는 번호·내부 이름은 null', () => {
            DA.touch({ deviceId: B, kind: 'ios', isAdmin: true, kstDate: kst('2026-07-10', 1) });
            assert.deepStrictEqual(DA.peek(A), { kind: 'android', admin: false, ver: '' });
            assert.deepStrictEqual(DA.peek(B), { kind: 'ios', admin: true, ver: '' });
            for (const x of ['dev_1700000000000_none0000', '__proto__', 'constructor', 'toString', '']) assert.equal(DA.peek(x), null, x);
        });

        // ---------------------------------------------------------------- ② 창구
        const authFile = path.join(root, 'local_server/services/admin_auth.js'), authMod = { exports: {} };
        vm.runInNewContext(fs.readFileSync(authFile, 'utf8'), { module: authMod, exports: authMod.exports, require: createRequire(authFile), __dirname: path.join(tmp, 'auth', 'services'), __filename: authFile,
            process: { env: { ADMIN_PASSWORD: 'test-only-password' } }, console: { log() {}, warn() {}, error() {} }, Buffer, Date, Map, setInterval: () => ({ unref() {} }), clearInterval() {} }, { filename: authFile });
        fs.mkdirSync(path.join(tmp, 'auth', 'data'), { recursive: true });
        require.cache[require.resolve(authFile)] = { id: authFile, filename: authFile, loaded: true, exports: authMod.exports };
        const token = authMod.exports.issueToken('test-only-password', false).token;
        // 빈 기록에서 시작한다
        AE.stop(); DA.stop();
        for (const f of fs.readdirSync(dataDir)) fs.rmSync(path.join(dataDir, f), { force: true });
        delete require.cache[aePath]; delete require.cache[daPath];
        const L0 = console.log; console.log = () => {};
        const app = express(); app.use(express.json({ limit: '5mb' }));   // 운영 서버와 같은 본문 한도(config/server_config.js)
        try { app.use(require(path.join(root, 'local_server/routes/usage'))); } finally { console.log = L0; }
        DA = require(daPath); AE = require(aePath);
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        /** 창구에 한 건 보낸다. @param {object|string} body @param {object} [h] - 머리글(id·kind·admin) @returns {Promise<{status:number, json:object}>} [연계] ← ② */
        const send = async (body, h) => {
            const headers = { 'Content-Type': 'application/json' };
            if (h && h.id) headers['X-Device-Id'] = h.id; if (h && h.kind) headers['X-Client-Kind'] = h.kind; if (h && h.admin) headers['X-Client-Admin'] = h.admin;
            const r = await fetch(base + '/api/app-event', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
            return { status: r.status, json: await r.json() };
        };
        const P1 = 'dev_1700000000001_phone001', P2 = 'dev_1700000000002_phone002', ADM = 'dev_1700000000003_admin001';

        await check('② 틀린 본문 — 종류를 모르면 아무것도 안 적고(그 폰이 왔다는 것도) 200 { ok:false, r:"bad" }', async () => {
            for (const body of [{}, { t: 'x' }, { t: '__proto__' }, { t: ['dwell'] }, { t: null }, { stage: 'start' }, [], [{ t: 'dwell' }]])
                assert.deepStrictEqual(await send(body, { id: P1, kind: 'android' }), { status: 200, json: { ok: false, r: 'bad' } }, JSON.stringify(body));
            assert.deepStrictEqual(DA.getSeenSnapshot(), {});
        });
        await check('② 기기 번호가 없거나 틀리면 — 셋 다 안 적는다(r:"nodevice")', async () => {
            for (const id of [undefined, 'anonymous', '__proto__', 'constructor', 'x'])
                for (const body of [{ t: 'onboard', stage: 'start' }, { t: 'zones', all: true }, { t: 'dwell', sec: 30 }])
                    assert.deepStrictEqual(await send(body, { id, kind: 'android' }), { status: 200, json: { ok: false, r: 'nodevice' } }, id + ' ' + body.t);
            assert.deepStrictEqual([AE.getOnboard(), AE.getZones(), AE.getDwell()], [{}, {}, {}]);
        });
        await check('② 받아 적기 — 대목(두 번째는 dup 도 ok) · 해역(같으면 same 도 ok) · 머문 시간(폰 종류 칸) · 알린 폰은 「왔다」로도 적힌다', async () => {
            assert.deepStrictEqual((await send({ t: 'onboard', stage: 'start' }, { id: P1, kind: 'android', admin: '0' })).json, { ok: true, r: 'ok' });
            assert.deepStrictEqual((await send({ t: 'onboard', stage: 'start' }, { id: P1, kind: 'android', admin: '0' })).json, { ok: true, r: 'dup' });
            assert.deepStrictEqual((await send({ t: 'onboard', stage: 'nope' }, { id: P1, kind: 'android' })).json, { ok: false, r: 'bad' });
            assert.deepStrictEqual((await send({ t: 'zones', zones: ['부산앞바다'] }, { id: P1, kind: 'android' })).json, { ok: true, r: 'ok' });
            assert.deepStrictEqual((await send({ t: 'zones', zones: ['부산앞바다'] }, { id: P1, kind: 'android' })).json, { ok: true, r: 'same' });
            assert.deepStrictEqual((await send({ t: 'zones', all: true }, { id: P2, kind: 'ios' })).json, { ok: true, r: 'ok' });
            assert.deepStrictEqual((await send({ t: 'dwell', sec: 95, tabs: { weather: 60, ocean_map: 35 } }, { id: P1, kind: 'android' })).json, { ok: true, r: 'ok' });
            assert.deepStrictEqual((await send({ t: 'dwell', sec: 20 }, { id: P2 })).json, { ok: true, r: 'ok' }, '종류 머리글이 없어도 전에 적힌 종류(ios)를 쓴다');
            assert.deepStrictEqual((await send({ t: 'dwell', sec: 'abc' }, { id: P1, kind: 'android' })).json, { ok: false, r: 'bad' });
            const seen = DA.getSeenSnapshot();
            assert.deepStrictEqual([seen[P1].kind, seen[P2].kind, seen[P1].first === seen[P1].last], ['android', 'ios', true]);
            const day = Object.keys(AE.getDwell()); assert.equal(day.length, 1);
            assert.deepStrictEqual(AE.getDwell()[day[0]], { android: { n: 1, sec: 95, b: [0, 1, 0, 0, 0], tabs: { weather: 60, ocean_map: 35 } }, ios: { n: 1, sec: 20, b: [1, 0, 0, 0, 0], tabs: {} } });
            assert.deepStrictEqual(Object.keys(AE.getOnboard()), [P1]); assert.deepStrictEqual(AE.getZones()[P1].z, ['부산앞바다']); assert.equal(AE.getZones()[P2].all, true);
        });
        await check('② 관리자 폰 — 머문 시간은 적지 않는다(r:"admin" — 합쳐 적어서 나중에 뺄 수 없다) · 대목·해역은 적되 조회에서 빠진다', async () => {
            const before = JSON.stringify(AE.getDwell());
            assert.deepStrictEqual((await send({ t: 'dwell', sec: 3000 }, { id: ADM, kind: 'android', admin: '1' })).json, { ok: false, r: 'admin' });
            assert.deepStrictEqual((await send({ t: 'dwell', sec: 3000 }, { id: ADM, kind: 'android' })).json, { ok: false, r: 'admin' }, '관리자 머리글이 없는 요청이어도 전에 적힌 표시를 따른다');
            assert.equal(JSON.stringify(AE.getDwell()), before);
            assert.deepStrictEqual((await send({ t: 'onboard', stage: 'done' }, { id: ADM, kind: 'android', admin: '1' })).json, { ok: true, r: 'ok' });
            assert.deepStrictEqual((await send({ t: 'zones', zones: ['울산앞바다'] }, { id: ADM, kind: 'android', admin: '1' })).json, { ok: true, r: 'ok' });
            const d = await (await fetch(base + '/api/admin/stats/insight', { headers: { 'X-Admin-Token': token } })).json();
            assert.deepStrictEqual(d.onboard.stages.map((x) => x.n), [1, 0, 0, 0, 0, 0, 0], '시작 1대(P1) — 관리자 폰의 「끝까지」는 안 센다');
            assert.equal(d.onboard.devices, 1); assert.equal(d.onboard.since, d.today);
            assert.deepStrictEqual([d.zones.devices, d.zones.picked, d.zones.notPicked], [2, 1, 1], 'P1 고름 · P2 전부 켬 · 관리자 폰 제외');
            assert.deepStrictEqual(d.zones.counts.slice(0, 2), [{ zone: '부산앞바다', n: 1 }, { zone: d.zones.counts[1].zone, n: 0 }]);
            assert.deepStrictEqual([d.dwell.n, d.dwell.sec, d.dwell.buckets, d.dwell.since], [2, 115, [1, 1, 0, 0, 0], d.today]);
            const ios = await (await fetch(base + '/api/admin/stats/insight?kind=ios', { headers: { 'X-Admin-Token': token } })).json();
            assert.deepStrictEqual([ios.dwell.n, ios.dwell.sec], [1, 20], '머문 시간은 폰 종류 조건을 따른다');
            assert.equal(ios.onboard.devices, 1, '처음 설정 과정·관심해역은 조건과 관계없이 전체');
        });
        await check('② 큰 본문·이상한 값이 와도 서버가 죽지 않고 200 으로 답한다', async () => {
            const many = []; for (let i = 0; i < 50000; i++) many.push('없는바다' + i);   // 본문 약 1MB — 운영 한도(5MB) 안
            const t0 = Date.now();
            assert.deepStrictEqual(await send({ t: 'zones', zones: many }, { id: P1, kind: 'android' }), { status: 200, json: { ok: false, r: 'bad' } });
            assert.ok(Date.now() - t0 < 5000, '모르는 이름 5만 개에 서버가 멈추지 않는다: ' + (Date.now() - t0) + 'ms');
            assert.deepStrictEqual(AE.getZones()[P1].z, ['부산앞바다'], '전에 고른 것은 그대로');
            assert.equal((await send({ t: 'dwell', sec: 1e308, tabs: { weather: 1e308 } }, { id: P1, kind: 'android' })).status, 200);
            const broken = await fetch(base + '/api/app-event', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Device-Id': P1 }, body: '{"t":"dwell","sec":' });
            assert.equal(broken.status, 400, '깨진 JSON 은 express 가 400 으로 막는다(창구까지 오지 않는다)');
            assert.equal((await send({ t: 'onboard', stage: 'start' }, { id: P1, kind: 'android' })).json.r, 'dup', '그 뒤에도 정상 요청을 받는다');
        });

        // ---------------------------------------------------------------- ④ 앱
        const { chromium } = require('playwright-core'); const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
        browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
        const html = read('client/index2.html');
        const navAt = html.indexOf('<nav class="main-tabs bottom-main-tabs" id="bottom-tab-bar"'); assert.ok(navAt !== -1, 'bottom-tab-bar 마크업이 있다');
        const nav = html.slice(navAt, html.indexOf('</nav>', navAt) + 6);
        const got = []; let mode = 'ok';   // mode: ok = 받았다고 답함 · fail = 500 · no = { ok:false }
        const web = express(); web.use(express.json());
        web.get('/', (req, res) => res.type('html').send('<!doctype html><title>t</title><script>window.CONFIG = { API_BASE: "" };</script>' + nav));
        web.post('/api/app-event', (req, res) => { got.push({ url: req.originalUrl, id: req.get('X-Device-Id'), kind: req.get('X-Client-Kind'), admin: req.get('X-Client-Admin'), body: req.body });
            if (mode === 'fail') return res.status(500).json({}); res.json(mode === 'no' ? { ok: false, r: 'nodevice' } : { ok: true, r: 'ok' }); });
        const ws = web.listen(0, '127.0.0.1'); await new Promise((r) => ws.once('listening', r));
        // capacitor-plugins.js 는 모듈이라 통째로 못 싣는다 → 해역 목록을 만드는 함수만 잘라 싣는다(앱이 실제로 쓰는 계산 그대로)
        const cap = read('client/capacitor-plugins.js'), fnAt = cap.indexOf('function selectedPushZones('), fnEnd = cap.indexOf('window.SeagnalPushZones = { selected: selectedPushZones };');
        assert.ok(fnAt !== -1 && fnEnd > fnAt, 'capacitor-plugins.js 에 해역 목록 함수가 있다');
        const zoneFn = cap.slice(fnAt, fnEnd) + '\nwindow.SeagnalPushZones = { selected: selectedPushZones };';
        try {
            /** 빈 화면에 앱 파일들을 싣는다. @param {object} [o] - { init: 먼저 돌릴 함수, noZones: 해역 함수 안 싣기 } @returns {Promise<object>} [연계] ← ④ */
            const open = async (o) => {
                o = o || {};
                const page = await browser.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
                page.inflight = 0;   // 아직 답이 안 온 보고 요청 수 — settle 이 이것이 0 이 될 때까지 기다린다
                page.on('request', (r) => { if (r.url().indexOf('/api/app-event') !== -1) page.inflight++; });
                const fin = (r) => { if (r.url().indexOf('/api/app-event') !== -1) page.inflight--; };
                page.on('requestfinished', fin); page.on('requestfailed', fin);
                await page.clock.install({ time: new Date('2026-01-15T03:00:00Z') });   // 시계를 손으로 넘긴다(KST 2026-01-15 12:00)
                if (o.init) await page.addInitScript(o.init);
                await page.goto('http://127.0.0.1:' + ws.address().port + '/');
                await page.addScriptTag({ path: path.join(root, 'client/js/shared/utils/utils.js') });
                await page.addScriptTag({ path: path.join(root, 'client/js/core/zone_split.js') });
                if (!o.noZones) await page.addScriptTag({ content: zoneFn });
                got.length = 0; mode = 'ok';
                await page.addScriptTag({ path: path.join(root, 'client/js/shared/utils/app_events.js') });
                assert.equal(await page.evaluate(() => typeof window.SeagnalAppEvents), 'object', '페이지 오류: ' + errs.join(' / '));
                page.errs = errs;
                return page;
            };
            /**
             * 보낸 요청의 답이 화면에 닿을 때까지 기다린다(화면 시계는 멈춰 있어 화면 안 타이머로는 못 기다린다).
             * 정해진 시간만 기다리면 느린 기계(자동 검사)에서 답이 오기 전에 다음 줄로 넘어간다 → 답이 안 온 요청이 0 이 될 때까지 본다.
             * @param {object} page - open() 이 준 화면  @returns {Promise<void>}  [연계] ← ④ · page.inflight 는 open() 이 센다
             */
            const settle = async (page) => {
                const wait = (ms) => new Promise((r) => setTimeout(r, ms));
                await wait(150); await page.evaluate(() => 1);   // 방금 부른 보내기가 요청으로 나갈 틈
                for (let i = 0; i < 200 && page.inflight > 0; i++) await wait(50);
                assert.equal(page.inflight, 0, '보고 요청의 답이 10초 안에 오지 않았다');
                await wait(50); await page.evaluate(() => 1); await page.evaluate(() => 1);   // 답을 받은 화면 쪽 처리가 끝날 틈
            };
            const hide = (page, hidden) => page.evaluate((h) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);

            await check('④ 대목 — 단계마다 「시작」과 그 묶음을 알리되 서버가 받았다고 답한 것은 다시 안 보낸다 · 기기 번호는 머리글로만(주소·본문에 없다)', async () => {
                const page = await open();
                assert.deepStrictEqual(await page.evaluate(() => window.SeagnalAppEvents.onboard('', 'welcome')), ['start']);
                await settle(page);
                assert.deepStrictEqual(await page.evaluate(() => window.SeagnalAppEvents.onboard('zone', 'zone-find')), ['zone']);
                await settle(page);
                assert.deepStrictEqual(await page.evaluate(() => window.SeagnalAppEvents.onboard('zone', 'zone-done')), ['zone_done']);
                await settle(page);
                assert.deepStrictEqual(await page.evaluate(() => [window.SeagnalAppEvents.onboard('zone', 'zone-done'), window.SeagnalAppEvents.onboard('push', 'push-start'), window.SeagnalAppEvents.onboard('tide', 'tide-tab'), window.SeagnalAppEvents.onboard('wx', 'wx-menu'), window.SeagnalAppEvents.onboard('', 'done'), window.SeagnalAppEvents.onboard('etc', 'x')]),
                    [[], ['push'], ['tide'], ['wx'], ['done'], []]);
                await settle(page);
                const id = await page.evaluate(() => localStorage.getItem('seagnal_device_id'));
                assert.ok(DA.isDeviceId(id), id);
                // 뒤의 넷(push·tide·wx·done)은 한꺼번에 보내서 서버에 닿는 차례가 정해져 있지 않다 → 차례가 아니라 「무엇이 몇 번 왔나」를 본다
                assert.ok(got.every((g) => g.body && g.body.t === 'onboard' && Object.keys(g.body).length === 2), JSON.stringify(got.map((g) => g.body)));
                assert.deepStrictEqual(got.map((g) => g.body.stage).sort(), ['start', 'zone', 'zone_done', 'push', 'tide', 'wx', 'done'].sort(), '일곱 대목이 한 번씩');
                assert.deepStrictEqual(got.slice(0, 3).map((g) => g.body.stage), ['start', 'zone', 'zone_done'], '하나씩 따로 보낸 앞의 셋은 보낸 차례대로');
                assert.ok(got.every((g) => g.url === '/api/app-event' && g.id === id && g.kind === 'web' && g.admin === '0' && !JSON.stringify(g.body).includes(id)));
                assert.deepStrictEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('seagnal_onboard_sent_v1'))).sort(), ['start', 'zone', 'zone_done', 'push', 'tide', 'wx', 'done'].sort(), '답이 온 차례는 정해져 있지 않다');
                assert.deepStrictEqual(page.errs, []); await page.close();
            });
            await check('④ 대목 — 서버가 못 받았으면(오류·{ok:false}) 폰에 적지 않고 다음 단계 때 다시 보낸다 · 보내는 중에는 겹쳐 보내지 않는다', async () => {
                const page = await open(); mode = 'fail';
                assert.deepStrictEqual(await page.evaluate(() => [window.SeagnalAppEvents.onboard('', 'welcome'), window.SeagnalAppEvents.onboard('', 'welcome')]), [['start'], []], '답이 오기 전 두 번째는 안 보낸다');
                await settle(page);
                assert.equal(await page.evaluate(() => localStorage.getItem('seagnal_onboard_sent_v1')), null);
                mode = 'no';
                assert.deepStrictEqual(await page.evaluate(() => window.SeagnalAppEvents.onboard('zone', 'zone-find')), ['start', 'zone']);
                await settle(page);
                assert.equal(await page.evaluate(() => localStorage.getItem('seagnal_onboard_sent_v1')), null);
                mode = 'ok';
                assert.deepStrictEqual(await page.evaluate(() => window.SeagnalAppEvents.onboard('zone', 'zone-find')), ['start', 'zone']);
                await settle(page);
                assert.deepStrictEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('seagnal_onboard_sent_v1'))).sort(), ['start', 'zone']);
                assert.equal(got.length, 5);
                await page.close();
            });
            await check('④ 관리자 폰 표시·번호 없는 폰 — 관리자 모드면 머리글 1 · 기기 번호를 못 얻으면 아무것도 보내지 않는다', async () => {
                let page = await open({ init: () => { localStorage.setItem('seagnal_admin_mode', 'true'); } });
                await page.evaluate(() => window.SeagnalAppEvents.onboard('', 'welcome')); await settle(page);
                assert.equal(got[0].admin, '1'); await page.close();
                page = await open(); await page.evaluate(() => { window.seagnalDeviceId = () => 'anonymous'; });
                assert.deepStrictEqual(await page.evaluate(() => [window.SeagnalAppEvents.onboard('', 'welcome'), window.SeagnalAppEvents.sendZones()]), [[], false]);
                await page.clock.runFor(10000); await hide(page, true); await settle(page);
                assert.deepStrictEqual(got, []); await page.close();
            });
            await check('④ 해역 — 앱이 뜨고 5초 뒤 한 번 · 하나도 안 껐으면 「전부」 · 껐으면 켜 둔 이름들 · 같은 날 같은 내용은 다시 안 보내고 · 바뀌면 가려질 때 보내고 · 다음 날 다시', async () => {
                const page = await open();
                await page.clock.runFor(4000); await settle(page); assert.equal(got.length, 0, '5초 전에는 안 보낸다');
                await page.clock.runFor(1500); await settle(page);
                assert.deepStrictEqual(got.map((g) => g.body), [{ t: 'zones', all: true }]);
                assert.equal(await page.evaluate(() => localStorage.getItem('seagnal_zones_sent_day')), '2026-01-15', 'KST 날짜');
                assert.equal(await page.evaluate(() => window.SeagnalAppEvents.sendZones()), false, '같은 날 같은 내용');
                // 해역 둘만 남기고 끈다(튜토리얼·설정에서 고른 것처럼) → 화면이 가려질 때 알린다
                await page.evaluate(() => { const all = window.SeagnalPushZones.selected({ target: 'all' }, {}), s = {}; all.forEach((z) => { s[z] = (z === '부산앞바다' || z === '제주도남서쪽바깥먼바다'); }); localStorage.setItem('weatherAppSettings_v1', JSON.stringify(s)); });
                got.length = 0; await hide(page, true); await settle(page);
                const zb = got.map((g) => g.body).filter((b) => b.t === 'zones');
                assert.deepStrictEqual(zb, [{ t: 'zones', zones: ['부산앞바다', '제주도남서쪽바깥먼바다'] }]);
                await hide(page, false); got.length = 0; await hide(page, true); await settle(page);
                assert.equal(got.filter((g) => g.body.t === 'zones').length, 0, '그대로면 또 가려져도 안 보낸다');
                await page.clock.fastForward(24 * 3600 * 1000); got.length = 0;   // 하루를 건너뛴다(그 사이 타이머를 하나하나 돌리지 않는다)
                assert.equal(await page.evaluate(() => window.SeagnalAppEvents.sendZones()), true, '다음 날은 같은 내용이어도 한 번');
                await settle(page); assert.equal(await page.evaluate(() => localStorage.getItem('seagnal_zones_sent_day')), '2026-01-16');
                await page.close();
            });
            await check('④ 해역 — 서버가 못 받았으면 날짜를 적지 않아 다음에 다시 보낸다 · 해역 목록을 아직 못 읽으면 보내지 않는다(전부 켬으로 지어내지 않는다)', async () => {
                let page = await open(); mode = 'fail';
                await page.clock.runFor(5500); await settle(page);
                assert.equal(got.length, 1); assert.equal(await page.evaluate(() => localStorage.getItem('seagnal_zones_sent_day')), null);
                mode = 'ok'; assert.equal(await page.evaluate(() => window.SeagnalAppEvents.sendZones()), true); await page.close();
                page = await open({ noZones: true });
                await page.clock.runFor(5500); await settle(page);
                assert.deepStrictEqual(got, []); await page.close();
            });
            await check('④ 머문 시간 — 화면이 가려질 때 한 번, 보고 있던 큰 탭별 초와 함께 · 다시 보이면 0부터 · 1초가 안 되면 안 보낸다', async () => {
                const page = await open();
                await page.clock.runFor(60000);                       // 특보정보 탭에서 60초
                await page.evaluate(() => { document.querySelectorAll('#bottom-tab-bar .tab-btn').forEach((b) => b.classList.toggle('active', b.getAttribute('data-target') === 'ocean-map-section')); });
                await page.clock.runFor(34000);                       // 해양종합정보 탭에서 34초
                got.length = 0; await hide(page, true); await settle(page);
                const d = got.filter((g) => g.body.t === 'dwell');
                assert.equal(d.length, 1);
                assert.ok(Math.abs(d[0].body.sec - 94) <= 2, '머문 시간 ' + d[0].body.sec);
                assert.ok(Math.abs(d[0].body.tabs.weather - 60) <= 2 && Math.abs(d[0].body.tabs.ocean_map - 34) <= 2, JSON.stringify(d[0].body.tabs));
                assert.deepStrictEqual(Object.keys(d[0].body.tabs).sort(), ['ocean_map', 'weather']);
                assert.ok(d[0].url === '/api/app-event' && DA.isDeviceId(d[0].id));
                // 가려진 동안은 안 센다 → 다시 보이고 10초 → 10초만
                await page.clock.runFor(300000); await hide(page, false); await page.clock.runFor(10000);
                got.length = 0; await hide(page, true); await settle(page);
                const d2 = got.filter((g) => g.body.t === 'dwell');
                assert.equal(d2.length, 1); assert.ok(Math.abs(d2[0].body.sec - 10) <= 2, '다시 본 시간 ' + d2[0].body.sec);
                // 화면을 닫는 신호(pagehide)가 뒤따라와도 또 보내지 않는다
                got.length = 0; await page.evaluate(() => window.dispatchEvent(new Event('pagehide'))); await settle(page);
                assert.equal(got.filter((g) => g.body.t === 'dwell').length, 0);
                await page.close();
            });
            await check('④ 머문 시간 — 폰이 잠들어 타이머가 멈췄다 깨어나면 그 사이를 통째로 더하지 않는다(한 번에 4초까지만)', async () => {
                const page = await open();
                await page.clock.runFor(10000);
                await page.clock.fastForward(3600 * 1000);            // 타이머가 못 돈 채 1시간이 흐른 것처럼(잠듦)
                await page.clock.runFor(2000);
                got.length = 0; await hide(page, true); await settle(page);
                const d = got.filter((g) => g.body.t === 'dwell');
                assert.equal(d.length, 1); assert.ok(d[0].body.sec >= 10 && d[0].body.sec <= 20, '잠든 1시간이 들어가지 않았다: ' + d[0].body.sec);
                await page.close();
            });
        } finally { ws.close(); }

        // ---------------------------------------------------------------- ⑤ 이어 붙인 곳
        await check('⑤ 앱이 보내는 해역 이름을 서버가 전부 안다(하나라도 모르면 그 해역은 조용히 0으로 남는다) · 수도 같다', async () => {
            const page = await browser.newPage();
            await page.addScriptTag({ path: path.join(root, 'client/js/core/zone_split.js') });
            await page.addScriptTag({ content: zoneFn });
            const names = await page.evaluate(() => window.SeagnalPushZones.selected({ target: 'all' }, {}));
            await page.close();
            const known = new Set(AE.allZones());
            assert.deepStrictEqual(names.filter((z) => !known.has(z)), [], '서버가 모르는 이름');
            assert.equal(names.length, known.size);
        });
        await check('⑤ index2.html — 보고 파일은 utils.js 바로 다음, 튜토리얼 파일보다 먼저 · 튜토리얼은 단계가 바뀔 때 한 줄로 알리고(지도에서 고르기 only 는 빼고) 실패해도 그대로 간다', () => {
            const order = (html.match(/<script[^>]+src="[^"]+"/g) || []).map((s) => s.replace(/.*src="([^"?]+).*/, '$1'));
            const iU = order.indexOf('js/shared/utils/utils.js'), iA = order.indexOf('js/shared/utils/app_events.js'), iT = order.indexOf('js/onboarding/tutorial_core.js');
            assert.ok(iU !== -1 && iA === iU + 1, 'utils.js 바로 다음: ' + iU + ',' + iA); assert.ok(iT > iA, '튜토리얼보다 먼저');
            const core = read('client/js/onboarding/tutorial_core.js');
            assert.ok(/try \{ if \(!_data\.only && window\.SeagnalAppEvents\) window\.SeagnalAppEvents\.onboard\(step\.group \|\| '', step\.id\); \}\s*\n\s*catch \(e\) \{ console\.warn\(/.test(core));
            // 앱이 묶음 이름으로 대목을 정한다 → 튜토리얼의 묶음 이름이 그대로여야 한다
            assert.ok(/var _GROUPS = \[\['zone', '관심해역'\], \['push', '특보 알림'\], \['tide', '조석 확인'\], \['wx', '해양기상정보'\]\];/.test(core), '튜토리얼 묶음 이름이 바뀌면 app_events.js GROUP_STAGE 도 바꿔야 한다');
            const zone = read('client/js/onboarding/tutorial_zone.js');
            assert.ok(/id: 'zone-done', group: 'zone'/.test(zone), "「관심해역 저장」 단계 id 'zone-done'");
            assert.ok(/id: 'done'/.test(read('client/js/onboarding/tutorial_steps.js')) || /id: 'done'/.test(core) || /id: 'done'/.test(zone), "마침 단계 id 'done'");
        });
        await check('⑤ 새 집계 키 5개 — 부르는 곳이 있고 이름표가 있다', () => {
            const labels = read('client/js/shared/utils/usage_keys.js');
            const at = { 'main.bulletin_list_open': 'client/js/forecast/alerts/alert_history.js', 'map.search_pick': 'client/js/ocean-map/map/ocean_map.js', 'map.timeline': 'client/js/ocean-map/timeline/ocean_timeline.js', 'hub.news_open': 'client/js/notice/news/news.js', 'chat.send': 'client/js/ai-chat/ai_chat.js' };
            Object.keys(at).forEach((k) => {
                assert.ok(labels.includes("'" + k + "':"), k + ' 이름표');
                assert.ok(new RegExp("trackUsage\\('" + k.replace('.', '\\.') + "'\\)").test(read(at[k])), k + ' 부르는 곳(' + at[k] + ')');
            });
        });
        await check('⑤ 새 기록 세 파일 — 백업 목록에 있고 · 서버를 끌 때 쓰고 · 저장소에 올라가지 않는다(.gitignore)', () => {
            const backup = read('local_server/cloud_backup.js'), srv = read('local_server/server.js'), ign = read('.gitignore');
            for (const f of ['onboard_stages.json', 'device_zones.json', 'dwell_time.json']) {
                assert.ok(backup.includes("'" + f + "'"), f + ' 백업');
                assert.ok(ign.includes('local_server/data/' + f + '*'), f + ' .gitignore');
                assert.equal(path.basename(realCfg.FILES[{ 'onboard_stages.json': 'ONBOARD_STAGES', 'device_zones.json': 'DEVICE_ZONES', 'dwell_time.json': 'DWELL_TIME' }[f]]), f);
            }
            assert.ok(/require\('\.\/services\/app_events'\)\.flushSync\(\)/.test(srv));
        });
    } finally { if (browser) await browser.close(); if (server) server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }

    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽음:', e); process.exit(1); });
