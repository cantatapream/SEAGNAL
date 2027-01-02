/**
 * 통보문 기준 실행기(services/bulletin_live) · 기준 스위치(services/warning_source) · 그림자 MMIS(marine_warning_crawler) · 늦어짐 안내 · 관리자 화면 검사.
 * 실행: node local_server/scripts/test_bulletin_live.js
 * 사용자 확정 2026-11-30 「통보문 방식으로 전환 … MMIS 정보가 아니라 통보문 기준으로 푸시 알림이 나가도록」 ·
 *   ① 보충분으로 푸시 안 냄 · ② 통보문을 못 받는 동안 화면 잠금(보충이 끝날 때까지) → 2026-12-27 잠그지 않고 안내 띠 · ④ 처음 켠 직후 푸시 안 냄(README 한곳 모음).
 * 보내기·파일 쓰기·시계는 모두 가짜로 끼운다(실제 푸시·저장소 data 파일을 건드리지 않는다). 시각은 고정값만.
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const BS = require('../services/bulletin_status');
const { createLive } = require('../services/bulletin_live');

let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 500) : '')); } };
const T = Date.parse('2026-11-23T09:00:00+09:00'), M = 60e3, H = 3600e3;
const FAR = '동해중부바깥먼바다', FAR2 = '동해남부북쪽바깥먼바다';
const yebi = (u) => ({ parent: u, kind: 'yebi', type: '풍랑', level: '예비', tmFc: '2026년 11월 22일 16시 00분', tmEf: '2026년 11월 23일 오후(12시~18시)', clr: '', inMs: T - 17 * H, endMs: T + 9 * H });
const formal = (u, efMs) => ({ parent: u, kind: 'formal', type: '풍랑', level: '주의보', tmFc: '2026년 11월 23일 09시 00분', tmEf: '2026년 11월 23일 11시 00분', efMs, clr: '24일 오전(09시~12시)', inMs: T, issueMs: T });
const stOf = (zones, t, listsOk = t) => ({ updatedAt: new Date(t).toISOString(), zones, current: BS.toTree(zones, t), listsOkMs: listsOk });

/** 가짜를 끼운 실행기 한 벌. env.mode·env.catchUp·env.sendOk·env.recompute 를 바꿔 가며 쓴다. */
function mk(file) {
    const env = { mode: 'bulletin', catchUp: false, catchUpEnd: 0, diffThrow: false, sendOk: true, recompute: null, sent: [], wrote: [], dispatched: 0, logs: [], gate: null };
    const make = () => createLive({
        file,
        source: { isBulletin: () => env.mode === 'bulletin', get: () => ({ source: env.mode }) },
        status: { STALE_MS: BS.STALE_MS, toTree: BS.toTree, compute: (list, ms) => { if (env.recompute instanceof Error) throw env.recompute; return { zones: env.recompute }; } },
        watch: { catchingUp: () => env.catchUp, catchUpEndMs: () => env.catchUpEnd, bulletins: () => [] },
        ai: { enabled: false },
        push: { diffToGroups: (...a) => { if (env.diffThrow) throw new Error('견주기 실패'); return require('../services/bulletin_push').diffToGroups(...a); } },
        send: async (g) => { if (env.gate) await env.gate; env.sent.push(g); return env.sendOk; },
        writeTrees: (p, c) => env.wrote.push({ p, c }),
        dispatch: async () => { env.dispatched++; },
        now: () => T, log: (m) => env.logs.push(m),
    });
    return { env, make };
}
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bl_')), 'state.json');

(async () => {
    console.log('A. 기준 스위치 · 처음에는 기준선만');
    {
        const { env, make } = mk(tmp()); const L = make();
        env.mode = 'mmis';
        const r0 = await L.tick(stOf({ [FAR]: yebi(FAR) }, T));
        ok('MMIS 기준이면 아무것도 하지 않는다(보내기·파일 쓰기·위치 신호 0)', r0.skipped === 'mmis' && !env.sent.length && !env.wrote.length && !env.dispatched && L.delay().delayed === false, r0);
        env.mode = 'bulletin';
        ok('통보문 기준으로 바꾼 직후(첫 계산 전)에는 「늦어짐」이다', L.delay().delayed === true);
        const r1 = await L.tick(stOf({ [FAR]: yebi(FAR) }, T));
        ok('바꾼 첫 회차: 이미 있는 특보를 푸시로 내지 않고 기준선만(④) — 화면 파일은 통보문 기준으로 쓴다', r1.baseline && r1.groups.length === 0 && env.sent.length === 1 && env.sent[0].length === 0 && env.wrote.length === 1 && env.dispatched === 1, r1);
        ok('그 뒤에는 「늦어짐」이 걷힌다', L.delay(T + M).delayed === false);
        const r2 = await L.tick(stOf({ [FAR]: yebi(FAR), [FAR2]: yebi(FAR2) }, T + M));
        ok('다음 회차: 새로 생긴 예비만 발표 푸시', !r2.baseline && r2.groups.length === 1 && r2.groups[0].templateId === 'publish' && r2.groups[0].items[0].zones.join() === FAR2 && env.sent[1] === r2.groups, r2.groups);
        const r3 = await L.tick(stOf({ [FAR]: yebi(FAR), [FAR2]: yebi(FAR2) }, T + 2 * M));
        ok('바뀐 것이 없으면 빈 묶음으로 미발송분 재시도만 부른다', r3.groups.length === 0 && env.sent[2].length === 0);
        ok('기록: 기준선 1줄 + 푸시 1줄(바뀐 것 없는 회차는 안 적는다)', L.status().log.length === 2 && L.status().log[0].baseline && L.status().log[1].groups[0].zones.join() === FAR2, L.status().log);
        env.mode = 'mmis'; await L.tick(stOf({ [FAR]: yebi(FAR) }, T + 3 * M)); env.mode = 'bulletin';
        const r4 = await L.tick(stOf({}, T + 4 * M));
        ok('MMIS 로 갔다가 다시 통보문 기준으로 오면 또 기준선부터', !!r4.baseline && r4.groups.length === 0, r4);
    }

    console.log('B. 통보문을 못 받는 동안 — 멈추고 늦어짐을 알린다(②), 다시 받으면 달라진 곳만');
    {
        const { env, make } = mk(tmp()); const L = make();
        await L.tick(stOf({ [FAR]: formal(FAR, T - H) }, T));
        const n0 = env.wrote.length;
        const held = await L.tick(stOf({}, T + 12 * M, T + M));   // 목록을 11분째 못 받음 — 그 사이 계산으로는 특보가 끝난 것처럼 보여도
        ok('목록을 10분 넘게 못 받으면 멈춘다 — 푸시도 화면 파일도 그대로', held.held === true && env.wrote.length === n0 && env.sent.length === 1, held);
        ok('멈춘 동안 「늦어짐」이다(까닭이 적힌다)', L.delay(T + 12 * M).delayed === true && /10분/.test(L.delay(T + 12 * M).why));
        const back = await L.tick(stOf({ [FAR]: formal(FAR, T - H), [FAR2]: formal(FAR2, T - H) }, T + 30 * M));
        ok('다시 받으면 멈추기 전 상태와 견줘 달라진 곳만 한 번 보낸다(끝난 것처럼 보였던 것은 안 나감)', back.groups.length === 1 && back.groups[0].templateId === 'active' && back.groups[0].items.length === 1 && back.groups[0].items[0].zones.join() === FAR2, back.groups);
        ok('「늦어짐」이 걷힌다', L.delay(T + 30 * M).delayed === false);
        ok('오래 안 돌면(계산이 10분 넘게 없음) 「늦어짐」이다', L.delay(T + 41 * M).delayed === true);
    }

    console.log('C. 끊긴 동안 보충 — 보충이 끝날 때까지 멈추고, 끝난 첫 회차는 기준선만(①)');
    {
        const { env, make } = mk(tmp()); const L = make();
        await L.tick(stOf({ [FAR]: formal(FAR, T - H) }, T));
        env.catchUp = true;
        const h = await L.tick(stOf({ [FAR2]: formal(FAR2, T - H) }, T + M));
        ok('보충 중에는 목록이 방금 받아졌어도 멈춘다', h.held === true && /보충/.test(h.why) && L.delay(T + M).delayed === false /* 아직 10분 전 */ && env.sent.length === 1, h);
        ok('보충이 10분 넘게 이어지면 「늦어짐」이다', L.delay(T + 11 * M).delayed === true && /보충/.test(L.delay(T + 11 * M).why));
        env.catchUp = false;
        const r = await L.tick(stOf({ [FAR2]: formal(FAR2, T - H) }, T + 20 * M));
        ok('보충이 끝난 첫 회차: 그 사이 바뀐 것을 푸시로 내지 않는다(기준선)', !!r.baseline && r.groups.length === 0 && /보충/.test(r.baseline), r);
        const r2 = await L.tick(stOf({}, T + 21 * M));
        ok('그다음부터는 평소대로(해제 푸시)', r2.groups.length === 1 && r2.groups[0].templateId === 'release', r2.groups);
    }

    {
        // 보충이 한 회차 안에서 시작해 끝남(서버가 3일 넘게 꺼졌다 켜짐) — 멈춤을 한 번도 안 거친다. 독립 검토 2026-11-30 재현 건.
        const { env, make } = mk(tmp()); const L = make();
        await L.tick(stOf({ [FAR]: formal(FAR, T - H) }, T));
        env.catchUpEnd = T + 4 * 86400e3 - M;
        const r = await L.tick(stOf({}, T + 4 * 86400e3));
        ok('마지막 정상 계산 뒤에 보충이 끝난 적이 있으면 기준선만 — 며칠 전 끝난 특보의 「해제」가 나가지 않는다', !!r.baseline && r.groups.length === 0, r);
        const r2 = await L.tick(stOf({ [FAR2]: yebi(FAR2) }, T + 4 * 86400e3 + M));
        ok('그 보충은 한 번만 기준선으로 친다(다음 회차부터 평소대로)', !r2.baseline && r2.groups.length === 1 && r2.groups[0].templateId === 'publish', r2);
    }

    console.log('D. 서버를 다시 켠 첫 회차 — 앞 상태를 지금 코드로 다시 읽는다');
    {
        const f = tmp(); const a = mk(f); const L1 = a.make();
        await L1.tick(stOf({ [FAR]: formal(FAR, T - H) }, T));
        await L1.tick(stOf({ [FAR]: formal(FAR, T - H) }, T + M));
        // 다시 켬(새 실행기, 같은 파일). 새 코드는 그때 이미 FAR2 도 발효 중이었다고 읽는다 — 이것은 새 소식이 아니다.
        const b = mk(f); b.env.recompute = { [FAR]: formal(FAR, T - H), [FAR2]: formal(FAR2, T - H) };
        const L2 = b.make();
        const r = await L2.tick(stOf({ [FAR]: formal(FAR, T - H), [FAR2]: formal(FAR2, T - H), '제주도남동쪽안쪽먼바다': yebi('제주도남동쪽안쪽먼바다') }, T + 4 * M));
        ok('코드가 바뀌어 달라진 읽기(FAR2 발효)는 푸시로 내지 않고, 그 사이 진짜 새로 생긴 것만 낸다', r.groups.length === 1 && r.groups[0].templateId === 'publish' && r.groups[0].items[0].zones.join() === '제주도남동쪽안쪽먼바다', r.groups);
        ok('그 사실을 기록에 남긴다', b.env.logs.some((m) => /다시 읽으니 1묶음이 다르다/.test(m)), b.env.logs);
        const c = mk(f); c.env.recompute = new Error('다시 계산 실패'); const L3 = c.make();
        const J = '제주도남동쪽안쪽먼바다';
        const r3 = await L3.tick(stOf({ [FAR2]: formal(FAR2, T - H), [J]: yebi(J) }, T + 6 * M));
        ok('다시 계산이 실패하면 저장해 둔 상태로 견준다(푸시를 잃지 않는다)', r3.groups.length === 1 && r3.groups[0].templateId === 'release' && r3.groups[0].items[0].zones.join() === FAR, r3.groups);
        const d = mk(f); d.env.recompute = { [FAR2]: formal(FAR2, T - H), [J]: yebi(J) }; const L4 = d.make();
        await L4.tick(stOf({ [FAR2]: formal(FAR2, T - H), [J]: yebi(J) }, T + 7 * M));
        ok('다시 켠 사이 바뀐 것이 없으면 아무것도 안 나간다', d.env.sent.length === 1 && d.env.sent[0].length === 0);
    }

    console.log('E. 보내는 중 겹침 · 보내기 실패');
    {
        const { env, make } = mk(tmp()); const L = make();
        await L.tick(stOf({}, T));
        let open; env.gate = new Promise((r) => { open = r; });
        const p1 = L.tick(stOf({ [FAR]: yebi(FAR) }, T + M));
        const r2 = await L.tick(stOf({ [FAR]: yebi(FAR), [FAR2]: yebi(FAR2) }, T + 2 * M));
        ok('앞 회차가 아직 보내는 중이면 이번 회차는 건너뛴다', r2.skipped === 'running');
        open(); await p1; env.gate = null;
        const r3 = await L.tick(stOf({ [FAR]: yebi(FAR), [FAR2]: yebi(FAR2) }, T + 3 * M));
        ok('건너뛴 사이의 바뀜은 다음 회차가 낸다(빠지지 않는다)', r3.groups.length === 1 && r3.groups[0].items[0].zones.join() === FAR2, r3.groups);
        env.sendOk = false;
        const r4 = await L.tick(stOf({ [FAR2]: yebi(FAR2) }, T + 4 * M));
        ok('보내기가 실패해도 상태는 나아간다(재시도는 push_sender 의 미발송 목록이 맡는다) — 기록에 실패로 남는다', r4.sent === false && L.status().log.slice(-1)[0].sent === false);
        const r5 = await L.tick(stOf({ [FAR2]: yebi(FAR2) }, T + 5 * M));
        ok('같은 바뀜을 다시 만들지 않는다', r5.groups.length === 0);
    }

    {
        const { env, make } = mk(tmp()); const L = make();
        await L.tick(stOf({}, T));
        env.diffThrow = true;
        const r = await L.tick(stOf({ [FAR]: yebi(FAR) }, T + M));
        ok('견주다 예외가 나면 그 회차 푸시만 건너뛰고 상태는 나아간다(매분 같은 예외로 멈추지 않게) — 기록에 남는다', r.groups.length === 0 && L.status().log.slice(-1)[0].error === '견주기 실패' && L.delay(T + 2 * M).delayed === false, [r, L.status().log.slice(-1)]);
        env.diffThrow = false;
        const r2 = await L.tick(stOf({ [FAR]: yebi(FAR), [FAR2]: yebi(FAR2) }, T + 2 * M));
        ok('다음 회차는 평소대로', r2.groups.length === 1 && r2.groups[0].items[0].zones.join() === FAR2, r2.groups);
        const fresh = mk(tmp()); fresh.env.mode = 'mmis';
        let st = null, threw = null; try { st = fresh.make().status(); } catch (e) { threw = e.message; }
        ok('서버를 켠 직후(한 번도 안 돈 때) MMIS 기준에서 상태를 물어도 던지지 않는다(독립 검토 — 서버가 꺼지던 결함)', threw === null && st && st.active === false && st.delay.delayed === false && Array.isArray(st.log), threw);
    }

    console.log('F. 늦어져도 화면을 잠그지 않는다 — 점검 상태에 「늦어짐」만 싣는다(사용자 2026-12-27)');
    {
        const adminJs = fs.readFileSync(path.join(__dirname, '..', 'routes', 'admin.js'), 'utf8');
        ok('GET /api/block-status 가 warningDelay 를 싣고 차단 목록은 건드리지 않는다', /warningDelay: require\('\.\.\/services\/bulletin_live'\)\.publicDelay\(\)/.test(adminJs) && !/withLock\(maintenance\)/.test(adminJs));
        const { env, make } = mk(tmp()); const L = make();
        await L.tick(stOf({}, T));
        ok('늦어짐에는 마지막으로 제대로 계산한 때가 함께 온다', L.delay(T + 9 * M).delayed === false && L.delay(T + 10 * M).delayed === true && L.delay(T + 10 * M).okMs === T, L.delay(T + 10 * M));
        env.mode = 'mmis';
        ok('MMIS 기준이면 늦어짐이 아니다', L.delay(T + 60 * M).delayed === false);
    }

    console.log('G. 기준 스위치 파일 · 통보문 자료 신선도(③)');
    {
        //   [통보문 고정 2027-01-02] 종전에는 설정 파일이 없거나 깨지면 MMIS 기준이었다 — 그러면 통보문 실행기가 아무것도 내지 않는데 「정상」으로 보고된다(설계 §13.2 A1).
        //   파일에 무엇이 적혀 있든(옛 되돌리기 값 'mmis' · 깨진 글) 통보문이고, 바꾸는 함수가 없다.
        const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ws_')), 'warning_source.json');
        process.env.WARNING_SOURCE_FILE = f;
        fs.writeFileSync(f, JSON.stringify({ source: 'mmis', at: '2026-12-01T00:00:00.000Z', by: 'admin' }));
        delete require.cache[require.resolve('../services/warning_source')];
        const WS = require('../services/warning_source');
        ok('기준은 통보문 고정 — 옛 설정 파일에 mmis 가 적혀 있어도', WS.get().source === 'bulletin' && WS.isBulletin() === true);
        fs.writeFileSync(f, '{깨진');
        ok('설정 파일이 깨져도 · 없어도 통보문', WS.isBulletin() === true && (fs.rmSync(f), WS.isBulletin() === true));
        ok('바꾸는 함수가 없다 · 설정 파일을 읽지 않는다', WS.set === undefined && !/require\(|readFileSync|process\.env/.test(fs.readFileSync(require.resolve('../services/warning_source'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')));
        delete process.env.WARNING_SOURCE_FILE;
        const sf = path.join(path.dirname(f), 'bs.json');
        fs.writeFileSync(sf, JSON.stringify({ listsOkMs: T }));
        ok('신선도: 10분 안이고 보충 중이 아니면 참 · 10분이 넘거나 보충 중이면 거짓 · 계산 결과가 없으면 거짓',
            BS.listsFresh(T + 9 * M, { file: sf, watch: { catchingUp: () => false } }) === true && BS.listsFresh(T + 10 * M, { file: sf, watch: { catchingUp: () => false } }) === false
            && BS.listsFresh(T + M, { file: sf, watch: { catchingUp: () => true } }) === false && BS.listsFresh(T, { file: sf + '.none', watch: { catchingUp: () => false } }) === false);
        const wj = fs.readFileSync(path.join(__dirname, '..', 'routes', 'weather.js'), 'utf8');
        ok('격상 가능성 카드(/api/zone-escalations)는 낡은 자료면 빈 목록(③)', /const fresh = require\('\.\.\/services\/bulletin_status'\)\.listsFresh\(now\);/.test(wj) && /Object\.entries\(\(fresh && st && st\.items\) \|\| \{\}\)/.test(wj));
    }

    console.log('H. 화면용 나무 — 발표됐지만 발효 전인 특보는 다가오는 칸에(「예비」 + 정확한 발효 시각)');
    {
        const P = '울산앞바다', K = '울산앞바다중연안바다';
        const z = { [P]: Object.assign(formal(P, T + 2 * H), { parent: P }), [K]: Object.assign(formal(P, T + 2 * H)) };
        const leaf = (tree) => { let hit = null; (function w(o) { if (!o || typeof o !== 'object') return; for (const [k, v] of Object.entries(o)) { if (k === P) hit = v; else w(v); } })(tree); return hit; };
        const before = leaf(BS.toTree(z, T)), after = leaf(BS.toTree(z, T + 2 * H));
        ok('발효 전: 부모는 current 비고 upcoming 에 예비·정확한 시각 · 자식도 예비', before.current === null && before.upcoming.wrnLvlNm === '예비' && /11시 00분/.test(before.upcoming.tmEf) && before.children[K].wrnLvlNm === '예비', before);
        ok('발효 시각이 되면 current 로(주의보) · 자식도 주의보', after.current.wrnLvlNm === '주의보' && after.upcoming === null && after.children[K].wrnLvlNm === '주의보', after);
        ok('출처 표시는 BULLETIN', before.upcoming.source === 'BULLETIN');
    }

    console.log('I. MMIS 그림자 · 스케줄 · 발송기 · 비교 기록(코드 연결)');
    {
        const cr = fs.readFileSync(path.join(__dirname, '..', 'marine_warning_crawler.js'), 'utf8');
        ok('크롤러가 스위치를 직접 본다(통보문 기준이면 그림자)', /shadow = shadow \|\| require\('\.\/services\/warning_source'\)\.isBulletin\(\)/.test(cr));
        ok('그림자: 사용자 푸시를 보내지 않는다 — 바뀜은 계산만 하고 버린다', /if \(shadow && !opts\.dryRun\) \{[\s\S]{0,400}_userChanges = _buildUserPushChanges\(prevForDiff, curr\);[\s\S]{0,200}\} else\s+if \(!opts\.dryRun && pushSender/.test(cr));
        ok('그림자: 위치기반 신호·자식 통보문 보강을 하지 않는다', /if \(!opts\.dryRun && !shadow\) \{\s+try \{\s+await require\('\.\/services\/location_alert_dispatch'\)/.test(cr) && /if \(!opts\.dryRun && !shadow && childBulletin\)/.test(cr));
        ok('그림자: 특보현황을 앱 파일이 아니라 그림자 파일에 쓴다(처음 켠 주기·평소 주기 — 주기 도중 기준이 바뀌어도)', cr.includes('_writeWeatherAlertsJson(new StateSnapshot(), curr, alertsFile);') && cr.includes('_writeWeatherAlertsJson(prevForDiff, curr, fileNow);') && /if \(!fileNow && require\('\.\/services\/warning_source'\)\.isBulletin\(\)\) fileNow = _WEATHER_ALERTS_MMIS_FILE;/.test(cr) && /const alertsFile = shadow \? _WEATHER_ALERTS_MMIS_FILE : undefined;/.test(cr) && !/_writeWeatherAlertsJson\((?:new StateSnapshot\(\)|prevForDiff), curr\);/.test(cr));
        ok('그림자: 관리자 시험 푸시 예약을 쓰지 않는다', /const forceBaseline = !shadow && /.test(cr));
        const C = require('../marine_warning_crawler');
        const tf = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wa_')), 'wa.json');
        fs.writeFileSync(tf, JSON.stringify({ lastReportId: 'keep', processedReportIds: [1], pendingRetries: { a: 1 } }));
        C._writeWeatherAlertsTrees({ a: 1 }, { b: 2 }, tf);
        const w = JSON.parse(fs.readFileSync(tf, 'utf8'));
        ok('나무 쓰기: previous·current 를 그대로 쓰고 옛 파일의 메타는 지킨다', w.previous.a === 1 && w.current.b === 2 && w.lastReportId === 'keep' && w.pendingRetries.a === 1 && !!w.updatedAt, w);
        ok('그림자 파일은 앱 파일과 다른 이름', C._WEATHER_ALERTS_MMIS_FILE !== C._WEATHER_ALERTS_FILE && /weather_alerts_mmis\.json$/.test(C._WEATHER_ALERTS_MMIS_FILE));
        const sch = fs.readFileSync(path.join(__dirname, '..', 'scheduler.js'), 'utf8');
        ok('스케줄: 통보문 기준 계산 다음에 실행기를 부르고, 그다음에 통보문 특보 기록(MMIS 비교 기록은 2027-01-02 부르지 않는다)', /return require\('\.\/services\/bulletin_live'\)\.tick\(st\)\.catch\([\s\S]{0,120}\)\s*;\s*\}\)\s*\.then\(\(r\) => reportBulletin\([^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*\.then\(\(\) => \{ try \{ require\('\.\/services\/bulletin_journal'\)\.run\(\); \}/.test(sch) && !/require\('\.\/services\/bulletin_compare'\)/.test(sch.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
        const ps = fs.readFileSync(path.join(__dirname, '..', 'push_sender.js'), 'utf8');
        ok('발송기: 묶음 보내기는 점검 모드면 안 보내고, 빈 묶음이면 미발송분 재시도 · MMIS 길과 같은 보내기 함수를 쓴다', /async function sendGroups\(groupList, options = \{\}\) \{\s+if \(!groupList \|\| groupList\.length === 0\) return await retryPendingPushes\(\);\s+if \(isPushBlocked\(\)\)/.test(ps) && /return await _sendGroupList\(groupKeys\.map/.test(ps) && /return await _sendGroupList\(groupList\.map/.test(ps));
        const bc = fs.readFileSync(path.join(__dirname, '..', 'services', 'bulletin_compare.js'), 'utf8');
        ok('비교 기록: 통보문 기준일 때 MMIS 쪽은 그림자 파일을 읽고, 실제 푸시를 「통보문 기준 실제 푸시」로 적는다', /const mmisFile = \(\) => \(bulletinMode\(\) \? ALERTS_MMIS_FILE : ALERTS_FILE\);/.test(bc) && /kind: liveBulletin \? 'bulletin_push' : 'mmis_push'/.test(bc) && /for \(const v of liveBulletin \? \[\] : Object\.values\(virtual\)\)/.test(bc));
    }

    console.log('J. 관리자 화면 — 특보 기준 칸');
    {
        const rt = fs.readFileSync(path.join(__dirname, '..', 'routes', 'bulletin_watch.js'), 'utf8');
        ok('창구: 상태 보기는 관리자 인증 · 기준 바꾸기(POST)는 없다', /router\.get\('\/api\/admin\/warning-source', authorize/.test(rt) && !/router\.post\('\/api\/admin\/warning-source'/.test(rt) && !/source\.set\(/.test(rt));
        {
            const { createRouter } = require('../routes/bulletin_watch');
            const mk = (live, watchOn) => {
                const router = createRouter({ watch: { enabled: watchOn }, live, authorize: (q, r, n) => n() });
                const g = router.stack.find((l) => l.route && l.route.path === '/api/admin/warning-source' && l.route.methods.get);
                const p = router.stack.find((l) => l.route && l.route.path === '/api/admin/warning-source' && l.route.methods.post);
                const res = { set() {}, status(c) { this.code = c; return this; }, json(b2) { this.body = b2; } };
                g.route.stack.at(-1).handle({}, res); return { body: res.body, code: res.code, post: !!p };
            };
            const g1 = mk({ status: () => ({ lastOkMs: 5, delay: { delayed: false }, log: [] }) }, true), g2 = mk({ status: () => { throw new Error('고장'); } }, false);
            ok('창구(실행): 상태 보기 = 실행기 상태 + 관찰기 켜짐 · 실행기가 던지면 500(서버는 살아 있다) · POST 길이 없다',
                g1.body.ok === true && g1.body.lastOkMs === 5 && g1.body.watchEnabled === true && g1.body.diff === undefined && g1.post === false && g2.code === 500 && g2.body.ok === false && /고장/.test(g2.body.error), [g1, g2]);
        }
        const src = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'js', 'admin', 'admin_bulletin_watch.js'), 'utf8');
        const win = { fetch: () => new Promise(() => {}) }; win.window = win;
        const ctx = vm.createContext({ window: win, document: { getElementById: () => null }, fetch: win.fetch, console });
        vm.runInContext(src, ctx);
        const t1 = win.__bwSourceText({ lastOkMs: T, delay: { delayed: false }, log: [] });
        const t2 = win.__bwSourceText({ lastOkMs: T, delay: { delayed: true, why: '통보문 목록을 10분 넘게 못 받음' },
            log: [{ atMs: T, baseline: '처음(앞 상태 없음)', groups: [] }, { atMs: T + M, sent: true, groups: [{ templateId: 'publish', typeName: '풍랑', level: '주의보', zones: ['울산앞바다'] }], skipped: [] }] });
        ok('글: 정상이면 「정상 · 마지막 계산」 · 늦어지면 까닭(「정상」은 안 적는다) · 최근 보낸 푸시(새것이 위)', /정상<\/b> · 마지막 계산 /.test(t1.head) && t1.log === '' && !/정상/.test(t2.head) && /fa-clock" aria-hidden="true"><\/i> 특보 확인 늦어짐\(앱에 안내 띠\) — 통보문 목록을 10분 넘게 못 받음/.test(t2.head) && t2.log.indexOf('publish') < t2.log.indexOf('기준선만'), [t1, t2]);
        const t3 = win.__bwSourceText({ delay: { delayed: true, why: '통보문 기준 계산이 10분 넘게 멈춤' }, watchEnabled: false, log: [] });
        ok('글: 계산한 적이 없으면 「아직 없음」 · 관찰기가 꺼져 있으면 그렇게 적는다', /마지막 계산 아직 없음/.test(t3.head) && /통보문 관찰기가 꺼져 있습니다/.test(t3.head), t3.head);
        const t4 = win.__bwSourceText({ delay: { delayed: false }, log: [] }), t5 = win.__bwSourceText({ lastOkMs: T, log: [] });
        ok('글: 계산한 기록이 없거나 늦어짐 칸이 없으면 「정상」이라고 적지 않는다(확인 안 됨)', !/정상/.test(t4.head) && /확인 안 됨/.test(t4.head) && !/정상/.test(t5.head) && /확인 안 됨/.test(t5.head), [t4.head, t5.head]);
        ok('화면: 기준을 바꾸는 버튼·MMIS 비교 줄이 없다', !/__bwSource\(|window\.confirm|기준으로 (바꾸기|되돌리기)|diffText/.test(src) && !win.__bwSource);
        {   // 오류 응답을 「정상」으로 그리지 않는다(전체 재검토 2026-11-30) — 가짜 fetch·가짜 DOM 으로 refreshSource 를 실제로 돌린다
            const draw = async (status, body) => {
                const els = { 'bw-source-status': { innerHTML: '', textContent: '' }, 'bw-source-log': { innerHTML: 'x' } };
                const w2 = { fetch: async () => ({ ok: status >= 200 && status < 300, status, json: async () => body }) }; w2.window = w2;
                const c2 = vm.createContext({ window: w2, document: { getElementById: (id) => els[id] || null }, fetch: w2.fetch, console, setTimeout });
                vm.runInContext(src, c2);
                w2.__bwRefreshSource(); await new Promise((r) => setTimeout(r, 20));
                return els['bw-source-status'].innerHTML;
            };
            const e401 = await draw(401, { error: 'Unauthorized' }), e500 = await draw(500, { ok: false, error: '고장' }), e200 = await draw(200, {}), okb = await draw(200, { ok: true, lastOkMs: T, delay: { delayed: false }, log: [] });   // 서버가 주는 꼴 그대로(bulletin_live.delay → {delayed:false})
            ok('칸: 오류 응답(401·500)·빈 응답은 「상태를 불러오지 못했습니다」 — 「정상」이라고 그리지 않는다 · 정상 응답은 「정상」', /불러오지 못했습니다/.test(e401) && /관리자 로그인이 필요/.test(e401) && !/정상/.test(e401) && /불러오지 못했습니다/.test(e500) && !/정상/.test(e500) && /불러오지 못했습니다/.test(e200) && /정상<\/b> · 마지막 계산/.test(okb), [e401, e500, e200, okb.slice(0, 80)]);
        }
        const html = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'index2.html'), 'utf8');
        ok('화면 스크립트 주소에 새 버전 표시', /admin_bulletin_watch\.js\?v=(Delay_20261227|Fixed_20270102|Journal_20270102|Journal2_20270102)/.test(html));
    }

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
