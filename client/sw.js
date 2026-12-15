/**
 * ============================================================================
 * 파일명: sw.js (Service Worker)
 * 역할 : 푸시 알림 수신 + 정적 자원 캐시 (C안 단위 3-A 적용)
 * ============================================================================
 *
 * [핵심 기능 두 가지]
 *
 * 1) 푸시 알림 수신 및 클릭 처리 (기존 기능 — 보존)
 *    - 서버에서 보낸 푸시 알림을 받아 표시
 *    - 알림 클릭 시: 열린 창이 있으면 그 창에 화면 열기를 맡기고(js/push/push_open.js, 다시 불러오지 않음), 없으면 그 주소로 새로 연다
 *
 * 2) 정적 자원 캐시 (신규 — 앱 시작 속도 개선)
 *    - 우리 서버의 정적 파일(JS/CSS/이미지/글꼴 등)을 휴대폰에 캐시
 *    - 두 번째 실행부터 캐시에서 즉시 응답 → 시작 속도 0.5~2초 단축
 *    - "Stale-While-Revalidate" 전략: 캐시 즉시 제공 + 백그라운드 갱신
 *
 * [캐시 안 하는 것 — 블랙리스트 방식]
 *   /api/*         → 모든 API 호출 (148개)
 *   /data/*        → JSON 데이터 직접 서빙
 *   /uploads/*     → 사용자 업로드 (게시판 첨부 등)
 *   /tide_data/*   → 조석 과거치 데이터 (용량 큼, 사용자 결정으로 캐시 제외)
 *   /              → HTML (점검 상태가 매 응답마다 박혀 있어 캐시 불가)
 *   /index.html, /index2.html → HTML
 *   /app_version.json, /version.json → 관리자가 갱신하는 동적 파일
 *   /access_control_zones.json, /fishing_ban_zones.json, /hazard_rocks.json,
 *   /seaway_zones.json, /vts_zones.json → 해양안전 폴리곤 레이어 데이터(수시 갱신)
 *
 * 이 패턴들을 제외한 모든 GET 요청은 자동으로 캐시됨.
 * 새 API 가 /api/ 패턴을 따르면 자동으로 캐시 제외 → 누락 위험 낮음.
 *
 * [캐시 버전 관리 — 2026-12-05 「바뀐 파일만 다시 받기」로 바뀜]
 *   사용자 원문: 「갑자기 처음 앱을 시작할 때 로딩에 관한 속도가 느려졌는데」 · 「바뀐 파일만 받도록 검토해줘」
 *   종전: 배포마다 CACHE_VERSION 이 바뀌면 activate 에서 캐시를 **통째로** 지웠다 → 배포가 잦은 날은
 *         배포 뒤 실행마다 약 4MB 를 처음부터 다시 받았다(2026-12-05 하루 5번 배포, 운영 실측 4.19MB).
 *   지금: 빌드 때 파일별 내용 해시 목록(/sw_manifest.json — scripts/build_sw_manifest.js)을 만들고,
 *         새 SW 가 **install 단계에서** 그 목록을 받아, 캐시에 든 항목마다 본문의 해시를 직접 뽑아 견준다.
 *         **해시가 목록과 다른 항목만** 지운다. 캐시 이름은 고정(CACHE_NAME).
 *   왜 install 인가: install 동안은 옛 SW 가 화면을 계속 받쳐 주므로 목록을 기다려도 화면이 멈추지 않는다.
 *         (activate 에서 받으면 그동안 새로 여는 화면의 모든 요청이 멈춘다 — 전파가 약한 바다에서 최대 수 초.
 *          2026-12-05 독립 검토가 재현: 목록 응답 4초 지연 → 새 탭 열기 3.5초 멈춤.)
 *   왜 본문 해시인가: 「지난 배포의 목록」과 견주면 캐시가 그 목록과 같다고 믿어야 하는데, 배포를 건너뛰거나
 *         되돌린 배포가 끼면 그 믿음이 깨진다(같은 검토의 지적). 캐시에 실제로 든 내용을 재면 믿을 것이 없다.
 *   안전장치: 목록을 못 받았거나(MANIFEST_TIMEOUT_MS 포함) · 목록의 버전이 이 sw.js 와 다르면 **종전처럼 전부 지운다**.
 *   CACHE_VERSION 은 그대로 배포마다 바뀐다 — sw.js 바이트가 달라져야 브라우저가 새 SW 를 깐다.
 *
 * [확인된 파일은 서버에 다시 묻지 않는다 — 2026-12-14]
 *   사용자 원문: 「좋아 모두 진행하자. 단 진행하고나서 다시한번 다양한 측면의 에이전트를 작동시켜서 검토할 수 있도록 해.
 *               특히, 특보정보 등 사용자에게 최신성이 중요한 정보는 늦으면 안돼.」
 *   종전: 캐시에 있어도 파일마다 서버에 「바뀌었나」를 다시 물었다(Stale-While-Revalidate). 앱을 한 번 열 때 그 물음이
 *         약 215건이고(2026-12-14 운영 앱을 헤드리스 브라우저로 한 번 열어 잰 값 — 저장소에 기록은 없다),
 *         2026-12-14 13시 특보 푸시 뒤 수백 명이 한꺼번에 열자 서버가 느려졌다.
 *   지금: 캐시의 파일이 「이 배포의 해시 목록과 내용이 같다」고 확인되면 **확인 표식**을 달고, 표식이 있는 파일은
 *         캐시에서 바로 준다. 파일마다 묻는 대신 **화면을 열 때 한 번만** 서버에 「지금 배포가 이 SW 와 같은가」를 묻는다
 *         (askDeploy — 해시 목록 주소 하나, 안 바뀌었으면 본문 없는 304). 같으면 더 묻지 않는다. 다르거나 답을 못 받으면
 *         그 파일들을 **종전처럼 뒤에서 새로 받아 둔다**. 표식이 없는 파일은 종전 그대로 다시 묻는다.
 *   · 표식은 배포마다 따로다(OK_CACHE 이름에 CACHE_VERSION 이 들어간다) → 새 배포의 SW 는 옛 표식을 믿지 않는다.
 *   · 표식을 다는 때는 둘뿐이다: ① install 에서 본문 해시가 새 목록과 같아 남긴 항목(dropChangedEntries)
 *     ② 서버에서 새로 받아 캐시에 넣은 본문의 해시가 목록과 같을 때(markIfSame). 다르면 표식을 뗀다.
 *   · 표식은 코드·모양·글꼴·그림(TRUST_EXT)에만 단다. 없으면: 서버가 실행 중에 고치는 자료 파일(json 등)이 블랙리스트에서
 *     빠졌을 때, 다음 배포까지 옛 내용이 남는다(종전엔 한 번 열면 고쳐졌다).
 *   · 새 배포를 알아채는 길은 둘이다. ① 위의 「한 번 묻기」 — 배포가 달라졌으면 그 자리에서 종전 방식으로 돌아가므로,
 *     「새 화면 코드가 보이는 때」는 종전과 같다(배포 뒤 첫 실행은 종전에도 캐시의 옛 파일을 먼저 보여 주고 뒤에서 새로 받았다).
 *     ② 브라우저가 sw.js 를 확인해 새 SW 를 깔면 install 이 바뀐 파일을 지운다(종전과 같다).
 *     ①이 없으면: 브라우저의 sw.js 확인은 화면을 연 지 1.5~2초 뒤에야 나가서, 그 전에 닫는 짧은 사용이 이어지면 새 코드가
 *     종전보다 늦게(또는 계속 안) 보인다 — 2026-12-14 독립 검토가 실제 브라우저로 재현했다(종전 2번째 실행 · ①없이 5번 열어도 옛 코드).
 *   · 「한 번 묻기」의 답은 1분만 믿는다(ASK_AGAIN_MS). 없으면: 앱을 켜 둔 사이 배포가 있었을 때, 그 뒤 처음 쓰는 화면의 파일을
 *     뒤에서 새로 받아 두지 않는다(종전엔 받아 뒀다).
 *   · 특보 등 자료는 전부 /api/ 로 온다 — 블랙리스트라 이 SW 가 손대지 않는다. 이 변경과 무관하다.
 *   [이럴 때는]
 *     목록을 못 받았다(전파 약함·404·버전 다름) → 표식을 달 수 없다 → 전부 종전 방식(다시 묻기). SW 가 다시 깨어날 때마다 목록을 한 번 더 받아 본다.
 *     캐시에 옛 내용이 끼어들었다(옛 SW 가 넣었거나 서버가 목록과 다른 것을 줬다) → 그 주소엔 표식이 없거나 떼어진다 → 다시 묻기로 고쳐진다.
 *     브라우저가 저장분을 통째로 비웠다 → 표식도 목록도 없다 → 서버에서 받으며 다시 표식을 단다.
 *     이 SW 에 잘못이 있다 → 다음 배포의 sw.js 가 대신 깔린다(브라우저가 sw.js 는 SW 를 거치지 않고 받는다) → install 이 내용으로 다시 견준다.
 *
 * [연계]
 *   - index2.html: navigator.serviceWorker.register('/sw.js') 호출 필요 (단위 3-C)
 *   - 해시 목록: local_server/scripts/build_sw_manifest.js (Dockerfile 이 bump_cache_version.js 다음에 돌린다)
 *   - 시험: local_server/scripts/test_sw_cache_keep.js (실제 브라우저)
 *   - 푸시 발송: routes/push.js + push_sender.js
 *
 * [초보자를 위한 안내]
 * "서비스 워커(Service Worker)" 는 웹 페이지와 네트워크 사이에 위치하는
 * 작은 프록시 같은 프로그램입니다. 페이지가 만든 요청을 가로채서:
 *  - 캐시에서 응답할지
 *  - 네트워크에 전달할지
 *  - 또는 둘 다 할지
 * 직접 결정할 수 있습니다. 사용자가 앱을 끄거나 와이파이를 꺼도 백그라운드
 * 에서 푸시 알림을 받을 수 있는 것도 이 덕분입니다.
 * ============================================================================
 */

// ============================================================================
// 캐시 버전 — 배포마다 갱신 (단위 3-B 스크립트가 자동 bump)
// ============================================================================
//
// 이 값이 바뀌면(=배포) 브라우저가 새 SW 를 깐다. install 이 해시 목록을 견줘
// **바뀐 파일만** 캐시에서 지운다(위 [캐시 버전 관리]).
//
// 형식: 'YYYYMMDD-HHMMSS' (UTC) 또는 git short hash 또는 임의 문자열.
// 단위 3-B 의 빌드 스크립트가 빌드 시점의 타임스탬프로 자동 치환합니다.
const CACHE_VERSION = '__CACHE_VERSION__';
// 캐시 이름은 배포와 무관하게 고정 — 배포를 넘어 남아야 바뀐 것만 다시 받는다.
// (종전 이름 `seagnal-<버전>` 캐시는 activate 가 지운다. 'v1' 은 캐시 구조 자체를 바꿀 때만 올린다.)
const CACHE_NAME = 'seagnal-static-v1';
// 빌드가 만든 파일별 내용 해시 목록: { version, files: { '/경로': 'sha1 앞 16자' } }
const MANIFEST_URL = '/sw_manifest.json';
// 목록을 이 시간 안에 못 받으면 못 받은 것으로 본다(ms).
//   없으면: 응답 없는 연결 하나에 install 이 끝나지 않아 새 SW 가 영영 안 깔린다(화면은 안 멈춘다 — 옛 SW 가 받친다).
const MANIFEST_TIMEOUT_MS = 10000;
// 캐시 항목의 본문을 한 번에 몇 개씩 읽어 해시할지.
//   없으면(전부 한꺼번에): 수 MB 짜리 본문 수백 개가 동시에 메모리에 올라온다.
const HASH_POOL = 4;
// 확인 표식 창고 — 「이 주소의 캐시 내용은 이 배포의 목록과 같다」는 표식(빈 응답)과 받아 둔 목록을 둔다.
//   이름에 버전이 들어가 배포마다 새로 시작한다(옛 배포의 표식은 activate 가 지운다).
const OK_CACHE = 'seagnal-ok-' + CACHE_VERSION;
// 표식을 달 수 있는 파일 종류(코드·모양·글꼴·그림). 없으면: 위 머리말 [확인된 파일은…] 의 TRUST_EXT 줄.
const TRUST_EXT = /\.(js|css|woff2?|ttf|otf|png|jpe?g|webp|svg|gif|ico)$/i;
// 「지금 배포가 이 SW 와 같은가」의 답을 믿는 시간(ms). 화면을 새로 열면 이와 상관없이 다시 묻는다. 없으면: 머리말의 ASK_AGAIN_MS 줄.
const ASK_AGAIN_MS = 60000;

// ============================================================================
// 캐시 금지 패턴 (블랙리스트) — 결정 사항 6 줄 규칙
// ============================================================================

// 경로 접두사 패턴 (정규식) — startsWith 동등
// 한 줄 추가하면 새 동적 API 도 자동 차단됨.
const BLACKLIST_PREFIXES = [
    '/api/',         // 모든 API (148개 + 미래 추가될 것)
    '/data/',        // JSON 데이터 직접 서빙
    '/uploads/',     // 사용자 업로드 (게시판 첨부, 제보 첨부)
    '/tide_data/',   // 조석 과거치 (용량 크고 사용자 결정으로 제외)
];

// 정확히 일치하는 경로 (HTML 및 관리자 갱신 JSON)
const BLACKLIST_EXACT = new Set([
    '/',
    '/index2.html',
    '/admin.html',         // 관리자 센터 가벼운 입구 — 서버가 요청마다 index2.html 에서 만들어 준다(routes/admin_light.js). 보관하면 옛 스크립트 줄을 부른다
    '/app_version.json',
    '/version.json',
    '/sw_manifest.json',   // 해시 목록 — 늘 서버 것을 본다
    // 해양안전 폴리곤 레이어 데이터 — 수시로 수정·재배포되는 정적 GeoJSON.
    // 캐시 대상이면 수정해도 사용자 기기에 옛 데이터가 남아 반영이 안 된 것처럼
    // 보인다(실제 사례: 관제구역 수정 후에도 옛 34개 데이터가 계속 보임).
    '/access_control_zones.json',
    '/fishing_ban_zones.json',
    '/hazard_rocks.json',
    '/shore_rocks.json',
    '/seaway_zones.json',
    '/vts_zones.json',
]);

/**
 * 주어진 URL 이 캐시 금지 대상인지 판정.
 * @param {URL} url
 * @returns {boolean} true = 캐시 안 함 (네트워크 직통)
 */
function isBlacklisted(url) {
    if (BLACKLIST_EXACT.has(url.pathname)) return true;
    for (const prefix of BLACKLIST_PREFIXES) {
        if (url.pathname.startsWith(prefix)) return true;
    }
    return false;
}

// ============================================================================
// install — 서비스워커 설치
// ============================================================================
self.addEventListener('install', (event) => {
    // skipWaiting: 새 SW 가 즉시 활성화되도록 (옛 SW 의 종료를 기다리지 않음)
    // → 배포 후 사용자 새로고침 시 새 캐시 정책 즉시 적용
    self.skipWaiting();
    // 이번 배포에서 바뀐 파일만 캐시에서 지운다(못 견주면 전부). install 동안은 옛 SW 가 화면을 받치므로 기다려도 화면이 안 멈춘다.
    // 정리가 실패해도 설치는 막지 않는다 — 대신 전부 지워 본다(종전 동작). 그것마저 실패하면 SWR 이 다음 실행에 새로 받는다.
    event.waitUntil(dropChangedEntries().catch(() => caches.delete(CACHE_NAME).catch(() => undefined)));
});

// ============================================================================
// activate — 서비스워커 활성화
// ============================================================================
self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            // 1) 다른 이름의 캐시 삭제 — 종전 방식(`seagnal-<버전>`)이 남긴 것
            //    (바뀐 파일 골라 지우기는 install 에서 이미 끝났다 — 여기서는 네트워크를 기다리지 않는다)
            const keys = await caches.keys();
            await Promise.all(
                keys
                    .filter(k => k !== CACHE_NAME && k !== OK_CACHE)   // 옛 배포의 확인 표식 창고(seagnal-ok-<옛 버전>)도 여기서 지워진다
                    .map(k => caches.delete(k))
            );

            // 2) 즉시 모든 클라이언트(탭) 제어 시작
            //    기본은 다음 페이지 로드부터 제어. claim() 으로 현재 탭도 즉시 제어.
            await self.clients.claim();
        })()
    );
});

/**
 * 서버의 해시 목록을 받는다. 못 받았거나 · 꼴이 다르거나 · 이 sw.js 와 버전이 다르면 null.
 * 예: await fetchManifest() → { version: '20261205-085702', files: { '/style.css': '3f2a…' } }
 * [연계] ← dropChangedEntries(install) · getManifest · askDeploy / → 서버 정적 파일 client/sw_manifest.json (scripts/build_sw_manifest.js)
 * @param {string} [cacheMode] fetch 의 cache 값. 기본 'no-store'(늘 통째로 받는다). askDeploy 는 'no-cache'(서버에 묻되 안 바뀌었으면 304)
 * @returns {Promise<{version:string, files:Object<string,string>}|null>}
 */
async function fetchManifest(cacheMode) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), MANIFEST_TIMEOUT_MS);
    try {
        const r = await fetch(MANIFEST_URL + '?v=' + encodeURIComponent(CACHE_VERSION), { cache: cacheMode || 'no-store', signal: ctl.signal });
        if (!r.ok) return null;
        const m = await r.json();
        // 버전이 다르면 이 sw.js 와 다른 배포의 목록이다(배포 교체 도중 옛 서버가 답한 경우 등) — 믿지 않는다.
        //   없으면: 옛 서버의 목록과 견줘, 옛 내용을 「맞다」고 판정하고 그대로 남긴다.
        if (!m || m.version !== CACHE_VERSION || !m.files || typeof m.files !== 'object') return null;
        return m;
    } catch (e) {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * 응답 본문의 sha1 앞 16자(목록의 해시와 같은 꼴). 예: await bodyHash(res) → '3f2a9c0e11b2d4a7'
 * 본문은 브라우저가 압축을 푼 뒤의 내용이라, 서버가 .br 로 보냈어도 원본 파일의 해시와 같다.
 * @param {Response} res @returns {Promise<string>}
 */
async function bodyHash(res) {
    const digest = await crypto.subtle.digest('SHA-1', await res.arrayBuffer());
    let hex = '';
    for (const b of new Uint8Array(digest).subarray(0, 8)) hex += b.toString(16).padStart(2, '0');
    return hex;
}

/**
 * 캐시에서 「지금 서버의 내용과 다른 항목」만 지운다. 견줄 수 없으면 전부 지운다(종전 동작).
 *  - 항목 본문의 해시가 목록의 그 경로 해시와 같다 → 남긴다(다시 안 받는다).
 *  - 다르거나 · 목록에 없는 경로 · 본문을 못 읽음 → 지운다(다음 요청 때 새로 받는다).
 *  - 목록을 못 받았다 → 전부 지운다.
 * 예: 목록에 /style.css 해시가 9… 인데 캐시의 /style.css?v=2 본문 해시가 2… → 그 항목만 지움
 * [연계] ← install / 짝: scripts/build_sw_manifest.js(목록 생성) · scripts/test_sw_cache_keep.js(시험)
 * @returns {Promise<void>}
 */
async function dropChangedEntries() {
    const cache = await caches.open(CACHE_NAME);
    const reqs = await cache.keys();
    if (!reqs.length) return;                       // 지울 것이 없으면 목록도 안 받는다(처음 설치)
    const next = await fetchManifest();
    if (!next) { await Promise.all(reqs.map(r => cache.delete(r))); return; }
    // 표식 창고를 못 쓰면(저장 한도 등) 표식 없이 간다 — 캐시 정리는 종전대로 한다. 표식이 없으면 종전처럼 다시 물을 뿐이다.
    let ok = null;
    try { ok = await caches.open(OK_CACHE); await ok.put(MANIFEST_URL, new Response(JSON.stringify(next))); } catch (e) { ok = null; }   // 목록도 둔다(getManifest 가 깨어날 때마다 다시 받지 않게)
    let i = 0;
    const worker = async () => {
        while (i < reqs.length) {
            const req = reqs[i++];
            let keep = false;
            try {
                const p = pathOf(req.url);
                const want = next.files[p];
                if (want !== undefined) {
                    const res = await cache.match(req, { ignoreVary: true });
                    keep = !!res && (await bodyHash(res)) === want;
                    // 내용이 새 목록과 같다 — 확인 표식을 단다(다음부터 서버에 다시 묻지 않는다)
                    if (keep && ok && TRUST_EXT.test(p)) await ok.put(req.url, new Response('')).catch(() => undefined);
                }
            } catch (e) { keep = false; }
            if (!keep) await cache.delete(req);
        }
    };
    await Promise.all(Array.from({ length: HASH_POOL }, worker));
}

/** 주소에서 목록과 견줄 경로를 뽑는다(쿼리 없음, %글자는 푼다). 예: pathOf('https://x/js/core/app_init.js?v=3') → '/js/core/app_init.js' */
function pathOf(url) {
    let p = new URL(url).pathname;
    try { p = decodeURIComponent(p); } catch (e) { /* 풀 수 없는 주소는 그대로 견준다 */ }
    return p;
}

let _manifest = null;   // 이 SW 가 깨어 있는 동안의 목록(Promise). SW 는 쉬면 꺼지므로 깨어날 때마다 한 번 다시 읽는다.
/**
 * 이 배포의 해시 목록을 돌려준다 — 받아 둔 것(OK_CACHE)이 있으면 그것을, 없으면 서버에서 한 번 받아 둔다. 못 받으면 null.
 * 예: (await getManifest()).files['/style.css'] → '3f2a9c0e11b2d4a7'
 * [연계] ← markIfSame / → fetchManifest · OK_CACHE(dropChangedEntries 도 여기에 넣어 둔다)
 * @returns {Promise<{version:string, files:Object<string,string>}|null>}
 */
function getManifest() {
    if (!_manifest) {
        _manifest = (async () => {
            const ok = await caches.open(OK_CACHE);
            const kept = await ok.match(MANIFEST_URL);
            if (kept) return kept.json();
            const m = await fetchManifest();
            if (m) await ok.put(MANIFEST_URL, new Response(JSON.stringify(m)));
            return m;
        })().catch(() => null);
    }
    return _manifest;
}

/**
 * 서버에서 방금 받아 캐시에 넣은 본문이 이 배포의 목록과 같으면 확인 표식을 달고, 아니면 표식을 뗀다.
 * 예: /js/core/app_init.js 를 받아 넣음 → 본문 해시가 목록의 '/js/core/app_init.js' 와 같다 → 표식 → 다음부터 서버에 묻지 않는다
 *     서버가 이미 다음 배포로 바뀌어 내용이 다르다 → 표식 없음 → 종전처럼 열 때마다 다시 묻는다(곧 새 SW 가 깔린다)
 * [연계] ← staleWhileRevalidate 의 cache.put 뒤 / → getManifest · bodyHash · OK_CACHE / 읽는 곳: staleWhileRevalidate
 * @param {Request} req @param {Response} res 본문을 읽어도 되는 복제본 @returns {Promise<void>}
 */
async function markIfSame(req, res) {
    let same = false;
    try {
        const p = pathOf(req.url);
        if (TRUST_EXT.test(p)) {
            const m = await getManifest();
            same = !!m && m.files[p] !== undefined && (await bodyHash(res)) === m.files[p];
        }
    } catch (e) { same = false; }
    const ok = await caches.open(OK_CACHE);
    if (same) await ok.put(req.url, new Response('')); else await ok.delete(req.url);
}

/**
 * 이 요청의 캐시 내용에 확인 표식이 있는가. 표식 창고를 못 읽으면 「없다」(= 종전처럼 서버에 다시 묻는다).
 * 예: await isMarked(req) → true
 * [연계] ← staleWhileRevalidate / 표식을 다는 곳: dropChangedEntries(install) · markIfSame
 * @param {Request} req @returns {Promise<boolean>}
 */
async function isMarked(req) {
    try { return !!(await (await caches.open(OK_CACHE)).match(req.url)); } catch (e) { return false; }
}

let _sameDeploy = null;   // 「서버의 지금 배포가 이 SW 와 같은가」 — Promise<boolean>. 화면을 열 때마다 새로 묻는다.
let _askedAt = 0;         // 마지막으로 물은 때(ms)
/**
 * 서버에 「지금 배포가 이 SW 와 같은가」를 한 번 묻는다(해시 목록의 버전을 본다). 못 받았거나 다르면 false.
 * 예: await askDeploy() → true(같다 — 표식 있는 파일은 더 묻지 않는다) / false(다르다·모른다 — 종전처럼 뒤에서 새로 받는다)
 * [연계] ← fetch 이벤트(화면 열기) · sameDeploy / → fetchManifest('no-cache')
 * @returns {Promise<boolean>}
 */
function askDeploy() {
    _askedAt = Date.now();
    _sameDeploy = fetchManifest('no-cache').then(m => !!m, () => false);
    return _sameDeploy;
}
/** 최근(ASK_AGAIN_MS 안)에 물은 답이 있으면 그것을, 없으면 지금 묻는다. [연계] ← staleWhileRevalidate */
function sameDeploy() {
    return (_sameDeploy && Date.now() - _askedAt < ASK_AGAIN_MS) ? _sameDeploy : askDeploy();
}

/**
 * 서버에서 받아, 정상(2xx)이면 캐시에 넣고 확인 표식을 달거나 뗀다.
 * 예: const net = fetchAndStore(cache, req); await net.got → 응답 · await net.done → 넣기·표식까지 끝남
 * [연계] ← staleWhileRevalidate / → dropOtherQueries · markIfSame
 * @param {Cache} cache @param {Request} req
 * @returns {{got:Promise<Response>, done:Promise<void>}} got 은 받기에 실패하면 실패한다. done 은 실패하지 않는다.
 */
function fetchAndStore(cache, req) {
    let stored = Promise.resolve();
    const got = fetch(req).then(res => {
        // 응답이 정상(2xx)일 때만 캐시 저장. 404/500 등은 캐시 오염 방지.
        // basic/cors 타입만 캐시 (opaque 응답은 크기를 알 수 없어 캐시 부담)
        if (res && res.ok && (res.type === 'basic' || res.type === 'cors')) {
            // clone() 필수: 응답 본문은 한 번만 읽을 수 있으므로
            // cache.put · 해시 확인 · 사용자 반환에 각각 사용하려면 복제 필요.
            const forHash = res.clone();
            stored = cache.put(req, res.clone()).then(() => dropOtherQueries(cache, req)).then(() => markIfSame(req, forHash)).catch(() => {
                // 캐시 put 실패는 무시 (할당량 초과 등) — 사용자에겐 정상 응답 줌.
            });
        }
        return res;
    });
    return { got: got, done: got.then(() => stored, () => undefined) };
}

/**
 * 방금 넣은 요청과 **경로는 같고 ?쿼리만 다른** 옛 항목을 지운다.
 *   없으면: 캐시가 배포를 넘어 남게 됐으므로 `x.js?v=옛번호` 가 번호를 올릴 때마다 하나씩 영원히 쌓인다
 *   (종전엔 배포 때 통째로 지워져 쌓이지 않았다).
 * 예: 방금 /a.js?v=3 을 넣음 → /a.js?v=2 · /a.js 삭제
 * [연계] ← staleWhileRevalidate 의 cache.put 뒤
 * @param {Cache} cache @param {Request} req @returns {Promise<void>}
 */
async function dropOtherQueries(cache, req) {
    const same = await cache.keys(req, { ignoreSearch: true, ignoreVary: true });
    const gone = same.filter(k => k.url !== req.url);
    await Promise.all(gone.map(k => cache.delete(k)));
    // 지운 항목의 확인 표식도 뗀다. 없으면: 내용 없는 표식이 남았다가, 그 주소에 나중에 다른 내용이 들어올 때 그것을 「확인됨」으로 만든다.
    if (gone.length) { const ok = await caches.open(OK_CACHE); await Promise.all(gone.map(k => ok.delete(k.url))); }
}

// ============================================================================
// fetch — 모든 네트워크 요청 가로채기
// ============================================================================
//
// 처리 흐름:
//   1) GET 이 아니면 → 네트워크 직통 (POST/PUT/DELETE 등은 캐시 안 함)
//   2) 같은 origin 아니면 → 네트워크 직통 (외부 CDN 등은 SW 가 관여 안 함)
//   3) 블랙리스트 일치 → 네트워크 직통 (동적 데이터)
//   4) 그 외 → Stale-While-Revalidate 전략
//       - 캐시에 있으면 즉시 응답 + 동시에 백그라운드에서 새로 받아 캐시 갱신
//       - 캐시에 없으면 네트워크에서 받아 캐시 저장 후 응답
//
self.addEventListener('fetch', (event) => {
    const req = event.request;

    // 1) GET 아닌 메서드는 SW 가 관여 안 함
    if (req.method !== 'GET') return;

    const url = new URL(req.url);

    // 2) 다른 origin (CDN 등) 은 관여 안 함
    //    A안 적용 후엔 거의 같은 origin 이지만 안전망 차원.
    if (url.origin !== self.location.origin) return;

    // 화면을 연다(HTML 요청) — 서버에 「지금 배포가 이 SW 와 같은가」를 한 번 물어 둔다. 화면 자체는 아래에서 네트워크 직통.
    if (req.mode === 'navigate') event.waitUntil(askDeploy());

    // 3) 블랙리스트 일치 → 네트워크 직통, 캐시 안 함
    if (isBlacklisted(url)) return;

    // 4) Stale-While-Revalidate
    event.respondWith(staleWhileRevalidate(req, event));
});

/**
 * Stale-While-Revalidate 전략 구현.
 *
 * 동작:
 *  - [2026-12-14] 캐시에 있고 확인 표식이 있으면(이 배포의 목록과 내용이 같다) → 캐시 응답을 바로 준다. 파일마다 서버에 묻지 않는다.
 *    다만 화면을 열 때 한 번 물어 둔 「지금 배포가 이 SW 와 같은가」가 「아니다·모른다」이면 뒤에서 새로 받아 캐시를 갱신한다(아래와 같다).
 *  - 표식이 없으면 아래 종전 동작 그대로다:
 *  - 캐시에 있는지 먼저 본다.
 *  - 동시에 네트워크에서 새로 받기 시작한다 (백그라운드).
 *  - 캐시에 있으면 → 즉시 캐시 응답 반환 (사용자 체감 즉시).
 *  - 캐시에 없으면 → 네트워크 응답 도착할 때까지 기다려 반환.
 *  - 네트워크 응답이 200 OK 이면 캐시에 저장 (다음 요청용).
 *  - 네트워크 실패 + 캐시 없음 → 네트워크 에러를 그대로 사용자에게 (브라우저 기본 동작과 동일).
 *
 * @param {Request} req
 * @returns {Promise<Response>}
 */
async function staleWhileRevalidate(req, event) {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req);

    // 확인 표식이 있다 = 이 배포의 목록과 내용이 같다 → 캐시에서 바로 준다(머리말 [확인된 파일은 서버에 다시 묻지 않는다]).
    // 파일마다 묻지 않는 대신, 화면을 열 때 한 번 물어 둔 답(sameDeploy)을 뒤에서 본다 — 서버가 이미 다음 배포면 종전처럼 새로 받아 둔다.
    if (cached && await isMarked(req)) {
        const later = sameDeploy().then(same => (same ? undefined : fetchAndStore(cache, req).done));
        if (event) event.waitUntil(later);
        return cached;
    }

    // 백그라운드 네트워크 요청 (표식이 없으면 캐시 적중 여부와 무관하게 항상 시도)
    const net = fetchAndStore(cache, req);
    const networkFetch = net.got.catch(err => {
        // 네트워크 실패 — 캐시 적중이면 캐시 응답으로 폴백, 아니면 에러 전파.
        if (cached) return cached;
        throw err;
    });

    // 캐시 적중 시 즉시 캐시 반환, 백그라운드 fetch 는 계속 진행되어 캐시 갱신.
    // 캐시 미스 시 네트워크 fetch 결과 기다림.
    // 실패 promise를방치하지 않고 네트워크 오류 Response로 종료한다. 정적 파일이 없는 경우를 성공으로 바꾸지는 않는다.
    const settledFetch=networkFetch.catch(() => Response.error());
    if(event)event.waitUntil(net.done);   // 받기 + 캐시에 넣기 + 표식까지 끝날 때까지 SW 를 붙든다
    return cached || settledFetch;
}

// ============================================================================
// 푸시 알림 수신 (기존 기능 — 2026-12-06 알림 이름표만 바꿈: notificationTag)
// ============================================================================
/**
 * 알림에 붙일 이름표(tag)를 만든다 — 제목·본문이 같으면 같은 이름표, 한 글자라도 다르면 다른 이름표.
 * 예: notificationTag('🚨 풍랑주의보 발표', '제주도남쪽먼바다') → 'weather-alert-1k3x9f2'
 * @param {string} title - 알림 제목
 * @param {string} body  - 알림 본문
 * @returns {string} 이름표(같은 이름표의 알림은 브라우저가 한 칸에 겹쳐 놓는다)
 * [연계] ← 아래 push 수신 / 보낸 쪽: local_server/routes/push.js(웹 구독으로 보내는 조각마다 title·body 가 실린다)
 *   종전: 모든 알림이 'weather-alert' 한 이름표를 써서 나중 알림이 앞 알림을 덮었다 — 같은 분에 나간 「발표」와 「격상 가능성」 가운데 하나만 남고,
 *         길어서 (1/2)·(2/2) 로 나눠 보낸 알림은 마지막 조각만 남았다(휴대폰 앱은 오는 대로 쌓인다).
 *   사용자 2026-12-06: (설명) 「웹도 앱처럼 "오는 대로 다 쌓이게" 바꿀까요?」 → 「2번 수정」.
 *   이름표를 아예 떼지 않는 까닭: 서버가 전송 오류 때 같은 알림을 다시 보낸다(routes/push.js 재시도) — 둘 다 도착하면 같은 알림이 두 장 쌓인다.
 *         내용으로 이름표를 만들면 똑같은 알림만 한 장으로 겹치고, 겹쳐도 잃는 내용이 없다.
 */
function notificationTag(title, body) {
    const s = String(title) + '\n' + String(body);
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;   // 글자를 차례로 섞어 숫자 하나로(djb2)
    return 'weather-alert-' + (h >>> 0).toString(36);
}

self.addEventListener('push', (event) => {
    if (!event.data) return;

    try {
        const payload = event.data.json();
        const title = payload.title || '기상특보 알림';
        const options = {
            body: payload.body || '새로운 특보가 발표되었습니다.',
            // 2026-12-06: 종전 'icon-192.png' 는 없는 파일이었다(운영 404 확인) — 실제 있는 아이콘으로.
            icon: '/assets/android-launchericon-192-192.png', // 앱 아이콘
            badge: '/assets/android-launchericon-192-192.png', // 상단바 작은 아이콘
            vibrate: [200, 100, 200],
            data: { url: payload.url || '/' },
            tag: notificationTag(title, payload.body || ''), // 내용이 다른 알림은 따로 쌓이고, 같은 알림만 덮인다(아래 notificationTag)
            renotify: true // tag가 같아도 다시 진동/알림
        };

        // [2026-12-14] 여기서 시험 푸시의 번호(ackId)를 서버에 알리던 것은 관리자 시험 카드와 함께 뺐다(받는 창구 /api/web-push-test/ack 도 없다).
        event.waitUntil(self.registration.showNotification(title, options));
    } catch (e) {
        console.error('Push parse error:', e);
    }
});

// ============================================================================
// 알림 클릭 핸들러
// ============================================================================
// [2026-12-13 사용자 「앱이 켜져 있는 상태에서 그 푸시 알림을 눌렀을 때 앱이 재시작되는 게 아니라 그 화면으로 바로 넘어가지게」]
//   종전: 열린 창이 있어도 client.navigate(주소) — 화면을 통째로 다시 불러와 "앱이 재시작"처럼 보였다.
//   지금: 열린 창이 있으면 앞으로 가져온 뒤 「이 화면을 열어라」 메시지만 보낸다 → 그 창의 js/push/push_open.js 가
//         지금 화면 위에서 그 화면을 연다. 창이 답을 안 하면(그 파일이 없는 옛 화면) 종전처럼 주소로 이동한다.
//   열린 창이 없으면 종전처럼 새로 연다(앱이 꺼져 있던 경우 — 그 주소를 읽어 화면을 여는 것은 페이지 쪽 파일들).
// 창이 답을 기다리는 시간. 없으면: 옛 화면(받는 코드가 없는 판)에서는 알림을 눌러도 아무 일도 안 일어난다.
//   3초 — 뒤에 멈춰 있던 화면이 깨어나 답하기까지의 여유. 짧으면 늦게 깬 화면이 열고 서비스 워커도 이동해 두 번 처리된다(적대검증 D-3).
//   길면 옛 화면에서만 그만큼 늦게 이동한다(배포 뒤 첫 누름 한 번).
const PUSH_OPEN_REPLY_MS = 3000;

/** 열린 창에 「이 주소의 화면을 열어라」를 보내고 답(true/false)을 기다린다. 답이 없으면 false.  [연계] → js/push/push_open.js 'seagnal-push-open' */
function askPageToOpen(client, url) {
    return new Promise((resolve) => {
        let done = false;
        const finish = (v) => { if (!done) { done = true; resolve(v); } };
        try {
            const ch = new MessageChannel();
            ch.port1.onmessage = (ev) => finish(!!(ev.data && ev.data.ok));
            client.postMessage({ type: 'seagnal-push-open', url }, [ch.port2]);
        } catch (e) {
            console.warn('[SW] 창에 화면 열기 요청 실패 — 주소로 이동한다:', e && e.message);
            finish(false);
        }
        setTimeout(() => finish(false), PUSH_OPEN_REPLY_MS);
    });
}

self.addEventListener('notificationclick', (event) => {
    event.notification.close();

    const targetUrl = (event.notification.data && event.notification.data.url) || '/';

    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
            // 앞에 보이는 창을 먼저 고른다(여럿이면).
            const client = windowClients.find((c) => c.focused) || windowClients.find((c) => c.visibilityState === 'visible') || windowClients[0];
            if (!client) return clients.openWindow ? clients.openWindow(targetUrl) : undefined;
            const focused = client.focus ? client.focus().catch((e) => { console.warn('[SW] 창 앞으로 가져오기 실패:', e && e.message); return client; }) : Promise.resolve(client);
            return focused.then((c) => askPageToOpen(c || client, targetUrl)).then((ok) => {
                if (ok) return undefined;
                if ('navigate' in client) return client.navigate(targetUrl).then((c) => c && c.focus && c.focus());
                return clients.openWindow ? clients.openWindow(targetUrl) : undefined;
            });
        })
    );
});
