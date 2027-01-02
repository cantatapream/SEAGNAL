/**
 * 「구역 판독」 AI 시험(services/bulletin_zone_trial) 검사.
 * 실행: node local_server/scripts/test_bulletin_zone_trial.js
 * 사용자 2026-11-30 「그 키를 이용 시험해서 결과를 알려줄래?」「테스트를 위해 필요하다면 수정 및 머지」.
 * AI 는 가짜로 바꿔 끼운다(네트워크 없음). 시각은 고정값만 쓴다.
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const T = require('../services/bulletin_zone_trial');

let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 400) : '')); } };
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bzt-')), 'z.json');
const SAMPLE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'analysis', 'bulletin_survey', 'ai_zone_trial_sample.json'), 'utf8'));
const LC = require('../analysis/bulletin_survey/lifecycle_check.js');
const OZ = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'analysis', 'bulletin_survey', 'office_zones.json'), 'utf8'));
const listOf = (office) => (OZ[office] || []).flatMap((p) => [p, ...LC.childrenOf(p)]);

(async () => {
    console.log('A. 문제지');
    {
        ok('문제 896개 · id 가 겹치지 않는다', SAMPLE.length === 896 && new Set(SAMPLE.map((q) => q.id)).size === 896, SAMPLE.length);
        const bad = SAMPLE.filter((q) => ![...q.truth, ...(q.also || [])].every((u) => listOf(q.office).includes(u)));
        ok('정답(truth·also)은 모두 그 관서 해역 목록에 있는 이름이다', bad.length === 0, bad.slice(0, 3).map((q) => q.id));
        ok('칸이 다 있다(관서·종류·1차 표현·문장·묶음)', SAMPLE.every((q) => q.office && q.kind && q.expr && q.sentence && q.set && q.cat && Array.isArray(q.truth)));
    }

    console.log('A2. 실제 통보문 문장 문제지');
    {
        const REAL = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'analysis', 'bulletin_survey', 'ai_zone_trial_sample_real.json'), 'utf8'));
        const ZS = require('../config/zone_split'), cur = (office) => (OZ[office] || []).filter((p) => LC.PARENTS.has(p) && !ZS.isOldName(p)).flatMap((p) => [p, ...LC.childrenOf(p)]);
        ok('문제 216개 · id 가 겹치지 않고 처음 문제지와도 안 겹친다', REAL.length === 216 && new Set(REAL.map((q) => q.id)).size === 216 && !REAL.some((q) => SAMPLE.some((x) => x.id === q.id)), REAL.length);
        const bad = REAL.filter((q) => !q.truth.every((u) => cur(q.office).includes(u)));
        ok('정답은 모두 그 관서의 지금 해역 목록(지시문에 주는 목록)에 있는 이름이다', bad.length === 0, bad.slice(0, 3).map((q) => q.id));
        ok('칸이 다 있고 「위 해역」 표현은 없다(그건 규칙이 본문으로 맡는다)', REAL.every((q) => q.office && q.kind && q.expr && q.sentence && q.set && q.cat && q.src && Array.isArray(q.truth)) && !REAL.some((q) => /^위\s*(구역|해역|지역)/.test(q.expr.trim())));
        const ch = REAL.find((q) => q.kind === '해제예고변경');
        ok('해제예고변경 문제에만 그 종류 뜻이 붙는다(처음 문제지의 지시문은 그대로)', T.buildPrompt(ch).includes('해제예고변경 = 특보 해제 예고 시각을 바꿈') && !T.buildPrompt(SAMPLE[0]).includes('해제예고변경 ='));
    }

    console.log('B. 지시문');
    {
        const q = SAMPLE.find((x) => x.office === '광주청' && x.after), p = T.buildPrompt(q);
        ok('그 관서의 해역 목록(큰 해역·딸린 구역)과 문장·1차 표현·바뀐 시각이 들어 있다', p.includes('- 전남서부남해앞바다\n  - 전남서부남해앞바다중평수구역') && p.includes(q.sentence) && p.includes(q.expr) && p.includes('바뀐 시각: ' + q.after));
        ok('묶음 이름 풀이(남해서부앞바다 = 둘)와 특정관리해역 뜻이 들어 있다', p.includes('- 남해서부앞바다 = 전남서부남해앞바다, 전남동부남해앞바다') && p.includes('특정관리해역'));
        ok('다른 관서 해역은 넣지 않는다 · 옛 이름(서해중부안쪽먼바다)은 목록에 없다', !p.includes('- 울산앞바다') && !T.buildPrompt(SAMPLE.find((x) => x.office === '수도권청')).includes('- 서해중부안쪽먼바다\n'));
        ok('답 꼴을 JSON 하나로 시킨다', /\{"units":\[.*\],"unsure":false\}/.test(p));
        const p3 = T.buildPrompt(q, 3);
        ok('따져 보고 답하기(3판): 보탠 지시문 + 「세 줄 안으로 따져 본 뒤 마지막 줄에 JSON」 · 「설명 금지」는 뺀다', p3.includes('자주 틀리는 곳') && p3.includes('먼저 세 줄 안으로 따져 본다') && p3.includes('마지막 줄에') && !p3.includes('설명 금지') && p.includes('설명 금지'));
        const p2 = T.buildPrompt(q, 2);
        ok('보탠 지시문(2판)은 기본 지시문에 「자주 틀리는 곳」만 더한다 — 기본판에는 없다', p2.includes('자주 틀리는 곳') && p2.includes('B 는 그대로 남는다') && !p.includes('자주 틀리는 곳') && p2.replace(/\n자주 틀리는 곳[\s\S]*?\n\n(?=JSON 하나로만)/, '') === p);
    }

    console.log('C. 답 읽기 · 채점');
    {
        ok('JSON 답을 읽는다(띄어 쓴 이름은 붙인다)', JSON.stringify(T.parseAnswer('{"units":["울산앞바다 중 평수구역"],"unsure":false}')) === '{"units":["울산앞바다중평수구역"],"unsure":false}');
        ok('코드 울타리(```json)에 싸인 답도 읽는다', !!T.parseAnswer('```json\n{"units":[],"unsure":true}\n```') && T.parseAnswer('```json\n{"units":[],"unsure":true}\n```').unsure === true);
        ok('JSON 이 아니거나 units 가 배열이 아니면 못 읽음(null)', T.parseAnswer('모르겠습니다') === null && T.parseAnswer('{"units":"울산앞바다"}') === null && T.parseAnswer('{"units":[1]}') === null);
        const lo = T.parseAnswer('문장은 연안바다를 제외한다고 한다. 따라서 큰 해역과 평수구역이다.\n{"units":["경북남부앞바다","경북남부앞바다중평수구역"],"unsure":false}');
        ok('따져 본 글 뒤에 적은 JSON 을 읽는다(운영 소넷 low 의 답 꼴) · loose 표시', !!lo && lo.loose === true && lo.units.join(',') === '경북남부앞바다,경북남부앞바다중평수구역', lo);
        const lo2 = T.parseAnswer('{"units":["남해동부앞바다"],"unsure":false} Wait — 묶음 이름이다. 고친다: {"units":["부산앞바다","거제시동부앞바다"],"unsure":false}');
        ok('JSON 을 두 번 적으면 마지막 것을 답으로 본다(고쳐 쓴 답)', !!lo2 && lo2.units.join(',') === '부산앞바다,거제시동부앞바다', lo2);
        ok('글 속에 units 가 든 JSON 이 없으면 못 읽음', T.parseAnswer('해역은 {경북남부앞바다} 이다') === null && T.parseAnswer('{"zones":["x"]}') === null);
        const q = { cat: '03', expr: 'A 중 평수구역', truth: ['A중평수구역', 'A중연안바다'] };
        ok('맞음 = 정답 전부', T.judge(q, ['A중연안바다', 'A중평수구역']) === '맞음');
        ok('모른다고 함 = 빈 답', T.judge(q, []) === '모른다고 함');
        ok('덜 고름 = 정답 일부만', T.judge(q, ['A중평수구역']) === '덜 고름');
        ok('틀림 = 정답 밖 구역이 섞임(큰 해역까지 고름)', T.judge(q, ['A', 'A중평수구역', 'A중연안바다']) === '틀림');
        ok('같은 문장의 다른 사건 구역(also)은 함께 골라도 틀림이 아니다', T.judge(Object.assign({ also: ['B중평수구역'] }, q), ['A중평수구역', 'A중연안바다', 'B중평수구역']) === '맞음');
        ok('정답이 없는 문제(가능성만·부정): 빈 답이 맞음, 고르면 틀림', T.judge({ cat: '18', expr: 'A', truth: [] }, []) === '맞음' && T.judge({ cat: '18', expr: 'A', truth: [] }, ['A']) === '틀림');
    }

    console.log('D. 실행기');
    {
        const sample = SAMPLE.slice(0, 5); let calls = 0;
        const ai = async () => { calls++; return { success: true, text: '{"units":[],"unsure":true}', provider: 'fake' }; };
        const file = tmp(), t = T.createTrial({ ai, sample, file, now: () => 1e12 });
        ok('시작 전: idle · 0/5', t.status().status === 'idle' && t.status().done === 0 && t.status().total === 5);
        t.start(); await t.done();
        ok('문제마다 세 번씩 묻는다(5문제 → 15번) · 끝나면 done', calls === 15 && t.status().status === 'done' && t.status().done === 5 && t.status().answers === 15, [calls, t.status()]);
        t.start(); await t.done();
        ok('다시 시작해도 끝난 문제는 다시 묻지 않는다(비용이 늘지 않는다)', calls === 15, calls);
        const t2 = T.createTrial({ ai, sample, file, now: () => 1e12 });
        ok('서버가 다시 켜져도(새 실행기) 답이 남아 있다', t2.status().done === 5 && t2.status().status === 'done');

        let n = 0; const flaky = async () => (++n === 2 ? { success: false, error: '일시 오류' } : { success: true, text: '{"units":["x"],"unsure":false}', provider: 'fake' });
        const f2 = tmp(), t3 = T.createTrial({ ai: flaky, sample: sample.slice(0, 2), file: f2, now: () => 1e12, par: 1 });
        t3.start(); await t3.done();
        ok('한 회차가 실패하면 그 문제는 끝난 것으로 세지 않는다 · stopped', t3.status().done === 1 && t3.status().failedNow === 1 && t3.status().status === 'stopped', t3.status());
        t3.start(); await t3.done();
        ok('다시 시작하면 실패한 회차만 다시 묻는다(6번 + 1번)', n === 7 && t3.status().done === 2 && t3.status().status === 'done', [n, t3.status()]);

        let m = 0; const dead = async () => { m++; return { success: false, error: 'AI 죽음' }; };
        const t4 = T.createTrial({ ai: dead, sample: SAMPLE.slice(0, 50), file: tmp(), now: () => 1e12, par: 1 });
        t4.start(); await t4.done();
        ok('연달아 실패하면 멈춘다(50문제를 다 헛돌지 않는다)', m <= 9 && t4.status().status === 'stopped' && /연달아/.test(t4.status().stopReason || ''), [m, t4.status().stopReason]);

        const bad = async () => ({ success: true, text: '글로 답함', provider: 'fake' });
        const t5 = T.createTrial({ ai: bad, sample: sample.slice(0, 1), file: tmp(), now: () => 1e12 });
        t5.start(); await t5.done();
        ok('JSON 이 아닌 답은 실패로 남긴다(답으로 세지 않는다)', t5.status().answers === 0 && t5.status().failedNow === 3);
    }

    console.log('E. 보고서');
    {
        const sample = SAMPLE.filter((q) => q.truth.length).slice(0, 4);
        //   1번 문제 = 세 번 다 정답 · 2번 = 세 번 다 빈 답 · 3번 = 한 번만 큰 해역을 잘못 고름 · 4번 = 목록에 없는 이름을 지어냄
        const answers = { [sample[0].id]: [sample[0].truth, sample[0].truth, sample[0].truth], [sample[1].id]: [[], [], []],
            [sample[2].id]: [sample[2].truth, sample[2].truth, ['없는해역']], [sample[3].id]: [['지어낸이름'], ['지어낸이름'], ['지어낸이름']] };
        const seen = {};
        const ai = async (p) => { const q = sample.find((x) => p.includes('- 문장: ' + x.sentence + '\n') && p.includes('- 1차가 뽑은 해역 표현: ' + x.expr + '\n')); const i = seen[q.id] = (seen[q.id] || 0) + 1; return { success: true, text: JSON.stringify({ units: answers[q.id][i - 1], unsure: false }), provider: 'fake' }; };
        const t = T.createTrial({ ai, sample, file: tmp(), now: () => 1e12, par: 1 });
        t.start(); await t.done();
        const md = T.reportMarkdown(t.results(), t.status(), { order: ['claude2'], removed: [], models: {} });
        ok('요약: 맞음 5 · 모른다고 함 3 · 틀림 4', /전체: 맞음 5\(41\.7%\) · 모른다고 함 3\(25\.0%\) · 덜 고름 0\(0\.0%\) · 틀림 4\(33\.3%\) — 답 12개/.test(md), md.split('\n').find((l) => l.startsWith('- 전체')));
        ok('한 번만 물어 바로 반영하면 지어낸 이름까지 반영된다(반영 3 — 맞음 2 · 틀림 1)', /한 번만 물어 바로 반영\(1회차\): 반영 3문제 — 맞음 2 · 덜 고름 0 · 틀림 1/.test(md), md.split('\n').find((l) => l.includes('한 번만')));
        ok('「목록에 있는 이름만」 검사는 지어낸 이름을 거른다(반영 2 — 틀림 0)', /한 번 \+ 「목록에 있는 이름만」 검사: 반영 2문제 — 맞음 2 · 덜 고름 0 · 틀림 0/.test(md), md.split('\n').find((l) => l.includes('한 번 +')));
        ok('세 번이 같을 때만: 한 번 흔들린 문제는 빠진다(반영 2 — 맞음 1 · 틀림 1)', /세 번이 같은 답일 때만 반영: 반영 2문제 — 맞음 1 · 덜 고름 0 · 틀림 1/.test(md), md.split('\n').find((l) => l.includes('세 번이 같은 답')));
        ok('둘 다 걸면 틀림이 남지 않는다(반영 1 — 맞음 1)', /세 번 같음 \+ 「목록에 있는 이름만」 검사: 반영 1문제 — 맞음 1 · 덜 고름 0 · 틀림 0/.test(md), md.split('\n').find((l) => l.includes('세 번 같음')));
        ok('틀린 답은 문장·정답·잘못 고른 구역과 함께 적힌다 · 운영 설정·답한 AI 가 적힌다', md.includes('잘못 고른 것: 없는해역') && md.includes(sample[2].sentence) && md.includes('답한 AI: fake 12') && md.includes('"claude2"'));
    }

    console.log('F. 창구 — 이 시험만 자동 반영 열쇠로 시작·멈춤까지');
    {
        const express = require('express'), http = require('http');
        const { createRouter } = require('../routes/bulletin_watch');
        const KEY = 'k'.repeat(40); let started = 0, stopped = 0;
        const adminStub = (q, r, n) => (q.get('X-Admin-Token') === 'admin-ok' ? n() : r.status(401).json({ code: 'ADMIN_AUTH_REQUIRED' }));
        const ar = require('../services/nariya_autorun').createAutorun({ file: path.join(os.tmpdir(), 'bzt_autorun_' + process.pid + '.json'), env: { NARIYA_AUTOMATION_TOKEN: KEY }, adminCheck: adminStub });
        const app = express(); app.use(express.json());
        app.use(createRouter({ watch: { days: () => [], readDay: () => [] }, authorize: adminStub, readAuth: ar.requireAdminOrAutomation,
            zoneTrial: { status: () => ({ status: 'idle' }), start: () => { started++; return { status: 'running' }; }, stop: () => { stopped++; return { status: 'running' }; }, report: () => '# 구역' } }));
        const srv = http.createServer(app); await new Promise((r) => srv.listen(0, r));
        const port = srv.address().port;
        const hit = (method, p2, h) => new Promise((r) => { const q = http.request({ port, path: p2, method, headers: Object.assign({ 'Content-Type': 'application/json' }, h) }, (rs) => { rs.resume(); rs.on('end', () => r(rs.statusCode)); }); q.end(method === 'POST' ? '{}' : undefined); });
        const PATHS = [['GET', '/api/admin/bulletin-zone-trial'], ['POST', '/api/admin/bulletin-zone-trial/start'], ['POST', '/api/admin/bulletin-zone-trial/stop'], ['GET', '/api/admin/bulletin-zone-trial/report.md']];
        const none = []; for (const [m, p2] of PATHS) none.push(await hit(m, p2, {}));
        const wrong = []; for (const [m, p2] of PATHS) wrong.push(await hit(m, p2, { 'X-Automation-Token': 'k'.repeat(39) + 'x' }));
        ok('열쇠가 없거나 틀리면 401 · 시작되지 않는다', none.every((c) => c === 401) && wrong.every((c) => c === 401) && started === 0 && stopped === 0, { none, wrong, started });
        const auto = []; for (const [m, p2] of PATHS) auto.push(await hit(m, p2, { 'X-Automation-Token': KEY }));
        ok('자동 반영 열쇠로 상태·시작·멈춤·보고서가 열린다', auto.every((c) => c === 200) && started === 1 && stopped === 1, { auto, started, stopped });
        const admin = []; for (const [m, p2] of PATHS) admin.push(await hit(m, p2, { 'X-Admin-Token': 'admin-ok' }));
        ok('관리자 토큰으로도 열린다', admin.every((c) => c === 200), admin);
        const seenV = []; let vv = null;
        const app2 = express(); app2.use(createRouter({ watch: { days: () => [], readDay: () => [] }, authorize: adminStub, readAuth: ar.requireAdminOrAutomation,
            zoneTrial: { vid: (v) => v, status: (v) => { seenV.push(v); return {}; }, start: (v) => { seenV.push(v); return {}; }, stop: (v) => { seenV.push(v); return {}; }, report: (v) => { seenV.push(v); return ''; } } }));
        const srv2 = http.createServer(app2); await new Promise((r) => srv2.listen(0, r));
        const hit2 = (method, p2) => new Promise((r) => { const q = http.request({ port: srv2.address().port, path: p2, method, headers: { 'Content-Type': 'application/json', 'X-Automation-Token': KEY } }, (rs) => { rs.resume(); rs.on('end', () => r(rs.statusCode)); }); q.end(method === 'POST' ? '{}' : undefined); });
        await hit2('GET', '/api/admin/bulletin-zone-trial?v=sonnet-low'); await hit2('POST', '/api/admin/bulletin-zone-trial/start?v=haiku-medium'); await hit2('POST', '/api/admin/bulletin-zone-trial/stop?v=haiku-medium'); await hit2('GET', '/api/admin/bulletin-zone-trial/report.md?v=haiku-low-p2'); await hit2('GET', '/api/admin/bulletin-zone-trial');
        srv2.close(); vv = seenV.join(',');
        ok('?v= 변형 이름이 시험 기능까지 그대로 넘어간다 · 없으면 config', vv === 'sonnet-low,haiku-medium,haiku-medium,haiku-low-p2,config', vv);
        ok('변형 목록은 못 박혀 있다 — 모르는 이름·객체 기본 속성은 config 로(비싼 모델을 열쇠로 못 고른다)', T.vid('opus-max') === 'config' && T.vid('constructor') === 'config' && T.vid('sonnet-low') === 'sonnet-low'
            && Object.keys(T.VARIANTS).join(',') === 'config,haiku-medium,haiku-high,sonnet-low,sonnet-medium,haiku-low-p2,haiku-medium-p2,haiku-low-p3,haiku-medium-p3,sonnet-low-p3,real-config,real-haiku-low-p3,real-sonnet-low-p3', Object.keys(T.VARIANTS));
        const other = await Promise.all([['POST', '/api/admin/bulletin-ai-trial/start?trial=4'], ['POST', '/api/admin/bulletin-ai/config'], ['POST', '/api/admin/bulletin-ai/compare/start'], ['GET', '/api/admin/warning-source']].map(([m, p2]) => hit(m, p2, { 'X-Automation-Token': KEY })));
        const gone = await hit('POST', '/api/admin/warning-source', { 'X-Automation-Token': KEY });
        ok('다른 시험·설정·실행기 상태는 여전히 열쇠로 안 열린다(401) · 기준 바꾸기 창구는 아예 없다(404 — 2027-01-02 통보문 고정)', other.every((c) => c === 401) && gone === 404, [other, gone]);
        srv.close();
    }

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
