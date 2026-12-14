/**
 * 통보문 「관리자 확인 필요」 화면(client/js/admin/admin_bulletin_decide.js) 검사.
 * 실행: node local_server/scripts/test_bulletin_decide_ui.js
 * 방식: 화면 스크립트를 vm 으로 읽어 순수 함수(window.__bdPure)와 그림 글(HTML)을 본다(test_bulletin_ai_trial 의 UI 부분과 같은 방식). 서버·브라우저는 쓰지 않는다. 시각 의존 없음(고정값만).
 * 사용자 확정 2026-11-30: 「해역을 선택하고 해제, 발효 등 선택할 수 있도록, 일자, 시간은 통보문 내용에 적혀있는것을 선택하도록 목록화하고 … 그 외라면 시간을 직접 선택」
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 300) : '')); } };

function load(fetchImpl) {
    const sb = { window: { confirm: () => true, alert() {} }, document: { getElementById: () => null }, console, setTimeout, fetch: fetchImpl || (async () => ({ ok: true, status: 200, json: async () => ({}) })) };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'client/js/admin/admin_bulletin_decide.js'), 'utf8'), sb);
    return sb;
}

(async () => {
    const sb = load(), P = sb.window.__bdPure;

    console.log('A. 파일 등록·태그');
    {
        const html = fs.readFileSync(path.join(root, 'client/index2.html'), 'utf8');
        ok('index2.html 에서 admin_bulletin_watch.js 뒤에 실림', html.indexOf('js/admin/admin_bulletin_decide.js') > html.indexOf('js/admin/admin_bulletin_watch.js') && html.indexOf('js/admin/admin_bulletin_watch.js') > 0);
        const w = fs.readFileSync(path.join(root, 'client/js/admin/admin_bulletin_watch.js'), 'utf8');
        ok('통보문 관찰 탭에 상자 자리(#bw-decide-box)와 불러오기 호출', /id="bw-decide-box"/.test(w) && /__bdMount/.test(w));
        const src = fs.readFileSync(path.join(root, 'client/js/admin/admin_bulletin_decide.js'), 'utf8');
        ok('글·주석에 옛 이름이 없음', !new RegExp('나리' + '야').test(src));
    }

    console.log('B. 목록 그리기');
    {
        const item = (state, extra) => Object.assign({ key: 'k' + state, office: '대전청', rpt: '7', ho: '제11-6호', tmIn: '2026-11-30 04:00:00', inMs: Date.parse('2026-11-29T19:00:00Z'), 종류: '예비취소', 해역표현: '충남북부앞바다', 근거문장: '예비특보는 해제합니다', 까닭: '해역 불일치', auto: true, units: [], guess: true, state }, extra || {});
        const head = { now: 0, aiLastAt: '2026-11-30T03:05:00.000Z', aiRead: 79, aiFailed: [], aiOff: false, listsOkMs: Date.parse('2026-11-30T03:09:00Z'), stale: false };
        const items = [item('지나감'), item('결정 대기'), item('참고'), item('결정함', { decision: { id: 'd1', at: Date.parse('2026-11-30T03:30:00Z'), action: '해제', units: ['충남북부앞바다'], timeMs: null, timeText: null, applied: [{ unit: '충남북부앞바다', ok: true, what: '' }, { unit: '평수구역', ok: false, what: '새 통보문이 이김' }] } }), item('이미 반영됨'), item('반영 안 함')];
        const g = P.groupItems(items);
        ok('상태별 묶음: 대기 1 · 결정함 1 · 나머지 4', g.wait.length === 1 && g.done.length === 1 && g.rest.length === 4, [g.wait.length, g.done.length, g.rest.length]);
        const h = P.listHtml({ head, items });
        ok('머리: 마지막 해석 12:05 · 마지막 수신 12:09(KST)', /참고사항 AI 마지막 해석 11-30 12:05 · 통보문 목록 마지막 수신 11-30 12:09/.test(h), h.slice(0, 200));
        ok('대기 → 결정함 → 접힌 나머지 순서, 나머지는 details', h.indexOf('결정 대기 1건') < h.indexOf('결정함 1건') && h.indexOf('결정함 1건') < h.indexOf('<details') && /<details[^>]*>\s*<summary[^>]*>지나감 · 이미 반영됨 · 반영 안 함 · 참고 4건/.test(h));
        ok('건 줄: 관서·호·종류·해역 표현·근거 문장·까닭이 보임', /대전청 제11-6호/.test(h) && /예비취소/.test(h) && /충남북부앞바다/.test(h) && /예비특보는 해제합니다/.test(h) && /넘어온 까닭: 해역 불일치/.test(h));
        ok('결정함 줄: 결정 글 · 걸림 / 걸리지 않음(까닭) · [되돌리기]', /결정: 해제 · 충남북부앞바다 · 지금/.test(h) && /걸림/.test(h) && /걸리지 않음\(새 통보문이 이김\)/.test(h) && /data-bd="undo" data-id="d1"/.test(h));
        ok('경고 없으면 경고 문구 없음', !/10분 넘게|꺼져 있습니다|읽지 못한/.test(h));
        const bad = P.listHtml({ head: Object.assign({}, head, { stale: true, aiOff: true, aiFailed: [{ office: '부산청', ho: '제10-8호', tmIn: '2026-11-30 05:00:00', tries: 3, error: 'x' }] }), items: [] });
        ok('머리 경고 셋: 10분 넘게 못 받음 · AI 꺼짐 · AI 가 읽지 못한 1건', /통보문 목록을 10분 넘게 못 받고 있습니다/.test(bad) && /AI 해석이 꺼져 있습니다/.test(bad) && /AI 가 읽지 못한 통보문 1건 — 직접 읽어 보세요/.test(bad) && /부산청 제10-8호/.test(bad), bad);
        ok('결정 대기가 없으면 「없습니다」로 알림', /결정을 기다리는 건이 없습니다/.test(bad));
        ok('건 줄을 누르면 열리도록 data-key 가 있음', /data-bd="open" data-key="k결정 대기"/.test(h));
        ok('HTML 이스케이프', !/<script/.test(P.listHtml({ head, items: [item('결정 대기', { 근거문장: '<script>x</script>' })] })));
    }

    console.log('C. 조치의 공통 집합');
    {
        const U = [{ unit: 'A', actions: ['해제', '해제예고', '예비취소'] }, { unit: 'B', actions: ['해제예고', '해제'] }, { unit: 'C', actions: ['예비취소'] }];
        ok('A·B → 해제 · 해제예고(표시 순서 고정)', P.commonActions(U, ['B', 'A']).join() === '해제,해제예고', P.commonActions(U, ['B', 'A']));
        ok('A 만 → 셋 모두', P.commonActions(U, ['A']).length === 3);
        ok('A·C → 예비취소 하나', P.commonActions(U, ['A', 'C']).join() === '예비취소');
        ok('B·C → 공통 없음(빈 목록)', P.commonActions(U, ['B', 'C']).length === 0);
        ok('아무것도 안 고르면 빈 목록', P.commonActions(U, []).length === 0);
    }

    console.log('D. 일시 변환(KST)');
    {
        ok('2026-11-30T21:00 → 2026-11-30 21:00 KST(= 12:00Z)', P.kstMs('2026-11-30T21:00') === Date.parse('2026-11-30T12:00:00Z'));
        ok('초가 붙은 값도 같은 뜻', P.kstMs('2026-11-30T21:00:00') === P.kstMs('2026-11-30T21:00'));
        ok('빈칸·엉뚱한 값은 null', P.kstMs('') === null && P.kstMs(null) === null && P.kstMs('abc') === null);
        const tz = process.env.TZ; process.env.TZ = 'America/Los_Angeles';
        ok('이 기기 시간대와 무관(어느 시간대로 돌려도 같은 값)', P.kstMs('2026-11-30T21:00') === Date.parse('2026-11-30T12:00:00Z'));
        process.env.TZ = tz;
        ok('hm: ms → KST 「MM-DD HH:MM」 · 없으면 —', P.hm(Date.parse('2026-11-30T12:00:00Z')) === '11-30 21:00' && P.hm(null) === '—' && P.hm('') === '—');
    }

    console.log('E. 미리보기·반영 본문');
    {
        const base = { key: 'k', units: ['A', 'B'], action: '', mode: '', pick: null, customDt: '', customKind: 'exact', bandDate: '', bandName: '' };
        const b = (o) => P.buildBody(Object.assign({}, base, o));
        ok('예비취소: 일시 없이 key·units·action 만', JSON.stringify(b({ action: '예비취소' }).body) === JSON.stringify({ key: 'k', units: ['A', 'B'], action: '예비취소' }));
        ok('발표취소: 일시 없음', !('timeMs' in b({ action: '발표취소' }).body));
        ok('해제 · 지금: 일시 없음', !('timeMs' in b({ action: '해제', mode: 'now' }).body));
        ok('해제 · 통보문 목록에서 고름 → timeMs', b({ action: '해제', mode: 'list', pick: { ms: 111, text: 'x' } }).body.timeMs === 111);
        ok('해제 · 직접 고름 → KST 로 푼 timeMs', b({ action: '해제', mode: 'custom', customDt: '2026-11-30T21:00' }).body.timeMs === Date.parse('2026-11-30T12:00:00Z'));
        ok('해제 · 직접인데 빈칸 → 오류', !!b({ action: '해제', mode: 'custom' }).error);
        ok('발효시각 · 아무것도 안 고르면 오류(필수)', !!b({ action: '발효시각' }).error);
        ok('발효시각 · 목록(ms 있음) → timeMs', b({ action: '발효시각', mode: 'list', pick: { ms: 222, text: 'x' } }).body.timeMs === 222);
        ok('발효시각 · 직접 → timeMs', b({ action: '발효시각', mode: 'custom', customDt: '2026-12-01T06:00' }).body.timeMs === Date.parse('2026-11-30T21:00:00Z'));
        const t1 = b({ action: '해제예고', mode: 'list', pick: { ms: 333, text: '30일 밤' } }).body;
        ok('해제예고 · 목록에 ms 있으면 timeMs 만', t1.timeMs === 333 && !('timeText' in t1), t1);
        const t2 = b({ action: '해제예고', mode: 'list', pick: { text: '30일 밤(21시~24시)' } }).body;
        ok('해제예고 · 목록에 ms 없으면 글자 그대로 timeText', t2.timeText === '30일 밤(21시~24시)' && !('timeMs' in t2), t2);
        ok('해제예고 · 직접(정확한 시각) → timeMs', b({ action: '해제예고', mode: 'custom', customKind: 'exact', customDt: '2026-11-30T21:00' }).body.timeMs === Date.parse('2026-11-30T12:00:00Z'));
        const t3 = b({ action: '해제예고', mode: 'custom', customKind: 'band', bandDate: '2026-12-01', bandName: '밤(21시~24시)' }).body;
        ok('해제예고 · 직접(시간대) → band{date,name}, timeMs 없음', JSON.stringify(t3.band) === JSON.stringify({ date: '2026-12-01', name: '밤(21시~24시)' }) && !('timeMs' in t3), t3);
        ok('해제예고 · 시간대인데 날짜나 이름이 빠지면 오류 · 옛 이름(「밤」)도 오류', !!b({ action: '해제예고', mode: 'custom', customKind: 'band', bandDate: '2026-12-01' }).error && !!b({ action: '해제예고', mode: 'custom', customKind: 'band', bandName: '밤(21시~24시)' }).error && !!b({ action: '해제예고', mode: 'custom', customKind: 'band', bandDate: '2026-12-01', bandName: '밤' }).error);
        //   사용자 2026-12-11 「1, 2 권장대로」 — 시간대 여덟 칸(3시간). 화면과 서버의 이름이 어긋나면 서버가 전부 거절하므로 여기서 묶어 둔다.
        ok('화면의 시간대 여덟 칸 = 서버 BANDS 의 이름(차례까지 같다)', JSON.stringify(Array.from(P.BANDS)) === JSON.stringify(Object.keys(require(path.join(root, 'local_server/services/bulletin_admin_decide.js')).BANDS)) && P.BANDS.length === 8, Array.from(P.BANDS));
        ok('그림 글: 시간대 칸은 네 칸씩 두 줄(bd-seg4)로 그리고, 버튼 값(data-v)은 이름 전체', (() => { const src = fs.readFileSync(path.join(root, 'client/js/admin/admin_bulletin_decide.js'), 'utf8'); return /\.bd-seg4\{display:grid;grid-template-columns:repeat\(4,1fr\)\}/.test(src) && /class="bd-seg bd-seg4">' \+ BANDS\.map/.test(src) && /data-bd="band" data-v="' \+ b \+ '"/.test(src); })());
        ok('해제예고 · 아무것도 안 고르면 오류', !!b({ action: '해제예고' }).error);
        ok('해역 없음 · 조치 없음은 오류', !!b({ units: [], action: '해제' }).error && !!b({ action: '' }).error);
        ok('고른 구역 배열을 복사해 보냄(원본 안 바뀜)', (() => { const u = ['A']; const r = P.buildBody({ key: 'k', units: u, action: '예비취소' }).body; r.units.push('Z'); return u.length === 1; })());
    }

    console.log('F. 미리보기 그리기 · 결정 글');
    {
        const pv = { ok: true, units: [{ unit: '충남북부앞바다', before: '풍랑주의보 발효 중 · 해제 예정 30일 밤', after: '풍랑주의보 발효 중 · 해제 예정 1일 새벽', applied: true, what: '' }, { unit: '평수구역', before: '특보 없음', after: '특보 없음', applied: false, what: '새 통보문이 이김' }], pushes: [{ title: '풍랑주의보 해제 시각 변경', body: '충남북부앞바다\n1일 새벽', childOnly: false }], notes: ['지금은 MMIS 기준이라 사용자에게는 보이지 않습니다.'], canApply: true };
        const h = P.pvHtml(pv);
        ok('구역별 지금 → 반영 뒤 · 걸리지 않는 구역은 까닭과 흐리게', /충남북부앞바다/.test(h) && /해제 예정 30일 밤/.test(h) && /해제 예정 1일 새벽/.test(h) && /걸리지 않음\(새 통보문이 이김\)/.test(h) && /opacity:0\.5/.test(h));
        ok('나갈 알림 제목·본문 · notes 전부', /풍랑주의보 해제 시각 변경/.test(h) && /1일 새벽/.test(h) && /MMIS 기준/.test(h));
        ok('알림이 없으면 「나가는 알림 없음」', /나가는 알림 없음/.test(P.pvHtml(Object.assign({}, pv, { pushes: [] }))));
        ok('미리보기 실패는 까닭을 그대로 보임', /그 건을 찾을 수 없습니다/.test(P.pvHtml({ ok: false, error: '그 건을 찾을 수 없습니다' })));
        ok('결정 글: 일시 있으면 일시 · 해제인데 일시 없으면 「지금」 · 글자는 그대로', P.decisionText({ action: '해제예고', units: ['A'], timeText: '30일 밤' }) === '해제 예정 시각 바꾸기 · A · 30일 밤' && /지금$/.test(P.decisionText({ action: '해제', units: ['A'] })) && /11-30 21:00$/.test(P.decisionText({ action: '발효시각', units: ['A'], timeMs: Date.parse('2026-11-30T12:00:00Z') })));
        ok('생애주기 표: 문제의 통보문 줄 강조 · 줄이 없으면 안내 · 가로로 밀어 볼 수 있는 감싸개', (() => { const t = P.lifeHtml({ unit: 'A', parent: 'A', isParent: true, now: '특보 없음', actions: [], rows: [{ time: '11-30 04:00', office: '대전청', ho: '특보 제11-20호', act: '발표', lines: [], state: '예비', mine: true }] }); return /overflow-x:auto/.test(t) && /문제의 통보문/.test(t) && /이 구역을 말한 줄 없음/.test(t) && /지금: 특보 없음/.test(t) && /<details/.test(t); })());
        ok('근거 문장 강조(mark)', /<mark[^>]*>문장B<\/mark>/.test(P.markText('문장A 문장B 문장C', '문장B')) && !/<mark/.test(P.markText('문장A', '없는문장')));
        ok('반영 뒤 안내 문구', P.SAVED_TEXT === '저장했습니다 — 1분 안에 앱 화면과 알림에 반영됩니다');
    }

    // 사용자 2026-12-08: 「지금 앱상에는 어떻게 반영되어 있는지가 보여야 … 내 눈에 잘 안 띄는 것 같고 … 필요 없다, 이거 조치할 필요 없다, 이미 앱상에서 제대로 반영됐기 때문에 하는 기능이 없는 것 같아」
    console.log('F2. 통보문과 지금 앱 견주기 · [조치 필요 없음] 버튼');
    {
        const units = [{ unit: '남해동부앞바다', parent: '남해동부앞바다', isParent: true, now: 'x', actions: [], rows: [] }, { unit: '남해동부앞바다중거제시동부연안바다', parent: '남해동부앞바다', isParent: false, now: 'x', actions: [], rows: [] }, { unit: '부산앞바다', parent: '부산앞바다', isParent: true, now: '특보 없음', actions: [], rows: [] }];
        const NOW = '풍랑주의보 발효 중 · 해제 예정 8일 새벽(03시~06시)';
        const cmp = (verdict, same) => ({ says: '해제 예정 → 8일 새벽(03~06시)', verdict, rows: [{ unit: '남해동부앞바다', now: NOW, same }, { unit: '남해동부앞바다중거제시동부연안바다', now: NOW, same }, { unit: '부산앞바다', now: '특보 없음', same: null }] });
        const hs = P.cmpHtml({ compare: cmp('same', true), units });
        ok('통보문이 말하는 것 · 지금 앱에 보이는 것 두 칸이 보임', /통보문이 말하는 것/.test(hs) && /해제 예정 → 8일 새벽\(03~06시\)/.test(hs) && /지금 앱에 보이는 것/.test(hs) && hs.indexOf(NOW) > 0, hs.slice(0, 300));
        ok('상태가 같은 구역은 한 줄로 묶고 딸린 구역은 짧은 이름으로', hs.split(NOW).length === 2 && /남해동부앞바다, 거제시동부연안바다/.test(hs), hs);
        ok('같음 표 · 「같습니다」 판정 · 「누를 것이 없습니다」 안내([조치 필요 없음]을 누르라고 하지 않는다)', /class="mk s">같음/.test(hs) && /class="bd-verdict same">✔ 같습니다/.test(hs) && /누를 것이 없습니다/.test(hs) && !/\[조치 필요 없음\]/.test(hs));
        ok('견줄 것 없는 구역은 뒤에 흐리게(— 표)', hs.indexOf('특보 없음') > hs.indexOf(NOW) && /class="row n"><span class="mk n">—/.test(hs));
        ok('바뀌기 전 시각(was)이 있으면 작은 글씨로 덧붙인다 · 없으면 안 그린다', /<small>바뀌기 전 8일 새벽\(00~03시\)<\/small>/.test(P.cmpHtml({ compare: Object.assign(cmp('same', true), { was: '8일 새벽(00~03시)' }), units })) && !/바뀌기 전/.test(hs));
        const hd = P.cmpHtml({ compare: cmp('diff', false), units });
        ok('다르면 다름 표 · 「다릅니다」 판정', /class="mk d">다름/.test(hd) && /class="bd-verdict diff">✖ 다릅니다/.test(hd) && !/같습니다/.test(hd));
        ok('견줄 특보 없음 · 기계가 견주지 않는 종류도 그렇게 적는다(같다·다르다로 보이지 않는다)', /견줄 특보가 지금 없습니다/.test(P.cmpHtml({ compare: cmp('none', null), units })) && /기계가 견주지 않는 종류/.test(P.cmpHtml({ compare: cmp('unknown', null), units })) && !/같습니다|다릅니다/.test(P.cmpHtml({ compare: cmp('none', null), units })));
        ok('구역이 넷 이상이면 「외 N곳」', /A, B 외 2곳/.test(P.cmpHtml({ compare: { says: 's', verdict: 'none', rows: ['A', 'B', 'C', 'D'].map((u) => ({ unit: u, now: '특보 없음', same: null })) }, units: [] })));
        // 같은 통보문의 다른 건이 맡은 구역(rows[].other) — 사용자 2026-12-10(대구청 제12-31호): 「통보문 하나 안에 참고사항으로 3개가 들어가 있거든」
        const ho = P.cmpHtml({ compare: { says: '해제 예정 → 11일 오전(09시~12시)', verdict: 'same', rows: [{ unit: 'A', now: '풍랑주의보 발효 중 · 해제 예정 11일 오전(09시~12시)', same: true }, { unit: 'B', now: '풍랑주의보 발효 중 · 해제 예정 12일 밤(21시~24시)', same: null, other: true }, { unit: 'C', now: '특보 없음', same: null }] }, units: [] });
        ok('다른 건이 맡은 구역은 「다른 건」으로 적는다(「다름」이 아니다) · 견줄 것이 없는 구역의 「—」와 따로 묶인다', />다른 건<\/span>/.test(ho) && !/>다름</.test(ho) && (ho.match(/class="mk n"/g) || []).length === 2 && />—<\/span>/.test(ho), ho);
        ok('서버가 other 를 안 주는 종전 자료는 종전대로 「—」', !/다른 건/.test(P.cmpHtml({ compare: cmp('none', null), units })));
        // 통보문 문장이 말하지 않은 구역(rows[].outside) — 사용자 2026-12-11(강원청 제12-30호 「이거 제대로 반영된건가?」): 묶음 이름 「동해중부앞바다」 문장에서 먼바다까지 「다름」으로 나왔다
        const hx = P.cmpHtml({ compare: { says: '해제 예정 → 오늘(11일) 13시', verdict: 'same', rows: [{ unit: 'A', now: '풍랑주의보 발효 중 · 해제 예정 2026년 12월 11일 13시 00분', same: true }, { unit: 'B', now: '풍랑주의보 발효 중 · 해제 예정 12일 밤(21시~24시)', same: null, outside: true }, { unit: 'C', now: '풍랑주의보 발효 중 · 해제 예정 12일 밤(21시~24시)', same: null, other: true }, { unit: 'D', now: '특보 없음', same: null }] }, units: [] });
        ok('문장이 말하지 않은 구역은 「견주지 않음」으로 적고 지금 상태를 그대로 보인다(「다름」이 아니다) · 「다른 건」「—」와 따로 묶인다', />견주지 않음<\/span><span[^>]*><b>풍랑주의보 발효 중 · 해제 예정 12일 밤\(21시~24시\)<\/b><small>B</.test(hx) && />다른 건<\/span>/.test(hx) && />—<\/span>/.test(hx) && !/>다름</.test(hx) && (hx.match(/class="mk n"/g) || []).length === 3, hx);
        ok('서버가 outside 를 안 주는 종전 자료에는 「견주지 않음」이 없다', !/견주지 않음/.test(ho) && !/견주지 않음/.test(P.cmpHtml({ compare: cmp('none', null), units })));
        ok('서버가 비교 값을 안 주면 칸을 그리지 않는다 · HTML 이스케이프', P.cmpHtml({ units }) === '' && !/<script/.test(P.cmpHtml({ compare: { says: '<script>', verdict: 'diff', rows: [{ unit: '<script>', now: '<script>', same: false }] }, units: [] })));
        const item = { key: 'k', office: '부산청', ho: '제12-20호', inMs: 0, 종류: '해제예고변경', 해역표현: '남해동부앞바다', 근거문장: '문장', 까닭: 'c', state: '결정 대기', units: [], suggest: [] };
        const dh = P.detailHtml({ item, sections: [], units, compare: cmp('same', true) }, {});
        ok('건 화면 맨 위가 비교 칸(「무슨 건인가」보다 앞)', dh.indexOf('통보문과 지금 앱 견주기') >= 0 && dh.indexOf('통보문과 지금 앱 견주기') < dh.indexOf('무슨 건인가'));
        const f0 = P.footHtml({ hasAction: false, pvOk: false, settled: false }), f1 = P.footHtml({ hasAction: false, pvOk: false, settled: true });
        ok('[조치 필요 없음]은 밑줄 글씨가 아니라 버튼(bd-btn) · 누르면 dismiss', /<button type="button" class="bd-btn bd-none" data-bd="dismiss">조치 필요 없음/.test(f0) && !/bd-ghost/.test(f0) && !/text-decoration:underline/.test(f0), f0);
        ok('버튼 높이가 [미리보기]·[반영]과 같다(46px)', (() => { const src = fs.readFileSync(path.join(root, 'client/js/admin/admin_bulletin_decide.js'), 'utf8'); return /\.bd-none\{[^}]*min-height:46px/.test(src) && /\.bd-foot-row \.bd-btn\{min-height:46px/.test(src) && !/\.bd-ghost\{/.test(src); })());
        ok('평소에는 [미리보기][반영] 아래 · 조치할 것이 없는 건(이미 반영됨·지나감)은 버튼이 없고 「누를 것이 없습니다」(사용자 2026-12-14)', f0.indexOf('data-bd="dismiss"') > f0.indexOf('data-bd="apply"') && !/data-bd="dismiss"/.test(f1) && /누를 것이 없습니다/.test(f1) && /data-bd="preview"/.test(f1) && /data-bd="apply"/.test(f1), f1);
        ok('견줄 특보 없음(지나감) 판정 글도 「누를 것이 없습니다」', /누를 것이 없습니다/.test(P.cmpHtml({ compare: cmp('none', null), units })));
        ok('[미리보기]·[반영]의 눌림 조건은 그대로', /data-bd="preview" disabled/.test(f0) && /data-bd="apply" disabled/.test(f0) && !/data-bd="preview" disabled/.test(P.footHtml({ hasAction: true, pvOk: false, settled: false })) && !/disabled/.test(P.footHtml({ hasAction: true, pvOk: true, settled: false })));
    }

    console.log('G. 요청 실패는 삼키지 않는다');
    {
        ok('실패 문구: 불러오지 못했습니다(까닭)', P.failText('HTTP 500') === '불러오지 못했습니다(HTTP 500)');
        const mk = (impl) => load(impl).window.__bdPure.api;
        const r500 = await mk(async () => ({ ok: false, status: 500, json: async () => ({}) }))('GET', '/x');
        ok('HTTP 500 → ok:false · error 에 HTTP 500', r500.ok === false && /HTTP 500/.test(r500.error), r500);
        const r401 = await mk(async () => ({ ok: false, status: 401, json: async () => ({}) }))('GET', '/x');
        ok('HTTP 401 → 관리자 로그인이 필요합니다', r401.ok === false && /관리자 로그인이 필요/.test(r401.error), r401);
        const rNet = await mk(async () => { throw new Error('Failed to fetch'); })('GET', '/x');
        ok('네트워크 끊김 → 던지지 않고 ok:false · 까닭', rNet.ok === false && /Failed to fetch/.test(rNet.error), rNet);
        const rBody = await mk(async () => ({ ok: true, status: 200, json: async () => ({ ok: false, error: '일시가 이미 지났습니다', changed: true }) }))('POST', '/x', { a: 1 });
        ok('200 이어도 ok:false 면 실패로 · changed 를 그대로 전함', rBody.ok === false && rBody.changed === true && /이미 지났/.test(rBody.error), rBody);
        const rJson = await mk(async () => ({ ok: false, status: 502, json: async () => { throw new Error('not json'); } }))('GET', '/x');
        ok('JSON 이 아닌 오류 응답도 HTTP 번호로 알림', rJson.ok === false && /HTTP 502/.test(rJson.error), rJson);
        const seen = []; const rOk = await mk(async (u, o) => { seen.push({ u, o }); return { ok: true, status: 200, json: async () => ({ ok: true, items: [] }) }; })('POST', '/api/admin/bulletin-decide/preview', { key: 'k' });
        ok('성공 · 본문은 JSON 으로 · 캐시 안 씀', rOk.ok === true && seen[0].o.method === 'POST' && seen[0].o.body === '{"key":"k"}' && seen[0].o.cache === 'no-store' && /json/.test(seen[0].o.headers['Content-Type']));

        // mount: 실패하면 상자에 실패 문구가 그려진다(빈 목록처럼 보이지 않는다)
        const el = { innerHTML: '' };
        const sb2 = load(async () => ({ ok: false, status: 500, json: async () => ({}) })); sb2.document.getElementById = (id) => (id === 'bw-decide-box' ? el : null);
        await sb2.window.__bdMount();
        ok('목록 불러오기 실패 → 상자에 「불러오지 못했습니다(HTTP 500)」', /불러오지 못했습니다\(HTTP 500\)/.test(el.innerHTML) && !/결정을 기다리는 건이 없습니다/.test(el.innerHTML), el.innerHTML.slice(0, 300));
        const el2 = { innerHTML: '' };
        const sb3 = load(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, head: { aiLastAt: null, aiFailed: [], listsOkMs: 0 }, items: [] }) })); sb3.document.getElementById = () => el2;
        await sb3.window.__bdMount();
        ok('목록 불러오기 성공(건 없음) → 「결정을 기다리는 건이 없습니다」', /결정을 기다리는 건이 없습니다/.test(el2.innerHTML) && /새로 고침/.test(el2.innerHTML), el2.innerHTML.slice(0, 200));
    }

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
