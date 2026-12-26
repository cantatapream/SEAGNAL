/**
 * ============================================================================
 * 파일명: watchdog/src/push.mjs
 * 역할  : 감시자가 관리자 휴대폰에 알림을 「깨우는 신호」로 보낸다(웹 푸시, 내용 없는 신호).
 *         신호를 받은 휴대폰(public/sw.js)이 감시자에게 "무슨 일이냐"를 되물어 글을 띄운다.
 *         우리 앱 서버·Firebase 를 거치지 않으므로 서버가 멈춰 있어도 간다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : 없음(WebCrypto 만 — Cloudflare Worker 와 Node 22 에 둘 다 있다)
 *  - 서버 API      : 휴대폰 브라우저 회사의 푸시 주소(구독 정보의 endpoint)로 POST
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : watchdog/src/core.mjs(notify · pull · fromServer) · local_server/scripts/test_watchdog_logic.js(서명 검산) · test_watchdog_link.js · test_watchdog_push.js
 *  - 짝이 되는 코드: local_server/services/watchdog_link.js message(signLink 가 서명하는 글과 글자가 같아야 한다)
 *                    · local_server/services/watchdog_push.js message(verifyPush 가 확인하는 글과 글자가 같아야 한다 — 서버가 「알림을 띄워 달라」고 부탁할 때의 서명)
 * [로드 순서] ES 모듈(import). 앱(index2.html)과 무관.
 * ============================================================================
 */

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const enc = (o) => b64u(new TextEncoder().encode(JSON.stringify(o)));
const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/**
 * 알림 서명용 열쇠 한 쌍을 새로 만든다(감시자가 처음 켜질 때 한 번, 저장은 worker 가).
 * 예: (await newKeys()).publicKey → 'BPx…'(87자, 휴대폰이 구독할 때 쓰는 공개 열쇠)
 * @returns {Promise<{publicKey:string, privateJwk:object}>}
 * [연계] ← worker.mjs keys()
 */
export async function newKeys() {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    return { publicKey: b64u(await crypto.subtle.exportKey('raw', pair.publicKey)), privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey) };
}

/**
 * 푸시 회사에 보일 서명 머리말(VAPID)을 만든다 — "이 신호는 이 감시자가 보낸 것"이라는 증명.
 * 예: await vapidHeader('https://fcm.googleapis.com/fcm/send/abc', keys, 'https://x.workers.dev', now) → 'vapid t=eyJ…, k=BPx…'
 * @param {string} endpoint 구독의 푸시 주소 @param {{publicKey:string, privateJwk:object}} keys @param {string} self 감시자 주소(연락처 칸 — 개인 메일을 넣지 않는다) @param {number} now ms
 * @returns {Promise<string>} Authorization 머리말 값
 * [연계] ← send
 */
export async function vapidHeader(endpoint, keys, self, now) {
    const key = await crypto.subtle.importKey('jwk', keys.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const body = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: self })}`;
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(body));
    return `vapid t=${body}.${b64u(sig)}, k=${keys.publicKey}`;
}

/**
 * 우리 앱 서버에 보낼 요청에 「이것은 감시자가 지금 보낸 것」이라는 서명을 만든다(알림 서명과 같은 열쇠를 쓴다).
 * 서버는 감시자 주소의 /api/pubkey 에서 공개 열쇠를 받아 이 서명을 확인한다 — 나눠 갖는 비밀 값이 없다.
 * 예: await signLink(keys, 1797331200000, 'GET', '/api/watchdog/summary') → { 'X-Wd-Time': '1797331200000', 'X-Wd-Sig': 'k3J…'(86자) }
 * @param {{privateJwk:object}} keys @param {number} now ms @param {string} method @param {string} path 쿼리 없는 경로
 * @returns {Promise<object>} 요청에 실을 머리말 둘
 * [연계] ← core.mjs pull / 짝: local_server/services/watchdog_link.js message · verify
 */
export async function signLink(keys, now, method, path) {
    const key = await crypto.subtle.importKey('jwk', keys.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`seagnal-watchdog-link\n${now}\n${method}\n${path}`));
    return { 'X-Wd-Time': String(now), 'X-Wd-Sig': b64u(sig) };
}

/**
 * 우리 앱 서버의 공개 열쇠(65바이트 점 좌표를 base64url 로 적은 87자)를 확인용 열쇠로 바꾼다. 꼴이 아니면 던진다.
 * 예: await serverKey('BPx…') → CryptoKey · await serverKey('not-a-key') → 던짐
 * @param {string} pub @returns {Promise<CryptoKey>}
 * [연계] ← verifyPush · core.mjs loadServerKey(받아 온 값이 열쇠 꼴인지 — 아니면 갖고 있던 열쇠를 버리지 않으려고)
 */
export async function serverKey(pub) {
    return crypto.subtle.importKey('raw', unb64u(pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
}

/**
 * 우리 앱 서버가 「이 알림을 관리자 앱에 띄워 달라」고 보낸 요청의 서명을 확인한다(signLink 의 거울상 — 이번에는 서버가 서명하고 감시자가 확인한다).
 * 서명한 글에는 시각 · 방식 · 경로 · 받는 감시자 주소 · 본문(SHA-256)이 들어 있다 — 본문이 없으면 5분 안에 같은 서명으로 본문만 바꿔 다시 보낼 수 있고,
 * 받는 주소가 없으면 한 감시자가 받은 요청을 다른 감시자에게 옮겨 쓸 수 있다.
 * 예: await verifyPush('BPx…', '1797331200000', 'k3J…'(86자), 'https://x.workers.dev', '{"title":"💬 관리자와 대화"}') → true
 * @param {string} pub 서버의 공개 열쇠 @param {string} ts 머리말 X-Sv-Time(ms) @param {string} sig 머리말 X-Sv-Sig(base64url, 64바이트)
 * @param {string} aud 내 주소(origin) @param {string} body 받은 본문 글자 그대로
 * @returns {Promise<boolean>} 열쇠·서명의 꼴이 아니어도 던지지 않고 false
 * [연계] ← core.mjs fromServer / 짝: local_server/services/watchdog_push.js message · forward
 */
export async function verifyPush(pub, ts, sig, aud, body) {
    try {
        const te = new TextEncoder(), hash = b64u(await crypto.subtle.digest('SHA-256', te.encode(body)));
        return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await serverKey(pub), unb64u(sig), te.encode(`seagnal-server-push\n${ts}\nPOST\n/api/push\n${aud}\n${hash}`));
    } catch (e) { return false; }
}

/**
 * 구독 하나에 깨우는 신호를 보낸다.
 * 예: await send({endpoint:'https://fcm…'}, keys, self, now) → { ok:true, status:201 } · 구독이 사라졌으면 { ok:false, gone:true }
 * @param {{endpoint:string}} sub @param {object} keys @param {string} self @param {number} now @param {Function} [fetcher] 검사용 주입
 * @returns {Promise<{ok:boolean,status:number,gone:boolean}>}
 * [연계] ← worker.mjs notify — gone 이면 그 구독을 지운다
 */
export async function send(sub, keys, self, now, fetcher = fetch) {
    try {
        const r = await fetcher(sub.endpoint, { method: 'POST', signal: AbortSignal.timeout(10000),   // 없으면 답 없는 푸시 회사 하나가 감시자의 줄(exclusive)을 통째로 멈춰 올리기까지 막힌다
            headers: { Authorization: await vapidHeader(sub.endpoint, keys, self, now), TTL: '1800', Urgency: 'high', 'Content-Length': '0' } });
        return { ok: r.status >= 200 && r.status < 300, status: r.status, gone: r.status === 404 || r.status === 410 };
    } catch (e) { return { ok: false, status: 0, gone: false }; }
}
