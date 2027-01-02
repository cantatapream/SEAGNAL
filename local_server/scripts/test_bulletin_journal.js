/**
 * ============================================================================
 * 파일명: local_server/scripts/test_bulletin_journal.js
 * 역할  : 통보문 특보 기록(services/bulletin_journal — 통보문 상태 바뀜 · 실제로 나간 푸시)과 그것을 읽는 창구·스케줄 연결 검사.
 *         2027-01-02 MMIS 수집을 멈추며 「MMIS ↔ 통보문 비교 기록」에서 통보문 쪽 기록만 이 파일로 옮겼다 —
 *         ①종전 상태 파일·폴더를 그대로 이어 쓰는가(배포 순간 가짜 바뀜·중복 푸시 줄이 없는가) ②MMIS 쪽을 더 보지 않는가
 *         ③6시간 정기 점검이 읽는 줄(「통보문 기준 실제 푸시」 · kind=bulletin_push)이 종전 꼴 그대로인가를 본다.
 * 실행  : node local_server/scripts/test_bulletin_journal.js
 * [연계] services/bulletin_journal.js · routes/bulletin_watch.js(GET /api/admin/bulletin-compare/report.md) · scheduler.js(글자 확인) · routes/weather.js(📋 창구 — 글자를 떼어 실행)
 *        G·H 절은 지운 검사 test_bulletin_compare 의 것(관리자 상태 창구 · 메인 화면 버튼 없음 · 「일부 해역만」 카드)을 옮겨 왔다 — 비교 기록과 무관한 문항이라 남긴다.
 * 시각은 고정값만 쓴다.
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), vm = require('vm');
const J = require('../services/bulletin_journal');

let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 400) : '')); } };
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bjournal-'));
let n = 0; const newDir = () => { const d = path.join(tmp, 'd' + ++n); fs.mkdirSync(d, { recursive: true }); return d; };
const T0 = Date.parse('2027-01-02T03:00:00Z');   // 12:00 KST
const M = 60e3;
const Z = (kind, level, extra) => Object.assign({ parent: '울산앞바다', kind, type: '풍랑', level, tmFc: '2027년 1월 2일 11시 00분', tmEf: kind === 'yebi' ? '2027년 1월 2일 오후(12시~18시)' : '2027년 1월 2일 12시 00분', clr: '' }, extra || {});
const lines = (dir, day = '2027-01-02') => { try { return fs.readFileSync(path.join(dir, day + '.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch (_) { return []; } };
const push = (id, title, extra) => Object.assign({ id, type: 'auto', title, content: title + ' 본문', target: '울산앞바다', count: 12 }, extra || {});

(async () => {
    console.log('A. 처음 · 상태 바뀜');
    {
        const dir = newDir(); let t = T0, zones = { 울산앞바다: Z('yebi', '예비') }, pushes = [push(T0 - 5 * M, '옛 푸시')];
        const j = J.createJournal({ getBulletin: () => ({ zones }), getPushes: () => pushes, now: () => t, dir });
        const r0 = j.run();
        ok('처음 회차: 기준선 한 줄만 — 바뀜·옛 푸시는 적지 않는다', r0.events === 1 && lines(dir).length === 1 && lines(dir)[0].kind === 'baseline' && lines(dir)[0].bulletin === 1, lines(dir));
        t += M; const r1 = j.run();
        ok('바뀐 것이 없으면 아무 줄도 없다', r1.events === 0 && lines(dir).length === 1);
        t += M; zones = { 울산앞바다: Z('formal', '주의보') };
        j.run();
        const c = lines(dir)[1];
        ok('예비 → 주의보: 통보문 상태 바뀜 한 줄(앞·뒤 상태와 쉬운 설명)', lines(dir).length === 2 && c.kind === 'change' && c.side === 'bulletin' && c.unit === '울산앞바다' && c.before.kind === 'yebi' && c.after.kind === 'formal' && /통보문 울산앞바다: 풍랑 예비\(.+\) → 풍랑주의보/.test(c.설명), c);
        t += M; zones = { 울산앞바다: Z('formal', '주의보', { upYebi: { type: '풍랑', level: '예비', tmEf: '2027년 1월 3일 오전(06시~12시)' } }) };
        j.run();
        const u = lines(dir)[2];
        ok('다가오는 특보만 생김: 「다가오는 특보」 줄 하나(상태 바뀜 줄과 두 번 세지 않는다)', lines(dir).length === 3 && u.upcoming === true && /다가오는 특보 없음 → 풍랑 예비/.test(u.설명), lines(dir).slice(2));
        t += M; zones = {};
        j.run();
        ok('없어짐: 「→ 없음」 줄', lines(dir).length === 4 && /→ 없음$/.test(lines(dir)[3].설명) && lines(dir)[3].after === null, lines(dir)[3]);
        t += M; zones = { 울산앞바다: Z('formal', '주의보', { efMs: t + 30 * M }) };
        j.run();
        ok('발효 시각이 아직인 정식 특보는 「발표(발효 전)」으로 적는다', lines(dir)[4].after.kind === 'pending' && /발표\(.+ 발효 예정\)/.test(lines(dir)[4].설명), lines(dir)[4]);
        const skip = J.createJournal({ getBulletin: () => null, getPushes: () => [], now: () => t, dir: newDir() }).run();
        ok('통보문 계산 결과가 아직 없으면 건너뛴다(줄 없음)', skip.skipped === true && /통보문/.test(skip.why));
    }

    console.log('B. 실제로 나간 푸시');
    {
        const dir = newDir(); let t = T0, pushes = [];
        const zones = { 울산앞바다: Z('formal', '주의보') };
        const j = J.createJournal({ getBulletin: () => ({ zones }), getPushes: () => pushes, now: () => t, dir });
        j.run();
        t += M; pushes = [push(t - 20e3 + 0.4, '🚨 풍랑 주의보 발효', { tab: 'alert' }), { id: t - 10e3, type: 'manual', title: '직접 발송' }];
        j.run();
        const p = lines(dir)[1];
        ok('새 자동 푸시 한 통 = 한 줄(직접 발송은 적지 않는다) — 시각은 보낸 때, 종류는 bulletin_push', lines(dir).length === 2 && p.kind === 'bulletin_push' && p.title === '🚨 풍랑 주의보 발효' && p.target === '울산앞바다' && p.count === 12 && p.tab === 'alert' && p.atMs === Math.floor(t - 20e3 + 0.4), p);
        ok('정기 점검이 찾는 글자 그대로 — 「통보문 기준 실제 푸시: 제목 (해역)」', p.설명 === '통보문 기준 실제 푸시: 🚨 풍랑 주의보 발효 (울산앞바다)', p.설명);
        t += M; j.run();
        ok('같은 푸시를 다음 회차에 또 적지 않는다', lines(dir).length === 2);
        // 번호(다 보낸 시각 + 무작위)가 앞뒤로 뒤집혀 저장된 두 통 — 늦게 보인 쪽(번호가 더 작다)도 빠지지 않는다(운영 2026-12-31 10:56)
        t += M; const big = push(t - 5e3, '🔺 격상 가능성'), small = push(t - 6e3, '🚨 풍랑 경보 발효');
        pushes = pushes.concat([big]); j.run();
        t += M; pushes = pushes.concat([small]); j.run();
        const titles = lines(dir).filter((e) => e.kind === 'bulletin_push').map((e) => e.title);
        ok('번호가 더 작은 푸시가 나중에 보여도 적는다 · 두 번 적지 않는다', titles.join('|') === '🚨 풍랑 주의보 발효|🔺 격상 가능성|🚨 풍랑 경보 발효', titles);
        t += M; pushes = []; j.run(); t += M; pushes = [big, small]; j.run();
        ok('발송 이력을 잠깐 못 읽은(빈 목록) 회차 뒤에도 다시 적지 않는다', lines(dir).filter((e) => e.kind === 'bulletin_push').length === 3);
        const j2 = J.createJournal({ getBulletin: () => ({ zones }), getPushes: () => pushes, now: () => t + M, dir });
        j2.run();
        ok('서버를 다시 켜도(상태 파일에서 이어) 다시 적지 않는다', lines(dir).filter((e) => e.kind === 'bulletin_push').length === 3);
    }

    console.log('B2. 조용한 실패가 없나 — 발송 이력 못 읽음 · 마지막으로 돈 때 · 기본 자리 · 보관 기간');
    {
        const zones = { 울산앞바다: Z('formal', '주의보') };
        const src = read('local_server/services/bulletin_journal.js');
        ok('기본 저장 폴더 = data/bulletin_compare(종전 그대로 — 바뀌면 이어 적기가 끊긴다) · 기본 발송 이력 = data/custom_push_history.json', /const DIR = path\.join\(__dirname, '\.\.', 'data', 'bulletin_compare'\);/.test(src) && /const PUSH_FILE = path\.join\(__dirname, '\.\.', 'data', 'custom_push_history\.json'\);/.test(src) && /pushFile = PUSH_FILE,/.test(src) && /dir = DIR,/.test(src));
        // 실제 읽기(getPushes 를 갈아 끼우지 않는다) — 파일 꼴 둘 · 없음 · 깨짐
        const dir = newDir(), pf = path.join(dir, 'hist.json'); let t = T0;
        const j = J.createJournal({ getBulletin: () => ({ zones }), pushFile: pf, now: () => t, dir });
        j.run();
        ok('발송 이력 파일이 아직 없으면 「보낸 적 없음」 — ⚠ 아님', j.pushErrMs() === null && lines(dir).length === 1);
        const pA = push(T0 + M - 5e3, '묶음 꼴 푸시'), pB = push(T0 + 2 * M - 5e3, '목록 꼴 푸시');
        t += M; fs.writeFileSync(pf, JSON.stringify({ history: [pA] })); j.run();
        const afterObj = lines(dir).filter((e) => e.kind === 'bulletin_push').length;
        t += M; fs.writeFileSync(pf, JSON.stringify([pB, pA])); j.run();
        ok('발송 이력의 두 가지 꼴({history:[…]} · […])을 다 읽는다', afterObj === 1 && lines(dir).filter((e) => e.kind === 'bulletin_push').map((e) => e.title).join() === '묶음 꼴 푸시,목록 꼴 푸시', lines(dir).map((e) => e.title || e.kind));
        const ow = console.warn; const warns = []; console.warn = (...a) => warns.push(a.join(' '));
        t += M; const tBad = t; fs.writeFileSync(pf, '[{"id":1,"type":"auto","ti'); j.run(); t += M; j.run();
        console.warn = ow;
        ok('발송 이력이 깨졌으면: 회차는 끝까지 돌되 「못 읽기 시작한 때」를 남긴다(0건과 가른다) · 이미 적은 푸시를 잊지 않는다', j.pushErrMs() === tBad && j.lastRunMs() === t && warns.length === 2 && JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).seenPush.length === 2, [j.pushErrMs(), warns.length]);
        const md = J.reportMarkdown(lines(dir), '2027-01-02', { lastMs: j.lastRunMs(), nowMs: t, pushErrMs: j.pushErrMs() });
        ok('보고서 머리: 「발송 이력 파일을 … 부터 읽지 못하고 있습니다 … 0건이 안 나갔다는 뜻이 아닙니다」', /⚠ 발송 이력 파일을 01-02 12:03부터 읽지 못하고 있습니다/.test(md) && /0건이 「안 나갔다」는 뜻이 아닙니다/.test(md), md.split('\n').slice(4, 9));
        t += M; fs.writeFileSync(pf, JSON.stringify([pB, pA, push(t - 5e3, '다시 읽힌 뒤 푸시')])); j.run();
        ok('다시 읽히면 ⚠ 가 꺼지고, 그 사이 이미 적은 푸시는 두 번 적지 않는다', j.pushErrMs() === null && lines(dir).filter((e) => e.kind === 'bulletin_push').map((e) => e.title).join() === '묶음 꼴 푸시,목록 꼴 푸시,다시 읽힌 뒤 푸시' && !/발송 이력 파일을/.test(J.reportMarkdown([], 'all', { lastMs: t, nowMs: t, pushErrMs: j.pushErrMs() })), lines(dir).map((e) => e.title || e.kind));
        {   // 깨진 이력으로 처음 시작 → 나중에 읽혀도 지난 푸시 수백 건을 새것처럼 적지 않는다
            const d2 = newDir(), pf2 = path.join(d2, 'hist.json'); let t2 = T0; fs.writeFileSync(pf2, '{깨짐');
            const cw = console.warn; console.warn = () => {};
            const j2 = J.createJournal({ getBulletin: () => ({ zones }), pushFile: pf2, now: () => t2, dir: d2 }); j2.run();
            console.warn = cw;
            t2 += M; fs.writeFileSync(pf2, JSON.stringify([push(T0 - 60 * M, '지난 푸시 1'), push(T0 - 30 * M, '지난 푸시 2'), push(t2 - 5e3, '시작 뒤 푸시')])); j2.run();
            ok('발송 이력을 못 읽은 채 처음 시작했으면 「그때」가 바닥 — 지난 푸시는 적지 않고 그 뒤 것만', lines(d2).filter((e) => e.kind === 'bulletin_push').map((e) => e.title).join() === '시작 뒤 푸시' && j2.pushErrMs() === null, lines(d2).map((e) => e.title || e.kind));
        }
        // 마지막으로 돈 때 — 일한 회차만 · 끝까지 돈 뒤에만
        {
            const d3 = newDir(); let t3 = T0, b = null, boom = false;
            const j3 = J.createJournal({ getBulletin: () => b, getPushes: () => { if (boom) throw new Error('읽다 터짐'); return []; }, now: () => t3, dir: d3 });
            j3.run();
            ok('통보문 계산 결과가 없어 건너뛴 회차는 「돌았다」로 치지 않는다', j3.lastRunMs() === null);
            b = { zones }; t3 += M; j3.run();
            ok('끝까지 돈 회차의 때가 lastRunMs 다', j3.lastRunMs() === T0 + M && JSON.parse(fs.readFileSync(path.join(d3, 'state.json'), 'utf8')).at === T0 + M);
            t3 += M; boom = true; let threw = ''; try { j3.run(); } catch (e) { threw = e.message; }
            ok('도중에 던진 회차는 「돌았다」로 치지 않는다(앞 회차의 때 그대로)', threw === '읽다 터짐' && j3.lastRunMs() === T0 + M, [threw, j3.lastRunMs()]);
            t3 += M; boom = false; b = null; j3.run();
            ok('한 번 돈 뒤에도, 계산 결과가 없어 건너뛴 회차는 때를 고치지 않는다', j3.lastRunMs() === T0 + M);
        }
        const mdErr = J.reportMarkdown([], 'all', { lastMs: T0, nowMs: T0 + 2 * M, lastErr: { ms: T0 + M, msg: 'EACCES: 쓰기 실패' } });
        ok('보고서 머리: 마지막으로 돈 뒤에 오류로 끝났으면 ⚠ 와 까닭(한 번도 못 돈 것이 「아직 없음」처럼만 보이지 않게) · 그 뒤에 다시 돌았으면 없다',
            /⚠ 기록기가 01-02 12:01에 오류로 끝났습니다\(그 뒤로 끝까지 돈 적 없음\): EACCES: 쓰기 실패/.test(mdErr) && /오류로 끝났습니다/.test(J.reportMarkdown([], 'all', { lastMs: null, nowMs: T0, lastErr: { ms: T0, msg: 'x' } })) && !/오류로 끝났습니다/.test(J.reportMarkdown([], 'all', { lastMs: T0 + 2 * M, nowMs: T0 + 2 * M, lastErr: { ms: T0 + M, msg: 'x' } })));
        ok('운영용 run 은 던지면 때·까닭을 적어 두고 다시 던진다 · 창구가 보고서에 넘긴다', /const run = \(\) => \{ try \{ return getReal\(\)\.run\(\); \} catch \(e\) \{ lastErr = \{ ms: Date\.now\(\), msg: String\(\(e && e\.message\) \|\| e\) \}; throw e; \} \};/.test(src) && /pushErrMs: journal\.pushErrMs \? journal\.pushErrMs\(\) : null, lastErr: journal\.lastErr \? journal\.lastErr\(\) : null/.test(read('local_server/routes/bulletin_watch.js')));
        // 보관 기간
        {
            const d4 = newDir();
            for (const d of ['2026-10-01', '2026-11-10', '2027-01-01']) fs.writeFileSync(path.join(d4, d + '.jsonl'), JSON.stringify({ at: d + 'T00:00:00+09:00', kind: 'change', side: 'bulletin', 설명: d }) + '\n');
            fs.writeFileSync(path.join(d4, 'state.json'), JSON.stringify({ ver: 2, bulletin: J.pendingOf(zones, T0), lastPushId: 0, pushFloor: 0, seenPush: [] }));
            J.createJournal({ getBulletin: () => ({ zones }), getPushes: () => [], now: () => T0, dir: d4 }).run();
            ok('60일 넘은 하루치 파일만 지운다(93일 전은 지움 · 53일 전과 어제는 남김)', fs.readdirSync(d4).filter((f) => /jsonl$/.test(f)).sort().join() === '2026-11-10.jsonl,2027-01-01.jsonl', fs.readdirSync(d4));
        }
        // 다가오는 특보 칸은 부모 줄에만 · 「자식만 특보」라 화면용으로 채운 부모의 다가오는 칸은 새것이 아니다
        {
            const yebi = { type: '풍랑', level: '예비', tmEf: '2027년 1월 3일 오전(06시~12시)' };
            const P = J.pendingOf({ 울산앞바다: Z('formal', '주의보', { upYebi: yebi }), '울산앞바다(평수구역)': Z('formal', '주의보', { upYebi: yebi }) }, T0);
            ok('다가오는 특보 칸(up)은 부모 줄에만 붙는다(자식 줄마다 같은 줄이 쌓이지 않게)', !!P.울산앞바다.up && !('up' in P['울산앞바다(평수구역)']), P);
            const d5 = newDir(); let t5 = T0, z5 = { 울산앞바다: Z('yebi', '예비', { tmEf: yebi.tmEf }) };
            const j5 = J.createJournal({ getBulletin: () => ({ zones: z5 }), getPushes: () => [], now: () => t5, dir: d5 }); j5.run();
            t5 += M; z5 = { 울산앞바다: Z('formal', '주의보', { derived: true, upYebi: yebi }), '울산앞바다(평수구역)': Z('formal', '주의보') }; j5.run();
            ok('자식에만 특보가 생겨 부모를 화면용으로 채운 회차: 부모가 갖고 있던 예비를 「다가오는 특보가 새로 생김」으로 적지 않는다', !lines(d5).some((e) => e.upcoming), lines(d5).map((e) => e.설명));
        }
    }

    console.log('C. 종전 비교 기록에서 이어 적기(배포 순간)');
    {
        const dir = newDir(); let t = T0;
        const B = { 울산앞바다: Z('formal', '주의보') };
        const oldPush = push(T0 - 30 * M, '이미 적은 푸시'), newPush = push(T0 - 10e3, '🌊 풍랑 주의보 해제');
        // 종전 bulletin_compare 가 남긴 상태 파일 꼴(ver 2 · mmis · mismatch · diff · pushFloor · seenPush)
        fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ ver: 2, mmis: { 울산앞바다: Z('formal', '주의보'), 부산앞바다: Z('formal', '주의보') }, bulletin: B, lastPushId: oldPush.id, pushFloor: T0 - 60 * M, seenPush: [oldPush.id + '|' + oldPush.title],
            mismatch: { 부산앞바다: T0 - 20 * M }, diff: { count: 1, zones: [] } }));
        fs.writeFileSync(path.join(dir, '2027-01-02.jsonl'), JSON.stringify({ at: '2027-01-02T11:40:00+09:00', atMs: T0 - 20 * M, kind: 'mismatch_start', unit: '부산앞바다', 설명: '부산앞바다 두 쪽이 달라짐' }) + '\n');
        const j = J.createJournal({ getBulletin: () => ({ zones: B }), getPushes: () => [oldPush, newPush], now: () => t, dir });
        const r = j.run(), ev = lines(dir);
        ok('첫 회차: 기준선을 다시 잡지 않는다 — 「MMIS 비교를 멈춤」 한 줄 + 새 푸시 한 줄뿐', r.events === 2 && ev.length === 3 && ev[1].kind === 'mmis_end' && ev[2].kind === 'bulletin_push' && ev[2].title === '🌊 풍랑 주의보 해제' && !ev.some((e) => e.kind === 'baseline' || e.kind === 'change'), ev.map((e) => e.kind));
        ok('그때 두 쪽이 달랐던 곳을 그 줄에 적어 둔다(더 견주지 않는다고)', ev[1].open.join() === '부산앞바다' && /부산앞바다/.test(ev[1].설명) && /더 견주지 않는다/.test(ev[1].설명), ev[1]);
        const st = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
        //   지우면: 이 배포를 되돌렸을 때 옛 비교 기록기가 Object.keys(st.mmis) 에서 매분 던지고 그 뒤의 관리자 확인 알림이 끊긴다(독립 검토 2027-01-02 재현)
        ok('상태 파일의 MMIS 칸(mmis · mismatch · diff)은 그대로 둔다(되돌려도 옛 기록기가 읽을 수 있게) · 멈춘 때를 표시해 둔다', Object.keys(st.mmis || {}).join() === '울산앞바다,부산앞바다' && Object.keys(st.mismatch || {}).join() === '부산앞바다' && !!st.diff && st.diff.count === 1 && st.mmisEnd === T0 && st.ver === 2 && !!st.bulletin.울산앞바다, Object.keys(st));
        {
            const fresh = newDir(); let tf = T0;
            const jf = J.createJournal({ getBulletin: () => ({ zones: B }), getPushes: () => [], now: () => tf, dir: fresh });
            jf.run(); tf += M; jf.run();
            const sf = JSON.parse(fs.readFileSync(path.join(fresh, 'state.json'), 'utf8'));
            ok('새로 시작한 상태 파일에도 옛 기록기가 읽는 빈 칸(mmis · mismatch)이 있다 · 「MMIS 비교를 멈춤」 줄은 적지 않는다', !!sf.mmis && !!sf.mismatch && Object.keys(sf.mmis).length === 0 && Object.keys(sf.mismatch).length === 0 && !lines(fresh).some((e) => e.kind === 'mmis_end'), [Object.keys(sf), lines(fresh).map((e) => e.kind)]);
        }
        {   // 옛 상태 파일에 pushFloor 가 없던 판 — 이미 적은 마지막 번호가 바닥이 된다(0 이 되면 지난 푸시가 전부 새것처럼 적힌다)
            const od = newDir(); const p1 = push(T0 - 50 * M, '아주 옛 푸시'), p2 = push(T0 - 30 * M, '이미 적은 마지막'), p3 = push(T0 - 5e3, '새 푸시');
            fs.writeFileSync(path.join(od, 'state.json'), JSON.stringify({ ver: 2, mmis: {}, bulletin: B, lastPushId: p2.id, mismatch: {} }));
            J.createJournal({ getBulletin: () => ({ zones: B }), getPushes: () => [p1, p2, p3], now: () => T0, dir: od }).run();
            ok('pushFloor 가 없는 옛 상태 파일: 이미 적은 번호까지는 다시 적지 않고 새 푸시만', lines(od).filter((e) => e.kind === 'bulletin_push').map((e) => e.title).join() === '새 푸시', lines(od).map((e) => e.title || e.kind));
        }
        t += M; j.run(); t += M; j.run();
        ok('그 뒤 회차: 멈춤 줄을 다시 적지 않고, 통보문이 그대로면 아무 줄도 없다(멈춘 MMIS 와 견준 「두 쪽이 다름」 줄이 쌓이지 않는다)', lines(dir).length === 3, lines(dir).map((e) => e.kind));
        ok('이 파일은 MMIS 쪽 자료·코드를 읽지 않는다', !/weather_alerts(_mmis)?\.json|flattenTree|require\([^)]*(marine_warning_crawler|warning_source|bulletin_compare|marine_client)/.test(read('local_server/services/bulletin_journal.js').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
        // 깨진 상태 파일 — 조용히 넘어가지 않고 기준선부터 다시
        const bad = newDir(); fs.writeFileSync(path.join(bad, 'state.json'), '{깨짐');
        const warns = []; const ow = console.warn; console.warn = (...a) => warns.push(a.join(' '));
        const rb = J.createJournal({ getBulletin: () => ({ zones: B }), getPushes: () => [oldPush], now: () => T0, dir: bad }).run();
        console.warn = ow;
        ok('상태 파일이 깨졌으면 경고를 남기고 기준선부터 다시(옛 푸시를 쏟아 적지 않는다)', rb.events === 1 && lines(bad)[0].kind === 'baseline' && warns.some((w) => /상태 파일을 못 읽음/.test(w)), [rb, warns]);
    }

    console.log('D. 보고서 · 창구');
    {
        const ev = [
            { at: '2027-01-01T10:00:00+09:00', kind: 'mmis_push', title: 'MMIS 때 푸시', target: '부산앞바다', content: '본문', 설명: 'MMIS 기준 실제 푸시: MMIS 때 푸시 (부산앞바다)' },
            { at: '2027-01-01T10:01:00+09:00', kind: 'mismatch_start', unit: '부산앞바다', 설명: '부산앞바다 두 쪽이 달라짐' },
            { at: '2027-01-02T12:00:00+09:00', kind: 'mmis_end', open: ['부산앞바다'], 설명: 'MMIS 수집·비교를 멈춤' },
            { at: '2027-01-02T12:02:00+09:00', kind: 'change', side: 'bulletin', unit: '울산앞바다', 설명: '통보문 울산앞바다: 없음 → 풍랑주의보' },
            { at: '2027-01-02T12:02:05+09:00', kind: 'bulletin_push', title: '🚨 풍랑 주의보 발효', target: '울산앞바다', count: 12, content: '첫 줄\n둘째 줄', 설명: '통보문 기준 실제 푸시: 🚨 풍랑 주의보 발효 (울산앞바다)' },
        ];
        const md = J.reportMarkdown(ev, 'all');
        ok('제목·요약: 통보문 상태 바뀜 1번 · 실제 푸시 1건 · MMIS 와 견주던 때의 줄 2줄(지우지 않고 알린다)', /^# 통보문 특보 기록 \(전체\)/.test(md) && /통보문 상태 바뀜: 1번/.test(md) && /통보문 기준 실제 푸시: 1건/.test(md) && /MMIS 와 견주던 때의 줄: 2줄/.test(md), md.slice(0, 500));
        ok('실제 푸시 칸: 시각 · 제목 · 해역 · 받은 수', /## 통보문 기준 실제 푸시\n\n- 01-02 12:02 🚨 풍랑 주의보 발효 — 울산앞바다 \(받은 수 12\)/.test(md), md);
        ok('시간순 기록에 옛 줄도 그대로 · 푸시 줄 아래 본문', /- 01-01 10:00 MMIS 기준 실제 푸시: MMIS 때 푸시 \(부산앞바다\)\n {2}> 본문/.test(md) && /- 01-02 12:02 통보문 기준 실제 푸시: 🚨 풍랑 주의보 발효 \(울산앞바다\)\n {2}> 첫 줄 \/ 둘째 줄/.test(md));
        ok('부록: 한 줄 = 한 사건(JSON) — kind=bulletin_push 를 그대로 읽을 수 있다', md.split('```jsonl\n')[1].split('\n```')[0].split('\n').map((l) => JSON.parse(l)).filter((e) => e.kind === 'bulletin_push').length === 1);
        ok('옛 줄이 없는 날은 그 요약 줄이 없다', !/MMIS 와 견주던/.test(J.reportMarkdown(ev.slice(3), '2027-01-02')) && /\(2027-01-02\)/.test(J.reportMarkdown(ev.slice(3), '2027-01-02')));
        ok('빈 날도 보고서가 나온다(푸시 없음)', /- 없음/.test(J.reportMarkdown([], '2027-01-03')));
        // 조용한 것 ≠ 이상 없는 것 — 기록기가 멈췄는지 머리에서 보인다
        const at = Date.parse('2027-01-02T03:00:00Z');
        ok('머리에 「기록기가 마지막으로 돈 때」 — 방금 돌았으면 시각만', /- 기록기가 마지막으로 돈 때: 01-02 12:00\n/.test(J.reportMarkdown([], 'all', { lastMs: at, nowMs: at + 2 * 60e3 })));
        ok('10분 넘게 안 돌았으면 ⚠ 와 몇 분째인지', /기록기가 마지막으로 돈 때: 01-02 12:00 — ⚠ 25분째 멈춰 있습니다/.test(J.reportMarkdown([], 'all', { lastMs: at, nowMs: at + 25 * 60e3 })));
        ok('한 번도 안 돌았으면 「아직 없음」', /기록기가 마지막으로 돈 때: 아직 없음/.test(J.reportMarkdown([], 'all', { lastMs: null, nowMs: at })));

        // 창구: 종전 주소 그대로(6시간 정기 점검이 이 주소를 읽는다) — 관리자 토큰 또는 읽기 열쇠
        const dir = newDir(); let t = T0;
        const j = J.createJournal({ getBulletin: () => ({ zones: { 울산앞바다: Z('formal', '주의보') } }), getPushes: () => [], now: () => t, dir });
        j.run();
        const express = require('express'), { createRouter } = require('../routes/bulletin_watch');
        const first = j.lastRunMs(); t += M; j.run();   // 둘째 회차(바뀐 것 없음 — 줄은 안 늘지만 돈 때는 앞으로 간다)
        ok('기록기는 끝까지 돈 회차마다 그 시각을 남긴다 — 바뀐 것이 없는 회차에도(통보문 계산이 없어 건너뛴 회차는 남기지 않는다)', first === T0 && j.lastRunMs() === T0 + M && JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).at === T0 + M && J.createJournal({ getBulletin: () => null, getPushes: () => [], now: () => T0, dir: newDir() }).lastRunMs() === null);
        const app = express(); app.use(express.json());
        app.use(createRouter({ authorize: (req, res, next) => (req.get('X-Admin-Token') === 'adm' ? next() : res.status(401).json({ ok: false })), readAuth: (req, res, next) => (req.get('X-Admin-Token') === 'adm' || req.get('X-Automation-Token') === 'auto' ? next() : res.status(401).json({ ok: false })), journal: Object.assign({}, j, { reportMarkdown: J.reportMarkdown }),   // 창구가 기록기의 「마지막으로 돈 때」를 보고서에 넘긴다
            status: { read: () => ({ updatedAt: 'x', bulletins: [], waiting: [], current: {} }) }, live: { status: () => ({ active: true }) }, watch: { enabled: true } }));
        const srv = http.createServer(app); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
        const get = (p, h) => new Promise((res, rej) => http.get({ host: '127.0.0.1', port: srv.address().port, path: p, headers: h || {} }, (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => res({ code: r.statusCode, body: b, type: r.headers['content-type'], disp: r.headers['content-disposition'] })); }).on('error', rej));
        const a = await get('/api/admin/bulletin-compare/report.md?day=2027-01-02', { 'X-Admin-Token': 'adm' });
        ok('GET /api/admin/bulletin-compare/report.md?day= → 마크다운(그날 기록)', a.code === 200 && /markdown/.test(a.type) && /bulletin_compare_2027-01-02\.md/.test(a.disp) && /^# 통보문 특보 기록 \(2027-01-02\)/.test(a.body) && /기록 시작/.test(a.body) && /기록기가 마지막으로 돈 때: 01-02 12:01 — ⚠/.test(a.body), [a.code, a.body.slice(0, 300)]);
        ok('읽기 열쇠(정기 점검이 쓰는 것)로도 열린다', (await get('/api/admin/bulletin-compare/report.md?day=all', { 'X-Automation-Token': 'auto' })).code === 200);
        ok('토큰 없이는 안 열린다 · day 꼴이 틀리면 400', (await get('/api/admin/bulletin-compare/report.md?day=all')).code === 401 && (await get('/api/admin/bulletin-compare/report.md?day=../x', { 'X-Admin-Token': 'adm' })).code === 400);
        const bs = JSON.parse((await get('/api/admin/bulletin-status', { 'X-Admin-Token': 'adm' })).body);
        ok('GET /api/admin/bulletin-status 에 MMIS 와 다른 곳(diff) 칸이 없다', bs.ok === true && bs.source === 'BULLETIN' && !('diff' in bs), Object.keys(bs));
        srv.close();
        const rw = read('local_server/routes/bulletin_watch.js').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
        ok('창구 파일이 MMIS 비교 기록을 부르지 않는다', !/bulletin_compare'|compare\.(latestDiff|readDay|days|reportMarkdown)/.test(rw) && /journal = require\('\.\.\/services\/bulletin_journal'\)/.test(rw));
    }

    console.log('E. 스케줄 연결 — 기록이 특보 계산·푸시·보고를 흐리지 않는다');
    {
        const src = read('local_server/scheduler.js');
        const at = src.indexOf('function runWarningCycle'), end = src.indexOf('\n}\n', at) + 3, fn = src.slice(at, end);
        const code = fn.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
        ok('특보 회차가 MMIS 수집기·MMIS 비교 기록을 부르지 않는다(require 도 없다)', !/marine_warning_crawler|marineWarningCrawler|bulletin_compare/.test(code), code.match(/marine\w+|bulletin_compare/g));
        ok('차례: 실행기(화면·푸시) → 「됨/안 됨」 보고 → 기록 → 관리자 확인 알림', /bulletin_live'\)\.tick\(st\)[\s\S]*reportBulletin\([\s\S]*bulletin_journal'\)\.run\(\)[\s\S]*bulletin_admin_decide'\)\.notifyNew\(\)/.test(code));
        ok('기록 걸음은 제 오류를 스스로 잡는다(try…catch + 로그)', /\.then\(\(\) => \{ try \{ require\('\.\/services\/bulletin_journal'\)\.run\(\); \} catch \(err\) \{ log\(/.test(code));
        // 실제로 돌려 본다 — 기록이 던져도 「됨」 보고가 그대로고 관리자 확인 알림까지 간다
        const fnSrc = (name) => { const i = src.indexOf('function ' + name + '('); let d = 0, k = src.indexOf('{', src.indexOf(')', i)); const s0 = i; for (; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && --d === 0) break; } return src.slice(s0, k + 1); };
        const run = async (journalThrows) => {
            const c = { live: 0, reports: [], notify: 0, journal: 0, logs: [] }, now = Date.now();
            const mods = {
                './services/bulletin_watch': { enabled: true, run: async () => ({ complete: true }), listsOkMs: () => now, bulletins: () => [] },
                './services/bulletin_status': { STALE_MS: 10 * M, run: () => ({ zones: {}, trails: {} }) }, './services/bulletin_live': { tick: async () => { c.live++; return { groups: [] }; } },
                './services/bulletin_escalation_push': { tick: async () => {} }, './services/bulletin_escalation': { run: () => ({ refs: [], items: {} }) }, './services/bulletin_docs': { sync: async () => {} },
                './services/bulletin_ai_live': { enabled: false }, './services/gale_risk_feed': { save: () => ({ skipped: 'stale' }) },
                './services/bulletin_journal': { run: () => { c.journal++; if (journalThrows) throw new Error('디스크가 가득 참'); return { events: 0 }; } },
                './services/bulletin_admin_decide': { notifyNew: async () => { c.notify++; } },
            };
            const ctx = vm.createContext({ require: (p) => { if (!mods[p]) throw new Error('뜻밖의 require: ' + p); return mods[p]; }, log: (m) => c.logs.push(m), crawlPaused: false, Date, Error, Object, console,
                collectFailAlert: { report: (id, r) => c.reports.push([id, r.ok]) } });
            vm.runInContext(['bulletinGate', 'reportBulletin', 'feedGale', 'runWarningCycle'].map(fnSrc).join('\n') + '\nrunWarningCycle();', ctx);
            await new Promise((r) => setTimeout(r, 20));
            return c;
        };
        const good = await run(false), bad = await run(true);
        ok('평소: 실행기 1번 · 「됨」 보고 · 기록 1번 · 관리자 확인 알림 1번 — MMIS 쪽 파일을 하나도 부르지 않는다(부르면 이 검사가 던진다)', good.live === 1 && good.journal === 1 && good.notify === 1 && good.reports.join() === 'bulletinLive,true', good);
        ok('기록이 던져도: 「됨」 보고 그대로(「안 됨」으로 바뀌지 않는다) · 관리자 확인 알림까지 간다 · 로그 한 줄', bad.live === 1 && bad.reports.join() === 'bulletinLive,true' && bad.notify === 1 && bad.logs.some((l) => /bulletin_journal.*디스크가 가득 참/.test(l)), bad);
    }

    console.log('F. 📋 통보문 팝업 창구 — MMIS 대체 경로 없이 「못 받는 중」과 「없음」을 가른다');
    {
        const src = read('local_server/routes/weather.js');
        const at = src.indexOf("router.get('/api/zone-bulletins'"), end = src.indexOf('\n});\n', at) + 5, route = src.slice(at, end);
        ok('창구 코드에 MMIS 대체 경로가 없다(목록 받기 · 관할 지방청 표 · 자식 통보문 병합)', !/marineClient|fetchWarn|ZONE_HOME_OFFICE|childBulletin|_getZoneBulletinData/.test(src) && !/require\([^)]*(marine_client|zone_home_office|child_bulletin)/.test(src));
        const call = async ({ dm, fresh, boom, zone = '울산앞바다' }) => {
            const mods = {
                '../services/bulletin_status': { read: () => ({}), zoneBulletins: () => { if (boom) throw new Error('계산 파일이 깨짐'); return dm; }, listsFresh: () => fresh, keepLivePdf: async () => {} },
                '../services/bulletin_watch': { bulletins: () => [] }, '../services/bulletin_docs': { pages: () => [], file: () => null },
            };
            let handler = null; const out = { code: 200, body: null };
            const res = { status(c) { out.code = c; return res; }, json(b) { out.body = b; return res; } };
            const ctx = vm.createContext({ router: { get: (p, h) => { handler = h; } }, require: (p) => { if (!mods[p]) throw new Error('뜻밖의 require: ' + p); return mods[p]; }, console: { warn() {}, log() {} }, _pdfExists: async () => false, String, Date });
            vm.runInContext(route, ctx);
            await handler({ query: { zone } }, res);
            return out;
        };
        const a = await call({ dm: { cut: false, bulletins: [{ time: '2027.01.02 11:00', title: '풍랑주의보 발표' }] }, fresh: true });
        ok('발자취가 있으면 그대로 준다(종전과 같다)', a.code === 200 && a.body.count === 1 && a.body.source === 'bulletin' && a.body.bulletins[0].title === '풍랑주의보 발표', a);
        const b = await call({ dm: null, fresh: false });
        ok('발자취를 못 주고 통보문을 지금 못 받는 중 → 503 + stale:true(빈 목록) — 「없습니다」로 보이지 않게', b.code === 503 && b.body.stale === true && Array.isArray(b.body.bulletins) && b.body.bulletins.length === 0, b);
        const c = await call({ dm: null, fresh: true });
        ok('통보문은 최신인데 그 해역 발자취가 없음 → 200 빈 목록(stale 아님)', c.code === 200 && c.body.count === 0 && !c.body.stale && c.body.bulletins.length === 0, c);
        const d = await call({ boom: true, fresh: true });
        ok('계산을 읽다 오류 → 500(MMIS 로 넘어가지 않는다)', d.code === 500 && /조회 실패/.test(d.body.error), d);
        const e = await call({ dm: null, fresh: true, zone: '' });
        ok('해역 이름이 없으면 400', e.code === 400);
        const cl = read('client/js/forecast/alerts/alert_history.js');
        ok('휴대폰 화면: stale 이면 「지금 받아 오지 못하고 있습니다」 — 「없습니다」보다 먼저 본다', cl.indexOf('data.stale') > 0 && cl.indexOf('data.stale') < cl.indexOf("통보문이 없습니다.") && /통보문을 지금 받아 오지 못하고 있습니다/.test(cl));
        ok('PC 화면: 200 이 아니면 앞서 받은 목록을 그대로 둔다', /fetch\('\/api\/zone-bulletins\?zone=' \+ encodeURIComponent\(name\)\)\.then\(function \(r\) \{ if \(!r\.ok\) throw 0;/.test(read('client/js/pc-layout/pc_warn.js')));
    }

    console.log('G. GET /api/admin/bulletin-status — diff 칸 없음(2027-01-02 · test_bulletin_compare 에서 옮김)');
    {
        const { createRouter } = require('../routes/bulletin_watch');
        const X = { atMs: 1, count: 2, zones: [] };
        const call = (latest) => {
            const router = createRouter({ status: { read: () => ({ updatedAt: 'u', bulletins: 3, waiting: [], current: {} }) }, compare: { latestDiff: () => latest }, journal: { latestDiff: () => latest }, authorize: (q, r, n) => n() });
            const layer = router.stack.find((l) => l.route && l.route.path === '/api/admin/bulletin-status');
            const res = { h: {}, set(k, v) { this.h[k] = v; }, status(c) { this.code = c; return this; }, json(o) { this.body = o; } };
            layer.route.stack.at(-1).handle({ query: {} }, res);
            return res.body;
        };
        ok('응답에 diff 칸이 없다(2027-01-02 MMIS 비교를 멈춤 — 비교 쪽에 무엇이 있어도 싣지 않는다) · 기존 칸은 그대로', !('diff' in call(X)) && call(X).bulletins === 3 && call(X).source === 'BULLETIN');
        ok('비교 전이어도 같다', !('diff' in call(null)));
    }

    console.log('H. 메인 [MMIS][통보문] 버튼 — 없앴다(2026-11-30) · 자식만 특보 카드(test_bulletin_compare 에서 옮김)');
    {
        const root = path.join(__dirname, '..', '..');
        const html = fs.readFileSync(path.join(root, 'client/index2.html'), 'utf8');
        const data = fs.readFileSync(path.join(root, 'client/js/forecast/alerts/data.js'), 'utf8');
        // 사용자 2026-11-30 「머지하면 메인화면에 있는 통보문 MMIS 버튼은 없애줘」 — 버튼·상이 줄·스크립트·data.js 갈고리가 남아 있지 않다
        ok('메인 화면에 [MMIS][통보문] 버튼·상이 줄·스크립트가 없다', !/alert-source-toggle|ast-diff-line|alert_source_toggle|setAlertSource/.test(html) && !fs.existsSync(path.join(root, 'client/js/forecast/alerts/alert_source_toggle.js')));
        ok('data.js 는 언제나 /api/weather-alerts 만 받는다(출처 전환 갈고리 없음 — 두 곳)', !/__alertSource/.test(data) && (data.match(/fetch\('\/api\/weather-alerts'/g) || []).length === 2);
        // 「자식만 특보」 부모 카드(서버 bulletin_status.fillParents → 나무 kidsOnly) — 사용자 2026-11-18 「부모해역명 오른쪽에 풍랑주의보를 빼고 일부해역만 이라고만 뱃지」
        {
            const calls = []; const mkEl = () => ({ style: {}, children: [], className: '', textContent: '', innerHTML: '', appendChild(c) { this.children.push(c); } });
            const sbx = { console, window: {}, document: {}, appState: { alerts: [], coastalAlerts: {} }, getKfTime: () => '202508131200', CONFIG: {} };
            vm.runInNewContext(data + '\n;this.__p = processSingleAlert;', sbx);
            const alerts = [], cmap = {};
            sbx.__p('인천·경기남부앞바다', { wrnTp: '풍랑', wrnLvl: '주의보', tmFc: '2025년 08월 13일 09시 10분', tmEf: '2025년 08월 13일 09시 10분', kidsOnly: true }, false, alerts, { '인천·경기남부앞바다중먼평수구역': { wrnTp: '풍랑', wrnLvlNm: '주의보', tmEf: '2025년 08월 13일 09시 10분' } }, cmap, []);
            ok('data.js: 나무의 kidsOnly 가 부모 카드 줄로 넘어오고, 자식 줄은 물려받지 않음', alerts.length === 1 && alerts[0].kidsOnly === true && cmap['인천·경기남부앞바다중먼평수구역'].length === 1 && !cmap['인천·경기남부앞바다중먼평수구역'][0].kidsOnly, { a: alerts[0] && alerts[0].kidsOnly, c: cmap });
            const alerts2 = []; sbx.__p('서해중부안쪽먼바다', { wrnTp: '풍랑', wrnLvl: '주의보', tmFc: '', tmEf: '2025년 08월 13일 07시 00분' }, false, alerts2, null, {}, []);
            ok('data.js: 보통 카드(MMIS·부모 자신 특보)에는 kidsOnly 가 없음', alerts2.length === 1 && !('kidsOnly' in alerts2[0]));
            const render = fs.readFileSync(path.join(root, 'client/js/forecast/alerts/render.js'), 'utf8');
            ok('render.js: kidsOnly 카드는 등급 배지를 비우고 「일부 해역만」만 달며, 부모 시각 줄을 그리지 않음', /const kidsOnly = sortedAlerts\.some\(\(a\) => a && a\.kidsOnly\);\s*if \(kidsOnly\) \{\s*badgeContainer\.innerHTML = '';[\s\S]{0,200}textContent = '일부 해역만'/.test(render) && /if \(alert\.isDummy \|\| kidsOnly\) return;/.test(render));
        }
    }

    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('실행 오류:', e); process.exit(1); });
