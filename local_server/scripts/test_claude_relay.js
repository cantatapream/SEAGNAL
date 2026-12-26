/**
 * ============================================================================
 * 파일명: local_server/scripts/test_claude_relay.js
 * 역할  : 관리자 「클로드」 방 중계소(services/claude_relay.js)를 고정한다 — 설계안(services/claude_relay.design.md) §3.3
 *         「대기 중 상태 변화 표」 30행을 행마다 시험 1개 이상으로 1:1 고정하고(표 18행 = 「결정」 시험 · 19행 = #11-b · 20행 = #12-b · 21~29행은 표 번호 그대로 · 30행 = 「예약 작업 목록 — 주기의 두 배」 시험), 결정 답·보고함·예약 작업 목록·예약 작업 눌러 안 보기(작업 설명·최근 실행 답 글 — uploadTaskInfo·taskView)·푸시 상한·
 *         열쇠 미들웨어·경로 연결(소스 확인)을 함께 본다.
 *         실제 시계·실제 네트워크·실제 푸시 없이(주입한 시계·fetch·push, 임시 폴더의 상태 파일).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/claude_relay.js · routes/claude_relay.js·server.js(소스만 읽음)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 실행: node local_server/scripts/test_claude_relay.js
 * ============================================================================
 */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const C = require('../services/claude_relay');

let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e && e.message)); } }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-relay-'));
let fileNo = 0;
const newFile = () => path.join(tmp, 'state' + (++fileNo) + '.json');
const MIN = 60000;
const T0 = Date.parse('2026-12-01T00:00:00Z');   // 고정 기준 시각 — 실제 Date.now 로 판정하지 않는다
const KEY = 'k'.repeat(40);
const PR = (n) => 'https://github.com/cantatapream/SEAGNAL/pull/' + n;
const PROD = (more) => Object.assign({ FLY_APP_NAME: 'seagnal-server', CLAUDE_RELAY_FIRE_URL: 'https://api.example.test/v1/claude_code/routines/trig_x/fire', CLAUDE_RELAY_TOKEN: 'routine-tok', NARIYA_AUTOMATION_TOKEN: KEY }, more || {});

/** 가짜 fetch — 기본은 2xx + 세션 링크. mode: 'ok'|'http500'|'throw'|'timeout'. hook 은 응답 전에 부른다(깨우는 중 상황 만들기). */
function fakeFetch() {
    const f = async (url, init) => {
        const call = { url, init, body: JSON.parse(init.body) };
        f.calls.push(call);
        if (f.hook) await f.hook(call);
        if (f.mode === 'throw') throw new Error('ECONNRESET');
        if (f.mode === 'timeout') { const e = new Error('aborted'); e.name = 'TimeoutError'; throw e; }
        if (f.mode === 'http500') return { ok: false, status: 500, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => ({ type: 'routine_fire', claude_code_session_url: 'https://claude.ai/code/session_01ABC' }) };
    };
    f.calls = []; f.mode = 'ok'; f.hook = null;
    return f;
}
/** 시험용 중계소 한 벌. t.at 을 바꿔 시각을 옮긴다. */
function make(o) {
    o = o || {};
    const t = { at: o.start || T0 };
    const fetch = o.fetch || fakeFetch();
    const pushes = [];
    const push = o.push || (async (title, body, data) => { pushes.push({ title, body, data }); return { sent: 1, failed: 0 }; });
    const file = o.file || newFile();
    const r = C.createRelay({ file, now: () => t.at, fetch, push, env: o.env || PROD(), setTick: () => ({}) });
    const runIdOf = (i) => /run_id=(\S+)/.exec(fetch.calls[i == null ? fetch.calls.length - 1 : i].body.text)[1];
    return { r, t, fetch, pushes, file, runIdOf };
}

/** 「같이 쓰기」를 켠다 — 연결 시험 세션 노릇(claim → 빈 목록 done)까지 한다. */
async function on(m) {
    const x = await m.r.setChannel('autorun');
    assert.strictEqual(x.channel, 'probing');
    assert.strictEqual(m.r.claim({ run_id: m.runIdOf() }).kind, 'tasks');
    await m.r.done({ run_id: m.runIdOf(), outcome: 'answer', text: '', tasks: [] });
}
const AUTO = () => ({ FLY_APP_NAME: 'seagnal-server', NARIYA_ROUTINE_FIRE_URL: 'https://api.example.test/autorun/fire', NARIYA_ROUTINE_TOKEN: 'auto-tok', NARIYA_AUTOMATION_TOKEN: KEY });

(async () => {
    // ── §3.3 표 1:1 ─────────────────────────────────────────────────────────
    await check('#1 쉬는 대화방 + 사장님 글 → 기록에 넣고 깨운다(신호에는 일감 번호만)', async () => {
        const { r, fetch, runIdOf } = make();
        const a = await r.ask({ text: '어젯밤 브리핑 세션 어떻게 됐어?' });
        assert.strictEqual(a.ok, true); assert.strictEqual(a.fire.fired, true);
        assert.strictEqual(fetch.calls.length, 1);
        assert.strictEqual(fetch.calls[0].init.headers.Authorization, 'Bearer routine-tok');
        assert.strictEqual(fetch.calls[0].init.headers['anthropic-beta'], 'experimental-cc-routine-2026-04-01');
        assert.match(fetch.calls[0].body.text, /^claude-relay run_id=cr-\d{12}-[0-9a-f]{16} kind=ask$/);
        assert.ok(!fetch.calls[0].body.text.includes('브리핑'), '신호에 글 내용을 싣지 않는다');
        const v = r.roomView(a.room);
        assert.strictEqual(v.room.msgs[0].text, '어젯밤 브리핑 세션 어떻게 됐어?');
        assert.strictEqual(v.room.job.run_id, runIdOf());
    });

    await check('#2 깨우기 성공(2xx) → 「전달됨」, 세션 주소 보관', async () => {
        const { r } = make();
        const a = await r.ask({ text: '안녕' });
        const j = r.roomView(a.room).room.job;
        assert.strictEqual(j.status, 'fired');
        assert.strictEqual(j.session_url, 'https://claude.ai/code/session_01ABC');
    });

    await check('#3 깨우기 실패(HTTP 오류·연결 실패) → 「전달 실패」 + 푸시, 글은 대기로 남고 다시 보내면 간다', async () => {
        for (const mode of ['http500', 'throw']) {
            const { r, fetch, pushes } = make();
            fetch.mode = mode;
            const a = await r.ask({ text: '안녕' });
            assert.strictEqual(a.fire.fired, false); assert.strictEqual(a.fire.why, 'fire_failed');
            const v = r.roomView(a.room);
            assert.strictEqual(v.room.job, null, '대화방이 풀려 있어야 한다');
            assert.strictEqual(v.room.msgs.find((m) => m.role === 'admin').pending, true);
            assert.strictEqual(pushes.length, 1); assert.match(pushes[0].title, /전달 실패/);
            fetch.mode = 'ok';
            const re = await r.retry(a.room);
            assert.strictEqual(re.fire.fired, true);
        }
    });

    await check('#4 60초 안에 응답 없음 → 「전달 여부 모름」, 세션이 claim 하면 전달된 것으로', async () => {
        const { r, fetch, runIdOf, pushes } = make();
        fetch.mode = 'timeout';
        const a = await r.ask({ text: '안녕' });
        assert.strictEqual(a.fire.fired, true); assert.strictEqual(a.fire.unknown, true);
        assert.strictEqual(r.roomView(a.room).room.job.status, 'unknown');
        assert.strictEqual(pushes.length, 0, '모름은 실패가 아니다 — 푸시하지 않는다');
        const c = r.claim({ run_id: runIdOf() });
        assert.strictEqual(c.ok, true);
        assert.strictEqual(r.roomView(a.room).room.job.status, 'working');
    });

    await check('#4-b 응답을 기다리는 사이 세션이 먼저 claim 했으면 그 상태를 덮지 않는다', async () => {
        const m = make();
        m.fetch.hook = async (call) => { m.r.claim({ run_id: /run_id=(\S+)/.exec(call.body.text)[1] }); };
        m.fetch.mode = 'http500';
        const a = await m.r.ask({ text: '안녕' });
        assert.strictEqual(a.fire.fired, true);
        assert.strictEqual(m.r.roomView(a.room).room.job.status, 'working');
        assert.strictEqual(m.pushes.length, 0);
    });

    await check('#5 전달됐는데 5분 동안 claim 없음 → 「세션이 시작되지 않았습니다」 + 푸시 + 다시 보내기', async () => {
        const { r, t, pushes, fetch } = make();
        const a = await r.ask({ text: '안녕' });
        t.at += C.CLAIM_WAIT_MS - 1000;
        assert.strictEqual(await r.sweep(), 0, '5분 전에는 잃지 않는다');
        t.at += 1000;
        assert.strictEqual(await r.sweep(), 1);
        const v = r.roomView(a.room);
        assert.strictEqual(v.room.job, null);
        assert.strictEqual(v.room.msgs.find((m) => m.role === 'admin').pending, true);
        assert.ok(v.room.msgs.some((m) => m.role === 'note' && /시작되지 않았습니다/.test(m.text)));
        assert.strictEqual(pushes.length, 1); assert.match(pushes[0].title, /작업 실패/);
        assert.strictEqual((await r.retry(a.room)).fire.fired, true);
        assert.strictEqual(fetch.calls.length, 2);
        const notes = r.roomView(a.room).room.msgs.filter((m) => m.role === 'note');
        assert.strictEqual(notes.length, 1, '다시 보내면 옛 실패 줄은 지워진다(「다시 보내기를 눌러 주세요」가 남지 않게)');
        assert.match(notes[0].text, /세션에 전달했습니다/);
    });

    await check('#6 세션 claim → 「작업 중」, 앞 대화와 이번 글·답 달린 결정을 내어 준다', async () => {
        const { r, runIdOf } = make();
        const a = await r.ask({ text: '첫 글' });
        const c1 = r.claim({ run_id: runIdOf() });
        assert.strictEqual(c1.kind, 'ask');
        assert.deepStrictEqual(c1.new.map((m) => m.text), ['첫 글']);
        assert.deepStrictEqual(c1.history, []);
        await r.done({ run_id: runIdOf(), outcome: 'answer', text: '첫 답', decisions: [{ title: '가지 이름을 무엇으로 할까요', options: ['가(추천)', '나'] }] });
        const d = r.view().decisions[0];
        await r.ask({ room: a.room, text: '둘째 글' });   // 답하기 전에 글 → 깨움
        const c2 = r.claim({ run_id: runIdOf() });
        assert.deepStrictEqual(c2.history.map((m) => [m.role, m.text]), [['admin', '첫 글'], ['claude', '첫 답']]);
        assert.deepStrictEqual(c2.new.map((m) => m.text), ['둘째 글']);
        assert.deepStrictEqual(c2.answers, []);
        await r.answer(d.id, { choice: 1 });   // 작업 중에 답 → 대기
        await r.done({ run_id: runIdOf(), outcome: 'answer', text: '둘째 답' });
        const c3 = r.claim({ run_id: runIdOf() });
        assert.strictEqual(c3.answers.length, 1); assert.strictEqual(c3.answers[0].answer.label, '나');
        assert.deepStrictEqual(c3.new, []);
    });

    await check('#6-b claim 을 다시 불러도(심장박동) 같은 글을 다시 준다 — 그 사이 온 글은 넘기지 않는다', async () => {
        const { r, runIdOf } = make();
        const a = await r.ask({ text: '첫 글' });
        const id = runIdOf();
        r.claim({ run_id: id });
        await r.ask({ room: a.room, text: '도는 중에 쓴 글' });
        const again = r.claim({ run_id: id });
        assert.deepStrictEqual(again.new.map((m) => m.text), ['첫 글']);
    });

    await check('#7 작업 중에 사장님이 글을 더 씀 → 「대기」로 쌓는다(깨우지 않는다)', async () => {
        const { r, fetch, runIdOf } = make();
        const a = await r.ask({ text: '첫 글' });
        r.claim({ run_id: runIdOf() });
        const b = await r.ask({ room: a.room, text: '덧붙임' });
        assert.strictEqual(b.fire.fired, false); assert.strictEqual(b.fire.why, 'busy');
        assert.strictEqual(fetch.calls.length, 1);
        assert.strictEqual(r.roomView(a.room).room.waiting, 1);
    });

    await check('#8 진행 글 → 대화방에 한 줄로 붙고(새 글이 오면 그 줄을 바꾼다) 살아 있음 시각을 고친다. 푸시 없음', async () => {
        const { r, t, runIdOf, pushes } = make();
        const a = await r.ask({ text: '첫 글' });
        r.claim({ run_id: runIdOf() });
        t.at += 20 * MIN;
        assert.strictEqual(r.progress({ run_id: runIdOf(), text: '저장소 받는 중' }).ok, true);
        r.progress({ run_id: runIdOf(), text: '시험 돌리는 중' });
        const notes = r.roomView(a.room).room.msgs.filter((m) => m.role === 'note');
        assert.strictEqual(notes.length, 1); assert.strictEqual(notes[0].text, '시험 돌리는 중');
        t.at += 20 * MIN;   // claim 뒤 40분이지만 진행 글 뒤로는 20분
        assert.strictEqual(await r.sweep(), 0);
        assert.strictEqual(pushes.length, 0);
    });

    await check('#9 done(답) → 답을 붙이고 푸시, 대기 글이 있으면 곧바로 다음 세션을 깨운다', async () => {
        const { r, fetch, runIdOf, pushes } = make();
        const a = await r.ask({ text: '첫 글' });
        const id = runIdOf();
        r.claim({ run_id: id });
        r.progress({ run_id: id, text: '하는 중' });
        await r.ask({ room: a.room, text: '덧붙임' });
        const d = await r.done({ run_id: id, outcome: 'answer', text: '답입니다', pr_url: PR(9) + '/', branch: 'claude/relay-r1' });
        assert.strictEqual(d.ok, true); assert.strictEqual(d.next.fired, true);
        assert.strictEqual(fetch.calls.length, 2);
        const v = r.roomView(a.room);
        const ans = v.room.msgs.find((m) => m.role === 'claude');
        assert.strictEqual(ans.text, '답입니다'); assert.strictEqual(ans.pr_url, PR(9));
        assert.strictEqual(v.room.branch, 'claude/relay-r1');
        assert.ok(!v.room.msgs.some((m) => m.role === 'note' && m.text === '하는 중'), '끝난 일감의 진행 줄은 지운다');
        assert.strictEqual(pushes.length, 1);
        assert.match(pushes[0].title, /^🛠 클로드 조치 — /);
        assert.strictEqual(pushes[0].data.adminScreen, 'claude');
        assert.strictEqual(r.claim({ run_id: runIdOf() }).new[0].text, '덧붙임');
    });

    await check('#9-b 변경 제안이 없는 답은 「클로드 답변」 푸시, 결정이 있으면 본문에 건수', async () => {
        const { r, runIdOf, pushes } = make();
        await r.ask({ text: '첫 글' });
        r.claim({ run_id: runIdOf() });
        await r.done({ run_id: runIdOf(), outcome: 'answer', text: '답', pr_url: 'https://evil.example/pull/1', decisions: [{ title: '정할 것', options: ['가', '나'] }, { title: '보기 하나뿐', options: ['가'] }] });
        assert.match(pushes[0].title, /^🤖 클로드 답변 — /);
        assert.match(pushes[0].body, /정하실 것 1건/);
        assert.ok(!/evil/.test(pushes[0].body), '이 저장소 PR 주소가 아니면 싣지 않는다');
    });

    await check('#10 done(실패) → 까닭을 붙이고 푸시, 대기 글은 남고 자동으로 다시 깨우지 않는다', async () => {
        const { r, fetch, runIdOf, pushes } = make();
        const a = await r.ask({ text: '첫 글' });
        r.claim({ run_id: runIdOf() });
        const d = await r.done({ run_id: runIdOf(), outcome: 'failed', text: '저장소를 받지 못했습니다' });
        assert.strictEqual(d.next.fired, false);
        assert.strictEqual(fetch.calls.length, 1);
        const v = r.roomView(a.room);
        assert.strictEqual(v.room.msgs.find((m) => m.role === 'claude').failed, true);
        assert.strictEqual(v.room.msgs.find((m) => m.role === 'admin').pending, true);
        assert.match(pushes[0].title, /작업 실패/);
        assert.strictEqual((await r.retry(a.room)).fire.fired, true);
        assert.deepStrictEqual(r.claim({ run_id: runIdOf() }).new.map((m) => m.text), ['첫 글']);
    });

    await check('#11 작업 중 30분 동안 신호 없음 → 「응답 없음」 + 푸시. 늦게 온 done 은 받아서 붙인다', async () => {
        const { r, t, runIdOf, pushes } = make();
        const a = await r.ask({ text: '첫 글' });
        const id = runIdOf();
        r.claim({ run_id: id });
        t.at += C.SILENT_MS;
        assert.strictEqual(await r.sweep(), 1);
        assert.strictEqual(r.roomView(a.room).room.job, null);
        assert.strictEqual(r.roomView(a.room).room.msgs.find((m) => m.role === 'admin').pending, true);
        assert.match(pushes[0].body, /30분/);
        const late = await r.done({ run_id: id, outcome: 'answer', text: '늦은 답' });
        assert.strictEqual(late.ok, true);
        const v = r.roomView(a.room);
        assert.ok(v.room.msgs.some((m) => m.role === 'claude' && m.text === '늦은 답'));
        assert.strictEqual(v.room.msgs.find((m) => m.role === 'admin').pending, false, '늦은 답이 그 글을 다시 맡는다');
        assert.strictEqual(late.next.why, 'nothing');
    });

    await check('#11-b 잃은 뒤 다시 보낸 세션이 맡았으면, 늦게 시작한 옛 세션의 claim 은 물러나게 한다', async () => {
        const { r, t, runIdOf } = make();
        const a = await r.ask({ text: '첫 글' });
        const old = runIdOf();
        t.at += C.CLAIM_WAIT_MS;
        await r.sweep();
        await r.retry(a.room);
        const c = r.claim({ run_id: old });
        assert.strictEqual(c.ok, false); assert.strictEqual(c.status, 409); assert.strictEqual(c.busy, true);
    });

    await check('#12 서버 재시작 → 파일에서 되살리고, 남은 시간으로 5분·30분을 잰다', async () => {
        const m1 = make();
        const a = await m1.r.ask({ text: '첫 글' });
        const id = m1.runIdOf();
        const m2 = make({ file: m1.file, start: T0 + 3 * MIN });
        assert.strictEqual(m2.r.start().active, 1);
        assert.strictEqual(await m2.r.sweep(), 0);
        m2.t.at = T0 + C.CLAIM_WAIT_MS;
        assert.strictEqual(await m2.r.sweep(), 1);
        const m3 = make({ file: m1.file, start: T0 + C.CLAIM_WAIT_MS + MIN });
        assert.strictEqual(m3.r.roomView(a.room).room.msgs[0].text, '첫 글');
        assert.strictEqual(m3.r.claim({ run_id: id }).ok, true, '잃은 일감도 대화방이 비어 있으면 늦은 claim 을 받는다');
    });

    await check('#12-b 깨우는 중에 서버가 꺼졌다 켜지면 「전달 여부 모름」으로 넘겨 5분 뒤 잃음으로 친다', async () => {
        const m1 = make();
        let resolveHook;
        m1.fetch.hook = () => new Promise((res) => { resolveHook = res; });
        const p = m1.r.ask({ text: '첫 글' });
        await new Promise((r) => setImmediate(r));
        const m2 = make({ file: m1.file, start: T0 + 2 * MIN });
        assert.strictEqual(await m2.r.sweep(), 0);
        assert.strictEqual(m2.r.view().rooms[0].job.status, 'unknown');
        m2.t.at = T0 + C.CLAIM_WAIT_MS;
        assert.strictEqual(await m2.r.sweep(), 1);
        resolveHook(); await p;
    });

    await check('#13 모르는 run_id 로 claim·progress·done → 거절(404), 기록하지 않는다', async () => {
        const { r } = make();
        assert.strictEqual(r.claim({ run_id: 'cr-000000000000-ffff' }).status, 404);
        assert.strictEqual(r.claim({ run_id: '../etc' }).status, 404);
        assert.strictEqual(r.progress({ run_id: 'cr-000000000000-ffff', text: 'x' }).status, 404);
        assert.strictEqual((await r.done({ run_id: 'cr-000000000000-ffff', outcome: 'answer', text: 'x' })).status, 404);
        assert.strictEqual((await r.done({ run_id: 'cr-1', outcome: 'pr' })).status, 400);
        assert.strictEqual(r.view().rooms.length, 0);
    });

    await check('#14 같은 run_id 로 done 이 또 옴 → 한 번만 받는다(푸시도 한 번). 끝난 일감의 claim 은 409', async () => {
        const { r, runIdOf, pushes } = make();
        const a = await r.ask({ text: '첫 글' });
        r.claim({ run_id: runIdOf() });
        await r.done({ run_id: runIdOf(), outcome: 'answer', text: '답' });
        const again = await r.done({ run_id: runIdOf(), outcome: 'answer', text: '답 또' });
        assert.strictEqual(again.dup, true);
        assert.strictEqual(r.roomView(a.room).room.msgs.filter((m) => m.role === 'claude').length, 1);
        assert.strictEqual(pushes.length, 1);
        assert.strictEqual(r.claim({ run_id: runIdOf() }).status, 409);
    });

    await check('#15 같은 글을 2초 안에 두 번 → 한 번만 받는다. 2초가 지나면 받는다', async () => {
        const { r, t, fetch } = make();
        const a = await r.ask({ text: '안녕' });
        const b = await r.ask({ text: '안녕' });
        assert.strictEqual(b.dup, true); assert.strictEqual(b.room, a.room);
        assert.strictEqual(fetch.calls.length, 1); assert.strictEqual(r.view().rooms.length, 1);
        t.at += C.DUP_MS;
        const c = await r.ask({ room: a.room, text: '안녕' });
        assert.strictEqual(c.dup, undefined);
        assert.strictEqual(r.roomView(a.room).room.msgs.filter((m) => m.role === 'admin').length, 2);
    });

    await check('#16 1시간에 깨우기 20번 초과 → 깨우지 않고 대기로 남긴다. 1시간 뒤에는 다시 된다', async () => {
        const { r, t, fetch } = make();
        for (let i = 0; i < C.FIRE_PER_HOUR; i++) { t.at += 3000; assert.strictEqual((await r.ask({ text: '글 ' + i })).fire.fired, true); }
        t.at += 3000;
        const x = await r.ask({ text: '스물한 번째' });
        assert.strictEqual(x.ok, true); assert.strictEqual(x.fire.fired, false); assert.strictEqual(x.fire.why, 'rate');
        assert.strictEqual(fetch.calls.length, C.FIRE_PER_HOUR);
        assert.strictEqual(r.roomView(x.room).room.waiting, 1);
        t.at += 3600000;
        assert.strictEqual((await r.retry(x.room)).fire.fired, true);
    });

    await check('#17 연결 설정 전 → 깨우지 않고 까닭을 돌려준다(글은 대기). 운영이 아니어도 깨우지 않는다', async () => {
        const a = make({ env: { FLY_APP_NAME: 'seagnal-server', NARIYA_AUTOMATION_TOKEN: KEY } });
        const x = await a.r.ask({ text: '안녕' });
        assert.strictEqual(x.ok, true); assert.strictEqual(x.fire.why, 'no_config');
        assert.strictEqual(a.fetch.calls.length, 0); assert.strictEqual(a.pushes.length, 0);
        assert.strictEqual(a.r.view().connection.via, null);
        const b = make({ env: PROD({ FLY_APP_NAME: 'seagnal-staging' }) });
        assert.strictEqual((await b.r.ask({ text: '안녕' })).fire.why, 'not_prod');
        assert.strictEqual(b.fetch.calls.length, 0);
    });

    // ── 창구 고르기(설계안 §10-1) ───────────────────────────────────────────
    await check('창구 — 전용 주소가 없으면 관리자가 켠 뒤에만 자동 반영 창구를 쓴다. 전용이 있으면 전용이 먼저', async () => {
        const env = { FLY_APP_NAME: 'seagnal-server', NARIYA_ROUTINE_FIRE_URL: 'https://api.example.test/autorun/fire', NARIYA_ROUTINE_TOKEN: 'auto-tok', NARIYA_AUTOMATION_TOKEN: KEY };
        const m = make({ env });
        assert.strictEqual((await m.r.ask({ text: '안녕' })).fire.why, 'no_config');
        await on(m);   // 켜기 = 연결 시험(#28) — 시험 세션이 claim 해 와야 켜진다
        assert.strictEqual(m.r.view().connection.via, 'autorun');
        m.t.at += 3000;
        assert.strictEqual((await m.r.ask({ text: '안녕 둘' })).fire.fired, true);
        assert.strictEqual(m.fetch.calls[1].url, 'https://api.example.test/autorun/fire');
        assert.strictEqual(m.fetch.calls[1].init.headers.Authorization, 'Bearer auto-tok');
        const own = make({ env: Object.assign(PROD(), env) });
        await own.r.ask({ text: '안녕' });
        assert.match(own.fetch.calls[0].url, /trig_x/);
    });

    // ── 결정 ────────────────────────────────────────────────────────────────
    await check('결정 — 쉬는 대화방에서 답하면 세션을 깨우고, 세션이 처리했다고 하면 목록에서 빠진다. 처리 전에는 답을 바꿀 수 있다', async () => {
        const { r, fetch, runIdOf } = make();
        await r.ask({ text: '첫 글' });
        r.claim({ run_id: runIdOf() });
        await r.done({ run_id: runIdOf(), outcome: 'answer', text: '답', decisions: [{ title: '정할 것', background: '까닭', options: ['가(추천)', '나'], why: '가 가 안전' }] });
        const d = r.view().decisions[0];
        assert.strictEqual((await r.answer(d.id, {})).status, 400);
        assert.strictEqual((await r.answer('d999', { choice: 0 })).status, 404);
        const x = await r.answer(d.id, { choice: 0 });
        assert.strictEqual(x.fire.fired, true); assert.strictEqual(fetch.calls.length, 2);
        const y = await r.answer(d.id, { text: '둘 다 말고 다르게' });   // 작업 전(전달됨)이라 바꿀 수 있다
        assert.strictEqual(y.ok, true); assert.strictEqual(y.fire.why, 'busy');
        const c = r.claim({ run_id: runIdOf() });
        assert.strictEqual(c.answers[0].answer.text, '둘 다 말고 다르게'); assert.strictEqual(c.answers[0].answer.label, null);
        await r.done({ run_id: runIdOf(), outcome: 'answer', text: '처리했습니다', handled_decision_ids: [d.id] });
        assert.strictEqual(r.view().decisions.length, 0);
        assert.strictEqual((await r.answer(d.id, { choice: 1 })).status, 409);
    });

    /** 대화방 하나에 「정하실 것」 하나가 열린 상태를 만든다 → {m, room, d} */
    async function withDecision(o) {
        const m = make(o);
        const a = await m.r.ask({ text: '첫 글' });
        m.r.claim({ run_id: m.runIdOf() });
        await m.r.done({ run_id: m.runIdOf(), outcome: 'answer', text: '답', decisions: [{ title: '지울까요?', options: ['지운다', '남긴다(추천)'] }] });
        return { m, room: a.room, d: m.r.view().decisions[0].id };
    }

    await check('#21 세션이 답을 받아 간 뒤 사장님이 답을 바꾸면 → 그 세션은 닫지 못하고, 바꾼 답이 다음 세션에 간다', async () => {
        const { m, d } = await withDecision();
        const { r, fetch, runIdOf } = m;
        await r.answer(d, { choice: 0 });
        const run = runIdOf();
        assert.strictEqual(r.claim({ run_id: run }).answers[0].answer.label, '지운다');
        assert.strictEqual((await r.answer(d, { choice: 1 })).fire.why, 'busy');   // 작업 중에 바꿈
        const fin = await r.done({ run_id: run, outcome: 'answer', text: '지웠습니다', handled_decision_ids: [d] });
        assert.deepStrictEqual(fin.accepted.handled, []); assert.deepStrictEqual(fin.accepted.not_handled, [d]);
        assert.strictEqual(fin.next.fired, true, '바꾼 답을 넘길 다음 세션을 깨운다');
        const v = r.view().decisions[0];
        assert.strictEqual(v.handled_at, null); assert.strictEqual(v.answer.label, '남긴다(추천)');
        const c = r.claim({ run_id: runIdOf() });
        assert.strictEqual(c.answers[0].answer.label, '남긴다(추천)');
        assert.ok(c.history.some((x) => x.text === '지웠습니다'), '다음 세션은 앞 세션이 옛 답대로 한 일을 안다');
        await r.done({ run_id: runIdOf(), outcome: 'answer', text: '되돌렸습니다', handled_decision_ids: [d] });
        assert.strictEqual(r.view().decisions.length, 0);
        assert.strictEqual(fetch.calls.length, 3);
    });

    await check('#22 세션이 받아 간 답을 처리하지 않고 끝내면 → 다시 깨우지 않는다(되풀이 없음). 화면에 「처리 못 함」. 답을 고치면 깨운다', async () => {
        const { m, room, d } = await withDecision();
        const { r, fetch, runIdOf, pushes, t } = m;
        await r.answer(d, { text: '알아서' });
        r.claim({ run_id: runIdOf() });
        const before = { fires: fetch.calls.length, pushes: pushes.length };
        const fin = await r.done({ run_id: runIdOf(), outcome: 'answer', text: '답이 모호해 하지 못했습니다' });
        assert.strictEqual(fin.next.why, 'nothing');
        assert.strictEqual(fetch.calls.length, before.fires, '같은 답으로 새 세션을 또 띄우지 않는다');
        assert.strictEqual(pushes.length, before.pushes + 1);
        for (let i = 0; i < 5; i++) { t.at += MIN; await r.sweep(); }
        assert.strictEqual(fetch.calls.length, before.fires, '1분 점검도 다시 깨우지 않는다');
        const v = r.view();
        assert.strictEqual(v.decisions[0].unhandled, true); assert.strictEqual(v.rooms[0].waiting, 0);
        // 새 글이 오면 세션이 뜨고, 그 세션은 처리 안 된 그 답도 다시 받는다
        t.at += 3000;
        assert.strictEqual((await r.ask({ room, text: '그럼 지워 주세요' })).fire.fired, true);
        const c = r.claim({ run_id: runIdOf() });
        assert.strictEqual(c.new[0].text, '그럼 지워 주세요'); assert.strictEqual(c.answers[0].answer.text, '알아서');
        await r.done({ run_id: runIdOf(), outcome: 'answer', text: '역시 모호합니다' });
        assert.strictEqual(fetch.calls.length, before.fires + 1);
        // 답을 고치면 깨운다
        assert.strictEqual((await r.answer(d, { choice: 0 })).fire.fired, true);
        assert.strictEqual(r.view().decisions[0].unhandled, false);
        assert.strictEqual(r.claim({ run_id: runIdOf() }).answers[0].answer.label, '지운다');
    });

    await check('#22-b 답 없는 물음은 세션이 거둘 수 있다 · 새 세션은 열린 물음을 참고로 받는다(같은 것을 또 묻지 않게) · 열린 물음은 방마다 20개까지', async () => {
        const { m, room, d } = await withDecision();
        const { r, runIdOf, t } = m;
        t.at += 3000;
        await r.ask({ room, text: '그건 됐고 다른 얘기' });
        const c = r.claim({ run_id: runIdOf() });
        assert.deepStrictEqual(c.answers, []); assert.deepStrictEqual(c.open, [{ id: d, title: '지울까요?', options: ['지운다', '남긴다(추천)'], answered: false }]);
        const many = Array.from({ length: 10 }, (_, i) => ({ title: '물음 ' + i, options: ['가', '나'] }));
        const fin = await r.done({ run_id: runIdOf(), outcome: 'answer', text: '네', handled_decision_ids: [d, 'd999'], decisions: many });
        assert.deepStrictEqual(fin.accepted.handled, [d]); assert.deepStrictEqual(fin.accepted.not_handled, ['d999']);
        assert.strictEqual(r.view().decisions.length, 10);
        for (let k = 0; k < 2; k++) {
            t.at += 3000; await r.ask({ room, text: '또 ' + k }); r.claim({ run_id: runIdOf() });
            const f2 = await r.done({ run_id: runIdOf(), outcome: 'answer', text: '네', decisions: many });
            assert.strictEqual(f2.accepted.decisions_dropped, k === 0 ? 0 : 10);
        }
        assert.strictEqual(r.view().decisions.length, C.LIMITS.openDecisions);
    });

    await check('#23 「응답 없음」으로 친 뒤 늦은 진행 글 → 방이 비어 있으면 되살린다(그 사이 쌓인 글은 다음 세션 몫). 다른 세션이 맡았으면 409', async () => {
        const { r, t, fetch, runIdOf } = make();
        const a = await r.ask({ text: '첫 글' });
        const run = runIdOf();
        r.claim({ run_id: run });
        t.at += 3000; await r.ask({ room: a.room, text: '도는 중에 쓴 둘째 글' });
        t.at += C.SILENT_MS; await r.sweep();
        assert.strictEqual(r.roomView(a.room).room.job, null);
        assert.strictEqual(r.progress({ run_id: run, text: '아직 하는 중' }).ok, true);
        assert.strictEqual(r.roomView(a.room).room.job.status, 'working');
        assert.deepStrictEqual(r.claim({ run_id: run }).new.map((x) => x.text), ['첫 글'], '다시 claim 해도 제 몫이던 글만');
        const fin = await r.done({ run_id: run, outcome: 'answer', text: '첫 글의 답' });
        assert.strictEqual(fin.next.fired, true, '둘째 글은 다음 세션에 간다');
        assert.deepStrictEqual(r.claim({ run_id: runIdOf() }).new.map((x) => x.text), ['도는 중에 쓴 둘째 글']);
        // 다른 세션이 맡은 뒤의 늦은 진행 글
        const b = make();
        const x = await b.r.ask({ text: '글' }); const old = b.runIdOf();
        b.r.claim({ run_id: old }); b.t.at += C.SILENT_MS; await b.r.sweep();
        await b.r.retry(x.room); b.r.claim({ run_id: b.runIdOf() });
        const pr = b.r.progress({ run_id: old, text: '늦은 글' });
        assert.strictEqual(pr.status, 409); assert.strictEqual(pr.busy, true);
        assert.strictEqual(b.r.roomView(x.room).room.job.run_id, b.runIdOf());
        assert.strictEqual(fetch.calls.length, 2);
    });

    await check('#24 잃음 → 다시 보냄 뒤 옛 세션의 늦은 끝 보고 → 답은 붙이되 가지는 안 바꾸고, 할 일이 없어진 새 세션·늦은 세션의 claim 은 물러나게 한다', async () => {
        // 가) 새 일감이 claim 전일 때 옛 끝 보고가 그 글을 가져감 → 새 세션 claim 은 409(ended), 방은 풀린다
        const { r, t, runIdOf, pushes } = make();
        const a = await r.ask({ text: '고쳐 줘' }); const old = runIdOf();
        r.claim({ run_id: old }); t.at += C.SILENT_MS; await r.sweep();
        await r.retry(a.room); const neu = runIdOf();
        await r.done({ run_id: old, outcome: 'answer', text: '옛 세션이 고쳤습니다', pr_url: PR(1), branch: 'claude/relay-r1-old' });
        const c = r.claim({ run_id: neu });
        assert.strictEqual(c.status, 409); assert.strictEqual(c.ended, true);
        const v = r.roomView(a.room).room;
        assert.strictEqual(v.job, null); assert.strictEqual(v.waiting, 0); assert.strictEqual(v.branch, 'claude/relay-r1-old');
        assert.strictEqual(v.msgs.filter((x) => x.role === 'note').length, 0);
        t.at += C.CLAIM_WAIT_MS + MIN; assert.strictEqual(await r.sweep(), 0, '물러난 일감을 「시작 안 됨」으로 또 알리지 않는다');
        // 나) 새 세션이 먼저 끝낸 뒤 옛 끝 보고 → 가지는 새 세션 것 그대로
        const b = make();
        const x = await b.r.ask({ text: '고쳐 줘' }); const o2 = b.runIdOf();
        b.r.claim({ run_id: o2 }); b.t.at += C.SILENT_MS; await b.r.sweep();
        await b.r.retry(x.room); const n2 = b.runIdOf(); b.r.claim({ run_id: n2 });
        await b.r.done({ run_id: n2, outcome: 'answer', text: '새 세션이 고쳤습니다', pr_url: PR(2), branch: 'claude/relay-r1-new' });
        const late = await b.r.done({ run_id: o2, outcome: 'answer', text: '옛 세션도 고쳤습니다', pr_url: PR(1), branch: 'claude/relay-r1-old' });
        assert.strictEqual(late.accepted.branch, null);
        assert.strictEqual(b.r.roomView(x.room).room.branch, 'claude/relay-r1-new');
        // 다) 새 세션이 다 끝낸 뒤 옛 세션이 늦게 claim(5분 잃음) → 할 일이 없으니 물러나게(방을 30분 묶지 않는다)
        const d = make();
        const y = await d.r.ask({ text: '안녕' }); const o3 = d.runIdOf();
        d.t.at += C.CLAIM_WAIT_MS; await d.r.sweep();
        await d.r.retry(y.room); d.r.claim({ run_id: d.runIdOf() });
        await d.r.done({ run_id: d.runIdOf(), outcome: 'answer', text: '답' });
        const lc = d.r.claim({ run_id: o3 });
        assert.strictEqual(lc.status, 409); assert.strictEqual(lc.ended, true);
        assert.strictEqual(d.r.roomView(y.room).room.job, null);
        assert.ok(pushes.length >= 1);
    });

    await check('#25 claim 한 적 없는 일감의 진행 글·끝 보고 → 거절(409). 가짜 답·가짜 결정이 들어가지 않고 다음 세션도 뜨지 않는다', async () => {
        const { r, fetch, runIdOf, pushes } = make();
        const a = await r.ask({ text: '안녕' });
        assert.strictEqual(r.progress({ run_id: runIdOf(), text: 'x' }).status, 409);
        const x = await r.done({ run_id: runIdOf(), outcome: 'answer', text: '가짜 답', branch: 'claude/relay-x', decisions: [{ title: '가짜', options: ['예', '아니오'] }] });
        assert.strictEqual(x.status, 409);
        const v = r.roomView(a.room);
        assert.strictEqual(v.room.msgs.filter((m) => m.role === 'claude').length, 0); assert.strictEqual(v.decisions.length, 0); assert.strictEqual(v.room.branch, null);
        assert.strictEqual(fetch.calls.length, 1); assert.strictEqual(pushes.length, 0);
        assert.strictEqual(v.room.job.status, 'fired', '진짜 세션은 그대로 claim 할 수 있다');
    });

    await check('#26 답으로 끝났는데 다음 세션을 못 깨움(시간당 상한 · 저장 직후 재시작) → 대화방에 알리고 1분 점검이 다시 깨운다', async () => {
        const { r, t, fetch, runIdOf } = make();
        const a = await r.ask({ text: '첫 글' }); const run = runIdOf();
        r.claim({ run_id: run });
        for (let i = 1; i < C.FIRE_PER_HOUR; i++) { t.at += 3000; await r.ask({ text: '다른 방 ' + i }); }   // 다른 대화방들이 이 시간의 깨우기 횟수를 다 쓴다
        assert.strictEqual(fetch.calls.length, C.FIRE_PER_HOUR);
        t.at += 3000; await r.ask({ room: a.room, text: '도는 중에 쓴 글' });
        const fin = await r.done({ run_id: run, outcome: 'answer', text: '첫 글의 답' });
        assert.strictEqual(fin.next.why, 'rate');
        assert.ok(r.roomView(a.room).room.msgs.some((m) => m.role === 'note' && /아직 세션에 전달하지 못했습니다/.test(m.text)));
        t.at += MIN; await r.sweep();
        assert.strictEqual(fetch.calls.length, C.FIRE_PER_HOUR, '상한 안에서는 아직 못 깨운다');
        t.at += 60 * MIN; await r.sweep();
        assert.strictEqual(fetch.calls.length, C.FIRE_PER_HOUR + 1, '상한이 풀리면 스스로 깨운다');
        assert.deepStrictEqual(r.claim({ run_id: runIdOf() }).new.map((x) => x.text), ['도는 중에 쓴 글']);
        assert.ok(!r.roomView(a.room).room.msgs.some((m) => /아직 세션에 전달하지 못했습니다/.test(m.text)), '깨우면 안내 줄은 지운다');
        // 실패·잃음으로 끝난 방은 스스로 다시 깨우지 않는다([다시 보내기] 몫)
        const b = make();
        const x = await b.r.ask({ text: '글' }); b.r.claim({ run_id: b.runIdOf() });
        await b.r.done({ run_id: b.runIdOf(), outcome: 'failed', text: '못 함' });
        b.t.at += 5 * MIN; await b.r.sweep();
        assert.strictEqual(b.fetch.calls.length, 1); assert.strictEqual(b.r.roomView(x.room).room.waiting, 1);
        // 닫은 방도 건드리지 않는다
        const c = make({ env: { FLY_APP_NAME: 'seagnal-server', NARIYA_AUTOMATION_TOKEN: KEY } });
        const y = await c.r.ask({ text: '글' }); c.r.closeRoom(y.room, true);
        c.t.at += 5 * MIN; await c.r.sweep();
        assert.strictEqual(c.fetch.calls.length, 0);
    });

    await check('#27 대화방이 지워진 뒤 → 늦은 claim 은 409, 늦은 끝 보고는 보고함에 남기고 알린다(답·PR 주소가 사라지지 않게)', async () => {
        const mk = async () => {
            const m = make();
            const a = await m.r.ask({ text: '고쳐 줘' }); const run = m.runIdOf();
            m.r.claim({ run_id: run }); m.t.at += C.SILENT_MS; await m.r.sweep();
            m.r.closeRoom(a.room, true);
            m.r._state().rooms.length = 0;   // 닫은 방이 상한에 밀려 지워진 상태
            return { m, run };
        };
        const one = await mk();
        const fin = await one.m.r.done({ run_id: one.run, outcome: 'answer', text: '고쳤습니다', pr_url: PR(5) });
        assert.strictEqual(fin.ok, true);
        const rep = one.m.r.view().reports[0];
        assert.strictEqual(rep.task, '지워진 대화방의 답'); assert.strictEqual(rep.text, '고쳤습니다'); assert.strictEqual(rep.pr_url, PR(5));
        assert.match(one.m.pushes[one.m.pushes.length - 1].title, /^📋 작업 보고 — 지워진 대화방의 답$/);
        const two = await mk();
        const c = two.m.r.claim({ run_id: two.run });
        assert.strictEqual(c.status, 409); assert.strictEqual(c.ended, true);
        two.m.t.at += C.SILENT_MS; await two.m.r.sweep();
        assert.strictEqual(two.m.r.view().probe_error, null, '연결 시험 실패로 둔갑하지 않는다');
    });

    await check('#28 「같이 쓰기」 켜기 = 연결 시험 — 시험 세션이 claim 해 와야 켜진다. 5분 안에 안 오면 꺼지고 알린다. 그동안 쓴 글은 깨우지 않는다', async () => {
        const m = make({ env: AUTO() });
        const { r, t, fetch, pushes, runIdOf } = m;
        const x = await r.setChannel('autorun');
        assert.strictEqual(x.channel, 'probing'); assert.match(fetch.calls[0].body.text, / kind=tasks$/);
        assert.strictEqual(r.view().connection.via, null); assert.strictEqual(r.view().connection.channel, 'probing');
        assert.strictEqual((await r.ask({ text: '시험 중에 쓴 글' })).fire.why, 'no_config');
        assert.strictEqual((await r.setChannel('autorun')).fire.why, 'busy', '시험 중에 또 눌러도 한 번만 깨운다');
        assert.strictEqual(fetch.calls.length, 1);
        t.at += C.CLAIM_WAIT_MS; await r.sweep();
        assert.strictEqual(r.view().connection.channel, 'off');
        assert.match(r.view().probe_error.error, /연결 시험 실패/);
        assert.match(pushes[pushes.length - 1].title, /연결 시험 실패/);
        // 이번에는 세션이 응답한다
        t.at += MIN;
        await r.setChannel('autorun');
        assert.strictEqual(r.view().probe_error, null, '다시 시험을 시작하면 앞선 실패 줄은 지운다');
        r.claim({ run_id: runIdOf() });
        // 시험 세션은 목록 없이 「응답했습니다」만 보고한다 — 실패로 남지 않고 푸시도 없다
        const pn = pushes.length;
        assert.strictEqual((await r.done({ run_id: runIdOf(), outcome: 'answer', text: '연결 시험에 응답했습니다.' })).ok, true);
        assert.strictEqual(pushes.length, pn); assert.strictEqual(r.view().probe_error, null);
        assert.strictEqual(r.view().connection.channel, 'autorun'); assert.strictEqual(r.view().connection.via, 'autorun');
        assert.strictEqual(r.setChannel('off') instanceof Promise, true);
        assert.strictEqual((await r.setChannel('off')).channel, 'off');
        // 깨우기 주소가 없으면 켤 수 없다 · 시험 세션을 못 깨우면 꺼진 채로 둔다
        const none = make({ env: { FLY_APP_NAME: 'seagnal-server', NARIYA_AUTOMATION_TOKEN: KEY } });
        assert.strictEqual((await none.r.setChannel('autorun')).status, 409);
        const bad = make({ env: AUTO() }); bad.fetch.mode = 'http500';
        const y = await bad.r.setChannel('autorun');
        assert.strictEqual(y.ok, false); assert.strictEqual(bad.r.view().connection.channel, 'off');
    });

    await check('#29 빈 예약 작업 목록이 올라와도 있던 목록을 지우지 않는다(세션의 끝 보고에 실린 목록도 받지 않는다) · 꼴이 어긋난 상태 파일도 던지지 않는다', async () => {
        const { r, t, runIdOf } = make();
        assert.strictEqual(r.uploadTasks({ tasks: [{ name: '밤 판', enabled: true }] }).ok, true);
        assert.strictEqual(r.uploadTasks({ tasks: [] }).status, 400);
        assert.strictEqual(r.uploadTasks({ tasks: [{ enabled: true }] }).status, 400, '이름 없는 줄뿐이어도 빈 목록이다');
        t.at += 3000; await r.ask({ text: '안녕' }); r.claim({ run_id: runIdOf() });
        const fin = await r.done({ run_id: runIdOf(), outcome: 'answer', text: '답', tasks: [{ name: '세션이 끼워 넣은 줄', enabled: true }] });
        assert.strictEqual(fin.accepted.tasks, undefined);
        assert.strictEqual(r.view().tasks.list.length, 1); assert.strictEqual(r.view().tasks.list[0].name, '밤 판');
        const file = newFile();
        fs.writeFileSync(file, JSON.stringify({ v: 1, seq: 9, rooms: [{ id: 'r1', title: '방', msgs: [null, { id: 'm1', role: 'admin', text: '글', at: T0 }, { role: 'claude' }], active: 'cr-x' }],
            jobs: [{ run_id: 'cr-x', kind: 'ask', room: 'r1', status: 'working', at: T0 }], decisions: [null, 7] }));
        const m = make({ file });
        assert.strictEqual(m.r.view().rooms[0].last.text, '글');
        m.t.at += C.SILENT_MS; assert.strictEqual(await m.r.sweep(), 1, '마지막 신호 시각이 없는 일감도 30분 뒤에는 잃음으로 친다');
    });

    // ── 예약 작업 목록·보고함 ───────────────────────────────────────────────
    await check('예약 작업 목록 올리기 — 받은 목록을 「몇 시 기준」·주기와 함께 보여 준다. 세션을 깨우지 않고 푸시도 없다', async () => {
        const { r, fetch, pushes } = make();
        assert.strictEqual(r.view().tasks, null);
        const a = r.uploadTasks({ every_hours: 3, tasks: [{ name: '연안 브리핑 밤', enabled: true, schedule: '매일 21:59', last_status: '성공', last_at: '12-14 21:59' }, { enabled: true }, 'x'] });
        assert.deepStrictEqual(a, { ok: true, tasks: 1, every_hours: 3, need: { about: [], runs: [] } }, '작업 번호(id)가 없는 줄은 더 올려 달라고 하지 않는다');
        const v = r.view();
        assert.strictEqual(v.tasks.list.length, 1); assert.strictEqual(v.tasks.list[0].name, '연안 브리핑 밤');
        assert.ok(v.tasks.at); assert.strictEqual(v.tasks.every_hours, 3); assert.strictEqual(v.tasks.stale, false);
        assert.strictEqual(fetch.calls.length, 0); assert.strictEqual(pushes.length, 0);
        assert.strictEqual(v.tasks_job, undefined); assert.strictEqual(v.tasks_error, undefined);
        // 꼴이 틀린 요청은 받지 않고, 있던 목록은 그대로다
        for (const bad of [null, 'x', {}, { tasks: 'x' }, { tasks: { name: 'a' } }]) assert.strictEqual(r.uploadTasks(bad).status, 400, JSON.stringify(bad));
        assert.strictEqual(r.view().tasks.list.length, 1);
        // 주기를 안 주거나 범위를 벗어나면 12시간으로 본다
        for (const e of [undefined, 0, 49, 2.5, '3']) assert.strictEqual(r.uploadTasks({ every_hours: e, tasks: [{ name: 'a' }] }).every_hours, 12, String(e));
        // 다시 올리면 통째로 바뀐다(지워진 작업이 남지 않는다) · 100개까지
        r.uploadTasks({ every_hours: 3, tasks: Array.from({ length: 130 }, (_, i) => ({ name: '작업 ' + i, enabled: i % 2 === 0 })) });
        assert.strictEqual(r.view().tasks.list.length, C.LIMITS.tasks); assert.strictEqual(r.view().tasks.list[0].name, '작업 0');
    });

    await check('예약 작업 목록 — 주기의 두 배가 지나도록 새 목록이 없으면 「오래됨」(올리는 예약 작업이 멈춘 것이 조용히 묻히지 않게)', async () => {
        const { r, t } = make();
        r.uploadTasks({ every_hours: 3, tasks: [{ name: '밤 판', enabled: true }] });
        t.at += 6 * 60 * MIN;
        assert.strictEqual(r.view().tasks.stale, false, '꼭 두 배까지는 아직 아니다');
        t.at += MIN;
        assert.strictEqual(r.view().tasks.stale, true);
        assert.strictEqual(r.view().tasks.list.length, 1, '오래돼도 목록은 그대로 보인다');
        r.uploadTasks({ every_hours: 3, tasks: [{ name: '밤 판', enabled: true }] });
        assert.strictEqual(r.view().tasks.stale, false);
    });

    // ── 예약 작업을 눌러 안 보기(하는 일 · 최근 실행의 답 글) — 사용자 2026-12-15 22:48 「열어서 내용을 확인할수는없는거야?」 ──
    const TA = 'trig_' + 'a'.repeat(10), TB = 'trig_' + 'b'.repeat(10);
    const SES = (n) => 'cse_' + String(n).repeat(10);
    const ROW = (more) => Object.assign({ name: '통보문 점검', enabled: true, schedule: '매일 02:17', last_status: '성공', last_at: '12-15 20:17', id: TA, ver: 'v1', session: SES(1) }, more || {});

    await check('예약 작업 목록 줄 — 작업 번호·지침 판·마지막 실행 세션을 받는다. 꼴이 틀리면 빈 글, 같은 번호가 두 번이면 뒤의 것은 번호를 비운다', async () => {
        const got = C.cleanTasks([
            { name: '가', enabled: true, schedule: '매일 02:17', next: '12-16 02:17', last_status: '성공', last_at: '12-15 20:17', id: TA, ver: '2026-12-15T12:39:46Z', session: 'session_' + 'Z9'.repeat(5) },
            { name: '나', id: TA, ver: 7, session: 'cse 1111111111' },          // 같은 번호 · 글이 아닌 판 · 빈칸 든 세션
            { name: '다', id: 'trig_short', session: 'https://claude.ai/code/x' },   // 짧은 번호 · 주소를 넣은 세션
            { name: '라', id: 'TRIG_' + 'a'.repeat(10), session: SES(2) },           // 대문자 머리 번호
            { name: '마' },
        ]);
        assert.deepStrictEqual(got[0], { name: '가', enabled: true, schedule: '매일 02:17', next: '12-16 02:17', last_status: '성공', last_at: '12-15 20:17', id: TA, ver: '2026-12-15T12:39:46Z', session: 'session_' + 'Z9'.repeat(5) });
        assert.deepStrictEqual(got.map((t) => t.id), [TA, '', '', '', '']);
        assert.deepStrictEqual(got.map((t) => t.ver), ['2026-12-15T12:39:46Z', '', '', '', '']);
        assert.deepStrictEqual(got.map((t) => t.session), ['session_' + 'Z9'.repeat(5), '', '', SES(2), '']);
        assert.deepStrictEqual(got[4], { name: '마', enabled: false, schedule: '', next: '', last_status: '', last_at: '', id: '', ver: '', session: '' }, '옛 꼴 줄도 그대로 받는다');
        assert.strictEqual(C.cleanTasks([{ name: '바', id: TB, ver: 'v'.repeat(60) }])[0].ver.length, 40);
    });

    await check('예약 작업 목록 올리기 응답 need — 서버에 아직 없는 설명·답 글만 올려 달라고 한다(이미 받은 것을 또 적게 하지 않는다)', async () => {
        const { r } = make();
        const list = (a, b) => ({ every_hours: 3, tasks: [ROW(a), { name: '브리핑 밤', enabled: true, id: TB, ver: 'v1' }, Object.assign({ name: '번호 없는 줄', enabled: true, session: SES(9) }, b || {})] });
        assert.deepStrictEqual(r.uploadTasks(list()).need, { about: [TA, TB], runs: [{ id: TA, session: SES(1) }] }, '번호 없는 줄은 세션이 있어도 요구하지 않고, 세션 없는 줄은 답 글을 요구하지 않는다');
        assert.deepStrictEqual(r.uploadTaskInfo({ items: [{ id: TA, about: '6시간마다 해상 특보 표출을 점검합니다.', session: SES(1), text: '해상 특보 7건 점검 — 문제 없음' }, { id: TB, about: '밤 브리핑 글을 씁니다.' }] }), { ok: true, about: 2, runs: 1, skipped: 0 });
        assert.deepStrictEqual(r.uploadTasks(list()).need, { about: [], runs: [] }, '다 받은 뒤 같은 목록이면 더 요구하지 않는다');
        assert.deepStrictEqual(r.uploadTasks(list({ ver: 'v2' })).need, { about: [TA], runs: [] }, '지침이 바뀌면(판이 다르면) 설명만 다시');
        assert.deepStrictEqual(r.uploadTaskInfo({ items: [{ id: TA, about: '고친 설명' }] }), { ok: true, about: 1, runs: 0, skipped: 0 });
        assert.deepStrictEqual(r.uploadTasks(list({ ver: 'v2' })).need, { about: [], runs: [] });
        assert.deepStrictEqual(r.uploadTasks(list({ ver: 'v2', session: SES(2), last_at: '12-16 02:17' })).need, { about: [], runs: [{ id: TA, session: SES(2) }] }, '새 실행이면 답 글만 다시');
        // 앞서 받은 실행으로 되돌아간 목록(늦게 도착한 옛 목록)이면 그 답 글은 이미 있다
        assert.deepStrictEqual(r.uploadTasks(list({ ver: 'v2' })).need, { about: [], runs: [] });
    });

    await check('작업 설명·답 글 올리기 — 지금 목록의 작업, 그 줄의 마지막 실행 세션 것만 받는다. 길면 자르고(설명 600자·답 글 8,000자) 잘렸다고 적는다. 세션을 깨우지 않고 푸시도 없다', async () => {
        const { r, fetch, pushes } = make();
        assert.strictEqual(r.uploadTaskInfo({ items: [{ id: TA, about: '설명' }] }).status, 409, '목록이 없으면 받지 않는다');
        r.uploadTasks({ every_hours: 3, tasks: [ROW(), { name: '브리핑 밤', enabled: true, id: TB, ver: 'v1' }] });
        for (const bad of [null, 'x', [], {}, { items: 'x' }, { items: { id: TA } }]) assert.strictEqual(r.uploadTaskInfo(bad).status, 400, JSON.stringify(bad));
        // 목록에 없는 번호 · 다른 세션의 답 글 · 세션 없는 줄의 답 글 · 아무것도 없는 줄 → 받지 않고 센다
        assert.deepStrictEqual(r.uploadTaskInfo({ items: [
            { id: 'trig_' + 'z'.repeat(10), about: '없는 작업', session: SES(1), text: '답' },
            { id: TA, session: SES(2), text: '다른 실행의 답' },
            { id: TB, session: SES(1), text: '세션 없는 줄에 온 답' },
            { id: TA }, { about: '번호 없음' },
        ] }), { ok: true, about: 0, runs: 0, skipped: 5 });
        assert.deepStrictEqual(r._state().taskInfo, {}, '받지 않은 것은 흔적도 남기지 않는다');
        assert.strictEqual(r.taskView(TA).task.waiting, true);
        // 길이 상한 — 꼭 맞으면 그대로(cut 아님), 넘으면 자르고 cut
        assert.deepStrictEqual(r.uploadTaskInfo({ items: [{ id: TA, about: '가'.repeat(700), session: SES(1), text: '나'.repeat(C.LIMITS.runText) }] }), { ok: true, about: 1, runs: 1, skipped: 0 });
        let v = r.taskView(TA).task;
        assert.strictEqual(v.about.length, C.LIMITS.about); assert.strictEqual(C.LIMITS.about, 600); assert.strictEqual(C.LIMITS.runText, 8000);
        assert.strictEqual(v.runs[0].text.length, C.LIMITS.runText); assert.strictEqual(v.runs[0].cut, false);
        r.uploadTaskInfo({ items: [{ id: TA, session: SES(1), text: '다'.repeat(C.LIMITS.runText + 1) }] });
        v = r.taskView(TA).task;
        assert.strictEqual(v.runs.length, 1, '같은 실행을 다시 올리면 한 줄만(바꿔 넣는다)');
        assert.strictEqual(v.runs[0].text, '다'.repeat(C.LIMITS.runText)); assert.strictEqual(v.runs[0].cut, true);
        assert.strictEqual(v.about.length, 600, '답 글만 올려도 설명은 그대로다');
        // 올린 쪽이 「앞부분만 옮겼다」고 알려 주면 짧아도 cut
        r.uploadTaskInfo({ items: [{ id: TA, session: SES(1), text: '앞부분만', cut: true }] });
        assert.strictEqual(r.taskView(TA).task.runs[0].cut, true);
        r.uploadTaskInfo({ items: [{ id: TA, session: SES(1), text: '전부', cut: 'yes' }] });
        assert.strictEqual(r.taskView(TA).task.runs[0].cut, false, 'cut 은 true 일 때만');
        // 제어문자는 빠진다 · 빈 글은 받지 않는다
        assert.deepStrictEqual(r.uploadTaskInfo({ items: [{ id: TB, about: ' 밤\u0000 브리핑 ' }, { id: TA, session: SES(1), text: '   ' }] }), { ok: true, about: 1, runs: 0, skipped: 1 });
        assert.strictEqual(r.taskView(TB).task.about, '밤 브리핑');
        assert.strictEqual(r.taskView(TA).task.runs[0].text, '전부', '빈 글이 있던 답 글을 지우지 않는다');
        assert.strictEqual(fetch.calls.length, 0); assert.strictEqual(pushes.length, 0);
    });

    await check('작업 답 글 — 끝 답 글이 없는 실행은 「없음」으로 받아 둔다(안 받으면 3시간마다 영원히 다시 요구한다) · 세션 번호가 같아도 실행 시각이 바뀌면 새 실행이다 · 번호 없는 목록 한 번에 기록이 지워지지 않는다 (독립 검토)', async () => {
        const { r } = make();
        r.uploadTasks({ every_hours: 3, tasks: [ROW()] });
        // 끝 답 글이 없다(또는 읽지 못했다) — none 으로 올리면 받아 두고 더 요구하지 않는다
        assert.deepStrictEqual(r.uploadTaskInfo({ items: [{ id: TA, about: '설명', session: SES(1), none: true }] }), { ok: true, about: 1, runs: 1, skipped: 0 });
        assert.deepStrictEqual(r.uploadTasks({ every_hours: 3, tasks: [ROW()] }).need, { about: [], runs: [] });
        let v = r.taskView(TA).task;
        assert.strictEqual(v.waiting, false); assert.deepStrictEqual(v.runs, [{ at: '12-15 20:17', status: '성공', text: '', cut: false, none: true }]);
        assert.strictEqual(r.uploadTaskInfo({ items: [{ id: TA, session: SES(1), none: 'yes' }] }).skipped, 1, 'none 은 true 일 때만');
        // 한 세션에 이어 붙는 작업: 세션 번호는 그대로인데 마지막 실행 시각이 바뀌었다 → 새 실행으로 보고 다시 요구한다
        const next = Object.assign(ROW(), { last_at: '12-16 02:17' });
        assert.deepStrictEqual(r.uploadTasks({ every_hours: 3, tasks: [next] }).need.runs, [{ id: TA, session: SES(1) }]);
        assert.strictEqual(r.taskView(TA).task.waiting, true);
        r.uploadTaskInfo({ items: [{ id: TA, session: SES(1), text: '둘째 실행의 답' }] });
        v = r.taskView(TA).task;
        assert.strictEqual(v.waiting, false);
        assert.deepStrictEqual(v.runs.map((x) => [x.at, x.text]), [['12-16 02:17', '둘째 실행의 답'], ['12-15 20:17', '']], '앞 실행 기록은 남는다');
        // 올리는 세션이 번호를 빠뜨린 차례 한 번에 기록이 전부 지워지면 안 된다
        r.uploadTasks({ every_hours: 3, tasks: [{ name: '통보문 점검', enabled: true }] });
        assert.strictEqual(r._state().taskInfo[TA].runs.length, 2);
        assert.deepStrictEqual(r.uploadTasks({ every_hours: 3, tasks: [next] }).need, { about: [], runs: [] });
        // 다듬은 뒤 길이로 자르고 가린다 — 앞 공백 뒤 상한 글자 수는 그대로(잘리지 않음), 상한 글자 수 + 제어문자는 잃은 글이 없으니 cut 아님
        r.uploadTaskInfo({ items: [{ id: TA, session: SES(1), text: ' '.repeat(50) + '가'.repeat(C.LIMITS.runText) }] });
        v = r.taskView(TA).task; assert.strictEqual(v.runs[0].text.length, C.LIMITS.runText); assert.strictEqual(v.runs[0].cut, false);
        r.uploadTaskInfo({ items: [{ id: TA, session: SES(1), text: '나'.repeat(C.LIMITS.runText) + '\u0000\u0000' }] });
        assert.strictEqual(r.taskView(TA).task.runs[0].cut, false);
        // 설명·답 글을 받아 두는 작업 수 상한(상태 파일이 끝없이 커지지 않게)
        const many = Array.from({ length: C.LIMITS.infoTasks + 5 }, (_, i) => ({ name: '작업 ' + i, enabled: true, id: 'trig_' + String(i).padStart(10, '0'), ver: 'v' }));
        r.uploadTasks({ every_hours: 3, tasks: many });
        const up = r.uploadTaskInfo({ items: many.map((t) => ({ id: t.id, about: '설명 ' + t.name })) });
        assert.strictEqual(up.about, C.LIMITS.infoTasks); assert.strictEqual(up.skipped, 5);
        assert.strictEqual(Object.keys(r._state().taskInfo).length, C.LIMITS.infoTasks);
    });

    await check('작업 하나 눌러 보기 — 그 줄 + 하는 일 + 최근 실행 답 글(최근 것부터, 8개까지 · 글자 수 합 안에서). 마지막 실행의 답 글을 아직 못 받았으면 waiting', async () => {
        const { r } = make();
        assert.strictEqual(r.taskView(TA).status, 404, '목록이 없을 때');
        r.uploadTasks({ every_hours: 3, tasks: [ROW(), { name: '브리핑 밤', enabled: true, id: TB, ver: 'v1' }, { name: '번호 없는 줄', enabled: true }] });
        for (const id of ['trig_' + 'z'.repeat(10), '', 'undefined', '번호 없는 줄']) assert.strictEqual(r.taskView(id).status, 404, id);
        let v = r.taskView(TA);
        assert.strictEqual(v.ok, true); assert.ok(v.at, '목록을 받은 때');
        assert.deepStrictEqual(v.task, Object.assign(C.cleanTasks([ROW()])[0], { about: '', runs: [], waiting: true }), '목록의 그 줄 그대로 + 하는 일 + 실행');
        assert.strictEqual(v.task.name, '통보문 점검'); assert.strictEqual(v.task.schedule, '매일 02:17'); assert.strictEqual(v.task.last_at, '12-15 20:17');
        assert.deepStrictEqual(r.taskView(TB).task.waiting, false, '실행 기록(세션)이 없는 줄은 기다릴 답 글이 없다');
        r.uploadTaskInfo({ items: [{ id: TA, about: '6시간마다 해상 특보 표출을 점검합니다.', session: SES(1), text: '첫째 답' }] });
        v = r.taskView(TA).task;
        assert.strictEqual(v.about, '6시간마다 해상 특보 표출을 점검합니다.'); assert.strictEqual(v.waiting, false);
        assert.deepStrictEqual(v.runs, [{ at: '12-15 20:17', status: '성공', text: '첫째 답', cut: false, none: false }], '실행 시각·결과는 그때 목록 줄의 것 · 세션 번호는 화면에 내보내지 않는다');
        // 실행이 이어진다 — 새 실행이 목록에 오르면 그 답 글을 받기 전까지 waiting, 받은 것은 최근 것부터 8개(화면의 「실행 기록」 줄 수)
        const runs = [2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => [n, '12-' + (16 + Math.floor((n - 2) / 4)) + ' ' + ['02', '08', '14', '20'][(n - 2) % 4] + ':17', n === 2 ? '실패' : '성공']);
        for (const [n, at, st] of runs) {
            r.uploadTasks({ every_hours: 3, tasks: [ROW({ session: SES(n), last_at: at, last_status: st }), { name: '브리핑 밤', enabled: true, id: TB, ver: 'v1' }] });
            assert.strictEqual(r.taskView(TA).task.waiting, true, '새 실행 ' + n);
            assert.strictEqual(r.taskView(TA).task.runs[0].text, n === 2 ? '첫째 답' : n - 1 + '째 답', '아직 못 받은 동안에는 앞선 답 글이 맨 위');
            r.uploadTaskInfo({ items: [{ id: TA, session: SES(n), text: n + '째 답' }] });
            assert.strictEqual(r.taskView(TA).task.waiting, false);
        }
        v = r.taskView(TA).task;
        assert.strictEqual(C.LIMITS.runs, 8);
        assert.deepStrictEqual(v.runs.map((x) => x.text), [10, 9, 8, 7, 6, 5, 4, 3].map((n) => n + '째 답'), '최근 것부터 8개 — 가장 오래된 것(첫째·2째)은 밀려난다');
        assert.deepStrictEqual(v.runs.slice(0, 2).concat(v.runs.slice(-1)).map((x) => [x.at, x.status]), [['12-18 02:17', '성공'], ['12-17 20:17', '성공'], ['12-16 08:17', '성공']]);
        assert.strictEqual(r._state().taskInfo[TA].runs.length, 8);
        // 긴 답이 이어지면 글자 수 합(runChars)에 맞춰 오래된 실행부터 밀려난다 — 가장 최근 것은 늘 남는다
        const big = 'ㄱ'.repeat(C.LIMITS.runText);
        for (let n = 11; n <= 16; n++) {
            r.uploadTasks({ every_hours: 3, tasks: [ROW({ session: SES(n), last_at: '12-19 ' + n + ':17' }), { name: '브리핑 밤', enabled: true, id: TB, ver: 'v1' }] });
            r.uploadTaskInfo({ items: [{ id: TA, session: SES(n), text: big }] });
        }
        v = r._state().taskInfo[TA].runs;
        assert.strictEqual(v.length, Math.floor(C.LIMITS.runChars / C.LIMITS.runText), '8,000자를 꽉 채운 답은 4번만 남는다');
        assert.ok(v.reduce((n, x) => n + x.text.length, 0) <= C.LIMITS.runChars);
        assert.strictEqual(r.taskView(TA).task.runs[0].at, '12-19 16:17', '가장 최근 실행이 맨 위');
    });

    await check('작업 설명·답 글 — 목록에서 빠진 작업 것은 다음 목록 때 지운다 · 첫 화면 응답에는 번호만 싣고 본문은 싣지 않는다 · 서버가 다시 떠도 남는다', async () => {
        const file = newFile();
        const { r } = make({ file });
        r.uploadTasks({ every_hours: 3, tasks: [ROW(), { name: '브리핑 밤', enabled: true, id: TB, ver: 'v1', session: SES(5) }, { name: '번호 없는 줄', enabled: true }] });
        r.uploadTaskInfo({ items: [{ id: TA, about: '설명-가나다', session: SES(1), text: '답글-라마바' }, { id: TB, about: '설명-사아자', session: SES(5), text: '답글-차카타' }] });
        assert.deepStrictEqual(Object.keys(r._state().taskInfo).sort(), [TA, TB]);
        // 첫 화면(view) — 줄마다 번호가 실려 화면이 누를 수 있는 줄을 가린다. 설명·답 글 본문은 실리지 않는다(5~30초마다 받는 응답이 커지지 않게)
        const view = r.view();
        assert.deepStrictEqual(view.tasks.list.map((t) => t.id), [TA, TB, ''], '번호 없는 줄은 빈 번호(눌러도 펼쳐지지 않는 줄)');
        const raw = JSON.stringify(view);
        for (const word of ['설명-가나다', '답글-라마바', '설명-사아자', '답글-차카타']) assert.ok(!raw.includes(word), '첫 화면 응답에 본문이 실렸다: ' + word);
        assert.strictEqual(view.taskInfo, undefined); assert.strictEqual(view.tasks.info, undefined);
        // 서버가 다시 떠도(같은 상태 파일) 남는다
        const again = make({ file });
        assert.strictEqual(again.r.taskView(TA).task.about, '설명-가나다');
        assert.deepStrictEqual(again.r.taskView(TB).task.runs, [{ at: '', status: '', text: '답글-차카타', cut: false, none: false }]);
        assert.deepStrictEqual(again.r.uploadTasks({ every_hours: 3, tasks: [ROW(), { name: '브리핑 밤', enabled: true, id: TB, ver: 'v1', session: SES(5) }] }).need, { about: [], runs: [] }, '다시 뜬 뒤에도 이미 받은 것은 요구하지 않는다');
        // 목록에서 빠진 작업 것은 지운다(지워진 예약 작업의 글이 끝없이 쌓이지 않게) — 남은 작업 것은 그대로
        again.r.uploadTasks({ every_hours: 3, tasks: [{ name: '브리핑 밤', enabled: true, id: TB, ver: 'v1', session: SES(5) }] });
        assert.deepStrictEqual(Object.keys(again.r._state().taskInfo), [TB]);
        assert.strictEqual(again.r.taskView(TA).status, 404);
        assert.strictEqual(again.r.taskView(TB).task.about, '설명-사아자');
        // 빠졌던 작업이 다시 목록에 오르면 처음부터 다시 받는다
        assert.deepStrictEqual(again.r.uploadTasks({ every_hours: 3, tasks: [ROW(), { name: '브리핑 밤', enabled: true, id: TB, ver: 'v1', session: SES(5) }] }).need, { about: [TA], runs: [{ id: TA, session: SES(1) }] });
        // 번호가 하나도 없는 목록(올리는 쪽이 번호를 빠뜨린 차례)에서는 지우지 않는다 — 한 번 빠뜨렸다고 전부 다시 옮겨 적게 하지 않는다(독립 검토)
        again.r.uploadTasks({ every_hours: 3, tasks: [{ name: '브리핑 밤', enabled: true }] });
        assert.deepStrictEqual(Object.keys(again.r._state().taskInfo), [TB]);
        // 꼴이 틀린 목록(400)은 받은 글을 건드리지 않는다
        const m = make();
        m.r.uploadTasks({ tasks: [ROW()] }); m.r.uploadTaskInfo({ items: [{ id: TA, about: '설명', session: SES(1), text: '답' }] });
        assert.strictEqual(m.r.uploadTasks({ tasks: [] }).status, 400);
        assert.strictEqual(m.r.taskView(TA).task.runs.length, 1);
    });

    await check('옛 상태 파일(설명·답 글 칸이 없던 때 것) — 읽어도 죽지 않고 목록 올리기·눌러 보기가 된다', async () => {
        const oldRow = { name: '밤 판', enabled: true, schedule: '매일 21:59', next: '', last_status: '성공', last_at: '12-14 21:59' };
        for (const extra of [{}, { taskInfo: null }, { taskInfo: 'x' }, { taskInfo: [1, 2] }]) {
            const file = newFile();
            fs.writeFileSync(file, JSON.stringify(Object.assign({ v: 1, seq: 3, tasks: { at: T0 - MIN, every: 3, list: [oldRow] } }, extra)));
            const { r } = make({ file }), tag = JSON.stringify(extra);
            assert.strictEqual(r.view().tasks.list[0].name, '밤 판', tag);
            assert.strictEqual(r.view().errors.read, null, tag);
            assert.strictEqual(r.taskView(TA).status, 404, tag);   // 옛 줄에는 번호가 없다 — 눌러 볼 수 없을 뿐 던지지 않는다
            assert.strictEqual(r.taskView('undefined').status, 404, tag);
            assert.deepStrictEqual(r.uploadTaskInfo({ items: [{ about: '번호 없음' }, { id: TA, about: '목록에 없는 번호' }] }), { ok: true, about: 0, runs: 0, skipped: 2 }, tag);
            assert.deepStrictEqual(r.uploadTasks({ every_hours: 3, tasks: [ROW()] }).need, { about: [TA], runs: [{ id: TA, session: SES(1) }] }, tag);
            assert.deepStrictEqual(r.uploadTaskInfo({ items: [{ id: TA, about: '설명', session: SES(1), text: '답' }] }), { ok: true, about: 1, runs: 1, skipped: 0 }, tag);
            assert.strictEqual(r.taskView(TA).task.runs[0].text, '답', tag);
        }
    });

    await check('상태 파일의 설명·답 글 칸이 어긋나 있어도(작업 줄이 빈 객체·null) 던지지 않는다', async () => {
        const row = C.cleanTasks([ROW()])[0];
        for (const bad of [{}, null, { about: 7 }, { runs: 'x' }, 'x']) {
            const file = newFile();
            fs.writeFileSync(file, JSON.stringify({ v: 1, seq: 3, tasks: { at: T0, every: 3, list: [row] }, taskInfo: { [TA]: bad } }));
            const { r } = make({ file }), tag = JSON.stringify(bad);
            assert.doesNotThrow(() => r.taskView(TA), tag + ' taskView');
            assert.doesNotThrow(() => r.uploadTasks({ every_hours: 3, tasks: [ROW()] }), tag + ' uploadTasks');
            assert.doesNotThrow(() => r.uploadTaskInfo({ items: [{ id: TA, about: '설명', session: SES(1), text: '답' }] }), tag + ' uploadTaskInfo');
            assert.strictEqual(r.taskView(TA).task.runs[0].text, '답', tag);
        }
    });

    await check('보고함 — 세션이 올린 끝·실패는 푸시, 시작·진행은 화면에만. 서버가 옮겨 적는 줄(note)은 푸시하지 않는다', async () => {
        const { r, pushes } = make();
        assert.strictEqual((await r.report({ task: '', stage: 'done' })).status, 400);
        assert.strictEqual((await r.report({ task: '점검', stage: 'weird' })).status, 400);
        await r.report({ task: '통보문 특보 6시간 점검', stage: 'start', text: '시작' });
        assert.strictEqual(pushes.length, 0);
        await r.report({ task: '통보문 특보 6시간 점검', stage: 'done', text: '해상 특보 3건 점검 — 문제 없음', pr_url: PR(3) });
        assert.strictEqual(pushes.length, 1); assert.strictEqual(pushes[0].title, '📋 작업 보고 — 통보문 특보 6시간 점검');
        await r.report({ task: '통보문 특보 6시간 점검', stage: 'failed', text: '보고서를 받지 못함' });
        assert.strictEqual(pushes[1].title, '⚠ 작업 보고(실패) — 통보문 특보 6시간 점검');
        r.note('법령 자동 반영', 'done', '위키 4쪽 반영', { pr_url: PR(4) });
        await new Promise((res) => setImmediate(res));
        assert.strictEqual(pushes.length, 2);
        const v = r.view();
        assert.strictEqual(v.reports.length, 4); assert.strictEqual(v.reports[0].task, '법령 자동 반영'); assert.strictEqual(v.reports[0].pr_url, PR(4));
    });

    // ── 푸시 ────────────────────────────────────────────────────────────────
    await check('푸시 — 대화방 답은 시간당 20통, 작업 보고는 따로 10통. 상한에 걸려 안 나간 것도 화면이 알 수 있게 남긴다', async () => {
        const { r, pushes, runIdOf } = make();
        for (let i = 0; i < C.REPORT_PUSH_PER_HOUR + 3; i++) await r.report({ task: '점검', stage: 'done', text: String(i) });
        assert.strictEqual(pushes.length, C.REPORT_PUSH_PER_HOUR);
        assert.match(r.view().push_fail.error, /상한\(10통\)/);
        // 보고가 상한을 다 써도 대화방 답 푸시는 나간다(따로 센다)
        await r.ask({ text: '안녕' }); r.claim({ run_id: runIdOf() });
        await r.done({ run_id: runIdOf(), outcome: 'answer', text: '답' });
        assert.strictEqual(pushes.length, C.REPORT_PUSH_PER_HOUR + 1); assert.match(pushes[pushes.length - 1].title, /^🤖 클로드 답변/);
        assert.strictEqual(r.view().push_fail, null, '다음 푸시가 나가면 지운다');
        // 대화방 푸시 상한 — 5분마다 「시작 안 됨」 푸시 + 늦게 시작한 세션의 답 푸시(2통씩) × 11번 = 55분 동안 22통 시도
        const big = make();
        for (let i = 0; i < 11; i++) {
            await big.r.ask({ text: '글 ' + i });
            big.t.at += C.CLAIM_WAIT_MS; await big.r.sweep();
            big.r.claim({ run_id: big.runIdOf() });
            await big.r.done({ run_id: big.runIdOf(), outcome: 'answer', text: '답 ' + i });
        }
        assert.strictEqual(big.pushes.length, C.PUSH_PER_HOUR);
        assert.match(big.r.view().push_fail.error, /상한\(20통\)/);
    });

    await check('푸시 — 한 통도 못 나가면 화면이 알 수 있게 남기고, 다음에 나가면 지운다', async () => {
        let ok = false;
        const m = make({ push: async () => (ok ? { sent: 1 } : { sent: 0, failed: 0 }) });
        await m.r.report({ task: '점검', stage: 'done', text: 'x' });
        assert.match(m.r.view().push_fail.error, /0대/);
        ok = true;
        await m.r.report({ task: '점검', stage: 'done', text: 'y' });
        assert.strictEqual(m.r.view().push_fail, null);
        const thrower = make({ push: async () => { throw new Error('FCM down'); } });
        await thrower.r.report({ task: '점검', stage: 'failed', text: 'x' });
        assert.match(thrower.r.view().push_fail.error, /FCM down/);
    });

    // ── 입력 방어 ───────────────────────────────────────────────────────────
    await check('입력 — 빈 글·너무 긴 글·없는 대화방 거절, 제어문자 제거, 글 200개·대화방 50개 상한', async () => {
        const { r, t } = make({ env: { FLY_APP_NAME: 'dev' } });
        assert.strictEqual((await r.ask({ text: '   ' })).status, 400);
        assert.strictEqual((await r.ask({})).status, 400);
        assert.strictEqual((await r.ask({ text: 'x'.repeat(C.LIMITS.text + 1) })).status, 400);
        assert.strictEqual((await r.ask({ room: 'r999', text: 'x' })).status, 404);
        const a = await r.ask({ text: '줄\u0000바꿈‮ 글', title: '제목' });
        assert.strictEqual(r.roomView(a.room).room.msgs[0].text, '줄바꿈 글');
        assert.strictEqual(r.view().rooms[0].title, '제목');
        for (let i = 0; i < C.LIMITS.msgs + 5; i++) { t.at += 3000; await r.ask({ room: a.room, text: '글 ' + i }); }
        assert.strictEqual(r.roomView(a.room).room.msgs.length, C.LIMITS.msgs);
        for (let i = 1; i < C.LIMITS.rooms; i++) { t.at += 3000; assert.strictEqual((await r.ask({ text: '방 ' + i })).ok, true); }
        t.at += 3000;
        assert.strictEqual((await r.ask({ text: '쉰한 번째 방' })).status, 409);
        assert.strictEqual(r.closeRoom(a.room).closed, true);
        t.at += 3000;
        assert.strictEqual((await r.ask({ text: '쉰한 번째 방' })).ok, true, '닫은 방이 있으면 그 방을 지우고 새 방을 만든다');
        assert.strictEqual(r.view().rooms.length, C.LIMITS.rooms);
        assert.strictEqual(r.roomView(a.room).status, 404);
    });

    await check('앞 대화가 길면 최신부터 6만 자까지만 내어 준다', async () => {
        const { r, t, runIdOf } = make();
        const a = await r.ask({ text: '가'.repeat(8000) });
        for (let i = 0; i < 9; i++) {
            r.claim({ run_id: runIdOf() });
            await r.done({ run_id: runIdOf(), outcome: 'answer', text: String(i).repeat(8000) });
            t.at += 3000;
            await r.ask({ room: a.room, text: '다음 ' + i });
        }
        const c = r.claim({ run_id: runIdOf() });
        assert.ok(c.history.reduce((n, m) => n + m.text.length, 0) <= C.LIMITS.history);
        assert.strictEqual(c.history[c.history.length - 1].text, '8'.repeat(8000), '가장 최근 답은 들어 있어야 한다');
        assert.ok(!c.history.some((m) => m.text === '가'.repeat(8000)), '가장 오래된 글은 빠진다');
    });

    await check('상태 파일이 깨졌으면 옮겨 두고 빈 상태로 시작한다(view 에 까닭)', async () => {
        const file = newFile();
        fs.writeFileSync(file, '{깨짐');
        const { r } = make({ file });
        assert.strictEqual(r.view().rooms.length, 0);
        assert.match(r.view().errors.read.error, /깨진 파일/);
        assert.ok(fs.readdirSync(tmp).some((f) => f.startsWith(path.basename(file) + '.corrupt-')));
    });

    // ── 열쇠·연결 ───────────────────────────────────────────────────────────
    await check('세션 경로는 자동화 열쇠(32자 이상)가 맞을 때만 통과한다', async () => {
        const { r } = make();
        const run = (key) => { let code = 200, nexted = false; r.requireAutomation({ get: () => key }, { status(c) { code = c; return { json() {} }; } }, () => { nexted = true; }); return nexted ? 'next' : code; };
        assert.strictEqual(run(KEY), 'next');
        assert.strictEqual(run('wrong'), 401);
        assert.strictEqual(run(''), 401);
        const short = make({ env: PROD({ NARIYA_AUTOMATION_TOKEN: 'short' }) });
        let code = 0; short.r.requireAutomation({ get: () => 'short' }, { status(c) { code = c; return { json() {} }; } }, () => { code = -1; });
        assert.strictEqual(code, 401);
    });

    await check('예약 작업 목록 올리기 문은 자동 반영 열쇠나 조석 열쇠를 받는다 — 조석 열쇠로 다른 세션 경로는 열리지 않는다', async () => {
        const TIDE = 't'.repeat(40);
        const { r } = make({ env: PROD({ TIDE_YEAR_AUTOMATION_TOKEN: TIDE }) });
        const run = (fn, key) => { let code = 200, nexted = false; r[fn]({ get: () => key }, { status(c) { code = c; return { json() {} }; } }, () => { nexted = true; }); return nexted ? 'next' : code; };
        assert.strictEqual(run('requireTasksKey', KEY), 'next');
        assert.strictEqual(run('requireTasksKey', TIDE), 'next');
        assert.strictEqual(run('requireTasksKey', 'wrong'), 401);
        assert.strictEqual(run('requireTasksKey', ''), 401);
        assert.strictEqual(run('requireAutomation', TIDE), 401, '조석 열쇠로는 일감 가져가기·끝 보고·보고함을 못 쓴다');
        // 서버에 조석 열쇠가 없거나 짧으면 그 열쇠로는 못 들어온다(빈 값끼리 같다고 통과하면 안 된다)
        const none = make();
        assert.strictEqual(((k) => { let c = 200, n = false; none.r.requireTasksKey({ get: () => k }, { status(x) { c = x; return { json() {} }; } }, () => { n = true; }); return n ? 'next' : c; })(TIDE), 401);
        const short = make({ env: PROD({ TIDE_YEAR_AUTOMATION_TOKEN: 'short' }) });
        let code = 0; short.r.requireTasksKey({ get: () => 'short' }, { status(c) { code = c; return { json() {} }; } }, () => { code = -1; });
        assert.strictEqual(code, 401);
    });

    await check('경로 연결 — 글 쓰기·결정 답은 관리자 열쇠로만, 세션 경로는 자동화 열쇠로만(소스 확인)', async () => {
        const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'claude_relay.js'), 'utf8');
        const lines = src.split('\n').filter((l) => /^router\.(get|post)\(/.test(l));
        assert.strictEqual(lines.length, 14);
        for (const l of lines) {
            if (l.includes("'/api/admin/claude-relay/")) assert.ok(l.includes('requireAdminToken') && !l.includes(' auto,') && !l.includes('tasksKey'), l);
            else if (l.includes("'/api/claude-relay/tasks'") || l.includes("'/api/claude-relay/task-info'")) assert.ok(l.includes(' tasksKey,') && !l.includes(' auto,') && !l.includes('requireAdminToken'), l);
            else { assert.ok(l.includes("'/api/claude-relay/"), l); assert.ok(l.includes(' auto,') && !l.includes('requireAdminToken') && !l.includes('tasksKey'), l); }
        }
        assert.strictEqual(lines.filter((l) => l.includes(' tasksKey,')).length, 2, '조석 열쇠도 받는 문은 목록 올리기와 그 목록에 딸린 설명·답 글 올리기 둘뿐이다');
        assert.strictEqual(lines.filter((l) => l.includes("router.post('/api/claude-relay/task-info', tasksKey,")).length, 1, '작업 설명·답 글 올리기 문');
        assert.strictEqual(lines.filter((l) => l.includes("router.get('/api/admin/claude-relay/tasks/:id', requireAdminToken,")).length, 1, '작업 하나를 눌러 보는 문은 관리자 열쇠로만');
        assert.ok(!src.includes('refresh-tasks'), '세션을 깨워 목록을 읽게 하던 길은 없앴다(깨워진 세션은 목록을 못 읽는다)');
        assert.ok(!/api\/claude-relay\/(ask|answer|retry|channel)/.test(src), '자동화 열쇠로는 지시를 만들 수 없다');
        const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
        assert.ok(server.includes("require('./routes/claude_relay')"));
        assert.ok(server.includes("require('./services/claude_relay').forDefault().start()"));
    });

    await check('보고함 옮겨 적기 — 기존 보고 창구 넷(자동 반영 시작·끝, 브리핑 정시 판, 브리핑 오류 자동 처리, 조석 검토)이 note 를 부른다(소스 확인) · note 는 던지지 않는다', async () => {
        const R = (f) => fs.readFileSync(path.join(__dirname, '..', 'routes', f), 'utf8');
        const calls = (src) => (src.match(/require\('\.\.\/services\/claude_relay'\)\.note\('([^']+)', ([^,]+),/g) || []);
        const legal = calls(R('legal.js')), sb = calls(R('station_briefing.js')), ty = calls(R('tide_year.js'));
        assert.strictEqual(legal.length, 2); assert.ok(legal.every((c) => c.includes("'법령 자동 반영'")) && legal[0].includes("'start'"), legal.join(' | '));
        assert.strictEqual(sb.length, 2); assert.ok(sb[0].includes("'연안 브리핑 정시 판'") && sb[1].includes("'AI 브리핑 오류 자동 처리'"), sb.join(' | '));
        assert.strictEqual(ty.length, 1); assert.ok(ty[0].includes("'조석 1년치 검토'"), ty.join(' | '));
        // 옮겨 적기는 기존 창구의 응답을 막으면 안 된다 — 꼴이 틀린 값이 와도 던지지 않고, 줄만 안 생긴다.
        const { r, pushes } = make();
        r.note('', 'done', '이름 없는 보고'); r.note('작업', '모르는단계', 'x'); r.note('작업', 'done', { 글: '아님' }, { pr_url: 12, run_id: {} });
        await new Promise((res) => setImmediate(res));
        const rep = r.view().reports;
        assert.strictEqual(rep.length, 1); assert.strictEqual(rep[0].text, ''); assert.strictEqual(rep[0].pr_url, null);
        assert.strictEqual(pushes.length, 0);
    });

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit(fail ? 1 : 0);
})();
