/**
 * ============================================================================
 * 파일명: local_server/scripts/test_device_activity.js
 * 역할  : 2026-12-14 통계 바탕 고치기 — 「어느 폰이 언제 왔나」 기록과 기능 사용 창구의 검사가 약속대로 도는지 본다.
 *         ① 서비스(device_activity.js): 기기 번호 꼴 · 처음/마지막 온 날 · 폰 종류·버전·관리자 표시 · 시간대 칸 · 하루 새 번호 한도 · 파일에 쓰고 다시 읽기
 *         ② 창구(POST /api/usage): 이름표 없는 키는 '_unknown' 한 칸 · 틀린 기기 번호('__proto__' 등)는 'anonymous' · 서버 객체가 오염되지 않는다
 *         ③ 창구(GET /api/visit): 머리글이 있으면 폰을 적고, 없으면(옛 화면) 종전대로만 돈다
 *         ④ 집계(GET /api/stats/usage): 관리자 폰은 빠지고 · 「화면 이동」(tab.…) 키는 종전 합계에 안 섞이고 byNav 로 따로 나온다
 *         ⑤ 화면(utils.js · app_init.js): 기기 번호를 만들어 쓰고 · 방문 기록에 머리글을 붙이고 · 아래 탭을 사람이 누르면 1건(막힌 탭은 0건)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/services/device_activity.js · routes/usage.js · routes/stats.js · services/admin_auth.js(vm 으로 따로 돌림)
 *                client/js/shared/utils/utils.js(seagnalDeviceId · seagnalClientKind · seagnalClientHeaders · USAGE_CLICK_KEYS)
 *                client/js/core/app_init.js(updateVisitorStats) · client/js/shared/utils/usage_keys.js · client/index2.html(탭 마크업)
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사 — 자료 폴더는 임시 폴더, 외부 호출 없음. 서비스에는 날짜를 직접 넘긴다(오늘 날짜에 기대지 않는다).
 *             창구는 서버 시각으로 날짜를 정하지만, 검사는 「어느 날짜든 그 안에 무엇이 적혔나」만 본다.
 * [실행] node local_server/scripts/test_device_activity.js   (Chromium 자리는 PW_CHROME 로 줄 수 있다)
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('assert'), { createRequire } = require('module');
const root = path.join(__dirname, '../..'), express = require('express');
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }
/** KST 값을 UTC 칸에 넣은 Date(라우터가 서비스에 넘기는 꼴). 예: kst('2026-01-15', 9) @returns {Date} [연계] ← ① */
const kst = (date, hour) => new Date(date + 'T' + String(hour).padStart(2, '0') + ':05:00Z');

(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'device-activity-'));
    const dataDir = path.join(tmp, 'data'); fs.mkdirSync(dataDir);
    let server, browser;
    try {
        // 자료 파일은 전부 임시 폴더로(서비스·라우터가 불러올 때 경로를 정하므로 그 전에 바꾼다)
        const cfgPath = require.resolve(path.join(root, 'local_server/config/server_config'));
        const realCfg = require(cfgPath);
        const FILES = {}; Object.keys(realCfg.FILES).forEach((k) => { FILES[k] = path.join(dataDir, path.basename(realCfg.FILES[k])); });
        require.cache[cfgPath].exports = Object.assign({}, realCfg, { DATA_DIR: dataDir, FILES });
        const svcPath = require.resolve(path.join(root, 'local_server/services/device_activity'));
        let DA = require(svcPath); DA.init();
        const A = 'dev_1700000000000_abcd1234', B = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';

        // ---------------------------------------------------------------- ① 서비스
        await check('① 기기 번호 꼴 — 앱이 만드는 두 꼴은 받고, 내부 이름·빈 값·너무 짧거나 긴 것은 안 받는다', () => {
            for (const ok of [A, B, 'dev_1700000000000_', 'abc12345']) assert.equal(DA.isDeviceId(ok), true, ok);
            for (const bad of ['constructor', '__proto__', 'prototype', 'hasOwnProperty', 'toString', 'anonymous', 'abc1234', 'x'.repeat(64) + '1', 'dev 1700000000000', '_dev_1700000000000', '', null, undefined, 12345678, {}, ['dev_1700000000000_a']]) assert.equal(DA.isDeviceId(bad), false, String(bad));
        });
        await check('① touch — 처음 온 날·마지막 온 날 · 폰 종류·버전은 맞는 값만 · 관리자 표시는 true/false 만 바꾸고 undefined 는 그대로 둔다', () => {
            assert.equal(DA.touch({ deviceId: A, kind: 'android', ver: '1.3.1', isAdmin: false, kstDate: kst('2026-01-15', 9) }), true);
            assert.deepStrictEqual(DA.getSeenSnapshot()[A], { first: '2026-01-15', last: '2026-01-15', kind: 'android', ver: '1.3.1' });
            DA.touch({ deviceId: A, kind: 'tv', ver: '<script>', kstDate: kst('2026-01-20', 23) });   // 모르는 종류·꼴 틀린 버전·관리자 값 없음(= /api/usage)
            assert.deepStrictEqual(DA.getSeenSnapshot()[A], { first: '2026-01-15', last: '2026-01-20', kind: 'android', ver: '1.3.1' });
            DA.touch({ deviceId: A, isAdmin: true, kstDate: kst('2026-01-20', 23) });
            assert.equal(DA.getSeenSnapshot()[A].admin, true); assert.ok(DA.adminDeviceSet().has(A));
            DA.touch({ deviceId: A, kstDate: kst('2026-01-21', 0) });
            assert.equal(DA.getSeenSnapshot()[A].admin, true, '/api/usage 처럼 관리자 값을 모르는 요청은 표시를 지우지 않는다');
            DA.touch({ deviceId: A, isAdmin: false, kstDate: kst('2026-01-21', 0) });
            assert.equal(DA.getSeenSnapshot()[A].admin, undefined); assert.equal(DA.adminDeviceSet().has(A), false);
            DA.touch({ deviceId: B, kind: 'ios', kstDate: kst('2026-01-21', 7) });
            assert.deepStrictEqual(DA.getSeenSnapshot()[B], { first: '2026-01-21', last: '2026-01-21', kind: 'ios' });
        });
        await check('① 시간대 칸 — 날짜×기기×시에 요청 수가 쌓인다 · 틀린 번호는 아무것도 안 적고 false', () => {
            const h = DA.getHoursSnapshot().byDevice;
            assert.deepStrictEqual(h['2026-01-15'], { [A]: { '09': 1 } });
            assert.deepStrictEqual(h['2026-01-20'], { [A]: { '23': 2 } });
            assert.deepStrictEqual(h['2026-01-21'], { [A]: { '00': 2 }, [B]: { '07': 1 } });
            const before = JSON.stringify([DA.getSeenSnapshot(), DA.getHoursSnapshot()]);
            for (const bad of ['constructor', '__proto__', 'anonymous', '', undefined]) assert.equal(DA.touch({ deviceId: bad, kind: 'android', kstDate: kst('2026-01-21', 7) }), false);
            assert.equal(JSON.stringify([DA.getSeenSnapshot(), DA.getHoursSnapshot()]), before);
            assert.equal(({}).first, undefined, '서버 객체가 오염되지 않았다');
        });
        await check('① 기능×시 — bumpFeatureHours 가 날짜×시×기능에 쌓는다', () => {
            DA.bumpFeatureHours({ features: ['ocean.wind', 'ocean.wave'], kstDate: kst('2026-01-21', 7) });
            DA.bumpFeatureHours({ features: ['ocean.wind'], kstDate: kst('2026-01-21', 7) });
            DA.bumpFeatureHours({ features: [], kstDate: kst('2026-01-21', 8) });
            assert.deepStrictEqual(DA.getHoursSnapshot().byFeature, { '2026-01-21': { '07': { 'ocean.wind': 2, 'ocean.wave': 1 } } });
        });
        await check('① 파일에 쓰고 다시 읽기 — flushSync 뒤 새로 불러와도 같은 값', () => {
            const seen = DA.getSeenSnapshot(), hours = DA.getHoursSnapshot();
            DA.flushSync(); DA.stop();
            assert.deepStrictEqual(JSON.parse(fs.readFileSync(FILES.DEVICE_SEEN, 'utf8')), seen);
            delete require.cache[svcPath]; DA = require(svcPath); DA.init();
            assert.deepStrictEqual(DA.getSeenSnapshot(), seen); assert.deepStrictEqual(DA.getHoursSnapshot(), hours);
        });
        await check('① 하루 새 번호 한도 — 한도를 넘는 새 번호는 안 적고(false), 아는 번호는 계속 적고, 다음 날은 다시 받는다', () => {
            const id = (i) => 'dev_1800000000000_n' + i;
            for (let i = 0; i < DA.MAX_NEW_PER_DAY; i++) assert.equal(DA.touch({ deviceId: id(i), kstDate: kst('2026-02-01', 1) }), true, 'i=' + i);
            assert.equal(DA.touch({ deviceId: id('over'), kstDate: kst('2026-02-01', 1) }), false);
            assert.equal(DA.getSeenSnapshot()[id('over')], undefined);
            assert.equal(DA.touch({ deviceId: A, kstDate: kst('2026-02-01', 2) }), true, '아는 번호는 한도와 상관없다');
            assert.equal(DA.touch({ deviceId: id(0), kstDate: kst('2026-02-01', 2) }), true);
            assert.equal(DA.touch({ deviceId: id('over'), kstDate: kst('2026-02-02', 1) }), true, '다음 날은 다시 받는다');
        });

        // ---------------------------------------------------------------- ②~④ 창구
        // 관리자 인증은 임시 폴더에서(실제 열쇠 파일·타이머를 건드리지 않는다 — test_survey_admin_guard 와 같은 방식)
        const authFile = path.join(root, 'local_server/services/admin_auth.js'), authMod = { exports: {} };
        vm.runInNewContext(fs.readFileSync(authFile, 'utf8'), { module: authMod, exports: authMod.exports, require: createRequire(authFile), __dirname: path.join(tmp, 'auth', 'services'), __filename: authFile,
            process: { env: { ADMIN_PASSWORD: 'test-only-password' } }, console: { log() {}, warn() {}, error() {} }, Buffer, Date, Map, setInterval: () => ({ unref() {} }), clearInterval() {} }, { filename: authFile });
        fs.mkdirSync(path.join(tmp, 'auth', 'data'), { recursive: true });
        require.cache[require.resolve(authFile)] = { id: authFile, filename: authFile, loaded: true, exports: authMod.exports };
        const token = authMod.exports.issueToken('test-only-password', false).token;
        // 새 서비스 인스턴스로(① 의 한도 시험 번호가 섞이지 않게 파일도 비운다)
        DA.stop(); for (const f of [FILES.DEVICE_SEEN, FILES.USAGE_HOURS]) fs.rmSync(f, { force: true });
        delete require.cache[svcPath]; DA = require(svcPath);
        const usageQueue = require(path.join(root, 'local_server/services/usage_queue'));
        const L = console.log; console.log = () => {};
        const app = express(); app.use(express.json());
        try { app.use(require(path.join(root, 'local_server/routes/stats'))); app.use(require(path.join(root, 'local_server/routes/usage'))); } finally { console.log = L; }
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        const usage = (body) => fetch(base + '/api/usage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
        /** 날짜를 가리지 않고 기기별 기능 건수를 합친다. @returns {Object<string,Object<string,number>>} [연계] ← ② */
        const byDevice = () => { const out = {}, s = usageQueue.getStatsSnapshot(); Object.keys(s).forEach((d) => Object.keys(s[d]).forEach((dev) => { out[dev] = out[dev] || {}; Object.keys(s[d][dev]).forEach((f) => { out[dev][f] = (out[dev][f] || 0) + s[d][dev][f]; }); })); return out; };
        const ADMIN = 'dev_1700000000001_admin001', TABONLY = 'dev_1700000000002_tabonly1';

        await check('② /api/usage — 이름표 있는 키는 그 이름으로 · 없는 키·글자가 아닌 값은 _unknown · 늘 { ok:true }', async () => {
            assert.deepStrictEqual(await usage({ deviceId: A, feature: 'ocean.wind' }), { ok: true });
            await usage({ deviceId: A, features: ['ocean.wind', 'ocean.wave', 'zzz.made_up', 'constructor', 42, null] });
            await usage({ deviceId: A }); await usage({ deviceId: A, features: [] }); await usage({});
            assert.deepStrictEqual(byDevice()[A], { 'ocean.wind': 2, 'ocean.wave': 1, _unknown: 4 });
        });
        await check('② /api/usage — 틀린 기기 번호는 anonymous 로 센다 · __proto__·constructor 를 보내도 서버 객체가 오염되지 않는다', async () => {
            for (const bad of ['__proto__', 'constructor', 'toString', '', 'x', { a: 1 }, 123]) await usage({ deviceId: bad, feature: 'ocean.cctv' });
            await usage({ feature: 'ocean.cctv' });
            assert.equal(byDevice().anonymous['ocean.cctv'], 8);
            assert.equal(({})['ocean.cctv'], undefined); assert.equal(Object['ocean.cctv'], undefined); assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'ocean.cctv'), false);
            assert.deepStrictEqual(Object.keys(byDevice()).sort(), [A, 'anonymous'].sort());
        });
        await check('② /api/usage — 그 폰이 왔다는 것과 시간대도 같이 적힌다(기능×시 · 기기×시)', async () => {
            assert.ok(DA.getSeenSnapshot()[A] && DA.getSeenSnapshot()[A].last === DA.getSeenSnapshot()[A].first);
            const h = DA.getHoursSnapshot();
            const featTotal = {}; Object.values(h.byFeature).forEach((day) => Object.values(day).forEach((slot) => Object.keys(slot).forEach((f) => { featTotal[f] = (featTotal[f] || 0) + slot[f]; })));
            assert.deepStrictEqual(featTotal, { 'ocean.wind': 2, 'ocean.wave': 1, _unknown: 4, 'ocean.cctv': 8 });
            const devTotal = {}; Object.values(h.byDevice).forEach((day) => Object.keys(day).forEach((dev) => Object.values(day[dev]).forEach((n) => { devTotal[dev] = (devTotal[dev] || 0) + n; })));
            assert.deepStrictEqual(devTotal, { [A]: 2 }, '기능이 하나라도 있는 요청 2번 — anonymous 는 기기×시에 안 적는다');
        });
        await check('③ /api/visit — 머리글이 있으면 폰 종류·버전·관리자 표시를 적는다(방문 수를 안 올리는 조회에서도) · 머리글이 없으면 종전대로만', async () => {
            const visit = (q, headers) => fetch(base + '/api/visit' + q, { headers }).then((r) => r.json());
            const v0 = await visit('?inc=false', {});
            assert.equal(typeof v0.total, 'number'); assert.deepStrictEqual(Object.keys(DA.getSeenSnapshot()), [A], '머리글 없는 요청은 새 기록을 만들지 않는다');
            const v1 = await visit('', { 'X-Device-Id': B, 'X-Client-Kind': 'ios', 'X-Client-Admin': '0' });
            assert.equal(v1.total, v0.total + 1, '방문 수는 종전대로 1 오른다');
            assert.equal(DA.getSeenSnapshot()[B].kind, 'ios'); assert.equal(DA.getSeenSnapshot()[B].admin, undefined);
            await visit('?inc=false', { 'X-Device-Id': ADMIN, 'X-Client-Kind': 'android', 'X-App-Version': '1.3.1', 'X-Client-Admin': '1' });
            const row = DA.getSeenSnapshot()[ADMIN];
            assert.equal(row.kind, 'android'); assert.equal(row.ver, '1.3.1'); assert.equal(row.admin, true);
            await visit('?inc=false', { 'X-Device-Id': 'constructor', 'X-Client-Kind': 'android' });
            assert.deepStrictEqual(Object.keys(DA.getSeenSnapshot()).sort(), [A, B, ADMIN].sort());
        });
        await check('④ /api/stats/usage — 관리자 폰은 빠진다 · 화면 이동(tab.…) 키는 종전 합계·기능별·기기 수에 안 섞이고 byNav 로 따로 나온다', async () => {
            const get = () => fetch(base + '/api/stats/usage', { headers: { 'X-Admin-Token': token } }).then((r) => r.json());
            const before = await get();
            // 합계는 저장된 것 전부와 같다(빈 자료 폴더에서 usage_queue 가 처음 뜰 때 넣는 옛 보정값도 들어 있어 숫자를 손으로 적지 않는다)
            const stored = Object.values(byDevice()).reduce((s, f) => s + Object.values(f).reduce((a, n) => a + n, 0), 0);
            assert.equal(before.totalEvents, stored); assert.equal(before.excludedAdminDevices, 0); assert.deepStrictEqual(before.byNav, {});
            await usage({ deviceId: ADMIN, features: ['ocean.wind', 'ocean.wind', 'tab.ocean_map'] });
            await usage({ deviceId: A, features: ['tab.ocean_map', 'tab.sub.marine_chart', 'ocean.wind'] });
            await usage({ deviceId: TABONLY, feature: 'tab.weather' });
            const after = await get();
            assert.equal(after.totalEvents, before.totalEvents + 1, '늘어난 것은 A 의 ocean.wind 1건뿐');
            assert.equal(after.byFeature['ocean.wind'], 3); assert.ok(!Object.keys(after.byFeature).some((k) => k.indexOf('tab.') === 0));
            assert.deepStrictEqual(after.byNav, { 'tab.ocean_map': 1, 'tab.sub.marine_chart': 1, 'tab.weather': 1 });
            assert.equal(after.excludedAdminDevices, 1);
            assert.equal(after.deviceCount, before.deviceCount, '관리자 폰·탭만 누른 폰은 기기 수에 안 들어간다');
            assert.equal(after.trend.reduce((s, t) => s + t.total, 0), after.totalEvents);
            assert.equal(Object.values(after.byAffiliation).reduce((s, n) => s + n, 0), after.totalEvents);
        });
        await check('④ 이름표 — 화면 이동 키 8개가 「화면 이동」 묶음에 있고, 화면이 세는 키와 서버가 빼는 앞말(tab.)이 맞는다', () => {
            const LABELS = require(path.join(root, 'client/js/shared/utils/usage_keys.js'));
            const utils = fs.readFileSync(path.join(root, 'client/js/shared/utils/utils.js'), 'utf8');
            const keys = (utils.match(/'tab\.[a-z_.]+'/g) || []).map((s) => s.slice(1, -1));
            assert.equal(new Set(keys).size, 8, keys.join(','));
            keys.forEach((k) => assert.ok(/^화면 이동 · /.test(LABELS[k] || ''), k + ' → ' + LABELS[k]));
            assert.deepStrictEqual(Object.keys(LABELS).filter((k) => /^화면 이동 · /.test(LABELS[k])).sort(), Array.from(new Set(keys)).sort());
            assert.ok(LABELS.__groups.indexOf('화면 이동') !== -1);
            assert.ok(/const NAV_PREFIX = 'tab\.';/.test(fs.readFileSync(path.join(root, 'local_server/routes/usage.js'), 'utf8')));
        });

        // ---------------------------------------------------------------- ⑤ 화면
        const { chromium } = require('playwright'); const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
        browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
        const html = fs.readFileSync(path.join(root, 'client/index2.html'), 'utf8');
        const grab = (id) => { const i = html.indexOf('<nav class="' + (id === 'bottom-tab-bar' ? 'main-tabs bottom-main-tabs' : 'sub-tabs bottom-sub-tabs') + '" id="' + id + '"'); assert.ok(i !== -1, id + ' 마크업이 있다'); return html.slice(i, html.indexOf('</nav>', i) + 6); };
        const seen = [], web = express(); web.use(express.json());
        web.get('/', (req, res) => res.type('html').send('<!doctype html><title>t</title><script>window.CONFIG = { API_BASE: "" };</script>' + grab('weather-sub-tabs') + grab('ocean-safety-sub-tabs') + grab('bottom-tab-bar')
            + '<span id="today-count"></span><span id="total-count"></span>'));
        web.get('/api/visit', (req, res) => { seen.push({ url: req.originalUrl, id: req.get('X-Device-Id'), kind: req.get('X-Client-Kind'), admin: req.get('X-Client-Admin'), ver: req.get('X-App-Version') }); res.json({ today: 3, total: 1234 }); });
        web.post('/api/usage', (req, res) => { seen.push({ usage: req.body }); res.json({ ok: true }); });
        const ws = web.listen(0, '127.0.0.1'); await new Promise((r) => ws.once('listening', r));
        try {
            const open = async (init) => {
                const page = await browser.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
                if (init) await page.addInitScript(init);
                await page.goto('http://127.0.0.1:' + ws.address().port + '/');
                await page.addScriptTag({ path: path.join(root, 'client/js/shared/utils/utils.js') });
                assert.equal(await page.evaluate(() => typeof window.seagnalDeviceId), 'function', '페이지 오류: ' + errs.join(' / '));
                return page;
            };
            await check('⑤ 화면: 기기 번호가 없으면 만들어 저장하고(같은 꼴) 다음부터 같은 번호를 쓴다 · 첫 기능 사용이 anonymous 로 가지 않는다', async () => {
                const page = await open(); seen.length = 0;
                assert.equal(await page.evaluate(() => localStorage.getItem('seagnal_device_id')), null);
                await page.evaluate(() => window.trackUsage('ocean.wind'));
                await page.waitForFunction(() => !!localStorage.getItem('seagnal_device_id'));
                const id = await page.evaluate(() => localStorage.getItem('seagnal_device_id'));
                assert.ok(/^dev_\d{13}_[a-z0-9]{1,8}$/.test(id), id); assert.ok(DA.isDeviceId(id), '서버 검사를 지나는 꼴');
                await page.evaluate(() => window.trackUsageMany(['ocean.wave', 'ocean.wave']));
                for (let i = 0; i < 20 && seen.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
                assert.deepStrictEqual(seen, [{ usage: { deviceId: id, feature: 'ocean.wind' } }, { usage: { deviceId: id, features: ['ocean.wave'] } }]);
                await page.close();
            });
            await check('⑤ 화면: 방문 기록에 머리글이 붙는다 — 기기 번호·폰 종류(web)·관리자 여부 · 주소(?뒤)에는 기기 번호가 없다', async () => {
                const page = await open(); seen.length = 0;
                await page.addScriptTag({ path: path.join(root, 'client/js/core/app_init.js') });
                await page.evaluate(() => window.updateVisitorStats());
                const id = await page.evaluate(() => localStorage.getItem('seagnal_device_id'));
                assert.deepStrictEqual(seen[seen.length - 1], { url: '/api/visit', id, kind: 'web', admin: '0', ver: undefined });
                assert.equal(await page.evaluate(() => document.getElementById('total-count').textContent), '1,234', '방문자 숫자는 종전대로 그린다');
                await page.evaluate(() => { localStorage.setItem('seagnal_admin_mode', 'true'); return window.updateVisitorStats(); });
                assert.deepStrictEqual(seen[seen.length - 1], { url: '/api/visit?inc=false', id, kind: 'web', admin: '1', ver: undefined });
                await page.close();
            });
            await check('⑤ 화면: 안드로이드 앱 안이면 종류 android + 앱 버전 · 아이폰 홈 화면 앱이면 ios · 버전 답이 없어도 1초 뒤 버전 없이 보낸다', async () => {
                let page = await open(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { App: { getInfo: async () => ({ version: '1.3.1' }) } } }; });
                assert.deepStrictEqual(await page.evaluate(async () => { const h = await window.seagnalClientHeaders(); return [h['X-Client-Kind'], h['X-App-Version']]; }), ['android', '1.3.1']);
                await page.close();
                page = await open(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { App: { getInfo: () => new Promise(() => {}) } } }; });
                assert.deepStrictEqual(await page.evaluate(async () => { const h = await window.seagnalClientHeaders(); return [h['X-Client-Kind'], h['X-App-Version'], !!h['X-Device-Id']]; }), ['android', undefined, true]);
                await page.close();
                page = await open(() => { Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)' }); Object.defineProperty(navigator, 'standalone', { get: () => true }); });
                assert.equal(await page.evaluate(() => window.seagnalClientKind()), 'ios');
                await page.close();
                page = await open(() => { Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)' }); });
                assert.equal(await page.evaluate(() => window.seagnalClientKind()), 'web', '사파리 탭은 홈 화면 앱이 아니다');
                await page.close();
            });
            await check('⑤ 화면: 아래 큰 탭·작은 탭을 사람이 누르면 1건씩 · 점검으로 막힌 탭(data-blocked)과 해양생활 활동 탭은 여기서 세지 않는다', async () => {
                const page = await open(); seen.length = 0;
                await page.addStyleTag({ content: 'nav{display:block!important;position:static!important} nav button{display:inline-block!important;width:auto!important;height:20px!important;visibility:visible!important;opacity:1!important}' });
                const press = async (sel) => { const n = seen.length; await page.click(sel); await new Promise((r) => setTimeout(r, 120)); return seen.slice(n).map((x) => x.usage && x.usage.feature); };
                assert.deepStrictEqual(await press('#bottom-tab-bar .tab-btn[data-target="ocean-map-section"] .tab-btn-label'), ['tab.ocean_map'], '글자를 눌러도 버튼으로 센다');
                assert.deepStrictEqual(await press('#bottom-tab-bar .tab-btn[data-target="weather-group"]'), ['tab.weather']);
                assert.deepStrictEqual(await press('#bottom-tab-bar .tab-btn[data-target="ocean-life-group"]'), ['tab.ocean_life']);
                assert.deepStrictEqual(await press('#bottom-tab-bar .tab-btn[data-target="promo-section"]'), ['tab.news_hub']);
                assert.deepStrictEqual(await press('#weather-sub-tabs .sub-tab-btn[data-target="weather-alert-section"]'), ['tab.sub.weather_alert']);
                assert.deepStrictEqual(await press('#weather-sub-tabs .sub-tab-btn[data-target="marine-chart-section"]'), ['tab.sub.marine_chart']);
                assert.deepStrictEqual(await press('#ocean-safety-sub-tabs .sub-tab-btn[data-target="ocean-safety-section"]'), ['tab.sub.ocean_safety']);
                assert.deepStrictEqual(await press('#ls-life-sub-btn'), ['tab.sub.ocean_life']);
                assert.deepStrictEqual(await press('#ocean-safety-sub-tabs .ls-hidden-sub[data-target="surfing-section"]'), [], '활동 탭은 종전 키(life.*.tab)가 센다');
                await page.evaluate(() => { document.querySelector('#bottom-tab-bar .tab-btn[data-target="promo-section"]').dataset.blocked = 'true'; });
                assert.deepStrictEqual(await press('#bottom-tab-bar .tab-btn[data-target="promo-section"]'), [], '막힌 탭은 열리지 않았으니 세지 않는다');
                const n = seen.length; await page.evaluate(() => document.querySelector('#bottom-tab-bar .tab-btn[data-target="weather-group"]').click()); await new Promise((r) => setTimeout(r, 120));
                assert.equal(seen.length, n, '프로그램이 누른 것은 세지 않는다');
                await page.close();
            });
        } finally { ws.close(); }
    } finally { if (browser) await browser.close(); if (server) server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽음:', e); process.exit(1); });
