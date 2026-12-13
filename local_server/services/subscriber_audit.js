/**
 * ============================================================================
 * 파일명: services/subscriber_audit.js
 * 역할: 푸시 구독자 명단(subscriptions.json)에서 "실제로 알림을 받는 사람"을 세고,
 *       이미 죽은 등록표(FCM 토큰)를 가려내 지우는 서비스.
 * ----------------------------------------------------------------------------
 * [왜 필요한가] (2026-11-18 사용자 지적)
 *   관리자 센터의 "푸시 알림 구독자" 숫자가 명단에 남아 있는 등록표 개수였다.
 *   ① 알림을 꺼도 명단에 남고 ② 죽은 등록표는 "그 사람에게 푸시를 보내다 실패했을 때만"
 *   지워져서, 알림을 꺼 둔 사람·특보가 없는 해역 사람의 죽은 등록표는 계속 세어졌다.
 *   ③ 등록표가 바뀌면(같은 기기) "신규 구독"으로 또 세어 유지율이 실제보다 나쁘게 나왔다.
 *
 * [무엇을 하나]
 *   - countSubscribers()  : 등록 기기 수 / 실제 수신자 수(앱에서 켬 + 폰 권한 꺼짐 보고 없음, 같은 기기는 1명) / 최근 30일 접속
 *   - recordSubscriberEvent(): 신규·해지·만료·교체·묵은정리 사건을 날짜별로 기록
 *   - removeDead()        : 죽은 등록표를 명단에서 지우고 사건을 알맞게 기록 (발송 경로와 점검이 함께 씀)
 *   - runAudit()          : 전 등록표를 FCM 에 "검사만(dry-run)" 요청 — 실제 알림은 가지 않는다
 *   - getStatus()         : 마지막 점검이 언제·어떻게 끝났는지 (조용한 것 ≠ 이상 없는 것)
 *
 * [연계]
 *  - 사용하는 파일 : config/server_config.js(FILES) · services/atomic_write.js · services/firebase_admin_lazy.js
 *  - 나를 쓰는 곳  : routes/push.js(구독·발송 뒤 정리·통계) · routes/admin.js(/api/admin/subscriber-audit)
 *                    · services/subscriber_snapshot.js(일별 기록) · server.js(매일 KST 23:40 자동 점검)
 *  - 화면          : client/js/admin/admin.js renderSubscriberTab()
 *  - 시험          : scripts/test_subscriber_audit.js
 * ============================================================================
 */

'use strict';

const fs = require('fs');
const { FILES } = require('../config/server_config');
const { writeFileAtomic } = require('./atomic_write');

// FCM 이 "이 등록표는 영구히 죽었다"고 답하는 코드 — 발송 경로(routes/push.js _DEAD_FCM)와 같은 기준.
const DEAD_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
]);
const RECENT_MS = 30 * 24 * 60 * 60 * 1000;   // "최근 30일 접속" 기준
const BATCH_SIZE = 100;                        // 발송 경로와 같은 묶음 크기
const MAX_ENDPOINT = 2048;                     // 웹 구독 주소 길이 한도 — 없으면: 로그인 없는 창구(/api/subscribe)로 끝없이 긴 글자를 명단 파일에 써넣을 수 있다
const MAX_KEY = 512;                           // 웹 구독 열쇠 길이 한도 — 까닭은 위와 같다

let _running = false;   // 점검이 겹쳐 돌지 않게 (관리자 버튼 + 자동 점검)

/** 구독 한 줄의 고유값(앱=토큰, 웹=endpoint). 예: {type:'fcm',token:'abc'} → 'abc'
 * @param {object} s - 구독 한 줄  @returns {string|null}
 * [연계] ← countSubscribers / removeDead / runAudit — 같은 줄인지 가리기 위해 */
function subId(s) {
    return s.type === 'fcm' ? s.token : (s.subscription ? s.subscription.endpoint : null);
}

/** 알림을 켠 줄인가 — 발송 필터(routes/push.js `options.master === false` 면 건너뜀)와 같은 기준.
 * @param {object} s  @returns {boolean}
 * [연계] ← countSubscribers / removeDead / routes/push.js(/api/subscribe) */
function isOn(s) {
    return !(s.options && s.options.master === false);
}

/** 폰 자체 설정에서 이 앱의 알림 권한이 꺼져 있다고 **앱이 알려 온** 줄인가.
 * 예: { osPermission:'denied' } → true · 'granted' → false · 값 없음(옛 앱·아직 안 알려 옴) → false(모르면 받는 것으로 센다)
 * @param {object} s  @returns {boolean}
 * [연계] ← isReceiving / countSubscribers. 값은 routes/push.js(/api/subscribe)가 저장한다(client/capacitor-plugins.js subscribeUser 가 보냄).
 * [왜] FCM 은 폰이 알림을 막아도 "보냈다"고만 답해 서버가 알 길이 없다. 앱이 켜질 때 알려 줘야 한다.
 *      ★발송에서는 빼지 않는다 — 권한을 다시 켜고 앱을 아직 안 연 사람에게도 푸시가 가야 한다. 세는 데만 쓴다. */
function isOsBlocked(s) {
    return typeof s.osPermission === 'string' && s.osPermission !== 'granted';
}

/** 실제로 알림을 받는 줄인가 = 앱에서 켬 + 폰 권한이 꺼졌다는 보고 없음.
 * @param {object} s  @returns {boolean}
 * [연계] ← countSubscribers / subscribeEventType / removeDead — 「실제 수신자」의 한 가지 기준 */
function isReceiving(s) {
    return isOn(s) && !isOsBlocked(s);
}

/** 명단을 읽는다(없으면 빈 배열).  @returns {object[]}
 * [연계] ← countSubscribers 호출처 / removeDead / runAudit */
function readSubs() {
    if (!fs.existsSync(FILES.SUBSCRIPTIONS)) return [];
    const subs = JSON.parse(fs.readFileSync(FILES.SUBSCRIPTIONS, 'utf8'));
    return Array.isArray(subs) ? subs : [];
}

/**
 * 이 줄은 어느 묶음인가.
 * 예: platformOf({type:'fcm',…}) → 'android'   ·   platformOf({type:'web', platform:'ios-pwa',…}) → 'ios'   ·   그 밖의 웹 줄 → 'other'
 * @param {object} s - 구독 한 줄  @returns {'android'|'ios'|'other'}
 * [연계] ← countSubscribers.  설치 앱은 안드로이드뿐이라 type:'fcm' = ANDROID 다. iOS = 아이폰·아이패드에서 홈 화면에 추가한 아이콘으로 구독한 줄
 *   (/api/subscribe 가 platform:'ios-pwa' 로 적는다). PC 브라우저 구독은 아직 받지 않는다(사용자: 「PC 브라우저 구독은 추후 계획」) — 표시 없는 웹 줄은 어느 쪽에도 안 넣는다.
 */
function platformOf(s) {
    if (s.type === 'fcm') return 'android';
    return s.platform === 'ios-pwa' ? 'ios' : 'other';
}

/**
 * 구독자 수를 센다.
 * 예: 줄 3개(같은 기기 2줄 모두 켬 + 다른 기기 1줄 끔) → { total:3, active:1, masterOff:1, recent30:1 }
 * @param {object[]} subs - 명단
 * @param {number} [now] - 기준 시각(ms)
 * @returns {{total:number,fcm:number,web:number,active:number,masterOff:number,osBlocked:number,recent30:number,
 *            byPlatform:{android:object, ios:object}}}  byPlatform.* = 그 묶음만의 {total,active,masterOff,osBlocked,recent30}(2026-12-12 — 관리자 「구독 현황」이 나눠 보인다)
 *   total=등록 기기(줄) 수 · active=실제 수신자(앱에서 켬 + 폰 권한 꺼짐 보고 없음, 같은 deviceId 는 1명) ·
 *   masterOff=앱에서 알림 끈 줄 수 · osBlocked=앱에서는 켰지만 폰 권한이 꺼졌다고 알려 온 줄 수 ·
 *   recent30=실제 수신자 중 최근 30일 안에 앱을 연 사람
 * [연계] ← routes/push.js(/api/push-subscriber-stats) · subscriber_snapshot.takeSnapshot — 화면 숫자와 일별 기록이 같은 기준을 쓰게 하기 위해
 */
function countSubscribers(subs, now) {
    const t = now || Date.now();
    let fcm = 0, web = 0;
    // 한 묶음(전체·android·ios)을 세는 그릇. devices = 기기 → 최근 30일 안에 갱신된 줄이 있는가
    const mk = function () { return { total: 0, masterOff: 0, osBlocked: 0, devices: new Map() }; };
    const all = mk(), plat = { android: mk(), ios: mk() };
    subs.forEach(function (s) {
        if (s.type === 'fcm') fcm++; else web++;
        const key = s.deviceId ? 'd:' + s.deviceId : 'i:' + subId(s);
        const recent = !!s.updatedAt && (t - s.updatedAt) <= RECENT_MS;
        [all, plat[platformOf(s)]].forEach(function (b) {
            if (!b) return;   // 'other'(표시 없는 웹 줄)는 전체에만 든다
            b.total++;
            if (!isOn(s)) { b.masterOff++; return; }
            if (isOsBlocked(s)) { b.osBlocked++; return; }
            b.devices.set(key, b.devices.get(key) || recent);
        });
    });
    const fin = function (b) {
        let recent30 = 0;
        b.devices.forEach(function (r) { if (r) recent30++; });
        return { total: b.total, active: b.devices.size, masterOff: b.masterOff, osBlocked: b.osBlocked, recent30: recent30 };
    };
    const a = fin(all);
    return { total: subs.length, fcm: fcm, web: web, active: a.active, masterOff: a.masterOff, osBlocked: a.osBlocked, recent30: a.recent30,
        byPlatform: { android: fin(plat.android), ios: fin(plat.ios) } };
}

/**
 * 구독 사건을 날짜(KST)별로 더해 기록한다.
 * 예: recordSubscriberEvent('expired', 3) → subscriber_events.json["2026-11-18"].expired += 3
 * @param {string} eventType - 'subscribe'(신규·다시 켬) | 'unsubscribe'(알림 끔) | 'expired'(죽은 등록표 정리)
 *                             | 'replaced'(같은 기기의 등록표 교체 — 사람 수 변화 없음)
 *                             | 'backlog'(첫 점검에서 지운 묵은 죽은 등록표 — 그날 이탈이 아님)
 * @param {number} count - 건수
 * [연계] ← routes/push.js(/api/subscribe) · removeDead / → /api/subscriber-events 가 이 파일을 화면에 준다
 */
function recordSubscriberEvent(eventType, count) {
    try {
        if (!eventType || !count || count <= 0) return;
        const todayStr = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().split('T')[0];
        let events = {};
        if (fs.existsSync(FILES.SUBSCRIBER_EVENTS)) {
            events = JSON.parse(fs.readFileSync(FILES.SUBSCRIBER_EVENTS, 'utf8'));
        }
        if (!events[todayStr]) events[todayStr] = { subscribe: 0, unsubscribe: 0, expired: 0 };
        events[todayStr][eventType] = (events[todayStr][eventType] || 0) + count;
        writeFileAtomic(FILES.SUBSCRIBER_EVENTS, JSON.stringify(events, null, 2), 'utf8');
    } catch (e) {
        console.error('[SubscriberEvent] 이벤트 기록 실패:', e.message);
    }
}

/**
 * 구독 등록 요청 하나가 어떤 사건인지 가린다(명단에 넣기 **전에** 부른다).
 * 예: 명단에 같은 기기의 켜진 줄이 있는데 새 등록표가 옴 → 'replaced' / 켜져 있던 줄이 끔으로 옴 → 'unsubscribe'
 * @param {object[]} subs - 지금 명단   @param {number} existingIndex - 같은 등록표의 자리(-1 이면 새 줄)
 * @param {object} newEntry - 들어온 줄
 * @returns {string|null} 'subscribe'(새 사람·다시 켬) | 'unsubscribe'(알림 끔) | 'replaced'(같은 기기의 새 등록표) | null(변화 없음)
 * [연계] ← routes/push.js(/api/subscribe) → recordSubscriberEvent — 「실제 수신자」 증감과 사건 기록을 맞추기 위해.
 *          ※ 예전에는 앱이 해지 창구를 부르지 않아 해지가 늘 0건이었고, 등록표 교체가 신규로 세어졌다.
 */
function subscribeEventType(subs, existingIndex, newEntry) {
    // ★줄 단위로 따지지 않고 「실제 수신자 수가 어떻게 바뀌나」로 정한다 — 그래야 사건 합계와 숫자가 어긋날 수 없다.
    //   (독립 검토 2026-11-18: 같은 기기의 옛 줄이 남아 있을 때 끄면 수는 그대로인데 해지가 세어졌다.)
    const next = subs.slice();
    if (existingIndex !== -1) next[existingIndex] = newEntry; else next.push(newEntry);
    const diff = countSubscribers(next).active - countSubscribers(subs).active;
    if (diff > 0) return 'subscribe';
    if (diff < 0) return 'unsubscribe';
    return (existingIndex === -1 && isReceiving(newEntry)) ? 'replaced' : null;
}

/**
 * 죽은 등록표를 명단에서 지우고, 사건을 알맞게 기록한다.
 * 예: removeDead(new Set(['tokA'])) → { removed:1, expired:1, replaced:0, off:0 }
 *   - expired  = 지워서 「실제 수신자 수」가 줄어든 만큼 → 'expired' 로 기록(opts.backlog 면 'backlog')
 *   - off      = 이미 받지 않던 줄(앱에서 끔·폰 권한 꺼짐 — 그때 이미 '해지'로 셌다) → 사건 없음
 *   - replaced = 같은 기기의 켜진 줄이 따로 남아 사람 수가 그대로인 옛 줄 → 사건 없음
 * @param {Set<string>} deadIds - 죽은 줄의 고유값(subId)
 * @param {{backlog?:boolean, backup?:boolean}} [opts] - backlog=묵은 정리로 기록 · backup=지우기 전 명단 사본 저장
 * @returns {{removed:number,expired:number,replaced:number,off:number}}
 * [연계] ← routes/push.js(발송 뒤 정리 2곳) · runAudit — 지우는 기준과 기록을 한 곳에 두기 위해.
 *          ★명단을 **지금 다시 읽어** 지운다(발송 도중 들어온 새 구독을 덮어쓰지 않게).
 */
function removeDead(deadIds, opts) {
    const o = opts || {};
    const out = { removed: 0, expired: 0, replaced: 0, off: 0 };
    if (!deadIds || deadIds.size === 0) return out;
    const all = readSubs();
    const kept = all.filter(function (s) { return !deadIds.has(subId(s)); });
    const dead = all.filter(function (s) { return deadIds.has(subId(s)); });
    if (dead.length === 0) return out;
    // 이탈 = 「실제 수신자 수」가 줄어든 만큼(같은 기기 줄 둘이 함께 죽어도 1명). 나머지는 끈 줄이거나 교체된 옛 줄.
    out.removed = dead.length;
    out.expired = countSubscribers(all).active - countSubscribers(kept).active;
    out.off = dead.filter(function (s) { return !isReceiving(s); }).length;
    out.replaced = out.removed - out.off - out.expired;
    if (o.backup) fs.copyFileSync(FILES.SUBSCRIPTIONS, FILES.SUBSCRIPTIONS.replace(/\.json$/, '.before_cleanup.json'));
    writeFileAtomic(FILES.SUBSCRIPTIONS, JSON.stringify(kept, null, 2));
    recordSubscriberEvent(o.backlog ? 'backlog' : 'expired', out.expired);
    return out;
}

/**
 * 브라우저가 준 구독 정보를 확인한다.
 * 예: validateSubscription({endpoint:'https://fcm.googleapis.com/fcm/send/abc', keys:{p256dh:'B…', auth:'x…'}}) → {ok:true, subscription:{…}}
 *     validateSubscription({endpoint:'http://내부주소'}) → {ok:false, error:'…'}
 * @param {object} sub - PushSubscription.toJSON() 꼴
 * @returns {{ok:boolean, error?:string, subscription?:{endpoint:string, keys:{p256dh:string, auth:string}}}}
 * [연계] ← checkSubscribeBody — 서버가 이 주소로 요청을 보내게 되므로 https 주소와 열쇠 둘이 다 있을 때만 받는다
 *   (2026-12-14 까지 services/web_push_test.js 에 있었다 — 관리자 시험 명단을 빼면서 쓰는 곳인 여기로 옮겼다. 내용은 그대로)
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
 * 구독 요청(POST /api/subscribe 의 몸통)을 받기 전에 확인한다.
 * 예: checkSubscribeBody({token:'abc'}) → {ok:true, type:'fcm'}
 *     checkSubscribeBody({subscription:{endpoint:'https://…', keys:{p256dh:'…', auth:'…'}}}) → {ok:true, type:'web', subscription:{endpoint, keys}}
 *     checkSubscribeBody({token:'abc', subscription:{…}}) → {ok:false, error:'…'}
 * @param {object} body - 요청 몸통
 * @returns {{ok:boolean, error?:string, type?:'fcm'|'web', subscription?:{endpoint:string, keys:{p256dh:string, auth:string}}}}
 * [연계] ← routes/push.js POST /api/subscribe · 웹 구독 검사는 바로 위 validateSubscription 이 한다.
 *   왜: 이 창구는 로그인 없이 열려 있고, 서버는 저장된 주소로 요청을 보낸다. 검사 없이 받으면 ①서버가 엉뚱한 주소로 요청을 보내게 되고
 *       ②열쇠 없는 줄은 보낼 수도 지울 수도 없이 영영 남고 ③토큰과 구독이 함께 오면 한 줄에 둘이 섞여 중복 확인이 어긋난다.
 */
function checkSubscribeBody(body) {
    const b = body || {};
    const hasToken = !!b.token;
    // 「웹 구독이 함께 왔다」는 주소(endpoint)가 실제로 들어 있을 때만이다 — 옛 앱이 token 옆에 빈 subscription({})을 붙여 보냈을 수 있어
    //   그것까지 거절하면 멀쩡한 앱 구독이 끊긴다(종전에도 endpoint 가 없으면 앱 구독으로 받았다 · 독립 검토 2026-12-12).
    const hasSub = !!(b.subscription && b.subscription.endpoint);
    if (hasToken && hasSub) return { ok: false, error: '유효하지 않은 구독 정보 (token 과 subscription 을 함께 보낼 수 없습니다)' };
    if (hasToken) {
        // 글자가 아닌 토큰(객체·배열·숫자)은 보낼 수도 없고, 죽은 등록표 정리(removeDead 의 Set 비교)에도 안 걸려 영영 남는다.
        if (typeof b.token !== 'string') return { ok: false, error: '유효하지 않은 구독 정보 (token 은 글자여야 합니다)' };
        return { ok: true, type: 'fcm' };
    }
    if (!b.subscription) return { ok: false, error: '유효하지 않은 구독 정보 (WebPush or FCM required)' };
    const v = validateSubscription(b.subscription);
    if (!v.ok) return { ok: false, error: v.error };
    return { ok: true, type: 'web', subscription: v.subscription };
}

/**
 * 웹 구독 주소가 애플 푸시 서버의 것인지 본다.
 * 예: isApplePushEndpoint('https://web.push.apple.com/abc') → true
 *     isApplePushEndpoint('https://fcm.googleapis.com/fcm/send/abc') → false   · 'https://push.apple.com.evil.example/x' → false
 * @param {string} endpoint - 브라우저가 준 웹 구독 주소
 * @returns {boolean} 'https://' + (마디.)*push.apple.com + '/' 로 시작하고(포트·계정·이상한 글자 없음) 빈칸·제어문자가 없을 때만 true
 * [연계] ← routes/push.js POST /api/subscribe 의 웹 구독 문지기(코드 host_not_allowed)
 *   왜: 일반 웹 구독은 아이폰·아이패드 홈 화면 앱만 받기로 했는데(사용자 결정 2026-12-11), 요청에 적힌 platform:'ios-pwa' 는
 *       보내는 쪽이 마음대로 적을 수 있다. 주소는 브라우저 회사의 푸시 서버가 정하므로 그것으로 한 번 더 가른다.
 *       근거: 애플 문서 「allow access for https://*.push.apple.com」 + 실제 아이폰 구독 두 줄의 호스트가 web.push.apple.com(2026-12-12 관리자 화면).
 *   없으면 뭐가 잘못되나: 누구나 platform 만 적어 아무 서버 주소나 실제 명단에 넣을 수 있고, 특보 때마다 우리 서버가 그 주소로 요청을 보내게 된다.
 */
function isApplePushEndpoint(endpoint) {
    if (typeof endpoint !== 'string') return false;
    // 주소 해석기(new URL)에 맡기지 않고 글자 모양 그대로 본다 — 발송 도구(web-push)는 옛 해석기(url.parse)로 다시 읽는데,
    //   둘이 같은 글자에서 다른 호스트를 뽑는 경우가 있다(예: 'https://evil.example"x.push.apple.com/x' → 한쪽은 애플, 한쪽은 evil.example ·
    //   독립 검토 2026-12-12 가 실제 접속까지 재현). 호스트는 영문·숫자·하이픈 마디만, 바로 뒤가 '/', 나머지는 빈칸 없는 보통 글자만.
    return /^https:\/\/(?:[a-z0-9-]+\.)*push\.apple\.com\/[\x21-\x7e]*$/i.test(endpoint);
}

/**
 * 웹 구독 한 줄을 명단에서 지운다(브라우저 쪽 [구독 해지]).
 * 예: removeWebSub('https://web.push.apple.com/abc') → {removed:1}   · 없는 주소·앱 토큰 → {removed:0}
 * @param {string} endpoint - 지울 웹 구독 주소
 * @returns {{removed:number}} 지운 줄 수
 * [연계] ← routes/push.js POST /api/unsubscribe
 *   왜: 앱 줄(type:'fcm')은 건드리지 않는다 — 앱 줄에는 subscription 이 없고, 이 창구로 앱 토큰을 지울 수 있어서도 안 된다.
 *       해지 사건은 removeDead 와 같은 기준(「실제 수신자 수」가 줄어든 만큼)으로 센다 — 이미 끈 줄·같은 기기의 다른 줄이 남은 경우는 0건.
 */
function removeWebSub(endpoint) {
    if (!endpoint || typeof endpoint !== 'string') return { removed: 0 };
    const all = readSubs();
    // 앱 줄만 빼고 본다(subId·countSubscribers 와 같은 기준 — type 이 안 적힌 옛 웹 줄도 지워져야 한다).
    const kept = all.filter(function (s) { return !(s.type !== 'fcm' && subId(s) === endpoint); });
    const removed = all.length - kept.length;
    if (removed === 0) return { removed: 0 };
    writeFileAtomic(FILES.SUBSCRIPTIONS, JSON.stringify(kept, null, 2));
    recordSubscriberEvent('unsubscribe', countSubscribers(all).active - countSubscribers(kept).active);
    return { removed: removed };
}

/** 마지막 점검 기록을 읽는다.
 * @returns {{lastRun:object|null, lastApplied:object|null, running:boolean}} lastRun=가장 최근 점검(검사만 포함) · lastApplied=가장 최근 "정리까지 한" 점검
 * [연계] ← routes/admin.js(GET /api/admin/subscriber-audit) — 화면이 "언제·어떻게 끝났나"를 띄우기 위해 */
function getStatus() {
    let st = { lastRun: null, lastApplied: null };
    try {
        if (fs.existsSync(FILES.SUBSCRIBER_AUDIT)) st = JSON.parse(fs.readFileSync(FILES.SUBSCRIBER_AUDIT, 'utf8'));
    } catch (e) { /* 깨진 기록은 없는 것으로 본다 */ }
    return { lastRun: st.lastRun || null, lastApplied: st.lastApplied || null, running: _running };
}

/**
 * 전 등록표를 FCM 에 "검사만" 요청해 죽은 것을 가려낸다. 실제 알림은 가지 않는다(dry-run).
 * 예: await runAudit({ apply:false }) → { ok:true, apply:false, checked:1384, dead:37, unknown:2, ... } (지우지 않음)
 *     await runAudit({ apply:true })  → 위와 같고 죽은 37건을 지운 뒤 removed/expired/replaced/off 를 채운다
 * @param {{apply?:boolean, trigger?:string, messaging?:object}} [opts]
 *   apply=true 면 죽은 등록표를 지운다 · trigger='manual'|'cron' · messaging=시험용 대역(없으면 firebase-admin)
 * @returns {Promise<object>} 점검 결과(그대로 subscriber_audit.json 에 남는다). 실패하면 { ok:false, error }
 * [연계] ← routes/admin.js(POST /api/admin/subscriber-audit) · server.js(매일 KST 23:40)
 *        → removeDead(지우기) — 죽었다는 판정 코드는 발송 경로와 같다(DEAD_CODES).
 *          그 밖의 오류(일시 장애·인증 문제 등)는 unknown 으로만 세고 **지우지 않는다.**
 */
async function runAudit(opts) {
    const o = opts || {};
    const result = { at: Date.now(), apply: !!o.apply, trigger: o.trigger || 'manual', ok: false };
    if (_running) return Object.assign(result, { error: '이미 점검 중입니다.' });
    _running = true;
    try {
        let messaging = o.messaging;
        if (!messaging) {
            const admin = require('./firebase_admin_lazy').getAdmin();
            if (!admin || admin.apps.length === 0) throw new Error('FCM(푸시 서버) 연결을 쓸 수 없습니다.');
            messaging = admin.messaging();
        }
        const targets = readSubs().filter(function (s) { return s.type === 'fcm' && s.token; });
        const deadIds = new Set();
        const errorCodes = {};
        let alive = 0, unknown = 0;
        for (let i = 0; i < targets.length; i += BATCH_SIZE) {
            await Promise.all(targets.slice(i, i + BATCH_SIZE).map(async function (s) {
                try {
                    await messaging.send({ token: s.token, data: { type: 'audit' } }, true);   // true = 검사만
                    alive++;
                } catch (err) {
                    const code = (err && err.code) || 'unknown';
                    errorCodes[code] = (errorCodes[code] || 0) + 1;
                    if (DEAD_CODES.has(code)) deadIds.add(s.token); else unknown++;
                }
            }));
        }
        Object.assign(result, { checked: targets.length, alive: alive, dead: deadIds.size, unknown: unknown, errorCodes: errorCodes });
        // ★한 건도 「살아 있다」고 확인되지 않으면 실패로 보고 **아무것도 지우지 않는다.**
        //   firebase-admin 은 FCM 의 일반 404(NOT_FOUND — 등록표가 아니라 프로젝트 쪽 문제일 수 있다)도
        //   「등록표 죽음」과 같은 코드로 돌려준다(lib/utils/error.js). 이 확인이 없으면 FCM·인증 쪽 오류
        //   한 번에 매일 자동 정리가 명단 전체를 지운다. (인증 오류로 전부 「확인 못 함」인 경우도 여기서 실패로 남는다.)
        if (targets.length > 0 && alive === 0) {
            throw new Error('살아 있는 등록표를 한 건도 확인하지 못했습니다(죽음 ' + deadIds.size + ' · 확인 못 함 ' + unknown + '). FCM 연결·인증 문제일 수 있어 지우지 않았습니다.');
        }
        const prev = getStatus();
        if (o.apply) {
            // 첫 정리에서 나오는 것은 그날 떠난 사람이 아니라 그동안 쌓인 것 → 'backlog' 로 따로 적는다.
            Object.assign(result, removeDead(deadIds, { backlog: !prev.lastApplied, backup: true }));
        }
        result.ok = true;
        result.counts = countSubscribers(readSubs());
    } catch (e) {
        result.error = e.message;
        console.error('[SubscriberAudit] 점검 실패:', e.message);
    } finally {
        _running = false;
    }
    try {
        const prev = getStatus();
        const st = { lastRun: result, lastApplied: (result.ok && result.apply) ? result : prev.lastApplied };
        writeFileAtomic(FILES.SUBSCRIBER_AUDIT, JSON.stringify(st, null, 2), 'utf8');
    } catch (e) {
        console.error('[SubscriberAudit] 점검 기록 저장 실패:', e.message);
    }
    console.log('[SubscriberAudit] ' + JSON.stringify(result));
    return result;
}

module.exports = { subId, platformOf, isOn, isOsBlocked, isReceiving, readSubs, countSubscribers, subscribeEventType, recordSubscriberEvent, removeDead, validateSubscription, checkSubscribeBody, isApplePushEndpoint, removeWebSub, getStatus, runAudit, DEAD_CODES };
