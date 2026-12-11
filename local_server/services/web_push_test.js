/**
 * ============================================================================
 * 파일명: local_server/services/web_push_test.js
 * 역할  : 「웹 푸시 관리자 시험」 — 관리자가 브라우저(크롬·삼성 인터넷·아이폰 홈 화면 아이콘·네이버 앱·다음 앱 …)로
 *         구독한 **시험 기기 명단**을 따로 보관하고, 그 명단에만 시험 푸시를 보낸다.
 *         실제 구독자 명단(subscriptions.json)을 읽지도 쓰지도 않는다 — 시험 푸시가 일반 사용자에게 나갈 길이 없다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : config/server_config(DATA_DIR) · services/atomic_write · data/web_push_test_devices.json(이 모듈만 쓴다)
 *  - 서버 API      : 없음 (routes/push.js 의 /api/admin/web-push-test/* · /api/web-push-test/ack 가 이 모듈을 부른다)
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : routes/push.js · scripts/test_web_push_test.js
 * [로드 순서] 해당 없음(서버 모듈)
 * ============================================================================
 * [왜 있나 — 사용자 확정 2026-12-06]
 *   사용자 원문: 「웹 푸시 알림 기능도 반영하고싶어. 단 아직 모바일 웹으로 접속한 사용자에게 푸시 구독버튼을 제공하지는 말고
 *   모바일 웹 관리자 권한으로 접속한 자에게만 설정에서 웹 푸시 구독이 나오도록 하고 싶어. 테스트를 위해서.
 *   내가 먼저 관리자로 로그인 한 상태로 각 접속경로별 웹 푸시를 구독한 관리자 기기대상 푸시보내기를 테스트하고
 *   정상작동하는것을 확인한 다음 진행코자해.」
 *   계획의 세 가지 선택(시험 명단을 실제 명단과 분리 · manifest 연결 · 「기기가 받았다」 기록)에 「추천대로」.
 * [명단을 따로 두는 까닭]
 *   실제 명단에 넣으면 시험 브라우저가 실제 특보 푸시를 받고, 관리자 센터의 구독자 수(웹 0명)에도 섞인다.
 *   일반 공개(2단계)는 사용자가 휴대폰 시험을 마친 뒤 따로 한다 — 그때는 화면이 /api/subscribe 로 실제 명단에 넣는다.
 * [「받음」 기록(ack)]
 *   푸시 서비스(구글·애플·삼성)는 「접수했다」고만 답한다. 기기가 실제로 받았는지는 서버가 알 수 없다.
 *   보낼 때마다 추측할 수 없는 번호(ackId)를 실어 보내고, 브라우저의 서비스워커(client/sw.js)가 알림을 띄우면서
 *   그 번호를 서버에 알려 온다 → 목록에 「보냄」과 「받음」이 따로 보인다. 기기마다 **마지막 발송 한 건**만 기록한다.
 * [예약(○초 뒤)한 뒤 바뀐 것]
 *   예약 시각에 명단을 다시 읽는다. 그 기기를 지웠거나 그 뒤에 새로 보냈으면 옛 예약은 보내지 않는다(send 참고).
 *   서버가 그 사이 다시 켜지면 예약은 사라지고 「보냄」 기록 없이 남는다 — 화면이 서버 시각과 견줘 「결과 기록이 없다」고 말한다.
 * [끊긴 주소(404·410)]
 *   지우지 않고 「끊김」으로 남긴다 — 어느 접속 경로에서 구독이 끊겼는지가 이 시험이 알아내려는 것이다. 관리자가 목록에서 지운다.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR } = require('../config/server_config');
const { writeFileAtomic } = require('./atomic_write');

const FILE = path.join(DATA_DIR, 'web_push_test_devices.json');
const BASE_URL = 'https://seagnal-server.fly.dev';
const MAX_DELAY_SEC = 60;     // 시험용 지연 한도(「이 휴대폰에만 보내기」 push_device_test.js 와 같다) — 서버에 타이머를 오래 걸어 두지 않는다
const MAX_ENDPOINT = 2048;
const MAX_KEY = 512;
const MAX_LABEL = 60;
const MAX_UA = 300;

/** 명단을 읽는다(없거나 깨졌으면 빈 배열). id 와 구독 주소가 없는 깨진 줄은 버린다 — 한 줄 때문에 목록·발송이 통째로 죽지 않게.
 * @param {string} [file] 시험이 바꿔 넣는 경로 @returns {object[]}
 * [연계] ← 이 파일의 모든 함수 */
function readDevices(file) {
    try {
        const list = JSON.parse(fs.readFileSync(file || FILE, 'utf8'));
        return Array.isArray(list)
            ? list.filter((d) => d && typeof d.id === 'string' && d.subscription && typeof d.subscription.endpoint === 'string')
            : [];
    } catch (_) { return []; }
}

/** 명단을 저장한다(tmp→rename). @param {object[]} list @param {string} [file]
 * [연계] ← register / unregister / 발송 결과 기록 / ack */
function writeDevices(list, file) {
    writeFileAtomic(file || FILE, JSON.stringify(list, null, 2));
}

/**
 * 브라우저가 준 구독 정보를 확인한다.
 * 예: validateSubscription({endpoint:'https://fcm.googleapis.com/fcm/send/abc', keys:{p256dh:'B…', auth:'x…'}}) → {ok:true, subscription:{…}}
 *     validateSubscription({endpoint:'http://내부주소'}) → {ok:false, error:'…'}
 * @param {object} sub - PushSubscription.toJSON() 꼴
 * @returns {{ok:boolean, error?:string, subscription?:{endpoint:string, keys:{p256dh:string, auth:string}}}}
 * [연계] ← register — 서버가 이 주소로 요청을 보내게 되므로 https 주소와 열쇠 둘이 다 있을 때만 받는다
 */
function validateSubscription(sub) {
    const s = sub || {};
    const endpoint = typeof s.endpoint === 'string' ? s.endpoint.trim() : '';
    if (!endpoint) return { ok: false, error: '구독 주소(endpoint)가 없습니다.' };
    if (endpoint.length > MAX_ENDPOINT) return { ok: false, error: '구독 주소(endpoint)가 너무 깁니다.' };
    let u;
    try { u = new URL(endpoint); } catch (_) { return { ok: false, error: '구독 주소(endpoint)가 주소 꼴이 아닙니다.' }; }
    if (u.protocol !== 'https:') return { ok: false, error: '구독 주소(endpoint)는 https 여야 합니다.' };
    const k = s.keys || {};
    const p256dh = typeof k.p256dh === 'string' ? k.p256dh : '';
    const auth = typeof k.auth === 'string' ? k.auth : '';
    if (!p256dh || !auth) return { ok: false, error: '구독 열쇠(keys.p256dh·keys.auth)가 없습니다.' };
    if (p256dh.length > MAX_KEY || auth.length > MAX_KEY) return { ok: false, error: '구독 열쇠가 너무 깁니다.' };
    return { ok: true, subscription: { endpoint, keys: { p256dh, auth } } };
}

/**
 * 시험 기기를 명단에 넣는다(같은 주소가 있으면 그 줄의 이름표·UA 만 새로 바꾼다 — id·등록 시각·마지막 발송 기록은 그대로 둔다).
 * 예: register({subscription:{…}, label:'삼성 인터넷', ua:'Mozilla/5.0 …'}) → {ok:true, id:'a1b2c3d4', already:false}
 * @param {{subscription:object, label?:string, ua?:string}} body
 * @param {{file?:string, now?:number}} [opts]
 * @returns {{ok:boolean, error?:string, id?:string, already?:boolean}}
 * [연계] ← routes/push.js POST /api/admin/web-push-test/register (화면: client/js/push/web_push.js)
 */
function register(body, opts) {
    const o = opts || {};
    const b = body || {};
    const v = validateSubscription(b.subscription);
    if (!v.ok) return v;
    const list = readDevices(o.file);
    const now = o.now || Date.now();
    const i = list.findIndex((d) => d && d.subscription && d.subscription.endpoint === v.subscription.endpoint);
    const entry = {
        id: i !== -1 ? list[i].id : crypto.randomBytes(4).toString('hex'),
        subscription: v.subscription,
        label: (typeof b.label === 'string' ? b.label.trim() : '').slice(0, MAX_LABEL) || '알 수 없는 브라우저',
        ua: (typeof b.ua === 'string' ? b.ua : '').slice(0, MAX_UA),
        registeredAt: i !== -1 ? list[i].registeredAt : now,
        updatedAt: now,
        lastSend: i !== -1 ? (list[i].lastSend || null) : null,
    };
    if (i !== -1) list[i] = entry; else list.push(entry);
    writeDevices(list, o.file);
    return { ok: true, id: entry.id, already: i !== -1 };
}

/**
 * 시험 기기를 명단에서 지운다(주소 또는 목록의 id 로).
 * 예: unregister({id:'a1b2c3d4'}) → {ok:true, removed:1}
 * @param {{endpoint?:string, id?:string}} target @param {{file?:string}} [opts]
 * @returns {{ok:boolean, removed:number}}
 * [연계] ← routes/push.js POST /api/admin/web-push-test/unregister
 */
function unregister(target, opts) {
    const o = opts || {};
    const list = readDevices(o.file);
    const kept = list.filter((d) => !matches(d, target));
    if (kept.length !== list.length) writeDevices(kept, o.file);
    return { ok: true, removed: list.length - kept.length };
}

/** 이 줄이 가리킨 기기인가(주소 또는 id — 둘 다 문자열이 아니면 아무 줄도 고르지 않는다).
 * [연계] ← unregister / send */
function matches(d, target) {
    const t = target || {};
    if (!d) return false;
    if (typeof t.id === 'string' && t.id) return d.id === t.id;
    if (typeof t.endpoint === 'string' && t.endpoint) return !!d.subscription && d.subscription.endpoint === t.endpoint;
    return false;
}

/**
 * 화면에 줄 명단 — 열쇠와 주소 전체는 주지 않는다(주소는 어느 푸시 서비스인지만).
 * 예: list({thisEndpoint:'https://fcm…/abc'}) → [{id, label, ua, pushHost:'fcm.googleapis.com', registeredAt, lastSend, isThis:true}]
 * @param {{file?:string, thisEndpoint?:string}} [opts] thisEndpoint = 지금 화면을 연 브라우저의 구독 주소(그 줄에 isThis 표시)
 * @returns {object[]}
 * [연계] ← routes/push.js GET /api/admin/web-push-test/devices
 */
function list(opts) {
    const o = opts || {};
    return readDevices(o.file).map((d) => {
        let pushHost = '';
        try { pushHost = new URL(d.subscription.endpoint).host; } catch (_) { /* 깨진 줄 — 빈 값으로 둔다 */ }
        return {
            id: d.id, label: d.label, ua: d.ua, pushHost,
            registeredAt: d.registeredAt, updatedAt: d.updatedAt,
            lastSend: d.lastSend || null,
            isThis: !!o.thisEndpoint && d.subscription.endpoint === o.thisEndpoint,
        };
    });
}

/**
 * 발송 요청의 지연 값을 확인한다. 예: parseDelay(10) → 10 · parseDelay('1e1') → null
 * @param {*} d @returns {number|null} 0~MAX_DELAY_SEC 정수, 아니면 null
 * [연계] ← routes/push.js POST /api/admin/web-push-test/send
 */
function parseDelay(d) {
    const raw = d === undefined || d === null || d === '' ? 0
        : (typeof d === 'number' ? d : (typeof d === 'string' && /^\d+$/.test(d) ? Number(d) : NaN));
    return Number.isInteger(raw) && raw >= 0 && raw <= MAX_DELAY_SEC ? raw : null;
}

/** KST 시:분:초. 예: kstTime(0) → '09:00:00' [연계] ← buildPayload */
function kstTime(ms) {
    return new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(11, 19);
}

/**
 * 시험 푸시 한 통의 내용 — 실제 웹 발송(routes/push.js `{ title, body, url }`)과 같은 꼴에 ackId 만 더한다.
 * 예: buildPayload({label:'삼성 인터넷'}, 'ab12…', now) → '{"title":"🔔 웹 푸시 시험","body":"삼성 인터넷 · 12:50:03 발송","url":"…","ackId":"ab12…"}'
 * @param {object} device @param {string} ackId @param {number} now @returns {string} 푸시 본문(JSON 글자)
 * [연계] ← send / 받는 쪽: client/sw.js push 수신(ackId 가 있으면 서버에 「받음」을 알린다)
 *   본문에 발송 시각을 넣는 까닭: sw.js 는 제목+본문이 같은 알림을 한 장으로 겹친다 — 시험을 연달아 보내도 따로 쌓이게.
 */
function buildPayload(device, ackId, now) {
    return JSON.stringify({
        title: '🔔 웹 푸시 시험',
        body: `${device.label} · ${kstTime(now)} 발송`,
        url: `${BASE_URL}/?tab=weather-alert-section&popup=true`,
        ackId,
    });
}

/** 한 기기의 「마지막 발송」 칸을 저장한다(명단을 지금 다시 읽는다 — 그 사이 다른 줄이 바뀌었을 수 있다).
 * 예: startLastSend(id, ackId, {…}) → 그 기기의 마지막 발송을 이 발송으로 갈아 끼운다
 *     finishLastSend(id, ackId, {ok:true}) → 마지막 발송이 아직 이 ackId 일 때만 결과를 덧붙인다(그 뒤에 새로 보냈으면 건드리지 않는다)
 * [연계] ← send — 예약·결과를 남기기 위해 */
function startLastSend(id, ackId, fields, file) {
    const list = readDevices(file);
    const d = list.find((x) => x && x.id === id);
    if (!d) return;
    d.lastSend = Object.assign({ ackId }, fields);
    writeDevices(list, file);
}
function finishLastSend(id, ackId, fields, file) {
    const list = readDevices(file);
    const d = list.find((x) => x && x.id === id);
    if (!d || !d.lastSend || d.lastSend.ackId !== ackId) return;
    Object.assign(d.lastSend, fields);
    writeDevices(list, file);
}

/**
 * 시험 기기에 푸시를 보낸다 — 한 대(id·endpoint) 또는 시험 명단 전체(all). 지연이 있으면 예약만 하고 바로 돌아온다.
 * 예: await send({all:true}, 0, {sendWeb}) → {ok:true, scheduled:false, results:[{id, label, ok:true}, {id, label, ok:false, code:410, dead:true}]}
 *     await send({id:'a1b2c3d4'}, 10, {sendWeb, setTimer}) → {ok:true, scheduled:true, delaySec:10, count:1}
 * @param {{all?:boolean, id?:string, endpoint?:string}} target
 * @param {number} delaySec - parseDelay 를 거친 값
 * @param {{sendWeb:function(object,string,object):Promise<{ok:boolean,dead?:boolean,code?:number}>, setTimer?:function, file?:string, now?:function():number, log?:function}} deps
 * @returns {Promise<object>} 대상이 없으면 {ok:false, error}
 * [연계] ← routes/push.js POST /api/admin/web-push-test/send / → deps.sendWeb(routes/push.js 의 _sendWebPushPart — 재시도·결과 로그 포함)
 *        ★받는 곳은 이 모듈의 시험 명단뿐이다. 실제 구독자 명단을 넘기는 길이 없다.
 */
async function send(target, delaySec, deps) {
    const file = deps.file;
    const now = deps.now || Date.now;
    const setTimer = deps.setTimer || setTimeout;
    const log = deps.log || console.log;
    const t = target || {};
    const targets = readDevices(file).filter((d) => d && d.subscription && (t.all === true || matches(d, t)));
    if (targets.length === 0) return { ok: false, error: '보낼 시험 기기가 없습니다 — 먼저 설정에서 웹 푸시를 구독하세요.' };

    const jobs = targets.map((d) => ({ d, ackId: crypto.randomBytes(12).toString('hex') }));
    const fire = async (job) => {
        const sentAt = now();
        let r;
        try {
            r = await deps.sendWeb(job.d.subscription, buildPayload(job.d, job.ackId, sentAt), { tid: 'web_test', part: '1/1' });
        } catch (e) {
            r = { ok: false, code: null };
            log('[WebPushTest] 발송 오류: ' + (e && e.message));
        }
        const res = { ok: !!(r && r.ok), code: (r && r.code) || null, dead: !!(r && r.dead) };
        finishLastSend(job.d.id, job.ackId, { sentAt, ok: res.ok, code: res.code, dead: res.dead, scheduled: false }, file);
        return Object.assign({ id: job.d.id, label: job.d.label }, res);
    };

    const at = now();
    jobs.forEach((job) => startLastSend(job.d.id, job.ackId,
        { requestedAt: at, scheduled: delaySec > 0, delaySec, sentAt: null, ok: null, code: null, dead: false, ackAt: null }, file));
    if (delaySec > 0) {
        // 기다리는 동안 바뀐 것을 다시 본다 — 그 기기가 명단에서 지워졌거나(다시 등록해도 새 줄이다), 그 뒤에 새로 보내 마지막 발송이
        // 다른 건으로 바뀌었으면 이 예약은 보내지 않는다. 보내면 목록에 없는 푸시가 기기에 도착한다(목록은 마지막 한 건만 보인다).
        setTimer(() => {
            const cur = readDevices(file);
            jobs.forEach((job) => {
                const d = cur.find((x) => x.id === job.d.id);
                if (!(d && d.lastSend && d.lastSend.ackId === job.ackId)) {
                    log(`[WebPushTest] 예약 발송 건너뜀(${d ? '그 뒤에 새로 보냄' : '명단에서 지워짐'}): ${job.d.label}`);
                    return;
                }
                // 지금 명단의 줄(d)로 보낸다 — 기다리는 동안 같은 주소로 열쇠·이름표가 다시 올라왔으면 예약 때 복사해 둔 것은 옛것이다.
                // 여기는 타이머 안이라 기다려 주는 곳이 없다 — 결과를 적다 난 오류(디스크 등)를 잡지 않으면 서버 프로세스가 꺼진다.
                fire({ d, ackId: job.ackId }).catch((e) => log('[WebPushTest] 예약 발송 결과 기록 오류: ' + (e && e.message)));
            });
        }, delaySec * 1000);
        return { ok: true, scheduled: true, delaySec, count: jobs.length };
    }
    const results = await Promise.all(jobs.map(fire));
    return { ok: true, scheduled: false, results };
}

/**
 * 브라우저가 「이 시험 푸시를 받았다」고 알려 온 것을 적는다.
 * 예: ack('ab12…24자') → true(그 번호로 보낸 기기가 있으면) · 모르는 번호 → false
 * @param {string} ackId @param {{file?:string, now?:number}} [opts] @returns {boolean}
 * [연계] ← routes/push.js POST /api/web-push-test/ack (보내는 쪽: client/sw.js) — 로그인 없이 받는다(서비스워커는 관리자 열쇠를 못 읽는다).
 *        번호는 서버가 만든 추측할 수 없는 값이고, 맞는 번호가 와도 「받은 시각」 한 칸만 적는다.
 */
function ack(ackId, opts) {
    const o = opts || {};
    if (typeof ackId !== 'string' || !/^[a-f0-9]{24}$/.test(ackId)) return false;
    const list = readDevices(o.file);
    const d = list.find((x) => x && x.lastSend && x.lastSend.ackId === ackId);
    if (!d) return false;
    if (!d.lastSend.ackAt) {
        d.lastSend.ackAt = o.now || Date.now();
        writeDevices(list, o.file);
    }
    return true;
}

module.exports = { FILE, MAX_DELAY_SEC, readDevices, validateSubscription, register, unregister, list, parseDelay, buildPayload, send, ack };
