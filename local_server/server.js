/**
 * ============================================================================
 * 파일명: server.js
 * 역할: SEAGNAL 서버의 메인 진입점 (Entry Point)
 * ============================================================================
 *
 * [설명]
 * 이 파일은 서버의 시작점으로, 아래 역할만 수행합니다:
 * 1. Express 앱 설정 및 미들웨어 등록
 * 2. 정적 파일 서빙 경로 설정
 * 3. 라우트 모듈 마운트 (routes/*.js)
 * 4. 정기 작업 등록 (클라우드 백업)
 * 5. 서버 시작
 *
 * 모든 비즈니스 로직은 routes/ 및 services/ 디렉토리에 분리되어 있습니다.
 *
 * [파일 구조]
 * server.js (이 파일)
 * ├── config/server_config.js   → app, 경로 상수, 환경 설정
 * ├── services/cache_manager.js → 데이터 캐시 (자동 갱신)
 * ├── services/upload_manager.js→ 파일 업로드 설정
 * ├── routes/health.js          → 헬스체크, 메인 페이지
 * ├── routes/weather.js         → 기상 특보/전망 API
 * ├── routes/tide.js            → 조석 데이터 API
 * ├── routes/content.js         → 공지/홍보/이미지 API
 * ├── routes/stats.js           → 방문자 통계 API
 * ├── routes/watchdog_link.js   → 서버 바깥 감시자에게 방문 수·요청 수 요약 내주기
 * ├── routes/admin_light.js     → 관리자 센터 「가벼운 입구」 화면(GET /admin.html — index2.html 에서 관리자 센터가 쓰는 것만 골라 내준다)
 * ├── routes/screen_error.js    → 사용자 휴대폰 화면 오류 받기(POST /api/screen-error — 세기만, 관리자 앱 분석 화면용)
 * ├── routes/archive.js         → 아카이브(백업) API
 * ├── routes/push.js            → 푸시 구독/발송 API
 * ├── routes/push_test.js       → 푸시 테스트 시나리오
 * ├── routes/push_self_test.js  → 사용자용 테스트 알림(자기 기기 한 대에만)
 * └── routes/admin.js           → 관리자 기능 API
 * ============================================================================
 */

// ============================================================================
// 0. 서버 로그 파일 기록 시작 (console.* tee → 영속 볼륨, 2일 보관)
//    관리자센터 > 점검 > "서버로그" 탭에서 조회. 최대한 일찍 init 해 이후 로그를 포착.
// ============================================================================
try { require('./services/server_logger').init(); } catch (_e) { /* 로깅 실패해도 서버는 정상 기동 */ }
// [API 호출 횟수 2026-12-25] 바깥 API 를 부를 때마다 세기 시작 — 다른 서비스가 첫 요청을 보내기 전에 켠다(관리자 센터 「API 설정」 → 「호출 횟수」).
try { require('./services/api_call_count').start(); } catch (e) { console.error('[ApiCallCount] 시작 실패(호출 횟수가 세어지지 않는다):', e && e.message); }

// ============================================================================
// 1. 설정 및 서비스 초기화
// ============================================================================
const { app, PORT, staticRoot, UPLOAD_DIR } = require('./config/server_config');
const express = require('express');
const path = require('path');
const { spawn } = require('child_process');
const cron = require('node-cron');
const expressStaticGzip = require('express-static-gzip');
const cloudBackup = require('./cloud_backup');

// ============================================================================
// 백그라운드 정적 자원 사전 압축 프로세스 핸들 (graceful shutdown 에서 cleanup)
// ----------------------------------------------------------------------------
// build-gzip.js 는 더 이상 npm prestart 훅으로 동기 실행되지 않는다 (옵션 B).
// 대신 app.listen() 직후 spawn 으로 자식 프로세스에서 실행하여 서버 부팅과
// 헬스체크를 막지 않는다. 빌드 완료 전 들어온 요청은 express-static-gzip
// 의 자동 fallback 으로 원본 파일이 응답되므로 정상 처리된다 (= 첫 사용자
// 일부는 비압축 응답을 받을 수 있음, 의도된 trade-off).
//
// 핸들을 전역으로 보관해 SIGTERM/SIGINT 수신 시 자식도 함께 종료한다.
// ============================================================================
let _buildGzipChild = null;

// 서비스 초기화 (import 시 자동으로 캐시 갱신 시작, 업로드 설정 완료)
require('./services/cache_manager');
require('./services/upload_manager');

// [KHOA 정기 수집 — 2026-05]
//   부팅 시 gzip 디스크 백업(data/khoa_stream_cache.json.gz)을 읽어 메모리
//   캐시 복원 — 컨테이너 재시작 후 첫 사용자 요청도 캐시 hit 되도록.
//   이후 30분 주기 갱신은 scheduler.js 가 담당.
try {
    require('./services/khoa_stream_cache').hydrateFromDisk();
} catch (e) {
    console.warn('[startup] KHOA 캐시 hydrate 실패:', e && e.message);
}

// ============================================================================
// 1-A. HTTP 응답 압축 (gzip/brotli)
// ============================================================================
// [현재 구조 — 5순위 작업으로 변경됨]
//   compression() 미들웨어는 이제 config/server_config.js 에서 단 1회만
//   등록되며, 정적 자원 경로(/assets/, /js/, /css/, /images/, /tide_data/)
//   는 filter 에서 제외됨. 즉 동적 응답(/, /api/*, /uploads/* 등) 만
//   실시간 gzip 압축한다.
//
//   정적 자원은 아래 2. 의 expressStaticGzip 이 빌드 타임에 미리 만들어 둔
//   .gz / .br (build-gzip.js 가 prestart 에서 생성) 를 그대로 전송하므로
//   서버는 더 이상 매 요청마다 압축할 필요가 없다 → 요청당 80~100ms CPU 절약.
// ============================================================================

// ============================================================================
// 2. 정적 파일 서빙 (사전 압축 .gz / .br 우선)
// ============================================================================
// [왜 바꿨나]
//   기존엔 express.static + compression() 이 매 요청마다 정적 자원을
//   실시간 gzip 압축했음. CPU 1 코어를 차지하는 무거운 작업이라 동시
//   접속자가 늘면 서버 응답이 느려졌다.
//
//   express-static-gzip 은 같은 디렉토리에 미리 만들어 둔 <원본>.br /
//   <원본>.gz 가 있으면, 클라이언트의 Accept-Encoding 헤더에 맞춰
//   그 압축본을 그대로 전송한다 (Content-Encoding 헤더 자동 부착).
//   미리 만들어 둔 파일이 없으면 자동으로 원본을 응답하므로 fallback 안전.
//
// [동작 원리 — express-static-gzip]
//   요청: GET /js/forecast.js,  Accept-Encoding: br, gzip
//   → forecast.js.br 존재 시 그 파일 + Content-Encoding: br
//   → 없으면 forecast.js.gz + Content-Encoding: gzip
//   → 그것도 없으면 forecast.js 원본
//   → ETag / Last-Modified 는 원본 기준으로 정확히 설정됨 → 304 정상 동작
//
// [중요 — index: false]
//   GET / 요청에 대해 staticRoot/index.html 을 자동으로 응답해 버리면
//   routes/health.js 의 동적 점검 인젝션이 무시된다. 따라서 모든 정적
//   루트에 { index: false } 를 그대로 유지.
//
// [/uploads — 사전 압축 제외]
//   업로드는 사용자 동적 파일이라 빌드 시 압축 대상이 아니다. 따라서
//   기존 express.static + compression() 으로 실시간 응답 / 압축 유지.
//
// [hotfix — 사전 압축본 응답 활성화 (lazy rebind)]
//   원인 진단: express-static-gzip 은 미들웨어 생성 시점(=서버 부팅 시점)
//   에 root 디렉토리를 1회 스캔하여 .br/.gz 파일 목록을 메모리 캐시에
//   담아 둔다. 그 후엔 캐시에 없는 파일은 절대 압축본으로 응답하지 않는다.
//   본 프로젝트는 build-gzip.js 를 Dockerfile 빌드 단계가 아닌 런타임
//   app.listen() 직후 spawn 으로 비동기 실행하므로, 미들웨어가 생성될
//   때는 .br/.gz 파일이 존재하지 않아 캐시가 빈 채로 굳어 버린다.
//   → 5순위 작업의 사전 압축본은 디스크에 정상 생성되지만 미들웨어가
//      메모리 캐시 기준으로만 매칭하므로 응답에 단 한 번도 적용되지 않음.
//   해결: 미들웨어 인스턴스를 변경 가능한 reference 로 감싼 wrapper 를
//        라우터에 등록한다. build-gzip 자식 프로세스 종료 시 reload()
//        를 호출해 미들웨어를 새로 만들어 reference 만 교체 — 라우터
//        스택 구조는 그대로 유지되므로 다른 라우트 / 미들웨어에 영향 0.
//
// [orderPreference: 'gzip']
//   express-static-gzip 내부에서 gzip 의 encodingName 은 표준값 'gzip'
//   으로 등록된다 (fileExtension 은 'gz'). preference 도 동일 표준값
//   을 써야 매칭된다. 과거 'gz' 는 indexOf 매칭 실패로 우선순위 영향
//   이 없어졌고, 결과적으로 brotli 만 우선 동작했었다 (gzip 클라이언트
//   는 무의미한 fallback 경로로 흘러갔음).
// ============================================================================
const { contentEtag } = require('./services/static_etag');   // 정적 파일 ETag 를 내용 해시로
const STATIC_GZIP_OPTS = {
    enableBrotli: true,
    orderPreference: ['br', 'gzip'],        // brotli 우선, 없으면 gzip (표준 encodingName)
    index: false,                           // 동적 GET / 우선 보장
    serveStatic: {
        // ┌── 초보자용 설명 ─────────────────────────────────────────────────┐
        // │ [이 함수가 하는 일] 브라우저가 폰트·이미지·자바스크립트(js) 같은    │
        // │   '정적 파일'을 하나 요청할 때마다 아래 setHeaders 함수가 호출됩니다.│
        // │   하는 일은 딱 하나 — 그 파일에 "네 안에 얼마나 오래 보관해도 돼"   │
        // │   라는 '보관 기간표'(Cache-Control 헤더)를 붙여 함께 보내는 것입니다.│
        // │ [왜 필요한가] 기간표가 없으면 브라우저가 매번 같은 파일을 새로       │
        // │   내려받아 화면이 느려집니다. 반대로 무조건 오래 보관하라고 하면,    │
        // │   우리가 파일을 고쳐 다시 올려도 사용자에겐 옛 파일이 계속 보여      │
        // │   버그가 안 고쳐집니다. 그래서 '잘 안 바뀌는 글꼴은 길게, 자주       │
        // │   바뀌는 코드는 매번 확인'하도록 파일 종류별로 다르게 붙입니다.      │
        // │ [용어 한 줄] no-cache = "보관은 하되 쓰기 전에 바뀐 거 없는지 한 번  │
        // │   물어봐",  immutable = "한 번 받으면 안 바뀌니 다시 묻지도 마".     │
        // │ [어디와 연결되나] 이 파일들을 실제로 요청하는 쪽은 index2.html 의    │
        // │   <link>·<script> 태그입니다. index2.html 이 "이 글꼴 줘"라고 하면   │
        // │   이 함수가 "1년 보관 OK" 같은 라벨을 붙여 돌려주는 식으로 짝을 이룹니다.│
        // └────────────────────────────────────────────────────────────────┘
        //
        // [정책] 확장자별 Cache-Control 분류 (사전 압축 .gz/.br 접미사 제거 후 판정).
        //   1) js/css/html/json → no-cache: "캐시하되 사용 전 ETag 재검증". 변경 없으면
        //      304(본문 없음)라 저렴하고, 배포 즉시 새 코드 반영 + 버전 스큐 방지.
        //      (벤더 JS/CSS 도 여기 포함 — 콘텐츠 해시가 없으므로 immutable 금지)
        //   2) 폰트(woff2 등) → 1년 immutable: 파일명이 구글 콘텐츠 해시라 in-place 교체
        //      불가 → 배포(SW 캐시 wipe) 후에도 HTTP 캐시 잔존, 재검증·재다운로드 없음.
        //      [예외] FontAwesome 폰트는 고정 파일명(fa-solid-900.woff2 등)이고 css 가
        //      버전 쿼리 없이 참조 → 업그레이드 시 in-place 교체되므로 immutable 금지(no-cache).
        //   3) 이미지 → 7일 캐시(가끔 교체되므로 만료 후 재검증).
        //   4) 그 외 → 안전하게 no-cache.
        //   [주의] fonts.css 자체는 .css(1번)라 no-cache — 폰트 '파일'만 immutable.
        // [2026-12-05] ETag 를 「크기+mtime」이 아니라 **파일 내용**으로 — 배포마다 mtime 이 바뀌어 안 바뀐 파일까지
        //   전부 다시 내려가던 것을 막는다(services/static_etag.js). lastModified:false 는 그 짝이다 —
        //   fresh@0.5.2 가 If-Modified-Since 도 함께 견줘, Last-Modified(=배포 시각)를 내면 표시가 같아도 304 가 안 된다.
        lastModified: false,
        setHeaders: function (res, filePath) {
            var contentTag = contentEtag(filePath);
            if (contentTag) res.setHeader('ETag', contentTag);
            var p = filePath.replace(/\.(gz|br)$/i, '');
            if (/\.(js|css|html|json)$/i.test(p)) {
                res.setHeader('Cache-Control', 'no-cache');
            } else if (/[\\/]fontawesome[\\/].*\.(woff2?|ttf|otf|eot)$/i.test(p)) {
                res.setHeader('Cache-Control', 'no-cache');
            } else if (/\.(woff2?|ttf|otf|eot)$/i.test(p)) {
                res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (/\.(png|jpe?g|gif|webp|avif|svg|ico)$/i.test(p)) {
                res.setHeader('Cache-Control', 'public, max-age=604800');
            } else {
                res.setHeader('Cache-Control', 'no-cache');
            }
        }
    }
};

/**
 * Lazy-rebindable expressStaticGzip wrapper.
 * 라우터 스택에는 동일한 wrapper 함수 1개가 등록되어 절대 자리를 옮기지 않는다.
 * 내부 reference (`active`) 만 갈아끼우는 방식으로 캐시를 통째로 갱신한다.
 *
 * @param {string} root         정적 자원 루트 디렉토리
 * @param {object} opts         expressStaticGzip 옵션
 * @returns {{handler: Function, reload: Function}}
 */
function createLazyStaticGzip(root, opts) {
    let active = expressStaticGzip(root, opts);
    const handler = function lazyStaticGzipHandler(req, res, next) {
        return active(req, res, next);
    };
    const reload = function reloadStaticGzipCache() {
        try {
            active = expressStaticGzip(root, opts);
        } catch (e) {
            console.error(`[static-gzip] reload 실패 (${root}):`, e && e.message);
        }
    };
    return { handler, reload };
}

const _staticRootGzip   = createLazyStaticGzip(staticRoot,                              STATIC_GZIP_OPTS);
const _assetsGzip       = createLazyStaticGzip(path.join(staticRoot, 'assets'),         STATIC_GZIP_OPTS);
const _imagesGzip       = createLazyStaticGzip(path.join(staticRoot, 'images'),         STATIC_GZIP_OPTS);
const _tideDataGzip     = createLazyStaticGzip(path.join(staticRoot, 'tide_data'),      STATIC_GZIP_OPTS);

// [항로 월간 갱신] 정적 서빙보다 반드시 앞 — 매월 말일 점검으로 갱신된
//   data/seaway_zones.json 이 있으면 그것을, 없으면 next() 로 넘겨 아래 정적
//   서빙이 배포본 client/seaway_zones.json 을 내보내게 한다. 순서를 뒤집으면
//   정적 파일이 먼저 응답해 갱신본이 영원히 노출되지 않는다.
app.use(require('./routes/seaway'));

app.use(_staticRootGzip.handler);
app.use(_assetsGzip.handler);
app.use('/images', _imagesGzip.handler);
app.use('/tide_data', _tideDataGzip.handler);

/**
 * build-gzip 자식 프로세스 종료 시 호출 — 디스크에 새로 생성된 .br/.gz 파일을
 * 미들웨어 메모리 캐시에 반영하기 위해 4개 인스턴스를 모두 재생성한다.
 */
function reloadAllStaticGzipMiddlewares() {
    _staticRootGzip.reload();
    _assetsGzip.reload();
    _imagesGzip.reload();
    _tideDataGzip.reload();
    console.log('[static-gzip] 사전 압축 파일 캐시를 갱신했습니다 (4 mounts).');
}

// /uploads — 동적 업로드 파일은 사전 압축 대상이 아니므로 그대로 express.static.
// compression() 필터(/assets·/js·/css·/images·/tide_data 만 제외)에는 포함되어
// 텍스트형 업로드(예: .json) 응답 시 실시간 압축이 정상 적용된다.
// [STEP 7 호환] index2.html 이 <script src="services/..."> 로 로드하는 서버·클라
// 공용 모듈 2종만 명시적으로 서빙. staticRoot 가 client/ 로 분리되어 server 코드는
// 더 이상 통째로 정적 서빙되지 않으므로(보안 개선), 이 2개 URL 만 유지한다.
app.get('/services/typhoon_radius.js', (req, res) => res.sendFile(path.join(__dirname, 'services', 'typhoon_radius.js')));
app.get('/services/typhoon_message.js', (req, res) => res.sendFile(path.join(__dirname, 'services', 'typhoon_message.js')));

app.use('/uploads', express.static(UPLOAD_DIR));
app.use('/uploads/reports', express.static(path.join(UPLOAD_DIR, 'reports')));

console.log(`🌍 Serving static files from: ${staticRoot}`);

// ============================================================================
// 3. 라우트 마운트
// ============================================================================
app.use(require('./routes/health'));
app.use(require('./routes/weather'));
app.use(require('./routes/tide'));
app.use(require('./routes/content'));
app.use(require('./routes/stats'));
app.use(require('./routes/watchdog_link'));   // 서버 바깥 감시자가 방문 수·요청 수·보낸 알림 요약을 받아 가는 주소(감시자 서명 필요)
app.use(require('./routes/admin_light'));   // 관리자 센터 「가벼운 입구」 — GET /admin.html(관리자 앱에서 관리자 센터만 바로 띄운다)
app.use(require('./routes/usage'));         // 사용량 통계(Usage Analytics) 수집/조회 API
app.use(require('./routes/screen_error'));  // 사용자 휴대폰 화면 오류 세기(로그인 없음 · 크기·횟수 제한) — 관리자 앱 분석 화면용(services/client_error_log.js)
app.use(require('./routes/archive'));
app.use(require('./routes/push'));
app.use(require('./routes/push_test'));
app.use(require('./routes/push_self_test'));   // 사용자용 「테스트 알림 받아 보기」 — 자기 기기 한 대에만(튜토리얼 ② 특보 알림)
app.use(require('./routes/location_alert'));  // 위치기반 특보 경보 동의 기록 API (④)
app.use(require('./routes/risk_errors'));  // 기존 관리자 토큰으로 보호된 사고예측 오류현황
app.use(require('./routes/tide_year'));   // 관리자 「조석」 탭 — 다음 해 조석 1년치 수집·검토 세션(services/tide_year_job.design.md)
// 지난 실행에서 남은 수집 자식이 살아 있으면 끝낸다 — 새 서버가 또 띄워 같은 파일에 둘이 쓰지 않게(설계 §9-4)
try { require('./services/tide_year_job').get().boot(); } catch (e) { console.error('[tide_year] boot 실패:', e && e.message); }
app.use(require('./routes/claude_relay'));   // 관리자 「클로드」 방 — 앱에서 쓴 글을 예약 세션에 전달·답·조치·정하실 것(services/claude_relay.design.md)
app.use(require('./routes/api_key_expiry'));   // 관리자 「API 설정」 탭 — API 키 만료일 목록·갱신(services/api_key_expiry.js)
app.use(require('./routes/data_collection'));  // 관리자 점검 → 데이터 수집현황(수집 목록) — 같은 토큰 인증
app.use(require('./routes/station_briefing'));  // 활동지점 안전 브리핑(파출소 관할) — 노출 판정·관리자 설정(같은 토큰 인증)
app.use(require('./routes/bulletin_watch'));  // 통보문 관찰기 기록 내려받기(관리자 토큰) — 관찰용, 특보현황 안 바꿈
app.use(require('./routes/admin'));
app.use(require('./routes/survey'));
app.use(require('./routes/report'));
app.use(require('./routes/admin_chat'));  // 관리자와 대화(1:1 채팅) — 옛 제보 자리. report.js 다음(차단 확인 함수를 쓴다)
app.use(require('./routes/version'));
app.use(require('./routes/fishing'));  // 바다낚시 지수 API
app.use(require('./routes/typhoon'));  // 태풍 통보문/예보 API (방재기상플랫폼 기반)
app.use(require('./routes/typhoon_foreign'));  // 해외 기관 태풍 API (JTWC — Xweather 경유)
app.use(require('./routes/marine_chart'));  // 해상일기도 GIF 메타데이터 프록시 (KMA 날씨누리)
app.use(require('./routes/comment')); // 게시글 댓글 API
app.use(require('./routes/reaction')); // 게시글 리액션 API
app.use(require('./routes/comment_report')); // 댓글 신고 API
// 해무 CCTV 스틸컷 API (국립해양조사원).
// router 모듈에 attach 된 kickoffInitialFetch 를 listen 콜백에서 호출하기 위해 참조 유지.
const cctvSeafogRouter = require('./routes/cctv_seafog');
app.use(cctvSeafogRouter);
app.use(require('./routes/cctv_relay'));   // http CCTV 영상 중계(제주 — 2026-12-09)
app.use(require('./routes/ocean1'));        // 해양종합정보 API (수심/ROMS/기상/파고/저질)
app.use(require('./routes/ocean2'));        // ROMS 격자/저질 API
app.use(require('./routes/risk_forecast'));  // 위험예측 시간축·점수·산출근거 PDF API
app.use(require('./routes/ocean3'));        // 해양현황 날씨/바람 API (zone_forecasts 기반)
app.use(require('./routes/ocean4'));        // 해양현황 파고/zone-forecasts 오버레이 API
app.use(require('./routes/pressure'));     // 바텀시트 기압 카드 API (OpenWeather 해면기압)
app.use(require('./routes/vsby_smallzone')); // 해구별예측(소해구) 시정 캐시 API
app.use(require('./routes/swell_smallzone'));// 소해구별 너울 위험등급 API (해양생활 '너울' 탭)
app.use(require('./routes/tide_field'));    // 서해·남해 물빠짐(갯벌 노출) 예측 API (Phase 2)
app.use(require('./routes/hazard_rocks'));  // 간출암 잠김경고 API (3시간 이내 잠기는 암초)
app.use(require('./routes/navigational_warning'));  // 항행경보 현황 API (국립해양조사원)
app.use(require('./routes/legal'));          // 해양법령 챗봇 — 관리자 리뷰 검증 API + 현 DB 답변
app.use(require('./routes/fishcond'));      // 뉴스·공지·어황 탭 — 국립수산과학원 어황정보 목록·PDF·쪽 그림 (services/fishcond_collector 가 받아 둠)
app.use(require('./routes/news'));          // 뉴스·공지·어황 탭 — 오늘의 뉴스 카드·보관 날짜·펼친 횟수 (services/news_collector 가 매시 모음)

// ============================================================================
// 4. 정기 작업 (Daily Cloud Backup)
// ============================================================================
// ────────────────────────────────────────────────────────────────────────────
// ★2026-08-27: 아래 정기작업들의 **시각 표기를 KST 로 바로잡았다.**
//   종전에는 식을 UTC 로 적고("매일 KST 23:55 (UTC 14:55)" → `55 14 * * *`), node-cron 이
//   그 식을 UTC 로 읽는다고 전제했다. 그런데 Dockerfile 이 `ENV TZ=Asia/Seoul` + tzdata 심볼릭
//   링크를 걸어 두어(2026-05) **컨테이너의 로컬 시계가 KST** 이고, node-cron 은 시간대 옵션이
//   없으면 로컬 시계를 쓴다.
//   실행해서 확인함(node-cron 4.2.1, 2026-08-27): TZ=Asia/Seoul 로 프로세스를 띄우고
//   "로컬 기준 1분 뒤" 식을 세 가지로 걸었더니 **시간대 옵션 없는 것과 `Asia/Seoul` 을 준 것이
//   같은 순간에 발화**했고 `UTC` 를 준 것은 발화하지 않았다.
//   → 즉 `55 14 * * *` 는 KST 23:55 가 아니라 **KST 14:55** 에 돌고 있었다(의도보다 9시간 이르다).
//   실제로 어긋난 것(코드를 읽어 확인한 범위):
//     · 구독자 스냅샷 — "하루가 끝나기 직전의 수"를 남기려던 것인데 오후 2시 55분 값을 남겼다.
//     · 클라우드 백업 — 자정 직후가 아니라 오후 3시 5분에 돌았다.
//   반대로 **어긋나지 않은 것**도 있다. (조석 일일 카운트 정리도 그랬다 — 하루 한도와 함께 2026-12-08 삭제)
//   제보·차단 만료 정리도 만료시각 기준이라 도는 시각이 결과를 바꾸지 않는다.
//   그래도 넷 다 바로잡는다 — 주석이 말하는 시각과 실제가 다르면 다음 사람이 또 틀린다.
//   이제 **식을 KST 로 적고 시간대도 명시**한다 — 어느 쪽으로 읽히든 같은 시각이 되게.
// ────────────────────────────────────────────────────────────────────────────
// 매일 KST 23:55 에 구독자 수 스냅샷 기록
// → 하루가 끝나기 직전의 구독자 수를 기록하여 일별 추이 분석에 사용
// [연계] services/subscriber_snapshot.js → takeSnapshot()
// [연계] routes/push.js → /api/subscriber-history API에서 조회
// [연계] js/admin.js → 구독 현황 탭의 추이 차트/증감 카드에서 활용
const subscriberSnapshot = require('./services/subscriber_snapshot');
cron.schedule('55 23 * * *', () => {
    console.log('⏰ [Daily Schedule] 구독자 스냅샷 기록을 시작합니다.');
    subscriberSnapshot.takeSnapshot();
}, { timezone: 'Asia/Seoul' });
// 매일 KST 23:40 에 죽은 등록표 점검·정리 (위 23:55 일별 기록보다 먼저 — 그날 숫자에 반영되게)
// → 푸시를 보내다 실패해야만 지워지던 것을, 발송과 무관하게 매일 가려낸다. 실제 알림은 가지 않는다(검사만).
// [연계] services/subscriber_audit.js → runAudit() · 결과는 관리자 「구독 현황」 탭에 뜬다
cron.schedule('40 23 * * *', () => {
    console.log('⏰ [Daily Schedule] 구독자 등록표 점검을 시작합니다.');
    // 실패하면 관리자 기기로 푸시 — 화면을 열어야만 보이면 실패가 묻힌다.
    require('./services/subscriber_audit').runAudit({ apply: true, trigger: 'cron' })
        .then((r) => {
            if (r.ok) return;
            return require('./services/admin_push').sendAdminPush('구독자 등록표 자동 점검 실패',
                (r.error || '원인 미상') + ' — 관리자 센터 > 종합 통계 > 구독 현황에서 확인하세요.', { type: 'subscriber_audit_failed' });
        })
        .catch((e) => console.error('[SubscriberAudit] 자동 점검 실패:', e && e.message));
}, { timezone: 'Asia/Seoul' });
// [이동됨] 서버 시작 시 오늘 스냅샷이 없으면 즉시 기록하던 호출은 require 단계에서
//          파일 I/O 를 동기적으로 수행하여 startup 을 늘리는 원인이었다.
//          → app.listen() 콜백 안으로 이동하여 listen 이후에 비동기로 실행한다.
//          누락 방지 효과는 동일 (listen 직후 한 번 실행).

// 매일 KST 10:00 에 만료가 30일 안으로 남은(또는 지난) API 키가 있으면 관리자 푸시 1통 — 사용자 확정 2026-12-25
// [연계] services/api_key_expiry.js → notify() · 만료일 목록 config/api_key_expiry.json
cron.schedule('0 10 * * *', () => {
    require('./services/api_key_expiry').notify()
        .catch((e) => console.error('[ApiKeyExpiry] 만료 알림 실패:', e && e.message));
}, { timezone: 'Asia/Seoul' });

// 매일 KST 00:05 에 클라우드 백업 자동 실행
cron.schedule('5 0 * * *', () => {
    console.log('⏰ [Daily Schedule] 클라우드 백업 작업을 시작합니다.');
    cloudBackup.performBackup();
}, { timezone: 'Asia/Seoul' });

// 매일 KST 00:01 에 관리자와 대화 30일 지난 사진 정리(글은 보관) + 조석 일일 카운트 리셋 + 만료 차단 해제
cron.schedule('1 0 * * *', () => {
    console.log('⏰ [Daily Schedule] 대화/차단/조석 일일 정리 작업을 시작합니다.');
    try {
        const reportRouter = require('./routes/report');
        if (reportRouter.cleanupExpiredBlocks) reportRouter.cleanupExpiredBlocks();
    } catch (e) { console.error('차단 정리 오류:', e.message); }
    try {
        // 관리자와 대화 — 30일 지난 사진만 지운다, 글은 보관(사용자 확정 2026-12-08 — 옛 「1년 보관」은 대화에 쓰지 않는다)
        //   차단 정리가 실패해도 사진 정리는 돌게 따로 감싼다(독립 검토).
        require('./routes/admin_chat').cleanupOldChatPhotos();
    } catch (e) { console.error('대화 사진 정리 오류:', e.message); }
}, { timezone: 'Asia/Seoul' });

// ── AI 챗봇(해양법령) 새벽 점검 — 매일 03:00 KST, **하루 하나씩 돌려 가며** (2026-11-16 사용자 확정) ──
// 사용자 원문: 「그럼 격일마다 하도록 하자 하루 개정 하루는 결손 하루는 낡음 이런식으로 새벽 3시마다 돌아가게」
//   → 날마다 셋 중 하나: 개정감지 → 원문결손 → 원문신선도(낡음) → 다시 개정감지 … 각 점검은 3일에 한 번.
//   고르는 규칙은 services/nariya_autorun.js nightlyScanFor(KST 날짜 번호 % 3) — 재시작해도 순서가 어긋나지 않는다.
// ① 개정감지(H-29 detect_law_changes.py, 실측 3~11분·상한 30분). 창은 「마지막 성공 이후」(scanWindowDays)라 3일 걸러 돌아도
//    그 사이 공포분을 덮는다. 새로 올린 카드는 감지 즉시 자동 승인(사용자 「승인없이 되도록 진행하자.」 — autoApprove).
// ② 원문결손(조문 목·고시 별표 누락 — 스크립트 2개, 각 상한 90분). 새로·다시 뜬 카드는 자동 반영 세션이 받는다(2026-11-16 사용자 「자동슈정」).
// ③ 원문신선도(판번호 대조 — 행정규칙·법령·조례, 실측 2026-11-15 수동 1,504건 약 12분). 새로·다시 뜬 카드는 자동 반영 세션이 받는다.
// 점검이 끝나면(실패해도) 대기 중인 개정 카드를 자동 승인하고(approveAllPending) 자동 반영 「남은 일 점검」(nariya_autorun sweep — 우리 볼륨 파일만 읽음)을 돌린 뒤,
// 처리 결과를 **매일 한 통** 요약 푸시한다(nightlySummary — 2026-11-17 사용자 「매일마다 모든 사이클이 완료되면 완료되었다는 푸시알림」).
// ★한 밤에 하나만 돌리는 까닭: 셋 다 law.go.kr 을 두드린다 — 2026-09-20 에 둘을 겹쳐 돌렸다가 서로 느려져 전수 점검이
//   45/200 에서 멈춘 것을 실측했다. 하나씩이면 겹칠 수가 없다.
// ★점검 동안 세션 깨우기를 붙드는 까닭(적대검증 #5): 개정감지가 자동 승인하면 10분 뒤 세션이 떠 law.go.kr 수집을 돌리는데,
//   그게 점검과 겹치지 않게 setHold(true)로 붙들었다가 끝나면 푼다(붙듦 상한 6시간).
// ★시간대를 명시한 이유: Dockerfile 이 TZ=Asia/Seoul 을 걸어 두어 node-cron 이 식을 KST 로 읽는다(2026-08-27 확인, 위 배너) —
//   이 파일의 정기작업은 전부 KST 로 적고 시간대도 명시한다.
// [무엇도 멈추지 않는다] 점검이 실패해도 각자 실패 푸시·상태 파일이 있다. 위키·raw 는 서버가 직접 고치지 않는다.
// [연계] services/legal_amendment_scanner.js · services/mok_audit_scanner.js · services/admrul_fresh_scanner.js
//        · services/nariya_autorun.js(nightlyScanFor·setHold·sweep·collectOutstanding) · routes/legal.js GET /api/legal/amendments·freshness·mok-audit
/**
 * 켜질 때 도는 「배포 뒤 다시 점검」 묶음(원문신선도 → 원문결손)의 약속. 새벽 점검이 이것부터 기다린다(2026-12-08).
 * [왜] 각 점검기의 waitIdle() 은 「점검이 도는 동안」만 본다 — 원문신선도 쪽이 끝나 푸시를 보내는 몇 초 사이에는
 *   원문결손 쪽이 아직 시작 전이라 둘 다 「한가함」으로 보이고, 그 틈에 03:00 이 오면 새벽 점검과 원문결손 점검이 겹친다.
 *   묶음 전체를 기다리면 그 틈이 없다. 약속은 실패해도 거절하지 않는다(아래에서 .catch 로 받는다).
 */
let deployRescan = Promise.resolve();

async function runNariyaNightly() {
    const ar = require('./services/nariya_autorun');
    const which = ar.nightlyScanFor(Date.now());
    // 처리 결과 요약 푸시(2026-11-17 사용자 「각 매일마다 모든 사이클이 완료되면 완료되었다는 푸시알림」·「처리결과에 관한 알림」)를 위해 결과를 모은다.
    let scan = null, scanError = null, approved = 0, sweep = null, sweepError = null;
    // 배포 뒤 다시 점검(원문신선도)이 도는 중이면 끝나기를 먼저 기다린다 — law.go.kr 점검 둘이 겹치지 않고,
    //   원문신선도 차례가 「이미 진행 중」을 실패로 받지 않게. setHold 보다 **먼저** 기다린다(켬/끔 하나라 서로 풀지 않게 · 2026-11-20 검토 M1).
    await deployRescan;   // 켜질 때 돈 배포 뒤 다시 점검 묶음 전체(원문신선도 → 원문결손)가 끝나기를 먼저 — 위 deployRescan 머리말
    try { await require('./services/admrul_fresh_scanner').waitIdle(); } catch (e) { console.error('AI 챗봇 새벽 점검 — 앞선 점검 기다리기 실패(점검은 계속):', e.message); }
    //   원문결손 배포 뒤 다시 점검도 같은 까닭으로 기다린다(2026-12-08) — 원문신선도 쪽이 끝난 뒤 잇달아 돌기 때문에 그 다음에 본다.
    try { await require('./services/mok_audit_scanner').waitIdle(); } catch (e) { console.error('AI 챗봇 새벽 점검 — 앞선 원문결손 점검 기다리기 실패(점검은 계속):', e.message); }
    try { ar.setHold(true); } catch (e) { console.error('AI 챗봇 새벽 점검 — 세션 깨우기 보류 실패(점검은 계속):', e.message); }
    try {
        if (which === 'amend') {
            console.log('⏰ [Nightly · 개정감지 차례] AI 챗봇 개정 감지 스캔을 시작합니다.');
            const r = scan = await require('./services/legal_amendment_scanner').runAmendmentScan();
            console.log(`✅ [AI 챗봇 개정감지] 스캔 완료: ${r.scanned}건 조회, ${r.changed}건 변경 발견, ${r.errors}건 오류`);
        } else if (which === 'mok') {
            console.log('⏰ [Nightly · 원문결손 차례] AI 챗봇 원문 결손 점검을 시작합니다.');
            const r = scan = await require('./services/mok_audit_scanner').runMokAuditScan();
            console.log(r.ok
                ? `✅ [AI 챗봇 원문결손] 점검 완료: ${r.checked}계열 대조, 누락 ${r.missing}건(새로 발견 ${r.added}건), 판정불가 ${r.no_answer}건`
                : `❌ [AI 챗봇 원문결손] 점검 실패: ${r.error}`);
        } else {
            console.log('⏰ [Nightly · 원문신선도 차례] AI 챗봇 원문 신선도 점검을 시작합니다.');
            const r = scan = await require('./services/admrul_fresh_scanner').runFreshnessScan();
            console.log(r.ok
                ? `✅ [AI 챗봇 원문신선도] 점검 완료: ${r.checked}건 대조, 구버전 ${r.stale}건(새로 발견 ${r.added}건), 조회실패 ${r.unknown}건`
                : `❌ [AI 챗봇 원문신선도] 점검 실패: ${r.error}`);
        }
    } catch (e) {
        scanError = e.message;
        console.error(`AI 챗봇 새벽 점검(${which}) 오류:`, e.message);
    } finally {
        // 대기 중이던 개정 카드를 전부 자동 승인한다(2026-11-16 사용자 「아예 전체 승인 버튼 누를 필요 없이 자동 진행되어도 좋고」) —
        //   감지 즉시 승인은 새 카드에만 걸리므로 그 전부터 대기하던 카드는 여기서 줍는다. 세션은 바로 뒤 남은 일 점검이 깨운다.
        try { approved = ((await require('./services/legal_amendment_scanner').approveAllPending()).approved || []).length; } catch (e) { console.error('AI 챗봇 대기 개정 자동 승인 오류:', e.message); }
        try { ar.setHold(false); } catch (e) { console.error('AI 챗봇 새벽 점검 — 세션 깨우기 보류 풀기 실패(6시간 뒤 저절로 풀림):', e.message); }
        try { sweep = ar.sweep(ar.collectOutstanding()); } catch (e) { sweepError = e.message; console.error('AI 챗봇 자동 반영 남은 일 점검 오류:', e.message); }
        // 매일 한 통 — 아무것도 없는 밤에도 「이상 없음」으로 온다(조용한 것과 안 돈 것이 같아 보이지 않게, L-291).
        try {
            const m = ar.nightlySummary({ which, scan, scanError, approved, sweep, sweepError, tomorrow: ar.nightlyScanFor(Date.now() + 24 * 3600000) });
            await require('./services/admin_push').sendAdminPush(m.title, m.body, { type: 'nariya_nightly_done', which, failed: String(m.failed) });
        } catch (e) { console.error('AI 챗봇 새벽 점검 결과 푸시 실패:', e.message); }
    }
}
cron.schedule('0 3 * * *', () => {
    runNariyaNightly().catch((e) => console.error('AI 챗봇 새벽 점검 오류:', e.message));
}, { timezone: 'Asia/Seoul' });

// ============================================================================
// 4.5 Graceful shutdown — Fly.io SIGTERM 대응
// ----------------------------------------------------------------------------
// Fly.io / 컨테이너 환경은 종료 시 SIGTERM 을 먼저 보낸 뒤 약간의 grace period
// 후 SIGKILL. beforeExit 만으로는 SIGTERM 직후 강제 종료 시 디바운스 보류 중인
// tideBedConfig 변경이 누락될 수 있다. SIGTERM 핸들에서 즉시 flush 수행.
// ============================================================================
function _gracefulShutdown(signal) {
    try {
        const tideCollector = require('./services/tide_collector');
        if (typeof tideCollector.saveTideBedConfig === 'function') {
            tideCollector.saveTideBedConfig({ flush: true });
        }
    } catch (e) {
        console.error('[shutdown] saveTideBedConfig flush 실패:', e && e.message);
    }
    // [추가] 방문 통계 메모리 큐를 디스크에 동기 flush.
    //   - routes/stats.js 의 /api/visit 는 더 이상 매 요청마다 디스크에 쓰지 않고,
    //     services/visit_queue.js 의 메모리 카운터만 갱신합니다 (5초마다 비동기 flush).
    //   - 따라서 SIGTERM 직후 flush 가 안 되면 최대 5초치 카운트가 유실될 수 있어,
    //     여기서 동기 flushSync 로 보장합니다. 데이터 손실 0.
    try {
        const visitQueue = require('./services/visit_queue');
        if (typeof visitQueue.flushSync === 'function') {
            visitQueue.flushSync();
        }
    } catch (e) {
        console.error('[shutdown] visitQueue flushSync 실패:', e && e.message);
    }
    // [추가] 사용량 통계 메모리 큐도 동기 flush — visit_queue 와 동일 이유(최대 5초 유실 방지).
    try {
        const usageQueue = require('./services/usage_queue');
        if (typeof usageQueue.flushSync === 'function') {
            usageQueue.flushSync();
        }
    } catch (e) {
        console.error('[shutdown] usageQueue flushSync 실패:', e && e.message);
    }
    // [추가 2026-12-14] 기기별 접속·시간대 기록도 동기 flush — 위 두 큐와 같은 까닭(최대 5초 유실 방지).
    try {
        require('./services/device_activity').flushSync();
    } catch (e) {
        console.error('[shutdown] deviceActivity flushSync 실패:', e && e.message);
    }
    // [추가 2026-12-14] 푸시 발송 장부·누름 기록도 동기 flush — 같은 까닭.
    try {
        require('./services/push_open_log').flushSync();
    } catch (e) {
        console.error('[shutdown] pushOpenLog flushSync 실패:', e && e.message);
    }
    // [추가 2026-12-14] 통계 4단계 기록(튜토리얼 대목·관심해역·머문 시간)도 동기 flush — 같은 까닭.
    try {
        require('./services/app_events').flushSync();
    } catch (e) {
        console.error('[shutdown] appEvents flushSync 실패:', e && e.message);
    }
    // [추가 2026-12-29] 홈 화면 위젯 기록도 동기 flush — 같은 까닭.
    try { require('./services/widget_installs').flushSync(); } catch (e) { console.error('[shutdown] widgetInstalls flushSync 실패:', e && e.message); }
    // [추가 2026-12-25] API 호출 횟수도 동기 flush — 1분마다만 쓰므로 꺼질 때 남은 것을 적는다.
    try { require('./services/api_call_count').flushSync(); } catch (e) { console.error('[shutdown] apiCallCount flushSync 실패:', e && e.message); }
    // [추가] 백그라운드 빌드(build-gzip) 자식 프로세스가 아직 살아있다면 함께 종료.
    //   - 부팅 직후 종료가 빠르게 일어나면 압축이 진행 중일 수 있고, 좀비 프로세스로
    //     남으면 컨테이너 종료 grace period 가 지나 SIGKILL 로 강제 종료될 위험이 있다.
    //   - SIGTERM 을 먼저 보내 정상 종료 기회를 주고, 핸들 참조를 끊는다.
    try {
        if (_buildGzipChild && _buildGzipChild.exitCode === null && !_buildGzipChild.killed) {
            _buildGzipChild.kill('SIGTERM');
            console.log('🛑 [shutdown] build-gzip 자식 프로세스 SIGTERM 전송.');
        }
    } catch (e) {
        console.error('[shutdown] build-gzip 종료 실패:', e && e.message);
    }
    // [조석 1년치 수집] 자식 프로세스(수집 도구)에도 SIGTERM — 받은 데까지는 도구가 파일에 남긴다(설계 §9-4)
    try { require('./services/tide_year_job').get().stopAll(); } catch (e) { console.error('[shutdown] 조석 수집 자식 종료 실패:', e && e.message); }
    // [관리자 앱 4-9 2026-12-16] 「정상으로 꺼졌다」 표식 — 다음에 켜질 때 표식이 없으면 「갑자기 꺼짐」으로 적는다(services/server_vitals.js)
    try { require('./services/server_vitals').markShutdown(signal); } catch (e) { console.error('[shutdown] 정상 종료 표식 실패:', e && e.message); }
    console.log(`🛑 ${signal} 수신 — graceful shutdown.`);
    process.exit(0);
}
process.on('SIGTERM', () => _gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => _gracefulShutdown('SIGINT'));

// ============================================================================
// 5. 서버 시작
// ============================================================================
app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n=================================================`);
    console.log(`🚀 서버 실행 중! Port: ${PORT}`);
    console.log(`📡 접속 주소: http://localhost:${PORT}/ (기본 index2.html, 구버전은 /index.html)`);
    console.log(`✅ 라우트 모듈: health, weather, tide, content, stats, archive, push, admin, survey, report, version`);
    console.log(`=================================================\n`);

    // [관리자 앱 2026-12-16] 지난번에 어떻게 꺼졌나(정상·갑자기)를 적고 서버 속 사정 재기(1분마다 숫자 몇 개)를 시작한다.
    //   보내다 끊긴 특보 알림 표식도 여기서 먼저 읽는다(새 발송이 표식을 덮어쓰기 전에). 둘 다 감시자 요약에만 쓰고, 실패해도 서버는 그대로 뜬다.
    try { const b = require('./services/server_vitals').boot(); console.log(`[server_vitals] 켜짐 — 지난번 꺼짐: ${b.last === 'clean' ? '정상 종료' : b.last === 'sudden' ? '⚠갑자기 꺼짐' : '모름(첫 기록)'}`); require('./services/server_vitals').start(); }
    catch (e) { console.error('[server_vitals] 시작 실패(감시자 요약의 서버 속 사정 칸이 비게 된다):', e && e.message); }
    try { require('./services/push_roll').boot(); } catch (e) { console.error('[push_roll] 끊긴 발송 확인 실패:', e && e.message); }
    // 특보 확인은 첫 수집을 기다리지 않고 바로 시작한다(scheduler.js startWarningCycle · 2026-12-27) — push_roll 이 끊긴 발송 표식을 읽은 뒤여야 한다.
    require('./scheduler').startWarningCycle();

    // ============================================================================
    // listen 이후 백그라운드 초기화
    // ============================================================================
    // listen 을 막지 않기 위해 다음 tick 에서 비동기로 실행한다.
    // - subscriberSnapshot.takeSnapshot(): 오늘 스냅샷 누락 방지용 즉시 1회 기록 (파일 I/O)
    // - cctvSeafogRouter.kickoffInitialFetch(): 해무 CCTV 첫 수집 (외부 API 호출)
    // 각 작업의 실패는 console.error 로만 기록하고 다른 작업/응답에 영향 주지 않는다.
    setImmediate(() => {
        // 배포로 이미지 안 대기 목록·위키가 옛 내용으로 돌아간 것을, 볼륨의 승인 이력으로 다시 맞춘다(routes/legal.js · 2026-11-19)
        try {
            require('./routes/legal').replayApprovalsOnStart();
        } catch (e) {
            console.error('[startup] 승인 이력 다시 맞추기 실패:', e && e.message);
        }
        // 원문신선도 — 배포로 고친 원문이 올라왔으면 점검을 스스로 한 번 돌려 카드를 닫는다(services/admrul_fresh_scanner.js · 2026-11-20)
        //   사장님 「지금점검도 자동으로 하는 로직을 만들면 좋겠는데?」. 운영 서버에서만 돈다. 실패해도 서버는 그대로.
        //   원문결손도 같은 일을 한다(services/mok_audit_scanner.js · 2026-12-08 사장님 「진행」) — 둘 다 law.go.kr 을 두드리므로
        //   원문신선도 쪽이 끝난 **뒤에** 잇달아 부른다(겹치지 않게). 앞쪽이 실패해도 원문결손 쪽은 돈다.
        try {
            deployRescan = require('./services/admrul_fresh_scanner').rescanIfFixesDeployed()
                .catch((e) => console.error('[startup] 원문신선도 배포 뒤 점검 오류:', e && e.message))
                .then(() => require('./services/mok_audit_scanner').rescanIfFixesDeployed())
                .catch((e) => console.error('[startup] 원문결손 배포 뒤 점검 오류:', e && e.message));
        } catch (e) {
            console.error('[startup] 원문신선도·원문결손 배포 뒤 점검 시작 실패:', e && e.message);
        }
        // VM 대신 이 서버 안에서 Codex(ChatGPT) 작업자 띄우기 — 시크릿 CODEX_AUTH_JSON 이 있을 때만 (services/codex_inproc.js)
        try {
            require('./services/codex_inproc').start(PORT);
        } catch (e) {
            console.error('[startup] codex 작업자 실패:', e && e.message);
        }
        try {
            subscriberSnapshot.takeSnapshot();
        } catch (e) {
            console.error('[startup] subscriberSnapshot 실패:', e && e.message);
        }
        try {
            if (cctvSeafogRouter && typeof cctvSeafogRouter.kickoffInitialFetch === 'function') {
                const p = cctvSeafogRouter.kickoffInitialFetch();
                if (p && typeof p.catch === 'function') {
                    p.catch(err => console.error('[startup] CCTV 초기수집 실패:', err && err.message));
                }
            }
        } catch (e) {
            console.error('[startup] CCTV 초기수집 트리거 실패:', e && e.message);
        }

        // CCTV 작동현황 — 운영에서만 시작 2분 뒤 한 번·30분마다 확인해 안 나오는 곳 목록을 만든다(services/cctv_status.js, 2026-12-06).
        try { require('./services/cctv_status').start(); }
        catch (e) { console.error('[startup] CCTV 작동현황 점검 시작 실패:', e && e.message); }

        // 위험예측은 운영에서만 외부 수집. 각 실패는 다른 수집기와 서버 응답을 막지 않는다.
        try { require('./services/risk_error_history').start(); }
        catch (_) { console.error('[startup] 위험예측 상태 감시 시작 실패'); }
        for (const name of ['sea_traffic_collector', 'sea_accident_collector', 'sea_realtime_collector', 'tour_concentration_collector', 'coastal_events_collector', 'sea_warning_history']) {
            try { require('./services/' + name).start(); }
            catch (_) { console.error('[startup] 위험예측 수집기 시작 실패:', name); }
        }
        // 기상청 해수욕장 단기예보·수온 — 운영에서만 발표 15분 뒤(02:15·05:15·…·23:15 KST) 419곳(설계서 §18, 2026-10-18)
        try { require('./services/beach_weather_collector').start(); }
        catch (_) { console.error('[startup] 해수욕장 날씨 수집기 시작 실패'); }
        // 국립수산과학원 어황정보 — 운영에서만 시작 직후 한 번·매시 7분(KST) 확인, 새 글 PDF 를 받아 쪽 그림으로(services/fishcond_collector.js, 2026-11-21)
        try { require('./services/fishcond_collector').start(); }
        catch (_) { console.error('[startup] 어황정보 수집기 시작 실패'); }
        // 오늘의 뉴스 — 운영에서만 시작 2분 뒤 한 번·매시 2분(KST) 네이버 뉴스 수집 + AI 판정(관리자 「AI 모델 설정 ⑦」 순서) — services/news_collector.js(2026-11-21)
        try { require('./services/news_collector').start(); }
        catch (_) { console.error('[startup] 오늘의 뉴스 수집기 시작 실패'); }
        // 활동지점 안전 브리핑 — 운영에서만 1분 점검(08:00·17:30·23:00 KST + 특보 변경). 시작 때 계산·외부 호출은 없다(첫 점검 1분 뒤).
        try { require('./services/station_briefing').start(); }
        catch (_) { console.error('[startup] 활동지점 안전 브리핑 시작 실패'); }
        // 서버 디스크(Fly 볼륨) 사용량 — 운영에서만 10분마다, 80% 넘으면 관리자 푸시 1통(2026-11-15 ENOSPC 뒤 사용자 결정 — services/disk_usage.js)
        try { require('./services/disk_usage').start(); }
        catch (_) { console.error('[startup] 디스크 사용량 점검 시작 실패'); }
        // AI 챗봇 자동 반영 — 파일에 남은 대기(pending)·잠금을 되살려 10분 타이머·잠금 만료 타이머를 다시 건다(services/nariya_autorun.js, 2026-11-15).
        //   발사·푸시는 운영 앱(FLY_APP_NAME === 'seagnal-server')에서만 한다 — 스테이징·개발은 콘솔 한 줄.
        try { require('./services/nariya_autorun').start(); }
        catch (e) { console.error('[startup] AI 챗봇 자동 반영 복원 실패:', e && e.message); }
        // 관리자 「클로드」 방 — 응답 없는 세션을 가려내는 1분 점검 시계를 건다(services/claude_relay.js, 2026-12-15).
        try { require('./services/claude_relay').forDefault().start(); }
        catch (e) { console.error('[startup] 클로드 중계 시작 실패:', e && e.message); }
        // 자동 반영 PR 의 조건부 자동 머지 — 검사를 기다리던 PR 의 확인 타이머를 되살린다(services/nariya_pr_merge.js, 2026-11-16 C).
        try { require('./services/nariya_pr_merge').start(); }
        catch (e) { console.error('[startup] AI 챗봇 PR 자동 머지 복원 실패:', e && e.message); }
        // 브리핑 누적 오류 자동 처리 PR 도 같은 머지 담당(종류 briefing — 설계서 §11.10.59) — 검사를 기다리던 PR 의 확인 타이머를 되살린다.
        try { require('./services/nariya_pr_merge').forBriefing().start(); }
        catch (e) { console.error('[startup] 브리핑 오류 자동 처리 PR 자동 머지 복원 실패:', e && e.message); }

        // 해구별예측(소해구) 시정 캐시: 디스크 로드 + 런 변경 시에만 수집(자동 갱신).
        try {
            require('./services/vsby_smallzone').startAutoRefresh();
        } catch (e) {
            console.error('[startup] vsby_smallzone 자동갱신 시작 실패:', e && e.message);
        }

        // 소해구별 너울 등급: 디스크 로드 + 생산시각(baseTm) 변경 시에만 수집(자동 갱신).
        try {
            require('./services/swell_smallzone').startAutoRefresh();
        } catch (e) {
            console.error('[startup] swell_smallzone 자동갱신 시작 실패:', e && e.message);
        }

        // ====================================================================
        // [물빠짐 예측] 배포/기동 시 자동 부트스트랩 (Fly 운영 환경 한정)
        // --------------------------------------------------------------------
        //   - grid_meta/anchors 없으면 Phase 0 전처리(BADA→격자/앵커/Z₀) 1회 실행.
        //   - 이어서 오늘·내일(KST) 곡선 수집(「모레」는 02:00 정기 수집 몫 — 2026-11-19). 곡선 캐시는 Fly 영속
        //     볼륨에 저장되므로, 재배포·머지해도 부족분만 받고 나머지는 스킵.
        //     (collectTideField 내부 in-progress 락으로 scheduler 02:00 과 중복 방지)
        //   - fire-and-forget — 서버 기동/응답을 막지 않음.
        //   - 로컬/개발(FLY_ALLOC_ID 미설정)에서는 자동 실행하지 않는다(라이브
        //     TideBED 호출·쿼터 보호). 로컬은 npm run build-tide-field + 수동 수집.
        // ====================================================================
        if (process.env.FLY_ALLOC_ID) {
            try {
                const tideFieldCollector = require('./services/tide_field_collector');
                // [ENOSPC 회복] 부트스트랩(ensureBuilt 가 디스크 쓰기 시도) 전에, 윈도우 밖
                //   과거 곡선 파일을 먼저 정리한다. 삭제는 공간이 필요 없으므로 볼륨이 꽉 찼어도
                //   동작 → 디스크를 즉시 회복시킨 뒤 수집/프리컴퓨트가 정상 쓰기 가능해진다.
                try {
                    const purged = tideFieldCollector.purgeStaleCurves();
                    if (purged > 0) console.log(`🧹 [startup] 윈도우 밖 곡선 파일 ${purged}개 정리(디스크 회복)`);
                } catch (e) { console.error('[startup] 곡선 정리 실패:', e && e.message); }
                console.log('🌊 [startup] 물빠짐 예측 부트스트랩 시작 (전처리 보장 → 롤링 수집)...');
                // [제주 기동 보충 — 2026-10-18] 물빠짐이 끝나면 제주 두 수집기도 부족분만 채운다.
                //   제주는 23:30 에만 받아서, 자정이 지나면 「모레」 곡선이 다음 23:30 까지 비었다(간출암
                //   조석 상자 모레 = 이 지역은 아직 지원하지 않아요). 이미 완전한 날짜는 건너뛰므로
                //   재시작마다 돌아도 새로 받는 것은 빈 날짜뿐이다. 세 수집기는 차례로(동시 호출 금지),
                //   야간 묶음(지금은 02:00 — 2026-11-18 이동)과도 같은 줄(runTideBatchExclusive)에 세운다.
                require('./services/tide_field_common').runTideBatchExclusive(async () => {
                    // 곡선 파일을 실제로 새로 썼는지(complete·partial 이 하나라도) — 썼을 때만 잠김경고를 다시 계산한다.
                    const wrote = (r) => !!(r && r.byStatus && ((r.byStatus.complete || 0) + (r.byStatus.partial || 0)) > 0);
                    let changed = false;
                    // [오늘·내일만 — 2026-11-19 사용자 확정 「그럼 재시작 때는 오늘·내일만 받도록 고쳐줘」]
                    //   「모레」는 02:00 정기 수집(scheduler.js)에 맡긴다. 자정 직후 배포로 재시작되면 새 「모레」가 전부 비어 있어
                    //   기동 보충이 정기 수집 한 번 분량(11-19 00:02 재시작 — 340건)을 그 시각에 받았고, 00:07 사용자 바텀시트
                    //   조석 요청과 TideBED 키가 겹쳐 그 요청이 부분 데이터(1138/1440건)로 끝났다(운영 로그).
                    //   ⚠알고 가는 것: 자정~02:00 은 「모레」가 비고, 02:00 정기 수집을 놓친 날은 다음 02:00 까지 빈다.
                    const dates = tideFieldCollector.windowDatesKST(2);
                    try {
                        const r = await tideFieldCollector.bootstrapTideField({ dates });
                        console.log(`🌊 [startup] 물빠짐 부트스트랩 결과: ${JSON.stringify(r)}`);
                        changed = changed || wrote(r);
                    } catch (err) { console.error('[startup] 물빠짐 부트스트랩 실패:', err && err.message); }
                    try {
                        const r = await require('./services/hazard_rocks_tide_collector').collectHazardRockTides({ dates });
                        console.log(`🌊 [startup] 제주 간출암 앵커 보충 결과: ${JSON.stringify(r)}`);
                        changed = changed || wrote(r);
                    } catch (err) { console.error('[startup] 제주 간출암 앵커 보충 실패:', err && err.message); }
                    try {
                        const r = await require('./services/jeju_isolation_tide_collector').collectJejuIsolationTides({ dates });
                        console.log(`🌊 [startup] 제주 고립판정 격자 보충 결과: ${JSON.stringify(r)}`);
                        changed = changed || wrote(r);
                    } catch (err) { console.error('[startup] 제주 고립판정 격자 보충 실패:', err && err.message); }
                    // [잠김경고 재계산 — 2026-10-18 독립 검토 C-5] 기동 보충이 곡선을 바꿨으면 그 자리에서 다시 계산한다.
                    //   예전엔 23:30 에만 계산해, 배포 당일 메운 곡선(새벽 빈칸·모레)이 23:30 까지 잠김경고에 안 들어갔다.
                    //   아무 파일도 안 바꿨으면(이미 다 있음) 부르지 않는다 — 재시작마다 무거운 계산을 하지 않게.
                    if (changed) {
                        try { await require('./services/hazard_rocks_submersion').computeAllCrossings(); }
                        catch (err) { console.error('[startup] 잠김경고 재계산 실패:', err && err.message); }
                    } else console.log('🌊 [startup] 곡선 변경 없음 — 잠김경고 재계산 생략');
                });
            } catch (e) {
                console.error('[startup] 물빠짐 부트스트랩 트리거 실패:', e && e.message);
            }
        }

        // ====================================================================
        // [옵션 B] 정적 자원 사전 압축(build-gzip) 백그라운드 실행
        // --------------------------------------------------------------------
        // 과거: package.json 의 prestart 훅에서 동기 실행 (~26초 소요).
        //       Fly.io 헬스체크가 부팅 30초 내에 응답을 기대하므로 빠듯했다.
        // 현재: listen() 완료 후 자식 프로세스에서 비동기로 실행.
        //   - 서버는 즉시 응답 가능 → 헬스체크 안전.
        //   - 빌드 완료 전 정적 자원 요청이 오면 .gz/.br 가 없어
        //     express-static-gzip 이 원본 파일로 자동 fallback (정상 응답).
        //   - mtime 비교로 이미 최신이면 빠르게 종료하므로 재시작 부담 미미.
        //   - ★2026-12-05: 압축은 이제 이미지 빌드 때 끝낸다(Dockerfile 의 build-gzip 줄). 운영에서는
        //     여기서 「이미 최신」으로 건너뛴다. 조석 지점 파일이 들어온 뒤 누를 양이 약 170MB 가 되어
        //     배포마다 운영 머신이 17분 넘게 압축에 매달려 응답이 멈췄기 때문이다. 이 실행은 안전망으로 남긴다.
        //   - 자식 stdout/stderr 는 메인 로그로 그대로 흘려보낸다.
        //   - 자식 실패해도 서버는 계속 가동 (압축본 없는 상태로 동작).
        // ====================================================================
        try {
            _buildGzipChild = spawn(process.execPath, [path.join(__dirname, 'build-gzip.js')], {
                cwd: __dirname,
                stdio: ['ignore', 'inherit', 'inherit'],
                env: process.env,
            });
            _buildGzipChild.on('exit', (code, signal) => {
                if (signal) {
                    console.log(`[build-gzip] 자식 프로세스 종료 (signal=${signal})`);
                } else if (code === 0) {
                    console.log('[build-gzip] 자식 프로세스 정상 종료');
                } else {
                    console.error(`[build-gzip] 자식 프로세스 비정상 종료 (code=${code})`);
                }
                _buildGzipChild = null;
                // [hotfix] build-gzip 가 새로 만든 .br/.gz 파일을 미들웨어 메모리
                // 캐시에 반영. 부팅 시점엔 캐시가 비어 사전 압축본이 응답되지 않
                // 았으나, 본 호출 이후부턴 정상적으로 .br/.gz 가 송출된다.
                // signal 종료(SIGTERM) 의 경우엔 builder 가 도중에 죽었을 수 있으나
                // 부분 결과라도 캐시에 반영하는 것이 안전 (없는 파일은 fallthrough).
                try {
                    reloadAllStaticGzipMiddlewares();
                } catch (e) {
                    console.error('[static-gzip] reload 호출 실패:', e && e.message);
                }
            });
            _buildGzipChild.on('error', (err) => {
                console.error('[build-gzip] spawn 오류:', err && err.message);
                _buildGzipChild = null;
            });
            console.log(`[build-gzip] 백그라운드 빌드 시작 (pid=${_buildGzipChild.pid})`);
        } catch (e) {
            console.error('[startup] build-gzip spawn 실패:', e && e.message);
            _buildGzipChild = null;
        }
    });
});
