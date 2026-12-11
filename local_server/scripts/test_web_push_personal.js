/**
 * ============================================================================
 * 파일명: local_server/scripts/test_web_push_personal.js
 * 역할  : 한 사람에게만 가는 알림(관리자와 대화 답변 · AI 답변 완료)이 아이폰·아이패드 홈 화면 앱 구독 줄에도 가는지 본다.
 *         사용자 확정(2026-12-12): 「둘다 보내는게 맞아.」
 * ----------------------------------------------------------------------------
 * [연계] 시험 대상: services/web_push_personal.js · routes/admin_chat.js sendUserPush · routes/legal.js sendAiAnswerPush(연결 글자만)
 *        나를 쓰는 곳: scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사. 임시 폴더만 쓴다 — 실제 푸시 서비스·운영 자료를 건드리지 않는다.
 * [실행] node local_server/scripts/test_web_push_personal.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
let pass = 0, fail = 0;
/** 사례 하나. @param {string} name @param {boolean} cond @param {*} [extra] */
function check(name, cond, extra) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + ' ' + (extra === undefined ? '' : JSON.stringify(extra))); } }

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wpp-'));
const cfg = require('../config/server_config');
cfg.FILES.SUBSCRIPTIONS = path.join(TMP, 'subscriptions.json');
if (cfg.FILES.SUBSCRIBER_EVENTS) cfg.FILES.SUBSCRIBER_EVENTS = path.join(TMP, 'events.json');
const svc = require('../services/web_push_personal');

const web = (ep, dev, extra) => Object.assign({ type: 'web', platform: 'ios-pwa', deviceId: dev, subscription: { endpoint: ep, keys: { p256dh: 'k', auth: 'a' } }, options: { master: true } }, extra || {});
const rows = [
    { type: 'fcm', token: 'tokA', deviceId: 'd1', options: { master: true } },
    web('https://push.example/1', 'd1'),
    web('https://push.example/2', 'd1', { options: { master: false } }),
    web('https://push.example/3', 'd2'),
    web('https://push.example/4', 'd1', { platform: undefined }),
    web('https://push.example/5', 'd3'),
];
const write = (r) => fs.writeFileSync(cfg.FILES.SUBSCRIPTIONS, JSON.stringify(r));

(async () => {
    console.log('[1] 고르기');
    check('같은 기기 번호의 웹 구독(ios-pwa·켬)만 고른다', JSON.stringify(svc.pick(rows, 'd1').map(s => s.subscription.endpoint)) === '["https://push.example/1"]', svc.pick(rows, 'd1'));
    check('앱(FCM) 줄은 고르지 않는다', svc.pick(rows, 'd1').every(s => s.type !== 'fcm'));
    check('기기 번호가 비면 아무도 고르지 않는다', svc.pick(rows, '').length === 0 && svc.pick(rows, undefined).length === 0);
    check('명단이 배열이 아니어도 죽지 않는다', svc.pick(null, 'd1').length === 0);

    console.log('[2] 보내기');
    write(rows);
    const calls = [];
    const okSend = async (wp, sub, payload, ctx) => { calls.push({ ep: sub.endpoint, payload: JSON.parse(payload), ctx }); return { ok: true, dead: false }; };
    let n = await svc.sendToDevice('d1', { title: '관리자와 대화', body: '새 메시지', url: 'https://x/?popup=admin_chat' }, { webpush: {}, sendPart: okSend });
    check('그 기기의 웹 줄 한 곳에만 보낸다', n === 1 && calls.length === 1 && calls[0].ep === 'https://push.example/1', calls);
    check('제목·본문·주소가 서비스워커가 읽는 꼴로 간다', calls[0].payload.title === '관리자와 대화' && calls[0].payload.body === '새 메시지' && calls[0].payload.url === 'https://x/?popup=admin_chat', calls[0].payload);
    check('로그용 주소는 끝 12글자만(전체 주소를 남기지 않는다)', calls[0].ctx.tok.length <= 12);
    n = await svc.sendToDevice('nobody', { title: 't', body: 'b', url: 'u' }, { webpush: {}, sendPart: okSend });
    check('웹 구독이 없는 기기 → 0, 아무것도 안 보냄', n === 0 && calls.length === 1);

    console.log('[3] 실패·죽은 구독');
    n = await svc.sendToDevice('d3', { title: 't', body: 'b', url: 'u' }, { webpush: {}, sendPart: async () => ({ ok: false, dead: true, code: 410 }) });
    const after = JSON.parse(fs.readFileSync(cfg.FILES.SUBSCRIPTIONS, 'utf8'));
    check('죽은 구독(410)은 0 을 돌려주고 명단에서 지운다', n === 0 && !after.some(s => s.subscription && s.subscription.endpoint === 'https://push.example/5'), after.length);
    check('다른 줄은 그대로다', after.length === rows.length - 1 && after.some(s => s.token === 'tokA'));
    n = await svc.sendToDevice('d1', { title: 't', body: 'b', url: 'u' }, { webpush: {}, sendPart: async () => ({ ok: false, dead: false, code: 500 }) });
    check('잠깐의 실패(500)는 지우지 않는다', n === 0 && JSON.parse(fs.readFileSync(cfg.FILES.SUBSCRIPTIONS, 'utf8')).some(s => s.subscription && s.subscription.endpoint === 'https://push.example/1'));
    n = await svc.sendToDevice('d1', { title: 't', body: 'b', url: 'u' }, { webpush: {}, sendPart: async () => { throw new Error('boom'); } });
    check('발송 함수가 던져도 호출자에게 던지지 않는다(0)', n === 0);
    fs.writeFileSync(cfg.FILES.SUBSCRIPTIONS, '{깨진');
    n = await svc.sendToDevice('d1', { title: 't', body: 'b', url: 'u' }, { webpush: {}, sendPart: okSend });
    check('명단이 깨져 있어도 던지지 않는다(0)', n === 0);
    fs.unlinkSync(cfg.FILES.SUBSCRIPTIONS);
    n = await svc.sendToDevice('d1', { title: 't', body: 'b', url: 'u' }, { webpush: {}, sendPart: okSend });
    check('명단 파일이 없어도 0', n === 0);

    console.log('[4] 두 알림에 연결돼 있다(글자 확인)');
    const chat = fs.readFileSync(path.join(__dirname, '../routes/admin_chat.js'), 'utf8');
    const legal = fs.readFileSync(path.join(__dirname, '../routes/legal.js'), 'utf8');
    const fnChat = chat.slice(chat.indexOf('async function sendUserPush'), chat.indexOf('async function sendUserPush') + 900);
    const fnLegal = legal.slice(legal.indexOf('async function sendAiAnswerPush'), legal.indexOf('async function sendAiAnswerPush') + 900);
    check('관리자와 대화 답변 — 앱(Firebase) 준비 확인보다 **먼저** 웹으로 보낸다', fnChat.indexOf('webPushPersonal.sendToDevice') > 0 && fnChat.indexOf('webPushPersonal.sendToDevice') < fnChat.indexOf('getAdmin()'));
    check('AI 답변 완료 — 앱(Firebase) 준비 확인보다 **먼저** 웹으로 보낸다', fnLegal.indexOf('web_push_personal') > 0 && fnLegal.indexOf('web_push_personal') < fnLegal.indexOf('getAdmin()'));
    check('routes/push.js 가 웹 푸시 도구를 내보낸다', /module\.exports\.getWebPush = getWebPush/.test(fs.readFileSync(path.join(__dirname, '../routes/push.js'), 'utf8')));

    fs.rmSync(TMP, { recursive: true, force: true });
    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
