/**
 * ============================================================================
 * 파일명: local_server/scripts/test_warning_check_first.js
 * 역할  : 「서버가 켜지면 특보 확인부터 · 통보문을 다 받은 때만 계산·푸시 · 늦어지면 잠그지 않고 안내 띠」(2026-12-27)를 지킨다.
 *         운영 2026-12-27 17:06 — 배포 두 번으로 첫 수집이 길어져 특보 확인이 10분 넘게 끊겼고 화면이 「점검 중」으로 가려졌다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상 : scheduler.js(bulletinGate·reportBulletin·runWarningCycle — 원문을 떼어 돌린다. require 하면 수집이 시작된다) · server.js(시작 자리) ·
 *                services/bulletin_watch·bulletin_live · client/js/forecast/alerts/warning_delay.js · client/index2.html
 *  - 나를 쓰는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사. 실행: node local_server/scripts/test_warning_check_first.js (외부 연결·저장소 data 파일을 건드리지 않는다. 시각은 고정값)
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), http = require('http');
const { createWatch } = require('../services/bulletin_watch');
const { createLive } = require('../services/bulletin_live');
const root = path.join(__dirname, '../..'), read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const sch = read('local_server/scheduler.js');

let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 400) : '')); } };
const T = Date.parse('2026-11-23T09:00:00+09:00'), M = 60e3;
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wcf_'));
const fnSrc = (name) => { const i = sch.indexOf('function ' + name + '('); return sch.slice(i, sch.indexOf('\n}\n', i) + 2); };

/** scheduler.js 의 한 회차를 가짜 부품으로 돌린다. 무엇이 불렸는지 돌려준다. @param {object} o {got, okMs, liveResult, mmis, paused, throwAt} */
async function cycle(o) {
    const c = { live: [], esc: [], journal: 0, status: 0, reports: [], ai: 0, watch: 0, gale: 0, notify: 0, logs: [] };
    const now = Date.now();
    const mods = {
        './services/bulletin_watch': { enabled: true, run: async () => { c.watch++; return o.got; }, listsOkMs: () => now - o.okAgo, bulletins: () => [] },
        './services/bulletin_status': { STALE_MS: 10 * M, run: () => { c.status++; if (o.throwAt === 'status') throw new Error('결정 파일을 못 읽음'); return { zones: {}, trails: {} }; } },
        './services/bulletin_live': { tick: async (st) => { c.live.push(st); return o.liveResult || { groups: [] }; } },
        './services/bulletin_escalation_push': { tick: async (st) => { c.esc.push(st); } },
        './services/bulletin_escalation': { run: () => ({ refs: [], items: {} }) },
        './services/bulletin_docs': { sync: async () => {} }, './services/bulletin_ai_live': { enabled: true, run: async () => { c.ai++; } },
        './services/bulletin_journal': { run: () => { c.journal++; if (o.journalThrows) throw new Error('기록 파일을 못 씀'); } }, './services/bulletin_admin_decide': { notifyNew: async () => { c.notify++; } },
        './services/gale_risk_feed': { save: () => { c.gale++; if (o.galeThrows) throw new Error('강풍 계산 고장'); return o.galeResult || { count: 0, wrote: false }; } },
    };
    //   목록에 없는 파일을 부르면 던진다 — 특보 회차가 MMIS 수집기·MMIS 비교를 다시 부르면 여기서 걸린다(2027-01-02 수집 중지)
    const ctx = vm.createContext({ require: (p) => { if (!mods[p]) throw new Error('뜻밖의 require: ' + p); return mods[p]; }, log: (m) => c.logs.push(m), crawlPaused: !!o.paused, Date, Error, Object, console, collectFailAlert: { report: (id, r) => c.reports.push([id, r.ok, r.error && r.error.message, r.since]) } });
    vm.runInContext(['bulletinGate', 'reportBulletin', 'feedGale', 'runWarningCycle'].map(fnSrc).join('\n') + '\nrunWarningCycle();', ctx);
    await new Promise((r) => setTimeout(r, 15));
    return c;
}

(async () => {
    console.log('A. 언제 시작하나');
    {
        const srv = read('local_server/server.js');
        ok('서버가 요청을 받기 시작한 뒤 바로 특보 회차를 시작한다(끊긴 발송 표식을 읽은 다음)', srv.indexOf('app.listen(PORT') < srv.indexOf('startWarningCycle()') && srv.indexOf("push_roll').boot()") < srv.indexOf('startWarningCycle()'));
        const init = fnSrc('init');
        ok('첫 수집(init) 안에서는 특보 회차를 돌리지 않는다 — 두 곳에서 돌지도, 첫 수집을 기다리지도 않는다', init.length > 1000 && !/^\s*(marineWarningCrawler\.run|bulletinWatch\.run)/m.test(init));
        ok('바로 한 번 + 1분마다', /runWarningCycle\(\);\s*setInterval\(runWarningCycle, 60000\);/.test(fnSrc('startWarningCycle')));
    }

    console.log('B. 통보문을 다 받은 회차만 계산·푸시로 간다');
    {
        const bl = (x) => x.reports.filter((r) => r[0] === 'bulletinLive'), gl = (x) => x.reports.filter((r) => r[0] === 'gale');   // 보고를 항목별로(강풍 보고가 2027-01-02 부터 같은 회차에 함께 온다)
        const a = await cycle({ got: { complete: true }, okAgo: 0 });
        ok('다 받음: 계산 · 푸시 · 기록 · 관리자 확인 알림 · 「됨」 보고', a.status === 1 && a.live.length === 1 && a.live[0].zones && a.journal === 1 && a.notify === 1 && a.ai === 1 && a.reports.filter((r) => r[0] === 'bulletinLive').length === 1 && a.reports.find((r) => r[0] === 'bulletinLive')[1] === true, a);
        const b = await cycle({ got: { complete: false, lastError: 'timeout' }, okAgo: 2 * M });
        ok('덜 받음(2분째): 계산·푸시·격상 푸시·기록 모두 없음 · 「안 됨」 보고', b.status + b.live.length + b.esc.length + b.journal + b.ai === 0 && b.reports[0][1] === false && /timeout/.test(b.reports[0][2]), b);
        ok('「언제부터」는 마지막으로 다 받은 때다(회차가 길어도 관리자 푸시가 10분에 맞게)', Math.abs(Date.now() - 2 * M - Date.parse(b.reports[0][3])) < 5000, b.reports);
        const c = await cycle({ got: { complete: false }, okAgo: 11 * M });
        ok('덜 받음(11분째): 두 실행기에 「멈춤」만 알린다(zones 없음 — 보낼 것이 없다)', c.live.length === 1 && !c.live[0].zones && c.esc.length === 1 && !c.esc[0].zones && c.status === 0, c);
        const d = await cycle({ got: { skipped: true }, okAgo: 2 * M });
        ok('앞 회차가 아직 받는 중: 아무것도 하지 않는다(보고도 없음)', d.status + d.live.length + d.journal + d.reports.length === 0, d);
        const e = await cycle({ got: { complete: true }, okAgo: 0, throwAt: 'status' });
        ok('계산이 실패하면 「안 됨」 보고 · 푸시 없음', e.live.length === 0 && bl(e).length === 1 && bl(e)[0][1] === false, e);
        const f = await cycle({ got: { complete: true }, okAgo: 0, liveResult: { held: true, why: '보충 중' } });
        ok('보충 중 멈춤도 「안 됨」이다', bl(f)[0][1] === false && bl(f)[0][2] === '보충 중', f);
        //   [통보문 고정 2027-01-02] 종전에는 스위치가 MMIS 면 통보문이 늦어도 알리지 않았다 — 스위치가 없어졌으니 늦으면 언제나 알린다(코드에 그 물음이 남아 있지 않은지도 본다).
        ok('통보문이 늦으면 언제나 「안 됨」을 알린다 — 기준 스위치를 묻지 않는다', !/warning_source/.test(fnSrc('reportBulletin')) && c.reports.length === 1 && c.reports[0][0] === 'bulletinLive' && c.reports[0][1] === false, c.reports);
        //   육상 강풍특보 → 위험예측(2027-01-02 — services/gale_risk_feed). 특보 계산 사슬 한가운데 있으므로 무슨 일이 있어도 그 사슬을 막지 않아야 한다.
        ok('다 받은 회차: 강풍을 한 번 쓰고 「됨」을 보고한다 · 덜 받은 회차·앞 회차가 받는 중이면 쓰지 않는다', a.gale === 1 && gl(a).length === 1 && gl(a)[0][1] === true && b.gale === 0 && gl(b).length === 0 && d.gale === 0, [a.gale, b.gale, d.gale]);
        const g1 = await cycle({ got: { complete: true }, okAgo: 0, galeThrows: true });
        ok('강풍 쓰기가 던져도 특보 계산·푸시·「됨」 보고는 그대로 간다 · 강풍은 「안 됨」으로 기록', g1.status === 1 && g1.live.length === 1 && g1.journal === 1 && bl(g1).length === 1 && bl(g1)[0][1] === true && gl(g1).length === 1 && gl(g1)[0][1] === false && /강풍 계산 고장/.test(gl(g1)[0][2]), g1);
        const g2 = await cycle({ got: { complete: true }, okAgo: 0, galeResult: { skipped: 'stale' } });
        ok('강풍 쪽이 「낡음」으로 건너뛰면 보고하지 않는다(특보 멈춤 알림이 그 일을 맡는다) · 특보 사슬은 그대로', gl(g2).length === 0 && g2.live.length === 1 && bl(g2)[0][1] === true, g2);
        {   // 실패 보고 자체가 던져도(알림 모듈 고장) 사슬이 살아 있다
            const c2 = { live: 0, rep: 0 };
            const mods2 = { './services/bulletin_watch': { enabled: true, run: async () => ({ complete: true }), listsOkMs: () => Date.now(), bulletins: () => [] },
                './services/bulletin_status': { STALE_MS: 10 * M, run: () => ({ zones: {}, trails: {} }) }, './services/bulletin_live': { tick: async () => { c2.live++; return { groups: [] }; } },
                './services/bulletin_escalation_push': { tick: async () => {} }, './services/bulletin_escalation': { run: () => ({ refs: [], items: {} }) }, './services/bulletin_docs': { sync: async () => {} },
                './services/bulletin_ai_live': { enabled: false }, './services/bulletin_journal': { run: () => {} }, './services/bulletin_admin_decide': { notifyNew: async () => {} },
                './services/gale_risk_feed': { save: () => ({ count: 1, wrote: true }) } };
            const ctx2 = vm.createContext({ require: (p) => mods2[p], log: () => {}, crawlPaused: false, Date, Error, Object, console: { warn() {}, log() {} },
                collectFailAlert: { report: (id) => { if (id === 'gale') throw new Error('알림 모듈 고장'); c2.rep++; } } });
            vm.runInContext(['bulletinGate', 'reportBulletin', 'feedGale', 'runWarningCycle'].map(fnSrc).join('\n') + '\nrunWarningCycle();', ctx2);
            await new Promise((r) => setTimeout(r, 15));
            ok('강풍 보고가 던져도 특보 계산·푸시는 그대로 간다', c2.live === 1 && c2.rep === 1, c2);
        }
        const h = await cycle({ got: { complete: true }, okAgo: 0, paused: true });
        ok('수집 일시정지면 아무것도 돌지 않는다', h.watch + h.status + h.live.length + h.journal + h.reports.length === 0, h);
        // 기록 걸음(2027-01-02 — 종전 MMIS 비교 자리)이 던져도 특보 쪽은 그대로다
        const j1 = await cycle({ got: { complete: true }, okAgo: 0, journalThrows: true });
        ok('기록이 던져도: 특보 계산·푸시·「됨」 보고 그대로(「안 됨」 보고 없음) · 관리자 확인 알림까지 간다 · 로그 한 줄', j1.status === 1 && j1.live.length === 1 && bl(j1).length === 1 && bl(j1)[0][1] === true && j1.notify === 1 && j1.logs.some((l) => /bulletin_journal.*기록 파일을 못 씀/.test(l)), j1);
    }

    console.log('C. 통보문 관찰기 — 「다 받음」 표시 · 로그인 시간초과');
    {
        let t = T, bad = true, logins = 0;
        const w = createWatch({ post: async (p, f) => { if (bad && f.stnId === '184') throw new Error('HTTP 503'); return []; }, login: async () => { logins++; }, now: () => t, dir: dir(), sleep: async () => {}, gapMs: 0 });
        const r1 = await w.run(); bad = false; t += M; const r2 = await w.run();
        ok('관서 하나라도 못 받으면 「다 받음」이 아니고 까닭이 남는다 · 다음 회차에 다 받으면 「다 받음」', r1.complete === false && r1.lastError === 'HTTP 503' && r2.complete === true, [r1, r2]);
        let gate; const w2 = createWatch({ post: async () => { await new Promise((r) => { gate = r; }); throw new Error('x'); }, login: async () => {}, now: () => T, dir: dir(), sleep: async () => {}, gapMs: 0 });
        w2.run(); await new Promise((r) => setTimeout(r, 5));
        const s = await w2.run();
        ok('도는 중에 또 부르면 skipped', s.skipped === true && !!gate, s);
        let n = 0; t = T;
        const w3 = createWatch({ post: async () => [], login: async () => { if (++n <= 2) throw new Error('timeout'); }, now: () => t, dir: dir(), sleep: async () => {}, gapMs: 0 });
        await w3.run(); t += M; const r3 = await w3.run();
        ok('로그인이 시간초과면 30분 쉬지 않고 다음 분에 다시 받는다', r3.complete === true && n === 3, [n, r3]);
        const tries = async (msg, times) => { let k = 0, clock = T; const told = []; const x = createWatch({ post: async () => [], login: async () => { if (k++ < times) throw new Error(msg); }, now: () => clock, dir: dir(), sleep: async () => {}, gapMs: 0, onLogin: (q) => told.push(q.ok) }); await x.run(); clock += M; await x.run(); return [k, told]; };
        const n1 = await tries('timeout', 1), n2 = await tries('timeout', 2), n3 = await tries('로그인 거부(statecode=null)', 99);
        ok('시간초과 한 번은 알리지 않고 다시 한다 · 두 번 잇달면 알린다', n1[1].join() === 'true' && n2[1].join() === 'false,true', [n1, n2]);
        ok('거부는 코드가 없어도 30분 쉰다(계정 잠김 방지) · 바로 알린다', n3[0] === 1 && n3[1].join() === 'false', n3);
        let bad2 = false; t = T; const w4 = createWatch({ post: async (p, f) => { if (/List/.test(p)) return f.stnId === '184' && f.rpt === '6' ? [{ code: 'C1', value: '풍랑주의보 발표' }] : []; if (bad2) throw new Error('HTTP 503'); return { result: null }; }, login: async () => {}, now: () => t, dir: dir(), sleep: async () => {}, gapMs: 0 });
        await w4.run(); bad2 = true; t += M; const r4 = await w4.run();
        ok('이미 본 통보문 본문을 못 받은 회차도 까닭이 남는다', r4.complete === false && /C1.*HTTP 503/.test(r4.lastError), r4);
        const grp = require('../services/admin_push').adminGroupFor || null;
        ok('관리자 앱 묶음: 특보 멈춤은 「특보·급함」', grp ? grp({ kind: 'collect_fail', item: 'bulletinLive', phase: 'fail' }).urgent === true : /WARN_ITEMS = new Set\(\[[^\]]*'bulletinLive'/.test(read('local_server/services/admin_push.js')));
    }

    console.log('D. 기상청 응답이 도중에 끊기거나 끝나지 않아도 요청은 끝난다');
    {
        const src = read('local_server/services/bulletin_watch.js'), body = src.slice(src.indexOf('function req(method'), src.indexOf('async function realLogin'));
        const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Length': 1000 }); r.write('abc'); if (q.url === '/cut') setTimeout(() => r.destroy(), 30); else { const i = setInterval(() => r.write('.'), 20); r.on('close', () => clearInterval(i)); } });
        await new Promise((r) => srv.listen(0, '127.0.0.1', r));
        const https = { request: (o, cb) => http.request(Object.assign({}, o, { host: '127.0.0.1', port: srv.address().port }), cb) };
        const req = new Function('https', 'HOST', 'S', 'REQ_MS', body + '\nreturn req;')(https, 'x', { cookies: {}, csrf: '' }, 200);
        const end = (p) => Promise.race([req('GET', p).then(() => '받음', (e) => e.message), new Promise((r) => setTimeout(() => r('안 끝남'), 1500))]);
        const [cut, drip] = await Promise.all([end('/cut'), end('/drip')]);
        ok('응답 도중 끊기면 오류로 끝난다', cut !== '안 끝남' && cut !== '받음', cut);
        ok('조금씩만 오는 응답도 전체 시간이 지나면 끝난다', drip === 'timeout', drip);
        srv.closeAllConnections && srv.closeAllConnections(); srv.close();
    }

    console.log('E. 앱에 보이는 안내 띠');
    {
        const L = createLive({ file: path.join(dir(), 's.json'), source: { isBulletin: () => true, get: () => ({}) }, status: { STALE_MS: 10 * M, toTree: () => ({}) }, watch: { bulletins: () => [] }, ai: { enabled: false },
            push: { diffToGroups: () => ({ groups: [], skipped: [] }) }, send: async () => true, writeTrees() {}, dispatch: async () => {}, now: () => T, log() {} });
        await L.tick({ updatedAt: new Date(T).toISOString(), listsOkMs: T, zones: {}, current: {} });
        ok('마지막 계산에서 10분이 되면 늦어짐(종전 19분) + 기준 시각', !L.delay(T + 9 * M).delayed && L.delay(T + 10 * M).delayed && L.delay(T + 10 * M).okMs === T);
        const els = {}, calls = { refresh: 0, render: 0, timers: [] };
        for (const id of ['warning-delay-main', 'warning-delay-map']) { const span = { textContent: '' }; els[id] = { hidden: true, span, querySelector: () => span }; }
        const win = { checkBlockStatus() {}, refreshAlertData: async () => { calls.refresh++; }, renderApp: () => { calls.render++; } };
        vm.runInNewContext(read('client/js/forecast/alerts/warning_delay.js'), { window: win, document: { getElementById: (id) => els[id] }, setTimeout: (f, ms) => { calls.timers.push(ms); return 1; }, clearTimeout() {}, Date });
        const W = win.WarningDelay;
        ok('글: 오늘이면 시각만 · 다른 날이면 날짜도 · 모르면 시각 없이', W.textOf(T, T + 20 * M).startsWith('09:00 기준 · 특보 확인이 늦어지고') && W.textOf(T, T + 24 * 60 * M).startsWith('11월 23일 09:00 기준') && W.textOf(null, T).startsWith('특보 확인이'));
        W.apply({ delayed: false }); await 0;
        ok('평소에는 띠가 없고 특보를 다시 받지도 않는다', els['warning-delay-main'].hidden && calls.refresh === 0);
        W.apply({ delayed: true, okMs: T });
        ok('늦어지면 메인·지도 두 곳에 띠 · 1분 뒤 다시 묻는다', Object.values(els).every((e) => !e.hidden && /기준/.test(e.span.textContent)) && calls.timers.join() === '60000', calls);
        W.apply(null);
        ok('답에 값이 없으면 지금 모습 그대로', !els['warning-delay-main'].hidden);
        W.apply({ delayed: false }); await new Promise((r) => setTimeout(r, 5));
        ok('풀리면 띠를 걷고 특보를 새로 받아 다시 그린다', Object.values(els).every((e) => e.hidden) && calls.refresh === 1 && calls.render === 1, calls);
        const html = read('client/index2.html');
        ok('화면: 띠 자리 둘 · 점검 상태 확인에서 부른다', /id="warning-delay-main"/.test(html) && /id="warning-delay-map"/.test(html) && /WarningDelay\.apply\(data\.warningDelay\)/.test(html) && /window\.checkBlockStatus = checkBlockStatus/.test(html));
    }

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
