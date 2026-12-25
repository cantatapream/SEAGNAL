/**
 * ============================================================================
 * 파일명: local_server/services/watchdog_push.js
 * 역할  : 서버의 관리자 알림(1:1 문의 도착 · 예약 세션 보고 · 수집 실패 등)을 「관리자 앱」으로도 한 번 더 보낸다.
 *         관리자 앱의 알림은 서버 바깥 감시자(watchdog/ — Cloudflare)가 웹 푸시로 띄우므로, 서버는 감시자에게
 *         「이 알림을 띄워 달라」고 부탁한다(POST <감시자 주소>/api/push). 평소 앱으로 가는 Firebase 알림과는 따로 간다 —
 *         이 길이 꺼져 있거나 · 느리거나 · 터져도 Firebase 알림과 알림을 부른 쪽은 그대로다(services/admin_push.js 가 기다리지 않는다).
 *
 *         [사용자 말씀 2026-12-15 — 받아쓴 그대로]
 *           15:32 「그리고 1:1 문의도 왔으면 좋겠어. 1:1 문의도 오고 내가 그 안에서 답장도 할 수 있도록.」
 *           15:34 「… 사용자의 문의가 왔다. 그리고 예약된 세션에서 어떤 답변이 왔다. 어떤 조치가 이루어졌다. 이런 부분이 알림을 통해서 왔으면 좋겠어. 앱으로.」
 *           설계서(watchdog/DESIGN.md 「1:1 문의」): 「문의 푸시를 관리자 앱으로도 보낸다. 서버의 관리자 푸시가 감시자의 알림 길로도 한 번 더 나가게 한다.」
 *
 *         [서로를 확인하는 방법 — 사람이 새 비밀 값을 넣지 않는다 (2단계 services/watchdog_link.js 의 거울상)]
 *         서버가 열쇠 한 쌍(P-256)을 갖고 「언제 · 어느 감시자에게 · 어떤 본문」에 서명해 보낸다. 감시자는 자기 설정의 서버 주소
 *         (wrangler.toml TARGET)의 GET /api/watchdog/pubkey 에서 공개 열쇠를 받아 서명을 확인한다. 나눠 갖는 비밀 값이 없어
 *         Fly·GitHub 금고에 값을 넣는 일(사용자만 할 수 있다)이 필요 없다. 서버를 사칭하려면 서버 주소(우리 Fly 앱)를 빼앗아야 한다.
 *         열쇠는 볼륨 파일(data/watchdog_push_key.json)에 둔다 — 서버가 다시 떠도 같은 열쇠라, 다시 뜬 직후의 첫 알림이
 *         「감시자가 아직 새 열쇠를 모른다」로 버려지는 일이 없다. 파일을 못 쓰면 메모리 열쇠로 계속 가고 그 사실을 status() 에 적는다.
 *         설계·고른 까닭·「대기 중·실패 중 무슨 일이 일어나면」 표: services/watchdog_push.design.md
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : config/server_config.js(DATA_DIR) · data/watchdog_push_key.json(이 파일이 만들고 읽는다 — git·백업에 담지 않는다)
 *  - 서버 API      : 바깥으로 POST <WATCHDOG_URL>/api/push — 머리말 X-Sv-Time(ms) · X-Sv-Sig(서명) · 본문 { title, body, open, group?, urgent? }
 *                    답 { ok: true, devices?: 알린 휴대폰 수 } — devices 는 감시자가 답할 때만(없으면 모름)
 *                    routes/watchdog_link.js 의 GET /api/watchdog/pubkey 가 publicKey() 를 내준다
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : services/admin_push.js sendAdminPush(forward — 관리자 알림의 한 목) · routes/watchdog_link.js(publicKey)
 *                    · services/watchdog_link.js summary(status — 감시자가 10분마다 받아 가 화면에 「넘기기 실패」를 보인다) · scripts/test_watchdog_push.js
 *  - 짝이 되는 코드: watchdog/src/push.mjs verifyPush(서명 확인 — 아래 message 와 글자가 같아야 한다) · watchdog/src/core.mjs fromServer · /api/push
 * [로드 순서] 서버 코드(require 로 로드) — index2.html 과 무관.
 * [켜고 끄기] 환경 값 WATCHDOG_URL(fly.toml [env] — 2단계와 같은 값)이 있으면 켜진다. 없으면(개발 PC · 시험 서버) 아무 데도 보내지 않고 열쇠 파일도 만들지 않는다.
 * ============================================================================
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config/server_config');

const APP_BASE = 'https://seagnal-server.fly.dev';   // 우리 앱 서버 주소(services/admin_push.js BASE_URL · watchdog/wrangler.toml TARGET 과 같다 — 감시자는 이 주소와 자기 주소만 연다)
// ★알림을 눌렀을 때 여는 「관리자 센터 가벼운 입구」(관리자 앱 4단계). 입구 주소가 달라지면 이 한 줄만 고친다.
const ADMIN_ENTRY = APP_BASE + '/admin.html';
// 감시자(core.mjs /api/push)가 자르는 길이와 같다. 미리 잘라 보내지 않으면: 긴 본문(예 1,500자)이 감시자의 본문 한도 4KB 에 걸려 알림이 통째로 거절된다.
const TITLE_MAX = 80, BODY_MAX = 300;
// 감시자의 답을 기다리는 가장 긴 시간. 없으면: 답 없는 감시자에 매달린 요청이 알림마다 하나씩 쌓인다(알림을 부른 쪽은 어차피 기다리지 않는다).
// 10초인 까닭: 감시자가 드물게 서버의 공개 열쇠를 다시 받고(5초까지) 휴대폰에 신호를 보낸 뒤에 답하므로, 그보다 짧으면 「간 알림」을 「못 갔다」고 적는다.
const TIMEOUT_MS = 10000;
const KEY_FILE = path.join(DATA_DIR, 'watchdog_push_key.json');
const WHY = { time: '시각이 5분 넘게 다름', sig: '서명이 안 맞음', nokey: '감시자가 서버의 공개 열쇠를 받지 못함' };

/**
 * 서명할 글을 만든다(감시자의 verifyPush 와 글자 하나까지 같아야 한다). 본문은 통째로 넣지 않고 SHA-256 으로 줄여 넣는다.
 * 본문을 넣는 까닭: 안 넣으면 5분 안에 같은 서명으로 본문만 바꿔 다시 보낼 수 있다. 받는 감시자 주소(aud)를 넣는 까닭: 다른 감시자에게 옮겨 쓸 수 없게.
 * 예: message(1797331200000, 'https://wd.example', '{"title":"t"}') → 'seagnal-server-push\n1797331200000\nPOST\n/api/push\nhttps://wd.example\n<본문 해시 43자>'
 * @param {number} ts ms @param {string} aud 받는 감시자의 주소(origin) @param {string} body 보내는 본문 글자 그대로 @returns {string}
 * [연계] ← createPusher.forward / 짝: watchdog/src/push.mjs verifyPush
 */
function message(ts, aud, body) {
    return `seagnal-server-push\n${ts}\nPOST\n/api/push\n${aud}\n${crypto.createHash('sha256').update(String(body), 'utf8').digest('base64url')}`;
}

/**
 * 관리자 앱 알림을 눌렀을 때 열 주소를 만든다(주소를 만드는 곳은 여기 하나다).
 * 보내는 곳이 주소를 직접 줬으면(data.url) 그 주소 그대로(상대 주소면 우리 앱 서버 주소를 붙인다), 아니면 가벼운 입구 + 화면 열쇠.
 * 예: openUrl({ screen: 'report.chat' }) → 'https://seagnal-server.fly.dev/admin.html?admin=report.chat'
 *     openUrl({ url: '/?tab=weather-alert-section' }) → 'https://seagnal-server.fly.dev/?tab=weather-alert-section' · openUrl({}) → 'https://seagnal-server.fly.dev/admin.html'
 * @param {{url?:string, screen?:string}} [where] url = 보내는 곳이 직접 준 주소 · screen = 화면 열쇠(services/admin_push.js adminAppScreenFor)
 * @returns {string} 절대 주소. 감시자는 우리 앱 서버와 감시자 자신의 주소만 받아들이고 나머지는 버린다(그때는 감시 화면이 열린다)
 * [연계] ← createPusher.forward / → 감시자 public/sw.js 가 눌렀을 때 이 주소를 연다 · 화면 열쇠를 읽는 쪽은 가벼운 입구(client/admin.html)
 */
function openUrl(where) {
    const w = where || {};
    if (w.url) { try { return new URL(String(w.url), APP_BASE).href; } catch (e) { /* 주소 꼴이 아니면 가벼운 입구로 */ } }
    return ADMIN_ENTRY + (w.screen ? '?admin=' + encodeURIComponent(String(w.screen)) : '');
}

/**
 * 서명 열쇠를 파일에서 읽는다. 없으면 새로 만들어 파일에 남긴다(다시 떠도 같은 열쇠를 쓰게).
 * 예: loadOrCreateKey('/data/watchdog_push_key.json') → { privateKey: KeyObject, publicKey: 'BPx…'(87자), stored: 'file' }
 * @param {string} file 열쇠 파일 경로
 * @returns {{privateKey:crypto.KeyObject, publicKey:string, stored:'file'|'memory'}} stored 'memory' = 파일에 남기지 못했다(다시 뜨면 열쇠가 바뀐다)
 * [연계] ← createPusher(첫 사용 때 한 번)
 */
function loadOrCreateKey(file) {
    const fromJwk = (jwk) => {
        if (!jwk || jwk.crv !== 'P-256' || !jwk.d || !jwk.x || !jwk.y) throw new Error('열쇠 꼴이 아님');
        return { privateKey: crypto.createPrivateKey({ key: jwk, format: 'jwk' }), publicKey: Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64url') };
    };
    const read = () => ({ ...fromJwk(JSON.parse(fs.readFileSync(file, 'utf8')).privateJwk), stored: 'file' });
    let broken = false;
    try { return read(); }
    catch (e) { broken = e.code !== 'ENOENT'; if (broken) console.error('[WatchdogPush] 열쇠 파일을 읽지 못해 새로 만든다:', e.message); }
    const jwk = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        // 없던 파일이면 「없을 때만 만들기」(wx) — 같은 순간 다른 프로세스가 먼저 만들었으면 그 열쇠를 읽어 같은 열쇠를 쓴다. 깨진 파일은 덮어쓴다.
        fs.writeFileSync(file, JSON.stringify({ createdAt: new Date().toISOString(), privateJwk: jwk }), { mode: 0o600, flag: broken ? 'w' : 'wx' });
        return { ...fromJwk(jwk), stored: 'file' };
    } catch (e) {
        if (e.code === 'EEXIST') { try { return read(); } catch (e2) { /* 아래 메모리 열쇠로 */ } }
        console.error('[WatchdogPush] 열쇠를 파일에 남기지 못했다 — 메모리 열쇠로 계속한다(다시 뜨면 열쇠가 바뀐다):', e.message);
        return { ...fromJwk(jwk), stored: 'memory' };
    }
}

/**
 * 관리자 앱으로 넘기는 것 하나를 만든다(검사가 가짜 통신·가짜 시계·임시 열쇠 파일을 넣을 수 있게 함수로 감쌌다).
 * 예: const p = createPusher(); await p.forward('💬 관리자와 대화', '홍길동: 안녕하세요', { screen: 'report.chat' }) → { ok: true }
 * @param {object} [o] { url 감시자 주소(없으면 꺼짐), fetcher, clock, keyFile, timeoutMs } — 뒤 넷은 검사용 주입
 * @returns {{forward:Function, publicKey:Function, status:Function}}
 * [연계] ← 아래 기본 인스턴스(def) · scripts/test_watchdog_push.js
 */
function createPusher(o = {}) {
    const url = String(o.url === undefined ? (process.env.WATCHDOG_URL || '') : o.url).replace(/\/+$/, '');
    const fetcher = o.fetcher || ((...a) => fetch(...a)), clock = o.clock || Date.now;
    const keyFile = o.keyFile || KEY_FILE, timeoutMs = o.timeoutMs || TIMEOUT_MS;
    let key = null;
    const st = { ok: 0, fail: 0, lastOk: 0, lastFail: null };   // 서버가 뜬 뒤로 센 값(메모리) — 감시자가 10분마다 받아 간다(status)
    const getKey = () => key || (key = loadOrCreateKey(keyFile));

    /** 내 공개 열쇠(65바이트 점 좌표를 base64url 로 적은 87자). 꺼져 있으면 ''. @returns {string} [연계] ← routes/watchdog_link.js GET /api/watchdog/pubkey */
    function publicKey() { return url ? getKey().publicKey : ''; }

    /**
     * 알림 한 건을 감시자에게 넘긴다. 던지지 않는다 — 실패는 돌려주는 값과 status() 에 까닭과 함께 남는다(조용히 삼키지 않는다).
     * 다시 보내지 않는다: 답을 못 받은 요청이 실제로는 갔을 수 있어, 다시 보내면 같은 알림이 두 번 뜬다. 평소 앱 알림(Firebase)은 따로 가고 있다.
     * 예: await forward('💬 관리자와 대화', '홍길동: 안녕하세요', { screen: 'report.chat' }) → { ok: true }
     *     감시자가 답이 없으면 → { ok: false, why: '감시자가 10초 안에 답하지 않음(받았는지 알 수 없음)' } · 꺼져 있으면 → { ok: false, why: 'off' }
     * @param {string} title 제목(80자까지 보낸다) @param {string} body 본문(300자까지 보낸다)
     * @param {{url?:string, screen?:string, group?:string, urgent?:boolean}} [where] 눌렀을 때 열 곳(openUrl) + 묶음·급함(본문에 그대로 싣는다)
     * @returns {Promise<{ok:boolean, why?:string, devices?:number, unknown?:boolean}>} devices = 감시자가 알린 휴대폰 수(감시자가 답하지 않으면 칸이 없다) · unknown = 시간 초과(받았는지 모름)
     * [연계] ← services/admin_push.js forwardToAdminApp / → message · openUrl · 감시자 POST /api/push(watchdog/src/core.mjs)
     */
    async function forward(title, body, where) {
        if (!url) return { ok: false, why: 'off' };
        const now = clock(), head = String(title || '').slice(0, TITLE_MAX);
        // 실패를 한곳에서 남긴다 — 서버 로그 한 줄 + status() 의 lastFail. 응답이 200 이 아닐 때와 통신이 터졌을 때(catch) 둘 다 여기로 온다
        // (전에는 catch 가 까닭만 적고 로그는 그 아래에서 남겨, 「조용히 삼키는 catch」 검사 test_silent_catch 가 삼키는 것으로 셌다)
        const reportFail = (text) => {
            const why = text.slice(0, 120);
            st.fail++; st.lastFail = { at: clock(), why, title: head.slice(0, 60) };
            console.error(`[WatchdogPush] 관리자 앱으로 넘기지 못함: 「${head}」 — ${why}`);
            return { ok: false, why };
        };
        try {
            // group·urgent = 묶음(문의·클로드·특보·자료와 저장 공간·그 밖)과 급함(services/admin_push.js adminGroupFor) — 관리자 앱이 묶음마다 「울림 / 목록에만」을 고를 때 쓴다(2026-12-16).
            //   모르는 칸은 감시자가 버리므로 옛 감시자에도 그대로 보낼 수 있다. 서명은 본문 전체에 걸리므로 이 칸도 함께 보호된다.
            const w = where || {}, extra = {};
            if (typeof w.group === 'string' && w.group) extra.group = w.group.slice(0, 10);
            if (typeof w.urgent === 'boolean') extra.urgent = w.urgent;
            const text = JSON.stringify({ title: head, body: String(body || '').slice(0, BODY_MAX), open: openUrl(where), ...extra });
            const sig = crypto.sign('sha256', Buffer.from(message(now, new URL(url).origin, text)), { key: getKey().privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
            const r = await fetcher(url + '/api/push', { method: 'POST', body: text, signal: AbortSignal.timeout(timeoutMs),
                headers: { 'Content-Type': 'application/json', 'X-Sv-Time': String(now), 'X-Sv-Sig': sig } });
            if (r.status === 200) {
                st.ok++; st.lastOk = clock();
                // 감시자가 「알림을 띄운 휴대폰 수」(devices)를 답하면 함께 돌려준다 — 0대면 「한 번만 알림」 쪽이 「못 갔다」로 본다(admin_push.sendAdminPushReached).
                //   답하지 않는 감시자(2026-12-16 현재)면 devices 칸이 없다(모름). 답 본문을 못 읽어도 넘기기는 성공이다.
                const j = await Promise.resolve().then(() => r.json()).then((x) => x, () => null);
                return j && Number.isFinite(j.devices) ? { ok: true, devices: j.devices } : { ok: true };
            }
            const err = await Promise.resolve().then(() => r.json()).then((j) => String((j && j.error) || ''), () => '');
            return reportFail(r.status === 403 ? `감시자가 서버의 서명을 확인하지 못함(${WHY[err] || err || '403'})` : `감시자 응답 ${r.status}${err ? ' — ' + err : ''}`);
        } catch (e) {
            const late = !!(e && (e.name === 'TimeoutError' || e.name === 'AbortError'));
            const out = reportFail(late ? `감시자가 ${Math.round(timeoutMs / 1000)}초 안에 답하지 않음(받았는지 알 수 없음)` : '감시자에 닿지 못함 — ' + String((e && e.message) || e));
            // 시간 초과 = 보냈는데 답만 못 받았다 — 감시자는 받았을 수 있다. 「한 번만 알림」 쪽이 이것을 「못 갔다」로 보고 다시 넘기면 같은 알림이 거듭 뜬다(설계: 다시 보내지 않는다).
            return late ? { ...out, unknown: true } : out;
        }
    }

    /**
     * 넘기기가 잘 되고 있는지(서버가 뜬 뒤로 센 값). 감시자가 요약(GET /api/watchdog/summary)에 실어 받아 가 화면에 보인다 —
     * 「서버가 보내려 했는데 못 간 것」은 감시자 쪽에는 흔적이 없으므로 서버가 알려 줘야 보인다.
     * 예: status() → { on: true, key: 'file', ok: 12, fail: 1, lastOk: 1797331200000, lastFail: { at: 1797330000000, why: '감시자 응답 500', title: '💬 관리자와 대화' } }
     * @returns {{on:boolean, key:''|'file'|'memory', ok:number, fail:number, lastOk:number, lastFail:{at:number,why:string,title:string}|null}}
     *          key '' = 아직 한 번도 쓰지 않음 · 'memory' = 열쇠를 파일에 남기지 못함(다시 뜨면 바뀐다)
     * [연계] ← services/watchdog_link.js summary
     */
    function status() { return { on: !!url, key: key ? key.stored : '', ok: st.ok, fail: st.fail, lastOk: st.lastOk, lastFail: st.lastFail && { ...st.lastFail } }; }

    return { forward, publicKey, status };
}

// 운영에서 쓰는 기본 인스턴스 — 처음 쓸 때 만든다(그때 환경 값 WATCHDOG_URL 을 읽는다. 열쇠 파일은 켜져 있을 때만, 첫 알림이나 첫 공개 열쇠 요청 때 만든다)
let dflt = null;
const def = () => dflt || (dflt = createPusher());

module.exports = {
    createPusher, message, openUrl, TITLE_MAX, BODY_MAX, TIMEOUT_MS,
    forward: (title, body, where) => def().forward(title, body, where),
    publicKey: () => def().publicKey(),
    status: () => def().status(),
};
