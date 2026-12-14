/**
 * ============================================================================
 * 파일명: local_server/scripts/test_ocean_click_pin.js
 * 역할  : 해양종합정보 지도를 눌렀을 때 꽂히는 빨간 핀이 '화면 요소'가 아니라 지도 그림(canvas) 안에 그려지는지,
 *         지도를 움직이거나 다른 곳을 누르면 옛 자리에 남지 않는지를 실제 Chromium 으로 본다.
 * 사용자 2026-12-14(아이폰): 「핀이 꼽힌데는 잔상이 모두 남고있음」「핀포인트가 문제같은데 ?」「아이폰에서만 발생하는 문제임.」
 * [왜] 종전 핀은 ol.Overlay(화면 요소) + CSS filter: drop-shadow 였다. 사파리 계열에는 그 그림자를 단 요소가 움직일 때
 *      옛 자리가 지워지지 않는 알려진 결함이 있다. 지도 그림 안에 그리면 핀은 지도와 한 장이라 따로 남을 수 없다.
 *      ⚠이 검사는 Chromium 이다 — 아이폰에서 잔상이 실제로 사라지는지는 보지 못한다. '화면 요소로 되돌아가지 않게' 막는 검사다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상     : client/js/ocean-map/map/ocean_map.js (oceanDropClickPin · oceanClearClickPin · _makeClickPinImage · _drawClickPin)
 *                    client/index2.html (.ocean-click-pin 모양이 다시 생기지 않았는지)
 *  - 서버          : 자체 express(임의 포트) — 빈 쪽 + OpenLayers + ocean_map.js 만 준다(지도는 검사가 따로 만든다)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사.
 * [실행] NODE_PATH=/opt/node-tools/node_modules:/home/user/SEAGNAL/local_server/node_modules node local_server/scripts/test_ocean_click_pin.js
 * ============================================================================
 */
'use strict';
const path = require('path'), fs = require('fs'), assert = require('assert'), express = require('express'), { chromium } = require('playwright-core');
const root = path.join(__dirname, '../..');

let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn [연계] ← 아래 시나리오 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    let browser, server;
    try {
        const app = express();
        app.get('/', (req, res) => res.send('<!doctype html><html><body style="margin:0"><div id="m" style="width:400px;height:600px"></div>'
            + '<script src="/ol.js"></script><script src="/ocean_map.js"></script></body></html>'));
        app.get('/ol.js', (req, res) => res.sendFile(path.join(root, 'client/assets/vendor/ol/ol.js')));
        app.get('/ocean_map.js', (req, res) => res.sendFile(path.join(root, 'client/js/ocean-map/map/ocean_map.js')));
        server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
        browser = await chromium.launch();
        // 아이폰과 같은 3배 화면 — 핀 그림이 배율에 맞게 그려지는지도 함께 본다
        const pg = await (await browser.newContext({ viewport: { width: 400, height: 600 }, deviceScaleFactor: 3 })).newPage();
        const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
        await pg.goto('http://127.0.0.1:' + server.address().port + '/');
        await pg.evaluate(() => {
            // 검사용 지도 — 배경 없이, 중심 [0,0] · 1px = 100m
            window.tm = new ol.Map({ target: 'm', layers: [], controls: [], view: new ol.View({ center: [0, 0], resolution: 100 }) });
        });

        /** 지도 그림에서 핀 색(#e23b3b) 점들의 묶음 — 개수·가운데 x·맨 아래 y·폭·높이(CSS px). 없으면 {n:0} */
        const pins = () => pg.evaluate(() => {
            window.tm.renderSync();
            const cv = document.querySelector('#m canvas');
            if (!cv) return { n: 0 };
            const k = cv.width / 400, d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
            let n = 0, sx = 0, x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
            for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
                const i = (y * cv.width + x) * 4;
                if (d[i + 3] > 250 && Math.abs(d[i] - 226) < 6 && Math.abs(d[i + 1] - 59) < 6 && Math.abs(d[i + 2] - 59) < 6) {
                    n++; sx += x; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
                }
            }
            return n ? { n: n, cx: Math.round(sx / n / k), tipY: Math.round(y1 / k), w: Math.round((x1 - x0) / k), h: Math.round((y1 - y0) / k) } : { n: 0 };
        });
        /** 지도 위에 얹힌 화면 요소 수(핀이 화면 요소로 되돌아갔는지) */
        const dom = () => pg.evaluate(() => ({
            pin: document.querySelectorAll('.ocean-click-pin').length,
            overlays: document.querySelectorAll('.ol-overlay-container').length
        }));
        const drop = (px) => pg.evaluate((px) => window.oceanDropClickPin(window.tm, window.tm.getCoordinateFromPixel(px)), px);

        let first = null;
        await check('★핀을 꽂으면 지도 그림 안에 그려진다 — 화면 요소(.ocean-click-pin · ol.Overlay)는 생기지 않는다', async () => {
            const before = await pins();
            await drop([100, 200]);
            first = await pins();
            const d = await dom();
            assert.ok(before.n === 0 && first.n > 0 && d.pin === 0 && d.overlays === 0, JSON.stringify({ before, first, d }));
        });
        await check('핀의 뾰족한 끝이 누른 지점(1px 아래)에 온다 · 크기는 종전(높이 1.7rem ≈ 27px, 폭 ≈ 20px)과 같다', async () => {
            assert.ok(Math.abs(first.cx - 100) <= 1 && Math.abs(first.tipY - 201) <= 1 && Math.abs(first.h - 27) <= 2 && Math.abs(first.w - 20) <= 2, JSON.stringify(first));
        });
        await check('★지도를 움직이면 핀이 같이 움직이고 옛 자리에 남지 않는다(핀 묶음이 그대로 하나)', async () => {
            await pg.evaluate(() => window.tm.getView().setCenter([-5000, 3000]));   // 지도 내용이 오른쪽 50px · 아래 30px
            const a = await pins();
            assert.ok(a.n === first.n && Math.abs(a.cx - 150) <= 1 && Math.abs(a.tipY - 231) <= 1 && a.w === first.w && a.h === first.h, JSON.stringify({ first, a }));
        });
        await check('★다른 곳을 누르면 핀이 옮겨 가고 옛 핀은 지워진다', async () => {
            await drop([300, 450]);
            const a = await pins();
            assert.ok(a.n === first.n && Math.abs(a.cx - 300) <= 1 && Math.abs(a.tipY - 451) <= 1 && a.w === first.w && a.h === first.h, JSON.stringify({ first, a }));
        });
        await check('핀은 누름 판정에 걸리지 않는다(핀 위를 눌러도 그 아래 것이 눌린다)', async () => {
            const hit = await pg.evaluate(() => { let n = 0; window.tm.forEachFeatureAtPixel([300, 440], () => { n++; }); return n; });
            assert.strictEqual(hit, 0);
        });
        await check('핀 지우기(oceanClearClickPin) → 지도 그림에서 사라진다 · 다시 꽂으면 다시 그려진다', async () => {
            await pg.evaluate(() => window.oceanClearClickPin());
            const a = await pins();
            await drop([200, 300]);
            const b = await pins();
            assert.ok(a.n === 0 && b.n === first.n && Math.abs(b.cx - 200) <= 1, JSON.stringify({ a, b }));
        });
        await check('화면 모양(index2.html)에 .ocean-click-pin 규칙·drop-shadow 핀이 다시 생기지 않았다 · 쪽 오류 없음', async () => {
            const html = fs.readFileSync(path.join(root, 'client/index2.html'), 'utf8');
            assert.ok(!/\.ocean-click-pin\s*\{/.test(html), '.ocean-click-pin 규칙이 있다');
            assert.deepStrictEqual(errs, []);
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
