/**
 * ============================================================================
 * 파일명: local_server/scripts/test_back_trap_after_splash.js
 * 역할  : 웹(앱이 아닌 브라우저·홈 화면 앱)에서 뒤로가기를 가로채는 '함정 기록'을 첫 화면(#splash-screen)이 사라진 뒤에 쌓는지
 *         실제 Chromium 으로 본다. 첫 화면이 떠 있을 때 쌓으면 아이폰 홈 화면 앱에서 왼쪽 가장자리 밀기 때마다 첫 화면 사진이 보였다.
 * 사용자 2026-12-11: 「휴대폰을 왼쪽에서 오른쪽으로 쓸면 동영상처럼 처음화면으로 갔다가 뒤로가진 모습이 나오는데 원인이 뭘까 ?」 → 「고치고 머지해줘」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상     : client/js/core/backbutton.js initHistoryTrapBackButton
 *  - 서버          : 자체 express(임의 포트) — 빈 쪽 + backbutton.js 만 준다
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사.
 * [실행] NODE_PATH=/opt/node-tools/node_modules:/home/user/SEAGNAL/local_server/node_modules node local_server/scripts/test_back_trap_after_splash.js
 * ============================================================================
 */
'use strict';
const path = require('path'), assert = require('assert'), express = require('express'), { chromium } = require('playwright-core');
const root = path.join(__dirname, '../..');

let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn [연계] ← 아래 시나리오 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    let browser, server;
    try {
        const app = express();
        const page = (splash) => '<!doctype html><html><body>' + (splash ? '<div id="splash-screen">첫 화면</div>' : '') + '<script src="/backbutton.js"></script></body></html>';
        app.get('/with', (req, res) => res.send(page(true)));
        app.get('/without', (req, res) => res.send(page(false)));
        app.get('/backbutton.js', (req, res) => res.sendFile(path.join(root, 'client/js/core/backbutton.js')));
        server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
        const base = 'http://127.0.0.1:' + server.address().port;
        browser = await chromium.launch();
        const pg = await browser.newPage();
        const trap = () => pg.evaluate(() => ({ trap: !!(history.state && history.state.seagnalTrap), len: history.length }));

        await check('첫 화면이 떠 있는 동안에는 함정 기록을 쌓지 않는다', async () => {
            await pg.goto(base + '/with'); await pg.waitForTimeout(200);
            const a = await trap();
            assert.ok(!a.trap, JSON.stringify(a));
        });
        await check('첫 화면과 상관없는 요소가 바뀌어도 아직 쌓지 않는다', async () => {
            await pg.evaluate(() => document.body.appendChild(document.createElement('p'))); await pg.waitForTimeout(100);
            const a = await trap();
            assert.ok(!a.trap, JSON.stringify(a));
        });
        await check('첫 화면이 사라지면(DOM 에서 떼어 냄) 그때 쌓는다 — 한 번만', async () => {
            const before = (await trap()).len;
            await pg.evaluate(() => document.getElementById('splash-screen').remove()); await pg.waitForTimeout(100);
            await pg.evaluate(() => document.body.appendChild(document.createElement('p'))); await pg.waitForTimeout(100);
            const a = await trap();
            assert.ok(a.trap && a.len === before + 1, JSON.stringify({ before, a }));
        });
        await check('그 뒤 뒤로가기는 가로챈다 — 쪽을 떠나지 않고 함정을 다시 쌓는다', async () => {
            await pg.evaluate(() => history.back()); await pg.waitForTimeout(300);
            const a = await trap();
            assert.ok(a.trap && pg.url() === base + '/with', JSON.stringify(a) + ' ' + pg.url());
        });
        await check('첫 화면이 없는 쪽에서는 종전처럼 바로 쌓는다', async () => {
            await pg.goto(base + '/without'); await pg.waitForTimeout(200);
            const a = await trap();
            assert.ok(a.trap, JSON.stringify(a));
        });
        await check('★코드가 쌓은 함정 위에, 사용자가 누르면 한 번 더 쌓는다(누름 없이 쌓은 기록을 브라우저가 건너뛰는 경우 대비) — 누를 때마다는 아니다', async () => {
            await pg.goto(base + '/without'); await pg.waitForTimeout(200);
            const a = await trap();                              // 코드가 쌓은 함정(누름 없음)
            await pg.mouse.click(5, 5); await pg.waitForTimeout(100);
            const b = await trap();
            await pg.mouse.click(5, 5); await pg.mouse.click(8, 8); await pg.waitForTimeout(100);
            const c = await trap();
            assert.ok(a.trap && b.trap && b.len === a.len + 1 && c.len === b.len, JSON.stringify({ a, b, c }));
        });
        await check('첫 화면이 떠 있는 동안에는 눌러도 쌓지 않는다', async () => {
            await pg.goto(base + '/with'); await pg.waitForTimeout(200);
            await pg.mouse.click(5, 5); await pg.waitForTimeout(100);
            const b = await trap();
            assert.ok(!b.trap, JSON.stringify(b));
        });
        await check('누른 뒤 팝업을 열고 뒤로 → 팝업이 닫히고 쪽에 남는다 → 다시 누르면 함정을 보강하되 기록은 늘지 않는다 → 다음 뒤로도 가로챈다', async () => {
            await pg.goto(base + '/without'); await pg.waitForTimeout(200);
            await pg.evaluate(() => localStorage.removeItem('seagnal_back_log'));
            await pg.mouse.click(5, 5); await pg.waitForTimeout(100);
            const top = (await trap()).len;
            await pg.evaluate(() => { window.__c = 0; window.PopupStack.push('t1', () => { window.__c++; }); });
            await pg.evaluate(() => history.back()); await pg.waitForTimeout(300);
            let r = await pg.evaluate(() => ({ c: window.__c, t: window.SeagnalBackLog.text() }));
            assert.strictEqual(r.c, 1, '팝업이 안 닫힘');
            assert.ok(/trap-push-tap/.test(r.t) && /popup-open/.test(r.t) && /popstate/.test(r.t) && /close-popup/.test(r.t), r.t);
            assert.ok((await trap()).trap && pg.url() === base + '/without', '쪽을 떠났거나 함정 없음');
            await pg.mouse.click(5, 5); await pg.waitForTimeout(100);
            assert.ok((await trap()).len <= top, '기록이 늘었다 ' + JSON.stringify(await trap()) + ' top=' + top);
            await pg.evaluate(() => { window.PopupStack.push('t2', () => { window.__c++; }); });
            await pg.evaluate(() => history.back()); await pg.waitForTimeout(300);
            r = await pg.evaluate(() => window.__c);
            assert.ok(r === 2 && pg.url() === base + '/without' && (await trap()).trap, 'c=' + r);
        });
        await check('기록은 최근 60줄만 남는다', async () => {
            const n = await pg.evaluate(() => { for (let i = 0; i < 80; i++) window.PopupStack.push('x' + i, () => {}); window.PopupStack.list().forEach((id) => window.PopupStack.remove(id)); return JSON.parse(localStorage.getItem('seagnal_back_log')).length; });
            assert.ok(n <= 60, String(n));
        });
    } catch (e) { console.error('❌ 시험 중 예외', e); fail++; }
    finally { if (browser) await browser.close(); if (server) server.close(); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
