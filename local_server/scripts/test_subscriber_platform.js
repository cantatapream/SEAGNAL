'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/test_subscriber_platform.js
 * 역할  : 구독자를 ANDROID(설치 앱) / iOS(아이폰·아이패드 홈 화면 앱)로 **나눠 세는 것**을 고정한다 —
 *         서버가 나눠 세고(countSubscribers.byPlatform · 일별 기록 · 통계 창구), 관리자 「구독 현황」 화면이 그 값을 읽는 계산(AdminSubView).
 * 사용자 2026-12-12: 「푸시알림 구독자를 [총 계(앱, IOS)] [ ANDROID ][ IOS ] … 증감 현황을 ANDROID, IOS로 구분 … 합계, ANDROID, IOS 로 필터」
 *         (client/js/push/web_push_stage2.design.md §12-1)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상     : services/subscriber_audit.js(platformOf·countSubscribers) · services/subscriber_snapshot.js · routes/push.js(/api/subscribe · /api/push-subscriber-stats)
 *                    · client/js/admin/admin_subscriber_view.js(AdminSubView)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사. 네트워크·실제 발송 없음. 날짜는 고정값(시각 의존 없음 — 일별 기록의 「오늘」 열쇠만 그날 것을 읽는다).
 * [실행] node local_server/scripts/test_subscriber_platform.js
 * ============================================================================
 */
const fs = require('fs'), os = require('os'), path = require('path');
const { FILES } = require('../config/server_config');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'subplat-'));
FILES.SUBSCRIPTIONS = path.join(tmp, 'subscriptions.json');
FILES.SUBSCRIBER_EVENTS = path.join(tmp, 'subscriber_events.json');
FILES.SUBSCRIBER_STATS = path.join(tmp, 'subscriber_stats.json');
FILES.WEB_SUBSCRIBE_CONFIG = path.join(tmp, 'web_subscribe_config.json');
require('../services/web_subscribe_gate').setOpen(true);   // 웹 구독 문지기는 test_web_subscribe_gate.js 가 본다 — 여기서는 열어 둔다
const A = require('../services/subscriber_audit');
const V = require('../../client/js/admin/admin_subscriber_view.js');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✅', name); } else { fail++; console.log('  ❌ FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); } };
const KEYS = { p256dh: 'BKx'.padEnd(87, 'a'), auth: 'abcdefghijklmnopqrstuv' };
const NOW = 1800000000000, DAY = 86400000;
const fcm = (t, dev, o) => Object.assign({ type: 'fcm', token: t, deviceId: dev, options: {}, updatedAt: NOW }, o);
const ios = (n, dev, o) => Object.assign({ type: 'web', platform: 'ios-pwa', subscription: { endpoint: 'https://web.push.apple.com/' + n, keys: KEYS }, deviceId: dev, options: {}, updatedAt: NOW }, o);

(async () => {
    console.log('\n[1] platformOf · countSubscribers.byPlatform');
    ok('앱 줄 = android', A.platformOf(fcm('a', 'd')) === 'android');
    ok('홈 화면 앱 줄 = ios', A.platformOf(ios(1, 'd')) === 'ios');
    ok('표시 없는 웹 줄 = other(어느 쪽에도 안 넣는다)', A.platformOf({ type: 'web', subscription: { endpoint: 'https://x/y' } }) === 'other');
    const subs = [
        fcm('a1', 'A1'), fcm('a2', 'A1'),                          // 같은 기기 2줄 → 1명
        fcm('a3', 'A2', { options: { master: false } }),           // 알림 끔
        fcm('a4', 'A3', { osPermission: 'denied' }),               // 폰 권한 꺼짐
        fcm('a5', 'A4', { updatedAt: NOW - 40 * DAY }),            // 켬 · 30일 넘게 안 옴
        ios(1, 'I1'), ios(2, 'I2', { options: { master: false } }), ios(3, 'I3', { updatedAt: NOW - 40 * DAY }),
        { type: 'web', subscription: { endpoint: 'https://web.push.apple.com/pc', keys: KEYS }, deviceId: 'P1', options: {}, updatedAt: NOW },
    ];
    const c = A.countSubscribers(subs, NOW);
    ok('종전 값은 그대로(total 9 · fcm 5 · web 4 · active 5 · 끔 2 · 권한 1 · 최근 3)', c.total === 9 && c.fcm === 5 && c.web === 4 && c.active === 5 && c.masterOff === 2 && c.osBlocked === 1 && c.recent30 === 3, c);
    ok('android: 등록 5 · 수신 2 · 끔 1 · 권한 1 · 최근 1', JSON.stringify(c.byPlatform.android) === JSON.stringify({ total: 5, active: 2, masterOff: 1, osBlocked: 1, recent30: 1 }), c.byPlatform.android);
    ok('ios: 등록 3 · 수신 2 · 끔 1 · 권한 0 · 최근 1', JSON.stringify(c.byPlatform.ios) === JSON.stringify({ total: 3, active: 2, masterOff: 1, osBlocked: 0, recent30: 1 }), c.byPlatform.ios);
    const e = A.countSubscribers([], NOW);
    ok('빈 명단도 두 묶음이 0 으로 나온다', e.byPlatform.android.active === 0 && e.byPlatform.ios.total === 0, e);

    console.log('\n[2] 일별 기록(subscriber_snapshot)');
    fs.writeFileSync(FILES.SUBSCRIPTIONS, JSON.stringify(subs));
    fs.writeFileSync(FILES.SUBSCRIBER_STATS, JSON.stringify({ '2026-01-01': { total: 7, fcm: 7, web: 0, active: 6 } }));
    const L = console.log; console.log = () => { };
    try { require('../services/subscriber_snapshot').takeSnapshot(); } finally { console.log = L; }
    const st = JSON.parse(fs.readFileSync(FILES.SUBSCRIBER_STATS, 'utf8'));
    const today = Object.keys(st).sort().pop();
    ok('옛 날짜 기록은 그대로 남는다', JSON.stringify(st['2026-01-01']) === JSON.stringify({ total: 7, fcm: 7, web: 0, active: 6 }), st['2026-01-01']);
    ok('오늘 기록에 종전 칸이 그대로 있다', st[today].total === 9 && st[today].fcm === 5 && st[today].web === 4 && st[today].active === 5, st[today]);
    ok('오늘 기록에 android·ios 묶음이 있다', st[today].android && st[today].android.active === 2 && st[today].ios && st[today].ios.active === 2 && st[today].ios.total === 3, st[today]);

    console.log('\n[3] 창구를 거쳐서 — 저장과 통계');
    const express = require('express');
    const P = require('../routes/push');
    const app = express(); app.use(express.json()); app.use(P);
    const srv = await new Promise(r => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
    const base = `http://127.0.0.1:${srv.address().port}`;
    const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.status);
    const E = console.error; console.log = console.error = () => { };
    let codes, stats;
    try {
        fs.writeFileSync(FILES.SUBSCRIPTIONS, '[]');
        codes = [
            await post('/api/subscribe', { subscription: { endpoint: 'https://web.push.apple.com/i1', keys: KEYS }, platform: 'ios-pwa', label: 'iPad', deviceId: 'I1' }),
            await post('/api/subscribe', { subscription: { endpoint: 'https://web.push.apple.com/w1', keys: KEYS }, platform: 'whatever', label: { a: 1 }, deviceId: 'W1' }),   // 문지기가 거절(400) — 저장 안 됨
            await post('/api/subscribe', { token: 'tok1', platform: 'ios-pwa', label: 'iPhone', deviceId: 'A1' }),
            await post('/api/subscribe', { subscription: { endpoint: 'https://web.push.apple.com/i2', keys: KEYS }, platform: 'ios-pwa', label: 'x'.repeat(500), deviceId: 'I2' }),
        ];
        stats = await fetch(base + '/api/push-subscriber-stats', { headers: require('../services/internal_push_auth').internalHeaders() /* 2026-12-14 조회도 관리자·서버 자신만 */ }).then(r => r.json());
    } finally { console.log = L; console.error = E; }
    srv.close();
    const rows = JSON.parse(fs.readFileSync(FILES.SUBSCRIPTIONS, 'utf8'));
    ok('웹(ios-pwa) 200 · 모르는 platform 웹 400(문지기) · 앱 200 · 긴 이름표 웹 200', JSON.stringify(codes) === '[200,400,200,200]', codes);
    ok('홈 화면 앱 줄에 platform·이름표가 남는다', rows[0].platform === 'ios-pwa' && rows[0].label === 'iPad', rows[0]);
    ok('거절된 모르는 platform 웹 구독은 저장되지 않는다(문지기)', rows.length === 3 && !rows.some(r => r.subscription && r.subscription.endpoint.endsWith('/w1')), rows.map(r => r.token || r.subscription.endpoint));
    ok('글자가 아닌 이름표는 버린다(앱 줄 쪽 요청에 붙은 label 도)', rows[1].type === 'fcm' && rows[1].label === undefined, rows[1]);
    ok('앱 줄에는 platform·이름표를 붙이지 않는다(앱은 type 으로 안다)', rows[1].platform === undefined && rows[1].label === undefined, rows[1]);
    ok('이름표는 40자까지만', rows[2].label.length === 40, rows[2].label && rows[2].label.length);
    ok('통계 창구: 종전 칸 그대로', stats.totalSubscribers === 3 && stats.fcmCount === 1 && stats.webCount === 2 && stats.activeSubscribers === 3, stats);
    ok('통계 창구: platforms.android / ios', stats.platforms && stats.platforms.android.active === 1 && stats.platforms.ios.active === 2 && stats.platforms.ios.total === 2, stats.platforms);

    console.log('\n[4] 화면 계산(AdminSubView)');
    const H = {
        '2026-11-10': { total: 1500, fcm: 1500, web: 0 },                                    // 기준 변경 전(등록 기기 수)
        '2026-11-18': { total: 1480, fcm: 1480, web: 0, active: 1260 },                      // 실제 수신자 기준 · 나눠 세기 전
        '2026-12-11': { total: 1475, fcm: 1475, web: 0, active: 1258 },
        '2026-12-12': { total: 1480, fcm: 1475, web: 5, active: 1262, android: { active: 1258 }, ios: { active: 4 } },
        '2026-12-13': { total: 1483, fcm: 1476, web: 7, active: 1265, android: { active: 1259 }, ios: { active: 6 } },
    };
    ok('합계: 실제 수신자, 없던 날은 등록 기기 수', V.val(H, '2026-12-13', 'all') === 1265 && V.val(H, '2026-11-10', 'all') === 1500);
    ok('ANDROID: 나눠 센 날은 그 값', V.val(H, '2026-12-13', 'android') === 1259);
    ok('ANDROID: 나눠 세기 전이고 웹 줄이 0 이던 날은 합계가 곧 ANDROID', V.val(H, '2026-12-11', 'android') === 1258 && V.val(H, '2026-11-10', 'android') === 1500);
    ok('ANDROID: 나눠 세기 전인데 웹 줄이 있던 날은 기록 없음(null)', V.val({ d: { total: 10, fcm: 8, web: 2, active: 9 } }, 'd', 'android') === null);
    ok('iOS: 나눠 세기 전 날은 0 이 아니라 기록 없음(null)', V.val(H, '2026-12-11', 'ios') === null && V.val(H, '2026-12-12', 'ios') === 4);
    ok('없는 날짜는 null', V.val(H, '2026-01-01', 'all') === null);
    ok('증감: 합계 전일 +3', V.diff(H, 1268, '2026-12-13', 'all') === 3);
    ok('증감: 비교할 날이 기준 변경 전이면 빼지 않는다(basis)', V.diff(H, 1268, '2026-11-10', 'all') === 'basis' && V.diff(H, 1260, '2026-11-10', 'android') === 'basis');
    ok('증감: iOS 기록이 없는 날과는 N/A(null)', V.diff(H, 6, '2026-12-11', 'ios') === null && V.diff(H, 8, '2026-12-13', 'ios') === 2);
    ok('증감: 기록이 없는 날짜는 N/A(null)', V.diff(H, 1268, '2025-12-13', 'all') === null);
    let r = V.rows(H, 'daily');
    ok('일별: 오래된 날 → 새 날 순, 칸 = all·android·ios', r.length === 5 && r[0].date === '2026-11-10' && r[4].all === 1265 && r[4].android === 1259 && r[4].ios === 6 && r[1].ios === null, r);
    const many = {}; for (let i = 0; i < 40; i++) many['2026-01-' + String(i + 1).padStart(2, '0')] = { total: i, fcm: i, web: 0, active: i };
    ok('일별은 최근 30일만', V.rows(many, 'daily').length === 30 && V.rows(many, 'daily')[29].all === 39);
    r = V.rows(H, 'weekly');
    ok('주간: 그 주의 마지막 기록, 이름표는 월요일', r.length === 3 && r[2].date === '2026-12-07' && r[2].label === '2026-12-07 주' && r[2].all === 1265 && r[2].ios === 6, r);
    r = V.rows(H, 'monthly');
    ok('월별: 그 달의 마지막 기록', r.length === 2 && r[0].label === '2026-11' && r[0].all === 1260 && r[1].label === '2026-12' && r[1].android === 1259, r);
    r = V.withDiff(V.rows(H, 'daily'), 'ios');
    ok('표의 증감: 앞 기록이 없으면 null, 있으면 차이', r[3].diff === null && r[4].diff === 2 && r[2].diff === null, r.map(x => x.diff));
    r = V.withDiff(V.rows(H, 'daily'), 'all');
    ok('표의 증감(합계): 기준 변경 전 날과는 빼지 않는다', r[0].diff === null && r[1].diff === null && r[2].diff === -2 && r[4].diff === 3, r.map(x => x.diff));
    ok('지금 값 꺼내기: platforms 가 있으면 그 값', JSON.stringify(V.now({ activeSubscribers: 9, totalSubscribers: 12, masterOffCount: 2, osBlockedCount: 1, recent30Count: 5, platforms: { android: { total: 10, active: 8, masterOff: 1, osBlocked: 1, recent30: 4 }, ios: { total: 2, active: 1, masterOff: 1, osBlocked: 0, recent30: 1 } } }).ios) === JSON.stringify({ total: 2, active: 1, masterOff: 1, osBlocked: 0, recent30: 1 }));
    r = V.now({ activeSubscribers: 9, totalSubscribers: 12, masterOffCount: 2, osBlockedCount: 1, recent30Count: 5 });
    ok('지금 값 꺼내기: 옛 서버(platforms 없음)는 나눠 보여 줄 수 없다 → android·ios = null', r.all.active === 9 && r.all.total === 12 && r.android === null && r.ios === null, r);

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('❌ 시험 중 예외', e); process.exit(1); });
