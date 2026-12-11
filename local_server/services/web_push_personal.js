/**
 * ============================================================================
 * 파일명: local_server/services/web_push_personal.js
 * 역할  : 한 사람(기기 번호 deviceId)에게만 가는 알림을, 아이폰·아이패드 홈 화면 앱으로 구독한 줄(웹 구독)에도 보낸다.
 *         종전에는 「관리자와 대화 답변」·「AI 답변 완료」가 앱(FCM) 구독자에게만 갔다.
 * 사용자 확정(2026-12-12): 「둘다 보내는게 맞아.」 (설계서 client/js/push/web_push_stage2.design.md §12 질문 6 · §15)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : config/server_config.js(FILES.SUBSCRIPTIONS) · routes/push.js(getWebPush · _sendWebPushPart — 실제 특보 웹 발송과 같은 함수)
 *                    · services/subscriber_audit.js(removeDead — 죽은 구독 정리, 발송 경로와 같은 기준)
 *  - 나를 쓰는 곳  : routes/admin_chat.js sendUserPush · routes/legal.js sendAiAnswerPush
 *  - 받는 쪽       : client/sw.js push(제목·본문·url 을 읽어 알림을 띄운다)
 *  - 시험          : scripts/test_web_push_personal.js
 * [로드 순서] routes/push.js 는 부를 때 읽는다(서로 물고 읽는 것을 피하려고) — 서버가 뜬 뒤에만 불린다.
 * ============================================================================
 */
'use strict';

const fs = require('fs');
const { FILES } = require('../config/server_config');

/**
 * 그 기기 번호로 저장된 웹 구독 줄을 고른다. 예: pick([{type:'web',platform:'ios-pwa',deviceId:'d1',subscription:{endpoint:'https://…'}}], 'd1') → 그 한 줄
 * @param {Array<object>} subs 구독 명단  @param {string} deviceId
 * @returns {Array<object>} 앱(FCM) 줄·기기 번호가 다른 줄·주소 없는 줄·알림을 끈 줄(options.master===false)은 뺀다
 * [연계] ← sendToDevice. [왜 master 를 보나] 웹에서는 「푸시 알림 받기」를 끄는 것이 곧 구독을 끄는 것이다(설계서 §4.5) — 끈 사람에게 보내지 않는다.
 *   options.aiAnswer 같은 세부 동의는 여기서 안 본다 — 호출자가 그때의 동의를 이미 확인하고 부른다(routes/legal.js sendAiAnswerPush 주석과 같은 까닭).
 */
function pick(subs, deviceId) {
    if (!deviceId || !Array.isArray(subs)) return [];
    return subs.filter(s => s && s.type !== 'fcm' && s.platform === 'ios-pwa' && s.deviceId === deviceId &&
        s.subscription && s.subscription.endpoint && !(s.options && s.options.master === false));
}

/**
 * 그 기기의 웹 구독 줄 전부에 알림 한 건을 보낸다. 예: await sendToDevice('dev_1', {title:'관리자와 대화', body:'…', url:'https://…'}) → 1
 * @param {string} deviceId
 * @param {{title:string, body:string, url:string}} msg
 * @param {{webpush?:object, sendPart?:Function, subsFile?:string}} [deps] 시험용 바꿔 끼우기
 * @returns {Promise<number>} 보낸 줄 수. 웹 푸시 열쇠 없음·명단 없음·실패는 0(호출자의 본래 응답에 영향을 주지 않는다 — 던지지 않는다)
 * [연계] ← admin_chat.js sendUserPush / legal.js sendAiAnswerPush. 죽은 구독(404·410)은 명단에서 지운다(특보 발송과 같은 규칙).
 */
async function sendToDevice(deviceId, msg, deps) {
    deps = deps || {};
    try {
        const subsFile = deps.subsFile || FILES.SUBSCRIPTIONS;
        if (!fs.existsSync(subsFile)) return 0;
        const targets = pick(JSON.parse(fs.readFileSync(subsFile, 'utf8')), deviceId);
        if (!targets.length) return 0;
        const pushRoute = (deps.webpush && deps.sendPart) ? null : require('../routes/push');
        const webpush = deps.webpush || pushRoute.getWebPush();
        if (!webpush) { console.warn('[WebPushPersonal] 웹 푸시 도구가 준비되지 않아 보내지 못함'); return 0; }
        const sendPart = deps.sendPart || pushRoute._sendWebPushPart;
        const payload = JSON.stringify({ title: msg.title, body: msg.body, url: msg.url });
        let sent = 0;
        const dead = [];
        for (const s of targets) {
            const r = await sendPart(webpush, s.subscription, payload, { tok: String(s.subscription.endpoint).slice(-12), tid: 'personal', part: '1/1' });
            if (r && r.ok) sent++;
            else if (r && r.dead) dead.push(s.subscription.endpoint);
        }
        if (dead.length) {
            try { require('./subscriber_audit').removeDead(new Set(dead)); }
            catch (e) { console.error('[WebPushPersonal] 죽은 구독 정리 실패:', e.message); }
        }
        return sent;
    } catch (e) {
        console.error('[WebPushPersonal] 발송 중 오류:', e && e.message);
        return 0;
    }
}

module.exports = { pick, sendToDevice };
