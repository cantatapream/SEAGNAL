/**
 * ============================================================================
 * 파일명: local_server/services/client_error_log.js
 * 역할  : 사용자 휴대폰 화면에서 난 오류(자바스크립트 오류)를 시간마다 센다 — 「새 버전 뒤 화면이 깨졌는데 아무도 모른다」를 막으려고.
 *         서버 바깥 감시자(watchdog/)가 10분마다 요약에 실어 받아 가 관리자 앱 분석 화면에 「화면 오류 12건 · 휴대폰 5대 · 대부분 1.3.0」으로 보인다.
 *         ★보여 주기용이다 — 판단(경고·전환)에는 쓰지 않는다. 로그인 없는 창구라 누가 지어낸 값으로 부풀릴 수 있기 때문이다.
 *
 *         [관리자 앱 4-5 · 가-8 — 사용자 「만들어 권고대로」(2026-12-16). 지시: 「아주 작게, 같은 오류는 묶어서, 크기·횟수 제한」]
 *         · 메모리에만 둔다(최근 26시간). 파일에 쓰지 않는다 — 감시자가 10분마다 받아 저장한다.
 *         · 한 건에서 받는 것: 오류 글(120자) · 파일 이름(주소·쿼리 없이 이름만) · 줄 번호 · 기기 번호 · 폰 종류. IP 는 세기에만 쓰고 남기지 않는다.
 *         · 막는 것: 한 곳(IP)에서 한 시간 30건 넘으면 버림 · 서버 전체 한 시간 600건 넘으면 버림(버린 수는 over 로 센다) ·
 *           한 시간 칸에 오류 종류 20가지 · 휴대폰 300대 · 버전 10가지까지만 따로 세고 나머지는 「기타」로.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/device_activity.js peek(기기 번호로 앱 버전 찾기 — 휴대폰이 보내는 값을 믿지 않으려고)
 *  - 서버 API      : routes/screen_error.js 의 POST /api/screen-error 가 record() 를 부른다
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : routes/screen_error.js · services/watchdog_link.js(view) · scripts/test_watchdog_server_values.js
 *  - 보내는 쪽     : client/js/error-report/screen_error_report.js
 * [로드 순서] 서버 코드(require 로 로드) — index2.html 과 무관.
 * ============================================================================
 */
'use strict';

const KEEP_HOURS = 26, PER_IP_HOUR = 30, ALL_HOUR = 600, MAX_SIGS = 20, MAX_PHONES = 300, MAX_VERS = 10;

/** 한국 시각 한 시간 칸 열쇠. 예: hourKey(Date.UTC(2026,11,15,16,5)) → '2026-12-16T01' @param {number} ms @returns {string} */
function hourKey(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 13); }

/**
 * 받은 값 한 건을 다듬는다 — 꼴이 아니면 null.
 * 예: clean({ m: 'TypeError: x is undefined', f: 'https://a/js/app.js?v=3', l: 12 }) → { m: 'TypeError: x is undefined', f: 'app.js', l: 12, d: '', k: '' }
 * @param {object} b 요청 본문 @returns {{m:string, f:string, l:number, d:string, k:string}|null}
 * [연계] ← createLog.record
 */
function clean(b) {
    if (!b || typeof b !== 'object') return null;
    const m = String(b.m || '').replace(/https?:\/\/\S+/g, '<주소>').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!m) return null;
    const f = String(b.f || '').split(/[?#]/)[0].split('/').pop().replace(/[^\w.\-]/g, '').slice(0, 60);
    const l = Math.max(0, Math.min(1e7, Math.floor(Number(b.l) || 0)));
    const d = /^dev_[\w-]{4,80}$/.test(String(b.d || '')) ? String(b.d) : '';
    const k = ['android', 'ios', 'web'].includes(b.k) ? b.k : '';
    return { m, f, l, d, k };
}

/**
 * 오류 세는 것 하나를 만든다(검사가 가짜 시계·가짜 버전 찾기를 넣을 수 있게 함수로 감쌌다).
 * 예: const L = createLog(); L.record({ m: 'TypeError …', f: 'app.js', l: 3, d: 'dev_1', k: 'android' }, '1.2.3.4') → 'ok'
 * @param {object} [o] { clock, verOf } — 검사용 주입. verOf(기기 번호) → 앱 버전 글자 또는 ''
 * @returns {{record:Function, view:Function}}
 * [연계] ← 아래 기본 인스턴스 · scripts/test_watchdog_server_values.js
 */
function createLog(o = {}) {
    const clock = o.clock || Date.now;
    const verOf = o.verOf || ((d) => { try { const p = require('./device_activity').peek(d); return (p && p.ver) || ''; } catch (e) { return ''; } });
    const hours = new Map();   // 열쇠 → { n, over, phones:Set, sigs:{sig:n}, vers:{ver:n}, kinds:{kind:n} }
    let ipHour = '', perIp = new Map();

    /** 그 시간 칸(없으면 만든다). [연계] ← record */
    function bucket(k) {
        let h = hours.get(k);
        if (!h) { h = { n: 0, over: 0, phones: new Set(), sigs: {}, vers: {}, kinds: {} }; hours.set(k, h); while (hours.size > KEEP_HOURS) hours.delete(hours.keys().next().value); }
        return h;
    }
    const bumpIn = (obj, key, cap) => { const name = Object.prototype.hasOwnProperty.call(obj, key) || Object.keys(obj).length < cap ? key : '기타'; obj[name] = (obj[name] || 0) + 1; };

    /**
     * 오류 한 건을 센다. 던지지 않는다.
     * 예: record({ m:'TypeError: a', f:'app.js', l:9, d:'dev_1', k:'android' }, '1.2.3.4') → 'ok' · 같은 IP 31번째 → 'limit' · 꼴이 아님 → 'bad'
     * @param {object} body 요청 본문 { m 오류 글, f 파일, l 줄, d 기기 번호, k 폰 종류 } @param {string} ip 횟수 제한에만 쓴다(남기지 않는다)
     * @returns {'ok'|'bad'|'limit'}
     * [연계] ← routes/screen_error.js
     */
    function record(body, ip) {
        const e = clean(body);
        if (!e) return 'bad';
        const now = clock(), k = hourKey(now), h = bucket(k);
        if (ipHour !== k) { ipHour = k; perIp = new Map(); }
        const ipKey = String(ip || '?').slice(0, 64), used = perIp.get(ipKey) || 0;
        if (used >= PER_IP_HOUR || h.n >= ALL_HOUR) { h.over++; return 'limit'; }
        if (perIp.size < 5000 || perIp.has(ipKey)) perIp.set(ipKey, used + 1);   // IP 표가 끝없이 자라지 않게(한 시간 5천 곳까지)
        h.n++;
        if (e.d && h.phones.size < MAX_PHONES) h.phones.add(e.d);
        bumpIn(h.sigs, e.m + (e.f ? ' @' + e.f + ':' + e.l : ''), MAX_SIGS);
        bumpIn(h.vers, (e.d && verOf(e.d)) || '모름', MAX_VERS);
        if (e.k) bumpIn(h.kinds, e.k, 3);
        return 'ok';
    }

    /**
     * 감시자에게 줄 시간 칸들. 칸이 없는 시간은 「오류 0건」이 아니라 「센 기록 없음」(서버가 뜨기 전 등) — 받는 쪽은 요약의 since 로 가른다.
     * 예: view() → { '2026-12-16T13': { n: 12, over: 0, phones: 5, topVer: '1.3.0', vers: { '1.3.0': 10, '모름': 2 }, kinds: { android: 11, web: 1 }, top: [{ m: "TypeError … @app.js:12", n: 9 }] } }
     * @returns {object} [연계] ← services/watchdog_link.js summary
     */
    function view() {
        const out = {};
        for (const [k, h] of hours) {
            const vers = { ...h.vers }, topVer = Object.entries(vers).sort((a, b) => b[1] - a[1])[0];
            out[k] = { n: h.n, over: h.over, phones: h.phones.size, topVer: topVer ? topVer[0] : null, vers, kinds: { ...h.kinds },
                top: Object.entries(h.sigs).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([m, n]) => ({ m, n })) };
        }
        return out;
    }

    return { record, view };
}

let dflt = null;
const def = () => dflt || (dflt = createLog());

module.exports = { createLog, clean, hourKey, record: (b, ip) => def().record(b, ip), view: () => def().view(), PER_IP_HOUR, ALL_HOUR };
