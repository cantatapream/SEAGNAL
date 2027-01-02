/**
 * 역할: 관리자 앱(서버 바깥 감시자)에 내주려고 서버가 새로 세는 값들(2026-12-16 「만들어 권고대로」)을 확인한다 —
 *       특보 알림 발송 출석부(services/push_roll.js) · 서버 속 사정과 꺼짐 기록(services/server_vitals.js) · 처리할 것과 옛 버전(services/admin_todo.js)
 *       · 화면 오류 세기(services/client_error_log.js · routes/screen_error.js · client/js/error-report/screen_error_report.js)
 *       · 시간마다 실패·그만둔 요청과 느렸던 기능(services/slow_request_log.js hourly) · 넘기는 알림의 묶음·급함과 「한 번만 알림」(services/admin_push.js)
 *       · 관리자 센터를 관리자 앱 안에서만 틀로 띄우기(routes/admin_light.js) · [등록] 단추 안내(client/js/admin/admin.js).
 *       ★지키는 것: 「0」과 「모름」을 섞지 않는다 · 발송은 읽기·세기만(출석부가 터져도 발송 번호는 나온다) · 특보 길은 「닿았나」를 기다리지 않는다.
 *       네트워크·실제 푸시를 쓰지 않는다. 시각은 고정값이라 언제 돌려도 결과가 같다. 파일은 임시 폴더에만 쓴다.
 * [연계] 위 파일들 · scripts/refactor/verify_all.sh SUITES · 요약에 싣는 쪽은 test_watchdog_link.js
 * [로드 순서] 시험 스크립트 — node local_server/scripts/test_watchdog_server_values.js
 */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
let pass = 0, fail = 0;
async function test(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')); } }
const quiet = async (fn) => { const o = [console.warn, console.error, console.log]; console.warn = console.error = console.log = () => {}; try { return await fn(); } finally { [console.warn, console.error, console.log] = o; } };
const T0 = Date.UTC(2026, 11, 15, 4, 0), MIN = 60000, H = 3600000;   // 2026-12-15 13:00 KST
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-values-'));
const dirOf = (n) => { const d = path.join(tmp, n); fs.mkdirSync(d, { recursive: true }); return d; };

(async () => {
    // ── 특보 알림 발송 출석부 ──
    const { createRoll } = require('../services/push_roll');
    await test('출석부: 보내는 중 표식은 보내는 동안만 파일에 있다 · 지금 보내는 중이 보인다 · 다 보내면 지운다', async () => {
        const dir = dirOf('roll1'), r = createRoll({ dir, clock: () => T0 });
        r.begin(T0 + 123, { alert: '풍랑주의보', tid: 'publish' });
        assert.deepEqual(r.view().sending, [{ sid: String(T0 + 123), at: T0, label: '풍랑주의보 (publish)', stale: false }]);
        assert.ok(fs.existsSync(path.join(dir, 'push_inflight.json')));
        r.end(T0 + 123);
        assert.deepEqual(r.view().sending, []); assert.equal(fs.existsSync(path.join(dir, 'push_inflight.json')), false);
    });
    await test('★출석부: 보내는 도중 서버가 꺼지면 다시 켜진 뒤 「끊긴 발송」으로 남는다 — 다 나갔는지는 모름(null) · 24시간 뒤 사라진다 · 다시 켜도 두 번 안 적힌다', async () => {
        const dir = dirOf('roll2'); let now = T0;
        const a = createRoll({ dir, clock: () => now }); a.begin(T0 + 5, { title: '풍랑경보 발효' });   // 꺼짐(end 없음)
        now = T0 + 3 * MIN;
        const b = createRoll({ dir, clock: () => now });
        assert.equal(await quiet(() => b.boot()), 1);
        assert.deepEqual(b.view().interrupted, [{ at: T0, label: '풍랑경보 발효', sid: String(T0 + 5), foundAt: T0 + 3 * MIN, allOut: null, stale: false }]);
        const c = createRoll({ dir, clock: () => now }); assert.equal(c.boot(), 0); assert.equal(c.view().interrupted.length, 1);   // 표식은 옮겨 적은 뒤 지웠다
        now = T0 + 25 * H; assert.deepEqual(createRoll({ dir, clock: () => now }).view().interrupted, []);
    });
    await test('★출석부: 새 발송이 먼저 와도(서버가 boot 를 부르기 전) 지난번 표식을 덮어쓰기 전에 읽는다', async () => {
        const dir = dirOf('roll3');
        createRoll({ dir, clock: () => T0 }).begin(T0 + 1, { title: '옛 발송' });
        const b = createRoll({ dir, clock: () => T0 + MIN });
        await quiet(() => b.begin(T0 + MIN + 1, { title: '새 발송' }));
        assert.deepEqual(b.view().interrupted.map((x) => x.label), ['옛 발송']);
        assert.deepEqual(b.view().sending.map((x) => x.label), ['새 발송']);
    });
    await test('★출석부: 대기 줄 — 파일이 없으면 0건(비었다) · 깨졌으면 null(모름) · 있으면 건수와 가장 오래 기다린 때', async () => {
        const dir = dirOf('roll4'), r = createRoll({ dir, clock: () => T0 });
        assert.deepEqual(r.view().pending, { n: 0, oldest: null });
        fs.writeFileSync(path.join(dir, 'pending_pushes.json'), '{깨짐'); assert.equal(r.view().pending, null);
        fs.writeFileSync(path.join(dir, 'pending_pushes.json'), JSON.stringify([{ key: 'a', failedAt: new Date(T0 - 14 * MIN).toISOString() }, { key: 'b', failedAt: new Date(T0 - 2 * MIN).toISOString() }]));
        assert.deepEqual(r.view().pending, { n: 2, oldest: T0 - 14 * MIN });
    });
    await test('출석부: 버린 알림 · 점검 모드로 막힘(켜진 때 · 막힌 건수) — 설정 파일이 깨졌으면 켜짐 여부는 null(모름)', async () => {
        const dir = dirOf('roll5'); let now = T0; const r = createRoll({ dir, clock: () => now });
        r.dropped({ key: 'publish_풍랑_주의보', failedAt: new Date(T0 - 25 * H).toISOString() });
        fs.writeFileSync(path.join(dir, 'maintenance_config.json'), JSON.stringify({ active: true, startedAt: new Date(T0 - H).toISOString() }));
        r.blocked(3, 'mmis'); now += MIN; r.blocked(1, 'retry'); r.blocked(1, 'retry');   // retry 는 같은 대기 건이 차례마다 막히므로 시각만(적대검증 M3)
        const v = r.view();
        assert.deepEqual(v.dropped, { n: 1, last: T0 }); assert.deepEqual(v.maint, { on: true, since: T0 - H, blockedN: 3, lastBlocked: T0 + MIN });
        fs.writeFileSync(path.join(dir, 'maintenance_config.json'), JSON.stringify({ active: true, blockPush: false })); assert.equal(r.view().maint.on, false);   // 점검 중이어도 푸시는 막지 않는 설정
        fs.writeFileSync(path.join(dir, 'maintenance_config.json'), '깨짐'); assert.equal(r.view().maint.on, null);
    });
    await test('★출석부: 30분 넘게 안 끝난 「보내는 중」은 stale(보내다 예외로 멈춘 것일 수 있다) · 그런 표식이 다시 켜진 뒤 끊김으로 옮겨져도 stale · 표식 파일은 통째로 바꿔 쓴다', async () => {
        const dir = dirOf('roll6'); let now = T0; const r = createRoll({ dir, clock: () => now });
        r.begin('1797300000123', { alert: '풍랑주의보', tid: 'publish' });
        assert.equal(r.view().sending[0].stale, false); now += 31 * MIN; assert.equal(r.view().sending[0].stale, true);
        assert.deepEqual(fs.readdirSync(dir).filter((f) => /\.tmp$/.test(f)), []);
        const r2 = createRoll({ dir, clock: () => now }); r2.boot();
        assert.equal(r2.view().interrupted[0].stale, true);
        const dir2 = dirOf('roll7'); now = T0; createRoll({ dir: dir2, clock: () => now }).begin('1797300000999', { title: 'x' });
        now += MIN; const r3 = createRoll({ dir: dir2, clock: () => now }); r3.boot(); assert.equal(r3.view().interrupted[0].stale, false);
    });
    await test('★출석부가 터져도 발송 번호는 그대로 나온다 — push_open_log.beginSend 는 표식을 try 안에서만 부른다(발송 코드에 닿는 줄은 모두 try 안)', async () => {
        const src = fs.readFileSync(path.join(__dirname, '..', 'services', 'push_open_log.js'), 'utf8');
        assert.match(src, /try \{ require\('\.\/push_roll'\)\.begin\(sid, row\); \} catch/); assert.match(src, /try \{ require\('\.\/push_roll'\)\.end\(sid\); \} catch/);
        const ps = fs.readFileSync(path.join(__dirname, '..', 'push_sender.js'), 'utf8');
        const calls = ps.match(/require\('\.\/services\/push_roll'\)\.\w+\([^)]*\)/g) || [];
        assert.equal(calls.length, 4, '막힘 셋 + 버림 하나');
        for (const c of calls) assert.ok(ps.includes('try { ' + c + '; } catch (_)'), c);
    });

    // ── 서버 속 사정 · 꺼짐 기록 ──
    const { createVitals, readProcStat } = require('../services/server_vitals');
    await test('★꺼짐 기록: 처음은 모름(null) · 정상 종료 표식이 있으면 clean · 없으면 sudden · 표식은 다음 켜짐에 지운다', async () => {
        const dir = dirOf('vit1'), f = { bootsFile: path.join(dir, 'b.json'), shutdownFile: path.join(dir, 's.json') };
        let now = T0;
        assert.equal(createVitals({ ...f, clock: () => now }).boot().last, null);
        now += H; const v2 = createVitals({ ...f, clock: () => now }); v2.markShutdown('SIGTERM');
        now += MIN; const b3 = createVitals({ ...f, clock: () => now }).boot();
        assert.deepEqual([b3.last, b3.signal, b3.lastStop, b3.prevBoot], ['clean', 'SIGTERM', T0 + H, T0]);
        assert.equal(fs.existsSync(f.shutdownFile), false);
        now += MIN; const b4 = createVitals({ ...f, clock: () => now }).boot();   // 표식 없이 다시 켜짐 = 갑자기 꺼짐
        assert.equal(b4.last, 'sudden'); assert.deepEqual(b4.recent, [T0, T0 + H + MIN, T0 + H + 2 * MIN]);
    });
    await test('★꺼짐 기록: 지난번 켜짐보다 앞선 묵은 표식은 정상 종료로 치지 않는다', async () => {
        const dir = dirOf('vit2'), f = { bootsFile: path.join(dir, 'b.json'), shutdownFile: path.join(dir, 's.json') };
        fs.writeFileSync(f.bootsFile, JSON.stringify([T0])); fs.writeFileSync(f.shutdownFile, JSON.stringify({ at: T0 - MIN, signal: 'SIGTERM' }));
        assert.equal(createVitals({ ...f, clock: () => T0 + H }).boot().last, 'sudden');
    });
    await test('서버 속 사정: 1분마다 재서 시간 칸에 최댓값 · CPU 바쁨·빼앗긴 시간 % · /proc/stat 을 못 읽으면 CPU 칸이 없다(0 이 아니다)', async () => {
        let now = T0, cpu = { total: 1000, idle: 800, steal: 0 };
        const loop = { p: 12e6, m: 300e6, percentile() { return this.p; }, get max() { return this.m; }, reset() {} };
        const v = createVitals({ clock: () => now, procStat: () => cpu, loop, mem: () => ({ rss: 400 * 1048576, heapUsed: 150 * 1048576 }), bootsFile: path.join(tmp, 'x1'), shutdownFile: path.join(tmp, 'x2') });
        v.sample();   // 처음 — CPU 앞 값만 잡는다
        cpu = { total: 2000, idle: 1300, steal: 100 }; now += MIN; v.sample();
        const h = v.view().hours['2026-12-15T13'];
        assert.deepEqual(h, { lagP99: 12, lagMax: 300, rssMb: 400, heapMb: 150, cpuBusy: 40, cpuSteal: 10 });
        // 1분 칸(2026-12-20): 잰 값은 「지난 1분」의 것 — 13:00:00 에 잰 값은 12:59 칸, 13:01:00 에 잰 값은 13:00 칸
        loop.m = 900e6; now += MIN; v.sample();
        assert.deepEqual(v.view().minutes, { '2026-12-15T12:59': { lagMax: 300 }, '2026-12-15T13:00': { lagMax: 300 }, '2026-12-15T13:01': { lagMax: 900 } });
        loop.m = 300e6;
        const w = createVitals({ clock: () => now, procStat: () => null, loop, mem: () => ({ rss: 1, heapUsed: 1 }), bootsFile: path.join(tmp, 'x3'), shutdownFile: path.join(tmp, 'x4') });
        w.sample(); w.sample(); assert.equal('cpuBusy' in w.view().hours['2026-12-15T13'], false);
        assert.deepEqual(readProcStat(() => 'cpu  10 0 10 70 5 0 0 5 0 0\ncpu0 1'), { total: 100, idle: 75, steal: 5 }); assert.equal(readProcStat(() => 'nope'), null);
        assert.equal(readProcStat(() => { throw new Error('no file'); }), null);
    });

    // ── 처리할 것 · 옛 버전 ──
    const { createTodo, older, kstDotMs } = require('../services/admin_todo');
    await test('★처리할 것: 다섯 가지 건수와 가장 오래된 때 · 하나를 못 세면 그 칸만 null(모름) — 나머지는 그대로', async () => {
        const t = createTodo({ clock: () => T0,
            chat: () => ({ n: 2, oldest: '2026-12-15T08:12:00.000+09:00' }),
            claude: () => [{ at: T0 - H, answer: null }, { at: T0 - 2 * H, answer: { choice: 1 } }, { at: T0 - 9 * H, handledAt: 1 }],
            bulletin: () => [{ state: '결정 대기', inMs: T0 - 30 * MIN }, { state: '결정함', inMs: T0 - 5 * H }],
            reports: () => { throw new Error('파일 깨짐'); },
            legal: () => 14 });
        const c = await quiet(() => t.counts());
        assert.deepEqual(c, { chat: { n: 2, oldest: Date.parse('2026-12-15T08:12:00.000+09:00') }, claude: { n: 1, oldest: T0 - H }, bulletin: { n: 1, oldest: T0 - 30 * MIN }, reports: null, legal: 14 });
        const z = createTodo({ chat: () => ({ n: 0, oldest: null }), claude: () => [], bulletin: () => [], reports: () => [], legal: () => 0 }).counts();
        assert.deepEqual(z, { chat: { n: 0, oldest: null }, claude: { n: 0, oldest: null }, bulletin: { n: 0, oldest: null }, reports: { n: 0, oldest: null }, legal: 0 });   // 세어 보니 0 — null 과 다르다
    });
    await test('처리할 것: 법령 검토는 30분에 한 번만 다시 센다(목록 파일을 푸는 무거운 셈)', async () => {
        let now = T0, n = 0; const t = createTodo({ clock: () => now, chat: () => ({ n: 0 }), claude: () => [], bulletin: () => [], reports: () => [], legal: () => ++n });
        t.counts(); now += 10 * MIN; t.counts(); assert.equal(n, 1); now += 21 * MIN; assert.equal(t.counts().legal, 2);
    });
    await test('★옛 버전: 최근 7일 안에 들어온 앱(안드로이드·iOS)만 · 관리자 폰 빼고 · 버전을 모르는 폰은 old 에 넣지 않는다 · 최신 버전을 모르면 null', async () => {
        const seen = { a: { kind: 'android', ver: '1.2.9', last: '2026-12-15' }, b: { kind: 'ios', ver: '1.3.1', last: '2026-12-10' }, c: { kind: 'android', last: '2026-12-14' },
            d: { kind: 'android', ver: '1.0.0', last: '2026-12-01' }, e: { kind: 'web', ver: '1.0.0', last: '2026-12-15' }, f: { kind: 'android', ver: '1.0.0', last: '2026-12-15', admin: true } };
        assert.deepEqual(createTodo({ clock: () => T0, seen: () => seen, latest: () => '1.3.1' }).appVersions(), { latest: '1.3.1', total: 3, old: 1, unknown: 1, at: T0 });
        assert.equal(createTodo({ clock: () => T0, seen: () => seen, latest: () => '' }).appVersions(), null);
        assert.equal(older('1.2.10', '1.2.9'), false); assert.equal(older('1.2', '1.2.1'), true); assert.equal(older('x', '1'), null);
        assert.equal(kstDotMs('2026.12.15 13:00'), T0); assert.equal(kstDotMs('어제'), null);
    });

    // ── 화면 오류 ──
    const { createLog, clean } = require('../services/client_error_log');
    await test('★화면 오류: 같은 오류는 묶고 · 휴대폰 수 · 많이 난 버전(서버의 기기 기록에서 찾는다) · 주소는 지운다', async () => {
        const L = createLog({ clock: () => T0, verOf: (d) => ({ dev_aaaa: '1.3.0', dev_bbbb: '1.3.0' })[d] || '' });
        for (const d of ['dev_aaaa', 'dev_bbbb', 'dev_aaaa']) assert.equal(L.record({ m: 'TypeError: x of https://s.example/a?key=1', f: 'https://s/js/app.js?v=2', l: 12, d, k: 'android' }, 'ip1'), 'ok');
        L.record({ m: 'RangeError', f: '', l: 0, d: 'dev_cccc', k: 'web' }, 'ip2');
        const h = L.view()['2026-12-15T13'];
        assert.deepEqual([h.n, h.phones, h.topVer], [4, 3, '1.3.0']); assert.deepEqual(h.vers, { '1.3.0': 3, '모름': 1 });
        assert.deepEqual(h.top[0], { m: 'TypeError: x of <주소> @app.js:12', n: 3 });
        assert.equal(clean({ m: '' }), null); assert.equal(clean(null), null); assert.equal(clean({ m: 'a', d: '../../x' }).d, '');
    });
    await test('★화면 오류: 한 곳에서 한 시간 30건 · 전체 600건 넘으면 버리고 버린 수를 센다(로그인 없는 창구라 부풀리기를 막는다)', async () => {
        let now = T0; const L = createLog({ clock: () => now, verOf: () => '' });
        for (let i = 0; i < 35; i++) L.record({ m: 'E' + i }, 'same');
        let h = L.view()['2026-12-15T13']; assert.deepEqual([h.n, h.over], [30, 5]);
        for (let i = 0; i < 700; i++) L.record({ m: 'E' }, 'ip' + i);
        h = L.view()['2026-12-15T13']; assert.deepEqual([h.n, h.over], [600, 135]);   // 앞의 30건 + 570건 받음 · 5 + 130 버림
        assert.ok(Object.keys(h).length && h.top.length <= 3);
        now += H; assert.equal(L.record({ m: 'E' }, 'same'), 'ok');   // 새 시간 — 다시 받는다
    });
    await test('화면 오류 주소: 1KB 넘으면 413 · 꼴이 아니면 400 · 받으면 204(본문 없음)', async () => {
        const express = require('express'); const app = express(); app.use(express.json({ limit: '5mb' })); app.use(require('../routes/screen_error'));
        const srv = http.createServer(app).listen(0); const port = srv.address().port;
        const post = (body) => new Promise((resolve) => { const r = http.request({ port, path: '/api/screen-error', method: 'POST', headers: { 'Content-Type': 'application/json' } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }); r.end(JSON.stringify(body)); });
        try {
            assert.equal(await post({ m: 'TypeError: a', f: 'app.js', l: 1, k: 'android' }), 204);
            assert.equal(await post({ m: 'a'.repeat(2000) }), 413);
            assert.equal(await post({ nothing: 1 }), 400);
        } finally { srv.close(); }
    });
    await test('★화면 오류 보내는 쪽: 같은 오류는 한 번 · 한 화면에서 5건까지 · 그림 못 받음은 세지 않는다 · 보내다 터져도 조용히', async () => {
        const sent = [], listeners = {};
        const win = { fetch: (u, o) => { sent.push([u, JSON.parse(o.body)]); return Promise.resolve(); }, addEventListener: (k, f) => { listeners[k] = f; }, seagnalDeviceId: () => 'dev_abcd', seagnalClientKind: () => 'android' };
        new Function('window', fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'js', 'error-report', 'screen_error_report.js'), 'utf8'))(win);
        listeners.error({ target: win, message: 'TypeError: a', filename: 'https://x/js/app.js?v=1', lineno: 3 });
        listeners.error({ target: win, message: 'TypeError: a', filename: 'https://x/js/app.js?v=1', lineno: 3 });
        listeners.error({ target: { tagName: 'IMG' }, message: '' });
        assert.deepEqual(sent, [['/api/screen-error', { m: 'TypeError: a', f: 'app.js', l: 3, d: 'dev_abcd', k: 'android' }]]);
        for (let i = 0; i < 9; i++) listeners.unhandledrejection({ reason: new Error('실패 ' + i) });
        assert.equal(sent.length, 5); assert.match(sent[1][1].m, /^처리 안 된 실패: 실패 0/);
        win.fetch = () => { throw new Error('막힘'); }; listeners.error({ target: win, message: 'x' });   // 던지지 않는다
        const html = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'index2.html'), 'utf8');
        const a = html.indexOf('js/error-report/screen_error_report.js'), b = html.indexOf('js/shared/ui/ios_ui.js');
        assert.ok(a > 0 && a < b, '기능 스크립트 맨 앞(ios_ui.js 앞)');
    });
    await test('화면 오류 보내는 쪽: 줄 번호 없는 오류(Script error.·ResizeObserver — 크롬은 화면 주소를 파일 이름으로 줌)에는 어디서 열었는지·보던 탭을 붙인다 · 줄 있는 오류·빈 글은 그대로', async () => {
        const load = (kind, ua, cls) => {
            const sent = [], listeners = {};
            const win = { fetch: (u, o) => { sent.push(JSON.parse(o.body)); return Promise.resolve(); }, addEventListener: (k, f) => { listeners[k] = f; },
                seagnalClientKind: () => kind, navigator: { userAgent: ua }, document: { documentElement: { className: cls || '' } } };
            new Function('window', fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'js', 'error-report', 'screen_error_report.js'), 'utf8'))(win);
            return { sent, win, fire: (ev) => listeners.error(Object.assign({ target: win }, ev)) };
        };
        const a = load('web', 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 KAKAOTALK 10.8.0');
        a.fire({ message: 'Script error.', filename: '', lineno: 0 });
        a.fire({ message: 'TypeError: a', filename: 'https://x/js/app.js', lineno: 3 });
        a.fire({ message: '', filename: '', lineno: 0 });
        assert.deepEqual(a.sent.map((x) => x.m), ['Script error. [안드로이드 카카오톡 안]', 'TypeError: a']);
        const b = load('android', 'Mozilla/5.0 (Linux; Android 14; wv)');
        b.fire({ message: 'ResizeObserver loop completed with undelivered notifications.', filename: '' });
        assert.equal(b.sent[0].m, 'ResizeObserver loop completed with undelivered notifications. [안드로이드 앱]');
        const c = load('web', 'Mozilla/5.0 (Windows NT 10.0) Chrome/131', 'translated-ltr');
        c.fire({ message: 'Script error.', filename: '' });
        assert.equal(c.sent[0].m, 'Script error. [PC 브라우저·번역]');
        // 아이폰은 브라우저 종류와 iOS 큰 번호를 붙인다(2026-12-20). 사파리는 iOS 26 부터 OS 번호를 18_6 으로 고정하므로 Version/ 을 본다
        const iph = (ua) => { const x = load('web', ua); x.fire({ message: 'Script error.', filename: '' }); return x.sent[0].m; };
        assert.equal(iph('Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'), 'Script error. [아이폰 사파리 iOS 26]');
        assert.equal(iph('Mozilla/5.0 (iPhone; CPU iPhone OS 16_7_10 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1'), 'Script error. [아이폰 사파리 iOS 16]');
        assert.equal(iph('Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1'), 'Script error. [아이폰 크롬 iOS 26]');
        assert.equal(iph('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/300.0.598994205 Mobile/15E148 Safari/604.1'), 'Script error. [아이폰 구글 앱 iOS 17]');
        assert.equal(iph('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 EdgiOS/117.2045.65 Mobile/15E148 Safari/605.1.15'), 'Script error. [아이폰 엣지 iOS 17]');
        assert.equal(iph('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.0'), 'Script error. [아이폰 카카오톡 안 iOS 18]');
        assert.equal(iph('Mozilla/5.0 (iPhone)'), 'Script error. [아이폰 기타 브라우저]');   // 번호를 못 읽으면 붙이지 않는다
        const hs = load('ios', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148');
        hs.fire({ message: 'Script error.', filename: '' });
        assert.equal(hs.sent[0].m, 'Script error. [아이폰 홈 화면 iOS 18]');
        const d = load('web', 'Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile Safari/537.36');   // 아이폰이 아니면 종전 그대로
        d.fire({ message: 'Script error.', filename: '' });
        assert.equal(d.sent[0].m, 'Script error. [안드로이드 브라우저]');        // 크롬은 ResizeObserver 오류에 파일 이름 대신 화면 주소를 준다(12-19 실측) — 줄 번호 0 이면 꼬리를 붙이고, 보던 탭도 붙인다
        const e = load('android', 'Mozilla/5.0 (Linux; Android 14; wv)');
        const tabs = { '.tab-btn.active': { textContent: ' 특보정보 ', offsetWidth: 80 } };
        e.win.document.querySelector = (q) => tabs[q] || null;
        e.win.document.querySelectorAll = (q) => q === '.sub-tab-btn.active' ? [{ textContent: '해상일기도', offsetWidth: 0 }, { textContent: '특보 및 전망', offsetWidth: 90 }] : [];
        e.fire({ message: 'ResizeObserver loop completed with undelivered notifications.', filename: 'https://seagnal-server.fly.dev/', lineno: 0 });
        assert.equal(e.sent[0].m, 'ResizeObserver loop completed with undelivered notifications. [안드로이드 앱 · 특보정보>특보 및 전망]');
        assert.equal(e.sent[0].f, '');
    });

    // ── 시간마다 요청 ──
    await test('시간마다 요청: 실패(5xx) · 기다리다 그만둔 요청 · 3초 넘은 기능(라우트 모양으로 묶음) · 감시자 확인 요청은 세지 않는다', async () => {
        const express = require('express'), S = require('../services/slow_request_log');
        const app = express(); app.use(S.slowRequestLog({ thresholdMs: 150, log: () => {} }));
        app.get('/api/thing/:id', (req, res) => setTimeout(() => res.send('ok'), 200));
        app.get('/boom', (req, res) => res.status(503).send('x'));
        app.get('/hang', () => { /* 답하지 않는다 */ });
        const srv = http.createServer(app).listen(0); const port = srv.address().port;
        const call = (p, abortMs, ua) => new Promise((resolve) => { const r = http.request({ port, path: p, headers: ua ? { 'user-agent': ua } : {} }, (res) => { res.resume(); res.on('end', resolve); }); r.on('error', () => resolve()); if (abortMs) setTimeout(() => { r.destroy(); setTimeout(resolve, 50); }, abortMs); r.end(); });
        const before = S.requestCounts(), k = S.hourKey(Date.now());
        const h0 = S.hourly()[k] || { req: 0, err: 0, cut: 0, slow: 0 }, m0 = S.minutely();
        try {
            await call('/api/thing/123'); await call('/api/thing/456'); await call('/boom'); await call('/hang', 80); await call('/boom', 0, 'seagnal-watchdog/1');
        } finally { srv.close(); }
        const after = S.requestCounts(), h = S.hourly()[k];
        assert.deepEqual([after.total - before.total, after.err - before.err, after.cut - before.cut, after.slow - before.slow], [4, 1, 1, 2]);
        assert.deepEqual([h.req - h0.req, h.err - h0.err, h.cut - h0.cut], [4, 1, 1]);
        assert.deepEqual(h.top.find((x) => x.f === 'GET /api/thing/:id').n, 2);   // 번호가 달라도 한 기능
        // 1분 칸(2026-12-20): 같은 것을 분마다 — 그 1분에 가장 오래 걸린 요청 하나도. 감시자 확인 요청은 여기서도 세지 않는다
        const mins = S.minutely(), sum = (o, f) => Object.values(o).reduce((t, x) => t + x[f], 0);
        assert.deepEqual(['req', 'err', 'cut', 'slow'].map((f) => sum(mins, f) - sum(m0, f)), [4, 1, 1, 2]);
        const top = Object.keys(mins).filter((x) => mins[x].slow > ((m0[x] && m0[x].slow) || 0)).map((x) => mins[x].top)[0];
        assert.equal(top.f, 'GET /api/thing/:id'); assert.ok(top.ms >= 150);
        assert.equal(S.minuteKey(Date.UTC(2026, 11, 15, 16, 5, 30)), '2026-12-16T01:05');
        assert.equal(S.featureOf({ method: 'GET' }, '/js/app.js'), '정적 파일'); assert.equal(S.featureOf({ method: 'GET' }, '/api/a/123/b'), 'GET /api/a/:n');
    });

    // ── 넘기는 알림: 묶음·급함 · 「한 번만 알림」 ──
    // firebase 를 불러오지 않게 가짜를 끼운다(관리자 기기 0대 = Firebase 미초기화와 같은 꼴)
    const lazyFile = require.resolve('../services/firebase_admin_lazy');
    require.cache[lazyFile] = { id: lazyFile, filename: lazyFile, loaded: true, exports: { getAdmin: () => null } };
    const wpFile = require.resolve('../services/watchdog_push'); let fwd = { ok: true }; const forwarded = [];
    require.cache[wpFile] = { id: wpFile, filename: wpFile, loaded: true, exports: { forward: async (t, b, w) => { forwarded.push(w); if (fwd instanceof Error) throw fwd; return fwd; } } };
    const AP = require('../services/admin_push');
    await test('★묶음: 문의 · 클로드 · 특보 · 자료와 저장 공간 · 그 밖 — 특보 수집 실패와 너울 수집 실패가 다른 묶음 · 급함은 특보의 「복구」 아닌 것', async () => {
        const g = (d) => { const x = AP.adminGroupFor(d); return x.group + (x.urgent ? '!' : ''); };
        assert.equal(g({ type: 'admin_chat' }), 'chat');
        assert.equal(g({ adminScreen: 'claude', type: 'claude_relay_answer' }), 'claude'); assert.equal(g({ type: 'nariya_autorun_stale' }), 'claude');
        assert.equal(g({ kind: 'collect_fail', item: 'bulletinLive', phase: 'fail' }), 'warn!'); assert.equal(g({ kind: 'collect_fail', item: 'bulletinLive', phase: 'recover' }), 'warn');   // 통보문 기준 특보 확인(MMIS 해상 특보 warnings 는 2027-01-02 없앰)
        assert.equal(g({ kind: 'collect_fail', item: 'gale', phase: 'fail' }), 'warn!');
        assert.equal(g({ kind: 'collect_fail', item: 'bulletins', phase: 'fail' }), 'warn!');   // 방재기상플랫폼 로그인 실패
        assert.equal(g({ kind: 'collect_fail', item: 'swell', phase: 'fail' }), 'data');
        assert.equal(g({ kind: 'bulletin-decide', key: 'k' }), 'warn!'); assert.equal(g({ type: 'dmdw_login_failed' }), 'warn!'); assert.equal(g({ type: 'dmdw_recovered' }), 'warn');
        assert.equal(g({ adminScreen: 'alert.error-list' }), 'warn!');
        assert.equal(g({ kind: 'disk_usage', pct: '83' }), 'data'); assert.equal(g({ kind: 'backup_incomplete' }), 'data'); assert.equal(g({ kind: 'api_key_expiry' }), 'data');
        assert.equal(g({ type: 'comment_report' }), 'etc'); assert.equal(g({ kind: 'legal_amendment' }), 'etc'); assert.equal(g(undefined), 'etc');
    });
    await test('묶음: AI 모델 설정 화면(ai.bulletinAi — AI 챗봇 크레딧 소진·쉼)은 특보가 아니다 → 그 밖 · 급함 아님(적대검증 L1)', async () => {
        assert.deepEqual(AP.adminGroupFor({ adminScreen: 'ai.bulletinAi' }), { group: 'etc', urgent: false });
    });
    await test('넘기는 알림에 묶음·급함이 실린다', async () => {
        forwarded.length = 0; await quiet(() => AP.sendAdminPush('t', 'b', { kind: 'collect_fail', item: 'bulletinLive', phase: 'fail' }));
        await new Promise((r) => setImmediate(r));
        assert.deepEqual([forwarded[0].group, forwarded[0].urgent], ['warn', true]);
    });
    await test('★「한 번만 알림」: 평소 앱 0대여도 관리자 앱으로 닿으면 delivered · 관리자 앱이 「0대에 띄움」이라고 답하면 못 감 · 넘기기 실패면 못 감 · sendAdminPush 는 종전 그대로(관리자 앱 결과를 싣지 않는다)', async () => {
        fwd = { ok: true }; assert.deepEqual(await quiet(() => AP.sendAdminPushReached('t', 'b', { type: 'admin_chat' })), { sent: 0, failed: 0, app: true, delivered: true });
        fwd = { ok: true, devices: 0 }; assert.deepEqual(await quiet(() => AP.sendAdminPushReached('t', 'b', {})), { sent: 0, failed: 0, app: false, delivered: false, appWhy: '관리자 앱에 알림 받는 휴대폰 0대' });
        fwd = { ok: false, why: '감시자 응답 500' }; assert.equal((await quiet(() => AP.sendAdminPushReached('t', 'b', {}))).appWhy, '감시자 응답 500');
        fwd = new Error('터짐'); assert.equal((await quiet(() => AP.sendAdminPushReached('t', 'b', {}))).delivered, false);
        // 시간 초과 = 받았는지 모름 → 닿은 것으로 본다(못 갔다고 보면 같은 알림을 거듭 넘긴다 — 적대검증 M1)
        fwd = { ok: false, why: '감시자가 10초 안에 답하지 않음(받았는지 알 수 없음)', unknown: true }; assert.deepEqual(await quiet(() => AP.sendAdminPushReached('t', 'b', {})), { sent: 0, failed: 0, app: true, delivered: true });
        fwd = { ok: true }; assert.deepEqual(await quiet(() => AP.sendAdminPush('t', 'b', {})), { sent: 0, failed: 0 });
    });
    await test('★특보 수집·발송 길은 「닿았나」를 기다리는 함수를 쓰지 않는다(관리자 알림 때문에 그 길이 늦어지면 안 된다) — 쓰는 곳은 문의·수집 실패·저장 공간 셋뿐', async () => {
        const root = path.join(__dirname, '..'), users = [];
        const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { if (['node_modules', 'scripts', 'data', 'knowledge'].includes(f.name)) continue; const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.js$/.test(f.name) && /sendAdminPushReached/.test(fs.readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''))) users.push(path.relative(root, p)); } };
        walk(root);
        assert.deepEqual(users.sort(), ['routes/admin_chat.js', 'services/admin_push.js', 'services/collect_fail_alert.js', 'services/disk_usage.js']);
    });

    // ── 관리자 센터를 앱 안에 · [등록] 안내 ──
    await test('★관리자 센터(가벼운 입구)는 우리 서버와 관리자 앱 주소의 틀 안에서만 — 주소가 없거나 https 가 아니면 우리 서버만', async () => {
        const { frameAncestors } = require('../routes/admin_light');
        assert.equal(frameAncestors('https://seagnal-watchdog.seagnal-admin.workers.dev/'), "frame-ancestors 'self' https://seagnal-watchdog.seagnal-admin.workers.dev");
        assert.equal(frameAncestors(''), "frame-ancestors 'self'"); assert.equal(frameAncestors('http://evil.example'), "frame-ancestors 'self'"); assert.equal(frameAncestors('아무 글'), "frame-ancestors 'self'");
        assert.match(fs.readFileSync(path.join(__dirname, '..', 'routes', 'admin_light.js'), 'utf8'), /'Content-Security-Policy': frameAncestors\(\)/);
    });
    await test('[등록] 단추를 숨길 때(이 기기에 알림 주소가 없음) 그 자리에 「알림은 SEA:GNAL 관리자 앱의 설정에서 켭니다」', async () => {
        const src = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'js', 'admin', 'admin.js'), 'utf8');
        assert.match(src, /id="admin-device-note"[^>]*>알림은 SEA:GNAL 관리자 앱의 설정에서 켭니다</);
        assert.match(src, /if \(note\) note\.style\.display = token \? 'none' : '';/);
    });

    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
