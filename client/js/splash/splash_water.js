/**
 * ============================================================================
 * 파일명: client/js/splash/splash_water.js
 * 역할  : 앱을 열 때 보이는 시작 화면을 그린다. 가운데 파도·박동 로고가 그려지고, 자료를 다 불러오면
 *         화면 아래에서 물이 차올라 「SEA:GNAL」 글자를 띄워 올린 뒤, 물이 걷히며 메인 화면이 나타난다.
 *         (초보자용: 그림 파일 없이 전부 계산해서 그린다. 물빛은 WebGL, 로고와 글자는 2D 캔버스.)
 * ----------------------------------------------------------------------------
 * [사용자 확정 2026-12-26 — 원문]
 *  「실제 물이 차오르는 것처럼 말이야.」 · 「좀 더 투명하게」 · 「물 위에 뜨듯이. 조금만 잠겨서 … 수위에 맞춰서 텍스트가 정렬」 ·
 *  「로고까지 빠르게 할 필요는 없는데」 · 「100%가 되면 첫 빛 도중이라도 바로 물을 올리기」 · 「새판 3.8초가 좋겠다. 확정할게.」
 * ----------------------------------------------------------------------------
 * [두 곳에서 돈다 — 2026-12-26] 이 파일 하나가 「화면 쪽」과 「그리는 쪽」 두 역할을 한다.
 *  - 화면 쪽(메인 스레드): 글자 자리·글꼴·화면 크기를 재고, 자료를 불러온 정도를 읽어 그리는 쪽에 알린다. 끝나면 시작 화면을 떼어 낸다.
 *  - 그리는 쪽: 로고·물·글자를 계산해 캔버스에 그린다. 되는 기기에서는 **별도 일꾼(Web Worker)** 에서 돈다.
 *  [왜] 앱이 켜지면서 스크립트 190여 개를 읽는 동안 메인 스레드가 0.5초 넘게 막힌다. 그리기까지 메인 스레드가 하면
 *       그 동안 로고와 물이 멈춘다(사용자 2026-12-26 갤럭시 S25 울트라 녹화: 「처음에 엄청 버벅이는 느낌」 — 0.7초씩 두 번 멈춤).
 *       일꾼은 메인 스레드가 막혀도 제 박자로 그린다. 일꾼을 못 쓰는 기기에서는 종전처럼 메인 스레드에서 그린다(같은 코드).
 *  둘은 쪽지(postMessage)로만 주고받는다. 메인 스레드에서 그릴 때도 같은 쪽지를 함수 호출로 주고받는다 — 길이 하나다.
 *  [함께 고친 것] 시작 화면이 스스로 메인 스레드를 막던 계산(가운데 로고 선 모양 재기 — markGeom)을 직접 계산으로 바꿨다. 상세: README 「일꾼」.
 * [연계]
 *  - 사용하는 파일 : 없음
 *  - 서버 API      : 없음
 *  - 마크업        : index2.html #splash-screen (.splash-brand 글자 원본 · .splash-version 버전 줄) ·
 *                    머리 줄 .main-header .logo-text / .logo-subtitle (글자가 내려앉을 자리) · splash.css
 *  - 나를 쓰는 곳  : index2.html — #splash-screen 마크업 바로 뒤 인라인 스크립트가 window.SplashWater.start() 를 부른다
 *                    notice/board/promo.js hideSplash → window.SplashWater.finish(cb)
 *                    index2.html 인라인 window.SplashProgress.get() 을 내가 읽는다(자료를 불러온 정도)
 * [로드 순서] index2.html <head> 의 첫 스크립트 — 다른 스크립트·스타일보다 먼저. 순서 변경 금지.
 *            [왜 머리에서] 일꾼과 캔버스는 메인 스레드가 한두 번 쉬어 줘야 준비가 끝난다. 머리에서 미리 만들어 두면
 *            다른 파일을 받는 사이에 준비가 끝나, 시작 화면이 뜨자마자(SplashWater.start) 막힘 없이 그리기 시작한다.
 * ============================================================================
 */
(function splashWater() {
    'use strict';
    // 일꾼 안에서는 document 가 없다. 이 값으로 「화면 쪽」과 「그리는 쪽(일꾼)」을 가른다
    const IN_WORKER = typeof document === 'undefined';
    if (!IN_WORKER && !window.requestAnimationFrame) return;

    const TAU = Math.PI * 2, END = 5.7, NH = 192, STEP = 1 / 120;
    const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
    const seg = (t, a, b) => clamp((t - a) / (b - a)), io = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2, sm = k => k * k * (3 - 2 * k);
    // 움직임을 줄여 달라고 설정한 휴대폰에서는 물 없이 로고만 보여 준다
    // 자동검사 브라우저(navigator.webdriver)에서는 「동작 줄이기」와 같은 정지 화면으로 넘어간다.
    //   [왜] 검사 수백 개가 저마다 앱을 새로 띄우고 시작 화면이 걷히기를 기다린다. 물 화면(최소 3.8초 · 소프트웨어 WebGL)을
    //        그대로 두니 GitHub 전체 검사의 스위트 구간이 34분 30초 → 39분 29초로 늘어 45분 제한에 걸려 취소됐다(2026-12-26 PR #1844 실측).
    //   사람이 쓰는 브라우저·설치 앱은 이 값이 false 라 영향이 없다(같은 방식: onboarding/tutorial_zone.js 의 _auBot).
    //   물 화면 자체를 검사할 때는 localStorage 'seagnal_splash_water_test' 를 넣고 띄운다(scripts/refactor/simulate.js 가 그렇게 한다).
    let BOT = false, STILL = false;   // STILL 은 화면 쪽이 정해 그리는 쪽에 알린다(boot 쪽지)
    if (!IN_WORKER) {
        try { BOT = !!navigator.webdriver && !localStorage.getItem('seagnal_splash_water_test'); } catch (e) { /* 저장소가 막힌 기기 — 사람 기기로 본다 */ }
        STILL = BOT || !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
    /** 그림을 그려 둘 빈 캔버스. 일꾼 안에서는 화면에 붙지 않는 캔버스(OffscreenCanvas)를 쓴다 */
    const mkc = () => IN_WORKER ? new OffscreenCanvas(1, 1) : document.createElement('canvas');

    // ───── 화면 크기. 폭 375 짜리 가상 화면에 그리고 실제 화면에 맞춰 늘린다(가상 1칸 = CSS S px).
    // 넓은 화면(펼친 폴더블·태블릿·PC)에서는 높이 640 을 지키고 폭을 넓힌다
    let W = 375, H = 812, S = 1, DX = W / (NH - 1), WK = 1;
    let MKY, RESTB, LABY, L0, L1, LEND;   // 가운데 로고 기준선 · 글자가 쉬는 자리(밑줄) · 안내 글 · 물 높이(처음, 기다리는 동안, 다 찼을 때)

    // ───── 가운데 로고(확정안 「합친 안 ①」: 굵기가 변하는 한 줄, 선을 따라 지나가는 빛).
    // 모양·색·그리기는 확정 시안 그대로다. 로고를 바꾸려면 이 묶음만 바꾼다
    const HAS_BLUR = (() => { const c = mkc().getContext('2d'); if (!c) return false; c.filter = 'blur(1px)'; return c.filter === 'blur(1px)'; })();
    /**
     * [그리는 쪽] 폭 Wm(가상 칸)에 맞는 가운데 로고의 모양을 잰다: 선 위의 점들(0.5칸 간격)과 점마다의 굵기.
     * 예: markGeom(375) → { len: 894.8, N: 1790, S: [[-218.0, 0], …], w: Float32Array, ws: Float32Array }
     * [왜] 종전에는 SVG 선을 만들어 getPointAtLength 로 점을 하나씩 물었다(1,800~2,800번). 그 한 번이 메인 스레드를 0.5초 넘게 막았고
     *      (2026-12-26 실측: 헤드리스 크롬 CPU 1배, 폭 375 → 537ms), 화면 크기·글꼴이 바뀔 때마다 되풀이됐다 — 시작 화면이 뜨자마자 멈춰 보인 원인의 하나다.
     *      곡선을 직접 잘게 쪼개 길이를 재면 같은 점이 나오고(점 차이 0.001칸 미만) 1~5ms 면 끝난다. 문서가 필요 없어 일꾼 안에서도 돈다.
     * @param {number} Wm - 가상 화면 폭 @returns {{len:number, N:number, S:Array<Array<number>>, w:Float32Array, ws:Float32Array}}
     * [연계] ← layout / → makeMark
     */
    function markGeom(Wm) {
        const K = .86;
        const n = v => +(v * K).toFixed(2), pts = (...a) => a.map(n).join(' ');
        const C = (...a) => `C${pts(...a)} `, L = (...a) => `L${pts(...a)} `;
        /** 꺾인 선의 모서리를 r 만큼 둥글린다 (P[0] 은 현재 위치) */
        function poly(P, r = 0) {
            let d = '';
            for (let i = 1; i < P.length; i++) {
                const a = P[i - 1], b = P[i], c = P[i + 1];
                if (!c || !r) { d += `L${pts(...b)} `; continue; }
                const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]), q = Math.min(r, l1 / 2.2, l2 / 2.2);
                d += `L${pts(b[0] + (a[0] - b[0]) * q / l1, b[1] + (a[1] - b[1]) * q / l1)} Q${pts(...b)} ${pts(b[0] + (c[0] - b[0]) * q / l2, b[1] + (c[1] - b[1]) * q / l2)} `;
            }
            return d;
        }
        /* ── 모양: 구간 이름, 선 조각, 굵기(구간 처음→끝) ── */
        const EDGE = Math.max(232, (Wm / 2 + 12) / K);
        const SEGS = [
            ['lead', L(-152, 0), [.9, 1.3]],
            ['back', C(-112, 0, -92, -70, -46, -80), [1.3, 2.8, 7]],      // 파도 등: 마루로 갈수록 굵게
            ['crest', C(-18, -86, 8, -74, 10, -44), [7, 5.4, 3, 1.5]],    // 마루에서 끝으로 가늘게
            ['in1', C(2, -60, -32, -62, -36, -34), [1.5, 2.6, 3.6]],      // 안쪽으로 말린 부분
            ['in2', C(-39, -13, -20, 0, 6, 0), [3.6, 2.6, 2]],
            ['link', L(34, 0), [2, 1.7]],
            ['pulse', poly([[34, 0], [43, -21], [55, 19], [69, -104], [83, 62], [96, -30], [105, 0], [124, 0]], 2.2), [1.7, 2.6, 3.1, 2.6, 1.7]],
            ['tail', L(EDGE, 0), [1.7, .9]]];
        // 선 조각(M·L·C·Q)을 잘게 쪼갠 꺾은선으로 바꿔 길이를 잰다. X·Y: 점, D: 거기까지의 길이
        const X = [], Y = [], D = [], ends = []; let px = 0, py = 0, acc = 0;
        const to = (x, y) => { acc += Math.hypot(x - px, y - py); px = x; py = y; X.push(x); Y.push(y); D.push(acc); };
        const walk = d => {
            for (const m of d.matchAll(/([MLCQ])([^MLCQ]*)/g)) {
                const a = m[2].trim().split(/\s+/).map(Number), x0 = px, y0 = py;
                if (m[1] === 'M') { px = a[0]; py = a[1]; X.push(px); Y.push(py); D.push(acc); }
                else if (m[1] === 'L') to(a[0], a[1]);
                else if (m[1] === 'C') for (let i = 1; i <= 240; i++) { const t = i / 240, u = 1 - t; to(u * u * u * x0 + 3 * u * u * t * a[0] + 3 * u * t * t * a[2] + t * t * t * a[4], u * u * u * y0 + 3 * u * u * t * a[1] + 3 * u * t * t * a[3] + t * t * t * a[5]); }
                else for (let i = 1; i <= 60; i++) { const t = i / 60, u = 1 - t; to(u * u * x0 + 2 * u * t * a[0] + t * t * a[2], u * u * y0 + 2 * u * t * a[1] + t * t * a[3]); }
            }
        };
        walk(`M${pts(-EDGE, 0)} `);
        for (const s of SEGS) { walk(s[1]); ends.push(acc); }
        const len = acc, N = Math.ceil(len / .5), P = [], w = new Float32Array(N + 1); let si = 0, di = 0;
        for (let i = 0; i <= N; i++) {
            const s = len * i / N; while (di < D.length - 2 && D[di + 1] < s) di++;
            const f = D[di + 1] > D[di] ? clamp((s - D[di]) / (D[di + 1] - D[di])) : 0; P.push([X[di] + (X[di + 1] - X[di]) * f, Y[di] + (Y[di + 1] - Y[di]) * f]);
            while (si < ends.length - 1 && s > ends[si]) si++;
            const a = si ? ends[si - 1] : 0, k = clamp((s - a) / (ends[si] - a)), pr = SEGS[si][2], m = pr.length - 1, j = Math.min(m - 1, Math.floor(k * m));
            w[i] = lerp(pr[j], pr[j + 1], sm(k * m - j));
        }
        return { len, N, S: P, w, ws: w.map(v => Math.max(v * 1.15, 1.9)) };
    }
    /**
     * [그리는 쪽] 폭 Wm(가상 칸)에 맞는 가운데 로고를 만든다. 선은 화면 양 끝까지 이어진다.
     * 예: makeMark(375, markGeom(375)).draw(1, 0) → 다 그려진 로고가 담긴 캔버스(폭 750px)
     * @param {number} Wm - 가상 화면 폭 @param {Object} G - markGeom 이 잰 모양 @returns {{CH:number, MY:number, draw:function(number, number):HTMLCanvasElement}}
     * [연계] ← layout / → backdrop 이 draw 를 부른다
     */
    function makeMark(Wm, G) {
        const CH = 366, MY = 132;
        /* ── 색: 왼쪽 옅은 파랑 → 오른쪽 흰빛 ── */
        const grad = x => { const g = x.createLinearGradient(-187.5, 0, 187.5, 0); g.addColorStop(0, 'rgba(63,150,255,0)'); g.addColorStop(.13, 'rgba(63,160,255,.6)'); g.addColorStop(.44, '#45d4fa'); g.addColorStop(.8, '#dcfeff'); g.addColorStop(1, 'rgba(220,254,255,.4)'); return g; };
        /** 굵기가 변하는 선을 i0~i1 구간만 칠한다 */
        function ribbon(c, w, i0, i1, style, mul = 1) {
            i0 = Math.max(0, Math.floor(i0)); i1 = Math.min(G.N, Math.floor(i1)); if (i1 <= i0) return;
            c.save(); c.lineCap = c.lineJoin = 'round'; c.strokeStyle = style;
            let i = i0;
            while (i < i1) {
                let j = i + 1; const w0 = w[i]; while (j < i1 && Math.abs(w[j] - w0) < .06) j++;
                c.beginPath(); c.moveTo(G.S[i][0], G.S[i][1]); for (let q = i + 1; q <= j; q++) c.lineTo(G.S[q][0], G.S[q][1]); c.lineWidth = (w0 + w[j]) / 2 * mul; c.stroke(); i = j;
            }
            c.restore();
        }
        const TMP = {};
        function tmp(name, w, h) { const x = TMP[name] || (TMP[name] = mkc()); if (x.width !== w || x.height !== h) { x.width = w; x.height = h; } const c = x.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.filter = 'none'; c.clearRect(0, 0, w, h); return c; }
        /** 절반 크기로 그린 뒤 흐리게 번지게 올린다. 캔버스 흐림 필터가 없는 브라우저(옛 아이폰)에서는 작게 줄였다 늘려 흐린다 */
        function glow(c, Sc, fn, blur, alpha) {
            const q = Sc / 2, x = tmp('g', Math.ceil(Wm * q), Math.ceil(CH * q)); x.setTransform(q, 0, 0, q, Wm / 2 * q, MY * q); fn(x);
            let src = x.canvas;
            if (!HAS_BLUR) { const d = Math.max(2, blur * q * .9), y = tmp('b', Math.ceil(src.width / d), Math.ceil(src.height / d)); y.imageSmoothingEnabled = true; y.drawImage(src, 0, 0, y.canvas.width, y.canvas.height); src = y.canvas; }
            c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'lighter'; c.globalAlpha = alpha; if (HAS_BLUR) c.filter = `blur(${(blur * Sc).toFixed(1)}px)`; c.imageSmoothingEnabled = true; c.drawImage(src, 0, 0, Wm * Sc, CH * Sc); c.restore();
        }
        function dot(c, x, y, r, a) { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(.22, `rgba(120,245,255,${.8 * a})`); g.addColorStop(1, 'rgba(120,245,255,0)'); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); }
        /** 로고를 그린다. c 는 (가운데, 기준선)으로 옮겨진 상태. p: 그려진 정도 0~1, k: 지나가는 빛의 위치 0~1 (0 또는 1 이면 없음) */
        function drawMark(c, Sc, p, k) {
            if (p <= 0) return; const m = Math.floor(G.N * p); let w = G.w;
            if (p < 1) { w = new Float32Array(G.w); for (let i = Math.max(0, m - 90); i <= m; i++) w[i] *= .25 + .75 * sm((m - i) / 90); }   // 그려지는 끝은 가늘게
            glow(c, Sc, x => ribbon(x, w, 0, m, grad(x), 2.2), 14, .5);
            glow(c, Sc, x => ribbon(x, w, 0, m, grad(x), 1.2), 3.5, .5);
            // 본선: 흰색으로 그린 뒤 색을 입힌다 (겹친 자리가 얼룩지지 않게)
            const x = tmp('l', Math.ceil(Wm * Sc), Math.ceil(CH * Sc)); x.setTransform(Sc, 0, 0, Sc, Wm / 2 * Sc, MY * Sc); ribbon(x, w, 0, m, '#fff'); x.globalCompositeOperation = 'source-in'; x.fillStyle = grad(x); x.fillRect(-Wm / 2 - 10, -140, Wm + 20, 300);
            c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(x.canvas, 0, 0); c.restore();
            if (p < 1) dot(c, G.S[m][0], G.S[m][1], 13, 1);
            if (k > 0 && k < 1) {                                                                                 // 선을 따라 지나가는 빛
                const Ls = 110 / (G.len / G.N), idx = k * (G.N + Ls);
                glow(c, Sc, x => { ribbon(x, G.ws, idx - Ls, idx, 'rgba(120,235,255,.55)', 2.4); ribbon(x, G.ws, idx - Ls * .45, idx, '#bff8ff', 2.4); }, 7, .95);
                c.save(); c.globalCompositeOperation = 'lighter'; for (const [f, a] of [[1, .16], [.7, .2], [.45, .26], [.25, .32], [.1, .4]]) { c.globalAlpha = a; ribbon(c, G.ws, idx - Ls * f, idx, '#fff', 1.12); } c.restore();
                if (idx <= G.N) { const q = G.S[Math.floor(idx)]; dot(c, q[0], q[1], 11, .95); }
            }
        }
        const cvm = mkc(); let key = '';
        return { CH, MY,
            /** p: 그려진 정도 0~1, k: 지나가는 빛의 위치 0~1. 같은 값이면 다시 그리지 않는다 */
            draw(p, k) { const q = p + '|' + k; if (q !== key) { key = q; const pw = Math.ceil(Wm * 2), ph = CH * 2, c = cvm.getContext('2d'); if (cvm.width !== pw || cvm.height !== ph) { cvm.width = pw; cvm.height = ph; } else { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, pw, ph); } c.setTransform(2, 0, 0, 2, 0, 0); c.save(); c.translate(Wm / 2, MY); drawMark(c, 2, p, k); c.restore(); } return cvm; } };
    }
    let MARK = null, MARKW = 0;   // MARKW: 지금 로고를 만든 폭. 폭이 그대로면 다시 만들지 않는다

    // ───── 시간표. 연출 시각 τ(0~5.7): 0~2.2 자료를 불러오는 동안, 2.3~4.3 물이 차오름, 4.3~5.7 물이 걷힘.
    // 물결·방울 계산은 늘 실제 시간으로 하고, 연출만 τ 를 따른다. WT[n] = 실제 시각 n/240초의 τ
    const LT = [.15, 2.1, 2.2, 3.4];   // 가운데 로고(확정안 속도 그대로): 선이 그려지는 시간, 빛이 지나가는 시간(초)
    const WATER = [1, .55];            // 물(「아주 빠르게」): 차오르는 시간, 걷히는 시간(초)
    const RISE = [0, 1.2];            // 기다리는 물: 바닥에서 글자 밑까지 올라오는 시간(초, 시작~끝). 자료와 상관없이 늘 같다. 곧바로 빠르게 올라와 끝에서 잦아든다
    let WT = [0], Q = 0, PQ = 0, READY = Infinity, AT = Infinity, ENDR = Infinity;
    /** [화면 쪽] 지금 앱이 자료를 얼마나 불러왔는지 읽는다. 예: progress() → { ceil: 52, label: '기상 특보 불러오는 중…', done: false } [연계] → index2.html 인라인 SplashProgress.get / ← hostTick */
    function progress() { const p = window.SplashProgress; return (p && p.get && p.get()) || { ceil: 50, label: '', done: false }; }
    let PROG = { ceil: 50, label: '', done: false };   // [그리는 쪽] 화면 쪽이 알려 준 최신 값(set 쪽지)
    /**
     * 자료를 불러오는 동안의 시간표를 실제 시각 tr 까지 잇는다.
     * 물은 바닥에서 시작해 자료와 상관없이 정해진 빠르기(RISE)로 글자 밑까지 올라와 출렁이며 기다린다. 자료를 불러온 정도는 안내 글의 %(PQ)만 따른다.
     * [왜] 사용자 2026-12-26: 「처음엔 바닥에 깔려 있다가 자연스럽게 중간으로, 그러니까 앱의 로고 밑에 텍스트 있는 밑에 부분까지 올라왔다가
     *      로딩이 어느 정도 완료되면 그때 쫙 올라가는 거지.」 — 종전에는 단계가 넘어갈 때마다 조금씩 올라 실제 휴대폰에서 끊겨 보였다.
     * @param {number} tr - 실제 시각(초) [연계] ← frame
     */
    function extend(tr) {
        if (READY < Infinity) return;
        const ceil = Math.min(.96, PROG.ceil / 100);
        while ((WT.length - 1) / 240 < tr + .03) { const n = WT.length; const u = 1 - seg(n / 240, RISE[0], RISE[1]); Q = .96 * (1 - u * u); PQ += (ceil - PQ) * 1.6 / 240; WT.push(2.2 * Q); }
    }
    /**
     * 자료가 다 준비됐다고 알린다. 이때부터의 시간표(물이 차오르고 걷히는 것)를 끝까지 정한다.
     * 물은 준비 0.25초 뒤에 차오른다. 빛이 지나가는 도중이어도 기다리지 않는다. 다만 로고 선은 다 그려진 뒤여야 한다(LT[1]).
     * [연계] ← finish
     */
    function markReady() {
        if (READY < Infinity) return;
        const qr = Q, [b, c] = WATER; READY = (WT.length - 1) / 240; const a = AT = Math.max(LT[1], READY + .25);
        for (let n = WT.length; n <= Math.ceil(a * 240); n++) WT.push(2.2 * lerp(qr, 1, sm(seg(n / 240, READY, a))));
        const cut = [[a + .1, 1], [a + .1 + b, 2 / b], [1e9, 1.4 / c]], rate = t => cut.find(v => t < v[0])[1];
        for (let n = WT.length - 1, tau = 2.2; tau < END && n < 20000; n++) { let r = 0; for (let j = -18; j <= 18; j++) r += rate((n + .5 + j * 2) / 240); tau += r / 37 / 240; WT.push(tau); }
        ENDR = (WT.length - 1) / 240;
    }
    const warp = t => { const u = Math.max(0, t * 240), m = WT.length - 1; if (u >= m) return ENDR < Infinity ? END + (t - ENDR) : WT[m]; const i = u | 0; return WT[i] + (WT[i + 1] - WT[i]) * (u - i); };
    const rise = t => { const k = seg(t, 2.3, 4.3), e = lerp(sm(k), 1 - Math.pow(1 - k, 3), .6), w = t > 4 && t < 5.8 ? -Math.sin((t - 4) * 8) * 12 * Math.exp(-(t - 4) * 3.4) : 0; return lerp(lerp(L0, L1, io(seg(t, 0, 2.2))), LEND, e) + w; };
    const energy = t => Math.max(0, .34 + .66 * seg(t, 2.28, 2.5) - seg(t, 3.95, 4.75));
    // 물을 밀어 올리는 큰 물결: 언제(τ), 어느 쪽에서(0 왼쪽~1 오른쪽), 폭, 세기, 기울기
    const PUSH = [[.95, .82, .2, -95, 22], [1.55, .14, .22, -85, -22], [2.3, .08, .3, -270, -110], [2.95, .92, .18, -240, 60], [3.55, .2, .2, -110, -30]];

    // ───── 글자(「바다 : 그 날의 신호」 「SEA:GNAL」). 머리 줄과 같은 모양으로 한 번 그려 두고(BR), 물 위에 띄운다
    // 글자 그림을 만들고(buildBrand) 자리를 재는 것(measureLand)은 화면 쪽이 하고, 그리는 쪽은 그 결과(BR · LAND)만 받아 쓴다
    let BR = null, LAND = null;
    /**
     * 요소 안 글자 하나하나의 자리(화면 좌표)를 잰다. 빈칸은 뺀다.
     * 예: glyphRects(<span>SEA:GNAL</span>) → [{ch:'S', x:20, y:31, w:22.4, h:41, el:span}, …] 8개
     * @param {Element} el @returns {Array<{ch:string,x:number,y:number,w:number,h:number,el:Element}>}
     * [연계] ← buildBrand · measureLand
     */
    function glyphRects(el) {
        const out = [], rg = document.createRange(), tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n; (n = tw.nextNode());) for (let i = 0; i < n.data.length; i++) {
            if (!n.data[i].trim()) continue;
            rg.setStart(n, i); rg.setEnd(n, i + 1); const b = rg.getBoundingClientRect();
            if (b.width > 0) out.push({ ch: n.data[i], x: b.left, y: b.top, w: b.width, h: b.height, el: n.parentElement });
        }
        return out;
    }
    const fontOf = cs => `${cs.fontStyle} ${cs.fontWeight} ${parseFloat(cs.fontSize)}px ${cs.fontFamily}`;
    /** 글자 상자 안에서 밑줄(기준선)이 위에서 몇 할 지점인지. 예: ascK(ctx, '800 34px Inter') → 0.80 */
    function ascK(c, font) { c.font = font; const m = c.measureText('S'); return m.fontBoundingBoxAscent ? m.fontBoundingBoxAscent / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) : .8; }
    /**
     * [화면 쪽] 시작 화면 안의 글자 원본(.splash-brand — 머리 줄과 같은 글꼴·크기)을 재서 캔버스 그림으로 만든다.
     * 치수는 CSS px, 기준점은 「SEA:GNAL」의 가운데·밑줄이다. 글꼴이 늦게 오면 다시 부른다.
     * @returns {?{cv:HTMLCanvasElement,R:number,P:number,F:number,w:number,ascK:number,let:Array,tag:?Object}}
     * [연계] ← relayout(화면 크기가 바뀌었을 때 · 글꼴이 왔을 때) / → 그리는 쪽의 drawBrand · sim 이 치수를 읽는다
     */
    function buildBrand() {
        const tEl = root.querySelector('.splash-brand .logo-text'), sEl = root.querySelector('.splash-brand .logo-subtitle');
        if (!tEl) return null;
        const g = glyphRects(tEl), sg = sEl ? glyphRects(sEl) : []; if (!g.length || g[0].h < 4) return null;
        const P = 6, R = Math.min(4, Math.ceil((window.devicePixelRatio || 1) * 1.5)), cv = document.createElement('canvas'), c = cv.getContext('2d', worker ? { willReadFrequently: true } : undefined);   // 일꾼에게는 픽셀로 꺼내 보낸다(ship)
        const x0 = g[0].x, x1 = g[g.length - 1].x + g[g.length - 1].w, cx = (x0 + x1) / 2, cs = getComputedStyle(tEl), font = fontOf(cs), ak = ascK(c, font), base = g[0].y + g[0].h * ak;
        const sp = tEl.getBoundingClientRect(), th = g[0].h + 2 * P;
        let sx = 0; const lets = g.map(q => { const o = { l: q.x - cx, r: q.x + q.w - cx, top: q.y - base, h: q.h, sx, ch: q.ch, el: q.el, gx: q.x }; sx += q.w + 2 * P + 2; return o; });
        let tag = null;
        if (sg.length) { const a = sg[0], z = sg[sg.length - 1]; tag = { l: a.x - cx, r: z.x + z.w - cx, top: a.y - base, h: a.h, sy: th + 2 }; }
        cv.width = Math.ceil(Math.max(sx, tag ? tag.r - tag.l + 2 * P : 0) * R); cv.height = Math.ceil((th + 2 + (tag ? tag.h + 2 * P : 0)) * R);
        c.setTransform(R, 0, 0, R, 0, 0); c.textBaseline = 'alphabetic'; c.font = font;
        for (const o of lets) {
            const fill = getComputedStyle(o.el).webkitTextFillColor || '';
            // 머리 줄 글자색(style.css .logo-text): 흰색 → 연보라로 번지는 색을 글자 모양으로 오려 낸 것. 콜론만 따로 파랑
            if (!fill || /rgba\(0, 0, 0, 0\)|transparent/.test(fill)) { const gr = c.createLinearGradient(o.sx + P - (o.gx - sp.left), 0, o.sx + P - (o.gx - sp.left) + sp.width, 0); gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#a5b4fc'); c.fillStyle = gr; } else { c.fillStyle = fill; o.fill = true; }
            c.fillText(o.ch, o.sx + P, P + o.h * ak);
        }
        // 머리 줄 글자에는 옅은 그림자(text-shadow)가 걸려 있는데, 속이 비치는 글자라 그 그림자가 글자색 위에 얹혀 조금 어둡게 보인다.
        // 내려앉는 순간 진짜 글자와 밝기가 같도록 똑같이 얹는다: 낱말 전체의 그림자를 한 장 만들어 글자마다 제 자리 부분을 덮는다
        const sh = /^rgba?\(([^)]*)\)\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px/.exec(cs.textShadow || '');
        if (sh && HAS_BLUR) {
            const M = 2 * +sh[4], ww = Math.ceil((x1 - x0 + 2 * M) * R), hh = Math.ceil((g[0].h + 2 * M) * R), mk2 = () => { const k = document.createElement('canvas'); k.width = ww; k.height = hh; return k.getContext('2d'); };
            const a = mk2(), b = mk2(), al = sh[1].split(',')[3];
            a.setTransform(R, 0, 0, R, 0, 0); a.font = font; a.textBaseline = 'alphabetic'; for (const o of lets) a.fillText(o.ch, o.gx - x0 + M, M + o.h * ak);
            b.filter = `blur(${(+sh[4] / 2 * R).toFixed(1)}px)`; b.drawImage(a.canvas, +sh[2] * R, +sh[3] * R);
            c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-atop'; c.globalAlpha = al === undefined ? 1 : parseFloat(al);
            for (const o of lets) { if (o.fill) continue; const w = (o.r - o.l + 2 * P) * R; c.drawImage(b.canvas, (o.gx - x0 + M - P) * R, (M - P) * R, w, th * R, o.sx * R, 0, w, th * R); }
            c.restore();
        }
        if (tag) { const ss = getComputedStyle(sEl), sf = fontOf(ss), sk = ascK(c, sf); c.font = sf; c.fillStyle = ss.webkitTextFillColor || ss.color; for (const q of sg) c.fillText(q.ch, q.x - sg[0].x + P, tag.sy + P + q.h * sk); }
        for (const o of lets) delete o.el;   // 문서 요소는 일꾼에게 보낼 수 없다
        return { cv, R, P, F: parseFloat(cs.fontSize), w: x1 - x0, ascK: ak, let: lets, tag, gRest: 270 / (x1 - x0) };
    }
    /**
     * [화면 쪽] 머리 줄(또는 PC 화면 왼쪽 위 상표)의 「SEA:GNAL」 자리를 잰다 — 물이 차오르며 글자가 내려앉을 곳. 없으면 null.
     * 예: measureLand() → { cx: 113.2, base: 69.4, g: 1, sub: { x: 22, y: 12.5 } }  (가상 칸)
     * [연계] ← relayout · hostTick · finish / → 그리는 쪽의 drawBrand · sim · LEND(다 찼을 때의 물 높이)
     */
    function measureLand() {
        if (!HB || !root) return null;
        for (const sel of ['.main-header .logo-text', '#pcx-brand b']) {
            const el = document.querySelector(sel); if (!el) continue;
            const g = glyphRects(el); if (g.length !== HB.let.length) continue;
            const a = g[0], z = g[g.length - 1], w = z.x + z.w - a.x; if (w < 20 || a.h < 8) continue;   // 글자 크기 0 으로 숨겨 둔 것(PC 화면의 머리 줄)은 건너뛴다
            const o = root.getBoundingClientRect(), land = { cx: (a.x + w / 2 - o.left) / HS, base: (a.y - o.top + a.h * HB.ascK) / HS, g: w / HB.w / HS, sub: null };
            const sEl = sel[0] === '.' ? document.querySelector('.main-header .logo-subtitle') : null, sg = sEl ? glyphRects(sEl) : [];
            if (sg.length && HB.tag) land.sub = { x: (sg[0].x - o.left) / HS, y: (sg[0].y - o.top) / HS };
            return land;
        }
        return null;
    }
    // 글자 크기(가상 칸 / CSS px)와 가운데 자리. 물이 차오르는 동안 머리 줄 크기·자리로 옮겨 간다
    const gOf = t => BR ? lerp(BR.gRest, LAND ? LAND.g : BR.gRest * .85, io(seg(t, 2.9, 4.45))) : 1;
    const axOf = t => lerp(W / 2, LAND ? LAND.cx : W / 2, io(seg(t, 2.9, 4.45)));

    // ───── 물의 움직임
    const mean = (a, x0, x1) => { const i0 = clamp(Math.round(x0 / DX), 0, NH - 1), i1 = clamp(Math.round(x1 / DX), i0, NH - 1); let q = 0; for (let i = i0; i <= i1; i++) q += a[i]; return q / (i1 - i0 + 1); };
    const tiltOf = (a, x0, x1) => clamp(Math.atan((mean(a, x1 - 5, x1) - mean(a, x0, x0 + 5)) / (x1 - x0)) * .9, -.45, .45);
    /**
     * 수면(앞줄·뒷줄)의 출렁임, 공기방울, 물에 뜬 글자의 움직임을 계산한다. 같은 시각이면 언제나 같은 결과가 나온다.
     * @returns {{reset:function, to:function(number), hf:Float32Array, hb:Float32Array, B:Array, py:Float32Array, pr:Float32Array}}
     * [연계] ← recv(boot 쪽지) / → draw 가 to(시각) 로 진행시키고 결과를 읽는다
     */
    function makeSim() {
        let hf, vf, hb, hd, tmp = new Float32Array(NH), t, seed, B, kick, em, py, pv, pr;
        const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
        const at = (a, x) => { const u = clamp(x / DX, 0, NH - 1.001), i = u | 0; return a[i] + (a[i + 1] - a[i]) * (u - i); };
        function reset() {
            hf = new Float32Array(NH); vf = new Float32Array(NH); hb = new Float32Array(NH); hd = new Float32Array(NH); t = 0; seed = 20261225; B = []; kick = 0;
            py = new Float32Array(16).fill(H + 200); pv = new Float32Array(16); pr = new Float32Array(16);
            em = Array.from({ length: Math.round(8 * WK) }, () => ({ x: 20 + rnd() * (W - 40), f: .7 + rnd() * 1.3, p: rnd() * TAU }));
        }
        function bump(v, x0, w, A) { const a = Math.max(0, ((x0 - 3 * w) / DX) | 0), b = Math.min(NH - 1, Math.ceil((x0 + 3 * w) / DX)); for (let i = a; i <= b; i++) { const q = (i * DX - x0) / w; v[i] += A * Math.exp(-q * q); } }
        function wave(h, v, dt, damp) {
            const c2 = (430 * 430) / (DX * DX) * dt, nu = 70 / (DX * DX) * dt;
            for (let i = 0; i < NH; i++) { const l = h[i ? i - 1 : 0], r = h[i < NH - 1 ? i + 1 : i]; tmp[i] = v[i] + c2 * (l + r - 2 * h[i]); }
            for (let i = 0; i < NH; i++) { const l = tmp[i ? i - 1 : 0], r = tmp[i < NH - 1 ? i + 1 : i]; v[i] = (tmp[i] + nu * (l + r - 2 * tmp[i])) * damp; }
            for (let i = 0; i < NH; i++) h[i] += v[i] * dt;
        }
        function step() {
            const dt = STEP, tc = warp(t), e = energy(tc), L = rise(tc), u = (rise(warp(t - .01)) - rise(warp(t + .01))) / .02;
            // 아래에서 밀려 올라오는 물이 수면을 흔든다
            { let n = Math.floor((8 + 90 * e) * WK * dt + rnd()); while (n-- > 0) { const w = 3 + rnd() * rnd() * 46; bump(vf, rnd() * W, w, (rnd() * 2 - 1) * (22 + 170 * e) * (.4 + rnd()) * (w < 10 ? 1.6 : 1)); } }
            while (kick < PUSH.length && tc >= PUSH[kick][0]) {
                const [, x0, w, a, tl] = PUSH[kick++]; for (let i = 0; i < NH; i++) { const x = i / (NH - 1), q = (x - x0) / w; vf[i] += a * Math.exp(-q * q) + tl * Math.cos(Math.PI * x); }
                for (let n = Math.round(-a * .7 * WK); n-- > 0;) { const x = clamp(x0 * W + (rnd() + rnd() - 1) * 95 * WK, 3, W - 3), dp = 10 + Math.pow(rnd(), 1.5) * (90 - a * .55); B.push({ x, y: L + dp, vy: -a * (.2 + rnd() * .5), r: .45 + 4.6 * Math.pow(rnd(), 4.5), ph: rnd() * TAU, w: 5 + rnd() * 8, st: 0, k: 0 }); }
            }
            const damp = Math.exp(-dt / 2 * (.7 + 3.2 * seg(tc, 3.75, 4.5)));
            for (let k = 0; k < 2; k++) wave(hf, vf, dt / 2, damp);
            { let mv = 0, mh = 0; for (let i = 0; i < NH; i++) { mv += vf[i]; mh += hf[i]; } mv /= NH; mh /= NH; for (let i = 0; i < NH; i++) { vf[i] -= mv; hf[i] -= mh * Math.min(1, dt * 6); } }
            for (let i = 0; i < NH; i++) { const h = hf[i]; hd[i] = clamp(h < 0 ? h * (1 + .3 * Math.min(1, -h / 50)) : h * (1 - .2 * Math.min(1, h / 50)), -126, 126); }
            { const k = Math.min(1, dt * 13); for (let i = 0; i < NH; i++) { let s = 0, n = 0; for (let j = -6; j <= 6; j += 2) { const q = i + j; if (q >= 0 && q < NH) { s += hd[q]; n++; } } hb[i] += (s / n - hb[i]) * k; } }
            if (tc > 4.7) { const k = Math.exp(-dt * 4.5 * seg(tc, 4.7, 5.2)); for (let i = 0; i < NH; i++) { hf[i] *= k; hb[i] *= k; } }
            // 공기방울: 아래에서 올라오는 줄기 + 수면이 거칠 때 딸려 들어온 방울. 고르게 뿌리면 탄산처럼 보여서 수면 아래에만 뭉친다
            if (L < H + 30 && tc < 4.25) {
                for (const m of em) if (Math.sin(t * m.f + m.p) > .2 - .6 * e) { let n = Math.floor((.5 + 1.6 * e) * dt + rnd()); while (n-- > 0) B.push({ x: m.x + (rnd() - .5) * 16, y: H + 6 + rnd() * 30, vy: -60, r: .7 + 4.4 * Math.pow(rnd(), 2.4), ph: rnd() * TAU, w: 5 + rnd() * 7, st: 0, k: 0 }); }
                let n = Math.floor((3 + 230 * e * e) * WK * dt + rnd()); while (n-- > 0) { let x = rnd() * W; for (let j = 0; j < 2; j++) { const x2 = rnd() * W; if (Math.abs(at(vf, x2)) > Math.abs(at(vf, x))) x = x2; } const y = L + at(hd, x) + 4 + Math.pow(rnd(), 2.4) * 100; if (y < H + 20) B.push({ x, y, vy: (30 + rnd() * 150) * e, r: .45 + 4.4 * Math.pow(rnd(), 4.5), ph: rnd() * TAU, w: 5 + rnd() * 8, st: 0, k: 0 }); }
                if (rnd() < e * 1.6 * WK * dt) B.push({ x: rnd() * W, y: H + 20, vy: -120, r: 7 + rnd() * 7, ph: rnd() * TAU, w: 2 + rnd() * 2, st: 0, k: 3 });
            }
            // 물보라: 빠르게 솟는 물마루와 벽에 부딪힌 물에서 튄다
            if (e > .25) { let n = Math.floor(e * 300 * WK * dt + rnd()); while (n-- > 0) { const x = rnd() * W, v = at(vf, x), sl = (at(hd, x + 4) - at(hd, x - 4)) / 8, wl = x < 18 || x > W - 18; if (v < (wl ? -70 : -105) * (.6 + .8 * rnd())) B.push({ x, y: L + at(hd, x) - 1, vx: (rnd() - .5) * 150 - sl * 140 + (wl ? (x < W / 2 ? 1 : -1) * rnd() * 90 : 0), vy: v * (1.05 + .5 * rnd()) - 40 - rnd() * 190, r: .9 + 3 * rnd() * rnd(), st: 2, k: 2 }); } }
            for (let i = B.length - 1; i >= 0; i--) {
                const b = B[i], lf = L + at(hd, b.x);
                if (b.st === 2) { b.vy += 1500 * dt; b.x += b.vx * dt; b.y += b.vy * dt; if (b.y > lf + 1 || b.x < -5 || b.x > W + 5) { B.splice(i, 1); bump(vf, b.x, 3, b.r * 12); if (b.r > 1.6 && b.x > 0 && b.x < W) B.push({ x: b.x, y: lf + 3, vy: 70 + rnd() * 90, r: .6 + rnd() * 1.1, ph: rnd() * TAU, w: 6 + rnd() * 6, st: 0, k: 0 }); } }
                else if (b.st === 0) {
                    const tg = -(60 + 84 * Math.sqrt(b.r)) - u * .9; b.vy += (tg - b.vy) * Math.min(1, dt * 4.5); b.ph += dt * b.w; b.x += Math.cos(b.ph) * (3 + b.r * 6) * dt; b.y += b.vy * dt;
                    if (b.y - b.r * .3 < lf) { if (b.k === 0 && b.r > 1 && rnd() < .4) { b.st = 1; b.life = .05 + rnd() * rnd() * (.25 + .6 * e); } else B.splice(i, 1); if (b.k === 0) bump(vf, b.x, 3 + b.r * 2, -b.r * 9); }
                } else { b.life -= dt; const s = (at(hd, b.x + 3) - at(hd, b.x - 3)) / 6; b.x = clamp(b.x + s * 60 * dt, 2, W - 2); b.y = lf + b.r * .1; if (b.life <= 0) { B.splice(i, 1); bump(vf, b.x, 2 + b.r, b.r * 7); } }
            }
            if (B.length > 1300) B.splice(0, B.length - 1300);
            // 물에 뜬 글자(「출렁」 방식): 글자마다 그 자리의 물 높이를 조금 늦게 따라간다. 밑동만 살짝 잠긴다
            if (BR) {
                const g = gOf(tc), X0 = axOf(tc), em2 = g * BR.F / 34, n = Math.min(16, BR.let.length);
                for (let j = 0; j < n; j++) { const o = BR.let[j], x0 = X0 + o.l * g, x1 = X0 + o.r * g, tg = L + mean(hd, x0, x1) + 3.5 * em2, vt = -u + .5 * mean(vf, x0, x1); pv[j] += ((tg - py[j]) * 150 - (pv[j] - vt) * 17) * dt; py[j] += pv[j] * dt; pr[j] += (tiltOf(hd, x0, x1) - pr[j]) * Math.min(1, dt * 10); }
            }
            t += dt;
        }
        reset();
        return { reset, get hf() { return hd; }, get hb() { return hb; }, get B() { return B; }, get py() { return py; }, get pr() { return pr; },
            /** 시각 T 까지 계산을 진행한다. 되감기면(화면 크기가 바뀌어 다시 셀 때) 처음부터 다시 계산한다 */
            to(T) { if (T < t - 1e-6) reset(); let n = 0; while (t + STEP <= T + 1e-6 && n++ < 2400) step(); } };
    }

    // ───── 물 그리기(WebGL). 좌표는 가상 칸(uV = 가상 화면 크기)
    const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
    const FS = `precision highp float;
    uniform vec2 uRes,uV;uniform float uT,uTop,uE,uSplash,uClear,uFlow,uWf;uniform sampler2D uTex,uHt;
    const float NH=192.,ZN=870.;
    float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
    vec2 h2(vec2 p){float n=h1(p);return vec2(n,h1(p+n+17.3));}
    float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
    // 수면 높이(앞줄, 뒷줄). 화면 아래쪽이 +
    vec2 HH(float x){float u=clamp(x/uV.x,0.,1.)*(NH-1.),i=floor(u),f=u-i;
      vec4 a=texture2D(uHt,vec2((i+.5)/NH,.5)),b=texture2D(uHt,vec2((min(i+1.,NH-1.)+.5)/NH,.5));
      return mix(vec2(a.r*65280.+a.g*255.,a.b*65280.+a.a*255.),vec2(b.r*65280.+b.g*255.,b.b*65280.+b.a*255.),f)/65535.*256.-128.;}
    // 맑은 물: 뒤가 비쳐 보이고(Tr), 수면 가까이만 옅게 빛난다(body)
    vec3 body(float d){d=max(d,0.);return vec3(.025,.112,.137)*exp(-d/130.)+vec3(.0065,.033,.051)*exp(-d/800.);}
    vec3 Tr(float d){return exp(-(vec3(.17,.05,.03)+max(d,0.)*vec3(.0010,.00036,.00024)));}
    // 잔물결
    float sea(vec2 p){float f=13.,w=1.,s=1.7,a=.6,o=0.,tw=0.;
      for(int i=0;i<8;i++){vec2 d=vec2(sin(a),cos(a));float x=dot(d,p)*f+uT*s,v=exp(sin(x)-1.);p-=d*v*cos(x)*w*.012;o+=v*w;tw+=w;f*=1.37;w*=.76;s*=1.13;a+=2.39;}
      return o/tw;}
    // 바닥·벽에 어리는 빛 무늬
    float caustic(vec2 uv,float t){vec2 p=mod(uv*6.2832,6.2832)-250.,i=p;float c=1.;
      for(int n=0;n<4;n++){float tt=t*(1.-3.5/float(n+1));i=p+vec2(cos(tt-i.x)+sin(tt+i.y),sin(tt-i.y)+cos(tt+i.x));c+=1./length(vec2(p.x/(sin(i.x+tt)/.005),p.y/(cos(i.y+tt)/.005)));}
      c=1.17-pow(c/4.,1.4);return pow(abs(c),8.);}
    float specks(vec2 p){vec2 i=floor(p),f=fract(p);if(h1(i+7.3)>.28)return 0.;vec2 o=.2+.6*h2(i+1.7);float r=.03+.05*h1(i+4.1);return smoothstep(r,r*.25,length(f-o))*(.3+.7*h1(i+2.9));}
    void main(){
      vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)*uV.x/uRes.x,q=px/375.;
      float EYE=uV.y*.5,CX=uV.x*.5,SP=.88+.055*clamp((EYE-uTop)/(EYE*.8),0.,1.),DEP=ZN*(1./SP-1.);
      vec2 hh=HH(px.x),hn=HH(px.x+3.);
      float Lf=uTop+hh.x,yb=EYE+(uTop+hh.y-EYE)*SP,sf=(hn.x-hh.x)/3.,sb=(hn.y-hh.y)/3.;
      vec3 bg=texture2D(uTex,px/uV).rgb;
      if(px.y<min(Lf,yb)-1.5){gl_FragColor=vec4(bg*uSplash,uSplash);return;}
      bool top=yb<Lf;float fl=uFlow/375.,fin=uWf,wf=uWf;
      float dth=(h1(gl_FragCoord.xy+fract(uT)*61.)-.5)/160.;
      // 물이 맑아지며(아래부터) 메인 화면이 비친다
      float wn=ns(vec2(q.x*3.1,(q.y+fl)*2.6-uT*.22))-.5;
      float cr=smoothstep(0.,1.,clamp(uClear*2.25-(1.-px.y/uV.y)*1.05+wn*.4,0.,1.)),s=(1.-cr)*uSplash;
      // ── 수면(위에서 비스듬히 보거나, 물속에서 올려다본 면)
      vec3 band=vec3(0.);
      float lo=min(Lf,yb),hi=max(Lf,yb);
      if(px.y>lo-1.5&&px.y<hi+1.5){
        float ec=Lf-EYE,dy=px.y-EYE;dy=abs(dy)<.5?sign(ec)*.5:dy;
        float rr=clamp(ec/dy,1.,1./SP),wz=(rr-1.)*ZN,zf=clamp(wz/DEP,0.,1.),wx=(px.x-CX)*rr+CX;
        vec2 p=vec2(wx,wz*1.5)/375.;p.y-=uT*.04;
        float e=.003,h=sea(p),gx=(sea(p+vec2(e,0.))-h)/e,gz=(sea(p+vec2(0.,e))-h)/e,k=.016+.020*uE;
        vec3 n=normalize(vec3(mix(sf,sb,zf)-gx*k,1.,(hh.y-hh.x)/DEP-gz*k*1.5));
        vec3 V=normalize(vec3(CX-wx,ec,-ZN-wz));
        float tt0=(DEP-wz);
        if(top){
          float cv=max(dot(n,V),0.),F=.02+.98*pow(1.-cv,5.);vec3 R=reflect(-V,n);
          float tt=min(tt0/max(R.z,.25),160.),hy=clamp(R.y*tt,-1.,70.);
          vec3 refl=texture2D(uTex,clamp(vec2(px.x+clamp(R.x*tt,-30.,30.),yb-hy-1.5)/uV,0.,1.)).rgb*s*smoothstep(-1.,2.,hy)*(1.-hy/90.)+vec3(.014,.04,.075)*wf;
          vec3 under=texture2D(uTex,clamp(vec2(px.x+n.x*26.,Lf+14.+zf*10.)/uV,0.,1.)).rgb*s*.8+body(6.)*(.5+1.1*h)*mix(1.,.75,zf)*wf;
          band=mix(under,refl,F);
          vec3 Lk=normalize(vec3(.02,.33,.94));float sp=max(dot(R,Lk),0.);
          band+=vec3(.86,.97,1.)*(pow(sp,420.)*.6+pow(sp,26.)*.035)*wf;
          band*=1.-.45*smoothstep(.82,1.,zf);
        }else{
          vec3 nd=-n;float cv=max(dot(nd,V),0.);vec3 R=reflect(-V,nd);
          float tt=tt0/max(R.z,.08),dep=max(-R.y*tt,0.);
          vec3 mir=min(texture2D(uTex,clamp(vec2(px.x+nd.x*30.+sf*10.,Lf+6.+dep*.9)/uV,0.,1.)).rgb,vec3(.10,.34,.46))*s*Tr(dep)*.8+body(dep*1.2+4.)*(.9+1.3*h)*wf;
          float win=smoothstep(.50,.66,cv);
          band=mix(mir,vec3(.42,.72,.80)*wf,win*.5);
          band*=1.-.30*smoothstep(.85,1.,zf);
          band+=max(texture2D(uTex,clamp((px+vec2(sf*8.,0.))/uV,0.,1.)).rgb-vec3(.05,.12,.22),0.)*vec3(.62,.95,1.)*s;
        }
      }
      // ── 물속
      vec3 vol=vec3(0.),lit=vec3(0.);float d=px.y-Lf,aV=0.;
      float volTop=top?Lf:yb;
      if(px.y>volTop-1.5){
        float dd=max(d,0.);
        vec2 w=vec2(wn,ns(vec2(q.x*2.7+5.,(q.y+fl)*3.3+uT*.19))-.5);
        w+=.5*(vec2(ns(vec2(q.x*9.+uT*.4,(q.y+fl)*9.)),ns(vec2(q.x*8.+3.,(q.y+fl)*8.-uT*.35)))-.5);
        vec2 off=w*(2.4+10.*uE)*(.35+.65*exp(-dd/260.))+vec2(sf*18.,-abs(sf)*10.)*exp(-dd/46.);
        vec3 wall=texture2D(uTex,clamp((px+off*wf)/uV,0.,1.)).rgb;
        vol=wall*mix(vec3(1.),Tr(dd),wf)*s;
        aV=1.-(1.-s)*mix(1.,exp(-(.05+dd*.0003)),wf);
        vec3 ins=body(dd)*(.84+.36*ns(vec2(q.x*1.7+uT*.03,(q.y+fl)*1.3)));
        // 수면을 뚫고 내려오는 빛줄기. 수면이 오목한 곳에서 더 밝다
        vec2 sun=vec2(uV.x*.653,uTop-560.),dir=px-sun;float an=dir.x/dir.y,x0=sun.x+an*(uTop-sun.y);
        float ry=ns(vec2(an*8.+uT*.11,uT*.17))*.5+ns(vec2(an*21.-uT*.16,4.+uT*.27))*.32+ns(vec2(an*55.+uT*.21,9.-uT*.33))*.18;
        ry=smoothstep(.40,.78,ry);
        float cur=HH(x0-7.).x+HH(x0+7.).x-2.*HH(x0).x;ry*=clamp(1.+cur*.35,.35,2.2);
        vec3 fall=exp(-dd*vec3(.0070,.0034,.0028));
        lit=vec3(.26,.56,.62)*ry*.40*fall*smoothstep(0.,26.,dd);
        float ca=caustic(vec2(q.x,q.y+fl*.6)*1.9+w*.10,uT*.85);
        lit+=vec3(.32,.66,.70)*ca*(.10+.10*uE)*exp(-dd/190.);
        // 물에 떠다니는 알갱이
        vec2 sp=px+vec2(w.x*10.,uFlow+w.y*10.);
        float sk=specks(sp/13.+vec2(uT*.05,0.))+.55*specks(sp/29.+vec2(5.-uT*.03,3.));
        lit+=vec3(.50,.82,.88)*sk*.42*fall;
        // 거친 수면 바로 아래의 흰 거품과 뿌연 공기방울
        float fo=uE*smoothstep(.10,.55,abs(sf)*1.3+ns(vec2(px.x*.05+uT*1.3,uT*.9))*.5-.12);
        lit+=vec3(.80,.95,1.)*fo*exp(-dd/(4.+13.*fo))*(.5+.5*ns(vec2(px.x*.6,dd*.5-uT*6.)))*.55;
        lit+=vec3(.30,.56,.62)*uE*exp(-dd/70.)*ns(vec2(px.x*.022+uT*.7,dd*.03-uT*1.6))*.20;
        vol+=(ins+vec3(.06,.25,.28)*exp(-dd/14.)*.5)*wf;
        vol*=1.-.22*pow(abs(px.x/uV.x-.5)*2.,3.);
        lit*=mix(1.,.75,cr)*wf;
      }
      // ── 합치기
      float aF=smoothstep(-.75,.75,px.y-Lf),aB=smoothstep(-.75,.75,px.y-yb);
      vec3 wcol;float inW,a,aBand=1.-(1.-s)*(1.-.8*wf);
      if(top){wcol=mix(band,vol+lit,aF);a=mix(aBand,aV,aF);inW=aB;}else{wcol=mix(band,vol+lit,aB);a=mix(aBand,aV,aB);inW=aF;}
      // 유리에 닿은 수면 테두리: 가늘고 밝은 선, 바로 아래 어두운 띠
      float li=(.40+.60*ns(vec2(px.x*.09+uT*.8,uT*.6)))*(.7+.6*clamp(.3-sf*2.2,0.,1.));
      float dk=.40*wf*exp(-pow((d-3.4)/2.3,2.))*inW;wcol*=1.-dk;a=max(a,dk*.8);
      float line=exp(-pow((d-.3)/1.05,2.))*li*fin;
      wcol+=vec3(.78,.96,1.)*line*.85;a=max(a,line*.9);
      if(top){float l2=exp(-pow((px.y-yb)/1.1,2.))*.22*fin;wcol+=vec3(.5,.85,.9)*l2;}
      wcol=wcol/(1.+.14*wcol)+dth*wf;a=max(a,max(wcol.r,max(wcol.g,wcol.b))*.5);
      vec3 air=bg*uSplash;
      vec3 outc=mix(air,clamp(wcol,0.,1.),inW);float outa=mix(uSplash,a,inW);
      gl_FragColor=vec4(outc,outa);
    }`;
    const PVS = `attribute vec4 p;uniform vec2 uRes,uV;uniform float uFade;varying float vR,vB,vK,vS;
    void main(){float sc=uRes.x/uV.x;vK=floor(p.w);vB=fract(p.w)*uFade;vR=p.z*sc;vS=vR*2.+3.;gl_PointSize=vS;gl_Position=vec4(p.x/uV.x*2.-1.,1.-p.y/uV.y*2.,0.,1.);}`;
    const PFS = `precision mediump float;varying float vR,vB,vK,vS;
    void main(){vec2 p=(gl_PointCoord*2.-1.)*vS*.5;float d=length(p),r=vR,cov=smoothstep(r+.7,r-.7,d);if(cov<=0.)discard;
      float q=d/r;vec3 add=vec3(0.);float dark=0.;
      if(vK>2.5){add=vec3(.40,.78,.88)*smoothstep(r,r*.5,d)*.075+vec3(.6,.9,1.)*smoothstep(.72,.95,q)*cov*.05;}
      else if(vK>1.5){vec2 g=p/r-vec2(-.3,-.35);add=vec3(.50,.80,.92)*cov*.42+vec3(1.)*exp(-dot(g,g)/.08)*.5*cov;dark=cov*.25;}
      else if(r<1.5){add=vec3(.72,.94,1.)*cov*.5;}
      else{vec2 u=p/r;float up=clamp(-u.y,0.,1.),dn=clamp(u.y,0.,1.);
        dark=smoothstep(.60,.97,q)*cov*.40;
        add+=vec3(.86,.98,1.)*smoothstep(.48,.90,q)*smoothstep(.20,.95,up)*cov*.80;
        add+=vec3(.28,.72,.78)*smoothstep(.55,.9,q)*smoothstep(.4,.95,dn)*cov*.28;
        vec2 g=u-vec2(-.36,-.42);add+=vec3(1.)*exp(-dot(g,g)/.03)*.9*cov;
        add+=vec3(.22,.55,.60)*(1.-q)*cov*.10;
        if(vK>.5)add*=1.25;}
      gl_FragColor=vec4(add*vB+vec3(0.,.04,.08)*dark*vB,dark*vB);}`;
    /**
     * 물을 그리는 WebGL 도구를 만든다. WebGL 을 못 쓰거나 셰이더가 안 만들어지는 기기에서는 null (→ 물 없는 대체 화면).
     * @param {HTMLCanvasElement|OffscreenCanvas} cv @returns {?{size:function(number), draw:function}}
     * [연계] ← recv(boot 쪽지) / → draw
     */
    function waterGL(cv) {
        let g = null; try { g = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false }); } catch (e) { g = null; }
        if (!g) return null;
        let bad = false;
        const sh = (ty, s) => { const o = g.createShader(ty); g.shaderSource(o, s); g.compileShader(o); if (!g.getShaderParameter(o, g.COMPILE_STATUS)) bad = true; return o; };
        const prog = (v, f, at) => {
            const p = g.createProgram(); g.attachShader(p, sh(g.VERTEX_SHADER, v)); g.attachShader(p, sh(g.FRAGMENT_SHADER, f)); g.bindAttribLocation(p, 0, at); g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) bad = true;
            const U = {}; if (!bad) for (let i = 0, n = g.getProgramParameter(p, g.ACTIVE_UNIFORMS); i < n; i++) { const nm = g.getActiveUniform(p, i).name; U[nm] = g.getUniformLocation(p, nm); } return { p, U };
        };
        const A = prog(VS, FS, 'a'), Bp = prog(PVS, PFS, 'p'); if (bad) return null;
        const tri = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, tri); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
        const pts = g.createBuffer(); g.enableVertexAttribArray(0);
        const tex = f => { const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); for (const [k, v] of [[g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE], [g.TEXTURE_MIN_FILTER, f], [g.TEXTURE_MAG_FILTER, f]]) g.texParameteri(g.TEXTURE_2D, k, v); return t; };
        const t0 = tex(g.LINEAR), t1 = tex(g.NEAREST);
        g.bindTexture(g.TEXTURE_2D, t0); g.texImage2D(g.TEXTURE_2D, 0, g.RGB, 1, 1, 0, g.RGB, g.UNSIGNED_BYTE, new Uint8Array(3));
        // 그래픽 장치(GPU) 없이 CPU 로 그리는 브라우저인가(SwiftShader · llvmpipe 등). 느릴 것이 뻔하니 처음부터 가장 낮은 선명도로 그린다(layout).
        // [왜] 그런 브라우저의 일꾼에서는 캔버스 크기를 바꿀 때마다 메인 스레드의 답을 기다린다(2026-12-26 크롬 추적 기록:
        //      SharedGpuContext::CreateContextProviderIfNeeded). 도중에 선명도를 낮추면 앱이 바쁜 동안 그대로 멈춘다 — 일꾼으로 옮긴 보람이 없어진다.
        let soft = false; try { const e = g.getExtension('WEBGL_debug_renderer_info'); soft = !!e && /swiftshader|llvmpipe|software/i.test(String(g.getParameter(e.UNMASKED_RENDERER_WEBGL))); } catch (e) { soft = false; }
        return {
            soft,
            /** 그리는 해상도를 정한다. r = 가상 1칸당 픽셀 수 */
            size(r) { const w = Math.round(W * r), h = Math.round(H * r); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } },
            /** src: 물에 비칠 배경 그림(없으면 지난 것) · ht: 수면 높이 · pb/np: 방울 · u: 셰이더에 넘길 값 */
            draw(src, ht, pb, np, u) {
                g.viewport(0, 0, cv.width, cv.height); g.disable(g.BLEND); g.useProgram(A.p);
                g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, t0); if (src) g.texImage2D(g.TEXTURE_2D, 0, g.RGB, g.RGB, g.UNSIGNED_BYTE, src);
                g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, t1); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, NH, 1, 0, g.RGBA, g.UNSIGNED_BYTE, ht);
                g.uniform1i(A.U.uTex, 0); g.uniform1i(A.U.uHt, 1); g.uniform2f(A.U.uRes, cv.width, cv.height); g.uniform2f(A.U.uV, W, H);
                for (const k in u) if (A.U[k]) g.uniform1f(A.U[k], u[k]);
                g.bindBuffer(g.ARRAY_BUFFER, tri); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0); g.drawArrays(g.TRIANGLES, 0, 3);
                if (np) {
                    g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); g.useProgram(Bp.p); g.uniform2f(Bp.U.uRes, cv.width, cv.height); g.uniform2f(Bp.U.uV, W, H); g.uniform1f(Bp.U.uFade, u.uFade);
                    g.bindBuffer(g.ARRAY_BUFFER, pts); g.bufferData(g.ARRAY_BUFFER, pb.subarray(0, np * 4), g.DYNAMIC_DRAW); g.vertexAttribPointer(0, 4, g.FLOAT, false, 0, 0); g.drawArrays(g.POINTS, 0, np);
                }
            } };
    }

    // ───── [그리는 쪽] 화면 조립. wc = 물(WebGL), cv = 물 위 글자(2D, 화면 픽셀 그대로), tx = 물에 비칠 배경(로고·안내 글·물에 잠긴 글자)
    // wc · cv 는 화면 쪽이 만들어 boot 쪽지로 넘겨준다(일꾼에게는 화면에 붙은 캔버스의 「그리는 권한」만 넘어온다)
    let wc = null, cv = null, c = null, TXT = null;
    const tx = mkc(), tc = tx.getContext('2d'), TXS = 2;
    const ht = new Uint8Array(NH * 4), pb = new Float32Array(1300 * 4);
    let gl = null, sim = null, CS = 1, res = 1, resCap = 9, cw = 0, ch = 0;   // resCap: 느려서 한 번 낮춘 선명도는 화면을 다시 맞출 때도 도로 올리지 않는다
    let T = 0, TR = 0, last = 0, late = 0, dead = false, fin = false, running = false, landFrozen = false, shown = false;
    const STAT = { frames: 0, maxGap: 0, slow: 0 };   // 그린 장면 수 · 장면 사이의 가장 긴 틈(ms) · 틈이 50ms 를 넘은 횟수 — 끝날 때 화면 쪽에 알린다(SplashWater.stats)
    /** 그리는 쪽 → 화면 쪽 쪽지. 일꾼 안에서는 postMessage, 메인 스레드에서 그릴 때는 onEngine 을 바로 부른다 */
    const toHost = m => { if (IN_WORKER) self.postMessage(m); else onEngine(m); };
    /** 화면 쪽이 보낸 그림(글자 · 글 조각). 일꾼에게는 캔버스 대신 픽셀 덩어리(img)로 오므로 캔버스에 옮겨 담는다 */
    function withCanvas(o) { if (o && !o.cv) { const x = o.cv = mkc(); x.width = o.img.width; x.height = o.img.height; x.getContext('2d').putImageData(o.img, 0, 0); o.img = null; } return o; }

    /**
     * 화면 크기에 맞춰 가상 화면·캔버스·로고·글자를 다시 맞춘다. 화면 쪽이 크기와 글자를 재서 쪽지로 알려 준다(화면이 돌아가거나 창 크기가 바뀔 때마다).
     * 예: 360×640 휴대폰 → W 375, H 667 · 412×915 → W 375, H 833 · 펼친 폴더블 884×1104 → W 512, H 640
     * @param {{cw:number, ch:number, dpr:number, brand:?Object, text:?Object, land:?Object}} m - 화면 크기(CSS px) · 글자 그림(buildBrand) · 글 조각(buildText) · 내려앉을 자리(measureLand)
     * [연계] ← recv(boot · layout 쪽지) / → makeMark · setLand · sim.reset
     */
    function layout(m) {
        cw = m.cw; ch = m.ch; if (cw < 2 || ch < 2) return;
        S = Math.min(cw / 375, ch / 640); W = cw / S; H = ch / S; DX = W / (NH - 1); WK = W / 375;
        MKY = Math.round(H * .48); RESTB = MKY + 162; LABY = MKY + 210;
        L0 = H + 40; L1 = Math.min(H - 40, LABY + 38); LEND = 79;   // L1: 기다리는 동안의 물 높이 = 글자·안내 글 바로 밑
        const dpr = m.dpr || 1, cd = Math.min(dpr, 3), pw = Math.round(cw * cd), ph = Math.round(ch * cd);
        // 크기가 그대로면 건드리지 않는다(아래 tx · 로고도 같다). 캔버스 크기를 다시 잡으면 그림판을 새로 만드는데,
        // GPU 없는 브라우저의 일꾼에서는 그때마다 메인 스레드의 답을 기다린다 — 앱이 바쁘면 그동안 그림이 멈춘다(waterGL 의 soft 주석)
        if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; } CS = cv.width / W;
        if (gl) { const tw = Math.round(W * TXS), th = Math.round(H * TXS); if (tx.width !== tw || tx.height !== th) { tx.width = tw; tx.height = th; } res = Math.min(resCap, gl.soft ? .75 : clamp(S * dpr * .6, 1, 2.2)); gl.size(res); }
        if (!MARK || MARKW !== W) { MARK = makeMark(W, markGeom(W)); MARKW = W; }
        BR = withCanvas(m.brand) || null; TXT = withCanvas(m.text) || null; landFrozen = false; setLand(m.land || null);
        if (sim) sim.reset();
    }
    /** 글자가 내려앉을 자리를 정한다. 물이 다 찼을 때의 높이(LEND)는 그 글자 바로 아래다 */
    function setLand(l) { LAND = l; if (!landFrozen) LEND = l ? l.base + 11 : 79; }

    /** 수면선 위쪽(또는 아래쪽)만 그리도록 자른다 */
    function clipLine(k, L, below, pad) { const hf = sim.hf; k.beginPath(); k.moveTo(0, below ? H + 10 : -10); for (let i = 0; i < NH; i += 2) k.lineTo(i * DX, L + hf[i] + pad); k.lineTo(W, L + hf[NH - 1] + pad); k.lineTo(W, below ? H + 10 : -10); k.closePath(); k.clip(); }
    /**
     * 글자를 물 위에 띄워 그린다. 글자 밑동만 살짝 잠기고, 글자마다 그 자리의 물 높이를 따른다(윗줄 손글씨는 아랫줄 글자들을 따라 휜다).
     * 물이 다 차오를 즈음에는 머리 줄의 제자리로 옮겨 간다.
     * @param {CanvasRenderingContext2D} k @param {number} t - 연출 시각 τ @param {number} L - 물 높이 @param {boolean} below - true 면 물에 잠긴 부분만(물에 비칠 배경용)
     * [연계] ← draw / → sim.py·pr(글자별 높이·기울기) · BR · LAND
     */
    function drawBrand(k, t, L, below) {
        if (!BR) return;
        const a = (STILL ? 1 : seg(TR, 1.1, 2.1)) * (LAND ? 1 : 1 - seg(t, 3.5, 4.1)); if (a <= 0 || (below && L >= H + 40)) return;
        const g = gOf(t), ax = axOf(t), em = g * BR.F / 34, up = LAND ? io(seg(t, 3.95, 4.6)) : 0, ua = LAND ? seg(t, 3.95, 4.3) : 0, P = BR.P, R = BR.R;
        const fy = y => lerp(Math.min(RESTB, y), LAND ? LAND.base : RESTB, up), afloat = y => clamp((RESTB - y) / 8) * (1 - up);
        const LT8 = BR.let, yOf = j => gl ? sim.py[j] : RESTB + 50, xOf = j => ax + (LT8[j].l + LT8[j].r) / 2 * g;
        // 윗줄은 아랫줄 글자들이 떠 있는 높이를 이어 만든 곡선을 따른다(물결이 가팔라도 두 줄이 겹치지 않는다)
        const curve = X => { const n = LT8.length; if (n < 2) return yOf(0); let j = 0; while (j < n - 2 && X > xOf(j + 1)) j++; return yOf(j) + (yOf(j + 1) - yOf(j)) * clamp((X - xOf(j)) / (xOf(j + 1) - xOf(j)), -.6, 1.6); };
        const body = () => {
            const tg = BR.tag;
            if (tg) {   // 윗줄: 가는 세로 조각으로 나눠 물결을 따라 휘게 그린다
                const sub = LAND && LAND.sub, dx = sub ? up * (sub.x - (LAND.cx + tg.l * LAND.g)) : 0, dy = sub ? up * (sub.y - (LAND.base + tg.top * LAND.g)) : 0;
                k.save(); if (LAND && !sub) k.globalAlpha *= 1 - up;
                for (let u = Math.floor(tg.l - P), u1 = Math.ceil(tg.r + P); u < u1; u++) { const X = ax + (u + .5) * g, y = fy((curve(X - 9) + curve(X) + curve(X + 9)) / 3); k.drawImage(BR.cv, (u - tg.l + P) * R, tg.sy * R, R, (tg.h + 2 * P) * R, ax + u * g + dx, y + (tg.top - P) * g + dy, g + .5 / CS, (tg.h + 2 * P) * g); }
                k.restore();
            }
            BR.let.forEach((o, j) => {
                const cx = (o.l + o.r) / 2, y = yOf(j), rot = sim.pr[j] * afloat(y);
                k.save(); k.translate(ax + cx * g, fy(y)); k.rotate(rot); k.scale(g, g); k.drawImage(BR.cv, o.sx * R, 0, (o.r - o.l + 2 * P) * R, (o.h + 2 * P) * R, o.l - cx - P, o.top - P, o.r - o.l + 2 * P, o.h + 2 * P); k.restore();
            });
        };
        const put = al => { if (al <= 0) return; k.save(); k.globalAlpha = al; body(); k.restore(); };
        if (!below && ua > 0) put(a * ua);   // 제자리로 올라갈 때는 물마루에 가려지지 않게 통째로 겹쳐 그린다
        if (!below && ua >= 1) return;       // 다 올라온 뒤에는 한 번만 그린다(두 번 겹치면 글자 가장자리가 굵어져 진짜 머리 줄 글자와 달라 보인다)
        k.save(); if (gl && L < H + 40) clipLine(k, L, below, below ? -6 : 0); put(below ? a * (1 - ua) : a); k.restore();
    }
    /**
     * 물 뒤에 깔리는 배경을 그린다: 어두운 바탕, 가운데 로고(선이 그려지고 빛이 지나간다), 불러오는 중 안내 글, 버전 줄.
     * @param {CanvasRenderingContext2D} k @param {number} t - 연출 시각 τ @param {number} tr - 실제 시각(초)
     * [연계] ← draw / → MARK.draw · putText · PROG
     */
    function backdrop(k, t, tr) {
        const gr = k.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#050a14'); gr.addColorStop(.5, '#071a33'); gr.addColorStop(1, '#050a14'); k.fillStyle = gr; k.fillRect(0, 0, W, H);
        // 선이 그려지고, 빛이 선을 따라 지나간다(LT, 실제 시간). 물에 잠긴 뒤에는 옅어진다
        const p = STILL ? 1 : io(seg(tr, LT[0], LT[1])), al = (1 - .55 * seg(t, 2.85, 3.15)) * (1 - seg(t, 3.3, 3.75));
        let lk = sm(seg(tr, LT[2], LT[3]));
        // 자료를 기다리는 동안에는 빛이 2.6초마다 다시 지나간다. 물이 차오르기 시작하면 새 빛은 보내지 않고, 지나가던 빛은 물속에서 끝까지 간다
        if (tr > LT[3]) { const s = LT[2] + 2.6 * Math.floor((tr - LT[2]) / 2.6); lk = s < AT ? sm(seg(tr, s, s + 1.2)) : 1; }
        if (STILL) lk = 1;
        if (MARK && p > 0 && al > 0) { k.save(); k.globalAlpha = al; k.drawImage(MARK.draw(p, lk), 0, MKY - MARK.MY, W, MARK.CH); k.restore(); }
        const a = (STILL ? 1 : seg(tr, .7, 1.25)) * (1 - seg(t, 2.25, 2.45));
        if (a > 0) { k.save(); k.globalAlpha = a; putText(k, READY < Infinity || PROG.done ? ['done'] : ['label', ' ', ...String(Math.round(PQ * 100)), '%'], W / 2, LABY); k.restore(); }
        putText(k, ['ver'], W / 2, H - 24);
    }
    /**
     * 화면 쪽이 앱 글꼴로 미리 그려 둔 글 조각(TXT)을 이어 붙여 가운데 정렬로 그린다. 일꾼 안에는 앱 글꼴이 없어 글자를 직접 쓰면 모양이 달라진다.
     * 예: putText(k, ['label', ' ', '5', '2', '%'], W / 2, LABY) → 「기상 특보 불러오는 중… 52%」
     * @param {CanvasRenderingContext2D} k @param {Array<string>} keys - 조각 이름(buildText 가 만든 것) @param {number} cx - 가운데 x @param {number} y - 글자 밑줄 y
     * [연계] ← backdrop / → TXT(화면 쪽 buildText)
     */
    function putText(k, keys, cx, y) {
        if (!TXT) return;
        const rs = keys.map(q => TXT.run[q]).filter(Boolean), sc = TXT.sc; let x = cx - rs.reduce((n, r) => n + r.w, 0) / 2;
        for (const r of rs) { if (r.pw) k.drawImage(TXT.cv, r.x, r.y, r.pw, r.ph, x - TXT.pad, y - TXT.base, r.pw / sc, r.ph / sc); x += r.w; }
    }
    /**
     * 실제 시각 tr 의 한 장면을 그린다.
     * @param {number} tr - 시작 화면이 뜬 뒤 지난 시간(초)
     * [연계] ← frame · recv(boot — 바탕 한 장) / → sim.to · backdrop · drawBrand · gl.draw
     */
    function draw(tr) {
        const t = warp(tr); TR = tr;
        c.setTransform(CS, 0, 0, CS, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, W, H);
        if (!gl) { backdrop(c, t, tr); drawBrand(c, t, H + 100, false); return; }
        sim.to(tr);
        const L = rise(t), e = energy(t), live = t < 4.6;
        if (live) { tc.setTransform(TXS, 0, 0, TXS, 0, 0); tc.globalAlpha = 1; backdrop(tc, t, tr); drawBrand(tc, t, L, true); }
        const hf = sim.hf, hb = sim.hb; for (let i = 0; i < NH; i++) { const a = Math.round((clamp(hf[i], -127.9, 127.9) + 128) / 256 * 65535), b = Math.round((clamp(hb[i], -127.9, 127.9) + 128) / 256 * 65535); ht[i * 4] = a >> 8; ht[i * 4 + 1] = a & 255; ht[i * 4 + 2] = b >> 8; ht[i * 4 + 3] = b & 255; }
        const B = sim.B, n = Math.min(B.length, 1300); for (let i = 0; i < n; i++) { const b = B[i]; pb[i * 4] = b.x; pb[i * 4 + 1] = b.y; pb[i * 4 + 2] = b.r; pb[i * 4 + 3] = (b.st === 1 ? 1 : b.k) + (b.k === 2 ? .9 : clamp(Math.exp(-(b.y - L) / 520), .3, .99)); }
        const wf = 1 - io(seg(t, 4.45, 5.45));
        gl.draw(live ? tx : null, ht, pb, n, { uT: tr + 2, uTop: L, uE: e, uSplash: 1 - seg(t, 4.05, 4.55), uClear: seg(t, 3, 4.6), uFlow: L0 - L, uFade: wf, uWf: wf });
        drawBrand(c, t, L, false);
    }

    /**
     * 한 장면씩 그려 나간다(화면 주사율마다). 끝나면 화면 쪽에 알리고 스스로 멈춘다.
     * @param {number} now - requestAnimationFrame 이 주는 시각(ms)
     * [연계] ← recv(layout 쪽지) · 자기 자신 / → extend · draw · toHost(live · shown · end · fade · fail)
     */
    function frame(now) {
        if (dead) return;
        try {
            const gap = last ? now - last : 0; last = now;
            if (gap) { STAT.frames++; if (gap > STAT.maxGap) STAT.maxGap = Math.round(gap); if (gap > 50) STAT.slow++; }
            // 느린 기기에서는 물의 선명도를 낮춘다
            if (gap > 30 && gap < 400) { if (++late > 14 && gl && res > .75) { late = 0; res = resCap = Math.max(.75, res * .82); gl.size(res); } } else late = Math.max(0, late - .3);
            T += Math.min(.25, gap / 1000);   // 실제 흐른 시간만큼 나아간다. 잠깐 멈췄다 돌아오면(메인 스레드에서 그릴 때 다른 스크립트를 읽는 동안 등) 그 사이는 건너뛰지 않고 이어 간다
            if (cw >= 2 && ch >= 2) {
                extend(T);
                // 물이 차오르기 시작하면 글자가 내려앉을 자리와 물 높이를 굳히고, 화면 쪽에 알려 진짜 머리 줄 글자를 잠깐 감추게 한다
                if (gl && !landFrozen && warp(T) >= 2.3) { landFrozen = true; toHost({ type: 'live', land: !!LAND }); }
                draw(T);
                if (gl && !shown) { shown = true; toHost({ type: 'shown' }); }
            }
        } catch (err) { dead = true; toHost({ type: 'fail', msg: err && err.message }); return; }
        if (gl) { if (T >= ENDR) { dead = true; toHost({ type: 'end', stats: STAT }); return; } }
        else if (fin && (STILL || T >= LT[1])) { dead = true; toHost({ type: 'fade' }); return; }
        requestAnimationFrame(frame);
    }
    /**
     * 화면 쪽이 보낸 쪽지를 받는다.
     *  boot   { wc, cv, still, cw?, ch?, dpr? }  캔버스를 넘겨받아 그릴 채비를 한다. 크기가 같이 오면(머리에서 미리 띄운 일꾼) 바탕 한 장을 그려 둔다
     *  layout { cw, ch, dpr, brand, text, land, prog, t0 }  화면 크기 · 글자 그림 · 글 조각. 처음 받으면 그리기를 시작한다(t0 = 이미 흐른 시간, 초)
     *  set    { prog?, text?, land? }            자료를 불러온 정도 · 안내 글 조각 · 글자가 내려앉을 자리가 바뀌었다
     *  ready  { land? }                          자료가 다 준비됐다 → 물이 차오르고 걷히는 시간표를 정하고, 끝까지 남은 시간을 알려 준다(eta)
     *  stop                                      그만 그린다
     * @param {Object} m - 쪽지
     * [연계] ← 화면 쪽 send (일꾼에서는 self.onmessage) / → waterGL · makeSim · layout · draw · frame · markReady · toHost
     */
    function recv(m) {
        try {
            if (m.type === 'boot') {
                if (typeof requestAnimationFrame !== 'function') throw new Error('일꾼 안에서 requestAnimationFrame 을 못 쓴다');
                wc = m.wc; cv = m.cv; STILL = !!m.still; c = cv.getContext('2d');
                if (!c) throw new Error('2D 캔버스를 못 쓴다');
                gl = STILL ? null : waterGL(wc);
                // 물을 그리던 WebGL 이 끊기면(메모리 부족 등) 물 없는 화면으로 이어 간다
                if (gl) wc.addEventListener('webglcontextlost', e => { e.preventDefault(); gl = null; toHost({ type: 'nogl' }); });
                sim = makeSim();
                toHost({ type: 'hello', gl: !!gl });
                // 머리에서 미리 띄운 일꾼: 화면에 붙기 전에 바탕 한 장을 그려 둔다.
                // [왜] 일꾼이 그린 첫 장면은 메인 스레드가 한 번 받아 줘야 화면에 이어진다. 미리 한 장 그려 두면 시작 화면이 붙은 뒤 메인 스레드가
                //      한 번만 쉬어도 이어지고, 그 뒤로는 메인 스레드가 막혀도 그림이 계속 나온다(2026-12-26 화면 녹화로 확인 — README 「일꾼」).
                //      WebGL 을 여는 일과 첫 그림판을 만드는 일도 메인 스레드의 답을 한 번씩 기다린다(크롬 추적 기록: CreateWebGLGraphicsContextProvider ·
                //      SharedGpuContext::CreateContextProviderIfNeeded). 그 기다림도 여기서 미리 치른다.
                if (gl && m.cw >= 2 && m.ch >= 2) { layout(m); draw(0); }
            } else if (m.type === 'layout') {
                if (m.prog) PROG = m.prog;
                layout(m);
                if (!running) { running = true; T = m.t0 || 0; requestAnimationFrame(frame); }
            } else if (m.type === 'set') {
                if (m.prog) PROG = m.prog;
                if (m.text) TXT = withCanvas(m.text);
                if ('land' in m && !landFrozen) setLand(m.land);
            } else if (m.type === 'ready') {
                if ('land' in m && !landFrozen) setLand(m.land);
                if (fin) return; fin = true;
                if (gl) { markReady(); toHost({ type: 'eta', ms: Math.max(0, ENDR - T) * 1000 }); }
                else toHost({ type: 'eta', ms: STILL ? 0 : Math.max(0, LT[1] - T) * 1000, fade: true });
            } else if (m.type === 'stop') dead = true;
        } catch (err) { dead = true; toHost({ type: 'fail', msg: err && err.message }); }
    }
    // 일꾼 안에서는 여기까지다: 쪽지를 받아 그리기만 한다
    if (IN_WORKER) { self.onmessage = e => recv(e.data); return; }

    // ═════ [화면 쪽] 여기부터는 메인 스레드에서만 돈다: 캔버스를 만들고, 글자와 화면을 재서 그리는 쪽에 알리고, 끝나면 시작 화면을 떼어 낸다
    const mk = cls => { const x = document.createElement('canvas'); x.className = cls; x.setAttribute('aria-hidden', 'true'); return x; };
    let root = null, verEl = null, bodyFont = 'sans-serif', HB = null, HS = 1, hcw = 0, hch = 0, t0 = 0;   // HB: 글자 그림(buildBrand) · HS: 가상 1칸 = CSS px
    let wcEl = mk('splash-water-gl'), cvEl = mk('splash-water-2d'), worker = null, hello = null;          // hello: 그리는 쪽의 첫 답({ gl: 물을 그릴 수 있는지 })
    let cb = null, asked = false, closed = false, fading = false, safety = 0, brandDirty = false, landAt = 0, liveOn = false, sentLand = '', sentProg = '';

    /** 그리는 쪽에 쪽지를 보낸다. 일꾼이 있으면 일꾼에게(tr = 통째로 넘길 것), 없으면 같은 스레드의 recv 를 바로 부른다 */
    function send(m, tr) { if (worker) worker.postMessage(m, tr || []); else recv(m); }
    /** 일꾼에게 보낼 그림(글자 · 글 조각)은 캔버스 대신 픽셀 덩어리로 바꾼다(캔버스는 일꾼에게 못 보낸다). 메인 스레드에서 그릴 때는 그대로 쓴다 */
    function ship(o, tr) { if (!worker || !o) return o; const x = o.cv, img = x.getContext('2d').getImageData(0, 0, x.width, x.height); tr.push(img.data.buffer); return Object.assign({}, o, { cv: null, img }); }
    /**
     * 안내 글과 버전 줄에 쓸 글 조각을 앱 글꼴로 미리 그려 한 장에 모은다(그리는 쪽이 putText 로 이어 붙인다).
     * 예: buildText('기상 특보 불러오는 중…') → { cv, sc: 3, pad: 3, base: 19, run: { '0': {x, y, pw, ph, w}, …, '%': …, ' ': …, done: …, label: …, ver: … } }
     * @param {string} label - 지금 단계의 안내 문구 @returns {{cv:HTMLCanvasElement, sc:number, pad:number, base:number, run:Object}} w = 글자 폭(가상 칸), pw·ph = 그림 크기(px)
     * [연계] ← relayout · hostTick(문구가 바뀌었을 때) / → 그리는 쪽 putText
     */
    function buildText(label) {
        const SC = 3, PAD = 3, RH = 26, BASE = 19, k = document.createElement('canvas').getContext('2d', worker ? { willReadFrequently: true } : undefined);
        const f1 = '500 13px ' + bodyFont, c1 = '#b9d3ec', ver = (verEl && verEl.textContent) || '';
        const rows = [[f1, c1, [...'0123456789%', ' ']], [f1, c1, [['done', '준비 완료']]], [f1, c1, [['label', label || '불러오는 중…']]], ['11px ' + bodyFont, 'rgba(200,215,235,.42)', [['ver', ver]]]];
        const run = {}; let wmax = 1;
        rows.forEach((r, i) => { k.font = r[0]; let x = 0; for (const q of r[2]) { const [key, str] = typeof q === 'string' ? [q, q] : q, w = k.measureText(str).width, pw = Math.ceil((w + 2 * PAD) * SC); run[key] = { str, x, y: i * RH * SC, pw: str.trim() ? pw : 0, ph: RH * SC, w }; x += pw; } wmax = Math.max(wmax, x); });
        k.canvas.width = wmax; k.canvas.height = rows.length * RH * SC; k.setTransform(SC, 0, 0, SC, 0, 0); k.textBaseline = 'alphabetic';
        rows.forEach((r, i) => { k.font = r[0]; k.fillStyle = r[1]; for (const q of r[2]) { const o = run[typeof q === 'string' ? q : q[0]]; if (o.pw) k.fillText(o.str, o.x / SC + PAD, i * RH + BASE); } });
        return { cv: k.canvas, sc: SC, pad: PAD, base: BASE, run };
    }
    /**
     * 화면 크기 · 글자 그림 · 글 조각 · 내려앉을 자리를 다시 재서 그리는 쪽에 알린다(layout 쪽지). 처음 부르면 그리기가 시작된다.
     * [연계] ← start · hostTick(화면 크기가 바뀌었거나 글꼴이 늦게 왔을 때) · toMain / → buildBrand · buildText · measureLand · send
     */
    function relayout() {
        hcw = root.clientWidth; hch = root.clientHeight; const ok = hcw >= 2 && hch >= 2, tr = [], p = progress();
        HS = ok ? Math.min(hcw / 375, hch / 640) : 1; HB = ok ? buildBrand() : null;
        const land = measureLand(); sentLand = JSON.stringify(land); sentProg = JSON.stringify(p);
        send({ type: 'layout', cw: hcw, ch: hch, dpr: window.devicePixelRatio || 1, brand: ship(HB, tr), text: ok ? ship(buildText(p.label), tr) : null, land, prog: p, t0: (performance.now() - t0) / 1000 }, tr);
    }
    /**
     * 시작 화면이 떠 있는 동안 메인 스레드에서 도는 고리: 화면 크기 · 글꼴 · 자료를 불러온 정도 · 머리 줄 자리가 바뀌었는지 보고 그리는 쪽에 알린다.
     * 메인 스레드가 막혀 있는 동안에는 못 돌지만, 그동안에는 알릴 것도 생기지 않는다(전부 메인 스레드에서 바뀌는 값이다).
     * @param {number} now - requestAnimationFrame 이 주는 시각(ms)
     * [연계] ← start · 자기 자신 / → relayout · progress · buildText · measureLand · send · end
     */
    function hostTick(now) {
        if (closed || fading) return;
        if (!root.isConnected) { end(); return; }   // 누가 시작 화면을 먼저 떼어 냈다(검사 등) — 넘겨받은 마무리가 있으면 그것까지 부르고 멈춘다
        try {
            if (root.clientWidth !== hcw || root.clientHeight !== hch || brandDirty) { brandDirty = false; relayout(); }
            else {
                const p = progress(), ps = JSON.stringify(p);
                if (ps !== sentProg) { const tr = [], old = JSON.parse(sentProg).label; sentProg = ps; send({ type: 'set', prog: p, text: p.label !== old ? ship(buildText(p.label), tr) : null }, tr); }
                // 머리 줄 자리: 물이 차오르기 전까지는 가끔 다시 잰다(글꼴이 늦게 오면 자리가 바뀐다)
                if (!liveOn && now - landAt > 250) { landAt = now; const land = measureLand(), ls = JSON.stringify(land); if (ls !== sentLand) { sentLand = ls; send({ type: 'set', land }); } }
            }
        } catch (err) { fail(err); return; }
        requestAnimationFrame(hostTick);
    }
    /**
     * 그리는 쪽이 보낸 쪽지를 받는다.
     *  hello { gl }        그릴 채비가 됐다(gl = 물을 그릴 수 있는지). 일꾼 안에서 물을 못 그리면 메인 스레드로 옮긴다
     *  shown               물 화면의 첫 장면을 그렸다 → 바탕을 비운다(splash.css .splash-water-gl)
     *  live  { land }      물이 차오르기 시작했다 → 진짜 머리 줄 글자를 잠깐 감춘다
     *  nogl                도중에 WebGL 이 끊겼다 → 물 캔버스를 걷는다
     *  eta   { ms, fade }  끝까지 남은 시간 → 그림이 멈춰도 끝나도록 그 시간으로 지킨다
     *  end   { stats }     다 끝났다 → 시작 화면을 떼어 낸다
     *  fade                물 없는 화면이 끝났다 → 흐려지며 사라진다
     *  fail  { msg }       그리다가 오류가 났다
     * @param {Object} m - 쪽지
     * [연계] ← 그리는 쪽 toHost (일꾼에서는 worker.onmessage) / → toMain · end · fade · fail
     */
    function onEngine(m) {
        if (closed) return;
        if (m.type === 'hello') { hello = m; if (worker && !m.gl) toMain('일꾼 안에서 WebGL 을 못 쓴다'); }
        else if (m.type === 'shown') root.classList.add('splash-water-gl');
        else if (m.type === 'live') { liveOn = true; if (m.land) document.body.classList.add('splash-water-live'); }
        else if (m.type === 'nogl') { wcEl.remove(); root.classList.remove('splash-water-gl'); document.body.classList.remove('splash-water-live'); }
        else if (m.type === 'eta') { clearTimeout(safety); safety = setTimeout(m.fade ? fade : end, m.ms + 1500); }
        else if (m.type === 'end') { api.stats = Object.assign({ worker: !!worker }, m.stats); end(); }
        else if (m.type === 'fade') fade();
        else if (m.type === 'fail') { if (worker) toMain(m.msg); else fail(m); }
    }
    /** 캔버스를 시작 화면에 붙인다. 물을 못 그리는 기기에서는 물 캔버스를 붙이지 않는다 */
    function mount() { if (!hello || hello.gl) root.appendChild(wcEl); root.appendChild(cvEl); root.classList.add('splash-water-on'); }
    /**
     * 일꾼을 못 쓰게 됐을 때(일꾼 안에서 WebGL 불가 · 오류 · 응답 없음) 메인 스레드에서 이어 그린다. 종전(2026-12-26 첫 판)과 같은 방식이다.
     * 일꾼에게 넘긴 캔버스는 되돌려 받을 수 없어 새로 만든다. 이미 흐른 시간은 이어받는다(relayout 의 t0).
     * @param {string} why - 까닭(콘솔에 남긴다)
     * [연계] ← onEngine(hello · fail) · worker.onerror · start(응답 없음) / → send(boot) · mount · relayout
     */
    function toMain(why) {
        if (!worker || closed) return;
        console.warn('[시작 화면] 별도 일꾼을 못 써 메인 스레드에서 그린다:', why);
        worker.onmessage = worker.onerror = null; worker.terminate(); worker = null; hello = null;
        wcEl.remove(); cvEl.remove(); wcEl = mk('splash-water-gl'); cvEl = mk('splash-water-2d');
        if (!root) return;   // 아직 시작 전이다 — start 가 메인 스레드용으로 채비한다
        send({ type: 'boot', wc: wcEl, cv: cvEl, still: STILL }); if (closed) return;
        mount(); relayout();
        if (asked) send({ type: 'ready', land: measureLand() });
    }

    /** 시작 화면을 끝낸다: 머리 줄 글자를 다시 보이게 하고, 넘겨받은 마무리(promo.js — 시작 화면을 떼어 낸다)를 부른다. 한 번만 돈다 */
    function end() {
        if (closed) return; closed = true; clearTimeout(safety);
        document.body.classList.remove('splash-water-live');
        const f = cb; cb = null; if (f) f();
        if (worker) { worker.terminate(); worker = null; } else send({ type: 'stop' });
    }
    /** 물 없는 화면(대체 화면·움직임 줄이기)에서의 마무리: 0.8초에 걸쳐 흐려진 뒤 끝낸다 (splash.css .fade-out) */
    function fade() { if (fading || closed) return; fading = true; clearTimeout(safety); document.body.classList.remove('splash-water-live'); root.classList.add('fade-out'); setTimeout(end, 800); }
    /** 그리다가 오류가 나면 캔버스를 걷고 index2.html 의 글자 화면으로 돌아간다. 앱이 시작 화면에 갇히지 않게 하는 안전장치 */
    function fail(err) {
        console.warn('[시작 화면] 물 화면을 그리지 못해 글자 화면으로 바꾼다:', err && (err.message || err.msg));
        wcEl.remove(); cvEl.remove(); if (root) root.classList.remove('splash-water-on', 'splash-water-gl'); document.body.classList.remove('splash-water-live');
        if (worker) { worker.terminate(); worker = null; } else send({ type: 'stop' });
        api.active = false; if (asked && root) fade(); else closed = true;
    }

    const api = {
        /** 새 시작 화면이 떠 있는지. false 면 promo.js 가 옛 방식(흐려지며 사라짐)으로 끝낸다 */
        active: false,
        /** 끝난 뒤에 채워진다: { worker: 별도 일꾼에서 그렸는지, frames: 그린 장면 수, maxGap: 장면 사이의 가장 긴 틈(ms), slow: 틈이 50ms 를 넘은 횟수 }. 끊김을 잴 때 본다 */
        stats: null,
        /**
         * 시작 화면 마크업(#splash-screen)이 생긴 직후에 부른다. 캔버스를 붙이고 그리기를 시작한다.
         * 예: <script>if (window.SplashWater) SplashWater.start();</script>
         * [연계] ← index2.html — #splash-screen 과 SplashProgress 인라인 스크립트 바로 뒤 / → mount · relayout · hostTick
         */
        start() {
            if (root || closed) return;
            root = document.getElementById('splash-screen'); if (!root) return;
            try {
                t0 = performance.now(); verEl = root.querySelector('.splash-version'); bodyFont = getComputedStyle(document.body).fontFamily || 'sans-serif';
                if (!worker) { send({ type: 'boot', wc: wcEl, cv: cvEl, still: STILL }); if (closed) return; }   // 메인 스레드에서 그린다(일꾼을 못 쓰는 기기 · 동작 줄이기)
                mount(); api.active = true;
                if (document.fonts) { document.fonts.addEventListener('loadingdone', () => { brandDirty = true; }); if (document.fonts.ready) document.fonts.ready.then(() => { brandDirty = true; }); }
                relayout(); requestAnimationFrame(hostTick);
                // 일꾼이 끝내 답하지 않으면 메인 스레드에서 그린다. [없으면] 일꾼이 조용히 안 뜨는 기기에서 로고도 물도 없는 어두운 바탕만 보인다.
                // 두 번에 나눠 보는 까닭: 메인 스레드가 막혀 있다 풀리면 이 타이머가 밀린 답(hello)보다 먼저 돌 수 있다 — 한 박자 더 기다려 답을 먼저 받는다
                if (worker && !hello) setTimeout(() => { if (worker && !hello) setTimeout(() => { if (worker && !hello) toMain('일꾼이 응답하지 않는다'); }, 100); }, 1500);
            } catch (err) { fail(err); }
        },
        /**
         * 자료를 다 불러왔다고 알린다. 물이 차올랐다 걷힌 뒤(물 없는 화면에서는 흐려진 뒤) done 을 부른다.
         * 예: SplashWater.finish(() => splash.remove())
         * 화면이 가려져 있어 그림이 멈춘 경우에도 끝나도록 시간으로도 지킨다.
         * @param {function():void} done - 시작 화면을 떼어 내는 함수
         * [연계] ← notice/board/promo.js hideSplash / → send(ready) → 그리는 쪽 markReady · onEngine(eta · end · fade)
         */
        finish(done) {
            if (closed || !root) { closed = true; if (done) done(); return; }
            cb = done; if (asked) return; asked = true;
            // 그리는 쪽이 남은 시간(eta)을 알려 주면 그 시간으로 바꾼다. [없으면] 일꾼이 답하지 못하는 경우 앱이 시작 화면에 갇힌다
            safety = setTimeout(end, 6000);
            try { send(liveOn ? { type: 'ready' } : { type: 'ready', land: measureLand() }); } catch (err) { fail(err); }
        } };

    // ───── 머리(<head>)에서 미리: 일꾼을 띄우고, 캔버스의 「그리는 권한」을 넘겨 바탕 한 장을 그려 두게 한다(시작 화면에 붙이는 것은 start).
    // 일꾼의 코드는 이 파일 자신이다(이 함수의 글을 그대로 넘긴다 — 파일을 한 번 더 받지 않는다).
    // 못 쓰는 기기(OffscreenCanvas 없는 옛 브라우저 등)와 「동작 줄이기」에서는 건너뛴다 — start 가 메인 스레드에서 그린다.
    // 크롬 계열(안드로이드 앱의 웹뷰 · 크롬 · 삼성 인터넷 · 엣지)에서만 일꾼을 쓴다. [왜] 일꾼이 그린 그림이 메인 스레드가 막힌 동안에도 화면에 나오는지를
    // 크롬에서만 확인했다(2026-12-26). 아이폰(사파리 엔진)·파이어폭스는 시험할 기기가 없었다 — 확인 없이 켜면 그림이 안 나와도 알 길이 없다.
    // 그런 브라우저는 종전처럼 메인 스레드에서 그린다(검증된 길). 실제 기기에서 확인한 뒤에 이 조건을 넓힌다.
    const BLINK = /(Chrome|Chromium)\/\d/.test(navigator.userAgent || '');   // 아이폰의 크롬은 「CriOS/」라 걸리지 않는다(사파리 엔진이다). 검사용 헤드리스 크롬(HeadlessChrome/)은 걸린다
    if (!STILL && BLINK && window.Worker && window.Blob && window.URL && URL.createObjectURL && window.OffscreenCanvas && wcEl.transferControlToOffscreen) {
        try {
            const url = URL.createObjectURL(new Blob(['(' + splashWater + ')()'], { type: 'text/javascript' })), w = worker = new Worker(url);
            w.onmessage = e => { if (worker === w) { URL.revokeObjectURL(url); onEngine(e.data); } };
            w.onerror = e => { if (worker === w) toMain(e && e.message); };
            const a = wcEl.transferControlToOffscreen(), b = cvEl.transferControlToOffscreen();
            w.postMessage({ type: 'boot', wc: a, cv: b, still: false, cw: window.innerWidth, ch: window.innerHeight, dpr: window.devicePixelRatio || 1 }, [a, b]);
        } catch (err) { if (worker) worker.terminate(); worker = null; wcEl = mk('splash-water-gl'); cvEl = mk('splash-water-2d'); }
    }
    window.SplashWater = api;
})();
