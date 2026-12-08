/**
 * ============================================================================
 * 파일명: local_server/scripts/test_safe_area_inset.js
 * 역할  : 휴대폰 아래 시스템 바(3버튼 내비게이션 바·제스처 바·삼성 폴더블/태블릿 작업표시줄)가
 *         앱 화면의 버튼·글자를 덮지 않는지 실제 Chromium 으로 index2.html 전체를 띄워 잰다.
 *         앱(MainActivity)이 넣는 CSS 변수 --safe-area-inset-* 를 시험이 대신 넣어 바 두께를 흉내 낸다.
 *         ① 대조 — 변수를 넣지 않으면(종전 앱) 하단 메인탭 글자가 바 자리에 들어간다(이 시험이 겹침을 잡는다는 증거)
 *         ② 메인탭·서브탭 화면마다 바 자리(화면 아래 B px)에 걸친 고정 버튼·글자가 없다 — 제스처 24px · 3버튼 48px · 폴더블 작업표시줄 64px
 *         ③ 앱이 바 두께를 바꾸면('seagnal-safe-area' 이벤트) 메인탭 높이 변수 --main-tab-height 가 따라 바뀐다
 *         ④ AI 챗봇 창 · 게시글 상세(긴 글, 댓글 입력칸) · 아래쪽 안내 띠(토스트)가 바 자리에 걸치지 않는다
 *         ⑤ 글자 검사 — client 코드에 env(safe-area-inset-*) 만 홀로 쓴 곳이 없다(앱 값이 먼저: var(--safe-area-inset-*, env(…)))
 *         ⑥ 글자 검사 — MainActivity 가 네 변수를 넣고 이벤트를 쏜다 · index2_patch.js 가 그 이벤트를 듣는다
 * 사용자 2026-12-08: 폴더블 펼침 사진(작업표시줄이 메인탭을 가림) — 「스와이프 형식과 하단 네비게이션바 형식의 경우 모두 고려해서
 *   각 페이지 ui별로 발생가능성 검토해」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상     : client/index2.html · client/style.css · client/js/core/index2_patch.js(updateSubTabsBottomPosition) ·
 *                    client/js/ai-chat/ai_chat.js(fitChat·_safeArea) · android/.../MainActivity.java(installSafeAreaInsets·pushSafeAreaInsets)
 *  - 서버          : 자체 express(임의 포트) — /api/promo(/:id) 는 시험 자료, 그 밖의 /api 는 404, 127.0.0.1 밖 요청은 끊는다.
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사.
 * [실행] NODE_PATH=/opt/node-tools/node_modules:/home/user/SEAGNAL/local_server/node_modules node local_server/scripts/test_safe_area_inset.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert'), express = require('express'), { chromium } = require('playwright-core');
const root = path.join(__dirname, '../..');

const BODY = Array.from({ length: 30 }, (_, i) => '<p>' + (i + 1) + '. 긴 글 시험 — 댓글 입력칸이 아래 시스템 바에 가리지 않는지 본다.</p>').join('');
const POSTS = { 1: { id: 1, title: '긴 글', createdAt: '2026.12.08 10:00', views: 1, content: BODY, format: 'md', allowComments: true, attachments: [] } };

let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn [연계] ← 아래 시나리오 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

/**
 * 앱이 하듯 바 두께를 CSS 변수로 넣고 'seagnal-safe-area' 이벤트를 쏜다(MainActivity.pushSafeAreaInsets 와 같은 일).
 * @param {Page} page @param {number} top 상태표시줄 두께 @param {number} bottom 아래 시스템 바 두께
 */
const setInsets = (page, top, bottom) => page.evaluate(([t, b]) => {
    const st = document.documentElement.style;
    st.setProperty('--safe-area-inset-top', t + 'px'); st.setProperty('--safe-area-inset-bottom', b + 'px');
    st.setProperty('--safe-area-inset-left', '0px'); st.setProperty('--safe-area-inset-right', '0px');
    window.dispatchEvent(new Event('seagnal-safe-area'));
}, [top, bottom]);

/**
 * 화면 아래 B px(바 자리)에 걸친 「고정된」 버튼·글자를 찾는다.
 * 고정 = 스크롤 칸을 거치지 않고 position:fixed/sticky 조상에 매달린 것. 넘침을 자르는 조상 밖(접힌 목록)·다른 겹창에 가려진 것은 뺀다.
 * 스크롤 칸은 끝까지 내렸을 때 마지막 내용이 바 자리에 들어가면 걸린 것으로 본다.
 * @returns {Promise<Array<{el:string,text:string,over:number}>>} over = 바 자리로 들어간 px
 */
const measure = (page, B) => page.evaluate((B) => {
    const H = innerHeight, W = innerWidth, limit = H - B + 0.5;
    const shown = (el) => { for (let e = el; e && e !== document.documentElement; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; } const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
    const scroller = (e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 2;
    const leaf = (el) => { if (/^(BUTTON|A|INPUT|SELECT|TEXTAREA|IMG|SVG|I|LABEL)$/i.test(el.tagName)) return true; for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) return true; return false; };
    const clip = (el) => { const r = el.getBoundingClientRect(); let t = r.top, b = r.bottom, l = r.left, rt = r.right;
        for (let e = el.parentElement; e && e !== document.documentElement; e = e.parentElement) { const cs = getComputedStyle(e);
            if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { const q = e.getBoundingClientRect(); t = Math.max(t, q.top); b = Math.min(b, q.bottom); l = Math.max(l, q.left); rt = Math.min(rt, q.right); if (b - t < 1 || rt - l < 1) return null; }
            if (cs.position === 'fixed') break; }
        return { top: t, bottom: b, left: l, right: rt }; };
    const name = (el) => { let s = el.tagName.toLowerCase() + (el.id ? '#' + el.id : el.classList.length ? '.' + [...el.classList].slice(0, 2).join('.') : ''); const p = el.parentElement && el.parentElement.closest('[id]'); return (p ? '#' + p.id + ' ' : '') + s; };
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
        if (!leaf(el) || !shown(el)) continue;
        let fixed = null;
        for (let e = el; e && e !== document.body; e = e.parentElement) { const pos = getComputedStyle(e).position; if (pos === 'fixed' || pos === 'sticky') { fixed = e; break; } if (e !== el && scroller(e)) break; }
        if (!fixed) continue;
        const r = clip(el); if (!r || !(r.bottom > limit && r.top < H - 1 && r.right > 0 && r.left < W)) continue;
        const cx = Math.min(W - 1, Math.max(0, (r.left + r.right) / 2)), cy = Math.min(H - 1, (r.top + Math.min(r.bottom, H)) / 2), hit = document.elementFromPoint(cx, cy);
        if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) continue;
        out.push({ el: name(el), text: (el.innerText || '').trim().slice(0, 20), over: Math.round(r.bottom - (H - B)) });
    }
    for (const s of document.querySelectorAll('body *')) {
        if (!shown(s) || !scroller(s)) continue;
        const sr = s.getBoundingClientRect(); if (sr.bottom <= limit || sr.top >= H) continue;
        const prev = s.scrollTop; s.scrollTop = s.scrollHeight;
        let maxB = -1, who = null;
        for (const c of s.querySelectorAll('*')) { if (!leaf(c) || !shown(c)) continue; const r = clip(c); if (r && r.bottom > maxB && r.top < sr.bottom) { maxB = r.bottom; who = c; } }
        s.scrollTop = prev;
        if (who && maxB > limit && maxB <= Math.min(sr.bottom, H) + 1) out.push({ el: name(s) + ' (끝까지 내림) → ' + name(who), text: (who.innerText || '').trim().slice(0, 20), over: Math.round(maxB - (H - B)) });
    }
    return out;
}, B);

(async () => {
    let browser, server;
    try {
        // ⑤ 글자 검사 — 브라우저 없이
        await check('⑤ client 코드에 env(safe-area-inset-*) 만 홀로 쓴 곳이 없다(앱 값이 먼저 — var(--safe-area-inset-*, env(…)))', async () => {
            const files = [];
            const walk = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) { if (!/^(mockups|tide_data|images|assets)$/.test(n.name)) walk(p); } else if (/\.(js|css|html)$/.test(n.name)) files.push(p); } };
            walk(path.join(root, 'client'));
            const bad = [];
            for (const f of files) {
                const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
                src.split('\n').forEach((line, i) => {
                    const code = line.replace(/(^|[^:'"`])\/\/.*$/, '$1');   // 줄 끝 // 주석(주소의 // 는 남김)
                    const all = (code.match(/env\(\s*safe-area-inset-(top|bottom|left|right)/g) || []).length;
                    const wrapped = (code.match(/var\(--safe-area-inset-(top|bottom|left|right),\s*env\(\s*safe-area-inset-\1/g) || []).length;
                    if (all > wrapped) bad.push(path.relative(root, f) + ':' + (i + 1));
                });
            }
            assert.deepStrictEqual(bad, []);
        });
        await check('⑥ MainActivity 가 --safe-area-inset-* 네 개를 넣고 seagnal-safe-area 를 쏜다 · index2_patch.js 가 듣는다 · AI 챗봇 창도 듣는다', async () => {
            const java = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/seagnal/app/MainActivity.java'), 'utf8');
            for (const side of ['top', 'right', 'bottom', 'left']) assert.ok(java.includes("'--safe-area-inset-" + side + "'"), side);
            assert.ok(/new Event\('seagnal-safe-area'\)/.test(java) && /installSafeAreaInsets\(webView\);/.test(java) && /pushSafeAreaInsets\(view\);/.test(java), 'MainActivity 연결');
            assert.ok(/WindowInsetsCompat\.Type\.systemBars\(\) \| WindowInsetsCompat\.Type\.displayCutout\(\)/.test(java), '시스템 바 + 카메라 구멍(키보드는 넣지 않는다)');
            const patch = fs.readFileSync(path.join(root, 'client/js/core/index2_patch.js'), 'utf8');
            assert.ok(/addEventListener\('seagnal-safe-area', updateSubTabsBottomPosition\)/.test(patch), 'index2_patch.js');
            const chat = fs.readFileSync(path.join(root, 'client/js/ai-chat/ai_chat.js'), 'utf8');
            assert.ok(/addEventListener\('seagnal-safe-area', _onVV\)/.test(chat), 'ai_chat.js');
        });

        const app = express();
        app.get('/api/promo', (req, res) => res.json([]));
        app.get('/api/promo/:id', (req, res) => POSTS[req.params.id] ? res.json(POSTS[req.params.id]) : res.status(404).json({}));
        app.get('/api/reactions', (req, res) => res.json({ heartCount: 0, thumbsCount: 0, wowCount: 0, myReaction: null }));
        app.get('/api/comments', (req, res) => res.json([]));
        app.get('/', (req, res) => res.sendFile(path.join(root, 'client/index2.html')));
        app.use(express.static(path.join(root, 'client')));
        app.use('/api', (req, res) => res.status(404).json({ ok: false }));
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        browser = await chromium.launch({ ...((process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE) ? { executablePath: process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE } : {}), headless: true, args: ['--no-sandbox'] });

        /** 새 기기로 앱을 띄우고 첫 겹창(점검·공지·설문 등)을 치운다. @returns {Promise<Page>} */
        const open = async (w, h) => {
            const ctx = await browser.newContext({ viewport: { width: w, height: h }, timezoneId: 'Asia/Seoul' }), page = await ctx.newPage();
            await page.route('**/*', (r) => r.request().url().startsWith(base) ? r.continue() : r.abort());
            await page.addInitScript(() => { try { localStorage.setItem('seagnal_device_id', 'test-device'); localStorage.setItem('seagnal_admin_mode', 'true'); } catch (e) { /* 저장소 없음 */ } });
            await page.goto(base + '/');
            await page.waitForFunction(() => typeof window.switchMainTab === 'function' && typeof window.openPromoDetail === 'function');
            await page.waitForTimeout(1200);
            await page.evaluate(() => ['server-maintenance-popup', 'network-error-popup', 'splash-screen', 'main-notice-popup', 'zone-guide-popup', 'survey-user-popup'].forEach((id) => { const e = document.getElementById(id); if (e) e.remove(); }));
            return page;
        };
        /** 메인탭(보이는 것 전부)·서브탭(펼쳐서 하나씩)을 돌며 바 자리에 걸친 것을 모은다. @returns {Promise<string[]>} */
        const sweepTabs = async (page, B) => {
            const found = [];
            const note = async (where) => { for (const x of await measure(page, B)) found.push(where + ' — ' + x.el + ' 「' + x.text + '」 ' + x.over + 'px'); };
            const mains = await page.$$eval('#bottom-tab-bar .tab-btn', (bs) => bs.filter((b) => b.offsetWidth).map((b) => b.dataset.target));
            for (const m of mains) {
                await page.evaluate((m) => document.querySelector('#bottom-tab-bar .tab-btn[data-target="' + m + '"]').click(), m);
                await page.waitForTimeout(500); await note(m);
                const subs = await page.$$eval('.bottom-sub-tabs.sub-tabs-visible .sub-tab-btn', (bs) => bs.length);
                if (subs) await note(m + ' (서브탭 펼침)');
                for (let i = 0; i < subs; i++) {
                    await page.evaluate(([m, i]) => { let n = document.querySelector('.bottom-sub-tabs.sub-tabs-visible'); if (!n) { document.querySelector('#bottom-tab-bar .tab-btn[data-target="' + m + '"]').click(); n = document.querySelector('.bottom-sub-tabs.sub-tabs-visible'); } n.querySelectorAll('.sub-tab-btn')[i].click(); }, [m, i]);
                    await page.waitForTimeout(500); await note(m + ' 서브탭 ' + i);
                }
            }
            return found;
        };

        const p = await open(412, 915);
        await check('① 대조: 바 두께를 알려 주지 않으면(종전 앱) 하단 메인탭 글자가 3버튼 바(48px) 자리에 들어간다 — 이 시험이 겹침을 잡는다', async () => {
            const r = await measure(p, 48);
            assert.ok(r.some((x) => /#bottom-tab-bar/.test(x.el) && x.text), JSON.stringify(r));
        });
        await check('③ 바 두께를 알려 주면 메인탭이 그만큼 커지고 --main-tab-height 가 따라 바뀐다(창 크기는 그대로라 resize 가 안 온다)', async () => {
            const before = await p.evaluate(() => document.getElementById('bottom-tab-bar').offsetHeight);
            await setInsets(p, 32, 48); await p.waitForTimeout(100);
            const after = await p.evaluate(() => [document.getElementById('bottom-tab-bar').offsetHeight, getComputedStyle(document.documentElement).getPropertyValue('--main-tab-height').trim()]);
            assert.equal(after[0], before + 48, JSON.stringify({ before, after }));
            assert.equal(after[1], after[0] + 'px');
        });
        for (const [w, h, B, label] of [[412, 915, 48, '3버튼 내비게이션 바 48px'], [412, 915, 24, '제스처 바 24px'], [720, 830, 64, '폴더블 펼침·태블릿 작업표시줄 64px']]) {
            await check('② 메인탭·서브탭 화면마다 ' + label + '(' + w + 'x' + h + ') 자리에 걸친 버튼·글자가 없다', async () => {
                const pg = w === 412 && B === 48 ? p : await open(w, h);
                await setInsets(pg, 32, B); await pg.waitForTimeout(100);
                const found = await sweepTabs(pg, B);
                if (pg !== p) await pg.context().close();
                assert.deepStrictEqual(found, []);
            });
        }
        await check('④-1 AI 챗봇 창: 입력칸·보내기 단추가 3버튼 바(48px) 위에 있다', async () => {
            await setInsets(p, 32, 48);
            await p.evaluate(() => document.getElementById('nryaFab').click());
            await p.waitForFunction(() => document.getElementById('nryaChatWrap') && document.getElementById('nryaChatWrap').classList.contains('nrya-open'));
            await p.waitForTimeout(400);
            const r = await p.evaluate(() => { const b = (id) => document.getElementById(id).getBoundingClientRect(); return { input: b('nryaChatInput').bottom, send: b('nryaChatSend').bottom, card: document.querySelector('#nryaChatWrap .nrya-chat').getBoundingClientRect(), H: innerHeight }; });
            assert.ok(r.input <= r.H - 48 && r.send <= r.H - 48 && r.card.bottom <= r.H - 48, JSON.stringify(r));
            assert.ok(r.card.top >= 32, '위는 상태표시줄 아래 ' + JSON.stringify(r.card));
            await p.evaluate(() => document.getElementById('nryaChatX').click()); await p.waitForTimeout(300);
        });
        await check('④-2 게시글 상세(긴 글): 댓글 입력칸이 3버튼 바(48px) 위에 있다', async () => {
            await p.evaluate(() => { window.switchMainTab('promo-section'); window.openPromoDetail(1); });
            await p.waitForFunction(() => !document.getElementById('promo-detail-modal').classList.contains('hidden') && document.getElementById('promo-detail-title').textContent === '긴 글');
            await p.waitForTimeout(500);
            const r = await p.evaluate(() => ({ box: document.querySelector('#promo-detail-modal .promo-modal-content').getBoundingClientRect().bottom, H: innerHeight }));
            assert.ok(r.box <= r.H - 48, JSON.stringify(r));
            assert.deepStrictEqual(await measure(p, 48), []);
            await p.evaluate(() => window.closePromoDetail());
        });
        await check('④-3 아래쪽 안내 띠(뒤로가기 종료·관심해역 설정 완료)는 바 두께만큼 올라가 메인탭을 덮지 않는다', async () => {
            const r = await p.evaluate(() => ['back-exit-toast', 'zone-setup-done-toast'].map((k) => { const el = document.createElement('div'); if (k === 'back-exit-toast') el.id = k; else el.className = k; el.textContent = '시험'; document.body.appendChild(el); const v = parseFloat(getComputedStyle(el).bottom); el.remove(); return v; }));
            assert.deepStrictEqual(r, [128, 128]);
        });
        await p.context().close();
    } catch (e) { console.error('❌ 시험 중 예외', e); fail++; }
    finally { if (browser) await browser.close(); if (server) server.close(); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
