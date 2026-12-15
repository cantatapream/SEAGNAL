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
 *  - 나를 쓰는 곳  : watchdog/src/core.mjs(notify · pull) · local_server/scripts/test_watchdog_logic.js(서명 검산) · test_watchdog_link.js
 *  - 짝이 되는 코드: local_server/services/watchdog_link.js message(signLink 가 서명하는 글과 글자가 같아야 한다)
 * [로드 순서] ES 모듈(import). 앱(index2.html)과 무관.
 * ============================================================================
 */

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const enc = (o) => b64u(new TextEncoder().encode(JSON.stringify(o)));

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
