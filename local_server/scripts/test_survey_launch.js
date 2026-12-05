/**
 * ============================================================================
 * 파일명: local_server/scripts/test_survey_launch.js
 * 역할  : 설문 팝업은 이 기기에서 앱을 3번째 이상 켰을 때만 뜬다(2026-12-05)를 실제 Chromium 으로 index2.html 을 띄워 본다.
 *         사용자 「이 설문조사는 앱 방문이 3번째 이상인 경우에만 표출될 수 있도록 해줘. 지금 표출되는 사람들에 대해서도 그렇게 해주고(이미 설문 완료한 사람 제외)」.
 *         ① 1·2번째 실행에는 안 뜬다(설문 서버에 묻지도 않는다) · 같은 실행 중 새로고침은 횟수를 올리지 않는다
 *         ② 3번째 실행에 뜬다 · 4번째에도(「나중에」를 누르면 종전처럼 다음에 다시 뜬다)
 *         ③ 이미 설문을 끝낸 기기는 3번째 이상이어도 안 뜬다
 *         ④ 1·2번째 실행에도 공지 확인(checkNoticeStatus)은 종전처럼 불린다
 *         「실행 한 번」= 새 탭(sessionStorage 가 새로 시작) — 앱을 닫았다 켜면 WebView 의 sessionStorage 가 비는 것과 같다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상     : client/js/engagement/survey_user.js(countLaunch·initSurveyCheck)
 *  - 서버          : 자체 express(임의 포트) — /api/surveys/active 는 시험 설문 하나(요청 수를 센다), 그 밖의 /api 는 404, 127.0.0.1 밖 요청은 끊는다.
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사.
 * [실행] NODE_PATH=/opt/node-tools/node_modules:/home/user/SEAGNAL/local_server/node_modules node local_server/scripts/test_survey_launch.js
 * ============================================================================
 */
'use strict';
const path = require('path'), assert = require('assert'), express = require('express'), { chromium } = require('playwright-core');
const root = path.join(__dirname, '../..');
const SURVEY = { id: 1764900000000, title: 'SEA:GNAL 앱 설치 경로 조사', description: '시험', questions: [{ id: 'q1', type: 'single', text: '어디서?', options: ['가', '나'] }] };

let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn [연계] ← 아래 시나리오 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    let browser, server;
    try {
        let asked = 0;
        const app = express();
        app.get('/api/surveys/active', (req, res) => { asked++; res.json([SURVEY]); });
        app.get('/', (req, res) => res.sendFile(path.join(root, 'client/index2.html')));
        app.use(express.static(path.join(root, 'client')));
        app.use('/api', (req, res) => res.status(404).json({ ok: false }));
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        browser = await chromium.launch({ ...((process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE) ? { executablePath: process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE } : {}), headless: true, args: ['--no-sandbox'] });

        /** 한 기기(같은 localStorage). launch() 가 앱 실행 한 번 = 새 탭. */
        const device = async (pre) => {
            const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, timezoneId: 'Asia/Seoul' });
            await ctx.route('**/*', (r) => r.request().url().startsWith(base) ? r.continue() : r.abort());
            if (pre) await ctx.addInitScript((k) => { try { localStorage.setItem(k, 'true'); } catch (e) { /* 저장소 없음 */ } }, pre);
            let page = null;
            /** 앱을 한 번 켠다(앞 탭은 닫는다). @returns {{popup:boolean, asked:number, count:string, notice:number}} */
            const launch = async (reloadOnly) => {
                const a0 = asked;
                if (reloadOnly) await page.reload(); else { if (page) await page.close(); page = await ctx.newPage(); await page.goto(base + '/'); }
                await page.waitForFunction(() => typeof window.switchMainTab === 'function');
                await page.evaluate(() => { window.__noticeCalls = 0; const o = window.checkNoticeStatus; window.checkNoticeStatus = function () { window.__noticeCalls++; if (typeof o === 'function') try { return o.apply(this, arguments); } catch (e) { /* 시험 서버엔 공지가 없다 */ } }; });
                await page.waitForTimeout(4500);   // survey_user.js 는 3초 뒤에 본다
                return page.evaluate((a) => ({ popup: !!document.getElementById('survey-user-popup'), asked: a, count: localStorage.getItem('seagnal_launch_count'), notice: window.__noticeCalls }), asked - a0);
            };
            return { launch, close: () => ctx.close() };
        };

        const d = await device();
        await check('① 1번째 실행 — 안 뜬다 · 설문 서버에 묻지 않는다 · 공지 확인은 불린다', async () => {
            const r = await d.launch();
            assert.deepStrictEqual(r, { popup: false, asked: 0, count: '1', notice: 1 });
        });
        await check('① 같은 실행 중 새로고침 — 횟수 그대로(1) · 안 뜬다', async () => {
            const r = await d.launch(true);
            assert.deepStrictEqual([r.popup, r.count], [false, '1']);
        });
        await check('① 2번째 실행 — 안 뜬다', async () => {
            const r = await d.launch();
            assert.deepStrictEqual([r.popup, r.asked, r.count], [false, 0, '2']);
        });
        await check('② 3번째 실행 — 뜬다', async () => {
            const r = await d.launch();
            assert.deepStrictEqual([r.popup, r.asked, r.count], [true, 1, '3']);
        });
        await check('② 4번째 실행(「나중에」 뒤) — 다시 뜬다', async () => {
            const r = await d.launch();
            assert.deepStrictEqual([r.popup, r.count], [true, '4']);
        });
        await d.close();

        const done = await device('seagnal_survey_done_' + SURVEY.id);
        await check('③ 설문을 끝낸 기기 — 3번째 실행에도 안 뜬다', async () => {
            await done.launch(); await done.launch();
            const r = await done.launch();
            assert.deepStrictEqual([r.popup, r.count], [false, '3']);
        });
        await done.close();
    } catch (e) {
        console.error('❌ 시험 준비 실패', e && e.message); fail++;
    } finally {
        if (browser) await browser.close();
        if (server) server.close();
        console.log('\n' + pass + ' PASS / ' + fail + ' FAIL');
        process.exit(fail ? 1 : 0);
    }
})();
