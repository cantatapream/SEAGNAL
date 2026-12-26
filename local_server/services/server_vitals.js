/**
 * ============================================================================
 * 파일명: local_server/services/server_vitals.js
 * 역할  : 서버 속 사정을 가볍게 잰다 — ①일이 밀린 정도(이벤트 루프 지연) ②쓰는 기억 공간 ③CPU 가 얼마나 바빴나·빼앗긴 시간
 *         ④지난번에 정상으로 꺼졌는지 갑자기 꺼졌는지. 서버 바깥 감시자(watchdog/)가 10분마다 요약에 실어 받아 가 분석 화면에 그린다.
 *         ★보여 주기용이다 — 감시자의 경고·전용 CPU 전환 판단에는 쓰지 않는다(서버가 멈추면 이 값도 같이 멈춘다).
 *
 *         [관리자 앱 4-6 · 4-7 · 4-9 — 사용자 「만들어 권고대로」(2026-12-16)]
 *         · 4-6 서버 속 사정: 1분마다 한 번 재서 한 시간 칸(한국 시각)에 최댓값을 남긴다. 재는 데 드는 일은 숫자 몇 개 읽기뿐이다.
 *           [2026-12-20] 일이 밀린 정도(lagMax)는 1분 칸(minutes)에도 남긴다 — 그래프에서 느림을 눌렀을 때 「그 1분에 서버가 얼마나 밀렸나」를 보이려고. 최근 3시간만.
 *         · 4-7 서버의 남은 여유 힘(공유 CPU 의 「burst balance」): 서버 안에서 읽는 길을 찾지 못했다 — Fly 문서는 그 값을 Fly 의
 *           그래프(Grafana 「CPU Quota Balance and Throttling」)에만 둔다(https://fly.io/docs/machines/cpu-performance, 2026-12-16 확인).
 *           그래서 그 칸은 싣지 않는다. 대신 리눅스 /proc/stat 의 「바쁨 %」와 「빼앗긴 시간(steal) %」를 싣는다 — 여유분이 바닥나 묶이면
 *           steal 이 오른다는 이용자 보고가 있으나 Fly 가 그렇다고 밝힌 것은 아니다. /proc/stat 을 못 읽는 곳(개발 PC 등)에서는 cpu 칸이 없다.
 *         · 4-9 갑자기 꺼졌는지: 정상 종료(SIGTERM·SIGINT) 때 표식 파일을 남기고(markShutdown), 켜질 때(boot) 그 표식이
 *           「지난번 켜진 뒤」의 것인지 본다. 있으면 정상 종료, 없으면 갑자기 꺼짐, 지난번 켜진 기록이 없으면 모름(null).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : config/server_config.js(DATA_DIR) · data/server_boots.json(켜진 기록 — 이 파일이 쓴다) · data/server_shutdown.json(정상 종료 표식)
 *                    · node:perf_hooks monitorEventLoopDelay · /proc/stat(리눅스만)
 *  - 서버 API      : 없음(services/watchdog_link.js summary 가 view() 를 GET /api/watchdog/summary 에 싣는다)
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : server.js(listen 뒤 boot · start, 종료 때 markShutdown) · services/watchdog_link.js · scripts/test_watchdog_server_values.js
 * [로드 순서] 서버 코드(require 로 로드) — index2.html 과 무관.
 * ============================================================================
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config/server_config');

const SAMPLE_MS = 60000;   // 1분에 한 번 잰다 — 더 자주 재도 감시자는 10분에 한 번만 받아 간다
const KEEP_HOURS = 26;     // 시간 칸을 이만큼만 둔다(감시자가 10분마다 받아 저장하므로 하루치면 된다)
const KEEP_MINUTES = 180; // 1분 칸(일이 밀린 정도)도 3시간만 — slow_request_log.js 의 1분 칸과 같은 길이
const KEEP_BOOTS = 20;     // 켜진 기록을 이만큼만 둔다(「한 시간에 두 번 다시 시작」을 감시자가 셀 수 있게)
const BOOTS_FILE = path.join(DATA_DIR, 'server_boots.json');
const SHUTDOWN_FILE = path.join(DATA_DIR, 'server_shutdown.json');
const MB = 1048576;

/** 한국 시각 한 시간 칸 열쇠. 예: hourKey(Date.UTC(2026,11,15,16,5)) → '2026-12-16T01' @param {number} ms @returns {string} [연계] ← sample */
function hourKey(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 13); }
/** 한국 시각 1분 칸 열쇠. 예: minuteKey(Date.UTC(2026,11,15,16,5,30)) → '2026-12-16T01:05' @param {number} ms @returns {string} [연계] ← sample */
function minuteKey(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 16); }

/**
 * /proc/stat 첫 줄(cpu 전체)을 읽어 쓴 시간·쉰 시간·빼앗긴 시간을 돌려준다. 못 읽으면 null(리눅스가 아니거나 막혀 있음).
 * 예: readProcStat() → { total: 81234567, idle: 70000000, steal: 12000 } (단위는 커널 틱 — 차이로만 쓴다)
 * @param {Function} [read] 검사용 — 파일 읽기 대신 @returns {{total:number, idle:number, steal:number}|null}
 * [연계] ← createVitals.sample
 */
function readProcStat(read = () => fs.readFileSync('/proc/stat', 'utf8')) {
    try {
        const line = String(read()).split('\n')[0];
        if (!/^cpu\s/.test(line)) return null;
        // user nice system idle iowait irq softirq steal ...
        const v = line.trim().split(/\s+/).slice(1).map(Number);
        if (v.length < 8 || v.some((x) => !Number.isFinite(x))) return null;
        const total = v.slice(0, 8).reduce((a, b) => a + b, 0);
        return { total, idle: v[3] + v[4], steal: v[7] };
    } catch (e) { return null; }
}

/**
 * 잴 것 하나를 만든다(검사가 가짜 시계·가짜 /proc/stat·임시 파일을 넣을 수 있게 함수로 감쌌다).
 * 예: const v = createVitals(); v.boot(); v.start(); … v.view() → { since, boot:{…}, hours:{…} }
 * @param {object} [o] { clock, procStat, loop, mem, bootsFile, shutdownFile } — 전부 검사용 주입
 * @returns {{boot:Function, start:Function, stop:Function, sample:Function, markShutdown:Function, view:Function}}
 * [연계] ← 아래 기본 인스턴스 · scripts/test_watchdog_server_values.js
 */
function createVitals(o = {}) {
    const clock = o.clock || Date.now;
    const procStat = o.procStat || (() => readProcStat());
    const mem = o.mem || (() => process.memoryUsage());
    const bootsFile = o.bootsFile || BOOTS_FILE, shutdownFile = o.shutdownFile || SHUTDOWN_FILE;
    let loop = o.loop || null;   // { percentile(p), max, reset() } — 나노초. 없으면 start 때 perf_hooks 로 만든다
    const hours = new Map();
    const minutes = new Map();   // 1분 칸 → 그 1분에 가장 길게 밀린 ms(lagMax). 열쇠 = 그 1분의 한가운데(잰 때 − 30초)의 한국 시각 'YYYY-MM-DDTHH:MM'
    let prevCpu = null, timer = null, bootInfo = null;

    /** 1분치 값을 그 시간 칸에 더한다(칸마다 최댓값 · CPU 는 틱 합). [연계] ← start 의 1분 타이머 · 검사 */
    function sample() {
        const now = clock(), k = hourKey(now);
        let h = hours.get(k);
        if (!h) {
            h = { n: 0, lagP99: 0, lagMax: 0, rss: 0, heap: 0, cpuT: 0, cpuIdle: 0, cpuSteal: 0 };
            hours.set(k, h);
            while (hours.size > KEEP_HOURS) hours.delete(hours.keys().next().value);
        }
        h.n++;
        if (loop) {
            // 지난 1분 동안의 지연(나노초 → 밀리초). 재고 나면 비운다 — 다음 1분은 새로 잰다
            const lag = Math.round(loop.max / 1e6);
            h.lagP99 = Math.max(h.lagP99, Math.round(loop.percentile(99) / 1e6));
            h.lagMax = Math.max(h.lagMax, lag);
            // 이번에 잰 값은 「지난 1분」의 것이다 — 잰 때보다 30초 앞의 분 칸에 둔다(17:35:00 에 잰 값 = 17:34 칸)
            const mk = minuteKey(now - SAMPLE_MS / 2);
            minutes.set(mk, Math.max(minutes.get(mk) || 0, lag));
            while (minutes.size > KEEP_MINUTES) minutes.delete(minutes.keys().next().value);
            loop.reset();
        }
        try { const m = mem(); h.rss = Math.max(h.rss, Math.round(m.rss / MB)); h.heap = Math.max(h.heap, Math.round(m.heapUsed / MB)); } catch (e) { /* 이번 1분은 기억 공간을 못 잼 — 칸의 앞 값 그대로 */ }
        const c = procStat();
        if (c && prevCpu && c.total > prevCpu.total) {
            h.cpuT += c.total - prevCpu.total; h.cpuIdle += c.idle - prevCpu.idle; h.cpuSteal += c.steal - prevCpu.steal;
        }
        prevCpu = c;
    }

    /** 1분마다 재기 시작(한 번만). 타이머는 서버가 꺼지는 것을 막지 않는다(unref). [연계] ← server.js listen 뒤 */
    function start() {
        if (timer) return;
        if (!loop) {
            try { loop = require('perf_hooks').monitorEventLoopDelay({ resolution: 20 }); loop.enable(); }
            catch (e) { loop = null; console.warn('[server_vitals] 이벤트 루프 지연을 잴 수 없다 — 그 칸 없이 간다:', e && e.message); }
        }
        prevCpu = procStat();
        timer = setInterval(() => { try { sample(); } catch (e) { console.warn('[server_vitals] 재기 실패:', e && e.message); } }, SAMPLE_MS);
        if (timer.unref) timer.unref();
    }
    /** 재기를 멈춘다(검사용). [연계] ← 검사 */
    function stop() { if (timer) { clearInterval(timer); timer = null; } if (loop && loop.disable) loop.disable(); }

    /**
     * 켜질 때 한 번: 지난번에 어떻게 꺼졌나를 판정하고 이번 켜짐을 기록에 더한다. 던지지 않는다.
     * 예: (지난번 켜짐 09:00, 정상 종료 표식 13:02) → { at: 지금, last: 'clean', lastStop: 13:02 의 ms, prevBoot: 09:00 의 ms }
     *     (지난번 켜짐 09:00, 표식 없음) → last: 'sudden' · (켜진 기록 없음) → last: null(모름)
     * @returns {{at:number, last:'clean'|'sudden'|null, lastStop:number|null, signal:string|null, prevBoot:number|null}}
     * [연계] ← server.js listen 뒤
     */
    function boot() {
        const now = clock();
        let boots = [];
        try { const j = JSON.parse(fs.readFileSync(bootsFile, 'utf8')); if (Array.isArray(j)) boots = j.filter(Number.isFinite); } catch (e) { /* 없다 = 처음 — 지난번은 모름 */ }
        let mark = null;
        try { mark = JSON.parse(fs.readFileSync(shutdownFile, 'utf8')); } catch (e) { /* 표식 없음 */ }
        const prev = boots.length ? boots[boots.length - 1] : null;
        let last = null;
        if (prev != null) last = mark && Number(mark.at) >= prev ? 'clean' : 'sudden';
        bootInfo = { at: now, last, lastStop: last === 'clean' ? Number(mark.at) : null, signal: last === 'clean' ? String(mark.signal || '') : null, prevBoot: prev };
        boots.push(now);
        try {
            fs.mkdirSync(path.dirname(bootsFile), { recursive: true });
            fs.writeFileSync(bootsFile, JSON.stringify(boots.slice(-KEEP_BOOTS)));
            try { fs.unlinkSync(shutdownFile); } catch (e) { /* 표식이 없었다 */ }
        } catch (e) { console.warn('[server_vitals] 켜진 기록을 남기지 못함 — 다음 켜짐의 「지난번」은 모름이 된다:', e && e.message); }
        bootInfo.recent = boots.slice(-KEEP_BOOTS);
        return bootInfo;
    }

    /**
     * 정상 종료 표식을 남긴다(동기 — 곧 process.exit 이다). 던지지 않는다.
     * 예: markShutdown('SIGTERM') → data/server_shutdown.json = { at: 지금, signal: 'SIGTERM' }
     * @param {string} signal [연계] ← server.js _gracefulShutdown
     */
    function markShutdown(signal) {
        try { fs.writeFileSync(shutdownFile, JSON.stringify({ at: clock(), signal: String(signal || '') })); }
        catch (e) { console.error('[server_vitals] 정상 종료 표식을 남기지 못함 — 다음 켜짐이 「갑자기 꺼짐」으로 볼 수 있다:', e && e.message); }
    }

    /**
     * 감시자에게 줄 값.
     * 예: view() → { boot: { at, last: 'sudden', lastStop: null, signal: null, prevBoot, recent: [ms…] },
     *               hours: { '2026-12-16T13': { lagP99: 12, lagMax: 340, rssMb: 412, heapMb: 180, cpuBusy: 63, cpuSteal: 4 } },
     *               minutes: { '2026-12-16T13:05': { lagMax: 340 } } }
     * @returns {object} boot = 켜질 때 판정(boot 를 아직 안 불렀으면 null) · hours = 시간 칸(cpuBusy·cpuSteal 은 /proc/stat 을 읽은 칸에만 — 못 읽으면 칸 자체가 없다)
     *          · minutes = 1분 칸의 일이 밀린 정도(최근 3시간 · 지연을 잴 수 없는 곳이면 빈 칸)
     * [연계] ← services/watchdog_link.js summary
     */
    function view() {
        const out = {};
        for (const [k, h] of hours) {
            const row = { lagP99: loop ? h.lagP99 : null, lagMax: loop ? h.lagMax : null, rssMb: h.rss || null, heapMb: h.heap || null };
            if (h.cpuT > 0) { row.cpuBusy = Math.round((1 - (h.cpuIdle + h.cpuSteal) / h.cpuT) * 100); row.cpuSteal = Math.round(h.cpuSteal / h.cpuT * 100); }
            out[k] = row;
        }
        const mins = {};
        for (const [k, lag] of minutes) mins[k] = { lagMax: lag };
        return { boot: bootInfo && { ...bootInfo, recent: [...(bootInfo.recent || [])] }, hours: out, minutes: mins };
    }

    return { boot, start, stop, sample, markShutdown, view };
}

let dflt = null;
const def = () => dflt || (dflt = createVitals());

module.exports = {
    createVitals, readProcStat, hourKey, minuteKey,
    boot: () => def().boot(), start: () => def().start(), markShutdown: (s) => def().markShutdown(s), view: () => def().view(),
};
