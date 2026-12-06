'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/test_push_history_tabs_ui.js
 * 역할  : 관리자 「발송 이력」의 분류 칸을 실제 화면(Chromium)으로 본다 — 「격상 가능성」 칸이 있고, 누르면 격상 가능성 안내 푸시
 *         (새 안내 · 시점 변경)만 보이며, 다른 칸(격상/격하 · 시각변경 · 전체)은 종전 그대로다.
 * 사용자 2026-12-06: 「관리자 푸시 이력에 「격상 가능성」 전용 탭이 없어 「전체」 탭에서만 보입니다 - 이건 만들어줘」
 *   고치기 전 화면 코드로는 「종전:」 문항이 실패한다(칸이 없었다).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상 : client/js/push/alert_push.js(renderHistoryTab · updateHistoryFilter)
 *  - 서버 API  : GET /api/push-history · /api/push-subscriber-stats (둘 다 가짜)
 *  - 이력의 tab 값을 정하는 곳 : local_server/routes/push.js(발송 기록 저장 — 묶음 푸시는 templateId 그대로)
 *  - 실행      : node scripts/test_push_history_tabs_ui.js   (scripts/refactor/verify_all.sh SUITES 에 등록)
 * [로드 순서] 없음(시험)
 * ============================================================================
 */
const path = require('path'), assert = require('assert'), express = require('express'), { chromium } = require('playwright');
const root = path.join(__dirname, '..', '..');
const H = (id, tab, title, type) => ({ id, time: '26.12.06 10:00', title, content: 'ㅇ시험해역', target: '시험해역', count: 3, status: 'sent', type: type || 'auto', tab });
const HISTORY = [
    H(1, 'escalation', '🔺 풍랑경보 격상 가능성'),
    H(2, 'escalation_change', '🔺 풍랑경보 격상 가능성 (시점 변경)'),
    H(3, 'level', '⬆️ 풍랑경보 격상 발표'),
    H(4, 'time_ef_change', '🕐 풍랑주의보 발효시각 변경'),
    H(5, 'publish', '🚨 풍랑주의보 발표'),
    H(6, 'release', '✅ 풍랑주의보 해제'),
    H(7, 'custom', '직접 보낸 알림', 'manual'),
    H(8, 'escalation', '🔺 태풍특보 격상 가능성', 'manual'),
];
let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    let browser, server;
    try {
        const app = express();
        app.get('/api/push-history', (q, r) => r.json(HISTORY));
        app.get('/api/push-subscriber-stats', (q, r) => r.json({ zoneCounts: { 시험해역: 3 } }));
        app.get('/', (q, r) => r.sendFile(path.join(root, 'client/index2.html')));
        app.use(express.static(path.join(root, 'client')));
        app.use('/api', (q, r) => r.status(404).json({ ok: false }));
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        browser = await chromium.launch({ ...((process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE) ? { executablePath: process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE } : {}), args: ['--no-sandbox'] });
        const page = await (await browser.newContext({ viewport: { width: 412, height: 915 }, timezoneId: 'Asia/Seoul' })).newPage();
        await page.route('**/*', (r) => r.request().url().startsWith(base) ? r.continue() : r.abort());
        await page.goto(base + '/');
        await page.waitForFunction(() => typeof window.renderHistoryTab === 'function' && typeof window.updateHistoryFilter === 'function', null, { timeout: 30000 });
        // 이력 칸을 그릴 자리(관리자 모달 안쪽과 같은 id) — 모달을 열지 않고 그 함수만 부른다
        await page.evaluate(async () => {
            let box = document.getElementById('alert-admin-inner-content');
            if (!box) { box = document.createElement('div'); box.id = 'alert-admin-inner-content'; document.body.appendChild(box); }
            await window.renderHistoryTab(box);
        });
        /** 지금 그려진 분류 칸 이름들 */
        const cats = () => page.evaluate(() => Array.from(document.querySelectorAll('#alert-admin-inner-content button[onclick*="updateHistoryFilter(\'cat\'"]')).map((b) => b.textContent.trim()));
        /** 분류(·자동/수동)를 고르고 보이는 이력의 번호들을 돌려준다 */
        const pick = (cat, type) => page.evaluate(async ([c, t]) => {
            window.updateHistoryFilter('type', t || 'all'); window.updateHistoryFilter('cat', c);
            await new Promise((r) => setTimeout(r, 50));
            return Array.from(document.querySelectorAll('#alert-admin-inner-content .hist-item-check')).map((x) => +x.dataset.id).sort((a, b) => a - b);
        }, [cat, type]);

        await check('분류 칸에 「격상 가능성」이 있다(종전: 없어서 「전체」에서만 보였다)', async () => { const c = await cats(); assert.ok(c.includes('격상 가능성'), JSON.stringify(c)); });
        await check('종전 분류 칸 9개는 이름·순서 그대로이고 「격상 가능성」은 「격상/격하」 바로 뒤다', async () => {
            assert.deepStrictEqual(await cats(), ['전체', '발표', '발효', '시각변경', '해제', '격상/격하', '격상 가능성', '직접 발송', '태풍 발생/소멸', '위치기반']);
        });
        await check('「격상 가능성」을 누르면 새 안내와 시점 변경 안내만 보인다(종전: 그런 분류가 없어 0건)', async () => assert.deepStrictEqual(await pick('escalation'), [1, 2, 8]));
        await check('「격상 가능성」 + 자동만 = 자동으로 나간 것만 · 수동만 = 수동만', async () => {
            assert.deepStrictEqual(await pick('escalation', 'auto'), [1, 2]); assert.deepStrictEqual(await pick('escalation', 'manual'), [8]);
        });
        await check('「격상/격하」에는 격상 가능성 안내가 섞이지 않는다(종전 그대로)', async () => assert.deepStrictEqual(await pick('level'), [3]));
        await check('「시각변경」은 종전 그대로 — 격상 가능성의 시점 변경이 여기로 가지 않는다', async () => assert.deepStrictEqual(await pick('change-time'), [4]));
        await check('「발표」「해제」「직접 발송」은 종전 그대로', async () => {
            assert.deepStrictEqual(await pick('publish'), [5]); assert.deepStrictEqual(await pick('release'), [6]); assert.deepStrictEqual(await pick('custom'), [7]);
        });
        await check('「전체」에는 전부 보인다(격상 가능성 포함 — 종전 그대로)', async () => assert.deepStrictEqual(await pick('all'), [1, 2, 3, 4, 5, 6, 7, 8]));
    } catch (e) { console.error('❌ 시험 준비 실패:', e && e.message); fail++; }
    finally { if (browser) await browser.close(); if (server) server.close(); }
    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
