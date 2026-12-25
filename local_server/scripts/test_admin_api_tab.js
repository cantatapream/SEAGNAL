/**
 * ============================================================================
 * 파일명: local_server/scripts/test_admin_api_tab.js
 * 역할  : 관리자 센터 「API 설정」 탭(만료일·호출 횟수·키 관리)과 만료일·호출 횟수 서버 경로를 본다 (2026-12-25).
 *         ① 서버: 열쇠 없으면 401 · 목록·한국 날짜 · 저장 · 모르는 id·틀린 날짜는 400 ② 화면: 휴대폰 크기 브라우저로 눌러 본다
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/routes/api_key_expiry.js · client/js/admin/admin_api_keys.js · admin_api_keys.css
 *  - 바꿔 끼운 것 : services/api_key_expiry.js·api_call_count.js(저장 파일을 건드리지 않게 가짜) · services/admin_auth.js(열쇠 'T' 하나만 통과)
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사 — 외부 호출 없음. 만료일은 「오늘 + N일」로 만들어 날짜가 지나도 깨지지 않는다.
 * [실행] node local_server/scripts/test_admin_api_tab.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert'), express = require('express');
const root = path.join(__dirname, '../..');
let pass = 0, fail = 0;
/** 사례 하나. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); pass++; console.log('  ✅ ' + name); } catch (e) { fail++; console.log('  ❌ ' + name + ' — ' + (e && e.message)); } }

const kstDay = (n) => new Date(Date.now() + 9 * 3600000 + n * 86400000).toISOString().slice(0, 10);
const ITEMS = [
    { id: 'kma-b', name: '기상청 중기', expires: kstDay(400), use: '4~10일', issuer: '기상청 API허브' },
    { id: 'kma-a', name: '기상청 부이', expires: kstDay(31), use: '부이 관측값', issuer: '기상청 API허브' },
    { id: 'mtis', name: '해양교통안전공단', expires: kstDay(17), use: '사고예보<img src=x onerror="window.__xss=1">', issuer: '해양교통안전공단(MTIS)' },
    { id: 'edge', name: '딱 30일', expires: kstDay(30), use: '경계', issuer: '공공데이터포털' },
    { id: 'kakao', name: '카카오 로컬', expires: null, use: '장소 검색', issuer: '카카오' }
];
/** 모듈 하나를 가짜로 바꿔 끼운다. @param {string} rel @param {object} exports @returns {void} [연계] ← 아래 */
function stub(rel, exports) { const f = path.join(root, rel); require.cache[f] = { id: f, filename: f, loaded: true, exports }; }
stub('local_server/services/api_key_expiry.js', {
    WARN_DAYS: 30,
    list: () => ITEMS,
    setExpiry: (id, d) => { const i = ITEMS.find((x) => x.id === id); if (!i) throw new Error('모르는 항목'); if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) throw new Error('날짜 형식'); i.expires = d; return i; }
});
/** 호출 횟수 단위 하나(오늘 n 회·실패 f 회, 앞의 이틀은 기록 없음). @param {string} id @param {string} name @param {number} n @param {number} f @param {object} [o] @returns {object} [연계] ← 아래 CALLS */
const unit = (id, name, n, f, o) => Object.assign({ id, name, use: '쓰는 곳', keys: [id], counted: true, max: null, days: [null, null, { n: 5, f: 0 }, { n: 0, f: 0 }, { n: 9, f: 1 }, { n: 7, f: 0 }, { n, f }], parts: [], last: n ? new Date().toISOString() : null, lastOk: null }, o);
const CALLS = {
    at: new Date().toISOString(), today: kstDay(0), since: kstDay(-5) + 'T00:00:00.000Z', dates: [-6, -5, -4, -3, -2, -1, 0].map(kstDay),
    units: [unit('tidebed', '물때(TideBED)', 8700, 0, { keys: ['tidebed-1', 'tidebed-2'], max: 10000, parts: [{ label: 'JIN', n: 8500 }, { label: '2번 키', n: 200 }] }), unit('mtis', '해양교통안전공단', 96, 0, { max: 500 }),
        unit('edge', '이안류 <b>지수</b>', 24, 6), unit('few', '드문 실패', 100, 1), unit('a1', 'A1', 9, 0), unit('a2', 'A2', 8, 0), unit('a3', 'A3', 7, 0), unit('a4', 'A4', 6, 0), unit('a5', 'A5', 5, 0), unit('kakao', '카카오 로컬', 0, 0),
        unit('vworld', '브이월드', 0, 0, { counted: false, days: Array(7).fill(null) })]
};
stub('local_server/services/api_call_count.js', { summary: () => CALLS });
stub('local_server/services/admin_auth.js', { requireAdminToken: (q, r, next) => (q.get('X-Admin-Token') === 'T' ? next() : r.status(401).json({ error: '인증 필요' })) });

(async () => {
    const calls = [], st = { expiryDown: false, callsDown: false, slow: 0, keys: [{ fullKey: 'SECRETKEY-AAAA', used: 12, owner: 'JIN' }, { fullKey: 'SECRETKEY-BBBB', used: 0, owner: '-' }] };
    const app = express(); app.use(express.json());
    app.use((q, r, next) => { if (q.method !== 'GET') calls.push(q.method + ' ' + q.url + ' ' + JSON.stringify(q.body || {})); next(); });
    app.use('/api/admin/api-key-expiry', (q, r, next) => setTimeout(() => (st.expiryDown ? r.status(500).json({ error: '파일 못 읽음' }) : next()), q.method === 'PUT' ? st.slow : 0));
    app.use('/api/admin/api-calls', (q, r, next) => (st.callsDown ? r.status(500).json({ error: '횟수 못 읽음' }) : next()));
    app.use(require('../routes/api_key_expiry'));
    app.get('/api/status', (q, r) => r.json({ general: { status: '성공', lastRun: kstDay(0).replace(/-/g, '. ') + '. PM 5:15:32' }, zone: { status: '실패', lastRun: '모르는 모양', message: '시간 초과' }, buoys: { status: '유지' }, fishing: { status: '성공' }, surfing: { status: '성공' } }));
    app.get('/api/config', (q, r) => r.json({ KMA_HUB_KEY: 'SECRETKEY-KMA9' }));
    app.post('/api/config', (q, r) => r.json({ success: true }));
    app.get('/api/tidebed/config', (q, r) => r.json({ currentIndex: 0, keys: st.keys, totalUsed: 12, totalLimit: 20000 }));
    app.post('/api/tidebed/key', (q, r) => (q.body.key === 'dup' ? r.status(400).json({ error: '이미 등록된 인증키입니다.' }) : r.json({ success: true })));
    app.delete('/api/tidebed/key/:i', (q, r) => { st.keys.splice(+q.params.i, 1); r.json({ success: true }); });
    app.get('/', (q, r) => r.type('html').send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/assets/vendor/fontawesome/css/all.min.css"><link rel="stylesheet" href="/assets/vendor/fonts/fonts.css"><link rel="stylesheet" href="/js/admin/admin_api_keys.css"><body style="margin:0;background:#131c2f;font-family:Inter,\'Noto Sans KR\',sans-serif"><div id="box" style="padding:16px;height:640px;overflow-y:auto;box-sizing:border-box"></div>'
        + '<script>window.CONFIG={API_BASE:""};window.adminAuthenticated={api:true};window.__pop=[];window.PopupStack={push:function(i,f){if(!__pop.some(function(p){return p[0]===i}))__pop.push([i,f])},remove:function(i){__pop=__pop.filter(function(p){return p[0]!==i})}};var _f=window.fetch;window.fetch=function(u,o){o=Object.assign({},o);if(String(u).indexOf("/api/admin/")===0){o.headers=Object.assign({},o.headers,{"X-Admin-Token":"T"})}return _f(u,o)};</script>'
        + '<script src="/js/shared/ui/wheel_date_picker.js"></script><script src="/js/admin/admin_api_keys.js"></script>'));
    app.use(express.static(path.join(root, 'client')));
    const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
    const base = 'http://127.0.0.1:' + server.address().port, api = base + '/api/admin/api-key-expiry', H = { 'X-Admin-Token': 'T', 'Content-Type': 'application/json' };
    let browser;
    try {
        await check('서버: 열쇠 없으면 조회·저장 모두 401', async () => {
            assert.strictEqual((await fetch(api)).status, 401);
            assert.strictEqual((await fetch(api + '/mtis', { method: 'PUT', body: '{}' })).status, 401);
        });
        await check('서버: 목록과 한국 날짜 · 모르는 id·틀린 날짜는 400 과 까닭', async () => {
            const b = await (await fetch(api, { headers: H })).json();
            assert.strictEqual(b.items.length, 5); assert.strictEqual(b.today, kstDay(0));
            for (const [id, d] of [['none', kstDay(99)], ['mtis', '내년']]) { const r = await fetch(api + '/' + id, { method: 'PUT', headers: H, body: JSON.stringify({ expires: d }) }); assert.strictEqual(r.status, 400); assert((await r.json()).error); }
        });

        let chromium = null; for (const m of ['playwright', 'playwright-core']) { try { ({ chromium } = require(m)); break; } catch (e) { /* 다음 이름을 해 본다 — 둘 다 없으면 아래에서 화면 사례를 건너뛴다고 찍는다 */ } }
        const cand = [process.env.PW_CHROME, process.env.SIM_CHROMIUM, process.env.CHROMIUM_EXECUTABLE]; if (chromium) cand.push(chromium.executablePath());
        const exe = cand.find((c) => c && fs.existsSync(c));
        if (!chromium || !exe) { console.log('  ⏭️ 화면 사례 건너뜀 — 브라우저 없음'); return; }
        browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
        const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage(), errors = []; page.setDefaultTimeout(5000);
        page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
        const shot = async (n) => { if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, n + '.png'), fullPage: true }); };
        const text = (s) => page.$eval(s, (e) => e.textContent), all = (s, a) => page.$$eval(s, (l, n) => l.map((e) => e.getAttribute(n)), a);
        const open = async () => { await page.goto(base + '/'); await page.evaluate(() => renderUnifiedApiContent(document.getElementById('box'))); };
        const tab = async (t, wait) => { await page.click('[data-ak-tab="' + t + '"]'); await page.waitForSelector(wait); };

        await open();
        const NOKEY = '만료일을 모르는 키', openApi = async (id) => { await page.click('[data-ak-api="' + id + '"]'); await page.waitForSelector('#api-key-sheet h3'); };
        await check('만료일: 17일·30일은 맨 위 카드(빠른 순), 31일은 아님 · 위 카드에 다 있는 묶음은 아래에 또 나오지 않고 날짜 없는 키는 맨 아래', async () => {
            assert.deepStrictEqual(await all('[data-ak-soon]', 'data-ak-soon'), ['mtis', 'edge']);
            assert.deepStrictEqual(await all('[data-ak-group]', 'data-ak-group'), ['기상청 API허브', NOKEY]);
            assert((await text('[data-ak-soon="mtis"]')).includes('17일 남음')); await shot('1_expiry');
        });
        await check('갱신 창: 1년 뒤로 → 멈춤 안내 → 저장하면 위 카드가 사라지고 알림 줄 · 서버에 저장', async () => {
            await page.click('[data-ak-soon="mtis"] [data-ak-edit]');
            assert((await text('[data-ak-result]')).includes('알림은 계속 갑니다'));
            await page.click('[data-ak-add="1"]'); assert((await text('[data-ak-result]')).includes('알림이 오지 않습니다')); await shot('2_sheet');
            await page.click('[data-ak-ok]'); await page.waitForSelector('[data-ak-msg]');
            assert.deepStrictEqual(await all('[data-ak-soon]', 'data-ak-soon'), ['edge']);
            assert(ITEMS[2].expires > kstDay(360)); assert(!(await page.$('#api-key-sheet'))); assert.strictEqual(await page.evaluate(() => __pop.length), 0);
        });
        await check('API 를 누르면 횟수와 만료일이 한 창에 · 거기서 갱신 창으로 갈아타도 뒤로가기 항목은 하나 · 날짜 없음·오늘은 저장 못 함 · 휠이 창 위에 뜬다', async () => {
            await page.click('[data-ak-group="' + NOKEY + '"]'); await openApi('kakao');
            const t = await text('#api-key-sheet'); assert(t.includes('오늘 0회') && t.includes('세기 시작한 뒤 부른 적 없음') && t.includes('만료일 모름') && t.includes('하루 한도 모름'), t);
            await page.click('#api-key-sheet [data-ak-edit]'); assert.strictEqual(await page.evaluate(() => __pop.length), 1); assert.strictEqual(await page.$$eval('.aks', (e) => e.length), 1);
            assert(await page.$eval('[data-ak-ok]', (e) => e.disabled));
            await page.evaluate((d) => { const i = document.querySelector('[data-ak-date]'); i.value = d; i.dispatchEvent(new Event('change')); }, kstDay(0));
            assert(await page.$eval('[data-ak-ok]', (e) => e.disabled));
            await page.click('[data-ak-date]'); await page.waitForSelector('#wdp-overlay.show'); await page.waitForTimeout(350);
            assert(await page.evaluate(() => { const r = document.querySelector('#wdp-overlay .ok').getBoundingClientRect(); return !!document.elementFromPoint(r.left + 5, r.top + 5).closest('#wdp-overlay'); }), '휠이 창 뒤에 가림');
            await page.click('#wdp-overlay .cancel'); await page.waitForTimeout(300);
            await page.evaluate(() => __pop.pop()[1]()); assert(!(await page.$('#api-key-sheet')));
        });
        await check('저장 실패: 창이 열린 채 까닭이 보이고 다시 누를 수 있다', async () => {
            await page.click('[data-ak-soon="edge"] [data-ak-edit]'); await page.click('[data-ak-add="2"]'); st.expiryDown = true; await page.click('[data-ak-ok]');
            await page.waitForFunction(() => /파일 못 읽음/.test(document.querySelector('[data-ak-sheet-err]').textContent)); assert(!(await page.$eval('[data-ak-ok]', (e) => e.disabled)));
            await page.click('[data-ak-cancel]');
        });
        await check('저장 중 창을 닫아도: 안 된 까닭이 알림 줄에 남고, 그 사이 연 창의 뒤로가기가 풀리지 않는다', async () => {
            st.slow = 400; await page.click('[data-ak-soon="edge"] [data-ak-edit]'); await page.click('[data-ak-add="2"]'); await page.click('[data-ak-ok]'); await page.click('[data-ak-cancel]'); await page.click('[data-ak-soon="edge"] [data-ak-edit]');
            await page.waitForFunction(() => /저장하지 못했습니다/.test((document.querySelector('[data-ak-msg]') || {}).textContent)); assert.strictEqual(await page.evaluate(() => __pop.length), 1); assert(await page.$('#api-key-sheet')); await page.click('[data-ak-cancel]'); st.slow = 0;
        });
        await check('조회 실패: 「만료되는 키 없음」이 아니라 못 봤다고 보인다 · 횟수만 실패하면 만료일은 그대로 보이고 창에 「0회가 아님」', async () => {
            await page.click('[data-ak-tab="expiry"]'); await page.waitForSelector('[data-ak-error]'); assert(!(await page.$('[data-ak-none]'))); st.expiryDown = false;
            st.callsDown = true; await tab('expiry', '[data-ak-soon]'); await openApi('kakao'); assert((await text('#api-key-sheet')).includes('0회라는 뜻이 아닙니다')); await page.click('[data-ak-cancel]');
            await tab('calls', '[data-ak-error]');
            await tab('keys', '[data-ak-tide]'); assert((await text('[data-ak-tide="0"]')).includes('오늘 횟수를 불러오지 못함')); st.callsDown = false;
        });
        await check('호출 횟수: 합계 · 실패 10%와 한도 80%만 「확인할 것」 · 막대는 가장 많이 쓴 키 · 많은 순 6개 뒤 나머지 · 0회와 셀 수 없음이 다르다', async () => {
            await tab('calls', '[data-ak-total]'); await shot('3_calls'); const n = CALLS.units.reduce((a, u) => a + (u.counted ? u.days[6].n : 0), 0);
            assert.strictEqual(await text('[data-ak-total]'), n.toLocaleString('ko-KR') + '회'); assert.deepStrictEqual(await all('[data-ak-bad]', 'data-ak-api'), ['tidebed', 'edge']);
            const b = await text('[data-ak-body]'); for (const w of ['24회 가운데 6회 실패 · 세기 시작한 뒤 성공 없음', '하루 한도에 가까움 · JIN 8,500 / 10,000회', '가장 많이 쓴 JIN 8,500 / 10,000회 · 85%', '오늘 0회 · 세기 시작한 뒤 부른 적 없음', '휴대폰이 직접 불러서 서버가 셀 수 없음']) assert(b.includes(w), w);
            assert.deepStrictEqual(await all('[data-ak-rest]', 'data-ak-api'), ['few', 'edge', 'a1', 'a2', 'a3', 'a4']); await page.click('[data-ak-all="calls"]'); assert.strictEqual((await all('[data-ak-rest]', 'data-ak-api')).length, 7);
        });
        await check('API 창: 기록 없는 날은 점선, 실패는 붉은 부분과 글 · 물때는 계정마다 막대', async () => {
            await openApi('edge'); await shot('4_detail'); assert.strictEqual(await page.$$eval('.ak-ch u.none', (e) => e.length), 2); assert((await text('#api-key-sheet')).includes('7일 동안 7회')); await page.click('[data-ak-cancel]');
            await openApi('tidebed'); assert.strictEqual(await page.$$eval('#api-key-sheet .ak-bar', (e) => e.length), 2); await page.click('[data-ak-cancel]');
        });
        await check('자료 수집: 6가지 · 실패가 맨 위(까닭 포함) · 「유지」는 성공으로 보이지 않는다 · 시각은 짧게 · [지금 받기] 없음', async () => {
            const f = await all('[data-ak-feed]', 'data-ak-feed'); assert.strictEqual(f.length, 6); assert.strictEqual(f[0], 'zone'); assert((await text('[data-ak-feed="zone"]')).includes('시간 초과'));
            assert((await text('[data-ak-feed="general"]')).includes('오늘 17:15')); assert(!(await text('[data-ak-feed="buoys"]')).includes('성공')); assert(!(await text('[data-ak-body]')).includes('지금 받기'));
        });
        await check('키 관리: 키 전체가 화면에 없다(끝 네 자리만) · 추가·겹침 오류·기상청 키 바꾸기', async () => {
            await tab('keys', '[data-ak-tide]'); await shot('5_keys');
            const h = await page.content(); assert(!h.includes('SECRETKEY')); assert(h.includes('KMA9') && h.includes('AAAA')); assert((await text('[data-ak-tide="0"]')).includes('8,500 / 10,000회')); assert(!(await text('[data-ak-body]')).includes('사용 중'));
            await page.click('[data-ak-tide-add]'); await page.fill('[data-ak-key]', 'dup'); await page.fill('[data-ak-owner]', 'DUP'); await page.click('[data-ak-ok]'); await page.waitForFunction(() => /이미 등록/.test(document.querySelector('[data-ak-sheet-err]').textContent));
            await page.fill('[data-ak-key]', 'new1'); await page.fill('[data-ak-owner]', 'JIN'); await page.click('[data-ak-ok]'); await page.waitForFunction(() => /이미 있는 계정/.test(document.querySelector('[data-ak-sheet-err]').textContent)); await page.fill('[data-ak-owner]', 'KIM'); await page.click('[data-ak-ok]'); await page.waitForSelector('[data-ak-msg]');
            assert(calls.includes('POST /api/tidebed/key {"key":"new1","owner":"KIM"}'));
            await page.click('[data-ak-kma]'); await page.fill('[data-ak-key]', ' k2 '); await page.click('[data-ak-ok]'); await page.waitForFunction(() => /기상청 키를 바꿨/.test((document.querySelector('[data-ak-msg]') || {}).textContent)); assert(calls.includes('POST /api/config {"KMA_HUB_KEY":"k2"}'));
        });
        await check('물때 키 삭제: 목록에는 없고 그 줄의 창에만 · 그 사이 순서가 바뀌어도 고른 키가 지워진다 · 마지막 키는 못 지운다', async () => {
            assert(!(await text('[data-ak-body]')).includes('삭제')); await page.click('[data-ak-tide="1"]'); st.keys.unshift({ fullKey: 'SECRETKEY-CCCC', used: 0, owner: 'NEW' });
            await page.click('[data-ak-ok]'); await page.waitForFunction(() => /키를 삭제했/.test((document.querySelector('[data-ak-msg]') || {}).textContent)); assert.deepStrictEqual(st.keys.map((k) => k.fullKey.slice(-4)), ['CCCC', 'AAAA']);
            st.keys.pop(); await tab('keys', '[data-ak-tide]'); await page.click('[data-ak-tide="0"]'); assert(!(await page.$('#api-key-sheet [data-ak-ok]'))); assert((await text('#api-key-sheet')).includes('마지막 키')); await page.click('[data-ak-cancel]');
        });
        await check('가로로 넘치지 않는다 · 누르는 곳은 44px 이상 · 서버 글이 태그로 실행되지 않는다 · 페이지 오류 0', async () => {
            for (const [t, w] of [['expiry', '[data-ak-soon]'], ['calls', '[data-ak-total]'], ['keys', '[data-ak-tide]']]) {
                await tab(t, w); assert.deepStrictEqual(await page.$$eval('.ak button, .ak a', (e) => e.filter((x) => x.getBoundingClientRect().height < 44).map((x) => x.textContent)), []);
                assert.deepStrictEqual(await page.$$eval('.ak, .ak *', (e) => e.filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== 'inline').map((x) => x.className + x.textContent.slice(0, 30))), []);
            }
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= 390)); assert(!(await page.evaluate(() => window.__xss))); assert.deepStrictEqual(errors, []);
        });
    } finally { if (browser) await browser.close(); server.close(); console.log(`\n${pass} PASS / ${fail} FAIL`); process.exitCode = fail ? 1 : 0; }
})().catch((e) => { console.error('검사 자체가 죽음:', e); process.exit(1); });
