/* record.js — 체험판(HTML)을 자동으로 돌려 가며 「장면」을 기록한다. 전체판 PPT(build_full.py)의 재료.
   하는 일(초보자용): 체험판을 브라우저로 열고, 107단계를 하나씩 틀어서 화면이 바뀔 때마다
     ① 휴대폰 화면 그림(강조 네모·말풍선은 뺀 것) ② 강조 네모·말풍선·누를 자리의 좌표 ③ 그 장면에 머무는 시간
   을 적는다. 단계마다 제목·설명 글·휴대폰 자리도 함께 적는다.
   쓰는 법: node record.js <체험판 html> <결과 폴더> [기능번호,…]
     예) node record.js ../SEAGNAL_새기능_체험.html /tmp/rec        (전부)
         node record.js ../SEAGNAL_새기능_체험.html /tmp/rec 3,17   (3번·17번 기능만 — 시험용. frames_part.json 으로 따로 적는다)
   [연계] 결과 폴더의 frames.json · screens/*.png 를 build_full.py 가 읽는다.
          체험판 엔진(../src.html 의 makePhone · renderStage · WAIT)에 기대므로, 엔진을 고치면 이 파일도 본다.
   [방법] 시계를 가짜로 바꿔(Playwright clock) 시간을 우리가 한 걸음씩 넘긴다 — 그래서 결과가 매번 같다.
          체험판의 「기다리기」(wait) 한 줄만 고쳐 끼워, 지금 기다리는 것이 언제 끝나는지 알아낸다.
          장면을 찍을 때는 진행 중인 움직임(서서히 나타나기 등)을 끝 상태로 보낸 뒤 찍는다. */
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const SRC = path.resolve(process.argv[2]), OUT = path.resolve(process.argv[3]);
const ONLY = process.argv[4] ? process.argv[4].split(',').map(Number) : null;
const WAIT_OLD = "const wait = ms => new Promise((res, rej) => { if (!alive()) return rej(STALE); setTimeout(() => alive() ? res() : rej(STALE), FAST ? 0 : ms); });";
const WAIT_NEW = "const wait = ms => new Promise((res, rej) => { if (!alive()) return rej(STALE); const e_ = performance.now() + ms; (window.__W = window.__W || new Set()).add(e_); setTimeout(() => { window.__W.delete(e_); alive() ? res() : rej(STALE); }, ms); });";

(async () => {
  fs.mkdirSync(path.join(OUT, 'screens'), { recursive: true });
  let html = fs.readFileSync(SRC, 'utf8');
  if (html.split(WAIT_OLD).length !== 2) throw new Error('체험판의 wait 줄을 찾지 못함 — 엔진이 바뀌었는지 볼 것');
  html = html.replace(WAIT_OLD, WAIT_NEW);
  const tmp = path.join(OUT, '_rec.html'); fs.writeFileSync(tmp, html);

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
  const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await page.clock.install({ time: new Date('2026-12-08T12:00:00+09:00') });
  await page.goto('file://' + tmp + '#start-1');
  await page.clock.pauseAt(new Date('2026-12-08T12:00:05+09:00'));
  await page.addStyleTag({ content: 'html.rec .fx > svg, html.rec .fx .tip, html.rec .fx .tap { visibility: hidden !important; }' });

  /* 브라우저 안에서 도는 도우미들 */
  await page.evaluate(() => {
    const R = r => [r.left, r.top, r.width, r.height].map(v => Math.round(v * 100) / 100);
    // 글 → [{t 글, b 굵게, s 작게}] (줄바꿈 <br> 은 '\n')
    const runs = el => {
      const out = [];
      const walk = n => {
        if (n.nodeType === 3) { const t = n.nodeValue.replace(/\s+/g, ' '); if (t) out.push({ t, b: !!n.parentElement.closest('b,strong'), s: !!n.parentElement.closest('small') }); }
        else if (n.tagName === 'BR') out.push({ t: '\n' });
        else n.childNodes.forEach(walk);
      };
      walk(el);
      if (out.length) { out[0].t = out[0].t.replace(/^ /, ''); out[out.length - 1].t = out[out.length - 1].t.replace(/ $/, ''); }
      return out.filter(r => r.t);
    };
    window.__settle = () => {   // 진행 중인 움직임을 끝 상태로(끝없이 도는 것은 그대로 · 잠깐 떴다 사라지는 길 안내 줄은 보이는 때로)
      for (const a of document.getAnimations()) {
        try {
          const t = a.effect && a.effect.target, tm = a.effect.getComputedTiming();
          if (t && t.classList && t.classList.contains('crumb')) { a.currentTime = 1000; continue; }
          if (tm.iterations === Infinity || tm.endTime === Infinity) continue;
          a.finish();
        } catch (e) {}
      }
    };
    window.__ready = () => Promise.all([...document.images].map(i => i.complete ? (i.decode ? i.decode().catch(() => {}) : 0) : new Promise(r => { i.onload = i.onerror = r; })));
    // 지금 순간: 휴대폰마다 화면 자리 · 강조 네모 · 말풍선 · 누를 자리
    window.__frame = () => [...document.querySelectorAll('#stage .pbox')].map(box => {
      const scr = box.querySelector('.screen'), fx = box.querySelector('.fx'), svg = fx.querySelector('svg');
      const spots = svg && svg.style.opacity !== '0' ? [...svg.querySelectorAll('mask rect[fill="#000"]')].map(r => ['x', 'y', 'width', 'height', 'rx'].map(a => +r.getAttribute(a))) : [];
      const vis = e => e.style.display !== 'none';
      const tips = [...fx.querySelectorAll('.tip')].filter(vis).map(e => ({ text: e.textContent, x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight, up: e.classList.contains('up'), ax: parseFloat(e.style.getPropertyValue('--ax')) || e.offsetWidth / 2 }));
      const taps = [...fx.querySelectorAll('.tap')].filter(vis).map(e => [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight]);
      return { clip: R(scr.getBoundingClientRect()), spots, tips, taps };
    });
    // 단계마다 한 번: 제목 · 설명 카드 · 휴대폰 자리 · 아래 단추
    window.__step = () => {
      const $ = s => document.querySelector(s), ttl = $('#ttl'), d = $('#desc'), chip = d.querySelector('.chip');
      const blocks = [];
      d.querySelectorAll('.tx > *').forEach(e => {
        if (e.tagName === 'UL') e.querySelectorAll('li').forEach(li => blocks.push({ k: 'li', runs: runs(li) }));
        else blocks.push({ k: e.tagName === 'P' ? 'p' : (e.className || 'p'), runs: runs(e) });
      });
      const st = $('#stage'), dg = st.querySelector('.dg');
      return {
        fi, si, id: FEATURES[fi].id, tag: FEATURES[fi].steps[si].tag,
        ttl: { g: ttl.querySelector('.g').textContent, icon: FEATURES[fi].icon, name: FEATURES[fi].name, s: ttl.querySelector('.s').textContent, nameH: ttl.querySelector('.n span:last-child').getBoundingClientRect().height },
        aside: { rect: R($('#aside').getBoundingClientRect()), title: FEATURES[fi].title, chip: chip.textContent, chipBg: getComputedStyle(chip).backgroundColor, h: d.querySelector('h2').textContent, blocks },
        phones: [...st.querySelectorAll('.pcol')].map(c => { const p = c.querySelector('.phone'), cap = c.querySelector('.pcap'); return { rect: R(p.getBoundingClientRect()), cap: cap ? { text: cap.textContent, old: cap.classList.contains('old'), rect: R(cap.getBoundingClientRect()) } : null }; }),
        dg: dg ? { rect: R(dg.getBoundingClientRect()), go: [...dg.querySelectorAll('[data-go]')].map(e => ({ to: +e.dataset.go, rect: R(e.getBoundingClientRect()) })) } : null,
        bar: { prevOff: $('#prev').disabled, nextOff: $('#next').disabled, next: $('#next').textContent, prevRect: R($('#prev').getBoundingClientRect()), nextRect: R($('#next').getBoundingClientRect()), dots: $('#dots').children.length, on: [...$('#dots').children].findIndex(i => i.classList.contains('on')) },
        hint: { text: $('#hint').textContent, rect: R($('#hint').getBoundingClientRect()) },
      };
    };
    // 구조도(.dg) 안의 칸과 글을 그대로 옮기기 위한 목록: 칸(바탕·테두리) + 글 덩어리(줄마다 글꼴 크기·색)
    window.__dg = () => {
      const dg = document.querySelector('#stage .dg'); if (!dg) return null;
      const boxes = [], texts = [], rgba = c => { const m = c.match(/[\d.]+/g).map(Number); return m.length < 4 ? [...m, 1] : m; };
      const zoomOf = e => { let z = 1; for (let p = e; p && p !== document.body; p = p.parentElement) z *= parseFloat(getComputedStyle(p).zoom) || 1; return z; };
      const isBlock = e => [...e.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim());
      dg.querySelectorAll('*').forEach(e => {
        const cs = getComputedStyle(e), r = e.getBoundingClientRect(); if (!r.width || !r.height || cs.display === 'none') return;
        const z = zoomOf(e), bg = rgba(cs.backgroundColor), bw = parseFloat(cs.borderTopWidth) * z, bc = rgba(cs.borderTopColor);
        if (bg[3] > 0 || bw > 0) boxes.push({ rect: R(r), bg: bg[3] > 0 ? bg : null, bw, bc: bw > 0 ? bc : null, rad: parseFloat(cs.borderTopLeftRadius) * z, cls: e.className, go: e.dataset.go != null ? +e.dataset.go : null });
        if (isBlock(e) && !(e.parentElement.closest && [...texts].some(t => t.el.contains(e) && t.el !== e))) {
          const rr = [];
          const walk = n => {
            if (n.nodeType === 3) { const t = n.nodeValue.replace(/\s+/g, ' '); if (!t) return; const c = getComputedStyle(n.parentElement); rr.push({ t, size: parseFloat(c.fontSize) * z, b: +c.fontWeight >= 600, color: rgba(c.color), strike: c.textDecorationLine.includes('line-through') }); }
            else if (n.tagName === 'BR') rr.push({ t: '\n' });
            else if (getComputedStyle(n).display !== 'none') n.childNodes.forEach(walk);
          };
          walk(e);
          if (rr.length) { rr[0].t = rr[0].t.replace(/^ /, ''); rr[rr.length - 1].t = rr[rr.length - 1].t.replace(/ $/, ''); }
          const lh = parseFloat(cs.lineHeight);
          texts.push({ el: e, rect: R(r), align: cs.textAlign, lh: isNaN(lh) ? null : lh * z, pad: [parseFloat(cs.paddingLeft) * z, parseFloat(cs.paddingTop) * z, parseFloat(cs.paddingRight) * z, parseFloat(cs.paddingBottom) * z], runs: rr.filter(x => x.t), tag: e.tagName, cls: e.className });
        }
      });
      return { boxes, texts: texts.map(({ el, ...t }) => t) };
    };
    window.__nav = () => [...document.querySelector('#nav').children].map(e => e.classList.contains('grp') ? { grp: e.textContent } : { i: +e.dataset.i, icon: e.querySelector('.ic').textContent, name: e.children[1].textContent, isNew: !!e.querySelector('.new') });
  });

  const nFeat = await page.evaluate(() => FEATURES.map(f => f.steps.length));
  const nav = await page.evaluate(() => __nav());
  const seen = new Set(fs.readdirSync(path.join(OUT, 'screens')).map(f => f.replace('.png', '')));
  const shot = async clip => {
    const buf = await page.screenshot({ clip: { x: clip[0], y: clip[1], width: clip[2], height: clip[3] } });
    const h = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16);
    if (!seen.has(h)) { fs.writeFileSync(path.join(OUT, 'screens', h + '.png'), buf); seen.add(h); }
    return h;
  };
  const now = () => page.evaluate(() => performance.now());

  const steps = [];
  for (let fi = 0; fi < nFeat.length; fi++) {
    if (ONLY && !ONLY.includes(fi)) continue;
    for (let si = 0; si < nFeat[fi]; si++) {
      await page.evaluate(([f, s]) => { window.__W = new Set(); go(f, s); }, [fi, si]);
      const t0 = await now();
      const frames = []; let last = t0, idle = 0, sig = null;
      // 장면 하나 찍기: 움직임을 끝 상태로 → (시간이 되면) 두 화면 넘겨 말풍선 자리를 다시 재게 → 그림 · 좌표
      const capture = async (room, rest) => {
        // 멈춰 기다리는 장면에서는 길 안내 줄을 지운다 — 원본에서도 2.6초 뒤 사라지는 줄인데, 남겨 두면 그 밑의 강조한 칸을 계속 가린다
        if (rest) await page.evaluate(() => document.querySelectorAll('.crumb').forEach(c => c.remove()));
        await page.evaluate(() => __settle());
        if (room >= 40) await page.clock.runFor(34);
        await page.evaluate(() => __ready()); await page.waitForTimeout(25);
        await page.evaluate(() => __settle());
        const fr = await page.evaluate(() => __frame());
        await page.evaluate(() => document.documentElement.classList.add('rec'));
        for (const p of fr) p.img = await shot(p.clip);
        const dg = await page.evaluate(() => { const d = document.querySelector('#stage .dg'); return d ? [d.getBoundingClientRect()].map(r => [r.left, r.top, r.width, r.height])[0] : null; });
        const dgImg = dg ? await shot(dg) : null;
        await page.evaluate(() => document.documentElement.classList.remove('rec'));
        const t = await now(), s = JSON.stringify([fr.map(p => [p.img, p.spots, p.tips, p.taps]), dgImg]);
        if (s === sig && frames.length) { frames[frames.length - 1].hold = rest ? null : frames[frames.length - 1].hold + (t - last); }
        else frames.push({ hold: rest ? null : Math.round(t - last), phones: fr.map(({ clip, ...p }) => p), dg: dgImg });
        sig = s; last = t;
      };
      for (let guard = 0; ; guard++) {
        if (guard > 4000) throw new Error(`끝나지 않음 ${fi}-${si}`);
        const st = await page.evaluate(() => ({ W: [...(window.__W || [])], wait: WAIT !== null, now: performance.now() }));
        if (st.W.length) {
          const N = Math.min(...st.W), room = N - st.now;
          if (room > 45) await page.clock.runFor(Math.round(room - 40));
          await capture(Math.min(room, 40), false);
          const t = await now(); await page.clock.runFor(Math.max(1, Math.ceil(N - t) + 6));
          idle = 0; continue;
        }
        if (st.wait && idle >= 700) { await capture(40, true); break; }
        await page.clock.runFor(50); idle += 50;
        if (!st.wait && idle % 450 === 0) await capture(0, false);   // 기다림 없이 이어지는 움직임(답변이 글자 단위로 나옴 등) — 0.45초마다 한 장
      }
      frames.forEach(f => { if (f.hold != null) f.hold = Math.round(f.hold); });
      const info = await page.evaluate(() => __step());
      info.dgDump = await page.evaluate(() => __dg());
      info.frames = frames;
      steps.push(info);
      console.log(`${String(fi).padStart(2)}-${String(si + 1).padStart(2)} ${info.id.padEnd(9)} 장면 ${String(frames.length).padStart(3)}  ${frames.map(f => f.hold == null ? '■' : f.hold).join(' ')}`);
    }
  }
  fs.writeFileSync(path.join(OUT, ONLY ? 'frames_part.json' : 'frames.json'), JSON.stringify({ nav, steps }));
  console.log('단계', steps.length, '장면', steps.reduce((a, s) => a + s.frames.length, 0), '그림', seen.size, '오류', errs);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
