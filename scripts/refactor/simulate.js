/**
 * ============================================================================
 * 파일명: scripts/refactor/simulate.js
 * 역할  : [V4 구동 무결성] 헤드리스 Chromium 으로 앱을 실제 로드·주행하여
 *         (1) 콘솔 에러 (2) 네트워크 404 (3) 전역 함수 인벤토리
 *         (4) 탭 전환 시나리오 결과를 수집한다.
 *         --baseline : 결과를 기준선으로 저장
 *         (없으면)   : 기준선과 비교 — "기준선에 없던 문제"만 회귀로 판정
 * 사용  : node local_server/server.js &   (서버 선기동, PORT 3001)
 *         node scripts/refactor/simulate.js --baseline
 *         node scripts/refactor/simulate.js
 * [연계] baseline/simulate_baseline.json (기준선), check_paths/check_order (V2·V3)
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');
// ★playwright 는 **돌릴 때만** 불러온다 (2026-09-23, G-47).
//   이 파일은 이제 규칙(`classify5xx`)을 내보내고 시험이 그걸 `require` 한다(L-136).
//   꼭대기에서 불러오면 **브라우저 묶음이 없는 곳에서 시험이 통째로 못 돌아간다.**
let chromium = null;
function loadChromium() {
    if (!chromium) ({ chromium } = require('playwright-core'));
    return chromium;
}

const URL_BASE = process.env.SIM_URL || 'http://localhost:3001';
const SNAP = path.join(__dirname, 'baseline', 'simulate_baseline.json');
const IS_BASELINE = process.argv.includes('--baseline');

// 시나리오: 메인탭 4개 + 해양생활 서브탭 순회 (data-target 기준 — 마크업과 결합)
const MAIN_TABS = ['weather-group', 'ocean-map-section', 'ocean-life-group', 'promo-section'];
const LIFE_SUBTABS = ['fishing-section', 'surfing-section', 'swimming-section',
    'scuba-section', 'mudflat-section', 'sea-parting-section'];

/**
 * 크로미움 실행 파일을 **환경에게 묻는다**. 여기에 경로를 박으면 그 컴퓨터 밖에서는 안 돈다.
 *
 * ⚠2026-09-22 (G-33) — 여기는 `executablePath: '/opt/pw-browsers/chromium'` 이 박혀 있었다.
 *   그 경로는 **이 개발 컨테이너에만** 있어서, 깃허브 CI 에서는 `npx playwright install` 로
 *   브라우저를 제대로 깔아 놓고도 V4 가 매번 죽었다 —
 *     `Failed to launch chromium because executable doesn't exist at /opt/pw-browsers/chromium`
 *   G-31(게이트 7개의 절대경로)과 **같은 병의 네 번째**다.
 *
 * 그런데 로컬은 기본 해석만으로는 안 된다 — `playwright-core` 가 가리키는 판(chromium-1243)과
 * 실제로 깔린 판(chromium-1194)이 달라서, 기본 경로는 **있지도 않은 파일**을 가리킨다.
 * 그래서 「묻고, 없으면 다음」 순서로 고른다. 어느 쪽도 못 찾으면 경로를 주지 않고
 * playwright 자신의 안내 문구가 나오게 둔다(우리가 지어낸 말보다 그쪽이 정확하다).
 *   ① SIM_CHROMIUM 환경변수 (사람이 직접 지정)
 *   ② playwright 가 스스로 아는 경로 — **실제로 파일이 있을 때만**
 *   ③ PLAYWRIGHT_BROWSERS_PATH/chromium — 브라우저 폴더를 환경이 알려 준 경우
 *
 * ⚠③도 **경로를 박지 않는다.** 환경변수가 가리키는 폴더에서 이름만 붙인다 —
 *   경로 문자열을 코드에 적는 순간 그것이 다시 G-31·G-33 이 된다(V2-b 가 잡는다).
 * @returns {string|undefined} 실행 파일 경로(없으면 undefined)
 */
function resolveChromium() {
    const cand = [];
    if (process.env.SIM_CHROMIUM) cand.push(process.env.SIM_CHROMIUM);
    try { cand.push(loadChromium().executablePath()); } catch (_) { /* 판을 모르면 건너뛴다 */ }
    if (process.env.PLAYWRIGHT_BROWSERS_PATH) {
        cand.push(path.join(process.env.PLAYWRIGHT_BROWSERS_PATH, 'chromium'));
    }
    for (const c of cand) {
        try { if (c && fs.existsSync(c)) return c; } catch (_) { /* 접근 불가면 다음 */ }
    }
    return undefined;
}

// ★「바깥이 안 잡힐」을 **본문이 스스로 말한** 5xx 는 환경이다 (2026-09-23, G-47).
//   [왜 이 규칙인가] 이 세션에서 khoa-wms 500 을 **세 번** 넘겨짚었고 세 번 다 틀렸다.
//     그래서 프록시가 `proxy error: <까닭> (<errno>)` 를 본문에 담게 만들었고(G-42),
//     그 다음 호출에서 바로 `ENOTFOUND` 를 말해 줬다. 이제 **추측 없이 가를 수 있다.**
//   [무엇만 봐주나] 우리 라우트가 **바깥으로 나가다 막혔다**고 적은 것만 — 그리고
//     `TypeError`·`undefined` 같은 **우리 코드의 터짐**은 본문에 errno 가 안 적힐니 그대로 실패다.
//   ⚠그리고 **숨기지 않는다** — ⏭️ 목록에 주소와 본문을 그대로 옮긴다(G-34·G-46 과 같은 마디).
const OUTWARD_ERRNO = /\b(ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED|EPIPE|EHOSTUNREACH|ENETUNREACH|UND_ERR_[A-Z_]+|TimeoutError|AbortError)\b/;
const isOutwardProxyFail = (entry) => /proxy error:/i.test(entry) && OUTWARD_ERRNO.test(entry);

/**
 * 그 주행에서 난 5xx 를 **환경 / 진짜** 로 가른다 (G-47).
 *
 * ⚠**하나라도 바깥길 끊김이 아닌 5xx 가 있으면 아무것도 봐주지 않는다.**
 *   콘솔 문구(`status of 500 (…)`)는 주소를 안 담아서, 그 줄이 **진짜 쪽 때문일 수도** 있다.
 *   404 쪽에 걸어 둔 잠금(`envMiss.length && !real404.length`)과 같은 마디다.
 * @param {string[]} entries `<상태여드> <주소>\n          ↳ <본문 머리>` 꼴 (중복 제거된 것)
 * @returns {{env5xx: string[], real5xx: string[], exemptRes: RegExp[]}}
 */
function classify5xx(entries) {
    const uniq = [...new Set(entries || [])];
    const env5xx = uniq.filter(isOutwardProxyFail);
    const real5xx = uniq.filter((e) => !isOutwardProxyFail(e));
    const exemptRes = (env5xx.length && !real5xx.length)
        ? [...new Set(env5xx.map((e) => e.slice(0, 3)))].map((code) => new RegExp('status of ' + code + ' \\(', 'i'))
        : [];
    return { env5xx, real5xx, exemptRes };
}

if (require.main === module) (async () => {
    const exePath = resolveChromium();
    console.log(`[simulate] 크로미움: ${exePath || '(playwright 기본 해석에 맡김)'}`);
    const browser = await loadChromium().launch({ ...(exePath ? { executablePath: exePath } : {}), headless: true });
    const page = await browser.newPage({ viewport: { width: 412, height: 915 } }); // 모바일 비율
    // ⚠브이월드(위성지도) 타일은 투명 그림으로 대신 준다 (2026-10-15).
    //   위험예측을 켜면 배경이 위성지도로 바뀌는데, 깃허브 CI 에서 api.vworld.kr 이 타일 요청 29건을
    //   ERR_HTTP2_SERVER_REFUSED_STREAM 으로 거절했다(run 38668118019 — 진단 출력으로 호스트 확인).
    //   타일 서버가 받아 주는지는 우리 코드의 회귀가 아니고, 실제 사용자 단말이 받는 경로와도 다르다.
    //   그래서 이 시뮬레이션에서는 바깥 타일 서버에 의존하지 않게 한다. 우리 서버(/api/…)·다른 호스트는 그대로 간다.
    const BLANK_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    let vworldStubbed = 0;
    await page.route(/^https:\/\/api\.vworld\.kr\//, (route) => {
        vworldStubbed++;
        route.fulfill({ status: 200, contentType: 'image/png', body: BLANK_PNG });
    });
    // ⚠개방海 배경 해도 타일(우리 서버의 /api/ocean/khoa-wms GetMap)은 **첫 한 장만** 진짜로 보내고 나머지는 투명 그림으로 대신 준다 (2026-12-08).
    //   [무엇이 문제였나] 상류(www.khoa.go.kr)가 느리게 실패하면 우리 프록시는 한 장에 약 20초(10초 연결 시간 초과 × 두 번)를 붙든다.
    //     크로뮴은 한 호스트에 **동시에 6줄**만 연다. 느린 타일 6장이 그 줄을 다 차지하면 **같은 서버의 다른 요청**(위험예측 자료)이 뒤에서 기다리다
    //     15초 대기를 넘긴다 — 본선 CI run 47931066233(2026-12-08 07:10 KST)의 「위험예측:실제앱 기본층·OFF — Timeout 15000ms」.
    //   [실측 2026-12-08] 느린 타일 5장을 띄워 둔 채 같은 서버의 빠른 주소를 부르면 0.01초, 6장이면 19.82초, 8장이면 19.82초.
    //     상류만 한 번에 10초씩 걸려 실패하게 한 서버로 이 주행을 돌리면 같은 시나리오가 같은 글로 깨지고, 아래 줄을 넣으면 통과한다.
    //   [왜 한 장은 보내나] 프록시 경로(routes/ocean1.js)가 V4 에서 통째로 빠지지 않게 한다. 한 장은 줄 하나만 차지해 다른 요청을 막지 않는다.
    //     ⚠그 한 장은 느린 상류에서는 주행이 끝날 때까지 답이 안 온다(독립 검토 2026-12-08 — 보낸 것만으로는 아무것도 못 본다).
    //       그래서 판정 전에 **그 한 장의 끝을 기다려** 직접 가른다(아래 「개방海 첫 한 장」). 못 봤으면 못 봤다고 찍는다.
    //     ⚠둘째 장부터는 프록시를 타지 않는다 — 특정 장에서만 나는 프록시 결함은 이 게이트가 못 잡는다(프록시는 장마다 갈리는 코드가 없다: layer 글자 검사뿐).
    let khoaReal = 0, khoaStubbed = 0, khoaFirstReq = null;
    await page.route((url) => url.href.startsWith(URL_BASE) && url.pathname === '/api/ocean/khoa-wms' && /^getmap$/i.test(url.searchParams.get('REQUEST') || ''), (route) => {
        if (khoaReal++ === 0) { khoaFirstReq = route.request(); return route.continue(); }
        khoaStubbed++;
        route.fulfill({ status: 200, contentType: 'image/png', body: BLANK_PNG });
    });

    const consoleErrors = [];
    const failed404 = [];
    // ⚠5xx 는 **어느 주소가** 났는지 적어 둔다 (2026-09-22, G-35).
    //   종전에는 브라우저 콘솔 문구(`… status of 500 (Internal Server Error)`)만 남아
    //   **어느 엔드포인트인지 알 수 없었다.** 한 번 뜨면 그때마다 사람이 다시 재현해야 했다
    //   (실제로 이번에 그랬고, 다시 돌리니 안 났다 — 그러면 원인을 영영 모른다).
    //   회귀 판정에는 쓰지 않는다(콘솔 에러 쪽이 이미 잡는다). **진단을 위해 남길 뿐이다.**
    const server5xx = [];
    // 403의 실제 주소도 남긴다. 브라우저의 공통 문구만으로 원인을 놓치지 않으며 판정은 유지한다.
    const forbidden403 = [];
    // 네트워크 단계에서 실패한 요청(net::ERR_…)도 콘솔 문구에는 주소가 없다 — 오류명·호스트만 남긴다(진단용, 판정 불변).
    //   2026-10-15 CI 에서 ERR_HTTP2_SERVER_REFUSED_STREAM 이 처음 났는데 어느 서버인지 알 길이 없었다.
    const netFailed = [];
    page.on('requestfailed', (req) => {
        try { const u = new URL(req.url()); netFailed.push(((req.failure() || {}).errorText || '?') + ' ' + u.host); } catch (_) { /* URL 이 아닌 요청(data: 등)은 진단 대상이 아니다 */ }
    });
    page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 300));
    });
    page.on('pageerror', (err) => consoleErrors.push('pageerror: ' + String(err).slice(0, 300)));
    // ⚠404 는 **왜** 404 인지까지 봐야 한다 (2026-09-22, G-35).
    //   깃허브 CI 에서 V4 가 처음으로 실제로 돌자 404 세 개가 나왔다 —
    //   `/api/marine-zone-forecasts`·`/api/regional-forecast`·`/api/weather-alerts`.
    //   코드가 깨진 것이 아니라 **그 응답을 만들 자료 파일이 그 환경에 없어서**다
    //   (`routes/weather.js` 가 `fs.existsSync` 로 확인하고 `{"error":"… not found"}` 를 준다.
    //    그 파일들은 API 키가 있어야 수집기가 만든다 — CI 에는 키가 비어 있다).
    //   `verify_all.sh` 의 HTTP 스모크도 같은 이유로 `/api/weather-alerts` 를 건너뛴다.
    //   ★그래서 **본문을 읽어 갈래를 나눈다.** 다른 이유의 404 는 종전대로 회귀로 잡는다 —
    //     넓게 봐주면 진짜 404 회귀까지 같이 묻힌다.
    const missingData = new Set();
    // ⚠본문 읽기는 **비동기**다. 판정 전에 반드시 기다려야 한다 (2026-09-22, G-38).
    //   처음에는 `.then()` 으로 담아 두고 판정은 그냥 읽었다 — 그랬더니 CI 에서
    //   404 네 건 중 **세 건만 갈리고 한 건이 남았다**(run #55). 코드가 틀린 게 아니라
    //   **아직 안 끝난 것**을 다 끝난 셈 치고 읽은 것이다. 경쟁 상태는 "가끔 맞는" 버그라
    //   더 고약하다 — 세 번은 맞고 한 번은 틀린다.
    const bodyReads = [];
    // ★갈래를 **못** 나눴으면 그 까닭을 남긴다 (2026-09-22, G-40).
    //   run #64 에서 404 다섯 건 중 셋만 「자료 부재」로 갈리고 `/api/buoys`·
    //   `/api/marine-zone-forecasts` 둘은 ❌ 로 남았다. 두 라우트 모두 코드상으로는
    //   `{"error":"데이터 준비 중"}` 을 돌려주는데도 그랬다 — 즉 **본문을 못 읽었거나
    //   다른 것이 왔다**. 그런데 그때 게이트가 찍은 것은 주소뿐이라 **어느 쪽인지 알 길이
    //   없었다.** 판정을 내리는 자리가 그 판정의 근거를 함께 적지 않으면, 읽는 사람은
    //   넘겨짚는 수밖에 없다(G-28·G-32·G-39 와 같은 마디).
    const notAbsentWhy = new Map();
    const method404 = new Map(); // 주소 → HTTP 메서드 (G-41 의 재요청 판단용)
    /**
     * 그 404 가 **「길이 없다」인가 「자료가 없다」인가**.
     * ⚠말 목록으로 가르지 않는다 — 처음에는 `not found` 문구로 갈랐는데, 같은 뜻을 한국어로
     *   적은 엔드포인트(`{"error":"데이터 준비 중"}`)를 놓쳤다(CI run #46 에서 실측).
     *   **모양으로 가른다**: 그 자리에 라우트가 있고 스스로 `{"error": …}` 를 돌려주면
     *   그것은 서버가 "지금 줄 자료가 없다"고 말하는 것이다. 라우트·정적 파일이 **사라져서**
     *   나는 404 는 JSON 이 아니라 HTML 이나 빈 본문이라 여기 안 걸리고, 종전대로 회귀로 잡힌다.
     * @param {string} body - 404 응답 본문
     * @returns {boolean} 자료 부재면 true
     */
    function isDataAbsent(body) {
        try {
            const j = JSON.parse(body);
            return !!j && typeof j === 'object' && (typeof j.error === 'string' || typeof j.message === 'string');
        } catch (_) { return false; }
    }
    page.on('response', (res) => {
        if (res.status() === 403) {
            const resource = new URL(res.url());
            forbidden403.push(resource.origin + resource.pathname); // 쿼리의 인증 정보는 출력하지 않는다.
        }
        if (res.status() >= 500 && res.url().startsWith(URL_BASE)) {
            const at = server5xx.length;
            server5xx.push(res.status() + ' ' + res.url().replace(URL_BASE, ''));
            // ★5xx 도 **왜인지**를 함께 남긴다(G-42) — 404 에 한 것과 같은 마디(G-40).
            //   주소만 찍혀 있어서 khoa-wms 500 의 원인을 세 번 넘겨짚었고 세 번 다 재현에 실패했다.
            //   우리 라우트는 `proxy error: <까닭>` 을 본문에 담는다(routes/ocean1.js).
            bodyReads.push(res.text()
                .then((b) => {
                    const head = String(b == null ? '' : b).replace(/\s+/g, ' ').slice(0, 160);
                    if (head) server5xx[at] += '\n          ↳ ' + head;
                })
                .catch(() => { server5xx[at] += '\n          ↳ (본문을 못 읽었다)'; }));
        }
        if (res.status() !== 404 || !res.url().startsWith(URL_BASE)) return;
        const p = res.url().replace(URL_BASE, '');
        failed404.push(p);
        // 재요청은 **GET 만** 한다(G-41 아래). 메서드를 여기서 적어 둔다.
        try { method404.set(p, res.request().method()); } catch (_) { /* 못 읽으면 재요청 안 한다 */ }
        bodyReads.push(res.text()
            .then((b) => {
                if (isDataAbsent(b)) { missingData.add(p); return; }
                const head = String(b == null ? '' : b).replace(/\s+/g, ' ').slice(0, 120);
                notAbsentWhy.set(p, `본문이 {error|message} 꼴이 아니다 (${String(b || '').length}바이트): ${JSON.stringify(head)}`);
            })
            // 본문을 못 읽으면 갈래를 못 나눈다 — 종전대로 회귀로 본다. 다만 **왜 못 읽었는지는 남긴다.**
            .catch((e) => { notAbsentWhy.set(p, '본문을 못 읽었다: ' + ((e && e.message) || String(e))); }));
    });

    // 시작 화면은 자동검사 브라우저에서 물 없이 넘어간다(client/js/splash/splash_water.js BOT). 이 주행만은 물 화면 그대로 띄워
    //   「뜨고, 끝나면 사라진다」를 본다(아래 시나리오 「시작 화면:…」).
    await page.addInitScript(() => { try { localStorage.setItem('seagnal_splash_water_test', '1'); } catch (_) { /* 저장소가 막힌 환경 */ } });
    console.log(`[simulate] 접속: ${URL_BASE}/`);
    await page.goto(URL_BASE + '/', { waitUntil: 'load', timeout: 60000 });
    await page.waitForTimeout(12000); // 초기 데이터 로드·렌더 대기

    // (3) 전역 함수 인벤토리 — 앱이 window 에 노출한 함수들 (브라우저 기본 제외)
    const globals = await page.evaluate(() => {
        const iframe = document.createElement('iframe');
        document.body.appendChild(iframe);
        const native = new Set(Object.getOwnPropertyNames(iframe.contentWindow));
        iframe.remove();
        return Object.getOwnPropertyNames(window)
            .filter((k) => !native.has(k) && typeof window[k] === 'function')
            .sort();
    });

    // (4) 시나리오 주행
    const scenarios = [];
    // 시작 화면(2026-12-26 물이 차오르는 화면 — client/js/splash/splash_water.js):
    //   그리는 부품이 떴고, 자료를 다 불러온 뒤 시작 화면이 떼어졌으며, 잠깐 감췄던 머리 줄 글자가 다시 보이는지.
    //   ⚠모양(물·글자)은 여기서 안 본다 — 「앱이 시작 화면에 갇히지 않는다」만 본다.
    try {
        const sw = await page.evaluate(() => ({
            api: !!(window.SplashWater && typeof window.SplashWater.finish === 'function'),
            gone: !document.getElementById('splash-screen'),
            headerShown: !document.body.classList.contains('splash-water-live'),
        }));
        scenarios.push({ label: '시작 화면:물 화면이 뜨고 끝나면 사라진다', target: 'splash-screen', ok: sw.api && sw.gone && sw.headerShown, required: true, ...(sw.api && sw.gone && sw.headerShown ? {} : { error: JSON.stringify(sw) }) });
    } catch (e) {
        scenarios.push({ label: '시작 화면:물 화면이 뜨고 끝나면 사라진다', target: 'splash-screen', ok: false, required: true, error: String(e).slice(0, 150) });
    }
    // 특보 화면(2027-01-02 — 견본 특보 자료): 서버가 특보 자료를 줄 때 첫 화면이 그 자료대로 그려졌는지.
    //   배경: 통보문을 받으려면 방재기상플랫폼 접속 정보가 필요한데 CI 에는 없다. MMIS 수집을 걷어낸 뒤 CI 는 특보가 하나도 없는
    //   빈 화면으로 이 주행을 했다 — 특보 카드를 그리는 코드가 깨져도 여기서 못 잡았다. 그래서 CI 는 서버를 켜기 전에 견본 특보 파일을
    //   넣고(local_server/scripts/build_ci_warn_sample.js --install), 이 시나리오가 그 자료가 화면까지 갔는지 본다.
    //   ⚠날짜에 기대지 않는다 — 견본은 고정된 옛 순간이라 「며칠 해제 예정」 같은 글자는 보지 않는다. 자료와 화면의 **있고 없음**만 맞춘다:
    //     자료에 발효 중인 해역이 있으면 → 「발효 N건」(N≥1)과 특보 카드(.alert-card)가 있어야 하고,
    //     자료에 다가오는 특보가 있으면 → 「발표 N건」(N≥1), 발효 중인 해역에 다가오는 특보가 겹쳐 있으면 → 카드 안 「[다가오는 특보]」 글이 있어야 한다.
    //     CI(SIM_EXPECT_WARNINGS=1)에서는 자료에 그 두 가지가 실제로 들어 있는지도 본다(견본이 비어 버리면 검사가 다시 약해진다).
    //   ★CI 에서는 **수까지 맞춘다**(독립 검토 2027-01-02 — 「1건 이상」만 보던 첫 판은 화면을 일부러 깨도 통과했다: 자식 해역 특보를 통째로 버려도, 카드의 시각을 전부 비워도,
    //     예비만 있는 해역을 버려도, 발효 해역을 1곳만 읽어도). 견본은 고정 자료라 수가 정해져 있다:
    //       「발효 N건」= 자료의 발효 해역 수 · 「발표 N건」= 다가오는 특보 해역 수 · 카드 수 = 둘의 합집합 · 「[다가오는 특보]」 글 = 둘 다 있는 해역 수
    //       특보 뱃지가 달린 자식 해역 줄(.coastal-item) = 자료의 자식 해역 특보 수 · 카드마다 발표시각·발효시각 칸에 「○월 ○일」 값
    //       (자식 해역 **줄 수**는 보지 않는다 — 줄은 부모의 자식 목록대로 늘 그려지고, 특보는 그 줄의 뱃지로만 보인다. 자식 자료를 통째로 버려도 줄은 13개 그대로였다)
    //     개발자 환경(표시 없음)에서는 종전대로 있고 없음만 본다 — 진짜 자료에는 「일부 해역만」 카드처럼 수가 어긋나는 경우가 있을 수 있다(확인하지 않았다).
    //   ⚠자료가 없을 때: SIM_EXPECT_WARNINGS=1(CI)이면 **실패**(견본이 안 들어간 것 — 조용히 건너뛰면 다시 빈 화면 검사가 된다), 아니면 건너뛰고 그 사실을 적는다.
    try {
        const w = await page.evaluate(async () => {
            const r = await fetch('/api/weather-alerts');
            if (!r.ok) return { has: false, status: r.status };
            const j = await r.json(); let eff = 0, up = 0, both = 0, kids = 0;
            (function walk(n) {
                if (!n || typeof n !== 'object') return;
                for (const v of Object.values(n)) {
                    if (!v || typeof v !== 'object') continue;
                    if (Object.prototype.hasOwnProperty.call(v, 'children')) { if (v.current) eff++; if (v.upcoming) up++; if (v.current && v.upcoming) both++; kids += Object.values(v.children || {}).filter(Boolean).length; } else walk(v);
                }
            })(j.current);
            const badge = (re) => { const e = [...document.querySelectorAll('#weather-alert-section .status-badge')].find((x) => re.test((x.textContent || '').trim())); return e ? Number(e.textContent.replace(/\D/g, '')) : 0; };
            const cards = [...document.querySelectorAll('#alert-content .alert-card')];
            // 카드의 「발표시각」·「발효시각」 칸 값(카드에 특보가 둘이면 값도 둘) — 값이 「○월 ○일 …」 꼴이 아닌 카드 수
            const timeVals = (c, lab) => [...c.querySelectorAll('.alert-details > div')].filter((d) => d.children.length === 2 && d.children[0].textContent.trim() === lab).map((d) => d.children[1].textContent.trim());
            const badTime = cards.filter((c) => ['발표시각', '발효시각'].some((lab) => { const v = timeVals(c, lab); return !v.length || v.some((x) => !/^\d{1,2}월 \d{1,2}일/.test(x)); })).length;
            return { has: true, eff, up, both, kids, shownEff: badge(/^발효 \d+건$/), shownUp: badge(/^발표 \d+건$/), cards: cards.length, upText: cards.filter((c) => /\[다가오는 특보\]/.test(c.textContent || '')).length,
                kidItems: document.querySelectorAll('#alert-content .coastal-item').length, kidBadged: [...document.querySelectorAll('#alert-content .coastal-item')].filter((i) => i.querySelector('.status-badge')).length, badTime };
        });
        const label = '특보:자료가 있을 때 첫 화면 특보현황이 그 자료대로 그려진다';
        if (!w.has) {
            if (process.env.SIM_EXPECT_WARNINGS === '1') scenarios.push({ label, target: 'weather-alert-section', ok: false, required: true, error: '특보 자료가 없다(HTTP ' + w.status + ') — 견본 특보 파일이 안 들어갔다' });
            else console.log('  ⏭️  특보 자료가 없어 특보 시나리오를 건너뛴다(HTTP ' + w.status + ') — CI 는 견본 특보 파일을 넣고 SIM_EXPECT_WARNINGS=1 로 돌린다');
        } else {
            const loose = (w.eff ? w.shownEff >= 1 && w.cards >= 1 : true) && (w.up ? w.shownUp >= 1 : true) && (w.both ? w.upText >= 1 : true);
            const exact = w.eff >= 1 && w.both >= 1 && w.kids >= 1 && w.shownEff === w.eff && w.shownUp === w.up && w.cards === w.eff + w.up - w.both && w.upText === w.both
                && w.kidBadged === w.kids && w.badTime === 0;
            const ok = process.env.SIM_EXPECT_WARNINGS === '1' ? loose && exact : loose;
            console.log('  · 특보 자료: 발효 ' + w.eff + '곳·다가오는 것 ' + w.up + '곳(발효 중 위에 ' + w.both + '곳)·자식 해역 ' + w.kids + '곳 → 화면 「발효 ' + w.shownEff + '건」·「발표 ' + w.shownUp + '건」·카드 ' + w.cards + '장(다가오는 특보 글 ' + w.upText + '장)·자식 해역 줄 ' + w.kidItems + '개(특보 뱃지 ' + w.kidBadged + '개)·시각 빈 카드 ' + w.badTime + '장');
            scenarios.push({ label, target: 'weather-alert-section', ok, required: true, ...(ok ? {} : { error: JSON.stringify(w) }) });
        }
    } catch (e) {
        scenarios.push({ label: '특보:자료가 있을 때 첫 화면 특보현황이 그 자료대로 그려진다', target: 'weather-alert-section', ok: false, required: true, error: String(e).slice(0, 150) });
    }
    async function clickTab(target, label) {
        try {
            // 좌표 클릭이 아닌 요소 직접 click() 디스패치 — 지도형 섹션의 플로팅
            // 컨트롤이 버튼 좌표를 덮어도 탭 전환 로직 자체를 정확히 검증하기 위함
            // (이 도구의 목적은 픽셀 히트테스트가 아니라 JS 로직·전역 함수 무결성)
            const clicked = await page.evaluate((t) => {
                const el = document.querySelector(`button[data-target="${t}"]`);
                if (!el) return false;
                el.click();
                return true;
            }, target);
            if (!clicked) throw new Error('버튼 없음: ' + target);
            // 판정은 탭 시스템의 active 클래스 기준. 지도형 섹션은 초기화가
            // 무거워 활성화가 늦을 수 있으므로 고정 대기 대신 최대 10초 폴링
            let visible = false;
            try {
                await page.waitForFunction((t) => {
                    // 그룹 탭은 눌러도 그룹 자체가 아니라 그 안의 섹션이 켜진다 → 어떤 섹션이
                    //   켜지면 성공으로 볼지 적어 둔다. 여러 개인 것은 화면 전환 과정에서
                    //   둘 중 하나가 켜질 수 있기 때문이다.
                    // [2026-09-10] 'ocean-life-group' 기대값 정정 — 해양안전생활이 정식 탭이
                    //   되면서 이 그룹은 'fishing-section'(바다낚시)이 아니라 해양안전 화면을
                    //   먼저 연다. 그 화면은 자리표시 섹션(ocean-safety-section)을 잠깐 켰다가
                    //   해양종합정보 지도 섹션(ocean-map-section)을 빌려 쓰므로 둘 다 인정한다
                    //   (life_safety.js _enterSafety). 이 줄을 안 고치면 멀쩡한 화면이
                    //   "깨진 시나리오"로 잡힌다.
                    const groupMap = {
                        'weather-group': ['weather-alert-section'],
                        'ocean-life-group': ['ocean-map-section', 'ocean-safety-section']
                    };
                    const ids = groupMap[t] || [t];
                    return ids.some((id) => {
                        const el = document.getElementById(id);
                        return !!el && el.classList.contains('active');
                    });
                }, target, { timeout: 10000 });
                visible = true;
            } catch (_e) { /* 10초 내 활성화 안 됨 → 실패로 기록 */ }
            await page.waitForTimeout(1000);
            scenarios.push({ label, target, ok: visible });
        } catch (e) {
            scenarios.push({ label, target, ok: false, error: String(e).slice(0, 150) });
        }
    }
    for (const t of MAIN_TABS) await clickTab(t, `메인탭:${t}`);
    // ⚠라벨은 기준선(baseline)과 대조하는 **키**라 바꾸지 않는다. 이름을 바꾸면 기준선에서
    //   짝을 못 찾아 그 시나리오가 조용히 통과 처리된다(검사가 약해진다).
    //   화면상의 이름은 2026-09-10 부터 "해양안전생활" 이다.
    await clickTab('ocean-life-group', '메인탭 재진입:해양생활');
    // 실제 앱 버튼을 열어 기본 층·닫힌 시트·OFF 상태를 확인한다. 원천 오류 배너는 숨기고 관리자 인증된 이력에서만 조회한다.
    try {
        // 2026-10-18 일반 공개 — 미리보기 잠금(10번 누름)을 없앴다: 처음 한 번 누르면 바로 열린다(종전 시나리오 「10회 트리거의 첫9회 비활성」 대체).
        const lockLook=await page.evaluate(()=>{const b=document.getElementById('ocean-risk-forecast-toggle-btn');return b.getAttribute('aria-disabled')===null&&!b.classList.contains('rf-preview-locked');});
        await page.evaluate(() => document.getElementById('ocean-risk-forecast-toggle-btn').click());
        await page.waitForFunction(() => window._riskForecastApp && !document.getElementById('risk-forecast-legend').hidden, null, {timeout:15000});
        const opensAtOnce=lockLook&&await page.evaluate(()=>document.getElementById('ocean-risk-forecast-toggle-btn').classList.contains('active')&&window._riskForecastApp.getState().enabled);
        scenarios.push({label:'위험예측:잠금 없이 한 번 눌러 열림',target:'ocean-risk-forecast-toggle-btn',ok:opensAtOnce,required:true});
        const ok = await page.evaluate(() => {
            const state=window._riskForecastApp.getState();
            return state.enabled && state.coast && !state.sea && !state.selected && !document.getElementById('risk-forecast-sheet').classList.contains('open');
        });
        if (!ok) throw new Error('기본 층 또는 초기 시트 상태 불일치');
        // legend는 비동기 자료 준비 전에 표시된다. 시각이 잡혀 위치표가 설치된 뒤 지점을 선택한다.
        await page.waitForFunction(() => window._riskForecastApp && Number.isFinite(Date.parse(_riskForecastApp.getState().t)), null, {timeout:15000});
        const backWorks = await page.evaluate(async () => {
            const points = await fetch('/api/risk-forecast/coast/spots').then(r => r.json());
            const ids = points.spots.slice(0,2).map(p => p.id);
            if (ids.length !== 2) return false;
            const before = _riskForecastApp.getState().t;
            _riskForecastApp.select('coast', ids);
            // 2026-10-16: 닫혀 있던 시트는 누른 뒤 약 0.2초 뒤에 올라온다(risk_sheet.js hold) — 열릴 때까지 기다린다(최대 약 3초).
            const sheetEl = document.getElementById('risk-forecast-sheet');
            for (let i = 0; i < 60 && !sheetEl.classList.contains('open'); i++) await new Promise(r => setTimeout(r, 50));
            const opened = sheetEl.classList.contains('open') && PopupStack.list().includes('risk-forecast-sheet');
            const popped = PopupStack.popLast();
            return opened && popped && !document.getElementById('risk-forecast-sheet').classList.contains('open') && _riskForecastApp.getState().t === before && !PopupStack.list().includes('risk-forecast-sheet');
        });
        scenarios.push({label:'위험예측:뒤로가기 시트 닫기',target:'ocean-risk-forecast-toggle-btn',ok:backWorks,required:true});
        // 실제 API의 한 연안 지점을 열어 위험지수 카드의 상대 지표 문구를 확인한다.
        //   2026-10-18 사용자 「빼자.」 — 「사고 배수는 어떻게 합쳤나요?」(.rf-calculation) 아코디언 삭제(같은 방법은 [기준 상세]·PDF). 그 칸이 없어야 한다.
        await page.evaluate(async () => {
            const response = await fetch('/api/risk-forecast/coast/spots');
            if (!response.ok) throw new Error('연안 위치표 응답 실패');
            const points = await response.json();
            if (!points.spots.length) throw new Error('연안 위치표 비어 있음');
            _riskForecastApp.select('coast', points.spots[0].id);
        });
        await page.waitForFunction(() => { const s = document.querySelector('#risk-forecast-sheet.open'); return s && !s.hasAttribute('aria-busy') && s.textContent.includes('전체 사고'); }, null, {timeout:15000});
        const coastExplanation = await page.evaluate(() => {
            const sheet = document.getElementById('risk-forecast-sheet');
            const shown = !sheet.querySelector('.rf-calculation') && !sheet.textContent.includes('어떻게 합쳤나요') && /평소 정도로 붐비고|확인된 요소 기준/.test(sheet.textContent);
            return shown && PopupStack.popLast() && !document.getElementById('risk-forecast-sheet').classList.contains('open');
        });
        scenarios.push({label:'연안위험:실제 API 위험지수 카드(합계 설명 아코디언 없음)',target:'risk-forecast-sheet',ok:!!coastExplanation,required:true});

        const privateResponse=await page.request.get(new URL('/api/admin/risk-forecast/errors',page.url()).href);
        const privateDiagnostics=privateResponse.status()===401 && await page.evaluate(()=>{
            const banner=document.getElementById('risk-forecast-banner');
            return banner.hidden && !banner.textContent;
        });
        scenarios.push({label:'위험예측:원천오류 관리자 전용',target:'ocean-risk-forecast-toggle-btn',ok:privateDiagnostics,required:true});
        // 공식 사고 면과 원래 혼잡 격자 층은 자료 결측 때도 서로 독립적으로 켜고 끈다.
        await page.evaluate(() => document.querySelector('#risk-forecast-legend [data-layer="sea"]').click());
        await page.waitForFunction(() => {
            const layers = getOceanMap().getLayers().getArray();
            return ['rf-marine-canvas'].every(name => layers.some(layer => layer.getClassName() === name && layer.getVisible()));
        }, null, {timeout:15000});
        const officialLayers = await page.evaluate(() => {
            const layers = getOceanMap().getLayers().getArray();
            const visible = name => layers.some(layer => layer.getClassName() === name && layer.getVisible());
            const key = document.querySelector('.rf-color-legend [data-accident-legend]');
            return _riskForecastApp.getState().sea && visible('rf-marine-canvas') && !visible('rf-accident-canvas') && !visible('rf-sea-canvas') && key && !key.hidden && key.textContent.includes('경계');
        });
        scenarios.push({label:'위험예측:공식 사고·혼잡 동시층',target:'ocean-risk-forecast-toggle-btn',ok:!!officialLayers,required:true});
        const terrainStyle=await page.evaluate(()=>{const risk=document.querySelector('#risk-forecast-legend .banzone-legend'),terrain=document.getElementById('terrain-legend');if(!risk||!terrain)return false;const r=getComputedStyle(risk),t=getComputedStyle(terrain),rs=getComputedStyle(risk.querySelector('.bzl-switch')),ts=getComputedStyle(terrain.querySelector('.bzl-switch'));return r.backgroundColor===t.backgroundColor&&r.borderRadius===t.borderRadius&&r.flexDirection==='column'&&rs.display!=='none'&&rs.width===ts.width&&rs.height===ts.height;});
        scenarios.push({label:'위험예측:위험지형 동일 박스·스위치',target:'ocean-risk-forecast-toggle-btn',ok:terrainStyle,required:true});
        const marineWired=await page.evaluate(()=>!!window.RiskMarine && !!document.querySelector('.rf-marine-timebar [data-time-step="3"]') && !document.querySelector('#risk-forecast-legend [data-marine-brief]') && getOceanMap().getLayers().getArray().some(l=>l.getClassName()==='rf-marine-canvas'));
        scenarios.push({label:'해상통합:하단 시각 버튼·브리핑 진입 제거',target:'ocean-risk-forecast-toggle-btn',ok:marineWired,required:true});
        await page.evaluate(() => document.getElementById('ocean-risk-forecast-toggle-btn').click());
        const off=await page.evaluate(() => !window._riskForecastApp.getState().enabled && document.getElementById('risk-forecast-legend').hidden && document.getElementById('risk-forecast-banner').hidden && document.querySelector('.rf-marine-timebar').hidden && document.querySelector('.rf-color-legend').hidden);
        scenarios.push({label:'위험예측:실제앱 기본층·OFF',target:'ocean-risk-forecast-toggle-btn',ok:off,required:true});
    } catch(e) {
        scenarios.push({label:'위험예측:실제앱 기본층·OFF',target:'ocean-risk-forecast-toggle-btn',ok:false,required:true,error:String(e).slice(0,150)});
    }
    for (const t of LIFE_SUBTABS) await clickTab(t, `서브탭:${t}`);

    // ★개방海 첫 한 장 — 진짜로 보낸 그 요청의 **끝을 기다려** 직접 가른다 (2026-12-08).
    //   콘솔 문구에 기대지 않는다: 답이 주행 끝 무렵에 오면 「Failed to load resource」 가 브라우저를 닫기 전에 안 올 수 있다.
    //   30초 상한 — 없으면 우리 서버가 끝내 답을 안 줄 때 게이트가 끝나지 않는다(프록시 스스로의 한도는 12초 × 두 번 ≈ 24초).
    let khoaFirst = null;   // { seen: '화면에 찍을 글', real5xx: '우리 코드의 터짐일 때 그 줄' | null }
    if (khoaFirstReq) {
        const r = await Promise.race([khoaFirstReq.response().catch(() => null), new Promise((ok) => setTimeout(() => ok(undefined), 30000))]);
        if (r === undefined) khoaFirst = { seen: '30초 안에 답이 안 왔다 — **못 봤다**(통과 아님)', real5xx: null };
        else if (!r) khoaFirst = { seen: '요청이 끊겼다(페이지가 그 그림을 더 기다리지 않음) — **못 봤다**(통과 아님)', real5xx: null };
        else if (r.status() < 500) khoaFirst = { seen: '응답 ' + r.status(), real5xx: null };
        else {
            const body = await r.text().then((b) => String(b == null ? '' : b).replace(/\s+/g, ' ').slice(0, 160)).catch(() => '(본문을 못 읽었다)');
            const entry = r.status() + ' ' + r.url().replace(URL_BASE, '') + '\n          ↳ ' + body;
            khoaFirst = isOutwardProxyFail(entry) ? { seen: '응답 ' + r.status() + ' — 프록시가 바깥으로 못 나갔다고 적었다: ' + body, real5xx: null } : { seen: '응답 ' + r.status(), real5xx: entry };
        }
    }

    // ★판정 전에 404 본문 읽기를 **다 기다린다**(G-38).
    //   ⚠그런데 `Promise.all(bodyReads)` 는 **그 순간의 배열**만 본다. 기다리는 동안 새 404 가
    //     들어오면 그 읽기는 아무도 안 기다리고, 곧바로 `browser.close()` 가 돌아
    //     `response.text: Target page, context or browser has been closed` 로 깨진다.
    //     CI run #68 이 바로 그 문구를 찍었다 — G-40 이 까닭을 적게 해 둔 덕에 알았다.
    //   그래서 **배열이 안 늘 때까지** 되풀이한다(G-41).
    {
        const deadline = Date.now() + 15000;
        let prev = -1;
        while (bodyReads.length !== prev && Date.now() < deadline) {
            prev = bodyReads.length;
            await Promise.race([
                Promise.all(bodyReads.slice()),
                new Promise((r) => setTimeout(r, 3000)),
            ]);
        }
    }

    await browser.close();

    // ★그래도 못 읽은 404 는 **Node 가 직접 한 번 더 받아 본다**(G-41).
    //   브라우저 버퍼는 페이지가 닫히면 사라지지만, 우리 서버는 여기 그대로 있다.
    //   이러면 타이밍에 기대지 않고 **본문 모양으로** 갈릴 수 있다(G-36 의 잣대를 그대로 쓴다).
    //   ⚠GET 만 다시 부른다 — 다른 메서드는 다시 부르면 서버 상태를 바꿀 수 있다.
    //   ⚠재요청 결과가 404 가 아니면(그 사이 자료가 준비됐거나 주소가 살아 있으면) 봐주지 않는다.
    for (const q of [...new Set(failed404)]) {
        if (missingData.has(q)) continue;
        if (!/본문을 못 읽었다/.test(notAbsentWhy.get(q) || '')) continue;
        if ((method404.get(q) || 'GET') !== 'GET') { notAbsentWhy.set(q, (notAbsentWhy.get(q) || '') + ' (GET 이 아니라 다시 부르지 않았다)'); continue; }
        try {
            const r = await fetch(URL_BASE + q);
            const b = await r.text();
            if (r.status === 404 && isDataAbsent(b)) { missingData.add(q); notAbsentWhy.delete(q); continue; }
            // ★재요청이 **404 가 아니면 그 주소는 살아 있다**(2026-09-22, G-46).
            //   「신규 404」가 잡으려는 것은 **주소가 사라진 것**이다. 다시 불러 200 이 오면
            //   사라지지 않았고, 아까 404 였던 것은 **그때 아직 자료가 준비 안 됐던 것**이다.
            //   CI run #76 이 실제로 그랬다 — `/api/buoys` 가 주행 초반엔 404, 곧이어 200.
            //   ⚠그래도 **감추지 않는다**: ⏭️ 목록에 이유와 함께 남는다(G-34).
            if (r.status >= 200 && r.status < 400) {
                missingData.add(q);
                notAbsentWhy.set(q, `주행 중엔 404 였는데 곧바로 다시 부르니 ${r.status} — 주소는 살아 있다(그때 자료가 아직 준비 안 됨)`);
                continue;
            }
            const head = String(b == null ? '' : b).replace(/\s+/g, ' ').slice(0, 120);
            notAbsentWhy.set(q, `브라우저에서 못 읽어 Node 가 다시 받았다 → ${r.status} · ${JSON.stringify(head)}`);
        } catch (e) {
            notAbsentWhy.set(q, '본문을 못 읽었고 Node 재요청도 실패했다: ' + ((e && e.message) || String(e)));
        }
    }

    const result = {
        url: URL_BASE,
        consoleErrors: [...new Set(consoleErrors)].sort(),
        failed404: [...new Set(failed404)].sort(),
        globalFunctions: globals,
        scenarios,
    };

    if (IS_BASELINE) {
        fs.mkdirSync(path.dirname(SNAP), { recursive: true });
        fs.writeFileSync(SNAP, JSON.stringify(result, null, 2));
        console.log(`[simulate] ✅ 기준선 저장 — 콘솔에러 ${result.consoleErrors.length} · 404 ${result.failed404.length} · 전역함수 ${globals.length} · 시나리오 ${scenarios.filter((s) => s.ok).length}/${scenarios.length} 통과`);
        scenarios.filter((s) => !s.ok).forEach((s) => console.log(`  ⚠ 기준선에서 실패한 시나리오: ${s.label}`));
        return;
    }

    // ── 기준선 비교: "기준선에 없던 문제"만 회귀 ──
    const base = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
    const newErrors = result.consoleErrors.filter((e) => !base.consoleErrors.includes(e));
    const new404 = result.failed404.filter((e) => !base.failed404.includes(e));
    const lostGlobals = base.globalFunctions.filter((g) => !result.globalFunctions.includes(g));
    const brokenScenarios = result.scenarios.filter((s) => {
        const b = base.scenarios.find((x) => x.label === s.label);
        return (s.required || (b && b.ok)) && !s.ok; // 새 필수 시나리오도 기준선 등록 전부터 검사
    });

    // ★「자료 파일이 없어서 나는 404」는 회귀가 아니다 — 다만 **숨기지는 않는다**(G-34 의 교훈).
    const envMiss = new404.filter((e) => missingData.has(e));
    const real404 = new404.filter((e) => !missingData.has(e));

    // 콘솔 에러 중에도 **환경 탓인 것**이 있다. 아래 ⓐ~ⓓ 뿐이고, 모두 이유가 분명하다.
    //   ⓐ `… status of 404 (Not Found)` — 위 envMiss 가 브라우저 콘솔에 되비친 것이다.
    //      ⚠진짜 404 가 하나라도 있으면 이 줄이 그것 때문일 수도 있으므로 **빼지 않는다**.
    //   ⓑ `ERR_CERT_AUTHORITY_INVALID` — 개발 컨테이너의 에이전트 프록시 CA 탓이다.
    //      깃허브·운영에는 그 프록시가 없다(거기서 나면 그때는 진짜다 — 그래서 아래처럼
    //      **프록시가 켜져 있을 때만** 뺀다).
    const behindProxy = !!(process.env.HTTPS_PROXY || process.env.https_proxy);
    const envErrRe = [];
    if (envMiss.length && !real404.length) envErrRe.push(/status of 404 \(Not Found\)/i);
    if (behindProxy) envErrRe.push(/ERR_CERT_AUTHORITY_INVALID/i);
    //   ⓓ `ERR_TUNNEL_CONNECTION_FAILED` — 같은 프록시가 허용 목록 밖 호스트(브이월드·OSM 지도 타일)로의
    //      터널을 거절한 것이다(2026-10-15 실측: 위험예측이 배경을 위성지도로 바꾸며 api.vworld.kr·
    //      tile.openstreetmap.org 타일만 이 오류). ⓑ 와 같이 **프록시가 켜져 있을 때만** 뺀다.
    if (behindProxy) envErrRe.push(/ERR_TUNNEL_CONNECTION_FAILED/i);
    //   ⓒ `status of 5xx` — 그 주행에서 난 5xx 가 **전부** 우리 프로시의 바깥길 끊김일 때만(G-47).
    //      하나라도 그 꼴이 아니면 이 줄이 **그것 때문일 수도** 있으니 빼지 않는다(ⓐ 와 같은 잠금).
    const uniq5xx = [...new Set(server5xx)];
    const { env5xx, real5xx, exemptRes } = classify5xx(uniq5xx);
    exemptRes.forEach((r) => envErrRe.push(r));
    const envErrors = newErrors.filter((e) => envErrRe.some((r) => r.test(e)));
    const realErrors = newErrors.filter((e) => !envErrRe.some((r) => r.test(e)));

    console.log(`[simulate] 신규 콘솔에러 ${realErrors.length}(+환경 ${envErrors.length}) · 신규 404 ${real404.length}(+자료부재 ${envMiss.length}) · 사라진 전역함수 ${lostGlobals.length} · 깨진 시나리오 ${brokenScenarios.length}`);
    if (vworldStubbed) console.log(`  ⏭️  브이월드 위성 타일 ${vworldStubbed}건은 투명 그림으로 대신 줬다(바깥 타일 서버에 의존하지 않음 — 위 page.route 설명)`);
    if (khoaFirst) console.log(`  ⏭️  개방海 배경 해도 타일은 첫 1건만 우리 프록시로 보내고 ${khoaStubbed}건은 투명 그림으로 대신 줬다(느린 상류가 다른 요청을 막지 않게 — 위 page.route 설명)\n      ↳ 그 첫 1건: ${khoaFirst.seen}`);
    let fail = false;
    if (khoaFirst && khoaFirst.real5xx) { fail = true; console.error('  ❌ 개방海 첫 한 장이 5xx 인데 바깥길 끊김이라고 적지 않았다(우리 프록시의 터짐):'); console.error('      ' + khoaFirst.real5xx); }
    if (envErrors.length) {
        console.log(`  ⏭️  환경 탓인 콘솔 에러 ${envErrors.length}건 — 회귀로 세지 않는다`);
        envErrors.forEach((e) => console.log('    - ' + e));
        // 봐준 쪽이야말로 근거가 있어야 한다(G-34) — 어느 주소가 뭐라고 말했는지 그대로 옮긴다.
        if (env5xx.length && !real5xx.length) {
            console.log(`      ↳ 그중 5xx ${env5xx.length}건은 **우리 프록시가 바깥으로 못 나간 것**이라고 적었다(G-47):`);
            env5xx.forEach((e) => console.log('      ' + e));
        }
    }
    if (realErrors.length) {
        fail = true; console.error('  ❌ 신규 콘솔 에러:'); realErrors.slice(0, 10).forEach((e) => console.error('    - ' + e));
        if (realErrors.some((e) => /status of 403\b/.test(e))) {
            console.error('  ↳ 이번 주행에서 403을 낸 주소(쿼리 제외):');
            [...new Set(forbidden403)].forEach((url) => console.error('      ' + url));
        }
        if (realErrors.some((e) => /net::ERR_/.test(e)) && netFailed.length) {
            console.error('  ↳ 이번 주행에서 네트워크 단계에서 실패한 요청(오류·호스트, 건수):');
            const n = new Map(); netFailed.forEach((k) => n.set(k, (n.get(k) || 0) + 1));
            [...n].slice(0, 10).forEach(([k, c]) => console.error('      ' + k + ' ×' + c));
        }
        // 콘솔 문구만으로는 어느 주소인지 모른다 — 우리가 따로 적어 둔 5xx 목록을 함께 준다.
        if (server5xx.length) {
            console.error('  ↳ 이번 주행에서 5xx 를 낸 주소:');
            uniq5xx.forEach((e) => console.error('      ' + e +
                (isOutwardProxyFail(e) ? '\n          ↳ (바깥길 끊김 꼴이다 — 다만 같은 주행에 그렇지 않은 5xx 가 있어 봐주지 않는다)' : '')));
        }
    }
    if (envMiss.length) {
        console.log(`  ⏭️  자료 파일이 없어 나는 404 ${envMiss.length}건 — 회귀로 세지 않는다(이 환경에 그 JSON 이 없다)`);
        // 봐준 것도 **왜 봐줬는지** 적는다 — 봐주는 쪽이야말로 근거가 있어야 한다(G-34·G-40).
        envMiss.forEach((e) => console.log('    - ' + e + (notAbsentWhy.get(e) ? '\n        ↳ ' + notAbsentWhy.get(e) : '')));
    }
    if (real404.length) {
        fail = true; console.error('  ❌ 신규 404:');
        // ⚠주소만 찍지 않는다 — **왜 「자료 부재」로 안 갈렸는지**를 나란히 적는다(G-40).
        real404.slice(0, 20).forEach((e) => console.error(
            '    - ' + e + '\n        ↳ ' + (notAbsentWhy.get(e) || '본문 읽기가 제한시간(5초) 안에 안 끝났다')));
    }
    if (lostGlobals.length) { fail = true; console.error('  ❌ 사라진 전역 함수:'); lostGlobals.slice(0, 20).forEach((e) => console.error('    - ' + e)); }
    if (brokenScenarios.length) { fail = true; console.error('  ❌ 깨진 시나리오:'); brokenScenarios.forEach((s) => console.error('    - ' + s.label + (s.error ? ' — ' + s.error : ''))); }

    if (fail) process.exit(1);
    console.log('[simulate] ✅ 통과 — 기준선 대비 회귀 없음');
})().catch((e) => { console.error('[simulate] 실행 실패:', e); process.exit(2); });

// ★불러서 쓰는 것과 돌리는 것을 가른다 — 시험이 **이 파일의 규칙 그자체**를 부를 수 있게(L-136).
//   시험이 같은 규칙을 다시 적으면 둘이 갈라져도 아무도 모른다(⑥).
module.exports = { OUTWARD_ERRNO, isOutwardProxyFail, classify5xx };
