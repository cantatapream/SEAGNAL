/**
 * test_stats_day_card_ui.js — 관리자 「방문자 통계」 일별 보기의 「일자별 상세」 카드·날짜 휠 피커를 휴대폰 크기 브라우저로 눌러 본다.
 *
 * [왜 있나] 2026-12-20 사용자 요청: 상세 표의 「특보 이벤트」 칸이 특보 많은 날 세로로 길어져 스크롤이
 *   번거롭다 → 일별 보기에서는 표 대신 날짜 칩 + 하루 카드, 「날짜 선택」 버튼을 누르면 날짜마다 특보 건수가
 *   붙은 휠 피커, 차트 말풍선은 한 줄로. 시간별·월별 표는 그대로 둔다(회귀 없어야 한다).
 *
 * [무엇을 보나]
 *   ① 일별: 표는 숨고 카드가 보인다 · 처음 고른 날짜 = 기간의 마지막 날
 *   ② 날짜 칩을 누르면 그 날로 — 13건인 날은 5건만 + 「8건 더 보기」, 누르면 13건, 시간 오름차순
 *   ③ 종류 칩: 건수 합 = 전체, 누르면 그 종류만
 *   ④ ‹ › 와 「특보 있는 날만」: 특보 없는 날을 건너뛴다
 *   ⑤ 휠 피커: 날짜마다 특보 건수 · 굴려서 「이 날짜 보기」 → 카드가 그 날로 · 취소·바깥 누름은 그대로 · 뒤로가기(PopupStack)로 닫힘
 *   ⑥ 차트: 점을 누르면 그 날로 · 말풍선은 한 줄(「방문자 수: N · 특보 M건」), 목록 없음
 *   ⑦ 시간별·월별: 종전 표가 보이고 카드·날짜 선택 줄은 숨는다 · 시간별 말풍선에 깨진 글자(반쪽 이모지)가 없다
 *   ⑧ 서버에서 온 제목·해역은 글자로만 들어간다(태그가 실행되지 않는다)
 *   ⑪ (독립 검토 2026-12-20) 「특보 있는 날만」인데 특보 없는 날이 골라지면(차트·기간 바꿈) 체크가 풀린다 · 줄을 누르고 곧바로
 *      「이 날짜 보기」를 눌러도 누른 날로 · 고른 칩이 띠 가운데(바깥에 자리 잡힌 틀이 있어도)
 *   ⑨ stripAlertEmoji: 이모지만 지우고 화살표(→) 같은 글자는 남긴다
 *
 * [기준일] 2026-11-20 ~ 2026-12-19 를 날짜칸에 넣고 고정한다(시각 의존 없음 — 결정로그 「시각 의존 테스트 금지」).
 * [실행] node local_server/scripts/test_stats_day_card_ui.js   (서버 필요 없음 — 자체 미니 서버)
 * [연계] ← scripts/refactor/verify_all.sh SUITES
 *        → client/js/admin/admin_collect.js(renderUnifiedStatsContent · processStatsAndRender · renderVisitorChart ·
 *          renderStatsDayCard · openStatsDatePicker · stripAlertEmoji)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '../..');

let pass = 0, fail = 0;
async function check(name, fn) {
    try { await fn(); pass++; console.log('  ✅ ' + name); }
    catch (e) { fail++; console.log('  ❌ ' + name + ' — ' + (e && e.message)); }
}
function assert(c, m) { if (!c) throw new Error(m || '조건 불만족'); }

// ── 가짜 자료 ─────────────────────────────────────────────────────────────
// 방문: 2026-11-20 ~ 2026-12-19. 특보: 12-19 에 13건(시간 뒤섞어 넣음 — 화면은 오름차순이어야), 12-15 에 2건, 12-17 에 1건.
const VISITS = {};
for (let i = 0; i < 30; i++) {
    const d = new Date(Date.UTC(2026, 10, 20 + i));
    const k = d.toISOString().slice(0, 10);
    VISITS[k] = { total: 100 + i, hourly: { '05': 3, '14': 7 } };
}
VISITS['2026-12-19'].total = 727;
const H = (time, title, tab, target, count) => ({ id: 1, time, title, content: 'ㅇ' + target, target, count, status: 'sent', type: 'auto', tab });
const D19 = [
    ['17:56', '🕐 발효시각 변경', 'time_ef_change', '부산앞바다'],
    ['04:09', '📢 풍랑 예비특보 발표', 'publish', '남해동부먼바다'],
    ['05:01', '🚨 풍랑 주의보 발효', 'active', '동해남부북쪽먼바다'],
    ['06:01', '🚨 풍랑 주의보 발효', 'active', '동해중부먼바다'],
    ['07:01', '🚨 풍랑 주의보 발효', 'active', '강원북부앞바다'],
    ['08:30', '🕐 발효시각 변경\n풍랑 주의보 추가 발표', 'change-time', '경북북부앞바다'],
    ['09:15', '📢 풍랑 주의보 발표', 'publish', '제주도남쪽먼바다'],
    ['10:40', '✅ 풍랑 예비특보 취소', 'prelim_cancel', '남해동부먼바다'],
    ['11:57', '🕐 발효시각 변경', 'child_time_ef_change', '울릉도독도'],
    ['12:02', '✅ 풍랑 예비특보 취소', 'release', '서해남부먼바다'],
    ['13:20', '⬆️ 풍랑 경보로 격상', 'level', '전남남부서해앞바다'],
    ['14:00', '🚨 풍랑 주의보 발효', 'active', '경북남부앞바다'],
    ['16:45', '<img src=x onerror="window.__xss=1">풍랑 주의보 발표', 'publish', '동해남부남쪽먼바다,<b>x</b>']
];
const HISTORY = D19.map((r, i) => H('26.12.19 ' + r[0], r[1], r[2], r[3], 600 + i))
    .concat([H('26.12.15 09:00', '📢 풍랑 예비특보 발표', 'publish', '서해중부먼바다', 300), H('26.12.15 18:00', '🟢 풍랑 주의보 해제', 'release', '서해중부먼바다', 310),
        H('26.12.17 07:00', '🚨 풍랑 주의보 발효', 'active', '동해중부먼바다', 500),
        H('26.12.19 08:00', '수동 공지', 'custom', '', 5)]);   // type 을 아래에서 manual 로 — 화면에 안 나와야 한다
HISTORY[HISTORY.length - 1].type = 'manual';

(async () => {
    let chromium = null, pwErr = null;
    for (const mod of ['playwright', 'playwright-core']) {
        try { ({ chromium } = require(mod)); break; } catch (e) { pwErr = e; }
    }
    if (!chromium) { console.log('\n⏭️  건너뜀 — playwright 없음(' + pwErr.message.split('\n')[0] + ')\n\n0 PASS / 0 FAIL (SKIPPED: playwright 없음)'); return; }
    const cand = [process.env.PW_CHROME, process.env.SIM_CHROMIUM, process.env.CHROMIUM_EXECUTABLE];
    try { cand.push(chromium.executablePath()); } catch (_) { /* 모르면 건너뛴다 */ }
    const exe = cand.find(c => { try { return c && fs.existsSync(c); } catch (_) { return false; } });
    let browser;
    try { browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox'] }); }
    catch (e) { console.log('\n⏭️  건너뜀 — 브라우저를 못 띄웠다(' + e.message.split('\n')[0] + ')\n\n0 PASS / 0 FAIL (SKIPPED: 브라우저 없음)'); return; }

    const express = require('express');
    const app = express();
    app.get('/api/stats/visitors', (q, r) => r.json(VISITS));
    app.get('/api/push-history', (q, r) => r.json(HISTORY));
    app.get('/', (q, r) => r.type('html').send('<!doctype html><html><head><meta charset="utf-8">'
        + '<link rel="stylesheet" href="/assets/vendor/fontawesome/css/all.min.css"></head><body style="background:#0f172a;color:#cbd5e1">'
        + '<div id="box" style="position:relative;padding:40px 30px"></div><script>window.CONFIG={API_BASE:""};'
        + 'window.__pop=[];window.PopupStack={push:function(id,fn){window.__pop.push([id,fn])},remove:function(id){window.__pop=window.__pop.filter(function(p){return p[0]!==id})}};</script>'
        + '<script src="/assets/vendor/chartjs/chart.umd.min.js"></script><script src="/js/admin/admin_collect.js"></script></body></html>'));
    app.use(express.static(path.join(root, 'client')));
    const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
    const base = 'http://127.0.0.1:' + server.address().port;

    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    try {
        await page.goto(base + '/');
        await page.evaluate(async () => {
            await renderUnifiedStatsContent(document.getElementById('box'));
            document.getElementById('stats-start-date').value = '2026-11-20';
            document.getElementById('stats-end-date').value = '2026-12-19';
            window.refreshStatsDash();
        });
        const vis = (id) => page.evaluate((i) => getComputedStyle(document.getElementById(i)).display !== 'none', id);
        const selDate = () => page.evaluate(() => _statsDay.sel);
        const navText = () => page.$eval('#stats-day-card .sd-nav b', e => e.textContent);
        const evCount = () => page.$$eval('#stats-day-card .sd-ev', a => a.length);

        await check('① 일별: 표는 숨고 「일자별 상세」 카드·「날짜 선택」 줄이 보인다 · 처음 날짜 = 기간 마지막 날(12-19)', async () => {
            assert(await vis('stats-day-card'), '카드 안 보임');
            assert(await vis('stats-chart-head'), '날짜 선택 줄 안 보임');
            assert(!(await vis('stats-table-card')), '표가 보임');
            assert(await selDate() === '2026-12-19', await selDate());
            assert(await navText() === '12월 19일 (토)', await navText());
        });

        await check('② 13건인 날: 5건 + 「8건 더 보기」 → 13건 · 시각 오름차순 · 수동 발송은 빠진다', async () => {
            assert(await evCount() === 5, 'n=' + await evCount());
            const more = await page.$eval('[data-sd-all]', e => e.textContent.trim());
            assert(/^8건 더 보기/.test(more), more);
            await page.click('[data-sd-all]');
            assert(await evCount() === 13, 'n=' + await evCount());
            const times = await page.$$eval('#stats-day-card .sd-tm', a => a.map(e => e.textContent));
            assert(times.join() === times.slice().sort().join() && times[0] === '04:09' && times[12] === '17:56', times.join());
            const kpi = await page.$eval('#stats-day-card .sd-kpi.or .v', e => e.textContent);
            assert(kpi === '13건', kpi);
        });

        await check('③ 종류 칩: 건수 합 = 13 · 「발효」를 누르면 발효 4건만 · 시각 변경 칩에 child_/change-time 이 함께 든다', async () => {
            const chips = await page.$$eval('#stats-day-card [data-sd-f]', a => a.map(e => [e.getAttribute('data-sd-f'), e.textContent.trim()]));
            const sum = chips.filter(c => c[0]).reduce((s, c) => s + +c[1].match(/(\d+)$/)[1], 0);
            assert(sum === 13, JSON.stringify(chips));
            assert(chips.some(c => c[0] === 'time' && /시각 변경 3$/.test(c[1])), JSON.stringify(chips));
            await page.click('#stats-day-card [data-sd-f="active"]');
            assert(await evCount() === 4, 'n=' + await evCount());
            await page.click('#stats-day-card [data-sd-f=""]');
        });

        await check('④ ‹ 는 전날(12-18), 「특보 있는 날만」을 켜면 ‹ 가 특보 있는 날(12-17 → 12-15)만 밟는다', async () => {
            await page.click('#stats-day-card [data-sd-mv="-1"]');
            assert(await selDate() === '2026-12-18', await selDate());
            await page.click('#stats-day-card [data-sd-only]');      // 12-18 은 특보 없음 → 가장 최근 특보 날(12-19)로
            assert(await selDate() === '2026-12-19', await selDate());
            const chipN = await page.$$eval('#stats-day-card .sd-chip', a => a.length);
            assert(chipN === 3, 'chips=' + chipN);
            await page.click('#stats-day-card [data-sd-mv="-1"]');
            assert(await selDate() === '2026-12-17', await selDate());
            await page.click('#stats-day-card [data-sd-mv="-1"]');
            assert(await selDate() === '2026-12-15', await selDate());
            assert(await page.$eval('#stats-day-card [data-sd-mv="-1"]', e => e.disabled), '첫 날인데 ‹ 가 눌림');
            await page.click('#stats-day-card [data-sd-only]');
        });

        await check('⑤ 휠 피커: 줄마다 특보 건수 · 굴려서 「이 날짜 보기」 → 그 날 · 차트 파란 선도 그 날', async () => {
            await page.click('#stats-chart-head .sd-cal-btn');
            assert(await page.$('#stats-date-picker'), '휠 피커가 안 뜸');
            const rows = await page.$$eval('#stats-date-picker .sd-wi', a => a.map(e => [e.getAttribute('data-pk-day'), (e.querySelector('.bd') || {}).textContent || '']));
            assert(rows.length === 30, 'rows=' + rows.length);
            assert(rows.find(r => r[0] === '2026-12-19')[1] === '특보 13건', JSON.stringify(rows.slice(-1)));
            assert(rows.find(r => r[0] === '2026-12-15')[1] === '특보 2건', 'x');
            assert(await page.evaluate(() => window.__pop.some(p => p[0] === 'stats-date-picker')), 'PopupStack 에 안 올라감');
            // 12-15 에서 5줄 아래 = 12-10 (굴리기)
            await page.$eval('#stats-date-picker .sd-wheel', w => { w.scrollTop -= 46 * 5; });
            await page.waitForTimeout(250);
            await page.click('#stats-date-picker [data-pk-ok]');
            assert(!(await page.$('#stats-date-picker')), '안 닫힘');
            assert(await selDate() === '2026-12-10', await selDate());
            assert(await navText() === '12월 10일 (목)', await navText());
            assert(await page.evaluate(() => !window.__pop.some(p => p[0] === 'stats-date-picker')), 'PopupStack 에 남음');
        });

        await check('⑤ 휠 피커: 줄을 누르면 가운데로 오고, 취소·바깥 누름·뒤로가기는 날짜를 바꾸지 않는다 · 카드 안 「날짜 선택」도 같은 창', async () => {
            await page.click('#stats-day-card [data-sd-cal]');
            await page.click('#stats-date-picker [data-pk-day="2026-12-12"]');
            await page.waitForTimeout(500);
            await page.click('#stats-date-picker [data-pk-close]');
            assert(await selDate() === '2026-12-10', await selDate());
            await page.click('#stats-day-card [data-sd-cal]');
            await page.mouse.click(195, 20);                            // 바깥(위쪽 어두운 곳)
            assert(!(await page.$('#stats-date-picker')), '바깥 눌러도 안 닫힘');
            await page.click('#stats-day-card [data-sd-cal]');
            await page.evaluate(() => { const p = window.__pop.pop(); p[1](); });   // 뒤로가기
            assert(!(await page.$('#stats-date-picker')), '뒤로가기로 안 닫힘');
            assert(await selDate() === '2026-12-10', await selDate());
            await page.click('#stats-day-card [data-sd-cal]');
            await page.click('#stats-date-picker [data-pk-day="2026-12-12"]');
            await page.waitForTimeout(600);
            await page.click('#stats-date-picker [data-pk-ok]');
            assert(await selDate() === '2026-12-12', await selDate());
        });

        await check('⑥ 차트: 맨 오른쪽 점을 누르면 12-19 · 말풍선은 한 줄(방문자 수 · 특보 13건)이고 목록이 없다', async () => {
            const box = await (await page.$('#visitor-main-chart')).boundingBox();
            const px = await page.evaluate(() => { const c = Chart.getChart('visitor-main-chart'); return c.scales.x.getPixelForValue(29); });
            await page.mouse.click(box.x + px, box.y + box.height / 2);
            await page.waitForTimeout(200);
            assert(await selDate() === '2026-12-19', await selDate());
            const tip = await page.evaluate(() => {
                const c = Chart.getChart('visitor-main-chart'), cb = c.options.plugins.tooltip.callbacks;
                return { label: cb.label({ dataIndex: 29, formattedValue: '727' }), after: cb.afterBody([{ dataIndex: 29 }]) };
            });
            assert(tip.label === '방문자 수: 727 · 특보 13건', tip.label);
            assert(!tip.after || (Array.isArray(tip.after) && !tip.after.length), JSON.stringify(tip.after));
        });

        await check('⑧ 서버에서 온 제목·해역의 태그는 글자로만 들어간다', async () => {
            await page.click('#stats-day-card [data-sd-f="publish"]');
            const html = await page.$eval('#stats-day-card .sd-box', e => e.innerHTML);
            assert(html.indexOf('&lt;img') !== -1 && html.indexOf('&lt;b&gt;x&lt;/b&gt;') !== -1, '이스케이프 안 됨');
            assert(!(await page.evaluate(() => window.__xss)), '스크립트가 실행됨');
            await page.click('#stats-day-card [data-sd-f=""]');
        });

        await check('⑦ 시간별: 종전 표가 보이고 카드·날짜 선택 줄은 숨는다 · 말풍선에 반쪽 이모지(깨진 글자)가 없다', async () => {
            await page.evaluate(() => { window.updateStatsType('hourly'); document.getElementById('stats-start-date').value = '2026-12-19'; window.refreshStatsDash(); });
            assert(await vis('stats-table-card') && !(await vis('stats-day-card')) && !(await vis('stats-chart-head')), '보이기 틀림');
            const rows = await page.$$eval('#stats-table-body tr', a => a.length);
            assert(rows === 24, 'rows=' + rows);
            const lines = await page.evaluate(() => {
                const c = Chart.getChart('visitor-main-chart'), cb = c.options.plugins.tooltip.callbacks;
                return cb.afterBody([{ dataIndex: 8 }]).concat(cb.afterBody([{ dataIndex: 13 }]));
            });
            const joined = lines.join('\n');
            assert(/발효시각 변경/.test(joined) && /풍랑 경보로 격상/.test(joined), joined);
            assert(!/[\uD800-\uDFFF\uFE0F\uFFFD]/.test(joined), '깨진 글자: ' + JSON.stringify(joined));
        });

        await check('⑦ 월별: 종전 표가 보이고 카드는 숨는다 · 다시 일별로 오면 카드가 돌아온다', async () => {
            await page.evaluate(() => window.updateStatsType('monthly'));
            assert(await vis('stats-table-card') && !(await vis('stats-day-card')), '월별 보이기 틀림');
            await page.evaluate(() => { window.updateStatsType('daily'); document.getElementById('stats-start-date').value = '2026-11-20'; document.getElementById('stats-end-date').value = '2026-12-19'; window.refreshStatsDash(); });
            assert(await vis('stats-day-card') && !(await vis('stats-table-card')), '일별 복귀 틀림');
        });

        await check('⑨ stripAlertEmoji: 이모지만 지우고 화살표·한글은 남긴다', async () => {
            const out = await page.evaluate(() => ['🚨 풍랑 주의보 발효', '⚠️ 주의', '✅ 해제', '⬆️ 격상', '🕐 변경', '🟢 해제', '풍랑 주의보 → 경보'].map(stripAlertEmoji));
            assert(JSON.stringify(out) === JSON.stringify(['풍랑 주의보 발효', '주의', '해제', '격상', '변경', '해제', '풍랑 주의보 → 경보']), JSON.stringify(out));
        });

        await check('⑪ 「특보 있는 날만」 켠 채 차트로 특보 없는 날(12-01)을 누르면 체크가 풀리고 ‹ › 가 살아 있다', async () => {
            await page.click('#stats-day-card [data-sd-only]');
            assert(await page.evaluate(() => _statsDay.only), '안 켜짐');
            await (await page.$('#visitor-main-chart')).scrollIntoViewIfNeeded();
            const box = await (await page.$('#visitor-main-chart')).boundingBox();
            const px = await page.evaluate(() => Chart.getChart('visitor-main-chart').scales.x.getPixelForValue(11));
            await page.mouse.click(box.x + px, box.y + box.height / 2);
            await page.waitForTimeout(200);   // Chart.js 는 누름을 다음 그림 틀에서 처리한다
            assert(await selDate() === '2026-12-01', await selDate());
            assert(!(await page.evaluate(() => _statsDay.only)), '체크가 안 풀림');
            assert(!(await page.$eval('#stats-day-card [data-sd-mv="-1"]', e => e.disabled)) && !(await page.$eval('#stats-day-card [data-sd-mv="1"]', e => e.disabled)), '‹ › 잠김');
            assert(await page.$('#stats-day-card .sd-chip.on'), '고른 칩 없음');
        });

        await check('⑪ 고른 칩(가운데쯤 날 12-01)이 띠 가운데에 온다(바깥 틀에 여백이 있어도)', async () => {
            const d = await page.evaluate(() => { const s = document.querySelector('#stats-day-card .sd-strip'), o = s.querySelector('.on'); const a = s.getBoundingClientRect(), b = o.getBoundingClientRect(); return (b.left + b.width / 2) - (a.left + a.width / 2); });
            assert(Math.abs(d) <= 2, 'diff=' + d);
        });

        await check('⑪ 휠 피커: 줄을 누르고 곧바로 「이 날짜 보기」를 눌러도 누른 날로 간다', async () => {
            await page.click('#stats-day-card [data-sd-cal]');
            await page.evaluate(() => { document.querySelector('#stats-date-picker [data-pk-day="2026-12-05"]').click(); document.querySelector('#stats-date-picker [data-pk-ok]').click(); });
            assert(await selDate() === '2026-12-05', await selDate());
        });

        await check('⑩ 페이지 오류 0', async () => { assert(!errors.length, errors.join(' / ')); });
    } finally {
        await browser.close(); server.close();
    }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('검사 자체가 죽음:', e); process.exit(1); });
