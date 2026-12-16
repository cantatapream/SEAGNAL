/**
 * ============================================================================
 * 파일명: local_server/services/admin_todo.js
 * 역할  : 관리자 앱(서버 바깥 감시자)의 「처리할 것」 숫자와 「옛 버전 앱을 쓰는 휴대폰 수」를 센다.
 *         문의 답장 대기 · 정하실 것(클로드) · 통보문 확인 · 댓글 신고 · 법령 검토 — 다섯 가지 모두 서버가 이미 아는 값을 읽기만 한다.
 *         감시자가 10분마다 요약(GET /api/watchdog/summary)으로 받아 가 홈 「처리할 것」 한 줄과 관리 탭 숫자, 브리핑 한 줄에 쓴다.
 *         ★0 과 모름을 섞지 않는다 — 어느 하나를 세다 실패하면 그 칸만 null 이다(나머지는 그대로 센다).
 *
 *         [관리자 앱 마-1 · 4-23 · 4-11 — 사용자 「만들어 권고대로」(2026-12-16)]
 *         · 법령 검토는 관리 탭 숫자로만 쓴다(정해 주실 것 5번 「제 권고」). 검토 목록 파일을 풀어야 하므로 30분에 한 번만 다시 센다.
 *         · 옛 버전 휴대폰 수는 한 주 브리핑에 한 줄로 쓴다 — 기기 기록 전부를 훑으므로 30분에 한 번만 다시 센다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : routes/admin_chat.js waitingReplies · services/claude_relay.js forDefault()._state(정하실 것)
 *                    · services/bulletin_admin_decide.js items(「결정 대기」) · routes/comment_report.js getCommentReports
 *                    · routes/legal.js pendingReviewCount · services/device_activity.js getSeenSnapshot · services/app_version_store.js read
 *  - 서버 API      : 없음(services/watchdog_link.js summary 가 부른다)
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : services/watchdog_link.js · scripts/test_watchdog_server_values.js
 * [로드 순서] 서버 코드(require 로 로드) — index2.html 과 무관. 읽는 모듈은 쓸 때 require 한다(검사가 가짜를 넣을 수 있게, 그리고 순환을 피하려고).
 * ============================================================================
 */
'use strict';

const SLOW_EVERY_MS = 30 * 60000;   // 무거운 셈(법령 검토 · 옛 버전)은 이 간격에 한 번만 — 감시자는 10분마다 묻는다
const RECENT_DAYS = 7;              // 옛 버전 셈은 최근 7일 안에 들어온 앱(안드로이드·iOS)만

/**
 * 버전 글자 둘을 견준다. 예: older('1.2.9', '1.3.0') → true · older('1.3.0', '1.3.0') → false · older('', '1.3.0') → null(모름)
 * @param {string} a 휴대폰의 버전 @param {string} b 최신 버전 @returns {boolean|null}
 * [연계] ← appVersions
 */
function older(a, b) {
    const p = (v) => (/^\d+(\.\d+)*$/.test(String(v || '')) ? String(v).split('.').map(Number) : null);
    const x = p(a), y = p(b);
    if (!x || !y) return null;
    for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d < 0; }
    return false;
}

/**
 * 「YYYY.MM.DD HH:mm」(한국 시각 — 댓글 신고의 createdAt 꼴)을 ms 로. 예: kstDotMs('2026.12.16 08:12') → 1797380720000 · 꼴이 아니면 null
 * @param {string} s @returns {number|null} [연계] ← counts
 */
function kstDotMs(s) {
    const m = /^(\d{4})\.(\d{2})\.(\d{2}) (\d{2}):(\d{2})/.exec(String(s || ''));
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5]) : null;
}

/**
 * 세는 것 하나를 만든다(검사가 가짜 자료와 시계를 넣을 수 있게 함수로 감쌌다).
 * 예: createTodo().counts() → { chat: { n: 2, oldest: 1797380720000 }, claude: { n: 1, oldest: … }, bulletin: { n: 0, oldest: null }, reports: { n: 0, oldest: null }, legal: 14 }
 * @param {object} [o] { chat, claude, bulletin, reports, legal, seen, latest, clock } — 전부 검사용 주입(없으면 서버의 그 모듈)
 * @returns {{counts:Function, appVersions:Function}}
 * [연계] ← 아래 기본 인스턴스 · scripts/test_watchdog_server_values.js
 */
function createTodo(o = {}) {
    const clock = o.clock || Date.now;
    const src = {
        chat: o.chat || (() => require('../routes/admin_chat').waitingReplies()),
        claude: o.claude || (() => require('./claude_relay').forDefault()._state().decisions),
        bulletin: o.bulletin || (() => require('./bulletin_admin_decide').items()),
        // 댓글 신고 파일을 직접 읽는다(routes/comment_report.js 와 같은 파일) — 그쪽 읽기 함수는 깨진 파일도 빈 목록으로 돌려줘 「0건」과 「모름」이 섞인다.
        //   파일 없음 = 신고 0건 · 못 읽음(깨짐) = 던져서 이 칸만 null(모름)
        reports: o.reports || (() => { const f = require('path').join(require('../config/server_config').DATA_DIR, 'comment_reports.json'); let t; try { t = require('fs').readFileSync(f, 'utf8'); } catch (e) { if (e && e.code === 'ENOENT') return []; throw e; } return JSON.parse(t || '[]'); }),
        legal: o.legal || (() => require('../routes/legal').pendingReviewCount()),
        seen: o.seen || (() => require('./device_activity').getSeenSnapshot()),
        latest: o.latest || (() => (require('./app_version_store').read() || {}).latestVersion),
    };
    let legalCache = null, legalAt = 0, verCache = null, verAt = 0;
    const toMs = (t) => (typeof t === 'number' ? t : Date.parse(t)) || null;
    const minMs = (arr) => { const v = arr.map(toMs).filter(Number.isFinite); return v.length ? Math.min(...v) : null; };
    /** 한 가지를 센다 — 터지면 그 칸만 null(모름)로 두고 로그 한 줄. [연계] ← counts */
    const safe = (name, fn) => { try { return fn(); } catch (e) { console.warn(`[admin_todo] ${name} 을(를) 세지 못함 — 그 칸은 모름(null):`, e && e.message); return null; } };

    /**
     * 처리할 것 다섯 가지. 「가장 오래된 것」(oldest)은 ms. 없으면 null.
     * 예: counts() → { chat: { n: 2, oldest: 1797380720000 }, claude: { n: 1, oldest: 1797370000000 }, bulletin: { n: 0, oldest: null }, reports: { n: 1, oldest: … }, legal: 14 }
     * @returns {{chat:object|null, claude:object|null, bulletin:object|null, reports:object|null, legal:number|null}} legal 은 숫자만(관리 탭 숫자로만 쓴다)
     * [연계] ← services/watchdog_link.js summary
     */
    function counts() {
        const now = clock();
        const out = {
            chat: safe('문의 답장 대기', () => { const r = src.chat(); return { n: Number(r.n) || 0, oldest: toMs(r.oldest) }; }),
            claude: safe('정하실 것', () => { const d = (src.claude() || []).filter((x) => x && !x.answer && !x.handledAt); return { n: d.length, oldest: minMs(d.map((x) => x.at)) }; }),
            bulletin: safe('통보문 확인', () => { const d = (src.bulletin() || []).filter((x) => x && x.state === '결정 대기'); return { n: d.length, oldest: minMs(d.map((x) => x.inMs)) }; }),
            reports: safe('댓글 신고', () => { const d = (src.reports() || []).filter((x) => x && x.status === 'pending'); const t = d.map((x) => kstDotMs(x.createdAt)).filter(Number.isFinite); return { n: d.length, oldest: t.length ? Math.min(...t) : null }; }),
            legal: null,
        };
        if (!legalAt || now - legalAt >= SLOW_EVERY_MS) { legalCache = safe('법령 검토', () => Number(src.legal()) || 0); legalAt = now; }
        out.legal = legalCache;
        return out;
    }

    /**
     * 최근 7일 안에 들어온 앱 휴대폰(안드로이드·iOS) 가운데 최신 버전보다 낮은 것의 수. 30분에 한 번만 다시 센다.
     * 예: appVersions() → { latest: '1.3.1', total: 812, old: 57, unknown: 3, at: 1797380000000 } · 최신 버전을 모르면 null
     * @returns {{latest:string, total:number, old:number, unknown:number, at:number}|null} unknown = 버전을 알 수 없는 휴대폰(옛 앱은 버전을 안 보낸다) — old 에 넣지 않는다
     * [연계] ← services/watchdog_link.js summary
     */
    function appVersions() {
        const now = clock();
        if (verAt && now - verAt < SLOW_EVERY_MS) return verCache && { ...verCache };
        verAt = now;
        verCache = safe('옛 버전 앱', () => {
            const latest = String(src.latest() || '');
            if (!latest) return null;
            const since = new Date(now + 9 * 3600000 - RECENT_DAYS * 86400000).toISOString().slice(0, 10);
            let total = 0, old = 0, unknown = 0;
            for (const r of Object.values(src.seen() || {})) {
                if (!r || (r.kind !== 'android' && r.kind !== 'ios') || r.admin === true || !(String(r.last || '') >= since)) continue;
                total++;
                const o2 = older(r.ver, latest);
                if (o2 === null) unknown++; else if (o2) old++;
            }
            return { latest, total, old, unknown, at: now };
        });
        return verCache && { ...verCache };
    }

    return { counts, appVersions };
}

let dflt = null;
const def = () => dflt || (dflt = createTodo());

module.exports = { createTodo, older, kstDotMs, counts: () => def().counts(), appVersions: () => def().appVersions() };
