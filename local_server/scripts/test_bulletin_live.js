/**
 * 통보문 기준 실행기(services/bulletin_live) · 기준 스위치(services/warning_source) · 그림자 MMIS(marine_warning_crawler) · 잠금 · 관리자 화면 검사.
 * 실행: node local_server/scripts/test_bulletin_live.js
 * 사용자 확정 2026-11-30 「통보문 방식으로 전환 … MMIS 정보가 아니라 통보문 기준으로 푸시 알림이 나가도록」 ·
 *   ① 보충분으로 푸시 안 냄 · ② 통보문을 못 받는 동안 화면 잠금(보충이 끝날 때까지) · ④ 처음 켠 직후 푸시 안 냄(README 한곳 모음).
 * 보내기·파일 쓰기·시계는 모두 가짜로 끼운다(실제 푸시·저장소 data 파일을 건드리지 않는다). 시각은 고정값만.
 */
'use strict';
require('../config/zone_split')._forceForTest(true);
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const BS = require('../services/bulletin_status');
const { createLive, withLock, LOCK_FEATURES } = require('../services/bulletin_live');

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
        ok('MMIS 기준이면 아무것도 하지 않는다(보내기·파일 쓰기·위치 신호 0)', r0.skipped === 'mmis' && !env.sent.length && !env.wrote.length && !env.dispatched && L.lock().locked === false, r0);
        env.mode = 'bulletin';
        ok('통보문 기준으로 바꾼 직후(첫 계산 전)에는 잠겨 있다', L.lock().locked === true);
        const r1 = await L.tick(stOf({ [FAR]: yebi(FAR) }, T));
        ok('바꾼 첫 회차: 이미 있는 특보를 푸시로 내지 않고 기준선만(④) — 화면 파일은 통보문 기준으로 쓴다', r1.baseline && r1.groups.length === 0 && env.sent.length === 1 && env.sent[0].length === 0 && env.wrote.length === 1 && env.dispatched === 1, r1);
        ok('그 뒤에는 잠금이 풀린다', L.lock(T + M).locked === false);
        const r2 = await L.tick(stOf({ [FAR]: yebi(FAR), [FAR2]: yebi(FAR2) }, T + M));
        ok('다음 회차: 새로 생긴 예비만 발표 푸시', !r2.baseline && r2.groups.length === 1 && r2.groups[0].templateId === 'publish' && r2.groups[0].items[0].zones.join() === FAR2 && env.sent[1] === r2.groups, r2.groups);
        const r3 = await L.tick(stOf({ [FAR]: yebi(FAR), [FAR2]: yebi(FAR2) }, T + 2 * M));
        ok('바뀐 것이 없으면 빈 묶음으로 미발송분 재시도만 부른다', r3.groups.length === 0 && env.sent[2].length === 0);
        ok('기록: 기준선 1줄 + 푸시 1줄(바뀐 것 없는 회차는 안 적는다)', L.status().log.length === 2 && L.status().log[0].baseline && L.status().log[1].groups[0].zones.join() === FAR2, L.status().log);
        env.mode = 'mmis'; await L.tick(stOf({ [FAR]: yebi(FAR) }, T + 3 * M)); env.mode = 'bulletin';
        const r4 = await L.tick(stOf({}, T + 4 * M));
        ok('MMIS 로 갔다가 다시 통보문 기준으로 오면 또 기준선부터', !!r4.baseline && r4.groups.length === 0, r4);
    }

    console.log('B. 통보문을 못 받는 동안 — 멈추고 잠근다(②), 다시 받으면 달라진 곳만');
    {
        const { env, make } = mk(tmp()); const L = make();
        await L.tick(stOf({ [FAR]: formal(FAR, T - H) }, T));
        const n0 = env.wrote.length;
        const held = await L.tick(stOf({}, T + 12 * M, T + M));   // 목록을 11분째 못 받음 — 그 사이 계산으로는 특보가 끝난 것처럼 보여도
        ok('목록을 10분 넘게 못 받으면 멈춘다 — 푸시도 화면 파일도 그대로', held.held === true && env.wrote.length === n0 && env.sent.length === 1, held);
        ok('멈춘 동안 화면이 잠긴다(까닭이 적힌다)', L.lock(T + 12 * M).locked === true && /10분/.test(L.lock(T + 12 * M).why));
        const back = await L.tick(stOf({ [FAR]: formal(FAR, T - H), [FAR2]: formal(FAR2, T - H) }, T + 30 * M));
        ok('다시 받으면 멈추기 전 상태와 견줘 달라진 곳만 한 번 보낸다(끝난 것처럼 보였던 것은 안 나감)', back.groups.length === 1 && back.groups[0].templateId === 'active' && back.groups[0].items.length === 1 && back.groups[0].items[0].zones.join() === FAR2, back.groups);
        ok('잠금이 풀린다', L.lock(T + 30 * M).locked === false);
        ok('오래 안 돌면(계산이 10분 넘게 없음) 잠긴다', L.lock(T + 41 * M).locked === true);
    }

    console.log('C. 끊긴 동안 보충 — 보충이 끝날 때까지 멈추고, 끝난 첫 회차는 기준선만(①)');
    {
        const { env, make } = mk(tmp()); const L = make();
        await L.tick(stOf({ [FAR]: formal(FAR, T - H) }, T));
        env.catchUp = true;
        const h = await L.tick(stOf({ [FAR2]: formal(FAR2, T - H) }, T + M));
        ok('보충 중에는 목록이 방금 받아졌어도 멈춘다 · 화면 잠금', h.held === true && /보충/.test(h.why) && L.lock(T + M).locked === false /* 아직 10분 전 */ && env.sent.length === 1, h);
        ok('보충이 10분 넘게 이어지면 잠긴다', L.lock(T + 11 * M).locked === true && /보충/.test(L.lock(T + 11 * M).why));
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
        ok('견주다 예외가 나면 그 회차 푸시만 건너뛰고 상태는 나아간다(매분 같은 예외로 멈추지 않게) — 기록에 남는다', r.groups.length === 0 && L.status().log.slice(-1)[0].error === '견주기 실패' && L.lock(T + 2 * M).locked === false, [r, L.status().log.slice(-1)]);
        env.diffThrow = false;
        const r2 = await L.tick(stOf({ [FAR]: yebi(FAR), [FAR2]: yebi(FAR2) }, T + 2 * M));
        ok('다음 회차는 평소대로', r2.groups.length === 1 && r2.groups[0].items[0].zones.join() === FAR2, r2.groups);
        const fresh = mk(tmp()); fresh.env.mode = 'mmis';
        let st = null, threw = null; try { st = fresh.make().status(); } catch (e) { threw = e.message; }
        ok('서버를 켠 직후(한 번도 안 돈 때) MMIS 기준에서 상태를 물어도 던지지 않는다(독립 검토 — 서버가 꺼지던 결함)', threw === null && st && st.active === false && st.lock.locked === false && Array.isArray(st.log), threw);
    }

    console.log('F. 잠금을 점검 차단 목록에 더하기(②)');
    {
        const none = { active: false, blockedFeatures: [] };
        ok('잠글 것이 없으면 그대로', withLock(none, []) === none);
        const w = withLock(none, LOCK_FEATURES);
        ok('잠글 때: active 참 + 특보 화면 셋 + 안내 글', w.active === true && w.blockedFeatures.join() === 'weather-alert,ov-warn-zone,ov-warn-active' && /통보문/.test(w.content), w);
        const part = withLock({ active: true, title: '점검', content: '점검 중', blockedFeatures: ['fishing', 'weather-alert'] }, LOCK_FEATURES);
        ok('관리자가 일부 차단을 켜 둔 때: 목록에 더하고(겹침 없이) 관리자 글은 그대로', part.blockedFeatures.join() === 'fishing,weather-alert,ov-warn-zone,ov-warn-active' && part.title === '점검' && part.content === '점검 중', part);
        const full = { active: true, title: '전체 점검', content: 'x', blockedFeatures: [] };
        ok('관리자가 전체 점검을 켠 때는 건드리지 않는다(목록을 넣으면 전체 차단이 풀린다)', withLock(full, LOCK_FEATURES) === full);
        ok('관리자 점검이 꺼져 있을 때 남아 있던 옛 차단 목록은 되살리지 않는다', withLock({ active: false, blockedFeatures: ['fishing'] }, LOCK_FEATURES).blockedFeatures.join() === LOCK_FEATURES.join());
        const adminJs = fs.readFileSync(path.join(__dirname, '..', 'routes', 'admin.js'), 'utf8');
        ok('GET /api/block-status 가 잠금을 더한다', /maintenance = require\('\.\.\/services\/bulletin_live'\)\.withLock\(maintenance\);/.test(adminJs));
        const html = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'index2.html'), 'utf8');
        ok('화면이 아는 차단 이름이다(weather-alert · ov-warn-zone · ov-warn-active)', LOCK_FEATURES.every((f) => html.includes("'" + f + "'")));
    }

    console.log('G. 기준 스위치 파일 · 통보문 자료 신선도(③)');
    {
        const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ws_')), 'warning_source.json');
        process.env.WARNING_SOURCE_FILE = f;
        delete require.cache[require.resolve('../services/warning_source')];
        const WS = require('../services/warning_source');
        ok('파일이 없으면 MMIS 기준(종전 그대로)', WS.get().source === 'mmis' && WS.isBulletin() === false);
        WS.set('bulletin', 'admin');
        ok('바꾸면 곧바로 읽힌다 · 누가·언제가 남는다', WS.isBulletin() === true && WS.get().by === 'admin' && !!WS.get().at);
        let threw = false; try { WS.set('etc'); } catch (_) { threw = true; }
        ok('모르는 값은 받지 않는다', threw && WS.isBulletin() === true);
        fs.writeFileSync(f, '{깨진');
        ok('파일이 깨지면 MMIS 기준으로 둔다', WS.get().source === 'mmis');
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
        ok('스케줄: 통보문 기준 계산 다음에 실행기를 부르고, 그다음에 비교 기록', /return require\('\.\/services\/bulletin_live'\)\.tick\(st\)\.catch\([\s\S]{0,120}\)\s*;\s*\}\)\s*\.then\(\(\) => require\('\.\/services\/bulletin_compare'\)\.run\(\)\)/.test(sch));
        const ps = fs.readFileSync(path.join(__dirname, '..', 'push_sender.js'), 'utf8');
        ok('발송기: 묶음 보내기는 점검 모드면 안 보내고, 빈 묶음이면 미발송분 재시도 · MMIS 길과 같은 보내기 함수를 쓴다', /async function sendGroups\(groupList, options = \{\}\) \{\s+if \(!groupList \|\| groupList\.length === 0\) return await retryPendingPushes\(\);\s+if \(isPushBlocked\(\)\)/.test(ps) && /return await _sendGroupList\(groupKeys\.map/.test(ps) && /return await _sendGroupList\(groupList\.map/.test(ps));
        const bc = fs.readFileSync(path.join(__dirname, '..', 'services', 'bulletin_compare.js'), 'utf8');
        ok('비교 기록: 통보문 기준일 때 MMIS 쪽은 그림자 파일을 읽고, 실제 푸시를 「통보문 기준 실제 푸시」로 적는다', /const mmisFile = \(\) => \(bulletinMode\(\) \? ALERTS_MMIS_FILE : ALERTS_FILE\);/.test(bc) && /kind: liveBulletin \? 'bulletin_push' : 'mmis_push'/.test(bc) && /for \(const v of liveBulletin \? \[\] : Object\.values\(virtual\)\)/.test(bc));
    }

    console.log('J. 관리자 화면 — 특보 기준 칸');
    {
        const rt = fs.readFileSync(path.join(__dirname, '..', 'routes', 'bulletin_watch.js'), 'utf8');
        ok('창구: 보기·바꾸기 모두 관리자 인증 · 통보문을 못 받는 중이면 통보문 기준으로 못 바꾼다 · 바꾸면 곧바로 한 번 돈다', /router\.get\('\/api\/admin\/warning-source', authorize/.test(rt) && /router\.post\('\/api\/admin\/warning-source', authorize/.test(rt) && /to === 'bulletin' && !status\.listsFresh\(\)/.test(rt) && /first = await live\.tick\(status\.run\(\)\)/.test(rt));
        ok('창구: 바꾸기는 통째로 try/catch(async 예외가 서버를 끄지 않게) · 두 자료가 다른 해역이 있거나 견준 기록이 낡았으면 통보문으로 못 바꾼다 · 되돌리기는 막지 않는다', /router\.post\('\/api\/admin\/warning-source', authorize, async \(req, res\) => \{[\s\S]{0,300}try \{/.test(rt) && /if \(to === 'bulletin' && !source\.isBulletin\(\)\) \{[\s\S]{0,200}compare\.latestDiff\(\)/.test(rt) && /if \(n > 0\) return res\.json\(\{ ok: false/.test(rt) && /if \(!res\.headersSent\) res\.status\(500\)/.test(rt));
        // 창구를 실제로 불러 본다(가짜 부품) — 거절 조건마다 스위치가 안 바뀌는지, 통과하면 바뀌고 한 번 도는지
        {
            const { createRouter } = require('../routes/bulletin_watch');
            const post = async (o) => {
                const cur = { source: o.from || 'mmis', at: o.at }, st = { set: null, ticked: 0 };
                const router = createRouter({
                    watch: { enabled: o.watch !== false }, status: { listsFresh: () => o.fresh !== false, run: () => ({}) },
                    compare: { latestDiff: () => o.diff }, live: { tick: async () => { st.ticked++; return { baseline: true }; }, status: () => ({ source: cur.source }) },
                    source: { get: () => cur, isBulletin: () => cur.source === 'bulletin', set: (v) => { st.set = v; cur.source = v; } }, authorize: (q, r, n) => n(),
                });
                const layer = router.stack.find((l) => l.route && l.route.path === '/api/admin/warning-source' && l.route.methods.post);
                const res = { set() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; } };
                await layer.route.stack.at(-1).handle({ body: { source: o.to || 'bulletin' } }, res);
                return Object.assign(st, { body: res.body });
            };
            const nowMs = Date.now(), good = { atMs: nowMs - 30e3, count: 0, zones: [], mmisFileMs: nowMs - 40e3 };
            {
                const mkGet = (diff) => {
                    const router = createRouter({ watch: { enabled: true }, compare: { latestDiff: () => diff }, live: { status: () => ({ source: { source: 'mmis' } }) }, authorize: (q, r, n) => n() });
                    const layer = router.stack.find((l) => l.route && l.route.path === '/api/admin/warning-source' && l.route.methods.get);
                    const res = { set() {}, status(c) { this.code = c; return this; }, json(b2) { this.body = b2; } };
                    layer.route.stack.at(-1).handle({}, res); return res.body;
                };
                const g1 = mkGet({ atMs: 5, count: 1, zones: [{ parent: '서해중부먼바다', rows: [1, 2] }] }), g0 = mkGet(null);
                ok('창구(실행): 상태 보기에 지금 두 쪽이 다른 곳(시각·개수·부모 해역 이름만)이 함께 온다 · 견준 적 없으면 null', g1.ok === true && g1.diff.atMs === 5 && g1.diff.count === 1 && g1.diff.zones.join() === '서해중부먼바다' && g0.diff === null && g0.watchEnabled === true, [g1, g0]);
            }
            const a = await post({ diff: good });
            ok('창구(실행): 두 쪽이 같고 방금 견줬으면 바뀌고 곧바로 한 번 돈다', a.set === 'bulletin' && a.ticked === 1 && a.body.ok === true, a);
            const b = await post({ diff: Object.assign({}, good, { count: 2, zones: [{ parent: '서해중부먼바다' }, { parent: '동해중부앞바다' }] }) });
            ok('창구(실행): 다른 해역이 있으면 거절(해역 이름을 알려 준다) — 스위치 그대로', b.set === null && b.ticked === 0 && b.body.ok === false && /서해중부먼바다/.test(b.body.error), b);
            const c = await post({ diff: Object.assign({}, good, { atMs: nowMs - 6 * 60e3 }) });
            const c2 = await post({ diff: null });
            ok('창구(실행): 견준 기록이 5분 넘게 낡았거나 없으면 거절', c.set === null && c.body.ok === false && c2.set === null && c2.body.ok === false, [c, c2]);
            // 되돌린 직후: 견준 MMIS 파일이 되돌린 때보다 먼저 쓴 것(= 통보문 기준 나무가 남은 파일)이면 「같음」이어도 거절
            const d1 = await post({ at: new Date(nowMs - 35e3).toISOString(), diff: good });
            const d2 = await post({ at: new Date(nowMs - 5 * 60e3).toISOString(), diff: good });
            const d3 = await post({ at: new Date(nowMs - 35e3).toISOString(), diff: { atMs: nowMs - 30e3, count: 0, zones: [] } });
            ok('창구(실행): 되돌린 뒤 MMIS 가 파일을 다시 쓰기 전의 비교로는 안 바뀐다 · 다시 쓴 뒤의 비교면 바뀐다', d1.set === null && d1.body.ok === false && /되돌린 직후/.test(d1.body.error) && d3.set === null && d2.set === 'bulletin', [d1, d2, d3]);
            const e = await post({ to: 'mmis', from: 'bulletin', diff: Object.assign({}, good, { count: 9 }), fresh: false, watch: false });
            ok('창구(실행): 되돌리기(mmis)는 어떤 때도 막지 않는다(실행기는 안 돌린다)', e.set === 'mmis' && e.ticked === 0 && e.body.ok === true, e);
            const f = await post({ fresh: false, diff: good }), g = await post({ watch: false, diff: good });
            ok('창구(실행): 통보문을 못 받는 중·관찰기 꺼짐이면 거절', f.set === null && f.body.ok === false && g.set === null && g.body.ok === false, [f, g]);
        }
        const src = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'js', 'admin', 'admin_bulletin_watch.js'), 'utf8');
        const win = { fetch: () => new Promise(() => {}) }; win.window = win;
        const ctx = vm.createContext({ window: win, document: { getElementById: () => null }, fetch: win.fetch, console });
        vm.runInContext(src, ctx);
        const t1 = win.__bwSourceText({ source: { source: 'mmis' }, lock: { locked: false }, log: [] });
        const t2 = win.__bwSourceText({ source: { source: 'bulletin', at: '2026-11-30T06:00:00.000Z' }, lastOkMs: T, lock: { locked: true, why: '통보문 목록을 10분 넘게 못 받음' },
            log: [{ atMs: T, baseline: '통보문 기준으로 막 바꿈', groups: [] }, { atMs: T + M, sent: true, groups: [{ templateId: 'publish', typeName: '풍랑', level: '주의보', zones: ['울산앞바다'] }], skipped: [] }] });
        ok('글: 지금 기준 · 잠김 까닭 · 최근 보낸 푸시(새것이 위)', /MMIS 기준/.test(t1.head) && t1.log === '' && /통보문 기준/.test(t2.head) && /fa-lock" aria-hidden="true"><\/i> 특보 화면 잠김 — 통보문 목록을 10분 넘게 못 받음/.test(t2.head) && t2.log.indexOf('publish') < t2.log.indexOf('기준선만'), t2);
        // 메인 화면 [MMIS][통보문] 버튼 아래에 있던 「MMIS와 상이 N개소」 줄을 이 칸으로 옮겼다(사용자 2026-11-30 「메인화면에 있는 통보문 MMIS 버튼은 없애줘」)
        const d0 = win.__bwSourceText({ source: { source: 'mmis' }, lock: {}, log: [], diff: { atMs: T, count: 0, zones: [] } }).head;
        const d2 = win.__bwSourceText({ source: { source: 'mmis' }, lock: {}, log: [], diff: { atMs: T, count: 2, zones: ['서해중부먼바다', '동해중부<앞>바다'] } }).head;
        ok('글: 지금 두 쪽이 다른 곳 — 0이면 「상이 없음」, 있으면 개수와 해역 이름(글자 그대로 — 꺾쇠는 풀어 쓴다), 견준 적 없으면 「비교 전」', /KST 기준 <b[^>]*>MMIS와 상이 없음<\/b>/.test(d0) && /MMIS와 상이 <b[^>]*>2개소<\/b> — 서해중부먼바다, 동해중부&lt;앞&gt;바다/.test(d2) && /MMIS와 비교 전/.test(t1.head), [d0, d2, t1.head]);
        {   // 오류 응답을 「MMIS 기준」으로 그리지 않는다(전체 재검토 2026-11-30) — 가짜 fetch·가짜 DOM 으로 refreshSource 를 실제로 돌린다
            const draw = async (status, body) => {
                const els = { 'bw-source-status': { innerHTML: '', textContent: '' }, 'bw-source-log': { innerHTML: 'x' } };
                const w2 = { fetch: async () => ({ ok: status >= 200 && status < 300, status, json: async () => body }) }; w2.window = w2;
                const c2 = vm.createContext({ window: w2, document: { getElementById: (id) => els[id] || null }, fetch: w2.fetch, console, setTimeout });
                vm.runInContext(src, c2);
                w2.__bwRefreshSource(); await new Promise((r) => setTimeout(r, 20));
                return els['bw-source-status'].innerHTML;
            };
            const e401 = await draw(401, { error: 'Unauthorized' }), e500 = await draw(500, { ok: false, error: '고장' }), okb = await draw(200, { ok: true, source: { source: 'bulletin' }, lock: {}, log: [] });
            ok('칸: 오류 응답(401·500)은 「상태를 불러오지 못했습니다」 — MMIS 기준이라고 그리지 않는다 · 정상 응답은 종전대로', /불러오지 못했습니다/.test(e401) && /관리자 로그인이 필요/.test(e401) && !/MMIS 기준/.test(e401) && /불러오지 못했습니다/.test(e500) && !/MMIS 기준/.test(e500) && /통보문 기준/.test(okb), [e401, e500, okb.slice(0, 80)]);
        }
        ok('바꾸기 전에 확인 창을 띄운다', /window\.confirm\(msg\)/.test(src) && /실제 사용자에게 나갑니다/.test(src));
        const html = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'index2.html'), 'utf8');
        ok('화면 스크립트 주소에 새 버전 표시', /admin_bulletin_watch\.js\?v=(Decide_20261201|AdminTidy_20261207|Icon_20261209)/.test(html));
    }

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
