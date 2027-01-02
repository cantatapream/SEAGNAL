/**
 * 격상 가능성 푸시(services/bulletin_escalation_push · push_helpers.generateMessage 'escalation') 검사.
 * 실행: node local_server/scripts/test_bulletin_escalation_push.js
 * 사용자 2026-12-05 확정 사항을 한 줄씩 고정한다 — 새 안내만 · 통보문 시점 변경은 다시 · 날씨해설은 한 번만 · 🔺 가 붙는 해역만 ·
 *   기준선(처음·못 받다 다시)은 푸시 없음 · 문구(제목·예상시점·정보 없음·끝줄) · 받는 설정(발표 정보) · 누르면 가장 위 카드.
 * [연계] 시험 대상: services/bulletin_escalation_push.js · services/push_helpers.js · routes/push.js(소스 확인) · client/fix_popup_logic.js(소스 확인)
 *        나를 쓰는 곳: scripts/refactor/verify_all.sh SUITES
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const E = require('../services/bulletin_escalation_push');
const H = require('../services/push_helpers');

let pass = 0, fail = 0;
const ok = (name, cond, info) => { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (info !== undefined ? ' — ' + JSON.stringify(info) : '')); } };
const K = (s) => Date.parse(s.replace(' ', 'T') + ':00+09:00');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'escpush-'));
let seq = 0;
/** 실행기 하나(가짜 발송·스위치·시계). */
function make(o = {}) {
    const sent = [], c = { bulletin: true, catchUp: false, catchUpEnd: 0, sendOk: () => true, calls: 0, blocked: false };
    const p = E.createEscPush({ file: o.file || path.join(tmp, 's' + (++seq) + '.json'), watch: { catchingUp: () => c.catchUp, catchUpEndMs: () => c.catchUpEnd },
        send: async (g) => { c.calls++; const r = c.sendOk(g[0]); if (r === 'throw') throw new Error('망'); if (r) sent.push(...JSON.parse(JSON.stringify(g))); return !!r; }, staleMs: 10 * 60e3, now: () => 0, blocked: () => c.blocked });
    return { p, sent, c };
}
const WAVE = { kind: 'formal', type: '풍랑', level: '주의보' };
const st = (t, zones) => ({ updatedAt: new Date(t).toISOString(), listsOkMs: t, zones });
const it = (o = {}) => Object.assign({ kind: 'wave', source: '통보문', dayMs: K('2026-12-06 00:00'), label: '새벽(00시~06시)', expMs: K('2026-12-07 00:00') }, o);
const T0 = K('2026-12-05 10:00'), MIN = 60e3;
const quiet = async (fn) => { const o = console.log, w = console.warn; console.log = console.warn = () => {}; try { return await fn(); } finally { console.log = o; console.warn = w; } };

(async () => {
    console.log('A. 견줄 값·예상시점 글·🔺 조건');
    {
        ok('시점 견주기 = 월-일 + 시간대 — 「오후」「오후(12시~18시)」「오후부터」는 같다', E.sigOf(it({ label: '오후' })) === E.sigOf(it({ label: '오후(12시~18시)' })) && E.sigOf(it({ label: '오후부터' })) === E.sigOf(it({ label: '오후' })) && E.sigOf(it({ label: '오후' })) === '12-6 오후', E.sigOf(it({ label: '오후부터' })));
        ok('「오후」와 「늦은 오후」는 다르다 · 날이 다르면 다르다 · 시점이 없으면 빈 글', E.sigOf(it({ label: '늦은 오후(15시~18시)' })) !== E.sigOf(it({ label: '오후(12시~18시)' })) && E.sigOf(it({ dayMs: K('2026-12-07 00:00') })) !== E.sigOf(it()) && E.sigOf({ dayMs: null, label: '' }) === '');
        ok('예상시점 글 — 「12월 6일 새벽(00시~06시)」 · 시점 없으면 빈 글', E.whenOf(it()) === '12월 6일 새벽(00시~06시)' && E.whenOf({ dayMs: null, label: '' }) === '', E.whenOf(it()));
        ok('🔺 조건: 풍랑주의보·풍랑 예비·발효 전 = 붙음 / 특보 없음·풍랑경보·태풍 = 풍랑 가능성 안 붙음', E.shows(WAVE, 'wave') && E.shows({ kind: 'yebi', type: '풍랑', level: '예비' }, 'wave') && !E.shows(undefined, 'wave') && !E.shows({ type: '풍랑', level: '경보' }, 'wave') && !E.shows({ type: '태풍', level: '주의보' }, 'wave') && !E.shows(Object.assign({}, WAVE, { next: { type: '풍랑', level: '경보' } }), 'wave'));
        ok('태풍 가능성은 풍랑경보 해역에도 붙는다 · 이미 태풍특보면 안 붙는다', E.shows({ type: '풍랑', level: '경보' }, 'typhoon') && !E.shows({ type: '풍랑', level: '주의보', next: { type: '태풍', level: '주의보' } }, 'typhoon'));
    }

    console.log('B. 언제 보내나');
    await quiet(async () => {
        const a = make(), Z = { A: WAVE, B: WAVE, C: WAVE };
        let r = await a.p.tick(st(T0, Z), { items: { A: [it()] } });
        global._r1 = [r.baseline, a.sent.length];
        r = await a.p.tick(st(T0 + MIN, Z), { items: { A: [it()], B: [it()], C: [it({ dayMs: null, label: '' })] } });
        global._r2 = [r.sent.map((x) => x.zone + (x.changed ? '*' : '')).join(), JSON.parse(JSON.stringify(a.sent))];
        a.sent.length = 0;
        r = await a.p.tick(st(T0 + 2 * MIN, Z), { items: { A: [it()], B: [it({ label: '새벽' })], C: [it({ dayMs: null, label: '' })] } });
        global._r3 = r.sent.length;
        r = await a.p.tick(st(T0 + 3 * MIN, Z), { items: { A: [it({ label: '밤(18시~24시)' })], B: [it()], C: [it()] } });
        global._r4 = [r.sent.map((x) => x.zone + (x.changed ? '*' : '')).sort().join(), JSON.parse(JSON.stringify(a.sent))];
    });
    ok('처음 켠 회차는 기준선만(푸시 없음) — 이미 떠 있던 안내로 보내지 않는다', !!global._r1[0] && global._r1[1] === 0, global._r1);
    ok('새로 생긴 안내만 보낸다(이미 있던 A 는 안 보냄) · 시점이 같은 해역은 한 줄, 시점 없는 해역은 따로', global._r2[0] === 'B,C' && global._r2[1].length === 1 && global._r2[1][0].templateId === 'escalation' && global._r2[1][0].typeName === '풍랑' && global._r2[1][0].items.length === 2, global._r2);
    ok('같은 안내가 다시 와도(글자만 「새벽」) 안 보낸다', global._r3 === 0, global._r3);
    ok('통보문 안내의 시점이 생기거나(C) 바뀌면(A) 「시점 변경」으로 다시 보낸다 · 그대로인 B 는 안 보냄', global._r4[0] === 'A*,C*' && global._r4[1].every((g) => g.templateId === 'escalation_change'), global._r4);

    await quiet(async () => {
        const a = make(), Z = { A: WAVE };
        await a.p.tick(st(T0, Z), { items: {} });
        await a.p.tick(st(T0 + MIN, Z), { items: { A: [it({ source: '단기전망', label: '새벽부터' })] } });
        const n1 = a.sent.length;
        await a.p.tick(st(T0 + 2 * MIN, Z), { items: { A: [it({ source: '단기전망', label: '' })] } });
        await a.p.tick(st(T0 + 3 * MIN, Z), { items: { A: [it({ source: '단기전망', label: '밤부터' })] } });
        const n2 = a.sent.length;
        await a.p.tick(st(T0 + 4 * MIN, Z), { items: { A: [it({ source: '통보문', label: '밤(18시~24시)' })] } });
        global._c = [n1, n2, a.sent.length, a.sent[a.sent.length - 1].templateId, a.sent[0].items[0].escSource];
    });
    ok('날씨해설에서 온 안내는 처음 한 번만 — 시점 글자가 빠지거나 바뀌어도 다시 안 보낸다', global._c[0] === 1 && global._c[1] === 1 && global._c[4] === '단기전망', global._c);
    ok('그 뒤 통보문이 다른 시점을 알리면 「시점 변경」으로 보낸다', global._c[2] === 2 && global._c[3] === 'escalation_change', global._c);

    await quiet(async () => {
        const a = make();
        await a.p.tick(st(T0, {}), { items: {} });
        let r = await a.p.tick(st(T0 + MIN, { B: { type: '풍랑', level: '경보' } }), { items: { A: [it()], B: [it()], X: [it({ expMs: T0 })] } });
        const n0 = r.sent.length;
        r = await a.p.tick(st(T0 + 2 * MIN, { A: WAVE, B: { type: '풍랑', level: '경보' } }), { items: { A: [it()], B: [it()] } });
        global._d = [n0, r.sent.map((x) => x.zone).join()];
    });
    ok('🔺 가 안 붙는 해역(특보 없음 · 이미 경보 · 때가 지난 안내)은 안 보낸다 → 풍랑주의보가 생기면 그때 보낸다', global._d[0] === 0 && global._d[1] === 'A', global._d);

    await quiet(async () => {
        const a = make(), Z = { A: WAVE };
        await a.p.tick(st(T0, Z), { items: {} });
        await a.p.tick(st(T0 + MIN, Z), { items: { A: [it()] } });
        await a.p.tick(st(T0 + 2 * MIN, {}), { items: { A: [it()] } });           // 특보가 잠깐 빔
        await a.p.tick(st(T0 + 5 * MIN, Z), { items: { A: [it()] } });           // 3분 뒤 돌아옴
        const n1 = a.sent.length;
        await a.p.tick(st(T0 + 6 * MIN, {}), { items: {} });
        await a.p.tick(st(T0 + 6 * MIN + E.KEEP_MS + MIN, {}), { items: {} });   // 6시간 넘게 없음
        await a.p.tick(st(T0 + 7 * MIN + E.KEEP_MS + MIN, Z), { items: { A: [it({ expMs: T0 + 2 * E.KEEP_MS })] } });
        global._e = [n1, a.sent.length];
    });
    ok('안내가 잠깐 사라졌다 돌아오면 다시 안 보낸다 · 6시간 넘게 없다가 다시 나오면 새 안내로 보낸다', global._e[0] === 1 && global._e[1] === 2, global._e);

    await quiet(async () => {
        const f0 = path.join(tmp, 'old' + (++seq) + '.json'); let a = make({ file: f0 }); const Z = { A: WAVE, B: WAVE };
        await a.p.tick(st(T0, Z), { items: {} });
        //   [2027-01-02] 「MMIS 기준」 스위치를 없앴다. 옛 MMIS 기준 때 남은 상태 파일(active:false)에서 시작하는 첫 회차로 같은 기준선 논리를 본다.
        const old = JSON.parse(fs.readFileSync(f0, 'utf8')); old.active = false; fs.writeFileSync(f0, JSON.stringify(old));
        a = make({ file: f0 });
        let r = await a.p.tick(st(T0 + 2 * MIN, Z), { items: { A: [it()] } });
        const b1 = [!!r.baseline, a.sent.length];
        a.c.catchUp = true; r = await a.p.tick(st(T0 + 3 * MIN, Z), { items: { A: [it()], B: [it()] } }); const held1 = r.held;
        a.c.catchUp = false; r = await a.p.tick({ updatedAt: new Date(T0 + 20 * MIN).toISOString(), listsOkMs: T0 + 3 * MIN, zones: Z }, { items: { A: [it()], B: [it()] } }); const held2 = r.held;
        r = await a.p.tick(st(T0 + 21 * MIN, Z), { items: { A: [it()], B: [it()] } });
        const b2 = [!!r.baseline, a.sent.length];
        r = await a.p.tick(st(T0 + 22 * MIN, Z), null);
        global._f = [old.active, b1, held1, held2, b2, r.held];
    });
    ok('옛 MMIS 기준 때 남은 상태 파일(active:false)에서 시작한 첫 회차는 기준선만', global._f[0] === false && global._f[1][0] === true && global._f[1][1] === 0, global._f);
    ok('보충 중·통보문 목록을 10분 넘게 못 받음·계산 결과 없음 = 멈춤 → 다시 받은 첫 회차는 기준선만(그 사이 생긴 안내로 보내지 않는다)', global._f[2] === true && global._f[3] === true && global._f[4][0] === true && global._f[4][1] === 0 && global._f[5] === true, global._f);

    await quiet(async () => {
        const file = path.join(tmp, 'restart.json'), Z = { A: WAVE };
        const a = make({ file }); await a.p.tick(st(T0, Z), { items: {} }); await a.p.tick(st(T0 + MIN, Z), { items: { A: [it()] } });
        const b = make({ file }); const r = await b.p.tick(st(T0 + 2 * MIN, Z), { items: { A: [it()] } });
        fs.writeFileSync(path.join(tmp, 'bad.json'), '{깨짐');
        const c = make({ file: path.join(tmp, 'bad.json') }); const r2 = await c.p.tick(st(T0, Z), { items: { A: [it()] } });
        global._g = [a.sent.length, b.sent.length, r.baseline || null, !!r2.baseline, c.sent.length];
    });
    ok('서버를 다시 켜도 이미 보낸 안내는 다시 안 보낸다(상태 파일) · 상태 파일이 깨졌으면 기준선부터', global._g[0] === 1 && global._g[1] === 0 && global._g[2] === null && global._g[3] === true && global._g[4] === 0, global._g);

    await quiet(async () => {
        const a = make(), Z = { A: WAVE, B: { type: '풍랑', level: '경보' } };
        await a.p.tick(st(T0, Z), { items: {} });
        await a.p.tick(st(T0 + MIN, Z), { items: { A: [it(), it({ kind: 'typhoon', source: '단기전망', label: '오전' })], B: [it({ kind: 'typhoon', source: '단기전망', label: '오후' })] } });
        global._h = JSON.parse(JSON.stringify(a.sent));
    });
    ok('풍랑·태풍, 출처가 다르면 묶음을 나눈다 — 태풍 묶음은 typeName 태풍·level 특보', global._h.length === 2 && global._h.some((g) => g.typeName === '태풍' && g.level === '특보' && g.items.length === 2) && global._h.some((g) => g.typeName === '풍랑' && g.level === '경보'), global._h);

    console.log('B2. 독립 검토(2026-12-05)에서 나온 경우');
    ok('띄어쓰기만 다른 시간대는 같은 시점이다(「늦은오후」=「늦은 오후」 · 「이른새벽」=「이른 새벽」) — 그래도 「오후」와는 다르다', E.sigOf(it({ label: '늦은오후' })) === E.sigOf(it({ label: '늦은 오후(15시~18시)' })) && E.sigOf(it({ label: '이른새벽' })) === E.sigOf(it({ label: '이른 새벽' })) && E.sigOf(it({ label: '늦은오후' })) !== E.sigOf(it({ label: '오후' })), [E.sigOf(it({ label: '늦은오후' })), E.sigOf(it({ label: '늦은 오후(15시~18시)' }))]);
    await quiet(async () => {
        const a = make(), Z = { A: WAVE, B: WAVE };
        await a.p.tick(st(T0, Z), { items: {} });
        a.c.sendOk = () => false;                                                     // 점검 모드·서버 오류
        let r = await a.p.tick(st(T0 + MIN, Z), { items: { A: [it()] } });
        const f1 = [r.sent.length, (r.failed || []).length, !!a.p._state().sent['A|wave']];
        a.c.sendOk = () => 'throw';
        r = await a.p.tick(st(T0 + 2 * MIN, Z), { items: { A: [it()] } });
        const f2 = [(r.failed || []).length, !!a.p._state().sent['A|wave']];
        a.c.sendOk = () => true;
        r = await a.p.tick(st(T0 + 3 * MIN, Z), { items: { A: [it()] } });
        const f3 = [r.sent.length, a.sent.length];
        r = await a.p.tick(st(T0 + 4 * MIN, Z), { items: { A: [it()] } });
        const f4 = r.sent.length;
        // 시점 변경을 못 보냄 → 옛 시점 기록으로 되돌아가 다음 분에 「시점 변경」으로 다시
        a.c.sendOk = () => false;
        await a.p.tick(st(T0 + 5 * MIN, Z), { items: { A: [it({ label: '밤(18시~24시)' })] } });
        const sigBack = a.p._state().sent['A|wave'].sig;
        a.c.sendOk = () => true;
        r = await a.p.tick(st(T0 + 6 * MIN, Z), { items: { A: [it({ label: '밤(18시~24시)' })] } });
        // 못 보낸 뒤 안내가 사라지면(🔺 꺼짐) 다시 보내지 않는다
        a.c.sendOk = () => false; await a.p.tick(st(T0 + 7 * MIN, Z), { items: { A: [it({ label: '밤(18시~24시)' })], B: [it()] } });
        a.c.sendOk = () => true; const n = a.sent.length; const r2 = await a.p.tick(st(T0 + 8 * MIN, { A: WAVE }), { items: { A: [it({ label: '밤(18시~24시)' })], B: [it()] } });
        // 두 묶음 중 하나만 실패 → 실패한 쪽만 되돌린다
        const b = make(); await b.p.tick(st(T0, Z), { items: {} });
        b.c.sendOk = (g) => g.typeName !== '태풍';
        const r3 = await b.p.tick(st(T0 + MIN, Z), { items: { A: [it()], B: [it({ kind: 'typhoon', source: '단기전망' })] } });
        global._i = [f1, f2, f3, f4, sigBack, r.sent.map((x) => x.zone + (x.changed ? '*' : '')).join(), r2.sent.length, a.sent.length - n, r3.sent.map((x) => x.zone).join(), (r3.failed || []).map((x) => x.zone).join(), Object.keys(b.p._state().sent).join()];
    });
    ok('못 보내면(점검 모드·서버 오류·예외) 「보냄」 기록을 되돌린다 → 다음 분에 다시 보내고, 보낸 뒤에는 다시 안 보낸다', global._i[0].join() === '0,1,false' && global._i[1].join() === '1,false' && global._i[2].join() === '1,1' && global._i[3] === 0, global._i);
    ok('「시점 변경」을 못 보내면 옛 시점 기록으로 되돌아가 다음 분에 「시점 변경」으로 다시 보낸다', global._i[4] === '12-6 새벽' && global._i[5] === 'A*', global._i);
    ok('못 보낸 사이 그 해역의 🔺 가 꺼지면 다시 보내지 않는다(낡은 안내를 나중에 보내지 않는다) · 두 묶음 중 못 보낸 쪽만 되돌린다', global._i[6] === 0 && global._i[7] === 0 && global._i[8] === 'A' && global._i[9] === 'B' && global._i[10] === 'A|wave', global._i);

    await quiet(async () => {
        const a = make(), Z = { A: WAVE };
        await a.p.tick(st(T0, Z), { items: {} });
        await a.p.tick(st(T0 + MIN, Z), { items: { A: [it()] } });
        let r = await a.p.tick(st(T0 + 2 * MIN, Z), { items: { A: [it({ dayMs: null, label: '' })] } });      // 시점이 빠짐
        const n1 = r.sent.length;
        r = await a.p.tick(st(T0 + 3 * MIN, Z), { items: { A: [it()] } });                                     // 같은 시점이 돌아옴
        const n2 = r.sent.length;
        r = await a.p.tick(st(T0 + 4 * MIN, Z), { items: { A: [it({ label: '밤(18시~24시)' })] } });          // 다른 시점
        const b = make(), Zb = { A: WAVE, B: WAVE };
        await b.p.tick(st(T0, Zb), { items: {} });
        b.c.catchUpEnd = T0 + 30e3;                                                                            // 보충이 한 회차 안에서 시작해 끝남
        const r2 = await b.p.tick(st(T0 + MIN, Zb), { items: { A: [it()] } });
        const r3 = await b.p.tick(st(T0 + 2 * MIN, Zb), { items: { A: [it()], B: [it()] } });
        global._j = [n1, r.sent.map((x) => x.zone + (x.changed ? '*' : '')).join(), r2.baseline, b.sent.length, r3.sent.map((x) => x.zone).join(), n2];
    });
    ok('시점이 빠지는 쪽(있음 → 없음)은 보내지 않는다 · 같은 시점이 돌아와도 안 보낸다(넣었다 뺐다 해도 되풀이 없음) · 다른 시점이면 「시점 변경」', global._j[0] === 0 && global._j[5] === 0 && global._j[1] === 'A*', global._j);
    ok('보충이 한 회차 안에서 끝나도(catchUpEndMs) 그 회차는 기준선만 · 다음 분부터는 새 안내를 보낸다', global._j[2] === '보충이 끝남' && global._j[4] === 'B' && global._j[3] === 1, global._j);

    await quiet(async () => {
        const a = make(), Z = { A: WAVE };
        await a.p.tick(st(T0, Z), { items: {} });
        a.c.sendOk = () => false;                                                     // 발송 창구가 계속 오류로 답함
        for (let i = 1; i <= 6; i++) await a.p.tick(st(T0 + i * MIN, Z), { items: { A: [it()] } });
        const calls = a.c.calls, kept = !!a.p._state().sent['A|wave'];
        const b = make(); await b.p.tick(st(T0, Z), { items: {} });
        b.c.blocked = true;                                                           // 점검 모드 — 횟수에 세지 않는다
        for (let i = 1; i <= 6; i++) await b.p.tick(st(T0 + i * MIN, Z), { items: { A: [it()] } });
        const bc = b.c.calls; b.c.blocked = false;
        const r = await b.p.tick(st(T0 + 7 * MIN, Z), { items: { A: [it()] } });
        global._m = [calls, kept, bc, r.sent.length, b.sent.length, E.MAX_TRY];
    });
    ok('발송 오류가 이어지면 3번까지만 다시 보내 본다(같은 푸시가 매분 되풀이되지 않게) — 그 뒤에는 「보냄」으로 둔다', global._m[5] === 3 && global._m[0] === 3 && global._m[1] === true, global._m);
    ok('점검 모드에서는 보내 보지도 않고 횟수도 안 센다 → 점검이 풀린 첫 분에 (아직 살아 있는 안내면) 보낸다', global._m[2] === 0 && global._m[3] === 1 && global._m[4] === 1, global._m);

    await quiet(async () => {
        const file = path.join(tmp, 'deploy.json'), Z = { A: WAVE, B: WAVE };
        const a = make({ file }); await a.p.tick(st(T0, Z), { items: {} }); await a.p.tick(st(T0 + MIN, Z), { items: { A: [it()] } });
        const b = make({ file });                                                                              // 서버를 다시 켬(배포)
        const r = await b.p.tick(st(T0 + 2 * MIN, Z), { items: { A: [it({ label: '밤(18시~24시)' })], B: [it()] } });
        const r2 = await b.p.tick(st(T0 + 3 * MIN, Z), { items: { A: [it({ label: '낮' })], B: [it()] } });
        global._k = [r.sent.map((x) => x.zone + (x.changed ? '*' : '')).join(), b.p._state().sent['A|wave'].sig, r2.sent.map((x) => x.zone + (x.changed ? '*' : '')).join()];
    });
    ok('서버를 켠 뒤 첫 회차: 「시점 변경」은 보내지 않고 기록만 고친다(새 안내는 보낸다) · 다음 분부터는 시점 변경도 보낸다', global._k[0] === 'B' && global._k[2] === 'A*', global._k);
    {
        const ps = fs.readFileSync(path.join(__dirname, '..', 'push_sender.js'), 'utf8'), me = fs.readFileSync(path.join(__dirname, '..', 'services', 'bulletin_escalation_push.js'), 'utf8');
        ok('미발송 보관함(pending)을 쓰지 않는다 — sendGroups(groups, { noPending: true }) · push_sender 는 noPending 이면 보관하지 않는다', /sendGroups\(groups, \{ noPending: true \}\)/.test(me) && /failedPayloads\.length > 0 && options\.noPending\) \{[^}]*\n[^}]*console\.warn/.test(ps) && ps.indexOf('options.noPending') < ps.indexOf('savePendingPushes(merged)'));
        const push = fs.readFileSync(path.join(__dirname, '..', 'routes', 'push.js'), 'utf8');
        ok('푸시 기록 탭을 「level」로 넣지 않는다(관리자 격상/격하 카드가 「발송완료」로 잘못 보지 않게)', !/startsWith\('escalation'\)\)\s*\/\/|startsWith\('type_'\) \|\| payload\.templateId\.startsWith\('escalation'\)/.test(push));
        const gi = fs.readFileSync(path.join(__dirname, '..', '..', '.gitignore'), 'utf8');
        ok('상태 파일은 저장소에 올리지 않는다(.gitignore)', /^local_server\/data\/bulletin_escalation_push\.json$/m.test(gi));
    }

    console.log('C. 문구(사용자 확정 2026-12-05)');
    {
        const g = (o, items) => H.generateMessage(Object.assign({ templateId: 'escalation', typeName: '풍랑', level: '경보', items, showChildZones: true }, o));
        const a = g({}, [{ zones: ['제주도남쪽바깥먼바다'], escWhen: '12월 8일 새벽(00시~06시)', escSource: '통보문' }]);
        ok('기본: 제목 · 「   - 예상시점 : …」 · 끝줄', a.title === '🔺 풍랑 경보 격상 가능성' && a.body === 'ㅇ제주도남쪽바깥먼바다\n   - 예상시점 : 12월 8일 새벽(00시~06시)\n※ 기상청 통보문 기준 · 발효 여부와 시점은 바뀔 수 있음', a);
        const b = g({}, [{ zones: ['A', 'B'], escWhen: '1월 27일 오후(12시~18시)', escSource: '통보문' }, { zones: ['C'], escWhen: '1월 27일 밤(18시~24시)', escSource: '통보문' }, { zones: ['D'], escWhen: '', escSource: '통보문' }]);
        ok('시점이 같은 해역은 한 줄 · 다르면 나눔 · 시점이 없으면 「예상시점 : 정보 없음」', b.body === 'ㅇA, B\n   - 예상시점 : 1월 27일 오후(12시~18시)\nㅇC\n   - 예상시점 : 1월 27일 밤(18시~24시)\nㅇD\n   - 예상시점 : 정보 없음\n※ 기상청 통보문 기준 · 발효 여부와 시점은 바뀔 수 있음', b.body);
        const c = g({ templateId: 'escalation_change' }, [{ zones: ['A'], escWhen: '12월 6일 새벽(00시~06시)', escSource: '통보문' }]);
        ok('내용이 바뀐 안내: 제목에 「(시점 변경)」 · 「이전:」은 적지 않는다', c.title === '🔺 풍랑 경보 격상 가능성 (시점 변경)' && !/이전/.test(c.body), c);
        const d = g({ typeName: '태풍', level: '특보' }, [{ zones: ['A'], escWhen: '9월 7일 오전', escSource: '단기전망' }]);
        ok('태풍·날씨해설: 「🔺 태풍 특보 격상 가능성」 · 「※ 기상청 단기 해상 전망 기준 · 태풍 진로에 따라 매우 유동적」', d.title === '🔺 태풍 특보 격상 가능성' && /\n※ 기상청 단기 해상 전망 기준 · 태풍 진로에 따라 매우 유동적$/.test(d.body), d);
        const e = g({}, [{ zones: ['전남북부서해앞바다'], escWhen: '', escSource: '초단기전망' }]);
        ok('보이는 이름은 「전남광주…」 · 초단기 전망 출처 글', /^ㅇ전남광주북부서해앞바다\n/.test(e.body) && /기상청 초단기 해상 전망 기준/.test(e.body), e.body);
        const mine = H.getMatchedZones(['제주도남서쪽안쪽먼바다'], [{ zones: ['제주도남서쪽안쪽먼바다', '제주도남쪽바깥먼바다'], escWhen: 'X', escSource: '통보문' }], {});
        ok('관심 해역만 남기고도 예상시점·출처는 그대로 간다', mine.length === 1 && mine[0].zones.join() === '제주도남서쪽안쪽먼바다' && mine[0].escWhen === 'X' && mine[0].escSource === '통보문', mine);
    }

    {   // 3차 독립 검토(발송 창구를 실제로 돌림): 시점이 다른 해역 3~4곳이면 본문이 165자를 넘어 끝줄이 잘린다 → 기존 특보 푸시처럼 나눠 보낸다
        const long = H.generateMessage({ templateId: 'escalation', typeName: '풍랑', level: '경보', showChildZones: true, items: [1, 2, 3, 4, 5].map((i) => ({ zones: ['제주도남쪽바깥먼바다', '제주도남서쪽안쪽먼바다'], escWhen: `12월 ${i}일 새벽(00시~06시)`, escSource: '통보문' })) });
        const parts = H.paginateByZoneBlocks(long.title, long.body);
        ok('긴 본문은 (1/N) 으로 나뉜다 — 해역 줄과 「- 예상시점」 줄이 갈라지지 않고, 끝줄 ※ 는 마지막 쪽에 한 번만', parts.length > 1 && parts[0].title === '🔺 풍랑 경보 격상 가능성 (1/' + parts.length + ')' && parts.every((p) => p.body.split('\n').filter((l) => l.startsWith('ㅇ')).length === p.body.split('\n').filter((l) => l.startsWith('   - 예상시점')).length) && parts.filter((p) => p.body.includes('※')).length === 1 && /※ 기상청 통보문 기준/.test(parts[parts.length - 1].body), parts);
        const push = fs.readFileSync(path.join(__dirname, '..', 'routes', 'push.js'), 'utf8');
        ok('발송 창구가 격상 가능성 푸시도 나눠 보낸다(PAGINATE_TIDS) · 짧은 본문은 그대로 한 통', /'ef_extend', 'yn_extend',\s*\n\s*'escalation', 'escalation_change'/.test(push) && H.paginateByZoneBlocks('t', H.generateMessage({ templateId: 'escalation', typeName: '풍랑', level: '경보', items: [{ zones: ['울산앞바다'], escWhen: '', escSource: '통보문' }] }).body).length === 1);
    }

    console.log('D. 발송 창구·앱 연결(소스 확인)');
    {
        const push = fs.readFileSync(path.join(__dirname, '..', 'routes', 'push.js'), 'utf8');
        ok('「발표 정보」를 끈 사람은 받지 않는다(announce 목록에 escalation·escalation_change)', /opts\.announce === false &&\s*\n?\s*\[[^\]]*'escalation', 'escalation_change'\]\.includes\(tid\)/.test(push));
        ok('푸시 주소: status·zones 만 넣고 popup·alertType 은 넣지 않는다(옛 화면이 「특보 발생」 팝업을 띄우지 않게)', /if \(isEscalation\) \{\s*params\.append\('status', payload\.templateId\);\s*params\.append\('zones', userFilteredItems\.flatMap\(i => i\.zones\)\.join\(','\)\);\s*\} else params\.append\('popup', 'true'\);/.test(push));
        const sch = fs.readFileSync(path.join(__dirname, '..', 'scheduler.js'), 'utf8');
        ok('매분: 격상 가능성 계산이 성공한 분에만 푸시 판단을 돈다(실패한 분에는 옛 결과로 보내지 않는다)', /if \(escRes\) require\('\.\/services\/bulletin_escalation_push'\)\.tick\(st, escRes\)/.test(sch) && /let escRes = null;\s*try \{ escRes = esc\.run\(\{ zones: st\.zones \}\); escRefs = escRes\.refs; \}/.test(sch));
        const fx = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'fix_popup_logic.js'), 'utf8');
        ok('앱: status 가 escalation·escalation_change 면 팝업 없이 가장 위 카드를 연다(openTopZoneCard)', /status === 'escalation' \|\| status === 'escalation_change'/.test(fx) && /openTopZoneCard\(escZones\)/.test(fx) && fx.indexOf("status === 'escalation'") < fx.indexOf('SUPPRESSED_POPUP_STATUSES.includes(status)'));
        const cap = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'capacitor-plugins.js'), 'utf8');
        ok('휴대폰 앱: 이 푸시도 화면을 새로 고치지 않고 처리한다', /\^escalation\/\.test\(targetUrl\.searchParams\.get\('status'\)/.test(cap));
    }

    console.log('E. 3차 독립 검토 — 실패 횟수와 재시작이 맞물리는 칸');
    {
        const Z = { A: WAVE }, base = it(), eve = it({ label: '밤(18시~24시)' }), dawn2 = it({ label: '아침(06시~09시)' });
        const r = await quiet(async () => {
            const o = {};
            {   // S2: 시점 변경 2번 실패 → 원래 시점으로 돌아옴 → 나중의 다른 변경이 실패해도 3번까지 해 본다
                const a = make(); await a.p.tick(st(T0, Z), { items: {} }); await a.p.tick(st(T0 + MIN, Z), { items: { A: [base] } });
                a.c.sendOk = () => false;
                await a.p.tick(st(T0 + 2 * MIN, Z), { items: { A: [eve] } }); await a.p.tick(st(T0 + 3 * MIN, Z), { items: { A: [eve] } });
                await a.p.tick(st(T0 + 4 * MIN, Z), { items: { A: [base] } });
                o.s2tries = JSON.stringify(a.p._state().tries || {});
                a.c.calls = 0;
                for (let i = 5; i < 10; i++) await a.p.tick(st(T0 + i * MIN, Z), { items: { A: [dawn2] } });
                o.s2calls = a.c.calls;
            }
            {   // S3: 실패 뒤 시점이 빠짐 → 횟수를 지운다
                const a = make(); await a.p.tick(st(T0, Z), { items: {} }); await a.p.tick(st(T0 + MIN, Z), { items: { A: [base] } });
                a.c.sendOk = () => false; await a.p.tick(st(T0 + 2 * MIN, Z), { items: { A: [eve] } });
                await a.p.tick(st(T0 + 3 * MIN, Z), { items: { A: [it({ dayMs: null, label: '' })] } });
                o.s3tries = JSON.stringify(a.p._state().tries || {});
            }
            {   // S8: 실패 → MMIS → 돌아옴(기준선) → 횟수 없음
                const a = make(); await a.p.tick(st(T0, Z), { items: {} }); await a.p.tick(st(T0 + MIN, Z), { items: { A: [base] } });
                a.c.sendOk = () => false; await a.p.tick(st(T0 + 2 * MIN, Z), { items: { A: [eve] } });
                a.c.bulletin = false; await a.p.tick(st(T0 + 3 * MIN, Z), { items: { A: [eve] } });
                a.c.bulletin = true; await a.p.tick(st(T0 + 4 * MIN, Z), { items: { A: [eve] } });
                o.s8tries = JSON.stringify(a.p._state().tries || {});
            }
            {   // S1: 시점 변경 실패 → 서버 재시작 → 첫 회차에 그 변경을 보낸다 / 실패가 없었던 변경은 첫 회차에 기록만(종전 규칙)
                const f = path.join(tmp, 'restart.json');
                const a = make({ file: f }); await a.p.tick(st(T0, Z), { items: {} }); await a.p.tick(st(T0 + MIN, Z), { items: { A: [base] } });
                a.c.sendOk = () => false; await a.p.tick(st(T0 + 2 * MIN, Z), { items: { A: [eve] } });
                const b = make({ file: f }); const r1 = await b.p.tick(st(T0 + 3 * MIN, Z), { items: { A: [eve] } });
                o.s1 = [r1.sent.length, b.sent.length && b.sent[0].templateId, b.sent.length && b.sent[0].items[0].escWhen];
                const c = make({ file: f }); const r2 = await c.p.tick(st(T0 + 4 * MIN, Z), { items: { A: [dawn2] } });
                o.s1quiet = [r2.sent.length, c.sent.length];
            }
            {   // 점검 모드에서 못 보낸 변경 → 재시작 → 첫 회차에 보낸다(횟수는 0 이지만 표시는 남는다)
                const f = path.join(tmp, 'restart2.json');
                const a = make({ file: f }); await a.p.tick(st(T0, Z), { items: {} }); await a.p.tick(st(T0 + MIN, Z), { items: { A: [base] } });
                a.c.blocked = true; await a.p.tick(st(T0 + 2 * MIN, Z), { items: { A: [eve] } });
                o.blkTries = JSON.stringify(a.p._state().tries || {});
                const b = make({ file: f }); await b.p.tick(st(T0 + 3 * MIN, Z), { items: { A: [eve] } });
                o.blk = b.sent.length;
            }
            {   // T8: 상태 파일의 tries 가 깨진 꼴이어도 멈추지 않는다
                const f = path.join(tmp, 'badtries.json');
                fs.writeFileSync(f, JSON.stringify({ active: true, held: false, lastOkMs: T0, sent: {}, tries: 'abc' }));
                const a = make({ file: f }); let err = null;
                try { await a.p.tick(st(T0 + MIN, Z), { items: { A: [base] } }); await a.p.tick(st(T0 + 2 * MIN, Z), { items: {} }); } catch (e) { err = e.message; }
                o.t8 = [err, a.sent.length];
            }
            return o;
        });
        ok('실패 2번 뒤 시점이 원래대로 돌아오면 횟수를 지운다', r.s2tries === '{}', r.s2tries);
        ok('★그 뒤의 다른 시점 변경은 다시 ' + E.MAX_TRY + '번까지 해 본다(옛 횟수가 묻어 한 번 만에 포기하지 않는다)', r.s2calls === E.MAX_TRY, r.s2calls);
        ok('실패 뒤 시점이 빠지면 횟수를 지운다', r.s3tries === '{}', r.s3tries);
        ok('실패 → MMIS 기준 → 통보문 기준으로 돌아오면 횟수가 남지 않는다', r.s8tries === '{}', r.s8tries);
        ok('★시점 변경을 못 보낸 채 서버가 다시 켜지면 첫 회차에 그 변경을 보낸다(영영 안 나가지 않게)', r.s1[0] === 1 && r.s1[1] === 'escalation_change' && /밤/.test(r.s1[2] || ''), r.s1);
        ok('못 보낸 것이 없던 시점 변경은 첫 회차에 기록만 한다(종전 규칙 그대로)', r.s1quiet[0] === 0 && r.s1quiet[1] === 0, r.s1quiet);
        ok('점검 모드로 못 보낸 변경도 재시작 뒤 첫 회차에 보낸다 · 횟수는 올리지 않는다', r.blk === 1 && r.blkTries === '{"A|wave":0}', [r.blk, r.blkTries]);
        ok('상태 파일의 tries 가 깨진 꼴이어도 멈추지 않고 보낸다', r.t8[0] === null && r.t8[1] === 1, r.t8);
    }

    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
