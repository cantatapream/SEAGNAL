/**
 * ============================================================================
 * 파일명: local_server/scripts/test_admin_push_screen.js
 * 역할  : 관리자 알림을 눌렀을 때 「그 알림이 말하는 관리자 센터 화면」이 열리도록 서버가 주소에 싣는 화면 열쇠(&admin=…)를 시험한다.
 *         ① 알림 종류 → 화면 열쇠 표(services/admin_push.js adminScreenFor)
 *         ② 실제 발송 주소(sendAdminPush — 가짜 Firebase 로 보낸 메시지를 받아 본다)
 *         ③ 보내는 곳들이 종류 표시(또는 adminScreen)를 싣는가 · 옛 주소('/'·?tab=admin 고정)가 남지 않았나
 *         ④ 서버가 만드는 열쇠를 화면 쪽(client/js/push/push_open.js adminPlan)이 전부 알아듣는가
 * [연계] 시험 대상: services/admin_push.js · client/js/push/push_open.js · 보내는 곳(report_alert_processor.js 등)
 *        설계: client/js/push/push_open.design.md §9 · 화면 쪽 시험: scripts/test_push_open.js [4-2]
 * 실행: node local_server/scripts/test_admin_push_screen.js
 * ============================================================================
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const LS = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(LS, p), 'utf8');
let pass = 0, fail = 0;
function ok(name, cond, extra) {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
}

// 가짜 Firebase — admin_push.js 가 부르기 전에 require 캐시에 넣는다(진짜 발송 없음).
const sent = [];
const lazyPath = require.resolve('../services/firebase_admin_lazy');
require.cache[lazyPath] = { id: lazyPath, filename: lazyPath, loaded: true, exports: { getAdmin: () => ({ apps: [1], messaging: () => ({ send: async (m) => { sent.push(m); } }) }) } };
const AP = require('../services/admin_push');
const { adminScreenFor } = AP;

// 화면 쪽 해석기(push_open.js 의 adminPlan)를 가짜 창에서 꺼낸다.
const w = { location: { origin: 'https://x', search: '' }, console: { warn() {} }, URL, URLSearchParams, Date, setTimeout() {} };
w.window = w;
vm.runInNewContext(fs.readFileSync(path.join(LS, '..', 'client/js/push/push_open.js'), 'utf8'), w);
const adminPlan = w.SeagnalPushOpen.adminPlan;

console.log('\n[1] 알림 종류 → 화면 열쇠 (사용자 확정 2026-12-14 표)');
const TABLE = [
    [{ kind: 'station_briefing' }, 'ai.briefing'],
    [{ type: 'briefing_autofix_decision' }, 'ai.briefing'],
    [{ type: 'briefing_pr_merged' }, 'ai.briefing'],
    [{ kind: 'legal_amendment' }, 'ai.chatbot.amend'],
    [{ type: 'legal_amendment_auto_approved' }, 'ai.chatbot.amend'],
    [{ type: 'amendment_scan_failed' }, 'ai.chatbot.amend'],
    [{ type: 'admrul_fresh' }, 'ai.chatbot.fresh'],
    [{ type: 'admrul_fresh_failed' }, 'ai.chatbot.fresh'],
    [{ type: 'mok_audit_rescan' }, 'ai.chatbot.mok'],
    [{ type: 'nariya_nightly_done', which: 'amend' }, 'ai.chatbot.amend'],
    [{ type: 'nariya_nightly_done', which: 'fresh' }, 'ai.chatbot.fresh'],
    [{ type: 'nariya_nightly_done', which: 'mok' }, 'ai.chatbot.mok'],
    [{ type: 'nariya_nightly_done', which: '???' }, 'ai.chatbot'],
    [{ type: 'nariya_autorun_done' }, 'ai.chatbot.autorun'],
    [{ type: 'nariya_pr_needs_human' }, 'ai.chatbot.autorun'],
    [{ kind: 'disk_usage' }, 'storage'],
    [{ kind: 'backup_incomplete' }, 'storage'],
    [{ type: 'tide_year_disk' }, 'storage'],
    [{ type: 'tide_year_review_done' }, 'tide'],
    [{ type: 'subscriber_audit_failed' }, 'stats'],
    [{ kind: 'collect_fail' }, 'maintenance.data'],
    [{ kind: 'api_key_expiry' }, 'api'],
    [{ type: 'comment_report' }, 'report.comment'],
    [{ type: 'suspicious_alert' }, ''],   // 특보 수집 오류 의심(MMIS) — 2027-01-02 MMIS 수집을 멈추며 「오류 로그」 화면과 함께 없앰. 보내는 곳이 없고, 와도 열 화면이 없다(첫 화면)
    [{ kind: 'bulletin-decide' }, 'alert.bulletin-watch'],
    [{ type: 'dmdw_backfill_safety_net' }, 'maintenance.log'],
    [{ type: 'dmdw_backfill_parse_fail' }, 'maintenance.log'],
    [{ type: 'dmdw_login_failed' }, 'alert.error-list.dmdw'],
    [{ type: 'dmdw_recovered' }, 'alert.error-list.dmdw'],
    [{ adminScreen: 'alert.error-list' }, 'alert.error-list'],
    [{ type: 'admin_chat', key: 'k' }, ''],
    [{}, ''],
    [undefined, ''],
];
const bad = TABLE.filter(([d, want]) => adminScreenFor(d) !== want).map(([d, want]) => [d, want, adminScreenFor(d)]);
ok(`표 ${TABLE.length}행이 모두 맞다`, bad.length === 0, bad);
ok('관리자와 대화는 종전 그대로(관리자 센터 첫 화면) — 사용자 확정 「관리자와 대화: 그대로」', adminScreenFor({ type: 'admin_chat' }) === '');

console.log('\n[2] 실제 발송 주소');
(async () => {
    const origExists = fs.existsSync, origRead = fs.readFileSync;
    const DEV = path.join(require('../config/server_config').DATA_DIR, 'admin_devices.json');
    fs.existsSync = (p) => (p === DEV ? true : origExists(p));
    fs.readFileSync = (p, ...a) => (p === DEV ? JSON.stringify([{ type: 'fcm', token: 'tok-xxxxxxxxxxxxxxxxxxxxxxxx' }]) : origRead(p, ...a));
    const log = console.log; console.log = () => {};
    try {
        await AP.sendAdminPush('t', 'b');
        await AP.sendAdminPush('t', 'b', { kind: 'station_briefing', run: 'x' });
        await AP.sendAdminPush('t', 'b', { type: 'mok_audit', count: '3' });
        await AP.sendAdminPush('t', 'b', { url: '/?tab=weather-alert-section', type: 'dmdw_child_alert' });
        await AP.sendAdminPush('t', 'b', { adminScreen: 'alert.error-list.fail' });
    } finally { fs.existsSync = origExists; fs.readFileSync = origRead; console.log = log; }
    const u = sent.map((m) => m.data.url);
    ok('종류 표시 없음 → 종전처럼 ?tab=admin', u[0] === 'https://seagnal-server.fly.dev/?tab=admin', u[0]);
    ok('브리핑 → &admin=ai.briefing', u[1] === 'https://seagnal-server.fly.dev/?tab=admin&admin=ai.briefing', u[1]);
    ok('원문결손 → &admin=ai.chatbot.mok', u[2] === 'https://seagnal-server.fly.dev/?tab=admin&admin=ai.chatbot.mok', u[2]);
    ok('보내는 곳이 주소를 직접 주면 그 주소 그대로(화면 열쇠 안 붙임)', u[3] === '/?tab=weather-alert-section', u[3]);
    ok('adminScreen 을 준 알림 → 그 열쇠', u[4] === 'https://seagnal-server.fly.dev/?tab=admin&admin=alert.error-list.fail', u[4]);
    ok('FCM data 값은 전부 문자열(숫자·undefined 가 섞이면 발송이 거부된다)', sent.every((m) => Object.values(m.data).every((v) => typeof v === 'string')), sent.map((m) => m.data));

    console.log('\n[3] 보내는 곳');
    const rap = read('report_alert_processor.js');
    const rapCalls = rap.split('sendAdminPush(').length - 1;
    // 「검토 필요」 칸(review_needed.json)에 쌓는 4곳은 그 칸까지, 나머지 8곳은 수집 오류 첫 칸까지(독립 검토 A-5, 2026-12-14)
    const rapPlain = (rap.match(/\{ adminScreen: 'alert\.error-list' \}/g) || []).length, rapReview = (rap.match(/\{ adminScreen: 'alert\.error-list\.review' \}/g) || []).length;
    ok('통보문 처리 알림 12곳 모두 → 수집 오류(8곳) · 그중 검토 필요에 쌓는 4곳은 검토 필요 칸까지', rapCalls === 12 && rapPlain === 8 && rapReview === 4, [rapCalls, rapPlain, rapReview]);
    ok('검토 필요로 가는 4곳 = 수집 실패 2 · 참고사항 해상키워드 2', ['⚠️ 통보문 수집 실패', '🔍 참고사항 해상키워드 감지'].every((t) => new RegExp("'" + t + "( \\(안전 정리\\))?',[\\s\\S]{0,400}?alert\\.error-list\\.review").test(rap)));
    ok('LLM 사슬(쉼·크레딧 소진) 2곳 → AI 모델 설정', (read('services/llm_chain.js').match(/\{ adminScreen: 'ai\.bulletinAi' \}/g) || []).length === 2);
    ok('Gemini 키 → 수집 오류(키 상태 배지)', /sendAdminPush\(title, body, \{ adminScreen: 'alert\.error-list' \}\)/.test(read('services/gemini_client.js')));
    ok('미확인 항목 알림 → 수집 오류', /관리자 확인이 필요합니다`,\s*\{ adminScreen: 'alert\.error-list' \}/.test(read('scheduler.js')));
    ok('AI 수집 실패 → 수집 오류 → 수집 실패', /회 시도 후 실패`,\s*\{ adminScreen: 'alert\.error-list\.fail' \}/.test(read('routes/admin.js')));
    ok('법령 개정 감지 — ?tab=admin 고정 주소를 빼서 개정검토 방으로', /sendAdminPush\(title, body, \{ kind: 'legal_amendment' \}\)/.test(read('services/legal_amendment_scanner.js')));
    ok("통보문 확인 필요 — url '/'(앱만 앞으로)를 빼서 통보문 관찰로", /\{ kind: 'bulletin-decide', key: it\.key \}/.test(read('services/bulletin_admin_decide.js')) && !/url: '\/', kind: 'bulletin-decide'/.test(read('services/bulletin_admin_decide.js')));
    const dps = read('services/dmdw_push_sender.js');
    ok('자식 해역 시범 발송 → 특보 탭', /const CLICK_URL = '\/\?tab=weather-alert-section';/.test(dps));
    ok('특보 수집 오류 의심(옛 MMIS 수집기가 부르던 것 — 2027-01-02 부터 부르는 곳 없음): ?tab=admin 고정 주소는 여전히 없다 · 「오류 로그」 화면 열쇠는 어디에도 없다', !/url: '\/\?tab=admin'/.test(dps) && !/alert\.error-log/.test(read('services/admin_push.js')) && !/id: 'error-log'|alert\.error-log/.test(read('../client/js/admin/admin.js')) && !/alert\.error-log/.test(read('../watchdog/public/index.html')));

    console.log('\n[4] 서버 열쇠 ↔ 화면 쪽 해석');
    const keys = new Set(TABLE.map(([d, k]) => k).filter(Boolean));
    // 보내는 곳에 적힌 adminScreen 글자도 전부 모은다(시험 파일 제외)
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) return ['node_modules', 'data', 'scripts', 'knowledge', 'tide_data'].includes(e.name) ? [] : walk(p);
        return e.name.endsWith('.js') ? [p] : [];
    });
    for (const f of walk(LS)) for (const m of origRead(f, 'utf8').matchAll(/adminScreen: '([^']+)'/g)) keys.add(m[1]);
    const unknown = [...keys].filter((k) => !adminPlan(k));
    ok(`서버가 만들 수 있는 열쇠 ${keys.size}개를 화면 쪽이 전부 알아듣는다`, unknown.length === 0, unknown);
    const shallow = [...keys].filter((k) => adminPlan(k).steps.length !== k.split('.').length - 1 + (k.startsWith('ai.chatbot.') ? 1 : 0));
    ok('열쇠의 단계 수만큼 단추를 누른다(빠지는 단계 없음 — AI 챗봇 방은 「관리자 검토」 단추가 하나 더)', shallow.length === 0, shallow);

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  ❌ 시험 실행 오류 ' + (e && e.stack)); console.log(`\n결과: ${pass} PASS / ${fail + 1} FAIL`); process.exit(1); });
