'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/test_admin_light_entry.js
 * 역할  : 관리자 센터 「가벼운 입구」(/admin.html)가 평소 앱(/?tab=admin)으로 연 관리자 센터와 같은지 본다.
 *         가벼운 입구는 관리자 센터가 쓰는 파일만 싣는다. 관리자 파일에는 「그 기능이 없으면 조용히 빼고 그리는」 곳이 많아서,
 *         파일 하나가 빠져도 오류 없이 화면 일부만 달라진다. 그것을 세 겹으로 막는다.
 *           1부 목록 대조   — 싣는 스크립트가 전부 index2.html 에 있고 순서·캐시 번호(?v=)가 같은가, 관리자 폴더 파일이 빠지지 않았나, 스타일이 전부 실렸나
 *           2부 이름 대조   — 실린 파일이 쓰는 전역 이름·화면 조각(id) 가운데 가벼운 입구에 없는 것이 「알고 둔 것」(아래 표)뿐인가
 *           3부 화면 비교   — 실제 브라우저(Chromium)로 두 화면의 큰 탭·작은 탭을 전부 눌러 글자가 같은가, 오류가 없는가, 화면 열쇠·로그인·닫기·글쓰기 창
 * 사용자 2026-12-15: 「가벼운 입구 방식으로 하고 그럼에도 불구하고 거기서 표출되는 정보는 그대로 반영이 되는 거지」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 시험 대상 : local_server/services/admin_light_page.js · routes/admin_light.js · client/js/admin/admin_light_entry.js
 *                · client/index2.html(원본) · client/js/push/push_open.js(runAdminSteps) · client/sw.js(/admin.html 을 보관하지 않는다) · server.js(라우트를 다는가)
 *  - 가짜      : 3부의 서버 — 이 시험이 스스로 띄운다(빈 포트). 화면 파일과 /admin.html 은 진짜, /api 는 로그인·특보·게시판 몇 개만 정해 둔 답을 주고 나머지는 404.
 *                실제 발송·글 저장은 일어나지 않는다(진짜 서버·자료를 건드리지 않는다).
 *  - 실행      : node local_server/scripts/test_admin_light_entry.js   (scripts/refactor/verify_all.sh SUITES 에 등록) · 시각 의존 없음(특보 예시는 지난 날짜)
 *                AL_BASE=http://127.0.0.1:3104 AL_TOKEN=<관리자 로그인 토큰> 을 주면 3부를 이미 떠 있는 서버(진짜 자료)로 돈다 — 손으로 한 번 더 볼 때만.
 *                AL_OUT=<폴더> 를 주면 두 화면의 탭별 글자를 json 으로 남긴다.
 * [로드 순서] 없음(시험)
 * ----------------------------------------------------------------------------
 * [이 시험이 안 보는 것 — 통과했다고 다 같은 것은 아니다]
 *  - 글자만 견준다. 모양(색·크기·자리)은 안 본다 — 스타일을 전부 싣는지만 1부에서 센다.
 *  - 숫자는 '#' 로 바꿔 견준다(건수·시각이 흔들려서). 숫자만 다른 것은 못 잡는다.
 *  - 서버 답이 거의 「없음(404)」이라 **자료가 찬 화면**의 줄(목록 한 줄 한 줄)은 특보·게시글 몇 개만 본다. 그 빈 곳은 2부(이름 대조)가 메운다 —
 *    다만 2부는 이름 맞추기라 어림이다(문자열로 조립한 이름·객체 안쪽 함수·주석 지우다 함께 지워진 줄은 못 본다).
 *  - 누르는 것은 화면을 바꾸는 단추(탭·거르기·접힌 칸)뿐이다. 저장·발송·삭제 단추는 누르지 않는다(글쓰기 창을 여는 데까지만).
 *  - 휴대폰 앱(안드로이드 웹뷰)·아이폰·서비스 워커가 끼어든 상태는 안 본다(sw.js 가 /admin.html 을 보관하지 않는다는 줄만 본다).
 * ============================================================================
 */
const fs = require('fs'), path = require('path'), assert = require('assert'), express = require('express');
const root = path.join(__dirname, '..', '..'), LS = path.join(__dirname, '..'), CLIENT = path.join(root, 'client');
const light = require(path.join(LS, 'services/admin_light_page'));

let pass = 0, fail = 0;
/** 검사 한 줄을 돌리고 센다. 실패하면 까닭을 그 아래에 찍는다. @param {string} name @param {Function} fn @returns {Promise<void>} */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name + '\n   ' + String(e && e.message).split('\n').slice(0, 12).join('\n   ')); fail++; } }

const idx = fs.readFileSync(path.join(CLIENT, 'index2.html'), 'utf8');
const built = light.build(idx, 'test');
/** index2.html 에서 주석을 걷어 낸 뒤의 스크립트 태그(안쪽 스크립트 포함)를 차례로. 1부가 services 의 읽는 법과 따로 한 번 더 읽는다. */
const idxNoComment = idx.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi, (t) => (t.indexOf('<!--') === 0 ? '' : t));
const idxTags = [...idxNoComment.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].map((m) => ({ tag: m[0], src: (/\bsrc="([^"]+)"/.exec(m[1]) || [])[1] || '', attrs: m[1], body: m[2] }));
const idxSrcs = idxTags.filter((t) => t.src).map((t) => light.plainSrc(t.src));
const lightSet = new Set(built.scripts);

// ============================================================================
// 2부에 쓰는 표 — 「가벼운 입구에 없지만 괜찮은 것」. 한 줄마다 까닭을 적는다. 여기에 없는 이름이 새로 나오면 시험이 실패한다:
//   그 이름을 정의한 파일을 services/admin_light_page.js 의 OUTSIDE 에 더하거나, 관리자 화면과 무관함을 확인하고 여기에 까닭과 함께 적는다.
// ============================================================================
const KNOWN_ABSENT = {
    // ── 평소 앱의 첫 화면 받기(fetchAllData 원본) 안에서만 쓰는 것 — 가벼운 입구는 그 함수를 특보만 받는 것으로 바꿔 둔다(admin_light_entry.js)
    updateLoading: 'data.js fetchAllData 원본 안(특보 화면 「불러오는 중」)',
    updateVisitorStats: 'data.js fetchAllData 원본 안(방문 수 — 관리자 센터만 연 것은 방문으로 세지 않는다)',
    checkCollectFailures: 'data.js fetchAllData 원본 안',
    renderApp: 'data.js fetchAllData 원본 안(특보 화면 그리기)',
    updateBuoyButtonColors: 'data.js loadBackgroundData 안(typeof 로 가름 · 부이 단추)',
    handleConnectivityPopup: 'data.js fetchAllData 원본 안(typeof 로 가름 · 연결 끊김 창 — admin_trigger.js)',
    // ── 지도·특보 화면으로 옮겨 가는 길(관리자 센터 안에서는 안 쓴다)
    ScreenTransitions: 'config.js slideDown·slideUp(있을 때만 씀 — 화면 전환 움직임. 가벼운 입구에서는 원래 방식으로 펼친다)',
    switchMainTab: 'config.js 부이 위치 보기 · push_open.js 특보 탭 열기(typeof 로 가름 — 가벼운 입구에서는 그 앞에서 평소 앱 주소로 이동한다: open 의 __ADMIN_LIGHT__ 줄 · 3부가 본다)',
    getOceanMap: 'config.js 부이 위치 보기(지도)',
    showBuoyModal: 'config.js 부이 위치 보기(지도)',
    initSeaZoneMap: 'config.js 옛 해구 지도',
    updateBuoyVisibility: 'config.js 옛 해구 지도',
    zoomToPixelWithMarker: 'config.js 옛 해구 지도',
    zoomToPixelWithMarkerAnimated: 'config.js 옛 해구 지도',
    gpsToPixel: 'config.js 옛 해구 지도(typeof 로 가름)',
    BUOY_LOCATIONS: 'config.js 부이 위치 보기(typeof 로 가름)',
    AlertDetailPopup: 'backbutton.js 가 특보 팝업을 뒤로가기에 묶는 곳(없으면 건너뜀)',
    checkForPushPopup: 'capacitor-plugins.js · push_open.js 특보 팝업 알림(없으면 그 주소로 이동)',
    SeagnalAssistantDeeplink: 'push_open.js 태풍 지도 알림(없으면 그 주소로 이동)',
    // ── 사용자 쪽 기능(관리자 센터 화면이 아니다)
    UserSettings: 'marine_forecast.js 지방청 고르기(typeof 로 가름 — 관리자 센터는 renderMarineMarkup 만 쓴다)',
    NotificationSettings: 'ai_chat.js 사용자 답변 알림 받기(typeof 로 가름)',
    SeagnalWebPush: 'capacitor-plugins.js · ai_chat.js 사용자 웹 푸시 구독(있을 때만)',
    SeagnalIosUi: 'ai_chat.js 아이폰 위쪽 여백(없으면 0)',
    SeagnalPushTap: 'capacitor-plugins.js · push_open.js 알림 누름 통계(있을 때만)',
    LocationAlertUI: 'capacitor-plugins.js 위치 기반 특보 사용자 화면(있을 때만)',
    LocationAlertTyphoonRuntime: 'capacitor-plugins.js 위치 기반 태풍 알림(있을 때만)',
    SeagnalTutorial: 'capacitor-plugins.js 튜토리얼(있을 때만)',
    textFit: 'marine_forecast.js · promo.js 줄 맞춤(window.textFit 이 있을 때만 — 예보 화면·공지 글 보기 창)',
    loadPromoComments: 'promo.js 공지 글 보기 창의 댓글(typeof 로 가름 — 관리자 센터는 글쓰기 창만 쓴다)',
    initCommentToggleListener: 'promo.js 글쓰기 창의 댓글 허용 칸 듣기(typeof 로 가름)',
    SplashProgress: 'data.js fetchAllData 원본 안(시작 화면 진행 막대 — 있을 때만)',
    SplashWater: 'promo.js hideSplash(물이 차오르는 시작 화면 — 있을 때만 맡기고, 없으면 종전처럼 흐려지며 끝낸다)',
    _showOceanToast: 'zone_split.js 관심해역 고르기의 안내 글(typeof 로 가름 — 사용자 설정 화면)',
    LocationAlertSettings: 'location_alert_background.js · runtime.js 사용자 동의 설정(없으면 저장해 둔 표시로 본다) — 위치 기반 탭은 getPosition · loadFeatures · locateZone 만 쓴다',
};
// 이름 맞추기가 잘못 집는 것(전역 이름이 아니라 흔한 속성·낱말). 까닭과 함께.
const NAME_NOISE = {
    scale: '속성·CSS 낱말(seaZones.js 의 전역 scale 과 무관)',
    ctx: '그림판(canvas) 지역 변수(seaZones.js 의 전역 ctx 와 무관)',
    bearingDeg: 'location_alert_core.js 가 제 안에 같은 이름의 함수를 따로 갖고 있다(services/typhoon_radius.js 것이 아니다)',
};
// 평소 앱이 싣는 바깥 라이브러리(assets/vendor)와 그것이 만드는 전역 이름. 가벼운 입구가 안 싣는 것을 실린 파일이 쓰면 여기 까닭이 있어야 한다.
const VENDOR_GLOBAL = {
    'assets/vendor/quill/quill.min.js': 'Quill', 'assets/vendor/chartjs/chart.umd.min.js': 'Chart', 'assets/vendor/chartjs/chartjs-plugin-datalabels.min.js': 'ChartDataLabels',
    'assets/vendor/ol/ol.js': 'ol', 'assets/vendor/suncalc/suncalc.min.js': 'SunCalc', 'assets/vendor/hls.js/hls.min.js': 'Hls',
};
const VENDOR_ABSENT_OK = {
    'ol ← js/admin/admin_location_status.js': '위치 기반 탭의 지도 창 — 없으면 그때 받아 온다(loadOl). 3부가 실제로 열어 본다',
    'ol ← js/core/config.js': '부이 위치 보기(지도 화면 — window.ol 이 있을 때만)',
};
// 실린 파일이 찾는 화면 조각(id) 가운데 평소 앱 본문(index2.html)에만 있는 것. [정규식, 까닭]
const KNOWN_NO_MARKUP = [
    [/^(report-badge|header-report-btn)$/, '평소 앱 머리글의 문의 단추·N 뱃지 — 관리자 센터 안의 뱃지는 따로 그린다'],
    [/^push-master-toggle$/, '사용자 설정 화면의 알림 스위치(capacitor-plugins.js)'],
    [/^ocean-buoy-toggle-btn$/, '지도 화면의 부이 단추(config.js 부이 위치 보기)'],
    [/^main-accordion-(body|header)$/, '특보 화면의 접는 칸(data.js fetchAllData 원본)'],
    [/^(marine-forecast-|regional-forecast-|ultra-short-forecast-|short-term-forecast-)/, '예보 화면(marine_forecast.js) — 관리자 센터는 renderMarineMarkup 만 쓴다'],
    [/^promo-(list|pagination|search-input|detail-.+)$/, '공지 탭의 목록·글 보기 창(promo.js) — 관리자 센터는 글쓰기 창(스스로 만든다)과 제 목록을 쓴다. 저장·삭제 뒤 loadPromoPosts 는 목록 칸이 없으면 그냥 돌아온다'],
    [/^splash-screen$/, '시작 화면(promo.js · backbutton.js — 없으면 건너뜀)'],
];
// 가벼운 입구가 채워 두는 appState 칸(admin_light_entry.js 의 fetchAllData → refreshAlertData). 실린 파일이 다른 칸을 읽으면 그 칸은 비어 있다.
const APPSTATE_FILLED = ['alerts'];
// 관리자 폴더에 있지만 평소 앱(index2.html)이 싣지 않는 파일 — 따로 여는 화면의 것이다.
const ADMIN_NOT_IN_APP = { 'js/admin/admin_zone_editor.js': '구역 편집 화면(admin_zone_editor.html — 새 창)', 'js/admin/cctv7.js': 'index2.html 이 싣지 않는다' };

/**
 * 자바스크립트 글자에서 주석만 지운다. 따옴표 글자·템플릿(`…${…}…`)·정규식 안의 // 와 /* 는 주석이 아니므로 그대로 둔다.
 * 예: stripComments("a(); // 설명\nvar u = 'http://x'; /* 덩어리 *\/ b();") → "a(); \nvar u = 'http://x';   b();"
 * @param {string} s @returns {string}
 * [연계] ← 2부(이름 대조). 정규식인지 나눗셈인지는 앞 글자로 어림한다(괄호 닫음·이름·숫자 뒤면 나눗셈).
 */
function stripComments(s) {
    const n = s.length; let i = 0, out = '';
    const code = (inTemplate) => {
        let depth = 0, last = '';
        while (i < n) {
            const c = s[i], d = s[i + 1];
            if (inTemplate && c === '}' && depth === 0) return;
            if (c === '/' && d === '/') { while (i < n && s[i] !== '\n') i++; continue; }
            if (c === '/' && d === '*') { const j = s.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; out += ' '; continue; }
            if (c === '"' || c === "'") { const st = i++; while (i < n && s[i] !== c && s[i] !== '\n') { if (s[i] === '\\') i++; i++; } i++; out += s.slice(st, i); last = c; continue; }
            if (c === '`') { out += c; i++; template(); last = c; continue; }
            if (c === '/' && (last === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(last) || /(?:^|[^\w$.])(?:return|typeof|case|in|of|delete|void|throw)\s*$/.test(out.slice(-12)))) {
                const st = i++; let cls = false;
                while (i < n && s[i] !== '\n' && (s[i] !== '/' || cls)) { if (s[i] === '\\') i++; else if (s[i] === '[') cls = true; else if (s[i] === ']') cls = false; i++; }
                i++; out += s.slice(st, i); last = '/'; continue;
            }
            if (c === '{') depth++; else if (c === '}') depth--;
            out += c; if (!/\s/.test(c)) last = c; i++;
        }
    };
    const template = () => {
        while (i < n) {
            const c = s[i];
            if (c === '\\') { out += s.slice(i, i + 2); i += 2; continue; }
            if (c === '`') { out += c; i++; return; }
            if (c === '$' && s[i + 1] === '{') { out += '${'; i += 2; code(true); out += '}'; i++; continue; }
            out += c; i++;
        }
    };
    code(false);
    return out;
}
/** 스크립트 경로를 디스크 경로로. services/… 두 개는 서버 폴더에서 나간다(server.js). @param {string} p @returns {string} */
const diskOf = (p) => (p.indexOf('services/') === 0 ? path.join(LS, p) : path.join(CLIENT, p));
/** 그 파일이 맨 바깥에서 만드는 전역 이름. 예: 'function a(){}\nwindow.b = 1' → Set{a,b} @param {string} src @returns {Set<string>} */
function globalsOf(src) {
    const n = new Set();
    for (const m of src.matchAll(/^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/gm)) n.add(m[1]);
    for (const m of src.matchAll(/^(?:var|let|const|class)\s+([A-Za-z_$][\w$]*)/gm)) n.add(m[1]);
    for (const m of src.matchAll(/\bwindow\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) n.add(m[1]);
    if (/\(function\s*\(\s*root\b/.test(src)) for (const m of src.matchAll(/\broot\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) n.add(m[1]);
    return n;
}
/** 그 파일이 쓰는 낱말(앞에 점이 없는 것 · window.X · root.X · ...X). @param {string} src @returns {Set<string>} */
function wordsOf(src) {
    const out = new Set(), re = /[A-Za-z_$][\w$]*/g; let m;
    while ((m = re.exec(src))) {
        const i = m.index, before = src[i - 1];
        if (before && /[\w$]/.test(before)) continue;
        if (before === '.') { const pre = src.slice(Math.max(0, i - 8), i); if (!/(?:\bwindow\.|\broot\.|\.\.\.)$/.test(pre)) continue; }
        out.add(m[0]);
    }
    return out;
}

(async () => {
    // ========================================================================
    console.log('── 1부. 목록 대조 ──');
    await check('가벼운 입구의 스크립트가 전부 index2.html 에 있고 순서가 같다(시작 파일 하나만 따로)', () => {
        const mine = built.scripts.slice(0, -1);
        assert.strictEqual(built.scripts[built.scripts.length - 1], light.ENTRY, '맨 끝은 시작 파일');
        let at = -1;
        for (const p of mine) { const i = idxSrcs.indexOf(p, at + 1); assert.ok(i > at, p + ' — index2.html 에 없거나 순서가 다르다'); at = i; }
        assert.strictEqual(new Set(mine).size, mine.length, '같은 파일을 두 번 싣지 않는다');
        assert.ok(idxSrcs.indexOf(light.ENTRY) < 0, '평소 앱(index2.html)은 시작 파일을 싣지 않는다');
    });
    await check('스크립트 줄을 글자 그대로 옮긴다(캐시 번호 ?v= · type="module" 이 평소 앱과 같다)', () => {
        const bodyTags = [...built.html.slice(built.html.indexOf('<body>')).matchAll(/<script\b[^>]*\bsrc="[^"]+"[^>]*><\/script>/g)].map((m) => m[0]);
        assert.strictEqual(bodyTags.length, built.scripts.length);
        const want = idxTags.filter((t) => t.src && lightSet.has(light.plainSrc(t.src))).map((t) => t.tag);
        assert.deepStrictEqual(bodyTags.slice(0, -1), want);
        assert.ok(/^<script src="js\/admin\/admin_light_entry\.js\?v=test"><\/script>$/.test(bodyTags[bodyTags.length - 1]), bodyTags[bodyTags.length - 1]);
    });
    await check('OUTSIDE 에 적은 파일이 전부 index2.html 에 있다(없으면 화면이 붉은 줄로 알린다) · ADMIN_SKIP 도 낡지 않았다', () => {
        assert.deepStrictEqual(built.missing, []);
        for (const p of Object.keys(light.ADMIN_SKIP)) assert.ok(idxSrcs.indexOf(p) >= 0, p + ' — ADMIN_SKIP 에 있는데 index2.html 에 없다(표에서 지운다)');
        const gone = light.build(idx.replace('js/core/config.js', 'js/core/config_gone.js'), 'x');
        assert.deepStrictEqual(gone.missing, ['js/core/config.js'], '빠진 파일을 missing 으로 알린다');
        assert.ok(gone.html.indexOf('"missing":["js/core/config.js"]') > 0, '화면에도 실어 보낸다(window.__ADMIN_LIGHT__)');
    });
    await check('관리자 폴더(client/js/admin)의 파일이 하나도 빠지지 않았다 — 실리거나, 뺀 까닭이 적혀 있다', () => {
        const disk = fs.readdirSync(path.join(CLIENT, 'js/admin')).filter((f) => /\.js$/.test(f)).map((f) => 'js/admin/' + f);
        for (const p of disk) {
            const inApp = idxSrcs.indexOf(p) >= 0, inLight = lightSet.has(p);
            if (light.ADMIN_SKIP[p]) { assert.ok(inApp && !inLight, p); continue; }
            if (ADMIN_NOT_IN_APP[p]) { assert.ok(!inApp && !inLight, p + ' — 이제 index2.html 이 싣는다(이 시험의 ADMIN_NOT_IN_APP 에서 지운다)'); continue; }
            assert.ok(inLight, p + ' — 가벼운 입구에 안 실린다. index2.html 에 넣었는가? 일부러 뺀 것이면 ADMIN_SKIP(services/admin_light_page.js)에 까닭을 적는다');
        }
        assert.ok(disk.length >= 20, '관리자 폴더를 읽었다(' + disk.length + '개)');
    });
    await check('스타일을 전부 싣는다(<style> · <link rel="stylesheet"> — 순서 그대로) · importmap · 화면 폭 · 검색 엔진 제외', () => {
        const want = [...idxNoComment.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').matchAll(/<style\b[^>]*>[\s\S]*?<\/style>|<link\b[^>]*rel="stylesheet"[^>]*>/gi)].map((m) => m[0]);
        const got = [...built.html.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>|<link\b[^>]*rel="stylesheet"[^>]*>/gi)].map((m) => m[0]);
        assert.ok(want.length >= 20, '원본 스타일 ' + want.length + '개');
        assert.deepStrictEqual(got, want);
        assert.strictEqual(built.styles, want.length);
        assert.ok(/<script type="importmap">[\s\S]*@capacitor\/core/.test(built.html), 'capacitor-plugins.js(모듈)가 읽히려면 importmap 이 있어야 한다');
        assert.ok(built.html.indexOf('<script type="importmap">') < built.html.indexOf('capacitor-plugins.js'), 'importmap 이 모듈보다 앞');
        assert.ok(/<meta name="viewport"[^>]*viewport-fit=cover/.test(built.html));
        assert.ok(/<meta name="robots" content="noindex, nofollow">/.test(built.html));
        assert.ok(/window\.__SEAGNAL_PAGE = 'index2'/.test(built.html), '평소 앱과 같은 갈래를 탄다');
        assert.ok(!/serviceWorker\.register|MAINTENANCE_INJECT|id="splash-screen"|rel="manifest"/.test(built.html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')), '평소 앱의 안쪽 스크립트·시작 화면·홈 화면 설치 정보는 싣지 않는다');
    });
    await check('주석 안의 태그는 싣지 않는다', () => {
        const r = light.build('<head><!-- <link rel="stylesheet" href="x.css"> <script src="js/admin/ghost.js"></script> --><link rel="stylesheet" href="a.css"></head><body><script src="js/admin/admin.js?v=1"></script><script>var s = "<link rel=\\"stylesheet\\" href=\\"y.css\\">";</script></body>', '');
        assert.deepStrictEqual(r.scripts, ['js/admin/admin.js', light.ENTRY]);
        assert.ok(r.html.indexOf('x.css') < 0 && r.html.indexOf('y.css') < 0 && r.html.indexOf('ghost') < 0 && r.html.indexOf('a.css') > 0, r.html);
    });
    await check('서버가 이 주소를 내준다 — server.js 가 routes/admin_light 를 달고, client/admin.html 파일은 없다(있으면 그 파일이 먼저 나간다)', () => {
        assert.ok(!fs.existsSync(path.join(CLIENT, 'admin.html')), 'client/admin.html 이 있다');
        assert.ok(/^app\.use\(require\('\.\/routes\/admin_light'\)\)/m.test(fs.readFileSync(path.join(LS, 'server.js'), 'utf8')), "server.js 에 app.use(require('./routes/admin_light')) 줄이 없다 — 운영 서버에서 /admin.html 이 404 다");
    });
    await check('서비스 워커는 /admin.html 을 보관하지 않는다(보관하면 한 번 늦은 화면이 나온다)', () => {
        const sw = fs.readFileSync(path.join(CLIENT, 'sw.js'), 'utf8');
        const set = (/const BLACKLIST_EXACT = new Set\(\[([\s\S]*?)\]\);/.exec(sw) || [])[1] || '';
        assert.ok(/'\/admin\.html'/.test(set));
    });

    // ========================================================================
    console.log('\n── 2부. 이름 대조 ──');
    // 파일별 전역 이름(평소 앱이 싣는 것 전부 + index2.html 안쪽 스크립트)
    const where = new Map();   // 이름 → 그것을 만드는 파일들
    const addDefs = (file, names) => { for (const n of names) { if (!where.has(n)) where.set(n, new Set()); where.get(n).add(file); } };
    for (const p of new Set(idxSrcs)) { if (p.indexOf('assets/vendor/') === 0) continue; addDefs(p, globalsOf(stripComments(fs.readFileSync(diskOf(p), 'utf8')))); }
    const inlineNames = new Set();
    for (const t of idxTags) {
        if (t.src || /importmap/.test(t.attrs)) continue;
        const b = stripComments(t.body);
        for (const m of b.matchAll(/\bwindow\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) inlineNames.add(m[1]);
    }
    addDefs('index2.html(안쪽 스크립트)', inlineNames);
    const lightFiles = built.scripts.filter((p) => p.indexOf('assets/vendor/') !== 0);
    const lightSrc = {}; for (const p of lightFiles) lightSrc[p] = stripComments(fs.readFileSync(diskOf(p), 'utf8'));
    const lightDefs = new Set(); for (const p of lightFiles) for (const n of globalsOf(lightSrc[p])) lightDefs.add(n);
    // 가벼운 입구 화면이 스스로 적는 것(window.__SEAGNAL_PAGE · __ADMIN_LIGHT__)
    for (const m of built.html.matchAll(/<script>([^<]*)<\/script>/g)) for (const d of m[1].matchAll(/\bwindow\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) lightDefs.add(d[1]);
    const absent = {};   // 가벼운 입구에 없는 이름 → 그것을 쓰는 실린 파일들
    for (const p of lightFiles) for (const w of wordsOf(lightSrc[p])) {
        if (lightDefs.has(w) || !where.has(w)) continue;
        (absent[w] = absent[w] || []).push(p);
    }
    await check('실린 파일이 쓰는 전역 이름 가운데 가벼운 입구에 없는 것은 「알고 둔 것」뿐이다', () => {
        const unknown = Object.keys(absent).filter((n) => !KNOWN_ABSENT[n] && !NAME_NOISE[n]);
        assert.deepStrictEqual(unknown.map((n) => n + '  ← 쓰는 곳: ' + absent[n].join(', ') + '  · 만드는 곳: ' + [...where.get(n)].join(', ')), [],
            '가벼운 입구에 없는 이름이 새로 생겼다. 만드는 파일을 services/admin_light_page.js OUTSIDE 에 더하거나, 관리자 화면과 무관하면 이 시험의 KNOWN_ABSENT 에 까닭과 함께 적는다');
        assert.ok(lightFiles.length >= 35 && where.size > 500, '파일을 실제로 읽었다(실린 파일 ' + lightFiles.length + ' · 평소 앱 전역 이름 ' + where.size + ')');
    });
    await check('「알고 둔 것」 표가 낡지 않았다(이제 실리거나 안 쓰는 이름은 표에서 지운다)', () => {
        assert.deepStrictEqual(Object.keys(KNOWN_ABSENT).concat(Object.keys(NAME_NOISE)).filter((n) => !absent[n]), []);
    });
    await check('가벼운 입구의 시작 파일이 기대는 이름은 전부 실려 있다(관리자 센터 열기·로그인·특보 받기·화면 열쇠)', () => {
        for (const n of ['showUnifiedAdminModal', 'showUnifiedLoginModal', 'getStoredAdminToken', 'refreshAlertData', 'SeagnalPushOpen', 'fetchAllData', 'appState']) assert.ok(lightDefs.has(n), n);
        const po = fs.readFileSync(path.join(CLIENT, 'js/push/push_open.js'), 'utf8');
        assert.ok(/root\.SeagnalPushOpen = \{[^}]*adminPlan: adminPlan[^}]*runAdminSteps: runAdminSteps[^}]*\}/.test(po), 'push_open.js 가 adminPlan · runAdminSteps 를 내놓는다');
    });
    await check('실린 파일이 읽는 「받아 둔 앱 자료」(appState)는 가벼운 입구가 채우는 칸(' + APPSTATE_FILLED.join(',') + ')뿐이다', () => {
        const bad = [];
        for (const p of lightFiles) {
            if (/forecast\/alerts\/data\.js$|shared\/utils\/utils\.js$/.test(p)) continue;   // 자료를 받아 채우는 쪽 · appState 를 만드는 쪽
            for (const m of lightSrc[p].matchAll(/\bappState\.([A-Za-z_$][\w$]*)/g)) if (APPSTATE_FILLED.indexOf(m[1]) < 0) bad.push(p + ' → appState.' + m[1]);
        }
        assert.deepStrictEqual(bad, [], '가벼운 입구는 특보만 받는다(admin_light_entry.js fetchAllData). 다른 칸을 읽는 관리자 화면이 생겼으면 거기서 그 자료도 받게 고친다');
        assert.ok(/root\.fetchAllData = function/.test(lightSrc[light.ENTRY]) && /refreshAlertData\(\)/.test(lightSrc[light.ENTRY]));
    });
    await check('실린 파일이 찾는 화면 조각(id) 가운데 평소 앱 본문에만 있는 것은 「알고 둔 것」뿐이다', () => {
        const bodyHtml = idxNoComment.slice(idxNoComment.indexOf('<body')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
        const ids = new Set([...bodyHtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
        assert.ok(ids.size > 200, '본문 id ' + ids.size + '개');
        const unknown = [], used = new Set();
        for (const p of lightFiles) {
            const s = lightSrc[p], mine = new Set([...s.matchAll(/getElementById\(\s*['"`]([^'"`]+)['"`]\s*\)/g)].map((m) => m[1]));
            for (const m of s.matchAll(/querySelector(?:All)?\(\s*['"`]#([\w-]+)/g)) mine.add(m[1]);
            for (const id of mine) { if (!ids.has(id)) continue; const k = KNOWN_NO_MARKUP.findIndex(([re]) => re.test(id)); if (k < 0) unknown.push(id + '  ← ' + p); else used.add(k); }
        }
        assert.deepStrictEqual(unknown, [], '평소 앱 본문에만 있는 화면 조각을 찾는 곳이 새로 생겼다 — 가벼운 입구에서는 그 칸이 없어 조용히 건너뛴다. 관리자 화면과 무관하면 KNOWN_NO_MARKUP 에 적는다');
        assert.deepStrictEqual(KNOWN_NO_MARKUP.map((r, i) => (used.has(i) ? null : String(r[0]))).filter(Boolean), [], '표의 낡은 줄');
    });
    await check('가벼운 입구가 안 싣는 바깥 라이브러리(지도·영상 등)를 실린 파일이 쓰는 곳은 「알고 둔 것」뿐이다', () => {
        const vendors = [...new Set(idxSrcs.filter((p) => p.indexOf('assets/vendor/') === 0))];
        assert.deepStrictEqual(vendors.filter((v) => !VENDOR_GLOBAL[v]), [], '평소 앱에 새 바깥 라이브러리가 생겼다 — 이 시험의 VENDOR_GLOBAL 에 전역 이름을 적는다');
        const found = [];
        for (const v of vendors) {
            if (lightSet.has(v)) continue;
            const g = VENDOR_GLOBAL[v], re = new RegExp('(?:^|[^\\w$.\'"`-])(?:window\\.)?' + g + '\\.[A-Za-z]|\\bnew ' + g + '\\(|\\btypeof ' + g + '\\b|\\bwindow\\.' + g + '\\b');
            for (const p of lightFiles) if (re.test(lightSrc[p]) && !new RegExp('\\b(?:var|let|const)\\s+(?:[\\w$]+\\s*=[^;]*,\\s*)*' + g + '\\b').test(lightSrc[p])) found.push(g + ' ← ' + p);
        }
        assert.deepStrictEqual(found.filter((f) => !VENDOR_ABSENT_OK[f]), []);
        assert.deepStrictEqual(Object.keys(VENDOR_ABSENT_OK).filter((k) => found.indexOf(k) < 0), [], '표의 낡은 줄');
    });

    // ========================================================================
    console.log('\n── 3부. 화면 비교(Chromium) ──');
    // playwright-core(CI) 와 playwright(이 컨테이너) 어느 쪽이든 받는다(test_claude_relay_ui.js 와 같은 방식).
    const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
    const PW = 'light-test-pw';
    // 지난 날짜의 풍랑주의보 한 건 — 「발효」 칸에 줄이 생긴다(appState.alerts 가 채워졌는지 두 화면에서 본다). 날짜가 지났으므로 언제 돌려도 「발효」다.
    const ALERTS = { current: { 남해: { 남해동부해상: { 남해동부앞바다: { 부산앞바다: { current: { wrnTp: '풍랑', wrnLvl: '주의보', tmFc: '2026년 01월 05일 04시 00분', tmEf: '2026년 01월 05일 06시 00분' }, upcoming: null, history: [], children: {} } } } } } };
    const POSTS = [{ id: 1767275269169, title: '가벼운 입구 시험 글', category: 'NOTICE', date: '2026.01.01 22:47', views: 3, isPinned: false }];
    const BOARDS = [{ id: 'NOTICE', name: '공지사항', badgeText: '공지', badgeColor: '#3b82f6' }];
    let browser, server, tmp;
    const posted = [];   // 화면이 서버로 보낸 쓰기 요청 — '방식 주소 ← 보낸 화면'(로그인은 뺀다)
    try {
        let base = process.env.AL_BASE || '', token = process.env.AL_TOKEN || 'good';
        const real = !!base;
        if (!real) {
            const app = express();
            app.use(express.json());
            app.use((q, r, next) => { if (q.method !== 'GET' && q.path !== '/api/admin/login') posted.push(q.method + ' ' + q.path + ' ← ' + String(q.get('referer') || '').replace(/^https?:\/\/[^/]+/, '').split('?')[0]); next(); });
            app.post('/api/admin/login', (q, r) => (q.body && q.body.password === PW ? r.json({ token: 'good' }) : r.status(401).json({ error: '비밀번호' })));
            app.get('/api/weather-alerts', (q, r) => r.json(ALERTS));
            app.get('/api/promo', (q, r) => r.json(POSTS));
            app.get('/api/boards', (q, r) => r.json(BOARDS));
            // 「클로드」 방은 진짜 경로·진짜 중계소를 임시 파일로 돌린다(test_claude_relay_ui.js 와 같은 방식) — 404 만 주면 방 안의 작은 탭이 안 그려진다.
            const authPath = require.resolve(path.join(LS, 'services/admin_auth'));
            require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { requireAdminToken: (req, res, next) => (req.get('X-Admin-Token') === 'good' ? next() : res.status(401).json({ ok: false, error: '관리자 인증 필요' })) } };
            const Relay = require(path.join(LS, 'services/claude_relay'));
            tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'allight-'));
            const relay = Relay.createRelay({ file: path.join(tmp, 'state.json'), env: {}, fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }), push: async () => ({ sent: 0 }), setTick: () => null });
            Relay.forDefault = () => relay;
            app.use(require(path.join(LS, 'routes/claude_relay')));
            app.get('/', (q, r) => r.sendFile(path.join(CLIENT, 'index2.html')));
            app.use(require(path.join(LS, 'routes/admin_light')));
            app.use(express.static(CLIENT));
            app.get('/services/:f', (q, r) => (/^typhoon_(radius|message)\.js$/.test(q.params.f) ? r.sendFile(path.join(LS, 'services', q.params.f)) : r.status(404).end()));
            app.use('/api', (q, r) => r.status(404).json({ ok: false, error: '시험 서버 — 없는 주소' }));
            server = app.listen(0, '127.0.0.1'); await new Promise((res) => server.once('listening', res));
            base = 'http://127.0.0.1:' + server.address().port;
        }
        console.log('  (서버: ' + (real ? base + ' — 이미 떠 있는 서버' : '이 시험이 띄운 시험 서버') + ')');

        await check('서버가 /admin.html 을 보관 금지·검색 제외 머리말과 함께 내준다', async () => {
            const r = await fetch(base + '/admin.html?admin=claude');
            assert.strictEqual(r.status, 200);
            assert.ok(/no-store/.test(r.headers.get('cache-control') || ''), r.headers.get('cache-control'));
            assert.ok(/noindex/.test(r.headers.get('x-robots-tag') || ''));
            const t = await r.text();
            assert.ok(/<title>SEAGNAL 관리자 센터<\/title>/.test(t) && /js\/admin\/admin_light_entry\.js\?v=[0-9a-f]{8}"/.test(t), '시작 파일에 내용 해시 번호가 붙는다');
        });

        browser = await chromium.launch({ ...((process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE) ? { executablePath: process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE } : {}), args: ['--no-sandbox'] });

        /**
         * 화면 하나를 새로 연다(서로 저장소가 섞이지 않게 창마다 새 맥락).
         * @param {{login?:boolean}} o login:false 면 로그인 안 한 기기
         * @returns {Promise<{page:object, ctx:object, errs:string[], reqs:{all:number, script:number, api:number}, settle:Function}>}
         */
        async function open(o) {
            const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, timezoneId: 'Asia/Seoul', serviceWorkers: 'block' });
            const page = await ctx.newPage();
            const errs = [], reqs = { all: 0, script: 0, api: 0 }, pending = new Set();
            page.on('pageerror', (e) => errs.push('오류: ' + String(e.message).slice(0, 200)));
            // 잡혀서 경고로만 찍힌 「없는 함수」도 센다 — 관리자 파일은 오류를 잡아 console.warn 으로 넘기는 곳이 많다.
            page.on('console', (m) => { const t = m.text(); if (/is not defined|is not a function|Cannot read propert|Failed to resolve module/.test(t)) errs.push(m.type() + ': ' + t.slice(0, 200)); });
            page.on('dialog', (d) => { d.dismiss().catch(() => {}); });
            page.on('request', (q) => { pending.add(q); reqs.all++; if (q.resourceType() === 'script') reqs.script++; if (q.url().indexOf('/api/') > 0) reqs.api++; });
            const end = (q) => { pending.delete(q); };
            page.on('requestfinished', end); page.on('requestfailed', end);
            await page.route('**/*', (r) => (r.request().url().indexOf(base) === 0 ? r.continue() : r.abort()));   // 바깥 주소로는 나가지 않는다
            if (!o || o.login !== false) await page.addInitScript(([t]) => { try { localStorage.setItem('seagnal_admin_token', t); localStorage.setItem('seagnal_admin_mode', 'true'); } catch (e) { /* 저장소 없음 */ } }, [token]);
            /**
             * 화면이 가라앉기를 기다린다 — 오가는 요청이 없고 관리자 센터 글자가 0.3초 동안 그대로일 때.
             * 8초를 넘기면 그대로 넘어간다(끝없이 도는 「불러오는 중」에 시험이 멈추지 않게). 그때까지 안 끝난 요청은 다음부터 기다리지 않는다 —
             * 평소 앱이 뒤에서 오래 받는 자료(해구 예보 등) 하나 때문에 누를 때마다 8초씩 기다리지 않게.
             */
            const stuck = new WeakSet();
            const settle = async () => {
                let last = null, same = 0;
                for (let i = 0; i < 80; i++) {
                    await page.waitForTimeout(100);
                    const t = await page.evaluate(() => { const b = document.getElementById('unified-admin-body'); return b ? b.innerText : ''; });
                    const busy = [...pending].some((q) => !stuck.has(q));
                    if (!busy && t === last && !/데이터를 불러오는 중\.\.\./.test(t)) { if (++same >= 3) return; } else same = 0;
                    last = t;
                }
                for (const q of pending) stuck.add(q);
            };
            return { page, ctx, errs, reqs, settle };
        }
        /** 관리자 센터 본문의 글자(숫자는 # 로, 빈칸은 한 칸으로). @returns {Promise<string>} */
        const bodyText = (page) => page.evaluate(() => { const b = document.getElementById('unified-admin-body'); return (b ? b.innerText : '(관리자 센터 없음)').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim(); });
        /**
         * 지금 화면에서 「화면만 바꾸는 단추」를 찾는다 — 탭·작은 탭·거르기 알약·접힌 칸. 저장·발송·삭제 단추는 고르지 않는다.
         * 단추마다 이름표(key)를 만들어 window.__alSw 에 담아 둔다(다음 누르기가 그 이름표로 찾는다).
         * @returns {Promise<string[]>} 이름표들(화면 순서)
         */
        const listSwitches = (page) => page.evaluate(() => {
            const body = document.getElementById('unified-admin-body'), out = [], map = {}; let summaries = 0;
            if (!body) return out;
            body.querySelectorAll('button, summary, [onclick]').forEach((e) => {
                if (!e.getClientRects().length) return;
                const cls = typeof e.className === 'string' ? e.className : '', oc = e.getAttribute('onclick') || '', ds = e.dataset || {};
                const isSwitch = e.tagName === 'SUMMARY' || /(^|[\s_-])(tab|subtab|chip)([\s_-]|$)/i.test(cls) || /filter-btn/.test(cls) || /subtab/i.test(e.id || '')
                    || !!ds.aisub || !!ds.tySub || ds.crAct === 'sub' || (!!ds.view && !!e.closest('#nryaVswitch')) || /^(window\.)?_?switch\w*Tab\w*\(/.test(oc) || /^(window\.)?_filter\w*\(/.test(oc);
                if (!isSwitch || e.disabled) return;
                if (e.tagName === 'SUMMARY' && ++summaries > 2) return;   // 접힌 칸은 화면마다 처음 두 개만(자료가 차면 목록 줄마다 하나씩 있다)
                const key = (e.id ? '#' + e.id : e.tagName.toLowerCase() + (cls ? '.' + (cls.split(/\s+/).filter((c) => c && !/active|selected|^on$/.test(c))[0] || '') : '')
                    + '[' + Object.keys(ds).sort().map((k) => k + '=' + ds[k]).join(',') + ']' + oc.replace(/\s+/g, '').slice(0, 50))
                    + '「' + (e.innerText || '').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().slice(0, 24) + '」';
                if (!map[key]) { map[key] = e; out.push(key); }
            });
            window.__alSw = map;
            return out;
        });
        /** 이름표의 단추를 누른다. 지금 화면에 없으면 false. */
        const press = async (page, key) => { await listSwitches(page); return page.evaluate((k) => { const e = window.__alSw && window.__alSw[k]; if (!e || !e.isConnected) return false; e.click(); return true; }, key); };
        /**
         * 큰 탭을 전부 열고, 그 안에서 닿는 「화면만 바꾸는 단추」를 하나씩 전부 눌러 화면 글자를 모은다.
         * 단추 하나는 큰 탭마다 한 번만 누른다(처음 보인 화면에서). 누른 뒤 새로 보이는 단추가 있으면 이어서 누른다.
         * @returns {Promise<Object<string,string>>} '큰 탭' 또는 '큰 탭 > 단추 이름표' → 누른 직후의 본문 글자
         */
        async function walk(w) {
            const { page, settle } = w, states = {};
            const tabs = await page.$$eval('.admin-main-tab[data-tab]', (els) => els.map((e) => e.dataset.tab));
            states['(큰 탭 줄)'] = await page.evaluate(() => document.querySelector('.unified-admin-main-tabs').innerText.replace(/\s+/g, ' ').trim());
            for (const t of tabs) {
                const openMain = async () => { await page.evaluate((id) => window.switchUnifiedAdminTab(id), t); await settle(); };
                await openMain();
                states[t] = await bodyText(page);
                const seen = new Set();
                const rec = async (trail) => {   // trail: 이 화면까지 누른 단추들(단추가 사라졌을 때 큰 탭부터 다시 눌러 온다)
                    for (const k of await listSwitches(page)) {
                        if (seen.has(k)) continue;
                        seen.add(k);
                        let ok = await press(page, k);
                        if (!ok) { await openMain(); for (const p of trail) { await press(page, p); await settle(); } ok = await press(page, k); }
                        if (!ok) { states[t + ' > ' + k] = '(단추를 다시 찾지 못함)'; continue; }
                        await settle();
                        states[t + ' > ' + k] = await bodyText(page);
                        if (process.env.AL_DEBUG) console.log('     ' + (w === full ? '평소' : '가벼운') + ' ' + t + ' > ' + k);
                        await rec(trail.concat(k));
                    }
                };
                await rec([]);
            }
            return states;
        }

        // ── 두 화면을 열고 걷는다
        const full = await open(), lite = await open();
        let fullStates = {}, liteStates = {};
        await check('평소 앱(/?tab=admin)과 가벼운 입구(/admin.html) 둘 다 관리자 센터가 뜬다 — 가벼운 입구는 특보 화면·지도 없이', async () => {
            let t0 = Date.now();
            await full.page.goto(base + '/?tab=admin');
            await full.page.waitForSelector('#unified-admin-modal', { timeout: 60000 });
            const msFull = Date.now() - t0; t0 = Date.now();
            await lite.page.goto(base + '/admin.html');
            await lite.page.waitForSelector('#unified-admin-modal', { timeout: 30000 });
            const msLite = Date.now() - t0;
            await full.settle(); await lite.settle();
            console.log('   관리자 센터가 뜨기까지(이 컴퓨터의 시험 서버 — 참고용): 평소 앱 ' + msFull + 'ms · 가벼운 입구 ' + msLite + 'ms');
            assert.strictEqual(await lite.page.evaluate(() => typeof window.ol + '/' + typeof window.switchMainTab + '/' + !!document.getElementById('ocean-map-section')), 'undefined/undefined/false', '지도·탭 화면이 실리지 않았다');
            assert.strictEqual(await full.page.evaluate(() => typeof window.ol), 'object', '평소 앱에는 지도가 있다(견줄 대상이 진짜 평소 앱이다)');
            assert.strictEqual(await lite.page.evaluate(() => !!document.getElementById('admin-light-base') && !document.getElementById('admin-light-warn')), true, '바탕 화면이 있고 붉은 경고 줄은 없다');
            assert.strictEqual(await full.page.evaluate(() => !!document.getElementById('admin-light-base') || typeof window.__ADMIN_LIGHT__ !== 'undefined'), false, '평소 앱에는 가벼운 입구의 것이 없다');
            console.log('   평소 앱: 스크립트 ' + full.reqs.script + '개 · 요청 ' + full.reqs.all + '개(그중 /api ' + full.reqs.api + ')  |  가벼운 입구: 스크립트 ' + lite.reqs.script + '개 · 요청 ' + lite.reqs.all + '개(그중 /api ' + lite.reqs.api + ')');
            assert.ok(lite.reqs.script < full.reqs.script / 2, '스크립트가 절반 아래다');
        });
        // ── 화면 열쇠(탭 걷기보다 먼저 — 평소 앱은 한 번 연 탭의 작은 탭을 기억하므로, 아무 탭도 안 건드린 상태에서 견준다)
        /**
         * 그 주소로 관리자 센터를 열어 가라앉은 뒤의 모습. 가벼운 입구는 그 주소를 새로 연다. 평소 앱은 다시 불러오지 않고 알림을 누른 것처럼 연다(push_open.js open).
         * @returns {Promise<{main:string, text:string, on:string}>}
         */
        const landing = async (w, url) => {
            if (w === full) { await w.page.evaluate((u) => { const m = document.getElementById('unified-admin-modal'); if (m) m.remove(); window.SeagnalPushOpen.open(u); }, url); }
            else await w.page.goto(base + url);
            await w.page.waitForSelector('#unified-admin-modal', { timeout: 30000 });
            await w.page.waitForTimeout(900); await w.settle();   // 단추를 대신 누르는 데 0.2초씩 든다(push_open.js STEP_MS)
            return w.page.evaluate(() => ({ main: (document.querySelector('.admin-main-tab.active') || { dataset: {} }).dataset.tab || '',
                on: [...document.querySelectorAll('#unified-admin-body .active, #unified-admin-body [aria-selected="true"]')].map((e) => (e.id || e.dataset.tab || e.dataset.aisub || e.dataset.sub || '') ).filter(Boolean).join(','),
                text: document.getElementById('unified-admin-body').innerText.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim() }));
        };
        // 2026-12-16 큰 탭 열쇠를 더했다(api·notice·promo·survey·block·version·locstatus — 관리자 앱 관리 탭 메뉴가 큰 탭마다 바로 연다)
        const KEYS = [['claude', 'claude'], ['ai.briefing', 'ai'], ['report.chat', 'report'], ['report.comment', 'report'], ['alert.error-list', 'alert'], ['maintenance.log', 'maintenance'], ['storage', 'storage'],
            ['api', 'api'], ['notice', 'notice'], ['promo', 'promo'], ['survey', 'survey'], ['block', 'block'], ['version', 'version'], ['locstatus', 'locstatus']];
        for (const [key, main] of KEYS) {
            await check('화면 열쇠 ?admin=' + key + ' → 「' + main + '」 탭의 그 화면이 뜬다(평소 앱의 /?tab=admin&admin=' + key + ' 와 같은 화면)', async () => {
                const y = await landing(lite, '/admin.html?admin=' + key), x = await landing(full, '/?tab=admin&admin=' + key);
                assert.strictEqual(y.main, main);
                assert.deepStrictEqual(y, x);
            });
        }
        await check('★&bare=1(관리자 앱 안에 띄울 때): 겉 머리글·큰 탭 줄이 안 보이고 테두리 없이 화면 가득 · 안쪽 화면은 bare 없을 때와 같다', async () => {
            const plain = await landing(lite, '/admin.html?admin=maintenance.log');
            const y = await landing(lite, '/admin.html?admin=maintenance.log&bare=1');
            assert.deepStrictEqual(y, plain);
            const look = await lite.page.evaluate(() => {
                const m = document.getElementById('unified-admin-modal'), w = m.querySelector('.unified-admin-wrapper'), cs = (e) => getComputedStyle(e);
                return { head: cs(m.querySelector('.unified-admin-header')).display, tabs: cs(m.querySelector('.unified-admin-main-tabs')).display,
                    radius: cs(w).borderTopLeftRadius, full: Math.abs(w.getBoundingClientRect().width - innerWidth) < 1 && Math.abs(w.getBoundingClientRect().height - innerHeight) < 1, cls: document.documentElement.classList.contains('admin-bare') };
            });
            assert.deepStrictEqual(look, { head: 'none', tabs: 'none', radius: '0px', full: true, cls: true });
            await landing(lite, '/admin.html?admin=maintenance.log');   // bare 없이 다시 열면 겉 창이 그대로다(모양을 기억하지 않는다)
            assert.strictEqual(await lite.page.evaluate(() => getComputedStyle(document.querySelector('.unified-admin-header')).display !== 'none' && !document.documentElement.classList.contains('admin-bare')), true);
        });
        await check('모르는 화면 열쇠는 첫 화면(특보 관리)을 연다 · 열쇠가 없어도 같다', async () => {
            assert.strictEqual((await landing(lite, '/admin.html?admin=nope.nope')).main, 'alert');
            assert.strictEqual((await landing(lite, '/admin.html?admin=constructor')).main, 'alert');
            assert.strictEqual((await landing(lite, '/admin.html')).main, 'alert');
        });
        await check('두 화면을 새로 연다(화면 열쇠로 여러 탭을 건드렸으니, 탭 걷기는 처음 상태에서 한다)', async () => {
            await full.page.goto(base + '/?tab=admin'); await full.page.waitForSelector('#unified-admin-modal', { timeout: 60000 });
            await lite.page.goto(base + '/admin.html'); await lite.page.waitForSelector('#unified-admin-modal', { timeout: 30000 });
            await full.settle(); await lite.settle();
        });
        await check('큰 탭과 닿는 작은 탭을 전부 눌러 본 글자가 두 화면에서 같다(숫자는 빼고)', async () => {
            [fullStates, liteStates] = await Promise.all([walk(full), walk(lite)]);
            if (process.env.AL_OUT) { fs.mkdirSync(process.env.AL_OUT, { recursive: true }); fs.writeFileSync(path.join(process.env.AL_OUT, 'full.json'), JSON.stringify(fullStates, null, 1)); fs.writeFileSync(path.join(process.env.AL_OUT, 'light.json'), JSON.stringify(liteStates, null, 1)); }
            const a = Object.keys(fullStates), b = Object.keys(liteStates);
            const mains = a.filter((k) => k.indexOf(' > ') < 0 && k !== '(큰 탭 줄)');
            console.log('   큰 탭 ' + mains.length + '개 · 그 안에서 누른 단추(작은 탭·거르기·접힌 칸) ' + (a.length - mains.length - 1) + '개 — 평소 앱. 가벼운 입구는 큰 탭 ' + b.filter((k) => k.indexOf(' > ') < 0 && k !== '(큰 탭 줄)').length + '개 · 단추 ' + b.filter((k) => k.indexOf(' > ') > 0).length + '개');
            const diff = [];
            for (const k of new Set(a.concat(b))) {
                if (!(k in fullStates)) { diff.push('가벼운 입구에만 있는 칸: ' + k); continue; }
                if (!(k in liteStates)) { diff.push('가벼운 입구에 없는 칸: ' + k); continue; }
                const x = fullStates[k], y = liteStates[k];
                if (x === y) continue;
                let i = 0; while (i < x.length && x[i] === y[i]) i++;
                diff.push(k + '\n      평소 앱   : …' + x.slice(Math.max(0, i - 30), i + 60) + '\n      가벼운 입구: …' + y.slice(Math.max(0, i - 30), i + 60));
            }
            assert.ok(mains.length >= 15, '큰 탭을 다 돌았다(' + mains.join(',') + ')');
            assert.ok(mains.indexOf('claude') >= 0, '「클로드」 탭을 봤다');
            assert.ok(a.length - mains.length - 1 >= 40, '작은 탭을 눌렀다(' + (a.length - mains.length - 1) + '개)');
            assert.ok(!a.some((k) => /다시 찾지 못함/.test(fullStates[k])) && !b.some((k) => /다시 찾지 못함/.test(liteStates[k])), '누르지 못한 단추가 있다: ' + a.concat(b).filter((k) => /다시 찾지 못함/.test(fullStates[k] || liteStates[k])).slice(0, 5).join(' / '));
            assert.deepStrictEqual(diff.slice(0, 8), [], '다른 칸 ' + diff.length + '개');
        });
        if (!real) await check('받아 둔 특보가 두 화면 모두 「실시간 특보 알림 관리 → 발효」에 보인다(가벼운 입구도 특보를 받는다)', async () => {
            const k = Object.keys(fullStates).find((s) => /^alert > /.test(s) && /「발효」$/.test(s));
            assert.ok(k, '발효 칸을 찾았다');
            assert.ok(/부산앞바다/.test(fullStates[k]), '평소 앱: ' + fullStates[k].slice(0, 200));
            assert.ok(/부산앞바다/.test(liteStates[k] || ''), '가벼운 입구: ' + String(liteStates[k]).slice(0, 200));
        });
        await check('AI 탭의 「위치(GPS) 권한」 줄이 두 화면에서 같다(앱 기능 연결 파일이 읽혔다)', async () => {
            const g = (s) => (/권한 관리 위치\(GPS\).{0,40}/.exec(s || '') || [''])[0];
            const k = Object.keys(fullStates).find((x) => /^ai > .*「AI 사용량」$/.test(x));   // AI 탭은 마지막에 본 작은 탭을 기억한다 — 「AI 사용량」을 누른 화면에서 본다
            assert.ok(k && g(fullStates[k]).length > 10, '평소 앱에 그 줄이 있다: ' + String(fullStates[k]).slice(0, 200));
            assert.strictEqual(g(liteStates[k]), g(fullStates[k]));
            assert.strictEqual(await lite.page.evaluate(() => typeof window.showCustomPopup), await full.page.evaluate(() => typeof window.showCustomPopup), 'capacitor-plugins.js 가 만든 함수');
        });
        await check('가벼운 입구에 화면 오류가 없다(잡혀서 경고로만 찍힌 「없는 함수」 포함) — 평소 앱에 없는 오류가 하나도 없어야 한다', async () => {
            const extra = [...new Set(lite.errs)].filter((e) => full.errs.indexOf(e) < 0);
            assert.deepStrictEqual(extra, []);
            assert.deepStrictEqual(lite.errs.filter((e) => /^오류: /.test(e)), [], '스크립트 오류');
        });
        await check('게시판 관리 → 게시글 관리 → [글쓰기]를 누르면 두 화면 모두 편집기 창이 열린다(저장은 누르지 않는다)', async () => {
            const steps = async (w) => {
                await w.page.evaluate(() => window.switchUnifiedAdminTab('promo')); await w.settle();
                await w.page.click('#unified-admin-body button[data-subtab="post-mgmt"]'); await w.settle();
                const rows = await w.page.evaluate(() => document.getElementById('unified-admin-body').innerText.indexOf('가벼운 입구 시험 글') >= 0);
                await w.page.click('#unified-admin-body button[onclick^="openPromoEditor("]');
                await w.page.waitForSelector('#promo-editor-modal:not(.hidden) .ql-editor', { timeout: 9000 });
                const r = await w.page.evaluate(() => { const m = document.getElementById('promo-editor-modal'); return { text: m.innerText.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim(), tools: m.querySelectorAll('.ql-toolbar button, .ql-toolbar .ql-picker').length, cats: [...m.querySelectorAll('#promo-editor-category option')].map((o) => o.value).join(',') }; });
                await w.page.evaluate(() => window.closePromoEditor());
                return Object.assign(r, { rows });
            };
            const x = await steps(full), y = await steps(lite);
            if (!real) assert.ok(x.rows && y.rows, '게시글 목록에 시험 글이 보인다');
            assert.ok(x.tools >= 10, '편집기 도구 ' + x.tools + '개');
            assert.deepStrictEqual(y, x);
        });

        await check('위치 기반 탭의 지도 창 — 가벼운 입구에는 지도 라이브러리가 없지만 창을 열 때 받아 와서 그린다(평소 앱은 그대로)', async () => {
            const openMap = async (w) => {
                const had = await w.page.evaluate(() => typeof window.ol);
                await w.page.evaluate(() => window.openLocationMapPopup(35.1, 129.04, '시험 위치'));
                await w.page.waitForSelector('#locstat-map-overlay #locstat-map .ol-viewport', { timeout: 20000 });
                const text = await w.page.evaluate(() => document.getElementById('locstat-map-overlay').innerText.replace(/\s+/g, ' ').trim());
                await w.page.evaluate(() => window.closeLocationMapPopup());
                return { had, text, gone: await w.page.evaluate(() => !document.getElementById('locstat-map-overlay')) };
            };
            const x = await openMap(full), y = await openMap(lite);
            assert.strictEqual(x.had, 'object'); assert.strictEqual(y.had, 'undefined', '가벼운 입구는 처음에 지도 라이브러리를 싣지 않는다');
            assert.ok(/시험 위치/.test(y.text) && /35\.100000, 129\.040000/.test(y.text), y.text);
            assert.deepStrictEqual({ text: y.text, gone: y.gone }, { text: x.text, gone: x.gone });
        });

        await check('관리자 센터를 닫으면 빈 화면이 아니라 바탕 화면이 보이고, [관리자 센터 열기]로 다시 열린다', async () => {
            await lite.page.click('#unified-admin-modal .unified-admin-close');
            assert.strictEqual(await lite.page.evaluate(() => !!document.getElementById('unified-admin-modal')), false);
            assert.ok(/SEAGNAL 관리자 센터/.test(await lite.page.evaluate(() => document.getElementById('admin-light-base').innerText)));
            await lite.page.click('#admin-light-base [data-al="open"]');
            await lite.page.waitForSelector('#unified-admin-modal', { timeout: 9000 });
            assert.strictEqual(await lite.page.evaluate(() => document.querySelector('.admin-main-tab.active').dataset.tab), 'alert');
        });
        await check('관리자 모드 표시가 없는 기기라도 로그인 토큰이 있으면 열린다(가벼운 입구는 관리자 센터만 여는 주소다)', async () => {
            await lite.page.evaluate(() => localStorage.removeItem('seagnal_admin_mode'));
            const w = await open(); await w.page.addInitScript(() => { try { localStorage.removeItem('seagnal_admin_mode'); } catch (e) { /* 저장소 없음 */ } });
            assert.strictEqual((await landing(w, '/admin.html?admin=claude')).main, 'claude');
            await w.ctx.close();
        });
        // 가벼운 입구가 열려 있는 동안 다른 알림을 누르면 서비스 워커가 이 화면에 「그 주소를 열어라」고 맡긴다(sw.js askPageToOpen → push_open.js open).
        //   여기서는 그 함수를 직접 부른다(서비스 워커·실제 알림은 안 쓴다).
        await check('가벼운 입구가 열린 채 다른 알림 주소가 오면 — 관리자 센터 알림은 이 화면에서 열고, 그 밖(특보 탭·관리자와 대화)은 평소 앱으로 간다', async () => {
            const w = await open(); await landing(w, '/admin.html');
            const openUrl = (u) => w.page.evaluate((x) => window.SeagnalPushOpen.open(x), u).catch(() => true);   // 이동이 시작되면 evaluate 가 끊길 수 있다
            assert.strictEqual(await openUrl('/?tab=admin&admin=storage'), true);
            await w.page.waitForFunction(() => (document.querySelector('.admin-main-tab.active') || { dataset: {} }).dataset.tab === 'storage', null, { timeout: 15000 });
            assert.strictEqual(await w.page.evaluate(() => !!window.__ADMIN_LIGHT__ && location.pathname), '/admin.html', '관리자 센터 알림인데 화면을 떠났다');
            assert.strictEqual(await openUrl('/'), true);                                                          // 주소에 표시가 없으면 그대로 둔다
            await w.page.waitForTimeout(400);
            assert.strictEqual(await w.page.evaluate(() => !!window.__ADMIN_LIGHT__ && !!document.getElementById('unified-admin-modal')), true, '표시 없는 주소인데 화면이 바뀌었다');
            for (const u of ['/?tab=weather-alert-section&popup=true', '/?popup=admin_chat']) {
                if (await w.page.evaluate(() => !window.__ADMIN_LIGHT__)) await landing(w, '/admin.html');
                await openUrl(u);
                await w.page.waitForFunction(() => !window.__ADMIN_LIGHT__ && location.pathname === '/' && !!document.getElementById('weather-alert-section'), null, { timeout: 30000 })
                    .catch(() => { throw new Error(u + ' — 평소 앱으로 가지 않았다(가벼운 입구에 그대로 남았다)'); });
            }
            await w.ctx.close();
        });
        if (!real) await check('로그인 안 한 기기 — 비밀번호 창이 먼저 뜨고 관리자 센터는 안 열린다. 로그인하면 주소의 화면까지 열린다', async () => {
            const w = await open({ login: false });
            await w.page.goto(base + '/admin.html?admin=report.comment');
            await w.page.waitForSelector('#unified-admin-login-modal', { timeout: 30000 });
            assert.strictEqual(await w.page.evaluate(() => !!document.getElementById('unified-admin-modal')), false);
            await w.page.fill('#unified-admin-password', '틀린 비밀번호');
            await w.page.click('#unified-admin-login-modal button[onclick^="verifyUnifiedAdminPassword"]');
            await w.page.waitForTimeout(500);
            assert.strictEqual(await w.page.evaluate(() => !!document.getElementById('unified-admin-modal')), false, '틀리면 안 열린다');
            await w.page.fill('#unified-admin-password', PW);
            await w.page.click('#unified-admin-login-modal button[onclick^="verifyUnifiedAdminPassword"]');
            await w.page.waitForSelector('#unified-admin-modal', { timeout: 9000 });
            await w.page.waitForFunction(() => { const b = document.getElementById('report-subtab-comment'); return !!b && b.classList.contains('active'); }, null, { timeout: 9000 });
            assert.strictEqual(await w.page.evaluate(() => document.querySelector('.admin-main-tab.active').dataset.tab), 'report');
            // [취소]를 눌러도 빈 화면이 아니다
            const c = await open({ login: false });
            await c.page.goto(base + '/admin.html');
            await c.page.waitForSelector('#unified-admin-login-modal', { timeout: 30000 });
            await c.page.click('#unified-admin-login-modal button:not([onclick^="verifyUnifiedAdminPassword"])');
            assert.strictEqual(await c.page.evaluate(() => !document.getElementById('unified-admin-login-modal') && !!document.querySelector('#admin-light-base [data-al="open"]')), true);
            assert.deepStrictEqual(w.errs.concat(c.errs), []);
            await w.ctx.close(); await c.ctx.close();
        });
        if (!real) await check('시험하는 동안 화면이 서버에 쓴 것이 없다(저장·발송·삭제 단추를 누르지 않았다) — 평소 앱의 통계 알림만 빼고', async () => {
            const uniq = [...new Set(posted)];
            console.log('   서버가 받은 쓰기 요청(종류별): ' + (uniq.join(' · ') || '없음'));
            assert.deepStrictEqual(uniq.filter((x) => !/^POST \/api\/(app-event|visit|usage) ← \/$/.test(x)), []);
        });
    } catch (e) { console.error('❌ 3부 준비 실패:', e && e.stack); fail++; }
    finally { if (browser) await browser.close(); if (server) server.close(); if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); }

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
