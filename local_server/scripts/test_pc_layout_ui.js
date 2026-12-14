/**
 * ============================================================================
 * 파일명: local_server/scripts/test_pc_layout_ui.js
 * 역할  : PC 화면(왼쪽 막대 + 탭 11개, client/js/pc-layout/)을 실제 브라우저로 켜고 탭을 모두 눌러 본다.
 *         (초보자용: 휴대폰에서는 안 켜지는지, PC 에서 「해양종합정보」 10번이면 켜지는지, 탭 11개가 오류 없이
 *          열리는지, 끄면 원래대로인지, 그리고 PC 화면 꾸밈이 휴대폰 화면에 새지 않는지를 본다.)
 * ----------------------------------------------------------------------------
 * [무엇을 보나 — 사용자 확정 2026-11-23 「휴대폰에서는 표출하지말고 pc에서만 10회누르면 나타나는 것으로」·
 *                 「새모드는 저장하지 않음. 껐다 켜면 원래대로」 · 2026-12-12 운영 반영 묶음]
 *  ① 휴대폰(390×844, 터치)에서 「해양종합정보」를 10번 눌러도 PC 화면이 켜지지 않는다
 *  ② PC(1440×900, 마우스)에서는 들어오자마자 body.pc-mode · 왼쪽 막대 11칸(사용자 2026-12-14 「바로 화면이 pc로 뜨도록 해줘」)
 *  ③ 막대 11칸(내 바다·특보현황·일기도·해양지도·안전·생활·통계·CCTV·공지사항·뉴스·어황정보)을 차례로 눌러
 *     그 칸에 불이 들어오고 화면 오류(pageerror)가 없다 — /api 가 없는(404) 상태에서도
 *  ③-b 통계: 사고 자료 두 파일 가운데 하나만 못 받으면 알림 줄이 뜨고 [다시 시도]로 다시 받는다
 *  ③-c 특보현황 지도의 「겹쳐 보기」(pc_warn_overlay.js): 단추 셋 · 한 번에 하나만 켜짐 · 켠 것을 다시 누르면 꺼짐 ·
 *       자료를 못 받으면(/api 404) 「자료를 받지 못했습니다」 안내 뒤 꺼짐 · 애니메이션이 돌지 않음 · 화면 오류 0
 *  ③-d CCTV 상황실 관리자 잠금(2026-12-14) · 「이름 검색」(C-6 나 · 시안 1) · 카메라 2대인 곳은 칸 2개(C-1 나) — 사용자 2026-12-13
 *  ③-e 안전 탭 왼쪽 메뉴의 ☆ 감춤(안-3 나) — 사용자 2026-12-13
 *  ④-b 모바일 화면에서 「해양종합정보」 10번 → 다시 PC 화면
 *  ④ [모바일 화면으로] → pc-mode 가 떨어진다(PC 화면에서는 아래 탭 줄이 숨어 10번 누름으로는 못 나간다) · 브라우저 저장소에 pc-mode 흔적이 없다
 *  ⑤ 정적: pc-layout CSS 의 규칙은 body.pc-mode 아래이거나, PC 전용 요소를 숨기는 display:none 뿐이다
 *  ⑥ 정적: index2.html 에서 PC script 가 ocean_menu.js 바로 뒤이고 pc_home_data → pc_home_typhoon → pc_home 순서다
 *  ⑦ 정적: 체험판 전용 「지난 태풍 미리 보기」(#pctyphoon · PcHomeTy.demo)가 빠져 있다(사용자 2026-12-12)
 *  ⑧ 첫 방문 튜토리얼(휴대폰용)은 PC 화면에서 저절로 열리지 않는다 · 같은 조건의 휴대폰 화면에서는 열린다(시험이 헛돌지 않음을 보임)
 *     — 사용자 2026-12-14 「pc용은 별도로 화면을 만들자.」
 * [방법] 저장소의 client/ 를 그대로 올린 작은 서버 + 진짜 크로뮴. /api 는 404, 127.0.0.1 밖 요청은 모두 끊는다.
 *        첫 방문 안내(#sgt-root)·설문 창은 가린다(이 시험이 보는 것이 아니다).
 * [연계] → client/js/pc-layout/*(pc_layout.js window.PcLayout · pc_shell.js #pcx-rail) · client/index2.html
 *        ← scripts/refactor/verify_all.sh SUITES
 * [실행] NODE_PATH=/opt/node-tools/node_modules node local_server/scripts/test_pc_layout_ui.js
 * ============================================================================
 */
'use strict';
const path = require('path'), fs = require('fs'), assert = require('assert'), express = require('express');
let chromium;
try { ({ chromium } = require('playwright-core')); } catch (e) { try { ({ chromium } = require('playwright')); } catch (e2) { chromium = null; } }
const root = path.join(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let pass = 0, fail = 0;
/** 사례 하나를 돌리고 결과를 찍는다. 예: await check('휴대폰은 안 켜짐', async () => {...})  @param {string} name @param {Function} fn */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, '—', String(e && e.message).slice(0, 400)); fail++; } }

const RAIL = ['home', 'warn', 'chart', 'map', 'safe', 'life', 'stats', 'cctv', 'notice', 'news', 'fishcond'];

(async () => {
  // ⑤⑥⑦ 정적 검사는 브라우저 없이도 돈다
  await check('⑤ pc-layout CSS — body.pc-mode 밖 규칙은 PC 전용 요소의 display:none 뿐', async () => {
    const dir = path.join(root, 'client/js/pc-layout');
    const bad = [];
    fs.readdirSync(dir).filter((f) => f.endsWith('.css')).forEach((f) => {
      const css = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      const stack = [];
      css.replace(/([^{}]*)([{}])/g, (m, pre, br) => {
        pre = pre.trim();
        if (br === '}') { stack.pop(); return m; }
        stack.push(pre);
        if (pre.startsWith('@') || stack.slice(0, -1).some((s) => /^@(keyframes|font-face)/.test(s))) return m;
        const body = css.slice(css.indexOf(pre + ' {') + pre.length + 2, css.indexOf('}', css.indexOf(pre + ' {'))).trim();
        pre.split(',').map((s) => s.trim()).forEach((s) => {
          if (/^body\.pc-mode([.\[:\s#]|$)/.test(s)) return;
          if (/^[#.]pc[x-]?[\w-]*$/.test(s) && /^display:\s*none;?$/.test(body)) return;     // PC 전용 요소 숨김(평소 화면에 안 보이게)
          bad.push(f + ': ' + s + ' { ' + body.slice(0, 60) + ' }');
        });
        return m;
      });
    });
    assert.deepEqual(bad, []);
  });
  await check('⑥ index2.html — PC script 가 ocean_menu.js 바로 뒤 · pc_home_data → pc_home_typhoon → pc_home 순서', async () => {
    const html = read('client/index2.html');
    const srcs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1].split('?')[0]);
    const i = srcs.indexOf('js/ocean-map/menu/ocean_menu.js');
    assert.ok(i >= 0, 'ocean_menu.js 없음');
    assert.ok(/^js\/pc-layout\//.test(srcs[i + 1]), 'ocean_menu.js 다음이 PC 파일이 아님: ' + srcs[i + 1]);
    const at = (n) => srcs.indexOf('js/pc-layout/' + n + '.js');
    assert.ok(at('pc_home_data') >= 0 && at('pc_home_data') < at('pc_home_typhoon') && at('pc_home_typhoon') < at('pc_home'), '내 바다 순서');
    const css = [...html.matchAll(/<link[^>]+href="(js\/pc-layout\/[^"?]+)/g)].map((m) => m[1]);
    assert.ok(css.indexOf('js/pc-layout/pc_shell.css') < css.indexOf('js/pc-layout/pc_warn.css'), 'pc_warn.css 는 pc_shell.css 뒤');
  });
  await check('⑦ 체험판 전용 「지난 태풍 미리 보기」가 빠졌다(#pctyphoon · PcHomeTy.demo)', async () => {
    const src = read('client/js/pc-layout/pc_home_typhoon.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.ok(!/pctyphoon/.test(src), '주소 읽기가 남았다');
    assert.ok(!/hashchange/.test(src), 'hashchange 가 남았다');
    assert.ok(!/demo\s*:\s*demo/.test(src), 'PcHomeTy.demo 가 남았다');
    assert.ok(!/demoOff\(/.test(read('client/js/pc-layout/pc_home.js')), 'pc_home.js 가 demoOff 를 부른다');
  });

  if (!chromium) { console.log('playwright 없음 — 브라우저 시험 건너뜀'); console.log(`${pass} PASS / ${fail} FAIL`); process.exit(fail ? 1 : 0); }
  let browser, server;
  const errors = [];
  try {
    const app = express();
    app.get('/', (req, res) => res.sendFile(path.join(root, 'client/index2.html')));
    app.use(express.static(path.join(root, 'client')));
    app.use('/api', (req, res) => res.status(404).json({ ok: false }));
    server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
    browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
    /** 새 창을 열고 앱이 뜰 때까지 기다린다. @param {object} vp 창 크기 @param {object} ctxOpt 터치 등 @returns {Promise<{ctx, page}>} */
    const open = async (vp, ctxOpt = {}, pre) => {
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, ...ctxOpt });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(vp.width + ': ' + e.message));
      await page.route('**/*', (r) => r.request().url().startsWith(base) ? r.continue() : r.abort());
      if (pre) await pre(page);   // 앱이 뜨기 전에 걸어야 하는 가로채기(뜬 뒤에 걸면 브라우저가 이미 받아 둔 것을 그대로 쓴다)
      await page.goto(base + '/');
      await page.waitForFunction(() => typeof window.switchMainTab === 'function' && window.OceanMenu && window.PcLayout);
      await page.waitForTimeout(800);
      await page.addStyleTag({ content: '#server-maintenance-popup, #network-error-popup, #survey-user-popup, #sgt-root, #splash-screen { display: none !important; }' });
      return { ctx, page };
    };
    const tap10 = async (page) => {
      const b = await page.$('#bottom-tab-bar .tab-btn[data-target="ocean-map-section"]');
      for (let i = 0; i < 10; i++) { await b.click(); await page.waitForTimeout(80); }
      await page.waitForTimeout(1200);
    };
    const isOn = (page) => page.evaluate(() => document.body.classList.contains('pc-mode'));

    await check('① 휴대폰(390×844, 터치) — 「해양종합정보」 10번에도 PC 화면이 켜지지 않는다', async () => {
      const { ctx, page } = await open({ width: 390, height: 844 }, { hasTouch: true, isMobile: true });
      await tap10(page);
      assert.equal(await isOn(page), false);
      assert.equal(await page.evaluate(() => !!document.getElementById('pcx-rail') && getComputedStyle(document.getElementById('pcx-rail')).display !== 'none'), false, '왼쪽 막대가 보인다');
      await ctx.close();
    });

    const { ctx, page } = await open({ width: 1440, height: 900 });
    const before = await page.evaluate(() => JSON.stringify(Object.keys(localStorage).sort()));
    await check('② PC(1440×900) — 들어오자마자 pc-mode(누르지 않고 · 사용자 2026-12-14 「바로 화면이 pc로 뜨도록」) · 왼쪽 막대 11칸', async () => {
      await page.waitForFunction(() => document.body.classList.contains('pc-mode'), null, { timeout: 15000 });
      const rail = await page.$$eval('#pcx-rail .pcx-rail-btn[data-rail]', (bs) => bs.map((b) => b.dataset.rail));
      assert.deepEqual(rail, RAIL);
    });
    await check('③ 막대 11칸을 차례로 누르면 그 칸에 불이 들어오고 화면 오류가 없다(/api 404 상태)', async () => {
      const n0 = errors.length, wrong = [];
      for (const id of RAIL) {
        const b = await page.$(`#pcx-rail .pcx-rail-btn[data-rail="${id}"]`);
        if (await b.isHidden()) { wrong.push(id + ' 숨음'); continue; }
        await b.click(); await page.waitForTimeout(1500);
        const on = await page.evaluate(() => { const a = [...document.querySelectorAll('#pcx-rail .pcx-rail-btn')].find((x) => x.classList.contains('on') || x.getAttribute('aria-current') === 'page'); return a && a.dataset.rail; });
        if (on !== id) wrong.push(id + '→' + on);
      }
      assert.deepEqual(wrong, []);
      assert.deepEqual(errors.slice(n0), []);
    });
    await check('③-b 통계 — 사고 자료 두 파일 가운데 하나만 못 받으면 알림 줄 + [다시 시도]로 둘 다 다시 받는다(2026-12-12)', async () => {
      let block = true;
      // serviceWorkers:'block' — 앱의 서비스워커(sw.js)가 받아 주면 아래 가로채기를 거치지 않는다(실측: 응답이 「sw」로 왔다)
      const o = await open({ width: 1440, height: 900 }, { serviceWorkers: 'block' }, (pg) => pg.route('**/accident_persons.json*', (r) => block ? r.fulfill({ status: 500, body: 'x' }) : r.continue()));
      const got = []; o.page.on('response', (r) => { if (/accident_(persons|ships)/.test(r.url())) got.push(r.status() + (r.fromServiceWorker() ? ' sw ' : ' ') + r.url().split('/').pop()); });
      await o.page.waitForFunction(() => document.body.classList.contains('pc-mode'), null, { timeout: 15000 });
      await o.page.click('#pcx-rail .pcx-rail-btn[data-rail="stats"]');
      await o.page.waitForSelector('#pcx-acc .pca-miss', { timeout: 20000 }).catch(async () => { throw new Error('알림 없음: ' + JSON.stringify(got) + JSON.stringify(await o.page.evaluate(() => ({ pc: document.body.className, acc: (document.getElementById('pcx-acc') || {}).textContent.slice(0, 150) })))); });
      const t = await o.page.evaluate(() => document.querySelector('#pcx-acc .pca-miss').textContent);
      assert.ok(/인명사고 자료를 받지 못했습니다/.test(t) && /선박사고만/.test(t), t);
      const kp = await o.page.evaluate(() => document.querySelector('#pcx-acc [data-kpis]').textContent);
      assert.ok(/인명 못 받음/.test(kp) && !/인명 0(?!\d)/.test(kp), '사고 건수 칸이 「인명 0」 대신 「인명 못 받음」 이어야 한다(사용자 2026-12-14): ' + kp);
      block = false;
      await o.page.click('#pcx-acc .pca-miss [data-retry]');
      await o.page.waitForFunction(() => !document.querySelector('#pcx-acc .pca-miss') && !document.querySelector('#pcx-acc .pca-wait'), null, { timeout: 30000 });
      await o.ctx.close();
    });
    await check('③-c 특보현황 「겹쳐 보기」 — 단추 셋 · 하나만 켜짐 · 다시 누르면 꺼짐 · 자료를 못 받으면 안내 뒤 꺼짐(/api 404) · 오류 0(2026-12-12)', async () => {
      const n0 = errors.length;
      // 응답을 0.8초 늦춘다 — 404 가 오기 전에 「켜짐」 상태를 본다(늦춘 뒤에는 그대로 이 시험 서버의 404 를 받는다)
      const slow = async (r) => { await new Promise((res) => setTimeout(res, 800)); await r.continue(); };
      await page.route('**/api/ocean/**', slow);
      await page.click('#pcx-rail .pcx-rail-btn[data-rail="warn"]');
      await page.waitForSelector('#pcx-warn .pcx-ovl-btns [data-ovl]', { timeout: 20000 });
      const pressed = () => page.$$eval('#pcx-warn [data-ovl]', (bs) => bs.map((b) => b.dataset.ovl + ':' + b.getAttribute('aria-pressed')).join(' '));
      assert.deepEqual(await page.$$eval('#pcx-warn [data-ovl]', (bs) => bs.map((b) => b.dataset.ovl + ':' + b.textContent.trim())), ['wave:파고 · 파향', 'wind:풍향 · 풍속', 'current:유향 · 유속']);
      assert.equal(await pressed(), 'wave:false wind:false current:false', '처음엔 모두 꺼짐');
      await page.click('#pcx-warn [data-ovl="wave"]');
      assert.equal(await pressed(), 'wave:true wind:false current:false');
      await page.click('#pcx-warn [data-ovl="wind"]');
      assert.equal(await pressed(), 'wave:false wind:true current:false', '한 번에 하나만');
      await page.click('#pcx-warn [data-ovl="wind"]');
      assert.equal(await pressed(), 'wave:false wind:false current:false', '켠 것을 다시 누르면 꺼짐');
      await page.click('#pcx-warn [data-ovl="current"]');
      assert.equal(await pressed(), 'wave:false wind:false current:true');
      await page.waitForFunction(() => { const m = document.querySelector('#pcx-warn [data-ovl-msg]'); return m && !m.hidden; }, null, { timeout: 20000 });
      assert.equal(await page.$eval('#pcx-warn [data-ovl-msg]', (m) => m.textContent), '자료를 받지 못했습니다');
      assert.equal(await pressed(), 'wave:false wind:false current:false', '못 받으면 꺼진 상태로');
      const st = await page.evaluate(() => ({ dbg: window.PcWarnOverlay._debug(), lg: document.querySelector('#pcx-warn [data-ovl-lg]').hidden }));
      assert.equal(st.dbg.kind, ''); assert.equal(st.dbg.running, false); assert.equal(st.lg, true, '범례가 남았다');
      await page.unroute('**/api/ocean/**', slow);
      assert.deepEqual(errors.slice(n0), []);
    });
    await check('③-d CCTV — 관리자 열쇠가 없으면 잠금(비밀번호 칸만 · 상황실을 만들지 않음, 사용자 2026-12-14) · 「이름 검색」 → 고르면 칸에 들어감 · 카메라 2대인 곳은 칸 2개에 카메라 1 · 2(사용자 2026-12-13 C-1 나 · C-6 나)', async () => {
      const n0 = errors.length;
      await page.click('#pcx-rail .pcx-rail-btn[data-rail="cctv"]');
      await page.waitForSelector('#pcx-cctv-lock [data-lockpw]', { state: 'visible', timeout: 20000 });
      assert.equal(await page.$('#pcx-cctv'), null, '잠긴 동안 상황실을 만들지 않는다(영상 · 사진 받기 0)');
      await page.fill('#pcx-cctv-lock [data-lockpw]', 'wrong');
      await page.click('#pcx-cctv-lock [data-lockgo]');
      await page.waitForFunction(() => /맞지 않습니다|통신할 수 없습니다/.test(document.querySelector('#pcx-cctv-lock [data-lockmsg]').textContent), null, { timeout: 10000 });
      assert.equal(await page.$('#pcx-cctv'), null, '비밀번호가 틀리면 그대로 잠김');
      // 관리자 열쇠가 있는 브라우저 → 바로 열린다(다른 탭에 갔다가 돌아온다)
      await page.evaluate(() => localStorage.setItem('seagnal_admin_token', 'test-token'));
      await page.click('#pcx-rail .pcx-rail-btn[data-rail="safe"]'); await page.waitForTimeout(800);
      assert.equal(await page.evaluate(() => document.body.classList.contains('pcx-cctv-lock')), false, '다른 탭으로 가면 잠금 화면이 사라진다');
      await page.click('#pcx-rail .pcx-rail-btn[data-rail="cctv"]');
      await page.waitForSelector('#pcx-cctv [data-act="start"][data-v="4"]', { timeout: 20000 });
      await page.click('#pcx-cctv [data-act="start"][data-v="4"]');
      assert.equal(await page.$eval('#pcx-cctv [data-find]', (b) => b.hidden), true, '처음엔 검색 칸이 닫혀 있다');
      await page.click('#pcx-cctv [data-act="find"]');
      assert.equal(await page.$eval('#pcx-cctv [data-find]', (b) => b.hidden), false, '단추를 누르면 열린다');
      await page.fill('#pcx-cctv [data-findq]', '광안대교 아래 고1');
      await page.waitForSelector('#pcx-cctv .pcc-find-it', { timeout: 5000 });
      const first = await page.$eval('#pcx-cctv .pcc-find-it.sel b', (b) => b.textContent);
      assert.equal(first, '광안대교 아래 고1');
      await page.press('#pcx-cctv [data-findq]', 'Enter');
      await page.waitForTimeout(500);
      const nm = await page.$$eval('#pcx-cctv .pcc-cell:not([hidden]) .pcc-nm', (bs) => bs.map((b) => b.textContent));
      assert.deepEqual(nm, ['광안대교 아래 고1 · 카메라 1', '광안대교 아래 고1 · 카메라 2'], '두 칸에 카메라 1 · 2');
      assert.equal(await page.$eval('#pcx-cctv [data-find]', (b) => b.hidden), true, '고르면 검색 칸이 닫힌다');
      assert.equal(await page.$$eval('#pcx-cctv .pcc-cell:not([hidden]) [data-cams] button', (bs) => bs.length), 0, '칸 안의 [1][2] 단추는 없다');
      await page.click('#pcx-cctv [data-act="find"]');
      await page.fill('#pcx-cctv [data-findq]', '없는이름가나다');
      assert.equal(await page.$eval('#pcx-cctv [data-findft]', (b) => b.textContent), '맞는 CCTV 가 없습니다');
      await page.press('#pcx-cctv [data-findq]', 'Escape');
      assert.equal(await page.$eval('#pcx-cctv [data-find]', (b) => b.hidden), true, 'Esc 로 닫힌다');
      await page.evaluate(() => localStorage.removeItem('seagnal_admin_token'));
      assert.deepEqual(errors.slice(n0), []);
    });
    await check('③-e 안전 탭 — 왼쪽 메뉴의 ☆(즐겨찾기)이 보이지 않는다(사용자 2026-12-13 안-3 나)', async () => {
      await page.click('#pcx-rail .pcx-rail-btn[data-rail="safe"]');
      await page.waitForFunction(() => document.body.classList.contains('pcx-safe') && document.querySelectorAll('#om-sidebar .om-row').length > 0, null, { timeout: 20000 });
      const st = await page.$$eval('#om-sidebar .om-star', (bs) => ({ all: bs.length, shown: bs.filter((b) => b.offsetParent !== null).length }));
      assert.ok(st.all > 0, '☆ 가 그려지지 않았다 — 시험이 아무것도 보지 않는다');
      assert.equal(st.shown, 0);
    });
    await check('④ [모바일 화면으로] → pc-mode 떨어짐 · 저장소 열쇠는 켜기 전과 같거나 허락된 PC 열쇠만 더해짐', async () => {
      await page.click('#pc-exit'); await page.waitForTimeout(1200);
      assert.equal(await isOn(page), false);
      const after = JSON.parse(await page.evaluate(() => JSON.stringify(Object.keys(localStorage).sort())));
      const added = after.filter((k) => !JSON.parse(before).includes(k));
      // 사용자가 허락한 PC 저장(2026-12-12): 내 바다 카드 순서 · 특보현황 칸 폭 · 해양지도 폭 · 소식 목록 폭 · CCTV 배치
      //   앱이 스스로 늦게 적는 열쇠(기기 id · 첫 방문 안내 등)는 PC 화면과 무관하다 — 이름에 pc 가 든 것만 본다
      const bad = added.filter((k) => /pc/i.test(k) && !/^(pcx_|seagnal_pc_)/.test(k));
      assert.deepEqual(bad, [], '허락 밖 저장: ' + JSON.stringify(added));
      assert.ok(!after.some((k) => /pc[-_]?mode/i.test(k)), 'PC 화면 켬 상태를 저장했다');
    });
    await check('④-b 모바일 화면에서 「해양종합정보」 10번 → 다시 PC 화면', async () => {
      await tap10(page);
      assert.equal(await isOn(page), true);
    });
    await ctx.close();
    await check('⑧ 첫 방문 튜토리얼 — PC 화면에서는 저절로 열리지 않고, 휴대폰 화면에서는 열린다(사용자 2026-12-14 「pc용은 별도로 화면을 만들자.」)', async () => {
      // 시험 브라우저에서는 저절로 열기가 꺼져 있다(tutorial_zone.js _auBot) — 이 열쇠로 켠다
      const pre = (pg) => pg.addInitScript(() => { try { localStorage.setItem('seagnal_tutorial_auto_test', '1'); } catch (e) { /* 없음 */ } });
      const seen = async (vp, opt) => {
        const o = await open(vp, opt, pre);
        await o.page.waitForTimeout(5000);
        const r = await o.page.evaluate(() => ({ pc: document.body.classList.contains('pc-mode'), active: !!(window.SeagnalTutorial && window.SeagnalTutorial.isActive()), pending: !!(window.SeagnalTutorial && window.SeagnalTutorial.autoPending && window.SeagnalTutorial.autoPending()) }));
        await o.ctx.close(); return r;
      };
      const pc = await seen({ width: 1440, height: 900 });
      assert.deepEqual(pc, { pc: true, active: false, pending: false }, 'PC: ' + JSON.stringify(pc));
      const mo = await seen({ width: 390, height: 844 }, { hasTouch: true, isMobile: true });
      // 휴대폰: 열렸거나, 열 때를 기다리는 중(이 시험 서버는 /api 가 404 라 「연결 안 됨」 창이 떠 있어 기다린다)
      assert.equal(mo.pc, false); assert.ok(mo.active || mo.pending, '휴대폰에서 열 생각이 없다 — 시험이 아무것도 보지 않는다: ' + JSON.stringify(mo));
    });
    assert.deepEqual(errors, []);
    console.log('✅ 화면 오류 없음(pageerror 0)'); pass++;
  } catch (e) {
    console.error('❌ 실행 오류 —', e && e.message); fail++;
  } finally {
    if (browser) await browser.close();
    if (server) server.close();
  }
  console.log(`${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
