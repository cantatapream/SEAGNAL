/*
  파일명: watchdog/public/manage_alerts.js
  역할  : 관리자 앱 관리 탭의 「특보 알림 관리」 앱 화면(#m=alerts) — 관리자 센터 「특보 관리 → 실시간 특보 알림 관리」(client/js/admin/admin.js 2739행~ ·
          client/js/push/alert_push.js renderAlertAdminContent)의 입구를 이 앱이 직접 그린다. (C안 3단계 ⑤ — 사용자 2026-12-16 「C안으로 하자」 · 시안 admin-center-native-1216 의 03)
          맨 위 = 지금까지 보낸 특보 알림 수 · 받은 휴대폰 수 합계(관리자 센터 머리의 「총 N회 M개 푸시 발송」과 같은 값).
          그 아래 = 갈 곳: 직접 보내기 · 보낸 기록(앱 화면) · 태풍 · 위치기반 알림 기록(보낸 기록을 그 종류로 걸러서) ·
          발표 · 발효 · 시각변경 · 해제 · 격상/격하 목록과 [수동발송](관리자 센터 그 화면을 겉 창 없이 — 「보냄/대기」 판단과 묶음 규칙이 그쪽 코드에 있어 두 벌로 두지 않는다).
  [연계]
   - 서버 API : GET /api/push-counter(local_server/routes/push.js — { totalSends, totalCount } · 관리자 열쇠)
   - 쓰는 것 : manage_screens.js(srv · loginAgain · adm · NATIVE · adm.hist.cat) · index.html 전역($ · el · card · go · openFrame)
   - 나를 부르는 곳 : manage_screens.js drawNative(NATIVE.alerts) · 관리 탭 메뉴 「특보·알림 → 특보 알림 관리」(data-m)
  [로드 순서] index.html 에서 manage_errors.js 다음 · 본 스크립트 앞(함수 선언과 NATIVE 등록만 — 바로 돌지 않는다)
  [설계 문서] watchdog/DESIGN.md 「관리자 센터를 앱 화면으로 — C안 3단계 ⑤ 특보 알림 관리」
*/
'use strict';

// c = 마지막으로 받은 누적 값 { sends, count }(null = 아직) · err = 못 받은 까닭 · at = 받은 때 · seq = 받기 순번(마지막 것의 답만 쓴다)
adm.al = { c: null, err: '', at: 0, seq: 0 };
NATIVE.alerts = { title: '특보 알림 관리', draw: (box) => drawAlerts(box) };

/** 숫자를 천 단위 쉼표로. 예: alNum(1612070) → '1,612,070' @param {number} n @returns {string} */
function alNum(n) { return Number(n).toLocaleString('ko-KR'); }

/**
 * 특보 알림 관리 화면. 누적 값을 받는 동안에도 갈 곳 단추는 바로 보인다. 못 받으면 숫자 대신 「?」와 까닭(0 으로 보이지 않게).
 * @param {HTMLElement} box [연계] ← drawNative / → GET /api/push-counter
 */
function drawAlerts(box) {
    const A = adm.al; box.dataset.wait = '';
    const hist = (cat) => { adm.hist.cat = cat; adm.hist.type = 'all'; adm.hist.n = 30; go('m=history'); };
    const row = (name, sub, fn, out) => Object.assign(el('button', 'alrow' + (out ? ' out' : ''), null, [el('span', '', null, [el('b', '', name), el('small', '', sub)])]), { type: 'button', onclick: fn });
    const paint = () => {
        const v = A.c, num = (x) => el('b', 'alnum', v ? alNum(x) : A.err ? '?' : '…');
        const sum = card('', [el('div', 'alsum', null, [el('div', '', null, [el('p', 'sub', '지금까지 보낸 특보 알림'), num(v && v.sends), ...(v ? [el('small', 'sub', '회')] : [])]),
                el('div', 'alr', null, [el('p', 'sub', '받은 휴대폰 수 합계'), num(v && v.count)])]),
            el('p', 'sub' + (A.err ? ' bad' : ''), A.err ? `받지 못했습니다(${A.err}) — 보낸 것이 없다는 뜻이 아닙니다.` + (v ? ` 위 숫자는 ${clock(A.at, Date.now())}에 받은 것입니다.` : '') : v ? `${clock(A.at, Date.now())} 받음 · 자동 · 수동 · 직접 보내기를 모두 센 값` : '받는 중…')]);
        box.replaceChildren(sum,
            el('h3', 'mgroup', '보내기 · 기록'),
            el('div', 'mlist', null, [row('직접 보내기', '전원 · 안드로이드 · iOS', () => go('m=send')), row('보낸 기록', '자동 · 수동 · 종류별', () => hist('all')),
                row('태풍 발생 · 소멸 알림 기록', '보낸 기록에서 태풍만', () => hist('typhoon')), row('위치기반 알림 기록', '보낸 기록에서 위치기반만', () => hist('location'))]),
            el('h3', 'mgroup', '특보별 알림'),
            el('div', 'mlist', null, [row('발표 · 발효 · 시각변경 · 해제 · 격상/격하', '특보마다 보냄 · 보내기 대기 · [수동발송] — 관리자 센터 화면', () => openFrame('alert.alert-manage'))]),
            el('p', 'sub', '특보별 목록은 「보냄 / 보내기 대기」를 판단하는 규칙이 관리자 센터에 있어, 같은 알림이 두 번 나가지 않도록 그 화면을 그대로 씁니다(겉 창 없이).'));
    };
    paint();
    const seq = ++A.seq;
    srv('/api/push-counter').then((j) => {
        if (seq !== A.seq) return;
        if (!j || !Number.isFinite(Number(j.totalSends)) || !Number.isFinite(Number(j.totalCount)) || j.totalSends == null || j.totalCount == null) throw new Error('서버가 알 수 없는 답을 보냈습니다');
        A.c = { sends: Number(j.totalSends), count: Number(j.totalCount) }; A.err = ''; A.at = Date.now();
    }).catch((e) => { if (seq !== A.seq) return; if (loginAgain(e)) return; A.err = e.message; })
        .then(() => { if (seq === A.seq && adm.shown === 'alerts' && !$('s-adm').hidden && localStorage.getItem(ADM_TOKEN)) paint(); });
}
