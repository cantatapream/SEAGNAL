/**
 * 역할: 기상청 부이 자료가 막혔을 때 부이 카드에 「undefined」가 찍히지 않고, 직전 정상 자료가 지워지지 않는지 확인한다(2026-12-27 우도).
 * [연계] client/js/forecast/alerts/data.js(자료 합치기) · render_coastal.js(displayBuoyInfo) · scheduler.js(collectBuoys · collectGeneralForecasts) · services/freshness.js
 * [로드 순서] 시험 스크립트 — node local_server/scripts/test_buoy_card_undefined.js (바깥 접속 없음 — 함수만 꺼내 가짜 응답으로 돌린다)
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
/** 소스에서 맨 바깥 함수 하나를 꺼낸다(줄 맨 앞 「}」까지). */
const pick = (src, name) => {
    const m = src.match(new RegExp('^(?:async )?function ' + name + '\\([\\s\\S]*?^\\}', 'm'));
    assert.ok(m, name + ' 을 찾지 못함');
    return m[0];
};

let pass = 0, fail = 0;
async function test(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + e.message); } }

// ── 화면: 실제 data.js · render_coastal.js 를 가짜 화면 위에서 돌린다 ──
const el = () => ({ style: {}, innerHTML: '', kids: [], appendChild(k) { if (!this.kids.includes(k)) this.kids.push(k); return k; } });
const html = (n) => n.innerHTML + n.kids.map(html).join('');
const LIMIT = '{\n  "result" : {\n    "status" : 403,\n    "message" : "일일 최대 호출 건수 제한으로 사용할 수 없습니다."\n  }\n}';
const TABLE = ['#START7777', 'C 202612271500 22469, 우도 126.97 33.52 0.6 -99 -99.0 -99.0 17.2 -99 -99 -99', '#7777END'].join('\n');
const UDO = { stn_id: '22469', kor_nm: '우도', obs_tm: '2026.12.27 15:00:00', max_wh: 0.8, sig_wh: 0.6, ave_wh: 0.4, wp: 5.1, tw: 17.2 };
const LH = { stn_id: '963', kor_nm: '이덕서', obs_tm: '2026.12.27 15:00:00', ws: 14.7, wd: 0, max_ins_ws: 18.9, ta: 0, ps: 1017.7, hm: 79 };
async function card(raw, buoy, udo = UDO) {
    const box = vm.createContext({ window: {}, console, document: { createElement: el }, appState: {}, showBuoyLocationOnMap() {},
        BUOY_TYPES: { C: { name: '파고부이' }, L: { name: '등표' } },
        CONFIG: { BUOY_API_URL: 'buoys', MARINE_BUOY_API_URL: 'b', MARINE_WH_BUOY_API_URL: 'c', MARINE_LH_API_URL: 'l' },
        fetch: async (u) => ({ ok: !(u === 'buoys' && raw === null), json: async () => ({ buoys: { raw }, b: { data: [] }, c: { data: [udo] }, l: { data: [LH] } })[u] }) });
    const data = read('client/js/forecast/alerts/data.js'), view = read('client/js/forecast/alerts/render_coastal.js');
    vm.runInContext(['fetchBuoyData', 'parseBuoyData', 'fetchMarineBuoyData', '_marineObsTmToTm', '_mvVal', 'mapMarineBuoyB', 'mapMarineBuoyC', 'mapMarineBuoyL', 'getMockBuoyData', 'getWindDirectionText'].map((n) => pick(data, n)).join('\n')
        + '\n' + ['displayBuoyInfo', 'createDataBox', 'formatBuoyTime'].map((n) => pick(view, n)).join('\n'), box);
    box.appState.buoyData = await box.fetchBuoyData();
    const out = el();
    box.displayBuoyInfo(buoy, out);
    return html(out);
}

// ── 서버: scheduler.js 의 수집 함수 둘만 꺼내 돌린다(파일을 통째로 읽으면 진짜 수집이 시작된다) ──
function server(fly, answer, file, before) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buoy-card-'));
    if (before) fs.writeFileSync(path.join(dir, file), JSON.stringify(before));
    const src = read('local_server/scheduler.js'), calls = [];
    const box = vm.createContext({ fs, path, TextDecoder, JSON, Object, Array, Error, IS_FLY_IO: fly, PROD_API_BASE: 'PROD', lastRunStatus: {}, log() {}, getNowStr: () => '지금',
        CONFIG: { DATA_DIR: dir, KMA_HUB_KEY: 'k', URLS: { BUOY: 'HUB' } }, SEA_FORECAST_ZONES: ['A', 'B'], collectProgress: { emit() {} }, setTimeout: (f) => f(),
        require: () => ({ recordSeaObsText() {} }), saveData: (n, d) => fs.writeFileSync(path.join(dir, n), JSON.stringify(d)),
        fetchWithTimeout: async (u) => { calls.push(u); return answer(u); } });
    vm.runInContext(pick(src, 'collectBuoys') + '\n' + pick(src, 'collectGeneralForecasts'), box);
    return { box, calls, saved: () => { try { return JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')); } catch (_) { return null; } }, end: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
const text = (t, ok, status) => ({ ok, status, arrayBuffer: async () => new TextEncoder().encode(t).buffer });

(async () => {
    await test('화면: 바탕 자료가 한도 초과 글이어도 우도(파고부이)에 undefined 없음 · 파고·파주기·수온은 그대로', async () => {
        const h = await card(LIMIT, { id: '22469', name: '우도', type: 'C' });
        assert.ok(!/undefined|NaN|null/.test(h), h);
        for (const w of ['0.8', '0.4', '0.6', '5.1', '17.2', '12/27 15:00']) assert.ok(h.includes(w), w + ' 없음');
        for (const w of ['풍속', '돌풍', '기온', '기압', '습도']) assert.ok(!h.includes(w), w + ' 칸이 남음');
    });
    await test('화면: 바탕 자료가 정상일 때와 똑같이 보인다', async () => {
        const b = { id: '22469', name: '우도', type: 'C' };
        assert.equal(await card(LIMIT, b), await card(TABLE, b));
    });
    await test('화면: API허브 쪽 응답이 아예 실패해도 웹페이지 값은 그대로 보인다', async () => {
        const b = { id: '22469', name: '우도', type: 'C' };
        assert.equal(await card(null, b), await card(TABLE, b));
    });
    await test('화면: 웹페이지에 있는 부이는 웹페이지 값만 쓴다(옛 API허브 값이 섞이지 않는다)', async () => {
        const old = TABLE.replace('-99 -99.0 -99.0 17.2 -99 -99 -99', '310 8.4 11.0 9.9 5.0 1018.2 60');
        const b = { id: '22469', name: '우도', type: 'C' };
        assert.equal(await card(old, b), await card(TABLE, b));
    });
    await test('화면: 웹페이지에 없는 부이는 API허브 값으로 보인다 · 웹페이지 값이 전부 비면 「관측되지 않았습니다」', async () => {
        const ship = TABLE + '\nJ 202612270955 22003, 기상1호 126.0 36.0 -99 310 4.5 6.0 -99 5.0 1018.2 60';
        const h = await card(ship, { id: '22003', name: '기상1호', type: 'C' });
        assert.ok(h.includes('4.5') && h.includes('12/27 09:55') && !/undefined/.test(h), h);
        const none = { ...UDO, max_wh: null, sig_wh: null, ave_wh: null, wp: null, tw: null };
        assert.ok((await card(LIMIT, { id: '22469', name: '우도', type: 'C' }, none)).includes('관측되지 않았습니다'));
    });
    await test('화면: 등표는 파고·수온 칸이 숨고, 0 인 값(기온 0도 · 풍향 0도)은 보인다', async () => {
        const h = await card(LIMIT, { id: '963', name: '이덕서', type: 'L' });
        assert.ok(!/undefined|NaN|null/.test(h) && !h.includes('파고') && !h.includes('수온'), h);
        assert.ok(h.includes('14.7') && h.includes('0.0°C') && h.includes('m/s N'), h);
    });

    const GOOD = { updatedAt: '아까', raw: TABLE };
    for (const [why, a] of [['한도 초과 403', text(LIMIT, false, 403)], ['번호는 200 인데 내용이 오류', text(LIMIT, true, 200)], ['빈 글', text('', true, 200)]]) {
        await test('서버 부이: ' + why + ' → 직전 자료 유지 · 「실패」로 적음 · 자기 자신을 부르지 않음', async () => {
            const s = server(true, () => a, 'buoys.json', GOOD);
            try {
                await s.box.collectBuoys();
                assert.deepEqual(s.saved(), GOOD);
                assert.equal(s.box.lastRunStatus.buoys.status, '실패');
                assert.equal(s.calls.length, 1);
            } finally { s.end(); }
        });
    }
    await test('서버 부이: 정상 표는 저장한다', async () => {
        const s = server(true, () => text(TABLE, true, 200), 'buoys.json', GOOD);
        try { await s.box.collectBuoys(); assert.equal(s.saved().updatedAt, '지금'); assert.equal(s.box.lastRunStatus.buoys.status, '성공'); } finally { s.end(); }
    });
    await test('개발 PC 부이: 막히면 종전대로 운영 서버 것을 받는다', async () => {
        const s = server(false, (u) => (u.startsWith('PROD') ? { json: async () => GOOD } : text(LIMIT, false, 403)), 'buoys.json', null);
        try { await s.box.collectBuoys(); assert.deepEqual(s.saved(), GOOD); } finally { s.end(); }
    });

    const OLD = { updatedAt: '아까', data: { A: ['옛A'], B: ['옛B'] }, count: 2 };
    const item = (v) => ({ json: async () => ({ response: { body: { items: { item: v } } } }) });
    await test('서버 단기예보: 하나도 못 받으면 직전 예보 유지 · 「실패」로 적음', async () => {
        const s = server(true, () => ({ json: async () => JSON.parse(LIMIT) }), 'general_forecasts.json', OLD);
        try { await s.box.collectGeneralForecasts(); assert.deepEqual(s.saved(), OLD); assert.equal(s.box.lastRunStatus.general.status, '실패'); } finally { s.end(); }
    });
    await test('서버 단기예보: 일부만 받으면 받은 구역만 바꾼다', async () => {
        const s = server(true, (u) => (u.includes('regId=A') ? item(['새A']) : { json: async () => JSON.parse(LIMIT) }), 'general_forecasts.json', OLD);
        try { await s.box.collectGeneralForecasts(); assert.deepEqual(s.saved(), { updatedAt: '지금', data: { A: ['새A'], B: ['옛B'] }, count: 2 }); } finally { s.end(); }
    });

    await test('막힌 동안 앱 접속이 이어져도 부이 재수집은 30분에 한 번 · 다른 자료는 종전대로 60초', async () => {
        const F = require('../services/freshness'), real = Date.now;
        let n = 0, t = 1e12;
        F.POLICY.buoys.getUpdatedAt = F.POLICY.marineBuoys.getUpdatedAt = () => 1;
        F.POLICY.buoys.refreshFn = F.POLICY.marineBuoys.refreshFn = () => { n++; };
        Date.now = () => t;
        try {
            const hit = (k) => F.triggerRefreshIfStale(k);
            assert.deepEqual([hit('buoys'), hit('marineBuoys')], [true, true]);
            t += 61e3; assert.deepEqual([hit('buoys'), hit('marineBuoys')], [false, true]);
            t += 30 * 60e3; assert.equal(hit('buoys'), true);
        } finally { Date.now = real; }
    });

    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
