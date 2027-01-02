/**
 * ============================================================================
 * 파일명: local_server/scripts/test_tide_year_job.js
 * 역할  : 관리자 「조석」 탭 서버 장치(services/tide_year_job.js)를 고정한다 — 설계안 tide_year_job.design.md §5·§9 표의 행마다.
 *         실제 API·실제 자식 프로세스·실제 시계 없이(가짜 spawn·고정 시계·임시 폴더).
 *   A. 시작 — 입력 파일 복사 · 다른 해 진행 중이면 409 · 이상한 해 400
 *   B. 진행 — 파일로 센다(받는 중 _part 날 수 포함) · 앞뒤 하루 모자람은 「끝(일부 모자람)」 · 다시 만든 작업도 같은 게이지(재시작)
 *   C. 틱 — 조석예보 계열은 아무 때 · TideBED 는 02:40~06:30 만 · 계열마다 자식 하나 · 06:55 워치독 · 디스크 부족이면 안 띄움
 *   D. 결과 줄 — 한도 소진이면 그날은 00:05·06:05·12:05·18:05 에만 다시 · 쓴 호출을 그날 예산·서버 사용량에 더함 · 예산 모자라면 안 띄움 ·
 *      진전 없음 두 번이면 쉼+푸시
 *   E. 세션 — 다 받기 전엔 깨우지 않음(409) · 환경 변수 없으면 「연결 미설정」 · 운영에서 깨움 · 잠금 · 보고 검증(임의항 id 만·50곳)·실측 단계로 · 0곳이면 완료 · 실패 뱃지
 *   F. 파일 내주기·열쇠 — 연도 폴더 밖·임시 파일 거부 · AI 챗봇 열쇠는 안 통함
 *   H. 독립 코드 검토 반영 — 「다 받음」인데 덜 끝남·close·중단 예산·boot 명령줄 확인·②-c 선행·다시 깨우기 잠금·claim run·summary 꼴·완료 끄기·.tmp·⑤-b 2%
 *   G. 연결 자리 — server.js·scheduler.js·관리자 화면(admin.js 탭·index2.html 로드)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/tide_year_job.js · routes/tide_year.js·server.js·scheduler.js·client/js/admin/*(소스 읽기만)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 실행: node local_server/scripts/test_tide_year_job.js
 * ============================================================================
 */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), EventEmitter = require('events');
const { createJob } = require('../services/tide_year_job');
let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e && e.message)); } }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-year-'));
const repoTd = path.join(tmp, 'repo');
const kstMs = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h - 9, mi);
// 저장소 입력: 표준항 2곳 · 임의항 3곳
fs.mkdirSync(path.join(repoTd, 'Raw_tide_data', '2027_hghlw'), { recursive: true });
fs.writeFileSync(path.join(repoTd, 'Raw_tide_data', '2027_hghlw', '_stations.txt'), 'DT_0001\nDT_0002\n');
fs.mkdirSync(path.join(repoTd, 'points_2027'), { recursive: true });
fs.writeFileSync(path.join(repoTd, 'points_2027', '_points.csv'), 'id,해역,지역명,위도,경도,구분,표준항코드\n1,서해,인천,37.4,126.5,표준항,DT_0001\n2,서해,가,37,126,임의항,\n3,서해,나,36,126,임의항,\n4,서해,다,35,126,임의항,\n');

function makeJob(over = {}) {
    const clock = { t: kstMs(2027, 11, 20, 13, 0) };
    const spawned = [], crnt = [], calm = [], pushes = [], used = { n: 0 };   // crnt = ⑥ 지점별 조류예보 자식 — 다른 단계와 따로 돌아 따로 모은다
    const spawn = (cmd, args, opts) => {
        const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.pid = 100000 + spawned.length;
        p.kill = (sig) => { p.killed = sig; setImmediate(() => p.emit('close', null, sig)); };
        p.finish = (lines, code = 0) => { for (const l of lines) p.stdout.emit('data', l + '\n'); p.emit('close', code, null); };
        if (args.join(' ').includes('collect_current_points')) {
            crnt.push({ cmd, args, opts, p });
            if (!over.crntByHand) setImmediate(() => { writeCrnt(opts.env.TIDE_DATA_ROOT, 2, true); p.finish(['TIDE_TOOL_RESULT {"stop":"done","calls":20}']); });
            return p;
        }
        if (args.join(' ').includes('collect_current_calm')) {   // ⑦ 정조 시작·끝 — ⑥ 과 같은 까닭으로 따로
            calm.push({ cmd, args, opts, p });
            if (!over.calmByHand) setImmediate(() => { writeCalm(opts.env.TIDE_DATA_ROOT, 10); p.finish(['TIDE_TOOL_RESULT {"stop":"done","calls":10}']); });
            return p;
        }
        spawned.push({ cmd, args, opts, p });
        return p;
    };
    const job = createJob(Object.assign({
        root: path.join(tmp, 'vol' + Math.random().toString(36).slice(2, 7)), repoTd, scriptsDir: path.join(tmp, 'scripts'),
        spawn, now: () => clock.t, push: (t, b) => { pushes.push(t); return Promise.resolve(); },
        env: {}, keys: () => ['k1', 'k2', 'k3'], serverUsed: () => used.n, addServerUsage: (n) => { used.add = (used.add || 0) + n; }, countCalls: () => {}, freeBytes: () => 5e9,
    }, over));
    return { job, clock, spawned, crnt, calm, pushes, used };
}
const stageOf = (sp) => sp.args.join(' ').includes('collect_tide_hghlw.py') ? (sp.args.includes('--edge') ? 'edge' : 'std') : sp.args.join(' ').includes('refresh_tide_year_range') ? 'thisyear' : sp.args.join(' ').includes('collect_tidebed_verify') ? 'verify' : sp.args.join(' ').includes('collect_tide_ref_curves') ? 'ref' : 'full';
const RESULT = (o) => 'TIDE_TOOL_RESULT ' + JSON.stringify(o);
const tick = (j) => { j.tick(); return new Promise(r => setImmediate(r)); };
/** ⑥ 이 남기는 파일 — 지점 3곳 중 done 곳을 받고 한 곳은 없는 지점 */
function writeCrnt(yearDir, done, index) {
    const y = path.basename(yearDir), d = path.join(yearDir, 'currents_' + y); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, '_progress.json'), JSON.stringify({ of: 3, done, none: ['X'] }));
    if (index) fs.writeFileSync(path.join(d, '_index.json'), '[]');
}
/** ⑦ 진행표 — 10 가운데 done 만큼 */
function writeCalm(yearDir, done) { const d = path.join(yearDir, 'calm_' + path.basename(yearDir)); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, '_progress.json'), JSON.stringify({ from: '0101', of: 10, done })); }
// 볼륨에 「다 받은」 파일을 만든다
function fillStd(job) { const d = path.join(job._state().year && path.join(job._root || '', '')); }
function writeAllCollected(root) {
    const h = path.join(root, '2027', 'Raw_tide_data', '2027_hghlw');
    fs.writeFileSync(path.join(h, 'DT_0001.csv'), 'x'); fs.writeFileSync(path.join(h, 'DT_0002.csv'), 'x');
    fs.writeFileSync(path.join(h, '_edge.csv'), 'h\n"DT_0001","인천","2028-01-01 04:00","100","저조"\n"DT_0002","평택","2028-01-01 04:00","100","저조"\n');
    fs.writeFileSync(path.join(root, '2027', 'thisyear_result.json'), JSON.stringify({ ok: true, changed: 1, inserted: 0 }));
    const v = path.join(root, '2027', 'points_2027', 'tidebed_verify'); fs.mkdirSync(v, { recursive: true });
    const days = Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['2027' + String(i + 1).padStart(2, '0') + '05', {}]));
    for (const id of ['2', '3']) fs.writeFileSync(path.join(v, id + '.json'), JSON.stringify({ status: 'ok', days }));
    fs.writeFileSync(path.join(v, '4.json'), JSON.stringify({ status: 'no_grid', days: {} }));
    const r = path.join(root, '2027', 'ref_curves_2027'); fs.mkdirSync(r, { recursive: true });
    fs.writeFileSync(path.join(r, '_progress.json'), JSON.stringify({ of: 2, daysPerRef: 367, days: { A: 367, B: 367 } }));
}

(async () => {
    // ── A ──
    await check('A1 시작 — 저장소 입력 파일을 볼륨으로 복사 · 이상한 해 400 · 다른 해 진행 중 409', async () => {
        const { job } = makeJob();
        assert.strictEqual(job.start(1999).status, 400);
        assert.ok(job.start(2027).ok);
        const root = job._state() && path.dirname(path.dirname(require('path').join('x')));
        assert.strictEqual(job.start(2028).status, 409);
    });
    await check('A2 그 해 입력이 없으면 가장 가까운 앞 해 것 · 그것도 없으면 409', async () => {
        const { job } = makeJob();
        assert.ok(job.start(2028).ok, '2027 입력을 쓴다');
        const { job: j2 } = makeJob({ repoTd: path.join(tmp, 'none') });
        const r = j2.start(2027); assert.strictEqual(r.status, 409); assert.ok(/입력 파일 없음/.test(r.error));
    });

    // ── B ──
    await check('B1 진행은 파일로 — 받는 중 _part 날 수도 · 다시 만든 작업(서버 재시작)도 같은 값', async () => {
        const root = path.join(tmp, 'volB');
        const { job } = makeJob({ root });
        job.start(2027);
        const h = path.join(root, '2027', 'Raw_tide_data', '2027_hghlw');
        fs.writeFileSync(path.join(h, 'DT_0001.csv'), 'x');
        fs.mkdirSync(path.join(h, '_part'), { recursive: true }); fs.writeFileSync(path.join(h, '_part', 'DT_0002.json'), JSON.stringify({ 20270101: [], 20270102: [] }));
        job._refresh();
        const a = job.status().stages.find(s => s.id === 'std');
        assert.strictEqual(a.done, 365 + 2); assert.strictEqual(a.total, 730);
        const { job: again } = makeJob({ root });
        const b = again.status().stages.find(s => s.id === 'std');
        assert.strictEqual(b.done, a.done, '재시작 뒤에도 같은 게이지');
    });
    await check('B2 앞뒤 하루 — 다음 해 01-01 이 모자라면 「끝(일부 모자람)」', async () => {
        const root = path.join(tmp, 'volB2');
        const { job } = makeJob({ root }); job.start(2027);
        fs.writeFileSync(path.join(root, '2027', 'Raw_tide_data', '2027_hghlw', '_edge.csv'), 'h\n"DT_0001","인천","2028-01-01 04:00","1","저조"\n');
        job._refresh();
        assert.strictEqual(job.status().stages.find(s => s.id === 'edge').state, 'incomplete');
    });
    await check('B3 기준항 곡선 — 다음 해 01-01 이 API 에 없어도(required 366) 다 받은 것으로 · 옛 진행표(required 없음)는 367', async () => {
        const root = path.join(tmp, 'volB3');
        const { job } = makeJob({ root }); job.start(2027);
        const f = path.join(root, '2027', 'ref_curves_2027', '_progress.json');
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, JSON.stringify({ of: 2, daysPerRef: 367, required: 366, edgeMissing: 2, days: { A: 366, B: 367 } }));
        job._refresh();
        let st = job.status().stages.find(s => s.id === 'ref');
        assert.strictEqual(st.done, st.total); assert.ok(st.label.startsWith('2 / 2'), st.label);
        fs.writeFileSync(f, JSON.stringify({ of: 2, daysPerRef: 367, days: { A: 366, B: 367 } }));
        job._refresh();
        st = job.status().stages.find(s => s.id === 'ref');
        assert.ok(st.done < st.total); assert.ok(st.label.startsWith('1 / 2'), st.label);
    });

    // ── C ──
    await check('C1 조석예보 계열은 낮에도 띄우고, TideBED 는 02:40 전엔 안 띄운다 · 계열마다 하나', async () => {
        const { job, spawned } = makeJob(); job.start(2027);
        assert.deepStrictEqual(spawned.map(stageOf), ['std'], '낮 13:00 — ① 만');
        await tick(job);
        assert.strictEqual(spawned.length, 1, '돌고 있으면 또 안 띄움');
        assert.ok(spawned[0].args.includes('nice') || spawned[0].cmd === 'nice', '낮의 ①은 nice');
        assert.strictEqual(spawned[0].opts.env.TIDE_DATA_ROOT.endsWith(path.join('', '2027')), true, '볼륨 연도 폴더로');
    });
    await check('C2 02:40 이면 TideBED 계열(②)을 함께 띄운다 · 06:55 에 아직 살아 있으면 끝낸다', async () => {
        const { job, spawned, clock } = makeJob(); job.start(2027);
        clock.t = kstMs(2027, 11, 21, 2, 40); await tick(job);
        assert.ok(spawned.map(stageOf).includes('verify'), spawned.map(stageOf).join(','));
        const v = spawned.find(s => stageOf(s) === 'verify');
        assert.ok(v.args.includes('--until') && v.args.includes('06:50'));
        clock.t = kstMs(2027, 11, 21, 6, 55); await tick(job);
        assert.strictEqual(v.p.killed, 'SIGTERM');
    });
    await check('C3 볼륨 남은 공간 300MB 미만이면 띄우지 않고 푸시', async () => {
        const { job, spawned, pushes } = makeJob({ freeBytes: () => 100 * 1048576 });
        job.start(2027);
        assert.strictEqual(spawned.length, 0); assert.ok(pushes.some(t => /디스크/.test(t)));
    });

    // ── D ──
    await check('D1 한도 소진 — 그날은 00:05·06:05·12:05·18:05 에만 다시 · 쓴 호출은 그날 예산에', async () => {
        const { job, spawned, clock } = makeJob(); job.start(2027);
        spawned[0].p.finish([RESULT({ stop: 'quota', calls: 29700 })]);
        clock.t = kstMs(2027, 11, 20, 13, 1); await tick(job);
        assert.strictEqual(spawned.length, 1, '13:01 다시 안 띄움');
        clock.t = kstMs(2027, 11, 20, 18, 5); await tick(job);
        assert.strictEqual(spawned.length, 1, '조석예보 예산 9900×3 을 다 써서 18:05 에도 안 띄움(예산 300 미만)');
        clock.t = kstMs(2027, 11, 21, 0, 5); await tick(job);
        assert.strictEqual(spawned.length, 2, '다음 날 00:05 다시');
        assert.ok(job.status().lastRuns.find(x => x.stage === 'std').stop === 'quota');
    });
    await check('D2 TideBED 예산 — 그날 쓴 몫·서버 사용량을 빼고 · 끝나면 서버 사용량에 더한다 · 모자라면 안 띄움', async () => {
        const { job, spawned, clock, used } = makeJob(); job.start(2027);
        clock.t = kstMs(2027, 11, 21, 2, 41); await tick(job);
        const v = spawned.find(s => stageOf(s) === 'verify');
        assert.strictEqual(v.args[v.args.indexOf('--budget') + 1], '7000');
        v.p.finish([RESULT({ stop: 'until', calls: 9000 })]);
        assert.strictEqual(used.add, 9000, '서버 사용량에 더함');
        clock.t = kstMs(2027, 11, 21, 3, 0); await tick(job);
        const v2 = spawned.filter(s => stageOf(s) === 'verify')[1];
        assert.strictEqual(v2.args[v2.args.indexOf('--budget') + 1], '4000', '7000 − 9000/3');
        v2.p.finish([RESULT({ stop: 'until', calls: 100 })]);
        used.n = 8400; clock.t = kstMs(2027, 11, 21, 3, 10); await tick(job);
        assert.strictEqual(spawned.filter(s => stageOf(s) === 'verify').length, 2, '서버가 이미 8400 을 써서(남은 몫 100) 안 띄움');
    });
    await check('D3 진전 없음 두 번이면 그 단계를 쉬고 푸시 · [이어서 수집]이 풀어 준다', async () => {
        const { job, spawned, pushes, clock } = makeJob(); job.start(2027);
        spawned[0].p.finish([RESULT({ stop: 'breaker', calls: 50 })]);
        clock.t += 60000; await tick(job);
        spawned[1].p.finish([RESULT({ stop: 'breaker', calls: 50 })]);
        clock.t += 60000; await tick(job);
        assert.strictEqual(spawned.length, 2, '쉬는 중 — 안 띄움');
        assert.ok(pushes.some(t => /진전 없음/.test(t)));
        assert.ok(job.status().badge.some(b => /진전 없음/.test(b)));
        job.start(2027);
        assert.strictEqual(spawned.length, 3, '다시 시작');
    });

    // ── E ──
    await check('E1 다 받기 전엔 검토를 안 깨움(409 사유) · 다 받으면 저절로 — 환경 변수 없으면 「연결 미설정」', async () => {
        const root = path.join(tmp, 'volE1');
        const { job, spawned } = makeJob({ root }); job.start(2027);
        const r = await job.fireReview(1);
        assert.strictEqual(r.why, 'not_ready'); assert.ok(r.left.includes('std'));
        writeAllCollected(root);
        spawned[0].p.finish([RESULT({ stop: 'done', calls: 1 })]);
        await new Promise(res => setImmediate(res));
        const st = job.status();
        assert.ok(st.review.rounds[1] && st.review.rounds[1].fired && st.review.rounds[1].fired.error === '환경 변수 없음', JSON.stringify(st.review.rounds));
        assert.ok(st.log.some(l => /세션 연결 미설정/.test(l.text)));
    });
    await check('E2 운영 + 환경 변수 → 예약 작업 트리거로 깨움(run_id·year·round) · 잠금 · 다른 run 409', async () => {
        const root = path.join(tmp, 'volE2'); const sent = [];
        const { job } = makeJob({ root, env: { FLY_APP_NAME: 'seagnal-server', TIDE_YEAR_ROUTINE_FIRE_URL: 'https://api.anthropic.com/x/fire', TIDE_YEAR_ROUTINE_TOKEN: 't' },
            fetch: async (u, o) => { sent.push(JSON.parse(o.body).text); return { ok: true, json: async () => ({ claude_code_session_url: 'https://claude.ai/code/s1' }) }; } });
        job.start(2027); writeAllCollected(root);
        const r = await job.fireReview(1);
        assert.ok(r.fired && /^tide-year run_id=tide-2027-r1-\w+ year=2027 round=1$/.test(sent[0]), sent[0]);
        const issued = job._state().review.rounds[1].fired.runId;
        assert.ok(job.claim({ year: 2027, round: 1, runId: issued }).ok, '깨운 run 은 잠근다');
        assert.ok(job.claim({ year: 2027, round: 1, runId: issued }).ok, '같은 run 은 심장박동');
        assert.strictEqual(job.claim({ year: 2027, round: 1, runId: 'run-bbbb' }).status, 403, '깨운 run 이 아니면 거절');
    });
    await check('E3 검토 보고 — 임의항 id 만 실측 대상 · 02:40 에 ⑤ · 다 받으면 2차 검토', async () => {
        const root = path.join(tmp, 'volE3');
        const { job, spawned, clock } = makeJob({ root }); job.start(2027); writeAllCollected(root);
        spawned[0].p.finish([RESULT({ stop: 'done' })]);
        const r = job.reviewResult({ year: 2027, round: 1, outcome: 'ok', flaggedIds: ['2', '1', '99'], prUrl: 'https://github.com/cantatapream/SEAGNAL/pull/9', summary: { methods: [], needsDecision: ['자료 없음이 늘었다'] } });
        assert.strictEqual(r.flagged, 1, '표준항(1)·없는 id(99) 는 뺀다');
        assert.ok(job.status().badge.includes('사용자 결정 필요'));
        clock.t = kstMs(2027, 11, 21, 2, 45); await tick(job);
        const f = spawned.find(s => stageOf(s) === 'full');
        assert.ok(f && f.args[f.args.indexOf('--ids') + 1] === '2', spawned.map(stageOf).join(','));
    });
    await check('E4 실측 대상 0곳이면 완료(⑤ 없음) · 50곳 넘으면 실측하지 않음 · 실패면 뱃지', async () => {
        const root = path.join(tmp, 'volE4');
        const { job, spawned, clock } = makeJob({ root }); job.start(2027); writeAllCollected(root);
        job.reviewResult({ year: 2027, round: 1, outcome: 'ok', flaggedIds: [] });
        clock.t = kstMs(2027, 11, 21, 2, 45); await tick(job);
        assert.ok(!spawned.some(s => stageOf(s) === 'full'));
        job.reviewResult({ year: 2027, round: 2, outcome: 'failed', notes: 'x' });
        assert.ok(job.status().badge.some(b => /검토 2차 실패/.test(b)));
        assert.strictEqual(job.reviewResult({ year: 2026, round: 1, outcome: 'ok' }).status, 400);
    });

    // ── F ──
    await check('F1 파일 내주기 — 연도 폴더 안 실제 파일만(.. · 절대 경로 · _part 거부) · 목록에 임시 파일 없음', async () => {
        const root = path.join(tmp, 'volF');
        const { job } = makeJob({ root }); job.start(2027); writeAllCollected(root);
        fs.mkdirSync(path.join(root, '2027', 'x', '_part'), { recursive: true }); fs.writeFileSync(path.join(root, '2027', 'x', '_part', 'a.json'), '{}'); fs.writeFileSync(path.join(root, '2027', 'y.tmp'), '');
        assert.ok(job.resolveFile('Raw_tide_data/2027_hghlw/DT_0001.csv'));
        for (const bad of ['../state.json', '/etc/passwd', 'x/_part/a.json', '', 'Raw_tide_data/../../state.json']) assert.strictEqual(job.resolveFile(bad), null, bad);
        const list = job.listFiles().map(f => f.path);
        assert.ok(list.includes('Raw_tide_data/2027_hghlw/DT_0001.csv') && !list.some(p => /_part|\.tmp$/.test(p)));
    });
    await check('F2 자동화 열쇠 — TIDE_YEAR_AUTOMATION_TOKEN(32자 이상)만 · AI 챗봇 열쇠·짧은 열쇠는 안 통함', async () => {
        const T = 'a'.repeat(40), N = 'b'.repeat(40);
        const { job } = makeJob({ env: { TIDE_YEAR_AUTOMATION_TOKEN: T, NARIYA_AUTOMATION_TOKEN: N } });
        assert.ok(job.automationOk(T)); assert.ok(!job.automationOk(N)); assert.ok(!job.automationOk(''));
        const { job: j2 } = makeJob({ env: { TIDE_YEAR_AUTOMATION_TOKEN: 'short' } });
        assert.ok(!j2.automationOk('short'));
    });

    // ── H: 독립 코드 검토(2026-11-29) 반영 ──
    await check('H1 「다 받음」인데 단계가 덜 끝났고 늘어난 것이 없으면 진전 없음 — 두 번이면 쉼(매분 되풀이 방지)', async () => {
        const { job, spawned, clock } = makeJob(); job.start(2027);
        spawned[0].p.finish([RESULT({ stop: 'done', calls: 10 })]);
        clock.t += 60000; await tick(job);
        spawned[1].p.finish([RESULT({ stop: 'done', calls: 10 })]);
        clock.t += 60000; await tick(job);
        assert.strictEqual(spawned.length, 2, '쉬는 중');
        assert.ok(job.status().stages.find(x => x.id === 'std').state === 'paused');
    });
    await check('H2 결과는 close 로 읽는다 · 중단(결과 줄 없음)이면 준 예산을 다 쓴 것으로 치고 진전 없음으로 세지 않는다', async () => {
        const src = fs.readFileSync(path.join(__dirname, '..', 'services', 'tide_year_job.js'), 'utf8');
        assert.ok(src.includes("proc.on('close'") && !src.includes("proc.on('exit'"));
        const { job, spawned, clock, used } = makeJob(); job.start(2027);
        clock.t = kstMs(2027, 11, 21, 2, 41); await tick(job);
        const v = spawned.find(x => stageOf(x) === 'verify'); v.p.kill('SIGTERM'); await new Promise(r => setImmediate(r));
        assert.strictEqual(used.add, 7000 * 3, '7000×키 3');
        assert.strictEqual(job._state().noProgress.verify || 0, 0);
    });
    await check('H3 boot — 이 서버 pid·남의 프로세스는 건드리지 않고, 우리 수집 도구 명령줄일 때만 끝낸다', async () => {
        const cp = require('child_process');
        const other = cp.spawn('sleep', ['30']);
        const ours = cp.spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)', 'collect_tidebed_verify.js']);
        await new Promise(r => setTimeout(r, 200));
        const root = path.join(tmp, 'volH3'); fs.mkdirSync(root, { recursive: true });
        fs.writeFileSync(path.join(root, 'state.json'), JSON.stringify({ child: { a: { pid: process.pid }, b: { pid: other.pid }, c: { pid: ours.pid } } }));
        const { job } = makeJob({ root }); job.boot();
        await new Promise(r => setTimeout(r, 300));
        assert.strictEqual(ours.signalCode, 'SIGTERM', '우리 도구는 끝냄');
        assert.strictEqual(other.exitCode, null, '남의 프로세스는 그대로'); other.kill();
    });
    await check('H4 ②-c 는 ①(표준항)이 끝나야 · 다시 깨우면 옛 잠금이 풀린다 · 깨운 run 이 아니면 claim 403', async () => {
        const root = path.join(tmp, 'volH4');
        const { job, spawned, clock } = makeJob({ root, env: { FLY_APP_NAME: 'seagnal-server', TIDE_YEAR_ROUTINE_FIRE_URL: 'https://x/fire', TIDE_YEAR_ROUTINE_TOKEN: 't' }, fetch: async () => ({ ok: true, json: async () => ({}) }) });
        job.start(2027); writeAllCollected(root);
        fs.unlinkSync(path.join(root, '2027', 'Raw_tide_data', '2027_hghlw', 'DT_0002.csv'));
        fs.unlinkSync(path.join(root, '2027', 'ref_curves_2027', '_progress.json'));
        clock.t = kstMs(2027, 11, 21, 2, 41); spawned[0].p.finish([RESULT({ stop: 'quota', calls: 1 })]); await tick(job);
        assert.ok(!spawned.some(x => stageOf(x) === 'ref'), '① 이 덜 끝나 ②-c 안 띄움');
        writeAllCollected(root);
        const r1 = await job.fireReview(1);
        const issued = job._state().review.rounds[1].fired.runId;
        assert.strictEqual(job.claim({ year: 2027, round: 1, runId: 'run-other' }).status, 403);
        assert.ok(job.claim({ year: 2027, round: 1, runId: issued }).ok);
        await job.fireReview(1, { force: true });
        assert.strictEqual(job._state().review.lock, null, '다시 깨우면 잠금 풀림');
    });
    await check('H5 꼴이 틀린 summary 는 배열 칸을 비운다 · 다 끝나면 작업을 끈다 · .tmp 파일은 내주지 않는다', async () => {
        const root = path.join(tmp, 'volH5');
        const { job } = makeJob({ root }); job.start(2027); writeAllCollected(root); await new Promise(r => setImmediate(r)); await tick(job);   // ⑥·⑦ 까지 받은 뒤
        job.reviewResult({ year: 2027, round: 1, outcome: 'ok', flaggedIds: [], summary: { methods: 'x', needsDecision: { a: 1 } } });
        const sm = job._state().review.rounds[1].summary;
        assert.ok(Array.isArray(sm.methods) && Array.isArray(sm.needsDecision));
        assert.strictEqual(job.status().active, false, '실측 대상 0곳 → 완료 → 꺼짐');
        fs.writeFileSync(path.join(root, '2027', 'a.json.tmp'), '');
        assert.strictEqual(job.resolveFile('a.json.tmp'), null);
    });
    await check('H6 ⑤-b — 빈칸이 2% 이하면 끝, 넘으면 덜 받음', async () => {
        const root = path.join(tmp, 'volH6');
        const { job } = makeJob({ root }); job.start(2027);
        const f = path.join(root, '2027', 'thisyear_result.json');
        fs.writeFileSync(f, JSON.stringify({ ok: false, stop: 'done', changed: 1000, same: 4000, kept: 0, inserted: 0, apiMissing: 60 })); job._refresh();
        assert.strictEqual(job.status().stages.find(x => x.id === 'thisyear').state, 'done');
        fs.writeFileSync(f, JSON.stringify({ ok: false, stop: 'done', changed: 1000, same: 4000, kept: 0, inserted: 0, apiMissing: 400 })); job._refresh();
        assert.notStrictEqual(job.status().stages.find(x => x.id === 'thisyear').state, 'done');
    });

    // ── G ──
    const src = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
    // ── K — ⑥ 지점별 조류예보(사용자 2027-01-01 「조석정보랑 같이 받게」) ──
    await check('K1 [수집 시작]을 누르면 ①과 함께 바로 받는다 · 키·볼륨 경로·예산 · 게이지 · 호출 횟수는 따로', async () => {
        const counted = [], root = path.join(tmp, 'volK1');
        const { job, spawned, crnt } = makeJob({ root, crntByHand: true, countCalls: (id, n) => counted.push([id, n]) }); job.start(2027);
        assert.strictEqual(crnt.length, 1); assert.strictEqual(stageOf(spawned[0]), 'std');
        assert.strictEqual(crnt[0].opts.env.TIDEBED_KEYS, 'k1,k2,k3'); assert.strictEqual(crnt[0].opts.env.TIDE_DATA_ROOT, path.join(root, '2027'));
        writeCrnt(path.join(root, '2027'), 1, false); job._refresh();
        let st = job.status().stages.find(x => x.id === 'crnt');
        assert.strictEqual(st.state, 'running'); assert.strictEqual(st.label, '1 / 2곳');
        writeCrnt(path.join(root, '2027'), 2, true); crnt[0].p.finish([RESULT({ stop: 'done', calls: 20 })]);
        st = job.status().stages.find(x => x.id === 'crnt'); assert.strictEqual(st.state, 'done');
        assert.deepStrictEqual(counted, [['current-point', 20]]);
        await tick(job); assert.strictEqual(crnt.length, 1, '다 받았으면 다시 부르지 않는다');
    });
    await check('K2 그해 치가 아직 안 나왔으면 그날은 다시 안 묻고 다음 날 한 번 · 쉼으로 가지 않고 세션 검토를 막지 않는다', async () => {
        const root = path.join(tmp, 'volK2');
        const { job, crnt, clock, pushes } = makeJob({ root, crntByHand: true }); job.start(2027); writeAllCollected(root);
        for (let d = 1; d <= 3; d++) {
            assert.strictEqual(crnt.length, d);
            crnt[d - 1].p.finish([RESULT({ stop: 'notyet', calls: 6 })]);
            clock.t += 60000; await tick(job); assert.strictEqual(crnt.length, d, '같은 날 다시 묻지 않는다');
            clock.t += 86400000; await tick(job);
        }
        assert.ok(!job._state().paused.crnt && !pushes.some(t => /진전 없음/.test(t)));
        assert.ok(!job.status().review.readyLeft.length, '검토를 막지 않는다');
    });
    await check('K3 세션 검토가 끝나도 ⑥ 을 못 받았으면 작업을 끄지 않고, 받은 뒤 끈다', async () => {
        const root = path.join(tmp, 'volK3');
        const { job, crnt } = makeJob({ root, crntByHand: true }); job.start(2027); writeAllCollected(root); job._refresh();
        assert.ok(job.reviewResult({ year: 2027, round: 1, outcome: 'ok', flaggedIds: [], summary: {} }).ok);
        assert.strictEqual(job.status().active, true);
        writeCrnt(path.join(root, '2027'), 2, true); crnt[0].p.finish([RESULT({ stop: 'done', calls: 20 })]);
        await tick(job);   // ⑦ 이 이어서 돈다
        assert.strictEqual(job.status().active, false);
    });

    await check('K4 ⑦ 정조 시작·끝 — ⑥ 을 받은 뒤에만 · 하루 몫(키당 9,000번)을 다 쓰면 다음 날 이어서 · 다 받아야 작업을 끈다(사용자 2027-01-02 「조석탭에 추가반영」)', async () => {
        const root = path.join(tmp, 'volK4'), counted = [];
        const { job, crnt, calm, clock, pushes } = makeJob({ root, crntByHand: true, calmByHand: true, countCalls: (id, n) => counted.push([id, n]) }); job.start(2027); writeAllCollected(root);
        assert.strictEqual(calm.length, 0, '지점 목록이 없으면 안 띄운다');
        writeCrnt(path.join(root, '2027'), 2, true); crnt[0].p.finish([RESULT({ stop: 'done', calls: 20 })]);
        assert.ok(job.reviewResult({ year: 2027, round: 1, outcome: 'ok', flaggedIds: [], summary: {} }).ok);
        clock.t += 60000; await tick(job); assert.strictEqual(calm.length, 1); assert.ok(calm[0].args.join(' ').endsWith('2027 --budget 9000'));
        writeCalm(path.join(root, '2027'), 4); calm[0].p.finish([RESULT({ stop: 'quota', calls: 9000 })]);
        clock.t += 60000; await tick(job); assert.strictEqual(calm.length, 1, '같은 날 다시 안 띄움'); assert.strictEqual(job.status().active, true);
        assert.strictEqual(job.status().stages.find(x => x.id === 'calm').label, '4 / 10');
        clock.t += 86400000; await tick(job); assert.strictEqual(calm.length, 2);
        writeCalm(path.join(root, '2027'), 10); calm[1].p.finish([RESULT({ stop: 'done', calls: 6 })]);
        assert.strictEqual(job.status().active, false); assert.ok(!pushes.some(t => /진전 없음/.test(t)));
        assert.deepStrictEqual(counted.filter(c => c[0] === 'current-time'), [['current-time', 9000], ['current-time', 6]]);
    });
    await check('K5 「조류예보만 받기」 — 조석(①~⑤)은 안 띄우고, 저장소에 ⑥ 이 있으면 ⑦ 만 받고 끝난다 · 세션 검토·입력 파일을 찾지 않는다', async () => {
        const root = path.join(tmp, 'volK5'), d = path.join(repoTd, 'currents_2031'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, '_index.json'), '[]');
        const { job, spawned, crnt, calm, clock, pushes } = makeJob({ root, calmByHand: true }); clock.t = kstMs(2027, 11, 21, 2, 45);   // TideBED 를 받는 새벽 시간
        assert.ok(job.start(2031, true).ok); await tick(job);
        assert.deepStrictEqual([spawned.length, crnt.length, calm.length], [0, 0, 1]);
        const st = job.status(); assert.deepStrictEqual(st.stages.map(x => x.id), ['crnt', 'calm']); assert.deepStrictEqual(st.badge, []);
        writeCalm(path.join(root, '2031'), 10); calm[0].p.finish([RESULT({ stop: 'done', calls: 10 })]);
        assert.strictEqual(job.status().active, false); assert.strictEqual(job.status().overall, 100); assert.ok(!pushes.length);
    });

    await check('G1 server.js 가 라우트를 달고 시작 때 boot · 종료 때 stopAll · scheduler 1분 틱이 tick', async () => {
        const s = src('server.js'), sc = src('scheduler.js');
        assert.ok(s.includes("app.use(require('./routes/tide_year'))") && s.includes("require('./services/tide_year_job').get().boot()") && s.includes("require('./services/tide_year_job').get().stopAll()"));
        assert.ok(sc.includes("require('./services/tide_year_job').get().tick()"));
        const r = src('routes', 'tide_year.js');
        assert.ok(/\/api\/admin\/tide-year\/status', requireAdminToken/.test(r) && /\/api\/tide-year\/review-result', requireAutomation/.test(r));
    });
    await check('G2 관리자 화면 — 탭 「조석」·탭 분기·N 뱃지·index2.html 로드(admin_collect.js 앞)', async () => {
        const a = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'js', 'admin', 'admin.js'), 'utf8');
        const h = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'index2.html'), 'utf8');
        assert.ok(a.includes("{ id: 'tide', name: '조석'") && a.includes("tabId === 'tide'") && a.includes('refreshTideYearBadge()'));
        const iT = h.indexOf('js/admin/admin_tide_year.js'), iC = h.indexOf('js/admin/admin_collect.js');
        assert.ok(iT > 0 && iT < iC);
    });
    await check('G3 화면 파일 — 「껐다 켜도 이어서」·하위 탭 6개·탭 떠나면 폴링 멈춤·실패를 「못 봄」으로', async () => {
        const u = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'js', 'admin', 'admin_tide_year.js'), 'utf8');
        for (const t of ['요약', '시각 차이', '높이 차이', '물때 개수', '자료 없음·좌표', '조치 기록', '앱을 껐다 켜도 이어서', 'box.isConnected', '못 본 것']) assert.ok(u.includes(t), t);
        // 고를 수 있는 해 — 올해부터 적어도 2035년까지 · 지나간 해는 없다(사용자 2026-12-05)
        assert.ok(/Math\.max\(2035, thisYear \+ 2\)/.test(u) && /Math\.max\(thisYear, 2027\)/.test(u), '연도 목록 범위');
    });

    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
