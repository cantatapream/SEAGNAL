/**
 * ============================================================================
 * 파일명: scripts/test_nariya_pr_merge.js
 * 역할: 자동 반영 PR 의 조건부 자동 머지(services/nariya_pr_merge.js)를 고정한다 — 설계안(services/nariya_autorun.design.md) §9
 *       (초보자용: 「결정 필요 0건 + 검사 초록이면 서버가 머지, 아니면 앱 머지 버튼」이 정말 그렇게 도는지 가짜 GitHub 로 본다.)
 * ============================================================================
 * [무엇을 검사하나]
 *  J  judge — 공통 조건 + 자동 전용(결정 필요·허용 경로·잠금 주인·세션 시작 뒤 PR) · stale(검사 뒤 main 바뀜)
 *  T  track — 주인·결정 필요 0건·열쇠면 auto, 아니면 human · 이미 맡은 PR 에 결정 필요가 오면 사람 몫으로 내림
 *  A1~A6 자동 머지 — 초록이면 검사한 sha 로 머지 · 범위 밖/주인 아님 → 앱 버튼 · 실패 → 30분 감시(다시 초록이면 머지)
 *     · stale → update-branch · 충돌/skipped/30분 무검사 → GitHub 몫 · 401 → 열쇠 몫 · 버튼과 겹쳐도 멈추지 않음
 *  M  앱 머지 버튼 — 사람이 누르면 범위·결정 필요와 무관 · 공통 조건만 · stale 이면 main 얹고 다시
 *  R  refresh — 방 열 때 canMerge·범위 밖 파일
 *  P  운영 아님이면 GitHub 안 부름 · 시작 때 되살림 · check-runs 여러 쪽 · 파일에 남음
 *  N·V·G·W (2026-12-08 §9.14) 결정 필요가 풀리면 자동 복귀 · 독립 검토 결함(대체 실패면 잡아 둠 등) · 이어받기(base·supersede) · 생성 보고서 허용
 * [연계] services/nariya_pr_merge.js · scripts/refactor/verify_all.sh SUITES
 * ============================================================================
 */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const M = require('../services/nariya_pr_merge');

let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e && e.message)); } }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nariya-pr-'));
let fileNo = 0;
const newFile = () => path.join(tmp, 'pr' + (++fileNo) + '.json');
const MIN = 60000, HOUR = 3600000;
const T0 = Date.parse('2026-11-17T03:30:00+09:00');
const SHA = 'a'.repeat(40), SHA2 = 'b'.repeat(40);
const URL = (n) => 'https://github.com/cantatapream/SEAGNAL/pull/' + n;
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const PROD = () => ({ FLY_APP_NAME: 'seagnal-server', GITHUB_MERGE_TOKEN: 'ghp_test' });

function fakeTime(start = T0) {
    let t = start, seq = 0; const timers = [];
    return {
        now: () => t,
        setTimer: (fn, ms) => { const h = { id: ++seq, at: t + ms, fn }; timers.push(h); return h; },
        clearTimer: (h) => { const i = timers.indexOf(h); if (i >= 0) timers.splice(i, 1); },
        pending: () => timers.length,
        async advance(ms) {
            const end = t + ms;
            for (;;) { timers.sort((a, b) => a.at - b.at || a.id - b.id); const h = timers[0]; if (!h || h.at > end) break; timers.shift(); t = h.at; h.fn(); await flush(); }
            t = end; await flush();
        },
    };
}
const RUN_SINCE = T0 - HOUR;                         // 그 세션이 일을 시작한 시각
const RUN = 'ar-run-1';
const prJson = (o = {}) => Object.assign({ number: 9, title: '자동 반영 PR', state: 'open', merged: false, mergeable: true, created_at: new Date(T0 - 10 * MIN).toISOString(), body: '자동 반영\n\nnariya-run: ' + RUN,
    base: { ref: 'main' }, head: { ref: 'claude/youthful-gates-x', sha: SHA, repo: { full_name: 'cantatapream/SEAGNAL' } } }, o);
const run = (conclusion, status = 'completed', name = M.REQUIRED_CHECK, extra = {}) => Object.assign({ name, status, conclusion, app: { slug: 'github-actions' }, started_at: new Date(T0 - 5 * MIN).toISOString() }, extra);
const WIKI = ['local_server/knowledge/legal/wiki/statutes/항만법.md', 'local_server/knowledge/legal/raw/항만법/법률.md', 'local_server/knowledge/legal/HANDOFF.md'];
const CTX = (o = {}) => Object.assign({ behindBy: 0, auto: true, files: WIKI, runSince: RUN_SINCE, owner: true, runId: RUN }, o);
/** 가짜 GitHub — gh.pr / gh.runs / gh.files / gh.mainAt / gh.merge / gh.update 를 바꿔 상황을 만든다. */
function fakeGh() {
    const g = async (url, init) => {
        g.calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null, auth: init.headers.Authorization });
        if (g.fail && g.fail(url, init)) return { ok: false, status: g.failStatus || 500, json: async () => ({ message: 'nope' }) };
        if (init.method === 'GET' && /\/pulls\/\d+$/.test(url)) { const k = Number(/\/pulls\/(\d+)$/.exec(url)[1]); return { ok: true, status: 200, json: async () => (g.prBy[k] || g.pr) }; }
        if (init.method === 'GET' && /\/compare\/[0-9a-f]{40}\.\.\.[0-9a-f]{40}$/.test(url)) { const k = /\/compare\/(.+)$/.exec(url)[1]; return { ok: true, status: 200, json: async () => (g.compareBy[k] || { behind_by: g.containBehind }) }; }
        if (init.method === 'PATCH' && /\/pulls\/\d+$/.test(url)) { const c = g.close(JSON.parse(init.body)); return { ok: c.ok, status: c.status, json: async () => ({}) }; }
        if (init.method === 'POST' && /\/issues\/\d+\/comments$/.test(url)) return { ok: true, status: 201, json: async () => ({}) };
        if (init.method === 'GET' && /\/check-runs/.test(url)) {
            const page = Number((/[?&]page=(\d+)/.exec(url) || [])[1] || 1);
            return { ok: true, status: 200, json: async () => ({ total_count: g.runs.length, check_runs: g.runs.slice((page - 1) * 100, page * 100) }) };
        }
        if (init.method === 'GET' && /\/compare\/main\.\.\./.test(url)) return { ok: true, status: 200, json: async () => ({ behind_by: g.behind, ahead_by: g.mainAhead }) };
        if (init.method === 'GET' && /\/files\?/.test(url)) {
            const page = Number((/[?&]page=(\d+)/.exec(url) || [])[1] || 1);
            return { ok: true, status: 200, json: async () => g.files.slice((page - 1) * 100, page * 100).map((f) => (typeof f === 'string' ? { filename: f } : f)) };
        }
        if (init.method === 'PUT' && /\/update-branch$/.test(url)) { const u = g.update(JSON.parse(init.body)); return { ok: u.ok, status: u.status, json: async () => ({}) }; }
        if (init.method === 'PUT' && /\/merge$/.test(url)) { const m = g.merge(JSON.parse(init.body)); if (m.ok) { g.pr = Object.assign({}, g.pr, { merged: true, state: 'closed' }); } return { ok: m.ok, status: m.status, json: async () => m.json }; }
        return { ok: false, status: 404, json: async () => ({}) };
    };
    g.calls = []; g.pr = prJson(); g.prBy = {}; g.compareBy = {}; g.mainAhead = 0; g.containBehind = 0; g.runs = [run(null, 'in_progress')]; g.files = WIKI.slice(); g.behind = 0;
    g.close = () => ({ ok: true, status: 200 });
    g.merge = () => ({ ok: true, status: 200, json: { merged: true } });
    g.update = () => ({ ok: true, status: 202 });
    return g;
}
function fakePush() { const p = async (t, b, d) => { p.sent.push({ t, b, d }); return { sent: 1 }; }; p.sent = []; return p; }
function make(o = {}) {
    const time = o.time || fakeTime(), gh = o.gh || fakeGh(), push = o.push || fakePush(), file = o.file || newFile();
    const m = M.createMerger({ file, now: time.now, setTimer: time.setTimer, clearTimer: time.clearTimer, fetch: gh, push, env: o.env || PROD(), onConflict: o.onConflict || null, onAnswer: o.onAnswer || null });
    return { m, time, gh, push, file };
}
const quiet = async (fn) => { const o = { log: console.log, warn: console.warn, error: console.error }; console.log = console.warn = console.error = () => {}; try { await fn(); } finally { Object.assign(console, o); } };
const merges = (gh) => gh.calls.filter((c) => c.method === 'PUT' && /\/merge$/.test(c.url));
const OWN = { owner: true, runSince: RUN_SINCE };
const TR = (n, needs, extra) => Object.assign({ pr_url: URL(n), run_id: RUN, needs_decision: needs || [] }, extra || {});

(async () => {
    await check('J judge — 공통 조건(열린 PR·main·claude/ 가지·같은 저장소·GitHub Actions 의 필수 검사 success·다른 검사 실패 없음·mergeable·최신 main) · 자동은 결정 필요·범위·주인·시각까지', () => {
        const ok = (pr, runs, c) => M.judge(pr, runs, c || CTX());
        assert.equal(ok(prJson(), [run('success')]).state, 'green');
        assert.equal(ok(prJson(), [run('success')]).sha, SHA);
        assert.equal(ok(prJson({ merged: true }), []).state, 'merged');
        assert.equal(ok(prJson({ state: 'closed' }), []).state, 'closed');
        assert.equal(ok(prJson({ base: { ref: 'dev' } }), [run('success')]).state, 'invalid');
        assert.equal(ok(prJson({ head: { ref: 'feature/x', sha: SHA, repo: { full_name: 'cantatapream/SEAGNAL' } } }), [run('success')]).state, 'invalid');
        assert.equal(ok(prJson({ head: { ref: 'claude/x', sha: SHA, repo: { full_name: 'evil/SEAGNAL' } } }), [run('success')]).state, 'invalid', '포크');
        assert.equal(ok(prJson(), []).state, 'missing');
        assert.equal(ok(prJson(), [run('success', 'completed', M.REQUIRED_CHECK, { app: { slug: 'evil-app' } })]).state, 'missing', '이름만 같은 다른 앱의 검사는 인정 안 함');
        assert.equal(ok(prJson(), [run(null, 'in_progress')]).state, 'pending');
        assert.equal(ok(prJson(), [run('success'), run(null, 'queued', '다른 검사')]).state, 'pending');
        assert.equal(ok(prJson(), [run('failure')]).state, 'failed');
        assert.equal(ok(prJson(), [run('success'), run('cancelled', 'completed', '다른 검사')]).state, 'failed');
        assert.equal(ok(prJson(), [run('skipped')]).state, 'skipped', '필수 검사가 skipped 면 사람 몫(30분·3시간 헛기다리지 않게)');
        assert.equal(ok(prJson({ mergeable: false }), [run('success')]).state, 'conflict');
        assert.equal(ok(prJson({ mergeable: null, mergeable_state: 'dirty' }), [run('success')]).state, 'conflict', 'mergeable 이 아직 null 이어도 mergeable_state dirty 면 충돌(PR #1485)');
        assert.equal(ok(prJson({ mergeable: false, mergeable_state: 'dirty' }), []).state, 'conflict', '충돌한 PR 은 검사가 안 붙는다 — 「검사 없음」보다 충돌이 먼저(PR #1497)');
        assert.equal(ok(prJson({ mergeable: null, mergeable_state: 'unknown' }), []).state, 'pending', '충돌인지 아직 모르면 「검사 없음」 30분을 세지 않음(PR #1497)');
        assert.equal(ok(prJson({ mergeable: null }), [run('success')]).state, 'pending');
        assert.equal(ok(prJson(), [run('success'), run('skipped', 'completed', '다른 검사')]).state, 'green');
        assert.equal(ok(prJson(), [run('success')], CTX({ behindBy: 2 })).state, 'stale', 'PR 가지가 main 보다 뒤처지면 stale(재검토 중-C — 커밋 시각이 아니라 compare behind_by)');
        assert.equal(ok(prJson(), [run('success')], CTX({ behindBy: undefined })).state, 'error', 'main 과의 차이를 모르면 머지 안 함');
        assert.equal(ok(prJson({ body: '표식 없음' }), [run('success')]).state, 'foreign', 'PR 본문에 그 run 의 표식이 없으면 자동 아님(재검토 중-D)');
        assert.equal(ok(prJson({ body: 'nariya-run: ar-other' }), [run('success')]).state, 'foreign', '다른 run 의 표식');
        // 자동만
        assert.equal(ok(prJson(), [run('success')], CTX({ files: WIKI.concat(['local_server/routes/legal.js']) })).state, 'scope', '서버 코드');
        assert.equal(ok(prJson(), [run('success')], CTX({ files: ['.github/workflows/verify-all-gate.yml'] })).state, 'scope', '워크플로');
        assert.equal(ok(prJson(), [run('success')], CTX({ files: ['scripts/refactor/verify_all.sh'] })).state, 'scope', '검사 본체');
        assert.equal(ok(prJson(), [run('success')], CTX({ files: ['local_server/knowledge/legal/_dashboard/loop/baseline/byl_line_ready.json'] })).state, 'scope', '기준선');
        assert.equal(ok(prJson(), [run('success')], CTX({ files: ['local_server/knowledge/legal/wiki/x.js'] })).state, 'scope', '허용 경로라도 코드 파일은 안 됨');
        assert.equal(ok(prJson(), [run('success')], CTX({ files: WIKI.concat(['local_server/knowledge/legal/_legacy/선박교통관제에관한법률/20250621/시행령.txt', 'local_server/knowledge/legal/_dashboard/collect_approved_report.json', 'local_server/knowledge/legal/_dashboard/index.json']) })).state, 'green', '옛 판 보관·수집 보고서·위키 목록은 허용(2026-11-18 PR #1485)');
        assert.equal(ok(prJson(), [run('success')], CTX({ files: ['local_server/knowledge/legal/_legacy/x/run.py'] })).state, 'scope', '옛 판 보관 자리라도 코드 파일은 안 됨');
        assert.equal(ok(prJson(), [run('success')], CTX({ filesTruncated: true })).state, 'scope');
        assert.equal(ok(prJson(), [run('success')], CTX({ owner: false })).state, 'foreign', '잠금 주인이 아닌 run(적대검증 C#상-2)');
        assert.equal(ok(prJson({ created_at: new Date(RUN_SINCE - MIN).toISOString() }), [run('success')]).state, 'foreign', '세션 시작 전에 있던 PR');
        assert.equal(ok(prJson({ body: '' }), [run('success')], CTX({ auto: false, files: ['local_server/routes/legal.js'], owner: false, runId: null })).state, 'green', '버튼(사람)은 범위·주인·표식 조건 없음');
    });

    await check('T track — 주인·결정 필요 0건·열쇠 → auto · 그 밖은 human(까닭) · 이미 맡은 PR 에 결정 필요가 오면 사람 몫으로 내림 · 다른 저장소 주소 거절', async () => {
        const c = make();
        assert.deepEqual(c.m.track(TR(9, [], { summary: '개정 3건' }), OWN), { tracked: true, mode: 'auto', why: undefined, how: undefined, status: 'waiting' });
        assert.equal(c.m.track({ pr_url: URL(10), needs_decision: ['폴더 결정'] }, OWN).mode, 'human');
        const f = c.m.track({ pr_url: URL(11), needs_decision: [] }, {});
        assert.equal(f.mode, 'human'); assert.ok(/잠금 주인/.test(f.why), '주인 아님 → 사람 몫');
        assert.equal(c.m.track({ pr_url: 'https://github.com/evil/SEAGNAL/pull/1' }, OWN).tracked, false);
        const u = c.m.track({ pr_url: URL(9), needs_decision: ['사장님 판단 필요'] }, {});
        assert.equal(u.updated, true); assert.equal(u.mode, 'human');
        const p9 = c.m.list().prs.find((p) => p.number === 9);
        assert.equal(p9.status, 'waiting', '검사는 계속 지켜본다(2026-11-18)'); assert.equal(p9.mode, 'human'); assert.deepEqual(p9.needs, ['사장님 판단 필요'], '적대검증 C#중-4');
        await quiet(() => c.time.advance(10 * MIN));
        assert.equal(merges(c.gh).length, 0, '내린 뒤엔 자동 머지 안 함');
        const e = make({ env: { FLY_APP_NAME: 'seagnal-server' } });
        const t = e.m.track({ pr_url: URL(12), needs_decision: [] }, OWN);
        assert.equal(t.mode, 'human'); assert.equal(t.how, 'secrets', '열쇠 없으면 자동 아님');
    });

    await check('A1 자동 머지 — 진행 중이면 5분마다 · 초록 → 검사한 sha 로 머지 · 푸시 「자동 머지 완료 · 배포 시작」', async () => {
        const c = make();
        c.m.track(TR(9, [], { summary: '개정 3건 반영' }), OWN);
        await quiet(() => c.time.advance(5 * MIN));
        assert.equal(merges(c.gh).length, 0); assert.equal(c.m.list().prs[0].check.state, 'pending');
        c.gh.runs = [run('success')];
        await quiet(() => c.time.advance(5 * MIN));
        assert.equal(merges(c.gh).length, 1);
        assert.deepEqual(merges(c.gh)[0].body, { sha: SHA, merge_method: 'merge' });
        assert.equal(merges(c.gh)[0].auth, 'Bearer ghp_test');
        assert.equal(c.m.list().prs[0].status, 'merged'); assert.equal(c.m.list().prs[0].mergedBy, 'auto');
        assert.ok(/자동 머지 완료 · 배포 시작/.test(c.push.sent[0].t));
        await quiet(() => c.time.advance(30 * MIN));
        assert.equal(merges(c.gh).length, 1);
    });

    await check('A2 범위 밖 파일·주인 아님 → 첫 확인에서 바로 사람 몫 + 「앱에서 머지 버튼」 푸시 · 머지 안 함', async () => {
        const c = make(); c.gh.runs = [run('success')]; c.gh.files = WIKI.concat(['local_server/services/nariya_pr_merge.js']);
        c.m.track(TR(9), OWN); await quiet(() => c.time.advance(5 * MIN));
        assert.equal(merges(c.gh).length, 0); assert.equal(c.m.list().prs[0].status, 'needs_human'); assert.equal(c.m.list().prs[0].how, 'button');
        assert.ok(/앱에서 머지 버튼을 눌러 주세요/.test(c.push.sent[0].t) && /위키·원문 밖 파일/.test(c.push.sent[0].b) && /「자동반영」 방/.test(c.push.sent[0].b));
        assert.ok(!/local_server|http|PR #/.test(c.push.sent[0].t + c.push.sent[0].b), '푸시에는 파일 경로·주소를 안 넣는다: ' + c.push.sent[0].b);
        // 범위 밖이지만 검사가 아직 도는 중 → 푸시 없이 지켜보다가 초록이 되면 그때 「머지 버튼」
        const d = make(); d.gh.runs = [run(null, 'in_progress')]; d.gh.files = WIKI.concat(['local_server/server.js']);
        d.m.track(TR(9), OWN); await quiet(() => d.time.advance(5 * MIN));
        assert.equal(d.push.sent.length, 0, '검사 중에는 「머지 버튼」 푸시를 안 보낸다(2026-11-18 사용자 — 가 보니 잠겨 있었다)');
        assert.equal(d.m.list().prs[0].status, 'waiting'); assert.equal(d.m.list().prs[0].mode, 'human');
        d.gh.runs = [run('success')]; await quiet(() => d.time.advance(5 * MIN));
        assert.equal(d.push.sent.length, 1); assert.ok(/앱에서 머지 버튼을 눌러 주세요/.test(d.push.sent[0].t)); assert.equal(d.push.sent[0].d.ready, 'true');
        assert.equal(merges(d.gh).length, 0, '사람 몫은 자동 머지 안 함');
    });

    await check('H 사람 몫(결정 필요) PR — 검사 중엔 푸시 없음 · 초록이면 「머지 버튼」 푸시 1번(까닭 = 결정 필요 N건) · 실패 뒤 다시 초록이어도 같은 까닭 · 3시간 넘으면 「확인 필요」(버튼 안내 아님)', async () => {
        const c = make(); c.gh.runs = [run(null, 'in_progress')];
        assert.equal(c.m.track(TR(10, ['고시 폴더', '승격 여부']), OWN).mode, 'human');
        assert.equal(c.m.list().prs[0].status, 'waiting');
        await quiet(() => c.time.advance(15 * MIN));
        assert.equal(c.push.sent.length, 0);
        c.gh.runs = [run('success')]; await quiet(() => c.time.advance(5 * MIN));
        assert.equal(c.push.sent.length, 1); assert.equal(c.m.list().prs[0].status, 'needs_human');
        assert.ok(/앱에서 머지 버튼을 눌러 주세요/.test(c.push.sent[0].t) && /검사를 통과했습니다/.test(c.push.sent[0].b) && /결정 필요 2건/.test(c.push.sent[0].b), c.push.sent[0].b);
        await quiet(() => c.time.advance(HOUR)); assert.equal(c.push.sent.length, 1, '한 번만'); assert.equal(merges(c.gh).length, 0);
        const d = make(); d.gh.runs = [run('failure')];
        d.m.track(TR(11, ['x']), OWN); await quiet(() => d.time.advance(5 * MIN));
        assert.equal(d.m.list().prs[0].status, 'failed_checks'); assert.ok(/검사 실패/.test(d.push.sent[0].t));
        d.gh.runs = [run('success')]; await quiet(() => d.time.advance(30 * MIN));
        assert.ok(/앱에서 머지 버튼/.test(d.push.sent[1].t) && /결정 필요 1건/.test(d.push.sent[1].b), d.push.sent[1].b);
        // 적대검증 중1 — 초록 뒤(needs_human) 다른 run 이 같은 PR 로 다시 done → 다시 지켜보다 초록이면 한 번 더 알림
        c.gh.runs = [run(null, 'in_progress')];
        const re = c.m.track({ pr_url: URL(10), run_id: 'ar-2', needs_decision: ['새 결정'] }, {});
        assert.equal(re.status, 'waiting'); assert.equal(c.m.list().prs[0].status, 'waiting');
        await quiet(() => c.time.advance(10 * MIN)); assert.equal(c.push.sent.length, 1, '검사 중엔 조용');
        c.gh.runs = [run('success')]; await quiet(() => c.time.advance(5 * MIN));
        assert.equal(c.push.sent.length, 2); assert.ok(/결정 필요 3건/.test(c.push.sent[1].b), c.push.sent[1].b); assert.equal(merges(c.gh).length, 0);
        // 적대검증 하3 — 괄호 속 영문 표식이 잘려 남지 않는다
        const f = make(); f.gh.runs = [run('success')]; f.gh.pr = prJson({ body: '표식 없음' });
        f.m.track(TR(13), OWN); await quiet(() => f.time.advance(5 * MIN));
        assert.ok(/표식이 없음\)/.test(f.push.sent[0].b) && !/nariya-run/.test(f.push.sent[0].b), f.push.sent[0].b);
        // 적대검증 하4 — 검사 실패가 24시간 이어지면 조용히 멈추지 않고 「확인 필요」로 넘긴다
        const g = make(); g.gh.runs = [run('failure')];
        g.m.track(TR(14, ['x']), OWN); await quiet(() => g.time.advance(25 * HOUR));
        assert.equal(g.m.list().prs[0].status, 'needs_human'); assert.ok(/24시간/.test(g.push.sent[g.push.sent.length - 1].b) && /확인 필요/.test(g.push.sent[g.push.sent.length - 1].t));
        const e = make(); e.gh.runs = [run(null, 'in_progress')];
        e.m.track(TR(12, ['x']), OWN); await quiet(() => e.time.advance(3 * HOUR + 10 * MIN));
        assert.equal(e.push.sent.length, 1); assert.ok(/확인 필요/.test(e.push.sent[0].t) && !/머지 버튼을 눌러/.test(e.push.sent[0].t), e.push.sent[0].t);
    });

    await check('A3 검사 실패 → failed_checks + 푸시 · 30분마다 계속 보다가 다시 돌려 초록이 되면 자동 머지(적대검증 C#중-2) · 24시간 뒤엔 그만', async () => {
        const c = make(); c.gh.runs = [run('failure')];
        c.m.track(TR(9), OWN);
        await quiet(() => c.time.advance(5 * MIN));
        assert.equal(c.m.list().prs[0].status, 'failed_checks'); assert.ok(/검사 실패 · 자동 머지 안 함/.test(c.push.sent[0].t) && /머지 버튼이 잠깁니다/.test(c.push.sent[0].b));
        await quiet(() => c.time.advance(HOUR)); assert.equal(c.push.sent.length, 1, '실패 푸시는 한 번');
        c.gh.runs = [run('success')];
        await quiet(() => c.time.advance(30 * MIN));
        assert.equal(merges(c.gh).length, 1); assert.equal(c.m.list().prs[0].status, 'merged');
        const d = make(); d.gh.runs = [run('failure')];
        d.m.track(TR(9), OWN); await quiet(() => d.time.advance(25 * HOUR));
        const n = d.gh.calls.length; await quiet(() => d.time.advance(5 * HOUR)); assert.equal(d.gh.calls.length, n, '24시간 뒤엔 안 봄');
    });

    await check('A4 main 이 바뀜(stale) → update-branch(expected_head_sha) 한 번 → 다시 검사 · 얹기 거절 → GitHub 몫', async () => {
        const c = make(); c.gh.runs = [run('success')]; c.gh.behind = 3;   // main 이 3커밋 앞섬
        c.m.track(TR(9), OWN);
        await quiet(() => c.time.advance(5 * MIN));
        const up = c.gh.calls.filter((x) => /update-branch$/.test(x.url));
        assert.equal(up.length, 1); assert.deepEqual(up[0].body, { expected_head_sha: SHA }); assert.equal(merges(c.gh).length, 0);
        await quiet(() => c.time.advance(5 * MIN));
        assert.equal(c.gh.calls.filter((x) => /update-branch$/.test(x.url)).length, 1, '같은 head 로는 한 번만');
        c.gh.pr = prJson({ head: { ref: 'claude/youthful-gates-x', sha: SHA2, repo: { full_name: 'cantatapream/SEAGNAL' } } });
        c.gh.behind = 0; c.gh.runs = [run('success')];
        await quiet(() => c.time.advance(5 * MIN));
        assert.equal(merges(c.gh).length, 1); assert.equal(merges(c.gh)[0].body.sha, SHA2, '새 head(main 을 얹은 커밋)로 머지');
        const d = make(); d.gh.runs = [run('success')]; d.gh.behind = 1; d.gh.update = () => ({ ok: false, status: 422 });
        d.m.track(TR(9), OWN); await quiet(() => d.time.advance(5 * MIN));
        assert.equal(d.m.list().prs[0].status, 'needs_human'); assert.equal(d.m.list().prs[0].how, 'github');
    });

    await check('A5 충돌·필수 검사 30분 없음·skipped → GitHub 몫 · 3시간 → 버튼 몫 · 401 → 열쇠 몫(바로) · 머지 거절 → 버튼 몫 · GitHub 에서 먼저 머지 → merged(푸시 없음)', async () => {
        const a = make(); a.gh.runs = [run('success')]; a.gh.pr = prJson({ mergeable: false });
        a.m.track(TR(9), OWN); await quiet(() => a.time.advance(5 * MIN));
        assert.equal(a.m.list().prs[0].how, 'github'); assert.ok(/앱 버튼으로는 풀 수 없습니다/.test(a.push.sent[0].b) && /자동 머지 안 함 · 확인 필요/.test(a.push.sent[0].t));
        const b = make(); b.gh.runs = [];
        b.m.track(TR(9), OWN); await quiet(() => b.time.advance(35 * MIN));
        assert.equal(b.m.list().prs[0].status, 'needs_human'); assert.ok(/30분/.test(b.m.list().prs[0].why));
        const s2 = make(); s2.gh.runs = [run('skipped')];
        s2.m.track(TR(9), OWN); await quiet(() => s2.time.advance(5 * MIN));
        assert.equal(s2.m.list().prs[0].status, 'needs_human'); assert.ok(/돌지 않음/.test(s2.m.list().prs[0].why));
        const c = make();
        c.m.track(TR(9), OWN); await quiet(() => c.time.advance(3 * HOUR + 10 * MIN));
        assert.ok(/3시간/.test(c.m.list().prs[0].why)); assert.equal(c.m.list().prs[0].how, 'button');
        const k = make(); k.gh.fail = (url) => /\/pulls\/9$/.test(url); k.gh.failStatus = 401;
        k.m.track(TR(9), OWN); await quiet(() => k.time.advance(5 * MIN));
        assert.equal(k.m.list().prs[0].how, 'secrets'); assert.ok(/HTTP 401/.test(k.m.list().prs[0].why), '적대검증 C#하-1');
        const d = make(); d.gh.runs = [run('success')]; d.gh.merge = () => ({ ok: false, status: 405, json: { message: 'Base branch was modified' } });
        d.m.track(TR(9), OWN); await quiet(() => d.time.advance(5 * MIN));
        assert.equal(d.m.list().prs[0].how, 'button'); assert.ok(/405/.test(d.m.list().prs[0].why));
        const e = make(); e.gh.pr = prJson({ merged: true, state: 'closed' });
        e.m.track(TR(9), OWN); await quiet(() => e.time.advance(5 * MIN));
        assert.equal(e.m.list().prs[0].status, 'merged'); assert.equal(e.push.sent.length, 0);
    });

    await check('A6 버튼과 5분 확인이 겹쳐도 자동 확인이 멈추지 않는다(적대검증 C#중-1)', async () => {
        const c = make();
        let release; const slow = new Promise((r) => { release = r; });
        const orig = c.gh;
        const gh2 = async (url, init) => { if (init.method === 'GET' && /\/pulls\/9$/.test(url) && gh2.hold) { gh2.hold = false; await slow; } return orig(url, init); };
        gh2.hold = true;
        const m = M.createMerger({ file: newFile(), now: c.time.now, setTimer: c.time.setTimer, clearTimer: c.time.clearTimer, fetch: gh2, push: c.push, env: PROD() });
        m.track(TR(9), OWN);
        const pressing = m.mergeNow(9);                      // GitHub 응답이 늦는 버튼
        await quiet(() => c.time.advance(5 * MIN));          // 그 사이 5분 확인이 울림(busy)
        release(); await quiet(async () => { await pressing; });
        orig.runs = [run('success')];
        await quiet(() => c.time.advance(10 * MIN));
        assert.equal(merges(orig).length, 1, '다시 걸린 확인이 머지');
    });

    await check('M 앱 머지 버튼 — 결정 필요·범위 밖이 있어도 초록이면 머지(sha 고정) · 실패·진행 중 409 · stale 이면 main 얹고 「20분 뒤 다시」 · 맡지 않은 PR 404 · 열쇠 없음 503', async () => {
        const c = make(); c.gh.runs = [run('success')]; c.gh.files = ['local_server/routes/legal.js'];
        c.m.track({ pr_url: URL(10), needs_decision: ['폴더 결정'] }, OWN);
        let r = await c.m.mergeNow(10, '관리자');
        assert.equal(r.ok, true); assert.deepEqual(merges(c.gh)[0].body, { sha: SHA, merge_method: 'merge' });
        assert.equal(c.m.list().prs[0].mergedBy, '관리자');
        r = await c.m.mergeNow(10); assert.equal(r.status, 409); assert.equal(r.state, 'merged');
        const d = make(); d.gh.runs = [run('failure')]; d.m.track({ pr_url: URL(11), needs_decision: ['x'] }, OWN);
        r = await d.m.mergeNow(11); assert.equal(r.state, 'failed'); assert.equal(merges(d.gh).length, 0);
        d.gh.runs = [run(null, 'in_progress')]; r = await d.m.mergeNow(11); assert.equal(r.state, 'pending');
        d.gh.runs = [run('success')]; d.gh.behind = 2; r = await d.m.mergeNow(11);
        assert.equal(r.state, 'stale'); assert.ok(/20분 뒤 다시/.test(r.why)); assert.equal(d.gh.calls.filter((x) => /update-branch$/.test(x.url)).length, 1);
        assert.equal((await d.m.mergeNow(99)).status, 404);
        assert.equal((await d.m.mergeNow(-1)).status, 400);
        const e = make({ env: { FLY_APP_NAME: 'seagnal-server' } }); e.m.track({ pr_url: URL(12), needs_decision: ['x'] }, OWN);
        r = await e.m.mergeNow(12); assert.equal(r.status, 503); assert.equal(e.gh.calls.length, 0);
    });

    await check('R refresh(방 열 때) — 머지 안 된 PR 을 다시 읽어 canMerge·범위 밖 파일·사람이 머지함을 적는다 · 머지는 안 함', async () => {
        const c = make(); c.gh.runs = [run('success')]; c.gh.files = WIKI.concat(['local_server/server.js']);
        c.m.track({ pr_url: URL(10), needs_decision: ['폴더'] }, OWN);
        await quiet(() => c.m.refresh());
        let p = c.m.list().prs[0];
        assert.equal(p.canMerge, true); assert.equal(p.outsideCount, 1); assert.deepEqual(p.outside, ['local_server/server.js']); assert.ok(/「자동반영」 방/.test(p.howText));
        assert.equal(merges(c.gh).length, 0);
        c.gh.runs = [run('failure')]; await quiet(() => c.m.refresh());
        assert.equal(c.m.list().prs[0].canMerge, false);
        c.gh.pr = prJson({ merged: true, state: 'closed' }); await quiet(() => c.m.refresh());
        assert.equal(c.m.list().prs[0].status, 'merged');
    });

    await check('재검토 — 이름 바꾸기는 옛 경로도 봄(중-A) · failed_checks 인 auto PR 에 결정 필요 → 사람 몫(중-B) · stale 이 3시간 넘으면 넘김(중-C) · 사람 몫 PR 이 stale 이어도 버튼이 열림(상-신규)', async () => {
        const a = make(); a.gh.runs = [run('success')];
        a.gh.files = [{ filename: 'local_server/knowledge/legal/wiki/x.md', status: 'renamed', previous_filename: 'local_server/knowledge/legal/_dashboard/loop/pinned/reach_eval_base.json' }];
        a.m.track(TR(9), OWN); await quiet(() => a.time.advance(5 * MIN));
        assert.equal(merges(a.gh).length, 0); assert.equal(a.m.list().prs[0].status, 'needs_human'); assert.ok(/_dashboard\/loop/.test(a.m.list().prs[0].why));
        const b = make(); b.gh.runs = [run('failure')];
        b.m.track(TR(9), OWN); await quiet(() => b.time.advance(5 * MIN));
        assert.equal(b.m.list().prs[0].status, 'failed_checks');
        b.m.track({ pr_url: URL(9), run_id: 'ar-2', needs_decision: ['사장님 판단'] }, {});
        b.gh.runs = [run('success')]; await quiet(() => b.time.advance(HOUR));
        assert.equal(merges(b.gh).length, 0, '결정 필요가 붙은 뒤엔 자동 머지 안 함'); assert.equal(b.m.list().prs[0].status, 'needs_human');
        const c = make(); c.gh.runs = [run('success')]; c.gh.behind = 1;   // update-branch 가 받아들여졌지만 head 가 안 바뀜
        c.m.track(TR(9), OWN); await quiet(() => c.time.advance(3 * HOUR + 10 * MIN));
        assert.equal(c.m.list().prs[0].status, 'needs_human'); assert.ok(/3시간/.test(c.m.list().prs[0].why));
        const n = c.gh.calls.length; await quiet(() => c.time.advance(5 * HOUR)); assert.equal(c.gh.calls.length, n, '넘긴 뒤엔 안 봄');
        const d = make(); d.gh.runs = [run('success')]; d.gh.behind = 4;
        d.m.track(TR(10, ['폴더']), OWN); await quiet(() => d.m.refresh());
        assert.equal(d.m.list().prs[0].canMerge, true); assert.equal(d.m.list().prs[0].check.state, 'stale');
        const r = await d.m.mergeNow(10); assert.equal(r.state, 'stale'); assert.ok(/20분 뒤 다시/.test(r.why));
    });

    await check('C 충돌 — 자동 반영 세션에 풀기를 맡김(같은 head 로는 한 번) · 푸시 없이 지켜봄 · 풀리면 하던 대로(자동 머지·「머지 버튼」) · 못 풀면·3시간·세션이 거절하면 「GitHub 에서 확인」 · 사람 몫(needs_human)은 방을 열 때 · 담당 없으면 종전대로', async () => {
        const hook = () => { const f = (n) => { f.calls.push(n); return f.reply || { queued: true, locked: false }; }; f.calls = []; return f; };
        // ① 자동 PR: 충돌 → 맡김 → 같은 head 로는 다시 안 맡김 → 세션이 main 을 합쳐 올림(새 head) → 초록 → 자동 머지
        const h1 = hook(), a = make({ onConflict: h1 }); a.gh.runs = [run('success')]; a.gh.pr = prJson({ mergeable: false, mergeable_state: 'dirty' });
        a.m.track(TR(9), OWN); await quiet(() => a.time.advance(5 * MIN));
        assert.deepEqual(h1.calls, [9]); assert.equal(a.m.list().prs[0].status, 'conflict_fixing'); assert.equal(a.push.sent.length, 0, '맡길 때는 푸시 없음');
        assert.deepEqual(a.m.conflicts(), [{ number: 9, branch: 'claude/youthful-gates-x', pr_url: URL(9) }]);
        await quiet(() => a.time.advance(30 * MIN)); assert.deepEqual(h1.calls, [9], '같은 head 로는 한 번만');
        a.gh.pr = prJson({ head: { ref: 'claude/youthful-gates-x', sha: SHA2, repo: { full_name: 'cantatapream/SEAGNAL' } } });
        await quiet(() => a.m.conflictResult(['9'], [])); await quiet(() => a.time.advance(MIN));
        assert.equal(merges(a.gh).length, 1); assert.equal(merges(a.gh)[0].body.sha, SHA2); assert.equal(a.m.list().prs[0].status, 'merged');
        // ② 사람 몫(결정 필요): 지켜보던 중 충돌 → 맡김 → 풀린 뒤 초록이면 「머지 버튼」 푸시(결정 필요 까닭 그대로)
        const h2 = hook(), b = make({ onConflict: h2 }); b.gh.runs = [run('success')]; b.gh.pr = prJson({ mergeable: null, mergeable_state: 'dirty' });
        b.m.track(TR(10, ['고시 폴더']), OWN); await quiet(() => b.time.advance(5 * MIN));
        assert.deepEqual(h2.calls, [10]); assert.equal(b.push.sent.length, 0);
        b.gh.pr = prJson({ number: 10, head: { ref: 'claude/youthful-gates-x', sha: SHA2, repo: { full_name: 'cantatapream/SEAGNAL' } } }); await quiet(() => b.time.advance(5 * MIN));
        assert.equal(b.push.sent.length, 1); assert.ok(/앱에서 머지 버튼/.test(b.push.sent[0].t) && /결정 필요 1건/.test(b.push.sent[0].b), b.push.sent[0].b); assert.equal(merges(b.gh).length, 0);
        // ③ 세션이 못 풂(다른 파일도 겹침) → 「GitHub 에서 확인」
        const h3 = hook(), c = make({ onConflict: h3 }); c.gh.runs = [run('success')]; c.gh.pr = prJson({ mergeable: false });
        c.m.track(TR(11), OWN); await quiet(() => c.time.advance(5 * MIN)); await quiet(() => c.m.conflictResult([], ['11']));
        assert.equal(c.m.list().prs[0].status, 'needs_human'); assert.equal(c.m.list().prs[0].how, 'github'); assert.ok(/다른 파일도 겹쳐/.test(c.push.sent[0].b), c.push.sent[0].b);
        // ④ 3시간 그대로 → 넘김 · ⑤ 세션이 이미 「못 푼다」고 남긴 PR(seen) → 바로 넘김
        const d = make({ onConflict: hook() }); d.gh.runs = [run('success')]; d.gh.pr = prJson({ mergeable: false });
        d.m.track(TR(12), OWN); await quiet(() => d.time.advance(3 * HOUR + 10 * MIN));
        assert.equal(d.m.list().prs[0].status, 'needs_human'); assert.ok(/3시간/.test(d.m.list().prs[0].why));
        const h5 = hook(); h5.reply = { queued: false, locked: false, seen: 1 }; const e = make({ onConflict: h5 }); e.gh.runs = [run('success')]; e.gh.pr = prJson({ mergeable: false });
        e.m.track(TR(13), OWN); await quiet(() => e.time.advance(5 * MIN));
        assert.equal(e.m.list().prs[0].how, 'github'); assert.ok(/풀지 못함/.test(e.m.list().prs[0].why), e.m.list().prs[0].why);
        // ⑥ 사람 몫(needs_human — 이미 「머지 버튼」 차례)이 충돌이면 방을 열 때 맡김
        const h6 = hook(), g = make({ onConflict: h6 }); g.gh.runs = [run('success')];
        g.m.track(TR(14, ['x']), OWN); await quiet(() => g.time.advance(5 * MIN)); assert.equal(g.m.list().prs[0].status, 'needs_human');
        g.gh.pr = prJson({ mergeable: false, mergeable_state: 'dirty' }); await quiet(() => g.m.refresh());
        assert.deepEqual(h6.calls, [14]); assert.equal(g.m.list().prs[0].status, 'conflict_fixing');
        // ⑦ 담당이 없으면 종전대로(「GitHub 에서 확인」)
        const k = make(); k.gh.runs = [run('success')]; k.gh.pr = prJson({ mergeable: false });
        k.m.track(TR(15), OWN); await quiet(() => k.time.advance(5 * MIN)); assert.equal(k.m.list().prs[0].how, 'github');
        // 적대검증 상1 — 2시간 50분 뒤에 풀려도 3시간 상한은 푼 때부터(곧바로 넘기지 않음)
        const r1 = make({ onConflict: hook() }); r1.gh.runs = [run('success')]; r1.gh.pr = prJson({ mergeable: false });
        r1.m.track(TR(16), OWN); await quiet(() => r1.time.advance(2 * HOUR + 50 * MIN));
        r1.gh.pr = prJson({ head: { ref: 'claude/youthful-gates-x', sha: SHA2, repo: { full_name: 'cantatapream/SEAGNAL' } } }); r1.gh.runs = [run(null, 'in_progress')];
        await quiet(() => r1.time.advance(20 * MIN)); assert.equal(r1.m.list().prs[0].status, 'waiting', '푼 뒤 지켜보기 다시 시작'); assert.equal(r1.push.sent.length, 0);
        r1.gh.runs = [run('success')]; await quiet(() => r1.time.advance(5 * MIN)); assert.equal(merges(r1.gh).length, 1, '초록이면 자동 머지');
        // 적대검증 상2 — 충돌 푸는 중에 결정 필요가 더해지면 자동 머지 안 함
        const r2 = make({ onConflict: hook() }); r2.gh.runs = [run('success')]; r2.gh.pr = prJson({ mergeable: false });
        r2.m.track(TR(17), OWN); await quiet(() => r2.time.advance(5 * MIN));
        r2.m.track({ pr_url: URL(17), run_id: 'ar-2', needs_decision: ['사장님 판단'] }, {});
        r2.gh.pr = prJson({ head: { ref: 'claude/youthful-gates-x', sha: SHA2, repo: { full_name: 'cantatapream/SEAGNAL' } } }); await quiet(() => r2.time.advance(10 * MIN));
        assert.equal(merges(r2.gh).length, 0); assert.equal(r2.m.list().prs[0].status, 'needs_human'); assert.ok(/앱에서 머지 버튼/.test(r2.push.sent[0].t));
        // 적대검증 중1 — 같은 head 에서 GitHub 가 아직 계산 중(null)이면 풀린 것이 아님 · 세션을 다시 깨우지 않음
        const h7 = hook(), r3 = make({ onConflict: h7 }); r3.gh.runs = [run('success')]; r3.gh.pr = prJson({ mergeable: false });
        r3.m.track(TR(18), OWN); await quiet(() => r3.time.advance(5 * MIN));
        r3.gh.pr = prJson({ mergeable: null }); await quiet(() => r3.time.advance(5 * MIN)); assert.equal(r3.m.list().prs[0].status, 'conflict_fixing');
        r3.gh.pr = prJson({ mergeable: false }); await quiet(() => r3.time.advance(5 * MIN)); assert.deepEqual(h7.calls, [18], '같은 head 로는 한 번');
        // 적대검증 중2 — 「GitHub 에서 확인」으로 넘긴 충돌 PR 은 방을 열어도 다시 맡기지·푸시하지 않음
        const h8 = hook(), r4 = make({ onConflict: h8 }); r4.gh.runs = [run('success')]; r4.gh.pr = prJson({ mergeable: false });
        r4.m.track(TR(19), OWN); await quiet(() => r4.time.advance(5 * MIN)); await quiet(() => r4.m.conflictResult([], ['19']));
        const sent0 = r4.push.sent.length; for (let i = 0; i < 3; i++) await quiet(() => r4.m.refresh());
        assert.equal(r4.push.sent.length, sent0); assert.deepEqual(h8.calls, [19]);
        // PR #1497 — 고침 전 「필수 검사 30분 없음」으로 GitHub 몫이 된 충돌 PR 도, 충돌 풀기를 맡긴 적이 없으면 방을 열 때 맡긴다
        const h9 = hook(), r6 = make({ onConflict: h9 }); r6.gh.runs = [run('success')];
        r6.m.track(TR(21), OWN); await quiet(() => r6.time.advance(5 * MIN));   // 초록 → 자동 머지 전에 시험용으로 상태를 바꿔 둔다
        const st6 = r6.m._state().prs.find((x) => x.number === 21); st6.status = 'needs_human'; st6.mode = 'human'; st6.how = 'github'; st6.why = '필수 검사가 30분 동안 붙지 않았습니다';
        r6.gh.pr = prJson({ mergeable: false, mergeable_state: 'dirty' }); await quiet(() => r6.m.refresh());
        assert.deepEqual(h9.calls, [21]); assert.equal(r6.m.list().prs[0].status, 'conflict_fixing');
        st6.outsideCount = '2'; r6.gh.pr = prJson({ head: { ref: 'claude/youthful-gates-x', sha: SHA2, repo: { full_name: 'cantatapream/SEAGNAL' } } }); r6.gh.runs = [run('success')];
        const sent6 = r6.push.sent.length; await quiet(() => r6.time.advance(6 * MIN)); assert.equal(r6.push.sent.length, sent6 + 1); const last6 = r6.push.sent[r6.push.sent.length - 1];
        assert.ok(/앱에서 머지 버튼/.test(last6.t) && /위키·원문 밖 파일/.test(last6.b) && !/30분/.test(last6.b), '풀린 뒤 「머지 버튼」 푸시에 옛 까닭(검사 30분 없음)을 싣지 않음: ' + last6.b);
        // 가지 이름 — 안전한 글자만
        const r5 = make({ onConflict: hook() }); r5.gh.runs = [run('success')]; r5.gh.pr = prJson({ mergeable: false, head: { ref: 'claude/a;id', sha: SHA, repo: { full_name: 'cantatapream/SEAGNAL' } } });
        r5.m.track(TR(20), OWN); await quiet(() => r5.time.advance(5 * MIN)); assert.equal(r5.m.conflicts()[0].branch, null);
    });

    await check('Q 결정 필요 답 — 저장(번호·빈 답·없는 PR 검사, 제어 문자 제거) · 저장하면 세션 깨우기 · 세션 목록 · 처리됨/보류 표시 · 다시 쓰면 처리됨이 지워짐', async () => {
        const woke = []; const c = make({ onAnswer: (id) => woke.push(id) });
        c.m.track(TR(10, ['새 고시 2건 시행 전 보류', '도구를 고칠지']), OWN);
        assert.equal(c.m.answer(10, 5, 'x').status, 400); assert.equal(c.m.answer(10, 0, '  ').status, 400); assert.equal(c.m.answer(99, 0, 'x').status, 404);
        assert.deepEqual(c.m.answer(10, 1, '교집합으로 고쳐 주세요\u202e'), { ok: true });
        let l = c.m.answers(); assert.equal(l.length, 1); assert.deepEqual(woke, [l[0].id]); assert.ok(/^10-1-\d+$/.test(l[0].id), l[0].id);
        assert.deepEqual([l[0].question, l[0].answer], ['도구를 고칠지', '교집합으로 고쳐 주세요']);
        assert.deepEqual(c.m.list().prs[0].answers, [null, { text: '교집합으로 고쳐 주세요', at: c.m.list().prs[0].answers[1].at, handled: false, deferred: false }]);
        const v1 = l[0].id;
        c.m.answersResult([v1], []); assert.equal(c.m.answers().length, 0); assert.equal(c.m.list().prs[0].answers[1].handled, true);
        await quiet(() => c.time.advance(MIN));
        c.m.answer(10, 1, '아니요, 지침을 고쳐 주세요'); assert.equal(c.m.list().prs[0].answers[1].handled, false, '다시 쓰면 처리 대기'); assert.equal(c.m.answers().length, 1);
        const v2 = c.m.answers()[0].id; assert.notEqual(v1, v2, '고쳐 쓴 답은 새 일감'); assert.equal(woke[1], v2);
        c.m.answersResult([v1], []); assert.equal(c.m.answers().length, 1, '옛 판 답 처리 보고는 새 답을 「처리됨」으로 찍지 않음(적대검증 중3)');
        c.m.answersResult([], [v2]); assert.equal(c.m.list().prs[0].answers[1].deferred, true); assert.equal(c.m.answers().length, 0);
        // 추천안(needs_options) — 결정 필요와 같은 순서로 저장·목록에 실림, 나중에 더해진 결정 필요도 칸을 맞춤
        const o = make(); o.m.track(Object.assign(TR(12, ['폴더', '도구']), { needs_options: [['A 폴더(추천)', 'B 폴더'], 'bad'] }), OWN);
        assert.deepEqual(o.m.list().prs[0].needOptions, [['A 폴더(추천)', 'B 폴더'], []]);
        o.m.track({ pr_url: URL(12), run_id: 'ar-2', needs_decision: ['새 결정'], needs_options: [['예', '아니요']] }, {});
        assert.deepEqual(o.m.list().prs[0].needOptions, [['A 폴더(추천)', 'B 폴더'], [], ['예', '아니요']]);
        const g = make(); g.gh.pr = prJson({ merged: true, state: 'closed' }); g.m.track(TR(11, ['x']), OWN); await quiet(() => g.m.refresh());
        // 머지된 PR — 머지 시각·「GitHub」 기록 · [확인]으로 목록에서 치움(열린 PR 은 안 됨)
        const gp = g.m.list().prs.find((x) => x.number === 11); assert.equal(gp.status, 'merged'); assert.equal(gp.mergedBy, 'GitHub'); assert.ok(gp.mergedAt);
        assert.equal(c.m.dismiss(10).status, 409, '열린 PR 은 치우지 않음'); assert.equal(g.m.dismiss(99).status, 404);
        assert.deepEqual(g.m.dismiss(11), { ok: true }); assert.equal(g.m.list().prs.some((x) => x.number === 11), false);
        assert.equal(g.m.answer(11, 0, '답').status, 409, '머지·닫힌 PR 에는 답을 받지 않음');
    });

    await check('P 운영 아님이면 GitHub 를 안 부름 · 시작 때 기다리던 PR 확인 되살림 · check-runs 100개 넘으면 다음 쪽까지 · 상태가 파일에 남음', async () => {
        const c = make({ env: { FLY_APP_NAME: 'seagnal-staging', GITHUB_MERGE_TOKEN: 'x' } });
        c.m.track(TR(9), OWN); await quiet(() => c.time.advance(10 * MIN)); await quiet(() => c.m.refresh());
        assert.equal(c.gh.calls.length, 0);
        const time = fakeTime(), gh = fakeGh(); gh.runs = [run('success')];
        const a = make({ time, gh }); a.m.track(TR(9), OWN);
        const b = make({ time, gh, file: a.file });
        assert.equal(b.m.start().waiting, 1);
        await quiet(() => time.advance(MIN));
        assert.equal(merges(gh).length, 1); assert.equal(JSON.parse(fs.readFileSync(a.file, 'utf8')).prs[0].status, 'merged');
        const d = make(); d.gh.runs = [run('success')].concat([...Array(120)].map((_, i) => run('success', 'completed', 'x' + i))).concat([run('failure', 'completed', '맨 끝 실패')]);
        d.m.track(TR(9), OWN); await quiet(() => d.time.advance(5 * MIN));
        assert.equal(merges(d.gh).length, 0, '101번째 뒤의 실패도 본다(적대검증 C#하-3)'); assert.equal(d.m.list().prs[0].status, 'failed_checks');
    });

    await check('B 브리핑 오류 자동 처리 종류(§11.10.59) — 표식 「briefing-autofix: 」 · 허용 파일 5개(검사기·그 시험·처리 완료 기록·설계서·README)만 자동 · 작업 기록·서버 다른 코드·워크플로는 버튼 · 위키 종류는 검사기 코드를 그대로 막음 · 푸시 글은 「AI 브리핑」 탭', async () => {
        const B = M.PROFILES.briefing, EX = 'E20261120-054812', OKF = ['local_server/services/station_briefing_ai.js', 'local_server/scripts/test_station_briefing.js', 'local_server/config/station_briefing_resolved.json', 'client/js/ocean-map/coastal-risk/coastal_safety_forecast.design.md', 'client/js/forecast/station-briefing/README.md'];
        const bpr = (o) => prJson(Object.assign({ body: '자동 처리\n\nbriefing-autofix: ' + EX }, o || {})), bctx = (o) => CTX(Object.assign({ profile: B, files: OKF, runId: EX }, o || {}));
        const DET = OKF.map((f) => ({ filename: f, patch: '@@ -1 +1 @@\n-a\n+b' }));
        assert.equal(M.judge(bpr(), [run('success')], bctx({ details: DET })).state, 'green');
        // 독립 검토(2026-11-20) — 내용 검사 · 표식은 한 줄 전체
        assert.equal(M.judge(bpr(), [run('success')], bctx()).state, 'scope', '바뀐 내용(patch)을 못 읽으면 자동 아님');
        const risky = (line) => M.judge(bpr(), [run('success')], bctx({ details: [{ filename: OKF[0], patch: '@@\n' + line }] }));
        for (const l of ["+const cp = require('child_process');", '+  process.env.X = 1;', "+fetch('https://evil.example/x')", '+eval(s)', "+fs.writeFileSync('a', b)", "+const f = new Function('x')"]) assert.equal(risky(l).state, 'scope', l);
        assert.equal(risky("+const RE = /있었던/; // 'require( 는 지운 줄' 아님").state, 'scope', '주석 속 require( 도 막음(보수적으로)');
        assert.equal(risky("-const x = require('fs');\n+const y = 1;").state, 'green', '지운 줄의 require 는 상관없음');
        assert.equal(M.judge(bpr(), [run('success')], bctx({ details: [{ filename: OKF[1], patch: '@@\n-assert.ok(a);\n-assert.ok(b);\n+assert.ok(a);' }] })).state, 'scope', '시험 단언이 줄면 사람 몫');
        assert.deepStrictEqual(M.briefingContentIssues([{ filename: OKF[2], patch: undefined }]), [], '처리 완료 기록·문서는 내용 검사 안 함');
        assert.equal(M.judge(bpr({ body: '자동\n\nbriefing-autofix: ' + EX + '-2' }), [run('success')], bctx({ details: DET })).state, 'foreign', '같은 초 다른 내보내기(-2)는 앞부분 일치로 통과하지 않음');
        assert.equal(M.judge(bpr({ body: '예시: 「briefing-autofix: ' + EX + '」 를 적는다' }), [run('success')], bctx({ details: DET })).state, 'foreign', '줄 가운데 인용은 표식 아님');
        assert.equal(M.judge(bpr(), [run('success')], bctx({ files: OKF.concat(['local_server/knowledge/legal/HANDOFF.md']) })).state, 'scope', '작업 기록은 허용 밖(충돌 잦음)');
        assert.equal(M.judge(bpr(), [run('success')], bctx({ files: ['local_server/routes/station_briefing.js'] })).state, 'scope', '서버 다른 코드');
        assert.equal(M.judge(bpr(), [run('success')], bctx({ files: ['scripts/refactor/verify_all.sh'] })).state, 'scope', '검사 본체');
        assert.equal(M.judge(bpr(), [run('success')], bctx({ files: [{}] })).state, 'scope', '파일 이름이 글이 아니면 밖');
        assert.equal(M.judge(prJson(), [run('success')], bctx()).state, 'foreign', '위키 표식(nariya-run)은 브리핑 종류에선 표식 아님');
        assert.equal(M.judge(bpr({ body: 'briefing-autofix: E20260101-000000' }), [run('success')], bctx()).state, 'foreign', '다른 내보내기의 표식');
        assert.equal(M.judge(prJson(), [run('success')], CTX({ files: ['local_server/services/station_briefing_ai.js'] })).state, 'scope', '위키 종류는 그대로 — 검사기 코드면 사람 몫');
        assert.equal(M.judge(bpr(), [run('success')], bctx({ files: ['local_server/services/station_briefing_ai.js'], details: DET, behindBy: 1 })).state, 'stale', '공통 조건(최신 main)은 같다');
        // 머지 담당 — 자동 머지 · 푸시 글/종류
        const d = make(); const time = d.time, gh = d.gh, push = d.push, file = newFile();
        const mb = M.createMerger({ profile: B, file, now: time.now, setTimer: time.setTimer, clearTimer: time.clearTimer, fetch: gh, push, env: PROD() });
        gh.pr = bpr(); gh.files = DET.slice(); gh.runs = [run('success')];
        assert.equal(mb.track({ pr_url: URL(9), run_id: EX, needs_decision: [] }, OWN).mode, 'auto');
        await quiet(() => time.advance(5 * MIN));
        assert.equal(merges(gh).length, 1, '조건이 맞으면 자동 머지'); assert.equal(push.sent[0].t, 'AI 브리핑 오류 자동 처리 — 자동 머지 완료 · 배포 시작'); assert.equal(push.sent[0].d.type, 'briefing_pr_merged');
        assert.ok(!fs.existsSync(M.PROFILES.nariya.file) || fs.readFileSync(M.PROFILES.nariya.file, 'utf8').indexOf('briefing-autofix') < 0, '위키 상태 파일에 섞이지 않음');
        const d2 = make(); const mb2 = M.createMerger({ profile: B, file: newFile(), now: d2.time.now, setTimer: d2.time.setTimer, clearTimer: d2.time.clearTimer, fetch: d2.gh, push: d2.push, env: PROD() });
        d2.gh.pr = bpr(); d2.gh.files = DET.concat([{ filename: 'local_server/routes/station_briefing.js', patch: '+x' }]); d2.gh.runs = [run('success')];
        mb2.track({ pr_url: URL(9), run_id: EX, needs_decision: [] }, OWN); await quiet(() => d2.time.advance(5 * MIN));
        assert.equal(merges(d2.gh).length, 0, '허용 밖 파일이면 자동 머지 안 함');
        const last = d2.push.sent[d2.push.sent.length - 1];
        assert.equal(last.t, 'AI 브리핑 오류 자동 처리 — 앱에서 머지 버튼을 눌러 주세요'); assert.ok(/「AI 브리핑」 탭 「오류 자동 처리」 칸/.test(last.b), last.b); assert.equal(last.d.type, 'briefing_pr_needs_human');
        assert.ok(/「AI 브리핑」 탭/.test(mb2.list().prs[0].howText), '카드 안내 글도 브리핑 탭');
    });

    await check('S 30분 다시 읽기(2026-12-05 사용자 「진행」) — 사람 몫 PR 이 나중에 충돌이 나면 방을 열지 않아도 30분 안에 자동 반영 세션에 풀기를 맡긴다 · 되풀이된다', async () => {
        const hook = () => { const f = (n) => { f.calls.push(n); return f.reply || { queued: true, locked: false }; }; f.calls = []; return f; };
        const h = hook(), g = make({ onConflict: h }); g.gh.runs = [run('success')];
        g.m.track(TR(21, ['x']), OWN); await quiet(() => g.time.advance(5 * MIN)); assert.equal(g.m.list().prs[0].status, 'needs_human');
        g.m.start();
        g.gh.pr = prJson({ mergeable: false, mergeable_state: 'dirty' });   // 그 뒤 main 이 움직여 충돌
        await quiet(() => g.time.advance(1 * MIN)); assert.deepEqual(h.calls, [], '켠 직후엔 아직');
        await quiet(() => g.time.advance(2 * MIN)); assert.deepEqual(h.calls, [21], '켠 뒤 2분에 첫 번 — 배포로 자주 다시 켜져도 돈다(독립 검토 B)');
        assert.equal(g.m.statusOf(21), 'conflict_fixing'); assert.equal(g.m.statusOf(999), null);
        const reads = () => g.gh.calls.filter((x) => /\/pulls\/21$/.test(x.url) && x.method === 'GET').length, r0 = reads();
        await quiet(() => g.time.advance(31 * MIN)); assert.ok(reads() > r0, '다음 30분에도 다시 읽는다');
        g.m.start(); const before = g.time.pending(); g.m.start(); assert.equal(g.time.pending(), before, 'start 를 여러 번 불러도 타이머는 하나');
        const k = make({ env: { FLY_APP_NAME: 'seagnal-server' } }); k.m.start(); await quiet(() => k.time.advance(31 * MIN)); assert.equal(k.gh.calls.length, 0, '열쇠가 없으면 GitHub 를 부르지 않는다');
        g.gh.pr = prJson({ mergeable: true }); const r1 = reads(); await quiet(() => g.time.advance(30 * MIN)); assert.ok(reads() > r1, '그 뒤에는 30분마다');
    });

    await check('N (나) 결정 필요가 다 풀리면(답 + 세션 처리) 자동 머지로 되돌림 · 보류·답 하나 남음이면 그대로 · 범위 밖 파일이 섞이면 다시 사람 몫(머지 안 함) — 2026-12-08 사용자 「모두 진행」', async () => {
        const g = make(); g.gh.runs = [run('success')];
        g.m.track(TR(30, ['폴더를 정해 주세요', '같은 문서인가요']), OWN); await quiet(() => g.time.advance(5 * MIN));
        assert.equal(g.m.list().prs[0].status, 'needs_human'); assert.equal(merges(g.gh).length, 0);
        assert.ok(g.m.answer(30, 0, '군산청 폴더').ok); assert.ok(g.m.answer(30, 1, '같은 문서').ok);
        const ids = g.m.answers().map((a) => a.id);
        g.m.answersResult([ids[0]], [ids[1]]);
        assert.equal(g.m.list().prs[0].mode, 'human', '하나가 보류면 그대로 사람 몫');
        assert.ok(g.m.answer(30, 1, '같은 문서로 이어 주세요').ok);
        g.m.answersResult([g.m.answers()[0].id], []);
        const c = g.m.list().prs[0]; assert.equal(c.mode, 'auto'); assert.equal(c.status, 'waiting'); assert.equal(c.why, null);
        await quiet(() => g.time.advance(5 * MIN)); assert.equal(merges(g.gh).length, 1, '되돌린 뒤 초록이면 자동 머지'); assert.equal(merges(g.gh)[0].body.sha, SHA);
        const h = make(); h.gh.runs = [run('success')]; h.gh.files = WIKI.concat(['local_server/routes/legal.js']);
        h.m.track(TR(31, ['x']), OWN); await quiet(() => h.time.advance(5 * MIN));
        h.m.answer(31, 0, '네'); h.m.answersResult([h.m.answers()[0].id], []);
        assert.equal(h.m.list().prs[0].mode, 'auto', '까닭이 결정 필요뿐이었으니 일단 되돌림');
        await quiet(() => h.time.advance(5 * MIN)); assert.equal(merges(h.gh).length, 0, '자동 조건(범위)을 tick 이 다시 봐 머지하지 않음'); assert.equal(h.m.list().prs[0].mode, 'human');
        const k = make(); k.gh.runs = [run('success')];
        k.m.track(TR(32, ['x']), {}); await quiet(() => k.time.advance(5 * MIN));   // 주인 아님
        k.m.answer(32, 0, '네'); k.m.answersResult([k.m.answers()[0].id], []); assert.equal(k.m.list().prs[0].mode, 'human', '잠금 주인 아님이면 되돌리지 않음');
    });

    await check('V 적대검증(2026-12-08) — 대체 실패면 새 PR 은 사람 몫(자동 머지 안 함)·방을 열면 다시 해 봄 · main 합치기 커밋만 다르면 품은 것 · base 는 가장 최근 PR 이 이어받을 수 있을 때만 · 답을 고쳐 쓰면 자동 머지 안 함 · 20건 넘으면 대체 안 함 · 새 PR 이 닫혔으면 대체 안 함 · 대체된 PR 에 온 결정 필요는 새 PR 로', async () => {
        const B = (n, sha, o) => prJson(Object.assign({ number: n, head: { ref: 'claude/autorun-' + n, sha, repo: { full_name: 'cantatapream/SEAGNAL' } } }, o || {}));
        const st = (g, n) => g.m._state().prs.find((p) => p.number === n);
        const mergedOf = (g, n) => merges(g.gh).filter((c) => c.url.endsWith('/pulls/' + n + '/merge')).length;
        // 상1 — 옛 PR 에 결정 필요, 대체 실패 → 새 PR 은 잡아 둔 채 초록이어도 머지 안 함 → 방을 열 때 다시 해서 성공하면 결정 필요가 옮겨 옴
        const g = make(); g.gh.runs = [run('success')];
        g.m.track(TR(40, ['폴더?']), OWN); await quiet(() => g.time.advance(5 * MIN)); assert.equal(st(g, 40).status, 'needs_human');
        g.gh.prBy[40] = B(40, SHA); g.gh.prBy[41] = B(41, SHA2); g.gh.containBehind = 1;
        await quiet(async () => { g.m.track(Object.assign(TR(41, []), { run_id: 'ar-run-2' }), Object.assign({ base: 40 }, OWN)); await flush(); });
        assert.equal(st(g, 41).mode, 'human'); assert.equal(st(g, 41).humanFor, 'supersede'); assert.ok(/다 담지 않음/.test(st(g, 41).supersedeWhy)); assert.notEqual(g.m.statusOf(40), 'superseded');
        await quiet(() => g.time.advance(15 * MIN)); assert.equal(mergedOf(g, 41), 0, '대체 실패한 새 PR 은 자동 머지 안 함');
        g.gh.containBehind = 0; await quiet(() => g.m.refresh());
        assert.equal(g.m.statusOf(40), 'superseded', '방을 열 때 다시 해 봄'); assert.deepEqual(st(g, 41).needs, ['폴더?']); assert.equal(st(g, 41).humanFor, 'needs');
        // 하2 — 대체된 PR 로 다시 done 이 오면 결정 필요는 새 PR 로
        g.m.track(Object.assign(TR(40, ['새 결정?']), { run_id: 'ar-run-3' }), OWN);
        assert.deepEqual(st(g, 41).needs, ['폴더?', '새 결정?']); assert.equal(st(g, 40).needs.length, 1);
        // 상1 — 결정 필요 없는 옛 PR: 실패 → 사람 몫 → 다시 해서 성공하면 자동으로 → 초록이면 자동 머지
        const h = make(); h.gh.runs = [run(null, 'in_progress')];
        const R2 = { body: '자동 반영\n\nnariya-run: ar-run-2' };
        h.m.track(TR(50, []), OWN); h.gh.prBy[50] = B(50, SHA); h.gh.prBy[51] = B(51, SHA2, R2); h.gh.containBehind = 1;
        await quiet(async () => { h.m.track(Object.assign(TR(51, []), { run_id: 'ar-run-2' }), Object.assign({ base: 50 }, OWN)); await flush(); });
        assert.equal(st(h, 51).mode, 'human');
        h.gh.containBehind = 0; await quiet(() => h.m.refresh()); assert.equal(st(h, 51).mode, 'auto'); assert.equal(h.m.statusOf(50), 'superseded');
        h.gh.runs = [run('success')]; h.gh.pr = B(51, SHA2, R2); await quiet(() => h.time.advance(10 * MIN)); assert.equal(mergedOf(h, 51), 1); assert.equal(mergedOf(h, 50), 0);
        // 상1(b) — 옛 PR 에만 main 합치기 커밋(둘째 부모가 main 안)이 있으면 품은 것으로 본다 · 다른 커밋이거나 둘째 부모가 main 밖이면 아니다
        const mk = (msg, ahead) => { const k = make(); k.gh.runs = [run(null, 'in_progress')]; k.m.track(TR(60, []), OWN); k.gh.prBy[60] = B(60, SHA); k.gh.prBy[61] = B(61, SHA2);
            k.gh.compareBy[SHA + '...' + SHA2] = { behind_by: 1 }; k.gh.compareBy[SHA2 + '...' + SHA] = { commits: [{ parents: [{ sha: 'a'.repeat(40) }, { sha: 'b'.repeat(40) }], commit: { message: msg } }] }; k.gh.mainAhead = ahead; return k; };
        for (const [msg, ahead, want] of [["Merge branch 'main' into claude/autorun-60", 0, true], ["Merge remote-tracking branch 'origin/main' into claude/autorun-60", 0, true], ['위키 고침', 0, false], ["Merge branch 'main' into claude/autorun-60", 2, false]]) {
            const k = mk(msg, ahead); await quiet(async () => { k.m.track(Object.assign(TR(61, []), { run_id: 'ar-run-2' }), Object.assign({ base: 60 }, OWN)); await flush(); });
            assert.equal(k.m.statusOf(60) === 'superseded', want, msg + ' / main 밖 ' + ahead);
        }
        // 중1·중5 — base 는 가장 최근 PR 이 이어받을 수 있을 때만(주인 아님이면 null, 더 옛 PR 로 내려가지 않음)
        const b = make(); b.gh.runs = [run(null, 'in_progress')];
        b.m.track(TR(70, []), OWN); assert.equal((await b.m.base()).number, 70);
        b.m.track(Object.assign(TR(71, []), { run_id: 'x' }), {}); assert.equal(await b.m.base(), null, '가장 최근 PR 이 주인 아님 → null');
        // 중2 — (나)로 되돌린 뒤 답을 고쳐 쓰면 자동 머지 안 함
        const q = make(); q.gh.runs = [run(null, 'in_progress')];
        q.m.track(TR(80, ['x']), OWN); q.m.answer(80, 0, '네'); q.m.answersResult([q.m.answers()[0].id], []); assert.equal(st(q, 80).mode, 'auto');
        q.m.answer(80, 0, '아니요 — 다르게'); q.gh.runs = [run('success')];
        await quiet(() => q.time.advance(5 * MIN)); assert.equal(mergedOf(q, 80), 0, '처리 안 된 답이 있으면 자동 머지 안 함'); assert.equal(st(q, 80).mode, 'human');
        // 중3 — 옮기면 20건을 넘으면 대체 안 함
        const o = make(); o.gh.runs = [run(null, 'in_progress')];
        o.m.track(TR(90, ['a', 'b', 'c']), OWN); o.gh.prBy[90] = B(90, SHA); o.gh.prBy[91] = B(91, SHA2);
        await quiet(async () => { o.m.track(Object.assign(TR(91, Array.from({ length: 19 }, (_, i) => 'n' + i)), { run_id: 'ar-run-2' }), Object.assign({ base: 90 }, OWN)); await flush(); });
        assert.notEqual(o.m.statusOf(90), 'superseded'); assert.ok(/20건/.test(st(o, 91).supersedeWhy)); assert.equal(o.gh.calls.filter((c) => c.method === 'PATCH').length, 0);
        // 중4 — 새 PR 이 닫혔거나 main 으로 가지 않으면 대체 안 함
        for (const bad of [{ state: 'closed' }, { base: { ref: 'claude/autorun-92' } }]) {
            const c = make(); c.gh.runs = [run(null, 'in_progress')]; c.m.track(TR(92, []), OWN); c.gh.prBy[92] = B(92, SHA); c.gh.prBy[93] = B(93, SHA2, bad);
            await quiet(async () => { c.m.track(Object.assign(TR(93, []), { run_id: 'ar-run-2' }), Object.assign({ base: 92 }, OWN)); await flush(); });
            assert.notEqual(c.m.statusOf(92), 'superseded', JSON.stringify(bad)); assert.equal(st(c, 93).mode, 'human');
        }
    });

    await check('G (가) 이어받기 — base() 는 가장 최근의 열린 PR 가지 · 새 PR 이 옛 PR 을 다 품으면 옛 PR 을 닫고(superseded) 안 풀린 결정 필요·답을 옮김 · 옛 번호 보고도 새 카드에 반영 · 다 품지 않으면 안 닫음 · 주인 아님이면 대체 안 함', async () => {
        const g = make(); g.gh.runs = [run(null, 'in_progress')];
        assert.equal(await g.m.base(), null, '열린 PR 없으면 null');
        g.m.track(TR(40, ['폴더?', '같은 문서?']), OWN);
        await quiet(() => g.time.advance(5 * MIN));
        const b = await g.m.base(); assert.equal(b.number, 40); assert.equal(b.branch, 'claude/youthful-gates-x'); assert.equal(b.head_sha, SHA);
        g.m.answer(40, 0, '군산청');   // 답했지만 아직 처리 전
        g.gh.prBy[40] = prJson({ number: 40 }); g.gh.prBy[41] = prJson({ number: 41, head: { ref: 'claude/autorun-2', sha: SHA2, repo: { full_name: 'cantatapream/SEAGNAL' } } });
        g.m.track(Object.assign(TR(41, []), { run_id: 'ar-run-2' }), Object.assign({ base: 40 }, OWN));
        await quiet(() => flush());
        const closes = g.gh.calls.filter((c) => c.method === 'PATCH');
        assert.equal(closes.length, 1); assert.ok(/\/pulls\/40$/.test(closes[0].url)); assert.deepEqual(closes[0].body, { state: 'closed' });
        assert.ok(g.gh.calls.some((c) => c.method === 'GET' && c.url.endsWith('/compare/' + SHA + '...' + SHA2)), '옛 head...새 head 로 다 품었는지 봄');
        assert.equal(g.m.statusOf(40), 'superseded'); assert.deepEqual(g.m.latestOf(40), { number: 41, pr_url: URL(41), status: 'waiting' });
        const n41 = g.m.list().prs.find((p) => p.number === 41);
        assert.deepEqual(n41.needs, ['폴더?', '같은 문서?'], '안 풀린 결정 필요를 옮김'); assert.equal(n41.answers[0].text, '군산청'); assert.equal(n41.mode, 'human', '옮겨 온 결정 필요가 있으면 사람 몫');
        assert.equal(g.m.list().prs.find((p) => p.number === 40).supersededBy, 41);
        assert.equal(g.m.answer(40, 1, 'x').status, 409, '닫힌 옛 카드에는 답하지 않음');
        const listed = g.m.answers(); assert.equal(listed.length, 1); assert.equal(listed[0].number, 41, '세션은 새 번호로 꺼내 간다');
        const oldId = '40-0-' + g.m._state().prs.find((p) => p.number === 40).answers[0].at;
        g.m.answersResult([oldId], []);   // 대체 전에 옛 번호로 꺼내 간 세션의 보고
        assert.equal(g.m.list().prs.find((p) => p.number === 41).answers[0].handled, true, '옛 번호 보고가 새 카드에도');
        g.m.answer(41, 1, '같은 문서'); g.m.answersResult([g.m.answers()[0].id], []);
        assert.equal(g.m.list().prs.find((p) => p.number === 41).mode, 'auto', '다 풀리면 새 PR 도 자동으로');
        assert.ok(g.m.dismiss(40).ok, '대체된 카드는 치울 수 있음');
        // 다 품지 않음 → 안 닫음
        const h = make(); h.gh.runs = [run(null, 'in_progress')];
        h.m.track(TR(50, []), OWN); h.gh.prBy[50] = prJson({ number: 50 }); h.gh.prBy[51] = prJson({ number: 51, head: { ref: 'claude/b', sha: SHA2, repo: { full_name: 'cantatapream/SEAGNAL' } } }); h.gh.containBehind = 2;
        await quiet(async () => { h.m.track(Object.assign(TR(51, []), { run_id: 'ar-run-2' }), Object.assign({ base: 50 }, OWN)); await flush(); });
        assert.equal(h.gh.calls.filter((c) => c.method === 'PATCH').length, 0); assert.equal(h.m.statusOf(50), 'waiting');
        assert.ok(/다 담지 않음/.test(h.m.list().prs.find((p) => p.number === 51).supersedeWhy));
        // 주인 아님 → 대체 시도도 안 함
        const k = make(); k.m.track(TR(60, []), OWN); k.m.track(Object.assign(TR(61, []), { run_id: 'x' }), { base: 60 }); await flush();
        assert.equal(k.gh.calls.filter((c) => c.method === 'PATCH').length, 0); assert.equal(k.m.statusOf(60), 'waiting');
        // 운영 아님 → GitHub 를 부르지 않음
        const q = make({ env: {} }); q.m.track(TR(70, []), OWN); q.m.track(Object.assign(TR(71, []), { run_id: 'y' }), Object.assign({ base: 70 }, OWN)); await flush();
        assert.equal(q.gh.calls.length, 0); assert.notEqual(q.m.statusOf(70), 'superseded');
    });

    await check('W 생성 보고서 셋(lint_report·recollect_tier_report·notice_index)은 자동 머지 허용 · 코드·기준값은 그대로 막음', () => {
        assert.deepEqual(M.outsideAuto(['local_server/knowledge/legal/_dashboard/lint_report.json', 'local_server/knowledge/legal/_dashboard/recollect_tier_report.json', 'local_server/knowledge/legal/_dashboard/notice_index.json']), []);
        assert.equal(M.outsideAuto(['local_server/scripts/test_admrul_review.js', 'local_server/knowledge/legal/_dashboard/loop/baseline/silent_catch.json']).length, 2);
    });

    fs.rmSync(tmp, { recursive: true, force: true });
    console.log('\n' + pass + ' PASS / ' + fail + ' FAIL');
    process.exit(fail ? 1 : 0);
})();
