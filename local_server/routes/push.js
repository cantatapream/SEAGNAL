/**
 * ============================================================================
 * 파일명: routes/push.js
 * 역할: 푸시 알림 구독/발송/이력 관리 API 라우트
 * ============================================================================
 *
 * [설명]
 * 이 파일은 Web Push 및 FCM 푸시 알림의 핵심 API를 관리합니다.
 * - GET /api/vapid-public-key → VAPID 공개키 제공 (클라이언트 구독용)
 * - POST /api/subscribe → 알림 구독 추가/갱신 (Web Push + FCM 이중 지원)
 * - POST /api/unsubscribe → 알림 구독 취소
 * - POST /api/push-custom → 커스텀/개인화 푸시 발송 (Broadcast + Personalized) — 관리자 또는 서버 내부만(2026-11-20)
 *     · platform:'android'|'ios' 가 오면 그 묶음의 구독 줄에만(직접 발송 「안드로이드/iOS 구독자에게만」 2026-12-14 — 시험 test_push_platform_only.js)
 * - POST /api/admin/push-test-device → [관리자] 이 휴대폰 한 대에만 시험 발송(services/push_device_test.js)
 * - GET /api/push-history → 발송 이력 조회 — 관리자만(2026-12-14 · /api/push-counter · /api/push-subscriber-stats · /api/subscriber-history · /api/subscriber-events 도 같다)
 * - DELETE /api/push-history/:id → 개별 이력 삭제 — 관리자만(2026-11-20)
 * - DELETE /api/push-history → 전체/선택 이력 삭제 — 관리자만(2026-11-20)
 *
 * [연계 파일]
 * - services/push_helpers.js → 구역 매칭, 메시지 생성 로직
 * - services/push_open_log.js → 발송 번호(sid)를 만들어 알림 주소에 싣고, 발송 장부에 받은·못 받은 기기 수를 남긴다(2026-12-14 — 누름은 routes/usage.js POST /api/push-open 이 받는다)
 * - config/server_config.js → DATA_DIR 경로 사용
 * - server.js → app.use()로 이 라우터 등록
 *
 * [초보자를 위한 안내]
 * 이 앱은 해상 특보(풍랑주의보 등)가 발령되면 사용자에게 푸시 알림을 보냅니다.
 * 사용자는 관심 해역(예: 제주, 서해)을 구독하면, 해당 해역의 특보만 받습니다.
 * Web Push(브라우저)와 FCM(앱/Firebase) 두 가지 방식을 모두 지원합니다.
 * ============================================================================
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
// [데이터 보호] 구독자 등 중요 파일은 원자적(tmp→rename) 저장 — 디스크 풀/크래시에도 손상 방지.
const { writeFileAtomic } = require('../services/atomic_write');
// [Lazy] web-push SDK + VAPID 설정도 첫 발송 시점까지 미룬다.
//        require + setVapidDetails 가 startup 에서 약 2초를 소비하던 것을 절약.
//        getWebPush() 를 통해 webpush 인스턴스에 접근한다.
let _webpush = null;
let _vapidConfigured = false;
let _webpushInitDone = false;
/**
 * web-push 라이브러리 lazy init + VAPID 키 설정.
 * 패키지 미설치 또는 환경변수 미설정 시 null 반환 — 호출자는 푸시 발송 스킵.
 *
 * [멱등성] _webpushInitDone 플래그로 1회만 require + 설정. 두 번째 호출은 캐시.
 *
 * [환경변수]
 *   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY — Web Push VAPID 인증 키
 */
function getWebPush() {
    if (_webpushInitDone) return _webpush;
    _webpushInitDone = true;
    try {
        _webpush = require('web-push');
        if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
            try {
                _webpush.setVapidDetails(
                    process.env.VAPID_SUBJECT || 'mailto:seagnal_admin@example.com',
                    process.env.VAPID_PUBLIC_KEY,
                    process.env.VAPID_PRIVATE_KEY
                );
                _vapidConfigured = true;
                console.log('🔔 Web Push VAPID 설정 완료 (lazy)');
            } catch (err) {
                console.error('⚠️ VAPID 설정 실패 (푸시 비활성화):', err.message);
            }
        }
    } catch (e) {
        console.error('⚠️ web-push 모듈 로딩 실패:', e && e.message);
        _webpush = null;
    }
    return _webpush;
}

// [Lazy] firebase-admin SDK 는 services/firebase_admin_lazy.js 의 getAdmin() 으로 첫 사용 시 로딩.
//        admin.* 사용 부분에서 getAdmin() 호출 후 null 체크하여 사용한다.
const { getAdmin } = require('../services/firebase_admin_lazy');
const { DATA_DIR, FILES } = require('../config/server_config');
const { expandToMinorZones, getMatchedZones, generateMessage, paginateByZoneBlocks } = require('../services/push_helpers');

const SUBS_FILE = FILES.SUBSCRIPTIONS;   // = DATA_DIR/subscriptions.json (services/subscriber_audit 와 같은 열쇠 — 검사가 임시 폴더로 바꿔 끼울 수 있게)
const HISTORY_FILE = path.join(DATA_DIR, 'custom_push_history.json');
// [push_counter] 누적 카운터 — push_history 500 한도 우회.
const pushCounter = require('../services/push_counter');
// [누름 기록 2026-12-14] 발송 번호(sid)를 만들어 알림 주소에 싣고, 발송 장부에 받은·못 받은 기기 수를 남긴다 — 「특보 뒤 몇 명이 눌러 들어왔나」 통계의 바탕.
const pushOpenLog = require('../services/push_open_log');

// ============================================================================
// [발송 신뢰성 + 관측성] 토큰별·조각별 발송 결과 로깅 + 일시적 오류 재시도
// ----------------------------------------------------------------------------
//   배경(다중에이전트 재분석, 4/4 일치): 분할 푸시 "(1/2)만 도착, (2/2) 미도착"의
//   진짜 원인은 collapse 덮어쓰기(나중 것이 남아야 함 — 관측과 반대)가 아니라, 두 번째
//   조각의 send() 가 일시적 FCM 오류(internal-error/server-unavailable/message-rate-
//   exceeded 등, HTTP 500/503/429)로 throw 됐는데 catch 가 토큰무효 외 모든 예외를
//   "로그도 재시도도 없이" 삼킨 것. 상위 push_sender.sendToApi 도 HTTP 200이면 성공
//   처리해 재시도조차 안 함. 이 침묵 catch 는 단건 푸시의 토큰별 실패도 가린다.
//   → (a) 일시적 오류는 지수 backoff 로 재시도, (b) 결과를 토큰(마스킹)·조각 단위로
//     로깅해 "FCM 접수(messageId) vs 실제 실패(code)"를 운영/인앱 로그에서 확인한다.
//   (토큰무효 registration-token-not-registered/invalid 는 재시도 없이 즉시 dead 유지.)
// ============================================================================

/** 토큰 PII 최소화 — 앞6·뒤4만 노출. */
function _maskTok(t) {
    if (!t) return 'null';
    const s = String(t);
    return s.length <= 12 ? '****' : s.slice(0, 6) + '…' + s.slice(-4);
}

/** firebase-admin send() 의 일시적(재시도 가치 있음) 오류 코드. */
const _TRANSIENT_FCM = new Set([
    'messaging/internal-error',
    'messaging/server-unavailable',
    'messaging/quota-exceeded',
    'messaging/message-rate-exceeded',
    'messaging/unknown-error',
    'app/network-error',
    'app/network-timeout',
]);

/** firebase-admin 토큰 영구무효 코드 (재시도 무의미 → 즉시 dead). */
const _DEAD_FCM = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
]);

const _SEND_MAX_RETRY = 2;   // 최초 + 재시도 2회 = 총 3회

/**
 * FCM 조각 1건 발송 (일시적 오류 재시도 + 결과 로깅).
 * @returns {Promise<{ok:boolean, dead:boolean, messageId?:string, code?:string}>}
 */
async function _sendFcmPart(admin, msg, ctx) {
    let lastErr = null;
    for (let attempt = 0; attempt <= _SEND_MAX_RETRY; attempt++) {
        try {
            const messageId = await admin.messaging().send(msg);
            console.log(`[Push/send] OK tok=${ctx.tok} tid=${ctx.tid} part=${ctx.part} msgId=${messageId}${attempt ? ` (retry ${attempt})` : ''}`);
            return { ok: true, dead: false, messageId };
        } catch (err) {
            lastErr = err;
            if (_DEAD_FCM.has(err.code)) {
                console.warn(`[Push/send] DEAD-TOKEN tok=${ctx.tok} tid=${ctx.tid} part=${ctx.part} code=${err.code}`);
                return { ok: false, dead: true, code: err.code };
            }
            if (_TRANSIENT_FCM.has(err.code) && attempt < _SEND_MAX_RETRY) {
                const backoff = 250 * Math.pow(2, attempt); // 250 / 500ms
                console.warn(`[Push/send] TRANSIENT tok=${ctx.tok} tid=${ctx.tid} part=${ctx.part} code=${err.code} → ${backoff}ms 후 재시도`);
                await new Promise(r => setTimeout(r, backoff));
                continue;
            }
            break; // 비일시 오류 또는 재시도 소진
        }
    }
    console.error(`[Push/send] FAIL tok=${ctx.tok} tid=${ctx.tid} part=${ctx.part} code=${lastErr && lastErr.code} msg=${lastErr && lastErr.message}`);
    return { ok: false, dead: false, code: lastErr && lastErr.code };
}

// [웹 발송 시간 제한 2026-12-12] 상대 서버가 이 시간 동안 아무 응답도 안 하면 그 한 건을 실패로 끝낸다.
//   없으면 뭐가 잘못되나: 응답 없는 구독 주소 한 줄이 Promise.all 묶음을 끝없이 붙잡아 그 뒤 특보 발송 전체가 멈춘다(종전에는 제한이 없었다).
//   시간 초과는 「죽은 구독」으로 지우지 않는다 — 잠깐 느린 것일 수 있다(아래 재시도 뒤 실패로만 남는다).
const WEB_PUSH_TIMEOUT_MS = 10000;

/**
 * web-push 조각 1건 발송 (5xx/네트워크 재시도 + 결과 로깅).
 * @returns {Promise<{ok:boolean, dead:boolean, code?:number}>}
 */
async function _sendWebPushPart(webpush, subscription, pushPayload, ctx) {
    let lastErr = null;
    for (let attempt = 0; attempt <= _SEND_MAX_RETRY; attempt++) {
        try {
            await webpush.sendNotification(subscription, pushPayload, { TTL: 86400, urgency: 'high', timeout: WEB_PUSH_TIMEOUT_MS });
            console.log(`[Push/web] OK ep=${ctx.tok} tid=${ctx.tid} part=${ctx.part}${attempt ? ` (retry ${attempt})` : ''}`);
            return { ok: true, dead: false };
        } catch (err) {
            lastErr = err;
            const sc = err.statusCode;
            if (sc === 404 || sc === 410) {
                console.warn(`[Push/web] DEAD-SUB ep=${ctx.tok} tid=${ctx.tid} part=${ctx.part} status=${sc}`);
                return { ok: false, dead: true, code: sc };
            }
            if ((sc >= 500 || sc === 429 || sc == null) && attempt < _SEND_MAX_RETRY) {
                const backoff = 250 * Math.pow(2, attempt);
                console.warn(`[Push/web] TRANSIENT ep=${ctx.tok} tid=${ctx.tid} part=${ctx.part} status=${sc || 'net'} → ${backoff}ms 후 재시도`);
                await new Promise(r => setTimeout(r, backoff));
                continue;
            }
            break;
        }
    }
    console.error(`[Push/web] FAIL ep=${ctx.tok} tid=${ctx.tid} part=${ctx.part} status=${lastErr && lastErr.statusCode} msg=${lastErr && lastErr.message}`);
    return { ok: false, dead: false, code: lastErr && lastErr.statusCode };
}

// ============================================================================
// 구독 사건 기록·죽은 등록표 정리·구독자 세기 → services/subscriber_audit.js 로 옮김(2026-11-18).
//   발송 뒤 정리(아래 2곳)와 매일 점검이 **같은 기준**으로 지우고 기록하게 하기 위해서다.
// ============================================================================
const subscriberAudit = require('../services/subscriber_audit');
const recordSubscriberEvent = subscriberAudit.recordSubscriberEvent;

// ============================================================================
// VAPID 설정 — getWebPush() 안으로 이동 (lazy).
// 첫 푸시 발송 또는 vapid 관련 호출 시점에 require + setVapidDetails 가 1회 수행됨.
// ============================================================================

// ============================================================================
// 구독 관리 API
// ============================================================================

// 구독 키 조회 (클라이언트가 사용할 Public Key 제공)
router.get('/api/vapid-public-key', (req, res) => {
    if (process.env.VAPID_PUBLIC_KEY) {
        res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
    } else {
        res.status(500).json({ error: 'VAPID Key 미설정' });
    }
});

// 구독 추가/갱신 (Web Push & FCM)
router.post('/api/subscribe', (req, res) => {
    const { token, zones, options, deviceId, osPermission, zoneSchema } = req.body || {};

    // [받기 전 검사 2026-12-12] 웹 구독은 https 주소 + 열쇠 둘이 있을 때만, 토큰과 함께 온 것은 거절(services/subscriber_audit.checkSubscribeBody).
    const intake = subscriberAudit.checkSubscribeBody(req.body);
    if (!intake.ok) return res.status(400).json({ error: intake.error });
    const isFcm = intake.type === 'fcm';
    const isWebPush = !isFcm;
    const subscription = intake.subscription;

    // [웹 구독 문지기 2026-12-12] 웹 구독은 아이폰·아이패드 홈 화면 앱(platform:'ios-pwa')에서 온 것만, 그리고 스위치가 켜져 있거나 관리자 열쇠가 있을 때만 받는다.
    //   안드로이드 브라우저·PC 가 화면을 거치지 않고 직접 보내는 길을 닫기 위해서다(설계 §4.3). 앱(토큰) 구독은 이 문지기와 무관하다.
    //   없으면 뭐가 잘못되나: 공개 전에 누구나 웹 구독을 만들 수 있고, 시험 때 관리자 기기만 받는다는 약속이 지켜지지 않는다.
    if (isWebPush) {
        if (req.body.platform !== 'ios-pwa') {
            return res.status(400).json({ error: '이 브라우저에서는 구독할 수 없습니다.', code: 'platform_required' });
        }
        // [허용 목록 2026-12-12] 주소가 애플 푸시 서버(*.push.apple.com)일 때만 — platform 은 보내는 쪽이 적는 글자라 그것만으로는 못 믿는다.
        //   관리자 열쇠가 있어도 같다(안드로이드·PC 시험용 별도 명단은 2026-12-14 뺐다). 까닭·근거는 subscriber_audit.isApplePushEndpoint.
        if (!subscriberAudit.isApplePushEndpoint(subscription.endpoint)) {
            return res.status(400).json({ error: '이 브라우저에서는 구독할 수 없습니다.', code: 'host_not_allowed' });
        }
        if (!webSubscribeGate.isOpen() && !require('../services/admin_auth').verifyToken(req.get('X-Admin-Token') || '')) {
            // 이미 명단에 있는 주소의 **갱신**(끄기·해역 변경)은 스위치가 꺼져 있어도 받는다 — 새 구독만 막는다.
            //   없으면 뭐가 잘못되나: 스위치를 끈 뒤 구독자가 「푸시 알림 받기」를 꺼도 서버에 닿지 않아 알림이 계속 간다(독립 검토 2026-12-12 재현).
            let known = false;
            try {
                if (fs.existsSync(SUBS_FILE)) {
                    known = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8')).some(s => s && s.type !== 'fcm' && s.subscription && s.subscription.endpoint === subscription.endpoint);
                }
            } catch (e) { console.error('[Subscribe] 문지기 — 명단 읽기 실패:', e.message); }
            if (!known) return res.status(403).json({ error: '웹 알림 구독은 아직 열리지 않았습니다.', code: 'web_subscribe_closed' });
        }
    }

    let subs = [];
    try {
        if (fs.existsSync(SUBS_FILE)) {
            subs = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8'));
        }

        const id = isWebPush ? subscription.endpoint : token;

        const existingIndex = subs.findIndex(s => {
            const sId = s.type === 'fcm' ? s.token : (s.subscription ? s.subscription.endpoint : null);
            return sId === id;
        });

        const newEntry = {
            type: isFcm ? 'fcm' : 'web',
            token: isFcm ? token : undefined,
            subscription: isWebPush ? subscription : undefined,
            // [2026-12-12] 아이폰·아이패드 홈 화면 앱에서 온 웹 구독 표시(관리자 「구독 현황」이 iOS 로 따로 센다 — subscriber_audit.platformOf).
            //   세는 데만 쓴다(발송·권한 판단에 쓰지 않는다 — 보내는 쪽이 적는 값이라 믿을 근거가 못 된다). label = 'iPhone'·'iPad' 같은 이름표.
            platform: (isWebPush && req.body.platform === 'ios-pwa') ? 'ios-pwa' : undefined,
            label: (isWebPush && typeof req.body.label === 'string' && req.body.label.trim()) ? req.body.label.trim().slice(0, 40) : undefined,
            zones: Array.isArray(zones) ? zones : [],
            options: options || { alert: true, release: true },
            deviceId: deviceId || undefined,
            // 폰 자체의 알림 권한 상태(앱이 알려 옴 — 옛 앱은 안 보낸다). 「실제 수신자」를 세는 데만 쓰고 발송에서는 빼지 않는다.
            osPermission: ['granted', 'denied', 'prompt', 'prompt-with-rationale'].includes(osPermission) ? osPermission : undefined,
            // [구역 개편2 2026-11-28] 새 구역표를 아는 앱(capacitor-plugins.js 가 2 를 보낸다). 없으면 옛 앱 구독 — config/zone_split.legacyExpand 가 이어받는다.
            zoneSchema: zoneSchema === 2 ? 2 : undefined,
            updatedAt: Date.now()
        };

        // [사건 기록 2026-11-18] 「실제 수신자」 증감과 맞도록 구분한다.
        //   알림 끔 = 'unsubscribe' · 다시 켬 = 'subscribe' · 같은 기기의 새 등록표 = 'replaced'(사람 수 그대로)
        //   ※ 예전에는 앱이 해지 창구를 부르지 않아 해지가 늘 0건이었고, 등록표 교체가 신규로 세어졌다.
        recordSubscriberEvent(subscriberAudit.subscribeEventType(subs, existingIndex, newEntry), 1);
        if (existingIndex !== -1) subs[existingIndex] = newEntry;
        else subs.push(newEntry);

        writeFileAtomic(SUBS_FILE, JSON.stringify(subs, null, 2));
        res.json({ success: true, message: '알림 구독 완료' });
    } catch (e) {
        console.error('구독 저장 실패:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

// 웹 구독 받기 스위치 — 화면이 이 값을 보고 아이폰·아이패드 홈 화면 앱에 푸시 알림 탭을 보인다(로그인 없이 읽는다 — 값이 비밀이 아니다).
const webSubscribeGate = require('../services/web_subscribe_gate');
router.get('/api/web-subscribe-status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ open: webSubscribeGate.isOpen() });
});
router.put('/api/admin/web-subscribe', (req, res, next) => require('../services/admin_auth').requireAdminToken(req, res, next), (req, res) => {
    const open = req.body && req.body.open;
    if (typeof open !== 'boolean') return res.status(400).json({ error: 'open 은 true/false 여야 합니다.' });
    webSubscribeGate.setOpen(open);
    console.log('[Push/web] 웹 구독 받기 스위치 →', open ? '켬' : '끔');
    res.json({ ok: true, open: webSubscribeGate.isOpen() });
});

// 구독 취소 (삭제)
router.post('/api/unsubscribe', (req, res) => {
    const { endpoint } = req.body;
    if (!endpoint) return res.status(400).json({ error: 'Endpoint 누락' });

    try {
        // [2026-12-12] 종전에는 앱 구독 줄(subscription 없음)을 만나면 예외로 500 이었고, 지운 줄 수를 그대로 해지로 셌다.
        //   → 웹 줄만 보고, 해지는 「실제 수신자」가 줄어든 만큼만 센다(services/subscriber_audit.removeWebSub).
        subscriberAudit.removeWebSub(endpoint);
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: '취소 실패' });
    }
});

// ============================================================================
// 커스텀 푸시 발송 API (Broadcast + Personalized)
// ============================================================================
// ★2026-11-20 관리자 또는 서버 자신(자동 특보·태풍 푸시)만 — services/internal_push_auth.js. 종전에는 누구나 부를 수 있었다.
const { requireAdminOrInternal } = require('../services/internal_push_auth');
router.post('/api/push-custom', requireAdminOrInternal, async (req, res) => {
    const { title, content, targetZones, isManualGroupSend, payload, sendToAllSubscribers, adminToken, platform } = req.body;

    // 수동 그룹 발송 모드 (개인화 필터링 적용)
    if (isManualGroupSend && payload) {
        if (!payload.items || payload.items.length === 0) {
            return res.status(400).json({ error: '발송 데이터가 없습니다.' });
        }
    } else {
        if (!title || !content || !targetZones) {
            return res.status(400).json({ error: '제목, 내용, 발송 대상은 필수입니다.' });
        }
    }

    // [기기 종류 한정 2026-12-14] 관리자 「직접 발송」의 「안드로이드에게만」·「iOS에게만」 — platform 이 오면 그 묶음의 구독 줄에만 보낸다.
    //   사용자 원문: 「직접발송에서 구독자 전원에게 발송 외 IOS에게만 그리고 안드로이드에게만 발송하는 기능이 각각 있어야 할 것 같아.」
    //   모르는 값은 거절한다 — 조용히 무시하면 「iOS에게만」이라고 누른 글이 전원에게 나간다.
    //   자동 특보(isManualGroupSend)에는 쓰지 않는다(보내는 쪽이 platform 을 싣지 않는다) — 실려 오면 거절한다.
    if (platform !== undefined && (isManualGroupSend || (platform !== 'android' && platform !== 'ios'))) {
        return res.status(400).json({ error: "platform 은 'android' 또는 'ios' 여야 하고, 직접 발송에서만 씁니다." });
    }

    try {
        if (!fs.existsSync(SUBS_FILE)) {
            return res.status(404).json({ error: '구독자가 없습니다.' });
        }

        let subs = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8'));
        // 묶음 가르기는 관리자 「구독 현황」의 ANDROID·iOS 카드와 같은 함수(subscriber_audit.platformOf)를 쓴다 — 화면 숫자와 받는 사람이 어긋나지 않게.
        //   아래에서 subs 를 좁혀도 만료 구독 정리는 명단 파일을 다시 읽어 지우므로(subscriberAudit.removeDead) 다른 묶음의 구독 줄은 그대로 남는다.
        if (platform) subs = subs.filter(s => s && subscriberAudit.platformOf(s) === platform);

        // 관리자 테스트 모드: adminToken이 있으면 해당 토큰의 구독자로만 한정
        if (adminToken) {
            const originalCount = subs.length;
            subs = subs.filter(s => s.type === 'fcm' && s.token === adminToken);
            console.log(`🔧 [Push] 관리자 테스트 모드: ${originalCount}명 중 관리자 토큰 매칭 ${subs.length}명`);
            if (subs.length === 0) {
                return res.json({ success: true, successCount: 0, failCount: 0, message: '관리자 토큰과 일치하는 구독자가 없습니다.' });
            }
        }

        let successCount = 0;
        let failCount = 0;
        // [받은 사람 수 2026-12-10] successCount 는 「보낸 조각 수」다 — 긴 글을 (1/2)(2/2) 로 나눠 보내면 한 사람이 2로 세어진다.
        //   발송 이력의 「○○명」은 사람 수여야 하므로 한 조각이라도 받은 기기를 따로 센다(같은 기기는 1).
        //   없으면: 2026-12-10 16:05 해제 예정시각 연장이 두 조각으로 나가 이력에 「1284명」으로 적혔다(실제 받은 기기는 그 절반 남짓). 사용자 「왜 1300명에게 다나간거야?」
        let sentUsers = 0;
        // [못 받은 기기 수 2026-12-14] 보내려 했으나 받은 것으로 세지 못한 기기 수 — failCount 는 「실패한 조각 수」라 사람 수가 아니다(위 sentUsers 와 같은 까닭).
        let missedUsers = 0;
        let deadSubscriptionsFound = false;

        // [누름 기록 2026-12-14] 보내기 **직전**에 발송 번호를 만든다 — 아래에서 알림 주소 끝에 &sid=… 로 실려 나가고,
        //   사람이 알림을 누르면 화면이 그 번호를 서버에 알린다(client/js/push/push_tap_report.js → POST /api/push-open).
        //   사용자 원문(2026-12-14): 「특보 이후 접속현황, 사용자 이용률 등 … 현재보다 더 고도화된 통계시스템을 만들고 싶어」
        //   직전에 만드는 까닭: 먼저 받은 사람은 발송이 다 끝나기 전에 누른다 — 그때 서버가 그 번호를 이미 알아야 한다.
        //   ★번호를 못 만들어도 그대로 보낸다(sendId=null → 주소에 sid 없음). 통계 때문에 특보 알림이 막히면 안 된다.
        //   관리자 테스트 모드(adminToken)는 발송 기록을 남기지 않으므로 번호도 만들지 않는다.
        let sendId = null;
        if (!adminToken) {
            try {
                const grp = !!(isManualGroupSend && payload);
                sendId = pushOpenLog.beginSend({
                    max: subs.length,
                    src: String(req.body.type || 'manual'),
                    tid: grp ? String(payload.templateId || 'group') : 'custom',
                    alert: grp ? String(payload.typeName || '') + String(payload.level || '') : '',
                    tmRef: grp ? String((payload.items[0] && (payload.items[0].tmFc || payload.items[0].tmEf)) || '') : '',
                    title: grp ? '' : String(title || '')
                });
            } catch (sidErr) {
                sendId = null;
                console.error('⚠ [Push] 발송 번호를 만들지 못했다 — 번호 없이 그대로 보낸다(누름 통계에서만 빠진다):', sidErr && sidErr.message);
            }
        }

        // 배치 발송 (100명씩 끊어서 발송하여 메모리 절약)
        const BATCH_SIZE = 100;
        for (let i = 0; i < subs.length; i += BATCH_SIZE) {
            const batch = subs.slice(i, i + BATCH_SIZE);
            const batchPromises = batch.map(async (user) => {
                // 1. 전체 알림 수신 거부 확인
                if (user.options && user.options.master === false) return;

                let finalTitle = title;
                let finalBody = content;
                let shouldSend = false;
                let userFilteredItems = null;

                // 2. 모드별 처리
                if (isManualGroupSend && payload) {
                    // [개인화 모드]
                    // [구역 개편2 2026-11-28] 옛 앱이 저장한 「남해동부안쪽먼바다」 구독 = 지금 안쪽 + 중간(사용자 「이어받기 그대로」 — config/zone_split.legacyExpand)
                    userFilteredItems = getMatchedZones(require('../config/zone_split').legacyExpand(user), payload.items, user.options || {});
                    if (!userFilteredItems || userFilteredItems.length === 0) return;

                    // [작업2b] "특정관리해역 푸시 알림 허용" — 기본 ON.
                    //   명시적으로 childZones===false 인 사용자만 자식 한정사 미표시.
                    //   (토글 추가 이전 구독자는 키가 없으므로 기본 ON으로 동작 — 마이그레이션)
                    const showChildZones = !(user.options && user.options.childZones === false);
                    const generated = generateMessage({ ...payload, items: userFilteredItems, showChildZones });
                    // 연장 등에서 본문이 비면(예: childZones OFF + 자식 단독 연장) 미발송.
                    //   통보문 기준의 「딸린 구역만 격상·격하」 줄(childState.childOnly — 2026-12-09)도 여기서 걸린다:
                    //   종류 이름이 부모 격상·격하와 같아 아래 종류별 가름(childZones)으로는 못 가리므로, generateMessage 가 끈 사람의 글에서 그 줄을 빼고 그런 줄뿐이면 빈 글을 준다.
                    if (!generated.body || !generated.title) return;
                    finalTitle = generated.title;
                    finalBody = generated.body;
                    shouldSend = true;
                } else {
                    // [기존 커스텀 모드]
                    const sendAll = sendToAllSubscribers || targetZones.includes('전체 해역') || targetZones.includes('전체해역') || targetZones.includes('구독자 전원');
                    // [구역 분할 2026-11-26] 대상에 옛 이름을 적어도 전환 뒤에는 새 두 구역으로 본다(구독 쪽 expandToMinorZones 와 같은 규칙)
                    const zoneList = sendAll ? [] : require('../config/zone_split').splitNames(targetZones.split(',').map(z => z.trim()));

                    if (sendAll || (user.options && user.options.target === 'all')) {
                        shouldSend = true;
                    } else {
                        const expandedUserZones = expandToMinorZones(require('../config/zone_split').legacyExpand(user));   // 개편2 옛 구독 이어받기(위와 같다)
                        if (!expandedUserZones || expandedUserZones.length === 0) {
                            shouldSend = true;
                        } else {
                            const hasMatch = zoneList.some(tz => expandedUserZones.includes(tz));
                            shouldSend = hasMatch;
                        }
                    }
                }

                if (!shouldSend) return;

                // 3. 시나리오별 수신 설정 필터링 (announce/active/release/night)
                if (isManualGroupSend && payload) {
                    const opts = user.options || {};
                    const tid = payload.templateId;

                    // 발표 관련 (publish, 격상/격하 발표, 발효시각 변경)
                    //   child_time_ef_change(수정 #3 자식 단독 발효시각 변경)도 발표(announce) 계열.
                    if (opts.announce === false &&
                        ['publish', 'level_upgrade_publish', 'level_downgrade_publish', 'type_upgrade_publish', 'type_downgrade_publish', 'time_ef_change', 'child_time_ef_change', 'escalation', 'escalation_change'].includes(tid)) {   // type_* = 종류 격상/격하(풍랑경보→태풍주의보) — 2026-11-17 적대검증: 빠져 있어 「발표 알림 끔」 사용자에게도 갔다
                        return;
                    }
                    // 발효 관련 (active, 격상/격하 발효, 해제시각 변경)
                    //   child_time_yn_change(수정 #3 자식 단독 해제시각 변경)도 발효(active) 계열.
                    //   time_yn_confirm(§7.7.20 해제예고 확정)도 해제시각 계열 → active 토글 연동.
                    if (opts.active === false &&
                        ['active', 'level_upgrade_active', 'level_downgrade_active', 'type_upgrade_active', 'type_downgrade_active', 'time_yn_change', 'time_yn_confirm', 'child_time_yn_change'].includes(tid)) {
                        return;
                    }
                    // 해제 — 예비특보 취소(prelim_cancel)도 ✅ 해제 계열로 묶어 release 토글에 연동.
                    //   (이전엔 어떤 콘텐츠 토글에도 안 걸려 야간 외엔 무조건 발송되던 비대칭 해소.)
                    //   child_prelim_cancel(§7.7.19 자식 단독 예비 취소)도 동일하게 해제 계열.
                    if (opts.release === false && (tid === 'release' || tid === 'prelim_cancel' || tid === 'child_prelim_cancel' || tid === 'prelim_lapsed' || tid === 'child_prelim_lapsed')) {
                        return;
                    }
                    // [자식 독립 푸시] additional_active(추가 발효) / partial_release(일부 해제) /
                    //   child_prelim(자식 단독 예비 발표) / child_prelim_cancel(자식 단독 예비 취소 §7.7.19)
                    //   - 모두 자식(연안바다/평수구역) 전용 알림 → childZones OFF 사용자는 수신 안 함
                    //   - 추가 발효 ~ 발효 계열, 일부 해제 ~ 해제 계열, 자식 예비 발표/취소 ~ 발표/해제 계열 토글
                    if (['additional_active', 'partial_release', 'child_prelim', 'child_prelim_cancel', 'child_prelim_lapsed'].includes(tid) && opts.childZones === false) {
                        return;
                    }
                    // [자식 독립 푸시] child_time_ef_change/child_time_yn_change(수정 #3 자식 단독 시각 변경) →
                    //   자식(연안바다/평수구역) 전용 시각 변경 → childZones OFF 사용자는 수신 안 함
                    //   (additional_active/partial_release/child_prelim 과 동일 정책).
                    if (['child_time_ef_change', 'child_time_yn_change'].includes(tid) && opts.childZones === false) {
                        return;
                    }
                    // 자식 단독 예비 발표 = 발표(예비) → announce(발표 알림) 토글 OFF 면 미수신.
                    //   (부모 예비 발표 publish 와 동일하게 '발표' 계열로 묶음 — 정확한 구독자군 선택.)
                    if (opts.announce === false && tid === 'child_prelim') {
                        return;
                    }
                    if (opts.active === false && tid === 'additional_active') {
                        return;
                    }
                    if (opts.release === false && tid === 'partial_release') {
                        return;
                    }
                    // 연장: 발효예정연장 ~ 발표(announce) 계열, 해제예정연장 ~ 발효(active) 계열
                    if (opts.announce === false && tid === 'ef_extend') {
                        return;
                    }
                    if (opts.active === false && tid === 'yn_extend') {
                        return;
                    }
                    // 야간 수신 거부 (KST 23:00 ~ 07:00) — UI 라벨과 일치
                    if (opts.night === false) {
                        const kstHour = (new Date().getUTCHours() + 9) % 24;
                        if (kstHour >= 23 || kstHour < 7) {
                            return;
                        }
                    }
                }

                try {
                    // URL 파라미터 구성 (개인화 정보 포함)
                    const params = new URLSearchParams();
                    // [격상 가능성 2026-12-05] 이 푸시는 「특보 발생」 팝업을 띄우지 않고 그 해역 카드를 연다 — popup·alertType 을 넣지 않는다
                    //   (없으면: 이 갈래를 모르는 옛 화면 코드가 「…에 풍랑경보가 발생했습니다」 팝업을 띄운다). client/fix_popup_logic.js checkForPushPopup 이 status 로 읽는다.
                    const isEscalation = isManualGroupSend && payload && (payload.templateId === 'escalation' || payload.templateId === 'escalation_change');
                    if (isEscalation) {
                        params.append('status', payload.templateId);
                        params.append('zones', userFilteredItems.flatMap(i => i.zones).join(','));
                    } else params.append('popup', 'true');
                    if (isManualGroupSend && payload && !isEscalation) {
                        const fullAlertType = (payload.typeName || '') + (payload.level ? payload.level : '');
                        params.append('alertType', fullAlertType);
                        //   「예고시간 지남」은 누르면 예비 취소와 똑같이 움직인다(팝업 없음) — 새 이름을 그대로 넣으면 아직 새로 받지 않은 옛 화면이 「…가 발생했습니다」 팝업을 띄운다(fix_popup_logic.js 의 생략 목록에 없는 이름).
                        params.append('status', payload.templateId.replace(/prelim_lapsed$/, 'prelim_cancel'));
                        params.append('tmFc', payload.items[0].tmFc || '');
                        params.append('tmEf', payload.items[0].tmEf || '');
                        params.append('tmYn', payload.items[0].tmYn || '');
                        params.append('zones', userFilteredItems.flatMap(i => i.zones).join(','));
                    }
                    // [누름 기록 2026-12-14] 발송 번호 — 맨 끝에 붙인다(앞의 주소 꼴은 종전 그대로). 화면 쪽은 모르는 칸을 읽지 않는다.
                    if (sendId) params.append('sid', String(sendId));
                    const BASE_URL = 'https://seagnal-server.fly.dev';
                    const url = `${BASE_URL}/?tab=weather-alert-section&${params.toString()}`;

                    // [본문 분할] 여러 해역(ㅇ 블록)을 담아 길어질 수 있는 계열은 본문이 한도를
                    //   넘으면 (n/N) 으로 나눠 다건 발송. 짧으면 paginateByZoneBlocks 가 그대로
                    //   1건을 반환하므로 기존과 동일. 동일 url(딥링크) 공유.
                    //   [2026-07-13 실사고] 당초 ef_extend/yn_extend 에만 걸려 있어, 전국 구독자가
                    //   여러 해역 동시 "발표"(publish)를 받을 때 본문이 잘려 "..." 로 표시되던
                    //   문제 — 다해역 블록 본문을 만드는 전 계열로 명시 확장(B안).
                    const PAGINATE_TIDS = [
                        'publish', 'active', 'release',
                        'additional_active', 'partial_release',
                        'prelim_cancel', 'child_prelim', 'child_prelim_cancel',
                        'prelim_lapsed', 'child_prelim_lapsed',
                        'level_upgrade_publish', 'level_upgrade_active',
                        'level_downgrade_publish', 'level_downgrade_active',
                        'type_upgrade_publish', 'type_upgrade_active',
                        'type_downgrade_publish', 'type_downgrade_active',
                        'time_ef_change', 'time_yn_change',
                        'child_time_ef_change', 'child_time_yn_change',
                        'time_yn_confirm',
                        'ef_extend', 'yn_extend',
                        'escalation', 'escalation_change'   // 격상 가능성 — 시점이 다른 해역 3~4곳이면 165자를 넘는다(끝줄 ※ 는 마지막 쪽에 붙는다)
                    ];
                    const shouldPaginate = isManualGroupSend && payload &&
                        PAGINATE_TIDS.includes(payload.templateId);
                    const parts = shouldPaginate
                        ? paginateByZoneBlocks(finalTitle, finalBody)
                        : [{ title: finalTitle, body: finalBody }];

                    // [로깅 컨텍스트] 토큰별·조각별 발송 결과 추적용 식별자.
                    const dbgTid = (isManualGroupSend && payload) ? (payload.templateId || 'group') : 'custom';
                    let gotOne = false;   // 이 기기가 한 조각이라도 받았나(받은 사람 수 — 위 sentUsers)

                    if (user.type === 'fcm' && user.token) {
                        // [Lazy] 여기서 처음으로 firebase-admin 이 로딩되고 initializeApp 이 호출됨
                        const admin = getAdmin();
                        if (admin && admin.apps.length > 0) {
                            const tok = _maskTok(user.token);
                            for (let pi = 0; pi < parts.length; pi++) {
                                const part = parts[pi];
                                const msg = {
                                    token: user.token,
                                    notification: { title: part.title, body: part.body },
                                    data: { url: url, type: isManualGroupSend ? 'manual_group' : 'custom_push' },
                                    android: { priority: 'high' },
                                    apns: { headers: { 'apns-priority': '10' } }
                                };
                                // 일시적 오류 재시도 + 토큰/조각 단위 결과 로깅 (messageId/code).
                                const r = await _sendFcmPart(admin, msg, { tok, tid: dbgTid, part: `${pi + 1}/${parts.length}` });
                                if (r.ok) {
                                    successCount++;
                                    gotOne = true;
                                } else {
                                    failCount++;
                                    if (r.dead) {
                                        user._isDead = true;
                                        deadSubscriptionsFound = true;
                                        break;
                                    }
                                }
                            }
                        }
                    } else if (user.subscription) {
                        const ep = _maskTok(user.subscription && user.subscription.endpoint);
                        for (let pi = 0; pi < parts.length; pi++) {
                            const part = parts[pi];
                            const pushPayload = JSON.stringify({ title: part.title, body: part.body, url: url });
                            // [Lazy] 첫 호출 시 web-push 로딩 + VAPID 설정
                            const webpush = getWebPush();
                            if (!webpush) {
                                failCount++;
                                console.error(`[Push/web] FAIL ep=${ep} tid=${dbgTid} part=${pi + 1}/${parts.length} msg=web-push SDK 사용 불가`);
                                break;
                            }
                            const r = await _sendWebPushPart(webpush, user.subscription, pushPayload, { tok: ep, tid: dbgTid, part: `${pi + 1}/${parts.length}` });
                            if (r.ok) {
                                successCount++;
                                gotOne = true;
                            } else {
                                failCount++;
                                if (r.dead) {
                                    user._isDead = true;
                                    deadSubscriptionsFound = true;
                                    break;
                                }
                            }
                        }
                    }
                    if (gotOne) sentUsers++; else missedUsers++;
                } catch (e) {
                    failCount++;
                    missedUsers++;
                }
            });

            await Promise.all(batchPromises);
        }

        // 만료된 구독자 정리 (관리자 테스트 모드에서는 실제 구독 파일 건드리지 않음)
        if (deadSubscriptionsFound && !adminToken) {
            // 지우기·사건 기록은 services/subscriber_audit.js removeDead 가 한다(매일 점검과 같은 기준).
            const deadTokens = new Set(subs.filter(u => u._isDead).map(u => u.type === 'fcm' ? u.token : (u.subscription ? u.subscription.endpoint : null)));
            //   ★정리에 실패해도 「보냈다」고 답한다(독립 검토 2026-12-06) — 여기도 「보낸 뒤」다. 없으면: 저장 공간이 꽉 찬 채 만료 토큰이 하나라도 있으면
            //   500 → push_sender 가 pending 에 넣어 매 주기 같은 푸시를 다시 보낸다(만료 토큰이 안 지워지니 계속). 못 지운 구독은 매일 점검(subscriber_audit)이 다시 본다.
            try {
                const rm = subscriberAudit.removeDead(deadTokens);
                console.log(`🧹 [Push/Manual] 만료된 구독 데이터 ${rm.removed}건 정리 완료`);
            } catch (deadErr) {
                console.error('⚠ [Push] 발송은 끝났으나 만료 구독 정리 실패 — 다시 보내지 않도록 계속한다:', deadErr && deadErr.message);
            }
        }

        // 관리자 테스트 모드에서는 히스토리 기록 생략
        if (adminToken) {
            console.log(`🔧 [Push] 관리자 테스트 모드 발송 완료: 성공 ${successCount}, 실패 ${failCount}`);
            return res.json({ success: true, successCount, failCount, testMode: true });
        }

        // [History Save]
        //   ★여기서 실패해도 「보냈다」고 답한다(2026-12-06, 사용자 확정 "고치자"). 푸시는 위에서 이미 휴대폰으로 나갔다.
        //   종전에는 기록 파일이 깨졌거나(JSON.parse) 저장이 막히면(writeFileSync) 바깥 catch 로 빠져 500 으로 답했고,
        //   push_sender.sendToApi 가 그것을 「못 보냈다」로 읽어 pending 에 넣은 뒤 24시간 동안 매 주기 같은 푸시를 다시 보냈다.
        //   이 길은 깨진 기록 파일을 덮어쓰지 않는다(다만 위치기반·태풍 반경 발송의 recordHistory 는 깨진 파일을 빈 목록으로 보고 새로 쓴다 — 기존 동작).
        //   기록을 못 남긴 것은 서버 로그와 응답의 historySaved:false 로 알린다(관리자가 직접 보낸 때는 화면 알림에 한 줄).
        let historySaved = true;
        try {
            let histTitle = title;
            let histContent = content;
            let histTarget = targetZones;

            if (isManualGroupSend && payload) {
                //   기록에는 「딸린 구역 알림」을 켠 사용자(기본값)가 받은 글을 적는다(showChildZones — 위 사용자별 발송과 같은 표시).
                //   없으면 딸린 구역 전용 종류(child_prelim_cancel·child_time_*)·딸린 구역만 연장된 묶음은 빈 글이 되고(끈 사용자에게 안 보내려는 장치),
                //   일부 해제·추가 발효·추가 발표는 「(…만 해제)」 괄호가 빠져 큰 해역 전체로 읽힌다 — 운영 2026-12-05~07 빈 기록 4건, 사용자 "빈제목 고쳐"(2026-12-08).
                const gen = generateMessage({ ...payload, showChildZones: true });
                histTitle = gen.title;
                histContent = gen.body;
                histTarget = payload.items.flatMap(i => i.zones).join(', ');
            }

            let history = [];
            if (fs.existsSync(HISTORY_FILE)) {
                history = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
            }

            const kstDate = new Date(Date.now() + (9 * 60 * 60 * 1000));
            const timeStr = kstDate.toISOString().replace('T', ' ').substring(2, 16).replace(/-/g, '.');

            const newLog = {
                id: Date.now() + Math.floor(Math.random() * 1000),
                sid: sendId || undefined,   // 발송 번호(2026-12-14) — 발송 장부·누름 기록(services/push_open_log.js)과 이 줄을 잇는 열쇠. id 는 종전대로 「다 보낸 뒤의 시각」이다(services/bulletin_journal 이 id 를 보낸 차례로 읽는다)
                time: timeStr,
                title: histTitle,
                content: histContent,
                target: histTarget,
                count: sentUsers,   // 받은 기기 수(화면의 「○○명」) — 나눠 보낸 조각 수(successCount)가 아니다
                missed: missedUsers,   // 못 받은 기기 수(2026-12-14) — 이 칸이 없는 옛 줄은 「모름」이다(0 이 아니다)
                status: 'sent',
                type: req.body.type || 'manual',
                tab: isManualGroupSend
                    ? (payload.templateId && (payload.templateId.startsWith('level_') || payload.templateId.startsWith('type_'))   // 격상 가능성 안내(escalation…)는 여기 넣지 않는다 — 관리자 「격상/격하」 카드가 태풍 격상을 「발송완료」로 잘못 본다(독립 검토 2026-12-05)도 이 탭(2026-12-05) · 종류 격상/격하도 관리자 「격상/격하」 탭으로(2026-11-17)
                        ? 'level'
                        : (['time_ef_change', 'time_yn_change', 'child_time_ef_change', 'child_time_yn_change'].includes(payload.templateId)
                            ? 'change-time'
                            : (payload.templateId || 'active')))
                    : 'custom',
                tmRef: isManualGroupSend ? (payload.items[0].tmFc || payload.items[0].tmEf || '') : ''
            };
            history.unshift(newLog);
            if (history.length > 500) history = history.slice(0, 500);
            fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2));
        } catch (histErr) {
            historySaved = false;
            console.error('⚠ [Push] 발송은 끝났으나 발송 기록 저장 실패 — 다시 보내지 않도록 성공으로 답한다:', histErr && histErr.message);
        }

        // [push_counter] 누적 카운터 증가 — history 500 한도 우회.
        try {
            pushCounter.incrementSend(sentUsers || 0);   // 누적도 받은 기기 수로(push_counter.incrementSend 의 뜻 = 「도달한 수신자 수」)
        } catch (_e) { /* counter 실패 무시 */ }

        // [누름 기록 2026-12-14] 발송 장부에 「끝났다 — 받은 기기 수·못 받은 기기 수」를 적는다. 위 발송 기록 저장이 실패했어도 적는다(서로 다른 파일).
        //   여기서 실패해도 「보냈다」고 답한다(위 History Save 와 같은 까닭 — 500 이면 push_sender 가 같은 푸시를 다시 보낸다).
        if (sendId) {
            try { pushOpenLog.endSend(sendId, { count: sentUsers, missed: missedUsers }); }
            catch (endErr) { console.error('⚠ [Push] 발송은 끝났으나 발송 장부 마무리 실패 — 다시 보내지 않도록 계속한다:', endErr && endErr.message); }
        }

        // [발송 요약] 성공/실패 집계 — 토큰별 상세는 위 [Push/send]·[Push/web] 로그 참조.
        console.log(`[Push/summary] tid=${isManualGroupSend && payload ? (payload.templateId || 'group') : 'custom'} success=${successCount} fail=${failCount}`);

        // successCount = 보낸 조각 수(종전 뜻 그대로 — 관리자 화면의 「성공: N건」) · sentUsers = 받은 기기 수(이력의 「○○명」)
        res.json(historySaved ? { success: true, successCount, failCount, sentUsers } : { success: true, successCount, failCount, sentUsers, historySaved: false });
    } catch (e) {
        console.error('커스텀 푸시 발송 실패:', e);
        res.status(500).json({ error: e.message });
    }
});

// ============================================================================
// 시험 발송 — 이 휴대폰 한 대에만 (관리자 전용, 2026-11-20 사용자 확정)
// ============================================================================
//   관리자 센터 「직접 발송」의 "이 휴대폰에만 보내기(시험)" 가 부른다.
//   - 구독자 목록을 읽지 않는다. 요청에 실린 푸시 주소(token) **한 개**에만 한 통을 보낸다
//     (services/push_device_test.js — 여러 사람에게 나갈 길이 없다).
//   - 푸시 모양은 위 `/api/push-custom` 의 일반 발송과 같다(채널 지정 없음 → 새 앱의 기본 채널=헤드업).
//   - delaySec(0~60): 서버가 그만큼 기다렸다 보낸다 — 누른 뒤 앱을 끄고 "꺼진 상태"를 시험하려는 것.
//   - 이 라우터는 routes/admin.js 보다 먼저 붙으므로(server.js) 그쪽 일괄 인증을 지나지 않는다 → 여기서 직접 건다.
//   - 발송 이력·누적 집계에는 남기지 않는다(시험).
router.post('/api/admin/push-test-device',
    (req, res, next) => require('../services/admin_auth').requireAdminToken(req, res, next),
    async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        try {
            const deviceTest = require('../services/push_device_test');
            const v = deviceTest.validate(req.body);
            if (!v.ok) return res.status(400).json({ success: false, error: v.error });
            const admin = getAdmin();
            if (!admin || !admin.apps || admin.apps.length === 0) {
                return res.status(503).json({ success: false, error: '푸시 서비스(Firebase)가 준비되지 않았습니다.' });
            }
            const tok = _maskTok(v.token);
            const out = await deviceTest.sendToDevice(v, {
                send: (msg) => _sendFcmPart(admin, msg, { tok, tid: 'test_device', part: '1/1' }),
            });
            console.log(`[Push/test-device] tok=${tok} delay=${v.delaySec}s → ${out.scheduled ? '예약' : (out.success ? '성공' : '실패')}`);
            return res.status(out.success ? 200 : 502).json(out);
        } catch (e) {
            console.error('[Push/test-device] 오류:', e && e.message);
            return res.status(500).json({ success: false, error: e.message });
        }
    });

// ============================================================================
// [임시] 자동 푸시 경로 점검 — POST /api/admin/push-auto-path-check (2026-11-20, 사용자 「자동 푸시 경로 점검 버튼 임시로 만들어보자.」)
// ============================================================================
//   자동 특보·태풍 푸시가 쓰는 길(내부 열쇠)이 운영 서버에서 열리는지 본다(services/push_auto_path_check.js).
//   - 특보 길: 이 휴대폰 한 대에만 실제로 보낸다(push-custom 관리자 테스트 모드 — 발송 기록 없음).
//   - 태풍 길: 제목·본문 없이 불러 문지기만 본다(400 = 통과, 401 = 막힘) — 발송 없음.
//   - 관리자 열쇠가 있어야 부를 수 있다. 확인이 끝나면 이 라우트·서비스·버튼을 지워도 된다.
router.post('/api/admin/push-auto-path-check',
    (req, res, next) => require('../services/admin_auth').requireAdminToken(req, res, next),
    async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        try {
            const check = require('../services/push_auto_path_check');
            const v = check.validate(req.body && req.body.token);
            if (!v.ok) return res.status(400).json({ ok: false, error: v.error });
            const out = await check.run(v.token, { fetchImpl: fetch, headers: require('../services/internal_push_auth').internalHeaders });
            console.log(`[Push/auto-path-check] tok=${_maskTok(v.token)} 특보길=${out.custom && out.custom.status} 태풍길=${out.typhoon && out.typhoon.status}`);
            return res.json(out);
        } catch (e) {
            console.error('[Push/auto-path-check] 오류:', e && e.message);
            return res.status(500).json({ ok: false, error: e.message });
        }
    });

// [2026-12-14] 여기 있던 「웹 푸시 관리자 시험」 창구 다섯(/api/admin/web-push-test/devices|register|unregister|send · /api/web-push-test/ack)과
//   시험 기기 명단(services/web_push_test.js)은 뺐다 — 사용자 원문: 「카드 자체를 없애자고 했었잖아 ? 제대로 로직이 짜져서 더이상 오류가
//   발생하지 않는다면 더이상 필요없는 카드 아니니 ?」. 아이폰·아이패드 웹 푸시는 위 /api/subscribe(실제 명단)로 받는다.
//   운영 볼륨에 남은 data/web_push_test_devices.json 은 이제 아무도 읽지 않는다. 지나온 일: client/js/push/web_push.guide.md

// ============================================================================
// 태풍 발생/소멸 푸시 발송 API (전국 단위 브로드캐스트)
// ============================================================================
//   - services/typhoon_notifier.js 가 호출. 특보(zone 기반 개인화)와 달리
//     구역 매칭 없이 "옵트인 전원"에게 보낸다.
//   - 수신 대상: master ON + options.typhoon === true (기본 OFF — 옵트인: 켠 사람만 수신)
//   - 야간 차단은 호출부(notifier)가 코호트로 결정하므로 여기서 시간대 판정은 하지 않는다.
//       nightCohort 'on'  → 야간수신 ON 사용자만 (야간 즉시 발송)
//       nightCohort 'off' → 야간수신 OFF 사용자만 (아침 보류분 발송)
//       (없음)            → 전원(옵트인) (주간 발송)
router.post('/api/push-typhoon', requireAdminOrInternal, async (req, res) => {
    const { title, body, url, nightCohort } = req.body || {};
    if (!title || !body) return res.status(400).json({ error: 'title/body required' });
    let linkUrl = url || '/?assistant=ocean&layer=typhoon';

    try {
        if (!fs.existsSync(SUBS_FILE)) return res.json({ success: true, successCount: 0, failCount: 0 });
        const subs = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8'));

        // [누름 기록 2026-12-14] 보내기 직전에 발송 번호를 만들어 알림 주소 끝에 붙인다(/api/push-custom 과 같다 — 그쪽 설명 참고).
        //   ★번호를 못 만들어도 그대로 보낸다(주소는 종전 그대로).
        let sendId = null;
        try {
            sendId = pushOpenLog.beginSend({ max: subs.length, src: 'auto', tid: 'typhoon', title: String(title) });
            linkUrl = pushOpenLog.withSid(linkUrl, sendId);
        } catch (sidErr) {
            sendId = null;
            console.error('⚠ [Push/Typhoon] 발송 번호를 만들지 못했다 — 번호 없이 그대로 보낸다(누름 통계에서만 빠진다):', sidErr && sidErr.message);
        }

        let successCount = 0, failCount = 0, deadSubscriptionsFound = false;
        const BATCH_SIZE = 100;
        for (let i = 0; i < subs.length; i += BATCH_SIZE) {
            const batch = subs.slice(i, i + BATCH_SIZE);
            await Promise.all(batch.map(async (user) => {
                const o = user.options || {};
                if (o.master === false) return;          // 전체 알림 OFF
                if (o.typhoon !== true) return;           // 태풍 알림 OFF (기본 OFF — 옵트인: 켠 사람만)
                if (nightCohort === 'on' && o.night === false) return;   // 야간 OFF 제외
                if (nightCohort === 'off' && o.night !== false) return;  // 야간 ON 제외
                try {
                    // 태풍은 단건 발송(분할 없음) → part='1/1', tid='typhoon'.
                    //   custom push 경로와 동일하게 _sendFcmPart/_sendWebPushPart 로
                    //   일시적 오류 재시도 + 토큰/조각 단위 결과 로깅을 적용한다.
                    //   (이전엔 침묵 catch 로 토큰무효 외 모든 오류가 로그/재시도 없이 묻혔음.)
                    //   dead-token 즉시 정리 동작은 보존.
                    if (user.type === 'fcm' && user.token) {
                        const admin = getAdmin();
                        if (admin && admin.apps.length > 0) {
                            const tok = _maskTok(user.token);
                            const msg = {
                                token: user.token,
                                notification: { title, body },
                                data: { url: linkUrl, type: 'typhoon' },
                                android: { priority: 'high' },
                                apns: { headers: { 'apns-priority': '10' } }
                            };
                            const r = await _sendFcmPart(admin, msg, { tok, tid: 'typhoon', part: '1/1' });
                            if (r.ok) {
                                successCount++;
                            } else {
                                failCount++;
                                if (r.dead) { user._isDead = true; deadSubscriptionsFound = true; }
                            }
                        }
                    } else if (user.subscription) {
                        const ep = _maskTok(user.subscription && user.subscription.endpoint);
                        const webpush = getWebPush();
                        if (!webpush) {
                            failCount++;
                            console.error(`[Push/web] FAIL ep=${ep} tid=typhoon part=1/1 msg=web-push SDK 사용 불가`);
                        } else {
                            const pushPayload = JSON.stringify({ title, body, url: linkUrl });
                            const r = await _sendWebPushPart(webpush, user.subscription, pushPayload, { tok: ep, tid: 'typhoon', part: '1/1' });
                            if (r.ok) {
                                successCount++;
                            } else {
                                failCount++;
                                if (r.dead) { user._isDead = true; deadSubscriptionsFound = true; }
                            }
                        }
                    }
                } catch (e) { failCount++; }
            }));
        }

        // 만료 토큰 정리 (push-custom 과 동일 패턴)
        if (deadSubscriptionsFound) {
            const deadIds = new Set(subs.filter(u => u._isDead).map(u => u.type === 'fcm' ? u.token : (u.subscription ? u.subscription.endpoint : null)));
            // ★종전에는 발송 시작 때 읽은 명단으로 덮어써, 발송 도중 들어온 새 구독이 지워질 수 있었다.
            //   removeDead 는 명단을 지금 다시 읽어 지운다.
            const rm = subscriberAudit.removeDead(deadIds);
            if (rm.removed > 0) console.log(`🧹 [Push/Typhoon] 만료된 구독 ${rm.removed}건 정리`);
        }

        // 이력 기록 (관리자 발송 이력 탭에 노출)
        try {
            let history = fs.existsSync(HISTORY_FILE) ? JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8')) : [];
            const kstDate = new Date(Date.now() + (9 * 60 * 60 * 1000));
            const timeStr = kstDate.toISOString().replace('T', ' ').substring(2, 16).replace(/-/g, '.');
            history.unshift({
                id: Date.now() + Math.floor(Math.random() * 1000), time: timeStr,
                sid: sendId || undefined,   // 발송 번호(services/push_open_log.js) — id 는 종전 그대로
                // target 은 비움 — 태풍은 해역 단위가 아니므로 이력의 "해역별 구독자 수" 패널 미표시.
                title, content: body, target: '', count: successCount,
                status: 'sent', type: 'auto', tab: 'typhoon', tmRef: ''
            });
            if (history.length > 500) history = history.slice(0, 500);
            fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2));
        } catch (_e) { /* 이력 실패는 무시 */ }
        try { pushCounter.incrementSend(successCount || 0); } catch (_e) { /* noop */ }
        // [누름 기록 2026-12-14] 발송 장부 마무리 — 태풍은 한 기기에 한 통이라 성공 수 = 받은 기기 수, 실패 수 = 못 받은 기기 수.
        if (sendId) {
            try { pushOpenLog.endSend(sendId, { count: successCount, missed: failCount }); }
            catch (endErr) { console.error('⚠ [Push/Typhoon] 발송은 끝났으나 발송 장부 마무리 실패:', endErr && endErr.message); }
        }

        res.json({ success: true, successCount, failCount });
    } catch (e) {
        console.error('태풍 푸시 발송 실패:', e);
        res.status(500).json({ error: e.message });
    }
});

// ============================================================================
// 푸시 이력 관리 API
// ============================================================================

// 이력 조회
// - 기본(쿼리 page 없음): 전체 배열을 그대로 반환 (하위호환 — 기존 호출자 영향 없음)
// - page 쿼리 있을 때: { data, pagination } 형태로 반환
//   (정렬은 항상 id 역순(최신 우선) — 기존 데이터는 unshift 로 이미 최신순이지만
//    안전을 위해 명시적으로 정렬)
// ★2026-12-14 조회도 관리자(또는 서버 자신)만 — 통계·발송 기록을 누구나 읽을 수 있었다. 부르는 곳은 전부 관리자 화면이다(admin.js fetch 래퍼가 열쇠를 붙인다).
router.get('/api/push-history', requireAdminOrInternal, (req, res) => {
    try {
        let history = [];
        if (fs.existsSync(HISTORY_FILE)) {
            history = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
        }

        // 최신순 정렬 (id 가 Date.now 기반이라 큰 값일수록 최신)
        if (Array.isArray(history)) {
            history.sort((a, b) => (b.id || 0) - (a.id || 0));
        }

        // 페이지네이션 요청 여부
        const hasPageQuery = Object.prototype.hasOwnProperty.call(req.query, 'page');
        if (!hasPageQuery) {
            // 하위호환: 기존처럼 raw array 반환
            return res.json(history);
        }

        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 20));
        const total = history.length;
        const totalPages = Math.max(1, Math.ceil(total / limit));
        const start = (page - 1) * limit;
        const data = history.slice(start, start + limit);

        res.json({
            data,
            pagination: { page, limit, total, totalPages }
        });
    } catch (e) {
        res.status(500).json({ error: '이력 조회 실패' });
    }
});

// 이력 삭제 (개별)
router.delete('/api/push-history/:id', requireAdminOrInternal, (req, res) => {
    try {
        const id = parseInt(req.params.id);
        if (!fs.existsSync(HISTORY_FILE)) return res.json({ success: true });

        let history = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
        history = history.filter(h => h.id !== id);
        fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2));
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: '삭제 실패' });
    }
});

// 이력 삭제 (전체 또는 선택)
router.delete('/api/push-history', requireAdminOrInternal, (req, res) => {
    try {
        const { ids } = req.body;

        if (!ids) {
            fs.writeFileSync(HISTORY_FILE, JSON.stringify([], null, 2));
        } else {
            let history = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
            history = history.filter(h => !ids.includes(h.id));
            fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2));
        }
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: '삭제 실패' });
    }
});

// ============================================================================
// [push_counter] 누적 푸시 발송 카운터 조회 (500 한도 우회)
// ============================================================================
// push_history 는 500건으로 capped 되어 admin UI 의 "총 N회 M개" 표시가
// 500 이상으로 증가하지 않는 문제를 해결.
//
// 응답: { totalSends: 12345, totalCount: 98765 }
//   - totalSends: 발송 cycle 수 (모든 push 경로 통합)
//   - totalCount: 발송된 push 총 개수 (수신자 수 합산)
//
// 부팅 시 counter 파일이 없으면 기존 push_history.json 으로부터 1회 마이그레이션.
// ★2026-12-14 조회도 관리자(또는 서버 자신)만 — 통계·발송 기록을 누구나 읽을 수 있었다. 부르는 곳은 전부 관리자 화면이다(admin.js fetch 래퍼가 열쇠를 붙인다).
router.get('/api/push-counter', requireAdminOrInternal, (req, res) => {
    try {
        const c = pushCounter.get();
        res.json(c);
    } catch (e) {
        console.error('[push-counter] 조회 실패:', e && e.message);
        res.status(500).json({ error: '조회 실패' });
    }
});

// ============================================================================
// 구독자 통계 API (해역별 구독자 수, 총 구독자 수 등)
// ============================================================================

/**
 * GET /api/push-subscriber-stats
 *
 * 해역별 구독자 수와 전체 통계를 반환합니다.
 * 관리자 센터의 여러 화면에서 사용됩니다:
 * - 발송 이력: 해역별 현재 구독자 수 표시
 * - 직접 발송: 해역 선택 시 각 해역 옆에 구독자 수 표시
 * - 이용자 현황 탭: 전체 구독자 분포 표시
 *
 * [응답 형식]
 * {
 *   totalSubscribers: 501,       // 전체 구독자 수
 *   fcmCount: 312,               // FCM(앱) 구독자 수
 *   webCount: 189,               // Web Push(브라우저) 구독자 수
 *   platforms: { android: {total, active, masterOff, osBlocked, recent30}, ios: {…} },  // 설치 앱 / 아이폰·아이패드 홈 화면 앱 따로
 *   typhoonOptIn: 87,            // 태풍 생성/소멸 알림 수신자 수 (master ON + options.typhoon === true)
 *   zoneCounts: {                // 소분류 해역별 구독자 수 (35개)
 *     "강원북부앞바다": 480,
 *     "제주도서부앞바다": 485,
 *     ...
 *   }
 * }
 *
 * [연계]
 * - services/push_helpers.js → expandToMinorZones()로 대/중분류를 소분류로 확장
 * - js/alert_push.js → 직접 발송 탭에서 이 API를 호출하여 구독자 수 표시
 * - js/admin.js → 이용자 현황 탭에서 이 API를 호출
 */
// ★2026-12-14 조회도 관리자(또는 서버 자신)만 — 통계·발송 기록을 누구나 읽을 수 있었다. 부르는 곳은 전부 관리자 화면이다(admin.js fetch 래퍼가 열쇠를 붙인다).
router.get('/api/push-subscriber-stats', requireAdminOrInternal, (req, res) => {
    try {
        // 1. 구독자 파일 읽기
        let subs = [];
        if (fs.existsSync(SUBS_FILE)) {
            subs = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8'));
        }

        // 2. FCM / Web Push 구분 카운트
        let fcmCount = 0;
        let webCount = 0;

        // 태풍 생성/소멸 알림 수신 가능자 카운트.
        //   /api/push-typhoon 발송 필터(master ON + typhoon 옵트인)와 동일한 조건으로 세어
        //   "실제로 태풍 푸시를 받을 사람 수"와 일치시킨다. (태풍은 해역 무관 전국 단위)
        let typhoonOptIn = 0;

        // 3. 소분류 해역별 구독자 수 집계
        //    - 각 구독자의 zones 배열을 소분류(35개)로 확장
        //    - zones가 비어있으면 "모든 해역 수신" → 35개 전부에 카운트
        const zoneCounts = {};

        // ZONE_HIERARCHY에서 전체 소분류 목록 추출 (초기값 0으로 세팅)
        const { ZONE_HIERARCHY } = require('../services/push_helpers');
        const allMinorZones = [];
        for (const major of Object.values(ZONE_HIERARCHY)) {
            for (const minors of Object.values(major)) {
                minors.forEach(z => allMinorZones.push(z));
            }
        }
        allMinorZones.forEach(z => { zoneCounts[z] = 0; });

        subs.forEach(sub => {
            // FCM/Web 구분
            if (sub.type === 'fcm') fcmCount++;
            else webCount++;

            // 태풍 알림 수신 가능 여부 (발송 필터와 동일 조건)
            const o = sub.options || {};
            if (o.master !== false && o.typhoon === true) typhoonOptIn++;

            // 해역 확장: 빈 배열이거나 target='all'이면 전체 해역 구독으로 간주
            const isAllZones = (!sub.zones || sub.zones.length === 0) ||
                               (sub.options && sub.options.target === 'all');

            if (isAllZones) {
                // 전체 해역 구독자 → 모든 소분류에 +1
                allMinorZones.forEach(z => { zoneCounts[z]++; });
            } else {
                // 개별 해역 구독자 → 소분류로 확장하여 해당 해역에만 +1
                const expanded = expandToMinorZones(require('../config/zone_split').legacyExpand(sub));   // 개편2 옛 구독 이어받기(발송과 같은 규칙으로 센다)
                expanded.forEach(z => {
                    if (zoneCounts[z] !== undefined) zoneCounts[z]++;
                });
            }
        });

        // [2026-11-18] 「실제 수신자」 = 알림 켬 + 같은 기기는 1명. 등록 기기 수(totalSubscribers)와 따로 준다.
        const counts = subscriberAudit.countSubscribers(subs);
        res.json({
            totalSubscribers: subs.length,
            activeSubscribers: counts.active,   // 실제 수신자(화면의 큰 숫자·증감 기준)
            masterOffCount: counts.masterOff,   // 앱에서 알림을 끈 기기
            osBlockedCount: counts.osBlocked,   // 앱에서는 켰지만 폰 권한이 꺼졌다고 알려 온 기기
            recent30Count: counts.recent30,     // 실제 수신자 중 최근 30일 안에 앱을 연 사람
            platforms: counts.byPlatform,       // { android:{total,active,masterOff,osBlocked,recent30}, ios:{…} } — 관리자 「구독 현황」 ANDROID·iOS 카드
            fcmCount,
            webCount,
            typhoonOptIn,
            zoneCounts
        });
    } catch (e) {
        console.error('구독자 통계 조회 실패:', e);
        res.status(500).json({ error: '통계 조회 실패' });
    }
});

// ============================================================================
// 구독자 일별 스냅샷 이력 조회 API
// ============================================================================

/**
 * 구독자 증감 추이를 분석하기 위한 일별 스냅샷 데이터를 반환합니다.
 *
 * [응답 형태]
 * {
 *   "2026-04-05": { "total": 690, "fcm": 690, "web": 0 },
 *   "2026-04-04": { "total": 678, "fcm": 678, "web": 0 },
 *   ...
 * }
 *
 * [연계]
 * - services/subscriber_snapshot.js → takeSnapshot()이 이 데이터를 매일 기록
 * - js/admin.js → renderSubscriberTab()에서 이 API를 호출하여 추이 차트/증감 카드 표시
 */
// ★2026-12-14 조회도 관리자(또는 서버 자신)만 — 통계·발송 기록을 누구나 읽을 수 있었다. 부르는 곳은 전부 관리자 화면이다(admin.js fetch 래퍼가 열쇠를 붙인다).
router.get('/api/subscriber-history', requireAdminOrInternal, (req, res) => {
    try {
        if (fs.existsSync(FILES.SUBSCRIBER_STATS)) {
            const stats = JSON.parse(fs.readFileSync(FILES.SUBSCRIBER_STATS, 'utf8'));
            res.json(stats);
        } else {
            res.json({});
        }
    } catch (e) {
        console.error('구독자 이력 조회 실패:', e);
        res.status(500).json({ error: '이력 조회 실패' });
    }
});

/**
 * 구독/해지 이벤트 일별 집계 데이터를 반환합니다.
 *
 * [응답 형태]
 * {
 *   "2026-04-05": { "subscribe": 3, "unsubscribe": 1, "expired": 2 },
 *   "2026-04-04": { "subscribe": 5, "unsubscribe": 0, "expired": 0 },
 *   ...
 * }
 *
 * [연계]
 * - recordSubscriberEvent() → 구독/해지 발생 시 이 데이터를 기록
 * - js/admin.js → renderSubscriberTab()에서 이탈률 카드 렌더링에 사용
 */
// ★2026-12-14 조회도 관리자(또는 서버 자신)만 — 통계·발송 기록을 누구나 읽을 수 있었다. 부르는 곳은 전부 관리자 화면이다(admin.js fetch 래퍼가 열쇠를 붙인다).
router.get('/api/subscriber-events', requireAdminOrInternal, (req, res) => {
    try {
        if (fs.existsSync(FILES.SUBSCRIBER_EVENTS)) {
            const events = JSON.parse(fs.readFileSync(FILES.SUBSCRIBER_EVENTS, 'utf8'));
            res.json(events);
        } else {
            res.json({});
        }
    } catch (e) {
        console.error('구독 이벤트 조회 실패:', e);
        res.status(500).json({ error: '이벤트 조회 실패' });
    }
});

module.exports = router;
// [테스트용] 발송 신뢰성 헬퍼 노출 (라우터에는 영향 없음).
module.exports._sendFcmPart = _sendFcmPart;
module.exports._sendWebPushPart = _sendWebPushPart;
module.exports.getWebPush = getWebPush;   // services/web_push_personal.js 가 같은 도구·같은 열쇠 설정을 쓰게
module.exports._maskTok = _maskTok;
module.exports.WEB_PUSH_TIMEOUT_MS = WEB_PUSH_TIMEOUT_MS;
