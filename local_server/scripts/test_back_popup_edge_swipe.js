/**
 * ============================================================================
 * 파일명: local_server/scripts/test_back_popup_edge_swipe.js
 * 역할  : 해양종합정보 지도의 해역 특보 팝업을 연 채 휴대폰 뒤로가기를 했을 때, 팝업만 닫히고
 *         「한번 더 누르면 종료」가 뜨지 않는지 · 앱이 꺼지지 않는지를 실제 Chromium 으로 본다.
 * 사용자 2026-12-14: 「첫번째 이미지 상태에서 휴대폰 뒤로가기를 하면 배경에 한번더 누르면 꺼집니다가 나와서 그 상태에서
 *                    빠르게 다른 해역 특보정보를 보고 뒤로가기를 하면 앱 자체가 꺼지는문제 발생」
 * [원인] 안드로이드 '가장자리 밀어 뒤로가기'는 손가락 닿음(pointerdown)을 앱에 먼저 보냈다가 취소(pointercancel)한다.
 *        팝업이 '바깥 누름(pointerdown)'으로 닫히게 돼 있어 뒤로가기보다 먼저 닫혔고, 이어 온 뒤로가기는 닫을 팝업이 없어
 *        종료 토스트를 띄웠다. 2.5초 안에 같은 일이 한 번 더 나면 앱이 꺼졌다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상     : client/js/ocean-map/warnings/ocean_warn_active5.js (_bindOutsideClose · _omDecorate)
 *                    client/js/core/backbutton.js (PopupStack.push · handleBackPress)
 *  - 서버          : 자체 express(임의 포트) — 빈 쪽 + 위 두 파일 + 최소 대역(OceanWarnActive 네임스페이스)만 준다
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사.
 * [실행] NODE_PATH=/opt/node-tools/node_modules:/home/user/SEAGNAL/local_server/node_modules node local_server/scripts/test_back_popup_edge_swipe.js
 * ============================================================================
 */
'use strict';
const path = require('path'), assert = require('assert'), express = require('express'), { chromium } = require('playwright-core');
const root = path.join(__dirname, '../..');

let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn [연계] ← 아래 시나리오 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

// ocean_warn_active5.js 가 읽는 네임스페이스(1~4번 파일이 만드는 것)의 최소 대역 — 팝업 한 개를 띄우는 데 필요한 것만.
const STUB = `
window.OceanWarnActive = {
  _state: { activeMap: { '남해동부바깥먼바다': { allCurrents: [], allUpcomings: [] } }, active: true, box: null },
  _zoneCardState: function () { return { current: null, upcoming: [] }; },
  _zoneTrendOf: function () { return null; },
  _resolvePaletteKey: function () { return 'wind'; }
};`;

(async () => {
    let browser, server;
    try {
        const app = express();
        app.get('/', (req, res) => res.send('<!doctype html><html><body class="om-mode"><div id="ocean-map" style="width:400px;height:600px"></div>'
            + '<script>' + STUB + '</script><script src="/active5.js"></script><script src="/backbutton.js"></script></body></html>'));
        app.get('/active5.js', (req, res) => res.sendFile(path.join(root, 'client/js/ocean-map/warnings/ocean_warn_active5.js')));
        app.get('/backbutton.js', (req, res) => res.sendFile(path.join(root, 'client/js/core/backbutton.js')));
        server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
        const base = 'http://127.0.0.1:' + server.address().port;
        browser = await chromium.launch();
        let pg = null;

        /** 지금 화면 상태 — 팝업이 떠 있나 · 뒤로가기 목록 · 종료 토스트 · 뒤로가기 기록의 종료 줄 수 */
        const look = () => pg.evaluate(() => ({
            box: !!document.querySelector('.warn-active-box'),
            stack: window.PopupStack.list(),
            toast: !!document.getElementById('back-exit-toast'),
            exits: (window.SeagnalBackLog.text().match(/exit-back/g) || []).length
        }));
        const open = () => pg.evaluate(() => window.OceanWarnActive._showBox('남해동부바깥먼바다', [10, 10]));
        // 가장자리 밀어 뒤로가기: 닿음 → 취소 → 뒤로가기(웹에서는 popstate)
        const edgeBack = async () => {
            await pg.evaluate(() => {
                document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, pointerType: 'touch' }));
                document.body.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 7, pointerType: 'touch' }));
                history.back();
            });
            await pg.waitForTimeout(250);
        };
        // 사례마다 새 탭 — 앞 사례의 '종료'(쪽 나가기)·기록이 다음 사례에 남지 않게
        const fresh = async () => {
            if (pg) await pg.close();
            pg = await browser.newPage();
            await pg.goto(base + '/'); await pg.waitForTimeout(200);
            await pg.evaluate(() => window.SeagnalBackLog.clear());
        };

        await check('팝업을 열면 뒤로가기 목록에 올라간다', async () => {
            await fresh(); await open();
            const a = await look();
            assert.ok(a.box && a.stack.indexOf('warn-om-pop') >= 0, JSON.stringify(a));
        });
        await check('★가장자리 밀어 뒤로가기(닿음→취소→뒤로) → 팝업만 닫히고 종료 토스트는 뜨지 않는다', async () => {
            await fresh(); await open(); await edgeBack();
            const a = await look();
            assert.ok(!a.box && a.stack.length === 0 && !a.toast && a.exits === 0, JSON.stringify(a));
        });
        await check('★사용자 재현 순서: 팝업→뒤로 → 곧바로 다른 팝업→뒤로 → 앱이 꺼지지 않고 팝업만 닫힌다', async () => {
            await fresh(); await open(); await edgeBack();
            await open(); await edgeBack();
            const a = await look();
            assert.ok(!a.box && !a.toast && a.exits === 0, JSON.stringify(a));
        });
        await check('팝업이 없을 때 뒤로가기는 종전처럼 토스트 → 한 번 더 누르면 종료', async () => {
            await fresh(); await edgeBack();
            const a = await look();
            await edgeBack();
            const b = await look();
            assert.ok(a.toast && a.exits === 0 && b.exits >= 1, JSON.stringify({ a, b }));   // 새 탭엔 나갈 앞 쪽이 없어 종료(뒤로)가 되풀이돼 여러 줄 찍힌다
        });
        await check('팝업 바깥을 눌렀다 떼면(탭) 종전처럼 팝업이 닫힌다', async () => {
            await fresh(); await open();
            await pg.mouse.click(390, 590); await pg.waitForTimeout(100);
            const a = await look();
            assert.ok(!a.box && a.stack.length === 0, JSON.stringify(a));
        });
        await check('팝업 안을 누르면 닫히지 않는다', async () => {
            await fresh(); await open();
            await pg.evaluate(() => {
                const t = document.querySelector('.warn-active-box-title');
                ['pointerdown', 'pointerup'].forEach((k) => t.dispatchEvent(new PointerEvent(k, { bubbles: true })));
            });
            const a = await look();
            assert.ok(a.box && a.stack.indexOf('warn-om-pop') >= 0, JSON.stringify(a));
        });
        await check('★종료 토스트가 뜬 뒤 팝업이 새로 열리면 종료 대기가 풀린다 — 그 팝업이 다른 길로 닫혀도 다음 뒤로가기는 다시 토스트', async () => {
            await fresh(); await edgeBack();                       // 토스트(종료 대기 시작)
            await open();
            await pg.evaluate(() => window.OceanWarnActive._hideBox());   // X 단추 등 뒤로가기 아닌 길로 닫힘
            // 다른 길로 닫힌 직후 1.5초 안의 뒤로가기 한 번은 backbutton.js 가 삼킨다(JUST_CLOSED_MS) — 그 뒤, 첫 토스트에서 2.5초 안에 누른다
            await pg.waitForTimeout(1600);
            await edgeBack();
            const a = await look();
            assert.ok(a.toast && a.exits === 0, JSON.stringify(a));
        });
    } catch (e) {
        console.error('❌ 시험 준비 실패', e && e.message); fail++;
    } finally {
        if (browser) await browser.close();
        if (server) server.close();
        console.log('\n' + pass + ' PASS / ' + fail + ' FAIL');
        process.exit(fail ? 1 : 0);
    }
})();
