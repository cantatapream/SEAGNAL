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
 * [F] 발송 기록의 글 = 「딸린 구역 알림」을 켠 사용자(기본값)가 받은 글 — 딸린 구역 전용 묶음의 제목·본문이 비지 않고, 「(…만 해제)」 괄호가 남는다(2026-12-08, 사용자 "빈제목 고쳐")
 * [G] 발송 기록의 「○○명」 = 받은 기기 수 — 긴 글을 (1/2)(2/2) 로 나눠 보내도 한 기기는 1로 센다(2026-12-10, 사용자 "왜 1300명에게 다나간거야? 구독자가 맞아?")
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
const counted = [];                   // 누적 카운터에 더한 값들([G] 가 본다)
require('../services/push_counter').incrementSend = (n) => { counted.push(n); };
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

    console.log('\n[F] 발송 기록의 글 = 「딸린 구역 알림」을 켠 사용자(기본값)가 받은 글');
    //   운영 기록(2026-12-05~12-07)에서 제목·본문이 빈 실제 푸시 4건이 나왔다 — 휴대폰에는 정상 글이 갔고 기록만 비었다.
    //   기록용 글을 만들 때 「딸린 구역 알림 켬」 표시(showChildZones)가 없어 딸린 구역 전용 틀이 빈 글을 돌려준 것.
    //   같은 까닭으로 일부 해제·추가 발효·추가 발표의 기록에서는 「(…만 해제)」 괄호가 빠졌고, 섞인 연장 묶음에서는 딸린 구역만 연장된 해역이 통째로 빠졌다(독립 검토).
    //   childState 꼴은 실제 발송 경로(bulletin_push.diffToGroups)가 만드는 것과 같다 — { all, active } + added | released | extended | (parentTimeUnchanged + timeChanged)
    const CHILD_SUB = [{ type: 'fcm', token: 'TOK_C_' + 'x'.repeat(30), zones: ['제주도동부앞바다', '울산앞바다'], options: {}, zoneSchema: 2 }];
    const OFF_SUB = [{ type: 'fcm', token: 'TOK_D_' + 'x'.repeat(30), zones: ['제주도동부앞바다'], options: { childZones: false }, zoneSchema: 2 }];
    const lastHist = () => JSON.parse(mem[HIST])[0];
    const send = async (subs, payload) => { fcmLog.length = 0; mem[HIST] = '[]'; mem[SUBS] = JSON.stringify(subs); return (await quiet(() => call({ isManualGroupSend: true, payload, type: 'auto' })))[0]; };
    const JEJU = '제주도동부앞바다', SE = JEJU + '중남동연안바다', NE = JEJU + '중북동연안바다', KIDS = [SE, NE];
    const jeju = (cs, more) => Object.assign({ zones: [JEJU], tmFc: '202612071600', childState: Object.assign({ all: KIDS, active: [NE] }, cs) }, more);
    const pl = (templateId, items, level) => ({ templateId, typeName: '풍랑', level: level === undefined ? '주의보' : level, items });
    /** 켠 사용자 한 명에게 보내고, 기록 맨 윗줄이 그 사람이 받은 글과 같은지 본다. 예: await same(payload) → { ok, h, sent } */
    const same = async (payload) => { const res = await send(CHILD_SUB, payload); const h = lastHist(), sent = (fcmLog[0] || {}).notification || {}; return { ok: res.status === 200 && fcmLog.length === 1 && !!sent.title && !!sent.body && h.title === sent.title && h.content === sent.body, h, sent }; };

    const cancel = pl('child_prelim_cancel', [jeju({ active: [], released: [SE] })], '');
    let v = await same(cancel);
    check('★예비 취소(딸린 구역만): 기록 = 받은 글 「✅ 풍랑 예비특보 취소 / ㅇ제주도동부앞바다(남동연안바다만 취소)」', v.ok && v.h.title === '✅ 풍랑 예비특보 취소' && v.h.content === 'ㅇ제주도동부앞바다(남동연안바다만 취소)', v);
    check('기록의 대상·탭·발송 수·기준 시각은 종전 그대로', v.h.target === JEJU && v.h.tab === 'child_prelim_cancel' && v.h.count === 1 && v.h.tmRef === '202612071600' && v.h.type === 'auto', v.h);
    for (const [tpl, key, label] of [['child_time_ef_change', 'tmEf', '발효시각 변경'], ['child_time_yn_change', 'tmYn', '해제시각 변경']]) {
        v = await same(pl(tpl, [jeju({ active: KIDS, parentTimeUnchanged: true, timeChanged: [SE] }, { [key]: '202612071800' })]));
        check(`★${tpl}: 기록 = 받은 글(「🕐 ${label}」 · 「(남동연안바다만 시각 변경)」) · 탭 change-time`, v.ok && v.h.title === `🕐 ${label}` && v.h.content.startsWith('ㅇ제주도동부앞바다(남동연안바다만 시각 변경)') && v.h.tab === 'change-time', v);
    }
    const extKid = jeju({ extended: [SE] }, { oldTime: '202612071800', newTime: '202612072100' });
    v = await same(pl('yn_extend', [extKid]));
    check('★딸린 구역만 연장된 묶음: 기록 = 받은 글(비지 않는다)', v.ok && /연장/.test(v.h.title) && v.h.content.includes(JEJU), v);
    v = await same(pl('yn_extend', [{ zones: ['울산앞바다'], tmFc: '202612071600', oldTime: '202612071800', newTime: '202612072100' }, extKid]));
    check('★섞인 연장 묶음: 딸린 구역만 연장된 해역도 기록에 남는다(종전: 대상 칸에만 있고 글에서 빠짐)', v.ok && v.h.content.includes('울산앞바다') && v.h.content.includes(JEJU) && v.h.target === '울산앞바다, ' + JEJU, v);
    for (const [tpl, cs, more, mark] of [['partial_release', { released: [SE] }, {}, '(남동연안바다만 해제)'], ['additional_active', { active: [SE, NE], added: [SE] }, { tmYn: '202612080600' }, '(남동연안바다 추가 발효)'], ['child_prelim', { active: [SE, NE], added: [SE] }, { tmEf: '202612071800' }, '(남동연안바다 추가 발표)']]) {
        v = await same(pl(tpl, [jeju(cs, more)]));
        check(`★${tpl}: 기록에 「${mark}」가 남는다(종전: 괄호 없이 큰 해역 이름만)`, v.ok && v.h.content.includes(JEJU + mark), v);
    }
    v = await same(pl('active', [{ zones: ['울산앞바다'], tmFc: '202612060400', tmEf: '202612060600' }]));
    check('딸린 구역 자료가 없는 묶음의 기록은 종전 글 그대로', v.ok && v.h.title === '🚨 풍랑 주의보 발효' && v.h.content === 'ㅇ울산앞바다\n   - 해제예정 : 미정', v);
    r = await send(OFF_SUB, cancel);
    check('딸린 구역 알림을 끈 사용자에게는 여전히 안 나간다(발송은 건드리지 않았다)', r.status === 200 && fcmLog.length === 0 && r.body.successCount === 0, { r, n: fcmLog.length });
    r = await send(OFF_SUB, pl('partial_release', [jeju({ released: [SE] })]));
    check('끈 사용자에게 딸린 구역만의 일부 해제도 여전히 안 나간다', r.status === 200 && fcmLog.length === 0 && r.body.successCount === 0, { r, n: fcmLog.length });
    mem[SUBS] = JSON.stringify(SUB);

    console.log('\n[G] 발송 기록의 「○○명」 = 받은 기기 수(나눠 보낸 조각 수가 아니다)');
    //   운영 2026-12-10 16:05 KST 「🕐 풍랑 주의보 해제 예정시각 연장」: 해역이 많아 글이 (1/2)(2/2) 두 조각으로 나갔고, 기록에 1284 로 적혔다(조각 수).
    //   화면은 그 숫자 뒤에 「명」을 붙인다 — 그래서 받은 기기 수여야 한다.
    const LONG = ['동해남부북쪽안쪽먼바다', '동해남부북쪽바깥먼바다', '동해중부안쪽먼바다', '동해중부바깥먼바다', '경북북부앞바다', '강원남부앞바다', '강원중부앞바다', '강원북부앞바다'];
    const longPl = pl('yn_extend', LONG.map((z, i) => ({ zones: [z], tmFc: '202612101600', oldTime: '202612110000', newTime: '2026121' + (1 + (i >> 2)) + String(i % 4 * 3 + 9).padStart(2, '0') + '00' })));   // 해역마다 시각이 달라 줄이 안 합쳐진다
    const ALL2 = [{ type: 'fcm', token: 'TOK_G1_' + 'x'.repeat(30), zones: [], options: { target: 'all' }, zoneSchema: 2 }, { type: 'fcm', token: 'TOK_G2_' + 'x'.repeat(30), zones: [], options: { target: 'all' }, zoneSchema: 2 }];
    counted.length = 0;
    r = await send(ALL2, longPl);
    const perUser = fcmLog.filter((m) => m.token === ALL2[0].token).length;
    check('앞 조건: 글이 길어 한 기기에 두 조각 이상 나갔다', r.status === 200 && perUser >= 2 && fcmLog.length === perUser * 2 && /\(1\/\d\)/.test(fcmLog[0].notification.title), { perUser, n: fcmLog.length, t: (fcmLog[0] || {}).notification });
    check('★기록의 발송 수 = 받은 기기 2(조각 수가 아니다)', lastHist().count === 2, lastHist().count);
    check('★누적 카운터에도 기기 수 2를 더한다', counted.length === 1 && counted[0] === 2, counted);
    check('응답: sentUsers 2 · successCount 는 종전 뜻(조각 수) 그대로', r.body.sentUsers === 2 && r.body.successCount === fcmLog.length, r.body);
    counted.length = 0;
    r = await send(ALL2.concat([{ type: 'fcm', token: 'DEAD_' + 'y'.repeat(30), zones: [], options: { target: 'all' }, zoneSchema: 2 }]), longPl);
    check('한 조각도 못 받은 기기는 세지 않는다(만료 토큰)', lastHist().count === 2 && r.body.sentUsers === 2 && counted[0] === 2, { c: lastHist().count, b: r.body, counted });
    counted.length = 0;
    r = await send(ALL2, pl('active', [{ zones: ['울산앞바다'], tmFc: '202612060400', tmEf: '202612060600' }]));
    check('짧은 글(한 조각)은 종전과 같은 수: 기록 2 · successCount 2', lastHist().count === 2 && r.body.successCount === 2 && r.body.sentUsers === 2 && fcmLog.length === 2, { c: lastHist().count, b: r.body });
    mem[SUBS] = JSON.stringify(SUB);

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
