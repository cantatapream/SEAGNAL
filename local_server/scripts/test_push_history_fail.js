/**
 * test_push_history_fail.js — 푸시는 나갔는데 발송 기록 저장만 실패했을 때 「다시 보내지 않는가」
 * 실행: node local_server/scripts/test_push_history_fail.js
 *
 * 사용자 확정(2026-12-06) "고치자": 발송 창구(/api/push-custom)는 휴대폰으로 푸시를 보낸 **뒤에** 발송 기록 파일
 * (custom_push_history.json)을 쓴다. 종전에는 그 파일이 깨졌거나 저장이 막히면 500 으로 답했고, push_sender 가
 * 그것을 「못 보냈다」로 읽어 pending 에 넣은 뒤 24시간 동안 매 주기 같은 푸시를 다시 보냈다.
 * [A] 실제 라우트를 돌린다 — 정상 / 기록 파일 깨짐 / 저장 막힘  [B] 깨진 기록 파일을 덮어쓰지 않는다
 * [A4] 만료 구독 정리(removeDead)가 실패해도 같다 — 여기도 「보낸 뒤」다(독립 검토 2026-12-06)
 * [C] 보내기 **전** 고장(구독자 파일 깨짐)은 여전히 500 — 그때는 다시 보내는 것이 맞다
 * [연계] routes/push.js(/api/push-custom) · push_sender.sendToApi(response.ok 로 성공을 본다)
 * 실제 FCM·네트워크·data 폴더를 쓰지 않는다(fs 의 두 파일 경로와 FCM 을 가짜로 바꾼다).
 */
'use strict';
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function check(name, cond, extra) {
    if (cond) { pass++; console.log(`  ✅ ${name}`); }
    else { fail++; console.log(`  ❌ ${name} ${extra === undefined ? '' : JSON.stringify(extra)}`); }
}

// ── 가짜 파일(구독자·발송 기록 두 경로만) ───────────────────────────────────
const { DATA_DIR } = require('../config/server_config');
const SUBS = path.join(DATA_DIR, 'subscriptions.json');
const HIST = path.join(DATA_DIR, 'custom_push_history.json');
const mem = {};                       // 경로 → 내용(문자열). 없으면 파일 없음
let writeBlocked = false;             // 기록 파일 쓰기를 막는다(디스크 가득 등)
const histWrites = [];
const real = { existsSync: fs.existsSync, readFileSync: fs.readFileSync, writeFileSync: fs.writeFileSync };
const mine = (p) => p === SUBS || p === HIST;
fs.existsSync = (p) => (mine(p) ? p in mem : real.existsSync(p));
fs.readFileSync = (p, ...a) => (mine(p) ? mem[p] : real.readFileSync(p, ...a));
fs.writeFileSync = (p, data, ...a) => {
    if (!mine(p)) return real.writeFileSync(p, data, ...a);
    if (p === HIST) { if (writeBlocked) throw new Error('ENOSPC: no space left on device'); histWrites.push(String(data)); }
    mem[p] = String(data);
};

// ── 가짜 FCM · 카운터(data 폴더에 쓰지 않게) ────────────────────────────────
const fcmLog = [];
require('../services/firebase_admin_lazy').getAdmin = () => ({ apps: [1], messaging: () => ({ send: async (m) => { if (/^DEAD_/.test(m.token)) { const e = new Error('gone'); e.code = 'messaging/registration-token-not-registered'; throw e; } fcmLog.push(m); return 'mid-' + fcmLog.length; } }) });
require('../services/push_counter').incrementSend = () => { };
const audit = require('../services/subscriber_audit');
let deadCalls = 0;
audit.removeDead = () => { deadCalls++; throw new Error('ENOSPC: no space left on device'); };   // 실제 것은 구독자 파일을 고쳐 쓴다 — 검사에서는 늘 「저장이 막힘」

const router = require('../routes/push');
const layer = router.stack.find((l) => l.route && l.route.path === '/api/push-custom' && l.route.methods.post);
const handler = layer.route.stack[layer.route.stack.length - 1].handle;   // 인증 미들웨어 뒤의 본체

/** 라우트 본체를 한 번 부른다. 예: await call(body) → { status: 200, body: { success: true, … } } */
function call(body) {
    return new Promise((resolve) => {
        const res = { _s: 200, status(c) { this._s = c; return this; }, json(b) { resolve({ status: this._s, body: b }); return this; } };
        handler({ body, headers: {}, ip: '127.0.0.1' }, res);
    });
}
const SUB = [{ type: 'fcm', token: 'TOK_A_' + 'x'.repeat(30), zones: ['울산앞바다'], options: { target: 'all' }, zoneSchema: 2 }];
const BODY = { title: '시험 제목', content: '시험 내용', targetZones: 'all', sendToAllSubscribers: true, type: 'manual' };
const quiet = async (fn) => { const e = console.error, l = console.log; const errs = []; console.error = (...a) => errs.push(a.join(' ')); console.log = () => { }; try { return [await fn(), errs]; } finally { console.error = e; console.log = l; } };

(async () => {
    console.log('[A] 실제 라우트 — 기록 저장이 되든 안 되든, 보냈으면 200');
    mem[SUBS] = JSON.stringify(SUB); mem[HIST] = '[]';
    let [r, errs] = await quiet(() => call(BODY));
    check('정상: 200 · 한 통 · 기록 1줄 · 응답 꼴은 종전 그대로', r.status === 200 && r.body.success === true && r.body.successCount === 1 && fcmLog.length === 1
        && JSON.parse(mem[HIST]).length === 1 && !('historySaved' in r.body), { r, n: fcmLog.length });

    fcmLog.length = 0; mem[HIST] = '[{"id":1,"title":"옛 기록"},{"id":2,';   // 쓰다 끊긴 파일
    const broken = mem[HIST]; histWrites.length = 0;
    [r, errs] = await quiet(() => call(BODY));
    check('기록 파일이 깨짐: 푸시는 한 통 나갔다', fcmLog.length === 1, fcmLog.length);
    check('★기록 파일이 깨짐: 500 이 아니라 200(= push_sender 가 다시 보내지 않는다)', r.status === 200 && r.body.success === true && r.body.successCount === 1, r);
    check('기록 못 남긴 것을 응답에 적는다(historySaved:false)', r.body.historySaved === false, r.body);
    check('조용히 삼키지 않는다 — 서버 로그에 남긴다', errs.some((x) => /발송 기록 저장 실패/.test(x)), errs);

    console.log('\n[B] 깨진 기록 파일은 덮어쓰지 않는다(남은 내용을 살릴 수 있게)');
    check('깨진 파일 그대로 · 쓰기 0번', mem[HIST] === broken && histWrites.length === 0, histWrites.length);

    console.log('\n[A2] 저장이 막힘(디스크 가득)');
    fcmLog.length = 0; mem[HIST] = '[]'; writeBlocked = true;
    [r, errs] = await quiet(() => call(BODY));
    check('★저장이 막힘: 한 통 나갔고 200 · historySaved:false · 로그', fcmLog.length === 1 && r.status === 200 && r.body.success === true && r.body.historySaved === false
        && errs.some((x) => /발송 기록 저장 실패/.test(x)), { r, errs });
    writeBlocked = false;
    fcmLog.length = 0;
    [r] = await quiet(() => call(BODY));
    check('고장이 풀리면 다시 기록한다', r.status === 200 && !('historySaved' in r.body) && JSON.parse(mem[HIST]).length === 1, r);

    console.log('\n[A3] 통보문 묶음 발송(isManualGroupSend)도 같다');
    fcmLog.length = 0; mem[HIST] = '{깨짐';
    const group = { templateId: 'active', typeName: '풍랑', level: '주의보', items: [{ zones: ['울산앞바다'], tmFc: '202612060400', tmEf: '202612060600' }] };
    [r] = await quiet(() => call({ isManualGroupSend: true, payload: group, type: 'auto' }));
    check('★묶음 발송 + 기록 깨짐: 200', r.status === 200 && r.body.success === true && r.body.historySaved === false, r);

    console.log('\n[A4] 만료 구독 정리가 실패해도 — 보냈으면 200');
    fcmLog.length = 0; mem[HIST] = '[]'; deadCalls = 0;
    mem[SUBS] = JSON.stringify(SUB.concat([{ type: 'fcm', token: 'DEAD_' + 'x'.repeat(30), zones: ['울산앞바다'], options: { target: 'all' }, zoneSchema: 2 }]));
    [r, errs] = await quiet(() => call(BODY));
    check('앞 조건: 살아 있는 한 대에 나갔고, 만료 토큰 정리를 한 번 불렀다', fcmLog.length === 1 && deadCalls === 1, { n: fcmLog.length, deadCalls });
    check('★정리 실패: 500 이 아니라 200 · 서버 로그에 남긴다', r.status === 200 && r.body.success === true && errs.some((x) => /만료 구독 정리 실패/.test(x)), { r, errs });
    check('정리가 실패해도 발송 기록은 남긴다', JSON.parse(mem[HIST]).length === 1 && !('historySaved' in r.body), r.body);
    mem[SUBS] = JSON.stringify(SUB);

    console.log('\n[A5] 기록 파일이 JSON 이긴 한데 목록이 아님');
    for (const bad of ['{"history":[]}', 'null', '']) {
        fcmLog.length = 0; mem[HIST] = bad;
        [r] = await quiet(() => call(BODY));
        check(`기록 파일 내용 ${JSON.stringify(bad)}: 한 통 나갔고 200 · 파일은 그대로`, fcmLog.length === 1 && r.status === 200 && r.body.historySaved === false && mem[HIST] === bad, r);
    }

    console.log('\n[C] 보내기 전 고장은 여전히 500 — 그때는 다시 보내는 것이 맞다');
    fcmLog.length = 0; mem[HIST] = '[]'; mem[SUBS] = '[{"type":"fcm",';
    [r] = await quiet(() => call(BODY));
    check('구독자 파일 깨짐: 한 통도 안 나갔고 500', fcmLog.length === 0 && r.status === 500, { r, n: fcmLog.length });

    console.log('\n[D] push_sender 는 응답 코드로 성공을 본다(이 고침이 기대는 전제)');
    const sender = fs.readFileSync(path.join(__dirname, '..', 'push_sender.js'), 'utf8');
    check('sendToApi: !response.ok → false(=pending)', /if \(!response\.ok\) \{[\s\S]{0,200}return false;/.test(sender));

    console.log('\n[E] 관리자 화면 — 기록을 못 남긴 것을 알린다(조용히 넘어가지 않게)');
    const ui = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'js', 'push', 'alert_push.js'), 'utf8');
    check('직접 발송·카드 발송 알림이 historySaved === false 를 읽어 「다시 보내지 마세요」를 띄운다', (ui.match(/historySaved === false/g) || []).length === 2 && (ui.match(/다시 보내지 마세요/g) || []).length === 2);

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
