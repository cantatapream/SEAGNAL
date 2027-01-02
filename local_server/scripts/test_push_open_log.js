/**
 * ============================================================================
 * 파일명: local_server/scripts/test_push_open_log.js
 * 역할  : 2026-12-14 통계 고도화 2단계 — 「푸시를 몇 대에 보냈고 몇 대가 눌러 들어왔나」 기록이 약속대로 도는지 본다.
 *         ① 서비스(push_open_log.js): 발송 번호 만들기·겹치지 않기 · 누름 적기(처음 한 번만 · 모르는 번호 · 보낸 기기 수 한도) · 달별 파일 · 쓰고 다시 읽기 ·
 *            쓰기 실패 뒤 다시 쓰기 · 깨진 파일을 덮어쓰지 않고 옮겨 두기
 *         ② 발송 창구(/api/push-custom · /api/push-typhoon): 알림 주소 끝에 번호가 실리고 앞부분은 종전 그대로 · 발송 이력 sid 칸 = 번호(id 는 종전 그대로) ·
 *            받은·못 받은 기기 수 · ★번호·장부가 고장 나도 푸시는 그대로 나가고 200 · 관리자 시험 모드는 번호 없음 · 보내는 도중의 누름도 받는다
 *         ③ 누름 창구(POST /api/push-open): 머리글의 기기 번호로 적고 · 틀린 번호는 번호 없는 누름 · 지어낸 발송 번호는 버림 · 늘 200
 *         ④ 화면(push_tap_report.js): 주소에서 번호를 꺼내 한 번만 알림 · 꺼져 있다 열린 주소 · push_open.js·capacitor-plugins.js 가 부른다 · 읽는 순서
 *         ⑤ 백업(cloud_backup.js): 발송 장부와 달별 누름 기록이 올라간다
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/services/push_open_log.js · routes/push.js · routes/usage.js · cloud_backup.js · server.js
 *                client/js/push/push_tap_report.js · client/js/push/push_open.js · client/capacitor-plugins.js · client/index2.html
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사 — 자료 폴더는 임시 폴더, 실제 FCM·웹 푸시·네트워크를 쓰지 않는다(둘 다 가짜). 서비스에는 시각을 직접 넘긴다(오늘 날짜에 기대지 않는다).
 * [실행] node local_server/scripts/test_push_open_log.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '../..'), express = require('express');
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }
/** 로그를 모으며 조용히 돌린다. 예: const [r, errs] = await quiet(() => call(body)) @returns {Promise<Array>} [연계] ← ② */
const quiet = async (fn) => { const e = console.error, l = console.log, w = console.warn; const errs = []; console.error = (...a) => errs.push(a.join(' ')); console.log = () => { }; console.warn = () => { }; try { return [await fn(), errs]; } finally { console.error = e; console.log = l; console.warn = w; } };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const KST = 9 * 3600 * 1000;
/** KST 날짜·시각의 밀리초. 예: at(2026, 12, 31, 23, 59) @returns {number} [연계] ← ① */
const at = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - KST;

(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'push-open-log-'));
    const dataDir = path.join(tmp, 'data'); fs.mkdirSync(dataDir);
    let server;
    try {
        // 자료 파일은 전부 임시 폴더로(서비스·라우터가 불러올 때 경로를 정하므로 그 전에 바꾼다)
        const cfgPath = require.resolve(path.join(root, 'local_server/config/server_config'));
        const realCfg = require(cfgPath);
        const FILES = {}; Object.keys(realCfg.FILES).forEach((k) => { FILES[k] = path.join(dataDir, path.basename(realCfg.FILES[k])); });
        require.cache[cfgPath].exports = Object.assign({}, realCfg, { DATA_DIR: dataDir, FILES });
        const svcPath = require.resolve(path.join(root, 'local_server/services/push_open_log'));
        let P = require(svcPath);
        const A = 'dev_1700000000000_abcd1234', B = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b', C = 'dev_1700000000000_cccc0003';
        const T0 = at(2026, 12, 14, 9, 0);

        // ---------------------------------------------------------------- ① 서비스
        await check('① 발송 번호 — 만든 시각 꼴의 숫자 · 같은 순간에 여러 번 만들어도 겹치지 않는다 · 빈 칸은 적지 않고 긴 글은 자른다', () => {
            const rnd = Math.random; Math.random = () => 0;
            try {
                const a = P.beginSend({ max: 3, src: 'auto', tid: 'publish', alert: '풍랑주의보', tmRef: '202612140400', title: '', now: T0 });
                const b = P.beginSend({ max: 3, now: T0 }), c = P.beginSend({ max: 3, now: T0 });
                assert.deepStrictEqual([a, b, c], [T0, T0 + 1, T0 + 2]);
                assert.ok(P.SID_RE.test(String(a)));
                assert.deepStrictEqual(P.getSends()[a], { at: T0, max: 3, src: 'auto', tid: 'publish', alert: '풍랑주의보', tmRef: '202612140400' });
                assert.deepStrictEqual(P.getSends()[b], { at: T0, max: 3 });
                const d = P.beginSend({ max: -5, title: '가'.repeat(100), tid: 12345, now: T0 + 5000 });
                assert.deepStrictEqual(P.getSends()[d], { at: T0 + 5000, max: 0, title: '가'.repeat(60) });
            } finally { Math.random = rnd; }
        });
        await check('① 누름 — 처음 한 번만 적는다(같은 폰이 또 누르면 dup) · 발송 몇 초 뒤인지 적는다 · 번호 없는 누름은 따로 센다', () => {
            assert.equal(P.recordOpen({ sid: String(T0), deviceId: A, now: T0 + 42400 }), 'ok');
            assert.equal(P.recordOpen({ sid: String(T0), deviceId: A, now: T0 + 99000 }), 'dup');
            assert.equal(P.recordOpen({ sid: T0, deviceId: B, now: T0 - 5000 }), 'ok', '숫자로 넘겨도 받는다 · 시계가 어긋나 음수면 0초');
            assert.deepStrictEqual(P.getOpens(T0), { d: { [A]: 42, [B]: 0 }, anon: 0 });
            assert.equal(P.recordOpen({ sid: String(T0 + 1), deviceId: '', now: T0 + 1000 }), 'ok');
            assert.equal(P.recordOpen({ sid: String(T0 + 1), now: T0 + 1000 }), 'ok');
            assert.deepStrictEqual(P.getOpens(T0 + 1), { d: {}, anon: 2 });
        });
        await check('① 모르는 번호·꼴이 틀린 번호는 아무것도 안 적는다(unknown) · 서버 객체가 오염되지 않는다', () => {
            const before = JSON.stringify([P.getSends(), P.getOpens(T0)]);
            for (const bad of ['1999999999999', 'constructor', '__proto__', 'toString', '', undefined, null, '123', String(T0) + 'x', ' ' + T0, { toString: () => String(T0) + '&x' }]) {
                assert.equal(P.recordOpen({ sid: bad, deviceId: A, now: T0 + 1 }), 'unknown', String(bad));
            }
            assert.equal(JSON.stringify([P.getSends(), P.getOpens(T0)]), before);
            assert.equal(({}).d, undefined); assert.equal(({}).anon, undefined);
            assert.deepStrictEqual(P.getOpens('constructor'), { d: {}, anon: 0 });
            assert.equal(P.endSend('constructor', { count: 1 }), false);
            assert.equal(P.endSend(1999999999999, { count: 1 }), false);
        });
        await check('① 한도 — 끝나기 전에는 구독 줄 수(max), 끝난 뒤에는 받은+못 받은 기기 수를 넘는 누름은 버린다(full) · 번호 없는 누름은 따로 세어 진짜 누름의 자리를 뺏지 못한다', () => {
            const s = P.beginSend({ max: 2, now: T0 + 60000 });
            for (let i = 0; i < 5; i++) assert.equal(P.recordOpen({ sid: s, now: T0 + 61000 }), i < 2 ? 'ok' : 'full', '번호 없는 누름 ' + i);
            assert.equal(P.recordOpen({ sid: s, deviceId: A, now: T0 + 61000 }), 'ok', '★번호 없는 누름이 한도를 채워도 기기 번호가 있는 누름은 받는다');
            assert.equal(P.recordOpen({ sid: s, deviceId: B, now: T0 + 61000 }), 'ok');
            assert.equal(P.recordOpen({ sid: s, deviceId: C, now: T0 + 61000 }), 'full');
            assert.equal(P.recordOpen({ sid: s, deviceId: A, now: T0 + 61000 }), 'dup', '이미 적힌 폰은 한도와 상관없이 dup');
            assert.deepStrictEqual(P.getOpens(s), { d: { [A]: 1, [B]: 1 }, anon: 2 });
            const s2 = P.beginSend({ max: 100, now: T0 + 70000 });
            assert.equal(P.recordOpen({ sid: s2, deviceId: A, now: T0 + 71000 }), 'ok', '끝나기 전(먼저 받은 사람이 누름)');
            assert.equal(P.endSend(s2, { count: 1, missed: 1 }), true);
            assert.deepStrictEqual(P.getSends()[s2], { at: T0 + 70000, max: 100, count: 1, missed: 1 });
            assert.equal(P.recordOpen({ sid: s2, deviceId: B, now: T0 + 72000 }), 'ok', '「못 받음」으로 센 폰에도 실제로는 닿았을 수 있다 — 받은 1 + 못 받은 1 까지 받는다');
            assert.equal(P.recordOpen({ sid: s2, deviceId: C, now: T0 + 73000 }), 'full');
            const s3 = P.beginSend({ max: 100, now: T0 + 80000 }); P.endSend(s3, { count: 0 });
            assert.equal(P.recordOpen({ sid: s3, deviceId: A, now: T0 + 81000 }), 'full', '아무에게도 안 보낸 발송은 누름을 받지 않는다');
            assert.equal(P.recordOpen({ sid: s3, now: T0 + 81000 }), 'full');
            assert.deepStrictEqual(P.getSends()[s3], { at: T0 + 80000, max: 100, count: 0 });
            assert.equal(P.knows(s3), true); assert.equal(P.knows('1999999999999'), false); assert.equal(P.knows('constructor'), false); assert.equal(P.knows(undefined), false);
        });
        await check('① 달별 파일 — 누름은 **발송한 달** 파일에 적힌다(KST 기준 · 다음 달에 눌러도) · 바뀐 달 파일만 쓴다', () => {
            assert.equal(P.monthOf(at(2026, 12, 31, 23, 59)), '2026-12'); assert.equal(P.monthOf(at(2027, 1, 1, 0, 0)), '2027-01');
            const dec = P.beginSend({ max: 5, now: at(2026, 12, 31, 23, 59) }), jan = P.beginSend({ max: 5, now: at(2027, 1, 1, 0, 0) });
            P.recordOpen({ sid: dec, deviceId: A, now: at(2027, 1, 2, 8, 0) });
            P.recordOpen({ sid: jan, deviceId: B, now: at(2027, 1, 1, 0, 1) });
            P.flushSync();
            const f = (m) => JSON.parse(fs.readFileSync(FILES.PUSH_OPENS_PREFIX + m + '.json', 'utf8'));
            assert.deepStrictEqual(f('2026-12')[dec], { d: { [A]: 115260 }, anon: 0 });
            assert.deepStrictEqual(Object.keys(f('2027-01')), [String(jan)]);
            // push_inflight.json = 「보내는 중」 표식(services/push_roll.js — 2026-12-16 관리자 앱 출석부). 이 검사는 끝내지 않은 발송이 있어 남는다
            assert.deepStrictEqual(fs.readdirSync(dataDir).filter((f) => f !== 'push_inflight.json').sort(), ['push_opens_2026-12.json', 'push_opens_2027-01.json', 'push_send_log.json'], '임시 파일(.tmp)이 남지 않는다');
            const m1 = fs.statSync(FILES.PUSH_OPENS_PREFIX + '2027-01.json').mtimeMs; fs.rmSync(FILES.PUSH_OPENS_PREFIX + '2026-12.json');
            P.recordOpen({ sid: jan, deviceId: C, now: at(2027, 1, 1, 0, 2) }); P.flushSync();
            assert.equal(fs.existsSync(FILES.PUSH_OPENS_PREFIX + '2026-12.json'), false, '안 바뀐 달 파일은 다시 쓰지 않는다');
            assert.ok(fs.statSync(FILES.PUSH_OPENS_PREFIX + '2027-01.json').mtimeMs >= m1);
            P.recordOpen({ sid: dec, deviceId: B, now: at(2027, 1, 3, 8, 0) }); P.flushSync();   // 12월 파일을 되살려 둔다(아래 「다시 읽기」가 본다)
        });
        await check('① 쓰고 다시 읽기 — 서버가 다시 떠도 발송 장부·누름 기록이 그대로고, 다시 뜬 뒤에도 같은 폰은 dup · 꼴이 깨진 줄은 새로 적는다', () => {
            const sends = P.getSends(), o0 = P.getOpens(T0);
            P.flushSync(); P.stop();
            assert.deepStrictEqual(JSON.parse(fs.readFileSync(FILES.PUSH_SEND_LOG, 'utf8')), sends);
            delete require.cache[svcPath]; P = require(svcPath);
            assert.deepStrictEqual(P.getSends(), sends); assert.deepStrictEqual(P.getOpens(T0), o0);
            assert.equal(P.recordOpen({ sid: T0, deviceId: A, now: T0 + 5 }), 'dup');
            // 파일이 깨졌거나 줄 꼴이 아닐 때
            P.stop(); delete require.cache[svcPath];
            const mf = FILES.PUSH_OPENS_PREFIX + '2026-12.json', book = JSON.parse(fs.readFileSync(mf, 'utf8'));
            book[String(T0 + 1)] = { d: null }; fs.writeFileSync(mf, JSON.stringify(book));
            P = require(svcPath);
            assert.equal(P.recordOpen({ sid: T0 + 1, deviceId: A, now: T0 + 3000 }), 'ok');
            assert.deepStrictEqual(P.getOpens(T0 + 1), { d: { [A]: 3 }, anon: 0 });
        });
        await check('① ★쓰기에 실패하면 「바뀜」 표시를 그대로 둬 다음에 다시 쓴다(조용히 잃지 않는다) · 한 파일이 실패해도 다른 파일은 쓴다', () => {
            const s = P.beginSend({ max: 5, now: at(2027, 3, 1, 9, 0) });
            P.recordOpen({ sid: s, deviceId: A, now: at(2027, 3, 1, 9, 1) });
            const mf = FILES.PUSH_OPENS_PREFIX + '2027-03.json', realRename = fs.renameSync, errs = [], ce = console.error;
            fs.renameSync = (from, to) => { if (to === FILES.PUSH_SEND_LOG) throw new Error('ENOSPC: no space left on device'); return realRename(from, to); };
            console.error = (...a) => errs.push(a.join(' '));
            try { P.flushSync(); } finally { fs.renameSync = realRename; console.error = ce; }
            assert.equal(JSON.parse(fs.readFileSync(FILES.PUSH_SEND_LOG, 'utf8'))[s], undefined, '장부는 못 썼다(옛 내용 그대로 — 반쯤 쓰인 파일이 아니다)');
            assert.deepStrictEqual(JSON.parse(fs.readFileSync(mf, 'utf8'))[s], { d: { [A]: 60 }, anon: 0 }, '달 파일은 썼다');
            assert.ok(errs.some((x) => /발송 장부 기록 실패/.test(x)), errs.join('|'));
            P.flushSync();
            assert.deepStrictEqual(JSON.parse(fs.readFileSync(FILES.PUSH_SEND_LOG, 'utf8'))[s], { at: at(2027, 3, 1, 9, 0), max: 5 }, '다음 쓰기에서 장부가 채워진다');
            assert.equal(fs.readdirSync(dataDir).some((f) => /\.tmp$/.test(f)), false);
        });
        await check('① ★깨진 파일은 덮어쓰지 않고 옮겨 둔다 — 쓰다 끊긴 장부·달 파일을 만나면 <이름>.broken-<시각> 으로 남기고 빈 기록으로 시작', () => {
            P.flushSync(); P.stop(); delete require.cache[svcPath];
            const cutLog = '{"1765678901234":{"at":1765678901234,"max":3},"17656789', cutMonth = '{"1765678901234":{"d":{"dev_1700000000000_abcd1234":4';
            fs.writeFileSync(FILES.PUSH_SEND_LOG, cutLog); fs.writeFileSync(FILES.PUSH_OPENS_PREFIX + '2027-04.json', cutMonth);
            const errs = [], ce = console.error; console.error = (...a) => errs.push(a.join(' '));
            try {
                P = require(svcPath);
                assert.deepStrictEqual(P.getSends(), {});
                const s = P.beginSend({ max: 2, now: at(2027, 4, 2, 9, 0) });
                assert.equal(P.recordOpen({ sid: s, deviceId: A, now: at(2027, 4, 2, 9, 1) }), 'ok');
                P.flushSync();
            } finally { console.error = ce; }
            const kept = (prefix) => fs.readdirSync(dataDir).filter((f) => f.indexOf(prefix + '.broken-') === 0);
            assert.equal(kept('push_send_log.json').length, 1); assert.equal(kept('push_opens_2027-04.json').length, 1);
            assert.equal(fs.readFileSync(path.join(dataDir, kept('push_send_log.json')[0]), 'utf8'), cutLog, '깨진 장부의 남은 내용이 그대로 있다');
            assert.equal(fs.readFileSync(path.join(dataDir, kept('push_opens_2027-04.json')[0]), 'utf8'), cutMonth);
            assert.equal(Object.keys(JSON.parse(fs.readFileSync(FILES.PUSH_SEND_LOG, 'utf8'))).length, 1);
            assert.equal(errs.filter((x) => /깨진 파일을 .* 옮겨 두고/.test(x)).length, 2, errs.join('|'));
            // 목록([])·null 처럼 JSON 이긴 한데 객체가 아닌 것도 같다
            P.stop(); delete require.cache[svcPath]; fs.writeFileSync(FILES.PUSH_SEND_LOG, '[1,2]');
            console.error = () => { }; try { P = require(svcPath); assert.deepStrictEqual(P.getSends(), {}); } finally { console.error = ce; }
            assert.equal(kept('push_send_log.json').length, 2);
        });
        await check('① 주소에 번호 붙이기(withSid) — ?가 없으면 ?로, 있으면 &로 · #뒤는 그대로 · 번호가 없으면 주소 그대로', () => {
            assert.equal(P.withSid('/?assistant=ocean&layer=typhoon', 5), '/?assistant=ocean&layer=typhoon&sid=5');
            assert.equal(P.withSid('https://seagnal-server.fly.dev/', 5), 'https://seagnal-server.fly.dev/?sid=5');
            assert.equal(P.withSid('/x#y', 5), '/x?sid=5#y'); assert.equal(P.withSid('/x?a=1#y?z', 5), '/x?a=1&sid=5#y?z');
            assert.equal(P.withSid('/x', null), '/x'); assert.equal(P.withSid('/x', 0), '/x');
        });

        // ---------------------------------------------------------------- ② 발송 창구
        // 새 서비스 인스턴스 · 가짜 FCM · 가짜 웹 푸시
        P.stop(); fs.readdirSync(dataDir).forEach((f) => fs.rmSync(path.join(dataDir, f)));
        delete require.cache[svcPath]; P = require(svcPath);
        const fcmLog = [], webLog = []; let onSend = null;
        require(path.join(root, 'local_server/services/firebase_admin_lazy')).getAdmin = () => ({ apps: [1], messaging: () => ({ send: async (m) => {
            if (/^DEAD_/.test(m.token)) { const e = new Error('gone'); e.code = 'messaging/registration-token-not-registered'; throw e; }
            fcmLog.push(m); if (onSend) await onSend(m); return 'mid-' + fcmLog.length;
        } }) });
        require('web-push').sendNotification = async (sub, payload) => { webLog.push(JSON.parse(payload)); };
        const audit = require(path.join(root, 'local_server/services/subscriber_audit')); audit.removeDead = () => ({ removed: 0 });
        let router; { const L = console.log; console.log = () => { }; try { router = require(path.join(root, 'local_server/routes/push')); } finally { console.log = L; } }
        /** 라우트 본체(인증 뒤)를 꺼낸다. @param {string} p @returns {function} [연계] ← call */
        const bodyOf = (p) => { const l = router.stack.find((x) => x.route && x.route.path === p && x.route.methods.post); return l.route.stack[l.route.stack.length - 1].handle; };
        /** 라우트 본체를 한 번 부른다. 예: await call('/api/push-custom', body) → { status: 200, body: {…} } @returns {Promise<object>} [연계] ← ② */
        const call = (p, body) => new Promise((resolve) => {
            const res = { _s: 200, status(c) { this._s = c; return this; }, json(b) { resolve({ status: this._s, body: b }); return this; } };
            bodyOf(p)({ body, headers: {}, ip: '127.0.0.1' }, res);
        });
        const tok = (n) => n + '_' + 'x'.repeat(30);
        const fcm = (n, extra) => Object.assign({ type: 'fcm', token: tok(n), zones: ['울산앞바다'], options: { target: 'all' }, zoneSchema: 2 }, extra || {});
        const web = (n) => ({ subscription: { endpoint: 'https://push.example/' + n, keys: { p256dh: 'k', auth: 'a' } }, zones: ['울산앞바다'], options: { target: 'all' }, zoneSchema: 2 });
        const SUBS = FILES.SUBSCRIPTIONS, HIST = path.join(dataDir, 'custom_push_history.json');
        const setSubs = (list) => fs.writeFileSync(SUBS, JSON.stringify(list));
        const hist = () => JSON.parse(fs.readFileSync(HIST, 'utf8'));
        const reset = () => { fcmLog.length = 0; webLog.length = 0; onSend = null; };
        const BODY = { title: '시험 제목', content: '시험 내용', targetZones: 'all', sendToAllSubscribers: true, type: 'manual' };
        const PREFIX = 'https://seagnal-server.fly.dev/?tab=weather-alert-section&popup=true';
        const sidIn = (url) => (/[?&]sid=(\d+)$/.exec(url) || [])[1];

        await check('② 직접 발송 — 알림 주소는 종전 꼴 그대로에 끝에 &sid=번호만 붙는다(FCM·웹 푸시 둘 다) · 발송 이력 줄의 sid 칸 = 번호 · 장부에 받은 기기 수', async () => {
            setSubs([fcm('TOK_A'), web('w1')]); reset();
            const [r] = await quiet(() => call('/api/push-custom', BODY));
            assert.equal(r.status, 200); assert.deepStrictEqual(r.body, { success: true, successCount: 2, failCount: 0, sentUsers: 2 }, '응답 꼴은 종전 그대로');
            const sid = sidIn(fcmLog[0].data.url);
            assert.ok(sid && P.SID_RE.test(sid), fcmLog[0].data.url);
            assert.equal(fcmLog[0].data.url, PREFIX + '&sid=' + sid); assert.equal(webLog[0].url, PREFIX + '&sid=' + sid);
            assert.deepStrictEqual(Object.keys(fcmLog[0].data).sort(), ['type', 'url'], 'FCM data 칸은 늘리지 않았다');
            const h = hist()[0];
            assert.strictEqual(h.sid, Number(sid)); assert.ok(Number.isFinite(h.id)); assert.equal(h.count, 2); assert.strictEqual(h.missed, 0);
            const s = P.getSends()[sid];
            assert.deepStrictEqual({ src: s.src, tid: s.tid, title: s.title, max: s.max, count: s.count, missed: s.missed }, { src: 'manual', tid: 'custom', title: '시험 제목', max: 2, count: 2, missed: 0 });
            assert.ok(Math.abs(s.at - Date.now()) < 60000);
        });
        await check('② 특보 묶음 발송 — 특보 주소의 칸(alertType·status·tmFc·zones)은 그대로고 sid 가 맨 끝 · 나눠 보낸 조각은 같은 번호 · 장부에 종류·단계·기준 시각', async () => {
            setSubs([fcm('TOK_A', { zones: ['울산앞바다', '부산앞바다', '거제시동부앞바다', '경남서부남해앞바다', '전남동부남해앞바다', '제주도동부앞바다', '제주도남부앞바다', '서해중부앞바다'] })]); reset();
            const zones = ['울산앞바다', '부산앞바다', '거제시동부앞바다', '경남서부남해앞바다', '전남동부남해앞바다', '제주도동부앞바다', '제주도남부앞바다', '서해중부앞바다'];
            const group = { templateId: 'active', typeName: '풍랑', level: '주의보', items: zones.map((z) => ({ zones: [z], tmFc: '202612060400', tmEf: '202612060600' })) };
            const [r] = await quiet(() => call('/api/push-custom', { isManualGroupSend: true, payload: group, type: 'auto' }));
            assert.equal(r.status, 200); assert.ok(fcmLog.length >= 1, '보낸 조각 ' + fcmLog.length);
            const u = new URL(fcmLog[0].data.url), keys = Array.from(u.searchParams.keys());
            assert.deepStrictEqual(keys, ['tab', 'popup', 'alertType', 'status', 'tmFc', 'tmEf', 'tmYn', 'zones', 'sid']);
            assert.equal(u.searchParams.get('alertType'), '풍랑주의보'); assert.equal(u.searchParams.get('status'), 'active');
            assert.equal(new Set(fcmLog.map((m) => m.data.url)).size, 1, '조각마다 같은 주소(같은 번호)');
            const sid = u.searchParams.get('sid'), s = P.getSends()[sid];
            assert.deepStrictEqual({ src: s.src, tid: s.tid, alert: s.alert, tmRef: s.tmRef, title: s.title, count: s.count }, { src: 'auto', tid: 'active', alert: '풍랑주의보', tmRef: '202612060400', title: undefined, count: 1 });
            assert.strictEqual(hist()[0].sid, Number(sid)); assert.equal(hist()[0].count, 1, '조각이 여럿이어도 받은 기기는 1');
        });
        await check('② 못 받은 기기 수 — 만료된 주소 1대 + 산 주소 1대 → 받은 1 · 못 받은 1(발송 이력·장부 둘 다) · 수신 거부(master 끔)한 폰은 어느 쪽에도 안 센다', async () => {
            setSubs([fcm('TOK_A'), fcm('DEAD'), fcm('TOK_OFF', { options: { target: 'all', master: false } })]); reset();
            const [r] = await quiet(() => call('/api/push-custom', BODY));
            assert.equal(r.status, 200);
            const sid = sidIn(fcmLog[0].data.url), s = P.getSends()[sid];
            assert.deepStrictEqual([s.max, s.count, s.missed], [3, 1, 1]);
            assert.deepStrictEqual([hist()[0].count, hist()[0].missed], [1, 1]);
        });
        await check('② ★보내는 도중의 누름 — 먼저 받은 사람이 발송이 끝나기 전에 눌러도 그 번호를 서버가 이미 안다', async () => {
            setSubs([fcm('TOK_A'), fcm('TOK_B')]); reset();
            const mid = [];
            onSend = (m) => { const sid = sidIn(m.data.url); mid.push([P.recordOpen({ sid, deviceId: A + mid.length }), P.getSends()[sid].count]); };
            await quiet(() => call('/api/push-custom', BODY));
            assert.deepStrictEqual(mid, [['ok', undefined], ['ok', undefined]], '보내는 동안은 받은 기기 수 칸이 아직 비어 있다');
            const sid = sidIn(fcmLog[0].data.url);
            assert.equal(P.getSends()[sid].count, 2); assert.equal(Object.keys(P.getOpens(sid).d).length, 2);
        });
        await check('② ★발송 이력의 id 는 종전대로 「다 보낸 뒤」에 만든다 — 먼저 시작해 늦게 끝난 발송의 id 가 더 크다(bulletin_compare 가 id 를 보낸 차례로 읽는다)', async () => {
            // 발송 A 가 보내는 도중에 발송 B 가 시작해서 먼저 끝난다(가짜 FCM 이 A 의 첫 통을 보내는 동안 B 를 통째로 돌린다).
            setSubs([fcm('TOK_A')]); reset();
            const rnd = Math.random; Math.random = () => 0;   // id·번호의 무작위 덧수를 없애 차례만 본다
            try {
                onSend = async () => { onSend = null; await call('/api/push-custom', Object.assign({}, BODY, { title: 'B' })); };
                await quiet(() => call('/api/push-custom', Object.assign({}, BODY, { title: 'A' })));
            } finally { Math.random = rnd; }
            const rows = hist().slice(0, 2), a = rows.find((x) => x.title === 'A'), b = rows.find((x) => x.title === 'B');
            assert.ok(a && b && rows[0] === a, '이력에는 늦게 끝난 A 가 맨 위: ' + JSON.stringify(rows.map((x) => x.title)));
            assert.ok(a.sid < b.sid, '번호는 시작한 차례(A 가 먼저): ' + [a.sid, b.sid]);
            assert.ok(a.id >= b.id, '★이력 id 는 끝난 차례(A 가 나중) — 종전과 같다: ' + [a.id, b.id]);
            const src = read('local_server/routes/push.js');
            assert.equal(/[^s]id:\s*sendId/.test(src), false, '발송 번호를 이력 id 로 쓰지 않는다');
            assert.equal((src.match(/sid: sendId \|\| undefined/g) || []).length, 2, '두 창구 모두 sid 칸에 적는다');
            //   비교 기록은 2026-12-31 부터 「마지막 번호보다 큰 것」이 아니라 「아직 적지 않은 것」을 고른다(동시에 나간 두 통 가운데 하나가 빠지던 것) — id 는 여전히 보낸 시각·기준점(pushFloor)으로 읽는다
            assert.ok(/\+p\.id \|\| 0\) > st\.pushFloor/.test(read('local_server/services/bulletin_journal.js')), '이 약속에 기대는 곳(통보문 특보 기록 — 2027-01-02 비교 기록에서 이어받음)이 그대로다');
        });
        await check('② ★번호를 못 만들어도 푸시는 그대로 나간다 — 주소는 종전 꼴(sid 없음) · 200 · 발송 이력은 종전처럼 숫자 id(sid 칸 없음) · 로그에 남긴다', async () => {
            setSubs([fcm('TOK_A'), web('w1')]); reset();
            const realBegin = P.beginSend; P.beginSend = () => { throw new Error('ENOSPC: no space left on device'); };
            let r, errs; try { [r, errs] = await quiet(() => call('/api/push-custom', BODY)); } finally { P.beginSend = realBegin; }
            assert.equal(r.status, 200); assert.equal(r.body.successCount, 2);
            assert.equal(fcmLog[0].data.url, PREFIX); assert.equal(webLog[0].url, PREFIX);
            assert.ok(Number.isFinite(hist()[0].id) && hist()[0].count === 2 && !('sid' in hist()[0]));
            assert.ok(errs.some((x) => /발송 번호를 만들지 못했다/.test(x)), errs.join('|'));
        });
        await check('② ★장부 마무리(endSend)가 실패해도 200 — 500 이면 push_sender 가 같은 푸시를 다시 보낸다 · 로그에 남긴다', async () => {
            setSubs([fcm('TOK_A')]); reset();
            const realEnd = P.endSend; P.endSend = () => { throw new Error('boom'); };
            let r, errs; try { [r, errs] = await quiet(() => call('/api/push-custom', BODY)); } finally { P.endSend = realEnd; }
            assert.equal(r.status, 200); assert.equal(r.body.success, true); assert.equal(fcmLog.length, 1);
            assert.ok(errs.some((x) => /발송 장부 마무리 실패/.test(x)), errs.join('|'));
        });
        await check('② 발송 기록 파일이 깨져 있어도 번호는 실리고 장부는 마무리된다(서로 다른 파일)', async () => {
            setSubs([fcm('TOK_A')]); reset();
            const good = fs.readFileSync(HIST, 'utf8'); fs.writeFileSync(HIST, '[{"id":1,');
            let r; try { [r] = await quiet(() => call('/api/push-custom', BODY)); } finally { fs.writeFileSync(HIST, good); }
            assert.equal(r.status, 200); assert.strictEqual(r.body.historySaved, false);
            const sid = sidIn(fcmLog[0].data.url);
            assert.equal(P.getSends()[sid].count, 1);
        });
        await check('② 관리자 시험 모드(adminToken) — 발송 기록을 안 남기는 길이라 번호도 안 만든다(주소 종전 그대로 · 장부 줄 수 그대로)', async () => {
            setSubs([fcm('TOK_A'), fcm('TOK_B')]); reset();
            const n = Object.keys(P.getSends()).length, hn = hist().length;
            const [r] = await quiet(() => call('/api/push-custom', Object.assign({}, BODY, { adminToken: tok('TOK_A') })));
            assert.equal(r.body.testMode, true); assert.equal(fcmLog.length, 1);
            assert.equal(fcmLog[0].data.url, PREFIX);
            assert.equal(Object.keys(P.getSends()).length, n); assert.equal(hist().length, hn);
        });
        await check('② 보내기 전 고장(구독자 파일 깨짐)은 여전히 500 — 장부에 줄을 만들지 않는다', async () => {
            fs.writeFileSync(SUBS, '[{"type":"fcm",'); reset();
            const n = Object.keys(P.getSends()).length;
            const [r] = await quiet(() => call('/api/push-custom', BODY));
            assert.equal(r.status, 500); assert.equal(fcmLog.length, 0); assert.equal(Object.keys(P.getSends()).length, n);
        });
        await check('② 태풍 발송 — 기본 주소·부르는 쪽이 준 주소 모두 끝에 번호 · 발송 이력 sid 칸 = 번호 · 장부 tid=typhoon · 번호를 못 만들어도 그대로 나간다', async () => {
            setSubs([fcm('TOK_A', { options: { typhoon: true } }), web('w1'), fcm('TOK_NO')]); const w1 = web('w1'); w1.options.typhoon = true; setSubs([fcm('TOK_A', { options: { typhoon: true } }), w1, fcm('TOK_NO')]); reset();
            let [r] = await quiet(() => call('/api/push-typhoon', { title: '태풍 발생', body: '제1호 태풍' }));
            assert.deepStrictEqual(r, { status: 200, body: { success: true, successCount: 2, failCount: 0 } });
            const sid = sidIn(fcmLog[0].data.url);
            assert.equal(fcmLog[0].data.url, '/?assistant=ocean&layer=typhoon&sid=' + sid); assert.equal(webLog[0].url, fcmLog[0].data.url);
            assert.strictEqual(hist()[0].sid, Number(sid)); assert.ok(Number.isFinite(hist()[0].id)); assert.equal(hist()[0].tab, 'typhoon');
            const s = P.getSends()[sid];
            assert.deepStrictEqual({ src: s.src, tid: s.tid, title: s.title, max: s.max, count: s.count, missed: s.missed }, { src: 'auto', tid: 'typhoon', title: '태풍 발생', max: 3, count: 2, missed: 0 });
            reset();
            [r] = await quiet(() => call('/api/push-typhoon', { title: '태풍 발생', body: '제1호 태풍', url: 'https://seagnal-server.fly.dev/' }));
            assert.ok(/^https:\/\/seagnal-server\.fly\.dev\/\?sid=\d+$/.test(fcmLog[0].data.url), fcmLog[0].data.url);
            reset();
            const realBegin = P.beginSend; P.beginSend = () => { throw new Error('boom'); };
            let errs; try { [r, errs] = await quiet(() => call('/api/push-typhoon', { title: '태풍 발생', body: '제1호 태풍' })); } finally { P.beginSend = realBegin; }
            assert.equal(r.status, 200); assert.equal(r.body.successCount, 2);
            assert.equal(fcmLog[0].data.url, '/?assistant=ocean&layer=typhoon');
            assert.ok(errs.some((x) => /발송 번호를 만들지 못했다/.test(x)));
            [r] = await quiet(() => call('/api/push-typhoon', {}));
            assert.equal(r.status, 400, '제목·본문이 없으면 종전처럼 400(자동 발송 길 점검이 이 답에 기댄다) — 장부 줄도 안 만든다');
        });
        await check('② 서버가 꺼질 때 남은 기록을 쓴다(server.js) · 백업 목록에 들어 있다(cloud_backup.js)', () => {
            assert.ok(/require\('\.\/services\/push_open_log'\)\.flushSync\(\)/.test(read('local_server/server.js')));
            const b = read('local_server/cloud_backup.js');
            assert.ok(/'push_send_log\.json'/.test(b) && /\^push_opens_/.test(b));
        });

        // ---------------------------------------------------------------- ③ 누름 창구
        const DA = require(path.join(root, 'local_server/services/device_activity'));
        const app = express(); app.use(express.json());
        { const L = console.log; console.log = () => { }; try { app.use(require(path.join(root, 'local_server/routes/usage'))); } finally { console.log = L; } }
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        const tap = (body, headers) => fetch(base + '/api/push-open', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
        const S = String(P.beginSend({ max: 3, src: 'auto', tid: 'publish' }));
        const D4 = 'dev_1700000000000_dddd0004';

        await check('③ 누름 창구 — 머리글의 기기 번호로 적는다 · 같은 폰은 dup · 그 폰이 「왔다」고도 적는다(폰 종류·관리자 표시)', async () => {
            assert.deepStrictEqual(await tap({ sid: S }, { 'X-Device-Id': A, 'X-Client-Kind': 'android', 'X-App-Version': '1.3.1', 'X-Client-Admin': '0' }), { status: 200, body: { ok: true, r: 'ok' } });
            assert.deepStrictEqual(await tap({ sid: S }, { 'X-Device-Id': A, 'X-Client-Kind': 'android', 'X-Client-Admin': '0' }), { status: 200, body: { ok: true, r: 'dup' } });
            assert.deepStrictEqual(await tap({ sid: Number(S) }, { 'X-Device-Id': B, 'X-Client-Kind': 'ios', 'X-Client-Admin': '1' }), { status: 200, body: { ok: true, r: 'ok' } });
            assert.deepStrictEqual(Object.keys(P.getOpens(S).d).sort(), [A, B].sort());
            const seen = DA.getSeenSnapshot();
            assert.equal(seen[A].kind, 'android'); assert.equal(seen[A].ver, '1.3.1'); assert.equal(seen[A].admin, undefined);
            assert.equal(seen[B].kind, 'ios'); assert.equal(seen[B].admin, true);
        });
        await check('③ 기기 번호가 없거나 꼴이 틀리면(__proto__ 등) 번호 없는 누름으로 따로 센다 · ★번호 없는 누름을 한도(3)까지 채워도 진짜 폰의 누름은 받는다 · 서버 객체가 오염되지 않는다', async () => {
            assert.deepStrictEqual((await tap({ sid: S })).body, { ok: true, r: 'ok' });
            assert.deepStrictEqual((await tap({ sid: S }, { 'X-Device-Id': '__proto__' })).body, { ok: true, r: 'ok' });
            assert.deepStrictEqual((await tap({ sid: S }, { 'X-Device-Id': 'constructor' })).body, { ok: true, r: 'ok' });
            assert.deepStrictEqual((await tap({ sid: S })).body, { ok: false, r: 'full' });
            assert.deepStrictEqual(P.getOpens(S).anon, 3);
            assert.deepStrictEqual((await tap({ sid: S }, { 'X-Device-Id': C })).body, { ok: true, r: 'ok' });
            assert.deepStrictEqual((await tap({ sid: S }, { 'X-Device-Id': D4 })).body, { ok: false, r: 'full' }, '기기 번호가 있는 누름도 한도(3)까지');
            assert.equal(({}).d, undefined); assert.deepStrictEqual(Object.keys(P.getOpens(S).d).sort(), [A, B, C].sort());
        });
        await check('③ ★지어낸 발송 번호·꼴이 틀린 본문은 아무것도 안 적는다 — 접속 기록(하루 새 기기 번호 한도)도 안 건드린다 · 늘 200', async () => {
            const before = JSON.stringify(P.getSends()), E5 = 'dev_1700000000000_eeee0005', seenN = Object.keys(DA.getSeenSnapshot()).length;
            assert.deepStrictEqual(await tap({ sid: '1999999999999' }, { 'X-Device-Id': E5 }), { status: 200, body: { ok: false, r: 'unknown' } });
            for (const bad of [{ sid: 'constructor' }, { sid: '' }, {}, { sid: { a: 1 } }, { sid: ['1', '2'] }, { sid: S + '&x=1' }, []]) {
                assert.deepStrictEqual(await tap(bad, { 'X-Device-Id': E5 }), { status: 200, body: { ok: false, r: 'bad' } }, JSON.stringify(bad));
            }
            assert.equal(JSON.stringify(P.getSends()), before);
            assert.equal(DA.getSeenSnapshot()[E5], undefined, '모르는 발송 번호로는 그 폰을 접속 기록에 올리지 않는다');
            assert.equal(Object.keys(DA.getSeenSnapshot()).length, seenN);
        });

        // ---------------------------------------------------------------- ④ 화면
        const TAP_SRC = read('client/js/push/push_tap_report.js'), OPEN_SRC = read('client/js/push/push_open.js');
        const ORIGIN = 'https://seagnal-server.fly.dev';
        /** 가짜 창에서 push_tap_report.js(와 원하면 push_open.js)를 돌린다. @param {string} search 처음 주소의 ?뒤 @param {object} [opt] @returns {object} [연계] ← ④ */
        const page = (search, opt) => {
            opt = opt || {};
            const posts = [], warns = [], dom = {}, calls = [];
            const loc = { origin: ORIGIN, pathname: '/', search: search || '' };
            Object.defineProperty(loc, 'href', { get() { return ORIGIN + loc.pathname + loc.search; }, set(v) { calls.push(['href', v]); } });
            const w = {
                location: loc,
                document: { title: 't', readyState: opt.loading ? 'loading' : 'complete', addEventListener(t, f) { dom[t] = f; }, querySelector: () => null, getElementById: () => null },
                history: { replaceState(s, t, u) { const q = u.indexOf('?'); loc.search = q >= 0 ? u.slice(q) : ''; } },
                localStorage: { getItem: (k) => (k === 'seagnal_admin_mode' && opt.admin ? 'true' : null) },
                navigator: {},
                console: { warn(...a) { warns.push(a.join(' ')); }, log() { } },
                URL, URLSearchParams, Promise, JSON, Object, Date, setTimeout,
                fetch(url, o) { posts.push({ url, o }); return opt.fetchFails ? Promise.reject(new Error('offline')) : Promise.resolve({ ok: true }); },
                switchMainTab: (t) => calls.push(['switchMainTab', t]),
                checkForPushPopup: () => calls.push(['checkForPushPopup', loc.search]),
            };
            if (!opt.noHeaders) { w.seagnalDeviceId = opt.headersThrow ? () => { throw new Error('storage'); } : () => (opt.anonymous ? 'anonymous' : A); w.seagnalClientKind = () => 'ios'; }
            if (opt.fetchThrows) w.fetch = () => { throw new Error('no fetch'); };
            w.window = w;
            vm.runInNewContext(TAP_SRC, w);
            if (opt.withOpen) vm.runInNewContext(OPEN_SRC, w);
            return { w, posts, warns, dom, calls, settle: () => new Promise((r) => setTimeout(r, 10)) };
        };

        await check('④ 주소에서 번호 꺼내기(sidOf) — 절대·상대 주소 · 번호가 없거나 꼴이 아니면 빈 값 · 서버와 같은 꼴 검사', () => {
            const p = page('');
            assert.equal(p.w.SeagnalPushTap.sidOf(ORIGIN + '/?tab=weather-alert-section&popup=true&sid=1765678901234'), '1765678901234');
            assert.equal(p.w.SeagnalPushTap.sidOf('/?assistant=ocean&layer=typhoon&sid=1765678901234'), '1765678901234');
            for (const bad of ['/?popup=admin_chat', '/?sid=<script>', '/?sid=123', '/?sid=', '', null, undefined, '/?sid=1765678901234x', 'http://[bad']) assert.equal(p.w.SeagnalPushTap.sidOf(bad), '', String(bad));
            assert.ok(TAP_SRC.includes('var SID_RE = ' + String(P.SID_RE) + ';'), '화면과 서버의 번호 꼴이 같다');
        });
        await check('④ 알리기(report) — POST /api/push-open 에 번호만 본문으로, 기기 번호는 머리글로(주소에 싣지 않는다) · ★기다리지 않고 바로 보낸다 · 같은 번호는 한 번만 · 번호가 없으면 안 보낸다', async () => {
            const p = page('');
            assert.equal(p.w.SeagnalPushTap.report('/?tab=weather-alert-section&popup=true&sid=1765678901234'), true);
            assert.equal(p.posts.length, 1, 'report 가 돌아오기 전에 이미 보냈다(화면이 곧 넘어가도 keepalive 가 듣는다)');
            assert.equal(p.w.SeagnalPushTap.report(ORIGIN + '/?tab=weather-alert-section&popup=true&sid=1765678901234'), false);
            assert.equal(p.w.SeagnalPushTap.report('/?popup=admin_chat'), false);
            await p.settle();
            assert.equal(p.posts.length, 1);
            const { url, o } = p.posts[0];
            assert.equal(url, '/api/push-open'); assert.equal(o.method, 'POST'); assert.equal(o.keepalive, true);
            assert.deepStrictEqual(JSON.parse(o.body), { sid: '1765678901234' });
            assert.deepStrictEqual(Object.assign({}, o.headers), { 'Content-Type': 'application/json', 'X-Device-Id': A, 'X-Client-Kind': 'ios', 'X-Client-Admin': '0' });
            assert.equal(p.w.SeagnalPushTap.report('/?sid=1765678909999'), true, '다른 번호는 보낸다');
            const adm = page('', { admin: true }); adm.w.SeagnalPushTap.report('/?sid=1765678901234');
            assert.equal(adm.posts[0].o.headers['X-Client-Admin'], '1', '관리자 폰이라고 알린다(통계에서 빼는 것은 서버가 조회할 때)');
            assert.equal(/seagnalClientHeaders\(/.test(TAP_SRC), false, '1초까지 기다리는 머리글 함수는 쓰지 않는다');
        });
        await check('④ 알리지 못해도 던지지 않고 콘솔에 남긴다 · 기기 번호를 못 얻어도(함수 없음·던짐·anonymous) 번호 없는 누름으로 보낸다', async () => {
            let p = page('', { fetchFails: true });
            assert.equal(p.w.SeagnalPushTap.report('/?sid=1765678901234'), true); await p.settle();
            assert.ok(p.warns.some((x) => /서버에 알리지 못함/.test(x)), p.warns.join('|'));
            p = page('', { fetchThrows: true });
            assert.equal(p.w.SeagnalPushTap.report('/?sid=1765678901234'), true); assert.ok(p.warns.some((x) => /서버에 알리지 못함/.test(x)));
            for (const opt of [{ noHeaders: true }, { anonymous: true }]) {
                p = page('', opt); p.w.SeagnalPushTap.report('/?sid=1765678901234');
                assert.deepStrictEqual(Object.assign({}, p.posts[0].o.headers), { 'Content-Type': 'application/json' }, JSON.stringify(opt));
            }
            p = page('', { headersThrow: true }); p.w.SeagnalPushTap.report('/?sid=1765678901234');
            assert.equal(p.posts.length, 1); assert.ok(p.warns.some((x) => /머리글을 다 못 만듦/.test(x)));
        });
        await check('④ 앱이 꺼져 있다가 알림 주소로 열린 경우 — 읽히는 순간 번호를 붙잡고, 나머지 파일이 다 읽힌 뒤(DOMContentLoaded) 알린다 · 번호 없는 주소면 아무것도 안 한다', async () => {
            let p = page('?tab=weather-alert-section&popup=true&alertType=%ED%92%8D%EB%9E%91%EC%A3%BC%EC%9D%98%EB%B3%B4&status=time_ef_change&sid=1765678901234', { loading: true });
            await p.settle(); assert.equal(p.posts.length, 0, '아직 안 보낸다');
            p.w.location.search = '';   // fix_popup_logic.js 가 주소를 지운 뒤
            p.dom.DOMContentLoaded(); await p.settle();
            assert.equal(p.posts.length, 1); assert.deepStrictEqual(JSON.parse(p.posts[0].o.body), { sid: '1765678901234' });
            p = page('?sid=1765678901234'); await p.settle(); assert.equal(p.posts.length, 1, '이미 다 읽힌 화면이면 바로');
            p = page('?tab=weather-alert-section&popup=true', { loading: true }); assert.equal(p.dom.DOMContentLoaded, undefined);
            p = page(''); await p.settle(); assert.equal(p.posts.length, 0);
        });
        await check('④ push_open.js open() 이 알린다 — 화면은 종전대로 열고(특보 탭) · 같은 알림이 두 길로 와도 한 번 · 다른 사이트 주소는 안 알린다 · 알리는 파일이 없어도 화면은 연다', async () => {
            let p = page('', { withOpen: true });
            assert.equal(p.w.SeagnalPushOpen.open(ORIGIN + '/?tab=weather-alert-section&popup=true&sid=1765678901234'), true);
            assert.equal(p.w.SeagnalPushOpen.open(ORIGIN + '/?tab=weather-alert-section&popup=true&sid=1765678901234'), true);
            await p.settle();
            assert.equal(p.posts.length, 1); assert.deepStrictEqual(p.calls, [['switchMainTab', 'weather-alert-section']]);
            assert.equal(p.w.SeagnalPushOpen.open('https://evil.example/?sid=1765678901234'), false); await p.settle(); assert.equal(p.posts.length, 1);
            // 특보 팝업 주소 — sid 가 붙어도 종전처럼 checkForPushPopup 으로 간다
            p = page('', { withOpen: true });
            p.w.SeagnalPushOpen.open(ORIGIN + '/?tab=weather-alert-section&popup=true&alertType=x&status=active&zones=a&sid=1765678901234'); await p.settle();
            assert.equal(p.calls[0][0], 'checkForPushPopup'); assert.equal(p.posts.length, 1);
            // 알리는 파일 없이 push_open.js 만
            const w = page('', {}).w; delete w.SeagnalPushTap; const calls = []; w.switchMainTab = (t) => calls.push(t);
            vm.runInNewContext(OPEN_SRC, w);
            assert.equal(w.SeagnalPushOpen.open(ORIGIN + '/?tab=weather-alert-section&popup=true&sid=1765678901234'), true); assert.deepStrictEqual(calls, ['weather-alert-section']);
        });
        await check('④ 읽는 순서·부르는 곳 — index2.html 에서 fix_popup_logic.js 보다 먼저 · 안드로이드 누름(capacitor-plugins.js)은 옛 판 가름보다 앞에서 알린다 · 캐시 번호', () => {
            const html = read('client/index2.html');
            const iTap = html.indexOf('js/push/push_tap_report.js?v='), iFix = html.indexOf('fix_popup_logic.js?v='), iOpen = html.indexOf('js/push/push_open.js?v=');
            assert.ok(iTap > 0 && iTap < iFix && iFix < iOpen, [iTap, iFix, iOpen].join(','));
            assert.equal((html.match(/push_tap_report\.js/g) || []).length, 1);
            const cap = read('client/capacitor-plugins.js');
            const iRep = cap.indexOf('window.SeagnalPushTap.report(data.url)'), iBuild = cap.indexOf('nativeBuild().then((build) =>'), iListen = cap.indexOf("addListener('pushNotificationActionPerformed'");
            assert.ok(iListen > 0 && iListen < iRep && iRep < iBuild, [iListen, iRep, iBuild].join(','));
            assert.ok(/capacitor-plugins\.js\?v=(PushTap_20261214|TutAllowOn_20261215)/.test(html) && /push_open\.js\?v=(PushTap_20261214|Claude_20261215|Light_20261215|Bare_20261216)/.test(html));
            // fix_popup_logic.js 가 읽히자마자 주소를 지우는 것이 이 순서의 까닭이다 — 그 전제가 그대로인지
            const fix = read('client/fix_popup_logic.js');
            assert.ok(/\nwindow\.checkForPushPopup\(\);/.test(fix) && /window\.history\.replaceState\(\{\}, document\.title, window\.location\.pathname\)/.test(fix));
        });

        // ---------------------------------------------------------------- ⑤ 백업
        await check('⑤ 백업 — 발송 장부와 달별 누름 기록 파일이 올라간다(이름이 비슷한 다른 파일은 아니다)', async () => {
            const B = require(path.join(root, 'local_server/cloud_backup'));
            const d = fs.mkdtempSync(path.join(tmp, 'bk-')), up = [];
            for (const f of ['push_send_log.json', 'push_opens_2026-12.json', 'push_opens_2027-01.json', 'push_opens_x.json', 'push_opens_2026-12.json.tmp']) fs.writeFileSync(path.join(d, f), '{}');
            const bucket = { upload: async (file, o) => { up.push(o.destination.split('/').pop()); }, getFiles: async () => [[]], file: () => ({ save: async () => { }, exists: async () => [false] }) };
            const [r] = await quiet(() => B.performBackup({ bucket, dataDir: d, push: async () => { } }));
            assert.deepStrictEqual(up.sort(), ['push_opens_2026-12.json', 'push_opens_2027-01.json', 'push_send_log.json']);
            assert.equal(r.failed, 0);
        });
    } finally {
        if (server) server.close();
        try { require(path.join(root, 'local_server/services/push_open_log')).stop(); } catch (_) { /* 이미 멈춤 */ }
        try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* 임시 폴더 정리 실패는 검사 결과와 무관 */ }
    }
    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
