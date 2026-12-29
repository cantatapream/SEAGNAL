/**
 * ============================================================================
 * 파일명: local_server/scripts/test_ocean_menu_ui.js
 * 역할  : 해양종합정보 새 메뉴 화면(통합 메뉴 — 2026-11-23 부터 앱이 뜨면 바로 이 화면)을 실제 브라우저로 눌러 본다.
 *         (초보자용: 사이드바 스위치·[보기]·[끄기]·안내 줄이 약속대로 움직이는지, 그리고
 *          시험 창구로 끄면 옛 화면이 그대로 돌아오는지 확인한다.)
 * ----------------------------------------------------------------------------
 * [무엇을 보나 — 사용자 확정 2026-11-22]
 *  ① 앱이 뜨면 바로 새 메뉴 화면(탭 3개·버튼 줄 숨김·[전체 메뉴]) — 2026-11-23 「트리거없이 메인화면에」
 *  ② 「해양종합정보」 탭을 10번 눌러도 꺼지지 않는다(예전 누름 장치 없음)
 *  ③ 사이드바: 폴더 4개(즐겨찾기·해양기상정보·해양안전정보·해양생활지수)와 줄 순서, 지도(바깥)를 누르면 닫힘, 뒤로가기 닫힘
 *  ④ 함께 켤 수 없는 묶음(특보구역·현황/파고/풍향/유향/천기) — 새로 켜면 먼저 켠 것이 꺼짐. 기상부이·해구기상은 함께
 *  ⑤ 배경지도: 파고=해안도, 해구기상을 함께 켜면 기본맵(파고는 그대로 켜져 있음), 끄면 해안도, 다 끄면 처음 배경
 *  ⑥ 천기: 켜도 아무것도 안 그림 → 버튼 7개 순서(기온·강수량·강수형태·강수확률·적설·하늘상태·시정예측),
 *     자료 없는 버튼은 회색 + 맨 뒤 + 누르면 알림(지정 문구)
 *  ⑦ [보기]: 사이드바 닫힘 · 맨 위 안내 줄 + 지도가 그만큼 내려감 · 기상정보·CCTV 숨김 · 한 번에 하나 ·
 *     보는 동안 스위치는 미뤄졌다가 [끄기] 뒤 반영 · 관제구역·항로는 두 층이 함께 · 뒤로가기 = 끄기
 *  ⑧ 사고발생 이력 분석: 사고이력[선박]/[인명]=현황+그 종류, 「필터」는 접힌 채 시작·누르면 펼침,
 *     「선택 초기화」는 필터가 걸렸을 때만 / 사고분석=분석+「전국 통계」
 *  ⑨ 태풍(활성 없음)은 맨 뒤·회색, 해수욕(개장 없음)은 맨 뒤·회색·「개장 해수욕장 없음」·눌러도 안 열림
 *  ⑩ 즐겨찾기·접은 폴더는 저장돼 다시 열어도 남는다
 *  ⑪ 새 모드에서 특보 현황을 켠 채 지도를 누르면 특보 상자가 가로채지 않는다(tryHandleClick → false)
 *  ⑫ 시험 창구 setMode(false) → 옛 화면으로(보던 화면 닫힘)
 * [방법] 저장소의 client/ 를 그대로 올린 작은 서버 + 진짜 크로뮴. /api 는 404(해수욕지수만 가짜 자료),
 *        127.0.0.1 밖 요청은 모두 끊는다. 시각 의존 없음(해수욕 판정 함수는 오늘 날짜 키를 직접 만들어 넣는다).
 * [연계] → client/js/ocean-map/menu/ocean_menu.js(window.OceanMenu) · ocean_menu.css ·
 *          life_safety.js(_isOmPair·_lsDropParkedSafety) · accident_info.js(showFilterResetBtn) ·
 *          ocean_map.js(switchBaseLayer 새 모드 예외) · ocean_warn_active5.js(tryHandleClick)
 *        ← scripts/refactor/verify_all.sh SUITES
 * [실행] NODE_PATH=/opt/node-tools/node_modules node local_server/scripts/test_ocean_menu_ui.js
 * ============================================================================
 */
'use strict';
const path = require('path'), assert = require('assert'), express = require('express');
let chromium;
try { ({ chromium } = require('playwright-core')); } catch (e) { try { ({ chromium } = require('playwright')); } catch (e2) { chromium = null; } }
const root = path.join(__dirname, '../..');
let pass = 0, fail = 0;
/** 사례 하나를 돌리고 결과를 찍는다. 예: await check('탭 3개', async () => {...})  @param {string} name @param {Function} fn */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, '—', String(e.message).slice(0, 300)); fail++; } }

(async () => {
  if (!chromium) { console.log('playwright 없음 — 건너뜀'); console.log('0 PASS / 0 FAIL'); return; }
  let browser, server;
  try {
    const app = express();
    app.get('/api/swimming-index', (req, res) => res.json({ updatedAt: 'x', places: {} }));   // 개장 해수욕장 없음
    app.get('/', (req, res) => res.sendFile(path.join(root, 'client/index2.html')));
    app.use(express.static(path.join(root, 'client')));
    app.use('/api', (req, res) => res.status(404).json({ ok: false }));
    server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
    browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    const load = async () => {
      await page.goto(base + '/');
      await page.waitForFunction(() => typeof window.switchMainTab === 'function' && window.OceanMenu && document.getElementById('ocean-buoy-toggle-btn'));
      await page.waitForTimeout(600);
      await page.evaluate(() => { const s = document.getElementById('splash-screen'); if (s) s.remove(); });
    };
    const wait = (ms = 500) => page.waitForTimeout(ms);
    // 이 시험 서버는 /api 가 404 라 「서버 점검」 창이 뜰 수 있다 — 화면을 덮고 뒤로가기 목록에도 끼므로 볼 때마다 걷어 낸다
    const clean = () => page.evaluate(() => { ['server-maintenance-popup', 'network-error-popup'].forEach((id) => { const e = document.getElementById(id); if (e) e.remove(); if (window.PopupStack) window.PopupStack.remove(id); }); });
    const back = async () => { await clean(); await page.evaluate(() => window.PopupStack.popLast()); };
    const tapOcean = async (n) => { for (let i = 0; i < n; i++) await page.evaluate(() => document.querySelector('.tab-btn[data-target="ocean-map-section"]').click()); };
    const click = (sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) throw new Error('없음: ' + s); e.click(); }, sel);
    const sw = (id) => click('#om-sidebar [data-om="sw"][data-id="' + id + '"]');
    const view = (id) => click('#om-sidebar [data-om="view"][data-id="' + id + '"]');
    /** 화면 상태를 한 번에 읽는다 */
    const S = () => page.evaluate(() => {
      const vis = (el) => !!el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden';
      const q = (s) => document.querySelector(s), m = window.OceanMenu.state();
      const sec = q('.tab-content.active');
      return {
        mode: m.mode, open: m.open, view: m.view, pending: m.pending, cls: document.body.className,
        tab: document.body.getAttribute('data-active-tab'), sec: sec && sec.id, secTop: sec ? Math.round(sec.getBoundingClientRect().top) : null,
        on: [...document.querySelectorAll('#ocean-overlay-controls .ocean-overlay-btn.active')].map(b => b.id || b.dataset.layer || b.dataset.shrt).sort(),
        base: window.oceanGetBasemap ? window.oceanGetBasemap() : null,
        menuBtn: vis(q('#om-menu-btn')), rail: vis(q('#ocean-overlay-controls')), lsRail: vis(q('#ls-rail')),
        tabs: [...document.querySelectorAll('#bottom-tab-bar .tab-btn')].filter(vis).map(b => b.textContent.trim()),
        oceanTabOn: q('.tab-btn[data-target="ocean-map-section"]').classList.contains('active'),
        banner: vis(q('#om-banner')) ? q('#om-banner .om-banner-text').textContent : '', bannerH: q('#om-banner') ? q('#om-banner').offsetHeight : 0,
        sideX: q('#om-sidebar') ? Math.round(q('#om-sidebar').getBoundingClientRect().left) : null,
        subs: [...document.querySelectorAll('#om-subs button')].map(b => b.textContent.replace(/\s+/g, '') + (b.classList.contains('om-sub-dead') ? '×' : '') + (b.classList.contains('active') ? '●' : '')),
        stack: (window.PopupStack && window.PopupStack.list ? window.PopupStack.list() : []).filter(x => /^om-/.test(x)),
        folders: [...document.querySelectorAll('#om-sidebar .om-folder')].map(f => f.querySelector('.om-folder-title').textContent + ':' + [...f.querySelectorAll('.om-row .om-name')].map(n => n.firstChild.textContent).join(',')),
        toast: (q('#locate-toast.visible .lt-text') || {}).textContent || ''
      };
    });

    await load();
    await check('① 앱이 뜨면 바로 새 메뉴 화면 — [전체 메뉴] 보임 · 아래 탭 3개 · 오른쪽 버튼 줄 숨김 (2026-11-23 「트리거없이 메인화면에」)', async () => {
      let s = await S(); assert.equal(s.mode, true, '누르기 전에 이미 켜져 있다'); assert.ok(/om-mode/.test(s.cls), s.cls);
      await tapOcean(1); await wait(1200); s = await S();
      assert.equal(s.mode, true); assert.equal(s.menuBtn, true); assert.equal(s.rail, false);
      assert.deepEqual(s.tabs, ['특보정보', '해양종합정보', '뉴스·공지·어황']);
      assert.equal(s.toast, '', '뜰 때는 안내 토스트 없음');
    });
    await check('② 「해양종합정보」 탭을 10번 눌러도 꺼지지 않는다(예전의 켜고 끄는 누름 장치는 없앴다) · 튜토리얼도 열리지 않는다', async () => {
      await tapOcean(10); await wait(500); const s = await S();
      assert.equal(s.mode, true); assert.equal(s.menuBtn, true);
      // 2026-12-11 에 「5초 안 10번 = 튜토리얼 시험용 숨은 진입」을 넣었다가 2026-12-13 지웠다(사용자 「지우자.」 · tutorial.design.md §17).
      //   그때 이 문항을 같이 고치지 않아 전체 검사에서 실패했다(검토 에이전트가 찾음) — 이제 10번 눌러도 튜토리얼이 열리지 않아야 한다.
      const tut = await page.evaluate(() => { const T = window.SeagnalTutorial; const on = !!(T && T.isActive()); if (on) T.stop(); return on; });
      assert.equal(tut, false, '10번 눌러도 튜토리얼이 열리지 않는다(숨은 진입은 지웠다)');
    });
    await check('[2026-11-23] 위쪽 버튼 한 줄(기본맵→내 위치→안내 · 「진북 정렬」 버튼은 없고 늘 진북 고정) · 넓은 [전체 메뉴](글자 크게 설정에도 같은 크기) · 사이드바 폭 60% · 이름 한 줄', async () => {
      const m = () => page.evaluate(() => {
        const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; };
        const q = (s) => document.querySelector(s);
        return { base: r(q('#ocean-basemap-toggle')), northShown: q('#ocean-northup-btn').offsetParent !== null, northLocked: q('#ocean-northup-btn').classList.contains('northup-locked'), lsLock: localStorage.getItem('oceanMap.northUp.locked'), my: r(q('#ocean-myloc-btn')), info: r(q('#ocean-info-btn')),
          menu: r(q('#om-menu-btn')), menuText: q('#om-menu-btn .om-menu-label').textContent,
          search: r(q('#ocean-map-section .ocean-search-container')) };
      });
      let g = await m();
      assert.equal(g.northShown, false, '진북 정렬 버튼은 안 보인다'); assert.equal(g.northLocked, true, '진북 고정 상태'); assert.equal(g.lsLock, null, '고정은 저장하지 않는다(앱을 껐다 켜면 원래대로)'); assert.equal(g.menuText, '전체 메뉴');
      assert.ok(g.base.x < g.my.x && g.my.x < g.info.x, JSON.stringify(g));
      assert.ok(Math.abs(g.base.y - g.my.y) <= 2 && Math.abs(g.base.y - g.info.y) <= 2, '한 줄 ' + JSON.stringify(g));
      assert.ok(g.base.y >= g.search.y + g.search.h, '검색란 아래'); assert.ok(g.menu.w >= 90 && g.menu.h <= 46 && Math.abs(g.menu.y - g.base.y) <= 4, JSON.stringify(g.menu));
      assert.ok(g.info.x + g.info.w < g.menu.x, '안내 버튼과 [전체 메뉴]가 겹치지 않는다');
      assert.deepEqual([g.my.w, g.my.h, g.info.w, g.info.h], [g.base.w, g.base.h, g.base.w, g.base.h], '세 버튼이 기본맵 버튼과 같은 크기 ' + JSON.stringify(g));
      assert.ok(g.menu.h === g.base.h, '[전체 메뉴] 높이도 같다');
      const before = g.menu;
      await page.evaluate(() => { document.documentElement.setAttribute('data-font-size', 'large'); document.documentElement.style.fontSize = '18px'; }); await wait(300);
      g = await m(); assert.deepEqual([g.menu.w, g.menu.h], [before.w, before.h], '글자 크게에도 [전체 메뉴] 크기 그대로');
      await click('#om-menu-btn'); await wait(700);
      const sb = await page.evaluate(() => ({ w: Math.round(document.getElementById('om-sidebar').getBoundingClientRect().width),
        over: [...document.querySelectorAll('#om-sidebar .om-name')].filter(e => e.clientWidth && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent),
        twoLine: [...document.querySelectorAll('#om-sidebar .om-row')].filter(e => e.offsetHeight > 70).length,
        pad: getComputedStyle(document.querySelector('#om-sidebar .om-folder[data-folder="wx"] .om-row')).paddingLeft }));
      assert.equal(sb.w, Math.round(390 * 0.6)); assert.deepEqual(sb.over, []); assert.equal(sb.twoLine, 0); assert.equal(sb.pad, '10px');
      await page.evaluate(() => { document.documentElement.removeAttribute('data-font-size'); document.documentElement.style.fontSize = ''; window.OceanMenu.close(); }); await wait(300);
    });
    await check('③ 사이드바 — 폴더·줄 순서(태풍·해수욕은 맨 뒤) · 바깥(지도)을 누르면 닫힘 · 뒤로가기로 닫힘', async () => {
      await click('#om-menu-btn'); await wait(450); let s = await S();
      assert.equal(s.open, true); assert.ok(s.sideX < 390 && s.sideX >= 70, 'sideX=' + s.sideX); assert.deepEqual(s.stack, ['om-sidebar']);
      assert.deepEqual(s.folders, [
        '즐겨찾기:',
        '해양기상정보:특보구역·현황,파고·파향,풍향·풍속,유향·유속,기상부이,해구기상,조석,천기,즐겨찾기 파고·바람,태풍',
        '해양안전정보:항행경보 현황,위험예측,사고발생 이력·분석,사고이력,사고분석,위험지형,갯벌 수위 예측,출입통제·낚시금지,관제구역·항로,CCTV',
        '해양생활지수:바다낚시,서핑,스킨스쿠버,갯벌체험,바다갈라짐,너울,해수욕']);
      await clean(); await page.mouse.click(20, 400); await wait(450); s = await S(); assert.equal(s.open, false); assert.deepEqual(s.stack, []);
      await click('#om-menu-btn'); await wait(300);
      await back(); await wait(300); assert.equal((await S()).open, false);
    });
    await check('⑨ 태풍(활성 없음)·해수욕(개장 없음) — 회색 · 안내 글 · 해수욕은 눌러도 안 열림', async () => {
      const r = await page.evaluate(() => {
        const row = (id, om) => document.querySelector('#om-sidebar [data-om="' + om + '"][data-id="' + id + '"]').closest('.om-row');
        return { typh: row('typh', 'sw').className + '|' + row('typh', 'sw').textContent, swim: row('swim', 'view').className + '|' + row('swim', 'view').textContent };
      });
      assert.ok(/om-dead/.test(r.typh) && /활성 태풍 없음/.test(r.typh), r.typh);
      assert.ok(/om-dead/.test(r.swim) && /개장 해수욕장 없음/.test(r.swim), r.swim);
      await view('swim'); await wait(400); const s = await S(); assert.equal(s.view, ''); assert.equal(s.tab, 'ocean-map-section');
      const today = await page.evaluate(() => { const d = new Date(Date.now() + 9 * 3600e3), p = n => (n < 10 ? '0' : '') + n; return '' + d.getUTCFullYear() + p(d.getUTCMonth() + 1) + p(d.getUTCDate()); });
      const judged = await page.evaluate((t) => [
        window.OceanMenu._anyBeachOpen({ places: { a: { forecasts: { [t]: { 오전: { opnStat: '폐장' }, 오후: { opnStat: '개장' } } } } } }),
        window.OceanMenu._anyBeachOpen({ places: { a: { forecasts: { [t]: { 일: { opnStat: '폐장' } } } } } }),
        window.OceanMenu._anyBeachOpen({ places: { a: { forecasts: { '20200101': { 일: { opnStat: '개장' } } } } } }),
        window.OceanMenu._anyBeachOpen(null)], today);
      assert.deepEqual(judged, [true, false, false, false]);
    });
    let base0;
    await check('④⑤ 함께 못 켜는 묶음 + 배경지도 — 풍향→파고(풍향 꺼짐·해안도) → +해구기상(기본맵·파고 유지) → 특보구역·현황(파고 꺼짐) → 해구기상 끔(해안도)', async () => {
      base0 = (await S()).base;
      await click('#om-menu-btn'); await wait(300);
      await sw('wind'); await wait(1100); let s = await S(); assert.deepEqual(s.on, ['wind']); assert.equal(s.base, 'coast');
      await sw('wav'); await wait(1100); s = await S(); assert.deepEqual(s.on, ['wave']); assert.equal(s.base, 'coast');
      await sw('buoy'); await sw('grid'); await wait(1100); s = await S();
      assert.deepEqual(s.on, ['ocean-buoy-toggle-btn', 'ocean-marine-zone-toggle-btn', 'wave']); assert.equal(s.base, 'rltm');
      await sw('zone'); await wait(1100); s = await S();
      assert.ok(s.on.includes('ocean-warn-zone-toggle-btn') && !s.on.includes('wave') && s.on.includes('ocean-buoy-toggle-btn'), JSON.stringify(s.on));
      await sw('grid'); await wait(1100); s = await S(); assert.equal(s.base, 'coast');
    });
    await check('⑥ 천기 — 켜면 특보구역·현황이 꺼지고 버튼 7개(순서)만 나온다(그림 없음) · 고르면 그려짐 · 자료 없는 버튼은 회색·맨 뒤·알림', async () => {
      await sw('wx'); await wait(1100); let s = await S();
      assert.ok(!s.on.includes('ocean-warn-zone-toggle-btn'), JSON.stringify(s.on));
      assert.deepEqual(s.on.filter(x => ['pop', 'pcp', 'sno', 'sky', 'pty', 'tmp', 'ocean-vsby-toggle-btn'].includes(x)), []);
      await page.evaluate(() => ['tmp', 'pcp', 'pty', 'pop', 'sno', 'sky', 'vsby'].forEach(k => window.OceanMenu._setWxAvail(k, true)));
      s = await S(); assert.deepEqual(s.subs.map(x => x.replace(/[×●]/g, '')), ['기온', '강수량', '강수형태', '강수확률', '적설', '하늘상태', '시정예측']);
      await page.evaluate(() => window.OceanMenu._setWxAvail('sno', false)); s = await S();
      assert.deepEqual(s.subs, ['기온', '강수량', '강수형태', '강수확률', '하늘상태', '시정예측', '적설×']);
      await click('#om-subs [data-om="wx"][data-id="sno"]'); await wait(300); s = await S();
      assert.equal(s.toast, '기상청 단기예보 데이터를\n일시적으로 불러올 수 없습니다.'); assert.ok(!s.on.includes('sno'));
      assert.equal(s.base, base0, '다 끄면 처음 배경');
      await sw('wx'); await wait(400); s = await S(); assert.deepEqual(s.subs, []);
    });
    await check('⑦ [보기] 위험지형 — 사이드바 닫힘 · 안내 줄 + 지도가 그 높이만큼 내려감 · 기상정보 숨김 · 탭 표시는 해양종합정보', async () => {
      await sw('wind'); await wait(900);
      await view('terr'); await wait(1600); const s = await S();
      assert.equal(s.open, false); assert.equal(s.view, 'terr'); assert.equal(s.tab, 'ocean-life-group');
      assert.equal(s.banner, '위험지형 화면 표출 중 해양기상정보는 표시되지 않습니다.');
      assert.ok(s.bannerH > 30 && s.secTop === s.bannerH, 'secTop=' + s.secTop + ' bannerH=' + s.bannerH);
      assert.ok(s.on.includes('ocean-terrain-toggle-btn') && !s.on.includes('wind') && !s.on.includes('ocean-buoy-toggle-btn'), JSON.stringify(s.on));
      assert.deepEqual(await page.evaluate(() => [document.querySelector('#om-banner .om-banner-off').textContent, document.querySelector('#om-sidebar .om-viewbox-off').textContent, getComputedStyle(document.querySelector('#om-banner .om-banner-off')).backgroundColor]),
        ['끄기', '화면 끄기', 'rgb(37, 99, 235)'], '위는 「끄기」, 사이드바는 「화면 끄기」 — 파란색으로 채운 버튼');
      assert.equal(s.oceanTabOn, true); assert.deepEqual(s.tabs, ['특보정보', '해양종합정보', '뉴스·공지·어황']); assert.deepEqual(s.stack, ['om-view']);
      assert.equal(s.lsRail, false);
    });
    await check('⑦ 보는 동안 스위치는 미뤄진다(지도 그대로) · 관제구역·항로는 두 층이 함께 · 한 번에 하나', async () => {
      await click('#om-menu-btn'); await wait(300);
      await sw('wav'); await wait(300); let s = await S();
      assert.ok(s.pending && s.pending.wav === true && s.pending.wind === false, JSON.stringify(s.pending)); assert.ok(!s.on.includes('wave'));
      await view('vts'); await wait(1400); s = await S();
      assert.deepEqual(s.on, ['ocean-seaway-toggle-btn', 'ocean-vts-toggle-btn']); assert.equal(s.view, 'vts');
      assert.equal(s.banner, '관제구역·항로 화면 표출 중 해양기상정보는 표시되지 않습니다.');
    });
    await check('[2026-11-23] 갯벌 수위 예측 [보기] — 배경이 위성지도(인증을 못 받는 시험 서버에서는 기본맵) · 다른 [보기]로 가면 그 화면의 배경으로', async () => {
      await click('#om-menu-btn'); await wait(300); await view('mud'); await wait(1800); let s = await S();
      assert.equal(s.view, 'mud'); assert.ok(s.base === 'vworld' || s.base === 'rltm', 'base=' + s.base);
      const asked = await page.evaluate(() => { const o = window.oceanSetBasemap, seen = []; window.oceanSetBasemap = function (b) { seen.push(b); return o.apply(this, arguments); }; window.OceanMenu.openView('terr'); window.OceanMenu.openView('mud'); window.oceanSetBasemap = o; return seen; });
      assert.ok(asked.includes('vworld'), '갯벌 수위 예측을 열 때 위성지도를 청한다 ' + JSON.stringify(asked));
      await wait(1500); await click('#om-menu-btn'); await wait(300); await view('vts'); await wait(1400); s = await S(); assert.equal(s.base, 'enc');
    });
    await check('⑧ 사고이력[인명] — 현황·인명사고 · 「필터」 접힌 채 시작 → 누르면 펼침 · 「선택 초기화」는 숨김 / 사고분석 — 「전국 통계」', async () => {
      await click('#om-menu-btn'); await wait(300); await view('accPerson');
      assert.equal(await page.evaluate(() => { const b = document.getElementById('om-loading'); return !b.hidden && getComputedStyle(b).display !== 'none'; }), true, '자료를 받는 동안 가운데 로딩 표시');
      await page.waitForFunction(() => { const b = document.querySelector('#accident-source-toggle button.active'); return b && b.getAttribute('data-source') === 'person' && getComputedStyle(document.getElementById('accident-filter-bar')).display !== 'none'; }, null, { timeout: 30000 });
      await wait(500);
      const a = () => page.evaluate(() => { const g = id => getComputedStyle(document.getElementById(id)); const bar = document.getElementById('accident-filter-bar');
        return { mode: document.querySelector('#ocean-accident-mode-toggle button.active').getAttribute('data-mode'), modeVis: g('ocean-accident-mode-toggle').visibility, srcDisp: g('accident-source-toggle').display,
          barH: bar.offsetHeight, open: bar.classList.contains('om-open'), reset: g('accident-filter-reset-btn').display, nw: g('accident-nationwide-btn').display, head: g('om-acc-filter-head').display }; });
      let r = await a();
      assert.equal(await page.evaluate(() => document.getElementById('om-loading').hidden), true, '다 받으면 로딩 표시가 내려간다');
      assert.equal(r.mode, 'status'); assert.equal(r.modeVis, 'hidden'); assert.equal(r.srcDisp, 'none'); assert.equal(r.head, 'flex');
      assert.ok(r.barH <= 50 && !r.open, 'barH=' + r.barH); assert.equal(r.reset, 'none');
      await click('#om-acc-filter-head'); await wait(450); r = await a(); assert.ok(r.open && r.barH > 120, 'barH=' + r.barH);
      assert.equal(await page.evaluate(() => document.getElementById('om-acc-filter-head').textContent.trim()), '필터 선택');
      await click('#accident-filter-reset-btn'); await wait(450); r = await a(); assert.ok(!r.open && r.barH <= 50, '선택 초기화를 누르면 필터가 접힌다 barH=' + r.barH);
      assert.equal((await S()).view, 'accPerson');
      await click('#om-menu-btn'); await wait(300); await view('accStat'); await wait(1500); r = await a();
      assert.equal(r.mode, 'analysis'); assert.equal(r.nw, 'block'); assert.equal((await S()).banner, '사고분석 화면 표출 중 해양기상정보는 표시되지 않습니다.');
    });
    await check('[2026-11-23] 사고분석 「전국 통계」 시트 — [전체 메뉴] 버튼 아래까지만 올라오고 · 본문이 옆으로 넘치지 않는다', async () => {
      await click('#accident-nationwide-btn');
      await page.waitForFunction(() => document.getElementById('accident-stats-sheet').classList.contains('open') && document.querySelector('#accident-stats-body .ash-chips'), null, { timeout: 30000 });
      await wait(700);
      const g = await page.evaluate(() => { const sh = document.getElementById('accident-stats-sheet').getBoundingClientRect(), mb = document.getElementById('om-menu-btn').getBoundingClientRect(), b = document.getElementById('accident-stats-body');
        let over = 0; b.querySelectorAll('*').forEach(e => { const r = e.getBoundingClientRect(); if (r.width && r.right > innerWidth + 0.5) over++; });
        return { top: Math.round(sh.top), menuBottom: Math.round(mb.bottom), sw: b.scrollWidth, cw: b.clientWidth, over }; });
      assert.ok(g.top >= g.menuBottom + 4, '시트 윗변이 버튼 아래 ' + JSON.stringify(g));
      assert.ok(g.sw <= g.cw && g.over === 0, '옆으로 넘침 없음 ' + JSON.stringify(g));
      await click('#accident-stats-close'); await wait(500);
    });
    await check('⑦ 바다낚시 [보기] — 활동 화면 · 갯바위(먼저)·선상 버튼 · 지도 섹션이 안내 줄만큼 내려감', async () => {
      await click('#om-menu-btn'); await wait(300); await view('fish'); await wait(1500); const s = await S();
      assert.equal(s.sec, 'fishing-section'); assert.equal(s.view, 'fish'); assert.deepEqual(s.subs, ['갯바위●', '선상']);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#om-subs .om-gubun')].map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), b.querySelector('i').className.replace('fa-solid ', '')]; })),
        [[48, 42, 'fa-mountain'], [48, 42, 'fa-ship']], '갯바위·선상 버튼 — 왼쪽 버튼과 같은 크기 + 선 그림');
      assert.ok(s.secTop === s.bannerH && s.bannerH > 30, 'secTop=' + s.secTop); assert.equal(s.lsRail, false); assert.equal(s.menuBtn, true);
      await click('#om-subs [data-om="gubun"][data-id="선상"]'); await wait(500); assert.deepEqual((await S()).subs, ['갯바위', '선상●']);
    });
    await check('⑦ 뒤로가기 = [끄기] — 해양종합정보 지도로 · 미뤄 둔 스위치 반영(풍향 대신 파고 + 기상부이) · 안내 줄 사라짐', async () => {
      await back(); await wait(1500); const s = await S();
      assert.equal(s.tab, 'ocean-map-section'); assert.equal(s.view, ''); assert.equal(s.pending, null); assert.equal(s.banner, ''); assert.equal(s.secTop, 0);
      assert.deepEqual(s.on, ['ocean-buoy-toggle-btn', 'wave']); assert.deepEqual(s.stack, []);
    });
    await check('⑦ [보기] 중 아래 「해양종합정보」 탭을 누르면 [끄기]와 같다 · 안내 줄의 [끄기] 버튼', async () => {
      await click('#om-menu-btn'); await wait(300); await view('surf'); await wait(1200); assert.equal((await S()).sec, 'surfing-section');
      await tapOcean(1); await wait(1000); let s = await S(); assert.equal(s.view, ''); assert.equal(s.tab, 'ocean-map-section'); assert.deepEqual(s.on, ['ocean-buoy-toggle-btn', 'wave']);
      await click('#om-menu-btn'); await wait(300); await view('part'); await wait(1000); assert.equal((await S()).sec, 'sea-parting-section');
      await click('#om-banner .om-banner-off'); await wait(1000); s = await S(); assert.equal(s.view, ''); assert.equal(s.tab, 'ocean-map-section');
    });
    await check('[독립 검토 1] 점검으로 막힌 화면의 [보기] — 아무것도 바뀌지 않는다(켜 둔 기상정보 그대로 · 4초 뒤에도 엉뚱한 버튼이 안 켜짐)', async () => {
      await page.evaluate(() => { try { localStorage.removeItem('seagnal_admin_mode'); } catch (e) {} document.querySelector('.sub-tab-btn[data-target="ocean-safety-section"]').dataset.blocked = 'true'; });
      const before = (await S()).on;
      await page.evaluate(() => window.OceanMenu.openView('terr')); await wait(4200); await clean();
      await page.evaluate(() => { if (window.closeSeagnalModal) window.closeSeagnalModal(); document.querySelectorAll('.notice-modal-overlay, #blocked-feature-popup').forEach(e => e.remove()); delete document.querySelector('.sub-tab-btn[data-target="ocean-safety-section"]').dataset.blocked; });
      const s = await S();
      assert.equal(s.tab, 'ocean-map-section'); assert.equal(s.view, ''); assert.equal(s.pending, null); assert.deepEqual(s.on, before); assert.equal(s.banner, '');
    });
    await check('[독립 검토 3] 사고이력 [선박]→[인명] 을 연달아 눌러도 마지막에 누른 인명으로 맞춰진다', async () => {
      await page.evaluate(() => { window.OceanMenu.openView('accShip'); window.OceanMenu.openView('accPerson'); });
      await page.waitForFunction(() => { const b = document.querySelector('#accident-source-toggle button.active'), m = document.querySelector('#ocean-accident-mode-toggle button.active');
        return b && m && b.getAttribute('data-source') === 'person' && m.getAttribute('data-mode') === 'status'; }, null, { timeout: 30000 });
      await wait(900);
      const src = await page.evaluate(() => document.querySelector('#accident-source-toggle button.active').getAttribute('data-source'));
      assert.equal(src, 'person'); assert.equal((await S()).view, 'accPerson');
      await page.evaluate(() => window.OceanMenu.closeView()); await wait(1000);
    });
    await check('[독립 검토 2·5] 다른 탭의 하위탭 여백 변수는 건드리지 않는다 · 배경과 무관한 스위치(기상부이)는 사용자가 고른 배경을 바꾸지 않는다', async () => {
      const v = await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--sub-tab-height') === getComputedStyle(document.documentElement).getPropertyValue('--sub-tab-height'));
      assert.equal(v, true, '해양종합정보 탭에서는 body 가 변수를 덮지 않는다');
      await wait(2000);   // 앞 사례의 [끄기] 뒤 배경 맞춤(최대 1.8초)이 끝난 다음에 고른다
      await page.evaluate(() => window.oceanSetBasemap('enc')); await click('#om-menu-btn'); await wait(250);
      await sw('buoy'); await wait(2200); assert.equal((await S()).base, 'enc');
      await sw('buoy'); await wait(300); await page.evaluate(() => { window.oceanSetBasemap('coast'); window.OceanMenu.close(); }); await wait(300);
    });
    await check('⑪ 특보 현황이 켜져 있어도 특보가 없는 자리를 누르면 특보 상자가 가로채지 않는다(바텀시트 흐름으로)', async () => {
      const r = await page.evaluate(() => {
        if (!window.OceanWarnActive || !window.OceanWarnActive.tryHandleClick) return 'no-module';
        const st = window.OceanWarnActive._state || (window.OceanWarnActive.state);
        const was = st ? st.active : null; if (st) st.active = true;
        const m = window.getOceanMap && window.getOceanMap();
        const out = window.OceanWarnActive.tryHandleClick(m, { pixel: [100, 300], coordinate: m ? m.getCoordinateFromPixel([100, 300]) : [0, 0] });
        if (st) st.active = was; return st ? out : 'no-state';
      });
      assert.ok(r === false || r === 'no-state' || r === 'no-module', String(r));
    });
    await check('[2026-11-23 특보 팝업] 특보 해역 팝업 — 화면 가운데 · 뱃지 ▲ · 발표시각/발효시각/해제예정 · 다가오는 특보 · [해당 해점 기상정보 보기] → 팝업 닫고 바텀시트 · 뒤로가기로 닫힘 · 격상/격하 세모 규칙', async () => {
      const r = await page.evaluate(() => {
        const ns = window.OceanWarnActive; if (!ns || !ns._state || !ns._showBox) return 'no-module';
        const st = ns._state, A = (type, level, pre) => ({ warnType: type, level, isPreliminary: !!pre, tmFc: '2026년 11월 23일 오전 11시', tmEf: '2026년 11월 23일 오후 03시', tmCc: '2026년 11월 25일 오전 06시' });
        const T = (cur, ups) => ns._zoneTrendOf('시험해역', { allCurrents: cur, allUpcomings: ups });
        const trends = [T([A('풍랑', '주의보')], [A('풍랑', '경보', 1)]), T([A('풍랑', '경보')], [A('풍랑', '주의보', 1)]), T([A('풍랑', '주의보')], []), T([A('강풍', '주의보'), A('풍랑', '주의보')], [A('태풍', '주의보', 1)]), T([A('풍랑', '경보')], [A('풍랑', '예비', 1)])];
        const calls = [], origSheet = window.showOceanBottomSheet, origHas = window.hasOceanGridData;
        window.showOceanBottomSheet = (lat, lon) => calls.push([lat, lon]); window.hasOceanGridData = () => true;
        const keep = st.activeMap['시험해역'];
        st.activeMap['시험해역'] = { allCurrents: [A('풍랑', '주의보')], allUpcomings: [A('풍랑', '경보', 1)] };
        st.omClick = { lat: 34.5, lon: 128.2, coord: [0, 0] };
        ns._showBox('시험해역', [10, 10]);
        const b = document.querySelector('.warn-active-box'), mapR = document.getElementById('ocean-map').getBoundingClientRect(), br = b.getBoundingClientRect();
        const out = { trends, om: b.classList.contains('warn-om-pop'), text: b.innerText.replace(/\s+/g, ' '), badge: (b.querySelector('.warn-om-badge') || {}).textContent, tri: !!b.querySelector('.warn-om-badge .badge-trend-up'),
          // 나타나는 움직임(0.22초) 중이라 화면 자리 대신 놓인 값으로 본다: 가로 가운데(left 50% + 제 폭의 절반만큼 당김) · 세로는 지도 가운데
          centered: Math.abs(parseFloat(getComputedStyle(b).left) - innerWidth / 2) <= 1 && Math.abs(parseFloat(b.style.top) - (mapR.top + mapR.height / 2)) <= 1 && /warnOmPop/.test(getComputedStyle(b).animationName), inView: br.width <= innerWidth - 40,
          btn: (b.querySelector('.warn-om-sheet-btn') || {}).textContent, stack: window.PopupStack.list().includes('warn-om-pop') };
        b.querySelector('.warn-om-sheet-btn').click();
        out.afterBtn = { box: !!document.querySelector('.warn-active-box'), calls: calls.slice(), stack: window.PopupStack.list().includes('warn-om-pop') };
        ns._showBox('시험해역', [10, 10]); window.PopupStack.popLast(); out.afterBack = !!document.querySelector('.warn-active-box');
        // 육지처럼 자료가 없는 자리면 버튼이 없다
        window.hasOceanGridData = () => false; ns._showBox('시험해역', [10, 10]); out.noDataBtn = !!document.querySelector('.warn-om-sheet-btn'); ns._hideBox();
        if (keep) st.activeMap['시험해역'] = keep; else delete st.activeMap['시험해역'];
        window.showOceanBottomSheet = origSheet; window.hasOceanGridData = origHas; st.omClick = null;
        return out;
      });
      if (r === 'no-module') throw new Error('특보 현황 모듈이 없다');
      assert.deepEqual(r.trends, ['up', 'down', '', 'up', ''], '세모: 높은 특보가 다가오면 ▲ · 낮은 특보면 ▼ · 없으면 없음 · 강풍은 견주지 않음 · 예비특보는 견주지 않음');
      assert.ok(r.om && r.centered && r.inView, '화면(지도) 가운데 ' + JSON.stringify(r));
      assert.equal(r.badge.replace(/\s+/g, ' ').trim(), '풍랑 주의보 ▲'); assert.equal(r.tri, true);
      for (const w of ['시험해역', '풍랑주의보 발효', '발표시각', '발효시각', '해제예정', '다가오는 특보', '풍랑경보 발표', '해당 해점 기상정보 보기']) assert.ok(r.text.includes(w), '팝업에 「' + w + '」 — ' + r.text);
      assert.ok(!/변경 가능성/.test(r.text), '경보가 이미 발표됐으면 「경보 변경 가능성」 상자는 없다');
      assert.equal(r.btn, '해당 해점 기상정보 보기'); assert.equal(r.stack, true);
      assert.deepEqual(r.afterBtn, { box: false, calls: [[34.5, 128.2]], stack: false }, '버튼 → 팝업 닫힘 + 그 지점 바텀시트');
      assert.equal(r.afterBack, false, '뒤로가기로 닫힌다'); assert.equal(r.noDataBtn, false, '자료 없는 자리에는 버튼이 없다');
    });
    await check('[2026-11-28 세모 자리] 이름표가 숨는 먼 축척에서는 세모가 구역 안(이름표 자리, 옆 밀기 0) · 이름표가 보이면 이름 바로 오른쪽', async () => {
      // 사용자 「축적이 멀리서보면 명칭이 사라져서 … 해당해역 바깥으로 세모가 나오는데 해당해역 내측에 있다가 명칭이 나올 때 명칭에 붙도록」.
      // 이 시험 서버에는 특보구역 자료가 없어(/api 404) 가로 100km 시험 구역 하나를 잠깐 넣고, 선·이름표 층의 스타일을 두 축척에서 직접 받아 본다.
      await tapOcean(1); await wait(500);
      const wasOn = await page.evaluate(() => { const b = document.getElementById('ocean-warn-zone-toggle-btn'); const on = b.classList.contains('active'); if (!on) b.click(); return on; });
      await page.waitForFunction(() => { const L = window.OceanWarnZone && window.OceanWarnZone.getMainLayer(); return !!(L && L.getMapInternal && L.getMapInternal()); }, null, { timeout: 15000 });
      const r = await page.evaluate(() => {
        const Z = window.OceanWarnZone, ns = window.OceanWarnActive; if (!ns || !ns._styler) return 'no-module';
        const L = Z.getMainLayer(), m = L.getMapInternal();
        const SL = m.getLayers().getArray().find(l => l !== L && l.getSource && l.getSource() === L.getSource()); if (!SL) return 'no-stroke-layer';
        const c = ol.proj.fromLonLat([131, 36.5]), h = 50000;
        const f = new ol.Feature({ name: '시험해역', geometry: new ol.geom.Polygon([[[c[0] - h, c[1] - h], [c[0] + h, c[1] - h], [c[0] + h, c[1] + h], [c[0] - h, c[1] + h], [c[0] - h, c[1] - h]]]) });
        const old = ns._zoneTrendOf, oldMap = ns._state.activeMap, oldAct = ns._state.active;
        ns._zoneTrendOf = () => 'up'; ns._state.activeMap = Object.assign({}, oldMap, { '시험해역': { stage: '주의보', paletteKey: 'wave', fillAlpha: 0.5, currents: [], upcomings: [], allCurrents: [], allUpcomings: [] } }); ns._state.active = true;
        Z.setActiveStyler(ns._styler);
        try {
          const off = (res) => { const st = SL.getStyleFunction()(f, res); const t = Array.isArray(st) && st.find(x => x && x.getText && x.getText() && x.getText().getText() === '▲'); return t ? t.getText().getOffsetX() : null; };
          return { far: off(5000), near: off(100) };   // 5000m/px → 구역 폭 20px(이름표 숨음) · 100m/px → 1000px(이름표 보임)
        } finally { ns._zoneTrendOf = old; ns._state.activeMap = oldMap; ns._state.active = oldAct; Z.setActiveStyler(oldAct ? ns._styler : null); }
      });
      if (!wasOn) { await page.evaluate(() => document.getElementById('ocean-warn-zone-toggle-btn').click()); await wait(500); }
      if (typeof r === 'string') throw new Error(r);
      assert.equal(r.far, 0, '먼 축척(이름표 숨음) — 세모는 구역 안 ' + JSON.stringify(r));
      assert.ok(r.near > 20, '가까운 축척(이름표 보임) — 세모는 이름 오른쪽 ' + JSON.stringify(r));
    });
    await check('⑩ 즐겨찾기·접은 폴더는 저장된다 — 앱을 다시 열어도 그대로', async () => {
      await click('#om-menu-btn'); await wait(300);
      await click('#om-sidebar [data-om="fav"][data-id="wav"]'); await click('#om-sidebar [data-om="fav"][data-id="surf"]');
      await click('#om-sidebar .om-folder[data-folder="life"] .om-folder-head'); await wait(400);
      let s = await S(); assert.equal(s.folders[0], '즐겨찾기:파고·파향,서핑');
      await load(); await tapOcean(1); await wait(1200); s = await S(); assert.equal(s.mode, true); assert.equal(s.menuBtn, true);
      await click('#om-menu-btn'); await wait(300); s = await S();
      assert.equal(s.mode, true); assert.equal(s.folders[0], '즐겨찾기:파고·파향,서핑');
      const closed = await page.evaluate(() => [...document.querySelectorAll('#om-sidebar .om-folder.closed')].map(f => f.getAttribute('data-folder')));
      assert.deepEqual(closed, ['life']);
    });
    await check('[2026-11-23 점검] 관리자가 막은 기능 — 사이드바 줄이 회색 + 「점검 중」 · 눌러도(스위치·[보기]·미뤄 둔 값) 켜지지 않고 안내 창 · 관리자 모드는 통과 · 풀면 원래대로', async () => {
      // 사이드바가 열린 채 시작(⑩ 끝). 서버 /api 는 404 라 차단 목록은 화면의 적용 함수에 직접 넣는다(실제 앱은 /api/block-status 가 5분마다 넣는다)
      const block = (list) => page.evaluate((l) => { window.applyFeatureBlocks ? window.applyFeatureBlocks(l) : applyFeatureBlocks(l); }, list);
      const row = (id) => page.evaluate((i) => { const b = document.querySelector('#om-sidebar .om-folder:not([data-folder="fav"]) [data-id="' + i + '"]:not(.om-star)'); const r = b.closest('.om-row'); return { blocked: r.classList.contains('om-blocked'), text: r.textContent.replace(/\s+/g, ' ').trim() }; }, id);
      const popup = () => page.evaluate(() => { const p = document.getElementById('blocked-feature-popup') || document.querySelector('.blocked-feature-popup, #feature-blocked-popup'); const shown = !!p && getComputedStyle(p).display !== 'none'; if (p) p.remove(); return shown; });
      await page.evaluate(() => localStorage.removeItem('seagnal_admin_mode'));
      let s = await S(); const wasOn = s.on.slice();
      await block(['ov-wave', 'ov-warn-zone', 'sf-terrain', 'sf-vts', 'sf-accident', 'surfing', 'ls-gubun']); await wait(300);
      for (const id of ['wav', 'zone', 'terr', 'vts', 'accStat', 'surf']) { const r = await row(id); assert.ok(r.blocked && /점검 중/.test(r.text), id + ' ' + JSON.stringify(r)); }
      assert.equal((await row('wind')).blocked, false, '안 막은 줄은 그대로');
      assert.equal(await page.evaluate(() => (window._blockedFeatures || []).includes('ov-warn-active') && window._blockedFeatures.includes('sf-seaway')), true, '한 줄로 합쳐진 항목은 원래 버튼 두 개를 함께 막는다');
      // 끄는 것은 된다 — 켜져 있던 파고를 먼저 끄고, 다시 켜려 하면 막힌다
      if (s.on.includes('wave')) { await sw('wav'); await wait(600); }
      await sw('wav'); await wait(700); s = await S(); assert.ok(!s.on.includes('wave'), '막힌 파고는 켜지지 않는다 ' + JSON.stringify(s.on));
      await sw('zone'); await wait(700); s = await S(); assert.ok(!s.on.includes('ocean-warn-zone-toggle-btn'), JSON.stringify(s.on));
      for (const id of ['terr', 'vts', 'accStat', 'surf']) { await view(id); await wait(900); s = await S(); assert.equal(s.view, '', id + ' 는 열리지 않는다'); assert.equal(s.tab, 'ocean-map-section'); }
      // [보기] 중(스위치는 미뤄 둠)에도 막힌 것은 미뤄 둔 값에 안 들어간다
      await click('#om-menu-btn').catch(() => {}); await wait(200);
      if (!(await S()).open) { await click('#om-menu-btn'); await wait(300); }
      await view('navw'); await wait(1500); assert.equal((await S()).view, 'navw', '안 막은 [보기]는 열린다');
      await click('#om-menu-btn'); await wait(300); await sw('wav'); await wait(300); s = await S(); assert.ok(!s.pending || !s.pending.wav, '막힌 스위치는 미뤄 둔 값에도 안 켜진다 ' + JSON.stringify(s.pending));
      await page.evaluate(() => window.OceanMenu.closeView()); await wait(1300); s = await S(); assert.ok(!s.on.includes('wave'));
      // 관리자 모드 기기는 다른 차단과 같이 그대로 쓴다
      await page.evaluate(() => localStorage.setItem('seagnal_admin_mode', 'true')); await block(['ov-wave', 'sf-terrain']); await wait(300);
      if (!(await S()).open) { await click('#om-menu-btn'); await wait(300); }
      assert.equal((await row('wav')).blocked, false, '관리자 모드에서는 막힌 표시가 없다');
      await page.evaluate(() => localStorage.removeItem('seagnal_admin_mode'));
      // 풀면 원래대로
      await block([]); await wait(300);
      for (const id of ['wav', 'zone', 'terr', 'surf']) assert.equal((await row(id)).blocked, false, id + ' 풀림');
      await sw('wav'); await wait(900); s = await S(); assert.ok(s.on.includes('wave'), '풀린 뒤에는 켜진다 ' + JSON.stringify(s.on));
      await popup();
      if (!(await S()).open) { await click('#om-menu-btn'); await wait(300); }
      void wasOn;
    });
    await check('[2026-11-23 통계] 스위치 켬 1건(끔 0건) · [전체 메뉴] 열기 · 즐겨찾기 담기 · [보기] 한 번 = 1건(관제구역·항로 · 사고 세 갈래, 보던 것 다시 누름은 0건) · 막힌 천기 하위 버튼은 안 켜짐', async () => {
      const used = [];
      await page.route('**/api/usage', (r) => { try { const b = JSON.parse(r.request().postData() || '{}'); used.push(...(b.features || [b.feature])); } catch (e) { /* 본문이 없으면 무시 */ } r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); });
      const take = async () => { await wait(350); return used.splice(0).sort(); };
      if (!(await S()).open) { await click('#om-menu-btn'); await wait(300); }
      await take();
      const buoyOn = (await S()).on.includes('ocean-buoy-toggle-btn');
      if (buoyOn) { await sw('buoy'); await wait(500); assert.deepEqual(await take(), [], '끄는 것은 세지 않는다'); }
      await sw('buoy'); await wait(600); assert.deepEqual(await take(), ['ocean.buoy']);
      await sw('buoy'); await wait(500); assert.deepEqual(await take(), [], '끄는 것은 세지 않는다');
      await click('#om-sidebar [data-om="close"]'); await wait(300); await click('#om-menu-btn'); await wait(300); assert.deepEqual(await take(), ['menu.open']);
      await click('#om-sidebar .om-folder:not([data-folder="fav"]) [data-om="fav"][data-id="buoy"]'); assert.deepEqual(await take(), ['menu.fav_add']);
      await click('#om-sidebar .om-folder:not([data-folder="fav"]) [data-om="fav"][data-id="buoy"]'); assert.deepEqual(await take(), [], '즐겨찾기를 푸는 것은 세지 않는다');
      await view('vts'); await wait(1600); assert.deepEqual(await take(), ['safety.vts'], '관제구역·항로 [보기] 한 번 = 1건(항로 버튼은 조용히)');
      await click('#om-menu-btn'); await wait(300); await take();
      await view('accShip'); await wait(2500); assert.deepEqual(await take(), ['safety.accident.ship'], '사고이력(선박) = 갈래 키 1건(사고정보 버튼은 조용히)');
      await click('#om-menu-btn'); await wait(300); await take();
      await view('accShip'); await wait(800); assert.deepEqual(await take(), [], '보던 것을 다시 누르면 세지 않는다');
      await click('#om-menu-btn'); await wait(300); await take();
      await view('accStat'); await wait(1500); assert.deepEqual(await take(), ['safety.accident.stats']);
      await click('#om-menu-btn'); await wait(300); await take();
      await sw('wind'); assert.deepEqual(await take(), ['ocean.wind'], '[보기] 중 미뤄 둔 스위치도 켠 때 1건');
      await page.evaluate(() => window.OceanMenu.closeView()); await wait(1400); assert.deepEqual(await take(), [], '[끄기] 뒤 지도에 반영할 때는 다시 세지 않는다');
      // 천기 하위 버튼 — 천기가 점검으로 막히면 새 그림을 켜지 않는다(독립 검토 지적)
      await click('#om-menu-btn'); await wait(300); await sw('wx'); await wait(900);
      await page.evaluate(() => { localStorage.removeItem('seagnal_admin_mode'); (window.applyFeatureBlocks || applyFeatureBlocks)(['ov-other-wx']); }); await wait(300);
      const before = await page.evaluate(() => [...document.querySelectorAll('#ocean-overlay-controls .ocean-overlay-btn.active')].map(b => b.id || b.dataset.shrt || b.dataset.layer).sort());
      await page.evaluate(() => { const b = [...document.querySelectorAll('#om-subs [data-om="wx"]')].find(x => !x.classList.contains('active') && !x.classList.contains('om-sub-dead')); if (b) b.click(); }); await wait(900);
      const after = await page.evaluate(() => [...document.querySelectorAll('#ocean-overlay-controls .ocean-overlay-btn.active')].map(b => b.id || b.dataset.shrt || b.dataset.layer).sort());
      assert.deepEqual(after, before, '막힌 천기의 하위 버튼을 눌러도 켜지지 않는다');
      await page.evaluate(() => (window.applyFeatureBlocks || applyFeatureBlocks)([])); await wait(200);
      await page.evaluate(() => { const p = document.getElementById('blocked-feature-popup'); if (p) p.remove(); });
      await page.unroute('**/api/usage');
      if (!(await S()).open) { await click('#om-menu-btn'); await wait(300); }
    });
    await check('⑫ 시험 창구 setMode(false) → 옛 화면(보던 화면 닫힘 · 탭 4개 · 버튼 줄 다시 보임) — 옛 화면을 보는 다른 시험들이 쓰는 길', async () => {
      await view('terr'); await wait(1400); assert.equal((await S()).view, 'terr');
      await page.evaluate(() => window.OceanMenu.setMode(false)); await wait(900); const s = await S();
      assert.equal(s.mode, false); assert.equal(s.tab, 'ocean-map-section'); assert.equal(s.menuBtn, false); assert.equal(s.rail, true);
      assert.deepEqual(s.tabs, ['특보정보', '해양종합정보', '해양안전생활', '뉴스·공지·어황']); assert.ok(!/om-/.test(s.cls), s.cls); assert.equal(s.secTop, 0);
      assert.ok(!s.on.includes('ocean-terrain-toggle-btn'), JSON.stringify(s.on));
    });
    await check('[2026-11-23] 새 모드를 끄면 진북 정렬 버튼이 다시 보이고 고정이 풀린다 · 태풍 「해역표출 강제(디버그)」는 화면·코드에 없다 · 범례 아래 참고 문구는 유럽(ECMWF)·일본(JMA)만 남김', async () => {
      const fs = require('fs');
      assert.deepEqual(await page.evaluate(() => { const b = document.getElementById('ocean-northup-btn'); return [b.offsetParent !== null, b.classList.contains('northup-locked')]; }), [true, false]);
      assert.equal(await page.evaluate(() => !!document.getElementById('tphn-dbg-row')), false);
      const src = fs.readFileSync(path.join(root, 'client/js/typhoon/ocean_typhoon.js'), 'utf8');
      assert.ok(!/_debugKorea|tphn-dbg|해역표출 강제/.test(src) && !/tphn-dbg|해역표출 강제/.test(fs.readFileSync(path.join(root, 'client/index2.html'), 'utf8')));
      assert.ok(src.includes("var KEEP_NOTE = { ecmwf: true, jma: true };") && src.includes("if (!KEEP_NOTE[_src] && !extra) { el.textContent = ''; el.style.display = 'none'; return; }"), '유럽(ECMWF)·일본(JMA)만 출처 줄을 남긴다');
    });
    await check('[2026-11-24 진북 고정] 앱을 켜고 한참(7.5초) 뒤에 해양종합정보를 처음 열어도 고정이 걸린다 · 지도가 돌아가도 곧바로 북쪽이 위로', async () => {
      // 종전에는 지도가 만들어지기를 6초만 기다리고 포기해, 다른 탭에 오래 있다 오면 두 손가락 회전이 살아 있었다(사용자 「고정이 풀리는경우가 있네?」)
      await load();
      assert.equal(await page.evaluate(() => !!(window.getOceanMap && window.getOceanMap())), false, '이 탭을 열기 전에는 지도가 없다(그래야 이 시험이 뜻이 있다)');
      // 지도가 없는 동안에는 숨은 진북 버튼을 누르지 않는다 — 그 가짜 누름이 문서까지 올라가 특보정보 탭의 하위탭 줄을 닫았다
      //   (독립 검토 2026-11-24: 종전 3초에 18번. 해양종합정보를 열기 전에는 「해상일기도」 하위탭 줄이 계속 닫혔다)
      await page.evaluate(() => { window.__northClicks = 0; document.getElementById('ocean-northup-btn').addEventListener('click', () => { window.__northClicks++; }); });
      await wait(7500);
      assert.equal(await page.evaluate(() => window.__northClicks), 0, '지도가 생기기 전에는 진북 버튼을 한 번도 누르지 않는다');
      await tapOcean(1); await wait(2500);
      const r = await page.evaluate(() => { const m = window.getOceanMap(), b = document.getElementById('ocean-northup-btn'), v = m.getView();
        const rot = m.getInteractions().getArray().filter(i => i instanceof ol.interaction.PinchRotate || i instanceof ol.interaction.DragRotate).map(i => i.getActive());
        v.setRotation(0.6); const after = v.getRotation();
        return { locked: b.classList.contains('northup-locked'), rot, after, ls: localStorage.getItem('oceanMap.northUp.locked') }; });
      assert.equal(r.locked, true, JSON.stringify(r)); assert.ok(r.rot.length >= 1 && r.rot.every(x => x === false), '회전 손짓이 꺼져 있다 ' + JSON.stringify(r.rot));
      assert.equal(r.after, 0, '각도가 들어와도 곧바로 0'); assert.equal(r.ls, null, '고정은 저장하지 않는다');
      // 다른 탭에 갔다 와도 그대로 — 진북 고정도, 켜 둔 기능도
      //   (독립 검토에서 발견: 종전에는 특보정보 탭에 다녀오면 켜 둔 기상부이 등이 전부 꺼졌다 — life_safety.js 가 어느 탭에서 오든 「해양안전에서 켠 것 끄기」를 돌렸다)
      await page.evaluate(() => { const b = document.getElementById('ocean-buoy-toggle-btn'); if (!b.classList.contains('active')) b.click(); }); await wait(700);
      assert.equal(await page.evaluate(() => document.getElementById('ocean-buoy-toggle-btn').classList.contains('active')), true, '기상부이를 켰다');
      await page.evaluate(() => window.switchMainTab('weather-group')); await wait(500); await tapOcean(1); await wait(900);
      assert.equal(await page.evaluate(() => document.getElementById('ocean-northup-btn').classList.contains('northup-locked')), true);
      assert.equal(await page.evaluate(() => document.getElementById('ocean-buoy-toggle-btn').classList.contains('active')), true, '특보정보 탭에 다녀와도 켜 둔 기상부이가 그대로다');
      await page.evaluate(() => { const b = document.getElementById('ocean-buoy-toggle-btn'); if (b.classList.contains('active')) b.click(); }); await wait(300);
    });
    await check('[2026-11-24 다시 켬] 특보구역·현황을 켠 채 앱을 다시 켜면 선만이 아니라 현황 색칠도 함께 켜진다 · 배경은 해안도 · 끄면 원래 배경', async () => {
      // 종전: 특보구역 버튼만 저장값으로 되살아나고 색칠 버튼은 꺼진 채였다(사용자 「그리기만 되어있고 특보 색칠이 안된채로」 — 새로고침으로 매번 재현)
      await page.evaluate(() => localStorage.setItem('seagnal_warn_zone_visible', 'true'));
      await load(); await tapOcean(1);
      await page.waitForFunction(() => document.getElementById('ocean-warn-zone-toggle-btn').classList.contains('active'), null, { timeout: 15000 });
      await wait(600);
      // 이 시험 서버에는 특보 자료가 없어(/api 404) 색칠 버튼이 「특보 없음」으로 숨거나 잠겨 있다 — 자료가 막 도착한 것처럼 버튼을 보이게 하고 누름을 받게 한다
      const r0 = await page.evaluate(() => { const a = document.getElementById('ocean-warn-active-toggle-btn'); return { on: a.classList.contains('active'), shown: a.style.display !== 'none' }; });
      await page.evaluate(() => { const a = document.getElementById('ocean-warn-active-toggle-btn'); window.__healClicks = 0;
        a.addEventListener('click', () => { window.__healClicks++; a.classList.add('active'); }, true); a.classList.remove('warn-active-disabled'); a.style.display = 'none'; });
      await wait(200);
      await page.evaluate(() => { document.getElementById('ocean-warn-active-toggle-btn').style.display = ''; });   // 버튼이 나타남 → 감시가 다시 불린다
      await wait(900);
      const r = await page.evaluate(() => ({ clicks: window.__healClicks, on: document.getElementById('ocean-warn-active-toggle-btn').classList.contains('active'), base: window.oceanGetBasemap() }));
      assert.ok(r0.on || r.clicks === 1, '색칠 버튼을 한 번 대신 눌렀다 ' + JSON.stringify([r0, r])); assert.equal(r.on, true); assert.equal(r.base, 'coast', '배경은 해안도');
      await wait(700); assert.ok((await page.evaluate(() => window.__healClicks)) <= 1, '되풀이해 누르지 않는다');
      // 특보가 전부 해제돼 버튼이 사라졌다 다시 나타나면(다시 발효) 색칠도 다시 켠다 · 관리자 점검으로 막혀 있으면 켜지 않는다(독립 검토 2026-11-24)
      await page.evaluate(() => { const a = document.getElementById('ocean-warn-active-toggle-btn'); a.classList.remove('active'); a.style.display = 'none'; }); await wait(250);
      await page.evaluate(() => { document.getElementById('ocean-warn-active-toggle-btn').style.display = ''; }); await wait(900);
      assert.equal(await page.evaluate(() => window.__healClicks), 2, '다시 나타나면 한 번 더 켠다');
      await page.evaluate(() => { const a = document.getElementById('ocean-warn-active-toggle-btn'); a.classList.remove('active'); a.style.display = 'none'; localStorage.removeItem('seagnal_admin_mode'); window._blockedFeatures = ['ov-warn-zone', 'ov-warn-active']; }); await wait(250);
      await page.evaluate(() => { document.getElementById('ocean-warn-active-toggle-btn').style.display = ''; }); await wait(900);
      assert.equal(await page.evaluate(() => window.__healClicks), 2, '점검으로 막혀 있으면 색칠을 켜지 않는다');
      await page.evaluate(() => { window._blockedFeatures = []; });
      await page.evaluate(() => localStorage.removeItem('seagnal_warn_zone_visible'));
    });
    await check('[2026-12-26 진하기] 바다 구역 — 주의보는 연하게(0.34 · 빗금 없음) · 경보는 0.42 + 붉은 대각선 빗금 한 방향 + 짙은 굵은 테두리 · 발효 전은 칠 없이 점선 테두리 + 진한 점 — 범례만이 아니라 지도 그림으로 본다', async () => {
      // 사용자 2026-12-26: 「주의보와 경보는 진하기로 구분했으면 좋겠고」 · 「폴리곤 색상은 입히지 않되 … 발 효전이라는 느낌을」 · 「풍랑의 경우에는 안에 점을 반영하고」 · 「너무 점이 많은 것 같기도」(→ 연한 점) · 2026-12-27 「점을 좀 더 진하게」(→ 시안 「2안 진하고 조금 크게」 — 간격은 그대로) · 색 「맞바꾼 색을 원한거야」(풍랑 = 남색)
      // 경보는 같은 날 낮 다시 정함: 「경보 색상이 좀 진한것 같은데 … 지금은 너무 진한 것 같아.」 → 「진하기 42%에 빗금으로하자.」 · 「대각선 하나만」(새벽~낮에는 0.82 단색이었다)
      // 2026-11-24 ~ 12-25 에는 경보 ✕ 격자·주의보 한 방향 빗금이었다. 그때 시험은 범례(CSS)만 보다가 지도에 ✕ 가 한 번도 안 그려진 것을 놓쳤다 — 그래서 지도 그림을 본다
      const r = await page.evaluate(() => {
        // 이 시험 서버는 구역 자료(/api/warn-zones)가 없어, 구역 그림 하나를 직접 만들어 그리는 함수(_styler)에 넣는다
        const ns = window.OceanWarnActive; if (!ns || !ns._styler || typeof ol === 'undefined') return 'no-feature';
        const f = new ol.Feature({ geometry: new ol.geom.Polygon([[[0, 0], [0, 1000], [1000, 1000], [1000, 0], [0, 0]]]), name: '시험구역' });
        const name = (window.OceanWarnZone && window.OceanWarnZone.getMainZoneName(f)) || '시험구역', st = ns._state, keep = st.activeMap[name], wasActive = st.active;
        const dpr = window.devicePixelRatio || 1, c = (x) => String(x).replace(/\s/g, '');
        const sample = (stage) => {
          st.active = true; st.activeMap[name] = { paletteKey: 'wave', stage, fillAlpha: ns._const.STAGE_FILL_ALPHA[stage], allCurrents: [], allUpcomings: [] };
          const sty = ns._styler(f, 'main'), arr = Array.isArray(sty) ? sty : [sty];
          const fill = arr.map(s => s.getFill && s.getFill()).filter(Boolean)[0], sk = arr.map(s => s.getStroke && s.getStroke()).filter(Boolean)[0], pat = fill && fill.getColor();
          const out = { stroke: c(sk.getColor()), width: sk.getWidth(), dash: sk.getLineDash() || null, fill: typeof pat === 'string' ? c(pat) : null };
          if (pat && typeof pat !== 'string') {
            // 무늬를 두 칸(18px)만큼 칠해 본다 — 점이 찍힌 자리의 넓이·진하기·색
            const n = Math.round(18 * dpr), cv = document.createElement('canvas'); cv.width = cv.height = n; const x = cv.getContext('2d'); x.fillStyle = pat; x.fillRect(0, 0, n, n);
            const d = x.getImageData(0, 0, n, n).data; let on = 0, maxA = 0, best = null;
            for (let k = 0; k < d.length; k += 4) { if (d[k + 3] > 0) on++; if (d[k + 3] > maxA) { maxA = d[k + 3]; best = [d[k], d[k + 1], d[k + 2]]; } }
            out.pattern = { share: Math.round(on / (n * n) * 100), maxA, best, corner: d[3] };
            // 빗금 무늬(경보)를 볼 자리 — 바탕 두 곳(「\」 방향 선이 있다면 지날 자리) · 「/」 방향 선 위 두 곳. 타일 14px(ocean_warn_active3.js _stripeFillPattern)
            const px = (cx, cy) => Array.from(x.getImageData(Math.floor(cx * dpr), Math.floor(cy * dpr), 1, 1).data);
            out.pattern.at = { base: px(4.5, 4.5), base2: px(10.5, 10.5), line: px(9.5, 4.5), line2: px(4.5, 9.5) };
          }
          return out;
        };
        const warn = sample('경보'), adv = sample('주의보'), up = sample('upcoming');
        if (keep) st.activeMap[name] = keep; else delete st.activeMap[name]; st.active = wasActive;
        return { warn, adv, up, dpr };
      });
      if (r === 'no-feature') throw new Error('특보 현황 모듈이 없다');
      assert.ok(r.adv.fill === 'rgba(30,64,175,0.34)' && !r.adv.pattern && r.adv.dash === null && r.adv.width === 1.5 && r.adv.stroke === 'rgba(30,64,175,0.95)', '주의보: 연한 남색 단색 + 가는 실선 ' + JSON.stringify(r.adv));
      assert.ok(r.warn.fill === null && r.warn.pattern && r.warn.dash === null && r.warn.width === 2.6 && r.warn.stroke === 'rgb(23,37,84)', '경보: 무늬 칠 + 짙은 굵은 실선 ' + JSON.stringify(r.warn));
      const w = r.warn.pattern.at, isBase = (q) => Math.abs(q[0] - 30) <= 6 && Math.abs(q[1] - 64) <= 6 && Math.abs(q[2] - 175) <= 6 && Math.abs(q[3] - 107) <= 4;
      assert.ok(isBase(w.base) && isBase(w.base2), '경보 바탕은 남색 0.42(107) — 「\\」 방향 선은 없다(대각선 하나만) ' + JSON.stringify(w));
      assert.ok(w.line[3] >= 150 && w.line2[3] >= 150 && w.line[0] > w.line[2] && w.line[0] > 120, '경보 빗금은 「/」 방향의 붉은 선 ' + JSON.stringify(w));
      const p = r.up.pattern;
      assert.ok(r.up.fill === null && p && JSON.stringify(r.up.dash) === '[7,5]' && r.up.width === 2.3 && r.up.stroke === 'rgba(30,64,175,0.98)', '발효 전: 단색 칠이 없고 점선 테두리 ' + JSON.stringify(r.up));
      assert.ok(p.share > 0 && p.share <= 12 && p.corner === 0 && p.maxA >= 230 && p.best[2] > p.best[0] + 40, '발효 전 점무늬: 바탕은 비고(칠 없음) 점은 작고 진한 남색 ' + JSON.stringify(p));
    });
    await check('[2026-12-27 범례] 휴대폰 범례는 작게(「바다」「육지」 글 없음 · 색 칸 18×12) · 축척 막대를 가리지 않는다 · PC 화면은 종전 크기', async () => {
      // 사용자 2026-12-27: 「범례의 크기가 좀 큰 것 같은데 … 여백이나 줄간격을 줄여서 범례를 조금 컴팩트하게」 → 시안 여섯 가지 → 「가장 작게로 진행하고,
      //   지금 범례가 범례 뒤쪽에 있는 그 크기 축적 가늠할 수 있는 부분을 가리고 있는데 가리지 않도록 해줘.」 종전: 두 줄 183×102, 범례가 축척 막대 위쪽 12px 을 덮었다
      await load(); await tapOcean(1);
      await page.waitForFunction(() => [...document.querySelectorAll('.ol-scale-line')].some((e) => e.getBoundingClientRect().width > 0), null, { timeout: 15000 });
      const r = await page.evaluate(() => {
        // 이 시험 서버는 특보 자료가 없다 — 풍랑·태풍 특보가 한 곳씩 걸린 것처럼 넣고 범례를 그리게 한다(두 줄)
        const ns = window.OceanWarnActive, st = ns._state, lg = document.getElementById('ocean-warn-active-legend'), disp = lg.style.display;
        const fake = (t) => ({ paletteKey: t === '풍랑경보' ? 'wave' : 'typhoon', stage: '경보', fillAlpha: 0.42, currents: [{ warnType: t }], upcomings: [], allCurrents: [], allUpcomings: [] });
        st.activeMap['시험범례1'] = fake('풍랑경보'); st.activeMap['시험범례2'] = fake('태풍경보');
        ns._renderLegend(); lg.style.display = '';
        const R = (e) => { const b = e.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
        const sc = [...document.querySelectorAll('.ol-scale-line')].find((e) => e.getBoundingClientRect().width > 0);
        const m = () => ({ lg: R(lg), sc: R(sc), rows: lg.querySelectorAll('tbody tr[data-type]').length, note: lg.querySelectorAll('tr.wal-note').length, where: getComputedStyle(lg.querySelector('.wal-where')).display, sw: R(lg.querySelector('.wal-swatch')) });
        const phone = m();
        document.body.classList.add('pc-mode'); const pc = m(); document.body.classList.remove('pc-mode');
        delete st.activeMap['시험범례1']; delete st.activeMap['시험범례2']; lg.style.display = disp; ns._renderLegend();
        return { phone, pc };
      });
      const p = r.phone;
      assert.ok(p.rows === 2 && p.where === 'none' && p.sw.w === 18 && p.sw.h === 12 && p.lg.w > 100 && p.lg.w <= 146 && p.lg.h > 40 && p.lg.h <= 64 + p.note * 14, '휴대폰 범례가 작다(종전 두 줄 183×102 — 이 시험 서버는 육지 현황을 못 받아 「자료 지연」 알림 줄이 한 줄 더 붙는다) ' + JSON.stringify(p));
      assert.ok(p.sc.h >= 10 && p.lg.r > p.sc.l && p.lg.l < p.sc.r, '범례와 축척 막대는 가로로는 겹치는 자리다(그래야 위아래 확인이 뜻이 있다) ' + JSON.stringify(p));
      assert.ok(p.lg.b <= p.sc.t - 3, '범례 아래쪽이 축척 막대 위쪽보다 위에 있다 ' + JSON.stringify({ lg: p.lg, sc: p.sc }));
      assert.ok(r.pc.where !== 'none' && r.pc.sw.w === 24 && r.pc.sw.h === 16 && r.pc.lg.h >= 90, 'PC 화면은 종전 크기 · 「바다」 글이 보인다 ' + JSON.stringify(r.pc));
    });
    await check('화면 오류 없음', async () => { assert.deepEqual(errors, []); });
  } catch (e) { console.error('❌ 시험 준비 실패', e.message); fail++; }
  finally { if (browser) await browser.close(); if (server) server.close(); }
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
