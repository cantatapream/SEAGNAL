/**
 * ============================================================================
 * 파일명: local_server/services/watchdog_link.js
 * 역할  : 서버 바깥 감시자(watchdog/ — Cloudflare)가 10분마다 「요즘 얼마나 붐볐나」를 물어 올 때,
 *         ①묻는 쪽이 정말 우리 감시자인지 서명으로 확인하고 ②내줄 요약(시간대별 방문 수 · 요청 수 · 보낸 알림)을 만든다.
 *         감시자는 이것을 분석·브리핑에만 쓴다. 경고할지·전용 CPU 로 올릴지는 감시자가 바깥에서 잰 응답 시간만으로 정한다
 *         (서버가 멈추면 이 길도 같이 멈추므로, 판단을 여기에 기대면 안 된다 — watchdog/DESIGN.md 「주기 분석과 브리핑」).
 *
 *         [서로를 확인하는 방법 — 사람이 새 비밀 값을 넣지 않는다]
 *         감시자는 알림 서명용으로 이미 열쇠 한 쌍(P-256)을 갖고 있다. 감시자는 그 비밀 열쇠로 「언제 · 어느 주소」에 서명해 보내고,
 *         서버는 감시자 주소(WATCHDOG_URL)의 /api/pubkey 에서 공개 열쇠를 받아 와 서명을 확인한다.
 *         공개 열쇠는 감시자 주소에서 HTTPS 로 직접 받으므로, 감시자를 사칭하려면 그 주소(우리 Cloudflare 계정)를 빼앗아야 한다.
 *         나눠 갖는 비밀 값이 없어서 Fly 에 값을 넣는 일(사용자만 할 수 있다)이 필요 없다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/slow_request_log.js(requestCounts · hourly · minutely) · services/visit_queue.js(getStatsSnapshot)
 *                    · data/custom_push_history.json(보낸 알림 — routes/push.js 가 쓴다. 여기서는 읽기만)
 *                    · services/watchdog_push.js(status — 관리자 알림을 관리자 앱으로 넘기는 일이 잘 되고 있는지. 반대 방향의 길이다)
 *  - 서버 API      : routes/watchdog_link.js 의 GET /api/watchdog/summary 가 이 파일을 쓴다
 *                    바깥으로는 GET <WATCHDOG_URL>/api/pubkey (감시자의 공개 열쇠 — watchdog/src/core.mjs)
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : routes/watchdog_link.js · scripts/test_watchdog_link.js
 *  - 짝이 되는 코드: watchdog/src/push.mjs signLink(서명 만들기 — 아래 message 와 글자가 같아야 한다) · watchdog/src/traffic.mjs(받아서 쌓기)
 * [로드 순서] 서버 코드(require 로 로드) — index2.html 과 무관.
 * ============================================================================
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');

// 서명에 적힌 시각이 서버 시계와 이만큼 넘게 다르면 받지 않는다 — 없으면 한 번 엿본 요청을 언제까지나 다시 쓸 수 있다.
const MAX_SKEW_MS = 5 * 60000;
// 공개 열쇠를 다시 받아 오는 것은 이 간격에 한 번까지 — 없으면 틀린 서명을 퍼붓는 것만으로 서버가 감시자 주소를 계속 두드리게 된다.
// 감시자가 묻는 주기(10분)보다 짧아야 한다 — 같으면 한 번 못 받은 뒤 다음 물음이 몇 초 일찍 와 「아직 간격 안」에 걸리고, 복구가 한 주기 더 밀린다.
const REFETCH_MS = 5 * 60000;
const DAY = 86400000, HOUR = 3600000;
const HISTORY_FILE = require('../config/server_config').FILES.PUSH_HISTORY;   // = data/custom_push_history.json (routes/push.js 가 쓰는 그 파일)

/**
 * 서명할 글을 만든다(감시자의 signLink 와 글자 하나까지 같아야 한다).
 * 예: message(1797331200000, 'GET', '/api/watchdog/summary') → 'seagnal-watchdog-link\n1797331200000\nGET\n/api/watchdog/summary'
 * @param {number} ts ms @param {string} method @param {string} pathname 쿼리 없는 경로 @returns {string}
 * [연계] ← createLink.verify / 짝: watchdog/src/push.mjs signLink
 */
function message(ts, method, pathname) { return `seagnal-watchdog-link\n${ts}\n${method}\n${pathname}`; }

/** 한국 날짜 글자. 예: kstDay(Date.UTC(2026,11,15,16,0)) → '2026-12-16' @param {number} ms @returns {string} [연계] ← summary */
function kstDay(ms) { return new Date(ms + 9 * HOUR).toISOString().slice(0, 10); }

/**
 * 감시자와 이어 주는 것 하나를 만든다(검사가 가짜 통신·가짜 시계·가짜 자료를 넣을 수 있게 함수로 감쌌다).
 * 예: const link = createLink(); await link.verify(ts, sig, 'GET', '/api/watchdog/summary') → 'ok'
 * @param {object} [o] { url 감시자 주소(없으면 꺼짐), fetcher, clock, counts, stats, history, relay } — 뒤 다섯은 검사용 주입
 * @returns {{verify:Function, summary:Function}}
 * [연계] ← routes/watchdog_link.js · scripts/test_watchdog_link.js
 */
function createLink(o = {}) {
    const url = String(o.url === undefined ? (process.env.WATCHDOG_URL || '') : o.url).replace(/\/+$/, '');
    const fetcher = o.fetcher || ((...a) => fetch(...a)), clock = o.clock || Date.now;
    const counts = o.counts || (() => require('./slow_request_log').requestCounts());
    const stats = o.stats || (() => require('./visit_queue').getStatsSnapshot());
    const history = o.history || (() => JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8')));
    const relay = o.relay || (() => require('./watchdog_push').status());
    // [관리자 앱 고른 기능 2026-12-16] 더 싣는 칸들의 출처 — 검사가 가짜를 넣을 수 있게 하나씩 주입받는다(extra 에 같은 이름으로)
    const x = o.extra || {};
    const src = {
        warnSource: x.warnSource || (() => require('./warning_source').get().source),
        okAt: x.okAt || (() => require('./collect_fail_alert').lastOkAt()),
        listsOkMs: x.listsOkMs || (() => require('./bulletin_watch').listsOkMs()),
        roll: x.roll || (() => require('./push_roll').view()),
        opens: x.opens || ((sid) => { const L = require('./push_open_log'); return L.knows(sid) ? L.getOpens(sid) : null; }),   // 발송 장부에 없는 번호면 null(모름) — getOpens 는 모르는 번호에도 0 을 준다
        todo: x.todo || (() => require('./admin_todo').counts()),
        apps: x.apps || (() => require('./admin_todo').appVersions()),
        disk: x.disk || (() => require('./disk_usage').forDefault().summary()),
        gaps: x.gaps || (() => require('./collect_fail_alert').records()),
        gapName: x.gapName || ((id) => require('./collect_fail_alert').nameOf(id)),
        hourly: x.hourly || (() => require('./slow_request_log').hourly()),
        minutely: x.minutely || (() => require('./slow_request_log').minutely()),
        vitals: x.vitals || (() => require('./server_vitals').view()),
        screenErrors: x.screenErrors || (() => require('./client_error_log').view()),
    };
    let key = null, fetchedAt = 0, pending = null;   // pending = 지금 받아 오는 중인 것(그 사이에 온 요청은 같이 기다린다)

    /** 감시자 주소에서 공개 열쇠를 받아 온다(65바이트 점 좌표를 base64url 로 적은 것). @returns {Promise<crypto.KeyObject>} [연계] ← verify */
    async function loadKey() {
        const r = await fetcher(url + '/api/pubkey', { signal: AbortSignal.timeout(5000) });
        if (r.status !== 200) throw new Error('pubkey ' + r.status);
        const raw = Buffer.from(String((await r.json()).key || ''), 'base64url');
        if (raw.length !== 65 || raw[0] !== 4) throw new Error('pubkey 꼴이 아님');
        return crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
    }

    /**
     * 요청이 우리 감시자가 방금 보낸 것인지 확인한다.
     * 예: await verify('1797331200000', 'MEUC…', 'GET', '/api/watchdog/summary') → 'ok'
     * @param {string} ts 머리말 X-Wd-Time(ms) @param {string} sig 머리말 X-Wd-Sig(base64url, 64바이트) @param {string} method @param {string} pathname
     * @returns {Promise<'ok'|'off'|'time'|'sig'|'nokey'>} off = 감시자 주소가 설정되지 않음 · time = 시각이 5분 넘게 다름 · sig = 서명이 안 맞음 · nokey = 공개 열쇠를 못 받아 옴
     * [연계] ← routes/watchdog_link.js / → loadKey
     */
    async function verify(ts, sig, method, pathname) {
        if (!url) return 'off';
        const t = Number(ts), now = clock();
        if (!/^\d{10,16}$/.test(String(ts)) || Math.abs(now - t) > MAX_SKEW_MS) return 'time';
        const s = Buffer.from(String(sig || ''), 'base64url');
        if (s.length !== 64) return 'sig';
        const check = () => { try { return !!key && crypto.verify('sha256', Buffer.from(message(t, method, pathname)), { key, dsaEncoding: 'ieee-p1363' }, s); } catch (e) { return false; } };
        if (check()) return 'ok';
        // 갖고 있는 열쇠로 안 맞는다 — 감시자가 열쇠를 새로 만들었을 수 있으니 다시 받아 보되, REFETCH_MS 에 한 번만
        if (!pending) {
            if (fetchedAt && now - fetchedAt < REFETCH_MS) return key ? 'sig' : 'nokey';
            fetchedAt = now;
            // 못 받아 와도 갖고 있던 열쇠는 버리지 않는다 — 버리면 엉터리 요청 하나와 감시자 주소의 잠깐 끊김이 겹친 것만으로 진짜 감시자가 한동안 막힌다
            pending = loadKey().then((k) => { key = k; return true; }, () => false).finally(() => { pending = null; });
        }
        const loaded = await pending;
        return check() ? 'ok' : loaded ? 'sig' : 'nokey';
    }

    /**
     * 감시자에게 내줄 요약을 만든다. 개인 정보는 없다(세어 둔 숫자와 이미 보낸 알림의 제목뿐).
     * 예: summary() → { now: 1797331200000, since: '2026-12-15T10:47:02.113Z', req: 18234, slow: 12,
     *                   visits: { '2026-12-15': { '19': 41, '20': 57 }, '2026-12-14': { … } },
     *                   pushes: [{ at: 1797330000000, title: '풍랑주의보 발효', count: 760, missed: 3, kind: 'auto' }],
     *                   relay: { on: true, key: 'file', ok: 12, fail: 0, lastOk: 1797331100000, lastFail: null } }
     * @returns {object} req·slow = since(서버가 뜬 때)부터 센 값 — 받는 쪽이 앞 값과의 차이로 시간대에 나눠 담는다
     *                   visits = 오늘과 어제(한국 날짜)의 시간대별 방문 수 · pushes = 최근 48시간에 보낸 알림(새것부터 50건까지)
     *                   relay = 관리자 알림을 관리자 앱으로 넘긴 결과(서버가 뜬 뒤로 센 값 — watchdog_push.status). 못 읽으면 null
     * [연계] ← routes/watchdog_link.js / → slow_request_log.requestCounts · visit_queue.getStatsSnapshot · watchdog_push.status
     */
    function summary() {
        const now = clock(), c = counts(), all = stats() || {}, visits = {};
        for (const d of [kstDay(now), kstDay(now - DAY)]) visits[d] = (all[d] && all[d].hourly) || {};
        // 발송 이력을 못 읽으면 빈 목록이 아니라 null — 「보낸 알림이 없다」와 「읽지 못했다」가 받는 쪽에서 같아 보이지 않게
        let pushes = null;
        try {
            pushes = history().filter((h) => h && Number(h.id) > now - 2 * DAY).sort((a, b) => b.id - a.id).slice(0, 50)
                .map((h) => ({ at: Math.floor(Number(h.id)), title: String(h.title || '').slice(0, 60), count: Number(h.count) || 0, missed: h.missed == null ? null : Number(h.missed) || 0, kind: String(h.type || ''), _h: h }));
        } catch (e) { if (e && e.code === 'ENOENT') pushes = []; }   // 파일이 아직 없다 = 한 번도 보낸 적이 없다
        // 서버가 관리자 앱으로 「보내려 했는데 못 간 알림」은 감시자 쪽에 흔적이 없다 — 여기 실어 보내야 감시 화면에 보인다. 이 칸을 못 만들어도 요약은 그대로 준다
        let rl = null;
        try { rl = relay(); } catch (e) { /* null 로 둔다 — 감시자는 이 칸이 없으면 갖고 있던 값을 건드리지 않는다 */ }
        const out = { now, since: c.since, req: c.total, slow: c.slow, visits, pushes, relay: rl };
        addExtra(out, now, c);
        return out;
    }

    /**
     * 관리자 앱 고른 기능(2026-12-16)이 쓰는 칸을 더한다. 칸마다 따로 만들고, 하나를 못 만들면 그 칸만 null 이다(나머지·종전 칸은 그대로).
     * ★0 과 모름을 섞지 않는다 — 모르는 값은 null 이고, 0 은 「세어 보니 0」일 때만 쓴다. 이 값들은 보여 주기용이다(감시자의 경고·전환 판단에 쓰지 않는다).
     * 칸의 뜻(감시자 쪽이 읽을 때 보는 곳): services/watchdog_link.design.md 의 「요약에 더한 칸」 표
     * @param {object} out summary 가 만든 요약(여기에 칸을 더한다) @param {number} now ms @param {object} c requestCounts()
     * [연계] ← summary / → warning_source · collect_fail_alert · bulletin_watch · push_roll · push_open_log · admin_todo · disk_usage · slow_request_log · server_vitals · client_error_log
     */
    function addExtra(out, now, c) {
        const put = (name, fn) => { try { out[name] = fn(); } catch (e) { out[name] = null; console.warn(`[WatchdogLink] 요약 칸 ${name} 을(를) 못 만듦 — null 로 보낸다:`, (e && e.message) || e); } };
        out.err = Number.isFinite(c.err) ? c.err : null;
        out.cut = Number.isFinite(c.cut) ? c.cut : null;
        // 가-1 특보 자료가 마지막으로 들어온 때 — 출처마다. 서버가 막 떠서 아직 성공 보고가 없으면 null(모름)
        put('warn', () => {
            const ok = src.okAt() || {};
            let lists = null; try { lists = Number(src.listsOkMs()) || null; } catch (e) { lists = null; }
            return { source: src.warnSource(), mmisOkAt: Number(ok.warnings) || null, bulletinOkAt: lists };
        });
        // 가-2 특보 알림 발송 출석부(보내는 중 · 대기 · 버림 · 점검 모드 · 다시 시작으로 끊긴 발송)
        put('roll', () => src.roll());
        // 4-10 · 가-2 발송마다 걸린 초와 누른 휴대폰 수 — 이미 있는 pushes 칸의 줄에 더한다(있는 칸은 그대로)
        if (Array.isArray(out.pushes)) {
            for (const p of out.pushes) {
                const h = p._h;
                delete p._h;
                p.secs = null; p.opened = null; p.openedAnon = null;
                if (!h || !/^\d{13,16}$/.test(String(h.sid || ''))) continue;   // 발송 번호가 없는 줄(2026-12-14 전 · 관리자 시험) — 걸린 시간·누름 수를 모른다
                p.secs = Math.max(0, Math.round((Number(h.id) - Number(h.sid)) / 1000));   // id = 다 보낸 때 · sid = 보내기 직전(1초 안쪽 무작위가 더해져 있어 ±1초)
                try { const op = src.opens(h.sid); if (op) { p.opened = Object.keys(op.d || {}).length; p.openedAnon = Number(op.anon) || 0; } } catch (e) { p.opened = null; p.openedAnon = null; }
            }
        }
        // 마-1 · 4-23 처리할 것(문의 답장 · 정하실 것 · 통보문 확인 · 댓글 신고 · 법령 검토 숫자)
        put('todo', () => src.todo());
        // 4-11 옛 버전 앱을 쓰는 휴대폰(30분에 한 번 셈)
        put('apps', () => src.apps());
        // 4-2 저장 공간 %(statfs 한 번 — 폴더는 훑지 않는다). 「며칠 뒤 80%」 어림은 하지 않는다
        put('disk', () => { const d = src.disk() || {}; return d.disk ? { pct: d.disk.pct, at: now } : null; });
        // 4-2 지금 끊겨 있는 자료와 언제부터(수집 실패 알림이 세는 항목 — 연속 실패 중인 것만)
        put('gaps', () => Object.entries(src.gaps() || {}).filter(([, v]) => v && v.streak > 0)
            .map(([id, v]) => ({ id, name: String(src.gapName(id) || id).slice(0, 40), since: Date.parse(v.since) || null, reason: v.reason || null, notified: !!v.notified })));
        // 4-1 · 4-6 · 4-7 시간마다: 요청(실패·그만둠·느렸던 기능 3) + 서버 속 사정(일이 밀린 정도·기억 공간·CPU 바쁨·빼앗긴 시간)
        put('hours', () => {
            const h = {}, r = src.hourly() || {};
            let v = {}; try { v = (src.vitals() || {}).hours || {}; } catch (e) { v = {}; }
            for (const k of new Set([...Object.keys(r), ...Object.keys(v)])) h[k] = { ...(r[k] || {}), ...(v[k] || {}) };
            return h;
        });
        // [2026-12-20] 1분마다: 요청 수 · 3초 넘은 요청 · 실패 · 끊김 · 그 1분에 가장 오래 걸린 요청 + 일이 밀린 정도(최근 3시간).
        //   from = 이때부터는 센 값이 다 있다(서버가 뜬 때와 3시간 전 가운데 늦은 쪽) — 칸이 없는 분은 그 뒤라면 「요청 0건」, 그 앞이면 「모름」이다
        put('minutes', () => {
            const rows = {}, r = src.minutely() || {}, keep = require('./slow_request_log').KEEP_MINUTES;
            let v = {}; try { v = (src.vitals() || {}).minutes || {}; } catch (e) { v = {}; }
            for (const k of new Set([...Object.keys(r), ...Object.keys(v)])) rows[k] = { ...(r[k] || {}), ...(v[k] || {}) };
            const boot = Date.parse(c.since);
            return { from: Math.max(Number.isFinite(boot) ? boot : now, now - keep * 60000), rows };
        });
        // 4-9 지난번에 정상으로 꺼졌나 갑자기 꺼졌나 + 최근 켜진 시각들
        put('boot', () => (src.vitals() || {}).boot || null);
        // 4-5 사용자 휴대폰의 화면 오류(시간마다 건수 · 휴대폰 수 · 많이 난 버전) — 판단에는 쓰지 않는다
        put('screenErrors', () => src.screenErrors());
    }

    return { verify, summary };
}

module.exports = { createLink, message, MAX_SKEW_MS, REFETCH_MS };
