'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/test_escalation_push_click_ui.js
 * 역할  : 「격상 가능성」 푸시를 눌러 들어왔을 때를 실제 화면(Chromium)으로 본다 — 받은 해역 중 화면에서 가장 위 카드 하나만 펼쳐지고,
 *         「특보 발생」 팝업은 뜨지 않으며, 주소의 꼬리표가 지워진다. 기존 특보 푸시(popup=true)의 팝업은 그대로 뜬다(회귀 확인).
 * 사용자 2026-12-05: 「푸시 알림을 누르고 들어온 사람은 해당 구역의 특보 카드가 열리도록 … 4개 중 가장 상단에 있는 특보구역 카드가 열리도록」
 *                    「기존 특보 푸시에 대해서는 맞추지 말자」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상 : client/fix_popup_logic.js(checkForPushPopup · AlertDetailPopup.openTopZoneCard) · forecast/alerts/render.js(카드)
 *  - 서버 API  : GET /api/weather-alerts(가짜)
 *  - 실행      : node scripts/test_escalation_push_click_ui.js   (scripts/refactor/verify_all.sh SUITES 에 등록)
 * [로드 순서] 없음(시험)
 * ============================================================================
 */
const path = require('path'), assert = require('assert'), express = require('express'), { chromium } = require('playwright');
const root = path.join(__dirname, '..', '..');
const PAST = '2026년 01월 01일 03시 00분';   // 시각에 기대지 않게 한참 전 발효
const A = (tp, lv) => ({ wrnTp: tp, wrnTpNm: tp, wrnLvl: lv, wrnLvlNm: lv, tmFc: '2026년 01월 01일 01시 00분', tmEf: PAST, tmYn: '', tmCc: '', clrNtcTm: '', source: 'bulletin' });
const Z = (cur) => ({ current: cur, upcoming: null, history: [], children: {} });
const TREE = {
    남해: { 남해서부먼바다: { 남해서부서쪽먼바다: Z(A('풍랑', '주의보')), 남해서부동쪽먼바다: Z(A('풍랑', '주의보')) } },
    제주도: { 제주도먼바다: { 제주도남서쪽안쪽먼바다: Z(A('풍랑', '주의보')), 제주도남쪽바깥먼바다: Z(A('풍랑', '주의보')), 제주도남동쪽안쪽먼바다: Z(A('풍랑', '주의보')) } },
};
let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    let browser, server;
    try {
        const app = express();
        app.get('/api/weather-alerts', (q, r) => r.json({ updatedAt: new Date().toISOString(), previous: TREE, current: TREE }));
        app.get('/', (q, r) => r.sendFile(path.join(root, 'client/index2.html')));
        app.use(express.static(path.join(root, 'client')));
        app.use('/api', (q, r) => r.status(404).json({ ok: false }));
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        browser = await chromium.launch({ ...((process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE) ? { executablePath: process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE } : {}), headless: true });
        const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, timezoneId: 'Asia/Seoul' });
        /** 주소 꼬리표를 달고 앱을 연다 → 카드가 그려질 때까지 기다린다 */
        const openApp = async (qs) => {
            const page = await ctx.newPage();
            await page.route('**/*', (r) => r.request().url().startsWith(base) ? r.continue() : r.abort());
            await page.goto(base + '/' + qs);
            await page.waitForFunction(() => document.querySelectorAll('#main-accordion-body .alert-card').length >= 5, null, { timeout: 30000 });
            return page;
        };
        /** 화면 순서대로 카드 이름·펼침 여부 */
        const cards = (page) => page.evaluate(() => [...document.querySelectorAll('#main-accordion-body .alert-card')].map((c) => ({ name: (c.querySelector('.zone-name span') || {}).textContent.trim(), open: !c.querySelector('.alert-details').classList.contains('hidden') })));
        const openNames = async (page) => (await cards(page)).filter((c) => c.open).map((c) => c.name);

        const mine = ['제주도남쪽바깥먼바다', '남해서부동쪽먼바다', '제주도남서쪽안쪽먼바다'];   // 일부러 화면 순서와 다르게
        const p1 = await openApp('?tab=weather-alert-section&status=escalation&zones=' + encodeURIComponent(mine.join(',')));
        await p1.waitForFunction(() => [...document.querySelectorAll('#main-accordion-body .alert-details')].some((d) => !d.classList.contains('hidden')), null, { timeout: 20000 });
        await check('받은 해역 중 화면에서 가장 위 카드 하나만 펼쳐진다(주소에 적힌 순서와 무관)', async () => {
            const all = await cards(p1), top = all.find((c) => mine.includes(c.name));
            assert.ok(top, '받은 해역 카드를 못 찾음: ' + JSON.stringify(all));
            assert.deepEqual(all.filter((c) => c.open).map((c) => c.name), [top.name], JSON.stringify(all));
        });
        await check('그 카드가 실제로 보인다 — 특보 탭·해역별 특보현황·바다 칸·중분류가 열려 있다', async () => {
            await p1.waitForTimeout(1200);
            const v = await p1.evaluate(() => { const d = [...document.querySelectorAll('#main-accordion-body .alert-details')].find((x) => !x.classList.contains('hidden')); const r = d.closest('.alert-card').getBoundingClientRect(); return { w: r.width, h: r.height, top: r.top, bottom: r.bottom, vh: innerHeight }; });
            assert.ok(v.w > 0 && v.h > 0, '카드 크기 0: ' + JSON.stringify(v)); assert.ok(v.bottom > 0 && v.top < v.vh, '카드가 화면 밖: ' + JSON.stringify(v));
        });
        await check('「특보 발생」 팝업은 뜨지 않는다 · 주소의 꼬리표가 지워진다(새로 고쳐도 다시 열지 않게)', async () => {
            assert.equal(await p1.evaluate(() => !!document.getElementById('alert-detail-popup')), false);
            assert.equal(await p1.evaluate(() => location.search), '');
        });
        await p1.close();

        const p2 = await openApp('?tab=weather-alert-section&status=escalation_change&zones=' + encodeURIComponent('제주도남동쪽안쪽먼바다'));
        await p2.waitForFunction(() => [...document.querySelectorAll('#main-accordion-body .alert-details')].some((d) => !d.classList.contains('hidden')), null, { timeout: 20000 });
        await check('「시점 변경」 푸시도 같다 — 그 해역 카드가 펼쳐진다', async () => { assert.deepEqual(await openNames(p2), ['제주도남동쪽안쪽먼바다']); });
        await check('앱을 켜 둔 채 푸시를 누른 때(checkForPushPopup 다시 부름): 다른 해역 카드로 바뀌어 펼쳐진다', async () => {
            await p2.evaluate(() => { history.replaceState({}, '', '/?tab=weather-alert-section&status=escalation&zones=' + encodeURIComponent('남해서부서쪽먼바다')); window.checkForPushPopup(); });
            await p2.waitForFunction(() => { const d = [...document.querySelectorAll('#main-accordion-body .alert-card')].find((c) => c.querySelector('.zone-name span').textContent.trim() === '남해서부서쪽먼바다'); return d && !d.querySelector('.alert-details').classList.contains('hidden'); }, null, { timeout: 10000 });
            assert.deepEqual(await openNames(p2), ['남해서부서쪽먼바다']);
        });
        await check('목록이 다시 그려져 카드가 닫혀도(푸시로 앱이 깨어나 자료를 새로 받음) 다시 펼쳐진다 — 독립 검토 2026-12-05', async () => {
            assert.equal(await p2.evaluate(() => typeof renderApp), 'function');
            await p2.evaluate(() => renderApp());
            await p2.waitForFunction(() => { const d = [...document.querySelectorAll('#main-accordion-body .alert-card')].find((c) => c.querySelector('.zone-name span').textContent.trim() === '남해서부서쪽먼바다'); return d && !d.querySelector('.alert-details').classList.contains('hidden'); }, null, { timeout: 5000 });
            assert.deepEqual(await openNames(p2), ['남해서부서쪽먼바다']);
        });
        await check('사용자가 화면을 만진 뒤에는 지키지 않는다 — 다시 그려져도 다시 펼치지 않는다(사용자가 닫은 카드를 억지로 열지 않게)', async () => {
            await p2.evaluate(() => { document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); renderApp(); });
            await p2.waitForTimeout(1800);
            assert.deepEqual(await openNames(p2), []);
        });
        await check('다른 큰 탭(해양지도)에 있다가 푸시를 눌러도 특보 화면으로 넘어와 카드가 보인다 — 독립 검토 2026-12-05', async () => {
            await p2.evaluate(() => document.querySelector('.tab-btn[data-target="ocean-map-section"]').click());
            await p2.waitForTimeout(400);
            assert.equal(await p2.evaluate(() => getComputedStyle(document.getElementById('weather-alert-section')).display), 'none', '앞 조건: 특보 화면이 가려져 있어야 한다');
            await p2.evaluate(() => { history.replaceState({}, '', '/?tab=weather-alert-section&status=escalation&zones=' + encodeURIComponent('제주도남쪽바깥먼바다')); window.checkForPushPopup(); });
            await p2.waitForTimeout(1500);
            const v = await p2.evaluate(() => { const d = [...document.querySelectorAll('#main-accordion-body .alert-details')].find((x) => !x.classList.contains('hidden')); if (!d) return null; const r = d.closest('.alert-card').getBoundingClientRect(); return { name: d.closest('.alert-card').querySelector('.zone-name span').textContent.trim(), h: r.height, top: r.top, bottom: r.bottom, vh: innerHeight }; });
            assert.ok(v && v.name === '제주도남쪽바깥먼바다' && v.h > 0 && v.bottom > 0 && v.top < v.vh, JSON.stringify(v));
        });
        await p2.close();

        const p3 = await openApp('?tab=weather-alert-section&status=escalation&zones=' + encodeURIComponent('동해중부안쪽먼바다'));
        await check('그 해역 카드가 없으면(그 사이 특보가 끝남) 아무 카드도 펼치지 않고 오류도 없다', async () => {
            const errs = []; p3.on('pageerror', (e) => errs.push(e.message));
            await p3.waitForTimeout(2500);
            assert.deepEqual(await openNames(p3), []); assert.deepEqual(errs, []);
            assert.equal(await p3.evaluate(() => !!document.getElementById('alert-detail-popup')), false);
        });
        await p3.close();

        {   // 2차 독립 검토: 자료가 늦게 오는 동안 화면을 만져도 카드는 열려야 한다
            const page = await ctx.newPage();
            await page.route('**/*', (r) => r.request().url().startsWith(base) ? r.continue() : r.abort());
            await page.route('**/api/weather-alerts*', async (r) => { await new Promise((x) => setTimeout(x, 3500)); r.continue(); });
            await page.goto(base + '/?tab=weather-alert-section&status=escalation&zones=' + encodeURIComponent('제주도남쪽바깥먼바다'));
            await page.waitForTimeout(1200);
            await page.mouse.click(200, 300);
            await check('자료를 기다리는 동안 화면을 만져도 카드는 열린다(만짐으로 그만두는 것은 펼친 뒤의 지킴뿐)', async () => {
                await page.waitForFunction(() => { const d = [...document.querySelectorAll('#main-accordion-body .alert-card')].find((c) => c.querySelector('.zone-name span').textContent.trim() === '제주도남쪽바깥먼바다'); return d && !d.querySelector('.alert-details').classList.contains('hidden'); }, null, { timeout: 25000 });
            });
            await page.close();
        }
        {   // 3차 독립 검토: 기다리는 동안 다른 탭으로 옮겼으면 끌어오지 않는다 · 휠로 움직인 것도 만짐이다
            const page = await ctx.newPage();
            await page.route('**/*', (r) => r.request().url().startsWith(base) ? r.continue() : r.abort());
            await page.route('**/api/weather-alerts*', async (r) => { await new Promise((x) => setTimeout(x, 3500)); r.continue(); });
            await page.goto(base + '/?tab=weather-alert-section&status=escalation&zones=' + encodeURIComponent('제주도남쪽바깥먼바다'));
            await page.waitForTimeout(1200);
            const before = await openNames(page);
            //   page.click 은 누를 수 있을 때까지 기다린다(자료를 받는 동안의 가림막) — 그러면 카드가 펼쳐진 뒤에야 눌린다. 누름 이벤트를 직접 보낸다.
            await page.evaluate(() => { const b = document.querySelector('.tab-btn[data-target="ocean-map-section"]'); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); b.click(); });
            await check('앞 조건: 탭을 옮길 때 아직 카드가 펼쳐지지 않았다(기다리는 중)', async () => { assert.deepEqual(before, []); });
            await check('자료를 기다리는 동안 다른 탭(해양지도)으로 옮겼으면, 자료가 와도 특보 화면으로 끌어오지 않는다', async () => {
                await page.waitForTimeout(6000);
                assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('weather-alert-section')).display), 'none');
                assert.deepEqual(await openNames(page), []);
            });
            await page.close();
            const pw = await openApp('?tab=weather-alert-section&status=escalation&zones=' + encodeURIComponent('제주도남쪽바깥먼바다'));
            await check('펼친 뒤 휠로 화면을 움직였으면 지키지 않는다 — 다시 그려져도 다시 펼치지 않는다', async () => {
                await pw.waitForFunction(() => [...document.querySelectorAll('#main-accordion-body .alert-details')].some((d) => !d.classList.contains('hidden')), null, { timeout: 20000 });
                await pw.evaluate(() => { document.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -300 })); renderApp(); });
                await pw.waitForTimeout(1800);
                assert.deepEqual(await openNames(pw), []);
            });
            await pw.close();
        }
        const p4 = await openApp('?tab=weather-alert-section&status=active&alertType=' + encodeURIComponent('풍랑주의보') + '&zones=' + encodeURIComponent('제주도남쪽바깥먼바다') + '&popup=true');
        await check('회귀: 기존 특보 푸시(popup=true)는 전과 같이 팝업이 뜬다', async () => {
            await p4.waitForFunction(() => !!document.getElementById('alert-detail-popup'), null, { timeout: 20000 });
        });
        await p4.close();
    } catch (e) { console.error('❌ 실행 오류', e); fail++; }
    finally { if (browser) await browser.close(); if (server) server.close(); }
    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
