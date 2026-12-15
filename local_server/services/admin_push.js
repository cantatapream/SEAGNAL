/**
 * [관리자 푸시 발송 서비스]
 * admin_devices.json에 등록된 모든 FCM 기기에 푸시 알림을 발송합니다.
 * 순환 참조 방지를 위해 routes/admin.js와 report_alert_processor.js에서
 * 공통으로 사용하는 독립 모듈로 분리되었습니다.
 * [화면 열기 2026-12-14] 알림을 누르면 그 알림이 말하는 관리자 센터 화면까지 열리도록 주소에 &admin=<화면 열쇠>를 싣는다(adminScreenFor).
 *   [연계] client/js/push/push_open.js(열쇠를 읽어 화면을 연다) · scripts/test_admin_push_screen.js · 설계 client/js/push/push_open.design.md §9
 * [관리자 앱 2026-12-15] 같은 알림을 「관리자 앱」(서버 바깥 감시자가 보내는 웹 푸시)으로도 한 번 더 넘긴다(forwardToAdminApp).
 *   Firebase 알림과 따로 가고 기다리지 않는다 — Firebase 가 꺼져 있거나 등록된 관리자 기기가 없어도 넘기고, 넘기기가 느리거나 터져도 Firebase 알림과 돌려주는 값은 그대로다.
 *   [연계] services/watchdog_push.js(넘기기) · scripts/test_watchdog_push.js · 설계 services/watchdog_push.design.md
 */

const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config/server_config');

// [Lazy] Firebase Admin SDK 는 services/firebase_admin_lazy.js 의 getAdmin() 으로 첫 사용 시 로딩.
//   기존: 모듈 require 시 firebase-admin 도 같이 require 되어 startup ~3초 소요.
//   변경: 실제 푸시 발송 함수(sendAdminPush) 내부에서 getAdmin() 호출.
const { getAdmin } = require('./firebase_admin_lazy');

const ADMIN_DEVICES_FILE = path.join(DATA_DIR, 'admin_devices.json');

/**
 * 이 관리자 알림을 눌렀을 때 열 관리자 센터 화면(「화면 열쇠」)을 정한다.
 * 화면 열쇠는 「큰 탭.작은 탭.방」 꼴이고, 알림 주소에 &admin=<열쇠> 로 실려 client/js/push/push_open.js 가 그 화면까지 연다.
 * 예: adminScreenFor({ kind: 'station_briefing' }) → 'ai.briefing'(AI 탭 → AI 브리핑)
 *     adminScreenFor({ type: 'mok_audit' }) → 'ai.chatbot.mok'(AI 탭 → AI 챗봇 → 관리자 검토 → 원문결손 방)
 *     adminScreenFor({ adminScreen: 'alert.error-list' }) → 'alert.error-list'(종류 표시가 없는 알림은 보내는 곳이 직접 적는다)
 *     adminScreenFor({ type: 'admin_chat' }) → ''(종전처럼 관리자 센터 첫 화면 — 사용자 확정 「관리자와 대화: 그대로」)
 * [사용자 확정 2026-12-14] 「나머지는 네가 제안한대로 수정하자」 — 관리자 알림을 누르면 그 알림이 말하는 화면이 바로 열리게.
 * @param {object} data sendAdminPush 의 data
 * @returns {string} 화면 열쇠. 모르면 ''(관리자 센터 첫 화면)
 * [연계] ← sendAdminPush · scripts/test_admin_push_screen.js / → client/js/push/push_open.js(ADMIN_SCREENS 가 같은 열쇠를 안다)
 */
function adminScreenFor(data) {
    const d = data || {};
    if (d.adminScreen) return String(d.adminScreen);
    const t = String(d.type || ''), k = String(d.kind || '');
    if (k === 'station_briefing' || /^briefing_(autofix|pr)_/.test(t)) return 'ai.briefing';
    if (k === 'legal_amendment' || /^legal_amendment/.test(t) || t === 'amendment_scan_failed') return 'ai.chatbot.amend';
    if (/^admrul_fresh/.test(t)) return 'ai.chatbot.fresh';
    if (/^mok_audit/.test(t)) return 'ai.chatbot.mok';
    if (t === 'nariya_nightly_done') return ({ amend: 'ai.chatbot.amend', fresh: 'ai.chatbot.fresh', mok: 'ai.chatbot.mok' })[d.which] || 'ai.chatbot';
    if (/^nariya_(autorun|pr)_/.test(t)) return 'ai.chatbot.autorun';
    if (k === 'disk_usage' || k === 'backup_incomplete' || t === 'tide_year_disk') return 'storage';
    if (/^tide_year_/.test(t)) return 'tide';
    if (t === 'subscriber_audit_failed') return 'stats';
    if (k === 'collect_fail') return 'maintenance.data';
    if (t === 'comment_report') return 'report.comment';
    if (t === 'suspicious_alert') return 'alert.error-log';
    if (k === 'bulletin-decide') return 'alert.bulletin-watch';
    // 자식 해역 백필 안전망·시각 파싱 실패는 화면 목록에 남지 않고 서버 로그에만 남는다(본문도 「fly logs 에서 검색」) → 점검 → 서버로그
    if (t === 'dmdw_backfill_safety_net' || t === 'dmdw_backfill_parse_fail') return 'maintenance.log';
    if (/^dmdw_/.test(t)) return 'alert.error-list.dmdw';
    return '';
}

/**
 * 이 알림을 「관리자 앱」에서 눌렀을 때 열 화면 열쇠를 정한다. adminScreenFor 와 같되, 문의(관리자와 대화)만 「대화·신고 → 관리자와 대화」 목록까지 연다.
 * 평소 앱(Firebase 알림)의 문의 알림은 종전대로 관리자 센터 첫 화면이다(사용자 확정 2026-12-14 「관리자와 대화: 그대로」) — 그쪽은 바꾸지 않는다.
 * 관리자 앱 쪽만 다른 까닭: 사용자 2026-12-15 15:32 「1:1 문의도 오고 내가 그 안에서 답장도 할 수 있도록.」 · 설계서 「알림을 누르면 관리자 앱에서 그 대화방이 바로 열리게 한다.」
 *   대화방 하나(key)까지 바로 여는 것은 아직 못 한다 — 화면에 그 방을 여는 길이 밖에 없다(client/js/push/push_open.design.md §9.4). 대화 목록까지가 지금 열 수 있는 가장 가까운 곳이다.
 * 예: adminAppScreenFor({ type: 'admin_chat', key: 'c3f1' }) → 'report.chat' · adminAppScreenFor({ kind: 'collect_fail' }) → 'maintenance.data'
 * @param {object} data sendAdminPush 의 data
 * @returns {string} 화면 열쇠. 모르면 ''(관리자 센터 첫 화면)
 * [연계] ← forwardToAdminApp · scripts/test_watchdog_push.js / → adminScreenFor · 열쇠를 읽는 쪽은 client/js/push/push_open.js adminPlan(report.chat → #report-subtab-chat)
 */
function adminAppScreenFor(data) {
    return data && data.type === 'admin_chat' ? 'report.chat' : adminScreenFor(data);
}

/**
 * 관리자 알림 한 건을 「관리자 앱」(서버 바깥 감시자의 웹 푸시)으로도 넘긴다. 기다리지 않고 던지지도 않는다 —
 * 기다리면 감시자가 느릴 때 알림을 부른 쪽(약 50곳 — 통보문 처리 · 문의 접수 등)이 같이 느려진다. 넘기기의 성패는 watchdog_push 가 기록해 감시 화면에 보인다.
 * 예: forwardToAdminApp('💬 관리자와 대화', '홍길동: 안녕하세요', { type: 'admin_chat', key: 'c3f1' }) → (감시자에게 POST — 눌렀을 때 열 곳은 가벼운 입구의 report.chat)
 * @param {string} title @param {string} body @param {object} [data] sendAdminPush 의 data — url 을 직접 줬으면 그 주소 그대로, 아니면 화면 열쇠(adminAppScreenFor)
 * [연계] ← sendAdminPush(맨 앞 — Firebase 쪽의 일찍 돌아가기보다 먼저) / → services/watchdog_push.js forward(환경 값 WATCHDOG_URL 이 없으면 아무 데도 보내지 않는다)
 */
function forwardToAdminApp(title, body, data) {
    try {
        Promise.resolve(require('./watchdog_push').forward(title, body, { url: data && data.url, screen: adminAppScreenFor(data) }))
            .catch((e) => console.error('[AdminPush] 관리자 앱으로 넘기기 오류:', e && e.message));
    } catch (e) {
        console.error('[AdminPush] 관리자 앱으로 넘기기 오류:', e && e.message);
    }
}

/**
 * 등록된 모든 관리자 FCM 기기에 푸시 알림 발송. 같은 알림을 관리자 앱으로도 넘긴다(forwardToAdminApp — 아래 발송과 무관하게, 기다리지 않고).
 * - Firebase 미초기화 또는 등록 기기 없으면 조용히 종료
 * - 만료된 토큰은 자동으로 목록에서 제거
 * @param {string} title 푸시 제목
 * @param {string} body 푸시 본문
 * @param {object} [data] 추가 데이터 (선택)
 * @returns {Promise<{sent: number, failed: number}>} 발송 결과(Firebase 로 보낸 것만 센다 — 관리자 앱으로 넘긴 것은 들어 있지 않다)
 */
async function sendAdminPush(title, body, data = {}) {
    forwardToAdminApp(title, body, data);
    try {
        // [Lazy] 첫 호출 시 firebase-admin SDK 로딩 + initializeApp
        const firebaseAdmin = getAdmin();
        if (!firebaseAdmin || firebaseAdmin.apps.length === 0) {
            console.warn('[AdminPush] Firebase 미초기화, 관리자 푸시 발송 불가');
            return { sent: 0, failed: 0 };
        }

        // 등록된 관리자 기기 목록 로드
        if (!fs.existsSync(ADMIN_DEVICES_FILE)) {
            console.log('[AdminPush] 등록된 관리자 기기 없음 (파일 미존재)');
            return { sent: 0, failed: 0 };
        }
        let devices = JSON.parse(fs.readFileSync(ADMIN_DEVICES_FILE, 'utf8'));
        // FCM 기기만 필터 (휴대폰 푸시 전용)
        const fcmDevices = devices.filter(d => d.type === 'fcm' && d.token);

        if (fcmDevices.length === 0) {
            console.log('[AdminPush] 등록된 FCM 관리자 기기 없음');
            return { sent: 0, failed: 0 };
        }

        let sent = 0, failed = 0;
        let deadTokenFound = false;

        // 관리자 센터 URL (푸시 클릭 시 이동) — 열 화면이 정해져 있으면 &admin=<화면 열쇠>(adminScreenFor)
        const BASE_URL = 'https://seagnal-server.fly.dev';
        const screen = data.url ? '' : adminScreenFor(data);
        const url = data.url || `${BASE_URL}/?tab=admin${screen ? '&admin=' + encodeURIComponent(screen) : ''}`;

        for (const device of fcmDevices) {
            try {
                await firebaseAdmin.messaging().send({
                    token: device.token,
                    notification: { title, body },
                    data: { url, type: 'admin_alert', ...data },
                    android: { priority: 'high' },
                    apns: { headers: { 'apns-priority': '10' } }
                });
                sent++;
                console.log(`[AdminPush] 발송 성공: ${device.token.substring(0, 20)}...`);
            } catch (err) {
                failed++;
                console.error(`[AdminPush] 발송 실패: ${err.message}`);
                // 만료/무효 토큰은 목록에서 제거 표시
                if (err.code === 'messaging/registration-token-not-registered' ||
                    err.code === 'messaging/invalid-registration-token') {
                    device._isDead = true;
                    deadTokenFound = true;
                }
            }
        }

        // 만료된 토큰 정리
        if (deadTokenFound) {
            devices = devices.filter(d => !d._isDead);
            fs.writeFileSync(ADMIN_DEVICES_FILE, JSON.stringify(devices, null, 2), 'utf8');
            console.log('[AdminPush] 만료된 토큰 정리 완료');
        }

        console.log(`[AdminPush] 발송 완료: 성공 ${sent}건, 실패 ${failed}건`);
        return { sent, failed };
    } catch (err) {
        console.error('[AdminPush] 발송 중 오류:', err.message);
        return { sent: 0, failed: 0 };
    }
}

module.exports = { sendAdminPush, adminScreenFor, adminAppScreenFor };
