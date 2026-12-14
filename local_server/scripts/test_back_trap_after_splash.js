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
        // ── 아이폰 홈 화면 앱(navigator.standalone) — '뒤로 갈 기록'을 아예 만들지 않는다(2026-12-14) ──
        // 사용자 2026-12-14 「누른 이후에 버벗서리면서 느려지고 스와이프로 끈경우 느려지는데 x를 눌러서 끄면 정상이야. 그 다음 다른 해역 눌렀을때
        // 버벅이기 시작해」. 기록이 한 칸이라도 생기면 아이폰이 가장자리 밀기를 받고 그 뒤 지도가 버벅였다 — 그래서 여기서는 어떤 경우에도
        // 기록 길이·상태가 그대로인지 본다(버벅임 자체는 아이폰에서만 볼 수 있다).
        const ctxS = await browser.newContext();
        await ctxS.addInitScript(() => {
            Object.defineProperty(Navigator.prototype, 'standalone', { configurable: true, get() { return true; } });
            window.__pops = 0; window.addEventListener('popstate', () => { window.__pops++; });
        });
        const ps = await ctxS.newPage();
        const st = () => ps.evaluate(() => ({ state: history.state, len: history.length, stack: window.PopupStack.list().join(','), c: window.__c || 0, pops: window.__pops, toast: !!document.getElementById('back-exit-toast') }));
        const open = (id) => ps.evaluate((id) => { window.__c = window.__c || 0; window.PopupStack.push(id, () => { window.__c++; window.PopupStack.remove(id); }); }, id);
        const startS = async (path) => { await ps.goto(base + (path || '/without')); await ps.waitForTimeout(200); await ps.evaluate(() => { window.__c = 0; }); };
        const same = (a, b) => b.state === null && b.len === a.len && b.pops === 0;
        await check('홈 화면 앱: 켜진 뒤 눌러도·스크롤해도 기록을 쌓지 않는다(밀어서 뒤로 갈 곳이 없다)', async () => {
            await startS();
            const a = await st();
            await ps.mouse.click(5, 5); await ps.evaluate(() => document.dispatchEvent(new Event('scroll'))); await ps.waitForTimeout(1200);
            const b = await st();
            assert.ok(a.state === null && same(a, b), JSON.stringify({ a, b }));
        });
        await check('홈 화면 앱: 팝업이 열려도 기록을 쌓지 않는다', async () => {
            await startS();
            const a = await st();
            await open('s1'); await ps.waitForTimeout(300);
            const b = await st();
            assert.ok(same(a, b) && b.stack === 's1', JSON.stringify({ a, b }));
        });
        await check('홈 화면 앱: 팝업을 ✕·바깥 누름으로 닫아도 기록을 건드리지 않는다(스스로 뒤로 가지 않는다)', async () => {
            const a = await st();
            await ps.evaluate(() => window.PopupStack.remove('s1')); await ps.waitForTimeout(1200);
            const b = await st();
            assert.ok(same(a, b) && b.stack === '' && ps.url() === base + '/without', JSON.stringify({ a, b }));
        });
        await check('홈 화면 앱: 팝업을 누르고 열고 닫기를 다섯 번 되풀이해도 기록 길이가 그대로다', async () => {
            await startS();
            const a = await st();
            for (let k = 0; k < 5; k++) {
                await ps.mouse.click(5, 5); await open('r' + k); await ps.waitForTimeout(60);
                await ps.evaluate((k) => window.PopupStack.remove('r' + k), k); await ps.waitForTimeout(60);
            }
            await ps.waitForTimeout(1200);
            const b = await st();
            assert.ok(same(a, b) && b.stack === '', JSON.stringify({ a, b }));
        });
        await check('홈 화면 앱: 겹친 팝업·맨 위 닫기(popLast)·잠시 빼 두기(detach)도 기록과 무관하게 종전대로 움직인다', async () => {
            await startS(); await open('a'); await open('b');
            const a = await st();
            const r = await ps.evaluate(() => { const ok = window.PopupStack.popLast(); const d = window.PopupStack.detach('a'); return { ok, d: d && d.id, left: window.PopupStack.list().join(',') }; });
            await ps.waitForTimeout(300);
            const b = await st();
            assert.ok(r.ok === true && r.d === 'a' && r.left === '' && b.c === 1 && b.len === a.len && b.state === null && b.pops === 0, JSON.stringify({ r, a, b }));
        });
        await check('홈 화면 앱: 첫 화면이 있다가 사라져도 쌓지 않는다', async () => {
            await startS('/with');
            const a = await st();
            await ps.evaluate(() => document.getElementById('splash-screen').remove()); await ps.waitForTimeout(200);
            await ps.mouse.click(5, 5); await open('m1'); await ps.waitForTimeout(300);
            const b = await st();
            assert.ok(same(a, b), JSON.stringify({ a, b }));
        });
        await check('홈 화면 앱이 아니면(사파리 탭·다른 브라우저) 종전 함정 방식 그대로 — 팝업이 열려도 더 쌓지 않는다', async () => {
            await pg.goto(base + '/without'); await pg.waitForTimeout(200);
            await pg.mouse.click(5, 5); await pg.waitForTimeout(100);
            const a = await trap();
            await pg.evaluate(() => { window.PopupStack.push('n1', () => {}); window.PopupStack.remove('n1'); }); await pg.waitForTimeout(300);
            const b = await trap();
            assert.ok(a.trap && b.trap && b.len === a.len, JSON.stringify({ a, b }));
        });
        await ctxS.close();
        // ── 「한번 더 누르면 종료됩니다」는 아이폰·아이패드에서 띄우지 않는다(사용자 2026-12-14 「안드로이드에서만 나와야 하는데」) ──
        const toastAfterBack = async (ua, touch) => {
            const c = await browser.newContext({ userAgent: ua });
            if (touch) await c.addInitScript((n) => { Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { configurable: true, get() { return n; } }); }, touch);
            const p = await c.newPage();
            await p.goto(base + '/without'); await p.waitForTimeout(200);
            await p.mouse.click(5, 5); await p.waitForTimeout(100);
            await p.evaluate(() => { window.__c = 0; window.PopupStack.push('a1', () => { window.__c++; }); });
            await p.evaluate(() => history.back()); await p.waitForTimeout(300);
            const closed = await p.evaluate(() => window.__c);
            await p.evaluate(() => history.back()); await p.waitForTimeout(300);
            const r = { closed, toast: await p.evaluate(() => !!document.getElementById('back-exit-toast')), trap: await p.evaluate(() => !!(history.state && history.state.seagnalTrap)), here: p.url() === base + '/without' };
            await c.close();
            return r;
        };
        const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
        const UA_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
        const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S911N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
        await check('아이폰: 팝업은 뒤로가기로 닫히고, 닫을 팝업이 없을 때 뒤로가기는 종료 안내 없이 쪽에 남는다', async () => {
            const r = await toastAfterBack(UA_IPHONE);
            assert.ok(r.closed === 1 && !r.toast && r.trap && r.here, JSON.stringify(r));
        });
        await check('아이패드(맥이라고 알리는 터치 기기): 종료 안내 없음', async () => {
            const r = await toastAfterBack(UA_MAC, 5);
            assert.ok(r.closed === 1 && !r.toast && r.trap && r.here, JSON.stringify(r));
        });
        await check('안드로이드 브라우저·맥 사파리(터치 없음): 종전대로 종료 안내가 뜬다', async () => {
            const a = await toastAfterBack(UA_ANDROID), m = await toastAfterBack(UA_MAC);
            assert.ok(a.closed === 1 && a.toast && m.closed === 1 && m.toast, JSON.stringify({ a, m }));
        });
        // ── 가장자리 밀기 뒤로가기: 손이 닿을 때 팝업이 「바깥 누름」으로 먼저 닫혀도 앱을 끄지 않는다(사용자 2026-12-14 안드로이드 영상) ──
        const hasToast = () => pg.evaluate(() => !!document.getElementById('back-exit-toast'));
        const fresh = async () => { await pg.goto(base + '/without'); await pg.waitForTimeout(200); await pg.mouse.click(5, 5); await pg.waitForTimeout(100); };
        await check('팝업이 다른 길(바깥 누름)로 닫힌 직후의 뒤로가기는 종료 안내를 띄우지 않는다 — 한 번만', async () => {
            await fresh();
            await pg.evaluate(() => { window.PopupStack.push('o1', () => {}); window.PopupStack.remove('o1'); history.back(); }); await pg.waitForTimeout(300);
            const a = await hasToast();
            await pg.evaluate(() => history.back()); await pg.waitForTimeout(300);
            assert.ok(!a && await hasToast() && pg.url() === base + '/without', 'first=' + a);
        });
        await check('★영상 순서: 종료 안내가 떠 있는 동안 새 팝업이 바깥 누름으로 닫히고 뒤로가기가 와도 쪽을 떠나지 않는다', async () => {
            await fresh();
            await pg.evaluate(() => history.back()); await pg.waitForTimeout(300);            // 종료 안내(2초)
            assert.ok(await hasToast(), '종료 안내가 안 떴다');
            await pg.evaluate(() => { window.PopupStack.push('o2', () => {}); window.PopupStack.remove('o2'); history.back(); }); await pg.waitForTimeout(400);
            assert.ok(pg.url() === base + '/without' && (await trap()).trap, pg.url());
        });
        await check('닫힌 지 1.5초가 지난 뒤의 뒤로가기는 종전대로 종료 안내', async () => {
            await fresh();
            await pg.evaluate(() => { window.PopupStack.push('o3', () => {}); window.PopupStack.remove('o3'); }); await pg.waitForTimeout(1700);
            await pg.evaluate(() => history.back()); await pg.waitForTimeout(300);
            assert.ok(await hasToast());
        });
        await check('뒤로가기로 닫은 팝업은 세지 않는다 — 곧바로 한 번 더 뒤로 가면 종료 안내', async () => {
            await fresh();
            await pg.evaluate(() => { window.PopupStack.push('o4', () => { window.PopupStack.remove('o4'); }); history.back(); }); await pg.waitForTimeout(300);
            const a = await hasToast();
            await pg.evaluate(() => history.back()); await pg.waitForTimeout(300);
            assert.ok(!a && await hasToast(), 'first=' + a);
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
