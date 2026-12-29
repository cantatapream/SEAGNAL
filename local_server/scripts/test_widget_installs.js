/**
 * ============================================================================
 * 파일명: local_server/scripts/test_widget_installs.js
 * 역할  : 2026-12-29 홈 화면 위젯 통계 — 휴대폰이 보낸 「놓인 위젯 목록」이 약속대로 적히고 세어지는지 본다.
 *         ① 기록(widget_installs.js): 놓음·지움·크기 바뀜 · 틀린 목록은 「다 지웠다」로 안 적는다 · 오래된 것 지우기 · 한도 · 파일에 쓰고 다시 읽기
 *         ② 창구(POST /api/widget-state): 모르는 기기 번호는 안 받는다 · 「그 폰이 앱에 왔다」로 적지 않는다 · 늘 200
 *         ③ 계산(stats_insight.js widgets): 소식 끊긴 폰·관리자 폰 빼기 · 종류·묶음 · 놓음/지움 · 일주일 뒤에도 남음 · 기록 전 날은 null
 *         ④ 앱과 안드로이드: 기기 번호를 넘기는 길 · 매니페스트·플러그인 등록 · 서버 이름표와 화면 이름표가 같다 · 백업·끌 때 쓰기
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/services/widget_installs.js · stats_insight.js · routes/usage.js · client/js/shared/utils/app_events.js
 *                client/js/admin/admin_stats_insight.js · android …/widgetstats/ · AndroidManifest.xml · MainActivity.java
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES
 *  - 화면(위젯 탭)은 test_stats_insight.js 가 본다.
 * [로드 순서] 독립 검사 — 자료 폴더는 임시 폴더, 외부 호출 없음. 서비스와 계산에는 날짜를 직접 넘긴다.
 * [실행] node local_server/scripts/test_widget_installs.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('assert'), express = require('express');
const root = path.join(__dirname, '../..');
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const kst = (date) => new Date(date + 'T09:05:00Z');
const w = (i, c, h, width) => ({ i, c, w: width === undefined ? 350 : width, h: h === undefined ? 452 : h });
const body = (ws, font) => ({ font: font || 'medium', sw: 360, sh: 800, ws });

(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'widget-installs-'));
    let server;
    try {
        const cfgPath = require.resolve(path.join(root, 'local_server/config/server_config')), realCfg = require(cfgPath);
        const FILES = {}; Object.keys(realCfg.FILES).forEach((k) => { FILES[k] = path.join(tmp, path.basename(realCfg.FILES[k])); });
        require.cache[cfgPath].exports = Object.assign({}, realCfg, { DATA_DIR: tmp, FILES });
        const DA = require(path.join(root, 'local_server/services/device_activity'));
        const wiPath = require.resolve(path.join(root, 'local_server/services/widget_installs'));
        const SI = require(path.join(root, 'local_server/services/stats_insight'));
        /** 서비스를 새로 불러온다. @param {boolean} [clean] 파일도 지운다 @returns {object} [연계] ← ①② */
        const fresh = (clean) => { if (clean) fs.rmSync(FILES.WIDGET_INSTALLS, { force: true }); if (require.cache[wiPath]) require.cache[wiPath].exports.stop(); delete require.cache[wiPath]; const s = require(wiPath); s.init(); return s; };
        let WI = fresh(true);
        const A = 'dev_1700000000000_aaaa1111', B = 'dev_1700000000000_bbbb2222';
        const put = (id, date, ws, font) => WI.record({ deviceId: id, body: body(ws, font), kstDate: kst(date), now: 5 });

        // ---------------------------------------------------------------- ① 기록
        await check('① 놓음 → 그대로 → 크기 바뀜 → 하나 지움 → 다 지움', () => {
            assert.equal(put(A, '2026-01-10', [w(7, 'WarnWidgetProvider'), w(8, 'TideWidgetMid', 268, 200)], 'large'), 'ok');
            assert.deepStrictEqual(WI.get(), { start: '2026-01-10', at: 5, dev: { [A]: { last: '2026-01-10', font: 'large', ws: [
                { a: '2026-01-10', i: 7, k: 'warn', h: 56, full: true }, { a: '2026-01-10', i: 8, k: 'graph3', h: 34, full: false }] } } });
            put(A, '2026-01-11', [w(7, 'WarnWidgetProvider', 200), w(8, 'TideWidgetMid', 268, 200)]);
            assert.deepStrictEqual(WI.get().dev[A].ws[0], { a: '2026-01-10', i: 7, k: 'warn', h: 25, full: true }, '크기만 바뀌면 놓은 날은 그대로');
            put(A, '2026-01-12', [w(8, 'TideWidgetMid', 268, 200)]);
            assert.equal(WI.get().dev[A].ws[0].z, '2026-01-12'); assert.equal(WI.get().dev[A].ws[1].z, undefined);
            put(A, '2026-01-13', []);
            assert.deepStrictEqual(WI.get().dev[A].ws.map((x) => x.z), ['2026-01-12', '2026-01-13']);
        });
        await check('① 틀린 목록은 「다 지웠다」로 적지 않는다 · 위젯을 놓은 적 없는 폰의 빈 목록은 안 적는다 · 모르는 본체 이름은 etc', () => {
            put(B, '2026-01-13', [w(1, 'WarnWidgetProvider')]);
            for (const bad of [undefined, null, 'x', {}, [null], [{ i: 'a', c: 'WarnWidgetProvider' }], [{ i: 3 }]]) assert.equal(WI.record({ deviceId: B, body: { ws: bad }, kstDate: kst('2026-01-14'), now: 6 }), 'bad', JSON.stringify(bad));
            assert.equal(WI.record({ deviceId: '__proto__', body: body([]), kstDate: kst('2026-01-14'), now: 6 }), 'bad');
            assert.equal(WI.get().dev[B].ws[0].z, undefined); assert.equal(WI.get().dev[B].last, '2026-01-13');
            assert.equal(put('dev_1700000000000_cccc3333', '2026-01-14', []), 'none');
            assert.equal(Object.keys(WI.get().dev).length, 2);
            put(B, '2026-01-14', [w(1, 'WarnWidgetProvider'), w(2, 'constructor', 0)]);
            assert.deepStrictEqual(WI.get().dev[B].ws[1], { a: '2026-01-14', i: 2, k: 'etc' }, '크기를 모르면 크기 칸이 없다');
        });
        await check('① 파일에 쓰고 다시 읽기 · 바뀐 것이 없으면 안 쓴다', () => {
            WI.flushSync(); const before = WI.get(); WI = fresh(); assert.deepStrictEqual(WI.get(), before);
            fs.rmSync(FILES.WIDGET_INSTALLS); WI.flushSync(); assert.ok(!fs.existsSync(FILES.WIDGET_INSTALLS));
        });
        await check('① 120일 넘은 지운 위젯과 소식 끊긴 폰은 지운다 · 놓여 있는 것은 오래돼도 남는다 · 한 폰 100줄 한도', () => {
            WI = fresh(true);
            put(A, '2026-01-01', [w(1, 'WarnWidgetProvider'), w(2, 'TideWidgetMid')]); put(B, '2026-01-01', [w(1, 'WarnWidgetProvider')]);
            put(A, '2026-01-02', [w(1, 'WarnWidgetProvider')]);
            put(A, '2026-03-01', [w(1, 'WarnWidgetProvider')]);
            put(A, '2026-05-10', [w(1, 'WarnWidgetProvider')]);
            assert.deepStrictEqual(Object.keys(WI.get().dev), [A]); assert.deepStrictEqual(WI.get().dev[A].ws.map((x) => x.i), [1]);
            for (let i = 10; i < 200; i++) put(A, '2026-05-11', [w(1, 'WarnWidgetProvider'), w(i, 'TideWidgetMid')]);
            const ws = WI.get().dev[A].ws; assert.equal(ws.length, 100); assert.ok(ws.some((x) => x.i === 1 && !x.z), '놓여 있는 것은 버리지 않는다');
        });

        // ---------------------------------------------------------------- ③ 계산
        const T = '2026-03-31', ago = (n) => SI.dayStr(SI.dayNum(T) - n);
        const seen = {}; ['p1', 'p2', 'p3', 'p4', 'adm'].forEach((k) => { seen[k] = { kind: 'android', last: ago(1), first: ago(50) }; });
        seen.p3.last = ago(40); seen.adm.admin = true; seen.ios1 = { kind: 'ios', last: T }; seen.old = { kind: 'android', last: ago(31) };
        const ws = (k, a, z, h) => Object.assign({ i: 1, k, a: ago(a), h: h || 60, full: true }, z == null ? {} : { z: ago(z) });
        const data = { start: ago(20), at: 9, dev: {
            p1: { last: T, font: 'small', ws: [ws('warn', 20), ws('graph5', 20, null, 25), ws('graph5', 3), ws('text2', 15, 12)] },
            p2: { last: ago(6), font: 'large', ws: [ws('text3', 10, null, 40)] },
            p3: { last: ago(1), font: 'medium', ws: [ws('graph2', 2)] },
            p4: { last: ago(7), font: 'medium', ws: [ws('warn', 18)] },
            adm: { last: T, font: 'medium', ws: [ws('warn', 20)] }, gone: { last: T, ws: [ws('warn', 1)] } } };
        await check('③ 쓰는 폰·종류·크기 — 소식이 7일 끊긴 폰(p4)·관리자 폰·모르는 폰은 뺀다 · 같은 종류 둘은 한 대', () => {
            const r = SI.widgets({ today: T, days: 7, data, seen });
            assert.deepStrictEqual([r.devices, r.count, r.quiet, r.today, r.both], [3, 5, 1, 1, 1]);
            assert.deepStrictEqual(r.kinds, { warn: 1, graph5: 1, text3: 1, graph2: 1 }); assert.deepStrictEqual(r.groups, { warn: 1, graph: 2, text: 1 });
            assert.deepStrictEqual([r.sizes, r.sized, r.full], [[1, 1, 3], 5, 5]); assert.deepStrictEqual(r.fonts, { small: 1, medium: 1, large: 1 });
            assert.equal(r.users, 4, '앱을 연 p1·p2·p4 + 앱은 안 열었지만 위젯을 쓰는 p3');
            assert.deepStrictEqual([r.start, r.days, r.at], [ago(20), 21, 9]);
        });
        await check('③ 날짜별 — 놓음·지움 · 소식이 끊긴 폰은 7일 뒤 빠진다 · 기록 전 날은 null · 일주일 뒤에도 남음', () => {
            const r = SI.widgets({ today: T, days: 30, data, seen });
            const on = (n) => r.daily[29 - n];
            assert.equal(r.daily.length, 30); assert.deepStrictEqual(on(21), { date: ago(21), n: null, add: 0, del: 0 });
            assert.deepStrictEqual(on(20), { date: ago(20), n: 1, add: 2, del: 0 }); assert.equal(on(12).del, 1);
            assert.deepStrictEqual([on(1).n, on(0).n], [4, 3], 'p4 는 마지막 소식에서 6일째까지만 센다');
            assert.deepStrictEqual([r.added, r.removed], [7, 1]);
            assert.deepStrictEqual(r.kept, { n: 3, of: 4 }, 'p1 warn·graph5 와 p4 는 남음, p1 text2 는 사흘 만에 지움, p2 는 7일 전에 소식이 끊겨 뺀다');
            assert.equal(SI.widgets({ today: T, days: 7, data, seen }).added, 2);
        });
        await check('③ 기록이 없을 때 — start null · 남음 null · 날짜는 모두 null', () => {
            const r = SI.widgets({ today: T, days: 7, data: { start: null, at: 0, dev: {} }, seen: {} });
            assert.deepStrictEqual([r.start, r.days, r.devices, r.users, r.kept, r.daily.every((x) => x.n === null)], [null, 0, 0, 0, null, true]);
        });

        // ---------------------------------------------------------------- ② 창구
        WI = fresh(true);
        const app = express(); app.use(express.json()); app.use(require(path.join(root, 'local_server/routes/usage')));
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const send = async (b, id) => { const r = await fetch('http://127.0.0.1:' + server.address().port + '/api/widget-state', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, id ? { 'X-Device-Id': id } : {}), body: JSON.stringify(b) }); return [r.status, await r.json()]; };
        await check('② 모르는 기기 번호는 안 받는다 · 아는 폰만 적고, 「앱에 왔다」로는 적지 않는다', async () => {
            for (const id of [undefined, '__proto__', A]) assert.deepStrictEqual(await send(body([w(1, 'WarnWidgetProvider')]), id), [200, { ok: false, r: 'nodevice' }], String(id));
            assert.deepStrictEqual(WI.get().dev, {});
            DA.touch({ deviceId: A, kind: 'android', kstDate: kst('2026-01-10') });
            const seenBefore = JSON.stringify(DA.getSeenSnapshot()), hoursBefore = JSON.stringify(DA.getHoursSnapshot());
            assert.deepStrictEqual(await send(body([w(1, 'WarnWidgetProvider')]), A), [200, { ok: true, r: 'ok' }]);
            assert.equal(WI.get().dev[A].ws[0].k, 'warn');
            assert.equal(JSON.stringify(DA.getSeenSnapshot()), seenBefore); assert.equal(JSON.stringify(DA.getHoursSnapshot()), hoursBefore);
            assert.deepStrictEqual(await send({ ws: 'x' }, A), [200, { ok: false, r: 'bad' }]); assert.deepStrictEqual(await send([], A), [200, { ok: false, r: 'bad' }]);
        });

        // ---------------------------------------------------------------- ④ 이어 붙인 곳
        await check('④ 앱 — 안드로이드 본체에 기기 번호·글자 크기를 넘긴다 · 번호가 없거나 플러그인이 없으면 안 부른다', () => {
            const run = (plugins, id) => {
                const timers = [], on = {};
                const win = { document: { addEventListener() {}, visibilityState: 'visible', querySelector: () => null, documentElement: { getAttribute: () => 'large' } }, addEventListener: (k, f) => { on[k] = f; }, setInterval() {}, setTimeout: (f) => timers.push(f),
                    localStorage: { getItem: () => null, setItem() {} }, seagnalDeviceId: () => id, Capacitor: { Plugins: plugins } };
                vm.runInNewContext(read('client/js/shared/utils/app_events.js'), { window: win, console: { warn() {} } });
                timers.forEach((f) => f()); on.fontsizechange();
            };
            const got = [], P = { SeagnalWidgetStats: { device: (o) => { got.push(Object.assign({}, o)); return Promise.resolve(); } } };
            run(P, A); assert.deepStrictEqual(got, [{ id: A, font: 'large' }, { id: A, font: 'large' }], '앱이 뜬 뒤 한 번 · 글자 크기를 바꿨을 때');
            run(P, 'anonymous'); run({}, A); assert.equal(got.length, 2);
        });
        await check('④ 안드로이드 — 플러그인·신호 받는 곳·뒷일이 등록돼 있고 이름이 서로 맞는다', () => {
            const J = 'android/app/src/main/java/com/seagnal/app/', man = read('android/app/src/main/AndroidManifest.xml');
            assert.ok(read(J + 'MainActivity.java').includes('registerPlugin(com.seagnal.app.widgetstats.WidgetStatsPlugin.class)'));
            assert.ok(/name = "SeagnalWidgetStats"/.test(read(J + 'widgetstats/WidgetStatsPlugin.java')));
            assert.ok(man.includes('".widgetstats.WidgetStatsReceiver"') && man.includes('"com.seagnal.app.WIDGET_CHANGED"') && man.includes('".widgetstats.WidgetStatsJob"'));
            assert.ok(read(J + 'widgetstats/WidgetStatsJob.java').includes('/api/widget-state'));
        });
        await check('④ 서버의 종류 이름과 화면의 이름표가 같다 · 백업 목록 · 서버를 끌 때 쓰기 · 저장소에 안 올라간다', () => {
            const ui = read('client/js/admin/admin_stats_insight.js'), at = ui.indexOf('var WIDGET_KINDS');
            const box = {}; vm.runInNewContext(ui.slice(at, ui.indexOf('];', at) + 2), box);
            const names = []; box.WIDGET_KINDS.forEach((g) => g[3].forEach((k) => { names.push(k[0]); assert.equal(k[0].replace(/\d+$/, ''), g[0]); }));
            assert.deepStrictEqual(names.sort(), Object.values(WI.KIND_OF).sort());
            assert.ok(read('local_server/cloud_backup.js').includes("'widget_installs.json'"));
            assert.ok(read('local_server/server.js').includes("require('./services/widget_installs').flushSync()"));
            assert.ok(read('.gitignore').includes('local_server/data/widget_installs.json*'));
        });
    } finally { if (server) server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽음:', e); process.exit(1); });
