/**
 * ============================================================================
 * 파일명: local_server/services/push_roll.js
 * 역할  : 특보 알림 「발송 출석부」 — 사용자에게 가는 특보 알림이 지금 나가는 중인지, 못 나가 기다리는 것이 몇 건인지,
 *         24시간을 넘겨 버린 것이 있는지, 점검 모드로 막혔는지, 서버가 다시 시작해 보내다 끊긴 것이 있는지를 남기고 보여 준다.
 *         서버 바깥 감시자(watchdog/)가 10분마다 요약에 실어 받아 가 관리자 앱 「감시 항목 · 특보 알림 발송」에 보인다.
 *
 *         ★발송은 읽기·세기만 한다. 이 파일은 보내지도, 다시 보내지도, 늦추지도 않는다. 보내는 쪽(push_sender.js · services/push_open_log.js)은
 *          이 파일의 함수를 try 안에서 한 줄로 부르기만 한다 — 여기서 무엇이 터져도 발송은 그대로 간다.
 *
 *         [관리자 앱 가-2 · 안전 검토 「다시 시작으로 끊긴 특보 알림이 어디에도 남지 않음」 — 사용자 「만들어 권고대로」(2026-12-16)]
 *         · 보내기 시작할 때 볼륨 파일(data/push_inflight.json)에 「보내는 중」 표식을 남기고, 다 보내면 지운다(동기 쓰기 — 파일이 수백 바이트라 짧다).
 *         · 서버가 다시 켜진 뒤 처음 쓸 때 표식이 남아 있으면 「보내는 도중 서버가 꺼졌다」로 적는다(interrupted). 몇 대까지 나갔는지는
 *           모른다 — allOut 은 늘 null(모름)이다. 「다 나갔다」고도 「안 나갔다」고도 적지 않는다.
 *         · 30분 넘게 끝나지 않은 「보내는 중」과 그런 표식에서 나온 끊김은 stale:true — 보내다 예외로 멈춘 것일 수 있어 끊김인지 모른다.
 *         · 못 나가 대기 중인 것은 push_sender 의 대기 줄 파일(data/pending_pushes.json)을 읽어 센다(그 파일은 고치지 않는다).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : config/server_config.js(DATA_DIR) · data/push_inflight.json(보내는 중 표식 — 이 파일이 쓴다) · data/push_roll.json(끊김·버림·막힘 기록 — 이 파일이 쓴다)
 *                    · data/pending_pushes.json(push_sender 의 대기 줄 — 읽기만) · data/maintenance_config.json(점검 모드 — 읽기만)
 *  - 서버 API      : 없음(services/watchdog_link.js summary 가 view() 를 GET /api/watchdog/summary 에 싣는다)
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : services/push_open_log.js(beginSend → begin · endSend → end) · push_sender.js(버림 → dropped · 점검 모드로 막힘 → blocked)
 *                    · server.js(켜질 때 boot) · services/watchdog_link.js(view) · scripts/test_watchdog_server_values.js
 * [로드 순서] 서버 코드(require 로 로드) — index2.html 과 무관.
 * ============================================================================
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config/server_config');

const KEEP_MS = 48 * 3600000;   // 기록은 이틀치만(감시자 화면은 24시간을 보인다) — 없으면 파일이 끝없이 자란다
const MAX_ROWS = 100;           // 종류마다 이 줄 수까지만 — 점검 모드가 몇 시간 이어지면 1분마다 「막힘」이 쌓이므로
const DAY = 86400000;
const STALE_MS = 30 * 60000;   // 「보내는 중」이 이만큼 넘게 끝나지 않았으면 stale — 보내다 예외로 끝나 마무리(end)가 안 불린 것일 수 있다(routes/push.js 의 바깥 catch 는 end 를 부르지 않는다). 끊김인지 멈춤인지 모르므로 표시만 한다

/**
 * 출석부 하나를 만든다(검사가 임시 폴더·가짜 시계를 넣을 수 있게 함수로 감쌌다).
 * 예: const r = createRoll({ dir: '/tmp/x' }); r.begin(1797331200123, { alert: '풍랑주의보' }); r.view().sending → [{ sid, at, label: '풍랑주의보' }]
 * @param {object} [o] { dir 데이터 폴더, clock } — 검사용 주입
 * @returns {{boot:Function, begin:Function, end:Function, dropped:Function, blocked:Function, view:Function}}
 * [연계] ← 아래 기본 인스턴스 · scripts/test_watchdog_server_values.js
 */
function createRoll(o = {}) {
    const dir = o.dir || DATA_DIR, clock = o.clock || Date.now;
    const INFLIGHT = path.join(dir, 'push_inflight.json'), ROLL = path.join(dir, 'push_roll.json');
    const PENDING = path.join(dir, 'pending_pushes.json'), MAINT = path.join(dir, 'maintenance_config.json');
    let booted = false, roll = null;
    const inflight = new Map();   // 이 프로세스에서 지금 보내는 중인 것 { sid → { at, label } }

    const readJson = (f, dflt) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return dflt; } };
    /** 기록 파일을 쓴다(임시 파일 → 이름 바꾸기). 실패해도 메모리로 계속 간다. [연계] ← boot · dropped · blocked */
    function saveRoll() {
        const now = clock();
        for (const k of ['interrupted', 'drops', 'blocks']) roll[k] = roll[k].filter((x) => x && now - x.at < KEEP_MS).slice(-MAX_ROWS);
        const tmp = ROLL + '.' + process.pid + '.tmp';
        try { fs.writeFileSync(tmp, JSON.stringify(roll)); fs.renameSync(tmp, ROLL); }
        catch (e) { try { fs.unlinkSync(tmp); } catch (_) { /* 임시 파일이 안 생겼음 */ } console.warn('[push_roll] 출석부 기록을 남기지 못함(메모리로 계속):', e && e.message); }
    }
    /** 「보내는 중」 표식 파일을 지금 메모리 상태로 쓴다(동기). 실패해도 발송에는 아무 일 없다. [연계] ← begin · end */
    function saveInflight() {
        try {
            if (!inflight.size) { try { fs.unlinkSync(INFLIGHT); } catch (e) { /* 이미 없다 */ } return; }
            const tmp = INFLIGHT + '.' + process.pid + '.tmp';   // 임시 파일 → 이름 바꾸기 — 쓰다 꺼져도 앞 표식이 반쯤 잘린 채 남지 않는다
            fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(inflight))); fs.renameSync(tmp, INFLIGHT);
        } catch (e) { console.warn('[push_roll] 보내는 중 표식을 남기지 못함 — 이 발송이 끊겨도 기록에 안 남을 수 있다:', e && e.message); }
    }

    /**
     * 처음 한 번: 기록을 읽고, 지난 프로세스가 남긴 「보내는 중」 표식이 있으면 「다시 시작으로 끊긴 발송」으로 옮겨 적는다.
     * 서버가 켜질 때 server.js 가 부르고, 그 전에 발송이 시작돼도 begin 이 먼저 부른다(표식을 덮어쓰기 전에 읽어야 하므로).
     * 예: (push_inflight.json = { '1797331200123': { at, label: '풍랑경보' } }) → interrupted 에 { at, label: '풍랑경보', sid, foundAt: 지금, allOut: null }
     * @returns {number} 이번에 찾은 끊긴 발송 수 [연계] ← server.js · begin · view
     */
    function boot() {
        if (booted) return 0;
        booted = true;
        const r = readJson(ROLL, null);
        roll = { interrupted: [], drops: [], blocks: [] };
        if (r && typeof r === 'object') for (const k of Object.keys(roll)) if (Array.isArray(r[k])) roll[k] = r[k];
        const left = readJson(INFLIGHT, null);
        let found = 0;
        if (left && typeof left === 'object') {
            for (const [sid, v] of Object.entries(left)) {
                if (!v || !Number.isFinite(Number(v.at))) continue;
                const at = Number(v.at), foundAt = clock();
                // stale = 서버가 꺼지기 오래전에 시작된 표식(보내다 예외로 멈춘 채 남았을 수 있다) — 꺼짐으로 끊긴 것인지 모른다
                roll.interrupted.push({ at, label: String(v.label || '').slice(0, 60), sid: String(sid).slice(0, 20), foundAt, allOut: null, stale: foundAt - at > STALE_MS });
                found++;
            }
            if (found) console.error(`[push_roll] ⚠ 보내는 도중 서버가 꺼진 특보 알림 ${found}건 — 다 나갔는지 모른다(관리자 앱 감시 항목에 24시간 보인다)`);
            try { fs.unlinkSync(INFLIGHT); } catch (e) { /* 이미 없다 */ }
            saveRoll();
        }
        return found;
    }

    /**
     * 발송 하나가 시작됐다. 예: begin(1797331200123, { alert: '풍랑주의보', tid: 'publish' }) → 표식 파일에 그 발송을 적는다
     * @param {number|string} sid 발송 번호(services/push_open_log.js beginSend 가 만든 것) @param {{title?:string, alert?:string, tid?:string}} [info]
     * [연계] ← services/push_open_log.js beginSend
     */
    function begin(sid, info) {
        boot();
        const i = info || {};
        const label = String(i.title || [i.alert, i.tid && `(${i.tid})`].filter(Boolean).join(' ') || '').slice(0, 60);
        inflight.set(String(sid), { at: clock(), label });
        saveInflight();
    }
    /** 발송 하나가 끝났다(다 보냈다). 예: end(1797331200123) [연계] ← services/push_open_log.js endSend */
    function end(sid) {
        boot();
        if (inflight.delete(String(sid))) saveInflight();
    }
    /**
     * 대기 줄에서 24시간이 지나 버린 알림 하나를 적는다. 예: dropped({ key: 'publish_풍랑_주의보', failedAt: '…' })
     * @param {{key?:string, failedAt?:string}} item [연계] ← push_sender.js retryPendingPushes(버리는 자리)
     */
    function dropped(item) {
        boot();
        roll.drops.push({ at: clock(), key: String((item && item.key) || '').slice(0, 60), failedAt: Date.parse(item && item.failedAt) || null });
        saveRoll();
    }
    /**
     * 점검 모드로 막힌 발송을 적는다. 예: blocked(3, 'mmis') — 3건(묶음)이 막힘
     * @param {number} n 막힌 건수 @param {string} where 어느 길('mmis' 특보 변경 · 'bulletin' 통보문 기준 · 'retry' 대기 줄 다시 보내기)
     * 'retry' 는 시각만 남기고 건수는 0 으로 적는다 — 같은 대기 건이 다시 보내기 차례마다(변경이 없어도 매번) 막혀 건수가 부풀기 때문(적대검증 M3). 대기 건수는 pending 칸이 따로 보인다.
     * [연계] ← push_sender.js processAndSendNotifications · sendGroups · retryPendingPushes
     */
    function blocked(n, where) {
        boot();
        roll.blocks.push({ at: clock(), n: where === 'retry' ? 0 : Math.max(0, Number(n) || 0), where: String(where || '').slice(0, 10) });
        saveRoll();
    }

    /**
     * 감시자에게 줄 출석부.
     * 예: view() → { sending: [{ sid: '1797…', at, label: '풍랑경보' }],
     *               pending: { n: 2, oldest: 1797330000000 }, dropped: { n: 0, last: null },
     *               maint: { on: true, since: 1797320000000, blockedN: 3, lastBlocked: 1797331100000 },
     *               interrupted: [{ at, label, sid, foundAt, allOut: null }] }
     * @returns {object} pending.n/oldest = push_sender 대기 줄(파일을 못 읽으면 pending 이 null — 「없음」과 「모름」을 가른다)
     *          · dropped = 최근 24시간에 버린 수 · maint = 점검 모드(설정 파일을 못 읽으면 on 이 null) · interrupted = 최근 24시간에 찾은 끊긴 발송
     * [연계] ← services/watchdog_link.js summary
     */
    function view() {
        boot();
        const now = clock(), day = (x) => x && now - x.at < DAY;
        let pending = null;
        try {
            const p = JSON.parse(fs.readFileSync(PENDING, 'utf8'));
            const ts = (Array.isArray(p) ? p : []).map((x) => Date.parse(x && x.failedAt)).filter(Number.isFinite);
            pending = { n: Array.isArray(p) ? p.length : 0, oldest: ts.length ? Math.min(...ts) : null };
        } catch (e) { if (e && e.code === 'ENOENT') pending = { n: 0, oldest: null }; }   // 파일이 없다 = 대기 줄이 비었다(push_sender 가 비면 지운다)
        let maint = { on: null, since: null };
        try {
            const m = JSON.parse(fs.readFileSync(MAINT, 'utf8'));
            const on = !!(m && m.active && m.blockPush !== false);
            maint = { on, since: on ? (Date.parse(m.startedAt) || null) : null };
        } catch (e) { if (e && e.code === 'ENOENT') maint = { on: false, since: null }; }
        const drops = roll.drops.filter(day), blocks = roll.blocks.filter(day);
        maint.blockedN = blocks.reduce((a, b) => a + b.n, 0);
        maint.lastBlocked = blocks.length ? blocks[blocks.length - 1].at : null;
        return {
            sending: [...inflight].map(([sid, v]) => ({ sid, at: v.at, label: v.label, stale: now - v.at > STALE_MS })),
            pending, dropped: { n: drops.length, last: drops.length ? drops[drops.length - 1].at : null }, maint,
            interrupted: roll.interrupted.filter((x) => x && now - x.foundAt < DAY).map((x) => ({ ...x })),
        };
    }

    return { boot, begin, end, dropped, blocked, view };
}

let dflt = null;
const def = () => dflt || (dflt = createRoll());

module.exports = {
    createRoll,
    boot: () => def().boot(), begin: (sid, info) => def().begin(sid, info), end: (sid) => def().end(sid),
    dropped: (item) => def().dropped(item), blocked: (n, where) => def().blocked(n, where), view: () => def().view(),
};
