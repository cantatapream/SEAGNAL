/**
 * ============================================================================
 * 파일명: local_server/scripts/test_screen_transitions_ui.js
 * 역할  : 화면 전환(client/js/shared/ui/screen_transitions.js · client/css/screen_transitions.css)을 실제 Chromium 으로 index2.html 전체를 띄워 눌러 본다.
 *         ① 팝업은 가운데에서 커지며 열리고 가운데에서 사라진다 · 닫은 바로 그때 코드에서는 이미 닫혀 있다(PopupStack·숨김 클래스)
 *         ② 떼어 내는 창은 사본만 잠깐 남고 사본에는 id 가 없다 · 닫자마자 다시 열어도 하나만 있다
 *         ③ 아래 탭·안쪽 탭 — 사람이 누르면 움직이며 바뀌고, 끝나면 표시가 남지 않는다 · 움직이는 중에 다른 탭을 눌러도 마지막에 누른 화면이 뜬다 ·
 *            코드가 부른 이동(switchMainTab)은 바로 바뀐다 · 다 넘어온 뒤 화면이 다시 흐려지지 않는다
 *         ④ 목록 펼치기·접기는 실제 높이로 늘고 준다
 *         ⑤ PC 화면·「동작 줄이기」에서는 아무 움직임도 붙지 않는다
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 서버          : 자체 express(임의 포트). /api 는 전부 404, 127.0.0.1 밖 요청은 모두 끊는다. 3001 서버·외부 호출 없음.
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사.
 * [실행] NODE_PATH=/opt/node-tools/node_modules:local_server/node_modules PW_CHROME=/usr/bin/google-chrome node local_server/scripts/test_screen_transitions_ui.js
 * ============================================================================
 */
'use strict';
const path = require('path'), assert = require('assert'), express = require('express'), { chromium } = require('playwright-core');
const root = path.join(__dirname, '../..');

let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    let browser, server;
    try {
        const app = express();
        app.get('/', (req, res) => res.sendFile(path.join(root, 'client/index2.html')));
        app.use(express.static(path.join(root, 'client')));
        app.use('/api', (req, res) => res.status(404).json({ ok: false }));
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
        browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
        const errors = [];
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, timezoneId: 'Asia/Seoul' }), page = await ctx.newPage();
        page.on('pageerror', (e) => errors.push(e.message));
        await page.route('**/*', (r) => r.request().url().startsWith(base) ? r.continue() : r.abort());
        await page.goto(base + '/', { waitUntil: 'load' });
        await page.waitForTimeout(1500);
        /** 이 시험이 주지 않는 자료 때문에 뜨는 덮개를 치운다. */
        const clean = () => page.evaluate(() => ['server-maintenance-popup', 'network-error-popup', 'splash-screen', 'main-notice-popup', 'zone-guide-popup', 'survey-user-popup'].forEach((id) => { const e = document.getElementById(id); if (e) e.remove(); }));
        await clean(); await page.waitForTimeout(400);
        // 이 시험 도중에 다시 뜨는 덮개는 붙자마자 숨긴다
        await page.addStyleTag({ content: '#server-maintenance-popup,#network-error-popup,#main-notice-popup,#zone-guide-popup,#survey-user-popup{display:none!important}' });

        /** 창의 지금 모습. scale = 창(card)에 걸린 크기 배율 */
        const look = (sel) => page.evaluate((sel) => {
            const e = document.querySelector(sel); if (!e) return null;
            const c = e.querySelector('[data-sgtr-card]') || e, r = c.getBoundingClientRect(), s = getComputedStyle(c).scale;
            return { shown: getComputedStyle(e).display !== 'none', state: e.dataset.sgtr || '', scale: s === 'none' ? 1 : parseFloat(s), cy: r.top + r.height / 2, cx: r.left + r.width / 2, op: parseFloat(getComputedStyle(e).opacity) };
        }, sel);
        /** 움직임을 t(ms)에서 세워 두고 본다 — 기계가 느려도 같은 값이 나온다 */
        const at = (sel, t) => page.evaluate(([sel, t]) => { document.querySelector(sel).getAnimations({ subtree: true }).forEach((a) => { if (/^sgtr/.test(a.animationName || '')) { a.pause(); a.currentTime = t; } }); }, [sel, t]);

        await check('준비: 부품이 켜져 있다(html.sg-tr)', async () => assert.deepStrictEqual(await page.evaluate(() => [document.documentElement.classList.contains('sg-tr'), typeof window.ScreenTransitions.step]), [true, 'function']));

        await check('① 설정 창: 가운데에서 0.9 → 1 로 커지며 나타난다', async () => {
            await page.evaluate(() => openSettingsModal()); await at('#settings-modal', 0);
            const a = await look('#settings-modal'); await at('#settings-modal', 120); const b = await look('#settings-modal');
            assert(a.state === 'in' && a.scale === 0.9 && a.op === 0, JSON.stringify(a));
            assert(b.scale > 0.9 && b.scale < 1 && b.op > 0, JSON.stringify(b));
            assert(Math.abs(a.cy - b.cy) < 1 && Math.abs(a.cx - 195) < 1, '가운데가 움직였다 ' + a.cy + ' → ' + b.cy);
            await page.waitForTimeout(600);
        });
        await check('① 닫기: 코드에서는 바로 닫힌 상태이고, 모습만 잠깐 남았다가 사라진다', async () => {
            const now = await page.evaluate(async () => { closeSettingsModal(); const hid = document.getElementById('settings-modal').classList.contains('hidden'); await 0; return { hid, stack: PopupStack.list().join() }; });
            assert(now.hid && now.stack.indexOf('settings-modal') < 0, JSON.stringify(now));
            assert.strictEqual((await look('#settings-modal')).state, 'out');
            await page.waitForTimeout(500);
            const e = await look('#settings-modal'); assert(!e.shown && e.state === '', JSON.stringify(e));
        });
        await check('① 닫히는 중에 다시 열면 열린 채로 남는다', async () => {
            await page.evaluate(async () => { openSettingsModal(); await new Promise((r) => setTimeout(r, 80)); closeSettingsModal(); await new Promise((r) => setTimeout(r, 60)); openSettingsModal(); });
            await page.waitForTimeout(700); const e = await look('#settings-modal'); assert(e.shown && e.state === 'on' && e.scale === 1, JSON.stringify(e));
            await page.evaluate(() => closeSettingsModal()); await page.waitForTimeout(400);
        });

        await check('② 떼어 내는 창: 사본은 id 없이 잠깐만 남는다', async () => {
            await page.evaluate(() => { showCustomPopup({ icon: '', iconBg: '#333', title: '시험', message: '글', confirmText: '예', cancelText: '아니요' }); });   // 고를 때까지 끝나지 않는 약속이라 기다리지 않는다
            await page.waitForTimeout(600);
            const g = await page.evaluate(async () => { document.getElementById('custom-popup-cancel').click(); await new Promise((r) => setTimeout(r, 30)); const g = document.querySelector('[data-sgtr-ghost]'); return { real: !!document.getElementById('custom-popup-overlay'), ghost: !!g, ids: g ? g.querySelectorAll('[id]').length + (g.id ? 1 : 0) : -1, pe: g ? getComputedStyle(g).pointerEvents : '' }; });
            assert.deepStrictEqual(g, { real: false, ghost: true, ids: 0, pe: 'none' });
            await page.waitForTimeout(400); assert.strictEqual(await page.evaluate(() => document.querySelectorAll('[data-sgtr-ghost]').length), 0);
        });

        /** 진짜 손가락 누름 */
        const tap = async (sel) => { const b = await page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel); await page.touchscreen.tap(b[0], b[1]); };
        const T = (t) => '#bottom-tab-bar .tab-btn[data-target="' + t + '"]';
        const now = () => page.evaluate(() => ({ tab: document.querySelector('#bottom-tab-bar .tab-btn.active').dataset.target, left: ['data-sgtr-vt', 'data-sgtr-page', 'data-sgtr-mark', 'data-sgtr-in'].filter((a) => document.documentElement.hasAttribute(a)).length + document.querySelectorAll('.sgtr-mark').length + document.querySelectorAll('[style*="view-transition-name"]').length }));
        await page.evaluate(() => { const o = document.startViewTransition.bind(document); window.__vt = []; document.startViewTransition = (f) => { window.__vt.push(document.documentElement.getAttribute('data-sgtr-vt')); return o(f); }; });
        await check('③ 아래 탭을 누르면 옆으로 넘어간다(오른쪽 탭 = next, 왼쪽 탭 = prev) · 끝나면 표시가 남지 않는다', async () => {
            await tap(T('promo-section')); await page.waitForTimeout(1500); let s = await now(); assert.deepStrictEqual(s, { tab: 'promo-section', left: 0 });
            await tap(T('weather-group')); await page.waitForTimeout(1500); s = await now(); assert.deepStrictEqual(s, { tab: 'weather-group', left: 0 });
            assert.deepStrictEqual(await page.evaluate(() => window.__vt), ['next', 'prev']);
        });
        await check('③ 움직이는 중에 다른 탭을 눌러도 마지막에 누른 화면이 뜬다', async () => {
            for (const t of ['promo-section', 'weather-group', 'promo-section', 'weather-group', 'promo-section']) { await tap(T(t)); await page.waitForTimeout(90); }
            await page.waitForTimeout(1500); assert.deepStrictEqual(await now(), { tab: 'promo-section', left: 0 });
        });
        await check('③ 다 넘어온 뒤 화면이 다시 흐려지지 않는다(옛 fadeIn 이 뒤늦게 돌아 번쩍이던 것 — 2026-12-26)', async () => {
            for (const t of ['weather-group', 'ocean-map-section', 'promo-section']) {
                await tap(T(t));
                const low = await page.evaluate(async (t) => {
                    let low = 1; const t0 = performance.now();
                    while (performance.now() - t0 < 1500) { await new Promise((r) => requestAnimationFrame(r)); const e = document.getElementById(t); if (e && e.classList.contains('active')) { low = Math.min(low, +getComputedStyle(e).opacity); if (e.getAnimations().some((a) => a.animationName === 'fadeIn')) low = -1; } }
                    return low;
                }, t);
                assert.strictEqual(low, 1, t + ' 진하기 ' + low);
            }
        });
        await check('③ 이미 고른 탭·코드가 부른 이동은 움직임 없이 바로', async () => {
            await page.evaluate(() => { window.__vt = []; }); await tap(T('promo-section')); await page.waitForTimeout(200);
            assert.strictEqual(await page.evaluate(() => { switchMainTab('weather-group'); return document.querySelector('#bottom-tab-bar .tab-btn.active').dataset.target; }), 'weather-group');
            assert.deepStrictEqual(await page.evaluate(() => window.__vt), []);
        });

        await check('④ 펼치기: 0 에서 실제 높이로 늘고, 접으면 0 으로 준다', async () => {
            const r = await page.evaluate(async () => {
                const el = document.getElementById('marine-status-accordion-body'), out = [];
                for (const want of [true, false]) {
                    if (el.classList.contains('collapsed') !== want) { toggleMarineStatusAccordion(); await new Promise((r) => setTimeout(r, 600)); }
                    toggleMarineStatusAccordion(); await 0; await 0;
                    const a = el.getAnimations()[0]; if (!a) { out.push(null); continue; }
                    a.pause(); const h = [0, 120, 419].map((t) => { a.currentTime = t; return Math.round(el.getBoundingClientRect().height); }); a.finish(); out.push(h);
                }
                return out;
            });
            assert(r[0] && r[0][0] === 0 && r[0][1] > 0 && r[0][2] >= r[0][1], '펼침 ' + JSON.stringify(r[0]));
            assert(r[1] && r[1][0] > r[1][1] && r[1][2] <= 1, '접음 ' + JSON.stringify(r[1]));
        });

        await check('⑤ PC 화면·「동작 줄이기」에서는 움직임이 붙지 않는다', async () => {
            const probe = () => page.evaluate(async () => { await new Promise((r) => setTimeout(r, 50)); openSettingsModal(); await new Promise((r) => setTimeout(r, 50)); const e = document.getElementById('settings-modal'), s = e.dataset.sgtr || ''; closeSettingsModal(); await 0; return [document.documentElement.classList.contains('sg-tr'), s, getComputedStyle(e).display]; });
            await page.evaluate(() => document.body.classList.add('pc-mode')); assert.deepStrictEqual(await probe(), [false, '', 'none']);
            await page.evaluate(() => document.body.classList.remove('pc-mode'));
            await page.emulateMedia({ reducedMotion: 'reduce' }); assert.deepStrictEqual(await probe(), [false, '', 'none']);
            await page.emulateMedia({ reducedMotion: 'no-preference' });
        });
        await check('화면 오류 없음', async () => assert.deepStrictEqual(errors, []));
    } catch (e) { console.error('❌ 시험을 돌리지 못했다', e && e.message); fail++; } finally { if (browser) await browser.close(); if (server) server.close(); }
    console.log('\n' + pass + ' PASS / ' + fail + ' FAIL'); process.exit(fail ? 1 : 0);
})();
