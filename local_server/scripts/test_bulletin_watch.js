/**
 * 통보문 관찰기(services/bulletin_watch) · 내려받기(routes/bulletin_watch) 검사.
 * 실행: node local_server/scripts/test_bulletin_watch.js
 * 사용자 확정 2026-11-15: 「빈 통보문으로 올라왔을때에는 해당 통보문을 계속 확인하는 로직이 필요… 내용이 채워질때까지」.
 * 대기 중(빈 통보문을 기다리는 동안) 일어날 수 있는 일을 표로 열거해 하나씩 고정한다(CLAUDE.md 결정로그 「대기 중 상태 변화 전수 열거」):
 *   그대로 빔 · 일부만 채움 · 다 채움 · 번호(code)가 바뀌어 다시 올라옴 · 목록 글자만 바뀜 · 본문 받기 실패 · 목록 받기 실패 ·
 *   세션 끊김 · 로그인 거부 · 하루 넘게 빔 · 채운 뒤 고침 · 겹친 실행.
 * 시각은 고정값만 쓴다(시각 의존 테스트 금지).
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { createWatch, isEmpty } = require('../services/bulletin_watch');
const { reportMarkdown, createRouter } = require('../routes/bulletin_watch');

let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x !== undefined ? ' — ' + JSON.stringify(x) : '')); } };
const T0 = Date.parse('2026-11-14T03:00:00Z');   // 12:00 KST
// 실제 꼴 번호(4번째 칸 = 발표시각) — 「사라짐」 판정이 이 시각으로 목록 기간 안쪽인지 본다
const code = (n, fc = '202611141200', rpt = '6', stn = '184') => `${rpt}|${stn}|${n}|${fc}|4|${fc}00`;
const C0 = code(10), C1 = code(11), C2 = code(12), C9 = code(19, '202611141200', '6', '109'), Y1 = code(21, '202611141200', '7');

/** 가짜 dmdw: lists['184|6'] = [{code, value}], details[code] = result. 호출 수를 센다. */
function fakeDmdw() {
    const f = { lists: {}, details: {}, calls: { list: 0, detail: 0, login: 0 }, failList: null, failDetail: new Set(), loginFail: false, loseSessionOnce: false };
    f.login = async () => { f.calls.login++; if (f.loginFail) throw new Error('로그인 거부(statecode=11)'); };
    f.post = async (p, form) => {
        if (f.loseSessionOnce) { f.loseSessionOnce = false; throw Object.assign(new Error('세션 끊김 302'), { sessionLost: true }); }
        if (p.endsWith('List.json')) {
            f.calls.list++;
            const k = form.stnId + '|' + form.rpt;
            if (f.failList === k) throw new Error('HTTP 500');
            if (form.rpt === '6' && form.wrnKindNm !== '') throw new Error('종류를 거르면 안 된다');
            return f.lists[k] || [];
        }
        f.calls.detail++;
        if (f.failDetail.has(form.rpt)) throw new Error('timeout');
        return { result: f.details[form.rpt] || null };
    };
    return f;
}
function setup() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-'));
    const f = fakeDmdw();
    let t = T0;
    const w = createWatch({ post: f.post, login: f.login, now: () => t, dir, sleep: async () => {}, gapMs: 0 });
    const events = () => w.days().flatMap((d) => w.readDay(d));
    return { f, w, dir, tick: (m) => { t += m * 60e3; }, events, kinds: () => events().map((e) => e.kind) };
}
const FULL6 = { t1Title: '제11-1호', t1: '풍랑주의보 발표', t2: '(1) 풍랑주의보 발표 : 제주도남쪽바깥먼바다', t6: 'o 풍랑주의보 : 제주도남쪽바깥먼바다', tmIn: '2026-11-14 12:00:00.0' };
const EMPTY6 = { t1Title: '제11-1호', t1: '', t2: '', t6: '', tmIn: '2026-11-14 12:00:00.0' };

console.log('A. 빈 판정');
ok('특보: 제목·해당구역·발효 중 칸 중 하나라도 비면 빈 것', isEmpty('6', EMPTY6) && isEmpty('6', { ...FULL6, t2: '<br>' }) && !isEmpty('6', FULL6));
ok('예비: 목록·유효시각 칸 중 하나라도 비면 빈 것', isEmpty('7', { t4: '', t5: '2026-11-14 23:58' }) && !isEmpty('7', { t4: 'o 없음', t5: '2026-11-14 23:58' }));
ok('본문이 없으면(null) 빈 것', isEmpty('6', null));

(async () => {
    console.log('B. 내용이 있는 새 통보문');
    {
        const s = setup();
        s.f.lists['184|6'] = [{ code: C1, value: '[ 특보 ] 제11-1호 : 2026.11.14.12:00 / 풍랑주의보 발표 (*)' }];
        s.f.details[C1] = FULL6;
        await s.w.run();
        const e = s.events()[0];
        ok('「새 통보문」 1건(첫 회차라 이미 있던 것 표시), 내용 있음, 본문 원본 그대로 저장', e.kind === 'new' && e.baseline === true && e.empty === false && e.result.t2 === FULL6.t2 && /제주청/.test(e.설명));
        ok('목록은 관서 8곳 × (특보·예비) = 16번, 특보는 종류를 거르지 않음', s.f.calls.list === 16);
        const d0 = s.f.calls.detail;
        s.tick(1); await s.w.run();
        ok('1분 뒤에는 본문을 다시 받지 않음(내용 있음)', s.f.calls.detail === d0);
        s.tick(2); await s.w.run();
        ok('3분째 한 번 다시 확인', s.f.calls.detail === d0 + 1);
        s.tick(7); await s.w.run();
        ok('10분째 한 번 더 확인', s.f.calls.detail === d0 + 2);
        s.tick(5); await s.w.run();
        ok('그 뒤로는 안 받음', s.f.calls.detail === d0 + 2);
        ok('바뀐 게 없으면 기록 없음', s.kinds().join() === 'new');
    }

    console.log('B3. 3일 전부터 받기');
    {
        const s = setup(); const seen = [];
        const post0 = s.f.post; s.f.post = async (p, form) => { if (p.endsWith('List.json')) seen.push(form.startDate + '~' + form.endDate); return post0(p, form); };
        const w = createWatch({ post: s.f.post, login: s.f.login, now: () => T0, dir: s.dir, sleep: async () => {}, gapMs: 0 });
        await w.run();
        ok('목록은 3일 전 날짜부터 오늘까지(이미 발표·발효된 특보부터)', seen.length === 16 && seen.every((x) => x === '20261111~20261114'), seen[0]);
    }
    {
        const s = setup();
        const OLD = code(30, '202611110100');   // 기간 시작(11-11 00시) 바로 안쪽 — 곧 저절로 빠질 것
        s.f.lists['184|6'] = [{ code: OLD, value: 'old' }, { code: C1, value: 'v1' }]; s.f.details[OLD] = FULL6; s.f.details[C1] = FULL6;
        await s.w.run();
        s.f.lists['184|6'] = [{ code: C1, value: 'v1' }];   // 날짜가 넘어가 목록 기간 밖으로 빠짐
        s.tick(1); await s.w.run();
        ok('기간 끝자락에서 저절로 빠진 옛 통보문은 「사라짐」으로 안 봄', !s.kinds().includes('gone'));
        s.tick(4 * 24 * 60); await s.w.run();
        s.f.lists['184|6'] = [{ code: C1, value: 'v1' }];
        s.tick(2 * 24 * 60); await s.w.run();
        ok('목록에 아직 있는 통보문은 오래돼도 「새 통보문」으로 다시 잡지 않음', s.kinds().filter((k) => k === 'new').length === 2);
    }
    {   // 목록에서 빠진 통보문도 처음 본 뒤 15일까지 들고 있는다(사용자 결정 2026-11-18 「10일로 하자」 → 2026-11-23 「일단 15일 보관토록」 — 통보문 없이 이어지는 특보가 계산에서 빠지지 않게 · 점검 때 AI 해석 기록이 남게)
        const s = setup();
        const OLD = code(31, '202611110100');
        s.f.lists['184|6'] = [{ code: OLD, value: 'old' }, { code: C1, value: 'v1' }]; s.f.details[OLD] = FULL6; s.f.details[C1] = FULL6;
        await s.w.run();
        s.f.lists['184|6'] = [{ code: C1, value: 'v1' }];
        const has = () => s.w.bulletins().some((b) => b.code === OLD);
        s.tick(6 * 24 * 60); await s.w.run();
        ok('목록에서 빠지고 6일이 지나도 본문을 들고 있음(종전 5일이면 지워졌다)', has());
        s.tick(8 * 24 * 60 + 23 * 60); await s.w.run();
        ok('14일 23시간째까지 들고 있음(종전 10일이면 지워졌다)', has());
        s.tick(2 * 60); await s.w.run();
        ok('15일이 넘으면 지움 · 목록에 남아 있는 통보문은 그대로', !has() && s.w.bulletins().some((b) => b.code === C1));
    }

    console.log('B4. 본문 없는 옛 기록 채우기');
    {
        const s = setup();
        s.f.lists['184|6'] = [{ code: C1, value: 'v1' }]; s.f.details[C1] = FULL6;
        await s.w.run();
        const st = JSON.parse(fs.readFileSync(path.join(s.dir, 'state.json'), 'utf8'));
        delete st.seen[C1].result; fs.writeFileSync(path.join(s.dir, 'state.json'), JSON.stringify(st));   // 01:05 이전에 본 기록 흉내
        const w2 = createWatch({ post: s.f.post, login: s.f.login, now: () => T0 + 60e3, dir: s.dir, sleep: async () => {}, gapMs: 0 });
        ok('옛 기록은 bulletins() 에 안 나옴(본문 없음)', w2.bulletins().length === 0);
        const d = s.f.calls.detail; await w2.run();
        ok('다음 회차에 본문을 한 번 다시 받아 채움 → bulletins() 에 나옴', s.f.calls.detail === d + 1 && w2.bulletins().length === 1 && w2.bulletins()[0].result.t2 === FULL6.t2);
        const d2 = s.f.calls.detail; await w2.run();
        ok('채운 뒤엔 다시 안 받음', s.f.calls.detail === d2);
    }

    console.log('C. 빈 통보문 → 채워질 때까지 매분');
    {
        const s = setup();
        s.f.lists['184|6'] = [{ code: C1, value: '[ 특보 ] 제11-1호 : 2026.11.14.12:00 /  (*)' }];
        s.f.details[C1] = EMPTY6;
        await s.w.run();
        ok('처음 빈 채로 보면 「빈」 표시', s.events()[0].empty === true && /비어 있다/.test(s.events()[0].설명));
        let d = s.f.calls.detail;
        for (let i = 0; i < 4; i++) { s.tick(1); await s.w.run(); }
        ok('비어 있는 동안 매분 다시 받음(4분 → 4번 이상)', s.f.calls.detail - d >= 4);
        ok('그대로 비어 있으면 기록이 늘지 않음', s.kinds().join() === 'new');
        s.f.details[C1] = { ...EMPTY6, t1: '풍랑주의보 발표' };
        s.tick(1); await s.w.run();
        ok('일부만 채워지면 「내용 바뀜」(아직 빔)', s.events().at(-1).kind === 'detail_changed' && s.events().at(-1).empty === true);
        s.f.details[C1] = FULL6;
        s.tick(1); await s.w.run();
        const e = s.events().at(-1);
        ok('다 채워지면 「채워짐」 + 걸린 분(처음 빈 채로 본 뒤 6분)', e.kind === 'filled' && e.emptyMinutes === 6 && e.result.t2 === FULL6.t2, e);
        d = s.f.calls.detail;
        s.tick(1); await s.w.run();
        ok('채워진 뒤에는 매분 받지 않음', s.f.calls.detail === d);
        s.f.details[C1] = { ...FULL6, t6: 'o 풍랑경보 : 제주도남쪽바깥먼바다' };
        s.tick(2); await s.w.run();   // 채워진 뒤 3분 → 한 번 다시 확인
        ok('채운 뒤 고친 것도 다시 확인 때 「내용 바뀜」으로 남음', s.events().at(-1).kind === 'detail_changed' && s.events().at(-1).empty === false);
    }

    console.log('D. 번호가 바뀌어 다시 올라옴 · 목록 글자만 바뀜');
    {
        const s = setup();
        s.f.lists['184|6'] = [{ code: C1, value: 'v1' }];
        s.f.details[C1] = EMPTY6;
        await s.w.run();
        s.f.lists['184|6'] = [{ code: C2, value: 'v1' }];
        s.f.details[C2] = FULL6;
        s.tick(1); await s.w.run();
        const k = s.kinds();
        ok('옛 번호는 「목록에서 사라짐」(빈 채로 있던 것 표시), 새 번호는 「새 통보문」', k.includes('gone') && s.events().find((e) => e.kind === 'gone').wasEmpty === true && k.filter((x) => x === 'new').length === 2);
        s.tick(1); await s.w.run();
        ok('사라짐은 한 번만 기록', s.kinds().filter((x) => x === 'gone').length === 1);
        s.f.lists['184|6'] = [{ code: C2, value: 'v2' }];
        s.tick(1); await s.w.run();
        ok('목록 글자만 바뀌면 「목록 글자 바뀜」(전·후 함께)', s.events().at(-1).kind === 'list_changed' && s.events().at(-1).before === 'v1' && s.events().at(-1).after === 'v2');
    }

    console.log('E. 실패·세션');
    {
        const s = setup();
        s.f.lists['184|6'] = [{ code: C1, value: 'v1' }];
        s.f.details[C1] = FULL6;
        s.f.failDetail.add(C1);
        await s.w.run();
        ok('새 통보문 본문을 못 받으면 오류 기록 + 빈 것으로 보고 다음 분에 다시', s.kinds().includes('error') && s.events().find((e) => e.kind === 'new').empty === true);
        s.f.failDetail.clear();
        s.tick(1); await s.w.run();
        ok('다음 분에 받으면 「채워짐」으로 이어짐', s.events().at(-1).kind === 'filled');

        s.f.failList = '159|7';
        s.f.lists['184|6'] = [];   // C1 이 목록에서 빠졌지만
        s.tick(1); await s.w.run();
        ok('목록 하나를 못 받은 회차엔 「사라짐」을 판단하지 않음', !s.kinds().includes('gone') && s.events().at(-1).kind === 'error');
        s.f.failList = null;
        s.tick(1); await s.w.run();
        ok('목록을 다 받은 회차에 판단', s.kinds().includes('gone'));

        const before = s.f.calls.login;
        s.f.loseSessionOnce = true;
        s.tick(1); await s.w.run();
        ok('세션이 끊기면 다시 로그인하고 이어감(오류 없음)', s.f.calls.login === before + 1 && s.events().at(-1).kind !== 'error');
    }
    {
        const s = setup();
        s.f.loginFail = true;
        await s.w.run();
        const n1 = s.f.calls.login;
        ok('로그인 거부되면 오류 기록', s.kinds().every((k) => k === 'error') && s.kinds().length > 0);
        s.tick(1); await s.w.run();
        s.tick(10); await s.w.run();
        ok('거부 뒤 30분은 다시 로그인하지 않음(계정 잠김 방지)', s.f.calls.login === n1);
        s.f.loginFail = false;
        s.tick(20); await s.w.run();
        ok('30분 지나면 다시 시도해 정상', s.f.calls.login === n1 + 1 && s.f.calls.list > 0);
    }

    console.log('B2. 관찰 시작 때 이미 있던 통보문');
    {
        const s = setup();
        s.f.lists['184|6'] = [{ code: C0, value: 'v0' }];
        s.f.details[C0] = FULL6;
        await s.w.run();
        s.f.lists['184|6'].push({ code: C1, value: 'v1' }); s.f.details[C1] = FULL6;
        s.tick(1); await s.w.run();
        const ev = s.events();
        ok('첫 회차 것은 「이미 있던」 표시, 그 뒤 것은 진짜 새 통보문', ev[0].baseline === true && /이미 있던/.test(ev[0].설명) && ev[1].baseline === undefined && /새 통보문/.test(ev[1].설명));
        ok('보고서 요약의 새 통보문 수에서 뺌', /- 새 통보문: 1건/.test(reportMarkdown(ev, 'all')) && /이미 있던 통보문: 1건/.test(reportMarkdown(ev, 'all')));
    }
    {
        const s = setup();
        s.f.failList = '184|6';
        await s.w.run();
        s.f.failList = null; s.f.lists['109|6'] = [{ code: C9, value: 'v9' }]; s.f.details[C9] = FULL6;
        s.tick(1); await s.w.run();
        ok('목록을 다 못 받은 첫 회차 뒤에도 기준은 다음 온전한 회차에 선다', s.events().find((e) => e.kind === 'new').baseline === true);
    }

    console.log('F. 하루 넘게 빔 · 겹친 실행');
    {
        const s = setup();
        s.f.lists['184|7'] = [{ code: Y1, value: '< 예비 > 제11-1호' }];
        s.f.details[Y1] = { t4: '', t5: '' };
        await s.w.run();
        s.tick(24 * 60 + 1);
        const d = s.f.calls.detail; await s.w.run();
        ok('하루가 지나도 비어 있으면 그만 받음', s.f.calls.detail === d);
    }
    {
        const s = setup();
        const p1 = s.w.run(), p2 = s.w.run();
        const r2 = await p2; await p1;
        ok('앞 실행이 안 끝났으면 다음 실행은 건너뜀', r2.skipped === true);
    }

    console.log('G. 내려받기 보고서');
    {
        const s = setup();
        s.f.lists['184|6'] = [{ code: C1, value: 'v1' }];
        s.f.details[C1] = EMPTY6;
        await s.w.run();
        s.f.details[C1] = FULL6; s.tick(2); await s.w.run();
        const md = reportMarkdown(s.events(), 'all');
        ok('요약에 빈 통보문 수·채워짐·걸린 분', /처음 볼 때 비어 있던 통보문: 1건 · 그중 채워진 것: 1건 \(채워지기까지 2분\)/.test(md), md.slice(0, 600));
        ok('기록 시각은 한국 시각(+09:00)', s.events()[0].at === '2026-11-14T12:00:00.000+09:00', s.events()[0].at);
        ok('쉬운 설명 줄과 원본 JSON 줄이 함께', /\[빈 통보문이 채워짐\]/.test(md) && /```jsonl[\s\S]*"kind":"filled"/.test(md));
        const router = createRouter({ watch: { days: () => s.w.days(), readDay: (d) => s.w.readDay(d) }, authorize: (q, r, n) => n() });
        const layer = router.stack.find((l) => l.route && l.route.path === '/api/admin/bulletin-watch/report.md');
        const res = { h: {}, set(k, v) { this.h[k] = v; }, status(c) { this.code = c; return this; }, json(o) { this.body = o; }, send(b) { this.body = b; } };
        layer.route.stack.at(-1).handle({ query: { day: 'bad' } }, res);
        ok('날짜 형식이 틀리면 400', res.code === 400);
        const res2 = { ...res, h: {}, code: undefined };
        layer.route.stack.at(-1).handle({ query: { day: 'all' } }, res2);
        ok('전체 내려받기 = 마크다운 첨부', /markdown/.test(res2.h['Content-Type']) && /attachment/.test(res2.h['Content-Disposition']) && /# 통보문 관찰 기록/.test(res2.body));
    }

    console.log('로그인이 안 되면 관리자 푸시 — 사용자 2026-11-18 「방재기상플랫폼 로그인이 갑자기 안되면 관리자에게 푸시」');
    {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-login-')), f = fakeDmdw(); let t = T0; const seen = [];
        const mk = () => createWatch({ post: f.post, login: f.login, now: () => t, dir, sleep: async () => {}, gapMs: 0, onLogin: (r) => seen.push(r.ok ? 'ok' : '실패:' + r.error.message) });
        let w = mk();
        await w.run();
        ok('로그인이 되면 「됨」을 한 번 알린다(세션이 살아 있는 동안은 다시 로그인하지 않는다)', seen.join() === 'ok', seen);
        await w.run();
        ok('… 다음 회차에는 로그인을 다시 하지 않으므로 알림도 없다', seen.join() === 'ok', seen);
        // 서버가 다시 뜬 뒤(세션 없음) 로그인 거부
        w = mk(); f.loginFail = true; seen.length = 0;
        await w.run();
        ok('로그인이 거부되면 그 사유와 함께 「안 됨」을 알린다 — 목록 16개가 모두 로그인을 거쳐도 시도는 한 번(나머지는 쉬는 중)', seen.join() === '실패:로그인 거부(statecode=11)', seen);
        t = T0 + 10 * 60e3; await w.run();
        ok('쉬는 30분 동안은 시도하지 않으니 알림도 없다', seen.length === 1, seen);
        t = T0 + 31 * 60e3; await w.run();
        ok('30분 뒤 다시 시도해 또 거부되면 다시 「안 됨」(푸시를 또 보낼지는 알림 쪽이 정한다)', seen.length === 2 && seen[1] === seen[0], seen);
        t = T0 + 62 * 60e3; f.loginFail = false; await w.run();
        ok('다시 되면 「됨」', seen.length === 3 && seen[2] === 'ok', seen);
        const boom = createWatch({ post: f.post, login: f.login, now: () => t, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'bw-login2-')), sleep: async () => {}, gapMs: 0, onLogin: () => { throw new Error('알림 고장'); } });
        const st = await boom.run();
        ok('알림 쪽이 던져도 수집은 그대로 돈다', st.lists === 16, st);
        // 사유 문장
        const W = require('../services/bulletin_watch');
        ok('사유: 상태 코드 11 = 비밀번호 만료 · 00 미등록 · 01 승인 대기 · 모르는 코드는 숫자 그대로', W.loginReason(new Error('로그인 거부(statecode=11)')) === '로그인 거부 — 비밀번호 만료'
            && W.loginReason(new Error('로그인 거부(statecode=00)')) === '로그인 거부 — 미등록 계정' && W.loginReason(new Error('로그인 거부(statecode=01)')) === '로그인 거부 — 승인 대기'
            && W.loginReason(new Error('로그인 거부(statecode=null)')) === '로그인 거부 — 상태 코드 null');
        ok('사유: 연결 문제는 「로그인 실패 — 시간초과」처럼', W.loginReason(new Error('timeout')) === '로그인 실패 — 시간초과' && W.loginReason(new Error('HTTP 503')) === '로그인 실패 — HTTP 503');
        // 실제 알림기(임시 파일·가짜 발송)에 물려 푸시 문장까지
        const A = require('../services/collect_fail_alert'); const calls = []; let ct = Date.parse('2026-11-18T13:30:00Z');   // 22:30 KST
        const al = A.createAlerter({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bw-al-')), 'a.json'), clock: () => ct, send: async (title, body, data) => { calls.push({ title, body, data }); return { delivered: true }; } });
        await W.reportLogin({ ok: true }, al);
        ok('처음부터 잘 되면 푸시 없음', calls.length === 0);
        await W.reportLogin({ ok: false, error: new Error('로그인 거부(statecode=11)') }, al);
        ok('안 되기 시작하면 관리자 푸시 1통 — 무엇이·왜·언제부터', calls.length === 1 && calls[0].title === '자료 수집 실패' && calls[0].body === '특보·예비특보 통보문 (기상청 방재기상플랫폼) 수집 실패 — 로그인 거부 — 비밀번호 만료, 11/18 22:30부터' && calls[0].data.item === 'bulletins', calls);
        ct += 30 * 60e3; await W.reportLogin({ ok: false, error: new Error('로그인 거부(statecode=11)') }, al);
        ct += 30 * 60e3; await W.reportLogin({ ok: false, error: new Error('timeout') }, al);
        ok('안 되는 동안(사유가 바뀌어도)은 다시 보내지 않는다', calls.length === 1, calls);
        ct += 30 * 60e3; await W.reportLogin({ ok: true }, al);
        ok('다시 되면 「복구」 1통', calls.length === 2 && calls[1].title === '자료 수집 복구' && calls[1].body === '특보·예비특보 통보문 (기상청 방재기상플랫폼) 수집 복구 — 11/19 00:00', calls);
        ct += 60e3; await W.reportLogin({ ok: false, error: new Error('로그인 거부(statecode=11)') }, al);
        ok('복구 뒤 다시 안 되면 다시 1통', calls.length === 3 && /11\/19 00:01부터/.test(calls[2].body), calls);
        ok('운영 관찰기는 로그인 결과를 알림에 잇는다(getReal 의 onLogin → reportLogin)', /createWatch\(\{ post: realPost, login: realLogin, onLogin: \(r\) => \{ reportLogin\(r\); \} \}\)/.test(fs.readFileSync(path.join(__dirname, '..', 'services', 'bulletin_watch.js'), 'utf8')));
    }

    console.log('목록을 다 받은 마지막 시각(listsOkMs) — 📋 팝업이 통보문이 최신인지 볼 때');
    {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-ok-')), f = fakeDmdw(); let t = T0;
        const w = createWatch({ post: f.post, login: f.login, now: () => t, dir, sleep: async () => {}, gapMs: 0 });
        ok('한 번도 못 받았으면 0', w.listsOkMs() === 0);
        await w.run();
        ok('목록 16개를 다 받은 회차의 시각', w.listsOkMs() === T0, w.listsOkMs());
        t = T0 + 60e3; f.failList = '184|6'; await w.run();
        ok('목록 하나라도 못 받은 회차엔 그대로(옛 시각)', w.listsOkMs() === T0, w.listsOkMs());
        t = T0 + 120e3; f.failList = null; await w.run();
        ok('다시 다 받으면 그 시각으로', w.listsOkMs() === T0 + 120e3 && createWatch({ post: f.post, login: f.login, now: () => t, dir }).listsOkMs() === T0 + 120e3);
    }

    console.log('끊긴 동안 보충 — 3일 넘게 목록을 못 받다 돌아오면 마지막으로 다 받은 날의 하루 전부터(최대 10일)');
    {
        const D = 86400e3, ymd = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
        const mk = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-cu-')), f = fakeDmdw(), asked = []; const post = f.post; f.post = async (p, form) => { if (p.endsWith('List.json')) asked.push(form.startDate + '~' + form.endDate); return post(p, form); };
            const c = { dir, f, asked, t: T0 }; c.w = () => createWatch({ post: f.post, login: f.login, now: () => c.t, dir, sleep: async () => {}, gapMs: 0 }); c.ev = () => { const w = c.w(); return w.days().flatMap((d) => w.readDay(d)); }; return c; };
        const full = { t1: '풍랑주의보 발표', t2: 'o 풍랑주의보 : 제주도남쪽먼바다', t6: 'o 풍랑주의보 : 제주도남쪽먼바다' };
        // ① 3일 안의 끊김 — 종전 그대로(3일 전부터), 보충 표시 없음
        { const c = mk(); let w = c.w(); await w.run(); c.asked.length = 0; c.t = T0 + 2 * D; c.f.loginFail = false; w = c.w(); await w.run();
          ok('2일 끊겼다 돌아오면 종전대로 3일 전부터 받는다(보충 아님)', new Set(c.asked).size === 1 && c.asked[0] === ymd(c.t - 3 * D) + '~' + ymd(c.t) && !c.ev().some((e) => /^catch_up/.test(e.kind)), c.asked[0]); }
        // ② 5일 끊김 — 마지막으로 다 받은 날의 하루 전부터 · 받은 통보문에 보충 표시 · 끝나면 평소 기간으로
        { const c = mk(); let w = c.w(); await w.run(); const lastOk = T0;
          c.t = T0 + 5 * D; c.asked.length = 0; const code = '6|184|40|' + ymd(T0 + 1 * D) + '0400|4|x'; c.f.lists['184|6'] = [{ code, value: ' 풍랑주의보 발표 ' }]; c.f.details[code] = full;
          w = c.w(); await w.run();
          const ev = c.ev(), nw = ev.find((e) => e.kind === 'new' && e.code === code);
          ok('5일 끊겼다 돌아오면 「마지막으로 다 받은 날의 하루 전」부터 받는다(16개 목록 모두)', c.asked.length === 16 && new Set(c.asked).size === 1 && c.asked[0] === ymd(lastOk - D) + '~' + ymd(c.t), c.asked[0]);
          ok('그때 받은 통보문은 보충 표시(catchUp)가 붙고 들고 있는 통보문에 들어간다 · 시작·끝 기록이 남는다', !!nw && nw.catchUp === true && w.bulletins().some((b) => b.code === code) && ev.some((e) => e.kind === 'catch_up' && /다시 받아 빠진 통보문을 채운다/.test(e.설명)) && ev.some((e) => e.kind === 'catch_up_done'), ev.map((e) => e.kind));
          ok('보충이 한 회차 안에서 시작해 끝났다 — 보충 중 표시는 이미 꺼졌고, 끝난 시각이 남는다(통보문 기준 실행기가 그 회차를 기준선으로 삼는 근거)', w.catchingUp() === false && w.catchUpEndMs() >= c.t && mk().w().catchUpEndMs() === 0, [w.catchingUp(), w.catchUpEndMs()]);
          c.asked.length = 0; c.t += 60e3; w = c.w(); await w.run();
          ok('보충을 마친 다음 분부터는 평소대로 3일 전부터 · 보충 기록은 한 번만', c.asked[0] === ymd(c.t - 3 * D) + '~' + ymd(c.t) && c.ev().filter((e) => e.kind === 'catch_up').length === 1 && c.ev().filter((e) => e.kind === 'catch_up_done').length === 1, c.asked[0]); }
        // ③ 보충 회차에 새 본문 하나를 못 받음 → 다음 분에도 넓힌 기간 그대로(서버가 다시 떠도) → 받으면 끝
        { const c = mk(); let w = c.w(); await w.run();
          c.t = T0 + 6 * D; const code = '6|184|41|' + ymd(T0 + 1 * D) + '0400|4|y'; c.f.lists['184|6'] = [{ code, value: ' 풍랑주의보 발표 ' }]; c.f.details[code] = full; c.f.failDetail.add(code);
          w = c.w(); await w.run(); const wide = ymd(T0 - D) + '~';
          c.asked.length = 0; c.t += 60e3; w = c.w(); await w.run();   // 새 관찰기(서버 다시 뜸) · 아직 본문 실패
          ok('보충 중 새 본문을 못 받으면 보충을 끝내지 않는다 — 다음 분에도(서버가 다시 떠도) 넓힌 기간으로 받는다', c.asked[0].startsWith(wide) && !c.ev().some((e) => e.kind === 'catch_up_done') && !w.bulletins().some((b) => b.code === code), c.asked[0]);
          c.f.failDetail.clear(); c.asked.length = 0; c.t += 60e3; w = c.w(); await w.run();
          ok('본문이 받아지면 그 통보문이 채워지고 보충을 마친다', c.asked[0].startsWith(wide) && w.bulletins().some((b) => b.code === code) && c.ev().filter((e) => e.kind === 'catch_up_done').length === 1, c.ev().map((e) => e.kind));
          // 목록 하나를 못 받은 보충 회차도 끝내지 않는다
          const c2 = mk(); let w2 = c2.w(); await w2.run(); c2.t = T0 + 6 * D; c2.f.failList = '105|7'; w2 = c2.w(); await w2.run(); c2.asked.length = 0; c2.t += 60e3; c2.f.failList = null; w2 = c2.w(); await w2.run();
          ok('보충 중 목록 하나를 못 받은 회차에도 끝내지 않는다(다음 분에 넓힌 기간으로 다시)', c2.asked[0].startsWith(ymd(T0 - D) + '~') && c2.ev().filter((e) => e.kind === 'catch_up_done').length === 1, c2.asked[0]); }
        // 검토에서 나온 것: 목록 하나가 계속 안 받아지면 보충이 끝없이 이어졌다 → 하루 뒤 그만둔다 · 보충으로 받은 통보문의 「처음 본 때」는 회차 시작 시각 하나
        { const c = mk(); let w = c.w(); await w.run(); c.t = T0 + 6 * D; const start = c.t; c.f.failList = '105|7';
          const c1 = '6|184|50|' + ymd(T0 + 1 * D) + '0400|4|a', c2 = '6|105|51|' + ymd(T0 + 2 * D) + '0400|4|b'; c.f.lists['184|6'] = [{ code: c1, value: ' a ' }]; c.f.lists['105|6'] = [{ code: c2, value: ' b ' }]; c.f.details[c1] = full; c.f.details[c2] = full;
          let tick = 0; const w0 = createWatch({ post: c.f.post, login: c.f.login, now: () => c.t + (tick++) * 1000, dir: c.dir, sleep: async () => {}, gapMs: 0 }); await w0.run();   // 받는 동안 시계가 흐른다
          const st = JSON.parse(fs.readFileSync(path.join(c.dir, 'state.json'), 'utf8'));
          ok('보충으로 받은 통보문들은 「처음 본 때」가 회차 시작 시각 하나다(10일 뒤 한 회차에 함께 지워지게)', st.seen[c1].firstMs === start && st.seen[c2].firstMs === start && st.seen[c1].fullMs !== st.seen[c2].fullMs, [st.seen[c1].firstMs - start, st.seen[c2].firstMs - start]);
          c.t = start + 23 * 3600e3; c.asked.length = 0; w = c.w(); await w.run();
          const still = c.asked[0].startsWith(ymd(T0 - D) + '~') && !c.ev().some((e) => e.kind === 'catch_up_gave_up');
          c.t = start + 24 * 3600e3 + 60e3; w = c.w(); await w.run(); c.asked.length = 0; c.t += 60e3; w = c.w(); await w.run();
          ok('목록 하나가 계속 안 받아지면 보충은 하루 뒤 그만둔다(끝없이 넓은 범위를 묻지 않는다) — 그 전까지는 넓힌 범위 · 그만둔 기록이 남고 평소 3일로 돌아간다', still && c.ev().filter((e) => e.kind === 'catch_up_gave_up').length === 1 && !c.ev().some((e) => e.kind === 'catch_up_done') && c.asked[0] === ymd(c.t - 3 * D) + '~' + ymd(c.t), [still, c.asked[0]]);
          // 그만둔 뒤: 하루는 다시 시작하지 않고, 하루가 지나 목록이 다 받아지면 그때 보충을 마친다
          const before = c.ev().filter((e) => e.kind === 'catch_up').length;
          c.t += 24 * 3600e3 + 120e3; c.f.failList = null; c.asked.length = 0; w = c.w(); await w.run();
          ok('그만둔 뒤 하루는 다시 시작하지 않는다 · 하루 뒤 다시 해 보아 목록이 다 받아지면 보충을 마친다', before === 1 && c.ev().filter((e) => e.kind === 'catch_up').length === 2 && c.ev().filter((e) => e.kind === 'catch_up_done').length === 1 && c.asked[0].startsWith(ymd(T0 - D) + '~'), [before, c.asked[0], c.ev().map((e) => e.kind).filter((k) => /catch/.test(k))]);
          const md = require('../routes/bulletin_watch').reportMarkdown ? require('../routes/bulletin_watch').reportMarkdown(c.ev(), 'all') : null;
          ok('관리자 보고서: 보충 사건이 사람 말로 적히고, 나중에 받은 통보문은 「새 통보문」 수에서 뺀다', md === null || (/끊긴 동안 보충 시작: 2건/.test(md) && /보충 마침: 1건/.test(md) && /보충을 못 마치고 그만둠: 1건/.test(md) && /끊긴 동안 나온 것을 나중에 받은 통보문: 2건/.test(md) && /- 새 통보문: 0건/.test(md)), md && md.split('\n').slice(4, 16).join(' | ')); }
        // ④ 아주 오래 끊김 — 10일까지만 · 처음 켠 때(기준 없음)는 종전대로 3일
        { const c = mk(); let w = c.w(); await w.run(); c.t = T0 + 25 * D; c.asked.length = 0; w = c.w(); await w.run();
          const first = mk(); await first.w().run();
          ok('25일 끊겼다 돌아오면 10일 전부터만(통보문을 기억하는 기간) · 처음 켠 때는 3일 전부터', c.asked[0] === ymd(c.t - 10 * D) + '~' + ymd(c.t) && first.asked[0] === ymd(T0 - 3 * D) + '~' + ymd(T0) && !first.ev().some((e) => /^catch_up/.test(e.kind)), [c.asked[0], first.asked[0]]); }
    }

    // ⑤ 보고서 4종은 자동 반영 열쇠로도 「내려받기만」(2026-11-30 사용자 「1로.」) — 그 밖의 창구는 관리자 토큰만
    {
        const express = require('express'), http = require('http');
        const KEY = 'k'.repeat(40);
        const adminStub = (q, r, n) => (q.get('X-Admin-Token') === 'admin-ok' ? n() : r.status(401).json({ code: 'ADMIN_AUTH_REQUIRED' }));
        const ar = require('../services/nariya_autorun').createAutorun({ file: path.join(os.tmpdir(), 'bw_autorun_' + process.pid + '.json'), env: { NARIYA_AUTOMATION_TOKEN: KEY }, adminCheck: adminStub });
        const app = express(); app.use(express.json());
        app.use(createRouter({ watch: { days: () => [], readDay: () => [] }, compare: { days: () => [], readDay: () => [], reportMarkdown: () => '# 비교' },
            aiLive: { entries: () => [], reportMarkdown: () => '# AI' }, status: { read: () => null }, authorize: adminStub, readAuth: ar.requireAdminOrAutomation }));
        const srv = http.createServer(app); await new Promise((r) => srv.listen(0, r));
        const port = srv.address().port;
        const hit = (method, p2, h) => new Promise((r) => { const q = http.request({ port, path: p2, method, headers: Object.assign({ 'Content-Type': 'application/json' }, h) }, (rs) => { rs.resume(); rs.on('end', () => r(rs.statusCode)); }); q.end(method === 'POST' ? '{}' : undefined); });
        const REPORTS = ['/api/admin/bulletin-watch/report.md?day=all', '/api/admin/bulletin-compare/report.md?day=all', '/api/admin/bulletin-ai-live/report.md', '/api/admin/bulletin-ai/compare/report.md'];
        const auto = await Promise.all(REPORTS.map((p2) => hit('GET', p2, { 'X-Automation-Token': KEY })));
        const admin = await Promise.all(REPORTS.map((p2) => hit('GET', p2, { 'X-Admin-Token': 'admin-ok' })));
        const none = await Promise.all(REPORTS.map((p2) => hit('GET', p2, {})));
        const wrong = await Promise.all(REPORTS.map((p2) => hit('GET', p2, { 'X-Automation-Token': 'k'.repeat(39) + 'x' })));
        ok('보고서 4종: 자동 반영 열쇠로 열린다(200) · 관리자 토큰도 그대로(200)', auto.every((c) => c === 200) && admin.every((c) => c === 200), { auto, admin });
        ok('보고서 4종: 열쇠가 없거나 틀리면 401', none.every((c) => c === 401) && wrong.every((c) => c === 401), { none, wrong });
        const others = [['GET', '/api/admin/bulletin-status'], ['GET', '/api/admin/bulletin-ai/config'], ['POST', '/api/admin/bulletin-ai/config'], ['GET', '/api/admin/bulletin-ai/compare'],
            ['POST', '/api/admin/bulletin-ai/compare/start'], ['POST', '/api/admin/bulletin-ai/compare/stop'], ['GET', '/api/admin/bulletin-ai-trial'], ['POST', '/api/admin/bulletin-ai-trial/start'],
            ['POST', '/api/admin/bulletin-ai-trial/stop'], ['GET', '/api/admin/bulletin-ai-trial/report.md'], ['POST', '/api/admin/bulletin-ai/try-model'], ['POST', '/api/admin/bulletin-ai/try-sea-summary']];
        const oc = await Promise.all(others.map(([m, p2]) => hit(m, p2, { 'X-Automation-Token': KEY })));
        ok('그 밖의 창구 12개(시작·멈춤·설정·특보현황·시험 등)는 자동 반영 열쇠로 401 — 관리자 토큰만', oc.every((c) => c === 401), others.map((o, i) => o[1] + ':' + oc[i]));
        srv.close();
        const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'bulletin_watch.js'), 'utf8');
        ok('기본 readAuth = nariya_autorun.requireAdminOrAutomation(운영 열쇠 NARIYA_AUTOMATION_TOKEN 32자 이상만)', /readAuth = \(req, res, next\) => require\('\.\.\/services\/nariya_autorun'\)\.requireAdminOrAutomation\(req, res, next\)/.test(src));
    }

    console.log('Z. 「다 받은 때」(listsOkMs)를 올리는 조건 — 전체 재검토 2026-11-30(이 시각이 낡으면 통보문 기준 푸시가 멈추고 화면이 잠긴다)');
    {
        const a = setup();
        await a.w.run();
        ok('목록 16개가 모두 배열로 오면 올린다', a.w.listsOkMs() === T0, a.w.listsOkMs());
        const b = setup();
        const realPost = b.f.post; let badShape = { msg: '점검중' };
        const wb = createWatch({ post: async (p, form) => (p.endsWith('List.json') && form.stnId === '184' && form.rpt === '6' ? badShape : realPost(p, form)), login: b.f.login, now: () => T0, dir: b.dir, sleep: async () => {}, gapMs: 0 });
        await wb.run();
        const afterObj = wb.listsOkMs(); badShape = null; await wb.run();
        ok('목록 응답이 배열이 아니면(점검 쪽지·null) 받은 것으로 치지 않는다 — 올리지 않고 오류로 남긴다', afterObj === 0 && wb.listsOkMs() === 0 && wb.days().flatMap((d) => wb.readDay(d)).some((e) => e.kind === 'error' && /목록 꼴이 아님/.test(e.설명)), [afterObj, wb.listsOkMs()]);
        const c = setup();
        c.f.lists['184|6'] = [{ code: C0, value: ' 풍랑주의보 발표 ' }]; c.f.failDetail.add(C0);
        await c.w.run();
        const whileFail = c.w.listsOkMs();
        c.f.failDetail.delete(C0); c.f.details[C0] = FULL6; c.tick(1); await c.w.run();
        ok('목록은 다 받았어도 본문을 못 받은 회차에는 올리지 않는다 · 본문을 받은 회차에 올린다', whileFail === 0 && c.w.listsOkMs() === T0 + 60e3, [whileFail, c.w.listsOkMs()]);
        const d = setup(); let logins = 0;
        const wd = createWatch({ post: async () => { throw Object.assign(new Error('JSON 아님(세션 끊김 추정)'), { sessionLost: true }); }, login: async () => { logins++; }, now: () => T0, dir: d.dir, sleep: async () => {}, gapMs: 0 });
        await wd.run(); const first = logins; await wd.run();
        ok('응답이 계속 세션 끊김 꼴이어도 한 회차에 로그인은 두 번까지(종전 32번) · 다음 회차에는 다시 해 본다', first === 2 && logins === 4 && wd.listsOkMs() === 0, [first, logins]);
    }

    console.log('임시 창구 — 지난 날씨해설 받기(2026-12-05 사용자 「"가"로 진행」)');
    {
        const calls = []; let lost = 1, logins = 0;
        const dmdw = { post: async (p, f) => { calls.push([p, f]); if (lost) { lost--; throw Object.assign(new Error('세션 끊김'), { sessionLost: true }); } return p.includes('List') ? [{ code: '10|108|1|202601010430|1|20260101043500', value: '[해설]' }] : { rpt: 10, result: [{ t1: 'x' }] }; }, login: async () => { logins++; } };
        const router = createRouter({ watch: {}, authorize: (q, r, n) => n(), readAuth: (q, r, n) => n(), dmdw });
        const call = async (path0, query) => { const layer = router.stack.find((l) => l.route && l.route.path === path0); const res = { code: 200, set() {}, status(c) { this.code = c; return this; }, json(o) { this.body = o; } }; await layer.route.stack.at(-1).handle({ query }, res); return res; };
        const auth = router.stack.find((l) => l.route && l.route.path === '/api/admin/dmdw-wcmt/list').route.stack.length === 2;
        ok('두 경로 모두 인증(readAuth)을 거친다', auth && router.stack.find((l) => l.route && l.route.path === '/api/admin/dmdw-wcmt/detail').route.stack.length === 2);
        ok('꼴이 틀리면 400 · 기상청에 묻지 않는다', (await call('/api/admin/dmdw-wcmt/list', { stn: '108', from: '2026-01-01', to: '20260131' })).code === 400 && (await call('/api/admin/dmdw-wcmt/detail', { stn: '108', code: '6|108|1|2026' })).code === 400 && calls.length === 0);
        const r1 = await call('/api/admin/dmdw-wcmt/list', { stn: '108', from: '20260101', to: '20260131', sub: '12' });
        ok('세션이 끊겼으면 한 번 다시 로그인해 다시 묻는다 · 통보문 종류는 10 으로 고정', r1.code === 200 && logins === 1 && calls.length === 2 && calls[1][1].rpt === '10' && calls[1][1].subTitleCd === '12' && r1.body.list.length === 1, { code: r1.code, logins, calls });
        const t0 = Date.now(); const r2 = await call('/api/admin/dmdw-wcmt/detail', { stn: '108', code: '10|108|1|202601010430|1|20260101043500' });
        ok('본문 받기 · 요청 사이 2초 이상 쉰다', r2.code === 200 && r2.body.body.rpt === 10 && Date.now() - t0 >= 1900, Date.now() - t0);
    }

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
