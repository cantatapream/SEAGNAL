/**
 * ============================================================================
 * 파일명: local_server/services/tide_year_job.js
 * 역할  : 관리자 센터 「조석」 탭 — 다음 해 조석 1년치를 운영 서버가 기존 수집 도구로 받고(자식 프로세스),
 *         다 받으면 클라우드 세션을 깨워 검토시키는 장치. 진행은 볼륨에 남은 파일로 세어 앱·서버를 다시 켜도 이어진다.
 *         (초보자용: 사장님이 버튼을 누르면 서버가 새벽 시간 등 규칙을 지키며 알아서 받고, 끝나면 검토 세션을 부른다.)
 *         설계안: services/tide_year_job.design.md — §1 흐름 · §3 서버 · §5 상태 변화 표 · §9 독립 검토 반영 · §10 보고 꼴
 * ----------------------------------------------------------------------------
 * [사용자 확정 원문 — 설계안 §0]
 *   「검토는 세션이 하고 수집 작업은 API를 호출해서 네가 했던 방식 그대로」 · 「게이지는 앱을 껐다 켜도 … 이어서」 ·
 *   「c 관련 로직도 … 조석정보 수집 및 계산할때 c도 함께」 · 모든 재료를 다 받아 놓은 뒤에 세션이 검토.
 *
 * [단계] 조석예보 계열(fcst): std ① 표준항 → edge ①-b 앞뒤 하루 → thisyear ⑤-b 올해 남은 날 API 캐시
 *        TideBED 계열(bed): verify ② 임의항 재료·12일 → ref ②-c 기준항 1년치 곡선(C) → (세션 검토 1) → full ⑤ 실측 교체 → (세션 검토 2)
 *        조류예보(crnt): ⑥ 지점별 조류예보 1년치(사용자 2027-01-01 「조석정보랑 같이 받게」) — 다른 단계를 기다리지 않는다. 그해 치가 아직 안 나왔으면 날마다 한 번 다시 묻고,
 *        세션 검토를 막지 않는다(언제 나오는지 모른다). 받은 것은 볼륨에서 바로 쓰인다(services/current_points.js — 검토·배포 없음)
 *        정조 시작·끝(calm): ⑦ 조류예보(시계열) — ⑥ 뒤에 키당 하루 9,000번씩 8일쯤(사용자 2027-01-02 「방금 올린 api도 … 조석탭에 추가반영」). 받은 날부터 바로 쓰인다
 *        「조류예보만 받기」(only): 그해 조석은 이미 있고 ⑥·⑦ 만 필요할 때(2027년) — ①~⑤ 와 세션 검토를 하지 않는다
 *        계열마다 자식 하나(설계 §9-5). TideBED 는 02:40~06:30 에 띄우고 06:55 에 아직 살아 있으면 끝낸다.
 *
 * [연계]
 *  - 사용하는 파일 : scripts/collect_tide_hghlw.py · collect_tidebed_verify.js · collect_tide_ref_curves.js · collect_tidebed_fullyear.js ·
 *                    refresh_tide_year_range.js · collect_current_points.js · collect_current_calm.js (모두 TIDE_DATA_ROOT 로 볼륨에 쓴다 · 마지막 줄 TIDE_TOOL_RESULT)
 *                    services/tide_collector.js(키·사용량 — 쓸 때 require) · services/admin_push.js(푸시 — 운영만) · services/disk_usage.js(남은 공간)
 *  - 환경 변수     : TIDE_YEAR_ROUTINE_FIRE_URL · TIDE_YEAR_ROUTINE_TOKEN · TIDE_YEAR_AUTOMATION_TOKEN(32자 이상) · FLY_APP_NAME
 *  - 서버 API      : routes/tide_year.js
 *  - 나를 부르는 곳 : scheduler.js 1분 틱(tick) · server.js(시작 boot · 종료 stopAll) · routes/tide_year.js
 *  - 검사          : scripts/test_tide_year_job.js (설계 §5·§9 표 1:1)
 * [로드 순서] require 부작용 없음. 기본 인스턴스는 처음 쓸 때 만든다.
 * ============================================================================
 */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), childProcess = require('child_process');

const PROD_APP = 'seagnal-server';
const DAY_LIMIT_BED = 7000;      // TideBED 키당 하루 이 수집에 쓸 몫(운영 앱이 같은 키를 쓴다 — 사용자 결정)
const SERVER_LIMIT = 10000;      // 키 하나의 하루 한도(포털)
const USER_RESERVE = 1500;       // 바텀시트 사용자 몫으로 남길 키당 횟수 — 이 여유가 없으면 사용자 조석 요청이 한도 오류를 받는다(설계 §9-3)
const MIN_BUDGET = 300;          // 키당 남은 예산이 이보다 작으면 그날은 띄우지 않는다(몇 번 부르고 끝나는 헛실행 방지)
const FCST_BUDGET = 9900;        // 조석예보 키당 하루(한도 10,000 — 2027년 실제 그렇게 썼다)
const CRNT_BUDGET = 9000;        // 지점별 조류예보 키당 하루(한도 10,000 — 한 해 약 2,000번이면 끝난다)
const CALM_BUDGET = 9000;        // 조류예보(시계열) 키당 하루(한도 10,000)
const LOCK_TTL_MS = 3 * 3600000; // 세션 잠금 3시간 — nariya_autorun 과 같은 까닭(세션이 보고 없이 죽으면 영원히 잠기지 않게)
const SILENT_KILL_MS = 30 * 60000; // 조석예보 자식이 출력 없이 30분이면 끝낸다(걸림 — 설계 §9-6)
const MIN_FREE_BYTES = 300 * 1024 * 1024; // 볼륨 남은 공간 300MB 미만이면 안 띄운다(설계 §9-9 — 2026-11-15 볼륨이 차 브리핑 저장이 실패했다)
const MAX_FLAGGED = 50;
const STAGES = [
    { id: 'std', name: '① 표준항 1년치', family: 'fcst' },
    { id: 'edge', name: '①-b 앞뒤 하루', family: 'fcst' },
    { id: 'thisyear', name: '⑤-b 올해 남은 날 API', family: 'fcst' },
    { id: 'verify', name: '② 임의항 재료·12일', family: 'bed' },
    { id: 'ref', name: '②-c 기준항 1년치 곡선(C)', family: 'bed' },
    { id: 'full', name: '⑤ 실측 교체', family: 'bed' },
    { id: 'crnt', name: '⑥ 지점별 조류예보', family: 'crnt' },
    { id: 'calm', name: '⑦ 정조 시작·끝(시계열)', family: 'calm' },
];
const COLLECT_STAGES = ['std', 'edge', 'thisyear', 'verify', 'ref'];   // 세션 검토 1 전에 다 받아야 하는 것(사용자 「모두 받아 놓은 뒤 검토」)

const kstParts = (ms) => { const d = new Date(ms + 9 * 3600000); return { ymd: d.toISOString().slice(0, 10).replace(/-/g, ''), hm: d.toISOString().slice(11, 16), dow: d.getUTCDay() }; };
const daysInYear = (y) => (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 366 : 365;
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const csvLines = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/); } catch (e) { return []; } };

/**
 * 「조석」 작업 하나를 만든다(시험은 deps 를 바꿔 넣는다).
 * @param {object} deps { root, repoTd, scriptsDir, spawn, now, push, fetch, env, keys(), serverUsed(), addServerUsage(n), countCalls(id, n), freeBytes() }
 * [연계] ← 기본 인스턴스(get) · scripts/test_tide_year_job.js
 */
function createJob(deps = {}) {
    const root = deps.root || path.join(__dirname, '..', 'data', 'tide_year');
    const repoTd = deps.repoTd || path.join(__dirname, '..', '..', 'client', 'tide_data');
    const scriptsDir = deps.scriptsDir || path.join(__dirname, '..', 'scripts');
    const spawn = deps.spawn || childProcess.spawn;
    const now = deps.now || Date.now;
    const env = deps.env || process.env;
    const doFetch = deps.fetch || ((...a) => fetch(...a));
    const isProd = () => env.FLY_APP_NAME === PROD_APP;
    const push = deps.push || ((t, b, d) => isProd() ? require('./admin_push').sendAdminPush(t, b, d).catch(() => {}) : (console.log('[tide_year] (푸시 생략 — 운영 아님)', t), Promise.resolve()));
    const keys = deps.keys || (() => { try { return require('./tide_collector').tideBedConfig.keys.map(k => k.key).filter(Boolean); } catch (e) { return []; } });
    const serverUsed = deps.serverUsed || (() => { try { return Math.max(0, ...require('./tide_collector').tideBedConfig.keys.map(k => k.used || 0)); } catch (e) { return 0; } });
    const addServerUsage = deps.addServerUsage || ((n) => { try { const TC = require('./tide_collector'); const ks = TC.tideBedConfig.keys; ks.forEach(k => { k.used = (k.used || 0) + Math.ceil(n / ks.length); }); TC.saveTideBedConfig(); } catch (e) { /* 사용량 반영 실패는 수집을 막지 않는다 */ } });
    const countCalls = deps.countCalls || ((id, n) => { try { require('./api_call_count').add(id, n); } catch (e) { console.error('[조석 1년치] 호출 횟수를 더하지 못함:', e.message); } });
    const freeBytes = deps.freeBytes || (() => { try { const st = fs.statfsSync(path.dirname(root)); return st.bavail * st.bsize; } catch (e) { return null; } });
    const STATE = path.join(root, 'state.json');
    const children = {};   // family → {proc, stage, since, lastOut, out:[]}
    let progress = null, progressAt = 0, progressBusy = false;

    // ── 상태 파일 ──
    let s = null;
    function load() {
        if (s) return s;
        s = readJson(STATE, null) || {};
        s.runs = Array.isArray(s.runs) ? s.runs : [];
        s.log = Array.isArray(s.log) ? s.log : [];
        s.budget = s.budget && typeof s.budget === 'object' ? s.budget : {};
        s.paused = s.paused && typeof s.paused === 'object' ? s.paused : {};
        s.noProgress = s.noProgress && typeof s.noProgress === 'object' ? s.noProgress : {};
        s.review = s.review && typeof s.review === 'object' ? s.review : { rounds: {} };
        s.review.rounds = s.review.rounds || {};
        return s;
    }
    function save() {
        try { fs.mkdirSync(root, { recursive: true }); fs.writeFileSync(STATE + '.tmp', JSON.stringify(s)); fs.renameSync(STATE + '.tmp', STATE); }
        catch (e) { console.error('[tide_year] 상태 저장 실패:', e.message); }
    }
    /** 조치 기록 한 줄(하위 탭 「조치 기록」). kind: done|plan|need|fail|info */
    function log(who, text, kind = 'info') {
        load().log.push({ at: new Date(now()).toISOString(), who, text, kind });
        if (s.log.length > 100) s.log = s.log.slice(-100);
        save();
    }

    const Y = () => load().year;
    const yr = () => path.join(root, String(Y()));
    const P = {
        stations: () => path.join(yr(), 'Raw_tide_data', `${Y()}_hghlw`, '_stations.txt'),
        hghlw: () => path.join(yr(), 'Raw_tide_data', `${Y()}_hghlw`),
        points: () => path.join(yr(), `points_${Y()}`, '_points.csv'),
        verify: () => path.join(yr(), `points_${Y()}`, 'tidebed_verify'),
        full: () => path.join(yr(), `points_${Y()}`, 'tidebed_full'),
        ref: () => path.join(yr(), `ref_curves_${Y()}`),
        thisyear: () => path.join(yr(), 'thisyear_api.json'),
        crnt: () => path.join(yr(), `currents_${Y()}`),
        calm: () => path.join(yr(), `calm_${Y()}`),
    };

    /** 저장소의 입력 파일을 볼륨으로(그 해 것이 없으면 가장 가까운 앞 해 것). @returns {string|null} 못 찾은 것 */
    function copyInputs(year) {
        const pick = (rel) => { for (let y = year; y >= year - 5; y--) { const f = path.join(repoTd, rel(y)); if (fs.existsSync(f)) return f; } return null; };
        const st = pick(y => path.join('Raw_tide_data', `${y}_hghlw`, '_stations.txt')), pt = pick(y => path.join(`points_${y}`, '_points.csv'));
        if (!st || !pt) return !st ? '_stations.txt' : '_points.csv';
        fs.mkdirSync(path.dirname(P.stations()), { recursive: true }); fs.mkdirSync(path.dirname(P.points()), { recursive: true });
        if (!fs.existsSync(P.stations())) fs.copyFileSync(st, P.stations());
        if (!fs.existsSync(P.points())) fs.copyFileSync(pt, P.points());
        return null;
    }

    // ── 진행(파일로 센다 — 설계 §3-2·§9-7) ──
    function computeProgress() {
        const out = {};
        const year = Y();
        if (!year) return out;
        const codes = csvLines(P.stations()).map(x => x.trim()).filter(Boolean), nd = daysInYear(year);
        // ① 다 받은 지점은 CSV, 받는 중은 _part 의 날 수
        let stDone = 0;
        for (const c of codes) {
            if (fs.existsSync(path.join(P.hghlw(), c + '.csv'))) { stDone += nd; continue; }
            const part = readJson(path.join(P.hghlw(), '_part', c + '.json'), null);
            if (part) stDone += Math.min(nd, Object.keys(part).length);
        }
        out.std = { done: stDone, total: codes.length * nd, unit: '지점·날', label: `${codes.filter(c => fs.existsSync(path.join(P.hghlw(), c + '.csv'))).length} / ${codes.length}곳` };
        // ①-b 다음 해 01-01 받은 곳
        const edge = csvLines(path.join(P.hghlw(), '_edge.csv')).slice(1).map(l => l.split(',').map(x => x.replace(/^"|"$/g, '')));
        const jan1 = new Set(edge.filter(c => (c[2] || '').startsWith(`${year + 1}-01-01`)).map(c => c[0])).size;
        out.edge = { done: edge.length ? jan1 : 0, total: codes.length, ran: edge.length > 0, label: edge.length ? `다음 해 01-01 ${jan1} / ${codes.length}곳` : '아직' };
        // ⑤-b
        const ty = readJson(path.join(yr(), 'thisyear_result.json'), null);
        // API 가 정말 「자료 없음」인 지점-날은 몇 번 물어도 빈다 — 2% 이하만 비면 끝으로 친다(그 칸은 옛 파일 값 그대로 둔다). 넘으면 진전 없음 두 번 뒤 쉼(독립 검토 H1)
        const tyCells = ty ? (ty.changed || 0) + (ty.same || 0) + (ty.kept || 0) + (ty.inserted || 0) + (ty.apiMissing || 0) : 0;
        const tyOk = !!ty && (ty.ok || (ty.stop === 'done' && (ty.apiMissing || 0) <= Math.max(5, tyCells * 0.02)));
        out.thisyear = { done: tyOk ? 1 : 0, total: 1, label: ty ? (tyOk ? `받음(바뀔 줄 ${ty.changed} · 새 줄 ${ty.inserted}${ty.apiMissing ? ` · 빈칸 ${ty.apiMissing}` : ''})` : `덜 받음(빈칸 ${ty.apiMissing})`) : '아직' };
        // ② 임의항 — 12일 다 받았거나 격자 없음
        const pts = csvLines(P.points()).slice(1).map(l => l.split(',')).filter(c => c[5] === '임의항');
        let vDone = 0, vDays = 0;
        for (const p of pts) {
            const v = readJson(path.join(P.verify(), p[0] + '.json'), null);
            if (!v) continue;
            const n = v.status === 'no_grid' ? 12 : Object.keys(v.days || {}).length;
            vDays += Math.min(12, n); if (n >= 12) vDone++;
        }
        out.verify = { done: vDays, total: pts.length * 12, label: `${vDone} / ${pts.length}곳` };
        // ②-c — 도구가 남긴 진행표
        const pg = readJson(path.join(P.ref(), '_progress.json'), null);
        // need = 기준항 하나가 「끝」인 날 수 — 다음 해 01-01 은 API 에 아직 없을 수 있어 도구가 required(=daysPerRef−1)로 적는다(edge 와 같은 취급)
        const need = pg ? (pg.required || pg.daysPerRef || 367) : 367;
        const rDays = pg ? Object.values(pg.days || {}).reduce((a, b) => a + Math.min(b, need), 0) : 0, rTot = pg ? pg.of * need : 0;
        out.ref = { done: rDays, total: rTot || 1, label: pg ? `${Object.values(pg.days || {}).filter(d => d >= need).length} / ${pg.of}곳` : (out.verify.done >= out.verify.total && out.verify.total ? '대기' : '② 뒤') };
        if (!pg) out.ref.done = 0;
        // ⑤
        const flagged = ((s.review.rounds[1] || {}).flaggedIds) || [];
        let fDays = 0;
        for (const id of flagged) { const r = readJson(path.join(P.full(), id + '.json'), null); if (r) fDays += Object.keys(r.peaks || {}).filter(k => k.startsWith(String(year))).length; }
        out.full = { done: fDays, total: flagged.length * nd, label: flagged.length ? `${flagged.length}곳` : (s.review.rounds[1] ? '대상 없음' : '검토 뒤') };
        // ⑥ — 도구가 남긴 진행표. 목록(_index.json)이 있어야 끝이다
        const cp = readJson(path.join(P.crnt(), '_progress.json'), null), cDone = cp ? cp.done + cp.none.length : 0;
        out.crnt = { done: cDone, total: cp ? cp.of : 1, ready: fs.existsSync(path.join(P.crnt(), '_index.json')) || !!s.only && fs.existsSync(path.join(repoTd, `currents_${year}`, '_index.json')), label: cp && cDone ? `${cp.done} / ${cp.of - cp.none.length}곳` : (s.notYet ? '아직 안 나옴' : '아직') };
        if (s.only && !cp && out.crnt.ready) Object.assign(out.crnt, { done: 1, label: '저장소에 있음' });
        // ⑦ — 지점·날 수
        const cm = readJson(path.join(P.calm(), '_progress.json'), null);
        out.calm = { done: cm ? cm.done : 0, total: cm ? cm.of : 1, label: cm && cm.done ? `${cm.done.toLocaleString()} / ${cm.of.toLocaleString()}` : (s.calmNotYet ? '아직 안 나옴' : '⑥ 뒤') };
        return out;
    }
    const stageDone = (pr, id) => {
        const x = pr[id];
        if (!x) return false;
        if (id === 'edge') return !!x.ran;                // 다음 해 01-01 이 덜 와도 끝으로 친다 — 대신 화면에 모자란 수, 매주 월요일 다시(설계 §9-13)
        if (id === 'crnt') return !!x.ready;
        if (id === 'full') return !!s.review.rounds[1] && x.done >= x.total;
        return x.total > 0 && x.done >= x.total;
    };
    function refreshProgress(force) {
        if (!force && progress && now() - progressAt < 15000) return progress;
        try { progress = computeProgress(); progressAt = now(); } catch (e) { console.warn('[tide_year] 진행 세기 실패:', e.message); progress = progress || {}; }
        return progress;
    }

    // ── 예산(설계 §9-3) ──
    function bedBudget() {
        const ks = keys(), today = kstParts(now()).ymd;
        if (!ks.length) return 0;
        const usedToday = ((s.budget[today] || {}).bed) || 0;
        return Math.max(0, Math.min(DAY_LIMIT_BED - Math.ceil(usedToday / ks.length), SERVER_LIMIT - serverUsed() - USER_RESERVE));
    }
    function fcstBudget() {
        const ks = keys(), today = kstParts(now()).ymd;
        if (!ks.length) return 0;
        return Math.max(0, FCST_BUDGET - Math.ceil((((s.budget[today] || {}).fcst) || 0) / ks.length));
    }

    // ── 자식 ──
    function command(stage, budget) {
        const year = Y(), S = f => path.join(scriptsDir, f);
        const k = kstParts(now());
        if (stage === 'std') return ['nice', ['-n', '10', 'python3', '-u', S('collect_tide_hghlw.py'), String(year), String(budget)]];
        if (stage === 'edge') return ['nice', ['-n', '10', 'python3', '-u', S('collect_tide_hghlw.py'), String(year), '--edge']];
        if (stage === 'thisyear') return ['nice', ['-n', '10', 'node', S('refresh_tide_year_range.js'), String(year - 1), k.ymd.slice(0, 4) === String(year - 1) ? k.ymd : `${year - 1}1231`, `${year - 1}1231`, '--cache', P.thisyear()]];
        if (stage === 'verify') return ['node', ['--no-warnings', S('collect_tidebed_verify.js'), String(year), '--budget', String(budget), '--until', '06:50']];
        if (stage === 'ref') return ['node', ['--no-warnings', S('collect_tide_ref_curves.js'), String(year), '--budget', String(budget), '--until', '06:50']];
        if (stage === 'full') return ['node', ['--no-warnings', S('collect_tidebed_fullyear.js'), String(year), '--budget', String(budget), '--until', '06:50', '--ids', (s.review.rounds[1].flaggedIds || []).join(',')]];
        if (stage === 'crnt') return ['nice', ['-n', '10', 'node', '--no-warnings', S('collect_current_points.js'), String(year), '--budget', String(budget)]];
        if (stage === 'calm') return ['nice', ['-n', '10', 'node', '--no-warnings', S('collect_current_calm.js'), String(year), '--budget', String(budget)]];
        return null;
    }
    function startChild(stage, budget) {
        const st = STAGES.find(x => x.id === stage);
        const fb = freeBytes();
        if (fb != null && fb < MIN_FREE_BYTES) {
            if (!s.diskWarned || now() - s.diskWarned > 6 * 3600000) { s.diskWarned = now(); save(); log('수집', `볼륨 남은 공간 ${(fb / 1048576).toFixed(0)}MB — 300MB 미만이라 「${st.name}」을 띄우지 않음`, 'fail'); push('조석 수집 — 디스크 부족', `볼륨 남은 공간이 ${(fb / 1048576).toFixed(0)}MB 라 수집을 멈췄습니다. 관리자 센터 「저장소」를 확인해 주세요.`, { type: 'tide_year_disk' }); }
            return false;
        }
        const [cmd, args] = command(stage, budget);
        const ks = keys().join(',');
        const before = refreshProgress(true)[stage] || { done: 0 };
        let proc;
        try {
            proc = spawn(cmd, args, { cwd: path.join(scriptsDir, '..', '..'), env: Object.assign({}, env, { TIDE_DATA_ROOT: yr(), TIDEBED_KEYS: ks, TIDE_HGHLW_KEYS: ks }), stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (e) { log('수집', `「${st.name}」 시작 실패: ${e.message}`, 'fail'); return false; }
        const ch = children[st.family] = { proc, stage, since: now(), lastOut: now(), out: [], before: before.done, budget };
        s.child = s.child || {}; s.child[st.family] = { pid: proc.pid, stage, since: now() }; save();
        const onData = (buf) => { ch.lastOut = now(); for (const line of String(buf).split(/\r?\n/)) if (line.trim()) { ch.out.push(line.slice(0, 300)); if (ch.out.length > 40) ch.out.shift(); } };
        if (proc.stdout) proc.stdout.on('data', onData);
        if (proc.stderr) proc.stderr.on('data', onData);
        // 'close' — 출력이 다 비워진 뒤에 온다('exit' 는 마지막 줄보다 먼저 올 수 있다 — 2026-11-29 독립 검토 H3: 300번 중 5번 결과 줄을 놓쳤다)
        proc.on('close', (code, signal) => finishChild(st, ch, code, signal));
        log('수집', `「${st.name}」 시작${budget ? ` (키당 ${budget}번까지)` : ''}`, 'info');
        return true;
    }
    function finishChild(st, ch, code, signal) {
        if (children[st.family] !== ch) return;
        delete children[st.family];
        if (s.child) delete s.child[st.family];
        const line = [...ch.out].reverse().find(l => l.startsWith('TIDE_TOOL_RESULT '));
        let result = null;
        try { result = line ? JSON.parse(line.slice('TIDE_TOOL_RESULT '.length)) : null; } catch (e) { result = null; }
        const today = kstParts(now()).ymd;
        // 결과 줄이 없으면(중단·배포·워치독) 실제 쓴 수를 모른다 — 준 예산을 다 쓴 것으로 친다(남는 쪽으로 틀려야 바텀시트 사용자 몫이 안전하다 — 독립 검토 M2)
        const used = result && result.calls != null ? result.calls : (ch.budget ? ch.budget * keys().length : 0);
        if (used) {
            s.budget[today] = s.budget[today] || {};
            s.budget[today][st.family] = (s.budget[today][st.family] || 0) + used;
            if (st.family === 'bed') addServerUsage(used);
        }
        // 관리자 「호출 횟수」에는 도구가 실제로 부른 수만 더한다(모르면 안 적는다 — 위 예산 계산과 다르다)
        if (result && result.calls) countCalls({ bed: 'tidebed', crnt: 'current-point', calm: 'current-time' }[st.family] || 'tide-hilo', result.calls);
        for (const d of Object.keys(s.budget)) if (d < kstParts(now() - 7 * 86400000).ymd) delete s.budget[d];
        const after = refreshProgress(true)[st.id] || { done: 0 };
        const stop = result ? result.stop : (signal ? 'killed' : 'noresult');
        s.runs.push({ stage: st.id, at: new Date(ch.since).toISOString(), end: new Date(now()).toISOString(), exitCode: code, signal: signal || null, stop, calls: result ? result.calls : null, gained: after.done - ch.before });
        if (s.runs.length > 30) s.runs = s.runs.slice(-30);
        if (st.id === 'thisyear' && result) fs.writeFileSync(path.join(yr(), 'thisyear_result.json'), JSON.stringify(Object.assign({ ok: result.stop === 'done' && !result.apiMissing, at: new Date(now()).toISOString() }, result)));
        const doneNow = stageDone(refreshProgress(true), st.id);
        if (st.id === 'crnt') s.notYet = stop === 'notyet' ? today : null;
        if (st.id === 'calm') s.calmNotYet = stop === 'notyet' ? today : null;
        if (stop === 'quota') s.quotaDay = Object.assign({}, s.quotaDay, { [st.family]: today });
        // 진전 0 이 두 번 연달아면 그 단계를 쉬게 한다(설계 §9-2 — 장애 중 1분마다 다시 도는 고리 방지)
        // 「다 받음」이라도 그 단계가 덜 끝났고 늘어난 것이 없으면 진전 없음으로 센다(도구가 건너뛴 날·격자 없음 — 독립 검토 H1·H2: 매분 같은 호출을 되풀이했다).
        //   중단·06:50·한도는 세지 않는다(배포가 겹쳐도 쉼으로 가지 않게 — M2).
        if (after.done > ch.before || (stop === 'done' && doneNow)) s.noProgress[st.id] = 0;
        else if (!['until', 'quota', 'killed', 'notyet'].includes(stop)) {
            s.noProgress[st.id] = (s.noProgress[st.id] || 0) + 1;
            if (s.noProgress[st.id] >= 2 && !s.paused[st.id]) {
                s.paused[st.id] = true;
                log('수집', `「${st.name}」 두 번 연달아 진전 없음(${stop}) — 쉼. [이어서 수집]을 누르면 다시`, 'need');
                push('조석 수집 — 진전 없음', `「${st.name}」이 두 번 연달아 하나도 받지 못하고 끝났습니다(${stop}). 관리자 센터 「조석」에서 확인해 주세요.`, { type: 'tide_year_stalled', stage: st.id });
            }
        }
        save();
        log('수집', `「${st.name}」 끝 — ${stopText(stop)}${result && result.calls != null ? ` · 호출 ${result.calls}번` : ''} · 늘어난 진행 ${after.done - ch.before}`, stop === 'done' ? 'done' : 'info');
        maybeFireReview();
        closeIfDone();
    }
    /** 세션 검토까지 끝났고(「조류예보만」이면 검토 없음) ⑥·⑦ 도 받았으면 작업을 끈다 — 다음 해를 바로 시작할 수 있게(독립 검토 L2). */
    function closeIfDone() {
        const pr = refreshProgress(true);
        if (!s.active || !(s.reviewDone || s.only) || !stageDone(pr, 'crnt') || !stageDone(pr, 'calm')) return;
        s.active = false; save(); log('수집', `${Y()}년 ${s.only ? '조류예보' : '조석'} 1년치 — 완료(작업을 끕니다)`, 'done');
    }
    const stopText = (st) => ({ done: '다 받음', quota: '한도 소진', until: '06:50 멈춤', breaker: '연속 실패(장애)', killed: '중단됨', noresult: '결과 줄 없음', notyet: '아직 안 나옴(내일 다시)', other: '그 밖' }[st] || st);

    function stopAll() {
        for (const f of Object.keys(children)) { try { children[f].proc.kill('SIGTERM'); } catch (e) { /* 이미 끝남 */ } }
    }
    /** 서버 시작 때 — 상태 파일에 남은 자식이 아직 살아 있으면 끝낸다(새 서버가 또 띄워 같은 파일에 둘이 쓰지 않게 — 설계 §9-4). */
    function boot() {
        load();
        for (const [fam, c] of Object.entries(s.child || {})) {
            // pid 만 믿지 않는다 — 배포마다 새 컨테이너라 옛 pid 가 다른 프로세스(이 서버 자신 포함)일 수 있다(독립 검토 H4).
            //   이 서버가 아니고, 명령줄이 우리 수집 도구일 때만 끝낸다.
            if (!c.pid || c.pid === process.pid) continue;
            let cmd = '';
            try { cmd = fs.readFileSync(`/proc/${c.pid}/cmdline`, 'utf8').replace(/\0/g, ' '); } catch (e) { continue; }   // 없는 프로세스
            if (!/collect_tide_hghlw|collect_tidebed_verify|collect_tide_ref_curves|collect_tidebed_fullyear|refresh_tide_year_range|collect_current_points|collect_current_calm/.test(cmd)) continue;
            try { process.kill(c.pid, 'SIGTERM'); console.log(`[tide_year] 남은 자식(${fam} pid ${c.pid}) 종료`); } catch (e) { /* 이미 없다 */ }
        }
        if (s.child && Object.keys(s.child).length) { s.child = {}; save(); }
    }

    // ── 틱(scheduler 1분) — 설계 §3-3·§9 ──
    function tick() {
        load();
        s.lastTickAt = now();
        if (!s.active) return;   // 시작 전·멈춤 — 파일을 쓰지 않는다(운영 서버 볼륨에 1분마다 쓰지 않게)
        const k = kstParts(now());
        // 워치독
        const bed = children.bed, fc = children.fcst;
        if (bed && k.hm >= '06:55' && k.hm < '07:30') { try { bed.proc.kill('SIGTERM'); } catch (e) { /* noop */ } }
        for (const ch of [fc, children.crnt, children.calm]) if (ch && now() - ch.lastOut > SILENT_KILL_MS) { try { ch.proc.kill('SIGTERM'); } catch (e) { /* noop */ } }
        const pr = refreshProgress(false);
        // 조석예보 계열
        if (!children.fcst && !s.only) {
            // 끝나지 않은 첫 단계가 쉬는 중이면 뒤 단계도 기다린다(장애로 쉬는데 다음 단계를 띄우면 같은 장애로 또 헛돈다)
            const first = ['std', 'edge', 'thisyear'].find(id => !stageDone(pr, id));
            const next = first && !s.paused[first] ? first : null;
            const quotaToday = s.quotaDay && s.quotaDay.fcst === k.ymd;
            const retrySlot = ['00:05', '06:05', '12:05', '18:05'].includes(k.hm);
            if (next && (!quotaToday || retrySlot)) { const b = fcstBudget(); if (b >= MIN_BUDGET) startChild(next, next === 'std' ? b : 0); }   // ①-b·⑤-b 도 그날 조석예보 몫이 남았을 때만(독립 검토 L3)
            else if (!first && pr.edge && pr.edge.done < pr.edge.total && k.dow === 1 && k.hm === '12:05') startChild('edge', 0);   // 매주 월요일 다시(§9-13)
        }
        // 지점별 조류예보 — 아무 때. 한도에 걸렸거나 아직 안 나왔으면 다음 날 다시
        if (!children.crnt && !stageDone(pr, 'crnt') && !s.paused.crnt && s.notYet !== k.ymd && !(s.quotaDay && s.quotaDay.crnt === k.ymd) && keys().length) startChild('crnt', CRNT_BUDGET);
        // 정조 시작·끝 — ⑥ 의 지점 목록이 있어야 한다
        if (!children.calm && stageDone(pr, 'crnt') && !stageDone(pr, 'calm') && !s.paused.calm && s.calmNotYet !== k.ymd && !(s.quotaDay && s.quotaDay.calm === k.ymd) && keys().length) startChild('calm', CALM_BUDGET);
        // TideBED 계열 — 02:40~06:30
        if (!children.bed && !s.only && k.hm >= '02:40' && k.hm <= '06:30') {
            const firstBed = ['verify', 'ref'].find(id => !stageDone(pr, id));
            let next = firstBed && !s.paused[firstBed] ? firstBed : null;
            if (!firstBed && s.review.rounds[1] && (s.review.rounds[1].flaggedIds || []).length && !stageDone(pr, 'full') && !s.paused.full) next = 'full';
            // ②-c 는 ①(표준항 — _coords.csv 로 기준항 이름을 코드로 바꾼다)과 ②가 끝난 뒤(독립 검토 M1: ① 이 덜 됐으면 기준항을 조용히 빼먹는다)
            if (next === 'ref' && !(stageDone(pr, 'verify') && stageDone(pr, 'std'))) next = null;
            const quotaToday = s.quotaDay && s.quotaDay.bed === k.ymd;
            if (next && !quotaToday) { const b = bedBudget(); if (b >= MIN_BUDGET) startChild(next, b); }
        }
        save();
    }

    // ── 세션 깨우기(설계 §1·§9-11 — nariya_autorun 과 같은 요청) ──
    const configured = () => !!(env.TIDE_YEAR_ROUTINE_FIRE_URL && env.TIDE_YEAR_ROUTINE_TOKEN);
    function readyFor(round, force = true) {
        const pr = refreshProgress(force);
        if (round === 1) return COLLECT_STAGES.filter(id => !stageDone(pr, id));
        return stageDone(pr, 'full') ? [] : ['full'];
    }
    function maybeFireReview() {
        // 결과를 이미 받은 차례(지시문 복사로 연 세션이 보고한 경우 포함)는 다시 깨우지 않는다 — 깨우면 받은 결과가 지워진다
        const r1 = s.review.rounds[1], r2 = s.review.rounds[2];
        if (!r1 || (!r1.fired && !r1.at)) { if (!readyFor(1).length) fireReview(1); return; }
        if (r1.outcome === 'ok' && (r1.flaggedIds || []).length && (!r2 || (!r2.fired && !r2.at)) && !readyFor(2).length) fireReview(2);
    }
    async function fireReview(round, opts = {}) {
        load();
        const left = readyFor(round);
        if (left.length && !opts.force) return { fired: false, why: 'not_ready', left };
        // 다시 깨울 때는 옛 잠금·옛 결과를 비운다(독립 검토 M4 — 보고 없이 죽은 세션의 잠금이 새 세션을 3시간 막았다)
        if (s.review.lock && s.review.lock.round === round) s.review.lock = null;
        const keepFlagged = round === 1 ? undefined : (s.review.rounds[round] || {}).flaggedIds;
        const rr = s.review.rounds[round] = { fired: { at: new Date(now()).toISOString() } };
        if (keepFlagged) rr.flaggedIds = keepFlagged;
        const runId = 'tide-' + Y() + '-r' + round + '-' + crypto.randomBytes(4).toString('hex');
        rr.fired.runId = runId;
        if (!configured()) {
            rr.fired.ok = false; rr.fired.error = '환경 변수 없음'; save();
            log('세션 검토', `검토 ${round}차 — 세션 연결 미설정(TIDE_YEAR_ROUTINE_*) · [검토 지시문 복사]로 세션에 붙여 넣을 수 있다`, 'need');
            return { fired: false, why: 'no_env' };
        }
        if (!isProd()) { rr.fired.ok = false; rr.fired.error = '운영 서버가 아님'; save(); return { fired: false, why: 'not_prod' }; }
        save();
        let error = null, sessionUrl = null;
        try {
            const res = await doFetch(env.TIDE_YEAR_ROUTINE_FIRE_URL, {
                method: 'POST',
                headers: { Authorization: 'Bearer ' + env.TIDE_YEAR_ROUTINE_TOKEN, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'experimental-cc-routine-2026-04-01', 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: `tide-year run_id=${runId} year=${Y()} round=${round}` }),
                signal: AbortSignal.timeout(60000),
            });
            if (!res || !res.ok) error = 'HTTP ' + (res ? res.status : '응답 없음');
            else { try { const j = await res.json(); if (j && /^https:\/\//.test(j.claude_code_session_url || '')) sessionUrl = j.claude_code_session_url.slice(0, 300); } catch (e) { console.warn('[tide_year] 트리거 응답이 JSON 이 아님 — 2xx 라 전달된 것으로 본다(세션 링크만 없음):', e && e.message); } }
        } catch (e) { error = (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) ? '시간초과(전달 여부 불명)' : '연결 실패: ' + String((e && e.message) || e).slice(0, 80); console.error('[tide_year] 세션 깨우기 실패:', error); }
        Object.assign(rr.fired, { ok: !error, error, sessionUrl });
        save();
        if (error) { log('세션 검토', `검토 ${round}차 세션 깨우기 실패 — ${error}`, 'fail'); push('조석 검토 — 세션 깨우기 실패', `${error}. 관리자 센터 「조석」에서 [다시 깨우기]를 눌러 주세요.`, { type: 'tide_year_fire_failed' }); }
        else { log('세션 검토', `검토 ${round}차 세션 시작${sessionUrl ? ' — ' + sessionUrl : ''}`, 'info'); push('조석 검토 세션 시작', `${Y()}년 조석 ${round}차 검토를 시작했습니다.${sessionUrl ? ' ' + sessionUrl : ''}`, { type: 'tide_year_fired' }); }
        return { fired: !error, runId, error };
    }

    // ── 세션 쪽(자동화 열쇠) ──
    function claim({ year, round, runId }) {
        load();
        if (+year !== Y() || ![1, 2].includes(+round) || !/^[A-Za-z0-9._:-]{4,80}$/.test(String(runId || ''))) return { ok: false, status: 400 };
        const issued = ((s.review.rounds[+round] || {}).fired || {}).runId;
        if (issued && issued !== runId) return { ok: false, status: 403, error: '깨운 run 이 아니다' };   // 서버가 깨운 run 만(지시문 복사로 연 세션은 깨운 run 이 없어 받는다)
        const lk = s.review.lock;
        if (lk && lk.runId !== runId && now() - lk.since < LOCK_TTL_MS) return { ok: false, busy: true, status: 409 };
        s.review.lock = { runId, round: +round, since: now() };
        save();
        if (!lk || lk.runId !== runId) log('세션 검토', `검토 ${round}차 세션이 일을 시작함(${runId})`, 'info');
        return { ok: true };
    }
    function reviewResult(body) {
        load();
        const round = +body.round;
        if (+body.year !== Y() || ![1, 2].includes(round) || !['ok', 'failed'].includes(body.outcome)) return { ok: false, status: 400, error: 'year·round·outcome' };
        const ids = new Set(csvLines(P.points()).slice(1).map(l => l.split(',')).filter(c => c[5] === '임의항').map(c => c[0]));
        let flagged = Array.isArray(body.flaggedIds) ? [...new Set(body.flaggedIds.map(String))].filter(id => ids.has(id)) : [];
        const tooMany = flagged.length > MAX_FLAGGED;
        let summary = body.summary && typeof body.summary === 'object' && !Array.isArray(body.summary) ? body.summary : null;
        // 꼴 거르기 — 배열이어야 할 칸이 배열이 아니면 빈 배열로(화면이 통째로 멈추지 않게 — 독립 검토 M6)
        if (summary) for (const k of ['methods', 'accuracy', 'timeRows', 'heightRegions', 'countRows', 'nodata', 'moved', 'noCompare', 'needsDecision', 'done', 'todo']) if (k in summary && !Array.isArray(summary[k])) summary[k] = [];
        if (summary && JSON.stringify(summary).length > 150000) summary = { tooLarge: true };
        const prUrl = /^https:\/\/github\.com\/cantatapream\/SEAGNAL\/pull\/\d+$/.test(String(body.prUrl || '')) ? body.prUrl : null;
        const rr = s.review.rounds[round] = Object.assign({}, s.review.rounds[round], { at: new Date(now()).toISOString(), outcome: body.outcome, prUrl, summary,
            notes: typeof body.notes === 'string' ? body.notes.slice(0, 2000) : null });
        if (round === 1) rr.flaggedIds = tooMany ? [] : flagged;
        if (s.review.lock && (!body.runId || s.review.lock.runId === body.runId)) s.review.lock = null;
        save();
        if (body.outcome === 'failed') { log('세션 검토', `검토 ${round}차 실패${rr.notes ? ' — ' + rr.notes.slice(0, 200) : ''}`, 'fail'); push('조석 검토 실패', `${round}차 검토가 실패로 끝났습니다. 관리자 센터 「조석」에서 [다시 깨우기]를 눌러 주세요.`, { type: 'tide_year_review_failed' }); return { ok: true }; }
        const nd = summary && Array.isArray(summary.needsDecision) ? summary.needsDecision.length : 0;
        if (tooMany) log('세션 검토', `실측 대상 ${flagged.length}곳 — ${MAX_FLAGGED}곳이 넘어 실측하지 않음(계산 방식부터 원인을 본다)`, 'need');
        else if (round === 1 && flagged.length) log('세션 검토', `실측 교체 ${flagged.length}곳 자동 시작 예정(규칙: 시각 2분 초과·높이 10cm 초과) — 새벽 02:40`, 'plan');
        log('세션 검토', `검토 ${round}차 끝${prUrl ? ' — PR ' + prUrl : ''}${nd ? ` · 사용자 결정 필요 ${nd}건` : ''}`, nd ? 'need' : 'done');
        push('조석 검토 끝', `${Y()}년 ${round}차 검토가 끝났습니다.${nd ? ` 결정이 필요한 것 ${nd}건.` : ''}${prUrl ? ' PR 을 확인하고 머지해 주세요.' : ''}`, { type: 'tide_year_review_done' });
        // 다 끝났으면(실측 대상 없음 또는 2차 검토 끝) 작업을 끈다 — 다음 해를 바로 시작할 수 있게(독립 검토 L2)
        if ((round === 1 && !(rr.flaggedIds || []).length && !tooMany) || round === 2) { s.reviewDone = true; save(); closeIfDone(); }
        maybeFireReview();
        return { ok: true, flagged: rr.flaggedIds ? rr.flaggedIds.length : 0 };
    }
    /** 세션이 받을 볼륨 파일 목록 — 연도 폴더 안, 받는 중 임시(_part·.tmp)는 뺀다. */
    function listFiles() {
        const out = [], base = yr();
        const walk = (d) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
            for (const e of es) { const f = path.join(d, e.name); if (e.name === '_part' || e.name.endsWith('.tmp')) continue; if (e.isDirectory()) walk(f); else out.push({ path: path.relative(base, f).split(path.sep).join('/'), size: fs.statSync(f).size }); } };
        walk(base);
        return out;
    }
    /** 그 경로가 연도 폴더 안 실제 파일이면 절대 경로(아니면 null — `..`·절대 경로·임시 파일 거부). */
    function resolveFile(rel) {
        if (typeof rel !== 'string' || !rel || rel.includes('\0') || path.isAbsolute(rel) || rel.split('/').some(x => x === '..' || x === '_part')) return null;
        if (rel.endsWith('.tmp')) return null;
        let f, base;
        try { f = fs.realpathSync(path.resolve(yr(), rel)); base = fs.realpathSync(yr()); } catch (e) { return null; }   // 바로 가기(심볼릭 링크)는 실제 자리로 풀어 본다
        if (!f.startsWith(base + path.sep) || !fs.statSync(f).isFile()) return null;
        return f;
    }

    // ── 관리자 ──
    /** @param {number} year @param {boolean} [only] ⑥·⑦ 조류예보만 */
    function start(year, only) {
        load();
        year = +year;
        if (!(year >= 2027 && year <= 2100)) return { ok: false, status: 400, error: '연도' };
        if (s.active && s.year && s.year !== year) return { ok: false, status: 409, error: `${s.year}년 수집이 진행 중이다 — 한 번에 한 해` };
        if (s.year !== year) { s = { year, runs: [], log: [], budget: s.budget || {}, paused: {}, noProgress: {}, review: { rounds: {} } }; }
        s.year = year; s.only = !!only;
        const miss = s.only ? null : copyInputs(year);
        if (miss) { save(); return { ok: false, status: 409, error: `입력 파일 없음: ${miss}` }; }
        s.active = true; s.paused = {}; s.noProgress = {}; s.startedAt = s.startedAt || new Date(now()).toISOString();
        save();
        log('관리자', `${year}년 ${s.only ? '조류예보만 ' : ''}수집 시작(이어서)`, 'info');
        tick();
        return { ok: true };
    }
    function stop() { load(); s.active = false; save(); stopAll(); log('관리자', '수집 멈춤 — 받은 파일은 그대로(다시 시작하면 이어받음)', 'info'); return { ok: true }; }

    /** 화면용 상태. only:'badge' 면 뱃지 판단만(가볍게). */
    function status(opts = {}) {
        load();
        const k = kstParts(now()), cfg = configured();
        const badge = [];
        if (s.active && !s.only && !cfg) badge.push('세션 연결 미설정');
        for (const r of [1, 2]) { const x = s.review.rounds[r]; if (x && x.fired && x.fired.ok === false && !x.at) badge.push(`검토 ${r}차 깨우기 실패`); if (x && x.outcome === 'failed') badge.push(`검토 ${r}차 실패`); if (x && x.outcome === 'ok' && x.summary && (x.summary.needsDecision || []).length) badge.push('사용자 결정 필요'); }
        if (Object.values(s.paused).some(Boolean)) badge.push('진전 없음 — 쉼');
        if (s.active && s.lastTickAt && now() - s.lastTickAt > 10 * 60000) badge.push('스케줄러 틱이 10분 넘게 안 옴');
        if (opts.only === 'badge') return { year: s.year || null, badge };
        const pr = refreshProgress(false);
        const stages = STAGES.filter(st => !s.only || ['crnt', 'calm'].includes(st.id)).map(st => {
            const x = pr[st.id] || { done: 0, total: 0 };
            const running = children[st.family] && children[st.family].stage === st.id;
            let state = stageDone(pr, st.id) ? 'done' : running ? 'running' : s.paused[st.id] ? 'paused' : 'waiting';
            if (st.id === 'edge' && state === 'done' && x.done < x.total) state = 'incomplete';
            return { id: st.id, name: st.name, family: st.family, done: x.done, total: x.total, pct: x.total ? Math.round(x.done / x.total * 1000) / 10 : 0, label: x.label, state,
                out: running ? children[st.family].out.slice(-2) : undefined };
        });
        const weight = { std: 2, edge: 0.5, thisyear: 0.5, verify: 3, ref: 2, full: 1, crnt: 0.5, calm: s.only ? 9.5 : 2 };
        const tw = stages.reduce((a, x) => a + (x.id === 'full' && !(s.review.rounds[1] || {}).flaggedIds ? 0 : weight[x.id]), 0);
        const overall = tw ? Math.round(stages.reduce((a, x) => a + (x.id === 'full' && !(s.review.rounds[1] || {}).flaggedIds ? 0 : weight[x.id] * (x.state === 'done' || x.state === 'incomplete' ? 1 : x.total ? x.done / x.total : 0)), 0) / tw * 100) : 0;
        // 기다리는 까닭 한 줄(설계 §9-15 — 조용히 멈춘 것이 정상처럼 보이지 않게)
        let wait = null;
        if (!s.active) wait = s.year ? '멈춤 — [이어서 수집]을 누르면 받은 데부터' : '아직 시작하지 않음';
        else if (Object.values(s.paused).some(Boolean)) wait = '진전 없음 두 번 — 쉬는 단계가 있다';
        else if (s.quotaDay && s.quotaDay.calm === k.ymd && (s.only || COLLECT_STAGES.every(id => stageDone(pr, id)))) wait = '오늘 정조 시작·끝 몫을 다 씀 — 내일 이어서';
        else if (!s.only && s.quotaDay && s.quotaDay.fcst === k.ymd && !children.fcst && !stageDone(pr, 'thisyear')) wait = '오늘 조석예보 한도 소진 — 00:05·06:05·12:05·18:05 에 다시';
        else if (s.notYet && (s.only || COLLECT_STAGES.every(id => stageDone(pr, id)))) wait = `${s.year}년 지점별 조류예보가 아직 나오지 않음 — 날마다 한 번 다시 묻는다`;
        else if (!s.only && !children.bed && !COLLECT_STAGES.filter(id => STAGES.find(x => x.id === id).family === 'bed').every(id => stageDone(pr, id))) wait = 'TideBED 는 새벽 02:40~06:50 에만 — 다음 02:40 대기';
        const lock = s.review.lock && now() - s.review.lock.since < LOCK_TTL_MS ? s.review.lock : null;
        for (const r of [1, 2]) { const x = s.review.rounds[r]; if (x && x.fired && x.fired.ok && !x.at && !lock && now() - Date.parse(x.fired.at) > LOCK_TTL_MS) badge.push(`검토 ${r}차 세션이 시작하지 않음`); }
        return {
            year: s.year || null, only: !!s.only, active: !!s.active, startedAt: s.startedAt || null, overall, stages, wait,
            children: Object.fromEntries(Object.entries(children).map(([f, c]) => [f, { stage: c.stage, since: new Date(c.since).toISOString(), last: c.out.slice(-1)[0] || null }])),
            lastRuns: s.runs.slice(-6).reverse(), lastTickAt: s.lastTickAt ? new Date(s.lastTickAt).toISOString() : null, progressAt: progressAt ? new Date(progressAt).toISOString() : null,
            budgetToday: { bed: ((s.budget[k.ymd] || {}).bed) || 0, fcst: ((s.budget[k.ymd] || {}).fcst) || 0, keys: keys().length },
            review: { configured: cfg, lock, rounds: s.review.rounds, readyLeft: readyFor(1, false) }, log: s.log.slice(-60).reverse(), badge,
        };
    }

    /** 자동화 열쇠 비교 — sha256 다이제스트를 timingSafeEqual 로(nariya_autorun 과 같은 방식, 열쇠는 따로: TIDE_YEAR_AUTOMATION_TOKEN). */
    function automationOk(token) {
        const want = env.TIDE_YEAR_AUTOMATION_TOKEN || '';
        if (want.length < 32 || typeof token !== 'string' || !token) return false;
        const a = crypto.createHash('sha256').update(token).digest(), b = crypto.createHash('sha256').update(want).digest();
        return crypto.timingSafeEqual(a, b);
    }

    return { start, stop, status, tick, boot, stopAll, fireReview, claim, reviewResult, listFiles, resolveFile, automationOk, _refresh: () => refreshProgress(true), _state: () => load(), _children: children };
}

let _default = null;
/** 기본 인스턴스(운영). */
function get() { if (!_default) _default = createJob(); return _default; }

module.exports = { createJob, get, STAGES };
