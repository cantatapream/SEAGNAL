/**
 * ============================================================================
 * 파일명: local_server/scripts/test_admin_api_tab.js
 * 역할  : 관리자 센터 「API 설정」 탭(만료일·수집 상태·키 관리)과 만료일 서버 경로를 본다 (2026-12-25).
 *         ① 서버: 열쇠 없으면 401 · 목록·한국 날짜 · 저장 · 모르는 id·틀린 날짜는 400 ② 화면: 휴대폰 크기 브라우저로 눌러 본다
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/routes/api_key_expiry.js · client/js/admin/admin_api_keys.js
 *  - 바꿔 끼운 것 : services/api_key_expiry.js(저장 파일을 건드리지 않게 가짜) · services/admin_auth.js(열쇠 'T' 하나만 통과)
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
stub('local_server/services/admin_auth.js', { requireAdminToken: (q, r, next) => (q.get('X-Admin-Token') === 'T' ? next() : r.status(401).json({ error: '인증 필요' })) });

(async () => {
    const calls = [], st = { expiryDown: false, keys: [{ fullKey: 'SECRETKEY-AAAA', used: 12, owner: 'JIN' }, { fullKey: 'SECRETKEY-BBBB', used: 0, owner: '-' }] };
    const app = express(); app.use(express.json());
    app.use((q, r, next) => { if (q.method !== 'GET') calls.push(q.method + ' ' + q.url + ' ' + JSON.stringify(q.body || {})); next(); });
    app.use('/api/admin/api-key-expiry', (q, r, next) => (st.expiryDown ? r.status(500).json({ error: '파일 못 읽음' }) : next()));
    app.use(require('../routes/api_key_expiry'));
    app.get('/api/status', (q, r) => r.json({ general: { status: '성공', lastRun: 'A' }, zone: { status: '실패', lastRun: 'B', message: '시간 초과' }, buoys: { status: '성공' }, fishing: { status: '성공' }, surfing: { status: '성공' } }));
    app.get('/api/config', (q, r) => r.json({ KMA_HUB_KEY: 'SECRETKEY-KMA9' }));
    app.post('/api/config', (q, r) => r.json({ success: true }));
    app.get('/api/tidebed/config', (q, r) => r.json({ currentIndex: 0, keys: st.keys, totalUsed: 12, totalLimit: 20000 }));
    app.post('/api/tidebed/key', (q, r) => (q.body.key === 'dup' ? r.status(400).json({ error: '이미 등록된 인증키입니다.' }) : r.json({ success: true })));
    app.delete('/api/tidebed/key/:i', (q, r) => { st.keys.splice(+q.params.i, 1); r.json({ success: true }); });
    app.get('/', (q, r) => r.type('html').send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/assets/vendor/fontawesome/css/all.min.css"><body style="margin:0;background:#131c2f;font-family:sans-serif"><div id="box" style="padding:16px"></div>'
        + '<script>window.CONFIG={API_BASE:""};window.adminAuthenticated={api:true};window.__pop=[];window.PopupStack={push:function(i,f){__pop.push([i,f])},remove:function(i){__pop=__pop.filter(function(p){return p[0]!==i})}};var _f=window.fetch;window.fetch=function(u,o){o=Object.assign({},o);if(String(u).indexOf("/api/admin/")===0){o.headers=Object.assign({},o.headers,{"X-Admin-Token":"T"})}return _f(u,o)};</script>'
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
        const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage(), errors = [];
        page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
        const shot = async (n) => { if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, n + '.png'), fullPage: true }); };
        const text = (s) => page.$eval(s, (e) => e.textContent), all = (s, a) => page.$$eval(s, (l, n) => l.map((e) => e.getAttribute(n)), a);
        const open = async () => { await page.goto(base + '/'); await page.evaluate(() => renderUnifiedApiContent(document.getElementById('box'))); };
        const tab = async (t, wait) => { await page.click('[data-ak-tab="' + t + '"]'); await page.waitForSelector(wait); };

        await open();
        await check('만료일: 17일·30일은 맨 위 큰 카드(빠른 순), 31일은 아님 · 묶음은 빠른 순, 날짜 없는 키는 맨 아래', async () => {
            assert.deepStrictEqual(await all('[data-ak-soon]', 'data-ak-soon'), ['mtis', 'edge']);
            assert.deepStrictEqual(await all('[data-ak-group]', 'data-ak-group'), ['해양교통안전공단(MTIS)', '공공데이터포털', '기상청 API허브', '만료일을 아직 모르는 키']);
            assert((await text('[data-ak-soon="mtis"]')).includes('17일 남음')); await shot('1_expiry');
        });
        await check('갱신 창: 1년 뒤로 → 멈춤 안내 → 저장하면 큰 카드가 사라지고 알림 줄 · 서버에 저장', async () => {
            await page.click('[data-ak-soon="mtis"] [data-ak-edit]');
            assert((await text('[data-ak-result]')).includes('알림은 계속 갑니다'));
            await page.click('[data-ak-add="1"]'); assert((await text('[data-ak-result]')).includes('알림이 오지 않습니다')); await shot('2_sheet');
            await page.click('[data-ak-ok]'); await page.waitForSelector('[data-ak-msg]');
            assert.deepStrictEqual(await all('[data-ak-soon]', 'data-ak-soon'), ['edge']);
            assert(ITEMS[2].expires > kstDay(360)); assert(!(await page.$('#api-key-sheet'))); assert.strictEqual(await page.evaluate(() => __pop.length), 0);
        });
        await check('갱신 창: 날짜 없음·오늘은 저장 못 함 · 날짜 칸을 누르면 앱의 휠이 창 위에 뜬다 · 뒤로가기로 닫힘', async () => {
            await page.click('[data-ak-group="만료일을 아직 모르는 키"] summary'); await page.click('[data-ak-row="kakao"] [data-ak-edit]');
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
        await check('조회 실패: 「만료되는 키 없음」이 아니라 못 봤다고 보인다', async () => {
            await page.click('[data-ak-tab="expiry"]'); await page.waitForSelector('[data-ak-error]'); assert(!(await page.$('[data-ak-none]'))); st.expiryDown = false;
        });
        await check('수집 상태: 6가지 · 실패가 맨 위(까닭 포함) · [지금 받기] 없음', async () => {
            await tab('status', '[data-ak-feed]'); await shot('3_status');
            const f = await all('[data-ak-feed]', 'data-ak-feed'); assert.strictEqual(f.length, 6); assert.strictEqual(f[0], 'zone'); assert((await text('[data-ak-feed="zone"]')).includes('시간 초과'));
            assert(!(await text('[data-ak-body]')).includes('지금 받기'));
        });
        await check('키 관리: 키 전체가 화면에 없다(끝 네 자리만) · 추가·겹침 오류·삭제·기상청 키 바꾸기', async () => {
            await tab('keys', '[data-ak-tide]'); await shot('4_keys');
            const h = await page.content(); assert(!h.includes('SECRETKEY')); assert(h.includes('KMA9') && h.includes('AAAA'));
            await page.click('[data-ak-tide-add]'); await page.fill('[data-ak-key]', 'dup'); await page.click('[data-ak-ok]'); await page.waitForFunction(() => /이미 등록/.test(document.querySelector('[data-ak-sheet-err]').textContent));
            await page.fill('[data-ak-key]', 'new1'); await page.fill('[data-ak-owner]', 'KIM'); await page.click('[data-ak-ok]'); await page.waitForSelector('[data-ak-msg]');
            assert(calls.includes('POST /api/tidebed/key {"key":"new1","owner":"KIM"}'));
            await page.click('[data-ak-tide-del="1"]'); await page.waitForFunction(() => document.querySelectorAll('[data-ak-tide]').length === 1); assert.strictEqual(st.keys[0].owner, 'JIN');
            await page.click('[data-ak-kma]'); await page.fill('[data-ak-key]', ' k2 '); await page.click('[data-ak-ok]'); await page.waitForFunction(() => /기상청 키를 바꿨/.test((document.querySelector('[data-ak-msg]') || {}).textContent)); assert(calls.includes('POST /api/config {"KMA_HUB_KEY":"k2"}'));
        });
        await check('가로로 넘치지 않는다 · 서버 글이 태그로 실행되지 않는다 · 페이지 오류 0', async () => {
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= 390)); assert(!(await page.evaluate(() => window.__xss))); assert.deepStrictEqual(errors, []);
        });
    } finally { if (browser) await browser.close(); server.close(); console.log(`\n${pass} PASS / ${fail} FAIL`); process.exitCode = fail ? 1 : 0; }
})().catch((e) => { console.error('검사 자체가 죽음:', e); process.exit(1); });
