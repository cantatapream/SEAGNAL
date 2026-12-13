/**
 * ============================================================================
 * 파일명: local_server/services/push_self_test.js
 * 역할  : 「테스트 알림 받아 보기」 — 사용자가 **자기 휴대폰 한 대에만** 정해진 시험 알림 한 통을 받아 본다.
 *         튜토리얼 ② 특보 알림 단계(R1~R4)에서 「알림이 실제로 오는지」 확인하는 데 쓴다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : config/server_config.js(FILES.SUBSCRIPTIONS — 구독자 명단, 읽기만 한다)
 *                    · routes/push.js 의 _sendFcmPart · _sendWebPushPart · getWebPush · _maskTok (실제 특보 발송과 같은 함수 — 부르는 쪽이 넣어 준다)
 *  - 서버 API      : 없음 (routes/push_self_test.js 의 POST /api/push/self-test 가 이 모듈을 부른다)
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : routes/push_self_test.js · scripts/test_push_self_test.js
 *  - 받는 쪽       : 설치 앱(FCM — capacitor-plugins.js) · 아이폰·아이패드 홈 화면 앱(웹 푸시 — client/sw.js)
 * [로드 순서] 해당 없음(서버 모듈)
 * ============================================================================
 * [왜 있나 — 사용자 확정 2026-12-13]
 *   튜토리얼 시안 ⑥ R1~R4(알림 허용 → 테스트 알림). 사용자 원문: 「ㄴ까지 하자」(= 사용자용 테스트 알림까지 만든 뒤 함께 연다).
 *   종전에는 「이 휴대폰에만 보내기」가 관리자 전용(services/push_device_test.js · /api/admin/push-test-device)뿐이었다.
 * [지키는 것 — 관리자용과 다른 점]
 *   ① 받는 곳은 **구독자 명단에 이미 있는 기기 한 대**뿐이다 — 명단에 없는 주소로는 보내지 않는다(남의 앱 주소로 우리 서버를 쓰는 길을 막는다).
 *   ② 글은 **서버가 정한 문구 하나**뿐이다 — 요청이 제목·내용을 정할 수 없다(아무 글이나 보내는 도구가 되지 않게).
 *   ③ 같은 기기에는 **10분에 5번까지**만 — 없으면: 주소가 새어 나갔을 때 반복 요청으로 그 휴대폰을 끝없이 울리고 발송 한도를 쓴다.
 *      5번인 까닭: 화면의 [한 번 더 보내기]·[다시 보내 보기]를 몇 번 눌러 보는 정도는 막지 않으려고.
 *   ④ 웹 구독은 명단에 저장된 주소·열쇠로만 보낸다(요청이 보낸 열쇠는 쓰지 않는다). 아이폰·아이패드 홈 화면 앱(platform 'ios-pwa') 줄만.
 *   ⑤ 「푸시 알림 받기」를 끈 기기(options.master === false)에는 보내지 않는다 — 실제 특보가 안 가는 기기에서 「잘 온다」고 확인시키면 틀린 안심이다.
 * [받는 쪽 모양] 설치 앱은 알림 채널을 지정하지 않는다(실제 특보·「직접 발송」과 같은 기본 채널).
 *   data.type 'self_test' — 앱이 이 값으로 따로 하는 일은 없다. 누르면 앱이 앞으로 올 뿐(url 을 넣지 않는다 — 튜토리얼 화면을 새로 고치지 않게).
 */
'use strict';

const fs = require('fs');

const TITLE = '테스트 알림입니다';
const BODY = '이 알림이 보이면 특보 알림도 이렇게 도착합니다.';
const WINDOW_MS = 10 * 60 * 1000;   // ③ 횟수를 세는 창 — 10분
const MAX_PER_WINDOW = 5;           // ③ 그 창 안에서 한 기기가 받을 수 있는 횟수
const MAX_TOKEN = 4096;
const MAX_ENDPOINT = 2048;

/**
 * 요청 본문을 확인한다 — 설치 앱이면 token, 홈 화면 앱이면 endpoint 둘 중 **하나만**.
 * 예: validate({token:' abc '}) → {ok:true, kind:'fcm', id:'abc'}
 *     validate({endpoint:'https://web.push.apple.com/…'}) → {ok:true, kind:'web', id:'https://…'}
 *     validate({token:'a', endpoint:'https://…'}) → {ok:false, code:'bad_request'}
 * @param {object} body - {token?:string, endpoint?:string}
 * @returns {{ok:boolean, kind?:'fcm'|'web', id?:string, code?:string, error?:string}}
 * [연계] ← routes/push_self_test.js — 틀리면 아무것도 보내지 않고 400
 */
function validate(body) {
    const b = body || {};
    const hasTok = b.token !== undefined && b.token !== null;
    const hasEp = b.endpoint !== undefined && b.endpoint !== null;
    const bad = (error) => ({ ok: false, code: 'bad_request', error });
    if (hasTok === hasEp) return bad('token 과 endpoint 중 하나만 보내 주세요.');
    if (hasTok) {
        if (typeof b.token !== 'string' || !b.token.trim()) return bad('token 이 비어 있습니다.');
        if (b.token.length > MAX_TOKEN) return bad('token 이 너무 깁니다.');
        return { ok: true, kind: 'fcm', id: b.token.trim() };
    }
    if (typeof b.endpoint !== 'string' || !/^https:\/\//.test(b.endpoint)) return bad('endpoint 는 https 주소여야 합니다.');
    if (b.endpoint.length > MAX_ENDPOINT) return bad('endpoint 가 너무 깁니다.');
    return { ok: true, kind: 'web', id: b.endpoint };
}

/**
 * 구독자 명단에서 그 기기 줄을 찾는다(①④⑤).
 * 예: findSubscriber([{type:'fcm',token:'t1'}], {kind:'fcm',id:'t1'}) → {ok:true, sub:{…}}
 *     명단에 없음 → {ok:false, code:'not_registered'} · 「푸시 알림 받기」 끔 → {ok:false, code:'push_off'}
 * @param {Array<object>} subs - 구독자 명단(subscriptions.json)
 * @param {{kind:string, id:string}} v - validate() 결과
 * @returns {{ok:boolean, sub?:object, code?:string}}
 * [연계] ← handle
 */
function findSubscriber(subs, v) {
    if (!Array.isArray(subs)) return { ok: false, code: 'not_registered' };
    const sub = subs.find((s) => {
        if (!s) return false;
        if (v.kind === 'fcm') return s.type === 'fcm' && s.token === v.id;
        return s.type !== 'fcm' && s.platform === 'ios-pwa' && s.subscription && s.subscription.endpoint === v.id;
    });
    if (!sub) return { ok: false, code: 'not_registered' };
    if (sub.options && sub.options.master === false) return { ok: false, code: 'push_off' };
    return { ok: true, sub };
}

/**
 * 기기마다 「10분에 5번」을 센다(③). 서버 메모리에만 둔다 — 서버가 다시 켜지면 처음부터 센다(시험 알림이라 그 정도는 괜찮다).
 * 예: const lim = makeLimiter(); lim.take('t1', 0) → {ok:true} … 여섯 번째 → {ok:false, retryAfterSec:600}
 * @param {{windowMs?:number, max?:number}} [o]
 * @returns {{take:function(string, number):{ok:boolean, retryAfterSec?:number}, size:function():number}}
 * [연계] ← routes/push_self_test.js(서버에 하나) · 시험
 */
function makeLimiter(o) {
    const windowMs = (o && o.windowMs) || WINDOW_MS;
    const max = (o && o.max) || MAX_PER_WINDOW;
    const hits = new Map();     // 기기 → [보낸 시각…]
    return {
        take(key, now) {
            // 창 밖으로 나간 기록은 지운다 — 다른 기기 기록도 이때 함께 치워 메모리가 늘지 않게 한다
            for (const [k, arr] of hits) {
                const keep = arr.filter((t) => now - t < windowMs);
                if (keep.length) hits.set(k, keep); else hits.delete(k);
            }
            const arr = hits.get(key) || [];
            if (arr.length >= max) return { ok: false, retryAfterSec: Math.max(1, Math.ceil((arr[0] + windowMs - now) / 1000)) };
            arr.push(now);
            hits.set(key, arr);
            return { ok: true };
        },
        size() { return hits.size; },
    };
}

/**
 * 설치 앱에 보낼 메시지(firebase-admin send 에 넣는 꼴). 받는 곳은 token 하나뿐이다.
 * 예: buildFcmMessage('t1') → {token:'t1', notification:{title:'테스트 알림입니다', body:'…'}, data:{type:'self_test'}, android:{priority:'high'}, apns:{…}}
 * @param {string} token @returns {object}
 * [연계] ← handle. 꼴의 원본 = routes/push.js 「직접 발송」의 msg(채널 지정 없음 — 시험이 대조한다)
 */
function buildFcmMessage(token) {
    return {
        token,
        notification: { title: TITLE, body: BODY },
        data: { type: 'self_test' },
        android: { priority: 'high' },
        apns: { headers: { 'apns-priority': '10' } },
    };
}

/** 홈 화면 앱(sw.js)에 보낼 내용. 예: buildWebPayload() → '{"title":"테스트 알림입니다","body":"…","type":"self_test"}'  [연계] ← handle */
function buildWebPayload() {
    return JSON.stringify({ title: TITLE, body: BODY, type: 'self_test' });
}

/**
 * 요청 하나를 처리한다 — 확인 → 명단 대조 → 횟수 → 한 통 발송.
 * 예: await handle({token:'t1'}, deps) → {status:200, body:{success:true}}
 *     명단에 없는 token → {status:404, body:{success:false, code:'not_registered', error:'…'}}
 * @param {object} body - 요청 본문
 * @param {{subsFile:string, limiter:object, now?:function():number, getAdmin?:function, sendFcm?:function, getWebPush?:function, sendWeb?:function, mask?:function}} deps
 *        sendFcm(admin, msg, ctx) · sendWeb(webpush, subscription, payload, ctx) 는 routes/push.js 의 _sendFcmPart · _sendWebPushPart(재시도·결과 기록 포함)
 * @returns {Promise<{status:number, body:object}>}
 * [연계] ← routes/push_self_test.js
 */
/**
 * 구독자 명단을 읽는다 — 파일이 바뀌지 않았으면(수정 시각·크기·파일 번호가 같으면) 지난번에 읽은 것을 그대로 쓴다.
 * 없으면: 인증 없는 요청마다 명단 전체를 읽고 해석해, 모르는 token 을 쏟아붓는 요청만으로 서버가 멈칫거린다
 *   (검토 2026-12-13: 2만 줄 명단에서 요청당 약 0.1초 — 이 읽기는 횟수 제한보다 앞이라 제한이 막아 주지 못한다).
 * 명단을 쓰는 쪽(routes/push.js)은 새 파일을 만들어 바꿔 끼우므로(원자적 쓰기) 바뀌면 파일 번호·시각이 달라진다.
 * 예: readSubs('/data/subscriptions.json') → [{type:'fcm', token:…}, …] · 파일 없음 → []
 * @param {string} file @returns {Array|*} 해석한 값(배열이 아닐 수도 있다 — findSubscriber 가 걸러 낸다)
 * @throws 깨진 JSON — handle 이 500 으로 바꾼다
 * [연계] ← handle
 */
let _subsCache = null;
function readSubs(file) {
    if (!fs.existsSync(file)) { _subsCache = null; return []; }
    const st = fs.statSync(file);
    const key = file + '|' + st.mtimeMs + '|' + st.size + '|' + st.ino;
    if (_subsCache && _subsCache.key === key) return _subsCache.subs;
    const subs = JSON.parse(fs.readFileSync(file, 'utf8'));
    _subsCache = { key, subs };
    return subs;
}

async function handle(body, deps) {
    const v = validate(body);
    if (!v.ok) return { status: 400, body: { success: false, code: v.code, error: v.error } };

    let subs = [];
    try {
        subs = readSubs(deps.subsFile);
    } catch (e) {
        console.error('[Push/self-test] 구독자 명단 읽기 실패:', e.message);
        return { status: 500, body: { success: false, code: 'server_error', error: '잠시 뒤에 다시 해 보세요.' } };
    }
    const f = findSubscriber(subs, v);
    if (!f.ok) {
        const error = f.code === 'push_off' ? '앱 설정에서 「푸시 알림 받기」가 꺼져 있어요.' : '이 기기가 아직 알림 받는 기기로 등록되지 않았어요. 잠시 뒤에 다시 해 보세요.';
        return { status: f.code === 'push_off' ? 409 : 404, body: { success: false, code: f.code, error } };
    }

    const now = deps.now ? deps.now() : Date.now();
    const lim = deps.limiter.take(v.kind + ':' + v.id, now);
    if (!lim.ok) {
        return { status: 429, body: { success: false, code: 'too_many', retryAfterSec: lim.retryAfterSec, error: '잠시 뒤에 다시 해 보세요.' } };
    }

    const mask = deps.mask || ((s) => String(s).slice(-8));
    let r = null;
    if (v.kind === 'fcm') {
        const admin = deps.getAdmin && deps.getAdmin();
        if (!admin || !admin.apps || !admin.apps.length) return { status: 503, body: { success: false, code: 'unavailable', error: '지금은 알림을 보낼 수 없어요.' } };
        r = await deps.sendFcm(admin, buildFcmMessage(v.id), { tok: mask(v.id), tid: 'self_test', part: '1/1' });
    } else {
        const webpush = deps.getWebPush && deps.getWebPush();
        if (!webpush) return { status: 503, body: { success: false, code: 'unavailable', error: '지금은 알림을 보낼 수 없어요.' } };
        r = await deps.sendWeb(webpush, f.sub.subscription, buildWebPayload(), { tok: String(v.id).slice(-12), tid: 'self_test', part: '1/1' });
    }
    if (r && r.ok) return { status: 200, body: { success: true } };
    // 죽은 주소여도 여기서는 명단을 고치지 않는다 — 정리는 특보 발송·매일 점검(subscriber_audit)이 같은 기준으로 한다
    return { status: 502, body: { success: false, code: 'send_failed', error: '알림을 보내지 못했어요.' } };
}

module.exports = { validate, findSubscriber, makeLimiter, readSubs, buildFcmMessage, buildWebPayload, handle, TITLE, BODY, WINDOW_MS, MAX_PER_WINDOW };
