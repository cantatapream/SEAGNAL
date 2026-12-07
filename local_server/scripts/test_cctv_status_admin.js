/**
 * ============================================================================
 * 파일명: local_server/scripts/test_cctv_status_admin.js
 * 역할  : 관리자 → 점검 → 데이터 수집현황 → 「CCTV 작동현황」 하위 탭이 서버 점검 결과를 바르게 그리는지 본다(2026-12-07).
 *         특히 「조용한 것이 이상 없는 것처럼 보이지 않는가」 — 점검 기록 없음·점검 멈춤·읽기 실패가 정상과 구분되는지.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : client/js/admin/admin_data_status.js (renderCctvStatus · renderDataCollectionTab)
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사 — 로컬 Chromium 의 빈 화면에 그 파일만 넣고 fetch 를 흉내 낸다(서버·외부 호출 없음).
 * [실행] NODE_PATH=<playwright 가 있는 node_modules> node local_server/scripts/test_cctv_status_admin.js
 * ============================================================================
 */
'use strict';
const path = require('path');
const root = path.join(__dirname, '../..');
let pass = 0, fail = 0;
/** 사례 하나. @param {string} name @param {boolean} cond @param {*} [extra] [연계] ← 아래 사례 */
function ok(name, cond, extra) { if (cond) { console.log('✅', name); pass++; } else { console.error('❌', name, extra === undefined ? '' : extra); fail++; } }

(async () => {
    let browser;
    try {
        const { chromium } = require('playwright');
        const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
        browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
        const page = await browser.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
        await page.setContent('<!doctype html><title>t</title><div id="host"></div>');
        await page.evaluate(() => {
            window.CCTV_PROVIDERS = { kbs: { name: 'KBS 파노라마 CCTV', items: [{ cctvId: 32003, name: '속초 등대' }] }, coastal: { name: '연안침식 모니터링', items: [{ cctvId: 53, name: '감천항<방파제>' }] }, geoje: { name: '거제시 재난 CCTV', items: [] } };
            window.__calls = [];
            /** 다음 fetch 의 답을 정한다 — {status, body} 또는 'throw' */
            window.__next = null;
            window.fetch = (u) => { window.__calls.push(u); const n = window.__next; if (n === 'throw') return Promise.reject(new Error('Failed to fetch')); return Promise.resolve({ ok: n.status === 200, status: n.status, json: () => Promise.resolve(n.body) }); };
        });
        await page.addScriptTag({ path: path.join(root, 'client/js/admin/admin_data_status.js') });
        /** 답을 정하고 그 탭을 그린 뒤 글을 돌려준다 */
        const show = async (next) => { await page.evaluate((n) => { window.__next = n; window.__calls = []; const h = document.getElementById('host'); h.innerHTML = '<div></div>'; window.renderCctvStatus(h.firstElementChild); }, next); await page.waitForTimeout(80); return page.evaluate(() => ({ text: document.getElementById('host').innerText, html: document.getElementById('host').innerHTML, calls: window.__calls })); };
        const recent = new Date(Date.now() - 5 * 60000).toISOString();
        const BODY = { ok: true, checkedAt: recent, providers: { kbs: { total: 30, ok: 17, down: 13, unknown: 0, note: '화면만 확인' }, geoje: { total: 27, ok: 2, down: 1, unknown: 24, note: '', phone: 3 }, coastal: { total: 38, ok: 37, down: 1, unknown: 0, note: '' } },
            down: { 'kbs:32003': 'KBS 공유 화면 500', 'coastal:53': '사진이 99시간째 그대로', 'geoje:777': '영상 주소 404' }, stale: {} };

        let r = await show({ status: 200, body: BODY });
        ok('① 서버 주소 /api/cctv-status 를 한 번 부른다', r.calls.length === 1 && r.calls[0] === '/api/cctv-status', JSON.stringify(r.calls));
        ok('① 기관 이름·곳 수·나옴·안 나옴·모름이 나온다', /KBS 파노라마 CCTV\s*30곳/.test(r.text) && /나옴 17/.test(r.text) && /안 나옴 13/.test(r.text) && /모름 24/.test(r.text), r.text);
        ok('① 안 나옴·모름이 0인 칸은 그리지 않는다(KBS 에 「모름 0」 없음)', !/모름 0/.test(r.text) && !/안 나옴 0/.test(r.text));
        ok('① 안 나오는 카메라가 이름과 까닭으로 나온다 · 이름을 모르면 번호', /속초 등대\s*KBS 공유 화면 500/.test(r.text) && /777\s*영상 주소 404/.test(r.text), r.text);
        ok('① 휴대폰 재생 결과로 정한 곳 수를 알린다', /3곳은 사용자 휴대폰 재생 결과/.test(r.text));
        ok('① 카메라 이름의 꺾쇠가 글자로만 나온다(태그로 끼어들지 않는다)', r.text.includes('감천항<방파제>') && r.html.includes('감천항&lt;방파제&gt;'));
        ok('① 마지막 점검 시각이 나오고, 방금 한 점검에는 「멈춤」 경고가 없다', /마지막 점검 .*KST/.test(r.text) && !/멈춘 것으로/.test(r.text), r.text.slice(0, 200));

        r = await show({ status: 200, body: Object.assign({}, BODY, { checkedAt: new Date(Date.now() - 3 * 3600000).toISOString() }) });
        ok('② 점검이 3시간째 없으면 「멈춘 것으로 보입니다」를 맨 위에 알리고 숫자는 그대로 보여 준다', /마지막 점검이 180분 전/.test(r.text) && /멈춘 것으로 보입니다/.test(r.text) && r.text.indexOf('멈춘 것으로') < r.text.indexOf('KBS 파노라마') && /나옴 17/.test(r.text), r.text.slice(0, 300));

        r = await show({ status: 200, body: { ok: true, checkedAt: null, providers: {}, down: {}, stale: {} } });
        ok('③ 점검 기록이 없으면 빈 화면이 아니라 「아직 점검 기록이 없습니다 … 전부 정상이라는 뜻이 아닙니다」', /아직 점검 기록이 없습니다/.test(r.text) && /「전부 정상」이라는 뜻이 아닙니다/.test(r.text), r.text);

        r = await show({ status: 500, body: {} });
        ok('④ 서버가 500 이면 「읽지 못했습니다 (서버 응답 500)」 — 「없음」으로 그리지 않는다', /읽지 못했습니다 \(서버 응답 500\)/.test(r.text) && /「안 나오는 곳 없음」이라는 뜻이 아닙니다/.test(r.text), r.text);
        r = await show('throw');
        ok('④ 연결이 끊겨도 같은 안내', /읽지 못했습니다 \(Failed to fetch\)/.test(r.text), r.text);

        // 하위 탭 줄에 「CCTV 작동현황」이 있고, 누르면 그 화면이 열린다
        const tab = await page.evaluate(async (body) => {
            window.__next = { status: 200, body }; const h = document.getElementById('host'); h.innerHTML = '';
            try { localStorage.removeItem('seagnal_datastatus_subtab'); } catch (e) { /* 저장소 없는 화면 */ }
            window.renderDataCollectionList = function (c) { c.textContent = '수집 목록 자리'; };   // 이 시험은 목록 화면을 보지 않는다
            window.renderDataCollectionTab(h);
            const labels = [...h.querySelectorAll('[data-ds-tab]')].map((b) => b.textContent.trim());
            h.querySelector('[data-ds-tab="cctv"]').click(); await new Promise((r2) => setTimeout(r2, 80));
            return { labels, text: h.innerText };
        }, BODY);
        ok('⑤ 하위 탭이 넷: 수집 목록·현재 원천 상태·오류·복구 이력·CCTV 작동현황', JSON.stringify(tab.labels) === JSON.stringify(['수집 목록', '현재 원천 상태', '오류·복구 이력', 'CCTV 작동현황']), JSON.stringify(tab.labels));
        ok('⑤ 「CCTV 작동현황」을 누르면 그 화면이 열린다', /나옴 17/.test(tab.text) && /서버가 30분마다/.test(tab.text), tab.text.slice(0, 200));
        ok('화면 오류 0건', errs.length === 0, errs.join(' / '));
    } catch (e) { console.error('❌ 시험이 중간에 죽었다:', e && e.stack); fail++; }
    finally { if (browser) await browser.close(); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
